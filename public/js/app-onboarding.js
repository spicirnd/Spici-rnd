(function () {
  'use strict';

  const SKIP_DOWNLOAD_KEY = 'spici_skip_app_prompt';
  const PERMISSIONS_DONE_KEY = 'spici_onboarding_permissions_done';

  const PLATFORMS = [
    {
      id: 'mac',
      label: 'Mac',
      ext: '.dmg',
      filename: 'SpiciRnD-macOS.dmg',
      href: '/downloads/mac',
      subtitle: 'macOS (Apple Silicon & Intel)'
    },
    {
      id: 'windows',
      label: 'Windows',
      ext: '.msi',
      filename: 'SpiciRnD-Setup.msi',
      href: '/downloads/windows',
      subtitle: 'Windows 10/11 (x64)'
    },
    {
      id: 'android',
      label: 'Android',
      ext: '.apk',
      filename: 'SpiciRnD-mobile.apk',
      href: '/downloads/android',
      subtitle: 'Android Mobile APK'
    }
  ];

  function safeStorageGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function safeStorageSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      /* ignore storage errors */
    }
  }

  function getCapacitorNativePlugin() {
    const cap = window.Capacitor;
    if (!cap || !cap.Plugins) return null;
    return cap.Plugins.SpiciNative || null;
  }

  function isDesktopApp() {
    if (window.spiciDesktop && window.spiciDesktop.isNative) return true;
    const ua = navigator.userAgent || '';
    return /SpiciRnDDesktop|Electron\//i.test(ua);
  }

  function isAndroidNativeApp() {
    const cap = window.Capacitor;
    if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) {
      return true;
    }
    if (getCapacitorNativePlugin()) return true;
    return /SpiciRnDAndroid/i.test(navigator.userAgent || '');
  }

  function isNativeApp() {
    return isDesktopApp() || isAndroidNativeApp();
  }

  function detectOS() {
    const uaDataPlatform = (navigator.userAgentData && navigator.userAgentData.platform) || '';
    const ua = navigator.userAgent || '';
    const legacyPlatform = navigator.platform || '';
    const combined = `${uaDataPlatform} ${ua} ${legacyPlatform}`.toLowerCase();

    if (combined.includes('android')) return 'android';
    if (combined.includes('mac') || combined.includes('darwin')) return 'mac';
    if (combined.includes('win')) return 'windows';
    return 'other';
  }

  function compareSemver(a, b) {
    const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i += 1) {
      const va = pa[i] || 0;
      const vb = pb[i] || 0;
      if (va > vb) return 1;
      if (va < vb) return -1;
    }
    return 0;
  }

  function injectStyles() {
    if (document.getElementById('spici-onboarding-styles')) return;
    const style = document.createElement('style');
    style.id = 'spici-onboarding-styles';
    style.textContent = `
      .spici-onb-backdrop {
        position: fixed;
        inset: 0;
        z-index: 10050;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
        background: rgba(2, 6, 23, 0.72);
        backdrop-filter: blur(8px);
      }
      .spici-onb-card {
        width: 100%;
        max-width: 460px;
        border-radius: 20px;
        border: 1px solid rgba(148, 163, 184, 0.25);
        background: linear-gradient(160deg, rgba(15, 23, 42, 0.97), rgba(30, 41, 59, 0.96));
        color: #f8fafc;
        padding: 24px;
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.45);
        font-family: inherit;
      }
      .spici-onb-title {
        margin: 0 0 6px;
        font-size: 20px;
        font-weight: 800;
        letter-spacing: -0.02em;
      }
      .spici-onb-sub {
        margin: 0 0 18px;
        font-size: 13px;
        line-height: 1.5;
        color: #cbd5e1;
      }
      .spici-onb-list {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .spici-dl-btn {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        width: 100%;
        padding: 12px 14px;
        border-radius: 14px;
        border: 1px solid rgba(148, 163, 184, 0.28);
        background: rgba(255, 255, 255, 0.04);
        color: #f8fafc;
        text-decoration: none;
        cursor: pointer;
        transition: transform 0.12s ease, border-color 0.12s ease, background 0.12s ease;
        box-sizing: border-box;
      }
      .spici-dl-btn:hover {
        border-color: rgba(34, 211, 238, 0.7);
        background: rgba(34, 211, 238, 0.1);
        transform: translateY(-1px);
      }
      .spici-dl-btn.is-recommended {
        border-color: rgba(245, 176, 65, 0.9);
        background: linear-gradient(90deg, rgba(245, 176, 65, 0.18), rgba(34, 211, 238, 0.12));
        box-shadow: 0 0 0 1px rgba(245, 176, 65, 0.35);
      }
      .spici-dl-meta {
        display: flex;
        flex-direction: column;
        text-align: left;
      }
      .spici-dl-name {
        font-size: 14px;
        font-weight: 700;
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .spici-dl-file {
        font-size: 11px;
        color: #94a3b8;
        margin-top: 2px;
      }
      .spici-badge {
        display: inline-flex;
        align-items: center;
        border-radius: 999px;
        padding: 2px 8px;
        font-size: 10px;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        background: #f5b041;
        color: #0f172a;
      }
      .spici-onb-primary {
        width: 100%;
        border: none;
        border-radius: 12px;
        padding: 12px 16px;
        font-size: 13px;
        font-weight: 800;
        color: #0f172a;
        background: linear-gradient(90deg, #f5b041, #22d3ee);
        cursor: pointer;
      }
      .spici-onb-secondary {
        width: 100%;
        margin-top: 10px;
        border: 1px solid rgba(148, 163, 184, 0.32);
        border-radius: 12px;
        padding: 11px 16px;
        font-size: 13px;
        font-weight: 700;
        color: #e2e8f0;
        background: rgba(255, 255, 255, 0.04);
        cursor: pointer;
      }
      .spici-onb-secondary:hover {
        background: rgba(255, 255, 255, 0.1);
      }
      .spici-onb-row {
        display: flex;
        gap: 8px;
        margin-top: 10px;
      }
      .spici-onb-chip {
        flex: 1;
        border: 1px solid rgba(148, 163, 184, 0.28);
        border-radius: 10px;
        padding: 9px 10px;
        font-size: 12px;
        font-weight: 600;
        color: #e2e8f0;
        background: rgba(255, 255, 255, 0.04);
        cursor: pointer;
      }
      .spici-onb-status {
        margin: 12px 0 0;
        font-size: 12px;
        color: #67e8f9;
        min-height: 16px;
      }
      .spici-update-banner {
        position: fixed;
        right: 16px;
        bottom: 84px;
        z-index: 10060;
        max-width: 340px;
        border-radius: 16px;
        border: 1px solid rgba(34, 211, 238, 0.45);
        background: rgba(15, 23, 42, 0.96);
        color: #f8fafc;
        padding: 14px 16px;
        box-shadow: 0 18px 44px rgba(0, 0, 0, 0.42);
      }
      .spici-update-title {
        font-size: 13px;
        font-weight: 800;
        margin: 0 0 4px;
      }
      .spici-update-text {
        font-size: 12px;
        color: #cbd5e1;
        margin: 0 0 10px;
        line-height: 1.4;
      }
      .spici-update-actions {
        display: flex;
        gap: 8px;
      }
    `;
    document.head.appendChild(style);
  }

  function closeElementById(id) {
    const el = document.getElementById(id);
    if (el) el.remove();
  }

  function showPostLoginPrompt() {
    if (isNativeApp()) return false;
    if (safeStorageGet(SKIP_DOWNLOAD_KEY) === 'true') return false;
    if (document.getElementById('spici-app-download-modal')) return true;

    injectStyles();
    const detectedOs = detectOS();

    const backdrop = document.createElement('div');
    backdrop.id = 'spici-app-download-modal';
    backdrop.className = 'spici-onb-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-labelledby', 'spici-download-title');

    const card = document.createElement('div');
    card.className = 'spici-onb-card';

    const title = document.createElement('h2');
    title.id = 'spici-download-title';
    title.className = 'spici-onb-title';
    title.textContent = 'Get the Spici R&D App';

    const subtitle = document.createElement('p');
    subtitle.className = 'spici-onb-sub';
    subtitle.textContent = 'Download the native app for faster @spici Voice Mode, automatic updates, and OS notifications.';

    const list = document.createElement('div');
    list.className = 'spici-onb-list';

    const statusEl = document.createElement('p');
    statusEl.id = 'spici-download-status';
    statusEl.className = 'spici-onb-status';

    function triggerDirectDownload(platform) {
      statusEl.textContent = `Starting ${platform.filename} download...`;
      if (window.location && typeof window.location.assign === 'function') {
        window.location.assign(platform.href);
        return;
      }
      const dl = document.createElement('a');
      dl.href = platform.href;
      dl.setAttribute('download', platform.filename);
      document.body.appendChild(dl);
      dl.click();
      dl.remove();
    }

    PLATFORMS.forEach((platform) => {
      const isRec = detectedOs === platform.id;
      const link = document.createElement('a');
      link.href = platform.href;
      link.setAttribute('download', platform.filename);
      link.setAttribute('data-platform', platform.id);
      link.className = isRec ? 'spici-dl-btn is-recommended' : 'spici-dl-btn';

      link.addEventListener('click', async (event) => {
        event.preventDefault();
        statusEl.textContent = `Preparing ${platform.filename}...`;
        try {
          const check = await fetch(platform.href, { method: 'HEAD', cache: 'no-store' });
          if (check.ok) {
            triggerDirectDownload(platform);
            return;
          }
          statusEl.textContent = `${platform.filename} is not published yet. Push a new v*.*.* release tag to publish all installers.`;
        } catch {
          statusEl.textContent = `Unable to reach download server for ${platform.filename}.`;
        }
      });

      const meta = document.createElement('span');
      meta.className = 'spici-dl-meta';

      const nameRow = document.createElement('span');
      nameRow.className = 'spici-dl-name';
      nameRow.textContent = `${platform.label} (${platform.ext})`;

      if (isRec) {
        const badge = document.createElement('span');
        badge.className = 'spici-badge';
        badge.textContent = 'Recommended';
        nameRow.appendChild(badge);
      }

      const fileNote = document.createElement('span');
      fileNote.className = 'spici-dl-file';
      fileNote.textContent = `${platform.subtitle} · ${platform.filename}`;

      meta.appendChild(nameRow);
      meta.appendChild(fileNote);

      const actionLabel = document.createElement('span');
      actionLabel.style.fontSize = '12px';
      actionLabel.style.fontWeight = '700';
      actionLabel.style.color = isRec ? '#f5b041' : '#67e8f9';
      actionLabel.textContent = 'Download';

      link.appendChild(meta);
      link.appendChild(actionLabel);
      list.appendChild(link);
    });

    const continueBtn = document.createElement('button');
    continueBtn.type = 'button';
    continueBtn.id = 'spici-continue-browser-btn';
    continueBtn.className = 'spici-onb-secondary';
    continueBtn.textContent = 'Continue in Browser';
    continueBtn.addEventListener('click', () => {
      safeStorageSet(SKIP_DOWNLOAD_KEY, 'true');
      closeElementById('spici-app-download-modal');
      if (window.location.pathname === '/login') {
        try {
          window.history.replaceState(null, '', '/');
        } catch {
          window.location.assign('/');
        }
      }
    });

    card.appendChild(title);
    card.appendChild(subtitle);
    card.appendChild(list);
    card.appendChild(statusEl);
    card.appendChild(continueBtn);
    backdrop.appendChild(card);

    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) {
        closeElementById('spici-app-download-modal');
      }
    });

    document.body.appendChild(backdrop);
    return true;
  }

  async function isPermissionsOnboardingDone() {
    if (safeStorageGet(PERMISSIONS_DONE_KEY) === 'true') return true;
    if (window.spiciDesktop && typeof window.spiciDesktop.getPref === 'function') {
      try {
        const val = await window.spiciDesktop.getPref(PERMISSIONS_DONE_KEY);
        if (val === true || val === 'true') {
          safeStorageSet(PERMISSIONS_DONE_KEY, 'true');
          return true;
        }
      } catch {
        /* ignore */
      }
    }
    const prefs = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Preferences;
    if (prefs && typeof prefs.get === 'function') {
      try {
        const res = await prefs.get({ key: PERMISSIONS_DONE_KEY });
        if (res && res.value === 'true') {
          safeStorageSet(PERMISSIONS_DONE_KEY, 'true');
          return true;
        }
      } catch {
        /* ignore */
      }
    }
    return false;
  }

  async function markPermissionsOnboardingDone() {
    safeStorageSet(PERMISSIONS_DONE_KEY, 'true');
    if (window.spiciDesktop && typeof window.spiciDesktop.setPref === 'function') {
      try {
        await window.spiciDesktop.setPref(PERMISSIONS_DONE_KEY, true);
      } catch {
        /* ignore */
      }
    }
    const prefs = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Preferences;
    if (prefs && typeof prefs.set === 'function') {
      try {
        await prefs.set({ key: PERMISSIONS_DONE_KEY, value: 'true' });
      } catch {
        /* ignore */
      }
    }
  }

  async function maybeShowPermissionsOnboarding() {
    if (!isNativeApp()) return false;
    if (await isPermissionsOnboardingDone()) return false;
    if (document.getElementById('spici-permissions-onboarding-modal')) return true;

    injectStyles();
    const backdrop = document.createElement('div');
    backdrop.id = 'spici-permissions-onboarding-modal';
    backdrop.className = 'spici-onb-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');

    const card = document.createElement('div');
    card.className = 'spici-onb-card';

    const title = document.createElement('h2');
    title.className = 'spici-onb-title';
    title.textContent = 'Enable Accessibility & Permissions';

    const sub = document.createElement('p');
    sub.className = 'spici-onb-sub';
    sub.textContent = 'Grant Accessibility, Microphone, and Notification access for smooth @spici Voice Mode, assistive features, and background alerts.';

    const status = document.createElement('p');
    status.className = 'spici-onb-status';

    const accBtn = document.createElement('button');
    accBtn.type = 'button';
    accBtn.id = 'spici-enable-accessibility-btn';
    accBtn.className = 'spici-onb-primary';
    accBtn.textContent = 'Enable Accessibility';
    accBtn.addEventListener('click', async () => {
      try {
        if (window.spiciDesktop && typeof window.spiciDesktop.openAccessibilitySettings === 'function') {
          await window.spiciDesktop.openAccessibilitySettings();
          status.textContent = 'Opened system Accessibility settings.';
          return;
        }
        const nativePlugin = getCapacitorNativePlugin();
        if (nativePlugin && typeof nativePlugin.openAccessibilitySettings === 'function') {
          await nativePlugin.openAccessibilitySettings();
          status.textContent = 'Opened Android Accessibility settings.';
          return;
        }
        status.textContent = 'Open system Settings > Accessibility to enable Spici R&D.';
      } catch {
        status.textContent = 'Could not open Accessibility settings automatically.';
      }
    });

    const row = document.createElement('div');
    row.className = 'spici-onb-row';

    const micBtn = document.createElement('button');
    micBtn.type = 'button';
    micBtn.className = 'spici-onb-chip';
    micBtn.textContent = 'Allow Microphone';
    micBtn.addEventListener('click', async () => {
      try {
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          stream.getTracks().forEach((t) => t.stop());
          status.textContent = 'Microphone access enabled for @spici Voice Mode.';
        } else {
          status.textContent = 'Microphone permission unavailable in this WebView.';
        }
      } catch {
        status.textContent = 'Microphone permission was declined.';
      }
    });

    const notifBtn = document.createElement('button');
    notifBtn.type = 'button';
    notifBtn.className = 'spici-onb-chip';
    notifBtn.textContent = 'Allow Notifications';
    notifBtn.addEventListener('click', async () => {
      try {
        const nativePlugin = getCapacitorNativePlugin();
        if (nativePlugin && typeof nativePlugin.requestNotificationPermission === 'function') {
          await nativePlugin.requestNotificationPermission();
          status.textContent = 'Notification permission requested.';
          return;
        }
        if (typeof Notification !== 'undefined' && typeof Notification.requestPermission === 'function') {
          const res = await Notification.requestPermission();
          status.textContent = res === 'granted' ? 'Notifications enabled.' : `Notifications: ${res}.`;
          return;
        }
        status.textContent = 'Notification API unavailable.';
      } catch {
        status.textContent = 'Could not request notification permission.';
      }
    });

    row.appendChild(micBtn);
    row.appendChild(notifBtn);

    const skipBtn = document.createElement('button');
    skipBtn.type = 'button';
    skipBtn.id = 'spici-skip-permissions-btn';
    skipBtn.className = 'spici-onb-secondary';
    skipBtn.textContent = 'Skip for Now / Continue';
    skipBtn.addEventListener('click', async () => {
      await markPermissionsOnboardingDone();
      closeElementById('spici-permissions-onboarding-modal');
    });

    card.appendChild(title);
    card.appendChild(sub);
    card.appendChild(accBtn);
    card.appendChild(row);
    card.appendChild(status);
    card.appendChild(skipBtn);
    backdrop.appendChild(card);
    document.body.appendChild(backdrop);
    return true;
  }

  function showUpdateBanner({ title, message, primaryLabel, onPrimary }) {
    injectStyles();
    closeElementById('spici-ota-update-banner');

    const banner = document.createElement('div');
    banner.id = 'spici-ota-update-banner';
    banner.className = 'spici-update-banner';

    const h = document.createElement('p');
    h.className = 'spici-update-title';
    h.textContent = title;

    const p = document.createElement('p');
    p.className = 'spici-update-text';
    p.textContent = message;

    const actions = document.createElement('div');
    actions.className = 'spici-update-actions';

    if (primaryLabel && typeof onPrimary === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'spici-onb-primary';
      btn.style.padding = '8px 12px';
      btn.textContent = primaryLabel;
      btn.addEventListener('click', onPrimary);
      actions.appendChild(btn);
    }

    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'spici-onb-chip';
    dismiss.style.flex = '0 0 auto';
    dismiss.textContent = 'Later';
    dismiss.addEventListener('click', () => closeElementById('spici-ota-update-banner'));
    actions.appendChild(dismiss);

    banner.appendChild(h);
    banner.appendChild(p);
    banner.appendChild(actions);
    document.body.appendChild(banner);
  }

  function initDesktopUpdaterListener() {
    if (!window.spiciDesktop || typeof window.spiciDesktop.onUpdateEvent !== 'function') return;
    window.spiciDesktop.onUpdateEvent((payload) => {
      if (!payload || !payload.type) return;
      if (payload.type === 'downloaded') {
        showUpdateBanner({
          title: `Update ${payload.version || ''} Ready`,
          message: 'A new version of Spici R&D has been downloaded. Restart now to apply it.',
          primaryLabel: 'Restart & Update',
          onPrimary: () => window.spiciDesktop.installUpdate()
        });
      }
    });
  }

  async function checkAndroidApkUpdate() {
    if (!isAndroidNativeApp()) return;
    const nativePlugin = getCapacitorNativePlugin();
    let currentVersion = '1.0.0';
    try {
      if (nativePlugin && typeof nativePlugin.getAppVersion === 'function') {
        const info = await nativePlugin.getAppVersion();
        if (info && info.version) currentVersion = String(info.version);
      } else if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
        const info = await window.Capacitor.Plugins.App.getInfo();
        if (info && info.version) currentVersion = String(info.version);
      }
    } catch {
      /* fallback to default version */
    }

    try {
      const res = await fetch('/api/app-version', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (!data || !data.version || !data.apkUrl) return;
      if (compareSemver(data.version, currentVersion) > 0) {
        showUpdateBanner({
          title: `Update Available (v${data.version})`,
          message: data.releaseNotes || 'A newer Spici R&D Android app is available.',
          primaryLabel: 'Download & Install',
          onPrimary: async () => {
            if (nativePlugin && typeof nativePlugin.downloadAndInstallApk === 'function') {
              await nativePlugin.downloadAndInstallApk({ url: data.apkUrl });
            } else {
              window.location.href = data.apkUrl;
            }
          }
        });
      }
    } catch {
      /* silent offline failure */
    }
  }

  function init() {
    initDesktopUpdaterListener();
    if (isNativeApp()) {
      maybeShowPermissionsOnboarding();
      checkAndroidApkUpdate();
    }
  }

  function resetSkipFlag() {
    try {
      window.localStorage.removeItem(SKIP_DOWNLOAD_KEY);
    } catch {
      /* ignore storage errors */
    }
  }

  window.SpiciAppOnboarding = {
    isNativeApp,
    detectOS,
    showPostLoginPrompt,
    resetSkipFlag,
    maybeShowPermissionsOnboarding,
    checkAndroidApkUpdate
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
