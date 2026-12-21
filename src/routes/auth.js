const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { z } = require('zod');
const db = require('../db/db');
const realtime = require('../services/realtime');
const mailer = require('../services/mailer');
const security = require('../config/security');
const plansCfg = require('../config/plans');

const router = express.Router();

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const OTP_MAX_ATTEMPTS = 5;
const DEVICE_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const PERSISTENT_COOKIE_MS = 30 * 24 * 60 * 60 * 1000;
const revokedDeviceTokens = new Map();

// ── Lightweight In-Memory Auth Rate Limiter ─────────────────────────────────
const authRateMap = new Map();
function rateLimitAuth(bucket, maxRequests = 15, windowMs = 15 * 60 * 1000) {
  return (req, res, next) => {
    const ip = String(req.ip || req.headers['x-forwarded-for'] || 'unknown').split(',')[0].trim();
    const key = `${bucket}:${ip}`;
    const now = Date.now();
    if (authRateMap.size > 5000) {
      for (const [k, entry] of authRateMap.entries()) {
        if (entry.resetAt <= now) authRateMap.delete(k);
      }
    }
    let entry = authRateMap.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      authRateMap.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > maxRequests) {
      const retrySec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      return res.status(429).json({
        success: false,
        error: `Too many requests. Please try again in ${Math.ceil(retrySec / 60)} minute(s).`
      });
    }
    return next();
  };
}

// ── Zod Validation Schemas ──────────────────────────────────────────────────
const otpCodeSchema = z.string().trim().regex(/^\d{6}$/, 'Please enter a valid 6-digit OTP.');
const passwordSchema = z.string().min(8, 'Password must be at least 8 characters.').max(128, 'Password is too long.');
const emailSchema = z.string().trim().toLowerCase().email('Please enter a valid email address.').max(254);

function parseSchema(schema, data, res) {
  const result = schema.safeParse(data);
  if (!result.success) {
    const firstMsg = result.error.issues[0]?.message || 'Invalid input.';
    res.status(400).json({ success: false, error: firstMsg });
    return null;
  }
  return result.data;
}

function createDeviceToken(user) {
  if (!user || !user.uuid) return '';
  const iat = Date.now().toString(36);
  const pwTag = String(user.password_hash || '').slice(-16);
  const payload = `${user.uuid}.${iat}`;
  const sig = crypto
    .createHmac('sha256', security.getDeviceTokenSecret())
    .update(`${payload}:${pwTag}`)
    .digest('hex');
  return `${payload}.${sig}`;
}

function revokeDeviceToken(token) {
  const clean = String(token || '').trim();
  if (!clean) return;
  const now = Date.now();
  if (revokedDeviceTokens.size > 5000) {
    for (const [k, exp] of revokedDeviceTokens.entries()) {
      if (exp <= now) revokedDeviceTokens.delete(k);
    }
    if (revokedDeviceTokens.size > 5000) {
      const oldestKey = revokedDeviceTokens.keys().next().value;
      if (oldestKey) revokedDeviceTokens.delete(oldestKey);
    }
  }
  revokedDeviceTokens.set(clean, now + DEVICE_TOKEN_TTL_MS);
}

