#!/usr/bin/env node
/**
 * Reset all existing Feed & Q&A posts and seed the official 11 Feed + 9 Q&A posts
 * under the @Spici_founder account.
 *
 * Manual execution:
 *   node scripts/resetAndSeedFounderPosts.js
 */
require('dotenv').config();

const path = require('path');

const FEED_POSTS = [
  {
    category: 'Spirituality',
    realm: 'spirituality',
    mood: 'Curious',
    topic: 'Consciousness',
    text: `Welcome to SPICI!

A community where spirituality meets science.
Explore consciousness, neuroscience, meditation, philosophy and big questions about life.
We're here for curious minds, honest discussions and meaningful learning.
What's one question you've always wanted to explore?

#SPICI #ScienceAndSpirituality #Consciousness`
  },
  {
    category: 'Spirituality',
    realm: 'spirituality',
    mood: 'Calm',
    topic: 'Mindful Tech',
    text: `Less scrolling. More meaningful conversations.

SPICI's main feed focuses on today's live posts. When a new day begins, the feed refreshes while previous reflections remain archived on your profile.
What meaningful thing did you learn today?

#MindfulTechnology #SPICICommunity`
  },
  {
    category: 'Science',
    realm: 'science',
    mood: 'Curious',
    topic: 'Research',
    text: `Can ancient philosophy and modern science help us understand the same questions?

Ask @spici about meditation, consciousness, neuroscience or philosophical ideas.
Explore different perspectives, examine evidence and discover what remains unanswered.
What should we investigate first?

#SPICIAI #Research #CriticalThinking`
  },
  {
    category: 'Spirituality',
    realm: 'spirituality',
    mood: 'Reflective',
    topic: 'Critical Thinking',
    text: `Two things matter at SPICI:

Stay curious. Stay intellectually honest.
Share ideas, question assumptions, respect different perspectives and distinguish scientific evidence from philosophical beliefs.
You don't need to be an expert to participate.

#SPICI #Community #CriticalThinking`
  },
  {
    category: 'Science',
    realm: 'science',
    mood: 'Calm',
    topic: 'Neuroscience',
    text: `Did you know slow breathing can influence your heart rate?

Breathing slowly, with a slightly longer exhale, can affect heart-rate variability through respiratory and autonomic nervous system mechanisms.
Try breathing in for 4 seconds and out for 6 seconds, comfortably, for five cycles.
How do you feel afterward?

#Breathwork #Neuroscience #Wellbeing`
  },
  {
    category: 'Science',
    realm: 'science',
    mood: 'Inspired',
    topic: 'Neuroplasticity',
    text: `Your brain adapts through experience.

This ability is called neuroplasticity.
Repeated practice can strengthen certain neural pathways, helping you develop skills, attention and habits over time.
What positive habit are you building this month?

#Neuroplasticity #BrainScience #Learning`
  },
  {
    category: 'Science',
    realm: 'science',
    mood: 'Calm',
    topic: 'Sleep Science',
    text: `Sleep does more than rest your body.

Research links sleep to memory consolidation, learning and brain maintenance.
A good night's sleep can support clearer thinking and better emotional regulation.
Do you notice a difference in your thinking after quality sleep?

#SleepScience #BrainHealth #Cognition`
  },
  {
    category: 'Science',
    realm: 'science',
    mood: 'Focused',
    topic: 'Focus',
    text: `Think multitasking makes you productive?

Frequent task-switching can increase cognitive load and reduce efficiency.
Try focusing on one task for 25 minutes without checking notifications.
Small changes can improve your attention.
What's your biggest distraction?

#DeepWork #Psychology #Focus`
  },
  {
    category: 'Science',
    realm: 'science',
    mood: 'Wonder',
    topic: 'Psychology',
    text: `Ever looked at the night sky and felt incredibly small?

Psychologists study this feeling as awe.
Research suggests awe can influence how people perceive themselves, time and their connection to the world.
When was the last time something made you feel genuine wonder?

#Psychology #Awe #HumanExperience`
  },
  {
    category: 'Spirituality',
    realm: 'spirituality',
    mood: 'Reflective',
    topic: 'Mindfulness',
    text: `Before making your next judgment, pause.

Ask yourself:
"What evidence supports this thought?"
Try this with a news headline, an assumption about someone or even a thought about yourself.
Awareness begins with questioning our assumptions.
What did you discover?

#DailyExperiment #SelfAwareness #Mindfulness`
  },
  {
    category: 'Spirituality',
    realm: 'spirituality',
    mood: 'Inspired',
    topic: 'Consciousness',
    text: `We're bringing curious minds together!

Introducing SPICI Open Conversation: Science, Spirituality and Consciousness.
An open community discussion about big questions, modern research and ancient ideas.
No complicated lectures. Just curiosity and meaningful conversations.
Comment IN if you'd like to participate.

#SPICILive #Community #Consciousness`
  }
];

