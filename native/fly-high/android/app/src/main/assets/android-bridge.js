/* Android WebView bridge for the exact Windows Fly High (fly-high.html) UI.
 * Pure BYOK: keys are encrypted on device via Android Keystore (AES-GCM) and
 * sent only to the provider the user selects — never to SPICI.
 */
(function () {
  const listeners = { event: [], level: [], transcript: [] };
  const native = window.FlyHighAndroid;
  const SERVICES = [
    { name: "OpenAI", connection: "openai", model: "gpt-6.1-terra", rx: /^sk-(?:proj|svcacct|admin)-/ },
    { name: "Google", connection: "gemini", model: "gemini-4-live", rx: /^(?:AIza|AQ\.)/ },
    { name: "OpenRouter", connection: "openrouter", model: "openai/gpt-6.1-terra", rx: /^sk-or-/ },
    { name: "Vercel", connection: "vercel", model: "openai/gpt-6.1-terra", rx: /^vck_/ },
    { name: "DeepSeek", connection: "deepseek", model: "deepseek-flash", rx: null },
    { name: "TrustedRouter", connection: "trustedrouter", model: "anthropic/claude-haiku-5.5", rx: /^tr[-_]/ },
    { name: "AI/ML API", connection: "aimlapi", model: "openai/gpt-6.1-terra", rx: null },
  ];

  function emit(kind, payload) {
    for (const fn of listeners[kind]) {
      try { fn(payload); } catch {}
    }
  }
  window.__flyHighEmit = (kind, json) => {
    let data = json;
    if (typeof json === "string" && kind === "event") {
      try { data = JSON.parse(json); } catch { return; }
    }
    emit(kind, data);
  };

  function getState() {
    try {
      const raw = native ? native.getState() : "{}";
      return JSON.parse(raw || "{}");
    } catch {
      return { provider: "local", configured: false, review: "matters", theme: "system", barVisible: false };
    }
  }

  function recognize(key) {
    const k = String(key || "").trim();
    if (!k) return null;
    for (const s of SERVICES) if (s.rx && s.rx.test(k)) return s;
    return null;
  }

  function openKeyModal() {
    const old = document.getElementById("androidKeyModal");
    if (old) old.remove();
    let chosen = null;
    const overlay = document.createElement("div");
    overlay.id = "androidKeyModal";
    overlay.style.cssText =
      "position:fixed;inset:0;z-index:9999;background:rgba(15,17,21,.55);display:flex;align-items:center;justify-content:center;padding:16px;";
    const card = document.createElement("div");
    card.style.cssText =
      "background:var(--card,#fff);color:var(--ink,#18181b);border:1px solid var(--line,#e4e4e7);border-radius:16px;padding:20px;width:100%;max-width:440px;box-shadow:0 20px 50px rgba(0,0,0,.22);font:inherit;";
    const title = document.createElement("h2");
    title.textContent = "Paste your API key";
    title.style.cssText = "margin:0 0 6px;font-size:22px;";
    const sub = document.createElement("p");
    sub.textContent = "Fly High works out who it’s from and saves it encrypted on this device.";
    sub.style.cssText = "margin:0 0 14px;opacity:.75;font-size:14px;";
    const input = document.createElement("input");
    input.type = "text";
    input.placeholder = "Paste a key";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.style.cssText =
      "width:100%;box-sizing:border-box;padding:12px;border-radius:10px;border:2px solid #2563eb;font-size:15px;font-family:monospace;";
    const sec = document.createElement("p");
    sec.textContent = "Encrypted on this device. Only ever sent to the service it belongs to.";
    sec.style.cssText = "margin:10px 0;font-size:12px;color:#0f766e;";
    const chips = document.createElement("div");
    chips.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 16px;";
    const status = document.createElement("p");
    status.style.cssText = "margin:0 0 10px;font-size:13px;min-height:18px;";
    const btns = document.createElement("div");
    btns.style.cssText = "display:flex;justify-content:flex-end;gap:8px;";
    const cancel = document.createElement("button");
    cancel.textContent = "Cancel";
    cancel.onclick = () => overlay.remove();
    const save = document.createElement("button");
    save.className = "primary";
    save.textContent = "Continue";
    save.disabled = true;

    const chipEls = SERVICES.map((s) => {
      const b = document.createElement("button");
      b.textContent = s.name;
      b.type = "button";
      b.style.cssText = "padding:6px 10px;border-radius:8px;font-size:13px;";
      b.onclick = () => {
        chosen = s;
        sync();
      };
      chips.appendChild(b);
      return { s, b };
    });

    function sync() {
      const val = input.value.trim();
      input.type = val ? "password" : "text";
      const auto = recognize(val);
      if (auto) chosen = auto;
      for (const item of chipEls) {
        item.b.setAttribute("aria-pressed", String(chosen === item.s));
        item.b.style.outline = chosen === item.s ? "2px solid #2563eb" : "none";
      }
      status.textContent = chosen ? chosen.name + " · " + chosen.model : "";
      save.disabled = !val || !chosen;
    }
    input.oninput = sync;
    save.onclick = () => {
      const val = input.value.trim();
      if (!val || !chosen) return;
      const ok = native ? native.saveApiKey(chosen.connection, chosen.model, val) : false;
      input.value = "";
      if (!ok) {
        status.textContent = "Could not save key on this device.";
        return;
      }
      overlay.remove();
      const next = getState();
      emit("event", next);
      if (typeof toast === "function") toast("Saved " + chosen.name + " key");
    };
    btns.append(cancel, save);
    card.append(title, sub, input, sec, chips, status, btns);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    input.focus();
  }

  function injectSetupGuide() {
    const models = document.getElementById("models");
    if (!models || document.getElementById("androidNotifCard")) return;
    const card = document.createElement("article");
    card.id = "androidNotifCard";
    const h = document.createElement("h3");
    h.textContent = "Quick setup & notification bar";
    const summary = document.createElement("p");
    summary.id = "androidSetupSummary";
    summary.style.cssText = "margin:4px 0 12px;font-weight:600;";
    const list = document.createElement("div");
    list.style.cssText = "display:flex;flex-direction:column;gap:8px;margin-bottom:12px;";

    function makeRow(id, label, hint, btnText, onClick) {
      const row = document.createElement("div");
      row.id = id;
      row.style.cssText =
        "display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:1px solid var(--line,#e4e4e7);border-radius:10px;";
      const left = document.createElement("div");
      const title = document.createElement("div");
      title.style.cssText = "font-weight:600;font-size:14px;";
      const badge = document.createElement("span");
      badge.className = "stepBadge";
      badge.style.cssText = "margin-right:6px;font-weight:700;";
      const name = document.createElement("span");
      name.textContent = label;
      title.append(badge, name);
      const sub = document.createElement("small");
      sub.textContent = hint;
      sub.style.cssText = "display:block;opacity:.75;";
      left.append(title, sub);
      const btn = document.createElement("button");
      btn.textContent = btnText;
      btn.type = "button";
      btn.onclick = onClick;
      row.append(left, btn);
      list.appendChild(row);
      return { row, badge, btn, sub };
    }

    const rNotif = makeRow(
      "stepNotif",
      "1. Notifications",
      "Tap Allow so the Stop & Listen bar can appear.",
      "Allow",
      () => native && native.requestNotifPermission(),
    );
    const rMic = makeRow(
      "stepMic",
      "2. Microphone",
      "Tap Allow for voice commands (only listens when you start).",
      "Allow",
      () => native && native.requestMicPermission(),
    );
    const rBar = makeRow(
      "stepBar",
      "3. Top notification bar",
      "Pin Fly High controls in your notification shade.",
      "Enable",
      () => native && native.setNotificationBar(!getState().barVisible),
    );
    const rKey = makeRow(
      "stepKey",
      "4. Your API key",
      "Paste your Gemini / OpenAI key (encrypted on device).",
      "Add key",
      () => openKeyModal(),
    );

    const footer = document.createElement("div");
    footer.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;align-items:center;";
    const settingsBtn = document.createElement("button");
    settingsBtn.type = "button";
    settingsBtn.textContent = "Open Android Settings";
    settingsBtn.onclick = () => native && native.openAppSettings();
    const note = document.createElement("small");
    note.textContent = "If a prompt doesn’t pop up, open Settings → Permissions and turn it on.";
    note.style.cssText = "opacity:.7;";
    footer.append(settingsBtn, note);

    function setStep(r, done, doneText, todoText, activeBtn) {
      r.badge.textContent = done ? "✓" : "○";
      r.badge.style.color = done ? "#15803d" : "#6b7280";
      r.row.style.borderColor = done ? "#16a34a" : "var(--line,#e4e4e7)";
      r.btn.textContent = done ? doneText : todoText;
      r.btn.className = done ? "" : "primary";
      r.btn.disabled = done && !activeBtn;
    }

    function refreshChecklist(s) {
      const state = s || getState();
      const notif = !!state.notifPermission;
      const mic = !!state.micPermission;
      const bar = !!state.barVisible;
      const key = !!state.configured;
      setStep(rNotif, notif, "On ✓", "Allow", false);
      setStep(rMic, mic, "On ✓", "Allow", false);
      setStep(rBar, bar, "Hide", "Enable", true);
      setStep(rKey, key, "Change", "Add key", true);
      const count = [notif, mic, bar, key].filter(Boolean).length;
      summary.textContent =
        count === 4 ? "✓ All set! Fly High is ready." : count + " / 4 steps turned on";
      summary.style.color = count === 4 ? "#15803d" : "inherit";
    }

    card.append(h, summary, list, footer);
    const pair = document.getElementById("browserPair");
    if (pair) pair.before(card);
    else models.appendChild(card);
    listeners.event.push(refreshChecklist);
    refreshChecklist();
  }

  window.pilot = {
    level: (fn) => listeners.level.push(fn),
    transcript: (fn) => listeners.transcript.push(fn),
    watch: (fn) => listeners.event.push(fn),
    send: async (op, data) => {
      if (op === "state") return getState();
      if (op === "key" || op === "ai" || op === "main") {
        openKeyModal();
        return getState();
      }
      if (op === "bar") {
        const s = getState();
        if (native) native.setNotificationBar(!s.barVisible);
        return getState();
      }
      if (op === "voice" || op === "dictate") {
        if (native) native.listen();
        return getState();
      }
      if (op === "stop") {
        if (native) native.stop();
        return getState();
      }
      if (op === "theme") {
        if (native) native.setTheme(String(data || "system"));
        return getState();
      }
      if (op === "language") {
        if (native) native.setLanguage(String(data || "en"));
        return getState();
      }
      if (op === "send" && typeof data === "string") {
        if (native) native.submitText(data);
        return getState();
      }
      if (op === "forgetKey") {
        if (native) native.clearApiKey();
        return getState();
      }
      return getState();
    },
  };

  document.addEventListener("DOMContentLoaded", () => {
    injectSetupGuide();
    const s = getState();
    if (s.theme) document.documentElement.dataset.theme = s.theme;
  });
})();
