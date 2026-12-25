const test = require("node:test");
const assert = require("node:assert/strict");
const { browserBridge, validOrigin } = require("../app/browser-bridge");
const { translateCommand, search } = require("../app/jiwa-commands");
const { desktopRequest } = require("../app/desktop-voice");
const { local } = require("../app/commands");
const { Studio } = require("../app/studio");
const { Listener } = require("../app/wake");
const { normalizeBaseUrl } = require("../app/gateway-url");

test("Fly High wake words, Hinglish commands and Windows layouts", () => {
  const listener = new Listener();
  assert.equal(listener.hear("open notepad",1000), undefined);
  assert.equal(listener.hear("hey fly high",1000), "wake");
  assert.equal(listener.hear("open notepad",1001), "open notepad");
  assert.equal(listener.hear("open notepad",32000), undefined);
  assert.equal(listener.hear("stop",32000), "stop");
  assert.equal(translateCommand("Hey Fly High, neeche karo"), "scroll down");
  assert.equal(translateCommand("Hi Fly High, क्रोम खोलो"), "open chrome");
  assert.equal(search("youtube kholo"), "https://www.youtube.com/");
  assert.deepEqual(local("screenshot lo","en","win32"), { action: "save_screenshot" });
  assert.deepEqual(desktopRequest("Chrome aur Notepad side by side laga do","win32"),
    { kind: "layout", apps: ["chrome","notepad"], monitor: undefined });
  assert.throws(() => normalizeBaseUrl("https://example.com/v1"));
  assert.equal(normalizeBaseUrl("http://localhost:11434/v1"),"http://localhost:11434/v1");
});

test("Telugu commands, wake words and interruption stop words", () => {
  const { isStopWord } = require("../app/spici-live");
  const listener = new Listener();
  assert.equal(listener.hear("aagu", 1000), "stop");
  assert.equal(listener.hear("hey fly high kindiki", 1000), "scroll down");
  assert.equal(listener.hear("hey fly high notepad teruvu", 1000), "open notepad");
  assert.equal(translateCommand("హే ఫ్లై హై, కిందికి స్క్రోల్ చేయి"), "scroll down");
  assert.equal(translateCommand("నోట్‌ప్యాడ్ తెరువు"), "open notepad");
  assert.equal(translateCommand("పైకి"), "scroll up");
  assert.equal(translateCommand("డెస్క్‌టాప్ చూపించు", "win32"), "press meta+d");
  assert.deepEqual(local("స్క్రీన్ షాట్ తీసుకో", "te", "win32"), { action: "save_screenshot" });
  assert.equal(search("యూట్యూబ్‌లో తెలుగు పాటలు వెతుకు"), "https://www.youtube.com/results?search_query=" + encodeURIComponent("తెలుగు పాటలు"));
  assert.equal(isStopWord("ఆగు"), true);
  assert.equal(isStopWord("ruko"), true);
  assert.equal(isStopWord("open notepad"), false);
});