async function verifyDeviceToken(token) {
  const clean = String(token || '').trim();
  if (!clean) return null;
  const revokedUntil = revokedDeviceTokens.get(clean);
  if (revokedUntil && revokedUntil > Date.now()) return null;
  if (revokedUntil) revokedDeviceTokens.delete(clean);

  const parts = clean.split('.');
  if (parts.length !== 3) return null;
  const [uuid, iat, sig] = parts;
  if (!uuid || !iat || !sig || !/^[0-9a-f]{64}$/i.test(sig)) return null;

  const issuedAt = parseInt(iat, 36);
  if (!Number.isFinite(issuedAt) || issuedAt <= 0 || Date.now() - issuedAt > DEVICE_TOKEN_TTL_MS) {
    return null;
  }

  const user = await db.findByUuid(uuid);
  if (!user || !user.is_active) return null;
  const pwTag = String(user.password_hash || '').slice(-16);
  const expectedSig = crypto
    .createHmac('sha256', security.getDeviceTokenSecret())
    .update(`${uuid}.${iat}:${pwTag}`)
    .digest('hex');
  const a = Buffer.from(sig, 'hex');
  const b = Buffer.from(expectedSig, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return user;
}

async function establishSession(req, user, { rememberMe = true } = {}) {
  if (req.session && typeof req.session.regenerate === 'function') {
    await new Promise((resolve, reject) => {
      req.session.regenerate((err) => (err ? reject(err) : resolve()));
    });
  }
  req.session.userUuid = user.uuid;
  if (req.session.cookie) {
    if (rememberMe) {
      req.session.cookie.maxAge = PERSISTENT_COOKIE_MS;
    } else {
      req.session.cookie.expires = false;
      req.session.cookie.maxAge = null;
    }
  }
  await new Promise((resolve, reject) => {
    req.session.save((err) => (err ? reject(err) : resolve()));
  });
}

function generateOtpCode() {
  return String(crypto.randomInt(100000, 1000000));
}

function canReturnSandboxOtp() {
  if (security.isProductionRuntime()) return false;
  if (typeof mailer.isSandboxOtpEnabled === 'function') {
    return mailer.isSandboxOtpEnabled();
  }
  return (
    String(process.env.ALLOW_SANDBOX_OTP || '').toLowerCase() === 'true' ||
    process.env.NODE_ENV === 'test'
  );
}

const AVATAR_COLORS = [
  'from-amber-400 to-cyan-400',
  'from-cyan-400 to-indigo-400',
  'from-violet-400 to-amber-300',
  'from-emerald-400 to-cyan-400',
  'from-[#F5B041] to-[#22D3EE]'
];

// ── POST /api/auth/register (Step 1: Validate & Send Email OTP) ─────────────
router.post('/register', rateLimitAuth('register', 10, 15 * 60 * 1000), async (req, res) => {
  try {
    const rawUsername = String(req.body.username || '').trim().replace(/^@/, '');
    const rawEmail = String(req.body.email || '').trim().toLowerCase();
    const rawPassword = String(req.body.password || '');
    const displayName = String(req.body.display_name || req.body.name || rawUsername).trim();
    const phone = String(req.body.phone || '').trim();
    const gender = String(req.body.gender || '').trim();
    const country = String(req.body.country || 'India').trim() || 'India';
    const city = String(req.body.city || '').trim();
    const education = String(req.body.education || '').trim();
    const focus = String(req.body.focus || 'Both').trim() || 'Both';
    const bio = String(req.body.headline || req.body.bio || '').trim();
    const avatarUrl = String(req.body.avatarUrl || req.body.avatar_url || '').trim();

    if (!rawUsername || !rawEmail || !rawPassword) {
      return res.status(400).json({
        success: false,
        error: 'Username, email, and password are required.'
      });
    }

    if (phone) {
      const phoneDigits = phone.replace(/\D+/g, '');
      if (phoneDigits.length < 10) {
        return res.status(400).json({
          success: false,
          error: 'Please enter a valid mobile number (at least 10 digits).'
        });
      }
    }

    if (rawUsername.length < 3 || rawUsername.length > 30) {
      return res.status(400).json({
        success: false,
        error: 'Username must be between 3 and 30 characters.'
      });
    }

    if (!/^[a-zA-Z0-9_]+$/.test(rawUsername)) {
      return res.status(400).json({
        success: false,
        error: 'Username can only contain letters, numbers, and underscores.'
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      return res.status(400).json({
        success: false,
        error: 'Please enter a valid email address.'
      });
    }

    if (rawPassword.length < 8) {
      return res.status(400).json({
        success: false,
        error: 'Password must be at least 8 characters.'
      });
    }

    if (await db.findByUsername(rawUsername)) {
      return res.status(409).json({
        success: false,
        error: 'That username is already taken. Try logging in or choose another username.'
      });
    }

    if (await db.findByEmail(rawEmail)) {
      return res.status(409).json({
        success: false,
        error: 'That email is already registered. Please login instead.'
      });
    }

    if (await db.findByPhone(phone)) {
      return res.status(409).json({
        success: false,
        error: 'That mobile number is already registered. Please login instead.'
      });
    }

    const password_hash = await bcrypt.hash(rawPassword, 10);
    const otp = generateOtpCode();
    const otp_hash = await bcrypt.hash(otp, 8);
    const expires_ts = Date.now() + OTP_TTL_MS;

    const payload = {
      username: rawUsername,
      email: rawEmail,
      password_hash,
      display_name: displayName || rawUsername,
      phone,
      gender,
      country,
      city,
      education,
      focus,
      bio,
      avatar_url: avatarUrl,
      referred_by: String(req.body.ref || '').trim().replace(/^@/, '').slice(0, 64)
    };

    await db.savePendingOtp({
      email: rawEmail,
      username: rawUsername,
      otp_hash,
      payload_json: JSON.stringify(payload),
      expires_ts
    });

    let mailInfo;
    try {
      mailInfo = await mailer.sendRegistrationOtp({
        toEmail: rawEmail,
        displayName: payload.display_name,
        username: rawUsername,
        otp
      });
    } catch (mailErr) {
      await db.deletePendingOtp(rawEmail).catch((delErr) => {
        console.error('[AUTH:/register] Failed to clean up pending OTP after mail error:', delErr);
      });
      console.error(`[AUTH:/register] OTP delivery failed for ${rawEmail}:`, mailErr);
      return res.status(502).json({
        success: false,
        error: 'Could not send OTP email right now. Please try again later.'
      });
    }

    realtime.broadcast('sync', { event: 'otp_sent' });

    const responseBody = {
      success: true,
      otpRequired: true,
      email: rawEmail,
      expiresInSeconds: 600,
      deliveryMode: mailInfo.deliveryMode,
      message: mailInfo.deliveryMode === 'smtp'
        ? `A 6-digit OTP has been sent to ${rawEmail}. Enter it below to verify & log in.`
        : `Verification email prepared for ${rawEmail} (${mailInfo.deliveryMode}). Enter the 6-digit OTP to verify & log in.`
    };

    // Preview link & sandbox OTP are only returned in non-production when sandbox OTP is enabled
    if (mailInfo.deliveryMode !== 'smtp' && canReturnSandboxOtp()) {
      if (mailInfo.previewUrl) responseBody.previewUrl = mailInfo.previewUrl;
      if (mailInfo.sandboxOtp) responseBody.sandboxOtp = mailInfo.sandboxOtp;
    }

    return res.status(200).json(responseBody);
  } catch (err) {
    console.error('[AUTH:/register] DB/Server error:', err);
    return res.status(500).json({
      success: false,
      error: 'Could not send verification OTP. Please try again.'
    });
  }
});

// ── POST /api/auth/register/verify-otp (Step 2: Verify OTP -> Save & Log In)
router.post('/register/verify-otp', rateLimitAuth('verify_otp', 15, 15 * 60 * 1000), async (req, res) => {
  try {
    const rawEmail = String(req.body.email || '').trim().toLowerCase();
    const rawOtp = String(req.body.otp || '').trim();

    if (!rawEmail || !/^\d{6}$/.test(rawOtp)) {
      return res.status(400).json({
        success: false,
        error: 'Please enter the 6-digit verification OTP sent to your email.'
      });
    }

    const pending = await db.getPendingOtpByEmail(rawEmail);
    if (!pending) {
      return res.status(400).json({
        success: false,
        error: 'No pending OTP verification found for this email. Please submit the registration form again.'
      });
    }

    if (Date.now() > Number(pending.expires_ts)) {
      await db.deletePendingOtp(rawEmail);
      return res.status(400).json({
        success: false,
        error: 'This OTP has expired. Please request a new OTP.'
      });
    }

    if (pending.attempts >= OTP_MAX_ATTEMPTS) {
      return res.status(429).json({
        success: false,
        error: 'Too many incorrect OTP attempts. Please click Resend OTP for a new code.'
      });
    }

    const isMatch = await bcrypt.compare(rawOtp, pending.otp_hash);
    if (!isMatch) {
      await db.incrementOtpAttempts(rawEmail);
      const remaining = Math.max(0, OTP_MAX_ATTEMPTS - 1 - pending.attempts);
      return res.status(400).json({
        success: false,
        error: remaining > 0
          ? `Incorrect OTP code (${remaining} attempt${remaining === 1 ? '' : 's'} left). Please try again.`
          : 'Incorrect OTP code. Please click Resend OTP to get a fresh code.'
      });
    }

    const payload = JSON.parse(pending.payload_json);

    if (await db.findByUsername(payload.username)) {
      await db.deletePendingOtp(rawEmail);
      return res.status(409).json({
        success: false,
        error: 'That username was claimed while verifying. Please register with another username.'
      });
    }

    if (await db.findByEmail(payload.email)) {
      await db.deletePendingOtp(rawEmail);
      return res.status(409).json({
        success: false,
        error: 'This email is already registered. Please login.'
      });
    }

    if (payload.phone && (await db.findByPhone(payload.phone))) {
      await db.deletePendingOtp(rawEmail);
      return res.status(409).json({
        success: false,
        error: 'This mobile number is already registered. Please login.'
      });
    }

    const uuid = 'u_' + uuidv4().replace(/-/g, '').slice(0, 12);
    const avatar_color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
    const isFirstUser = (await db.getUserCount()) === 0;

    await db.createUser({
      uuid,
      username: payload.username,
      email: payload.email,
      password_hash: payload.password_hash,
      display_name: payload.display_name || payload.username,
      phone: payload.phone || '',
      gender: payload.gender || '',
      country: payload.country || 'India',
      city: payload.city || '',
      education: payload.education || '',
      focus: payload.focus || 'Both',
      bio: payload.bio || '',
      role: isFirstUser ? 'founder' : 'member',
      avatar_url: payload.avatar_url || '',
      avatar_color,
      streak: 1,
      verified: 1,
      following_json: '[]',
      followers_json: '[]',
      referred_by: payload.referred_by || ''
    });

    await db.deletePendingOtp(rawEmail);
    if (typeof db.seedOwnerPlan === 'function') {
      await db.seedOwnerPlan();
    }

    const user = await db.findByUuid(uuid);
    await db.updateLastLogin(user.id);
    await db.logLogin(user.id, 'register', req.ip, req.headers['user-agent'] || '');

    await establishSession(req, user, { rememberMe: true });

    realtime.broadcast('sync', { event: 'register', username: user.username, uuid: user.uuid });

    return res.status(201).json({
      success: true,
      message: `Email verified! Welcome to Spici, ${user.display_name}!`,
      user: db.formatUserForClient(user, true),
      deviceToken: createDeviceToken(user),
      state: await db.getFullStateSnapshot(user.uuid)
    });
  } catch (err) {
    console.error('Verify OTP error:', err);
    return res.status(500).json({
      success: false,
      error: 'Could not verify OTP. Please try again.'
    });
  }
});

// ── POST /api/auth/register/resend-otp ──────────────────────────────────────
router.post('/register/resend-otp', rateLimitAuth('resend_otp', 8, 15 * 60 * 1000), async (req, res) => {
  try {
    const rawEmail = String(req.body.email || '').trim().toLowerCase();
    if (!rawEmail) {
      return res.status(400).json({ success: false, error: 'Email is required to resend OTP.' });
    }

    const pending = await db.getPendingOtpByEmail(rawEmail);
    if (!pending) {
      return res.status(404).json({
        success: false,
        error: 'Registration session not found. Please submit the registration form again.'
      });
    }

    const payload = JSON.parse(pending.payload_json);
    const otp = generateOtpCode();
    const otp_hash = await bcrypt.hash(otp, 8);
    const expires_ts = Date.now() + OTP_TTL_MS;

    await db.savePendingOtp({
      email: rawEmail,
      username: payload.username,
      otp_hash,
      payload_json: pending.payload_json,
      expires_ts
    });

    const mailInfo = await mailer.sendRegistrationOtp({
      toEmail: rawEmail,
      displayName: payload.display_name,
      username: payload.username,
      otp
    });

    const responseBody = {
      success: true,
      email: rawEmail,
      expiresInSeconds: 600,
      deliveryMode: mailInfo.deliveryMode,
      message: mailInfo.deliveryMode === 'smtp'
        ? `A new 6-digit OTP has been sent to ${rawEmail}.`
        : `A fresh verification OTP was prepared for ${rawEmail}.`
    };

    if (mailInfo.deliveryMode !== 'smtp' && canReturnSandboxOtp()) {
      if (mailInfo.previewUrl) responseBody.previewUrl = mailInfo.previewUrl;
      if (mailInfo.sandboxOtp) responseBody.sandboxOtp = mailInfo.sandboxOtp;
    }

    return res.json(responseBody);
  } catch (err) {
    console.error('[AUTH:/register/resend-otp] OTP resend error:', err);
    return res.status(502).json({
      success: false,
      error: 'Failed to resend OTP email. Please try again later.'
    });
  }
});

// ── POST /api/auth/login ────────────────────────────────────────────────────
router.post('/login', rateLimitAuth('login', 20, 15 * 60 * 1000), async (req, res) => {
  try {
    const rawLogin = String(req.body.login || req.body.identifier || req.body.username || req.body.email || '').trim().replace(/^@/, '');
    const password = String(req.body.password || '');
    const rememberMe = req.body.rememberMe !== false && req.body.rememberMe !== 'false';

    if (!rawLogin || !password) {
      return res.status(400).json({
        success: false,
        error: 'Please enter your username, email ID, or mobile number and password.'
      });
    }

    const user = await db.findByLogin(rawLogin);
    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid username/email/mobile or password.'
      });
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        error: 'Invalid username/email/mobile or password.'
      });
    }

    if (!user.is_active) {
      return res.status(403).json({
        success: false,
        error: 'This account is inactive.'
      });
    }

    await db.updateLastLogin(user.id);
    await db.logLogin(user.id, 'login', req.ip, req.headers['user-agent'] || '');

    await establishSession(req, user, { rememberMe });

    realtime.broadcast('sync', { event: 'login', username: user.username, uuid: user.uuid });

    const fresh = await db.findByUuid(user.uuid);
    return res.json({
      success: true,
      message: `Welcome back, ${fresh.display_name}!`,
      user: db.formatUserForClient(fresh, true),
      deviceToken: rememberMe ? createDeviceToken(fresh) : '',
      state: await db.getFullStateSnapshot(fresh.uuid)
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({
      success: false,
      error: 'Server error while logging in.'
    });
  }
});

