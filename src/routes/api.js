const crypto = require('crypto');
const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const sharp = require('sharp');
const { z } = require('zod');
const db = require('../db/db');
const { buildVoiceGreeting, buildNoDoubleGreetingInstruction } = require('../utils/voiceGreeting');
const r2 = require('../r2');
const mailer = require('../services/mailer');

sharp.cache(false);
const uploadMem = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }
});
const realtime = require('../services/realtime');
const spiciBot = require('../agent/spiciBot');
const spiciAgent = require('../agent/spiciAgent');
const workspace = require('../agent/workspace');
const roster = require('../agent/roster');
const skillsMod = require('../agent/skills');
const connectors = require('../agent/connectors');
const approvals = require('../agent/approvals');
const routines = require('../agent/routines');
const documentStore = require('../agent/documentStore');
const plansCfg = require('../config/plans');

const router = express.Router();

const SPIRITUALITY_REALM_TOPICS = new Set(['spirituality', 'meditation', 'philosophy', 'consciousness']);
const SCIENCE_REALM_TOPICS = new Set(['science', 'neuroscience', 'physics', 'cosmos', 'habits']);

function deriveRealmFromTopic(topic, fallbackCategory = 'Spirituality') {
  const topicLow = String(topic || '').trim().toLowerCase();
  if (SPIRITUALITY_REALM_TOPICS.has(topicLow)) return 'spirituality';
  if (SCIENCE_REALM_TOPICS.has(topicLow)) return 'science';
  const fb = String(fallbackCategory || '').trim().toLowerCase();
  return fb === 'science' || fb.includes('science') ? 'science' : 'spirituality';
}

async function requireAuth(req, res, next) {
  let user;
  try {
    if (!req.session || !req.session.userUuid) {
      return res.status(401).json({ success: false, error: 'Please sign in first.' });
    }
    user = await db.findByUuid(req.session.userUuid);
  } catch (err) {
    console.error('Auth middleware error:', err);
    return res.status(500).json({ success: false, error: 'Authentication check failed.' });
  }
  if (!user || !user.is_active) {
    req.session.userUuid = null;
    return res.status(401).json({ success: false, error: 'Session expired. Please sign in again.' });
  }
  req.currentUser = user;
  req.freshUser = user;
  req.activeAddOns = typeof db.getActiveUserAddOns === 'function'
    ? await db.getActiveUserAddOns(user.uuid)
    : [];
  req.entitlements = plansCfg.getEffectiveEntitlements(user, req.activeAddOns);
  return next();
}

if (process.env.FLY_HIGH_MCP_ORIGIN) {
  const planner = require('../fly-high/mcp');
  router.all('/fly-high/mcp', planner.guard, requireAuth, planner.handle);
}

if (process.env.FLY_HIGH_LIVE !== '0') {
  router.get('/fly-high/live-ready', requireAuth, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const local = ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) &&
      ['localhost','127.0.0.1','[::1]'].includes(req.hostname);
    if (!req.secure && !local) return res.sendStatus(403);
    res.json({ live: Boolean(String(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim()) });
  });
}

if (process.env.FLY_HIGH_ASSIST_ORIGIN) {
  require('../fly-high/assist').register(router, requireAuth, rateLimitApi('fly-assist', 8, 60000), enforcePlanQuota);
}

const apiRateMap = new Map();
function pruneMapIfLarge(map, maxSize = 2000) {
  if (map.size <= maxSize) return;
  const excess = map.size - Math.floor(maxSize * 0.75);
  let deleted = 0;
  for (const k of map.keys()) {
    map.delete(k);
    deleted += 1;
    if (deleted >= excess) break;
  }
}

function rateLimitApi(bucket, maxRequests = 15, windowMs = 15 * 60 * 1000) {
  return (req, res, next) => {
    const ip = String(req.ip || req.headers['x-forwarded-for'] || 'unknown').split(',')[0].trim();
    const key = `${bucket}:${ip}`;
    const now = Date.now();
    pruneMapIfLarge(apiRateMap, 2000);
    let entry = apiRateMap.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      apiRateMap.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > maxRequests) {
      const retrySec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      return res.status(429).json({
        success: false,
        error: 'Too many requests. Please try again later.'
      });
    }
    return next();
  };
}

function requireAdmin(req, res, next) {
  return requireAuth(req, res, () => {
    if (!plansCfg.isAdminUser(req.currentUser)) {
      return res.status(403).json({ success: false, error: 'Founder admin access required.' });
    }
    return next();
  });
}

async function enforcePlanQuota(req, res, kind, amount = 1) {
  if (!req.currentUser || !req.currentUser.uuid) {
    return true;
  }
  const capabilityMap = {
    text: 'chat',
    chat: 'chat',
    voice: 'voice',
    dual_analysis: 'dual_analysis',
    spici_reply: 'spici_reply',
    image: 'image'
  };
  const capability = capabilityMap[kind];
  if (capability && req.entitlements && typeof db.getBucketUsage === 'function') {
    const usage = await db.getBucketUsage(req.currentUser.uuid);
    const q = plansCfg.checkQuota(req.entitlements, capability, usage);
    req.quotaResult = q;
    if (!q.allowed) {
      res.status(429).json({
        success: false,
        quotaExceeded: true,
        kind,
        reason: q.reason,
        planId: req.entitlements.plan,
        used: q.used,
        limit: q.limit,
        error: `Usage limit reached (${q.used}/${q.limit}) on the ${req.entitlements.planName} plan. Upgrade to continue.`
      });
      return false;
    }
    if (q.consumeAddon && typeof db.consumeUserAddOn === 'function') {
      await db.consumeUserAddOn(req.currentUser.uuid, q.consumeAddon, amount);
    } else if (typeof db.incrementUsageBucket === 'function') {
      await db.incrementUsageBucket(req.currentUser.uuid, capability, amount);
    }
    return true;
  }
  if (typeof db.checkAndConsumeQuota !== 'function') return true;
  const q = await db.checkAndConsumeQuota(req.currentUser.uuid, kind, amount);
  if (!q.allowed) {
    res.status(429).json({
      success: false,
      quotaExceeded: true,
      kind,
      planId: q.plan.id,
      used: q.used,
      limit: q.limit,
      error: `Monthly ${kind} quota reached (${q.used}/${q.limit}) on the ${q.plan.name} plan. Upgrade to continue.`
    });
    return false;
  }
  return true;
}

function applyFeedArchiveGate(snapshot, entitlements) {
  if (!snapshot || !Array.isArray(snapshot.posts) || !entitlements) return snapshot;
  const days = entitlements.feedArchiveDays;
  if (days === null || days === undefined) return snapshot;
  const cutoffMs = Date.now() - Number(days) * 24 * 60 * 60 * 1000;
  snapshot.posts = snapshot.posts.filter((p) => !p.createdTs || Number(p.createdTs) >= cutoffMs);
  return snapshot;
}

async function sendSnapshot(res, userUuid, extra = {}, status = 200) {
  const snapshot = await db.getFullStateSnapshot(userUuid || null);
  let ent = null;
  if (userUuid) {
    const user = await db.findByUuid(userUuid);
    const addOns = typeof db.getActiveUserAddOns === 'function' ? await db.getActiveUserAddOns(userUuid) : [];
    ent = plansCfg.getEffectiveEntitlements(user, addOns);
  } else {
    ent = plansCfg.getEffectiveEntitlements(null, []);
  }
  applyFeedArchiveGate(snapshot, ent);
  return res.status(status).json({
    success: true,
    ...extra,
    state: snapshot
  });
}

// ── Real-Time SSE Stream ────────────────────────────────────────────────────
router.get('/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  res.write(`data: ${JSON.stringify({ type: 'connected', count: realtime.getClientCount(), ts: Date.now() })}\n\n`);
  const sseUserId = (req.session && req.session.userUuid) || null;
  realtime.addClient(res, sseUserId);

  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepAlive);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
  });
});

// ── Daily Science × Spirituality Poll ──────────────────────────────────────
const DAILY_POLLS = [
  {
    question: 'Does consciousness emerge from brain activity, or is it fundamental?',
    optionA: 'Emerges from brain networks',
    optionB: 'Fundamental to reality',
    insight: 'Neuroscience maps how cortical synchrony shapes perception, while Upanishadic philosophy treats awareness (Chit) as primary. Both perspectives invite rigorous curiosity into how subjective experience arises.'
  },
  {
    question: 'Which practice shifts your focus fastest before deep work?',
    optionA: '5 min slow nasal breathing',
    optionB: '5 min silent stillness',
    insight: 'Extended-exhale breathing stimulates vagal tone to quiet physiological arousal, while silent observation reduces default-mode network chatter. Both train attentional stability.'
  },
  {
    question: 'What inspires deeper awe in you?',
    optionA: 'Quantum & cosmic scale',
    optionB: 'Inner stillness & silence',
    insight: 'Astrophysics reveals a universe governed by elegant symmetry, and contemplative traditions mirror that vastness inward. Research shows awe lowers ego-focus and boosts prosocial curiosity.'
  },
  {
    question: 'Can AI ever possess genuine inner awareness?',
    optionA: 'No, computation lacks qualia',
    optionB: 'Yes, if complexity suffices',
    insight: 'Computer science models intelligence through information processing, whereas Vedanta distinguishes mechanical mind (Manas) from witnessing consciousness (Sakshi). Studying AI sharpens what makes human awareness unique.'
  },
  {
    question: 'How do you test a life philosophy?',
    optionA: 'Measurable daily outcomes',
    optionB: 'Direct inner observation',
    insight: 'Empirical science demands repeatable observation, and Yoga Sutras likewise emphasize direct experience (Pratyaksha) over blind belief. Combining both keeps inquiry grounded and honest.'
  },
  {
    question: 'What drives sustainable personal growth more?',
    optionA: 'Tiny daily habit loops',
    optionB: 'Sudden moments of insight',
    insight: 'Behavioral neuroscience shows myelination and cue-routine loops rewire circuits over weeks, while contemplative breakthroughs reframe identity in an instant. Daily habits anchor fleeting insights.'
  },
  {
    question: 'When facing uncertainty, what steadies you first?',
    optionA: 'Data & first-principles logic',
    optionB: 'Detachment & inner equanimity',
    insight: 'Cognitive framing reduces amygdala reactivity, and the Bhagavad Gita teaches steadiness (Samatva) amid fluctuating outcomes. Clarity is sharpest when emotion and reason cooperate.'
  },
  {
    question: 'Does digital silence improve creative problem-solving?',
    optionA: 'Yes, boredom sparks ideas',
    optionB: 'Input & collaboration spark ideas',
    insight: 'Unstructured quiet lets the brain consolidate memory and form novel associations, while dialogue tests those ideas against reality. Alternating solitude with community optimizes discovery.'
  },
  {
    question: 'Which lens explains human altruism better?',
    optionA: 'Evolutionary cooperation',
    optionB: 'Shared spiritual oneness',
    insight: 'Biology observes kin selection and oxytocin-mediated bonding, while Dharma traditions speak of seeing oneself in all beings (Vasudhaiva Kutumbakam). Different languages pointing to the same compassionate reality.'
  },
  {
    question: 'What shapes sleep and mental clarity more?',
    optionA: 'Circadian light & biology',
    optionB: 'Evening mental decluttering',
    insight: 'Melatonin timing depends on morning sunlight and evening screen darkness, while journaling or gratitude lowers pre-sleep cortisol. Biology and mental hygiene work hand in hand.'
  },
  {
    question: 'Is free will real or an illusion of neural firing?',
    optionA: 'Real conscious agency',
    optionB: 'Conditioned neural patterns',
    insight: 'Physics and neuroscience show how deeply prior causes shape impulses, yet mindful awareness creates a pause between stimulus and response. That pause is where deliberate choice lives.'
  },
  {
    question: 'How should science & spirituality relate?',
    optionA: 'Separate domains, mutual respect',
    optionB: 'One unified inquiry into truth',
    insight: 'Science excels at measuring the objective world, while spirituality explores the subjective observer. Together they form a fuller picture than either lens alone.'
  },
  {
    question: 'What builds deeper focus in a noisy world?',
    optionA: 'Strict environment design',
    optionB: 'Training attention from within',
    insight: 'Removing phone cues cuts cognitive switching costs immediately, while meditation strengthens prefrontal executive control. Combining outer simplicity with inner training compounds focus.'
  },
  {
    question: 'Does gratitude measurably alter the brain?',
    optionA: 'Yes, rewires reward circuits',
    optionB: 'Mostly a gentle mood shift',
    insight: 'fMRI studies link consistent gratitude practice to lasting sensitivity in the medial prefrontal cortex, echoing ancient emphasis on Santosha (contentment). Small daily acknowledgments reshape baseline mood.'
  },
  {
    question: 'What matters most in learning in public?',
    optionA: 'Sharing honest experiments',
    optionB: 'Sharing polished conclusions',
    insight: 'Scientific progress relies on documenting failed hypotheses as openly as breakthroughs, and spiritual honesty values beginner’s mind. Sharing the process invites real community learning.'
  }
];

function getTodaysPollMeta() {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 0);
  const dayOfYear = Math.floor((now - start) / 86400000);
  const index = Math.abs(dayOfYear) % DAILY_POLLS.length;
  return {
    pollDate: db.getDateKeyOffset(0),
    index,
    ...DAILY_POLLS[index]
  };
}

router.get('/poll/today', async (req, res) => {
  try {
    const meta = getTodaysPollMeta();
    const userId = (req.session && req.session.userUuid) || null;
    const summary = typeof db.getDailyPollSummary === 'function'
      ? await db.getDailyPollSummary(meta.pollDate, userId)
      : { totalVotes: 0, countA: 0, countB: 0, pctA: 0, pctB: 0, userChoice: null };
    return res.json({
      success: true,
      pollDate: meta.pollDate,
      index: meta.index,
      question: meta.question,
      optionA: meta.optionA,
      optionB: meta.optionB,
      insight: summary.userChoice ? meta.insight : '',
      ...summary
    });
  } catch (err) {
    console.error('Get daily poll error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load daily poll.' });
  }
});

router.post('/poll/vote', requireAuth, async (req, res) => {
  try {
    const choice = String(req.body.choice || '').trim().toUpperCase();
    if (choice !== 'A' && choice !== 'B') {
      return res.status(400).json({ success: false, error: 'Choice must be A or B.' });
    }
    const meta = getTodaysPollMeta();
    const summary = typeof db.voteDailyPoll === 'function'
      ? await db.voteDailyPoll(meta.pollDate, req.currentUser.uuid, choice)
      : { totalVotes: 1, countA: choice === 'A' ? 1 : 0, countB: choice === 'B' ? 1 : 0, pctA: choice === 'A' ? 100 : 0, pctB: choice === 'B' ? 100 : 0, userChoice: choice };
    return res.json({
      success: true,
      pollDate: meta.pollDate,
      index: meta.index,
      question: meta.question,
      optionA: meta.optionA,
      optionB: meta.optionB,
      insight: meta.insight,
      ...summary
    });
  } catch (err) {
    console.error('Vote daily poll error:', err);
    return res.status(500).json({ success: false, error: 'Failed to record vote.' });
  }
});

