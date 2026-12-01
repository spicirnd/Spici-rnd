require('dotenv').config();
const express = require('express');
const session = require('express-session');
const path = require('path');
const db = require('./db');
const mailer = require('./mailer');
const authRoutes = require('./routes/auth');
const apiRoutes = require('./routes/api');

const app = express();
const PORT = process.env.PORT || 8080;

// ── Middleware ──────────────────────────────────────────────────────────────
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

app.use(session({
  secret: process.env.SESSION_SECRET || 'spici-rnd-realtime-session-2026',
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 14 * 24 * 60 * 60 * 1000, // 14 days
    httpOnly: true,
    sameSite: 'lax'
  }
}));

// ── API Routes ──────────────────────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api', apiRoutes);

// ── Static Site ─────────────────────────────────────────────────────────────
app.use(express.static(path.join(__dirname), {
  index: 'index.html',
  extensions: ['html']
}));

// Fallback JSON 404 for unknown API paths
app.use('/api', (req, res) => {
  res.status(404).json({ success: false, error: 'API endpoint not found.' });
});

// ── Start Server ────────────────────────────────────────────────────────────
const server = app.listen(PORT, () => {
  console.log('');
  console.log('  Spici R&D Real-Time Server is LIVE');
  console.log(`  URL: http://localhost:${PORT}`);
  console.log(`  DB Console: http://localhost:${PORT}/db-admin.html`);
  console.log('  SQLite Database: spici_users.db (connected & seeded)');
  console.log(`  Email OTP Mode: ${mailer.isSmtpConfigured() ? 'Live SMTP (.env configured)' : 'Ethereal/Sandbox Fallback (add SMTP_USER & SMTP_PASS in .env for Gmail inbox)'}`);
  console.log('  Realtime SSE Stream: /api/events');
  console.log('');
});

process.on('SIGINT', () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
});
