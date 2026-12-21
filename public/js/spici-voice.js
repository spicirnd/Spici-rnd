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
    #spici-voice-fab.hidden {
      display: none !important;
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
    .sv-header-actions {
      position: relative;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .sv-globe-btn {
      background: rgba(255, 255, 255, 0.08);
      color: #e2e8f0;
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 9999px;
      width: 32px;
      height: 32px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 14px;
      cursor: pointer;
    }
    .sv-lang-popover {
      position: absolute;
      top: 40px;
      right: 0;
      z-index: 20;
      background: #16161d;
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 14px;
      padding: 8px;
      display: none;
      flex-direction: column;
      gap: 6px;
      min-width: 190px;
      box-shadow: 0 12px 28px rgba(0, 0, 0, 0.45);
    }
    .sv-lang-popover.open {
      display: flex;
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
          <div class="sv-header-actions">
            <button type="button" class="sv-transcript-toggle" id="sv-transcript-btn">Live Transcript</button>
            <button type="button" class="sv-globe-btn" id="sv-globe-btn" title="Language" aria-label="Language">🌐</button>
            <div class="sv-lang-popover" id="sv-lang-popover">
              <select class="sv-lang-select" id="sv-more-langs" aria-label="Select Language">
                <option value="auto">Auto-Detect (Default)</option>
                <option value="te-IN">తెలుగు (Telugu)</option>
                <option value="hi-IN">हिन्दी (Hindi)</option>
                <option value="en-IN">English</option>
                ${MORE_INDIAN_LANGUAGES.map((l) => `<option value="${l.code}">${l.label}</option>`).join('')}
              </select>
            </div>
          </div>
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
    const globeBtn = document.getElementById('sv-globe-btn');
    const langPopover = document.getElementById('sv-lang-popover');
    const moreLangs = document.getElementById('sv-more-langs');

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    const PREFERRED_LANG_KEY = 'spici_voice_preferred_lang';

    function getSavedPreferredLang() {
      try {
        return localStorage.getItem(PREFERRED_LANG_KEY) || 'auto';
      } catch {
        return 'auto';
      }
    }

    function savePreferredLang(lang) {
      const next = lang || 'auto';
      try {
        localStorage.setItem(PREFERRED_LANG_KEY, next);
      } catch {}
      const settingsSel = document.getElementById('spici-settings-voice-lang');
      if (settingsSel && settingsSel.value !== next) {
        settingsSel.value = next;
      }
    }

    function detectLangFromScript(text) {
      const sample = String(text || '');
      if (!sample.trim()) return '';
      if (/[\u0C00-\u0C7F]/.test(sample)) return 'te-IN';
      if (/[\u0900-\u097F]/.test(sample)) return 'hi-IN';
      if (/[\u0B80-\u0BFF]/.test(sample)) return 'ta-IN';
      if (/[\u0C80-\u0CFF]/.test(sample)) return 'kn-IN';
      if (/[\u0D00-\u0D7F]/.test(sample)) return 'ml-IN';
      if (/[\u0980-\u09FF]/.test(sample)) return 'bn-IN';
      if (/[\u0A80-\u0AFF]/.test(sample)) return 'gu-IN';
      if (/[\u0A00-\u0A7F]/.test(sample)) return 'pa-IN';
      if (/[\u0B00-\u0B7F]/.test(sample)) return 'or-IN';
      if (/[\u0600-\u06FF]/.test(sample)) return 'ur-IN';
      if (/[A-Za-z]/.test(sample)) return 'en-IN';
      return '';
    }

    function learnPreferredLangFromTurn(userText, replyText) {
      const explicitLang = detectExplicitLangRequest(userText);
      if (explicitLang) {
        selectedLang = explicitLang;
        recognitionLang = explicitLang;
        consecutiveLang = explicitLang;
        consecutiveCount = 2;
        moreLangs.value = explicitLang;
        savePreferredLang(explicitLang);
        return;
      }
      const detectedLang = detectLangFromScript(replyText || userText);
      if (!detectedLang) return;
      if (selectedLang === 'auto') {
        recognitionLang = detectedLang;
      }
      if (consecutiveLang === detectedLang) {
        consecutiveCount += 1;
      } else {
        consecutiveLang = detectedLang;
        consecutiveCount = 1;
      }
      if (consecutiveCount >= 2 && selectedLang !== detectedLang && selectedLang === 'auto') {
        selectedLang = detectedLang;
        moreLangs.value = detectedLang;
        savePreferredLang(detectedLang);
      }
    }

    function detectExplicitLangRequest(text) {
      const t = String(text || '').toLowerCase();
      if (/(?:తెలుగు|telugu)/i.test(t) && /(?:speak|talk|reply|మాట్లాడు|చెప్పు|matladu|bolo|in telugu)/i.test(t)) return 'te-IN';
      if (/(?:हिन्दी|हिंदी|hindi)/i.test(t) && /(?:speak|talk|reply|bolo|baat|in hindi)/i.test(t)) return 'hi-IN';
      if (/(?:english)/i.test(t) && /(?:speak|talk|reply|please|in english)/i.test(t)) return 'en-IN';
      if (/(?:தமிழ்|tamil|తమిళ్)/i.test(t) && /(?:speak|talk|reply|in tamil|మాట్లాడు|bolo)/i.test(t)) return 'ta-IN';
      if (/(?:ಕನ್ನಡ|kannada)/i.test(t) && /(?:speak|talk|reply|in kannada)/i.test(t)) return 'kn-IN';
      if (/(?:മലയാളം|malayalam)/i.test(t) && /(?:speak|talk|reply|in malayalam)/i.test(t)) return 'ml-IN';
      if (/(?:मराठी|marathi)/i.test(t) && /(?:speak|talk|reply|in marathi)/i.test(t)) return 'mr-IN';
      if (/(?:বাংলা|bengali)/i.test(t) && /(?:speak|talk|reply|in bengali)/i.test(t)) return 'bn-IN';
      if (/(?:ગુજરાતી|gujarati)/i.test(t) && /(?:speak|talk|reply|in gujarati)/i.test(t)) return 'gu-IN';
      if (/(?:ਪੰਜਾਬੀ|punjabi)/i.test(t) && /(?:speak|talk|reply|in punjabi)/i.test(t)) return 'pa-IN';
      if (/(?:ଓଡ଼ିଆ|odia)/i.test(t) && /(?:speak|talk|reply|in odia)/i.test(t)) return 'or-IN';
      if (/(?:اردو|urdu)/i.test(t) && /(?:speak|talk|reply|in urdu)/i.test(t)) return 'ur-IN';
      return null;
    }

    let isOpen = false;
    let isMuted = false;
    let isProcessing = false;
    let isSpeaking = false;
    let selectedLang = getSavedPreferredLang();
    let recognitionLang = selectedLang !== 'auto' ? selectedLang : 'en-IN';
    let consecutiveLang = '';
    let consecutiveCount = 0;
    let recognition = null;
    let history = [];
    let callTurns = [];
    let voiceSessionId = `vs-${Date.now()}`;
    let callStartTime = 0;
    let activeRequestController = null;
    let speechFallbackTimer = null;
    let speechResumeTimer = null;
    let guestTrialTimer = null;
    let silenceDebounceTimer = null;
    let finalBuffer = '';
    let latestInterim = '';

    // Gemini Live WebSocket audio engine state & reusable Web Audio pipeline
    let voiceEngineMode = 'fallback'; // 'live' | 'fallback'
    let liveSessionGen = 0;
    let liveWs = null;
    let liveAudioCtx = null;
    let sharedLiveAudioCtx = null;
    let workletLoadedForCtx = null;
    let workletLoadPromise = null;
    let liveMicStream = null;
    let liveMicSource = null;
    let liveMicProcessor = null;
    let liveActiveSources = [];
    let liveNextPlayTime = 0;
    let livePlaybackCooldownUntil = 0;
    let liveUserTranscript = '';
    let liveUserTurnBuffer = '';
    let liveAiTurnBuffer = '';
    let liveUserPreviewEl = null;
    let liveAiPreviewEl = null;
    let microAckTimer = null;
    let microAckActiveNodes = [];

    // Zero-latency personalized greeting preload & playback state
    let preloadedGreetingKey = '';
    let preloadedGreetingBytes = null;
    let preloadedFallbackBytes = null;
    let decodedGreetingCache = { key: '', sampleRate: 0, buffer: null };
    let decodedFallbackCache = { sampleRate: 0, buffer: null };
    let greetingActiveSource = null;
    let greetingFallbackAudio = null;
    let isGreetingPlaying = false;
    let greetingPreloadInflight = '';

    function getUserGreetingInfo() {
      let userObj = null;
      try {
        if (window.SpiciVoiceSessionBridge && typeof window.SpiciVoiceSessionBridge.getUser === 'function') {
          userObj = window.SpiciVoiceSessionBridge.getUser();
        }
      } catch {}
      if (!userObj) {
        try {
          const raw = localStorage.getItem('spici_user_v2');
          if (raw) userObj = JSON.parse(raw);
        } catch {}
      }
      const rawName = userObj && typeof userObj === 'object'
        ? (userObj.display_name || userObj.displayName || userObj.name || userObj.username || '')
        : '';
      const cleaned = String(rawName || '')
        .replace(/^@+/, '')
        .replace(/[\u0000-\u001F\u007F]/g, ' ')
        .replace(/\p{Extended_Pictographic}/gu, '')
        .trim();
      const firstToken = cleaned ? (cleaned.split(/[\s._-]+/).filter(Boolean)[0] || '') : '';
      const sanitized = firstToken.replace(/[^\p{L}\p{N}]/gu, '').trim().slice(0, 32);
      const lower = sanitized.toLowerCase();
      const firstName = (!sanitized || lower === 'guest' || lower === 'anonymous' || lower === 'user') ? '' : sanitized;
      const asciiSlug = firstName ? firstName.toLowerCase().replace(/[^a-z0-9_-]/g, '') : '';
      const slug = firstName ? (asciiSlug || `u-${encodeURIComponent(firstName.toLowerCase())}`) : 'guest';
      const cacheKey = `sulafat_te_${slug}`;
      return {
        firstName,
        isGuest: !firstName,
        displayText: firstName ? `Namaste 🙏 ${firstName}` : 'Namaste 🙏',
        spokenText: firstName ? `నమస్తే ${firstName}` : 'నమస్తే',
        cacheKey
      };
    }

    function preloadGreetingAudio(force = false) {
      if (!preloadedFallbackBytes) {
        fetch('/audio/namaste.wav', { credentials: 'same-origin' })
          .then((r) => (r.ok ? r.arrayBuffer() : null))
          .then((buf) => {
            if (buf && buf.byteLength > 44) {
              preloadedFallbackBytes = buf;
            }
          })
          .catch(() => {});
      }
      const info = getUserGreetingInfo();
      if (!force && preloadedGreetingKey === info.cacheKey && preloadedGreetingBytes) return;
      if (!force && greetingPreloadInflight === info.cacheKey) return;
      greetingPreloadInflight = info.cacheKey;
      fetch(`/api/voice/greeting?k=${encodeURIComponent(info.cacheKey)}`, { credentials: 'same-origin' })
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((buf) => {
          if (buf && buf.byteLength > 44) {
            preloadedGreetingKey = info.cacheKey;
            preloadedGreetingBytes = buf;
            if (decodedGreetingCache.key !== info.cacheKey) {
              decodedGreetingCache = { key: '', sampleRate: 0, buffer: null };
            }
          }
        })
        .catch(() => {})
        .finally(() => {
          if (greetingPreloadInflight === info.cacheKey) greetingPreloadInflight = '';
        });
    }

    function stopGreetingPlayback() {
      isGreetingPlaying = false;
      if (greetingActiveSource) {
        try {
          greetingActiveSource.onended = null;
          greetingActiveSource.stop();
        } catch {}
        greetingActiveSource = null;
      }
      if (greetingFallbackAudio) {
        try {
          greetingFallbackAudio.onended = null;
          greetingFallbackAudio.onerror = null;
          greetingFallbackAudio.pause();
          greetingFallbackAudio.src = '';
        } catch {}
        greetingFallbackAudio = null;
      }
    }

    function startInstantGreetingPlayback(ctx, greetingInfo, gen) {
      stopGreetingPlayback();
      isGreetingPlaying = true;
      isSpeaking = true;
      setOrbState('speaking');

      const finishGreeting = () => {
        if (!isGreetingPlaying && !greetingActiveSource && !greetingFallbackAudio) return;
        isGreetingPlaying = false;
        greetingActiveSource = null;
        greetingFallbackAudio = null;
        livePlaybackCooldownUntil = Date.now() + 250;
        if (liveActiveSources.length === 0) {
          isSpeaking = false;
          updateOrbVolumeGlow(0);
          if (isOpen) {
            setOrbState(isMuted ? 'muted' : 'listening');
          }
        }
        if (isOpen && gen === liveSessionGen && voiceEngineMode === 'fallback' && !isMuted && !isProcessing) {
          startListening();
        }
      };

      const playDecodedBuffer = (audioBuf) => {
        if (!isOpen || gen !== liveSessionGen || !isGreetingPlaying || !ctx) {
          finishGreeting();
          return;
        }
        try {
          if (ctx.state === 'suspended') ctx.resume().catch(() => {});
          const src = ctx.createBufferSource();
          src.buffer = audioBuf;
          src.connect(ctx.destination);
          greetingActiveSource = src;
          src.onended = finishGreeting;
          src.start(0);
        } catch {
          finishGreeting();
        }
      };

      // 1. Reuse already-decoded AudioBuffer for zero-latency replay
      if (ctx && decodedGreetingCache.buffer && decodedGreetingCache.key === greetingInfo.cacheKey && decodedGreetingCache.sampleRate === ctx.sampleRate) {
        playDecodedBuffer(decodedGreetingCache.buffer);
        return;
      }

      // 2. Decode preloaded personalized WAV bytes
      if (ctx && preloadedGreetingBytes && preloadedGreetingKey === greetingInfo.cacheKey) {
        ctx.decodeAudioData(preloadedGreetingBytes.slice(0))
          .then((audioBuf) => {
            decodedGreetingCache = { key: greetingInfo.cacheKey, sampleRate: ctx.sampleRate, buffer: audioBuf };
            playDecodedBuffer(audioBuf);
          })
          .catch(() => finishGreeting());
        return;
      }

      // 3. Fallback to preloaded static /audio/namaste.wav (decode once, then reuse)
      if (ctx && decodedFallbackCache.buffer && decodedFallbackCache.sampleRate === ctx.sampleRate) {
        playDecodedBuffer(decodedFallbackCache.buffer);
        return;
      }
      if (ctx && preloadedFallbackBytes) {
        ctx.decodeAudioData(preloadedFallbackBytes.slice(0))
          .then((audioBuf) => {
            decodedFallbackCache = { sampleRate: ctx.sampleRate, buffer: audioBuf };
            playDecodedBuffer(audioBuf);
          })
          .catch(() => finishGreeting());
        return;
      }

      // 4. Last-resort direct audio element fallback to static /audio/namaste.wav
      try {
        const audio = new Audio('/audio/namaste.wav');
        greetingFallbackAudio = audio;
        audio.onended = finishGreeting;
        audio.onerror = finishGreeting;
        audio.play().catch(finishGreeting);
      } catch {
        finishGreeting();
      }
    }

    const STOP_WORDS_RE = /^(?:stop|wait|ఆపు|ఆగు|ruko|bas)[.!?\s]*$/i;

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

    function stripThinkingFromTranscript(text) {
      let out = String(text || '')
        .replace(/<(?:think|thought|reasoning)>[\s\S]*?<\/(?:think|thought|reasoning)>/gi, '')
        .replace(/<(?:think|thought|reasoning)>[\s\S]*$/gi, '');

      const labeledMatch = out.match(/^(?:\s*(?:Here(?:'s| is) a |My )?thinking process\s*:[\s\S]*?)\n\s*(?:Final Answer|Response|Answer)\s*:\s*([\s\S]+)$/i);
      if (labeledMatch && labeledMatch[1] && labeledMatch[1].trim()) {
        return labeledMatch[1].trim();
      }

      const paraMatch = out.match(/^\s*(?:Here(?:'s| is) a |My )?thinking process\s*:[\s\S]*?\n\s*\n+([\s\S]+)$/i);
      if (paraMatch && paraMatch[1] && paraMatch[1].trim()) {
        return paraMatch[1].trim();
      }

      return out.trim();
    }

    function appendTranscript(role, text, turnId = '', opts = {}) {
      if (role !== 'user' && role !== 'assistant') return;
      const cleanText = role === 'assistant' ? stripThinkingFromTranscript(text) : String(text || '').trim();
      if (!cleanText) return;
      const normRole = role === 'user' ? 'user' : 'spici';
      if (turnId) {
        const existingIdx = callTurns.findIndex((t) => t && t.turnId === turnId && t.role === normRole);
        if (existingIdx >= 0) {
          callTurns[existingIdx].text = cleanText;
        } else {
          callTurns.push({ role: normRole, text: cleanText, turnId });
        }
      } else {
        callTurns.push({ role: normRole, text: cleanText });
      }
      if (!opts.skipPersist) {
        try {
          if (window.SpiciVoiceSessionBridge && typeof window.SpiciVoiceSessionBridge.onVoiceTurn === 'function') {
            window.SpiciVoiceSessionBridge.onVoiceTurn({
              role: role === 'user' ? 'user' : 'bot',
              text: cleanText,
              turnId: turnId || `vt-${role}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
            });
          }
        } catch {}
      }
      if (turnId) {
        const existingEl = transcriptBox.querySelector(`.sv-t-line.${role}[data-turn-id="${turnId}"]`);
        if (existingEl) {
          const spanEl = existingEl.querySelector('span');
          if (spanEl) spanEl.textContent = cleanText;
          if (liveAiPreviewEl === existingEl) liveAiPreviewEl = null;
          if (liveUserPreviewEl === existingEl) liveUserPreviewEl = null;
          requestAnimationFrame(() => {
            transcriptBox.scrollTop = transcriptBox.scrollHeight;
          });
          return;
        }
      }
      const line = document.createElement('div');
      line.className = `sv-t-line ${role}`;
      if (turnId) line.setAttribute('data-turn-id', turnId);
      const label = role === 'user' ? 'You:' : 'Spici:';
      line.innerHTML = `<strong>${label}</strong><span></span>`;
      line.querySelector('span').textContent = cleanText;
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

    let activeFallbackTtsAudio = null;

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
      if (speechResumeTimer) {
        clearTimeout(speechResumeTimer);
        speechResumeTimer = null;
      }
      if (activeFallbackTtsAudio) {
        try {
          activeFallbackTtsAudio.onended = null;
          activeFallbackTtsAudio.onerror = null;
          activeFallbackTtsAudio.pause();
          activeFallbackTtsAudio.src = '';
        } catch {}
        activeFallbackTtsAudio = null;
      }
    }

    function clearSilenceDebounce() {
      if (silenceDebounceTimer) {
        clearTimeout(silenceDebounceTimer);
        silenceDebounceTimer = null;
      }
    }

    let bargeInTimer = null;
    let bargeInStream = null;
    let bargeInAudioCtx = null;
    let bargeInSource = null;

    function stopActiveFallbackAudio() {
      if (activeFallbackTtsAudio) {
        try {
          activeFallbackTtsAudio.onended = null;
          activeFallbackTtsAudio.onerror = null;
          activeFallbackTtsAudio.onplaying = null;
          activeFallbackTtsAudio.pause();
          activeFallbackTtsAudio.src = '';
        } catch {}
        activeFallbackTtsAudio = null;
      }
    }

    function stopBargeInMonitor() {
      if (bargeInTimer) {
        clearInterval(bargeInTimer);
        bargeInTimer = null;
      }
      if (bargeInSource) {
        try { bargeInSource.disconnect(); } catch {}
        bargeInSource = null;
      }
      if (bargeInStream) {
        try { bargeInStream.getTracks().forEach((tr) => tr.stop()); } catch {}
        bargeInStream = null;
      }
      if (bargeInAudioCtx) {
        try { if (bargeInAudioCtx.state !== 'closed') bargeInAudioCtx.close().catch(() => {}); } catch {}
        bargeInAudioCtx = null;
      }
    }

    async function startBargeInMonitor(mySpeakGen) {
      stopBargeInMonitor();
      if (!isOpen || isMuted || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
        });
        if (!isOpen || isMuted || !isSpeaking || mySpeakGen !== modal._speakGen) {
          try { stream.getTracks().forEach((tr) => tr.stop()); } catch {}
          return;
        }
        bargeInStream = stream;
        bargeInAudioCtx = new AC();
        if (bargeInAudioCtx.state === 'suspended') await bargeInAudioCtx.resume().catch(() => {});
        bargeInSource = bargeInAudioCtx.createMediaStreamSource(stream);
        const analyser = bargeInAudioCtx.createAnalyser();
        analyser.fftSize = 1024;
        bargeInSource.connect(analyser);
        const buf = new Float32Array(analyser.fftSize);
        const startedAt = Date.now();
        let loudFrames = 0;

        bargeInTimer = setInterval(() => {
          if (!isOpen || isMuted || !isSpeaking || mySpeakGen !== modal._speakGen) {
            stopBargeInMonitor();
            return;
          }
          if (Date.now() - startedAt < 500) return;
          analyser.getFloatTimeDomainData(buf);
          let sumSq = 0;
          for (let i = 0; i < buf.length; i++) sumSq += buf[i] * buf[i];
          const rms = Math.sqrt(sumSq / buf.length);
          if (rms > 0.068) {
            loudFrames += 1;
            if (loudFrames >= 5) {
              modal._speakGen = (modal._speakGen || 0) + 1;
              stopBargeInMonitor();
              stopActiveFallbackAudio();
              stopSpeech();
              if (activeRequestController) {
                activeRequestController.abort();
                activeRequestController = null;
              }
              setOrbState('listening');
              setTimeout(() => {
                if (isOpen && !isMuted && !isProcessing && !isSpeaking) {
                  startListening();
                }
              }, 90);
            }
          } else {
            loudFrames = 0;
          }
        }, 60);
      } catch {}
    }

    function isLikelyIncompleteUtterance(text) {
      const t = String(text || "").trim().toLowerCase();
      if (!t) return false;
      if (/[,;:]$/.test(t)) return true;
      if (/(?:\b(?:and|or|but|like|so|because|that|which|about|with|for|to|of|in|from|if|when)\b|(?:కదా|లాగా|కానీ|మరియు|అంటే|ఇంకా|అలాగే|లేదా|కోసం|గురించి|అయితే|అని|ఉన్న|లాంటి|మోడల్స్|और|लेकिन|जैसे|कि|तो))$/.test(t)) {
        return true;
      }
      return false;
    }

    function startListening() {
      if (!isOpen || isMuted || isProcessing || isSpeaking) return;
      if (recognition) return;
      if (!SpeechRecognition) {
        setOrbState('muted');
        console.error('[spici-voice] Speech recognition is not supported in this browser.');
        return;
      }

      stopBargeInMonitor();
      finalBuffer = '';
      latestInterim = '';
      clearSilenceDebounce();

      const rec = new SpeechRecognition();
      rec.lang = selectedLang === 'auto' ? recognitionLang : selectedLang;
      rec.interimResults = true;
      rec.continuous = true;
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        if (isOpen && !isMuted && !isProcessing && !isSpeaking) {
          setOrbState('listening');
        }
      };

      rec.onresult = (event) => {
        if (!isOpen || isMuted || isSpeaking || isProcessing) return;

        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const txt = res?.[0]?.transcript || '';
          if (res.isFinal) {
            finalBuffer = `${finalBuffer} ${txt}`.trim();
          } else {
            interim += txt;
          }
        }
        latestInterim = interim.trim();
        const combined = `${finalBuffer} ${latestInterim}`.trim();
        if (!combined) return;

        updateLivePreviewLine('user', combined);
        const waitMs = isLikelyIncompleteUtterance(combined) ? 1150 : 900;

        clearSilenceDebounce();
        silenceDebounceTimer = setTimeout(() => {
          if (!isOpen || isMuted || isSpeaking || isProcessing) return;
          const utterance = `${finalBuffer} ${latestInterim}`.trim();
          finalBuffer = '';
          latestInterim = '';
          if (!utterance || STOP_WORDS_RE.test(utterance)) {
            if (liveUserPreviewEl) { liveUserPreviewEl.remove(); liveUserPreviewEl = null; }
            return;
          }
          const nowMs = Date.now();
          if (modal._lastUserUtt === utterance && (nowMs - (modal._lastUserUttAt || 0)) < 3500) {
            if (liveUserPreviewEl) { liveUserPreviewEl.remove(); liveUserPreviewEl = null; }
            return;
          }
          modal._lastUserUtt = utterance;
          modal._lastUserUttAt = nowMs;
          handleUserSpeech(utterance);
        }, waitMs);
      };

      rec.onerror = (event) => {
        if (!isOpen || isMuted) return;
        if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
          setOrbState('muted');
          console.error('[spici-voice] Microphone permission denied.');
          return;
        }
        recognition = null;
        if (!isProcessing && !isSpeaking) {
          setTimeout(() => startListening(), 450);
        }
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

    function ensureSharedAudioCtx() {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!sharedLiveAudioCtx || sharedLiveAudioCtx.state === 'closed') {
        sharedLiveAudioCtx = new AC();
        workletLoadedForCtx = null;
        workletLoadPromise = null;
      }
      if (sharedLiveAudioCtx.state === 'suspended') {
        sharedLiveAudioCtx.resume().catch(() => {});
      }
      return sharedLiveAudioCtx;
    }

    function ensureWorkletLoaded(ctx) {
      if (!ctx || !ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') {
        return Promise.resolve(false);
      }
      if (workletLoadedForCtx === ctx) return Promise.resolve(true);
      if (workletLoadPromise) return workletLoadPromise;
      const workletSrc = [
        'class SpiciMicProcessor extends AudioWorkletProcessor {',
        '  constructor() { super(); this.buf = new Float32Array(2048); this.pos = 0; }',
        '  process(inputs) {',
        '    const ch = inputs && inputs[0] && inputs[0][0];',
        '    if (ch) {',
        '      for (let i = 0; i < ch.length; i++) {',
        '        this.buf[this.pos++] = ch[i];',
        '        if (this.pos >= this.buf.length) {',
        '          this.port.postMessage(this.buf.slice(0));',
        '          this.pos = 0;',
        '        }',
        '      }',
        '    }',
        '    return true;',
        '  }',
        '}',
        'registerProcessor("spici-mic-processor", SpiciMicProcessor);'
      ].join('\n');
      const blob = new Blob([workletSrc], { type: 'application/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      workletLoadPromise = ctx.audioWorklet
        .addModule(blobUrl)
        .then(() => {
          workletLoadedForCtx = ctx;
          return true;
        })
        .catch(() => false)
        .finally(() => {
          URL.revokeObjectURL(blobUrl);
        });
      return workletLoadPromise;
    }

    function cancelMicroAckPulse() {
      if (microAckTimer) {
        clearTimeout(microAckTimer);
        microAckTimer = null;
      }
      if (microAckActiveNodes.length && sharedLiveAudioCtx) {
        const now = sharedLiveAudioCtx.currentTime;
        for (const { osc, gain } of microAckActiveNodes) {
          try {
            gain.gain.cancelScheduledValues(now);
            gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
            osc.stop(now + 0.03);
          } catch {}
        }
      }
      microAckActiveNodes = [];
    }

    function scheduleMicroAckPulse(delayMs = 370) {
      cancelMicroAckPulse();
      microAckTimer = setTimeout(() => {
        microAckTimer = null;
        if (!isOpen || isMuted || isSpeaking) return;
        const ctx = ensureSharedAudioCtx();
        if (!ctx) return;
        try {
          const now = ctx.currentTime;
          const notes = [
            { freq: 523.25, offset: 0, dur: 0.09 },
            { freq: 659.25, offset: 0.08, dur: 0.12 }
          ];
          for (const n of notes) {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(n.freq, now + n.offset);
            gain.gain.setValueAtTime(0.0001, now + n.offset);
            gain.gain.exponentialRampToValueAtTime(0.022, now + n.offset + 0.018);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + n.offset + n.dur);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now + n.offset);
            osc.stop(now + n.offset + n.dur + 0.01);
            microAckActiveNodes.push({ osc, gain });
          }
        } catch {}
      }, delayMs);
    }

    function sanitizeTextForTtsClient(text) {
      return String(text || '')
        .replace(/\[\[\s*EVIDENCE\s*:[^\]]*\]\]\s*/gi, '')
        .replace(/\[\[\s*FOLLOWUPS\s*:[\s\S]*?\]\]\s*/gi, '')
        .replace(/\[(?:source|cite|ref|reference|link|\d+)\]\([^)]+\)/gi, '')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/https?:\/\/\S+/gi, '')
        .replace(/[*_`~#>|]+/g, '')
        .replace(/\p{Extended_Pictographic}/gu, '')
        .replace(/\s+/g, ' ')
        .trim();
    }

    async function speakReply(text, langCode) {
      if (!isOpen) return;
      const mySpeakGen = (modal._speakGen || 0) + 1;
      modal._speakGen = mySpeakGen;
      cancelMicroAckPulse();
      clearSilenceDebounce();
      finalBuffer = '';
      latestInterim = '';
      stopBargeInMonitor();
      stopActiveFallbackAudio();
      stopSpeech();
      stopRecognition();
      isSpeaking = true;
      setOrbState('speaking');
      startBargeInMonitor(mySpeakGen);

      const cleanForTts = sanitizeTextForTtsClient(text);
      const chunks = splitSentences(cleanForTts);
      const targetLang = String(langCode || selectedLang || 'en-IN').trim() || 'en-IN';
      let idx = 0;

      const finishSpeaking = () => {
        if (mySpeakGen !== modal._speakGen) return;
        stopBargeInMonitor();
        stopActiveFallbackAudio();
        if (!isSpeaking) return;
        stopSpeech();
        if (isOpen && !isMuted) {
          speechResumeTimer = setTimeout(() => {
            speechResumeTimer = null;
            if (isOpen && !isMuted && !isProcessing && !isSpeaking && mySpeakGen === modal._speakGen) {
              startListening();
            }
          }, 350);
        } else if (isOpen && isMuted) {
          setOrbState('muted');
        }
      };

      const speakNext = () => {
        if (!isOpen || !isSpeaking || mySpeakGen !== modal._speakGen || idx >= chunks.length) {
          finishSpeaking();
          return;
        }
        clearSpeechFallback();
        stopActiveFallbackAudio();
        const chunkText = String(chunks[idx++] || '').trim().slice(0, 200);
        if (!chunkText) {
          speakNext();
          return;
        }
        const audio = new Audio(`/api/agent/tts?text=${encodeURIComponent(chunkText)}&lang=${encodeURIComponent(targetLang)}`);
        activeFallbackTtsAudio = audio;
        let chunkDone = false;
        const advance = () => {
          if (chunkDone) return;
          chunkDone = true;
          clearSpeechFallback();
          if (activeFallbackTtsAudio === audio) stopActiveFallbackAudio();
          if (!isOpen || !isSpeaking || mySpeakGen !== modal._speakGen) return;
          speakNext();
        };
        speechFallbackTimer = setTimeout(advance, 16000);
        audio.onplaying = () => {
          cancelMicroAckPulse();
          if (chunkDone || mySpeakGen !== modal._speakGen) return;
          clearSpeechFallback();
          const playCapMs = Math.max(12000, chunkText.length * 240);
          speechFallbackTimer = setTimeout(advance, playCapMs);
        };
        audio.onended = advance;
        audio.onerror = advance;
        audio.play().catch(advance);
      };

      speakNext();
    }

    async function handleUserSpeech(text) {
      if (!isOpen || isProcessing) return;
      clearSilenceDebounce();
      finalBuffer = '';
      latestInterim = '';
      if (liveUserPreviewEl) { liveUserPreviewEl.remove(); liveUserPreviewEl = null; }
      stopBargeInMonitor();
      stopActiveFallbackAudio();
      stopSpeech();
      isProcessing = true;
      stopRecognition();
      setOrbState('thinking');
      appendTranscript('user', text);
      scheduleMicroAckPulse(370);

      const explicitLang = detectExplicitLangRequest(text);
      if (explicitLang) {
        selectedLang = explicitLang;
        recognitionLang = explicitLang;
        moreLangs.value = explicitLang;
        savePreferredLang(explicitLang);
      }

      history.push({ role: 'user', content: text });
      if (history.length > 32) history = history.slice(-32);

      if (activeRequestController) {
        activeRequestController.abort();
      }
      activeRequestController = new AbortController();
      const mySpeakGen = (modal._speakGen || 0) + 1;
      modal._speakGen = mySpeakGen;
      const turnId = `vt-${Date.now()}-${mySpeakGen}`;

      // Pipelined Clause-Level Streaming TTS Player
      const clauseQueue = [];
      let playingClause = false;
      let streamDone = false;
      let startedSpeakingAny = false;
      let streamedTextSoFar = '';
      let finalPayload = null;

      const finishStreamedSpeech = () => {
        if (mySpeakGen !== modal._speakGen) return;
        cancelMicroAckPulse();
        stopBargeInMonitor();
        stopActiveFallbackAudio();
        stopSpeech();
        isProcessing = false;
        if (isOpen && !isMuted) {
          setOrbState('listening');
          speechResumeTimer = setTimeout(() => {
            speechResumeTimer = null;
            if (isOpen && !isMuted && !isProcessing && !isSpeaking && mySpeakGen === modal._speakGen) {
              startListening();
            }
          }, 300);
        } else if (isOpen && isMuted) {
          setOrbState('muted');
        }
      };

      const playNextQueuedClause = () => {
        if (!isOpen || mySpeakGen !== modal._speakGen) return;
        if (clauseQueue.length === 0) {
          playingClause = false;
          if (streamDone) finishStreamedSpeech();
          return;
        }
        playingClause = true;
        if (!startedSpeakingAny) {
          startedSpeakingAny = true;
          isSpeaking = true;
          setOrbState('speaking');
          startBargeInMonitor(mySpeakGen);
        }
        const entry = clauseQueue.shift();
        const audioUrl = `/api/agent/tts?text=${encodeURIComponent(entry.text.slice(0, 200))}&lang=${encodeURIComponent(entry.lang)}`;
        const audio = new Audio(audioUrl);
        activeFallbackTtsAudio = audio;
        let settled = false;
        const advance = () => {
          if (settled) return;
          settled = true;
          clearSpeechFallback();
          if (activeFallbackTtsAudio === audio) stopActiveFallbackAudio();
          playNextQueuedClause();
        };
        speechFallbackTimer = setTimeout(advance, 14000);
        audio.onplaying = () => {
          cancelMicroAckPulse();
          if (settled || mySpeakGen !== modal._speakGen) return;
          clearSpeechFallback();
          speechFallbackTimer = setTimeout(advance, Math.max(10000, entry.text.length * 220));
        };
        audio.onended = advance;
        audio.onerror = advance;
        audio.play().catch(advance);
      };

      try {
        const res = await fetch('/api/voice/chat?stream=1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Accept': 'text/event-stream' },
          body: JSON.stringify({
            message: text,
            language: selectedLang,
            preferredLanguage: selectedLang,
            sessionId: voiceSessionId,
            conversationId: voiceSessionId,
            history: history.slice(-17, -1)
          }),
          signal: activeRequestController.signal
        });

        const ct = String(res.headers.get('content-type') || '');
        if (res.ok && res.body && typeof res.body.getReader === 'function' && /text\/event-stream/i.test(ct)) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder('utf-8');
          let sseBuf = '';
          const processFrame = (frame) => {
            let evType = 'message';
            let dataLine = '';
            for (const line of frame.split(/\r?\n/)) {
              if (line.startsWith('event:')) evType = line.slice(6).trim();
              else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
            }
            if (!dataLine) return;
            let parsed = {};
            try { parsed = JSON.parse(dataLine); } catch { return; }
            if (evType === 'clause' && parsed.text) {
              const cleanClause = sanitizeTextForTtsClient(parsed.text);
              if (cleanClause) {
                streamedTextSoFar = streamedTextSoFar ? `${streamedTextSoFar} ${cleanClause}` : cleanClause;
                updateLivePreviewLine('assistant', streamedTextSoFar, turnId);
                const cLang = parsed.lang || (selectedLang === 'auto' ? recognitionLang : selectedLang);
                clauseQueue.push({ text: cleanClause, lang: cLang });
                if (!playingClause && mySpeakGen === modal._speakGen) {
                  playNextQueuedClause();
                }
              }
            } else if (evType === 'done') {
              finalPayload = parsed;
            }
          };

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            sseBuf += decoder.decode(value, { stream: true });
            const frames = sseBuf.split(/\r?\n\r?\n/);
            sseBuf = frames.pop() || '';
            for (const frame of frames) processFrame(frame);
          }
          sseBuf += decoder.decode();
          if (sseBuf.trim()) {
            for (const frame of sseBuf.split(/\r?\n\r?\n/)) {
              if (frame.trim()) processFrame(frame);
            }
          }

          streamDone = true;
          const reply = stripThinkingFromTranscript(finalPayload?.reply || streamedTextSoFar);
          if (!reply) throw new Error('Empty reply from @spici.');

          const detectedLang = finalPayload?.detectedLang || (selectedLang === 'auto' ? recognitionLang : selectedLang);
          if (selectedLang === 'auto' && detectedLang) {
            recognitionLang = detectedLang;
            if (consecutiveLang === detectedLang) consecutiveCount += 1;
            else { consecutiveLang = detectedLang; consecutiveCount = 1; }
            if (consecutiveCount >= 2) {
              selectedLang = detectedLang;
              moreLangs.value = detectedLang;
              savePreferredLang(detectedLang);
            }
          }
          if (finalPayload?.sessionId) voiceSessionId = finalPayload.sessionId;
          history.push({ role: 'assistant', content: reply });
          if (history.length > 32) history = history.slice(-32);
          appendTranscript('assistant', reply, turnId);

          if (!startedSpeakingAny && clauseQueue.length === 0) {
            isProcessing = false;
            await speakReply(reply, detectedLang);
          } else if (!playingClause && clauseQueue.length === 0) {
            finishStreamedSpeech();
          }
          return;
        }

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || `Voice request failed (${res.status})`);
        }
        const reply = stripThinkingFromTranscript(data?.reply);
        if (!reply) throw new Error('Empty reply from @spici.');

        const detectedLang = data.detectedLang || (selectedLang === 'auto' ? recognitionLang : selectedLang);
        if (selectedLang === 'auto' && detectedLang) {
          recognitionLang = detectedLang;
          if (consecutiveLang === detectedLang) consecutiveCount += 1;
          else { consecutiveLang = detectedLang; consecutiveCount = 1; }
          if (consecutiveCount >= 2) {
            selectedLang = detectedLang;
            moreLangs.value = detectedLang;
            savePreferredLang(detectedLang);
          }
        }
        isProcessing = false;
        if (!isOpen) return;
        if (data?.sessionId) voiceSessionId = data.sessionId;
        history.push({ role: 'assistant', content: reply });
        if (history.length > 32) history = history.slice(-32);
        appendTranscript('assistant', reply, turnId);
        await speakReply(reply, detectedLang);
      } catch (err) {
        cancelMicroAckPulse();
        isProcessing = false;
        if (err?.name === 'AbortError' || !isOpen) return;
        console.error('[spici-voice] chat error:', err);
        setOrbState(isMuted ? 'muted' : 'listening');
        if (!isMuted) startListening();
      }
    }

    function updateOrbVolumeGlow(rms) {
      const orbEl = orbWrap ? orbWrap.querySelector('.sv-orb') : null;
      if (!orbEl) return;
      const clamped = Math.min(1, Math.max(0, (rms || 0) * 6));
      if (clamped > 0.02) {
        const scale = (1 + clamped * 0.14).toFixed(3);
        const spread = Math.round(28 + clamped * 44);
        orbEl.style.transform = `scale(${scale})`;
        orbEl.style.boxShadow = `0 0 ${spread}px rgba(139, 92, 246, ${(0.45 + clamped * 0.4).toFixed(2)}), 0 0 ${spread + 14}px rgba(6, 182, 212, ${(0.25 + clamped * 0.35).toFixed(2)})`;
      } else {
        orbEl.style.transform = '';
        orbEl.style.boxShadow = '';
      }
    }

    function clearLivePlaybackQueue() {
      stopGreetingPlayback();
      for (let i = 0; i < liveActiveSources.length; i++) {
        try {
          liveActiveSources[i].onended = null;
          liveActiveSources[i].stop();
        } catch {}
      }
      liveActiveSources = [];
      liveNextPlayTime = 0;
      livePlaybackCooldownUntil = 0;
      isSpeaking = false;
      updateOrbVolumeGlow(0);
    }

    function updateLivePreviewLine(role, text, turnId = '') {
      const clean = role === 'assistant' ? stripThinkingFromTranscript(text) : String(text || '').trim();
      if (!clean) return;
      if (role === 'user') {
        if (!liveUserPreviewEl) {
          liveUserPreviewEl = document.createElement('div');
          liveUserPreviewEl.className = 'sv-t-line user';
          if (turnId) liveUserPreviewEl.setAttribute('data-turn-id', turnId);
          liveUserPreviewEl.innerHTML = '<strong>You:</strong><span></span>';
          transcriptBox.appendChild(liveUserPreviewEl);
        } else if (turnId) {
          liveUserPreviewEl.setAttribute('data-turn-id', turnId);
        }
        liveUserPreviewEl.querySelector('span').textContent = clean;
      } else {
        if (!liveAiPreviewEl) {
          liveAiPreviewEl = document.createElement('div');
          liveAiPreviewEl.className = 'sv-t-line assistant';
          if (turnId) liveAiPreviewEl.setAttribute('data-turn-id', turnId);
          liveAiPreviewEl.innerHTML = '<strong>Spici:</strong><span></span>';
          transcriptBox.appendChild(liveAiPreviewEl);
        } else if (turnId) {
          liveAiPreviewEl.setAttribute('data-turn-id', turnId);
        }
        liveAiPreviewEl.querySelector('span').textContent = clean;
      }
      requestAnimationFrame(() => {
        transcriptBox.scrollTop = transcriptBox.scrollHeight;
      });
    }

    function flushLiveTranscriptTurns() {
      const userTxt = String(liveUserTurnBuffer || '').trim();
      liveUserTurnBuffer = '';
      if (liveUserPreviewEl) {
        liveUserPreviewEl.remove();
        liveUserPreviewEl = null;
      }
      if (userTxt) {
        appendTranscript('user', userTxt);
      }

      const aiTxt = stripThinkingFromTranscript(liveAiTurnBuffer);
      liveAiTurnBuffer = '';
      if (liveAiPreviewEl) {
        liveAiPreviewEl.remove();
        liveAiPreviewEl = null;
      }
      if (aiTxt) {
        appendTranscript('assistant', aiTxt);
      }
      if (userTxt || aiTxt) {
        learnPreferredLangFromTurn(userTxt, aiTxt);
      }
    }

    function stopLiveMode(opts = {}) {
      const preserveGreeting = Boolean(opts && opts.preserveGreeting);
      modal._liveSetupReady = false;
      liveSessionGen += 1;
      cancelMicroAckPulse();
      flushLiveTranscriptTurns();
      if (preserveGreeting) {
        for (let i = 0; i < liveActiveSources.length; i++) {
          try {
            liveActiveSources[i].onended = null;
            liveActiveSources[i].stop();
          } catch {}
        }
        liveActiveSources = [];
        liveNextPlayTime = 0;
        livePlaybackCooldownUntil = 0;
      } else {
        clearLivePlaybackQueue();
      }
      updateOrbVolumeGlow(0);

      if (liveMicProcessor) {
        try {
          if (liveMicProcessor.port) liveMicProcessor.port.onmessage = null;
          liveMicProcessor.onaudioprocess = null;
          liveMicProcessor.disconnect();
        } catch {}
        liveMicProcessor = null;
      }
      if (liveMicSource) {
        try { liveMicSource.disconnect(); } catch {}
        liveMicSource = null;
      }
      if (liveMicStream) {
        try {
          liveMicStream.getTracks().forEach((tr) => tr.stop());
        } catch {}
        liveMicStream = null;
      }
      if (liveWs) {
        try {
          liveWs.onopen = null;
          liveWs.onmessage = null;
          liveWs.onerror = null;
          liveWs.onclose = null;
          if (liveWs.readyState === WebSocket.OPEN || liveWs.readyState === WebSocket.CONNECTING) {
            liveWs.close();
          }
        } catch {}
        liveWs = null;
      }
      // Keep sharedLiveAudioCtx warm across opens/closes for instant reopen
      if (liveAudioCtx && liveAudioCtx !== sharedLiveAudioCtx) {
        try {
          if (liveAudioCtx.state !== 'closed') liveAudioCtx.close().catch(() => {});
        } catch {}
      }
      liveAudioCtx = null;
    }

    function base64FromInt16(int16Arr) {
      const bytes = new Uint8Array(int16Arr.buffer, int16Arr.byteOffset, int16Arr.byteLength);
      let bin = '';
      const chunkSize = 0x8000;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
      }
      return btoa(bin);
    }

    function downsampleFloat32ToInt16(input, inputRate, targetRate) {
      if (inputRate === targetRate) {
        const out = new Int16Array(input.length);
        for (let i = 0; i < input.length; i++) {
          const s = Math.max(-1, Math.min(1, input[i]));
          out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }
        return out;
      }
      const ratio = inputRate / targetRate;
      const outLen = Math.max(1, Math.floor(input.length / ratio));
      const out = new Int16Array(outLen);
      for (let i = 0; i < outLen; i++) {
        const start = Math.floor(i * ratio);
        const end = Math.min(input.length, Math.floor((i + 1) * ratio));
        let sum = 0;
        let count = 0;
        for (let j = start; j < end; j++) {
          sum += input[j];
          count += 1;
        }
        const sample = count ? sum / count : input[start] || 0;
        const clamped = Math.max(-1, Math.min(1, sample));
        out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
      }
      return out;
    }

    function playLivePcm24k(base64Data) {
      if (!liveAudioCtx || !isOpen) return;
      cancelMicroAckPulse();
      if (liveAudioCtx.state === 'suspended') {
        liveAudioCtx.resume().catch(() => {});
      }
      const bin = atob(base64Data);
      const len = bin.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      const int16 = new Int16Array(bytes.buffer);
      if (!int16.length) return;

      const float32 = new Float32Array(int16.length);
      let sumSq = 0;
      for (let i = 0; i < int16.length; i++) {
        const v = int16[i] / 32768;
        float32[i] = v;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / float32.length);
      updateOrbVolumeGlow(rms);

      const audioBuf = liveAudioCtx.createBuffer(1, float32.length, 24000);
      audioBuf.getChannelData(0).set(float32);

      const src = liveAudioCtx.createBufferSource();
      src.buffer = audioBuf;
      src.connect(liveAudioCtx.destination);

      const now = liveAudioCtx.currentTime;
      if (liveNextPlayTime < now) {
        liveNextPlayTime = now + 0.004;
      }
      const startAt = liveNextPlayTime;
      liveNextPlayTime = startAt + audioBuf.duration;

      isSpeaking = true;
      setOrbState('speaking');
      liveActiveSources.push(src);

      src.onended = () => {
        const idx = liveActiveSources.indexOf(src);
        if (idx !== -1) liveActiveSources.splice(idx, 1);
        if (liveActiveSources.length === 0) {
          livePlaybackCooldownUntil = Date.now() + 300;
          isSpeaking = false;
          updateOrbVolumeGlow(0);
          if (isOpen) {
            setOrbState(isMuted ? 'muted' : 'listening');
          }
        }
      };

      src.start(startAt);
    }

    function startFallbackChatMode() {
      voiceEngineMode = 'fallback';
      stopLiveMode({ preserveGreeting: true });
      if (!isOpen) return;
      if (isGreetingPlaying) {
        setOrbState('speaking');
        return;
      }
      setOrbState(isMuted ? 'muted' : 'listening');
      if (!isMuted) startListening();
    }

    async function connectLiveWebSocket(sessionData, modelName, allowFallbackModel, gen) {
      if (!isOpen || gen !== liveSessionGen) return;

      const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(sessionData.token)}`;
      let setupCompleted = false;
      let handledClose = false;
      modal._liveSetupReady = false;

      const ws = new WebSocket(wsUrl);
      liveWs = ws;

      const handleConnectFailure = () => {
        if (handledClose || !isOpen || gen !== liveSessionGen) return;
        handledClose = true;
        if (!sessionData.fromLiveToken && allowFallbackModel && sessionData.fallbackModel && sessionData.fallbackModel !== modelName) {
          connectLiveWebSocket(sessionData, sessionData.fallbackModel, false, gen);
        } else {
          startFallbackChatMode();
        }
      };

      ws.onopen = async () => {
        if (!isOpen || gen !== liveSessionGen) {
          try { ws.close(); } catch {}
          return;
        }
        const setupPayload = sessionData.fromLiveToken
          ? { setup: { model: `models/${modelName}` } }
          : {
              setup: {
                model: `models/${modelName}`,
                generationConfig: {
                  responseModalities: ['AUDIO'],
                  speechConfig: {
                    voiceConfig: {
                      prebuiltVoiceConfig: { voiceName: 'Sulafat' }
                    }
                  },
                  thinkingConfig: { thinkingBudget: 0 }
                },
                systemInstruction: {
                  parts: [{ text: sessionData.systemInstruction || '' }]
                },
                inputAudioTranscription: {},
                outputAudioTranscription: {}
              }
            };
        ws.send(JSON.stringify(setupPayload));
      };

      ws.onmessage = async (ev) => {
        if (!isOpen || gen !== liveSessionGen) return;
        let msg = null;
        try {
          const raw = ev.data instanceof Blob ? await ev.data.text() : ev.data;
          msg = JSON.parse(raw);
        } catch {
          return;
        }
        if (!msg) return;
        if (!msg.setupComplete) console.log('[spici-voice] WS msg:', Object.keys(msg), msg.serverContent ? Object.keys(msg.serverContent) : '');

        if (msg.setupComplete) {
          setupCompleted = true;
          modal._liveSetupReady = true;
          console.log('[spici-voice] Gemini Live setupComplete -> mic streaming active');
          if (!isGreetingPlaying) {
            setOrbState(isMuted ? 'muted' : 'listening');
          }
          return;
        }

        if (msg.toolCall && Array.isArray(msg.toolCall.functionCalls)) {
          setOrbState('thinking');
          scheduleMicroAckPulse(370);
          for (const fc of msg.toolCall.functionCalls) {
            if (fc.name === 'spici_langgraph_query') {
              const q = String(fc.args?.query || liveUserTurnBuffer || '').trim();
              const qLang = String(fc.args?.language || selectedLang || 'auto').trim();
              if (q) {
                liveUserTurnBuffer = '';
                if (liveUserPreviewEl) {
                  liveUserPreviewEl.remove();
                  liveUserPreviewEl = null;
                }
                appendTranscript('user', q);
                callTurns.push({ role: 'user', content: q });
              }
              let spokenReply = '';
              try {
                const r = await fetch('/api/voice/chat', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    message: q,
                    language: qLang,
                    preferredLanguage: selectedLang,
                    sessionId: voiceSessionId,
                    conversationId: voiceSessionId,
                    history: callTurns
                      .filter((m) => m && (m.content || m.text))
                      .map((m) => ({
                        role: m.role === 'user' ? 'user' : 'assistant',
                        content: String(m.content || m.text || '').trim()
                      }))
                      .slice(-16)
                  })
                });
                const d = await r.json().catch(() => ({}));
                spokenReply = String(d?.spokenSummary || d?.reply || '').trim();
                if (spokenReply) {
                  callTurns.push({ role: 'assistant', content: spokenReply });
                }
              } catch {}
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({
                  toolResponse: {
                    functionResponses: [{
                      id: fc.id,
                      name: fc.name,
                      response: { reply: spokenReply || 'Could not process right now.' }
                    }]
                  }
                }));
              }
            }
          }
        }

        const sc = msg.serverContent;
        if (!sc) return;

        if (sc.interrupted) {
          clearLivePlaybackQueue();
          flushLiveTranscriptTurns();
          if (isOpen) setOrbState(isMuted ? 'muted' : 'listening');
          return;
        }

        if (sc.inputTranscription && typeof sc.inputTranscription.text === 'string') {
          liveUserTurnBuffer += sc.inputTranscription.text;
          updateLivePreviewLine('user', liveUserTurnBuffer);
        }

        if (sc.outputTranscription && typeof sc.outputTranscription.text === 'string') {
          if (liveUserTurnBuffer.trim()) {
            const uTxt = liveUserTurnBuffer.trim();
            liveUserTurnBuffer = '';
            if (liveUserPreviewEl) {
              liveUserPreviewEl.remove();
              liveUserPreviewEl = null;
            }
            appendTranscript('user', uTxt);
          }
          liveAiTurnBuffer += sc.outputTranscription.text;
          updateLivePreviewLine('assistant', liveAiTurnBuffer);
        }

        const parts = sc.modelTurn && Array.isArray(sc.modelTurn.parts) ? sc.modelTurn.parts : [];
        for (let i = 0; i < parts.length; i++) {
          const part = parts[i];
          if (!part || part.thought === true || part.type === 'thinking' || part.type === 'reasoning') {
            continue;
          }
          if (part.inlineData && part.inlineData.data && String(part.inlineData.mimeType || '').startsWith('audio/pcm')) {
            playLivePcm24k(part.inlineData.data);
          }
        }

        if (sc.turnComplete) {
          flushLiveTranscriptTurns();
        }
      };

      ws.onerror = (err) => {
        console.warn('[spici-voice] Live WS error:', err?.message || err?.type || err);
        if (!setupCompleted) {
          handleConnectFailure();
        }
      };

      ws.onclose = (ev) => {
        modal._liveSetupReady = false;
        console.warn('[spici-voice] Live WS closed:', ev?.code, ev?.reason || '(no reason)', 'setupCompleted=', setupCompleted);
        if (!setupCompleted) {
          handleConnectFailure();
        } else if (isOpen && gen === liveSessionGen) {
          flushLiveTranscriptTurns();
          // Automatic WebSocket reconnect + token refresh
          setTimeout(() => {
            if (isOpen && gen === liveSessionGen && voiceEngineMode === 'live') {
              startVoiceSession();
            }
          }, 700);
        }
      };
    }

    async function startLiveMode(sessionData, prewarmed = null) {
      const preservedCtx = prewarmed?.ctx || null;
      const preservedStream = prewarmed?.stream || null;
      const preservedWorklet = Boolean(prewarmed?.workletReady);
      stopLiveMode({ preserveGreeting: true });
      voiceEngineMode = 'live';
      liveSessionGen += 1;
      const gen = liveSessionGen;

      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          startFallbackChatMode();
          return;
        }

        liveAudioCtx = preservedCtx || ensureSharedAudioCtx();
        const [_, micStream, workletReady] = await Promise.all([
          liveAudioCtx && liveAudioCtx.state === 'suspended' ? liveAudioCtx.resume().catch(() => {}) : Promise.resolve(),
          preservedStream
            ? Promise.resolve(preservedStream)
            : navigator.mediaDevices.getUserMedia({
                audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
              }),
          preservedWorklet ? Promise.resolve(true) : ensureWorkletLoaded(liveAudioCtx)
        ]);
        liveMicStream = micStream;
        if (!isOpen || gen !== liveSessionGen) {
          stopLiveMode();
          return;
        }

        liveMicSource = liveAudioCtx.createMediaStreamSource(liveMicStream);

        let pcmQueue = [];
        let pcmSampleCount = 0;
        let liveBargeInFrames = 0;
        let pcmChunksSent = 0;
        let maxRmsSeen = 0;
        const CHUNK_SAMPLES_16K = 1600; // ~100ms at 16kHz

        const handleMicFloat32 = (inputData) => {
          if (!isOpen || gen !== liveSessionGen || isMuted) return;
          if (!liveWs || liveWs.readyState !== WebSocket.OPEN || !modal._liveSetupReady) return;
          if (isGreetingPlaying) {
            pcmQueue = [];
            pcmSampleCount = 0;
            return;
          }
          if (modal._liveToolPending) {
            pcmQueue = [];
            pcmSampleCount = 0;
            return;
          }

          let sumSq = 0;
          for (let i = 0; i < inputData.length; i++) {
            sumSq += inputData[i] * inputData[i];
          }
          const rms = Math.sqrt(sumSq / inputData.length);

          // Real-time barge-in while suppressing low-level speaker echo
          if (liveActiveSources.length > 0 || Date.now() < livePlaybackCooldownUntil) {
            if (liveActiveSources.length > 0 && rms > 0.068) {
              liveBargeInFrames += 1;
              if (liveBargeInFrames >= 5) {
                liveBargeInFrames = 0;
                cancelMicroAckPulse();
                clearLivePlaybackQueue();
                flushLiveTranscriptTurns();
                if (isOpen) setOrbState(isMuted ? 'muted' : 'listening');
              } else {
                pcmQueue = [];
                pcmSampleCount = 0;
                return;
              }
            } else {
              liveBargeInFrames = 0;
              pcmQueue = [];
              pcmSampleCount = 0;
              return;
            }
          } else {
            liveBargeInFrames = 0;
          }

          if (!isSpeaking) updateOrbVolumeGlow(rms);

          const int16 = downsampleFloat32ToInt16(inputData, liveAudioCtx.sampleRate, 16000);
          pcmQueue.push(int16);
          pcmSampleCount += int16.length;

          if (pcmSampleCount >= CHUNK_SAMPLES_16K) {
            const merged = new Int16Array(pcmSampleCount);
            let offset = 0;
            for (let i = 0; i < pcmQueue.length; i++) {
              merged.set(pcmQueue[i], offset);
              offset += pcmQueue[i].length;
            }
            pcmQueue = [];
            pcmSampleCount = 0;
            if (rms > maxRmsSeen) maxRmsSeen = rms;
            pcmChunksSent += 1;
            if (pcmChunksSent === 1 || pcmChunksSent % 25 === 0) {
              maxRmsSeen = 0;
            }
            try {
              liveWs.send(JSON.stringify({
                realtimeInput: {
                  audio: {
                    mimeType: 'audio/pcm;rate=16000',
                    data: base64FromInt16(merged)
                  }
                }
              }));
            } catch {}
          }
        };

        let attachedWorklet = false;
        if (workletReady && typeof AudioWorkletNode !== 'undefined') {
          try {
            const workletNode = new AudioWorkletNode(liveAudioCtx, 'spici-mic-processor');
            workletNode.port.onmessage = (ev) => {
              if (ev && ev.data) handleMicFloat32(ev.data);
            };
            liveMicSource.connect(workletNode);
            liveMicProcessor = workletNode;
            attachedWorklet = true;
          } catch {}
        }

        if (!attachedWorklet) {
          liveMicProcessor = liveAudioCtx.createScriptProcessor(4096, 1, 1);
          liveMicProcessor.onaudioprocess = (e) => {
            handleMicFloat32(e.inputBuffer.getChannelData(0));
          };
          liveMicSource.connect(liveMicProcessor);
          liveMicProcessor.connect(liveAudioCtx.destination);
        }

        const primaryModel = sessionData.model || 'gemini-4-live';
        connectLiveWebSocket(sessionData, primaryModel, true, gen);
      } catch (err) {
        console.warn('[spici-voice] live mode init failed, falling back:', err?.message || err);
        startFallbackChatMode();
      }
    }

    async function fetchFastLiveSessionData() {
      const fetchWithTimeout = (url, body, ms = 3200) => {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), ms);
        return fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: ctrl.signal
        }).finally(() => clearTimeout(tid));
      };
      const hasExistingMessages = Boolean(
        window.SpiciVoiceSessionBridge &&
        typeof window.SpiciVoiceSessionBridge.hasExistingMessages === 'function' &&
        window.SpiciVoiceSessionBridge.hasExistingMessages()
      );
      try {
        const liveRes = await fetchWithTimeout('/api/ai/live-token', { language: selectedLang, hasExistingMessages }, 3200);
        const liveData = await liveRes.json().catch(() => null);
        if (liveRes.ok && liveData && liveData.token) {
          const cleanModel = String(liveData.model || 'gemini-4-live').replace(/^models\//, '');
          return {
            mode: 'live',
            token: liveData.token,
            model: cleanModel,
            fallbackModel: cleanModel === 'gemini-3.8-live' ? '' : 'gemini-3.8-live',
            systemInstruction: '',
            fromLiveToken: true
          };
        }
      } catch {}
      try {
        const res = await fetchWithTimeout('/api/voice/session', {
          language: selectedLang,
          preferredLanguage: selectedLang,
          hasExistingMessages
        }, 2800);
        const data = await res.json().catch(() => null);
        if (res.ok && data && data.mode === 'live' && data.token) {
          return data;
        }
      } catch {}
      return null;
    }

    async function startVoiceSession() {
      const ctx = ensureSharedAudioCtx();
      const prewarmPromise = (async () => {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          return { ctx, stream: null, workletReady: false };
        }
        const [stream, workletReady] = await Promise.all([
          navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
          }).catch(() => null),
          ensureWorkletLoaded(ctx)
        ]);
        return { ctx, stream, workletReady };
      })();

      const [sessionData, prewarmed] = await Promise.all([
        fetchFastLiveSessionData(),
        prewarmPromise
      ]);

      if (!isOpen) {
        if (prewarmed?.stream) {
          try { prewarmed.stream.getTracks().forEach((tr) => tr.stop()); } catch {}
        }
        return;
      }

      if (sessionData && sessionData.token) {
        await startLiveMode(sessionData, prewarmed);
        return;
      }

      if (prewarmed?.stream) {
        try { prewarmed.stream.getTracks().forEach((tr) => tr.stop()); } catch {}
      }
      startFallbackChatMode();
    }

    function openModal() {
      const ctx = ensureSharedAudioCtx();
      try {
        if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
      } catch {}
      isOpen = true;
      isMuted = false;
      isProcessing = false;
      isSpeaking = false;
      callTurns = [];
      callStartTime = Date.now();
      voiceSessionId = `vs-${Date.now()}`;
      transcriptBox.innerHTML = '';
      muteBtn.classList.remove('muted');
      modal.classList.add('open');

      try {
        if (window.SpiciVoiceSessionBridge && typeof window.SpiciVoiceSessionBridge.getHistory === 'function') {
          const prior = window.SpiciVoiceSessionBridge.getHistory();
          if (Array.isArray(prior) && prior.length) {
            history = prior.slice(-16);
          }
        }
      } catch {}

      const hasExistingMessages = Boolean(
        window.SpiciVoiceSessionBridge &&
        typeof window.SpiciVoiceSessionBridge.hasExistingMessages === 'function' &&
        window.SpiciVoiceSessionBridge.hasExistingMessages()
      );

      if (!hasExistingMessages) {
        const greetingInfo = getUserGreetingInfo();
        const greetingTurnId = `greeting-${Date.now()}`;
        appendTranscript('assistant', greetingInfo.displayText, greetingTurnId, { skipPersist: true });
        try {
          if (window.SpiciVoiceSessionBridge && typeof window.SpiciVoiceSessionBridge.onVoiceSessionStart === 'function') {
            const bridgeSessionId = window.SpiciVoiceSessionBridge.onVoiceSessionStart({
              greetingText: greetingInfo.displayText,
              greetingTurnId
            });
            if (bridgeSessionId) voiceSessionId = bridgeSessionId;
          }
        } catch {}

        startInstantGreetingPlayback(ctx, greetingInfo, liveSessionGen);
      } else {
        setOrbState('listening');
        try {
          if (window.SpiciVoiceSessionBridge && typeof window.SpiciVoiceSessionBridge.onVoiceSessionStart === 'function') {
            const bridgeSessionId = window.SpiciVoiceSessionBridge.onVoiceSessionStart({});
            if (bridgeSessionId) voiceSessionId = bridgeSessionId;
          }
        } catch {}
      }
      startGuestTrialTimer();
      startVoiceSession();
    }

    function closeModal() {
      if (!isOpen && !modal.classList.contains('open')) return;
      isOpen = false;
      isProcessing = false;
      clearGuestTrialTimer();
      if (activeRequestController) {
        activeRequestController.abort();
        activeRequestController = null;
      }
      modal._speakGen = (modal._speakGen || 0) + 1;
      stopGreetingPlayback();
      stopBargeInMonitor();
      stopActiveFallbackAudio();
      stopLiveMode();
      stopRecognition();
      stopSpeech();
      modal.classList.remove('open');
      try {
        if (window.SpiciVoiceSessionBridge && typeof window.SpiciVoiceSessionBridge.flush === 'function') {
          window.SpiciVoiceSessionBridge.flush({ keepalive: false });
        }
      } catch {}
      if (callTurns.length > 0 && (!window.SpiciVoiceSessionBridge || typeof window.SpiciVoiceSessionBridge.onVoiceSessionStart !== 'function')) {
        appendEndOfCallCard(callTurns, Date.now() - callStartTime);
      }
    }

    fab.addEventListener('click', openModal);
    endBtn.addEventListener('click', closeModal);

    orbWrap.addEventListener('click', () => {
      if (isGreetingPlaying) {
        stopGreetingPlayback();
        isSpeaking = false;
        updateOrbVolumeGlow(0);
        setOrbState(isMuted ? 'muted' : 'listening');
        if (voiceEngineMode === 'fallback' && !isMuted && !isProcessing) startListening();
        return;
      }
      if (voiceEngineMode === 'live') {
        if (isSpeaking) {
          clearLivePlaybackQueue();
          flushLiveTranscriptTurns();
          setOrbState(isMuted ? 'muted' : 'listening');
        }
        return;
      }
      if (isSpeaking) {
        modal._speakGen = (modal._speakGen || 0) + 1;
        stopBargeInMonitor();
        stopActiveFallbackAudio();
        stopSpeech();
        if (!isMuted) startListening();
      }
    });

    muteBtn.addEventListener('click', () => {
      isMuted = !isMuted;
      muteBtn.classList.toggle('muted', isMuted);
      if (isMuted && isGreetingPlaying) {
        stopGreetingPlayback();
        isSpeaking = false;
        updateOrbVolumeGlow(0);
      }
      if (voiceEngineMode === 'live') {
        updateOrbVolumeGlow(0);
        setOrbState(isMuted ? 'muted' : (isSpeaking ? 'speaking' : 'listening'));
        return;
      }
      if (isMuted) {
        modal._speakGen = (modal._speakGen || 0) + 1;
        stopBargeInMonitor();
        stopActiveFallbackAudio();
        stopSpeech();
        stopRecognition();
        setOrbState('muted');
      } else {
        if (!isGreetingPlaying) startListening();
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

    globeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      langPopover.classList.toggle('open');
    });

    moreLangs.value = selectedLang;
    moreLangs.addEventListener('change', () => {
      selectedLang = moreLangs.value || 'auto';
      savePreferredLang(selectedLang);
      if (selectedLang !== 'auto') {
        recognitionLang = selectedLang;
      }
      langPopover.classList.remove('open');
      if (isOpen && !isMuted && !isProcessing && !isSpeaking && voiceEngineMode !== 'live') {
        stopRecognition();
        startListening();
      }
    });

    function injectVoiceSettingsRow() {
      const settingsContainer =
        document.querySelector('#profile-settings-modal .space-y-4, #profile-settings-modal-body .space-y-4, #profile-settings-modal-body, #bot-settings-modal .space-y-4, [data-settings-panel]');
      if (!settingsContainer || document.getElementById('spici-voice-settings-row')) return;

      const row = document.createElement('div');
      row.id = 'spici-voice-settings-row';
      row.className = 'flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5';
      row.innerHTML = `
        <div>
          <div class="text-xs font-semibold text-slate-900">Preferred Voice Language (Voice Mode only)</div>
          <div class="text-[11px] text-slate-500">Applies only to @spici Voice calls</div>
        </div>
        <select id="spici-settings-voice-lang" class="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800">
          <option value="auto">Auto-detect</option>
          <option value="te-IN">తెలుగు (Telugu)</option>
          <option value="hi-IN">हिन्दी (Hindi)</option>
          <option value="en-IN">English</option>
          ${MORE_INDIAN_LANGUAGES.map((l) => `<option value="${l.code}">${l.label}</option>`).join('')}
        </select>
      `;
      const sel = row.querySelector('#spici-settings-voice-lang');
      sel.value = getSavedPreferredLang();
      sel.addEventListener('change', () => {
        selectedLang = sel.value || 'auto';
        moreLangs.value = selectedLang;
        savePreferredLang(selectedLang);
        if (selectedLang !== 'auto') {
          recognitionLang = selectedLang;
        }
      });
      settingsContainer.appendChild(row);
    }

    const settingsObserver = new MutationObserver(() => injectVoiceSettingsRow());
    settingsObserver.observe(document.body, { childList: true, subtree: true });
    injectVoiceSettingsRow();

    window.SpiciVoicePreloadGreeting = (force = false) => preloadGreetingAudio(force);
    window.SpiciVoiceModal = {
      close: closeModal,
      isOpen: () => isOpen,
      preloadGreeting: (force = false) => preloadGreetingAudio(force),
      getGreetingInfo: () => getUserGreetingInfo()
    };

    const handleUnloadFlush = () => {
      if (!isOpen && !callTurns.length) return;
      try { flushLiveTranscriptTurns(); } catch {}
      try {
        if (window.SpiciVoiceSessionBridge && typeof window.SpiciVoiceSessionBridge.flush === 'function') {
          window.SpiciVoiceSessionBridge.flush({ keepalive: true });
        }
      } catch {}
    };
    window.addEventListener('pagehide', handleUnloadFlush);
    window.addEventListener('beforeunload', handleUnloadFlush);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && isOpen) {
        handleUnloadFlush();
      }
    });

    preloadGreetingAudio();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
