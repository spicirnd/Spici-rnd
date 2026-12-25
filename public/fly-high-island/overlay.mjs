import { ACTIONS, matchCommand, loadLearned, spokenReply } from './commands.mjs?v=25';
import { changedRegion } from '../fly-high/screen.mjs?v=25';
import { converse } from '../fly-high/core.mjs?v=25';
import { sendBridgeAction, validBridgeToken } from './bridge.mjs?v=25';

const STYLES = `
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  .island {
    position: fixed;
    top: max(4px, env(safe-area-inset-top));
    left: 50%;
    transform: translateX(-50%);
    z-index: 2147483000;
    background: #000000;
    color: #f8fafc;
    border-radius: 999px;
    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.55);
    touch-action: manipulation;
    font: 14px/1.35 system-ui, -apple-system, "Segoe UI", sans-serif;
    transition: width 260ms cubic-bezier(0.22, 1, 0.36, 1), border-radius 260ms cubic-bezier(0.22, 1, 0.36, 1), padding 220ms cubic-bezier(0.22, 1, 0.36, 1);
    overflow: hidden;
  }
  .island.compact {
    width: 140px;
    height: 32px;
    padding: 0 10px;
    border-radius: 999px;
  }
  .island.expanded {
    width: min(368px, calc(100vw - 24px));
    padding: 18px 18px 20px;
    border-radius: 34px;
  }
  button:focus-visible { outline: 2px solid #38e8d0; outline-offset: 2px; }

  /* State 1: Exact compact Dynamic Island pill */
  .compact-bar {
    width: 100%; height: 100%; border: 0; padding: 0; background: transparent;
    color: inherit; cursor: pointer; display: flex; align-items: center;
    justify-content: space-between; -webkit-tap-highlight-color: transparent;
  }
  .compact-icon {
    width: 24px; height: 24px; border-radius: 6px; object-fit: cover; flex-shrink: 0;
    display: block; background: #fff;
  }

  /* Animated vertical teal waveform bars */
  .wave {
    display: inline-flex; align-items: center; gap: 2.5px; height: 20px; flex-shrink: 0;
  }
  .wave i {
    display: block; width: 2.5px; border-radius: 99px; background: #2ee6a6;
    height: 32%; transform-origin: center; animation: none;
  }
  .wave i:nth-child(1) { height: 34%; animation-delay: -0.1s; }
  .wave i:nth-child(2) { height: 74%; animation-delay: -0.35s; }
  .wave i:nth-child(3) { height: 100%; animation-delay: -0.2s; }
  .wave i:nth-child(4) { height: 62%; animation-delay: -0.45s; }
  .wave i:nth-child(5) { height: 38%; animation-delay: -0.15s; }
  .island[data-state="listening"] .wave i,
  .island[data-state="speaking"] .wave i {
    animation: eq 0.72s ease-in-out infinite alternate;
  }
  .island[data-state="thinking"] .wave i {
    background: #f5b041;
    animation: eq 0.9s ease-in-out infinite alternate;
  }
  .island[data-state="confirm"] .wave i {
    background: #f59e0b;
    animation: eq 1.1s ease-in-out infinite alternate;
  }
  .island[data-state="paused"] .wave i {
    background: rgba(148, 163, 184, 0.45);
    animation: none !important;
    transform: scaleY(0.32) !important;
  }
  .island[data-state="idle"] .wave i {
    animation: none;
    transform: scaleY(0.42);
  }
  @keyframes eq {
    0% { transform: scaleY(0.28); }
    100% { transform: scaleY(1); }
  }

  /* State 2: Exact expanded black Dynamic Island card */
  .card-view { display: flex; flex-direction: column; gap: 14px; }
  .card-head {
    display: flex; align-items: center; gap: 14px;
    border: 0; padding: 0; background: transparent; color: inherit;
    text-align: left; cursor: pointer; width: 100%;
    -webkit-tap-highlight-color: transparent;
  }
  .app-icon {
    width: 48px; height: 48px; border-radius: 12px; object-fit: cover;
    background: #fff; flex-shrink: 0; display: block;
    box-shadow: 0 4px 12px rgba(255, 255, 255, 0.08);
  }
  .meta { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .brand {
    font-size: 17px; font-weight: 800; letter-spacing: -0.025em; line-height: 1.2;
    background: linear-gradient(90deg, #fde68a 0%, #f5b041 55%, #fb7185 100%);
    -webkit-background-clip: text; background-clip: text; color: transparent;
  }
  .status {
    font-size: 13.5px; color: #9ca3af; white-space: nowrap;
    overflow: hidden; text-overflow: ellipsis;
  }
  .activity-track {
    position: relative; width: 100%; height: 4px; border-radius: 99px;
    background: rgba(255, 255, 255, 0.16); overflow: hidden;
  }
  .activity-fill {
    position: absolute; inset: 0; width: 38%; border-radius: 99px;
    background: linear-gradient(90deg, transparent, #2ee6a6, transparent);
    transform: translateX(-100%); animation: none;
  }
  .island[data-state="listening"] .activity-fill,
  .island[data-state="speaking"] .activity-fill {
    animation: glide 1.8s ease-in-out infinite;
  }
  .island[data-state="thinking"] .activity-fill {
    background: linear-gradient(90deg, transparent, #f5b041, transparent);
    animation: glide 1.2s ease-in-out infinite;
  }
  .island[data-state="paused"] .activity-fill { display: none; }
  @keyframes glide {
    0% { transform: translateX(-100%); }
    100% { transform: translateX(300%); }
  }
  .transcript {
    margin: 0; padding: 8px 12px; border-radius: 14px;
    background: rgba(255, 255, 255, 0.08); color: #e5e7eb; font-size: 13px;
  }
  .confirm-box {
    border-radius: 16px; padding: 10px 12px;
    background: rgba(245, 158, 11, 0.14);
    border: 1px solid rgba(245, 158, 11, 0.45);
    display: flex; flex-direction: column; gap: 8px;
  }
  .confirm-box p { margin: 0; font-size: 13px; color: #fef3c7; }
  .confirm-row { display: flex; gap: 8px; }
  .primary {
    border: 0; background: #2ee6a6; color: #041b13; border-radius: 999px;
    padding: 8px 16px; font: inherit; font-size: 13px; font-weight: 700; cursor: pointer;
  }
  .ghost {
    border: 1px solid rgba(255, 255, 255, 0.22); background: rgba(255, 255, 255, 0.08);
    color: #fff; border-radius: 999px; padding: 8px 16px; font: inherit; font-size: 13px; cursor: pointer;
  }
  .controls {
    display: flex; align-items: center; justify-content: center; gap: 20px; padding-top: 2px;
  }
  .ctl-btn, .hold-btn, .end-btn {
    width: 48px; height: 48px; border: 0; border-radius: 50%;
    display: grid; place-items: center; cursor: pointer; color: #fff;
    -webkit-tap-highlight-color: transparent; flex-shrink: 0;
  }
  .ctl-btn, .hold-btn {
    background: rgba(255, 255, 255, 0.16);
    border: 1px solid rgba(255, 255, 255, 0.18);
  }
  .ctl-btn[aria-pressed="true"], .hold-btn[aria-pressed="true"] {
    background: #f5b041; border-color: #fde68a; color: #111827;
  }
  .end-btn {
    background: #e11d48;
    box-shadow: 0 6px 20px rgba(225, 29, 72, 0.5);
  }
  @media (prefers-reduced-motion: reduce) {
    *, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; }
  }
`;

