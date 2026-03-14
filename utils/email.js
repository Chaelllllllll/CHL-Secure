const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
  host:   process.env.SMTP_HOST,
  port:   parseInt(process.env.SMTP_PORT) || 587,
  secure: process.env.SMTP_SECURE === 'true',
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
  tls: {
    rejectUnauthorized: process.env.SMTP_ALLOW_SELF_SIGNED === 'true' ? false : true,
  },
});

async function sendVerificationEmail(to, code) {
  await transporter.sendMail({
    from:    process.env.EMAIL_FROM || 'CHL Secure <noreply@example.com>',
    to,
    subject: 'CHL Secure — Email Verification',
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;background:#0f172a;color:#f1f5f9;border-radius:12px;">
        <div style="text-align:center;margin-bottom:24px;">
          <h1 style="color:#6366f1;margin:0;font-size:24px;">CHL SECURE</h1>
          <p style="color:#94a3b8;margin:4px 0 0;">Admin Dashboard</p>
        </div>
        <h2 style="font-size:18px;margin-bottom:8px;">Verify your email</h2>
        <p style="color:#94a3b8;margin-bottom:24px;">Enter this code to complete your registration:</p>
        <div style="background:#1e293b;border:1px solid #334155;border-radius:8px;padding:20px;text-align:center;margin-bottom:24px;">
          <span style="font-size:36px;font-weight:700;letter-spacing:12px;color:#6366f1;">${code}</span>
        </div>
        <p style="color:#94a3b8;font-size:13px;">This code expires in <strong>15 minutes</strong>.<br>If you didn't request this, ignore this email.</p>
      </div>
    `,
  });
}

async function sendPasswordResetEmail(to, code) {
  await transporter.sendMail({
    from:    process.env.EMAIL_FROM || 'CHL Secure <noreply@example.com>',
    to,
    subject: 'CHL Secure — Password Reset',
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;background:#0f172a;color:#f1f5f9;border-radius:12px;">
        <div style="text-align:center;margin-bottom:24px;">
          <h1 style="color:#6366f1;margin:0;font-size:24px;">CHL SECURE</h1>
        </div>
        <h2 style="font-size:18px;margin-bottom:8px;">Password reset</h2>
        <p style="color:#94a3b8;margin-bottom:24px;">Your password reset code:</p>
        <div style="background:#1e293b;border:1px solid #334155;border-radius:8px;padding:20px;text-align:center;margin-bottom:24px;">
          <span style="font-size:36px;font-weight:700;letter-spacing:12px;color:#f59e0b;">${code}</span>
        </div>
        <p style="color:#94a3b8;font-size:13px;">Expires in <strong>15 minutes</strong>. If you didn't request this, ignore this email.</p>
      </div>
    `,
  });
}

module.exports = { sendVerificationEmail, sendPasswordResetEmail };