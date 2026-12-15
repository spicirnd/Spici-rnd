const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawnSync } = require('node:child_process');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spici-sec-test-'));
const tmpDbPath = path.join(tmpDir, 'spici_test.db');

process.env.NODE_ENV = 'test';
process.env.ALLOW_SANDBOX_OTP = 'true';
process.env.DATABASE_PATH = tmpDbPath;
process.env.SESSION_SECRET = 'spici-integration-test-secret-key-2026-abcdef';
process.env.ADMIN_EMAILS = 'admin@spici-test.example';
delete process.env.DATABASE_URL;
delete process.env.VERCEL;
delete process.env.RENDER;

const security = require('../src/config/security');
const connectors = require('../src/agent/connectors');
const db = require('../src/db/db');
const app = require('../src/server');

let server;
let baseUrl;

function createCookieJar() {
  const cookies = new Map();
  return {
    ingest(setCookieHeader) {
      const list = Array.isArray(setCookieHeader)
        ? setCookieHeader
        : (setCookieHeader ? [setCookieHeader] : []);
      for (const raw of list) {
        const firstPart = String(raw).split(';')[0];
        const eqIdx = firstPart.indexOf('=');
        if (eqIdx > 0) {
          const name = firstPart.slice(0, eqIdx).trim();
          const val = firstPart.slice(eqIdx + 1).trim();
          if (val) cookies.set(name, val);
          else cookies.delete(name);
        }
      }
    },
    header() {
      return Array.from(cookies.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
    }
  };
}

async function apiFetch(pathname, { method = 'GET', body = undefined, headers = {}, jar = null } = {}) {
  const reqHeaders = { ...headers };
  if (jar && jar.header()) {
    reqHeaders.Cookie = jar.header();
  }
  let payload = body;
  if (body && typeof body === 'object' && !Buffer.isBuffer(body)) {
    reqHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const resp = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: reqHeaders,
    body: payload,
    redirect: 'manual'
  });
  if (jar) {
    const getSetCookie = resp.headers.getSetCookie ? resp.headers.getSetCookie() : resp.headers.get('set-cookie');
    jar.ingest(getSetCookie);
  }
  const text = await resp.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {}
  return { status: resp.status, headers: resp.headers, text, json };
}

test.before(async () => {
  await db.init();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await db.close();
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {}
});

test('1. Production startup fails fast when SESSION_SECRET is missing/weak or DATABASE_URL is missing', () => {
  const runCheck = (envOverrides) => {
    return spawnSync(
      process.execPath,
      ['-e', 'require("./src/config/security").validateProductionEnvironment({ isCloudDb: false });'],
      {
        cwd: path.join(__dirname, '..'),
        env: { ...process.env, ...envOverrides },
        encoding: 'utf8'
      }
    );
  };

  const missingSecret = runCheck({
    NODE_ENV: 'production',
    SESSION_SECRET: '',
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/db'
  });
  assert.notEqual(missingSecret.status, 0);
  assert.match(missingSecret.stderr, /\[SECURITY\]/);

  const weakSecret = runCheck({
    NODE_ENV: 'production',
    SESSION_SECRET: 'spici-rnd-realtime-session-2026',
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/db'
  });
  assert.notEqual(weakSecret.status, 0);
  assert.match(weakSecret.stderr, /\[SECURITY\]/);

  const missingDb = runCheck({
    NODE_ENV: 'production',
    SESSION_SECRET: 'a-very-strong-production-secret-key-with-high-entropy-9876543210',
    DATABASE_URL: ''
  });
  assert.notEqual(missingDb.status, 0);
  assert.match(missingDb.stderr, /\[DATABASE\]/);

  assert.equal(security.isWeakSecret('short'), true);
  assert.equal(security.isWeakSecret('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'), true);
  assert.equal(security.isWeakSecret('aB3$eF7!iJ9@mN2#pQ5^rS8&uV1*xY4z'), false);
});

