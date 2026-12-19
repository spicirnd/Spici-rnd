const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const http = require('node:http');
const spiciAgent = require('../src/agent/spiciAgent');
const voiceRouter = require('../src/routes/voice');

function startApp(router, mountPath = '/') {
  const app = express();
  app.use(express.json());
  app.use(mountPath, router);
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('1. /api/voice/chat strips <think>/<thought>/<reasoning> blocks, thought parts, and ignores reasoning_content', async () => {
  const origFetch = global.fetch;
  const origBaseUrl = process.env.FREELLMAPI_BASE_URL;
  process.env.FREELLMAPI_BASE_URL = 'http://mock-freellm.local/v1';

  const { server, url } = await startApp(voiceRouter, '/api/voice');
  try {
    // Case A: <think> block + reasoning_content field
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{
          message: {
            reasoning_content: "Here's a thinking process: 1. Analyze User Input...",
            content: '<think>Internal chain of thought</think>Namaste! Meditation calms the nervous system.'
          }
        }]
      })
    });

    const resA = await origFetch(`${url}/api/voice/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'What is meditation?', language: 'en-IN' })
    });
    const dataA = await resA.json();
    assert.equal(resA.status, 200);
    assert.equal(dataA.reply, 'Namaste! Meditation calms the nervous system.');

    // Case B: Array content parts with part.thought === true
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{
          message: {
            content: [
              { thought: true, text: "Here's a thinking process: 1. Analyze User Input..." },
              { type: 'thinking', text: 'More internal reasoning...' },
              { type: 'text', text: 'Deep breathing reduces stress.' }
            ]
          }
        }]
      })
    });

    const resB = await origFetch(`${url}/api/voice/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'How does breathing help?', language: 'en-IN', history: [{ role: 'user', content: 'hi' }] })
    });
    const dataB = await resB.json();
    assert.equal(resB.status, 200);
    assert.equal(dataB.reply, 'Deep breathing reduces stress.');
  } finally {
    global.fetch = origFetch;
    if (origBaseUrl === undefined) delete process.env.FREELLMAPI_BASE_URL;
    else process.env.FREELLMAPI_BASE_URL = origBaseUrl;
    await new Promise((r) => server.close(r));
  }
});

test('2. spiciAgent.extractMessageText filters out part.thought === true and thinking/reasoning blocks', () => {
  const fromParts = spiciAgent.extractMessageText([
    { thought: true, text: "Here's a thinking process: 1. Analyze User Input..." },
    { type: 'thinking', text: 'Hidden step' },
    { type: 'reasoning', text: 'Hidden step 2' },
    { type: 'text', text: 'The final spoken answer.' }
  ]);
  assert.equal(fromParts, 'The final spoken answer.');

  const fromTags = spiciAgent.extractMessageText('<think>secret</think>Hello<thought>more secret</thought> world!');
  assert.equal(fromTags, 'Hello world!');
});

test('3. spiciAgent.createStreamThoughtFilter skips <think>/<thought> chunks across chunk boundaries while preserving spaces', () => {
  const filter = spiciAgent.createStreamThoughtFilter();
  const chunks = [
    '<thi',
    'nk>1. Analyze User Input\n2. Plan</thi',
    'nk>Hello',
    ' world',
    ' <thought>secret</thought>',
    '!'
  ];
  let streamed = '';
  for (const c of chunks) {
    streamed += filter.push(c);
  }
  streamed += filter.flush();
  assert.equal(streamed, 'Hello world !');
});

test('4. spiciAgent.invokeOpenAICompatFallback strips <think> blocks and ignores reasoning_content', async () => {
  const origFetch = global.fetch;
  const origGroq = process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY = 'test-groq-key';

  try {
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{
          message: {
            reasoning: 'Internal reasoning field',
            reasoning_content: 'Internal reasoning_content field',
            content: '<think>Step 1: analyze</think>Prana means vital life force.'
          }
        }]
      })
    });

    const out = await spiciAgent.invokeOpenAICompatFallback({
      queryText: 'What is Prana?',
      maxTokens: 200
    });
    assert.equal(out.text, 'Prana means vital life force.');
  } finally {
    global.fetch = origFetch;
    if (origGroq === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = origGroq;
  }
});

