const crypto = require('crypto');

const KNOWN_WEAK_SECRETS = new Set([
  'spici-rnd-realtime-session-2026',
  'secret',
  'changeme',
  'default',
  'password',
  'session-secret',
  'dev-secret',
  'test-secret',
  '12345678901234567890123456789012'
]);

let ephemeralSessionSecret = null;

function isProductionRuntime() {
  if (process.env.NODE_ENV === 'test') return false;
  return (
    process.env.NODE_ENV === 'production' ||
    Boolean(process.env.RAILWAY_ENVIRONMENT) ||
    Boolean(process.env.RAILWAY_PUBLIC_DOMAIN)
  );
}

function isWeakSecret(secret) {
  if (typeof secret !== 'string') return true;
  const trimmed = secret.trim();
  if (!trimmed || trimmed.length < 32) return true;
  if (KNOWN_WEAK_SECRETS.has(trimmed.toLowerCase())) return true;
  const uniqueChars = new Set(trimmed).size;
  if (uniqueChars < 8) return true;
  return false;
}

function getSessionSecret() {
  const configured = (process.env.SESSION_SECRET || '').trim();
  if (isProductionRuntime()) {
    if (isWeakSecret(configured)) {
      throw new Error(
        '[SECURITY] SESSION_SECRET is required/too weak in production (must be >= 32 chars with >= 8 unique characters and not a placeholder).'
      );
    }
    return configured;
  }
  if (configured && !isWeakSecret(configured)) {
    return configured;
  }
  if (configured) {
    return configured;
  }
  if (!ephemeralSessionSecret) {
    ephemeralSessionSecret = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralSessionSecret;
}

function getDeviceTokenSecret() {
  const configured = (process.env.DEVICE_TOKEN_SECRET || '').trim();
  if (configured) {
    if (isProductionRuntime() && isWeakSecret(configured)) {
      throw new Error(
        '[SECURITY] DEVICE_TOKEN_SECRET is too weak in production (must be >= 32 chars with >= 8 unique characters).'
      );
    }
    return configured;
  }
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update('spici-device-token-key-v1')
    .digest('hex');
}

function validateProductionEnvironment({ isCloudDb } = {}) {
  getSessionSecret();
  getDeviceTokenSecret();

  if (isProductionRuntime()) {
    const dbUrl = (process.env.DATABASE_URL || '').trim();
    if (!dbUrl || isCloudDb === false) {
      throw new Error(
        '[DATABASE] DATABASE_URL is required in production (local SQLite fallback is disabled in production).'
      );
    }
  }
}

module.exports = {
  isProductionRuntime,
  isWeakSecret,
  getSessionSecret,
  getDeviceTokenSecret,
  validateProductionEnvironment
};