// ── Auto-detect STT Transcription (Groq Whisper / Gemini Audio) ───────────
const sttUpload = require('multer')({
  storage: require('multer').memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }
});
const dictateUpload = require('multer')({
  storage: require('multer').memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024 }
});

const locales = require('../../public/js/voice-locales');
function transcriptionPrompt(req) {
  const language = locales.names[locales.normalize(req.body?.language)];
  return 'Transcribe verbatim in the original language and native script, preserving code switching. Never translate or romanize. Output only the transcript.' +
    (language ? ' Expected language: ' + language + '.' : '');
}

function getSpiciAiErrorResponse(err) {
  const msg = String((err && (err.message || err.error || err)) || '');
  const status = Number(err && (err.status || err.statusCode)) || 0;
  if (status === 429 || /429|RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(msg)) {
    return { status: 429, error: 'Spici AI hit its limit right now. Please try again later.' };
  }
  return { status: 503, error: 'Spici AI is temporarily unavailable. Please try again later.' };
}

function parseVoiceJsonPayload(rawText) {
  const cleaned = String(rawText || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object') {
      return {
        language: String(parsed.language || parsed.lang || '').trim(),
        transcript: String(parsed.transcript || '').trim(),
        reply: String(parsed.reply || '').trim()
      };
    }
  } catch {}
  return null;
}

router.post('/ai/voice', sttUpload.single('audio'), async (req, res) => {
  if (req.session && req.session.userUuid) {
    req.currentUser = { uuid: req.session.userUuid };
    if (!checkDailyVoiceQuota(req, res)) return;
    if (!(await enforcePlanQuota(req, res, 'voice', 15))) return;
  } else if (!checkGuestAgentRateLimit(req, res)) {
    return;
  }
  try {
    const file = req.file;
    if (!file || !file.buffer || !file.buffer.length) {
      return res.status(400).json({ success: false, error: 'Audio file is required.' });
    }
    let lastProviderError = null;
    const rawMime = String(file.mimetype || 'audio/webm').split(';')[0].trim().toLowerCase();
    const mime = rawMime || 'audio/webm';

    let transcript = '';
    const preference = locales.normalize(req.body.language);
    let detectedLang = 'auto';
    const geminiKey = String(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
    if (geminiKey) {
      const b64 = file.buffer.toString('base64');
      const baseUrl = String(process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
      const primaryVoiceModel = String(process.env.GEMINI_VOICE_MODEL || 'gemini-3.5-flash-lite').trim();
      const voiceModels = [primaryVoiceModel, 'gemini-2.5-flash-lite']
        .filter((m, idx, arr) => m && arr.indexOf(m) === idx);
      const sttPrompt = [
        'Listen to the user audio carefully and auto-detect the spoken language (e.g., Telugu te-IN, Hindi hi-IN, English en-IN, etc.).',
        'Return ONLY valid JSON with two string fields: {"language":"te-IN","transcript":"..."}.',
        'Rules:',
        '- "language": BCP-47 tag matching the spoken language ("te-IN" for Telugu, "hi-IN" for Hindi, "en-IN" for English, etc.).',
        '- "transcript": transcribe the user\'s full speech verbatim in its original spoken language and native script (Telugu in తెలుగు, Hindi in Devanagari हिन्दी, English in English). NEVER translate, Romanize, or answer the question.'
      ].join('\n');

      for (const geminiModel of voiceModels) {
        const resp = await fetch(
          `${baseUrl}/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{
                parts: [
                  { text: sttPrompt },
                  { inlineData: { mimeType: mime, data: b64 } }
                ]
              }],
              generationConfig: {
                responseMimeType: 'application/json',
                temperature: 0.1,
                thinkingConfig: { thinkingBudget: 0 }
              }
            })
          }
        );
        const data = await resp.json().catch(() => ({}));
        const parts = data?.candidates?.[0]?.content?.parts;
        const rawOut = Array.isArray(parts)
          ? parts
              .filter((p) => p && p.thought !== true && typeof p.text === 'string')
              .map((p) => p.text)
              .join('')
          : '';
        const parsed = resp.ok ? parseVoiceJsonPayload(rawOut) : null;
        if (resp.ok && parsed) {
          transcript = String(parsed.transcript || '').trim();
          if (!transcript) {
            return res.json({ ok: true, empty: true, language: 'auto', transcript: '', reply: '' });
          }
          detectedLang = locales.resolveTurn(transcript, parsed.language, req.body.languageHint);
          break;
        }
        lastProviderError = { status: resp.status, message: data?.error?.message || `Voice STT status ${resp.status}` };
        console.error(`Voice STT primary error (${geminiModel}):`, resp.status, data?.error || rawOut);
      }
    }

    // Fallback STT: Groq Whisper
    const groqKey = String(process.env.GROQ_API_KEY || '').trim();
    if (!transcript && groqKey) {
      const form = new FormData();
      const ext = mime.includes('mp4') ? 'm4a' : mime.includes('aac') ? 'aac' : mime.includes('ogg') ? 'ogg' : 'webm';
      form.append('file', new Blob([file.buffer], { type: mime }), `voice.${ext}`);
      form.append('model', 'whisper-large-v3-turbo');
      form.append('response_format', 'verbose_json');
      form.append('prompt', transcriptionPrompt(req));
      const sttResp = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${groqKey}` },
        body: form
      });
      const sttData = await sttResp.json().catch(() => ({}));
      const groqText = String(sttData?.text || '').trim();
      if (sttResp.ok && !groqText) {
        return res.json({ ok: true, empty: true, language: 'auto', transcript: '', reply: '' });
      }
      if (sttResp.ok && groqText) {
        transcript = groqText;
        detectedLang = locales.resolveTurn(transcript, sttData.language, req.body.languageHint);
      } else {
        lastProviderError = { status: sttResp.status, message: sttData?.error?.message || `Voice fallback STT status ${sttResp.status}` };
        console.error('Voice AI fallback STT error:', sttResp.status, sttData?.error || sttData);
      }
    }

    if (!transcript) {
      const errOut = getSpiciAiErrorResponse(lastProviderError);
      return res.status(errOut.status).json({ error: errOut.error });
    }

    // Route EVERY voice utterance through Spici LangGraph multi-agent pipeline (never bypass)
    let voiceHistory = [];
    if (req.body && req.body.history) {
      try {
        const parsedHist = typeof req.body.history === 'string' ? JSON.parse(req.body.history) : req.body.history;
        if (Array.isArray(parsedHist)) voiceHistory = parsedHist.slice(-16);
      } catch {}
    }
    const activeVoiceSessionId = String(req.body?.sessionId || req.body?.conversationId || '').trim() || `vs-${Date.now()}`;

    const wantsStream = req.query.stream === '1' || Boolean(req.headers.accept && req.headers.accept.includes('text/event-stream'));
    if (wantsStream) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      if (typeof res.flushHeaders === 'function') res.flushHeaders();
      const sendSse = (event, data) => {
        try {
          if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        } catch {}
      };
      sendSse('transcript', { language: detectedLang, transcript });
      const agentRes = await spiciAgent.runSpiciAgent({
        user: req.currentUser || null,
        sessionId: activeVoiceSessionId,
        message: transcript,
        history: voiceHistory,
        modelMode: 'auto',
        tempMode: !req.currentUser,
        preferredLang: preference === 'auto' ? detectedLang : preference,
        voiceMode: true,
        onProgress: (ev) => sendSse('progress', ev)
      });
      const reply = String(agentRes?.reply || '').trim();
      if (!reply) throw new Error('Empty reply from Spici voice agent.');
      sendSse('done', {
        success: true,
        sessionId: activeVoiceSessionId,
        language: agentRes.lang || detectedLang,
        lang: agentRes.lang || detectedLang,
        transcript,
        reply,
        spokenSummary: reply,
        sources: agentRes.sources || [],
        steps: agentRes.steps || []
      });
      return res.end();
    }

    const agentRes = await spiciAgent.runSpiciAgent({
      user: req.currentUser || null,
      sessionId: activeVoiceSessionId,
      message: transcript,
      history: voiceHistory,
      modelMode: 'auto',
      tempMode: !req.currentUser,
      preferredLang: preference === 'auto' ? detectedLang : preference,
      voiceMode: true
    });
    const reply = String(agentRes?.reply || '').trim();
    if (!reply) {
      return res.status(502).json({ error: 'Could not generate a voice response right now.' });
    }
    return res.json({
      success: true,
      sessionId: activeVoiceSessionId,
      language: agentRes.lang || detectedLang,
      lang: agentRes.lang || detectedLang,
      transcript,
      reply,
      spokenSummary: reply,
      sources: agentRes.sources || [],
      steps: agentRes.steps || []
    });
  } catch (err) {
    console.error('Voice AI error:', err);
    const errOut = getSpiciAiErrorResponse(err);
    if (res.headersSent) {
      try {
        if (!res.writableEnded) {
          res.write('event: error\ndata: ' + JSON.stringify({ error: errOut.error }) + '\n\n');
          res.end();
        }
      } catch {}
      return;
    }
    return res.status(errOut.status).json({ error: errOut.error });
  }
});

