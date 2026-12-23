const { Pool } = require('pg');
const r2 = require('../r2');
const plansCfg = require('../config/plans');
const { getPlanById } = plansCfg;
const { seedOwnerPlan } = require('./seedOwnerPlan');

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
    avatarUrl: (row.avatar_url && String(row.avatar_url).startsWith('data:image/') && row.uuid)
      ? `/api/users/${encodeURIComponent(row.uuid)}/avatar`
      : (row.avatar_url || ''),
    verified: Boolean(row.verified),
    role: row.role || 'member',
    plan: row.plan || 'free',
    planStatus: row.plan_status || 'active',
    isUnlimited: Boolean(row.is_unlimited),
    isVerifiedOrg: Boolean(row.is_verified_org),
    agentBadgeLabel: row.agent_badge_label || null,
    teamSeats: Number(row.team_seats || 1),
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
    obj.username_changed_at = row.username_changed_at || null;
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
      max: process.env.VERCEL ? 3 : 10,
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
        streak_count   INTEGER DEFAULT 0,
        last_post_date DATE NULL,
        referred_by    VARCHAR(64) DEFAULT '',
        invite_count   INTEGER DEFAULT 0,
        is_founding    BOOLEAN DEFAULT FALSE,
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
        pinned           INTEGER DEFAULT 0,
        pinned_at        BIGINT DEFAULT 0,
        date_key         TEXT NOT NULL,
        created_at_label TEXT DEFAULT 'Today • Just now',
        reactions_json   TEXT DEFAULT '{"resonates":[],"insightful":[],"curious":[]}',
        saved_by_json    TEXT DEFAULT '[]',
        reposted_by_json TEXT DEFAULT '[]',
        comments_json    TEXT DEFAULT '[]',
        views_count      INTEGER DEFAULT 0,
        created_ts       BIGINT DEFAULT 0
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
        pinned_at     BIGINT DEFAULT 0,
        likes_json       TEXT DEFAULT '[]',
        saved_by_json    TEXT DEFAULT '[]',
        reposted_by_json TEXT DEFAULT '[]',
        comments_json    TEXT DEFAULT '[]',
        views_count      INTEGER DEFAULT 0,
        created_ts       BIGINT DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS stories (
        id            TEXT PRIMARY KEY,
        user_id       TEXT NOT NULL,
        tag           TEXT DEFAULT 'Spirituality',
        text          TEXT NOT NULL,
        image         TEXT DEFAULT '',
        time_label    TEXT DEFAULT 'Just now',
        comments_json TEXT DEFAULT '[]',
        created_ts    BIGINT DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS highlights (
        id            TEXT PRIMARY KEY,
        user_id       TEXT DEFAULT 'global',
        title         TEXT NOT NULL,
        tag           TEXT DEFAULT 'Highlight',
        text          TEXT NOT NULL,
        image         TEXT DEFAULT '',
        comments_json TEXT DEFAULT '[]',
        created_ts    BIGINT DEFAULT 0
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
        created_ts    BIGINT DEFAULT 0,
        updated_ts    BIGINT DEFAULT 0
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
        created_ts       BIGINT DEFAULT 0,
        updated_ts       BIGINT DEFAULT 0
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
        next_run_ts      BIGINT DEFAULT 0,
        last_run_ts      BIGINT DEFAULT 0,
        last_status      TEXT DEFAULT 'idle',
        last_output      TEXT DEFAULT '',
        created_ts       BIGINT DEFAULT 0,
        updated_ts       BIGINT DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS agent_routine_runs (
        id          TEXT PRIMARY KEY,
        routine_id  TEXT NOT NULL,
        user_id     TEXT NOT NULL,
        status      TEXT DEFAULT 'running',
        summary     TEXT DEFAULT '',
        output_text TEXT DEFAULT '',
        session_id  TEXT DEFAULT '',
        started_ts  BIGINT DEFAULT 0,
        finished_ts BIGINT DEFAULT 0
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
        updated_ts     BIGINT DEFAULT 0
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
        updated_ts   BIGINT DEFAULT 0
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
        created_ts    BIGINT DEFAULT 0,
        decided_ts    BIGINT DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS media_blobs (
        filename   TEXT PRIMARY KEY,
        mime_type  TEXT NOT NULL,
        data       BYTEA NOT NULL,
        size_bytes INTEGER DEFAULT 0,
        created_ts BIGINT DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS r2_storage_quota (
        id          INT PRIMARY KEY DEFAULT 1,
        total_bytes BIGINT DEFAULT 0,
        alert_sent  BOOLEAN DEFAULT FALSE
      );
      INSERT INTO r2_storage_quota (id, total_bytes, alert_sent)
      VALUES (1, 0, FALSE)
      ON CONFLICT (id) DO NOTHING;

      CREATE TABLE IF NOT EXISTS daily_poll_votes (
        poll_date DATE NOT NULL,
        user_id   TEXT NOT NULL,
        choice    CHAR(1) NOT NULL,
        PRIMARY KEY (poll_date, user_id)
      );
      ALTER TABLE pending_otps ADD COLUMN IF NOT EXISTS attempts INTEGER DEFAULT 0;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS streak_count INT DEFAULT 0;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS last_post_date DATE NULL;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS referred_by VARCHAR(64) DEFAULT '';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS invite_count INT DEFAULT 0;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS is_founding BOOLEAN DEFAULT FALSE;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS username_changed_at TIMESTAMP NULL;
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS topic VARCHAR(32) DEFAULT '';
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS realm TEXT DEFAULT 'spirituality';
      UPDATE posts SET realm = 'science', category = 'Science' WHERE LOWER(TRIM(COALESCE(topic, ''))) IN ('science', 'neuroscience', 'physics', 'cosmos', 'habits') OR (TRIM(COALESCE(topic, '')) = '' AND LOWER(COALESCE(category, '')) LIKE '%science%');
      UPDATE posts SET realm = 'spirituality', category = 'Spirituality' WHERE LOWER(TRIM(COALESCE(topic, ''))) IN ('spirituality', 'meditation', 'philosophy', 'consciousness') OR (TRIM(COALESCE(topic, '')) = '' AND LOWER(COALESCE(category, '')) NOT LIKE '%science%');
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS archived INTEGER DEFAULT 0;
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS pinned INTEGER DEFAULT 0;
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN DEFAULT FALSE;
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS pinned_at BIGINT DEFAULT 0;
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS reposted_by_json TEXT DEFAULT '[]';
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS views_count INT DEFAULT 0;
      ALTER TABLE reels ADD COLUMN IF NOT EXISTS edited INTEGER DEFAULT 0;
      ALTER TABLE reels ADD COLUMN IF NOT EXISTS pinned INTEGER DEFAULT 0;
      ALTER TABLE reels ADD COLUMN IF NOT EXISTS pinned_at BIGINT DEFAULT 0;
      ALTER TABLE reels ADD COLUMN IF NOT EXISTS saved_by_json TEXT DEFAULT '[]';
      ALTER TABLE reels ADD COLUMN IF NOT EXISTS reposted_by_json TEXT DEFAULT '[]';
      ALTER TABLE stories ADD COLUMN IF NOT EXISTS comments_json TEXT DEFAULT '[]';
      ALTER TABLE highlights ADD COLUMN IF NOT EXISTS comments_json TEXT DEFAULT '[]';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN DEFAULT TRUE;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMP NULL;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP NULL;

      -- ── Normalized Core Tables (Idempotent Migrations) ────────────────────
      CREATE TABLE IF NOT EXISTS sessions (
        id         TEXT PRIMARY KEY,
        user_id    TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
        token_hash TEXT NOT NULL,
        ip_address TEXT DEFAULT '',
        user_agent TEXT DEFAULT '',
        expires_at BIGINT NOT NULL,
        revoked_at BIGINT NULL,
        created_at BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions (user_id);
      CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions (expires_at);

      CREATE TABLE IF NOT EXISTS conversations (
        id         TEXT PRIMARY KEY,
        user_id    TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
        title      TEXT NOT NULL DEFAULT 'New Conversation',
        mode       TEXT DEFAULT 'auto',
        archived   BOOLEAN DEFAULT FALSE,
        created_ts BIGINT NOT NULL,
        updated_ts BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_conversations_user_updated ON conversations (user_id, updated_ts DESC);

      CREATE TABLE IF NOT EXISTS messages (
        id              TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        user_id         TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
        role            TEXT NOT NULL,
        content         TEXT NOT NULL,
        meta_json       TEXT DEFAULT '{}',
        created_ts      BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_messages_conv_created ON messages (conversation_id, created_ts ASC);
      CREATE INDEX IF NOT EXISTS idx_messages_user_created ON messages (user_id, created_ts DESC);

      CREATE TABLE IF NOT EXISTS user_preferences (
        user_id             TEXT PRIMARY KEY REFERENCES users(uuid) ON DELETE CASCADE,
        theme               TEXT DEFAULT 'dark',
        language            TEXT DEFAULT 'en',
        voice_enabled       BOOLEAN DEFAULT TRUE,
        email_notifications BOOLEAN DEFAULT TRUE,
        prefs_json          TEXT DEFAULT '{}',
        updated_ts          BIGINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS documents (
        id           TEXT PRIMARY KEY,
        user_id      TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
        title        TEXT NOT NULL,
        filename     TEXT DEFAULT '',
        mime_type    TEXT DEFAULT 'application/octet-stream',
        size_bytes   BIGINT DEFAULT 0,
        storage_key  TEXT DEFAULT '',
        storage_url  TEXT DEFAULT '',
        content_text TEXT DEFAULT '',
        created_ts   BIGINT NOT NULL,
        updated_ts   BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_documents_user_created ON documents (user_id, created_ts DESC);

      CREATE TABLE IF NOT EXISTS document_chunks (
        id          TEXT PRIMARY KEY,
        document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        user_id     TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
        chunk_index INTEGER NOT NULL,
        section     TEXT DEFAULT '',
        content     TEXT NOT NULL,
        created_ts  BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_doc_chunks_user_doc ON document_chunks (user_id, document_id, chunk_index ASC);

      CREATE TABLE IF NOT EXISTS user_subscriptions (
        user_id              TEXT PRIMARY KEY REFERENCES users(uuid) ON DELETE CASCADE,
        plan_id              TEXT NOT NULL DEFAULT 'free',
        status               TEXT NOT NULL DEFAULT 'active',
        cancel_at_period_end BOOLEAN DEFAULT FALSE,
        started_at           BIGINT NOT NULL,
        expires_at           BIGINT NULL,
        updated_at           BIGINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS billing_orders (
        id               TEXT PRIMARY KEY,
        user_id          TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
        plan_id          TEXT NOT NULL,
        amount_inr       INTEGER NOT NULL,
        duration_days    INTEGER NOT NULL,
        status           TEXT NOT NULL DEFAULT 'pending',
        utr              TEXT NULL UNIQUE,
        upi_intent_url   TEXT DEFAULT '',
        rejection_reason TEXT DEFAULT '',
        verified_by      TEXT DEFAULT '',
        verified_at      BIGINT NULL,
        created_at       BIGINT NOT NULL,
        updated_at       BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_billing_orders_user ON billing_orders (user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_billing_orders_status ON billing_orders (status, created_at DESC);

      CREATE TABLE IF NOT EXISTS usage_counters (
        user_id            TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
        period_key         TEXT NOT NULL,
        text_requests      INTEGER DEFAULT 0,
        voice_seconds      INTEGER DEFAULT 0,
        document_uploads   INTEGER DEFAULT 0,
        tokens_in          INTEGER DEFAULT 0,
        tokens_out         INTEGER DEFAULT 0,
        estimated_cost_usd DOUBLE PRECISION DEFAULT 0,
        updated_at         BIGINT NOT NULL,
        PRIMARY KEY (user_id, period_key)
      );

      CREATE TABLE IF NOT EXISTS telemetry_events (
        id                 TEXT PRIMARY KEY,
        user_id            TEXT NULL REFERENCES users(uuid) ON DELETE SET NULL,
        event_type         TEXT NOT NULL,
        plan_id            TEXT DEFAULT 'free',
        status             TEXT DEFAULT 'ok',
        tokens_in          INTEGER DEFAULT 0,
        tokens_out         INTEGER DEFAULT 0,
        estimated_cost_usd DOUBLE PRECISION DEFAULT 0,
        meta_json          TEXT DEFAULT '{}',
        created_at         BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_telemetry_created ON telemetry_events (created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_telemetry_plan ON telemetry_events (plan_id, status);

      CREATE TABLE IF NOT EXISTS agent_logs (
        id          TEXT PRIMARY KEY,
        user_id     TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
        session_id  TEXT DEFAULT '',
        bot_id      TEXT DEFAULT 'coordinator',
        action      TEXT NOT NULL,
        status      TEXT DEFAULT 'ok',
        detail_json TEXT DEFAULT '{}',
        created_ts  BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_agent_logs_user_created ON agent_logs (user_id, created_ts DESC);

      CREATE TABLE IF NOT EXISTS usage_records (
        id            TEXT PRIMARY KEY,
        user_id       TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
        resource_type TEXT NOT NULL,
        units         INTEGER DEFAULT 1,
        tokens_in     INTEGER DEFAULT 0,
        tokens_out    INTEGER DEFAULT 0,
        bytes_used    BIGINT DEFAULT 0,
        meta_json     TEXT DEFAULT '{}',
        created_ts    BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_usage_records_user_type ON usage_records (user_id, resource_type, created_ts DESC);

      CREATE TABLE IF NOT EXISTS subscriptions (
        id                 TEXT PRIMARY KEY,
        user_id            TEXT NOT NULL UNIQUE REFERENCES users(uuid) ON DELETE CASCADE,
        plan               TEXT NOT NULL DEFAULT 'free',
        status             TEXT NOT NULL DEFAULT 'active',
        provider           TEXT DEFAULT 'spici',
        external_id        TEXT DEFAULT '',
        current_period_end BIGINT NULL,
        created_ts         BIGINT NOT NULL,
        updated_ts         BIGINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS feedback (
        id         TEXT PRIMARY KEY,
        user_id    TEXT NULL REFERENCES users(uuid) ON DELETE SET NULL,
        category   TEXT DEFAULT 'general',
        rating     INTEGER NULL,
        message    TEXT NOT NULL,
        page_url   TEXT DEFAULT '',
        status     TEXT DEFAULT 'open',
        created_ts BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_feedback_user_created ON feedback (user_id, created_ts DESC);

      -- ── Indexes on Existing Tables ────────────────────────────────────────
      CREATE INDEX IF NOT EXISTS idx_posts_author_id ON posts (author_id);
      CREATE INDEX IF NOT EXISTS idx_posts_date_created ON posts (date_key, created_ts DESC);
      CREATE INDEX IF NOT EXISTS idx_reels_author_id ON reels (author_id);
      CREATE INDEX IF NOT EXISTS idx_stories_user_id ON stories (user_id);
      CREATE INDEX IF NOT EXISTS idx_drafts_author_id ON drafts (author_id);
      CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications (user_id, created_ts DESC);
      CREATE INDEX IF NOT EXISTS idx_dms_dm_key ON dms (dm_key);
      CREATE INDEX IF NOT EXISTS idx_agent_sessions_user_updated ON agent_sessions (user_id, updated_ts DESC);
      CREATE INDEX IF NOT EXISTS idx_agent_bots_user_id ON agent_bots (user_id);
      CREATE INDEX IF NOT EXISTS idx_agent_skills_user_id ON agent_skills (user_id);
      CREATE INDEX IF NOT EXISTS idx_agent_routines_user_id ON agent_routines (user_id);
      CREATE INDEX IF NOT EXISTS idx_agent_routine_runs_user_id ON agent_routine_runs (user_id);
      CREATE INDEX IF NOT EXISTS idx_agent_approvals_user_id ON agent_approvals (user_id);

      -- ── Foreign Keys on Legacy Tables (NOT VALID preserves historical rows) ─
      DO $$ BEGIN
        ALTER TABLE posts ADD CONSTRAINT fk_posts_author FOREIGN KEY (author_id) REFERENCES users(uuid) ON DELETE CASCADE NOT VALID;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE reels ADD CONSTRAINT fk_reels_author FOREIGN KEY (author_id) REFERENCES users(uuid) ON DELETE CASCADE NOT VALID;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE stories ADD CONSTRAINT fk_stories_user FOREIGN KEY (user_id) REFERENCES users(uuid) ON DELETE CASCADE NOT VALID;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE drafts ADD CONSTRAINT fk_drafts_author FOREIGN KEY (author_id) REFERENCES users(uuid) ON DELETE CASCADE NOT VALID;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE notifications ADD CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users(uuid) ON DELETE CASCADE NOT VALID;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE agent_sessions ADD CONSTRAINT fk_agent_sessions_user FOREIGN KEY (user_id) REFERENCES users(uuid) ON DELETE CASCADE NOT VALID;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE agent_memory ADD CONSTRAINT fk_agent_memory_user FOREIGN KEY (user_id) REFERENCES users(uuid) ON DELETE CASCADE NOT VALID;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE agent_bots ADD CONSTRAINT fk_agent_bots_user FOREIGN KEY (user_id) REFERENCES users(uuid) ON DELETE CASCADE NOT VALID;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE agent_skills ADD CONSTRAINT fk_agent_skills_user FOREIGN KEY (user_id) REFERENCES users(uuid) ON DELETE CASCADE NOT VALID;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE agent_routines ADD CONSTRAINT fk_agent_routines_user FOREIGN KEY (user_id) REFERENCES users(uuid) ON DELETE CASCADE NOT VALID;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE agent_routine_runs ADD CONSTRAINT fk_agent_routine_runs_user FOREIGN KEY (user_id) REFERENCES users(uuid) ON DELETE CASCADE NOT VALID;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE agent_workspace_files ADD CONSTRAINT fk_agent_workspace_user FOREIGN KEY (user_id) REFERENCES users(uuid) ON DELETE CASCADE NOT VALID;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE agent_connectors ADD CONSTRAINT fk_agent_connectors_user FOREIGN KEY (user_id) REFERENCES users(uuid) ON DELETE CASCADE NOT VALID;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE agent_approvals ADD CONSTRAINT fk_agent_approvals_user FOREIGN KEY (user_id) REFERENCES users(uuid) ON DELETE CASCADE NOT VALID;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;

      -- ── Plan & Entitlements Schema Migrations ─────────────────────────────
      ALTER TABLE users ADD COLUMN IF NOT EXISTS plan TEXT DEFAULT 'free';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_status TEXT DEFAULT 'active';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_started_at TIMESTAMPTZ NULL;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_expires_at TIMESTAMPTZ NULL;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS is_unlimited BOOLEAN DEFAULT FALSE;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS is_verified_org BOOLEAN DEFAULT FALSE;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS agent_badge_label TEXT NULL;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS team_seats INTEGER DEFAULT 1;

      ALTER TABLE billing_orders ADD COLUMN IF NOT EXISTS pack_id TEXT NULL;
      ALTER TABLE billing_orders ADD COLUMN IF NOT EXISTS seats INTEGER DEFAULT 1;
      ALTER TABLE billing_orders ADD COLUMN IF NOT EXISTS billing_cycle TEXT DEFAULT 'monthly';

      CREATE TABLE IF NOT EXISTS usage_buckets (
        user_id        TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
        bucket_type    TEXT NOT NULL,
        bucket_key     TEXT NOT NULL,
        chats          INTEGER DEFAULT 0,
        dual_analysis  INTEGER DEFAULT 0,
        voice_minutes  INTEGER DEFAULT 0,
        spici_replies  INTEGER DEFAULT 0,
        images         INTEGER DEFAULT 0,
        updated_at     BIGINT NOT NULL,
        PRIMARY KEY (user_id, bucket_type, bucket_key)
      );
      CREATE INDEX IF NOT EXISTS idx_usage_buckets_lookup ON usage_buckets (user_id, bucket_type, bucket_key);

      CREATE TABLE IF NOT EXISTS user_addons (
        id                      TEXT PRIMARY KEY,
        user_id                 TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
        pack_id                 TEXT NOT NULL,
        remaining_images        INTEGER DEFAULT 0,
        remaining_voice_minutes INTEGER DEFAULT 0,
        expires_at              TIMESTAMPTZ NULL,
        payment_id              TEXT NULL,
        created_at              TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_user_addons_user_exp ON user_addons (user_id, expires_at);

      UPDATE users u
      SET plan = CASE
            WHEN LOWER(s.plan_id) IN ('starter', 'annual_intro') THEN 'plus'
            WHEN LOWER(s.plan_id) = 'business_pilot' THEN 'business'
            WHEN LOWER(s.plan_id) IN ('plus', 'pro', 'business') THEN LOWER(s.plan_id)
            ELSE 'free'
          END,
          plan_status = COALESCE(s.status, 'active'),
          plan_expires_at = CASE WHEN s.expires_at IS NOT NULL THEN to_timestamp(s.expires_at / 1000.0) ELSE NULL END,
          is_verified_org = CASE WHEN LOWER(s.plan_id) IN ('business', 'business_pilot') THEN TRUE ELSE u.is_verified_org END
      FROM user_subscriptions s
      WHERE u.uuid = s.user_id
        AND u.plan_started_at IS NULL
        AND COALESCE(u.plan, 'free') = 'free'
        AND LOWER(COALESCE(s.plan_id, 'free')) != 'free';
    `);

    await cleanupExpiredRows();
    await cleanupDemoUsers();
    await seedOwnerPlan({ isCloud: true, query });
    if (!process.env.VERCEL && !cleanupTimer) {
      cleanupTimer = setInterval(() => {
        cleanupExpiredRows().catch((err) => console.warn('[Spici DB] Scheduled cleanup failed:', err.message));
      }, 24 * 60 * 60 * 1000);
      if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();
    }
  }

  let cleanupTimer = null;

  async function cleanupDemoUsers() {
    const demoNames = ['shiva_spici', 'ananya_cosmos', 'arjun_quantum', 'meera_mind'];
    try {
      const found = await query(
        'SELECT id, uuid FROM users WHERE LOWER(TRIM(username)) = ANY($1::text[]) OR LOWER(TRIM(uuid)) = ANY($1::text[])',
        [demoNames]
      );
      const numericIds = found.rows.map((r) => r.id).filter((id) => Number.isInteger(Number(id)));
      const ids = Array.from(new Set([...demoNames, ...found.rows.map((r) => r.uuid).filter(Boolean)]));
      if (numericIds.length) {
        await query('DELETE FROM login_history WHERE user_id = ANY($1::int[])', [numericIds]);
      }
      await query('DELETE FROM reported_posts WHERE post_id IN (SELECT id FROM posts WHERE author_id = ANY($1::text[]))', [ids]);
      await query('DELETE FROM posts WHERE author_id = ANY($1::text[])', [ids]);
      await query('DELETE FROM reels WHERE author_id = ANY($1::text[])', [ids]);
      await query('DELETE FROM stories WHERE user_id = ANY($1::text[])', [ids]);
      await query('DELETE FROM highlights WHERE user_id = ANY($1::text[])', [ids]);
      await query('DELETE FROM drafts WHERE author_id = ANY($1::text[])', [ids]);
      await query('DELETE FROM notifications WHERE user_id = ANY($1::text[]) OR from_id = ANY($1::text[])', [ids]);
      await query('DELETE FROM dms WHERE from_id = ANY($1::text[])', [ids]);
      await query('DELETE FROM daily_poll_votes WHERE user_id = ANY($1::text[])', [ids]);
      await query('DELETE FROM agent_sessions WHERE user_id = ANY($1::text[])', [ids]);
      await query('DELETE FROM agent_memory WHERE user_id = ANY($1::text[])', [ids]);
      await query('DELETE FROM agent_bots WHERE user_id = ANY($1::text[])', [ids]);
      await query('DELETE FROM agent_routines WHERE user_id = ANY($1::text[])', [ids]);
      await query('DELETE FROM agent_routine_runs WHERE user_id = ANY($1::text[])', [ids]);
      await query('DELETE FROM agent_workspace_files WHERE user_id = ANY($1::text[])', [ids]);
      await query('DELETE FROM agent_connectors WHERE user_id = ANY($1::text[])', [ids]);
      await query('DELETE FROM agent_approvals WHERE user_id = ANY($1::text[])', [ids]);
      await query('DELETE FROM users WHERE LOWER(TRIM(username)) = ANY($1::text[]) OR LOWER(TRIM(uuid)) = ANY($1::text[])', [demoNames]);
    } catch (err) {
      console.error('[Spici DB] Demo user cleanup failed:', err);
    }
  }

  async function cleanupExpiredRows() {
    try {
      await query('DELETE FROM pending_otps WHERE expires_ts < $1', [Date.now()]);
      const sessTable = await query("SELECT to_regclass('public.user_sessions') AS tbl");
      if (sessTable.rows[0]?.tbl) {
        await query('DELETE FROM user_sessions WHERE expire < NOW()');
      }
    } catch (err) {
      console.warn('[Spici DB] Cleanup skipped:', err.message);
    }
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
        education: '',
        referred_by: ''
      }, data);
      const userCount = await this.getUserCount();
      const isFounding = userCount < 500;
      let referredBy = '';
      const rawRef = String(row.referred_by || '').trim().replace(/^@/, '').slice(0, 64);
      if (rawRef && rawRef.toLowerCase() !== String(row.username || '').toLowerCase()) {
        const refUser = await this.findByUsername(rawRef);
        if (refUser) {
          referredBy = refUser.username;
          await query(
            'UPDATE users SET invite_count = COALESCE(invite_count, 0) + 1, is_founding = CASE WHEN COALESCE(invite_count, 0) + 1 >= 3 THEN TRUE ELSE COALESCE(is_founding, FALSE) END WHERE id = $1',
            [refUser.id]
          );
        }
      }
      await query(
        `INSERT INTO users (
          uuid, username, email, password_hash, display_name, phone, gender, country, city, education, focus, bio,
          role, avatar_url, avatar_color, streak, verified, following_json, followers_json, referred_by, invite_count, is_founding
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,0,$21)`,
        [
          row.uuid, row.username, row.email, row.password_hash, row.display_name || '',
          row.phone || '', row.gender || '', row.country || 'India', row.city || '',
          row.education || '', row.focus || 'Both', row.bio || '', row.role || 'member',
          row.avatar_url || '', row.avatar_color || 'from-amber-400 to-cyan-400',
          row.streak ?? 1, row.verified ?? 1, row.following_json || '[]', row.followers_json || '[]',
          referredBy, isFounding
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

    async isUsernameTaken(username, excludeId) {
      const r = await query('SELECT 1 FROM users WHERE LOWER(username) = LOWER($1) AND id != $2 LIMIT 1', [username, excludeId]);
      return r.rows.length > 0;
    },

    async updateProfile(uuid, { username, display_name, focus, bio, gender, country, city, education, avatar_url }) {
      const existing = await this.findByUuid(uuid);
      if (!existing) return null;
      const usernameChanged = typeof username === 'string' && username.length > 0 && username !== existing.username;
      await query(
        `UPDATE users SET username = $1,
         username_changed_at = CASE WHEN $2 THEN CURRENT_TIMESTAMP ELSE username_changed_at END,
         display_name = $3, focus = $4, bio = $5, gender = $6, country = $7, city = $8, education = $9, avatar_url = $10,
         updated_at = TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') WHERE uuid = $11`,
        [
          usernameChanged ? username : existing.username,
          usernameChanged,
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
        await client.query('DELETE FROM agent_bots WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM agent_skills WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM agent_routines WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM agent_routine_runs WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM agent_workspace_files WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM agent_connectors WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM agent_approvals WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM daily_poll_votes WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM reported_posts WHERE reported_by = $1', [uuid]);
        await client.query('DELETE FROM knowledge_vault WHERE owner_id = $1', [uuid]);
        await client.query('DELETE FROM sessions WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM messages WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM conversations WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM user_preferences WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM document_chunks WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM documents WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM agent_logs WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM usage_records WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM usage_counters WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM subscriptions WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM user_subscriptions WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM billing_orders WHERE user_id = $1', [uuid]);
        await client.query('DELETE FROM feedback WHERE user_id = $1', [uuid]);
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

      const stripLegacyVisual = (img) => {
        const s = String(img || '').trim();
        return (s === 'visual:lotus' || s === 'visual:mandala' || s === 'visual:observatory') ? '' : s;
      };
      const posts = (await query(
        `SELECT id, author_id, category, realm, mood, topic, text,
                CASE WHEN image LIKE 'data:%' THEN '' ELSE image END AS image,
                source_url, plain_summary, edited, archived, pinned, is_pinned, pinned_at,
                date_key, created_at_label, reactions_json, saved_by_json,
                reposted_by_json, comments_json, COALESCE(views_count, 0) AS views_count, created_ts
         FROM posts
         ORDER BY created_ts DESC
         LIMIT 100`
      )).rows.map((p) => ({
        id: p.id,
        authorId: p.author_id,
        category: p.category,
        realm: (p.realm || (String(p.category || '').toLowerCase().includes('science') ? 'science' : 'spirituality')).toLowerCase(),
        mood: p.mood,
        topic: p.topic || '',
        text: p.text,
        image: stripLegacyVisual(p.image),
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

      const reels = (await query(
        `SELECT id, author_id, realm, mode, title, caption, credit,
                CASE WHEN image LIKE 'data:%' THEN '' ELSE image END AS image,
                CASE WHEN video_url LIKE 'data:%' THEN '' ELSE video_url END AS video_url,
                edited, pinned, pinned_at, created_ts, likes_json,
                saved_by_json, reposted_by_json, comments_json
         FROM reels
         ORDER BY created_ts DESC
         LIMIT 100`
      )).rows
        .filter((r) => !((r.mode === 'audio' || r.mode === 'visual') && !r.video_url))
        .map((r) => ({
          id: r.id,
          authorId: r.author_id,
          realm: r.realm,
          mode: r.mode,
          title: r.title,
          caption: r.caption,
          credit: r.credit,
          image: stripLegacyVisual(r.image),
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

      const stories = (await query(
        `SELECT id, user_id, tag, text,
                CASE WHEN image LIKE 'data:%' THEN '' ELSE image END AS image,
                time_label, comments_json
         FROM stories
         ORDER BY created_ts DESC
         LIMIT 100`
      )).rows.map((s) => ({
        id: s.id, userId: s.user_id, tag: s.tag, text: s.text, image: stripLegacyVisual(s.image), time: s.time_label,
        comments: parseJson(s.comments_json, [])
      }));

      const highlights = (await query(
        `SELECT id, user_id, title, tag, text,
                CASE WHEN image LIKE 'data:%' THEN '' ELSE image END AS image,
                comments_json
         FROM highlights
         ORDER BY created_ts DESC
         LIMIT 100`
      )).rows.map((h) => ({
        id: h.id, userId: h.user_id || 'global', title: h.title, tag: h.tag, text: h.text, image: stripLegacyVisual(h.image),
        comments: parseJson(h.comments_json, [])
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
        const dmRows = (await query(
          'SELECT * FROM dms WHERE dm_key LIKE $1 OR dm_key LIKE $2 ORDER BY id ASC',
          [`${currentUserUuid}::%`, `%::${currentUserUuid}`]
        )).rows;
        for (const row of dmRows) {
          const participants = row.dm_key.split('::');
          if (participants.includes(currentUserUuid)) {
            if (!dms[row.dm_key]) dms[row.dm_key] = [];
            dms[row.dm_key].push({ fromId: row.from_id, text: row.text, time: row.time_label, createdTs: Number(row.created_ts || 0) });
          }
        }
      }

      const viewerRow = currentUserUuid ? userRows.find((u) => u.uuid === currentUserUuid) : null;
      const isAdminViewer = plansCfg.isAdminUser(viewerRow);

      const queries = isAdminViewer
        ? (await query('SELECT * FROM queries ORDER BY created_ts DESC')).rows.map((q) => ({
            id: q.id, name: q.name, email: q.email, topic: q.topic, message: q.message, createdAt: q.created_at, answer: q.answer || ''
          }))
        : [];

      const answeredQueries = (await query('SELECT * FROM answered_queries ORDER BY created_ts DESC')).rows.map((a) => ({
        id: a.id, topic: a.topic, question: a.question, answer: a.answer, answeredAt: a.answered_at
      }));

      const blogs = (await query('SELECT * FROM blogs ORDER BY created_ts DESC')).rows.map((b) => {
        const likedBy = parseJson(b.liked_by_json, []);
        return {
          id: b.id, slug: b.slug, title: b.title, category: b.category, author: b.author,
          date: b.date, readTime: b.read_time, image: b.image, likes: Number(b.likes || 0),
          likedByMe: currentUserUuid ? likedBy.includes(currentUserUuid) : false,
          likedBy, summary: b.summary, excerpt: b.excerpt,
          content: parseJson(b.content_json, []), references: parseJson(b.references_json, [])
        };
      });

      const reportedPosts = isAdminViewer
        ? (await query('SELECT id, post_id FROM reported_posts ORDER BY created_ts DESC')).rows.map((r) => ({
            id: r.id,
            postId: r.post_id
          }))
        : [];
      const featuredRow = (await query('SELECT value_json FROM meta_kv WHERE key = $1', ['featuredPostId'])).rows[0];
      const subsRow = isAdminViewer
        ? (await query('SELECT value_json FROM meta_kv WHERE key = $1', ['newsletterSubscribers'])).rows[0]
        : null;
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

    async getDailyPollSummary(pollDate, userId = null) {
      const r = await query(
        `SELECT choice, COUNT(*)::int AS cnt FROM daily_poll_votes WHERE poll_date = $1 GROUP BY choice`,
        [pollDate]
      );
      let countA = 0;
      let countB = 0;
      for (const row of r.rows) {
        if (String(row.choice).trim().toUpperCase() === 'A') countA = Number(row.cnt || 0);
        if (String(row.choice).trim().toUpperCase() === 'B') countB = Number(row.cnt || 0);
      }
      let userChoice = null;
      if (userId) {
        const u = await query(
          'SELECT choice FROM daily_poll_votes WHERE poll_date = $1 AND user_id = $2 LIMIT 1',
          [pollDate, userId]
        );
        if (u.rows[0]?.choice) userChoice = String(u.rows[0].choice).trim().toUpperCase();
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

    async voteDailyPoll(pollDate, userId, choice) {
      await query(
        `INSERT INTO daily_poll_votes (poll_date, user_id, choice)
         VALUES ($1, $2, $3)
         ON CONFLICT (poll_date, user_id) DO UPDATE SET choice = EXCLUDED.choice`,
        [pollDate, userId, choice]
      );
      return this.getDailyPollSummary(pollDate, userId);
    },

    async getTodaysPulsePosts(limit = 25) {
      const todayKey = getDateKeyOffset(0);
      const lim = Math.min(25, Math.max(1, Number(limit) || 25));
      const r = await query(
        'SELECT text FROM posts WHERE date_key = $1 AND COALESCE(archived, 0) = 0 ORDER BY created_ts DESC LIMIT $2',
        [todayKey, lim]
      );
      return r.rows.map((row) => String(row.text || '').trim()).filter(Boolean);
    },

    async getPostById(postId) {
      const r = await query(
        `SELECT p.id, p.author_id, p.category, p.text, p.image, u.display_name, u.username
         FROM posts p
         LEFT JOIN users u ON u.uuid = p.author_id
         WHERE p.id = $1 LIMIT 1`,
        [postId]
      );
      return r.rows[0] || null;
    },

    async incrementPostViews(ids = []) {
      const cleanIds = [...new Set((ids || []).map((x) => String(x || '').trim()).filter(Boolean))].slice(0, 50);
      if (!cleanIds.length) return 0;
      const r = await query(
        'UPDATE posts SET views_count = COALESCE(views_count, 0) + 1 WHERE id = ANY($1::text[])',
        [cleanIds]
      );
      return r.rowCount || 0;
    },

    async createPost(p) {
      await query(
        `INSERT INTO posts (id, author_id, category, realm, mood, topic, text, image, source_url, plain_summary, edited, date_key, created_at_label, reactions_json, saved_by_json, comments_json, created_ts)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0,$11,$12,$13,'[]','[]',$14)`,
        [
          p.id, p.authorId, p.category || 'Spirituality',
          (p.realm || (String(p.category || '').toLowerCase().includes('science') ? 'science' : 'spirituality')).toLowerCase(),
          p.mood || 'Peaceful', String(p.topic || '').slice(0, 32), p.text,
          p.image || '', p.sourceUrl || '', p.plainSummary || '', p.dateKey || getDateKeyOffset(0),
          p.createdAt || 'Today • Just now', JSON.stringify({ resonates: [], insightful: [], curious: [] }), Date.now()
        ]
      );
      if (p.authorId) {
        const uRes = await query(
          "SELECT streak_count, TO_CHAR(last_post_date, 'YYYY-MM-DD') AS last_date FROM users WHERE uuid = $1 LIMIT 1",
          [p.authorId]
        );
        const uRow = uRes.rows[0];
        if (uRow) {
          const today = getDateKeyOffset(0);
          const yesterday = getDateKeyOffset(-1);
          const lastDate = uRow.last_date || '';
          const nextStreak = lastDate === today
            ? Math.max(1, Number(uRow.streak_count || 0))
            : (lastDate === yesterday ? Number(uRow.streak_count || 0) + 1 : 1);
          await query(
            "UPDATE users SET streak_count = $1, streak = $1, last_post_date = CURRENT_DATE, updated_at = TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') WHERE uuid = $2",
            [nextStreak, p.authorId]
          );
        }
      }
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
      if (next) {
        await query('UPDATE posts SET archived = 1, pinned = 0, pinned_at = 0 WHERE id = $1', [postId]);
      } else {
        await query('UPDATE posts SET archived = 0 WHERE id = $1', [postId]);
      }
      return { archived: Boolean(next) };
    },

    async togglePinPost(postId, authorId) {
      const r = await query('SELECT * FROM posts WHERE id = $1', [postId]);
      const row = r.rows[0];
      if (!row) return { status: 404, error: 'Post not found.' };
      if (row.author_id !== authorId) return { status: 403, error: 'Not authorized to pin this post.' };
      const currentlyPinned = Boolean(row.is_pinned || row.pinned);
      if (!currentlyPinned && row.archived) {
        return { status: 400, error: 'Unarchive this post before pinning it.' };
      }
      const next = !currentlyPinned;
      if (next) {
        const pCount = (await query(
          'SELECT COUNT(*)::int AS c FROM posts WHERE author_id = $1 AND (COALESCE(is_pinned, FALSE) = TRUE OR COALESCE(pinned, 0) = 1) AND COALESCE(archived, 0) = 0',
          [authorId]
        )).rows[0].c;
        if (pCount >= 3) {
          return { status: 400, error: 'You can pin up to 3 posts.' };
        }
      }
      const pinnedAt = next ? Date.now() : null;
      await query(
        'UPDATE posts SET is_pinned = $1, pinned = $2, pinned_at = $3 WHERE id = $4',
        [next, next ? 1 : 0, pinnedAt, postId]
      );
      return { status: 200, pinned: next, is_pinned: next, pinnedAt: pinnedAt || 0 };
    },

    async deletePost(postId, authorId, isAdmin = false) {
      const r = await query('SELECT * FROM posts WHERE id = $1', [postId]);
      const row = r.rows[0];
      if (!row) return false;
      if (!isAdmin && row.author_id !== authorId) return false;
      await query('DELETE FROM posts WHERE id = $1', [postId]);
      await query('DELETE FROM reported_posts WHERE post_id = $1', [postId]);
      await this.cleanupDeletedR2Media([row.image]);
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

    async repostPost(postId, userId) {
      const r = await query('SELECT * FROM posts WHERE id = $1', [postId]);
      const row = r.rows[0];
      if (!row) return null;
      let repostedBy = parseJson(row.reposted_by_json, []);
      const had = repostedBy.includes(userId);
      repostedBy = had ? repostedBy.filter((id) => id !== userId) : [...repostedBy, userId];
      await query('UPDATE posts SET reposted_by_json = $1 WHERE id = $2', [JSON.stringify(repostedBy), postId]);
      if (!had && row.author_id !== userId) {
        await query(
          'INSERT INTO notifications (id, user_id, from_id, type, text, time_label, read, created_ts) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
          ['n-' + Date.now() + '-' + Math.floor(Math.random() * 1000), row.author_id, userId, 'repost', 'reposted your post', 'Just now', 0, Date.now()]
        );
      }
      return { reposted: !had, repostedBy };
    },

    async addPostComment(postId, comment, notifyAuthor = true) {
      const r = await query('SELECT * FROM posts WHERE id = $1', [postId]);
      const row = r.rows[0];
      if (!row) return null;
      const comments = parseJson(row.comments_json, []);
      comments.push({ ...comment, createdTs: comment.createdTs || Date.now(), likes: Array.isArray(comment.likes) ? comment.likes : [], replies: Array.isArray(comment.replies) ? comment.replies : [] });
      await query('UPDATE posts SET comments_json = $1 WHERE id = $2', [JSON.stringify(comments), postId]);
      if (notifyAuthor && row.author_id !== comment.authorId && comment.authorId !== 'spici_ai') {
        await query(
          'INSERT INTO notifications (id, user_id, from_id, type, text, time_label, read, created_ts) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
          ['n-' + Date.now() + '-' + Math.floor(Math.random() * 1000), row.author_id, comment.authorId, 'comment', 'replied to your reflection', 'Just now', 0, Date.now()]
        );
      }
      return comments;
    },

    async likePostComment(postId, commentId, userId, replyId = '') {
      const r = await query('SELECT * FROM posts WHERE id = $1', [postId]);
      const row = r.rows[0];
      if (!row) return null;
      const comments = parseJson(row.comments_json, []);
      const target = comments.find((c) => c && c.id === commentId);
      if (!target) return null;
      if (replyId) {
        const replies = Array.isArray(target.replies) ? target.replies : [];
        const replyTarget = replies.find((x) => x && x.id === replyId);
        if (!replyTarget) return null;
        const likes = Array.isArray(replyTarget.likes) ? replyTarget.likes : [];
        replyTarget.likes = likes.includes(userId) ? likes.filter((id) => id !== userId) : [...likes, userId];
      } else {
        const likes = Array.isArray(target.likes) ? target.likes : [];
        target.likes = likes.includes(userId) ? likes.filter((id) => id !== userId) : [...likes, userId];
      }
      await query('UPDATE posts SET comments_json = $1 WHERE id = $2', [JSON.stringify(comments), postId]);
      return comments;
    },

    async replyPostComment(postId, commentId, reply) {
      const r = await query('SELECT * FROM posts WHERE id = $1', [postId]);
      const row = r.rows[0];
      if (!row) return null;
      const comments = parseJson(row.comments_json, []);
      const target = comments.find((c) => c && c.id === commentId);
      if (!target) return null;
      if (!Array.isArray(target.replies)) target.replies = [];
      target.replies.push(reply);
      await query('UPDATE posts SET comments_json = $1 WHERE id = $2', [JSON.stringify(comments), postId]);
      if (target.authorId && target.authorId !== reply.authorId && target.authorId !== 'spici_ai') {
        await query(
          'INSERT INTO notifications (id, user_id, from_id, type, text, time_label, read, created_ts) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
          ['n-' + Date.now() + '-' + Math.floor(Math.random() * 1000), target.authorId, reply.authorId, 'comment', 'replied to your comment', 'Just now', 0, Date.now()]
        );
      }
      return comments;
    },

    async deletePostComment(postId, commentId, actorId, isAdmin = false, replyId = '') {
      const r = await query('SELECT * FROM posts WHERE id = $1', [postId]);
      const row = r.rows[0];
      if (!row) return { status: 'not_found' };
      const comments = parseJson(row.comments_json, []);
      const target = comments.find((c) => c && c.id === commentId);
      if (!target) return { status: 'not_found' };
      if (replyId) {
        const replies = Array.isArray(target.replies) ? target.replies : [];
        const replyTarget = replies.find((x) => x && x.id === replyId);
        if (!replyTarget) return { status: 'not_found' };
        if (!isAdmin && row.author_id !== actorId && target.authorId !== actorId && replyTarget.authorId !== actorId) return { status: 'forbidden' };
        target.replies = replies.filter((x) => x && x.id !== replyId);
        await query('UPDATE posts SET comments_json = $1 WHERE id = $2', [JSON.stringify(comments), postId]);
        return { status: 'ok', comments };
      }
      if (!isAdmin && row.author_id !== actorId && target.authorId !== actorId) return { status: 'forbidden' };
      const next = comments.filter((c) => c && c.id !== commentId);
      await query('UPDATE posts SET comments_json = $1 WHERE id = $2', [JSON.stringify(next), postId]);
      return { status: 'ok', comments: next };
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
        `INSERT INTO reels (id, author_id, realm, mode, title, caption, credit, image, video_url, edited, likes_json, saved_by_json, comments_json, created_ts)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,0,'[]','[]','[]',$10)`,
        [r.id, r.authorId, r.realm, r.mode || 'video', r.title, r.caption, r.credit || '', r.image || '', r.videoUrl || '', Date.now()]
      );
    },

    async updateReel(reelId, authorId, { title, caption, realm, credit }) {
      const r = await query('SELECT * FROM reels WHERE id = $1', [reelId]);
      const row = r.rows[0];
      if (!row || row.author_id !== authorId) return false;
      await query(
        'UPDATE reels SET title = $1, caption = $2, realm = $3, credit = $4, edited = 1 WHERE id = $5',
        [title, caption, realm || row.realm || 'Spirituality', credit || '', reelId]
      );
      return true;
    },

    async deleteReel(reelId, authorId, isAdmin = false) {
      const r = await query('SELECT * FROM reels WHERE id = $1', [reelId]);
      const row = r.rows[0];
      if (!row) return false;
      if (!isAdmin && row.author_id !== authorId) return false;
      await query('DELETE FROM reels WHERE id = $1', [reelId]);
      await this.cleanupDeletedR2Media([row.image, row.video_url]);
      return true;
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

    async saveReel(reelId, userId) {
      const r = await query('SELECT * FROM reels WHERE id = $1', [reelId]);
      const row = r.rows[0];
      if (!row) return null;
      let savedBy = parseJson(row.saved_by_json, []);
      const had = savedBy.includes(userId);
      savedBy = had ? savedBy.filter((id) => id !== userId) : [...savedBy, userId];
      await query('UPDATE reels SET saved_by_json = $1 WHERE id = $2', [JSON.stringify(savedBy), reelId]);
      return !had;
    },

    async repostReel(reelId, userId) {
      const r = await query('SELECT * FROM reels WHERE id = $1', [reelId]);
      const row = r.rows[0];
      if (!row) return null;
      let repostedBy = parseJson(row.reposted_by_json, []);
      const had = repostedBy.includes(userId);
      repostedBy = had ? repostedBy.filter((id) => id !== userId) : [...repostedBy, userId];
      await query('UPDATE reels SET reposted_by_json = $1 WHERE id = $2', [JSON.stringify(repostedBy), reelId]);
      if (!had && row.author_id !== userId) {
        await query(
          'INSERT INTO notifications (id, user_id, from_id, type, text, time_label, read, created_ts) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
          ['n-' + Date.now() + '-' + Math.floor(Math.random() * 1000), row.author_id, userId, 'repost', 'reposted your reel', 'Just now', 0, Date.now()]
        );
      }
      return { reposted: !had, repostedBy };
    },

    async commentReel(reelId, comment) {
      const r = await query('SELECT * FROM reels WHERE id = $1', [reelId]);
      const row = r.rows[0];
      if (!row) return null;
      const comments = parseJson(row.comments_json, []);
      comments.push({ ...comment, createdTs: comment.createdTs || Date.now(), likes: Array.isArray(comment.likes) ? comment.likes : [], replies: Array.isArray(comment.replies) ? comment.replies : [] });
      await query('UPDATE reels SET comments_json = $1 WHERE id = $2', [JSON.stringify(comments), reelId]);
      return comments;
    },

    async likeReelComment(reelId, commentId, userId, replyId = '') {
      const r = await query('SELECT * FROM reels WHERE id = $1', [reelId]);
      const row = r.rows[0];
      if (!row) return null;
      const comments = parseJson(row.comments_json, []);
      const target = comments.find((c) => c && c.id === commentId);
      if (!target) return null;
      if (replyId) {
        const replies = Array.isArray(target.replies) ? target.replies : [];
        const replyTarget = replies.find((x) => x && x.id === replyId);
        if (!replyTarget) return null;
        const likes = Array.isArray(replyTarget.likes) ? replyTarget.likes : [];
        replyTarget.likes = likes.includes(userId) ? likes.filter((id) => id !== userId) : [...likes, userId];
      } else {
        const likes = Array.isArray(target.likes) ? target.likes : [];
        target.likes = likes.includes(userId) ? likes.filter((id) => id !== userId) : [...likes, userId];
      }
      await query('UPDATE reels SET comments_json = $1 WHERE id = $2', [JSON.stringify(comments), reelId]);
      return comments;
    },

    async replyReelComment(reelId, commentId, reply) {
      const r = await query('SELECT * FROM reels WHERE id = $1', [reelId]);
      const row = r.rows[0];
      if (!row) return null;
      const comments = parseJson(row.comments_json, []);
      const target = comments.find((c) => c && c.id === commentId);
      if (!target) return null;
      if (!Array.isArray(target.replies)) target.replies = [];
      target.replies.push(reply);
      await query('UPDATE reels SET comments_json = $1 WHERE id = $2', [JSON.stringify(comments), reelId]);
      if (target.authorId && target.authorId !== reply.authorId && target.authorId !== 'spici_ai') {
        await query(
          'INSERT INTO notifications (id, user_id, from_id, type, text, time_label, read, created_ts) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
          ['n-' + Date.now() + '-' + Math.floor(Math.random() * 1000), target.authorId, reply.authorId, 'comment', 'replied to your comment', 'Just now', 0, Date.now()]
        );
      }
      return comments;
    },

    async deleteReelComment(reelId, commentId, actorId, isAdmin = false, replyId = '') {
      const r = await query('SELECT * FROM reels WHERE id = $1', [reelId]);
      const row = r.rows[0];
      if (!row) return { status: 'not_found' };
      const comments = parseJson(row.comments_json, []);
      const target = comments.find((c) => c && c.id === commentId);
      if (!target) return { status: 'not_found' };
      if (replyId) {
        const replies = Array.isArray(target.replies) ? target.replies : [];
        const replyTarget = replies.find((x) => x && x.id === replyId);
        if (!replyTarget) return { status: 'not_found' };
        if (!isAdmin && row.author_id !== actorId && target.authorId !== actorId && replyTarget.authorId !== actorId) return { status: 'forbidden' };
        target.replies = replies.filter((x) => x && x.id !== replyId);
        await query('UPDATE reels SET comments_json = $1 WHERE id = $2', [JSON.stringify(comments), reelId]);
        return { status: 'ok', comments };
      }
      if (!isAdmin && row.author_id !== actorId && target.authorId !== actorId) return { status: 'forbidden' };
      const next = comments.filter((c) => c && c.id !== commentId);
      await query('UPDATE reels SET comments_json = $1 WHERE id = $2', [JSON.stringify(next), reelId]);
      return { status: 'ok', comments: next };
    },

    async togglePinReel(reelId, authorId) {
      const r = await query('SELECT * FROM reels WHERE id = $1', [reelId]);
      const row = r.rows[0];
      if (!row) return { status: 404, error: 'Reel not found.' };
      if (row.author_id !== authorId) return { status: 403, error: 'Not authorized to pin this reel.' };
      const next = row.pinned ? 0 : 1;
      if (next) {
        const pCount = (await query('SELECT COUNT(*)::int AS c FROM posts WHERE author_id = $1 AND pinned = 1 AND COALESCE(archived, 0) = 0', [authorId])).rows[0].c;
        const rCount = (await query('SELECT COUNT(*)::int AS c FROM reels WHERE author_id = $1 AND pinned = 1', [authorId])).rows[0].c;
        if (pCount + rCount >= 3) {
          return { status: 400, error: 'You can pin up to 3 posts or reels on your profile. Unpin one first.' };
        }
      }
      const pinnedAt = next ? Date.now() : 0;
      await query('UPDATE reels SET pinned = $1, pinned_at = $2 WHERE id = $3', [next, pinnedAt, reelId]);
      return { status: 200, pinned: Boolean(next), pinnedAt };
    },

    async createStory(s) {
      await query(
        'INSERT INTO stories (id, user_id, tag, text, image, time_label, comments_json, created_ts) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
        [s.id || 'st-' + Date.now(), s.userId, s.tag, s.text, s.image || '', s.time || 'Just now', '[]', Date.now()]
      );
    },

    async deleteStory(storyId, actorId, isAdmin = false) {
      const r = await query('SELECT * FROM stories WHERE id = $1', [storyId]);
      const row = r.rows[0];
      if (!row) return false;
      if (!isAdmin && row.user_id !== actorId) return false;
      await query('DELETE FROM stories WHERE id = $1', [storyId]);
      await this.cleanupDeletedR2Media([row.image]);
      return true;
    },

    async commentStory(storyId, comment) {
      const r = await query('SELECT * FROM stories WHERE id = $1', [storyId]);
      const row = r.rows[0];
      if (!row) return null;
      const comments = parseJson(row.comments_json, []);
      comments.push(comment);
      await query('UPDATE stories SET comments_json = $1 WHERE id = $2', [JSON.stringify(comments), storyId]);
      return comments;
    },

    async deleteStoryComment(storyId, commentId, actorId, isAdmin = false) {
      const r = await query('SELECT * FROM stories WHERE id = $1', [storyId]);
      const row = r.rows[0];
      if (!row) return { status: 'not_found' };
      const comments = parseJson(row.comments_json, []);
      const target = comments.find((c) => c && c.id === commentId);
      if (!target) return { status: 'not_found' };
      if (!isAdmin && row.user_id !== actorId && target.authorId !== actorId) return { status: 'forbidden' };
      const next = comments.filter((c) => c && c.id !== commentId);
      await query('UPDATE stories SET comments_json = $1 WHERE id = $2', [JSON.stringify(next), storyId]);
      return { status: 'ok', comments: next };
    },

    async createHighlight(h) {
      await query(
        'INSERT INTO highlights (id, user_id, title, tag, text, image, comments_json, created_ts) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
        [h.id || 'hl-' + Date.now(), h.userId || 'global', h.title, h.tag, h.text, h.image || '', '[]', Date.now()]
      );
    },

    async deleteHighlight(highlightId, actorId, isAdmin = false) {
      const r = await query('SELECT * FROM highlights WHERE id = $1', [highlightId]);
      const row = r.rows[0];
      if (!row) return false;
      if (!isAdmin && row.user_id !== actorId) return false;
      await query('DELETE FROM highlights WHERE id = $1', [highlightId]);
      await this.cleanupDeletedR2Media([row.image]);
      return true;
    },

    async commentHighlight(highlightId, comment) {
      const r = await query('SELECT * FROM highlights WHERE id = $1', [highlightId]);
      const row = r.rows[0];
      if (!row) return null;
      const comments = parseJson(row.comments_json, []);
      comments.push(comment);
      await query('UPDATE highlights SET comments_json = $1 WHERE id = $2', [JSON.stringify(comments), highlightId]);
      return comments;
    },

    async deleteHighlightComment(highlightId, commentId, actorId, isAdmin = false) {
      const r = await query('SELECT * FROM highlights WHERE id = $1', [highlightId]);
      const row = r.rows[0];
      if (!row) return { status: 'not_found' };
      const comments = parseJson(row.comments_json, []);
      const target = comments.find((c) => c && c.id === commentId);
      if (!target) return { status: 'not_found' };
      if (!isAdmin && row.user_id !== actorId && target.authorId !== actorId) return { status: 'forbidden' };
      const next = comments.filter((c) => c && c.id !== commentId);
      await query('UPDATE highlights SET comments_json = $1 WHERE id = $2', [JSON.stringify(next), highlightId]);
      return { status: 'ok', comments: next };
    },

    async getNotifications(userId, limit = 30) {
      const r = await query('SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_ts DESC LIMIT $2', [userId, limit]);
      return r.rows.map((n) => ({
        id: n.id,
        userId: n.user_id,
        fromId: n.from_id,
        type: n.type,
        text: n.text,
        time: n.time_label,
        createdAt: Number(n.created_ts || 0) || null,
        created_at: n.created_ts ? new Date(Number(n.created_ts)).toISOString() : null,
        read: Boolean(n.read)
      }));
    },

    async markNotificationsRead(userId) {
      await query('UPDATE notifications SET read = 1 WHERE user_id = $1', [userId]);
    },

    async getDmFile(filename) {
      const result = await query('SELECT mime_type, data FROM media_blobs WHERE filename = $1', [filename]);
      return result.rows[0];
    },
    async sendDm(dmKey, fromId, text, timeLabel, file) {
      if (file) return query(
        `WITH stored AS (
           INSERT INTO media_blobs (filename, mime_type, data, size_bytes, created_ts)
           VALUES ($6,$7,$8,$9,$5) RETURNING filename
         ) INSERT INTO dms (dm_key, from_id, text, time_label, created_ts)
           SELECT $1,$2,$3,$4,$5 FROM stored`,
        [dmKey, fromId, text, timeLabel || 'Just now', Date.now(), file.key, file.mimetype, file.buffer, file.buffer.length]
      );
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
      const { DEFAULT_KNOWLEDGE_VAULT } = require('../agent/spiciBot');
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
      const cappedMessages = Array.isArray(messages) ? messages.slice(-60) : [];
      await query(
        `INSERT INTO agent_sessions (id, user_id, title, messages_json, model_mode, updated_label, created_ts, updated_ts)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, messages_json = EXCLUDED.messages_json, model_mode = EXCLUDED.model_mode, updated_label = EXCLUDED.updated_label, updated_ts = EXCLUDED.updated_ts`,
        [id, userId, title || 'New Chat', JSON.stringify(cappedMessages), modelMode, updatedLabel, createdTs, now]
      );
      await query(
        `DELETE FROM agent_sessions
         WHERE user_id = $1
           AND id NOT IN (SELECT id FROM agent_sessions WHERE user_id = $1 ORDER BY updated_ts DESC LIMIT 5)`,
        [userId]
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

    async getAgentBots(userId) {
      const r = await query('SELECT * FROM agent_bots WHERE user_id = $1 ORDER BY is_default DESC, created_ts ASC', [userId]);
      return r.rows.map((b) => ({
        id: b.id,
        userId: b.user_id,
        slug: b.slug,
        name: b.name,
        roleTitle: b.role_title,
        systemPrompt: b.system_prompt,
        allowedTools: parseJson(b.allowed_tools, []),
        isDefault: Boolean(b.is_default),
        enabled: Boolean(b.enabled),
        createdTs: Number(b.created_ts || 0),
        updatedTs: Number(b.updated_ts || 0)
      }));
    },

    async upsertAgentBot({ id, userId, slug, name, roleTitle = 'Specialist', systemPrompt = '', allowedTools = [], isDefault = false, enabled = true }) {
      const now = Date.now();
      const ex = await query('SELECT created_ts FROM agent_bots WHERE id = $1 AND user_id = $2 LIMIT 1', [id, userId]);
      const createdTs = ex.rows[0] ? Number(ex.rows[0].created_ts) : now;
      await query(
        `INSERT INTO agent_bots (id, user_id, slug, name, role_title, system_prompt, allowed_tools, is_default, enabled, created_ts, updated_ts)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (id) DO UPDATE SET slug = EXCLUDED.slug, name = EXCLUDED.name, role_title = EXCLUDED.role_title, system_prompt = EXCLUDED.system_prompt, allowed_tools = EXCLUDED.allowed_tools, enabled = EXCLUDED.enabled, updated_ts = EXCLUDED.updated_ts`,
        [id, userId, slug, name, roleTitle, systemPrompt, JSON.stringify(allowedTools || []), isDefault ? 1 : 0, enabled ? 1 : 0, createdTs, now]
      );
      return this.getAgentBots(userId);
    },

    async deleteAgentBot(id, userId) {
      await query('DELETE FROM agent_bots WHERE id = $1 AND user_id = $2 AND is_default = 0', [id, userId]);
      return true;
    },

    async getAgentSkills(userId) {
      const r = await query('SELECT * FROM agent_skills WHERE user_id = $1 ORDER BY built_in DESC, created_ts ASC', [userId]);
      return r.rows.map((s) => ({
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
        createdTs: Number(s.created_ts || 0),
        updatedTs: Number(s.updated_ts || 0)
      }));
    },

    async upsertAgentSkill({ id, userId, slug, name, category = 'Personal', triggerCmd = '', instructions = '', requireApproval = false, builtIn = false, enabled = true }) {
      const now = Date.now();
      const ex = await query('SELECT created_ts FROM agent_skills WHERE id = $1 AND user_id = $2 LIMIT 1', [id, userId]);
      const createdTs = ex.rows[0] ? Number(ex.rows[0].created_ts) : now;
      await query(
        `INSERT INTO agent_skills (id, user_id, slug, name, category, trigger_cmd, instructions, require_approval, built_in, enabled, created_ts, updated_ts)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (id) DO UPDATE SET slug = EXCLUDED.slug, name = EXCLUDED.name, category = EXCLUDED.category, trigger_cmd = EXCLUDED.trigger_cmd, instructions = EXCLUDED.instructions, require_approval = EXCLUDED.require_approval, enabled = EXCLUDED.enabled, updated_ts = EXCLUDED.updated_ts`,
        [id, userId, slug, name, category, triggerCmd, instructions, requireApproval ? 1 : 0, builtIn ? 1 : 0, enabled ? 1 : 0, createdTs, now]
      );
      return this.getAgentSkills(userId);
    },

    async deleteAgentSkill(id, userId) {
      await query('DELETE FROM agent_skills WHERE id = $1 AND user_id = $2 AND built_in = 0', [id, userId]);
      return true;
    },

    async getAgentRoutines(userId) {
      const r = await query('SELECT * FROM agent_routines WHERE user_id = $1 ORDER BY created_ts ASC', [userId]);
      return r.rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        title: row.title,
        category: row.category,
        scheduleType: row.schedule_type,
        scheduleExpr: row.schedule_expr,
        intervalMinutes: Number(row.interval_minutes || 1440),
        prompt: row.prompt,
        botId: row.bot_id || 'coordinator',
        skillSlug: row.skill_slug || '',
        enabled: Boolean(row.enabled),
        nextRunTs: Number(row.next_run_ts || 0),
        lastRunTs: Number(row.last_run_ts || 0),
        lastStatus: row.last_status || 'idle',
        lastOutput: row.last_output || '',
        createdTs: Number(row.created_ts || 0),
        updatedTs: Number(row.updated_ts || 0)
      }));
    },

    async getDueRoutines(nowTs = Date.now()) {
      const r = await query('SELECT * FROM agent_routines WHERE enabled = 1 AND next_run_ts > 0 AND next_run_ts <= $1 ORDER BY next_run_ts ASC LIMIT 10', [nowTs]);
      return r.rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        title: row.title,
        category: row.category,
        scheduleType: row.schedule_type,
        scheduleExpr: row.schedule_expr,
        intervalMinutes: Number(row.interval_minutes || 1440),
        prompt: row.prompt,
        botId: row.bot_id || 'coordinator',
        skillSlug: row.skill_slug || '',
        enabled: Boolean(row.enabled),
        nextRunTs: Number(row.next_run_ts || 0),
        lastRunTs: Number(row.last_run_ts || 0)
      }));
    },

    async upsertAgentRoutine({ id, userId, title, category = 'Research', scheduleType = 'daily', scheduleExpr = 'Daily 08:00', intervalMinutes = 1440, prompt, botId = 'coordinator', skillSlug = '', enabled = true, nextRunTs = 0, lastRunTs = 0, lastStatus = 'idle', lastOutput = '' }) {
      const now = Date.now();
      const ex = await query('SELECT created_ts FROM agent_routines WHERE id = $1 AND user_id = $2 LIMIT 1', [id, userId]);
      const createdTs = ex.rows[0] ? Number(ex.rows[0].created_ts) : now;
      await query(
        `INSERT INTO agent_routines (id, user_id, title, category, schedule_type, schedule_expr, interval_minutes, prompt, bot_id, skill_slug, enabled, next_run_ts, last_run_ts, last_status, last_output, created_ts, updated_ts)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
         ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, category = EXCLUDED.category, schedule_type = EXCLUDED.schedule_type, schedule_expr = EXCLUDED.schedule_expr, interval_minutes = EXCLUDED.interval_minutes, prompt = EXCLUDED.prompt, bot_id = EXCLUDED.bot_id, skill_slug = EXCLUDED.skill_slug, enabled = EXCLUDED.enabled, next_run_ts = EXCLUDED.next_run_ts, last_run_ts = EXCLUDED.last_run_ts, last_status = EXCLUDED.last_status, last_output = EXCLUDED.last_output, updated_ts = EXCLUDED.updated_ts`,
        [id, userId, title, category, scheduleType, scheduleExpr, Number(intervalMinutes || 1440), prompt, botId, skillSlug, enabled ? 1 : 0, nextRunTs, lastRunTs, lastStatus, lastOutput, createdTs, now]
      );
      return this.getAgentRoutines(userId);
    },

    async updateRoutineRunState({ id, userId, nextRunTs, lastRunTs, lastStatus, lastOutput }) {
      await query(
        'UPDATE agent_routines SET next_run_ts = $1, last_run_ts = $2, last_status = $3, last_output = $4, updated_ts = $5 WHERE id = $6 AND user_id = $7',
        [nextRunTs, lastRunTs, lastStatus, String(lastOutput || '').slice(0, 4000), Date.now(), id, userId]
      );
      return true;
    },

    async deleteAgentRoutine(id, userId) {
      await query('DELETE FROM agent_routines WHERE id = $1 AND user_id = $2', [id, userId]);
      await query('DELETE FROM agent_routine_runs WHERE routine_id = $1 AND user_id = $2', [id, userId]);
      return true;
    },

    async addRoutineRun({ id, routineId, userId, status = 'running', summary = '', outputText = '', sessionId = '', startedTs = Date.now(), finishedTs = 0 }) {
      await query(
        `INSERT INTO agent_routine_runs (id, routine_id, user_id, status, summary, output_text, session_id, started_ts, finished_ts)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, summary = EXCLUDED.summary, output_text = EXCLUDED.output_text, session_id = EXCLUDED.session_id, finished_ts = EXCLUDED.finished_ts`,
        [id, routineId, userId, status, summary, outputText, sessionId, startedTs, finishedTs]
      );
      return true;
    },

    async getRoutineRuns(userId, routineId = null) {
      const r = routineId
        ? await query('SELECT * FROM agent_routine_runs WHERE user_id = $1 AND routine_id = $2 ORDER BY started_ts DESC LIMIT 25', [userId, routineId])
        : await query('SELECT * FROM agent_routine_runs WHERE user_id = $1 ORDER BY started_ts DESC LIMIT 30', [userId]);
      return r.rows.map((row) => ({
        id: row.id,
        routineId: row.routine_id,
        status: row.status,
        summary: row.summary,
        outputText: row.output_text,
        sessionId: row.session_id,
        startedTs: Number(row.started_ts || 0),
        finishedTs: Number(row.finished_ts || 0)
      }));
    },

    async getWorkspaceFiles(userId) {
      const r = await query('SELECT * FROM agent_workspace_files WHERE user_id = $1 ORDER BY updated_ts DESC LIMIT 100', [userId]);
      return r.rows.map((f) => ({
        id: f.id,
        projectId: f.project_id || '',
        filePath: f.file_path,
        mimeType: f.mime_type || 'text/markdown',
        sizeBytes: Number(f.size_bytes || 0),
        summary: f.summary || '',
        updatedByBot: f.updated_by_bot || 'coordinator',
        updatedTs: Number(f.updated_ts || 0)
      }));
    },

    async upsertWorkspaceFile({ id, userId, projectId = '', filePath, mimeType = 'text/markdown', sizeBytes = 0, summary = '', updatedByBot = 'coordinator' }) {
      const now = Date.now();
      await query(
        `INSERT INTO agent_workspace_files (id, user_id, project_id, file_path, mime_type, size_bytes, summary, updated_by_bot, updated_ts)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (user_id, file_path) DO UPDATE SET project_id = EXCLUDED.project_id, mime_type = EXCLUDED.mime_type, size_bytes = EXCLUDED.size_bytes, summary = EXCLUDED.summary, updated_by_bot = EXCLUDED.updated_by_bot, updated_ts = EXCLUDED.updated_ts`,
        [id, userId, projectId, filePath, mimeType, sizeBytes, summary, updatedByBot, now]
      );
      return this.getWorkspaceFiles(userId);
    },

    async deleteWorkspaceFile(userId, filePath) {
      await query('DELETE FROM agent_workspace_files WHERE user_id = $1 AND file_path = $2', [userId, filePath]);
      return true;
    },

    async getAgentConnectors(userId) {
      const r = await query('SELECT * FROM agent_connectors WHERE user_id = $1 ORDER BY updated_ts DESC', [userId]);
      return r.rows.map((c) => ({
        id: c.id,
        connectorId: c.connector_id,
        name: c.name,
        kind: c.kind || 'app',
        category: c.category || 'Productivity',
        endpointUrl: c.endpoint_url || '',
        authHeader: c.auth_header || '',
        config: parseJson(c.config_json, {}),
        enabled: Boolean(c.enabled),
        updatedTs: Number(c.updated_ts || 0)
      }));
    },

    async upsertAgentConnector({ id, userId, connectorId, name, kind = 'app', category = 'Productivity', endpointUrl = '', authHeader = '', config = {}, enabled = true }) {
      const now = Date.now();
      await query(
        `INSERT INTO agent_connectors (id, user_id, connector_id, name, kind, category, endpoint_url, auth_header, config_json, enabled, updated_ts)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (user_id, connector_id) DO UPDATE SET name = EXCLUDED.name, kind = EXCLUDED.kind, category = EXCLUDED.category, endpoint_url = EXCLUDED.endpoint_url, auth_header = EXCLUDED.auth_header, config_json = EXCLUDED.config_json, enabled = EXCLUDED.enabled, updated_ts = EXCLUDED.updated_ts`,
        [id, userId, connectorId, name, kind, category, endpointUrl, authHeader, JSON.stringify(config || {}), enabled ? 1 : 0, now]
      );
      return this.getAgentConnectors(userId);
    },

    async deleteAgentConnector(userId, connectorId) {
      await query('DELETE FROM agent_connectors WHERE user_id = $1 AND connector_id = $2', [userId, connectorId]);
      return true;
    },

    async getAgentApprovals(userId) {
      const r = await query('SELECT * FROM agent_approvals WHERE user_id = $1 ORDER BY created_ts DESC LIMIT 40', [userId]);
      return r.rows.map((a) => ({
        id: a.id,
        sessionId: a.session_id || '',
        botId: a.bot_id || 'coordinator',
        actionType: a.action_type,
        title: a.title,
        payload: parseJson(a.payload_json, {}),
        status: a.status,
        decisionNote: a.decision_note || '',
        createdTs: Number(a.created_ts || 0),
        decidedTs: Number(a.decided_ts || 0)
      }));
    },

    async getAgentApprovalById(id, userId) {
      const r = await query('SELECT * FROM agent_approvals WHERE id = $1 AND user_id = $2 LIMIT 1', [id, userId]);
      const a = r.rows[0];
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
        createdTs: Number(a.created_ts || 0),
        decidedTs: Number(a.decided_ts || 0)
      };
    },

    async createAgentApproval({ id, userId, sessionId = '', botId = 'coordinator', actionType, title, payload = {} }) {
      const now = Date.now();
      await query(
        `INSERT INTO agent_approvals (id, user_id, session_id, bot_id, action_type, title, payload_json, status, created_ts, decided_ts)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'pending',$8,0)`,
        [id, userId, sessionId, botId, actionType, title, JSON.stringify(payload || {}), now]
      );
      return this.getAgentApprovalById(id, userId);
    },

    async updateAgentApprovalStatus({ id, userId, status, decisionNote = '' }) {
      await query(
        'UPDATE agent_approvals SET status = $1, decision_note = $2, decided_ts = $3 WHERE id = $4 AND user_id = $5',
        [status, decisionNote, Date.now(), id, userId]
      );
      return this.getAgentApprovalById(id, userId);
    },

    async getR2Quota() {
      await query(
        'INSERT INTO r2_storage_quota (id, total_bytes, alert_sent) VALUES (1, 0, FALSE) ON CONFLICT (id) DO NOTHING'
      );
      const r = await query('SELECT total_bytes, alert_sent FROM r2_storage_quota WHERE id = 1 LIMIT 1');
      const row = r.rows[0] || {};
      return {
        totalBytes: Number(row.total_bytes || 0),
        alertSent: Boolean(row.alert_sent)
      };
    },

    async markR2AlertSentIfNeeded() {
      const r = await query(
        'UPDATE r2_storage_quota SET alert_sent = TRUE WHERE id = 1 AND alert_sent = FALSE RETURNING id'
      );
      return r.rowCount > 0;
    },

    async incrementR2Bytes(bytes) {
      const delta = Math.max(0, Number(bytes || 0));
      if (!delta) return;
      await query('UPDATE r2_storage_quota SET total_bytes = total_bytes + $1 WHERE id = 1', [delta]);
    },

    async decrementR2Bytes(bytes) {
      const delta = Math.max(0, Number(bytes || 0));
      if (!delta) return;
      await query('UPDATE r2_storage_quota SET total_bytes = GREATEST(0, total_bytes - $1) WHERE id = 1', [delta]);
    },

    async cleanupDeletedR2Media(urls = []) {
      if (!r2.isConfigured()) return;
      let freed = 0;
      for (const url of urls) {
        if (!url) continue;
        try {
          freed += await r2.deleteByUrl(url);
        } catch (err) {
          console.warn('[R2] Failed to delete media object:', err.message);
        }
      }
      if (freed > 0) {
        await this.decrementR2Bytes(freed).catch(() => {});
      }
    },

    async saveMediaBlob({ filename, mimeType, buffer }) {
      const cleanName = String(filename || '').split(/[\\/]/).pop();
      if (!cleanName || !Buffer.isBuffer(buffer)) return false;
      await query(
        `INSERT INTO media_blobs (filename, mime_type, data, size_bytes, created_ts)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (filename) DO UPDATE SET mime_type = EXCLUDED.mime_type, data = EXCLUDED.data, size_bytes = EXCLUDED.size_bytes`,
        [cleanName, String(mimeType || 'application/octet-stream'), buffer, buffer.length, Date.now()]
      );
      return true;
    },

    async getMediaBlob(filename) {
      const cleanName = String(filename || '').split(/[\\/]/).pop();
      if (!cleanName) return null;
      const r = await query('SELECT filename, mime_type, data, size_bytes FROM media_blobs WHERE filename = $1 LIMIT 1', [cleanName]);
      const row = r.rows[0];
      if (!row || !row.data) return null;
      return {
        filename: row.filename,
        mimeType: row.mime_type || 'application/octet-stream',
        buffer: Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data),
        sizeBytes: Number(row.size_bytes || row.data.length || 0)
      };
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

    async markEmailVerified(uuid) {
      await query(
        "UPDATE users SET verified = 1, email_verified = TRUE, email_verified_at = NOW(), updated_at = TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') WHERE uuid = $1",
        [uuid]
      );
      return this.findByUuid(uuid);
    },

    async getUserPreferences(userId) {
      const r = await query('SELECT * FROM user_preferences WHERE user_id = $1 LIMIT 1', [userId]);
      if (!r.rows[0]) {
        return { userId, theme: 'dark', language: 'en', voiceEnabled: true, emailNotifications: true, prefs: {} };
      }
      const row = r.rows[0];
      return {
        userId: row.user_id,
        theme: row.theme || 'dark',
        language: row.language || 'en',
        voiceEnabled: row.voice_enabled !== false,
        emailNotifications: row.email_notifications !== false,
        prefs: parseJson(row.prefs_json, {}),
        updatedTs: Number(row.updated_ts || 0)
      };
    },

    async updateUserPreferences(userId, { theme, language, voiceEnabled, emailNotifications, prefs } = {}) {
      const existing = await this.getUserPreferences(userId);
      const now = Date.now();
      const nextTheme = theme !== undefined ? String(theme).slice(0, 32) : existing.theme;
      const nextLang = language !== undefined ? String(language).slice(0, 16) : existing.language;
      const nextVoice = voiceEnabled !== undefined ? Boolean(voiceEnabled) : existing.voiceEnabled;
      const nextEmailNotif = emailNotifications !== undefined ? Boolean(emailNotifications) : existing.emailNotifications;
      const nextPrefs = prefs !== undefined && typeof prefs === 'object' ? prefs : existing.prefs;
      await query(
        `INSERT INTO user_preferences (user_id, theme, language, voice_enabled, email_notifications, prefs_json, updated_ts)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (user_id) DO UPDATE SET
           theme = EXCLUDED.theme,
           language = EXCLUDED.language,
           voice_enabled = EXCLUDED.voice_enabled,
           email_notifications = EXCLUDED.email_notifications,
           prefs_json = EXCLUDED.prefs_json,
           updated_ts = EXCLUDED.updated_ts`,
        [userId, nextTheme, nextLang, nextVoice, nextEmailNotif, JSON.stringify(nextPrefs), now]
      );
      return this.getUserPreferences(userId);
    },

    async saveFeedback({ id, userId = null, category = 'general', rating = null, message, pageUrl = '' }) {
      const now = Date.now();
      await query(
        `INSERT INTO feedback (id, user_id, category, rating, message, page_url, status, created_ts)
         VALUES ($1, $2, $3, $4, $5, $6, 'open', $7)`,
        [id, userId || null, String(category || 'general').slice(0, 48), rating ?? null, message, String(pageUrl || '').slice(0, 256), now]
      );
      return { id, userId, category, rating, message, pageUrl, status: 'open', createdTs: now };
    },

    async listFeedback(limit = 50) {
      return (await query('SELECT * FROM feedback ORDER BY created_ts DESC LIMIT $1', [Math.min(200, Number(limit) || 50)])).rows;
    },

    async logAgentAction({ id, userId, sessionId = '', botId = 'coordinator', action, status = 'ok', detail = {} }) {
      await query(
        `INSERT INTO agent_logs (id, user_id, session_id, bot_id, action, status, detail_json, created_ts)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [id, userId, sessionId, botId, action, status, JSON.stringify(detail || {}), Date.now()]
      );
    },

    async listAgentLogs(userId, limit = 50) {
      if (!userId) return [];
      const rows = (await query(
        `SELECT id, user_id, session_id, bot_id, action, status, detail_json, created_ts
         FROM agent_logs
         WHERE user_id = $1
         ORDER BY created_ts DESC
         LIMIT $2`,
        [userId, Math.min(200, Math.max(1, Number(limit) || 50))]
      )).rows;
      return rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        sessionId: r.session_id || '',
        botId: r.bot_id || 'coordinator',
        action: r.action,
        status: r.status || 'ok',
        detail: parseJson(r.detail_json, {}),
        createdTs: Number(r.created_ts || 0)
      }));
    },

    async recordUsage({ id, userId, resourceType, units = 1, tokensIn = 0, tokensOut = 0, bytesUsed = 0, meta = {} }) {
      await query(
        `INSERT INTO usage_records (id, user_id, resource_type, units, tokens_in, tokens_out, bytes_used, meta_json, created_ts)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [id, userId, resourceType, units, tokensIn, tokensOut, bytesUsed, JSON.stringify(meta || {}), Date.now()]
      );
    },

    async saveUserDocument({ id, userId, title, filename, mimeType, sizeBytes, storageKey, storageUrl, contentText, chunks = [] }) {
      const now = Date.now();
      await withTx(async (client) => {
        await client.query(
          `INSERT INTO documents (id, user_id, title, filename, mime_type, size_bytes, storage_key, storage_url, content_text, created_ts, updated_ts)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)`,
          [id, userId, title, filename, mimeType, Number(sizeBytes || 0), storageKey || '', storageUrl || '', contentText || '', now]
        );
        for (let i = 0; i < chunks.length; i++) {
          const ch = chunks[i];
          await client.query(
            `INSERT INTO document_chunks (id, document_id, user_id, chunk_index, section, content, created_ts)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [`${id}_c${i}`, id, userId, i, String(ch.section || `Section ${i + 1}`), String(ch.content || ''), now]
          );
        }
      });
      return { id, userId, title, filename, mimeType, sizeBytes: Number(sizeBytes || 0), storageKey, storageUrl, chunkCount: chunks.length, createdTs: now };
    },

    async listUserDocuments(userId) {
      const r = await query(
        `SELECT d.id, d.user_id, d.title, d.filename, d.mime_type, d.size_bytes, d.storage_key, d.storage_url, d.created_ts, d.updated_ts,
                (SELECT COUNT(*)::int FROM document_chunks c WHERE c.document_id = d.id AND c.user_id = d.user_id) AS chunk_count
         FROM documents d
         WHERE d.user_id = $1
         ORDER BY d.created_ts DESC`,
        [userId]
      );
      return r.rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        title: row.title,
        filename: row.filename,
        mimeType: row.mime_type,
        sizeBytes: Number(row.size_bytes || 0),
        storageKey: row.storage_key || '',
        storageUrl: row.storage_url || '',
        chunkCount: Number(row.chunk_count || 0),
        createdTs: Number(row.created_ts || 0),
        updatedTs: Number(row.updated_ts || 0)
      }));
    },

    async getUserDocument(id, userId) {
      const r = await query('SELECT * FROM documents WHERE id = $1 AND user_id = $2 LIMIT 1', [id, userId]);
      return r.rows[0] || null;
    },

    async deleteUserDocument(id, userId) {
      const r = await query('DELETE FROM documents WHERE id = $1 AND user_id = $2 RETURNING id, storage_url, storage_key, size_bytes', [id, userId]);
      return r.rows[0] || null;
    },

    async searchUserDocumentChunks(userId, tokens = [], limit = 6) {
      const rows = (await query(
        `SELECT c.id, c.document_id, c.chunk_index, c.section, c.content, d.filename, d.title
         FROM document_chunks c
         JOIN documents d ON d.id = c.document_id AND d.user_id = c.user_id
         WHERE c.user_id = $1
         ORDER BY c.created_ts DESC, c.chunk_index ASC
         LIMIT 250`,
        [userId]
      )).rows;
      if (!rows.length) return [];
      const cleanTokens = (Array.isArray(tokens) ? tokens : []).map((t) => String(t || '').toLowerCase()).filter(Boolean);
      const scored = rows.map((row) => {
        const hay = `${row.filename} ${row.title} ${row.section} ${row.content}`.toLowerCase();
        let score = 0;
        for (const tok of cleanTokens) {
          if (hay.includes(tok)) score += 2;
        }
        return {
          id: row.id,
          documentId: row.document_id,
          filename: row.filename || row.title,
          title: row.title,
          chunkIndex: Number(row.chunk_index || 0),
          section: row.section || `Section ${Number(row.chunk_index || 0) + 1}`,
          content: row.content,
          score
        };
      });
      scored.sort((a, b) => b.score - a.score || a.chunkIndex - b.chunkIndex);
      const matched = scored.filter((s) => s.score > 0);
      return (matched.length ? matched : scored).slice(0, limit);
    },

    async getOrCreateUserSubscription(userId) {
      const now = Date.now();
      let r = await query('SELECT * FROM user_subscriptions WHERE user_id = $1 LIMIT 1', [userId]);
      if (!r.rows[0]) {
        await query(
          `INSERT INTO user_subscriptions (user_id, plan_id, status, cancel_at_period_end, started_at, expires_at, updated_at)
           VALUES ($1, 'free', 'active', FALSE, $2, NULL, $2)
           ON CONFLICT (user_id) DO NOTHING`,
          [userId, now]
        );
        r = await query('SELECT * FROM user_subscriptions WHERE user_id = $1 LIMIT 1', [userId]);
      }
      let row = r.rows[0];
      if (row && row.plan_id !== 'free' && row.expires_at && Number(row.expires_at) <= now) {
        await query(
          `UPDATE user_subscriptions
           SET plan_id = 'free', status = 'active', cancel_at_period_end = FALSE, expires_at = NULL, updated_at = $2
           WHERE user_id = $1`,
          [userId, now]
        );
        row = (await query('SELECT * FROM user_subscriptions WHERE user_id = $1 LIMIT 1', [userId])).rows[0];
      }
      const plan = getPlanById(row ? row.plan_id : 'free');
      return {
        userId,
        planId: plan.id,
        planName: plan.name,
        status: row ? row.status : 'active',
        cancelAtPeriodEnd: Boolean(row && row.cancel_at_period_end),
        startedAt: Number(row?.started_at || now),
        expiresAt: row?.expires_at ? Number(row.expires_at) : null,
        updatedAt: Number(row?.updated_at || now),
        plan
      };
    },

    async getUsageCounter(userId, periodKey = new Date().toISOString().slice(0, 7)) {
      const now = Date.now();
      await query(
        `INSERT INTO usage_counters (user_id, period_key, updated_at)
         VALUES ($1, $2, $3) ON CONFLICT (user_id, period_key) DO NOTHING`,
        [userId, periodKey, now]
      );
      const r = await query('SELECT * FROM usage_counters WHERE user_id = $1 AND period_key = $2 LIMIT 1', [userId, periodKey]);
      const row = r.rows[0] || {};
      return {
        periodKey,
        textRequests: Number(row.text_requests || 0),
        voiceSeconds: Number(row.voice_seconds || 0),
        documentUploads: Number(row.document_uploads || 0),
        tokensIn: Number(row.tokens_in || 0),
        tokensOut: Number(row.tokens_out || 0),
        estimatedCostUsd: Number(row.estimated_cost_usd || 0)
      };
    },

    async checkAndConsumeQuota(userId, kind, amount = 1) {
      const sub = await this.getOrCreateUserSubscription(userId);
      const periodKey = new Date().toISOString().slice(0, 7);
      const usage = await this.getUsageCounter(userId, periodKey);
      const quotas = sub.plan.quotas;
      const now = Date.now();

      if (kind === 'text') {
        const limit = quotas.textRequestsPerMonth;
        if (usage.textRequests + amount > limit) {
          return { allowed: false, kind, plan: sub.plan, used: usage.textRequests, limit };
        }
        await query('UPDATE usage_counters SET text_requests = text_requests + $1, updated_at = $2 WHERE user_id = $3 AND period_key = $4', [amount, now, userId, periodKey]);
        return { allowed: true, kind, plan: sub.plan, used: usage.textRequests + amount, limit };
      }
      if (kind === 'voice') {
        const limitSeconds = quotas.voiceMinutesPerMonth * 60;
        if (usage.voiceSeconds + amount > limitSeconds) {
          return { allowed: false, kind, plan: sub.plan, used: Math.ceil(usage.voiceSeconds / 60), limit: quotas.voiceMinutesPerMonth };
        }
        await query('UPDATE usage_counters SET voice_seconds = voice_seconds + $1, updated_at = $2 WHERE user_id = $3 AND period_key = $4', [amount, now, userId, periodKey]);
        return { allowed: true, kind, plan: sub.plan, used: Math.ceil((usage.voiceSeconds + amount) / 60), limit: quotas.voiceMinutesPerMonth };
      }
      if (kind === 'document') {
        const limit = quotas.documentUploadsPerMonth;
        if (usage.documentUploads + amount > limit) {
          return { allowed: false, kind, plan: sub.plan, used: usage.documentUploads, limit };
        }
        await query('UPDATE usage_counters SET document_uploads = document_uploads + $1, updated_at = $2 WHERE user_id = $3 AND period_key = $4', [amount, now, userId, periodKey]);
        return { allowed: true, kind, plan: sub.plan, used: usage.documentUploads + amount, limit };
      }
      return { allowed: true, kind, plan: sub.plan, used: 0, limit: 0 };
    },

    async recordTelemetry({ userId = null, eventType = 'ai_request', planId = 'free', status = 'ok', tokensIn = 0, tokensOut = 0, estimatedCostUsd = 0, meta = {} }) {
      const now = Date.now();
      const id = `tel-${now}-${Math.floor(Math.random() * 10000)}`;
      await query(
        `INSERT INTO telemetry_events (id, user_id, event_type, plan_id, status, tokens_in, tokens_out, estimated_cost_usd, meta_json, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [id, userId || null, eventType, planId, status, Number(tokensIn || 0), Number(tokensOut || 0), Number(estimatedCostUsd || 0), JSON.stringify(meta || {}), now]
      );
      if (userId) {
        const periodKey = new Date().toISOString().slice(0, 7);
        await this.getUsageCounter(userId, periodKey);
        await query(
          `UPDATE usage_counters
           SET tokens_in = tokens_in + $1, tokens_out = tokens_out + $2, estimated_cost_usd = estimated_cost_usd + $3, updated_at = $4
           WHERE user_id = $5 AND period_key = $6`,
          [Number(tokensIn || 0), Number(tokensOut || 0), Number(estimatedCostUsd || 0), now, userId, periodKey]
        );
      }
    },

    async createBillingOrder({ id, userId, planId, packId = null, seats = 1, billingCycle = 'monthly', amountInr, durationDays, upiIntentUrl }) {
      const now = Date.now();
      await query(
        `INSERT INTO billing_orders (id, user_id, plan_id, pack_id, seats, billing_cycle, amount_inr, duration_days, status, upi_intent_url, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', $9, $10, $10)`,
        [id, userId, planId, packId || null, Math.max(1, Number(seats || 1)), billingCycle || 'monthly', Number(amountInr), Number(durationDays), upiIntentUrl || '', now]
      );
      return (await query('SELECT * FROM billing_orders WHERE id = $1 LIMIT 1', [id])).rows[0];
    },

    async seedOwnerPlan() {
      return seedOwnerPlan({ isCloud: true, query });
    },

    async getActiveUserAddOns(userId) {
      const nowIso = new Date().toISOString();
      const r = await query(
        `SELECT * FROM user_addons
         WHERE user_id = $1
           AND (expires_at IS NULL OR expires_at > $2::timestamptz)
           AND (remaining_images > 0 OR remaining_voice_minutes > 0)
         ORDER BY COALESCE(expires_at, '9999-12-31T23:59:59.999Z'::timestamptz) ASC`,
        [userId, nowIso]
      );
      return r.rows;
    },

    async getBucketUsage(userId) {
      const now = new Date();
      const hour5h = Math.floor(now.getUTCHours() / 5) * 5;
      const key5h = `${now.toISOString().slice(0, 10)}T${String(hour5h).padStart(2, '0')}`;
      const keyDay = now.toISOString().slice(0, 10);
      const keyMonth = now.toISOString().slice(0, 7);

      const [r5h, rDay, rMonth] = await Promise.all([
        query("SELECT chats FROM usage_buckets WHERE user_id = $1 AND bucket_type = '5h' AND bucket_key = $2 LIMIT 1", [userId, key5h]),
        query("SELECT chats, dual_analysis, voice_minutes, spici_replies FROM usage_buckets WHERE user_id = $1 AND bucket_type = 'day' AND bucket_key = $2 LIMIT 1", [userId, keyDay]),
        query("SELECT images FROM usage_buckets WHERE user_id = $1 AND bucket_type = 'month' AND bucket_key = $2 LIMIT 1", [userId, keyMonth])
      ]);

      return {
        keys: { key5h, keyDay, keyMonth },
        chats5h: Number(r5h.rows[0]?.chats || 0),
        chatsDay: Number(rDay.rows[0]?.chats || 0),
        dualAnalysisDay: Number(rDay.rows[0]?.dual_analysis || 0),
        voiceMinutesDay: Number(rDay.rows[0]?.voice_minutes || 0),
        spiciRepliesDay: Number(rDay.rows[0]?.spici_replies || 0),
        imagesMonth: Number(rMonth.rows[0]?.images || 0)
      };
    },

    async incrementUsageBucket(userId, capability, amount = 1) {
      const now = new Date();
      const nowMs = now.getTime();
      const amt = Math.max(1, Number(amount || 1));
      const hour5h = Math.floor(now.getUTCHours() / 5) * 5;
      const key5h = `${now.toISOString().slice(0, 10)}T${String(hour5h).padStart(2, '0')}`;
      const keyDay = now.toISOString().slice(0, 10);
      const keyMonth = now.toISOString().slice(0, 7);

      if (capability === 'chat') {
        await query(`INSERT INTO usage_buckets (user_id, bucket_type, bucket_key, chats, updated_at) VALUES ($1, '5h', $2, $3, $4) ON CONFLICT (user_id, bucket_type, bucket_key) DO UPDATE SET chats = usage_buckets.chats + EXCLUDED.chats, updated_at = EXCLUDED.updated_at`, [userId, key5h, amt, nowMs]);
        await query(`INSERT INTO usage_buckets (user_id, bucket_type, bucket_key, chats, updated_at) VALUES ($1, 'day', $2, $3, $4) ON CONFLICT (user_id, bucket_type, bucket_key) DO UPDATE SET chats = usage_buckets.chats + EXCLUDED.chats, updated_at = EXCLUDED.updated_at`, [userId, keyDay, amt, nowMs]);
      } else if (capability === 'dual_analysis') {
        await query(`INSERT INTO usage_buckets (user_id, bucket_type, bucket_key, dual_analysis, updated_at) VALUES ($1, 'day', $2, $3, $4) ON CONFLICT (user_id, bucket_type, bucket_key) DO UPDATE SET dual_analysis = usage_buckets.dual_analysis + EXCLUDED.dual_analysis, updated_at = EXCLUDED.updated_at`, [userId, keyDay, amt, nowMs]);
      } else if (capability === 'voice') {
        await query(`INSERT INTO usage_buckets (user_id, bucket_type, bucket_key, voice_minutes, updated_at) VALUES ($1, 'day', $2, $3, $4) ON CONFLICT (user_id, bucket_type, bucket_key) DO UPDATE SET voice_minutes = usage_buckets.voice_minutes + EXCLUDED.voice_minutes, updated_at = EXCLUDED.updated_at`, [userId, keyDay, amt, nowMs]);
      } else if (capability === 'spici_reply') {
        await query(`INSERT INTO usage_buckets (user_id, bucket_type, bucket_key, spici_replies, updated_at) VALUES ($1, 'day', $2, $3, $4) ON CONFLICT (user_id, bucket_type, bucket_key) DO UPDATE SET spici_replies = usage_buckets.spici_replies + EXCLUDED.spici_replies, updated_at = EXCLUDED.updated_at`, [userId, keyDay, amt, nowMs]);
      } else if (capability === 'image') {
        await query(`INSERT INTO usage_buckets (user_id, bucket_type, bucket_key, images, updated_at) VALUES ($1, 'month', $2, $3, $4) ON CONFLICT (user_id, bucket_type, bucket_key) DO UPDATE SET images = usage_buckets.images + EXCLUDED.images, updated_at = EXCLUDED.updated_at`, [userId, keyMonth, amt, nowMs]);
      }
      return this.getBucketUsage(userId);
    },

    async consumeUserAddOn(userId, kind, amount = 1) {
      const amt = Math.max(1, Number(amount || 1));
      const col = kind === 'image' ? 'remaining_images' : 'remaining_voice_minutes';
      const nowIso = new Date().toISOString();
      const r = await query(
        `UPDATE user_addons
         SET ${col} = ${col} - $2
         WHERE id = (
           SELECT id FROM user_addons
           WHERE user_id = $1 AND ${col} >= $2 AND (expires_at IS NULL OR expires_at > $3::timestamptz)
           ORDER BY COALESCE(expires_at, '9999-12-31T23:59:59.999Z'::timestamptz) ASC
           LIMIT 1
           FOR UPDATE SKIP LOCKED
         )
         AND ${col} >= $2
         RETURNING id`,
        [userId, amt, nowIso]
      );
      return r.rows.length > 0;
    },

    async getBillingOrdersForUser(userId) {
      return (await query('SELECT * FROM billing_orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50', [userId])).rows;
    },

    async submitBillingUtr({ orderId, userId, utr }) {
      const cleanUtr = String(utr || '').trim();
      const order = (await query('SELECT * FROM billing_orders WHERE id = $1 AND user_id = $2 LIMIT 1', [orderId, userId])).rows[0];
      if (!order) return { error: 'Order not found.', statusCode: 404 };
      if (order.status === 'verified') return { error: 'This order is already verified.', statusCode: 400 };
      if (order.status === 'utr_submitted' && order.utr === cleanUtr) {
        return { order, idempotent: true };
      }
      const dup = (await query('SELECT id FROM billing_orders WHERE utr = $1 AND id != $2 LIMIT 1', [cleanUtr, orderId])).rows[0];
      if (dup) {
        return { error: 'This 12-digit UTR has already been submitted for another order.', statusCode: 409 };
      }
      const now = Date.now();
      await query(
        `UPDATE billing_orders SET utr = $1, status = 'utr_submitted', rejection_reason = '', updated_at = $2 WHERE id = $3 AND user_id = $4`,
        [cleanUtr, now, orderId, userId]
      );
      const updated = (await query('SELECT * FROM billing_orders WHERE id = $1 LIMIT 1', [orderId])).rows[0];
      return { order: updated };
    },

    async cancelUserSubscription(userId, immediate = false) {
      const sub = await this.getOrCreateUserSubscription(userId);
      const now = Date.now();
      if (immediate || sub.planId === 'free') {
        await query(
          `UPDATE user_subscriptions SET plan_id = 'free', status = 'active', cancel_at_period_end = FALSE, expires_at = NULL, updated_at = $2 WHERE user_id = $1`,
          [userId, now]
        );
      } else {
        await query(
          `UPDATE user_subscriptions SET status = 'cancelled', cancel_at_period_end = TRUE, updated_at = $2 WHERE user_id = $1`,
          [userId, now]
        );
      }
      return this.getOrCreateUserSubscription(userId);
    },

    async verifyBillingOrderAdmin({ orderId, action, reason = '', adminEmail = '', adminOverrideAmount = false }) {
      return withTx(async (client) => {
        const order = (await client.query('SELECT * FROM billing_orders WHERE id = $1 FOR UPDATE', [orderId])).rows[0];
        if (!order) return { error: 'Order not found.', statusCode: 404 };
        if (order.status !== 'pending' && order.status !== 'utr_submitted') {
          return { error: `Order is already ${order.status} and cannot be processed again.`, statusCode: 409 };
        }

        const now = Date.now();
        const nowIso = new Date(now).toISOString();
        if (action === 'approve') {
          if (!order.utr && !adminOverrideAmount) {
            return { error: 'Cannot approve an order without a submitted UTR.', statusCode: 400 };
          }
          const expectedInr = plansCfg.getExpectedPaymentAmountInr({
            planId: order.plan_id,
            packId: order.pack_id || null,
            seats: Number(order.seats || 1),
            billingCycle: order.billing_cycle || 'monthly'
          });
          if (!adminOverrideAmount && expectedInr > 0 && Number(order.amount_inr) < expectedInr) {
            return { error: `Payment amount ₹${order.amount_inr} is below expected ₹${expectedInr}.`, statusCode: 400 };
          }
          if (adminOverrideAmount && Number(order.amount_inr) !== expectedInr) {
            console.warn(`[BillingAudit] Admin ${adminEmail} approved order ${orderId} with amount override (paid ₹${order.amount_inr}, expected ₹${expectedInr})`);
          }
          if (order.pack_id) {
            const pack = plansCfg.config.addOnPacks[order.pack_id];
            if (!pack) {
              return { error: 'Booster pack not found.', statusCode: 400 };
            }
          }

          const userRow = (await client.query('SELECT * FROM users WHERE uuid = $1 LIMIT 1 FOR UPDATE', [order.user_id])).rows[0];

          if (order.pack_id) {
            const pack = plansCfg.config.addOnPacks[order.pack_id];
            await client.query(
              `UPDATE billing_orders SET status = 'verified', verified_by = $1, verified_at = $2, rejection_reason = '', updated_at = $2 WHERE id = $3`,
              [adminEmail, now, orderId]
            );
            const expIso = new Date(now + Number(pack.validDays || 90) * 86400000).toISOString();
            await client.query(
              `INSERT INTO user_addons (id, user_id, pack_id, remaining_images, remaining_voice_minutes, expires_at, payment_id, created_at)
               VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7, $8::timestamptz)`,
              [`addon-${now}-${Math.floor(Math.random() * 10000)}`, order.user_id, pack.id, Number(pack.images || 0), Number(pack.voiceMinutes || 0), expIso, order.id, nowIso]
            );
          } else {
            const isOwner = plansCfg.isOwnerUser(userRow);
            const cycleDays = Number(order.duration_days || (order.billing_cycle === 'annual' ? 365 : 30));
            const existingExpMs = userRow?.plan_expires_at
              ? (userRow.plan_expires_at instanceof Date ? userRow.plan_expires_at.getTime() : Date.parse(userRow.plan_expires_at))
              : 0;
            const currentActivePlan = (!isOwner && userRow?.plan && Number.isFinite(existingExpMs) && existingExpMs > now)
              ? plansCfg.normalizePlanId(userRow.plan)
              : 'free';
            const targetPlan = isOwner ? 'business' : plansCfg.normalizePlanId(order.plan_id);
            const orderArr = plansCfg.config.planOrder || ['free', 'plus', 'pro', 'business'];
            if (!isOwner && currentActivePlan !== 'free' && orderArr.indexOf(targetPlan) < orderArr.indexOf(currentActivePlan)) {
              return { error: `Cannot downgrade to ${targetPlan} while ${currentActivePlan} is still active.`, statusCode: 409 };
            }

            await client.query(
              `UPDATE billing_orders SET status = 'verified', verified_by = $1, verified_at = $2, rejection_reason = '', updated_at = $2 WHERE id = $3`,
              [adminEmail, now, orderId]
            );

            const baseMs = Math.max(now, Number.isFinite(existingExpMs) ? existingExpMs : 0);
            const expiresAtMs = isOwner ? null : baseMs + cycleDays * 86400000;
            const expiresAtIso = isOwner ? null : new Date(expiresAtMs).toISOString();
            const isVerifiedOrg = Boolean(isOwner || targetPlan === 'business' || userRow?.is_verified_org);
            const teamSeats = targetPlan === 'business' ? Math.max(3, Number(order.seats || userRow?.team_seats || 3)) : Number(userRow?.team_seats || 1);
            const badgeLabel = isOwner
              ? (plansCfg.config.ownerOverride?.agentBadgeLabel || 'Verified Org · Unlimited')
              : (userRow?.agent_badge_label || null);

            await client.query(
              `UPDATE users
               SET plan = $1,
                   plan_status = 'active',
                   plan_started_at = COALESCE(plan_started_at, $2::timestamptz),
                   plan_expires_at = $3::timestamptz,
                   is_unlimited = $4,
                   is_verified_org = $5,
                   agent_badge_label = $6,
                   team_seats = $7,
                   updated_at = $8
               WHERE uuid = $9`,
              [targetPlan, nowIso, expiresAtIso, isOwner, isVerifiedOrg, badgeLabel, teamSeats, nowIso, order.user_id]
            );

            await client.query(
              `INSERT INTO user_subscriptions (user_id, plan_id, status, cancel_at_period_end, started_at, expires_at, updated_at)
               VALUES ($1, $2, 'active', FALSE, $3, $4, $3)
               ON CONFLICT (user_id) DO UPDATE SET
                 plan_id = EXCLUDED.plan_id,
                 status = 'active',
                 cancel_at_period_end = FALSE,
                 started_at = EXCLUDED.started_at,
                 expires_at = EXCLUDED.expires_at,
                 updated_at = EXCLUDED.updated_at`,
              [order.user_id, targetPlan, now, expiresAtMs]
            );

            const cur = new Date(now);
            const hour5h = Math.floor(cur.getUTCHours() / 5) * 5;
            const key5h = `${cur.toISOString().slice(0, 10)}T${String(hour5h).padStart(2, '0')}`;
            const keyDay = cur.toISOString().slice(0, 10);
            await client.query(
              `UPDATE usage_buckets SET chats = 0, dual_analysis = 0, spici_replies = 0, updated_at = $1
               WHERE user_id = $2 AND ((bucket_type = '5h' AND bucket_key = $3) OR (bucket_type = 'day' AND bucket_key = $4))`,
              [now, order.user_id, key5h, keyDay]
            );
          }
        } else {
          await client.query(
            `UPDATE billing_orders SET status = 'rejected', rejection_reason = $1, verified_by = $2, verified_at = $3, updated_at = $3 WHERE id = $4`,
            [String(reason || 'UTR could not be verified').slice(0, 240), adminEmail, now, orderId]
          );
        }
        const updatedOrder = (await client.query('SELECT * FROM billing_orders WHERE id = $1 LIMIT 1', [orderId])).rows[0];
        const updatedUser = (await client.query('SELECT * FROM users WHERE uuid = $1 LIMIT 1', [order.user_id])).rows[0];
        const activeAddOns = (await client.query(
          `SELECT * FROM user_addons WHERE user_id = $1 AND (expires_at IS NULL OR expires_at > $2::timestamptz) AND (remaining_images > 0 OR remaining_voice_minutes > 0)`,
          [order.user_id, nowIso]
        )).rows;
        return { order: updatedOrder, user: updatedUser, activeAddOns };
      });
    },

    async getAdminAnalyticsOverview() {
      const now = Date.now();
      const day7Ago = new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
      const [
        usersAgg, activeUsersAgg, newSignupsAgg, convAgg, telAgg, usageByPlanRows,
        subCountsRows, agentRunsAgg, fbAgg, revAgg, pendingUtrAgg, pendingOrdersRows
      ] = await Promise.all([
        query('SELECT COUNT(*)::int AS c FROM users'),
        query('SELECT COUNT(*)::int AS c FROM users WHERE is_active = 1'),
        query('SELECT COUNT(*)::int AS c FROM users WHERE created_at >= $1', [day7Ago]),
        query('SELECT COUNT(*)::int AS c FROM agent_sessions'),
        query(`SELECT COUNT(*)::int AS total_requests,
                      COALESCE(SUM(tokens_in), 0)::bigint AS tokens_in,
                      COALESCE(SUM(tokens_out), 0)::bigint AS tokens_out,
                      COALESCE(SUM(estimated_cost_usd), 0)::float8 AS estimated_cost_usd,
                      COUNT(*) FILTER (WHERE status != 'ok')::int AS failed_requests
               FROM telemetry_events`),
        query(`SELECT plan_id,
                      COUNT(*)::int AS requests,
                      COALESCE(SUM(tokens_in + tokens_out), 0)::bigint AS total_tokens,
                      COALESCE(SUM(estimated_cost_usd), 0)::float8 AS cost_usd
               FROM telemetry_events GROUP BY plan_id ORDER BY requests DESC`),
        query('SELECT plan_id, status, COUNT(*)::int AS c FROM user_subscriptions GROUP BY plan_id, status'),
        query('SELECT COUNT(*)::int AS c FROM agent_logs'),
        query('SELECT COUNT(*)::int AS c FROM feedback'),
        query("SELECT COALESCE(SUM(amount_inr), 0)::bigint AS total_inr FROM billing_orders WHERE status = 'verified'"),
        query("SELECT COUNT(*)::int AS c FROM billing_orders WHERE status = 'utr_submitted'"),
        query(`SELECT o.*, u.username, u.email, u.display_name
               FROM billing_orders o
               LEFT JOIN users u ON u.uuid = o.user_id
               WHERE o.status IN ('utr_submitted', 'pending', 'rejected')
               ORDER BY CASE WHEN o.status = 'utr_submitted' THEN 0 ELSE 1 END, o.created_at DESC
               LIMIT 50`)
      ]);

      return {
        totalUsers: usersAgg.rows[0].c,
        activeUsers: activeUsersAgg.rows[0].c,
        newSignups7d: newSignupsAgg.rows[0].c,
        conversations: convAgg.rows[0].c,
        aiRequests: telAgg.rows[0].total_requests,
        tokensIn: Number(telAgg.rows[0].tokens_in || 0),
        tokensOut: Number(telAgg.rows[0].tokens_out || 0),
        estimatedCostUsd: Number(telAgg.rows[0].estimated_cost_usd || 0),
        failedRequests: telAgg.rows[0].failed_requests,
        usageByPlan: usageByPlanRows.rows,
        subscriptionCounts: subCountsRows.rows,
        agentRuns: agentRunsAgg.rows[0].c,
        feedbackCount: fbAgg.rows[0].c,
        verifiedRevenueInr: Number(revAgg.rows[0].total_inr || 0),
        pendingUtrCount: pendingUtrAgg.rows[0].c,
        pendingOrders: pendingOrdersRows.rows
      };
    },

    async exportUserData(uuid) {
      const user = await this.findByUuid(uuid);
      if (!user) return null;
      const [
        posts, reels, stories, drafts, notifications, dms, agentSessions,
        agentMemory, conversations, messages, documents, usageRecords, subscriptions, feedback, loginHistory
      ] = await Promise.all([
        query('SELECT id, category, realm, mood, topic, text, image, source_url, created_at_label, created_ts FROM posts WHERE author_id = $1 ORDER BY created_ts DESC', [uuid]),
        query('SELECT id, realm, mode, title, caption, video_url, created_ts FROM reels WHERE author_id = $1 ORDER BY created_ts DESC', [uuid]),
        query('SELECT id, tag, text, image, time_label, created_ts FROM stories WHERE user_id = $1 ORDER BY created_ts DESC', [uuid]),
        query('SELECT id, category, mood, text, updated_at, created_ts FROM drafts WHERE author_id = $1 ORDER BY created_ts DESC', [uuid]),
        query('SELECT id, from_id, type, text, time_label, read, created_ts FROM notifications WHERE user_id = $1 ORDER BY created_ts DESC', [uuid]),
        query('SELECT id, dm_key, from_id, text, time_label, created_ts FROM dms WHERE dm_key LIKE $1 OR dm_key LIKE $2 ORDER BY id ASC', [`${uuid}::%`, `%::${uuid}`]),
        query('SELECT id, title, messages_json, model_mode, created_ts, updated_ts FROM agent_sessions WHERE user_id = $1 ORDER BY updated_ts DESC', [uuid]),
        query('SELECT id, memory_key, memory_value, category, updated_ts FROM agent_memory WHERE user_id = $1 ORDER BY updated_ts DESC', [uuid]),
        query('SELECT id, title, mode, archived, created_ts, updated_ts FROM conversations WHERE user_id = $1 ORDER BY updated_ts DESC', [uuid]),
        query('SELECT id, conversation_id, role, content, created_ts FROM messages WHERE user_id = $1 ORDER BY created_ts ASC', [uuid]),
        query('SELECT id, title, filename, mime_type, size_bytes, storage_url, created_ts FROM documents WHERE user_id = $1 ORDER BY created_ts DESC', [uuid]),
        query('SELECT id, resource_type, units, tokens_in, tokens_out, bytes_used, created_ts FROM usage_records WHERE user_id = $1 ORDER BY created_ts DESC', [uuid]),
        query('SELECT id, plan, status, provider, current_period_end, created_ts, updated_ts FROM subscriptions WHERE user_id = $1', [uuid]),
        query('SELECT id, category, rating, message, page_url, status, created_ts FROM feedback WHERE user_id = $1 ORDER BY created_ts DESC', [uuid]),
        query('SELECT id, action, ip_address, user_agent, logged_at FROM login_history WHERE user_id = $1 ORDER BY id DESC LIMIT 100', [user.id])
      ]);
      const preferences = await this.getUserPreferences(uuid);
      return {
        exportedAt: new Date().toISOString(),
        profile: formatUserForClient(user, true),
        preferences,
        posts: posts.rows,
        reels: reels.rows,
        stories: stories.rows,
        drafts: drafts.rows,
        notifications: notifications.rows,
        dms: dms.rows,
        agentSessions: agentSessions.rows.map((s) => ({ ...s, messages: parseJson(s.messages_json, []) })),
        agentMemory: agentMemory.rows,
        conversations: conversations.rows,
        messages: messages.rows,
        documents: documents.rows,
        usageRecords: usageRecords.rows,
        subscriptions: subscriptions.rows,
        feedback: feedback.rows,
        loginHistory: loginHistory.rows
      };
    },

    async close() {
      if (pool) await pool.end();
    }
  };
}

module.exports = { createPgDb, normalizePgConfig };
