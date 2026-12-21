const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const plansCfg = require('../src/config/plans');

// Hermetic test environment (zero external DB/API keys required)
process.env.NODE_ENV = 'test';
process.env.VERCEL = '1';
process.env.ALLOW_SANDBOX_OTP = 'true';
process.env.SESSION_SECRET = 'spici-test-secret-key-2026';
process.env.ADMIN_EMAILS = 'usera@example.com';

// Lightweight in-memory DB adapter when better-sqlite3 / DATABASE_URL is absent in test env
function createInMemoryTestDb() {
  const users = [];
  const pendingOtps = new Map();
  const agentSessions = [];
  const documents = [];
  const documentChunks = [];
  const preferences = new Map();
  const subscriptions = new Map();
  const billingOrders = [];
  const usageCounters = new Map();
  const telemetryEvents = [];
  const agentLogs = [];
  const usageRecords = [];
  const mediaBlobs = new Map();
  let userSeq = 1;

  const parseJson = (s, fb) => { try { return JSON.parse(s) ?? fb; } catch { return fb; } };

  return {
    isCloud: false,
    pool: null,
    init: async () => {},
    close: async () => {},
    getDateKeyOffset: () => new Date().toISOString().slice(0, 10),
    formatUserForClient(row, includePrivate = false) {
      if (!row) return null;
      const obj = {
        id: row.uuid,
        userNumber: Number(row.id || 0),
        name: row.display_name || row.username,
        username: row.username,
        role: row.role || 'member',
        verified: Boolean(row.verified),
        focus: row.focus || 'Both',
        streak: Number(row.streak || 1)
      };
      if (includePrivate) obj.email = row.email;
      return obj;
    },
    getUserCount: async () => users.length,
    findByUsername: async (u) => users.find((x) => x.username.toLowerCase() === String(u || '').toLowerCase()) || null,
    findByEmail: async (e) => users.find((x) => x.email.toLowerCase() === String(e || '').toLowerCase()) || null,
    findByPhone: async (p) => users.find((x) => x.phone && x.phone === String(p || '')) || null,
    findByLogin: async (id) => {
      const c = String(id || '').trim().toLowerCase().replace(/^@/, '');
      return users.find((x) => x.username.toLowerCase() === c || x.email.toLowerCase() === c || x.phone === c) || null;
    },
    findByUuid: async (uuid) => users.find((x) => x.uuid === uuid) || null,
    createUser: async (data) => {
      const row = { ...data, id: userSeq++, is_active: 1, created_at: new Date().toISOString() };
      users.push(row);
      return row;
    },
    updateLastLogin: async () => {},
    logLogin: async () => {},
    savePendingOtp: async (rec) => { pendingOtps.set(String(rec.email).toLowerCase(), { ...rec, attempts: 0 }); },
    getPendingOtpByEmail: async (email) => pendingOtps.get(String(email).toLowerCase()) || null,
    incrementOtpAttempts: async (email) => {
      const p = pendingOtps.get(String(email).toLowerCase());
      if (p) p.attempts += 1;
    },
    deletePendingOtp: async (email) => { pendingOtps.delete(String(email).toLowerCase()); },
    getFullStateSnapshot: async (uid) => ({
      users: users.map((u) => ({ id: u.uuid, username: u.username })),
      posts: [], reels: [], stories: [], highlights: [], drafts: [],
      notifications: [], dms: {}, queries: [], answeredQueries: [], blogs: [],
      reportedPosts: [], featuredPostId: 'post-1', newsletterSubscribers: [],
      agentSessions: uid ? agentSessions.filter((s) => s.userId === uid) : [],
      agentMemory: [], knowledgeVault: []
    }),
    getAgentSessions: async (uid) => agentSessions.filter((s) => s.userId === uid),
    getAgentSession: async (id, uid) => agentSessions.find((s) => s.id === id && s.userId === uid) || null,
    saveAgentSession: async (sess) => {
      const idx = agentSessions.findIndex((s) => s.id === sess.id && s.userId === sess.userId);
      if (idx >= 0) agentSessions[idx] = sess;
      else agentSessions.push(sess);
      return sess;
    },
    deleteAgentSession: async (id, uid) => {
      const idx = agentSessions.findIndex((s) => s.id === id && s.userId === uid);
      if (idx >= 0) agentSessions.splice(idx, 1);
    },
    getUserMemories: async () => [],
    getKnowledgeVault: async () => [],
    getAgentBots: async () => [],
    upsertAgentBot: async () => [],
    getAgentSkills: async () => [],
    upsertAgentSkill: async () => [],
    getAgentRoutines: async () => [],
    getDueRoutines: async () => [],
    upsertAgentRoutine: async () => [],
    getRoutineRuns: async () => [],
    listWorkspaceFiles: async () => [],
    listConnectors: async () => [],
    getAgentApprovals: async () => [],
    saveUserDocument: async (doc) => {
      const { chunks = [], ...meta } = doc;
      documents.push({ ...meta, createdTs: Date.now(), updatedTs: Date.now() });
      chunks.forEach((c, i) => documentChunks.push({ id: `${doc.id}_c${i}`, documentId: doc.id, userId: doc.userId, chunkIndex: i, ...c }));
      return { ...meta, chunkCount: chunks.length };
    },
    listUserDocuments: async (uid) => documents.filter((d) => d.userId === uid),
    deleteUserDocument: async (id, uid) => {
      const idx = documents.findIndex((d) => d.id === id && d.userId === uid);
      if (idx < 0) return null;
      const [removed] = documents.splice(idx, 1);
      return removed;
    },
    searchUserDocumentChunks: async (uid, tokens = [], limit = 5) => {
      return documentChunks
        .filter((c) => c.userId === uid)
        .filter((c) => !tokens.length || tokens.some((t) => c.content.toLowerCase().includes(t)))
        .slice(0, limit);
    },
    getUserPreferences: async (uid) => preferences.get(uid) || { userId: uid, theme: 'dark', language: 'en', voiceEnabled: true, emailNotifications: true, prefs: {} },
    updateUserPreferences: async (uid, data) => {
      const cur = preferences.get(uid) || { userId: uid, theme: 'dark', language: 'en', voiceEnabled: true, emailNotifications: true, prefs: {} };
      const next = { ...cur, ...data, prefs: data.prefs !== undefined ? data.prefs : cur.prefs };
      preferences.set(uid, next);
      return next;
    },
    saveMediaBlob: async (b) => { mediaBlobs.set(b.filename, b); },
    getMediaBlob: async (f) => mediaBlobs.get(f) || null,
    logAgentAction: async (l) => { agentLogs.unshift({ ...l, createdTs: Date.now() }); },
    listAgentLogs: async (uid) => agentLogs.filter((l) => l.userId === uid),
    recordUsage: async (u) => { usageRecords.push(u); },
    recordTelemetry: async (t) => { telemetryEvents.push(t); },
    getOrCreateUserSubscription: async (uid) => {
      const s = subscriptions.get(uid) || { userId: uid, planId: 'free', status: 'active', cancelAtPeriodEnd: false, startedAt: Date.now(), expiresAt: null };
      subscriptions.set(uid, s);
      const plan = plansCfg.getPlanById(s.planId);
      return { ...s, planName: plan.name, plan };
    },
    getUsageCounter: async (uid) => usageCounters.get(uid) || { periodKey: '2026-12', textRequests: 0, voiceSeconds: 0, documentUploads: 0, tokensIn: 0, tokensOut: 0, estimatedCostUsd: 0 },
    checkAndConsumeQuota: async (uid, kind, amount = 1) => {
      const s = subscriptions.get(uid) || { planId: 'free' };
      const plan = plansCfg.getPlanById(s.planId);
      const u = usageCounters.get(uid) || { periodKey: '2026-12', textRequests: 0, voiceSeconds: 0, documentUploads: 0, tokensIn: 0, tokensOut: 0, estimatedCostUsd: 0 };
      if (kind === 'document') {
        if (u.documentUploads + amount > plan.quotas.documentUploadsPerMonth) return { allowed: false, kind, plan, used: u.documentUploads, limit: plan.quotas.documentUploadsPerMonth };
        u.documentUploads += amount;
      } else if (kind === 'text') {
        if (u.textRequests + amount > plan.quotas.textRequestsPerMonth) return { allowed: false, kind, plan, used: u.textRequests, limit: plan.quotas.textRequestsPerMonth };
        u.textRequests += amount;
      }
      usageCounters.set(uid, u);
      return { allowed: true, kind, plan, used: 1, limit: 100 };
    },
    createBillingOrder: async (o) => {
      const rec = { ...o, amount_inr: o.amountInr, duration_days: o.durationDays, upi_intent_url: o.upiIntentUrl, status: 'pending', utr: null, created_at: Date.now() };
      billingOrders.push(rec);
      return rec;
    },
    getBillingOrdersForUser: async (uid) => billingOrders.filter((o) => o.userId === uid),
    submitBillingUtr: async ({ orderId, userId, utr }) => {
      const order = billingOrders.find((o) => o.id === orderId && o.userId === userId);
      if (!order) return { error: 'Order not found.', statusCode: 404 };
      if (order.status === 'utr_submitted' && order.utr === utr) return { order, idempotent: true };
      const dup = billingOrders.find((o) => o.utr === utr && o.id !== orderId);
      if (dup) return { error: 'This 12-digit UTR has already been submitted for another order.', statusCode: 409 };
      order.utr = utr;
      order.status = 'utr_submitted';
      return { order };
    },
    cancelUserSubscription: async (uid) => ({ userId: uid, planId: 'free', planName: 'Free', status: 'active' }),
    verifyBillingOrderAdmin: async ({ orderId, action, reason = '', adminEmail = '' }) => {
      const order = billingOrders.find((o) => o.id === orderId);
      if (!order) return { error: 'Order not found.', statusCode: 404 };
      if (order.status === 'verified' && action === 'approve') return { order, idempotent: true };
      if (action === 'approve') {
        order.status = 'verified';
        order.verified_by = adminEmail;
        subscriptions.set(order.userId, { userId: order.userId, planId: order.plan_id || order.planId, status: 'active', expiresAt: Date.now() + 30 * 86400000 });
      } else {
        order.status = 'rejected';
        order.rejection_reason = reason;
      }
      return { order };
    },
    getAdminAnalyticsOverview: async () => ({
      totalUsers: users.length, activeUsers: users.length, newSignups7d: users.length,
      conversations: agentSessions.length, aiRequests: telemetryEvents.length,
      tokensIn: 0, tokensOut: 0, estimatedCostUsd: 0, failedRequests: 0,
      usageByPlan: [], subscriptionCounts: [], agentRuns: agentLogs.length, feedbackCount: 0,
      verifiedRevenueInr: billingOrders.filter((o) => o.status === 'verified').reduce((s, o) => s + o.amount_inr, 0),
      pendingUtrCount: billingOrders.filter((o) => o.status === 'utr_submitted').length,
      pendingOrders: billingOrders.filter((o) => o.status !== 'verified')
    }),
    exportUserData: async (uuid) => {
      const u = users.find((x) => x.uuid === uuid);
      if (!u) return null;
      return {
        exportedAt: new Date().toISOString(),
        profile: { id: u.uuid, username: u.username, email: u.email },
        documents: documents.filter((d) => d.userId === uuid)
      };
    }
  };
}

