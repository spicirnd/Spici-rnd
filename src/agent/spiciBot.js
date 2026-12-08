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
    te: 'వేదాల ప్రకారం "ఋతం" అంటే ఈ విశ్వం అంతా ఒక క్రమబద్ధమైన లయతో నడుస్తోందని అర్థం — ఫిజిక్స్‌లో కూడా అణువుల నుంచి నక్షత్రాల వరకు ఇదే గణిత నియమాలు కనిపిస్తాయి.',
    hi: 'वेदों के अनुसार "ऋत" का अर्थ है कि पूरा ब्रह्मांड एक लयबद्ध व्यवस्था से चलता है — भौतिक विज्ञान में भी अणुओं से लेकर तारों तक यही सममिति और संरक्षण के नियम दिखते हैं।'
  },
  {
    key: 'upanishads',
    source: 'Upanishads (Sakshi Awareness) × Neuroscience',
    tags: ['upanishad', 'upanishads', 'consciousness', 'awareness', 'peace', 'peaceful', 'temple', 'quiet', 'mind', 'self', 'witness', 'sakshi', 'alone', 'walking', 'travel'],
    casual: 'The Upanishads call that quiet peace Witness Awareness (Sakshi) — stepping back from constant mental chatter. Neuroscience shows stepping away from noise lowers cortisol and lets your Default Mode Network connect ideas clearly.',
    te: 'ఉపనిషత్తులు దీన్నే "సాక్షి చైతన్యం" అంటాయి — ఆలోచనల రణగొణధ్వని తగ్గినప్పుడు మనసు ప్రశాంతమవుతుంది; సైన్స్ ప్రకారం అప్పుడు స్ట్రెస్ తగ్గి మెదడులో క్లారిటీ పెరుగుతుంది.',
    hi: 'उपनिषद इस शांत स्थिति को "साक्षी चेतना" कहते हैं — विचारों के शोर से थोड़ा पीछे हटना। न्यूरोसाइंस भी दिखाता है कि शोर से दूर रहने पर तनाव कम होता है और मन में स्पष्टता आती है।'
  },
  {
    key: 'gita_karma',
    source: 'Bhagavad Gita (Karma Yoga) × Cognitive Psychology',
    tags: ['gita', 'bhagavad', 'karma', 'duty', 'result', 'results', 'worry', 'worrying', 'focus', 'work', 'effort', 'anxiety', 'fear', 'failure', 'productivity'],
    casual: 'In simple words, the Gita says give 100% to today’s task and stop stressing over things outside your control. Psychology confirms process-focused work cuts performance anxiety and helps your brain enter deep flow.',
    te: 'భగవద్గీత సింపుల్‌గా చెప్పేది ఇదే — ఫలితం గురించిన ఆందోళన పక్కన పెట్టి, ఇవాల్టి పనిపై పూర్తి శ్రద్ధ పెడితే భయం తగ్గి ఫోకస్ పెరుగుతుంది.',
    hi: 'सरल शब्दों में गीता कहती है कि आज के काम पर 100% ध्यान दें और अपने नियंत्रण से बाहर के परिणामों की चिंता छोड़ दें। मनोविज्ञान भी मानता है कि प्रक्रिया पर ध्यान देने से डर घटता है और एकाग्रता बढ़ती है।'
  },
  {
    key: 'gita_calm',
    source: 'Bhagavad Gita (Sthitaprajna) × Emotional Regulation',
    tags: ['anger', 'angry', 'upset', 'ego', 'overthinking', 'calm', 'stress', 'cluttered', 'meditation', 'emotion', 'balance', 'steady', 'control'],
    casual: 'The Gita calls steadiness Sthitaprajna — pausing before reacting so clarity beats impulse. Research shows even a brief pause and slow breathing calm amygdala spikes and give your prefrontal cortex control back.',
    te: 'కోపం లేదా ఓవర్‌థింకింగ్ వచ్చినప్పుడు ఒక్క క్షణం ఆగి శ్వాస తీసుకుంటే, మనసు తిరిగి స్థిమితపడుతుంది — దీన్నే గీతలో స్థితప్రజ్ఞత అంటారు.',
    hi: 'क्रोध या अधिक सोच आने पर एक पल रुककर धीमी सांस लेने से मन फिर शांत और स्थिर हो जाता है — गीता में इसी को स्थितप्रज्ञता कहा गया है।'
  },
  {
    key: 'ramayana',
    source: 'Ramayana (Dharma & Integrity) × Behavioral Trust',
    tags: ['ramayana', 'rama', 'dharma', 'promise', 'promises', 'right', 'integrity', 'honest', 'truth', 'trust', 'ethics', 'values'],
    casual: 'The Ramayana teaches Dharma — keeping your word and doing what is right even when nobody is watching. Behavioral science shows steady values cut decision fatigue and build real self-respect and lasting trust.',
    te: 'ఎవరూ చూడకపోయినా ఇచ్చిన మాట నిలబెట్టుకోవడం, సత్యానికి కట్టుబడటమే రామాయణం చెప్పే ధర్మం — దీనివల్లే నిజమైన ఆత్మవిశ్వాసం, నమ్మకం కలుగుతాయి.',
    hi: 'जब कोई न देख रहा हो तब भी अपना वचन निभाना और सत्य पर टिके रहना ही रामायण का धर्म है — इसी से सच्चा आत्मसम्मान और विश्वास बनता है।'
  },
  {
    key: 'mahabharata',
    source: 'Mahabharata (Viveka) × Systems Thinking',
    tags: ['mahabharata', 'bharata', 'krishna', 'choice', 'choices', 'conflict', 'decision', 'complex', 'strategy', 'system'],
    casual: 'Mahabharata reminds us real-life choices are rarely simple — Viveka means pausing to see how one action ripples across people and time. Systems science calls this second-order thinking.',
    te: 'కష్టమైన నిర్ణయాలు తీసుకునే ముందు దానివల్ల వచ్చే దూరదృష్టి ఫలితాలను ఆలోచించడమే మహాభారతం చెప్పే వివేకం.',
    hi: 'कठिन निर्णय लेने से पहले रुककर यह देखना कि एक कदम का असर समय और लोगों पर क्या होगा, यही महाभारत का विवेक है।'
  },
  {
    key: 'bhagavatam',
    source: 'Bhagavatam (Gratitude & Awe) × Psychology of Well-Being',
    tags: ['bhagavatam', 'happy', 'happier', 'gratitude', 'money', 'car', 'cars', 'simple', 'ego', 'humility', 'awe', 'wonder', 'life', 'meaning'],
    casual: 'Bhagavatam shows true joy comes from gratitude and feeling part of a living cosmos rather than chasing ego or things. Brain research confirms gratitude lowers stress rumination much longer than material upgrades.',
    te: 'డబ్బు, ఆడంబరాల కంటే ఉన్న జీవితం పట్ల కృతజ్ఞతతో ఉండటమే అసలైన ఆనందాన్ని ఇస్తుందని భాగవతం మరియు సైకాలజీ రెండూ చెప్తున్నాయి.',
    hi: 'भागवतम और मनोविज्ञान दोनों बताते हैं कि दिखावे या चीज़ों के पीछे भागने के बजाय जीवन के प्रति कृतज्ञता रखना ही सच्चा सुख देता है।'
  },
  {
    key: 'pranayama',
    source: 'Yoga Sutras (Pranayama) × Balban et al. (2023) Neuroscience',
    tags: ['breath', 'breathe', 'breathing', 'pranayama', 'vagus', 'nerve', 'forest', 'nature', 'trees', 'sleep', 'relax', 'calm'],
    casual: 'Slow nasal exhales (longer than inhales) directly stimulate the vagus nerve, slowing heart rate and signaling your nervous system to relax within minutes (Balban et al., 2023) — matching Yoga’s Chitta Vritti Nirodha.',
    te: 'నెమ్మదిగా ముక్కుతో శ్వాస వదలడం వల్ల వేగస్ నర్వ్ యాక్టివేట్ అయి కొన్ని నిమిషాల్లోనే గుండె వేగం, స్ట్రెస్ తగ్గుతాయని సైన్స్ మరియు యోగ రెండూ చూపిస్తున్నాయి.',
    hi: 'नाक से धीरे-धीरे लंबी सांस छोड़ने से वेगस नर्व सक्रिय होती है और कुछ ही मिनटों में हृदय गति और तनाव कम हो जाते हैं — यही योग का प्राणायाम और आधुनिक विज्ञान दोनों दिखाते हैं।'
  },
  {
    key: 'cosmos',
    source: 'Puranic Cosmology (Vishnu & Shiva Damaru) × Astrophysics',
    tags: ['shiva', 'vishnu', 'damaru', 'tandava', 'cosmos', 'space', 'moon', 'big bang', 'vibration', 'energy', 'dream'],
    casual: 'Stories of Shiva’s Damaru and Vishnu’s cosmic dream capture creation emerging from vibration and rhythm — echoing modern cosmology’s view of early cosmic waves and energy transforming across time.',
    te: 'శివుని డమరుకం మరియు విష్ణుమూర్తి విశ్వ రూపం — ప్రకంపనలు, శక్తి చక్రాల నుంచి సృష్టి ఎలా మారుతుందో చూపే అద్భుతమైన ప్రతీకలు.',
    hi: 'शिव का डमरू और विष्णु का विश्वरूप यह दर्शाते हैं कि ब्रह्मांड कंपन और ऊर्जा के चक्रों से बनता और बदलता है — आधुनिक खगोल विज्ञान भी प्रारंभिक ब्रह्मांडीय तरंगों की यही बात करता है।'
  },
  {
    key: 'god_vs_ai',
    source: 'Hindu Philosophy (Source vs. Yantra) × Computer Science',
    tags: ['ai', 'conscious', 'consciousness', 'math', 'machine', 'god', 'creator', 'tool', 'bot', 'brain'],
    casual: 'AI is fast math, code, and weights running on silicon with zero felt consciousness — a sharp tool (Yantra) built by humans. Living awareness and cosmic creation are in an entirely different category.',
    te: 'AI అనేది మనిషి రాసిన కోడ్ మరియు లెక్కలతో నడిచే టూల్ మాత్రమే, దానికి చైతన్యం ఉండదు — మనిషి లోపలి స్పృహ పూర్తిగా వేరు.',
    hi: 'AI केवल कोड और गणित पर चलने वाला एक उपयोगी उपकरण (यंत्र) है, उसमें कोई चेतना नहीं होती — जीवित चेतना और सृष्टि उससे बिल्कुल अलग हैं।'
  }
];

