import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../utils/api';
import { readAccountList } from '../utils/localStore';

// Loads the signed-in user's saved places from the API, migrating any places
// that only exist in the old per-device localStorage format.
export function useSavedPlaces({ userId, onToast }) {
  const [savedPlaces, setSavedPlaces] = useState([]);

  useEffect(() => {
    if (!userId) {
      setSavedPlaces([]);
      return undefined;
    }
    let cancelled = false;
    const loadPlaces = async () => {
      try {
        const response = await apiFetch('/api/places');
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || 'Could not load saved places.');
        let places = Array.isArray(payload.data) ? payload.data : [];
        if (places.length === 0) {
          const previousPlaces = readAccountList(userId, 'places');
          for (const previousPlace of previousPlaces) {
            const migrationResponse = await apiFetch('/api/places', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                name: previousPlace.name,
                coordinates: previousPlace.coordinates
              })
            });
            const migrationPayload = await migrationResponse.json();
            if (!migrationResponse.ok) {
              throw new Error(migrationPayload.error || `Could not migrate saved place "${previousPlace.name}".`);
            }
            places = [migrationPayload.data, ...places];
          }
        }
        if (!cancelled) {
          setSavedPlaces((currentPlaces) => {
            const loadedIds = new Set(places.map((place) => place.id));
            return [
              ...places,
              ...currentPlaces.filter((place) => !loadedIds.has(place.id))
            ];
          });
        }
      } catch (error) {
        if (!cancelled) {
          console.warn('Could not load saved places:', error);
          if (onToast) onToast(error.message || 'Could not load saved places.', 'error');
        }
      }
    };
    loadPlaces();
    return () => {
      cancelled = true;
    };
  }, [userId, onToast]);

  const deleteSavedPlace = useCallback(async (placeId) => {
    const response = await apiFetch(`/api/places/${encodeURIComponent(placeId)}`, { method: 'DELETE' });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Could not delete saved place.');
    setSavedPlaces((places) => places.filter((place) => place.id !== placeId));
    return payload.data;
  }, []);

  return { savedPlaces, setSavedPlaces, deleteSavedPlace };
}
