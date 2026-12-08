'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const localEngine = import('../../frontend/src/utils/navai-local-engine.mjs');

test('on-device NavAI enforces flood-safety guardrails without a route', async () => {
  const { generateNavAILocalResponse } = await localEngine;
  const response = generateNavAILocalResponse('Can I drive through flood water?', {});

  assert.equal(response.source, 'local');
  assert.equal(response.guardrailTriggered, true);
  assert.equal(response.guardrailCategory, 'FLOOD_SAFETY');
  assert.match(response.text, /do not drive through floodwater/i);
});

test('on-device NavAI reports hazards near the selected route', async () => {
  const { generateNavAILocalResponse } = await localEngine;
  const response = generateNavAILocalResponse('Are there hazards on my route?', {
    route: {
      distance: 2000,
      duration: 600,
      geometry: { coordinates: [[0, 0], [0.01, 0]] }
    },
    endQuery: 'Central Station',
    activeHazards: [{
      id: 'hazard-1',
      title: 'Road debris',
      category: 'Debris',
      coordinates: { lat: 0.0005, lng: 0.005 }
    }]
  });

  assert.equal(response.source, 'local');
  assert.equal(response.nearbyHazards.length, 1);
  assert.ok(response.nearbyHazards[0].distanceMeters < 100);
  assert.match(response.text, /Road debris/);
});