const QA_POSTS = [
  {
    category: 'Science',
    realm: 'science',
    mood: 'Curious',
    topic: 'Neuroscience',
    title: 'What Happens in the Brain During Meditation?',
    body: `Meditation is more than sitting quietly.
Neuroscience research has explored how mindfulness practice relates to attention, emotional regulation and activity in the Default Mode Network (DMN).
The DMN is associated with self-referential thinking and mind-wandering.
Have you noticed changes in your attention after practicing meditation?

#Neuroscience #Meditation #DMN`
  },
  {
    category: 'Science',
    realm: 'science',
    mood: 'Curious',
    topic: 'Physics',
    title: 'The Observer Effect: Physics vs. Philosophy',
    body: `Does observing something change reality?
In quantum physics, measurement involves physical interactions with a quantum system. It does not establish that human consciousness magically changes reality.
In Indian philosophy, the observer is explored through ideas of awareness and consciousness.
Two fascinating subjects, but are they actually connected?
What do you think?

#QuantumPhysics #Philosophy #Consciousness`
  },
  {
    category: 'Spirituality',
    realm: 'spirituality',
    mood: 'Reflective',
    topic: 'Yoga & Cognition',
    title: 'Can Ancient Yoga Philosophy Connect With Cognitive Science?',
    body: `Patanjali described yoga as Chitta Vritti Nirodha: the calming of mental fluctuations.
Modern psychology studies related human experiences through attention, rumination and emotional regulation.
The concepts come from different frameworks, but both invite us to understand the mind.
Which ancient idea deserves more scientific exploration?

#Yoga #CognitiveScience #AncientWisdom`
  },
  {
    category: 'Spirituality',
    realm: 'spirituality',
    mood: 'Calm',
    topic: 'Philosophy',
    title: 'What Can the Gita and Stoicism Teach Us About Emotions?',
    body: `The Bhagavad Gita explores performing actions without attachment to their outcomes.
Stoicism emphasizes distinguishing what we control from what we cannot.
Both offer practical perspectives on dealing with uncertainty and pressure.
Which philosophy helps you handle difficult situations?

#BhagavadGita #Stoicism #Psychology`
  },
  {
    category: 'Science',
    realm: 'science',
    mood: 'Curious',
    topic: 'AI & Mind',
    title: 'Can Artificial Intelligence Become Conscious?',
    body: `Today's AI systems can generate language, solve problems and perform complex tasks.
But does intelligent behavior mean subjective experience?
Philosophers call this part of the problem the Hard Problem of Consciousness.
Can machines ever genuinely experience something, or will they only simulate intelligence?
Let's discuss.

#AI #Consciousness #PhilosophyOfMind`
  },
  {
    category: 'Spirituality',
    realm: 'spirituality',
    mood: 'Inspired',
    topic: 'Books',
    title: 'Which Book Changed Your Perspective?',
    body: `Some books don't just teach us something. They change how we see the world.
It could be Carl Sagan's Cosmos, Viktor Frankl's Man's Search for Meaning, the Upanishads or a neuroscience book.
Which book changed your thinking, and why?
Share your recommendation.

#Books #Learning #SPICI`
  },
  {
    category: 'Science',
    realm: 'science',
    mood: 'Reflective',
    topic: 'Science & Spirit',
    title: 'Do Science and Spirituality Ask Different Questions?',
    body: `Science investigates the natural world through observation, experiments and evidence.
Spiritual traditions explore meaning, experience and questions about existence.
Sometimes their discussions overlap, but their methods and standards of evidence differ.
Can they complement each other without confusing their boundaries?
What is your perspective?

#Science #Spirituality #OpenDiscussion`
  },
  {
    category: 'Spirituality',
    realm: 'spirituality',
    mood: 'Reflective',
    topic: 'Meditation',
    title: 'Why Is Meditation Difficult to Maintain?',
    body: `Many people start meditation but struggle to continue.
Common challenges include:
- Racing thoughts.
- Lack of time.
- Boredom.
- Unrealistic expectations.
- Difficulty building a routine.
What is your biggest challenge?
Let's learn from each other's experiences.

#Meditation #MentalWellbeing #Community`
  },
  {
    category: 'Spirituality',
    realm: 'spirituality',
    mood: 'Inspired',
    topic: 'SPICI Community',
    title: 'Help Us Build the Future of SPICI',
    body: `We're building SPICI with our first founding community.
Your feedback will shape what comes next.
Which feature would you find most valuable?
1. Guided live meditation rooms.
2. AI research answers with reliable citations.
3. Topic-based study circles for students and researchers.
Share your choice and tell us why.

#BuildInPublic #SPICI #FoundingMembers`
  }
];

