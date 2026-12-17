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