// ── GET /api/auth/suggest-usernames?name=... ────────────────────────────────
router.get('/suggest-usernames', async (req, res) => {
  try {
    const rawName = String(req.query.name || '').trim().toLowerCase();
    const words = rawName.replace(/[^a-z0-9\s]+/g, ' ').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return res.json({ success: true, suggestions: [] });

    const first = words[0];
    const last = words.length > 1 ? words[words.length - 1] : '';
    const joined = words.join('');
    const snake = words.join('_');
    const pool = [];
    if (joined.length >= 3) pool.push(joined);
    if (snake.length >= 3 && snake !== joined) pool.push(snake);
    if (first.length >= 3 && last) pool.push(`${last}_${first}`);
    if (first.length >= 2) {
      pool.push(`${snake}_spici`, `${first}_rnd`, `${joined}26`, `${snake}99`, `${first}_${Math.floor(100 + Math.random() * 900)}`);
    }

    const unique = [];
    for (const cand of pool) {
      const clean = cand.replace(/[^a-z0-9_]/g, '').slice(0, 24);
      if (clean.length >= 3 && !unique.includes(clean) && !(await db.findByUsername(clean))) {
        unique.push(clean);
        if (unique.length >= 4) break;
      }
    }
    return res.json({ success: true, suggestions: unique });
  } catch (err) {
    return res.status(500).json({ success: false, suggestions: [] });
  }
});

