const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const db = require('../db');
const realtime = require('../realtime');
const mailer = require('../mailer');

const router = express.Router();

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const OTP_MAX_ATTEMPTS = 5;

function generateOtpCode() {
  return String(crypto.randomInt(100000, 1000000));
}

const AVATAR_COLORS = [
  'from-amber-400 to-cyan-400',
  'from-cyan-400 to-indigo-400',
  'from-violet-400 to-amber-300',
  'from-emerald-400 to-cyan-400',
  'from-[#F5B041] to-[#22D3EE]'
];

// ── POST /api/auth/register (Step 1: Validate & Send Email OTP) ─────────────
router.post('/register', async (req, res) => {
  try {
    const rawUsername = String(req.body.username || '').trim().replace(/^@/, '');
    const rawEmail = String(req.body.email || '').trim().toLowerCase();
    const rawPassword = String(req.body.password || '');
    const displayName = String(req.body.display_name || req.body.name || rawUsername).trim();
    const phone = String(req.body.phone || '').trim();
    const focus = String(req.body.focus || 'Both').trim() || 'Both';
    const bio = String(req.body.bio || 'Exploring Spirituality & Science in daily life.').trim();
    const avatarUrl = String(req.body.avatarUrl || req.body.avatar_url || '').trim();

    if (!rawUsername || !rawEmail || !rawPassword) {
      return res.status(400).json({
        success: false,
        error: 'Username, email, and password are required.'
      });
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

    if (rawPassword.length < 6) {
      return res.status(400).json({
        success: false,
        error: 'Password must be at least 6 characters.'
      });
    }

    if (db.findByUsername(rawUsername)) {
      return res.status(409).json({
        success: false,
        error: 'That username is already taken. Try signing in or choose another username.'
      });
    }

    if (db.findByEmail(rawEmail)) {
      return res.status(409).json({
        success: false,
        error: 'That email is already registered. Please sign in instead.'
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
      focus,
      bio,
      avatar_url: avatarUrl
    };

    db.savePendingOtp({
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
      db.deletePendingOtp(rawEmail);
      console.error('SMTP delivery error:', mailErr);
      return res.status(502).json({
        success: false,
        error: `Could not send OTP email to ${rawEmail}: ${mailErr.message}`
      });
    }

    realtime.broadcast('sync', { event: 'otp_sent', email: rawEmail });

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

    // Preview link & sandbox OTP are only returned when real .env SMTP is not configured
    if (mailInfo.deliveryMode !== 'smtp') {
      if (mailInfo.previewUrl) responseBody.previewUrl = mailInfo.previewUrl;
      if (mailInfo.sandboxOtp) responseBody.sandboxOtp = mailInfo.sandboxOtp;
    }

    return res.status(200).json(responseBody);
  } catch (err) {
    console.error('Register send-OTP error:', err);
    return res.status(500).json({
      success: false,
      error: 'Could not send verification OTP. Please try again.'
    });
  }
});

// ── POST /api/auth/register/verify-otp (Step 2: Verify OTP -> Save & Log In)
router.post('/register/verify-otp', async (req, res) => {
  try {
    const rawEmail = String(req.body.email || '').trim().toLowerCase();
    const rawOtp = String(req.body.otp || '').trim();

    if (!rawEmail || !/^\d{6}$/.test(rawOtp)) {
      return res.status(400).json({
        success: false,
        error: 'Please enter the 6-digit verification OTP sent to your email.'
      });
    }

    const pending = db.getPendingOtpByEmail(rawEmail);
    if (!pending) {
      return res.status(400).json({
        success: false,
        error: 'No pending OTP verification found for this email. Please submit the registration form again.'
      });
    }

    if (Date.now() > pending.expires_ts) {
      db.deletePendingOtp(rawEmail);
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
      db.incrementOtpAttempts(rawEmail);
      const remaining = Math.max(0, OTP_MAX_ATTEMPTS - 1 - pending.attempts);
      return res.status(400).json({
        success: false,
        error: remaining > 0
          ? `Incorrect OTP code (${remaining} attempt${remaining === 1 ? '' : 's'} left). Please try again.`
          : 'Incorrect OTP code. Please click Resend OTP to get a fresh code.'
      });
    }

    const payload = JSON.parse(pending.payload_json);

    if (db.findByUsername(payload.username)) {
      db.deletePendingOtp(rawEmail);
      return res.status(409).json({
        success: false,
        error: 'That username was claimed while verifying. Please register with another username.'
      });
    }

    if (db.findByEmail(payload.email)) {
      db.deletePendingOtp(rawEmail);
      return res.status(409).json({
        success: false,
        error: 'This email is already registered. Please sign in.'
      });
    }

    const uuid = 'u_' + uuidv4().replace(/-/g, '').slice(0, 12);
    const avatar_color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];

    db.createUser({
      uuid,
      username: payload.username,
      email: payload.email,
      password_hash: payload.password_hash,
      display_name: payload.display_name || payload.username,
      phone: payload.phone || '',
      focus: payload.focus || 'Both',
      bio: payload.bio || 'Exploring Spirituality & Science in daily life.',
      role: 'member',
      avatar_url: payload.avatar_url || '',
      avatar_color,
      streak: 1,
      verified: 1,
      following_json: '[]',
      followers_json: '[]'
    });

    db.deletePendingOtp(rawEmail);

    const user = db.findByUuid(uuid);
    db.updateLastLogin(user.id);
    db.logLogin(user.id, 'register', req.ip, req.headers['user-agent'] || '');

    req.session.userUuid = user.uuid;

    await new Promise((resolve, reject) => {
      req.session.save((err) => (err ? reject(err) : resolve()));
    });

    realtime.broadcast('sync', { event: 'register', username: user.username, uuid: user.uuid });

    return res.status(201).json({
      success: true,
      message: `Email verified! Welcome to Spici, ${user.display_name}!`,
      user: db.formatUserForClient(user, true),
      state: db.getFullStateSnapshot(user.uuid)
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
router.post('/register/resend-otp', async (req, res) => {
  try {
    const rawEmail = String(req.body.email || '').trim().toLowerCase();
    if (!rawEmail) {
      return res.status(400).json({ success: false, error: 'Email is required to resend OTP.' });
    }

    const pending = db.getPendingOtpByEmail(rawEmail);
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

    db.savePendingOtp({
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

    if (mailInfo.deliveryMode !== 'smtp') {
      if (mailInfo.previewUrl) responseBody.previewUrl = mailInfo.previewUrl;
      if (mailInfo.sandboxOtp) responseBody.sandboxOtp = mailInfo.sandboxOtp;
    }

    return res.json(responseBody);
  } catch (err) {
    console.error('Resend OTP error:', err);
    return res.status(502).json({
      success: false,
      error: `Failed to resend OTP email: ${err.message}`
    });
  }
});

// ── POST /api/auth/login ────────────────────────────────────────────────────
router.post('/login', async (req, res) => {
  try {
    const rawLogin = String(req.body.login || req.body.identifier || req.body.username || req.body.email || '').trim().replace(/^@/, '');
    const password = String(req.body.password || '');

    if (!rawLogin || !password) {
      return res.status(400).json({
        success: false,
        error: 'Please enter your username (or email) and password.'
      });
    }

    const user = db.findByLogin(rawLogin);
    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid username/email or password.'
      });
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        error: 'Invalid username/email or password.'
      });
    }

    if (!user.is_active) {
      return res.status(403).json({
        success: false,
        error: 'This account is inactive.'
      });
    }

    db.updateLastLogin(user.id);
    db.logLogin(user.id, 'login', req.ip, req.headers['user-agent'] || '');

    req.session.userUuid = user.uuid;

    await new Promise((resolve, reject) => {
      req.session.save((err) => (err ? reject(err) : resolve()));
    });

    realtime.broadcast('sync', { event: 'login', username: user.username, uuid: user.uuid });

    const fresh = db.findByUuid(user.uuid);
    return res.json({
      success: true,
      message: `Welcome back, ${fresh.display_name}!`,
      user: db.formatUserForClient(fresh, true),
      state: db.getFullStateSnapshot(fresh.uuid)
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({
      success: false,
      error: 'Server error while signing in.'
    });
  }
});

// ── GET /api/auth/me ────────────────────────────────────────────────────────
router.get('/me', (req, res) => {
  if (!req.session || !req.session.userUuid) {
    return res.json({ success: false, user: null });
  }
  const user = db.findByUuid(req.session.userUuid);
  if (!user || !user.is_active) {
    req.session.userUuid = null;
    return res.json({ success: false, user: null });
  }
  return res.json({
    success: true,
    user: db.formatUserForClient(user, true)
  });
});

// ── POST /api/auth/logout ───────────────────────────────────────────────────
router.post('/logout', (req, res) => {
  const uuid = req.session && req.session.userUuid;
  if (uuid) {
    const user = db.findByUuid(uuid);
    if (user) {
      db.logLogin(user.id, 'logout', req.ip, req.headers['user-agent'] || '');
      realtime.broadcast('sync', { event: 'logout', username: user.username });
    }
  }
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ success: false, error: 'Failed to sign out.' });
    }
    res.clearCookie('connect.sid');
    return res.json({ success: true, message: 'Signed out successfully.' });
  });
});

// ── PUT /api/auth/profile ───────────────────────────────────────────────────
router.put('/profile', (req, res) => {
  if (!req.session || !req.session.userUuid) {
    return res.status(401).json({ success: false, error: 'Please sign in first.' });
  }
  const updated = db.updateProfile(req.session.userUuid, {
    display_name: req.body.name !== undefined ? String(req.body.name).trim() : req.body.display_name,
    focus: req.body.focus !== undefined ? String(req.body.focus).trim() : undefined,
    bio: req.body.bio !== undefined ? String(req.body.bio).trim() : undefined,
    avatar_url: req.body.avatarUrl !== undefined ? String(req.body.avatarUrl) : undefined
  });
  if (!updated) {
    return res.status(404).json({ success: false, error: 'User not found.' });
  }
  realtime.broadcast('sync', { event: 'profile_updated', uuid: updated.uuid });
  return res.json({
    success: true,
    user: db.formatUserForClient(updated, true),
    state: db.getFullStateSnapshot(updated.uuid)
  });
});

// ── DELETE /api/auth/account ────────────────────────────────────────────────
router.delete('/account', (req, res) => {
  if (!req.session || !req.session.userUuid) {
    return res.status(401).json({ success: false, error: 'Please sign in first.' });
  }
  const uuid = req.session.userUuid;
  const user = db.findByUuid(uuid);
  if (!user) {
    return res.status(404).json({ success: false, error: 'Account not found.' });
  }
  db.deleteUserByUuid(uuid);
  req.session.destroy(() => {
    res.clearCookie('connect.sid');
    realtime.broadcast('sync', { event: 'account_deleted', uuid });
    return res.json({ success: true, state: db.getFullStateSnapshot(null) });
  });
});

module.exports = router;
