const express  = require('express');
const bcrypt   = require('bcryptjs');
const jwt      = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const supabase = require('../utils/supabase');
const { sendVerificationEmail, sendPasswordResetEmail } = require('../utils/email');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

function generateCode() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

// ── POST /api/auth/register ──────────────────────────────────────────
router.post('/register', async (req, res) => {
  const { email, username, password, place_id } = req.body;
  if (!email || !username || !password) {
    return res.status(400).json({ error: 'Email, username, and password are required.' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  }
  if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) {
    return res.status(400).json({ error: 'Username must be 3-24 characters (letters, numbers, underscores).' });
  }

  // Check if first admin (becomes owner)
  const { count } = await supabase
    .from('admins')
    .select('*', { count: 'exact', head: true });
  const role = count === 0 ? 'owner' : 'admin';

  const hash   = await bcrypt.hash(password, 12);
  const code   = generateCode();
  const expiry = new Date(Date.now() + 15 * 60 * 1000).toISOString();

  const apiKey = uuidv4();

  const { data, error } = await supabase.from('admins').insert({
    email,
    username,
    password_hash:        hash,
    role,
    is_verified:          false,
    verification_code:    code,
    verification_expires: expiry,
    place_id:             place_id || null,
    api_key:              apiKey,
  }).select('id').single();

  if (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: 'Email or username already registered.' });
    }
    console.error('[Register]', error);
    return res.status(500).json({ error: 'Registration failed. Try again.' });
  }

  try {
    await sendVerificationEmail(email, code);
  } catch (emailErr) {
    console.error('[Email]', emailErr);
    return res.status(500).json({ error: 'Account created but failed to send verification email. Check SMTP settings.' });
  }

  res.json({ message: 'Registered. Check your email for the 6-digit verification code.', role, api_key: apiKey });
});


// ── POST /api/auth/regenerate-key — regenerate admin API key
router.post('/regenerate-key', requireAuth, async (req, res) => {
  const newKey = uuidv4();
  const { error } = await supabase.from('admins').update({ api_key: newKey }).eq('id', req.admin.id);
  if (error) { console.error('[Regenerate API Key]', error); return res.status(500).json({ error: 'Failed to regenerate API key.' }); }
  res.json({ api_key: newKey });
});

// ── POST /api/auth/verify ────────────────────────────────────────────
router.post('/verify', async (req, res) => {
  const { email, code } = req.body;
  if (!email || !code) return res.status(400).json({ error: 'Email and code required.' });

  const { data: admin, error } = await supabase
    .from('admins')
    .select('id, verification_code, verification_expires, is_verified')
    .eq('email', email)
    .single();

  if (error || !admin) return res.status(404).json({ error: 'Account not found.' });
  if (admin.is_verified) return res.json({ message: 'Already verified. You can log in.' });

  if (admin.verification_code !== code) {
    return res.status(400).json({ error: 'Invalid verification code.' });
  }
  if (new Date() > new Date(admin.verification_expires)) {
    return res.status(400).json({ error: 'Verification code expired. Please register again.' });
  }

  await supabase.from('admins').update({
    is_verified:       true,
    verification_code: null,
    verification_expires: null,
  }).eq('id', admin.id);

  res.json({ message: 'Email verified. You can now log in.' });
});

// ── POST /api/auth/login ─────────────────────────────────────────────
router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required.' });

  const { data: admin, error } = await supabase
    .from('admins')
    .select('id, email, username, password_hash, role, is_verified, place_id, api_key')
    .eq('email', email)
    .single();

  if (error || !admin) return res.status(401).json({ error: 'Invalid email or password.' });
  if (!admin.is_verified) return res.status(403).json({ error: 'Email not verified. Check your inbox.' });

  const valid = await bcrypt.compare(password, admin.password_hash);
  if (!valid) return res.status(401).json({ error: 'Invalid email or password.' });

  await supabase.from('admins').update({ last_login: new Date().toISOString() }).eq('id', admin.id);

  const token = jwt.sign(
    { id: admin.id, username: admin.username, role: admin.role, place_id: admin.place_id },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );

  res.json({
    token,
    user: { id: admin.id, username: admin.username, email: admin.email, role: admin.role, place_id: admin.place_id, api_key: admin.api_key },
  });
});

// ── POST /api/auth/forgot-password ──────────────────────────────────
router.post('/forgot-password', async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: 'Email required.' });

  const { data: admin } = await supabase
    .from('admins')
    .select('id')
    .eq('email', email)
    .single();

  // Always return success to prevent email enumeration
  if (!admin) return res.json({ message: 'If that email exists, a reset code has been sent.' });

  const code   = generateCode();
  const expiry = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  await supabase.from('admins').update({
    reset_code:    code,
    reset_expires: expiry,
  }).eq('id', admin.id);

  try { await sendPasswordResetEmail(email, code); } catch (e) { console.error('[Reset Email]', e); }

  res.json({ message: 'If that email exists, a reset code has been sent.' });
});

// ── POST /api/auth/reset-password ───────────────────────────────────
router.post('/reset-password', async (req, res) => {
  const { email, code, newPassword } = req.body;
  if (!email || !code || !newPassword) return res.status(400).json({ error: 'All fields required.' });
  if (newPassword.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });

  const { data: admin } = await supabase
    .from('admins')
    .select('id, reset_code, reset_expires')
    .eq('email', email)
    .single();

  if (!admin || admin.reset_code !== code) return res.status(400).json({ error: 'Invalid reset code.' });
  if (new Date() > new Date(admin.reset_expires)) return res.status(400).json({ error: 'Reset code expired.' });

  const hash = await bcrypt.hash(newPassword, 12);
  await supabase.from('admins').update({
    password_hash: hash,
    reset_code:    null,
    reset_expires: null,
  }).eq('id', admin.id);

  res.json({ message: 'Password reset successfully. You can now log in.' });
});

// ── GET /api/auth/me ─────────────────────────────────────────────────
router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.admin });
});

module.exports = router;