# AGENTS.md — Spici R&D Token-Saver & Precision Rules

## Response Style
- Be concise, direct, and surgical. No fluff, no restating prompts, no long recaps.
- Keep explanations under 5 lines unless asked for detail.

## Stack (Do Not Waste Tokens Rediscovering)
- Backend: Node.js, Express, Railway deployment, Windows PowerShell local dev.
- Persistence: Dual Neon PostgreSQL + local SQLite (`better-sqlite3`).
- Real-Time & Auth: Server-Sent Events (SSE), Email OTP auth, PII-masked admin console.
- AI (`@spici`): LangChain, LangGraph, Gemini Live (Sulafat voice, Telugu + English), FreeLLMAPI fallback routing, validation via `data/spici_knowledge_bundle.json`.
- Payments & Infra: Zero-fee architecture (BharatPe QR/UPI verification only).

## Reading & Context (Save Tokens)
- Never scan the entire repository or read unrelated files.
- Search with targeted grep/filename lookups first; read only the exact files and line ranges needed.
- Never read `node_modules/`, lockfiles (`package-lock.json`), `.git/`, `*.db`, `*.sqlite*`, build outputs (`dist/`, `build/`, `logs/`), or large JSON bundles (`data/spici_knowledge_bundle.json`) unless explicitly asked.

## Editing & Execution
- Make minimal diffs. Do not refactor, reformat, or touch working code outside the requested task.
- If a change touches more than 2 files or core architecture, give a 3-bullet plan and wait for confirmation before editing.
- Never dump full files in chat. Report only modified file paths and a 1–3 line summary.
- Run only targeted checks for the changed area—not full-repo builds—unless requested.
- Stop after 2 failed fix attempts; explain the blocker in 3 lines instead of looping retries.

## Engineering Conventions
- Dual DB Sync: Keep schema and query changes compatible with both Neon PostgreSQL and SQLite (`better-sqlite3`); parameterized queries only.
- SSE Stability: Preserve SSE headers, heartbeats, and `req.on("close")` cleanup.
- `@spici` Agent: Keep LangGraph state minimal, preserve FreeLLMAPI fallback routing, and protect low-latency Telugu/English Gemini Live voice flows.
- Windows Shell: Output PowerShell-safe commands only.

## Safety & Clarity
- Do not modify `.env*`, Railway deploy configs, Email OTP/session auth, PII-masking logic, database schemas, or BharatPe UPI payment logic without explicit approval.
- Never introduce paid SaaS, Razorpay/Stripe, or paid LLM SDKs.
- If a request is ambiguous, ask 1 short question instead of guessing.