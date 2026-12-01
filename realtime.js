// Real-time Server-Sent Events (SSE) broadcaster
const clients = new Set();

function addClient(res) {
  clients.add(res);
  res.on('close', () => {
    clients.delete(res);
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
