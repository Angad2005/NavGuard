'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { isPointInIndia, isRouteWithinIndia } = require('../src/india-geofence');
const { calculateDijkstraRoutes } = require('../src/dijkstra-router');

test('recognizes locations inside India and rejects neighboring countries', () => {
  assert.equal(isPointInIndia({ lat: 28.6139, lng: 77.209 }), true);
  assert.equal(isPointInIndia({ lat: 27.7172, lng: 85.324 }), false);
  assert.equal(isPointInIndia({ lat: 23.8103, lng: 90.4125 }), false);
  assert.equal(isPointInIndia({ lat: 0, lng: 0 }), false);
});

test('rejects a route that crosses outside India between domestic endpoints', () => {
  const route = {
    geometry: {
      type: 'LineString',
      coordinates: [
        [88.3639, 22.5726],
        [91.8933, 25.5788]
      ]
    }
  };

  assert.equal(isPointInIndia({ lat: 22.5726, lng: 88.3639 }), true);
  assert.equal(isPointInIndia({ lat: 25.5788, lng: 91.8933 }), true);
  assert.equal(isRouteWithinIndia(route), false);
});

test('accepts route geometry contained within India', () => {
  assert.equal(isRouteWithinIndia({
    geometry: {
      type: 'LineString',
      coordinates: [
        [77.209, 28.6139],
        [75.7873, 26.9124]
      ]
    }
  }), true);
});

test('routing engine rejects an out-of-country endpoint before requesting a route', async () => {
  await assert.rejects(
    calculateDijkstraRoutes(
      { lat: 27.7172, lng: 85.324 },
      { lat: 28.6139, lng: 77.209 },
      [],
      1
    ),
    (error) => error.status === 400 && /within India/.test(error.message)
  );
});
