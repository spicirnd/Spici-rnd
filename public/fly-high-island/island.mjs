import { ACTIONS, matchCommand, loadLearned, clearLearned, spokenReply } from './commands.mjs?v=10';
import { changedRegion } from '../fly-high/screen.mjs?v=10';

(() => {
  const $ = s => document.querySelector(s);
  const island = $('#island');
  const orbBtn = $('#orb-btn');
  const backSpici = $('#back-spici');
  const orb = $('.orb');
  const statusEl = $('#status');
  const holdBtn = $('#hold');
  const stopBtn = $('#stop');
  const PAUSE_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M7 5h3.5v14H7zm6.5 0H17v14h-3.5z"/></svg>';
  const PLAY_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M8 5v14l11-7z"/></svg>';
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
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const synth = window.speechSynthesis;

  function detectLanguage(text, fallback = 'te') {
    if (/[\u0C00-\u0C7F]/u.test(text)) return 'te';
    if (/[\u0900-\u097F]/u.test(text)) return 'hi';
    if (/[A-Za-z]/.test(text)) return 'en';
    return fallback;
  }

  let lang = /^hi/i.test(navigator.language) ? 'hi' : 'te';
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
    island.classList.toggle('expanded', hasPop);
  }

  function setState(state, message = IDLE_LABEL) {
    island.dataset.state = state;
    statusEl.textContent = message;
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
      setPaused(actionId === 'pause');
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
  }

  function handleCommand(raw) {
    clearTimeout(resetTimer);
    const text = String(raw || '').trim().slice(0, 120);
    if (!text) return;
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

  function setPaused(next) {
    paused = next;
    holdBtn.setAttribute('aria-pressed', String(paused));
    holdBtn.setAttribute('aria-label', paused ? 'Resume' : 'Hold');
    holdBtn.title = paused ? 'Resume' : 'Hold';
    holdBtn.innerHTML = paused ? PLAY_SVG : PAUSE_SVG;
    if (paused) {
      autoResume = false;
      clearTimeout(restartTimer);
      stopMic();
      silence();
      closeConfirm();
      setState('paused', 'On Hold');
    } else {
      setState('idle', IDLE_LABEL);
      startMic();
    }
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
    paused = false;
    holdBtn.setAttribute('aria-pressed', 'false');
    holdBtn.setAttribute('aria-label', 'Hold');
    holdBtn.innerHTML = PAUSE_SVG;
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
    if (paused) { setPaused(false); return; }
    const turningOn = !recognition;
    startMic();
    if (turningOn && !screenStream) requestScreen();
  };
  backSpici.onclick = () => stopAll();
  holdBtn.onclick = () => setPaused(!paused);
  stopBtn.onclick = stopAll;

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
    if (recognition || paused || pendingConfirm || island.contains(event.target)) return;
    startMic();
  }, { passive: true });

  window.addEventListener('pagehide', stopAll);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { stopMic(); stopScreen(); silence(); }
  });

  syncLayout();
  startMic();
})();