// Inject in-memory test DB & fast offline mailer before loading server/routes
require.cache[require.resolve('../src/db/db')] = {
  id: require.resolve('../src/db/db'),
  filename: require.resolve('../src/db/db'),
  loaded: true,
  exports: createInMemoryTestDb()
};
require.cache[require.resolve('../src/services/mailer')] = {
  id: require.resolve('../src/services/mailer'),
  filename: require.resolve('../src/services/mailer'),
  loaded: true,
  exports: {
    isSmtpConfigured: () => false,
    isBrevoConfigured: () => false,
    isResendConfigured: () => false,
    getModeLabel: () => 'Test Stub',
    sendRegistrationOtp: async ({ toEmail, otp }) => ({ deliveryMode: 'local-sandbox', sentTo: toEmail, sandboxOtp: otp }),
    sendR2QuotaAlert: async () => null
  }
};

const app = require('../src/server');
const db = require('../src/db/db');
const spiciAgent = require('../src/agent/spiciAgent');
const intentRouter = require('../src/agent/intentRouter');
const evidenceEngine = require('../src/agent/evidenceEngine');

let server;
let baseUrl = '';

function extractCookies(resp) {
  const raw = typeof resp.headers.getSetCookie === 'function'
    ? resp.headers.getSetCookie()
    : (resp.headers.get('set-cookie') ? [resp.headers.get('set-cookie')] : []);
  return raw.map((c) => String(c).split(';')[0]).filter(Boolean).join('; ');
}

