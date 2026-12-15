# Spici R&D — Phase 1 Technical & Security Audit

Scope: `src/`, `public/`, `api/`, `vercel.json`, `package.json`, `.env.example`.

## VERIFIED
1. **Unauthenticated Admin Overview (`src/routes/api.js:699-715`, `public/db-admin.html`)**: `GET /api/db/overview` has no `requireAdmin` guard. When `RENDER` and `NODE_ENV=production` are unset, `includePrivate` defaults to `true`, exposing user emails, phone numbers, and IP addresses to any caller; even in production, usernames, roles, bios, posts, and stats are returned publicly.
2. **PII Exposure in Public State (`src/db/db-pg.js:969-971, 986, 1005`)**: `getFullStateSnapshot()` includes `queries` (with submitter `name` and `email`) and `newsletterSubscribers` (subscriber email list) in `GET /api/state` for unauthenticated callers.
3. **Missing HTTP Security Headers (`src/server.js`)**: No `helmet` or manual `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, or `Permissions-Policy` headers are set.
4. **Hardcoded Fallback Session/Token Secret (`src/server.js:29`, `src/routes/auth.js:13`)**: `SESSION_SECRET` falls back to `'spici-rnd-realtime-session-2026'` for both Express sessions and HMAC device tokens.
5. **Vercel Read-Only Upload Path (`src/routes/api.js:841-846`)**: When R2 is unconfigured, `persistUploadedMedia()` writes to `path.join(__dirname, '..', '..', 'uploads')` (read-only on Vercel) rather than `/tmp/spici-uploads` used in `src/server.js:76-78`, and skips `saveMediaBlob` when `db.isCloud` is true.
6. **Missing Relational Constraints, Indexes & Core Tables (`src/db/db-pg.js:196-582`)**: Existing tables (`posts`, `reels`, `stories`, `drafts`, `notifications`, `agent_sessions`, `agent_memory`, etc.) lack `FOREIGN KEY` references to `users(uuid)` and `user_id`/`created_ts` indexes. Normalized tables for `sessions`, `conversations`, `messages`, `user_preferences`, `documents`, `agent_logs`, `usage_records`, `subscriptions`, and `feedback` are absent.
7. **Broken Column Names in `cleanupDemoUsers` (`src/db/db-pg.js:611-612`)**: Queries `stories WHERE author_id = ...` (column is `user_id`) and `drafts WHERE user_id = ...` (column is `author_id`), silently swallowed by `try/catch`.
8. **Unscoped DM Query (`src/db/db-pg.js:959`)**: `SELECT * FROM dms ORDER BY id ASC` loads the entire `dms` table into memory before filtering by `currentUserUuid` in JS.
9. **Missing Validation & Account Export (`src/routes/auth.js`, `src/routes/api.js`, `package.json`)**: `zod` is installed in `package.json` but unused; auth/upload/agent routes rely on ad-hoc string checks, and there is no user JSON data export endpoint.
10. **`.env.example` Drift (`.env.example`)**: Documents SMTP/Brevo/Resend, `GEMINI_API_KEY`, and `DATABASE_URL`, but omits `R2_*`, `ADMIN_ALERT_EMAIL`, and `RESEND_*`/`BREVO_*` production requirements.

## LIKELY
1. **Unauthenticated AI/Voice Endpoints (`src/routes/api.js:297, 427, 517, 620, 998, 1258`)**: `/api/ai/voice`, `/api/ai/live-token`, `/api/ai/transcribe`, `/api/ai/tts`, `/api/spici/ask`, and `/api/agent/guest-chat` have no `requireAuth` or per-IP rate limit (preserves guest Voice Mode, but exposes AI API quota to abuse).
2. **MIME Trust on Non-R2 Uploads (`src/routes/api.js:763-775`)**: `resolveUploadKindAndExt` trusts `Content-Type` and file extension without magic-byte inspection when `sharp` re-encoding is bypassed (video uploads or non-R2 fallback).
3. **Serverless Background Routines (`src/server.js:246, 268`)**: `routines.startScheduler(30000)` only runs when `!process.env.VERCEL`, so scheduled routines on Vercel require an external cron trigger.

## RECOMMENDATION
1. Protect `GET /api/db/overview` with `requireAdmin`, strip `queries` emails and `newsletterSubscribers` from non-admin `/api/state` snapshots, and add `GET /api/auth/export` for user data portability.
2. Add security headers middleware in `src/server.js`, enforce strong `SESSION_SECRET` in production, add `zod` validation + upload MIME/magic-byte & size checks, and add lightweight in-memory rate limiting on auth/AI routes.
3. Add idempotent PostgreSQL migrations (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, FKs, and indexes) for `sessions`, `conversations`, `messages`, `user_preferences`, `documents`, `agent_logs`, `usage_records`, `subscriptions`, and `feedback`, with strict `user_id` scoping and `/tmp` + DB blob fallback on Vercel.
