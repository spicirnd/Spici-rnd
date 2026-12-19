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
