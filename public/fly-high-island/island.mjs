import { ACTIONS, matchCommand, loadLearned, clearLearned, spokenReply } from './commands.mjs?v=8';
import { changedRegion } from '../fly-high/screen.mjs?v=8';

(() => {
  const $ = s => document.querySelector(s);
  const island = $('#island');
  const orbBtn = $('#orb-btn');
  const menuToggle = $('#menu-toggle');
  const menu = $('#menu');
  const orb = $('.orb');
  const statusEl = $('#status');
  const stopBtn = $('#stop');
  const pop = $('#pop');
  const transcriptEl = $('#transcript');
  const confirmCard = $('#confirm-card');
  const confirmText = $('#confirm-text');

  for (const h of [18, 34, 52, 30, 44, 22]) {
    const bar = document.createElement('i');
    bar.style.height = h + '%';
    bar.style.animationDelay = (-h / 40) + 's';
    orb.append(bar);
  }

  const IDLE_LABEL = 'Feel the vibes';
  const SPEED_DELAY = { '1': 400, '1.25': 300, '1.5': 200, '1.75': 100, '2': 0 };
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const synth = window.speechSynthesis;

  // Detect spoken language automatically (Telugu / Hindi / English) like Gemini.
  function detectLanguage(text, fallback = 'te') {
    if (/[\u0C00-\u0C7F]/u.test(text)) return 'te';
    if (/[\u0900-\u097F]/u.test(text)) return 'hi';
    if (/[A-Za-z]/.test(text)) return 'en';
    return fallback;
  }

  let lang = /^hi/i.test(navigator.language) ? 'hi' : /^te/i.test(navigator.language) ? 'te' : 'te';
  let speed = '1';
  let learned = loadLearned(safeStorage());
  let muted = false;
  let paused = false;
  let recognition = null;
  let screenStream = null;
  let screenTimer = null;
  let lastPixels = null;
  let screenChanged = false;
  let pendingConfirm = null;
  let lastEscape = -Infinity;
  let autoResume = false;
  let resetTimer = null;
  let restartTimer = null;

  function safeStorage() {
    try { return window.localStorage; } catch { return null; }
  }

  function syncLayout() {
    const hasPop = !transcriptEl.hidden || !confirmCard.hidden;
    pop.hidden = !hasPop;
    island.classList.toggle('expanded', hasPop || !menu.hidden);
    menuToggle.setAttribute('aria-expanded', String(!menu.hidden));
  }

  function setMenuOpen(open) {
    menu.hidden = !open;
    syncLayout();
  }

  function setState(state, message = IDLE_LABEL) {
    island.dataset.state = state;
    statusEl.textContent = message;
    const active = state === 'listening' || state === 'speaking' || state === 'confirm' || !!screenStream;
    stopBtn.hidden = !active;
  }

  function syncSpeed() {
    document.querySelectorAll('[data-speed]').forEach(b => b.classList.toggle('active', b.dataset.speed === speed));
  }

  function scheduleIdle(ms = 2400) {
    clearTimeout(resetTimer);
    resetTimer = setTimeout(() => {
      if (!recognition && !pendingConfirm && !paused) {
        transcriptEl.hidden = true;
        transcriptEl.textContent = '';
        syncLayout();
        setState('idle', IDLE_LABEL);
      }
    }, ms);
  }

  function silence() {
    try { synth?.cancel(); } catch { /* Optional browser API. */ }
  }

  function speak(text, onDone) {
    if (!synth || muted || paused || !text) { onDone?.(); return; }
    silence();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = `${lang}-IN`;
    utter.rate = Number(speed) || 1;
    utter.onstart = () => { if (!recognition && !paused) setState('speaking', statusEl.textContent); };
    utter.onend = utter.onerror = () => {
      if (!recognition && !pendingConfirm && !paused) setState('idle', IDLE_LABEL);
      onDone?.();
    };
    try { synth.speak(utter); } catch { onDone?.(); }
  }

  function stopMic() {
    const active = recognition;
    recognition = null;
    orbBtn.setAttribute('aria-pressed', 'false');
    try { active?.abort(); } catch { /* Ignore abort races. */ }
  }

  function stopScreen() {
    clearInterval(screenTimer);
    screenTimer = null;
    lastPixels = null;
    screenChanged = false;
    screenStream?.getTracks().forEach(t => t.stop());
    screenStream = null;
  }

  function startScreenObserver(stream) {
    const video = document.createElement('video');
    video.muted = video.playsInline = true;
    video.srcObject = stream;
    const probe = document.createElement('canvas');
    probe.width = 32;
    probe.height = 18;
    const ctx = probe.getContext('2d', { willReadFrequently: true });
    video.play().catch(() => {});
    screenTimer = setInterval(() => {
      if (!screenStream || video.readyState < 2 || !video.videoWidth) return;
      ctx.drawImage(video, 0, 0, 32, 18);
      const pixels = ctx.getImageData(0, 0, 32, 18).data;
      const diff = lastPixels && changedRegion(lastPixels, pixels);
      lastPixels = pixels;
      if (diff && !screenChanged) {
        screenChanged = true;
        if (recognition) setState('listening', 'Listening · Screen changed');
      } else if (!diff && screenChanged) {
        screenChanged = false;
        if (recognition) setState('listening', 'Listening…');
      }
    }, 600);
  }

  async function requestScreen() {
    if (screenStream || paused || !navigator.mediaDevices?.getDisplayMedia) return;
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      if (paused) { stream.getTracks().forEach(t => t.stop()); return; }
      screenStream = stream;
      stream.getVideoTracks()[0].onended = stopScreen;
      startScreenObserver(stream);
      if (recognition) setState('listening', 'Listening · Screen on');
    } catch {
      stopScreen();
    }
  }

  function closeConfirm() {
    pendingConfirm = null;
    confirmCard.hidden = true;
    syncLayout();
  }

  document.documentElement.classList.toggle('light', matchMedia('(prefers-color-scheme: light)').matches);

  function executeAction(actionId) {
    const action = ACTIONS[actionId];
    if (!action) return;
    closeConfirm();

    if (actionId === 'stop') return stopAll();
    if (actionId === 'clear') {
      clearLearned(safeStorage());
      learned = {};
      transcriptEl.hidden = true;
      transcriptEl.textContent = '';
      syncLayout();
      setState('idle', IDLE_LABEL);
      return;
    }
    if (actionId === 'mute' || actionId === 'unmute') {
      muted = actionId === 'mute';
      if (muted) silence();
      setState('idle', muted ? 'Muted' : IDLE_LABEL);
      scheduleIdle();
      return;
    }
    if (actionId === 'pause' || actionId === 'resume') {
      paused = actionId === 'pause';
      if (paused) {
        autoResume = false;
        stopMic();
        stopScreen();
        silence();
        closeConfirm();
        setState('paused', spokenReply(lang, 'paused'));
      } else {
        setState('idle', IDLE_LABEL);
        startMic();
      }
      return;
    }
    if (paused) { setState('paused', spokenReply(lang, 'paused')); return; }

    if (['te', 'hi', 'en'].includes(actionId)) {
      lang = actionId;
      document.documentElement.lang = lang;
      setState('idle', action.labelTe);
      speak(action.labelTe, () => { if (autoResume) startMic(); });
      scheduleIdle();
      return;
    }

    const label = lang === 'te' ? action.labelTe : action.label;
    const delay = SPEED_DELAY[speed] ?? 200;

    setTimeout(() => {
      if (paused) return;
      if (action.external || actionId === 'spici') {
        pendingConfirm = action;
        confirmText.textContent = spokenReply(lang, 'confirm', label);
        confirmCard.hidden = false;
        syncLayout();
        setState('confirm', label);
        speak(confirmText.textContent);
        $('#confirm-yes').focus({ preventScroll: true });
        return;
      }
      if (actionId === 'theme') {
        document.documentElement.classList.toggle('light');
        const msg = spokenReply(lang, 'done', label);
        setState('idle', msg);
        speak(msg);
        scheduleIdle();
      }
    }, delay);
  }

  function handleCommand(raw) {
    clearTimeout(resetTimer);
    const text = String(raw || '').trim().slice(0, 120);
    if (!text) return;
    // Automatically mirror the user's detected language.
    lang = detectLanguage(text, lang);
    document.documentElement.lang = lang;
    transcriptEl.textContent = text;
    transcriptEl.hidden = false;
    syncLayout();

    const match = matchCommand(text, learned);
    if (match.id !== 'unknown') {
      executeAction(match.id);
      return;
    }
    scheduleIdle(2200);
  }

  function queueRestart() {
    clearTimeout(restartTimer);
    if (!autoResume || paused || pendingConfirm || document.hidden) return;
    restartTimer = setTimeout(() => {
      if (autoResume && !recognition && !paused && !pendingConfirm && !document.hidden) startMic();
    }, 350);
  }

  function stopAll() {
    clearTimeout(resetTimer);
    clearTimeout(restartTimer);
    lastEscape = -Infinity;
    autoResume = false;
    stopMic();
    stopScreen();
    silence();
    closeConfirm();
    setMenuOpen(false);
    paused = false;
    transcriptEl.hidden = true;
    transcriptEl.textContent = '';
    syncLayout();
    setState('idle', IDLE_LABEL);
  }

  function startMic() {
    if (recognition) { autoResume = false; clearTimeout(restartTimer); stopMic(); setState('idle', IDLE_LABEL); return; }
    if (paused) return;
    if (!Recognition) { setState('idle', IDLE_LABEL); return; }
    clearTimeout(resetTimer);
    clearTimeout(restartTimer);
    silence();
    closeConfirm();
    autoResume = true;
    try {
      const rec = recognition = new Recognition();
      rec.lang = `${lang}-IN`;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      orbBtn.setAttribute('aria-pressed', 'true');
      setState('listening', screenStream ? 'Listening · Screen on' : 'Listening…');
      rec.onresult = event => {
        if (rec !== recognition) return;
        const result = event.results[event.results.length - 1];
        const text = (result?.[0]?.transcript || '').trim();
        if (text) {
          transcriptEl.textContent = text;
          transcriptEl.hidden = false;
          syncLayout();
        }
        if (result?.isFinal && text) {
          stopMic();
          handleCommand(text);
          queueRestart();
        }
      };
      rec.onerror = event => {
        if (rec !== recognition) return;
        stopMic();
        if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
          autoResume = false;
          setState('idle', IDLE_LABEL);
          return;
        }
        if (autoResume && event?.error === 'no-speech') queueRestart();
        else setState('idle', IDLE_LABEL);
      };
      rec.onend = () => {
        if (rec === recognition) {
          recognition = null;
          orbBtn.setAttribute('aria-pressed', 'false');
          if (!pendingConfirm && !paused) {
            transcriptEl.hidden = true;
            transcriptEl.textContent = '';
            syncLayout();
            setState('idle', IDLE_LABEL);
            queueRestart();
          }
        }
      };
      rec.start();
    } catch {
      autoResume = false;
      stopMic();
      setState('idle', IDLE_LABEL);
    }
  }

  orbBtn.onclick = () => {
    const turningOn = !recognition && !paused;
    startMic();
    if (turningOn && !screenStream) requestScreen();
  };
  menuToggle.onclick = () => setMenuOpen(menu.hidden);
  stopBtn.onclick = stopAll;
  $('#stop-menu').onclick = stopAll;

  document.querySelectorAll('[data-speed]').forEach(btn => {
    btn.onclick = () => {
      speed = btn.dataset.speed;
      syncSpeed();
    };
  });

  $('#confirm-yes').onclick = () => {
    const action = pendingConfirm;
    closeConfirm();
    transcriptEl.hidden = true;
    syncLayout();
    if (!action || paused) return;
    if (action.external) {
      window.open(action.url, '_blank', 'noopener,noreferrer');
      setState('idle', IDLE_LABEL);
    } else if (action.url) {
      location.href = action.url;
    }
  };
  $('#confirm-no').onclick = () => {
    closeConfirm();
    transcriptEl.hidden = true;
    syncLayout();
    setState('idle', IDLE_LABEL);
  };

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.repeat) return;
    const now = performance.now();
    if (now - lastEscape < 600) stopAll();
    else lastEscape = now;
  });

  document.addEventListener('pointerdown', event => {
    if (!menu.hidden && !island.contains(event.target)) { setMenuOpen(false); return; }
    if (recognition || paused || pendingConfirm || island.contains(event.target)) return;
    startMic();
  }, { passive: true });

  window.addEventListener('pagehide', stopAll);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { stopMic(); stopScreen(); silence(); }
  });

  syncSpeed();
  syncLayout();
  startMic();
})();
