/**
 * Lightweight Intent Classification for Modular AI Orchestration
 * Ensures only required modules run per query (never all steps on simple chat).
 */

const PULSE_RE = /^\/pulse\b/i;
const DOC_GEN_VERB_RE = /\b(create|write|generate|draft|make|prepare|build|export|compile|produce|give me)\b/i;
const DOC_GEN_NOUN_RE = /\b(doc|docs|document|documents|report|reports|pdf|word|docx|notes|guide|manual|essay|article|proposal|summary|sheet|csv|whitepaper|plan|resume|cv|letter|file)\b/i;
const IMG_GEN_VERB_RE = /\b(create|generate|draw|make|design|paint|illustrate|render|sketch)\b/i;
const IMG_GEN_NOUN_RE = /\b(image|picture|photo|artwork|illustration|diagram|poster|wallpaper|logo|avatar|visual)\b/i;

const LIVE_SEARCH_RE = /\b(search on google|google|latest|today|news|weather|price|near me|services in|address|phone|kilometers|km|distance|route|directions|live score|cricket|ipl|match|score|scores|world\s+cup|tournament|headlines?|breaking|recent\s+events|current\s+events|what\s+happened|who\s+won|standings|points\s+table|current|stock price|exchange rate)\b/i;

const ANCIENT_TERMS_RE = /\b(vedas?|vedic|upanishad|gita|bhagavad|yoga\s*sutra|patanjali|samkhya|advaita|buddhis[mt]|zen|tao|daoism|ayurveda|pranayama|dhyana|chakra|kundalini|ancient|scripture|contemplative|stoic|shloka|sutra|mantra)\b/i;
const SCIENCE_TERMS_RE = /\b(science|scientific|neuroscience|brain|fmr[i]|eeg|quantum|physics|biology|psychology|cognitive|cortisol|vagal|dopamine|plasticity|neuroplasticity|circadian|empirical|study|studies|research|paper|meta-analysis|clinical|evidence|placebo|preprint)\b/i;
const COMPARE_TERMS_RE = /\b(compare|comparison|vs\.?|versus|evidence|scientific basis|does science|bridge|relate|connection between|difference between|correlate|supported by science|ancient.*modern|modern.*ancient)\b/i;

const CASUAL_GREETING_RE = /^(?:(?:hi+|hello+|hey+)(?:\s+there)?|yo+|sup+|namaste|namaskaram|నమస్తే|నమస్కారం|नमस्ते|హలో|హాయ్|good\s*(?:morning|afternoon|evening|night)|how\s+are\s+you|ela\s+unnav|ela\s+unnaru|kaise\s+ho|kya\s+haal|thanks?(?:\s+you)?|thx|ty|ok(?:ay)?|cool|great|nice|awesome|got\s*it|bye|goodbye|ధన్యవాదాలు|धन्यवाद|शुक्रिया)[\s!.,?🙏]*$/i;
const SPICI_IDENTITY_RE = /^(?:(?:hi+|hello+|hey+|namaste|నమస్తే|नमस्ते)[\s,!.]*)?(?:(?:who|what)\s+are\s+you|what\s+can\s+you\s+do(?:\s+for\s+me)?|what\s+are\s+your\s+features|your\s+features|introduce\s+yourself|tell\s+me\s+about\s+yourself|how\s+do\s+you\s+work|what\s+is\s+spici)[\s!.,?]*$/i;
const SPICI_CORE_RE = /\b(vedas?|vedic|upanishad|gita|bhagavad|yoga|pranayama|dhyana|meditation|mindfulness|ayurveda|dosha|samkhya|advaita|vedanta|karma|dharma|moksha|atman|brahman|chakra|kundalini|consciousness|awareness|spirituality|spiritual|philosophy|philosophical|contemplative|stoic|shloka|sutra|mantra|ancient\s+wisdom|science\s+vs\s+ancient|ancient\s+texts?|soul|enlightenment)\b|ఆధ్యాత్మిక|ధ్యానం|ప్రాణాయామం|వేద|ఉపనిషత్|గీత|ఆయుర్వేద|చైతన్యం|अध्यात्म|ध्यान|प्राणायाम|वेद|उपनिषद|गीता|आयुर्वेद|चेतना|\b(?:solar\s+eclipse|lunar\s+eclipse|eclipse|grahanam?|surya\s*grahan\w*|chandra\s*grahan\w*|om\s+chanting|chanting|ekadashi|upavasam?|intermittent\s+fasting|tulsi|turmeric|haldi|copper\s+water|vastu|vasthu|jyotisha|astrology|superstition|traditional\s+belief|ancient\s+practice|temple\s+bell)\b|సూర్యగ్రహణ|చంద్రగ్రహణ|గ్రహణ|సంప్రదాయ|ఆచార|మూఢనమ్మక|నమ్మక|ఉపవాస|ఏకాదశి|ఓం|మంత్ర|తులసి|పసుపు|వాస్తు|జ్యోతిష్య|सूर्यग्रहण|चंद्रग्रहण|ग्रहण|परंपरा|अंधविश्वास|उपवास|एकादशी|ओम|मंत्र|तुलसी|हल्दी|वास्तु|ज्योतिष/i;
const HEALTH_CLAIM_RE = /\b(does\s+.+\s+(?:melt|burn|cure|prevent|cause|boost|reduce|heal|detox|treat|improve|harm|affect)|myth\s+vs\s+fact|fact\s*check|is\s+it\s+true\s+that|lemon\s+water|warm\s+water|belly\s+fat|weight\s+loss|fat\s+loss|home\s+remed(?:y|ies)|natural\s+remed(?:y|ies)|detox|metabolism|immunity|cholesterol|blood\s+sugar|diabetes|digestion|acidity|bloating|garlic|ginger|honey|apple\s+cider|green\s+tea|ashwagandha|triphala|shilajit|ghee)\b/i;
const HISTORICAL_RE = /\b(history|historical|timeline|chronology|century|bce|ce|bc|ad|era|dynasty|empire|archaeolog\w*|excavation|inscription|manuscript|born\s+first|who\s+(?:came|was\s+born|lived)\s+(?:first|earlier|before)|compare\s+(?:scriptures|religions|traditions)|rama|ramayana|krishna|mahabharata|jesus|christ|bible|gospel|quran|muhammad|buddha|buddhism|jain|mahavira|ashoka|harappa|indus\s+valley|mughal|maurya|gupta|chola|ancient\s+india|epic|scriptural\s+dating)\b|చరిత్ర|రాముడు|కృష్ణుడు|యేసు|బుద్ధుడు|इतिहास|राम|कृष्ण|ईसा|बुद्ध/i;

