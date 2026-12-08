'use strict';

const { isPlainObject, normalizePoint } = require('./validation');

function isHazardActive(hazard, now = Date.now()) {
  const schedule = hazard.window || {};
  if (!schedule.scheduled) return true;

  const start = schedule.start ? Date.parse(schedule.start) : NaN;
  const end = schedule.end ? Date.parse(schedule.end) : NaN;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) return false;
  return now >= start && now <= end;
}

function normalizeHazardForRouting(hazard) {
  if (!isPlainObject(hazard)) return null;
  const coordinates = normalizePoint(hazard.coordinates);
  if (!coordinates) return null;
  return {
    id: typeof hazard.id === 'string' ? hazard.id : undefined,
    coordinates,
    window: isPlainObject(hazard.window) ? hazard.window : { scheduled: false }
  };
}

function combineRoutingHazards(userHazards) {
  const all = Array.isArray(userHazards) ? userHazards : [];
  const seen = new Set();
  const active = [];

  for (const rawHazard of all) {
    const hazard = normalizeHazardForRouting(rawHazard);
    if (!hazard || !isHazardActive(hazard)) continue;

    const key = hazard.id || `${hazard.coordinates.lat.toFixed(6)},${hazard.coordinates.lng.toFixed(6)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    active.push(hazard);
  }

  return active;
}

module.exports = {
  isHazardActive,
  normalizeHazardForRouting,
  combineRoutingHazards
};
