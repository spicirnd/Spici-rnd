const { Pool } = require('pg');

function parseJson(str, fallback) {
  if (str && typeof str === 'object') return str;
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

function decodeSafe(val) {
  try {
    return decodeURIComponent(val);
  } catch {
    return val;
  }
}

function redactPgString(raw) {
  return String(raw || '')
    .trim()
    .replace(/([a-zA-Z0-9_.-]+):([^@\s/]+)@/g, '$1:****@')
    .slice(0, 120);
}

function normalizePgConfig(rawConnectionString) {
  const original = String(rawConnectionString || '')
    .replace(/[\u200B-\u200D\uFEFF\r\n]+/g, '')
    .trim();
  if (!original) {
    return { error: 'DATABASE_URL is empty.', preview: '' };
  }

  let s = '';
  const quotedMatch = original.match(/['"`](postgres(?:ql)?:\/\/[^'"`]+)['"`]/i);
  if (quotedMatch) {
    s = quotedMatch[1].trim();
  } else {
    const schemeMatch = original.match(/(postgres(?:ql)?:\/\/\S+)/i);
    s = schemeMatch ? schemeMatch[1] : original;
  }

  s = s.replace(/^['"`]+|['"`;,\s]+$/g, '').trim();

  if (!/^postgres(?:ql)?:\/\//i.test(s) && /(@|\.(?:neon\.tech|render\.com|supabase\.co|amazonaws\.com)\b)/i.test(s)) {
    s = `postgresql://${s}`;
  }

  const splitScheme = s.match(/^(postgres(?:ql)?:\/\/)(.+)$/i);
  if (splitScheme) {
    const rest = splitScheme[2];
    const slashIdx = rest.search(/[/?]/);
    const authAndHost = slashIdx === -1 ? rest : rest.slice(0, slashIdx);
    const tail = slashIdx === -1 ? '' : rest.slice(slashIdx);
    const lastAt = authAndHost.lastIndexOf('@');
    if (lastAt !== -1) {
      const userInfo = authAndHost.slice(0, lastAt);
      const hostPort = authAndHost.slice(lastAt + 1);
      const firstColon = userInfo.indexOf(':');
      if (firstColon !== -1) {
        const userPart = userInfo.slice(0, firstColon);
        const passPart = userInfo.slice(firstColon + 1);
        if (/[@#?\s/]/.test(passPart)) {
          s = `${splitScheme[1]}${userPart}:${encodeURIComponent(decodeSafe(passPart))}@${hostPort}${tail}`;
        }
      }
    }
  }

  if (!/^postgres(?:ql)?:\/\//i.test(s)) {
    return {
      error: 'DATABASE_URL must be a PostgreSQL URL starting with postgresql:// or postgres:// (do not paste a placeholder word without the URL).',
      preview: redactPgString(original)
    };
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(s);
  } catch (err) {
    return {
      error: `Could not parse DATABASE_URL: ${err.message}`,
      preview: redactPgString(original)
    };
  }

  const host = decodeSafe(parsedUrl.hostname || '').trim();
  if (!host || host.toLowerCase() === 'base') {
    return {
      error: `Invalid PostgreSQL hostname "${host || 'empty'}" in DATABASE_URL. Copy the full Neon Connection String starting with postgresql:// (example: postgresql://neondb_owner:PASSWORD@ep-xxxx.neon.tech/neondb?sslmode=require).`,
      preview: redactPgString(original)
    };
  }

  const sslMode = String(parsedUrl.searchParams.get('sslmode') || '').toLowerCase();
  const isLocal = /^(localhost|127\.0\.0\.1)$/i.test(host) && sslMode !== 'require' && sslMode !== 'verify-full';

  return {
    normalizedUrl: s,
    poolConfig: {
      host,
      port: parsedUrl.port ? parseInt(parsedUrl.port, 10) : 5432,
      user: decodeSafe(parsedUrl.username || '') || undefined,
      password: decodeSafe(parsedUrl.password || '') || undefined,
      database: decodeSafe(parsedUrl.pathname.replace(/^\/+/, '')) || 'neondb',
      ssl: isLocal ? false : { rejectUnauthorized: false },
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000
    }
  };
}

function createPgDb(connectionString) {
  const normalized = normalizePgConfig(connectionString);
  const pool = normalized.poolConfig ? new Pool(normalized.poolConfig) : null;

  function ensurePool() {
    if (!pool) {
      throw new Error(`Invalid DATABASE_URL: ${normalized.error} | value preview: "${normalized.preview}"`);
    }
    return pool;
  }

  async function query(text, params = []) {
    return ensurePool().query(text, params);
  }

  async function withTx(fn) {
    const client = await ensurePool().connect();
    try {
      await client.query('BEGIN');
      const res = await fn(client);
      await client.query('COMMIT');
      return res;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async function init() {
    ensurePool();
    console.log(`[Spici DB] Connecting to Cloud PostgreSQL host="${normalized.poolConfig.host}" database="${normalized.poolConfig.database}"`);
    await query(`
      CREATE TABLE IF NOT EXISTS users (
        id             SERIAL PRIMARY KEY,
        uuid           TEXT NOT NULL UNIQUE,
        username       TEXT NOT NULL UNIQUE,
        email          TEXT NOT NULL UNIQUE,
        password_hash  TEXT NOT NULL,
        display_name   TEXT DEFAULT '',
        phone          TEXT DEFAULT '',
        gender         TEXT DEFAULT '',
        country        TEXT DEFAULT 'India',
        city           TEXT DEFAULT '',
        education      TEXT DEFAULT '',
        focus          TEXT DEFAULT 'Both',
        bio            TEXT DEFAULT '',
        role           TEXT DEFAULT 'member',
        avatar_url     TEXT DEFAULT '',
        avatar_color   TEXT DEFAULT 'from-amber-400 to-cyan-400',
        streak         INTEGER DEFAULT 1,
        verified       INTEGER DEFAULT 1,
        following_json TEXT DEFAULT '[]',
        followers_json TEXT DEFAULT '[]',
        created_at     TEXT DEFAULT (TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
        updated_at     TEXT DEFAULT (TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
        last_login     TEXT DEFAULT NULL,
        is_active      INTEGER DEFAULT 1
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON users (LOWER(username));
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email));

      CREATE TABLE IF NOT EXISTS login_history (
        id         SERIAL PRIMARY KEY,
        user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        action     TEXT DEFAULT 'login',
        ip_address TEXT DEFAULT '',
        user_agent TEXT DEFAULT '',
        logged_at  TEXT DEFAULT (TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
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
        date_key         TEXT NOT NULL,
        created_at_label TEXT DEFAULT 'Today • Just now',
        reactions_json   TEXT DEFAULT '{"resonates":[],"insightful":[],"curious":[]}',
        saved_by_json    TEXT DEFAULT '[]',
        comments_json    TEXT DEFAULT '[]',
        created_ts       BIGINT DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS reels (
        id            TEXT PRIMARY KEY,
        author_id     TEXT NOT NULL,
        realm         TEXT DEFAULT 'Spirituality',
        mode          TEXT DEFAULT 'visual',
        title         TEXT NOT NULL,
        caption       TEXT DEFAULT '',
        credit        TEXT DEFAULT '',
        image         TEXT DEFAULT '',
        video_url     TEXT DEFAULT '',
        likes_json    TEXT DEFAULT '[]',
        comments_json TEXT DEFAULT '[]',
        created_ts    BIGINT DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS stories (
        id         TEXT PRIMARY KEY,
        user_id    TEXT NOT NULL,
        tag        TEXT DEFAULT 'Spirituality',
        text       TEXT NOT NULL,
        image      TEXT DEFAULT '',
        time_label TEXT DEFAULT 'Just now',
        created_ts BIGINT DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS highlights (
        id         TEXT PRIMARY KEY,
        user_id    TEXT DEFAULT 'global',
        title      TEXT NOT NULL,
        tag        TEXT DEFAULT 'Highlight',
        text       TEXT NOT NULL,
        image      TEXT DEFAULT '',
        created_ts BIGINT DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS drafts (
        id         TEXT PRIMARY KEY,
        author_id  TEXT NOT NULL,
        category   TEXT DEFAULT 'Spirituality',
        mood       TEXT DEFAULT 'Curious',
        text       TEXT NOT NULL,
        updated_at TEXT DEFAULT 'Just now',
        created_ts BIGINT DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS notifications (
        id         TEXT PRIMARY KEY,
        user_id    TEXT NOT NULL,
        from_id    TEXT NOT NULL,
        type       TEXT DEFAULT 'info',
        text       TEXT NOT NULL,
        time_label TEXT DEFAULT 'Just now',
        read       INTEGER DEFAULT 0,
        created_ts BIGINT DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS dms (
        id         SERIAL PRIMARY KEY,
        dm_key     TEXT NOT NULL,
        from_id    TEXT NOT NULL,
        text       TEXT NOT NULL,
        time_label TEXT DEFAULT 'Just now',
        created_ts BIGINT DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS queries (
        id         TEXT PRIMARY KEY,
        name       TEXT NOT NULL,
        email      TEXT NOT NULL,
        topic      TEXT NOT NULL,
        message    TEXT NOT NULL,
        created_at TEXT NOT NULL,
        answer     TEXT DEFAULT '',
        created_ts BIGINT DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS answered_queries (
        id          TEXT PRIMARY KEY,
        topic       TEXT NOT NULL,
        question    TEXT NOT NULL,
        answer      TEXT NOT NULL,
        answered_at TEXT NOT NULL,
        created_ts  BIGINT DEFAULT 0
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
        created_ts      BIGINT DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS reported_posts (
        id          TEXT PRIMARY KEY,
        post_id     TEXT NOT NULL,
        reported_by TEXT DEFAULT '',
        created_ts  BIGINT DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS meta_kv (
        key        TEXT PRIMARY KEY,
        value_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS pending_otps (
        id           SERIAL PRIMARY KEY,
        email        TEXT UNIQUE NOT NULL,
        username     TEXT NOT NULL,
        otp_hash     TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        attempts     INTEGER DEFAULT 0,
        expires_ts   BIGINT NOT NULL,
        created_at   TEXT DEFAULT (TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
      );

      CREATE TABLE IF NOT EXISTS agent_sessions (
        id            TEXT PRIMARY KEY,
        user_id       TEXT NOT NULL,
        title         TEXT NOT NULL,
        messages_json TEXT DEFAULT '[]',
        model_mode    TEXT DEFAULT 'auto',
        updated_label TEXT DEFAULT 'Just now',
        created_ts    BIGINT DEFAULT 0,
        updated_ts    BIGINT DEFAULT 0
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
        created_ts BIGINT DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS agent_memory (
        id           TEXT PRIMARY KEY,
        user_id      TEXT NOT NULL,
        memory_key   TEXT NOT NULL,
        memory_value TEXT NOT NULL,
        category     TEXT DEFAULT 'preference',
        updated_ts   BIGINT DEFAULT 0
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_memory_user_key ON agent_memory (user_id, memory_key);
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS archived INTEGER DEFAULT 0;
    `);
  }

  return {
    isCloud: true,
    pool,
    init,
    getDateKeyOffset,
    formatUserForClient,

    async getUserCount() {
      const r = await query('SELECT COUNT(*)::int AS count FROM users');
      return r.rows[0]?.count || 0;
    },

    async createUser(data) {
      const row = Object.assign({
        gender: '',
        country: 'India',
        city: '',
        education: ''
      }, data);
      await query(
        `INSERT INTO users (
          uuid, username, email, password_hash, display_name, phone, gender, country, city, education, focus, bio,
          role, avatar_url, avatar_color, streak, verified, following_json, followers_json
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
        [
          row.uuid, row.username, row.email, row.password_hash, row.display_name || '',
          row.phone || '', row.gender || '', row.country || 'India', row.city || '',
          row.education || '', row.focus || 'Both', row.bio || '', row.role || 'member',
          row.avatar_url || '', row.avatar_color || 'from-amber-400 to-cyan-400',
          row.streak ?? 1, row.verified ?? 1, row.following_json || '[]', row.followers_json || '[]'
        ]
      );
    },

    async findByUsername(username) {
      const r = await query('SELECT * FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1', [username]);
      return r.rows[0] || null;
    },

    async findByEmail(email) {
      const r = await query('SELECT * FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1', [email]);
      return r.rows[0] || null;
    },

    async findByPhone(phone) {
      const digits = String(phone || '').replace(/\D+/g, '');
      if (digits.length < 7) return null;
      const r = await query("SELECT * FROM users WHERE phone != '' AND phone IS NOT NULL");
      return r.rows.find((row) => {
        const rDigits = String(row.phone || '').replace(/\D+/g, '');
        return rDigits === digits || (digits.length >= 10 && rDigits.endsWith(digits.slice(-10)));
      }) || null;
    },

    async findByLogin(identifier) {
      const clean = String(identifier || '').trim().replace(/^@/, '');
      const r = await query(
        'SELECT * FROM users WHERE LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($2) LIMIT 1',
        [clean, clean]
      );
      if (r.rows[0]) return r.rows[0];
      return this.findByPhone(clean);
    },

    async updatePassword(uuid, passwordHash) {
      await query(
        "UPDATE users SET password_hash = $1, updated_at = TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') WHERE uuid = $2",
        [passwordHash, uuid]
      );
    },

    async findByUuid(uuid) {
      const r = await query('SELECT * FROM users WHERE uuid = $1 LIMIT 1', [uuid]);
      return r.rows[0] || null;
    },

    async updateLastLogin(id) {
      await query(
        "UPDATE users SET last_login = TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'), updated_at = TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') WHERE id = $1",
        [id]
      );
    },

    async logLogin(userId, action, ip, ua) {
      await query(
        'INSERT INTO login_history (user_id, action, ip_address, user_agent) VALUES ($1, $2, $3, $4)',
        [userId, action || 'login', ip || '', ua || '']
      );
    },

    async updateProfile(uuid, { display_name, focus, bio, gender, country, city, education, avatar_url }) {
      const existing = await this.findByUuid(uuid);
      if (!existing) return null;
      await query(
        `UPDATE users SET display_name = $1, focus = $2, bio = $3, gender = $4, country = $5, city = $6, education = $7, avatar_url = $8,
         updated_at = TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') WHERE uuid = $9`,
        [
          display_name ?? existing.display_name,
          focus ?? existing.focus,
          bio ?? existing.bio,
          gender ?? existing.gender,
          country ?? existing.country,
          city ?? existing.city,
          education ?? existing.education,
          avatar_url !== undefined ? avatar_url : existing.avatar_url,
          uuid
        ]
      );
      return this.findByUuid(uuid);
    },

    async deleteUserByUuid(uuid) {
      const target = await this.findByUuid(uuid);
      if (!target) return false;
      await withTx(async (client) => {
        const allUsers = (await client.query('SELECT uuid, following_json, followers_json FROM users WHERE uuid != $1', [uuid])).rows;
        for (const u of allUsers) {
          const flwing = parseJson(u.following_json, []).filter((id) => id !== uuid);
          const flwers = parseJson(u.followers_json, []).filter((id) => id !== uuid);
          await client.query('UPDATE users SET following_json = $1, followers_json = $2 WHERE uuid = $3', [
            JSON.stringify(flwing), JSON.stringify(flwers), u.uuid
          ]);
        }
        await client.query('DELETE FROM posts WHERE author_id = $1', [uuid]);
        await client.query('DELETE FROM reels WHERE author_id = $1', [uuid]);
        await client.query('DELETE FROM stories WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM highlights WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM drafts WHERE author_id = $1', [uuid]);
        await client.query('DELETE FROM notifications WHERE user_id = $1 OR from_id = $1', [uuid]);
        await client.query('DELETE FROM dms WHERE dm_key LIKE $1 OR from_id = $2', [`%${uuid}%`, uuid]);
        await client.query('DELETE FROM agent_sessions WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM agent_memory WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM knowledge_vault WHERE owner_id = $1', [uuid]);
        await client.query('DELETE FROM users WHERE uuid = $1', [uuid]);
      });
      return true;
    },

    async toggleFollow(meUuid, targetUuid) {
      const me = await this.findByUuid(meUuid);
      const target = await this.findByUuid(targetUuid);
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
      }

      await withTx(async (client) => {
        await client.query(
          "UPDATE users SET following_json = $1, updated_at = TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') WHERE uuid = $2",
          [JSON.stringify(myFollowing), me.uuid]
        );
        await client.query(
          "UPDATE users SET followers_json = $1, updated_at = TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') WHERE uuid = $2",
          [JSON.stringify(targetFollowers), target.uuid]
        );
        if (nowFollowing) {
          await client.query(
            'INSERT INTO notifications (id, user_id, from_id, type, text, time_label, read, created_ts) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
            ['n-' + Date.now() + '-' + Math.floor(Math.random() * 1000), target.uuid, me.uuid, 'follow', 'started following you', 'Just now', 0, Date.now()]
          );
        }
      });

      const isMutual = nowFollowing && parseJson(me.followers_json, []).includes(target.uuid);
      return { nowFollowing, isMutual, targetUsername: target.username };
    },

    async getFullStateSnapshot(currentUserUuid = null) {
      const userRows = (await query('SELECT * FROM users WHERE is_active = 1 ORDER BY id ASC')).rows;
      const users = userRows.map((u) => formatUserForClient(u, u.uuid === currentUserUuid));

      const posts = (await query('SELECT * FROM posts ORDER BY created_ts DESC')).rows.map((p) => ({
        id: p.id,
        authorId: p.author_id,
        category: p.category,
        mood: p.mood,
        text: p.text,
        image: p.image || '',
        sourceUrl: p.source_url || '',
        plainSummary: p.plain_summary || '',
        edited: Boolean(p.edited),
        archived: Boolean(p.archived),
        dateKey: p.date_key,
        createdAt: p.created_at_label,
        reactions: parseJson(p.reactions_json, { resonates: [], insightful: [], curious: [] }),
        savedBy: parseJson(p.saved_by_json, []),
        comments: parseJson(p.comments_json, [])
      }));

      const reels = (await query('SELECT * FROM reels ORDER BY created_ts DESC')).rows.map((r) => ({
        id: r.id,
        authorId: r.author_id,
        realm: r.realm,
        mode: r.mode,
        title: r.title,
        caption: r.caption,
        credit: r.credit,
        image: r.image,
        videoUrl: r.video_url,
        likes: parseJson(r.likes_json, []),
        comments: parseJson(r.comments_json, [])
      }));

      const stories = (await query('SELECT * FROM stories ORDER BY created_ts DESC')).rows.map((s) => ({
        id: s.id, userId: s.user_id, tag: s.tag, text: s.text, image: s.image, time: s.time_label
      }));

      const highlights = (await query('SELECT * FROM highlights ORDER BY created_ts DESC')).rows.map((h) => ({
        id: h.id, userId: h.user_id || 'global', title: h.title, tag: h.tag, text: h.text, image: h.image
      }));

      const drafts = currentUserUuid
        ? (await query('SELECT * FROM drafts WHERE author_id = $1 ORDER BY created_ts DESC', [currentUserUuid])).rows.map((d) => ({
            id: d.id, authorId: d.author_id, category: d.category, mood: d.mood, text: d.text, updatedAt: d.updated_at
          }))
        : [];

      const notifications = currentUserUuid
        ? (await query('SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_ts DESC LIMIT 50', [currentUserUuid])).rows.map((n) => ({
            id: n.id, userId: n.user_id, fromId: n.from_id, type: n.type, text: n.text, time: n.time_label, read: Boolean(n.read)
          }))
        : [];

      const dms = {};
      if (currentUserUuid) {
        const dmRows = (await query('SELECT * FROM dms ORDER BY id ASC')).rows;
        for (const row of dmRows) {
          const participants = row.dm_key.split('::');
          if (participants.includes(currentUserUuid)) {
            if (!dms[row.dm_key]) dms[row.dm_key] = [];
            dms[row.dm_key].push({ fromId: row.from_id, text: row.text, time: row.time_label });
          }
        }
      }

      const queries = (await query('SELECT * FROM queries ORDER BY created_ts DESC')).rows.map((q) => ({
        id: q.id, name: q.name, email: q.email, topic: q.topic, message: q.message, createdAt: q.created_at, answer: q.answer || ''
      }));

      const answeredQueries = (await query('SELECT * FROM answered_queries ORDER BY created_ts DESC')).rows.map((a) => ({
        id: a.id, topic: a.topic, question: a.question, answer: a.answer, answeredAt: a.answered_at
      }));

      const blogs = (await query('SELECT * FROM blogs ORDER BY created_ts DESC')).rows.map((b) => ({
        id: b.id, slug: b.slug, title: b.title, category: b.category, author: b.author,
        date: b.date, readTime: b.read_time, image: b.image, likes: Number(b.likes || 0),
        likedBy: parseJson(b.liked_by_json, []), summary: b.summary, excerpt: b.excerpt,
        content: parseJson(b.content_json, []), references: parseJson(b.references_json, [])
      }));

      const reportedPosts = (await query('SELECT post_id FROM reported_posts ORDER BY created_ts DESC')).rows.map((r) => r.post_id);
      const featuredRow = (await query('SELECT value_json FROM meta_kv WHERE key = $1', ['featuredPostId'])).rows[0];
      const subsRow = (await query('SELECT value_json FROM meta_kv WHERE key = $1', ['newsletterSubscribers'])).rows[0];
      const agentSessions = currentUserUuid ? await this.getAgentSessions(currentUserUuid) : [];
      const agentMemory = currentUserUuid ? await this.getUserMemories(currentUserUuid) : [];
      const knowledgeVault = await this.getKnowledgeVault(currentUserUuid);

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

    async createPost(p) {
      await query(
        `INSERT INTO posts (id, author_id, category, mood, text, image, source_url, plain_summary, edited, date_key, created_at_label, reactions_json, saved_by_json, comments_json, created_ts)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,0,$9,$10,$11,'[]','[]',$12)`,
        [
          p.id, p.authorId, p.category || 'Spirituality', p.mood || 'Peaceful', p.text,
          p.image || '', p.sourceUrl || '', p.plainSummary || '', p.dateKey || getDateKeyOffset(0),
          p.createdAt || 'Today • Just now', JSON.stringify({ resonates: [], insightful: [], curious: [] }), Date.now()
        ]
      );
      await query(
        "UPDATE users SET streak = streak + 1, updated_at = TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') WHERE uuid = $1",
        [p.authorId]
      );
    },

    async updatePost(postId, authorId, { text, sourceUrl }) {
      const r = await query('SELECT * FROM posts WHERE id = $1', [postId]);
      const row = r.rows[0];
      if (!row || row.author_id !== authorId) return false;
      await query('UPDATE posts SET text = $1, source_url = $2, edited = 1 WHERE id = $3', [text, sourceUrl || '', postId]);
      return true;
    },

    async toggleArchivePost(postId, authorId) {
      const r = await query('SELECT * FROM posts WHERE id = $1', [postId]);
      const row = r.rows[0];
      if (!row || row.author_id !== authorId) return null;
      const next = row.archived ? 0 : 1;
      await query('UPDATE posts SET archived = $1 WHERE id = $2', [next, postId]);
      return { archived: Boolean(next) };
    },

    async deletePost(postId, authorId, isAdmin = false) {
      const r = await query('SELECT * FROM posts WHERE id = $1', [postId]);
      const row = r.rows[0];
      if (!row) return false;
      if (!isAdmin && row.author_id !== authorId) return false;
      await query('DELETE FROM posts WHERE id = $1', [postId]);
      await query('DELETE FROM reported_posts WHERE post_id = $1', [postId]);
      return true;
    },

    async reactPost(postId, userId, reactType) {
      const r = await query('SELECT * FROM posts WHERE id = $1', [postId]);
      const row = r.rows[0];
      if (!row) return null;
      const reactions = parseJson(row.reactions_json, { resonates: [], insightful: [], curious: [] });
      const list = reactions[reactType] || [];
      reactions[reactType] = list.includes(userId) ? list.filter((id) => id !== userId) : [...list, userId];
      await query('UPDATE posts SET reactions_json = $1 WHERE id = $2', [JSON.stringify(reactions), postId]);
      return reactions;
    },

    async savePost(postId, userId) {
      const r = await query('SELECT * FROM posts WHERE id = $1', [postId]);
      const row = r.rows[0];
      if (!row) return null;
      let savedBy = parseJson(row.saved_by_json, []);
      const had = savedBy.includes(userId);
      savedBy = had ? savedBy.filter((id) => id !== userId) : [...savedBy, userId];
      await query('UPDATE posts SET saved_by_json = $1 WHERE id = $2', [JSON.stringify(savedBy), postId]);
      return !had;
    },

    async addPostComment(postId, comment, notifyAuthor = true) {
      const r = await query('SELECT * FROM posts WHERE id = $1', [postId]);
      const row = r.rows[0];
      if (!row) return null;
      const comments = parseJson(row.comments_json, []);
      comments.push(comment);
      await query('UPDATE posts SET comments_json = $1 WHERE id = $2', [JSON.stringify(comments), postId]);
      if (notifyAuthor && row.author_id !== comment.authorId && comment.authorId !== 'spici_ai') {
        await query(
          'INSERT INTO notifications (id, user_id, from_id, type, text, time_label, read, created_ts) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
          ['n-' + Date.now() + '-' + Math.floor(Math.random() * 1000), row.author_id, comment.authorId, 'comment', 'replied to your reflection', 'Just now', 0, Date.now()]
        );
      }
      return comments;
    },

    async createDraft(d) {
      await query(
        'INSERT INTO drafts (id, author_id, category, mood, text, updated_at, created_ts) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [d.id, d.authorId, d.category, d.mood, d.text, d.updatedAt || 'Just now', Date.now()]
      );
    },

    async deleteDraft(draftId, authorId) {
      await query('DELETE FROM drafts WHERE id = $1 AND author_id = $2', [draftId, authorId]);
    },

    async publishDraft(draftId, authorId) {
      const r = await query('SELECT * FROM drafts WHERE id = $1 AND author_id = $2', [draftId, authorId]);
      const d = r.rows[0];
      if (!d) return null;
      const postId = 'post-' + Date.now();
      await this.createPost({
        id: postId, authorId, category: d.category, mood: d.mood, text: d.text,
        dateKey: getDateKeyOffset(0), createdAt: 'Today • Just now'
      });
      await query('DELETE FROM drafts WHERE id = $1', [draftId]);
      return postId;
    },

    async createReel(r) {
      await query(
        `INSERT INTO reels (id, author_id, realm, mode, title, caption, credit, image, video_url, likes_json, comments_json, created_ts)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'[]','[]',$10)`,
        [r.id, r.authorId, r.realm, r.mode, r.title, r.caption, r.credit || '', r.image || '', r.videoUrl || '', Date.now()]
      );
    },

    async likeReel(reelId, userId) {
      const r = await query('SELECT * FROM reels WHERE id = $1', [reelId]);
      const row = r.rows[0];
      if (!row) return null;
      let likes = parseJson(row.likes_json, []);
      likes = likes.includes(userId) ? likes.filter((id) => id !== userId) : [...likes, userId];
      await query('UPDATE reels SET likes_json = $1 WHERE id = $2', [JSON.stringify(likes), reelId]);
      return likes;
    },

    async commentReel(reelId, comment) {
      const r = await query('SELECT * FROM reels WHERE id = $1', [reelId]);
      const row = r.rows[0];
      if (!row) return null;
      const comments = parseJson(row.comments_json, []);
      comments.push(comment);
      await query('UPDATE reels SET comments_json = $1 WHERE id = $2', [JSON.stringify(comments), reelId]);
      return comments;
    },

    async createStory(s) {
      await query(
        'INSERT INTO stories (id, user_id, tag, text, image, time_label, created_ts) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [s.id || 'st-' + Date.now(), s.userId, s.tag, s.text, s.image || '', s.time || 'Just now', Date.now()]
      );
    },

    async createHighlight(h) {
      await query(
        'INSERT INTO highlights (id, user_id, title, tag, text, image, created_ts) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [h.id || 'hl-' + Date.now(), h.userId || 'global', h.title, h.tag, h.text, h.image || '', Date.now()]
      );
    },

    async markNotificationsRead(userId) {
      await query('UPDATE notifications SET read = 1 WHERE user_id = $1', [userId]);
    },

    async sendDm(dmKey, fromId, text, timeLabel) {
      await query(
        'INSERT INTO dms (dm_key, from_id, text, time_label, created_ts) VALUES ($1,$2,$3,$4,$5)',
        [dmKey, fromId, text, timeLabel || 'Just now', Date.now()]
      );
    },

    async createQuery(q) {
      await query(
        'INSERT INTO queries (id, name, email, topic, message, created_at, answer, created_ts) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
        [q.id, q.name, q.email, q.topic, q.message, q.createdAt, '', Date.now()]
      );
    },

    async answerQuery(queryId, answer, answeredAt) {
      const r = await query('SELECT * FROM queries WHERE id = $1', [queryId]);
      const q = r.rows[0];
      if (!q) return false;
      await withTx(async (client) => {
        await client.query('UPDATE queries SET answer = $1 WHERE id = $2', [answer, queryId]);
        await client.query(
          'INSERT INTO answered_queries (id, topic, question, answer, answered_at, created_ts) VALUES ($1,$2,$3,$4,$5,$6)',
          ['aq-' + Date.now(), q.topic, q.message, answer, answeredAt || 'Today', Date.now()]
        );
      });
      return true;
    },

    async createBlog(b) {
      await query(
        `INSERT INTO blogs (id, slug, title, category, author, date, read_time, image, likes, liked_by_json, summary, excerpt, content_json, references_json, created_ts)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [
          b.id, b.slug, b.title, b.category, b.author, b.date, b.readTime, b.image,
          b.likes || 1, JSON.stringify(b.likedBy || []), b.summary, b.excerpt,
          JSON.stringify(b.content || []), JSON.stringify(b.references || []), Date.now()
        ]
      );
    },

    async likeBlog(blogId, userId) {
      const r = await query('SELECT * FROM blogs WHERE id = $1', [blogId]);
      const b = r.rows[0];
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
        await query('UPDATE blogs SET likes = $1, liked_by_json = $2 WHERE id = $3', [likes, JSON.stringify(likedBy), blogId]);
      } else {
        likes += 1;
        await query('UPDATE blogs SET likes = $1 WHERE id = $2', [likes, blogId]);
      }
      return likes;
    },

    async addNewsletterSubscriber(email) {
      const r = await query('SELECT value_json FROM meta_kv WHERE key = $1', ['newsletterSubscribers']);
      const subs = r.rows[0] ? parseJson(r.rows[0].value_json, []) : [];
      if (!subs.includes(email)) subs.push(email);
      await query(
        'INSERT INTO meta_kv (key, value_json) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json',
        ['newsletterSubscribers', JSON.stringify(subs)]
      );
    },

    async setFeaturedPost(postId) {
      await query(
        'INSERT INTO meta_kv (key, value_json) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json',
        ['featuredPostId', JSON.stringify(postId)]
      );
    },

    async reportPost(postId, reportedBy) {
      await query(
        'INSERT INTO reported_posts (id, post_id, reported_by, created_ts) VALUES ($1,$2,$3,$4)',
        ['rep-' + Date.now(), postId, reportedBy || '', Date.now()]
      );
    },

    async dismissReport(reportId) {
      await query('DELETE FROM reported_posts WHERE id = $1', [reportId]);
    },

    async ensureDefaultKnowledgeVault() {
      const r = await query('SELECT COUNT(*)::int AS c FROM knowledge_vault');
      if ((r.rows[0]?.c || 0) > 0) return;
      const { DEFAULT_KNOWLEDGE_VAULT } = require('./spiciBot');
      const now = Date.now();
      for (let i = 0; i < DEFAULT_KNOWLEDGE_VAULT.length; i++) {
        const k = DEFAULT_KNOWLEDGE_VAULT[i];
        await query(
          `INSERT INTO knowledge_vault (id, owner_id, title, category, tags, content, content_te, content_hi, source, is_public, created_ts)
           VALUES ($1,'global',$2,$3,$4,$5,$6,$7,$8,1,$9) ON CONFLICT (id) DO NOTHING`,
          [k.id, k.title, k.category, k.tags || '', k.content, k.contentTe || '', k.contentHi || '', k.source || 'Spici Knowledge Vault', now - i * 1000]
        );
      }
    },

    async getKnowledgeVault(userId = null) {
      await this.ensureDefaultKnowledgeVault();
      const r = userId
        ? await query('SELECT * FROM knowledge_vault WHERE is_public = 1 OR owner_id = $1 ORDER BY created_ts DESC', [userId])
        : await query('SELECT * FROM knowledge_vault WHERE is_public = 1 ORDER BY created_ts DESC');
      return r.rows.map((row) => ({
        id: row.id,
        ownerId: row.owner_id,
        title: row.title,
        category: row.category,
        tags: row.tags || '',
        content: row.content,
        contentTe: row.content_te || '',
        contentHi: row.content_hi || '',
        source: row.source || 'Spici Knowledge Vault',
        isPublic: Boolean(row.is_public)
      }));
    },

    async addKnowledgeVaultEntry(entry) {
      await this.ensureDefaultKnowledgeVault();
      const id = entry.id || ('kv-' + Date.now() + '-' + Math.floor(Math.random() * 1000));
      await query(
        `INSERT INTO knowledge_vault (id, owner_id, title, category, tags, content, content_te, content_hi, source, is_public, created_ts)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, category = EXCLUDED.category, tags = EXCLUDED.tags, content = EXCLUDED.content, source = EXCLUDED.source`,
        [
          id, entry.ownerId || 'global', entry.title, entry.category || 'Spirituality',
          entry.tags || '', entry.content, entry.contentTe || '', entry.contentHi || '',
          entry.source || 'Spici Knowledge Vault', entry.isPublic === false ? 0 : 1, Date.now()
        ]
      );
      return id;
    },

    async deleteKnowledgeVaultEntry(id, ownerId, isAdmin = false) {
      const r = await query('SELECT * FROM knowledge_vault WHERE id = $1', [id]);
      const row = r.rows[0];
      if (!row) return false;
      if (!isAdmin && row.owner_id !== ownerId) return false;
      await query('DELETE FROM knowledge_vault WHERE id = $1', [id]);
      return true;
    },

    async getAgentSessions(userId) {
      const r = await query('SELECT * FROM agent_sessions WHERE user_id = $1 ORDER BY updated_ts DESC LIMIT 40', [userId]);
      return r.rows.map((s) => ({
        id: s.id,
        title: s.title,
        modelMode: s.model_mode || 'auto',
        updatedAt: s.updated_label || 'Just now',
        messages: parseJson(s.messages_json, [])
      }));
    },

    async getAgentSession(sessionId, userId) {
      const r = await query('SELECT * FROM agent_sessions WHERE id = $1 AND user_id = $2 LIMIT 1', [sessionId, userId]);
      const s = r.rows[0];
      if (!s) return null;
      return {
        id: s.id,
        title: s.title,
        modelMode: s.model_mode || 'auto',
        updatedAt: s.updated_label || 'Just now',
        messages: parseJson(s.messages_json, [])
      };
    },

    async saveAgentSession({ id, userId, title, messages, modelMode = 'auto', updatedLabel = 'Just now' }) {
      const ex = await query('SELECT created_ts FROM agent_sessions WHERE id = $1 AND user_id = $2 LIMIT 1', [id, userId]);
      const now = Date.now();
      const createdTs = ex.rows[0] ? Number(ex.rows[0].created_ts) : now;
      await query(
        `INSERT INTO agent_sessions (id, user_id, title, messages_json, model_mode, updated_label, created_ts, updated_ts)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, messages_json = EXCLUDED.messages_json, model_mode = EXCLUDED.model_mode, updated_label = EXCLUDED.updated_label, updated_ts = EXCLUDED.updated_ts`,
        [id, userId, title || 'New Chat', JSON.stringify(messages || []), modelMode, updatedLabel, createdTs, now]
      );
      return this.getAgentSession(id, userId);
    },

    async deleteAgentSession(sessionId, userId) {
      await query('DELETE FROM agent_sessions WHERE id = $1 AND user_id = $2', [sessionId, userId]);
      return true;
    },

    async getUserMemories(userId) {
      const r = await query('SELECT * FROM agent_memory WHERE user_id = $1 ORDER BY updated_ts DESC LIMIT 40', [userId]);
      return r.rows.map((m) => ({
        id: m.id,
        key: m.memory_key,
        value: m.memory_value,
        category: m.category || 'preference',
        updatedTs: Number(m.updated_ts || 0)
      }));
    },

    async upsertUserMemory({ userId, memoryKey, memoryValue, category = 'preference' }) {
      const cleanKey = String(memoryKey || '').trim().toLowerCase().slice(0, 80);
      const cleanVal = String(memoryValue || '').trim().slice(0, 500);
      if (!cleanKey || !cleanVal) return null;
      const id = 'mem-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
      await query(
        `INSERT INTO agent_memory (id, user_id, memory_key, memory_value, category, updated_ts)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (user_id, memory_key) DO UPDATE SET memory_value = EXCLUDED.memory_value, category = EXCLUDED.category, updated_ts = EXCLUDED.updated_ts`,
        [id, userId, cleanKey, cleanVal, category, Date.now()]
      );
      return this.getUserMemories(userId);
    },

    async deleteUserMemory(id, userId) {
      await query('DELETE FROM agent_memory WHERE id = $1 AND user_id = $2', [id, userId]);
      return true;
    },

    async savePendingOtp({ email, username, otp_hash, payload_json, expires_ts }) {
      await query(
        'DELETE FROM pending_otps WHERE expires_ts < $1 OR LOWER(email) = LOWER($2) OR LOWER(username) = LOWER($3)',
        [Date.now(), email, username]
      );
      await query(
        'INSERT INTO pending_otps (email, username, otp_hash, payload_json, attempts, expires_ts) VALUES ($1,$2,$3,$4,0,$5)',
        [email.toLowerCase(), username, otp_hash, payload_json, expires_ts]
      );
    },

    async getPendingOtpByEmail(email) {
      const r = await query('SELECT * FROM pending_otps WHERE LOWER(email) = LOWER($1) LIMIT 1', [email]);
      if (!r.rows[0]) return null;
      return { ...r.rows[0], expires_ts: Number(r.rows[0].expires_ts) };
    },

    async incrementOtpAttempts(email) {
      await query('UPDATE pending_otps SET attempts = attempts + 1 WHERE LOWER(email) = LOWER($1)', [email]);
    },

    async deletePendingOtp(email) {
      await query('DELETE FROM pending_otps WHERE LOWER(email) = LOWER($1)', [email]);
    },

    async getDbOverview(includePrivate = true) {
      const rawUsers = (await query(
        `SELECT id, uuid, display_name, username, email, phone, country, city, gender, bio, education, focus, role,
                avatar_url, streak, verified, created_at, updated_at, last_login, is_active
         FROM users ORDER BY id ASC`
      )).rows;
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
      const loginHistory = (await query(
        `SELECT lh.id, lh.action, lh.ip_address, lh.user_agent, lh.logged_at, u.username, u.display_name
         FROM login_history lh
         JOIN users u ON u.id = lh.user_id
         ORDER BY lh.id DESC LIMIT 40`
      )).rows.map((l) => (includePrivate ? l : { ...l, ip_address: '🔒' }));
      const posts = (await query(
        'SELECT id, author_id, category, mood, text, date_key, created_at_label FROM posts ORDER BY created_ts DESC LIMIT 40'
      )).rows;
      const stats = {
        users: (await query('SELECT COUNT(*)::int AS c FROM users')).rows[0].c,
        logins: (await query('SELECT COUNT(*)::int AS c FROM login_history')).rows[0].c,
        posts: (await query('SELECT COUNT(*)::int AS c FROM posts')).rows[0].c,
        reels: (await query('SELECT COUNT(*)::int AS c FROM reels')).rows[0].c,
        stories: (await query('SELECT COUNT(*)::int AS c FROM stories')).rows[0].c,
        dms: (await query('SELECT COUNT(*)::int AS c FROM dms')).rows[0].c,
        queries: (await query('SELECT COUNT(*)::int AS c FROM queries')).rows[0].c,
        pendingOtps: (await query('SELECT COUNT(*)::int AS c FROM pending_otps WHERE expires_ts >= $1', [Date.now()])).rows[0].c
      };
      return { users, loginHistory, posts, stats, adminAuthorized: Boolean(includePrivate) };
    },

    async close() {
      if (pool) await pool.end();
    }
  };
}

module.exports = { createPgDb, normalizePgConfig };
