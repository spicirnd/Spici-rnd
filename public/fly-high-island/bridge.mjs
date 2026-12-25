// Opt-in loopback bridge client for the standalone Windows companion (127.0.0.1:47831).
// Never scans ports, never connects automatically, and never sends secrets off-device.
export const BRIDGE_URL = 'http://127.0.0.1:47831';
const ALLOWED_ACTIONS = new Set(['ping', 'status', 'activity', 'stop', 'pause', 'resume', 'guide_point', 'open_app', 'open_panel', 'desktop_task', 'cancel_task']);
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
  if (action === 'open_panel') {
    if (!['home','voice','models','tasks','history','settings'].includes(params.panel)) throw Error('Unknown desktop panel');
    body.panel=params.panel;
  }
  if (action === 'desktop_task') {
    if (typeof params.text !== 'string' || !params.text.trim() || params.text.length>800) throw Error('Invalid task');
    body.text=params.text;
  }
  if (action === 'activity' && Number.isInteger(params.since) && params.since >= 0) {
    body.since = params.since;
  }
  if (action === 'open_app') {
    if (!ALLOWED_APPS.has(params.app)) throw new Error('App not allowlisted');
    body.app = params.app;
  }
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const controller = new AbortController();
  if (options.signal?.aborted) throw new Error('Cancelled');
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || (action==='desktop_task' ? 55000 : 2500));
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
