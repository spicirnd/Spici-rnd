// Real-time Server-Sent Events (SSE) broadcaster
const clients = new Set();
const clientUsers = new Map(); // res -> userId | null
const userSockets = new Map(); // userId -> Set<res>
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

function removeClient(res) {
  if (!clients.has(res)) return;
  clients.delete(res);
  const uid = clientUsers.get(res);
  clientUsers.delete(res);
  if (uid && userSockets.has(uid)) {
    const set = userSockets.get(uid);
    set.delete(res);
    if (set.size === 0) userSockets.delete(uid);
  }
  broadcastPresence();
}

function addClient(res, userId = null) {
  clients.add(res);
  clientUsers.set(res, userId || null);
  if (userId) {
    if (!userSockets.has(userId)) userSockets.set(userId, new Set());
    userSockets.get(userId).add(res);
  }
  broadcastPresence();
  res.on('close', () => removeClient(res));
  res.on('error', () => removeClient(res));
}

function broadcast(eventType = 'sync', payload = {}) {
  const data = JSON.stringify({ type: eventType, ts: Date.now(), ...payload });
  for (const res of clients) {
    try {
      res.write(`data: ${data}\n\n`);
    } catch {
      removeClient(res);
    }
  }
}

function sendToUser(userId, eventType = 'plan_updated', payload = {}) {
  if (!userId) return 0;
  const sockets = userSockets.get(userId);
  if (!sockets || sockets.size === 0) return 0;
  const body = JSON.stringify({ type: eventType, ts: Date.now(), ...payload });
  let sent = 0;
  for (const res of sockets) {
    try {
      res.write(`event: ${eventType}\ndata: ${body}\n\n`);
      sent += 1;
    } catch {
      removeClient(res);
    }
  }
  return sent;
}

function getClientCount() {
  return clients.size;
}

module.exports = { addClient, broadcast, sendToUser, getClientCount };
