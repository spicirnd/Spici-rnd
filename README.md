<p align="center">
  <img src="docs/images/banner.svg" alt="Spici R&amp;D — Spirituality &amp; Science Platform" width="100%" />
</p>

<p align="center">
  <strong>A full-stack Spirituality &amp; Science social platform with real-time voice copilot across Web, Windows/macOS Desktop, and Android.</strong>
</p>

<p align="center">
  <a href="https://spici.in">Official Website</a> &nbsp;·&nbsp;
  <a href="#quick-start-step-by-step">Quick Start</a> &nbsp;·&nbsp;
  <a href="#project-structure">Project Structure</a> &nbsp;·&nbsp;
  <a href="docs/DEPLOYMENT.md">Deployment Guide</a> &nbsp;·&nbsp;
  <a href="FLY_HIGH.md">Fly High Guide</a>
</p>

---

## Overview

Spici R&D combines a real-time community feed, Q&A, messaging, and email OTP authentication with **`@spici`** (a grounded multi-agent assistant) and **Fly High** (a hands-free desktop voice copilot for Telugu and English workflows).

<p align="center">
  <img src="docs/images/platforms.svg" alt="Spici R&amp;D across Web, Desktop + Fly High, and Android" width="100%" />
</p>

### Key Features

- **Community & Messaging** — Feed, Q&A, stories/highlights, reels, comments, and direct messages with live SSE updates.
- **Grounded `@spici` Agent** — LangGraph workflow with Telugu + English Gemini Live voice support and fallback model routing.
- **Fly High Desktop Copilot** — Floating voice bar with live screen awareness, safe folder/app opening, Recycle Bin delete confirmation, and rename support.
- **Dual Database & Storage** — Neon/Aiven PostgreSQL in production with automatic local SQLite (`better-sqlite3`) fallback and optional Cloudflare R2 uploads.
- **Zero-Fee Billing** — BharatPe QR / UPI verification flow with no paid payment gateway dependency.
- **Multi-Platform Releases** — Automated Windows (`.msi`) and Android (`.apk`) release workflow via GitHub Actions.

---

## Architecture

<p align="center">
  <img src="docs/images/architecture.svg" alt="Spici R&amp;D System Architecture" width="100%" />
</p>

---

## Project Structure

```text
Spici-rnd/
├── api/                    # Serverless entrypoint (index.js)
├── src/
│   ├── server.js           # Express server, security headers & SSE lifecycle
│   ├── routes/             # API routes (auth, api, billing, appRelease)
│   ├── agent/              # @spici LangGraph engine & helpers
│   ├── db/                 # Dual PostgreSQL (db-pg.js) & SQLite (db.js) adapters
│   ├── config/             # Plans & runtime config
│   └── services/           # Mailer OTP & SSE realtime broadcaster
├── public/                 # Web SPA (index.html, spici.js, spici.css, db-admin.html, icons)
├── desktop/                # Electron desktop wrapper (Windows .msi / macOS .dmg)
├── mobile/                 # Capacitor Android wrapper (.apk)
├── native/fly-high/        # Fly High native desktop voice copilot
├── migrations/             # Database migration scripts
├── scripts/                # Reusable evaluation & seed utilities
├── tests/                  # Automated Node.js test suite
├── docs/                   # Deployment, architecture & README visual assets
├── .github/workflows/      # Release build pipeline (release-apps.yml)
├── .env.example            # Environment variable template
├── FLY_HIGH.md             # Fly High setup & packaging reference
└── package.json            # Root scripts & dependencies
```

---

## Quick Start (Step by Step)

### 1. Prerequisites

- **Node.js `20.x`** (`node -v`)
- **npm** (`npm -v`)
- **Git**

### 2. Clone the Repository

```powershell
git clone https://github.com/spicirnd/Spici-rnd.git
cd Spici-rnd
```

### 3. Configure Environment Variables

Copy `.env.example` to `.env` and fill in your values:

```powershell
Copy-Item .env.example .env
```

| Variable Group | Keys | Purpose |
| --- | --- | --- |
| Server | `NODE_ENV`, `PORT` | Runtime mode and local port (default `8080`) |
| Sessions | `SESSION_SECRET`, `DEVICE_TOKEN_SECRET` | Session & trusted-device signing keys |
| Email OTP | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `ALLOW_SANDBOX_OTP` | OTP delivery (or sandbox OTP in local dev) |
| UPI Billing | `MERCHANT_UPI_ID`, `MERCHANT_NAME`, `MERCHANT_QR_IMAGE_URL` | Zero-fee BharatPe QR / UPI verification |
| Optional DB/AI | `DATABASE_URL`, `GEMINI_API_KEY` | Cloud PostgreSQL & live AI features |

### 4. Install Dependencies

```powershell
npm install
```

### 5. Run Locally

```powershell
npm start
```

Open **`http://localhost:8080`** in your browser.  
The admin database console is available at **`http://localhost:8080/db-admin.html`** (requires admin authentication).

### 6. Build Desktop & Mobile Apps

```powershell
npm run build:win      # Windows installer (.msi)
npm run build:mac      # macOS installer (.dmg)
npm run build:android  # Android package (.apk)
```

For Fly High native packaging details, see [FLY_HIGH.md](FLY_HIGH.md).

### 7. Verify Syntax & Tests

```powershell
npm run check:syntax
npm test
node --test native/fly-high/desktop/test/companion.test.cjs
```

---

## Documentation

- [Deployment & Operations Guide](docs/DEPLOYMENT.md)
- [Spici AI Architecture](docs/SPICI_AI_ARCHITECTURE.md)
- [Fly High Guide](FLY_HIGH.md)

## Contact

- Website: [spici.in](https://spici.in)
- Email: [spicirnd@gmail.com](mailto:spicirnd@gmail.com)
- License: © 2026 Spici R&D. All rights reserved.
