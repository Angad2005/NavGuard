import { useEffect, useState } from 'react';
import { distanceBetweenPointsMeters, isPointInIndia } from '../utils/geo';

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter'
];
const EMERGENCY_SEARCH_RADII_METERS = [8000, 25000];
const MAX_RESULTS = 8;

async function fetchFromEndpoint(endpoint, query, signal) {
  const res = await fetch(endpoint, {
    method: 'POST',
    body: query,
    signal
  });
  if (!res.ok) throw new Error(`Overpass endpoint returned HTTP ${res.status}.`);
  return res.json();
}

function buildQuery(amenity, radiusMeters, point) {
  return `[out:json][timeout:10];
    (
      node["amenity"="${amenity}"](around:${radiusMeters},${point.lat},${point.lng});
      way["amenity"="${amenity}"](around:${radiusMeters},${point.lat},${point.lng});
      relation["amenity"="${amenity}"](around:${radiusMeters},${point.lat},${point.lng});
    );
    out center;`;
}

function toPlace(element, havenType, origin) {
  const lat = Number(element.lat ?? element.center?.lat);
  const lng = Number(element.lon ?? element.center?.lon);
  if (!isPointInIndia({ lat, lng })) return null;
  return {
    id: element.id,
    name: element.tags?.name || `${havenType.toUpperCase()} Facility`,
    street: element.tags?.['addr:street'] || element.tags?.['addr:city'] || 'Public Facility',
    phone: element.tags?.phone || element.tags?.['contact:phone'] || null,
    lat,
    lng,
    distance: distanceBetweenPointsMeters(origin, { lat, lng })
  };
}

// Searches OpenStreetMap (via Overpass mirrors) for emergency facilities near
// the driver's GPS position. Tries each mirror, then widens the radius from
// 8 km to 25 km when nothing is found nearby.
export function useEmergencyPlaces({ enabled, havenType, origin }) {
  const [places, setPlaces] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!enabled) return undefined;
    if (!origin) {
      setPlaces([]);
      setError('Allow location access to find nearby emergency services.');
      setLoading(false);
      return undefined;
    }

    let cancelled = false;
    const controller = new AbortController();
    const amenity = havenType === 'fire' ? 'fire_station' : havenType;

    setLoading(true);
    setPlaces([]);
    setError('');

    const searchRadius = async (radiusMeters) => {
      let lastError = null;
      for (const endpoint of OVERPASS_ENDPOINTS) {
        try {
          const data = await fetchFromEndpoint(endpoint, buildQuery(amenity, radiusMeters, origin), controller.signal);
          const items = (data.elements || [])
            .map((el) => toPlace(el, havenType, origin))
            .filter(Boolean);
          // Mirrors share the same OSM data: an empty result means the area
          // genuinely has no facility at this radius, so widen the search.
          return items;
        } catch (fetchError) {
          if (fetchError.name === 'AbortError') throw fetchError;
          lastError = fetchError;
        }
      }
      throw lastError || new Error('Emergency service map is unavailable.');
    };

    const runSearch = async () => {
      let items = [];
      let lastError = null;
      for (const radius of EMERGENCY_SEARCH_RADII_METERS) {
        try {
          items = await searchRadius(radius);
        } catch (searchError) {
          if (searchError.name === 'AbortError') return null;
          lastError = searchError;
          continue;
        }
        if (items.length > 0) break;
      }
      return { items, lastError: items.length ? null : lastError };
    };

    runSearch()
      .then((result) => {
        if (cancelled || !result) return;
        const items = result.items
          .slice()
          .sort((a, b) => a.distance - b.distance)
          .slice(0, MAX_RESULTS);
        setPlaces(items);
        if (items.length === 0 && result.lastError) {
          setError(result.lastError.message || 'Could not load nearby emergency services.');
        }
      })
      .catch((searchError) => {
        if (!cancelled && searchError.name !== 'AbortError') {
          console.warn('Emergency POI fetch failed:', searchError);
          setPlaces([]);
          setError(searchError.message || 'Could not load nearby emergency services.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [enabled, havenType, origin]);

  return { places, loading, error };
}