// ── POST /api/auth/forgot-password ──────────────────────────────────────────
router.post('/forgot-password', rateLimitAuth('forgot_pw', 8, 15 * 60 * 1000), async (req, res) => {
  try {
    const rawLogin = String(req.body.identifier || req.body.login || '').trim().replace(/^@/, '');
    if (!rawLogin) {
      return res.status(400).json({ success: false, error: 'Please enter your username, email ID, or mobile number.' });
    }
    const user = await db.findByLogin(rawLogin);
    if (!user) {
      return res.status(404).json({ success: false, error: 'No account found matching that username, email ID, or mobile number.' });
    }

    const otp = generateOtpCode();
    const otp_hash = await bcrypt.hash(otp, 8);
    const expires_ts = Date.now() + OTP_TTL_MS;
    const resetKey = `reset:${user.email.toLowerCase()}`;

    await db.savePendingOtp({
      email: resetKey,
      username: `reset_${user.username}`,
      otp_hash,
      payload_json: JSON.stringify({ uuid: user.uuid, email: user.email }),
      expires_ts
    });

    const mailInfo = await mailer.sendRegistrationOtp({
      toEmail: user.email,
      displayName: user.display_name,
      username: user.username,
      otp
    });

    const body = {
      success: true,
      email: user.email,
      deliveryMode: mailInfo.deliveryMode,
      message: mailInfo.deliveryMode === 'smtp'
        ? `A 6-digit password reset OTP was sent to ${user.email}.`
        : `Password reset OTP prepared for ${user.email}.`
    };
    if (mailInfo.deliveryMode !== 'smtp' && canReturnSandboxOtp()) {
      if (mailInfo.previewUrl) body.previewUrl = mailInfo.previewUrl;
      if (mailInfo.sandboxOtp) body.sandboxOtp = mailInfo.sandboxOtp;
    }
    return res.json(body);
  } catch (err) {
    console.error('Forgot password error:', err);
    return res.status(502).json({ success: false, error: 'Failed to send reset OTP. Please try again later.' });
  }
});

