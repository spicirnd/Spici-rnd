import type { CapacitorConfig } from '@capacitor/cli';

const appUrl = (process.env.SPICI_APP_URL || 'https://spicirnd.up.railway.app').trim();

const config: CapacitorConfig = {
  appId: 'com.spicirnd.app',
  appName: 'Spici R&D',
  webDir: 'www',
  server: {
    url: appUrl,
    cleartext: appUrl.startsWith('http://'),
    androidScheme: 'https'
  },
  android: {
    appendUserAgent: `SpiciRnDAndroid/${process.env.SPICI_APP_VERSION || '1.0.0'}`,
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false
  }
};

export default config;
