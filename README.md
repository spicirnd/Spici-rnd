# Spici R&D — Spirituality & Science + Grok-Bot AI Platform

Full-stack Express + LangGraph multi-agent platform uniting inner inquiry with modern science.

## Project Structure

```text
Spici-rnd/
├── public/                 # Static frontend served by Express (index.html, spici-merged.html, db-admin.html, spici.css, spici.js, images)
├── src/
│   ├── server.js           # Express server entry point & Routine scheduler lifecycle
│   ├── routes/             # REST & SSE API routes (auth.js, api.js)
│   ├── agent/              # Grok-Bot LangGraph engine (spiciAgent.js, spiciBot.js, roster.js, skills.js, routines.js, workspace.js, connectors.js, approvals.js)
│   ├── db/                 # SQLite (db.js) & PostgreSQL (db-pg.js) persistence adapters
│   └── services/           # Mailer OTP (mailer.js) & SSE broadcaster (realtime.js)
├── data/                   # Local SQLite database (spici_users.db)
├── uploads/                # Uploaded media & per-user agent workspaces
└── docs/                   # Architecture notes (SPICI_AI_ARCHITECTURE.md)
```

## Quick Start

1. Copy `.env.example` to `.env` and set `GEMINI_API_KEY` (and optional `DATABASE_URL` or SMTP credentials).
2. Install dependencies: `npm install`
3. Start the server: `npm start`
4. Open `http://localhost:8080` (DB console at `http://localhost:8080/db-admin.html`).
