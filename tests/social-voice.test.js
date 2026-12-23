const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const express = require('express');
const sharp = require('sharp');
const locales = require('../public/js/voice-locales');
const dmFiles = require('../src/routes/dmFiles');

test('voice screen keeps call controls without a globe or in-call selector', () => {
  const create = vm.runInNewContext(section('../public/js/spici-voice.js', 'function createUI()', 'function mountFabInChatForm') + '\ncreateUI', {
    document: { createElement: () => ({ setAttribute() {} }), body: { appendChild() {} } }
  });
  const { fab, modal } = create();
  assert.equal(fab.id, 'spici-voice-fab');
  for (const id of ['sv-orb-wrap', 'sv-mute-btn', 'sv-end-btn', 'sv-transcript-btn']) assert.ok(modal.innerHTML.includes(id));
  assert.doesNotMatch(modal.innerHTML, /🌐|sv-globe|sv-more-langs/);
});

test('memory search filters locally and signals an empty result', () => {
  const rows = ['Language Telugu', 'Focus science'].map(textContent => {
    const row = { textContent, classList: { toggle: (_, hidden) => { row.hidden = hidden; } } };
    return { parentElement: row };
  });
  const empty = {};
  const target = { matches: () => true, parentElement: { querySelectorAll: () => rows, querySelector: () => empty } };
  const filter = vm.runInNewContext('(e => {' + section('../public/spici.js',
    "if (e.target.matches('[data-memory-search]'))", 'if (!e.target) return;') + '})');
  target.value = 'telugu';
  filter({ target });
  assert.deepEqual(rows.map(x => x.parentElement.hidden), [false, true]);
  target.value = 'no match';
  filter({ target });
  assert.equal(empty.hidden, false);
});

test('voice turns follow language switches through the chat route without account tools', async () => {
  const file = '../src/routes/voice.js';
  let chat, requested;
  vm.runInNewContext(section(file, 'function detectLanguageCode', 'function buildVoiceSystemInstruction') +
    section(file, "router.post('/chat'", 'router.synthesizeGeminiGreetingWav'), {
    locales, console, router: { post: (_, fn) => { chat = fn; } },
    sanitizeSpiciOutput: text => text,
    spiciAgent: { runSpiciAgent: async opts => {
      assert.equal(opts.user, null);
      requested = opts.preferredLang;
      return { reply: opts.message };
    } }
  });
  for (const [message, language, expected] of [
    ['తెలుగులో చెప్పండి', 'auto', 'te-IN'], ['तुम्ही कसे आहात', 'auto', 'mr-IN'],
    ['আপুনি কেনে আছে', 'Assamese', 'as-IN'], ['आप कैसे हैं', 'auto', 'hi-IN'],
    ['Khublei', 'Khasi', 'kha-IN'], ['hello', 'English', 'en-IN'],
    ['సరే', 'English', 'te-IN'], ['Reply in French', 'en-US', 'fr-FR'],
    ['नमस्ते', 'Nepali', 'ne-IN'], ['Bonjour', 'fr-CA', 'fr-CA']
  ]) {
    const response = await chat({ body: { message, language, sessionId: 'test' }, query: {}, headers: {} }, { json: x => x });
    assert.equal(requested, expected);
    assert.equal(response.detectedLang, expected);
  }
  assert.equal(locales.resolveTurn('unknown', 'auto', 'te-IN'), 'auto');
  for (const code of locales.codes) assert.equal(locales.resolveTurn('sample', code), code);
});

test('failed speech selects existing TTS fallback or shows transcript', async () => {
  for (const ok of [true, false]) {
    let visible = false, played = false, finished = false;
    const audio = { play: async () => {
      if (!audio.src) throw Error('unsupported');
      played = true;
    } };
    const ctx = {
      activeFallbackTtsAudio: audio, clearSpeechFallback() {}, setTimeout() {}, AbortController,
      locales: { speakLocal: (_, lang, done, failed) => { assert.equal(lang, 'as-IN'); failed(); } },
      fetch: async (url, opts) => {
        assert.equal(url, '/api/ai/tts');
        assert.equal(JSON.parse(opts.body).language, 'as-IN');
        return { ok, headers: { get: () => 'audio/wav' }, blob: async () => ({}) };
      },
      URL: { createObjectURL: () => 'blob:synthetic' },
      transcriptBox: { classList: { add() { visible = true; } } }
    };
    const play = vm.runInNewContext(section('../public/js/spici-voice.js', 'let cancelLocal = null;', 'function stopSpeech()') + '\nplayWithFallback', ctx);
    play(audio, 'নমস্কাৰ', 'as-IN', () => { finished = true; });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(played, ok);
    assert.equal(visible, !ok);
    assert.equal(finished, !ok);
  }
});

