const DATABASE_URL = String(process.env.DATABASE_URL || '').trim();
if (DATABASE_URL) {
  module.exports = require('./db-pg').createPgDb(DATABASE_URL);
} else {
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');

const DB_PATH = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : path.join(__dirname, '..', '..', 'data', 'spici_users.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('synchronous = FULL');
db.pragma('foreign_keys = ON');

// ── Schema Initialization & Migration ─────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    uuid           TEXT    NOT NULL UNIQUE,
    username       TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    email          TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    password_hash  TEXT    NOT NULL,
    display_name   TEXT    DEFAULT '',
    phone          TEXT    DEFAULT '',
    focus          TEXT    DEFAULT 'Both',
    bio            TEXT    DEFAULT 'Exploring Spirituality & Science.',
    role           TEXT    DEFAULT 'member',
    avatar_url     TEXT    DEFAULT '',
    avatar_color   TEXT    DEFAULT 'from-amber-400 to-cyan-400',
    streak         INTEGER DEFAULT 1,
    verified       INTEGER DEFAULT 1,
    following_json TEXT    DEFAULT '[]',
    followers_json TEXT    DEFAULT '[]',
    created_at     TEXT    DEFAULT (datetime('now')),
    updated_at     TEXT    DEFAULT (datetime('now')),
    last_login     TEXT    DEFAULT NULL,
    is_active      INTEGER DEFAULT 1
  );


  CREATE TABLE IF NOT EXISTS login_history (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL,
    action     TEXT    DEFAULT 'login',
    ip_address TEXT    DEFAULT '',
    user_agent TEXT    DEFAULT '',
    logged_at  TEXT    DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS posts (
    id               TEXT PRIMARY KEY,
    author_id        TEXT NOT NULL,
    category         TEXT DEFAULT 'Spirituality',
    mood             TEXT DEFAULT 'Peaceful',
    text             TEXT NOT NULL,
    image            TEXT DEFAULT '',
    source_url       TEXT DEFAULT '',
    plain_summary    TEXT DEFAULT '',
    edited           INTEGER DEFAULT 0,
    archived         INTEGER DEFAULT 0,
    pinned           INTEGER DEFAULT 0,
    pinned_at        INTEGER DEFAULT 0,
    date_key         TEXT NOT NULL,
    created_at_label TEXT DEFAULT 'Today • Just now',
    reactions_json   TEXT DEFAULT '{"resonates":[],"insightful":[],"curious":[]}',
    saved_by_json    TEXT DEFAULT '[]',
    reposted_by_json TEXT DEFAULT '[]',
    comments_json    TEXT DEFAULT '[]',
    created_ts       INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS reels (
    id            TEXT PRIMARY KEY,
    author_id     TEXT NOT NULL,
    realm         TEXT DEFAULT 'Spirituality',
    mode          TEXT DEFAULT 'video',
    title         TEXT NOT NULL,
    caption       TEXT DEFAULT '',
    credit        TEXT DEFAULT '',
    image         TEXT DEFAULT '',
    video_url     TEXT DEFAULT '',
    edited        INTEGER DEFAULT 0,
    pinned        INTEGER DEFAULT 0,
    pinned_at     INTEGER DEFAULT 0,
    likes_json       TEXT DEFAULT '[]',
    saved_by_json    TEXT DEFAULT '[]',
    reposted_by_json TEXT DEFAULT '[]',
    comments_json    TEXT DEFAULT '[]',
    created_ts       INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS stories (
    id            TEXT PRIMARY KEY,
    user_id       TEXT NOT NULL,
    tag           TEXT DEFAULT 'Spirituality',
    text          TEXT NOT NULL,
    image         TEXT DEFAULT '',
    time_label    TEXT DEFAULT 'Just now',
    comments_json TEXT DEFAULT '[]',
    created_ts    INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS highlights (
    id            TEXT PRIMARY KEY,
    user_id       TEXT DEFAULT 'global',
    title         TEXT NOT NULL,
    tag           TEXT DEFAULT 'Highlight',
    text          TEXT NOT NULL,
    image         TEXT DEFAULT '',
    comments_json TEXT DEFAULT '[]',
    created_ts    INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS drafts (
    id         TEXT PRIMARY KEY,
    author_id  TEXT NOT NULL,
    category   TEXT DEFAULT 'Spirituality',
    mood       TEXT DEFAULT 'Curious',
    text       TEXT NOT NULL,
    updated_at TEXT DEFAULT 'Just now',
    created_ts INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL,
    from_id    TEXT NOT NULL,
    type       TEXT DEFAULT 'info',
    text       TEXT NOT NULL,
    time_label TEXT DEFAULT 'Just now',
    read       INTEGER DEFAULT 0,
    created_ts INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS dms (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    dm_key     TEXT NOT NULL,
    from_id    TEXT NOT NULL,
    text       TEXT NOT NULL,
    time_label TEXT DEFAULT 'Just now',
    created_ts INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS queries (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    email      TEXT NOT NULL,
    topic      TEXT NOT NULL,
    message    TEXT NOT NULL,
    created_at TEXT NOT NULL,
    answer     TEXT DEFAULT '',
    created_ts INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS answered_queries (
    id          TEXT PRIMARY KEY,
    topic       TEXT NOT NULL,
    question    TEXT NOT NULL,
    answer      TEXT NOT NULL,
    answered_at TEXT NOT NULL,
    created_ts  INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS blogs (
    id              TEXT PRIMARY KEY,
    slug            TEXT NOT NULL,
    title           TEXT NOT NULL,
    category        TEXT NOT NULL,
    author          TEXT NOT NULL,
    date            TEXT NOT NULL,
    read_time       TEXT DEFAULT '3 min',
    image           TEXT DEFAULT '',
    likes           INTEGER DEFAULT 0,
    liked_by_json   TEXT DEFAULT '[]',
    summary         TEXT DEFAULT '',
    excerpt         TEXT DEFAULT '',
    content_json    TEXT DEFAULT '[]',
    references_json TEXT DEFAULT '[]',
    created_ts      INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS reported_posts (
    id          TEXT PRIMARY KEY,
    post_id     TEXT NOT NULL,
    reported_by TEXT DEFAULT '',
    created_ts  INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS meta_kv (
    key        TEXT PRIMARY KEY,
    value_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS pending_otps (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    email        TEXT UNIQUE NOT NULL,
    username     TEXT NOT NULL,
    otp_hash     TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    attempts     INTEGER DEFAULT 0,
    expires_ts   INTEGER NOT NULL,
    created_at   TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS agent_sessions (
    id            TEXT PRIMARY KEY,
    user_id       TEXT NOT NULL,
    title         TEXT NOT NULL,
    messages_json TEXT DEFAULT '[]',
    model_mode    TEXT DEFAULT 'auto',
    updated_label TEXT DEFAULT 'Just now',
    created_ts    INTEGER DEFAULT 0,
    updated_ts    INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS knowledge_vault (
    id         TEXT PRIMARY KEY,
    owner_id   TEXT DEFAULT 'global',
    title      TEXT NOT NULL,
    category   TEXT DEFAULT 'Spirituality',
    tags       TEXT DEFAULT '',
    content    TEXT NOT NULL,
    content_te TEXT DEFAULT '',
    content_hi TEXT DEFAULT '',
    source     TEXT DEFAULT 'Spici Knowledge Vault',
    is_public  INTEGER DEFAULT 1,
    created_ts INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS agent_memory (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL,
    memory_key   TEXT NOT NULL,
    memory_value TEXT NOT NULL,
    category     TEXT DEFAULT 'preference',
    updated_ts   INTEGER DEFAULT 0
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_memory_user_key ON agent_memory (user_id, memory_key);

  CREATE TABLE IF NOT EXISTS agent_bots (
    id            TEXT PRIMARY KEY,
    user_id       TEXT NOT NULL,
    slug          TEXT NOT NULL,
    name          TEXT NOT NULL,
    role_title    TEXT DEFAULT 'Specialist',
    system_prompt TEXT DEFAULT '',
    allowed_tools TEXT DEFAULT '[]',
    is_default    INTEGER DEFAULT 0,
    enabled       INTEGER DEFAULT 1,
    created_ts    INTEGER DEFAULT 0,
    updated_ts    INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS agent_skills (
    id               TEXT PRIMARY KEY,
    user_id          TEXT NOT NULL,
    slug             TEXT NOT NULL,
    name             TEXT NOT NULL,
    category         TEXT DEFAULT 'Personal',
    trigger_cmd      TEXT DEFAULT '',
    instructions     TEXT NOT NULL,
    require_approval INTEGER DEFAULT 0,
    built_in         INTEGER DEFAULT 0,
    enabled          INTEGER DEFAULT 1,
    created_ts       INTEGER DEFAULT 0,
    updated_ts       INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS agent_routines (
    id               TEXT PRIMARY KEY,
    user_id          TEXT NOT NULL,
    title            TEXT NOT NULL,
    category         TEXT DEFAULT 'Research',
    schedule_type    TEXT DEFAULT 'daily',
    schedule_expr    TEXT DEFAULT 'Daily 08:00',
    interval_minutes INTEGER DEFAULT 1440,
    prompt           TEXT NOT NULL,
    bot_id           TEXT DEFAULT 'coordinator',
    skill_slug       TEXT DEFAULT '',
    enabled          INTEGER DEFAULT 1,
    next_run_ts      INTEGER DEFAULT 0,
    last_run_ts      INTEGER DEFAULT 0,
    last_status      TEXT DEFAULT 'idle',
    last_output      TEXT DEFAULT '',
    created_ts       INTEGER DEFAULT 0,
    updated_ts       INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS agent_routine_runs (
    id          TEXT PRIMARY KEY,
    routine_id  TEXT NOT NULL,
    user_id     TEXT NOT NULL,
    status      TEXT DEFAULT 'running',
    summary     TEXT DEFAULT '',
    output_text TEXT DEFAULT '',
    session_id  TEXT DEFAULT '',
    started_ts  INTEGER DEFAULT 0,
    finished_ts INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS agent_workspace_files (
    id             TEXT PRIMARY KEY,
    user_id        TEXT NOT NULL,
    project_id     TEXT DEFAULT '',
    file_path      TEXT NOT NULL,
    mime_type      TEXT DEFAULT 'text/markdown',
    size_bytes     INTEGER DEFAULT 0,
    summary        TEXT DEFAULT '',
    updated_by_bot TEXT DEFAULT 'coordinator',
    updated_ts     INTEGER DEFAULT 0
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_workspace_user_path ON agent_workspace_files (user_id, file_path);

  CREATE TABLE IF NOT EXISTS agent_connectors (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL,
    connector_id TEXT NOT NULL,
    name         TEXT NOT NULL,
    kind         TEXT DEFAULT 'app',
    category     TEXT DEFAULT 'Productivity',
    endpoint_url TEXT DEFAULT '',
    auth_header  TEXT DEFAULT '',
    config_json  TEXT DEFAULT '{}',
    enabled      INTEGER DEFAULT 1,
    updated_ts   INTEGER DEFAULT 0
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_connector_user_cid ON agent_connectors (user_id, connector_id);

  CREATE TABLE IF NOT EXISTS agent_approvals (
    id            TEXT PRIMARY KEY,
    user_id       TEXT NOT NULL,
    session_id    TEXT DEFAULT '',
    bot_id        TEXT DEFAULT 'coordinator',
    action_type   TEXT NOT NULL,
    title         TEXT NOT NULL,
    payload_json  TEXT DEFAULT '{}',
    status        TEXT DEFAULT 'pending',
    decision_note TEXT DEFAULT '',
    created_ts    INTEGER DEFAULT 0,
    decided_ts    INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS media_blobs (
    filename   TEXT PRIMARY KEY,
    mime_type  TEXT NOT NULL,
    data       BLOB NOT NULL,
    size_bytes INTEGER DEFAULT 0,
    created_ts INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS daily_poll_votes (
    poll_date TEXT NOT NULL,
    user_id   TEXT NOT NULL,
    choice    TEXT NOT NULL,
    PRIMARY KEY (poll_date, user_id)
  );
`);

// Safely migrate older `users` or `login_history` tables if created by earlier run
function ensureColumn(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumn('users', 'phone', "TEXT DEFAULT ''");
ensureColumn('users', 'gender', "TEXT DEFAULT ''");
ensureColumn('users', 'country', "TEXT DEFAULT 'India'");
ensureColumn('users', 'city', "TEXT DEFAULT ''");
ensureColumn('users', 'education', "TEXT DEFAULT ''");
ensureColumn('users', 'focus', "TEXT DEFAULT 'Both'");
ensureColumn('users', 'avatar_color', "TEXT DEFAULT 'from-amber-400 to-cyan-400'");
ensureColumn('users', 'streak', 'INTEGER DEFAULT 1');
ensureColumn('users', 'streak_count', 'INTEGER DEFAULT 0');
ensureColumn('users', 'last_post_date', 'TEXT DEFAULT NULL');
ensureColumn('users', 'referred_by', "TEXT DEFAULT ''");
ensureColumn('users', 'invite_count', 'INTEGER DEFAULT 0');
ensureColumn('users', 'is_founding', 'INTEGER DEFAULT 0');
ensureColumn('posts', 'topic', "TEXT DEFAULT ''");
ensureColumn('users', 'verified', 'INTEGER DEFAULT 1');
ensureColumn('users', 'following_json', "TEXT DEFAULT '[]'");
ensureColumn('users', 'followers_json', "TEXT DEFAULT '[]'");
ensureColumn('posts', 'archived', 'INTEGER DEFAULT 0');
ensureColumn('posts', 'pinned', 'INTEGER DEFAULT 0');
ensureColumn('posts', 'is_pinned', 'INTEGER DEFAULT 0');
ensureColumn('posts', 'pinned_at', 'INTEGER DEFAULT 0');
ensureColumn('posts', 'reposted_by_json', "TEXT DEFAULT '[]'");
ensureColumn('posts', 'views_count', 'INTEGER DEFAULT 0');
ensureColumn('reels', 'edited', 'INTEGER DEFAULT 0');
ensureColumn('reels', 'pinned', 'INTEGER DEFAULT 0');
ensureColumn('reels', 'pinned_at', 'INTEGER DEFAULT 0');
ensureColumn('reels', 'saved_by_json', "TEXT DEFAULT '[]'");
ensureColumn('reels', 'reposted_by_json', "TEXT DEFAULT '[]'");
ensureColumn('stories', 'comments_json', "TEXT DEFAULT '[]'");
ensureColumn('highlights', 'comments_json', "TEXT DEFAULT '[]'");
ensureColumn('login_history', 'action', "TEXT DEFAULT 'login'");

// ── Helpers ───────────────────────────────────────────────────────────────────
const REMOVED_VISUAL_KEYS = new Set(['visual:lotus', 'visual:mandala', 'visual:observatory']);

/** Removes a comment or nested reply from a JSON-backed comments column if actor is authorized. */
function removeJsonComment(table, ownerCol, itemId, commentId, actorId, isAdmin = false, replyId = '') {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(itemId);
  if (!row) return { status: 'not_found' };
  const comments = parseJson(row.comments_json, []);
  const target = comments.find((c) => c && c.id === commentId);
  if (!target) return { status: 'not_found' };
  if (replyId) {
    const replies = Array.isArray(target.replies) ? target.replies : [];
    const replyTarget = replies.find((r) => r && r.id === replyId);
    if (!replyTarget) return { status: 'not_found' };
    const canDeleteReply = isAdmin || row[ownerCol] === actorId || target.authorId === actorId || replyTarget.authorId === actorId;
    if (!canDeleteReply) return { status: 'forbidden' };
    target.replies = replies.filter((r) => r && r.id !== replyId);
    db.prepare(`UPDATE ${table} SET comments_json = ? WHERE id = ?`).run(JSON.stringify(comments), itemId);
    return { status: 'ok', comments };
  }
  const canDelete = isAdmin || row[ownerCol] === actorId || target.authorId === actorId;
  if (!canDelete) return { status: 'forbidden' };
  const next = comments.filter((c) => c && c.id !== commentId);
  db.prepare(`UPDATE ${table} SET comments_json = ? WHERE id = ?`).run(JSON.stringify(next), itemId);
  return { status: 'ok', comments: next };
}

function toggleJsonCommentLike(table, itemId, commentId, userId, replyId = '') {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(itemId);
  if (!row) return null;
  const comments = parseJson(row.comments_json, []);
  const target = comments.find((c) => c && c.id === commentId);
  if (!target) return null;
  if (replyId) {
    const replies = Array.isArray(target.replies) ? target.replies : [];
    const replyTarget = replies.find((r) => r && r.id === replyId);
    if (!replyTarget) return null;
    const likes = Array.isArray(replyTarget.likes) ? replyTarget.likes : [];
    replyTarget.likes = likes.includes(userId) ? likes.filter((id) => id !== userId) : [...likes, userId];
  } else {
    const likes = Array.isArray(target.likes) ? target.likes : [];
    target.likes = likes.includes(userId) ? likes.filter((id) => id !== userId) : [...likes, userId];
  }
  db.prepare(`UPDATE ${table} SET comments_json = ? WHERE id = ?`).run(JSON.stringify(comments), itemId);
  return comments;
}

function addJsonCommentReply(table, ownerCol, itemId, commentId, reply) {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(itemId);
  if (!row) return null;
  const comments = parseJson(row.comments_json, []);
  const target = comments.find((c) => c && c.id === commentId);
  if (!target) return null;
  if (!Array.isArray(target.replies)) target.replies = [];
  target.replies.push(reply);
  db.prepare(`UPDATE ${table} SET comments_json = ? WHERE id = ?`).run(JSON.stringify(comments), itemId);
  if (target.authorId && target.authorId !== reply.authorId && target.authorId !== 'spici_ai') {
    db.prepare('INSERT INTO notifications (id, user_id, from_id, type, text, time_label, read, created_ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('n-' + Date.now() + '-' + Math.floor(Math.random() * 1000), target.authorId, reply.authorId, 'comment', 'replied to your comment', 'Just now', 0, Date.now());
  }
  return comments;
}
function cleanLegacyVisual(img) {
  const s = String(img || '').trim();
  return REMOVED_VISUAL_KEYS.has(s) ? '' : s;
}

function parseJson(str, fallback) {
  try {
    const val = JSON.parse(str);
    return val ?? fallback;
  } catch {
    return fallback;
  }
}

function getDateKeyOffset(daysOffset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatUserForClient(row, includePrivate = false) {
  if (!row) return null;
  const obj = {
    id: row.uuid,
    userNumber: Number(row.id || 0),
    name: row.display_name || row.username,
    username: row.username,
    avatarUrl: row.avatar_url || '',
    verified: Boolean(row.verified),
    role: row.role || 'member',
    streak: Number(row.streak || 1),
    streakCount: Number(row.streak_count ?? row.streak ?? 0),
    inviteCount: Number(row.invite_count || 0),
    isFounding: Boolean(row.is_founding),
    focus: row.focus || 'Both',
    gender: row.gender || '',
    country: row.country || 'India',
    city: row.city || '',
    education: row.education || '',
    bio: row.bio || '',
    avatarColor: row.avatar_color || 'from-amber-400 to-cyan-400',
    following: parseJson(row.following_json, []),
    followers: parseJson(row.followers_json, []),
    createdAt: row.created_at,
    lastLogin: row.last_login
  };
  if (includePrivate) {
    obj.email = row.email;
    obj.phone = row.phone || '';
  } else {
    obj.email = '';
  }
  return obj;
}

// ── Initial Seeding (only when DB is fresh/empty) ─────────────────────────────
function seedIfEmpty() {
  const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  if (userCount === 0) {
    const demoHash = bcrypt.hashSync('spici', 10);
    const insertUser = db.prepare(`
      INSERT INTO users (
        uuid, username, email, password_hash, display_name, phone, focus, bio,
        role, avatar_url, avatar_color, streak, verified, following_json, followers_json
      ) VALUES (
        @uuid, @username, @email, @password_hash, @display_name, @phone, @focus, @bio,
        @role, @avatar_url, @avatar_color, @streak, @verified, @following_json, @followers_json
      )
    `);

    const seedUsers = [
      {
        uuid: 'shiva_spici',
        username: 'shiva_spici',
        email: 'spicirnd@gmail.com',
        password_hash: demoHash,
        display_name: 'Vanam Shiva Kumar',
        phone: '',
        focus: 'Founder • Spirituality & Science',
        bio: 'Founder of Spici (Est. 27/11/2026, India). Learning in public — uniting stillness and scientific inquiry beyond human limitation.',
        role: 'founder',
        avatar_url: 'founder-shiva-avatar.jpg',
        avatar_color: 'from-[#F5B041] to-[#22D3EE]',
        streak: 3,
        verified: 1,
        following_json: JSON.stringify(['ananya_cosmos', 'arjun_quantum']),
        followers_json: JSON.stringify(['ananya_cosmos', 'arjun_quantum', 'meera_mind'])
      },
      {
        uuid: 'ananya_cosmos',
        username: 'ananya_cosmos',
        email: 'ananya@spici.in',
        password_hash: demoHash,
        display_name: 'Ananya Rao',
        phone: '',
        focus: 'Neuroscience & Meditation',
        bio: 'Exploring attention, alpha waves & breath physiology from Hyderabad.',
        role: 'fellow',
        avatar_url: '',
        avatar_color: 'from-cyan-400 to-indigo-400',
        streak: 5,
        verified: 1,
        following_json: JSON.stringify(['shiva_spici', 'meera_mind']),
        followers_json: JSON.stringify(['shiva_spici', 'meera_mind'])
      },
      {
        uuid: 'arjun_quantum',
        username: 'arjun_quantum',
        email: 'arjun@spici.in',
        password_hash: demoHash,
        display_name: 'Arjun Verma',
        phone: '',
        focus: 'Physics & Cosmos R&D',
        bio: 'Quantum coherence, astronomy & open scientific inquiry.',
        role: 'member',
        avatar_url: '',
        avatar_color: 'from-emerald-400 to-cyan-400',
        streak: 2,
        verified: 1,
        following_json: JSON.stringify(['shiva_spici']),
        followers_json: JSON.stringify(['shiva_spici'])
      },
      {
        uuid: 'meera_mind',
        username: 'meera_mind',
        email: 'meera@spici.in',
        password_hash: demoHash,
        display_name: 'Meera Nair',
        phone: '',
        focus: 'Spirituality & Mindfulness',
        bio: 'Daily silence, gratitude & calm technology.',
        role: 'member',
        avatar_url: '',
        avatar_color: 'from-amber-300 to-rose-400',
        streak: 4,
        verified: 1,
        following_json: JSON.stringify(['shiva_spici', 'ananya_cosmos']),
        followers_json: JSON.stringify(['ananya_cosmos'])
      }
    ];

    const tx = db.transaction(() => {
      for (const u of seedUsers) insertUser.run(u);
    });
    tx();
  }

  const postCount = db.prepare('SELECT COUNT(*) AS count FROM posts').get().count;
  if (postCount === 0) {
    const today = getDateKeyOffset(0);
    const yesterday = getDateKeyOffset(-1);
    const now = Date.now();

    const insertPost = db.prepare(`
      INSERT INTO posts (id, author_id, category, mood, text, image, source_url, plain_summary, edited, date_key, created_at_label, reactions_json, saved_by_json, comments_json, created_ts)
      VALUES (@id, @author_id, @category, @mood, @text, @image, @source_url, @plain_summary, @edited, @date_key, @created_at_label, @reactions_json, @saved_by_json, @comments_json, @created_ts)
    `);
    const seedPosts = [
      {
        id: 'post-1',
        author_id: 'shiva_spici',
        category: 'Spirituality',
        mood: 'Peaceful',
        text: 'Starting each morning with 10 minutes of silence before touching any screen completely shifts how I experience the whole day. Clarity begins inside. #spirituality #meditation #SundaySpiciPrompt',
        image: '',
        source_url: '',
        plain_summary: '',
        edited: 0,
        date_key: today,
        created_at_label: 'Today • Just now',
        reactions_json: JSON.stringify({ resonates: ['ananya_cosmos', 'meera_mind'], insightful: ['arjun_quantum'], curious: [] }),
        saved_by_json: JSON.stringify(['ananya_cosmos']),
        comments_json: JSON.stringify([{ id: 'c1', authorId: 'meera_mind', text: 'So true — silence resets everything before the noise starts.', time: '2m' }]),
        created_ts: now
      },
      {
        id: 'post-2',
        author_id: 'arjun_quantum',
        category: 'Science',
        mood: 'Curious',
        text: 'Studying how adaptive optics and modern AI denoising models help ground observatories recover crisp ancient starlight through atmospheric turbulence. #science #quantum #ai',
        image: '',
        source_url: 'https://www.eso.org/public/teles-instr/technology/adaptive_optics/',
        plain_summary: 'Telescopes use deformable mirrors and AI to cancel out blurry air currents so Earth-based cameras see stars almost as clearly as space telescopes.',
        edited: 0,
        date_key: today,
        created_at_label: 'Today • 1h ago',
        reactions_json: JSON.stringify({ resonates: ['shiva_spici'], insightful: ['ananya_cosmos', 'shiva_spici'], curious: ['meera_mind'] }),
        saved_by_json: JSON.stringify(['shiva_spici']),
        comments_json: JSON.stringify([{ id: 'c2', authorId: 'shiva_spici', text: 'Incredible blend of optics physics and AI.', time: '35m' }]),
        created_ts: now - 3600000
      },
      {
        id: 'post-3',
        author_id: 'ananya_cosmos',
        category: 'Science',
        mood: 'Breakthrough',
        text: 'Slow nasal exhale breathing activates parasympathetic vagal tone and measurably steadies working memory before deep research sessions. #science #meditation #ai',
        image: '',
        source_url: 'https://www.cell.com/cell-reports-medicine/fulltext/S2666-3791(22)00474-8',
        plain_summary: 'Making your exhale slightly longer than your inhale signals your nervous system to relax, helping your brain stay focused under pressure.',
        edited: 0,
        date_key: today,
        created_at_label: 'Today • 2h ago',
        reactions_json: JSON.stringify({ resonates: ['shiva_spici'], insightful: ['shiva_spici'], curious: ['arjun_quantum'] }),
        saved_by_json: JSON.stringify([]),
        comments_json: JSON.stringify([]),
        created_ts: now - 7200000
      },
      {
        id: 'post-4',
        author_id: 'meera_mind',
        category: 'Spirituality',
        mood: 'Inspired',
        text: 'Writing down three honest lessons each evening keeps me grounded while learning new things every day. #spirituality #SundaySpiciPrompt',
        image: '',
        source_url: '',
        plain_summary: '',
        edited: 0,
        date_key: yesterday,
        created_at_label: 'Yesterday • 8:30 PM',
        reactions_json: JSON.stringify({ resonates: ['ananya_cosmos'], insightful: [], curious: [] }),
        saved_by_json: JSON.stringify([]),
        comments_json: JSON.stringify([]),
        created_ts: now - 86400000
      },
      {
        id: 'post-5',
        author_id: 'shiva_spici',
        category: 'Science',
        mood: 'Breakthrough',
        text: "Yesterday's R&D log: Mapped out how Spici's Today-Only Live Feed keeps everyone present in today while archiving previous days cleanly on each user's profile. #spici #science",
        image: '',
        source_url: '',
        plain_summary: '',
        edited: 0,
        date_key: yesterday,
        created_at_label: 'Yesterday • 6:15 PM',
        reactions_json: JSON.stringify({ resonates: ['ananya_cosmos', 'arjun_quantum'], insightful: ['meera_mind'], curious: [] }),
        saved_by_json: JSON.stringify([]),
        comments_json: JSON.stringify([]),
        created_ts: now - 90000000
      }
    ];
    for (const p of seedPosts) insertPost.run(p);

    db.prepare(`INSERT OR IGNORE INTO drafts (id, author_id, category, mood, text, updated_at, created_ts) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run('draft-1', 'shiva_spici', 'Science', 'Curious', 'Draft note: Compare 10-minute breathwork heart-rate calm with Pomodoro study intervals this week. #meditation #science', 'Today', now);

    const insertStory = db.prepare(`INSERT OR IGNORE INTO stories (id, user_id, tag, text, image, time_label, created_ts) VALUES (?, ?, ?, ?, ?, ?, ?)`);
    insertStory.run('st-1', 'shiva_spici', 'Spirituality', '10 minutes of stillness each morning sharpens every decision.', '', '10m', now);
    insertStory.run('st-2', 'arjun_quantum', 'Science', 'Observing starlight reminds us how vast curiosity can be.', '', '1h', now - 1000);
    insertStory.run('st-3', 'ananya_cosmos', 'Science', 'Slow breathwork calms the nervous system before deep work.', '', '2h', now - 2000);
    insertStory.run('st-4', 'meera_mind', 'Spirituality', 'Gratitude is the simplest daily upgrade.', '', '3h', now - 3000);

    const insertHighlight = db.prepare(`INSERT OR IGNORE INTO highlights (id, user_id, title, tag, text, image, created_ts) VALUES (?, ?, ?, ?, ?, ?, ?)`);
    insertHighlight.run('hl-1', 'global', 'Stillness', 'Highlight • Spirituality', 'Daily morning silence & breath calibration before opening any device.', '', now);
    insertHighlight.run('hl-2', 'global', 'Cosmos', 'Highlight • Science', 'Favorite notes from astronomy, light spectra, and quantum coherence.', '', now - 1000);
    insertHighlight.run('hl-3', 'global', 'R&D Log', 'Highlight • Spici Lab', 'Building human-centered calm tech & Spici AI from India.', '', now - 2000);

    db.prepare(`INSERT OR IGNORE INTO queries (id, name, email, topic, message, created_at, answer, created_ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run('q-1', 'Rohan Deshmukh', 'rohan@example.in', 'Spici Junior Fellows', 'Would love to contribute student R&D notes on neuroscience and meditation.', '27/11/2026', '', now);

    const insertAQ = db.prepare(`INSERT OR IGNORE INTO answered_queries (id, topic, question, answer, answered_at, created_ts) VALUES (?, ?, ?, ?, ?, ?)`);
    insertAQ.run('aq-1', 'Spirituality & Science', 'How does Spici keep spiritual discussions respectful of scientific evidence?', 'Every Blog and Science post separates lived personal reflections from cited scientific claims — Science posts can attach clickable paper links, and all members agree to our Spici Code of Inquiry.', '28/11/2026', now);
    insertAQ.run('aq-2', 'Spici Junior Fellows', 'Can college students in India contribute R&D notes even as beginners?', 'Yes! Spici is built on "Learning in Public". Engineering, physics, biology, and philosophy students can apply through Queries to co-write cited digests and 30-day focus experiments.', '29/11/2026', now - 1000);

    const insertNotif = db.prepare(`INSERT OR IGNORE INTO notifications (id, user_id, from_id, type, text, time_label, read, created_ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    insertNotif.run('n-1', 'shiva_spici', 'meera_mind', 'follow', 'started following you', '12m ago', 0, now);
    insertNotif.run('n-2', 'shiva_spici', 'ananya_cosmos', 'reaction', 'resonated with your morning silence reflection', '30m ago', 0, now - 1000);
    insertNotif.run('n-3', 'shiva_spici', 'arjun_quantum', 'comment', 'replied on your Science thread', '1h ago', 1, now - 2000);

    const insertDm = db.prepare(`INSERT INTO dms (dm_key, from_id, text, time_label, created_ts) VALUES (?, ?, ?, ?, ?)`);
    if (db.prepare('SELECT COUNT(*) AS count FROM dms').get().count === 0) {
      insertDm.run('ananya_cosmos::shiva_spici', 'ananya_cosmos', 'Hi Shiva! Loved your Day 1 Spici reflection. Want to co-design Experiment #02 on breathwork & working memory?', '10:15 AM', now - 1000);
      insertDm.run('ananya_cosmos::shiva_spici', 'shiva_spici', 'Yes! Let’s document the protocol openly in R&D Experiments.', '10:18 AM', now);
    }

    const insertBlog = db.prepare(`INSERT OR IGNORE INTO blogs (id, slug, title, category, author, date, read_time, image, likes, liked_by_json, summary, excerpt, content_json, references_json, created_ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    insertBlog.run(
      'blog-1', 'why-spici-began-27-11-2026', 'Why Spici Began on 27/11/2026', 'Personal Journal',
      'Vanam Shiva Kumar', '27 Nov 2026', '2 min', '', 42, '[]',
      'Spici started in India to document an honest junior learner journey bridging inner stillness and modern science.',
      'A junior learner’s mission to unite inner awareness and modern science — learning in public from Day 1.',
      JSON.stringify([
        'Spici began in India on 27/11/2026 with one clear aim: share honest life experiences and emerging scientific trends without pretending to have every answer.',
        'Our S · P/C · I emblem represents Spirituality & Science, Physics & Consciousness, and India’s timeless spirit of inquiry.'
      ]),
      JSON.stringify(['Spici Founding Charter (27 Nov 2026), Telangana, India']),
      now
    );
    insertBlog.run(
      'blog-4', '30-day-morning-breathwork-focus-experiment', 'R&D Experiment #01: 30 Days of 10-Min Breathwork + Focus Tracking', 'R&D Experiments',
      'Vanam Shiva Kumar', '29 Nov 2026', '3 min', '', 37, '[]',
      'A structured 30-day self-trial pairing 10 minutes of slow morning nasal breathing with daily deep-focus session logs.',
      'Structured personal trial pairing 10 minutes of morning breath observation with daily uninterrupted study time.',
      JSON.stringify([
        'Hypothesis: Starting the morning with 10 minutes of screen-free nasal breath observation lowers scattered attention during the first 90-minute study block.',
        'Protocol: Log baseline focus duration (Days 1–5), practice 4-second inhale / 6-second exhale each morning (Days 6–30), and record subjective mental noise (1–10) alongside uninterrupted work minutes.',
        'Early observation (Day 3): Noticeably fewer urge-to-check-phone loops during the first hour. Full 30-day dataset will be published openly here.'
      ]),
      JSON.stringify([
        'Balban et al. (2023), Brief structured respiration practices enhance mood and reduce physiological arousal, Cell Reports Medicine',
        'Classical Pranayama observation traditions (India)'
      ]),
      now - 1000
    );
    insertBlog.run(
      'blog-3', '2026-science-trends-human-potential', '2026 Science Trends: AI, Neuro-Cognition & Inner Clarity', 'Science Digest',
      'Ananya Rao (Spici Fellow)', '28 Nov 2026', '3 min', '', 28, '[]',
      'As AI accelerates outer tools, training human attention and emotional steadiness becomes even more essential.',
      'AI and neuroscience are accelerating — inner clarity and critical thinking must grow alongside them.',
      JSON.stringify([
        'Modern AI and open neuroscience tools let any curious student in India explore frontiers once reserved for huge labs.',
        'Pairing empirical scientific literacy with daily contemplative steadiness is how we move measurably beyond habitual cognitive limitations.'
      ]),
      JSON.stringify([
        'Tang, Hölzel & Posner (2015), The neuroscience of mindfulness meditation, Nature Reviews Neuroscience',
        'Open AI & Cognitive Science Research Preprints (2026)'
      ]),
      now - 2000
    );

    db.prepare('INSERT OR IGNORE INTO meta_kv (key, value_json) VALUES (?, ?)').run('featuredPostId', JSON.stringify('post-1'));
    db.prepare('INSERT OR IGNORE INTO meta_kv (key, value_json) VALUES (?, ?)').run('newsletterSubscribers', JSON.stringify(['spicirnd@gmail.com']));
  }
}

function ensureUserDemoHighlights() {
  const now = Date.now();
  const stmt = db.prepare(`INSERT OR IGNORE INTO highlights (id, user_id, title, tag, text, image, created_ts) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  // Assign starter highlights per member so every member dashboard displays their own Highlights
  const seeded = [
    ['hl-shiva-1', 'shiva_spici', 'Stillness', 'Highlight • Spirituality', 'Daily morning silence & breath calibration before opening any device.', '', now],
    ['hl-shiva-2', 'shiva_spici', 'Cosmos', 'Highlight • Science', 'Notes from astronomy, light spectra, and quantum coherence.', '', now - 1000],
    ['hl-shiva-3', 'shiva_spici', 'R&D Log', 'Highlight • Spici Lab', 'Building human-centered calm tech & Spici AI from India.', '', now - 2000],
    ['hl-ananya-1', 'ananya_cosmos', 'Alpha Waves', 'Highlight • Neuroscience', 'Slow 4-6 breathing shifts vagal tone & calms overactive attention loops.', '', now - 500],
    ['hl-ananya-2', 'ananya_cosmos', 'Breath Lab', 'Highlight • R&D Trial', 'Comparing morning meditation EEG steadiness with study focus sessions.', '', now - 1500],
    ['hl-arjun-1', 'arjun_quantum', 'Starlight', 'Highlight • Astronomy', 'Optical interferometry & how telescopes capture ancient light.', '', now - 700],
    ['hl-arjun-2', 'arjun_quantum', 'Quantum', 'Highlight • Physics', 'Exploring measurement, observer effects, and clarity of inquiry.', '', now - 1700],
    ['hl-meera-1', 'meera_mind', 'Gratitude', 'Highlight • Mindfulness', 'Evening journaling notes on calm speech & emotional steadiness.', '', now - 900],
    ['hl-meera-2', 'meera_mind', 'Still Mind', 'Highlight • Reflection', 'Ten quiet minutes before sleep resets the next morning.', '', now - 1900]
  ];
  for (const row of seeded) stmt.run(...row);
}

if (false) {
  seedIfEmpty();
  ensureUserDemoHighlights();
}

function cleanupDemoUsersSqlite() {
  const demoNames = ['shiva_spici', 'ananya_cosmos', 'arjun_quantum', 'meera_mind'];
  try {
    const rows = db.prepare(`SELECT id, uuid FROM users WHERE LOWER(TRIM(username)) IN ('shiva_spici', 'ananya_cosmos', 'arjun_quantum', 'meera_mind') OR LOWER(TRIM(uuid)) IN ('shiva_spici', 'ananya_cosmos', 'arjun_quantum', 'meera_mind')`).all();
    const numericIds = rows.map((r) => r.id).filter((id) => Number.isInteger(Number(id)));
    const ids = Array.from(new Set([...demoNames, ...rows.map((r) => r.uuid).filter(Boolean)]));
    const placeholders = ids.map(() => '?').join(', ');
    if (numericIds.length) {
      const numPh = numericIds.map(() => '?').join(', ');
      db.prepare(`DELETE FROM login_history WHERE user_id IN (${numPh})`).run(...numericIds);
    }
    db.prepare(`DELETE FROM reported_posts WHERE post_id IN (SELECT id FROM posts WHERE author_id IN (${placeholders}))`).run(...ids);
    db.prepare(`DELETE FROM posts WHERE author_id IN (${placeholders})`).run(...ids);
    db.prepare(`DELETE FROM reels WHERE author_id IN (${placeholders})`).run(...ids);
    db.prepare(`DELETE FROM stories WHERE author_id IN (${placeholders})`).run(...ids);
    db.prepare(`DELETE FROM highlights WHERE user_id IN (${placeholders})`).run(...ids);
    db.prepare(`DELETE FROM drafts WHERE user_id IN (${placeholders})`).run(...ids);
    db.prepare(`DELETE FROM notifications WHERE user_id IN (${placeholders}) OR from_id IN (${placeholders})`).run(...ids, ...ids);
    db.prepare(`DELETE FROM dms WHERE from_id IN (${placeholders})`).run(...ids);
    db.prepare(`DELETE FROM daily_poll_votes WHERE user_id IN (${placeholders})`).run(...ids);
    db.prepare(`DELETE FROM users WHERE LOWER(TRIM(username)) IN ('shiva_spici', 'ananya_cosmos', 'arjun_quantum', 'meera_mind') OR LOWER(TRIM(uuid)) IN ('shiva_spici', 'ananya_cosmos', 'arjun_quantum', 'meera_mind')`).run();
  } catch (err) {
    console.error('[Spici SQLite] Demo user cleanup failed:', err);
  }
}

// ── Query & Mutation Exports ──────────────────────────────────────────────────
const sqliteApi = {
  db,
  getDateKeyOffset,
  formatUserForClient,

  // Auth / Users
  getUserCount() {
    return db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  },
  createUser(data) {
    const row = Object.assign({
      gender: '',
      country: 'India',
      city: '',
      education: '',
      referred_by: ''
    }, data);
    const userCount = this.getUserCount();
    row.is_founding = userCount < 500 ? 1 : 0;
    row.invite_count = 0;
    let referredBy = '';
    const rawRef = String(row.referred_by || '').trim().replace(/^@/, '').slice(0, 64);
    if (rawRef && rawRef.toLowerCase() !== String(row.username || '').toLowerCase()) {
      const refUser = this.findByUsername(rawRef);
      if (refUser) {
        referredBy = refUser.username;
        db.prepare(
          'UPDATE users SET invite_count = COALESCE(invite_count, 0) + 1, is_founding = CASE WHEN COALESCE(invite_count, 0) + 1 >= 3 THEN 1 ELSE COALESCE(is_founding, 0) END WHERE id = ?'
        ).run(refUser.id);
      }
    }
    row.referred_by = referredBy;
    const stmt = db.prepare(`
      INSERT INTO users (
        uuid, username, email, password_hash, display_name, phone, gender, country, city, education, focus, bio,
        role, avatar_url, avatar_color, streak, verified, following_json, followers_json, referred_by, invite_count, is_founding
      ) VALUES (
        @uuid, @username, @email, @password_hash, @display_name, @phone, @gender, @country, @city, @education, @focus, @bio,
        @role, @avatar_url, @avatar_color, @streak, @verified, @following_json, @followers_json, @referred_by, @invite_count, @is_founding
      )
    `);
    return stmt.run(row);
  },

  findByUsername(username) {
    return db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(username);
  },

  findByEmail(email) {
    return db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE').get(email);
  },

  findByPhone(phone) {
    const digits = String(phone || '').replace(/\D+/g, '');
    if (digits.length < 7) return null;
    const rows = db.prepare("SELECT * FROM users WHERE phone != '' AND phone IS NOT NULL").all();
    return rows.find((r) => {
      const rDigits = String(r.phone || '').replace(/\D+/g, '');
      return rDigits === digits || (digits.length >= 10 && rDigits.endsWith(digits.slice(-10)));
    }) || null;
  },

  findByLogin(identifier) {
    const clean = String(identifier || '').trim().replace(/^@/, '');
    const byNameOrEmail = db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE').get(clean, clean);
    if (byNameOrEmail) return byNameOrEmail;
    return this.findByPhone(clean);
  },

  updatePassword(uuid, passwordHash) {
    return db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE uuid = ?").run(passwordHash, uuid);
  },

  findByUuid(uuid) {
    return db.prepare('SELECT * FROM users WHERE uuid = ?').get(uuid);
  },

  updateLastLogin(id) {
    return db.prepare("UPDATE users SET last_login = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(id);
  },

  logLogin(userId, action, ip, ua) {
    return db.prepare('INSERT INTO login_history (user_id, action, ip_address, user_agent) VALUES (?, ?, ?, ?)').run(userId, action || 'login', ip || '', ua || '');
  },

  updateProfile(uuid, { display_name, focus, bio, gender, country, city, education, avatar_url }) {
    const existing = this.findByUuid(uuid);
    if (!existing) return null;
    db.prepare(`
      UPDATE users
      SET display_name = ?, focus = ?, bio = ?, gender = ?, country = ?, city = ?, education = ?, avatar_url = ?, updated_at = datetime('now')
      WHERE uuid = ?
    `).run(
      display_name ?? existing.display_name,
      focus ?? existing.focus,
      bio ?? existing.bio,
      gender ?? existing.gender,
      country ?? existing.country,
      city ?? existing.city,
      education ?? existing.education,
      avatar_url !== undefined ? avatar_url : existing.avatar_url,
      uuid
    );
    return this.findByUuid(uuid);
  },

  deleteUserByUuid(uuid) {
    const user = this.findByUuid(uuid);
    if (!user) return false;
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM posts WHERE author_id = ?').run(uuid);
      db.prepare('DELETE FROM drafts WHERE author_id = ?').run(uuid);
      db.prepare('DELETE FROM reels WHERE author_id = ?').run(uuid);
      db.prepare('DELETE FROM stories WHERE user_id = ?').run(uuid);
      db.prepare('DELETE FROM highlights WHERE user_id = ?').run(uuid);
      db.prepare('DELETE FROM notifications WHERE user_id = ? OR from_id = ?').run(uuid, uuid);
      db.prepare('DELETE FROM agent_sessions WHERE user_id = ?').run(uuid);
      db.prepare('DELETE FROM agent_memory WHERE user_id = ?').run(uuid);
      db.prepare('DELETE FROM knowledge_vault WHERE owner_id = ?').run(uuid);
      db.prepare('DELETE FROM users WHERE uuid = ?').run(uuid);
    });
    tx();
    return true;
  },

  toggleFollow(meUuid, targetUuid) {
    const me = this.findByUuid(meUuid);
    const target = this.findByUuid(targetUuid);
    if (!me || !target || me.uuid === target.uuid) return null;

    let myFollowing = parseJson(me.following_json, []);
    let targetFollowers = parseJson(target.followers_json, []);
    let nowFollowing = false;

    if (myFollowing.includes(target.uuid)) {
      myFollowing = myFollowing.filter((id) => id !== target.uuid);
      targetFollowers = targetFollowers.filter((id) => id !== me.uuid);
      nowFollowing = false;
    } else {
      myFollowing.push(target.uuid);
      if (!targetFollowers.includes(me.uuid)) targetFollowers.push(me.uuid);
      nowFollowing = true;

      db.prepare('INSERT INTO notifications (id, user_id, from_id, type, text, time_label, read, created_ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run('n-' + Date.now() + '-' + Math.floor(Math.random() * 1000), target.uuid, me.uuid, 'follow', 'started following you', 'Just now', 0, Date.now());
    }

    const tx = db.transaction(() => {
      db.prepare("UPDATE users SET following_json = ?, updated_at = datetime('now') WHERE uuid = ?").run(JSON.stringify(myFollowing), me.uuid);
      db.prepare("UPDATE users SET followers_json = ?, updated_at = datetime('now') WHERE uuid = ?").run(JSON.stringify(targetFollowers), target.uuid);
    });
    tx();

    const isMutual = nowFollowing && parseJson(me.followers_json, []).includes(target.uuid);
    return { nowFollowing, isMutual, targetUsername: target.username };
  },

  // Real-time Full State Snapshot
  getFullStateSnapshot(currentUserUuid = null) {
    const userRows = db.prepare('SELECT * FROM users WHERE is_active = 1 ORDER BY id ASC').all();
    const users = userRows.map((u) => formatUserForClient(u, u.uuid === currentUserUuid));

    const posts = db.prepare('SELECT * FROM posts ORDER BY created_ts DESC').all().map((p) => ({
      id: p.id,
      authorId: p.author_id,
      category: p.category,
      mood: p.mood,
      topic: p.topic || '',
      text: p.text,
      image: cleanLegacyVisual(p.image),
      sourceUrl: p.source_url || '',
      plainSummary: p.plain_summary || '',
      edited: Boolean(p.edited),
      archived: Boolean(p.archived),
      pinned: Boolean(p.is_pinned || p.pinned),
      isPinned: Boolean(p.is_pinned || p.pinned),
      pinnedAt: Number(p.pinned_at || 0),
      dateKey: p.date_key,
      createdAt: p.created_at_label,
      createdTs: Number(p.created_ts || 0),
      viewsCount: Number(p.views_count || 0),
      reactions: parseJson(p.reactions_json, { resonates: [], insightful: [], curious: [] }),
      savedBy: parseJson(p.saved_by_json, []),
      repostedBy: parseJson(p.reposted_by_json, []),
      comments: parseJson(p.comments_json, [])
    }));

    const reels = db.prepare('SELECT * FROM reels ORDER BY created_ts DESC').all()
      .filter((r) => !( (r.mode === 'audio' || r.mode === 'visual') && !r.video_url ))
      .map((r) => ({
        id: r.id,
        authorId: r.author_id,
        realm: r.realm,
        mode: r.mode,
        title: r.title,
        caption: r.caption,
        credit: r.credit,
        image: cleanLegacyVisual(r.image),
        videoUrl: r.video_url,
        edited: Boolean(r.edited),
        pinned: Boolean(r.pinned),
        pinnedAt: Number(r.pinned_at || 0),
        createdTs: Number(r.created_ts || 0),
        likes: parseJson(r.likes_json, []),
        savedBy: parseJson(r.saved_by_json, []),
        repostedBy: parseJson(r.reposted_by_json, []),
        comments: parseJson(r.comments_json, [])
      }));

    const stories = db.prepare('SELECT * FROM stories ORDER BY created_ts DESC').all().map((s) => ({
      id: s.id,
      userId: s.user_id,
      tag: s.tag,
      text: s.text,
      image: cleanLegacyVisual(s.image),
      time: s.time_label,
      comments: parseJson(s.comments_json, [])
    }));

    const highlights = db.prepare('SELECT * FROM highlights ORDER BY created_ts DESC')
      .all()
      .map((h) => ({
        id: h.id,
        userId: h.user_id || 'global',
        title: h.title,
        tag: h.tag,
        text: h.text,
        image: cleanLegacyVisual(h.image),
        comments: parseJson(h.comments_json, [])
      }));

    const drafts = currentUserUuid
      ? db.prepare('SELECT * FROM drafts WHERE author_id = ? ORDER BY created_ts DESC').all(currentUserUuid).map((d) => ({
          id: d.id,
          authorId: d.author_id,
          category: d.category,
          mood: d.mood,
          text: d.text,
          updatedAt: d.updated_at
        }))
      : [];

    const notifications = currentUserUuid
      ? db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_ts DESC LIMIT 50').all(currentUserUuid).map((n) => ({
          id: n.id,
          userId: n.user_id,
          fromId: n.from_id,
          type: n.type,
          text: n.text,
          time: n.time_label,
          read: Boolean(n.read)
        }))
      : [];

    const dms = {};
    if (currentUserUuid) {
      const dmRows = db.prepare('SELECT * FROM dms ORDER BY id ASC').all();
      for (const row of dmRows) {
        const participants = row.dm_key.split('::');
        if (participants.includes(currentUserUuid)) {
          if (!dms[row.dm_key]) dms[row.dm_key] = [];
          dms[row.dm_key].push({ fromId: row.from_id, text: row.text, time: row.time_label });
        }
      }
    }

    const queries = db.prepare('SELECT * FROM queries ORDER BY created_ts DESC').all().map((q) => ({
      id: q.id,
      name: q.name,
      email: q.email,
      topic: q.topic,
      message: q.message,
      createdAt: q.created_at,
      answer: q.answer || ''
    }));

    const answeredQueries = db.prepare('SELECT * FROM answered_queries ORDER BY created_ts DESC').all().map((a) => ({
      id: a.id,
      topic: a.topic,
      question: a.question,
      answer: a.answer,
      answeredAt: a.answered_at
    }));

    const blogs = db.prepare('SELECT * FROM blogs ORDER BY created_ts DESC').all().map((b) => {
      const likedBy = parseJson(b.liked_by_json, []);
      return {
        id: b.id,
        slug: b.slug,
        title: b.title,
        category: b.category,
        author: b.author,
        date: b.date,
        readTime: b.read_time,
        image: b.image,
        likes: b.likes,
        likedByMe: currentUserUuid ? likedBy.includes(currentUserUuid) : false,
        summary: b.summary,
        excerpt: b.excerpt,
        content: parseJson(b.content_json, []),
        references: parseJson(b.references_json, [])
      };
    });

    const reportedPosts = db.prepare('SELECT * FROM reported_posts ORDER BY created_ts DESC').all().map((r) => ({
      id: r.id,
      postId: r.post_id
    }));

    const featuredRow = db.prepare('SELECT value_json FROM meta_kv WHERE key = ?').get('featuredPostId');
    const subsRow = db.prepare('SELECT value_json FROM meta_kv WHERE key = ?').get('newsletterSubscribers');
    const agentSessions = currentUserUuid ? this.getAgentSessions(currentUserUuid) : [];
    const agentMemory = currentUserUuid ? this.getUserMemories(currentUserUuid) : [];
    const knowledgeVault = this.getKnowledgeVault(currentUserUuid);

    return {
      users,
      posts,
      reels,
      stories,
      highlights,
      drafts,
      notifications,
      dms,
      queries,
      answeredQueries,
      blogs,
      reportedPosts,
      featuredPostId: featuredRow ? parseJson(featuredRow.value_json, 'post-1') : 'post-1',
      newsletterSubscribers: subsRow ? parseJson(subsRow.value_json, []) : [],
      agentSessions,
      agentMemory,
      knowledgeVault
    };
  },

  // Posts CRUD
  getDailyPollSummary(pollDate, userId = null) {
    const rows = db.prepare(
      'SELECT choice, COUNT(*) AS cnt FROM daily_poll_votes WHERE poll_date = ? GROUP BY choice'
    ).all(pollDate);
    let countA = 0;
    let countB = 0;
    for (const row of rows) {
      if (String(row.choice).trim().toUpperCase() === 'A') countA = Number(row.cnt || 0);
      if (String(row.choice).trim().toUpperCase() === 'B') countB = Number(row.cnt || 0);
    }
    let userChoice = null;
    if (userId) {
      const u = db.prepare(
        'SELECT choice FROM daily_poll_votes WHERE poll_date = ? AND user_id = ? LIMIT 1'
      ).get(pollDate, userId);
      if (u && u.choice) userChoice = String(u.choice).trim().toUpperCase();
    }
    const totalVotes = countA + countB;
    return {
      totalVotes,
      countA,
      countB,
      pctA: totalVotes ? Math.round((countA / totalVotes) * 100) : 0,
      pctB: totalVotes ? Math.round((countB / totalVotes) * 100) : 0,
      userChoice
    };
  },

  voteDailyPoll(pollDate, userId, choice) {
    db.prepare(
      `INSERT INTO daily_poll_votes (poll_date, user_id, choice)
       VALUES (?, ?, ?)
       ON CONFLICT (poll_date, user_id) DO UPDATE SET choice = excluded.choice`
    ).run(pollDate, userId, choice);
    return this.getDailyPollSummary(pollDate, userId);
  },

  getTodaysPulsePosts(limit = 25) {
    const todayKey = getDateKeyOffset(0);
    const lim = Math.min(25, Math.max(1, Number(limit) || 25));
    const rows = db.prepare(
      'SELECT text FROM posts WHERE date_key = ? AND COALESCE(archived, 0) = 0 ORDER BY created_ts DESC LIMIT ?'
    ).all(todayKey, lim);
    return rows.map((row) => String(row.text || '').trim()).filter(Boolean);
  },

  getPostById(postId) {
    return db.prepare(
      `SELECT p.id, p.author_id, p.category, p.text, p.image, u.display_name, u.username
       FROM posts p
       LEFT JOIN users u ON u.uuid = p.author_id
       WHERE p.id = ? LIMIT 1`
    ).get(postId) || null;
  },

  incrementPostViews(ids = []) {
    const cleanIds = [...new Set((ids || []).map((x) => String(x || '').trim()).filter(Boolean))].slice(0, 50);
    if (!cleanIds.length) return 0;
    const placeholders = cleanIds.map(() => '?').join(',');
    const info = db.prepare(
      `UPDATE posts SET views_count = COALESCE(views_count, 0) + 1 WHERE id IN (${placeholders})`
    ).run(...cleanIds);
    return info.changes || 0;
  },

  createPost(p) {
    db.prepare(`
      INSERT INTO posts (id, author_id, category, mood, topic, text, image, source_url, plain_summary, edited, date_key, created_at_label, reactions_json, saved_by_json, comments_json, created_ts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, '[]', '[]', ?)
    `).run(
      p.id,
      p.authorId,
      p.category || 'Spirituality',
      p.mood || 'Peaceful',
      String(p.topic || '').slice(0, 32),
      p.text,
      p.image || '',
      p.sourceUrl || '',
      p.plainSummary || '',
      p.dateKey || getDateKeyOffset(0),
      p.createdAt || 'Today • Just now',
      JSON.stringify({ resonates: [], insightful: [], curious: [] }),
      Date.now()
    );
    if (p.authorId) {
      const uRow = db.prepare('SELECT streak_count, last_post_date FROM users WHERE uuid = ?').get(p.authorId);
      if (uRow) {
        const today = getDateKeyOffset(0);
        const yesterday = getDateKeyOffset(-1);
        const lastDate = uRow.last_post_date || '';
        const nextStreak = lastDate === today
          ? Math.max(1, Number(uRow.streak_count || 0))
          : (lastDate === yesterday ? Number(uRow.streak_count || 0) + 1 : 1);
        db.prepare("UPDATE users SET streak_count = ?, streak = ?, last_post_date = ?, updated_at = datetime('now') WHERE uuid = ?")
          .run(nextStreak, nextStreak, today, p.authorId);
      }
    }
  },

  updatePost(postId, authorId, { text, sourceUrl }) {
    const row = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId);
    if (!row || row.author_id !== authorId) return false;
    db.prepare('UPDATE posts SET text = ?, source_url = ?, edited = 1 WHERE id = ?').run(text, sourceUrl || '', postId);
    return true;
  },

  toggleArchivePost(postId, authorId) {
    const row = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId);
    if (!row || row.author_id !== authorId) return null;
    const next = row.archived ? 0 : 1;
    if (next) {
      db.prepare('UPDATE posts SET archived = 1, pinned = 0, pinned_at = 0 WHERE id = ?').run(postId);
    } else {
      db.prepare('UPDATE posts SET archived = 0 WHERE id = ?').run(postId);
    }
    return { archived: Boolean(next) };
  },

  togglePinPost(postId, authorId) {
    const row = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId);
    if (!row) return { status: 404, error: 'Post not found.' };
    if (row.author_id !== authorId) return { status: 403, error: 'Not authorized to pin this post.' };
    const currentlyPinned = Boolean(row.is_pinned || row.pinned);
    if (!currentlyPinned && row.archived) {
      return { status: 400, error: 'Unarchive this post before pinning it.' };
    }
    const next = !currentlyPinned;
    if (next) {
      const pCount = db.prepare(
        'SELECT COUNT(*) AS c FROM posts WHERE author_id = ? AND (COALESCE(is_pinned, 0) = 1 OR COALESCE(pinned, 0) = 1) AND COALESCE(archived, 0) = 0'
      ).get(authorId).c;
      if (pCount >= 3) {
        return { status: 400, error: 'You can pin up to 3 posts.' };
      }
    }
    const pinnedAt = next ? Date.now() : null;
    db.prepare('UPDATE posts SET is_pinned = ?, pinned = ?, pinned_at = ? WHERE id = ?')
      .run(next ? 1 : 0, next ? 1 : 0, pinnedAt, postId);
    return { status: 200, pinned: next, is_pinned: next, pinnedAt: pinnedAt || 0 };
  },

  deletePost(postId, authorId, isAdmin = false) {
    const row = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId);
    if (!row) return false;
    if (!isAdmin && row.author_id !== authorId) return false;
    db.prepare('DELETE FROM posts WHERE id = ?').run(postId);
    db.prepare('DELETE FROM reported_posts WHERE post_id = ?').run(postId);
    return true;
  },

  reactPost(postId, userId, reactType) {
    const row = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId);
    if (!row) return null;
    const reactions = parseJson(row.reactions_json, { resonates: [], insightful: [], curious: [] });
    const list = reactions[reactType] || [];
    reactions[reactType] = list.includes(userId) ? list.filter((id) => id !== userId) : [...list, userId];
    db.prepare('UPDATE posts SET reactions_json = ? WHERE id = ?').run(JSON.stringify(reactions), postId);
    return reactions;
  },

  savePost(postId, userId) {
    const row = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId);
    if (!row) return null;
    let savedBy = parseJson(row.saved_by_json, []);
    const had = savedBy.includes(userId);
    savedBy = had ? savedBy.filter((id) => id !== userId) : [...savedBy, userId];
    db.prepare('UPDATE posts SET saved_by_json = ? WHERE id = ?').run(JSON.stringify(savedBy), postId);
    return !had;
  },

  repostPost(postId, userId) {
    const row = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId);
    if (!row) return null;
    let repostedBy = parseJson(row.reposted_by_json, []);
    const had = repostedBy.includes(userId);
    repostedBy = had ? repostedBy.filter((id) => id !== userId) : [...repostedBy, userId];
    db.prepare('UPDATE posts SET reposted_by_json = ? WHERE id = ?').run(JSON.stringify(repostedBy), postId);
    if (!had && row.author_id !== userId) {
      db.prepare('INSERT INTO notifications (id, user_id, from_id, type, text, time_label, read, created_ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run('n-' + Date.now() + '-' + Math.floor(Math.random() * 1000), row.author_id, userId, 'repost', 'reposted your post', 'Just now', 0, Date.now());
    }
    return { reposted: !had, repostedBy };
  },

  addPostComment(postId, comment, notifyAuthor = true) {
    const row = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId);
    if (!row) return null;
    const comments = parseJson(row.comments_json, []);
    comments.push({ ...comment, createdTs: comment.createdTs || Date.now(), likes: Array.isArray(comment.likes) ? comment.likes : [], replies: Array.isArray(comment.replies) ? comment.replies : [] });
    db.prepare('UPDATE posts SET comments_json = ? WHERE id = ?').run(JSON.stringify(comments), postId);
    if (notifyAuthor && row.author_id !== comment.authorId && comment.authorId !== 'spici_ai') {
      db.prepare('INSERT INTO notifications (id, user_id, from_id, type, text, time_label, read, created_ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run('n-' + Date.now() + '-' + Math.floor(Math.random() * 1000), row.author_id, comment.authorId, 'comment', 'replied to your reflection', 'Just now', 0, Date.now());
    }
    return comments;
  },
  likePostComment(postId, commentId, userId, replyId = '') {
    return toggleJsonCommentLike('posts', postId, commentId, userId, replyId);
  },
  replyPostComment(postId, commentId, reply) {
    return addJsonCommentReply('posts', 'author_id', postId, commentId, reply);
  },
  deletePostComment(postId, commentId, actorId, isAdmin = false, replyId = '') {
    return removeJsonComment('posts', 'author_id', postId, commentId, actorId, isAdmin, replyId);
  },

  // Drafts
  createDraft(d) {
    db.prepare('INSERT INTO drafts (id, author_id, category, mood, text, updated_at, created_ts) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(d.id, d.authorId, d.category, d.mood, d.text, d.updatedAt || 'Just now', Date.now());
  },
  deleteDraft(draftId, authorId) {
    db.prepare('DELETE FROM drafts WHERE id = ? AND author_id = ?').run(draftId, authorId);
  },
  publishDraft(draftId, authorId) {
    const d = db.prepare('SELECT * FROM drafts WHERE id = ? AND author_id = ?').get(draftId, authorId);
    if (!d) return null;
    const postId = 'post-' + Date.now();
    this.createPost({
      id: postId,
      authorId,
      category: d.category,
      mood: d.mood,
      text: d.text,
      dateKey: getDateKeyOffset(0),
      createdAt: 'Today • Just now'
    });
    db.prepare('DELETE FROM drafts WHERE id = ?').run(draftId);
    return postId;
  },

  // Reels
  createReel(r) {
    db.prepare(`
      INSERT INTO reels (id, author_id, realm, mode, title, caption, credit, image, video_url, edited, likes_json, saved_by_json, comments_json, created_ts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '[]', '[]', '[]', ?)
    `).run(r.id, r.authorId, r.realm, r.mode || 'video', r.title, r.caption, r.credit || '', cleanLegacyVisual(r.image), r.videoUrl || '', Date.now());
  },
  updateReel(reelId, authorId, { title, caption, realm, credit }) {
    const row = db.prepare('SELECT * FROM reels WHERE id = ?').get(reelId);
    if (!row || row.author_id !== authorId) return false;
    db.prepare('UPDATE reels SET title = ?, caption = ?, realm = ?, credit = ?, edited = 1 WHERE id = ?')
      .run(title, caption, realm || row.realm || 'Spirituality', credit || '', reelId);
    return true;
  },
  deleteReel(reelId, authorId, isAdmin = false) {
    const row = db.prepare('SELECT * FROM reels WHERE id = ?').get(reelId);
    if (!row) return false;
    if (!isAdmin && row.author_id !== authorId) return false;
    db.prepare('DELETE FROM reels WHERE id = ?').run(reelId);
    return true;
  },
  likeReel(reelId, userId) {
    const row = db.prepare('SELECT * FROM reels WHERE id = ?').get(reelId);
    if (!row) return null;
    let likes = parseJson(row.likes_json, []);
    likes = likes.includes(userId) ? likes.filter((id) => id !== userId) : [...likes, userId];
    db.prepare('UPDATE reels SET likes_json = ? WHERE id = ?').run(JSON.stringify(likes), reelId);
    return likes;
  },
  saveReel(reelId, userId) {
    const row = db.prepare('SELECT * FROM reels WHERE id = ?').get(reelId);
    if (!row) return null;
    let savedBy = parseJson(row.saved_by_json, []);
    const had = savedBy.includes(userId);
    savedBy = had ? savedBy.filter((id) => id !== userId) : [...savedBy, userId];
    db.prepare('UPDATE reels SET saved_by_json = ? WHERE id = ?').run(JSON.stringify(savedBy), reelId);
    return !had;
  },
  repostReel(reelId, userId) {
    const row = db.prepare('SELECT * FROM reels WHERE id = ?').get(reelId);
    if (!row) return null;
    let repostedBy = parseJson(row.reposted_by_json, []);
    const had = repostedBy.includes(userId);
    repostedBy = had ? repostedBy.filter((id) => id !== userId) : [...repostedBy, userId];
    db.prepare('UPDATE reels SET reposted_by_json = ? WHERE id = ?').run(JSON.stringify(repostedBy), reelId);
    if (!had && row.author_id !== userId) {
      db.prepare('INSERT INTO notifications (id, user_id, from_id, type, text, time_label, read, created_ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run('n-' + Date.now() + '-' + Math.floor(Math.random() * 1000), row.author_id, userId, 'repost', 'reposted your reel', 'Just now', 0, Date.now());
    }
    return { reposted: !had, repostedBy };
  },
  commentReel(reelId, comment) {
    const row = db.prepare('SELECT * FROM reels WHERE id = ?').get(reelId);
    if (!row) return null;
    const comments = parseJson(row.comments_json, []);
    comments.push({ ...comment, createdTs: comment.createdTs || Date.now(), likes: Array.isArray(comment.likes) ? comment.likes : [], replies: Array.isArray(comment.replies) ? comment.replies : [] });
    db.prepare('UPDATE reels SET comments_json = ? WHERE id = ?').run(JSON.stringify(comments), reelId);
    return comments;
  },
  likeReelComment(reelId, commentId, userId, replyId = '') {
    return toggleJsonCommentLike('reels', reelId, commentId, userId, replyId);
  },
  replyReelComment(reelId, commentId, reply) {
    return addJsonCommentReply('reels', 'author_id', reelId, commentId, reply);
  },
  deleteReelComment(reelId, commentId, actorId, isAdmin = false, replyId = '') {
    return removeJsonComment('reels', 'author_id', reelId, commentId, actorId, isAdmin, replyId);
  },
  togglePinReel(reelId, authorId) {
    const row = db.prepare('SELECT * FROM reels WHERE id = ?').get(reelId);
    if (!row) return { status: 404, error: 'Reel not found.' };
    if (row.author_id !== authorId) return { status: 403, error: 'Not authorized to pin this reel.' };
    const next = row.pinned ? 0 : 1;
    if (next) {
      const pCount = db.prepare('SELECT COUNT(*) AS c FROM posts WHERE author_id = ? AND pinned = 1 AND COALESCE(archived, 0) = 0').get(authorId).c;
      const rCount = db.prepare('SELECT COUNT(*) AS c FROM reels WHERE author_id = ? AND pinned = 1').get(authorId).c;
      if (pCount + rCount >= 3) {
        return { status: 400, error: 'You can pin up to 3 posts or reels on your profile. Unpin one first.' };
      }
    }
    const pinnedAt = next ? Date.now() : 0;
    db.prepare('UPDATE reels SET pinned = ?, pinned_at = ? WHERE id = ?').run(next, pinnedAt, reelId);
    return { status: 200, pinned: Boolean(next), pinnedAt };
  },

  // Stories & Highlights
  createStory(s) {
    db.prepare('INSERT INTO stories (id, user_id, tag, text, image, time_label, comments_json, created_ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(s.id || 'st-' + Date.now(), s.userId, s.tag, s.text, s.image || '', s.time || 'Just now', '[]', Date.now());
  },
  deleteStory(storyId, actorId, isAdmin = false) {
    const row = db.prepare('SELECT * FROM stories WHERE id = ?').get(storyId);
    if (!row) return false;
    if (!isAdmin && row.user_id !== actorId) return false;
    db.prepare('DELETE FROM stories WHERE id = ?').run(storyId);
    return true;
  },
  commentStory(storyId, comment) {
    const row = db.prepare('SELECT * FROM stories WHERE id = ?').get(storyId);
    if (!row) return null;
    const comments = parseJson(row.comments_json, []);
    comments.push(comment);
    db.prepare('UPDATE stories SET comments_json = ? WHERE id = ?').run(JSON.stringify(comments), storyId);
    return comments;
  },
  deleteStoryComment(storyId, commentId, actorId, isAdmin = false) {
    return removeJsonComment('stories', 'user_id', storyId, commentId, actorId, isAdmin);
  },
  createHighlight(h) {
    db.prepare('INSERT INTO highlights (id, user_id, title, tag, text, image, comments_json, created_ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(h.id || 'hl-' + Date.now(), h.userId || 'global', h.title, h.tag, h.text, h.image || '', '[]', Date.now());
  },
  deleteHighlight(highlightId, actorId, isAdmin = false) {
    const row = db.prepare('SELECT * FROM highlights WHERE id = ?').get(highlightId);
    if (!row) return false;
    if (!isAdmin && row.user_id !== actorId) return false;
    db.prepare('DELETE FROM highlights WHERE id = ?').run(highlightId);
    return true;
  },
  commentHighlight(highlightId, comment) {
    const row = db.prepare('SELECT * FROM highlights WHERE id = ?').get(highlightId);
    if (!row) return null;
    const comments = parseJson(row.comments_json, []);
    comments.push(comment);
    db.prepare('UPDATE highlights SET comments_json = ? WHERE id = ?').run(JSON.stringify(comments), highlightId);
    return comments;
  },
  deleteHighlightComment(highlightId, commentId, actorId, isAdmin = false) {
    return removeJsonComment('highlights', 'user_id', highlightId, commentId, actorId, isAdmin);
  },

  // Notifications & DMs
  markNotificationsRead(userId) {
    db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').run(userId);
  },
  sendDm(dmKey, fromId, text, timeLabel) {
    db.prepare('INSERT INTO dms (dm_key, from_id, text, time_label, created_ts) VALUES (?, ?, ?, ?, ?)')
      .run(dmKey, fromId, text, timeLabel || 'Just now', Date.now());
  },

  // Queries & Blogs & Admin
  createQuery(q) {
    db.prepare('INSERT INTO queries (id, name, email, topic, message, created_at, answer, created_ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(q.id, q.name, q.email, q.topic, q.message, q.createdAt, '', Date.now());
  },
  answerQuery(queryId, answer, answeredAt) {
    const q = db.prepare('SELECT * FROM queries WHERE id = ?').get(queryId);
    if (!q) return false;
    db.prepare('UPDATE queries SET answer = ? WHERE id = ?').run(answer, queryId);
    db.prepare('INSERT INTO answered_queries (id, topic, question, answer, answered_at, created_ts) VALUES (?, ?, ?, ?, ?, ?)')
      .run('aq-' + Date.now(), q.topic, q.message, answer, answeredAt || 'Today', Date.now());
    return true;
  },
  createBlog(b) {
    db.prepare(`
      INSERT INTO blogs (id, slug, title, category, author, date, read_time, image, likes, liked_by_json, summary, excerpt, content_json, references_json, created_ts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(b.id, b.slug, b.title, b.category, b.author, b.date, b.readTime, b.image, b.likes || 1, JSON.stringify(b.likedBy || []), b.summary, b.excerpt, JSON.stringify(b.content || []), JSON.stringify(b.references || []), Date.now());
  },
  likeBlog(blogId, userId) {
    const b = db.prepare('SELECT * FROM blogs WHERE id = ?').get(blogId);
    if (!b) return null;
    let likedBy = parseJson(b.liked_by_json, []);
    let likes = Number(b.likes || 0);
    if (userId) {
      if (likedBy.includes(userId)) {
        likedBy = likedBy.filter((id) => id !== userId);
        likes = Math.max(0, likes - 1);
      } else {
        likedBy.push(userId);
        likes += 1;
      }
      db.prepare('UPDATE blogs SET likes = ?, liked_by_json = ? WHERE id = ?').run(likes, JSON.stringify(likedBy), blogId);
    } else {
      likes += 1;
      db.prepare('UPDATE blogs SET likes = ? WHERE id = ?').run(likes, blogId);
    }
    return likes;
  },
  addNewsletterSubscriber(email) {
    const row = db.prepare('SELECT value_json FROM meta_kv WHERE key = ?').get('newsletterSubscribers');
    const subs = row ? parseJson(row.value_json, []) : [];
    if (!subs.includes(email)) subs.push(email);
    db.prepare('INSERT OR REPLACE INTO meta_kv (key, value_json) VALUES (?, ?)').run('newsletterSubscribers', JSON.stringify(subs));
  },
  setFeaturedPost(postId) {
    db.prepare('INSERT OR REPLACE INTO meta_kv (key, value_json) VALUES (?, ?)').run('featuredPostId', JSON.stringify(postId));
  },
  reportPost(postId, reportedBy) {
    db.prepare('INSERT INTO reported_posts (id, post_id, reported_by, created_ts) VALUES (?, ?, ?, ?)')
      .run('rep-' + Date.now(), postId, reportedBy || '', Date.now());
  },
  dismissReport(reportId) {
    db.prepare('DELETE FROM reported_posts WHERE id = ?').run(reportId);
  },

  // Spici AI Agent: Persistent Sessions, Knowledge Vault & Long-Term Memory
  ensureDefaultKnowledgeVault() {
    const count = db.prepare('SELECT COUNT(*) AS c FROM knowledge_vault').get().c;
    if (count > 0) return;
    const { DEFAULT_KNOWLEDGE_VAULT } = require('../agent/spiciBot');
    const stmt = db.prepare(`
      INSERT OR IGNORE INTO knowledge_vault (id, owner_id, title, category, tags, content, content_te, content_hi, source, is_public, created_ts)
      VALUES (?, 'global', ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);
    const now = Date.now();
    DEFAULT_KNOWLEDGE_VAULT.forEach((k, idx) => {
      stmt.run(k.id, k.title, k.category, k.tags || '', k.content, k.contentTe || '', k.contentHi || '', k.source || 'Spici Knowledge Vault', now - idx * 1000);
    });
  },
  getKnowledgeVault(userId = null) {
    this.ensureDefaultKnowledgeVault();
    const rows = userId
      ? db.prepare('SELECT * FROM knowledge_vault WHERE is_public = 1 OR owner_id = ? ORDER BY created_ts DESC').all(userId)
      : db.prepare('SELECT * FROM knowledge_vault WHERE is_public = 1 ORDER BY created_ts DESC').all();
    return rows.map((r) => ({
      id: r.id,
      ownerId: r.owner_id,
      title: r.title,
      category: r.category,
      tags: r.tags || '',
      content: r.content,
      contentTe: r.content_te || '',
      contentHi: r.content_hi || '',
      source: r.source || 'Spici Knowledge Vault',
      isPublic: Boolean(r.is_public)
    }));
  },
  addKnowledgeVaultEntry(entry) {
    this.ensureDefaultKnowledgeVault();
    const id = entry.id || ('kv-' + Date.now() + '-' + Math.floor(Math.random() * 1000));
    db.prepare(`
      INSERT OR REPLACE INTO knowledge_vault (id, owner_id, title, category, tags, content, content_te, content_hi, source, is_public, created_ts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      entry.ownerId || 'global',
      entry.title,
      entry.category || 'Spirituality',
      entry.tags || '',
      entry.content,
      entry.contentTe || '',
      entry.contentHi || '',
      entry.source || 'Spici Knowledge Vault',
      entry.isPublic === false ? 0 : 1,
      Date.now()
    );
    return id;
  },
  deleteKnowledgeVaultEntry(id, ownerId, isAdmin = false) {
    const row = db.prepare('SELECT * FROM knowledge_vault WHERE id = ?').get(id);
    if (!row) return false;
    if (!isAdmin && row.owner_id !== ownerId) return false;
    db.prepare('DELETE FROM knowledge_vault WHERE id = ?').run(id);
    return true;
  },
  getAgentSessions(userId) {
    return db.prepare('SELECT * FROM agent_sessions WHERE user_id = ? ORDER BY updated_ts DESC LIMIT 40').all(userId).map((s) => ({
      id: s.id,
      title: s.title,
      modelMode: s.model_mode || 'auto',
      updatedAt: s.updated_label || 'Just now',
      messages: parseJson(s.messages_json, [])
    }));
  },
  getAgentSession(sessionId, userId) {
    const s = db.prepare('SELECT * FROM agent_sessions WHERE id = ? AND user_id = ?').get(sessionId, userId);
    if (!s) return null;
    return {
      id: s.id,
      title: s.title,
      modelMode: s.model_mode || 'auto',
      updatedAt: s.updated_label || 'Just now',
      messages: parseJson(s.messages_json, [])
    };
  },
  saveAgentSession({ id, userId, title, messages, modelMode = 'auto', updatedLabel = 'Just now' }) {
    const existing = db.prepare('SELECT created_ts FROM agent_sessions WHERE id = ? AND user_id = ?').get(id, userId);
    const now = Date.now();
    const createdTs = existing ? existing.created_ts : now;
    db.prepare(`
      INSERT OR REPLACE INTO agent_sessions (id, user_id, title, messages_json, model_mode, updated_label, created_ts, updated_ts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, userId, title || 'New Chat', JSON.stringify(messages || []), modelMode, updatedLabel, createdTs, now);
    return this.getAgentSession(id, userId);
  },
  deleteAgentSession(sessionId, userId) {
    db.prepare('DELETE FROM agent_sessions WHERE id = ? AND user_id = ?').run(sessionId, userId);
    return true;
  },
  getUserMemories(userId) {
    return db.prepare('SELECT * FROM agent_memory WHERE user_id = ? ORDER BY updated_ts DESC LIMIT 40').all(userId).map((m) => ({
      id: m.id,
      key: m.memory_key,
      value: m.memory_value,
      category: m.category || 'preference',
      updatedTs: m.updated_ts
    }));
  },
  upsertUserMemory({ userId, memoryKey, memoryValue, category = 'preference' }) {
    const cleanKey = String(memoryKey || '').trim().toLowerCase().slice(0, 80);
    const cleanVal = String(memoryValue || '').trim().slice(0, 500);
    if (!cleanKey || !cleanVal) return null;
    const id = 'mem-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
    db.prepare(`
      INSERT INTO agent_memory (id, user_id, memory_key, memory_value, category, updated_ts)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, memory_key) DO UPDATE SET memory_value = excluded.memory_value, category = excluded.category, updated_ts = excluded.updated_ts
    `).run(id, userId, cleanKey, cleanVal, category, Date.now());
    return this.getUserMemories(userId);
  },
  deleteUserMemory(id, userId) {
    db.prepare('DELETE FROM agent_memory WHERE id = ? AND user_id = ?').run(id, userId);
    return true;
  },

  // ── Grok-Bot Multi-Agent Roster, Skills, Routines, Workspace, Connectors, Approvals ──
  getAgentBots(userId) {
    return db.prepare('SELECT * FROM agent_bots WHERE user_id = ? ORDER BY is_default DESC, created_ts ASC').all(userId).map((b) => ({
      id: b.id,
      userId: b.user_id,
      slug: b.slug,
      name: b.name,
      roleTitle: b.role_title,
      systemPrompt: b.system_prompt,
      allowedTools: parseJson(b.allowed_tools, []),
      isDefault: Boolean(b.is_default),
      enabled: Boolean(b.enabled),
      createdTs: b.created_ts,
      updatedTs: b.updated_ts
    }));
  },
  upsertAgentBot({ id, userId, slug, name, roleTitle = 'Specialist', systemPrompt = '', allowedTools = [], isDefault = false, enabled = true }) {
    const now = Date.now();
    const ex = db.prepare('SELECT created_ts FROM agent_bots WHERE id = ? AND user_id = ?').get(id, userId);
    db.prepare(`
      INSERT OR REPLACE INTO agent_bots (id, user_id, slug, name, role_title, system_prompt, allowed_tools, is_default, enabled, created_ts, updated_ts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, userId, slug, name, roleTitle, systemPrompt, JSON.stringify(allowedTools || []), isDefault ? 1 : 0, enabled ? 1 : 0, ex ? ex.created_ts : now, now);
    return this.getAgentBots(userId);
  },
  deleteAgentBot(id, userId) {
    db.prepare('DELETE FROM agent_bots WHERE id = ? AND user_id = ? AND is_default = 0').run(id, userId);
    return true;
  },

  getAgentSkills(userId) {
    return db.prepare('SELECT * FROM agent_skills WHERE user_id = ? ORDER BY built_in DESC, created_ts ASC').all(userId).map((s) => ({
      id: s.id,
      userId: s.user_id,
      slug: s.slug,
      name: s.name,
      category: s.category,
      triggerCmd: s.trigger_cmd,
      instructions: s.instructions,
      requireApproval: Boolean(s.require_approval),
      builtIn: Boolean(s.built_in),
      enabled: Boolean(s.enabled),
      createdTs: s.created_ts,
      updatedTs: s.updated_ts
    }));
  },
  upsertAgentSkill({ id, userId, slug, name, category = 'Personal', triggerCmd = '', instructions = '', requireApproval = false, builtIn = false, enabled = true }) {
    const now = Date.now();
    const ex = db.prepare('SELECT created_ts FROM agent_skills WHERE id = ? AND user_id = ?').get(id, userId);
    db.prepare(`
      INSERT OR REPLACE INTO agent_skills (id, user_id, slug, name, category, trigger_cmd, instructions, require_approval, built_in, enabled, created_ts, updated_ts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, userId, slug, name, category, triggerCmd, instructions, requireApproval ? 1 : 0, builtIn ? 1 : 0, enabled ? 1 : 0, ex ? ex.created_ts : now, now);
    return this.getAgentSkills(userId);
  },
  deleteAgentSkill(id, userId) {
    db.prepare('DELETE FROM agent_skills WHERE id = ? AND user_id = ? AND built_in = 0').run(id, userId);
    return true;
  },

  getAgentRoutines(userId) {
    return db.prepare('SELECT * FROM agent_routines WHERE user_id = ? ORDER BY created_ts ASC').all(userId).map((r) => ({
      id: r.id,
      userId: r.user_id,
      title: r.title,
      category: r.category,
      scheduleType: r.schedule_type,
      scheduleExpr: r.schedule_expr,
      intervalMinutes: Number(r.interval_minutes || 1440),
      prompt: r.prompt,
      botId: r.bot_id || 'coordinator',
      skillSlug: r.skill_slug || '',
      enabled: Boolean(r.enabled),
      nextRunTs: Number(r.next_run_ts || 0),
      lastRunTs: Number(r.last_run_ts || 0),
      lastStatus: r.last_status || 'idle',
      lastOutput: r.last_output || '',
      createdTs: r.created_ts,
      updatedTs: r.updated_ts
    }));
  },
  getDueRoutines(nowTs = Date.now()) {
    return db.prepare('SELECT * FROM agent_routines WHERE enabled = 1 AND next_run_ts > 0 AND next_run_ts <= ? ORDER BY next_run_ts ASC LIMIT 10').all(nowTs).map((r) => ({
      id: r.id,
      userId: r.user_id,
      title: r.title,
      category: r.category,
      scheduleType: r.schedule_type,
      scheduleExpr: r.schedule_expr,
      intervalMinutes: Number(r.interval_minutes || 1440),
      prompt: r.prompt,
      botId: r.bot_id || 'coordinator',
      skillSlug: r.skill_slug || '',
      enabled: Boolean(r.enabled),
      nextRunTs: Number(r.next_run_ts || 0),
      lastRunTs: Number(r.last_run_ts || 0)
    }));
  },
  upsertAgentRoutine({ id, userId, title, category = 'Research', scheduleType = 'daily', scheduleExpr = 'Daily 08:00', intervalMinutes = 1440, prompt, botId = 'coordinator', skillSlug = '', enabled = true, nextRunTs = 0, lastRunTs = 0, lastStatus = 'idle', lastOutput = '' }) {
    const now = Date.now();
    const ex = db.prepare('SELECT created_ts FROM agent_routines WHERE id = ? AND user_id = ?').get(id, userId);
    db.prepare(`
      INSERT OR REPLACE INTO agent_routines (id, user_id, title, category, schedule_type, schedule_expr, interval_minutes, prompt, bot_id, skill_slug, enabled, next_run_ts, last_run_ts, last_status, last_output, created_ts, updated_ts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, userId, title, category, scheduleType, scheduleExpr, Number(intervalMinutes || 1440), prompt, botId, skillSlug, enabled ? 1 : 0, nextRunTs, lastRunTs, lastStatus, lastOutput, ex ? ex.created_ts : now, now);
    return this.getAgentRoutines(userId);
  },
  updateRoutineRunState({ id, userId, nextRunTs, lastRunTs, lastStatus, lastOutput }) {
    db.prepare('UPDATE agent_routines SET next_run_ts = ?, last_run_ts = ?, last_status = ?, last_output = ?, updated_ts = ? WHERE id = ? AND user_id = ?')
      .run(nextRunTs, lastRunTs, lastStatus, String(lastOutput || '').slice(0, 4000), Date.now(), id, userId);
    return true;
  },
  deleteAgentRoutine(id, userId) {
    db.prepare('DELETE FROM agent_routines WHERE id = ? AND user_id = ?').run(id, userId);
    db.prepare('DELETE FROM agent_routine_runs WHERE routine_id = ? AND user_id = ?').run(id, userId);
    return true;
  },
  addRoutineRun({ id, routineId, userId, status = 'running', summary = '', outputText = '', sessionId = '', startedTs = Date.now(), finishedTs = 0 }) {
    db.prepare(`
      INSERT OR REPLACE INTO agent_routine_runs (id, routine_id, user_id, status, summary, output_text, session_id, started_ts, finished_ts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, routineId, userId, status, summary, outputText, sessionId, startedTs, finishedTs);
    return true;
  },
  getRoutineRuns(userId, routineId = null) {
    const rows = routineId
      ? db.prepare('SELECT * FROM agent_routine_runs WHERE user_id = ? AND routine_id = ? ORDER BY started_ts DESC LIMIT 25').all(userId, routineId)
      : db.prepare('SELECT * FROM agent_routine_runs WHERE user_id = ? ORDER BY started_ts DESC LIMIT 30').all(userId);
    return rows.map((r) => ({
      id: r.id,
      routineId: r.routine_id,
      status: r.status,
      summary: r.summary,
      outputText: r.output_text,
      sessionId: r.session_id,
      startedTs: r.started_ts,
      finishedTs: r.finished_ts
    }));
  },

  getWorkspaceFiles(userId) {
    return db.prepare('SELECT * FROM agent_workspace_files WHERE user_id = ? ORDER BY updated_ts DESC LIMIT 100').all(userId).map((f) => ({
      id: f.id,
      projectId: f.project_id || '',
      filePath: f.file_path,
      mimeType: f.mime_type || 'text/markdown',
      sizeBytes: Number(f.size_bytes || 0),
      summary: f.summary || '',
      updatedByBot: f.updated_by_bot || 'coordinator',
      updatedTs: f.updated_ts
    }));
  },
  upsertWorkspaceFile({ id, userId, projectId = '', filePath, mimeType = 'text/markdown', sizeBytes = 0, summary = '', updatedByBot = 'coordinator' }) {
    const now = Date.now();
    db.prepare(`
      INSERT INTO agent_workspace_files (id, user_id, project_id, file_path, mime_type, size_bytes, summary, updated_by_bot, updated_ts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, file_path) DO UPDATE SET project_id = excluded.project_id, mime_type = excluded.mime_type, size_bytes = excluded.size_bytes, summary = excluded.summary, updated_by_bot = excluded.updated_by_bot, updated_ts = excluded.updated_ts
    `).run(id, userId, projectId, filePath, mimeType, sizeBytes, summary, updatedByBot, now);
    return this.getWorkspaceFiles(userId);
  },
  deleteWorkspaceFile(userId, filePath) {
    db.prepare('DELETE FROM agent_workspace_files WHERE user_id = ? AND file_path = ?').run(userId, filePath);
    return true;
  },

  getAgentConnectors(userId) {
    return db.prepare('SELECT * FROM agent_connectors WHERE user_id = ? ORDER BY updated_ts DESC').all(userId).map((c) => ({
      id: c.id,
      connectorId: c.connector_id,
      name: c.name,
      kind: c.kind || 'app',
      category: c.category || 'Productivity',
      endpointUrl: c.endpoint_url || '',
      authHeader: c.auth_header || '',
      config: parseJson(c.config_json, {}),
      enabled: Boolean(c.enabled),
      updatedTs: c.updated_ts
    }));
  },
  upsertAgentConnector({ id, userId, connectorId, name, kind = 'app', category = 'Productivity', endpointUrl = '', authHeader = '', config = {}, enabled = true }) {
    const now = Date.now();
    db.prepare(`
      INSERT INTO agent_connectors (id, user_id, connector_id, name, kind, category, endpoint_url, auth_header, config_json, enabled, updated_ts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, connector_id) DO UPDATE SET name = excluded.name, kind = excluded.kind, category = excluded.category, endpoint_url = excluded.endpoint_url, auth_header = excluded.auth_header, config_json = excluded.config_json, enabled = excluded.enabled, updated_ts = excluded.updated_ts
    `).run(id, userId, connectorId, name, kind, category, endpointUrl, authHeader, JSON.stringify(config || {}), enabled ? 1 : 0, now);
    return this.getAgentConnectors(userId);
  },
  deleteAgentConnector(userId, connectorId) {
    db.prepare('DELETE FROM agent_connectors WHERE user_id = ? AND connector_id = ?').run(userId, connectorId);
    return true;
  },

  getAgentApprovals(userId) {
    return db.prepare('SELECT * FROM agent_approvals WHERE user_id = ? ORDER BY created_ts DESC LIMIT 40').all(userId).map((a) => ({
      id: a.id,
      sessionId: a.session_id || '',
      botId: a.bot_id || 'coordinator',
      actionType: a.action_type,
      title: a.title,
      payload: parseJson(a.payload_json, {}),
      status: a.status,
      decisionNote: a.decision_note || '',
      createdTs: a.created_ts,
      decidedTs: a.decided_ts
    }));
  },
  getAgentApprovalById(id, userId) {
    const a = db.prepare('SELECT * FROM agent_approvals WHERE id = ? AND user_id = ?').get(id, userId);
    if (!a) return null;
    return {
      id: a.id,
      sessionId: a.session_id || '',
      botId: a.bot_id || 'coordinator',
      actionType: a.action_type,
      title: a.title,
      payload: parseJson(a.payload_json, {}),
      status: a.status,
      decisionNote: a.decision_note || '',
      createdTs: a.created_ts,
      decidedTs: a.decided_ts
    };
  },
  createAgentApproval({ id, userId, sessionId = '', botId = 'coordinator', actionType, title, payload = {} }) {
    const now = Date.now();
    db.prepare(`
      INSERT INTO agent_approvals (id, user_id, session_id, bot_id, action_type, title, payload_json, status, created_ts, decided_ts)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, 0)
    `).run(id, userId, sessionId, botId, actionType, title, JSON.stringify(payload || {}), now);
    return this.getAgentApprovalById(id, userId);
  },
  updateAgentApprovalStatus({ id, userId, status, decisionNote = '' }) {
    db.prepare('UPDATE agent_approvals SET status = ?, decision_note = ?, decided_ts = ? WHERE id = ? AND user_id = ?')
      .run(status, decisionNote, Date.now(), id, userId);
    return this.getAgentApprovalById(id, userId);
  },

  saveMediaBlob({ filename, mimeType, buffer }) {
    const cleanName = path.basename(String(filename || ''));
    if (!cleanName || !Buffer.isBuffer(buffer)) return false;
    db.prepare(`
      INSERT OR REPLACE INTO media_blobs (filename, mime_type, data, size_bytes, created_ts)
      VALUES (?, ?, ?, ?, ?)
    `).run(cleanName, String(mimeType || 'application/octet-stream'), buffer, buffer.length, Date.now());
    return true;
  },
  getMediaBlob(filename) {
    const cleanName = path.basename(String(filename || ''));
    if (!cleanName) return null;
    const row = db.prepare('SELECT filename, mime_type, data, size_bytes FROM media_blobs WHERE filename = ?').get(cleanName);
    if (!row || !row.data) return null;
    return {
      filename: row.filename,
      mimeType: row.mime_type || 'application/octet-stream',
      buffer: Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data),
      sizeBytes: Number(row.size_bytes || row.data.length || 0)
    };
  },

  // Registration Email OTP Persistence
  savePendingOtp({ email, username, otp_hash, payload_json, expires_ts }) {
    db.prepare('DELETE FROM pending_otps WHERE expires_ts < ? OR email = ? COLLATE NOCASE OR username = ? COLLATE NOCASE')
      .run(Date.now(), email, username);
    return db.prepare(`
      INSERT INTO pending_otps (email, username, otp_hash, payload_json, attempts, expires_ts)
      VALUES (?, ?, ?, ?, 0, ?)
    `).run(email.toLowerCase(), username, otp_hash, payload_json, expires_ts);
  },

  getPendingOtpByEmail(email) {
    return db.prepare('SELECT * FROM pending_otps WHERE email = ? COLLATE NOCASE').get(email);
  },

  incrementOtpAttempts(email) {
    return db.prepare('UPDATE pending_otps SET attempts = attempts + 1 WHERE email = ? COLLATE NOCASE').run(email);
  },

  deletePendingOtp(email) {
    return db.prepare('DELETE FROM pending_otps WHERE email = ? COLLATE NOCASE').run(email);
  },

  // Database Management Console Overview (masks raw bcrypt hash; PII restricted when unauthenticated in prod)
  getDbOverview(includePrivate = true) {
    const rawUsers = db.prepare(`
      SELECT id, uuid, display_name, username, email, phone, country, city, gender, bio, education, focus, role,
             avatar_url, streak, verified, created_at, updated_at, last_login, is_active
      FROM users ORDER BY id ASC
    `).all();
    const users = rawUsers.map((u) => (includePrivate ? {
      ...u,
      password_status: 'bcrypt-encrypted'
    } : {
      id: u.id,
      uuid: u.uuid,
      display_name: u.display_name,
      username: u.username,
      email: '🔒 Login as Founder',
      phone: '🔒',
      country: u.country || 'India',
      city: '🔒',
      gender: u.gender || '',
      bio: u.bio || '',
      education: '',
      focus: u.focus || 'Both',
      role: u.role,
      streak: u.streak,
      verified: u.verified,
      created_at: u.created_at,
      last_login: u.last_login,
      is_active: u.is_active,
      password_status: 'bcrypt-encrypted'
    }));
    const loginHistory = db.prepare(`
      SELECT lh.id, lh.action, lh.ip_address, lh.user_agent, lh.logged_at, u.username, u.display_name
      FROM login_history lh
      JOIN users u ON u.id = lh.user_id
      ORDER BY lh.id DESC LIMIT 40
    `).all().map((l) => (includePrivate ? l : { ...l, ip_address: '🔒' }));
    const posts = db.prepare('SELECT id, author_id, category, mood, text, date_key, created_at_label FROM posts ORDER BY created_ts DESC LIMIT 40').all();
    const stats = {
      users: db.prepare('SELECT COUNT(*) AS c FROM users').get().c,
      logins: db.prepare('SELECT COUNT(*) AS c FROM login_history').get().c,
      posts: db.prepare('SELECT COUNT(*) AS c FROM posts').get().c,
      reels: db.prepare('SELECT COUNT(*) AS c FROM reels').get().c,
      stories: db.prepare('SELECT COUNT(*) AS c FROM stories').get().c,
      dms: db.prepare('SELECT COUNT(*) AS c FROM dms').get().c,
      queries: db.prepare('SELECT COUNT(*) AS c FROM queries').get().c,
      pendingOtps: db.prepare('SELECT COUNT(*) AS c FROM pending_otps WHERE expires_ts >= ?').get(Date.now()).c
    };
    return { users, loginHistory, posts, stats, adminAuthorized: Boolean(includePrivate) };
  },

  close() {
    db.close();
  }
};

const SYNC_HELPERS = new Set(['getDateKeyOffset', 'formatUserForClient']);
const exported = {
  isCloud: false,
  pool: null,
  init: async () => { cleanupDemoUsersSqlite(); },
  db
};
for (const [k, v] of Object.entries(sqliteApi)) {
  if (k === 'db') continue;
  exported[k] = (typeof v === 'function' && !SYNC_HELPERS.has(k))
    ? async (...args) => sqliteApi[k](...args)
    : v;
}
module.exports = exported;
}
