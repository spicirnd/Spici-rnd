const fs = require('fs');
const path = require('path');

const BUNDLE_PATH = path.resolve(__dirname, '..', '..', 'data', 'spici_knowledge_bundle.json');

let cachedBundle = null;
let cachedBundleMtimeMs = 0;

function loadBundle() {
  try {
    if (!fs.existsSync(BUNDLE_PATH)) return null;
    const stat = fs.statSync(BUNDLE_PATH);
    if (cachedBundle && stat.mtimeMs === cachedBundleMtimeMs) {
      return cachedBundle;
    }
    const raw = fs.readFileSync(BUNDLE_PATH, 'utf8');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      cachedBundle = parsed;
      cachedBundleMtimeMs = stat.mtimeMs;
      return cachedBundle;
    }
    return null;
  } catch {
    return null;
  }
}

const LIBRARY_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'what', 'when', 'where', 'which',
  'who', 'whom', 'why', 'how', 'can', 'could', 'would', 'should', 'will', 'shall',
  'are', 'was', 'were', 'been', 'being', 'have', 'has', 'had', 'does', 'did', 'doing',
  'you', 'your', 'yours', 'our', 'ours', 'they', 'them', 'their', 'she', 'her', 'him',
  'his', 'its', 'not', 'but', 'into', 'onto', 'upon', 'over', 'under', 'about', 'tell',
  'explain', 'describe', 'give', 'show', 'help', 'features', 'feature', 'spici', 'namaste',
  'hello', 'hey', 'please', 'more', 'very', 'much', 'many', 'some', 'any', 'all', 'also',
  'only', 'just', 'than', 'then', 'there', 'here', 'yes', 'no', 'kya', 'kaise', 'batao',
  'ela', 'enti', 'cheppu', 'gurinchi', 'valla', 'kosam'
]);

const INDIC_CONCEPT_MAP = [
  [/ధ్యానం|ధ్యాన|ध्यान|dhyana|dhyan/gi, ['meditation', 'dhyana', 'mindfulness', 'breathing']],
  [/మెదడు|మెదడుపై|मस्तिष्क|दिमाग/gi, ['brain', 'neuroscience', 'eeg', 'alpha', 'prefrontal']],
  [/ప్రాణాయామం|శ్వాస|प्राणायाम|सांस|pranayam/gi, ['pranayama', 'breath', 'breathing', 'vagal', 'hrv']],
  [/యోగా|యోగ|योग/gi, ['yoga', 'sutra', 'patanjali']],
  [/వేదం|వేదాలు|वेद/gi, ['veda', 'rigveda', 'nasadiya']],
  [/ఉపనిషత్|उपनिषद/gi, ['upanishad', 'consciousness', 'atman']],
  [/భగవద్గీత|గీత|गीता|भगवद्गीता/gi, ['gita', 'bhagavad']],
  [/ఆత్మ|చేతన|బ్రహ్మం|आत्मा|चेतना|ब्रह्म/gi, ['consciousness', 'atman', 'brahman']],
  [/మనస్సు|ఆలోచన|मन/gi, ['mind', 'chitta', 'cognition']],
  [/ఒత్తిడి|ఆందోళన|तनाव|चिंता/gi, ['stress', 'anxiety', 'cortisol']],
  [/విశ్వం|సృష్టి|ब्रह्मांड|सृष्टि/gi, ['cosmos', 'universe', 'creation']],
  [/సూర్యగ్రహణ|చంద్రగ్రహణ|గ్రహణ|सूर्यग्रहण|चंद्रग्रहण|ग्रहण|grahanam|grahan/gi, ['solar eclipse', 'eclipse', 'grahanam', 'food', 'myth', 'superstition']],
  [/తినకూడ|తినడం|ఆహారం|భోజనం|खाना|भोजन|tinakoodada|aaharam/gi, ['food', 'fasting', 'eating']],
  [/ఉపవాస|ఏకాదశి|उपवास|एकादशी|upavasam|ekadashi/gi, ['fasting', 'ekadashi', 'autophagy', 'intermittent']],
  [/ఓం|మంత్ర|జపం|ओम|मंत्र|जप|chanting|japa/gi, ['om', 'chanting', 'mantra', 'vagus', 'limbic']],
  [/తులసి|పసుపు|రాగి|तुलसी|हल्दी|तांबा|pasupu/gi, ['tulsi', 'turmeric', 'curcumin', 'copper', 'ayurveda']],
  [/సంప్రదాయ|ఆచార|మూఢనమ్మక|నమ్మక|परंपरा|अंधविश्वास/gi, ['tradition', 'myth', 'superstition', 'ritual']],
  [/జ్యోతిష్య|వాస్తు|గుడి|గంట|ज्योतिष|वास्तु|मंदिर|घंटी/gi, ['astrology', 'jyotisha', 'vastu', 'temple', 'astronomy']],
  [/సైన్స్|విజ్ఞానం|శాస్త్ర|विज्ञान|वैज्ञानिक/gi, ['science', 'scientific', 'evidence', 'research']]
];

