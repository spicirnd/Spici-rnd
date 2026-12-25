const http = require("node:http");
const { randomBytes, timingSafeEqual } = require("node:crypto");

const panels = new Set(["home", "voice", "models", "tasks", "history", "settings"]);
const allowApps = new Set(["whatsapp", "notepad"]);
function validOrigin(value) {
  if (typeof value !== "string" || value.length > 512) return false;
  const url = URL.parse(value);
  return !!url && url.origin === value && (url.protocol === "https:" ||
    (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)));
}

// The website gets no desktop transcript, screenshot, file path or credential.
function browserBridge(actions, port = 47831) {
  let session;
  let seq = 0;
  let taskSeq = 0;
  let paused = false;
  const events = [];
  function record(kind, text = "") {
    const safeKind = String(kind || "status").slice(0, 32);
    const safeText = String(text || "").replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/gu, " ").trim().slice(0, 120);
    events.push({ seq: ++seq, kind: safeKind, text: safeText, at: Date.now() });
    if (events.length > 25) events.splice(0, events.length - 25);
  }
  function close() {
    const previous = session;
    session = null;
    paused = false;
    if (!previous) return;
    previous.pending?.abort();
    previous.server.close();
    previous.server.closeIdleConnections();
    record("disconnected", "Bridge disconnected");
    actions.closed();
  }
  async function open(origin) {
    if (!validOrigin(origin)) throw Error("Enter the exact HTTPS or localhost origin shown in Fly High.");
    if (session) throw Error("Disconnect the existing browser first.");
    const token = randomBytes(32).toString("hex");
    const expected = Buffer.from("Bearer " + token);
    const current = { pending: null };
    const server = current.server = http.createServer({ maxHeaderSize: 4096 }, async (req, res) => {
      const reply = (code, body) => {
        if (res.writableEnded || res.destroyed) return;
        res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store", Connection: "close" });
        res.end(body ? JSON.stringify(body) : undefined);
      };
      const ok = (body = {}) => reply(200, { ok: true, ...body });
      const fail = reason => reply(200, { ok: false, reason });
      if (session !== current || req.headers.origin !== origin ||
          req.headers.host !== "127.0.0.1:" + server.address().port || req.url !== "/v1/action") return reply(403);
      res.setHeader("Access-Control-Allow-Origin", origin);
      if (req.method === "OPTIONS") {
        res.setHeader("Access-Control-Allow-Methods", "POST");
        res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
        res.setHeader("Access-Control-Allow-Private-Network", "true");
        return reply(204);
      }
      const supplied = Buffer.from(req.headers.authorization || "");
      if (req.method !== "POST" || req.headers["content-type"] !== "application/json" ||
          supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return reply(403);
      try {
        const chunks = [];
        let total = 0;
        for await (const chunk of req) {
          total += chunk.length;
          if (total > 8192) return reply(413);
          chunks.push(chunk);
        }
        const { action, text, panel, app, since } = JSON.parse(Buffer.concat(chunks).toString());
        if (session !== current) return reply(403);
        if (action === "ping" || action === "status")
          return ok({ platform: "windows", desktop: true, companion: "fly-high", busy: actions.busy(), paused, lastSeq: seq });
        if (action === "activity") {
          const cursor = Number.isInteger(since) && since >= 0 ? since : 0;
          return ok({ events: events.filter(e => e.seq > cursor), lastSeq: seq, busy: actions.busy(), paused });
        }
        if (action === "pause") {
          paused = true;
          actions.pause?.();
          record("paused", "Paused from browser");
          return ok({ paused: true });
        }
        if (action === "resume") {
          paused = false;
          actions.resume?.();
          record("resumed", "Resumed from browser");
          return ok({ paused: false });
        }
        if (action === "guide_point") {
          actions.guidePoint?.();
          record("guide", "Guide requested");
          return ok({ guided: true });
        }
        if (action === "stop" || action === "cancel_task") {
          current.pending?.abort();
          record(action === "stop" ? "stopped" : "cancelled", action === "stop" ? "Stopped from browser" : "Task cancelled");
          ok();
          actions.stop(action === "stop");
          if (action === "stop") close();
          return;
        }
        if (action === "open_panel" && panels.has(panel)) {
          actions.openPanel(panel);
          record("panel", "Opened " + panel);
          return ok();
        }
        if (action === "open_app") {
          if (!allowApps.has(app)) return fail("unsupported");
          if (paused) return fail("paused");
          if (current.pending || actions.busy()) return fail("busy");
          const task = current.pending = new AbortController();
          const timeout = setTimeout(() => task.abort(), 45000);
          res.on("close", () => { if (!res.writableEnded) task.abort(); });
          try {
            const label = "open " + app;
            const accepted = await actions.confirm(origin, label, task.signal);
            if (!accepted || task.signal.aborted || session !== current) {
              record("cancelled", "Open " + app + " declined");
              return fail("cancelled");
            }
            if (actions.busy()) return fail("busy");
            const taskId = "fh-" + (++taskSeq);
            record("submitted", "Opening " + app);
            await (actions.openApp ? actions.openApp(app, task.signal) : actions.submit(label, task.signal));
            if (task.signal.aborted) return fail("cancelled");
            return ok({ submitted: true, taskId });
          } finally {
            clearTimeout(timeout);
            current.pending = null;
          }
        }
        if (action !== "desktop_task" || typeof text !== "string" || !text.trim() ||
            text.length > 800 || /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/u.test(text))
          return fail("unsupported");
        if (paused) return fail("paused");
        if (current.pending || actions.busy()) return fail("busy");
        const task = current.pending = new AbortController();
        const timeout = setTimeout(() => task.abort(), 45000);
        res.on("close", () => { if (!res.writableEnded) task.abort(); });
        try {
          const accepted = await actions.confirm(origin, text, task.signal);
          if (!accepted || task.signal.aborted || session !== current) {
            record("cancelled", "Task declined on desktop");
            return fail("cancelled");
          }
          if (actions.busy()) return fail("busy");
          const taskId = "fh-" + (++taskSeq);
          record("submitted", "Task approved");
          // Submission is acknowledged separately from completion in the desktop activity feed.
          await actions.submit(text.trim(), task.signal);
          if (task.signal.aborted) return fail("cancelled");
          ok({ submitted: true, taskId });
        } finally {
          clearTimeout(timeout);
          current.pending = null;
        }
      } catch { reply(400); }
    });
    server.headersTimeout = server.requestTimeout = 10000;
    session = current;
    try {
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, "127.0.0.1", resolve);
      });
      if (session !== current) { server.close(); throw Error(); }
      return { token, port: server.address().port };
    } catch {
      if (session === current) close();
      throw Error("Bridge unavailable. Disconnect the other Fly High controller and try again.");
    }
  }
  return { open, close, cancel: () => session?.pending?.abort(), record };
}
module.exports = { browserBridge, validOrigin };
