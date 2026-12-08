'use strict';

const boundary = require('../../shared/india-boundary.json');

const INDIA_POLYGONS = boundary.type === 'Polygon'
  ? [boundary.coordinates]
  : boundary.coordinates;

function isPointOnSegment(lng, lat, first, second) {
  const [firstLng, firstLat] = first;
  const [secondLng, secondLat] = second;
  const cross = (lng - firstLng) * (secondLat - firstLat)
    - (lat - firstLat) * (secondLng - firstLng);
  if (Math.abs(cross) > 1e-10) return false;
  return lng >= Math.min(firstLng, secondLng) - 1e-10
    && lng <= Math.max(firstLng, secondLng) + 1e-10
    && lat >= Math.min(firstLat, secondLat) - 1e-10
    && lat <= Math.max(firstLat, secondLat) + 1e-10;
}

function isPointInRing(lng, lat, ring) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const first = ring[index];
    const second = ring[previous];
    if (isPointOnSegment(lng, lat, first, second)) return true;

    const crossesLatitude = (first[1] > lat) !== (second[1] > lat);
    if (crossesLatitude) {
      const crossingLng = ((second[0] - first[0]) * (lat - first[1]))
        / (second[1] - first[1]) + first[0];
      if (lng < crossingLng) inside = !inside;
    }
  }
  return inside;
}

function isPointInIndia(point) {
  if (!point || typeof point !== 'object') return false;
  const lat = Number(point.lat);
  const lng = Number(point.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return false;
  }

  return INDIA_POLYGONS.some((polygon) => (
    isPointInRing(lng, lat, polygon[0])
    && !polygon.slice(1).some((hole) => isPointInRing(lng, lat, hole))
  ));
}

function distanceMeters(first, second) {
  const earthRadius = 6371000;
  const lat1 = first.lat * Math.PI / 180;
  const lat2 = second.lat * Math.PI / 180;
  const dLat = (second.lat - first.lat) * Math.PI / 180;
  const dLng = (second.lng - first.lng) * Math.PI / 180;
  const haversine = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  const boundedHaversine = Math.max(0, Math.min(1, haversine));
  return 2 * earthRadius * Math.atan2(
    Math.sqrt(boundedHaversine),
    Math.sqrt(1 - boundedHaversine)
  );
}

function isRouteWithinIndia(route) {
  const coordinates = route?.geometry?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) return false;

  let previous = null;
  for (const coordinate of coordinates) {
    if (!Array.isArray(coordinate) || coordinate.length < 2) return false;
    const current = { lng: Number(coordinate[0]), lat: Number(coordinate[1]) };
    if (!isPointInIndia(current)) return false;

    if (previous) {
      const samples = Math.ceil(distanceMeters(previous, current) / 1000);
      for (let index = 1; index < samples; index += 1) {
        const fraction = index / samples;
        if (!isPointInIndia({
          lng: previous.lng + ((current.lng - previous.lng) * fraction),
          lat: previous.lat + ((current.lat - previous.lat) * fraction)
        })) {
          return false;
        }
      }
    }
    previous = current;
  }
  return true;
}

module.exports = { isPointInIndia, isRouteWithinIndia };