// Shared lookup & validation for password-reset records
async function loadPendingReset(rawLogin) {
  const user = await db.findByLogin(rawLogin);
  if (!user) return { errorStatus: 404, error: 'Account not found.' };

  const resetKey = `reset:${user.email.toLowerCase()}`;
  const pending = await db.getPendingOtpByEmail(resetKey);
  if (!pending) {
    return { errorStatus: 400, error: 'Reset session expired or not found. Please request a new OTP.' };
  }
  if (Date.now() > Number(pending.expires_ts)) {
    await db.deletePendingOtp(resetKey);
    return { errorStatus: 400, error: 'OTP expired. Please request a new reset OTP.' };
  }
  if (pending.attempts >= OTP_MAX_ATTEMPTS) {
    await db.deletePendingOtp(resetKey);
    return { errorStatus: 429, error: 'Too many invalid attempts. Please request a new OTP.' };
  }
  return { user, resetKey, pending };
}

// ── POST /api/auth/forgot-password/verify-otp ───────────────────────────────
router.post('/forgot-password/verify-otp', rateLimitAuth('forgot_verify_otp', 15, 15 * 60 * 1000), async (req, res) => {
  try {
    const rawLogin = String(req.body.identifier || req.body.login || '').trim().replace(/^@/, '');
    const otp = String(req.body.otp || '').trim();
    if (!rawLogin || !otp) {
      return res.status(400).json({ success: false, error: 'Identifier and 6-digit OTP are required.' });
    }

    const loaded = await loadPendingReset(rawLogin);
    if (loaded.error) {
      return res.status(loaded.errorStatus).json({ success: false, error: loaded.error });
    }
    const { user, resetKey, pending } = loaded;
    const payload = JSON.parse(pending.payload_json || '{}');
    if (payload.verified) {
      return res.status(400).json({ success: false, error: 'Reset OTP already verified. Please request a new OTP if needed.' });
    }

    const validOtp = await bcrypt.compare(otp, pending.otp_hash);
    if (!validOtp) {
      await db.incrementOtpAttempts(resetKey);
      const remaining = Math.max(0, OTP_MAX_ATTEMPTS - 1 - Number(pending.attempts || 0));
      return res.status(400).json({
        success: false,
        error: remaining > 0
          ? `Incorrect OTP code (${remaining} attempt${remaining === 1 ? '' : 's'} left). Please try again.`
          : 'Incorrect OTP code. Please click Resend OTP for a fresh code.'
      });
    }

    const resetToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = await bcrypt.hash(resetToken, 8);
    await db.savePendingOtp({
      email: resetKey,
      username: `reset_${user.username}`,
      otp_hash: await bcrypt.hash(crypto.randomBytes(16).toString('hex'), 8),
      payload_json: JSON.stringify({ uuid: user.uuid, email: user.email, verified: true, tokenHash }),
      expires_ts: Date.now() + OTP_TTL_MS
    });

    return res.json({
      success: true,
      verified: true,
      email: user.email,
      resetToken,
      message: 'OTP verified! Now create your new password.'
    });
  } catch (err) {
    console.error('Verify forgot-password OTP error:', err);
    return res.status(500).json({ success: false, error: 'Server error while verifying OTP.' });
  }
});

