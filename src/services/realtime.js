// Real-time Server-Sent Events (SSE) broadcaster
const clients = new Set();
let lastPresenceBroadcastAt = 0;
let pendingPresenceTimer = null;

function broadcastPresence() {
  const now = Date.now();
  const elapsed = now - lastPresenceBroadcastAt;
  if (elapsed >= 3000) {
    lastPresenceBroadcastAt = now;
    if (pendingPresenceTimer) {
      clearTimeout(pendingPresenceTimer);
      pendingPresenceTimer = null;
    }
    broadcast('presence', { count: clients.size });
    return;
  }
  if (!pendingPresenceTimer) {
    pendingPresenceTimer = setTimeout(() => {
      pendingPresenceTimer = null;
      lastPresenceBroadcastAt = Date.now();
      broadcast('presence', { count: clients.size });
    }, 3000 - elapsed);
    if (typeof pendingPresenceTimer.unref === 'function') pendingPresenceTimer.unref();
  }
}

function addClient(res) {
  clients.add(res);
  broadcastPresence();
  res.on('close', () => {
    clients.delete(res);
    broadcastPresence();
  });
}

function broadcast(eventType = 'sync', payload = {}) {
  const data = JSON.stringify({ type: eventType, ts: Date.now(), ...payload });
  for (const res of clients) {
    try {
      res.write(`data: ${data}\n\n`);
    } catch {
      clients.delete(res);
    }
  }
}

function getClientCount() {
  return clients.size;
}

module.exports = { addClient, broadcast, getClientCount };
