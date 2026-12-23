const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const express = require('express');
const compression = require('compression');
const session = require('express-session');
const fs = require('fs');
const db = require('./db/db');
const security = require('./config/security');
const r2 = require('./r2');
const mailer = require('./services/mailer');
const authRoutes = require('./routes/auth');
const apiRoutes = require('./routes/api');
const billingRoutes = require('./routes/billing');
const appReleaseRoutes = require('./routes/appRelease');
const routines = require('./agent/routines');

const app = express();
const PORT = process.env.PORT || 8080;
app.disable('x-powered-by');
app.set('trust proxy', 1);

security.validateProductionEnvironment({ isCloudDb: db.isCloud });

// ── Security Headers Middleware ─────────────────────────────────────────────
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.tailwindcss.com https://unpkg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; connect-src 'self' https: wss:; frame-ancestors 'none'; object-src 'none'; base-uri 'self';"
  );
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// ── Middleware ──────────────────────────────────────────────────────────────
app.use(compression({
  filter: (req, res) => {
    if (
      req.headers.accept?.includes('text/event-stream') ||
      req.path.endsWith('/stream') ||
      String(res.getHeader('Content-Type') || '').includes('text/event-stream')
    ) {
      return false;
    }
    return compression.filter(req, res);
  }
}));
app.use(
  ['/api/upload', '/api/documents/upload', '/api/agent/chat', '/api/agent/chat/stream', '/api/agent/guest-chat'],
  express.json({ limit: '15mb' })
);
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

const sessionConfig = {
  name: 'spici.sid',
  secret: security.getSessionSecret(),
  proxy: true,
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days persistent device login
    httpOnly: true,
    sameSite: 'lax',
    secure: security.isProductionRuntime()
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
let dbInitPromise = null;
function ensureDbReady() {
  if (!dbInitPromise) {
    dbInitPromise = db.init().catch((err) => {
      dbInitPromise = null;
      throw err;
    });
  }
  return dbInitPromise;
}

app.use(appReleaseRoutes);

app.use(async (req, res, next) => {
  if (req.path === '/api/health') return next();
  try {
    await ensureDbReady();
    next();
  } catch (err) {
    next(err);
  }
});

app.use(session(sessionConfig));

// ── API Routes ──────────────────────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api/voice', require('./routes/voice'));
app.use('/api', apiRoutes);

// ── Static Site, Uploads (Disk + DB Fallback w/ HTTP Range Streaming) & Flags ─
const uploadsDir = process.env.VERCEL
  ? path.join('/tmp', 'spici-uploads')
  : path.join(__dirname, '..', 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });
if (r2.isConfigured()) {
  r2.clearLocalUploadsCache(uploadsDir);
}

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

app.use('/uploads', (req, res, next) => {
  let rawPath = '';
  try {
    rawPath = decodeURIComponent(String(req.path || '')).replace(/\\/g, '/').replace(/^\/+/, '');
  } catch {
    return res.status(403).json({ success: false, error: 'Access denied.' });
  }
  const base = path.basename(rawPath);
  if (
    rawPath.includes('..') ||
    rawPath === 'workspaces' ||
    rawPath.startsWith('workspaces/') ||
    base.startsWith('doc-')
  ) {
    return res.status(403).json({ success: false, error: 'Access denied.' });
  }
  return next();
});