const WAVE_HTML = '<span class="wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>';
const MIC_ON_SVG = '<svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path fill="currentColor" d="M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3zm5-3a1 1 0 1 0-2 0 3 3 0 0 1-6 0 1 1 0 1 0-2 0 5 5 0 0 0 4 4.9V19H8a1 1 0 1 0 0 2h8a1 1 0 1 0 0-2h-3v-3.1A5 5 0 0 0 17 11z"/></svg>';
const MIC_OFF_SVG = '<svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path fill="currentColor" d="M4.3 2.9 2.9 4.3 9 10.4V11a3 3 0 0 0 5.1 2.1l1.5 1.5A5 5 0 0 1 7 11a1 1 0 1 0-2 0 7 7 0 0 0 6 6.9V19H8a1 1 0 1 0 0 2h8a1 1 0 1 0 0-2h-3v-1.1a7 7 0 0 0 4.1-2.1l2.6 2.6 1.4-1.4L4.3 2.9zM15 10.9V6a3 3 0 0 0-5.8-1L15 10.9z"/></svg>';
const SPK_ON_SVG = '<svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path fill="currentColor" d="M3 9v6h4l5 4V5L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>';
const SPK_OFF_SVG = '<svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path fill="currentColor" d="M4.3 2.9 2.9 4.3 7.6 9H3v6h4l5 4v-5.6l4.4 4.4A6.9 6.9 0 0 1 14 18.7v2.1a9 9 0 0 0 3.8-1.6l1.9 1.9 1.4-1.4L4.3 2.9zM12 5l-2.3 1.8L12 9.1V5zm4.5 7A4.5 4.5 0 0 0 14 8v1.2l2.4 2.4c.1-.2.1-.4.1-.6z"/></svg>';
const PAUSE_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M7 5h3.5v14H7zm6.5 0H17v14h-3.5z"/></svg>';
const PLAY_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M8 5v14l11-7z"/></svg>';
const END_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 9c-2.6 0-5.1.8-7.2 2.2-.8.5-1.1 1.5-.7 2.4l1 2.2c.3.7 1.1 1 1.8.8l2.5-.8c.6-.2 1-.8.9-1.4l-.2-1.9c1.2-.3 2.5-.3 3.8 0l-.2 1.9c-.1.6.3 1.2.9 1.4l2.5.8c.7.2 1.5-.1 1.8-.8l1-2.2c.4-.9.1-1.9-.7-2.4C17.1 9.8 14.6 9 12 9z"/></svg>';