function normalizeLibraryQuery(query) {
  return String(query || '')
    .replace(/\bmeditaion\b/gi, 'meditation')
    .replace(/\bbrething\b/gi, 'breathing')
    .replace(/\bayurvda\b/gi, 'ayurveda')
    .replace(/\bgeeta\b/gi, 'gita')
    .replace(/\bramayan\b/gi, 'ramayana')
    .replace(/\bmahabharat\b/gi, 'mahabharata')
    .replace(/\bdhyanam\b/gi, 'dhyana')
    .replace(/\bpranayamam\b/gi, 'pranayama')
    .replace(/\bswasa\b/gi, 'breath')
    .replace(/\bmanasu\b/gi, 'mind')
    .replace(/\bchetana\b/gi, 'consciousness')
    .replace(/\bfrist\b/gi, 'first');
}

function tokenizeQuery(query) {
  const raw = normalizeLibraryQuery(query);
  const expanded = [];
  for (const [re, terms] of INDIC_CONCEPT_MAP) {
    if (re.test(raw)) {
      expanded.push(...terms);
    }
  }
  const words = raw
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !LIBRARY_STOPWORDS.has(w) && !/^\d+$/.test(w));
  return Array.from(new Set([...words, ...expanded]));
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractSearchableFields(item) {
  if (!item || typeof item !== 'object') return '';
  return [
    item.title,
    item.source,
    item.scripture,
    Array.isArray(item.tags) ? item.tags.join(' ') : item.tags,
    Array.isArray(item.keywords) ? item.keywords.join(' ') : item.keywords,
    item.sanskrit,
    item.telugu,
    item.english,
    item.translation,
    item.meaning,
    item.summary,
    item.finding,
    item.abstract,
    item.relation,
    item.relationship,
    Array.isArray(item.topics) ? item.topics.join(' ') : item.topics,
    item.description,
    item.note,
    item.ancientInsight,
    item.ancient_insight,
    item.modernScience,
    item.modern_science,
    item.criticalValidation,
    item.critical_validation
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

function scoreItem(item, tokens) {
  if (!item || typeof item !== 'object' || !tokens.length) return 0;
  const text = extractSearchableFields(item);
  if (!text) return 0;
  let score = 0;
  for (const token of tokens) {
    if (/^[a-z0-9]+$/.test(token)) {
      const re = new RegExp(`\\b${escapeRegex(token)}\\b`, 'i');
      if (re.test(text)) score += 2;
      else if (token.length >= 5 && text.includes(token)) score += 1;
    } else if (text.includes(token)) {
      score += 2;
    }
  }
  return score;
}

function pickTopMatches(items, tokens, limit) {
  if (!Array.isArray(items) || !items.length || !tokens.length) return [];
  const minScore = tokens.length >= 2 ? 3 : 2;
  const scored = [];
  for (const item of items) {
    const score = scoreItem(item, tokens);
    if (score >= minScore) scored.push({ item, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((entry) => entry.item);
}

function collectVerifiedUrls(item) {
  if (!item || typeof item !== 'object') return [];
  const urls = [];
  const add = (u) => {
    const s = String(u || '').trim();
    if (/^https?:\/\/\S+$/i.test(s) && !urls.includes(s)) urls.push(s);
  };
  add(item.pubmed_url || item.pubmedUrl || item.url);
  if (item.pmid) add(`https://pubmed.ncbi.nlm.nih.gov/${item.pmid}/`);
  if (Array.isArray(item.urls)) item.urls.forEach(add);
  if (Array.isArray(item.sources)) {
    item.sources.forEach((s) => {
      if (typeof s === 'string') add(s);
      else if (s && typeof s === 'object') add(s.url || s.href || s.link);
    });
  }
  return urls;
}

function formatOptionalAdaptiveFields(item) {
  const out = [];
  const evLevel = item.evidenceLevel || item.evidence_level || item.proof_level || item.proofLevel;
  if (evLevel) out.push(`EvidenceLevel: ${evLevel}`);
  const ancient = item.ancientInsight || item.ancient_insight;
  if (ancient) out.push(`AncientInsight: ${String(ancient).slice(0, 220)}`);
  const modern = item.modernScience || item.modern_science;
  if (modern) out.push(`ModernScience: ${String(modern).slice(0, 220)}`);
  const crit = item.criticalValidation || item.critical_validation;
  if (crit) out.push(`CriticalValidation: ${String(crit).slice(0, 200)}`);
  const urls = collectVerifiedUrls(item);
  if (urls.length) out.push(`VerifiedURLs: ${urls.join(', ')}`);
  return out;
}

function formatVerse(v) {
  const id = v.id || v.verse_id || v.code || 'UNKNOWN';
  const parts = [`[${id}]`];
  if (v.source || v.scripture || v.title) {
    parts.push(String(v.source || v.scripture || v.title));
  }
  if (v.sanskrit) parts.push(`Sanskrit: ${v.sanskrit}`);
  if (v.telugu) parts.push(`Telugu: ${v.telugu}`);
  if (v.english || v.translation || v.meaning) {
    parts.push(`English: ${v.english || v.translation || v.meaning}`);
  }
  parts.push(...formatOptionalAdaptiveFields(v));
  return `- ${parts.join(' | ')}`;
}

function formatStudy(s) {
  const id = s.id || s.study_id || s.pmid || 'UNKNOWN';
  const parts = [`[${id}]`];
  if (s.title) parts.push(String(s.title));
  if (s.summary || s.finding || s.abstract) {
    parts.push(`Finding: ${String(s.summary || s.finding || s.abstract).slice(0, 220)}`);
  }
  parts.push(...formatOptionalAdaptiveFields(s));
  return `- ${parts.join(' | ')}`;
}

function formatLink(l) {
  const id = l.id || l.link_id || 'UNKNOWN';
  const parts = [`[${id}]`];
  if (l.title) parts.push(String(l.title));
  const from = l.ancient_id || l.verse_id || l.from || '';
  const to = l.science_id || l.study_id || l.to || '';
  const pair = [from, to].filter(Boolean).join(' <-> ');
  if (pair) parts.push(pair);
  const rel = l.relationship || l.relation || l.type || '';
  if (rel) parts.push(`Relationship: ${rel}`);
  const desc = l.note || l.description || '';
  if (desc) parts.push(`Note: ${String(desc).slice(0, 320)}`);
  if (Array.isArray(l.sources) && l.sources.length) {
    const srcLabels = l.sources
      .map((s) => {
        if (typeof s === 'string') return s.trim();
        if (s && typeof s === 'object') {
          const lbl = String(s.label || s.title || '').trim();
          const u = String(s.url || s.href || s.link || '').trim();
          if (lbl && u) return `${lbl} (${u})`;
          return lbl || u;
        }
        return '';
      })
      .filter(Boolean);
    if (srcLabels.length) parts.push(`Sources: ${srcLabels.join('; ')}`);
  }
  parts.push(...formatOptionalAdaptiveFields(l));
  return `- ${parts.join(' | ')}`;
}

function getSpiciLibraryContext(query, options = {}) {
  const mode = String(options.adaptiveMode || '').toUpperCase();
  if (mode === 'CASUAL' || mode === 'GENERAL') return '';

  const bundle = options.bundleOverride || loadBundle();
  if (!bundle) return '';

  const tokens = tokenizeQuery(query);
  if (!tokens.length) return '';

  const verses = pickTopMatches(bundle.ancient, tokens, 3);
  const studies = pickTopMatches(bundle.science, tokens, 3);
  const links = pickTopMatches(bundle.links, tokens, 3);

  if (!verses.length && !studies.length && !links.length) return '';

  const sections = ['SPICI Library Verified Records:'];
  if (verses.length) {
    sections.push('Ancient Verses:');
    sections.push(...verses.map(formatVerse));
  }
  if (studies.length) {
    sections.push('Science Studies:');
    sections.push(...studies.map(formatStudy));
  }
  if (links.length) {
    sections.push('Links:');
    sections.push(...links.map(formatLink));
  }

  return sections.join('\n');
}

module.exports = { getSpiciLibraryContext };
