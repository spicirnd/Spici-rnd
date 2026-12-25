const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('spiciDesktop', {
  isNative: true,
  platform: process.platform,
  getVersion: () => ipcRenderer.invoke('spici:get-version'),
  getPref: (key) => ipcRenderer.invoke('spici:get-pref', key),
  setPref: (key, value) => ipcRenderer.invoke('spici:set-pref', key, value),
  checkAccessibility: () => ipcRenderer.invoke('spici:check-accessibility'),
  openAccessibilitySettings: () => ipcRenderer.invoke('spici:open-accessibility'),
  checkForUpdates: () => ipcRenderer.invoke('spici:check-for-updates'),
  installUpdate: () => ipcRenderer.invoke('spici:install-update'),
  retryLoad: () => ipcRenderer.invoke('spici:retry-load'),
  getFlyHighStatus: () => ipcRenderer.invoke('spici:fly-high-status'),
  launchFlyHigh: () => ipcRenderer.invoke('spici:launch-fly-high'),
  onUpdateEvent: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('spici:update-event', handler);
    return () => ipcRenderer.removeListener('spici:update-event', handler);
  },
  onDeepLink: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, url) => callback(url);
    ipcRenderer.on('spici:deep-link', handler);
    return () => ipcRenderer.removeListener('spici:deep-link', handler);
  }
});
