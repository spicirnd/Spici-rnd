const nodemailer = require('nodemailer');
const security = require('../config/security');

let cachedEtherealAccount = null;

function isBrevoConfigured() {
  return Boolean(String(process.env.BREVO_API_KEY || '').trim());
}

function isResendConfigured() {
  return Boolean(String(process.env.RESEND_API_KEY || '').trim());
}

function hasSmtpCredentials() {
  return Boolean(
    String(process.env.SMTP_USER || '').trim() &&
    String(process.env.SMTP_PASS || '').trim()
  );
}

function isProductionRuntime() {
  return security.isProductionRuntime();
}

function isSandboxOtpEnabled() {
  if (security.isProductionRuntime()) return false;
  return (
    String(process.env.ALLOW_SANDBOX_OTP || '').toLowerCase() === 'true' ||
    process.env.NODE_ENV === 'test'
  );
}

function isSmtpConfigured() {
  return isBrevoConfigured() || hasSmtpCredentials() || isResendConfigured();
}

function parseFromAddress(rawFrom, fallbackEmail = 'spicirnd@gmail.com', fallbackName = 'Spici R&D') {
  const raw = String(rawFrom || '').trim();
  const match = raw.match(/^(.*?)\s*<([^>]+)>$/);
  if (match) {
    return {
      name: match[1].replace(/^["']|["']$/g, '').trim() || fallbackName,
      email: match[2].trim()
    };
  }
  if (raw && raw.includes('@')) {
    return { name: fallbackName, email: raw };
  }
  return { name: fallbackName, email: fallbackEmail };
}

function getModeLabel() {
  if (isBrevoConfigured()) {
    const sender = parseFromAddress(
      process.env.BREVO_SENDER_EMAIL || process.env.BREVO_FROM_EMAIL || process.env.SMTP_FROM || process.env.SMTP_USER,
      'spicirnd@gmail.com',
      String(process.env.BREVO_FROM_NAME || 'Spici R&D').trim()
    );
    return `Live Brevo HTTPS API (from: ${sender.email})`;
  }
  if (hasSmtpCredentials()) {
    return `Live SMTP (${String(process.env.SMTP_USER).trim()})`;
  }
  if (isResendConfigured()) {
    const from = String(process.env.RESEND_FROM || 'Spici R&D <onboarding@resend.dev>').trim();
    return `Live Resend API (.env configured, from: ${from})`;
  }
  return 'Ethereal/Sandbox Fallback (add BREVO_API_KEY, SMTP_USER & SMTP_PASS, or RESEND_API_KEY in .env)';
}

function buildOtpHtml({ displayName, username, otp }) {
  const safeName = String(displayName || username || 'Explorer')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const safeUser = String(username || '').replace(/</g, '&lt;');
  const safeOtp = String(otp || '');

  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background:#04060C; color:#F8FAFC; padding:32px; border-radius:16px; max-width:520px; margin:0 auto; border:1px solid #1E293B;">
      <p style="margin:0 0 8px; font-size:12px; letter-spacing:2px; text-transform:uppercase; color:#F5B041; font-weight:700;">Spici R&amp;D &bull; S &middot; P/C &middot; I</p>
      <div style="background:#0B1220; border:1px solid #22D3EE; border-radius:14px; padding:18px; text-align:center; margin:12px 0 18px;">
        <div style="font-size:11px; text-transform:uppercase; letter-spacing:1.5px; color:#94A3B8; margin-bottom:6px;">Your Verification Code (Tap &amp; Copy OTP)</div>
        <span style="font-size:34px; font-weight:800; letter-spacing:8px; color:#22D3EE; font-family:monospace; user-select:all; -webkit-user-select:all;">${safeOtp}</span>
      </div>
      <h1 style="margin:0 0 10px; font-size:20px; color:#FFFFFF;">Verify your Spici account</h1>
      <p style="margin:0 0 14px; font-size:14px; line-height:1.6; color:#CBD5E1;">
        Namaste <strong>${safeName}</strong> (@${safeUser}), enter or paste the 6-digit OTP code above to verify your email and open your Spici Feed.
      </p>
      <p style="margin:0 0 8px; font-size:12px; color:#94A3B8;">This OTP expires in <strong>10 minutes</strong>. Do not share this code with anyone.</p>
      <p style="margin:0; font-size:11px; color:#64748B;">If you did not request this signup on Spici R&amp;D, you can safely ignore this email.</p>
    </div>
  `;
}

async function sendMailMessage({ toEmail, toName = '', subject, text, html, logTag = 'MAILER', sandboxMeta = {} }) {
  let lastDiagnosticError = '';

  // 1. Live Brevo HTTPS REST API (Port 443, works on Render Free Tier from verified sender without custom domain)
  if (isBrevoConfigured()) {
    const brevoKey = String(process.env.BREVO_API_KEY).trim();
    const fallbackName = String(process.env.BREVO_FROM_NAME || 'Spici R&D').trim();
    const sender = parseFromAddress(
      process.env.BREVO_SENDER_EMAIL || process.env.BREVO_FROM_EMAIL || process.env.SMTP_FROM || process.env.SMTP_USER,
      'spicirnd@gmail.com',
      fallbackName
    );
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    try {
      const resp = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': brevoKey,
          'Content-Type': 'application/json',
          accept: 'application/json'
        },
        body: JSON.stringify({
          sender: { name: sender.name, email: sender.email },
          to: [{ email: toEmail, name: toName || toEmail }],
          subject,
          htmlContent: html,
          textContent: text
        }),
        signal: controller.signal
      });
      const rawBody = await resp.text().catch(() => '');
      let resJson = {};
      try {
        resJson = rawBody ? JSON.parse(rawBody) : {};
      } catch {
        resJson = {};
      }
      if (!resp.ok) {
        console.error(`[MAILER:BREVO] ${logTag} failed for ${toEmail} (HTTP ${resp.status}): ${rawBody || resp.statusText}`);
        throw new Error(resJson.message || `Brevo HTTP ${resp.status}: ${rawBody || resp.statusText}`);
      }
      console.log(`[MAILER:BREVO] ${logTag} email delivered to ${toEmail} (messageId: ${resJson.messageId || 'ok'})`);
      return {
        deliveryMode: 'smtp',
        provider: 'brevo',
        sentTo: toEmail,
        messageId: resJson.messageId || ''
      };
    } catch (brevoErr) {
      const errMsg = brevoErr.name === 'AbortError'
        ? 'Brevo HTTPS request timed out after 10s'
        : (brevoErr.message || String(brevoErr));
      console.error(`[MAILER:BREVO] ${logTag} error for ${toEmail} (falling back to SMTP if configured): ${errMsg}`);
      lastDiagnosticError = errMsg;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  // 2. Live SMTP Mode (Gmail / Custom SMTP — tries configured port, then 587 STARTTLS fallback)
  if (hasSmtpCredentials()) {
    const host = String(process.env.SMTP_HOST || 'smtp.gmail.com').trim();
    const primaryPort = Number(process.env.SMTP_PORT || 465);
    const user = String(process.env.SMTP_USER).trim();
    const pass = String(process.env.SMTP_PASS).replace(/\s+/g, '');
    const from = String(process.env.SMTP_FROM || `Spici R&D <${user}>`).trim();

    const portsToTry = process.env.SMTP_PORT ? [primaryPort] : [465, 587];
    let smtpError = null;
    for (const port of portsToTry) {
      const secure = process.env.SMTP_SECURE !== undefined
        ? String(process.env.SMTP_SECURE).toLowerCase() === 'true'
        : port === 465;
      try {
        const transporter = nodemailer.createTransport({
          host,
          port,
          secure,
          auth: { user, pass },
          connectionTimeout: 7000,
          greetingTimeout: 7000,
          socketTimeout: 8000
        });
        const info = await transporter.sendMail({
          from,
          to: toEmail,
          subject,
          text,
          html
        });
        console.log(`[MAILER:SMTP] ${logTag} email delivered to ${toEmail} on port ${port} (messageId: ${info.messageId})`);
        return {
          deliveryMode: 'smtp',
          provider: 'smtp',
          sentTo: toEmail,
          messageId: info.messageId
        };
      } catch (err) {
        smtpError = err;
        console.warn(`[MAILER:SMTP] Port ${port} failed for ${toEmail}: ${err.message}`);
      }
    }
    console.error(`[MAILER:SMTP] ${logTag} all ports failed for ${toEmail}:`, smtpError ? smtpError.message : 'Unknown SMTP error');
    throw new Error(smtpError ? `SMTP delivery failed: ${smtpError.message}` : 'SMTP delivery failed.');
  } else if (String(process.env.SMTP_PASS || '').trim() && !String(process.env.SMTP_USER || '').trim()) {
    lastDiagnosticError = 'SMTP_USER is missing in Environment Variables (set SMTP_USER=spicirnd@gmail.com alongside SMTP_PASS).';
  }

  // 3. Live Resend API Mode (RESEND_API_KEY configured in .env)
  if (isResendConfigured()) {
    const apiKey = String(process.env.RESEND_API_KEY).trim();
    const from = String(process.env.RESEND_FROM || 'Spici R&D <onboarding@resend.dev>').trim();
    const replyTo = String(process.env.RESEND_REPLY_TO || 'spicirnd@gmail.com').trim();
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from,
          to: [toEmail],
          reply_to: replyTo || undefined,
          subject,
          html,
          text
        })
      });
      const resJson = await resp.json().catch(() => ({}));
      if (resp.ok) {
        console.log(`[MAILER:RESEND] ${logTag} email delivered to ${toEmail} (id: ${resJson.id})`);
        return {
          deliveryMode: 'smtp',
          provider: 'resend',
          sentTo: toEmail,
          messageId: resJson.id || ''
        };
      }
      const errMsg = resJson.message || `Resend HTTP ${resp.status}`;
      const isResendSandboxRestriction =
        (resp.status === 403 || resp.status === 422) &&
        /testing emails|testing email address|verify a domain/i.test(errMsg);
      if (isResendSandboxRestriction) {
        console.warn(`[MAILER:RESEND] Sandbox restriction for ${toEmail}: ${errMsg}`);
        lastDiagnosticError = errMsg;
      } else {
        throw new Error(errMsg);
      }
    } catch (resendErr) {
      if (!/testing emails|testing email address|verify a domain/i.test(String(resendErr.message || ''))) {
        throw resendErr;
      }
    }
  }

  // 4. Production Guard: NEVER leak OTP or run Sandbox Mode on live Render/Production unless explicitly enabled
  if (isProductionRuntime()) {
    throw new Error(
      lastDiagnosticError ||
      'Live email delivery is not configured yet (set BREVO_API_KEY over HTTPS, or SMTP_USER + SMTP_PASS).'
    );
  }

  // 5. Local Dev Fallback: Ethereal SMTP sandbox (actually transmits email over SMTP with a preview URL)
  try {
    if (!cachedEtherealAccount) {
      cachedEtherealAccount = await Promise.race([
        nodemailer.createTestAccount(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Ethereal timeout')), 4500))
      ]);
    }
    const etherealTransporter = nodemailer.createTransport({
      host: cachedEtherealAccount.smtp.host,
      port: cachedEtherealAccount.smtp.port,
      secure: cachedEtherealAccount.smtp.secure,
      auth: {
        user: cachedEtherealAccount.user,
        pass: cachedEtherealAccount.pass
      },
      connectionTimeout: 4500,
      greetingTimeout: 4500,
      socketTimeout: 5000
    });

    const info = await Promise.race([
      etherealTransporter.sendMail({
        from: 'Spici R&D <no-reply@spici.in>',
        to: toEmail,
        subject,
        text,
        html
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Ethereal send timeout')), 5000))
    ]);

    const previewUrl = nodemailer.getTestMessageUrl(info) || '';
    console.log(`[MAILER:SANDBOX] ${logTag} for ${toEmail} sent via Ethereal SMTP -> ${previewUrl}`);
    return {
      deliveryMode: 'ethereal',
      sentTo: toEmail,
      previewUrl,
      ...sandboxMeta
    };
  } catch (err) {
    // 3. Offline / firewall fallback: log in server terminal & mark local sandbox
    console.log(`[MAILER:LOCAL] SMTP not configured & Ethereal unavailable (${err.message}). ${logTag} for ${toEmail}`);
    return {
      deliveryMode: 'local-sandbox',
      sentTo: toEmail,
      previewUrl: '',
      ...sandboxMeta
    };
  }
}

/**
 * Send registration OTP email using real SMTP (.env) when configured,
 * otherwise falls back to Ethereal SMTP test mailbox or console fallback.
 */
async function sendRegistrationOtp({ toEmail, displayName, username, otp }) {
  const subject = `${otp} is your Spici R&D verification code`;
  const text = `${otp} is your Spici R&D verification OTP code (valid for 10 minutes).\n\nHello ${displayName || username},\nCopy and paste ${otp} on the Verification screen to verify your email and open your Spici Feed.\n\n— Spici R&D (India)`;
  const html = buildOtpHtml({ displayName, username, otp });
  return sendMailMessage({
    toEmail,
    toName: displayName || username || toEmail,
    subject,
    text,
    html,
    logTag: 'OTP',
    sandboxMeta: { sandboxOtp: otp }
  });
}

async function sendR2QuotaAlert({ toEmail, totalBytes, maxBytes }) {
  const recipient = String(toEmail || '').trim();
  if (!recipient) {
    console.warn('[MAILER] ADMIN_ALERT_EMAIL is not set; skipping R2 storage limit alert email.');
    return null;
  }
  const usedGb = (Number(totalBytes || 0) / (1024 * 1024 * 1024)).toFixed(2);
  const limitGb = (Number(maxBytes || 0) / (1024 * 1024 * 1024)).toFixed(2);
  const subject = 'Spici R&D Alert: R2 Media Storage Limit Reached (9.5 GB)';
  const text = `Cloudflare R2 media storage usage has reached ${usedGb} GB (limit: ${limitGb} GB). New uploads have been automatically paused (HTTP 503).`;
  const html = `<p><strong>Cloudflare R2 Media Storage Limit Reached</strong></p><p>Current usage: <strong>${usedGb} GB</strong> / Limit: <strong>${limitGb} GB</strong>.</p><p>Media uploads have been automatically paused (HTTP 503) to prevent overage charges.</p>`;
  return sendMailMessage({
    toEmail: recipient,
    toName: 'Spici Admin',
    subject,
    text,
    html,
    logTag: 'R2_QUOTA_ALERT'
  });
}

module.exports = {
  isSmtpConfigured,
  isBrevoConfigured,
  isResendConfigured,
  isSandboxOtpEnabled,
  getModeLabel,
  sendRegistrationOtp,
  sendR2QuotaAlert
};