function detectLanguage(text, fallback = 'te') {
  if (/[\u0C00-\u0C7F]/u.test(text)) return 'te';
  if (/[\u0900-\u097F]/u.test(text)) return 'hi';
  if (/[A-Za-z]/.test(text)) return 'en';
  return fallback;
}

(() => {
  if (window.spiciFlyHighOverlay) return;
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const synth = window.speechSynthesis;
  let host, root, island, compactBar, cardView, cardHead, statusEl, muteMicBtn, muteSpiciBtn, holdBtn, endBtn, transcriptEl, confirmCard, confirmText, confirmYes, confirmNo;
  let lang = /^hi/i.test(navigator.language) ? 'hi' : 'te';
  let learned = {};
  let expanded = false;
  let micMuted = false, spiciMuted = false;
  let paused = false, recognition = null, screenStream = null, screenTimer = null;
  let lastPixels = null, screenChanged = false, pendingConfirm = null;
  let autoResume = false, restartTimer = null, resetTimer = null, lastEscape = -Infinity;
  let activeTurn = null, sessionHistory = [], wakeLock = null, bridgeToken = '';
  let activeAudio = null, activeAudioAbort = null, activeAudioUrl = null, speakGen = 0;

  function safeStorage() { try { return window.localStorage; } catch { return null; } }

  function mount() {
    if (host) return;
    host = document.createElement('div');
    host.id = 'spici-fly-high-host';
    root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>${STYLES}</style>
      <section class="island compact" data-state="idle" aria-label="Fly High Feel the vibes">
        <button type="button" class="compact-bar" aria-label="Expand Fly High controls" aria-expanded="false">
          <img class="compact-icon" src="/spici-icon-192.png" alt="Spici">
          ${WAVE_HTML}
        </button>
        <div class="card-view" hidden>
          <button type="button" class="card-head" aria-label="Collapse Fly High" aria-expanded="true">
            <img class="app-icon" src="/spici-icon-192.png" alt="Spici">
            <span class="meta">
              <strong class="brand">Fly High</strong>
              <output class="status" aria-live="polite">Feel the vibes</output>
            </span>
            ${WAVE_HTML}
          </button>
          <div class="activity-track" aria-hidden="true"><div class="activity-fill"></div></div>
          <p class="transcript" dir="auto" hidden></p>
          <div class="confirm-box" hidden>
            <p class="confirm-text"></p>
            <div class="confirm-row">
              <button type="button" class="primary yes">Open</button>
              <button type="button" class="ghost no">Cancel</button>
            </div>
          </div>
          <div class="controls">
            <button type="button" class="ctl-btn mute-mic-btn" aria-label="Mute mic" aria-pressed="false" title="Mute mic">${MIC_ON_SVG}</button>
            <button type="button" class="ctl-btn mute-spici-btn" aria-label="Mute Spici" aria-pressed="false" title="Mute Spici">${SPK_ON_SVG}</button>
            <button type="button" class="hold-btn" aria-label="Hold" aria-pressed="false" title="Hold">${PAUSE_SVG}</button>
            <button type="button" class="end-btn" aria-label="End call" title="End (Esc twice)">${END_SVG}</button>
          </div>
        </div>
      </section>
    `;
    document.body.append(host);
    island = root.querySelector('.island');
    compactBar = root.querySelector('.compact-bar');
    cardView = root.querySelector('.card-view');
    cardHead = root.querySelector('.card-head');
    statusEl = root.querySelector('.status');
    muteMicBtn = root.querySelector('.mute-mic-btn');
    muteSpiciBtn = root.querySelector('.mute-spici-btn');
    holdBtn = root.querySelector('.hold-btn');
    endBtn = root.querySelector('.end-btn');
    transcriptEl = root.querySelector('.transcript');
    confirmCard = root.querySelector('.confirm-box');
    confirmText = root.querySelector('.confirm-text');
    confirmYes = root.querySelector('.yes');
    confirmNo = root.querySelector('.no');

    compactBar.onclick = () => {
      setExpanded(true);
      if (!recognition && !paused) startMic();
    };
    cardHead.onclick = () => setExpanded(false);
    muteMicBtn.onclick = () => setMicMuted(!micMuted);
    muteSpiciBtn.onclick = () => setSpiciMuted(!spiciMuted);
    holdBtn.onclick = () => setPaused(!paused);
    endBtn.onclick = close;
    confirmYes.onclick = () => {
      const action = pendingConfirm;
      closeConfirm();
      transcriptEl.hidden = true;
      if (!action || paused) return;
      if (action.external) window.open(action.url, '_blank', 'noopener,noreferrer');
      else if (action.url) location.href = action.url;
      queueRestart(350);
    };
    confirmNo.onclick = () => {
      closeConfirm();
      transcriptEl.hidden = true;
      setState(autoResume ? 'listening' : 'idle', autoResume ? 'Listening…' : 'Feel the vibes');
      queueRestart(250);
    };
  }

  function setExpanded(next) {
    expanded = next;
    if (!island) return;
    island.classList.toggle('compact', !expanded);
    island.classList.toggle('expanded', expanded);
    compactBar.hidden = expanded;
    compactBar.setAttribute('aria-expanded', String(expanded));
    cardView.hidden = !expanded;
    cardHead.setAttribute('aria-expanded', String(expanded));
  }

  function setState(state, message = 'Feel the vibes') {
    if (!island) return;
    island.dataset.state = state;
    statusEl.textContent = message;
  }

  async function acquireWakeLock() {
    if (wakeLock || document.hidden || !navigator.wakeLock?.request) return;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (paused || !host || host.hidden) { lock.release().catch(() => {}); return; }
      wakeLock = lock;
      lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; }, { once: true });
    } catch { /* Optional API. */ }
  }

  function releaseWakeLock() {
    const lock = wakeLock;
    wakeLock = null;
    lock?.release?.().catch(() => {});
  }

  function silence() {
    speakGen += 1;
    try { activeAudioAbort?.abort(); } catch { /* Ignore. */ }
    activeAudioAbort = null;
    if (activeAudio) {
      try { activeAudio.onended = activeAudio.onerror = null; activeAudio.pause(); activeAudio.src = ''; } catch { /* Ignore. */ }
      activeAudio = null;
    }
    if (activeAudioUrl) { try { URL.revokeObjectURL(activeAudioUrl); } catch { /* Ignore. */ } activeAudioUrl = null; }
    try { synth?.cancel(); } catch { /* Optional API. */ }
  }

  function cancelTurn() {
    activeTurn?.abort();
    activeTurn = null;
  }

  function stopMic() {
    const active = recognition;
    recognition = null;
    try { active?.abort(); } catch { /* Ignore race. */ }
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
        if (recognition && !paused) setState('listening', 'Listening · Screen changed');
      } else if (!diff && screenChanged) {
        screenChanged = false;
        if (recognition && !paused) setState('listening', 'Listening…');
      }
    }, 600);
  }

  function closeConfirm() {
    pendingConfirm = null;
    if (confirmCard) confirmCard.hidden = true;
  }

  // Same primary natural voice as Spici Voice Mode (Sulafat via /api/ai/tts), single active source only.
  async function speak(text, onDone) {
    if (paused || spiciMuted || !text) { onDone?.(); return; }
    silence();
    const myGen = speakGen;
    const clean = String(text).trim().slice(0, 800);
    const done = () => {
      if (myGen !== speakGen) return;
      silence();
      if (!recognition && !pendingConfirm && !paused && host && !host.hidden) setState('idle', 'Feel the vibes');
      onDone?.();
    };
    const controller = activeAudioAbort = new AbortController();
    try {
      const res = await fetch('/api/ai/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: clean, language: `${lang}-IN` }),
        signal: controller.signal
      });
      if (myGen !== speakGen || controller.signal.aborted) return;
      if (res.ok && res.headers.get('content-type')?.startsWith('audio/')) {
        const blob = await res.blob();
        if (myGen !== speakGen || controller.signal.aborted) return;
        const url = activeAudioUrl = URL.createObjectURL(blob);
        const audio = activeAudio = new Audio(url);
        audio.onended = audio.onerror = done;
        setState('speaking', statusEl.textContent);
        await audio.play();
        return;
      }
    } catch {
      if (myGen !== speakGen || controller.signal.aborted) return;
    }
    // Single fallback: /api/agent/tts (never runs concurrently with /api/ai/tts).
    try {
      const fallbackUrl = `/api/agent/tts?text=${encodeURIComponent(clean.slice(0, 200))}&lang=${encodeURIComponent(`${lang}-IN`)}`;
      const audio = activeAudio = new Audio(fallbackUrl);
      audio.onended = audio.onerror = done;
      setState('speaking', statusEl.textContent);
      await audio.play();
    } catch {
      done();
    }
  }

  function setMicMuted(next) {
    micMuted = next;
    haptic(14);
    muteMicBtn.setAttribute('aria-pressed', String(micMuted));
    muteMicBtn.setAttribute('aria-label', micMuted ? 'Unmute mic' : 'Mute mic');
    muteMicBtn.title = micMuted ? 'Unmute mic' : 'Mute mic';
    muteMicBtn.innerHTML = micMuted ? MIC_OFF_SVG : MIC_ON_SVG;
    if (micMuted) {
      autoResume = false;
      clearTimeout(restartTimer);
      stopMic();
      if (!paused) setState('idle', 'Mic muted');
    } else if (!paused) {
      startMic();
    }
  }

  function setSpiciMuted(next) {
    spiciMuted = next;
    haptic(14);
    muteSpiciBtn.setAttribute('aria-pressed', String(spiciMuted));
    muteSpiciBtn.setAttribute('aria-label', spiciMuted ? 'Unmute Spici' : 'Mute Spici');
    muteSpiciBtn.title = spiciMuted ? 'Unmute Spici' : 'Mute Spici';
    muteSpiciBtn.innerHTML = spiciMuted ? SPK_OFF_SVG : SPK_ON_SVG;
    if (spiciMuted) silence();
  }

  function haptic(pattern) {
    try { navigator.vibrate?.(pattern); } catch { /* Unsupported on desktop / iOS Safari. */ }
  }

  function setPaused(next) {
    paused = next;
    haptic(16);
    holdBtn.setAttribute('aria-pressed', String(paused));
    holdBtn.setAttribute('aria-label', paused ? 'Resume' : 'Hold');
    holdBtn.title = paused ? 'Resume' : 'Hold';
    holdBtn.innerHTML = paused ? PLAY_SVG : PAUSE_SVG;
    if (paused) {
      autoResume = false;
      clearTimeout(restartTimer);
      cancelTurn();
      stopMic();
      releaseWakeLock();
      silence();
      closeConfirm();
      if (validBridgeToken(bridgeToken)) sendBridgeAction(bridgeToken, 'pause').catch(() => {});
      setState('paused', 'On Hold');
    } else {
      setState('idle', 'Feel the vibes');
      if (validBridgeToken(bridgeToken)) sendBridgeAction(bridgeToken, 'resume').catch(() => {});
      startMic();
    }
  }

  function queueRestart(delayMs = 260) {
    clearTimeout(restartTimer);
    if (!autoResume || paused || micMuted || pendingConfirm || activeTurn || !host || host.hidden || document.hidden) return;
    restartTimer = setTimeout(() => {
      if (autoResume && !recognition && !paused && !micMuted && !pendingConfirm && !activeTurn && host && !host.hidden && !document.hidden) startMic();
    }, delayMs);
  }

  function executeAction(actionId) {
    const action = ACTIONS[actionId];
    if (!action) return;
    closeConfirm();
    cancelTurn();
    if (actionId === 'stop') return close();
    if (actionId === 'mute') { setSpiciMuted(true); queueRestart(); return; }
    if (actionId === 'unmute') { setSpiciMuted(false); queueRestart(); return; }
    if (actionId === 'pause') return setPaused(true);
    if (actionId === 'resume') return setPaused(false);
    if (paused) return;
    if (actionId === 'scrollDown') {
      window.scrollBy({ top: Math.round(window.innerHeight * 0.65), behavior: 'smooth' });
      setState('idle', action.label);
      queueRestart();
      return;
    }
    if (actionId === 'scrollUp') {
      window.scrollBy({ top: -Math.round(window.innerHeight * 0.65), behavior: 'smooth' });
      setState('idle', action.label);
      queueRestart();
      return;
    }
    if (actionId === 'scrollTop') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      setState('idle', action.label);
      queueRestart();
      return;
    }
    if (actionId === 'newChat') {
      document.querySelector('#bot-new-chat-btn, [title="New chat"], [aria-label="New chat"]')?.click?.();
      sessionHistory = [];
      setState('idle', action.label);
      queueRestart();
      return;
    }
    if (['te', 'hi', 'en'].includes(actionId)) {
      lang = actionId;
      setState('idle', action.labelTe);
      speak(action.labelTe, () => queueRestart());
      return;
    }
    const label = lang === 'te' ? action.labelTe : action.label;
    if (action.external) {
      if (actionId === 'whatsapp' && validBridgeToken(bridgeToken)) {
        setState('confirm', label);
        sendBridgeAction(bridgeToken, 'open_app', { app: 'whatsapp' })
          .then(() => { setState('idle', 'Feel the vibes'); queueRestart(350); })
          .catch(() => showConfirm(action, label));
        return;
      }
      showConfirm(action, label);
      return;
    }
    if (actionId === 'spici') return close();
  }

  function showConfirm(action, label) {
    pendingConfirm = action;
    confirmText.textContent = spokenReply(lang, 'confirm', label);
    confirmCard.hidden = false;
    setExpanded(true);
    setState('confirm', label);
    speak(confirmText.textContent);
    confirmYes.focus({ preventScroll: true });
  }

  async function askBrain(text) {
    cancelTurn();
    const current = activeTurn = new AbortController();
    setState('thinking', 'Thinking…');
    try {
      const reply = await converse(text, sessionHistory, lang, current.signal, () => {});
      if (activeTurn !== current || current.signal.aborted || paused || !host || host.hidden) return;
      activeTurn = null;
      if (!reply) throw Error('Empty reply');
      sessionHistory = [...sessionHistory, { role: 'user', text }, { role: 'assistant', text: reply }].slice(-6);
      transcriptEl.textContent = reply.length > 180 ? reply.slice(0, 180) + '…' : reply;
      transcriptEl.hidden = false;
      speak(reply, () => {
        if (autoResume && !paused && !pendingConfirm && host && !host.hidden) {
          transcriptEl.hidden = true;
          transcriptEl.textContent = '';
          queueRestart(220);
        }
      });
    } catch {
      if (activeTurn !== current) return;
      activeTurn = null;
      if (!paused && host && !host.hidden) {
        setState('listening', 'Listening…');
        queueRestart(400);
      }
    }
  }

  function handleCommand(raw) {
    clearTimeout(resetTimer);
    const text = String(raw || '').trim().slice(0, 240);
    if (!text) return;
    lang = detectLanguage(text, lang);
    transcriptEl.textContent = text;
    transcriptEl.hidden = false;
    const match = matchCommand(text, learned);
    if (match.id !== 'unknown') {
      executeAction(match.id);
      return;
    }
    askBrain(text);
  }

  function startMic() {
    if (recognition || paused || micMuted || !host || host.hidden || !Recognition) return;
    clearTimeout(restartTimer);
    silence();
    closeConfirm();
    autoResume = true;
    try {
      const rec = recognition = new Recognition();
      rec.lang = `${lang}-IN`;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      setState('listening', screenStream ? 'Listening · Screen on' : 'Listening…');
      rec.onresult = event => {
        if (rec !== recognition) return;
        const result = event.results[event.results.length - 1];
        const text = (result?.[0]?.transcript || '').trim();
        if (text) {
          transcriptEl.textContent = text;
          transcriptEl.hidden = false;
        }
        if (result?.isFinal && text) {
          stopMic();
          handleCommand(text);
        }
      };
      rec.onerror = event => {
        if (rec !== recognition) return;
        stopMic();
        if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
          autoResume = false;
          setState('idle', 'Feel the vibes');
          return;
        }
        if (autoResume && !paused && !activeTurn && !pendingConfirm) queueRestart(450);
        else setState('idle', 'Feel the vibes');
      };
      rec.onend = () => {
        if (rec === recognition) {
          recognition = null;
          if (!pendingConfirm && !activeTurn && !paused && host && !host.hidden) {
            transcriptEl.hidden = true;
            transcriptEl.textContent = '';
            setState(autoResume ? 'listening' : 'idle', autoResume ? 'Listening…' : 'Feel the vibes');
            if (autoResume) queueRestart(250);
          }
        }
      };
      rec.start();
      acquireWakeLock();
    } catch {
      autoResume = false;
      stopMic();
      setState('idle', 'Feel the vibes');
    }
  }

  function open() {
    // Prevent overlapping mic/audio with Spici Voice Mode.
    try { if (window.SpiciVoiceModal?.isOpen?.()) window.SpiciVoiceModal.close(); } catch { /* Optional bridge. */ }
    try { if (window.SpiciLiveVoice?.isActive?.()) window.SpiciLiveVoice.stop(); } catch { /* Optional bridge. */ }
    silence();
    mount();
    haptic([18, 30, 28]);
    try { document.getElementById('fly-high-switch')?.hidePopover?.(); } catch { /* Optional API. */ }
    learned = loadLearned(safeStorage());
    paused = false;
    micMuted = false;
    spiciMuted = false;
    muteMicBtn.setAttribute('aria-pressed', 'false');
    muteMicBtn.setAttribute('aria-label', 'Mute mic');
    muteMicBtn.innerHTML = MIC_ON_SVG;
    muteSpiciBtn.setAttribute('aria-pressed', 'false');
    muteSpiciBtn.setAttribute('aria-label', 'Mute Spici');
    muteSpiciBtn.innerHTML = SPK_ON_SVG;
    holdBtn.setAttribute('aria-pressed', 'false');
    holdBtn.setAttribute('aria-label', 'Hold');
    holdBtn.innerHTML = PAUSE_SVG;
    host.hidden = false;
    transcriptEl.hidden = true;
    closeConfirm();
    setExpanded(false);
    setState('listening', 'Listening…');
    startMic();
  }

  function close() {
    if (host && !host.hidden) haptic([26, 28, 12]);
    clearTimeout(resetTimer);
    clearTimeout(restartTimer);
    lastEscape = -Infinity;
    autoResume = false;
    cancelTurn();
    sessionHistory = [];
    if (validBridgeToken(bridgeToken)) sendBridgeAction(bridgeToken, 'stop').catch(() => {});
    stopMic();
    stopScreen();
    releaseWakeLock();
    silence();
    closeConfirm();
    paused = false;
    setExpanded(false);
    if (transcriptEl) { transcriptEl.hidden = true; transcriptEl.textContent = ''; }
    if (host) host.hidden = true;
  }

  function syncDropdownTheme(switcher, popEl) {
    const header = switcher.closest('.border-b') || switcher.parentElement;
    const bg = header ? getComputedStyle(header).backgroundColor : 'rgb(15, 23, 42)';
    const nums = bg.match(/\d+/g);
    const isLight = nums ? (0.299 * +nums[0] + 0.587 * +nums[1] + 0.114 * +nums[2]) >= 140 : false;
    const wordEl = switcher.querySelectorAll('span')[1] || switcher;
    const wordRect = wordEl.getBoundingClientRect();
    const btnRect = switcher.getBoundingClientRect();
    Object.assign(popEl.style, {
      position: 'fixed',
      margin: '0',
      inset: 'auto',
      top: `${Math.round(btnRect.bottom + 4)}px`,
      left: `${Math.round(wordRect.left)}px`,
      transform: 'none',
      background: isLight ? '#fff' : '#0f172a',
      padding: '4px',
      boxShadow: '0 6px 20px #0002'
    });
    for (const btn of popEl.querySelectorAll('a,button')) {
      btn.style.color = isLight ? '#0f172a' : '#f8fafc';
    }
  }

  document.addEventListener('click', event => {
    const switcher = event.target?.closest?.('[popovertarget="fly-high-switch"]');
    if (switcher) {
      const popEl = document.getElementById('fly-high-switch');
      if (popEl) syncDropdownTheme(switcher, popEl);
      return;
    }
    const flyLink = event.target?.closest?.('a[href="/fly-high/index.html"]');
    if (flyLink) {
      if (window.spiciDesktop?.launchFlyHigh) {
        event.preventDefault();
        window.spiciDesktop.launchFlyHigh().catch(() => {});
      } else if (window.Capacitor?.Plugins?.SpiciNative?.launchFlyHigh) {
        window.Capacitor.Plugins.SpiciNative.launchFlyHigh().catch(() => {});
      }
      return;
    }
    const trigger = event.target?.closest?.('#shift-fly-high, a[href^="/fly-high-island/"]');
    if (!trigger) return;
    event.preventDefault();
    if (host && !host.hidden) close();
    else {
      if (window.spiciDesktop?.launchFlyHigh) {
        window.spiciDesktop.launchFlyHigh().catch(() => {});
      } else if (window.Capacitor?.Plugins?.SpiciNative?.launchFlyHigh) {
        window.Capacitor.Plugins.SpiciNative.launchFlyHigh().catch(() => {});
      }
      open();
    }
  }, true);

  document.addEventListener('pointerdown', event => {
    if (expanded && host && !host.hidden && !event.composedPath().includes(island) && !pendingConfirm) {
      setExpanded(false);
    }
  }, { passive: true });

  document.addEventListener('keydown', event => {
    if (!host || host.hidden || event.key !== 'Escape' || event.repeat) return;
    const now = performance.now();
    if (now - lastEscape < 600) close();
    else lastEscape = now;
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && host && !host.hidden) { cancelTurn(); stopMic(); stopScreen(); releaseWakeLock(); silence(); }
  });
  window.addEventListener('pagehide', close);

  window.spiciFlyHighOverlay = {
    open,
    close,
    expand: () => setExpanded(true),
    collapse: () => setExpanded(false),
    isOpen: () => !!(host && !host.hidden),
    pairBridge: token => {
      if (!validBridgeToken(token)) return false;
      bridgeToken = token.trim();
      return true;
    },
    unpairBridge: () => { bridgeToken = ''; }
  };
})();
