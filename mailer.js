const nodemailer = require('nodemailer');

let cachedEtherealAccount = null;

function isResendConfigured() {
  return Boolean(String(process.env.RESEND_API_KEY || '').trim());
}

function hasSmtpCredentials() {
  return Boolean(
    String(process.env.SMTP_USER || '').trim() &&
    String(process.env.SMTP_PASS || '').trim()
  );
}

function isSmtpConfigured() {
  return isResendConfigured() || hasSmtpCredentials();
}

function getModeLabel() {
  if (isResendConfigured()) {
    const from = String(process.env.RESEND_FROM || 'Spici R&D <onboarding@resend.dev>').trim();
    return `Live Resend API (.env configured, from: ${from})`;
  }
  if (hasSmtpCredentials()) {
    return 'Live SMTP (.env configured)';
  }
  return 'Ethereal/Sandbox Fallback (add RESEND_API_KEY or SMTP_USER & SMTP_PASS in .env)';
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

/**
 * Send registration OTP email using real SMTP (.env) when configured,
 * otherwise falls back to Ethereal SMTP test mailbox or console fallback.
 */
async function sendRegistrationOtp({ toEmail, displayName, username, otp }) {
  const subject = `${otp} is your Spici R&D verification code`;
  const text = `${otp} is your Spici R&D verification OTP code (valid for 10 minutes).\n\nHello ${displayName || username},\nCopy and paste ${otp} on the Verification screen to verify your email and open your Spici Feed.\n\n— Spici R&D (India)`;
  const html = buildOtpHtml({ displayName, username, otp });

  // 1. Live Resend API Mode (RESEND_API_KEY configured in .env)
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
        console.log(`[MAILER:RESEND] OTP email delivered to ${toEmail} (id: ${resJson.id})`);
        return {
          deliveryMode: 'smtp',
          provider: 'resend',
          sentTo: toEmail,
          messageId: resJson.id || ''
        };
      }
      const errMsg = resJson.message || `Resend HTTP ${resp.status}`;
      // On Resend unverified-domain / test-recipient restriction, fall back to Ethereal/Sandbox cleanly
      const isResendSandboxRestriction =
        (resp.status === 403 || resp.status === 422) &&
        /testing emails|testing email address|verify a domain/i.test(errMsg);
      if (isResendSandboxRestriction) {
        console.warn(`[MAILER:RESEND] Sandbox restriction for ${toEmail}: ${errMsg}`);
      } else {
        throw new Error(errMsg);
      }
    } catch (resendErr) {
      if (!/testing emails|testing email address|verify a domain/i.test(String(resendErr.message || ''))) {
        throw resendErr;
      }
    }
  }

  // 2. Live SMTP Mode (Gmail, Outlook, Custom SMTP configured in .env)
  if (hasSmtpCredentials()) {
    const host = String(process.env.SMTP_HOST || 'smtp.gmail.com').trim();
    const port = Number(process.env.SMTP_PORT || 465);
    const secure = process.env.SMTP_SECURE !== undefined
      ? String(process.env.SMTP_SECURE).toLowerCase() === 'true'
      : port === 465;
    const user = String(process.env.SMTP_USER).trim();
    const pass = String(process.env.SMTP_PASS).replace(/\s+/g, '');
    const from = String(process.env.SMTP_FROM || `Spici R&D <${user}>`).trim();

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 10000
    });

    const info = await transporter.sendMail({
      from,
      to: toEmail,
      subject,
      text,
      html
    });

    console.log(`[MAILER] Real SMTP OTP email sent to ${toEmail} (messageId: ${info.messageId})`);
    return {
      deliveryMode: 'smtp',
      sentTo: toEmail,
      messageId: info.messageId
    };
  }

  // 2. Fallback: Ethereal SMTP sandbox (actually transmits email over SMTP with a preview URL)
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
    console.log(`[MAILER:SANDBOX] OTP ${otp} for ${toEmail} sent via Ethereal SMTP -> ${previewUrl}`);
    return {
      deliveryMode: 'ethereal',
      sentTo: toEmail,
      previewUrl,
      sandboxOtp: otp
    };
  } catch (err) {
    // 3. Offline / firewall fallback: log OTP in server terminal & mark local sandbox
    console.log(`[MAILER:LOCAL] SMTP not configured & Ethereal unavailable (${err.message}). OTP for ${toEmail}: ${otp}`);
    return {
      deliveryMode: 'local-sandbox',
      sentTo: toEmail,
      previewUrl: '',
      sandboxOtp: otp
    };
  }
}

module.exports = {
  isSmtpConfigured,
  isResendConfigured,
  getModeLabel,
  sendRegistrationOtp
};