const DOC_QA_RE = /\b(my document|my file|my pdf|my notes|uploaded|in the pdf|in the docx|from my doc|summarize.*file|according to my)\b/i;
const TOOL_ACTION_RE = /\b(publish|create post|save draft|schedule|routine|workspace|connector|remember|memory|vault|search community|follow|profile|@spici)\b/i;

/**
 * Silently normalizes common typos & broken-English phrasing for intent routing
 * without altering the user's original query text.
 */
function normalizeQueryForIntent(prompt = '') {
  return String(prompt || '')
    .replace(/@spici\b/gi, ' ')
    .replace(/\bfrist\b/gi, 'first')
    .replace(/\bhow\s+is\s+first\s+born\b/gi, 'who was born first')
    .replace(/\bwho\s+is\s+first\s+born\b/gi, 'who was born first')
    .replace(/\bwho\s+born\s+first\b/gi, 'who was born first')
    .replace(/\beariler\b/gi, 'earlier')
    .replace(/\bmeditaion\b/gi, 'meditation')
    .replace(/\bmeditae\b/gi, 'meditate')
    .replace(/\bayurved\b/gi, 'ayurveda')
    .replace(/\bphilosphy\b/gi, 'philosophy')
    .replace(/\bconciousness\b/gi, 'consciousness')
    .replace(/\bspirituall?y\b/gi, 'spirituality')
    .replace(/\barcheolog\w*/gi, 'archaeology')
    .replace(/\bhistroy\b/gi, 'history')
    .replace(/\bsciense\b/gi, 'science')
    .replace(/\bram\b/gi, 'rama')
    .replace(/\bjesu\b/gi, 'jesus')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Classifies a user prompt into one of the 4 Spici Adaptive Response Modes:
 * - CASUAL: Greetings, thanks, small talk, brief bot identity
 * - SPICI_CORE: Spirituality, philosophy, Ayurveda, yoga, meditation, consciousness, science vs ancient wisdom
 * - HISTORICAL: Timelines, historical/religious figures, comparative scriptures, archaeology
 * - GENERAL: Coding, general tech, everyday facts, and everything else
 */
const SPICI_THEOLOGY_BREATH_RE = /\b(god|deity|divine|creator|theis\w*|atheis\w*|agnostic\w*|faith|prayer|worship|miracle\w*|religion|religious|reincarnation|afterlife|heaven|hell|breath|breathing|breathwork|prana|meaning\s+of\s+life|purpose\s+of\s+life)\b/i;
const SPICI_SLANG_EXCL_RE = /\b(god\s+of\s+war|oh\s+my\s+god|thank\s+god|for\s+god'?s\s+sake|best\s+(?:places?|spots?|temples?|hotels?|restaurants?|cafes?)|places?\s+to\s+visit|itinerary|instagram\s+clone)\b/i;
const ANCIENT_ORIGIN_RE = /\b(ancient|vedic|vedas?|scriptures?|civilizations?|pre-modern|sages?|rishis?)\b/i;

function classifyAdaptiveMode(prompt = '', {
  voiceMode = false,
  hasMedia = false,
  teamMode = false,
  hasActiveSkill = false,
  postContext = null
} = {}) {
  const norm = normalizeQueryForIntent(prompt);
  if (!norm) return 'CASUAL';
  if (postContext || hasMedia || teamMode || hasActiveSkill) {
    if (HISTORICAL_RE.test(norm)) return 'HISTORICAL';
    if (SPICI_CORE_RE.test(norm)) return 'SPICI_CORE';
    return 'GENERAL';
  }
  const wordCount = norm.split(/\s+/).filter(Boolean).length;
  if (!voiceMode && (CASUAL_GREETING_RE.test(norm) || (wordCount <= 12 && SPICI_IDENTITY_RE.test(norm)))) {
    return 'CASUAL';
  }
  if (voiceMode && CASUAL_GREETING_RE.test(norm)) {
    return 'CASUAL';
  }
  // If both historical figures/timelines and non-science comparative intent appear, prefer HISTORICAL
  // unless explicit SPICI_CORE science-vs-ancient-wisdom terms are the primary focus.
  const hasHistorical = HISTORICAL_RE.test(norm);
  const hasSpiciCore = SPICI_CORE_RE.test(norm) || HEALTH_CLAIM_RE.test(norm) || (SPICI_THEOLOGY_BREATH_RE.test(norm) && !SPICI_SLANG_EXCL_RE.test(norm));
  const hasScience = SCIENCE_TERMS_RE.test(norm);
  if (hasHistorical && !(hasScience && hasSpiciCore)) {
    return 'HISTORICAL';
  }
  if (hasSpiciCore || (hasScience && (COMPARE_TERMS_RE.test(norm) || ANCIENT_ORIGIN_RE.test(norm)))) {
    return 'SPICI_CORE';
  }
  return 'GENERAL';
}

function classifyIntent(prompt = '', {
  voiceMode = false,
  hasMedia = false,
  teamMode = false,
  hasActiveSkill = false,
  hasUserDocs = false,
  postContext = null
} = {}) {
  const text = String(prompt || '').trim();
  const norm = normalizeQueryForIntent(text);
  const adaptiveMode = classifyAdaptiveMode(text, {
    voiceMode,
    hasMedia,
    teamMode,
    hasActiveSkill,
    postContext
  });

  if (PULSE_RE.test(text)) {
    return {
      intent: 'pulse',
      adaptiveMode: 'GENERAL',
      modules: { useMemory: false, useVault: false, useWebSearch: false, useEvidenceCompare: false, usePrivateDocs: false, useTools: false }
    };
  }

  if (IMG_GEN_VERB_RE.test(text) && IMG_GEN_NOUN_RE.test(text)) {
    return {
      intent: 'image_generate',
      adaptiveMode: 'GENERAL',
      modules: { useMemory: false, useVault: false, useWebSearch: false, useEvidenceCompare: false, usePrivateDocs: false, useTools: true }
    };
  }

  if ((DOC_GEN_VERB_RE.test(text) && DOC_GEN_NOUN_RE.test(text)) || /\b(document|report|study notes|project brief|whitepaper|pdf|word file|proposal|guide)\s+(?:on|about|for|regarding)\b/i.test(text)) {
    return {
      intent: 'doc_generate',
      adaptiveMode,
      modules: { useMemory: true, useVault: true, useWebSearch: false, useEvidenceCompare: false, usePrivateDocs: hasUserDocs, useTools: true }
    };
  }

  const isDocQa = hasUserDocs && (DOC_QA_RE.test(text) || /\b(document|pdf|docx|txt|md|file|uploaded)\b/i.test(text));
  if (isDocQa) {
    return {
      intent: 'doc_qa',
      adaptiveMode: 'GENERAL',
      modules: { useMemory: false, useVault: false, useWebSearch: false, useEvidenceCompare: false, usePrivateDocs: true, useTools: false }
    };
  }

  const hasAncient = ANCIENT_TERMS_RE.test(norm);
  const hasScience = SCIENCE_TERMS_RE.test(norm);
  const hasCompare = COMPARE_TERMS_RE.test(norm);
  if ((hasAncient && hasScience) || (hasCompare && (hasAncient || hasScience))) {
    return {
      intent: 'evidence_compare',
      adaptiveMode: adaptiveMode === 'HISTORICAL' ? 'HISTORICAL' : 'SPICI_CORE',
      modules: { useMemory: false, useVault: true, useWebSearch: false, useEvidenceCompare: true, usePrivateDocs: hasUserDocs, useTools: false }
    };
  }

  if (!voiceMode && !hasMedia && !teamMode && !hasActiveSkill && LIVE_SEARCH_RE.test(norm)) {
    return {
      intent: 'live_search',
      adaptiveMode,
      modules: { useMemory: false, useVault: false, useWebSearch: true, useEvidenceCompare: false, usePrivateDocs: false, useTools: false }
    };
  }

  if (hasMedia || teamMode || hasActiveSkill || Boolean(postContext) || TOOL_ACTION_RE.test(text)) {
    return {
      intent: 'tool_agent',
      adaptiveMode,
      modules: { useMemory: true, useVault: true, useWebSearch: false, useEvidenceCompare: false, usePrivateDocs: hasUserDocs, useTools: true }
    };
  }

  return {
    intent: 'simple_chat',
    adaptiveMode,
    modules: { useMemory: false, useVault: false, useWebSearch: false, useEvidenceCompare: false, usePrivateDocs: false, useTools: false }
  };
}

module.exports = {
  normalizeQueryForIntent,
  classifyAdaptiveMode,
  classifyIntent
};