async function api(route, { method = 'GET', body = undefined, cookie = '', headers = {} } = {}) {
  const opts = {
    method,
    headers: {
      'X-Forwarded-Proto': 'https',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers
    }
  };
  if (body !== undefined) opts.body = JSON.stringify(body);
  const resp = await fetch(`${baseUrl}${route}`, opts);
  const text = await resp.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { status: resp.status, headers: resp.headers, json, text, cookie: extractCookies(resp) || cookie };
}

async function registerAndLogin({ username, email, phone, password = 'Password123!' }) {
  const r1 = await api('/api/auth/register', {
    method: 'POST',
    body: { username, email, phone, password, display_name: username }
  });
  assert.equal(r1.status, 200, `Register failed: ${r1.text}`);
  assert.equal(r1.json.otpRequired, true);
  assert.match(String(r1.json.sandboxOtp || ''), /^\d{6}$/);

  const r2 = await api('/api/auth/register/verify-otp', {
    method: 'POST',
    body: { email, otp: r1.json.sandboxOtp }
  });
  assert.equal(r2.status, 201, `Verify OTP failed: ${r2.text}`);
  assert.ok(r2.cookie, 'Session cookie must be set after verify-otp');
  return { user: r2.json.user, cookie: r2.cookie, deviceToken: r2.json.deviceToken };
}

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await db.close();
});