test("SPICI Live Gemini WS routing, interruption and FreeLLMAPI/Ollama fallback", async () => {
  const EventEmitter = require("node:events");
  const { SpiciLive, normalizeSpiciOrigin, normalizeFreeLlmUrl } = require("../app/spici-live");
  assert.throws(() => normalizeSpiciOrigin("http://remote.example"));
  assert.equal(normalizeSpiciOrigin("https://spici.example/path"), "https://spici.example");
  assert.equal(normalizeFreeLlmUrl("https://freellmapi.example/v1/chat/completions"), "https://freellmapi.example/v1");
  assert.equal(normalizeFreeLlmUrl("http://127.0.0.1:31415/v1"), "http://127.0.0.1:31415/v1");
  assert.throws(() => normalizeFreeLlmUrl("http://remote.example/v1"));
  assert.throws(() => normalizeFreeLlmUrl("https://user:pass@remote.example/v1"));
  const sent = [], audioChunks = [], calls = [];
  let stoppedAudio = 0, statusSeen = [];
  const fakeWs = new EventEmitter();
  fakeWs.readyState = 1;
  fakeWs.bufferedAmount = 0;
  fakeWs.send = (data) => sent.push(JSON.parse(data));
  fakeWs.close = () => { fakeWs.readyState = 3; };
  const fakeFetch = async (url, init) => {
    calls.push(url);
    if (url.endsWith("/api/ai/live-token")) {
      return { ok: true, json: async () => ({ token: "auth_tokens/test123", model: "models/gemini-4-live" }) };
    }
    if (url.includes("31415/v1/chat/completions")) {
      const body = JSON.parse(init.body);
      assert.ok(Array.isArray(body.messages));
      return { ok: true, json: async () => ({ choices: [{ message: { content: "FreeLLM answer" } }] }) };
    }
    throw Error("Unexpected URL: " + url);
  };
  const live = new SpiciLive("", {
    spiciUrl: "https://spici.example",
    freeLlmUrl: "http://127.0.0.1:31415/v1",
    language: "te",
    wsFactory: () => fakeWs,
    playAudio: (chunk) => audioChunks.push(chunk),
    stopAudio: () => { stoppedAudio++; },
    status: (s) => statusSeen.push(s),
    done: () => {},
    error: (e) => { throw Error(e); },
    act: async () => "Opened",
    workflow: () => null,
    numbers: () => undefined,
  }, fakeFetch);
  const opening = live.ensureLiveSocket();
  await new Promise((r) => setTimeout(r, 10));
  fakeWs.emit("open");
  assert.equal(sent[0].setup.model, "models/gemini-4-live");
  fakeWs.emit("message", JSON.stringify({ setupComplete: {} }));
  assert.equal(await opening, true);
  // 24kHz PCM chunk + barge-in interruption
  fakeWs.emit("message", JSON.stringify({
    serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: "audio/pcm;rate=24000", data: Buffer.alloc(4).toString("base64") } }] } },
  }));
  assert.equal(audioChunks.length, 1);
  fakeWs.emit("message", JSON.stringify({ serverContent: { interrupted: true } }));
  assert.equal(stoppedAudio, 1);
  // Tool call falls through to FreeLLMAPI
  fakeWs.emit("message", JSON.stringify({
    toolCall: { functionCalls: [{ id: "c1", name: "spici_langgraph_query", args: { query: "namaste explain karma", language: "en-IN" } }] },
  }));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(sent.at(-1).toolResponse.functionResponses[0].response.reply, "FreeLLM answer");
  assert.ok(calls.some((u) => u.includes("/api/ai/live-token")));
  assert.ok(calls.some((u) => u.includes("31415/v1/chat/completions")));
  live.close();
  // When FreeLLMAPI fails, falls back to local Ollama
  const replies = [];
  const fallbackLive = new SpiciLive("", {
    freeLlmUrl: "http://127.0.0.1:31415/v1",
    language: "en",
    ollamaModel: "qwen3-vl:2b-instruct",
    status: () => {},
    done: (m) => replies.push(m),
    error: (e) => { throw Error(e); },
    act: async () => "ok",
    workflow: () => null,
    numbers: () => undefined,
  }, async (url) => {
    if (url.includes("31415")) throw Error("offline");
    if (url.endsWith("/api/show")) return { ok: true, json: async () => ({ capabilities: ["completion"] }) };
    if (url.endsWith("/api/chat")) return { ok: true, json: async () => ({ message: { content: "Ollama answer" } }) };
    throw Error("Unexpected URL: " + url);
  });
  await fallbackLive.ask("hello from offline", null, null);
  assert.deepEqual(replies, ["Ollama answer"]);
  fallbackLive.close();
  // BYOK direct Gemini API key mints ephemeral token without needing a SPICI server URL
  let hitDirectGoogle = false;
  const byokWs = new EventEmitter();
  byokWs.readyState = 1; byokWs.bufferedAmount = 0;
  byokWs.send = () => {}; byokWs.close = () => { byokWs.readyState = 3; };
  const byok = new SpiciLive("", {
    geminiApiKey: "AIza-fake-test-key",
    language: "te",
    wsFactory: () => byokWs,
    status: () => {}, done: () => {}, error: (e) => { throw Error(e); },
    act: async () => "ok", workflow: () => null, numbers: () => undefined,
  }, async (url) => {
    if (url.startsWith("https://generativelanguage.googleapis.com/v1beta/auth_tokens?key=")) {
      hitDirectGoogle = true;
      return { ok: true, json: async () => ({ name: "auth_tokens/byok123" }) };
    }
    throw Error("Unexpected BYOK URL: " + url);
  });
  const byokOpen = byok.ensureLiveSocket();
  await new Promise((r) => setTimeout(r, 10));
  byokWs.emit("open");
  byokWs.emit("message", JSON.stringify({ setupComplete: {} }));
  assert.equal(await byokOpen, true);
  assert.equal(hitDirectGoogle, true);
  assert.equal(byok.sessionModel, "models/gemini-4-live");
  byok.close();
});

