const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const express = require('express');
const session = require('express-session');
const fs = require('fs');
const db = require('./db/db');
const mailer = require('./services/mailer');
const authRoutes = require('./routes/auth');
const apiRoutes = require('./routes/api');
const routines = require('./agent/routines');

const app = express();
const PORT = process.env.PORT || 8080;
app.set('trust proxy', 1);

// ── Middleware ──────────────────────────────────────────────────────────────
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

const sessionConfig = {
  secret: process.env.SESSION_SECRET || 'spici-rnd-realtime-session-2026',
  proxy: true,
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 365 * 24 * 60 * 60 * 1000, // 365 days persistent device login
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

// ── Static Site, Uploads (Disk + DB Fallback w/ HTTP Range Streaming) & Flags ─
const uploadsDir = path.join(__dirname, '..', 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });

const UPLOAD_MIME_MAP = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.ogg': 'video/ogg',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif'
};

app.get('/uploads/:filename', async (req, res, next) => {
  try {
    const safeName = path.basename(String(req.params.filename || ''));
    if (!safeName) return next();
    const diskPath = path.join(uploadsDir, safeName);
    let mimeType = UPLOAD_MIME_MAP[path.extname(safeName).toLowerCase()] || 'application/octet-stream';

    if (!fs.existsSync(diskPath)) {
      const blob = await db.getMediaBlob(safeName);
      if (!blob || !blob.buffer) return next();
      mimeType = blob.mimeType || mimeType;
      try { fs.writeFileSync(diskPath, blob.buffer); } catch {}
    }

    const stat = fs.statSync(diskPath);
    const total = stat.size;
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Cache-Control', 'public, max-age=604800');

    const range = req.headers.range;
    if (range) {
      const parts = String(range).replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : total - 1;
      if (Number.isNaN(start) || start >= total || end >= total || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`);
        return res.end();
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', end - start + 1);
      return fs.createReadStream(diskPath, { start, end }).pipe(res);
    }

    res.setHeader('Content-Length', total);
    return fs.createReadStream(diskPath).pipe(res);
  } catch (err) {
    return next(err);
  }
});

app.use('/uploads', express.static(uploadsDir, { maxAge: '7d' }));
app.use('/flags', express.static(path.join(__dirname, '..', 'node_modules/flag-icons/flags'), {
  maxAge: '7d'
}));
app.use(express.static(path.join(__dirname, '..', 'public'), {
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
  routines.startScheduler(30000);
  const server = app.listen(PORT, () => {
    console.log('');
    console.log('  Spici R&D Real-Time Server is LIVE');
    console.log(`  URL: http://localhost:${PORT}`);
    console.log(`  DB Console: http://localhost:${PORT}/db-admin.html`);
    console.log(`  Database: ${db.isCloud ? 'Cloud PostgreSQL (persistent across deploys)' : 'SQLite spici_users.db (local)'}`);
    console.log(`  Email OTP Mode: ${mailer.getModeLabel ? mailer.getModeLabel() : (mailer.isSmtpConfigured() ? 'Live SMTP (.env configured)' : 'Ethereal/Sandbox Fallback')}`);
    console.log('  Realtime SSE Stream: /api/events');
    console.log('  Grok-Bot Engine: Multi-Agent Roster • Skills • Routines • Workspace • MCP • HITL');
    console.log('');
  });

  process.on('SIGINT', () => {
    routines.stopScheduler();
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