app.get('/uploads/:filename', async (req, res, next) => {
  try {
    const safeName = path.basename(String(req.params.filename || ''));
    if (!safeName) return next();
    const diskPath = path.join(uploadsDir, safeName);
    const ext = path.extname(safeName).toLowerCase();
    const isMediaExt = Boolean(UPLOAD_MIME_MAP[ext]);
    let mimeType = UPLOAD_MIME_MAP[ext] || 'application/octet-stream';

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
    if (!isMediaExt) {
      res.setHeader('Content-Disposition', `attachment; filename="${safeName.replace(/"/g, '')}"`);
    }
    res.setHeader('Cache-Control', 'public, max-age=604800');

    const range = req.headers.range;
    if (range) {
      const parts = String(range).replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : total - 1;
      if (Number.isNaN(start) || start < 0 || start >= total || Number.isNaN(end) || end >= total || start > end) {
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

function escapeMeta(val) {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function renderDynamicOgHtml({ title, description, image }) {
  const htmlPath = path.join(__dirname, '..', 'public', 'index.html');
  let html = fs.readFileSync(htmlPath, 'utf8');
  const safeTitle = escapeMeta(title || 'Spici — Spirituality & Science');
  const safeDesc = escapeMeta(description || 'Uniting personal spiritual experiences and modern scientific R&D.');
  const safeImg = escapeMeta(image || '/spici-icon-512.png');
  const twitterCard = image ? 'summary_large_image' : 'summary';

  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`);
  html = html.replace(/<meta\s+property="og:title"[^>]*>/i, `<meta property="og:title" content="${safeTitle}" />`);
  html = html.replace(/<meta\s+property="og:description"[^>]*>/i, `<meta property="og:description" content="${safeDesc}" />`);
  const extraTags = `  <meta property="og:image" content="${safeImg}" />\n  <meta name="twitter:card" content="${twitterCard}" />\n  <meta name="twitter:title" content="${safeTitle}" />\n  <meta name="twitter:description" content="${safeDesc}" />\n  <meta name="twitter:image" content="${safeImg}" />\n</head>`;
  return html.replace(/<\/head>/i, extraTags);
}

async function sendPostOgHtml(req, res) {
  try {
    const post = typeof db.getPostById === 'function' ? await db.getPostById(req.params.id) : null;
    if (!post) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      return res.send(renderDynamicOgHtml({}));
    }
    const author = post.username ? `@${post.username}` : (post.display_name || 'Spici Member');
    const snippet = String(post.text || '').replace(/\s+/g, ' ').trim().slice(0, 180);
    const html = renderDynamicOgHtml({
      title: `${author} on Spici (${post.category || 'Reflection'})`,
      description: snippet,
      image: post.image && !String(post.image).startsWith('data:') ? post.image : ''
    });
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.send(html);
  } catch {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.send(renderDynamicOgHtml({}));
  }
}

async function sendProfileOgHtml(req, res) {
  try {
    const user = await db.findByUsername(req.params.username);
    if (!user) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      return res.send(renderDynamicOgHtml({}));
    }
    const name = user.display_name || user.username;
    const html = renderDynamicOgHtml({
      title: `${name} (@${user.username}) • Spici`,
      description: user.bio || `${name}'s reflections on Spirituality & Science on Spici.`,
      image: user.avatar_url && !String(user.avatar_url).startsWith('data:') ? user.avatar_url : ''
    });
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.send(html);
  } catch {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.send(renderDynamicOgHtml({}));
  }
}

app.use('/uploads', express.static(uploadsDir, { maxAge: '7d', dotfiles: 'deny' }));
app.use('/flags', express.static(path.join(__dirname, '..', 'node_modules/flag-icons/flags'), {
  maxAge: '7d'
}));
app.use(express.static(path.join(__dirname, '..', 'public'), {
  index: 'index.html',
  extensions: ['html'],
  maxAge: '7d',
  setHeaders(res, filePath) {
    const base = path.basename(filePath);
    if (base === 'index.html' || base === 'sw.js') {
      res.setHeader('Cache-Control', 'no-cache');
    }
  }
}));

// Fallback JSON 404 for unknown API paths
app.use('/api', (req, res) => {
  res.status(404).json({ success: false, error: 'API endpoint not found.' });
});

// Clean SPA routes with dynamic Open Graph meta tags
app.get('/qa/:id', sendPostOgHtml);
app.get('/post/:id', sendPostOgHtml);
app.get('/@:username', sendProfileOgHtml);
app.get('/u/:username', sendProfileOgHtml);
app.get(['/explore', '/notifications', '/messages', '/messages/:username'], (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  return res.send(renderDynamicOgHtml({}));
});

// Non-API SPA fallback
app.get('*', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  return res.send(renderDynamicOgHtml({}));
});

// Global JSON Error Handler
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err && (err.type === 'entity.too.large' || err.status === 413)) {
    return res.status(413).json({ success: false, error: 'Payload too large.' });
  }
  if (err && (err.type === 'entity.parse.failed' || err.name === 'MulterError' || err.status === 400)) {
    return res.status(400).json({ success: false, error: err.type === 'entity.parse.failed' ? 'Invalid JSON payload.' : (err.message || 'Bad request.') });
  }
  console.error('[SERVER] Unhandled error:', err && err.message ? err.message : err);
  return res.status(err && err.status >= 400 && err.status < 600 ? err.status : 500).json({
    success: false,
    error: 'Internal server error.'
  });
});

// ── Start Server ────────────────────────────────────────────────────────────
async function startServer() {
  await ensureDbReady();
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

  const shutdown = () => {
    routines.stopScheduler();
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  return server;
}

app.startServer = startServer;

if (!process.env.VERCEL) {
  process.on('unhandledRejection', (reason) => {
    console.error('[SERVER] Unhandled Promise Rejection:', reason && reason.message ? reason.message : reason);
  });
  process.on('uncaughtException', (err) => {
    console.error('[SERVER] Uncaught Exception:', err && err.message ? err.message : err);
  });
}

if (require.main === module && !process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Fatal server startup error:', err);
    process.exit(1);
  });
}

module.exports = app;
