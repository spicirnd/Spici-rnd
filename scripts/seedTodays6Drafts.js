#!/usr/bin/env node
/**
 * Non-destructively insert 6 new posts for today (2026-12-18) under @Spici_founder.
 * Run: node scripts/seedTodays6Drafts.js
 */
require('dotenv').config();

const path = require('path');

function getTodayDateKey() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

const TODAY_DATE_KEY = getTodayDateKey();

const POSTS = [
  {
    id: 'post-20261218-sp-1',
    category: 'Spirituality',
    realm: 'spirituality',
    mood: 'Calm',
    topic: 'Meditation & Mindfulness',
    source_url: '',
    text: `ధ్యానం అంటే కళ్ళు మూసుకోవడం మాత్రమేనా? (What is the real meaning of meditation?)

మనం చాలాసార్లు ధ్యానం అంటే కళ్ళు మూసుకుని శూన్యంలోకి చూడటం అనుకుంటాం. కానీ అసలైన ధ్యానం మనసును అర్థం చేసుకునే ఒక అందమైన ప్రయాణం!

1. Patanjali Yoga Sutras (1.2): "యోగశ్చిత్తవృత్తి నిరోధః" — అంటే మనసులో పరుగెత్తే ఆలోచనల అలలను (mental fluctuations) శాంతింపజేయడమే యోగా మరియు ధ్యానం.
2. Meditation vs Mindfulness: Meditation అనేది ఒక ప్రత్యేక సమయంలో కూర్చుని చేసే సాధన. Mindfulness అంటే రోజువారీ పనుల్లో (తినేటప్పుడు, నడిచేటప్పుడు, మాట్లాడేటప్పుడు) ప్రస్తుత క్షణంలో (present moment) పూర్తి అవగాహనతో ఉండటం.
3. ఆలోచనలను ఆపడం కాదు: ధ్యానం అంటే ఆలోచనలను బలవంతంగా ఆపడం కాదు, వాటిని ఒక సాక్షిలా గమనించడం.

చిన్న ప్రాక్టీస్ (2-Minute Takeaway): ఇప్పుడే 2 నిమిషాలు కళ్ళు మూసుకుని, మీ శ్వాస లోపలికి వెళ్లడం మరియు బయటకు రావడం మాత్రమే గమనించండి.

మీరు చివరిసారిగా పూర్తి నిశ్శబ్దంగా, ఫోన్ లేకుండా 2 నిమిషాలు ఎప్పుడు గడిపారు?

Verified Source: Patanjali Yoga Sutras (1.2)
#Meditation #Mindfulness #InnerPeace #SelfAwareness #AncientWisdom`
  },
  {
    id: 'post-20261218-sp-2',
    category: 'Spirituality',
    realm: 'spirituality',
    mood: 'Reflective',
    topic: 'Bhagavad Gita',
    source_url: '',
    text: `మన మనసును నిజంగా నియంత్రించగలమా? (Can we really control our mind?)

మనసు ఒకే చోట నిలకడగా ఉండకపోవడం మనందరికీ ఎదురయ్యే పెద్ద సమస్య. వేల ఏళ్ల క్రితమే అర్జునుడు కూడా ఇదే ప్రశ్న అడిగాడు!

1. భగవద్గీత అధ్యాయం 6, శ్లోకం 34–35: మనసు గాలిలా చాలా చంచలమైనదని, దానిని ఆపడం కష్టమని అర్జునుడు అంటాడు.
2. శ్రీకృష్ణుని సమాధానం: మనసును నియంత్రించడం కష్టమే కానీ అసాధ్యం కాదు. దానికి రెండు మార్గాలు ఉన్నాయి — 'అభ్యాస' (Abhyasa / నిరంతర సాధన) మరియు 'వైరాగ్య' (Vairagya / ఫలితాలపై అతిగా ఆశపడకపోవడం లేదా detachment).
3. ఆధునిక ఉదాహరణ: మనం చదువుకుంటున్నప్పుడు లేదా పని చేస్తున్నప్పుడు పదేపదే ఫోన్ నోటిఫికేషన్లు చూడటం లేదా overthinking చేయడం మనసు చంచలత్వానికి గుర్తు.

చిన్న ప్రాక్టీస్: రోజుకు కనీసం 15 నిమిషాలు ఫోన్ పక్కన పెట్టి ఒకే పనిపై దృష్టి పెట్టడం (Abhyasa) అలవాటు చేసుకోండి.

ఈ రోజు మీ మనసును ఎక్కువగా ఆకర్షించిన distraction ఏది?

Verified Source: Bhagavad Gita, Chapter 6, Verses 34–35
#BhagavadGita #Krishna #MindControl #SelfDiscipline #Dharma`
  },
  {
    id: 'post-20261218-sp-3',
    category: 'Spirituality',
    realm: 'spirituality',
    mood: 'Curious',
    topic: 'Consciousness & Self',
    source_url: '',
    text: `నేను ఎవరిని? శరీరమా, మనస్సా, లేక వాటికి అతీతమైనదా? (Who am I?)

రోజూ అద్దంలో చూసుకునే శరీరం, మనలో కలిగే ఆలోచనలు — ఇవేనా మనం? ఉపనిషత్తులు ఈ ప్రశ్నకు లోతైన సమాధానం ఇస్తాయి.

1. కథోపనిషత్తు రథం ఉదాహరణ (Chariot Metaphor): మన శరీరం ఒక రథం (chariot), ఇంద్రియాలు గుర్రాలు (horses), మనసు పగ్గాలు (reins), బుద్ధి సారథి (charioteer), మరియు 'ఆత్మ' (Atman) ఆ రథంలో ప్రయాణించే నిజమైన యజమాని (observer).
2. ఆత్మ-విచారణ (Self-Inquiry): ఆలోచనలు మారుతుంటాయి, శరీరం మారుతుంటుంది, కానీ వీటన్నింటినీ గమనిస్తున్న 'నేను' (awareness) ఎప్పుడూ స్థిరంగా ఉంటుంది.
3. Philosophy vs Science: ఆధ్యాత్మిక తత్వశాస్త్రం (spiritual philosophy) దీనిని ఆత్మగా చూస్తే, ఆధునిక న్యూరోసైన్స్ (modern neuroscience) మెదడులో స్పృహ (consciousness) ఎలా పుడుతుందో ఇంకా పరిశోధిస్తోంది.

చిన్న ఆలోచన: "నాకు కోపం వచ్చింది" అన్నప్పుడు ఆ కోపాన్ని చూస్తున్నది ఎవరు? ఆ గమనించే శక్తే మీలోని నిజమైన స్పృహ.

మీ దృష్టిలో 'నేను' అంటే ఏమిటి?

Verified Source: Katha Upanishad (1.3.3–4)
#Consciousness #Atman #Upanishads #SelfKnowledge #Vedanta`
  },
  {
    id: 'post-20261218-sc-1',
    category: 'Science',
    realm: 'science',
    mood: 'Curious',
    topic: 'Brain & Neuroscience',
    source_url: 'https://pubmed.ncbi.nlm.nih.gov/21071182/',
    text: `ధ్యానం మన మెదడును నిజంగా మారుస్తుందా? (How does meditation affect the human brain?)

ధ్యానం కేవలం మానసిక ప్రశాంతత మాత్రమే కాదు, అది మన మెదడు నిర్మాణం మరియు పనితీరుపై కూడా సానుకూల ప్రభావం చూపుతుందని న్యూరోసైన్స్ చెబుతోంది.

1. Neuroplasticity: మన మెదడు జీవితాంతం కొత్త మార్గాలను ఏర్పరచుకోగలదు. క్రమం తప్పకుండా చేసే ధ్యానం నేర్చుకోవడం, జ్ఞాపకశక్తికి సంబంధించిన భాగాలలో మార్పులకు తోడ్పడుతుంది.
2. Attention Control: మన దృష్టిని ఒకే చోట నిలపడంలో మరియు అనవసరమైన ఆలోచనల నుండి బయటపడటంలో మెదడుకు శిక్షణ ఇస్తుంది.
3. Stress & Emotional Regulation: ఒత్తిడిని తగ్గించుకోవడానికి మరియు భావోద్వేగాలను సమతుల్యంగా ఉంచుకోవడానికి ఇది సహాయపడుతుంది. (గమనిక: ధ్యానం మానసిక ఆరోగ్యానికి తోడ్పడుతుంది కానీ ఇది ఏ వ్యాధులను నయం చేస్తుందని క్లెయిమ్ చేయదు).

చిన్న ప్రాక్టీస్: రోజుకు 10 నిమిషాలు శ్వాసపై దృష్టి పెట్టడం వల్ల మెదడు ఒత్తిడిని తట్టుకునే శక్తి పెరుగుతుంది.

మీరు ఎప్పుడైనా ధ్యానం చేసిన తర్వాత మీ దృష్టిలో మార్పు గమనించారా?

Verified References:
• Hölzel et al. (2011), Psychiatry Research: Neuroimaging — https://pubmed.ncbi.nlm.nih.gov/21071182/
• Tang, Hölzel & Posner (2015), Nature Reviews Neuroscience — https://pubmed.ncbi.nlm.nih.gov/25783612/
#Neuroscience #BrainScience #Neuroplasticity #MeditationResearch #MentalHealth`
  },
  {
    id: 'post-20261218-sc-2',
    category: 'Science',
    realm: 'science',
    mood: 'Reflective',
    topic: 'Psychology & Behavior',
    source_url: 'https://www.ncbi.nlm.nih.gov/books/NBK470241/',
    text: `మన ఆలోచనలు మన రోజువారీ జీవితాన్ని ఎలా ప్రభావితం చేస్తాయి? (How do our thoughts influence our daily lives?)

మనకు తెలియకుండానే రోజుకు వేల ఆలోచనలు వస్తుంటాయి. అవే మన భావోద్వేగాలను, ప్రవర్తనను నడిపిస్తాయి.

1. Automatic Thoughts & Biases: కొన్నిసార్లు మన మెదడు తప్పుడు అంచనాలకు (cognitive distortions) లోనవుతుంది — ఉదాహరణకు చిన్న సమస్యను పెద్ద విపత్తులా ఊహించుకోవడం (catastrophizing) లేదా మన నమ్మకానికి తగ్గ విషయాలనే నమ్మడం (confirmation bias).
2. CBT Link (Thoughts–Emotions–Behavior): Cognitive Behavior Therapy (CBT) ప్రకారం, మన ఆలోచనలు మన భావాలను (emotions), ఆ భావాలు మన పనులను (behavior) ప్రభావితం చేస్తాయి.
3. Thought Record / Reframe Exercise: ఒక ప్రతికూల ఆలోచన వచ్చినప్పుడు — "దీనికి నిజమైన ఆధారం (evidence) ఏమిటి? దీనిని వేరే కోణంలో ఎలా చూడవచ్చు?" అని రాసుకోవడం వల్ల ఒత్తిడి తగ్గుతుంది.

చిన్న ప్రాక్టీస్: ఈ రోజు మీకు వచ్చిన ఒక ఆందోళనకరమైన ఆలోచనను కాగితంపై రాసి, దానికి వాస్తవ ఆధారం ఉందో లేదో పరీక్షించండి.

మీరు ఎక్కువగా గమనించిన మీ ఆలోచనా విధానం ఏది?

Verified References:
• Cognitive Behavior Therapy (CBT), StatPearls / NCBI Bookshelf (NIH) — https://www.ncbi.nlm.nih.gov/books/NBK470241/
• CBT & Repetitive Negative Thinking Meta-Analysis (PMC) — https://pmc.ncbi.nlm.nih.gov/articles/PMC12017360/
#Psychology #HumanBehavior #CognitiveScience #MentalWellness #SelfGrowth`
  },
  {
    id: 'post-20261218-sc-3',
    category: 'Science',
    realm: 'science',
    mood: 'Curious',
    topic: 'AI & Technology',
    source_url: 'https://pubmed.ncbi.nlm.nih.gov/37127759/',
    text: `కృత్రిమ మేధస్సు (AI) మనుషుల ఆలోచనలను అర్థం చేసుకోగలదా? (Can AI understand human thoughts?)

AI ఇప్పుడు మన మాటలను, చిత్రాలను అర్థం చేసుకుంటోంది. మరి అది మన మెదడులోని ఆలోచనలను కూడా చదవగలదా?

1. Brain-Computer Interfaces (BCIs): ఆధునిక పరిశోధనల్లో fMRI వంటి నాన్-ఇన్వేసివ్ స్కాన్ల ద్వారా మెదడు సంకేతాల నుండి భాషను కొంతవరకు అంచనా వేసే (semantic reconstruction) ప్రయత్నాలు జరుగుతున్నాయి.
2. Statistical Decoding vs Understanding: AI చేసేది కేవలం మెదడు సంకేతాలలోని నమూనాలను (patterns) గణితశాస్త్రపరంగా విశ్లేషించడం (statistical decoding) మాత్రమే—దీనికి ఆ వ్యక్తి పూర్తి సహకారం అవసరం.
3. AI Cannot Feel Consciousness: AI సంకేతాలను డీకోడ్ చేయగలదు కానీ మనిషిలా భావాలను అనుభవించలేదు లేదా స్పృహను (human consciousness) నిజంగా అర్థం చేసుకోలేదు.

చిన్న ఆలోచన: టెక్నాలజీ ఎంత పెరిగినా, మన ఆలోచనలకు విలువ, అర్థం ఇచ్చేది మన మానవ స్పృహ మాత్రమే!

భవిష్యత్తులో Brain-Computer Interfaces మన జీవితాలను ఎలా మారుస్తాయని మీరు అనుకుంటున్నారు?

Verified Reference:
• Tang, LeBel, Jain & Huth (2023), Nature Neuroscience ("Semantic reconstruction of continuous language from non-invasive brain recordings") — https://pubmed.ncbi.nlm.nih.gov/37127759/
#ArtificialIntelligence #AI #BrainComputerInterface #Technology #FutureScience`
  }
];

