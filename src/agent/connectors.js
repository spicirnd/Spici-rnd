const dns = require('dns');
const net = require('net');
const db = require('../db/db');

const CONNECTOR_CATALOG = [
  { connectorId: 'composio-mcp', name: 'Composio MCP Gateway', kind: 'mcp', category: 'Developer', desc: 'Connect Composio or any HTTP MCP server endpoint (2,000+ apps via MCP JSON-RPC)' },
  { connectorId: 'custom-mcp', name: 'Custom MCP Server', kind: 'mcp', category: 'Developer', desc: 'Any Model Context Protocol HTTP endpoint exposing tools/list & tools/call' },
  { connectorId: 'slack-webhook', name: 'Slack / Team Webhook', kind: 'webhook', category: 'Productivity', desc: 'Send summaries & routine alerts to a Slack/Discord/Teams incoming webhook' },
  { connectorId: 'notion-api', name: 'Notion / External REST', kind: 'webhook', category: 'Productivity', desc: 'Push structured notes or call custom REST API endpoints' },
  { connectorId: 'github-api', name: 'GitHub REST / Webhook', kind: 'webhook', category: 'Developer', desc: 'Trigger repo workflows or inspect public GitHub repos' },
  { connectorId: 'google-calendar', name: 'Google Calendar Webhook', kind: 'webhook', category: 'Google Workspace', desc: 'Sync daily routines or event reminders via webhook/Apps Script' }
];

function isBlockedIp(ip) {
  const clean = String(ip || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!clean) return true;
  const zoneIdx = clean.indexOf('%');
  const bare = zoneIdx !== -1 ? clean.slice(0, zoneIdx) : clean;

  if (net.isIPv4(bare)) {
    const parts = bare.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8 (RFC1918)
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
    if (a === 127) return true; // 127.0.0.0/8 (Loopback)
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 (Link-local / IMDS)
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918)
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918)
    if (a >= 224) return true; // Multicast & Reserved
    return false;
  }

  if (net.isIPv6(bare)) {
    if (bare === '::' || bare === '::1') return true;
    if (bare.startsWith('::ffff:')) {
      return isBlockedIp(bare.slice(7));
    }
    if (bare.startsWith('fc') || bare.startsWith('fd')) return true; // Unique local fc00::/7
    if (bare.startsWith('fe8') || bare.startsWith('fe9') || bare.startsWith('fea') || bare.startsWith('feb')) return true; // Link-local fe80::/10
    if (bare.startsWith('ff')) return true; // Multicast ff00::/8
    return false;
  }

  return false;
}

function validateExternalUrl(urlStr) {
  const raw = String(urlStr || '').trim();
  if (!raw) return '';
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('Invalid connector endpoint URL.');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Connector URL must use http:// or https://.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Blocked internal or localhost host.');
  }
  if (net.isIP(host) && isBlockedIp(host)) {
    throw new Error('Blocked private or internal IP address.');
  }
  return parsed.toString();
}

async function assertSafeExternalUrl(urlStr) {
  const validated = validateExternalUrl(urlStr);
  if (!validated) throw new Error('Connector endpoint URL is required.');
  const parsed = new URL(validated);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!net.isIP(host)) {
    let records = [];
    try {
      records = await dns.promises.lookup(host, { all: true });
    } catch {
      throw new Error('Could not resolve connector hostname.');
    }
    if (!records || records.length === 0) {
      throw new Error('Could not resolve connector hostname.');
    }
    for (const rec of records) {
      if (isBlockedIp(rec.address)) {
        throw new Error('Blocked private or internal IP address.');
      }
    }
  }
  return validated;
}

function maskConnector(c) {
  return {
    ...c,
    hasAuth: Boolean(c.authHeader),
    authHeader: c.authHeader ? '••••••••' : ''
  };
}

async function listConnectors(userId) {
  if (!userId) return [];
  const rows = await db.getAgentConnectors(userId);
  return rows.map(maskConnector);
}

