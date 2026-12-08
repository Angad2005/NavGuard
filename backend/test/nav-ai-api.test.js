'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const navAiApi = import('../../frontend/src/utils/nav-ai-api.mjs');

test('NavAI requests return validated API data', async () => {
  const { requestNavAI } = await navAiApi;
  const responseData = { text: 'Your route is 12 km.' };
  const result = await requestNavAI(
    async () => ({
      ok: true,
      json: async () => ({ data: responseData })
    }),
    {
      message: 'What is my ETA?',
      telemetry: {},
      timeoutMs: 100
    }
  );

  assert.deepEqual(result, responseData);
});

test('NavAI requests time out and announce slow connections', async () => {
  const { requestNavAI } = await navAiApi;
  let slowConnectionAnnounced = false;
  const apiFetch = (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
  });

  await assert.rejects(
    requestNavAI(apiFetch, {
      message: 'What is my ETA?',
      telemetry: {},
      timeoutMs: 30,
      onSlow: () => {
        slowConnectionAnnounced = true;
      }
    }),
    { name: 'AbortError' }
  );
  assert.equal(slowConnectionAnnounced, true);
});
