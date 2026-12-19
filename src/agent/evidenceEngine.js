/**
 * Ancient Knowledge + Modern Science + Evidence Comparison Engine
 * - Never fabricates verses, translations, papers, authors, or DOIs.
 * - Distinguishes primary sources vs interpretations, peer-reviewed vs preprints/web.
 * - Classifies comparisons into one of 6 explicit evidence categories.
 */
const db = require('../db/db');
const { TIMEOUTS, fetchWithTimeoutRetry } = require('./providerConfig');

const COMPARISON_CATEGORIES = [
  'Supported comparison',
  'Partial conceptual similarity',
  'Historical or philosophical interpretation',
  'No established relationship',
  'Contradictory evidence',
  'Insufficient evidence'
];

function extractSearchTerms(queryText = '') {
  const stop = new Set([
    'the', 'is', 'are', 'was', 'were', 'and', 'or', 'to', 'a', 'an', 'of', 'in', 'on', 'for', 'with',
    'compare', 'comparison', 'versus', 'vs', 'between', 'ancient', 'modern', 'science', 'scientific',
    'evidence', 'how', 'does', 'what', 'why', 'explain', 'relate', 'relationship', 'between'
  ]);
  return String(queryText || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stop.has(w))
    .slice(0, 6);
}

async function fetchWikipediaSummary(topic) {
  if (!topic) return null;
  try {
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(topic)}&srlimit=1&format=json`;
    const sResp = await fetchWithTimeoutRetry(searchUrl, { headers: { 'User-Agent': 'SpiciRnD/1.0' } }, TIMEOUTS.externalFetchMs, 0);
    if (!sResp.ok) return null;
    const sJson = await sResp.json().catch(() => ({}));
    const title = sJson?.query?.search?.[0]?.title;
    if (!title) return null;

    const sumUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`;
    const r = await fetchWithTimeoutRetry(sumUrl, { headers: { 'User-Agent': 'SpiciRnD/1.0' } }, TIMEOUTS.externalFetchMs, 0);
    if (!r.ok) return null;
    const d = await r.json().catch(() => ({}));
    if (!d.extract) return null;
    return {
      title: d.title || title,
      sourceType: 'Web / Encyclopedia (Wikipedia)',
      url: d.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`,
      snippet: String(d.extract).slice(0, 420)
    };
  } catch {
    return null;
  }
}

async function fetchOpenAlexWorks(query) {
  if (!query) return [];
  try {
    const url = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=3&sort=relevance_score:desc&select=title,publication_year,doi,primary_location,authorships,type`;
    const resp = await fetchWithTimeoutRetry(url, { headers: { 'User-Agent': 'SpiciRnD/1.0 (mailto:spicirnd@gmail.com)' } }, TIMEOUTS.externalFetchMs, 0);
    if (!resp.ok) return [];
    const data = await resp.json().catch(() => ({}));
    const results = Array.isArray(data.results) ? data.results : [];
    return results
      .filter((w) => w && w.title)
      .map((w) => {
        const authors = (w.authorships || []).slice(0, 2).map((a) => a?.author?.display_name).filter(Boolean).join(', ');
        const venue = w.primary_location?.source?.display_name || '';
        const isPreprint = /arxiv|biorxiv|medrxiv|ssrn|preprint/i.test(venue);
        return {
          title: `${w.title}${w.publication_year ? ` (${w.publication_year})` : ''}${authors ? ` — ${authors}` : ''}`,
          sourceType: isPreprint ? 'Preprint' : 'Peer-reviewed / Scholarly (OpenAlex)',
          url: w.doi ? String(w.doi) : '',
          snippet: venue ? `Published in ${venue}` : 'Indexed scholarly work'
        };
      });
  } catch {
    return [];
  }
}

async function buildEvidenceContext({ queryText, userId = null }) {
  const rawTrim = String(queryText || '').trim();
  const isGreetingOnly = /^(?:hi+|hello+|hey+|namaste|నమస్తే|नमस्ते|good\s+(?:morning|afternoon|evening))[\s!.,?]*$/i.test(rawTrim);
  const terms = isGreetingOnly ? [] : extractSearchTerms(queryText);
  if (isGreetingOnly || terms.length === 0) {
    return { citations: [], contextLines: 'No live external or vault citations were retrieved for this query.', systemInstruction: '' };
  }
  const searchStr = terms.join(' ').trim();

  const [vaultEntries, wikiHit, openAlexHits] = await Promise.all([
    typeof db.getKnowledgeVault === 'function' ? db.getKnowledgeVault(userId).catch(() => []) : Promise.resolve([]),
    fetchWikipediaSummary(searchStr),
    fetchOpenAlexWorks(searchStr)
  ]);

  const citations = [];

  // Match Knowledge Vault entries (Primary / Curated Interpretations)
  const matchedVault = (Array.isArray(vaultEntries) ? vaultEntries : [])
    .map((v) => {
      const hay = `${v.title} ${v.category} ${v.tags} ${v.content}`.toLowerCase();
      const hits = terms.filter((t) => hay.includes(t)).length;
      return { v, hits };
    })
    .filter((x) => x.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 3);

  for (const { v } of matchedVault) {
    citations.push({
      title: v.title,
      sourceType: /upanishad|gita|sutra|veda/i.test(`${v.title} ${v.source}`)
        ? 'Primary / Curated Text (Spici Vault)'
        : 'Interpretation / Curated Note (Spici Vault)',
      url: '',
      snippet: String(v.content || '').slice(0, 360)
    });
  }

  const relevantOpenAlex = openAlexHits.filter((w) => terms.filter((t) => String(w.title || '').toLowerCase().includes(t)).length >= (terms.length >= 2 ? 2 : 1));
  for (const w of relevantOpenAlex) citations.push(w);
  if (wikiHit) citations.push(wikiHit);

  const contextLines = citations.length
    ? citations.map((c, i) => `[${i + 1}] (${c.sourceType}) ${c.title}${c.url ? ` | ${c.url}` : ''}\nExcerpt: ${c.snippet}`).join('\n\n')
    : 'No live external or vault citations were retrieved for this query.';

  const systemInstruction = [
    'EVIDENCE COMPARISON ENGINE RULES (STRICT):',
    '1. NEVER fabricate verses, Sanskrit/Pali quotes, translations, paper titles, authors, journals, or DOIs. Only cite sources explicitly provided in RETRIEVED_EVIDENCE below or clearly state when none were retrieved.',
    '2. Explicitly distinguish Primary sources vs Historical/Philosophical interpretations, and Peer-reviewed research vs Preprints/Web.',
    `3. Begin or end with an explicit classification line: "Evidence Classification: <LABEL>" using EXACTLY ONE of these 6 labels: ${COMPARISON_CATEGORIES.join(' | ')}.`,
    '4. If retrieved evidence is empty or weak, classify as "Insufficient evidence" or "Historical or philosophical interpretation" rather than overclaiming.',
    '',
    'RETRIEVED_EVIDENCE:',
    contextLines
  ].join('\n');

  return { systemInstruction, citations };
}

function extractComparisonLabel(replyText = '') {
  const s = String(replyText || '');
  for (const label of COMPARISON_CATEGORIES) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(escaped, 'i').test(s)) return label;
  }
  return null;
}

module.exports = {
  COMPARISON_CATEGORIES,
  buildEvidenceContext,
  extractComparisonLabel
};
