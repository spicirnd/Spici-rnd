/**
 * Idempotent Owner Plan Seed Helper
 * Ensures OWNER_UNLIMITED_EMAIL (default: spicirnd@gmail.com) is always granted
 * Business · Unlimited (plan_expires_at = NULL, is_unlimited = true, is_verified_org = true).
 */
const plansCfg = require('../config/plans');

async function seedOwnerPlan({ isCloud = false, query = null, sqliteDb = null } = {}) {
  const ownerEmails = plansCfg.getOwnerOverrideEmails();
  if (!ownerEmails.length) return { updated: 0 };

  const badgeLabel = plansCfg.config.ownerOverride?.agentBadgeLabel || 'Verified Org · Unlimited';
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  let updated = 0;

  if (isCloud && typeof query === 'function') {
    for (const email of ownerEmails) {
      const r = await query(
        `UPDATE users
         SET plan = 'business',
             plan_status = 'active',
             plan_started_at = COALESCE(plan_started_at, $1::timestamptz),
             plan_expires_at = NULL,
             is_unlimited = TRUE,
             is_verified_org = TRUE,
             agent_badge_label = $2,
             role = CASE WHEN LOWER(COALESCE(role, '')) IN ('owner', '', 'member', 'user') THEN 'founder' ELSE role END,
             team_seats = GREATEST(COALESCE(team_seats, 3), 3),
             updated_at = $3
         WHERE LOWER(TRIM(email)) = $4
         RETURNING uuid`,
        [nowIso, badgeLabel, nowIso, email]
      );
      for (const row of r.rows) {
        updated += 1;
        await query(
          `INSERT INTO user_subscriptions (user_id, plan_id, status, cancel_at_period_end, started_at, expires_at, updated_at)
           VALUES ($1, 'business', 'active', FALSE, $2, NULL, $2)
           ON CONFLICT (user_id) DO UPDATE SET
             plan_id = 'business',
             status = 'active',
             cancel_at_period_end = FALSE,
             expires_at = NULL,
             updated_at = $2`,
          [row.uuid, nowMs]
        );
      }
    }
    return { updated };
  }

  if (sqliteDb) {
    const findStmt = sqliteDb.prepare('SELECT uuid FROM users WHERE LOWER(TRIM(email)) = ?');
    const updateStmt = sqliteDb.prepare(
      `UPDATE users
       SET plan = 'business',
           plan_status = 'active',
           plan_started_at = COALESCE(plan_started_at, ?),
           plan_expires_at = NULL,
           is_unlimited = 1,
           is_verified_org = 1,
           agent_badge_label = ?,
           role = CASE WHEN LOWER(COALESCE(role, '')) IN ('owner', '', 'member', 'user') THEN 'founder' ELSE role END,
           team_seats = MAX(COALESCE(team_seats, 3), 3),
           updated_at = ?
       WHERE LOWER(TRIM(email)) = ?`
    );
    const subStmt = sqliteDb.prepare(
      `INSERT INTO user_subscriptions (user_id, plan_id, status, cancel_at_period_end, started_at, expires_at, updated_at)
       VALUES (?, 'business', 'active', 0, ?, NULL, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         plan_id = 'business',
         status = 'active',
         cancel_at_period_end = 0,
         expires_at = NULL,
         updated_at = excluded.updated_at`
    );

    for (const email of ownerEmails) {
      const rows = findStmt.all(email);
      if (rows.length > 0) {
        updateStmt.run(nowIso, badgeLabel, nowIso, email);
        for (const row of rows) {
          updated += 1;
          subStmt.run(row.uuid, nowMs, nowMs);
        }
      }
    }
  }

  return { updated };
}

module.exports = { seedOwnerPlan };
