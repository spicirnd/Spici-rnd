/**
 * SPICI Knowledge Bot (@SPICI) — Hindu Dharma (Vedas, Upanishads, Epics) x Modern Science
 * Responds only when explicitly mentioned with @SPICI, matching user style and language.
 */

const VAULT = [
  {
    key: 'vedas',
    source: 'Vedas (Rigveda · Rta & Ekam Sat) × Physics',
    tags: ['veda', 'vedas', 'vedic', 'rigveda', 'rta', 'ekam', 'sat', 'order', 'universal', 'pattern', 'rhythm', 'stars', 'atoms', 'universe', 'truth', 'sanatana', 'hindu'],
    casual: 'In the Vedas, Rta is the idea that the whole universe moves in one connected rhythm rather than random chaos. Physics sees the same thing through repeating symmetries, wave laws, and conservation rules across atoms and galaxies.',
    te: 'వేదాల ప్రకారం "ఋతం" అంటే ఈ విశ్వం అంతా ఒక క్రమబద్ధమైన లయతో నడుస్తోందని అర్థం — ఫిజిక్స్‌లో కూడా అణువుల నుంచి నక్షత్రాల వరకు ఇదే గణిత నియమాలు కనిపిస్తాయి.'
  },
  {
    key: 'upanishads',
    source: 'Upanishads (Sakshi Awareness) × Neuroscience',
    tags: ['upanishad', 'upanishads', 'consciousness', 'awareness', 'peace', 'peaceful', 'temple', 'quiet', 'mind', 'self', 'witness', 'sakshi', 'alone', 'walking', 'travel'],
    casual: 'The Upanishads call that quiet peace Witness Awareness (Sakshi) — stepping back from constant mental chatter. Neuroscience shows stepping away from noise lowers cortisol and lets your Default Mode Network connect ideas clearly.',
    te: 'ఉపనిషత్తులు దీన్నే "సాక్షి చైతన్యం" అంటాయి — ఆలోచనల రణగొణధ్వని తగ్గినప్పుడు మనసు ప్రశాంతమవుతుంది; సైన్స్ ప్రకారం అప్పుడు స్ట్రెస్ తగ్గి మెదడులో క్లారిటీ పెరుగుతుంది.'
  },
  {
    key: 'gita_karma',
    source: 'Bhagavad Gita (Karma Yoga) × Cognitive Psychology',
    tags: ['gita', 'bhagavad', 'karma', 'duty', 'result', 'results', 'worry', 'worrying', 'focus', 'work', 'effort', 'anxiety', 'fear', 'failure', 'productivity'],
    casual: 'In simple words, the Gita says give 100% to today’s task and stop stressing over things outside your control. Psychology confirms process-focused work cuts performance anxiety and helps your brain enter deep flow.',
    te: 'భగవద్గీత సింపుల్‌గా చెప్పేది ఇదే — ఫలితం గురించిన ఆందోళన పక్కన పెట్టి, ఇవాల్టి పనిపై పూర్తి శ్రద్ధ పెడితే భయం తగ్గి ఫోకస్ పెరుగుతుంది.'
  },
  {
    key: 'gita_calm',
    source: 'Bhagavad Gita (Sthitaprajna) × Emotional Regulation',
    tags: ['anger', 'angry', 'upset', 'ego', 'overthinking', 'calm', 'stress', 'cluttered', 'meditation', 'emotion', 'balance', 'steady', 'control'],
    casual: 'The Gita calls steadiness Sthitaprajna — pausing before reacting so clarity beats impulse. Research shows even a brief pause and slow breathing calm amygdala spikes and give your prefrontal cortex control back.',
    te: 'కోపం లేదా ఓవర్‌థింకింగ్ వచ్చినప్పుడు ఒక్క క్షణం ఆగి శ్వాస తీసుకుంటే, మనసు తిరిగి స్థిమితపడుతుంది — దీన్నే గీతలో స్థితప్రజ్ఞత అంటారు.'
  },
  {
    key: 'ramayana',
    source: 'Ramayana (Dharma & Integrity) × Behavioral Trust',
    tags: ['ramayana', 'rama', 'dharma', 'promise', 'promises', 'right', 'integrity', 'honest', 'truth', 'trust', 'ethics', 'values'],
    casual: 'The Ramayana teaches Dharma — keeping your word and doing what is right even when nobody is watching. Behavioral science shows steady values cut decision fatigue and build real self-respect and lasting trust.',
    te: 'ఎవరూ చూడకపోయినా ఇచ్చిన మాట నిలబెట్టుకోవడం, సత్యానికి కట్టుబడటమే రామాయణం చెప్పే ధర్మం — దీనివల్లే నిజమైన ఆత్మవిశ్వాసం, నమ్మకం కలుగుతాయి.'
  },
  {
    key: 'mahabharata',
    source: 'Mahabharata (Viveka) × Systems Thinking',
    tags: ['mahabharata', 'bharata', 'krishna', 'choice', 'choices', 'conflict', 'decision', 'complex', 'strategy', 'system'],
    casual: 'Mahabharata reminds us real-life choices are rarely simple — Viveka means pausing to see how one action ripples across people and time. Systems science calls this second-order thinking.',
    te: 'కష్టమైన నిర్ణయాలు తీసుకునే ముందు దానివల్ల వచ్చే దూరదృష్టి ఫలితాలను ఆలోచించడమే మహాభారతం చెప్పే వివేకం.'
  },
  {
    key: 'bhagavatam',
    source: 'Bhagavatam (Gratitude & Awe) × Psychology of Well-Being',
    tags: ['bhagavatam', 'happy', 'happier', 'gratitude', 'money', 'car', 'cars', 'simple', 'ego', 'humility', 'awe', 'wonder', 'life', 'meaning'],
    casual: 'Bhagavatam shows true joy comes from gratitude and feeling part of a living cosmos rather than chasing ego or things. Brain research confirms gratitude lowers stress rumination much longer than material upgrades.',
    te: 'డబ్బు, ఆడంబరాల కంటే ఉన్న జీవితం పట్ల కృతజ్ఞతతో ఉండటమే అసలైన ఆనందాన్ని ఇస్తుందని భాగవతం మరియు సైకాలజీ రెండూ చెప్తున్నాయి.'
  },
  {
    key: 'pranayama',
    source: 'Yoga Sutras (Pranayama) × Balban et al. (2023) Neuroscience',
    tags: ['breath', 'breathe', 'breathing', 'pranayama', 'vagus', 'nerve', 'forest', 'nature', 'trees', 'sleep', 'relax', 'calm', 'how'],
    casual: 'Slow nasal exhales (longer than inhales) directly stimulate the vagus nerve, slowing heart rate and signaling your nervous system to relax within minutes (Balban et al., 2023) — matching Yoga’s Chitta Vritti Nirodha.',
    te: 'నెమ్మదిగా ముక్కుతో శ్వాస వదలడం వల్ల వేగస్ నర్వ్ యాక్టివేట్ అయి కొన్ని నిమిషాల్లోనే గుండె వేగం, స్ట్రెస్ తగ్గుతాయని సైన్స్ మరియు యోగ రెండూ చూపిస్తున్నాయి.'
  },
  {
    key: 'cosmos',
    source: 'Puranic Cosmology (Vishnu & Shiva Damaru) × Astrophysics',
    tags: ['shiva', 'vishnu', 'damaru', 'tandava', 'cosmos', 'space', 'moon', 'big bang', 'vibration', 'energy', 'dream'],
    casual: 'Stories of Shiva’s Damaru and Vishnu’s cosmic dream capture creation emerging from vibration and rhythm — echoing modern cosmology’s view of early cosmic waves and energy transforming across time.',
    te: 'శివుని డమరుకం మరియు విష్ణుమూర్తి విశ్వ రూపం — ప్రకంపనలు, శక్తి చక్రాల నుంచి సృష్టి ఎలా మారుతుందో చూపే అద్భుతమైన ప్రతీకలు.'
  },
  {
    key: 'god_vs_ai',
    source: 'Hindu Philosophy (Source vs. Yantra) × Computer Science',
    tags: ['ai', 'conscious', 'consciousness', 'math', 'machine', 'god', 'creator', 'tool', 'bot', 'brain'],
    casual: 'AI is fast math, code, and weights running on silicon with zero felt consciousness — a sharp tool (Yantra) built by humans. Living awareness and cosmic creation are in an entirely different category.',
    te: 'AI అనేది మనిషి రాసిన కోడ్ మరియు లెక్కలతో నడిచే టూల్ మాత్రమే, దానికి చైతన్యం ఉండదు — మనిషి లోపలి స్పృహ పూర్తిగా వేరు.'
  }
];