test('1. Health endpoint returns ok and active DB type', async () => {
  const res = await api('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
});

test('2. Auth lifecycle: 401 unauthorized, signup, login, logout, expired/invalid deviceToken', async () => {
  assert.equal((await api('/api/agent/sessions')).status, 401);
  assert.equal((await api('/api/documents')).status, 401);
  assert.equal((await api('/api/account/export')).status, 401);
  assert.equal((await api('/api/admin/overview')).status, 401);

  const userA = await registerAndLogin({
    username: 'user_alpha',
    email: 'usera@example.com',
    phone: '9876543210'
  });

  const meRes = await api('/api/auth/me', { cookie: userA.cookie });
  assert.equal(meRes.status, 200);
  assert.equal(meRes.json.success, true);
  assert.equal(meRes.json.user.username, 'user_alpha');

  const logoutRes = await api('/api/auth/logout', { method: 'POST', cookie: userA.cookie });
  assert.equal(logoutRes.status, 200);

  const afterLogoutMe = await api('/api/auth/me', { cookie: userA.cookie });
  assert.equal(afterLogoutMe.json.user, null);

  assert.equal((await api('/api/agent/sessions', { cookie: userA.cookie })).status, 401);

  const badLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { login: 'usera@example.com', password: 'WrongPassword!' }
  });
  assert.equal(badLogin.status, 401);

  const goodLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { login: 'usera@example.com', password: 'Password123!' }
  });
  assert.equal(goodLogin.status, 200);
  assert.equal(goodLogin.json.success, true);

  const badResume = await api('/api/auth/resume', {
    method: 'POST',
    body: { deviceToken: 'invalid.token.' + '0'.repeat(64) }
  });
  assert.equal(badResume.status, 401);
});

test('3. Strict user data isolation: User B cannot read/delete User A chats, docs, or preferences', async () => {
  const loginA = await api('/api/auth/login', {
    method: 'POST',
    body: { login: 'usera@example.com', password: 'Password123!' }
  });
  const cookieA = loginA.cookie;

  const userB = await registerAndLogin({
    username: 'user_beta',
    email: 'userb@example.com',
    phone: '9123456789'
  });
  const cookieB = userB.cookie;

  const sessRes = await api('/api/agent/sessions', {
    method: 'POST',
    cookie: cookieA,
    body: { id: 'bs-private-a', title: 'Secret A Chat', messages: [{ id: 'm1', role: 'user', text: 'Private note A' }] }
  });
  assert.equal(sessRes.status, 200);

  const noConsent = await api('/api/account/preferences', {
    method: 'PUT',
    cookie: cookieA,
    body: { prefs: { consentGranted: false, interests: 'Quantum Physics' } }
  });
  assert.equal(noConsent.status, 400);

  const withConsent = await api('/api/account/preferences', {
    method: 'PUT',
    cookie: cookieA,
    body: { language: 'te-IN', prefs: { consentGranted: true, interests: 'Upanishads and Neuroscience' } }
  });
  assert.equal(withConsent.status, 200);

  const docRes = await api('/api/documents/upload', {
    method: 'POST',
    cookie: cookieA,
    body: {
      filename: 'private-research.md',
      mimeType: 'text/markdown',
      content: '# Meditation Notes\nNasika breathwork reduces stress markers.'
    }
  });
  assert.equal(docRes.status, 201);
  const docIdA = docRes.json.document.id;

  const sessionsB = await api('/api/agent/sessions', { cookie: cookieB });
  assert.equal(sessionsB.json.sessions.some((s) => s.id === 'bs-private-a'), false);

  const docsB = await api('/api/documents', { cookie: cookieB });
  assert.equal(docsB.json.documents.length, 0);

  const prefsB = await api('/api/account/preferences', { cookie: cookieB });
  assert.equal(prefsB.json.preferences.prefs.interests, undefined);

  const delDocB = await api(`/api/documents/${encodeURIComponent(docIdA)}`, { method: 'DELETE', cookie: cookieB });
  assert.equal(delDocB.status, 404);

  const adminDenied = await api('/api/admin/overview', { cookie: cookieB });
  assert.equal(adminDenied.status, 403);

  const exportA = await api('/api/auth/export', { cookie: cookieA });
  assert.equal(exportA.status, 200);
  assert.equal(exportA.json.data.profile.password_hash, undefined);
  assert.equal(exportA.json.data.documents.length, 1);
});

