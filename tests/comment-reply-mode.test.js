const test = require('node:test');
const assert = require('node:assert/strict');
const spiciAgent = require('../src/agent/spiciAgent');

test('1. Banter classifier accurately separates banter from factual/claim-check @spici comments', () => {
  assert.equal(spiciAgent.isCasualBanterComment('haha nice one 😂'), true);
  assert.equal(spiciAgent.isCasualBanterComment('yo good bot'), true);
  assert.equal(spiciAgent.isCasualBanterComment('hello!'), true);
  assert.equal(spiciAgent.isCasualBanterComment('lol bruh'), true);

  assert.equal(spiciAgent.isCasualBanterComment('confirmed?'), false);
  assert.equal(spiciAgent.isCasualBanterComment('is this true?'), false);
  assert.equal(spiciAgent.isCasualBanterComment('does pranayama lower cortisol?'), false);
  assert.equal(spiciAgent.isCasualBanterComment('compare Upanishads and neuroscience'), false);
  assert.equal(spiciAgent.isCasualBanterComment(''), false);
});

test('2. Gemini comment_reply thinkingConfig & token ceilings match model capabilities', () => {
  const lite = spiciAgent.getCommentReplyGeminiConfig('gemini-3.5-flash-lite', { isBanter: false });
  assert.deepEqual(lite, {
    temperature: 0.3,
    maxOutputTokens: 256,
    thinkingConfig: { thinkingLevel: 'minimal' }
  });
  assert.equal('thinkingBudget' in lite.thinkingConfig, false);
  assert.equal('frequencyPenalty' in lite, false);
  assert.equal('presencePenalty' in lite, false);

  const flash36 = spiciAgent.getCommentReplyGeminiConfig('gemini-3.6-flash', { isBanter: true });
  assert.deepEqual(flash36, {
    temperature: 0.6,
    maxOutputTokens: 256,
    thinkingConfig: { thinkingLevel: 'minimal' }
  });

  const flash38 = spiciAgent.getCommentReplyGeminiConfig('gemini-3.8-flash', { isBanter: false });
  assert.deepEqual(flash38, {
    temperature: 0.3,
    maxOutputTokens: 512,
    thinkingConfig: { thinkingLevel: 'low' }
  });
});

