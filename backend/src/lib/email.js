'use strict';

const nodemailer = require('nodemailer');

const APP_NAME = 'NavGuard';

// Read the settings when they are needed, so tests and .env changes are honoured.
function getEmailConfig() {
  const user = process.env.EMAIL_USER?.trim();
  return {
    host: process.env.SMTP_HOST?.trim() || 'smtp.gmail.com',
    port: Number.parseInt(process.env.SMTP_PORT, 10) || 587,
    user,
    pass: process.env.EMAIL_PASS?.trim(),
    // Some providers use a login that is different from the sender address.
    from: process.env.EMAIL_FROM?.trim() || user,
    frontendUrl: process.env.FRONTEND_URL?.trim()
  };
}

function isEmailConfigured() {
  const { user, pass, frontendUrl } = getEmailConfig();
  return Boolean(user && pass && frontendUrl && URL.canParse(frontendUrl));
}

// The token goes after "#". Browsers never send that part to a web server,
// so it stays out of server access logs.
function buildResetUrl(token) {
  const url = new URL('/reset-password', getEmailConfig().frontendUrl);
  url.hash = `token=${token}`;
  return url.toString();
}

function buildResetEmail(resetUrl, minutes) {
  const text = [
    `${APP_NAME} password reset`,
    '',
    'We received a request to reset your password. Open this link to choose a new one:',
    resetUrl,
    '',
    `The link expires in ${minutes} minutes and works only once.`,
    'If you did not request this, ignore this email. Your password has not changed.'
  ].join('\n');

  const html = `
<div style="background:#f1f5f9;padding:32px 16px;font-family:Arial,sans-serif;color:#0f172a">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;padding:32px">
    <h1 style="margin:0 0 24px;color:#2563eb;font-size:24px">${APP_NAME}</h1>
    <h2 style="margin:0 0 12px;font-size:18px">Reset your password</h2>
    <p style="line-height:1.5">We received a request to reset the password for your ${APP_NAME} account.</p>
    <p style="margin:24px 0">
      <a href="${resetUrl}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 24px;border-radius:10px">Reset Password</a>
    </p>
    <p style="line-height:1.5">This link expires in ${minutes} minutes and works only once.</p>
    <p style="line-height:1.5;color:#64748b;font-size:13px">If you did not request this, ignore this email. Your password has not changed.</p>
  </div>
</div>`;

  return { subject: `Reset your ${APP_NAME} password`, text, html };
}

async function sendPasswordResetEmail(to, token, minutes) {
  const { host, port, user, pass, from } = getEmailConfig();
  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465, // 465 encrypts from the start; 587 and 2525 upgrade with STARTTLS.
    requireTLS: !['localhost', '127.0.0.1'].includes(host), // Never send the password unencrypted.
    auth: { user, pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000
  });

  await transporter.sendMail({
    from: { name: APP_NAME, address: from },
    to,
    ...buildResetEmail(buildResetUrl(token), minutes)
  });
}

module.exports = { isEmailConfigured, sendPasswordResetEmail };
