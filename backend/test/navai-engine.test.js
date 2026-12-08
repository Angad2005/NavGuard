'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { generateNavAIResponse } = require('../src/navai-engine');

test('Gemini requests keep the API key out of the URL', async () => {
  const originalFetch = global.fetch;
  let requestUrl;
  let requestOptions;
  global.fetch = async (url, options) => {
    requestUrl = url;
    requestOptions = options;
    return {
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Route conditions are clear.' }] } }]
      })
    };
  };

  try {
    const response = await generateNavAIResponse({
      message: 'How are the route conditions?',
      apiKey: 'test-secret-key'
    });

    assert.equal(response.text, 'Route conditions are clear.');
    assert.match(requestUrl, /gemini-3\.8-flash:generateContent$/);
    assert.equal(requestUrl.includes('test-secret-key'), false);
    assert.equal(requestOptions.headers['x-goog-api-key'], 'test-secret-key');
  } finally {
    global.fetch = originalFetch;
  }
});
