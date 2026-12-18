(() => {
  if (window.__spiciVoiceLoaded) return;
  window.__spiciVoiceLoaded = true;

  const MORE_INDIAN_LANGUAGES = [
    { code: 'ta-IN', label: 'தமிழ் (Tamil)' },
    { code: 'kn-IN', label: 'ಕನ್ನಡ (Kannada)' },
    { code: 'ml-IN', label: 'മലയാളം (Malayalam)' },
    { code: 'mr-IN', label: 'मराठी (Marathi)' },
    { code: 'bn-IN', label: 'বাংলা (Bengali)' },
    { code: 'gu-IN', label: 'ગુજરાતી (Gujarati)' },
    { code: 'pa-IN', label: 'ਪੰਜਾਬੀ (Punjabi)' },
    { code: 'or-IN', label: 'ଓଡ଼ିଆ (Odia)' },
    { code: 'ur-IN', label: 'اردو (Urdu)' }
  ];

  const CSS = `
    #spici-voice-fab {
      width: 38px;
      height: 38px;
      flex-shrink: 0;
      margin-left: 2px;
      border-radius: 9999px;
      border: 1px solid rgba(255, 255, 255, 0.25);
      background: radial-gradient(circle at 30% 30%, #f59e0b, #8b5cf6 58%, #06b6d4);
      color: #ffffff;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      box-shadow: 0 2px 10px rgba(139, 92, 246, 0.38), 0 0 8px rgba(6, 182, 212, 0.28);
      transition: transform 0.2s ease, box-shadow 0.2s ease;
    }
    #spici-voice-fab:hover {
      transform: scale(1.06);
      box-shadow: 0 4px 14px rgba(139, 92, 246, 0.55), 0 0 12px rgba(245, 158, 11, 0.45);
    }
    #spici-voice-modal {
      position: fixed;
      inset: 0;
      z-index: 99999;
      background: #050507;
      color: #f8fafc;
      display: none;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      padding: 20px 18px 28px;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    #spici-voice-modal.open {
      display: flex;
    }
    .sv-top {
      width: 100%;
      max-width: 720px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
    }
    .sv-header-row {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .sv-brand {
      font-size: 15px;
      font-weight: 600;
      letter-spacing: 0.03em;
      color: rgba(248, 250, 252, 0.86);
    }
    .sv-transcript-toggle {
      background: rgba(255, 255, 255, 0.08);
      color: #e2e8f0;
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 9999px;
      padding: 6px 14px;
      font-size: 13px;
      cursor: pointer;
    }
    .sv-transcript-toggle.active {
      background: rgba(6, 182, 212, 0.2);
      border-color: rgba(6, 182, 212, 0.6);
      color: #67e8f9;
    }
    .sv-lang-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: 8px;
    }
    .sv-lang-pill {
      background: rgba(255, 255, 255, 0.07);
      color: #cbd5e1;
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 9999px;
      padding: 6px 14px;
      font-size: 13px;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .sv-lang-pill.active {
      background: linear-gradient(135deg, rgba(245, 158, 11, 0.28), rgba(139, 92, 246, 0.35));
      border-color: rgba(245, 158, 11, 0.75);
      color: #ffffff;
    }
    .sv-lang-select {
      appearance: none;
      -webkit-appearance: none;
      background-color: #16161d !important;
      color: #f3f4f6 !important;
      border: 1px solid rgba(255, 255, 255, 0.22) !important;
      border-radius: 999px !important;
      padding: 6px 14px;
      font-size: 13px;
      outline: none;
      cursor: pointer;
    }
    .sv-lang-select option {
      background-color: #16161d !important;
      color: #f3f4f6 !important;
    }
    .sv-center {
      flex: 1;
      width: 100%;
      max-width: 640px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 22px;
      min-height: 0;
    }
    .sv-orb-wrap {
      position: relative;
      width: 190px;
      height: 190px;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      user-select: none;
    }
    .sv-orb {
      width: 150px;
      height: 150px;
      border-radius: 9999px;
      background: radial-gradient(circle at 30% 30%, #fbbf24 0%, #06b6d4 48%, #8b5cf6 100%);
      box-shadow:
        0 0 42px rgba(245, 158, 11, 0.45),
        0 0 75px rgba(6, 182, 212, 0.35),
        0 0 110px rgba(139, 92, 246, 0.3);
      transition: transform 0.25s ease, opacity 0.25s ease;
    }
    .sv-orb-wrap[data-state="listening"] .sv-orb {
      animation: svPulseListen 2.2s ease-in-out infinite;
    }
    .sv-orb-wrap[data-state="thinking"] .sv-orb {
      animation: svPulseThink 1.1s ease-in-out infinite;
    }
    .sv-orb-wrap[data-state="speaking"] .sv-orb {
      animation: svPulseSpeak 0.75s ease-in-out infinite;
    }
    .sv-orb-wrap[data-state="muted"] .sv-orb {
      opacity: 0.42;
      transform: scale(0.92);
      animation: none;
    }
    @keyframes svPulseListen {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.07); }
    }
    @keyframes svPulseThink {
      0%, 100% { transform: scale(0.95) rotate(0deg); filter: hue-rotate(0deg); }
      50% { transform: scale(1.06) rotate(12deg); filter: hue-rotate(25deg); }
    }
    @keyframes svPulseSpeak {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.14); }
    }
    .sv-transcript-box {
      width: 100%;
      max-height: 185px;
      overflow-y: auto;
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 16px;
      padding: 14px 16px 18px 16px;
      display: none;
      flex-direction: column;
      gap: 8px;
      font-size: 14px;
      line-height: 1.55;
    }
    .sv-transcript-box.visible {
      display: flex;
    }
    .sv-t-line strong {
      color: #67e8f9;
      margin-right: 6px;
    }
    .sv-t-line.user strong {
      color: #fbbf24;
    }
    .sv-t-line.system strong {
      color: #f87171;
    }
    .sv-controls {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 24px;
    }
    .sv-ctrl-btn {
      width: 58px;
      height: 58px;
      border-radius: 9999px;
      border: 1px solid rgba(255, 255, 255, 0.16);
      background: rgba(255, 255, 255, 0.09);
      color: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: transform 0.15s ease, background 0.15s ease;
    }
    .sv-ctrl-btn:hover {
      transform: scale(1.06);
      background: rgba(255, 255, 255, 0.16);
    }
    .sv-ctrl-btn.muted {
      background: rgba(245, 158, 11, 0.24);
      border-color: rgba(245, 158, 11, 0.7);
      color: #fcd34d;
    }
    .sv-ctrl-btn.end {
      background: #ef4444;
      border-color: #f87171;
    }
    .sv-ctrl-btn.end:hover {
      background: #dc2626;
    }
  `;

  function injectStyles() {
    if (document.getElementById('spici-voice-styles')) return;
    const style = document.createElement('style');
    style.id = 'spici-voice-styles';
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  function createUI() {
    const fab = document.createElement('button');
    fab.id = 'spici-voice-fab';
    fab.type = 'button';
    fab.title = 'Start @spici Voice Mode';
    fab.setAttribute('aria-label', 'Start @spici Voice Mode');
    fab.innerHTML = `
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/>
        <path d="M19 10v2a7 7 0 0 1-14 0v-2"/>
        <line x1="12" y1="19" x2="12" y2="22"/>
      </svg>
    `;

    const modal = document.createElement('div');
    modal.id = 'spici-voice-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.innerHTML = `
      <div class="sv-top">
        <div class="sv-header-row">
          <div class="sv-brand">@spici Voice</div>
          <button type="button" class="sv-transcript-toggle" id="sv-transcript-btn">Live Transcript</button>
        </div>
        <div class="sv-lang-bar">
          <button type="button" class="sv-lang-pill" data-lang="te-IN">తెలుగు</button>
          <button type="button" class="sv-lang-pill" data-lang="hi-IN">हिन्दी</button>
          <button type="button" class="sv-lang-pill active" data-lang="en-IN">English</button>
          <select class="sv-lang-select" id="sv-more-langs" aria-label="More Indian Languages">
            <option value="">More Indian Languages</option>
            ${MORE_INDIAN_LANGUAGES.map((l) => `<option value="${l.code}">${l.label}</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="sv-center">
        <div class="sv-orb-wrap" id="sv-orb-wrap" data-state="listening">
          <div class="sv-orb"></div>
        </div>
        <div class="sv-transcript-box" id="sv-transcript-box"></div>
      </div>

      <div class="sv-controls">
        <button type="button" class="sv-ctrl-btn" id="sv-mute-btn" title="Mute / Unmute" aria-label="Mute or Unmute">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/>
            <path d="M19 10v2a7 7 0 0 1-14 0v-2"/>
            <line x1="12" y1="19" x2="12" y2="22"/>
          </svg>
        </button>
        <button type="button" class="sv-ctrl-btn end" id="sv-end-btn" title="End Call" aria-label="End Call">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.14-1.14a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.42 19.42 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91"/>
            <line x1="23" y1="1" x2="1" y2="23"/>
          </svg>
        </button>
      </div>
    `;

    document.body.appendChild(modal);
    return { fab, modal };
  }

  function mountFabInChatForm(fab) {
    const form = document.getElementById('bot-chat-form');
    if (form && fab.parentElement !== form) {
      form.appendChild(fab);
    }
  }

  function init() {
    injectStyles();
    const { fab, modal } = createUI();

    mountFabInChatForm(fab);
    const observer = new MutationObserver(() => mountFabInChatForm(fab));
    observer.observe(document.body, { childList: true, subtree: true });

    const orbWrap = document.getElementById('sv-orb-wrap');
    const transcriptBtn = document.getElementById('sv-transcript-btn');
    const transcriptBox = document.getElementById('sv-transcript-box');
    const muteBtn = document.getElementById('sv-mute-btn');
    const endBtn = document.getElementById('sv-end-btn');
    const moreLangs = document.getElementById('sv-more-langs');
    const langPills = Array.from(modal.querySelectorAll('.sv-lang-pill'));

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    let isOpen = false;
    let isMuted = false;
    let isProcessing = false;
    let isSpeaking = false;
    let selectedLang = 'en-IN';
    let recognition = null;
    let history = [];
    let callTurns = [];
    let callStartTime = 0;
    let activeRequestController = null;
    let speechFallbackTimer = null;
    let guestTrialTimer = null;

    const GUEST_TRIAL_LIMIT_SEC = 120;
    const GUEST_TRIAL_KEY = 'spici_guest_voice_seconds';

    function isLoggedInUser() {
      try {
        const raw = localStorage.getItem('spici_user_v2');
        if (!raw) return false;
        const parsed = JSON.parse(raw);
        return Boolean(parsed && (parsed.uuid || parsed.id || parsed.email));
      } catch {
        return false;
      }
    }

    function getGuestElapsedSec() {
      try {
        return Math.max(0, parseInt(sessionStorage.getItem(GUEST_TRIAL_KEY) || '0', 10) || 0);
      } catch {
        return 0;
      }
    }

    function setGuestElapsedSec(sec) {
      try {
        sessionStorage.setItem(GUEST_TRIAL_KEY, String(sec));
      } catch {}
    }

    function clearGuestTrialTimer() {
      if (guestTrialTimer) {
        clearInterval(guestTrialTimer);
        guestTrialTimer = null;
      }
    }

    function triggerGuestLoginRedirect() {
      const loginTrigger =
        document.querySelector('[data-open-auth], #open-login-btn, #auth-open-btn, #login-btn, button[data-auth-tab="login"]');
      if (loginTrigger) {
        loginTrigger.click();
      } else {
        const authEl = document.getElementById('auth-modal') || document.getElementById('auth-screen');
        if (authEl) authEl.classList.remove('hidden');
      }

      let banner = document.getElementById('spici-voice-login-banner');
      if (!banner) {
        banner = document.createElement('div');
        banner.id = 'spici-voice-login-banner';
        banner.style.cssText =
          'position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:100000;max-width:92vw;width:440px;background:#0f172a;color:#f8fafc;border:1px solid rgba(56,189,248,0.45);border-radius:14px;padding:12px 16px;box-shadow:0 12px 32px rgba(0,0,0,0.35);font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:space-between;gap:12px;';
        banner.innerHTML =
          '<div><div style="font-size:13px;font-weight:700;color:#38bdf8;">Login to continue</div><div style="font-size:12px;color:#cbd5e1;margin-top:2px;">Your 2-minute free voice preview ended. Login to continue talking with Spici AI.</div></div><button type="button" style="background:none;border:none;color:#94a3b8;font-size:18px;cursor:pointer;line-height:1;">&times;</button>';
        banner.querySelector('button').addEventListener('click', () => banner.remove());
        document.body.appendChild(banner);
      }
    }

    function startGuestTrialTimer() {
      clearGuestTrialTimer();
      if (isLoggedInUser()) return;
      if (getGuestElapsedSec() >= GUEST_TRIAL_LIMIT_SEC) {
        closeModal();
        triggerGuestLoginRedirect();
        return;
      }
      guestTrialTimer = setInterval(() => {
        if (!isOpen || isLoggedInUser()) {
          clearGuestTrialTimer();
          return;
        }
        const next = getGuestElapsedSec() + 1;
        setGuestElapsedSec(next);
        if (next >= GUEST_TRIAL_LIMIT_SEC) {
          clearGuestTrialTimer();
          closeModal();
          triggerGuestLoginRedirect();
        }
      }, 1000);
    }

    function setOrbState(state) {
      orbWrap.setAttribute('data-state', state);
    }

    function appendTranscript(role, text) {
      if (role !== 'user' && role !== 'assistant') return;
      callTurns.push({ role: role === 'user' ? 'user' : 'spici', text });
      const line = document.createElement('div');
      line.className = `sv-t-line ${role}`;
      const label = role === 'user' ? 'You:' : 'Spici:';
      line.innerHTML = `<strong>${label}</strong><span></span>`;
      line.querySelector('span').textContent = text;
      transcriptBox.appendChild(line);
      requestAnimationFrame(() => {
        transcriptBox.scrollTop = transcriptBox.scrollHeight;
      });
    }

    function formatDuration(ms) {
      const totalSec = Math.max(1, Math.round(ms / 1000));
      const m = Math.floor(totalSec / 60);
      const s = totalSec % 60;
      return m > 0 ? `${m}m ${s}s` : `${s}s`;
    }

    function saveTranscriptPdf(turns, durationText) {
      const win = window.open('', '_blank', 'width=720,height=800');
      if (!win) return;
      const rows = turns
        .map((t) => {
          const who = t.role === 'user' ? 'You' : 'Spici';
          const safe = String(t.text || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
          return `<p style="margin:10px 0;line-height:1.5;"><strong>${who}:</strong> ${safe}</p>`;
        })
        .join('');
      win.document.write(`<!doctype html><html><head><title>Spici Voice Call Transcript</title></head><body style="font-family:system-ui,sans-serif;padding:28px;color:#0f172a;"><h2 style="margin:0 0 6px;">@spici Voice Call Transcript</h2><p style="color:#64748b;margin:0 0 18px;font-size:13px;">Duration: ${durationText} · ${turns.length} messages</p><hr style="border:none;border-top:1px solid #e2e8f0;margin-bottom:18px;"/>${rows}</body></html>`);
      win.document.close();
      win.focus();
      win.print();
    }

    function getOrCreateMessagesList() {
      let listEl = document.getElementById('bot-messages-list');
      if (listEl) return listEl;
      const form = document.getElementById('bot-chat-form');
      const chatWrap = form ? form.closest('.flex-col') || form.parentElement?.parentElement : null;
      const welcome = chatWrap ? chatWrap.querySelector('h2')?.closest('div') : null;
      if (welcome && welcome.parentElement) {
        listEl = document.createElement('div');
        listEl.id = 'bot-messages-list';
        listEl.className = 'max-w-3xl mx-auto w-full flex-1 space-y-4 overflow-y-auto px-4 py-4 min-h-0';
        welcome.replaceWith(listEl);
        return listEl;
      }
      return null;
    }

    function appendEndOfCallCard(turns, durationMs) {
      const listEl = getOrCreateMessagesList();
      if (!listEl || !turns.length) return;

      const snapshot = turns.map((t) => ({ role: t.role, text: t.text }));
      const durationText = formatDuration(durationMs);

      try {
        const saved = JSON.parse(localStorage.getItem('spici_voice_call_history') || '[]');
        saved.push({ ts: Date.now(), durationText, turns: snapshot });
        localStorage.setItem('spici_voice_call_history', JSON.stringify(saved.slice(-20)));
      } catch {}

      const cardWrap = document.createElement('div');
      cardWrap.className = 'flex justify-end w-full';

      const card = document.createElement('div');
      card.className = 'w-full max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-br-md border border-slate-700 bg-slate-900 p-3.5 text-white shadow-sm';
      card.innerHTML = `
        <div class="flex items-center justify-between gap-3">
          <div class="flex items-center gap-2 min-w-0">
            <span class="text-sm font-semibold text-white">📞 You started a call</span>
            <span class="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-medium text-slate-200">${durationText}</span>
          </div>
          <button type="button" class="sv-card-toggle inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-white hover:bg-white/20 transition">
            <span>View Transcript</span>
            <span class="sv-chevron">▾</span>
          </button>
        </div>
        <div class="sv-card-panel hidden mt-3 border-t border-white/10 pt-3 space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-[11px] text-slate-400">${snapshot.length} ${snapshot.length === 1 ? 'message' : 'messages'}</span>
            <button type="button" class="sv-card-pdf rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-white/20 transition">Save PDF</button>
          </div>
          <div class="sv-card-lines max-h-64 overflow-y-auto space-y-1.5 text-xs leading-relaxed text-slate-200"></div>
        </div>
      `;

      const toggleBtn = card.querySelector('.sv-card-toggle');
      const toggleLabel = toggleBtn.querySelector('span:first-child');
      const chevron = toggleBtn.querySelector('.sv-chevron');
      const panel = card.querySelector('.sv-card-panel');
      const pdfBtn = card.querySelector('.sv-card-pdf');
      const linesEl = card.querySelector('.sv-card-lines');

      snapshot.forEach((t) => {
        const row = document.createElement('div');
        const strong = document.createElement('strong');
        strong.className = t.role === 'user' ? 'text-amber-300' : 'text-cyan-300';
        strong.textContent = t.role === 'user' ? 'You: ' : 'Spici: ';
        const span = document.createElement('span');
        span.textContent = t.text;
        row.appendChild(strong);
        row.appendChild(span);
        linesEl.appendChild(row);
      });

      toggleBtn.addEventListener('click', () => {
        const isHidden = panel.classList.toggle('hidden');
        toggleLabel.textContent = isHidden ? 'View Transcript' : 'Hide Transcript';
        chevron.textContent = isHidden ? '▾' : '▴';
      });

      pdfBtn.addEventListener('click', () => {
        saveTranscriptPdf(snapshot, durationText);
      });

      cardWrap.appendChild(card);
      listEl.appendChild(cardWrap);
      listEl.scrollTop = listEl.scrollHeight;
    }

    function getVoicesReady() {
      return new Promise((resolve) => {
        if (!window.speechSynthesis) return resolve([]);
        const existing = window.speechSynthesis.getVoices();
        if (existing && existing.length) return resolve(existing);

        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          resolve(window.speechSynthesis.getVoices() || []);
        };
        window.speechSynthesis.addEventListener('voiceschanged', done, { once: true });
        setTimeout(done, 500);
      });
    }

    function pickBestVoice(voices, langCode) {
      if (!voices || !voices.length) return null;
      const target = String(langCode || 'en-IN').toLowerCase();
      const prefix = target.split('-')[0];

      const scoreVoice = (v) => {
        const vLang = String(v.lang || '').toLowerCase();
        const vName = String(v.name || '');
        let score = 0;
        if (vLang === target) score += 100;
        else if (vLang.startsWith(prefix)) score += 60;
        else return -1;

        if (/natural|online|google|shruti|mohan|swara|neerja/i.test(vName)) score += 30;
        if (v.default) score += 5;
        return score;
      };

      let best = null;
      let bestScore = -1;
      for (const v of voices) {
        const s = scoreVoice(v);
        if (s > bestScore) {
          bestScore = s;
          best = v;
        }
      }
      return best || voices.find((v) => v.default) || voices[0];
    }

    function splitSentences(text) {
      const parts = String(text || '')
        .split(/(?<=[.!?।])\s+/)
        .map((s) => s.trim())
        .filter(Boolean);
      return parts.length ? parts : [String(text || '').trim()];
    }

    function stopRecognition() {
      if (recognition) {
        try {
          recognition.onresult = null;
          recognition.onerror = null;
          recognition.onend = null;
          recognition.stop();
        } catch {}
        recognition = null;
      }
    }

    function clearSpeechFallback() {
      if (speechFallbackTimer) {
        clearTimeout(speechFallbackTimer);
        speechFallbackTimer = null;
      }
    }

    function stopSpeech() {
      isSpeaking = false;
      clearSpeechFallback();
      if (window.speechSynthesis) {
        try {
          window.speechSynthesis.cancel();
        } catch {}
      }
    }

    function startListening() {
      if (!isOpen || isMuted || isProcessing || isSpeaking) return;
      if (!SpeechRecognition) {
        setOrbState('muted');
        console.error('[spici-voice] Speech recognition is not supported in this browser.');
        return;
      }

      stopRecognition();
      const rec = new SpeechRecognition();
      rec.lang = selectedLang;
      rec.interimResults = false;
      rec.continuous = false;
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        if (isOpen && !isMuted && !isProcessing && !isSpeaking) {
          setOrbState('listening');
        }
      };

      rec.onresult = (event) => {
        const transcript = event?.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          stopRecognition();
          handleUserSpeech(transcript);
        }
      };

      rec.onerror = (event) => {
        if (!isOpen || isMuted || isProcessing || isSpeaking) return;
        if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
          setOrbState('muted');
          console.error('[spici-voice] Microphone permission denied.');
          return;
        }
        setTimeout(() => startListening(), 400);
      };

      rec.onend = () => {
        recognition = null;
        if (isOpen && !isMuted && !isProcessing && !isSpeaking) {
          setTimeout(() => startListening(), 250);
        }
      };

      recognition = rec;
      try {
        rec.start();
      } catch {}
    }

    async function speakReply(text, langCode) {
      if (!isOpen) return;
      if (!window.speechSynthesis) {
        isSpeaking = false;
        startListening();
        return;
      }

      stopSpeech();
      isSpeaking = true;
      setOrbState('speaking');

      const voices = await getVoicesReady();
      if (!isOpen || !isSpeaking) return;

      const chunks = splitSentences(text);
      const voice = pickBestVoice(voices, langCode || selectedLang);
      let idx = 0;

      const finishSpeaking = () => {
        if (!isSpeaking) return;
        isSpeaking = false;
        clearSpeechFallback();
        if (isOpen && !isMuted) {
          startListening();
        } else if (isOpen && isMuted) {
          setOrbState('muted');
        }
      };

      const speakNext = () => {
        if (!isOpen || !isSpeaking || idx >= chunks.length) {
          finishSpeaking();
          return;
        }

        clearSpeechFallback();
        const chunkText = chunks[idx++];
        const utter = new SpeechSynthesisUtterance(chunkText);
        utter.lang = langCode || selectedLang;
        if (voice) utter.voice = voice;
        utter.rate = 1.0;

        const estMs = Math.max(4000, chunkText.length * 110);
        speechFallbackTimer = setTimeout(() => {
          speakNext();
        }, estMs);

        utter.onend = speakNext;
        utter.onerror = speakNext;
        window.speechSynthesis.speak(utter);
      };

      speakNext();
    }

    async function handleUserSpeech(text) {
      if (!isOpen || isProcessing) return;
      isProcessing = true;
      stopRecognition();
      setOrbState('thinking');
      appendTranscript('user', text);

      history.push({ role: 'user', content: text });
      if (history.length > 12) history = history.slice(-12);

      if (activeRequestController) {
        activeRequestController.abort();
      }
      activeRequestController = new AbortController();

      try {
        const res = await fetch('/api/voice/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: text,
            language: selectedLang,
            history: history.slice(-6)
          }),
          signal: activeRequestController.signal
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || `Voice request failed (${res.status})`);
        }

        const reply = String(data?.reply || '').trim();
        if (!reply) {
          throw new Error('Empty reply from @spici.');
        }

        const detectedLang = data.detectedLang || selectedLang;
        isProcessing = false;
        if (!isOpen) return;

        history.push({ role: 'assistant', content: reply });
        appendTranscript('assistant', reply);
        await speakReply(reply, detectedLang);
      } catch (err) {
        isProcessing = false;
        if (err?.name === 'AbortError' || !isOpen) return;
        console.error('[spici-voice] chat error:', err);
        setOrbState(isMuted ? 'muted' : 'listening');
        if (!isMuted) startListening();
      }
    }

    function openModal() {
      isOpen = true;
      isMuted = false;
      isProcessing = false;
      isSpeaking = false;
      callTurns = [];
      callStartTime = Date.now();
      transcriptBox.innerHTML = '';
      muteBtn.classList.remove('muted');
      modal.classList.add('open');
      if (window.speechSynthesis) {
        window.speechSynthesis.getVoices();
      }
      startListening();
      startGuestTrialTimer();
    }

    function closeModal() {
      isOpen = false;
      isProcessing = false;
      clearGuestTrialTimer();
      if (activeRequestController) {
        activeRequestController.abort();
        activeRequestController = null;
      }
      stopRecognition();
      stopSpeech();
      modal.classList.remove('open');
      if (callTurns.length > 0) {
        appendEndOfCallCard(callTurns, Date.now() - callStartTime);
      }
    }

    fab.addEventListener('click', openModal);
    endBtn.addEventListener('click', closeModal);

    orbWrap.addEventListener('click', () => {
      if (isSpeaking) {
        stopSpeech();
        if (!isMuted) startListening();
      }
    });

    muteBtn.addEventListener('click', () => {
      isMuted = !isMuted;
      muteBtn.classList.toggle('muted', isMuted);
      if (isMuted) {
        stopSpeech();
        stopRecognition();
        setOrbState('muted');
      } else {
        startListening();
      }
    });

    transcriptBtn.addEventListener('click', () => {
      const visible = transcriptBox.classList.toggle('visible');
      transcriptBtn.classList.toggle('active', visible);
      if (visible) {
        requestAnimationFrame(() => {
          transcriptBox.scrollTop = transcriptBox.scrollHeight;
        });
      }
    });

    langPills.forEach((pill) => {
      pill.addEventListener('click', () => {
        selectedLang = pill.getAttribute('data-lang') || 'en-IN';
        langPills.forEach((p) => p.classList.toggle('active', p === pill));
        moreLangs.value = '';
        if (isOpen && !isMuted && !isProcessing && !isSpeaking) {
          startListening();
        }
      });
    });

    moreLangs.addEventListener('change', () => {
      if (!moreLangs.value) return;
      selectedLang = moreLangs.value;
      langPills.forEach((p) => p.classList.remove('active'));
      if (isOpen && !isMuted && !isProcessing && !isSpeaking) {
        startListening();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