// ── POST /api/auth/reset-password ───────────────────────────────────────────
router.post('/reset-password', rateLimitAuth('reset_pw', 10, 15 * 60 * 1000), async (req, res) => {
  try {
    const rawLogin = String(req.body.identifier || req.body.login || '').trim().replace(/^@/, '');
    const otp = String(req.body.otp || '').trim();
    const resetToken = String(req.body.resetToken || '').trim();
    const newPassword = String(req.body.newPassword || '');

    if (!rawLogin || (!otp && !resetToken) || !newPassword) {
      return res.status(400).json({ success: false, error: 'Identifier, verification token or OTP, and new password are required.' });
    }
    if (newPassword.length < 8) {
      return res.status(400).json({ success: false, error: 'New password must be at least 8 characters.' });
    }

    const loaded = await loadPendingReset(rawLogin);
    if (loaded.error) {
      return res.status(loaded.errorStatus).json({ success: false, error: loaded.error });
    }
    const { user, resetKey, pending } = loaded;
    const payload = JSON.parse(pending.payload_json || '{}');

    if (payload.verified && payload.tokenHash) {
      if (!resetToken || !(await bcrypt.compare(resetToken, payload.tokenHash))) {
        await db.incrementOtpAttempts(resetKey);
        return res.status(400).json({ success: false, error: 'Invalid or expired reset session. Please verify OTP again.' });
      }
    } else {
      const validOtp = otp ? await bcrypt.compare(otp, pending.otp_hash) : false;
      if (!validOtp) {
        await db.incrementOtpAttempts(resetKey);
        return res.status(400).json({ success: false, error: 'Incorrect OTP code. Please try again.' });
      }
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    await db.updatePassword(user.uuid, newHash);
    await db.deletePendingOtp(resetKey);
    await db.updateLastLogin(user.id);
    await db.logLogin(user.id, 'reset_password', req.ip, req.headers['user-agent'] || '');

    await establishSession(req, user, { rememberMe: true });

    const fresh = await db.findByUuid(user.uuid);
    return res.json({
      success: true,
      message: 'Password updated! Logged in cleanly.',
      user: db.formatUserForClient(fresh, true),
      deviceToken: createDeviceToken(fresh),
      state: await db.getFullStateSnapshot(fresh.uuid)
    });
  } catch (err) {
    console.error('Reset password error:', err);
    return res.status(500).json({ success: false, error: 'Server error while resetting password.' });
  }
});

// ── GET /api/auth/me ────────────────────────────────────────────────────────
router.get('/me', async (req, res) => {
  try {
    if (!req.session || !req.session.userUuid) {
      return res.json({ success: false, user: null });
    }
    const user = await db.findByUuid(req.session.userUuid);
    if (!user || !user.is_active) {
      req.session.userUuid = null;
      return res.json({ success: false, user: null });
    }
    const activeAddOns = typeof db.getActiveUserAddOns === 'function'
      ? await db.getActiveUserAddOns(user.uuid)
      : [];
    const entitlements = plansCfg.getEffectiveEntitlements(user, activeAddOns);
    return res.json({
      success: true,
      user: db.formatUserForClient(user, true),
      entitlements,
      deviceToken: createDeviceToken(user)
    });
  } catch (err) {
    return res.status(500).json({ success: false, user: null, error: 'Session lookup failed.' });
  }
});

// ── POST /api/auth/resume (Restore device login across restarts/cookies) ────
router.post('/resume', rateLimitAuth('resume', 30, 15 * 60 * 1000), async (req, res) => {
  try {
    const token = String((req.body && req.body.deviceToken) || '').trim();
    const user = await verifyDeviceToken(token);
    if (!user) {
      return res.status(401).json({ success: false, error: 'Device session expired.' });
    }
    await establishSession(req, user, { rememberMe: true });
    return res.json({
      success: true,
      user: db.formatUserForClient(user, true),
      deviceToken: createDeviceToken(user),
      state: await db.getFullStateSnapshot(user.uuid)
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Could not resume session.' });
  }
});

// ── POST /api/auth/logout ───────────────────────────────────────────────────
router.post('/logout', async (req, res) => {
  try {
    const presentedToken = String((req.body && req.body.deviceToken) || '').trim();
    if (presentedToken) {
      revokeDeviceToken(presentedToken);
    }
    const uuid = req.session && req.session.userUuid;
    if (uuid) {
      const user = await db.findByUuid(uuid);
      if (user) {
        await db.logLogin(user.id, 'logout', req.ip, req.headers['user-agent'] || '');
        realtime.broadcast('sync', { event: 'logout', username: user.username });
      }
    }
    await new Promise((resolve, reject) => {
      req.session.destroy((err) => (err ? reject(err) : resolve()));
    });
    res.clearCookie('spici.sid');
    res.clearCookie('connect.sid');
    return res.json({ success: true, message: 'Signed out successfully.' });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to sign out.' });
  }
});

// ── PUT /api/auth/profile ───────────────────────────────────────────────────
router.put('/profile', async (req, res) => {
  try {
    if (!req.session || !req.session.userUuid) {
      return res.status(401).json({ success: false, error: 'Please login first.' });
    }
    const existing = await db.findByUuid(req.session.userUuid);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }

    let nextUsername;
    if (req.body.username !== undefined) {
      const cleanUsername = String(req.body.username).trim().replace(/^@+/, '');
      if (cleanUsername !== existing.username) {
        if (!/^[a-zA-Z0-9_]{3,30}$/.test(cleanUsername)) {
          return res.status(400).json({
            success: false,
            error: 'Username must be 3-30 characters and contain only letters, numbers, and underscores.'
          });
        }
        const COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000;
        if (existing.username_changed_at) {
          const rawVal = existing.username_changed_at;
          const rawTs = rawVal instanceof Date
            ? rawVal.getTime()
            : Date.parse(
                /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(String(rawVal).trim())
                  ? String(rawVal).trim().replace(' ', 'T') + 'Z'
                  : String(rawVal).trim()
              );
          if (Number.isFinite(rawTs)) {
            const elapsed = Date.now() - rawTs;
            if (elapsed < COOLDOWN_MS) {
              const daysLeft = Math.max(1, Math.ceil((COOLDOWN_MS - elapsed) / (24 * 60 * 60 * 1000)));
              return res.status(400).json({
                success: false,
                error: `You can change your username once every 14 days. Try again in ${daysLeft} day(s).`
              });
            }
          }
        }
        if (await db.isUsernameTaken(cleanUsername, existing.id)) {
          return res.status(409).json({ success: false, error: 'That username is already taken.' });
        }
        nextUsername = cleanUsername;
      }
    }

    const updated = await db.updateProfile(req.session.userUuid, {
      username: nextUsername,
      display_name: req.body.name !== undefined ? String(req.body.name).trim() : req.body.display_name,
      focus: req.body.focus !== undefined ? String(req.body.focus).trim() : undefined,
      bio: req.body.bio !== undefined ? String(req.body.bio).trim() : undefined,
      gender: req.body.gender !== undefined ? String(req.body.gender).trim() : undefined,
      country: req.body.country !== undefined ? String(req.body.country).trim() : undefined,
      city: req.body.city !== undefined ? String(req.body.city).trim() : undefined,
      education: req.body.education !== undefined ? String(req.body.education).trim() : undefined,
      avatar_url: req.body.avatarUrl !== undefined ? String(req.body.avatarUrl) : undefined
    });
    if (!updated) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }
    realtime.broadcast('sync', { event: 'profile_updated', uuid: updated.uuid });
    return res.json({
      success: true,
      user: db.formatUserForClient(updated, true),
      state: await db.getFullStateSnapshot(updated.uuid)
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to update profile.' });
  }
});

// ── PUT /api/auth/change-password ───────────────────────────────────────────
router.put('/change-password', rateLimitAuth('change_pw', 10, 15 * 60 * 1000), async (req, res) => {
  try {
    if (!req.session || !req.session.userUuid) {
      return res.status(401).json({ success: false, error: 'Please login first.' });
    }
    const currentPassword = String(req.body.currentPassword || '');
    const newPassword = String(req.body.newPassword || '');
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, error: 'Current password and new password are required.' });
    }
    if (newPassword.length < 8) {
      return res.status(400).json({ success: false, error: 'New password must be at least 8 characters.' });
    }
    const user = await db.findByUuid(req.session.userUuid);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }
    const isMatch = await bcrypt.compare(currentPassword, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({ success: false, error: 'Current password is incorrect.' });
    }
    const newHash = await bcrypt.hash(newPassword, 10);
    await db.updatePassword(user.uuid, newHash);
    await db.logLogin(user.id, 'change_password', req.ip, req.headers['user-agent'] || '');
    const fresh = await db.findByUuid(user.uuid);
    await establishSession(req, fresh, { rememberMe: true });
    return res.json({
      success: true,
      message: 'Password updated successfully!',
      deviceToken: createDeviceToken(fresh)
    });
  } catch (err) {
    console.error('Change password error:', err);
    return res.status(500).json({ success: false, error: 'Failed to change password.' });
  }
});

