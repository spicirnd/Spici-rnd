const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

process.env.NODE_ENV = 'test';
process.env.ALLOW_SANDBOX_OTP = 'true';
process.env.DATABASE_URL = '';

const {
  extractFirstName,
  buildVoiceGreeting,
  buildWavHeader,
  buildNoDoubleGreetingInstruction
} = require('../src/utils/voiceGreeting');

test('1. buildVoiceGreeting extracts first name, strips emojis from spokenText, and handles guests', () => {
  const userGreeting = buildVoiceGreeting({ display_name: 'Shiva Kumar 🙏', username: 'shiva' });
  assert.equal(userGreeting.firstName, 'Shiva');
  assert.equal(userGreeting.isGuest, false);
  assert.equal(userGreeting.displayText, 'Namaste 🙏 Shiva');
  assert.equal(userGreeting.spokenText, 'నమస్తే Shiva');
  assert.equal(userGreeting.cacheKey, 'sulafat_te_shiva');

  const guestGreeting = buildVoiceGreeting(null);
  assert.equal(guestGreeting.firstName, '');
  assert.equal(guestGreeting.isGuest, true);
  assert.equal(guestGreeting.displayText, 'Namaste 🙏');
  assert.equal(guestGreeting.spokenText, 'నమస్తే');
  assert.equal(guestGreeting.cacheKey, 'sulafat_te_guest');

  assert.equal(extractFirstName('@ananya_rao'), 'ananya');
});

test('2. buildWavHeader produces valid 44-byte RIFF/WAVE header and static namaste.wav exists', () => {
  const hdr = buildWavHeader(4800, 24000, 1, 16);
  assert.equal(hdr.length, 44);
  assert.equal(hdr.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(hdr.subarray(8, 12).toString('ascii'), 'WAVE');
  assert.equal(hdr.subarray(36, 40).toString('ascii'), 'data');
  assert.equal(hdr.readUInt32LE(40), 4800);

  const staticWav = path.join(__dirname, '..', 'public', 'audio', 'namaste.wav');
  assert.equal(fs.existsSync(staticWav), true);
  const wavBytes = fs.readFileSync(staticWav);
  assert.ok(wavBytes.length > 44);
  assert.equal(wavBytes.subarray(0, 4).toString('ascii'), 'RIFF');
});

test('3. buildNoDoubleGreetingInstruction instructs Gemini Live not to repeat Namaste', () => {
  const named = buildNoDoubleGreetingInstruction('Shiva');
  assert.match(named, /The user's name is Shiva\./);
  assert.match(named, /already greeted the user aloud with 'Namaste Shiva'/);
  assert.match(named, /Do NOT say Namaste or greet\/introduce yourself again/);

  const guest = buildNoDoubleGreetingInstruction('');
  assert.match(guest, /already greeted the user aloud with 'Namaste'/);
  assert.match(guest, /Do NOT say Namaste/);
});

test('4. GET /api/voice/greeting serves cached WAV and POST /api/agent/sessions persists & reloads voice turns', async () => {
  const app = require('../src/server');
  const db = require('../src/db/db');
  await db.init();

  const server = app.listen(0);
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Guest greeting endpoint
    const greetRes = await fetch(`${baseUrl}/api/voice/greeting?k=sulafat_te_guest`);
    assert.equal(greetRes.status, 200);
    assert.match(String(greetRes.headers.get('content-type') || ''), /audio\/wav/);
    assert.equal(greetRes.headers.get('x-greeting-cache-key'), 'sulafat_te_guest');
    const greetBuf = Buffer.from(await greetRes.arrayBuffer());
    assert.ok(greetBuf.length > 44);
    assert.equal(greetBuf.subarray(0, 4).toString('ascii'), 'RIFF');

    // Register & verify a test user for authenticated session persistence test
    const email = `voicetest_${Date.now()}@spici-test.example`;
    const username = `voicetest_${Date.now() % 100000}`;
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Kiran Rao',
        username,
        email,
        password: 'TestPassword!123'
      })
    });
    const regData = await regRes.json();
    assert.ok(regRes.status === 200 || regRes.status === 201, `Unexpected register status: ${regRes.status}`);
    const otp = regData.sandboxOtp || db.getPendingOtpForTest?.(email);
    assert.ok(otp, 'Expected sandboxOtp for test registration');

    const verifyRes = await fetch(`${baseUrl}/api/auth/register/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, otp })
    });
    assert.ok(verifyRes.status === 200 || verifyRes.status === 201, `Unexpected verify status: ${verifyRes.status}`);
    const cookie = (verifyRes.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookie, 'Expected session cookie');

    // Authenticated personalized greeting endpoint
    const authGreetRes = await fetch(`${baseUrl}/api/voice/greeting?k=sulafat_te_kiran`, {
      headers: { Cookie: cookie }
    });
    assert.equal(authGreetRes.status, 200);
    assert.match(String(authGreetRes.headers.get('content-type') || ''), /audio\/wav/);
    assert.equal(authGreetRes.headers.get('x-greeting-cache-key'), 'sulafat_te_kiran');
    const authGreetBuf = Buffer.from(await authGreetRes.arrayBuffer());
    assert.ok(authGreetBuf.length > 44);
    assert.equal(authGreetBuf.subarray(0, 4).toString('ascii'), 'RIFF');

    // Save a multi-turn voice conversation
    const sessionId = `bs-voice-${Date.now()}`;
    const messages = [
      { id: 'bm-b-1', role: 'bot', text: 'Namaste 🙏 Kiran', mode: 'voice', time: '10:00 AM' },
      { id: 'bm-u-1', role: 'user', text: 'What is consciousness in Vedanta?', mode: 'voice', time: '10:00 AM' },
      { id: 'bm-b-2', role: 'bot', text: 'In Vedanta, consciousness is the foundational awareness behind all experience.', mode: 'voice', time: '10:01 AM' },
      { id: 'bm-u-2', role: 'user', text: 'How does neuroscience view it?', mode: 'voice', time: '10:01 AM' },
      { id: 'bm-b-3', role: 'bot', text: 'Neuroscience studies it through integrated neural networks and global workspace dynamics.', mode: 'voice', time: '10:02 AM' }
    ];

    const saveRes = await fetch(`${baseUrl}/api/agent/sessions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie
      },
      body: JSON.stringify({
        id: sessionId,
        title: 'What is consciousness in Vedanta?',
        messages,
        modelMode: 'auto',
        updatedLabel: 'Just now'
      })
    });
    assert.equal(saveRes.status, 200);
    const saveData = await saveRes.json();
    assert.equal(saveData.success, true);
    assert.ok(Array.isArray(saveData.sessions));
    assert.ok(saveData.sessions.some((s) => s.id === sessionId));

    // Reload the specific voice session from DB
    const loadRes = await fetch(`${baseUrl}/api/agent/sessions/${encodeURIComponent(sessionId)}`, {
      headers: { Cookie: cookie }
    });
    assert.equal(loadRes.status, 200);
    const loadData = await loadRes.json();
    assert.equal(loadData.success, true);
    assert.equal(loadData.session.id, sessionId);
    assert.equal(loadData.session.title, 'What is consciousness in Vedanta?');
    assert.equal(loadData.session.messages.length, 5);
    assert.equal(loadData.session.messages[0].text, 'Namaste 🙏 Kiran');
    assert.equal(loadData.session.messages[1].role, 'user');
    assert.equal(loadData.session.messages[4].role, 'bot');
  } finally {
    server.close();
  }
});