router.post('/ai/live-token', async (req, res) => {
  if (req.session && req.session.userUuid) {
    req.currentUser = { uuid: req.session.userUuid };
    if (!checkDailyVoiceQuota(req, res)) return;
  } else if (!checkGuestAgentRateLimit(req, res)) {
    return;
  }

  try {
    const geminiKey = String(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
    if (!geminiKey) {
      console.error('Gemini Live token error: GEMINI_API_KEY is not configured.');
      return res.status(503).json({ error: 'Maintenance Break.' });
    }

    const baseUrl = String(process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
    const primaryModel = String(process.env.GEMINI_LIVE_MODEL || 'models/gemini-4-live').trim();
    const modelsToTry = primaryModel === 'models/gemini-3.8-live'
      ? ['models/gemini-3.8-live']
      : [primaryModel, 'models/gemini-3.8-live'];

    let voiceUser = null;
    if (req.session && req.session.userUuid) {
      try {
        voiceUser = await Promise.race([
          db.findByUuid(req.session.userUuid).catch(() => null),
          new Promise((resolve) => setTimeout(() => resolve(null), 800))
        ]);
      } catch {}
    }
    const greeting = buildVoiceGreeting(voiceUser);
    const hasExistingMessages = Boolean(req.body && req.body.hasExistingMessages);
    const noDoubleGreeting = hasExistingMessages
      ? 'This is an ongoing conversation resumed from chat history. Do NOT say Namaste or greet/introduce yourself again. Wait silently for the user\'s next spoken message, then respond directly.'
      : buildNoDoubleGreetingInstruction(greeting.firstName);

    const nowMs = Date.now();
    const expireTime = new Date(nowMs + 30 * 60 * 1000).toISOString();
    const newSessionExpireTime = new Date(nowMs + 2 * 60 * 1000).toISOString();
    const preferredVoice = locales.names[locales.normalize(req.body?.language)];
    const desktopDrive = req.body?.flyHighDrive === true;
    const desktopSteps = desktopDrive ? {
      desktopSteps: {
        type: 'ARRAY', description: 'Ordered, complete plan only for an explicit Desktop request. Omit for normal conversation or unsupported tasks.',
        items: { type: 'STRING', enum: ['open notepad','open calculator','switch to notepad','switch to calculator',
          'maximize window','minimize window','restore window','snap left','snap right','scroll up','scroll down'] }
      }
    } : {};
    const systemText = [
      preferredVoice ? 'Use ' + preferredVoice + ' for spoken replies unless the user changes language. Follow the language of each tool result.' : 'Mirror any spoken language and code switching. Follow the language of each tool result.',
      'You are Spici AI, a warm, sharp podcast-style voice friend for Spirituality, Science, and everyday conversation.',
      noDoubleGreeting,
      'MANDATORY RELAY RULE: NEVER answer any user question independently from your own memory.',
      'Detect the spoken language independently on EVERY turn, including when the user switches languages. Immediately call `spici_langgraph_query` with the original native-script question and its BCP-47 language tag. Preserve code-switching and explicit requests to reply in another language.',
      desktopDrive ? 'For a request beginning with Desktop, డెస్క్‌టాప్ or डेस्कटॉप, copy the utterance verbatim including the prefix into query. Also supply desktopSteps for up to eight supported app, layout or scroll actions. Only the opened, switched or already selected window can be controlled. Never invent missing actions or return a partial plan. Never assume success. Relay the actual tool result.' : '',
      'Once `spici_langgraph_query` returns the synthesized answer, speak ONLY that synthesized answer naturally—preserving its language and code-switching in 2-4 crisp conversational sentences (~35-70 words) with zero markdown or headings.',
      'Never reveal third-party APIs, providers, or model names; always identify only as Spici AI.'
    ].join(' ');

    let lastProviderError = null;
    for (let i = 0; i < modelsToTry.length; i++) {
      const model = modelsToTry[i];
      const resp = await fetch(
        `${baseUrl}/v1beta/auth_tokens?key=${encodeURIComponent(geminiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(4000),
          body: JSON.stringify({
            uses: 1,
            expireTime,
            newSessionExpireTime,
            bidiGenerateContentSetup: {
              model,
              generationConfig: {
                responseModalities: ['AUDIO'],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: {
                      voiceName: 'Sulafat'
                    }
                  }
                }
              },
              tools: [
                {
                  functionDeclarations: [
                    {
                      name: 'spici_langgraph_query',
                      description: 'Run the Spici LangGraph multi-agent pipeline (Ancient Research + Science Research -> Compare -> Evidence Validation -> Personal Synthesizer) for every user utterance.',
                      parameters: {
                        type: 'OBJECT',
                        properties: {
                          ...desktopSteps,
                          query: {
                            type: 'STRING',
                            description: 'The user question or utterance in its original language'
                          },
                          language: {
                            type: 'STRING',
                            description: 'Detected BCP-47 language code (e.g. en-IN, te-IN, hi-IN)'
                          }
                        },
                        required: ['query', 'language']
                      }
                    }
                  ]
                }
              ],
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              systemInstruction: {
                parts: [{ text: systemText }]
              }
            }
          })
        }
      );

      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data && data.name) {
        return res.json({ success: true, token: data.name, model });
      }

      const errMsg = data?.error?.message || `Live token status ${resp.status}`;
      lastProviderError = { status: resp.status, message: errMsg };
      console.error(`Gemini Live token error (${model}):`, resp.status, data?.error || data);

      const isUnsupported = resp.status === 404 || (resp.status === 400 && /model|not found|unsupported/i.test(errMsg));
      if (isUnsupported && i + 1 < modelsToTry.length) {
        continue;
      }
      break;
    }

    const errOut = getSpiciAiErrorResponse(lastProviderError);
    return res.status(errOut.status).json({ error: errOut.error });
  } catch (err) {
    console.error('Gemini Live token error:', err);
    const errOut = getSpiciAiErrorResponse(err);
    return res.status(errOut.status).json({ error: errOut.error });
  }
});

router.post('/ai/transcribe', dictateUpload.single('audio'), async (req, res) => {
  if (!(req.session && req.session.userUuid) && !checkGuestAgentRateLimit(req, res)) {
    return;
  }
  try {
    const file = req.file;
    if (!file || !file.buffer || !file.buffer.length) {
      return res.status(400).json({ success: false, error: 'Audio file is required.' });
    }
    let lastProviderError = null;
    const cleanMime = String(file.mimetype || 'audio/webm').split(';')[0].trim().toLowerCase() || 'audio/webm';
    const groqKey = String(process.env.GROQ_API_KEY || '').trim();
    if (groqKey) {
      const form = new FormData();
      const ext = cleanMime.includes('mp4') ? 'm4a' : cleanMime.includes('aac') ? 'aac' : cleanMime.includes('ogg') ? 'ogg' : 'webm';
      form.append('file', new Blob([file.buffer], { type: cleanMime }), `voice.${ext}`);
      form.append('model', 'whisper-large-v3-turbo');
      form.append('response_format', 'verbose_json');
      form.append('prompt', transcriptionPrompt(req));
      const resp = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${groqKey}` },
        body: form
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data.text) {
        const text = String(data.text).trim();
        return res.json({ success: true, text, lang: locales.resolveTurn(text, data.language, req.body.language) });
      }
      lastProviderError = { status: resp.status, message: data?.error?.message || `STT primary status ${resp.status}` };
      console.error('STT primary provider (Groq) error:', resp.status, data?.error || data);
    }

    const geminiKey = String(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
    if (geminiKey) {
      const b64 = file.buffer.toString('base64');
      const baseUrl = String(process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
      const envTranscribeModel = String(process.env.GEMINI_TRANSCRIBE_MODEL || '').trim();
      const transcribeModels = [
        envTranscribeModel && envTranscribeModel !== 'gemini-transcribe-1' ? envTranscribeModel : '',
        'gemini-3.5-flash-lite',
        'gemini-2.5-flash-lite'
      ].filter((m, idx, arr) => m && arr.indexOf(m) === idx);

      for (let i = 0; i < transcribeModels.length; i++) {
        const geminiModel = transcribeModels[i];
        const resp = await fetch(
          `${baseUrl}/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{
                parts: [
                  { text: transcriptionPrompt(req) },
                  { inlineData: { mimeType: cleanMime, data: b64 } }
                ]
              }],
              generationConfig: {
                temperature: 0.1,
                thinkingConfig: { thinkingBudget: 0 }
              }
            })
          }
        );
        const data = await resp.json().catch(() => ({}));
        const tParts = data?.candidates?.[0]?.content?.parts;
        const text = (Array.isArray(tParts)
          ? tParts
              .filter((p) => p && p.thought !== true && typeof p.text === 'string')
              .map((p) => p.text)
              .join('')
          : '').trim();
        if (resp.ok && text) {
          return res.json({ success: true, text, lang: locales.resolveTurn(text, 'auto', req.body.language) });
        }
        lastProviderError = { status: resp.status, message: data?.error?.message || `STT fallback status ${resp.status}` };
        console.error(`STT fallback provider error (${geminiModel}):`, resp.status, data?.error || data);
      }
    }

    const errOut = getSpiciAiErrorResponse(lastProviderError);
    return res.status(errOut.status).json({ error: errOut.error });
  } catch (err) {
    console.error('STT transcribe error:', err);
    const errOut = getSpiciAiErrorResponse(err);
    return res.status(errOut.status).json({ error: errOut.error });
  }
});

function buildWavHeader(pcmByteLength, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const buf = Buffer.alloc(44);
  const blockAlign = (channels * bitsPerSample) >> 3;
  const byteRate = sampleRate * blockAlign;
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + pcmByteLength, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(byteRate, 28);
  buf.writeUInt16LE(blockAlign, 32);
  buf.writeUInt16LE(bitsPerSample, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(pcmByteLength, 40);
  return buf;
}

router.post('/ai/tts', async (req, res) => {
  try {
    const text = String(req.body.text || '').trim().slice(0, 1200);
    if (!text) {
      return res.status(400).json({ error: 'Text is required.' });
    }
    const geminiKey = String(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
    if (!geminiKey) {
      const errOut = getSpiciAiErrorResponse(null);
      return res.status(errOut.status).json({ error: errOut.error });
    }
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(geminiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'Read aloud verbatim in ' + (locales.names[locales.normalize(req.body.language)] || 'the original language') + ', preserving code switching: ' + text }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: 'Sulafat' }
              }
            }
          }
        })
      }
    );
    const data = await resp.json().catch(() => ({}));
    const inlineAudio = data?.candidates?.[0]?.content?.parts?.find((p) => p?.inlineData?.data)?.inlineData;
    if (!resp.ok || !inlineAudio || !inlineAudio.data) {
      console.error('Gemini TTS error:', resp.status, data?.error || data);
      const errOut = getSpiciAiErrorResponse({ status: resp.status, message: data?.error?.message });
      return res.status(errOut.status).json({ error: errOut.error });
    }
    const rawBuf = Buffer.from(inlineAudio.data, 'base64');
    const mime = String(inlineAudio.mimeType || '').toLowerCase();
    const outBuf = mime.includes('wav') ? rawBuf : Buffer.concat([buildWavHeader(rawBuf.length, 24000, 1, 16), rawBuf]);
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(outBuf);
  } catch (err) {
    console.error('Gemini TTS error:', err);
    const errOut = getSpiciAiErrorResponse(err);
    return res.status(errOut.status).json({ error: errOut.error });
  }
});

// ── Health & Runtime Diagnostics (No secrets exposed) ───────────────────────
router.get('/health', (req, res) => {
  return res.json({
    ok: true,
    db: db.isCloud ? 'postgres' : 'sqlite',
    aiConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
    fallbackProviderConfigured: Boolean(process.env.GROQ_API_KEY || process.env.OPENROUTER_API_KEY || process.env.OPENAI_API_KEY),
    customGeminiBaseUrl: Boolean(process.env.GEMINI_BASE_URL),
    render: Boolean(process.env.RENDER),
    serverTime: new Date().toISOString()
  });
});

// ── Lightweight Cached User Avatar Endpoint ─────────────────────────────────
const AVATAR_RESIZE_CACHE = new Map();
const AVATAR_RESIZE_CACHE_MAX = 100;

router.get('/users/:id/avatar', async (req, res) => {
  try {
    const user = await db.findByUuid(req.params.id);
    const raw = user && user.avatar_url ? String(user.avatar_url).trim() : '';
    if (!raw) return res.status(404).end();
    res.setHeader('Cache-Control', 'public, max-age=3600, must-revalidate');

    const b64Match = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s);
    if (b64Match) {
      const mime = b64Match[1].toLowerCase();
      const rawBuf = Buffer.from(b64Match[2], 'base64');
      if (/^image\/(jpeg|jpg|png|webp)$/.test(mime) && rawBuf.length > 40 * 1024) {
        const cacheKey = `${user.uuid || req.params.id}:${raw.length}:${raw.slice(-24)}`;
        const cached = AVATAR_RESIZE_CACHE.get(cacheKey);
        if (cached) {
          res.setHeader('Content-Type', cached.contentType);
          return res.send(cached.buffer);
        }
        try {
          const resizedBuf = await sharp(rawBuf)
            .resize(160, 160, { fit: 'cover' })
            .webp({ quality: 82 })
            .toBuffer();
          if (AVATAR_RESIZE_CACHE.size >= AVATAR_RESIZE_CACHE_MAX) {
            const oldestKey = AVATAR_RESIZE_CACHE.keys().next().value;
            if (oldestKey !== undefined) AVATAR_RESIZE_CACHE.delete(oldestKey);
          }
          AVATAR_RESIZE_CACHE.set(cacheKey, { contentType: 'image/webp', buffer: resizedBuf });
          res.setHeader('Content-Type', 'image/webp');
          return res.send(resizedBuf);
        } catch (sharpErr) {
          res.setHeader('Content-Type', mime);
          return res.send(rawBuf);
        }
      }
      res.setHeader('Content-Type', mime);
      return res.send(rawBuf);
    }

    const dataMatch = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+)(?:;([^,]*))?,(.*)$/s);
    if (dataMatch) {
      const mime = dataMatch[1].toLowerCase();
      const payload = dataMatch[3] || '';
      let decoded = payload;
      try {
        decoded = decodeURIComponent(payload);
      } catch (_) {}
      if (mime === 'image/svg+xml' && /<svg\b[^>]*\bviewBox=/i.test(decoded)) {
        decoded = decoded.replace(/<svg\b(?![^>]*\b(?:width|height)=)/i, '<svg width="80" height="80"');
      }
      const contentType = mime === 'image/svg+xml' ? 'image/svg+xml; charset=utf-8' : mime;
      res.setHeader('Content-Type', contentType);
      return res.status(200).send(decoded);
    }

    if (/^(https?:\/\/|\/)/i.test(raw)) {
      return res.redirect(raw);
    }
    return res.status(404).end();
  } catch (err) {
    console.error('Avatar fetch error:', err);
    return res.status(500).end();
  }
});

// ── Full State Snapshot ─────────────────────────────────────────────────────
router.get('/state', async (req, res) => {
  try {
    const userUuid = (req.session && req.session.userUuid) || null;
    const user = userUuid ? await db.findByUuid(userUuid) : null;
    const sanitizeAvatar = (u) => {
      if (!u || typeof u !== 'object') return u;
      const uid = u.id || u.uuid;
      if (!uid) return u;
      const avatarUrlPath = `/api/users/${encodeURIComponent(uid)}/avatar`;
      let next = u;
      if (typeof u.avatarUrl === 'string' && u.avatarUrl.startsWith('data:image/')) {
        next = { ...next, avatarUrl: avatarUrlPath };
      }
      if (typeof u.avatar === 'string' && u.avatar.startsWith('data:image/')) {
        next = { ...next, avatar: avatarUrlPath };
      }
      return next;
    };
    const snapshot = await db.getFullStateSnapshot(user ? user.uuid : null);
    const activeAddOns = user && typeof db.getActiveUserAddOns === 'function'
      ? await db.getActiveUserAddOns(user.uuid)
      : [];
    const entitlements = plansCfg.getEffectiveEntitlements(user, activeAddOns);
    applyFeedArchiveGate(snapshot, entitlements);
    if (snapshot && Array.isArray(snapshot.users)) {
      snapshot.users = snapshot.users.map(sanitizeAvatar);
    }
    const clientUser = user ? sanitizeAvatar(db.formatUserForClient(user, true)) : null;
    return res.json({
      success: true,
      currentUser: clientUser,
      entitlements,
      state: snapshot
    });
  } catch (err) {
    console.error('State snapshot error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load state snapshot.' });
  }
});

// ── Database Management Overview (Founder/Admin only) ──────────────────────
router.get('/db/overview', requireAdmin, async (req, res) => {
  try {
    return res.json({
      success: true,
      ...(await db.getDbOverview(true)),
      liveClients: realtime.getClientCount(),
      serverTime: new Date().toISOString()
    });
  } catch (err) {
    console.error('DB overview error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load database overview.' });
  }
});

// ── Account Data Export, Preferences & Feedback ─────────────────────────────
router.get('/account/export', requireAuth, async (req, res) => {
  try {
    const data = await db.exportUserData(req.currentUser.uuid);
    if (!data) return res.status(404).json({ success: false, error: 'Account not found.' });
    const safeName = String(req.currentUser.username || 'user').replace(/[^a-z0-9_-]/gi, '');
    res.setHeader('Content-Disposition', `attachment; filename="spici-data-${safeName}-${Date.now()}.json"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ success: true, data });
  } catch (err) {
    console.error('Account export error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to export account data.' });
  }
});

const personalPrefsSchema = z.object({
  consentGranted: z.boolean().optional(),
  consentTimestamp: z.string().max(64).optional(),
  communicationStyle: z.string().trim().max(120).optional(),
  explanationDepth: z.enum(['brief', 'standard', 'deep', '']).optional(),
  reasoningPrinciples: z.string().trim().max(400).optional(),
  interests: z.string().trim().max(300).optional(),
  goals: z.string().trim().max(300).optional(),
  values: z.string().trim().max(300).optional(),
  preferredSources: z.string().trim().max(300).optional()
}).passthrough();

const preferencesSchema = z.object({
  theme: z.enum(['dark', 'light', 'system']).optional(),
  language: z.string().trim().min(2).max(16).optional(),
  voiceEnabled: z.boolean().optional(),
  emailNotifications: z.boolean().optional(),
  prefs: personalPrefsSchema.optional()
});

const PERSONAL_INTEL_KEYS = [
  'communicationStyle', 'explanationDepth', 'reasoningPrinciples',
  'interests', 'goals', 'values', 'preferredSources'
];

router.get('/account/preferences', requireAuth, async (req, res) => {
  try {
    const preferences = await db.getUserPreferences(req.currentUser.uuid);
    return res.json({ success: true, preferences });
  } catch (err) {
    console.error('Get preferences error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load preferences.' });
  }
});

router.put('/account/preferences', requireAuth, async (req, res) => {
  try {
    const parsed = preferencesSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid preferences.' });
    }
    const existing = await db.getUserPreferences(req.currentUser.uuid);
    const incomingPrefs = parsed.data.prefs;
    if (incomingPrefs) {
      const hasPersonalFields = PERSONAL_INTEL_KEYS.some((k) => incomingPrefs[k] !== undefined && String(incomingPrefs[k]).trim() !== '');
      const consent = incomingPrefs.consentGranted === true || (incomingPrefs.consentGranted !== false && existing.prefs?.consentGranted === true);
      if (hasPersonalFields && !consent) {
        return res.status(400).json({
          success: false,
          error: 'Explicit consent is required before saving personal preferences.'
        });
      }
      parsed.data.prefs = {
        ...(existing.prefs || {}),
        ...incomingPrefs,
        consentGranted: consent,
        consentTimestamp: consent ? (incomingPrefs.consentTimestamp || existing.prefs?.consentTimestamp || new Date().toISOString()) : null
      };
    }
    const preferences = await db.updateUserPreferences(req.currentUser.uuid, parsed.data);
    return res.json({ success: true, preferences });
  } catch (err) {
    console.error('Update preferences error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to update preferences.' });
  }
});