async function saveConnector(userId, payload = {}) {
  if (!userId) throw new Error('Authentication required.');
  const connectorId = String(payload.connectorId || payload.id || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
  if (!connectorId) throw new Error('Connector ID is required.');
  const catalogMeta = CONNECTOR_CATALOG.find((c) => c.connectorId === connectorId);
  const name = String(payload.name || (catalogMeta && catalogMeta.name) || connectorId).trim().slice(0, 64);
  const kind = String(payload.kind || (catalogMeta && catalogMeta.kind) || 'webhook').trim();
  const category = String(payload.category || (catalogMeta && catalogMeta.category) || 'Productivity').trim();
  const endpointUrl = validateExternalUrl(payload.endpointUrl || '');

  const existingRows = await db.getAgentConnectors(userId);
  const existing = existingRows.find((r) => r.connectorId === connectorId);
  const incomingAuth = String(payload.authHeader || '').trim();
  const authHeader = (incomingAuth && incomingAuth !== '••••••••')
    ? incomingAuth
    : (existing ? existing.authHeader : '');

  const rows = await db.upsertAgentConnector({
    id: `conn-${userId}-${connectorId}`,
    userId,
    connectorId,
    name,
    kind,
    category,
    endpointUrl,
    authHeader,
    config: payload.config && typeof payload.config === 'object' ? payload.config : {},
    enabled: payload.enabled !== false
  });
  return rows.map(maskConnector);
}

async function removeConnector(userId, connectorId) {
  if (!userId) throw new Error('Authentication required.');
  await db.deleteAgentConnector(userId, connectorId);
  return listConnectors(userId);
}

async function callMcpEndpoint(endpointUrl, authHeader, method, params = {}) {
  const safeUrl = await assertSafeExternalUrl(endpointUrl);
  const headers = { 'Content-Type': 'application/json' };
  if (authHeader) {
    headers.Authorization = authHeader.startsWith('Bearer ') || authHeader.includes(' ')
      ? authHeader
      : `Bearer ${authHeader}`;
  }
  const resp = await fetch(safeUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params }),
    redirect: 'error',
    signal: AbortSignal.timeout(12000)
  });
  const text = await resp.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  if (!resp.ok) {
    throw new Error(`MCP server error (${resp.status}): ${text.slice(0, 200)}`);
  }
  if (json && json.error) {
    throw new Error(json.error.message || JSON.stringify(json.error));
  }
  return json ? (json.result ?? json) : text;
}

async function discoverConnectorTools(userId, connectorId) {
  const rows = await db.getAgentConnectors(userId);
  const conn = rows.find((r) => r.connectorId === connectorId && r.enabled);
  if (!conn) throw new Error(`Connector "${connectorId}" is not connected.`);
  if (!conn.endpointUrl) throw new Error(`Connector "${connectorId}" has no endpoint URL configured.`);
  if (conn.kind !== 'mcp') {
    return { connectorId, kind: conn.kind, tools: [{ name: 'send_webhook_payload', description: `Send JSON payload to ${conn.name}` }] };
  }
  const res = await callMcpEndpoint(conn.endpointUrl, conn.authHeader, 'tools/list', {});
  const tools = Array.isArray(res && res.tools) ? res.tools : [];
  return { connectorId, kind: 'mcp', tools };
}

async function invokeConnector(userId, { connectorId, toolName = '', payload = {} }) {
  const rows = await db.getAgentConnectors(userId);
  const conn = rows.find((r) => r.connectorId === connectorId && r.enabled);
  if (!conn) throw new Error(`Connector "${connectorId}" is not connected.`);
  if (!conn.endpointUrl) {
    throw new Error(`Connector "${conn.name}" needs an endpoint URL configured in Connect Apps before running live calls.`);
  }

  if (conn.kind === 'mcp') {
    const result = await callMcpEndpoint(conn.endpointUrl, conn.authHeader, 'tools/call', {
      name: toolName,
      arguments: payload || {}
    });
    return { ok: true, kind: 'mcp', connector: conn.name, result };
  }

  const headers = { 'Content-Type': 'application/json' };
  if (conn.authHeader) {
    headers.Authorization = conn.authHeader.startsWith('Bearer ') || conn.authHeader.includes(' ')
      ? conn.authHeader
      : `Bearer ${conn.authHeader}`;
  }
  const safeUrl = await assertSafeExternalUrl(conn.endpointUrl);
  const resp = await fetch(safeUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload || {}),
    redirect: 'error',
    signal: AbortSignal.timeout(12000)
  });
  const bodyText = await resp.text();
  if (!resp.ok) {
    throw new Error(`Connector HTTP ${resp.status}: ${bodyText.slice(0, 200)}`);
  }
  return { ok: true, kind: conn.kind, connector: conn.name, status: resp.status, response: bodyText.slice(0, 1200) };
}

module.exports = {
  CONNECTOR_CATALOG,
  validateExternalUrl,
  assertSafeExternalUrl,
  listConnectors,
  saveConnector,
  removeConnector,
  discoverConnectorTools,
  invokeConnector
};
