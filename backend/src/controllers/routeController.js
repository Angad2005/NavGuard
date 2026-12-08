'use strict';

const Hazard = require('../models/Hazard');
const { isPlainObject, normalizePoint } = require('../lib/validation');
const { isPointInIndia } = require('../india-geofence');
const { calculateRoutesWithFallback } = require('../dijkstra-router');
const { combineRoutingHazards } = require('../lib/routingHazards');

async function computeRoutes(req, res, next) {
  try {
    const body = isPlainObject(req.body) ? req.body : {};
    const start = normalizePoint(body.start);
    const end = normalizePoint(body.end);

    if (!start || !end) {
      return res.status(400).json({
        error: 'start.lat, start.lng, end.lat, and end.lng must be valid coordinates.'
      });
    }
    if (!isPointInIndia(start) || !isPointInIndia(end)) {
      return res.status(400).json({
        error: 'NavGuard only supports navigation within India.'
      });
    }

    const userHazards = await Hazard.find({
      ownerId: req.user._id,
      'coordinates.lat': { $ne: null },
      'coordinates.lng': { $ne: null }
    }).select('id coordinates window').lean();
    const activeHazards = combineRoutingHazards(userHazards);
    const routes = await calculateRoutesWithFallback(start, end, activeHazards, 3);

    const engine = routes[0]?.engine || 'dijkstra';
    return res.json({
      data: routes,
      engine,
      mapData: engine === 'osrm'
        ? 'OpenStreetMap road data via OSRM'
        : 'OpenStreetMap road graph',
      hazardsConsidered: activeHazards.length,
      fullyHazardFree: routes.some((route) => route.hazardExposure !== true)
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = { computeRoutes };
