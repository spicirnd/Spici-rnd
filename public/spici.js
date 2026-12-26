(function () {
  const STORAGE_KEY = 'spici_platform_world_v5';
  const DEVICE_AUTH_KEY = 'spici_device_auth';
  const SPICI_USER_CACHE_KEY = 'spici_user_v2';
  const SPICI_TODAY_FEED_KEY = 'spici_today_feed_v2';
  let feedLoadingSkeleton = false;
  const PAGE_KIND = (document.body && document.body.dataset && document.body.dataset.page) || 'home';
  const PAGE_URLS = { home: '/', signin: '/' };
  const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };

  function getTodayISTDateKey() {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    } catch {
      return new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
    }
  }

  function saveSpiciUserCache(user) {
    if (!user || !user.id) return;
    try { localStorage.setItem(SPICI_USER_CACHE_KEY, JSON.stringify(user)); } catch { }
  }

  function loadSpiciUserCache() {
    try {
      const raw = localStorage.getItem(SPICI_USER_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.id ? parsed : null;
    } catch {
      return null;
    }
  }

  function clearSpiciUserCache() {
    try { localStorage.removeItem(SPICI_USER_CACHE_KEY); } catch { }
  }

  function saveTodayFeedCache(posts) {
    try {
      localStorage.setItem(SPICI_TODAY_FEED_KEY, JSON.stringify({
        dateKey: getTodayISTDateKey(),
        posts: Array.isArray(posts) ? posts : []
      }));
    } catch { }
  }

  function loadTodayFeedCache() {
    try {
      const raw = localStorage.getItem(SPICI_TODAY_FEED_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.dateKey === getTodayISTDateKey() && Array.isArray(parsed.posts)) {
        return parsed.posts;
      }
    } catch { }
    return null;
  }

  function clearTodayFeedCache() {
    try { localStorage.removeItem(SPICI_TODAY_FEED_KEY); } catch { }
  }

  function loadDeviceAuth() {
    try {
      const raw = localStorage.getItem(DEVICE_AUTH_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.userId ? parsed : null;
    } catch {
      return null;
    }
  }

  function saveDeviceAuth(user, deviceToken = '') {
    if (!user || !user.id) return;
    saveSpiciUserCache(user);
    try {
      const prev = loadDeviceAuth();
      const tokenToSave = String(deviceToken || (prev && prev.userId === user.id ? prev.deviceToken : '') || '');
      localStorage.setItem(DEVICE_AUTH_KEY, JSON.stringify({
        userId: user.id,
        deviceToken: tokenToSave,
        savedAt: Date.now()
      }));
    } catch { }
  }

  function clearDeviceAuth() {
    clearSpiciUserCache();
    try { localStorage.removeItem(DEVICE_AUTH_KEY); } catch { }
  }

  function getDateKeyOffset(daysOffset) {
    const d = new Date();
    d.setDate(d.getDate() + (daysOffset || 0));
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatDateKey(dateKey) {
    if (dateKey === getDateKeyOffset(0)) return 'Today';
    if (dateKey === getDateKeyOffset(-1)) return 'Yesterday';
    return dateKey || 'Earlier';
  }

  function parseItemTimestamp(item) {
    if (!item) return 0;
    if (item.createdTs && Number(item.createdTs) > 0) return Number(item.createdTs);
    const m = String(item.id || '').match(/(\d{12,})$/);
    if (m) return Number(m[1]);
    if (item.dateKey && /^\d{4}-\d{2}-\d{2}$/.test(item.dateKey)) {
      const t = Date.parse(item.dateKey + 'T09:00:00');
      if (!Number.isNaN(t)) return t;
    }
    return 0;
  }

  function formatRelativeTime(itemOrTs, fallbackLabel = '') {
    const ts = typeof itemOrTs === 'number' ? itemOrTs : parseItemTimestamp(itemOrTs);
    if (!ts || ts <= 0) return fallbackLabel || 'Just now';
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return 'Just now';
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins}m`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}hr`;
    const days = Math.floor(hrs / 24);
    if (days < 7) return `${days}d`;
    const weeks = Math.floor(days / 7);
    if (weeks < 5) return `${weeks}w`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months}mo`;
    return `${Math.floor(days / 365)}y`;
  }

  const FOUNDER_MESSAGES = {
    en: '"Spici is my contribution to the world — not from a throne of perfection, but from the honest path of learning both spirituality and science every day."',
    te: '"స్పిసి (Spici) ప్రపంచానికి నా చిరు కానుక — పరిపూర్ణత అనే సింహాసనం నుండి కాదు, ప్రతిరోజూ ఆధ్యాత్మికత మరియు విజ్ఞాన శాస్త్రాన్ని నిజాయితీగా నేర్చుకునే మార్గం నుండి."',
    hi: '"स्पिसी (Spici) दुनिया के लिए मेरा योगदान है — पूर्णता के सिंहासन से नहीं, बल्कि हर दिन अध्यात्म और विज्ञान दोनों को ईमानदारी से सीखने के मार्ग से।"'
  };

  // Simple deterministic hash fallback + Web Crypto SHA-256
  function simpleHashSync(str) {
    let h = 2166136261;
    const s = 'spici_salt_2026::' + String(str || '');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return 'h_' + (h >>> 0).toString(16);
  }

  async function hashPassword(pw) {
    try {
      if (window.crypto && window.crypto.subtle) {
        const buf = new TextEncoder().encode('spici_salt_2026::' + pw);
        const digest = await window.crypto.subtle.digest('SHA-256', buf);
        return 'sha256_' + Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
      }
    } catch (e) { }
    return simpleHashSync(pw);
  }

  const DEMO_PW_HASH = simpleHashSync('spici');

  // Connect free Supabase Auth + Postgres for live Email OTP & global account persistence on GitHub Pages
  const SPICI_CLOUD_CONFIG = {
    supabaseUrl: '',
    supabaseAnonKey: ''
  };

  function getCloudConfig() {
    const saved = (typeof state !== 'undefined' && state && state.cloudConfig) || {};
    const url = String(saved.supabaseUrl || SPICI_CLOUD_CONFIG.supabaseUrl || '').trim().replace(/\/+$/, '');
    const key = String(saved.supabaseAnonKey || SPICI_CLOUD_CONFIG.supabaseAnonKey || '').trim();
    return url && key ? { url, key } : null;
  }

  async function spiciCloudRequest(path, { method = 'GET', body = null, token = '' } = {}) {
    const cfg = getCloudConfig();
    if (!cfg) return null;
    const headers = { apikey: cfg.key, 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${cfg.url}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.msg || data.error_description || data.message || `Cloud request failed (${res.status})`);
    return data;
  }

  async function uploadCloudMedia(file, folder = 'posts') {
    const cfg = getCloudConfig();
    if (!cfg || !file) return '';
    const safeName = `${folder}/${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const token = state.cloudAccessToken || cfg.key;
    const res = await fetch(`${cfg.url}/storage/v1/object/spici-media/${safeName}`, {
      method: 'POST',
      headers: { apikey: cfg.key, Authorization: `Bearer ${token}`, 'Content-Type': file.type || 'application/octet-stream', 'x-upsert': 'true' },
      body: file
    });
    if (!res.ok) throw new Error('Media upload failed');
    return `${cfg.url}/storage/v1/object/public/spici-media/${safeName}`;
  }

  async function syncCloudFeedAndReels() {
    const cfg = getCloudConfig();
    if (!cfg) return;
    try {
      const [profiles, posts, reels] = await Promise.all([
        spiciCloudRequest('/rest/v1/profiles?select=*&limit=100').catch(() => null),
        spiciCloudRequest('/rest/v1/posts?select=*&order=created_at.desc&limit=50').catch(() => null),
        spiciCloudRequest('/rest/v1/reels?select=*&order=created_at.desc&limit=30').catch(() => null)
      ]);
      if (Array.isArray(profiles) && profiles.length) {
        profiles.forEach((p) => {
          if (!state.users.some((u) => u.id === p.id || u.username === p.username)) {
            state.users.push({ id: p.id, name: p.name || p.username, username: p.username, email: p.email || '', passwordHash: '', verified: true, role: 'member', streak: p.streak || 1, focus: p.focus || 'Spirituality & Science', bio: p.bio || '', avatarColor: 'from-amber-400 to-cyan-400', following: [], followers: [] });
          }
        });
      }
      if (Array.isArray(posts) && posts.length) {
        posts.forEach((cp) => {
          if (!state.posts.some((lp) => lp.id === cp.id)) {
            state.posts.unshift({ id: cp.id, authorId: cp.author_id, category: cp.category || 'Spirituality', mood: cp.mood || 'Peaceful', text: cp.text, image: cp.image_url || '', sourceUrl: cp.source_url || '', plainSummary: '', edited: false, dateKey: cp.date_key || getDateKeyOffset(0), createdAt: cp.created_label || 'Today', reactions: { resonates: [], insightful: [], curious: [] }, savedBy: [], comments: [] });
          }
        });
      }
      if (Array.isArray(reels) && reels.length) {
        reels.forEach((cr) => {
          if (!state.reels.some((lr) => lr.id === cr.id)) {
            state.reels.unshift({ id: cr.id, authorId: cr.author_id, realm: cr.realm || 'Spirituality', mode: cr.mode || 'video', title: cr.title, caption: cr.caption || '', credit: cr.credit || '', image: cr.image_url || '', videoUrl: cr.video_url || '', likes: [], savedBy: [], comments: [] });
          }
        });
      }
      saveState();
      renderAll();
    } catch (e) { }
  }

  const INITIAL_STATE = {
    theme: 'light',
    themeV2: 'light',
    lang: 'en',
    mode: 'app',
    webPage: 'signin',
    appViewState: 'workspace',
    activeRealm: 'Spirituality',
    appTab: 'feed',
    currentUserId: null,
    featuredPostId: 'post-1',
    blogFilter: 'All',
    blogSearch: '',
    answeredQuerySearch: '',
    feedFilter: 'all',
    exploreFilter: 'All',
    searchQuery: '',
    searchTab: 'explore',
    searchMood: 'All',
    dashboardTab: 'posts',
    viewingProfileId: null,
    currentReelIndex: 0,
    reelPaused: false,
    activeDmPartnerId: null,
    messagesSearchQuery: '',
    messagesMobileChatOpen: false,
    newsletterSubscribers: ['spicirnd@gmail.com'],
    mutedUsers: [],
    blockedUsers: [],
    reportedPosts: [],
    rateLog: { posts: [], comments: [] },
    users: [],
    blogs: [
      {
        id: 'blog-1',
        slug: 'why-spici-began-27-11-2026',
        title: 'Why Spici Began on 27/11/2026',
        category: 'Personal Journal',
        author: 'Vanam Shiva Kumar',
        date: '27 Nov 2026',
        readTime: '2 min',
        image: '',
        likes: 42,
        likedByMe: false,
        summary: 'Spici started in India to document an honest junior learner journey bridging inner stillness and modern science.',
        excerpt: 'A junior learner’s mission to unite inner awareness and modern science — learning in public from Day 1.',
        content: [
          'Spici began in India on 27/11/2026 with one clear aim: share honest life experiences and emerging scientific trends without pretending to have every answer.',
          'Our S · P/C · I emblem represents Spirituality & Science, Physics & Consciousness, and India’s timeless spirit of inquiry.'
        ],
        references: ['Spici Founding Charter (27 Nov 2026), Telangana, India']
      },
      {
        id: 'blog-4',
        slug: '30-day-morning-breathwork-focus-experiment',
        title: 'R&D Experiment #01: 30 Days of 10-Min Breathwork + Focus Tracking',
        category: 'R&D Experiments',
        author: 'Vanam Shiva Kumar',
        date: '29 Nov 2026',
        readTime: '3 min',
        image: '',
        likes: 37,
        likedByMe: false,
        summary: 'A structured 30-day self-trial pairing 10 minutes of slow morning nasal breathing with daily deep-focus session logs.',
        excerpt: 'Structured personal trial pairing 10 minutes of morning breath observation with daily uninterrupted study time.',
        content: [
          'Hypothesis: Starting the morning with 10 minutes of screen-free nasal breath observation lowers scattered attention during the first 90-minute study block.',
          'Protocol: Log baseline focus duration (Days 1–5), practice 4-second inhale / 6-second exhale each morning (Days 6–30), and record subjective mental noise (1–10) alongside uninterrupted work minutes.',
          'Early observation (Day 3): Noticeably fewer urge-to-check-phone loops during the first hour. Full 30-day dataset will be published openly here.'
        ],
        references: [
          'Balban et al. (2023), Brief structured respiration practices enhance mood and reduce physiological arousal, Cell Reports Medicine',
          'Classical Pranayama observation traditions (India)'
        ]
      },
      {
        id: 'blog-3',
        slug: '2026-science-trends-human-potential',
        title: '2026 Science Trends: AI, Neuro-Cognition & Inner Clarity',
        category: 'Science Digest',
        author: 'Ananya Rao (Spici Fellow)',
        date: '28 Nov 2026',
        readTime: '3 min',
        image: '',
        likes: 28,
        likedByMe: false,
        summary: 'As AI accelerates outer tools, training human attention and emotional steadiness becomes even more essential.',
        excerpt: 'AI and neuroscience are accelerating — inner clarity and critical thinking must grow alongside them.',
        content: [
          'Modern AI and open neuroscience tools let any curious student in India explore frontiers once reserved for huge labs.',
          'Pairing empirical scientific literacy with daily contemplative steadiness is how we move measurably beyond habitual cognitive limitations.'
        ],
        references: [
          'Tang, Hölzel & Posner (2015), The neuroscience of mindfulness meditation, Nature Reviews Neuroscience',
          'Open AI & Cognitive Science Research Preprints (2026)'
        ]
      }
    ],
    posts: [],
    drafts: [],
    reels: [],
    queries: [
      {
        id: 'q-1',
        name: 'Rohan Deshmukh',
        email: 'rohan@example.in',
        topic: 'Spici Junior Fellows',
        message: 'Would love to contribute student R&D notes on neuroscience and meditation.',
        createdAt: '27/11/2026',
        answer: ''
      }
    ],
    answeredQueries: [
      {
        id: 'aq-1',
        topic: 'Spirituality & Science',
        question: 'How does Spici keep spiritual discussions respectful of scientific evidence?',
        answer: 'Every Blog and Science post separates lived personal reflections from cited scientific claims — Science posts can attach clickable paper links, and all members agree to our Spici Code of Inquiry.',
        answeredAt: '28/11/2026'
      },
      {
        id: 'aq-2',
        topic: 'Spici Junior Fellows',
        question: 'Can college students in India contribute R&D notes even as beginners?',
        answer: 'Yes! Spici is built on "Learning in Public". Engineering, physics, biology, and philosophy students can apply through Queries to co-write cited digests and 30-day focus experiments.',
        answeredAt: '29/11/2026'
      }
    ],
    notifications: [],
    openCommentPostIds: [],
    dms: {},
    aiConfig: {
      botName: 'Spici AI',
      styleRule: 'Keep answers exact, simple, and very short (1-3 direct sentences answering only the question, with no unnecessary elaboration or filler). Always reply in the user\'s exact language.',
      voiceLang: 'en-IN',
      voiceGender: 'female',
      replyStyle: 'exact',
      modelMode: 'auto',
      autoSpeak: false,
      geminiKey: ''
    },
    botPanelOpen: false,
    botRightTab: 'bots',
    botSidebarCollapsed: true,
    botHistoryOpen: false,
    botHistorySearchOpen: false,
    botChatsExpanded: false,
    botAppMenuOpen: false,
    botProfileMenuOpen: false,
    botSettingsOpen: false,
    botSettingsTab: 'account',
    botSettingsSearch: '',
    botHelpOpen: false,
    botHelpTab: 'faq',
    botUpgradeOpen: false,
    botTempMode: false,
    botHistorySearch: '',
    activeBotSessionId: null,
    activeBotProjectId: null,
    botProjects: [],
    botSessions: [],
    agentMemory: [],
    sharedLinks: [],
    activeBotId: 'coordinator',
    botTeamMode: false,
    botApprovalMode: true,
    botRoster: [],
    botSkills: [],
    botRoutines: [],
    botRoutineRuns: [],
    botWorkspaceFiles: [],
    botWorkspacePreview: null,
    botWorkspaceNewOpen: false,
    botRosterAddingOpen: false,
    botConnectors: [],
    botConnectorCatalog: [],
    botConnectorEditingId: '',
    botApprovals: [],
    agentLogs: [],
    personalIntel: null,
    billingPlans: [],
    billingAddOnPacks: [],
    billingCycle: 'monthly',
    billingMerchant: null,
    billingRefundPolicy: null,
    billingMe: null,
    billingCheckoutOrder: null,
    entitlements: null,
    spiciSettings: {
      account: { dob: '', appLanguage: 'en-IN', plan: 'Free' },
      appearance: { theme: 'light', accentColor: 'blue', reduceMotion: false, showSuggestions: true, starterPrompts: true, followUps: true, wrapCodeBlocks: true },
      profilePrefs: {
        twoFactor: false,
        parentalControl: false,
        audienceTagging: 'everyone',
        postVisibility: 'public',
        sensitiveFilter: true,
        dataSharing: true,
        discoverByEmail: true,
        discoverByPhone: true,
        notifLikes: true,
        notifComments: true,
        notifFollows: true,
        notifQualityFilter: true,
        chatNotifications: true,
        chatMessageRequests: 'everyone',
        chatCalls: true,
        chatPasscode: '',
        chatDataSaver: false,
        chatHomeWidget: false,
        showLocalContent: true,
        useSystemLanguage: false,
        appLanguage: 'English',
        contentLanguages: ['English', 'Hindi', 'Telugu'],
        dataSaver: false,
        highQualityImages: 'wifi',
        highQualityVideo: 'wifi',
        videoAutoPlay: 'wifi'
      },
      behavior: { voiceSpeed: 1.03, personality: 'Warm & Wise', dictationRefinement: true, autoScroll: true },
      notifications: { browser: true, email: true, productUpdates: true, futureTipsOffers: true },
      customize: { preset: 'default', customPrompt: '' },
      connectApps: { search: '', category: 'All', connected: [] },
      skills: {
        addingOpen: false,
        list: [
          { id: 'sk-docx', name: 'Word Documents (.docx)', category: 'Documents', instructions: 'Create, read, and edit Word documents cleanly', builtIn: true, enabled: true },
          { id: 'sk-pdf', name: 'PDF Reader & Synthesis (.pdf)', category: 'Documents', instructions: 'Create, read, and summarize PDF documents', builtIn: true, enabled: true },
          { id: 'sk-pptx', name: 'Presentations (.pptx)', category: 'Documents', instructions: 'Create, read, and edit PowerPoint slide outlines', builtIn: true, enabled: true },
          { id: 'sk-xlsx', name: 'Excel Sheets (.xlsx / .csv)', category: 'Documents', instructions: 'Create, read, and edit spreadsheets & tables', builtIn: true, enabled: true }
        ]
      },
      automations: {
        search: '',
        category: 'All',
        addingOpen: false,
        list: [
          { id: 'auto-1', title: 'Morning Science & Dharma Digest', category: 'News', schedule: 'Daily 7:30 AM', prompt: 'Summarize top Spirituality & Science updates from today', enabled: true },
          { id: 'auto-2', title: 'Deep Focus Breathwork Cue', category: 'Productivity', schedule: 'Weekdays 9:00 AM', prompt: 'Guide a 10-minute 4-6 nasal breathwork & focus plan', enabled: true },
          { id: 'auto-3', title: 'Finance & Markets Brief', category: 'Finance', schedule: 'Mon 8:00 AM', prompt: 'Summarize mindful finance & market principles', enabled: false },
          { id: 'auto-4', title: 'Neuroscience & R&D Watch', category: 'Research', schedule: 'Wed & Sat', prompt: 'Search latest neuroscience & meditation R&D notes', enabled: true },
          { id: 'auto-5', title: 'Writing & Style Polish', category: 'Style', schedule: 'On Draft', prompt: 'Refine draft reflections into crisp, clear prose', enabled: true }
        ]
      },
      dataControls: {
        improveModel: true,
        personalizeUsingSpici: true,
        personalizeWithHistory: true,
        allowLinkSharing: true,
        storageUsedMb: 4.2,
        storageLimitMb: 1024
      }
    },
    knowledgeVault: [
      {
        id: 'kv-1',
        title: 'God, Inner Stillness & Lived Truth',
        category: 'Spirituality',
        tags: 'god, spirituality, truth, awareness, consciousness, దేవుడు, ఆధ్యాత్మికత, भगवान, आध्यात्म, ईश्वर, सत्य',
        content: 'We cannot deny the Supreme Truth just because tools cannot measure it yet. Quiet inner stillness reveals clarity beyond ego and mental noise.',
        contentTe: 'పరికరాలు కొలవలేనంత మాత్రాన దేవుడు లేడని చెప్పలేము. నిశ్శబ్ద ధ్యానం ద్వారా లోపలి స్పష్టత, నిజమైన ఆధ్యాత్మిక సత్యం తెలుస్తాయి.',
        contentHi: 'केवल इसलिए कि विज्ञान हर चीज़ माप नहीं सकता, ईश्वर के सत्य से इनकार नहीं किया जा सकता। आंतरिक शांति मन के शोर से परे सत्य का अनुभव कराती है।',
        source: 'Spici Founder Notes • Vanam Shiva Kumar'
      },
      {
        id: 'kv-2',
        title: 'Morning Breathwork & Brain Focus (Experiment #01)',
        category: 'Science',
        tags: 'breathwork, meditation, focus, neuroscience, vagus, stress, ధ్యానం, శ్వాస, ध्यान, सांस, प्राणायाम',
        content: '10 minutes of slow nasal exhale breathing (4s inhale, 6s exhale) calms the nervous system and steadies working memory before deep work.',
        contentTe: 'రోజుకు 10 నిమిషాలు నెమ్మదిగా శ్వాస (4సె ఇన్‌హేల్, 6సె ఎక్స్‌హేల్) తీసుకుంటే నరాల వ్యవస్థ ప్రశాంతంగా మారి, స్ట్రెస్ తగ్గి ఏకాగ్రత పెరుగుతుంది.',
        contentHi: 'सुबह 10 मिनट धीमी सांस लेने (4 सेकंड अंदर, 6 सेकंड बाहर) से तंत्रिका तंत्र शांत होता है और एकाग्रता मजबूत होती है।',
        source: 'Balban et al. (2023), Cell Reports Medicine & Spici R&D Log #01'
      },
      {
        id: 'kv-3',
        title: 'Physics, Quantum Curiosity & AI Denoising',
        category: 'Science',
        tags: 'quantum, physics, ai, cosmos, optics, universe, science, సైన్స్, విజ్ఞానం, विज्ञान, क्वांटम, भौतिकी',
        content: 'Adaptive optics and AI denoising help Earth observatories recover crisp starlight—showing how scientific tools extend human perception.',
        contentTe: 'అడాప్టివ్ ఆప్టిక్స్ మరియు AI వల్ల టెలిస్కోపులు నక్షత్రాల కాంతిని స్పష్టంగా చూస్తాయి — ఇదే సైన్స్ మన అవగాహనను పెంచే విధానం.',
        contentHi: 'अडेप्टिव ऑप्टिक्स और AI की मदद से दूरबीनें दूर के तारों को स्पष्ट देख पाती हैं — विज्ञान मानव सीमाओं को आगे बढ़ाता है।',
        source: 'ESO Adaptive Optics & Spici Science Digest'
      },
      {
        id: 'kv-4',
        title: 'Spici Founding Charter (27/11/2026)',
        category: 'Spici Vision',
        tags: 'spici, founder, founded, started, created, shiva, india, limitation, learning, charter, 27/11/2026, స్పిసి, స్పైసీ, స్థాపన, स्पिसी',
        content: 'Spici (Spirituality + Science, Est. 27/11/2026 in India by Vanam Shiva Kumar) unites inner inquiry and verified science beyond human limitation.',
        contentTe: 'Spici (Spirituality + Science) ను 27/11/2026 న భారతదేశంలో వనం శివ కుమార్ స్థాపించారు. ఆధ్యాత్మికత, సైన్స్ కలిపి పరిమితులను అధిగమించడమే లక్ష్యం.',
        contentHi: 'Spici की स्थापना 27/11/2026 को भारत में वनम शिव कुमार ने की। इसका लक्ष्य आंतरिक शांति और प्रमाणित विज्ञान को जोड़ना है।',
        source: 'Spici Founding Charter • Telangana, India'
      },
      {
        id: 'kv-5',
        title: 'Core Principle: Duty & Unshakable Integrity',
        category: 'Morals & Dharma',
        tags: 'duty, dharma, integrity, promise, truth, honor, right, wrong, ethics, character, moral, morals, నీతి, ధర్మం, సత్యం, कर्तव्य, धर्म, सत्य',
        content: 'True strength is choosing what is right over what is comfortable, keeping your word even when it costs you, and protecting trust without compromise.',
        contentTe: 'సుఖం కంటే ధర్మానికి, సత్యానికి కట్టుబడి ఉండటమే నిజమైన బలం — కష్టమైనా ఇచ్చిన మాట నిలబెట్టుకోవడంలోనే నిజమైన విలువ ఉంటుంది.',
        contentHi: 'सच्ची शक्ति सुख के बजाय सही और सत्य को चुनने में है — कठिन समय में भी अपना वचन और ईमानदारी निभाना ही धर्म है।',
        source: 'Spici Core Moral Principle'
      },
      {
        id: 'kv-6',
        title: 'Core Principle: Selfless Action Without Anxiety',
        category: 'Morals & Dharma',
        tags: 'karma, action, work, effort, result, anxiety, fear, failure, success, purpose, కర్మ, పని, ఫలితం, భయం, कर्म, फल, सफलता, असफलता',
        content: 'Give 100% honest effort to your present duty and release attachment to outcomes. Mastery grows when work is done with clarity rather than fear or ego.',
        contentTe: 'మీ పూర్తి శక్తితో నిజాయితీగా పని చేయండి, ఫలితం గురించిన భయాన్ని వదిలేయండి. అహంకారం, ఆందోళన లేని పనే ఉత్తమ ఫలితాన్ని ఇస్తుంది.',
        contentHi: 'अपने कर्म को पूरी ईमानदारी से करें और परिणाम की चिंता छोड़ दें। बिना भय और अहंकार के किया गया प्रयास ही श्रेष्ठ होता है।',
        source: 'Spici Core Moral Principle'
      },
      {
        id: 'kv-7',
        title: 'Core Principle: Calm Steadiness & Self-Mastery',
        category: 'Morals & Dharma',
        tags: 'anger, ego, greed, calm, balance, equanimity, peace, mind, control, కోపం, అహంకారం, శాంతి, మనస్సు, क्रोध, अहंकार, शांति, मन',
        content: 'Anger, greed, and pride cloud judgment. A steady mind treats praise and blame equally, responding with patience instead of impulse.',
        contentTe: 'కోపం, లోభం, అహంకారం ఆలోచనను చెడగొడతాయి. విజయం మరియు ఓటమిని సమానంగా చూసే ప్రశాంత మనస్సే జీవితాన్ని గెలుస్తుంది.',
        contentHi: 'क्रोध, लोभ और अहंकार बुद्धि को भ्रमित करते हैं। शांत और स्थिर मन सुख-दुख में समान रहकर सही निर्णय लेता है।',
        source: 'Spici Core Moral Principle'
      },
      {
        id: 'kv-8',
        title: 'Core Principle: Compassion, Humility & Service',
        category: 'Morals & Dharma',
        tags: 'love, compassion, kindness, humble, humility, service, help, life, devotion, దయ, ప్రేమ, సేవ, వినయం, करुणा, प्रेम, सेवा, विनम्रता',
        content: 'Knowledge without humility breeds pride. Seeing the same quiet truth in every being turns daily life into selfless service and gratitude.',
        contentTe: 'వినయం లేని జ్ఞానం అహంకారాన్ని పెంచుతుంది. ప్రతి జీవిలో ఒకే సత్యాన్ని చూస్తూ కృతజ్ఞతతో, దయతో సేవ చేయడమే నిజమైన జీవనం.',
        contentHi: 'विनम्रता के बिना ज्ञान अहंकार बन जाता है। हर प्राणी में एक ही सत्य देखकर करुणा और सेवा भाव से जीना ही सच्चा जीवन है।',
        source: 'Spici Core Moral Principle'
      }
    ],
    botMessages: []
  };

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(INITIAL_STATE);
      const parsed = JSON.parse(raw);
      const merged = Object.assign(structuredClone(INITIAL_STATE), parsed);
      const devAuth = loadDeviceAuth();
      merged.webPage = 'signin';
      merged.currentUserId = devAuth && devAuth.userId ? devAuth.userId : null;
      merged.viewingProfileId = null;
      merged.botSidebarCollapsed = true; // Sidebar stays collapsed by default on mobile & desktop until clicked
      merged.botHistoryOpen = false;
      merged.aiConfig = Object.assign(structuredClone(INITIAL_STATE.aiConfig), parsed.aiConfig || {});
      merged.aiConfig.modelMode = 'auto';
      merged.aiConfig.voiceLang = SpiciLocales.saved() === 'auto' ? (parsed.aiConfig?.voiceLang || 'en-IN') : SpiciLocales.saved();
      if (!merged.aiConfig.botName || /spici\s*bot/i.test(merged.aiConfig.botName)) {
        merged.aiConfig.botName = 'Spici AI';
      }
      const defSet = structuredClone(INITIAL_STATE.spiciSettings);
      const pSet = parsed.spiciSettings || {};
      merged.spiciSettings = {
        account: Object.assign(defSet.account, pSet.account || {}),
        appearance: Object.assign(defSet.appearance, pSet.appearance || {}),
        profilePrefs: Object.assign(defSet.profilePrefs, pSet.profilePrefs || {}),
        behavior: Object.assign(defSet.behavior, pSet.behavior || {}),
        notifications: Object.assign(defSet.notifications, pSet.notifications || {}),
        customize: Object.assign(defSet.customize, pSet.customize || {}),
        connectApps: Object.assign(defSet.connectApps, pSet.connectApps || {}),
        skills: Object.assign(defSet.skills, pSet.skills || {}),
        automations: Object.assign(defSet.automations, pSet.automations || {}),
        dataControls: Object.assign(defSet.dataControls, pSet.dataControls || {})
      };
      if (!Array.isArray(merged.spiciSettings.profilePrefs.contentLanguages) || !merged.spiciSettings.profilePrefs.contentLanguages.length) {
        merged.spiciSettings.profilePrefs.contentLanguages = ['English', 'Hindi', 'Telugu'];
      }
      if (!Array.isArray(merged.sharedLinks)) merged.sharedLinks = [];
      if (!Array.isArray(merged.knowledgeVault) || !merged.knowledgeVault.length) {
        merged.knowledgeVault = structuredClone(INITIAL_STATE.knowledgeVault);
      } else {
        const defaultsById = Object.fromEntries(INITIAL_STATE.knowledgeVault.map((k) => [k.id, k]));
        merged.knowledgeVault = merged.knowledgeVault.map((k) => defaultsById[k.id] ? Object.assign({}, defaultsById[k.id], k, { tags: defaultsById[k.id].tags, contentTe: defaultsById[k.id].contentTe, contentHi: defaultsById[k.id].contentHi }) : k);
        INITIAL_STATE.knowledgeVault.forEach((def) => {
          if (!merged.knowledgeVault.some((x) => x.id === def.id)) merged.knowledgeVault.push(structuredClone(def));
        });
      }
      if (!Array.isArray(merged.botMessages)) merged.botMessages = [];
      if (!Array.isArray(merged.botProjects)) merged.botProjects = [];
      const removedDefaultIds = new Set(['proj-1', 'proj-2']);
      const removedDefaultNames = new Set(['spirituality × science r&d', 'spirituality x science r&d', 'breathwork & focus log']);
      merged.botProjects = merged.botProjects.filter((p) => {
        if (!p) return false;
        const pname = String(p.name || '').trim().toLowerCase();
        return !removedDefaultIds.has(p.id) && !removedDefaultNames.has(pname);
      });
      if (merged.activeBotProjectId && !merged.botProjects.some((p) => p.id === merged.activeBotProjectId)) {
        merged.activeBotProjectId = null;
      }
      const rehydrate = (img) => (img === 'visual:lotus' || img === 'visual:mandala' || img === 'visual:observatory') ? '' : (img || '');
      if (Array.isArray(merged.posts)) merged.posts = merged.posts.map((p) => ({ ...p, image: rehydrate(p.image) }));
      if (Array.isArray(merged.reels)) merged.reels = merged.reels
        .filter((r) => !((r.mode === 'audio' || r.mode === 'visual') && !r.videoUrl))
        .map((r) => ({ ...r, image: rehydrate(r.image) }));
      if (Array.isArray(merged.blogs)) merged.blogs = merged.blogs.map((b) => ({ ...b, image: rehydrate(b.image) }));
      return merged;
    } catch (e) {
      return structuredClone(INITIAL_STATE);
    }
  }

  function compactImageForCache(url) {
    if (!url || typeof url !== 'string') return '';
    if (url === 'visual:lotus' || url === 'visual:mandala' || url === 'visual:observatory') return '';
    if (url.startsWith('data:') && url.length > 4096) return '';
    return url;
  }

  function buildCacheCopy(stripBotMedia = false) {
    const cleanMsgs = (arr) => (Array.isArray(arr) ? arr : [])
      .filter((m) => m && (m.text || m.media) && !m.statusText)
      .map((m) => ({
        ...m,
        media: m.media ? {
          type: m.media.type,
          name: m.media.name,
          url: stripBotMedia ? '' : (String(m.media.url || '').length > 65536 ? '' : (m.media.url || ''))
        } : null
      }));
    return {
      ...state,
      currentUserId: null,
      posts: (state.posts || []).map((p) => ({ ...p, image: compactImageForCache(p.image) })),
      reels: (state.reels || []).map((r) => ({
        ...r,
        image: compactImageForCache(r.image),
        videoUrl: String(r.videoUrl || '').startsWith('data:') ? '' : (r.videoUrl || '')
      })),
      blogs: (state.blogs || []).map((b) => ({ ...b, image: compactImageForCache(b.image) })),
      botMessages: cleanMsgs(state.botMessages),
      botSessions: (state.botSessions || []).slice(0, 40).map((s) => ({ ...s, messages: cleanMsgs(s.messages) }))
    };
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(buildCacheCopy(false)));
    } catch (e) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(buildCacheCopy(true)));
      } catch (e2) { }
    }
  }

  let state = loadState();
  let isBotStreaming = false;
  let activeDocPreviewKey = '';
  let lastSnapshotUserId = null;

  function extractCleanDocTitle(docObj) {
    const content = String(docObj?.content || '').trim();
    const h1Match = content.match(/^\s*#{1,2}\s+(.+?)\s*$/m);
    if (h1Match && h1Match[1]) {
      return h1Match[1].replace(/\*\*/g, '').trim();
    }
    return String(docObj?.title || 'Spici Document').trim();
  }

  function openDocumentPrintView(docObj) {
    if (!docObj || !docObj.content) return;
    const w = window.open('', '_blank', 'width=840,height=720');
    if (!w) { showToast('Allow popups to export PDF', 'error'); return; }

    const cleanTitle = extractCleanDocTitle(docObj);
    // Remove duplicate top # heading from body if it matches cleanTitle
    const bodyText = String(docObj.content || '').replace(/^\s*#{1,2}\s+.+?\n+/, '');
    const renderedBody = typeof formatAgentReplyHTML === 'function'
      ? formatAgentReplyHTML(bodyText)
      : `<pre style="white-space:pre-wrap">${esc(bodyText)}</pre>`;

    w.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <title>${esc(cleanTitle)}</title>
  <style>
    @page { size: A4; margin: 0; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      max-width: 780px;
      margin: 0 auto;
      padding: 18mm 18mm;
      line-height: 1.65;
      font-size: 13.5px;
      color: #0f172a;
      background: #fff;
    }
    .doc-title {
      font-size: 24px;
      font-weight: 800;
      margin: 0 0 6px;
      color: #0f172a;
      letter-spacing: -0.02em;
    }
    .doc-meta {
      color: #64748b;
      font-size: 11.5px;
      border-bottom: 1.5px solid #e2e8f0;
      padding-bottom: 10px;
      margin-bottom: 20px;
    }
    h1, h2, h3, h4 {
      color: #0f172a;
      font-weight: 700;
      margin: 20px 0 8px;
      break-after: avoid;
      page-break-after: avoid;
    }
    h2 { font-size: 17px; border-bottom: 1px solid #f1f5f9; padding-bottom: 4px; }
    h3, h4 { font-size: 14.5px; }
    p { margin: 0 0 10px; }
    ul, ol { margin: 6px 0 12px; padding-left: 22px; }
    li { margin-bottom: 4px; break-inside: avoid; page-break-inside: avoid; }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 14px 0;
      font-size: 12.5px;
    }
    th, td {
      border: 1px solid #cbd5e1;
      padding: 7px 10px;
      text-align: left;
      vertical-align: top;
    }
    th { background: #f8fafc; font-weight: 700; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    pre, code { background: #f1f5f9; border-radius: 5px; font-family: Consolas, monospace; font-size: 12px; }
    code { padding: 2px 5px; }
    pre { padding: 12px; overflow-x: auto; break-inside: avoid; }
    blockquote {
      margin: 12px 0;
      padding: 8px 14px;
      border-left: 3px solid #0284c7;
      background: #f8fafc;
      color: #334155;
    }
    hr { border: none; border-top: 1px solid #e2e8f0; margin: 16px 0; }
  </style>
</head>
<body>
  <h1 class="doc-title">${esc(cleanTitle)}</h1>
  <div class="doc-meta">Generated by Spici AI · ${new Date().toLocaleDateString()}</div>
  ${renderedBody}
</body>
</html>`);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 280);
  }

  function downloadGeneratedDocument(docObj, forceFormat = '') {
    if (!docObj || !docObj.content) return;
    const fmt = String(forceFormat || docObj.format || 'md').toLowerCase().replace(/^\./, '');
    if (fmt === 'pdf') {
      openDocumentPrintView(docObj);
      return;
    }
    const baseSlug = String(docObj.downloadName || docObj.filePath || docObj.title || 'document')
      .split('/').pop()
      .replace(/\.[a-z0-9]{1,5}$/i, '')
      .replace(/[^a-z0-9._-]+/gi, '-') || 'spici-document';
    let blobContent = String(docObj.content || '');
    let mime = docObj.mimeType || 'text/plain;charset=utf-8';
    let ext = fmt;
    if (fmt === 'doc') {
      const rendered = typeof formatAgentReplyHTML === 'function'
        ? formatAgentReplyHTML(blobContent)
        : `<pre style="white-space:pre-wrap">${esc(blobContent)}</pre>`;
      blobContent = `<!doctype html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${esc(docObj.title || baseSlug)}</title><style>body{font-family:Calibri,Arial,sans-serif;line-height:1.6;color:#111827}h1,h2,h3{color:#0f172a}</style></head><body><h1>${esc(docObj.title || baseSlug)}</h1>${rendered}</body></html>`;
      mime = 'application/msword;charset=utf-8';
    } else if (fmt === 'html' && !/<html/i.test(blobContent)) {
      const rendered = typeof formatAgentReplyHTML === 'function'
        ? formatAgentReplyHTML(blobContent)
        : `<pre>${esc(blobContent)}</pre>`;
      blobContent = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(docObj.title || baseSlug)}</title><style>body{font-family:system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 20px;line-height:1.6}</style></head><body><h1>${esc(docObj.title || baseSlug)}</h1>${rendered}</body></html>`;
      mime = 'text/html;charset=utf-8';
    }
    const blob = new Blob([blobContent], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${baseSlug}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
    showToast(`Downloaded ${baseSlug}.${ext}`);
  }

  async function downloadGeneratedImage(imgObj) {
    if (!imgObj || !imgObj.url) return;
    const cleanBase = String(imgObj.title || 'spici-image')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || ('spici-image-' + Date.now());
    const extMatch = String(imgObj.mimeType || '').match(/image\/(png|jpeg|jpg|webp|gif)/i);
    const ext = extMatch ? (extMatch[1].toLowerCase() === 'jpeg' ? 'jpg' : extMatch[1].toLowerCase()) : 'png';
    try {
      const resp = await fetch(imgObj.url);
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = `${cleanBase}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 1200);
      showToast(`Downloaded ${cleanBase}.${ext}`);
    } catch {
      const a = document.createElement('a');
      a.href = imgObj.url;
      a.download = `${cleanBase}.${ext}`;
      a.target = '_blank';
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  }
  let pendingUploadedImage = '';
  let pendingUploadedImageFile = null;
  let pendingReelVideoUrl = '';
  let pendingReelVideoFile = null;
  let pendingPostLoginRealm = '';
  let activeBlogModalId = null;
  let pendingRegistration = null;
  let sseSource = null;
  let sseSyncTimer = null;
  let isRestoringHistory = false;
  let activeFollowListState = { userId: null, kind: 'followers', query: '' };
  let activeReelCommentsId = null;

  function isVideoMediaUrl(u) {
    const s = String(u || '').trim();
    return /\.(mp4|webm|mov|m4v|mkv|ogg)(\?|$)/i.test(s) || /^data:video\//i.test(s);
  }

  function resolveVisualUrl(img) {
    if (!img) return '';
    if (img === 'visual:lotus' || img === 'visual:mandala' || img === 'visual:observatory') return '';
    return img;
  }

  function getReelsPool() {
    const visibleReels = (state.reels || []).filter((r) => !state.mutedUsers.includes(r.authorId) && !state.blockedUsers.includes(r.authorId));
    return state.activeRealm === 'All'
      ? visibleReels
      : [
        ...visibleReels.filter((r) => r.realm === state.activeRealm),
        ...visibleReels.filter((r) => r.realm !== state.activeRealm)
      ];
  }

  function buildShareUrl(cleanPath) {
    const p = String(cleanPath || '/').trim();
    return window.location.origin + (p.startsWith('/') ? p : '/' + p);
  }

  function shareOrCopyLink({ title = 'Spici', text = '', url, toastMsg = 'Share link copied!' }) {
    copyTextSafe(url);
    showToast(toastMsg);
    if (navigator.share && ('ontouchstart' in window || navigator.maxTouchPoints > 0)) {
      navigator.share({ title, text, url }).catch(() => { });
    }
  }

  function getOpenModalId() {
    const ids = [
      'profile-feed-modal', 'profile-settings-modal', 'reel-comments-modal', 'follow-list-modal', 'edit-reel-modal', 'reel-create-modal',
      'post-modal', 'edit-post-modal', 'create-post-modal',
      'notifications-modal', 'dms-modal', 'edit-profile-modal',
      'policy-modal', 'delete-account-modal', 'member-profile-modal', 'blog-modal', 'install-app-modal'
    ];
    return ids.find((id) => {
      const el = document.getElementById(id);
      return el && !el.classList.contains('hidden');
    }) || null;
  }

  function closeAllAppModals() {
    [
      'profile-feed-modal', 'profile-settings-modal', 'reel-comments-modal', 'follow-list-modal', 'edit-reel-modal', 'reel-create-modal',
      'post-modal', 'edit-post-modal', 'create-post-modal',
      'notifications-modal', 'dms-modal', 'edit-profile-modal',
      'policy-modal', 'delete-account-modal', 'member-profile-modal', 'blog-modal', 'install-app-modal'
    ].forEach((id) => closeModal(id));
  }

  function captureNavSnapshot() {
    const pool = getReelsPool();
    const activeReel = pool.length ? pool[((state.currentReelIndex % pool.length) + pool.length) % pool.length] : null;
    return {
      spiciNav: true,
      mode: state.mode,
      webPage: state.webPage,
      appViewState: state.appViewState,
      appTab: state.appTab,
      dashboardTab: state.dashboardTab,
      viewingProfileId: state.viewingProfileId || null,
      currentReelId: activeReel ? activeReel.id : null,
      modalId: getOpenModalId()
    };
  }

  function computeNavPath(snap) {
    if (!snap || snap.mode === 'website') return '/';
    if (snap.appTab === 'explore') return '/explore';
    if (snap.appTab === 'notifications') return '/notifications';
    if (snap.appTab === 'dashboard') {
      const u = snap.viewingProfileId ? getUserById(snap.viewingProfileId) : getCurrentUser();
      if (u && u.username) return '/@' + encodeURIComponent(u.username);
    }
    if (snap.appTab === 'messages') {
      if (state.messagesMobileChatOpen && state.activeDmPartnerId) {
        const p = getUserById(state.activeDmPartnerId);
        if (p && p.username) return '/messages/' + encodeURIComponent(p.username);
      }
      return '/messages';
    }
    return '/';
  }

  function pushNavHistory(customPath = '') {
    if (isRestoringHistory || PAGE_KIND !== 'home') return;
    try {
      const snap = captureNavSnapshot();
      const prev = history.state;
      if (prev && prev.spiciNav &&
        prev.mode === snap.mode &&
        prev.webPage === snap.webPage &&
        prev.appViewState === snap.appViewState &&
        prev.appTab === snap.appTab &&
        prev.dashboardTab === snap.dashboardTab &&
        prev.viewingProfileId === snap.viewingProfileId &&
        prev.modalId === snap.modalId &&
        !customPath) {
        return;
      }
      const nextPath = customPath || computeNavPath(snap);
      history.pushState(snap, '', nextPath);
    } catch (e) { }
  }

  async function spiciApi(url, options = {}) {
    const opts = {
      method: options.method || 'GET',
      credentials: 'same-origin',
      headers: Object.assign({ 'Content-Type': 'application/json' }, options.headers || {})
    };
    if (options.body !== undefined) {
      opts.body = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
    }
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function applyServerSnapshot(snap, currentUser) {
    if (!snap || typeof snap !== 'object') return;
    feedLoadingSkeleton = false;
    if (currentUser) saveSpiciUserCache(currentUser);
    if (Array.isArray(snap.users)) state.users = snap.users;
    if (Array.isArray(snap.posts)) {
      state.posts = snap.posts.map((p) => ({
        ...p,
        image: resolveVisualUrl(p.image),
        reactions: p.reactions || { resonates: [], insightful: [], curious: [] },
        savedBy: Array.isArray(p.savedBy) ? p.savedBy : [],
        repostedBy: Array.isArray(p.repostedBy) ? p.repostedBy : [],
        comments: Array.isArray(p.comments) ? p.comments : []
      }));
      const todayKey = getDateKeyOffset(0);
      saveTodayFeedCache(state.posts.filter((p) => !p.archived && (p.dateKey || todayKey) === todayKey));
    }
    if (Array.isArray(snap.reels)) {
      state.reels = snap.reels
        .filter((r) => !((r.mode === 'audio' || r.mode === 'visual') && !r.videoUrl))
        .map((r) => ({
          ...r,
          image: resolveVisualUrl(r.image),
          likes: Array.isArray(r.likes) ? r.likes : [],
          savedBy: Array.isArray(r.savedBy) ? r.savedBy : [],
          repostedBy: Array.isArray(r.repostedBy) ? r.repostedBy : [],
          comments: Array.isArray(r.comments) ? r.comments : []
        }));
    }
    if (Array.isArray(snap.drafts)) state.drafts = snap.drafts;
    if (Array.isArray(snap.notifications)) state.notifications = snap.notifications;
    if (snap.dms && typeof snap.dms === 'object') state.dms = snap.dms;
    if (Array.isArray(snap.queries)) state.queries = snap.queries;
    if (Array.isArray(snap.answeredQueries)) state.answeredQueries = snap.answeredQueries;
    if (Array.isArray(snap.blogs)) {
      state.blogs = snap.blogs.map((b) => ({ ...b, image: resolveVisualUrl(b.image) }));
    }
    if (Array.isArray(snap.reportedPosts)) state.reportedPosts = snap.reportedPosts;
    if (snap.featuredPostId) state.featuredPostId = snap.featuredPostId;
    if (Array.isArray(snap.newsletterSubscribers)) state.newsletterSubscribers = snap.newsletterSubscribers;
    if (Array.isArray(snap.agentSessions)) state.botSessions = snap.agentSessions;
    if (Array.isArray(snap.agentMemory)) state.agentMemory = snap.agentMemory;
    if (Array.isArray(snap.knowledgeVault) && snap.knowledgeVault.length) {
      state.knowledgeVault = snap.knowledgeVault;
    }
    if (currentUser !== undefined) {
      const nextUid = currentUser ? currentUser.id : null;
      if (lastSnapshotUserId && lastSnapshotUserId !== nextUid) {
        state.botMessages = [];
        state.activeBotSessionId = null;
        if (!nextUid) state.botSessions = [];
      }
      lastSnapshotUserId = nextUid;
      state.currentUserId = nextUid;
      if (window.SpiciVoicePreloadGreeting) window.SpiciVoicePreloadGreeting(true);
      if (currentUser && state.activeBotSessionId && !isBotStreaming) {
        const activeSess = (state.botSessions || []).find((s) => s.id === state.activeBotSessionId);
        if (activeSess && Array.isArray(activeSess.messages)) {
          const localCleanCount = (state.botMessages || []).filter((m) => m && m.text && !m.statusText).length;
          if (!state.botMessages.length || activeSess.messages.length >= localCleanCount) {
            state.botMessages = structuredClone(activeSess.messages);
          }
        } else if (!state.botMessages.length) {
          state.activeBotSessionId = null;
        }
      }
    }
  }

  function renderWithFocusPreserved() {
    const active = document.activeElement;
    let savedDraftFocus = null;
    if (active && active.type !== 'file' && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
      const cf = active.closest('.comment-form');
      const rf = active.closest('.reel-comment-form');
      const df = active.closest('#messages-send-form') || active.closest('#dm-send-form');
      if (cf) savedDraftFocus = { kind: 'comment', key: cf.dataset.commentPost, val: active.value, pos: active.selectionStart };
      else if (rf) savedDraftFocus = { kind: 'reel', key: rf.dataset.reelComment, val: active.value, pos: active.selectionStart };
      else if (df) savedDraftFocus = { kind: 'dm', key: df.dataset.dmKey, val: active.value, pos: active.selectionStart };
      else if (active.id) savedDraftFocus = { kind: 'id', id: active.id, val: active.value, pos: active.selectionStart };
    }
    renderAll();
    renderProfileFeedModalIfOpen();
    const postModal = document.getElementById('post-modal');
    if (postModal && !postModal.classList.contains('hidden')) {
      const pmForm = postModal.querySelector('.comment-form');
      if (pmForm) openPostModal(pmForm.dataset.commentPost, false);
    }
    const reelCommentsModal = document.getElementById('reel-comments-modal');
    if (reelCommentsModal && !reelCommentsModal.classList.contains('hidden') && activeReelCommentsId) {
      openReelCommentsModal(activeReelCommentsId, false);
    }
    const followListModal = document.getElementById('follow-list-modal');
    if (followListModal && !followListModal.classList.contains('hidden') && activeFollowListState.userId) {
      renderFollowListModalBody();
    }
    if (savedDraftFocus) {
      let el = null;
      if (savedDraftFocus.kind === 'comment') el = document.querySelector(`.comment-form[data-comment-post="${savedDraftFocus.key}"] input`);
      else if (savedDraftFocus.kind === 'reel') el = document.querySelector(`.reel-comment-form[data-reel-comment="${savedDraftFocus.key}"] input`);
      else if (savedDraftFocus.kind === 'dm') el = document.getElementById('messages-chat-input') || document.getElementById('dm-input');
      else if (savedDraftFocus.kind === 'id') el = document.getElementById(savedDraftFocus.id);
      if (el) {
        el.value = savedDraftFocus.val;
        if (el.id === 'messages-chat-input') updateDmComposer(el.form);
        el.focus();
        try { if (typeof savedDraftFocus.pos === 'number') el.setSelectionRange(savedDraftFocus.pos, savedDraftFocus.pos); } catch (e) { }
      }
    }
  }

  let grokBootstrapPromise = null;
  let lastGrokBootstrapTs = 0;

  async function bootstrapGrokBotWorkspace(force = false, fromRealtime = false) {
    if (!getCurrentUser()) return null;
    const now = Date.now();
    if (!force && grokBootstrapPromise) return grokBootstrapPromise;
    if (!force && (now - lastGrokBootstrapTs < (fromRealtime ? 60000 : 10000))) return null;
    grokBootstrapPromise = spiciApi('/api/agent/bootstrap')
      .then((d) => {
        lastGrokBootstrapTs = Date.now();
        if (Array.isArray(d.sessions)) state.botSessions = d.sessions;
        if (Array.isArray(d.memory)) state.agentMemory = d.memory;
        if (Array.isArray(d.vault) && d.vault.length) state.knowledgeVault = d.vault;
        if (Array.isArray(d.bots)) state.botRoster = d.bots;
        if (Array.isArray(d.skills)) state.botSkills = d.skills;
        if (Array.isArray(d.routines)) state.botRoutines = d.routines;
        if (Array.isArray(d.routineRuns)) state.botRoutineRuns = d.routineRuns;
        if (Array.isArray(d.workspaceFiles)) state.botWorkspaceFiles = d.workspaceFiles;
        if (Array.isArray(d.connectors)) state.botConnectors = d.connectors;
        if (Array.isArray(d.connectorCatalog)) state.botConnectorCatalog = d.connectorCatalog;
        if (Array.isArray(d.approvals)) state.botApprovals = d.approvals;
        if (Array.isArray(d.agentLogs)) state.agentLogs = d.agentLogs;
        saveState();
        if (state.appTab === 'bot' && !fromRealtime) {
          const inp = document.getElementById('bot-prompt-input');
          const isTyping = (document.activeElement && document.activeElement.id === 'bot-prompt-input') || (inp && inp.value.trim().length > 0);
          if (!isTyping) {
            renderBotView();
            if (window.lucide) window.lucide.createIcons();
          }
        }
        return d;
      })
      .catch(() => null)
      .finally(() => {
        grokBootstrapPromise = null;
      });
    return grokBootstrapPromise;
  }

  function resolveQueryOrHashRoute(rawRoute = '') {
    let h = String(rawRoute || '').trim();
    if (!h) {
      const p = String(window.location.pathname || '').trim();
      if (p && p !== '/' && !/^\/index\.html$/i.test(p) && !/^\/site(\/|$)/i.test(p)) {
        h = p;
      } else if (window.location.hash) {
        h = window.location.hash;
      }
    }
    if (/^\/@[^/]+/i.test(h)) h = '#/profile/' + h.slice(2);
    else if (/^\/u\/[^/]+/i.test(h)) h = '#/profile/' + h.slice(3);
    else if (/^\/qa\/[^/]+/i.test(h)) h = '#/post/' + h.slice(4);
    else if (/^\/post\/[^/]+/i.test(h)) h = '#/post/' + h.slice(6);
    else if (/^\/reel\/[^/]+/i.test(h)) h = '#/reel/' + h.slice(6);
    else if (/^\/explore\/?$/i.test(h)) h = '#/explore';
    else if (/^\/notifications\/?$/i.test(h)) h = '#/notifications';
    else if (/^\/messages(\/.*)?$/i.test(h)) h = '#' + h;

    if (!h && window.location.search) {
      const qp = new URLSearchParams(window.location.search);
      if (qp.get('post')) h = '#/post/' + qp.get('post');
      else if (qp.get('reel')) h = '#/reel/' + qp.get('reel');
      else if (qp.get('profile')) h = '#/profile/' + qp.get('profile');
    }
    return h;
  }

  let logoutPending = false;
  let authGeneration = 0;
  async function syncFromBackend({ initialHash = '', fromRealtime = false } = {}) {
    if (logoutPending) return;
    const generation = authGeneration;
    try {
      let data = await spiciApi('/api/state');
      if (generation !== authGeneration) return;
      if (data && data.entitlements) {
        state.entitlements = data.entitlements;
        if (state.spiciSettings && state.spiciSettings.account) {
          state.spiciSettings.account.plan = data.entitlements.planName || 'Free';
        }
      }
      if (!data.currentUser) {
        const devAuth = loadDeviceAuth();
        if (devAuth && devAuth.deviceToken) {
          try {
            const resumed = await spiciApi('/api/auth/resume', {
              method: 'POST',
              body: { deviceToken: devAuth.deviceToken }
            });
            if (generation !== authGeneration) return;
            if (resumed && resumed.user) {
              saveDeviceAuth(resumed.user, resumed.deviceToken);
              data = { success: true, currentUser: resumed.user, state: resumed.state };
            }
          } catch (resumeErr) {
            if (generation !== authGeneration) return;
            if (resumeErr && (resumeErr.status === 401 || resumeErr.status === 403 || /expired/i.test(String(resumeErr.message || '')))) {
              clearDeviceAuth();
            }
          }
        }
      } else {
        const devAuth = loadDeviceAuth();
        if (!devAuth || devAuth.userId !== data.currentUser.id || !devAuth.deviceToken) {
          saveDeviceAuth(data.currentUser);
          spiciApi('/api/auth/me')
            .then((meData) => {
              if (generation !== authGeneration) return;
              if (meData && meData.user && meData.deviceToken) {
                saveDeviceAuth(meData.user, meData.deviceToken);
              }
            })
            .catch(() => { });
        }
      }
      if (!fromRealtime) {
        spiciApi('/api/auth/me')
          .then((meData) => {
            if (generation !== authGeneration) return;
            if (meData && meData.user) {
              saveDeviceAuth(meData.user, meData.deviceToken);
            }
            if (meData && meData.entitlements) {
              state.entitlements = meData.entitlements;
              if (state.spiciSettings && state.spiciSettings.account) {
                state.spiciSettings.account.plan = meData.entitlements.planName || 'Free';
              }
            }
          })
          .catch((authErr) => {
            if (generation !== authGeneration) return;
            if (authErr && authErr.status === 401) {
              clearDeviceAuth();
              clearSpiciUserCache();
              state.currentUserId = null;
              if (state.mode !== 'app' && !(state.mode === 'website' && state.webPage === 'signin')) {
                state.mode = 'app';
                state.appViewState = 'workspace';
                state.appTab = 'feed';
              }
              renderAll();
            }
          });
      }
      applyServerSnapshot(data.state, data.currentUser || (loadSpiciUserCache() && state.currentUserId ? undefined : null));
      if (data.currentUser) {
        bootstrapGrokBotWorkspace(false, Boolean(fromRealtime));
      }
      const resolvedHash = resolveQueryOrHashRoute(initialHash);
      if (resolvedHash === '#app') {
        state.mode = 'app';
        state.appViewState = 'workspace';
        state.appTab = 'feed';
      } else if (resolvedHash === '#signin' || (!data.currentUser && ((state.mode === 'website' && state.webPage === 'signin') || (isSpiciInstalled() && !loadDeviceAuth())))) {
        if (data.currentUser) {
          state.mode = 'app';
          state.appViewState = 'workspace';
          state.appTab = 'feed';
        } else {
          state.mode = 'website';
          state.webPage = 'signin';
        }
      } else if (resolvedHash && (resolvedHash.startsWith('#/post/') || resolvedHash.startsWith('#post/'))) {
        const targetPostId = decodeURIComponent(resolvedHash.replace(/^#\/?post\//, '').trim());
        const matchedPost = state.posts.find((p) => p.id === targetPostId);
        state.mode = 'app';
        state.appViewState = 'workspace';
        state.appTab = 'feed';
        if (matchedPost) {
          saveState();
          if (fromRealtime) {
            const ae = document.activeElement;
            const aeTag = ae && ae.tagName ? ae.tagName.toUpperCase() : '';
            const isEditing = aeTag === 'INPUT' || aeTag === 'TEXTAREA' || aeTag === 'SELECT' || Boolean(ae && ae.isContentEditable);
            if (state.appTab !== 'bot' && !isEditing) renderWithFocusPreserved();
          } else {
            renderAll();
          }
          openPostModal(matchedPost.id, false);
          return;
        } else {
          showToast('Shared post not found.', 'error');
        }
      } else if (resolvedHash && (resolvedHash.startsWith('#/reel/') || resolvedHash.startsWith('#reel/'))) {
        const targetReelId = decodeURIComponent(resolvedHash.replace(/^#\/?reel\//, '').trim());
        const matchedReel = state.reels.find((r) => r.id === targetReelId);
        state.mode = 'app';
        state.appViewState = 'workspace';
        if (matchedReel) {
          state.appTab = 'reels';
          if (matchedReel.realm === 'Science' || matchedReel.realm === 'Spirituality') {
            state.activeRealm = matchedReel.realm;
          }
          const pool = getReelsPool();
          const poolIdx = pool.findIndex((r) => r.id === matchedReel.id);
          state.currentReelIndex = poolIdx >= 0 ? poolIdx : 0;
        } else {
          state.appTab = 'feed';
          showToast('Shared reel not found.', 'error');
        }
      } else if (resolvedHash === '#/explore') {
        state.mode = 'app';
        state.appViewState = 'workspace';
        state.appTab = 'search';
      } else if (resolvedHash === '#/notifications') {
        state.mode = 'app';
        state.appViewState = 'workspace';
        state.appTab = 'notifications';
      } else if (resolvedHash && (resolvedHash.startsWith('#/messages') || resolvedHash.startsWith('#messages'))) {
        const uname = decodeURIComponent(resolvedHash.replace(/^#\/?messages\/?/, '').trim()).replace(/^@/, '').toLowerCase();
        if (!data.currentUser) {
          try { sessionStorage.setItem('spici_pending_hash', resolvedHash); } catch (e) { }
          state.mode = 'website';
          state.webPage = 'signin';
        } else {
          state.mode = 'app';
          state.appViewState = 'workspace';
          state.appTab = 'messages';
          if (uname) {
            const matched = state.users.find((u) => u.username.toLowerCase() === uname);
            if (matched && matched.id !== data.currentUser.id) {
              state.activeDmPartnerId = matched.id;
              state.messagesMobileChatOpen = true;
            }
          } else {
            state.messagesMobileChatOpen = false;
          }
        }
      } else if (resolvedHash && (resolvedHash.startsWith('#/profile/') || resolvedHash.startsWith('#profile/'))) {
        const uname = decodeURIComponent(resolvedHash.replace(/^#\/?profile\//, '').trim()).replace(/^@/, '').toLowerCase();
        const matched = state.users.find((u) => u.username.toLowerCase() === uname);
        if (matched) {
          state.viewingProfileId = data.currentUser && matched.id === data.currentUser.id ? null : matched.id;
          state.mode = 'app';
          state.appViewState = 'workspace';
          state.appTab = 'dashboard';
          state.dashboardTab = 'posts';
        } else {
          state.mode = 'app';
          state.appViewState = 'workspace';
          state.appTab = 'feed';
          showToast('Shared profile not found.', 'error');
        }
      } else if (!resolvedHash || state.mode === 'website') {
        state.mode = 'app';
        state.appViewState = 'workspace';
        if (!state.appTab) state.appTab = 'feed';
      }
      saveState();
      if (fromRealtime) {
        const ae = document.activeElement;
        const aeTag = ae && ae.tagName ? ae.tagName.toUpperCase() : '';
        const isEditing = aeTag === 'INPUT' || aeTag === 'TEXTAREA' || aeTag === 'SELECT' || Boolean(ae && ae.isContentEditable);
        if (state.appTab !== 'bot' && !isEditing) renderWithFocusPreserved();
      } else {
        renderAll();
      }
      if (!fromRealtime && PAGE_KIND === 'home') {
        try {
          const targetPath = computeNavPath(captureNavSnapshot());
          history.replaceState(captureNavSnapshot(), '', targetPath);
        } catch (e) { }
      }
    } catch (err) {
      console.warn('Backend sync skipped:', err.message);
    }
  }

  function validateStrongPassword(pw) {
    const s = String(pw || '');
    const hasLen = s.length >= 8;
    const hasLetter = /[A-Za-z]/.test(s);
    const hasNum = /[0-9]/.test(s);
    const hasSym = /[^A-Za-z0-9]/.test(s);
    const rawScore = [s.length >= 8, hasLetter, hasNum, hasSym].filter(Boolean).length;
    const score = hasLen ? Math.max(2, rawScore) : (s.length > 0 ? 1 : 0);
    return {
      ok: hasLen,
      score,
      message: !hasLen
        ? 'Minimum 8 characters.'
        : rawScore === 4
          ? 'Strong password ✓'
          : 'Good password ✓ (add numbers & symbols for extra strength)'
    };
  }
  let pendingBotMedia = null;
  let voiceLiveStatus = 'listening';
  let liveUserMsgId = null;
  let liveBotMsgId = null;
  let isBotListening = false;
  let spiciVoiceMode = false;
  let isBotSpeaking = false;
  let isBotThinking = false;
  let speakingMsgIdx = null;
  let activeUtterances = [];
  let speechSessionId = 0;
  let activeTtsAudio = null;
  let speechWatchdogTimer = null;
  let voiceNoSpeechRetries = 0;
  let isVoiceModeMuted = false;
  let voiceModeSessionLang = 'en-IN';
  let voiceLiveTranscript = '';
  let botPromptDraft = '';
  let activeSpeechChunkIndex = -1;
  let activeSpeechChunkText = '';
  let activeBotMsgMenuIdx = null;

  function esc(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function formatPostTextWithTags(text) {
    return esc(text).replace(/(^|[\s(>])(#[a-zA-Z][a-zA-Z0-9_]*)/g, (m, prefix, tag) => {
      const clean = tag.slice(1);
      return `${prefix}<button type="button" data-jump-tag="${esc(clean)}" class="spici-chip-sm font-semibold text-cyan-300 hover:underline">${tag}</button>`;
    });
  }

  function formatPostContentNotepad(text, post = null) {
    const raw = String(text || '').replace(/\r\n/g, '\n').trim();
    if (!raw) return '';

    const lines = raw.split('\n');
    let trailingTags = [];
    while (lines.length > 0 && !lines[lines.length - 1].trim()) {
      lines.pop();
    }
    if (lines.length > 1) {
      const lastLine = lines[lines.length - 1].trim();
      const tagTokens = lastLine.split(/\s+/).filter(Boolean);
      if (tagTokens.length > 0 && tagTokens.every((t) => /^#[a-zA-Z][a-zA-Z0-9_]*$/.test(t))) {
        trailingTags = tagTokens;
        lines.pop();
        while (lines.length > 0 && !lines[lines.length - 1].trim()) {
          lines.pop();
        }
      }
    }

    let titleHtml = '';
    let bodyLines = lines;
    const firstLine = lines.length ? lines[0].trim() : '';
    const hasMoreLines = lines.slice(1).some((l) => l.trim().length > 0);
    const looksLikeList = /^([-*•]|\d+[.)])\s+/.test(firstLine);
    const isQaTitled = Boolean(post && post.plainSummary && firstLine === String(post.plainSummary).trim());
    const isHeadline = firstLine.length > 0 && firstLine.length <= 115 && !looksLikeList && (
      isQaTitled || /[?!:]$/.test(firstLine) || firstLine.length <= 72
    );

    if (hasMoreLines && isHeadline) {
      titleHtml = `<h3 class="spici-post-title">${formatPostTextWithTags(firstLine)}</h3>`;
      bodyLines = lines.slice(1);
      while (bodyLines.length > 0 && !bodyLines[0].trim()) {
        bodyLines.shift();
      }
    }

    const bodyText = bodyLines.join('\n').trim();
    const bodyHtml = bodyText
      ? `<div class="spici-post-body">${formatPostTextWithTags(bodyText)}</div>`
      : '';

    const tagsHtml = trailingTags.length
      ? `<div class="spici-post-tags">${trailingTags.map((tag) => `<button type="button" data-jump-tag="${esc(tag.slice(1))}" class="spici-chip-sm spici-post-tag-btn">${esc(tag)}</button>`).join('')}</div>`
      : '';

    return `${titleHtml}${bodyHtml}${tagsHtml}`;
  }

  function extractPostTitleAndSnippet(text) {
    const rawLines = String(text || '').replace(/\r\n/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
    if (rawLines.length > 1) {
      const lastTokens = rawLines[rawLines.length - 1].split(/\s+/).filter(Boolean);
      if (lastTokens.length && lastTokens.every((tok) => /^#[a-z0-9_-]{2,40}$/i.test(tok))) {
        rawLines.pop();
      }
    }
    const title = rawLines[0] || '';
    const snippet = rawLines.length > 1 ? rawLines.slice(1).join(' ') : '';
    return { title, snippet };
  }

  function copyTextSafe(text) {
    if (window.isSecureContext && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
    } else {
      fallbackCopy(text);
    }
  }

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) { }
    ta.remove();
  }

  // Lightweight Toxicity & Spam Pre-Check
  function checkContentSafety(text) {
    const bad = /\b(hate|idiot|stupid|scam|spamlink|kill yourself|buy followers)\b/i;
    if (bad.test(text)) return 'Please keep Spici respectful and free of spam or personal attacks (Code of Inquiry).';
    return null;
  }

  // Rate Limiter (5 posts/hr, 20 comments/hr)
  function checkRateLimit(bucket, maxPerHour) {
    const now = Date.now();
    const hourAgo = now - 3600000;
    if (!state.rateLog) state.rateLog = { posts: [], comments: [] };
    state.rateLog[bucket] = (state.rateLog[bucket] || []).filter((ts) => ts > hourAgo);
    if (state.rateLog[bucket].length >= maxPerHour) return false;
    state.rateLog[bucket].push(now);
    return true;
  }

  function getCurrentUser() {
    return state.currentUserId ? state.users.find((u) => u.id === state.currentUserId) || null : null;
  }

  function getUserById(id) {
    if (id === 'spici_ai') {
      return {
        id: 'spici_ai',
        name: (state.aiConfig && state.aiConfig.botName && state.aiConfig.botName !== 'Spici Bot') ? state.aiConfig.botName : 'Spici AI',
        username: 'spici',
        verified: true,
        role: 'bot',
        streak: 1,
        focus: 'Curated Knowledge Vault Bot',
        bio: 'Answers strictly from Spici\'s saved Spirituality & Science Knowledge Vault in Founder Style.',
        avatarColor: 'from-amber-400 to-cyan-400',
        following: [],
        followers: []
      };
    }
    return state.users.find((u) => u.id === id) || null;
  }

  function getInitials(name) {
    return String(name || 'U').trim().split(/\s+/).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  }

  function renderAvatarHTML(u, sizeClass = 'h-9 w-9 text-xs', extraClass = '') {
    const user = u || { name: 'Member' };
    const avatarSrc = user.avatarUrl || user.avatar || user.avatar_url || user.profile_pic || '';
    const initials = esc(getInitials(user.name));
    const prismStyle = 'background: linear-gradient(135deg, #f59e0b 0%, #06b6d4 52%, #7c3aed 100%); color: #ffffff; font-weight: 700; letter-spacing: 0.5px; border: 2px solid rgba(255,255,255,0.35); box-shadow: 0 2px 10px rgba(124, 58, 237, 0.35);';
    const fallbackSpan = `<span style="${prismStyle}" class="flex shrink-0 items-center justify-center rounded-full ${sizeClass} ${extraClass}">${initials}</span>`;
    if (avatarSrc) {
      return `<img src="${esc(avatarSrc)}" alt="${esc(user.name)}" class="shrink-0 rounded-full object-cover ${sizeClass} ${extraClass}" onerror="this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='flex';" /><span style="display:none;${prismStyle}" class="shrink-0 items-center justify-center rounded-full ${sizeClass} ${extraClass}">${initials}</span>`;
    }
    return fallbackSpan;
  }

  const VERIFIED_BADGE_SVG = '<svg class="inline-block shrink-0 align-middle" width="18" height="18" viewBox="0 0 24 24" fill="none" aria-label="Verified" role="img"><title>Verified</title><defs><clipPath id="spici-vb-l"><rect x="0" y="0" width="12" height="24"/></clipPath><clipPath id="spici-vb-r"><rect x="12" y="0" width="12" height="24"/></clipPath></defs><path d="M12 1.8 C13.5 1.8 14.5 3.1 15.8 3.6 C17.1 4.1 18.7 3.7 19.7 4.7 C20.7 5.7 20.3 7.3 20.8 8.6 C21.3 9.9 22.6 10.9 22.6 12 C22.6 13.1 21.3 14.1 20.8 15.4 C20.3 16.7 20.7 18.3 19.7 19.3 C18.7 20.3 17.1 19.9 15.8 20.4 C14.5 20.9 13.5 22.2 12 22.2 C10.5 22.2 9.5 20.9 8.2 20.4 C6.9 19.9 5.3 20.3 4.3 19.3 C3.3 18.3 3.7 16.7 3.2 15.4 C2.7 14.1 1.4 13.1 1.4 12 C1.4 10.9 2.7 9.9 3.2 8.6 C3.7 7.3 3.3 5.7 4.3 4.7 C5.3 3.7 6.9 4.1 8.2 3.6 C9.5 3.1 10.5 1.8 12 1.8 Z" fill="#57C7F8" clip-path="url(#spici-vb-l)"/><path d="M12 1.8 C13.5 1.8 14.5 3.1 15.8 3.6 C17.1 4.1 18.7 3.7 19.7 4.7 C20.7 5.7 20.3 7.3 20.8 8.6 C21.3 9.9 22.6 10.9 22.6 12 C22.6 13.1 21.3 14.1 20.8 15.4 C20.3 16.7 20.7 18.3 19.7 19.3 C18.7 20.3 17.1 19.9 15.8 20.4 C14.5 20.9 13.5 22.2 12 22.2 C10.5 22.2 9.5 20.9 8.2 20.4 C6.9 19.9 5.3 20.3 4.3 19.3 C3.3 18.3 3.7 16.7 3.2 15.4 C2.7 14.1 1.4 13.1 1.4 12 C1.4 10.9 2.7 9.9 3.2 8.6 C3.7 7.3 3.3 5.7 4.3 4.7 C5.3 3.7 6.9 4.1 8.2 3.6 C9.5 3.1 10.5 1.8 12 1.8 Z" fill="#3E92FF" clip-path="url(#spici-vb-r)"/><path d="M8.5 12.4l2.3 2.3 4.8-5.1" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function renderPlanBadgeHTML(userOrEnt, context = 'feed', compact = false) {
    if (!userOrEnt) return '';
    const isUnlimited = Boolean(userOrEnt.isUnlimited || userOrEnt.is_unlimited);
    const isVerifiedOrg = Boolean(isUnlimited || userOrEnt.isVerifiedOrg || userOrEnt.is_verified_org || userOrEnt.plan === 'business');
    const plan = String(userOrEnt.plan || 'free').toLowerCase();
    const customLabel = String(userOrEnt.agentBadgeLabel || userOrEnt.agent_badge_label || (userOrEnt.badge && userOrEnt.badge.label) || '').trim();
    if (context === 'agent') {
      if (isUnlimited) {
        return `<span class="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 shrink-0">${esc(customLabel || 'Verified Org · Unlimited')}</span>`;
      }
      if (isVerifiedOrg) {
        return `<span class="inline-flex items-center gap-1 rounded-full border border-sky-300 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-800 shrink-0">${esc(customLabel || 'Verified Org')}</span>`;
      }
      if (plan === 'pro') {
        return `<span class="inline-flex items-center rounded-full border border-violet-300 bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-800 shrink-0">${esc(customLabel || 'Pro')}</span>`;
      }
      if (plan === 'plus') {
        return `<span class="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 shrink-0">${esc(customLabel || 'Plus')}</span>`;
      }
      return '';
    }
    if (isVerifiedOrg) {
      const feedOrgLabel = compact ? 'Verified Org' : 'Verified Organization';
      return `<span class="inline-flex items-center gap-1 rounded-full border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-300 shrink-0 max-w-full truncate" title="Verified Organization">${feedOrgLabel}</span>`;
    }
    if (plan === 'pro') {
      return '<span class="inline-flex items-center rounded-full border border-violet-400/40 bg-violet-500/15 px-1.5 py-0.5 text-[9px] font-bold text-violet-300 shrink-0">Pro</span>';
    }
    if (plan === 'plus') {
      return '<span class="inline-flex items-center rounded-full border border-amber-400/40 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-300 shrink-0">Plus</span>';
    }
    return '';
  }

  function renderUserBadgeHTML(u, compact = false) {
    if (!u) return '';
    const isFirstFounder = u.userNumber === 1 || u.role === 'founder' || u.role === 'owner';
    const founderBadge = isFirstFounder
      ? (compact
        ? '<span class="inline-flex items-center gap-0.5 rounded-full bg-amber-100 border border-amber-300 px-1.5 py-0.5 text-[9px] font-bold text-amber-800 shrink-0" title="#1 First User • Founder">👑 #1</span>'
        : '<span class="inline-flex items-center gap-1 rounded-full bg-amber-100 border border-amber-300 px-2 py-0.5 text-[10px] font-bold text-amber-800 shrink-0">👑 #1 First User</span>')
      : '';
    const verifiedTick = u.verified ? VERIFIED_BADGE_SVG : '';
    const planBadge = renderPlanBadgeHTML(u, 'feed', compact);
    return [founderBadge, verifiedTick, planBadge].filter(Boolean).join(' ');
  }

  let activeToastTimer = null;
  function showToast(msg, type) {
    const container = document.getElementById('toast-container');
    if (!container) return;
    if (activeToastTimer) {
      clearTimeout(activeToastTimer);
      activeToastTimer = null;
    }
    container.innerHTML = '';
    const el = document.createElement('div');
    const isErr = type === 'error';
    el.className = `pointer-events-auto flex max-w-[min(92vw,420px)] items-start gap-2.5 rounded-2xl border px-4 py-2.5 text-xs font-medium leading-snug shadow-2xl ${isErr ? 'spici-toast-error' : ''}`;
    const iconSvg = isErr
      ? `<svg viewBox="0 0 20 20" class="h-4 w-4 shrink-0 text-rose-400" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clip-rule="evenodd"/></svg>`
      : `<svg viewBox="0 0 20 20" class="h-4 w-4 shrink-0 text-emerald-400" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clip-rule="evenodd"/></svg>`;
    el.innerHTML = `${iconSvg}<span class="break-words">${esc(String(msg || ''))}</span>`;
    container.appendChild(el);
    activeToastTimer = setTimeout(() => {
      el.classList.add('spici-toast-exit');
      setTimeout(() => { if (el.parentNode) el.remove(); }, 220);
    }, 2200);
  }

  function getFollowStatus(targetId) {
    const me = getCurrentUser();
    if (!me || me.id === targetId) return 'self';
    const iFollow = me.following.includes(targetId);
    const followsMe = me.followers.includes(targetId);
    if (iFollow && followsMe) return 'mutual';
    if (iFollow) return 'following';
    if (followsMe) return 'follow-back';
    return 'follow';
  }

  function renderFollowButton(targetId, compact) {
    const status = getFollowStatus(targetId);
    if (status === 'self') return '';
    const pad = compact ? 'px-2.5 py-0.5 text-[11px]' : 'px-3 py-1 text-xs';
    if (status === 'mutual') return `<button type="button" data-follow-user="${esc(targetId)}" class="rounded-full border border-emerald-400/35 bg-emerald-400/10 font-bold text-emerald-300 ${pad}">Mutual ✓</button>`;
    if (status === 'following') return `<button type="button" data-follow-user="${esc(targetId)}" class="rounded-full border border-white/15 bg-white/5 font-semibold text-slate-300 ${pad}">Following</button>`;
    if (status === 'follow-back') return `<button type="button" data-follow-user="${esc(targetId)}" class="rounded-full bg-gradient-to-r from-[#F5B041] to-[#22D3EE] font-bold text-slate-950 ${pad}">Follow Back</button>`;
    return `<button type="button" data-follow-user="${esc(targetId)}" class="rounded-full border border-cyan-400/35 bg-cyan-400/10 font-bold text-cyan-200 hover:bg-cyan-400 hover:text-slate-950 ${pad}">Follow</button>`;
  }

  async function toggleFollow(targetId) {
    const me = getCurrentUser();
    if (!me) { showToast('Log in to follow members.'); switchMode('website', 'signin'); return; }
    const target = getUserById(targetId);
    if (!target || target.id === me.id) return;
    const wasFollowing = me.following.includes(target.id);
    if (wasFollowing) {
      me.following = me.following.filter((id) => id !== target.id);
      target.followers = target.followers.filter((id) => id !== me.id);
    } else {
      if (!me.following.includes(target.id)) me.following.push(target.id);
      if (!target.followers.includes(me.id)) target.followers.push(me.id);
    }
    const nowMutual = !wasFollowing && target.following.includes(me.id);
    saveState();
    refreshVisibleViewsAfterMutation();
    showToast(!wasFollowing ? (nowMutual ? `Mutual with @${target.username}!` : `Following @${target.username}`) : `Unfollowed @${target.username}`);
    try {
      const data = await spiciApi(`/api/users/${encodeURIComponent(target.id)}/follow`, { method: 'POST' });
      applyServerSnapshot(data.state);
      saveState();
      refreshVisibleViewsAfterMutation();
    } catch (err) {
      if (wasFollowing) {
        if (!me.following.includes(target.id)) me.following.push(target.id);
        if (!target.followers.includes(me.id)) target.followers.push(me.id);
      } else {
        me.following = me.following.filter((id) => id !== target.id);
        target.followers = target.followers.filter((id) => id !== me.id);
      }
      saveState();
      refreshVisibleViewsAfterMutation();
      showToast(err.message || 'Could not update follow status.', 'error');
    }
  }

  function requireAuth(label) {
    const me = getCurrentUser();
    if (!me) { showToast("Sign in to join today's conversation"); switchMode('website', 'signin'); return null; }
    return me;
  }

  function getMutualCount() {
    let pairs = 0;
    for (let i = 0; i < state.users.length; i++) {
      for (let j = i + 1; j < state.users.length; j++) {
        const a = state.users[i], b = state.users[j];
        if (a.following.includes(b.id) && b.following.includes(a.id)) pairs++;
      }
    }
    return pairs;
  }

  // ---------- MODE & REALM SWITCHING ----------
  function openSpiciAppGateway() {
    const drawer = document.getElementById('mobile-nav-drawer');
    if (drawer) drawer.classList.add('hidden');
    state.mode = 'app';
    state.appViewState = 'workspace';
    state.appTab = state.appTab || 'feed';
    saveState();
    if (PAGE_KIND !== 'home') { window.location.href = '/'; return; }
    pushNavHistory();
    renderAll();
    document.body.classList.remove('mobile-nav-hidden');
    const centerSec = document.getElementById('app-center-section');
    if (centerSec) centerSec.scrollTop = 0;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Mobile X-style auto-hide navigation on scroll (Home, Search, Notifications, Messages)
  (function bindMobileScrollAutoHide() {
    if (window.__spiciScrollAutoHideBound) return;
    window.__spiciScrollAutoHideBound = true;
    let lastY = window.scrollY || 0;
    let ticking = false;
    const AUTO_HIDE_TABS = new Set(['feed', 'search', 'notifications', 'messages']);

    function handleScroll(currentY) {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        if (window.innerWidth >= 768 || state.mode !== 'app' || !AUTO_HIDE_TABS.has(state.appTab)) {
          document.body.classList.remove('mobile-nav-hidden');
          lastY = currentY;
          return;
        }
        const y = Math.max(0, currentY);
        const delta = y - lastY;
        if (y <= 16) {
          document.body.classList.remove('mobile-nav-hidden');
        } else if (delta > 8 && y > 48) {
          document.body.classList.add('mobile-nav-hidden');
        } else if (delta < -8) {
          document.body.classList.remove('mobile-nav-hidden');
        }
        lastY = y;
      });
    }

    window.addEventListener('scroll', () => handleScroll(window.scrollY || 0), { passive: true });
    document.addEventListener('scroll', (e) => {
      const t = e.target;
      if (t && t !== document && t.closest && t.closest('#app-view-messages')) {
        handleScroll(t.scrollTop || 0);
      }
    }, { passive: true, capture: true });
  })();

  // Mobile Home page — Swipe between Spirituality and Science
  (function bindMobileFeedSwipe() {
    if (window.__spiciFeedSwipeBound) return;
    window.__spiciFeedSwipeBound = true;
    let startX = 0;
    let startY = 0;
    let tracking = false;
    const feedEl = document.getElementById('app-view-feed');
    if (!feedEl) return;

    feedEl.addEventListener('touchstart', (e) => {
      if (window.innerWidth >= 768 || state.mode !== 'app' || state.appTab !== 'feed') return;
      if (!e.touches || e.touches.length !== 1) return;
      const target = e.target;
      if (target && target.closest && target.closest('#feed-topic-pills-bar, [data-filter-topic], #feed-auth-quick-actions, .realm-pill, #feed-status-row, #mobile-app-bar, input, textarea, select')) return;
      const pillsBar = document.getElementById('feed-topic-pills-bar');
      if (pillsBar && e.touches[0].clientY <= pillsBar.getBoundingClientRect().bottom) return;
      const mobileBar = document.getElementById('mobile-app-bar');
      if (mobileBar && !mobileBar.classList.contains('hidden') && e.touches[0].clientY >= mobileBar.getBoundingClientRect().top) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      tracking = true;
    }, { passive: true });

    feedEl.addEventListener('touchend', (e) => {
      if (!tracking) return;
      tracking = false;
      if (!e.changedTouches || e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - startX;
      const dy = e.changedTouches[0].clientY - startY;
      if (Math.abs(dx) > 65 && Math.abs(dy) < 48 && Math.abs(dx) > Math.abs(dy) * 1.75) {
        if (dx < -65 && state.activeRealm !== 'Science') {
          enterRealm('Science');
        } else if (dx > 65 && state.activeRealm !== 'Spirituality') {
          enterRealm('Spirituality');
        }
      }
    }, { passive: true });
  })();

  function enterRealm(realm, tab) {
    const targetRealm = realm === 'Science' ? 'Science' : 'Spirituality';
    state.mode = 'app';
    state.appViewState = 'workspace';
    state.activeRealm = targetRealm;
    state.activeTopicFilter = 'All';
    state.exploreFilter = targetRealm;
    if (tab) state.appTab = tab;
    const postCat = document.getElementById('post-category-input');
    const srcWrap = document.getElementById('post-source-wrap');
    if (postCat) postCat.value = targetRealm;
    if (srcWrap) srcWrap.classList.toggle('hidden', targetRealm !== 'Science');
    saveState();
    if (PAGE_KIND !== 'home') { window.location.href = '/'; return; }
    pushNavHistory();
    renderAll();
    document.body.classList.remove('mobile-nav-hidden');
    const centerSec = document.getElementById('app-center-section');
    if (centerSec) centerSec.scrollTop = 0;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Mobile X-style auto-hide navigation on scroll (Home, Search, Notifications, Messages)
  (function bindMobileScrollAutoHide() {
    if (window.__spiciScrollAutoHideBound) return;
    window.__spiciScrollAutoHideBound = true;
    let lastY = window.scrollY || 0;
    let ticking = false;
    const AUTO_HIDE_TABS = new Set(['feed', 'search', 'notifications', 'messages']);

    function handleScroll(currentY) {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        if (window.innerWidth >= 768 || state.mode !== 'app' || !AUTO_HIDE_TABS.has(state.appTab)) {
          document.body.classList.remove('mobile-nav-hidden');
          lastY = currentY;
          return;
        }
        const y = Math.max(0, currentY);
        const delta = y - lastY;
        if (y <= 16) {
          document.body.classList.remove('mobile-nav-hidden');
        } else if (delta > 8 && y > 48) {
          document.body.classList.add('mobile-nav-hidden');
        } else if (delta < -8) {
          document.body.classList.remove('mobile-nav-hidden');
        }
        lastY = y;
      });
    }

    window.addEventListener('scroll', () => handleScroll(window.scrollY || 0), { passive: true });
    document.addEventListener('scroll', (e) => {
      const t = e.target;
      if (t && t !== document && t.closest && t.closest('#app-view-messages')) {
        handleScroll(t.scrollTop || 0);
      }
    }, { passive: true, capture: true });
  })();

  // Mobile Home page — Swipe between Spirituality and Science
  (function bindMobileFeedSwipe() {
    if (window.__spiciFeedSwipeBound) return;
    window.__spiciFeedSwipeBound = true;
    let startX = 0;
    let startY = 0;
    let tracking = false;
    const feedEl = document.getElementById('app-view-feed');
    if (!feedEl) return;

    feedEl.addEventListener('touchstart', (e) => {
      if (window.innerWidth >= 768 || state.mode !== 'app' || state.appTab !== 'feed') return;
      if (!e.touches || e.touches.length !== 1) return;
      const target = e.target;
      if (target && target.closest && target.closest('#feed-topic-pills-bar, [data-filter-topic], #feed-auth-quick-actions, .realm-pill, #feed-status-row, #mobile-app-bar, input, textarea, select')) return;
      const pillsBar = document.getElementById('feed-topic-pills-bar');
      if (pillsBar && e.touches[0].clientY <= pillsBar.getBoundingClientRect().bottom) return;
      const mobileBar = document.getElementById('mobile-app-bar');
      if (mobileBar && !mobileBar.classList.contains('hidden') && e.touches[0].clientY >= mobileBar.getBoundingClientRect().top) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      tracking = true;
    }, { passive: true });

    feedEl.addEventListener('touchend', (e) => {
      if (!tracking) return;
      tracking = false;
      if (!e.changedTouches || e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - startX;
      const dy = e.changedTouches[0].clientY - startY;
      if (Math.abs(dx) > 65 && Math.abs(dy) < 48 && Math.abs(dx) > Math.abs(dy) * 1.75) {
        if (dx < -65 && state.activeRealm !== 'Science') {
          enterRealm('Science');
        } else if (dx > 65 && state.activeRealm !== 'Spirituality') {
          enterRealm('Spirituality');
        }
      }
    }, { passive: true });
  })();

  function switchMode(mode, sub) {
    const drawer = document.getElementById('mobile-nav-drawer');
    if (drawer) drawer.classList.add('hidden');
    if (mode === 'website' && sub) {
      if (sub === 'home') { window.location.href = '/site/'; return; }
      state.mode = 'website';
      state.webPage = 'signin';
      if (sub === 'signin' && window.location.hash !== '#signin') {
        window.location.hash = '#signin';
      }
    } else if (mode === 'app') {
      if ((sub === 'dashboard' || sub === 'messages') && !getCurrentUser()) {
        switchMode('website', 'signin');
        return;
      }
      state.mode = 'app';
      state.appViewState = 'workspace';
      if (sub) state.appTab = sub;
      if (PAGE_KIND !== 'home') { saveState(); window.location.href = '/'; return; }
    } else {
      state.mode = mode;
    }
    saveState();
    pushNavHistory();
    renderAll();
    document.body.classList.remove('mobile-nav-hidden');
    const centerSec = document.getElementById('app-center-section');
    if (centerSec) centerSec.scrollTop = 0;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Mobile X-style auto-hide navigation on scroll (Home, Search, Notifications, Messages)
  (function bindMobileScrollAutoHide() {
    if (window.__spiciScrollAutoHideBound) return;
    window.__spiciScrollAutoHideBound = true;
    let lastY = window.scrollY || 0;
    let ticking = false;
    const AUTO_HIDE_TABS = new Set(['feed', 'search', 'notifications', 'messages']);

    function handleScroll(currentY) {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        if (window.innerWidth >= 768 || state.mode !== 'app' || !AUTO_HIDE_TABS.has(state.appTab)) {
          document.body.classList.remove('mobile-nav-hidden');
          lastY = currentY;
          return;
        }
        const y = Math.max(0, currentY);
        const delta = y - lastY;
        if (y <= 16) {
          document.body.classList.remove('mobile-nav-hidden');
        } else if (delta > 8 && y > 48) {
          document.body.classList.add('mobile-nav-hidden');
        } else if (delta < -8) {
          document.body.classList.remove('mobile-nav-hidden');
        }
        lastY = y;
      });
    }

    window.addEventListener('scroll', () => handleScroll(window.scrollY || 0), { passive: true });
    document.addEventListener('scroll', (e) => {
      const t = e.target;
      if (t && t !== document && t.closest && t.closest('#app-view-messages')) {
        handleScroll(t.scrollTop || 0);
      }
    }, { passive: true, capture: true });
  })();

  // Mobile Home page — Swipe between Spirituality and Science
  (function bindMobileFeedSwipe() {
    if (window.__spiciFeedSwipeBound) return;
    window.__spiciFeedSwipeBound = true;
    let startX = 0;
    let startY = 0;
    let tracking = false;
    const feedEl = document.getElementById('app-view-feed');
    if (!feedEl) return;

    feedEl.addEventListener('touchstart', (e) => {
      if (window.innerWidth >= 768 || state.mode !== 'app' || state.appTab !== 'feed') return;
      if (!e.touches || e.touches.length !== 1) return;
      const target = e.target;
      if (target && target.closest && target.closest('#feed-topic-pills-bar, [data-filter-topic], #feed-auth-quick-actions, .realm-pill, #feed-status-row, #mobile-app-bar, input, textarea, select')) return;
      const pillsBar = document.getElementById('feed-topic-pills-bar');
      if (pillsBar && e.touches[0].clientY <= pillsBar.getBoundingClientRect().bottom) return;
      const mobileBar = document.getElementById('mobile-app-bar');
      if (mobileBar && !mobileBar.classList.contains('hidden') && e.touches[0].clientY >= mobileBar.getBoundingClientRect().top) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      tracking = true;
    }, { passive: true });

    feedEl.addEventListener('touchend', (e) => {
      if (!tracking) return;
      tracking = false;
      if (!e.changedTouches || e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - startX;
      const dy = e.changedTouches[0].clientY - startY;
      if (Math.abs(dx) > 65 && Math.abs(dy) < 48 && Math.abs(dx) > Math.abs(dy) * 1.75) {
        if (dx < -65 && state.activeRealm !== 'Science') {
          enterRealm('Science');
        } else if (dx > 65 && state.activeRealm !== 'Spirituality') {
          enterRealm('Spirituality');
        }
      }
    }, { passive: true });
  })();

  const SPIRITUALITY_REALM_TOPICS = new Set(['spirituality', 'meditation', 'philosophy', 'consciousness']);
  const SCIENCE_REALM_TOPICS = new Set(['science', 'neuroscience', 'physics', 'cosmos', 'habits']);

  function deriveRealmFromTopic(topic, fallbackRealm = 'Spirituality') {
    const topicLow = String(topic || '').trim().toLowerCase();
    if (SPIRITUALITY_REALM_TOPICS.has(topicLow)) return 'spirituality';
    if (SCIENCE_REALM_TOPICS.has(topicLow)) return 'science';
    const fb = String(fallbackRealm || '').trim().toLowerCase();
    return fb === 'science' || fb.includes('science') ? 'science' : 'spirituality';
  }

  function matchesRealm(category, post = null) {
    if (state.activeRealm === 'All') return true;
    const realmLow = state.activeRealm.toLowerCase();
    const postRealmLow = String((post && post.realm) || category || '').trim().toLowerCase();
    if (postRealmLow === 'spirituality' || postRealmLow === 'science') {
      return postRealmLow === realmLow;
    }
    const topicLow = String((post && post.topic) || '').trim().toLowerCase();
    if (topicLow) {
      if (realmLow === 'spirituality') return SPIRITUALITY_REALM_TOPICS.has(topicLow);
      if (realmLow === 'science') return SCIENCE_REALM_TOPICS.has(topicLow);
    }
    return false;
  }

  function isPostVisible(post) {
    return !state.mutedUsers.includes(post.authorId) && !state.blockedUsers.includes(post.authorId);
  }

  // ---------- RENDERING ----------
  function applyTheme() {
    const appSet = (state.spiciSettings && state.spiciSettings.appearance) || {};
    let storedTheme = '';
    try {
      storedTheme = localStorage.getItem('spici_theme') || '';
    } catch { }
    const mode = appSet.theme || storedTheme || 'light';
    let useDark = true;
    if (mode === 'light') useDark = false;
    else if (mode === 'system' && window.matchMedia) {
      useDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    state.theme = useDark ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', state.theme);
    document.documentElement.classList.toggle('dark', useDark);
    const toggleIcon = document.getElementById('spici-theme-toggle-icon');
    if (toggleIcon) toggleIcon.textContent = useDark ? '☀️' : '🌙';
    document.documentElement.classList.toggle('reduce-motion', Boolean(appSet.reduceMotion));
    const accent = appSet.accentColor === 'black' ? 'black' : 'blue';
    document.documentElement.classList.toggle('spici-accent-blue', accent === 'blue');
    document.documentElement.classList.toggle('spici-accent-black', accent === 'black');
  }

  (function bindThemeToggle() {
    const btn = document.getElementById('spici-theme-toggle');
    if (!btn || btn.dataset.bound === '1') return;
    btn.dataset.bound = '1';
    btn.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
      const next = current === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem('spici_theme', next); } catch { }
      if (state.spiciSettings && state.spiciSettings.appearance) {
        state.spiciSettings.appearance.theme = next;
      }
      applyTheme();
    });
  })();

  function renderHeader() {
    applyTheme();
    const me = getCurrentUser();
    const hAvatar = document.getElementById('header-user-avatar');
    const hName = document.getElementById('header-user-name');
    const mAvatar = document.getElementById('mobile-header-avatar');
    if (mAvatar) {
      mAvatar.innerHTML = me
        ? renderAvatarHTML(me, 'h-8 w-8 text-xs')
        : '<i data-lucide="user" class="h-4 w-4"></i>';
    }
    if (hAvatar) {
      if (me) {
        hAvatar.className = 'inline-flex shrink-0 items-center';
        hAvatar.innerHTML = renderAvatarHTML(me, 'h-5 w-5 text-[10px]');
      } else {
        hAvatar.className = 'hidden';
        hAvatar.innerHTML = '';
      }
    }
    if (hName) hName.textContent = me ? '@' + me.username : 'Login';
    const headerUserBtn = document.getElementById('header-user-btn');
    if (headerUserBtn) {
      headerUserBtn.classList.toggle('hidden', state.mode === 'website' && state.webPage === 'signin');
    }

    // Unread notifications badge & mobile Home header Sign In / spacer state
    const mSignInBtn = document.getElementById('mobile-header-signin-btn');
    if (mSignInBtn) mSignInBtn.classList.toggle('hidden', Boolean(me));
    const mSpacer = document.getElementById('mobile-header-spacer');
    if (mSpacer) mSpacer.classList.toggle('hidden', !me);
    const myNotifs = me ? state.notifications.filter((n) => n.userId === me.id && !n.read) : [];
    let dailyUnseen = false;
    try {
      dailyUnseen = localStorage.getItem('spici_notif_seen_ist') !== getDateKeyOffset(0);
    } catch { }
    const showNotifDot = Boolean(me) && (myNotifs.length > 0 || dailyUnseen);
    document.querySelectorAll('.notif-unread-dot').forEach((dot) => {
      dot.classList.toggle('hidden', !showNotifDot);
    });

    // Founder Admin sidebar visibility
    const isFounder = me && (me.role === 'founder' || me.role === 'owner');
    const adminBtn = document.getElementById('sidebar-admin-tab-btn');
    if (adminBtn) {
      adminBtn.classList.toggle('hidden', !isFounder);
      const repBadge = document.getElementById('admin-reports-badge');
      if (repBadge) repBadge.textContent = String(state.reportedPosts.length + state.queries.filter((q) => !q.answer).length);
    }

    const body = document.getElementById('app-body');
    if (body) {
      body.classList.remove('canvas-bg', 'realm-spirit-bg', 'realm-science-bg', 'spici-bot-mobile-lock');
      const isBotTabActive = state.mode === 'app' && state.appViewState === 'workspace' && state.appTab === 'bot';
      const isReelsTabActive = state.mode === 'app' && state.appViewState === 'workspace' && state.appTab === 'reels';
      body.classList.toggle('spici-reels-fullscreen', isReelsTabActive);
      if (isBotTabActive && typeof syncAgentVisualViewport === 'function') syncAgentVisualViewport();
      if (state.mode === 'app' && state.appViewState === 'workspace' && state.activeRealm === 'Spirituality') {
        body.classList.add('realm-spirit-bg');
      } else if (state.mode === 'app' && state.appViewState === 'workspace' && state.activeRealm === 'Science') {
        body.classList.add('realm-science-bg');
      } else {
        body.classList.add('canvas-bg');
      }
    }

    const currentWebPage = PAGE_KIND === 'home' ? state.webPage : PAGE_KIND;
    document.querySelectorAll('.web-nav-btn').forEach((btn) => {
      const active = state.mode === 'website' && btn.dataset.webPage === currentWebPage;
      btn.classList.toggle('text-white', active);
      btn.classList.toggle('bg-white/10', active);
      btn.classList.toggle('text-slate-400', !active);
    });

    // Language buttons
    document.querySelectorAll('.lang-btn').forEach((btn) => {
      const active = btn.dataset.lang === state.lang;
      btn.className = active
        ? 'lang-btn rounded-full bg-amber-400 px-2.5 py-0.5 font-bold text-slate-950'
        : 'lang-btn rounded-full px-2.5 py-0.5 font-medium text-slate-400 hover:text-white';
    });
    const msgText = FOUNDER_MESSAGES[state.lang] || FOUNDER_MESSAGES.en;
    const fh = document.getElementById('founder-msg-home');
    const fa = document.getElementById('founder-msg-about');
    if (fh) fh.textContent = msgText;
    if (fa) fa.textContent = msgText;

    const siteHeader = document.getElementById('site-main-header');
    const webShell = document.getElementById('website-shell');
    const appShell = document.getElementById('app-shell');
    const mobileBar = document.getElementById('mobile-app-bar');
    const mobileCreateFab = document.getElementById('mobile-create-fab');
    const workspace = document.getElementById('app-workspace');
    if (!webShell || !appShell) return;

    const isWorkspaceActive = state.mode === 'app';
    if (siteHeader) siteHeader.classList.toggle('hidden', isWorkspaceActive || state.webPage === 'signin');

    if (state.mode === 'website') {
      webShell.classList.remove('hidden');
      appShell.classList.add('hidden');
      if (mobileBar) mobileBar.classList.add('hidden');
      if (mobileCreateFab) mobileCreateFab.classList.add('hidden');
      document.querySelectorAll('.web-page').forEach((p) => p.classList.add('hidden'));
      const activePage = document.getElementById(`page-${state.webPage}`);
      if (activePage) activePage.classList.remove('hidden');
    } else {
      webShell.classList.add('hidden');
      appShell.classList.remove('hidden');
      if (workspace) workspace.classList.remove('hidden');
      state.appViewState = 'workspace';
      if (state.activeRealm !== 'Science') state.activeRealm = 'Spirituality';
      if (state.appTab === 'explore') { state.appTab = 'search'; state.searchTab = 'explore'; }
      if (state.appTab === 'reels') { state.appTab = 'feed'; }
      if (mobileCreateFab) mobileCreateFab.classList.toggle('hidden', state.appTab !== 'feed');
      document.querySelectorAll('.app-view').forEach((v) => v.classList.add('hidden'));
      const activeView = document.getElementById(`app-view-${state.appTab}`);
      if (activeView) activeView.classList.remove('hidden');

      const isBotTab = state.appTab === 'bot';
      const isMessagesTab = state.appTab === 'messages';
      const hideMobileBar = isMessagesTab && state.messagesMobileChatOpen;
      if (mobileBar) mobileBar.classList.toggle('hidden', hideMobileBar);
      appShell.classList.remove('spici-desktop-fullcanvas');
      appShell.classList.toggle('pb-24', !hideMobileBar);
      appShell.classList.toggle('pb-3', hideMobileBar);
      const centerSec = document.getElementById('app-center-section');
      if (centerSec) {
        centerSec.classList.toggle('lg:px-6', !(isBotTab || isMessagesTab));
        centerSec.classList.toggle('lg:py-5', !(isBotTab || isMessagesTab));
      }
      if (state.appTab !== 'reels') {
        const activeReelVid = document.getElementById('active-reel-video');
        if (activeReelVid && !activeReelVid.paused) {
          try { activeReelVid.pause(); } catch { }
        }
      }
      const wsGrid = document.getElementById('app-workspace-grid');
      const leftRail = document.getElementById('app-left-rail');
      const rightRail = document.getElementById('app-right-rail');
      if (wsGrid) {
        wsGrid.className = (isBotTab || isMessagesTab)
          ? 'grid grid-cols-1 md:grid-cols-[72px_minmax(0,1fr)] xl:grid-cols-[240px_minmax(0,1fr)] items-start'
          : 'grid grid-cols-1 md:grid-cols-[72px_minmax(0,1fr)] lg:grid-cols-[72px_minmax(0,1fr)_320px] xl:grid-cols-[240px_minmax(0,1fr)_320px] items-start';
      }
      if (leftRail) leftRail.classList.remove('md:hidden');
      if (rightRail) rightRail.classList.toggle('lg:hidden', isBotTab || isMessagesTab);

      document.querySelectorAll('.app-nav-btn').forEach((btn) => {
        const active = btn.dataset.appTab === state.appTab;
        btn.classList.remove('bg-white/10', 'text-amber-300', 'text-cyan-300', 'text-slate-400', 'text-[#0F1419]', 'text-[#536471]', 'font-bold');
        if (active) {
          btn.setAttribute('aria-current', 'page');
          btn.classList.add('text-[#0F1419]', 'font-bold');
        } else {
          btn.removeAttribute('aria-current');
          btn.classList.add('text-[#536471]');
        }
      });

      document.querySelectorAll('.realm-pill').forEach((pill) => {
        const r = pill.dataset.switchRealm;
        const active = r === state.activeRealm;
        pill.className = 'realm-pill relative flex items-center justify-center py-3 text-sm font-bold transition ' + (
          active ? 'text-white' : 'text-slate-400 hover:text-slate-200'
        );
        const line = pill.querySelector('.realm-underline');
        if (line) line.classList.toggle('hidden', !active);
        const chevron = pill.querySelector('.realm-chevron');
        if (chevron) chevron.classList.toggle('hidden', !active);
      });
    }
  }

  function renderHome() {
    const statM = document.getElementById('home-stat-mutuals');
    if (!statM) return;
    statM.textContent = String(getMutualCount());
    const statP = document.getElementById('home-stat-posts'); if (statP) statP.textContent = String(state.posts.length);
    const statA = document.getElementById('home-stat-answered'); if (statA) statA.textContent = String(state.answeredQueries.length);

    // Live Featured Community Reflection
    const fp = state.posts.find((p) => p.id === state.featuredPostId) || state.posts[0];
    const fBox = document.getElementById('home-featured-reflection');
    if (fp && fBox) {
      const author = getUserById(fp.authorId) || state.users[0] || { name: 'Member', username: 'member' };
      const totalReacts = (fp.reactions.resonates.length + fp.reactions.insightful.length + fp.reactions.curious.length);
      fBox.innerHTML = `
            <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div class="space-y-1.5 max-w-2xl">
                <div class="flex flex-wrap items-center gap-2 text-[10px] font-bold uppercase tracking-widest">
                  <span class="rounded-full bg-amber-400/15 px-2.5 py-0.5 text-amber-300">Featured Community Reflection</span>
                  <span class="text-slate-400">${esc(fp.category)} • ${esc(fp.mood)} • ${totalReacts} reactions</span>
                </div>
                <p class="text-sm leading-relaxed text-white">"${esc(fp.text)}"</p>
                <p class="text-xs text-slate-400">— <strong class="text-cyan-300">${esc(author.name)}</strong> (@${esc(author.username)})</p>
              </div>
              <button type="button" data-enter-realm="${esc(fp.category)}" class="shrink-0 rounded-full bg-gradient-to-r from-[#F5B041] to-[#22D3EE] px-4 py-2 text-xs font-bold text-slate-950 hover:brightness-110">
                React / Reply in App →
              </button>
            </div>
          `;
    }

    const homeBlogsEl = document.getElementById('home-blogs-preview');
    if (homeBlogsEl) {
      homeBlogsEl.innerHTML = state.blogs
        .slice(0, 3)
        .map(
          (b) => `
            <button type="button" data-open-blog="${esc(b.id)}" class="flex w-full items-center gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-2.5 text-left transition hover:border-amber-300/35">
              <img src="${esc(b.image)}" loading="lazy" alt="${esc(b.title)}" class="h-12 w-16 shrink-0 rounded-xl object-cover" />
              <div class="min-w-0 flex-1">
                <p class="truncate text-xs font-bold text-white">${esc(b.title)}</p>
                <p class="text-[11px] text-slate-400">${esc(b.category)} • ${esc(b.readTime)}</p>
              </div>
            </button>
          `
        )
        .join('');
    }
  }

  function renderBlogs() {
    const grid = document.getElementById('blogs-grid');
    if (!grid) return;
    document.querySelectorAll('.blog-cat-btn').forEach((btn) => {
      const active = btn.dataset.blogCat === state.blogFilter;
      btn.className = active
        ? 'blog-cat-btn rounded-full bg-amber-400 px-3 py-1 text-xs font-bold text-slate-950'
        : 'blog-cat-btn rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-xs font-medium text-slate-300';
    });
    const q = state.blogSearch.trim().toLowerCase();
    const list = state.blogs.filter((b) => (state.blogFilter === 'All' || b.category === state.blogFilter) && (!q || b.title.toLowerCase().includes(q) || b.excerpt.toLowerCase().includes(q)));
    grid.innerHTML = list.length
      ? list
        .map((b) => {
          const badgeCls = b.category.includes('Science') || b.category.includes('R&D')
            ? 'bg-cyan-400/15 text-cyan-300'
            : 'bg-amber-400/15 text-amber-300';
          return `
              <article class="surface flex flex-col overflow-hidden rounded-3xl transition hover:border-amber-300/35">
                <img src="${esc(b.image)}" loading="lazy" alt="${esc(b.title)}" class="h-40 w-full object-cover" />
                <div class="flex flex-1 flex-col justify-between p-4 space-y-3">
                  <div class="space-y-1.5">
                    <div class="flex items-center justify-between gap-2">
                      <span class="rounded-full px-2.5 py-0.5 text-[10px] font-bold ${badgeCls}">${esc(b.category)}</span>
                      <span class="text-[10px] text-slate-500">${esc(b.readTime)}</span>
                    </div>
                    <h3 class="font-display text-base font-bold text-white">${esc(b.title)}</h3>
                    <p class="text-xs text-slate-400">${esc(b.excerpt)}</p>
                  </div>
                  <div class="flex items-center justify-between border-t border-white/[0.07] pt-2.5 text-[11px]">
                    <span class="text-slate-500">${esc(b.author)} • ${esc(b.date)}</span>
                    <button type="button" data-open-blog="${esc(b.id)}" class="font-bold text-cyan-300 hover:underline">Read →</button>
                  </div>
                </div>
              </article>
            `;
        })
        .join('')
      : `<div class="col-span-full surface-subtle rounded-2xl p-6 text-center text-xs text-slate-400">No matching blogs.</div>`;
  }

  function renderSignInPage() {
    const card = document.getElementById('signin-active-card');
    const forms = document.getElementById('signin-auth-forms');
    if (!card || !forms) return;
    const me = getCurrentUser();
    card.classList.toggle('hidden', !me);
    forms.classList.toggle('hidden', !!me);
    if (me) {
      document.getElementById('signin-active-avatar').innerHTML = renderAvatarHTML(me, 'h-14 w-14 text-xl');
      document.getElementById('signin-active-name').textContent = me.name;
      document.getElementById('signin-active-handle').textContent = '@' + me.username + (me.verified ? ' • Verified ✓' : '');
    }
  }

  function renderQueries() {
    const badgeEl = document.getElementById('queries-count-badge');
    if (!badgeEl) return;
    badgeEl.textContent = String(state.queries.length);
    const submittedQueriesEl = document.getElementById('submitted-queries-list');
    if (submittedQueriesEl) {
      submittedQueriesEl.innerHTML = state.queries
        .map(
          (q) => `
            <div class="rounded-xl border border-white/[0.07] bg-[#060913] p-3 space-y-1">
              <div class="flex justify-between text-xs"><span class="font-bold text-white">${esc(q.name)}</span><span class="text-[10px] ${q.answer ? 'text-emerald-300' : 'text-amber-300'}">${q.answer ? 'Answered' : 'Queued'}</span></div>
              <p class="text-[10px] text-cyan-300">${esc(q.topic)} • ${esc(q.createdAt)}</p>
              <p class="text-xs text-slate-300">${esc(q.message)}</p>
            </div>
          `
        )
        .join('');
    }

    // Community Answered Queries Searchable Archive
    const sq = state.answeredQuerySearch.trim().toLowerCase();
    const filtered = state.answeredQueries.filter((a) => !sq || a.question.toLowerCase().includes(sq) || a.answer.toLowerCase().includes(sq) || a.topic.toLowerCase().includes(sq));
    const answeredArchiveEl = document.getElementById('answered-queries-archive');
    if (answeredArchiveEl) {
      answeredArchiveEl.innerHTML = filtered.length
        ? filtered.map((a) => `
              <div class="rounded-2xl border border-white/[0.08] bg-[#060913] p-4 space-y-1.5">
                <div class="flex items-center justify-between text-[10px]">
                  <span class="font-bold uppercase tracking-wider text-amber-300">${esc(a.topic)}</span>
                  <span class="text-slate-500">${esc(a.answeredAt)}</span>
                </div>
                <p class="text-xs font-bold text-white">Q: ${esc(a.question)}</p>
                <p class="text-xs leading-relaxed text-slate-300">A: ${esc(a.answer)}</p>
              </div>
            `).join('')
        : `<p class="col-span-full text-center text-xs text-slate-500 py-4">No matching answered queries found.</p>`;
    }
  }

  function renderSidebarAccount() {
    const me = getCurrentUser();
    const card = document.getElementById('sidebar-account-card');
    if (!me) {
      card.innerHTML = `<button type="button" data-web-page="signin" class="w-full rounded-full bg-gradient-to-r from-[#F5B041] to-[#22D3EE] py-2 text-xs font-bold text-slate-950">Login / Register</button>`;
      return;
    }
    card.innerHTML = `
          <button type="button" data-open-member="${esc(me.id)}" class="flex w-full items-center gap-2.5 text-left">
            ${renderAvatarHTML(me, 'h-9 w-9 text-xs')}
            <div class="min-w-0 flex-1">
              <p class="flex flex-wrap items-center gap-1.5 text-xs font-bold text-white"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(me.name)}</span> ${renderUserBadgeHTML(me, true)}</p>
              <p class="truncate text-[11px] text-slate-400">@${esc(me.username)}</p>
            </div>
          </button>
          <div class="mt-3 grid grid-cols-2 gap-2 text-center text-xs">
            <div class="rounded-xl bg-[#05070E] py-1.5"><span class="block font-bold text-white">${me.followers.length}</span><span class="text-[10px] text-slate-500">${me.followers.length === 1 ? 'Follower' : 'Followers'}</span></div>
            <div class="rounded-xl bg-[#05070E] py-1.5"><span class="block font-bold text-white">${me.following.length}</span><span class="text-[10px] text-slate-500">Following</span></div>
          </div>
          <button type="button" id="sidebar-logout-btn" class="mt-3 w-full rounded-xl border border-rose-500/30 bg-rose-500/10 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20">Log Out</button>
        `;
  }

  function renderRightRailSuggestions() {
    const me = getCurrentUser();
    const box = document.getElementById('right-rail-suggestions');
    if (!box) return;
    const others = state.users.filter((u) => (!me || u.id !== me.id) && !state.blockedUsers.includes(u.id));
    if (!others.length && !state.users.length) {
      box.innerHTML = '<p class="text-[11px] text-slate-400">Loading members...</p>';
      return;
    }
    box.innerHTML = others.length ? others
      .map((u) => {
        const followsYou = me && me.followers.includes(u.id);
        return `
              <div class="flex items-center justify-between gap-2">
                <button type="button" data-open-member="${esc(u.id)}" class="flex min-w-0 items-center gap-2 text-left">
                  ${renderAvatarHTML(u, 'h-8 w-8 text-[10px]')}
                  <div class="min-w-0">
                    <p class="flex items-center gap-1 text-xs font-bold text-white hover:text-amber-300"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(u.name)}</span> ${renderUserBadgeHTML(u, true)}</p>
                    <p class="min-w-0 truncate text-[10px] text-slate-400">@${esc(u.username)} ${followsYou ? '<span class="text-amber-300">• Follows you</span>' : ''}</p>
                  </div>
                </button>
                ${renderFollowButton(u.id, true)}
              </div>
            `;
      })
      .join('') : '<p class="text-[11px] text-slate-400">Share Spici so other members can join and connect!</p>';
  }

  const activeCommentReplyTargets = {};

  function getReplyTarget(targetType, targetId) {
    return activeCommentReplyTargets[`${targetType}:${targetId}`] || null;
  }

  function setReplyTarget(targetType, targetId, commentId, username) {
    activeCommentReplyTargets[`${targetType}:${targetId}`] = { commentId, username };
  }

  function clearReplyTarget(targetType, targetId) {
    delete activeCommentReplyTargets[`${targetType}:${targetId}`];
  }

  /** Renders a single comment row with Like, Reply, nested replies, and three-dot options menu. */
  function renderCommentItemHTML({ comment, targetType, targetId, ownerId, darkSurface = false, openUp = false }) {
    const me = getCurrentUser();
    const cu = getUserById(comment.authorId) || { id: '', username: 'member', name: 'Member' };
    const isBot = comment.authorId === 'spici_ai';
    const isAdmin = Boolean(me && (me.role === 'founder' || me.role === 'admin' || me.role === 'owner'));
    const canDelete = Boolean(me && (isAdmin || me.id === comment.authorId || me.id === ownerId));
    const likes = Array.isArray(comment.likes) ? comment.likes : [];
    const liked = Boolean(me && likes.includes(me.id));
    const replies = Array.isArray(comment.replies) ? comment.replies : [];
    const timeStr = formatRelativeTime(comment, comment.time || 'Just now');
    const rowTone = isBot
      ? 'rounded-xl border border-cyan-400/25 bg-cyan-400/10 p-2 text-slate-200'
      : (darkSurface ? 'text-slate-200' : 'text-slate-300');
    const posCls = openUp ? 'bottom-full mb-1' : 'top-full mt-1';
    const canEngage = targetType === 'post' || targetType === 'reel';

    const repliesHTML = replies.length ? `
          <div class="mt-2 ml-3 border-l border-white/15 pl-3 space-y-2">
            ${replies.map((rep) => {
      const ru = getUserById(rep.authorId) || { id: '', username: 'member', name: 'Member' };
      const repLikes = Array.isArray(rep.likes) ? rep.likes : [];
      const repLiked = Boolean(me && repLikes.includes(me.id));
      const repTime = formatRelativeTime(rep, rep.time || 'Just now');
      const canDelRep = Boolean(me && (isAdmin || me.id === rep.authorId || me.id === comment.authorId || me.id === ownerId));
      return `
                <div class="flex items-start justify-between gap-2 text-[11.5px] ${darkSurface ? 'text-slate-200' : 'text-slate-300'}">
                  <div class="min-w-0 flex-1 break-words leading-snug">
                    <button type="button" data-open-member="${esc(ru.id)}" class="font-bold text-white hover:text-amber-300">@${esc(ru.username)}</button>
                    ${rep.replyToUsername ? `<span class="ml-1 text-[10.5px] font-semibold text-cyan-300">@${esc(rep.replyToUsername)}</span>` : ''}
                    <span class="ml-1">${esc(rep.text)}</span>
                    <div class="mt-1 flex items-center gap-3 text-[10.5px] text-slate-400">
                      <span>${esc(repTime)}</span>
                      <button type="button" data-like-comment="${esc(comment.id)}" data-reply-id="${esc(rep.id)}" data-comment-target-type="${esc(targetType)}" data-comment-target-id="${esc(targetId)}" class="inline-flex items-center gap-1 font-semibold transition active:scale-90 ${repLiked ? 'text-rose-400' : 'hover:text-white'}" title="Like reply">
                        <i data-lucide="heart" class="h-3 w-3 ${repLiked ? 'fill-rose-400 text-rose-400' : ''}"></i>
                        <span>${repLikes.length || ''}</span>
                      </button>
                      <button type="button" data-reply-comment="${esc(comment.id)}" data-reply-username="${esc(ru.username)}" data-comment-target-type="${esc(targetType)}" data-comment-target-id="${esc(targetId)}" class="font-semibold hover:text-cyan-300 transition">Reply</button>
                    </div>
                  </div>
                  <details class="relative shrink-0 comment-options-menu">
                    <summary class="cursor-pointer list-none rounded-lg p-1 text-slate-400 transition hover:bg-white/10 hover:text-white" title="Reply options" aria-label="Reply options">
                      <i data-lucide="more-horizontal" class="h-3 w-3"></i>
                    </summary>
                    <div class="comment-options-dropdown absolute right-0 ${posCls} w-28 rounded-xl border border-white/15 bg-[#060913] p-1 shadow-2xl z-30 space-y-0.5 text-[11px]">
                      ${(canDelRep && rep.id) ? `
                        <button type="button" data-delete-comment="${esc(comment.id)}" data-reply-id="${esc(rep.id)}" data-comment-target-type="${esc(targetType)}" data-comment-target-id="${esc(targetId)}" class="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left font-semibold text-rose-400 hover:bg-white/10">
                          <i data-lucide="trash-2" class="h-3 w-3 shrink-0"></i><span>Delete</span>
                        </button>
                      ` : ''}
                      <button type="button" data-copy-comment-text="${esc(rep.text || '')}" class="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-slate-300 hover:bg-white/10">
                        <i data-lucide="copy" class="h-3 w-3 shrink-0"></i><span>Copy</span>
                      </button>
                    </div>
                  </details>
                </div>
              `;
    }).join('')}
          </div>
        ` : '';

    return `
          <div class="space-y-1">
            <div class="flex items-start justify-between gap-2 text-xs ${rowTone}">
              <div class="min-w-0 flex-1 break-words leading-snug">
                ${isBot
        ? `<span class="font-bold text-cyan-300">✨ Spici AI</span>`
        : `<button type="button" data-open-member="${esc(cu.id)}" class="font-bold text-white hover:text-amber-300">@${esc(cu.username)}</button>`}
                <span class="ml-1">${esc(comment.text)}</span>
                <div class="mt-1 flex items-center gap-3 text-[10.5px] text-slate-400">
                  <span>${esc(timeStr)}</span>
                  ${canEngage ? `
                    <button type="button" data-like-comment="${esc(comment.id)}" data-comment-target-type="${esc(targetType)}" data-comment-target-id="${esc(targetId)}" class="inline-flex items-center gap-1 font-semibold transition active:scale-90 ${liked ? 'text-rose-400' : 'hover:text-white'}" title="Like comment">
                      <i data-lucide="heart" class="h-3 w-3 ${liked ? 'fill-rose-400 text-rose-400' : ''}"></i>
                      <span>${likes.length || ''}</span>
                    </button>
                    <button type="button" data-reply-comment="${esc(comment.id)}" data-reply-username="${esc(cu.username)}" data-comment-target-type="${esc(targetType)}" data-comment-target-id="${esc(targetId)}" class="font-semibold hover:text-cyan-300 transition">Reply</button>
                  ` : ''}
                </div>
              </div>
              <details class="relative shrink-0 comment-options-menu">
                <summary class="cursor-pointer list-none rounded-lg p-1 text-slate-400 transition hover:bg-white/10 hover:text-white" title="Comment options" aria-label="Comment options">
                  <i data-lucide="more-horizontal" class="h-3.5 w-3.5"></i>
                </summary>
                <div class="comment-options-dropdown absolute right-0 ${posCls} w-32 rounded-xl border border-white/15 bg-[#060913] p-1 shadow-2xl z-30 space-y-0.5 text-[11px]">
                  ${(canDelete && comment.id) ? `
                    <button type="button" data-delete-comment="${esc(comment.id)}" data-comment-target-type="${esc(targetType)}" data-comment-target-id="${esc(targetId)}" class="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left font-semibold text-rose-400 hover:bg-white/10">
                      <i data-lucide="trash-2" class="h-3 w-3 shrink-0"></i><span>Delete</span>
                    </button>
                  ` : ''}
                  <button type="button" data-copy-comment-text="${esc(comment.text || '')}" class="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-slate-300 hover:bg-white/10">
                    <i data-lucide="copy" class="h-3 w-3 shrink-0"></i><span>Copy</span>
                  </button>
                </div>
              </details>
            </div>
            ${repliesHTML}
          </div>
        `;
  }

  let activeVideoViewerCleanup = null;

  function closeFeedVideoViewer() {
    if (typeof activeVideoViewerCleanup === 'function') {
      activeVideoViewerCleanup();
      activeVideoViewerCleanup = null;
    }
  }

  function extractVideoPostTokens(post) {
    const text = String((post && post.text) || '').toLowerCase();
    const tags = text.match(/#[a-z0-9_]+/g) || [];
    const words = text.replace(/#[a-z0-9_]+/g, ' ').split(/[^a-z0-9]+/).filter((w) => w.length > 3);
    return { tags: new Set(tags), words: new Set(words), category: String((post && post.category) || '').toLowerCase() };
  }

  function openFeedVideoViewer(startPostId) {
    closeFeedVideoViewer();
    const allVideos = (state.posts || []).filter((p) => !p.archived && isVideoMediaUrl(p.image) && isPostVisible(p));
    const startPost = allVideos.find((p) => p.id === startPostId) || (state.posts || []).find((p) => p.id === startPostId);
    if (!startPost || !isVideoMediaUrl(startPost.image)) return;

    const baseTokens = extractVideoPostTokens(startPost);
    const others = allVideos
      .filter((p) => p.id !== startPost.id)
      .map((p) => {
        const tok = extractVideoPostTokens(p);
        let score = 0;
        tok.tags.forEach((tg) => { if (baseTokens.tags.has(tg)) score += 3; });
        if (tok.category && tok.category === baseTokens.category) score += 2;
        tok.words.forEach((w) => { if (baseTokens.words.has(w)) score += 1; });
        return { post: p, score, ts: parseItemTimestamp(p) };
      })
      .sort((a, b) => (b.score - a.score) || (b.ts - a.ts))
      .map((x) => x.post);

    const slides = [startPost, ...others];
    const savedScrollY = window.scrollY || window.pageYOffset || 0;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    let viewerMuted = false;
    const overlay = document.createElement('div');
    overlay.id = 'spici-video-viewer';
    overlay.setAttribute('style', 'position:fixed;inset:0;height:100dvh;background:#000;z-index:9999;');

    const track = document.createElement('div');
    track.setAttribute('style', 'height:100dvh;width:100%;overflow-y:scroll;scroll-snap-type:y mandatory;-webkit-overflow-scrolling:touch;');

    track.innerHTML = slides.map((p, idx) => {
      const author = getUserById(p.authorId) || { name: 'Member', username: 'member' };
      const likesCount = Array.isArray(p.reactions && p.reactions.resonates) ? p.reactions.resonates.length : 0;
      const commentsCount = (p.comments || []).reduce((acc, c) => acc + 1 + (Array.isArray(c && c.replies) ? c.replies.length : 0), 0);
      return `
            <div class="spici-vv-slide relative w-full bg-black flex items-center justify-center" data-vv-idx="${idx}" style="height:100dvh;scroll-snap-align:start;">
              <video src="${esc(p.image)}" playsinline loop preload="${idx === 0 ? 'auto' : 'metadata'}" class="h-full w-full bg-black" style="object-fit:contain;"></video>
              <button type="button" data-vv-close aria-label="Close video viewer" class="absolute left-4 top-4 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-xl font-bold text-white backdrop-blur-md hover:bg-black/80">&times;</button>
              <button type="button" data-vv-mute aria-label="Toggle mute" class="absolute right-4 top-4 z-20 flex h-10 items-center gap-1.5 rounded-full bg-black/60 px-3 text-xs font-semibold text-white backdrop-blur-md hover:bg-black/80">${viewerMuted ? 'Muted' : 'Sound'}</button>
              <div class="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/85 via-black/45 to-transparent p-5 pb-7 text-white">
                <p class="text-sm font-bold">${esc(author.name)} <span class="font-normal text-slate-300">@${esc(author.username)}</span></p>
                ${p.text ? `<p class="mt-1 text-xs leading-relaxed text-slate-100 line-clamp-3">${esc(p.text)}</p>` : ''}
                <div class="mt-2 flex items-center gap-4 text-xs font-semibold text-slate-200">
                  <span>♥ ${likesCount}</span>
                  <span>💬 ${commentsCount}</span>
                </div>
              </div>
            </div>
          `;
    }).join('');

    overlay.appendChild(track);
    document.body.appendChild(overlay);

    const videos = Array.from(track.querySelectorAll('video'));
    const updateMuteLabels = () => {
      videos.forEach((v) => { v.muted = viewerMuted; });
      track.querySelectorAll('[data-vv-mute]').forEach((btn) => {
        btn.textContent = viewerMuted ? 'Muted' : 'Sound';
      });
    };

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        const vid = entry.target.querySelector('video');
        if (!vid) return;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
          vid.muted = viewerMuted;
          vid.play().catch(() => {
            viewerMuted = true;
            updateMuteLabels();
            vid.play().catch(() => { });
          });
        } else {
          vid.pause();
        }
      });
    }, { root: track, threshold: 0.65 });

    track.querySelectorAll('.spici-vv-slide').forEach((slide) => observer.observe(slide));

    const onClick = (e) => {
      if (e.target.closest('[data-vv-close]')) {
        closeFeedVideoViewer();
        return;
      }
      if (e.target.closest('[data-vv-mute]')) {
        viewerMuted = !viewerMuted;
        updateMuteLabels();
        return;
      }
      const vid = e.target.closest('video');
      if (vid) {
        if (vid.paused) vid.play().catch(() => { });
        else vid.pause();
      }
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') closeFeedVideoViewer();
    };

    overlay.addEventListener('click', onClick);
    document.addEventListener('keydown', onKeyDown);

    activeVideoViewerCleanup = () => {
      observer.disconnect();
      overlay.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKeyDown);
      videos.forEach((v) => { try { v.pause(); } catch { } });
      overlay.remove();
      document.body.style.overflow = prevOverflow;
      window.scrollTo(0, savedScrollY);
    };
  }

  function formatCompactCount(n) {
    const num = Number(n || 0);
    if (num >= 1000000) return (num / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (num >= 1000) return (num / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
    return String(num);
  }

  const pendingViewIds = new Set();
  let viewBatchTimer = null;
  const viewHoldTimers = new Map();
  let postViewsObserver = null;

  function getViewedPostsSet() {
    try {
      const raw = sessionStorage.getItem('spici_viewed_posts');
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr : []);
    } catch {
      return new Set();
    }
  }

  function markPostViewedLocally(postId) {
    try {
      const s = getViewedPostsSet();
      s.add(postId);
      sessionStorage.setItem('spici_viewed_posts', JSON.stringify([...s].slice(-500)));
    } catch { }
    const p = (state.posts || []).find((x) => x.id === postId);
    if (p) {
      p.viewsCount = Number(p.viewsCount || 0) + 1;
      document.querySelectorAll(`[data-post-views-count="${postId}"]`).forEach((el) => {
        el.textContent = formatCompactCount(p.viewsCount);
      });
    }
  }

  function flushPendingPostViews() {
    if (viewBatchTimer) { clearTimeout(viewBatchTimer); viewBatchTimer = null; }
    const ids = [...pendingViewIds];
    pendingViewIds.clear();
    if (!ids.length) return;
    fetch('/api/posts/views', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids })
    }).catch(() => { });
  }

  function observeVisiblePostViews() {
    if (typeof IntersectionObserver === 'undefined') return;
    if (!postViewsObserver) {
      postViewsObserver = new IntersectionObserver((entries) => {
        const viewed = getViewedPostsSet();
        for (const entry of entries) {
          const pid = entry.target && entry.target.dataset ? entry.target.dataset.viewPostId : '';
          if (!pid) continue;
          if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
            if (viewed.has(pid) || viewHoldTimers.has(pid)) continue;
            const tid = setTimeout(() => {
              viewHoldTimers.delete(pid);
              if (getViewedPostsSet().has(pid)) return;
              markPostViewedLocally(pid);
              pendingViewIds.add(pid);
              if (viewBatchTimer) clearTimeout(viewBatchTimer);
              viewBatchTimer = setTimeout(flushPendingPostViews, 600);
            }, 1000);
            viewHoldTimers.set(pid, tid);
          } else if (viewHoldTimers.has(pid)) {
            clearTimeout(viewHoldTimers.get(pid));
            viewHoldTimers.delete(pid);
          }
        }
      }, { threshold: 0.5 });
    } else {
      postViewsObserver.disconnect();
    }
    const viewed = getViewedPostsSet();
    document.querySelectorAll('[data-view-post-id]').forEach((el) => {
      const pid = el.dataset.viewPostId;
      if (pid && !viewed.has(pid)) postViewsObserver.observe(el);
    });
  }

  function buildPostCardHTML(post, options = {}) {
    const me = getCurrentUser();
    const author = getUserById(post.authorId) || { id: 'x', name: 'Member', username: 'member', avatarColor: 'from-slate-500 to-slate-400' };
    if (!post.reactions) post.reactions = { resonates: [], insightful: [], curious: [] };
    if (!Array.isArray(post.repostedBy)) post.repostedBy = [];
    const rRes = me && post.reactions.resonates.includes(me.id);
    const saved = me && post.savedBy.includes(me.id);
    const reposted = me && post.repostedBy.includes(me.id);
    const isOwn = me && me.id === post.authorId;
    const isSci = String(post.category).includes('Science') && !String(post.category).includes('Spirituality');
    const badgeTone = isSci ? 'bg-cyan-400/15 text-cyan-300' : 'bg-amber-400/15 text-amber-300';
    const timelineLabel = formatRelativeTime(post, post.createdAt || 'Just now');
    const replyTarget = getReplyTarget('post', post.id);
    const totalCommentCount = (post.comments || []).reduce((acc, c) => acc + 1 + (Array.isArray(c && c.replies) ? c.replies.length : 0), 0);

    return `
          <article class="spici-x-post-row relative" data-post-id="${esc(post.id)}" data-view-post-id="${esc(post.id)}">
            <button type="button" data-open-member="${esc(author.id)}" class="shrink-0 self-start">
              ${renderAvatarHTML(author, 'h-10 w-10 text-xs')}
            </button>
            <div class="min-w-0 flex-1">
              ${options.repostedByUsername ? `
                <div class="mb-1 flex items-center gap-1.5 text-[12px] font-semibold text-[#536471]">
                  <i data-lucide="repeat-2" class="h-3.5 w-3.5"></i>
                  <span>Reposted by @${esc(options.repostedByUsername)}</span>
                </div>
              ` : ''}
              <div class="flex items-start justify-between gap-2 min-w-0">
                <button type="button" data-open-member="${esc(author.id)}" class="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-left">
                  <span class="text-[14px] sm:text-[15px] font-bold leading-tight text-[#0F1419] break-words">${esc(author.name)}</span>
                  ${renderUserBadgeHTML(author, true)}
                  <span class="text-[12.5px] sm:text-[13px] leading-tight text-[#536471] break-all">@${esc(author.username)} · ${esc(timelineLabel)}</span>
                </button>
                <div class="flex shrink-0 ml-auto items-center gap-1">
                  ${isOwn
        ? `<details class="relative">
                         <summary class="cursor-pointer list-none rounded-full p-1 text-[#536471] hover:bg-[#EFF3F4] hover:text-[#0F1419]" title="Post Options" aria-label="Post Options"><i data-lucide="more-vertical" class="h-4 w-4"></i></summary>
                         <div class="absolute right-0 mt-1 w-44 rounded-2xl border border-[#EFF3F4] bg-white p-1.5 shadow-xl z-20 space-y-1 text-xs">
                         <button type="button" data-pin-post="${esc(post.id)}" class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-amber-300 hover:bg-white/5"><i data-lucide="${post.pinned ? 'pin-off' : 'pin'}" class="h-3.5 w-3.5"></i><span>${post.pinned ? 'Unpin Q&amp;A' : 'Pin Q&amp;A'}</span></button>
                         <button type="button" data-edit-post="${esc(post.id)}" class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-cyan-300 hover:bg-white/5"><i data-lucide="pencil" class="h-3.5 w-3.5"></i><span>Edit Q&amp;A</span></button>
                         <button type="button" data-archive-post="${esc(post.id)}" class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-amber-300 hover:bg-white/5"><i data-lucide="${post.archived ? 'archive-restore' : 'archive'}" class="h-3.5 w-3.5"></i><span>${post.archived ? 'Unarchive Q&amp;A' : 'Archive Q&amp;A'}</span></button>
                         <button type="button" data-delete-post="${esc(post.id)}" class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-rose-300 hover:bg-white/5"><i data-lucide="trash-2" class="h-3.5 w-3.5"></i><span>Delete Q&amp;A</span></button>
                       </div>
                     </details>`
        : `<details class="relative">
                       <summary class="cursor-pointer list-none rounded-lg p-1 text-slate-400 hover:bg-white/5 hover:text-white" title="Safety Options"><i data-lucide="more-horizontal" class="h-4 w-4"></i></summary>
                       <div class="absolute right-0 mt-1 w-36 rounded-2xl border border-white/15 bg-[#060913] p-1.5 shadow-2xl z-20 space-y-1 text-xs">
                         <button type="button" data-report-post="${esc(post.id)}" class="block w-full rounded-lg px-2.5 py-1.5 text-left text-amber-300 hover:bg-white/5">Report Post</button>
                         <button type="button" data-mute-user="${esc(author.id)}" class="block w-full rounded-lg px-2.5 py-1.5 text-left text-slate-300 hover:bg-white/5">Mute @${esc(author.username)}</button>
                         <button type="button" data-block-user="${esc(author.id)}" class="block w-full rounded-lg px-2.5 py-1.5 text-left text-rose-300 hover:bg-white/5">Block Account</button>
                       </div>
                     </details>`}
              </div>
            </div>

            <div class="pt-1 pb-2 space-y-2">
              ${(() => {
        const summaryText = String(post.plainSummary || '').trim();
        const postFirstLine = (String(post.text || '').split(/\r?\n/).find((l) => l.trim().length > 0) || '').trim();
        const showPlainSummary = Boolean(summaryText && summaryText !== postFirstLine);
        return `
                  <div class="flex flex-wrap items-center gap-1.5 text-[10px]">
                    ${post.pinned ? `<span class="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2 py-0.5 font-bold text-amber-300"><i data-lucide="pin" class="h-2.5 w-2.5"></i>Pinned</span>` : ''}
                    <span class="rounded-full px-2.5 py-0.5 font-bold ${badgeTone}">${esc(post.category)}</span>
                    <span class="rounded-full bg-white/[0.06] px-2.5 py-0.5 text-slate-300">${esc(post.mood)}</span>
                    ${post.sourceUrl ? `<a href="${esc(post.sourceUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-400/10 px-2.5 py-0.5 font-bold text-emerald-300 hover:underline">🔗 Source Attached</a>` : ''}
                    ${showPlainSummary ? `<button type="button" data-toggle-summary="${esc(post.id)}" class="spici-chip-sm spici-summary-pill rounded-full border border-cyan-400/30 bg-cyan-400/10 font-semibold text-cyan-300">Plain-English Summary</button>` : ''}
                  </div>
                  <div class="spici-post-content">${formatPostContentNotepad(post.text, post)}</div>
                  ${showPlainSummary ? `<div id="summary-box-${esc(post.id)}" class="hidden rounded-xl border border-cyan-400/25 bg-cyan-400/10 p-2.5 text-xs text-slate-200"><strong class="text-cyan-300">Plain-English:</strong> ${esc(post.plainSummary)}</div>` : ''}
                `;
      })()}
            </div>

            ${post.image
        ? (isVideoMediaUrl(post.image)
          ? `<div class="relative cursor-pointer bg-black group" data-open-video-viewer="${esc(post.id)}">
                       <video src="${esc(post.image)}" playsinline muted preload="metadata" class="max-h-96 w-full bg-black object-cover pointer-events-none"></video>
                       <span class="pointer-events-none absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-sm"><i data-lucide="maximize-2" class="h-3 w-3"></i> Watch</span>
                     </div>`
          : `<img src="${esc(post.image)}" loading="lazy" alt="Post visual" class="max-h-96 w-full object-cover" />`)
        : ''}

            <!-- Actions: Like, Comment, Repost, Share Link, Save -->
            <div class="flex items-center justify-between gap-2 border-t border-white/[0.06] px-4 py-2.5 text-xs">
              <div class="flex items-center gap-4">
                <button type="button" data-react-post="${esc(post.id)}" data-react-type="resonates" class="inline-flex items-center gap-1.5 font-semibold transition active:scale-90 ${rRes ? 'text-rose-400' : 'text-slate-300 hover:text-white'}" title="Like">
                  <i data-lucide="heart" class="h-4 w-4 ${rRes ? 'fill-rose-400 text-rose-400' : ''}"></i>
                  <span>${post.reactions.resonates.length}</span>
                </button>
                <button type="button" data-focus-post-comment="${esc(post.id)}" class="inline-flex items-center gap-1.5 font-semibold text-slate-300 transition active:scale-90 hover:text-white" title="Comment">
                  <i data-lucide="message-circle" class="h-4 w-4"></i>
                  <span>${totalCommentCount}</span>
                </button>
                <span class="inline-flex items-center gap-1.5 font-semibold text-slate-400" title="Views">
                  <i data-lucide="eye" class="h-4 w-4"></i>
                  <span data-post-views-count="${esc(post.id)}">${esc(formatCompactCount(Number(post.viewsCount || 0)))}</span>
                </span>
                <button type="button" data-repost-post="${esc(post.id)}" class="inline-flex items-center gap-1.5 font-semibold transition active:scale-90 ${reposted ? 'text-emerald-400' : 'text-slate-300 hover:text-white'}" title="${reposted ? 'Reposted' : 'Repost'}">
                  <i data-lucide="repeat-2" class="h-4 w-4 ${reposted ? 'text-emerald-400' : ''}"></i>
                  <span>${post.repostedBy.length}</span>
                </button>
                <button type="button" data-share-post="${esc(post.id)}" class="inline-flex items-center gap-1.5 font-semibold text-slate-300 transition active:scale-90 hover:text-white" title="Share">
                  <i data-lucide="share-2" class="h-4 w-4"></i>
                  <span class="hidden sm:inline">Share</span>
                </button>
              </div>
              <button type="button" data-save-post="${esc(post.id)}" class="inline-flex items-center gap-1 font-semibold transition active:scale-90 ${saved ? 'text-amber-300' : 'text-slate-300 hover:text-white'}" title="${saved ? 'Saved' : 'Save'}">
                <i data-lucide="bookmark" class="h-4 w-4 ${saved ? 'fill-amber-300 text-amber-300' : ''}"></i>
              </button>
            </div>

            <div class="spici-post-answers border-t border-white/[0.05] bg-black/20 px-4 py-2.5 space-y-2.5">
              ${(post.comments || []).map((c, idx) => renderCommentItemHTML({
          comment: c,
          targetType: 'post',
          targetId: post.id,
          ownerId: post.authorId,
          darkSurface: false,
          openUp: (post.comments || []).length > 1 && idx === post.comments.length - 1
        })).join('')}
              ${replyTarget ? `
                <div class="flex items-center justify-between gap-2 rounded-xl border border-cyan-400/30 bg-cyan-400/10 px-3 py-1 text-[11px] text-cyan-200">
                  <span>Replying to <strong>@${esc(replyTarget.username)}</strong></span>
                  <button type="button" data-cancel-reply="post:${esc(post.id)}" class="font-bold text-slate-300 hover:text-white" aria-label="Cancel reply">&times;</button>
                </div>
              ` : ''}
              <div class="comment-form-wrap ${(Array.isArray(state.openCommentPostIds) && state.openCommentPostIds.includes(post.id)) || replyTarget ? '' : 'hidden'}">
                <form class="comment-form flex gap-2" data-comment-post="${esc(post.id)}" autocomplete="off">
                  <input type="text" autocomplete="off" aria-autocomplete="none" placeholder="${replyTarget ? `Reply to @${esc(replyTarget.username)}...` : 'Add a comment...'}" class="min-w-0 flex-1 rounded-full border border-white/10 bg-[#05070E] px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none" />
                  <button type="submit" disabled class="comment-submit-btn shrink-0 rounded-full bg-white/10 px-3.5 py-1 text-[11px] font-bold text-slate-400 opacity-50 cursor-not-allowed transition enabled:text-white enabled:opacity-100 enabled:cursor-pointer enabled:hover:bg-cyan-400 enabled:hover:text-slate-950">${replyTarget ? 'Reply' : 'Post'}</button>
                </form>
              </div>
            </div>
            </div>
          </article>
        `;
  }

  const DAILY_REFLECTION_PROMPTS = [
    'Where did inner stillness sharpen your scientific curiosity today?',
    'How does 5 minutes of slow nasal breathing shift your focus before deep work?',
    'What in nature reminded you of cosmic order and mathematics today?',
    'Which mental habit are you observing without judgment today?',
    'How can modern AI amplify human compassion rather than distraction?',
    'What ancient insight feels surprisingly aligned with modern neuroscience?',
    'When did silence give you a clearer answer than overthinking?',
    'What small experiment in attention or gratitude are you testing this week?',
    'How do you balance empirical skepticism with open wonder?',
    'What did you unlearn today to see reality more clearly?',
    'How does sleep, breath, or sunlight affect your clarity of thought?',
    'Which question in physics or consciousness humbles you most right now?',
    'What act of quiet service or kindness grounded you today?',
    'Where do intuition and evidence meet in your own lived experience?',
    'What distraction did you step away from today—and what returned?',
    'How would you explain one complex science idea to a curious child?',
    'What does "learning in public" mean for your growth this month?',
    'Which verse, quote, or equation stayed with you today?',
    'How does slowing down change the quality of your decisions?',
    'What pattern in your energy or mood did you notice today?',
    'How can technology feel calmer and more respectful of human attention?',
    'What is one assumption about yourself you tested gently today?',
    'Where did awe—looking at stars, cells, or stillness—touch you today?',
    'What practice keeps you steady when results take longer than expected?',
    'How do you separate signal from noise in your daily information diet?',
    'What conversation sparked both warmth and genuine inquiry today?',
    'Which discipline—meditation, journaling, or movement—anchored your morning?',
    'What small truth did honest self-observation reveal today?',
    'How can science and spirituality collaborate on human well-being?',
    'What are you grateful to carry forward into tomorrow?'
  ];

  function getTodaysDailyPrompt() {
    const now = new Date();
    const start = new Date(now.getFullYear(), 0, 0);
    const dayOfYear = Math.floor((now - start) / 86400000);
    return DAILY_REFLECTION_PROMPTS[Math.abs(dayOfYear) % DAILY_REFLECTION_PROMPTS.length];
  }

  async function generateAndShareQuoteCard({ text, authorLabel, url }) {
    const cleanText = String(text || '').replace(/[`*_#>]+/g, '').replace(/\s+/g, ' ').trim();
    if (!cleanText) return;
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1350;
    const ctx = canvas.getContext('2d');

    // Jet-black background
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, 1080, 1350);

    // Diagonal gold/cyan/violet prism accent line
    const grad = ctx.createLinearGradient(120, 120, 960, 1230);
    grad.addColorStop(0, '#F5B041');
    grad.addColorStop(0.5, '#22D3EE');
    grad.addColorStop(1, '#8B5CF6');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(96, 150);
    ctx.lineTo(984, 72);
    ctx.stroke();

    // Top tag
    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 28px Inter, system-ui, sans-serif';
    ctx.fillText('SPIRITUALITY × SCIENCE', 96, 220);

    // Wrapped white quote text
    ctx.fillStyle = '#FFFFFF';
    const fontSize = cleanText.length > 220 ? 40 : 48;
    const lineHeight = fontSize * 1.42;
    ctx.font = `600 ${fontSize}px Inter, system-ui, sans-serif`;
    const maxWidth = 888;
    const words = cleanText.split(' ');
    const lines = [];
    let cur = '';
    for (const w of words) {
      const test = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(test).width > maxWidth && cur) {
        lines.push(cur);
        cur = w;
        if (lines.length >= 12) break;
      } else {
        cur = test;
      }
    }
    if (cur && lines.length < 12) lines.push(cur);
    if (lines.length === 12 && words.join(' ').length > lines.join(' ').length) {
      lines[11] = lines[11].slice(0, -3) + '...';
    }
    let y = 330;
    for (const ln of lines) {
      ctx.fillText(ln, 96, y);
      y += lineHeight;
    }

    // Author label
    ctx.fillStyle = '#F5B041';
    ctx.font = '700 32px Inter, system-ui, sans-serif';
    ctx.fillText(String(authorLabel || '@spici'), 96, Math.min(1140, y + 60));

    // Footer
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(96, 1215);
    ctx.lineTo(984, 1215);
    ctx.stroke();
    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 26px Inter, system-ui, sans-serif';
    ctx.fillText(`SPICI • ${window.location.origin}`, 96, 1268);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return;
    const me = getCurrentUser();
    const fallbackUrl = `${window.location.origin}/${me && me.username ? `?ref=${encodeURIComponent(me.username)}&invite=1` : '?invite=1'}`;
    const shareUrl = url || fallbackUrl;
    const shareBody = 'Explore on Spici ✨';
    const file = new File([blob], 'spici-quote-card.png', { type: 'image/png' });
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          title: 'Spici — Spirituality & Science',
          text: shareBody,
          url: shareUrl,
          files: [file]
        });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    const dlUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = dlUrl;
    a.download = 'spici-quote-card.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(shareUrl).catch(() => { });
    }
    showToast('Quote Card downloaded & link copied!');
  }

  const SPIRITUALITY_FEED_TOPICS = ['All', ...(window.SPICI_CATEGORIES ? window.SPICI_CATEGORIES.spirituality.map((c) => c.label) : ['Meditation', 'Philosophy', 'Consciousness'])];
  const SCIENCE_FEED_TOPICS = ['All', ...(window.SPICI_CATEGORIES ? window.SPICI_CATEGORIES.science.map((c) => c.label) : ['Neuroscience', 'Physics', 'Cosmos', 'Habits'])];
  function getActiveFeedTopics() {
    return state.activeRealm === 'Science' ? SCIENCE_FEED_TOPICS : SPIRITUALITY_FEED_TOPICS;
  }
  let composerSelectedTopic = '';
  const SPICI_DAILY_POLL_KEY = 'spici_daily_poll_v1';
  let dailyPollState = (() => {
    try {
      const raw = localStorage.getItem(SPICI_DAILY_POLL_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.dateKey === getTodayISTDateKey() ? parsed.data : null;
    } catch { return null; }
  })();
  let dailyPollExpanded = false;
  let dailyPollLoading = false;

  function fetchDailyPoll() {
    if (dailyPollLoading) return;
    dailyPollLoading = true;
    spiciApi('/api/poll/today')
      .then((data) => {
        if (data && data.question) {
          dailyPollState = data;
          try {
            localStorage.setItem(SPICI_DAILY_POLL_KEY, JSON.stringify({ dateKey: getTodayISTDateKey(), data }));
          } catch { }
          if (state.appTab === 'feed') renderFeed();
          if (state.appTab === 'notifications') renderNotificationsView();
        }
      })
      .catch(() => { })
      .finally(() => { dailyPollLoading = false; });
  }

  function updateMidnightCountdown() {
    const el = document.getElementById('feed-reset-countdown');
    if (!el) return;
    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0);
    const diffMs = Math.max(0, nextMidnight - now);
    const totalMins = Math.floor(diffMs / 60000);
    const hrs = String(Math.floor(totalMins / 60)).padStart(2, '0');
    const mins = String(totalMins % 60).padStart(2, '0');
    el.textContent = `⏳ ${hrs}h ${mins}m`;
  }

  function buildDailyPollCardHTML() {
    if (!dailyPollState || !dailyPollState.question) {
      return `
            <div style="background: #ffffff; border: 1px solid #e5e7eb; border-radius: 14px; color: #111827;" class="px-4 py-3 text-xs">
              <span class="font-bold text-[#111827]">⚡ Daily Quiz:</span> <span style="color: #6b7280;">Loading today's question...</span>
            </div>
          `;
    }
    const voted = Boolean(dailyPollState.userChoice);
    const pctA = Number(dailyPollState.pctA || 0);
    const pctB = Number(dailyPollState.pctB || 0);
    return `
          <div style="background: #ffffff; border: 1px solid #e5e7eb; border-radius: 14px; color: #111827;" class="p-4 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <p class="text-sm font-semibold text-[#111827]"><span class="font-bold text-sky-700 mr-1">⚡ Daily Quiz:</span>${esc(dailyPollState.question)}</p>
              ${voted ? `<span style="color: #6b7280;" class="shrink-0 text-[11px] font-semibold">${Number(dailyPollState.totalVotes || 0)} votes</span>` : ''}
            </div>
            <div class="space-y-2">
              ${['A', 'B'].map((optKey) => {
      const label = optKey === 'A' ? dailyPollState.optionA : dailyPollState.optionB;
      const pct = optKey === 'A' ? pctA : pctB;
      const isSelected = dailyPollState.userChoice === optKey;
      return `
                  <button type="button" data-vote-daily-poll="${optKey}" class="relative w-full min-h-[44px] overflow-hidden rounded-xl border ${isSelected ? 'border-sky-500 bg-sky-50' : 'border-[#e5e7eb] bg-white hover:bg-slate-50'} px-3.5 py-2.5 text-left text-xs transition duration-150">
                    ${voted ? `<span class="pointer-events-none absolute inset-y-0 left-0 bg-sky-500/15 transition-all duration-500" style="width:${pct}%"></span>` : ''}
                    <span class="relative flex items-center justify-between gap-2">
                      <span class="font-medium ${isSelected ? 'text-sky-900 font-bold' : 'text-[#111827]'}">${esc(label)}</span>
                      ${voted ? `<span class="font-bold text-sky-700">${pct}%</span>` : ''}
                    </span>
                  </button>
                `;
    }).join('')}
            </div>
            ${voted && dailyPollState.insight ? `
              <p class="rounded-xl border border-[#e5e7eb] bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-[#374151]"><span class="font-bold text-[#111827]">Science × Spirituality:</span> ${esc(dailyPollState.insight)}</p>
            ` : ''}
          </div>
        `;
  }

  function matchesTopicFilter(post) {
    const feedTopics = getActiveFeedTopics();
    const activeTopic = feedTopics.includes(state.activeTopicFilter) ? state.activeTopicFilter : 'All';
    if (activeTopic === 'All') return true;
    const topicLow = activeTopic.toLowerCase();
    if (topicLow === 'science') {
      const postTopicLow = String(post.topic || '').trim().toLowerCase();
      if (postTopicLow) return SCIENCE_REALM_TOPICS.has(postTopicLow);
      const postRealmLow = String(post.realm || post.category || '').trim().toLowerCase();
      return postRealmLow === 'science';
    }
    if (topicLow === 'spirituality') {
      const postTopicLow = String(post.topic || '').trim().toLowerCase();
      if (postTopicLow) return SPIRITUALITY_REALM_TOPICS.has(postTopicLow);
      const postRealmLow = String(post.realm || post.category || '').trim().toLowerCase();
      return postRealmLow === 'spirituality';
    }
    if (String(post.topic || '').toLowerCase() === topicLow) return true;
    return String(post.text || '').toLowerCase().includes('#' + topicLow);
  }

  function renderFeed() {
    const me = getCurrentUser();
    const todayKey = getDateKeyOffset(0);
    document.getElementById('composer-user-badge').textContent = me ? `@${me.username}` : 'Login to post';
    const feedTopics = getActiveFeedTopics();
    const activeTopic = feedTopics.includes(state.activeTopicFilter) ? state.activeTopicFilter : 'All';
    const topicPillsHTML = `
          <div id="feed-topic-pills-bar" class="flex flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar" style="padding: 6px 12px; align-items: center; overflow-x: auto; -webkit-overflow-scrolling: touch; touch-action: pan-x; scrollbar-width: none;">
            ${feedTopics.map((tp) => `
              <button type="button" data-filter-topic="${esc(tp)}" class="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold transition ${activeTopic === tp ? 'bg-amber-400 text-slate-950' : 'border border-white/10 bg-[#0B1020] text-slate-300 hover:border-white/25 hover:text-white'}">${esc(tp)}</button>
            `).join('')}
          </div>
        `;
    updateMidnightCountdown();
    // STRICT SPICI RULE: Feed shows ONLY today's live posts by default. Previous days are viewed on user profiles.
    const posts = state.posts.filter((p) => !p.archived && (p.dateKey || todayKey) === todayKey && matchesRealm(p.category, p) && matchesTopicFilter(p) && isPostVisible(p));
    const isLoadingFeed = feedLoadingSkeleton && posts.length === 0;
    const postCountEl = document.getElementById('feed-post-count');
    if (postCountEl) {
      postCountEl.textContent = isLoadingFeed ? 'Loading…' : `${posts.length} today`;
    }
    const skeletonHTML = `
          <div class="space-y-4">
            ${[1, 2].map(() => `
              <div class="surface rounded-3xl p-4 space-y-3 animate-pulse">
                <div class="flex items-center gap-2.5">
                  <div class="h-9 w-9 rounded-full bg-slate-300/30"></div>
                  <div class="space-y-1.5 flex-1">
                    <div class="h-3 w-28 rounded bg-slate-300/30"></div>
                    <div class="h-2.5 w-20 rounded bg-slate-300/20"></div>
                  </div>
                </div>
                <div class="h-3 w-full rounded bg-slate-300/25"></div>
                <div class="h-3 w-4/5 rounded bg-slate-300/20"></div>
              </div>
            `).join('')}
          </div>
        `;
    document.getElementById('feed-posts-list').innerHTML = topicPillsHTML + (posts.length
      ? posts.map(buildPostCardHTML).join('')
      : (feedLoadingSkeleton
        ? skeletonHTML
        : `<p class="py-12 text-center text-sm text-[#536471] dark:text-slate-400">Today's space is open.</p>`));
    const pillsBarEl = document.getElementById('feed-topic-pills-bar');
    if (pillsBarEl) {
      ['touchstart', 'touchmove', 'touchend'].forEach((evtName) => {
        pillsBarEl.addEventListener(evtName, (ev) => {
          ev.stopPropagation();
        }, { passive: true });
      });
    }
    observeVisiblePostViews();
  }

  function renderSearch() {
    const box = document.getElementById('search-results-container');
    const usersBox = document.getElementById('search-users-container');
    const countEl = document.getElementById('search-results-count');
    const inpEl = document.getElementById('app-search-input');
    if (inpEl && inpEl.value !== (state.searchQuery || '')) {
      inpEl.value = state.searchQuery || '';
    }
    if (!box) return;
    const rawQ = (state.searchQuery || '').trim().toLowerCase();
    const q = rawQ.replace(/^[@#]+/, '');

    const tagsStrip = document.getElementById('search-hashtags-strip');
    if (tagsStrip && window.SPICI_CATEGORIES) {
      const seen = new Set();
      const spiritTags = window.SPICI_CATEGORIES.spirituality.flatMap((c) => c.hashtags).map((t) => ({ tag: t, realm: 'spirit' }));
      const sciTags = window.SPICI_CATEGORIES.science.flatMap((c) => c.hashtags).map((t) => ({ tag: t, realm: 'science' }));
      const allTags = [...spiritTags, ...sciTags].filter((item) => {
        const k = item.tag.toLowerCase();
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      tagsStrip.innerHTML = [
        `<button type="button" data-search-tag="" class="shrink-0 rounded-full border ${!q ? 'border-white/30 bg-white/15 text-white' : 'border-white/10 bg-white/[0.04] text-slate-200'} px-2.5 py-0.5 text-[11px] font-semibold">All</button>`,
        ...allTags.map(({ tag, realm }) => {
          const clean = tag.replace(/^#/, '').toLowerCase();
          const isActive = q === clean;
          const cls = realm === 'spirit'
            ? (isActive ? 'border-amber-400 bg-amber-400/25 text-white' : 'border-amber-400/25 bg-amber-400/10 text-amber-200')
            : (isActive ? 'border-cyan-400 bg-cyan-400/25 text-white' : 'border-cyan-400/25 bg-cyan-400/10 text-cyan-200');
          return `<button type="button" data-search-tag="${esc(clean)}" class="shrink-0 rounded-full border ${cls} px-2.5 py-0.5 text-[11px]">${esc(tag)}</button>`;
        })
      ].join('');
    }

    // Matching User Accounts (Username & Name search)
    const matchedUsers = q
      ? (state.users || []).filter((u) => {
        if (!u || state.blockedUsers.includes(u.id)) return false;
        const uname = String(u.username || '').toLowerCase();
        const dname = String(u.name || '').toLowerCase();
        const focus = String(u.focus || '').toLowerCase();
        return uname.includes(q) || dname.includes(q) || focus.includes(q);
      })
      : [];

    if (usersBox) {
      if (matchedUsers.length) {
        usersBox.classList.remove('hidden');
        usersBox.innerHTML = `
              <div class="surface rounded-2xl p-3 space-y-2">
                <p class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Accounts (${matchedUsers.length})</p>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  ${matchedUsers.slice(0, 12).map((u) => `
                    <div class="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#05070E] p-2.5">
                      <button type="button" data-open-member="${esc(u.id)}" class="flex min-w-0 flex-1 items-center gap-2.5 text-left">
                        ${renderAvatarHTML(u, 'h-9 w-9 text-xs')}
                        <div class="min-w-0">
                          <p class="flex items-center gap-1 text-xs font-bold text-white hover:text-amber-300"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(u.name)}</span> ${renderUserBadgeHTML(u, true)}</p>
                          <p class="truncate text-[11px] text-cyan-300">@${esc(u.username)}</p>
                        </div>
                      </button>
                      ${renderFollowButton(u.id, true)}
                    </div>
                  `).join('')}
                </div>
              </div>
            `;
      } else {
        usersBox.classList.add('hidden');
        usersBox.innerHTML = '';
      }
    }

    const extractOrderScore = (item, fallbackIdx) => {
      if (item && item.createdTs) return Number(item.createdTs);
      const m = String(item.id || '').match(/(\d{10,})$/);
      if (m) return Number(m[1]);
      return Math.max(0, 100000 - fallbackIdx);
    };

    const postItems = (state.posts || [])
      .filter((p) => !p.archived && isPostVisible(p))
      .filter((p) => {
        if (!q) return true;
        const author = getUserById(p.authorId);
        const hay = [p.text, p.topic, p.category, p.mood, author && author.username, author && author.name].filter(Boolean).join(' ').toLowerCase();
        return hay.includes(q);
      })
      .map((p, idx) => ({ kind: 'post', item: p, score: extractOrderScore(p, idx) }));

    const reelItems = (state.reels || [])
      .filter((r) => !state.blockedUsers.includes(r.authorId) && !state.mutedUsers.includes(r.authorId) && r.videoUrl)
      .filter((r) => {
        if (!q) return true;
        const author = getUserById(r.authorId);
        const hay = [r.title, r.caption, r.realm, r.credit, author && author.username, author && author.name].filter(Boolean).join(' ').toLowerCase();
        return hay.includes(q);
      })
      .map((r, idx) => ({ kind: 'reel', item: r, score: extractOrderScore(r, idx) }));

    const combined = [...postItems].sort((a, b) => b.score - a.score).slice(0, 50);
    if (countEl) {
      countEl.textContent = `${q ? `${matchedUsers.length} users • ` : ''}${combined.length} Q&A`;
    }

    if (!combined.length) {
      box.innerHTML = matchedUsers.length
        ? `<p class="col-span-full py-6 text-center text-xs text-slate-400">No Q&amp;A yet for "${esc(state.searchQuery)}". Tap an account above to view their profile.</p>`
        : `<p class="col-span-full py-10 text-center text-xs text-slate-400">No users or Q&amp;A found${q ? ` for "${esc(state.searchQuery)}"` : ''}.</p>`;
      return;
    }

    box.innerHTML = combined.map(({ kind, item }) => {
      const author = getUserById(item.authorId) || state.users[0] || { name: 'Member', username: 'member' };
      const relTime = formatRelativeTime(item, '');
      if (kind === 'reel') {
        const likesCount = Array.isArray(item.likes) ? item.likes.length : 0;
        return `
              <button type="button" data-open-reel="${esc(item.id)}" class="surface group relative flex flex-col overflow-hidden rounded-2xl text-left transition hover:border-amber-300/50">
                <div class="relative aspect-[4/5] w-full bg-black overflow-hidden">
                  <video src="${esc(item.videoUrl)}" muted playsinline preload="metadata" class="h-full w-full object-cover transition duration-300 group-hover:scale-105"></video>
                  <span class="spici-media-badge absolute right-2 top-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold backdrop-blur">
                    <i data-lucide="play" class="h-2.5 w-2.5 fill-current"></i> Reel
                  </span>
                </div>
                <div class="p-2.5 space-y-1">
                  <div class="flex items-center justify-between gap-1 text-[10px]">
                    <span class="truncate font-bold text-amber-300">${esc(item.realm || 'Spirituality')}${relTime ? ` • ${esc(relTime)}` : ''}</span>
                    <span class="shrink-0 text-slate-400">♥ ${likesCount}</span>
                  </div>
                  <p class="truncate text-xs font-semibold text-white">${esc(item.title || item.caption || 'Reel')}</p>
                  <p class="truncate text-[10px] text-slate-400">@${esc(author.username)}</p>
                </div>
              </button>
            `;
      }
      const totalLikes = item.reactions && Array.isArray(item.reactions.resonates) ? item.reactions.resonates.length : 0;
      const totalComments = Array.isArray(item.comments)
        ? item.comments.reduce((acc, c) => acc + 1 + (Array.isArray(c && c.replies) ? c.replies.length : 0), 0)
        : 0;
      const { title, snippet } = extractPostTitleAndSnippet(item.text);
      const catText = String(item.category || 'Spirituality');
      const catTone = catText.toLowerCase().includes('spirit')
        ? 'bg-amber-400/15 text-amber-300'
        : 'bg-cyan-400/15 text-cyan-300';
      return `
            <button type="button" data-open-post="${esc(item.id)}" class="spici-qa-card group">
              <div class="space-y-2 min-w-0">
                <div class="flex items-center justify-between gap-2 text-[11px]">
                  <span class="rounded-full px-2.5 py-0.5 font-semibold ${catTone}">${esc(catText)}</span>
                  ${relTime ? `<span class="shrink-0 text-slate-400">${esc(relTime)}</span>` : ''}
                </div>
                ${title ? `<h3 class="spici-qa-card-title">${esc(title)}</h3>` : ''}
                ${snippet ? `<p class="spici-qa-card-snippet">${esc(snippet)}</p>` : ''}
              </div>
              <div class="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/60 dark:border-white/[0.06] text-[11px] text-slate-400">
                <span class="truncate font-medium">@${esc(author.username)}</span>
                <span class="flex items-center gap-3 shrink-0">
                  <span>♥ ${totalLikes}</span>
                  <span>💬 ${totalComments}</span>
                </span>
              </div>
            </button>
          `;
    }).join('');
  }

  function openReelCommentsModal(reelId, pushHist = true) {
    const reel = (state.reels || []).find((r) => r.id === reelId);
    if (!reel) return;
    activeReelCommentsId = reel.id;
    if (!Array.isArray(reel.comments)) reel.comments = [];
    const titleEl = document.getElementById('reel-comments-title');
    const listEl = document.getElementById('reel-comments-list');
    const formEl = document.getElementById('reel-comments-modal-form');
    const inpEl = document.getElementById('reel-comments-modal-input');
    const totalComments = reel.comments.reduce((acc, c) => acc + 1 + (Array.isArray(c && c.replies) ? c.replies.length : 0), 0);
    if (titleEl) titleEl.textContent = `Comments (${totalComments})`;
    if (formEl) formEl.dataset.reelComment = reel.id;
    const replyTarget = getReplyTarget('reel', reel.id);
    let replyBar = document.getElementById('reel-reply-target-bar');
    if (!replyBar && formEl && formEl.parentNode) {
      replyBar = document.createElement('div');
      replyBar.id = 'reel-reply-target-bar';
      formEl.parentNode.insertBefore(replyBar, formEl);
    }
    if (replyBar) {
      if (replyTarget) {
        replyBar.className = 'flex items-center justify-between gap-2 rounded-xl border border-cyan-400/30 bg-cyan-400/10 px-3 py-1 text-[11px] text-cyan-200';
        replyBar.innerHTML = `<span>Replying to <strong>@${esc(replyTarget.username)}</strong></span><button type="button" data-cancel-reply="reel:${esc(reel.id)}" class="font-bold text-slate-300 hover:text-white" aria-label="Cancel reply">&times;</button>`;
      } else {
        replyBar.className = 'hidden';
        replyBar.innerHTML = '';
      }
    }
    if (inpEl) {
      inpEl.placeholder = replyTarget ? `Reply to @${replyTarget.username}...` : 'Add a comment...';
    }
    if (listEl) {
      listEl.innerHTML = reel.comments.length
        ? reel.comments.map((c, idx) => renderCommentItemHTML({
          comment: c,
          targetType: 'reel',
          targetId: reel.id,
          ownerId: reel.authorId,
          darkSurface: true,
          openUp: reel.comments.length > 1 && idx === reel.comments.length - 1
        })).join('')
        : '<p class="py-6 text-center text-xs text-slate-400">No comments yet. Be the first to comment!</p>';
    }
    const modal = document.getElementById('reel-comments-modal');
    if (modal) {
      modal.classList.remove('hidden');
      if (pushHist) pushNavHistory();
    }
    if (window.lucide) window.lucide.createIcons();
  }

  let reelSwipeTouchStartY = null;
  let reelWheelCooldownTs = 0;

  function stepReelIndex(delta) {
    const pool = getReelsPool();
    if (pool.length <= 1) return;
    state.currentReelIndex = ((state.currentReelIndex + delta) % pool.length + pool.length) % pool.length;
    renderReels();
    if (window.lucide) window.lucide.createIcons();
  }

  function renderReels(preservePlayback = false) {
    const pool = getReelsPool();
    const stageEl = document.getElementById('reel-stage');
    if (!stageEl) return;
    if (!pool.length) {
      stageEl.innerHTML = `
            <div class="flex h-full w-full flex-col items-center justify-center p-8 text-center space-y-3 bg-gradient-to-b from-slate-900 to-black">
              <i data-lucide="clapperboard" class="h-10 w-10 text-amber-300"></i>
              <h3 class="font-display text-lg font-bold text-white">No Reels Shared Yet</h3>
              <p class="text-xs text-slate-300 max-w-xs">Tap <strong>+ New Reel</strong> above to upload and share a short Spirituality or Science video reel.</p>
            </div>
          `;
      return;
    }
    const idx = ((state.currentReelIndex % pool.length) + pool.length) % pool.length;
    state.currentReelIndex = idx;
    const reel = pool[idx];
    if (!Array.isArray(reel.comments)) reel.comments = [];
    if (!Array.isArray(reel.likes)) reel.likes = [];
    if (!Array.isArray(reel.savedBy)) reel.savedBy = [];
    if (!Array.isArray(reel.repostedBy)) reel.repostedBy = [];
    const author = getUserById(reel.authorId) || state.users[0] || { id: 'x', name: 'Member', username: 'member' };
    const me = getCurrentUser();
    const liked = Boolean(me && reel.likes.includes(me.id));
    const saved = Boolean(me && reel.savedBy.includes(me.id));
    const reposted = Boolean(me && reel.repostedBy.includes(me.id));
    const isOwnReel = Boolean(me && me.id === reel.authorId);
    const totalCommentCount = reel.comments.reduce((acc, c) => acc + 1 + (Array.isArray(c && c.replies) ? c.replies.length : 0), 0);
    const reelTimeLabel = formatRelativeTime(reel, 'Recently');

    const reelVideoSrc = reel.videoUrl || (isVideoMediaUrl(reel.image) ? reel.image : '');
    const existingVid = document.getElementById('active-reel-video');
    if (preservePlayback && existingVid && existingVid.dataset.reelId === reel.id && existingVid.dataset.videoSrc === reelVideoSrc) {
      const likeBtn = stageEl.querySelector('[data-like-reel]');
      if (likeBtn) {
        likeBtn.classList.toggle('text-rose-400', liked);
        likeBtn.classList.toggle('text-white', !liked);
        const lc = likeBtn.querySelector('.reel-like-count');
        if (lc) lc.textContent = String(reel.likes.length);
        const li = likeBtn.querySelector('svg, i');
        if (li) {
          li.classList.toggle('fill-rose-400', liked);
          li.classList.toggle('text-rose-400', liked);
        }
      }
      const cc = stageEl.querySelector('.reel-comment-count');
      if (cc) cc.textContent = String(totalCommentCount);
      const repBtn = stageEl.querySelector('[data-repost-reel]');
      if (repBtn) {
        repBtn.classList.toggle('text-emerald-400', reposted);
        repBtn.classList.toggle('text-white', !reposted);
        const rc = repBtn.querySelector('.reel-repost-count');
        if (rc) rc.textContent = String(reel.repostedBy.length);
      }
      const saveBtn = stageEl.querySelector('[data-save-reel]');
      if (saveBtn) {
        saveBtn.classList.toggle('text-amber-300', saved);
        saveBtn.classList.toggle('text-white', !saved);
        const sl = saveBtn.querySelector('.reel-save-label');
        if (sl) sl.textContent = saved ? 'Saved' : 'Save';
        const si = saveBtn.querySelector('svg, i');
        if (si) {
          si.classList.toggle('fill-amber-300', saved);
          si.classList.toggle('text-amber-300', saved);
        }
      }
      return;
    }

    stageEl.innerHTML = `
          <div class="relative h-full w-full overflow-hidden bg-black select-none">
            ${reelVideoSrc
        ? `<video id="active-reel-video" data-reel-id="${esc(reel.id)}" data-video-src="${esc(reelVideoSrc)}" src="${esc(reelVideoSrc)}" class="h-full w-full bg-black object-cover sm:object-contain" autoplay loop playsinline preload="auto"></video>`
        : reel.image
          ? `<img src="${esc(reel.image)}" alt="${esc(reel.title)}" class="h-full w-full object-cover opacity-85" />`
          : `<div class="flex h-full w-full items-center justify-center bg-gradient-to-b from-slate-900 via-[#0b1020] to-black p-8 text-center"><div class="space-y-2"><h3 class="font-display text-2xl font-bold text-white">${esc(reel.title)}</h3><p class="text-sm text-slate-300">${esc(reel.caption)}</p></div></div>`}
            <div class="reel-bottom-overlay pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/15 to-black/40 px-4 pb-5 pt-16 flex flex-col justify-end">
              <div class="flex items-end justify-between gap-3">
                <div class="pointer-events-auto space-y-2 flex-1 min-w-0 pr-2">
                  <div class="flex flex-wrap items-center gap-2">
                    ${reel.pinned ? '<span class="inline-flex items-center gap-1 rounded-full bg-amber-400/90 px-2 py-0.5 text-[10px] font-bold text-slate-950"><i data-lucide="pin" class="h-2.5 w-2.5"></i>Pinned</span>' : ''}
                    <span class="rounded-full bg-black/60 border border-white/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300 backdrop-blur">${esc(reel.realm)} • ${esc(reelTimeLabel)} • ${idx + 1}/${pool.length}</span>
                    ${pool.length > 1 ? '<span class="text-[10px] text-slate-300/80">Swipe ↑↓</span>' : ''}
                  </div>
                  <div class="flex items-center gap-2">
                    <button type="button" data-open-member="${esc(author.id)}" class="flex items-center gap-2 text-xs font-bold text-white hover:text-amber-300">
                      ${renderAvatarHTML(author, 'h-7 w-7 text-[10px] ring-1 ring-white/30')}
                      <span>@${esc(author.username)}</span>
                      ${renderUserBadgeHTML(author, true)}
                    </button>
                    ${renderFollowButton(author.id, true)}
                  </div>
                  <h3 class="font-display text-base font-bold text-white truncate drop-shadow">${esc(reel.title)}</h3>
                  <p class="text-xs text-slate-200 line-clamp-2 drop-shadow">${esc(reel.caption)}</p>
                  ${reel.credit ? `<p class="text-[10px] text-cyan-300">Credit: ${esc(reel.credit)}</p>` : ''}
                </div>

                <!-- Glassmorphic Vertical Action Rail: Like, Comment, Repost, Share, Save, Pin -->
                <div class="pointer-events-auto flex flex-col items-center gap-3 shrink-0 pb-1">
                  ${pool.length > 1 ? `
                    <div class="hidden sm:flex flex-col gap-1.5 mb-1">
                      <button type="button" data-step-reel="-1" class="reel-action-orb flex h-8 w-8 items-center justify-center rounded-full text-white/90 hover:text-white" title="Previous Reel" aria-label="Previous Reel"><i data-lucide="chevron-up" class="h-4 w-4"></i></button>
                      <button type="button" data-step-reel="1" class="reel-action-orb flex h-8 w-8 items-center justify-center rounded-full text-white/90 hover:text-white" title="Next Reel" aria-label="Next Reel"><i data-lucide="chevron-down" class="h-4 w-4"></i></button>
                    </div>
                  ` : ''}
                  <button type="button" data-like-reel="${esc(reel.id)}" class="reel-action-btn flex flex-col items-center gap-1 text-[11px] font-bold ${liked ? 'text-rose-400' : 'text-white'} drop-shadow" title="Like">
                    <span class="reel-action-orb flex h-11 w-11 items-center justify-center rounded-full ${liked ? 'border-rose-400/60 bg-rose-500/20' : ''}">
                      <i data-lucide="heart" class="h-5 w-5 ${liked ? 'fill-rose-400 text-rose-400' : ''}"></i>
                    </span>
                    <span class="reel-like-count">${reel.likes.length}</span>
                  </button>
                  <button type="button" data-open-reel-comments="${esc(reel.id)}" class="reel-action-btn flex flex-col items-center gap-1 text-[11px] font-bold text-white drop-shadow" title="Comments">
                    <span class="reel-action-orb flex h-11 w-11 items-center justify-center rounded-full">
                      <i data-lucide="message-circle" class="h-5 w-5"></i>
                    </span>
                    <span class="reel-comment-count">${totalCommentCount}</span>
                  </button>
                  <button type="button" data-repost-reel="${esc(reel.id)}" class="reel-action-btn flex flex-col items-center gap-1 text-[11px] font-bold ${reposted ? 'text-emerald-400' : 'text-white'} drop-shadow" title="${reposted ? 'Reposted' : 'Repost'}">
                    <span class="reel-action-orb flex h-11 w-11 items-center justify-center rounded-full ${reposted ? 'border-emerald-400/60 bg-emerald-500/20' : ''}">
                      <i data-lucide="repeat-2" class="h-5 w-5 ${reposted ? 'text-emerald-400' : ''}"></i>
                    </span>
                    <span class="reel-repost-count">${reel.repostedBy.length}</span>
                  </button>
                  <button type="button" data-share-reel="${esc(reel.id)}" class="reel-action-btn flex flex-col items-center gap-1 text-[11px] font-bold text-white drop-shadow" title="Share Link">
                    <span class="reel-action-orb flex h-11 w-11 items-center justify-center rounded-full">
                      <i data-lucide="share-2" class="h-5 w-5"></i>
                    </span>
                    <span>Share</span>
                  </button>
                  <button type="button" data-save-reel="${esc(reel.id)}" class="reel-action-btn flex flex-col items-center gap-1 text-[11px] font-bold ${saved ? 'text-amber-300' : 'text-white'} drop-shadow" title="${saved ? 'Saved' : 'Save'}">
                    <span class="reel-action-orb flex h-11 w-11 items-center justify-center rounded-full ${saved ? 'border-amber-400/60 bg-amber-500/20' : ''}">
                      <i data-lucide="bookmark" class="h-5 w-5 ${saved ? 'fill-amber-300 text-amber-300' : ''}"></i>
                    </span>
                    <span class="reel-save-label">${saved ? 'Saved' : 'Save'}</span>
                  </button>
                  ${isOwnReel ? `
                    <button type="button" data-pin-reel="${esc(reel.id)}" class="reel-action-btn flex flex-col items-center gap-1 text-[11px] font-bold ${reel.pinned ? 'text-amber-300' : 'text-white'} drop-shadow" title="${reel.pinned ? 'Unpin from Profile' : 'Pin to Profile'}">
                      <span class="reel-action-orb flex h-10 w-10 items-center justify-center rounded-full">
                        <i data-lucide="${reel.pinned ? 'pin-off' : 'pin'}" class="h-4 w-4 ${reel.pinned ? 'text-amber-300' : ''}"></i>
                      </span>
                      <span>${reel.pinned ? 'Pinned' : 'Pin'}</span>
                    </button>
                  ` : ''}
                </div>
              </div>
            </div>
          </div>
        `;
    const vidEl = document.getElementById('active-reel-video');
    if (vidEl) {
      vidEl.addEventListener('click', () => {
        if (vidEl.paused) vidEl.play().catch(() => { });
        else vidEl.pause();
      });
      vidEl.play().catch(() => {
        vidEl.muted = true;
        vidEl.play().catch(() => { });
      });
      vidEl.addEventListener('error', () => {
        showToast('Video could not be played in this browser.', 'error');
      });
    }
    if (!stageEl.dataset.swipeBound) {
      stageEl.dataset.swipeBound = '1';
      stageEl.addEventListener('touchstart', (ev) => {
        if (ev.touches && ev.touches.length === 1) {
          reelSwipeTouchStartY = ev.touches[0].clientY;
        }
      }, { passive: true });
      stageEl.addEventListener('touchend', (ev) => {
        if (reelSwipeTouchStartY === null || !ev.changedTouches || !ev.changedTouches.length) return;
        const dy = reelSwipeTouchStartY - ev.changedTouches[0].clientY;
        reelSwipeTouchStartY = null;
        if (Math.abs(dy) > 45) {
          stepReelIndex(dy > 0 ? 1 : -1);
        }
      }, { passive: true });
      stageEl.addEventListener('wheel', (ev) => {
        if (state.appTab !== 'reels' || getOpenModalId()) return;
        const now = Date.now();
        if (now - reelWheelCooldownTs < 450) return;
        if (Math.abs(ev.deltaY) > 28) {
          reelWheelCooldownTs = now;
          stepReelIndex(ev.deltaY > 0 ? 1 : -1);
        }
      }, { passive: true });
    }
  }

  function renderFollowListModalBody() {
    const user = getUserById(activeFollowListState.userId) || getCurrentUser();
    if (!user) return;
    const kind = activeFollowListState.kind === 'following' ? 'following' : 'followers';
    const ids = kind === 'following' ? (user.following || []) : (user.followers || []);
    const q = String(activeFollowListState.query || '').trim().toLowerCase();
    const titleEl = document.getElementById('follow-list-title');
    const tabsEl = document.getElementById('follow-list-tabs');
    const bodyEl = document.getElementById('follow-list-body');
    if (titleEl) titleEl.textContent = `@${user.username} • ${kind === 'following' ? 'Following' : 'Followers'}`;
    if (tabsEl) {
      tabsEl.innerHTML = `
            <button type="button" data-follow-modal-kind="followers" class="rounded-lg py-1.5 text-xs font-bold transition ${kind === 'followers' ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-white'}">Followers (${(user.followers || []).length})</button>
            <button type="button" data-follow-modal-kind="following" class="rounded-lg py-1.5 text-xs font-bold transition ${kind === 'following' ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-white'}">Following (${(user.following || []).length})</button>
          `;
    }
    const matchedUsers = ids
      .map((fid) => getUserById(fid))
      .filter((u) => u && (!q || u.username.toLowerCase().includes(q) || u.name.toLowerCase().includes(q)));
    if (bodyEl) {
      bodyEl.innerHTML = matchedUsers.length
        ? matchedUsers.map((u) => `
                <div class="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-[#05070E] p-2.5">
                  <button type="button" data-open-member="${esc(u.id)}" class="flex min-w-0 flex-1 items-center gap-2.5 text-left">
                    ${renderAvatarHTML(u, 'h-9 w-9 text-xs')}
                    <div class="min-w-0">
                      <p class="flex items-center gap-1 text-xs font-bold text-white hover:text-amber-300"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(u.name)}</span> ${renderUserBadgeHTML(u, true)}</p>
                      <p class="truncate text-[11px] text-slate-400">@${esc(u.username)}</p>
                    </div>
                  </button>
                  ${renderFollowButton(u.id, true)}
                </div>
              `).join('')
        : `<p class="py-6 text-center text-xs text-slate-400">${kind === 'followers' ? 'No followers yet.' : 'Not following anyone yet.'}</p>`;
    }
    if (window.lucide) window.lucide.createIcons();
  }

  function openFollowListModal(userId, kind = 'followers', pushHist = true) {
    activeFollowListState = { userId, kind: kind === 'following' ? 'following' : 'followers', query: '' };
    const inp = document.getElementById('follow-list-search');
    if (inp) inp.value = '';
    renderFollowListModalBody();
    const modal = document.getElementById('follow-list-modal');
    if (modal) {
      modal.classList.remove('hidden');
      if (pushHist) pushNavHistory();
    }
  }

  function getProfilePostsSequence(profileUserId, listKind = 'posts') {
    const me = getCurrentUser();
    const profileUser = getUserById(profileUserId);
    if (!profileUser) return [];
    if (listKind === 'saved') {
      return (state.posts || [])
        .filter((p) => !p.archived && me && p.savedBy.includes(me.id))
        .map((p) => ({ post: p, repostedByUsername: '' }));
    }
    if (listKind === 'archived') {
      return (state.posts || [])
        .filter((p) => me && p.authorId === me.id && p.archived)
        .map((p) => ({ post: p, repostedByUsername: '' }));
    }
    if (listKind === 'tagged') {
      return (state.posts || [])
        .filter((p) => !p.archived && (
          p.text.toLowerCase().includes('@' + profileUser.username.toLowerCase()) ||
          (p.comments && p.comments.some((c) => c.authorId === profileUser.id || c.text.toLowerCase().includes('@' + profileUser.username.toLowerCase())))
        ))
        .map((p) => ({ post: p, repostedByUsername: '' }));
    }
    const authored = (state.posts || []).filter((p) => p.authorId === profileUser.id && !p.archived);
    const reposted = (state.posts || []).filter((p) => p.authorId !== profileUser.id && !p.archived && Array.isArray(p.repostedBy) && p.repostedBy.includes(profileUser.id));
    const merged = [
      ...authored.map((p) => ({ post: p, repostedByUsername: '' })),
      ...reposted.map((p) => ({ post: p, repostedByUsername: profileUser.username }))
    ];
    merged.sort((a, b) => {
      const pinDiff = (b.post.pinned && !b.repostedByUsername ? 1 : 0) - (a.post.pinned && !a.repostedByUsername ? 1 : 0);
      if (pinDiff !== 0) return pinDiff;
      if (a.post.pinned && b.post.pinned) {
        const pinAtDiff = Number(b.post.pinnedAt || 0) - Number(a.post.pinnedAt || 0);
        if (pinAtDiff !== 0) return pinAtDiff;
      }
      return parseItemTimestamp(b.post) - parseItemTimestamp(a.post);
    });
    return merged;
  }

  let activeProfileFeedState = { userId: '', listKind: 'posts', postId: '' };

  function openProfilePostSequence(postId, profileUserId, listKind = 'posts', pushHist = true) {
    const seq = getProfilePostsSequence(profileUserId, listKind);
    const tapped = seq.find((x) => x.post && x.post.id === postId);
    if (tapped && isVideoMediaUrl(tapped.post.image)) {
      openFeedVideoViewer(postId);
      return;
    }
    if (!seq.length) { openPostModal(postId, pushHist); return; }
    activeProfileFeedState = { userId: profileUserId, listKind, postId };
    const profileUser = getUserById(profileUserId);
    const titleEl = document.getElementById('profile-feed-modal-title');
    const subEl = document.getElementById('profile-feed-modal-sub');
    const listEl = document.getElementById('profile-feed-list');
    const scrollEl = document.getElementById('profile-feed-scroll');
    if (titleEl) {
      const labelMap = { posts: 'Q&A', saved: 'Saved Q&A', tagged: 'Tagged Q&A', archived: 'Archived Q&A' };
      titleEl.textContent = `${profileUser ? '@' + profileUser.username + ' · ' : ''}${labelMap[listKind] || 'Q&A'}`;
    }
    if (subEl) subEl.textContent = `${seq.length} ${seq.length === 1 ? 'post' : 'posts'}`;
    if (listEl) {
      listEl.innerHTML = seq.map(({ post, repostedByUsername }) => buildPostCardHTML(post, { repostedByUsername })).join('');
    }
    const modal = document.getElementById('profile-feed-modal');
    if (modal) {
      modal.classList.remove('hidden');
      if (pushHist) pushNavHistory();
    }
    if (window.lucide) window.lucide.createIcons();
    if (modal && postId) {
      requestAnimationFrame(() => {
        const targetCard = listEl && listEl.querySelector(`[data-post-id="${CSS.escape(postId)}"]`);
        if (targetCard) {
          targetCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
          targetCard.classList.add('spici-seq-highlight');
          setTimeout(() => targetCard.classList.remove('spici-seq-highlight'), 1400);
        } else {
          modal.scrollTop = 0;
        }
      });
    }
  }

  if (!window.__spiciSeqEscBound) {
    window.__spiciSeqEscBound = true;
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const modal = document.getElementById('profile-feed-modal');
        if (modal && !modal.classList.contains('hidden')) {
          closeModal('profile-feed-modal');
        }
      }
    });
  }

  function renderProfileFeedModalIfOpen() {
    const modal = document.getElementById('profile-feed-modal');
    if (!modal || modal.classList.contains('hidden') || !activeProfileFeedState.userId) return;
    const prevScrollTop = modal.scrollTop;
    const seq = getProfilePostsSequence(activeProfileFeedState.userId, activeProfileFeedState.listKind);
    const listEl = document.getElementById('profile-feed-list');
    if (listEl) {
      listEl.innerHTML = seq.length
        ? seq.map(({ post, repostedByUsername }) => buildPostCardHTML(post, { repostedByUsername })).join('')
        : '<p class="py-10 text-center text-xs text-slate-400">No posts remaining.</p>';
    }
    if (window.lucide) window.lucide.createIcons();
    modal.scrollTop = prevScrollTop;
  }

  function renderDashboard() {
    const box = document.getElementById('dashboard-content');
    if (!box) return;
    const me = getCurrentUser();
    const viewed = state.viewingProfileId ? getUserById(state.viewingProfileId) : null;
    if (state.viewingProfileId && !viewed) state.viewingProfileId = null;
    if (!me && !viewed) {
      box.innerHTML = `<div class="surface rounded-3xl p-8 text-center space-y-3"><h2 class="font-display text-xl font-bold text-white">Your Profile</h2><p class="text-xs text-slate-400">Log in to view your posts, followers, reels, and saved insights.</p><button type="button" data-web-page="signin" class="rounded-full bg-gradient-to-r from-[#F5B041] to-[#22D3EE] px-5 py-2 text-xs font-bold text-slate-950">Login / Register</button></div>`;
      return;
    }
    const profileUser = viewed || me;
    const isOwnProfile = Boolean(me && profileUser.id === me.id);
    if (!isOwnProfile && (state.dashboardTab === 'drafts' || state.dashboardTab === 'saved' || state.dashboardTab === 'archived')) {
      state.dashboardTab = 'posts';
    }
    if (state.dashboardTab === 'network') {
      state.dashboardTab = 'posts';
    }

    const profilePosts = state.posts.filter((p) => p.authorId === profileUser.id && !p.archived);
    const profileFeedSeq = getProfilePostsSequence(profileUser.id, 'posts');
    const archivedPosts = isOwnProfile ? state.posts.filter((p) => p.authorId === me.id && p.archived) : [];
    const profileReels = state.reels.filter((r) => r.authorId === profileUser.id);
    const pinnedItems = [
      ...profilePosts.filter((p) => p.pinned).map((p) => ({ kind: 'post', item: p, pinnedAt: Number(p.pinnedAt || 0) })),
      ...profileReels.filter((r) => r.pinned).map((r) => ({ kind: 'reel', item: r, pinnedAt: Number(r.pinnedAt || 0) }))
    ].sort((a, b) => b.pinnedAt - a.pinnedAt).slice(0, 3);
    const sortedProfileReels = [...profileReels].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
    const savedPosts = isOwnProfile ? state.posts.filter((p) => !p.archived && p.savedBy.includes(me.id)) : [];
    const savedReels = isOwnProfile ? state.reels.filter((r) => Array.isArray(r.savedBy) && r.savedBy.includes(me.id)) : [];
    const taggedPosts = state.posts.filter((p) =>
      !p.archived && (
        p.text.toLowerCase().includes('@' + profileUser.username.toLowerCase()) ||
        (p.comments && p.comments.some((c) => c.authorId === profileUser.id || c.text.toLowerCase().includes('@' + profileUser.username.toLowerCase())))
      )
    );
    const myDrafts = isOwnProfile ? state.drafts.filter((d) => d.authorId === me.id) : [];
    const pendingFollowBacks = isOwnProfile ? me.followers.filter((fid) => !me.following.includes(fid)) : [];
    const followStatus = isOwnProfile ? 'self' : (me ? getFollowStatus(profileUser.id) : 'follow');
    const mutualFollowers = (!isOwnProfile && me) ? profileUser.followers.filter((fid) => me.following.includes(fid)) : [];
    const spiritPostsCount = profilePosts.filter((p) => String(p.category).toLowerCase().includes('spirit')).length;
    const spiritReelsCount = profileReels.filter((r) => String(r.realm).toLowerCase().includes('spirit')).length;
    const spiritCount = spiritPostsCount + spiritReelsCount;
    const totalContentCount = profilePosts.length + profileReels.length;
    const scienceCount = Math.max(0, totalContentCount - spiritCount);
    const spiritPct = totalContentCount ? Math.round((spiritCount / totalContentCount) * 100) : 50;

    box.innerHTML = `
          <div class="surface rounded-3xl p-5 space-y-4">
            <!-- Instagram-style Profile Top Bar -->
            <div class="profile-toolbar flex flex-wrap items-center gap-2 max-lg:justify-between">
              <div class="flex flex-wrap items-center gap-1.5 min-w-0">
                ${!isOwnProfile ? `
                  <button type="button" id="profile-back-btn" title="Back to Feed" class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/15 bg-[#05070E] text-slate-200 hover:border-cyan-400 hover:text-cyan-300">
                    <i data-lucide="arrow-left" class="h-4 w-4"></i>
                  </button>
                ` : ''}
                <h2 class="font-display truncate text-lg font-bold text-white">@${esc(profileUser.username)}</h2>
                ${renderUserBadgeHTML(profileUser, false)}
                ${followStatus === 'follow-back' ? '<span class="rounded-full bg-cyan-400/15 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">Follows you</span>' : ''}
                ${followStatus === 'mutual' ? '<span class="rounded-full bg-emerald-400/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">Mutual</span>' : ''}
              </div>
              <div class="flex items-center gap-2 shrink-0">
                ${isOwnProfile ? `
                  <button type="button" id="open-create-menu-btn" data-open-create-menu="true" title="Create Post, Reel, Go Live" class="inline-flex h-8 items-center gap-1 rounded-full bg-gradient-to-r from-[#F5B041] to-[#22D3EE] px-3 text-xs font-bold text-slate-950 hover:brightness-110">
                    <i data-lucide="plus" class="h-4 w-4"></i>
                    <span>Create</span>
                  </button>
                  <button type="button" id="open-profile-settings-btn" title="Settings &amp; Resources" aria-label="Settings Menu" class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/15 bg-[#05070E] text-slate-200 transition hover:border-cyan-400 hover:text-white">
                    <i data-lucide="menu" class="h-4 w-4"></i>
                  </button>
                ` : ''}
              </div>
            </div>

            <!-- Instagram-style Avatar + Posts / Followers / Following Row -->
            <div class="flex items-center gap-5 sm:gap-7">
              <div class="story-ring shrink-0 rounded-full p-[3px]">
                ${renderAvatarHTML(profileUser, 'h-20 w-20 text-2xl font-display', 'border-2 border-[#05070E]')}
              </div>
              <div class="spici-profile-stats grid flex-1 grid-cols-3 gap-2 text-center">
                <button type="button" data-dash-tab="posts" class="rounded-2xl bg-[#05070E] px-2 py-2.5 transition hover:border hover:border-amber-400/30">
                  <p class="font-display text-lg font-bold text-white">${profilePosts.length}</p>
                  <p class="text-[11px] text-slate-400">Q&amp;A</p>
                </button>
                <button type="button" data-open-follow-list="followers" data-profile-uid="${esc(profileUser.id)}" class="rounded-2xl bg-[#05070E] px-2 py-2.5 transition hover:border hover:border-cyan-400/30">
                  <p class="font-display text-lg font-bold text-cyan-300">${profileUser.followers.length}</p>
                  <p class="text-[11px] text-slate-400">${profileUser.followers.length === 1 ? 'Follower' : 'Followers'}</p>
                </button>
                <button type="button" data-open-follow-list="following" data-profile-uid="${esc(profileUser.id)}" class="rounded-2xl bg-[#05070E] px-2 py-2.5 transition hover:border hover:border-amber-400/30">
                  <p class="font-display text-lg font-bold text-amber-300">${profileUser.following.length}</p>
                  <p class="text-[11px] text-slate-400">Following</p>
                </button>
              </div>
            </div>

            <!-- Display Name, Pronouns & Short Bio / Headline -->
            <div class="space-y-1">
              <p class="text-base font-bold text-white">${esc(profileUser.name)}${profileUser.gender ? ` <span class="text-xs font-medium text-slate-400">(${esc(profileUser.gender)})</span>` : ''}</p>
              ${profileUser.bio ? `<p class="text-xs leading-relaxed text-slate-300">${esc(profileUser.bio)}</p>` : ''}
              ${!isOwnProfile && mutualFollowers.length ? `
                <p class="text-[11px] text-slate-400 pt-1">Followed by ${mutualFollowers.slice(0, 2).map((fid) => { const fu = getUserById(fid); return fu ? `<span class="font-semibold text-slate-200">@${esc(fu.username)}</span>` : ''; }).filter(Boolean).join(', ')}${mutualFollowers.length > 2 ? ` + ${mutualFollowers.length - 2} more` : ''}</p>
              ` : ''}
            </div>

            <!-- Instagram-style Action Buttons -->
            ${isOwnProfile ? `
              <div class="grid grid-cols-2 gap-2.5">
                <button type="button" id="open-edit-profile-btn" class="rounded-xl border border-white/15 bg-[#05070E] py-2 text-xs font-bold text-white transition hover:border-cyan-400">Edit Profile</button>
                <button type="button" id="share-profile-btn" class="rounded-xl border border-white/15 bg-[#05070E] py-2 text-xs font-bold text-white transition hover:border-amber-400">Share Profile</button>
              </div>
            ` : `
              <div class="grid grid-cols-3 gap-2">
                ${followStatus === 'follow-back'
        ? `<button type="button" data-follow-user="${esc(profileUser.id)}" class="rounded-xl bg-gradient-to-r from-[#F5B041] to-[#22D3EE] py-2 text-xs font-bold text-slate-950 transition hover:brightness-110">Follow Back</button>`
        : followStatus === 'follow'
          ? `<button type="button" data-follow-user="${esc(profileUser.id)}" class="rounded-xl bg-gradient-to-r from-[#22D3EE] to-[#F5B041] py-2 text-xs font-bold text-slate-950 transition hover:brightness-110">Follow</button>`
          : followStatus === 'mutual'
            ? `<button type="button" data-follow-user="${esc(profileUser.id)}" class="rounded-xl border border-emerald-400/40 bg-emerald-400/10 py-2 text-xs font-bold text-emerald-300 transition hover:border-rose-400 hover:text-rose-300">Mutual ✓</button>`
            : `<button type="button" data-follow-user="${esc(profileUser.id)}" class="rounded-xl border border-white/15 bg-white/[0.06] py-2 text-xs font-bold text-white transition hover:border-rose-400 hover:text-rose-300">Following ✓</button>`
      }
                <button type="button" data-open-dm-with="${esc(profileUser.id)}" class="rounded-xl border border-cyan-400/40 bg-cyan-400/15 py-2 text-xs font-bold text-cyan-200 transition hover:bg-cyan-400 hover:text-slate-950">Message</button>
                <button type="button" id="share-profile-btn" class="rounded-xl border border-white/15 bg-[#05070E] py-2 text-xs font-bold text-white transition hover:border-amber-400">Share</button>
              </div>
              ${followStatus === 'follow-back'
        ? `<div class="flex items-center justify-between gap-2 rounded-2xl border border-amber-400/35 bg-amber-400/10 px-4 py-2.5 text-xs text-amber-100">
                       <span><strong>@${esc(profileUser.username)}</strong> follows you — Follow back to connect &amp; unlock DMs.</span>
                       <button type="button" data-follow-user="${esc(profileUser.id)}" class="shrink-0 rounded-full bg-gradient-to-r from-[#F5B041] to-[#22D3EE] px-3 py-1 text-[11px] font-bold text-slate-950">Follow Back</button>
                     </div>`
        : followStatus === 'follow'
          ? `<div class="spici-profile-follow-banner flex items-center justify-between gap-2 rounded-2xl border border-cyan-400/25 bg-cyan-400/10 px-4 py-2.5 text-xs text-cyan-100">
                       <span>Follow <strong>@${esc(profileUser.username)}</strong> to see their updates and connect on Spici.</span>
                       <button type="button" data-follow-user="${esc(profileUser.id)}" class="shrink-0 rounded-full bg-cyan-400 px-3 py-1 text-[11px] font-bold text-slate-950">Follow</button>
                     </div>`
          : ''
      }
            `}

            <!-- Topic Balance Bar -->
            <div class="rounded-2xl border border-white/[0.07] bg-[#05070E] p-3 space-y-1.5">
              <div class="flex items-center justify-between text-[10px]">
                <span class="font-semibold text-amber-300">Spirituality (${spiritCount})</span>
                <span class="text-slate-400">Topic Balance</span>
                <span class="font-semibold text-cyan-300">Science (${scienceCount})</span>
              </div>
              <div class="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div class="bg-amber-400" style="width:${spiritPct}%"></div>
                <div class="bg-cyan-400" style="width:${100 - spiritPct}%"></div>
              </div>
            </div>

            ${pendingFollowBacks.length ? `<div class="flex items-center justify-between gap-2 rounded-2xl border border-amber-400/30 bg-amber-400/10 px-4 py-2 text-xs text-amber-100"><span><strong>${pendingFollowBacks.length}</strong> follower waiting for Follow Back</span><button type="button" data-open-follow-list="followers" data-profile-uid="${esc(profileUser.id)}" class="font-bold text-amber-300 underline">Follow Back →</button></div>` : ''}
          </div>

          <!-- Instagram-style Content Tabs -->
          <div class="flex items-center justify-between gap-1 rounded-2xl bg-[#0B1020] p-1 border border-white/[0.07] overflow-x-auto no-scrollbar">
            <button type="button" data-dash-tab="posts" class="dash-tab-btn inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold whitespace-nowrap ${state.dashboardTab === 'posts' || state.dashboardTab === 'reels' ? 'bg-white/10 text-white' : 'text-slate-400'}"><i data-lucide="grid-3x3" class="h-3.5 w-3.5"></i><span>Q&amp;A (${profilePosts.length})</span></button>
            ${isOwnProfile ? `<button type="button" data-dash-tab="saved" class="dash-tab-btn inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold whitespace-nowrap ${state.dashboardTab === 'saved' ? 'bg-white/10 text-white' : 'text-slate-400'}"><i data-lucide="bookmark" class="h-3.5 w-3.5"></i><span>Saved (${savedPosts.length})</span></button>` : ''}
            <button type="button" data-dash-tab="tagged" class="dash-tab-btn inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold whitespace-nowrap ${state.dashboardTab === 'tagged' ? 'bg-white/10 text-white' : 'text-slate-400'}"><i data-lucide="tag" class="h-3.5 w-3.5"></i><span>Tagged</span></button>
            ${isOwnProfile ? `<button type="button" data-dash-tab="drafts" class="dash-tab-btn inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold whitespace-nowrap ${state.dashboardTab === 'drafts' ? 'bg-white/10 text-white' : 'text-slate-400'}"><span>Drafts (${myDrafts.length})</span></button>` : ''}
            ${isOwnProfile ? `<button type="button" data-dash-tab="archived" class="dash-tab-btn inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold whitespace-nowrap ${state.dashboardTab === 'archived' ? 'bg-white/10 text-white' : 'text-slate-400'}"><i data-lucide="archive" class="h-3.5 w-3.5"></i><span>Archived (${archivedPosts.length})</span></button>` : ''}
          </div>

          <div class="space-y-4">
            ${(state.dashboardTab === 'posts' || state.dashboardTab === 'reels')
        ? profileFeedSeq.length ? `
                    <div class="spici-profile-qa-grid grid grid-cols-2 md:grid-cols-3 gap-2 md:gap-1.5">
                      ${profileFeedSeq.map(({ post: p, repostedByUsername }) => `
                        <div class="group flex flex-col overflow-hidden rounded-xl border ${p.pinned && !repostedByUsername ? 'border-amber-400/60' : 'border-white/10'} bg-[#080D1C]">
                          ${(repostedByUsername || (p.pinned && !repostedByUsername)) ? `
                            <div class="flex items-center justify-between gap-1.5 px-2.5 pt-2 pb-1">
                              ${repostedByUsername ? `<span class="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/90 px-1.5 py-0.5 text-[9px] font-bold text-slate-950"><i data-lucide="repeat-2" class="h-2.5 w-2.5"></i>Repost</span>` : '<span></span>'}
                              ${p.pinned && !repostedByUsername ? `
                                <span class="inline-flex items-center gap-0.5 rounded-full bg-amber-400/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300" title="Pinned">
                                  <svg viewBox="0 0 24 24" class="h-2.5 w-2.5 fill-current" aria-hidden="true"><path d="M16 3a1 1 0 0 1 .7.29l4 4a1 1 0 0 1-.45 1.67l-3.47.87-3.44 3.44.52 3.12a1 1 0 0 1-.29.88l-.7.71a1 1 0 0 1-1.42 0L8.5 15.03l-4.24 4.24a1 1 0 0 1-1.42-1.42L7.08 13.6l-2.95-2.95a1 1 0 0 1 0-1.42l.71-.7a1 1 0 0 1 .88-.29l3.12.52 3.44-3.44.87-3.47A1 1 0 0 1 14 1.15l.08-.02A1 1 0 0 1 16 3Z"/></svg>
                                  <span>Pinned</span>
                                </span>
                              ` : ''}
                            </div>
                          ` : ''}
                          <button type="button" data-open-profile-post="${esc(p.id)}" data-profile-uid="${esc(profileUser.id)}" data-profile-list="posts" class="flex flex-1 flex-col justify-between w-full text-left">
                            ${p.image
            ? (isVideoMediaUrl(p.image)
              ? `<video src="${esc(p.image)}" muted playsinline preload="metadata" class="aspect-video w-full bg-black object-cover"></video>`
              : `<img src="${esc(p.image)}" alt="Q&amp;A" class="aspect-video w-full object-cover transition group-hover:scale-105" />`)
            : (() => {
              const { title, snippet } = extractPostTitleAndSnippet(p.text);
              return `<div class="flex w-full flex-col justify-start gap-1 p-2.5 overflow-hidden">
                                    ${title ? `<p class="spici-qa-card-title text-[12px] leading-snug">${esc(title)}</p>` : ''}
                                    ${snippet ? `<p class="spici-qa-card-snippet text-[11px] leading-snug">${esc(snippet)}</p>` : ''}
                                  </div>`;
            })()}
                            <div class="px-2.5 pb-2 pt-1">
                              <span class="inline-block rounded-full bg-black/65 px-2 py-0.5 text-[9px] font-bold text-amber-300">${esc(p.category)} • ${esc(formatRelativeTime(p, ''))}</span>
                            </div>
                          </button>
                        </div>
                      `).join('')}
                    </div>
                  ` : `<p class="text-center text-xs text-slate-500 py-6">${isOwnProfile ? 'No Q&amp;A yet. Tap + Create above to publish!' : `@${esc(profileUser.username)} hasn't shared Q&amp;A yet.`}</p>`
        : state.dashboardTab === 'tagged'
          ? taggedPosts.length ? taggedPosts.map(buildPostCardHTML).join('') : `<p class="text-center text-xs text-slate-500 py-6">No tagged Q&amp;A mentioning @${esc(profileUser.username)} yet.</p>`
          : (isOwnProfile && state.dashboardTab === 'drafts')
            ? myDrafts.length ? myDrafts.map((d) => `
                    <div class="surface rounded-2xl p-4 space-y-2">
                      <div class="flex items-center justify-between text-[10px]">
                        <span class="font-bold text-amber-300">Private Draft • ${esc(d.category)}</span>
                        <span class="text-slate-500">${esc(d.updatedAt)}</span>
                      </div>
                      <p class="text-xs text-slate-200">${esc(d.text)}</p>
                      <div class="flex gap-2 pt-1">
                        <button type="button" data-publish-draft="${esc(d.id)}" class="rounded-full bg-cyan-400 px-3 py-1 text-[11px] font-bold text-slate-950">Publish to Feed</button>
                        <button type="button" data-delete-draft="${esc(d.id)}" class="rounded-full border border-rose-500/30 px-3 py-1 text-[11px] text-rose-300">Delete</button>
                      </div>
                    </div>
                  `).join('') : `<p class="text-center text-xs text-slate-500 py-6">No private drafts yet. Save one from + Create → Q&amp;A!</p>`
            : (isOwnProfile && state.dashboardTab === 'archived')
              ? archivedPosts.length ? archivedPosts.map(buildPostCardHTML).join('') : `<p class="text-center text-xs text-slate-500 py-6">No archived Q&amp;A. Use the ⋯ menu on any of your Q&amp;A to archive it.</p>`
              : (isOwnProfile && state.dashboardTab === 'saved')
                ? savedPosts.length
                  ? `<div class="space-y-4">${savedPosts.map(buildPostCardHTML).join('')}</div>`
                  : `<p class="text-center text-xs text-slate-500 py-6">No saved Q&amp;A yet.</p>`
                : ''
      }
          </div>
        `;
  }

  // Founder Moderation Panel & Impact Metrics
  function renderAdminPanel() {
    const box = document.getElementById('admin-panel-content');
    const me = getCurrentUser();
    if (!me || (me.role !== 'founder' && me.role !== 'owner')) {
      box.innerHTML = `<div class="surface rounded-3xl p-6 text-center text-xs text-slate-400">Founder Moderation Panel is restricted to the #1 Founder account.</div>`;
      return;
    }
    const totalComments = state.posts.reduce((s, p) => s + p.comments.length, 0);
    const openQueries = state.queries.filter((q) => !q.answer);

    box.innerHTML = `
          <div class="surface rounded-3xl p-5 space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 class="font-display text-xl font-bold text-white">Founder Moderation &amp; Impact Panel</h2>
                <p class="text-xs text-slate-400">Private admin controls for ${esc(me.name)} (@${esc(me.username)})</p>
              </div>
              <div class="flex items-center gap-2">
                <a href="/api/admin/backup" target="_blank" class="rounded-full border border-emerald-400/40 bg-emerald-400/15 px-3 py-1 text-[11px] font-bold text-emerald-200 hover:bg-emerald-400/25">Download Backup</a>
                <a href="db-admin.html" class="rounded-full border border-cyan-400/40 bg-cyan-400/15 px-3 py-1 text-[11px] font-bold text-cyan-200 hover:bg-cyan-400/25">Live DB Console &rarr;</a>
                <span class="rounded-full bg-amber-400/15 px-3 py-1 text-[10px] font-bold text-amber-300">👑 #1 Founder</span>
              </div>
            </div>
            <div class="grid grid-cols-2 gap-2.5 text-center sm:grid-cols-4">
              <div class="rounded-2xl bg-[#05070E] p-3"><p class="font-display text-lg font-bold text-amber-300">${state.posts.length}</p><p class="text-[10px] text-slate-400">Weekly Reflections</p></div>
              <div class="rounded-2xl bg-[#05070E] p-3"><p class="font-display text-lg font-bold text-emerald-300">${getMutualCount()}</p><p class="text-[10px] text-slate-400">Mutual Pairs</p></div>
              <div class="rounded-2xl bg-[#05070E] p-3"><p class="font-display text-lg font-bold text-cyan-300">${totalComments}</p><p class="text-[10px] text-slate-400">Thoughtful Replies</p></div>
              <div class="rounded-2xl bg-[#05070E] p-3"><p class="font-display text-lg font-bold text-white">${state.answeredQueries.length}</p><p class="text-[10px] text-slate-400">Answered Queries</p></div>
            </div>
          </div>

          <div class="surface rounded-3xl p-5 space-y-3">
            <h3 class="text-xs font-bold uppercase tracking-wider text-amber-300">Feature a Reflection on Home Page</h3>
            <div class="space-y-2">
              ${state.posts.slice(0, 4).map((p) => `
                <div class="flex items-center justify-between gap-2 rounded-2xl bg-[#05070E] p-3 text-xs">
                  <p class="truncate text-slate-200">${esc(p.text)}</p>
                  <button type="button" data-feature-post="${esc(p.id)}" class="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold ${state.featuredPostId === p.id ? 'bg-emerald-400/20 text-emerald-300' : 'bg-amber-400 text-slate-950'}">${state.featuredPostId === p.id ? 'Featured ✓' : 'Feature'}</button>
                </div>
              `).join('')}
            </div>
          </div>

          <div class="surface rounded-3xl p-5 space-y-3">
            <h3 class="text-xs font-bold uppercase tracking-wider text-rose-300">Reported Posts (${state.reportedPosts.length})</h3>
            ${state.reportedPosts.length ? state.reportedPosts.map((r) => {
      const p = state.posts.find((x) => x.id === r.postId);
      return `<div class="rounded-2xl bg-[#05070E] p-3 text-xs space-y-2">
                <p class="text-slate-200">${p ? esc(p.text) : 'Post already removed'}</p>
                <div class="flex gap-2">
                  <button type="button" data-admin-remove-post="${esc(r.postId)}" class="rounded-full bg-rose-500/20 px-3 py-1 font-bold text-rose-300">Remove Post</button>
                  <button type="button" data-admin-dismiss-report="${esc(r.id)}" class="rounded-full border border-white/15 px-3 py-1 text-slate-300">Dismiss</button>
                </div>
              </div>`;
    }).join('') : '<p class="text-xs text-slate-500">All clear — no pending post reports.</p>'}
          </div>

          <div class="surface rounded-3xl p-5 space-y-3">
            <h3 class="text-xs font-bold uppercase tracking-wider text-cyan-300">Answer Incoming Queries (${openQueries.length})</h3>
            ${openQueries.length ? openQueries.map((q) => `
              <form class="admin-answer-query-form rounded-2xl bg-[#05070E] p-3 space-y-2 text-xs" data-query-id="${esc(q.id)}">
                <p class="font-bold text-white">${esc(q.name)} • <span class="text-cyan-300">${esc(q.topic)}</span></p>
                <p class="text-slate-300">${esc(q.message)}</p>
                <div class="flex gap-2">
                  <input type="text" required placeholder="Write answer to publish to Community Archive..." class="flex-1 rounded-xl border border-white/10 bg-[#0B1020] px-3 py-1.5 text-xs text-white" />
                  <button type="submit" class="rounded-xl bg-cyan-400 px-3 py-1.5 font-bold text-slate-950">Publish Answer</button>
                </div>
              </form>
            `).join('') : '<p class="text-xs text-slate-500">All incoming queries have been answered!</p>'}
          </div>
        `;
  }

  // ---------- SPICI BOT (CLEAN GEMINI UI + PRISM LOGO + AUTO LANGUAGE) ----------
  const SPICI_BOT_LOGO_SVG = `<svg viewBox="0 0 64 64" class="h-full w-full" aria-hidden="true"><defs><linearGradient id="spiciBotGrad" x1="0" y1="1" x2="1" y2="0"><stop offset="0%" stop-color="#d97706"/><stop offset="52%" stop-color="#0284c7"/><stop offset="100%" stop-color="#7c3aed"/></linearGradient></defs><rect width="64" height="64" rx="14" fill="#ffffff"/><text x="10" y="45" font-family="Georgia, serif" font-weight="800" font-size="35" fill="#0f172a">S</text><line x1="33" y1="50" x2="49" y2="14" stroke="url(#spiciBotGrad)" stroke-width="4.8" stroke-linecap="round"/><circle cx="52" cy="46" r="4.2" fill="#0f172a"/></svg>`;

  const TELUGU_ROMAN_REGEX = /\b(?:namaskaram|ela|elaga|enti|emiti|evaru|ekkada|eppudu|enduku|endukante|entha|ekkuva|thakkuva|nuvvu|meeru|nenu|memu|naaku|naku|neeku|meeku|cheppu|cheppandi|chepandi|matladu|matladandi|unnavu|unnaru|unnaanu|undhi|undi|ledu|kaadu|kadu|avunu|kavali|kaavali|gurinchi|kosam|manishi|bagunnanu|baagunnara|bagundi|baagundi|manchidi|telusu|theliyadu|theliyadhu|cheyali|cheyyi|cheyandi|chesthunnav|ivvu|ivvandi|chudu|chudandi|manasu|jeevitam|dhyanam|devudu|dharmam|prapancham|vishayam|samayam|koncham|chaala|chala|nijam|nijame|tappu|sare|devudu|telugu)\b|\btelugu\s+lo\b|\bem\s+(?:chest|ayindi|kavali|kavala|indi|ti)\b/i;

  function detectInputLanguage(text) {
    const s = String(text || '');
    if (/\b(?:speak|talk|reply|answer|chat|explain|say|write)\s+(?:to\s+me\s+)?in\s+telugu\b|\btelugu\s+lo\s+(?:matladu|cheppu|chepandi|cheppandi)\b/i.test(s)) return 'te-IN';
    if (/\b(?:speak|talk|reply|answer|chat|explain|say|write)\s+(?:to\s+me\s+)?in\s+hindi\b|\bhindi\s+me(?:in)?\s+(?:bolo|batao|baat)\b/i.test(s)) return 'hi-IN';
    if (/\b(?:speak|talk|reply|answer|chat|explain|say|write)\s+(?:to\s+me\s+)?in\s+english\b/i.test(s)) return 'en-IN';
    if (/[\u0C00-\u0C7F]/.test(s)) return 'te-IN';
    if (/[\u0900-\u097F]/.test(s)) return 'hi-IN';
    if (/[\u0B80-\u0BFF]/.test(s)) return 'ta-IN';
    if (/[\u0C80-\u0CFF]/.test(s)) return 'kn-IN';
    if (/[\u0D00-\u0D7F]/.test(s)) return 'ml-IN';
    if (/[\u0980-\u09FF]/.test(s)) return 'bn-IN';
    if (/[\u0A80-\u0AFF]/.test(s)) return 'gu-IN';
    if (/[\u0A00-\u0A7F]/.test(s)) return 'pa-IN';
    if (/[\u0B00-\u0B7F]/.test(s)) return 'or-IN';
    if (/[\u0400-\u04FF]/.test(s)) return 'ru-RU';
    if (/[\u0600-\u06FF]/.test(s)) return 'ar-SA';
    if (/[\u3040-\u30FF]/.test(s)) return 'ja-JP';
    if (/[\uAC00-\uD7AF]/.test(s)) return 'ko-KR';
    if (/[\u4E00-\u9FFF]/.test(s)) return 'zh-CN';
    if (TELUGU_ROMAN_REGEX.test(s)) return 'te-IN';
    if (/\b(kya|kaise|batao|hindi|kyon|bhagwan|samjhao)\b/i.test(s)) return 'hi-IN';
    if (/\b(privet|kak|chto|pochemu|spasibo)\b/i.test(s)) return 'ru-RU';
    return 'en-IN';
  }

  function retrieveVaultMatches(queryText) {
    const stop = new Set([
      'the', 'is', 'are', 'was', 'were', 'am', 'be', 'been', 'being', 'do', 'does', 'did', 'done',
      'in', 'at', 'of', 'and', 'or', 'to', 'a', 'an', 'for', 'with', 'on', 'by', 'as', 'if', 'so', 'no', 'up',
      'how', 'what', 'when', 'where', 'who', 'whom', 'which', 'why', 'this', 'that', 'these', 'those',
      'me', 'my', 'we', 'our', 'you', 'your', 'he', 'she', 'it', 'its', 'they', 'them',
      'explain', 'about', 'can', 'could', 'would', 'should', 'will', 'shall', 'may', 'might', 'must',
      'tell', 'give', 'show', 'like', 'want', 'need', 'think', 'know', 'have', 'has', 'had', 'make', 'very', 'just',
      'ela', 'enti', 'cheppu', 'kya', 'kaise', 'aur', 'ke', 'bare', 'batao', 'గురించి', 'చెప్పు', 'మరియు', 'ఏంటి', 'ఎలా'
    ]);
    const rawTokens = String(queryText || '')
      .toLowerCase()
      .replace(/@spici/g, ' ')
      .split(/[\s,.;:!?'"()/#]+/)
      .filter((w) => {
        if (!w || stop.has(w)) return false;
        const isAscii = /^[a-z0-9_]+$/.test(w);
        return isAscii ? w.length >= 3 : w.length >= 2;
      });
    if (!rawTokens.length) return [];

    const hasToken = (text, tok) => {
      const low = String(text || '').toLowerCase();
      if (/^[a-z0-9_]+$/.test(tok)) {
        const escTok = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`\\b${escTok}\\w{0,3}\\b`, 'i').test(low);
      }
      return low.includes(tok);
    };

    const pool = (state.knowledgeVault || []).map((k) => ({
      title: k.title,
      category: k.category,
      text: k.content,
      contentTe: k.contentTe || '',
      contentHi: k.contentHi || '',
      tags: k.tags || '',
      source: k.source || 'Spici Knowledge Vault'
    }));

    const scored = pool.map((item) => {
      let score = 0;
      rawTokens.forEach((tok) => {
        if (hasToken(item.title, tok)) score += 4;
        if (hasToken(item.tags, tok)) score += 4;
        else if (hasToken(item.text, tok)) score += 1;
      });
      return { item, score };
    }).filter((x) => x.score >= 4).sort((a, b) => b.score - a.score);
    return scored.slice(0, 1).map((x) => x.item);
  }

  function checkConversationalOrMoralIntent(queryText, lang) {
    const q = String(queryText || '').toLowerCase().trim();
    if (/^(hi|hello|hey|namaste|నమస్తే|नमस्ते|привет)[!.\s]*$/i.test(q)) {
      return lang === 'te-IN' ? 'నమస్తే' : lang === 'hi-IN' ? 'नमस्ते' : lang === 'ru-RU' ? 'Привет' : 'Namaste';
    }
    if (/^(how are you|ఎలా ఉన్నావు|कैसे हो|как дела)[?!.\s]*$/i.test(q)) {
      return lang === 'te-IN' ? 'బాగున్నాను, మీకు ఎలా సహాయం చేయగలను?' : lang === 'hi-IN' ? 'मैं ठीक हूँ, बताइए आपकी क्या मदद करूँ?' : lang === 'ru-RU' ? 'Всё хорошо! Чем помочь?' : 'Doing well — what would you like to explore?';
    }
    if (/^(who are you|what is your name|నీ పేరు ఏంటి|तुम्हारा नाम क्या है)[?!.\s]*$/i.test(q)) {
      return 'Spici';
    }
    if (/\b(betting|bet|gambling|gamble|casino|lottery|wagering|బెట్టింగ్|జూదం|सट्टा|जुआ)\b/i.test(q)) {
      return lang === 'te-IN'
        ? 'లేదు. బెట్టింగ్ అత్యాశ, అనిశ్చితిపై ఆధారపడుతుంది; నిజమైన ప్రగతి నిజాయితీ కృషి మరియు స్పష్టమైన ఆలోచనతోనే వస్తుంది.'
        : lang === 'hi-IN'
          ? 'नहीं। सट्टा और जुआ लालच व अस्थिरता बढ़ाते हैं; सच्ची प्रगति ईमानदार मेहनत और स्पष्ट बुद्धि से होती है।'
          : 'No. Betting risks hard-earned stability on chance and greed; real progress comes from disciplined effort and clarity.';
    }
    if (/\b(smoking|cigarette|alcohol|drinking|drugs|addiction|ధూమపానం|మద్యం|सिगरेट|शराब|नशा)\b/i.test(q) && /\b(like|good|should|ok|okay|safe|మంచిదా|अच्छा|क्या)\b/i.test(q)) {
      return lang === 'te-IN'
        ? 'లేదు. ఇవి ఆరోగ్యాన్ని, మనస్సు నిగ్రహాన్ని దెబ్బతీస్తాయి — ఆరోగ్యం మరియు ఆత్మ-నియంత్రణే నిజమైన బలం.'
        : lang === 'hi-IN'
          ? 'नहीं। नशा स्वास्थ्य और मन के नियंत्रण को कमजोर करता है — संयम और स्पष्टता ही सच्ची शक्ति है।'
          : 'No. Addiction weakens both physical health and self-mastery; clarity and discipline keep you free.';
    }
    if (/\b(lying|lie|cheat|cheating|stealing|steal|అబద్ధం|మోసం|झूठ|धोखा)\b/i.test(q) && /\b(like|good|should|ok|okay|మంచిదా|अच्छा)\b/i.test(q)) {
      return lang === 'te-IN'
        ? 'లేదు. సత్యం మరియు నిజాయితీ లేకపోతే నమ్మకం నిలవదు.'
        : lang === 'hi-IN'
          ? 'नहीं। सत्य और ईमानदारी के बिना विश्वास और चरित्र नहीं टिकते।'
          : 'No. Without truth and integrity, trust cannot stand.';
    }
    return null;
  }

  function evalSimpleMath(queryText) {
    const cleaned = String(queryText || '')
      .replace(/^(what is|calculate|eval|solve|=)\s*/i, '')
      .replace(/[=?]+$/g, '')
      .replace(/×/g, '*')
      .replace(/÷/g, '/')
      .trim();
    if (!cleaned || !/^[\d.\s+\-*/%()]+$/.test(cleaned) || !/[+\-*/%]/.test(cleaned)) return null;
    try {
      const val = Function('"use strict"; return (' + cleaned + ')')();
      if (typeof val === 'number' && Number.isFinite(val)) return String(Number(val.toFixed(6)));
    } catch (e) { }
    return null;
  }

  function lookupInstantFact(queryText) {
    const q = String(queryText || '').toLowerCase().trim();
    const facts = [
      { re: /\bfrance\b.*\bcapital\b|\bcapital\b.*\bfrance\b/, ans: 'Paris' },
      { re: /\bindia\b.*\bcapital\b|\bcapital\b.*\bindia\b/, ans: 'New Delhi' },
      { re: /\btelangana\b.*\bcapital\b|\bcapital\b.*\btelangana\b/, ans: 'Hyderabad' },
      { re: /\bandhra\b.*\bcapital\b|\bcapital\b.*\bandhra\b/, ans: 'Amaravati' },
      { re: /\bjapan\b.*\bcapital\b|\bcapital\b.*\bjapan\b/, ans: 'Tokyo' },
      { re: /\b(uk|england|united kingdom|britain)\b.*\bcapital\b|\bcapital\b.*\b(uk|england|united kingdom|britain)\b/, ans: 'London' },
      { re: /\b(usa|america|united states)\b.*\bcapital\b|\bcapital\b.*\b(usa|america|united states)\b/, ans: 'Washington, D.C.' },
      { re: /\bspeed of light\b/, ans: '299,792,458 m/s' },
      { re: /\bwhen\b.*\bspici\b.*\b(founded|started|created|established)\b|\bspici\b.*\b(founding|founded)\b.*\bdate\b/, ans: '27/11/2026' },
      { re: /\bwho\b.*\b(founded|created|founder|started|made)\b.*\bspici\b/, ans: 'Vanam Shiva Kumar' },
      { re: /సృష్టి.*(ఎలా|జరిగింది)/, ans: 'సైన్స్ ప్రకారం సుమారు 13.8 బిలియన్ ఏళ్ల క్రితం బిగ్ బ్యాంగ్ ద్వారా విశ్వం ఆవిర్భవించింది; ఆధ్యాత్మిక దృష్టిలో ఆ మహాశక్తి నుంచే చైతన్యం, జీవం విస్తరించాయి.' },
      { re: /క్వాంటం.*ఆధ్యాత్మిక|ఆధ్యాత్మిక.*క్వాంటం/, ans: 'క్వాంటం ఫిజిక్స్ విశ్వంలోని కణాలు మరియు శక్తి అంతర్లీనంగా ఒకదానితో ఒకటి ముడిపడి ఉన్నాయని చూపిస్తుంది; ఆధ్యాత్మికత కూడా సర్వజీవుల్లో ఒకే సత్యం ఉందని అంతర్గతంగా అనుభవిస్తుంది.' }
    ];
    const hit = facts.find((f) => f.re.test(q));
    return hit ? hit.ans : null;
  }

  function generateSpiciBotReply(queryText, mediaInfo, postContext) {
    const lang = detectInputLanguage(queryText);

    // Exact direct answer mode (no fluff, no headings) for math, direct facts & moral/conversational intents
    if (!mediaInfo && !postContext) {
      const mathAns = evalSimpleMath(queryText);
      if (mathAns !== null) return { text: mathAns, sources: [], lang, matched: true };
      const convAns = checkConversationalOrMoralIntent(queryText, lang);
      if (convAns !== null) return { text: convAns, sources: [], lang, matched: true };
      const factAns = lookupInstantFact(queryText);
      if (factAns !== null) return { text: factAns, sources: [], lang, matched: true };
    }

    const combinedQuery = `${queryText || ''} ${postContext ? postContext.text + ' ' + postContext.category : ''}`.trim();
    const matches = retrieveVaultMatches(combinedQuery);
    const sources = matches.map((m) => m.source);

    let reply = '';
    if (mediaInfo) {
      reply += lang === 'te-IN'
        ? `మీ ${mediaInfo.type === 'video' ? 'వీడియో' : 'ఇమేజ్'} ("${mediaInfo.name}") తీసుకున్నాను. `
        : lang === 'hi-IN'
          ? `आपकी ${mediaInfo.type === 'video' ? 'वीडियो' : 'इमेज'} ("${mediaInfo.name}") देख ली है। `
          : `Received your ${mediaInfo.type} ("${mediaInfo.name}"). `;
    }

    if (matches.length) {
      const m = matches[0];
      if (lang === 'te-IN') {
        reply += m.contentTe || m.text;
      } else if (lang === 'hi-IN') {
        reply += m.contentHi || m.text;
      } else {
        reply += `${m.text}`;
      }
      return { text: reply, sources: [...new Set(sources)], lang, matched: true };
    }
    if (postContext) {
      reply += lang === 'te-IN'
        ? `ఈ ${postContext.category} పోస్ట్ ఆధ్యాత్మిక స్పష్టత మరియు శాస్త్రీయ ఆలోచనను కలుపుతుంది.`
        : lang === 'hi-IN'
          ? `यह ${postContext.category} पोस्ट आध्यात्मिक स्पष्टता और वैज्ञानिक सोच को जोड़ती है।`
          : `This ${postContext.category} reflection bridges inner stillness with empirical inquiry.`;
      sources.push('Spici Founder Style');
      return { text: reply, sources: [...new Set(sources)], lang, matched: true };
    }

    // Concise, non-repetitive Spici fallback if offline lookup finds nothing
    const fallbacks = {
      'te-IN': 'నిజాయితీగా మీ కర్తవ్యాన్ని నిర్వర్తిస్తూ, స్పష్టమైన శాస్త్రీయ ఆలోచనతో ముందుకు సాగండి.',
      'hi-IN': 'सत्य और स्पष्ट वैज्ञानिक दृष्टि के साथ अपना कर्तव्य निभाना ही सर्वोत्तम मार्ग है।',
      'ru-RU': 'Ищите истину спокойно и честно — ясность ума и верность делу ведут к пониманию.',
      'en-IN': 'Seek truth with a calm mind, clear evidence, and honest action.'
    };
    reply += fallbacks[lang] || fallbacks['en-IN'];
    return { text: reply, sources: [], lang, matched: false };
  }

  async function fetchWikipediaSummary(queryText, langCode) {
    if (/\b(how\s+to|how\s+do|how\s+can|recipe|steps\s+to|make\s+|cook\s+|prepare\s+|write\s+a\s+|build\s+a\s+|create\s+a\s+)\b/i.test(String(queryText || ''))) {
      return null;
    }
    const cleanQ = String(queryText || '')
      .replace(/^(what is|who is|where is|when was|how does|how did|explain|tell me about|define|meaning of|what are|who was)\s+/i, '')
      .replace(/(గురించి చెప్పు|అంటే ఏమిటి|అంటే ఏంటి|ఎలా జరిగింది|ప్రాముఖ్యత ఏంటి|ఏంటి|చెప్పు|क्या है|कौन है|बताओ|के बारे में बताओ|что такое|кто такой)/gi, '')
      .replace(/[?!.,।]+/g, ' ')
      .trim();
    if (!cleanQ) return null;
    const wikiLang = String(langCode || 'en-IN').split('-')[0].toLowerCase();
    const tryWiki = async (wl) => {
      const searchUrl = `https://${wl}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(cleanQ)}&utf8=1&format=json&origin=*&srlimit=1`;
      const sResp = await fetch(searchUrl);
      if (!sResp.ok) return null;
      const sData = await sResp.json();
      const hit = sData && sData.query && sData.query.search && sData.query.search[0];
      if (!hit || !hit.title) return null;
      const sumUrl = `https://${wl}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hit.title)}`;
      const sumResp = await fetch(sumUrl);
      if (!sumResp.ok) return null;
      const sumData = await sumResp.json();
      const extract = String((sumData && sumData.extract) || '').trim();
      if (!extract) return null;
      const sentences = extract.match(/[^.!?।]+[.!?।]+/g) || [extract];
      const shortText = sentences.slice(0, 2).join(' ').trim();
      return { text: shortText.length > 320 ? shortText.slice(0, 317) + '...' : shortText, sources: [], lang: langCode };
    };
    try {
      const primary = await tryWiki(wikiLang);
      if (primary) return primary;
      if (wikiLang !== 'en') return await tryWiki('en');
    } catch (e) { }
    return null;
  }

  function saveBotMessageToSession(userMsg, botMsg) {
    if (state.botTempMode) return;
    if (!Array.isArray(state.botSessions)) state.botSessions = [];
    const cleanMsgs = (state.botMessages || []).filter((m) => m && (m.text || m.media) && !m.statusText);
    let sess = state.activeBotSessionId ? state.botSessions.find((s) => s.id === state.activeBotSessionId) : null;
    if (!sess) {
      const titleText = String((userMsg && userMsg.text) || 'New Chat').slice(0, 48);
      const sid = state.activeBotSessionId || ('bs-' + Date.now());
      sess = { id: sid, title: titleText, updatedAt: 'Just now', messages: [] };
      state.botSessions.unshift(sess);
      state.activeBotSessionId = sess.id;
    }
    sess.messages = structuredClone(cleanMsgs);
    sess.updatedAt = 'Just now';
    if (getCurrentUser()) {
      spiciApi('/api/agent/sessions', {
        method: 'POST',
        body: {
          id: sess.id,
          title: sess.title,
          messages: sess.messages,
          modelMode: 'auto',
          updatedLabel: 'Just now'
        }
      }).then((d) => {
        if (Array.isArray(d.sessions)) { state.botSessions = d.sessions; saveState(); }
      }).catch(() => { });
    }
  }

  let voiceGreetingPersistedSessionId = null;
  let voicePersistChain = Promise.resolve();

  function syncCurrentVoiceSessionToStore(defaultTitle) {
    if (state.botTempMode) return null;
    if (!Array.isArray(state.botSessions)) state.botSessions = [];
    const cleanMsgs = (state.botMessages || []).filter((m) => m && (m.text || m.media) && !m.statusText);
    if (!state.activeBotSessionId) {
      state.activeBotSessionId = 'bs-' + Date.now();
    }
    let sessIdx = state.botSessions.findIndex((s) => s.id === state.activeBotSessionId);
    let sess = sessIdx >= 0 ? state.botSessions[sessIdx] : null;
    if (!sess) {
      const shortDate = new Date().toLocaleDateString([], { month: 'short', day: 'numeric' });
      sess = {
        id: state.activeBotSessionId,
        title: defaultTitle || `Voice Chat - ${shortDate}`,
        updatedAt: 'Just now',
        mode: 'voice',
        messages: []
      };
      state.botSessions.unshift(sess);
    } else if (sessIdx > 0) {
      state.botSessions.splice(sessIdx, 1);
      state.botSessions.unshift(sess);
    }
    sess.messages = structuredClone(cleanMsgs);
    sess.updatedAt = 'Just now';
    saveState();
    return sess;
  }

  function persistSessionRecord(sess, { keepalive = false } = {}) {
    if (!sess || state.botTempMode || !getCurrentUser() || !Array.isArray(sess.messages) || !sess.messages.length) {
      return Promise.resolve(null);
    }
    const payload = JSON.stringify({
      id: sess.id,
      title: sess.title,
      messages: sess.messages,
      modelMode: 'auto',
      updatedLabel: 'Just now'
    });
    if (keepalive && typeof fetch === 'function') {
      try {
        fetch('/api/agent/sessions', {
          method: 'POST',
          credentials: 'same-origin',
          keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: payload
        }).catch(() => {});
      } catch {}
      return Promise.resolve(null);
    }
    voicePersistChain = voicePersistChain
      .then(() => spiciApi('/api/agent/sessions', {
        method: 'POST',
        body: JSON.parse(payload)
      }))
      .then((d) => {
        if (d && Array.isArray(d.sessions)) {
          state.botSessions = d.sessions;
          saveState();
          if (state.appTab === 'bot') {
            renderBotView();
            if (window.lucide) window.lucide.createIcons();
          }
        }
        return d;
      })
      .catch(() => null);
    return voicePersistChain;
  }

  window.SpiciVoiceSessionBridge = {
    getUser() {
      return getCurrentUser();
    },
    hasExistingMessages() {
      return (state.botMessages || []).some((m) => m && (m.text || m.media) && !m.statusText);
    },
    getHistory() {
      return (state.botMessages || [])
        .filter((m) => m && m.text && !m.statusText)
        .slice(-16)
        .map((m) => ({
          role: m.role === 'user' ? 'user' : 'assistant',
          content: String(m.text || '').trim()
        }));
    },
    onVoiceSessionStart({ greetingText, greetingTurnId } = {}) {
      const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const shortDate = new Date().toLocaleDateString([], { month: 'short', day: 'numeric' });
      if (!state.botTempMode && !state.activeBotSessionId) {
        state.activeBotSessionId = 'bs-' + Date.now();
      }
      const sid = state.activeBotSessionId || null;
      const shouldAppendGreeting = Boolean(greetingText)
        && (state.botMessages || []).length === 0
        && (!sid || voiceGreetingPersistedSessionId !== sid);
      if (shouldAppendGreeting) {
        if (sid) voiceGreetingPersistedSessionId = sid;
        state.botMessages.push({
          id: greetingTurnId || ('bm-b-' + Date.now()),
          role: 'bot',
          text: String(greetingText),
          mode: 'voice',
          statusText: '',
          sources: [],
          steps: [],
          actionsTaken: [],
          modelUsed: 'Spici AI',
          time: nowLabel
        });
      }
      const sess = syncCurrentVoiceSessionToStore(`Voice Chat - ${shortDate}`);
      if (state.appTab === 'bot') {
        renderBotView();
        if (window.lucide) window.lucide.createIcons();
      }
      if (sess) persistSessionRecord(sess);
      return sid;
    },
    onVoiceTurn({ role, text, turnId } = {}) {
      const cleanText = String(text || '').trim();
      if (!cleanText) return;
      const normRole = role === 'user' ? 'user' : 'bot';
      const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const existing = turnId ? (state.botMessages || []).find((m) => m && m.id === turnId) : null;
      if (existing) {
        existing.text = cleanText;
        existing.mode = 'voice';
      } else {
        state.botMessages.push({
          id: turnId || ('bm-' + (normRole === 'user' ? 'u' : 'b') + '-' + Date.now()),
          role: normRole,
          text: cleanText,
          mode: 'voice',
          statusText: '',
          sources: [],
          steps: [],
          actionsTaken: [],
          modelUsed: normRole === 'bot' ? 'Spici AI' : undefined,
          time: nowLabel
        });
      }
      const sess = syncCurrentVoiceSessionToStore();
      if (sess && normRole === 'user' && (!sess.title || sess.title.startsWith('Voice Chat') || sess.title === 'New Chat')) {
        sess.title = cleanText.slice(0, 48) || sess.title;
        saveState();
      }
      if (state.appTab === 'bot') {
        renderBotView();
        if (window.lucide) window.lucide.createIcons();
        const listEl = document.getElementById('bot-messages-list');
        if (listEl) listEl.scrollTop = listEl.scrollHeight;
      }
      if (sess) persistSessionRecord(sess);
    },
    flush({ keepalive = false } = {}) {
      const sess = syncCurrentVoiceSessionToStore();
      if (sess) return persistSessionRecord(sess, { keepalive });
      return Promise.resolve(null);
    }
  };

  async function askLiveGeminiIfConfigured(queryText, mediaInfo, fallbackRes, history = []) {
    const key = state.aiConfig && state.aiConfig.geminiKey ? state.aiConfig.geminiKey.trim() : '';
    if (!key) return fallbackRes;
    try {
      const vaultContext = (state.knowledgeVault || []).map((k) => `- ${k.title}: ${k.content}`).join('\n');
      const sys = [
        state.aiConfig.styleRule || '',
        'CORE RULE: Base moral and life guidance on timeless ethics of duty, integrity, selfless action, steadiness, and compassion — NEVER name epics or characters by name.',
        'FORMAT RULE: Reply in the EXACT language of the user (English, Telugu, Hindi, Tamil, Russian, or any language). Give ONLY the exact, simple, short, direct answer with zero fluff or headings.',
        'SPICI KNOWLEDGE VAULT:\n' + vaultContext
      ].filter(Boolean).join('\n\n');
      const contents = [];
      for (const h of (Array.isArray(history) ? history.slice(-12) : [])) {
        const hTxt = h && h.text ? String(h.text).trim() : '';
        if (!hTxt || h.statusText || /^(?:Live (?:AI|Gemini AI) (?:could not process|is geo-blocked)|Google Gemini API (?:credits|rate)|GEMINI_API_KEY is invalid)/i.test(hTxt)) continue;
        const role = h.role === 'user' ? 'user' : 'model';
        if (!contents.length && role !== 'user') continue;
        if (contents.length && contents[contents.length - 1].role === role) {
          contents[contents.length - 1].parts[0].text += '\n' + hTxt;
        } else {
          contents.push({ role, parts: [{ text: hTxt }] });
        }
      }
      const parts = [{ text: String(queryText || '').trim() }];
      if (mediaInfo && mediaInfo.type === 'image' && mediaInfo.url && mediaInfo.url.startsWith('data:image/')) {
        const m = mediaInfo.url.match(/^data:(image\/[^;]+);base64,(.+)$/);
        if (m) parts.push({ inlineData: { mimeType: m[1], data: m[2] } });
      }
      if (contents.length && contents[contents.length - 1].role === 'user') {
        contents[contents.length - 1].parts.push(...parts);
      } else {
        contents.push({ role: 'user', parts });
      }
      const resolvedLang = (fallbackRes && fallbackRes.lang) || (state.aiConfig && state.aiConfig.voiceLang) || 'en-IN';
      for (const modelId of ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3-flash-preview']) {
        const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${encodeURIComponent(key)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: sys }] },
            contents
          })
        });
        if (!resp.ok) continue;
        const data = await resp.json();
        const out = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts
          ? data.candidates[0].content.parts.map((p) => p.text || '').join('').trim()
          : '';
        if (out) return { text: out, sources: ['Spici AI'], modelUsed: 'Spici AI', lang: resolvedLang };
      }
    } catch (e) { }
    return fallbackRes;
  }

  function highlightPhraseInHtmlContainer(baseHtml, highlightPhrase) {
    const cleanPhrase = String(highlightPhrase || '').trim();
    if (!cleanPhrase || typeof document === 'undefined') return baseHtml;
    const container = document.createElement('div');
    container.innerHTML = baseHtml;

    const textNodes = [];
    let joined = '';
    const walk = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, null);
    let node;
    while ((node = walk.nextNode())) {
      if (node.parentElement && node.parentElement.closest('.spici-cite-icon, .spici-ref-pill, .spici-evidence-badge, .spici-followup-chips')) continue;
      const val = node.nodeValue || '';
      if (!val) continue;
      const start = joined.length;
      joined += val;
      textNodes.push({ node, start, end: joined.length });
    }
    if (!joined) return baseHtml;

    const normMap = [];
    let normJoined = '';
    for (let i = 0; i < joined.length; i++) {
      const ch = joined[i].toLowerCase();
      if (/[\p{L}\p{N}]/u.test(ch)) {
        normMap.push(i);
        normJoined += ch;
      }
    }
    const normTarget = cleanPhrase.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (!normTarget || normTarget.length < 2) return baseHtml;

    const matchNormIdx = normJoined.indexOf(normTarget);
    if (matchNormIdx < 0) return baseHtml;

    const rawStart = normMap[matchNormIdx];
    const rawEnd = normMap[matchNormIdx + normTarget.length - 1] + 1;

    for (let i = textNodes.length - 1; i >= 0; i--) {
      const tn = textNodes[i];
      if (tn.end <= rawStart || tn.start >= rawEnd) continue;
      const localStart = Math.max(0, rawStart - tn.start);
      const localEnd = Math.min(tn.node.nodeValue.length, rawEnd - tn.start);
      if (localEnd <= localStart) continue;

      const val = tn.node.nodeValue;
      const frag = document.createDocumentFragment();
      if (localStart > 0) frag.appendChild(document.createTextNode(val.slice(0, localStart)));
      const mark = document.createElement('mark');
      mark.className = 'spici-speaking-highlight rounded bg-amber-200/90 px-1 py-0.5 font-semibold text-slate-950';
      mark.textContent = val.slice(localStart, localEnd);
      frag.appendChild(mark);
      if (localEnd < val.length) frag.appendChild(document.createTextNode(val.slice(localEnd)));
      tn.node.parentNode.replaceChild(frag, tn.node);
    }
    return container.innerHTML;
  }

  function scrollBotVoiceHighlight() {
    const markEl = document.querySelector('#bot-messages-list .spici-speaking-highlight');
    if (markEl && typeof markEl.scrollIntoView === 'function') {
      markEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    const listEl = document.getElementById('bot-messages-list');
    if (listEl) listEl.scrollTop = listEl.scrollHeight;
  }

  if (typeof document !== 'undefined' && !window.__spiciCiteFaviconErrBound) {
    window.__spiciCiteFaviconErrBound = true;
    document.addEventListener('error', (ev) => {
      const img = ev && ev.target;
      if (!img || !img.classList || !img.classList.contains('spici-cite-favicon')) return;
      img.style.display = 'none';
      const fallback = img.nextElementSibling;
      if (fallback && fallback.classList && fallback.classList.contains('spici-cite-fallback')) {
        fallback.classList.remove('hidden');
      }
    }, true);
  }

  function getSpiciUrlHost(urlStr) {
    try {
      const u = new URL(String(urlStr || '').trim());
      return u.hostname.replace(/^www\./i, '');
    } catch {
      return '';
    }
  }

  function getSpiciSourceIconHTML(urlStr) {
    const host = getSpiciUrlHost(urlStr).toLowerCase();
    const globeSvg = '<svg viewBox="0 0 24 24" class="spici-cite-svg" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14.5 14.5 0 0 1 0 18M12 3a14.5 14.5 0 0 0 0 18"/></svg>';
    if (host.includes('github.com')) {
      return '<svg viewBox="0 0 24 24" class="spici-cite-svg" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.18-3.37-1.18-.45-1.15-1.11-1.46-1.11-1.46-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.9 1.52 2.34 1.08 2.91.83.09-.65.35-1.08.64-1.33-2.22-.25-4.56-1.11-4.56-4.95 0-1.09.39-1.99 1.03-2.69-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.03a9.56 9.56 0 0 1 5 0c1.91-1.3 2.75-1.03 2.75-1.03.55 1.38.2 2.4.1 2.65.64.7 1.03 1.6 1.03 2.69 0 3.85-2.34 4.7-4.57 4.95.36.31.68.92.68 1.85v2.75c0 .27.18.58.69.48A10 10 0 0 0 12 2Z"/></svg>';
    }
    if (host.includes('wikipedia.org')) {
      return '<svg viewBox="0 0 24 24" class="spici-cite-svg" fill="currentColor" aria-hidden="true"><path d="M4 6h3.2l2.6 8.2L12.4 7l2.5 7.2L17.6 6H20l-4.2 12h-1.7L12 11.7 9.9 18H8.2L4 6Z"/></svg>';
    }
    if (host.includes('arxiv.org')) {
      return '<svg viewBox="0 0 24 24" class="spici-cite-svg" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 19 17 5M7 5l10 14"/></svg>';
    }
    if (host.includes('youtube.com') || host === 'youtu.be') {
      return '<svg viewBox="0 0 24 24" class="spici-cite-svg" fill="currentColor" aria-hidden="true"><path d="M21.5 8.2a2.7 2.7 0 0 0-1.9-1.9C17.9 5.8 12 5.8 12 5.8s-5.9 0-7.6.5A2.7 2.7 0 0 0 2.5 8.2 28.5 28.5 0 0 0 2 12a28.5 28.5 0 0 0 .5 3.8 2.7 2.7 0 0 0 1.9 1.9c1.7.5 7.6.5 7.6.5s5.9 0 7.6-.5a2.7 2.7 0 0 0 1.9-1.9A28.5 28.5 0 0 0 22 12a28.5 28.5 0 0 0-.5-3.8ZM10 14.8V9.2l4.8 2.8-4.8 2.8Z"/></svg>';
    }
    if (host.includes('ncbi.nlm.nih.gov') || host.includes('pubmed')) {
      return '<svg viewBox="0 0 24 24" class="spici-cite-svg" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/><path d="M12 7v6M9 10h6"/></svg>';
    }
    if (host.includes('reddit.com')) {
      return '<svg viewBox="0 0 24 24" class="spici-cite-svg" fill="currentColor" aria-hidden="true"><circle cx="12" cy="13" r="7.5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="9.3" cy="12.5" r="1.1"/><circle cx="14.7" cy="12.5" r="1.1"/><path d="M9.5 15.5c1.5 1 3.5 1 5 0" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M12 5.5 14 3l2.5.7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
    }
    if (host === 'google.com' || host.endsWith('.google.com')) {
      return '<svg viewBox="0 0 24 24" class="spici-cite-svg" fill="currentColor" aria-hidden="true"><path d="M21.35 11.1h-9.17v2.73h5.51c-.24 1.45-1.69 4.24-5.51 4.24a6.1 6.1 0 1 1 0-12.2c1.82 0 3.04.77 3.74 1.44l2.55-2.46A9.4 9.4 0 0 0 12.18 2a9.82 9.82 0 1 0 0 19.64c5.66 0 9.42-3.98 9.42-9.58 0-.64-.07-1.13-.25-1.96Z"/></svg>';
    }
    if (host) {
      return `<img src="https://www.google.com/s2/favicons?domain=${esc(host)}&sz=32" alt="" class="spici-cite-favicon" loading="lazy" />${globeSvg.replace('class="spici-cite-svg"', 'class="spici-cite-svg spici-cite-fallback hidden"')}`;
    }
    return globeSvg;
  }

  function renderInlineCiteIconHTML(rawUrl, rawLabel = '') {
    const cleanUrl = String(rawUrl || '').replace(/&amp;/g, '&').trim();
    if (!/^https?:\/\//i.test(cleanUrl)) return '';
    const host = getSpiciUrlHost(cleanUrl) || 'source';
    const cleanLabel = String(rawLabel || '').trim();
    const isGenericLabel = !cleanLabel || /^(?:source|cite|ref|reference|link|\d+)$/i.test(cleanLabel);
    const title = isGenericLabel ? host : `${host} — ${cleanLabel}`;
    return `<a href="${esc(cleanUrl)}" target="_blank" rel="noopener noreferrer" class="spici-cite-icon" title="${esc(title)}" aria-label="${esc(title)}">${getSpiciSourceIconHTML(cleanUrl)}</a>`;
  }

  function renderReferencePillHTML(rawLine) {
    const text = String(rawLine || '').trim();
    const mdMatch = text.match(/^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)(.*)$/i);
    if (mdMatch) {
      const label = mdMatch[1].trim();
      const url = mdMatch[2].trim();
      const host = getSpiciUrlHost(url) || 'source';
      const pillLabel = /^(?:source|cite|ref|reference|link|\d+)$/i.test(label) ? host : label;
      return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" class="spici-ref-pill" title="${esc(host)}">${getSpiciSourceIconHTML(url)}<span class="spici-ref-pill-label">${esc(pillLabel)}</span></a>`;
    }
    const parenUrlMatch = text.match(/^(.*?)\s*\((https?:\/\/[^\s)]+)\)\s*$/i);
    if (parenUrlMatch) {
      const title = parenUrlMatch[1].replace(/[—–-]\s*$/, '').trim();
      const url = parenUrlMatch[2].trim();
      const host = getSpiciUrlHost(url) || 'source';
      const pillLabel = title || host;
      return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" class="spici-ref-pill" title="${esc(host)}">${getSpiciSourceIconHTML(url)}<span class="spici-ref-pill-label">${esc(pillLabel)}</span></a>`;
    }
    const bareUrlMatch = text.match(/^(https?:\/\/[^\s<)]+)$/i);
    if (bareUrlMatch) {
      const url = bareUrlMatch[1].trim();
      const host = getSpiciUrlHost(url) || 'source';
      return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" class="spici-ref-pill" title="${esc(host)}">${getSpiciSourceIconHTML(url)}<span class="spici-ref-pill-label">${esc(host)}</span></a>`;
    }
    return null;
  }

  function matchSpiciSectionHeading(rawLine) {
    const line = String(rawLine || '').trim();
    if (!line) return null;
    let label = '';
    const mdHeading = line.match(/^#{1,6}\s+(.+?)\s*:?\s*$/);
    const boldHeading = line.match(/^\*\*([^*\n]+)\*\*\s*:?\s*$/);
    if (mdHeading) {
      label = mdHeading[1].replace(/\*\*/g, '').trim();
    } else if (boldHeading) {
      label = boldHeading[1].trim();
    } else {
      return null;
    }
    const norm = label.toLowerCase().replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, '').replace(/\s+/g, ' ').trim();
    if (norm === 'direct answer') return { variant: 'plain', title: '' };
    if (norm === 'ancient insight' || norm === 'ancient & textual insight' || norm === 'ancient knowledge & evidence' || norm === 'ప్రాచీన జ్ఞానం' || norm === 'ప్రాచీన జ్ఞానం & ఆధారాలు' || norm === 'प्राचीन ज्ञान और प्रमाण') {
      return { variant: 'ancient', title: label };
    }
    if (norm === 'modern science' || norm === 'historical & archaeological evidence' || norm === 'modern science & historical evidence' || norm === 'ఆధునిక విజ్ఞానం & చారిత్రక ఆధారాలు' || norm === 'आधुनिक विज्ञान और ऐतिहासिक प्रमाण') {
      return { variant: 'science', title: label };
    }
    if (norm === 'critical validation' || norm === 'evidence analysis & comparison' || norm === 'ఆధారాల విశ్లేషణ & పోలిక' || norm === 'प्रमाण विश्लेषण और तुलना') {
      return { variant: 'validation', title: label };
    }
    if (norm === 'key breakdown') return { variant: 'breakdown', title: label };
    if (norm === 'references' || norm === 'ఆధారాలు' || norm === 'संदर्भ') return { variant: 'references', title: label };
    return null;
  }

  function formatInlineMarkdownSafe(rawText, { isStreaming = false } = {}) {
    let src = String(rawText || '');
    if (isStreaming) {
      // Avoid flashing incomplete raw URLs or unclosed markdown links during live SSE streaming
      src = src
        .replace(/\[[^\]\n]*\]\(https?:\/\/[^\s)]*$/i, '')
        .replace(/\[(?:source|cite|ref|reference|link|\d+)?$/i, '');
    }
    const linkTokens = [];
    src = src.replace(/!\[([^\]\n]*)\]\(((?:https?:\/\/|\/uploads\/)[^\s)]+)\)/gi, (_, alt, url) => {
      const idx = linkTokens.length;
      const cleanAlt = String(alt || '').trim();
      linkTokens.push(
        `<figure class="my-2 overflow-hidden rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03]"><img src="${esc(url)}" alt="${esc(cleanAlt || 'Spici AI Media')}" loading="lazy" class="max-h-72 w-full object-cover" />${cleanAlt ? `<figcaption class="px-3 py-1.5 text-[11px] text-slate-500 dark:text-slate-400">${esc(cleanAlt)}</figcaption>` : ''}</figure>`
      );
      return `\u0000SPICICITE${idx}\u0000`;
    });
    src = src.replace(/\[\[\s*MAP_PLACE\s*:([^|\]]+)\|([^|\]]*)\|([^\]]+)\]\]/gi, (_, name, addr, url) => {
      const idx = linkTokens.length;
      const safeUrl = /^https?:\/\//i.test(String(url || '').trim()) ? String(url).trim() : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(String(name || '').trim())}`;
      linkTokens.push(
        `<a href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer" class="my-1.5 flex items-center justify-between gap-2.5 rounded-2xl border border-sky-200 bg-sky-50/80 px-3 py-2 text-xs text-slate-900 transition hover:bg-sky-100/80 dark:border-sky-400/25 dark:bg-sky-950/30 dark:text-slate-100"><span class="flex min-w-0 items-center gap-2"><span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sky-600 text-white text-xs">📍</span><span class="min-w-0"><span class="block truncate font-bold">${esc(String(name || '').trim())}</span>${String(addr || '').trim() ? `<span class="block truncate text-[11px] text-slate-600 dark:text-slate-300">${esc(String(addr || '').trim())}</span>` : ''}</span></span><span class="shrink-0 rounded-full bg-white px-2.5 py-1 text-[10px] font-bold text-sky-700 shadow-xs dark:bg-slate-800 dark:text-sky-300">Maps →</span></a>`
      );
      return `\u0000SPICICITE${idx}\u0000`;
    });
    src = src.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) => {
      const idx = linkTokens.length;
      linkTokens.push(renderInlineCiteIconHTML(url, label));
      return `\u0000SPICICITE${idx}\u0000`;
    });
    src = src.replace(/(^|[\s(>])(https?:\/\/[^\s<)]+)/g, (_, prefix, url) => {
      const cleanedUrl = url.replace(/[.,;!?]+$/, '');
      const trailingPunct = url.slice(cleanedUrl.length);
      const idx = linkTokens.length;
      linkTokens.push(renderInlineCiteIconHTML(cleanedUrl, ''));
      return `${prefix}\u0000SPICICITE${idx}\u0000${trailingPunct}`;
    });

    let html = esc(src);
    html = html.replace(/`([^`\n]+)`/g, '<code class="spici-inline-code">$1</code>');
    html = html.replace(/\*\*([^*\n]+)\*\*/g, '<strong class="font-bold text-slate-900 dark:text-slate-100">$1</strong>');
    html = html.replace(/\*([^*\n]+)\*/g, '<em class="italic">$1</em>');
    html = html.replace(/\u0000SPICICITE(\d+)\u0000/g, (_, idx) => linkTokens[Number(idx)] || '');
    return html;
  }

  function renderSpiciBodyLinesHTML(rawLines, { compactList = false, isStreaming = false } = {}) {
    const out = [];
    let listTag = '';
    let inCode = false;
    let codeLines = [];

    const closeList = () => {
      if (listTag) { out.push(`</${listTag}>`); listTag = ''; }
    };
    const closeCode = () => {
      if (inCode) {
        out.push(`<pre class="spici-code-block"><code>${esc(codeLines.join('\n'))}</code></pre>`);
        inCode = false;
        codeLines = [];
      }
    };

    for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx++) {
      const rawLine = rawLines[lineIdx];
      const trimmed = String(rawLine || '').trim();
      if (/^```/.test(trimmed)) {
        closeList();
        if (inCode) closeCode();
        else { inCode = true; codeLines = []; }
        continue;
      }
      if (inCode) {
        codeLines.push(rawLine);
        continue;
      }
      // Markdown Table detection: | Header | ... | followed by | --- | --- |
      if (/^\|.+\|$/.test(trimmed) && lineIdx + 1 < rawLines.length && /^\|[\s:-]+\|/.test(String(rawLines[lineIdx + 1] || '').trim())) {
        closeList();
        const splitRow = (r) => String(r || '').trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
        const headers = splitRow(trimmed);
        lineIdx += 2; // skip header & separator
        const bodyRows = [];
        while (lineIdx < rawLines.length && /^\|.+\|$/.test(String(rawLines[lineIdx] || '').trim())) {
          bodyRows.push(splitRow(rawLines[lineIdx]));
          lineIdx++;
        }
        lineIdx--; // adjust for outer loop increment
        out.push(`
              <div class="my-2.5 overflow-x-auto rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-slate-900/50">
                <table class="w-full border-collapse text-left text-xs">
                  <thead class="bg-slate-50 dark:bg-white/[0.04]">
                    <tr>${headers.map((h) => `<th class="border-b border-slate-200 px-3 py-2 font-bold text-slate-800 dark:border-white/10 dark:text-slate-100">${formatInlineMarkdownSafe(h, { isStreaming })}</th>`).join('')}</tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100 dark:divide-white/[0.06]">
                    ${bodyRows.map((row) => `<tr>${row.map((cell) => `<td class="px-3 py-2 text-slate-700 dark:text-slate-300 align-top">${formatInlineMarkdownSafe(cell, { isStreaming })}</td>`).join('')}</tr>`).join('')}
                  </tbody>
                </table>
              </div>
            `);
        continue;
      }
      const ulMatch = trimmed.match(/^[-*•]\s+(.+)$/);
      const olMatch = !ulMatch ? trimmed.match(/^\d+\.\s+(.+)$/) : null;
      if (ulMatch || olMatch) {
        const nextTag = olMatch ? 'ol' : 'ul';
        if (listTag && listTag !== nextTag) closeList();
        if (!listTag) {
          const cls = compactList
            ? 'spici-ref-list'
            : (nextTag === 'ol' ? 'list-decimal pl-5 space-y-1 my-1' : 'list-disc pl-4 space-y-1 my-1');
          out.push(`<${nextTag} class="${cls}">`);
          listTag = nextTag;
        }
        const itemText = (ulMatch || olMatch)[1];
        const refPill = compactList ? renderReferencePillHTML(itemText) : null;
        out.push(`<li>${refPill || formatInlineMarkdownSafe(itemText, { isStreaming })}</li>`);
      } else {
        closeList();
        if (/^#{1,3}\s+(.+)$/.test(trimmed)) {
          out.push(`<p class="font-bold text-sky-700 dark:text-sky-300 pt-1">${formatInlineMarkdownSafe(trimmed.replace(/^#{1,3}\s+/, ''), { isStreaming })}</p>`);
        } else if (/^(?:💡\s*)?(?:My suggestion|Pro Tip)\s*:/i.test(trimmed)) {
          out.push(`<div class="my-2 rounded-2xl border border-amber-200 bg-amber-50/85 px-3.5 py-2.5 text-xs leading-relaxed text-amber-950 dark:border-amber-400/25 dark:bg-amber-950/30 dark:text-amber-100">${formatInlineMarkdownSafe(trimmed, { isStreaming })}</div>`);
        } else if (trimmed) {
          const refPill = compactList ? renderReferencePillHTML(trimmed) : null;
          out.push(refPill ? `<div class="my-0.5">${refPill}</div>` : `<p>${formatInlineMarkdownSafe(trimmed, { isStreaming })}</p>`);
        }
      }
    }
    closeList();
    closeCode();
    return out.join('');
  }

  const SPICI_EVIDENCE_META = {
    SUPPORTED: { cls: 'supported', label: 'Scientifically Supported' },
    PARTIAL: { cls: 'partial', label: 'Partially Supported' },
    PHILOSOPHICAL: { cls: 'philosophical', label: 'Philosophical & Traditional' },
    UNSUPPORTED: { cls: 'unsupported', label: 'No Scientific Evidence' }
  };

  function extractSpiciBalancedTagBlocks(rawText, tagName) {
    const src = String(rawText || '');
    const prefixRe = new RegExp(`\\[\\[\\s*${tagName}\\s*:`, 'gi');
    const payloads = [];
    let cleaned = '';
    let cursor = 0;
    let match;
    while ((match = prefixRe.exec(src)) !== null) {
      cleaned += src.slice(cursor, match.index);
      let i = match.index + match[0].length;
      let foundAny = false;

      while (i < src.length) {
        while (i < src.length && /[\s,]/.test(src[i])) i++;
        if (src[i] !== '{' && src[i] !== '[') break;

        const startIdx = i;
        const openCh = src[i];
        const closeCh = openCh === '{' ? '}' : ']';
        let depth = 0;
        let inStr = false;
        let escaped = false;

        while (i < src.length) {
          const ch = src[i];
          if (inStr) {
            if (escaped) escaped = false;
            else if (ch === '\\') escaped = true;
            else if (ch === '"') inStr = false;
          } else {
            if (ch === '"') inStr = true;
            else if (ch === openCh) depth++;
            else if (ch === closeCh) {
              depth--;
              if (depth === 0) {
                i++;
                break;
              }
            }
          }
          i++;
        }

        if (depth === 0) {
          payloads.push(src.slice(startIdx, i).trim());
          foundAny = true;
          while (i < src.length && /\s/.test(src[i])) i++;
          if (src[i] === ',') {
            i++;
            continue;
          }
        }
        break;
      }

      if (foundAny) {
        // 
        while (i < src.length && /[\s\]}]/.test(src[i])) i++;
        cursor = i;
        prefixRe.lastIndex = i;
      } else {
        cleaned += src.slice(match.index, match.index + match[0].length);
        cursor = match.index + match[0].length;
      }
    }
    cleaned += src.slice(cursor);
    return { payloads, cleaned };
  }

  function extractSpiciFollowups(rawText) {
    const src = String(rawText || '');
    const match = src.match(/\[\[\s*FOLLOWUPS\s*:([\s\S]*?)\]\]/i);
    if (!match) return [];
    return String(match[1] || '')
      .split('|')
      .map((q) => q.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .slice(0, 3);
  }

  function extractSpiciMcqFollowups(rawText) {
    const { payloads } = extractSpiciBalancedTagBlocks(rawText, 'MCQ_FOLLOWUPS');
    for (const rawJson of payloads) {
      try {
        const arr = JSON.parse(String(rawJson || '').replace(/,\s*([}\]])/g, '$1'));
        if (Array.isArray(arr)) {
          const out = arr
            .filter((item) => item && typeof (item.q || item.question) === 'string' && Array.isArray(item.options) && item.options.length > 0)
            .slice(0, 3)
            .map((item) => ({
              q: String(item.q || item.question).replace(/\s+/g, ' ').trim(),
              options: item.options.map((o) => String(o).replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 4)
            }));
          if (out.length) return out;
        }
      } catch { }
    }
    // Auto-fallback: show Solo / Couple / Family / Friends planner on place/travel replies
    const txt = String(rawText || '');
    const isPlaceReply = /\[\[\s*(?:MAP_CAROUSEL|MEDIA_LIST)/i.test(txt) &&
      /\b(visit|trip|travel|spots?|places?|temple|fort|lake|beach|hills?|tour|itinerary|hotel|food|cafes?)\b/i.test(txt) &&
      !/\b(frontend|backend|database|tech stack|react|node\.js)\b/i.test(txt);
    if (isPlaceReply) {
      return [
        { q: 'Who are you travelling with?', options: ['Solo', 'Couple', 'Family', 'Friends'] },
        { q: 'How long is your trip?', options: ['Half Day', '1 Day', 'Weekend (2-3 Days)', '4+ Days'] },
        { q: 'What vibe do you prefer?', options: ['Heritage & Temples', 'Nature & Scenic', 'Food & Markets', 'Budget-Friendly'] }
      ];
    }
    return [];
  }

  function extractSpiciPlannerWidget(rawText) {
    const { payloads } = extractSpiciBalancedTagBlocks(rawText, 'PLANNER_WIDGET');
    for (const rawJson of payloads) {
      try {
        const obj = JSON.parse(rawJson);
        if (obj && Array.isArray(obj.questions) && obj.questions.length) {
          return {
            title: String(obj.title || 'Let me customize this for you ✨').trim(),
            cta: String(obj.cta || 'Continue with my choices →').trim(),
            questions: obj.questions
              .filter((q) => q && typeof q.q === 'string' && Array.isArray(q.options) && q.options.length)
              .slice(0, 3)
              .map((q) => ({
                q: String(q.q).trim(),
                options: q.options.map((o) => String(o).trim()).filter(Boolean).slice(0, 4)
              }))
          };
        }
      } catch { }
    }
    return null;
  }

  function renderSpiciMediaListHTML(rawJson) {
    try {
      const data = JSON.parse(rawJson);
      if (!data || !Array.isArray(data.items) || !data.items.length) return '';
      const fallbackThumb = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 140"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f59e0b"/><stop offset="50%" stop-color="#0284c7"/><stop offset="100%" stop-color="#7c3aed"/></linearGradient></defs><rect width="240" height="140" fill="url(#g)"/><text x="120" y="80" text-anchor="middle" font-size="36" fill="#fff">✨</text></svg>');
      const seenImages = new Set();
      return `
            <div class="my-3 space-y-2.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                ${data.title ? `<h4 class="text-sm font-bold text-slate-900 dark:text-white">${esc(data.title)}</h4>` : '<span></span>'}
                ${data.badge ? `<span class="inline-block rounded-full bg-sky-50 border border-sky-200 px-2.5 py-0.5 text-[11px] font-semibold text-sky-800 dark:bg-sky-950/50 dark:border-sky-400/25 dark:text-sky-200">${esc(data.badge)}</span>` : ''}
              </div>
              <div class="flex gap-3 overflow-x-auto pb-1.5 no-scrollbar" style="-webkit-overflow-scrolling: touch; touch-action: pan-x;">
                ${data.items.map((it) => {
        const photoQuery = String(it.query || it.title || '')
          .replace(/^\d+\.\s*/, '')
          .replace(/^(?:Frontend|Backend|Database|Media|Deployment|Auth|Cache|Queue|Search|Monitoring)\s*[–—-]\s*/i, '')
          .split(/\s*(?:\+|\/|&|,|\()\s*/)[0]
          .trim();
        let rawImg = (it.image && /^(https?:\/\/|\/uploads\/)/i.test(String(it.image))) ? String(it.image).trim() : '';
        if (rawImg && seenImages.has(rawImg)) rawImg = '';
        if (rawImg) seenImages.add(rawImg);
        const cachedPhoto = (!rawImg && photoQuery) ? spiciPlacePhotoCache.get(photoQuery) : '';
        const imgSrc = rawImg || cachedPhoto || fallbackThumb;
        const needsPhoto = !rawImg && !cachedPhoto && photoQuery;
        const isTech = /stack|tech/i.test(String(data.title || '') + ' ' + String(data.badge || '')) || /^(?:Frontend|Backend|Database|Media|Deployment|Auth|Cache|Queue|Search|Monitoring)\b/i.test(String(it.title || ''));
        const safeMaps = (it.mapsUrl && /^https?:\/\//i.test(String(it.mapsUrl)))
          ? String(it.mapsUrl)
          : (!isTech && photoQuery ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(photoQuery) : '');
        return `
                    <div class="flex w-56 sm:w-60 shrink-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-white/10 dark:bg-slate-900/70">
                      <div class="relative h-32 w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
                        <img src="${esc(imgSrc)}" ${needsPhoto ? `data-spici-place-photo="${esc(photoQuery)}"` : ''} alt="${esc(it.title || 'Recommendation')}" loading="lazy" onerror="this.onerror=null;this.src='${fallbackThumb}';" class="h-full w-full object-cover" />
                        ${it.tag ? `<span class="absolute left-2 top-2 rounded-full bg-slate-950/75 px-2.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm">${esc(it.tag)}</span>` : ''}
                      </div>
                      <div class="flex flex-1 flex-col justify-between gap-2 p-3">
                        <div class="space-y-1">
                          <p class="text-[13px] font-bold text-slate-900 dark:text-white leading-snug line-clamp-1">${esc(it.title || '')}</p>
                          ${it.description ? `<p class="text-[11.5px] leading-relaxed text-slate-600 dark:text-slate-300 line-clamp-2">${esc(it.description)}</p>` : ''}
                        </div>
                        ${safeMaps ? `<a href="${esc(safeMaps)}" target="_blank" rel="noopener noreferrer" class="inline-flex w-fit items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700 transition hover:bg-sky-100 dark:border-sky-400/30 dark:bg-sky-950/40 dark:text-sky-300">&#x1F4CD; Google Maps</a>` : ''}
                      </div>
                    </div>
                  `;
      }).join('')}
              </div>
            </div>
          `;
    } catch {
      return '';
    }
  }

  function hasMapCoordinates(place) {
    return Number.isFinite(place?.lat) && Math.abs(place.lat) <= 90 &&
      Number.isFinite(place.lng) && Math.abs(place.lng) <= 180;
  }

  function placeSearchLink(question) {
    const query = String(question || '').trim();
    if (!/^(?:best|top|popular|tourist) (?:\d+ )?places (?:to visit )?(?:in|near) [\p{L}\p{M} .'-]{2,70}[?]?$/iu.test(query)) return '';
    return '<a class="block my-3 font-semibold text-sky-600 underline" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/search/?api=1&amp;query=' +
      encodeURIComponent(query) + '">Search Google Maps for ' + esc(query) + '</a>';
  }

  function renderSpiciMapCarouselHTML(rawJson) {
    try {
      const data = JSON.parse(rawJson);
      const places = Array.isArray(data && data.places) ? data.places.filter((p) => p?.name && hasMapCoordinates(p)) : [];
      if (!places.length) return '';
      const mapId = 'spici-map-' + Math.random().toString(36).slice(2, 9);
      const fallbackThumb = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#0284c7"/><text x="32" y="40" text-anchor="middle" font-size="24" fill="#fff">📍</text></svg>');
      const payloadB64 = encodeURIComponent(JSON.stringify({
        center: [places[0].lat, places[0].lng],
        zoom: Number(data.zoom) || 11,
        places: places.map((p) => ({ name: p.name, rating: p.rating, category: p.category, lat: Number(p.lat), lng: Number(p.lng), mapsUrl: p.mapsUrl }))
      }));
      return `
            <div class="relative my-3 overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 shadow-sm dark:border-white/10">
              <div id="${mapId}" data-spici-leaflet-map="${payloadB64}" class="h-72 sm:h-80 w-full bg-slate-800 z-0"></div>
              <div class="pointer-events-none absolute bottom-2 left-2 right-2 z-[500]">
                <div class="pointer-events-auto flex gap-2 overflow-x-auto pb-0.5 no-scrollbar" style="-webkit-overflow-scrolling: touch; touch-action: pan-x;">
                  ${places.map((p) => {
        const imgSrc = p.image && /^(https?:\/\/|\/uploads\/)/i.test(String(p.image)) ? p.image : fallbackThumb;
        const photoQuery = String(p.name || '').replace(/^\d+\.\s*/, '').trim();
        const needsPhoto = !(p.image && /^(https?:\/\/|\/uploads\/)/i.test(String(p.image))) && photoQuery;
        const safeUrl = /^https?:\/\//i.test(String(p.mapsUrl || '')) ? p.mapsUrl : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name)}`;
        return `
                      <a href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer" class="flex w-56 shrink-0 items-center gap-2 rounded-xl border border-white/20 bg-white/95 p-2 text-left shadow-lg backdrop-blur-md transition hover:border-sky-400 dark:bg-slate-900/95">
                        <img src="${esc(imgSrc)}" ${needsPhoto ? `data-spici-place-photo="${esc(photoQuery)}"` : ''} alt="${esc(p.name)}" loading="lazy" onerror="this.onerror=null;this.src='${fallbackThumb}';" class="h-12 w-12 shrink-0 rounded-lg object-cover bg-slate-200" />
                        <div class="min-w-0 flex-1">
                          <p class="truncate text-xs font-bold text-slate-900 dark:text-white">${esc(p.name)}</p>
                          <p class="truncate text-[10.5px] text-slate-600 dark:text-slate-300">${p.rating ? `★ ${esc(String(p.rating))}` : '📍 Place'}${p.category ? ` • ${esc(p.category)}` : ''}</p>
                          <span class="text-[10px] font-bold text-sky-600 dark:text-sky-400">Maps →</span>
                        </div>
                      </a>
                    `;
      }).join('')}
                </div>
              </div>
            </div>
          `;
    } catch {
      return '';
    }
  }

  const spiciPlacePhotoCache = new Map();
  async function hydrateSpiciPlacePhotos(rootEl = document) {
    if (!rootEl) return;
    const imgs = rootEl.querySelectorAll('img[data-spici-place-photo]');
    for (const img of imgs) {
      const query = String(img.dataset.spiciPlacePhoto || '').trim();
      if (!query || img.dataset.photoLoaded === '1') continue;
      img.dataset.photoLoaded = '1';
      if (spiciPlacePhotoCache.has(query)) {
        const cached = spiciPlacePhotoCache.get(query);
        if (cached) img.src = cached;
        continue;
      }
      (async () => {
        let foundUrl = '';
        try {
          const r1 = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(query.replace(/\s+/g, '_'))}`);
          if (r1.ok) {
            const d1 = await r1.json();
            if (d1 && d1.thumbnail && d1.thumbnail.source) foundUrl = String(d1.thumbnail.source);
          }
          if (!foundUrl) {
            const r2 = await fetch(`https://en.wikipedia.org/w/api.php?action=query&prop=pageimages&pithumbsize=600&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrlimit=2&format=json&origin=*`);
            if (r2.ok) {
              const d2 = await r2.json();
              const pages = Object.values(d2?.query?.pages || {});
              const hit = pages.find((p) => p && p.thumbnail && p.thumbnail.source);
              if (hit) foundUrl = String(hit.thumbnail.source);
            }
          }
          if (!foundUrl) {
            const r3 = await fetch(`https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(query)}&gsrlimit=4&prop=imageinfo&iiprop=url&iiurlwidth=600&format=json&origin=*`);
            if (r3.ok) {
              const d3 = await r3.json();
              const pages = Object.values(d3?.query?.pages || {});
              for (const p of pages) {
                const info = p?.imageinfo?.[0];
                const candidate = info?.thumburl || info?.url || '';
                if (candidate && /\.(?:jpe?g|png|webp|svg)(?:\?|$)/i.test(candidate)) {
                  foundUrl = String(candidate);
                  break;
                }
              }
            }
          }
        } catch { }
        spiciPlacePhotoCache.set(query, foundUrl);
        if (foundUrl) {
          document.querySelectorAll('img[data-spici-place-photo]').forEach((el) => {
            if (String(el.dataset.spiciPlacePhoto || '').trim() === query) el.src = foundUrl;
          });
        }
      })();
    }
  }

  function initSpiciLeafletMaps(rootEl = document) {
    hydrateSpiciPlacePhotos(rootEl);
    if (typeof window.L === 'undefined') return;
    const isDark = document.documentElement.classList.contains('dark');
    const tileUrl = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
    rootEl.querySelectorAll('[data-spici-leaflet-map]').forEach((el) => {
      if (el.dataset.leafletReady === '1') return;
      try {
        const cfg = JSON.parse(decodeURIComponent(el.dataset.spiciLeafletMap || ''));
        const map = window.L.map(el, { scrollWheelZoom: false, zoomControl: true }).setView(cfg.center || [20.5937, 78.9629], cfg.zoom || 11);
        el.dataset.leafletReady = '1';
        window.L.tileLayer(tileUrl, {
          attribution: '&copy; OpenStreetMap contributors',
          maxZoom: 19,
          updateWhenIdle: false,
          keepBuffer: 4,
        }).addTo(map);
        const bounds = [];
        (cfg.places || []).forEach((p) => {
          if (Number.isFinite(p.lat) && Number.isFinite(p.lng)) {
            bounds.push([p.lat, p.lng]);
            const label = p.rating ? `★ ${p.rating}` : '📍';
            const icon = window.L.divIcon({
              className: 'spici-map-pin-wrap',
              html: `<div style="background:#0f172a;color:#fff;font-size:11px;font-weight:700;padding:3px 8px;border-radius:999px;border:1.5px solid rgba(255,255,255,0.9);box-shadow:0 2px 8px rgba(0,0,0,0.35);white-space:nowrap;">${esc(label)}</div>`,
              iconSize: [54, 24],
              iconAnchor: [27, 12]
            });
            const marker = window.L.marker([p.lat, p.lng], { icon }).addTo(map);
            marker.bindPopup(`<strong>${esc(p.name)}</strong>${p.category ? `<br/>${esc(p.category)}` : ''}`);
          }
        });
        const recalc = () => {
          try {
            map.invalidateSize();
            if (bounds.length > 1) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 13 });
          } catch { }
        };
        requestAnimationFrame(recalc);
        setTimeout(() => { try { map.invalidateSize(true); recalc(); } catch { } }, 180);
        setTimeout(() => { try { map.invalidateSize(true); } catch { } }, 600);
        if (typeof ResizeObserver !== 'undefined') {
          const ro = new ResizeObserver(() => recalc());
          ro.observe(el);
        }
      } catch { }
    });
  }

  let spiciShareCardState = { botText: '', userQuestion: '', theme: 'dark' };

  function renderActiveSpiciShareCard() {
    const canvas = document.getElementById('spici-share-card-canvas');
    if (!canvas || !window.SpiciShareCard) return;
    const data = window.SpiciShareCard.extractSpiciShareCardData(
      spiciShareCardState.botText,
      spiciShareCardState.userQuestion
    );
    window.SpiciShareCard.renderSpiciShareCardToCanvas(canvas, data, { theme: spiciShareCardState.theme });
    document.querySelectorAll('[data-share-card-theme]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.shareCardTheme === spiciShareCardState.theme);
    });
  }

  function openSpiciShareCardModal({ botText, userQuestion }) {
    const modal = document.getElementById('spici-share-card-modal');
    if (!modal || !window.SpiciShareCard) {
      generateAndShareQuoteCard({
        text: formatSpiciTextForExport(botText),
        authorLabel: '@spici AI',
        url: window.location.origin + '/'
      });
      return;
    }
    spiciShareCardState = { botText: String(botText || ''), userQuestion: String(userQuestion || ''), theme: spiciShareCardState.theme || 'dark' };
    modal.classList.remove('hidden');
    renderActiveSpiciShareCard();
    if (window.lucide) window.lucide.createIcons({ nodes: [modal] });
  }

  function closeSpiciShareCardModal() {
    const modal = document.getElementById('spici-share-card-modal');
    if (modal) modal.classList.add('hidden');
  }

  function getSpiciShareCardBlob() {
    const canvas = document.getElementById('spici-share-card-canvas');
    return new Promise((resolve) => {
      if (!canvas || typeof canvas.toBlob !== 'function') return resolve(null);
      canvas.toBlob((blob) => resolve(blob || null), 'image/png');
    });
  }

  function downloadSpiciShareCardPng(blob) {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `spici-card-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  if (typeof document !== 'undefined' && !window.__spiciShareCardEventsBound) {
    window.__spiciShareCardEventsBound = true;
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        const modal = document.getElementById('spici-share-card-modal');
        if (modal && !modal.classList.contains('hidden')) closeSpiciShareCardModal();
      }
    });
    document.addEventListener('click', async (ev) => {
      const modal = document.getElementById('spici-share-card-modal');
      if (!modal || modal.classList.contains('hidden')) return;
      if (ev.target === modal || ev.target.closest('[data-close-share-card-modal]')) {
        closeSpiciShareCardModal();
        return;
      }
      const themeBtn = ev.target.closest('[data-share-card-theme]');
      if (themeBtn) {
        spiciShareCardState.theme = themeBtn.dataset.shareCardTheme === 'light' ? 'light' : 'dark';
        renderActiveSpiciShareCard();
        return;
      }
      if (ev.target.closest('#spici-share-card-download-btn')) {
        const blob = await getSpiciShareCardBlob();
        if (blob) { downloadSpiciShareCardPng(blob); showToast('Downloaded PNG card!'); }
        return;
      }
      if (ev.target.closest('#spici-share-card-copy-text-btn')) {
        copyTextSafe(formatSpiciTextForExport(spiciShareCardState.botText));
        showToast('Response copied!');
        return;
      }
      if (ev.target.closest('#spici-share-card-copy-img-btn')) {
        const blob = await getSpiciShareCardBlob();
        if (!blob) return;
        try {
          if (navigator.clipboard && typeof navigator.clipboard.write === 'function' && typeof ClipboardItem === 'function') {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
            showToast('Card copied!');
            return;
          }
        } catch { }
        downloadSpiciShareCardPng(blob);
        showToast('Clipboard image blocked — downloaded PNG instead.');
        return;
      }
      if (ev.target.closest('#spici-share-card-native-btn')) {
        const blob = await getSpiciShareCardBlob();
        if (!blob) return;
        const file = new File([blob], `spici-card-${Date.now()}.png`, { type: 'image/png' });
        const shareText = formatSpiciTextForExport(spiciShareCardState.botText).slice(0, 220);
        try {
          if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
            await navigator.share({ files: [file], title: 'Spici AI', text: shareText });
            return;
          }
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
        downloadSpiciShareCardPng(blob);
        showToast('Web Share unavailable — downloaded PNG instead.');
      }
    });
  }

  function formatSpiciTextForExport(rawText) {
    let out = String(rawText || '');
    const match = out.match(/^\s*\[\[\s*EVIDENCE\s*:\s*(SUPPORTED|PARTIAL|PHILOSOPHICAL|UNSUPPORTED)\s*\]\]\s*/i);
    for (const tag of ['MCQ_FOLLOWUPS', 'PLANNER_WIDGET', 'MEDIA_LIST', 'MAP_CAROUSEL']) {
      out = extractSpiciBalancedTagBlocks(out, tag).cleaned;
    }
    out = out
      .replace(/\[\[\s*EVIDENCE\s*:[^\]]*\]\]\s*/gi, '')
      .replace(/\[\[\s*FOLLOWUPS\s*:[\s\S]*?\]\]\s*/gi, '')
      .replace(/\[\[\s*MAP_PLACE\s*:([^|\]]+)\|([^|\]]*)\|[^\]]+\]\]/gi, '$1 ($2)')
      .trim();
    if (match) {
      const meta = SPICI_EVIDENCE_META[String(match[1] || '').toUpperCase()];
      if (meta) {
        return `Evidence: ${meta.label}\n\n${out}`.trim();
      }
    }
    return out;
  }

  function formatAgentReplyHTML(text, highlightPhrase = '', { isStreaming = false, question = '' } = {}) {
    let raw = String(text || '').replace(/\r\n/g, '\n');
    let badgeHtml = '';

    // During live SSE streaming, hold/hide an incomplete leading [[EVIDENCE:...]] prefix until ']]' arrives
    if (isStreaming && /^\s*(?:\[\s*|\[\[\s*(?:E|EV|EVI|EVID|EVIDE|EVIDEN|EVIDENC|EVIDENCE(?:\s*:[^\]]*)?)?)$/i.test(raw)) {
      return '<span class="spici-stream-cursor" aria-hidden="true"></span>';
    }

    const evMatch = raw.match(/^\s*\[\[\s*EVIDENCE\s*:\s*(SUPPORTED|PARTIAL|PHILOSOPHICAL|UNSUPPORTED)\s*\]\]\s*/i);
    if (evMatch) {
      const meta = SPICI_EVIDENCE_META[String(evMatch[1] || '').toUpperCase()];
      if (meta) {
        badgeHtml = `<div class="spici-evidence-badge spici-evidence-${meta.cls}"><span class="spici-evidence-dot" aria-hidden="true"></span><span>${esc(meta.label)}</span></div>`;
      }
    }
    const mediaLists = extractSpiciBalancedTagBlocks(raw, 'MEDIA_LIST');
    raw = mediaLists.cleaned;
    const mapCarousels = extractSpiciBalancedTagBlocks(raw, 'MAP_CAROUSEL');
    raw = mapCarousels.cleaned;
    raw = extractSpiciBalancedTagBlocks(raw, 'MCQ_FOLLOWUPS').cleaned;
    raw = extractSpiciBalancedTagBlocks(raw, 'PLANNER_WIDGET').cleaned;
    raw = raw
      .replace(/\[\[\s*EVIDENCE\s*:[^\]]*\]\]\s*/gi, '')
      .replace(/\[\[\s*FOLLOWUPS\s*:[\s\S]*?\]\]\s*/gi, '');

    if (isStreaming) {
      raw = raw.replace(/\[\[\s*(?:EVIDENCE|FOLLOWUPS|MCQ_FOLLOWUPS|MEDIA_LIST|MAP_CAROUSEL|PLANNER_WIDGET)[\s\S]*$/i, '');
      raw = raw.replace(/\s*\[\[?$/, '');
    }

    const lines = raw.split('\n');
    const sections = [];
    let current = { variant: 'plain', title: '', lines: [] };

    for (const rawLine of lines) {
      const matched = matchSpiciSectionHeading(rawLine);
      if (matched) {
        if (current.title || current.lines.some((l) => l.trim())) {
          sections.push(current);
        }
        current = { variant: matched.variant, title: matched.title, lines: [] };
      } else {
        current.lines.push(rawLine);
      }
    }
    if (current.title || current.lines.some((l) => l.trim())) {
      sections.push(current);
    }

    const hasStructuredCards = sections.some((s) => s.variant !== 'plain');
    const contentHtml = hasStructuredCards
      ? `<div class="spici-cards-stack">${sections.map((sec) => {
        const bodyHtml = renderSpiciBodyLinesHTML(sec.lines, { compactList: sec.variant === 'references', isStreaming });
        if (sec.variant === 'plain') {
          return bodyHtml ? `<div class="spici-sec-top-answer space-y-1.5">${bodyHtml}</div>` : '';
        }
        return `
                <section class="spici-sec-card spici-sec-${sec.variant}">
                  <div class="spici-sec-title">${esc(sec.title)}</div>
                  ${bodyHtml ? `<div class="spici-sec-body">${bodyHtml}</div>` : ''}
                </section>
              `;
      }).join('')}</div>`
      : renderSpiciBodyLinesHTML(lines, { isStreaming });

    const richMediaHtml = isStreaming ? '' : (() => {
      const parsed = [];
      for (const raw of mediaLists.payloads) {
        const cleaned = String(raw || '').trim().replace(/,\s*([}\]])/g, '$1');
        let list = [];
        try {
          const obj = JSON.parse(cleaned);
          list = Array.isArray(obj) ? obj : [obj];
        } catch {
          try {
            const wrapped = JSON.parse('[' + cleaned + ']');
            list = Array.isArray(wrapped) ? wrapped : [];
          } catch {}
        }
        for (const obj of list) {
          if (obj && Array.isArray(obj.items) && obj.items.length) parsed.push(obj);
          else if (obj && obj.title) parsed.push({ title: '', badge: obj.badge || '', items: [obj] });
        }
      }
      if (!parsed.length) return '';
      if (!mapCarousels.payloads.length) {
        const places = parsed.flatMap(list => list.items).filter(hasMapCoordinates)
          .map(item => ({ ...item, name: item.name || item.title, category: item.category || item.tag }));
        if (places.length) mapCarousels.payloads.push(JSON.stringify({ places }));
      }
      if (parsed.length === 1) return renderSpiciMediaListHTML(JSON.stringify(parsed[0]));
      const merged = {
        title: /^\d+\./.test(String(parsed[0].title || '')) || !parsed[0].title ? 'Top Picks' : parsed[0].title,
        badge: parsed[0].badge || 'Visual Guide',
        items: parsed.flatMap((p) => p.items)
      };
      return renderSpiciMediaListHTML(JSON.stringify(merged));
    })();
    const richMapHtml = isStreaming ? '' : mapCarousels.payloads.map(renderSpiciMapCarouselHTML).join('');
    const baseHtml = `${badgeHtml}${contentHtml}${richMediaHtml}${richMapHtml}${isStreaming ? '' : placeSearchLink(question)}`;
    return highlightPhrase ? highlightPhraseInHtmlContainer(baseHtml, highlightPhrase) : baseHtml;
  }

  function getClientNetworkProfile() {
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!conn) return null;
    return {
      effectiveType: conn.effectiveType || '',
      downlink: Number(conn.downlink || 0),
      rtt: Number(conn.rtt || 0),
      saveData: Boolean(conn.saveData)
    };
  }

  let activeBotAbortController = null;
  let activeBotRequestSeq = 0;
  async function streamLangGraphAgent({ sessionId, message, history, media, modelMode, styleRule, tempMode, customApiKey, botId, skillSlug, teamMode, approvalMode, preferredLang, voiceMode, onProgress, onToken }) {
    const controller = new AbortController();
    activeBotAbortController = controller;
    const timeoutId = setTimeout(() => controller.abort(), 120000);
    try {
      const resp = await fetch('/api/agent/chat/stream', {
        method: 'POST',
        credentials: 'same-origin',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'Accept': 'text/event-stream' },
        body: JSON.stringify({
          sessionId,
          message,
          history,
          media,
          modelMode,
          styleRule,
          tempMode,
          customApiKey,
          botId: botId || 'coordinator',
          skillSlug: skillSlug || '',
          teamMode: Boolean(teamMode),
          approvalMode: approvalMode !== false,
          preferredLang: preferredLang || '',
          voiceMode: Boolean(voiceMode),
          networkProfile: getClientNetworkProfile()
        })
      });
      if (!resp.ok || !resp.body) {
        let errMsg = `Agent stream failed (${resp.status})`;
        try {
          const errJson = await resp.json();
          if (errJson && errJson.error) errMsg = errJson.error;
        } catch { }
        const err = new Error(errMsg);
        err.status = resp.status;
        throw err;
      }
      const reader = resp.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let finalPayload = null;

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
        if (evType === 'progress' && typeof onProgress === 'function') {
          onProgress(parsed);
        } else if (evType === 'chunk' && typeof onToken === 'function') {
          onToken(parsed.delta || '');
        } else if (evType === 'done') {
          finalPayload = parsed;
        } else if (evType === 'error') {
          throw new Error(parsed.error || 'Agent error');
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop() || '';
        for (const frame of frames) processFrame(frame);
      }
      buffer += decoder.decode();
      if (buffer.trim()) {
        for (const frame of buffer.split(/\r?\n\r?\n/)) {
          if (frame.trim()) processFrame(frame);
        }
      }
      if (!finalPayload) throw new Error('Agent stream closed before completion.');
      return finalPayload;
    } finally {
      clearTimeout(timeoutId);
      if (activeBotAbortController === controller) activeBotAbortController = null;
    }
  }

  function splitSpeechIntoChunks(text, maxLen = 175) {
    const sentences = String(text || '').match(/[^.!?।\n]+[.!?।\n]*/g) || [String(text || '')];
    const chunks = [];
    for (const rawS of sentences) {
      const s = rawS.trim();
      if (!s) continue;
      if (s.length <= maxLen) {
        chunks.push(s);
      } else {
        const words = s.split(/\s+/);
        let cur = '';
        for (const w of words) {
          if ((cur + ' ' + w).trim().length <= maxLen) cur = cur ? cur + ' ' + w : w;
          else { if (cur) chunks.push(cur); cur = w; }
        }
        if (cur) chunks.push(cur);
      }
    }
    return chunks;
  }

  function clearSpeechWatchdog() {
    if (speechWatchdogTimer) {
      clearTimeout(speechWatchdogTimer);
      speechWatchdogTimer = null;
    }
  }

  let cancelReadAloud;
  function stopTtsAudio() {
    cancelReadAloud?.();
    cancelReadAloud = null;
    if (activeTtsAudio) {
      try { activeTtsAudio.onended = null; activeTtsAudio.onerror = null; activeTtsAudio.pause(); activeTtsAudio.src = ''; } catch { }
      activeTtsAudio = null;
    }
  }

  function stopBotSpeech() {
    speechSessionId++;
    clearSpeechWatchdog();
    stopTtsAudio();
    isBotSpeaking = false;
    speakingMsgIdx = null;
    activeSpeechChunkIndex = -1;
    activeSpeechChunkText = '';
    activeUtterances = [];
    if (state.appTab === 'bot') {
      renderBotView();
      if (window.lucide) window.lucide.createIcons();
    }
  }

  function speakBotText(text, forceLang, onDone, opts = {}) {
    if (isVoiceModeMuted && spiciVoiceMode) {
      isBotSpeaking = false;
      speakingMsgIdx = null;
      activeSpeechChunkIndex = -1;
      activeSpeechChunkText = '';
      if (typeof onDone === 'function') onDone();
      return;
    }
    try {
      const cleanSpeech = String(text || '')
        .replace(/\[\[\s*EVIDENCE\s*:[^\]]*\]\]\s*/gi, '')
        .replace(/\[\[\s*FOLLOWUPS\s*:[\s\S]*?\]\]\s*/gi, '')
        .replace(/\[(?:source|cite|ref|reference|link|\d+)\]\([^)]+\)/gi, '')
        .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
        .replace(/https?:\/\/\S+/gi, ' ')
        .replace(/^\s*[-•*]\s+/gm, '')
        .replace(/^\s*\d+\.\s+/gm, '')
        .replace(/[`*_#>\[\]()~|]+/g, ' ')
        .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!cleanSpeech) {
        if (typeof onDone === 'function') onDone();
        return;
      }

      const mySession = ++speechSessionId;
      clearSpeechWatchdog();
      stopTtsAudio();

      const gender = (state.aiConfig && state.aiConfig.voiceGender) || 'female';
      const detectedFromSpeech = SpiciLocales.detect(cleanSpeech, SpiciLocales.saved()) || detectInputLanguage(cleanSpeech);
      const targetLang = (detectedFromSpeech && detectedFromSpeech !== 'en-IN')
        ? detectedFromSpeech
        : (forceLang || (state.aiConfig && state.aiConfig.voiceLang) || 'en-IN');
      const langPrefix = String(targetLang || 'en-IN').split('-')[0].toLowerCase();
      const customSpeed = state.spiciSettings && state.spiciSettings.behavior && Number(state.spiciSettings.behavior.voiceSpeed);
      const rate = (customSpeed && Number.isFinite(customSpeed)) ? customSpeed : (gender === 'male' ? 0.96 : 1.02);
      const pitch = gender === 'male' ? 0.92 : 1.08;
      const chunks = splitSpeechIntoChunks(cleanSpeech, langPrefix === 'en' ? 160 : 140);
      if (!chunks.length) {
        if (typeof onDone === 'function') onDone();
        return;
      }

      speakingMsgIdx = (opts && opts.msgIdx !== undefined) ? opts.msgIdx : null;
      activeSpeechChunkIndex = 0;
      activeSpeechChunkText = chunks[0] || '';
      isBotSpeaking = true;
      isBotThinking = false;
      activeUtterances = [];
      if (state.appTab === 'bot') {
        renderBotView();
        if (window.lucide) window.lucide.createIcons();
        scrollBotVoiceHighlight();
      }

      const finishSpeech = () => {
        if (mySession !== speechSessionId) return;
        clearSpeechWatchdog();
        stopTtsAudio();
        isBotSpeaking = false;
        speakingMsgIdx = null;
        activeSpeechChunkIndex = -1;
        activeSpeechChunkText = '';
        activeUtterances = [];
        if (state.appTab === 'bot') {
          renderBotView();
          if (window.lucide) window.lucide.createIcons();
        }
        if (typeof onDone === 'function') onDone();
      };

      const updateActiveChunkUI = (chunkIdx) => {
        activeSpeechChunkIndex = chunkIdx;
        activeSpeechChunkText = chunks[chunkIdx] || '';
        if (state.appTab === 'bot') {
          renderBotView();
          if (window.lucide) window.lucide.createIcons();
          scrollBotVoiceHighlight();
        }
      };

      const playServerAudioChunkAt = (chunkIdx, onServerError) => {
        if (mySession !== speechSessionId) return;
        if (chunkIdx >= chunks.length) {
          finishSpeech();
          return;
        }
        updateActiveChunkUI(chunkIdx);
        stopTtsAudio();
        let settled = false;
        const handleError = () => {
          if (settled || mySession !== speechSessionId) return;
          settled = true;
          clearSpeechWatchdog();
          if (typeof onServerError === 'function') {
            onServerError(chunkIdx);
          } else {
            playServerAudioChunkAt(chunkIdx + 1, onServerError);
          }
        };
        fetch('/api/ai/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ text: chunks[chunkIdx], language: targetLang })
        })
          .then((res) => {
            if (!res.ok) throw new Error('TTS failed');
            return res.blob();
          })
          .then((blob) => {
            if (settled || mySession !== speechSessionId) return;
            const objUrl = URL.createObjectURL(blob);
            const audio = new Audio(objUrl);
            audio.playbackRate = Math.min(1.5, Math.max(0.75, rate));
            activeTtsAudio = audio;
            const advance = () => {
              try { URL.revokeObjectURL(objUrl); } catch { }
              if (settled || mySession !== speechSessionId) return;
              settled = true;
              clearSpeechWatchdog();
              playServerAudioChunkAt(chunkIdx + 1, onServerError);
            };
            audio.onended = advance;
            audio.onerror = handleError;
            speechWatchdogTimer = setTimeout(advance, Math.max(10000, chunks[chunkIdx].length * 180));
            audio.play().catch(handleError);
          })
          .catch(handleError);
      };

      const startSpeakingChunks = () => {
        if (mySession !== speechSessionId) return;
        const fallback = index => {
          cancelReadAloud = SpiciLocales.speakLocal(chunks[index], targetLang,
            () => playServerAudioChunkAt(index + 1, fallback),
            () => { showToast('Voice unavailable for this language.', 'error'); finishSpeech(); });
        };
        playServerAudioChunkAt(0, fallback);
      };

      startSpeakingChunks();
    } catch (e) {
      clearSpeechWatchdog();
      isBotSpeaking = false;
      speakingMsgIdx = null;
      activeSpeechChunkIndex = -1;
      activeSpeechChunkText = '';
      if (typeof onDone === 'function') onDone();
    }
  }

  let voiceMediaRecorder = null;
  let voiceMediaStream = null;
  let dictateVadHandle = null;

  function stopVoiceMediaRecorder() {
    if (dictateVadHandle) {
      try { dictateVadHandle.stop(); } catch { }
      dictateVadHandle = null;
    }
    if (voiceMediaRecorder && voiceMediaRecorder.state !== 'inactive') {
      try { voiceMediaRecorder.stop(); } catch { }
    }
    voiceMediaRecorder = null;
    if (voiceMediaStream) {
      try { voiceMediaStream.getTracks().forEach((tr) => tr.stop()); } catch { }
      voiceMediaStream = null;
    }
  }

  function updateBotMicButtonUi(mode) {
    const btn = document.getElementById('bot-voice-btn');
    if (!btn) return;
    const listening = mode === true || mode === 'listening';
    const transcribing = mode === 'transcribing';
    btn.disabled = transcribing;
    btn.title = listening ? 'Stop & Transcribe' : (transcribing ? 'Processing voice...' : 'Voice Dictation');
    btn.setAttribute('aria-label', listening ? 'Stop and transcribe voice dictation' : 'Voice Dictation');
    btn.classList.toggle('border-rose-300', listening);
    btn.classList.toggle('bg-rose-100', listening);
    btn.classList.toggle('text-rose-700', listening);
    btn.classList.toggle('animate-pulse', transcribing);
    btn.classList.toggle('opacity-70', transcribing);
    btn.classList.toggle('border-slate-200', !listening);
    btn.classList.toggle('bg-slate-100', !listening);
    btn.classList.toggle('text-slate-700', !listening);
    btn.innerHTML = transcribing
      ? `<span class="inline-block h-3.5 w-3.5 rounded-full border-2 border-slate-500 border-t-transparent animate-spin"></span>`
      : `<i data-lucide="${listening ? 'pause' : 'mic'}" class="h-4 w-4"></i>`;
    if (!transcribing && window.lucide) window.lucide.createIcons({ nodes: [btn] });
  }

  function updateVoiceBubbleStatusUi(status, subtitleText = '') {
    const orbEl = document.querySelector('#spici-voice-bubble .voice-orb-ring');
    if (orbEl) {
      orbEl.className = `voice-orb-ring voice-orb-compact ${status === 'speaking' ? 'speaking' : status === 'thinking' ? 'thinking' : 'listening'}`;
    }
    const trEl = document.getElementById('spici-voice-live-transcript');
    if (trEl && subtitleText) {
      trEl.textContent = subtitleText;
      trEl.classList.remove('hidden');
    }
  }

  function appendVoiceTurnToDom(userMsg, botMsg, turnId = '') {
    const listEl = document.getElementById('bot-messages-list');
    if (!listEl) {
      renderBotView();
      if (window.lucide) window.lucide.createIcons();
      const newList = document.getElementById('bot-messages-list');
      if (newList) newList.scrollTop = newList.scrollHeight;
      return;
    }
    if (turnId) {
      const existing = listEl.querySelector(`[data-voice-turn-id="${turnId}"]`);
      if (existing && botMsg && botMsg.text) {
        const replyContainer = existing.querySelector('[data-voice-reply-body]');
        if (replyContainer) {
          replyContainer.innerHTML = formatAgentReplyHTML(botMsg.text);
          if (window.lucide) window.lucide.createIcons({ nodes: [existing] });
          listEl.scrollTop = listEl.scrollHeight;
          return;
        }
      }
    }
    const cfg = state.aiConfig || INITIAL_STATE.aiConfig;
    const displayAiName = (!cfg.botName || /spici\s*bot/i.test(cfg.botName)) ? 'Spici AI' : cfg.botName;
    const botIdx = state.botMessages.length - 1;
    const wrap = document.createElement('div');
    wrap.className = 'space-y-4';
    if (turnId) wrap.setAttribute('data-voice-turn-id', turnId);
    wrap.innerHTML = `
          ${userMsg && userMsg.text ? `
            <div class="flex justify-end">
              <div class="max-w-[82%] rounded-2xl bg-slate-100 border border-slate-200 px-4 py-2.5 text-sm text-slate-900 space-y-2">
                <p class="whitespace-pre-line">${esc(userMsg.text)}</p>
              </div>
            </div>
          ` : ''}
          ${botMsg && botMsg.text ? `
            <div class="flex items-start gap-3">
              <span class="mt-0.5 h-7 w-7 shrink-0 rounded-xl overflow-hidden border border-slate-200">${SPICI_BOT_LOGO_SVG}</span>
              <div class="min-w-0 flex-1 space-y-1.5 text-sm text-slate-800">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2 min-w-0">
                    <span class="text-xs font-bold text-slate-900">${esc(displayAiName)}</span>
                  </div>
                  <button type="button" data-speak-msg="${botIdx}" class="text-slate-400 hover:text-slate-900 shrink-0 p-1 rounded-md hover:bg-slate-100" title="Listen / Read Aloud"><i data-lucide="volume-2" class="h-3.5 w-3.5"></i></button>
                </div>
                <div data-voice-reply-body="1" class="leading-relaxed space-y-1.5 text-[13.5px] ${state.spiciSettings?.appearance?.wrapCodeBlocks ? 'break-words' : 'overflow-x-auto'}">${formatAgentReplyHTML(botMsg.text)}</div>
              </div>
            </div>
          ` : ''}
        `;
    listEl.appendChild(wrap);
    if (window.lucide) window.lucide.createIcons({ nodes: [wrap] });
    listEl.scrollTop = listEl.scrollHeight;
  }

  function stopSpiciVoiceMode() {
    speechSessionId++;
    clearSpeechWatchdog();
    stopTtsAudio();
    stopVoiceMediaRecorder();
    spiciVoiceMode = false;
    voiceLiveStatus = 'listening';
    liveUserMsgId = null;
    liveBotMsgId = null;
    isBotListening = false;
    isBotSpeaking = false;
    isBotThinking = false;
    speakingMsgIdx = null;
    activeSpeechChunkIndex = -1;
    activeSpeechChunkText = '';
    activeUtterances = [];
    isVoiceModeMuted = false;
    voiceLiveTranscript = '';
    voiceNoSpeechRetries = 0;
    if (window.SpiciLiveVoice && window.SpiciLiveVoice.isActive()) {
      window.SpiciLiveVoice.stop();
    }
    const voiceHost = document.getElementById('bot-voice-overlay-host');
    if (voiceHost) voiceHost.innerHTML = '';
    const orb = document.getElementById('spici-voice-floating-orb');
    if (orb && orb.parentNode) orb.remove();
    const liveBtn = document.getElementById('bot-live-voice-btn');
    if (liveBtn) liveBtn.classList.remove('active');
    if (state.appTab === 'bot') {
      renderBotView();
      if (window.lucide) window.lucide.createIcons();
    }
  }

  async function startVoiceModeListening() {
    if (!spiciVoiceMode) return;
    if (window.SpiciLiveVoice && window.SpiciLiveVoice.isActive()) return;
    startSpiciVoiceMode();
  }

  function appendLiveTranscriptBubble(role, chunk) {
    const cleanChunk = String(chunk || '');
    if (!cleanChunk) return;
    const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (role === 'user') {
      liveBotMsgId = null;
      let msg = liveUserMsgId ? state.botMessages.find((m) => m.id === liveUserMsgId) : null;
      if (!msg) {
        liveUserMsgId = 'bm-u-' + Date.now();
        msg = { id: liveUserMsgId, role: 'user', text: cleanChunk, time: nowLabel };
        state.botMessages.push(msg);
      } else {
        msg.text += cleanChunk;
      }
      voiceLiveTranscript = msg.text;
    } else {
      liveUserMsgId = null;
      let msg = liveBotMsgId ? state.botMessages.find((m) => m.id === liveBotMsgId) : null;
      if (!msg) {
        liveBotMsgId = 'bm-b-' + Date.now();
        msg = { id: liveBotMsgId, role: 'bot', text: cleanChunk, statusText: '', sources: [], steps: [], actionsTaken: [], modelUsed: 'Spici AI', time: nowLabel };
        state.botMessages.push(msg);
      } else {
        msg.text += cleanChunk;
      }
      voiceLiveTranscript = msg.text;
      if (!state.activeBotSessionId && !state.botTempMode) state.activeBotSessionId = 'bs-' + Date.now();
      const lastUser = [...state.botMessages].reverse().find((m) => m.role === 'user');
      if (lastUser) saveBotMessageToSession(lastUser, msg);
    }
    saveState();
    renderBotView();
    if (window.lucide) window.lucide.createIcons();
    const listEl = document.getElementById('bot-messages-list');
    if (listEl) listEl.scrollTop = listEl.scrollHeight;
  }

  function startSpiciVoiceMode() {
    if (!window.SpiciLiveVoice) {
      showToast('Live voice client is unavailable.', 'error');
      return;
    }
    spiciVoiceMode = true;
    voiceLiveStatus = 'listening';
    liveUserMsgId = null;
    liveBotMsgId = null;
    isBotThinking = false;
    isBotListening = true;
    isBotSpeaking = false;
    isVoiceModeMuted = false;
    voiceLiveTranscript = '';
    voiceNoSpeechRetries = 0;
    renderBotView();
    if (window.lucide) window.lucide.createIcons();

    if (!state.activeBotSessionId && !state.botTempMode) state.activeBotSessionId = 'bs-' + Date.now();
    window.SpiciLiveVoice.start({
      sessionId: state.botTempMode ? null : state.activeBotSessionId,
      history: (state.botMessages || [])
        .filter((m) => m && m.text)
        .slice(-16)
        .map((m) => ({ role: m.role === 'user' ? 'user' : 'bot', text: m.text })),
      onStatus(status) {
        if (!spiciVoiceMode) return;
        voiceLiveStatus = status;
        isBotThinking = status === 'thinking';
        isBotListening = status === 'listening';
        isBotSpeaking = status === 'speaking';
        updateVoiceBubbleStatusUi(status);
      },
      onTurnResult({ language, transcript, reply, turnId }) {
        if (!spiciVoiceMode) return;
        if (language) voiceModeSessionLang = language;
        const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        let userMsg = null;
        let botMsg = null;
        if (transcript) {
          userMsg = { id: 'bm-u-' + Date.now(), role: 'user', text: transcript, time: nowLabel };
          state.botMessages.push(userMsg);
        }
        if (reply) {
          botMsg = {
            id: 'bm-b-' + (Date.now() + 1),
            role: 'bot',
            text: reply,
            statusText: '',
            sources: [],
            steps: [],
            actionsTaken: [],
            modelUsed: 'Spici AI',
            time: nowLabel
          };
          state.botMessages.push(botMsg);
          voiceLiveTranscript = reply;
        }
        if (!state.activeBotSessionId && !state.botTempMode) state.activeBotSessionId = 'bs-' + Date.now();
        if (userMsg && botMsg) saveBotMessageToSession(userMsg, botMsg);
        saveState();
        appendVoiceTurnToDom(userMsg, botMsg, turnId || '');
        updateVoiceBubbleStatusUi(voiceLiveStatus, reply || transcript);
      },
      onError(errMsg) {
        showToast(errMsg || 'Could not start live voice.', 'error');
      },
      onClose() {
        if (spiciVoiceMode) {
          spiciVoiceMode = false;
          voiceLiveStatus = 'listening';
          isBotThinking = false;
          isBotListening = false;
          isBotSpeaking = false;
          liveUserMsgId = null;
          liveBotMsgId = null;
          renderBotView();
          if (window.lucide) window.lucide.createIcons();
        }
      }
    });
  }

  function submitDictatedPrompt(val) {
    const cleanVal = String(val || '').trim();
    if (!cleanVal) return;
    botPromptDraft = '';
    let form = document.getElementById('bot-chat-form');
    let targetInp = document.getElementById('bot-prompt-input');
    if (!form || !targetInp) {
      renderBotView();
      if (window.lucide) window.lucide.createIcons();
      form = document.getElementById('bot-chat-form');
      targetInp = document.getElementById('bot-prompt-input');
    }
    if (targetInp) targetInp.value = cleanVal;
    if (form) {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    }
  }

  async function toggleBotVoice(autoSendOnEnd) {
    if (spiciVoiceMode && isVoiceModeMuted) return;
    if (spiciVoiceMode) {
      if (isBotListening && window.SpiciLiveVoice) {
        window.SpiciLiveVoice.finishTurn();
        return;
      }
      startVoiceModeListening();
      return;
    }
    if (isBotListening && dictateVadHandle) {
      isBotListening = false;
      updateBotMicButtonUi(false);
      try { dictateVadHandle.stop(); } catch { }
      return;
    }
    if (!window.SpiciLiveVoice || typeof window.SpiciLiveVoice.recordOnce !== 'function') {
      showToast('Microphone recording is not supported in this browser.', 'error');
      return;
    }
    try {
      isBotListening = true;
      updateBotMicButtonUi(true);
      dictateVadHandle = window.SpiciLiveVoice.recordOnce({
        silenceMs: 1800,
        rmsThreshold: 0.015
      });
      const recorded = await dictateVadHandle.promise;
      dictateVadHandle = null;
      isBotListening = false;
      updateBotMicButtonUi(false);

      if (!recorded || !recorded.blob || recorded.blob.size === 0) {
        showToast('No audio captured — try speaking closer to the mic.', 'error');
        return;
      }
      updateBotMicButtonUi('transcribing');
      const fd = new FormData();
      const ext = recorded.mimeType.includes('mp4') ? 'm4a' : recorded.mimeType.includes('aac') ? 'aac' : 'webm';
      fd.append('audio', recorded.blob, `dictate.${ext}`);
      fd.append('language', SpiciLocales.saved());
      const resp = await fetch('/api/ai/transcribe', { method: 'POST', credentials: 'same-origin', body: fd });
      const data = await resp.json().catch(() => ({}));
      updateBotMicButtonUi(false);
      if (resp.ok && data && data.text) {
        const spoken = String(data.text).trim();
        const inp = document.getElementById('bot-prompt-input');
        const currentVal = inp ? String(inp.value || '').trim() : String(botPromptDraft || '').trim();
        const combined = currentVal ? `${currentVal} ${spoken}` : spoken;
        botPromptDraft = combined;
        if (inp) {
          inp.value = combined;
          syncBotComposerActionButtons();
          inp.focus();
        }
      } else {
        showToast(data.error || 'Could not transcribe audio.', 'error');
      }
    } catch {
      dictateVadHandle = null;
      isBotListening = false;
      updateBotMicButtonUi(false);
      showToast('Could not capture voice — check microphone permission.', 'error');
    }
  }

  const CONNECT_APPS_CATALOG = [
    { id: 'gmail', name: 'Gmail', category: 'Google Workspace', desc: 'Search emails, summarize threads & draft replies' },
    { id: 'gdrive', name: 'Google Drive', category: 'Google Workspace', desc: 'Read & search Google Docs, Sheets & PDFs' },
    { id: 'gcal', name: 'Google Calendar', category: 'Google Workspace', desc: 'Check schedule, reminders & study blocks' },
    { id: 'github', name: 'GitHub', category: 'Developer', desc: 'Inspect repositories, PRs & code issues' },
    { id: 'notion', name: 'Notion', category: 'Productivity', desc: 'Sync R&D journals & workspace pages' },
    { id: 'finance', name: 'Finance', category: 'Finance', desc: 'Track budgets, expenses & financial news' },
    { id: 'shares', name: 'Shares', category: 'Finance', desc: 'Watchlist & stock market insights' },
    { id: 'social', name: 'Social Media', category: 'Social Media', desc: 'Cross-post reflections & analyze reach' },
    { id: 'storage', name: 'Cloud Storage', category: 'Storage', desc: 'Connect personal cloud folders & backups' }
  ];

  function renderBotToggleHTML(id, checked) {
    return `<button type="button" data-setting-toggle="${esc(id)}" role="switch" aria-checked="${checked ? 'true' : 'false'}" class="relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition ${checked ? 'bg-slate-900' : 'bg-slate-300'}"><span class="inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${checked ? 'translate-x-4' : 'translate-x-0.5'}"></span></button>`;
  }

  function memorySearchHTML(count) {
    return count ? '<input type="search" data-memory-search aria-label="Search saved memories" placeholder="Search saved memories" autocomplete="off" class="w-full rounded-lg border border-slate-200 bg-transparent p-2 text-sm"><p hidden data-memory-empty role="status">No matching memories.</p>' : '';
  }

  function voiceOptionsHTML() {
    const hint = SpiciLocales.saved();
    return '<option value="auto">Auto-detect</option>' + SpiciLocales.codes.map(code =>
      `<option value="${code}" ${code === hint ? 'selected' : ''}>${SpiciLocales.names[code]}</option>`
    ).join('');
  }

  function renderBotSettingsAndModalsHTML() {
    const s = state.spiciSettings || INITIAL_STATE.spiciSettings;
    const me = getCurrentUser();
    const cfg = state.aiConfig || INITIAL_STATE.aiConfig;
    const links = Array.isArray(state.sharedLinks) ? state.sharedLinks : [];
    let html = '';

    // 1. Settings Modal (10 tabs: Account, Appearance, Behavior, Notifications, Customize, Connect Apps, Skills, Automation, Bots, Data Controls)
    if (state.botSettingsOpen) {
      const allTabs = [
        { id: 'behavior', label: 'Behavior', icon: 'sliders-horizontal' },
        { id: 'customize', label: 'Customize', icon: 'sparkles' },
        { id: 'connect_apps', label: 'Connect Apps', icon: 'blocks' },
        { id: 'skills', label: 'Skills', icon: 'wand-2' },
        { id: 'automation', label: 'Automation', icon: 'zap' },
        { id: 'bots', label: 'Agent', icon: 'sparkles' },
        { id: 'data_controls', label: 'Data Controls', icon: 'shield-check' }
      ];
      const sq = (state.botSettingsSearch || '').trim().toLowerCase();
      const filteredTabs = sq ? allTabs.filter((t) => t.label.toLowerCase().includes(sq)) : allTabs;
      const activeTab = allTabs.some((t) => t.id === state.botSettingsTab) ? state.botSettingsTab : 'behavior';

      let bodyHtml = '';
      if (activeTab === 'account') {
        bodyHtml = `
              <div class="space-y-4">
                <h3 class="text-base font-bold text-slate-900">Account</h3>
                <div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
                  <div>
                    <p class="text-xs font-bold text-slate-900">${me ? esc(me.name) : 'Guest'}</p>
                    <p class="text-[11px] text-slate-500">${me ? esc(me.email || '@' + me.username) : 'Not signed in'}</p>
                  </div>
                  <div class="flex items-center gap-2">
                    <button type="button" id="bot-set-manage-account-btn" class="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100">Manage Account</button>
                    <button type="button" id="bot-set-signout-btn" class="rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100">Sign Out</button>
                  </div>
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div class="rounded-xl border border-slate-200 p-3">
                    <label class="block text-[11px] font-bold text-slate-600 mb-1">Date of Birth</label>
                    <input id="bot-set-dob" type="date" value="${esc(s.account.dob || '')}" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                  </div>
                  <div class="rounded-xl border border-slate-200 p-3">
                    <label class="block text-[11px] font-bold text-slate-600 mb-1">App Language Preference</label>
                    <select id="bot-set-app-lang" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs">
                      <option value="en-IN" ${s.account.appLanguage === 'en-IN' ? 'selected' : ''}>English (Global)</option>
                      <option value="te-IN" ${s.account.appLanguage === 'te-IN' ? 'selected' : ''}>తెలుగు (Telugu)</option>
                      <option value="hi-IN" ${s.account.appLanguage === 'hi-IN' ? 'selected' : ''}>हिन्दी (Hindi)</option>
                      <option value="ta-IN" ${s.account.appLanguage === 'ta-IN' ? 'selected' : ''}>தமிழ் (Tamil)</option>
                      <option value="kn-IN" ${s.account.appLanguage === 'kn-IN' ? 'selected' : ''}>ಕನ್ನಡ (Kannada)</option>
                      <option value="ml-IN" ${s.account.appLanguage === 'ml-IN' ? 'selected' : ''}>മലയാളം (Malayalam)</option>
                      <option value="bn-IN" ${s.account.appLanguage === 'bn-IN' ? 'selected' : ''}>বাংলা (Bengali)</option>
                      <option value="mr-IN" ${s.account.appLanguage === 'mr-IN' ? 'selected' : ''}>मराठी (Marathi)</option>
                      <option value="gu-IN" ${s.account.appLanguage === 'gu-IN' ? 'selected' : ''}>ગુજરાતી (Gujarati)</option>
                      <option value="es-ES" ${s.account.appLanguage === 'es-ES' ? 'selected' : ''}>Español (Spanish)</option>
                      <option value="fr-FR" ${s.account.appLanguage === 'fr-FR' ? 'selected' : ''}>Français (French)</option>
                      <option value="de-DE" ${s.account.appLanguage === 'de-DE' ? 'selected' : ''}>Deutsch (German)</option>
                      <option value="ja-JP" ${s.account.appLanguage === 'ja-JP' ? 'selected' : ''}>日本語 (Japanese)</option>
                      <option value="ko-KR" ${s.account.appLanguage === 'ko-KR' ? 'selected' : ''}>한국어 (Korean)</option>
                      <option value="ru-RU" ${s.account.appLanguage === 'ru-RU' ? 'selected' : ''}>Русский (Russian)</option>
                      <option value="ar-SA" ${s.account.appLanguage === 'ar-SA' ? 'selected' : ''}>العربية (Arabic)</option>
                      <option value="zh-CN" ${s.account.appLanguage === 'zh-CN' ? 'selected' : ''}>中文 (Chinese)</option>
                    </select>
                  </div>
                </div>
                <div class="flex items-center justify-between rounded-2xl border border-slate-200 p-3.5">
                  <div>
                    <p class="text-xs font-bold text-slate-900">Your Plan</p>
                    <p class="text-[11px] text-slate-500">Current tier: <span class="font-bold text-slate-800">${esc(s.account.plan || 'Free')}</span></p>
                  </div>
                  <button type="button" id="bot-open-upgrade-btn" class="rounded-full bg-slate-900 px-4 py-1.5 text-xs font-bold text-white hover:bg-sky-600">Upgrade</button>
                </div>
              </div>
            `;
      } else if (activeTab === 'appearance') {
        bodyHtml = `
              <div class="space-y-4">
                <h3 class="text-base font-bold text-slate-900">Appearance</h3>
                <div class="rounded-2xl border border-slate-200 p-3.5 space-y-2">
                  <p class="text-xs font-bold text-slate-800">Theme</p>
                  <div class="grid grid-cols-3 gap-2">
                    ${['light', 'dark', 'system'].map((th) => `
                      <button type="button" data-setting-theme="${th}" class="rounded-xl border py-2 text-xs font-semibold capitalize ${s.appearance.theme === th ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}">${th}</button>
                    `).join('')}
                  </div>
                </div>
                <div class="divide-y divide-slate-200 rounded-2xl border border-slate-200 px-3.5">
                  <div class="flex items-center justify-between py-3 gap-3">
                    <div><p class="text-xs font-semibold text-slate-900">Reduce Motion</p><p class="text-[11px] text-slate-500">Use slower, minimal UI animations</p></div>
                    ${renderBotToggleHTML('appearance.reduceMotion', s.appearance.reduceMotion)}
                  </div>
                  <div class="flex items-center justify-between py-3 gap-3">
                    <div><p class="text-xs font-semibold text-slate-900">Show Suggestions</p><p class="text-[11px] text-slate-500">Display starter prompts &amp; smart suggestions</p></div>
                    ${renderBotToggleHTML('appearance.showSuggestions', s.appearance.showSuggestions)}
                  </div>
                  <div class="flex items-center justify-between py-3 gap-3">
                    <div><p class="text-xs font-semibold text-slate-900">Starter Prompts on New Chat</p><p class="text-[11px] text-slate-500">Show quick prompts on empty chat stage</p></div>
                    ${renderBotToggleHTML('appearance.starterPrompts', s.appearance.starterPrompts)}
                  </div>
                  <div class="flex items-center justify-between py-3 gap-3">
                    <div><p class="text-xs font-semibold text-slate-900">Wrap Long Code Blocks</p><p class="text-[11px] text-slate-500">Wrap long lines cleanly inside replies</p></div>
                    ${renderBotToggleHTML('appearance.wrapCodeBlocks', s.appearance.wrapCodeBlocks)}
                  </div>
                </div>
              </div>
            `;
      } else if (activeTab === 'behavior') {
        bodyHtml = `
              <div class="space-y-4">
                <h3 class="text-base font-bold text-slate-900">Behavior</h3>
                <div class="rounded-2xl border border-slate-200 p-3.5 space-y-3">
                  <div class="flex items-center justify-between">
                    <span class="text-xs font-semibold text-slate-900">Voice Speed</span>
                    <span class="text-xs font-bold text-sky-700">${Number(s.behavior.voiceSpeed || 1.03).toFixed(2)}x</span>
                  </div>
                  <input id="bot-set-voice-speed" type="range" min="0.7" max="1.5" step="0.05" value="${esc(s.behavior.voiceSpeed || 1.03)}" class="w-full accent-slate-900" />
                  <div class="grid grid-cols-2 gap-2 pt-1">
                    <button type="button" data-voice-gender="female" class="rounded-xl py-1.5 text-xs font-bold ${cfg.voiceGender === 'female' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}">Female Voice</button>
                    <button type="button" data-voice-gender="male" class="rounded-xl py-1.5 text-xs font-bold ${cfg.voiceGender === 'male' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}">Male Voice</button>
                  </div>
                </div>
                <div class="rounded-2xl border border-slate-200 p-3.5 space-y-2">
                  <label class="block text-xs font-semibold text-slate-900">Personality</label>
                  <select id="bot-set-personality" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">
                    ${['Warm & Wise', 'Direct & Analytical', 'Calm Spiritual Guide', 'Socratic Researcher'].map((p) => `<option value="${p}" ${s.behavior.personality === p ? 'selected' : ''}>${p}</option>`).join('')}
                  </select>
                </div>
                <div class="divide-y divide-slate-200 rounded-2xl border border-slate-200 px-3.5">
                  <div class="flex items-center justify-between py-3 gap-3">
                    <div><p class="text-xs font-semibold text-slate-900">Dictation Refinement</p><p class="text-[11px] text-slate-500">Clean up spoken voice transcripts automatically</p></div>
                    ${renderBotToggleHTML('behavior.dictationRefinement', s.behavior.dictationRefinement)}
                  </div>
                  <div class="flex items-center justify-between py-3 gap-3">
                    <div><p class="text-xs font-semibold text-slate-900">Auto-Scroll on Send</p><p class="text-[11px] text-slate-500">Automatically scroll to new messages</p></div>
                    ${renderBotToggleHTML('behavior.autoScroll', s.behavior.autoScroll)}
                  </div>
                  <div class="flex items-center justify-between py-3 gap-3">
                    <div><p class="text-xs font-semibold text-slate-900">Auto-Speak Replies</p><p class="text-[11px] text-slate-500">Read AI answers aloud automatically</p></div>
                    ${renderBotToggleHTML('aiConfig.autoSpeak', cfg.autoSpeak)}
                  </div>
                </div>
              </div>
            `;
      } else if (activeTab === 'notifications') {
        bodyHtml = `
              <div class="space-y-4">
                <h3 class="text-base font-bold text-slate-900">Notifications</h3>
                <div class="divide-y divide-slate-200 rounded-2xl border border-slate-200 px-3.5">
                  <div class="flex items-center justify-between py-3 gap-3">
                    <div><p class="text-xs font-semibold text-slate-900">Browser Notifications</p><p class="text-[11px] text-slate-500">Alert when long research or automations complete</p></div>
                    ${renderBotToggleHTML('notifications.browser', s.notifications.browser)}
                  </div>
                  <div class="flex items-center justify-between py-3 gap-3">
                    <div><p class="text-xs font-semibold text-slate-900">Email Updates</p><p class="text-[11px] text-slate-500">Receive important Spici account &amp; digest emails</p></div>
                    ${renderBotToggleHTML('notifications.email', s.notifications.email)}
                  </div>
                  <div class="flex items-center justify-between py-3 gap-3">
                    <div><p class="text-xs font-semibold text-slate-900">Product Updates</p><p class="text-[11px] text-slate-500">New Spici AI capabilities, smart modes &amp; R&amp;D releases</p></div>
                    ${renderBotToggleHTML('notifications.productUpdates', s.notifications.productUpdates)}
                  </div>
                  <div class="flex items-center justify-between py-3 gap-3">
                    <div><p class="text-xs font-semibold text-slate-900">Future Tips &amp; Occasional Offers</p><p class="text-[11px] text-slate-500">Helpful usage tips and occasional plan offers</p></div>
                    ${renderBotToggleHTML('notifications.futureTipsOffers', s.notifications.futureTipsOffers)}
                  </div>
                </div>
              </div>
            `;
      } else if (activeTab === 'customize') {
        const presets = [
          { id: 'default', label: 'Default' },
          { id: 'custom', label: 'Custom' },
          { id: 'concise', label: 'Concise' },
          { id: 'formal', label: 'Formal' },
          { id: 'tutor', label: 'Tutor' },
          { id: 'comprehensive', label: 'Comprehensive' }
        ];
        bodyHtml = `
              <div class="space-y-4">
                <div>
                  <h3 class="text-base font-bold text-slate-900">Customize</h3>
                  <p class="text-xs text-slate-500">Personalize how Spici responds to you</p>
                </div>
                <div class="flex flex-wrap gap-2">
                  ${presets.map((p) => `
                    <button type="button" data-customize-preset="${p.id}" class="rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${s.customize.preset === p.id ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}">${p.label}</button>
                  `).join('')}
                </div>
                ${s.customize.preset === 'custom' ? `
                  <div class="space-y-2 fade-in">
                    <label class="block text-xs font-semibold text-slate-700">Custom Instructions</label>
                    <textarea id="bot-set-custom-prompt" rows="4" placeholder="Tell Spici how you want it to think, format, and speak..." class="w-full rounded-2xl border border-slate-300 p-3 text-xs">${esc(s.customize.customPrompt || '')}</textarea>
                  </div>
                ` : `
                  <div class="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                    Active style: <strong class="text-slate-900 capitalize">${esc(s.customize.preset)}</strong>
                  </div>
                `}
                <div class="flex items-center justify-end gap-2 pt-2">
                  <button type="button" id="bot-customize-reset-btn" class="rounded-full border border-slate-300 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">Reset</button>
                  <button type="button" id="bot-customize-save-btn" class="rounded-full bg-slate-900 px-4 py-1.5 text-xs font-bold text-white hover:bg-sky-600">Save</button>
                </div>
              </div>
            `;
      } else if (activeTab === 'connect_apps') {
        const cq = (s.connectApps.search || '').trim().toLowerCase();
        const cCat = s.connectApps.category || 'All';
        const cats = ['All', 'Developer', 'Productivity', 'Google Workspace'];
        const catalog = (Array.isArray(state.botConnectorCatalog) && state.botConnectorCatalog.length)
          ? state.botConnectorCatalog
          : CONNECT_APPS_CATALOG.map((a) => ({ connectorId: a.id, name: a.name, kind: 'webhook', category: a.category, desc: a.desc }));
        const dbConns = Array.isArray(state.botConnectors) ? state.botConnectors : [];
        const apps = catalog.filter((a) => (cCat === 'All' || a.category === cCat) && (!cq || a.name.toLowerCase().includes(cq) || a.desc.toLowerCase().includes(cq) || a.category.toLowerCase().includes(cq)));
        const editingConn = state.botConnectorEditingId
          ? (dbConns.find((c) => c.connectorId === state.botConnectorEditingId) || catalog.find((c) => c.connectorId === state.botConnectorEditingId))
          : null;
        bodyHtml = `
              <div class="space-y-3">
                <div class="flex items-center justify-between gap-2">
                  <div>
                    <h3 class="text-base font-bold text-slate-900">MCP Servers &amp; App Connectors</h3>
                    <p class="text-[11px] text-slate-500">Connect Composio MCP, custom MCP servers, or REST/Slack webhooks (with HITL approval gate)</p>
                  </div>
                </div>
                <input id="bot-apps-search" type="text" autocomplete="off" value="${esc(s.connectApps.search || '')}" placeholder="Search MCP servers &amp; apps (Composio, MCP, Slack, Notion, GitHub...)" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />
                <div class="flex flex-wrap gap-1.5">
                  ${cats.map((c) => `<button type="button" data-app-cat="${esc(c)}" class="rounded-full px-2.5 py-1 text-[11px] font-semibold ${cCat === c ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">${esc(c)}</button>`).join('')}
                </div>
                ${editingConn ? `
                  <form id="bot-connector-config-form" data-connector-id="${esc(editingConn.connectorId)}" class="space-y-2 rounded-2xl border border-sky-200 bg-sky-50/60 p-3 text-xs fade-in">
                    <div class="flex items-center justify-between">
                      <span class="font-bold text-slate-900">Configure ${esc(editingConn.name)} (${esc(editingConn.kind || 'mcp').toUpperCase()})</span>
                      <button type="button" id="bot-connector-cancel-btn" class="text-[11px] font-semibold text-slate-500 hover:text-slate-900">Cancel</button>
                    </div>
                    <input id="bot-conn-url" type="url" required value="${esc(editingConn.endpointUrl || '')}" placeholder="https://mcp.composio.dev/... or webhook URL" class="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs" />
                    <input id="bot-conn-auth" type="password" placeholder="${editingConn.hasAuth ? 'Saved (leave blank to keep existing key/token)' : 'Optional Bearer token / API key'}" class="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs" />
                    <div class="flex justify-end gap-2">
                      <button type="submit" class="rounded-full bg-slate-900 px-4 py-1.5 text-xs font-bold text-white hover:bg-sky-600">Save &amp; Connect</button>
                    </div>
                  </form>
                ` : ''}
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-60 overflow-y-auto pr-1">
                  ${apps.map((app) => {
          const live = dbConns.find((c) => c.connectorId === app.connectorId && c.enabled);
          const isConn = Boolean(live);
          return `
                      <div class="flex flex-col justify-between gap-2 rounded-2xl border ${isConn ? 'border-emerald-300 bg-emerald-50/30' : 'border-slate-200'} p-3">
                        <div class="min-w-0">
                          <div class="flex items-center justify-between gap-1">
                            <p class="text-xs font-bold text-slate-900 truncate">${esc(app.name)}</p>
                            <span class="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-600">${esc(app.kind || 'app')}</span>
                          </div>
                          <p class="text-[11px] text-slate-500 mt-0.5">${esc(app.desc)}</p>
                          ${live && live.endpointUrl ? `<p class="text-[10px] text-emerald-700 truncate mt-1 font-mono">${esc(live.endpointUrl)}</p>` : ''}
                        </div>
                        <div class="flex items-center gap-1.5 pt-1">
                          <button type="button" data-config-connector="${esc(app.connectorId)}" class="rounded-full border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50">${isConn ? 'Configure' : 'Connect'}</button>
                          ${isConn && app.kind === 'mcp' ? `<button type="button" data-discover-connector="${esc(app.connectorId)}" class="rounded-full border border-sky-300 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100">List Tools</button>` : ''}
                          ${isConn ? `<button type="button" data-disconnect-connector="${esc(app.connectorId)}" class="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100">Remove</button>` : ''}
                        </div>
                      </div>
                    `;
        }).join('')}
                </div>
              </div>
            `;
      } else if (activeTab === 'skills') {
        const dbSkills = (Array.isArray(state.botSkills) && state.botSkills.length) ? state.botSkills : (s.skills.list || []);
        bodyHtml = `
              <div class="space-y-4">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 class="text-base font-bold text-slate-900">Reusable Skills (SKILL.md &amp; /Slash Triggers)</h3>
                    <p class="text-xs text-slate-500">Server-persisted SOPs. Type <span class="font-mono font-bold text-sky-700">/skill</span> in chat to invoke.</p>
                  </div>
                  <div class="flex items-center gap-2">
                    <label class="cursor-pointer rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                      Upload SKILL.md
                      <input id="bot-skill-doc-input" type="file" accept=".txt,.md,.csv,.json" class="hidden" />
                    </label>
                    <button type="button" id="bot-add-skill-toggle-btn" class="rounded-full bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-sky-600">+ Add Skill</button>
                  </div>
                </div>
                ${s.skills.addingOpen ? `
                  <form id="bot-add-skill-form" class="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3 fade-in">
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input id="bot-skill-name" type="text" required placeholder="Skill name (e.g., Gita Synthesis)" class="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs" />
                      <input id="bot-skill-trigger" type="text" placeholder="Slash trigger (e.g., /gita-sync)" class="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono" />
                    </div>
                    <textarea id="bot-skill-inst" rows="2" required placeholder="Step-by-step instructions &amp; tool sequence..." class="w-full rounded-xl border border-slate-300 bg-white p-2 text-xs"></textarea>
                    <button type="submit" class="rounded-full bg-slate-900 px-4 py-1.5 text-xs font-bold text-white">Save Skill to DB</button>
                  </form>
                ` : ''}
                <div class="space-y-2 max-h-64 overflow-y-auto pr-1">
                  ${dbSkills.map((sk) => `
                    <div class="flex items-start justify-between gap-3 rounded-2xl border border-slate-200 p-3">
                      <div class="min-w-0">
                        <p class="text-xs font-bold text-slate-900">${esc(sk.name)} ${sk.triggerCmd ? `<span class="ml-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-mono font-bold text-sky-700">${esc(sk.triggerCmd)}</span>` : ''} <span class="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">${esc(sk.category || 'Personal')}</span></p>
                        <p class="text-[11px] text-slate-500 mt-0.5">${esc(sk.instructions)}</p>
                      </div>
                      <div class="flex items-center gap-2 shrink-0">
                        ${renderBotToggleHTML('skill:' + sk.id, sk.enabled)}
                        ${!sk.builtIn ? `<button type="button" data-delete-skill="${esc(sk.id)}" class="text-slate-400 hover:text-rose-600"><i data-lucide="trash-2" class="h-3.5 w-3.5"></i></button>` : ''}
                      </div>
                    </div>
                  `).join('')}
                </div>
              </div>
            `;
      } else if (activeTab === 'automation') {
        const aq = (s.automations.search || '').trim().toLowerCase();
        const aCat = s.automations.category || 'All';
        const aCats = ['All', 'News', 'Productivity', 'Finance', 'Research', 'Style'];
        const dbRoutines = (Array.isArray(state.botRoutines) && state.botRoutines.length) ? state.botRoutines : (s.automations.list || []);
        const autos = dbRoutines.filter((a) => (aCat === 'All' || a.category === aCat) && (!aq || a.title.toLowerCase().includes(aq) || a.prompt.toLowerCase().includes(aq) || a.category.toLowerCase().includes(aq)));
        const botsList = (Array.isArray(state.botRoster) && state.botRoster.length) ? state.botRoster : [{ slug: 'coordinator', name: 'Spici Coordinator' }];
        bodyHtml = `
              <div class="space-y-3">
                <div class="flex items-center justify-between gap-2">
                  <div>
                    <h3 class="text-base font-bold text-slate-900">Always-On Routines (Background Scheduler)</h3>
                    <p class="text-[11px] text-slate-500">Runs automatically on the server &amp; saves output to Workspace reports</p>
                  </div>
                  <button type="button" id="bot-add-auto-toggle-btn" class="rounded-full bg-slate-900 px-3 py-1 text-xs font-bold text-white">+ New Routine</button>
                </div>
                <input id="bot-auto-search" type="text" autocomplete="off" value="${esc(s.automations.search || '')}" placeholder="Search routines..." class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />
                <div class="flex flex-wrap gap-1.5">
                  ${aCats.map((c) => `<button type="button" data-auto-cat="${esc(c)}" class="rounded-full px-2.5 py-1 text-[11px] font-semibold ${aCat === c ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">${esc(c)}</button>`).join('')}
                </div>
                ${s.automations.addingOpen ? `
                  <form id="bot-add-auto-form" class="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3 fade-in">
                    <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input id="bot-auto-title" type="text" required placeholder="Routine title" class="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs" />
                      <select id="bot-auto-cat-sel" class="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs">
                        ${['News', 'Productivity', 'Finance', 'Research', 'Style'].map((c) => `<option value="${c}">${c}</option>`).join('')}
                      </select>
                      <select id="bot-auto-sched-type" class="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs">
                        <option value="hourly">Every Hour</option>
                        <option value="daily" selected>Daily</option>
                        <option value="weekly">Weekly</option>
                        <option value="manual">Manual Only</option>
                      </select>
                    </div>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <select id="bot-auto-bot-sel" class="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs">
                        ${botsList.map((b) => `<option value="${esc(b.slug)}">@${esc(b.slug)} (${esc(b.name)})</option>`).join('')}
                      </select>
                      <input id="bot-auto-schedule" type="text" placeholder="Label (e.g., Daily 8:00 AM)" class="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs" />
                    </div>
                    <textarea id="bot-auto-prompt" rows="2" required placeholder="What should the teammate run autonomously?" class="w-full rounded-xl border border-slate-300 bg-white p-2 text-xs"></textarea>
                    <button type="submit" class="rounded-full bg-slate-900 px-4 py-1.5 text-xs font-bold text-white">Save Routine</button>
                  </form>
                ` : ''}
                <div class="space-y-2 max-h-56 overflow-y-auto pr-1">
                  ${autos.map((a) => `
                    <div class="rounded-2xl border border-slate-200 p-3 space-y-1.5">
                      <div class="flex items-start justify-between gap-3">
                        <div class="min-w-0">
                          <p class="text-xs font-bold text-slate-900">${esc(a.title)} <span class="ml-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">${esc(a.category)}</span> ${a.botId ? `<span class="ml-1 rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-mono font-semibold text-violet-700">@${esc(a.botId)}</span>` : ''}</p>
                          <p class="text-[10px] text-slate-400">${esc(a.scheduleExpr || a.schedule || 'Daily')} ${a.lastStatus && a.lastStatus !== 'idle' ? `• Last: ${esc(a.lastStatus)}` : ''}</p>
                          <p class="text-[11px] text-slate-600 mt-0.5">${esc(a.prompt)}</p>
                        </div>
                        <div class="flex items-center gap-2 shrink-0">
                          <button type="button" data-run-routine="${esc(a.id)}" class="rounded-full border border-slate-300 bg-white px-2.5 py-1 text-[10px] font-bold text-slate-800 hover:bg-slate-900 hover:text-white">Run Now</button>
                          ${renderBotToggleHTML('auto:' + a.id, a.enabled)}
                          <button type="button" data-delete-routine="${esc(a.id)}" class="text-slate-400 hover:text-rose-600"><i data-lucide="trash-2" class="h-3.5 w-3.5"></i></button>
                        </div>
                      </div>
                      ${a.lastOutput ? `<div class="rounded-xl bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600 line-clamp-2">${esc(a.lastOutput)}</div>` : ''}
                    </div>
                  `).join('')}
                </div>
              </div>
            `;
      } else if (activeTab === 'bots') {
        const botMemories = Array.isArray(state.agentMemory) ? state.agentMemory : [];
        const vGender = cfg.voiceGender || 'female';
        const vLang = cfg.voiceLang || 'en-IN';
        const matchedV = typeof pickSweetFemaleVoice === 'function' ? pickSweetFemaleVoice(vLang) : null;
        bodyHtml = `
              <div class="space-y-4 max-h-[430px] overflow-y-auto pr-1">
                <h3 class="text-base font-bold text-slate-900">Spici AI Preferences</h3>
                <div class="rounded-2xl border border-slate-200 p-3.5 space-y-2.5 text-xs">
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-bold text-slate-900">Voice Tone (Auto-Saved &amp; Sound Preview)</span>
                    <span class="text-[11px] font-semibold text-sky-700">${matchedV ? esc(matchedV.name) : (vGender === 'male' ? 'Male Pitch' : 'Female Pitch')}</span>
                  </div>
                  <div class="grid grid-cols-2 gap-2">
                    <button type="button" data-voice-gender="female" class="rounded-xl border py-2 font-bold transition ${vGender === 'female' ? 'border-sky-600 bg-sky-600 text-white shadow-sm' : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'}">${vGender === 'female' ? '✓ ' : ''}Female Voice</button>
                    <button type="button" data-voice-gender="male" class="rounded-xl border py-2 font-bold transition ${vGender === 'male' ? 'border-sky-600 bg-sky-600 text-white shadow-sm' : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'}">${vGender === 'male' ? '✓ ' : ''}Male Voice</button>
                  </div>
                </div>

                <form id="bot-style-form" class="space-y-3 rounded-2xl border border-slate-200 p-3.5 text-xs">
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label class="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">Voice recognition hint</label>
                      <select id="bot-mic-lang-select" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">
                        ${voiceOptionsHTML()}
                      </select>
                    </div>
                    <div class="flex items-end">
                      <button type="button" id="bot-auto-speak-btn" class="w-full rounded-xl border py-2 text-xs font-bold ${cfg.autoSpeak ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-50 text-slate-700'}">
                        ${cfg.autoSpeak ? '🔊 Auto-Speak: ON' : '🔇 Auto-Speak: OFF'}
                      </button>
                    </div>
                  </div>
                  <details class="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                    <summary class="cursor-pointer font-semibold text-slate-700">Advanced AI Config</summary>
                    <div class="mt-2.5 space-y-2">
                      <input id="bot-cfg-name" type="text" value="${esc(!cfg.botName || /spici\s*bot/i.test(cfg.botName) ? 'Spici AI' : cfg.botName)}" placeholder="AI Assistant Name" class="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs" />
                      <input id="bot-cfg-gemini-key" type="password" value="${esc(cfg.geminiKey || '')}" placeholder="Optional personal API key" class="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs" />
                      <textarea id="bot-cfg-style" rows="2" placeholder="Reply style instructions..." class="w-full rounded-xl border border-slate-300 bg-white p-2 text-xs">${esc(cfg.styleRule || '')}</textarea>
                    </div>
                  </details>
                  <div class="flex justify-end">
                    <button type="submit" class="rounded-full bg-slate-900 px-4 py-1.5 text-xs font-bold text-white hover:bg-sky-600">Save Preferences</button>
                  </div>
                </form>

                <div class="rounded-2xl border border-slate-200 p-3.5 space-y-2 text-xs">
                  <p class="font-bold text-slate-900">Agent Long-Term Memory (${botMemories.length})</p>
                  ${memorySearchHTML(botMemories.length)}
                  <div class="space-y-1.5 max-h-40 overflow-y-auto">
                    ${botMemories.length ? botMemories.map((m) => `
                      <div class="flex items-start justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                        <div class="min-w-0">
                          <p class="font-bold text-sky-700 truncate">${esc(m.key)}</p>
                          <p class="text-[11px] text-slate-600">${esc(m.value)}</p>
                        </div>
                        <button type="button" data-delete-memory="${esc(m.id)}" class="shrink-0 text-slate-400 hover:text-rose-600"><i data-lucide="trash-2" class="h-3.5 w-3.5"></i></button>
                      </div>
                    `).join('') : '<p class="text-[11px] text-slate-500">Tell Spici AI your preferences (e.g. "Remember I prefer Telugu replies") and it persists across sessions.</p>'}
                  </div>
                </div>

                ${(() => {
            const pi = state.personalIntel || {};
            const p = pi.prefs || {};
            const piFields = [
              { key: 'communicationStyle', label: 'Communication Style', placeholder: 'e.g. concise, analytical, warm' },
              { key: 'explanationDepth', label: 'Explanation Depth (brief | standard | deep)', placeholder: 'standard' },
              { key: 'reasoningPrinciples', label: 'Reasoning Principles', placeholder: 'e.g. first principles, cite evidence' },
              { key: 'interests', label: 'Interests', placeholder: 'e.g. neuroscience, Vedanta, physics' },
              { key: 'goals', label: 'Goals', placeholder: 'e.g. daily meditation & R&D notes' },
              { key: 'values', label: 'Values', placeholder: 'e.g. clarity, intellectual honesty' },
              { key: 'preferredSources', label: 'Preferred Sources', placeholder: 'e.g. peer-reviewed papers, Upanishads' }
            ];
            return `
                    <div class="rounded-2xl border border-slate-200 p-3.5 space-y-2.5 text-xs">
                      <div class="flex items-center justify-between gap-2">
                        <div>
                          <p class="font-bold text-slate-900">Personal Intelligence Profile</p>
                          <p class="text-[11px] text-slate-500">View, edit, or delete preferences stored in your account. Requires explicit consent.</p>
                        </div>
                        <button type="button" data-del-pi-key="all" class="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[10px] font-semibold text-rose-700 hover:bg-rose-100">Clear All</button>
                      </div>
                      <div class="space-y-2">
                        ${piFields.map((f) => `
                          <div class="flex items-center gap-1.5">
                            <div class="flex-1">
                              <label class="block text-[10px] font-semibold text-slate-500">${esc(f.label)}</label>
                              <input type="text" id="pi-field-${esc(f.key)}" value="${esc(p[f.key] || '')}" placeholder="${esc(f.placeholder)}" class="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-xs" />
                            </div>
                            ${p[f.key] ? `<button type="button" data-del-pi-key="${esc(f.key)}" class="mt-4 shrink-0 text-slate-400 hover:text-rose-600" title="Delete ${esc(f.label)}"><i data-lucide="trash-2" class="h-3.5 w-3.5"></i></button>` : ''}
                          </div>
                        `).join('')}
                        <div>
                          <label class="block text-[10px] font-semibold text-slate-500">Preferred Language</label>
                          <input type="text" id="pi-field-language" value="${esc(pi.language || 'en')}" placeholder="en" class="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-xs" />
                        </div>
                      </div>
                      <label class="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2 text-[11px] text-slate-700 cursor-pointer">
                        <input type="checkbox" id="pi-consent-checkbox" ${p.consentGranted ? 'checked' : ''} class="mt-0.5 rounded border-slate-300" />
                        <span>I consent to Spici AI storing and using these personal preferences to tailor replies (AI remains an external assistant, never your identity).</span>
                      </label>
                      <div class="flex justify-end gap-2">
                        <button type="button" id="pi-load-btn" class="rounded-full border border-slate-300 bg-white px-3 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100">Reload</button>
                        <button type="button" id="pi-save-btn" class="rounded-full bg-sky-600 px-3.5 py-1 text-[11px] font-bold text-white hover:bg-sky-700">Save Profile</button>
                      </div>
                    </div>
                  `;
          })()}
              </div>
            `;
      } else if (activeTab === 'billing') {
        const bMe = state.billingMe || {};
        const sub = bMe.subscription || { planId: 'free', planName: 'Free', status: 'active', plan: { quotas: { textRequestsPerMonth: 40, voiceMinutesPerMonth: 5, documentUploadsPerMonth: 3 } } };
        const usage = bMe.usage || { textRequests: 0, voiceSeconds: 0, documentUploads: 0 };
        const q = (sub.plan && sub.plan.quotas) || { textRequestsPerMonth: 40, voiceMinutesPerMonth: 5, documentUploadsPerMonth: 3 };
        const orders = Array.isArray(bMe.orders) ? bMe.orders : [];
        const rp = state.billingRefundPolicy || bMe.refundPolicy;
        const voiceMinsUsed = Math.ceil((usage.voiceSeconds || 0) / 60);
        bodyHtml = `
              <div class="space-y-4 max-h-[430px] overflow-y-auto pr-1 text-xs">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 class="text-base font-bold text-slate-900">Usage &amp; Subscription</h3>
                    <p class="text-[11px] text-slate-500">Zero-fee BharatPe UPI billing · Plans activate after UTR verification</p>
                  </div>
                  <div class="flex items-center gap-2">
                    <button type="button" id="bot-billing-refresh-btn" class="rounded-full border border-slate-300 bg-white px-3 py-1 font-semibold text-slate-700 hover:bg-slate-50">Refresh</button>
                    <button type="button" id="bot-open-upgrade-btn" class="rounded-full bg-slate-900 px-3.5 py-1 font-bold text-white hover:bg-sky-600">View Plans</button>
                  </div>
                </div>
                <div class="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p class="font-bold text-slate-900">Current Plan: ${esc(sub.planName || 'Free')} <span class="ml-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 uppercase">${esc(sub.status || 'active')}</span></p>
                      ${sub.expiresAt ? `<p class="text-[11px] text-slate-500">Expires: ${esc(new Date(sub.expiresAt).toLocaleDateString())}${sub.cancelAtPeriodEnd ? ' (Cancels at period end)' : ''}</p>` : '<p class="text-[11px] text-slate-500">Free monthly tier</p>'}
                    </div>
                    ${sub.planId !== 'free' ? `
                      <div class="flex items-center gap-1.5">
                        <button type="button" id="bot-billing-cancel-btn" class="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100">Cancel Renewal</button>
                        <button type="button" id="bot-billing-downgrade-btn" class="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100">Downgrade Free</button>
                      </div>
                    ` : ''}
                  </div>
                  <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                    <div class="rounded-xl border border-slate-200 bg-white p-2.5">
                      <p class="text-[10px] font-semibold text-slate-500">Text Requests</p>
                      <p class="text-sm font-bold text-slate-900">${usage.textRequests || 0} / ${q.textRequestsPerMonth}</p>
                    </div>
                    <div class="rounded-xl border border-slate-200 bg-white p-2.5">
                      <p class="text-[10px] font-semibold text-slate-500">Voice Minutes</p>
                      <p class="text-sm font-bold text-slate-900">${voiceMinsUsed} / ${q.voiceMinutesPerMonth} min</p>
                    </div>
                    <div class="rounded-xl border border-slate-200 bg-white p-2.5">
                      <p class="text-[10px] font-semibold text-slate-500">Doc Uploads</p>
                      <p class="text-sm font-bold text-slate-900">${usage.documentUploads || 0} / ${q.documentUploadsPerMonth}</p>
                    </div>
                  </div>
                </div>
                <div class="rounded-2xl border border-slate-200 p-3.5 space-y-2">
                  <p class="font-bold text-slate-900">Billing &amp; UTR History (${orders.length})</p>
                  ${orders.length ? `
                    <div class="space-y-1.5 max-h-44 overflow-y-auto">
                      ${orders.map((o) => `
                        <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                          <div class="min-w-0">
                            <p class="font-bold text-slate-900">${esc(o.plan_id)} · ₹${esc(o.amount_inr)} <span class="ml-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${o.status === 'verified' ? 'bg-emerald-100 text-emerald-800' : o.status === 'rejected' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'}">${esc(o.status)}</span></p>
                            <p class="text-[11px] text-slate-500 font-mono">Order: ${esc(o.id)}${o.utr ? ` · UTR: ${esc(o.utr)}` : ''}</p>
                            ${o.rejection_reason ? `<p class="text-[11px] text-rose-600">${esc(o.rejection_reason)}</p>` : ''}
                          </div>
                          ${(o.status === 'pending' || o.status === 'rejected') ? `<button type="button" data-resume-order-utr="${esc(o.id)}" class="rounded-full bg-slate-900 px-3 py-1 text-[11px] font-bold text-white hover:bg-sky-600">Enter UTR</button>` : ''}
                        </div>
                      `).join('')}
                    </div>
                  ` : '<p class="text-[11px] text-slate-500">No billing orders yet.</p>'}
                </div>
                ${rp ? `
                  <div class="rounded-2xl border border-slate-200 bg-slate-50 p-3 space-y-1">
                    <p class="font-bold text-slate-900">${esc(rp.title)}</p>
                    <p class="text-[11px] text-slate-600">${esc(rp.summary)}</p>
                  </div>
                ` : ''}
              </div>
            `;
      } else if (activeTab === 'data_controls') {
        const pct = Math.min(100, Math.round((Number(s.dataControls.storageUsedMb || 4.2) / Number(s.dataControls.storageLimitMb || 1024)) * 100));
        bodyHtml = `
              <div class="space-y-4 max-h-[430px] overflow-y-auto pr-1">
                <h3 class="text-base font-bold text-slate-900">Data Controls</h3>
                <div class="divide-y divide-slate-200 rounded-2xl border border-slate-200 px-3.5">
                  <div class="flex items-start justify-between py-3 gap-3">
                    <div>
                      <p class="text-xs font-bold text-slate-900">Improve the Data Model (Personalization)</p>
                      <p class="text-[11px] leading-relaxed text-slate-500 mt-0.5">By allowing your data to our training models, you will help to enhance our experience and improve quality of the model of all users. We measure to ensure privacy is protected through the process. Please review your settings across the service.</p>
                    </div>
                    ${renderBotToggleHTML('dataControls.improveModel', s.dataControls.improveModel)}
                  </div>
                  <div class="flex items-start justify-between py-3 gap-3">
                    <div>
                      <p class="text-xs font-bold text-slate-900">Personalize Spici using Spici</p>
                      <p class="text-[11px] leading-relaxed text-slate-500 mt-0.5">Allow your Spici R&amp;D data to be used for personalized and enhancing your Spici AI experience (Spici R&amp;D user profiles, account info &amp; location, settings, preferences, and posts viewable on your account).</p>
                    </div>
                    ${renderBotToggleHTML('dataControls.personalizeUsingSpici', s.dataControls.personalizeUsingSpici)}
                  </div>
                  <div class="flex items-start justify-between py-3 gap-3">
                    <div>
                      <p class="text-xs font-bold text-slate-900">Personalize with Conversation History</p>
                      <p class="text-[11px] leading-relaxed text-slate-500 mt-0.5">Allow Spici AI to remember details from your previous conversations. Private chats are never stored.</p>
                    </div>
                    ${renderBotToggleHTML('dataControls.personalizeWithHistory', s.dataControls.personalizeWithHistory)}
                  </div>
                  <div class="flex items-start justify-between py-3 gap-3">
                    <div>
                      <p class="text-xs font-bold text-slate-900">Sharing — Allow Chat Link Sharing</p>
                      <p class="text-[11px] text-slate-500 mt-0.5">Allow sharing chats using only with your chat link.</p>
                    </div>
                    ${renderBotToggleHTML('dataControls.allowLinkSharing', s.dataControls.allowLinkSharing)}
                  </div>
                </div>

                <div class="rounded-2xl border border-slate-200 p-3.5 space-y-3">
                  <p class="text-xs font-bold text-slate-900">Account Data &amp; Storage</p>
                  <div>
                    <div class="flex justify-between text-[11px] text-slate-600 mb-1"><span>File Storage Used</span><span>${s.dataControls.storageUsedMb} MB / 1 GB (1024 MB)</span></div>
                    <div class="h-2 w-full rounded-full bg-slate-100 overflow-hidden"><div class="h-full bg-slate-900 rounded-full" style="width:${Math.max(2, pct)}%"></div></div>
                  </div>
                  <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div><p class="font-semibold text-slate-800">Shared Links (${links.length})</p><p class="text-[11px] text-slate-500">See all the shared links you have created &amp; revoke access</p></div>
                    <button type="button" id="bot-dc-open-links-btn" class="rounded-full border border-slate-300 px-3 py-1 font-semibold text-slate-700 hover:bg-slate-50">Manage</button>
                  </div>
                  <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span class="font-semibold text-slate-800">Delete All Conversations</span>
                    <button type="button" id="bot-dc-delete-chats-btn" class="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 font-semibold text-rose-700 hover:bg-rose-100">Delete All</button>
                  </div>
                  <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span class="font-semibold text-slate-800">Delete All Image Data</span>
                    <button type="button" id="bot-dc-delete-images-btn" class="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 font-semibold text-rose-700 hover:bg-rose-100">Delete</button>
                  </div>
                  <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span class="font-semibold text-slate-800">Export Account Data</span>
                    <button type="button" id="bot-dc-export-btn" class="rounded-full border border-slate-300 px-3 py-1 font-semibold text-slate-700 hover:bg-slate-50">Export JSON</button>
                  </div>
                  <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span class="font-semibold text-rose-700">Delete Account Permanently</span>
                    <button type="button" id="open-delete-account-btn" class="rounded-full bg-rose-600 px-3 py-1 font-bold text-white hover:bg-rose-700">Delete Account</button>
                  </div>
                </div>

                <div class="flex items-center justify-between rounded-2xl border border-slate-200 p-3.5 text-xs">
                  <div><p class="font-bold text-slate-900">Browsing Data — Clear Cache</p><p class="text-[11px] text-slate-500">Clear the local cache application state on your device</p></div>
                  <button type="button" id="bot-dc-clear-cache-btn" class="rounded-full border border-slate-300 px-3.5 py-1 font-semibold text-slate-700 hover:bg-slate-50">Clear</button>
                </div>

                <div class="rounded-2xl border border-slate-200 p-3.5 space-y-2 text-xs">
                  <p class="font-bold text-slate-900">Legal</p>
                  <div class="flex flex-wrap gap-3 text-[11px] font-semibold text-sky-700">
                    <button type="button" data-open-policy="terms" class="hover:underline">Terms of Service</button>
                    <button type="button" data-open-policy="privacy" class="hover:underline">Privacy Policy</button>
                    <button type="button" data-open-policy="acceptable" class="hover:underline">Acceptable Use Policy</button>
                    <button type="button" data-open-policy="cookies" class="hover:underline">Cookie Policy</button>
                  </div>
                </div>
              </div>
            `;
      }

      html += `
            <div id="spici-settings-modal" class="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5 backdrop-blur-xs">
              <div class="flex w-full max-w-4xl max-h-[88vh] flex-col sm:flex-row overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl fade-in">
                <!-- Left Search & Settings Nav -->
                <div class="w-full sm:w-60 shrink-0 border-b sm:border-b-0 sm:border-r border-slate-200 bg-slate-50 p-3 flex flex-col gap-2">
                  <div class="flex items-center justify-between gap-2">
                    <div class="relative flex-1">
                      <i data-lucide="search" class="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"></i>
                      <input id="bot-settings-search-input" type="text" autocomplete="off" value="${esc(state.botSettingsSearch || '')}" placeholder="Search settings..." class="w-full rounded-xl border border-slate-300 bg-white py-1.5 pl-8 pr-2.5 text-xs" />
                    </div>
                    <button type="button" id="bot-close-settings-modal-btn" class="sm:hidden rounded-lg p-1.5 text-slate-500 hover:bg-slate-200"><i data-lucide="x" class="h-4 w-4"></i></button>
                  </div>
                  <div class="flex sm:flex-col gap-1 overflow-x-auto sm:overflow-y-auto pb-1 sm:pb-0">
                    ${filteredTabs.map((tab) => `
                      <button type="button" data-settings-tab="${tab.id}" class="flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold transition ${activeTab === tab.id ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-200/70'}">
                        <i data-lucide="${tab.icon}" class="h-3.5 w-3.5 shrink-0"></i>
                        <span>${esc(tab.label)}</span>
                      </button>
                    `).join('')}
                  </div>
                </div>
                <!-- Right Content -->
                <div class="flex-1 min-w-0 p-5 overflow-y-auto relative">
                  <button type="button" id="bot-close-settings-modal-btn-d" class="hidden sm:inline-flex absolute right-4 top-4 rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-800"><i data-lucide="x" class="h-4 w-4"></i></button>
                  ${bodyHtml}
                </div>
              </div>
            </div>
          `;
    }

    // 2. Help Modal (FAQ, Community, Changelog, Send Feedback, Shared Links)
    if (state.botHelpOpen) {
      const hTab = state.botHelpTab || 'faq';
      html += `
            <div id="spici-help-modal" class="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
              <div class="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4 fade-in">
                <div class="flex items-center justify-between border-b border-slate-200 pb-3">
                  <h3 class="text-base font-bold text-slate-900">Spici Help &amp; Resources</h3>
                  <button type="button" id="bot-close-help-modal-btn" class="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-900"><i data-lucide="x" class="h-4 w-4"></i></button>
                </div>
                <div class="flex flex-wrap gap-1.5">
                  ${[
          ['faq', 'FAQ'],
          ['community', 'Community'],
          ['changelog', 'Changelog'],
          ['feedback', 'Send Feedback'],
          ['shared', 'Shared Links']
        ].map(([id, label]) => `
                    <button type="button" data-help-tab="${id}" class="rounded-full px-3.5 py-1.5 text-xs font-semibold ${hTab === id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}">${label}</button>
                  `).join('')}
                </div>
                ${hTab === 'faq' ? `
                  <div class="space-y-2.5 text-xs">
                    <div class="rounded-2xl border border-slate-200 p-3"><p class="font-bold text-slate-900">How does Spici AI work?</p><p class="text-slate-600 mt-1">Spici AI uses adaptive intelligence with your Private Knowledge Vault, live community search, Wikipedia verification, and persistent user memory.</p></div>
                    <div class="rounded-2xl border border-slate-200 p-3"><p class="font-bold text-slate-900">Are Private Chats saved?</p><p class="text-slate-600 mt-1">No. Turning on Incognito / Private disables session storage so messages disappear after the session.</p></div>
                    <div class="rounded-2xl border border-slate-200 p-3"><p class="font-bold text-slate-900">Can I talk in Telugu, Hindi, or English?</p><p class="text-slate-600 mt-1">Yes! Spici automatically replies in your language across text and Voice Mode.</p></div>
                  </div>
                ` : hTab === 'community' ? `
                  <div class="space-y-3 text-xs">
                    <p class="text-slate-600">Connect with fellow Spirituality &amp; Science explorers on Spici Feed and R&amp;D Queries.</p>
                    <div class="flex flex-wrap gap-2">
                      <button type="button" data-app-tab="feed" class="rounded-full bg-slate-900 px-4 py-2 font-bold text-white">Open Home Feed</button>
                      <button type="button" data-app-tab="search" class="rounded-full border border-slate-300 px-4 py-2 font-semibold text-slate-700">Explore Topics</button>
                    </div>
                  </div>
                ` : hTab === 'changelog' ? `
                  <div class="space-y-2 text-xs">
                    <div class="rounded-2xl border border-slate-200 p-3"><p class="font-bold text-slate-900">v2.0 — Spici AI Workspace + Voice Mode</p><p class="text-slate-600 mt-1">Added smart complexity routing (Flash for fast queries, Pro for deep reasoning), circular Voice Mode, persistent Memory, Library vault, and full Settings suite.</p></div>
                    <div class="rounded-2xl border border-slate-200 p-3"><p class="font-bold text-slate-900">v1.5 — Real-Time SSE + Cloud PostgreSQL</p><p class="text-slate-600 mt-1">Added instant feed sync, Email OTP auth, and Founder moderation tools.</p></div>
                  </div>
                ` : hTab === 'feedback' ? `
                  <form id="bot-help-feedback-form" class="space-y-3 text-xs">
                    <textarea id="bot-help-feedback-text" rows="3" required placeholder="Share feedback, bug reports, or feature ideas with Vanam Shiva Kumar..." class="w-full rounded-2xl border border-slate-300 p-3 text-xs"></textarea>
                    <button type="submit" class="rounded-full bg-slate-900 px-4 py-2 font-bold text-white hover:bg-sky-600">Send Feedback</button>
                  </form>
                ` : `
                  <div class="space-y-2.5 text-xs">
                    <div class="flex items-center justify-between gap-2">
                      <span class="text-slate-600">Create a shareable link for your active chat</span>
                      <button type="button" id="bot-create-share-link-btn" class="rounded-full bg-slate-900 px-3 py-1 font-bold text-white hover:bg-sky-600">+ Share Current Chat</button>
                    </div>
                    ${links.length ? links.map((l) => `
                      <div class="flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-2.5">
                        <div class="min-w-0"><p class="font-bold text-slate-900 truncate">${esc(l.title)}</p><p class="text-[11px] text-sky-700 truncate">${esc(l.url)}</p></div>
                        <button type="button" data-revoke-link="${esc(l.id)}" class="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700">Revoke</button>
                      </div>
                    `).join('') : '<p class="text-slate-500 py-3 text-center">No shared chat links yet. Click Share Current Chat to create one.</p>'}
                  </div>
                `}
              </div>
            </div>
          `;
    }

    // 3. Upgrade Plan & BharatPe Zero-Fee UPI Checkout Modal
    if (state.botUpgradeOpen) {
      const plans = Array.isArray(state.billingPlans) ? state.billingPlans : [];
      const addOnPacks = Array.isArray(state.billingAddOnPacks) ? state.billingAddOnPacks : [];
      const merchant = state.billingMerchant || (state.billingMe && state.billingMe.merchant) || {};
      const ent = state.entitlements || (state.billingMe && state.billingMe.entitlements) || null;
      const currentPlanId = (ent && ent.plan) || (state.billingMe && state.billingMe.subscription && state.billingMe.subscription.planId) || 'free';
      const isUnlimitedOwner = Boolean(ent && ent.isUnlimited);
      const cycle = state.billingCycle === 'annual' ? 'annual' : 'monthly';
      const co = state.billingCheckoutOrder;

      const planBulletsMap = {
        free: [
          '10 chats / 5 hrs & 25 chats / day (continues on light chat after cap)',
          '2 Dual-Analysis previews / day',
          'Today-Only Live Feed & Q&A',
          '5 @spici comment replies / day',
          '5 mins / day Basic English Voice Mode'
        ],
        plus: [
          '50 chats / 5 hrs & 150 chats / day + light fallback chat',
          '25 Full Dual-Analysis runs / day',
          '15 mins / day Multilingual Voice (EN, TE, HI, TA, KN, ML)',
          '15 AI image credits / month',
          '30-day Feed Archive, Bookmarks & Plus tag'
        ],
        pro: [
          '120 chats / 5 hrs & 400 chats / day (smartest-first routing)',
          '80 Dual-Analysis / day + PDF Report Export',
          '45 mins / day Voice (8 Indian languages) & 60 images / mo',
          'Full Feed Archive, Deep Memory (365d) & Project Threads',
          'Priority Queue, Citation Replies & Pro badge'
        ],
        business: [
          '300 chats / 5 hrs & 1,000 chats / day per seat (min 3 seats)',
          '250 Dual-Analysis / day & 60 mins / day Voice',
          '120 AI images / month & 150 @spici replies / day',
          'Pinned Q&A, Org Wall, Shared Context & Central Seat Billing',
          'Verified Organization badge on Feed & Q&A'
        ]
      };

      html += `
            <div id="spici-upgrade-modal" class="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-4 backdrop-blur-xs">
              <div class="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl space-y-5 fade-in">
                <div class="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
                  <div>
                    <div class="flex items-center gap-2">
                      <h3 class="text-lg font-bold text-slate-900">${co ? 'BharatPe Zero-Fee UPI Checkout' : 'Upgrade your Spici AI plan'}</h3>
                      ${renderPlanBadgeHTML(ent || getCurrentUser(), 'agent')}
                    </div>
                    <p class="text-xs text-slate-500 mt-0.5">${co ? 'Scan QR or open UPI app, then submit your 12-digit UTR for verification.' : 'Prepaid BharatPe UPI · ₹0 gateway fees · No surprise auto-debits'}</p>
                  </div>
                  <div class="flex items-center gap-2">
                    ${!co ? `
                      <div class="inline-flex rounded-full border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-bold">
                        <button type="button" id="bot-billing-cycle-monthly" class="rounded-full px-3 py-1 transition ${cycle === 'monthly' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'}">Monthly</button>
                        <button type="button" id="bot-billing-cycle-annual" class="rounded-full px-3 py-1 transition ${cycle === 'annual' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'}">Annual (Business 20% off)</button>
                      </div>
                    ` : ''}
                    <button type="button" id="bot-close-upgrade-modal-btn" class="rounded-full p-1.5 text-slate-400 hover:bg-slate-100"><i data-lucide="x" class="h-4 w-4"></i></button>
                  </div>
                </div>
                ${co ? `
                  <div class="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div class="rounded-2xl border border-slate-200 bg-slate-50 p-4 flex flex-col items-center text-center space-y-3">
                      <img src="${esc(merchant.qrImageUrl || '/assets/bharatpe-qr.png')}" alt="BharatPe Merchant QR" class="w-52 max-w-full rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xs" />
                      <div class="space-y-1">
                        <p class="text-base font-bold text-slate-900">Pay ₹${esc(co.amount_inr)}</p>
                        <p class="text-[11px] font-semibold text-slate-700">${esc(merchant.merchantName || '')}</p>
                        <p class="font-mono text-[11px] text-sky-700 break-all">${esc(merchant.upiId || '')}</p>
                      </div>
                      <div class="flex flex-wrap items-center justify-center gap-2 w-full">
                        <button type="button" id="bot-copy-upi-btn" data-upi-id="${esc(merchant.upiId || '')}" class="rounded-full border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-800 hover:bg-slate-100">Copy UPI ID</button>
                        ${co.upi_intent_url ? `<a href="${esc(co.upi_intent_url)}" class="rounded-full bg-emerald-600 px-3.5 py-1.5 font-bold text-white hover:bg-emerald-700">Open UPI App</a>` : ''}
                      </div>
                    </div>
                    <form id="bot-utr-submit-form" class="rounded-2xl border border-slate-200 p-4 space-y-3 flex flex-col justify-between">
                      <div class="space-y-2.5">
                        <div class="rounded-xl bg-amber-50 border border-amber-200 p-2.5 text-[11px] text-amber-900">
                          <strong>Order ID:</strong> <span class="font-mono">${esc(co.id)}</span><br/>
                          Paid plans activate only after admin verification of your 12-digit UTR.
                        </div>
                        <div>
                          <label class="block text-[11px] font-bold text-slate-700 mb-1">12-Digit UTR / UPI Reference Number</label>
                          <input id="bot-utr-input" type="text" inputmode="numeric" pattern="\\d{12}" maxlength="12" required value="${esc(co.utr || '')}" placeholder="e.g. 435112345678" class="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm tracking-wider" />
                        </div>
                      </div>
                      <div class="flex items-center justify-between gap-2 pt-2">
                        <button type="button" id="bot-checkout-back-btn" class="rounded-full border border-slate-300 px-3.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50">Back to Plans</button>
                        <button type="submit" class="rounded-full bg-slate-900 px-4 py-2 font-bold text-white hover:bg-sky-600">Submit 12-Digit UTR</button>
                      </div>
                    </form>
                  </div>
                ` : `
                  ${isUnlimitedOwner ? `
                    <div class="rounded-2xl border-2 border-emerald-500 bg-emerald-50/70 p-4 flex flex-wrap items-center justify-between gap-3">
                      <div class="space-y-1">
                        <div class="flex items-center gap-2">
                          <p class="text-base font-extrabold text-slate-900">Business · Unlimited</p>
                          <span class="rounded-full bg-emerald-600 px-2.5 py-0.5 text-[10px] font-bold text-white">Verified Org · Unlimited</span>
                        </div>
                        <p class="text-xs font-medium text-emerald-900">Owner Access · No Expiration · All features &amp; priority lanes unlocked</p>
                      </div>
                      <button type="button" disabled class="rounded-full bg-emerald-700/90 px-4 py-2 text-xs font-bold text-white cursor-not-allowed">Active — Unlimited Access</button>
                    </div>
                  ` : ''}
                  <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    ${plans.length ? plans.map((pl) => {
        const isCurrent = pl.id === currentPlanId;
        const isPlus = pl.id === 'plus';
        const isBusiness = pl.id === 'business';
        const showPrice = isBusiness && cycle === 'annual' && pl.annualPricePerSeatInr
          ? `₹${pl.annualPricePerSeatInr} / user / mo`
          : (pl.launchPriceInr && pl.launchPriceInr < pl.priceInr
            ? `₹${pl.launchPriceInr} / mo`
            : pl.billingLabel);
        const regularStrike = pl.launchPriceInr && pl.launchPriceInr < pl.priceInr
          ? `<span class="ml-1.5 text-xs font-medium text-slate-400 line-through">₹${pl.priceInr}</span>`
          : (isBusiness && cycle === 'annual' && pl.annualPricePerSeatInr ? `<span class="ml-1.5 text-xs font-medium text-slate-400 line-through">₹${pl.priceInr}</span>` : '');
        const ctaLabel = pl.id === 'free'
          ? (isCurrent ? 'Your current plan' : 'Free tier')
          : pl.id === 'plus'
            ? (isCurrent ? 'Current Plan · Renew' : 'Upgrade to Plus')
            : pl.id === 'pro'
              ? (isCurrent ? 'Current Plan · Renew' : 'Upgrade to Pro')
              : (isCurrent ? 'Current Plan · Renew' : 'Get Business (Min 3 Seats)');
        const bullets = planBulletsMap[pl.id] || pl.benefits || [];
        return `
                        <div class="rounded-2xl border ${isPlus ? 'border-slate-900 ring-1 ring-slate-900/10' : isCurrent ? 'border-emerald-500 bg-emerald-50/30' : 'border-slate-200'} bg-white p-4 flex flex-col justify-between space-y-4 shadow-sm">
                          <div class="space-y-2">
                            <div class="flex items-center justify-between gap-2">
                              <p class="text-base font-bold text-slate-900">${esc(pl.name)}</p>
                              ${(pl.highlightTag || pl.badge?.label) && pl.id === 'plus' ? `<span class="rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-bold tracking-wide text-white">${esc(pl.highlightTag || 'POPULAR')}</span>` : ''}
                            </div>
                            <p class="text-lg font-extrabold text-slate-900">${esc(showPrice)}${regularStrike}</p>
                            <p class="text-[11px] text-slate-600">${esc(pl.description)}</p>
                            <ul class="pt-1 space-y-1.5 text-[11px] text-slate-700">
                              ${bullets.map((b) => `<li class="flex items-start gap-1.5"><span class="text-emerald-600 font-bold">✓</span><span>${esc(b)}</span></li>`).join('')}
                            </ul>
                          </div>
                          ${pl.priceInr > 0
            ? `<button type="button" data-select-plan-id="${esc(pl.id)}" class="w-full rounded-full ${isPlus ? 'bg-slate-900 text-white hover:bg-slate-800' : 'border border-slate-300 bg-white text-slate-900 hover:bg-slate-50'} py-2 text-xs font-bold transition">${ctaLabel}</button>`
            : `<button type="button" disabled class="w-full rounded-full border border-slate-200 bg-slate-100 py-2 text-xs font-semibold text-slate-400 cursor-not-allowed">${ctaLabel}</button>`
          }
                        </div>
                      `;
      }).join('') : '<p class="col-span-full py-6 text-center text-slate-500">Loading plans...</p>'}
                  </div>

                  ${addOnPacks.length ? `
                    <div class="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
                      <div class="flex items-center justify-between">
                        <p class="text-xs font-bold text-slate-900">Prepaid UPI Booster Packs (Valid 90 days · Plus / Pro / Business)</p>
                      </div>
                      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        ${addOnPacks.map((pk) => `
                          <div class="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
                            <div>
                              <p class="font-bold text-slate-900">${esc(pk.name)}</p>
                              <p class="text-[11px] text-slate-500">${esc(pk.description || '')}</p>
                            </div>
                            <button type="button" data-select-pack-id="${esc(pk.id)}" class="shrink-0 rounded-full bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-sky-600">₹${esc(pk.priceInr)} · Add</button>
                          </div>
                        `).join('')}
                      </div>
                    </div>
                  ` : ''}

                  <div class="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-2 text-[11px] text-slate-600">
                    <p class="font-bold text-slate-800">Fair-Use &amp; Routing Policy</p>
                    <p>Every tier includes transparent burst &amp; daily allowances. Once reached, everyday chat continues smoothly on our light fallback lane rather than locking you out.</p>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      <div><strong class="text-slate-800">What happens at daily cap?</strong><br/>Everyday chat automatically switches to the light fallback lane until the window resets.</div>
                      <div><strong class="text-slate-800">How does smartest-first routing work?</strong><br/>Pro &amp; Business prioritize top reasoning models first and failover cleanly on 429 rate limits.</div>
                      <div><strong class="text-slate-800">Business privacy &amp; ZDR:</strong><br/>Business traffic routes only through enabled ZDR/paid endpoints or private local models unless your org consents otherwise.</div>
                      <div><strong class="text-slate-800">Cumulative inheritance:</strong><br/>Every paid tier automatically inherits 100% of all lower-tier features and archives.</div>
                    </div>
                  </div>
                `}
              </div>
            </div>
          `;
    }
    return html;
  }

  function syncBotComposerActionButtons() {
    const inp = document.getElementById('bot-prompt-input');
    const sendBtn = document.getElementById('bot-send-btn');
    const micBtn = document.getElementById('bot-voice-btn');
    const hasText = Boolean((inp && inp.value.trim().length > 0) || (!inp && (botPromptDraft || '').trim().length > 0) || pendingBotMedia);

    // Swap top-right Incognito -> New chat when typing or inside an active conversation
    const incognitoBtn = document.getElementById('bot-temp-toggle-btn');
    const topNewChatBtn = document.getElementById('bot-top-new-chat-btn');
    const msgsCount = Array.isArray(state.botMessages) ? state.botMessages.length : 0;
    const showNewChat = msgsCount > 0 || hasText;
    if (incognitoBtn) {
      incognitoBtn.classList.toggle('hidden', showNewChat);
      incognitoBtn.classList.toggle('inline-flex', !showNewChat);
    }
    if (topNewChatBtn) {
      topNewChatBtn.classList.toggle('hidden', !showNewChat);
      topNewChatBtn.classList.toggle('inline-flex', showNewChat);
    }

    if (sendBtn) {
      sendBtn.classList.toggle('hidden', !hasText);
      sendBtn.classList.toggle('inline-flex', hasText);
    }
    if (micBtn) {
      micBtn.classList.add('hidden');
      micBtn.classList.remove('inline-flex');
    }
    const voiceFab = document.getElementById('spici-voice-fab');
    if (voiceFab) {
      voiceFab.classList.toggle('hidden', hasText);
      voiceFab.style.display = hasText ? 'none' : 'inline-flex';
    }
  }

  function renderBotView() {
    const box = document.getElementById('bot-view-content');
    if (!box) return;
    const cfg = state.aiConfig || INITIAL_STATE.aiConfig;
    const vault = state.knowledgeVault || [];
    const memories = state.agentMemory || [];
    const msgs = state.botMessages || [];
    const lang = cfg.voiceLang || 'en-IN';
    const gender = cfg.voiceGender || 'female';
    const me = getCurrentUser();
    const isFresh = msgs.length === 0;
    const histQ = (state.botHistorySearch || '').trim().toLowerCase();
    const allSessions = (state.botSessions || []).filter((s) => !histQ || s.title.toLowerCase().includes(histQ) || (s.messages || []).some((m) => String(m.text).toLowerCase().includes(histQ)));
    const visibleSessions = state.botChatsExpanded ? allSessions : allSessions.slice(0, 6);
    const projects = Array.isArray(state.botProjects) ? state.botProjects : [];
    const activeProj = projects.find((p) => p.id === state.activeBotProjectId) || null;
    const sidebarCollapsed = Boolean(state.botSidebarCollapsed);
    const rightTab = state.botRightTab || 'bots';
    const matchedVoiceObj = typeof pickSweetFemaleVoice === 'function' ? pickSweetFemaleVoice(lang) : null;
    const voiceStage = voiceLiveStatus === 'speaking' ? 'speaking' : (voiceLiveStatus === 'thinking' || isBotThinking ? 'thinking' : 'listening');
    const rosterList = (Array.isArray(state.botRoster) && state.botRoster.length)
      ? state.botRoster
      : [
        { slug: 'coordinator', name: 'Spici Coordinator', roleTitle: 'Team Lead' },
        { slug: 'dharma', name: 'Dharma Scholar', roleTitle: 'Vedas & Ethics' },
        { slug: 'researcher', name: 'Science R&D Bot', roleTitle: 'Science & Research' },
        { slug: 'verifier', name: 'Fact Verifier', roleTitle: 'Citations Critic' },
        { slug: 'writer', name: 'Creator & Publisher', roleTitle: 'Drafts & Posts' }
      ];
    const activeBotSlug = state.activeBotId || 'coordinator';
    const activeBotObj = rosterList.find((b) => b.slug === activeBotSlug) || rosterList[0];
    const wsFiles = Array.isArray(state.botWorkspaceFiles) ? state.botWorkspaceFiles : [];
    const dbSkillsList = (Array.isArray(state.botSkills) && state.botSkills.length) ? state.botSkills : ((state.spiciSettings && state.spiciSettings.skills && state.spiciSettings.skills.list) || []);
    const pendingApprovals = (Array.isArray(state.botApprovals) ? state.botApprovals : []).filter((a) => a.status === 'pending');
    const slashQuery = (botPromptDraft || '').startsWith('/') ? (botPromptDraft || '').split(/\s+/)[0].toLowerCase() : '';
    const slashMatches = slashQuery
      ? dbSkillsList.filter((sk) => sk.enabled && ((sk.triggerCmd || ('/' + sk.slug)).toLowerCase().startsWith(slashQuery) || sk.name.toLowerCase().includes(slashQuery.slice(1))))
      : [];

    const waveIconSvg = `<svg viewBox="0 0 24 24" class="h-4 w-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="5" y1="9" x2="5" y2="15"/><line x1="9.5" y1="5" x2="9.5" y2="19"/><line x1="14.5" y1="7" x2="14.5" y2="17"/><line x1="19" y1="10" x2="19" y2="14"/></svg>`;

    const composerExtrasHTML = `
            ${pendingApprovals.length ? `
              <div class="space-y-1.5 rounded-2xl border border-amber-300 bg-amber-50/90 p-2.5 text-xs">
                ${pendingApprovals.slice(0, 2).map((ap) => `
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="min-w-0">
                      <span class="font-bold text-amber-900">Approval Required:</span>
                      <span class="text-amber-800">${esc(ap.title)}</span>
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                      <button type="button" data-approve-action="${esc(ap.id)}" class="rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-emerald-700">Approve &amp; Run</button>
                      <button type="button" data-reject-action="${esc(ap.id)}" class="rounded-full border border-rose-300 bg-white px-3 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50">Reject</button>
                    </div>
                  </div>
                `).join('')}
              </div>
            ` : ''}
            ${slashMatches.length ? `
              <div class="rounded-2xl border border-sky-200 bg-white p-1.5 shadow-lg space-y-0.5 text-xs fade-in">
                <p class="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Skills (/slash trigger)</p>
                ${slashMatches.slice(0, 5).map((sk) => `
                  <button type="button" data-pick-slash-skill="${esc(sk.triggerCmd || ('/' + sk.slug))}" class="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left hover:bg-sky-50">
                    <span class="font-mono font-bold text-sky-700">${esc(sk.triggerCmd || ('/' + sk.slug))}</span>
                    <span class="truncate text-[11px] text-slate-600 ml-2">${esc(sk.name)}</span>
                  </button>
                `).join('')}
              </div>
            ` : ''}
            ${pendingBotMedia ? `
              <div class="flex items-center justify-between gap-2 rounded-2xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs">
                <div class="flex items-center gap-2 min-w-0">
                  ${pendingBotMedia.type === 'video'
          ? `<video src="${esc(pendingBotMedia.url)}" class="h-9 w-12 rounded-lg object-cover"></video>`
          : `<img src="${esc(pendingBotMedia.url)}" alt="Preview" class="h-9 w-9 rounded-lg object-cover" />`}
                  <span class="truncate font-medium text-slate-700">${esc(pendingBotMedia.name)}</span>
                </div>
                <button type="button" id="bot-clear-media-btn" class="text-[11px] font-bold text-rose-600 hover:underline">Remove</button>
              </div>
            ` : ''}
        `;

    const composerHTML = `
          <div class="w-full space-y-2">
            <div id="bot-composer-extras" class="space-y-2">${composerExtrasHTML}</div>
            <div class="flex justify-start mb-2">
              <button type="button" id="bot-composer-upgrade-btn" class="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 transition hover:bg-amber-100" title="Upgrade Plan">
                <i data-lucide="sparkles" class="h-3 w-3 text-amber-600"></i>
                <span>Upgrade Plan</span>
              </button>
            </div>
            <div id="bot-composer-row" class="flex items-center gap-2 w-full">
              <form id="bot-chat-form" autocomplete="off" class="flex-1 min-w-0 flex items-center gap-2">
                <div class="agent-input-bar flex-1 min-w-0 flex items-center gap-1.5 rounded-full px-3 py-1.5 sm:px-3.5 sm:py-2">
                <input id="bot-media-input" type="file" accept="image/*,video/*" class="hidden" />
                <button type="button" id="bot-upload-media-btn" class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-600 transition hover:bg-slate-100 hover:text-slate-900" title="Attach image or video">
                  <i data-lucide="plus" class="h-4 w-4"></i>
                </button>
                <input id="bot-prompt-input" type="text" autocomplete="off" aria-autocomplete="none" autocorrect="off" value="${esc(botPromptDraft)}" placeholder="Ask Spici AI anything..." class="min-w-0 flex-1 bg-transparent px-1.5 py-1.5 text-base text-slate-900 placeholder-slate-400 focus:outline-none" />
                <button type="button" id="bot-voice-btn" style="display:none" class="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-100 text-slate-700 transition hover:bg-slate-200" title="Voice Dictation" aria-label="Voice Dictation">
                  <i data-lucide="mic" class="h-4 w-4"></i>
                </button>
                <button type="submit" id="bot-send-btn" class="grok-send-btn ${(botPromptDraft && botPromptDraft.trim()) || pendingBotMedia ? 'inline-flex' : 'hidden'} h-8 w-8 shrink-0 items-center justify-center rounded-full transition" title="Send" aria-label="Send">
                  <i data-lucide="arrow-up" class="h-4 w-4"></i>
                </button>
                </div>
              </form>
              <button type="button" id="bot-live-voice-btn" style="display:none" class="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-900 text-white shadow-sm transition hover:bg-sky-600 ${spiciVoiceMode ? 'active ring-2 ring-sky-400' : ''}" title="Gemini Live Audio" aria-label="Gemini Live Audio">
                <i data-lucide="audio-lines" class="h-4 w-4"></i>
              </button>
            </div>
          </div>
        `;

    const voiceOverlayHTML = spiciVoiceMode ? `
          <div id="spici-voice-floating-orb" class="pointer-events-none absolute bottom-24 sm:bottom-20 right-3 sm:right-5 z-30 flex flex-col items-end fade-in">
            <div id="spici-voice-bubble" class="pointer-events-auto relative flex w-56 cursor-pointer flex-col items-center gap-2 rounded-3xl border border-slate-200/90 bg-white/95 p-4 shadow-2xl backdrop-blur-md select-none" title="Tap to interrupt">
              <button type="button" id="bot-voice-mode-end-btn" class="absolute right-2.5 top-2.5 inline-flex h-7 w-7 items-center justify-center rounded-full bg-rose-600 text-white hover:bg-rose-700 transition shadow-sm" title="End Voice Mode" aria-label="End Voice Mode">
                <i data-lucide="x" class="h-3.5 w-3.5"></i>
              </button>
              <div class="voice-orb-ring voice-orb-compact ${voiceStage}">
                <div class="voice-orb-bars" aria-hidden="true">
                  <span></span><span></span><span></span><span></span><span></span>
                </div>
              </div>
              <p id="spici-voice-live-transcript" class="w-full line-clamp-2 text-center text-[11px] leading-snug text-slate-600 ${voiceLiveTranscript ? '' : 'hidden'}">${esc(voiceLiveTranscript || '')}</p>
            </div>
          </div>
        ` : '';

    const chatBodyHTML = isFresh ? `
                <div class="agent-welcome mx-auto flex w-full min-h-0 flex-1 flex-col px-4 py-4 sm:py-8 overflow-y-auto">
                  <div class="my-auto flex w-full flex-col items-center">
                    ${state.botTempMode ? `
                      <div class="mb-4 flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900 px-4 py-3 text-white shadow-sm">
                        <div class="flex items-center gap-2.5">
                          <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15"><i data-lucide="venetian-mask" class="h-4 w-4"></i></span>
                          <div>
                            <p class="text-xs font-bold tracking-tight">Incognito Mode Active · Chats are temporary</p>
                            <p class="text-[11px] text-slate-300">Messages in this session are temporary and won't be saved to your chat history.</p>
                          </div>
                        </div>
                        <button type="button" data-toggle-incognito="true" class="shrink-0 rounded-full border border-white/25 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/20">Exit</button>
                      </div>
                    ` : ''}
                    ${activeProj ? `<span class="mb-3 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-[11px] font-semibold text-sky-700">Project: ${esc(activeProj.name)}</span>` : ''}
                    <div class="agent-art" aria-hidden="true">
                      <svg class="agent-orbits" viewBox="-180 -100 360 200" fill="none">
                        <defs>
                          <linearGradient id="agent-halo"><stop stop-color="#ffbd68"/><stop offset=".5" stop-color="#fff3d6"/><stop offset="1" stop-color="#7feaff"/></linearGradient>
                          <radialGradient id="agent-sun"><stop stop-color="white"/><stop offset=".18" stop-color="#fff2bb"/><stop offset=".36" stop-color="#ffb150" stop-opacity=".8"/><stop offset="1" stop-color="#ff9351" stop-opacity="0"/></radialGradient>
                        </defs>
                        <g stroke="url(#agent-halo)" stroke-width=".8">
                          <circle r="75" stroke-dasharray="1 5" opacity=".8"/>
                          <circle r="66" opacity=".45"/>
                          <g class="agent-lotus">
                            ${Array.from({length: 16}, (_, i) => `<path transform="rotate(${i * 22.5})" d="M0 0 Q-32 -28 0 -65 Q32 -28 0 0Z"/>`).join('')}
                          </g>
                          ${[-26, 0, 26].map((angle, i) => `<g transform="rotate(${angle})"><ellipse rx="148" ry="26" opacity=".6"/><g class="agent-satellites" style="--period:${17 + i * 4}s;--phase:-${i * 6}s"><circle r="2.8" fill="#99f6ff"/><circle r="2.2" fill="#ffcb74"/></g></g>`).join('')}
                        </g>
                        <circle r="31" fill="url(#agent-sun)"/>
                        <circle r="6" fill="#fffbe4"/>
                      </svg>
                      <svg class="agent-current" viewBox="0 0 1000 200" preserveAspectRatio="none" fill="none">
                        <defs>
                          <linearGradient id="spici-spectrum">
                            <stop stop-color="#e7ad52"/><stop offset=".27" stop-color="#ec895c"/>
                            <stop offset=".48" stop-color="#a38adb"/><stop offset=".68" stop-color="#587bc8"/>
                            <stop offset="1" stop-color="#27bbaa"/>
                          </linearGradient>
                        </defs>
                        <g stroke="url(#spici-spectrum)" stroke-width=".85">
                          ${Array.from({ length: 42 }, (_, i) => `<path d="M-40 ${106+i} C160 ${-58+i*4} 275 ${244-i*3} 485 ${99-i} S760 ${200-i*5} 1040 ${54+i*2}"/>`).join('')}
                        </g>
                      </svg>
                    </div>
                    <h2>${state.botTempMode ? 'Incognito Chat' : 'Namaste'}</h2>
                    <p class="${state.botTempMode ? 'text-center' : 'text-center agent-tagline'}">${state.botTempMode ? 'Chats are temporary and stay private to this session.' : 'You name it, we have it'}</p>
                    <div id="bot-composer-wrap" class="mx-auto mt-5 w-full max-w-[680px] px-4 shrink-0 text-left">
                      ${composerHTML}
                    </div>
                    <div class="agent-starters">
                      ${(() => {
                        const pools = [
                          {
                            icon: 'wind', title: 'Mind & body',
                            items: [
                              ['How breath affects the body', 'How does breathing affect my nervous system?'],
                              ['Why deep sleep heals focus', 'How does deep sleep restore focus and memory?'],
                              ['How posture shifts your mood', 'Can body posture actually change how stressed I feel?'],
                              ['Why walking sparks ideas', 'Why does a short walk improve creative thinking?'],
                              ['How cold water wakes the brain', 'What happens to the brain during a cold shower?']
                            ]
                          },
                          {
                            icon: 'orbit', title: 'Explore science',
                            items: [
                              ['Why stars twinkle', 'Why do stars twinkle but planets usually don’t?'],
                              ['How memory lives in neurons', 'How does the brain store a single memory?'],
                              ['Why time slows near gravity', 'Explain gravitational time dilation simply.'],
                              ['How light carries color', 'Why does the sky turn orange at sunset?'],
                              ['Why quantum particles entangle', 'Explain quantum entanglement in plain language.']
                            ]
                          },
                          {
                            icon: 'leaf', title: 'Find calm',
                            items: [
                              ['A minute of meditation', 'Guide me through a one-minute meditation.'],
                              ['Box breathing reset', 'Walk me through 4-4-4-4 box breathing right now.'],
                              ['Quiet an overthinking mind', 'Give me one calm grounding exercise for overthinking.'],
                              ['Evening wind-down ritual', 'Suggest a simple 3-minute calm routine before sleep.'],
                              ['Gratitude pause', 'Guide a quick 60-second gratitude reflection.']
                            ]
                          }
                        ];
                        if (!window.__spiciStarterSeed) {
                          const k = 'spici_starter_idx';
                          let prev = -1;
                          try { prev = Number(localStorage.getItem(k) || '-1'); } catch {}
                          let next = Math.floor(Math.random() * 5);
                          if (next === prev) next = (next + 1) % 5;
                          try { localStorage.setItem(k, String(next)); } catch {}
                          window.__spiciStarterSeed = next + 1;
                        }
                        const offset = (window.__spiciStarterSeed - 1);
                        return pools.map((p, idx) => {
                          const [label, prompt] = p.items[(offset + idx) % p.items.length];
                          return `<button type="button" data-agent-starter="${esc(prompt)}"><i data-lucide="${p.icon}"></i><span>${p.title}</span><small>${esc(label)}</small><i data-lucide="arrow-up-right"></i></button>`;
                        }).join('');
                      })()}
                    </div>
                  </div>
                </div>
        ` : `
                <div id="bot-messages-list" class="max-w-3xl mx-auto w-full flex-1 space-y-4 overflow-y-auto px-4 pt-4 pb-28 min-h-0">
                  ${state.botTempMode ? `
                    <div class="flex items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900 px-3.5 py-2.5 text-xs text-white">
                      <span class="flex items-center gap-2 font-semibold"><i data-lucide="venetian-mask" class="h-4 w-4 text-sky-300"></i> Chats are temporary · This incognito conversation won't be saved.</span>
                      <button type="button" data-toggle-incognito="true" class="shrink-0 rounded-full border border-white/20 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/20">Exit Incognito</button>
                    </div>
                  ` : ''}
                  ${msgs.map((m, idx) => {
      if (m.role === 'user') {
        return `
                        <div class="group flex flex-col items-end gap-1">
                          <div class="max-w-[82%] rounded-2xl bg-slate-100 border border-slate-200 px-4 py-2.5 text-sm text-slate-900 space-y-2">
                            ${m.media ? (m.media.type === 'video'
            ? `<video src="${esc(m.media.url)}" controls class="max-h-44 rounded-xl"></video>`
            : `<img src="${esc(m.media.url)}" alt="Uploaded" class="max-h-44 rounded-xl object-cover" />`) : ''}
                            <p class="whitespace-pre-line">${esc(m.text)}</p>
                          </div>
                          <div class="flex items-center gap-1 pr-1 text-slate-400">
                            <button type="button" data-copy-user-msg="${idx}" title="Copy" class="p-1 rounded-md hover:bg-slate-100 hover:text-slate-700 transition"><i data-lucide="copy" class="h-3.5 w-3.5"></i></button>
                            <button type="button" data-share-user-msg="${idx}" title="Share" class="p-1 rounded-md hover:bg-slate-100 hover:text-slate-700 transition"><i data-lucide="upload" class="h-3.5 w-3.5"></i></button>
                            <button type="button" data-edit-user-msg="${idx}" title="Edit" class="p-1 rounded-md hover:bg-slate-100 hover:text-slate-700 transition"><i data-lucide="pencil" class="h-3.5 w-3.5"></i></button>
                          </div>
                        </div>
                      `;
      }
      const menuOpen = activeBotMsgMenuIdx === idx;
      const isSpeakingThis = isBotSpeaking && speakingMsgIdx === idx;
      const isMsgStreaming = isBotStreaming && idx === msgs.length - 1;
      const displayAiName = (!cfg.botName || /spici\s*bot/i.test(cfg.botName)) ? 'Spici AI' : cfg.botName;
      return `
                      <div class="flex items-start gap-3">
                        <span class="mt-0.5 h-7 w-7 shrink-0 rounded-xl overflow-hidden border border-slate-200">${SPICI_BOT_LOGO_SVG}</span>
                        <div class="min-w-0 flex-1 space-y-1.5 text-sm text-slate-800">
                          <div class="flex items-center justify-between gap-2">
                            <div class="flex items-center gap-2 min-w-0">
                              <span class="text-xs font-bold text-slate-900">${esc(m.botUsed && m.botUsed.slug !== 'coordinator' ? m.botUsed.name : displayAiName)}</span>
                              ${m.skillUsed ? `<span class="rounded-full bg-sky-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-700">/${esc(m.skillUsed)}</span>` : ''}
                            </div>
                            <button type="button" data-speak-msg="${idx}" class="${isSpeakingThis ? 'inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-600 hover:bg-rose-100' : 'text-slate-400 hover:text-slate-900 shrink-0 p-1 rounded-md hover:bg-slate-100'}" title="${isSpeakingThis ? 'Mute / Stop Speaking' : 'Listen / Read Aloud'}"><i data-lucide="${isSpeakingThis ? 'volume-x' : 'volume-2'}" class="h-3.5 w-3.5"></i>${isSpeakingThis ? '<span>Mute</span>' : ''}</button>
                          </div>
                          ${isMsgStreaming && !m.text
          ? `<div class="py-1"><span class="spici-stream-cursor" aria-hidden="true"></span></div>`
          : `<div class="leading-relaxed space-y-1.5 text-[13.5px] ${state.spiciSettings?.appearance?.wrapCodeBlocks ? 'break-words' : 'overflow-x-auto'}">${formatAgentReplyHTML(m.text, isSpeakingThis ? activeSpeechChunkText : '', { isStreaming: isMsgStreaming, question: msgs[idx - 1]?.role === 'user' ? msgs[idx - 1].text : '' })}</div>`}
                          ${m.images && m.images.length ? `
                            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                              ${m.images.map((imgItem, iIdx) => `
                                <div class="overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-xs">
                                  <a href="${esc(imgItem.url)}" target="_blank" rel="noopener noreferrer" class="block bg-white">
                                    <img src="${esc(imgItem.url)}" alt="${esc(imgItem.title || 'Generated image')}" class="max-h-72 w-full object-contain bg-slate-100" loading="lazy" />
                                  </a>
                                  <div class="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                                    <span class="font-semibold text-slate-800 truncate">${esc(imgItem.title || 'Generated Image')}</span>
                                    <button type="button" data-download-msg-img="${idx}" data-img-idx="${iIdx}" class="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-600"><i data-lucide="download" class="h-3 w-3"></i><span>Download</span></button>
                                  </div>
                                </div>
                              `).join('')}
                            </div>
                          ` : ''}
                          ${m.documents && m.documents.length ? `
                            <div class="space-y-2 pt-2">
                              ${m.documents.map((docItem, dIdx) => {
            const docKey = `${idx}:${dIdx}`;
            const isDocExpanded = activeDocPreviewKey === docKey;
            const fmtLabel = String(docItem.format || 'md').toUpperCase();
            const kbLabel = Math.max(1, Math.round(((docItem.sizeBytes || String(docItem.content || '').length) / 1024) * 10) / 10);
            return `
                                  <div class="rounded-2xl border border-slate-200 bg-slate-50/90 p-3 text-xs space-y-2">
                                    <div class="flex flex-wrap items-center justify-between gap-2">
                                      <div class="flex items-center gap-2 min-w-0">
                                        <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-700"><i data-lucide="file-text" class="h-4 w-4"></i></span>
                                        <div class="min-w-0">
                                          <p class="font-bold text-slate-900 truncate">${esc(docItem.title || 'Generated Document')} <span class="ml-1 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700">${esc(fmtLabel)}</span></p>
                                          <p class="text-[11px] text-slate-500 truncate">${esc(docItem.downloadName || docItem.filePath || 'document')} · ${kbLabel} KB</p>
                                        </div>
                                      </div>
                                      <div class="flex flex-wrap items-center gap-1.5 shrink-0">
                                        <button type="button" data-toggle-doc-preview="${esc(docKey)}" class="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"><i data-lucide="${isDocExpanded ? 'eye-off' : 'eye'}" class="h-3 w-3"></i><span>${isDocExpanded ? 'Hide' : 'Preview'}</span></button>
                                        <button type="button" data-download-msg-doc="${idx}" data-doc-idx="${dIdx}" data-doc-format="${esc(docItem.format || 'md')}" class="inline-flex items-center gap-1 rounded-full bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-600"><i data-lucide="download" class="h-3 w-3"></i><span>Download</span></button>
                                        ${fmtLabel !== 'DOC' ? `<button type="button" data-download-msg-doc="${idx}" data-doc-idx="${dIdx}" data-doc-format="doc" class="rounded-full border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100">Word</button>` : ''}
                                        ${fmtLabel !== 'PDF' ? `<button type="button" data-download-msg-doc="${idx}" data-doc-idx="${dIdx}" data-doc-format="pdf" class="rounded-full border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100">PDF</button>` : ''}
                                      </div>
                                    </div>
                                    ${isDocExpanded ? `
                                      <div class="max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3.5 text-[12.5px] leading-relaxed text-slate-800 space-y-1.5">${formatAgentReplyHTML(docItem.content || '')}</div>
                                    ` : ''}
                                  </div>
                                `;
          }).join('')}
                            </div>
                          ` : ''}
                          ${m.actionsTaken && m.actionsTaken.length ? `<div class="flex flex-wrap gap-1 pt-1">${m.actionsTaken.map((a) => `<span class="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10px] font-semibold text-amber-800">⚡ ${esc(a.label || a.type)}</span>`).join('')}</div>` : ''}
                          ${((m.citations && m.citations.length) || (m.sources && m.sources.length) || m.comparisonLabel) ? (() => {
          const citList = (m.citations && m.citations.length)
            ? m.citations
            : (m.sources || []).map((s) => ({ title: String(s || ''), sourceType: 'Source', url: '', snippet: '' }));
          return `
                              <details class="mt-2 rounded-xl border border-slate-200 bg-slate-50/90 px-3 py-2 text-xs text-slate-700">
                                <summary class="cursor-pointer select-none font-semibold text-slate-800 flex flex-wrap items-center justify-between gap-2">
                                  <span>Sources &amp; Citations (${citList.length})</span>
                                  ${m.comparisonLabel ? `<span class="rounded-full border border-cyan-200 bg-cyan-50 px-2 py-0.5 text-[10px] font-bold text-cyan-800">${esc(m.comparisonLabel)}</span>` : ''}
                                </summary>
                                <div class="mt-2 space-y-1.5 border-t border-slate-200/80 pt-2">
                                  ${citList.map((c, cIdx) => {
            const safeUrl = /^https?:\/\//i.test(String(c.url || '')) ? String(c.url) : '';
            return `
                                      <div class="rounded-lg bg-white px-2.5 py-1.5 border border-slate-200/70">
                                        <div class="flex flex-wrap items-center gap-1.5">
                                          <span class="font-bold text-slate-500">[${cIdx + 1}]</span>
                                          ${c.sourceType ? `<span class="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">${esc(c.sourceType)}</span>` : ''}
                                          ${safeUrl
                ? `<a href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer" class="font-semibold text-sky-700 hover:underline break-all">${esc(c.title || safeUrl)}</a>`
                : `<span class="font-semibold text-slate-800">${esc(c.title || 'Reference')}</span>`
              }
                                        </div>
                                        ${c.snippet ? `<p class="mt-1 text-[11px] leading-snug text-slate-600">${esc(String(c.snippet).slice(0, 220))}</p>` : ''}
                                      </div>
                                    `;
          }).join('')}
                                </div>
                              </details>
                            `;
        })() : ''}
                          ${!isMsgStreaming && m.text ? `
                            <div class="relative flex items-center gap-1 pt-1.5 text-slate-500">
                              <button type="button" data-copy-msg="${idx}" class="inline-flex h-7 w-7 items-center justify-center rounded-lg hover:bg-slate-100 hover:text-slate-900 transition" title="Copy response"><i data-lucide="copy" class="h-3.5 w-3.5"></i></button>
                              <button type="button" data-share-msg="${idx}" class="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-amber-700 hover:bg-amber-50 transition" title="Share"><i data-lucide="share-2" class="h-3.5 w-3.5"></i><span>Share</span></button>
                              <button type="button" data-publish-bot-msg="${idx}" class="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-sky-700 hover:bg-sky-50 transition" title="Publish to Today's Feed"><i data-lucide="send" class="h-3.5 w-3.5"></i><span>Publish to Today's Feed</span></button>
                              <button type="button" data-rate-msg="${idx}" data-rate="good" class="inline-flex h-7 w-7 items-center justify-center rounded-lg transition ${m.rating === 'good' ? 'bg-emerald-50 text-emerald-600' : 'hover:bg-slate-100 hover:text-slate-900'}" title="Good response"><i data-lucide="thumbs-up" class="h-3.5 w-3.5"></i></button>
                              <button type="button" data-rate-msg="${idx}" data-rate="bad" class="inline-flex h-7 w-7 items-center justify-center rounded-lg transition ${m.rating === 'bad' ? 'bg-rose-50 text-rose-600' : 'hover:bg-slate-100 hover:text-slate-900'}" title="Bad response"><i data-lucide="thumbs-down" class="h-3.5 w-3.5"></i></button>
                              <button type="button" data-more-msg="${idx}" class="inline-flex h-7 w-7 items-center justify-center rounded-lg hover:bg-slate-100 hover:text-slate-900 transition" title="More actions"><i data-lucide="more-horizontal" class="h-3.5 w-3.5"></i></button>
                              ${menuOpen ? `
                                <div class="bot-msg-more-menu absolute left-0 top-8 z-30 w-52 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl text-xs space-y-0.5 fade-in">
                                  <div class="px-2.5 py-1.5 text-[11px] font-semibold text-slate-400 border-b border-slate-100">Today • ${esc(m.time && m.time !== 'Now' ? m.time : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}</div>
                                  <button type="button" data-branch-msg="${idx}" class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left font-medium text-slate-700 hover:bg-slate-100"><i data-lucide="git-branch" class="h-3.5 w-3.5 text-slate-500"></i><span>Branch in New Chat</span></button>
                                  <button type="button" data-share-msg="${idx}" class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left font-medium text-slate-700 hover:bg-slate-100"><i data-lucide="share-2" class="h-3.5 w-3.5 text-slate-500"></i><span>Share</span></button>
                                  <button type="button" data-speak-msg="${idx}" class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left font-medium ${isSpeakingThis ? 'text-rose-600 bg-rose-50 hover:bg-rose-100' : 'text-slate-700 hover:bg-slate-100'}"><i data-lucide="${isSpeakingThis ? 'volume-x' : 'volume-2'}" class="h-3.5 w-3.5 ${isSpeakingThis ? 'text-rose-600' : 'text-slate-500'}"></i><span>${isSpeakingThis ? 'Mute' : 'Read Aloud'}</span></button>
                                  <button type="button" data-export-pdf-msg="${idx}" class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left font-medium text-slate-700 hover:bg-slate-100"><i data-lucide="file-text" class="h-3.5 w-3.5 text-slate-500"></i><span>Export to PDF</span></button>
                                  <div class="my-0.5 border-t border-slate-100"></div>
                                  <button type="button" data-report-msg="${idx}" class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left font-medium text-rose-600 hover:bg-rose-50"><i data-lucide="flag" class="h-3.5 w-3.5"></i><span>Report Message</span></button>
                                </div>
                              ` : ''}
                            </div>
                            ${idx === msgs.length - 1 ? (() => {
            const planner = extractSpiciPlannerWidget(m.text);
            if (planner && planner.questions.length) {
              return `
                                  <div class="spici-planner-card mt-3 rounded-2xl border border-slate-200 bg-slate-50/90 p-3.5 dark:border-white/10 dark:bg-white/[0.03] space-y-3">
                                    <p class="text-xs font-bold text-slate-900 dark:text-white">${esc(planner.title)}</p>
                                    <div class="space-y-2.5">
                                      ${planner.questions.map((item, qIdx) => `
                                        <div class="spici-planner-q space-y-1.5" data-planner-q="${esc(item.q)}">
                                          <p class="text-[11.5px] font-semibold text-slate-700 dark:text-slate-200">${esc(item.q)}</p>
                                          <div class="flex flex-wrap gap-1.5">
                                            ${item.options.map((opt) => `
                                              <button type="button" data-planner-opt="${esc(opt)}" data-planner-q-idx="${qIdx}" class="spici-planner-pill rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-medium text-slate-700 transition hover:border-sky-400 dark:border-white/15 dark:bg-slate-900/70 dark:text-slate-200">${esc(opt)}</button>
                                            `).join('')}
                                          </div>
                                        </div>
                                      `).join('')}
                                    </div>
                                    <button type="button" data-planner-submit="true" class="w-full rounded-full bg-slate-900 py-2 text-xs font-bold text-white transition hover:bg-sky-600 dark:bg-sky-500 dark:hover:bg-sky-400">${esc(planner.cta)}</button>
                                  </div>
                                `;
            }
            const mcqFollowups = extractSpiciMcqFollowups(m.text);
            if (mcqFollowups.length) {
              return `
                                  <div class="mt-3 space-y-2">
                                    ${mcqFollowups.map((item) => `
                                      <div class="rounded-2xl border border-slate-200 bg-slate-50/90 p-3 dark:border-white/10 dark:bg-white/[0.03] space-y-2">
                                        <p class="text-xs font-bold text-slate-800 dark:text-slate-100">${esc(item.q)}</p>
                                        <div class="flex flex-wrap gap-1.5">
                                          ${item.options.map((opt) => `
                                            <button type="button" data-followup-chip="${esc(`${item.q} — ${opt}`)}" class="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-700 transition hover:border-sky-400 hover:bg-sky-50 hover:text-sky-900 dark:border-white/15 dark:bg-slate-900/70 dark:text-slate-200 dark:hover:border-sky-400/50">
                                              <span>${esc(opt)}</span>
                                              <i data-lucide="arrow-up-right" class="h-3 w-3 shrink-0 opacity-60"></i>
                                            </button>
                                          `).join('')}
                                        </div>
                                      </div>
                                    `).join('')}
                                  </div>
                                `;
            }
            const followups = extractSpiciFollowups(m.text);
            return followups.length ? `
                                <div class="spici-followup-chips">
                                  ${followups.map((q) => `
                                    <button type="button" data-followup-chip="${esc(q)}" class="spici-followup-chip">
                                      <span>${esc(q)}</span>
                                      <i data-lucide="arrow-up-right" class="h-3 w-3 shrink-0 opacity-70"></i>
                                    </button>
                                  `).join('')}
                                </div>
                              ` : '';
          })() : ''}
                          ` : ''}
                        </div>
                      </div>
                    `;
    }).join('')}
                </div>
        `;

    const sidebarHTML = `
            <!-- Mobile Sidebar Backdrop -->
            ${state.botHistoryOpen ? `<div id="bot-sidebar-backdrop" class="fixed inset-0 z-30 bg-slate-900/35 backdrop-blur-[1px] md:hidden"></div>` : ''}

            <!-- Left Grok Sidebar -->
            <aside id="grok-bot-sidebar" class="${state.botHistoryOpen ? 'fixed inset-y-0 left-0 z-40 flex w-64 shadow-2xl' : 'hidden'} ${sidebarCollapsed ? 'md:hidden' : 'md:flex md:w-[248px]'} shrink-0 flex-col justify-between grok-sidebar p-3 text-slate-800 select-none">
              <div class="flex flex-col min-h-0 flex-1 space-y-3">
                <!-- Sidebar Top Controls -->
                <div class="flex items-center justify-between px-1">
                  <button type="button" id="bot-sidebar-toggle-btn" class="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200/70 hover:text-slate-900" title="Toggle sidebar">
                    <i data-lucide="panel-left" class="h-4 w-4"></i>
                  </button>
                  <button type="button" id="bot-sidebar-search-toggle-btn" class="inline-flex h-8 w-8 items-center justify-center rounded-lg ${state.botHistorySearchOpen ? 'bg-slate-200 text-slate-900' : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'}" title="Search chats">
                    <i data-lucide="search" class="h-4 w-4"></i>
                  </button>
                </div>

                ${state.botHistorySearchOpen ? `
                  <div class="px-0.5 fade-in">
                    <input id="bot-history-search" type="text" autocomplete="off" value="${esc(state.botHistorySearch || '')}" placeholder="Search chats..." class="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:border-sky-500 focus:outline-none" />
                  </div>
                ` : ''}

                <!-- + New chat Pill -->
                <button type="button" id="bot-new-chat-btn" class="flex w-full items-center gap-2.5 rounded-full border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900 shadow-xs transition hover:border-slate-300 hover:bg-slate-50">
                  <span class="flex h-5 w-5 items-center justify-center rounded-full bg-sky-500 text-white"><i data-lucide="plus" class="h-3.5 w-3.5"></i></span>
                  <span>New chat</span>
                </button>
                <!-- Incognito Mode Pill -->
                <button type="button" data-toggle-incognito="true" class="mt-2 flex w-full items-center justify-between gap-2 rounded-full border px-3 py-2 text-xs font-semibold transition ${state.botTempMode ? 'border-slate-900 bg-slate-900 text-white shadow-xs' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'}">
                  <span class="flex items-center gap-2">
                    <i data-lucide="venetian-mask" class="h-3.5 w-3.5"></i>
                    <span>${state.botTempMode ? 'Incognito ON' : 'Incognito'}</span>
                  </span>
                  <span class="rounded-full px-1.5 py-0.5 text-[10px] font-bold ${state.botTempMode ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'}">${state.botTempMode ? 'Temp' : 'New'}</span>
                </button>

                <!-- Library, Workspace, Team Roster & Routines inside Sidebar -->
                <div class="space-y-0.5">
                  <button type="button" id="bot-open-library-btn" class="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium transition ${state.botPanelOpen && rightTab === 'library' ? 'bg-slate-200/80 font-semibold text-slate-950' : 'text-slate-700 hover:bg-slate-200/60'}">
                    <span class="flex items-center gap-2.5"><i data-lucide="library" class="h-4 w-4 text-slate-500"></i><span>Library</span></span>
                    <span class="text-[10px] font-semibold text-slate-400">${vault.length}</span>
                  </button>
                  <button type="button" id="bot-open-workspace-btn" class="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium transition ${state.botPanelOpen && rightTab === 'workspace' ? 'bg-slate-200/80 font-semibold text-slate-950' : 'text-slate-700 hover:bg-slate-200/60'}">
                    <span class="flex items-center gap-2.5"><i data-lucide="folder-open" class="h-4 w-4 text-slate-500"></i><span>Workspace</span></span>
                    <span class="text-[10px] font-semibold text-slate-400">${wsFiles.length}</span>
                  </button>
                  <button type="button" id="bot-open-roster-btn" class="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium transition ${state.botPanelOpen && rightTab === 'roster' ? 'bg-slate-200/80 font-semibold text-slate-950' : 'text-slate-700 hover:bg-slate-200/60'}">
                    <span class="flex items-center gap-2.5"><i data-lucide="users" class="h-4 w-4 text-slate-500"></i><span>Team Roster</span></span>
                    <span class="text-[10px] font-semibold text-slate-400">${rosterList.length}</span>
                  </button>
                  <button type="button" id="bot-open-routines-shortcut-btn" class="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200/60">
                    <span class="flex items-center gap-2.5"><i data-lucide="zap" class="h-4 w-4 text-slate-500"></i><span>Routines &amp; MCP</span></span>
                    <span class="text-[10px] font-semibold text-slate-400">${(state.botRoutines || []).filter((r) => r.enabled).length}</span>
                  </button>
                </div>

                <!-- Projects -->
                <div class="space-y-1 pt-1">
                  <p class="px-2.5 text-[11px] font-medium text-slate-400">Projects</p>
                  <button type="button" id="bot-new-project-btn" class="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200/60">
                    <i data-lucide="plus" class="h-3.5 w-3.5 text-slate-500"></i><span>New Project</span>
                  </button>
                  ${state.botNewProjectOpen ? `
                    <form id="bot-new-project-form" class="flex gap-1 px-1 fade-in">
                      <input id="bot-new-project-input" type="text" required placeholder="Project name..." class="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs" />
                      <button type="submit" class="rounded-lg bg-slate-900 px-2 py-1 text-[11px] font-semibold text-white">Add</button>
                    </form>
                  ` : ''}
                  ${projects.map((proj) => `
                    <div class="group flex items-center justify-between rounded-xl px-2.5 py-1.5 text-xs transition ${state.activeBotProjectId === proj.id ? 'bg-sky-50 font-semibold text-sky-900' : 'text-slate-700 hover:bg-slate-200/60'}">
                      <button type="button" data-select-project="${esc(proj.id)}" class="min-w-0 flex-1 truncate text-left">${esc(proj.name)}</button>
                      ${state.activeBotProjectId === proj.id ? `<span class="h-1.5 w-1.5 rounded-full bg-sky-500 shrink-0 ml-1"></span>` : ''}
                    </div>
                  `).join('')}
                </div>

                <!-- Chats History -->
                <div class="flex min-h-0 flex-1 flex-col space-y-1 pt-1">
                  <p class="px-2.5 text-[11px] font-medium text-slate-400">Chats</p>
                  <div class="flex-1 space-y-0.5 overflow-y-auto pr-0.5">
                    ${visibleSessions.length ? visibleSessions.map((s) => `
                      <div class="group flex items-center justify-between gap-1 rounded-xl px-2.5 py-1.5 text-xs transition ${state.activeBotSessionId === s.id && !state.botTempMode ? 'bg-slate-200/85 font-semibold text-slate-950' : 'text-slate-700 hover:bg-slate-200/60'}">
                        <button type="button" data-load-session="${esc(s.id)}" class="min-w-0 flex-1 truncate text-left">${esc(s.title)}</button>
                        <button type="button" data-delete-session="${esc(s.id)}" class="opacity-60 sm:opacity-0 group-hover:opacity-100 shrink-0 text-slate-400 hover:text-rose-600 transition" title="Delete chat"><i data-lucide="trash-2" class="h-3 w-3"></i></button>
                      </div>
                    `).join('') : '<p class="px-2.5 py-2 text-[11px] text-slate-400">No saved chats yet</p>'}
                    ${allSessions.length > 6 ? `
                      <button type="button" id="bot-show-more-chats-btn" class="w-full px-2.5 py-1 text-left text-[11px] font-medium text-slate-500 hover:text-slate-900">
                        ${state.botChatsExpanded ? 'Show less' : 'Show more'}
                      </button>
                    ` : ''}
                  </div>
                </div>
              </div>

              <!-- Sidebar Bottom Profile & App Switcher -->
              <div class="relative pt-2 space-y-2 border-t border-slate-200/80">
                ${state.botProfileMenuOpen ? `
                  <div id="grok-profile-menu" class="absolute bottom-14 left-0 right-0 z-30 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl space-y-0.5 text-xs fade-in">
                    <button type="button" id="bot-pm-settings-btn" class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 font-medium text-slate-700 hover:bg-slate-100"><i data-lucide="settings" class="h-3.5 w-3.5 text-slate-500"></i><span>Settings</span></button>
                    <button type="button" id="bot-pm-help-btn" class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 font-medium text-slate-700 hover:bg-slate-100"><i data-lucide="help-circle" class="h-3.5 w-3.5 text-slate-500"></i><span>Help</span></button>
                    <button type="button" id="bot-pm-upgrade-btn" class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 font-medium text-slate-700 hover:bg-slate-100"><i data-lucide="sparkles" class="h-3.5 w-3.5 text-amber-600"></i><span>Upgrade Plan</span></button>
                    <button type="button" id="bot-pm-updates-btn" class="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 font-medium text-slate-700 hover:bg-slate-100"><span class="flex items-center gap-2.5"><i data-lucide="refresh-cw" class="h-3.5 w-3.5 text-sky-600"></i><span id="bot-pm-updates-label">${window._spiciUpdateReady ? `Restart to update (${esc(window._spiciUpdateReady)})` : 'Check for updates'}</span></span>${window._spiciUpdateStatus ? `<span class="text-[10px] font-semibold text-emerald-600">${esc(window._spiciUpdateStatus)}</span>` : ''}</button>
                    <div class="my-1 border-t border-slate-100"></div>
                    <button type="button" id="bot-pm-signout-btn" class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 font-medium text-rose-600 hover:bg-rose-50"><i data-lucide="log-out" class="h-3.5 w-3.5"></i><span>Sign Out</span></button>
                  </div>
                ` : ''}
                ${state.botAppMenuOpen ? `
                  <div id="grok-app-menu" class="absolute bottom-14 left-0 right-0 z-30 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl space-y-0.5 text-xs fade-in">
                    <button type="button" data-app-tab="feed" class="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 font-medium text-slate-700 hover:bg-slate-100"><i data-lucide="home" class="h-3.5 w-3.5 text-amber-600"></i><span>Home Feed</span></button>
                    <button type="button" data-app-tab="search" class="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 font-medium text-slate-700 hover:bg-slate-100"><i data-lucide="search" class="h-3.5 w-3.5 text-sky-600"></i><span>Search &amp; Explore</span></button>
                    <button type="button" data-app-tab="dashboard" class="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 font-medium text-slate-700 hover:bg-slate-100"><i data-lucide="user" class="h-3.5 w-3.5 text-emerald-600"></i><span>Profile</span></button>
                  </div>
                ` : ''}
                <div class="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-600">
                  <span class="flex items-center gap-1.5 truncate font-medium"><i data-lucide="sparkles" class="h-3.5 w-3.5 text-sky-600 shrink-0"></i><span class="truncate">${activeProj ? esc(activeProj.name) : 'Spici AI'}</span></span>
                  <div class="flex items-center gap-1.5 shrink-0">
                    ${activeProj ? `<button type="button" data-select-project="" class="inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold text-slate-400 hover:bg-slate-100 hover:text-slate-800" title="Clear project">×</button>` : ''}
                    <button type="button" id="bot-sidebar-settings-gear-btn" class="inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-900 hover:text-white transition" title="Settings"><i data-lucide="settings" class="h-3.5 w-3.5"></i></button>
                  </div>
                </div>
                <div class="flex items-center justify-between gap-2 px-1">
                  <button type="button" id="bot-profile-menu-btn" class="flex min-w-0 flex-1 items-center gap-2 rounded-lg p-1 text-left hover:bg-slate-200/60" title="Account, Settings, Help &amp; Sign Out">
                    ${me ? renderAvatarHTML(me, 'h-7 w-7 text-[10px]') : `<span class="flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 text-[10px] font-bold text-white">S</span>`}
                    <span class="truncate text-xs font-semibold text-slate-800">${me ? esc(me.name) : 'Guest'}</span>
                  </button>
                </div>
              </div>
            </aside>
        `;

    const headerHTML = `
              <!-- Top Header Bar (Pinned at top — stays fixed when mobile keyboard opens) -->
              <div class="relative shrink-0 z-20 flex items-center justify-between gap-2 border-b border-slate-100 bg-white px-3 py-2.5 sm:px-4 sm:py-3">
                <div class="flex items-center gap-2 min-w-0 z-10">
                  <button type="button" id="bot-mobile-sidebar-btn" class="${sidebarCollapsed ? 'inline-flex' : 'inline-flex md:hidden'} h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100" title="Open sidebar">
                    <i data-lucide="panel-left" class="h-4 w-4"></i>
                  </button>
                </div>
                <div class="pointer-events-none absolute left-1/2 -translate-x-1/2 flex items-center gap-2 select-none">
                  <button type="button" popovertarget="fly-high-switch" class="pointer-events-auto flex items-center gap-2 rounded-lg" aria-label="Spici AI options">
                    <span class="h-7 w-7 shrink-0 overflow-hidden rounded-lg border border-slate-200 shadow-xs">${SPICI_BOT_LOGO_SVG}</span>
                    <span class="text-sm sm:text-base font-extrabold tracking-tight text-slate-900">Spici <span class="text-sky-600">AI</span> ▾</span>
                  </button>
                  <div popover id="fly-high-switch" class="pointer-events-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xl" style="margin:0;padding:4px">
                    <a href="/fly-high/index.html" aria-label="Shift to Spici Fly High" class="block whitespace-nowrap rounded-lg px-4 py-2 font-bold text-[var(--text)] hover:bg-sky-500/10">Fly High</a>
                  </div>
                  ${renderPlanBadgeHTML(state.entitlements || getCurrentUser(), 'agent')}
                </div>
                <div class="flex items-center gap-1.5 shrink-0 z-10">
                  <button type="button" id="bot-temp-toggle-btn" class="${!isFresh || (botPromptDraft || '').trim().length > 0 || pendingBotMedia ? 'hidden' : 'inline-flex'} h-8 w-8 items-center justify-center rounded-full border transition ${state.botTempMode ? 'border-slate-900 bg-slate-900 text-white shadow-sm' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'}" title="Incognito" aria-label="Incognito">
                    <svg viewBox="0 0 24 24" class="h-4 w-4 shrink-0" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M3 11h18"/>
                      <path d="M5 11l1.8-5.4A2 2 0 0 1 8.7 4h6.6a2 2 0 0 1 1.9 1.6L19 11"/>
                      <circle cx="8" cy="16" r="3"/>
                      <circle cx="16" cy="16" r="3"/>
                      <path d="M11 16h2"/>
                    </svg>
                  </button>
                  <button type="button" id="bot-top-new-chat-btn" class="${!isFresh || (botPromptDraft || '').trim().length > 0 || pendingBotMedia ? 'inline-flex' : 'hidden'} items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 shadow-xs transition hover:border-slate-300 hover:bg-slate-50" title="Start New Chat" aria-label="New Chat">
                    <span class="flex h-4 w-4 items-center justify-center rounded-full bg-sky-500 text-white"><i data-lucide="plus" class="h-3 w-3"></i></span>
                    <span>New chat</span>
                  </button>
                </div>
              </div>
        `;

    const existingInput = box.querySelector('#bot-prompt-input');
    const existingMainBody = box.querySelector('#bot-main-body');
    const existingExtras = box.querySelector('#bot-composer-extras');
    const existingVoiceHost = box.querySelector('#bot-voice-overlay-host');
    const existingSidebarHost = box.querySelector('#bot-sidebar-host');
    const existingHeaderHost = box.querySelector('#bot-header-host');
    const wasFresh = Boolean(existingMainBody && existingMainBody.querySelector('.agent-welcome'));
    if (
      existingInput &&
      existingMainBody &&
      existingExtras &&
      existingSidebarHost &&
      existingHeaderHost &&
      wasFresh === isFresh &&
      !state.botPanelOpen &&
      !(state.botProjectViewOpen && activeProj)
    ) {
      if (!document.activeElement || document.activeElement.id !== 'bot-history-search') {
        existingSidebarHost.innerHTML = sidebarHTML;
      }
      existingHeaderHost.innerHTML = headerHTML;
      existingMainBody.innerHTML = chatBodyHTML;
      existingExtras.innerHTML = composerExtrasHTML;
      if (existingVoiceHost) existingVoiceHost.innerHTML = voiceOverlayHTML;
      const liveBtn = box.querySelector('#bot-live-voice-btn');
      if (liveBtn) liveBtn.classList.toggle('active', Boolean(spiciVoiceMode));
      const modalsHost = box.querySelector('#bot-modals-host');
      if (modalsHost) modalsHost.innerHTML = renderBotSettingsAndModalsHTML();
      syncBotComposerActionButtons();
      if (window.lucide) {
        window.lucide.createIcons({ nodes: [existingSidebarHost, existingHeaderHost, existingMainBody, existingExtras, existingVoiceHost, modalsHost].filter(Boolean) });
      }
      initSpiciLeafletMaps(existingMainBody);
      if (isBotStreaming || isBotThinking) {
        const listEl = document.getElementById('bot-messages-list');
        if (listEl) listEl.scrollTop = listEl.scrollHeight;
      }
      return;
    }

    box.innerHTML = `
          <div class="grok-shell relative flex w-full">
            <div id="bot-sidebar-host" class="contents">${sidebarHTML}</div>

            <!-- Main Spici AI Workspace Canvas -->
            <div class="agent-canvas relative flex min-w-0 min-h-0 flex-1 flex-col justify-between bg-white">
              <div id="bot-header-host" class="shrink-0">${headerHTML}</div>

              <!-- Normal Workspace Content (Chat / Library / Project) -->
              ${state.botPanelOpen ? `
                <div class="mx-auto w-full max-w-[820px] flex-1 overflow-y-auto p-5 space-y-5 fade-in">
                  <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <button type="button" id="bot-tab-bots-btn" class="rounded-full px-3 py-1.5 text-xs font-semibold ${rightTab === 'bots' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}">Memory &amp; Config (${memories.length})</button>
                      <button type="button" id="bot-tab-library-btn" class="rounded-full px-3 py-1.5 text-xs font-semibold ${rightTab === 'library' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}">Library (${vault.length})</button>
                      <button type="button" id="bot-tab-workspace-btn" class="rounded-full px-3 py-1.5 text-xs font-semibold ${rightTab === 'workspace' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}">Workspace (${wsFiles.length})</button>
                      <button type="button" id="bot-tab-roster-btn" class="rounded-full px-3 py-1.5 text-xs font-semibold ${rightTab === 'roster' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}">Team Roster (${rosterList.length})</button>
                      <button type="button" id="bot-tab-activity-btn" class="rounded-full px-3 py-1.5 text-xs font-semibold ${rightTab === 'activity' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}">Activity (${(state.agentLogs || []).length})</button>
                    </div>
                    <button type="button" id="bot-settings-close-btn" class="inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900" title="Close to Chat"><i data-lucide="x" class="h-4 w-4"></i></button>
                  </div>

                  ${rightTab === 'activity' ? `
                    <div class="space-y-4">
                      <div class="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 class="text-base font-bold text-slate-900">Agent Activity &amp; 4-Level Permissions</h3>
                          <p class="text-xs text-slate-500">Real-time database audit log (L1 Read · L2 Prepare · L3 Approval · L4 Restricted Auto)</p>
                        </div>
                        <button type="button" id="bot-activity-refresh-btn" class="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">Refresh Logs</button>
                      </div>
                      ${(state.botApprovals || []).filter((a) => a.status === 'pending').length ? `
                        <div class="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-2 text-xs">
                          <p class="font-bold text-amber-900">Pending L3 Approvals</p>
                          ${(state.botApprovals || []).filter((a) => a.status === 'pending').map((a) => `
                            <div class="flex items-center justify-between gap-2 rounded-xl bg-white p-2.5 border border-amber-200">
                              <div class="min-w-0">
                                <p class="font-semibold text-slate-900 truncate">${esc(a.title)}</p>
                                <p class="text-[11px] text-slate-500">${esc(a.actionType)} · @${esc(a.botId || 'coordinator')}</p>
                              </div>
                              <div class="flex items-center gap-1.5 shrink-0">
                                <button type="button" data-approve-action="${esc(a.id)}" class="rounded-full bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700">Approve</button>
                                <button type="button" data-reject-action="${esc(a.id)}" class="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100">Reject</button>
                              </div>
                            </div>
                          `).join('')}
                        </div>
                      ` : ''}
                      <div class="space-y-2 max-h-[420px] overflow-y-auto">
                        ${(state.agentLogs || []).length ? (state.agentLogs || []).map((log) => {
      const tier = (log.detail && log.detail.tier) || 'L1_READ';
      const tsLabel = log.createdTs ? new Date(log.createdTs).toLocaleString() : '';
      return `
                            <div class="flex items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-xs">
                              <div class="min-w-0 space-y-0.5">
                                <div class="flex flex-wrap items-center gap-1.5">
                                  <span class="rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-white">${esc(tier)}</span>
                                  <span class="font-bold text-slate-900">${esc(log.action)}</span>
                                  <span class="rounded-full px-2 py-0.5 text-[10px] font-semibold ${log.status === 'error' || log.status === 'failed' || log.status === 'rejected' ? 'bg-rose-50 text-rose-700' : log.status === 'pending_approval' ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'}">${esc(log.status)}</span>
                                </div>
                                <p class="text-[11px] text-slate-500">@${esc(log.botId || 'coordinator')} · ${esc(tsLabel)}</p>
                              </div>
                            </div>
                          `;
    }).join('') : '<p class="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">No agent activity recorded yet.</p>'}
                      </div>
                    </div>
                  ` : rightTab === 'workspace' ? `
                    <div class="space-y-4">
                      <div class="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 class="text-base font-bold text-slate-900">Persistent Bot Workspace (${wsFiles.length} Files)</h3>
                          <p class="text-xs text-slate-500">Shared files created &amp; read by your teammates and background Routines</p>
                        </div>
                        <button type="button" id="bot-ws-new-toggle-btn" class="rounded-full bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-sky-600">+ New File</button>
                      </div>
                      ${state.botWorkspaceNewOpen ? `
                        <form id="bot-ws-save-form" class="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs fade-in">
                          <input id="bot-ws-path" type="text" required placeholder="File path (e.g., notes/experiment-02.md)" class="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs" />
                          <textarea id="bot-ws-content" rows="4" required placeholder="Markdown or JSON content..." class="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs"></textarea>
                          <button type="submit" class="rounded-full bg-slate-900 px-4 py-1.5 text-xs font-bold text-white">Save to Workspace</button>
                        </form>
                      ` : ''}
                      ${state.botWorkspacePreview ? `
                        <div class="rounded-2xl border border-sky-200 bg-sky-50/40 p-4 space-y-2 text-xs fade-in">
                          <div class="flex flex-wrap items-center justify-between gap-2">
                            <span class="font-mono font-bold text-slate-900">${esc(state.botWorkspacePreview.filePath)}</span>
                            <div class="flex items-center gap-2">
                              <button type="button" id="bot-ws-preview-download-btn" class="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100">Download</button>
                              <button type="button" id="bot-ws-preview-pdf-btn" class="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100">PDF</button>
                              <button type="button" id="bot-ws-preview-close-btn" class="text-slate-500 hover:text-slate-900 font-semibold">Close</button>
                            </div>
                          </div>
                          <pre class="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-white p-3 font-mono text-[11px] text-slate-800">${esc(state.botWorkspacePreview.content)}</pre>
                        </div>
                      ` : ''}
                      <div class="space-y-2">
                        ${wsFiles.length ? wsFiles.map((f) => `
                          <div class="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-xs">
                            <button type="button" data-open-ws-file="${esc(f.filePath)}" class="min-w-0 flex-1 text-left">
                              <p class="font-mono font-bold text-slate-900 truncate">${esc(f.filePath)} <span class="ml-1 font-sans text-[10px] font-medium text-sky-700">by @${esc(f.updatedByBot || 'coordinator')}</span></p>
                              <p class="text-[11px] text-slate-500 truncate">${esc(f.summary || '')} · ${Math.max(1, Math.round((f.sizeBytes || 0) / 1024 * 10) / 10)} KB</p>
                            </button>
                            <button type="button" data-download-ws-file="${esc(f.filePath)}" class="shrink-0 rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100" title="Download file"><i data-lucide="download" class="h-3.5 w-3.5"></i></button>
                            <button type="button" data-delete-ws-file="${esc(f.filePath)}" class="shrink-0 text-slate-400 hover:text-rose-600"><i data-lucide="trash-2" class="h-4 w-4"></i></button>
                          </div>
                        `).join('') : '<p class="text-xs text-slate-500">No workspace files yet.</p>'}
                      </div>
                    </div>
                  ` : rightTab === 'roster' ? `
                    <div class="space-y-4">
                      <div class="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 class="text-base font-bold text-slate-900">Multi-Agent Team Roster (${rosterList.length} Bots)</h3>
                          <p class="text-xs text-slate-500">Specialists collaborate in Team Mode and share Memory + Workspace</p>
                        </div>
                        <button type="button" id="bot-roster-add-toggle-btn" class="rounded-full bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-sky-600">+ Add Teammate</button>
                      </div>
                      ${state.botRosterAddingOpen ? `
                        <form id="bot-roster-add-form" class="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs fade-in">
                          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input id="bot-roster-name" type="text" required placeholder="Bot Name (e.g., Ayurveda Analyst)" class="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs" />
                            <input id="bot-roster-role" type="text" placeholder="Role Title (e.g., Holistic Health)" class="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs" />
                          </div>
                          <textarea id="bot-roster-prompt" rows="2" required placeholder="System directive &amp; specialty..." class="w-full rounded-xl border border-slate-300 bg-white p-2 text-xs"></textarea>
                          <button type="submit" class="rounded-full bg-slate-900 px-4 py-1.5 text-xs font-bold text-white">Save Teammate</button>
                        </form>
                      ` : ''}
                      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        ${rosterList.map((b) => `
                          <div class="rounded-2xl border ${activeBotSlug === b.slug ? 'border-sky-400 bg-sky-50/40' : 'border-slate-200 bg-white'} p-3.5 text-xs space-y-1.5">
                            <div class="flex items-start justify-between gap-2">
                              <div class="min-w-0">
                                <p class="font-bold text-slate-900 truncate">${esc(b.name)}</p>
                                <p class="font-mono text-[10px] text-sky-700">@${esc(b.slug)} · ${esc(b.roleTitle || 'Specialist')}</p>
                              </div>
                              <div class="flex items-center gap-1.5 shrink-0">
                                <button type="button" data-pick-bot="${esc(b.slug)}" class="rounded-full px-2.5 py-1 text-[10px] font-bold ${activeBotSlug === b.slug ? 'bg-sky-600 text-white' : 'bg-slate-900 text-white hover:bg-sky-600'}">${activeBotSlug === b.slug ? 'Active' : 'Use'}</button>
                                ${!b.isDefault && b.id ? `<button type="button" data-delete-bot="${esc(b.id)}" class="text-slate-400 hover:text-rose-600"><i data-lucide="trash-2" class="h-3.5 w-3.5"></i></button>` : ''}
                              </div>
                            </div>
                            <p class="text-[11px] text-slate-600 line-clamp-2">${esc(b.systemPrompt || '')}</p>
                          </div>
                        `).join('')}
                      </div>
                    </div>
                  ` : rightTab === 'library' ? `
                    <div class="space-y-4">
                      <div class="flex items-center justify-between gap-2">
                        <div>
                          <h3 class="text-base font-bold text-slate-900">Spici Knowledge Library (${vault.length} Notes)</h3>
                          <p class="text-xs text-slate-500">Grounded knowledge notes searched automatically by Spici AI</p>
                        </div>
                        <label class="cursor-pointer rounded-full border border-sky-300 bg-sky-50 px-3.5 py-1.5 text-xs font-bold text-sky-700 hover:bg-sky-100">
                          + Upload .txt / .md
                          <input id="bot-vault-doc-input" type="file" accept=".txt,.md,.csv,.json" class="hidden" />
                        </label>
                      </div>
                      <form id="bot-vault-add-form" class="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <input id="kv-title" type="text" required placeholder="Topic title" class="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs" />
                          <select id="kv-category" class="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs">
                            <option value="Spirituality">Spirituality</option>
                            <option value="Science">Science</option>
                            <option value="Morals &amp; Dharma">Morals &amp; Dharma</option>
                          </select>
                        </div>
                        <input id="kv-tags" type="text" placeholder="Keywords (comma-separated)" class="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs" />
                        <textarea id="kv-content" rows="3" required placeholder="Concise insight..." class="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs"></textarea>
                        <div class="flex gap-2">
                          <input id="kv-source" type="text" placeholder="Source reference" class="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs" />
                          <button type="submit" class="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-sky-600">Add to Library</button>
                        </div>
                      </form>
                      <div class="space-y-2">
                        ${vault.map((k) => `
                          <div class="flex items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 text-xs">
                            <div class="min-w-0 space-y-1">
                              <p class="font-bold text-slate-900">${esc(k.title)} <span class="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">${esc(k.category)}</span></p>
                              <p class="text-[11.5px] leading-relaxed text-slate-600">${esc(k.content)}</p>
                            </div>
                            <button type="button" data-delete-kv="${esc(k.id)}" class="shrink-0 text-slate-400 hover:text-rose-600"><i data-lucide="trash-2" class="h-4 w-4"></i></button>
                          </div>
                        `).join('')}
                      </div>
                    </div>
                  ` : `
                    <div class="space-y-4 text-xs">
                      <div class="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
                        <div class="flex items-center justify-between">
                          <span class="text-[11px] font-bold uppercase tracking-wider text-slate-500">Voice Tone (Auto-Saved Immediately)</span>
                          <span class="text-[11px] font-semibold text-sky-700">${matchedVoiceObj ? `Matched: ${esc(matchedVoiceObj.name)}` : `Active: ${gender === 'male' ? 'Male Tone' : 'Female Tone'}`}</span>
                        </div>
                        <div class="grid grid-cols-2 gap-2.5">
                          <button type="button" data-voice-gender="female" class="flex items-center justify-center gap-2 rounded-xl border py-2.5 font-bold transition ${gender === 'female' ? 'border-sky-600 bg-sky-600 text-white shadow-sm' : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'}">${gender === 'female' ? '✓ ' : ''}Female Voice</button>
                          <button type="button" data-voice-gender="male" class="flex items-center justify-center gap-2 rounded-xl border py-2.5 font-bold transition ${gender === 'male' ? 'border-sky-600 bg-sky-600 text-white shadow-sm' : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'}">${gender === 'male' ? '✓ ' : ''}Male Voice</button>
                        </div>
                      </div>

                      <form id="bot-style-form" class="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label class="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">Voice recognition hint</label>
                            <select id="bot-mic-lang-select" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">
                        ${voiceOptionsHTML()}
                      </select>
                          </div>
                          <div class="flex items-end">
                            <button type="button" id="bot-auto-speak-btn" class="w-full rounded-xl border py-2 text-xs font-bold ${cfg.autoSpeak ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-50 text-slate-700'}">
                              ${cfg.autoSpeak ? '🔊 Auto-Speak: ON' : '🔇 Auto-Speak: OFF'}
                            </button>
                          </div>
                        </div>
                        <details class="rounded-xl border border-slate-200 bg-slate-50 p-3">
                          <summary class="cursor-pointer font-semibold text-slate-700">Advanced AI Config</summary>
                          <div class="mt-2.5 space-y-2">
                            <input id="bot-cfg-name" type="text" value="${esc(!cfg.botName || /spici\s*bot/i.test(cfg.botName) ? 'Spici AI' : cfg.botName)}" placeholder="AI Assistant Name" class="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs" />
                            <input id="bot-cfg-gemini-key" type="password" value="${esc(cfg.geminiKey || '')}" placeholder="Optional personal API key" class="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs" />
                            <textarea id="bot-cfg-style" rows="2" placeholder="Reply style instructions..." class="w-full rounded-xl border border-slate-300 bg-white p-2 text-xs">${esc(cfg.styleRule || '')}</textarea>
                          </div>
                        </details>
                        <div class="flex items-center justify-end gap-2">
                          <button type="submit" class="rounded-full bg-slate-900 px-5 py-1.5 text-xs font-bold text-white hover:bg-sky-600">Save Preferences</button>
                        </div>
                      </form>

                      <div class="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
                        <p class="font-bold text-slate-900">Agent Long-Term Memory (${memories.length})</p>
                        ${memorySearchHTML(memories.length)}
                        <div class="space-y-2 max-h-56 overflow-y-auto">
                          ${memories.length ? memories.map((m) => `
                            <div class="flex items-start justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                              <div class="min-w-0">
                                <p class="font-bold text-sky-700 truncate">${esc(m.key)}</p>
                                <p class="text-[11px] text-slate-600">${esc(m.value)}</p>
                              </div>
                              <button type="button" data-delete-memory="${esc(m.id)}" class="shrink-0 text-slate-400 hover:text-rose-600"><i data-lucide="trash-2" class="h-3.5 w-3.5"></i></button>
                            </div>
                          `).join('') : '<p class="text-[11px] text-slate-500">Tell Spici AI your preferences (e.g. "Remember I prefer Telugu replies") and it persists across sessions.</p>'}
                        </div>
                      </div>
                    </div>
                  `}
                </div>
              ` : state.botProjectViewOpen && activeProj ? `
                <div class="mx-auto flex w-full max-w-[780px] flex-1 flex-col p-6 space-y-5 fade-in">
                  <div class="flex items-center justify-between border-b border-slate-200 pb-4">
                    <div>
                      <p class="text-[11px] font-bold uppercase tracking-wider text-sky-600">Project Workspace</p>
                      <h2 class="text-xl font-bold text-slate-900">${esc(activeProj.name)}</h2>
                    </div>
                    <button type="button" id="bot-project-close-btn" class="inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900" title="Close Project View"><i data-lucide="x" class="h-4 w-4"></i></button>
                  </div>
                  <div class="rounded-2xl border border-slate-200 bg-slate-50 p-5 flex flex-wrap items-center justify-between gap-3">
                    <div class="space-y-1">
                      <p class="text-sm font-bold text-slate-900">Start a focused chat in ${esc(activeProj.name)}</p>
                      <p class="text-xs text-slate-500">All prompts in this project stay focused on ${esc(activeProj.name)}.</p>
                    </div>
                    <button type="button" id="bot-project-new-chat-btn" class="rounded-full bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-sky-600">+ Create New Chat</button>
                  </div>
                  <div class="space-y-2">
                    <p class="text-xs font-bold text-slate-500 uppercase tracking-wider">Recent Chats</p>
                    ${allSessions.length ? allSessions.slice(0, 8).map((s) => `
                      <button type="button" data-load-session="${esc(s.id)}" class="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-left text-xs font-semibold text-slate-800 hover:border-sky-300 hover:bg-sky-50/40 transition">
                        <span class="truncate">${esc(s.title)}</span>
                        <span class="text-[11px] text-slate-400 shrink-0 ml-2">${(s.messages || []).length} msgs</span>
                      </button>
                    `).join('') : '<p class="text-xs text-slate-500">No chats yet — click Create New Chat above to begin.</p>'}
                  </div>
                </div>
              ` : `
                <div id="bot-main-body" class="flex min-h-0 flex-1 flex-col">
                  ${chatBodyHTML}
                </div>
                ${isFresh ? '' : `<div id="bot-composer-wrap" class="max-w-3xl mx-auto w-full px-4 pb-5 pt-2 shrink-0">
                  ${composerHTML}
                </div>`}
              `}
              <div id="bot-voice-overlay-host">${voiceOverlayHTML}</div>
            </div>
          </div>
          <div id="bot-modals-host">${renderBotSettingsAndModalsHTML()}</div>
        `;
    syncBotComposerActionButtons();
    initSpiciLeafletMaps(box);
  }

  function refreshVisibleViewsAfterMutation(postIdHint = '', reelIdHint = '') {
    renderHeader();
    if (state.mode === 'app' && state.appViewState === 'workspace') {
      renderSidebarAccount();
      renderRightRailSuggestions();
      if (state.appTab === 'feed') renderFeed();
      if (state.appTab === 'search') renderSearch();
      if (state.appTab === 'reels') renderReels(true);
      if (state.appTab === 'dashboard') renderDashboard();
      if (state.appTab === 'messages') renderMessagesView();
      if (state.appTab === 'notifications') renderNotificationsView();
      if (state.appTab === 'admin') renderAdminPanel();
    }
    const postModal = document.getElementById('post-modal');
    if (postModal && !postModal.classList.contains('hidden')) {
      const pid = postIdHint || (postModal.querySelector('.comment-form') && postModal.querySelector('.comment-form').dataset.commentPost);
      if (pid) openPostModal(pid, false);
    }
    renderProfileFeedModalIfOpen();
    const reelCommentsModal = document.getElementById('reel-comments-modal');
    if (reelCommentsModal && !reelCommentsModal.classList.contains('hidden')) {
      const rid = reelIdHint || activeReelCommentsId;
      if (rid) openReelCommentsModal(rid, false);
    }
    const followListModal = document.getElementById('follow-list-modal');
    if (followListModal && !followListModal.classList.contains('hidden') && activeFollowListState.userId) {
      renderFollowListModalBody();
    }
    if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
  }

  function renderAll() {
    if (spiciVoiceMode && (state.mode !== 'app' || state.appTab !== 'bot')) {
      stopSpiciVoiceMode();
    }
    renderHeader();
    if (PAGE_KIND !== 'home') {
      if (PAGE_KIND === 'blogs') renderBlogs();
      if (PAGE_KIND === 'queries') renderQueries();
    } else if (state.mode === 'website') {
      if (state.webPage === 'home') renderHome();
      if (state.webPage === 'blogs') renderBlogs();
      if (state.webPage === 'signin') renderSignInPage();
      if (state.webPage === 'queries') renderQueries();
    } else if (state.appViewState === 'workspace') {
      renderSidebarAccount();
      renderRightRailSuggestions();
      if (state.appTab === 'feed') { renderFeed(); }
      if (state.appTab === 'bot') renderBotView();
      if (state.appTab === 'search') renderSearch();
      if (state.appTab === 'reels') renderReels(true);
      if (state.appTab === 'dashboard') renderDashboard();
      if (state.appTab === 'messages') renderMessagesView();
      if (state.appTab === 'notifications') renderNotificationsView();
      if (state.appTab === 'admin') renderAdminPanel();
    }
    if (typeof updateAppDownloadBanner === 'function') updateAppDownloadBanner();
    if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
  }

  // ---------- MODALS ----------
  function openBlogModal(id) {
    const b = state.blogs.find((x) => x.id === id);
    if (!b) return;
    if (!document.getElementById('blog-modal')) {
      return;
    }
    activeBlogModalId = b.id;
    document.getElementById('blog-modal-cat').textContent = b.category;
    document.getElementById('blog-modal-title').textContent = b.title;
    document.getElementById('blog-modal-meta').textContent = `${b.author} • ${b.date} • ${b.readTime}`;
    document.getElementById('blog-modal-img').src = b.image;
    document.getElementById('blog-modal-body').innerHTML = b.content.map((p) => `<p>${esc(p)}</p>`).join('');
    document.getElementById('blog-modal-like-text').textContent = `${b.likedByMe ? 'Resonated' : 'Resonates'} (${b.likes})`;
    document.getElementById('blog-summary-wrap').classList.add('hidden');
    document.getElementById('blog-modal-summary').textContent = b.summary || b.excerpt;

    const refsWrap = document.getElementById('blog-modal-refs-wrap');
    const refsList = document.getElementById('blog-modal-refs');
    if (b.references && b.references.length) {
      refsList.innerHTML = b.references.map((r) => `<li>${esc(r)}</li>`).join('');
      refsWrap.classList.remove('hidden');
    } else {
      refsWrap.classList.add('hidden');
    }

    if (b.slug) {
      pushNavHistory('#/blogs/' + encodeURIComponent(b.slug));
    } else {
      pushNavHistory();
    }
    document.getElementById('blog-modal').classList.remove('hidden');
    if (window.lucide) window.lucide.createIcons();
  }

  function openPostModal(id, pushHist = true) {
    const p = state.posts.find((x) => x.id === id);
    if (!p) return;
    document.getElementById('post-modal-body').innerHTML = buildPostCardHTML(p);
    document.getElementById('post-modal').classList.remove('hidden');
    if (pushHist) pushNavHistory('#/post/' + encodeURIComponent(p.id));
    if (window.lucide) window.lucide.createIcons();
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
  }

  function openMemberProfile(userId, pushHist = true) {
    const u = getUserById(userId);
    if (!u) return;
    const me = getCurrentUser();
    closeModal('notifications-modal');
    closeModal('post-modal');
    closeModal('member-profile-modal');
    closeModal('follow-list-modal');
    closeModal('reel-comments-modal');
    state.viewingProfileId = (me && u.id === me.id) ? null : u.id;
    state.mode = 'app';
    state.appViewState = 'workspace';
    state.appTab = 'dashboard';
    state.dashboardTab = 'posts';
    saveState();
    if (PAGE_KIND !== 'home') {
      window.location.href = '/@' + encodeURIComponent(u.username);
      return;
    }
    if (pushHist) pushNavHistory('/@' + encodeURIComponent(u.username));
    renderAll();
    document.body.classList.remove('mobile-nav-hidden');
    const centerSec = document.getElementById('app-center-section');
    if (centerSec) centerSec.scrollTop = 0;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Mobile X-style auto-hide navigation on scroll (Home, Search, Notifications, Messages)
  (function bindMobileScrollAutoHide() {
    if (window.__spiciScrollAutoHideBound) return;
    window.__spiciScrollAutoHideBound = true;
    let lastY = window.scrollY || 0;
    let ticking = false;
    const AUTO_HIDE_TABS = new Set(['feed', 'search', 'notifications', 'messages']);

    function handleScroll(currentY) {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        if (window.innerWidth >= 768 || state.mode !== 'app' || !AUTO_HIDE_TABS.has(state.appTab)) {
          document.body.classList.remove('mobile-nav-hidden');
          lastY = currentY;
          return;
        }
        const y = Math.max(0, currentY);
        const delta = y - lastY;
        if (y <= 16) {
          document.body.classList.remove('mobile-nav-hidden');
        } else if (delta > 8 && y > 48) {
          document.body.classList.add('mobile-nav-hidden');
        } else if (delta < -8) {
          document.body.classList.remove('mobile-nav-hidden');
        }
        lastY = y;
      });
    }

    window.addEventListener('scroll', () => handleScroll(window.scrollY || 0), { passive: true });
    document.addEventListener('scroll', (e) => {
      const t = e.target;
      if (t && t !== document && t.closest && t.closest('#app-view-messages')) {
        handleScroll(t.scrollTop || 0);
      }
    }, { passive: true, capture: true });
  })();

  // Mobile Home page — Swipe between Spirituality and Science
  (function bindMobileFeedSwipe() {
    if (window.__spiciFeedSwipeBound) return;
    window.__spiciFeedSwipeBound = true;
    let startX = 0;
    let startY = 0;
    let tracking = false;
    const feedEl = document.getElementById('app-view-feed');
    if (!feedEl) return;

    feedEl.addEventListener('touchstart', (e) => {
      if (window.innerWidth >= 768 || state.mode !== 'app' || state.appTab !== 'feed') return;
      if (!e.touches || e.touches.length !== 1) return;
      const target = e.target;
      if (target && target.closest && target.closest('#feed-topic-pills-bar, [data-filter-topic], #feed-auth-quick-actions, .realm-pill, #feed-status-row, #mobile-app-bar, input, textarea, select')) return;
      const pillsBar = document.getElementById('feed-topic-pills-bar');
      if (pillsBar && e.touches[0].clientY <= pillsBar.getBoundingClientRect().bottom) return;
      const mobileBar = document.getElementById('mobile-app-bar');
      if (mobileBar && !mobileBar.classList.contains('hidden') && e.touches[0].clientY >= mobileBar.getBoundingClientRect().top) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      tracking = true;
    }, { passive: true });

    feedEl.addEventListener('touchend', (e) => {
      if (!tracking) return;
      tracking = false;
      if (!e.changedTouches || e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - startX;
      const dy = e.changedTouches[0].clientY - startY;
      if (Math.abs(dx) > 65 && Math.abs(dy) < 48 && Math.abs(dx) > Math.abs(dy) * 1.75) {
        if (dx < -65 && state.activeRealm !== 'Science') {
          enterRealm('Science');
        } else if (dx > 65 && state.activeRealm !== 'Spirituality') {
          enterRealm('Spirituality');
        }
      }
    }, { passive: true });
  })();

  function renderNotificationsView() {
    const container = document.getElementById('notifications-view-content');
    if (!container) return;
    const me = getCurrentUser();
    try { localStorage.setItem('spici_notif_seen_ist', getDateKeyOffset(0)); } catch { }
    if (!dailyPollState && !dailyPollLoading) fetchDailyPoll();
    const list = me ? (state.notifications || []).filter((n) => n.userId === me.id).slice(0, 30) : [];
    const hasUnread = list.some((n) => !n.read);
    if (me && hasUnread) {
      list.forEach((n) => { n.read = true; });
      saveState();
      spiciApi('/api/notifications/read', { method: 'POST' })
        .then((d) => { if (d && d.state) applyServerSnapshot(d.state); })
        .catch(() => { });
    }
    renderHeader();

    const formatNotificationTime = (n) => {
      const raw = (n && (n.created_at || n.createdAt || n.created_ts)) || null;
      if (!raw) return (n && n.time) || 'Just now';
      let date = null;
      if (typeof raw === 'number') {
        date = new Date(raw);
      } else if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (/^\d+$/.test(trimmed)) {
          date = new Date(Number(trimmed));
        } else {
          const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
          const iso = trimmed.includes('T') ? trimmed : trimmed.replace(' ', 'T');
          date = new Date(hasTz ? iso : `${iso}Z`);
        }
      }
      if (!date || Number.isNaN(date.getTime())) return (n && n.time) || 'Just now';
      const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
      if (diffSec < 60) return 'Just now';
      if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
      if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}hr`;
      if (diffSec < 7 * 86400) return `${Math.floor(diffSec / 86400)}d`;
      try {
        return new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Asia/Kolkata',
          day: '2-digit',
          month: '2-digit',
          year: 'numeric'
        }).format(date).replace(/\//g, '-');
      } catch {
        return (n && n.time) || 'Just now';
      }
    };
    const dailyPrompt = getTodaysDailyPrompt();
    const pollCardHTML = buildDailyPollCardHTML();
    const activityHTML = !me
      ? `<div class="rounded-2xl border border-[#e5e7eb] bg-white p-6 text-center text-xs text-[#6b7280]">Sign in to view your likes, comments, follows, and @spici replies.</div>`
      : (list.length
        ? list.map((n) => {
          const from = getUserById(n.fromId) || { id: '', name: 'Member', username: 'member' };
          return `
                    <div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e5e7eb] bg-white p-3.5 text-xs transition duration-150 hover:bg-slate-50/70">
                      <div class="min-w-0 flex-1 space-y-0.5">
                        <p class="text-[#111827] leading-relaxed"><button type="button" data-open-member="${esc(from.id)}" class="font-bold text-[#111827] hover:underline">@${esc(from.username)}</button> <span class="text-[#374151]">${esc(n.text)}</span></p>
                        <p class="text-[11px] text-[#6b7280]">${esc(formatNotificationTime(n))}</p>
                      </div>
                      ${n.type === 'follow' ? renderFollowButton(from.id, true) : ''}
                    </div>
                  `;
        }).join('')
        : `<div class="rounded-2xl border border-[#e5e7eb] bg-white p-6 text-center text-xs text-[#6b7280]">No activity yet. Likes, comments, follows, and @spici replies will appear here.</div>`);

    container.innerHTML = `
          <div style="background: #ffffff; border: 1px solid #e5e7eb; border-radius: 14px; color: #111827;" class="p-4 sm:p-5 space-y-4 shadow-sm">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="font-display text-base font-bold text-[#111827]">Notifications &amp; Daily Inquiry</h2>
              <span style="color: #6b7280;" class="text-[11px] font-medium">${esc(getDateKeyOffset(0))}</span>
            </div>
            <div style="background: #ffffff; border: 1px solid #e5e7eb; border-radius: 14px; color: #111827;" class="p-4 flex flex-wrap items-center justify-between gap-3">
              <div class="min-w-0 flex-1 space-y-1">
                <p style="color: #6b7280;" class="text-[11px] font-bold uppercase tracking-wider">Today's Reflection Prompt</p>
                <p class="text-sm font-medium text-[#111827] leading-snug">${esc(dailyPrompt)}</p>
              </div>
              <button type="button" data-share-daily-prompt="true" style="background: #0f172a; color: #ffffff;" class="shrink-0 min-h-[40px] rounded-full px-4 py-2 text-xs font-bold transition duration-150 hover:opacity-90">Reflect</button>
            </div>
            ${pollCardHTML}
          </div>
          <div class="space-y-2.5">
            <h3 class="px-1 text-xs font-bold uppercase tracking-wider text-[#6b7280]">Recent Activity</h3>
            ${activityHTML}
          </div>
        `;
  }

  function getRecentChatPartners(me) {
    if (!me) return [];
    const partnerMap = new Map();
    Object.entries(state.dms || {}).forEach(([dmKey, msgs]) => {
      const parts = String(dmKey || '').split('::');
      if (!parts.includes(me.id)) return;
      const peerId = parts.find((id) => id !== me.id);
      if (!peerId) return;
      const user = getUserById(peerId);
      if (!user) return;
      const list = Array.isArray(msgs) ? msgs : [];
      const lastMsg = list.length ? list[list.length - 1] : null;
      partnerMap.set(peerId, {
        user,
        lastMsg,
        msgCount: list.length,
        isMutual: getFollowStatus(peerId) === 'mutual'
      });
    });
    // Also include mutual followers who don't have messages yet at the bottom of recent chats
    (state.users || []).forEach((u) => {
      if (!u || u.id === me.id || state.blockedUsers.includes(u.id)) return;
      if (!partnerMap.has(u.id) && getFollowStatus(u.id) === 'mutual') {
        partnerMap.set(u.id, { user: u, lastMsg: null, msgCount: 0, isMutual: true });
      }
    });
    return Array.from(partnerMap.values()).sort((a, b) => {
      if (a.lastMsg && !b.lastMsg) return -1;
      if (!a.lastMsg && b.lastMsg) return 1;
      return b.msgCount - a.msgCount;
    });
  }

  function formatIstTime(tsOrLabel) {
    if (typeof tsOrLabel === 'number' && tsOrLabel > 0) {
      return new Date(tsOrLabel).toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true
      });
    }
    if (!tsOrLabel || tsOrLabel === 'Just now' || tsOrLabel === 'Now') {
      return new Date().toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true
      });
    }
    return String(tsOrLabel);
  }

  function formatIstDateDivider(ts) {
    const d = ts ? new Date(ts) : new Date();
    const istKey = (dt) => dt.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const todayKey = istKey(new Date());
    const yestKey = istKey(new Date(Date.now() - 86400000));
    const msgKey = istKey(d);
    if (msgKey === todayKey) return 'Today';
    if (msgKey === yestKey) return 'Yesterday';
    return d.toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  }

  let dmDraft = null;

  function dmAttachment(text) {
    const prefix = '[spici-file:1]';
    if (!text?.startsWith(prefix)) return null;
    try {
      const file = JSON.parse(text.slice(prefix.length));
      return /^[a-f0-9-]{36}$/.test(file.id) && typeof file.name === 'string' && typeof file.type === 'string' ? file : null;
    } catch { return null; }
  }

  function dmContent(text, peer) {
    const file = dmAttachment(text);
    if (!file) return esc(text);
    const url = '/api/dms/files/' + encodeURIComponent(peer) + '/' + file.id;
    const photo = file.type.startsWith('image/') ? '<img loading="lazy" class="max-h-64 rounded-lg" src="' + url + '" alt="Photo">' : '';
    return '<a class="block break-all underline" href="' + url + '" download="' + esc(file.name) + '">' + photo + esc(file.name) + '</a>' + esc(file.caption || '');
  }

  function updateDmComposer(form) {
    const draft = dmDraft?.key === form.dataset.dmKey ? dmDraft : null;
    const remove = form.querySelector('#dm-remove');
    remove.hidden = !draft;
    remove.textContent = draft ? draft.file.name + (draft.sending ? ' ?' : ' ?') : '';
    remove.disabled = !!draft?.sending;
    const input = form.querySelector('#messages-chat-input');
    input.disabled = form.querySelector('#dm-file').disabled = !!draft?.sending;
    form.querySelector('#messages-send-btn').disabled = !!draft?.sending || (!draft && !input.value.trim());
  }

  document.addEventListener('change', e => {
    if (e.target.id !== 'dm-file') return;
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = '';
    if (!file.size || file.size >= 5 * 1024 * 1024 || !/^(image\/(jpeg|png|webp)|application\/pdf|text\/plain)$/.test(file.type)) {
      return showToast('Select a JPEG, PNG, WebP, PDF or TXT under 5 MB.', 'error');
    }
    dmDraft = { key: e.target.form.dataset.dmKey, file };
    updateDmComposer(e.target.form);
  });

  function renderMessagesView() {
    const box = document.getElementById('messages-view-content');
    if (!box) return;
    const me = getCurrentUser();
    if (!me) {
      box.innerHTML = `<div class="surface rounded-3xl p-8 text-center space-y-3"><h2 class="font-display text-xl font-bold text-white">Messages</h2><p class="text-xs text-slate-400">Log in to search usernames and chat directly with members.</p><button type="button" data-web-page="signin" class="rounded-full bg-gradient-to-r from-[#F5B041] to-[#22D3EE] px-5 py-2 text-xs font-bold text-slate-950">Login / Register</button></div>`;
      return;
    }

    const q = String(state.messagesSearchQuery || '').trim().toLowerCase().replace(/^@+/, '');
    const recentEntries = getRecentChatPartners(me);
    const recentIds = new Set(recentEntries.map((e) => e.user.id));

    const filteredRecent = q
      ? recentEntries.filter((e) => e.user.username.toLowerCase().includes(q) || e.user.name.toLowerCase().includes(q))
      : recentEntries;

    const searchOtherUsers = q
      ? (state.users || []).filter((u) => {
        if (!u || u.id === me.id || state.blockedUsers.includes(u.id) || recentIds.has(u.id)) return false;
        return u.username.toLowerCase().includes(q) || u.name.toLowerCase().includes(q);
      })
      : [];

    const suggestedPeople = !q && recentEntries.length < 4
      ? (state.users || []).filter((u) => u && u.id !== me.id && !state.blockedUsers.includes(u.id) && !recentIds.has(u.id)).slice(0, 6)
      : [];

    let activePartner = state.activeDmPartnerId ? getUserById(state.activeDmPartnerId) : null;
    if (activePartner && activePartner.id === me.id) activePartner = null;
    if (!activePartner && recentEntries.length) activePartner = recentEntries[0].user;

    const dmKey = activePartner ? [me.id, activePartner.id].sort().join('::') : '';
    const activeMsgs = dmKey ? (state.dms[dmKey] || []) : [];
    const showChatOnMobile = Boolean(state.messagesMobileChatOpen && activePartner);

    const renderPartnerRow = ({ user, lastMsg }, labelFallback = 'Tap to chat') => {
      const isSelected = activePartner && activePartner.id === user.id;
      const preview = lastMsg
        ? `${lastMsg.fromId === me.id ? 'You: ' : ''}${dmAttachment(lastMsg.text)?.name || lastMsg.text}`
        : labelFallback;
      const timeLabel = lastMsg ? formatIstTime(lastMsg.createdTs || lastMsg.time) : '';
      return `
            <button type="button" data-select-dm="${esc(user.id)}" class="flex w-full items-center gap-3 rounded-2xl border p-2.5 text-left transition ${isSelected ? 'border-cyan-400/50 bg-cyan-400/10' : 'border-transparent hover:border-white/10 hover:bg-white/[0.04]'}">
              ${renderAvatarHTML(user, 'h-11 w-11 text-xs')}
              <div class="min-w-0 flex-1">
                <div class="flex items-center justify-between gap-1.5">
                  <p class="flex items-center gap-1 text-xs font-bold text-white"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(user.name)}</span> ${renderUserBadgeHTML(user, true)}</p>
                  ${timeLabel ? `<span class="shrink-0 text-[10px] text-slate-400">${esc(timeLabel)}</span>` : ''}
                </div>
                <p class="truncate text-[11px] font-semibold text-cyan-300">@${esc(user.username)}</p>
                <p class="truncate text-[11px] text-slate-400">${esc(preview)}</p>
              </div>
            </button>
          `;
    };

    box.innerHTML = `
          <div class="surface messages-shell flex w-full overflow-hidden rounded-3xl lg:h-[calc(100dvh-2rem)] lg:grid lg:grid-cols-[340px_minmax(0,1fr)]">
            <!-- Left Pane: Search Username + Recent Chats -->
            <div class="${showChatOnMobile ? 'hidden lg:flex' : 'flex'} w-full shrink-0 flex-col border-r border-white/10">
              <div class="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
                <div class="flex items-center gap-2 min-w-0">
                  <div class="min-w-0">
                    <h2 class="font-display truncate text-base font-bold text-white">Messages</h2>
                    <p class="truncate text-[11px] text-slate-400">@${esc(me.username)}</p>
                  </div>
                </div>
              </div>
              <div class="p-3 border-b border-white/10">
                <div class="relative">
                  <i data-lucide="search" class="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"></i>
                  <input id="messages-user-search" type="search" value="${esc(state.messagesSearchQuery || '')}" autocomplete="off" aria-autocomplete="none" placeholder="Search username or name..." class="w-full rounded-full border border-white/10 bg-[#05070E] py-2 pl-9 pr-3 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none" />
                </div>
              </div>
              <div class="flex-1 overflow-y-auto p-2.5 space-y-1.5">
                ${filteredRecent.length ? `
                  <p class="px-2 pt-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Recent Chats</p>
                  ${filteredRecent.map((entry) => renderPartnerRow(entry, 'Mutual • Tap to start chatting')).join('')}
                ` : (!q ? `<p class="px-3 py-6 text-center text-xs text-slate-400">No recent conversations yet. Search a username above to start chatting!</p>` : '')}
                ${searchOtherUsers.length ? `
                  <p class="px-2 pt-2 text-[10px] font-bold uppercase tracking-wider text-cyan-300">Users Matching "${esc(state.messagesSearchQuery)}"</p>
                  ${searchOtherUsers.map((u) => renderPartnerRow({ user: u, lastMsg: null }, 'Start a new conversation')).join('')}
                ` : ''}
                ${suggestedPeople.length ? `
                  <p class="px-2 pt-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">People on Spici</p>
                  ${suggestedPeople.map((u) => renderPartnerRow({ user: u, lastMsg: null }, 'Tap to message')).join('')}
                ` : ''}
                ${q && !filteredRecent.length && !searchOtherUsers.length ? `
                  <p class="px-3 py-8 text-center text-xs text-slate-400">No users found for "${esc(state.messagesSearchQuery)}".</p>
                ` : ''}
              </div>
            </div>

            <!-- Right Pane: Active Individual Conversation -->
            <div class="${showChatOnMobile ? 'flex' : 'hidden lg:flex'} flex-1 min-w-0 flex-col bg-black/10">
              ${activePartner ? `
                <div class="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
                  <div class="flex items-center gap-2.5 min-w-0">
                    <button type="button" id="messages-back-to-list-btn" class="lg:hidden inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/15 bg-[#05070E] text-slate-200" aria-label="Back to recent chats">
                      <i data-lucide="arrow-left" class="h-4 w-4"></i>
                    </button>
                    <button type="button" data-open-member="${esc(activePartner.id)}" class="flex items-center gap-2.5 min-w-0 text-left">
                      ${renderAvatarHTML(activePartner, 'h-9 w-9 text-xs')}
                      <div class="min-w-0">
                        <p class="flex items-center gap-1 text-xs font-bold text-white hover:text-amber-300"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(activePartner.name)}</span> ${renderUserBadgeHTML(activePartner, true)}</p>
                        <p class="truncate text-[11px] text-cyan-300">@${esc(activePartner.username)}</p>
                      </div>
                    </button>
                  </div>
                  <button type="button" data-open-member="${esc(activePartner.id)}" class="shrink-0 rounded-full border border-white/15 bg-[#05070E] px-3 py-1 text-[11px] font-semibold text-slate-200 hover:border-cyan-400">View Profile</button>
                </div>
                <div id="messages-thread-scroll" class="flex-1 overflow-y-auto p-4 space-y-2.5">
                  ${activeMsgs.length ? (() => {
          let lastDateLabel = '';
          return activeMsgs.map((m) => {
            const dateLabel = formatIstDateDivider(m.createdTs);
            const dividerHtml = dateLabel !== lastDateLabel
              ? `<div class="flex justify-center py-1"><span class="rounded-full bg-white/10 px-3 py-0.5 text-[10px] font-semibold text-slate-300">${esc(dateLabel)}</span></div>`
              : '';
            lastDateLabel = dateLabel;
            const bubbleTime = formatIstTime(m.createdTs || m.time);
            return `${dividerHtml}
                    <div class="flex ${m.fromId === me.id ? 'justify-end' : 'justify-start'}">
                      <div class="max-w-[78%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed ${m.fromId === me.id ? 'bg-gradient-to-r from-[#F5B041]/25 to-[#22D3EE]/25 border border-cyan-400/25 text-white' : 'surface-subtle text-slate-200'}">
                        <p class="whitespace-pre-wrap break-words">${dmContent(m.text, activePartner.id)}</p>
                        <p class="mt-1 text-[9.5px] text-slate-400 text-right">${esc(bubbleTime)}</p>
                      </div>
                    </div>`;
          }).join('');
        })() : `
                    <div class="flex h-full flex-col items-center justify-center text-center space-y-2 py-8">
                      ${renderAvatarHTML(activePartner, 'h-14 w-14 text-base')}
                      <p class="text-xs font-bold text-white">${esc(activePartner.name)}</p>
                      <p class="text-[11px] text-cyan-300">@${esc(activePartner.username)}</p>
                      <p class="text-xs text-slate-400 max-w-xs">Say hello to start your conversation with @${esc(activePartner.username)}.</p>
                    </div>
                  `}
                </div>
                <form id="messages-send-form" data-peer-id="${esc(activePartner.id)}" data-dm-key="${esc(dmKey)}" autocomplete="off" class="flex flex-wrap items-center gap-2 border-t border-white/10 p-3">
                  <button type="button" hidden id="dm-remove" class="w-full truncate text-left text-xs" aria-label="Remove attachment"></button>
                  <label class="cursor-pointer p-2" title="Attach photo or document (under 5 MB)">
                    <i data-lucide="paperclip" class="h-5 w-5"></i>
                    <input class="sr-only" aria-label="Attach photo or document" type="file" id="dm-file" accept="image/jpeg,image/png,image/webp,application/pdf,text/plain">
                  </label>
                  <input id="messages-chat-input" type="text" maxlength="4000" autocomplete="off" aria-autocomplete="none" placeholder="Message @${esc(activePartner.username)}..." class="min-w-0 flex-1 rounded-full border border-white/10 bg-[#05070E] px-4 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none" />
                  <button type="submit" id="messages-send-btn" disabled class="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F5B041] to-[#22D3EE] px-4 py-2 text-xs font-bold text-slate-950 hover:brightness-110 disabled:opacity-45 disabled:cursor-not-allowed disabled:saturate-50">
                    <i data-lucide="send" class="h-3.5 w-3.5"></i>
                    <span>Send</span>
                  </button>
                </form>
              ` : `
                <div class="flex flex-1 flex-col items-center justify-center p-8 text-center space-y-2">
                  <span class="flex h-12 w-12 items-center justify-center rounded-full bg-cyan-400/15 text-cyan-300"><i data-lucide="mail" class="h-6 w-6"></i></span>
                  <h3 class="font-display text-base font-bold text-white">Your Messages</h3>
                  <p class="text-xs text-slate-400 max-w-xs">Search a username or select a recent chat on the left to open your conversation.</p>
                </div>
              `}
            </div>
          </div>
        `;
    const form = box.querySelector('#messages-send-form');
    if (form) {
      form.querySelector('#dm-remove').onclick = () => { dmDraft = null; updateDmComposer(form); };
      updateDmComposer(form);
    }
    const threadEl = document.getElementById('messages-thread-scroll');
    if (threadEl) threadEl.scrollTop = threadEl.scrollHeight;
  }

  function openMessagesPage(partnerId = null, openMobileChat = false) {
    const me = requireAuth('open Messages');
    if (!me) return;
    closeAllAppModals();
    if (partnerId) {
      state.activeDmPartnerId = partnerId;
      state.messagesMobileChatOpen = true;
    } else {
      state.messagesMobileChatOpen = Boolean(openMobileChat);
    }
    state.mode = 'app';
    state.appViewState = 'workspace';
    state.appTab = 'messages';
    saveState();
    pushNavHistory();
    renderAll();
    document.body.classList.remove('mobile-nav-hidden');
    const centerSec = document.getElementById('app-center-section');
    if (centerSec) centerSec.scrollTop = 0;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Mobile X-style auto-hide navigation on scroll (Home, Search, Notifications, Messages)
  (function bindMobileScrollAutoHide() {
    if (window.__spiciScrollAutoHideBound) return;
    window.__spiciScrollAutoHideBound = true;
    let lastY = window.scrollY || 0;
    let ticking = false;
    const AUTO_HIDE_TABS = new Set(['feed', 'search', 'notifications', 'messages']);

    function handleScroll(currentY) {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        if (window.innerWidth >= 768 || state.mode !== 'app' || !AUTO_HIDE_TABS.has(state.appTab)) {
          document.body.classList.remove('mobile-nav-hidden');
          lastY = currentY;
          return;
        }
        const y = Math.max(0, currentY);
        const delta = y - lastY;
        if (y <= 16) {
          document.body.classList.remove('mobile-nav-hidden');
        } else if (delta > 8 && y > 48) {
          document.body.classList.add('mobile-nav-hidden');
        } else if (delta < -8) {
          document.body.classList.remove('mobile-nav-hidden');
        }
        lastY = y;
      });
    }

    window.addEventListener('scroll', () => handleScroll(window.scrollY || 0), { passive: true });
    document.addEventListener('scroll', (e) => {
      const t = e.target;
      if (t && t !== document && t.closest && t.closest('#app-view-messages')) {
        handleScroll(t.scrollTop || 0);
      }
    }, { passive: true, capture: true });
  })();

  // Mobile Home page — Swipe between Spirituality and Science
  (function bindMobileFeedSwipe() {
    if (window.__spiciFeedSwipeBound) return;
    window.__spiciFeedSwipeBound = true;
    let startX = 0;
    let startY = 0;
    let tracking = false;
    const feedEl = document.getElementById('app-view-feed');
    if (!feedEl) return;

    feedEl.addEventListener('touchstart', (e) => {
      if (window.innerWidth >= 768 || state.mode !== 'app' || state.appTab !== 'feed') return;
      if (!e.touches || e.touches.length !== 1) return;
      const target = e.target;
      if (target && target.closest && target.closest('#feed-topic-pills-bar, [data-filter-topic], #feed-auth-quick-actions, .realm-pill, #feed-status-row, #mobile-app-bar, input, textarea, select')) return;
      const pillsBar = document.getElementById('feed-topic-pills-bar');
      if (pillsBar && e.touches[0].clientY <= pillsBar.getBoundingClientRect().bottom) return;
      const mobileBar = document.getElementById('mobile-app-bar');
      if (mobileBar && !mobileBar.classList.contains('hidden') && e.touches[0].clientY >= mobileBar.getBoundingClientRect().top) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      tracking = true;
    }, { passive: true });

    feedEl.addEventListener('touchend', (e) => {
      if (!tracking) return;
      tracking = false;
      if (!e.changedTouches || e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - startX;
      const dy = e.changedTouches[0].clientY - startY;
      if (Math.abs(dx) > 65 && Math.abs(dy) < 48 && Math.abs(dx) > Math.abs(dy) * 1.75) {
        if (dx < -65 && state.activeRealm !== 'Science') {
          enterRealm('Science');
        } else if (dx > 65 && state.activeRealm !== 'Spirituality') {
          enterRealm('Spirituality');
        }
      }
    }, { passive: true });
  })();

  function openDmsModal(partnerId) {
    openMessagesPage(partnerId || null, Boolean(partnerId));
  }

  function openPolicyModal(kind) {
    const title = document.getElementById('policy-modal-title');
    const body = document.getElementById('policy-modal-body');
    if (kind === 'code') {
      title.textContent = 'Spici Code of Inquiry';
      body.innerHTML = `
            <p><strong>1. Curiosity Over Ego:</strong> Challenge ideas with evidence and lived honesty — never attack people.</p>
            <p><strong>2. Dual Rigor:</strong> Clearly separate personal spiritual reflections from cited scientific studies.</p>
            <p><strong>3. Generous Attribution:</strong> Credit researchers, books, journals, and spiritual traditions by name.</p>
            <p><strong>4. Medical &amp; Mental-Health Notice:</strong> Spici is strictly for educational discussion and personal reflection — never medical diagnosis or replacing licensed doctors or mental-health professionals.</p>
          `;
    } else if (kind === 'acceptable') {
      title.textContent = 'Acceptable Use Policy';
      body.innerHTML = `
            <p><strong>Respectful R&amp;D:</strong> Spici fosters respectful dialogue across Spirituality and Science. Harassment, hate speech, spam, or unsafe medical claims are not permitted.</p>
            <p><strong>Authentic Research:</strong> Do not misrepresent synthetic output as peer-reviewed clinical evidence.</p>
          `;
    } else if (kind === 'cookies') {
      title.textContent = 'Cookie & Local Storage Policy';
      body.innerHTML = `
            <p><strong>Essential Session Cookies:</strong> Used strictly for secure login authentication and keeping your preferences intact.</p>
            <p><strong>No Third-Party Ad Trackers:</strong> Spici never runs cross-site ad tracking cookies.</p>
          `;
    } else if (kind === 'terms') {
      title.textContent = 'Terms and Services';
      body.innerHTML = `
            <p><strong>Welcome to Spici R&amp;D:</strong> By using Spici, you agree to share mindful spiritual reflections and evidence-based scientific discussions responsibly.</p>
            <p><strong>Your Content:</strong> You retain ownership of everything you publish and can edit, archive, export, or delete it at any time.</p>
            <p><strong>Disclaimer:</strong> Platform insights are educational and reflective, not clinical or legal advice.</p>
          `;
    } else if (kind === 'legal') {
      title.textContent = 'Legal Notice';
      body.innerHTML = `
            <p><strong>Publisher:</strong> Spici R&amp;D India (Founded by Vanam Shiva Kumar, Est. 27/11/2026).</p>
            <p><strong>Jurisdiction &amp; Compliance:</strong> Aligned with India's Digital Personal Data Protection (DPDP) Act principles.</p>
            <p><strong>Copyright:</strong> &copy; 2026 spicirnd company. All rights reserved.</p>
          `;
    } else if (kind === 'help') {
      title.textContent = 'Spici Help Center';
      body.innerHTML = `
            <p><strong>Support Email:</strong> Contact <a href="mailto:spicirnd@gmail.com" class="font-semibold text-cyan-300 underline">spicirnd@gmail.com</a> for account recovery, privacy requests, or feedback.</p>
            <p><strong>Quick Tips:</strong> Use Settings &rarr; Account to update your password or export your data archive anytime.</p>
          `;
    } else {
      title.textContent = 'Privacy Policy & Terms (India DPDP Aligned)';
      body.innerHTML = `
            <p><strong>Minimal Data Collection:</strong> Spici collects only the profile details you explicitly enter. We never sell user data or run invasive ad trackers.</p>
            <p><strong>Right to Erasure:</strong> You can permanently delete your account, posts, drafts, and messages at any time from your Dashboard.</p>
            <p><strong>Security:</strong> Passwords are never stored in plain text — hashed securely via bcrypt on the server.</p>
            <p><strong>Health Disclaimer:</strong> Nothing published on Spici constitutes medical, clinical, or psychological advice.</p>
          `;
    }
    document.getElementById('policy-modal').classList.remove('hidden');
    pushNavHistory();
  }

  const WORLD_LANG_CODES = [
    'en', 'hi', 'te', 'ta', 'kn', 'ml', 'mr', 'gu', 'bn', 'pa', 'or', 'as', 'ur', 'sa', 'ks', 'sd', 'ne', 'si',
    'af', 'ak', 'sq', 'am', 'ar', 'hy', 'ay', 'az', 'bm', 'eu', 'be', 'bho', 'bs', 'bg', 'my', 'ca', 'ceb', 'ny',
    'zh', 'co', 'hr', 'cs', 'da', 'dv', 'doi', 'nl', 'eo', 'et', 'ee', 'tl', 'fi', 'fr', 'fy', 'gl', 'ka', 'de',
    'el', 'gn', 'ht', 'ha', 'haw', 'he', 'hmn', 'hu', 'is', 'ig', 'ilo', 'id', 'ga', 'it', 'ja', 'jv', 'kk', 'km',
    'rw', 'gom', 'ko', 'kri', 'ku', 'ckb', 'ky', 'lo', 'la', 'lv', 'ln', 'lt', 'lg', 'lb', 'mk', 'mai', 'mg', 'ms',
    'mt', 'mi', 'mni', 'lus', 'mn', 'no', 'om', 'ps', 'fa', 'pl', 'pt', 'qu', 'ro', 'ru', 'sm', 'gd', 'nso', 'sr',
    'st', 'sn', 'sk', 'sl', 'so', 'es', 'su', 'sw', 'sv', 'tg', 'tt', 'th', 'ti', 'ts', 'tr', 'tk', 'tw', 'uk', 'ug',
    'uz', 'vi', 'cy', 'xh', 'yi', 'yo', 'zu', 'bo', 'dz', 'fo', 'kl', 'iu', 'oc', 'rm', 'sc', 'ty', 'wo'
  ];
  let cachedWorldLanguages = null;
  function getAllWorldLanguages() {
    if (cachedWorldLanguages) return cachedWorldLanguages;
    const set = new Set(['English', 'Hindi', 'Telugu']);
    try {
      if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
        const dn = new Intl.DisplayNames(['en'], { type: 'language' });
        WORLD_LANG_CODES.forEach((code) => {
          try {
            const label = dn.of(code);
            if (label && label.toLowerCase() !== code.toLowerCase()) set.add(label);
          } catch (_) { }
        });
      }
    } catch (_) { }
    const fallbackNames = [
      'Afrikaans', 'Albanian', 'Amharic', 'Arabic', 'Armenian', 'Assamese', 'Azerbaijani', 'Basque', 'Belarusian',
      'Bengali', 'Bhojpuri', 'Bosnian', 'Bulgarian', 'Burmese', 'Catalan', 'Cebuano', 'Chinese', 'Croatian', 'Czech',
      'Danish', 'Dutch', 'English', 'Esperanto', 'Estonian', 'Filipino', 'Finnish', 'French', 'Galician', 'Georgian',
      'German', 'Greek', 'Guarani', 'Gujarati', 'Haitian Creole', 'Hausa', 'Hawaiian', 'Hebrew', 'Hindi', 'Hungarian',
      'Icelandic', 'Igbo', 'Indonesian', 'Irish', 'Italian', 'Japanese', 'Javanese', 'Kannada', 'Kazakh', 'Khmer',
      'Korean', 'Kurdish', 'Kyrgyz', 'Lao', 'Latin', 'Latvian', 'Lithuanian', 'Luxembourgish', 'Macedonian', 'Malagasy',
      'Malay', 'Malayalam', 'Maltese', 'Maori', 'Marathi', 'Mongolian', 'Nepali', 'Norwegian', 'Odia', 'Pashto',
      'Persian', 'Polish', 'Portuguese', 'Punjabi', 'Quechua', 'Romanian', 'Russian', 'Samoan', 'Sanskrit', 'Serbian',
      'Sindhi', 'Sinhala', 'Slovak', 'Slovenian', 'Somali', 'Spanish', 'Sundanese', 'Swahili', 'Swedish', 'Tajik',
      'Tamil', 'Tatar', 'Telugu', 'Thai', 'Tibetan', 'Turkish', 'Turkmen', 'Ukrainian', 'Urdu', 'Uyghur', 'Uzbek',
      'Vietnamese', 'Welsh', 'Xhosa', 'Yiddish', 'Yoruba', 'Zulu'
    ];
    fallbackNames.forEach((n) => set.add(n));
    cachedWorldLanguages = Array.from(set).sort((a, b) => a.localeCompare(b));
    return cachedWorldLanguages;
  }

  const profileSettingsState = {
    section: 'account',
    mobileSectionOpen: false,
    appLangQuery: '',
    contentLangQuery: ''
  };

  function getProfilePrefs() {
    if (!state.spiciSettings) state.spiciSettings = structuredClone(INITIAL_STATE.spiciSettings);
    if (!state.spiciSettings.profilePrefs) {
      state.spiciSettings.profilePrefs = structuredClone(INITIAL_STATE.spiciSettings.profilePrefs);
    }
    return state.spiciSettings.profilePrefs;
  }

  function computeLocalStorageStats() {
    let webBytes = 0;
    let mediaBytes = 0;
    let cacheBytes = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        const v = localStorage.getItem(k) || '';
        const bytes = (k.length + v.length) * 2;
        webBytes += bytes;
        if (k && k.includes('cache')) cacheBytes += bytes;
      }
    } catch (_) { }
    (state.posts || []).forEach((p) => { if (p && p.image) mediaBytes += String(p.image).length * 2; });
    (state.reels || []).forEach((r) => { if (r && r.videoUrl) mediaBytes += 128 * 1024; });
    const fmt = (b) => b >= 1024 * 1024 ? `${(b / (1024 * 1024)).toFixed(2)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
    return { media: fmt(mediaBytes), cache: fmt(cacheBytes + 24576), web: fmt(webBytes), total: fmt(mediaBytes + cacheBytes + webBytes) };
  }

  function renderToggleSwitch(prefKey, checked, label, desc = '') {
    return `
          <div class="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#05070E] px-3.5 py-2.5">
            <div class="min-w-0">
              <p class="text-xs font-semibold text-white">${esc(label)}</p>
              ${desc ? `<p class="text-[11px] text-slate-400 mt-0.5 leading-snug">${esc(desc)}</p>` : ''}
            </div>
            <button type="button" data-pref-toggle="${esc(prefKey)}" role="switch" aria-checked="${checked ? 'true' : 'false'}" class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${checked ? 'bg-cyan-400' : 'bg-slate-600'}">
              <span class="inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${checked ? 'translate-x-6' : 'translate-x-1'}"></span>
            </button>
          </div>
        `;
  }

  function renderProfileSettingsModal() {
    const bodyEl = document.getElementById('profile-settings-modal-body');
    const titleEl = document.getElementById('profile-settings-modal-title');
    const backBtn = document.getElementById('profile-settings-mobile-back');
    if (!bodyEl) return;
    const me = getCurrentUser();
    if (!me) return;
    const prefs = getProfilePrefs();
    const appSet = (state.spiciSettings && state.spiciSettings.appearance) || { theme: 'light', accentColor: 'blue' };

    const sections = [
      { id: 'account', num: '1', label: 'Account', icon: 'user-cog', sub: 'Info, password, deactivate, archive' },
      { id: 'security', num: '2', label: 'Security and Access', icon: 'shield-check', sub: 'Security, sessions, parental control' },
      { id: 'privacy', num: '3', label: 'Privacy and Safety', icon: 'lock', sub: 'Tagging, posts, mute & block, data' },
      { id: 'notifications', num: '4', label: 'Notifications', icon: 'bell', sub: 'Filters and preferences' },
      { id: 'chat', num: '5', label: 'Chat', icon: 'message-square', sub: 'Requests, calls, passcode, history' },
      { id: 'explore', num: '6', label: 'Explore', icon: 'compass', sub: 'Local content preferences' },
      { id: 'appearance', num: '7', label: 'Appearance', icon: 'palette', sub: 'Theme & app color' },
      { id: 'language', num: '8', label: 'Language', icon: 'languages', sub: 'App & content languages' },
      { id: 'storage', num: '9', label: 'Storage and Data', icon: 'hard-drive', sub: 'Storage cache & data saver' },
      { id: 'resources', num: '10', label: 'Additional Resources', icon: 'file-text', sub: 'Terms, privacy, legal, help' }
    ];

    const activeMeta = sections.find((s) => s.id === profileSettingsState.section) || sections[0];
    if (titleEl) {
      titleEl.textContent = profileSettingsState.mobileSectionOpen ? `${activeMeta.num}. ${activeMeta.label}` : 'Settings & Activity';
    }
    if (backBtn) {
      backBtn.classList.toggle('hidden', !profileSettingsState.mobileSectionOpen);
    }

    const worldLangs = getAllWorldLanguages();
    const appQ = (profileSettingsState.appLangQuery || '').trim().toLowerCase();
    const contentQ = (profileSettingsState.contentLangQuery || '').trim().toLowerCase();
    const filteredAppLangs = worldLangs.filter((l) => !appQ || l.toLowerCase().includes(appQ));
    const filteredContentLangs = worldLangs.filter((l) => !contentQ || l.toLowerCase().includes(contentQ));
    const stats = computeLocalStorageStats();

    let detailHTML = '';
    if (activeMeta.id === 'account') {
      detailHTML = `
            <div class="space-y-4">
              <div class="rounded-2xl border border-white/10 bg-[#05070E] p-4 space-y-2 text-xs">
                <div class="flex items-center justify-between gap-2">
                  <h4 class="font-bold text-white">Account information</h4>
                  <button type="button" id="ps-open-edit-profile-btn" class="rounded-full border border-white/15 px-3 py-1 text-[11px] font-semibold text-cyan-300 hover:border-cyan-400">Edit</button>
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px]">
                  <p><span class="text-slate-400">Name:</span> <strong class="text-white">${esc(me.name)}</strong></p>
                  <p><span class="text-slate-400">Username:</span> <strong class="text-white">@${esc(me.username)}</strong></p>
                  <p><span class="text-slate-400">Email:</span> <strong class="text-white">${esc(me.email || 'Not set')}</strong></p>
                  <p><span class="text-slate-400">Phone:</span> <strong class="text-white">${esc(me.phone || 'Not set')}</strong></p>
                  <p><span class="text-slate-400">Location:</span> <strong class="text-white">${esc([me.city, me.country || 'India'].filter(Boolean).join(', '))}</strong></p>
                  <p><span class="text-slate-400">Role:</span> <strong class="text-white capitalize">${esc(me.role || 'member')}</strong></p>
                </div>
              </div>

              <form id="ps-change-password-form" class="rounded-2xl border border-white/10 bg-[#05070E] p-4 space-y-2.5 text-xs">
                <h4 class="font-bold text-white">Change password</h4>
                <input id="ps-cur-pw" type="password" required placeholder="Current password" class="w-full rounded-xl border border-white/10 bg-[#060913] px-3 py-2 text-xs text-white" />
                <input id="ps-new-pw" type="password" required minlength="8" placeholder="New password (min 8 characters)" class="w-full rounded-xl border border-white/10 bg-[#060913] px-3 py-2 text-xs text-white" />
                <input id="ps-confirm-pw" type="password" required minlength="8" placeholder="Confirm new password" class="w-full rounded-xl border border-white/10 bg-[#060913] px-3 py-2 text-xs text-white" />
                <button type="submit" class="rounded-full bg-gradient-to-r from-[#F5B041] to-[#22D3EE] px-4 py-1.5 text-xs font-bold text-slate-950">Update Password</button>
              </form>

              <div class="rounded-2xl border border-white/10 bg-[#05070E] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <h4 class="font-bold text-white">Download an archive of your data</h4>
                  <p class="text-[11px] text-slate-400 mt-0.5">Export your profile, posts, reels, and settings as JSON.</p>
                </div>
                <button type="button" id="ps-download-archive-btn" class="rounded-full border border-cyan-400/40 bg-cyan-400/10 px-3.5 py-1.5 font-semibold text-cyan-300 hover:bg-cyan-400/20">Download Archive</button>
              </div>

              <div class="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <h4 class="font-bold text-rose-300">Deactivate your account</h4>
                  <p class="text-[11px] text-slate-400 mt-0.5">Permanently deactivate and erase your account and personal records.</p>
                </div>
                <button type="button" id="ps-deactivate-account-btn" class="rounded-full border border-rose-500/40 bg-rose-500/20 px-3.5 py-1.5 font-bold text-rose-300 hover:bg-rose-500/30">Deactivate</button>
              </div>
            </div>
          `;
    } else if (activeMeta.id === 'security') {
      detailHTML = `
            <div class="space-y-3 text-xs">
              ${renderToggleSwitch('twoFactor', Boolean(prefs.twoFactor), 'Security · Two-factor authentication', 'Add an extra layer of protection when logging in from new devices.')}
              <div class="rounded-2xl border border-white/10 bg-[#05070E] p-3.5 space-y-1.5">
                <p class="font-semibold text-white">Apps and sessions</p>
                <p class="text-[11px] text-slate-400">Active web session: <strong class="text-emerald-300">Current Browser • Verified</strong></p>
              </div>
              <div class="rounded-2xl border border-white/10 bg-[#05070E] p-3.5 space-y-1.5">
                <p class="font-semibold text-white">Connected account</p>
                <p class="text-[11px] text-slate-400">Primary email: <strong class="text-white">${esc(me.email || 'Not linked')}</strong></p>
              </div>
              ${renderToggleSwitch('parentalControl', Boolean(prefs.parentalControl), 'Parental control', 'Filter mature themes and restrict DM/video settings for younger learners.')}
            </div>
          `;
    } else if (activeMeta.id === 'privacy') {
      detailHTML = `
            <div class="space-y-3 text-xs">
              <div class="rounded-2xl border border-white/10 bg-[#05070E] p-3.5 flex items-center justify-between gap-3">
                <div>
                  <p class="font-semibold text-white">Audience and tagging</p>
                  <p class="text-[11px] text-slate-400">Control who can tag or mention @${esc(me.username)}</p>
                </div>
                <select data-pref-select="audienceTagging" class="rounded-xl border border-white/15 bg-[#060913] px-2.5 py-1.5 text-xs text-white">
                  <option value="everyone" ${prefs.audienceTagging === 'everyone' ? 'selected' : ''}>Everyone</option>
                  <option value="following" ${prefs.audienceTagging === 'following' ? 'selected' : ''}>People you follow</option>
                  <option value="off" ${prefs.audienceTagging === 'off' ? 'selected' : ''}>Off</option>
                </select>
              </div>
              <div class="rounded-2xl border border-white/10 bg-[#05070E] p-3.5 flex items-center justify-between gap-3">
                <div>
                  <p class="font-semibold text-white">Your posts</p>
                  <p class="text-[11px] text-slate-400">Default audience for new reflections</p>
                </div>
                <select data-pref-select="postVisibility" class="rounded-xl border border-white/15 bg-[#060913] px-2.5 py-1.5 text-xs text-white">
                  <option value="public" ${prefs.postVisibility === 'public' ? 'selected' : ''}>Public</option>
                  <option value="followers" ${prefs.postVisibility === 'followers' ? 'selected' : ''}>Followers only</option>
                </select>
              </div>
              ${renderToggleSwitch('sensitiveFilter', prefs.sensitiveFilter !== false, 'Content you see', 'Hide sensitive or flagged discussions automatically.')}
              <div class="rounded-2xl border border-white/10 bg-[#05070E] p-3.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p class="font-semibold text-white">Mute and block</p>
                  <p class="text-[11px] text-slate-400">${(state.mutedUsers || []).length} muted · ${(state.blockedUsers || []).length} blocked accounts</p>
                </div>
                <button type="button" id="clear-safety-lists-btn" class="rounded-full border border-white/15 px-3 py-1 text-[11px] font-semibold text-slate-200 hover:border-cyan-400">Reset Lists</button>
              </div>
              <div class="rounded-2xl border border-white/10 bg-[#05070E] p-3.5 space-y-1">
                <p class="font-semibold text-white">About your account</p>
                <p class="text-[11px] text-slate-400">Verified Member • Joined ${esc(me.createdAt || '2026')} • Country: ${esc(me.country || 'India')}</p>
              </div>
              ${renderToggleSwitch('dataSharing', prefs.dataSharing !== false, 'Data sharing and personalize', 'Use your topic balance (Spirituality & Science) to improve recommendations.')}
              <div class="rounded-2xl border border-white/10 bg-[#05070E] p-3.5 space-y-2.5">
                <p class="font-semibold text-white">Discoverability and contacts</p>
                ${renderToggleSwitch('discoverByEmail', prefs.discoverByEmail !== false, 'Let others find you by email')}
                ${renderToggleSwitch('discoverByPhone', prefs.discoverByPhone !== false, 'Let others find you by mobile number')}
              </div>
            </div>
          `;
    } else if (activeMeta.id === 'notifications') {
      detailHTML = `
            <div class="space-y-3 text-xs">
              <div class="rounded-2xl border border-white/10 bg-[#05070E] p-3.5 space-y-1">
                <p class="font-bold text-white">Filters and preferences</p>
                <p class="text-[11px] text-slate-400">Choose which notifications alert you across the platform.</p>
              </div>
              ${renderToggleSwitch('notifQualityFilter', prefs.notifQualityFilter !== false, 'Quality filter', 'Hide duplicate or automated alerts from your notification list.')}
              ${renderToggleSwitch('notifLikes', prefs.notifLikes !== false, 'Likes & resonates', 'Notify when members like your posts or reels.')}
              ${renderToggleSwitch('notifComments', prefs.notifComments !== false, 'Comments & replies', 'Notify on comments on your posts and reels.')}
              ${renderToggleSwitch('notifFollows', prefs.notifFollows !== false, 'New followers & follow-backs', 'Notify when someone follows your profile.')}
            </div>
          `;
    } else if (activeMeta.id === 'chat') {
      detailHTML = `
            <div class="space-y-3 text-xs">
              ${renderToggleSwitch('chatNotifications', prefs.chatNotifications !== false, 'Notifications', 'Show alerts for incoming direct messages.')}
              <div class="rounded-2xl border border-white/10 bg-[#05070E] p-3.5 flex items-center justify-between gap-3">
                <div>
                  <p class="font-semibold text-white">Message request</p>
                  <p class="text-[11px] text-slate-400">Choose who can send direct message requests</p>
                </div>
                <select data-pref-select="chatMessageRequests" class="rounded-xl border border-white/15 bg-[#060913] px-2.5 py-1.5 text-xs text-white">
                  <option value="everyone" ${prefs.chatMessageRequests === 'everyone' ? 'selected' : ''}>Everyone</option>
                  <option value="followers" ${prefs.chatMessageRequests === 'followers' ? 'selected' : ''}>Mutual followers</option>
                  <option value="none" ${prefs.chatMessageRequests === 'none' ? 'selected' : ''}>Nobody</option>
                </select>
              </div>
              ${renderToggleSwitch('chatCalls', prefs.chatCalls !== false, 'Audio and video call', 'Allow voice & video calls in Mutual Messages.')}
              <form id="ps-chat-passcode-form" class="rounded-2xl border border-white/10 bg-[#05070E] p-3.5 space-y-2">
                <div class="flex items-center justify-between">
                  <p class="font-semibold text-white">Change passcode</p>
                  <span class="text-[10px] ${prefs.chatPasscode ? 'text-emerald-300' : 'text-slate-400'}">${prefs.chatPasscode ? 'Passcode Active' : 'Not set'}</span>
                </div>
                <div class="flex gap-2">
                  <input id="ps-chat-passcode-input" type="password" inputmode="numeric" maxlength="6" minlength="4" placeholder="Enter 4-6 digit passcode" class="flex-1 rounded-xl border border-white/10 bg-[#060913] px-3 py-1.5 text-xs text-white" />
                  <button type="submit" class="rounded-full bg-cyan-400 px-3.5 py-1.5 text-xs font-bold text-slate-950">Save</button>
                </div>
              </form>
              ${renderToggleSwitch('chatDataSaver', Boolean(prefs.chatDataSaver), 'Data usage', 'Compress media attachments inside chat threads.')}
              <div class="rounded-2xl border border-white/10 bg-[#05070E] p-3.5 flex items-center justify-between gap-2">
                <div>
                  <p class="font-semibold text-white">Storage</p>
                  <p class="text-[11px] text-slate-400">Chat &amp; AI cache: ${esc(stats.cache)}</p>
                </div>
                <button type="button" id="ps-clear-chat-storage-btn" class="rounded-full border border-white/15 px-3 py-1 text-[11px] font-semibold text-slate-200 hover:border-cyan-400">Clear Cache</button>
              </div>
              <div class="rounded-2xl border border-white/10 bg-[#05070E] p-3.5 flex items-center justify-between gap-2">
                <div>
                  <p class="font-semibold text-white">Chat history</p>
                  <p class="text-[11px] text-slate-400">${(state.botSessions || []).length} saved AI sessions</p>
                </div>
                <button type="button" id="ps-clear-chat-history-btn" class="rounded-full border border-rose-500/35 bg-rose-500/10 px-3 py-1 text-[11px] font-semibold text-rose-300">Clear History</button>
              </div>
              ${renderToggleSwitch('chatHomeWidget', Boolean(prefs.chatHomeWidget), 'Home screen widget', 'Pin quick Spici AI & chat launcher shortcut.')}
              <div class="rounded-2xl border border-white/10 bg-[#05070E] p-3.5 flex items-center justify-between gap-2">
                <div>
                  <p class="font-semibold text-white">Troubleshooting</p>
                  <p class="text-[11px] text-slate-400">Refresh live sync &amp; chat connection</p>
                </div>
                <button type="button" id="ps-troubleshoot-btn" class="rounded-full border border-white/15 px-3 py-1 text-[11px] font-semibold text-cyan-300 hover:border-cyan-400">Reconnect</button>
              </div>
            </div>
          `;
    } else if (activeMeta.id === 'explore') {
      detailHTML = `
            <div class="space-y-3 text-xs">
              ${renderToggleSwitch(
        'showLocalContent',
        prefs.showLocalContent !== false,
        'Show me local content',
        'When this is on, you will see what is happening around you right now.'
      )}
            </div>
          `;
    } else if (activeMeta.id === 'appearance') {
      const curTheme = appSet.theme || 'light';
      const curAccent = appSet.accentColor === 'black' ? 'black' : 'blue';
      detailHTML = `
            <div class="space-y-4 text-xs">
              <div class="rounded-2xl border border-white/10 bg-[#05070E] p-4 space-y-2.5">
                <p class="font-bold text-white">Theme</p>
                <div class="grid grid-cols-3 gap-2">
                  ${[
          { k: 'system', label: 'System' },
          { k: 'light', label: 'Day' },
          { k: 'dark', label: 'Night' }
        ].map((opt) => `
                    <button type="button" data-setting-theme="${opt.k}" class="rounded-xl border py-2.5 text-xs font-bold transition ${curTheme === opt.k ? 'border-cyan-400 bg-cyan-400 text-slate-950' : 'border-white/15 bg-[#060913] text-slate-300 hover:border-white/30'}">${opt.label}</button>
                  `).join('')}
                </div>
              </div>
              <div class="rounded-2xl border border-white/10 bg-[#05070E] p-4 space-y-2.5">
                <div>
                  <p class="font-bold text-white">Color · Customize your color app</p>
                  <p class="text-[11px] text-slate-400 mt-0.5">Choose Blue or Black accent styling across buttons and highlights.</p>
                </div>
                <div class="grid grid-cols-2 gap-2.5">
                  <button type="button" data-setting-accent="blue" class="flex items-center justify-center gap-2 rounded-xl border py-2.5 font-bold transition ${curAccent === 'blue' ? 'border-sky-400 bg-sky-500/20 text-white' : 'border-white/15 bg-[#060913] text-slate-300'}">
                    <span class="h-3.5 w-3.5 rounded-full bg-sky-500"></span><span>Blue</span>
                  </button>
                  <button type="button" data-setting-accent="black" class="flex items-center justify-center gap-2 rounded-xl border py-2.5 font-bold transition ${curAccent === 'black' ? 'border-white bg-white/10 text-white' : 'border-white/15 bg-[#060913] text-slate-300'}">
                    <span class="h-3.5 w-3.5 rounded-full bg-slate-950 border border-white/40"></span><span>Black</span>
                  </button>
                </div>
              </div>
            </div>
          `;
    } else if (activeMeta.id === 'language') {
      const selectedContent = Array.isArray(prefs.contentLanguages) ? prefs.contentLanguages : ['English', 'Hindi', 'Telugu'];
      detailHTML = `
            <div class="space-y-4 text-xs">
              <div class="rounded-2xl border border-white/10 bg-[#05070E] p-4 space-y-3">
                <div>
                  <h4 class="font-bold text-white">App language</h4>
                  <p class="text-[11px] text-slate-400 mt-0.5">Default: English · All world languages supported (${worldLangs.length} languages)</p>
                </div>
                ${renderToggleSwitch('useSystemLanguage', Boolean(prefs.useSystemLanguage), 'Use system language', `Device language: ${esc(navigator.language || 'en-US')}`)}
                <input id="ps-app-lang-search" type="search" autocomplete="off" value="${esc(profileSettingsState.appLangQuery)}" placeholder="Search all world languages..." class="w-full rounded-xl border border-white/10 bg-[#060913] px-3 py-1.5 text-xs text-white" />
                <div class="max-h-40 overflow-y-auto rounded-xl border border-white/10 bg-[#060913] p-1.5 space-y-1">
                  ${filteredAppLangs.map((lang) => {
        const active = (prefs.appLanguage || 'English') === lang;
        return `<button type="button" data-set-app-language="${esc(lang)}" class="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs ${active ? 'bg-cyan-400/20 font-bold text-cyan-300' : 'text-slate-300 hover:bg-white/5'}"><span>${esc(lang)}</span>${active ? '<span>✓</span>' : ''}</button>`;
      }).join('')}
                </div>
              </div>

              <div class="rounded-2xl border border-white/10 bg-[#05070E] p-4 space-y-3">
                <div>
                  <h4 class="font-bold text-white">Content language</h4>
                  <p class="text-[11px] text-slate-400 mt-0.5">You will be able to see posts, people, and trends in any language you choose.</p>
                </div>
                <p class="text-[11px] font-semibold text-amber-300">Selected: ${esc(selectedContent.join(', '))}</p>
                <input id="ps-content-lang-search" type="search" autocomplete="off" value="${esc(profileSettingsState.contentLangQuery)}" placeholder="Search all world content languages..." class="w-full rounded-xl border border-white/10 bg-[#060913] px-3 py-1.5 text-xs text-white" />
                <div class="max-h-48 overflow-y-auto rounded-xl border border-white/10 bg-[#060913] p-1.5 grid grid-cols-1 sm:grid-cols-2 gap-1">
                  ${filteredContentLangs.map((lang) => {
        const active = selectedContent.includes(lang);
        return `
                      <button type="button" data-toggle-content-lang="${esc(lang)}" class="flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-xs transition ${active ? 'border-amber-400/50 bg-amber-400/15 font-bold text-amber-300' : 'border-transparent text-slate-300 hover:bg-white/5'}">
                        <span class="truncate">${esc(lang)}</span>
                        <span class="ml-1 shrink-0">${active ? '✓' : '+'}</span>
                      </button>
                    `;
      }).join('')}
                </div>
              </div>
            </div>
          `;
    } else if (activeMeta.id === 'storage') {
      const networkChoices = (key, title) => `
            <div class="rounded-2xl border border-white/10 bg-[#05070E] p-3.5 flex flex-wrap items-center justify-between gap-2">
              <span class="font-semibold text-white">${esc(title)}</span>
              <select data-pref-select="${esc(key)}" class="rounded-xl border border-white/15 bg-[#060913] px-2.5 py-1.5 text-xs text-white">
                <option value="wifi" ${prefs[key] === 'wifi' ? 'selected' : ''}>Wi-Fi only</option>
                <option value="both" ${prefs[key] === 'both' ? 'selected' : ''}>Mobile data and Wi-Fi</option>
                <option value="never" ${prefs[key] === 'never' ? 'selected' : ''}>Never</option>
              </select>
            </div>
          `;
      detailHTML = `
            <div class="space-y-4 text-xs">
              <div class="rounded-2xl border border-white/10 bg-[#05070E] p-4 space-y-2.5">
                <h4 class="font-bold text-white">Manage storage</h4>
                <div class="flex justify-between text-[11px]"><span class="text-slate-400">Media storage</span><strong class="text-white">${esc(stats.media)}</strong></div>
                <div class="flex justify-between text-[11px]"><span class="text-slate-400">Network cache</span><strong class="text-white">${esc(stats.cache)}</strong></div>
                <div class="flex justify-between text-[11px]"><span class="text-slate-400">Web storage</span><strong class="text-white">${esc(stats.web)}</strong></div>
                <div class="pt-1 border-t border-white/10 flex items-center justify-between">
                  <span class="text-[11px] font-semibold text-slate-300">Total used: ${esc(stats.total)}</span>
                  <button type="button" id="ps-clear-all-storage-btn" class="rounded-full border border-rose-500/40 bg-rose-500/15 px-3.5 py-1.5 text-[11px] font-bold text-rose-300 hover:bg-rose-500/25">Clear all storage</button>
                </div>
              </div>
              <div class="space-y-2.5">
                <h4 class="px-1 font-bold text-white">Data usage</h4>
                ${renderToggleSwitch('dataSaver', Boolean(prefs.dataSaver), 'Data saver', 'Reduce image quality and pause background preloading on cellular networks.')}
                ${networkChoices('highQualityImages', 'High quality images')}
                ${networkChoices('highQualityVideo', 'High quality video')}
                ${networkChoices('videoAutoPlay', 'Video auto-play')}
              </div>
            </div>
          `;
    } else if (activeMeta.id === 'resources') {
      detailHTML = `
            <div class="space-y-2.5 text-xs">
              ${[
          { k: 'terms', label: 'Terms and Services' },
          { k: 'privacy', label: 'Privacy Policy' },
          { k: 'cookies', label: 'Cookie Issues' },
          { k: 'legal', label: 'Legal Notice' },
          { k: 'help', label: 'Help Center' }
        ].map((item) => `
                <button type="button" data-open-policy="${item.k}" class="flex w-full items-center justify-between rounded-2xl border border-white/10 bg-[#05070E] px-4 py-3 text-left font-semibold text-white transition hover:border-cyan-400/50">
                  <span>${esc(item.label)}</span>
                  <i data-lucide="chevron-right" class="h-4 w-4 text-slate-400"></i>
                </button>
              `).join('')}
              <div class="rounded-2xl border border-white/10 bg-[#05070E] px-4 py-3.5 text-center text-[11px] text-slate-400">
                <p class="font-bold text-white">Copyright</p>
                <p class="mt-0.5">@2026 spicirnd company.</p>
              </div>
            </div>
          `;
    }

    const sidebarListCls = profileSettingsState.mobileSectionOpen ? 'hidden md:block' : 'block';
    const detailPaneCls = profileSettingsState.mobileSectionOpen ? 'block' : 'hidden md:block';

    bodyEl.innerHTML = `
          <div class="flex h-full flex-col md:flex-row overflow-hidden">
            <nav class="${sidebarListCls} w-full md:w-72 shrink-0 overflow-y-auto border-b md:border-b-0 md:border-r border-white/10 p-3 space-y-1">
              ${sections.map((s) => {
      const active = s.id === activeMeta.id;
      return `
                  <button type="button" data-settings-section="${s.id}" class="flex w-full items-center justify-between gap-2.5 rounded-2xl px-3 py-2.5 text-left transition ${active ? 'bg-white/10 text-white' : 'text-slate-300 hover:bg-white/5'}">
                    <div class="flex min-w-0 items-center gap-2.5">
                      <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#05070E] text-cyan-300"><i data-lucide="${s.icon}" class="h-4 w-4"></i></span>
                      <div class="min-w-0">
                        <p class="truncate text-xs font-bold">${s.num}. ${esc(s.label)}</p>
                        <p class="truncate text-[10px] text-slate-400">${esc(s.sub)}</p>
                      </div>
                    </div>
                    <i data-lucide="chevron-right" class="h-4 w-4 shrink-0 text-slate-500"></i>
                  </button>
                `;
    }).join('')}
              <div class="pt-2 border-t border-white/10 space-y-2">
                <button type="button" data-copy-invite-link="${esc(me.username || '')}" title="Copy Referral Invite Link" class="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-white/15 bg-white/5 px-3 py-2.5 text-xs font-bold text-slate-200 hover:border-cyan-400/40 hover:bg-white/10 hover:text-cyan-200">
                  <i data-lucide="link" class="h-4 w-4 shrink-0"></i><span>Copy Invite Link</span>
                </button>
                <div class="grid grid-cols-2 gap-2">
                  <a href="/site/" target="_blank" rel="noopener noreferrer" class="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-cyan-400/30 bg-cyan-400/10 px-2.5 py-2.5 text-xs font-bold text-cyan-300 hover:bg-cyan-400/20">
                    <i data-lucide="globe" class="h-4 w-4 shrink-0"></i><span class="truncate">Official Website</span>
                  </a>
                  <button type="button" id="ps-check-updates-btn" ${window._spiciPsUpdate?.checking ? 'disabled' : ''} class="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-amber-400/30 bg-amber-400/10 px-2.5 py-2.5 text-xs font-bold text-amber-300 hover:bg-amber-400/20 disabled:opacity-60">
                    <i data-lucide="refresh-cw" class="h-4 w-4 shrink-0 ${window._spiciPsUpdate?.checking ? 'animate-spin' : ''}"></i><span class="truncate">${window._spiciPsUpdate?.checking ? 'Checking…' : 'Check for Updates'}</span>
                  </button>
                </div>
                ${window._spiciPsUpdate?.message ? `
                  <div class="rounded-2xl border ${window._spiciPsUpdate.available ? 'border-amber-400/35 bg-amber-400/10' : (window._spiciPsUpdate.error ? 'border-rose-500/30 bg-rose-500/10' : 'border-emerald-400/30 bg-emerald-400/10')} px-3 py-2 text-[11px] space-y-2">
                    <p class="font-semibold ${window._spiciPsUpdate.available ? 'text-amber-200' : (window._spiciPsUpdate.error ? 'text-rose-200' : 'text-emerald-200')}">${esc(window._spiciPsUpdate.message)}</p>
                    ${window._spiciPsUpdate.available ? `
                      <button type="button" id="ps-download-update-btn" ${window._spiciPsUpdate.updating ? 'disabled' : ''} class="flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#F5B041] to-[#22D3EE] px-3 py-2 text-xs font-bold text-slate-950 hover:brightness-110 disabled:opacity-75">
                        <i data-lucide="refresh-cw" class="h-3.5 w-3.5 ${window._spiciPsUpdate.updating ? 'animate-spin' : ''}"></i><span>${window._spiciPsUpdate.readyToInstall ? 'Restart & Update' : (window._spiciPsUpdate.updating ? `Updating…${typeof window._spiciPsUpdate.percent === 'number' ? ` ${window._spiciPsUpdate.percent}%` : ''}` : 'Update')}</span>
                      </button>
                    ` : ''}
                  </div>
                ` : ''}
                <button type="button" id="ps-logout-btn" class="flex w-full items-center gap-2.5 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-left text-xs font-bold text-rose-300 hover:bg-rose-500/20">
                  <i data-lucide="log-out" class="h-4 w-4"></i><span>Log Out</span>
                </button>
              </div>
            </nav>
            <div class="${detailPaneCls} flex-1 min-w-0 overflow-y-auto p-4 sm:p-5">
              ${detailHTML}
            </div>
          </div>
        `;
    if (window.lucide) window.lucide.createIcons();
  }

  function openProfileSettingsModal(section = 'account', pushHist = true) {
    if (!requireAuth('open settings')) return;
    profileSettingsState.section = section || 'account';
    profileSettingsState.mobileSectionOpen = false;
    renderProfileSettingsModal();
    const modal = document.getElementById('profile-settings-modal');
    if (modal) modal.classList.remove('hidden');
    if (pushHist) pushNavHistory();
  }

  async function logoutCurrentUser() {
    if (logoutPending) return;
    logoutPending = true;
    authGeneration++;
    try {
      const deviceToken = loadDeviceAuth()?.deviceToken || '';
      const result = await spiciApi('/api/auth/logout', { method: 'POST', body: { deviceToken } });
      if (result.success !== true) throw new Error();
    } catch {
      showToast('Could not log out. Please try again.', 'error');
      return;
    } finally {
      logoutPending = false;
    }
    clearDeviceAuth();
    clearSpiciUserCache();
    clearTodayFeedCache();
    if (window.SpiciAppOnboarding && typeof window.SpiciAppOnboarding.resetSkipFlag === 'function') {
      window.SpiciAppOnboarding.resetSkipFlag();
    }
    dmDraft = null;
    state.dms = {};
    state.activeDmPartnerId = null;
    lastSnapshotUserId = null;
    state.currentUserId = null;
    state.viewingProfileId = null;
    state.botMessages = [];
    state.activeBotSessionId = null;
    state.botSessions = [];
    state.agentMemory = [];
    state.mode = 'website';
    state.webPage = 'signin';
    saveState();
    showToast('Logged out.');
    renderAll();
    const loginTab = document.getElementById('auth-tab-login');
    if (loginTab) loginTab.click();
  }

  // ---------- GLOBAL CLICK DELEGATION ----------
  document.addEventListener('click', async (e) => {
    const t = e.target;

    if (t.closest('#sidebar-logout-btn, #signin-page-logout-btn')) return logoutCurrentUser();

    document.querySelectorAll('details.comment-options-menu[open]').forEach((d) => {
      if (!d.contains(t)) d.removeAttribute('open');
    });

    const togglePwBtn = t.closest('[data-toggle-pw]');
    if (togglePwBtn) {
      const inp = document.getElementById(togglePwBtn.dataset.togglePw);
      if (inp) {
        const show = inp.type === 'password';
        inp.type = show ? 'text' : 'password';
        togglePwBtn.textContent = show ? 'Hide' : 'Show';
      }
      return;
    }

    const closeBtn = t.closest('[data-close-modal]');
    if (closeBtn) { closeModal(closeBtn.dataset.closeModal); return; }

    const policyBtn = t.closest('[data-open-policy]');
    if (policyBtn) { openPolicyModal(policyBtn.dataset.openPolicy); return; }

    const langBtn = t.closest('[data-lang]');
    if (langBtn) { state.lang = langBtn.dataset.lang; saveState(); renderHeader(); return; }

    const webBtn = t.closest('[data-web-page]');
    if (webBtn) { switchMode('website', webBtn.dataset.webPage); return; }

    const enterRealmBtn = t.closest('[data-enter-realm]');
    if (enterRealmBtn) { enterRealm(enterRealmBtn.dataset.enterRealm, 'feed'); return; }

    const switchRealmBtn = t.closest('[data-switch-realm]');
    if (switchRealmBtn) { enterRealm(switchRealmBtn.dataset.switchRealm); return; }

    const actionBtn = t.closest('[data-action]');
    if (actionBtn) {
      if (actionBtn.dataset.action === 'launch-app') openSpiciAppGateway();
      if (actionBtn.dataset.action === 'open-dashboard') { state.viewingProfileId = null; state.mode = 'app'; state.appViewState = 'workspace'; state.appTab = 'dashboard'; state.dashboardTab = 'posts'; saveState(); pushNavHistory(); renderAll(); }
      return;
    }

    const appTabBtn = t.closest('[data-app-tab]');
    if (appTabBtn) {
      const nextTab = appTabBtn.dataset.appTab;
      if ((nextTab === 'dashboard' || nextTab === 'messages') && !getCurrentUser()) {
        requireAuth(nextTab === 'messages' ? 'open Messages' : 'open Profile');
        return;
      }
      if (spiciVoiceMode && nextTab !== 'bot') stopSpiciVoiceMode();
      state.botAppMenuOpen = false;
      state.mode = 'app';
      state.appViewState = 'workspace';
      state.appTab = nextTab;
      if (state.appTab === 'dashboard') { state.viewingProfileId = null; state.dashboardTab = 'posts'; }
      saveState(); pushNavHistory(); renderAll(); return;
    }

    const blogCatBtn = t.closest('[data-blog-cat]');
    if (blogCatBtn) { state.blogFilter = blogCatBtn.dataset.blogCat; renderBlogs(); return; }

    const openBlogBtn = t.closest('[data-open-blog]');
    if (openBlogBtn) { openBlogModal(openBlogBtn.dataset.openBlog); return; }

    const botStarterBtn = t.closest('[data-bot-starter]');
    if (botStarterBtn) {
      const starterText = botStarterBtn.dataset.botStarter || '';
      const inp = document.getElementById('bot-prompt-input');
      const form = document.getElementById('bot-chat-form');
      if (inp && starterText) {
        botPromptDraft = starterText;
        inp.value = starterText;
        if (form) {
          if (typeof form.requestSubmit === 'function') form.requestSubmit();
          else form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        }
      }
      return;
    }

    const openMemberBtn = t.closest('[data-open-member]');
    if (openMemberBtn) { closeAllAppModals(); openMemberProfile(openMemberBtn.dataset.openMember); return; }

    const openDmWith = t.closest('[data-open-dm-with]');
    if (openDmWith) { openMessagesPage(openDmWith.dataset.openDmWith, true); return; }

    const selectDm = t.closest('[data-select-dm]');
    if (selectDm) {
      state.activeDmPartnerId = selectDm.dataset.selectDm;
      state.messagesMobileChatOpen = true;
      state.mode = 'app';
      state.appViewState = 'workspace';
      state.appTab = 'messages';
      saveState();
      pushNavHistory();
      renderHeader();
      renderMessagesView();
      if (window.lucide) window.lucide.createIcons();
      const chatInp = document.getElementById('messages-chat-input');
      if (chatInp && window.innerWidth >= 1024) chatInp.focus();
      return;
    }
    if (t.closest('#messages-back-to-list-btn')) {
      state.messagesMobileChatOpen = false;
      saveState();
      renderHeader();
      renderMessagesView();
      if (window.lucide) window.lucide.createIcons();
      return;
    }

    const followBtn = t.closest('[data-follow-user]');
    if (followBtn) { toggleFollow(followBtn.dataset.followUser); return; }

    // Clickable #Hashtag Jump
    const jumpTagBtn = t.closest('[data-jump-tag]') || t.closest('[data-search-tag]');
    if (jumpTagBtn) {
      const tag = jumpTagBtn.dataset.jumpTag ?? jumpTagBtn.dataset.searchTag ?? '';
      state.mode = 'app';
      state.appViewState = 'workspace';
      state.appTab = 'search';
      state.searchQuery = tag ? '#' + tag : '';
      const inp = document.getElementById('app-search-input');
      if (inp) inp.value = state.searchQuery;
      closeModal('post-modal');
      saveState();
      pushNavHistory();
      renderAll();
      return;
    }

    const dashTabBtn = t.closest('[data-dash-tab]');
    if (dashTabBtn) { state.dashboardTab = dashTabBtn.dataset.dashTab; pushNavHistory(); renderDashboard(); if (window.lucide) window.lucide.createIcons(); return; }

    // Thoughtful Reactions (Optimistic Instant Update)
    const reactBtn = t.closest('[data-react-post]');
    if (reactBtn) {
      const me = requireAuth('react to posts'); if (!me) return;
      const postId = reactBtn.dataset.reactPost;
      const rType = reactBtn.dataset.reactType;
      const post = state.posts.find((x) => x.id === postId);
      if (!post) return;
      if (!post.reactions) post.reactions = { resonates: [], insightful: [], curious: [] };
      const prevList = [...(post.reactions[rType] || [])];
      const had = prevList.includes(me.id);
      const nextList = had ? prevList.filter((id) => id !== me.id) : [...prevList, me.id];
      post.reactions[rType] = nextList;
      if (rType === 'resonates' && Array.isArray(post.likes)) {
        post.likes = had ? post.likes.filter((id) => id !== me.id) : (post.likes.includes(me.id) ? post.likes : [...post.likes, me.id]);
      }
      const syncLikeBtnDom = (likedNow, countNow) => {
        document.querySelectorAll(`[data-react-post="${CSS.escape(postId)}"][data-react-type="${CSS.escape(rType)}"]`).forEach((btn) => {
          btn.classList.toggle('text-rose-400', likedNow);
          btn.classList.toggle('text-slate-300', !likedNow);
          btn.classList.toggle('hover:text-white', !likedNow);
          const iconEl = btn.querySelector('svg, i');
          if (iconEl) {
            iconEl.classList.toggle('fill-rose-400', likedNow);
            iconEl.classList.toggle('text-rose-400', likedNow);
          }
          const countEl = btn.querySelector('span');
          if (countEl) countEl.textContent = String(countNow);
        });
      };
      syncLikeBtnDom(!had, nextList.length);
      saveState();
      refreshVisibleViewsAfterMutation(postId);
      spiciApi(`/api/posts/${encodeURIComponent(postId)}/react`, { method: 'POST', body: { type: rType } })
        .then((data) => {
          applyServerSnapshot(data.state);
          const updatedPost = state.posts.find((x) => x.id === postId);
          if (updatedPost && updatedPost.reactions && Array.isArray(updatedPost.reactions[rType])) {
            const srvList = updatedPost.reactions[rType];
            const srvLiked = srvList.includes(me.id);
            syncLikeBtnDom(srvLiked, srvList.length);
          }
          saveState();
          refreshVisibleViewsAfterMutation(postId);
          if (window.lucide) window.lucide.createIcons();
        })
        .catch((err) => {
          post.reactions[rType] = prevList;
          syncLikeBtnDom(had, prevList.length);
          saveState();
          refreshVisibleViewsAfterMutation(postId);
          showToast(err.message || 'Could not react.', 'error');
        });
      return;
    }

    const repostPostBtn = t.closest('[data-repost-post]');
    if (repostPostBtn) {
      const me = requireAuth('repost'); if (!me) return;
      const postId = repostPostBtn.dataset.repostPost;
      const post = state.posts.find((x) => x.id === postId);
      if (!post) return;
      if (!Array.isArray(post.repostedBy)) post.repostedBy = [];
      const prevReposted = [...post.repostedBy];
      const had = prevReposted.includes(me.id);
      post.repostedBy = had ? prevReposted.filter((id) => id !== me.id) : [...prevReposted, me.id];
      saveState();
      showToast(had ? 'Removed repost' : 'Reposted!');
      refreshVisibleViewsAfterMutation(postId);
      spiciApi(`/api/posts/${encodeURIComponent(postId)}/repost`, { method: 'POST' })
        .then((data) => {
          applyServerSnapshot(data.state);
          saveState();
          refreshVisibleViewsAfterMutation(postId);
        })
        .catch((err) => {
          post.repostedBy = prevReposted;
          saveState();
          refreshVisibleViewsAfterMutation(postId);
          showToast(err.message || 'Could not repost.', 'error');
        });
      return;
    }

    const focusPostCommentBtn = t.closest('[data-focus-post-comment]');
    if (focusPostCommentBtn) {
      const pid = focusPostCommentBtn.dataset.focusPostComment;
      if (!Array.isArray(state.openCommentPostIds)) state.openCommentPostIds = [];
      const idx = state.openCommentPostIds.indexOf(pid);
      const opening = idx === -1;
      if (opening) state.openCommentPostIds.push(pid);
      else state.openCommentPostIds.splice(idx, 1);
      const form = document.querySelector(`.comment-form[data-comment-post="${CSS.escape(pid)}"]`);
      const wrap = form ? form.closest('.comment-form-wrap') : null;
      if (wrap) wrap.classList.toggle('hidden', !opening);
      const inp = form ? form.querySelector('input') : null;
      if (opening) {
        if (inp) { inp.focus(); inp.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
        else openPostModal(pid);
      }
      return;
    }

    // Plain-English Summary toggle on post
    const sumToggle = t.closest('[data-toggle-summary]');
    if (sumToggle) {
      const el = document.getElementById('summary-box-' + sumToggle.dataset.toggleSummary);
      if (el) el.classList.toggle('hidden');
      return;
    }

    // Edit Post
    const editPostBtn = t.closest('[data-edit-post]');
    if (editPostBtn) {
      const det = editPostBtn.closest('details'); if (det) det.removeAttribute('open');
      const p = state.posts.find((x) => x.id === editPostBtn.dataset.editPost); if (!p) return;
      document.getElementById('edit-post-id').value = p.id;
      document.getElementById('edit-post-text').value = p.text;
      document.getElementById('edit-post-source').value = p.sourceUrl || '';
      document.getElementById('edit-post-modal').classList.remove('hidden');
      return;
    }

    // Report / Mute / Block
    const reportBtn = t.closest('[data-report-post]');
    if (reportBtn) {
      const me = requireAuth('report posts'); if (!me) return;
      try {
        const data = await spiciApi(`/api/posts/${encodeURIComponent(reportBtn.dataset.reportPost)}/report`, { method: 'POST' });
        applyServerSnapshot(data.state);
        saveState(); showToast('Reported to Founder Moderation Panel.'); renderAll();
      } catch (err) { showToast(err.message || 'Failed to report.', 'error'); }
      return;
    }
    const muteBtn = t.closest('[data-mute-user]');
    if (muteBtn) {
      if (!state.mutedUsers.includes(muteBtn.dataset.muteUser)) state.mutedUsers.push(muteBtn.dataset.muteUser);
      saveState(); showToast('User muted — hidden from your feed.'); renderAll(); return;
    }
    const blockBtn = t.closest('[data-block-user]');
    if (blockBtn) {
      if (!state.blockedUsers.includes(blockBtn.dataset.blockUser)) state.blockedUsers.push(blockBtn.dataset.blockUser);
      saveState(); showToast('Account blocked.'); renderAll(); return;
    }

    // Admin actions
    const featureBtn = t.closest('[data-feature-post]');
    if (featureBtn) {
      try {
        const data = await spiciApi('/api/admin/feature-post', { method: 'POST', body: { postId: featureBtn.dataset.featurePost } });
        applyServerSnapshot(data.state); saveState(); showToast('Featured on Home page!'); renderAll();
      } catch (err) { showToast(err.message || 'Failed to feature post.', 'error'); }
      return;
    }
    const adminRem = t.closest('[data-admin-remove-post]');
    if (adminRem) {
      try {
        const data = await spiciApi(`/api/posts/${encodeURIComponent(adminRem.dataset.adminRemovePost)}`, { method: 'DELETE' });
        applyServerSnapshot(data.state); saveState(); showToast('Post removed.'); renderAll();
      } catch (err) { showToast(err.message || 'Failed to remove post.', 'error'); }
      return;
    }
    const adminDis = t.closest('[data-admin-dismiss-report]');
    if (adminDis) {
      try {
        const data = await spiciApi('/api/admin/dismiss-report', { method: 'POST', body: { reportId: adminDis.dataset.adminDismissReport } });
        applyServerSnapshot(data.state); saveState(); showToast('Report dismissed.'); renderAll();
      } catch (err) { showToast(err.message || 'Failed to dismiss report.', 'error'); }
      return;
    }

    // Drafts actions
    const pubDraft = t.closest('[data-publish-draft]');
    if (pubDraft) {
      try {
        const data = await spiciApi(`/api/drafts/${encodeURIComponent(pubDraft.dataset.publishDraft)}/publish`, { method: 'POST' });
        applyServerSnapshot(data.state);
        saveState(); showToast('Draft published to Feed!'); state.appTab = 'feed'; renderAll();
      } catch (err) { showToast(err.message || 'Could not publish draft.', 'error'); }
      return;
    }
    const delDraft = t.closest('[data-delete-draft]');
    if (delDraft) {
      const did = delDraft.dataset.deleteDraft;
      const prevDrafts = [...(state.drafts || [])];
      state.drafts = prevDrafts.filter((d) => d.id !== did);
      saveState(); showToast('Draft deleted'); renderDashboard();
      if (window.lucide) window.lucide.createIcons();
      spiciApi(`/api/drafts/${encodeURIComponent(did)}`, { method: 'DELETE' })
        .then((data) => { applyServerSnapshot(data.state); saveState(); renderDashboard(); if (window.lucide) window.lucide.createIcons(); })
        .catch((err) => { state.drafts = prevDrafts; saveState(); renderDashboard(); showToast(err.message || 'Could not delete draft.', 'error'); });
      return;
    }

    if (t.closest('#clear-safety-lists-btn')) { state.mutedUsers = []; state.blockedUsers = []; saveState(); showToast('Muted & blocked lists cleared.'); renderAll(); const ps = document.getElementById('profile-settings-modal'); if (ps && !ps.classList.contains('hidden')) renderProfileSettingsModal(); return; }
    if (t.closest('#open-delete-account-btn')) { document.getElementById('delete-account-modal').classList.remove('hidden'); return; }

    const savePostBtn = t.closest('[data-save-post]');
    if (savePostBtn) {
      const me = requireAuth('save posts'); if (!me) return;
      const pid = savePostBtn.dataset.savePost;
      const post = state.posts.find((x) => x.id === pid);
      if (!post) return;
      if (!Array.isArray(post.savedBy)) post.savedBy = [];
      const prevSaved = [...post.savedBy];
      const had = prevSaved.includes(me.id);
      post.savedBy = had ? prevSaved.filter((id) => id !== me.id) : [...prevSaved, me.id];
      saveState();
      showToast(!had ? 'Saved to Dashboard' : 'Removed from Saved');
      refreshVisibleViewsAfterMutation(pid);
      spiciApi(`/api/posts/${encodeURIComponent(pid)}/save`, { method: 'POST' })
        .then((data) => {
          applyServerSnapshot(data.state);
          saveState();
          refreshVisibleViewsAfterMutation(pid);
        })
        .catch((err) => {
          post.savedBy = prevSaved;
          saveState();
          refreshVisibleViewsAfterMutation(pid);
          showToast(err.message || 'Failed to save post.', 'error');
        });
      return;
    }

    const votePollBtn = t.closest('[data-vote-daily-poll]');
    if (votePollBtn) {
      const me = requireAuth("vote in today's poll"); if (!me) return;
      const choice = votePollBtn.dataset.voteDailyPoll;
      spiciApi('/api/poll/vote', { method: 'POST', body: { choice } })
        .then((data) => {
          if (data && data.question) {
            dailyPollState = data;
            if (state.appTab === 'notifications') renderNotificationsView();
            else renderFeed();
            if (window.lucide) window.lucide.createIcons();
          }
        })
        .catch((err) => showToast(err.message || 'Could not record vote.', 'error'));
      return;
    }

    const toggleQuizBtn = t.closest('[data-toggle-daily-quiz]');
    if (toggleQuizBtn) {
      dailyPollExpanded = !dailyPollExpanded;
      if (state.appTab === 'notifications') renderNotificationsView();
      else renderFeed();
      if (window.lucide) window.lucide.createIcons();
      return;
    }

    const publishBotBtn = t.closest('[data-publish-bot-msg]');
    if (publishBotBtn) {
      const me = requireAuth("publish to Today's Feed"); if (!me) return;
      const idx = Number(publishBotBtn.dataset.publishBotMsg);
      const m = (state.botMessages || [])[idx];
      if (!m || !m.text) return;
      const cleanBody = formatSpiciTextForExport(m.text).replace(/^Namaste🙏?\s+/i, '').trim();
      const postText = `${cleanBody}\n\n— via Spici AI`;
      const targetRealm = m.suggestedRealm
        ? (m.suggestedRealm === 'science' ? 'science' : 'spirituality')
        : (/\b(science|neuroscience|physics|quantum|cosmos|brain|neuron|habit|relativity|entropy|biology|chemistry)\b/i.test(cleanBody) ? 'science' : 'spirituality');
      const targetTopic = m.suggestedTopic || (targetRealm === 'science' ? 'Science' : 'Spirituality');
      const targetCat = targetRealm === 'science' ? 'Science' : 'Spirituality';
      spiciApi('/api/posts', {
        method: 'POST',
        body: {
          category: targetCat,
          realm: targetRealm,
          topic: targetTopic,
          mood: 'Inspired',
          text: postText,
          plainSummary: cleanBody.slice(0, 140),
          skipAiAutoReply: true
        }
      }).then((data) => {
        if (data && data.state) applyServerSnapshot(data.state);
        state.activeRealm = targetCat;
        state.activeTopicFilter = targetTopic;
        saveState();
        renderAll();
        showToast(`Published to ${targetCat} (${targetTopic})!`);
      }).catch((err) => showToast(err.message || 'Could not publish post.', 'error'));
      return;
    }

    const filterTopicBtn = t.closest('[data-filter-topic]');
    if (filterTopicBtn) {
      state.activeTopicFilter = filterTopicBtn.dataset.filterTopic || 'All';
      renderFeed();
      if (window.lucide) window.lucide.createIcons();
      return;
    }

    const composerTopicBtn = t.closest('[data-composer-topic]');
    if (composerTopicBtn) {
      const picked = composerTopicBtn.dataset.composerTopic || '';
      composerSelectedTopic = composerSelectedTopic === picked ? '' : picked;
      const catSel = document.getElementById('post-category-input');
      if (catSel && composerSelectedTopic) {
        const derivedRealm = deriveRealmFromTopic(composerSelectedTopic, catSel.value);
        const targetCat = derivedRealm === 'science' ? 'Science' : 'Spirituality';
        catSel.value = targetCat;
        const srcWrap = document.getElementById('post-source-wrap');
        if (srcWrap) srcWrap.classList.toggle('hidden', targetCat !== 'Science');
      }
      document.querySelectorAll('.composer-topic-pill').forEach((btn) => {
        const active = btn.dataset.composerTopic === composerSelectedTopic;
        btn.className = 'composer-topic-pill shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ' + (
          active ? 'bg-amber-400 text-slate-950 border border-amber-400' : 'border border-white/15 text-slate-300 hover:border-amber-400/50'
        );
      });
      return;
    }

    const copyInviteBtn = t.closest('[data-copy-invite-link]');
    if (copyInviteBtn) {
      const uname = copyInviteBtn.dataset.copyInviteLink || '';
      const inviteUrl = `${window.location.origin}/?ref=${encodeURIComponent(uname)}&invite=1`;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(inviteUrl).then(() => showToast('Invite link copied!')).catch(() => showToast(inviteUrl));
      } else {
        showToast(inviteUrl);
      }
      return;
    }

    const shareDailyPromptBtn = t.closest('[data-share-daily-prompt]');
    if (shareDailyPromptBtn) {
      const me = requireAuth('share your reflection'); if (!me) return;
      openCreatePostModal(`#DailyReflection ${getTodaysDailyPrompt()}\n\n`);
      return;
    }

    const sharePostBtn = t.closest('[data-share-post]');
    if (sharePostBtn) {
      const p = state.posts.find((x) => x.id === sharePostBtn.dataset.sharePost);
      if (p) {
        const author = getUserById(p.authorId);
        generateAndShareQuoteCard({
          text: p.text,
          authorLabel: author ? `@${author.username}` : '@spici',
          url: buildShareUrl('/qa/' + encodeURIComponent(p.id))
        });
      }
      return;
    }

    const pinPostBtn = t.closest('[data-pin-post]');
    if (pinPostBtn) {
      const me = requireAuth('pin posts'); if (!me) return;
      const det = pinPostBtn.closest('details'); if (det) det.removeAttribute('open');
      const pid = pinPostBtn.dataset.pinPost;
      const post = state.posts.find((x) => x.id === pid);
      const prevPinned = post ? Boolean(post.pinned) : false;
      if (post) { post.pinned = !prevPinned; post.pinnedAt = post.pinned ? Date.now() : 0; }
      saveState();
      refreshVisibleViewsAfterMutation(pid);
      spiciApi(`/api/posts/${encodeURIComponent(pid)}/pin`, { method: 'POST' })
        .then((data) => {
          applyServerSnapshot(data.state); saveState();
          showToast(data.pinned ? 'Pinned post to top of Profile!' : 'Unpinned post from Profile');
          refreshVisibleViewsAfterMutation(pid);
        })
        .catch((err) => {
          if (post) { post.pinned = prevPinned; }
          saveState();
          refreshVisibleViewsAfterMutation(pid);
          showToast(err.message || 'Could not update pin status.', 'error');
        });
      return;
    }

    const archivePostBtn = t.closest('[data-archive-post]');
    if (archivePostBtn) {
      const det = archivePostBtn.closest('details'); if (det) det.removeAttribute('open');
      const pid = archivePostBtn.dataset.archivePost;
      const post = state.posts.find((x) => x.id === pid);
      const prevArchived = post ? Boolean(post.archived) : false;
      if (post) { post.archived = !prevArchived; if (post.archived) post.pinned = false; }
      saveState();
      showToast(post && post.archived ? 'Post archived to your Profile!' : 'Post unarchived and restored!');
      refreshVisibleViewsAfterMutation(pid);
      spiciApi(`/api/posts/${encodeURIComponent(pid)}/archive`, { method: 'POST' })
        .then((data) => {
          applyServerSnapshot(data.state); saveState();
          refreshVisibleViewsAfterMutation(pid);
        })
        .catch((err) => {
          if (post) post.archived = prevArchived;
          saveState();
          refreshVisibleViewsAfterMutation(pid);
          showToast(err.message || 'Failed to update archive status.', 'error');
        });
      return;
    }

    const delPostBtn = t.closest('[data-delete-post]');
    if (delPostBtn) {
      const det = delPostBtn.closest('details'); if (det) det.removeAttribute('open');
      const pid = delPostBtn.dataset.deletePost;
      const prevPosts = [...(state.posts || [])];
      state.posts = prevPosts.filter((x) => x.id !== pid);
      saveState();
      closeModal('post-modal');
      showToast('Post deleted');
      refreshVisibleViewsAfterMutation();
      spiciApi(`/api/posts/${encodeURIComponent(pid)}`, { method: 'DELETE' })
        .then((data) => {
          applyServerSnapshot(data.state); saveState();
          refreshVisibleViewsAfterMutation();
        })
        .catch((err) => {
          state.posts = prevPosts;
          saveState();
          refreshVisibleViewsAfterMutation();
          showToast(err.message || 'Failed to delete post.', 'error');
        });
      return;
    }

    const openVideoViewerBtn = t.closest('[data-open-video-viewer]');
    if (openVideoViewerBtn) {
      openFeedVideoViewer(openVideoViewerBtn.dataset.openVideoViewer);
      return;
    }

    const openProfilePostBtn = t.closest('[data-open-profile-post]');
    if (openProfilePostBtn) {
      openProfilePostSequence(
        openProfilePostBtn.dataset.openProfilePost,
        openProfilePostBtn.dataset.profileUid,
        openProfilePostBtn.dataset.profileList || 'posts'
      );
      return;
    }

    const openPostBtn = t.closest('[data-open-post]');
    if (openPostBtn) { openPostModal(openPostBtn.dataset.openPost); return; }

    const likeCommentBtn = t.closest('[data-like-comment]');
    if (likeCommentBtn) {
      const me = requireAuth('like comments'); if (!me) return;
      const cid = likeCommentBtn.dataset.likeComment;
      const replyId = likeCommentBtn.dataset.replyId || '';
      const targetType = likeCommentBtn.dataset.commentTargetType;
      const targetId = likeCommentBtn.dataset.commentTargetId;
      const list = targetType === 'reel' ? (state.reels || []) : (state.posts || []);
      const item = list.find((x) => x.id === targetId);
      if (!item) return;
      const comment = (item.comments || []).find((c) => c && c.id === cid);
      if (!comment) return;
      let targetObj = comment;
      if (replyId) {
        targetObj = (comment.replies || []).find((r) => r && r.id === replyId);
        if (!targetObj) return;
      }
      const prevLikes = Array.isArray(targetObj.likes) ? [...targetObj.likes] : [];
      const had = prevLikes.includes(me.id);
      targetObj.likes = had ? prevLikes.filter((id) => id !== me.id) : [...prevLikes, me.id];
      saveState();
      refreshVisibleViewsAfterMutation(targetType === 'post' ? targetId : '', targetType === 'reel' ? targetId : '');
      const url = targetType === 'reel'
        ? `/api/reels/${encodeURIComponent(targetId)}/comments/${encodeURIComponent(cid)}/like`
        : `/api/posts/${encodeURIComponent(targetId)}/comments/${encodeURIComponent(cid)}/like`;
      spiciApi(url, { method: 'POST', body: { replyId } })
        .then((data) => {
          applyServerSnapshot(data.state);
          saveState();
          refreshVisibleViewsAfterMutation(targetType === 'post' ? targetId : '', targetType === 'reel' ? targetId : '');
        })
        .catch((err) => {
          targetObj.likes = prevLikes;
          saveState();
          refreshVisibleViewsAfterMutation(targetType === 'post' ? targetId : '', targetType === 'reel' ? targetId : '');
          showToast(err.message || 'Could not like comment.', 'error');
        });
      return;
    }

    const replyCommentBtn = t.closest('[data-reply-comment]');
    if (replyCommentBtn) {
      const me = requireAuth('reply to comments'); if (!me) return;
      const cid = replyCommentBtn.dataset.replyComment;
      const uname = replyCommentBtn.dataset.replyUsername || 'member';
      const targetType = replyCommentBtn.dataset.commentTargetType;
      const targetId = replyCommentBtn.dataset.commentTargetId;
      setReplyTarget(targetType, targetId, cid, uname);
      refreshVisibleViewsAfterMutation(targetType === 'post' ? targetId : '', targetType === 'reel' ? targetId : '');
      setTimeout(() => {
        const inp = targetType === 'reel'
          ? document.getElementById('reel-comments-modal-input')
          : (document.querySelector(`#profile-feed-modal:not(.hidden) .comment-form[data-comment-post="${CSS.escape(targetId)}"] input`)
            || document.querySelector(`#post-modal:not(.hidden) .comment-form[data-comment-post="${CSS.escape(targetId)}"] input`)
            || document.querySelector(`.comment-form[data-comment-post="${CSS.escape(targetId)}"] input`));
        if (inp) { inp.focus(); inp.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
      }, 20);
      return;
    }

    const cancelReplyBtn = t.closest('[data-cancel-reply]');
    if (cancelReplyBtn) {
      const [targetType, targetId] = String(cancelReplyBtn.dataset.cancelReply || '').split(':');
      if (targetType && targetId) {
        clearReplyTarget(targetType, targetId);
        refreshVisibleViewsAfterMutation(targetType === 'post' ? targetId : '', targetType === 'reel' ? targetId : '');
      }
      return;
    }

    const delCommentBtn = t.closest('[data-delete-comment]');
    if (delCommentBtn) {
      const me = requireAuth('delete comments'); if (!me) return;
      const cid = delCommentBtn.dataset.deleteComment;
      const replyId = delCommentBtn.dataset.replyId || '';
      const targetType = delCommentBtn.dataset.commentTargetType;
      const targetId = delCommentBtn.dataset.commentTargetId;
      const routeMap = {
        post: `/api/posts/${encodeURIComponent(targetId)}/comments/${encodeURIComponent(cid)}${replyId ? `?replyId=${encodeURIComponent(replyId)}` : ''}`,
        reel: `/api/reels/${encodeURIComponent(targetId)}/comments/${encodeURIComponent(cid)}${replyId ? `?replyId=${encodeURIComponent(replyId)}` : ''}`
      };
      const url = routeMap[targetType];
      if (!url) return;
      const list = targetType === 'reel' ? (state.reels || []) : (state.posts || []);
      const item = list.find((x) => x.id === targetId);
      const prevComments = item ? structuredClone(item.comments || []) : null;
      if (item) {
        if (replyId) {
          const parentC = (item.comments || []).find((c) => c && c.id === cid);
          if (parentC && Array.isArray(parentC.replies)) {
            parentC.replies = parentC.replies.filter((r) => r && r.id !== replyId);
          }
        } else {
          item.comments = (item.comments || []).filter((c) => c && c.id !== cid);
        }
      }
      saveState();
      showToast(replyId ? 'Reply deleted' : 'Comment deleted');
      refreshVisibleViewsAfterMutation(targetType === 'post' ? targetId : '', targetType === 'reel' ? targetId : '');
      spiciApi(url, { method: 'DELETE' })
        .then((data) => {
          applyServerSnapshot(data.state);
          saveState();
          refreshVisibleViewsAfterMutation(targetType === 'post' ? targetId : '', targetType === 'reel' ? targetId : '');
        })
        .catch((err) => {
          if (item && prevComments) item.comments = prevComments;
          saveState();
          refreshVisibleViewsAfterMutation(targetType === 'post' ? targetId : '', targetType === 'reel' ? targetId : '');
          showToast(err.message || 'Could not delete comment.', 'error');
        });
      return;
    }
    const copyCommentBtn = t.closest('[data-copy-comment-text]');
    if (copyCommentBtn) {
      copyTextSafe(copyCommentBtn.dataset.copyCommentText || '');
      const det = copyCommentBtn.closest('details.comment-options-menu');
      if (det) det.removeAttribute('open');
      showToast('Comment copied!');
      return;
    }

    const pinReelBtn = t.closest('[data-pin-reel]');
    if (pinReelBtn) {
      const me = requireAuth('pin reels'); if (!me) return;
      const rid = pinReelBtn.dataset.pinReel;
      try {
        const data = await spiciApi(`/api/reels/${encodeURIComponent(rid)}/pin`, { method: 'POST' });
        applyServerSnapshot(data.state); saveState();
        showToast(data.pinned ? 'Pinned reel to top of Profile!' : 'Unpinned reel from Profile');
        if (state.appTab === 'reels') { renderReels(false); if (window.lucide) window.lucide.createIcons(); }
        else renderAll();
      } catch (err) { showToast(err.message || 'Could not update pin status.', 'error'); }
      return;
    }

    const stepReelBtn = t.closest('[data-step-reel]');
    if (stepReelBtn) {
      stepReelIndex(Number(stepReelBtn.dataset.stepReel || 1));
      return;
    }

    const likeReelBtn = t.closest('[data-like-reel]');
    if (likeReelBtn) {
      const me = requireAuth('like reels'); if (!me) return;
      const rid = likeReelBtn.dataset.likeReel;
      const reel = (state.reels || []).find((r) => r.id === rid);
      if (!reel) return;
      if (!Array.isArray(reel.likes)) reel.likes = [];
      const prevLikes = [...reel.likes];
      const had = prevLikes.includes(me.id);
      reel.likes = had ? prevLikes.filter((id) => id !== me.id) : [...prevLikes, me.id];
      saveState();
      renderReels(true);
      if (window.lucide) window.lucide.createIcons();
      spiciApi(`/api/reels/${encodeURIComponent(rid)}/like`, { method: 'POST' })
        .then((data) => {
          applyServerSnapshot(data.state);
          saveState(); renderReels(true); if (window.lucide) window.lucide.createIcons();
        })
        .catch((err) => {
          reel.likes = prevLikes;
          saveState(); renderReels(true);
          showToast(err.message || 'Failed to like reel.', 'error');
        });
      return;
    }
    const repostReelBtn = t.closest('[data-repost-reel]');
    if (repostReelBtn) {
      const me = requireAuth('repost reels'); if (!me) return;
      const rid = repostReelBtn.dataset.repostReel;
      const reel = (state.reels || []).find((r) => r.id === rid);
      if (!reel) return;
      if (!Array.isArray(reel.repostedBy)) reel.repostedBy = [];
      const prevReposted = [...reel.repostedBy];
      const had = prevReposted.includes(me.id);
      reel.repostedBy = had ? prevReposted.filter((id) => id !== me.id) : [...prevReposted, me.id];
      saveState();
      showToast(had ? 'Removed repost' : 'Reel reposted!');
      renderReels(true);
      if (window.lucide) window.lucide.createIcons();
      spiciApi(`/api/reels/${encodeURIComponent(rid)}/repost`, { method: 'POST' })
        .then((data) => {
          applyServerSnapshot(data.state);
          saveState(); renderReels(true); if (window.lucide) window.lucide.createIcons();
        })
        .catch((err) => {
          reel.repostedBy = prevReposted;
          saveState(); renderReels(true);
          showToast(err.message || 'Failed to repost reel.', 'error');
        });
      return;
    }
    const openReelCommentsBtn = t.closest('[data-open-reel-comments]');
    if (openReelCommentsBtn) {
      openReelCommentsModal(openReelCommentsBtn.dataset.openReelComments);
      pushNavHistory();
      return;
    }
    const shareReelBtn = t.closest('[data-share-reel]');
    if (shareReelBtn) {
      shareOrCopyLink({
        title: 'Spici Reel',
        url: buildShareUrl('/reel/' + encodeURIComponent(shareReelBtn.dataset.shareReel)),
        toastMsg: 'Reel share link copied!'
      });
      return;
    }
    const saveReelBtn = t.closest('[data-save-reel]');
    if (saveReelBtn) {
      const me = requireAuth('save reels'); if (!me) return;
      const rid = saveReelBtn.dataset.saveReel;
      const reel = (state.reels || []).find((r) => r.id === rid);
      if (!reel) return;
      if (!Array.isArray(reel.savedBy)) reel.savedBy = [];
      const prevSaved = [...reel.savedBy];
      const had = prevSaved.includes(me.id);
      reel.savedBy = had ? prevSaved.filter((id) => id !== me.id) : [...prevSaved, me.id];
      saveState();
      showToast(!had ? 'Reel saved!' : 'Removed from Saved');
      renderReels(true);
      if (window.lucide) window.lucide.createIcons();
      spiciApi(`/api/reels/${encodeURIComponent(rid)}/save`, { method: 'POST' })
        .then((data) => {
          applyServerSnapshot(data.state);
          saveState();
          renderReels(true);
          if (window.lucide) window.lucide.createIcons();
        })
        .catch((err) => {
          reel.savedBy = prevSaved;
          saveState(); renderReels(true);
          showToast(err.message || 'Failed to save reel.', 'error');
        });
      return;
    }
    const editReelBtn = t.closest('[data-edit-reel]');
    if (editReelBtn) {
      const r = (state.reels || []).find((x) => x.id === editReelBtn.dataset.editReel);
      if (!r) return;
      const idEl = document.getElementById('edit-reel-id');
      const titleEl = document.getElementById('edit-reel-title');
      const capEl = document.getElementById('edit-reel-caption');
      const realmEl = document.getElementById('edit-reel-realm');
      const credEl = document.getElementById('edit-reel-credit');
      if (idEl) idEl.value = r.id;
      if (titleEl) titleEl.value = r.title || '';
      if (capEl) capEl.value = r.caption || '';
      if (realmEl) realmEl.value = r.realm === 'Science' ? 'Science' : 'Spirituality';
      if (credEl) credEl.value = r.credit || '';
      const modalEl = document.getElementById('edit-reel-modal');
      if (modalEl) modalEl.classList.remove('hidden');
      pushNavHistory();
      return;
    }
    const delReelBtn = t.closest('[data-delete-reel]');
    if (delReelBtn) {
      const rid = delReelBtn.dataset.deleteReel;
      const prevReels = [...(state.reels || [])];
      state.reels = prevReels.filter((r) => r.id !== rid);
      saveState();
      showToast('Reel deleted');
      refreshVisibleViewsAfterMutation();
      spiciApi(`/api/reels/${encodeURIComponent(rid)}`, { method: 'DELETE' })
        .then((data) => {
          applyServerSnapshot(data.state);
          saveState();
          refreshVisibleViewsAfterMutation();
        })
        .catch((err) => {
          state.reels = prevReels;
          saveState();
          refreshVisibleViewsAfterMutation();
          showToast(err.message || 'Failed to delete reel.', 'error');
        });
      return;
    }
    const followListBtn = t.closest('[data-open-follow-list]');
    if (followListBtn) {
      const uid = followListBtn.dataset.profileUid || (getCurrentUser() && getCurrentUser().id);
      if (uid) { openFollowListModal(uid, followListBtn.dataset.openFollowList); pushNavHistory(); }
      return;
    }
    const followModalKindBtn = t.closest('[data-follow-modal-kind]');
    if (followModalKindBtn) {
      activeFollowListState.kind = followModalKindBtn.dataset.followModalKind === 'following' ? 'following' : 'followers';
      renderFollowListModalBody();
      return;
    }

    if (t.closest('#open-edit-profile-btn')) {
      const me = getCurrentUser(); if (!me) return;
      document.getElementById('edit-name').value = me.name || '';
      const eu = document.getElementById('edit-username');
      const euHint = document.getElementById('edit-username-hint');
      if (eu) {
        eu.value = me.username || '';
        const COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000;
        let daysLeft = 0;
        if (me.username_changed_at) {
          const rawStr = String(me.username_changed_at).trim();
          const isoStr = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(rawStr) ? rawStr.replace(' ', 'T') + 'Z' : rawStr;
          const ts = Date.parse(isoStr);
          if (Number.isFinite(ts)) {
            const elapsed = Date.now() - ts;
            if (elapsed < COOLDOWN_MS) {
              daysLeft = Math.max(1, Math.ceil((COOLDOWN_MS - elapsed) / (24 * 60 * 60 * 1000)));
            }
          }
        }
        if (daysLeft > 0) {
          eu.disabled = true;
          if (euHint) euHint.textContent = `You can change your username again in ${daysLeft} day(s).`;
        } else {
          eu.disabled = false;
          if (euHint) euHint.textContent = 'Letters, numbers, underscores (3\u201330 chars). Can be changed once every 14 days.';
        }
      }
      document.getElementById('edit-focus').value = me.focus || '';
      document.getElementById('edit-bio').value = me.bio || '';
      const eg = document.getElementById('edit-gender');
      const egCustom = document.getElementById('edit-pronouns-custom');
      if (eg) {
        const presetPronouns = ['He/Him', 'She/Her', 'They/Them'];
        if (!me.gender) {
          eg.value = '';
          if (egCustom) egCustom.value = '';
        } else if (presetPronouns.includes(me.gender)) {
          eg.value = me.gender;
          if (egCustom) egCustom.value = '';
        } else {
          eg.value = 'Custom';
          if (egCustom) egCustom.value = me.gender;
        }
        if (typeof syncEditPronounsField === 'function') syncEditPronounsField(false);
      }
      const ee = document.getElementById('edit-education'); if (ee) ee.value = me.education || '';
      const ec = document.getElementById('edit-country'); if (ec) ec.value = me.country || 'India';
      const eci = document.getElementById('edit-city'); if (eci) eci.value = me.city || '';
      if (editPhotoPicker) {
        editPhotoPicker.setPhoto(me.avatarUrl || '', me.name || 'Profile photo');
        editPhotoPicker.closeMenu();
      }
      document.getElementById('edit-profile-modal').classList.remove('hidden');
      pushNavHistory();
      if (window.lucide) window.lucide.createIcons();
      return;
    }
    if (t.closest('#open-create-menu-btn') || t.closest('[data-open-create-menu]')) {
      if (!requireAuth('create content')) return;
      openCreatePostModal();
      pushNavHistory();
      if (window.lucide) window.lucide.createIcons();
      return;
    }
    if (t.closest('#profile-back-btn')) {
      state.viewingProfileId = null;
      state.appTab = 'feed';
      saveState();
      pushNavHistory();
      renderAll();
      return;
    }
    if (t.closest('#share-profile-btn')) {
      const target = (state.viewingProfileId && getUserById(state.viewingProfileId)) || getCurrentUser();
      if (!target) return;
      shareOrCopyLink({
        title: '@' + target.username + ' · Spici',
        url: buildShareUrl('/@' + encodeURIComponent(target.username)),
        toastMsg: `Profile link copied (@${target.username})!`
      });
      return;
    }
    const openReelBtn = t.closest('[data-open-reel]');
    if (openReelBtn) {
      const rid = openReelBtn.dataset.openReel;
      const pool = getReelsPool();
      const idx = pool.findIndex((r) => r.id === rid);
      if (idx >= 0) state.currentReelIndex = idx;
      state.mode = 'app';
      state.appViewState = 'workspace';
      state.appTab = 'reels';
      saveState();
      pushNavHistory('#/reel/' + encodeURIComponent(rid));
      renderAll();
      return;
    }

    // Spici Bot delegated controls
    if (t.closest('#bot-sidebar-toggle-btn')) { state.botSidebarCollapsed = !state.botSidebarCollapsed; state.botHistoryOpen = false; saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return; }
    if (t.closest('#bot-mobile-sidebar-btn')) {
      if (window.innerWidth >= 768) { state.botSidebarCollapsed = false; } else { state.botHistoryOpen = !state.botHistoryOpen; }
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    if (t.closest('#bot-sidebar-backdrop')) { state.botHistoryOpen = false; saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return; }
    if (t.closest('#bot-sidebar-search-toggle-btn')) {
      state.botHistorySearchOpen = !state.botHistorySearchOpen;
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
      const sEl = document.getElementById('bot-history-search'); if (sEl) sEl.focus();
      return;
    }
    if (t.closest('#bot-open-library-btn') || t.closest('#bot-tab-library-btn') || t.closest('#bot-right-panel-btn')) {
      const isToggleRight = Boolean(t.closest('#bot-right-panel-btn'));
      state.botPanelOpen = isToggleRight ? !(state.botPanelOpen && state.botRightTab === 'library') : true;
      state.botRightTab = 'library';
      state.botProjectViewOpen = false;
      state.botHistoryOpen = false;
      state.botProfileMenuOpen = false;
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    if (t.closest('#bot-open-workspace-btn') || t.closest('#bot-tab-workspace-btn')) {
      state.botPanelOpen = true;
      state.botRightTab = 'workspace';
      state.botProjectViewOpen = false;
      state.botHistoryOpen = false;
      state.botProfileMenuOpen = false;
      bootstrapGrokBotWorkspace(true);
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    if (t.closest('#bot-open-roster-btn') || t.closest('#bot-tab-roster-btn')) {
      state.botPanelOpen = true;
      state.botRightTab = 'roster';
      state.botProjectViewOpen = false;
      state.botHistoryOpen = false;
      state.botProfileMenuOpen = false;
      bootstrapGrokBotWorkspace(true);
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    if (t.closest('#bot-tab-activity-btn') || t.closest('#bot-activity-refresh-btn')) {
      state.botPanelOpen = true;
      state.botRightTab = 'activity';
      state.botProjectViewOpen = false;
      state.botHistoryOpen = false;
      state.botProfileMenuOpen = false;
      if (getCurrentUser()) {
        spiciApi('/api/agent/logs?limit=50').then((d) => {
          if (Array.isArray(d.logs)) state.agentLogs = d.logs;
          saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
        }).catch(() => { });
      }
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    if (t.closest('#pi-load-btn')) {
      if (getCurrentUser()) {
        spiciApi('/api/account/preferences').then((d) => {
          if (d.preferences) state.personalIntel = d.preferences;
          saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
          showToast('Personal Intelligence Profile loaded');
        }).catch((err) => showToast(err.message || 'Failed to load profile', 'error'));
      }
      return;
    }
    if (t.closest('#pi-save-btn')) {
      if (!getCurrentUser()) { showToast('Please sign in first.', 'error'); return; }
      const consentEl = document.getElementById('pi-consent-checkbox');
      const consentGranted = Boolean(consentEl && consentEl.checked);
      const getVal = (k) => {
        const el = document.getElementById(`pi-field-${k}`);
        return el ? el.value.trim() : '';
      };
      const body = {
        language: getVal('language') || 'en',
        prefs: {
          consentGranted,
          communicationStyle: getVal('communicationStyle'),
          explanationDepth: getVal('explanationDepth'),
          reasoningPrinciples: getVal('reasoningPrinciples'),
          interests: getVal('interests'),
          goals: getVal('goals'),
          values: getVal('values'),
          preferredSources: getVal('preferredSources')
        }
      };
      spiciApi('/api/account/preferences', { method: 'PUT', body }).then((d) => {
        if (d.preferences) state.personalIntel = d.preferences;
        saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
        showToast('Personal Intelligence Profile saved');
      }).catch((err) => showToast(err.message || 'Consent required to save preferences', 'error'));
      return;
    }
    const delPiBtn = t.closest('[data-del-pi-key]');
    if (delPiBtn) {
      const key = delPiBtn.dataset.delPiKey;
      if (getCurrentUser() && key) {
        spiciApi(`/api/account/preferences/${encodeURIComponent(key)}`, { method: 'DELETE' }).then((d) => {
          if (d.preferences) state.personalIntel = d.preferences;
          saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
          showToast(key === 'all' ? 'Personal Intelligence Profile cleared' : 'Preference deleted');
        }).catch((err) => showToast(err.message || 'Delete failed', 'error'));
      }
      return;
    }
    if (t.closest('#bot-open-routines-shortcut-btn')) {
      state.botHistoryOpen = false;
      state.botSettingsOpen = true;
      state.botSettingsTab = 'automation';
      bootstrapGrokBotWorkspace(true);
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    const pickBotBtn = t.closest('[data-pick-bot]');
    if (pickBotBtn) {
      state.activeBotId = pickBotBtn.dataset.pickBot || 'coordinator';
      state.botPanelOpen = false;
      saveState(); showToast(`Active teammate: @${state.activeBotId}`); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    const delBotBtn = t.closest('[data-delete-bot]');
    if (delBotBtn) {
      const bid = delBotBtn.dataset.deleteBot;
      if (getCurrentUser() && bid) {
        try {
          const d = await spiciApi(`/api/agent/bots/${encodeURIComponent(bid)}`, { method: 'DELETE' });
          if (Array.isArray(d.bots)) state.botRoster = d.bots;
          saveState(); showToast('Custom teammate removed'); renderBotView(); if (window.lucide) window.lucide.createIcons();
        } catch (err) { showToast(err.message || 'Could not remove bot', 'error'); }
      }
      return;
    }
    if (t.closest('#bot-roster-add-toggle-btn')) {
      state.botRosterAddingOpen = !state.botRosterAddingOpen;
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    if (t.closest('#bot-ws-new-toggle-btn')) {
      state.botWorkspaceNewOpen = !state.botWorkspaceNewOpen;
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    if (t.closest('#bot-ws-preview-close-btn')) {
      state.botWorkspacePreview = null;
      renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    if (t.closest('#bot-ws-preview-download-btn') && state.botWorkspacePreview) {
      const fp = state.botWorkspacePreview.filePath || 'document.md';
      const ext = fp.includes('.') ? fp.split('.').pop().toLowerCase() : 'md';
      downloadGeneratedDocument({ title: fp.split('/').pop(), filePath: fp, downloadName: fp.split('/').pop(), format: ext, content: state.botWorkspacePreview.content });
      return;
    }
    if (t.closest('#bot-ws-preview-pdf-btn') && state.botWorkspacePreview) {
      const fp = state.botWorkspacePreview.filePath || 'document.md';
      openDocumentPrintView({ title: fp.split('/').pop(), filePath: fp, content: state.botWorkspacePreview.content });
      return;
    }
    const dlWsBtn = t.closest('[data-download-ws-file]');
    if (dlWsBtn) {
      const fp = dlWsBtn.dataset.downloadWsFile;
      if (getCurrentUser() && fp) {
        try {
          const d = await spiciApi(`/api/agent/workspace/file?path=${encodeURIComponent(fp)}`);
          const ext = fp.includes('.') ? fp.split('.').pop().toLowerCase() : 'md';
          downloadGeneratedDocument({ title: fp.split('/').pop(), filePath: fp, downloadName: fp.split('/').pop(), format: ext, content: d.content });
        } catch (err) { showToast(err.message || 'Could not download file', 'error'); }
      }
      return;
    }
    const toggleDocBtn = t.closest('[data-toggle-doc-preview]');
    if (toggleDocBtn) {
      const dk = toggleDocBtn.dataset.toggleDocPreview || '';
      activeDocPreviewKey = activeDocPreviewKey === dk ? '' : dk;
      renderBotView(); if (window.lucide) window.lucide.createIcons();
      return;
    }
    const dlMsgDocBtn = t.closest('[data-download-msg-doc]');
    if (dlMsgDocBtn) {
      const mIdx = Number(dlMsgDocBtn.dataset.downloadMsgDoc);
      const dIdx = Number(dlMsgDocBtn.dataset.docIdx || 0);
      const fmt = dlMsgDocBtn.dataset.docFormat || '';
      const msgObj = state.botMessages && state.botMessages[mIdx];
      const docObj = msgObj && Array.isArray(msgObj.documents) ? msgObj.documents[dIdx] : null;
      if (docObj) downloadGeneratedDocument(docObj, fmt);
      return;
    }
    const dlMsgImgBtn = t.closest('[data-download-msg-img]');
    if (dlMsgImgBtn) {
      const mIdx = Number(dlMsgImgBtn.dataset.downloadMsgImg);
      const iIdx = Number(dlMsgImgBtn.dataset.imgIdx || 0);
      const msgObj = state.botMessages && state.botMessages[mIdx];
      const imgObj = msgObj && Array.isArray(msgObj.images) ? msgObj.images[iIdx] : null;
      if (imgObj) downloadGeneratedImage(imgObj);
      return;
    }
    const openWsBtn = t.closest('[data-open-ws-file]');
    if (openWsBtn) {
      const fp = openWsBtn.dataset.openWsFile;
      if (getCurrentUser() && fp) {
        try {
          const d = await spiciApi(`/api/agent/workspace/file?path=${encodeURIComponent(fp)}`);
          state.botWorkspacePreview = { filePath: d.filePath, content: d.content };
          renderBotView(); if (window.lucide) window.lucide.createIcons();
        } catch (err) { showToast(err.message || 'Could not open file', 'error'); }
      }
      return;
    }
    const delWsBtn = t.closest('[data-delete-ws-file]');
    if (delWsBtn) {
      const fp = delWsBtn.dataset.deleteWsFile;
      if (getCurrentUser() && fp) {
        try {
          const d = await spiciApi(`/api/agent/workspace/file?path=${encodeURIComponent(fp)}`, { method: 'DELETE' });
          if (Array.isArray(d.workspaceFiles)) state.botWorkspaceFiles = d.workspaceFiles;
          if (state.botWorkspacePreview && state.botWorkspacePreview.filePath === fp) state.botWorkspacePreview = null;
          saveState(); showToast(`Deleted ${fp}`); renderBotView(); if (window.lucide) window.lucide.createIcons();
        } catch (err) { showToast(err.message || 'Could not delete file', 'error'); }
      }
      return;
    }
    const pickSlashBtn = t.closest('[data-pick-slash-skill]');
    if (pickSlashBtn) {
      const cmd = pickSlashBtn.dataset.pickSlashSkill || '';
      botPromptDraft = cmd + ' ';
      renderBotView(); if (window.lucide) window.lucide.createIcons();
      const inpEl = document.getElementById('bot-prompt-input');
      if (inpEl) { inpEl.value = botPromptDraft; inpEl.focus(); }
      syncBotComposerActionButtons();
      return;
    }
    const approveBtn = t.closest('[data-approve-action]');
    if (approveBtn) {
      const apId = approveBtn.dataset.approveAction;
      if (getCurrentUser() && apId) {
        try {
          approveBtn.disabled = true;
          const d = await spiciApi(`/api/agent/approvals/${encodeURIComponent(apId)}/approve`, { method: 'POST', body: {} });
          if (Array.isArray(d.approvals)) state.botApprovals = d.approvals;
          if (Array.isArray(d.agentLogs)) state.agentLogs = d.agentLogs;
          if (d.state) applyServerSnapshot(d.state);
          saveState(); showToast('Approved & executed!'); renderAll();
        } catch (err) {
          approveBtn.disabled = false;
          showToast(err.message || 'Approval execution failed', 'error');
        }
      }
      return;
    }
    const rejectBtn = t.closest('[data-reject-action]');
    if (rejectBtn) {
      const apId = rejectBtn.dataset.rejectAction;
      if (getCurrentUser() && apId) {
        try {
          const d = await spiciApi(`/api/agent/approvals/${encodeURIComponent(apId)}/reject`, { method: 'POST', body: {} });
          if (Array.isArray(d.approvals)) state.botApprovals = d.approvals;
          if (Array.isArray(d.agentLogs)) state.agentLogs = d.agentLogs;
          saveState(); showToast('Action rejected'); renderBotView(); if (window.lucide) window.lucide.createIcons();
        } catch (err) { showToast(err.message || 'Reject failed', 'error'); }
      }
      return;
    }
    if (t.closest('#bot-open-bots-btn') || t.closest('#bot-tab-bots-btn')) {
      state.botPanelOpen = true;
      state.botRightTab = 'bots';
      state.botProjectViewOpen = false;
      state.botHistoryOpen = false;
      state.botProfileMenuOpen = false;
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    if (t.closest('#bot-new-project-btn')) {
      state.botNewProjectOpen = !state.botNewProjectOpen;
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
      const pInp = document.getElementById('bot-new-project-input'); if (pInp) pInp.focus();
      return;
    }
    const selProjBtn = t.closest('[data-select-project]');
    if (selProjBtn) {
      const pid = selProjBtn.dataset.selectProject || null;
      state.botPanelOpen = false;
      state.botHistoryOpen = false;
      state.botProfileMenuOpen = false;
      state.botAppMenuOpen = false;
      if (!pid) {
        state.activeBotProjectId = null;
        state.botProjectViewOpen = false;
      } else {
        state.activeBotProjectId = pid;
        state.botProjectViewOpen = true;
      }
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
      return;
    }
    if (t.closest('#bot-project-close-btn')) {
      state.botProjectViewOpen = false;
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
      const inpEl = document.getElementById('bot-prompt-input'); if (inpEl) inpEl.focus();
      return;
    }
    if (t.closest('#bot-project-new-chat-btn')) {
      state.botProjectViewOpen = false;
      state.botPanelOpen = false;
      state.botMessages = [];
      state.activeBotSessionId = null;
      window.__spiciStarterSeed = 0;
      state.botTempMode = false;
      pendingBotMedia = null;
      botPromptDraft = '';
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
      const inpEl = document.getElementById('bot-prompt-input'); if (inpEl) inpEl.focus();
      return;
    }
    if (t.closest('#bot-show-more-chats-btn')) { state.botChatsExpanded = !state.botChatsExpanded; saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return; }
    if (t.closest('#bot-profile-menu-btn')) { state.botProfileMenuOpen = !state.botProfileMenuOpen; state.botAppMenuOpen = false; saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return; }
    if (t.closest('#bot-app-switcher-btn')) { state.botAppMenuOpen = !state.botAppMenuOpen; state.botProfileMenuOpen = false; saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return; }
    if (t.closest('#bot-pm-settings-btn') || t.closest('#bot-sidebar-settings-gear-btn')) { state.botProfileMenuOpen = false; state.botHistoryOpen = false; state.botSettingsOpen = true; state.botSettingsTab = state.botSettingsTab || 'account'; saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return; }
    if (t.closest('#bot-pm-help-btn')) { state.botProfileMenuOpen = false; state.botHelpOpen = true; state.botHelpTab = state.botHelpTab || 'faq'; saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return; }
    if (t.closest('#bot-pm-updates-btn')) {
      const btn = t.closest('#bot-pm-updates-btn');
      if (window._spiciUpdateReady && window.spiciDesktop?.installUpdate) {
        window.spiciDesktop.installUpdate();
        return;
      }
      if (btn) btn.disabled = true;
      window._spiciUpdateStatus = 'Checking…';
      renderBotView(); if (window.lucide) window.lucide.createIcons();
      const showRes = (msg, badge) => {
        window._spiciUpdateStatus = badge;
        showToast(msg);
        renderBotView(); if (window.lucide) window.lucide.createIcons();
      };
      if (window.spiciDesktop?.checkForUpdates) {
        window.spiciDesktop.checkForUpdates().then((r) => {
          if (!r || !r.checked) return showRes(r?.error || 'Could not check updates.', 'Error');
          if (r.updateAvailable) {
            if (window._spiciUpdateReady) {
              return showRes(`Update v${r.latestVersion} ready — tap Restart to update.`, 'Ready');
            }
            window._spiciInstallOnReady = true;
            if (r.autoUpdater === false) {
              showRes(r.autoUpdaterError || `Update v${r.latestVersion} found; background updater unavailable.`, 'Error');
            } else {
              showRes(`Updating to v${r.latestVersion} in background…`, `Updating`);
            }
          } else {
            showRes(`Up to date (v${r.currentVersion})`, 'Up to date');
          }
        }).catch(() => showRes('Could not check updates.', 'Error'));
      } else {
        Promise.all([
          fetch('/api/app-version', { cache: 'no-store' }).then((r) => r.ok ? r.json() : null).catch(() => null),
          fetch('https://api.github.com/repos/spicirnd/Spici-rnd/releases/latest').then((r) => r.ok ? r.json() : null).catch(() => null)
        ]).then(([appV, rel]) => {
          const cur = String(appV?.version || '').replace(/^v/i, '');
          const latest = String(rel?.tag_name || cur).replace(/^v/i, '');
          if (!latest) return showRes('Could not check updates.', 'Error');
          if (cur && latest !== cur) showRes(`Update v${latest} available (current v${cur}).`, `v${latest}`);
          else showRes(`Up to date (v${latest})`, 'Up to date');
        }).catch(() => showRes('Could not check updates.', 'Error'));
      }
      return;
    }
    if (t.closest('#bot-pm-upgrade-btn') || t.closest('#bot-open-upgrade-btn') || t.closest('#bot-composer-upgrade-btn') || t.closest('#bot-billing-refresh-btn')) {
      const openModal = !t.closest('#bot-billing-refresh-btn');
      state.botProfileMenuOpen = false;
      if (openModal) { state.botUpgradeOpen = true; state.billingCheckoutOrder = null; }
      Promise.all([
        spiciApi('/api/billing/plans').catch(() => null),
        getCurrentUser() ? spiciApi('/api/billing/me').catch(() => null) : Promise.resolve(null)
      ]).then(([pData, mData]) => {
        if (pData && Array.isArray(pData.plans)) {
          state.billingPlans = pData.plans;
          state.billingAddOnPacks = Array.isArray(pData.addOnPacks) ? pData.addOnPacks : [];
          state.billingMerchant = pData.merchant || null;
          state.billingRefundPolicy = pData.refundPolicy || null;
        }
        if (mData && mData.success) {
          state.billingMe = mData;
          if (mData.entitlements) state.entitlements = mData.entitlements;
          if (mData.subscription && state.spiciSettings && state.spiciSettings.account) {
            state.spiciSettings.account.plan = (mData.entitlements && mData.entitlements.planName) || mData.subscription.planName || 'Free';
          }
        }
        saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
      });
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    if (t.closest('#bot-pm-signout-btn') || t.closest('#bot-set-signout-btn')) { state.botProfileMenuOpen = false; state.botSettingsOpen = false; logoutCurrentUser(); return; }
    if (t.closest('#bot-close-settings-modal-btn') || t.closest('#bot-close-settings-modal-btn-d') || t.id === 'spici-settings-modal') { state.botSettingsOpen = false; saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return; }
    if (t.closest('#bot-close-help-modal-btn') || t.id === 'spici-help-modal') { state.botHelpOpen = false; saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return; }
    if (t.closest('#bot-close-upgrade-modal-btn') || t.id === 'spici-upgrade-modal') { state.botUpgradeOpen = false; state.billingCheckoutOrder = null; saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return; }
    if (t.closest('#bot-checkout-back-btn')) { state.billingCheckoutOrder = null; saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return; }
    if (t.closest('#bot-copy-upi-btn')) {
      const upi = t.closest('#bot-copy-upi-btn').dataset.upiId || '';
      if (upi && navigator.clipboard) {
        navigator.clipboard.writeText(upi).then(() => showToast('UPI ID copied to clipboard')).catch(() => showToast('Could not copy UPI ID', 'error'));
      }
      return;
    }
    if (t.closest('#bot-billing-cycle-monthly')) { state.billingCycle = 'monthly'; saveState(); renderBotView(); return; }
    if (t.closest('#bot-billing-cycle-annual')) { state.billingCycle = 'annual'; saveState(); renderBotView(); return; }
    const selectPackBtn = t.closest('[data-select-pack-id]');
    if (selectPackBtn) {
      if (!getCurrentUser()) { showToast('Please sign in to purchase a booster pack.', 'error'); return; }
      const packId = selectPackBtn.dataset.selectPackId;
      spiciApi('/api/billing/orders', { method: 'POST', body: { packId } }).then((d) => {
        if (d && d.order) {
          state.billingCheckoutOrder = d.order;
          if (d.merchant) state.billingMerchant = d.merchant;
          saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
        }
      }).catch((err) => showToast(err.message || 'Could not start booster pack checkout', 'error'));
      return;
    }
    const selectPlanBtn = t.closest('[data-select-plan-id]');
    if (selectPlanBtn) {
      if (!getCurrentUser()) { showToast('Please sign in to upgrade your plan.', 'error'); return; }
      const planId = selectPlanBtn.dataset.selectPlanId;
      const billingCycle = state.billingCycle === 'annual' ? 'annual' : 'monthly';
      const seats = planId === 'business' ? 3 : 1;
      spiciApi('/api/billing/orders', { method: 'POST', body: { planId, billingCycle, seats } }).then((d) => {
        if (d && d.order) {
          state.billingCheckoutOrder = d.order;
          if (d.merchant) state.billingMerchant = d.merchant;
          saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
        }
      }).catch((err) => showToast(err.message || 'Could not start UPI checkout', 'error'));
      return;
    }
    const resumeUtrBtn = t.closest('[data-resume-order-utr]');
    if (resumeUtrBtn) {
      const oid = resumeUtrBtn.dataset.resumeOrderUtr;
      const orders = (state.billingMe && state.billingMe.orders) || [];
      const found = orders.find((o) => o.id === oid);
      if (found) {
        state.billingCheckoutOrder = found;
        state.botUpgradeOpen = true;
        saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
      }
      return;
    }
    if (t.closest('#bot-billing-cancel-btn') || t.closest('#bot-billing-downgrade-btn')) {
      const immediate = Boolean(t.closest('#bot-billing-downgrade-btn'));
      spiciApi('/api/billing/cancel', { method: 'POST', body: { immediate } }).then((d) => {
        showToast(d.message || 'Subscription updated');
        return spiciApi('/api/billing/me');
      }).then((m) => {
        if (m && m.success) state.billingMe = m;
        saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
      }).catch((err) => showToast(err.message || 'Failed to update subscription', 'error'));
      return;
    }
    const sTabBtn = t.closest('[data-settings-tab]');
    if (sTabBtn) {
      state.botSettingsTab = sTabBtn.dataset.settingsTab || 'account';
      if (state.botSettingsTab === 'billing') {
        Promise.all([
          spiciApi('/api/billing/plans').catch(() => null),
          getCurrentUser() ? spiciApi('/api/billing/me').catch(() => null) : Promise.resolve(null)
        ]).then(([pData, mData]) => {
          if (pData && Array.isArray(pData.plans)) {
            state.billingPlans = pData.plans;
            state.billingMerchant = pData.merchant || null;
            state.billingRefundPolicy = pData.refundPolicy || null;
          }
          if (mData && mData.success) state.billingMe = mData;
          saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
        });
      }
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    const hTabBtn = t.closest('[data-help-tab]');
    if (hTabBtn) { state.botHelpTab = hTabBtn.dataset.helpTab || 'faq'; saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return; }
    const sThemeBtn = t.closest('[data-setting-theme]');
    if (sThemeBtn) {
      if (!state.spiciSettings) state.spiciSettings = structuredClone(INITIAL_STATE.spiciSettings);
      const nextTheme = sThemeBtn.dataset.settingTheme || 'light';
      state.spiciSettings.appearance.theme = nextTheme;
      try {
        if (nextTheme === 'system') localStorage.removeItem('spici_theme');
        else localStorage.setItem('spici_theme', nextTheme);
      } catch { }
      saveState(); applyTheme(); renderBotView();
      const psModal = document.getElementById('profile-settings-modal');
      if (psModal && !psModal.classList.contains('hidden')) renderProfileSettingsModal();
      if (window.lucide) window.lucide.createIcons();
      return;
    }
    if (t.closest('#open-profile-settings-btn')) {
      openProfileSettingsModal('account', true);
      return;
    }
    if (t.closest('#ps-download-update-btn')) {
      const upd = window._spiciPsUpdate || {};
      const refreshPsModal = () => {
        const psModal = document.getElementById('profile-settings-modal');
        if (psModal && !psModal.classList.contains('hidden')) renderProfileSettingsModal();
      };
      if (window._spiciUpdateReady && window.spiciDesktop?.installUpdate) {
        window._spiciInstallOnReady = false;
        window.spiciDesktop.installUpdate();
        return;
      }
      if (window.spiciDesktop?.checkForUpdates) {
        if (upd.autoUpdater === false && upd.downloadUrl) {
          const a = document.createElement('a');
          a.href = upd.downloadUrl;
          document.body.appendChild(a);
          a.click();
          a.remove();
          showToast(`Downloading v${upd.latestVersion || 'latest'}…`);
          return;
        }
        window._spiciInstallOnReady = true;
        window._spiciPsUpdate = { ...upd, checking: false, available: true, updating: true, error: false, message: `Updating to v${upd.latestVersion || 'latest'} in background…` };
        refreshPsModal();
        window.spiciDesktop.checkForUpdates().then((r) => {
          if (window._spiciUpdateReady && window.spiciDesktop?.installUpdate) {
            window._spiciInstallOnReady = false;
            window.spiciDesktop.installUpdate();
            return;
          }
          if (r && (r.autoUpdater === false || r.url)) {
            window._spiciInstallOnReady = false;
            const fallbackUrl = /Macintosh|Mac OS X/i.test(navigator.userAgent || '') ? '/downloads/mac' : '/downloads/windows';
            const rawErr = String(r.autoUpdaterError || '');
            const missingConfig = /app-update\.yml|ENOENT/i.test(rawErr) || Boolean(r.url);
            window._spiciPsUpdate = {
              checking: false,
              available: true,
              updating: false,
              autoUpdater: false,
              error: true,
              latestVersion: r.latestVersion || upd.latestVersion,
              downloadUrl: fallbackUrl,
              message: missingConfig
                ? 'This older build needs a one-time update to enable automatic updates. Tap Update to install.'
                : (rawErr || 'Background updater unavailable on this build. Tap Update to install the latest build.')
            };
            refreshPsModal();
          }
        }).catch(() => {
          window._spiciInstallOnReady = false;
          window._spiciPsUpdate = { ...upd, checking: false, updating: false, error: true, message: 'Could not start background update.' };
          refreshPsModal();
        });
        return;
      }
      const nativePlugin = window.Capacitor?.Plugins?.SpiciNative || window.Capacitor?.Plugins?.SpiciPermissions || null;
      if (upd.isAndroid && nativePlugin && typeof nativePlugin.downloadAndInstallApk === 'function' && upd.downloadUrl) {
        window._spiciPsUpdate = { ...upd, updating: true, error: false, message: `Downloading update v${upd.latestVersion || 'latest'}…` };
        refreshPsModal();
        showToast(`Updating to v${upd.latestVersion || 'latest'}…`);
        nativePlugin.downloadAndInstallApk({ url: upd.downloadUrl }).then(() => {
          window._spiciPsUpdate = { ...upd, updating: false, error: false, message: 'Confirm the Android prompt to finish updating.' };
          refreshPsModal();
        }).catch((err) => {
          window._spiciPsUpdate = { ...upd, updating: false, error: true, message: (err && err.message) || 'Could not install update.' };
          showToast(window._spiciPsUpdate.message, 'error');
          refreshPsModal();
        });
        return;
      }
      if (upd.downloadUrl) {
        const a = document.createElement('a');
        a.href = upd.downloadUrl;
        document.body.appendChild(a);
        a.click();
        a.remove();
        showToast(`Updating to v${upd.latestVersion || 'latest'}…`);
      }
      return;
    }
    if (t.closest('#ps-check-updates-btn')) {
      const refreshPsModal = () => {
        const psModal = document.getElementById('profile-settings-modal');
        if (psModal && !psModal.classList.contains('hidden')) renderProfileSettingsModal();
      };
      const isNewer = (latest, current) => {
        const a = String(latest || '').replace(/^v/i, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
        const b = String(current || '').replace(/^v/i, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
        for (let i = 0; i < Math.max(a.length, b.length); i++) {
          const av = a[i] || 0;
          const bv = b[i] || 0;
          if (av !== bv) return av > bv;
        }
        return false;
      };
      window._spiciPsUpdate = { checking: true, message: 'Checking for updates…', available: false, error: false };
      refreshPsModal();

      const ua = navigator.userAgent || '';
      const isAndroid = /Android/i.test(ua);
      const isMac = /Macintosh|Mac OS X/i.test(ua);

      if (window.spiciDesktop?.checkForUpdates) {
        if (window._spiciUpdateReady) {
          window._spiciPsUpdate = { checking: false, available: true, readyToInstall: true, updating: false, latestVersion: window._spiciPsUpdate?.latestVersion || String(window._spiciUpdateReady).replace(/^v/i, ''), message: 'Update ready to install.' };
          refreshPsModal();
          return;
        }
        window.spiciDesktop.checkForUpdates().then((r) => {
          if (!r || !r.checked) {
            window._spiciPsUpdate = { checking: false, available: false, error: true, message: r?.error || 'Could not check updates.' };
          } else if (r.updateAvailable) {
            const autoOk = r.autoUpdater !== false && !r.url;
            window._spiciPsUpdate = {
              checking: false,
              available: true,
              updating: autoOk && Boolean(window._spiciPsUpdate?.updating),
              autoUpdater: autoOk,
              error: false,
              latestVersion: r.latestVersion,
              downloadUrl: autoOk ? '' : (isMac ? '/downloads/mac' : '/downloads/windows'),
              message: autoOk
                ? `Update v${r.latestVersion} available (current v${r.currentVersion}). Tap Update to install automatically.`
                : 'This older build needs a one-time update to enable automatic updates. Tap Update to install.'
            };
          } else {
            window._spiciPsUpdate = { checking: false, available: false, error: false, message: `Up to date — running latest version (v${r.currentVersion}).` };
          }
          window._spiciUpdateStatus = window._spiciPsUpdate.available ? `v${r.latestVersion}` : (window._spiciPsUpdate.error ? 'Error' : 'Up to date');
          showToast(window._spiciPsUpdate.message);
          refreshPsModal();
        }).catch(() => {
          window._spiciPsUpdate = { checking: false, available: false, error: true, message: 'Could not check updates.' };
          refreshPsModal();
        });
      } else {
        const readInstalledVersion = async () => {
          try {
            const p = window.Capacitor?.Plugins?.SpiciNative || window.Capacitor?.Plugins?.SpiciPermissions || null;
            if (p && typeof p.getAppVersion === 'function') {
              const info = await p.getAppVersion();
              if (info?.version) return String(info.version).replace(/^v/i, '');
            }
            if (window.Capacitor?.Plugins?.App?.getInfo) {
              const info = await window.Capacitor.Plugins.App.getInfo();
              if (info?.version) return String(info.version).replace(/^v/i, '');
            }
          } catch { }
          return '';
        };
        Promise.all([
          readInstalledVersion(),
          fetch('/api/app-version', { cache: 'no-store' }).then((r) => r.ok ? r.json() : null).catch(() => null),
          fetch('https://api.github.com/repos/spicirnd/Spici-rnd/releases/latest').then((r) => r.ok ? r.json() : null).catch(() => null)
        ]).then(([installedV, appV, rel]) => {
          const serverV = String(appV?.version || '').replace(/^v/i, '');
          const relV = String(rel?.tag_name || '').replace(/^v/i, '');
          const cur = installedV || serverV;
          const latest = (relV && (!serverV || isNewer(relV, serverV))) ? relV : (serverV || relV);
          if (!latest) {
            window._spiciPsUpdate = { checking: false, available: false, error: true, message: 'Could not check updates.' };
          } else if (cur && isNewer(latest, cur)) {
            const fallbackUrl = isAndroid ? (appV?.apkUrl || '/downloads/android') : (isMac ? (appV?.macUrl || '/downloads/mac') : (appV?.windowsUrl || '/downloads/windows'));
            window._spiciPsUpdate = {
              checking: false,
              available: true,
              error: false,
              isAndroid,
              latestVersion: latest,
              downloadUrl: fallbackUrl,
              message: `Update v${latest} available (current v${cur}).`
            };
          } else {
            window._spiciPsUpdate = { checking: false, available: false, error: false, message: `Up to date — running latest version (v${latest}).` };
          }
          window._spiciUpdateStatus = window._spiciPsUpdate.available ? `v${latest}` : (window._spiciPsUpdate.error ? 'Error' : 'Up to date');
          showToast(window._spiciPsUpdate.message);
          refreshPsModal();
        }).catch(() => {
          window._spiciPsUpdate = { checking: false, available: false, error: true, message: 'Could not check updates.' };
          refreshPsModal();
        });
      }
      return;
    }
    if (t.closest('#profile-settings-mobile-back')) {
      profileSettingsState.mobileSectionOpen = false;
      renderProfileSettingsModal();
      return;
    }
    const psSectionBtn = t.closest('[data-settings-section]');
    if (psSectionBtn) {
      profileSettingsState.section = psSectionBtn.dataset.settingsSection || 'account';
      profileSettingsState.mobileSectionOpen = true;
      renderProfileSettingsModal();
      return;
    }
    const psToggleBtn = t.closest('[data-pref-toggle]');
    if (psToggleBtn) {
      const prefs = getProfilePrefs();
      const key = psToggleBtn.dataset.prefToggle;
      prefs[key] = !prefs[key];
      saveState();
      renderProfileSettingsModal();
      return;
    }
    const psAccentBtn = t.closest('[data-setting-accent]');
    if (psAccentBtn) {
      if (!state.spiciSettings) state.spiciSettings = structuredClone(INITIAL_STATE.spiciSettings);
      state.spiciSettings.appearance.accentColor = psAccentBtn.dataset.settingAccent === 'black' ? 'black' : 'blue';
      saveState(); applyTheme(); renderProfileSettingsModal();
      showToast(`Accent color: ${state.spiciSettings.appearance.accentColor === 'black' ? 'Black' : 'Blue'}`);
      return;
    }
    const psAppLangBtn = t.closest('[data-set-app-language]');
    if (psAppLangBtn) {
      const prefs = getProfilePrefs();
      prefs.appLanguage = psAppLangBtn.dataset.setAppLanguage || 'English';
      prefs.useSystemLanguage = false;
      saveState(); renderProfileSettingsModal();
      showToast(`App language set to ${prefs.appLanguage}`);
      return;
    }
    const psContentLangBtn = t.closest('[data-toggle-content-lang]');
    if (psContentLangBtn) {
      const prefs = getProfilePrefs();
      const lang = psContentLangBtn.dataset.toggleContentLang;
      if (!Array.isArray(prefs.contentLanguages)) prefs.contentLanguages = ['English', 'Hindi', 'Telugu'];
      if (prefs.contentLanguages.includes(lang)) {
        if (prefs.contentLanguages.length <= 1) {
          showToast('Keep at least one content language selected.', 'error');
          return;
        }
        prefs.contentLanguages = prefs.contentLanguages.filter((x) => x !== lang);
      } else {
        prefs.contentLanguages = [...prefs.contentLanguages, lang];
      }
      saveState(); renderProfileSettingsModal();
      return;
    }
    if (t.closest('#ps-open-edit-profile-btn')) {
      closeModal('profile-settings-modal');
      const editBtn = document.getElementById('open-edit-profile-btn');
      if (editBtn) editBtn.click();
      return;
    }
    if (t.closest('#ps-deactivate-account-btn')) {
      closeModal('profile-settings-modal');
      const delModal = document.getElementById('delete-account-modal');
      if (delModal) delModal.classList.remove('hidden');
      pushNavHistory();
      return;
    }
    if (t.closest('#ps-download-archive-btn')) {
      const meObj = getCurrentUser();
      const archivePayload = {
        exportedAt: new Date().toISOString(),
        company: 'spicirnd company',
        user: meObj || null,
        posts: (state.posts || []).filter((p) => meObj && p.authorId === meObj.id),
        reels: (state.reels || []).filter((r) => meObj && r.authorId === meObj.id),
        settings: state.spiciSettings
      };
      const blob = new Blob([JSON.stringify(archivePayload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `spici-archive-${(meObj && meObj.username) || 'user'}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('Your data archive is downloading!');
      return;
    }
    if (t.closest('#ps-clear-chat-storage-btn')) {
      pendingBotMedia = null;
      saveState();
      showToast('Chat cache cleared!');
      renderProfileSettingsModal();
      return;
    }
    if (t.closest('#ps-clear-chat-history-btn')) {
      const oldIds = (state.botSessions || []).map((s) => s.id);
      state.botMessages = [];
      state.botSessions = [];
      state.activeBotSessionId = null;
      saveState();
      if (getCurrentUser()) oldIds.forEach((id) => spiciApi(`/api/agent/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => { }));
      showToast('Chat history cleared');
      renderProfileSettingsModal();
      return;
    }
    if (t.closest('#ps-clear-all-storage-btn')) {
      pendingBotMedia = null;
      state.botHistorySearch = '';
      state.botSettingsSearch = '';
      try {
        Object.keys(localStorage).forEach((k) => {
          if (k !== STORAGE_KEY) localStorage.removeItem(k);
        });
      } catch (_) { }
      saveState();
      showToast('All local cache & web storage cleared!');
      renderProfileSettingsModal();
      return;
    }
    if (t.closest('#ps-troubleshoot-btn')) {
      showToast('Refreshing live connection...');
      syncFromBackend({ fromRealtime: true });
      return;
    }
    if (t.closest('#ps-logout-btn')) {
      closeModal('profile-settings-modal');
      logoutCurrentUser();
      return;
    }
    const sToggleBtn = t.closest('[data-setting-toggle]');
    if (sToggleBtn) {
      if (!state.spiciSettings) state.spiciSettings = structuredClone(INITIAL_STATE.spiciSettings);
      const key = sToggleBtn.dataset.settingToggle || '';
      if (key === 'aiConfig.autoSpeak') {
        state.aiConfig.autoSpeak = !state.aiConfig.autoSpeak;
      } else if (key.startsWith('skill:')) {
        const skId = key.slice(6);
        const list = (Array.isArray(state.botSkills) && state.botSkills.length) ? state.botSkills : (state.spiciSettings.skills.list || []);
        const sk = list.find((x) => x.id === skId);
        if (sk) {
          sk.enabled = !sk.enabled;
          if (getCurrentUser()) {
            spiciApi(`/api/agent/skills/${encodeURIComponent(sk.id)}/toggle`, { method: 'PATCH', body: { enabled: sk.enabled } })
              .then((d) => { if (Array.isArray(d.skills)) { state.botSkills = d.skills; saveState(); renderBotView(); } })
              .catch(() => { });
          }
        }
      } else if (key.startsWith('auto:')) {
        const aId = key.slice(5);
        const list = (Array.isArray(state.botRoutines) && state.botRoutines.length) ? state.botRoutines : (state.spiciSettings.automations.list || []);
        const au = list.find((x) => x.id === aId);
        if (au) {
          au.enabled = !au.enabled;
          if (getCurrentUser()) {
            spiciApi(`/api/agent/routines/${encodeURIComponent(au.id)}/toggle`, { method: 'PATCH', body: { enabled: au.enabled } })
              .then((d) => { if (Array.isArray(d.routines)) { state.botRoutines = d.routines; saveState(); renderBotView(); } })
              .catch(() => { });
          }
        }
      } else if (key.includes('.')) {
        const [sec, prop] = key.split('.');
        if (state.spiciSettings[sec]) {
          state.spiciSettings[sec][prop] = !state.spiciSettings[sec][prop];
          if (sec === 'appearance' && prop === 'reduceMotion') applyTheme();
          if (sec === 'notifications' && prop === 'browser' && state.spiciSettings[sec][prop] && typeof Notification !== 'undefined' && Notification.permission === 'default') {
            Notification.requestPermission().catch(() => { });
          }
        }
      }
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    if (t.closest('#bot-set-manage-account-btn')) { state.botSettingsOpen = false; state.appTab = 'dashboard'; saveState(); renderAll(); return; }
    const custPresetBtn = t.closest('[data-customize-preset]');
    if (custPresetBtn) {
      if (!state.spiciSettings) state.spiciSettings = structuredClone(INITIAL_STATE.spiciSettings);
      state.spiciSettings.customize.preset = custPresetBtn.dataset.customizePreset || 'default';
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    if (t.closest('#bot-customize-reset-btn')) {
      if (!state.spiciSettings) state.spiciSettings = structuredClone(INITIAL_STATE.spiciSettings);
      state.spiciSettings.customize = { preset: 'default', customPrompt: '' };
      state.aiConfig.styleRule = INITIAL_STATE.aiConfig.styleRule;
      saveState(); showToast('Customize preferences reset'); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    if (t.closest('#bot-customize-save-btn')) {
      if (!state.spiciSettings) state.spiciSettings = structuredClone(INITIAL_STATE.spiciSettings);
      const cp = document.getElementById('bot-set-custom-prompt');
      if (cp) state.spiciSettings.customize.customPrompt = cp.value.trim();
      saveState(); showToast('Response customization saved!'); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    const appCatBtn = t.closest('[data-app-cat]');
    if (appCatBtn) {
      if (!state.spiciSettings) state.spiciSettings = structuredClone(INITIAL_STATE.spiciSettings);
      state.spiciSettings.connectApps.category = appCatBtn.dataset.appCat || 'All';
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    const toggleAppBtn = t.closest('[data-toggle-app]');
    if (toggleAppBtn) {
      if (!state.spiciSettings) state.spiciSettings = structuredClone(INITIAL_STATE.spiciSettings);
      const id = toggleAppBtn.dataset.toggleApp;
      const list = state.spiciSettings.connectApps.connected || [];
      const idx = list.indexOf(id);
      if (idx >= 0) { list.splice(idx, 1); showToast(`Disconnected ${id}`); }
      else { list.push(id); showToast(`Connected ${id}`); }
      state.spiciSettings.connectApps.connected = list;
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    const cfgConnBtn = t.closest('[data-config-connector]');
    if (cfgConnBtn) {
      state.botConnectorEditingId = cfgConnBtn.dataset.configConnector || '';
      renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    if (t.closest('#bot-connector-cancel-btn')) {
      state.botConnectorEditingId = '';
      renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    const discConnBtn = t.closest('[data-discover-connector]');
    if (discConnBtn) {
      const cid = discConnBtn.dataset.discoverConnector;
      if (getCurrentUser() && cid) {
        try {
          showToast('Discovering MCP tools...');
          const d = await spiciApi(`/api/agent/connectors/${encodeURIComponent(cid)}/discover`, { method: 'POST', body: {} });
          const names = (d.tools || []).map((x) => x.name).slice(0, 6).join(', ');
          showToast(names ? `MCP Tools: ${names}` : 'Connected (0 tools listed)');
        } catch (err) { showToast(err.message || 'MCP discovery failed', 'error'); }
      }
      return;
    }
    const delConnBtn = t.closest('[data-disconnect-connector]');
    if (delConnBtn) {
      const cid = delConnBtn.dataset.disconnectConnector;
      if (getCurrentUser() && cid) {
        try {
          const d = await spiciApi(`/api/agent/connectors/${encodeURIComponent(cid)}`, { method: 'DELETE' });
          if (Array.isArray(d.connectors)) state.botConnectors = d.connectors;
          saveState(); showToast(`Disconnected ${cid}`); renderBotView(); if (window.lucide) window.lucide.createIcons();
        } catch (err) { showToast(err.message || 'Disconnect failed', 'error'); }
      }
      return;
    }
    if (t.closest('#bot-add-skill-toggle-btn')) { state.spiciSettings.skills.addingOpen = !state.spiciSettings.skills.addingOpen; saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return; }
    const delSkillBtn = t.closest('[data-delete-skill]');
    if (delSkillBtn) {
      const skId = delSkillBtn.dataset.deleteSkill;
      if (getCurrentUser()) {
        try {
          const d = await spiciApi(`/api/agent/skills/${encodeURIComponent(skId)}`, { method: 'DELETE' });
          if (Array.isArray(d.skills)) state.botSkills = d.skills;
        } catch (_) { }
      }
      state.spiciSettings.skills.list = (state.spiciSettings.skills.list || []).filter((x) => x.id !== skId);
      saveState(); showToast('Skill removed'); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    if (t.closest('#bot-add-auto-toggle-btn')) { state.spiciSettings.automations.addingOpen = !state.spiciSettings.automations.addingOpen; saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return; }
    const runRoutineBtn = t.closest('[data-run-routine]');
    if (runRoutineBtn) {
      const rid = runRoutineBtn.dataset.runRoutine;
      if (getCurrentUser() && rid) {
        try {
          runRoutineBtn.disabled = true;
          runRoutineBtn.textContent = 'Running...';
          const d = await spiciApi(`/api/agent/routines/${encodeURIComponent(rid)}/run`, { method: 'POST', body: {} });
          if (Array.isArray(d.routines)) state.botRoutines = d.routines;
          if (Array.isArray(d.routineRuns)) state.botRoutineRuns = d.routineRuns;
          if (Array.isArray(d.workspaceFiles)) state.botWorkspaceFiles = d.workspaceFiles;
          saveState(); showToast('Routine executed & saved to Workspace!'); renderBotView(); if (window.lucide) window.lucide.createIcons();
        } catch (err) {
          runRoutineBtn.disabled = false;
          runRoutineBtn.textContent = 'Run Now';
          showToast(err.message || 'Routine run failed', 'error');
        }
      }
      return;
    }
    const delRoutineBtn = t.closest('[data-delete-routine]');
    if (delRoutineBtn) {
      const rid = delRoutineBtn.dataset.deleteRoutine;
      if (getCurrentUser() && rid) {
        try {
          const d = await spiciApi(`/api/agent/routines/${encodeURIComponent(rid)}`, { method: 'DELETE' });
          if (Array.isArray(d.routines)) state.botRoutines = d.routines;
          saveState(); showToast('Routine deleted'); renderBotView(); if (window.lucide) window.lucide.createIcons();
        } catch (err) { showToast(err.message || 'Delete failed', 'error'); }
      }
      return;
    }
    const autoCatBtn = t.closest('[data-auto-cat]');
    if (autoCatBtn) { state.spiciSettings.automations.category = autoCatBtn.dataset.autoCat || 'All'; saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return; }
    if (t.closest('#bot-dc-open-links-btn')) { state.botSettingsOpen = false; state.botHelpOpen = true; state.botHelpTab = 'shared'; saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return; }
    const copyUserBtn = t.closest('[data-copy-user-msg]');
    if (copyUserBtn) {
      const m = (state.botMessages || [])[Number(copyUserBtn.dataset.copyUserMsg)];
      if (m && m.text) { copyTextSafe(m.text); showToast('Prompt copied!'); }
      return;
    }
    const shareUserBtn = t.closest('[data-share-user-msg]');
    if (shareUserBtn) {
      const m = (state.botMessages || [])[Number(shareUserBtn.dataset.shareUserMsg)];
      if (m && m.text) {
        if (navigator.share) {
          navigator.share({ title: 'Spici AI Prompt', text: m.text }).catch(() => {});
        } else {
          copyTextSafe(m.text);
          showToast('Prompt copied to share!');
        }
      }
      return;
    }
    const editUserBtn = t.closest('[data-edit-user-msg]');
    if (editUserBtn) {
      const m = (state.botMessages || [])[Number(editUserBtn.dataset.editUserMsg)];
      const inputEl = document.querySelector('#bot-input, #bot-chat-input, #agent-input, textarea[placeholder*="Spici"], input[placeholder*="Spici"]');
      if (m && m.text && inputEl) {
        inputEl.value = m.text;
        inputEl.dispatchEvent(new Event('input', { bubbles: true }));
        inputEl.focus();
        if (typeof inputEl.setSelectionRange === 'function') inputEl.setSelectionRange(m.text.length, m.text.length);
        showToast('Edit your prompt and send');
      }
      return;
    }
    if (t.closest('#bot-create-share-link-btn')) {
      if (!state.spiciSettings.dataControls.allowLinkSharing) { showToast('Enable Chat Link Sharing in Data Controls first.', 'error'); return; }
      const firstMsg = (state.botMessages || []).find((m) => m.role === 'user');
      const linkObj = { id: 'sl-' + Date.now(), title: firstMsg ? firstMsg.text.slice(0, 48) : 'Spici Chat Snapshot', url: `${window.location.href.split('#')[0]}#/shared/${Date.now().toString(36)}` };
      if (!Array.isArray(state.sharedLinks)) state.sharedLinks = [];
      state.sharedLinks.unshift(linkObj);
      copyTextSafe(linkObj.url);
      saveState(); showToast('Shared link created & copied!'); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    const revokeLinkBtn = t.closest('[data-revoke-link]');
    if (revokeLinkBtn) {
      const lid = revokeLinkBtn.dataset.revokeLink;
      state.sharedLinks = (state.sharedLinks || []).filter((x) => x.id !== lid);
      saveState(); showToast('Shared link revoked'); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    if (t.closest('#bot-dc-delete-chats-btn')) {
      const oldIds = (state.botSessions || []).map((s) => s.id);
      state.botMessages = []; state.botSessions = []; state.activeBotSessionId = null;
      saveState(); showToast('All chat conversations deleted'); renderBotView(); if (window.lucide) window.lucide.createIcons();
      if (getCurrentUser()) oldIds.forEach((id) => spiciApi(`/api/agent/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => { }));
      return;
    }
    if (t.closest('#bot-dc-delete-images-btn')) {
      pendingBotMedia = null;
      state.botMessages = (state.botMessages || []).map((m) => ({ ...m, media: null }));
      state.botSessions = (state.botSessions || []).map((s) => ({ ...s, messages: (s.messages || []).map((m) => ({ ...m, media: null })) }));
      saveState(); showToast('Image & video attachments cleared from chats'); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    if (t.closest('#bot-dc-export-btn')) {
      const meObj = getCurrentUser();
      const exportPayload = { exportedAt: new Date().toISOString(), user: meObj ? { name: meObj.name, username: meObj.username, email: meObj.email } : null, settings: state.spiciSettings, botSessions: state.botSessions, knowledgeVault: state.knowledgeVault, agentMemory: state.agentMemory };
      const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = 'spici-account-export.json'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('Account data exported as JSON'); return;
    }
    if (t.closest('#bot-dc-clear-cache-btn')) {
      state.botHistorySearch = ''; state.botSettingsSearch = '';
      saveState(); showToast('Local application cache cleared!'); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    if (state.botProfileMenuOpen && !t.closest('#grok-profile-menu') && !t.closest('#bot-profile-menu-btn')) {
      state.botProfileMenuOpen = false; renderBotView(); if (window.lucide) window.lucide.createIcons();
    }
    if (state.botAppMenuOpen && !t.closest('#grok-app-menu') && !t.closest('#bot-app-switcher-btn')) {
      state.botAppMenuOpen = false; renderBotView(); if (window.lucide) window.lucide.createIcons();
    }
    if (t.closest('#bot-history-btn')) { state.botHistoryOpen = !state.botHistoryOpen; if (state.botHistoryOpen) state.botPanelOpen = false; saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return; }
    if (t.closest('#bot-settings-btn') || t.closest('#bot-toggle-panel-btn')) {
      state.botPanelOpen = !(state.botPanelOpen && state.botRightTab === 'bots');
      state.botRightTab = 'bots';
      if (state.botPanelOpen) state.botHistoryOpen = false;
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
    }
    if (t.closest('#bot-settings-close-btn')) { state.botPanelOpen = false; saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return; }
    if (t.closest('#bot-temp-toggle-btn') || t.closest('[data-toggle-incognito]')) {
      state.botTempMode = !state.botTempMode;
      state.botPanelOpen = false;
      state.botProjectViewOpen = false;
      state.botHistoryOpen = false;
      pendingBotMedia = null;
      if (state.botTempMode) { state.botMessages = []; state.activeBotSessionId = null; }
      saveState();
      showToast(state.botTempMode ? 'Incognito on — chats are temporary' : 'Incognito off');
      renderBotView(); if (window.lucide) window.lucide.createIcons();
      const inpEl = document.getElementById('bot-prompt-input'); if (inpEl) inpEl.focus();
      return;
    }
    if (t.closest('#bot-new-chat-btn') || t.closest('#bot-top-new-chat-btn') || t.closest('#bot-clear-chat-btn')) {
      if (window.SpiciVoiceModal && typeof window.SpiciVoiceModal.isOpen === 'function' && window.SpiciVoiceModal.isOpen()) {
        window.SpiciVoiceModal.close();
      }
      if (spiciVoiceMode) stopSpiciVoiceMode();
      if (!state.botTempMode && (state.botMessages || []).length > 0 && window.SpiciVoiceSessionBridge) {
        window.SpiciVoiceSessionBridge.flush({ keepalive: false });
      }
      voiceGreetingPersistedSessionId = null;
      activeBotRequestSeq += 1;
      if (activeBotAbortController) { try { activeBotAbortController.abort(); } catch { } activeBotAbortController = null; }
      isBotStreaming = false;
      isBotThinking = false;
      state.botMessages = [];
      state.activeBotSessionId = null;
      window.__spiciStarterSeed = 0;
      state.botTempMode = false;
      state.botPanelOpen = false;
      state.botProjectViewOpen = false;
      state.botHistoryOpen = false;
      state.botProfileMenuOpen = false;
      state.botAppMenuOpen = false;
      state.botSettingsOpen = false;
      state.botHelpOpen = false;
      state.botUpgradeOpen = false;
      pendingBotMedia = null;
      botPromptDraft = '';
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
      const inpEl = document.getElementById('bot-prompt-input'); if (inpEl) inpEl.focus();
      return;
    }
    const loadSessBtn = t.closest('[data-load-session]');
    if (loadSessBtn) {
      if (window.SpiciVoiceModal && typeof window.SpiciVoiceModal.isOpen === 'function' && window.SpiciVoiceModal.isOpen()) {
        window.SpiciVoiceModal.close();
      }
      if (spiciVoiceMode) stopSpiciVoiceMode();
      activeBotRequestSeq += 1;
      if (activeBotAbortController) { try { activeBotAbortController.abort(); } catch { } activeBotAbortController = null; }
      isBotStreaming = false; isBotThinking = false;
      const targetSessId = loadSessBtn.dataset.loadSession;
      const s = (state.botSessions || []).find((x) => x.id === targetSessId);
      if (s) {
        state.activeBotSessionId = s.id;
        state.botMessages = structuredClone(s.messages || []);
        state.botTempMode = false;
        state.botPanelOpen = false;
        state.botProjectViewOpen = false;
        state.botHistoryOpen = false;
        state.botProfileMenuOpen = false;
        state.botAppMenuOpen = false;
        saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
      }
      if (getCurrentUser() && targetSessId) {
        spiciApi(`/api/agent/sessions/${encodeURIComponent(targetSessId)}`)
          .then((d) => {
            if (d && d.session && state.activeBotSessionId === targetSessId) {
              state.botMessages = structuredClone(d.session.messages || []);
              const idx = (state.botSessions || []).findIndex((x) => x.id === targetSessId);
              if (idx >= 0) state.botSessions[idx] = d.session;
              saveState();
              renderBotView();
              if (window.lucide) window.lucide.createIcons();
            }
          })
          .catch(() => {});
      }
      return;
    }
    const delSessBtn = t.closest('[data-delete-session]');
    if (delSessBtn) {
      if (spiciVoiceMode) stopSpiciVoiceMode();
      const id = delSessBtn.dataset.deleteSession;
      state.botSessions = (state.botSessions || []).filter((x) => x.id !== id);
      if (state.activeBotSessionId === id) { state.activeBotSessionId = null; state.botMessages = []; }
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
      if (getCurrentUser()) {
        spiciApi(`/api/agent/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' })
          .then((d) => { if (Array.isArray(d.sessions)) { state.botSessions = d.sessions; saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); } })
          .catch(() => { });
      }
      return;
    }
    const voiceGenderBtn = t.closest('[data-voice-gender]');
    if (voiceGenderBtn) {
      if (!state.aiConfig) state.aiConfig = structuredClone(INITIAL_STATE.aiConfig);
      const chosenGender = voiceGenderBtn.dataset.voiceGender === 'male' ? 'male' : 'female';
      const vLang = state.aiConfig.voiceLang || 'en-IN';
      state.aiConfig.voiceGender = chosenGender;
      saveState();
      renderBotView(); if (window.lucide) window.lucide.createIcons();
      const matchedV = SpiciLocales.localVoice(vLang);
      const sampleByLang = {
        'te-IN': chosenGender === 'male' ? 'నమస్తే! నేను మీ స్పైసీ మేల్ వాయిస్.' : 'నమస్తే! నేను మీ స్పైసీ ఫీమేల్ వాయిస్.',
        'hi-IN': chosenGender === 'male' ? 'नमस्ते! मैं आपका स्पाइसी मेल वॉइस हूँ।' : 'नमस्ते! मैं आपकी स्पाइसी फीमेल वॉइस हूँ।'
      };
      const previewLine = sampleByLang[vLang] || `Namaste! This is your Spici ${chosenGender === 'male' ? 'Male' : 'Female'} voice.`;
      speakBotText(previewLine, vLang);
      showToast(`${chosenGender === 'male' ? 'Male' : 'Female'} voice saved${matchedV ? ` (${matchedV.name})` : ''}!`);
      return;
    }
    if (t.closest('#bot-auto-speak-btn')) { state.aiConfig.autoSpeak = !state.aiConfig.autoSpeak; saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return; }
    const botLangBtn = t.closest('[data-bot-lang]');
    if (botLangBtn) {
      voiceModeSessionLang = botLangBtn.dataset.botLang || 'en-IN';
      voiceNoSpeechRetries = 0;
      renderBotView(); if (window.lucide) window.lucide.createIcons();
      return;
    }
    if (t.closest('#bot-voice-btn')) {
      if (spiciVoiceMode && isBotListening && window.SpiciLiveVoice) {
        window.SpiciLiveVoice.finishTurn();
        return;
      }
      toggleBotVoice(false);
      return;
    }
    if (t.closest('#bot-live-voice-btn')) { if (spiciVoiceMode) stopSpiciVoiceMode(); else startSpiciVoiceMode(); return; }
    if (t.closest('#bot-voice-mode-mic-btn')) {
      if (spiciVoiceMode && window.SpiciLiveVoice) window.SpiciLiveVoice.finishTurn();
      else toggleBotVoice(true);
      return;
    }
    if (t.closest('#bot-voice-mode-test-btn') || t.closest('#bot-settings-voice-test-btn')) {
      const vLang = (state.aiConfig && state.aiConfig.voiceLang) || 'en-IN';
      const vGender = (state.aiConfig && state.aiConfig.voiceGender) || 'female';
      const sampleByLang = {
        'te-IN': vGender === 'male' ? 'నమస్తే! నేను మీ స్పైసీ మేల్ వాయిస్ అసిస్టెంట్. ఏదైనా అడగండి.' : 'నమస్తే! నేను మీ స్పైసీ ఫీమేల్ వాయిస్ అసిస్టెంట్. ఏదైనా అడగండి.',
        'hi-IN': vGender === 'male' ? 'नमस्ते! मैं आपका स्पाइसी मेल वॉइस असिस्टेंट हूँ।' : 'नमस्ते! मैं आपकी स्पाइसी फीमेल वॉइस असिस्टेंट हूँ।'
      };
      const testLine = sampleByLang[vLang] || `Namaste! This is your Spici ${vGender === 'male' ? 'Male' : 'Female'} voice speaking clearly.`;
      speakBotText(testLine, vLang);
      showToast(`Testing ${vGender === 'male' ? 'Male' : 'Female'} voice (${vLang})`);
      return;
    }
    if (t.closest('#bot-voice-mode-end-btn')) { stopSpiciVoiceMode(); return; }
    if (t.closest('#bot-voice-mode-mute-btn')) {
      if (isVoiceModeMuted) {
        isVoiceModeMuted = false;
        renderBotView(); if (window.lucide) window.lucide.createIcons();
      } else {
        isVoiceModeMuted = true;
        if (window.SpiciLiveVoice) window.SpiciLiveVoice.interrupt();
        stopBotSpeech();
      }
      return;
    }
    if (t.closest('#spici-voice-bubble') && !t.closest('button, select')) {
      if (spiciVoiceMode && window.SpiciLiveVoice) {
        if (voiceLiveStatus === 'speaking') window.SpiciLiveVoice.interrupt();
        else if (voiceLiveStatus === 'listening') window.SpiciLiveVoice.finishTurn();
      }
      return;
    }
    if (t.closest('#bot-upload-media-btn')) { const mi = document.getElementById('bot-media-input'); if (mi) mi.click(); return; }
    if (t.closest('#bot-clear-media-btn')) { pendingBotMedia = null; renderBotView(); if (window.lucide) window.lucide.createIcons(); return; }
    const botSampleBtn = t.closest('[data-bot-sample]');
    if (botSampleBtn) {
      botPromptDraft = botSampleBtn.dataset.botSample;
      const inp = document.getElementById('bot-prompt-input');
      if (inp) { inp.value = botPromptDraft; syncBotComposerActionButtons(); inp.focus(); }
      return;
    }
    const speakBtn = t.closest('[data-speak-msg]');
    if (speakBtn) {
      const msgIdx = Number(speakBtn.dataset.speakMsg);
      activeBotMsgMenuIdx = null;
      if (isBotSpeaking && speakingMsgIdx === msgIdx) {
        stopBotSpeech();
        return;
      }
      const m = state.botMessages[msgIdx];
      if (m && m.text) speakBotText(m.text, null, null, { msgIdx });
      else showToast('Nothing to read aloud yet', 'error');
      return;
    }
    const plannerOptBtn = t.closest('[data-planner-opt]');
    if (plannerOptBtn) {
      const card = plannerOptBtn.closest('.spici-planner-card');
      const qGroup = plannerOptBtn.closest('.spici-planner-q');
      if (qGroup) {
        qGroup.querySelectorAll('.spici-planner-pill').forEach((btn) => {
          btn.classList.remove('bg-slate-900', 'text-white', 'border-slate-900', 'dark:bg-sky-500', 'dark:border-sky-500');
          btn.classList.add('bg-white', 'text-slate-700', 'border-slate-200');
          delete btn.dataset.selected;
        });
        plannerOptBtn.classList.remove('bg-white', 'text-slate-700', 'border-slate-200');
        plannerOptBtn.classList.add('bg-slate-900', 'text-white', 'border-slate-900', 'dark:bg-sky-500', 'dark:border-sky-500');
        plannerOptBtn.dataset.selected = '1';
      }
      return;
    }
    const plannerSubmitBtn = t.closest('[data-planner-submit]');
    if (plannerSubmitBtn) {
      if (isBotStreaming || isBotThinking) return;
      const card = plannerSubmitBtn.closest('.spici-planner-card');
      if (!card) return;
      const parts = [];
      card.querySelectorAll('.spici-planner-q').forEach((qEl) => {
        const qText = qEl.dataset.plannerQ || '';
        const sel = qEl.querySelector('.spici-planner-pill[data-selected="1"]');
        if (sel) parts.push(`${qText}: ${sel.dataset.plannerOpt}`);
      });
      const compiled = parts.length ? parts.join(' | ') : 'Please recommend the best plan based on these options.';
      const inpEl = document.getElementById('bot-prompt-input');
      const chatForm = document.getElementById('bot-chat-form');
      if (inpEl && chatForm) {
        botPromptDraft = compiled;
        inpEl.value = compiled;
        syncBotComposerActionButtons();
        if (typeof chatForm.requestSubmit === 'function') chatForm.requestSubmit();
        else chatForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      }
      return;
    }
    const starter = t.closest('[data-agent-starter]');
    if (starter) {
      const input = document.getElementById('bot-prompt-input');
      if (!input.value.trim()) {
        input.value = starter.dataset.agentStarter;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      input.focus();
      return;
    }
    const followupChipBtn = t.closest('[data-followup-chip]');
    if (followupChipBtn) {
      if (isBotStreaming || isBotThinking) return;
      const q = String(followupChipBtn.dataset.followupChip || '').trim();
      const inpEl = document.getElementById('bot-prompt-input');
      const chatForm = document.getElementById('bot-chat-form');
      if (q && inpEl && chatForm) {
        inpEl.value = q;
        if (typeof chatForm.requestSubmit === 'function') {
          chatForm.requestSubmit();
        } else {
          chatForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        }
      }
      return;
    }
    const copyMsgBtn = t.closest('[data-copy-msg]');
    if (copyMsgBtn) {
      const m = state.botMessages[Number(copyMsgBtn.dataset.copyMsg)];
      if (m && m.text) { copyTextSafe(formatSpiciTextForExport(m.text)); showToast('Response copied!'); }
      return;
    }
    const rateMsgBtn = t.closest('[data-rate-msg]');
    if (rateMsgBtn) {
      const m = state.botMessages[Number(rateMsgBtn.dataset.rateMsg)];
      const rate = rateMsgBtn.dataset.rate;
      if (m) {
        m.rating = m.rating === rate ? '' : rate;
        saveBotMessageToSession(null, m);
        saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
        if (m.rating) showToast(m.rating === 'good' ? 'Thanks — marked Good response!' : 'Thanks — noted Bad response');
      }
      return;
    }
    const moreMsgBtn = t.closest('[data-more-msg]');
    if (moreMsgBtn) {
      const idx = Number(moreMsgBtn.dataset.moreMsg);
      activeBotMsgMenuIdx = activeBotMsgMenuIdx === idx ? null : idx;
      renderBotView(); if (window.lucide) window.lucide.createIcons();
      return;
    }
    const branchMsgBtn = t.closest('[data-branch-msg]');
    if (branchMsgBtn) {
      const idx = Number(branchMsgBtn.dataset.branchMsg);
      activeBotMsgMenuIdx = null;
      state.botMessages = structuredClone((state.botMessages || []).slice(0, idx + 1));
      state.activeBotSessionId = 'bs-' + Date.now();
      state.botTempMode = false;
      const firstUser = state.botMessages.find((x) => x && x.role === 'user');
      saveBotMessageToSession(firstUser, null);
      saveState(); showToast('Branched into a new chat!'); renderBotView(); if (window.lucide) window.lucide.createIcons();
      const inpEl = document.getElementById('bot-prompt-input'); if (inpEl) inpEl.focus();
      return;
    }
    const shareMsgBtn = t.closest('[data-share-msg]');
    if (shareMsgBtn) {
      const msgIdx = Number(shareMsgBtn.dataset.shareMsg);
      const m = state.botMessages[msgIdx];
      activeBotMsgMenuIdx = null;
      if (m && m.text) {
        let userQuestion = '';
        for (let j = msgIdx - 1; j >= 0; j--) {
          const prev = state.botMessages[j];
          if (prev && prev.role === 'user' && prev.text) {
            userQuestion = prev.text;
            break;
          }
        }
        openSpiciShareCardModal({ botText: m.text, userQuestion });
      }
      renderBotView(); if (window.lucide) window.lucide.createIcons();
      return;
    }
    const pdfMsgBtn = t.closest('[data-export-pdf-msg]');
    if (pdfMsgBtn) {
      const idx = Number(pdfMsgBtn.dataset.exportPdfMsg);
      const m = state.botMessages[idx];
      activeBotMsgMenuIdx = null;
      renderBotView(); if (window.lucide) window.lucide.createIcons();
      if (m && m.text) {
        const w = window.open('', '_blank', 'width=760,height=640');
        if (w) {
          w.document.write(`<!doctype html><html><head><title>Spici AI Export</title><style>body{font-family:system-ui,sans-serif;padding:32px;line-height:1.6;color:#0f172a}h2{margin:0 0 8px}pre,p{white-space:pre-wrap;font-size:14px}</style></head><body><h2>Spici AI Response</h2><p style="color:#64748b;font-size:12px">Exported Today • ${esc(m.time || '')}</p><hr/><p>${esc(m.text)}</p></body></html>`);
          w.document.close();
          w.focus();
          setTimeout(() => w.print(), 250);
        }
      }
      return;
    }
    const repMsgBtn = t.closest('[data-report-msg]');
    if (repMsgBtn) {
      activeBotMsgMenuIdx = null;
      renderBotView(); if (window.lucide) window.lucide.createIcons();
      showToast('Message reported for review. Thank you.');
      return;
    }
    if (activeBotMsgMenuIdx !== null && !t.closest('.bot-msg-more-menu')) {
      activeBotMsgMenuIdx = null;
      renderBotView(); if (window.lucide) window.lucide.createIcons();
    }
    const delKvBtn = t.closest('[data-delete-kv]');
    if (delKvBtn) {
      const kvId = delKvBtn.dataset.deleteKv;
      if (getCurrentUser()) {
        try {
          const d = await spiciApi(`/api/agent/vault/${encodeURIComponent(kvId)}`, { method: 'DELETE' });
          if (Array.isArray(d.vault)) state.knowledgeVault = d.vault;
          saveState(); showToast('Vault note removed'); renderBotView(); if (window.lucide) window.lucide.createIcons();
        } catch (err) { showToast(err.message || 'Could not remove note.', 'error'); }
      } else {
        state.knowledgeVault = state.knowledgeVault.filter((k) => k.id !== kvId);
        saveState(); showToast('Vault note removed'); renderBotView(); if (window.lucide) window.lucide.createIcons();
      }
      return;
    }
    const delMemBtn = t.closest('[data-delete-memory]');
    if (delMemBtn) {
      const memId = delMemBtn.dataset.deleteMemory;
      const owner = getCurrentUser()?.id;
      if (delMemBtn.disabled) return;
      delMemBtn.disabled = true;
      try {
        if (owner) {
          const data = await spiciApi(`/api/agent/memory/${encodeURIComponent(memId)}`, { method: 'DELETE' });
          if (owner !== getCurrentUser()?.id) return;
          if (!Array.isArray(data.memory) || data.memory.some(m => String(m.id) === memId)) throw new Error();
          state.agentMemory = data.memory;
        } else {
          state.agentMemory = (state.agentMemory || []).filter(m => String(m.id) !== memId);
        }
      } catch {
        delMemBtn.disabled = false;
        showToast('Could not remove this memory. Try again.', 'error');
        return;
      }
      saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
      showToast('Memory cleared');
      return;
    }
  });

  document.addEventListener('input', (e) => {
    if (e.target.matches('[data-memory-search]')) {
      const query = e.target.value.trim().toLowerCase();
      const panel = e.target.parentElement;
      let matches = 0;
      for (const button of panel.querySelectorAll('[data-delete-memory]')) {
        const row = button.parentElement;
        const visible = row.textContent.toLowerCase().includes(query);
        row.classList.toggle('hidden', !visible);
        if (visible) matches++;
      }
      panel.querySelector('[data-memory-empty]').hidden = matches > 0;
      return;
    }
    if (!e.target) return;
    if (e.target.matches && e.target.matches('.comment-form input[type="text"]')) {
      const cf = e.target.closest('.comment-form');
      const submitBtn = cf && cf.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = !e.target.value.trim();
      return;
    }
    if (e.target.id === 'messages-chat-input') {
      updateDmComposer(e.target.form);
      return;
    }
    if (e.target.id === 'bot-prompt-input') {
      botPromptDraft = e.target.value;
      syncBotComposerActionButtons();
      return;
    }
    if (e.target.id === 'bot-history-search') {
      state.botHistorySearch = e.target.value;
      const cur = e.target.selectionStart || 0;
      renderBotView(); if (window.lucide) window.lucide.createIcons();
      const el = document.getElementById('bot-history-search');
      if (el) { el.focus(); try { el.setSelectionRange(cur, cur); } catch (err) { } }
      return;
    }
    if (e.target.id === 'bot-settings-search-input') {
      state.botSettingsSearch = e.target.value;
      const cur = e.target.selectionStart || 0;
      renderBotView(); if (window.lucide) window.lucide.createIcons();
      const el = document.getElementById('bot-settings-search-input');
      if (el) { el.focus(); try { el.setSelectionRange(cur, cur); } catch (err) { } }
      return;
    }
    if (e.target.id === 'bot-apps-search') {
      if (!state.spiciSettings) state.spiciSettings = structuredClone(INITIAL_STATE.spiciSettings);
      state.spiciSettings.connectApps.search = e.target.value;
      const cur = e.target.selectionStart || 0;
      renderBotView(); if (window.lucide) window.lucide.createIcons();
      const el = document.getElementById('bot-apps-search');
      if (el) { el.focus(); try { el.setSelectionRange(cur, cur); } catch (err) { } }
      return;
    }
    if (e.target.id === 'bot-auto-search') {
      if (!state.spiciSettings) state.spiciSettings = structuredClone(INITIAL_STATE.spiciSettings);
      state.spiciSettings.automations.search = e.target.value;
      const cur = e.target.selectionStart || 0;
      renderBotView(); if (window.lucide) window.lucide.createIcons();
      const el = document.getElementById('bot-auto-search');
      if (el) { el.focus(); try { el.setSelectionRange(cur, cur); } catch (err) { } }
      return;
    }
    if (e.target.id === 'bot-set-custom-prompt') {
      if (!state.spiciSettings) state.spiciSettings = structuredClone(INITIAL_STATE.spiciSettings);
      state.spiciSettings.customize.customPrompt = e.target.value;
      saveState();
      return;
    }
    if (e.target.id === 'ps-app-lang-search') {
      profileSettingsState.appLangQuery = e.target.value || '';
      const cur = e.target.selectionStart || profileSettingsState.appLangQuery.length;
      renderProfileSettingsModal();
      const el = document.getElementById('ps-app-lang-search');
      if (el) { el.focus(); try { el.setSelectionRange(cur, cur); } catch (_) { } }
      return;
    }
    if (e.target.id === 'ps-content-lang-search') {
      profileSettingsState.contentLangQuery = e.target.value || '';
      const cur = e.target.selectionStart || profileSettingsState.contentLangQuery.length;
      renderProfileSettingsModal();
      const el = document.getElementById('ps-content-lang-search');
      if (el) { el.focus(); try { el.setSelectionRange(cur, cur); } catch (_) { } }
      return;
    }
    if (e.target.id === 'messages-user-search') {
      state.messagesSearchQuery = e.target.value || '';
      const cur = e.target.selectionStart || state.messagesSearchQuery.length;
      renderMessagesView();
      if (window.lucide) window.lucide.createIcons();
      const el = document.getElementById('messages-user-search');
      if (el) { el.focus(); try { el.setSelectionRange(cur, cur); } catch (_) { } }
      return;
    }
    if (e.target.id === 'bot-set-voice-speed') {
      if (!state.spiciSettings) state.spiciSettings = structuredClone(INITIAL_STATE.spiciSettings);
      state.spiciSettings.behavior.voiceSpeed = Number(e.target.value) || 1.03;
      saveState();
      const labelSpan = e.target.previousElementSibling && e.target.previousElementSibling.lastElementChild;
      if (labelSpan) labelSpan.textContent = `${Number(state.spiciSettings.behavior.voiceSpeed).toFixed(2)}x`;
    }
  });

  document.addEventListener('change', (e) => {
    if (!e.target) return;
    const prefKey = e.target.dataset && e.target.dataset.prefSelect;
    if (prefKey) {
      const prefs = getProfilePrefs();
      prefs[prefKey] = e.target.value;
      saveState();
      showToast('Preference saved');
      return;
    }
    if (e.target.id === 'spici-settings-voice-lang') {
      state.aiConfig.voiceLang = e.target.value === 'auto' ? 'en-IN' : e.target.value;
      saveState();
    }
    if (e.target.id === 'bot-voice-overlay-lang' || e.target.id === 'bot-mic-lang-select') {
      state.aiConfig.voiceLang = e.target.value === 'auto' ? 'en-IN' : e.target.value || 'en-IN';
      voiceNoSpeechRetries = 0;
      saveState();
      renderBotView(); if (window.lucide) window.lucide.createIcons();
      showToast(e.target.value === 'auto' ? 'Automatic language detection' : `Recognition hint: ${state.aiConfig.voiceLang}`);
      return;
    }
    if (e.target.id === 'bot-set-dob') {
      if (!state.spiciSettings) state.spiciSettings = structuredClone(INITIAL_STATE.spiciSettings);
      state.spiciSettings.account.dob = e.target.value || '';
      saveState(); showToast('Date of birth saved');
      return;
    }
    if (e.target.id === 'bot-set-app-lang') {
      if (!state.spiciSettings) state.spiciSettings = structuredClone(INITIAL_STATE.spiciSettings);
      state.spiciSettings.account.appLanguage = e.target.value || 'en-IN';
      saveState(); showToast('App language preference updated');
      return;
    }
    if (e.target.id === 'bot-set-personality') {
      if (!state.spiciSettings) state.spiciSettings = structuredClone(INITIAL_STATE.spiciSettings);
      state.spiciSettings.behavior.personality = e.target.value || 'Warm & Wise';
      saveState(); showToast(`Personality set to ${state.spiciSettings.behavior.personality}`);
      return;
    }
    if (e.target.id === 'bot-skill-doc-input') {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      if (!state.spiciSettings) state.spiciSettings = structuredClone(INITIAL_STATE.spiciSettings);
      const ext = (f.name.split('.').pop() || '').toLowerCase();
      if (['txt', 'md', 'csv', 'json'].includes(ext)) {
        const r = new FileReader();
        r.onload = async () => {
          const rawText = String(r.result || '').trim();
          if (getCurrentUser()) {
            try {
              const d = await spiciApi('/api/agent/skills', {
                method: 'POST',
                body: { name: f.name.replace(/\.[^.]+$/, ''), markdown: rawText }
              });
              if (Array.isArray(d.skills)) state.botSkills = d.skills;
              saveState(); showToast(`Skill imported from "${f.name}"`); renderBotView(); if (window.lucide) window.lucide.createIcons();
              return;
            } catch (_) { }
          }
          state.spiciSettings.skills.list.unshift({
            id: 'sk-' + Date.now(),
            name: f.name.replace(/\.[^.]+$/, ''),
            category: 'Uploaded Doc',
            instructions: rawText.slice(0, 600) || `Use attached document "${f.name}" as reference skill.`,
            enabled: true
          });
          saveState(); showToast(`Skill added from "${f.name}"`); renderBotView(); if (window.lucide) window.lucide.createIcons();
        };
        r.readAsText(f);
      } else {
        state.spiciSettings.skills.list.unshift({
          id: 'sk-' + Date.now(),
          name: f.name.replace(/\.[^.]+$/, ''),
          category: ext.toUpperCase() || 'Doc',
          instructions: `Apply structure & guidelines from uploaded file "${f.name}".`,
          enabled: true
        });
        saveState(); showToast(`Document skill "${f.name}" attached`); renderBotView(); if (window.lucide) window.lucide.createIcons();
      }
      return;
    }
    if (e.target && e.target.id === 'bot-media-input') {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      const isVid = String(f.type || '').startsWith('video/');
      if (isVid) {
        pendingBotMedia = { type: 'video', name: f.name, url: URL.createObjectURL(f) };
        renderBotView(); if (window.lucide) window.lucide.createIcons();
      } else {
        const r = new FileReader();
        r.onload = () => { pendingBotMedia = { type: 'image', name: f.name, url: String(r.result || '') }; renderBotView(); if (window.lucide) window.lucide.createIcons(); };
        r.readAsDataURL(f);
      }
    }
    if (e.target && e.target.id === 'bot-vault-doc-input') {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      const r = new FileReader();
      r.onload = async () => {
        const txt = String(r.result || '').trim();
        if (!txt) return;
        const entry = { title: f.name, category: 'Spirituality', tags: f.name.replace(/\.[^.]+$/, ''), content: txt.slice(0, 4000), source: `Uploaded File: ${f.name}` };
        if (getCurrentUser()) {
          try {
            const d = await spiciApi('/api/agent/vault', { method: 'POST', body: entry });
            if (Array.isArray(d.vault)) state.knowledgeVault = d.vault;
          } catch (err) {
            state.knowledgeVault.unshift({ id: 'kv-' + Date.now(), ...entry });
          }
        } else {
          state.knowledgeVault.unshift({ id: 'kv-' + Date.now(), ...entry });
        }
        saveState(); showToast(`Added "${f.name}" to Knowledge Vault!`); renderBotView(); if (window.lucide) window.lucide.createIcons();
      };
      r.readAsText(f);
    }
  });

  // ---------- DELEGATED SUBMITS ----------
  document.addEventListener('submit', async (e) => {
    const wsForm = e.target.closest('#bot-ws-save-form');
    if (wsForm) {
      e.preventDefault();
      const filePath = (document.getElementById('bot-ws-path')?.value || '').trim();
      const content = document.getElementById('bot-ws-content')?.value || '';
      if (!filePath || !getCurrentUser()) return;
      try {
        const d = await spiciApi('/api/agent/workspace', { method: 'POST', body: { filePath, content, projectId: state.activeBotProjectId || '' } });
        if (Array.isArray(d.workspaceFiles)) state.botWorkspaceFiles = d.workspaceFiles;
        state.botWorkspaceNewOpen = false;
        saveState(); showToast(`Saved ${d.filePath}`); renderBotView(); if (window.lucide) window.lucide.createIcons();
      } catch (err) { showToast(err.message || 'Could not save file', 'error'); }
      return;
    }

    const rosterForm = e.target.closest('#bot-roster-add-form');
    if (rosterForm) {
      e.preventDefault();
      const name = (document.getElementById('bot-roster-name')?.value || '').trim();
      const roleTitle = (document.getElementById('bot-roster-role')?.value || '').trim() || 'Specialist';
      const systemPrompt = (document.getElementById('bot-roster-prompt')?.value || '').trim();
      if (!name || !systemPrompt || !getCurrentUser()) return;
      try {
        const d = await spiciApi('/api/agent/bots', { method: 'POST', body: { name, roleTitle, systemPrompt } });
        if (Array.isArray(d.bots)) state.botRoster = d.bots;
        state.botRosterAddingOpen = false;
        saveState(); showToast(`Added teammate "${name}"`); renderBotView(); if (window.lucide) window.lucide.createIcons();
      } catch (err) { showToast(err.message || 'Could not save teammate', 'error'); }
      return;
    }

    const connForm = e.target.closest('#bot-connector-config-form');
    if (connForm) {
      e.preventDefault();
      const connectorId = connForm.dataset.connectorId;
      const endpointUrl = (document.getElementById('bot-conn-url')?.value || '').trim();
      const authHeader = (document.getElementById('bot-conn-auth')?.value || '').trim();
      if (!connectorId || !endpointUrl || !getCurrentUser()) return;
      try {
        const d = await spiciApi('/api/agent/connectors', { method: 'POST', body: { connectorId, endpointUrl, authHeader, enabled: true } });
        if (Array.isArray(d.connectors)) state.botConnectors = d.connectors;
        state.botConnectorEditingId = '';
        saveState(); showToast(`Connected ${connectorId}!`); renderBotView(); if (window.lucide) window.lucide.createIcons();
      } catch (err) { showToast(err.message || 'Could not save connector', 'error'); }
      return;
    }

    const addSkillForm = e.target.closest('#bot-add-skill-form');
    if (addSkillForm) {
      e.preventDefault();
      const name = (document.getElementById('bot-skill-name')?.value || '').trim();
      const triggerCmd = (document.getElementById('bot-skill-trigger')?.value || '').trim();
      const inst = (document.getElementById('bot-skill-inst')?.value || '').trim();
      if (!name || !inst) return;
      if (!state.spiciSettings) state.spiciSettings = structuredClone(INITIAL_STATE.spiciSettings);
      if (getCurrentUser()) {
        try {
          const d = await spiciApi('/api/agent/skills', { method: 'POST', body: { name, triggerCmd, instructions: inst, category: 'Personal' } });
          if (Array.isArray(d.skills)) state.botSkills = d.skills;
        } catch (err) { showToast(err.message || 'Could not save skill', 'error'); }
      } else {
        state.spiciSettings.skills.list.unshift({ id: 'sk-' + Date.now(), name, triggerCmd, category: 'Personal', instructions: inst, enabled: true });
      }
      state.spiciSettings.skills.addingOpen = false;
      saveState(); showToast(`Skill "${name}" saved`); renderBotView(); if (window.lucide) window.lucide.createIcons();
      return;
    }

    const addAutoForm = e.target.closest('#bot-add-auto-form');
    if (addAutoForm) {
      e.preventDefault();
      const title = (document.getElementById('bot-auto-title')?.value || '').trim();
      const category = document.getElementById('bot-auto-cat-sel')?.value || 'Research';
      const scheduleType = document.getElementById('bot-auto-sched-type')?.value || 'daily';
      const botId = document.getElementById('bot-auto-bot-sel')?.value || 'coordinator';
      const schedule = (document.getElementById('bot-auto-schedule')?.value || '').trim() || scheduleType;
      const prompt = (document.getElementById('bot-auto-prompt')?.value || '').trim();
      if (!title || !prompt) return;
      if (!state.spiciSettings) state.spiciSettings = structuredClone(INITIAL_STATE.spiciSettings);
      if (getCurrentUser()) {
        try {
          const d = await spiciApi('/api/agent/routines', {
            method: 'POST',
            body: { title, category, scheduleType, scheduleExpr: schedule, botId, prompt, enabled: true }
          });
          if (Array.isArray(d.routines)) state.botRoutines = d.routines;
        } catch (err) { showToast(err.message || 'Could not save routine', 'error'); }
      } else {
        state.spiciSettings.automations.list.unshift({ id: 'auto-' + Date.now(), title, category, schedule, prompt, enabled: true });
      }
      state.spiciSettings.automations.addingOpen = false;
      saveState(); showToast(`Routine "${title}" saved`); renderBotView(); if (window.lucide) window.lucide.createIcons();
      return;
    }

    const utrForm = e.target.closest('#bot-utr-submit-form');
    if (utrForm) {
      e.preventDefault();
      const utr = (document.getElementById('bot-utr-input')?.value || '').trim();
      const order = state.billingCheckoutOrder;
      if (!order || !/^\d{12}$/.test(utr)) {
        showToast('Please enter a valid 12-digit numeric UTR.', 'error');
        return;
      }
      spiciApi('/api/billing/submit-utr', {
        method: 'POST',
        body: { orderId: order.id, utr }
      }).then((d) => {
        showToast(d.message || '12-digit UTR submitted for admin verification');
        state.billingCheckoutOrder = null;
        state.botUpgradeOpen = false;
        return spiciApi('/api/billing/me');
      }).then((m) => {
        if (m && m.success) state.billingMe = m;
        saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
      }).catch((err) => showToast(err.message || 'Failed to submit UTR', 'error'));
      return;
    }

    const feedbackForm = e.target.closest('#bot-help-feedback-form');
    if (feedbackForm) {
      e.preventDefault();
      const fb = (document.getElementById('bot-help-feedback-text')?.value || '').trim();
      if (!fb) return;
      state.botHelpOpen = false;
      saveState(); showToast('Feedback sent to Spici R&D team — thank you!'); renderBotView(); if (window.lucide) window.lucide.createIcons();
      return;
    }

    const projForm = e.target.closest('#bot-new-project-form');
    if (projForm) {
      e.preventDefault();
      const pInp = document.getElementById('bot-new-project-input');
      const name = pInp ? pInp.value.trim() : '';
      if (!name) return;
      if (!Array.isArray(state.botProjects)) state.botProjects = [];
      const proj = { id: 'proj-' + Date.now(), name };
      state.botProjects.unshift(proj);
      state.activeBotProjectId = proj.id;
      state.botNewProjectOpen = false;
      state.botProjectViewOpen = true;
      state.botPanelOpen = false;
      saveState(); showToast(`Project "${name}" opened`); renderBotView(); if (window.lucide) window.lucide.createIcons();
      return;
    }

    const botForm = e.target.closest('#bot-chat-form');
    if (botForm) {
      e.preventDefault();
      if (isBotStreaming) { showToast('Please wait for the current response to finish or start a New chat.'); return; }
      const inp = document.getElementById('bot-prompt-input');
      const txt = inp ? inp.value.trim() : '';
      if (!txt && !pendingBotMedia) return;

      // Quick @action mentions inside Spici Bot
      const low = txt.toLowerCase();
      if (low === '@vault' || low === '@config') {
        state.botPanelOpen = true; state.botProjectViewOpen = false; saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
      }
      if (low === '@clear' || low === '@reset') {
        state.botMessages = []; pendingBotMedia = null; saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons(); return;
      }
      const navMatch = low.match(/^@(feed|explore|search|reels|dashboard)$/);
      if (navMatch) {
        state.appTab = navMatch[1]; saveState(); renderAll(); return;
      }

      const mediaCopy = pendingBotMedia ? { ...pendingBotMedia } : null;
      const prevHistory = (state.botMessages || [])
        .filter((m) => m && m.text && !m.statusText && !/^(?:Live (?:AI|Gemini AI) (?:could not process|is geo-blocked)|Google Gemini API (?:credits|rate)|GEMINI_API_KEY is invalid)/i.test(String(m.text).trim()))
        .slice(-12)
        .map((m) => ({ role: m.role, text: m.text }));
      const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const userMsg = { id: 'bm-u-' + Date.now(), role: 'user', text: txt || `Uploaded ${mediaCopy.type}: ${mediaCopy.name}`, media: mediaCopy, time: nowLabel };
      state.botMessages.push(userMsg);
      pendingBotMedia = null;
      botPromptDraft = '';
      if (inp) inp.value = '';
      syncBotComposerActionButtons();

      const activeProjObj = (state.botProjects || []).find((p) => p.id === state.activeBotProjectId);
      const cust = (state.spiciSettings && state.spiciSettings.customize) || {};
      const beh = (state.spiciSettings && state.spiciSettings.behavior) || {};
      const activeSkills = ((state.spiciSettings && state.spiciSettings.skills && state.spiciSettings.skills.list) || [])
        .filter((sk) => sk.enabled)
        .map((sk) => `${sk.name}: ${sk.instructions}`);
      const presetDescMap = {
        concise: 'Response style preset: Concise (short, bulleted, high-signal).',
        formal: 'Response style preset: Formal (scholarly, precise tone).',
        tutor: 'Response style preset: Tutor (step-by-step intuitive teaching).',
        comprehensive: 'Response style preset: Comprehensive (deep, structured synthesis).'
      };
      const combinedStyleRule = [
        (state.aiConfig && state.aiConfig.styleRule) || '',
        beh.personality ? `Personality tone: ${beh.personality}` : '',
        cust.preset === 'custom' && cust.customPrompt ? `Custom instructions: ${cust.customPrompt}` : (presetDescMap[cust.preset] || ''),
        activeSkills.length ? `Active Personal Skills:\n- ${activeSkills.join('\n- ')}` : '',
        activeProjObj ? `Active Project Focus: ${activeProjObj.name}` : ''
      ].filter(Boolean).join('\n');

      const me = getCurrentUser();
      if (me) {
        if (!state.botTempMode && !state.activeBotSessionId) {
          state.activeBotSessionId = 'bs-' + Date.now();
        }
        const reqSeq = ++activeBotRequestSeq;
        isBotStreaming = true;
        if (spiciVoiceMode) isBotThinking = true;
        const msgId = 'bm-b-' + Date.now();
        const botMsg = { id: msgId, role: 'bot', text: '', statusText: '', sources: [], steps: [], actionsTaken: [], time: nowLabel };
        state.botMessages.push(botMsg);
        renderBotView(); if (window.lucide) window.lucide.createIcons();
        const autoScrollOn = !(state.spiciSettings && state.spiciSettings.behavior && state.spiciSettings.behavior.autoScroll === false);
        const scrollBot = () => {
          if (!autoScrollOn) return;
          const listEl = document.getElementById('bot-messages-list');
          if (listEl) listEl.scrollTop = listEl.scrollHeight;
        };
        scrollBot();

        const handleAgentSuccess = async (payload) => {
          if (reqSeq !== activeBotRequestSeq) return;
          if (payload && payload.geminiModel === 'geo-blocked-fallback' && state.aiConfig && state.aiConfig.geminiKey && state.aiConfig.geminiKey.trim()) {
            const browserGemini = await askLiveGeminiIfConfigured(txt, mediaCopy, null, prevHistory);
            if (browserGemini && browserGemini.text) {
              payload = { ...payload, reply: browserGemini.text, sources: browserGemini.sources || ['Spici AI'], geminiModel: 'browser-gemini' };
            }
          }
          isBotStreaming = false;
          isBotThinking = false;
          const currentLastMsg = state.botMessages.length ? state.botMessages[state.botMessages.length - 1] : null;
          const isLatestTurn = !currentLastMsg || currentLastMsg.id === msgId;
          const target = state.botMessages.find((m) => m.id === msgId);
          if (payload.session && Array.isArray(payload.session.messages) && payload.session.messages.length && !state.botTempMode && isLatestTurn) {
            state.botMessages = structuredClone(payload.session.messages);
            state.activeBotSessionId = payload.session.id;
          } else {
            if (target) {
              target.statusText = '';
              target.text = payload.reply;
              target.sources = Array.isArray(payload.sources) ? payload.sources : [];
              target.citations = Array.isArray(payload.citations) ? payload.citations : [];
              target.comparisonLabel = payload.comparisonLabel || null;
              target.suggestedRealm = payload.suggestedRealm || 'spirituality';
              target.suggestedTopic = payload.suggestedTopic || 'Spirituality';
              target.steps = payload.steps || [];
              target.actionsTaken = payload.actionsTaken || [];
              target.documents = payload.documents || [];
              target.images = payload.images || [];
              target.modelUsed = 'Spici AI';
            }
            if (!state.botTempMode) {
              saveBotMessageToSession(userMsg, target);
            }
          }
          const spokenDetected = detectInputLanguage(txt);
          const resolvedLang = (payload.lang && payload.lang !== 'en-IN')
            ? payload.lang
            : ((spokenDetected && spokenDetected !== 'en-IN') ? spokenDetected : detectInputLanguage(payload.reply || ''));
          if (spiciVoiceMode) {
            const explicitSwitch = /\b(?:speak|talk|reply|answer|chat|explain|say|write)\s+(?:to\s+me\s+)?in\s+(?:english|telugu|hindi|tamil|kannada|malayalam|bengali|marathi|gujarati)\b/i.test(txt);
            if (explicitSwitch || (resolvedLang && resolvedLang !== 'en-IN')) {
              voiceModeSessionLang = resolvedLang || 'en-IN';
            }
          }
          if (Array.isArray(payload.sessions)) state.botSessions = payload.sessions;
          if (Array.isArray(payload.memory)) state.agentMemory = payload.memory;
          if (Array.isArray(payload.vault)) state.knowledgeVault = payload.vault;
          if (Array.isArray(payload.workspaceFiles)) state.botWorkspaceFiles = payload.workspaceFiles;
          if (Array.isArray(payload.approvals)) state.botApprovals = payload.approvals;
          if (payload.state) applyServerSnapshot(payload.state);
          if (payload.session && payload.session.id) state.activeBotSessionId = payload.session.id;

          const navAction = (payload.actionsTaken || []).find((a) => a.type === 'navigate_tab' && a.tab);
          saveState();
          if (navAction && navAction.tab !== 'bot') {
            state.appTab = navAction.tab;
            saveState();
            renderAll();
            showToast(`Opened ${navAction.tab}`);
          } else {
            renderBotView(); if (window.lucide) window.lucide.createIcons();
            scrollBot();
          }
          if (spiciVoiceMode || (state.aiConfig && state.aiConfig.autoSpeak)) {
            const fIdx = state.botMessages.findIndex((m) => m.id === msgId);
            const spokenIdx = fIdx >= 0 ? fIdx : Math.max(0, state.botMessages.length - 1);
            speakBotText(payload.reply, resolvedLang || payload.lang, () => { if (spiciVoiceMode) startVoiceModeListening(); }, { msgIdx: spokenIdx });
          }
        };

        const detectedUtteranceLang = detectInputLanguage(txt);
        const activePreferredLang = (detectedUtteranceLang && detectedUtteranceLang !== 'en-IN')
          ? detectedUtteranceLang
          : (spiciVoiceMode ? (voiceModeSessionLang || 'en-IN') : ((state.aiConfig && state.aiConfig.voiceLang) || 'en-IN'));
        if (spiciVoiceMode && detectedUtteranceLang === 'te-IN') {
          voiceModeSessionLang = 'te-IN';
        }

        let lastStreamRenderAt = 0;
        let hasRenderedFirstToken = false;
        streamLangGraphAgent({
          sessionId: state.botTempMode ? null : state.activeBotSessionId,
          message: txt,
          history: prevHistory,
          media: mediaCopy && mediaCopy.type === 'image' ? mediaCopy : null,
          modelMode: 'auto',
          styleRule: combinedStyleRule,
          tempMode: Boolean(state.botTempMode),
          customApiKey: (state.aiConfig && state.aiConfig.geminiKey) || '',
          botId: state.activeBotId || 'coordinator',
          teamMode: Boolean(state.botTeamMode),
          approvalMode: state.botApprovalMode !== false,
          preferredLang: activePreferredLang,
          voiceMode: Boolean(spiciVoiceMode),
          onToken: (delta) => {
            if (!delta) return;
            const target = state.botMessages.find((m) => m.id === msgId);
            if (!target) return;
            target.statusText = '';
            target.text = (target.text || '') + delta;
            const now = Date.now();
            if (!hasRenderedFirstToken || now - lastStreamRenderAt >= 45) {
              hasRenderedFirstToken = true;
              lastStreamRenderAt = now;
              renderBotView(); if (window.lucide) window.lucide.createIcons();
              scrollBot();
            }
          }
        }).then(handleAgentSuccess).catch(async (err) => {
          if (reqSeq !== activeBotRequestSeq) return;
          if (err && err.name === 'AbortError') {
            isBotStreaming = false; isBotThinking = false;
            const target = state.botMessages.find((m) => m.id === msgId);
            if (target) { target.statusText = ''; if (!target.text) target.text = 'Request timed out. Please try sending your question again.'; }
            renderBotView(); if (window.lucide) window.lucide.createIcons(); scrollBot();
            showToast('Response timed out - please retry.', 'error'); return;
          }
          if (err && err.status === 429) {
            isBotStreaming = false;
            isBotThinking = false;
            const target = state.botMessages.find((m) => m.id === msgId);
            if (target) {
              target.statusText = '';
              target.text = err.message || 'Rate limit exceeded. Max 20 @spici requests per hour.';
            }
            renderBotView(); if (window.lucide) window.lucide.createIcons();
            scrollBot();
            showToast(err.message || 'Rate limit exceeded.', 'error');
            return;
          }
          const fallbackBody = {
            sessionId: state.botTempMode ? null : state.activeBotSessionId,
            message: txt,
            history: prevHistory,
            media: mediaCopy && mediaCopy.type === 'image' ? mediaCopy : null,
            modelMode: 'auto',
            styleRule: combinedStyleRule,
            tempMode: Boolean(state.botTempMode),
            customApiKey: (state.aiConfig && state.aiConfig.geminiKey) || '',
            botId: state.activeBotId || 'coordinator',
            teamMode: Boolean(state.botTeamMode),
            approvalMode: state.botApprovalMode !== false,
            preferredLang: activePreferredLang,
            voiceMode: Boolean(spiciVoiceMode),
            networkProfile: getClientNetworkProfile()
          };
          try {
            const fallbackPayload = await spiciApi('/api/agent/chat', { method: 'POST', body: fallbackBody });
            handleAgentSuccess(fallbackPayload);
            return;
          } catch (_) { }

          // If session cookie expired on Render/mobile proxy, fall back to stateless guest-chat instead of offline canned text
          try {
            const guestPayload = await spiciApi('/api/agent/guest-chat', { method: 'POST', body: fallbackBody });
            handleAgentSuccess(guestPayload);
            return;
          } catch (_) { }

          isBotStreaming = false;
          isBotThinking = false;
          const fallbackRes = generateSpiciBotReply(txt, mediaCopy, null);
          const target = state.botMessages.find((m) => m.id === msgId);
          const cleanedFallback = String(fallbackRes.text || '').replace(/^(?:namaste[,\s!.:-]*(?:ala\s+vun+aru\??)?\s*)/i, '').trim();
          const finalFallback = prevHistory.length === 0
            ? (cleanedFallback ? 'Namaste🙏\n\n' + cleanedFallback : 'Namaste🙏')
            : fallbackRes.text;
          if (target) {
            target.statusText = '';
            target.text = finalFallback;
            target.sources = fallbackRes.sources;
            target.modelUsed = 'Spici AI';
          }
          saveBotMessageToSession(userMsg, target);
          saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
          scrollBot();
          showToast('Used offline fallback: ' + (err.message || 'network issue'), 'error');
          if (spiciVoiceMode || (state.aiConfig && state.aiConfig.autoSpeak)) {
            const fIdx = state.botMessages.findIndex((m) => m.id === msgId);
            const spokenIdx = fIdx >= 0 ? fIdx : Math.max(0, state.botMessages.length - 1);
            speakBotText(finalFallback, fallbackRes.lang, () => { if (spiciVoiceMode) startVoiceModeListening(); }, { msgIdx: spokenIdx });
          }
        });
        return;
      }

      const guestCountKey = 'spici_guest_ai_count';
      let guestCount = 0;
      try { guestCount = Number(localStorage.getItem(guestCountKey) || 0); } catch { }
      if (guestCount >= 3) {
        state.botMessages.pop();
        saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
        showToast("Sign in to join today's conversation");
        switchMode('website', 'signin');
        return;
      }

      const ensureFirstTurnGreeting = (replyTxt) => {
        if (prevHistory.length > 0) return replyTxt;
        const s = String(replyTxt || '').replace(/^(?:namaste[,\s!.:-]*(?:ala\s+vun+aru\??)?\s*)/i, '').trim();
        return s ? 'Namaste🙏\n\n' + s : 'Namaste🙏';
      };

      if (!state.botTempMode && !state.activeBotSessionId) {
        state.activeBotSessionId = 'bs-' + Date.now();
      }
      isBotStreaming = true;
      if (spiciVoiceMode) isBotThinking = true;
      const msgId = 'bm-b-' + Date.now();
      const botMsg = { id: msgId, role: 'bot', text: '', statusText: '', sources: [], time: nowLabel };
      state.botMessages.push(botMsg);
      renderBotView(); if (window.lucide) window.lucide.createIcons();

      const guestDetectedLang = detectInputLanguage(txt);
      const guestPreferredLang = (guestDetectedLang && guestDetectedLang !== 'en-IN')
        ? guestDetectedLang
        : (spiciVoiceMode ? (voiceModeSessionLang || 'en-IN') : ((state.aiConfig && state.aiConfig.voiceLang) || 'en-IN'));
      if (spiciVoiceMode && guestDetectedLang === 'te-IN') {
        voiceModeSessionLang = 'te-IN';
      }

      spiciApi('/api/agent/guest-chat', {
        method: 'POST',
        body: {
          message: txt,
          history: prevHistory,
          media: mediaCopy && mediaCopy.type === 'image' ? mediaCopy : null,
          modelMode: 'auto',
          styleRule: combinedStyleRule,
          customApiKey: (state.aiConfig && state.aiConfig.geminiKey) || '',
          preferredLang: guestPreferredLang,
          voiceMode: Boolean(spiciVoiceMode),
          networkProfile: getClientNetworkProfile()
        }
      }).then(async (payload) => {
        try { localStorage.setItem(guestCountKey, String(guestCount + 1)); } catch { }
        isBotStreaming = false;
        isBotThinking = false;
        if (payload && payload.geminiModel === 'geo-blocked-fallback' && state.aiConfig && state.aiConfig.geminiKey && state.aiConfig.geminiKey.trim()) {
          const browserGemini = await askLiveGeminiIfConfigured(txt, mediaCopy, null, prevHistory);
          if (browserGemini && browserGemini.text) {
            payload = { ...payload, reply: browserGemini.text, sources: browserGemini.sources || ['Spici AI'] };
          }
        }
        const target = state.botMessages.find((m) => m.id === msgId);
        const finalTxt = ensureFirstTurnGreeting(payload.reply);
        const resolvedGuestLang = (payload.lang && payload.lang !== 'en-IN')
          ? payload.lang
          : ((guestDetectedLang && guestDetectedLang !== 'en-IN') ? guestDetectedLang : detectInputLanguage(finalTxt || ''));
        if (spiciVoiceMode && resolvedGuestLang && resolvedGuestLang !== 'en-IN') {
          voiceModeSessionLang = resolvedGuestLang;
        }
        if (target) {
          target.statusText = '';
          target.text = finalTxt;
          target.sources = payload.sources || [];
          target.citations = Array.isArray(payload.citations) ? payload.citations : [];
          target.comparisonLabel = payload.comparisonLabel || null;
          target.steps = payload.steps || [];
          target.actionsTaken = payload.actionsTaken || [];
          target.documents = payload.documents || [];
          target.images = payload.images || [];
          target.modelUsed = 'Spici AI';
        }
        saveBotMessageToSession(userMsg, target);
        saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
        const listEl = document.getElementById('bot-messages-list');
        if (listEl) listEl.scrollTop = listEl.scrollHeight;
        if (spiciVoiceMode || (state.aiConfig && state.aiConfig.autoSpeak)) {
          const fIdx = state.botMessages.findIndex((m) => m.id === msgId);
          const spokenIdx = fIdx >= 0 ? fIdx : Math.max(0, state.botMessages.length - 1);
          speakBotText(finalTxt, resolvedGuestLang || payload.lang, () => { if (spiciVoiceMode) startVoiceModeListening(); }, { msgIdx: spokenIdx });
        }
      }).catch(async (err) => {
        isBotStreaming = false;
        isBotThinking = false;
        if (err && (err.status === 429 || /Sign in to join/i.test(err.message || ''))) {
          const target = state.botMessages.find((m) => m.id === msgId);
          if (target) { target.statusText = ''; target.text = "Sign in to join today's conversation."; }
          renderBotView(); if (window.lucide) window.lucide.createIcons();
          showToast("Sign in to join today's conversation");
          switchMode('website', 'signin');
          return;
        }
        const fallbackRes = generateSpiciBotReply(txt, mediaCopy, null);
        const hasLiveKey = Boolean(state.aiConfig && state.aiConfig.geminiKey && state.aiConfig.geminiKey.trim());
        const resolved = hasLiveKey
          ? await askLiveGeminiIfConfigured(txt, mediaCopy, fallbackRes, prevHistory)
          : ((await fetchWikipediaSummary(txt, fallbackRes.lang)) || fallbackRes);
        const finalTxt = ensureFirstTurnGreeting(resolved.text);
        const target = state.botMessages.find((m) => m.id === msgId);
        if (target) {
          target.statusText = '';
          target.text = finalTxt;
          target.sources = resolved.sources || [];
          target.modelUsed = 'Spici AI';
        }
        saveBotMessageToSession(userMsg, target);
        saveState(); renderBotView(); if (window.lucide) window.lucide.createIcons();
        const listEl = document.getElementById('bot-messages-list');
        if (listEl) listEl.scrollTop = listEl.scrollHeight;
        if (spiciVoiceMode || (state.aiConfig && state.aiConfig.autoSpeak)) {
          const fIdx = state.botMessages.findIndex((m) => m.id === msgId);
          const spokenIdx = fIdx >= 0 ? fIdx : Math.max(0, state.botMessages.length - 1);
          speakBotText(finalTxt, resolved.lang || fallbackRes.lang, () => { if (spiciVoiceMode) startVoiceModeListening(); }, { msgIdx: spokenIdx });
        }
      });
      return;
    }

    const styleForm = e.target.closest('#bot-style-form');
    if (styleForm) {
      e.preventDefault();
      state.aiConfig.botName = document.getElementById('bot-cfg-name').value.trim() || 'Spici AI';
      state.aiConfig.styleRule = document.getElementById('bot-cfg-style').value.trim() || state.aiConfig.styleRule;
      const micSel = document.getElementById('bot-mic-lang-select');
      if (micSel) state.aiConfig.voiceLang = micSel.value === 'auto' ? 'en-IN' : micSel.value;
      const gk = document.getElementById('bot-cfg-gemini-key');
      if (gk) state.aiConfig.geminiKey = gk.value.trim();
      saveState(); showToast('Spici AI style, language & config saved!'); renderBotView(); if (window.lucide) window.lucide.createIcons();
      return;
    }

    const kvForm = e.target.closest('#bot-vault-add-form');
    if (kvForm) {
      e.preventDefault();
      const title = document.getElementById('kv-title').value.trim();
      const category = document.getElementById('kv-category').value;
      const tags = document.getElementById('kv-tags').value.trim();
      const content = document.getElementById('kv-content').value.trim();
      const source = document.getElementById('kv-source').value.trim() || 'Spici Founder Vault';
      if (!title || !content) return;
      if (getCurrentUser()) {
        spiciApi('/api/agent/vault', { method: 'POST', body: { title, category, tags, content, source } })
          .then((d) => {
            if (Array.isArray(d.vault)) state.knowledgeVault = d.vault;
            saveState(); showToast('Saved to Knowledge Vault!'); renderBotView(); if (window.lucide) window.lucide.createIcons();
          })
          .catch(() => {
            state.knowledgeVault.unshift({ id: 'kv-' + Date.now(), title, category, tags, content, source });
            saveState(); showToast('Added to Knowledge Vault!'); renderBotView(); if (window.lucide) window.lucide.createIcons();
          });
      } else {
        state.knowledgeVault.unshift({ id: 'kv-' + Date.now(), title, category, tags, content, source });
        saveState(); showToast('Added to Knowledge Vault!'); renderBotView(); if (window.lucide) window.lucide.createIcons();
      }
      return;
    }
    // DM Send (Messages Page + Modal fallback, Optimistic Instant Send)
    const msgForm = e.target.closest('#messages-send-form') || e.target.closest('#dm-send-form');
    if (msgForm) {
      e.preventDefault();
      const me = getCurrentUser(); if (!me) return;
      const inp = msgForm.querySelector('#messages-chat-input, #dm-input');
      const txt = inp ? inp.value.trim() : '';
      const draft = dmDraft?.key === msgForm.dataset.dmKey ? dmDraft : null;
      if ((!txt && !draft) || draft?.sending) return;
      const peerId = msgForm.dataset.peerId || state.activeDmPartnerId || (msgForm.dataset.dmKey || '').split('::').find((id) => id !== me.id);
      if (!peerId) return;
      const key = [me.id, peerId].sort().join('::');
      if (draft) {
        if (key !== draft.key) return;
        draft.sending = true;
        updateDmComposer(msgForm);
        const body = new FormData();
        body.append('peerId', peerId);
        body.append('text', txt);
        body.append('file', draft.file);
        try {
          const res = await fetch('/api/dms', { method: 'POST', body });
          const result = await res.json();
          if (!res.ok || !result.state) throw new Error(result.error || 'Attachment failed.');
          if (dmDraft === draft) dmDraft = null;
          if (state.currentUserId !== me.id) return;
          applyServerSnapshot(result.state);
          saveState();
          if (state.appTab === 'messages') {
            renderMessagesView();
            window.lucide?.createIcons();
          }
        } catch (err) {
          draft.sending = false;
          const form = document.getElementById('messages-send-form');
          if (form) updateDmComposer(form);
          showToast(err.message || 'Attachment failed.', 'error');
        }
        return;
      }
      if (!state.dms) state.dms = {};
      if (!Array.isArray(state.dms[key])) state.dms[key] = [];
      const nowTs = Date.now();
      const timeLabel = formatIstTime(nowTs);
      state.dms[key].push({ fromId: me.id, text: txt, time: timeLabel, createdTs: nowTs });
      if (inp) inp.value = '';
      saveState();
      renderMessagesView();
      if (window.lucide) window.lucide.createIcons();
      const chatInp = document.getElementById('messages-chat-input');
      if (chatInp) chatInp.focus();
      spiciApi('/api/dms', { method: 'POST', body: { peerId, text: txt } })
        .then((data) => {
          applyServerSnapshot(data.state);
          saveState();
          if (state.appTab === 'messages') {
            renderMessagesView();
            if (window.lucide) window.lucide.createIcons();
            const ci = document.getElementById('messages-chat-input');
            if (ci) ci.focus();
          }
        })
        .catch((err) => showToast(err.message || 'Failed to send message.', 'error'));
      return;
    }

    // Founder Admin Answer Query -> publishes to Community Archive
    const ansForm = e.target.closest('.admin-answer-query-form');
    if (ansForm) {
      e.preventDefault();
      const qid = ansForm.dataset.queryId;
      const inp = ansForm.querySelector('input');
      const ans = inp.value.trim(); if (!ans) return;
      spiciApi(`/api/queries/${encodeURIComponent(qid)}/answer`, { method: 'POST', body: { answer: ans } })
        .then((data) => {
          applyServerSnapshot(data.state);
          saveState(); showToast('Answer published to Community Archive!'); renderAll();
        })
        .catch((err) => showToast(err.message || 'Failed to publish answer.', 'error'));
      return;
    }

    const pwChangeForm = e.target.closest('#ps-change-password-form');
    if (pwChangeForm) {
      e.preventDefault();
      const curPw = (document.getElementById('ps-cur-pw')?.value || '');
      const newPw = (document.getElementById('ps-new-pw')?.value || '');
      const confPw = (document.getElementById('ps-confirm-pw')?.value || '');
      if (newPw.length < 8) { showToast('New password must be at least 8 characters.', 'error'); return; }
      if (newPw !== confPw) { showToast('New passwords do not match.', 'error'); return; }
      spiciApi('/api/auth/change-password', { method: 'PUT', body: { currentPassword: curPw, newPassword: newPw } })
        .then((d) => {
          pwChangeForm.reset();
          showToast(d.message || 'Password updated!');
        })
        .catch((err) => showToast(err.message || 'Could not change password.', 'error'));
      return;
    }
    const chatPassForm = e.target.closest('#ps-chat-passcode-form');
    if (chatPassForm) {
      e.preventDefault();
      const code = (document.getElementById('ps-chat-passcode-input')?.value || '').trim();
      if (!/^\d{4,6}$/.test(code)) { showToast('Enter a 4 to 6 digit passcode.', 'error'); return; }
      const prefs = getProfilePrefs();
      prefs.chatPasscode = code;
      saveState();
      chatPassForm.reset();
      showToast('Chat passcode saved!');
      renderProfileSettingsModal();
      return;
    }

    const reelForm = e.target.closest('.reel-comment-form');
    if (reelForm) {
      e.preventDefault();
      const me = requireAuth('comment on reels'); if (!me) return;
      const inp = reelForm.querySelector('input');
      const txt = inp.value.trim(); if (!txt) return;
      const flag = checkContentSafety(txt); if (flag) { showToast(flag, 'error'); return; }
      const rid = reelForm.dataset.reelComment;
      const reel = (state.reels || []).find((r) => r.id === rid);
      if (!reel) return;
      if (!Array.isArray(reel.comments)) reel.comments = [];
      const replyTarget = getReplyTarget('reel', rid);
      const prevComments = structuredClone(reel.comments);
      inp.value = '';

      if (replyTarget && replyTarget.commentId) {
        const parentC = reel.comments.find((c) => c && c.id === replyTarget.commentId);
        if (parentC) {
          if (!Array.isArray(parentC.replies)) parentC.replies = [];
          parentC.replies.push({
            id: 'tmp-rcr-' + Date.now(),
            authorId: me.id,
            text: txt,
            replyToUsername: replyTarget.username || '',
            time: 'Just now',
            createdTs: Date.now(),
            likes: []
          });
        }
        clearReplyTarget('reel', rid);
        saveState();
        refreshVisibleViewsAfterMutation('', rid);
        spiciApi(`/api/reels/${encodeURIComponent(rid)}/comments/${encodeURIComponent(replyTarget.commentId)}/reply`, {
          method: 'POST',
          body: { text: txt, replyToUsername: replyTarget.username || '' }
        })
          .then((data) => {
            applyServerSnapshot(data.state);
            saveState();
            refreshVisibleViewsAfterMutation('', rid);
          })
          .catch((err) => {
            reel.comments = prevComments;
            saveState();
            refreshVisibleViewsAfterMutation('', rid);
            showToast(err.message || 'Failed to post reply.', 'error');
          });
      } else {
        reel.comments.push({
          id: 'tmp-rc-' + Date.now(),
          authorId: me.id,
          text: txt,
          time: 'Just now',
          createdTs: Date.now(),
          likes: [],
          replies: []
        });
        saveState();
        refreshVisibleViewsAfterMutation('', rid);
        spiciApi(`/api/reels/${encodeURIComponent(rid)}/comment`, { method: 'POST', body: { text: txt } })
          .then((data) => {
            applyServerSnapshot(data.state);
            saveState();
            refreshVisibleViewsAfterMutation('', rid);
          })
          .catch((err) => {
            reel.comments = prevComments;
            saveState();
            refreshVisibleViewsAfterMutation('', rid);
            showToast(err.message || 'Failed to comment.', 'error');
          });
      }
      return;
    }

    const form = e.target.closest('.comment-form');
    if (!form) return;
    e.preventDefault();
    const me = requireAuth('reply'); if (!me) return;
    if (!checkRateLimit('comments', 120)) { showToast('Rate limit reached. Please pause briefly.', 'error'); return; }
    const input = form.querySelector('input');
    const text = input.value.trim(); if (!text) return;
    const flag = checkContentSafety(text); if (flag) { showToast(flag, 'error'); return; }
    const postId = form.dataset.commentPost;
    const p = state.posts.find((x) => x.id === postId); if (!p) return;
    if (!Array.isArray(p.comments)) p.comments = [];
    const replyTarget = getReplyTarget('post', postId);
    const prevComments = structuredClone(p.comments);
    input.value = '';

    if (replyTarget && replyTarget.commentId) {
      const parentC = p.comments.find((c) => c && c.id === replyTarget.commentId);
      if (parentC) {
        if (!Array.isArray(parentC.replies)) parentC.replies = [];
        parentC.replies.push({
          id: 'tmp-cr-' + Date.now(),
          authorId: me.id,
          text,
          replyToUsername: replyTarget.username || '',
          time: 'Just now',
          createdTs: Date.now(),
          likes: []
        });
      }
      clearReplyTarget('post', postId);
      saveState();
      refreshVisibleViewsAfterMutation(postId);
      spiciApi(`/api/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(replyTarget.commentId)}/reply`, {
        method: 'POST',
        body: { text, replyToUsername: replyTarget.username || '' }
      })
        .then((data) => {
          applyServerSnapshot(data.state);
          saveState();
          refreshVisibleViewsAfterMutation(postId);
        })
        .catch((err) => {
          p.comments = prevComments;
          saveState();
          refreshVisibleViewsAfterMutation(postId);
          showToast(err.message || 'Could not post reply.', 'error');
        });
      return;
    }

    p.comments.push({
      id: 'tmp-c-' + Date.now(),
      authorId: me.id,
      text,
      time: 'Just now',
      createdTs: Date.now(),
      likes: [],
      replies: []
    });
    saveState();
    refreshVisibleViewsAfterMutation(postId);

    spiciApi(`/api/posts/${encodeURIComponent(postId)}/comment`, { method: 'POST', body: { text } })
      .then(async (data) => {
        applyServerSnapshot(data.state);
        if (/@spici\b/i.test(text)) {
          showToast('@spici is analyzing this post...');
          refreshVisibleViewsAfterMutation(postId);
          try {
            const d2 = await spiciApi(`/api/posts/${encodeURIComponent(postId)}/ask-spici`, { method: 'POST', body: { prompt: text } });
            applyServerSnapshot(d2.state);
            showToast('@spici replied!');
          } catch {
            const aiReply = generateSpiciBotReply(text, null, p);
            const aiText = aiReply.text;
            const d2 = await spiciApi(`/api/posts/${encodeURIComponent(postId)}/comment`, { method: 'POST', body: { text: aiText, asAi: true } });
            applyServerSnapshot(d2.state);
          }
        }
        saveState();
        refreshVisibleViewsAfterMutation(postId);
      })
      .catch((err) => {
        p.comments = prevComments;
        saveState();
        refreshVisibleViewsAfterMutation(postId);
        showToast(err.message || 'Could not post comment.', 'error');
      });
  });

  // ---------- DIRECT ELEMENT LISTENERS ----------
  let deferredInstallPrompt = null;
  let relatedAppInstalled = false;
  if (typeof window !== 'undefined') {
    try {
      const sp = new URLSearchParams(window.location.search);
      const refParam = sp.get('ref');
      if (refParam) localStorage.setItem('spici_ref', refParam.replace(/^@/, '').trim().slice(0, 64));
      if (sp.get('invite') === '1' || refParam) localStorage.setItem('spici_invite_visit', '1');
    } catch { }
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      updateAppDownloadBanner();
    });
    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      relatedAppInstalled = true;
      closeModal('install-app-modal');
      updateAppDownloadBanner();
      showToast('Spici App installed!');
    });
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').then((reg) => {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => { });
        });
      }).catch(() => { });
      let swReloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (swReloading) return;
        swReloading = true;
        window.location.reload();
      });
    }
    if (navigator.getInstalledRelatedApps) {
      navigator.getInstalledRelatedApps()
        .then((apps) => {
          if (Array.isArray(apps) && apps.length > 0) {
            relatedAppInstalled = true;
            updateAppDownloadBanner();
          }
        })
        .catch(() => { });
    }
  }

  function isSpiciInstalled() {
    try {
      if (window.matchMedia) {
        if (window.matchMedia('(display-mode: standalone)').matches) return true;
        if (window.matchMedia('(display-mode: fullscreen)').matches) return true;
        if (window.matchMedia('(display-mode: minimal-ui)').matches) return true;
      }
      if (window.navigator.standalone === true) return true;
      if (document.referrer && document.referrer.startsWith('android-app://')) return true;
    } catch { }
    return false;
  }

  function updateAppDownloadBanner() {
    const isStandalone = Boolean(
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
      || window.navigator.standalone === true
      || isSpiciInstalled()
      || relatedAppInstalled
    );
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent || '');
    const subText = (isIos && !deferredInstallPrompt)
      ? 'On iPhone/iPad: tap Share (↑) → "Add to Home Screen".'
      : 'Fast full-screen Home Feed, Q&A & Spici AI';

    document.querySelectorAll('.spici-install-banner').forEach((el) => {
      el.classList.toggle('hidden', isStandalone);
      const sub = el.querySelector('.spici-install-sub');
      if (sub) sub.textContent = subText;
    });

    const mobileInstallBtn = document.getElementById('mobile-header-install-btn');
    if (mobileInstallBtn) {
      const isStandalone =
        (window.matchMedia && (window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches)) ||
        window.navigator.standalone === true ||
        isSpiciInstalled();
      const shouldShow = Boolean(getCurrentUser()) && !isStandalone;
      mobileInstallBtn.classList.toggle('hidden', !shouldShow);
    }
  }

  function openInstallAppModal() {
    const modal = document.getElementById('install-app-modal');
    const note = document.getElementById('install-app-status-note');
    const btn = document.getElementById('install-app-confirm-btn');
    if (!modal) return;
    const installed = isSpiciInstalled();
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent || '');
    if (note) {
      if (installed) {
        note.textContent = 'Spici App is already installed on your device.';
      } else if (deferredInstallPrompt) {
        note.textContent = 'Install Spici on your home screen or desktop for instant full-screen access.';
      } else if (isIos) {
        note.textContent = 'Tap Install App below or tap Safari Share (↑) → "Add to Home Screen" to install Spici.';
      } else {
        note.textContent = 'Tap Install App to add Spici to your device for instant full-screen access.';
      }
    }
    if (btn) {
      btn.classList.toggle('hidden', installed);
    }
    modal.classList.remove('hidden');
    if (window.lucide) window.lucide.createIcons();
  }

  async function triggerInstallApp() {
    if (isSpiciInstalled()) {
      showToast('Spici App is already installed!');
      closeModal('install-app-modal');
      return;
    }
    if (deferredInstallPrompt) {
      try {
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        if (choice && choice.outcome === 'accepted') {
          closeModal('install-app-modal');
          showToast('Installing Spici App...');
          return;
        }
      } catch { }
    }
    const note = document.getElementById('install-app-status-note');
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent || '');
    const guide = isIos
      ? 'In Safari, tap the Share button (↑) at the bottom, then choose "Add to Home Screen" to install Spici.'
      : 'In Chrome or Edge, click the Install icon in the browser address bar or open browser Menu (⋮) → "Install Spici" / "Add to Home screen".';
    if (note) note.textContent = guide;
    showToast(guide);
  }

  on('brand-home-btn', 'click', (e) => { e.preventDefault(); window.location.href = '/site/'; });
  on('feed-spici-icon-btn', 'click', openInstallAppModal);
  on('mobile-header-avatar', 'click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!getCurrentUser()) {
      requireAuth('open Profile');
      return;
    }
    state.botAppMenuOpen = false;
    state.viewingProfileId = null;
    state.mode = 'app';
    state.appViewState = 'workspace';
    state.appTab = 'dashboard';
    state.dashboardTab = 'posts';
    saveState();
    pushNavHistory();
    renderAll();
    window.scrollTo(0, 0);
  });
  on('mobile-header-install-btn', 'click', () => {
    if (deferredInstallPrompt) triggerInstallApp();
    else openInstallAppModal();
  });
  document.querySelectorAll('.spici-install-trigger').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (deferredInstallPrompt) triggerInstallApp();
      else openInstallAppModal();
    });
  });
  on('install-app-confirm-btn', 'click', triggerInstallApp);
  on('open-dms-btn', 'click', () => openMessagesPage(null, false));
  on('header-user-btn', 'click', () => {
    if (getCurrentUser()) { state.viewingProfileId = null; state.mode = 'app'; state.appViewState = 'workspace'; state.appTab = 'dashboard'; state.dashboardTab = 'posts'; saveState(); pushNavHistory(); renderAll(); }
    else switchMode('website', 'signin');
  });
  on('rail-back-web-btn', 'click', () => { window.location.href = '/site/'; });
  on('pwa-install-btn', 'click', openInstallAppModal);

  // Junior Fellows quick apply
  on('apply-fellow-btn', 'click', () => {
    window.location.href = '/site/#founder';
  });

  // Weekly Spici Letter
  on('newsletter-form', 'submit', async (e) => {
    e.preventDefault();
    const emailEl = document.getElementById('newsletter-email');
    const email = emailEl ? emailEl.value.trim().toLowerCase() : '';
    if (!email) return;
    try {
      const data = await spiciApi('/api/newsletter', { method: 'POST', body: { email } });
      applyServerSnapshot(data.state);
      e.target.reset(); saveState(); showToast('Subscribed to Weekly Spici Letter!');
    } catch (err) { showToast(err.message || 'Invalid email.', 'error'); }
  });

  // Blogs search & Q14 Curated Writer Gate
  on('blog-search-input', 'input', (e) => { state.blogSearch = e.target.value; renderBlogs(); });
  on('open-write-blog-btn', 'click', () => {
    const me = getCurrentUser();
    if (!me || (me.role !== 'founder' && me.role !== 'owner' && me.role !== 'fellow')) {
      showToast('Blogs are curated by Founder & Fellows. Publish freely in Spici App Feed!', 'error');
      return;
    }
    const m = document.getElementById('write-blog-modal');
    if (m) { m.classList.remove('hidden'); pushNavHistory(); }
  });
  on('write-blog-form', 'submit', async (e) => {
    e.preventDefault();
    const title = document.getElementById('new-blog-title').value.trim();
    const cat = document.getElementById('new-blog-cat').value;
    const imgKey = document.getElementById('new-blog-img').value;
    const body = document.getElementById('new-blog-body').value.trim();
    const refs = document.getElementById('new-blog-refs').value.split(',').map((s) => s.trim()).filter(Boolean);
    if (!title || !body) return;
    try {
      const data = await spiciApi('/api/blogs', {
        method: 'POST',
        body: {
          title,
          category: cat,
          image: imgKey ? 'visual:' + imgKey : '',
          summary: body.slice(0, 140),
          content: body.split(/\n+/).filter(Boolean),
          references: refs
        }
      });
      applyServerSnapshot(data.state);
      e.target.reset(); closeModal('write-blog-modal'); saveState(); showToast('Article published!'); renderAll();
    } catch (err) { showToast(err.message || 'Could not publish article.', 'error'); }
  });

  on('blog-modal-like-btn', 'click', async () => {
    const b = state.blogs.find((x) => x.id === activeBlogModalId); if (!b) return;
    try {
      const data = await spiciApi(`/api/blogs/${encodeURIComponent(b.id)}/like`, { method: 'POST' });
      applyServerSnapshot(data.state);
      saveState(); openBlogModal(b.id);
    } catch (err) { showToast(err.message || 'Failed to update like.', 'error'); }
  });
  on('blog-modal-summary-btn', 'click', () => {
    const w = document.getElementById('blog-summary-wrap');
    if (w) w.classList.toggle('hidden');
  });
  on('blog-copy-link-btn', 'click', () => {
    const b = state.blogs.find((x) => x.id === activeBlogModalId);
    const url = window.location.origin + '/blogs/' + (b && b.slug ? b.slug : 'spici');
    copyTextSafe(url);
    showToast('Article share link copied for WhatsApp / LinkedIn!');
  });
  on('blog-modal-share-btn', 'click', async () => {
    const me = requireAuth('share blogs'); if (!me) return;
    const b = state.blogs.find((x) => x.id === activeBlogModalId); if (!b) return;
    const cat = b.category.includes('Science') || b.category.includes('R&D') ? 'Science' : 'Spirituality';
    try {
      const data = await spiciApi('/api/posts', {
        method: 'POST',
        body: {
          category: cat,
          mood: 'Inspired',
          text: `Shared Article: "${b.title}" — ${b.excerpt} #spici`,
          image: b.image,
          plainSummary: b.summary || ''
        }
      });
      applyServerSnapshot(data.state);
      saveState(); closeModal('blog-modal'); showToast('Shared to Spici App Feed!'); enterRealm(cat, 'feed');
    } catch (err) { showToast(err.message || 'Could not share article.', 'error'); }
  });

  // Auth Tabs, Live Google-Style Password Meter, Photo Upload & Live Email OTP / DB Auth
  let regPhotoPicker = null;
  let editPhotoPicker = null;

  on('auth-tab-login', 'click', () => {
    document.getElementById('login-form').classList.remove('hidden');
    document.getElementById('register-form').classList.add('hidden');
    document.getElementById('verify-email-step').classList.add('hidden');
    const fp = document.getElementById('forgot-password-step'); if (fp) fp.classList.add('hidden');
    document.getElementById('auth-tab-login').className = 'rounded-lg bg-white/10 py-2 text-xs font-bold text-white';
    document.getElementById('auth-tab-register').className = 'rounded-lg py-2 text-xs font-medium text-slate-400 hover:text-white';
  });
  on('auth-tab-register', 'click', () => {
    document.getElementById('register-form').classList.remove('hidden');
    document.getElementById('login-form').classList.add('hidden');
    document.getElementById('verify-email-step').classList.add('hidden');
    const fp = document.getElementById('forgot-password-step'); if (fp) fp.classList.add('hidden');
    document.getElementById('auth-tab-register').className = 'rounded-lg bg-white/10 py-2 text-xs font-bold text-white';
    document.getElementById('auth-tab-login').className = 'rounded-lg py-2 text-xs font-medium text-slate-400 hover:text-white';
  });

  // Live Username Suggestions from Full Name
  let suggestTimer = null;
  function buildLocalUsernameSuggestions(fullName) {
    const words = String(fullName || '').toLowerCase().replace(/[^a-z0-9\s]+/g, ' ').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const first = words[0];
    const joined = words.join('');
    const snake = words.join('_');
    const taken = new Set((state.users || []).map((u) => String(u.username || '').toLowerCase()));
    return [joined, snake, `${snake}_spici`, `${first}_rnd`, `${joined}26`]
      .map((s) => s.replace(/[^a-z0-9_]/g, '').slice(0, 24))
      .filter((s, i, arr) => s.length >= 3 && arr.indexOf(s) === i && !taken.has(s))
      .slice(0, 4);
  }
  function renderUsernameSuggestions(list) {
    const wrap = document.getElementById('reg-username-suggestions-wrap');
    const box = document.getElementById('reg-username-suggestions');
    if (!wrap || !box) return;
    if (!list || !list.length) {
      wrap.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    wrap.classList.remove('hidden');
    box.innerHTML = list.map((uname) => (
      `<button type="button" data-pick-username="${esc(uname)}" class="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-700 transition hover:bg-sky-100">@${esc(uname)}</button>`
    )).join('');
  }
  on('reg-name', 'input', (e) => {
    const val = e.target.value.trim();
    if (val.length < 2) { renderUsernameSuggestions([]); return; }
    renderUsernameSuggestions(buildLocalUsernameSuggestions(val));
    clearTimeout(suggestTimer);
    suggestTimer = setTimeout(async () => {
      try {
        const res = await fetch('/api/auth/suggest-usernames?name=' + encodeURIComponent(val));
        const data = await res.json();
        if (data && data.success && Array.isArray(data.suggestions)) {
          renderUsernameSuggestions(data.suggestions);
        }
      } catch (_) { }
    }, 160);
  });
  on('reg-username-suggestions', 'click', (e) => {
    const pickBtn = e.target.closest('[data-pick-username]');
    if (!pickBtn) return;
    const uInp = document.getElementById('reg-username');
    if (uInp) { uInp.value = pickBtn.dataset.pickUsername; uInp.focus(); }
  });

  // Forgot Password flow (Step 1: Identifier -> Step 2: Verify OTP -> Step 3: Create New Password)
  let pendingResetIdentifier = '';
  let pendingResetToken = '';

  function showForgotStep(step) {
    const reqForm = document.getElementById('forgot-request-form');
    const otpForm = document.getElementById('forgot-otp-form');
    const pwForm = document.getElementById('forgot-newpw-form');
    const title = document.getElementById('forgot-step-title');
    if (reqForm) reqForm.classList.toggle('hidden', step !== 'request');
    if (otpForm) otpForm.classList.toggle('hidden', step !== 'otp');
    if (pwForm) pwForm.classList.toggle('hidden', step !== 'newpw');
    if (title) {
      title.textContent = step === 'otp'
        ? 'Verify Reset OTP'
        : (step === 'newpw' ? 'Create New Password' : 'Reset Password');
    }
    ['forgot-request-error', 'forgot-otp-error', 'forgot-reset-error'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.classList.add('hidden');
    });
  }

  async function sendForgotOtpRequest(identifier, btn, errEl, defaultLabel) {
    if (errEl) errEl.classList.add('hidden');
    if (btn) { btn.disabled = true; btn.textContent = 'Sending OTP...'; }
    try {
      const data = await spiciApi('/api/auth/forgot-password', { method: 'POST', body: { identifier } });
      pendingResetIdentifier = identifier;
      pendingResetToken = '';
      const otpInput = document.getElementById('forgot-otp-input');
      if (otpInput) otpInput.value = '';
      showForgotStep('otp');
      const hint = document.getElementById('forgot-otp-hint');
      if (hint) hint.textContent = data.message || `Enter the 6-digit OTP sent to ${data.email}.`;
      const sb = document.getElementById('forgot-sandbox-box');
      const sn = document.getElementById('forgot-sandbox-note');
      const sl = document.getElementById('forgot-preview-link');
      if (sb && sn && sl) {
        if (data.deliveryMode !== 'smtp' && (data.sandboxOtp || data.previewUrl)) {
          sb.classList.remove('hidden');
          sn.textContent = data.sandboxOtp ? `Your Reset OTP: ${data.sandboxOtp}` : 'Email preview available:';
          if (data.previewUrl) { sl.href = data.previewUrl; sl.classList.remove('hidden'); }
          else sl.classList.add('hidden');
        } else {
          sb.classList.add('hidden');
        }
      }
      if (otpInput) otpInput.focus();
      showToast(`Reset OTP prepared for ${data.email}`);
    } catch (fpErr) {
      if (errEl) {
        errEl.textContent = fpErr.message || 'Could not find account.';
        errEl.classList.remove('hidden');
      }
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = defaultLabel; }
    }
  }

  on('forgot-password-btn', 'click', () => {
    pendingResetIdentifier = '';
    pendingResetToken = '';
    ['forgot-otp-input', 'forgot-new-password', 'forgot-confirm-password'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    document.getElementById('login-form').classList.add('hidden');
    document.getElementById('forgot-password-step').classList.remove('hidden');
    showForgotStep('request');
    const loginIdf = document.getElementById('login-identifier').value.trim();
    if (loginIdf) document.getElementById('forgot-identifier').value = loginIdf;
  });
  on('back-to-login-btn', 'click', () => {
    pendingResetIdentifier = '';
    pendingResetToken = '';
    document.getElementById('forgot-password-step').classList.add('hidden');
    document.getElementById('login-form').classList.remove('hidden');
  });
  on('forgot-change-id-btn', 'click', () => {
    pendingResetToken = '';
    showForgotStep('request');
  });
  on('forgot-request-form', 'submit', async (e) => {
    e.preventDefault();
    const idf = document.getElementById('forgot-identifier').value.trim().replace(/^@/, '');
    const err = document.getElementById('forgot-request-error');
    const btn = document.getElementById('forgot-request-btn');
    await sendForgotOtpRequest(idf, btn, err, 'Send Reset OTP');
  });
  on('forgot-resend-otp-btn', 'click', async () => {
    if (!pendingResetIdentifier) { showForgotStep('request'); return; }
    const btn = document.getElementById('forgot-resend-otp-btn');
    const err = document.getElementById('forgot-otp-error');
    await sendForgotOtpRequest(pendingResetIdentifier, btn, err, 'Resend OTP');
  });
  on('forgot-otp-form', 'submit', async (e) => {
    e.preventDefault();
    const otp = document.getElementById('forgot-otp-input').value.trim();
    const err = document.getElementById('forgot-otp-error');
    const btn = document.getElementById('forgot-verify-otp-btn');
    err.classList.add('hidden');
    if (!/^\d{6}$/.test(otp)) {
      err.textContent = 'Please enter the 6-digit numeric OTP.';
      err.classList.remove('hidden');
      return;
    }
    if (btn) { btn.disabled = true; btn.textContent = 'Verifying OTP...'; }
    try {
      const data = await spiciApi('/api/auth/forgot-password/verify-otp', {
        method: 'POST',
        body: { identifier: pendingResetIdentifier, otp }
      });
      pendingResetToken = data.resetToken || '';
      const np = document.getElementById('forgot-new-password');
      const cp = document.getElementById('forgot-confirm-password');
      if (np) np.value = '';
      if (cp) cp.value = '';
      showForgotStep('newpw');
      showToast('OTP verified! Create your new password.');
      if (np) np.focus();
    } catch (otpErr) {
      err.textContent = otpErr.message || 'Incorrect OTP code.';
      err.classList.remove('hidden');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Verify OTP'; }
    }
  });
  on('forgot-newpw-form', 'submit', async (e) => {
    e.preventDefault();
    const newPassword = document.getElementById('forgot-new-password').value;
    const confirmPassword = document.getElementById('forgot-confirm-password').value;
    const err = document.getElementById('forgot-reset-error');
    const btn = document.getElementById('forgot-reset-btn');
    err.classList.add('hidden');
    if (newPassword.length < 8) {
      err.textContent = 'Minimum 8 characters required.';
      err.classList.remove('hidden');
      return;
    }
    if (newPassword !== confirmPassword) {
      err.textContent = 'Passwords do not match. Please enter the same password.';
      err.classList.remove('hidden');
      return;
    }
    if (btn) { btn.disabled = true; btn.textContent = 'Updating Password...'; }
    try {
      const data = await spiciApi('/api/auth/reset-password', {
        method: 'POST',
        body: { identifier: pendingResetIdentifier, resetToken: pendingResetToken, newPassword }
      });
      pendingResetIdentifier = '';
      pendingResetToken = '';
      applyServerSnapshot(data.state, data.user);
      document.getElementById('forgot-password-step').classList.add('hidden');
      document.getElementById('login-form').classList.remove('hidden');
      showToast('Password updated! Welcome back.');
      completeAuthIntoApp(data.user, data.deviceToken);
    } catch (rsErr) {
      err.textContent = rsErr.message || 'Could not reset password.';
      err.classList.remove('hidden');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Create New Password & Login'; }
    }
  });

  // Top 10 Deep Space & Quantum Science Preset Illustrations
  const SPICI_PRESET_AVATARS = [
    {
      id: 'cosmos-saturn',
      title: 'Cosmos Saturn • Deep Space',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><circle cx="40" cy="40" r="40" fill="#0f172a"/><circle cx="22" cy="22" r="1.8" fill="#fde68a"/><circle cx="58" cy="20" r="1.5" fill="#bae6fd"/><circle cx="62" cy="54" r="2" fill="#fde68a"/><circle cx="40" cy="40" r="12" fill="#38bdf8"/><ellipse cx="40" cy="40" rx="25" ry="7.5" transform="rotate(-20 40 40)" fill="none" stroke="#f59e0b" stroke-width="3"/></svg>'
    },
    {
      id: 'quantum-atom',
      title: 'Quantum Atom • Bindu Core',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><circle cx="40" cy="40" r="40" fill="#f0f9ff"/><ellipse cx="40" cy="40" rx="26" ry="10" transform="rotate(30 40 40)" fill="none" stroke="#0284c7" stroke-width="2.5"/><ellipse cx="40" cy="40" rx="26" ry="10" transform="rotate(-30 40 40)" fill="none" stroke="#0284c7" stroke-width="2.5"/><ellipse cx="40" cy="40" rx="26" ry="10" transform="rotate(90 40 40)" fill="none" stroke="#d97706" stroke-width="2.2"/><circle cx="40" cy="40" r="5.5" fill="#d97706"/></svg>'
    },
    {
      id: 'spiral-galaxy',
      title: 'Spiral Galaxy • Andromeda Core',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><defs><radialGradient id="sg1" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#fef3c7"/><stop offset="40%" stop-color="#38bdf8" stop-opacity="0.7"/><stop offset="100%" stop-color="#090d1e"/></radialGradient></defs><circle cx="40" cy="40" r="40" fill="url(#sg1)"/><path d="M40 40 C48 34 55 43 47 52 C37 61 20 51 23 34 C26 17 48 13 61 27" fill="none" stroke="#bae6fd" stroke-width="2.5" stroke-linecap="round" opacity="0.85"/><path d="M40 40 C32 46 25 37 33 28 C43 19 60 29 57 46 C54 63 32 67 19 53" fill="none" stroke="#f59e0b" stroke-width="2.2" stroke-linecap="round" opacity="0.75"/><circle cx="18" cy="22" r="1.4" fill="#ffffff"/><circle cx="64" cy="60" r="1.6" fill="#fde68a"/></svg>'
    },
    {
      id: 'orion-nebula',
      title: 'Orion Nebula • Star Nursery',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><defs><radialGradient id="nb1" cx="38%" cy="42%" r="55%"><stop offset="0%" stop-color="#a78bfa" stop-opacity="0.85"/><stop offset="55%" stop-color="#0284c7" stop-opacity="0.45"/><stop offset="100%" stop-color="#070b18"/></radialGradient><radialGradient id="nb2" cx="62%" cy="60%" r="40%"><stop offset="0%" stop-color="#f59e0b" stop-opacity="0.65"/><stop offset="100%" stop-color="#070b18" stop-opacity="0"/></radialGradient></defs><circle cx="40" cy="40" r="40" fill="url(#nb1)"/><circle cx="40" cy="40" r="40" fill="url(#nb2)"/><path d="M38 20 L40 27 L47 29 L40 31 L38 38 L36 31 L29 29 L36 27 Z" fill="#ffffff"/><circle cx="56" cy="24" r="1.7" fill="#fde68a"/><circle cx="24" cy="56" r="1.5" fill="#bae6fd"/><circle cx="54" cy="58" r="1.3" fill="#ffffff"/></svg>'
    },
    {
      id: 'black-hole',
      title: 'Event Horizon • Black Hole',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><defs><radialGradient id="bh1" cx="50%" cy="50%" r="50%"><stop offset="25%" stop-color="#000000"/><stop offset="46%" stop-color="#f59e0b"/><stop offset="68%" stop-color="#7c3aed" stop-opacity="0.55"/><stop offset="100%" stop-color="#050816"/></radialGradient></defs><circle cx="40" cy="40" r="40" fill="url(#bh1)"/><ellipse cx="40" cy="40" rx="28" ry="8" transform="rotate(-12 40 40)" fill="none" stroke="#fde68a" stroke-width="2.6" opacity="0.9"/><circle cx="40" cy="40" r="11" fill="#000000" stroke="#f59e0b" stroke-width="1.2"/><circle cx="18" cy="24" r="1.3" fill="#bae6fd"/><circle cx="62" cy="22" r="1.5" fill="#ffffff"/></svg>'
    },
    {
      id: 'solar-eclipse',
      title: 'Total Eclipse • Corona Flare',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><defs><radialGradient id="ec1" cx="50%" cy="50%" r="50%"><stop offset="32%" stop-color="#fde68a"/><stop offset="52%" stop-color="#d97706" stop-opacity="0.6"/><stop offset="100%" stop-color="#090d1e"/></radialGradient></defs><circle cx="40" cy="40" r="40" fill="url(#ec1)"/><circle cx="40" cy="40" r="14" fill="#050814"/><circle cx="52" cy="28" r="3" fill="#fffbeb" opacity="0.95"/><circle cx="20" cy="20" r="1.4" fill="#ffffff"/><circle cx="62" cy="56" r="1.4" fill="#bae6fd"/></svg>'
    },
    {
      id: 'cosmic-meditator',
      title: 'Cosmic Stillness • Starlight Aura',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><circle cx="40" cy="40" r="40" fill="#0b1124"/><circle cx="40" cy="36" r="22" fill="none" stroke="#38bdf8" stroke-width="1.4" stroke-dasharray="3 3" opacity="0.65"/><circle cx="40" cy="24" r="6" fill="#fde68a"/><path d="M25 56 C27 43 33 35 40 35 C47 35 53 43 55 56 Z" fill="#38bdf8" opacity="0.88"/><circle cx="19" cy="28" r="1.6" fill="#fde68a"/><circle cx="61" cy="26" r="1.6" fill="#bae6fd"/><circle cx="40" cy="12" r="2" fill="#ffffff"/></svg>'
    },
    {
      id: 'lunar-crescent',
      title: 'Cosmic Crescent • Deep Moon',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><circle cx="40" cy="40" r="40" fill="#0c142c"/><circle cx="37" cy="40" r="16" fill="#e0f2fe"/><circle cx="45" cy="35" r="14" fill="#0c142c"/><circle cx="55" cy="25" r="2.2" fill="#f59e0b"/><circle cx="22" cy="22" r="1.5" fill="#ffffff"/><circle cx="58" cy="56" r="1.7" fill="#bae6fd"/><circle cx="26" cy="60" r="1.2" fill="#fde68a"/></svg>'
    },
    {
      id: 'quantum-wormhole',
      title: 'Quantum Horizon • Spacetime Ring',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><circle cx="40" cy="40" r="40" fill="#060918"/><circle cx="40" cy="40" r="28" fill="none" stroke="#0284c7" stroke-width="1.8" opacity="0.55"/><circle cx="40" cy="40" r="20" fill="none" stroke="#38bdf8" stroke-width="2" opacity="0.75"/><circle cx="40" cy="40" r="12" fill="none" stroke="#f59e0b" stroke-width="2.4"/><circle cx="40" cy="40" r="5" fill="#ffffff"/><circle cx="17" cy="54" r="1.5" fill="#fde68a"/><circle cx="63" cy="24" r="1.5" fill="#bae6fd"/></svg>'
    },
    {
      id: 'deep-aurora',
      title: 'Polar Aurora • Starry Magnetosphere',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><defs><linearGradient id="au1" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#10b981"/><stop offset="50%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#8b5cf6"/></linearGradient></defs><circle cx="40" cy="40" r="40" fill="#091024"/><path d="M10 42 C24 22 40 50 56 26 C63 18 70 28 74 34 L74 48 C60 40 42 58 24 44 L10 52 Z" fill="url(#au1)" opacity="0.8"/><polygon points="10,64 30,44 46,60 58,48 72,64" fill="#040712"/><circle cx="24" cy="18" r="1.5" fill="#ffffff"/><circle cx="52" cy="16" r="1.8" fill="#fde68a"/></svg>'
    }
  ];

  /** Shared 4-option profile photo picker (Browse Illustrations, Upload, Google Photos, Take Picture). */
  function createProfilePhotoPicker(cfg) {
    let photoDataUrl = '';
    let cameraStream = null;
    const el = (id) => document.getElementById(id);

    function stopCamera() {
      if (cameraStream) {
        try { cameraStream.getTracks().forEach((t) => t.stop()); } catch (_) { }
        cameraStream = null;
      }
      const vid = el(cfg.cameraVideo);
      if (vid) vid.srcObject = null;
    }

    function hideSubpanels() {
      [cfg.illustrationsDrawer, cfg.googleBox, cfg.cameraBox].forEach((id) => {
        const box = el(id);
        if (box) box.classList.add('hidden');
      });
      stopCamera();
    }

    function renderPresets() {
      const box = el(cfg.avatarPresets);
      if (!box) return;
      const clearBtn = el(cfg.clearBtn);
      box.innerHTML = SPICI_PRESET_AVATARS.map((item) => {
        const dataUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(item.svg);
        const selected = photoDataUrl === dataUrl;
        return `<button type="button" data-preset-avatar="${esc(item.id)}" title="${esc(item.title)}" class="flex h-11 w-11 mx-auto items-center justify-center rounded-full border p-0.5 transition hover:scale-105 ${selected ? 'border-sky-500 ring-2 ring-sky-400 bg-sky-50' : 'border-slate-300 bg-slate-900'}"><img src="${dataUrl}" alt="${esc(item.title)}" class="h-full w-full rounded-full object-cover" /></button>`;
      }).join('');
      if (clearBtn) clearBtn.classList.toggle('hidden', !photoDataUrl);
    }

    function setPhoto(src, label) {
      photoDataUrl = src || '';
      const prev = el(cfg.preview);
      if (prev) {
        prev.innerHTML = photoDataUrl
          ? `<img src="${esc(photoDataUrl)}" alt="${esc(label || 'Profile photo')}" class="h-12 w-12 rounded-full object-cover" />`
          : '<i data-lucide="camera" class="h-5 w-5"></i>';
      }
      renderPresets();
      if (window.lucide) window.lucide.createIcons();
    }

    function closeMenu() {
      const menu = el(cfg.menu);
      const trig = el(cfg.trigger);
      if (menu) menu.classList.add('hidden');
      if (trig) trig.setAttribute('aria-expanded', 'false');
      hideSubpanels();
    }

    on(cfg.avatarPresets, 'click', (e) => {
      const btn = e.target.closest('[data-preset-avatar]');
      if (!btn) return;
      const found = SPICI_PRESET_AVATARS.find((a) => a.id === btn.dataset.presetAvatar);
      if (!found) return;
      setPhoto('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(found.svg), found.title);
    });

    on(cfg.clearBtn, 'click', () => {
      const inp = el(cfg.fileInput);
      if (inp) inp.value = '';
      setPhoto('', 'Profile photo');
    });

    on(cfg.trigger, 'click', () => {
      const menu = el(cfg.menu);
      const trig = el(cfg.trigger);
      if (!menu) return;
      const willOpen = menu.classList.contains('hidden');
      menu.classList.toggle('hidden', !willOpen);
      if (trig) trig.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      if (!willOpen) hideSubpanels();
    });

    on(cfg.optBrowse, 'click', () => {
      const box = el(cfg.illustrationsDrawer);
      const isHidden = box && box.classList.contains('hidden');
      hideSubpanels();
      if (box && isHidden) box.classList.remove('hidden');
    });

    on(cfg.optUpload, 'click', () => {
      hideSubpanels();
      const inp = el(cfg.fileInput);
      if (inp) inp.click();
    });

    on(cfg.optGoogle, 'click', () => {
      const box = el(cfg.googleBox);
      const isHidden = box && box.classList.contains('hidden');
      hideSubpanels();
      if (box && isHidden) box.classList.remove('hidden');
    });

    on(cfg.applyUrlBtn, 'click', () => {
      const urlInp = el(cfg.googleUrlInput);
      const url = urlInp ? urlInp.value.trim() : '';
      if (!/^https?:\/\/\S+/i.test(url)) {
        showToast('Please paste a valid image link (https://...).', 'error');
        return;
      }
      setPhoto(url, 'Google Photos Selection');
      hideSubpanels();
      showToast('Profile photo updated from link!');
    });

    on(cfg.optCamera, 'click', async () => {
      hideSubpanels();
      const camBox = el(cfg.cameraBox);
      const vid = el(cfg.cameraVideo);
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia && camBox && vid) {
        try {
          cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
          vid.srcObject = cameraStream;
          camBox.classList.remove('hidden');
          return;
        } catch (_) { }
      }
      const fbInp = el(cfg.cameraFallbackInput);
      if (fbInp) fbInp.click();
    });

    on(cfg.cameraCaptureBtn, 'click', () => {
      const vid = el(cfg.cameraVideo);
      const cvs = el(cfg.cameraCanvas);
      if (!vid || !cvs) return;
      cvs.width = vid.videoWidth || 400;
      cvs.height = vid.videoHeight || 400;
      cvs.getContext('2d').drawImage(vid, 0, 0, cvs.width, cvs.height);
      setPhoto(cvs.toDataURL('image/png'), 'Captured Photo');
      hideSubpanels();
      showToast('Photo captured!');
    });

    on(cfg.cameraCancelBtn, 'click', hideSubpanels);

    function onFilePicked(e) {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => setPhoto(String(r.result || ''), 'Uploaded Photo');
      r.readAsDataURL(f);
    }
    on(cfg.fileInput, 'change', onFilePicked);
    on(cfg.cameraFallbackInput, 'change', onFilePicked);

    renderPresets();
    return {
      getPhoto: () => photoDataUrl,
      setPhoto,
      closeMenu,
      reset: () => {
        const inp = el(cfg.fileInput);
        if (inp) inp.value = '';
        setPhoto('', 'Profile photo');
        closeMenu();
      }
    };
  }

  regPhotoPicker = createProfilePhotoPicker({
    trigger: 'reg-photo-trigger',
    preview: 'reg-photo-preview',
    menu: 'reg-photo-menu',
    optBrowse: 'opt-browse-illustrations',
    optUpload: 'opt-upload-device',
    optGoogle: 'opt-google-photos',
    optCamera: 'opt-take-picture',
    illustrationsDrawer: 'reg-illustrations-drawer',
    avatarPresets: 'reg-avatar-presets',
    clearBtn: 'reg-avatar-clear-btn',
    googleBox: 'reg-google-photos-box',
    googleUrlInput: 'reg-google-photo-url',
    applyUrlBtn: 'reg-apply-photo-url-btn',
    cameraBox: 'reg-camera-box',
    cameraVideo: 'reg-camera-video',
    cameraCanvas: 'reg-camera-canvas',
    cameraCaptureBtn: 'reg-camera-capture-btn',
    cameraCancelBtn: 'reg-camera-cancel-btn',
    fileInput: 'reg-photo-input',
    cameraFallbackInput: 'reg-camera-fallback-input'
  });

  editPhotoPicker = createProfilePhotoPicker({
    trigger: 'edit-photo-trigger',
    preview: 'edit-photo-preview',
    menu: 'edit-photo-menu',
    optBrowse: 'edit-opt-browse-illustrations',
    optUpload: 'edit-opt-upload-device',
    optGoogle: 'edit-opt-google-photos',
    optCamera: 'edit-opt-take-picture',
    illustrationsDrawer: 'edit-illustrations-drawer',
    avatarPresets: 'edit-avatar-presets',
    clearBtn: 'edit-avatar-clear-btn',
    googleBox: 'edit-google-photos-box',
    googleUrlInput: 'edit-google-photo-url',
    applyUrlBtn: 'edit-apply-photo-url-btn',
    cameraBox: 'edit-camera-box',
    cameraVideo: 'edit-camera-video',
    cameraCanvas: 'edit-camera-canvas',
    cameraCaptureBtn: 'edit-camera-capture-btn',
    cameraCancelBtn: 'edit-camera-cancel-btn',
    fileInput: 'edit-photo-input',
    cameraFallbackInput: 'edit-camera-fallback-input'
  });

  // All Countries & Flags + Dial Codes (India +91 constant default)
  const SPICI_WORLD_COUNTRIES = [
    ['IN', 'India', '+91'],
    ['AF', 'Afghanistan', '+93'], ['AL', 'Albania', '+355'], ['DZ', 'Algeria', '+213'], ['AD', 'Andorra', '+376'],
    ['AO', 'Angola', '+244'], ['AG', 'Antigua & Barbuda', '+1-268'], ['AR', 'Argentina', '+54'], ['AM', 'Armenia', '+374'],
    ['AU', 'Australia', '+61'], ['AT', 'Austria', '+43'], ['AZ', 'Azerbaijan', '+994'], ['BS', 'Bahamas', '+1-242'],
    ['BH', 'Bahrain', '+973'], ['BD', 'Bangladesh', '+880'], ['BB', 'Barbados', '+1-246'], ['BY', 'Belarus', '+375'],
    ['BE', 'Belgium', '+32'], ['BZ', 'Belize', '+501'], ['BJ', 'Benin', '+229'], ['BT', 'Bhutan', '+975'],
    ['BO', 'Bolivia', '+591'], ['BA', 'Bosnia & Herzegovina', '+387'], ['BW', 'Botswana', '+267'], ['BR', 'Brazil', '+55'],
    ['BN', 'Brunei', '+673'], ['BG', 'Bulgaria', '+359'], ['BF', 'Burkina Faso', '+226'], ['BI', 'Burundi', '+257'],
    ['KH', 'Cambodia', '+855'], ['CM', 'Cameroon', '+237'], ['CA', 'Canada', '+1'], ['CV', 'Cape Verde', '+238'],
    ['CF', 'Central African Republic', '+236'], ['TD', 'Chad', '+235'], ['CL', 'Chile', '+56'], ['CN', 'China', '+86'],
    ['CO', 'Colombia', '+57'], ['KM', 'Comoros', '+269'], ['CG', 'Congo', '+242'], ['CR', 'Costa Rica', '+506'],
    ['HR', 'Croatia', '+385'], ['CU', 'Cuba', '+53'], ['CY', 'Cyprus', '+357'], ['CZ', 'Czechia', '+420'],
    ['DK', 'Denmark', '+45'], ['DJ', 'Djibouti', '+253'], ['DM', 'Dominica', '+1-767'], ['DO', 'Dominican Republic', '+1-809'],
    ['EC', 'Ecuador', '+593'], ['EG', 'Egypt', '+20'], ['SV', 'El Salvador', '+503'], ['GQ', 'Equatorial Guinea', '+240'],
    ['ER', 'Eritrea', '+291'], ['EE', 'Estonia', '+372'], ['SZ', 'Eswatini', '+268'], ['ET', 'Ethiopia', '+251'],
    ['FJ', 'Fiji', '+679'], ['FI', 'Finland', '+358'], ['FR', 'France', '+33'], ['GA', 'Gabon', '+241'],
    ['GM', 'Gambia', '+220'], ['GE', 'Georgia', '+995'], ['DE', 'Germany', '+49'], ['GH', 'Ghana', '+233'],
    ['GR', 'Greece', '+30'], ['GD', 'Grenada', '+1-473'], ['GT', 'Guatemala', '+502'], ['GN', 'Guinea', '+224'],
    ['GW', 'Guinea-Bissau', '+245'], ['GY', 'Guyana', '+592'], ['HT', 'Haiti', '+509'], ['HN', 'Honduras', '+504'],
    ['HK', 'Hong Kong', '+852'], ['HU', 'Hungary', '+36'], ['IS', 'Iceland', '+354'], ['ID', 'Indonesia', '+62'],
    ['IR', 'Iran', '+98'], ['IQ', 'Iraq', '+964'], ['IE', 'Ireland', '+353'], ['IL', 'Israel', '+972'],
    ['IT', 'Italy', '+39'], ['CI', 'Ivory Coast', '+225'], ['JM', 'Jamaica', '+1-876'], ['JP', 'Japan', '+81'],
    ['JO', 'Jordan', '+962'], ['KZ', 'Kazakhstan', '+7'], ['KE', 'Kenya', '+254'], ['KI', 'Kiribati', '+686'],
    ['KW', 'Kuwait', '+965'], ['KG', 'Kyrgyzstan', '+996'], ['LA', 'Laos', '+856'], ['LV', 'Latvia', '+371'],
    ['LB', 'Lebanon', '+961'], ['LS', 'Lesotho', '+266'], ['LR', 'Liberia', '+231'], ['LY', 'Libya', '+218'],
    ['LI', 'Liechtenstein', '+423'], ['LT', 'Lithuania', '+370'], ['LU', 'Luxembourg', '+352'], ['MO', 'Macau', '+853'],
    ['MG', 'Madagascar', '+261'], ['MW', 'Malawi', '+265'], ['MY', 'Malaysia', '+60'], ['MV', 'Maldives', '+960'],
    ['ML', 'Mali', '+223'], ['MT', 'Malta', '+356'], ['MH', 'Marshall Islands', '+692'], ['MR', 'Mauritania', '+222'],
    ['MU', 'Mauritius', '+230'], ['MX', 'Mexico', '+52'], ['FM', 'Micronesia', '+691'], ['MD', 'Moldova', '+373'],
    ['MC', 'Monaco', '+377'], ['MN', 'Mongolia', '+976'], ['ME', 'Montenegro', '+382'], ['MA', 'Morocco', '+212'],
    ['MZ', 'Mozambique', '+258'], ['MM', 'Myanmar', '+95'], ['NA', 'Namibia', '+264'], ['NR', 'Nauru', '+674'],
    ['NP', 'Nepal', '+977'], ['NL', 'Netherlands', '+31'], ['NZ', 'New Zealand', '+64'], ['NI', 'Nicaragua', '+505'],
    ['NE', 'Niger', '+227'], ['NG', 'Nigeria', '+234'], ['KP', 'North Korea', '+850'], ['MK', 'North Macedonia', '+389'],
    ['NO', 'Norway', '+47'], ['OM', 'Oman', '+968'], ['PK', 'Pakistan', '+92'], ['PW', 'Palau', '+680'],
    ['PS', 'Palestine', '+970'], ['PA', 'Panama', '+507'], ['PG', 'Papua New Guinea', '+675'], ['PY', 'Paraguay', '+595'],
    ['PE', 'Peru', '+51'], ['PH', 'Philippines', '+63'], ['PL', 'Poland', '+48'], ['PT', 'Portugal', '+351'],
    ['QA', 'Qatar', '+974'], ['RO', 'Romania', '+40'], ['RU', 'Russia', '+7'], ['RW', 'Rwanda', '+250'],
    ['KN', 'Saint Kitts & Nevis', '+1-869'], ['LC', 'Saint Lucia', '+1-758'], ['VC', 'Saint Vincent', '+1-784'],
    ['WS', 'Samoa', '+685'], ['SM', 'San Marino', '+378'], ['ST', 'Sao Tome & Principe', '+239'], ['SA', 'Saudi Arabia', '+966'],
    ['SN', 'Senegal', '+221'], ['RS', 'Serbia', '+381'], ['SC', 'Seychelles', '+248'], ['SL', 'Sierra Leone', '+232'],
    ['SG', 'Singapore', '+65'], ['SK', 'Slovakia', '+421'], ['SI', 'Slovenia', '+386'], ['SB', 'Solomon Islands', '+677'],
    ['SO', 'Somalia', '+252'], ['ZA', 'South Africa', '+27'], ['KR', 'South Korea', '+82'], ['SS', 'South Sudan', '+211'],
    ['ES', 'Spain', '+34'], ['LK', 'Sri Lanka', '+94'], ['SD', 'Sudan', '+249'], ['SR', 'Suriname', '+597'],
    ['SE', 'Sweden', '+46'], ['CH', 'Switzerland', '+41'], ['SY', 'Syria', '+963'], ['TW', 'Taiwan', '+886'],
    ['TJ', 'Tajikistan', '+992'], ['TZ', 'Tanzania', '+255'], ['TH', 'Thailand', '+66'], ['TL', 'Timor-Leste', '+670'],
    ['TG', 'Togo', '+228'], ['TO', 'Tonga', '+676'], ['TT', 'Trinidad & Tobago', '+1-868'], ['TN', 'Tunisia', '+216'],
    ['TR', 'Turkey', '+90'], ['TM', 'Turkmenistan', '+993'], ['TV', 'Tuvalu', '+688'], ['UG', 'Uganda', '+256'],
    ['UA', 'Ukraine', '+380'], ['AE', 'United Arab Emirates', '+971'], ['GB', 'United Kingdom', '+44'],
    ['US', 'United States', '+1'], ['UY', 'Uruguay', '+598'], ['UZ', 'Uzbekistan', '+998'], ['VU', 'Vanuatu', '+678'],
    ['VA', 'Vatican City', '+379'], ['VE', 'Venezuela', '+58'], ['VN', 'Vietnam', '+84'], ['YE', 'Yemen', '+967'],
    ['ZM', 'Zambia', '+260'], ['ZW', 'Zimbabwe', '+263']
  ];
  function renderFlagColorSvg(iso) {
    const c = String(iso || 'IN').toLowerCase().replace(/[^a-z]/g, '') || 'in';
    return `<img src="/flags/4x3/${c}.svg" alt="${esc(c.toUpperCase())} flag" class="h-4 w-6 rounded-[2px] object-cover border border-slate-200 shrink-0" />`;
  }

  const activeFlagPickers = [];
  function closeAllFlagPickers(except) {
    activeFlagPickers.forEach((p) => {
      if (p !== except) p.close();
    });
  }

  function createFlagCountryPicker({ containerId, buttonId, flagId, labelId, selectId, mode, initialIso = 'IN' }) {
    const wrap = document.getElementById(containerId);
    const btn = document.getElementById(buttonId);
    const flagEl = document.getElementById(flagId);
    const labelEl = document.getElementById(labelId);
    const sel = document.getElementById(selectId);
    if (!wrap || !btn || !flagEl || !labelEl || !sel) return null;

    const isDial = mode === 'dial';
    sel.innerHTML = SPICI_WORLD_COUNTRIES.map(([iso, name, dial]) => {
      const val = isDial ? dial : name;
      const text = isDial ? `${name} (${dial})` : name;
      return `<option value="${esc(val)}" data-iso="${esc(iso)}"${iso === initialIso ? ' selected' : ''}>${esc(text)}</option>`;
    }).join('');

    const menu = document.createElement('div');
    menu.className = 'hidden absolute left-0 top-full z-50 mt-1 w-72 max-w-[calc(100vw-2.5rem)] rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden';
    menu.innerHTML = `
          <div class="p-2 border-b border-slate-100 bg-slate-50">
            <input type="search" placeholder="Search country${isDial ? ' or code' : ''}..." class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:border-sky-500 focus:outline-none" />
          </div>
          <div role="listbox" class="max-h-56 overflow-y-auto divide-y divide-slate-100"></div>
        `;
    wrap.appendChild(menu);

    const searchInp = menu.querySelector('input');
    const listEl = menu.querySelector('[role="listbox"]');
    let selectedIso = initialIso;

    function renderOptions(query = '') {
      const q = query.trim().toLowerCase();
      const filtered = !q
        ? SPICI_WORLD_COUNTRIES
        : SPICI_WORLD_COUNTRIES.filter(([iso, name, dial]) => (
          name.toLowerCase().includes(q) || iso.toLowerCase().includes(q) || dial.toLowerCase().includes(q)
        ));
      if (!filtered.length) {
        listEl.innerHTML = '<div class="px-3 py-3 text-xs text-slate-500 text-center">No matching country found</div>';
        return;
      }
      listEl.innerHTML = filtered.map(([iso, name, dial]) => {
        const active = iso === selectedIso;
        return `<button type="button" role="option" aria-selected="${active ? 'true' : 'false'}" data-pick-iso="${esc(iso)}" class="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs transition hover:bg-sky-50 ${active ? 'bg-sky-50 font-bold text-sky-900' : 'text-slate-800'}">
              ${renderFlagColorSvg(iso)}
              <span class="flex-1 truncate">${esc(name)}</span>
              ${isDial ? `<span class="text-[11px] font-semibold text-slate-500 shrink-0">${esc(dial)}</span>` : ''}
            </button>`;
      }).join('');
    }

    function setCountryByIso(iso) {
      const entry = SPICI_WORLD_COUNTRIES.find(([c]) => c === iso) || SPICI_WORLD_COUNTRIES[0];
      const [cIso, name, dial] = entry;
      selectedIso = cIso;
      flagEl.innerHTML = renderFlagColorSvg(cIso);
      labelEl.textContent = isDial ? `${name} (${dial})` : name;
      sel.value = isDial ? dial : name;
      renderOptions(searchInp.value);
    }

    function open() {
      closeAllFlagPickers(api);
      searchInp.value = '';
      renderOptions('');
      menu.classList.remove('hidden');
      btn.setAttribute('aria-expanded', 'true');
      setTimeout(() => searchInp.focus(), 10);
    }

    function close() {
      menu.classList.add('hidden');
      btn.setAttribute('aria-expanded', 'false');
    }

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (menu.classList.contains('hidden')) open();
      else close();
    });
    menu.addEventListener('click', (e) => e.stopPropagation());
    searchInp.addEventListener('input', () => renderOptions(searchInp.value));
    listEl.addEventListener('click', (e) => {
      const optBtn = e.target.closest('[data-pick-iso]');
      if (!optBtn) return;
      setCountryByIso(optBtn.dataset.pickIso);
      close();
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });

    setCountryByIso(initialIso);
    const api = { open, close, reset: () => setCountryByIso(initialIso), setCountryByIso };
    activeFlagPickers.push(api);
    return api;
  }

  document.addEventListener('click', () => closeAllFlagPickers(null));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAllFlagPickers(null);
  });

  const dialPicker = createFlagCountryPicker({
    containerId: 'reg-dial-picker',
    buttonId: 'reg-dial-picker-btn',
    flagId: 'reg-dial-flag',
    labelId: 'reg-dial-label',
    selectId: 'reg-country-code',
    mode: 'dial',
    initialIso: 'IN'
  });
  const countryPicker = createFlagCountryPicker({
    containerId: 'reg-country-picker',
    buttonId: 'reg-country-picker-btn',
    flagId: 'reg-country-flag',
    labelId: 'reg-country-label',
    selectId: 'reg-country',
    mode: 'country',
    initialIso: 'IN'
  });
  function syncEditPronounsField(autoFocus = true) {
    const sel = document.getElementById('edit-gender');
    const customInp = document.getElementById('edit-pronouns-custom');
    if (!sel || !customInp) return;
    const isCustom = sel.value === 'Custom';
    customInp.classList.toggle('hidden', !isCustom);
    customInp.required = isCustom;
    if (isCustom && autoFocus) customInp.focus();
  }
  on('edit-gender', 'change', () => syncEditPronounsField(true));
  on('register-form', 'reset', () => {
    setTimeout(() => {
      if (dialPicker) dialPicker.reset();
      if (countryPicker) countryPicker.reset();
    }, 0);
  });

  on('reg-password', 'input', (e) => {
    const check = validateStrongPassword(e.target.value);
    const meter = document.getElementById('reg-password-meter');
    const fb = document.getElementById('reg-password-feedback');
    if (meter) {
      const pct = [0, 25, 60, 80, 100][check.score] || 0;
      meter.style.width = pct + '%';
      meter.className = 'h-full rounded-full transition-all duration-300 ' + (check.score >= 4 ? 'bg-emerald-400' : check.ok ? 'bg-cyan-400' : 'bg-rose-500');
    }
    if (fb) {
      fb.textContent = e.target.value ? check.message : 'Minimum 8 characters.';
      fb.className = 'text-[11px] font-medium ' + (!e.target.value ? 'text-slate-400' : check.ok ? 'text-emerald-300' : 'text-amber-300');
    }
  });

  function completeAuthIntoApp(user, deviceToken = '') {
    closeAllAppModals();
    saveDeviceAuth(user, deviceToken);
    state.currentUserId = user.id;
    let nextRealm = state.activeRealm || 'Spirituality';
    let pendingHash = '';
    try {
      const stored = sessionStorage.getItem('spici_pending_realm');
      if (stored === 'Science' || stored === 'Spirituality') nextRealm = stored;
      sessionStorage.removeItem('spici_pending_realm');
      pendingHash = sessionStorage.getItem('spici_pending_hash') || '';
      sessionStorage.removeItem('spici_pending_hash');
    } catch (e) { }
    if (pendingPostLoginRealm === 'Science' || pendingPostLoginRealm === 'Spirituality') nextRealm = pendingPostLoginRealm;
    pendingPostLoginRealm = '';
    if (!pendingHash) {
      const p = String(window.location.pathname || '').trim();
      if (p && p !== '/' && !/^\/index\.html$/i.test(p)) pendingHash = p;
      else if (window.location.hash && /^#\/?(post|reel|profile)\//i.test(window.location.hash)) pendingHash = window.location.hash;
    }
    state.viewingProfileId = null;
    state.mode = 'app';
    state.appViewState = 'workspace';
    state.appTab = 'feed';
    state.dashboardTab = 'posts';
    state.activeRealm = nextRealm;
    saveState();
    if (pendingHash) {
      syncFromBackend({ initialHash: pendingHash });
      if (window.SpiciAppOnboarding) window.SpiciAppOnboarding.showPostLoginPrompt();
      return;
    }
    pushNavHistory();
    renderAll();
    document.body.classList.remove('mobile-nav-hidden');
    const centerSec = document.getElementById('app-center-section');
    if (centerSec) centerSec.scrollTop = 0;
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (window.SpiciAppOnboarding) window.SpiciAppOnboarding.showPostLoginPrompt();
  }

  // Mobile X-style auto-hide navigation on scroll (Home, Search, Notifications, Messages)
  (function bindMobileScrollAutoHide() {
    if (window.__spiciScrollAutoHideBound) return;
    window.__spiciScrollAutoHideBound = true;
    let lastY = window.scrollY || 0;
    let ticking = false;
    const AUTO_HIDE_TABS = new Set(['feed', 'search', 'notifications', 'messages']);

    function handleScroll(currentY) {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        if (window.innerWidth >= 768 || state.mode !== 'app' || !AUTO_HIDE_TABS.has(state.appTab)) {
          document.body.classList.remove('mobile-nav-hidden');
          lastY = currentY;
          return;
        }
        const y = Math.max(0, currentY);
        const delta = y - lastY;
        if (y <= 16) {
          document.body.classList.remove('mobile-nav-hidden');
        } else if (delta > 8 && y > 48) {
          document.body.classList.add('mobile-nav-hidden');
        } else if (delta < -8) {
          document.body.classList.remove('mobile-nav-hidden');
        }
        lastY = y;
      });
    }

    window.addEventListener('scroll', () => handleScroll(window.scrollY || 0), { passive: true });
    document.addEventListener('scroll', (e) => {
      const t = e.target;
      if (t && t !== document && t.closest && t.closest('#app-view-messages')) {
        handleScroll(t.scrollTop || 0);
      }
    }, { passive: true, capture: true });
  })();

  // Mobile Home page — Swipe between Spirituality and Science
  (function bindMobileFeedSwipe() {
    if (window.__spiciFeedSwipeBound) return;
    window.__spiciFeedSwipeBound = true;
    let startX = 0;
    let startY = 0;
    let tracking = false;
    const feedEl = document.getElementById('app-view-feed');
    if (!feedEl) return;

    feedEl.addEventListener('touchstart', (e) => {
      if (window.innerWidth >= 768 || state.mode !== 'app' || state.appTab !== 'feed') return;
      if (!e.touches || e.touches.length !== 1) return;
      const target = e.target;
      if (target && target.closest && target.closest('#feed-topic-pills-bar, [data-filter-topic], #feed-auth-quick-actions, .realm-pill, #feed-status-row, #mobile-app-bar, input, textarea, select')) return;
      const pillsBar = document.getElementById('feed-topic-pills-bar');
      if (pillsBar && e.touches[0].clientY <= pillsBar.getBoundingClientRect().bottom) return;
      const mobileBar = document.getElementById('mobile-app-bar');
      if (mobileBar && !mobileBar.classList.contains('hidden') && e.touches[0].clientY >= mobileBar.getBoundingClientRect().top) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      tracking = true;
    }, { passive: true });

    feedEl.addEventListener('touchend', (e) => {
      if (!tracking) return;
      tracking = false;
      if (!e.changedTouches || e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - startX;
      const dy = e.changedTouches[0].clientY - startY;
      if (Math.abs(dx) > 65 && Math.abs(dy) < 48 && Math.abs(dx) > Math.abs(dy) * 1.75) {
        if (dx < -65 && state.activeRealm !== 'Science') {
          enterRealm('Science');
        } else if (dx > 65 && state.activeRealm !== 'Spirituality') {
          enterRealm('Spirituality');
        }
      }
    }, { passive: true });
  })();

  on('login-form', 'submit', async (e) => {
    e.preventDefault();
    const idf = document.getElementById('login-identifier').value.trim().replace(/^@/, '');
    const pw = document.getElementById('login-password').value;
    const remEl = document.getElementById('login-remember');
    const rememberMe = remEl ? remEl.checked : true;
    const err = document.getElementById('login-error');
    const submitBtn = document.getElementById('login-submit-btn');
    err.classList.add('hidden');
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Logging in...'; }

    try {
      const data = await spiciApi('/api/auth/login', {
        method: 'POST',
        body: { identifier: idf, password: pw, rememberMe }
      });
      applyServerSnapshot(data.state, data.user);
      e.target.reset();
      showToast(`Welcome back, ${data.user.name}!`);
      if (window.SpiciAppOnboarding && typeof window.SpiciAppOnboarding.resetSkipFlag === 'function') {
        window.SpiciAppOnboarding.resetSkipFlag();
      }
      completeAuthIntoApp(data.user, data.deviceToken);
    } catch (loginErr) {
      err.textContent = loginErr.message || 'Invalid username/email or password.';
      err.classList.remove('hidden');
    } finally {
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Login'; }
    }
  });

  function renderOtpDeliveryNotice(data, email) {
    const hintEl = document.getElementById('verify-email-hint');
    const boxEl = document.getElementById('verify-email-sandbox-box');
    const noteEl = document.getElementById('verify-sandbox-otp-note');
    const linkEl = document.getElementById('verify-email-preview-link');
    if (hintEl) {
      hintEl.textContent = data.deliveryMode === 'smtp'
        ? `We sent a 6-digit OTP to ${email}. Enter it below to complete registration and open your Feed.`
        : `Verification email prepared for ${email}. Enter the 6-digit OTP below to activate your account & log in.`;
    }
    if (boxEl && noteEl && linkEl) {
      if (data.deliveryMode !== 'smtp' && (data.sandboxOtp || data.previewUrl)) {
        boxEl.classList.remove('hidden');
        noteEl.textContent = data.sandboxOtp
          ? `SMTP Sandbox Mode (set SMTP_USER & SMTP_PASS in .env for live Gmail delivery) — Your email OTP: ${data.sandboxOtp}`
          : 'SMTP Sandbox Mode (set SMTP_USER & SMTP_PASS in .env for live Gmail delivery).';
        if (data.previewUrl) {
          linkEl.href = data.previewUrl;
          linkEl.classList.remove('hidden');
        } else {
          linkEl.classList.add('hidden');
        }
      } else {
        boxEl.classList.add('hidden');
      }
    }
  }

  on('register-form', 'submit', async (e) => {
    e.preventDefault();
    if (document.getElementById('reg-honeypot').value) return; // Q33 bot trap
    const name = document.getElementById('reg-name').value.trim();
    const username = document.getElementById('reg-username').value.trim().replace(/^@/, '').replace(/[^a-zA-Z0-9_]/g, '');
    const email = document.getElementById('reg-email').value.trim().toLowerCase();
    const password = document.getElementById('reg-password').value;
    const err = document.getElementById('register-error');
    const submitBtn = document.getElementById('register-submit-btn');

    if (username.length < 3) {
      err.textContent = 'Username must be at least 3 letters/numbers (underscores allowed).';
      err.classList.remove('hidden');
      return;
    }
    if (password.length < 8) {
      err.textContent = 'Minimum 8 characters required for password.';
      err.classList.remove('hidden');
      return;
    }

    err.classList.add('hidden');
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Sending OTP to your email...'; }

    try {
      const data = await spiciApi('/api/auth/register', {
        method: 'POST',
        body: {
          name,
          username,
          email,
          phone: '',
          gender: '',
          country: 'India',
          city: '',
          education: '',
          password,
          focus: 'Both',
          bio: '',
          avatarUrl: '',
          ref: (() => { try { return localStorage.getItem('spici_ref') || ''; } catch { return ''; } })()
        }
      });
      pendingRegistration = { email, username, name };
      try {
        localStorage.setItem('spici_pending_otp', JSON.stringify({
          step: 'verify_otp',
          email,
          name,
          username,
          sentAt: Date.now()
        }));
      } catch { }
      document.getElementById('register-form').classList.add('hidden');
      const otpErr = document.getElementById('verify-otp-error');
      if (otpErr) otpErr.classList.add('hidden');
      document.getElementById('verify-code-input').value = '';
      renderOtpDeliveryNotice(data, email);
      document.getElementById('verify-email-step').classList.remove('hidden');
      document.getElementById('verify-code-input').focus();
      showToast(`OTP sent to ${email}!`);
    } catch (regErr) {
      err.textContent = regErr.message || 'Could not send verification OTP. Please try again.';
      err.classList.remove('hidden');
    } finally {
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Send OTP to Email'; }
    }
  });

  on('verify-email-form', 'submit', async (e) => {
    e.preventDefault();
    if (!pendingRegistration || !pendingRegistration.email) return;
    const otp = document.getElementById('verify-code-input').value.trim();
    const otpErr = document.getElementById('verify-otp-error');
    const verifyBtn = document.getElementById('confirm-verify-btn');
    if (otpErr) otpErr.classList.add('hidden');
    if (!/^\d{6}$/.test(otp)) {
      if (otpErr) {
        otpErr.textContent = 'Please enter the exact 6-digit code sent to your email.';
        otpErr.classList.remove('hidden');
      }
      return;
    }

    if (verifyBtn) { verifyBtn.disabled = true; verifyBtn.textContent = 'Verifying...'; }
    try {
      const data = await spiciApi('/api/auth/register/verify-otp', {
        method: 'POST',
        body: { email: pendingRegistration.email, otp }
      });
      applyServerSnapshot(data.state, data.user);
      pendingRegistration = null;
      try { localStorage.removeItem('spici_pending_otp'); } catch { }
      if (regPhotoPicker) regPhotoPicker.reset();
      const regForm = document.getElementById('register-form');
      if (regForm) regForm.reset();
      document.getElementById('verify-code-input').value = '';
      document.getElementById('verify-email-step').classList.add('hidden');
      showToast(`Email verified! Welcome @${data.user.username}`);
      completeAuthIntoApp(data.user, data.deviceToken);
    } catch (verifyErr) {
      if (otpErr) {
        otpErr.textContent = verifyErr.message || 'Incorrect OTP code. Please try again.';
        otpErr.classList.remove('hidden');
      }
      showToast(verifyErr.message || 'Incorrect OTP code.', 'error');
    } finally {
      if (verifyBtn) { verifyBtn.disabled = false; verifyBtn.textContent = 'Verify OTP & Log In'; }
    }
  });

  on('resend-otp-btn', 'click', async () => {
    if (!pendingRegistration || !pendingRegistration.email) return;
    const resendBtn = document.getElementById('resend-otp-btn');
    const otpErr = document.getElementById('verify-otp-error');
    if (otpErr) otpErr.classList.add('hidden');
    if (resendBtn) { resendBtn.disabled = true; resendBtn.textContent = 'Sending...'; }
    try {
      const data = await spiciApi('/api/auth/register/resend-otp', {
        method: 'POST',
        body: { email: pendingRegistration.email }
      });
      renderOtpDeliveryNotice(data, pendingRegistration.email);
      showToast(`New OTP sent to ${pendingRegistration.email}!`);
    } catch (err) {
      if (otpErr) {
        otpErr.textContent = err.message || 'Could not resend OTP.';
        otpErr.classList.remove('hidden');
      }
      showToast(err.message || 'Could not resend OTP.', 'error');
    } finally {
      if (resendBtn) { resendBtn.disabled = false; resendBtn.textContent = 'Resend OTP'; }
    }
  });

  on('back-to-register-btn', 'click', () => {
    try { localStorage.removeItem('spici_pending_otp'); } catch { }
    pendingRegistration = null;
    document.getElementById('verify-email-step').classList.add('hidden');
    document.getElementById('register-form').classList.remove('hidden');
  });

  // Restore pending OTP verification across Android Chrome reloads (valid 10 min)
  try {
    const rawOtp = localStorage.getItem('spici_pending_otp');
    if (rawOtp) {
      const parsedOtp = JSON.parse(rawOtp);
      if (parsedOtp && parsedOtp.email && parsedOtp.sentAt && (Date.now() - parsedOtp.sentAt < 10 * 60 * 1000)) {
        pendingRegistration = {
          email: parsedOtp.email,
          username: parsedOtp.username || '',
          name: parsedOtp.name || ''
        };
        const tabReg = document.getElementById('auth-tab-register');
        if (tabReg) tabReg.click();
        const regFormEl = document.getElementById('register-form');
        if (regFormEl) regFormEl.classList.add('hidden');
        const hintEl = document.getElementById('verify-email-hint');
        if (hintEl) hintEl.textContent = `Enter the 6-digit OTP sent to ${parsedOtp.email}`;
        const verifyStepEl = document.getElementById('verify-email-step');
        if (verifyStepEl) verifyStepEl.classList.remove('hidden');
      } else {
        localStorage.removeItem('spici_pending_otp');
      }
    }
  } catch { }

  // Q15 Queries form + Q16 Search
  on('query-form', 'submit', async (e) => {
    e.preventDefault();
    if (document.getElementById('query-honeypot').value) return;
    const name = document.getElementById('query-name').value.trim();
    const email = document.getElementById('query-email').value.trim();
    const topic = document.getElementById('query-topic').value;
    const message = document.getElementById('query-message').value.trim();
    try {
      const data = await spiciApi('/api/queries', { method: 'POST', body: { name, email, topic, message } });
      applyServerSnapshot(data.state);
      e.target.reset(); saveState();
      const banner = document.getElementById('query-receipt-banner');
      if (banner) {
        banner.textContent = `Confirmation: Thank you, ${name}! Your query on "${topic}" is saved and queued for Vanam Shiva Kumar (reply destination: ${email}).`;
        banner.classList.remove('hidden');
      }
      showToast('Query received!');
      renderQueries();
      renderAll();
    } catch (err) { showToast(err.message || 'Could not submit query.', 'error'); }
  });
  on('answered-queries-search', 'input', (e) => { state.answeredQuerySearch = e.target.value; renderQueries(); });

  // Post Composer (Q25 Draft, Q37 Source URL, Q33 Rate Limit, Q41 Safety Check + Real-Time Cloud Sync)
  on('post-category-input', 'change', (e) => {
    const w = document.getElementById('post-source-wrap');
    if (w) w.classList.toggle('hidden', e.target.value !== 'Science');
  });

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || ''));
      r.onerror = () => reject(new Error('Could not read file.'));
      r.readAsDataURL(file);
    });
  }

  async function uploadMediaToServer(fileOrDataUrl, filename = '') {
    const fname = filename || (typeof fileOrDataUrl === 'object' && fileOrDataUrl ? fileOrDataUrl.name : 'media');
    if (typeof Blob !== 'undefined' && fileOrDataUrl instanceof Blob) {
      try {
        const rawRes = await fetch('/api/upload/raw', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': fileOrDataUrl.type || 'application/octet-stream',
            'X-Filename': encodeURIComponent(fname)
          },
          body: fileOrDataUrl
        });
        const rawData = await rawRes.json().catch(() => ({}));
        if (rawRes.ok && rawData.success && rawData.url) {
          return rawData.url;
        }
      } catch (_) { }
    }
    const dataUrl = typeof fileOrDataUrl === 'string'
      ? fileOrDataUrl
      : await readFileAsDataUrl(fileOrDataUrl);
    const up = await spiciApi('/api/upload', {
      method: 'POST',
      body: { dataUrl, filename: fname }
    });
    return up.url;
  }

  const visSel = document.getElementById('post-visual-input');
  const fileInp = document.getElementById('post-file-upload');
  const mediaUploadBtn = document.getElementById('composer-media-upload-btn');
  const composerTextEl = document.getElementById('post-text-input');

  function syncComposerModalState() {
    const txt = composerTextEl ? composerTextEl.value : '';
    const countEl = document.getElementById('post-char-count');
    const pubBtn = document.getElementById('publish-post-btn');
    if (countEl) countEl.textContent = `${txt.length} / 1000`;
    if (pubBtn) pubBtn.disabled = !txt.trim() && !pendingUploadedImage && !pendingUploadedImageFile;
    if (composerTextEl) {
      composerTextEl.style.height = 'auto';
      composerTextEl.style.height = Math.min(260, Math.max(96, composerTextEl.scrollHeight)) + 'px';
    }
  }

  function openCreatePostModal(prefillText = '') {
    const modalEl = document.getElementById('create-post-modal');
    const avatarEl = document.getElementById('composer-user-avatar');
    const me = getCurrentUser();
    if (avatarEl && me) {
      avatarEl.innerHTML = renderAvatarHTML(me, 'h-10 w-10 text-sm');
    }
    if (composerTextEl && prefillText) {
      composerTextEl.value = prefillText;
    }
    if (modalEl) modalEl.classList.remove('hidden');
    syncComposerModalState();
    if (window.lucide) window.lucide.createIcons();
    setTimeout(() => { if (composerTextEl) composerTextEl.focus(); }, 40);
  }

  if (composerTextEl) {
    composerTextEl.addEventListener('input', syncComposerModalState);
  }
  if (mediaUploadBtn && fileInp) {
    mediaUploadBtn.addEventListener('click', () => fileInp.click());
  }
  if (visSel) {
    visSel.addEventListener('change', () => {
      if (visSel.value === 'upload' && fileInp) fileInp.click();
      else {
        pendingUploadedImage = ''; pendingUploadedImageFile = null;
        const p = document.getElementById('post-upload-preview'); if (p) p.classList.add('hidden');
        const vEl = document.getElementById('post-upload-video'); if (vEl) { vEl.src = ''; vEl.classList.add('hidden'); }
        syncComposerModalState();
      }
    });
  }
  if (fileInp) {
    fileInp.addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0]; if (!f) { if (visSel) visSel.value = 'none'; syncComposerModalState(); return; }
      if (f.size > 35 * 1024 * 1024) {
        showToast('File size must be under 35MB.', 'error');
        e.target.value = '';
        return;
      }
      if (visSel) visSel.value = 'upload';
      pendingUploadedImageFile = f;
      const imgEl = document.getElementById('post-upload-img');
      const vidEl = document.getElementById('post-upload-video');
      const prevBox = document.getElementById('post-upload-preview');
      if (f.type && f.type.startsWith('video/')) {
        pendingUploadedImage = '';
        if (imgEl) imgEl.classList.add('hidden');
        if (vidEl) { vidEl.src = URL.createObjectURL(f); vidEl.classList.remove('hidden'); }
        if (prevBox) prevBox.classList.remove('hidden');
        syncComposerModalState();
      } else {
        if (vidEl) { vidEl.src = ''; vidEl.classList.add('hidden'); }
        if (imgEl) imgEl.classList.remove('hidden');
        const r = new FileReader();
        r.onload = () => {
          pendingUploadedImage = String(r.result || '');
          if (imgEl) imgEl.src = pendingUploadedImage;
          if (prevBox) prevBox.classList.remove('hidden');
          syncComposerModalState();
        };
        r.readAsDataURL(f);
      }
    });
  }
  on('clear-post-upload', 'click', () => {
    pendingUploadedImage = ''; pendingUploadedImageFile = null;
    if (fileInp) fileInp.value = '';
    if (visSel) visSel.value = 'none';
    const vEl = document.getElementById('post-upload-video'); if (vEl) { vEl.src = ''; vEl.classList.add('hidden'); }
    const imgEl = document.getElementById('post-upload-img'); if (imgEl) { imgEl.src = ''; imgEl.classList.remove('hidden'); }
    const p = document.getElementById('post-upload-preview'); if (p) p.classList.add('hidden');
    syncComposerModalState();
  });

  on('save-draft-btn', 'click', async () => {
    const me = requireAuth('save private drafts'); if (!me) return;
    const text = document.getElementById('post-text-input').value.trim();
    if (!text) { showToast('Write a draft first.', 'error'); return; }
    try {
      const data = await spiciApi('/api/drafts', {
        method: 'POST',
        body: {
          category: document.getElementById('post-category-input').value,
          mood: document.getElementById('post-mood-input').value,
          text
        }
      });
      applyServerSnapshot(data.state);
      document.getElementById('post-text-input').value = '';
      closeModal('create-post-modal');
      saveState(); showToast('Saved to Private Drafts in Profile!'); renderAll();
    } catch (err) { showToast(err.message || 'Failed to save draft.', 'error'); }
  });

  on('publish-post-btn', 'click', async () => {
    const me = requireAuth('post'); if (!me) return;
    if (!checkRateLimit('posts', 30)) { showToast('Calm pace limit reached (max 30 posts/hour).', 'error'); return; }
    const textEl = document.getElementById('post-text-input');
    const text = textEl.value.trim(); if (!text) { showToast('Write something first.', 'error'); return; }
    const flag = checkContentSafety(text); if (flag) { showToast(flag, 'error'); return; }
    const topic = composerSelectedTopic || '';
    const derivedRealm = deriveRealmFromTopic(topic, document.getElementById('post-category-input').value);
    const cat = derivedRealm === 'science' ? 'Science' : 'Spirituality';
    const mood = document.getElementById('post-mood-input').value;
    const sourceUrl = cat === 'Science' ? document.getElementById('post-source-input').value.trim() : '';
    const hasUpload = Boolean(pendingUploadedImageFile || pendingUploadedImage);
    const v = hasUpload ? 'upload' : (visSel ? visSel.value : 'none');
    let img = hasUpload ? pendingUploadedImage : (v && v !== 'none' ? 'visual:' + v : '');
    const pubBtn = document.getElementById('publish-post-btn');
    if (pubBtn) { pubBtn.disabled = true; pubBtn.textContent = 'Posting...'; }
    try {
      if (v === 'upload' && (pendingUploadedImageFile || pendingUploadedImage)) {
        showToast('Uploading media...');
        img = await uploadMediaToServer(pendingUploadedImageFile || pendingUploadedImage, pendingUploadedImageFile ? pendingUploadedImageFile.name : 'post.png');
      }
      const tempId = 'post-' + Date.now();
      if (v !== 'upload') {
        state.posts.unshift({
          id: tempId,
          authorId: me.id,
          category: cat,
          realm: derivedRealm,
          mood,
          topic,
          text,
          image: img,
          sourceUrl,
          plainSummary: cat === 'Science' ? text.slice(0, 140) : '',
          dateKey: getDateKeyOffset(0),
          createdAt: 'Just now',
          createdTs: Date.now(),
          reactions: { resonates: [], insightful: [], curious: [] },
          savedBy: [],
          repostedBy: [],
          comments: []
        });
        textEl.value = ''; document.getElementById('post-source-input').value = '';
        closeModal('create-post-modal');
        saveState(); showToast('Post published for everyone!'); renderAll();
      }
      const data = await spiciApi('/api/posts', {
        method: 'POST',
        body: {
          id: v !== 'upload' ? tempId : undefined,
          category: cat,
          realm: derivedRealm,
          mood,
          topic,
          text,
          image: img,
          sourceUrl,
          plainSummary: cat === 'Science' ? text.slice(0, 140) : ''
        }
      });
      applyServerSnapshot(data.state);
      textEl.value = ''; document.getElementById('post-source-input').value = ''; pendingUploadedImage = ''; pendingUploadedImageFile = null;
      composerSelectedTopic = '';
      document.querySelectorAll('.composer-topic-pill').forEach((btn) => {
        btn.className = 'composer-topic-pill shrink-0 rounded-full border border-white/15 px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:border-amber-400/50';
      });
      if (visSel) visSel.value = 'none';
      const vEl = document.getElementById('post-upload-video'); if (vEl) { vEl.src = ''; vEl.classList.add('hidden'); }
      const prev = document.getElementById('post-upload-preview'); if (prev) prev.classList.add('hidden');
      closeModal('create-post-modal');
      syncComposerModalState();
      saveState();
      if (v === 'upload') showToast('Post published for everyone!');
      renderAll();
    } catch (err) {
      showToast(err.message || 'Failed to publish post.', 'error');
    } finally {
      if (pubBtn) { pubBtn.textContent = 'Post'; syncComposerModalState(); }
    }
  });

  // Q19 Save Edited Post
  on('edit-post-form', 'submit', async (e) => {
    e.preventDefault();
    const pid = document.getElementById('edit-post-id').value;
    const text = document.getElementById('edit-post-text').value.trim();
    const sourceUrl = document.getElementById('edit-post-source').value.trim();
    if (!text) return;
    try {
      const data = await spiciApi(`/api/posts/${encodeURIComponent(pid)}`, {
        method: 'PUT',
        body: { text, sourceUrl }
      });
      applyServerSnapshot(data.state);
      saveState(); closeModal('edit-post-modal'); showToast('Post updated!'); renderAll();
    } catch (err) { showToast(err.message || 'Failed to update post.', 'error'); }
  });

  // Cloud Video Upload for Reels
  on('reel-video-file', 'change', (e) => {
    const f = e.target.files && e.target.files[0];
    const nameEl = document.getElementById('reel-video-file-name');
    if (f && f.size > 35 * 1024 * 1024) {
      showToast('Reel video must be under 35MB.', 'error');
      e.target.value = '';
      pendingReelVideoFile = null;
      pendingReelVideoUrl = '';
      if (nameEl) { nameEl.textContent = ''; nameEl.classList.add('hidden'); }
      return;
    }
    pendingReelVideoFile = f || null;
    pendingReelVideoUrl = f ? URL.createObjectURL(f) : '';
    if (f) {
      if (nameEl) { nameEl.textContent = `Selected: ${f.name} (${(f.size / (1024 * 1024)).toFixed(1)} MB)`; nameEl.classList.remove('hidden'); }
    } else if (nameEl) {
      nameEl.textContent = '';
      nameEl.classList.add('hidden');
    }
  });
  on('app-search-input', 'input', (e) => {
    state.searchQuery = e.target.value;
    renderSearch();
    if (window.lucide) window.lucide.createIcons();
  });

  on('open-create-reel-btn', 'click', () => {
    if (!requireAuth('create a reel')) return;
    const modal = document.getElementById('reel-create-modal');
    if (modal) modal.classList.remove('hidden');
    pushNavHistory();
  });
  on('create-reel-form', 'submit', async (e) => {
    e.preventDefault();
    const me = requireAuth('create a reel'); if (!me) return;
    const realm = document.getElementById('reel-realm-input').value;
    const title = document.getElementById('reel-title-input').value.trim();
    const caption = document.getElementById('reel-caption-input').value.trim();
    const credit = document.getElementById('reel-credit-input').value.trim();
    const pubBtn = e.target.querySelector('button[type="submit"]');
    let videoUrl = '';
    try {
      if (pendingReelVideoFile) {
        if (pubBtn) pubBtn.disabled = true;
        showToast('Uploading reel video...');
        videoUrl = await uploadMediaToServer(pendingReelVideoFile, pendingReelVideoFile.name);
      } else if (pendingReelVideoUrl && !pendingReelVideoUrl.startsWith('blob:')) {
        videoUrl = pendingReelVideoUrl;
      } else {
        showToast('Please select a video file to publish a Reel.', 'error');
        return;
      }
      const data = await spiciApi('/api/reels', {
        method: 'POST',
        body: { realm, mode: 'video', title, caption, credit, image: '', videoUrl }
      });
      applyServerSnapshot(data.state);
      pendingReelVideoUrl = '';
      pendingReelVideoFile = null;
      state.currentReelIndex = 0;
      e.target.reset();
      const nameEl = document.getElementById('reel-video-file-name');
      if (nameEl) { nameEl.textContent = ''; nameEl.classList.add('hidden'); }
      closeModal('reel-create-modal'); saveState(); showToast('Reel published for everyone!'); renderAll();
    } catch (err) {
      showToast(err.message || 'Could not publish reel.', 'error');
    } finally {
      if (pubBtn) pubBtn.disabled = false;
    }
  });

  on('edit-reel-form', 'submit', async (e) => {
    e.preventDefault();
    const rid = document.getElementById('edit-reel-id').value;
    const title = document.getElementById('edit-reel-title').value.trim();
    const caption = document.getElementById('edit-reel-caption').value.trim();
    const realm = document.getElementById('edit-reel-realm').value;
    const credit = document.getElementById('edit-reel-credit').value.trim();
    if (!rid || !title) return;
    try {
      const data = await spiciApi(`/api/reels/${encodeURIComponent(rid)}`, {
        method: 'PUT',
        body: { title, caption, realm, credit }
      });
      applyServerSnapshot(data.state);
      saveState();
      closeModal('edit-reel-modal');
      showToast('Reel updated!');
      renderAll();
    } catch (err) { showToast(err.message || 'Failed to update reel.', 'error'); }
  });

  on('follow-list-search', 'input', (e) => {
    activeFollowListState.query = e.target.value || '';
    renderFollowListModalBody();
  });

  // Profile Edit & Q34 DPDP Permanent Account Deletion
  on('edit-profile-form', 'submit', async (e) => {
    e.preventDefault();
    const me = getCurrentUser(); if (!me) return;
    const name = document.getElementById('edit-name').value.trim() || me.name;
    const usernameEl = document.getElementById('edit-username');
    const username = usernameEl && !usernameEl.disabled ? usernameEl.value.trim().replace(/^@+/, '') : me.username;
    const focus = document.getElementById('edit-focus').value.trim() || me.focus;
    const bio = document.getElementById('edit-bio').value.trim();
    const selPronouns = (document.getElementById('edit-gender')?.value || '').trim();
    const customPronouns = (document.getElementById('edit-pronouns-custom')?.value || '').trim();
    const gender = selPronouns === 'Custom' ? customPronouns : selPronouns;
    const education = (document.getElementById('edit-education')?.value || '').trim();
    const country = (document.getElementById('edit-country')?.value || 'India').trim();
    const city = (document.getElementById('edit-city')?.value || '').trim();
    const avatarUrl = editPhotoPicker ? editPhotoPicker.getPhoto() : (me.avatarUrl || '');
    try {
      const data = await spiciApi('/api/auth/profile', { method: 'PUT', body: { name, username, focus, bio, gender, education, country, city, avatarUrl } });
      applyServerSnapshot(data.state, data.user);
      const newUsername = (data.user && data.user.username) || username;
      if (newUsername && /^\/@[^/]+/i.test(window.location.pathname)) {
        history.replaceState(captureNavSnapshot(), '', '/@' + encodeURIComponent(newUsername));
      }
      if (editPhotoPicker) editPhotoPicker.closeMenu();
      saveState(); closeModal('edit-profile-modal'); showToast('Profile updated!'); renderAll();
    } catch (err) { showToast(err.message || 'Could not update profile.', 'error'); }
  });

  on('confirm-delete-account-btn', 'click', async () => {
    const me = getCurrentUser(); if (!me) return;
    try {
      const data = await spiciApi('/api/auth/account', { method: 'DELETE' });
      clearDeviceAuth();
      applyServerSnapshot(data.state, null);
      state.currentUserId = null;
      saveState(); closeModal('delete-account-modal'); showToast('Account & personal data permanently deleted.'); switchMode('website', 'signin');
    } catch (err) { showToast(err.message || 'Could not delete account.', 'error'); }
  });

  // Unified Light Theme Active

  // Multi-page clean URL & query route initialization — instant Home Feed boot (<100ms, zero Login flash)
  try {
    localStorage.removeItem('spici_platform_world_v4');
    localStorage.removeItem('spici_user');
    localStorage.removeItem('spici_today_feed');
  } catch { }
  const initialHash = resolveQueryOrHashRoute();
  const cachedUser = loadSpiciUserCache();
  if (cachedUser && cachedUser.id) {
    if (!state.currentUserId) state.currentUserId = cachedUser.id;
    if (!state.users.some((u) => u.id === cachedUser.id)) {
      state.users.unshift(cachedUser);
    }
  }
  const cachedTodayPosts = loadTodayFeedCache();
  if (cachedTodayPosts && cachedTodayPosts.length && !state.posts.length) {
    state.posts = cachedTodayPosts;
  }
  feedLoadingSkeleton = !state.posts.length;

  const isInstalledPwaGuest = isSpiciInstalled() && !getCurrentUser() && !loadDeviceAuth();
  if ((initialHash === '#signin' && !getCurrentUser()) || isInstalledPwaGuest) {
    state.mode = 'website';
    state.webPage = 'signin';
  } else {
    state.mode = 'app';
    state.appViewState = 'workspace';
    state.appTab = 'feed';
  }

  renderAll();

  // Connect real-time backend session & SSE database stream
  syncFromBackend({ initialHash });
  try {
    if (PAGE_KIND === 'home' && history.replaceState && (!history.state || !history.state.spiciNav)) {
      history.replaceState(captureNavSnapshot(), '', computeNavPath(captureNavSnapshot()));
    }
  } catch (e) { }
  window.addEventListener('popstate', (e) => {
    if (PAGE_KIND !== 'home') return;
    isRestoringHistory = true;
    try {
      const st = e && e.state;
      if (st && st.spiciNav) {
        closeAllAppModals(st.modalId || null);
        state.mode = st.mode || (getCurrentUser() ? 'app' : 'website');
        state.webPage = st.webPage || 'signin';
        state.appViewState = st.appViewState || 'workspace';
        state.appTab = st.appTab || 'feed';
        state.dashboardTab = st.dashboardTab || 'posts';
        state.viewingProfileId = st.viewingProfileId || null;
        if (st.currentReelId) {
          const pool = getReelsPool();
          const rIdx = pool.findIndex((r) => r.id === st.currentReelId);
          if (rIdx >= 0) state.currentReelIndex = rIdx;
        }
        saveState();
        renderAll();
        if (st.modalId && document.getElementById(st.modalId)) {
          document.getElementById(st.modalId).classList.remove('hidden');
        }
        return;
      }
      if (getOpenModalId()) {
        closeAllAppModals();
        renderAll();
        return;
      }
      const h = resolveQueryOrHashRoute();
      if (/^#\/?(post|reel|profile|explore|messages|notifications)/i.test(h)) {
        syncFromBackend({ initialHash: h, fromRealtime: true });
      } else if (state.mode === 'app' && (state.viewingProfileId || state.appTab !== 'feed')) {
        state.viewingProfileId = null;
        state.appTab = 'feed';
        saveState();
        renderAll();
      } else if (!getCurrentUser()) {
        state.mode = 'website';
        state.webPage = 'signin';
        saveState();
        renderAll();
      }
    } finally {
      isRestoringHistory = false;
    }
  });
  window.addEventListener('hashchange', () => {
    if (isRestoringHistory) return;
    syncFromBackend({ initialHash: window.location.hash });
  });
  document.addEventListener('keydown', (e) => {
    if (state.mode === 'app' && state.appViewState === 'workspace' && state.appTab === 'reels' && !getOpenModalId()) {
      const tag = (e.target && e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === 'ArrowDown') { e.preventDefault(); stepReelIndex(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); stepReelIndex(-1); }
    }
  });
  function syncAgentVisualViewport() {
    const botView = document.getElementById('app-view-bot');
    const isBotActive = state.mode === 'app' && state.appViewState === 'workspace' && state.appTab === 'bot';
    const isMobile = window.innerWidth < 1024;
    if (!botView || !isBotActive || !isMobile) {
      document.body.classList.remove('spici-bot-keyboard-open');
      if (botView) {
        botView.style.removeProperty('top');
        botView.style.removeProperty('height');
        botView.style.removeProperty('bottom');
      }
      return;
    }
    const vv = window.visualViewport;
    const activeEl = document.activeElement;
    const inpFocused = Boolean(activeEl && activeEl.id === 'bot-prompt-input');
    const viewportShrank = Boolean(vv && (window.innerHeight - vv.height > 120));
    const isKeyboardOpen = inpFocused || viewportShrank;
    document.body.classList.toggle('spici-bot-keyboard-open', isKeyboardOpen);
    if (vv && viewportShrank) {
      const nextTop = `${Math.max(0, Math.round(vv.offsetTop))}px`;
      const nextHeight = `${Math.round(vv.height)}px`;
      if (botView.style.top !== nextTop) botView.style.setProperty('top', nextTop, 'important');
      if (botView.style.height !== nextHeight) botView.style.setProperty('height', nextHeight, 'important');
      if (botView.style.bottom !== 'auto') botView.style.setProperty('bottom', 'auto', 'important');
    } else {
      if (botView.style.top) botView.style.removeProperty('top');
      if (botView.style.height) botView.style.removeProperty('height');
      if (botView.style.bottom) botView.style.removeProperty('bottom');
    }
  }
  if (typeof window !== 'undefined') {
    syncAgentVisualViewport();
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', syncAgentVisualViewport);
      window.visualViewport.addEventListener('scroll', syncAgentVisualViewport);
    }
    window.addEventListener('resize', syncAgentVisualViewport);
    document.addEventListener('focusin', (e) => {
      if (e.target && e.target.id === 'bot-prompt-input') {
        syncAgentVisualViewport();
      }
    });
    document.addEventListener('focusout', (e) => {
      if (e.target && e.target.id === 'bot-prompt-input') {
        setTimeout(() => {
          if (!document.activeElement || document.activeElement.id !== 'bot-prompt-input') {
            syncAgentVisualViewport();
          }
        }, 120);
      }
    });
  }

  updateMidnightCountdown();
  setInterval(updateMidnightCountdown, 60000);

  const pollUpdates = () => {
    if (document.visibilityState !== 'visible' || isBotStreaming) return;
    const ae = document.activeElement;
    const aeTag = ae && ae.tagName ? ae.tagName.toUpperCase() : '';
    if (aeTag === 'INPUT' || aeTag === 'TEXTAREA' || aeTag === 'SELECT' || (ae && ae.isContentEditable)) {
      return;
    }
    if (state.appTab === 'bot') {
      const inp = document.getElementById('bot-prompt-input');
      if (inp && inp.value.trim().length > 0) {
        return;
      }
    }
    syncFromBackend({ fromRealtime: true });
  };
  sseSyncTimer = setInterval(pollUpdates, 30000);
  if (typeof EventSource === 'function' && !sseSource) {
    try {
      sseSource = new EventSource('/api/events');
      sseSource.addEventListener('plan_updated', (ev) => {
        try {
          const payload = JSON.parse(ev.data || '{}');
          if (payload && payload.entitlements) {
            state.entitlements = payload.entitlements;
            if (state.spiciSettings && state.spiciSettings.account) {
              state.spiciSettings.account.plan = payload.entitlements.planName || 'Free';
            }
            if (state.billingMe) {
              state.billingMe.entitlements = payload.entitlements;
            }
            saveState();
            showToast(`Plan updated: ${payload.entitlements.planName}`);
            renderAll();
            if (state.appTab === 'bot') renderBotView();
          }
        } catch {}
      });
    } catch {}
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      syncFromBackend({ fromRealtime: true });
    }
  });
  if (window.spiciDesktop?.onUpdateEvent) {
    window.spiciDesktop.onUpdateEvent((payload) => {
      if (!payload || !payload.type) return;
      const prev = window._spiciPsUpdate || {};
      if (payload.type === 'available' && payload.version) {
        window._spiciUpdateStatus = `v${payload.version}`;
        window._spiciPsUpdate = { ...prev, checking: false, available: true, updating: true, autoUpdater: true, error: false, latestVersion: String(payload.version).replace(/^v/i, ''), message: `Downloading update v${payload.version} in background…` };
        showToast(`Updating to v${payload.version} in background…`);
      } else if (payload.type === 'progress' && typeof payload.percent === 'number') {
        window._spiciUpdateStatus = `${payload.percent}%`;
        window._spiciPsUpdate = { ...prev, checking: false, available: true, updating: true, autoUpdater: true, percent: payload.percent, error: false, message: `Updating in background… ${payload.percent}%` };
      } else if (payload.type === 'downloaded' && payload.version) {
        window._spiciUpdateReady = `v${payload.version}`;
        window._spiciUpdateStatus = 'Ready';
        window._spiciPsUpdate = { ...prev, checking: false, available: true, updating: false, readyToInstall: true, autoUpdater: true, percent: 100, error: false, latestVersion: String(payload.version).replace(/^v/i, ''), message: `Update v${payload.version} ready to install.` };
        if (window._spiciInstallOnReady && window.spiciDesktop?.installUpdate) {
          window._spiciInstallOnReady = false;
          showToast(`Applying update v${payload.version} and restarting…`);
          window.spiciDesktop.installUpdate();
        } else {
          showToast(`Update v${payload.version} ready. Tap Update to restart.`);
        }
      } else if (payload.type === 'not-available') {
        window._spiciUpdateStatus = 'Up to date';
        window._spiciPsUpdate = { checking: false, available: false, updating: false, error: false, message: `Up to date${payload.version ? ` (v${payload.version})` : ''}.` };
      } else if (payload.type === 'error') {
        window._spiciInstallOnReady = false;
        window._spiciUpdateStatus = 'Error';
        const rawErr = String(payload.message || 'Update error.');
        const missingConfig = /app-update\.yml|ENOENT/i.test(rawErr);
        const fallbackUrl = missingConfig ? (/Macintosh|Mac OS X/i.test(navigator.userAgent || '') ? '/downloads/mac' : '/downloads/windows') : prev.downloadUrl;
        window._spiciPsUpdate = {
          ...prev,
          checking: false,
          updating: false,
          available: missingConfig ? true : prev.available,
          autoUpdater: missingConfig ? false : prev.autoUpdater,
          downloadUrl: fallbackUrl || '',
          error: true,
          message: missingConfig ? 'This older build needs a one-time update to enable automatic updates. Tap Update to install.' : rawErr
        };
      }
      if (state.botProfileMenuOpen) { renderBotView(); if (window.lucide) window.lucide.createIcons(); }
      const psModal = document.getElementById('profile-settings-modal');
      if (psModal && !psModal.classList.contains('hidden')) renderProfileSettingsModal();
    });
  }
})();