function hasSpiciMention(text) {
  return /@spici\b/i.test(String(text || ''));
}

function isTeluguText(text) {
  return /[\u0C00-\u0C7F]/.test(String(text || ''));
}

function matchVault(queryText, category) {
  const cleaned = String(queryText || '').replace(/@spici\b/gi, ' ').toLowerCase().trim();
  const tokens = cleaned.split(/[\s,.;:!?'"()\-/]+/).filter((t) => t.length >= 2);
  let best = null;
  let bestScore = 0;

  for (const entry of VAULT) {
    let score = 0;
    for (const tag of entry.tags) {
      if (cleaned.includes(tag)) {
        score += tag.length >= 5 ? 3 : 2;
      } else {
        for (const tok of tokens) {
          if (tok.length >= 4 && (tag.startsWith(tok) || tok.startsWith(tag))) {
            score += 1;
          }
        }
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = entry;
    }
  }

  if (best && bestScore > 0) return best;
  return String(category || '').toLowerCase() === 'science'
    ? VAULT.find((v) => v.key === 'pranayama')
    : VAULT.find((v) => v.key === 'upanishads');
}

function generateReply(queryText, category = 'Spirituality') {
  const raw = String(queryText || '').trim();
  const entry = matchVault(raw, category);
  const telugu = isTeluguText(raw);
  const core = telugu ? entry.te : entry.casual;
  const isShortCasual = raw.replace(/@spici\b/gi, '').trim().length <= 85;
  return isShortCasual ? core : `${core} (${entry.source})`;
}

module.exports = {
  VAULT,
  hasSpiciMention,
  generateReply
};