test('2. /api/health returns 200 and security headers are set', async () => {
  const res = await apiFetch('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.ok(res.headers.get('content-security-policy'));
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('3. Registration validation, OTP reuse prevention, expiration, and 5-attempt lockout (429)', async () => {
  const badReg = await apiFetch('/api/auth/register', {
    method: 'POST',
    body: { username: 'ab', email: 'bad', password: '123', phone: '123' }
  });
  assert.equal(badReg.status, 400);
  assert.equal(badReg.json.success, false);

  const regEmail = 'otpflow@spici-test.example';
  const regRes = await apiFetch('/api/auth/register', {
    method: 'POST',
    body: {
      username: 'otp_tester',
      email: regEmail,
      password: 'StrongPassword!123',
      phone: '9876500001',
      display_name: 'OTP Tester'
    }
  });
  assert.equal(regRes.status, 200);
  assert.equal(regRes.json.otpRequired, true);
  assert.match(String(regRes.json.sandboxOtp || ''), /^\d{6}$/);

  const wrongOtp = regRes.json.sandboxOtp === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) {
    const fail = await apiFetch('/api/auth/register/verify-otp', {
      method: 'POST',
      body: { email: regEmail, otp: wrongOtp }
    });
    assert.equal(fail.status, 400);
  }
  const locked = await apiFetch('/api/auth/register/verify-otp', {
    method: 'POST',
    body: { email: regEmail, otp: regRes.json.sandboxOtp }
  });
  assert.equal(locked.status, 429);

  // Expired OTP check
  const expEmail = 'expired@spici-test.example';
  await db.savePendingOtp({
    email: expEmail,
    username: 'exp_user',
    otp_hash: '$2a$08$invalidhashplaceholder000000000000000000000000000000',
    payload_json: JSON.stringify({ username: 'exp_user', email: expEmail, password_hash: 'x' }),
    expires_ts: Date.now() - 5000
  });
  const expRes = await apiFetch('/api/auth/register/verify-otp', {
    method: 'POST',
    body: { email: expEmail, otp: '123456' }
  });
  assert.equal(expRes.status, 400);
  assert.match(expRes.json.error, /expired/i);

  // Successful registration & OTP reuse prevention
  const okEmail = 'validuser@spici-test.example';
  const okReg = await apiFetch('/api/auth/register', {
    method: 'POST',
    body: {
      username: 'valid_tester',
      email: okEmail,
      password: 'StrongPassword!123',
      phone: '9876500002'
    }
  });
  assert.equal(okReg.status, 200);
  const jar = createCookieJar();
  const verify1 = await apiFetch('/api/auth/register/verify-otp', {
    method: 'POST',
    jar,
    body: { email: okEmail, otp: okReg.json.sandboxOtp }
  });
  assert.equal(verify1.status, 201);
  assert.equal(verify1.json.success, true);

  const verify2 = await apiFetch('/api/auth/register/verify-otp', {
    method: 'POST',
    body: { email: okEmail, otp: okReg.json.sandboxOtp }
  });
  assert.equal(verify2.status, 400);
});

test('4. Real-SQLite multi-user lifecycle: admin authz, post ownership, /uploads 403, billing regression, logout revocation, and deleteUserByUuid', async () => {
  const registerAndVerify = async ({ username, email, phone }) => {
    const r1 = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: { username, email, password: 'StrongPassword!123', phone }
    });
    assert.equal(r1.status, 200);
    const jar = createCookieJar();
    const r2 = await apiFetch('/api/auth/register/verify-otp', {
      method: 'POST',
      jar,
      body: { email, otp: r1.json.sandboxOtp }
    });
    assert.equal(r2.status, 201);
    return { jar, user: r2.json.user, deviceToken: r2.json.deviceToken };
  };

  const adminUser = await registerAndVerify({
    username: 'spici_admin_user',
    email: 'admin@spici-test.example',
    phone: '9876500010'
  });
  const normalUser = await registerAndVerify({
    username: 'spici_member_user',
    email: 'member@spici-test.example',
    phone: '9876500011'
  });

  // Admin authz 403 vs 200
  const nonAdminOverview = await apiFetch('/api/admin/overview', { jar: normalUser.jar });
  assert.equal(nonAdminOverview.status, 403);
  const adminOverview = await apiFetch('/api/admin/overview', { jar: adminUser.jar });
  assert.equal(adminOverview.status, 200);
  assert.equal(adminOverview.json.success, true);

  // Server-generated post ID & ownership
  const clientSuppliedId = 'evil-custom-id-123';
  const createPost = await apiFetch('/api/posts', {
    method: 'POST',
    jar: adminUser.jar,
    body: { id: clientSuppliedId, text: 'Integration test post', category: 'Science' }
  });
  assert.equal(createPost.status, 201);
  assert.notEqual(createPost.json.postId, clientSuppliedId);
  assert.match(createPost.json.postId, /^post-/);

  const memberDelete = await apiFetch(`/api/posts/${createPost.json.postId}`, {
    method: 'DELETE',
    jar: normalUser.jar
  });
  assert.equal(memberDelete.status, 403);

  // Private /uploads/workspaces & /uploads/doc-* blocked with 403
  const wsBlocked = await apiFetch('/uploads/workspaces/secret.md');
  assert.equal(wsBlocked.status, 403);
  const docBlocked = await apiFetch('/uploads/doc-12345.pdf');
  assert.equal(docBlocked.status, 403);

  // Workspace & approval isolation
  await apiFetch('/api/agent/workspace', {
    method: 'POST',
    jar: adminUser.jar,
    body: { filePath: 'notes/private.md', content: 'Admin secret note' }
  });
  const memberFiles = await apiFetch('/api/agent/workspace', { jar: normalUser.jar });
  assert.equal(memberFiles.status, 200);
  assert.equal((memberFiles.json.workspaceFiles || []).some((f) => f.filePath === 'notes/private.md'), false);

  const approval = await db.createAgentApproval({
    id: 'apr-test-1',
    userId: adminUser.user.id,
    sessionId: 's1',
    botId: 'coordinator',
    actionType: 'save_to_knowledge_vault',
    title: 'Admin Approval',
    payload: { title: 'Test', content: 'Test' }
  });
  assert.ok(approval);
  const memberApprove = await apiFetch('/api/agent/approvals/apr-test-1/approve', {
    method: 'POST',
    jar: normalUser.jar,
    body: {}
  });
  assert.ok(memberApprove.status === 400 || memberApprove.status === 404);
  assert.equal(memberApprove.json.success, false);

  // SQLite verifyBillingOrderAdmin approve regression test
  const order = await db.createBillingOrder({
    id: 'ORD-TEST-001',
    userId: normalUser.user.id,
    planId: 'starter',
    amountInr: 49,
    durationDays: 30,
    upiIntentUrl: 'upi://pay?am=49.00'
  });
  assert.equal(order.status, 'pending');
  await db.submitBillingUtr({
    orderId: 'ORD-TEST-001',
    userId: normalUser.user.id,
    utr: '123456789012'
  });
  const verifyRes = await apiFetch('/api/admin/payments/ORD-TEST-001/verify', {
    method: 'POST',
    jar: adminUser.jar,
    body: { action: 'approve' }
  });
  assert.equal(verifyRes.status, 200);
  assert.equal(verifyRes.json.order.status, 'verified');

  // Logout device-token revocation
  const tokenToRevoke = normalUser.deviceToken;
  assert.ok(tokenToRevoke);
  const logoutRes = await apiFetch('/api/auth/logout', {
    method: 'POST',
    jar: normalUser.jar,
    body: { deviceToken: tokenToRevoke }
  });
  assert.equal(logoutRes.status, 200);
  const resumeRes = await apiFetch('/api/auth/resume', {
    method: 'POST',
    body: { deviceToken: tokenToRevoke }
  });
  assert.equal(resumeRes.status, 401);

  // Full deleteUserByUuid cleanup
  const deleted = await db.deleteUserByUuid(normalUser.user.id);
  assert.equal(deleted, true);
  assert.equal(Boolean(await db.findByUuid(normalUser.user.id)), false);
});