function hasSpiciMention(text) {
  return /@spici\b/i.test(String(text || ''));
}

function isTeluguText(text) {
  return /[\u0C00-\u0C7F]/.test(String(text || '')) || /\b(ela|enti|cheppu|telugu|gurinchi|manishi|enduku|avunu|kadu|naku|manam|cheyali|matladu)\b/i.test(String(text || ''));
}

function isHindiText(text) {
  return /[\u0900-\u097F]/.test(String(text || '')) || /\b(kya|kaise|batao|hindi|kyon|bhagwan|samjhao|namaste)\b/i.test(String(text || ''));
}

function matchVault(queryText, category = 'Spirituality', strict = false) {
  const cleaned = String(queryText || '').replace(/@spici\b/gi, ' ').toLowerCase().trim();
  const tokens = cleaned
    .split(/[\s,.;:!?'"()/#\-]+/)
    .filter((t) => t.length >= 2);

  let best = null;
  let bestScore = 0;

  for (const entry of VAULT) {
    let score = 0;
    for (const tag of entry.tags) {
      if (tag.includes(' ') ? cleaned.includes(tag) : tokens.includes(tag)) {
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
  if (strict) return null;
  return String(category || '').toLowerCase() === 'science'
    ? VAULT.find((v) => v.key === 'pranayama')
    : VAULT.find((v) => v.key === 'upanishads');
}

function generateReply(queryText, category = 'Spirituality', strict = false, preferredLang = '') {
  const raw = String(queryText || '').trim();
  const entry = matchVault(raw, category, strict);
  if (!entry) return '';
  const telugu = isTeluguText(raw) || (!isHindiText(raw) && String(preferredLang).startsWith('te'));
  const hindi = !telugu && (isHindiText(raw) || String(preferredLang).startsWith('hi'));
  const defMatch = hindi ? DEFAULT_KNOWLEDGE_VAULT.find((d) => d.source === entry.source || d.title.toLowerCase().includes(entry.key)) : null;
  const core = telugu
    ? entry.te
    : hindi
      ? (entry.hi || (defMatch && defMatch.contentHi) || entry.casual)
      : entry.casual;
  const isShortCasual = raw.replace(/@spici\b/gi, '').trim().length <= 85;
  return isShortCasual ? core : `${core} (${entry.source})`;
}

const DEFAULT_KNOWLEDGE_VAULT = [
  {
    id: 'kv-1',
    title: 'God, Inner Stillness & Lived Truth',
    category: 'Spirituality',
    tags: 'god, spirituality, truth, awareness, consciousness, దేవుడు, ఆధ్యాత్మికత, भगवान, आध्यात्म, ईश्वर, सत्य',
    content: 'We cannot deny the Supreme Truth just because tools cannot measure it yet. Quiet inner stillness reveals clarity beyond ego and mental noise.',
    contentTe: 'పరికరాలు కొలవలేనంత మాత్రాన దేవుడు లేడని చెప్పలేము. నిశ్శబ్ద ధ్యానం ద్వారా లోపలి స్పష్టత, నిజమైన ఆధ్యాత్మిక సత్యం తెలుస్తాయి.',
    contentHi: 'केवल इसलिए कि विज्ञान हर चीज़ माप नहीं सकता, ईश्वर के सत्य से इनकार नहीं किया जा सकता। आंतरिक शांति मन के शोर से परे सत्य का अनुभव कराती है।',
    source: 'Spici Founder Notes • Vanam Shiva Kumar'
  },
  {
    id: 'kv-2',
    title: 'Morning Breathwork & Brain Focus (Experiment #01)',
    category: 'Science',
    tags: 'breathwork, meditation, focus, neuroscience, vagus, stress, ధ్యానం, శ్వాస, ध्यान, सांस, प्राणायाम',
    content: '10 minutes of slow nasal exhale breathing (4s inhale, 6s exhale) calms the nervous system and steadies working memory before deep work.',
    contentTe: 'రోజుకు 10 నిమిషాలు నెమ్మదిగా శ్వాస (4సె ఇన్‌హేల్, 6సె ఎక్స్‌హేల్) తీసుకుంటే నరాల వ్యవస్థ ప్రశాంతంగా మారి, స్ట్రెస్ తగ్గి ఏకాగ్రత పెరుగుతుంది.',
    contentHi: 'सुबह 10 मिनट धीमी सांस लेने (4 सेकंड अंदर, 6 सेकंड बाहर) से तंत्रिका तंत्र शांत होता है और एकाग्रता मजबूत होती है।',
    source: 'Balban et al. (2023), Cell Reports Medicine & Spici R&D Log #01'
  },
  {
    id: 'kv-3',
    title: 'Physics, Quantum Curiosity & AI Denoising',
    category: 'Science',
    tags: 'quantum, physics, ai, cosmos, optics, universe, science, సైన్స్, విజ్ఞానం, विज्ञान, क्वांटम, भौतिकी',
    content: 'Adaptive optics and AI denoising help Earth observatories recover crisp starlight—showing how scientific tools extend human perception.',
    contentTe: 'అడాప్టివ్ ఆప్టిక్స్ మరియు AI వల్ల టెలిస్కోపులు నక్షత్రాల కాంతిని స్పష్టంగా చూస్తాయి — ఇదే సైన్స్ మన అవగాహనను పెంచే విధానం.',
    contentHi: 'अडेप्टिव ऑप्टिक्स और AI की मदद से दूरबीनें दूर के तारों को स्पष्ट देख पाती हैं — विज्ञान मानव सीमाओं को आगे बढ़ाता है।',
    source: 'ESO Adaptive Optics & Spici Science Digest'
  },
  {
    id: 'kv-4',
    title: 'Spici Founding Charter (27/11/2026)',
    category: 'Spici Vision',
    tags: 'spici, founder, founded, started, created, shiva, india, limitation, learning, charter, 27/11/2026, స్పిసి, స్పైసీ, స్థాపన, स्पिसी',
    content: 'Spici (Spirituality + Science, Est. 27/11/2026 in India by Vanam Shiva Kumar) unites inner inquiry and verified science beyond human limitation.',
    contentTe: 'Spici (Spirituality + Science) ను 27/11/2026 న భారతదేశంలో వనం శివ కుమార్ స్థాపించారు. ఆధ్యాత్మికత, సైన్స్ కలిపి పరిమితులను అధిగమించడమే లక్ష్యం.',
    contentHi: 'Spici की स्थापना 27/11/2026 को भारत में वनम शिव कुमार ने की। इसका लक्ष्य आंतरिक शांति और प्रमाणित विज्ञान को जोड़ना है।',
    source: 'Spici Founding Charter • Telangana, India'
  },
  {
    id: 'kv-5',
    title: 'Core Principle: Duty & Unshakable Integrity',
    category: 'Morals & Dharma',
    tags: 'duty, dharma, integrity, promise, truth, honor, right, wrong, ethics, character, moral, morals, నీతి, ధర్మం, సత్యం, कर्तव्य, धर्म, सत्य',
    content: 'True strength is choosing what is right over what is comfortable, keeping your word even when it costs you, and protecting trust without compromise.',
    contentTe: 'సుఖం కంటే ధర్మానికి, సత్యానికి కట్టుబడి ఉండటమే నిజమైన బలం — కష్టమైనా ఇచ్చిన మాట నిలబెట్టుకోవడంలోనే నిజమైన విలువ ఉంటుంది.',
    contentHi: 'सच्ची शक्ति सुख के बजाय सही और सत्य को चुनने में है — कठिन समय में भी अपना वचन और ईमानदारी निभाना ही धर्म है।',
    source: 'Spici Core Moral Principle'
  },
  {
    id: 'kv-6',
    title: 'Core Principle: Selfless Action Without Anxiety',
    category: 'Morals & Dharma',
    tags: 'karma, action, work, effort, result, anxiety, fear, failure, success, purpose, కర్మ, పని, ఫలితం, భయం, कर्म, फल, सफलता, असफलता',
    content: 'Give 100% honest effort to your present duty and release attachment to outcomes. Mastery grows when work is done with clarity rather than fear or ego.',
    contentTe: 'మీ పూర్తి శక్తితో నిజాయితీగా పని చేయండి, ఫలితం గురించిన భయాన్ని వదిలేయండి. అహంకారం, ఆందోళన లేని పనే ఉత్తమ ఫలితాన్ని ఇస్తుంది.',
    contentHi: 'अपने कर्म को पूरी ईमानदारी से करें और परिणाम की चिंता छोड़ दें। बिना भय और अहंकार के किया गया प्रयास ही श्रेष्ठ होता है।',
    source: 'Spici Core Moral Principle'
  },
  {
    id: 'kv-7',
    title: 'Core Principle: Calm Steadiness & Self-Mastery',
    category: 'Morals & Dharma',
    tags: 'anger, ego, greed, calm, balance, equanimity, peace, mind, control, కోపం, అహంకారం, శాంతి, మనస్సు, क्रोध, अहंकार, शांति, मन',
    content: 'Anger, greed, and pride cloud judgment. A steady mind treats praise and blame equally, responding with patience instead of impulse.',
    contentTe: 'కోపం, లోభం, అహంకారం ఆలోచనను చెడగొడతాయి. విజయం మరియు ఓటమిని సమానంగా చూసే ప్రశాంత మనస్సే జీవితాన్ని గెలుస్తుంది.',
    contentHi: 'क्रोध, लोभ और अहंकार बुद्धि को भ्रमित करते हैं। शांत और स्थिर मन सुख-दुख में समान रहकर सही निर्णय लेता है।',
    source: 'Spici Core Moral Principle'
  },
  {
    id: 'kv-8',
    title: 'Core Principle: Compassion, Humility & Service',
    category: 'Morals & Dharma',
    tags: 'love, compassion, kindness, humble, humility, service, help, life, devotion, దయ, ప్రేమ, సేవ, వినయం, करुणा, प्रेम, सेवा, विनम्रता',
    content: 'Knowledge without humility breeds pride. Seeing the same quiet truth in every being turns daily life into selfless service and gratitude.',
    contentTe: 'వినయం లేని జ్ఞానం అహంకారాన్ని పెంచుతుంది. ప్రతి జీవిలో ఒకే సత్యాన్ని చూస్తూ కృతజ్ఞతతో, దయతో సేవ చేయడమే నిజమైన జీవనం.',
    contentHi: 'विनम्रता के बिना ज्ञान अहंकार बन जाता है। हर प्राणी में एक ही सत्य देखकर करुणा और सेवा भाव से जीना ही सच्चा जीवन है।',
    source: 'Spici Core Moral Principle'
  }
];

module.exports = {
  VAULT,
  DEFAULT_KNOWLEDGE_VAULT,
  hasSpiciMention,
  matchVault,
  generateReply
};