router.delete('/account/preferences/:key', requireAuth, async (req, res) => {
  try {
    const key = String(req.params.key || '').trim();
    const existing = await db.getUserPreferences(req.currentUser.uuid);
    const nextPrefs = { ...(existing.prefs || {}) };
    if (key === 'all') {
      for (const k of PERSONAL_INTEL_KEYS) delete nextPrefs[k];
      nextPrefs.consentGranted = false;
      nextPrefs.consentTimestamp = null;
    } else if (PERSONAL_INTEL_KEYS.includes(key)) {
      delete nextPrefs[key];
    } else {
      return res.status(400).json({ success: false, error: 'Unknown preference key.' });
    }
    const preferences = await db.updateUserPreferences(req.currentUser.uuid, { prefs: nextPrefs });
    return res.json({ success: true, preferences });
  } catch (err) {
    console.error('Delete preference error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to delete preference.' });
  }
});

const feedbackSchema = z.object({
  category: z.string().trim().min(1).max(48).optional(),
  rating: z.number().int().min(1).max(5).nullable().optional(),
  message: z.string().trim().min(3, 'Feedback message must be at least 3 characters.').max(2000),
  pageUrl: z.string().trim().max(256).optional()
});

router.post('/feedback', async (req, res) => {
  try {
    const parsed = feedbackSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid feedback.' });
    }
    const userId = (req.session && req.session.userUuid) ? req.session.userUuid : null;
    const item = await db.saveFeedback({
      id: 'fb-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      userId,
      ...parsed.data
    });
    return res.status(201).json({ success: true, feedback: item });
  } catch (err) {
    console.error('Save feedback error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to submit feedback.' });
  }
});

router.get('/admin/feedback', requireAdmin, async (req, res) => {
  try {
    const items = await db.listFeedback(req.query.limit || 50);
    return res.json({ success: true, feedback: items });
  } catch (err) {
    console.error('List feedback error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load feedback.' });
  }
});

// Founder-only downloadable JSON snapshot (all user profiles, posts, media URLs, follow graphs)
router.get('/admin/backup', requireAdmin, async (req, res) => {
  try {
    const payload = {
      exportedAt: new Date().toISOString(),
      exportedBy: req.currentUser.username,
      overview: await db.getDbOverview(true),
      snapshot: await db.getFullStateSnapshot(req.currentUser.uuid)
    };
    res.setHeader('Content-Disposition', `attachment; filename="spici-backup-${Date.now()}.json"`);
    return res.json(payload);
  } catch (err) {
    console.error('Admin backup error:', err);
    return res.status(500).json({ success: false, error: 'Failed to export database backup.' });
  }
});

// ── Media Upload (Images & Videos shared across all users + DB persistent) ──
const MEDIA_EXT_MAP = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/x-m4v': 'm4v',
  'video/x-matroska': 'mkv',
  'video/ogg': 'ogg'
};

const EXT_TO_MIME = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
  ogg: 'video/ogg'
};

function resolveUploadKindAndExt(rawMime, rawFilename) {
  const mimeBase = String(rawMime || '').split(';')[0].trim().toLowerCase();
  const fileExt = path.extname(String(rawFilename || '')).replace(/^\./, '').toLowerCase();
  const ext = MEDIA_EXT_MAP[mimeBase] || (EXT_TO_MIME[fileExt] ? fileExt : '');
  if (!ext) return null;
  const resolvedMime = mimeBase && mimeBase !== 'application/octet-stream'
    ? mimeBase
    : (EXT_TO_MIME[ext] || 'application/octet-stream');
  const kind = resolvedMime.startsWith('video/') || ['mp4', 'm4v', 'webm', 'mov', 'mkv', 'ogg'].includes(ext)
    ? 'video'
    : 'image';
  return { kind, ext, mimeType: resolvedMime };
}

const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_OTHER_UPLOAD_BYTES = 10 * 1024 * 1024;

function hasValidMediaMagic(buf, ext) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return false;
  const e = String(ext || '').toLowerCase();
  if (e === 'jpg' || e === 'jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (e === 'png') return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  if (e === 'gif') return buf.slice(0, 4).toString('ascii') === 'GIF8';
  if (e === 'webp') return buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP';
  if (e === 'mp4' || e === 'm4v' || e === 'mov') return buf.slice(4, 8).toString('ascii') === 'ftyp';
  if (e === 'webm' || e === 'mkv') return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  if (e === 'ogg') return buf.slice(0, 4).toString('ascii') === 'OggS';
  return false;
}

async function persistUploadedMedia({ buf, kind, ext, mimeType }) {
  if (!buf || !buf.length) {
    throw new Error('Empty media payload.');
  }
  if (!hasValidMediaMagic(buf, ext)) {
    throw new Error('File signature does not match an allowed image or video format.');
  }
  const isImage = String(mimeType || '').toLowerCase().startsWith('image/');
  if (isImage && buf.length > MAX_IMAGE_UPLOAD_BYTES) {
    throw new Error('Image must be 5 MB or smaller.');
  }
  if (!isImage && buf.length > MAX_OTHER_UPLOAD_BYTES) {
    throw new Error('File must be 10 MB or smaller.');
  }

  let finalBuf = buf;
  let finalExt = ext;
  let finalMime = mimeType;

  if (r2.isConfigured()) {
    if (isImage) {
      finalBuf = await sharp(buf)
        .rotate()
        .resize({ width: 1440, withoutEnlargement: true })
        .webp({ quality: 80, effort: 6, smartSubsample: true })
        .toBuffer();
      finalExt = 'webp';
      finalMime = 'image/webp';
    }

    const filename = `${kind}-${Date.now()}-${Math.floor(Math.random() * 10000)}.${finalExt}`;

    if (typeof db.getR2Quota === 'function') {
      const { totalBytes } = await db.getR2Quota();
      if (totalBytes + finalBuf.length >= r2.MAX_R2_BYTES) {
        const shouldAlert = typeof db.markR2AlertSentIfNeeded === 'function'
          ? await db.markR2AlertSentIfNeeded()
          : false;
        if (shouldAlert && process.env.ADMIN_ALERT_EMAIL) {
          mailer.sendR2QuotaAlert({
            toEmail: process.env.ADMIN_ALERT_EMAIL,
            totalBytes,
            maxBytes: r2.MAX_R2_BYTES
          }).catch((mailErr) => console.error('R2 quota alert email failed:', mailErr));
        }
        const limitErr = new Error('Media storage limit reached. Uploads are temporarily paused.');
        limitErr.statusCode = 503;
        throw limitErr;
      }
    }

    const uploaded = await r2.uploadBuffer({
      key: filename,
      buffer: finalBuf,
      contentType: finalMime,
      cacheControl: 'public, max-age=31536000, immutable'
    });
    if (typeof db.incrementR2Bytes === 'function') {
      await db.incrementR2Bytes(finalBuf.length);
    }
    return { url: uploaded.url, kind, filename };
  }

  const filename = `${kind}-${Date.now()}-${Math.floor(Math.random() * 10000)}.${finalExt}`;
  if (typeof db.saveMediaBlob === 'function') {
    await db.saveMediaBlob({ filename, mimeType: finalMime, buffer: finalBuf });
  }
  const uploadsDir = process.env.VERCEL
    ? path.join('/tmp', 'spici-uploads')
    : path.join(__dirname, '..', '..', 'uploads');
  try {
    fs.mkdirSync(uploadsDir, { recursive: true });
    fs.writeFileSync(path.join(uploadsDir, filename), finalBuf);
  } catch (fsErr) {
    if (!db.isCloud) throw fsErr;
  }
  return { url: `/uploads/${filename}`, kind, filename };
}

router.post('/upload/raw', requireAuth, express.raw({ type: () => true, limit: '11mb' }), async (req, res) => {
  try {
    const buf = Buffer.isBuffer(req.body) ? req.body : null;
    if (!buf || !buf.length) {
      return res.status(400).json({ success: false, error: 'Empty media payload.' });
    }
    const meta = resolveUploadKindAndExt(req.headers['content-type'], req.headers['x-filename']);
    if (!meta) {
      return res.status(400).json({ success: false, error: 'Unsupported image or video format.' });
    }
    const saved = await persistUploadedMedia({ buf, ...meta });
    return res.status(201).json({ success: true, ...saved });
  } catch (err) {
    console.error('Raw upload media error:', err);
    if (err && err.statusCode === 503) {
      return res.status(503).json({ error: err.message });
    }
    return res.status(400).json({ success: false, error: err.message || 'Failed to upload media.' });
  }
});

function maybeMulterSingle(req, res, next) {
  if (req.is('multipart/form-data')) {
    return uploadMem.single('file')(req, res, next);
  }
  return next();
}

router.post('/upload', requireAuth, maybeMulterSingle, async (req, res) => {
  try {
    if (req.file && req.file.buffer) {
      const meta = resolveUploadKindAndExt(req.file.mimetype, req.file.originalname);
      if (!meta) {
        return res.status(400).json({ success: false, error: 'Unsupported image or video format.' });
      }
      const saved = await persistUploadedMedia({ buf: req.file.buffer, ...meta });
      return res.status(201).json({ success: true, ...saved });
    }
    const dataUrl = String(req.body.dataUrl || '').trim();
    const match = dataUrl.match(/^data:([^;,]+)(?:;[^,]*)?;base64,(.+)$/i);
    if (!match) {
      return res.status(400).json({ success: false, error: 'Invalid image or video upload format.' });
    }
    const meta = resolveUploadKindAndExt(match[1], req.body.filename);
    if (!meta) {
      return res.status(400).json({ success: false, error: 'Unsupported image or video format.' });
    }
    const buf = Buffer.from(match[2], 'base64');
    const saved = await persistUploadedMedia({ buf, ...meta });
    return res.status(201).json({ success: true, ...saved });
  } catch (err) {
    console.error('Upload media error:', err);
    if (err && err.statusCode === 503) {
      return res.status(503).json({ error: err.message });
    }
    return res.status(400).json({ success: false, error: err.message || 'Failed to upload media.' });
  }
});

function sanitizeVisualPreset(val) {
  const s = String(val || '').trim();
  return (s === 'visual:lotus' || s === 'visual:mandala' || s === 'visual:observatory') ? '' : s;
}

// ── Posts CRUD ──────────────────────────────────────────────────────────────
const recentPostViewsMap = new Map();
const POST_VIEW_DEDUP_TTL_MS = 30 * 60 * 1000;

router.post('/posts/views', async (req, res) => {
  try {
    const rawIds = Array.isArray(req.body && req.body.ids) ? req.body.ids : [];
    const viewerKey = String((req.session && req.session.userUuid) || req.ip || 'anon');
    const now = Date.now();
    if (recentPostViewsMap.size > 5000) {
      for (const [k, exp] of recentPostViewsMap.entries()) {
        if (exp <= now) recentPostViewsMap.delete(k);
      }
    }
    const freshIds = [];
    for (const rawId of rawIds.slice(0, 50)) {
      const pid = String(rawId || '').trim();
      if (!pid) continue;
      const cacheKey = `${viewerKey}:${pid}`;
      const exp = recentPostViewsMap.get(cacheKey) || 0;
      if (exp > now) continue;
      recentPostViewsMap.set(cacheKey, now + POST_VIEW_DEDUP_TTL_MS);
      freshIds.push(pid);
    }
    if (freshIds.length && typeof db.incrementPostViews === 'function') {
      await db.incrementPostViews(freshIds);
    }
    return res.json({ success: true, counted: freshIds.length });
  } catch (err) {
    console.error('Post views error:', err);
    return res.status(500).json({ success: false, error: 'Failed to record post views.' });
  }
});

router.post('/posts', requireAuth, rateLimitApi('posts_create', 20, 15 * 60 * 1000), async (req, res) => {
  try {
    const text = String(req.body.text || '').trim();
    if (!text) {
      return res.status(400).json({ success: false, error: 'Post text cannot be empty.' });
    }
    const id = 'post-' + Date.now() + '-' + crypto.randomBytes(4).toString('hex');
    const topic = String(req.body.topic || '').trim().slice(0, 32);
    const realm = deriveRealmFromTopic(topic, req.body.realm || req.body.category || 'Spirituality');
    const category = realm === 'science' ? 'Science' : 'Spirituality';
    const mood = String(req.body.mood || 'Peaceful');
    const image = sanitizeVisualPreset(req.body.image);
    const sourceUrl = String(req.body.sourceUrl || '');
    await db.createPost({
      id,
      authorId: req.currentUser.uuid,
      category,
      realm,
      mood,
      topic,
      text,
      image,
      sourceUrl,
      plainSummary: String(req.body.plainSummary || ''),
      dateKey: db.getDateKeyOffset(0),
      createdAt: 'Today • Just now'
    });
    if (!req.body.skipAiAutoReply && spiciBot.hasSpiciMention(text)) {
      const canReply = await enforcePlanQuota(req, res, 'spici_reply', 1);
      if (!canReply) return;
      const aiText = await spiciAgent.runQuickSpiciMention({
        text,
        category,
        user: req.currentUser,
        post: { id, text, category, mood, sourceUrl, image, comments: [] }
      });
      await db.addPostComment(id, {
        id: 'c-ai-' + Date.now(),
        authorId: 'spici_ai',
        text: aiText,
        time: 'Spici AI • Just now'
      }, false);
    }
    realtime.broadcast('sync', { event: 'post_created', postId: id });
    return await sendSnapshot(res, req.currentUser.uuid, { postId: id }, 201);
  } catch (err) {
    console.error('Create post error:', err);
    return res.status(500).json({ success: false, error: 'Failed to publish post.' });
  }
});

// Guest / Live @SPICI mention preview endpoint (responds only when @SPICI is tagged)
router.post('/spici/ask', async (req, res) => {
  const text = String(req.body.text || '').trim();
  const category = String(req.body.category || 'Spirituality');
  if (!text) return res.status(400).json({ success: false, error: 'Prompt text is required.' });
  if (!spiciBot.hasSpiciMention(text)) {
    return res.json({ success: true, triggered: false, reply: null });
  }
  const reply = await spiciAgent.runQuickSpiciMention({ text, category });
  return res.json({
    success: true,
    triggered: true,
    reply
  });
});

// ── Spici LangGraph AI Agent Routes (Authenticated Post-Login Agent) ─────────
router.get('/agent/bootstrap', requireAuth, async (req, res) => {
  try {
    const uid = req.currentUser.uuid;
    const [sessions, memory, vault, bots, skills, routineList, routineRuns, workspaceFiles, userConnectors, approvalList, agentLogs] = await Promise.all([
      db.getAgentSessions(uid),
      db.getUserMemories(uid),
      db.getKnowledgeVault(uid),
      roster.ensureBots(uid),
      skillsMod.ensureSkills(uid),
      routines.ensureRoutines(uid),
      db.getRoutineRuns(uid),
      workspace.listFiles(uid),
      connectors.listConnectors(uid),
      approvals.listApprovals(uid),
      typeof db.listAgentLogs === 'function' ? db.listAgentLogs(uid, 50) : Promise.resolve([])
    ]);
    return res.json({
      success: true,
      models: spiciAgent.MODEL_CATALOG,
      defaultModel: 'auto',
      sessions,
      memory,
      vault,
      bots,
      skills,
      routines: routineList,
      routineRuns,
      workspaceFiles,
      connectors: userConnectors,
      connectorCatalog: connectors.CONNECTOR_CATALOG,
      approvals: approvalList,
      agentLogs
    });
  } catch (err) {
    console.error('Agent bootstrap error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load AI agent workspace.' });
  }
});

