/**
 * Live Science Research Module
 * Uses native Node 20 fetch (zero external packages) with a 15-minute in-memory Map cache.
 */

const STRIP_TERMS = [
  'yoga sutras',
  'nasadiya',
  'sukta',
  'rigveda',
  'vedas',
  'upanishads',
  'patanjali',
  'sankhya',
  'gita',
  'what',
  'does',
  'say',
  'before',
  'compare',
  'versus'
];

function cleanScienceQuery(rawQuery) {
  const raw = String(rawQuery || '').trim();
  if (!raw) return '';
  let cleaned = raw;
  for (const term of STRIP_TERMS) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    cleaned = cleaned.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), ' ');
  }
  cleaned = cleaned.replace(/[?!.,;:]+/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || raw;
}

const CACHE_TTL_MS = 15 * 60 * 1000;
const scienceCache = new Map();

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function reconstructAbstract(invertedIndex) {
  if (!invertedIndex || typeof invertedIndex !== 'object') return '';
  const words = [];
  for (const [word, positions] of Object.entries(invertedIndex)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      words[pos] = word;
    }
  }
  return words.filter(Boolean).join(' ').slice(0, 320);
}

async function fetchOpenAlex(query, limit) {
  try {
    const url = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=${limit}&sort=cited_by_count:desc`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'SpiciAI/1.0' },
      signal: AbortSignal.timeout(6000)
    });
    if (!res.ok) return [];
    const data = await res.json();
    const results = Array.isArray(data?.results) ? data.results : [];
    return results.map((w) => {
      const authors = Array.isArray(w.authorships)
        ? w.authorships
            .slice(0, 3)
            .map((a) => a?.author?.display_name)
            .filter(Boolean)
            .join(', ')
        : '';
      const peerReviewed = w.primary_location?.source?.type === 'journal';
      return {
        title: String(w.title || 'Untitled').trim(),
        authors: authors || 'Unknown',
        year: w.publication_year || null,
        source: w.primary_location?.source?.display_name || 'OpenAlex',
        peer_reviewed: peerReviewed,
        evidence_tag: peerReviewed ? 'peer-reviewed' : 'scholarly-work',
        cited_by_count: Number(w.cited_by_count || 0),
        url: w.doi ? `https://doi.org/${String(w.doi).replace(/^https?:\/\/doi\.org\//i, '')}` : (w.id || ''),
        summary: reconstructAbstract(w.abstract_inverted_index) || String(w.title || '').trim()
      };
    });
  } catch {
    return [];
  }
}

async function fetchArxiv(query) {
  try {
    const url = `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(query)}&start=0&max_results=2`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'SpiciAI/1.0' },
      signal: AbortSignal.timeout(6000)
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) || [];
    return entries.map((entry) => {
      const titleMatch = entry.match(/<title>([\s\S]*?)<\/title>/);
      const summaryMatch = entry.match(/<summary>([\s\S]*?)<\/summary>/);
      const publishedMatch = entry.match(/<published>(\d{4})/);
      const idMatch = entry.match(/<id>([\s\S]*?)<\/id>/);
      const authorMatches = [...entry.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/g)];
      const authors = authorMatches
        .slice(0, 3)
        .map((m) => decodeXmlEntities(m[1]))
        .filter(Boolean)
        .join(', ');
      return {
        title: decodeXmlEntities(titleMatch ? titleMatch[1] : 'Untitled'),
        authors: authors || 'Unknown',
        year: publishedMatch ? Number(publishedMatch[1]) : null,
        source: 'arXiv',
        peer_reviewed: false,
        evidence_tag: 'preprint',
        cited_by_count: 0,
        url: decodeXmlEntities(idMatch ? idMatch[1] : ''),
        summary: decodeXmlEntities(summaryMatch ? summaryMatch[1] : '').slice(0, 320)
      };
    });
  } catch {
    return [];
  }
}

async function searchLiveScience(query, limit = 3) {
  const cleanQuery = cleanScienceQuery(query);
  if (!cleanQuery) return [];

  const cacheKey = `${cleanQuery.toLowerCase()}::${limit}`;
  const cached = scienceCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data;
  }

  const [openAlexResults, arxivResults] = await Promise.all([
    fetchOpenAlex(cleanQuery, limit),
    fetchArxiv(cleanQuery)
  ]);

  const combined = [...openAlexResults, ...arxivResults];
  scienceCache.set(cacheKey, { ts: Date.now(), data: combined });
  return combined;
}

function formatScienceContext(papers) {
  if (!Array.isArray(papers) || !papers.length) {
    return 'No live scientific papers retrieved for this query.';
  }
  return papers
    .map((p, idx) => {
      const reviewLabel = p.peer_reviewed ? 'Peer-Reviewed' : `Preprint (${p.evidence_tag || 'unreviewed'})`;
      const yearStr = p.year ? ` (${p.year})` : '';
      const citeStr = p.cited_by_count ? ` | Cited by: ${p.cited_by_count}` : '';
      return `${idx + 1}. [${reviewLabel}] ${p.title}${yearStr} — ${p.authors} | Source: ${p.source}${citeStr} | URL: ${p.url}\n   Summary: ${p.summary}`;
    })
    .join('\n');
}

module.exports = {
  cleanScienceQuery,
  searchLiveScience,
  formatScienceContext
};