test('memory removal retains saved entries on errors and accepts confirmed deletion', async () => {
  const state = { agentMemory: [{ id: 7 }] };
  const button = { dataset: { deleteMemory: '7' } };
  let fail = true;
  const remove = vm.runInNewContext('(async () => {' + section('../public/spici.js',
    "const delMemBtn = t.closest('[data-delete-memory]')", "\n  });") + '})', {
    state, t: { closest: () => button }, getCurrentUser: () => ({ id: 'fixture' }),
    spiciApi: async () => { if (fail) throw Error('offline'); return { memory: [] }; },
    saveState() {}, renderBotView() {}, showToast() {}, window: {}
  });
  await remove();
  assert.equal(state.agentMemory.length, 1);
  assert.equal(button.disabled, false);
  fail = false;
  await remove();
  assert.equal(state.agentMemory.length, 0);
});

test('recognition locale selection and unsupported input', () => {
  const ctx = {
    isOpen: true, voiceEngineMode: 'fallback', isMuted: false, isProcessing: false, isSpeaking: false,
    stopBargeInMonitor() {}, clearSilenceDebounce() {}, setOrbState() {},
    transcriptBox: { classList: { add() {} } }, appendTranscript() {},
    SpeechRecognition: class { start() {} }
  };
  const start = vm.runInNewContext(section('../public/js/spici-voice.js', 'function startListening()', 'function ensureSharedAudioCtx') + '\nstartListening', ctx);
  for (const code of locales.codes) {
    ctx.selectedLang = code;
    ctx.recognition = null;
    start();
    assert.equal(ctx.recognition.lang, code);
  }
  ctx.recognition.onerror({ error: 'language-not-supported' });
  assert.equal(ctx.recognition, null);
  ctx.voiceEngineMode = 'live';
  start();
  assert.equal(ctx.recognition, null);
  assert.equal(locales.detect('অসমীয়া', 'as-IN'), 'as-IN');
  assert.equal(locales.detect('नेपाली', 'ne-IN'), 'ne-IN');
  assert.equal(locales.detect('తెలుగు'), 'te-IN');
});

test('Khammam maps use supplied coordinates or an explicit search link', () => {
  const file = '../public/spici.js';
  const render = vm.runInNewContext(
    section(file, 'function extractSpiciBalancedTagBlocks', 'function extractSpiciFollowups') +
    section(file, 'function hasMapCoordinates', 'async function hydrateSpiciPlacePhotos') +
    section(file, 'function formatAgentReplyHTML', 'function getClientNetworkProfile') + '\nformatAgentReplyHTML',
    { esc: String, matchSpiciSectionHeading: () => null, renderSpiciBodyLinesHTML: () => '', renderSpiciMediaListHTML: () => '' }
  );
  const question = 'best places in Khammam';
  const reply = item => '[[MEDIA_LIST:' + JSON.stringify({ items: [item] }) + ']]';
  assert.match(render('Example', '', { question }), /best%20places%20in%20Khammam/);
  assert.match(render(reply({ title: 'Fixture', lat: 17, lng: 80 }), '', { question }), /data-spici-leaflet-map/);
  assert.doesNotMatch(render(reply({ title: 'Fixture', lat: null, lng: 80 }), '', { question }), /data-spici-leaflet-map/);
  assert.doesNotMatch(render('Example', '', { question: 'Explain gravity' }), /google.com/);
});

// Exercise the actual handlers without starting the application or opening user data.
function section(path, start, end) {
  const source = fs.readFileSync(require.resolve(path), 'utf8');
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from);
  return source.slice(from, to);
}

