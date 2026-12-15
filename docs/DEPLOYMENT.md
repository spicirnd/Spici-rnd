# Spici R&D — Production Deployment & Operations Guide

## 1. Architecture Overview
- **Runtime**: Node.js 20+ / Express (`src/server.js`) with Vercel serverless entry (`api/index.js`)
- **Database**: Aiven PostgreSQL (`DATABASE_URL` -> `src/db/db-pg.js`) with automatic local SQLite fallback (`src/db/db.js`)
- **Object Storage**: Cloudflare R2 (`src/r2.js`) with 9.5 GB hard quota guard + admin email alert
- **Billing**: Zero-fee BharatPe Merchant QR (`/assets/bharatpe-qr.png`) + 12-digit UTR verification (`src/routes/billing.js`, `src/config/plans.js`)
- **AI Providers**: Groq-first credit shield (`GROQ_API_KEY`) + Gemini (`GEMINI_API_KEY`) + Google Search grounding + Voice Mode

## 2. Required Environment Variables
Set these in Vercel Project Settings (or `.env` locally — never commit `.env`):
- **Database & Auth**:
  - `DATABASE_URL` — Aiven PostgreSQL connection string (`postgresql://...?sslmode=require`)
  - `SESSION_SECRET` — Strong random 32+ char secret for Express sessions & device tokens
  - `ADMIN_EMAILS` — Comma-separated admin emails (e.g., `spicirnd@gmail.com`)
- **Cloudflare R2 (Media & Private Docs)**:
  - `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL`, `ADMIN_ALERT_EMAIL`
- **Email OTP (set one provider)**:
  - `BREVO_API_KEY` (+ `BREVO_FROM_EMAIL`, `BREVO_FROM_NAME`) **or** `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` **or** `RESEND_API_KEY`
- **AI & Voice**:
  - `GEMINI_API_KEY` (or `GOOGLE_API_KEY`), `GROQ_API_KEY`
- **BharatPe Merchant UPI**:
  - `MERCHANT_UPI_ID=BHARATPE.8A0U1D1A6E80181@fbpe`
  - `MERCHANT_NAME=VANAM SHIVA KUMAR`
  - `MERCHANT_QR_IMAGE_URL=/assets/bharatpe-qr.png`

## 3. Vercel + Aiven + R2 Setup
1. **Aiven PostgreSQL**: Create a free PostgreSQL service, copy the URI, and set `DATABASE_URL` in Vercel. Schema migrations in `src/db/db-pg.js` run idempotently on cold start.
2. **Cloudflare R2**: Create a bucket, enable public read URL (`R2_PUBLIC_URL`), create an S3 API token, and set the `R2_*` variables in Vercel.
3. **Vercel Deploy**: Connect the repo, ensure `vercel.json` routes `/api/(.*)` and SPA paths to `/api/index.js`, and deploy (`vercel --prod`).

## 4. Smoke-Test Commands
```bash
# 1. Syntax & automated test suite
npm test
node --check src/server.js src/routes/api.js src/routes/auth.js src/routes/billing.js src/db/db-pg.js

# 2. Live endpoint smoke checks (replace $BASE_URL with your deployment URL)
curl -fsS "$BASE_URL/api/health"
curl -fsS "$BASE_URL/api/billing/plans"
curl -i "$BASE_URL/api/admin/overview"   # Expect 401 when unauthenticated
```