const AGENT_RATE_WINDOW_MS = 60 * 60 * 1000;
const AGENT_RATE_MAX = 20;
const GUEST_AGENT_RATE_MAX = 15;
const DAILY_TEXT_QUOTA_MAX = 15;
const DAILY_VOICE_QUOTA_MAX = 25;
const agentRateBuckets = new Map();
const guestAgentBuckets = new Map();
const dailyTextBuckets = new Map();
const dailyVoiceBuckets = new Map();

function getDailyBucketKey(req) {
  const actor = (req.currentUser && req.currentUser.uuid) || req.ip || 'guest';
  const day = new Date().toISOString().slice(0, 10);
  return `${day}:${actor}`;
}

function checkDailyVoiceQuota(req, res) {
  pruneMapIfLarge(dailyVoiceBuckets);
  const key = getDailyBucketKey(req);
  const count = dailyVoiceBuckets.get(key) || 0;
  if (count >= DAILY_VOICE_QUOTA_MAX) {
    res.status(429).json({ error: "You've reached today's Spici AI limit. Come back tomorrow!" });
    return false;
  }
  dailyVoiceBuckets.set(key, count + 1);
  return true;
}

function checkGuestAgentRateLimit(req, res) {
  pruneMapIfLarge(guestAgentBuckets);
  const key = req.ip || 'guest';
  const now = Date.now();
  const cutoff = now - AGENT_RATE_WINDOW_MS;
  const recent = (guestAgentBuckets.get(key) || []).filter((ts) => ts > cutoff);
  if (recent.length >= GUEST_AGENT_RATE_MAX) {
    guestAgentBuckets.set(key, recent);
    res.status(429).json({ error: "Sign in to join today's conversation", requireAuth: true });
    return false;
  }
  recent.push(now);
  guestAgentBuckets.set(key, recent);
  return true;
}

function checkSpiciAgentRateLimit(req, res) {
  pruneMapIfLarge(dailyTextBuckets);
  pruneMapIfLarge(agentRateBuckets);
  const dailyKey = getDailyBucketKey(req);
  const dailyCount = dailyTextBuckets.get(dailyKey) || 0;
  if (dailyCount >= DAILY_TEXT_QUOTA_MAX) {
    res.status(429).json({ error: "You've reached today's Spici AI limit. Come back tomorrow!" });
    return false;
  }
  const key = (req.currentUser && req.currentUser.uuid) || req.ip || 'guest';
  const now = Date.now();
  const cutoff = now - AGENT_RATE_WINDOW_MS;
  const recent = (agentRateBuckets.get(key) || []).filter((ts) => ts > cutoff);
  if (recent.length >= AGENT_RATE_MAX) {
    agentRateBuckets.set(key, recent);
    res.status(429).json({ error: 'Rate limit exceeded. Max 20 @spici requests per hour.' });
    return false;
  }
  recent.push(now);
  agentRateBuckets.set(key, recent);
  dailyTextBuckets.set(dailyKey, dailyCount + 1);
  return true;
}

router.post('/agent/chat', requireAuth, async (req, res) => {
  if (!checkSpiciAgentRateLimit(req, res)) return;
  if (!(await enforcePlanQuota(req, res, 'text', 1))) return;
  try {
    const message = String(req.body.message || '').trim();
    const media = req.body.media || null;
    if (!message && !media) {
      return res.status(400).json({ success: false, error: 'Message or media is required.' });
    }
    const result = await spiciAgent.runSpiciAgent({
      user: req.currentUser,
      entitlements: req.entitlements,
      useFallbackLane: Boolean(req.quotaResult && req.quotaResult.useFallbackLane),
      sessionId: req.body.sessionId || null,
      message,
      history: Array.isArray(req.body.history) ? req.body.history : [],
      media,
      modelMode: String(req.body.modelMode || 'auto'),
      styleRule: String(req.body.styleRule || ''),
      tempMode: Boolean(req.body.tempMode),
      postContext: req.body.postContext || null,
      customApiKey: String(req.body.customApiKey || ''),
      networkProfile: req.body.networkProfile || null,
      botId: String(req.body.botId || 'coordinator'),
      skillSlug: String(req.body.skillSlug || ''),
      teamMode: Boolean(req.body.teamMode),
      approvalMode: req.body.approvalMode !== false,
      preferredLang: String(req.body.preferredLang || ''),
      voiceMode: Boolean(req.body.voiceMode)
    });
    const uid = req.currentUser.uuid;
    const [sessions, memory, vault, workspaceFiles, approvalList] = await Promise.all([
      db.getAgentSessions(uid),
      db.getUserMemories(uid),
      db.getKnowledgeVault(uid),
      workspace.listFiles(uid),
      approvals.listApprovals(uid)
    ]);
    const payload = {
      success: true,
      ...result,
      agentBadge: req.entitlements ? req.entitlements.agentBadge : null,
      sessions,
      memory,
      vault,
      workspaceFiles,
      approvals: approvalList
    };
    if (result.needsSync) {
      payload.state = await db.getFullStateSnapshot(uid);
    }
    return res.json(payload);
  } catch (err) {
    console.error('Agent chat error:', err);
    const errOut = getSpiciAiErrorResponse(err);
    return res.status(errOut.status).json({ error: errOut.error });
  }
});

router.post('/agent/chat/stream', requireAuth, async (req, res) => {
  if (!checkSpiciAgentRateLimit(req, res)) return;
  if (!(await enforcePlanQuota(req, res, 'text', 1))) return;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  const sendEvent = (event, data) => {
    try {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    } catch {}
  };

  // Prevent reverse proxies (Render / Cloudflare) or mobile carriers from closing idle SSE streams
  const streamHeartbeat = setInterval(() => {
    try {
      if (!res.writableEnded) res.write(': keepalive\n\n');
    } catch {
      clearInterval(streamHeartbeat);
    }
  }, 5000);
  req.on('close', () => clearInterval(streamHeartbeat));

  try {
    const message = String(req.body.message || '').trim();
    const media = req.body.media || null;
    if (!message && !media) {
      sendEvent('error', { error: 'Message or media is required.' });
      return res.end();
    }
    const result = await spiciAgent.runSpiciAgent({
      user: req.currentUser,
      entitlements: req.entitlements,
      useFallbackLane: Boolean(req.quotaResult && req.quotaResult.useFallbackLane),
      sessionId: req.body.sessionId || null,
      message,
      history: Array.isArray(req.body.history) ? req.body.history : [],
      media,
      modelMode: String(req.body.modelMode || 'auto'),
      styleRule: String(req.body.styleRule || ''),
      tempMode: Boolean(req.body.tempMode),
      postContext: req.body.postContext || null,
      customApiKey: String(req.body.customApiKey || ''),
      networkProfile: req.body.networkProfile || null,
      botId: String(req.body.botId || 'coordinator'),
      skillSlug: String(req.body.skillSlug || ''),
      teamMode: Boolean(req.body.teamMode),
      approvalMode: req.body.approvalMode !== false,
      preferredLang: String(req.body.preferredLang || ''),
      voiceMode: Boolean(req.body.voiceMode),
      onProgress: (ev) => sendEvent('progress', ev),
      onToken: (delta) => sendEvent('chunk', { delta })
    });
    const uid = req.currentUser.uuid;
    const [sessions, memory, vault, workspaceFiles, approvalList] = await Promise.all([
      db.getAgentSessions(uid),
      db.getUserMemories(uid),
      db.getKnowledgeVault(uid),
      workspace.listFiles(uid),
      approvals.listApprovals(uid)
    ]);
    const payload = {
      success: true,
      ...result,
      agentBadge: req.entitlements ? req.entitlements.agentBadge : null,
      sessions,
      memory,
      vault,
      workspaceFiles,
      approvals: approvalList
    };
    if (result.needsSync) {
      payload.state = await db.getFullStateSnapshot(req.currentUser.uuid);
    }
    sendEvent('done', payload);
    if (!res.writableEnded) res.end();
    return;
  } catch (err) {
    console.error('Agent stream error:', err);
    sendEvent('error', { error: getSpiciAiErrorResponse(err).error });
    if (!res.writableEnded) res.end();
    return;
  } finally {
    clearInterval(streamHeartbeat);
  }
});

router.post('/agent/guest-chat', async (req, res) => {
  if (!checkGuestAgentRateLimit(req, res)) return;
  try {
    const message = String(req.body.message || '').trim();
    const media = req.body.media || null;
    if (!message && !media) {
      return res.status(400).json({ success: false, error: 'Message or media is required.' });
    }
    const result = await spiciAgent.runSpiciAgent({
      user: null,
      sessionId: null,
      message,
      history: Array.isArray(req.body.history) ? req.body.history : [],
      media,
      modelMode: String(req.body.modelMode || 'auto'),
      styleRule: String(req.body.styleRule || ''),
      tempMode: true,
      postContext: null,
      customApiKey: String(req.body.customApiKey || ''),
      networkProfile: req.body.networkProfile || null,
      preferredLang: String(req.body.preferredLang || ''),
      voiceMode: Boolean(req.body.voiceMode)
    });
    return res.json({ success: true, ...result });
  } catch (err) {
    console.error('Agent guest chat error:', err);
    const errOut = getSpiciAiErrorResponse(err);
    return res.status(errOut.status).json({ error: errOut.error });
  }
});

// Fallback TTS audio proxy for browsers missing local Telugu / Hindi voices (e.g. desktop Chrome)
router.get('/agent/tts', async (req, res) => {
  try {
    const rawText = String(req.query.text || '').trim().slice(0, 200);
    if (!rawText) return res.status(400).end();
    const rawLang = String(req.query.lang || 'en-IN').trim();
    const locale = locales.detect(rawText, rawLang) || locales.normalize(rawLang);
    const tl = locale === 'auto' ? 'en' : (locale.startsWith('zh-') ? locale : locale.split('-')[0]);
    const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(rawText)}`;
    const upstream = await fetch(ttsUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Referer: 'https://translate.google.com/'
      },
      signal: AbortSignal.timeout(7000)
    });
    if (!upstream.ok) {
      return res.status(502).json({ success: false, error: 'TTS upstream unavailable.' });
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(buf);
  } catch (err) {
    return res.status(502).json({ success: false, error: 'TTS fetch failed.' });
  }
});

router.get('/agent/sessions', requireAuth, async (req, res) => {
  try {
    const sessions = await db.getAgentSessions(req.currentUser.uuid);
    return res.json({ success: true, sessions });
  } catch (err) {
    console.error('Get agent sessions error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load sessions.' });
  }
});

router.get('/agent/sessions/:id', requireAuth, async (req, res) => {
  try {
    const session = await db.getAgentSession(req.params.id, req.currentUser.uuid);
    if (!session) {
      return res.status(404).json({ success: false, error: 'Session not found.' });
    }
    return res.json({ success: true, session });
  } catch (err) {
    console.error('Get agent session error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load session.' });
  }
});

router.post('/agent/sessions', requireAuth, async (req, res) => {
  try {
    const id = String(req.body.id || ('bs-' + Date.now())).trim();
    const title = String(req.body.title || 'New Chat').trim().slice(0, 64) || 'New Chat';
    const messages = Array.isArray(req.body.messages)
      ? req.body.messages.filter((m) => m && m.text && !m.statusText)
      : [];
    const session = await db.saveAgentSession({
      id,
      userId: req.currentUser.uuid,
      title,
      messages,
      modelMode: String(req.body.modelMode || 'auto'),
      updatedLabel: String(req.body.updatedLabel || 'Just now')
    });
    const sessions = await db.getAgentSessions(req.currentUser.uuid);
    return res.json({ success: true, session, sessions });
  } catch (err) {
    console.error('Save agent session error:', err);
    return res.status(500).json({ success: false, error: 'Failed to save session.' });
  }
});

router.delete('/agent/sessions/:id', requireAuth, async (req, res) => {
  try {
    await db.deleteAgentSession(req.params.id, req.currentUser.uuid);
    const sessions = await db.getAgentSessions(req.currentUser.uuid);
    return res.json({ success: true, sessions });
  } catch (err) {
    console.error('Delete agent session error:', err);
    return res.status(500).json({ success: false, error: 'Failed to delete session.' });
  }
});

router.post('/agent/vault', requireAuth, async (req, res) => {
  try {
    const title = String(req.body.title || '').trim();
    const content = String(req.body.content || '').trim();
    if (!title || !content) {
      return res.status(400).json({ success: false, error: 'Title and content are required.' });
    }
    const isAdmin = plansCfg.isAdminUser(req.currentUser);
    const id = await db.addKnowledgeVaultEntry({
      ownerId: req.currentUser.uuid,
      title,
      category: String(req.body.category || 'Spirituality'),
      tags: String(req.body.tags || ''),
      content,
      source: String(req.body.source || `Vault • @${req.currentUser.username}`),
      isPublic: isAdmin || Boolean(req.body.isPublic)
    });
    realtime.broadcast('sync', { event: 'vault_updated', id });
    const vault = await db.getKnowledgeVault(req.currentUser.uuid);
    return res.status(201).json({ success: true, id, vault });
  } catch (err) {
    console.error('Add vault error:', err);
    return res.status(500).json({ success: false, error: 'Failed to add vault entry.' });
  }
});

router.delete('/agent/vault/:id', requireAuth, async (req, res) => {
  try {
    const isAdmin = plansCfg.isAdminUser(req.currentUser);
    const ok = await db.deleteKnowledgeVaultEntry(req.params.id, req.currentUser.uuid, isAdmin);
    if (!ok) return res.status(403).json({ success: false, error: 'Not authorized to remove this vault note.' });
    const vault = await db.getKnowledgeVault(req.currentUser.uuid);
    return res.json({ success: true, vault });
  } catch (err) {
    console.error('Delete vault error:', err);
    return res.status(500).json({ success: false, error: 'Failed to delete vault entry.' });
  }
});

router.delete('/agent/memory/:id', requireAuth, async (req, res) => {
  try {
    await db.deleteUserMemory(req.params.id, req.currentUser.uuid);
    const memory = await db.getUserMemories(req.currentUser.uuid);
    return res.json({ success: true, memory });
  } catch (err) {
    console.error('Delete memory error:', err);
    return res.status(500).json({ success: false, error: 'Failed to delete memory.' });
  }
});

// ── Grok-Bot Roster, Skills, Routines, Workspace, Connectors & Approvals ─────
router.get('/agent/bots', requireAuth, async (req, res) => {
  try {
    const bots = await roster.ensureBots(req.currentUser.uuid);
    return res.json({ success: true, bots });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/agent/bots', requireAuth, async (req, res) => {
  try {
    const bots = await roster.saveCustomBot(req.currentUser.uuid, req.body || {});
    return res.status(201).json({ success: true, bots });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/agent/bots/:id', requireAuth, async (req, res) => {
  try {
    const bots = await roster.deleteCustomBot(req.currentUser.uuid, req.params.id);
    return res.json({ success: true, bots });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

router.get('/agent/skills', requireAuth, async (req, res) => {
  try {
    const skills = await skillsMod.ensureSkills(req.currentUser.uuid);
    return res.json({ success: true, skills });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/agent/skills', requireAuth, async (req, res) => {
  try {
    const skills = await skillsMod.saveSkill(req.currentUser.uuid, req.body || {});
    return res.status(201).json({ success: true, skills });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

router.patch('/agent/skills/:id/toggle', requireAuth, async (req, res) => {
  try {
    const skills = await skillsMod.toggleSkill(req.currentUser.uuid, req.params.id, req.body && req.body.enabled);
    return res.json({ success: true, skills });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/agent/skills/:id', requireAuth, async (req, res) => {
  try {
    const skills = await skillsMod.deleteSkill(req.currentUser.uuid, req.params.id);
    return res.json({ success: true, skills });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

router.get('/agent/routines', requireAuth, async (req, res) => {
  try {
    const [routineList, runs] = await Promise.all([
      routines.ensureRoutines(req.currentUser.uuid),
      db.getRoutineRuns(req.currentUser.uuid)
    ]);
    return res.json({ success: true, routines: routineList, routineRuns: runs });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/agent/routines', requireAuth, async (req, res) => {
  try {
    const routineList = await routines.saveRoutine(req.currentUser.uuid, req.body || {});
    return res.status(201).json({ success: true, routines: routineList });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

router.patch('/agent/routines/:id/toggle', requireAuth, async (req, res) => {
  try {
    const routineList = await routines.toggleRoutine(req.currentUser.uuid, req.params.id, req.body && req.body.enabled);
    return res.json({ success: true, routines: routineList });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

router.post('/agent/routines/:id/run', requireAuth, async (req, res) => {
  try {
    const runResult = await routines.runRoutineNow(req.currentUser.uuid, req.params.id);
    const [routineList, routineRuns, workspaceFiles] = await Promise.all([
      routines.ensureRoutines(req.currentUser.uuid),
      db.getRoutineRuns(req.currentUser.uuid),
      workspace.listFiles(req.currentUser.uuid)
    ]);
    return res.json({ success: true, runResult, routines: routineList, routineRuns, workspaceFiles });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/agent/routines/:id', requireAuth, async (req, res) => {
  try {
    await db.deleteAgentRoutine(req.params.id, req.currentUser.uuid);
    const routineList = await routines.ensureRoutines(req.currentUser.uuid);
    return res.json({ success: true, routines: routineList });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

router.get('/agent/workspace', requireAuth, async (req, res) => {
  try {
    const workspaceFiles = await workspace.listFiles(req.currentUser.uuid);
    return res.json({ success: true, workspaceFiles });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/agent/workspace/file', requireAuth, async (req, res) => {
  try {
    const file = await workspace.readFile(req.currentUser.uuid, String(req.query.path || ''));
    return res.json({ success: true, ...file });
  } catch (err) {
    return res.status(404).json({ success: false, error: err.message });
  }
});

router.get('/agent/workspace/download', requireAuth, async (req, res) => {
  try {
    const file = await workspace.readFile(req.currentUser.uuid, String(req.query.path || ''));
    const baseName = String(file.filePath || 'document.md').split('/').pop() || 'document.md';
    res.setHeader('Content-Disposition', `attachment; filename="${baseName.replace(/"/g, '')}"`);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.send(file.content);
  } catch (err) {
    return res.status(404).json({ success: false, error: err.message });
  }
});