test('3. @spici factual/claim-check runs full 4-node pipeline and outputs Grok-style plain text with max_tokens: 160', async () => {
  const origFetch = global.fetch;
  const prevEnv = {
    FREELLMAPI_BASE_URL: process.env.FREELLMAPI_BASE_URL,
    FREELLMAPI_API_KEY: process.env.FREELLMAPI_API_KEY,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY
  };

  process.env.FREELLMAPI_BASE_URL = 'http://mock-freellm.local/v1';
  process.env.FREELLMAPI_API_KEY = 'mock-key';
  delete process.env.GROQ_API_KEY;
  delete process.env.GEMINI_API_KEY;

  const llmCalls = [];
  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('mock-freellm.local/v1/chat/completions')) {
      const body = JSON.parse(opts.body);
      llmCalls.push(body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          model: 'mock-grok-comment',
          choices: [{
            message: {
              content: 'Sure! Yes, slow nasal exhales activate the vagus nerve and lower stress within minutes. A 2023 Stanford trial (Balban et al., n=108) found cyclic sighing beat mindfulness meditation for daily mood. Ancient Yoga Sutras framed this same breath-mind link as pranayama, though clinical mechanisms remain physiological.'
            }
          }]
        })
      };
    }
    return { ok: true, status: 200, json: async () => ({ results: [] }), text: async () => '<feed></feed>' };
  };

  try {
    const res = await spiciAgent.runSpiciAgent({
      message: 'Analyze the post above and answer this comment: confirmed?',
      commentText: 'confirmed?',
      mode: 'comment_reply',
      tempMode: true,
      postContext: {
        text: 'Slow nasal exhales calm the nervous system, matching Yoga Sutras pranayama.',
        category: 'Science'
      }
    });

    assert.equal(llmCalls.length, 1);
    assert.equal(llmCalls[0].max_tokens, 160);
    assert.equal(llmCalls[0].temperature, 0.3);

    const nodesRun = res.steps.map((s) => s.node);
    assert.deepEqual(nodesRun, ['ancient_research', 'science_research', 'evidence_validator', 'personal_synthesizer']);

    // Filler stripped, plain text only, no ## References appended
    assert.equal(res.reply.startsWith('Sure!'), false);
    assert.equal(res.reply.startsWith('Yes, slow nasal exhales'), true);
    assert.equal(/##\s*References/i.test(res.reply), false);
    assert.equal(/\*\*/.test(res.reply), false);
  } finally {
    global.fetch = origFetch;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('4. @spici banter bypasses Nodes 1-3 via conditional entry edge and uses temperature 0.6', async () => {
  const origFetch = global.fetch;
  const prevEnv = {
    FREELLMAPI_BASE_URL: process.env.FREELLMAPI_BASE_URL,
    FREELLMAPI_API_KEY: process.env.FREELLMAPI_API_KEY,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY
  };

  process.env.FREELLMAPI_BASE_URL = 'http://mock-freellm.local/v1';
  process.env.FREELLMAPI_API_KEY = 'mock-key';
  delete process.env.GROQ_API_KEY;
  delete process.env.GEMINI_API_KEY;

  const llmCalls = [];
  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('mock-freellm.local/v1/chat/completions')) {
      const body = JSON.parse(opts.body);
      llmCalls.push(body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          model: 'mock-banter',
          choices: [{ message: { content: 'Running on pure chai and silicon today, glad it landed! ☕' } }]
        })
      };
    }
    throw new Error(`Unexpected external fetch during banter bypass: ${u}`);
  };

  try {
    const reply = await spiciAgent.runQuickSpiciMention({
      text: '@spici haha nice one 😂',
      category: 'Spirituality'
    });

    assert.equal(llmCalls.length, 1);
    assert.equal(llmCalls[0].max_tokens, 160);
    assert.equal(llmCalls[0].temperature, 0.6);
    assert.equal(reply, 'Running on pure chai and silicon today, glad it landed! ☕');
  } finally {
    global.fetch = origFetch;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('5. Main chat (full_agent) preserves 4-node pipeline, max_tokens: 2500, and 4-section Dual-Analysis format', async () => {
  const origFetch = global.fetch;
  const prevEnv = {
    FREELLMAPI_BASE_URL: process.env.FREELLMAPI_BASE_URL,
    FREELLMAPI_API_KEY: process.env.FREELLMAPI_API_KEY,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY
  };

  process.env.FREELLMAPI_BASE_URL = 'http://mock-freellm.local/v1';
  process.env.FREELLMAPI_API_KEY = 'mock-key';
  delete process.env.GROQ_API_KEY;
  delete process.env.GEMINI_API_KEY;

  const llmCalls = [];
  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('mock-freellm.local/v1/chat/completions')) {
      const body = JSON.parse(opts.body);
      llmCalls.push(body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          model: 'mock-full-agent',
          choices: [{
            message: {
              content: 'Direct Answer\nMeditation calms stress networks.\n\n## Ancient Insight\nYoga Sutras 1.2.\n\n## Modern Science\nPeer-reviewed fMRI trials.\n\n## Critical Validation\nAncient philosophy does not prove fMRI models.\n\n## References\n- https://example.org/paper'
            }
          }]
        })
      };
    }
    return { ok: true, status: 200, json: async () => ({ results: [] }), text: async () => '<feed></feed>' };
  };

  try {
    const res = await spiciAgent.runSpiciAgent({
      message: 'Compare Yoga Sutras and neuroscience on meditation',
      mode: 'full_agent',
      tempMode: true
    });

    assert.equal(llmCalls.length, 1);
    assert.equal(llmCalls[0].max_tokens, 2500);
    assert.equal(llmCalls[0].temperature, 0.3);

    const nodesRun = res.steps.map((s) => s.node);
    assert.deepEqual(nodesRun, ['ancient_research', 'science_research', 'evidence_validator', 'personal_synthesizer']);
    assert.ok(res.reply.includes('## Ancient Insight'));
    assert.ok(res.reply.includes('## Modern Science'));
    assert.ok(res.reply.includes('## Critical Validation'));
    assert.ok(res.reply.includes('## References'));
  } finally {
    global.fetch = origFetch;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('6. Multi-provider fallback in comment_reply mode passes Gemini thinkingConfig and Groq max_tokens: 160', async () => {
  const origFetch = global.fetch;
  const prevEnv = {
    FREELLMAPI_BASE_URL: process.env.FREELLMAPI_BASE_URL,
    FREELLMAPI_API_KEY: process.env.FREELLMAPI_API_KEY,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY
  };

  delete process.env.FREELLMAPI_BASE_URL;
  delete process.env.FREELLMAPI_API_KEY;
  process.env.GEMINI_API_KEY = 'mock-gemini-key';
  process.env.GROQ_API_KEY = 'mock-groq-key';

  const geminiPayloads = [];
  const groqPayloads = [];
  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('generativelanguage.googleapis.com')) {
      geminiPayloads.push({ url: u, body: JSON.parse(opts.body) });
      // Simulate Gemini returning 429 so it falls through to Groq
      return { ok: false, status: 429, text: async () => 'quota exceeded' };
    }
    if (u.includes('api.groq.com')) {
      groqPayloads.push(JSON.parse(opts.body));
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ message: { content: 'Yes. Rigveda Rta describes cosmic order, while physics models conservation laws.' } }]
        })
      };
    }
    return { ok: true, status: 200, json: async () => ({ results: [] }), text: async () => '<feed></feed>' };
  };

  try {
    const res = await spiciAgent.runSpiciAgent({
      message: 'Does Rigveda Rta match physics conservation laws?',
      commentText: 'Does Rigveda Rta match physics conservation laws?',
      mode: 'comment_reply',
      tempMode: true
    });

    assert.ok(geminiPayloads.length >= 1);
    const firstGem = geminiPayloads[0].body.generationConfig;
    assert.equal(firstGem.maxOutputTokens, 256);
    assert.deepEqual(firstGem.thinkingConfig, { thinkingLevel: 'minimal' });
    assert.equal('thinkingBudget' in firstGem.thinkingConfig, false);

    assert.equal(groqPayloads.length, 1);
    assert.equal(groqPayloads[0].max_tokens, 160);
    assert.equal(groqPayloads[0].temperature, 0.3);
    assert.equal(res.reply.startsWith('Yes. Rigveda Rta'), true);
  } finally {
    global.fetch = origFetch;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('7. Intent-Aware Adaptive 4-mode routing & silent typo normalization', () => {
  const intentRouter = require('../src/agent/intentRouter');
  const { classifySpiciStage1Route } = require('../src/agent/spiciOutputGuard');

  assert.equal(intentRouter.classifyAdaptiveMode('Hi!'), 'CASUAL');
  assert.equal(intentRouter.classifyAdaptiveMode('Namaste'), 'CASUAL');
  assert.equal(intentRouter.classifyAdaptiveMode('Compare Patanjali yoga and neuroscience on meditation'), 'SPICI_CORE');
  assert.equal(intentRouter.classifyAdaptiveMode('how is first born lord rama or jesus'), 'HISTORICAL');
  assert.equal(intentRouter.classifyAdaptiveMode('Explain async await in JavaScript'), 'GENERAL');

  assert.equal(classifySpiciStage1Route('how is first born lord rama or jesus'), 'dual_analysis');
  assert.equal(classifySpiciStage1Route('Namaste 🙏'), 'casual_fast');
});

test('8. Output guard strips accidental Direct Answer headings and strips inline [source] citations in voice mode', () => {
  const { inspectAndSanitizeSpiciOutput } = require('../src/agent/spiciOutputGuard');
  const sample = [
    '**Direct Answer**',
    'Lord Rama belongs to an earlier textual tradition than Jesus of Nazareth.',
    '',
    '**Ancient & Textual Insight**',
    'Valmiki Ramayana places Rama in Treta Yuga [source](https://en.wikipedia.org/wiki/Rama).',
    '',
    '**Historical & Archaeological Evidence**',
    'Historians date Jesus to c. 4 BCE – 30 CE [source](https://en.wikipedia.org/wiki/Jesus).'
  ].join('\n');

  const chatOut = inspectAndSanitizeSpiciOutput(sample, { isVoice: false });
  assert.equal(/\*\*Direct Answer\*\*/i.test(chatOut.text), false);
  assert.ok(chatOut.text.includes('Lord Rama belongs to an earlier textual tradition'));
  assert.ok(chatOut.text.includes('**Ancient & Textual Insight**'));
  assert.ok(chatOut.text.includes('[source](https://en.wikipedia.org/wiki/Rama)'));
  assert.ok(chatOut.text.includes('**Historical & Archaeological Evidence**'));

  const voiceOut = inspectAndSanitizeSpiciOutput(sample, { isVoice: true });
  assert.equal(/Direct Answer|Ancient & Textual Insight|Historical & Archaeological Evidence|https?:\/\/|\bsource\b/i.test(voiceOut.text), false);
  assert.ok(voiceOut.text.includes('Lord Rama belongs to an earlier textual tradition'));
});

test('9. runSpiciAgent uses HISTORICAL adaptive headings without Direct Answer / Unified Spici Answer / forced tech disclaimers', async () => {
  const origFetch = global.fetch;
  const prevEnv = {
    FREELLMAPI_BASE_URL: process.env.FREELLMAPI_BASE_URL,
    FREELLMAPI_API_KEY: process.env.FREELLMAPI_API_KEY,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY
  };

  process.env.FREELLMAPI_BASE_URL = 'http://mock-freellm.local/v1';
  process.env.FREELLMAPI_API_KEY = 'mock-key';
  delete process.env.GROQ_API_KEY;
  delete process.env.GEMINI_API_KEY;

  const llmCalls = [];
  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('mock-freellm.local/v1/chat/completions')) {
      const body = JSON.parse(opts.body);
      llmCalls.push(body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          model: 'mock-historical',
          choices: [{
            message: {
              content: 'Namaste 🙏\n\nIn both textual tradition and historical chronology, Rama precedes Jesus.\n\n**Ancient & Textual Insight**\nThe Valmiki Ramayana is an ancient Sanskrit epic.\n\n**Historical & Archaeological Evidence**\nJesus of Nazareth lived in 1st-century Judea [source](https://en.wikipedia.org/wiki/Jesus).\n\n**Critical Validation**\nScriptural chronology and modern historiography use different dating methods.'
            }
          }]
        })
      };
    }
    return { ok: true, status: 200, json: async () => ({ results: [] }), text: async () => '<feed></feed>' };
  };

  try {
    const res = await spiciAgent.runSpiciAgent({
      message: 'how is first born lord rama or jesus',
      mode: 'full_agent',
      tempMode: true
    });

    assert.equal(llmCalls.length, 1);
    const sysPrompt = llmCalls[0].messages[0].content;
    assert.ok(sysPrompt.includes('INTENT MODE — HISTORICAL'));
    assert.ok(sysPrompt.includes('**Ancient & Textual Insight**'));
    assert.ok(sysPrompt.includes('[source](https://...)'));
    assert.equal(sysPrompt.includes('Unified Spici Answer'), false);
    assert.equal(sysPrompt.includes('No — ancient texts do not scientifically prove modern technology'), false);

    assert.equal(/\*\*Direct Answer\*\*/i.test(res.reply), false);
    assert.ok(res.reply.includes('Namaste 🙏'));
    assert.ok(res.reply.includes('**Ancient & Textual Insight**'));
    assert.ok(res.reply.includes('**Historical & Archaeological Evidence**'));
    assert.ok(res.reply.includes('**Critical Validation**'));
  } finally {
    global.fetch = origFetch;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('10. Direct Gemini SSE streaming emits tokens live without emitting Thinking/Connecting status text', async () => {
  const origFetch = global.fetch;
  const prevEnv = {
    FREELLMAPI_BASE_URL: process.env.FREELLMAPI_BASE_URL,
    FREELLMAPI_API_KEY: process.env.FREELLMAPI_API_KEY,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_API_KEYS: process.env.GEMINI_API_KEYS
  };

  delete process.env.FREELLMAPI_BASE_URL;
  delete process.env.FREELLMAPI_API_KEY;
  delete process.env.GROQ_API_KEY;
  delete process.env.GEMINI_API_KEYS;
  process.env.GEMINI_API_KEY = 'mock-gemini-sse-key';

  const streamedChunks = [];
  const progressEvents = [];
  const sseChunks = [
    'data: {"candidates":[{"content":{"parts":[{"text":"Namaste 🙏\\n\\nAsync/await simplifies promises."}]}}]}\n\n',
    'data: {"candidates":[{"content":{"parts":[{"text":"\\n\\n**Key Breakdown**\\n- Uses `async` functions."}]}}]}\n\n'
  ];

  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes('streamGenerateContent')) {
      let i = 0;
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'text/event-stream' }),
        body: {
          getReader() {
            return {
              async read() {
                if (i >= sseChunks.length) return { done: true, value: undefined };
                const val = new TextEncoder().encode(sseChunks[i++]);
                return { done: false, value: val };
              }
            };
          }
        }
      };
    }
    return { ok: true, status: 200, json: async () => ({ results: [] }), text: async () => '<feed></feed>' };
  };

  try {
    const res = await spiciAgent.runSpiciAgent({
      message: 'Explain async await in JavaScript',
      mode: 'full_agent',
      tempMode: true,
      onProgress: (ev) => progressEvents.push(ev),
      onToken: (delta) => streamedChunks.push(delta)
    });

    assert.equal(streamedChunks.length, 2);
    assert.equal(progressEvents.some((e) => /thinking|connecting/i.test(String(e?.label || ''))), false);
    assert.ok(res.reply.includes('**Key Breakdown**'));
  } finally {
    global.fetch = origFetch;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
