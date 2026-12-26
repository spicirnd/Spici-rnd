const express = require('express');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');

const router = express.Router();
const pkg = require('../../package.json');

const ROOT_DIR = path.join(__dirname, '..', '..');
const DEFAULT_RELEASE_REPO = process.env.GITHUB_RELEASE_REPO || 'spicirnd/Spici-rnd';
const HEAD_CACHE_TTL_MS = 30 * 1000;
const REMOTE_TIMEOUT_MS = 15 * 1000;
const headCache = new Map();

const INSTALLERS = {
  mac: {
    filename: 'SpiciRnD-macOS.dmg',
    contentType: 'application/x-apple-diskimage',
    localPath: path.join(ROOT_DIR, 'dist-installers', 'macos', 'SpiciRnD-macOS.dmg'),
    envUrlKey: 'SPICI_MAC_DOWNLOAD_URL'
  },
  windows: {
    filename: 'SpiciRnD-Setup.exe',
    contentType: 'application/vnd.microsoft.portable-executable',
    localPath: path.join(ROOT_DIR, 'dist-installers', 'windows', 'SpiciRnD-Setup.exe'),
    envUrlKey: 'SPICI_WIN_DOWNLOAD_URL'
  },
  android: {
    filename: 'SpiciRnD-mobile.apk',
    contentType: 'application/vnd.android.package-archive',
    localPath: path.join(ROOT_DIR, 'dist-installers', 'android', 'SpiciRnD-mobile.apk'),
    envUrlKey: 'SPICI_ANDROID_DOWNLOAD_URL'
  }
};

function sanitizeHttpUrl(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function getReleaseUrl(platformKey) {
  const meta = INSTALLERS[platformKey];
  if (!meta) return '';
  const fromEnv = sanitizeHttpUrl(process.env[meta.envUrlKey]);
  if (fromEnv) return fromEnv;
  const repo = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(DEFAULT_RELEASE_REPO)
    ? DEFAULT_RELEASE_REPO
    : 'spicirnd/Spici-rnd';
  return `https://github.com/${repo}/releases/latest/download/${meta.filename}`;
}

function buildUpstreamHeaders(targetUrl) {
  const headers = { 'User-Agent': 'SpiciRnD-Server/1.0' };
  const ghToken = String(process.env.GITHUB_TOKEN || '').trim();
  if (ghToken) {
    try {
      const host = new URL(targetUrl).hostname;
      if (host === 'github.com' || host === 'api.github.com') {
        headers.Authorization = `Bearer ${ghToken}`;
      }
    } catch {
      /* ignore invalid url */
    }
  }
  return headers;
}

function setAttachmentHeaders(res, meta, contentLength) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', meta.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${meta.filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Accept-Ranges', 'bytes');
  if (contentLength && /^\d+$/.test(String(contentLength))) {
    res.setHeader('Content-Length', String(contentLength));
  }
}

function sendNotReady(req, res, meta) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const payload = {
    success: false,
    code: 'INSTALLER_NOT_READY',
    filename: meta.filename,
    error: `${meta.filename} is not published yet. Push a version tag (e.g. v1.0.1) to build and publish all native installers.`
  };
  if (req.method === 'HEAD') {
    return res.status(404).end();
  }
  return res.status(404).json(payload);
}

async function checkRemoteAvailable(url) {
  const now = Date.now();
  const cached = headCache.get(url);
  if (cached && now - cached.ts < HEAD_CACHE_TTL_MS) {
    return cached;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REMOTE_TIMEOUT_MS);
  try {
    const resp = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
      headers: buildUpstreamHeaders(url)
    });
    const entry = {
      ts: now,
      ok: resp.ok,
      contentLength: resp.headers.get('content-length') || ''
    };
    headCache.set(url, entry);
    return entry;
  } catch {
    const entry = { ts: now, ok: false, contentLength: '' };
    headCache.set(url, entry);
    return entry;
  } finally {
    clearTimeout(timer);
  }
}

function serveInstaller(platformKey) {
  const meta = INSTALLERS[platformKey];
  return async (req, res) => {
    if (fs.existsSync(meta.localPath)) {
      const stat = fs.statSync(meta.localPath);
      setAttachmentHeaders(res, meta, stat.size);
      if (req.method === 'HEAD') {
        return res.status(200).end();
      }
      return res.sendFile(meta.localPath, (err) => {
        if (err && !res.headersSent) {
          return res.status(500).json({ success: false, error: 'Failed to send installer.' });
        }
      });
    }

    const upstreamUrl = getReleaseUrl(platformKey);
    if (!upstreamUrl) {
      return sendNotReady(req, res, meta);
    }

    if (req.method === 'HEAD') {
      const probe = await checkRemoteAvailable(upstreamUrl);
      if (!probe.ok) return sendNotReady(req, res, meta);
      setAttachmentHeaders(res, meta, probe.contentLength);
      return res.status(200).end();
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REMOTE_TIMEOUT_MS);
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    try {
      const upstream = await fetch(upstreamUrl, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: buildUpstreamHeaders(upstreamUrl)
      });
      clearTimeout(timer);

      if (!upstream.ok || !upstream.body) {
        return sendNotReady(req, res, meta);
      }

      setAttachmentHeaders(res, meta, upstream.headers.get('content-length') || '');
      const nodeStream = Readable.fromWeb(upstream.body);
      nodeStream.on('error', () => {
        if (!res.headersSent) {
          res.status(502).json({ success: false, error: 'Download interrupted.' });
        } else {
          res.end();
        }
      });
      return nodeStream.pipe(res);
    } catch {
      clearTimeout(timer);
      return sendNotReady(req, res, meta);
    }
  };
}

router.get('/downloads/mac', serveInstaller('mac'));
router.head('/downloads/mac', serveInstaller('mac'));
router.get('/downloads/windows', serveInstaller('windows'));
router.head('/downloads/windows', serveInstaller('windows'));
router.get('/downloads/android', serveInstaller('android'));
router.head('/downloads/android', serveInstaller('android'));

router.get('/api/app-version', (req, res) => {
  const version = String(process.env.SPICI_APP_VERSION || pkg.version || '1.0.0').trim();
  const minVersion = String(process.env.SPICI_APP_MIN_VERSION || version).trim();
  const releaseNotes = String(
    process.env.SPICI_APP_RELEASE_NOTES ||
      'Latest Spici R&D performance, voice, and OTA stability updates.'
  ).trim();
  const origin = `${req.protocol}://${req.get('host') || ''}`;
  const envApkUrl = sanitizeHttpUrl(process.env.SPICI_ANDROID_DOWNLOAD_URL);
  const apkUrl = envApkUrl || (req.get('host') ? `${origin}/downloads/android` : getReleaseUrl('android'));

  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  return res.json({
    version,
    minVersion,
    apkUrl,
    macUrl: req.get('host') ? `${origin}/downloads/mac` : getReleaseUrl('mac'),
    windowsUrl: req.get('host') ? `${origin}/downloads/windows` : getReleaseUrl('windows'),
    localReady: {
      mac: fs.existsSync(INSTALLERS.mac.localPath),
      windows: fs.existsSync(INSTALLERS.windows.localPath),
      android: fs.existsSync(INSTALLERS.android.localPath)
    },
    releaseNotes
  });
});

module.exports = router;
