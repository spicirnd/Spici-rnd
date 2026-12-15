/**
 * Centralized AI Provider Config, Timeouts, Retries & Per-User Usage Tracking
 */
const db = require('../db/db');

const TIMEOUTS = {
  groqMs: Number(process.env.AI_GROQ_TIMEOUT_MS || 15000),
  geminiSearchMs: Number(process.env.AI_GEMINI_SEARCH_TIMEOUT_MS || 18000),
  geminiDirectMs: Number(process.env.AI_GEMINI_TIMEOUT_MS || 22000),
  langgraphMs: Number(process.env.AI_LANGGRAPH_TIMEOUT_MS || 25000),
  externalFetchMs: Number(process.env.AI_EXTERNAL_TIMEOUT_MS || 6000)
};

const MAX_RETRIES = 1;

const MAX_OUTPUT_LIMITS = {
  voice: 350,
  simple: 550,
  standard: 800,
  deep: 1100,
  compare: 1200
};

function cleanEnvKey(val) {
  let s = String(val || '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    s = s.slice(1, -1).trim();
  }
  return s.replace(/^Bearer\s+/i, '').trim();
}

function getProviderConfig(customApiKey = '') {
  const geminiKeys = [
    cleanEnvKey(customApiKey),
    cleanEnvKey(process.env.GEMINI_API_KEY),
    cleanEnvKey(process.env.GOOGLE_API_KEY)
  ].filter((k, idx, arr) => k && arr.indexOf(k) === idx);

  const groqKey = cleanEnvKey(process.env.GROQ_API_KEY);
  const openRouterKey = cleanEnvKey(process.env.OPENROUTER_API_KEY);
  const openAiKey = cleanEnvKey(process.env.OPENAI_API_KEY);

  return {
    geminiBaseUrl: cleanEnvKey(process.env.GEMINI_BASE_URL) || 'https://generativelanguage.googleapis.com',
    geminiKeys,
    groqKey,
    groqModels: [
      cleanEnvKey(process.env.GROQ_MODEL),
      'llama-3.1-8b-instant',
      'llama-3.3-70b-versatile'
    ].filter((m, idx, arr) => m && arr.indexOf(m) === idx),
    openRouterKey,
    openAiKey,
    hasAnyProvider: Boolean(geminiKeys.length || groqKey || openRouterKey || openAiKey)
  };
}

function estimateTokens(text = '') {
  const s = String(text || '');
  return s ? Math.max(1, Math.ceil(s.length / 4)) : 0;
}

async function fetchWithTimeoutRetry(url, options = {}, timeoutMs = 15000, retries = MAX_RETRIES) {
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const resp = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(timeoutMs)
      });
      if ((resp.status === 429 || resp.status >= 500) && attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        continue;
      }
      return resp;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
  }
  throw lastErr || new Error('Request failed');
}

async function trackUsage({
  userId = null,
  resourceType = 'ai_chat',
  provider = 'spici',
  model = 'auto',
  tokensIn = 0,
  tokensOut = 0,
  bytesUsed = 0,
  intent = 'simple_chat',
  status = 'ok'
}) {
  if (!userId) return;
  const tIn = Math.max(0, Number(tokensIn || 0));
  const tOut = Math.max(0, Number(tokensOut || 0));
  // Rough blended estimate ($0.10 / 1M input, $0.40 / 1M output)
  const estCost = Number(((tIn * 0.0000001) + (tOut * 0.0000004)).toFixed(6));
  try {
    if (typeof db.recordUsage === 'function') {
      await db.recordUsage({
        id: `usg-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
        userId,
        resourceType,
        units: 1,
        tokensIn: tIn,
        tokensOut: tOut,
        bytesUsed: Math.max(0, Number(bytesUsed || 0)),
        meta: { provider, model, intent }
      });
    }
    if (typeof db.recordTelemetry === 'function') {
      const sub = typeof db.getOrCreateUserSubscription === 'function'
        ? await db.getOrCreateUserSubscription(userId).catch(() => null)
        : null;
      await db.recordTelemetry({
        userId,
        eventType: resourceType,
        planId: sub ? sub.planId : 'free',
        status,
        tokensIn: tIn,
        tokensOut: tOut,
        estimatedCostUsd: estCost,
        meta: { provider, model, intent }
      });
    }
  } catch (err) {
    console.warn('[ProviderConfig] Usage tracking skipped:', err.message);
  }
}

module.exports = {
  TIMEOUTS,
  MAX_RETRIES,
  MAX_OUTPUT_LIMITS,
  cleanEnvKey,
  getProviderConfig,
  estimateTokens,
  fetchWithTimeoutRetry,
  trackUsage
};
