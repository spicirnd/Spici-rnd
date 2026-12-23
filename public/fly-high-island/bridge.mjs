// Opt-in loopback bridge client for the standalone Windows companion (127.0.0.1:47831).
// Never scans ports, never connects automatically, and never sends secrets off-device.
export const BRIDGE_URL = 'http://127.0.0.1:47831';
const ALLOWED_ACTIONS = new Set(['ping', 'status', 'stop', 'pause', 'resume', 'guide_point', 'open_app']);
const ALLOWED_APPS = new Set(['whatsapp', 'notepad']);

export function validBridgeToken(token) {
  return typeof token === 'string' && /^[a-f0-9]{32,128}$/i.test(token.trim());
}

export async function sendBridgeAction(token, action, params = {}, options = {}) {
  const cleanToken = typeof token === 'string' ? token.trim() : '';
  if (!validBridgeToken(cleanToken) || !ALLOWED_ACTIONS.has(action)) {
    throw new Error('Invalid bridge request');
  }
  const body = { action };
  if (action === 'open_app') {
    if (!ALLOWED_APPS.has(params.app)) throw new Error('App not allowlisted');
    body.app = params.app;
  }
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || 2500);
  if (options.signal) options.signal.addEventListener('abort', () => controller.abort(), { once: true });
  try {
    const res = await fetchImpl(`${BRIDGE_URL}/v1/action`, {
      method: 'POST',
      mode: 'cors',
      cache: 'no-store',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cleanToken}`
      },
      body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error(`Bridge rejected (${res.status})`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}