// ── POST /api/auth/verify-email/send ────────────────────────────────────────
router.post('/verify-email/send', rateLimitAuth('verify_email', 6, 15 * 60 * 1000), async (req, res) => {
  try {
    if (!req.session || !req.session.userUuid) {
      return res.status(401).json({ success: false, error: 'Please sign in first.' });
    }
    const user = await db.findByUuid(req.session.userUuid);
    if (!user || !user.is_active) {
      return res.status(401).json({ success: false, error: 'Session expired. Please sign in again.' });
    }
    const registeredEmail = String(user.email || '').trim().toLowerCase();
    const targetEmail = req.body && req.body.email
      ? parseSchema(emailSchema, req.body.email, res)
      : registeredEmail;
    if (!targetEmail) return;
    if (targetEmail !== registeredEmail) {
      return res.status(400).json({
        success: false,
        error: 'Email must match your registered account email.'
      });
    }

    const otp = generateOtpCode();
    const otp_hash = await bcrypt.hash(otp, 8);
    const verifyKey = `verify:${user.uuid}`;
    await db.savePendingOtp({
      email: verifyKey,
      username: `verify_${user.username}`,
      otp_hash,
      payload_json: JSON.stringify({ uuid: user.uuid, email: targetEmail }),
      expires_ts: Date.now() + OTP_TTL_MS
    });

    const mailInfo = await mailer.sendRegistrationOtp({
      toEmail: targetEmail,
      displayName: user.display_name,
      username: user.username,
      otp
    });

    const body = {
      success: true,
      email: targetEmail,
      expiresInSeconds: 600,
      deliveryMode: mailInfo.deliveryMode,
      message: mailInfo.deliveryMode === 'smtp'
        ? `A 6-digit verification OTP has been sent to ${targetEmail}.`
        : `Verification OTP prepared for ${targetEmail}.`
    };
    if (mailInfo.deliveryMode !== 'smtp' && canReturnSandboxOtp()) {
      if (mailInfo.previewUrl) body.previewUrl = mailInfo.previewUrl;
      if (mailInfo.sandboxOtp) body.sandboxOtp = mailInfo.sandboxOtp;
    }
    return res.json(body);
  } catch (err) {
    console.error('[AUTH:/verify-email/send] Error:', err.message);
    return res.status(502).json({ success: false, error: 'Could not send verification email.' });
  }
});