test('5. Connector SSRF blocking rejects localhost, metadata, RFC1918, ::1, *.internal, and file://', async () => {
  const blockedUrls = [
    'http://127.0.0.1:8080/hook',
    'http://localhost:3000/api',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.1/internal',
    'http://172.16.0.5/internal',
    'http://192.168.1.10/admin',
    'http://[::1]:8080/hook',
    'https://service.internal/webhook',
    'file:///etc/passwd'
  ];
  for (const url of blockedUrls) {
    assert.throws(() => connectors.validateExternalUrl(url), /Blocked|http:\/\/ or https:\/\/|Invalid/);
  }
  assert.equal(
    connectors.validateExternalUrl('https://hooks.slack.com/services/T00/B00/XXX'),
    'https://hooks.slack.com/services/T00/B00/XXX'
  );
});

test('6. API error handling returns clean JSON for 404, 400 malformed JSON, and 413 payload > 2MB', async () => {
  const notFound = await apiFetch('/api/non-existent-endpoint');
  assert.equal(notFound.status, 404);
  assert.equal(notFound.json.success, false);

  const badJson = await apiFetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"broken": '
  });
  assert.equal(badJson.status, 400);
  assert.equal(badJson.json.success, false);

  const bigPayload = JSON.stringify({ data: 'x'.repeat(2.2 * 1024 * 1024) });
  const tooLarge = await apiFetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: bigPayload
  });
  assert.equal(tooLarge.status, 413);
  assert.equal(tooLarge.json.success, false);
});

test('7. SQLite vs PostgreSQL export parity check', () => {
  const pgMod = require('../src/db/db-pg');
  const pgProto = pgMod.createPgDb('postgresql://user:pass@localhost:5432/spici');
  const requiredMethods = [
    'init',
    'close',
    'findByUuid',
    'findByUsername',
    'findByEmail',
    'findByPhone',
    'findByLogin',
    'createUser',
    'deleteUserByUuid',
    'getFullStateSnapshot',
    'verifyBillingOrderAdmin',
    'createBillingOrder',
    'submitBillingUtr',
    'getAdminAnalyticsOverview'
  ];
  for (const fn of requiredMethods) {
    assert.equal(typeof db[fn], 'function', `SQLite db missing ${fn}`);
    assert.equal(typeof pgProto[fn], 'function', `PostgreSQL db-pg missing ${fn}`);
  }
});

test('8. Frontend JS files pass node --check syntax parsing', () => {
  const frontendFiles = [
    'public/spici.js',
    'public/spici-live-voice.js',
    'public/sw.js'
  ];
  for (const rel of frontendFiles) {
    const res = spawnSync(process.execPath, ['--check', path.join(__dirname, '..', rel)], {
      encoding: 'utf8'
    });
    assert.equal(res.status, 0, `${rel} syntax check failed: ${res.stderr}`);
  }
});
