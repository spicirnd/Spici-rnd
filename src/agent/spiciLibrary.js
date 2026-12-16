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

function tokenizeQuery(query) {
  const words = String(query || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
  return Array.from(new Set(words));
}

function scoreItem(item, tokens) {
  if (!item || typeof item !== 'object' || !tokens.length) return 0;
  const text = JSON.stringify(item).toLowerCase();
  let score = 0;
  for (const token of tokens) {
    if (text.includes(token)) score += 1;
  }
  return score;
}

function pickTopMatches(items, tokens, limit) {
  if (!Array.isArray(items) || !items.length || !tokens.length) return [];
  const scored = [];
  for (const item of items) {
    const score = scoreItem(item, tokens);
    if (score > 0) scored.push({ item, score });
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