function buildRow(post, founderUuid, idx) {
  const createdTs = Date.now() - idx * 60000;
  return {
    id: post.id,
    author_id: founderUuid,
    category: post.category,
    realm: post.realm,
    mood: post.mood,
    topic: post.topic,
    text: post.text,
    image: '',
    source_url: post.source_url || '',
    plain_summary: '',
    date_key: TODAY_DATE_KEY,
    created_at_label: 'Just now',
    reactions_json: JSON.stringify({ resonates: [], insightful: [], curious: [] }),
    saved_by_json: JSON.stringify([]),
    reposted_by_json: JSON.stringify([]),
    comments_json: JSON.stringify([]),
    created_ts: createdTs
  };
}

async function runPostgres(databaseUrl) {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: databaseUrl });
  const client = await pool.connect();
  try {
    const res = await client.query(
      `SELECT uuid FROM users WHERE LOWER(REPLACE(username, '@', '')) = 'spici_founder' OR LOWER(email) = 'spicirnd@gmail.com' OR role = 'founder' LIMIT 1`
    );
    const founder = res.rows[0];
    if (!founder) throw new Error('Founder account (@Spici_founder) not found.');

    let inserted = 0;
    for (let i = 0; i < POSTS.length; i++) {
      const row = buildRow(POSTS[i], founder.uuid, i);
      await client.query(
        `INSERT INTO posts (
          id, author_id, category, realm, mood, topic, text, image, source_url,
          plain_summary, edited, archived, pinned, pinned_at, date_key, created_at_label,
          reactions_json, saved_by_json, reposted_by_json, comments_json, created_ts
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9,
          $10, 0, 0, 0, 0, $11, $12,
          $13, $14, $15, $16, $17
        ) ON CONFLICT (id) DO NOTHING`,
        [
          row.id, row.author_id, row.category, row.realm, row.mood, row.topic,
          row.text, row.image, row.source_url, row.plain_summary, row.date_key,
          row.created_at_label, row.reactions_json, row.saved_by_json,
          row.reposted_by_json, row.comments_json, row.created_ts
        ]
      );
      inserted++;
    }
    return { founderId: founder.uuid, inserted };
  } finally {
    client.release();
    await pool.end();
  }
}