test('5. spiciAgent.runSpiciAgent in voiceMode sets thinkingBudget: 128 and filters Gemini thought parts', async () => {
  const origFetch = global.fetch;
  const origGemini = process.env.GEMINI_API_KEY;
  const origGroq = process.env.GROQ_API_KEY;
  const origFree = process.env.FREELLMAPI_BASE_URL;
  process.env.GEMINI_API_KEY = 'test-gemini-key';
  delete process.env.GROQ_API_KEY;
  delete process.env.FREELLMAPI_BASE_URL;

  const capturedBodies = [];
  try {
    global.fetch = async (url, opts) => {
      if (String(url).includes('generativelanguage.googleapis.com')) {
        const body = JSON.parse(opts.body);
        capturedBodies.push(body);
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [{
              content: {
                parts: [
                  { thought: true, text: "Here's a thinking process: 1. Analyze User Input..." },
                  { text: 'Consciousness is awareness itself.' }
                ]
              }
            }]
          })
        };
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    const result = await spiciAgent.runSpiciAgent({
      user: null,
      message: 'What is consciousness?',
      modelMode: 'pro',
      voiceMode: true,
      tempMode: true
    });

    assert.equal(result.reply.includes("Here's a thinking process"), false);
    assert.equal(result.reply.includes('Consciousness is awareness itself.'), true);
    assert.ok(capturedBodies.length >= 1);
    assert.deepEqual(capturedBodies[0].generationConfig.thinkingConfig, { thinkingBudget: 128 });
  } finally {
    global.fetch = origFetch;
    if (origGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = origGemini;
    if (origGroq !== undefined) process.env.GROQ_API_KEY = origGroq;
    if (origFree !== undefined) process.env.FREELLMAPI_BASE_URL = origFree;
  }
});

