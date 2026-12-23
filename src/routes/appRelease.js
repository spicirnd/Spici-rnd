const express = require('express');
const fs = require('fs');
const path = require('path');

const router = express.Router();
const pkg = require('../../package.json');

const ROOT_DIR = path.join(__dirname, '..', '..');
const DEFAULT_RELEASE_REPO = process.env.GITHUB_RELEASE_REPO || 'spicirnd/Spici-rnd';

const INSTALLERS = {
  mac: {
    filename: 'SpiciRnD-macOS.dmg',
    contentType: 'application/x-apple-diskimage',
    localPath: path.join(ROOT_DIR, 'dist-installers', 'macos', 'SpiciRnD-macOS.dmg'),
    envUrlKey: 'SPICI_MAC_DOWNLOAD_URL'
  },
  windows: {
    filename: 'SpiciRnD-Setup.msi',
    contentType: 'application/x-msi',
    localPath: path.join(ROOT_DIR, 'dist-installers', 'windows', 'SpiciRnD-Setup.msi'),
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

function serveInstaller(platformKey) {
  const meta = INSTALLERS[platformKey];
  return (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${meta.filename}"`);
    res.setHeader('Cache-Control', 'no-store');

    if (fs.existsSync(meta.localPath)) {
      res.setHeader('Content-Type', meta.contentType);
      return res.sendFile(meta.localPath, (err) => {
        if (err && !res.headersSent) {
          return res.status(500).json({ success: false, error: 'Failed to send installer.' });
        }
      });
    }

    const redirectUrl = getReleaseUrl(platformKey);
    if (!redirectUrl) {
      return res.status(404).json({ success: false, error: `${meta.filename} is not available yet.` });
    }
    return res.redirect(302, redirectUrl);
  };
}

router.get('/downloads/mac', serveInstaller('mac'));
router.get('/downloads/windows', serveInstaller('windows'));
router.get('/downloads/android', serveInstaller('android'));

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
    releaseNotes
  });
});

module.exports = router;
