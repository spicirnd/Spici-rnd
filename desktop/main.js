const { app, BrowserWindow, ipcMain, shell, systemPreferences, session } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

if (process.argv.includes('--fly-high')) {
  const candidates = [
    path.join(process.resourcesPath || '', 'fly-high', 'app', 'main.js'),
    path.join(__dirname, '..', 'native', 'fly-high', 'desktop', 'app', 'main.js')
  ];
  const entry = candidates.find((p) => p && fs.existsSync(p));
  if (!entry) {
    console.error('Bundled Fly High engine not found.');
    app.exit(1);
    return;
  }
  app.setName('SPICI Fly High');
  app.setPath('userData', path.join(app.getPath('appData'), 'SPICI Fly High'));
  app.setPath('sessionData', path.join(app.getPath('appData'), 'SPICI Fly High'));
  require(entry);
  return;
}

let flyHighChild = null;

const UPDATE_INTERVAL_MS = 4 * 60 * 60 * 1000;
const PROTOCOL_SCHEME = 'spicirnd';

let mainWindow = null;
let updateTimer = null;
let autoUpdater = null;

function loadAppUrl() {
  const envUrl = String(process.env.SPICI_APP_URL || '').trim();
  if (envUrl) return envUrl;
  try {
    const cfgPath = path.join(__dirname, 'config.json');
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    if (cfg && typeof cfg.appUrl === 'string' && cfg.appUrl.trim()) {
      return cfg.appUrl.trim();
    }
  } catch {
    /* fallback below */
  }
  return 'https://spici-rnd-production.up.railway.app';
}

const APP_URL = loadAppUrl();
let APP_ORIGIN = '';
try {
  APP_ORIGIN = new URL(APP_URL).origin;
} catch {
  APP_ORIGIN = 'https://spici-rnd-production.up.railway.app';
}

function getPrefsPath() {
  return path.join(app.getPath('userData'), 'prefs.json');
}

function readPrefs() {
  try {
    return JSON.parse(fs.readFileSync(getPrefsPath(), 'utf8')) || {};
  } catch {
    return {};
  }
}

function writePrefs(nextPrefs) {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(getPrefsPath(), JSON.stringify(nextPrefs, null, 2), 'utf8');
  } catch {
    /* ignore write error */
  }
}

function isTrustedOrigin(rawUrl) {
  if (!rawUrl) return false;
  try {
    return new URL(rawUrl).origin === APP_ORIGIN;
  } catch {
    return false;
  }
}

function emitUpdateEvent(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('spici:update-event', payload);
  }
}

function handleDeepLink(rawLink) {
  if (!rawLink || !String(rawLink).startsWith(`${PROTOCOL_SCHEME}://`)) return;
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
  mainWindow.webContents.send('spici:deep-link', String(rawLink));
  try {
    const parsed = new URL(rawLink);
    const routePath = `/${parsed.hostname}${parsed.pathname}${parsed.search}`.replace(/\/+/g, '/');
    if (routePath.startsWith('/') && !routePath.startsWith('//')) {
      mainWindow.loadURL(`${APP_ORIGIN}${routePath}`);
    }
  } catch {
    /* ignore malformed deep link */
  }
}