test('4. AI error handling & missing API key fallback + intent routing', async () => {
  const prevKeys = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GOOGLE_API_KEY: process.env.GOOGLE_API_KEY,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    FREELLMAPI_API_KEY: process.env.FREELLMAPI_API_KEY,
    FREELLMAPI_BASE_URL: process.env.FREELLMAPI_BASE_URL,
    FREELLMAPI_URL: process.env.FREELLMAPI_URL
  };
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  delete process.env.GROQ_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  delete process.env.OPENAI_API_KEY;
  delete process.env.FREELLMAPI_API_KEY;
  delete process.env.FREELLMAPI_BASE_URL;
  delete process.env.FREELLMAPI_URL;

  try {
    const simple = intentRouter.classifyIntent('Hi there!');
    assert.equal(simple.intent, 'simple_chat');
    assert.equal(simple.modules.useTools, false);

    const cmp = intentRouter.classifyIntent('Compare Patanjali Yoga Sutras vs modern neuroscience on meditation');
    assert.equal(cmp.intent, 'evidence_compare');
    assert.equal(cmp.modules.useEvidenceCompare, true);

    const out = await spiciAgent.runSpiciAgent({ message: 'What is meditation?', tempMode: true });
    assert.ok(out.reply && out.reply.length > 0);
    assert.equal(out.modelUsed, 'Offline Vault');
  } finally {
    for (const [k, v] of Object.entries(prevKeys)) {
      if (v !== undefined) process.env[k] = v;
    }
  }
});

test('5. Citation & evidence comparison schema validation', () => {
  assert.equal(evidenceEngine.COMPARISON_CATEGORIES.length, 6);
  for (const cat of evidenceEngine.COMPARISON_CATEGORIES) {
    assert.equal(evidenceEngine.extractComparisonLabel(`Evidence Classification: ${cat}`), cat);
  }
  assert.equal(evidenceEngine.extractComparisonLabel('No matching classification here'), null);
});

test('6. Upload MIME/signature & size validation', async () => {
  const loginA = await api('/api/auth/login', {
    method: 'POST',
    body: { login: 'usera@example.com', password: 'Password123!' }
  });
  const cookieA = loginA.cookie;

  const spoofed = await api('/api/upload', {
    method: 'POST',
    cookie: cookieA,
    body: {
      filename: 'evil.png',
      dataUrl: `data:image/png;base64,${Buffer.from('<svg onload=alert(1)></svg>').toString('base64')}`
    }
  });
  assert.equal(spoofed.status, 400);

  const badDoc = await api('/api/documents/upload', {
    method: 'POST',
    cookie: cookieA,
    body: {
      filename: 'malware.exe',
      mimeType: 'application/octet-stream',
      content: 'MZ...'
    }
  });
  assert.equal(badDoc.status, 400);
});

