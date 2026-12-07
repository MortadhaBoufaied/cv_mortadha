'use strict';

let nodemailer;
try {
  // Optional at development time; declared as a production dependency.
  nodemailer = require('nodemailer');
} catch (_) {
  nodemailer = null;
}

const fs = require('fs');
const { ENV } = require('../models/database');

function testOutboxPath() {
  return String(ENV.NODE_ENV || '').toLowerCase() === 'test' ? String(ENV.CVBUILDR_TEST_MAIL_OUTBOX || '') : '';
}

function smtpConfig() {
  const host = String(ENV.SMTP_HOST || '').trim();
  const port = Number(ENV.SMTP_PORT || 587);
  const user = String(ENV.SMTP_USER || '').trim();
  const pass = String(ENV.SMTP_PASSWORD || '');
  const from = String(ENV.SMTP_FROM || user).trim();
  const secure = String(ENV.SMTP_SECURE || '').toLowerCase() === 'true' || port === 465;
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !user || !pass || !from) return null;
  return { host, port, secure, auth: { user, pass }, from };
}

function isConfigured() {
  return Boolean(testOutboxPath()) || Boolean(nodemailer && smtpConfig());
}

async function sendPasswordResetEmail({ to, code, expiresMinutes = 15 }) {
  const outbox = testOutboxPath();
  if (outbox) {
    fs.mkdirSync(require('path').dirname(outbox), { recursive: true });
    fs.appendFileSync(outbox, `${JSON.stringify({ to, code, expiresMinutes, createdAt: new Date().toISOString() })}\n`, { mode: 0o600 });
    return;
  }
  const config = smtpConfig();
  if (!nodemailer || !config) {
    const error = new Error('Password recovery is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, and SMTP_FROM.');
    error.statusCode = 503;
    throw error;
  }

  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: !config.secure,
    auth: config.auth,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000
  });

  await transporter.sendMail({
    from: config.from,
    to,
    subject: 'Your CVBuildr password reset code',
    text: `Your CVBuildr password reset code is ${code}. It expires in ${expiresMinutes} minutes. If you did not request this, you can ignore this email.`,
    html: `<!doctype html><html lang="en"><body style="margin:0;padding:32px;background:#f5f7fb;font-family:Arial,sans-serif;color:#172033"><main style="max-width:520px;margin:auto;padding:32px;background:#fff;border:1px solid #e4e9f2;border-radius:16px"><p style="color:#2563eb;font-weight:700">CVBuildr</p><h1 style="font-size:22px">Reset your password</h1><p>Use this verification code to continue:</p><p style="font-size:28px;letter-spacing:8px;font-weight:700;padding:16px;background:#f4f7ff;border-radius:10px;text-align:center">${code}</p><p>This code expires in ${expiresMinutes} minutes. If you did not request this, you can ignore this email.</p></main></body></html>`
  });
}

module.exports = { isConfigured, sendPasswordResetEmail };
