import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePhrase, matchCommand, loadLearned, saveLearned, clearLearned, LEARNED_KEY
} from '../../public/fly-high-island/commands.mjs';

function memoryStorage() {
  const data = new Map();
  return {
    getItem: k => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: k => data.delete(k)
  };
}

test('matches natural Telugu, Hindi and English commands including polite suffixes', () => {
  for (const phrase of ['ఓపెన్ వాట్సాప్', 'వాట్సాప్ ఓపెన్ చేయ్', 'వాట్సాప్ తెరువు!', 'open whatsapp please', 'व्हाट्सएप खोलो', 'hey fly high whatsapp open చెయ్']) {
    assert.equal(matchCommand(phrase).id, 'whatsapp', phrase);
  }
  assert.equal(matchCommand('ఆపు').id, 'stop');
  assert.equal(matchCommand('డ్రైవ్ మోడ్').id, 'drive');
  assert.equal(matchCommand('గైడ్ మోడ్').id, 'guide');
  assert.equal(matchCommand('డార్క్ మోడ్').id, 'theme');
  assert.equal(matchCommand('ఓపెన్ యూట్యూబ్').id, 'youtube');
  assert.equal(matchCommand('కిందకి స్క్రోల్').id, 'scrollDown');
  assert.equal(matchCommand('scroll up').id, 'scrollUp');
  assert.equal(matchCommand('కొత్త చాట్').id, 'newChat');
  assert.equal(matchCommand('unknown custom phrase').id, 'unknown');
  assert.equal(normalizePhrase('  Hey Fly High,  ఓపెన్   వాట్సాప్!  '), 'ఓపెన్ వాట్సాప్');
});

test('local opt-in command learning validates allowlist, expires, and clears cleanly', () => {
  const storage = memoryStorage();
  const now = 1_000_000;
  saveLearned(storage, {
    'నా చాట్ ఓపెన్': 'whatsapp',
    'evil command': 'javascript:alert(1)'
  }, now);
  const loaded = loadLearned(storage, now + 1000);
  assert.deepEqual(loaded, { 'నా చాట్ ఓపెన్': 'whatsapp' });
  assert.equal(matchCommand('నా చాట్ ఓపెన్', loaded).id, 'whatsapp');
  assert.equal(matchCommand('నా చాట్ ఓపెన్', loaded).source, 'learned');
  assert.deepEqual(loadLearned(storage, now + 31 * 24 * 60 * 60 * 1000), {});
  assert.equal(storage.getItem(LEARNED_KEY), null);
  saveLearned(storage, { 'wa': 'whatsapp' }, now);
  clearLearned(storage);
  assert.deepEqual(loadLearned(storage, now), {});
});

test('local matcher meets sub-1ms latency target', () => {
  const timings = [];
  for (let i = 0; i < 5000; i++) {
    const start = performance.now();
    matchCommand(i % 2 ? 'వాట్సాప్ ఓపెన్ చేయ్' : 'open youtube');
    timings.push(performance.now() - start);
  }
  const p95 = timings.sort((a, b) => a - b)[Math.floor(timings.length * 0.95)];
  assert.ok(p95 < 1, `p95 too slow: ${p95}`);
});

test('local bridge client validates token and allowlist without touching network', async () => {
  const { validBridgeToken, sendBridgeAction } = await import('../../public/fly-high-island/bridge.mjs');
  const goodToken = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
  assert.equal(validBridgeToken(goodToken), true);
  assert.equal(validBridgeToken('short'), false);
  assert.equal(validBridgeToken('zzz-not-hex-' + '0'.repeat(24)), false);
  await assert.rejects(() => sendBridgeAction('bad', 'ping'));
  await assert.rejects(() => sendBridgeAction(goodToken, 'shell'));
  await assert.rejects(() => sendBridgeAction(goodToken, 'open_app', { app: 'cmd' }));
  let seen;
  const out = await sendBridgeAction(goodToken, 'open_app', { app: 'whatsapp' }, {
    fetchImpl: async (url, init) => {
      seen = { url, init };
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
  });
  assert.deepEqual(out, { ok: true });
  assert.equal(seen.url, 'http://127.0.0.1:47831/v1/action');
  assert.equal(seen.init.headers.Authorization, `Bearer ${goodToken}`);
});
