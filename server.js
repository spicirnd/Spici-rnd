require('dotenv').config();
const express = require('express');
const session = require('express-session');
const fs = require('fs');
const path = require('path');
const db = require('./db');
const mailer = require('./mailer');
const authRoutes = require('./routes/auth');
const apiRoutes = require('./routes/api');

const app = express();
const PORT = process.env.PORT || 8080;
if (process.env.RENDER || db.isCloud) {
  app.set('trust proxy', 1);
}

// ── Middleware ──────────────────────────────────────────────────────────────
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

const sessionConfig = {
  secret: process.env.SESSION_SECRET || 'spici-rnd-realtime-session-2026',
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 14 * 24 * 60 * 60 * 1000, // 14 days
    httpOnly: true,
    sameSite: 'lax'
  }
};
if (db.isCloud && db.pool) {
  const PgSession = require('connect-pg-simple')(session);
  sessionConfig.store = new PgSession({
    pool: db.pool,
    tableName: 'user_sessions',
    createTableIfMissing: true
  });
}
app.use(session(sessionConfig));

// ── API Routes ──────────────────────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api', apiRoutes);

// ── Static Site, Uploads & Bundled Country Flags ────────────────────────────
const uploadsDir = path.join(__dirname, 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });
app.use('/uploads', express.static(uploadsDir, { maxAge: '7d' }));
app.use('/flags', express.static(path.join(__dirname, 'node_modules/flag-icons/flags'), {
  maxAge: '7d'
}));
app.use(express.static(path.join(__dirname), {
  index: 'index.html',
  extensions: ['html'],
  setHeaders(res, filePath) {
    if (/\.(html|js|css)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    }
  }
}));

// Fallback JSON 404 for unknown API paths
app.use('/api', (req, res) => {
  res.status(404).json({ success: false, error: 'API endpoint not found.' });
});

// ── Start Server ────────────────────────────────────────────────────────────
async function startServer() {
  await db.init();
  const server = app.listen(PORT, () => {
    console.log('');
    console.log('  Spici R&D Real-Time Server is LIVE');
    console.log(`  URL: http://localhost:${PORT}`);
    console.log(`  DB Console: http://localhost:${PORT}/db-admin.html`);
    console.log(`  Database: ${db.isCloud ? 'Cloud PostgreSQL (persistent across deploys)' : 'SQLite spici_users.db (local)'}`);
    console.log(`  Email OTP Mode: ${mailer.getModeLabel ? mailer.getModeLabel() : (mailer.isSmtpConfigured() ? 'Live SMTP (.env configured)' : 'Ethereal/Sandbox Fallback')}`);
    console.log('  Realtime SSE Stream: /api/events');
    console.log('');
  });

  process.on('SIGINT', () => {
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