function getTodayDateKey() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function buildRowsToInsert(founderUuid) {
  const todayKey = getTodayDateKey();
  const now = Date.now();
  const total = FEED_POSTS.length + QA_POSTS.length;
  const stepMs = 3 * 60 * 1000; // 3-minute stagger for clean chronological ordering
  const emptyReactions = JSON.stringify({ resonates: [], insightful: [], curious: [] });

  const feedRows = FEED_POSTS.map((p, idx) => ({
    id: `post-founder-feed-${now}-${idx + 1}`,
    author_id: founderUuid,
    category: p.category,
    realm: p.realm,
    mood: p.mood,
    topic: p.topic.slice(0, 32),
    text: p.text,
    image: '',
    source_url: '',
    plain_summary: '',
    date_key: todayKey,
    created_at_label: 'Today • Just now',
    reactions_json: emptyReactions,
    saved_by_json: '[]',
    reposted_by_json: '[]',
    comments_json: '[]',
    created_ts: now - (total - 1 - idx) * stepMs
  }));

  const qaRows = QA_POSTS.map((q, idx) => ({
    id: `qa-founder-${now}-${idx + 1}`,
    author_id: founderUuid,
    category: q.category,
    realm: q.realm,
    mood: q.mood,
    topic: q.topic.slice(0, 32),
    text: `${q.title}\n\n${q.body}`,
    image: '',
    source_url: '',
    plain_summary: q.title,
    date_key: todayKey,
    created_at_label: 'Today • Just now',
    reactions_json: emptyReactions,
    saved_by_json: '[]',
    reposted_by_json: '[]',
    comments_json: '[]',
    created_ts: now - (QA_POSTS.length - 1 - idx) * stepMs
  }));

  return { feedRows, qaRows };
}

