const nodemailer = require('nodemailer');

let cachedEtherealAccount = null;

function isSmtpConfigured() {
  return Boolean(
    String(process.env.SMTP_USER || '').trim() &&
    String(process.env.SMTP_PASS || '').trim()
  );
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
      <h1 style="margin:0 0 12px; font-size:22px; color:#FFFFFF;">Verify your Spici account</h1>
      <p style="margin:0 0 20px; font-size:14px; line-height:1.6; color:#CBD5E1;">
        Namaste <strong>${safeName}</strong> (@${safeUser}), use the 6-digit verification code below to finish creating your account and open your Spici Feed:
      </p>
      <div style="background:#0B1220; border:1px solid #22D3EE; border-radius:14px; padding:18px; text-align:center; margin-bottom:20px;">
        <span style="font-size:32px; font-weight:800; letter-spacing:8px; color:#22D3EE; font-family:monospace;">${safeOtp}</span>
      </div>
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
  const subject = `Your Spici R&D verification code: ${otp}`;
  const text = `Hello ${displayName || username},\n\nYour Spici verification OTP code is: ${otp}\n\nThis code expires in 10 minutes. Enter it on the Sign In / Register screen to complete registration and open your Feed.\n\n— Spici R&D (India)`;
  const html = buildOtpHtml({ displayName, username, otp });

  // 1. Live SMTP Mode (Gmail, Outlook, Custom SMTP configured in .env)
  if (isSmtpConfigured()) {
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
  sendRegistrationOtp
};
