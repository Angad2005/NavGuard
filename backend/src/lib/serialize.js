'use strict';

function serializeHazard(hazard) {
  const item = typeof hazard.toObject === 'function' ? hazard.toObject() : hazard;
  return {
    id: item.id,
    title: item.title,
    category: item.category,
    severity: item.severity,
    location: item.location,
    description: item.description,
    coordinates: item.coordinates,
    imageUrl: item.hasImage
      ? `/api/hazards/${encodeURIComponent(item.id)}/image`
      : null,
    window: item.window,
    confirmations: item.confirmations,
    createdAt: item.createdAt
  };
}

function serializeHazardDocument(hazard) {
  return serializeHazard(hazard);
}

function serializeSavedPlace(place) {
  return {
    id: place.id,
    name: place.name,
    coordinates: place.coordinates,
    imageUrl: place.hasImage
      ? `/api/places/${encodeURIComponent(place.id)}/image`
      : null,
    createdAt: place.createdAt
  };
}

module.exports = {
  serializeHazard,
  serializeHazardDocument,
  serializeSavedPlace
};
