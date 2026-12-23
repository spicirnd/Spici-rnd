import { ACTIONS, matchCommand, loadLearned, spokenReply } from './commands.mjs?v=18';
import { changedRegion } from '../fly-high/screen.mjs?v=18';
import { converse } from '../fly-high/core.mjs?v=18';
import { sendBridgeAction, validBridgeToken } from './bridge.mjs?v=18';

const STYLES = `
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  .island {
    position: fixed;
    top: max(12px, env(safe-area-inset-top));
    left: 50%;
    transform: translateX(-50%);
    z-index: 2147483000;
    width: fit-content;
    min-width: min(296px, calc(100vw - 20px));
    max-width: calc(100vw - 20px);
    background: rgba(8, 12, 26, 0.96);
    color: #f8fafc;
    border: 1px solid rgba(126, 232, 250, 0.34);
    border-radius: 999px;
    box-shadow: 0 22px 60px rgba(0, 0, 0, 0.6);
    backdrop-filter: blur(24px);
    padding: 6px 10px 6px 8px;
    touch-action: manipulation;
    font: 14px/1.35 system-ui, -apple-system, "Segoe UI", sans-serif;
    transition: border-radius 220ms cubic-bezier(0.22, 1, 0.36, 1), border-color 180ms;
  }
  .island.expanded { border-radius: 26px; width: min(390px, calc(100vw - 24px)); padding: 9px 12px 12px 10px; }
  .island[data-state="listening"] { border-color: #38e8d0; }
  .island[data-state="thinking"] { border-color: #f5b041; }
  .island[data-state="speaking"] { border-color: #60a5fa; }
  .island[data-state="confirm"] { border-color: #f59e0b; }
  .island[data-state="paused"] { border-color: rgba(148, 163, 184, 0.4); }
  .bar { display: flex; align-items: center; gap: 10px; }
  button:focus-visible { outline: 3px solid #38e8d0; outline-offset: 2px; }
  .orb-btn {
    width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%;
    background: transparent; cursor: pointer; flex-shrink: 0; display: grid; place-items: center;
  }
  .orb {
    position: relative; width: 40px; height: 40px; border-radius: 50%;
    background: radial-gradient(circle at 30% 30%, #8ffaff 0%, #3b5bff 52%, #131c46 100%);
    box-shadow: 0 0 18px rgba(56, 232, 208, 0.5);
    display: flex; align-items: center; justify-content: center; gap: 2.5px;
  }
  .orb i {
    display: block; width: 3px; border-radius: 99px; background: rgba(255, 255, 255, 0.94);
    height: 22%; animation: none;
  }
  .island[data-state="listening"] .orb {
    background: radial-gradient(circle at 30% 30%, #a5fff3 0%, #06b6d4 52%, #1d4ed8 100%);
    box-shadow: 0 0 26px rgba(56, 232, 208, 0.9);
    animation: pulse 1.05s ease-in-out infinite;
  }
  .island[data-state="listening"] .orb::after {
    content: ""; position: absolute; inset: -4px; border-radius: 50%;
    border: 2px solid rgba(56, 232, 208, 0.85); animation: ripple 1.25s ease-out infinite; pointer-events: none;
  }
  .island[data-state="thinking"] .orb {
    background: radial-gradient(circle at 30% 30%, #fde68a 0%, #f5b041 55%, #fb7185 100%);
    box-shadow: 0 0 24px rgba(245, 176, 65, 0.75);
    animation: pulse 0.9s ease-in-out infinite;
  }
  .island[data-state="thinking"] .orb i,
  .island[data-state="listening"] .orb i,
  .island[data-state="speaking"] .orb i { animation: wave 0.65s ease-in-out infinite; }
  .island[data-state="paused"] .orb { filter: grayscale(0.8) brightness(0.7); box-shadow: none; animation: none !important; }
  .island[data-state="paused"] .orb::after { display: none; }
  .island[data-state="paused"] .orb i { animation: none !important; height: 14%; }
  .island[data-state="idle"] .orb i { animation: none; height: 18%; }
  .island[data-state="confirm"] .orb { background: radial-gradient(circle at 30% 30%, #fde68a 0%, #f59e0b 55%, #78350f 100%); }
  @keyframes wave { 0%,100% { transform: scaleY(0.5); } 50% { transform: scaleY(1.7); } }
  @keyframes pulse { 0%,100% { transform: scale(1); } 50% { transform: scale(1.08); } }
  @keyframes ripple { 0% { transform: scale(0.95); opacity: 0.9; } 100% { transform: scale(1.4); opacity: 0; } }
  .copy {
    flex: 1; min-width: 0; border: 0; background: transparent; color: inherit;
    text-align: left; padding: 2px 4px 2px 0; cursor: pointer; display: flex; flex-direction: column;
  }
  .brand {
    font-size: 15px;
    font-weight: 800;
    letter-spacing: -0.025em;
    background: linear-gradient(90deg, #fde68a 0%, #f5b041 55%, #fb7185 100%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
  }
  .status { font-size: 12.5px; color: #e2e8f0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
  .hold-btn, .end-btn {
    width: 44px; height: 44px; border: 0; border-radius: 50%;
    display: grid; place-items: center; cursor: pointer; flex-shrink: 0; color: #fff;
    -webkit-tap-highlight-color: transparent;
  }
  .hold-btn { background: rgba(255, 255, 255, 0.14); border: 1px solid rgba(255, 255, 255, 0.2); }
  .hold-btn[aria-pressed="true"] { background: #f59e0b; border-color: #fbbf24; color: #111827; }
  .end-btn { background: #e11d48; box-shadow: 0 4px 14px rgba(225, 29, 72, 0.5); }
  .pop { margin-top: 10px; display: flex; flex-direction: column; gap: 8px; }
  .transcript { margin: 0; padding: 7px 12px; border-radius: 14px; background: rgba(56, 232, 208, 0.12); color: #ccfbf1; font-size: 13px; }
  .card { border-radius: 16px; padding: 10px 12px; background: rgba(255, 255, 255, 0.08); border: 1px solid rgba(255, 255, 255, 0.18); display: flex; flex-direction: column; gap: 8px; }
  .card p { margin: 0; font-size: 13px; }
  .row { display: flex; gap: 8px; }
  .primary { border: 0; background: #38e8d0; color: #041920; border-radius: 999px; padding: 7px 14px; font: inherit; font-size: 12.5px; font-weight: 700; cursor: pointer; }
  .ghost { border: 1px solid rgba(255, 255, 255, 0.22); background: rgba(255, 255, 255, 0.08); color: #fff; border-radius: 999px; padding: 7px 14px; font: inherit; font-size: 12.5px; cursor: pointer; }
  @media (prefers-reduced-motion: reduce) { *, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; } }
`;

