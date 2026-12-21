-- Standalone idempotent migration for Neon / PostgreSQL SQL Editor
-- Step 4: Plan & Entitlements Schema + Usage Buckets + Add-ons + Owner Seed

ALTER TABLE users ADD COLUMN IF NOT EXISTS plan TEXT DEFAULT 'free';
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_status TEXT DEFAULT 'active';
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_started_at TIMESTAMPTZ NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_expires_at TIMESTAMPTZ NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_unlimited BOOLEAN DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_verified_org BOOLEAN DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS agent_badge_label TEXT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT DEFAULT 'member';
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

-- Idempotent backfill of legacy user_subscriptions (including starter -> plus)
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

-- Idempotent Owner Unlimited Seed (spicirnd@gmail.com)
UPDATE users
SET plan = 'business',
    plan_status = 'active',
    plan_started_at = COALESCE(plan_started_at, NOW()),
    plan_expires_at = NULL,
    is_unlimited = TRUE,
    is_verified_org = TRUE,
    agent_badge_label = 'Verified Org · Unlimited',
    role = CASE WHEN LOWER(COALESCE(role, '')) IN ('owner', '', 'member', 'user') THEN 'founder' ELSE role END,
    team_seats = GREATEST(COALESCE(team_seats, 3), 3)
WHERE LOWER(TRIM(email)) = 'spicirnd@gmail.com';