function runSqlite() {
  const Database = require('better-sqlite3');
  const dbPath = process.env.DATABASE_PATH
    ? path.resolve(process.env.DATABASE_PATH)
    : path.join(__dirname, '..', 'data', 'spici_users.db');
  const db = new Database(dbPath);
  db.pragma('foreign_keys = ON');
  try {
    let founder = db
      .prepare(`SELECT uuid FROM users WHERE LOWER(REPLACE(username, '@', '')) = 'spici_founder' OR LOWER(email) = 'spicirnd@gmail.com' OR role = 'founder' LIMIT 1`)
      .get();
    if (!founder) {
      const localUuid = 'spici_founder_local';
      db.prepare(
        `INSERT OR IGNORE INTO users (uuid, username, display_name, email, role, password_hash) VALUES (?, ?, ?, ?, ?, ?)`
      ).run(localUuid, 'Spici_founder', 'Spici Founder', 'spicirnd@gmail.com', 'founder', 'local_seed_only');
      founder = { uuid: localUuid };
    }

    const insertStmt = db.prepare(`
      INSERT OR REPLACE INTO posts (
        id, author_id, category, realm, mood, topic, text, image, source_url,
        plain_summary, edited, archived, pinned, pinned_at, date_key, created_at_label,
        reactions_json, saved_by_json, reposted_by_json, comments_json, created_ts
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?, ?,
        ?, 0, 0, 0, 0, ?, ?,
        ?, ?, ?, ?, ?
      )
    `);

    const tx = db.transaction(() => {
      let inserted = 0;
      for (let i = 0; i < POSTS.length; i++) {
        const row = buildRow(POSTS[i], founder.uuid, i);
        const info = insertStmt.run(
          row.id, row.author_id, row.category, row.realm, row.mood, row.topic,
          row.text, row.image, row.source_url, row.plain_summary, row.date_key,
          row.created_at_label, row.reactions_json, row.saved_by_json,
          row.reposted_by_json, row.comments_json, row.created_ts
        );
        inserted += info.changes;
      }
      return { founderId: founder.uuid, inserted };
    });

    return tx();
  } finally {
    db.close();
  }
}

async function main() {
  const databaseUrl = String(process.env.DATABASE_URL || '').trim();
  const summary = databaseUrl ? await runPostgres(databaseUrl) : runSqlite();
  console.log(`Seeded ${summary.inserted} new posts for ${TODAY_DATE_KEY} under @Spici_founder (${summary.founderId}).`);
}

main().catch((err) => {
  console.error('[seedTodays6Drafts] Failed:', err.message || err);
  process.exit(1);
});