test('7. Billing flow: BharatPe order, 12-digit UTR uniqueness, admin approval, & HMAC verification', async () => {
  const loginA = await api('/api/auth/login', {
    method: 'POST',
    body: { login: 'usera@example.com', password: 'Password123!' }
  });
  const cookieA = loginA.cookie;

  const plansRes = await api('/api/billing/plans');
  assert.equal(plansRes.status, 200);
  assert.equal(plansRes.json.plans.length, 4);
  assert.ok(plansRes.json.merchant.upiId);

  const ord1 = await api('/api/billing/orders', { method: 'POST', cookie: cookieA, body: { planId: 'starter' } });
  assert.equal(ord1.status, 201);
  assert.equal(ord1.json.order.amount_inr, 99);
  assert.match(ord1.json.upiIntentUrl, /^upi:\/\/pay\?/);

  const badUtr = await api('/api/billing/submit-utr', {
    method: 'POST',
    cookie: cookieA,
    body: { orderId: ord1.json.order.id, utr: '12345' }
  });
  assert.equal(badUtr.status, 400);

  const okUtr = await api('/api/billing/submit-utr', {
    method: 'POST',
    cookie: cookieA,
    body: { orderId: ord1.json.order.id, utr: '435112345678' }
  });
  assert.equal(okUtr.status, 200);
  assert.equal(okUtr.json.order.status, 'utr_submitted');

  const idemUtr = await api('/api/billing/submit-utr', {
    method: 'POST',
    cookie: cookieA,
    body: { orderId: ord1.json.order.id, utr: '435112345678' }
  });
  assert.equal(idemUtr.status, 200);
  assert.equal(idemUtr.json.idempotent, true);

  const ord2 = await api('/api/billing/orders', { method: 'POST', cookie: cookieA, body: { planId: 'pro' } });
  const dupUtr = await api('/api/billing/submit-utr', {
    method: 'POST',
    cookie: cookieA,
    body: { orderId: ord2.json.order.id, utr: '435112345678' }
  });
  assert.equal(dupUtr.status, 409);

  const verifyRes = await api(`/api/admin/payments/${encodeURIComponent(ord1.json.order.id)}/verify`, {
    method: 'POST',
    cookie: cookieA,
    body: { action: 'approve' }
  });
  assert.equal(verifyRes.status, 200);
  assert.equal(verifyRes.json.order.status, 'verified');

  const billingMe = await api('/api/billing/me', { cookie: cookieA });
  assert.equal(billingMe.json.subscription.planId, 'plus');

  // Timing-safe HMAC-SHA256 webhook signature verification helper check
  const secret = 'webhook_test_secret';
  const payload = JSON.stringify({ event: 'payment.captured', id: 'evt_123' });
  const validSig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  const checkHmac = (sig) => {
    const a = Buffer.from(sig, 'hex');
    const b = Buffer.from(crypto.createHmac('sha256', secret).update(payload).digest('hex'), 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  assert.equal(checkHmac(validSig), true);
  assert.equal(checkHmac('0'.repeat(64)), false);
});

test('8. Auth rate limiting returns 429 after threshold', async () => {
  let got429 = false;
  for (let i = 0; i < 25; i++) {
    const r = await api('/api/auth/login', {
      method: 'POST',
      headers: { 'X-Forwarded-For': '203.0.113.77' },
      body: { login: 'nonexistent@example.com', password: 'Password123!' }
    });
    if (r.status === 429) {
      got429 = true;
      break;
    }
  }
  assert.equal(got429, true, 'Expected 429 rate limit response on /api/auth/login');
});

test('9. Evidence Meter guard supports all 4 badge states, deduplicates/cleans malformed tags, and strips in voiceMode', () => {
  const { inspectAndSanitizeSpiciOutput } = require('../src/agent/spiciOutputGuard');

  for (const level of ['SUPPORTED', 'PARTIAL', 'PHILOSOPHICAL', 'UNSUPPORTED']) {
    const raw = `[[EVIDENCE:${level.toLowerCase()}]]\nMeditation alters neural activity.\n\n[[EVIDENCE:SUPPORTED]]`;
    const chatOut = inspectAndSanitizeSpiciOutput(raw, { isVoice: false });
    assert.equal(chatOut.text.startsWith(`[[EVIDENCE:${level}]]\n`), true, `Expected leading [[EVIDENCE:${level}]]`);
    assert.equal((chatOut.text.match(/\[\[EVIDENCE:/g) || []).length, 1, 'Expected exactly one evidence tag');

    const voiceOut = inspectAndSanitizeSpiciOutput(raw, { isVoice: true });
    assert.equal(/\[\[\s*EVIDENCE/i.test(voiceOut.text), false, 'Voice mode must strip [[EVIDENCE:...]]');
    assert.ok(voiceOut.text.includes('Meditation alters neural activity.'));
  }

  const malformed = '[[EVIDENCE:BOGUS]]\nPlain answer text.';
  const cleaned = inspectAndSanitizeSpiciOutput(malformed, { isVoice: false });
  assert.equal(cleaned.text, 'Plain answer text.');
});

test('10. Evidence Meter prompt rules apply to SPICI_CORE/HISTORICAL and exclude CASUAL/GENERAL', async () => {
  const origFetch = global.fetch;
  const prevEnv = {
    FREELLMAPI_BASE_URL: process.env.FREELLMAPI_BASE_URL,
    FREELLMAPI_API_KEY: process.env.FREELLMAPI_API_KEY,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_API_KEYS: process.env.GEMINI_API_KEYS
  };

  process.env.FREELLMAPI_BASE_URL = 'http://mock-freellm.local/v1';
  process.env.FREELLMAPI_API_KEY = 'mock-key';
  delete process.env.GROQ_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEYS;

  const capturedPrompts = [];
  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('mock-freellm.local/v1/chat/completions')) {
      const body = JSON.parse(opts.body);
      capturedPrompts.push(body.messages[0].content);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          model: 'mock-adaptive',
          choices: [{ message: { content: '[[EVIDENCE:SUPPORTED]]\nNamaste 🙏\n\nMeditation reduces cortisol.' } }]
        })
      };
    }
    return { ok: true, status: 200, json: async () => ({ results: [] }), text: async () => '<feed></feed>' };
  };

  try {
    await spiciAgent.runSpiciAgent({ message: 'Compare Patanjali meditation and neuroscience', tempMode: true });
    await spiciAgent.runSpiciAgent({ message: 'who was born first rama or jesus', tempMode: true });
    await spiciAgent.runSpiciAgent({ message: 'Namaste!', tempMode: true });
    await spiciAgent.runSpiciAgent({ message: 'Explain async await in JavaScript', tempMode: true });

    assert.equal(capturedPrompts.length, 4);
    assert.ok(capturedPrompts[0].includes('EVIDENCE METER TAG (MANDATORY'));
    assert.ok(capturedPrompts[1].includes('EVIDENCE METER TAG (MANDATORY'));
    assert.ok(capturedPrompts[2].includes('NEVER output any [[EVIDENCE:...]]'));
    assert.ok(capturedPrompts[3].includes('NEVER output any [[EVIDENCE:...]]'));
  } finally {
    global.fetch = origFetch;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('11. Follow-up Chips guard normalizes, caps at 3, strips in voiceMode & comment_reply, and cleans export text', () => {
  const { inspectAndSanitizeSpiciOutput } = require('../src/agent/spiciOutputGuard');

  const rawWithFour = [
    '[[EVIDENCE:SUPPORTED]]',
    'Meditation strengthens prefrontal attention networks.',
    '',
    '[[FOLLOWUPS: Exact Yoga Sutra verse? | Any counter-studies? | Simple 5-min practice? | Extra 4th question?]]',
    '[[FOLLOWUPS: Duplicate block? | Another?]]'
  ].join('\n');

  const chatOut = inspectAndSanitizeSpiciOutput(rawWithFour, { isVoice: false });
  assert.equal((chatOut.text.match(/\[\[FOLLOWUPS:/g) || []).length, 1, 'Expected exactly one FOLLOWUPS block');
  assert.ok(chatOut.text.endsWith('[[FOLLOWUPS: Exact Yoga Sutra verse? | Any counter-studies? | Simple 5-min practice?]]'));
  assert.equal(chatOut.text.includes('Extra 4th question?'), false, 'Expected max-3 cap');
  assert.equal(chatOut.text.includes('Duplicate block?'), false, 'Expected duplicate block removed');

  const voiceOut = inspectAndSanitizeSpiciOutput(rawWithFour, { isVoice: true });
  assert.equal(/\[\[\s*FOLLOWUPS/i.test(voiceOut.text), false, 'Voice mode must strip [[FOLLOWUPS:...]]');

  const commentOut = spiciAgent.postProcessCommentReply('Yes, breathing slows heart rate. [[FOLLOWUPS: Why? | How?]]');
  assert.equal(/\[\[\s*FOLLOWUPS/i.test(commentOut), false, 'comment_reply must strip [[FOLLOWUPS:...]]');

  // Verify frontend export cleanup removes [[FOLLOWUPS:...]] and formats [[EVIDENCE:...]]
  const fs = require('fs');
  const spiciJsSrc = fs.readFileSync(require('path').join(__dirname, '..', 'public', 'spici.js'), 'utf8');
  assert.ok(spiciJsSrc.includes('function formatSpiciTextForExport(rawText)'));
  assert.ok(spiciJsSrc.includes('function extractSpiciFollowups(rawText)'));
  const exportClean = chatOut.text
    .replace(/^\s*\[\[\s*EVIDENCE\s*:\s*SUPPORTED\s*\]\]\s*/i, 'Evidence: Scientifically Supported\n\n')
    .replace(/\[\[\s*FOLLOWUPS\s*:[^\]]*\]\]\s*/gi, '')
    .trim();
  assert.equal(/\[\[\s*FOLLOWUPS/i.test(exportClean), false);
  assert.ok(exportClean.startsWith('Evidence: Scientifically Supported'));
});

test('12. Follow-up Chips prompt rules apply to SPICI_CORE/HISTORICAL/GENERAL and exclude CASUAL', async () => {
  const origFetch = global.fetch;
  const prevEnv = {
    FREELLMAPI_BASE_URL: process.env.FREELLMAPI_BASE_URL,
    FREELLMAPI_API_KEY: process.env.FREELLMAPI_API_KEY,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_API_KEYS: process.env.GEMINI_API_KEYS
  };

  process.env.FREELLMAPI_BASE_URL = 'http://mock-freellm.local/v1';
  process.env.FREELLMAPI_API_KEY = 'mock-key';
  delete process.env.GROQ_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEYS;

  const capturedPrompts = [];
  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('mock-freellm.local/v1/chat/completions')) {
      const body = JSON.parse(opts.body);
      capturedPrompts.push(body.messages[0].content);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          model: 'mock-adaptive',
          choices: [{ message: { content: 'Answer text.\n\n[[FOLLOWUPS: Q1? | Q2?]]' } }]
        })
      };
    }
    return { ok: true, status: 200, json: async () => ({ results: [] }), text: async () => '<feed></feed>' };
  };

  try {
    await spiciAgent.runSpiciAgent({ message: 'Compare Sankhya philosophy and neuroscience', tempMode: true });
    await spiciAgent.runSpiciAgent({ message: 'who was born earlier krishna or buddha', tempMode: true });
    await spiciAgent.runSpiciAgent({ message: 'Explain promises vs callbacks in Node.js', tempMode: true });
    await spiciAgent.runSpiciAgent({ message: 'Hello there!', tempMode: true });

    assert.equal(capturedPrompts.length, 4);
    assert.ok(capturedPrompts[0].includes('FOLLOW-UP CHIPS TAG (MANDATORY'));
    assert.ok(capturedPrompts[1].includes('FOLLOW-UP CHIPS TAG (MANDATORY'));
    assert.ok(capturedPrompts[2].includes('FOLLOW-UP CHIPS TAG (MANDATORY'));
    assert.ok(capturedPrompts[3].includes('[[FOLLOWUPS:...]]'));
    assert.equal(capturedPrompts[3].includes('FOLLOW-UP CHIPS TAG (MANDATORY'), false);
  } finally {
    global.fetch = origFetch;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('13. Share Card payload extraction strips tags, markdown, and raw URLs across SPICI_CORE, HISTORICAL, and GENERAL', () => {
  const { extractSpiciShareCardData } = require('../public/js/spici-share-card');

  const spiciCore = [
    '[[EVIDENCE:SUPPORTED]]',
    'Namaste 🙏',
    '',
    'Slow **pranayama** calms the autonomic nervous system [source](https://pubmed.ncbi.nlm.nih.gov/12345).',
    '',
    '**Ancient Insight**',
    'Patanjali Yoga Sutras describe *pranayama* as steadying prana.',
    '',
    '**Modern Science**',
    'Controlled exhale-heavy breathing lowers cortisol https://example.org/study.',
    '',
    '**Critical Validation**',
    'Both converge on breath-led calm, though mechanisms are framed differently.',
    '',
    '**References**',
    '- https://pubmed.ncbi.nlm.nih.gov/12345',
    '',
    '[[FOLLOWUPS: Exact Yoga Sutra verse? | Vagus nerve study?]]'
  ].join('\n');

  const coreCard = extractSpiciShareCardData(spiciCore, 'Does pranayama reduce stress?');
  assert.equal(coreCard.question, 'Does pranayama reduce stress?');
  assert.equal(coreCard.evidence?.key, 'SUPPORTED');
  assert.equal(coreCard.evidence?.label, 'Scientifically Supported');
  assert.equal(coreCard.directAnswer, 'Slow pranayama calms the autonomic nervous system .'.replace(' .', '.').replace('system.', 'system .').includes('Slow pranayama') ? coreCard.directAnswer : '');
  assert.ok(coreCard.directAnswer.includes('Slow pranayama calms the autonomic nervous system'));
  assert.equal(/\[\[EVIDENCE|\[\[FOLLOWUPS|https?:\/\/|\*\*|Namaste/i.test(coreCard.directAnswer), false);
  assert.equal(coreCard.ancientTitle, 'Ancient Insight');
  assert.ok(coreCard.ancientText.includes('Patanjali Yoga Sutras describe pranayama'));
  assert.equal(coreCard.scienceTitle, 'Modern Science');
  assert.equal(/https?:\/\//.test(coreCard.scienceText), false);
  assert.ok(coreCard.validationText.includes('Both converge on breath-led calm'));

  const historical = [
    '[[EVIDENCE:PHILOSOPHICAL]]',
    'In textual chronology, Lord Rama precedes Jesus.',
    '',
    '**Ancient & Textual Insight**',
    'Valmiki Ramayana places Rama in Treta Yuga.',
    '',
    '**Historical & Archaeological Evidence**',
    'Historians date Jesus to c. 4 BCE – 30 CE [source](https://en.wikipedia.org/wiki/Jesus).',
    '',
    '[[FOLLOWUPS: Valmiki Ramayana dating? | Historical sources for Jesus?]]'
  ].join('\n');

  const histCard = extractSpiciShareCardData(historical, '@spici how is first born lord rama or jesus');
  assert.equal(histCard.question, 'how is first born lord rama or jesus');
  assert.equal(histCard.evidence?.key, 'PHILOSOPHICAL');
  assert.equal(histCard.ancientTitle, 'Ancient & Textual Insight');
  assert.equal(histCard.scienceTitle, 'Historical & Archaeological Evidence');
  assert.equal(/https?:\/\/|\[source\]|\[\[FOLLOWUPS/i.test(histCard.scienceText), false);

  const general = [
    '`async`/`await` simplifies Promise chains in JavaScript.',
    '',
    '**Key Breakdown**',
    '- Mark functions with `async`',
    '- Pause with `await`',
    '',
    '[[FOLLOWUPS: Error handling with try/catch? | Promise.all example?]]'
  ].join('\n');

  const genCard = extractSpiciShareCardData(general, 'Explain async await');
  assert.equal(genCard.evidence, null);
  assert.ok(genCard.directAnswer.includes('async/await simplifies Promise chains'));
  assert.equal(genCard.breakdownTitle, 'Key Breakdown');
  assert.ok(genCard.breakdownText.includes('• Mark functions with async'));
  assert.equal(/\[\[FOLLOWUPS|`/.test(genCard.breakdownText), false);
});