router.post('/agent/workspace', requireAuth, async (req, res) => {
  try {
    const resWrite = await workspace.writeFile(req.currentUser.uuid, {
      filePath: req.body && req.body.filePath,
      content: req.body && req.body.content,
      projectId: (req.body && req.body.projectId) || '',
      summary: (req.body && req.body.summary) || '',
      updatedByBot: 'user'
    });
    return res.status(201).json({ success: true, ...resWrite, workspaceFiles: resWrite.files });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/agent/workspace/file', requireAuth, async (req, res) => {
  try {
    const workspaceFiles = await workspace.deleteFile(req.currentUser.uuid, String(req.query.path || (req.body && req.body.filePath) || ''));
    return res.json({ success: true, workspaceFiles });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

router.get('/agent/connectors', requireAuth, async (req, res) => {
  try {
    const list = await connectors.listConnectors(req.currentUser.uuid);
    return res.json({ success: true, connectors: list, catalog: connectors.CONNECTOR_CATALOG });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/agent/connectors', requireAuth, async (req, res) => {
  try {
    const list = await connectors.saveConnector(req.currentUser.uuid, req.body || {});
    return res.status(201).json({ success: true, connectors: list });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

router.post('/agent/connectors/:connectorId/discover', requireAuth, async (req, res) => {
  try {
    const data = await connectors.discoverConnectorTools(req.currentUser.uuid, req.params.connectorId);
    return res.json({ success: true, ...data });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/agent/connectors/:connectorId', requireAuth, async (req, res) => {
  try {
    const list = await connectors.removeConnector(req.currentUser.uuid, req.params.connectorId);
    return res.json({ success: true, connectors: list });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

router.get('/agent/logs', requireAuth, async (req, res) => {
  try {
    const logs = typeof db.listAgentLogs === 'function'
      ? await db.listAgentLogs(req.currentUser.uuid, req.query.limit || 50)
      : [];
    return res.json({ success: true, logs });
  } catch (err) {
    console.error('Get agent logs error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load agent activity logs.' });
  }
});

router.get('/agent/approvals', requireAuth, async (req, res) => {
  try {
    const list = await approvals.listApprovals(req.currentUser.uuid);
    return res.json({ success: true, approvals: list });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/agent/approvals/:id/approve', requireAuth, async (req, res) => {
  try {
    const out = await approvals.approveAndExecute(req.currentUser.uuid, req.params.id, (req.body && req.body.note) || '');
    const list = await approvals.listApprovals(req.currentUser.uuid);
    const payload = { success: true, ...out, approvals: list };
    if (out.needsSync) {
      payload.state = await db.getFullStateSnapshot(req.currentUser.uuid);
    }
    return res.json(payload);
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

router.post('/agent/approvals/:id/reject', requireAuth, async (req, res) => {
  try {
    const item = await approvals.rejectApproval(req.currentUser.uuid, req.params.id, (req.body && req.body.note) || '');
    const list = await approvals.listApprovals(req.currentUser.uuid);
    return res.json({ success: true, approval: item, approvals: list });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

// ── Private Document Upload & Retrieval (PDF, TXT, DOCX, MD) ────────────────
router.get('/documents', requireAuth, async (req, res) => {
  try {
    const documents = await db.listUserDocuments(req.currentUser.uuid);
    return res.json({ success: true, documents });
  } catch (err) {
    console.error('List documents error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load documents.' });
  }
});

router.post('/documents/upload', requireAuth, maybeMulterSingle, async (req, res) => {
  if (!(await enforcePlanQuota(req, res, 'document', 1))) return;
  try {
    let buffer = null;
    let filename = '';
    let mimeType = '';
    let title = '';

    if (req.file && req.file.buffer) {
      buffer = req.file.buffer;
      filename = req.file.originalname || 'document.txt';
      mimeType = req.file.mimetype || 'application/octet-stream';
      title = (req.body && req.body.title) || filename;
    } else if (req.body && (req.body.base64 || req.body.content !== undefined)) {
      filename = String(req.body.filename || 'note.txt').trim();
      mimeType = String(req.body.mimeType || 'text/plain').trim();
      title = String(req.body.title || filename).trim();
      buffer = req.body.base64
        ? Buffer.from(String(req.body.base64).replace(/^data:[^;]+;base64,/i, ''), 'base64')
        : Buffer.from(String(req.body.content || ''), 'utf8');
    } else {
      return res.status(400).json({ success: false, error: 'Document file or content is required.' });
    }

    const saved = await documentStore.storePrivateDocument({
      userId: req.currentUser.uuid,
      filename,
      mimeType,
      buffer,
      title
    });
    const documents = await db.listUserDocuments(req.currentUser.uuid);
    return res.status(201).json({ success: true, document: saved, documents });
  } catch (err) {
    console.error('Upload document error:', err.message);
    return res.status(err.statusCode || 400).json({ success: false, error: err.message || 'Failed to upload document.' });
  }
});

router.post('/documents/query', requireAuth, async (req, res) => {
  try {
    const queryText = String((req.body && req.body.query) || '').trim();
    if (!queryText || queryText.length > 2000) {
      return res.status(400).json({ success: false, error: 'A valid query (1-2000 chars) is required.' });
    }
    const { promptBlock, citations } = await documentStore.retrieveUntrustedDocumentContext(req.currentUser.uuid, queryText, 5);
    if (!citations.length) {
      return res.json({
        success: true,
        reply: 'No matching sections were found in your private documents.',
        citations: []
      });
    }
    if (req.body && req.body.chunksOnly) {
      return res.json({ success: true, citations });
    }
    const aiRes = await spiciAgent.runSpiciAgent({
      user: req.currentUser,
      message: `Answer this question strictly using my uploaded private documents and cite filename and section: ${queryText}`,
      tempMode: true
    });
    return res.json({
      success: true,
      reply: aiRes.reply,
      citations: aiRes.citations && aiRes.citations.length ? aiRes.citations : citations,
      sources: aiRes.sources || citations.map((c) => c.title)
    });
  } catch (err) {
    console.error('Query documents error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to query documents.' });
  }
});

router.delete('/documents/:id', requireAuth, async (req, res) => {
  try {
    const deleted = await db.deleteUserDocument(req.params.id, req.currentUser.uuid);
    if (!deleted) {
      return res.status(404).json({ success: false, error: 'Document not found.' });
    }
    if (deleted.storage_url && r2.isConfigured()) {
      const freedBytes = await r2.deleteByUrl(deleted.storage_url).catch(() => 0);
      if (freedBytes > 0 && typeof db.decrementR2Bytes === 'function') {
        await db.decrementR2Bytes(freedBytes).catch(() => {});
      }
    }
    const documents = await db.listUserDocuments(req.currentUser.uuid);
    return res.json({ success: true, documents });
  } catch (err) {
    console.error('Delete document error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to delete document.' });
  }
});

router.post('/posts/:id/ask-spici', requireAuth, async (req, res) => {
  try {
    const snap = await db.getFullStateSnapshot(req.currentUser.uuid);
    const post = (snap.posts || []).find((p) => p.id === req.params.id);
    if (!post) return res.status(404).json({ success: false, error: 'Post not found.' });
    const promptText = String(req.body.prompt || post.text || '').trim();
    const aiText = await spiciAgent.runQuickSpiciMention({
      text: promptText,
      category: post.category,
      user: req.currentUser,
      post
    });
    const comments = await db.addPostComment(post.id, {
      id: 'c-ai-' + Date.now(),
      authorId: 'spici_ai',
      text: aiText,
      time: 'Spici AI • Just now'
    }, false);
    realtime.broadcast('sync', { event: 'post_commented', postId: post.id });
    return await sendSnapshot(res, req.currentUser.uuid, { comments }, 201);
  } catch (err) {
    console.error('Post Ask Spici error:', err);
    return res.status(500).json({ success: false, error: 'Failed to generate Spici reply.' });
  }
});

router.post('/posts/:id/archive', requireAuth, async (req, res) => {
  try {
    const result = await db.toggleArchivePost(req.params.id, req.currentUser.uuid);
    if (!result) {
      return res.status(403).json({ success: false, error: 'Not authorized to archive this post.' });
    }
    realtime.broadcast('sync', { event: 'post_archived', postId: req.params.id, archived: result.archived });
    return await sendSnapshot(res, req.currentUser.uuid, result);
  } catch (err) {
    console.error('Archive post error:', err);
    return res.status(500).json({ success: false, error: 'Failed to archive post.' });
  }
});

router.post('/posts/:id/pin', requireAuth, async (req, res) => {
  try {
    const result = await db.togglePinPost(req.params.id, req.currentUser.uuid);
    if (result.error) {
      return res.status(result.status || 400).json({ error: result.error });
    }
    realtime.broadcast('sync', { event: 'post_pinned', postId: req.params.id, pinned: result.pinned });
    return await sendSnapshot(res, req.currentUser.uuid, { pinned: result.pinned, pinnedAt: result.pinnedAt });
  } catch (err) {
    console.error('Pin post error:', err);
    return res.status(500).json({ success: false, error: 'Failed to update pin status.' });
  }
});

router.put('/posts/:id', requireAuth, async (req, res) => {
  try {
    const text = String(req.body.text || '').trim();
    if (!text) {
      return res.status(400).json({ success: false, error: 'Post text cannot be empty.' });
    }
    const ok = await db.updatePost(req.params.id, req.currentUser.uuid, {
      text,
      sourceUrl: String(req.body.sourceUrl || '')
    });
    if (!ok) {
      return res.status(403).json({ success: false, error: 'Not authorized to edit this post.' });
    }
    realtime.broadcast('sync', { event: 'post_updated', postId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid);
  } catch (err) {
    console.error('Update post error:', err);
    return res.status(500).json({ success: false, error: 'Failed to update post.' });
  }
});

router.delete('/posts/:id', requireAuth, async (req, res) => {
  try {
    const isAdmin = plansCfg.isAdminUser(req.currentUser);
    const ok = await db.deletePost(req.params.id, req.currentUser.uuid, isAdmin);
    if (!ok) {
      return res.status(403).json({ success: false, error: 'Not authorized to delete this post.' });
    }
    realtime.broadcast('sync', { event: 'post_deleted', postId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid);
  } catch (err) {
    console.error('Delete post error:', err);
    return res.status(500).json({ success: false, error: 'Failed to delete post.' });
  }
});

router.post('/posts/:id/react', requireAuth, async (req, res) => {
  try {
    const reactType = String(req.body.type || 'resonates');
    if (!['resonates', 'insightful', 'curious'].includes(reactType)) {
      return res.status(400).json({ success: false, error: 'Invalid reaction type.' });
    }
    const reactions = await db.reactPost(req.params.id, req.currentUser.uuid, reactType);
    if (!reactions) return res.status(404).json({ success: false, error: 'Post not found.' });
    realtime.broadcast('sync', { event: 'post_reacted', postId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid, { reactions });
  } catch (err) {
    console.error('React post error:', err);
    return res.status(500).json({ success: false, error: 'Failed to react to post.' });
  }
});

router.post('/posts/:id/save', requireAuth, async (req, res) => {
  try {
    const saved = await db.savePost(req.params.id, req.currentUser.uuid);
    if (saved === null) return res.status(404).json({ success: false, error: 'Post not found.' });
    realtime.broadcast('sync', { event: 'post_saved', postId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid, { saved });
  } catch (err) {
    console.error('Save post error:', err);
    return res.status(500).json({ success: false, error: 'Failed to save post.' });
  }
});

router.post('/posts/:id/repost', requireAuth, async (req, res) => {
  try {
    const result = await db.repostPost(req.params.id, req.currentUser.uuid);
    if (!result) return res.status(404).json({ success: false, error: 'Post not found.' });
    realtime.broadcast('sync', { event: 'post_reposted', postId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid, result);
  } catch (err) {
    console.error('Repost post error:', err);
    return res.status(500).json({ success: false, error: 'Failed to repost.' });
  }
});

router.post('/posts/:id/comment', requireAuth, rateLimitApi('post_comment', 30, 15 * 60 * 1000), async (req, res) => {
  try {
    const text = String(req.body.text || '').trim();
    if (!text) return res.status(400).json({ success: false, error: 'Comment text is required.' });
    const isAdmin = plansCfg.isAdminUser(req.currentUser);
    const asAi = isAdmin && Boolean(req.body.asAi);
    const comment = {
      id: 'c-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      authorId: asAi ? 'spici_ai' : req.currentUser.uuid,
      text,
      time: asAi ? 'Spici AI • Just now' : 'Just now',
      createdTs: Date.now(),
      likes: [],
      replies: []
    };
    const comments = await db.addPostComment(req.params.id, comment, !asAi);
    if (!comments) return res.status(404).json({ success: false, error: 'Post not found.' });
    realtime.broadcast('sync', { event: 'post_commented', postId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid, { comments }, 201);
  } catch (err) {
    console.error('Comment post error:', err);
    return res.status(500).json({ success: false, error: 'Failed to add comment.' });
  }
});

router.post('/posts/:id/comments/:commentId/like', requireAuth, async (req, res) => {
  try {
    const replyId = String((req.body && req.body.replyId) || '').trim();
    const comments = await db.likePostComment(req.params.id, req.params.commentId, req.currentUser.uuid, replyId);
    if (!comments) return res.status(404).json({ success: false, error: 'Comment not found.' });
    realtime.broadcast('sync', { event: 'post_comment_liked', postId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid, { comments });
  } catch (err) {
    console.error('Like post comment error:', err);
    return res.status(500).json({ success: false, error: 'Failed to like comment.' });
  }
});

router.post('/posts/:id/comments/:commentId/reply', requireAuth, rateLimitApi('post_reply', 30, 15 * 60 * 1000), async (req, res) => {
  try {
    const text = String((req.body && req.body.text) || '').trim();
    if (!text) return res.status(400).json({ success: false, error: 'Reply text is required.' });
    const reply = {
      id: 'cr-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      authorId: req.currentUser.uuid,
      text,
      replyToUsername: String((req.body && req.body.replyToUsername) || '').trim(),
      time: 'Just now',
      createdTs: Date.now(),
      likes: []
    };
    const comments = await db.replyPostComment(req.params.id, req.params.commentId, reply);
    if (!comments) return res.status(404).json({ success: false, error: 'Comment not found.' });
    realtime.broadcast('sync', { event: 'post_comment_replied', postId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid, { comments }, 201);
  } catch (err) {
    console.error('Reply post comment error:', err);
    return res.status(500).json({ success: false, error: 'Failed to reply to comment.' });
  }
});

router.delete('/posts/:id/comments/:commentId', requireAuth, async (req, res) => {
  try {
    const isAdmin = plansCfg.isAdminUser(req.currentUser);
    const replyId = String((req.query && req.query.replyId) || (req.body && req.body.replyId) || '').trim();
    const result = await db.deletePostComment(req.params.id, req.params.commentId, req.currentUser.uuid, isAdmin, replyId);
    if (result.status === 'not_found') return res.status(404).json({ success: false, error: 'Comment not found.' });
    if (result.status === 'forbidden') return res.status(403).json({ success: false, error: 'You can only delete your own comments.' });
    realtime.broadcast('sync', { event: 'post_comment_deleted', postId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid, { comments: result.comments });
  } catch (err) {
    console.error('Delete post comment error:', err);
    return res.status(500).json({ success: false, error: 'Failed to delete comment.' });
  }
});

router.post('/posts/:id/report', requireAuth, rateLimitApi('post_report', 15, 15 * 60 * 1000), async (req, res) => {
  try {
    await db.reportPost(req.params.id, req.currentUser.uuid);
    realtime.broadcast('sync', { event: 'post_reported', postId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid);
  } catch (err) {
    console.error('Report post error:', err);
    return res.status(500).json({ success: false, error: 'Failed to report post.' });
  }
});

// ── Drafts ──────────────────────────────────────────────────────────────────
router.post('/drafts', requireAuth, async (req, res) => {
  try {
    const text = String(req.body.text || '').trim();
    if (!text) return res.status(400).json({ success: false, error: 'Draft text is required.' });
    const id = 'draft-' + Date.now();
    await db.createDraft({
      id,
      authorId: req.currentUser.uuid,
      category: String(req.body.category || 'Spirituality'),
      mood: String(req.body.mood || 'Peaceful'),
      text,
      updatedAt: 'Just now'
    });
    realtime.broadcast('sync', { event: 'draft_saved', draftId: id });
    return await sendSnapshot(res, req.currentUser.uuid, { draftId: id }, 201);
  } catch (err) {
    console.error('Create draft error:', err);
    return res.status(500).json({ success: false, error: 'Failed to save draft.' });
  }
});

router.delete('/drafts/:id', requireAuth, async (req, res) => {
  try {
    await db.deleteDraft(req.params.id, req.currentUser.uuid);
    realtime.broadcast('sync', { event: 'draft_deleted', draftId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid);
  } catch (err) {
    console.error('Delete draft error:', err);
    return res.status(500).json({ success: false, error: 'Failed to delete draft.' });
  }
});

router.post('/drafts/:id/publish', requireAuth, async (req, res) => {
  try {
    const postId = await db.publishDraft(req.params.id, req.currentUser.uuid);
    if (!postId) return res.status(404).json({ success: false, error: 'Draft not found.' });
    realtime.broadcast('sync', { event: 'draft_published', postId });
    return await sendSnapshot(res, req.currentUser.uuid, { postId });
  } catch (err) {
    console.error('Publish draft error:', err);
    return res.status(500).json({ success: false, error: 'Failed to publish draft.' });
  }
});

// ── Reels ───────────────────────────────────────────────────────────────────
router.post('/reels', requireAuth, async (req, res) => {
  try {
    const title = String(req.body.title || '').trim();
    const caption = String(req.body.caption || '').trim();
    const videoUrl = String(req.body.videoUrl || '').trim();
    if (!title || !caption) return res.status(400).json({ success: false, error: 'Title and caption are required.' });
    if (!videoUrl) return res.status(400).json({ success: false, error: 'Please select a video file to publish a Reel.' });
    const id = 'reel-' + Date.now();
    await db.createReel({
      id,
      authorId: req.currentUser.uuid,
      realm: String(req.body.realm || 'Spirituality'),
      mode: 'video',
      title,
      caption,
      credit: String(req.body.credit || ''),
      image: sanitizeVisualPreset(req.body.image),
      videoUrl
    });
    realtime.broadcast('sync', { event: 'reel_created', reelId: id });
    return await sendSnapshot(res, req.currentUser.uuid, { reelId: id }, 201);
  } catch (err) {
    console.error('Create reel error:', err);
    return res.status(500).json({ success: false, error: 'Failed to create reel.' });
  }
});

router.put('/reels/:id', requireAuth, async (req, res) => {
  try {
    const title = String(req.body.title || '').trim();
    const caption = String(req.body.caption || '').trim();
    if (!title || !caption) return res.status(400).json({ success: false, error: 'Title and caption are required.' });
    const ok = await db.updateReel(req.params.id, req.currentUser.uuid, {
      title,
      caption,
      realm: String(req.body.realm || 'Spirituality'),
      credit: String(req.body.credit || '')
    });
    if (!ok) return res.status(403).json({ success: false, error: 'Not authorized to edit this reel.' });
    realtime.broadcast('sync', { event: 'reel_updated', reelId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid);
  } catch (err) {
    console.error('Update reel error:', err);
    return res.status(500).json({ success: false, error: 'Failed to update reel.' });
  }
});

router.delete('/reels/:id', requireAuth, async (req, res) => {
  try {
    const isAdmin = plansCfg.isAdminUser(req.currentUser);
    const ok = await db.deleteReel(req.params.id, req.currentUser.uuid, isAdmin);
    if (!ok) return res.status(403).json({ success: false, error: 'Not authorized to delete this reel.' });
    realtime.broadcast('sync', { event: 'reel_deleted', reelId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid);
  } catch (err) {
    console.error('Delete reel error:', err);
    return res.status(500).json({ success: false, error: 'Failed to delete reel.' });
  }
});

router.post('/reels/:id/like', requireAuth, async (req, res) => {
  try {
    const likes = await db.likeReel(req.params.id, req.currentUser.uuid);
    if (!likes) return res.status(404).json({ success: false, error: 'Reel not found.' });
    realtime.broadcast('sync', { event: 'reel_liked', reelId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid);
  } catch (err) {
    console.error('Like reel error:', err);
    return res.status(500).json({ success: false, error: 'Failed to like reel.' });
  }
});

router.post('/reels/:id/save', requireAuth, async (req, res) => {
  try {
    const saved = await db.saveReel(req.params.id, req.currentUser.uuid);
    if (saved === null) return res.status(404).json({ success: false, error: 'Reel not found.' });
    realtime.broadcast('sync', { event: 'reel_saved', reelId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid, { saved });
  } catch (err) {
    console.error('Save reel error:', err);
    return res.status(500).json({ success: false, error: 'Failed to save reel.' });
  }
});

router.post('/reels/:id/repost', requireAuth, async (req, res) => {
  try {
    const result = await db.repostReel(req.params.id, req.currentUser.uuid);
    if (!result) return res.status(404).json({ success: false, error: 'Reel not found.' });
    realtime.broadcast('sync', { event: 'reel_reposted', reelId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid, result);
  } catch (err) {
    console.error('Repost reel error:', err);
    return res.status(500).json({ success: false, error: 'Failed to repost reel.' });
  }
});

router.post('/reels/:id/pin', requireAuth, async (req, res) => {
  try {
    const result = await db.togglePinReel(req.params.id, req.currentUser.uuid);
    if (result.error) {
      return res.status(result.status || 400).json({ error: result.error });
    }
    realtime.broadcast('sync', { event: 'reel_pinned', reelId: req.params.id, pinned: result.pinned });
    return await sendSnapshot(res, req.currentUser.uuid, { pinned: result.pinned, pinnedAt: result.pinnedAt });
  } catch (err) {
    console.error('Pin reel error:', err);
    return res.status(500).json({ success: false, error: 'Failed to update pin status.' });
  }
});

router.post('/reels/:id/comment', requireAuth, async (req, res) => {
  try {
    const text = String(req.body.text || '').trim();
    if (!text) return res.status(400).json({ success: false, error: 'Comment text is required.' });
    const comments = await db.commentReel(req.params.id, {
      id: 'rc-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      authorId: req.currentUser.uuid,
      text,
      time: 'Just now',
      createdTs: Date.now(),
      likes: [],
      replies: []
    });
    if (!comments) return res.status(404).json({ success: false, error: 'Reel not found.' });
    realtime.broadcast('sync', { event: 'reel_commented', reelId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid, { comments }, 201);
  } catch (err) {
    console.error('Comment reel error:', err);
    return res.status(500).json({ success: false, error: 'Failed to add reel comment.' });
  }
});

router.post('/reels/:id/comments/:commentId/like', requireAuth, async (req, res) => {
  try {
    const replyId = String((req.body && req.body.replyId) || '').trim();
    const comments = await db.likeReelComment(req.params.id, req.params.commentId, req.currentUser.uuid, replyId);
    if (!comments) return res.status(404).json({ success: false, error: 'Comment not found.' });
    realtime.broadcast('sync', { event: 'reel_comment_liked', reelId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid, { comments });
  } catch (err) {
    console.error('Like reel comment error:', err);
    return res.status(500).json({ success: false, error: 'Failed to like comment.' });
  }
});

router.post('/reels/:id/comments/:commentId/reply', requireAuth, async (req, res) => {
  try {
    const text = String((req.body && req.body.text) || '').trim();
    if (!text) return res.status(400).json({ success: false, error: 'Reply text is required.' });
    const reply = {
      id: 'rcr-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      authorId: req.currentUser.uuid,
      text,
      replyToUsername: String((req.body && req.body.replyToUsername) || '').trim(),
      time: 'Just now',
      createdTs: Date.now(),
      likes: []
    };
    const comments = await db.replyReelComment(req.params.id, req.params.commentId, reply);
    if (!comments) return res.status(404).json({ success: false, error: 'Comment not found.' });
    realtime.broadcast('sync', { event: 'reel_comment_replied', reelId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid, { comments }, 201);
  } catch (err) {
    console.error('Reply reel comment error:', err);
    return res.status(500).json({ success: false, error: 'Failed to reply to comment.' });
  }
});

router.delete('/reels/:id/comments/:commentId', requireAuth, async (req, res) => {
  try {
    const isAdmin = plansCfg.isAdminUser(req.currentUser);
    const replyId = String((req.query && req.query.replyId) || (req.body && req.body.replyId) || '').trim();
    const result = await db.deleteReelComment(req.params.id, req.params.commentId, req.currentUser.uuid, isAdmin, replyId);
    if (result.status === 'not_found') return res.status(404).json({ success: false, error: 'Comment not found.' });
    if (result.status === 'forbidden') return res.status(403).json({ success: false, error: 'You can only delete your own comments.' });
    realtime.broadcast('sync', { event: 'reel_comment_deleted', reelId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid, { comments: result.comments });
  } catch (err) {
    console.error('Delete reel comment error:', err);
    return res.status(500).json({ success: false, error: 'Failed to delete reel comment.' });
  }
});

// ── Stories & Highlights ────────────────────────────────────────────────────
router.post('/stories', requireAuth, async (req, res) => {
  try {
    const text = String(req.body.text || '').trim();
    if (!text) return res.status(400).json({ success: false, error: 'Story text is required.' });
    const id = 'st-' + Date.now();
    await db.createStory({
      id,
      userId: req.currentUser.uuid,
      tag: String(req.body.tag || 'Spirituality'),
      text,
      image: sanitizeVisualPreset(req.body.image),
      time: 'Just now'
    });
    realtime.broadcast('sync', { event: 'story_created', storyId: id });
    return await sendSnapshot(res, req.currentUser.uuid, { storyId: id }, 201);
  } catch (err) {
    console.error('Create story error:', err);
    return res.status(500).json({ success: false, error: 'Failed to post story.' });
  }
});

router.delete('/stories/:id', requireAuth, async (req, res) => {
  try {
    const isAdmin = plansCfg.isAdminUser(req.currentUser);
    const ok = await db.deleteStory(req.params.id, req.currentUser.uuid, isAdmin);
    if (!ok) return res.status(403).json({ success: false, error: 'You can only delete your own story.' });
    realtime.broadcast('sync', { event: 'story_deleted', storyId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid);
  } catch (err) {
    console.error('Delete story error:', err);
    return res.status(500).json({ success: false, error: 'Failed to delete story.' });
  }
});

router.post('/stories/:id/comment', requireAuth, async (req, res) => {
  try {
    const text = String(req.body.text || '').trim();
    if (!text) return res.status(400).json({ success: false, error: 'Comment text is required.' });
    const comments = await db.commentStory(req.params.id, {
      id: 'sc-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      authorId: req.currentUser.uuid,
      text,
      time: 'Just now'
    });
    if (!comments) return res.status(404).json({ success: false, error: 'Story not found.' });
    realtime.broadcast('sync', { event: 'story_commented', storyId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid, { comments }, 201);
  } catch (err) {
    console.error('Comment story error:', err);
    return res.status(500).json({ success: false, error: 'Failed to add story comment.' });
  }
});

router.delete('/stories/:id/comments/:commentId', requireAuth, async (req, res) => {
  try {
    const isAdmin = plansCfg.isAdminUser(req.currentUser);
    const result = await db.deleteStoryComment(req.params.id, req.params.commentId, req.currentUser.uuid, isAdmin);
    if (result.status === 'not_found') return res.status(404).json({ success: false, error: 'Comment not found.' });
    if (result.status === 'forbidden') return res.status(403).json({ success: false, error: 'You can only delete your own comments.' });
    realtime.broadcast('sync', { event: 'story_comment_deleted', storyId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid, { comments: result.comments });
  } catch (err) {
    console.error('Delete story comment error:', err);
    return res.status(500).json({ success: false, error: 'Failed to delete story comment.' });
  }
});

router.post('/highlights', requireAuth, async (req, res) => {
  try {
    const title = String(req.body.title || '').trim();
    const text = String(req.body.text || '').trim();
    if (!title || !text) return res.status(400).json({ success: false, error: 'Title and text are required.' });
    const id = 'hl-' + Date.now();
    await db.createHighlight({
      id,
      userId: req.currentUser.uuid,
      title,
      tag: String(req.body.tag || 'Highlight'),
      text,
      image: sanitizeVisualPreset(req.body.image)
    });
    realtime.broadcast('sync', { event: 'highlight_created', highlightId: id });
    return await sendSnapshot(res, req.currentUser.uuid, { highlightId: id }, 201);
  } catch (err) {
    console.error('Create highlight error:', err);
    return res.status(500).json({ success: false, error: 'Failed to create highlight.' });
  }
});

router.delete('/highlights/:id', requireAuth, async (req, res) => {
  try {
    const isAdmin = plansCfg.isAdminUser(req.currentUser);
    const ok = await db.deleteHighlight(req.params.id, req.currentUser.uuid, isAdmin);
    if (!ok) return res.status(403).json({ success: false, error: 'You can only delete your own highlight.' });
    realtime.broadcast('sync', { event: 'highlight_deleted', highlightId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid);
  } catch (err) {
    console.error('Delete highlight error:', err);
    return res.status(500).json({ success: false, error: 'Failed to delete highlight.' });
  }
});

router.post('/highlights/:id/comment', requireAuth, async (req, res) => {
  try {
    const text = String(req.body.text || '').trim();
    if (!text) return res.status(400).json({ success: false, error: 'Comment text is required.' });
    const comments = await db.commentHighlight(req.params.id, {
      id: 'hc-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      authorId: req.currentUser.uuid,
      text,
      time: 'Just now'
    });
    if (!comments) return res.status(404).json({ success: false, error: 'Highlight not found.' });
    realtime.broadcast('sync', { event: 'highlight_commented', highlightId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid, { comments }, 201);
  } catch (err) {
    console.error('Comment highlight error:', err);
    return res.status(500).json({ success: false, error: 'Failed to add highlight comment.' });
  }
});

router.delete('/highlights/:id/comments/:commentId', requireAuth, async (req, res) => {
  try {
    const isAdmin = plansCfg.isAdminUser(req.currentUser);
    const result = await db.deleteHighlightComment(req.params.id, req.params.commentId, req.currentUser.uuid, isAdmin);
    if (result.status === 'not_found') return res.status(404).json({ success: false, error: 'Comment not found.' });
    if (result.status === 'forbidden') return res.status(403).json({ success: false, error: 'You can only delete your own comments.' });
    realtime.broadcast('sync', { event: 'highlight_comment_deleted', highlightId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid, { comments: result.comments });
  } catch (err) {
    console.error('Delete highlight comment error:', err);
    return res.status(500).json({ success: false, error: 'Failed to delete highlight comment.' });
  }
});

// ── Follow, Notifications & Mutual DMs ──────────────────────────────────────
router.post('/users/:id/follow', requireAuth, async (req, res) => {
  try {
    const result = await db.toggleFollow(req.currentUser.uuid, req.params.id);
    if (!result) return res.status(400).json({ success: false, error: 'Could not update follow status.' });
    realtime.broadcast('sync', { event: 'follow_toggled', target: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid, result);
  } catch (err) {
    console.error('Toggle follow error:', err);
    return res.status(500).json({ success: false, error: 'Failed to update follow status.' });
  }
});

router.get('/notifications', requireAuth, async (req, res) => {
  try {
    const notifications = await db.getNotifications(req.currentUser.uuid, 30);
    return res.json({ success: true, notifications });
  } catch (err) {
    console.error('Get notifications error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load notifications.' });
  }
});

router.post('/notifications/read', requireAuth, async (req, res) => {
  try {
    await db.markNotificationsRead(req.currentUser.uuid);
    realtime.broadcast('sync', { event: 'notifications_read', uuid: req.currentUser.uuid });
    return await sendSnapshot(res, req.currentUser.uuid);
  } catch (err) {
    console.error('Mark notifications error:', err);
    return res.status(500).json({ success: false, error: 'Failed to mark notifications read.' });
  }
});

const dmFiles = require('./dmFiles');
router.get('/dms/files/:peer/:id', requireAuth, dmFiles.download(db));
router.post('/dms', requireAuth, rateLimitApi('dm_send', 40, 15 * 60 * 1000), dmFiles.receive, async (req, res) => {
  try {
    const peerId = String(req.body.peerId || '').trim();
    const text = String(req.body.text || '').trim();
    if (!peerId || (!text && !req.file) || text.startsWith(dmFiles.prefix)) return res.status(400).json({ success: false, error: 'Invalid recipient or message.' });
    if (peerId === req.currentUser.uuid) return res.status(400).json({ success: false, error: 'Cannot send a DM to yourself.' });
    if (text.length > 4000) return res.status(400).json({ success: false, error: 'Message text is too long (max 4000 chars).' });
    const peer = await db.findByUuid(peerId);
    if (!peer || !peer.is_active) return res.status(404).json({ success: false, error: 'Recipient not found.' });
    const key = [req.currentUser.uuid, peerId].sort().join('::');
    const timeLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const message = req.file ? await dmFiles.prepare(req.file, req.currentUser.uuid, peerId, text) : text;
    if (!message) return res.status(400).json({ success: false, error: 'Choose a valid JPEG, PNG, WebP, PDF or TXT file.' });
    await db.sendDm(key, req.currentUser.uuid, message, timeLabel, req.file);
    realtime.broadcast('sync', { event: 'dm_sent' });
    return await sendSnapshot(res, req.currentUser.uuid, {}, 201);
  } catch (err) {
    console.error('Send DM error:', err);
    return res.status(500).json({ success: false, error: 'Failed to send message.' });
  }
});

// ── Queries, Blogs, Newsletter & Admin ──────────────────────────────────────
router.post('/queries', rateLimitApi('queries', 10, 15 * 60 * 1000), async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim();
    const topic = String(req.body.topic || 'General').trim();
    const message = String(req.body.message || '').trim();
    if (!name || !email || !message) {
      return res.status(400).json({ success: false, error: 'Name, email, and message are required.' });
    }
    const id = 'q-' + Date.now();
    await db.createQuery({
      id,
      name,
      email,
      topic,
      message,
      createdAt: new Date().toLocaleDateString('en-IN')
    });
    realtime.broadcast('sync', { event: 'query_created', queryId: id });
    return await sendSnapshot(res, (req.session && req.session.userUuid) || null, { queryId: id }, 201);
  } catch (err) {
    console.error('Create query error:', err);
    return res.status(500).json({ success: false, error: 'Failed to submit query.' });
  }
});

router.post('/queries/:id/answer', requireAdmin, async (req, res) => {
  try {
    const answer = String(req.body.answer || '').trim();
    if (!answer) return res.status(400).json({ success: false, error: 'Answer text is required.' });
    const ok = await db.answerQuery(req.params.id, answer, new Date().toLocaleDateString('en-IN'));
    if (!ok) return res.status(404).json({ success: false, error: 'Query not found.' });
    realtime.broadcast('sync', { event: 'query_answered', queryId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid);
  } catch (err) {
    console.error('Answer query error:', err);
    return res.status(500).json({ success: false, error: 'Failed to answer query.' });
  }
});

router.post('/blogs', requireAuth, async (req, res) => {
  try {
    const title = String(req.body.title || '').trim();
    const summary = String(req.body.summary || '').trim();
    const content = Array.isArray(req.body.content) ? req.body.content : [String(req.body.content || '').trim()].filter(Boolean);
    if (!title || !summary || !content.length) {
      return res.status(400).json({ success: false, error: 'Title, summary, and content are required.' });
    }
    const id = 'blog-' + Date.now();
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || id;
    await db.createBlog({
      id,
      slug,
      title,
      category: String(req.body.category || 'Personal Journal'),
      author: req.currentUser.display_name,
      date: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      readTime: String(req.body.readTime || '2 min'),
      image: sanitizeVisualPreset(req.body.image),
      likes: 1,
      likedBy: [req.currentUser.uuid],
      summary,
      excerpt: summary,
      content,
      references: Array.isArray(req.body.references) ? req.body.references : []
    });
    realtime.broadcast('sync', { event: 'blog_created', blogId: id });
    return await sendSnapshot(res, req.currentUser.uuid, { blogId: id }, 201);
  } catch (err) {
    console.error('Create blog error:', err);
    return res.status(500).json({ success: false, error: 'Failed to publish blog.' });
  }
});

router.post('/blogs/:id/like', async (req, res) => {
  try {
    const userUuid = (req.session && req.session.userUuid) || null;
    const likes = await db.likeBlog(req.params.id, userUuid);
    if (likes === null) return res.status(404).json({ success: false, error: 'Blog not found.' });
    realtime.broadcast('sync', { event: 'blog_liked', blogId: req.params.id });
    return await sendSnapshot(res, userUuid, { likes });
  } catch (err) {
    console.error('Like blog error:', err);
    return res.status(500).json({ success: false, error: 'Failed to like blog.' });
  }
});

router.post('/newsletter', rateLimitApi('newsletter', 10, 15 * 60 * 1000), async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, error: 'Please enter a valid email address.' });
    }
    await db.addNewsletterSubscriber(email);
    realtime.broadcast('sync', { event: 'newsletter_subscribed' });
    return await sendSnapshot(res, (req.session && req.session.userUuid) || null);
  } catch (err) {
    console.error('Newsletter error:', err);
    return res.status(500).json({ success: false, error: 'Failed to subscribe to newsletter.' });
  }
});

router.post('/admin/feature-post', requireAdmin, async (req, res) => {
  try {
    const postId = String(req.body.postId || '').trim();
    if (!postId) return res.status(400).json({ success: false, error: 'postId is required.' });
    await db.setFeaturedPost(postId);
    realtime.broadcast('sync', { event: 'post_featured', postId });
    return await sendSnapshot(res, req.currentUser.uuid);
  } catch (err) {
    console.error('Feature post error:', err);
    return res.status(500).json({ success: false, error: 'Failed to feature post.' });
  }
});

router.post('/admin/dismiss-report', requireAdmin, async (req, res) => {
  try {
    const reportId = String(req.body.reportId || '').trim();
    if (!reportId) return res.status(400).json({ success: false, error: 'reportId is required.' });
    await db.dismissReport(reportId);
    realtime.broadcast('sync', { event: 'report_dismissed', reportId });
    return await sendSnapshot(res, req.currentUser.uuid);
  } catch (err) {
    console.error('Dismiss report error:', err);
    return res.status(500).json({ success: false, error: 'Failed to dismiss report.' });
  }
});

// ── Admin Analytics & BharatPe UTR Verification ─────────────────────────────
router.get('/admin/overview', requireAdmin, async (req, res) => {
  try {
    const analytics = typeof db.getAdminAnalyticsOverview === 'function'
      ? await db.getAdminAnalyticsOverview()
      : {};
    const health = {
      ok: true,
      db: db.isCloud ? 'postgres' : 'sqlite',
      aiConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.GROQ_API_KEY),
      r2Configured: Boolean(r2 && r2.isConfigured && r2.isConfigured()),
      serverTime: new Date().toISOString()
    };
    return res.json({
      success: true,
      adminEmail: req.currentUser.email,
      health,
      ...analytics
    });
  } catch (err) {
    console.error('Admin overview error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load admin analytics overview.' });
  }
});

const verifyPaymentSchema = z.object({
  action: z.enum(['approve', 'reject']),
  reason: z.string().trim().max(240).optional(),
  adminOverrideAmount: z.boolean().optional().default(false)
});

router.post('/admin/payments/:orderId/verify', requireAdmin, async (req, res) => {
  try {
    const parsed = verifyPaymentSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: 'Action must be "approve" or "reject".' });
    }
    const result = await db.verifyBillingOrderAdmin({
      orderId: req.params.orderId,
      action: parsed.data.action,
      reason: parsed.data.reason || '',
      adminEmail: req.currentUser.email || req.currentUser.username,
      adminOverrideAmount: Boolean(parsed.data.adminOverrideAmount)
    });
    if (result.error) {
      return res.status(result.statusCode || 400).json({ success: false, error: result.error });
    }
    const freshEntitlements = result.user
      ? plansCfg.getEffectiveEntitlements(result.user, result.activeAddOns || [])
      : null;
    if (freshEntitlements && result.order?.user_id) {
      realtime.sendToUser(result.order.user_id, 'plan_updated', {
        entitlements: freshEntitlements,
        order: result.order
      });
    }
    realtime.broadcast('sync', { event: 'billing_verified', orderId: req.params.orderId, status: result.order.status });
    return res.json({
      success: true,
      order: result.order,
      entitlements: freshEntitlements,
      idempotent: Boolean(result.idempotent)
    });
  } catch (err) {
    console.error('Admin payment verify error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to verify payment order.' });
  }
});

module.exports = router;