const PAUSE_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M7 5h3.5v14H7zm6.5 0H17v14h-3.5z"/></svg>';
const PLAY_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M8 5v14l11-7z"/></svg>';
const END_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M12 9c-2.6 0-5.1.8-7.2 2.2-.8.5-1.1 1.5-.7 2.4l1 2.2c.3.7 1.1 1 1.8.8l2.5-.8c.6-.2 1-.8.9-1.4l-.2-1.9c1.2-.3 2.5-.3 3.8 0l-.2 1.9c-.1.6.3 1.2.9 1.4l2.5.8c.7.2 1.5-.1 1.8-.8l1-2.2c.4-.9.1-1.9-.7-2.4C17.1 9.8 14.6 9 12 9z"/></svg>';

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
  let host, root, island, orbBtn, orb, copyBtn, statusEl, holdBtn, endBtn, pop, transcriptEl, confirmCard, confirmText, confirmYes, confirmNo;
  let lang = /^hi/i.test(navigator.language) ? 'hi' : 'te';
  let learned = {};
  let paused = false, recognition = null, screenStream = null, screenTimer = null;
  let lastPixels = null, screenChanged = false, pendingConfirm = null;
  let autoResume = false, restartTimer = null, resetTimer = null, lastEscape = -Infinity;
  let activeTurn = null, sessionHistory = [], wakeLock = null, bridgeToken = '';

  async function acquireWakeLock() {
    if (wakeLock || document.hidden || !navigator.wakeLock?.request) return;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (paused || !host || host.hidden) { lock.release().catch(() => {}); return; }
      wakeLock = lock;
      lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; }, { once: true });
    } catch { /* Wake Lock optional on unsupported browsers. */ }
  }

  function releaseWakeLock() {
    const lock = wakeLock;
    wakeLock = null;
    lock?.release?.().catch(() => {});
  }

  function safeStorage() { try { return window.localStorage; } catch { return null; } }

  function mount() {
    if (host) return;
    host = document.createElement('div');
    host.id = 'spici-fly-high-host';
    root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>${STYLES}</style>
      <section class="island" data-state="idle" aria-label="Fly High Feel the vibes">
        <div class="bar">
          <button type="button" class="orb-btn" aria-label="Toggle voice listening" aria-pressed="false">
            <span class="orb" aria-hidden="true"></span>
          </button>
          <button type="button" class="copy" aria-label="Hide Fly High">
            <strong class="brand">Fly High</strong>
            <output class="status" aria-live="polite">Feel the vibes</output>
          </button>
          <div class="actions">
            <button type="button" class="hold-btn" aria-label="Hold" aria-pressed="false" title="Hold">${PAUSE_SVG}</button>
            <button type="button" class="end-btn" aria-label="End call" title="End (Esc twice)">${END_SVG}</button>
          </div>
        </div>
        <div class="pop" hidden>
          <p class="transcript" dir="auto" hidden></p>
          <div class="card" hidden>
            <p class="confirm-text"></p>
            <div class="row">
              <button type="button" class="primary yes">Open</button>
              <button type="button" class="ghost no">Cancel</button>
            </div>
          </div>
        </div>
      </section>
    `;
    document.body.append(host);
    island = root.querySelector('.island');
    orbBtn = root.querySelector('.orb-btn');
    orb = root.querySelector('.orb');
    copyBtn = root.querySelector('.copy');
    statusEl = root.querySelector('.status');
    holdBtn = root.querySelector('.hold-btn');
    endBtn = root.querySelector('.end-btn');
    pop = root.querySelector('.pop');
    transcriptEl = root.querySelector('.transcript');
    confirmCard = root.querySelector('.card');
    confirmText = root.querySelector('.confirm-text');
    confirmYes = root.querySelector('.yes');
    confirmNo = root.querySelector('.no');

    for (const h of [18, 34, 52, 30, 44, 22]) {
      const bar = document.createElement('i');
      bar.style.height = h + '%';
      bar.style.animationDelay = (-h / 40) + 's';
      orb.append(bar);
    }

    orbBtn.onclick = () => {
      if (paused) { setPaused(false); return; }
      const turningOn = !recognition;
      startMic();
      if (turningOn && !screenStream) requestScreen();
    };
    copyBtn.onclick = close;
    holdBtn.onclick = () => setPaused(!paused);
    endBtn.onclick = close;
    confirmYes.onclick = () => {
      const action = pendingConfirm;
      closeConfirm();
      transcriptEl.hidden = true;
      syncLayout();
      if (!action || paused) return;
      if (action.external) window.open(action.url, '_blank', 'noopener,noreferrer');
      else if (action.url) location.href = action.url;
      queueRestart(350);
    };
    confirmNo.onclick = () => {
      closeConfirm();
      transcriptEl.hidden = true;
      syncLayout();
      setState(autoResume ? 'listening' : 'idle', autoResume ? 'Listening…' : 'Feel the vibes');
      queueRestart(250);
    };
  }

  function syncLayout() {
    if (!pop) return;
    const hasPop = !transcriptEl.hidden || !confirmCard.hidden;
    pop.hidden = !hasPop;
    island.classList.toggle('expanded', hasPop);
  }

  function setState(state, message = 'Feel the vibes') {
    if (!island) return;
    island.dataset.state = state;
    statusEl.textContent = message;
  }

  function silence() { try { synth?.cancel(); } catch { /* Optional API. */ } }

  function cancelTurn() {
    activeTurn?.abort();
    activeTurn = null;
  }

  function stopMic() {
    const active = recognition;
    recognition = null;
    if (orbBtn) orbBtn.setAttribute('aria-pressed', 'false');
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

  async function requestScreen() {
    if (screenStream || paused || !navigator.mediaDevices?.getDisplayMedia) return;
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      if (paused || !host || host.hidden) { stream.getTracks().forEach(t => t.stop()); return; }
      screenStream = stream;
      stream.getVideoTracks()[0].onended = stopScreen;
      startScreenObserver(stream);
      if (recognition && !paused) setState('listening', 'Listening · Screen on');
    } catch { stopScreen(); }
  }

  function closeConfirm() {
    pendingConfirm = null;
    if (confirmCard) confirmCard.hidden = true;
    syncLayout();
  }

  function speak(text, onDone) {
    if (!synth || paused || !text) { onDone?.(); return; }
    silence();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = `${lang}-IN`;
    utter.onstart = () => { if (!recognition && !paused) setState('speaking', statusEl.textContent); };
    utter.onend = utter.onerror = () => {
      if (!recognition && !pendingConfirm && !paused && host && !host.hidden) setState('idle', 'Feel the vibes');
      onDone?.();
    };
    try { synth.speak(utter); } catch { onDone?.(); }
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
    if (!autoResume || paused || pendingConfirm || activeTurn || !host || host.hidden || document.hidden) return;
    restartTimer = setTimeout(() => {
      if (autoResume && !recognition && !paused && !pendingConfirm && !activeTurn && host && !host.hidden && !document.hidden) startMic();
    }, delayMs);
  }

  function executeAction(actionId) {
    const action = ACTIONS[actionId];
    if (!action) return;
    closeConfirm();
    cancelTurn();
    if (actionId === 'stop') return close();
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
      const btn = document.querySelector('#bot-new-chat-btn, [title="New chat"], [aria-label="New chat"]');
      btn?.click?.();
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
        // Windows companion shows its own native confirmation before opening WhatsApp.
        setState('confirm', label);
        sendBridgeAction(bridgeToken, 'open_app', { app: 'whatsapp' })
          .then(() => { setState('idle', 'Feel the vibes'); queueRestart(350); })
          .catch(() => {
            pendingConfirm = action;
            confirmText.textContent = spokenReply(lang, 'confirm', label);
            confirmCard.hidden = false;
            syncLayout();
            speak(confirmText.textContent);
            confirmYes.focus({ preventScroll: true });
          });
        return;
      }
      pendingConfirm = action;
      confirmText.textContent = spokenReply(lang, 'confirm', label);
      confirmCard.hidden = false;
      syncLayout();
      setState('confirm', label);
      speak(confirmText.textContent);
      confirmYes.focus({ preventScroll: true });
      return;
    }
    if (actionId === 'spici') return close();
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
      syncLayout();
      speak(reply, () => {
        if (autoResume && !paused && !pendingConfirm && host && !host.hidden) {
          transcriptEl.hidden = true;
          transcriptEl.textContent = '';
          syncLayout();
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
    syncLayout();
    const match = matchCommand(text, learned);
    if (match.id !== 'unknown') {
      executeAction(match.id);
      return;
    }
    // Natural spoken command/question → continuous Freefall-style AI reply loop.
    askBrain(text);
  }

  function startMic() {
    if (recognition) { autoResume = false; clearTimeout(restartTimer); stopMic(); setState('idle', 'Feel the vibes'); return; }
    if (paused || !host || host.hidden || !Recognition) return;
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
          orbBtn.setAttribute('aria-pressed', 'false');
          if (!pendingConfirm && !activeTurn && !paused && host && !host.hidden) {
            transcriptEl.hidden = true;
            transcriptEl.textContent = '';
            syncLayout();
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
    mount();
    try { document.getElementById('fly-high-switch')?.hidePopover?.(); } catch { /* Optional API. */ }
    learned = loadLearned(safeStorage());
    paused = false;
    holdBtn.setAttribute('aria-pressed', 'false');
    holdBtn.setAttribute('aria-label', 'Hold');
    holdBtn.innerHTML = PAUSE_SVG;
    host.hidden = false;
    transcriptEl.hidden = true;
    closeConfirm();
    setState('idle', 'Feel the vibes');
    startMic();
  }

  function close() {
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
      background: 'transparent',
      border: '0',
      padding: '0',
      boxShadow: 'none'
    });
    const btn = popEl.querySelector('#shift-fly-high');
    if (btn) {
      btn.style.padding = '2px 0';
      btn.style.background = 'transparent';
      btn.style.color = isLight ? '#0f172a' : '#f8fafc';
      const accent = btn.querySelector('span');
      if (accent) {
        accent.style.backgroundImage = isLight
          ? 'linear-gradient(90deg, #92400e 0%, #b45309 55%, #be185d 100%)'
          : 'linear-gradient(90deg, #fde68a 0%, #f5b041 55%, #fb7185 100%)';
        accent.style.webkitBackgroundClip = 'text';
        accent.style.backgroundClip = 'text';
        accent.style.color = 'transparent';
      }
    }
  }

  document.addEventListener('click', event => {
    const switcher = event.target?.closest?.('[popovertarget="fly-high-switch"]');
    if (switcher) {
      const popEl = document.getElementById('fly-high-switch');
      if (popEl) syncDropdownTheme(switcher, popEl);
      return;
    }
    const trigger = event.target?.closest?.('#shift-fly-high, a[href^="/fly-high-island/"], a[href="/fly-high/index.html"]');
    if (!trigger) return;
    event.preventDefault();
    if (host && !host.hidden) close();
    else open();
  }, true);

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
    isOpen: () => !!(host && !host.hidden),
    pairBridge: token => {
      if (!validBridgeToken(token)) return false;
      bridgeToken = token.trim();
      return true;
    },
    unpairBridge: () => { bridgeToken = ''; }
  };
})();