test('fixture DM uploads, participant downloads, validation and plain messages', async t => {
  const sql = new (require('better-sqlite3'))(':memory:');
  sql.exec('CREATE TABLE media_blobs(filename TEXT PRIMARY KEY, mime_type TEXT, data BLOB, size_bytes INTEGER, created_ts INTEGER); CREATE TABLE dms(dm_key TEXT, from_id TEXT, text TEXT, time_label TEXT, created_ts INTEGER)');
  const db = vm.runInNewContext('({' + section('../src/db/db.js', '  getDmFile(', '// Queries & Blogs') + '})', { db: sql });
  db.findByUuid = async id => id === 'bob' && { is_active: true };
  const router = express();
  router.use(express.json());
  vm.runInNewContext(section('../src/routes/api.js', "router.get('/dms/files", '// ── Queries'), {
    router, db, dmFiles, console, realtime: { broadcast() {} },
    requireAuth(req, res, next) {
      if (!req.headers.user) return res.sendStatus(401);
      req.currentUser = { uuid: req.headers.user };
      next();
    },
    rateLimitApi: () => (req, res, next) => next(),
    sendSnapshot: res => res.status(201).json({ success: true })
  });
  const server = router.listen(0, '127.0.0.1');
  t.after(() => { server.close(); sql.close(); });
  await new Promise(resolve => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port + '/dms';
  async function post(bytes, type, name, peer = 'bob') {
    const body = new FormData();
    body.append('peerId', peer);
    body.append('file', new Blob([bytes], { type }), name);
    return (await fetch(base, { method: 'POST', headers: { user: 'alice' }, body })).status;
  }
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'red' } }).png().toBuffer();
  for (const [bytes, type, name] of [[png, 'image/png', 'test.png'], [Buffer.from('fixture'), 'text/plain', 'test.txt'], [Buffer.from('%PDF-1.4\n%%EOF'), 'application/pdf', 'test.pdf']]) {
    assert.equal(await post(bytes, type, name), 201);
    const row = sql.prepare('SELECT text FROM dms ORDER BY rowid DESC LIMIT 1').get();
    const { id } = JSON.parse(row.text.slice(dmFiles.prefix.length));
    const get = (user, peer) => fetch(base + '/files/' + peer + '/' + id, { headers: { user } });
    assert.equal((await get('', 'bob')).status, 401);
    assert.equal((await get('eve', 'bob')).status, 404);
    for (const [user, peer] of [['alice', 'bob'], ['bob', 'alice']]) {
      const res = await get(user, peer);
      assert.equal(res.headers.get('cache-control'), 'private, no-store');
      assert.deepEqual(Buffer.from(await res.arrayBuffer()), bytes);
    }
  }
  assert.equal(await post('bad', 'image/png', 'bad.png'), 400);
  assert.equal(await post('bad', 'application/pdf', 'bad.pdf'), 400);
  assert.equal(await post(png, 'image/png', 'bad.exe'), 400);
  assert.equal(await post(Buffer.alloc(5242881), 'text/plain', 'big.txt'), 413);
  assert.equal(await post(png, 'image/png', 'test.png', 'unknown'), 404);
  const send = text => fetch(base, { method: 'POST', headers: { user: 'alice', 'content-type': 'application/json' }, body: JSON.stringify({ text, peerId: 'bob' }) });
  assert.equal((await send(dmFiles.prefix + '{}')).status, 400);
  assert.equal((await send('hello')).status, 201);
  assert.equal(sql.prepare('SELECT count(*) n FROM dms').get().n, 4);
});

test('logout suppresses duplicates, preserves state on failure, clears on success', async () => {
  const source = section('../public/spici.js', '  async function logoutCurrentUser()', '// ---------- GLOBAL CLICK');
  let calls = 0, clears = 0, notice;
  const state = { currentUserId: 'fixture' };
  const logout = vm.runInNewContext(source + '\nlogoutCurrentUser', {
    state, logoutPending: false, authGeneration: 0, loadDeviceAuth: () => ({ deviceToken: 'fixture' }),
    spiciApi: async (url, opts) => {
      assert.equal(opts.body.deviceToken, 'fixture');
      if (++calls === 1) throw Error('offline');
      return { success: calls === 3 };
    },
    clearDeviceAuth() { clears++; }, clearSpiciUserCache() {}, clearTodayFeedCache() {},
    saveState() {}, renderAll() {}, document: { getElementById() {} }, showToast(msg, level) { notice = level; }
  });
  await Promise.all([logout(), logout()]);
  assert.equal(calls, 1);
  assert.equal(notice, 'error');
  await logout();
  assert.equal(clears, 0);
  assert.equal(state.currentUserId, 'fixture');
  await logout();
  assert.equal(clears, 1);
  assert.equal(state.currentUserId, null);
  assert.equal(state.webPage, 'signin');
});

test('voice routing, script ambiguity, local fallback and long speech', () => {
  for (const code of locales.codes) assert.equal(locales.normalize(code.toLowerCase()), code);
  assert.equal(locales.normalize('invalid'), 'auto');
  assert.equal(locales.detect('తెలుగు'), 'te-IN');
  assert.equal(locales.detect('मराठी', 'mr'), 'mr-IN');
  assert.equal(locales.detect('عربي', 'ar'), 'ar-SA');
  assert.equal(locales.detect('こんにちは'), 'ja-JP');
  const text = 'తెలుగు🙂'.repeat(100);
  assert.equal(locales.chunks(text).join(''), text);
  for (const part of locales.chunks(text)) assert.ok(encodeURIComponent(part) && part.length <= 200);
  const voice = { localService: true, lang: 'te-IN' };
  const api = vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/voice-locales'), 'utf8') + '\nwindow.SpiciLocales', {
    window: { speechSynthesis: { getVoices: () => [voice] } }
  });
  assert.equal(api.localVoice('te-IN'), voice);
  assert.equal(api.localVoice('hi-IN'), undefined);
});