// ── POST /api/auth/verify-email/confirm ─────────────────────────────────────
router.post('/verify-email/confirm', rateLimitAuth('verify_email_confirm', 15, 15 * 60 * 1000), async (req, res) => {
  try {
    if (!req.session || !req.session.userUuid) {
      return res.status(401).json({ success: false, error: 'Please sign in first.' });
    }
    const otp = parseSchema(otpCodeSchema, req.body && req.body.otp, res);
    if (!otp) return;

    const verifyKey = `verify:${req.session.userUuid}`;
    const pending = await db.getPendingOtpByEmail(verifyKey);
    if (!pending) {
      return res.status(400).json({ success: false, error: 'No pending email verification found. Please request a new OTP.' });
    }
    if (Date.now() > Number(pending.expires_ts)) {
      await db.deletePendingOtp(verifyKey);
      return res.status(400).json({ success: false, error: 'Verification OTP expired. Please request a new one.' });
    }
    if (pending.attempts >= OTP_MAX_ATTEMPTS) {
      return res.status(429).json({ success: false, error: 'Too many invalid attempts. Please request a new OTP.' });
    }

    const ok = await bcrypt.compare(otp, pending.otp_hash);
    if (!ok) {
      await db.incrementOtpAttempts(verifyKey);
      return res.status(400).json({ success: false, error: 'Incorrect OTP code. Please try again.' });
    }

    const updated = await db.markEmailVerified(req.session.userUuid);
    await db.deletePendingOtp(verifyKey);
    return res.json({
      success: true,
      message: 'Email verified successfully!',
      user: db.formatUserForClient(updated, true)
    });
  } catch (err) {
    console.error('[AUTH:/verify-email/confirm] Error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to verify email.' });
  }
});

// ── GET /api/auth/export (User JSON Data Export) ────────────────────────────
router.get('/export', async (req, res) => {
  try {
    if (!req.session || !req.session.userUuid) {
      return res.status(401).json({ success: false, error: 'Please sign in first.' });
    }
    const user = await db.findByUuid(req.session.userUuid);
    if (!user || !user.is_active) {
      return res.status(401).json({ success: false, error: 'Session expired. Please sign in again.' });
    }
    const data = await db.exportUserData(user.uuid);
    if (!data) {
      return res.status(404).json({ success: false, error: 'Account not found.' });
    }
    const safeName = String(user.username || 'user').replace(/[^a-z0-9_-]/gi, '');
    res.setHeader('Content-Disposition', `attachment; filename="spici-data-${safeName}-${Date.now()}.json"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ success: true, data });
  } catch (err) {
    console.error('[AUTH:/export] Error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to export user data.' });
  }
});

// ── DELETE /api/auth/account ────────────────────────────────────────────────
router.delete('/account', async (req, res) => {
  try {
    if (!req.session || !req.session.userUuid) {
      return res.status(401).json({ success: false, error: 'Please sign in first.' });
    }
    const uuid = req.session.userUuid;
    const user = await db.findByUuid(uuid);
    if (!user) {
      return res.status(404).json({ success: false, error: 'Account not found.' });
    }
    if (req.body && req.body.password !== undefined) {
      const pw = String(req.body.password || '');
      if (!pw || !(await bcrypt.compare(pw, user.password_hash))) {
        return res.status(401).json({ success: false, error: 'Incorrect password.' });
      }
    }
    await db.deleteUserByUuid(uuid);
    await new Promise((resolve) => {
      req.session.destroy(() => resolve());
    });
    res.clearCookie('spici.sid');
    res.clearCookie('connect.sid');
    realtime.broadcast('sync', { event: 'account_deleted', uuid });
    return res.json({ success: true, state: await db.getFullStateSnapshot(null) });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to delete account.' });
  }
});

module.exports = router;
