const REQUEST_TIMEOUT_MS = 7000;
const SLOW_REQUEST_MS = 2200;

export async function requestNavAI(apiFetch, { message, telemetry, apiKey, onSlow, timeoutMs = REQUEST_TIMEOUT_MS }) {
  const controller = new AbortController();
  const slowTimer = setTimeout(
    () => onSlow?.(),
    Math.min(SLOW_REQUEST_MS, timeoutMs / 2)
  );
  const timeoutTimer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await apiFetch('/api/navai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        telemetry,
        apiKey: apiKey || undefined
      }),
      signal: controller.signal
    });
    if (!response.ok) throw new Error(`NavAI API returned HTTP ${response.status}.`);

    const payload = await response.json();
    if (typeof payload?.data?.text !== 'string') {
      throw new Error('NavAI API returned an invalid response.');
    }
    return payload.data;
  } finally {
    clearTimeout(slowTimer);
    clearTimeout(timeoutTimer);
  }
}