test("runtimeStatus reports Ollama vision, FreeLLMAPI and bundled runtimes honestly", async () => {
  const { runtimeStatus } = require("../app/local-services");
  const status = await runtimeStatus(async (url, init) => {
    if (url.endsWith("/api/tags")) return { ok: true, json: async () => ({ models: [{ name: "qwen3-vl:2b-instruct" }, { name: "llama3:latest" }] }) };
    if (url.endsWith("/api/show")) return { ok: true, json: async () => ({ capabilities: ["completion", "vision"] }) };
    if (url.endsWith("/health")) return { ok: false };
    if (url.includes("custom-free.example/v1/models")) {
      assert.equal(init.headers.Authorization, "Bearer test-free-key");
      return { ok: true };
    }
    throw Error("unexpected " + url);
  }, { whisper: "Z:/missing-whisper", llama: "Z:/missing-llama" }, {
    freeLlmUrl: "https://custom-free.example/v1",
    freeLlmKey: "test-free-key",
  });
  assert.equal(status.ollama.visionModels.length, 2);
  assert.equal(status.whisper.bundled, false);
  assert.equal(status.llama.bundled, false);
  assert.equal(status.freeLlm.reachable, true);
  assert.equal(status.freeLlm.authRequired, false);
});

test("Session-only routines, preferences and reminders", async () => {
  const studio = new Studio("win32");
  const now = Date.now();
  studio.init({ directory: ".", timer: false, now: () => now,
    storage: { isEncryptionAvailable: () => true } });
  assert.equal(studio.snapshot().persist,false);
  await studio.command({ op:"remember", name:"preferred browser", text:"Edge" });
  assert.equal(await studio.command({ op:"recall", name:"preferred browser" }),"Edge");
  await studio.command({ op:"save", name:"work mode", text:"open notepad" });
  assert.equal(studio.snapshot().routines.length,1);
  await studio.command(studio.parse("remind me in 2 minutes to take a break"));
  assert.equal(studio.snapshot().jobs[0].at, now + 120000);
  studio.close();
});

test("Paired browser requires the exact origin, token and desktop approval", async t => {
  const origin = "https://spici.example";
  for (const value of ["null", "http://remote.test", origin+"/x", "https://user@spici.example"])
    assert.equal(validOrigin(value), false);
  const { sendBridgeAction } = await import("../../../../public/fly-high-island/bridge.mjs");
  const submitted = [], panels = [];
  let approve = false, closed = false, stopped = false;
  const bridge = browserBridge({
    busy: () => false, closed: () => { closed=true; }, stop: full => { stopped = full; },
    confirm: async () => approve, submit: text => submitted.push(text),
    openPanel: panel => panels.push(panel),
  },0);
  t.after(bridge.close);
  const { token, port } = await bridge.open(origin);
  const call = (action, params={}, from=origin, key=token) =>
    sendBridgeAction(key, action, params, {fetchImpl: (url, init) =>
      fetch(url.replace(":47831",":"+port),{ ...init, headers:{...init.headers,Origin:from} })});
  const preflight = await fetch("http://127.0.0.1:"+port+"/v1/action", { method:"OPTIONS", headers:{Origin:origin} });
  assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
  await assert.rejects(call("ping",{},"https://other.example"), /403/);
  await assert.rejects(call("ping",{},origin,"0".repeat(64)), /403/);
  assert.equal((await call("ping")).companion,"fly-high");
  await call("open_panel",{panel:"voice"});
  assert.deepEqual(panels,["voice"]);
  await assert.rejects(call("open_panel",{panel:"invalid"}));
  assert.equal((await call("desktop_task",{text:"screenshot lo"})).reason,"cancelled");
  assert.deepEqual(submitted,[]);
  approve=true;
  const accepted = await call("desktop_task",{text:"Notepad kholo"});
  assert.equal(accepted.submitted,true);
  assert.ok(accepted.taskId);
  assert.deepEqual(submitted,["Notepad kholo"]);
  await assert.rejects(call("open_app",{app:"chrome"}), /allowlisted/);
  const rawBadApp = await fetch("http://127.0.0.1:"+port+"/v1/action", {
    method:"POST", headers:{"Content-Type":"application/json",Origin:origin,Authorization:"Bearer "+token},
    body: JSON.stringify({action:"open_app",app:"chrome"}),
  });
  assert.equal((await rawBadApp.json()).reason,"unsupported");
  assert.equal((await call("open_app",{app:"notepad"})).submitted,true);
  assert.equal((await call("pause")).paused,true);
  assert.equal((await call("desktop_task",{text:"scroll down"})).reason,"paused");
  assert.equal((await call("resume")).paused,false);
  assert.equal((await call("guide_point")).guided,true);
  bridge.record("done", "Completed");
  const feed = await call("activity",{since:0});
  assert.ok(feed.events.some(e => e.kind === "done" && e.text === "Completed"));
  await call("stop");
  assert.ok(stopped && closed);
});