function setupPermissions() {
  const defaultSession = session.defaultSession;
  defaultSession.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    const origin = requestingOrigin || (webContents && webContents.getURL()) || '';
    if (!isTrustedOrigin(origin)) return false;
    return permission === 'media' || permission === 'notifications';
  });
  defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const url = (webContents && webContents.getURL()) || '';
    if (isTrustedOrigin(url) && (permission === 'media' || permission === 'notifications')) {
      return callback(true);
    }
    return callback(false);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: 'Spici R&D',
    backgroundColor: '#0f172a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true
    }
  });

  const ua = `${mainWindow.webContents.getUserAgent()} SpiciRnDDesktop/${app.getVersion()}`;
  mainWindow.webContents.setUserAgent(ua);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isTrustedOrigin(url)) {
      return { action: 'allow' };
    }
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('file://')) return;
    if (!isTrustedOrigin(url) && /^https?:\/\//i.test(url)) {
      event.preventDefault();
      shell.openExternal(url).catch(() => {});
    }
  });

  mainWindow.webContents.on('did-fail-load', (event, errorCode, _desc, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    if (validatedURL && validatedURL.startsWith('file://')) return;
    mainWindow.loadFile(path.join(__dirname, 'offline.html'), {
      query: { url: APP_URL }
    }).catch(() => {});
  });

  mainWindow.loadURL(APP_URL).catch(() => {
    mainWindow.loadFile(path.join(__dirname, 'offline.html'), {
      query: { url: APP_URL }
    }).catch(() => {});
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpc() {
  ipcMain.handle('spici:get-version', () => app.getVersion());

  ipcMain.handle('spici:get-pref', (_event, key) => {
    if (typeof key !== 'string' || !key) return null;
    const prefs = readPrefs();
    return Object.prototype.hasOwnProperty.call(prefs, key) ? prefs[key] : null;
  });

  ipcMain.handle('spici:set-pref', (_event, key, value) => {
    if (typeof key !== 'string' || !key) return false;
    const prefs = readPrefs();
    prefs[key] = value;
    writePrefs(prefs);
    return true;
  });

  ipcMain.handle('spici:check-accessibility', () => {
    if (process.platform === 'darwin') {
      return {
        supported: true,
        granted: systemPreferences.isTrustedAccessibilityClient(false)
      };
    }
    return { supported: process.platform === 'win32', granted: false };
  });

  ipcMain.handle('spici:open-accessibility', async () => {
    if (process.platform === 'darwin') {
      const granted = systemPreferences.isTrustedAccessibilityClient(true);
      await shell.openExternal(
        'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'
      );
      return { supported: true, granted };
    }
    if (process.platform === 'win32') {
      await shell.openExternal('ms-settings:easeofaccess');
      return { supported: true, granted: false };
    }
    return { supported: false, granted: false };
  });

  function compareSemver(a, b) {
    const pa = String(a || '').replace(/^v/i, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
    const pb = String(b || '').replace(/^v/i, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
      const va = pa[i] || 0;
      const vb = pb[i] || 0;
      if (va !== vb) return va > vb ? 1 : -1;
    }
    return 0;
  }

  ipcMain.handle('spici:check-for-updates', async () => {
    const currentVersion = app.getVersion();
    let latestVersion = currentVersion;
    let updateAvailable = false;
    let error = '';
    if (autoUpdater && app.isPackaged) {
      try {
        const res = await autoUpdater.checkForUpdates();
        if (res && res.updateInfo && res.updateInfo.version) {
          latestVersion = String(res.updateInfo.version).replace(/^v/i, '');
          updateAvailable = compareSemver(latestVersion, currentVersion) > 0;
          return { checked: true, currentVersion, latestVersion, updateAvailable, autoUpdater: true };
        }
      } catch (err) {
        error = err && err.message ? err.message : 'Updater check failed';
      }
    }
    try {
      const gh = await fetch('https://api.github.com/repos/spicirnd/Spici-rnd/releases/latest', {
        headers: { 'User-Agent': `SpiciRnDDesktop/${currentVersion}` }
      });
      if (gh.ok) {
        const info = await gh.json();
        latestVersion = String((info && info.tag_name) || currentVersion).replace(/^v/i, '');
        updateAvailable = compareSemver(latestVersion, currentVersion) > 0;
        return { checked: true, currentVersion, latestVersion, updateAvailable, autoUpdater: false, autoUpdaterError: error };
      }
    } catch (err) {
      error = error || (err && err.message ? err.message : 'Update check failed');
    }
    return { checked: false, currentVersion, error: error || 'Update check failed' };
  });

  ipcMain.handle('spici:install-update', () => {
    if (autoUpdater && app.isPackaged) {
      autoUpdater.quitAndInstall(true, true);
      return true;
    }
    return false;
  });

  ipcMain.handle('spici:retry-load', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.loadURL(APP_URL).catch(() => {});
    }
  });

  function resolveFlyHighTarget() {
    const candidates = [
      path.join(process.resourcesPath || '', 'fly-high'),
      path.join(__dirname, '..', 'native', 'fly-high', 'desktop')
    ];
    for (const dir of candidates) {
      if (!dir) continue;
      const bundledExe = path.join(dir, 'SpiciFlyHigh.exe');
      if (process.platform === 'win32' && fs.existsSync(bundledExe)) {
        return { mode: 'exe', exe: bundledExe, cwd: dir };
      }
      const entry = path.join(dir, 'app', 'main.js');
      if (fs.existsSync(entry)) {
        return { mode: 'electron', entry, cwd: dir };
      }
    }
    return null;
  }

  ipcMain.handle('spici:fly-high-status', () => {
    const target = resolveFlyHighTarget();
    return {
      available: Boolean(target),
      running: Boolean(flyHighChild && !flyHighChild.killed && flyHighChild.exitCode === null),
      platform: process.platform
    };
  });

  ipcMain.handle('spici:launch-fly-high', () => {
    if (flyHighChild && !flyHighChild.killed && flyHighChild.exitCode === null) {
      return { ok: true, launched: false, alreadyRunning: true };
    }
    const target = resolveFlyHighTarget();
    if (!target) return { ok: false, reason: 'not_bundled' };
    try {
      const env = { ...process.env };
      delete env.ELECTRON_RUN_AS_NODE;
      const localElectron = path.join(target.cwd, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
      if (target.mode === 'exe') {
        flyHighChild = spawn(target.exe, [], { cwd: target.cwd, detached: true, stdio: 'ignore', env });
      } else if (!app.isPackaged && fs.existsSync(localElectron)) {
        flyHighChild = spawn(localElectron, [target.cwd], { cwd: target.cwd, detached: true, stdio: 'ignore', env });
      } else {
        flyHighChild = spawn(process.execPath, ['--fly-high'], { cwd: target.cwd, detached: true, stdio: 'ignore', env });
      }
      flyHighChild.on('exit', () => { flyHighChild = null; });
      flyHighChild.unref();
      return { ok: true, launched: true };
    } catch (err) {
      flyHighChild = null;
      return { ok: false, reason: err && err.message ? err.message : 'launch_failed' };
    }
  });
}

function setupAutoUpdater() {
  if (!app.isPackaged) return;
  try {
    ({ autoUpdater } = require('electron-updater'));
  } catch {
    return;
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;

  autoUpdater.on('checking-for-update', () => emitUpdateEvent({ type: 'checking' }));
  autoUpdater.on('update-available', (info) =>
    emitUpdateEvent({ type: 'available', version: info && info.version })
  );
  autoUpdater.on('update-not-available', (info) =>
    emitUpdateEvent({ type: 'not-available', version: info && info.version })
  );
  autoUpdater.on('download-progress', (progress) =>
    emitUpdateEvent({ type: 'progress', percent: Math.round((progress && progress.percent) || 0) })
  );
  autoUpdater.on('update-downloaded', (info) =>
    emitUpdateEvent({ type: 'downloaded', version: info && info.version })
  );
  autoUpdater.on('error', (err) =>
    emitUpdateEvent({ type: 'error', message: err && err.message ? err.message : 'Update error' })
  );

  const runCheck = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(runCheck, 8000);
  updateTimer = setInterval(runCheck, UPDATE_INTERVAL_MS);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  if (process.defaultApp && process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(PROTOCOL_SCHEME, process.execPath, [path.resolve(process.argv[1])]);
  } else {
    app.setAsDefaultProtocolClient(PROTOCOL_SCHEME);
  }

  app.on('second-instance', (_event, argv) => {
    const deepLink = argv.find((arg) => String(arg).startsWith(`${PROTOCOL_SCHEME}://`));
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
    if (deepLink) handleDeepLink(deepLink);
  });

  app.on('open-url', (event, url) => {
    event.preventDefault();
    handleDeepLink(url);
  });

  app.whenReady().then(() => {
    setupPermissions();
    registerIpc();
    createWindow();
    setupAutoUpdater();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('before-quit', () => {
    if (updateTimer) clearInterval(updateTimer);
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