async function runPostgres(databaseUrl) {
  const { Pool } = require('pg');
  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: /localhost|127\.0\.0\.1/i.test(databaseUrl) ? false : { rejectUnauthorized: false }
  });

  const client = await pool.connect();
  try {
    const founderRes = await client.query(
      `SELECT uuid, username FROM users WHERE LOWER(REPLACE(username, '@', '')) = 'spici_founder' LIMIT 1`
    );
    const founder = founderRes.rows[0];
    if (!founder) {
      throw new Error('Founder account (@Spici_founder / Spici_founder) not found in users table.');
    }

    const { feedRows, qaRows } = buildRowsToInsert(founder.uuid);

    await client.query('BEGIN');

    const countFeedRes = await client.query(
      `SELECT COUNT(*)::int AS cnt FROM posts WHERE id NOT LIKE 'qa-%' AND COALESCE(plain_summary, '') = ''`
    );
    const countQaRes = await client.query(
      `SELECT COUNT(*)::int AS cnt FROM posts WHERE id LIKE 'qa-%' OR COALESCE(plain_summary, '') <> ''`
    );
    const deletedFeedCount = countFeedRes.rows[0].cnt;
    const deletedQaCount = countQaRes.rows[0].cnt;

    // Delete post-dependent records first, then all posts
    await client.query('DELETE FROM reported_posts');
    await client.query('DELETE FROM posts');

    const insertSql = `
      INSERT INTO posts (
        id, author_id, category, realm, mood, topic, text, image, source_url,
        plain_summary, edited, archived, pinned, pinned_at, date_key, created_at_label,
        reactions_json, saved_by_json, reposted_by_json, comments_json, created_ts
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9,
        $10, 0, 0, 0, 0, $11, $12,
        $13, $14, $15, $16, $17
      )
    `;

    for (const row of [...feedRows, ...qaRows]) {
      await client.query(insertSql, [
        row.id, row.author_id, row.category, row.realm, row.mood, row.topic,
        row.text, row.image, row.source_url, row.plain_summary, row.date_key,
        row.created_at_label, row.reactions_json, row.saved_by_json,
        row.reposted_by_json, row.comments_json, row.created_ts
      ]);
    }

    await client.query('COMMIT');

    return {
      founderId: founder.uuid,
      deletedFeedCount,
      deletedQaCount,
      insertedFeedCount: feedRows.length,
      insertedQaCount: qaRows.length
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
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
    const founder = db
      .prepare(`SELECT uuid, username FROM users WHERE LOWER(REPLACE(username, '@', '')) = 'spici_founder' LIMIT 1`)
      .get();
    if (!founder) {
      throw new Error('Founder account (@Spici_founder / Spici_founder) not found in users table.');
    }

    const { feedRows, qaRows } = buildRowsToInsert(founder.uuid);

    const tx = db.transaction(() => {
      const deletedFeedCount = db
        .prepare(`SELECT COUNT(*) AS cnt FROM posts WHERE id NOT LIKE 'qa-%' AND COALESCE(plain_summary, '') = ''`)
        .get().cnt;
      const deletedQaCount = db
        .prepare(`SELECT COUNT(*) AS cnt FROM posts WHERE id LIKE 'qa-%' OR COALESCE(plain_summary, '') <> ''`)
        .get().cnt;

      // Delete post-dependent records first, then all posts
      db.prepare('DELETE FROM reported_posts').run();
      db.prepare('DELETE FROM posts').run();

      const insertStmt = db.prepare(`
        INSERT INTO posts (
          id, author_id, category, realm, mood, topic, text, image, source_url,
          plain_summary, edited, archived, pinned, pinned_at, date_key, created_at_label,
          reactions_json, saved_by_json, reposted_by_json, comments_json, created_ts
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, 0, 0, 0, 0, ?, ?,
          ?, ?, ?, ?, ?
        )
      `);

      for (const row of [...feedRows, ...qaRows]) {
        insertStmt.run(
          row.id, row.author_id, row.category, row.realm, row.mood, row.topic,
          row.text, row.image, row.source_url, row.plain_summary, row.date_key,
          row.created_at_label, row.reactions_json, row.saved_by_json,
          row.reposted_by_json, row.comments_json, row.created_ts
        );
      }

      return {
        founderId: founder.uuid,
        deletedFeedCount,
        deletedQaCount,
        insertedFeedCount: feedRows.length,
        insertedQaCount: qaRows.length
      };
    });

    return tx();
  } finally {
    db.close();
  }
}

async function main() {
  const databaseUrl = String(process.env.DATABASE_URL || '').trim();
  const summary = databaseUrl ? await runPostgres(databaseUrl) : runSqlite();

  console.log('Founder Feed & Q&A Reset/Seed Complete:');
  console.log(`- Founder account ID: ${summary.founderId}`);
  console.log(`- Deleted Feed posts: ${summary.deletedFeedCount}`);
  console.log(`- Deleted Q&A posts: ${summary.deletedQaCount}`);
  console.log(`- Inserted Feed posts: ${summary.insertedFeedCount}`);
  console.log(`- Inserted Q&A posts: ${summary.insertedQaCount}`);
}

main().catch((err) => {
  console.error('[resetAndSeedFounderPosts] Failed:', err.message || err);
  process.exit(1);
});