test('6. Voice fast-path bypasses heavy graph nodes, detects Tenglish/Hinglish code-switching, and applies Podcast/Friend persona', async () => {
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

  assert.equal(spiciAgent.detectSpokenStyle('Om chanting valla brain lo stress taggutunda?'), 'tenglish');
  assert.equal(spiciAgent.detectSpokenStyle('Meditation se kya hota hai yaar?'), 'hinglish');
  assert.equal(spiciAgent.detectSpokenStyle('ధ్యానం వల్ల మనసు ప్రశాంతంగా ఉంటుందా?'), 'te-IN');

  const llmCalls = [];
  let externalCalls = 0;
  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('mock-freellm.local/v1/chat/completions')) {
      const body = JSON.parse(opts.body);
      llmCalls.push(body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          model: 'mock-voice-fast',
          choices: [{ message: { content: 'Avunu, Om chanting valla vagus nerve calm avutundi, so stress naturally taggutundi! Try chesi choodu, ela anipinchindo cheppu?' } }]
        })
      };
    }
    externalCalls += 1;
    return { ok: true, status: 200, json: async () => ({ results: [] }), text: async () => '' };
  };

  try {
    const res = await spiciAgent.runSpiciAgent({
      message: 'Om chanting valla brain lo stress taggutunda?',
      voiceMode: true,
      tempMode: true
    });

    assert.equal(externalCalls, 0, 'Voice fast-path must skip OpenAlex/Wikipedia fetches on default turns');
    assert.deepEqual(res.steps.map((s) => s.node), ['personal_synthesizer'], 'Voice fast-path must route directly to personal_synthesizer');
    assert.equal(llmCalls.length, 1);
    const sysPrompt = llmCalls[0].messages[0].content;
    assert.ok(sysPrompt.includes('CODE-SWITCHING RULE (Tenglish)'));
    assert.ok(sysPrompt.includes('PODCAST / FRIEND PERSONA'));
    assert.ok(res.reply.includes('vagus nerve calm avutundi'));
  } finally {
    global.fetch = origFetch;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('7. createVoiceClauseSplitter splits natural EN/TE/HI clauses cleanly while holding & stripping tags/links', () => {
  const { createVoiceClauseSplitter } = require('../src/agent/spiciOutputGuard');
  const clauses = [];
  const splitter = createVoiceClauseSplitter((c) => clauses.push(c));

  const tokens = [
    '[[EVIDENCE:SUPP',
    'ORTED]]\nOm chanting slows ',
    'your breathing down. ',
    'ధ్యానం మనసును ప్రశాంతపరుస్తుంది। ',
    'मन भी शांत ',
    'होता है [source](https://example.org/study), ',
    'and stress drops naturally! ',
    '[[FOLLOWUPS: More? | Why?]]'
  ];
  for (const tok of tokens) splitter.push(tok);
  splitter.flush();

  assert.equal(clauses.length >= 3, true);
  assert.equal(clauses.some((c) => /\[\[|https?:\/\/|\[source\]/.test(c)), false);
  assert.ok(clauses[0].includes('Om chanting slows your breathing down.'));
  assert.ok(clauses.some((c) => c.includes('ధ్యానం మనసును ప్రశాంతపరుస్తుంది।')));
});

test('8. inspectAndSanitizeSpiciOutput in voiceMode strips all headings, tags, markdown, and inline citations cleanly', () => {
  const { inspectAndSanitizeSpiciOutput } = require('../src/agent/spiciOutputGuard');
  const messy = [
    '[[EVIDENCE:PARTIAL]]',
    'Slow breathing calms the nervous system.',
    '',
    '**Ancient Insight**',
    'Yoga Sutras describe *pranayama* [source](https://example.org/ys).',
    '',
    '**Modern Science**',
    '- Studies show lower cortisol https://pubmed.ncbi.nlm.nih.gov/123.',
    '',
    '**Historical & Archaeological Evidence**',
    'Early manuscripts confirm practice.',
    '',
    '**Critical Validation**',
    'Evidence is promising.',
    '',
    '**Key Breakdown**',
    'Exhale slowly.',
    '',
    '**References**',
    '- https://example.org/ref',
    '[[FOLLOWUPS: Try 4-7-8? | Read study?]]'
  ].join('\n');

  const out = inspectAndSanitizeSpiciOutput(messy, { isVoice: true });
  assert.equal(
    /\[\[\s*EVIDENCE|\[\[\s*FOLLOWUPS|Ancient Insight|Modern Science|Historical & Archaeological Evidence|Critical Validation|Key Breakdown|References|https?:\/\/|\*|#|\[source\]/i.test(out.text),
    false
  );
  assert.ok(out.text.includes('Slow breathing calms the nervous system.'));
});

test('9. /api/voice/chat?stream=1 emits clause SSE events live before done', async () => {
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

  const { server, url } = await startApp(voiceRouter, '/api/voice');
  try {
    const ssePayloads = [
      'data: {"model":"mock-fast","choices":[{"delta":{"content":"Deep breathing slows your heart rate. "}}]}\n\n',
      'data: {"model":"mock-fast","choices":[{"delta":{"content":"Wanna try a quick 30-second round?"}}]}\n\n',
      'data: [DONE]\n\n'
    ];
    global.fetch = async (targetUrl) => {
      if (String(targetUrl).includes('mock-freellm.local/v1/chat/completions')) {
        let idx = 0;
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'text/event-stream' }),
          body: {
            getReader() {
              return {
                async read() {
                  if (idx >= ssePayloads.length) return { done: true, value: undefined };
                  return { done: false, value: new TextEncoder().encode(ssePayloads[idx++]) };
                }
              };
            }
          }
        };
      }
      throw new Error(`Unexpected fetch: ${targetUrl}`);
    };

    const resp = await origFetch(`${url}/api/voice/chat?stream=1`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({ message: 'Does deep breathing help stress?', language: 'en-IN' })
    });
    const rawSse = await resp.text();
    assert.equal(resp.status, 200);
    assert.ok(rawSse.includes('event: clause'));
    assert.ok(rawSse.includes('Deep breathing slows your heart rate.'));
    assert.ok(rawSse.includes('event: done'));
  } finally {
    global.fetch = origFetch;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await new Promise((r) => server.close(r));
  }
});

test('10. createVoiceClauseSplitter does not split on commas or 2-3 word fragments', () => {
  const { createVoiceClauseSplitter } = require('../src/agent/spiciOutputGuard');
  const emitted = [];
  const splitter = createVoiceClauseSplitter((c) => emitted.push(c));
  splitter.push('First, breathe in, ');
  assert.equal(emitted.length, 0);
  splitter.push('slowly. ');
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0], 'First, breathe in, slowly.');
  splitter.push('Okay. ');
  assert.equal(emitted.length, 1);
  splitter.push('Now hold for four seconds.');
  splitter.flush();
  assert.equal(emitted.length, 2);
  assert.equal(emitted[1], 'Okay. Now hold for four seconds.');
});

test('11. isFollowUpTurn strips repeated greetings/reset openers and preserves multi-turn voice history', async () => {
  const { inspectAndSanitizeSpiciOutput } = require('../src/agent/spiciOutputGuard');
  const cleanedEn = inspectAndSanitizeSpiciOutput('Namaste 🙏 How can I help you? Step 2 is holding your breath for 4 seconds.', {
    isVoice: true,
    isFollowUpTurn: true
  });
  assert.equal(cleanedEn.text, 'Step 2 is holding your breath for 4 seconds.');

  const cleanedTe = inspectAndSanitizeSpiciOutput('నమస్తే! మీకు ఏదైనా సహాయపడగలను? స్టెప్ 2 లో నెమ్మదిగా శ్వాస వదలండి.', {
    isVoice: true,
    isFollowUpTurn: true
  });
  assert.equal(cleanedTe.text, 'స్టెప్ 2 లో నెమ్మదిగా శ్వాస వదలండి.');

  const spiciAgent = require('../src/agent/spiciAgent');
  const origFetch = global.fetch;
  const prevEnv = {
    FREELLMAPI_BASE_URL: process.env.FREELLMAPI_BASE_URL,
    FREELLMAPI_API_KEY: process.env.FREELLMAPI_API_KEY,
    FREELLMAPI_VOICE_MODEL: process.env.FREELLMAPI_VOICE_MODEL,
    GEMINI_API_KEYS: process.env.GEMINI_API_KEYS,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY
  };
  let capturedBody = null;
  try {
    process.env.FREELLMAPI_BASE_URL = 'https://mock-freellm.local/v1';
    process.env.FREELLMAPI_API_KEY = 'mock-key';
    process.env.FREELLMAPI_VOICE_MODEL = 'mock-fast';
    delete process.env.GEMINI_API_KEYS;
    delete process.env.GEMINI_API_KEY;

    global.fetch = async (url, init) => {
      if (String(url).includes('mock-freellm.local/v1/chat/completions')) {
        capturedBody = JSON.parse(init.body);
        return new Response(JSON.stringify({
          model: 'mock-fast',
          choices: [{ message: { content: 'Namaste 🙏 Step 2 is exhaling slowly for 6 seconds.' } }]
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    const longHistory = [];
    for (let i = 1; i <= 7; i++) {
      longHistory.push({ role: 'user', text: `Turn ${i} user question` });
      longHistory.push({ role: 'bot', text: `Turn ${i} assistant reply` });
    }

    const res = await spiciAgent.runSpiciAgent({
      user: null,
      sessionId: 'vs-test-1',
      message: 'Next step?',
      history: longHistory,
      voiceMode: true,
      tempMode: true
    });

    assert.ok(capturedBody);
    const sysMsg = capturedBody.messages.find((m) => m.role === 'system')?.content || '';
    assert.ok(sysMsg.includes('FOLLOW-UP CONTINUITY'));
    assert.ok(capturedBody.messages.length >= 14);
    assert.equal(res.reply, 'Step 2 is exhaling slowly for 6 seconds.');
  } finally {
    global.fetch = origFetch;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
