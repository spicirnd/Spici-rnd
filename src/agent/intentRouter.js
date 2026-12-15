/**
 * Lightweight Intent Classification for Modular AI Orchestration
 * Ensures only required modules run per query (never all steps on simple chat).
 */

const PULSE_RE = /^\/pulse\b/i;
const DOC_GEN_VERB_RE = /\b(create|write|generate|draft|make|prepare|build|export|compile|produce|give me)\b/i;
const DOC_GEN_NOUN_RE = /\b(doc|docs|document|documents|report|reports|pdf|word|docx|notes|guide|manual|essay|article|proposal|summary|sheet|csv|whitepaper|plan|resume|cv|letter|file)\b/i;
const IMG_GEN_VERB_RE = /\b(create|generate|draw|make|design|paint|illustrate|render|sketch)\b/i;
const IMG_GEN_NOUN_RE = /\b(image|picture|photo|artwork|illustration|diagram|poster|wallpaper|logo|avatar|visual)\b/i;

const LIVE_SEARCH_RE = /\b(search on google|google|latest|today|news|weather|price|near me|services in|address|phone|kilometers|km|distance|route|directions|live score|current|stock price|exchange rate)\b/i;

const ANCIENT_TERMS_RE = /\b(vedas?|vedic|upanishad|gita|bhagavad|yoga\s*sutra|patanjali|samkhya|advaita|buddhis[mt]|zen|tao|daoism|ayurveda|pranayama|dhyana|chakra|kundalini|ancient|scripture|contemplative|stoic|shloka|sutra|mantra)\b/i;
const SCIENCE_TERMS_RE = /\b(science|scientific|neuroscience|brain|fmr[i]|eeg|quantum|physics|biology|psychology|cognitive|cortisol|vagal|dopamine|plasticity|neuroplasticity|circadian|empirical|study|studies|research|paper|meta-analysis|clinical|evidence|placebo|preprint)\b/i;
const COMPARE_TERMS_RE = /\b(compare|comparison|vs\.?|versus|evidence|scientific basis|does science|bridge|relate|connection between|difference between|correlate|supported by science|ancient.*modern|modern.*ancient)\b/i;

const DOC_QA_RE = /\b(my document|my file|my pdf|my notes|uploaded|in the pdf|in the docx|from my doc|summarize.*file|according to my)\b/i;
const TOOL_ACTION_RE = /\b(publish|create post|save draft|schedule|routine|workspace|connector|remember|memory|vault|search community|follow|profile|@spici)\b/i;

function classifyIntent(prompt = '', {
  voiceMode = false,
  hasMedia = false,
  teamMode = false,
  hasActiveSkill = false,
  hasUserDocs = false,
  postContext = null
} = {}) {
  const text = String(prompt || '').trim();

  if (PULSE_RE.test(text)) {
    return {
      intent: 'pulse',
      modules: { useMemory: false, useVault: false, useWebSearch: false, useEvidenceCompare: false, usePrivateDocs: false, useTools: false }
    };
  }

  if (IMG_GEN_VERB_RE.test(text) && IMG_GEN_NOUN_RE.test(text)) {
    return {
      intent: 'image_generate',
      modules: { useMemory: false, useVault: false, useWebSearch: false, useEvidenceCompare: false, usePrivateDocs: false, useTools: true }
    };
  }

  if ((DOC_GEN_VERB_RE.test(text) && DOC_GEN_NOUN_RE.test(text)) || /\b(document|report|study notes|project brief|whitepaper|pdf|word file|proposal|guide)\s+(?:on|about|for|regarding)\b/i.test(text)) {
    return {
      intent: 'doc_generate',
      modules: { useMemory: true, useVault: true, useWebSearch: false, useEvidenceCompare: false, usePrivateDocs: hasUserDocs, useTools: true }
    };
  }

  const isDocQa = hasUserDocs && (DOC_QA_RE.test(text) || /\b(document|pdf|docx|txt|md|file|uploaded)\b/i.test(text));
  if (isDocQa) {
    return {
      intent: 'doc_qa',
      modules: { useMemory: false, useVault: false, useWebSearch: false, useEvidenceCompare: false, usePrivateDocs: true, useTools: false }
    };
  }

  const hasAncient = ANCIENT_TERMS_RE.test(text);
  const hasScience = SCIENCE_TERMS_RE.test(text);
  const hasCompare = COMPARE_TERMS_RE.test(text);
  if ((hasAncient && hasScience) || (hasCompare && (hasAncient || hasScience))) {
    return {
      intent: 'evidence_compare',
      modules: { useMemory: false, useVault: true, useWebSearch: false, useEvidenceCompare: true, usePrivateDocs: hasUserDocs, useTools: false }
    };
  }

  if (!voiceMode && !hasMedia && !teamMode && !hasActiveSkill && LIVE_SEARCH_RE.test(text)) {
    return {
      intent: 'live_search',
      modules: { useMemory: false, useVault: false, useWebSearch: true, useEvidenceCompare: false, usePrivateDocs: false, useTools: false }
    };
  }

  if (hasMedia || teamMode || hasActiveSkill || Boolean(postContext) || TOOL_ACTION_RE.test(text)) {
    return {
      intent: 'tool_agent',
      modules: { useMemory: true, useVault: true, useWebSearch: false, useEvidenceCompare: false, usePrivateDocs: hasUserDocs, useTools: true }
    };
  }

  return {
    intent: 'simple_chat',
    modules: { useMemory: false, useVault: false, useWebSearch: false, useEvidenceCompare: false, usePrivateDocs: false, useTools: false }
  };
}

module.exports = {
  classifyIntent
};
