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
  'versus',
  'can',
  'you',
  'for',
  'me',
  'tell',
  'about',
  'how',
  'why',
  'who',
  'when',
  'where',
  'which',
  'explain',
  'features',
  'spici',
  'the',
  'and',
  'with',
  'from',
  'that',
  'this',
  'are',
  'effect',
  'effects',
  'relation',
  'relationship',
  'between',
  'kya',
  'hai',
  'aur',
  'ka',
  'ki',
  'ke',
  'enti',
  'ela',
  'valla',
  'cheppu',
  'gurinchi'
];

const INDIC_TO_SCIENCE_TERMS = [
  [/ధ్యానం|ధ్యాన|ध्यान|dhyana|dhyan/gi, 'meditation'],
  [/మెదడు|మెదడుపై|मस्तिष्क|दिमाग/gi, 'brain neuroscience'],
  [/ప్రాణాయామం|శ్వాస|प्राणायाम|सांस|pranayam/gi, 'pranayama slow breathing'],
  [/యోగా|యోగ|योग/gi, 'yoga'],
  [/ఆందోళన|ఒత్తిడి|तनाव|चिंता/gi, 'stress anxiety'],
  [/నిద్ర|नींद/gi, 'sleep'],
  [/హృదయ|గుండె|दिल|हृदय/gi, 'heart rate variability'],
  [/ఆత్మ|చేతన|आत्मा|चेतना/gi, 'consciousness'],
  [/మనస్సు|మనసుకు|మనసు|मन/gi, 'mind cognition'],
  [/విశ్వం|సృష్టి|ब्रह्मांड|सृष्टि/gi, 'cosmology universe'],
  [/విజ్ఞానం|సైన్స్|శాస్త్ర|विज्ञान/gi, 'science']
];

function cleanScienceQuery(rawQuery) {
  const raw = String(rawQuery || '').trim();
  if (!raw) return '';

  const mappedTerms = [];
  for (const [re, eng] of INDIC_TO_SCIENCE_TERMS) {
    if (re.test(raw)) {
      mappedTerms.push(eng);
    }
  }

  // Extract ASCII words and strip stopwords/scriptural filler terms
  let asciiPart = raw.replace(/[^\x20-\x7E]/g, ' ');
  for (const term of STRIP_TERMS) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    asciiPart = asciiPart.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), ' ');
  }
  asciiPart = asciiPart.replace(/[?!.,;:()[\]"']+/g, ' ').replace(/\s+/g, ' ').trim();
  const asciiTokens = asciiPart
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !/^\d+$/.test(w));

  const combined = Array.from(new Set([...mappedTerms.join(' ').split(/\s+/), ...asciiTokens]))
    .filter(Boolean)
    .slice(0, 6);

  return combined.join(' ').trim();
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
    const url = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&filter=type:article,is_retracted:false&sort=relevance_score:desc&per-page=${limit}`;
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
    const terms = String(query || '').trim().split(/\s+/).filter(Boolean).slice(0, 3);
    const searchQuery = terms.length > 1
      ? terms.map((t) => `all:${encodeURIComponent(t)}`).join('+AND+')
      : `all:${encodeURIComponent(query)}`;
    const url = `https://export.arxiv.org/api/query?search_query=${searchQuery}&start=0&max_results=2`;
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

  const queryTokens = cleanQuery
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !['science', 'effects', 'effect'].includes(w));

  const minMatches = queryTokens.length >= 2 ? 2 : 1;
  const combined = [...openAlexResults, ...arxivResults].filter((paper) => {
    if (!queryTokens.length) return false;
    const titleLow = String(paper.title || '').toLowerCase();
    const hay = `${titleLow} ${paper.summary || ''}`.toLowerCase();
    if (queryTokens.filter((tok) => hay.includes(tok)).length < minMatches) return false;
    if (/live\s*stream|autoethnograph|xgboost|you only look once|few-shot learners/i.test(titleLow)) return queryTokens.some((tok) => /stream|xgboost|yolo|llm/.test(tok));
    return true;
  });
  scienceCache.set(cacheKey, { ts: Date.now(), data: combined });
  return combined;
}

function formatScienceContext(papers) {
  if (!Array.isArray(papers) || !papers.length) {
    return '';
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
