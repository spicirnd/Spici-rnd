const fs = require('fs');
const path = require('path');

const BUNDLE_PATH = path.resolve(__dirname, '..', '..', 'data', 'spici_knowledge_bundle.json');

function loadBundle() {
  try {
    if (!fs.existsSync(BUNDLE_PATH)) return null;
    const raw = fs.readFileSync(BUNDLE_PATH, 'utf8');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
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
  [/విశ్వం|సృష్టి|ब्रह्मांड|सृष्टि/gi, ['cosmos', 'universe', 'creation']]
];

function tokenizeQuery(query) {
  const raw = String(query || '');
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
    item.description,
    item.note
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
  const scored = [];
  for (const item of items) {
    const score = scoreItem(item, tokens);
    if (score >= 2) scored.push({ item, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((entry) => entry.item);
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
  return `- ${parts.join(' | ')}`;
}

function formatStudy(s) {
  const id = s.id || s.study_id || s.pmid || 'UNKNOWN';
  const parts = [`[${id}]`];
  if (s.title) parts.push(String(s.title));
  if (s.proof_level || s.proofLevel || s.evidence_level) {
    parts.push(`Proof: ${s.proof_level || s.proofLevel || s.evidence_level}`);
  }
  const url = s.pubmed_url || s.pubmedUrl || s.url || (s.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${s.pmid}/` : '');
  if (url) parts.push(`URL: ${url}`);
  if (s.summary || s.finding || s.abstract) {
    parts.push(`Finding: ${String(s.summary || s.finding || s.abstract).slice(0, 220)}`);
  }
  return `- ${parts.join(' | ')}`;
}

function formatLink(l) {
  const id = l.id || l.link_id || '';
  const from = l.ancient_id || l.verse_id || l.from || '';
  const to = l.science_id || l.study_id || l.to || '';
  const relation = l.relation || l.type || l.note || l.description || '';
  const prefix = id ? `[${id}] ` : '';
  const pair = [from, to].filter(Boolean).join(' <-> ');
  return `- ${prefix}${pair}${relation ? ` (${relation})` : ''}`.trim();
}

function getSpiciLibraryContext(query) {
  const bundle = loadBundle();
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
