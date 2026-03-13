const express  = require('express');
const supabase = require('../utils/supabase');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// ── GET /api/moderation/bans ─────────────────────────────────────────
router.get('/bans', requireAuth, async (req, res) => {
  const { active_only = 'true', player_name, page = 1, limit = 50 } = req.query;
  const pageNum  = Math.max(1, parseInt(page));
  const limitNum = Math.min(200, Math.max(1, parseInt(limit)));
  const offset   = (pageNum - 1) * limitNum;

  let query = supabase
    .from('bans')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(offset, offset + limitNum - 1);

  if (active_only === 'true') query = query.eq('is_active', true);
  if (player_name) query = query.ilike('username', `%${player_name}%`);

  const { data, error, count } = await query;
  if (error) return res.status(500).json({ error: 'Failed to fetch bans.' });

  res.json({
    bans: data,
    pagination: { page: pageNum, limit: limitNum, total: count, totalPages: Math.ceil(count / limitNum) },
  });
});

// ── GET /api/moderation/bans/:userId ─────────────────────────────────
router.get('/bans/:userId', requireAuth, async (req, res) => {
  const { data, error } = await supabase
    .from('bans')
    .select('*')
    .eq('user_id', req.params.userId)
    .order('created_at', { ascending: false })
    .limit(10);

  if (error) return res.status(500).json({ error: 'Failed to fetch ban record.' });
  res.json({ records: data });
});

// ── POST /api/moderation/ban ─────────────────────────────────────────
router.post('/ban', requireAuth, requireRole('owner', 'admin'), async (req, res) => {
  const { user_id, username, reason, duration_hours } = req.body;

  if (!user_id || !reason) {
    return res.status(400).json({ error: 'user_id and reason are required.' });
  }

  const is_permanent = !duration_hours || duration_hours <= 0;
  const expires_at   = is_permanent
    ? null
    : new Date(Date.now() + duration_hours * 60 * 60 * 1000).toISOString();

  // Upsert — update if exists, insert if not
  const { data, error } = await supabase
    .from('bans')
    .upsert({
      user_id:     parseInt(user_id),
      username:    username || `UID:${user_id}`,
      reason,
      banned_by:   req.admin.username,
      is_permanent,
      expires_at,
      is_active:   true,
      updated_at:  new Date().toISOString(),
    }, { onConflict: 'user_id' })
    .select()
    .single();

  if (error) {
    console.error('[Ban]', error);
    return res.status(500).json({ error: 'Failed to create ban.' });
  }

  // Log the action
  await supabase.from('logs').insert({
    type:        'ban',
    player_name: username || `UID:${user_id}`,
    player_id:   parseInt(user_id),
    message:     reason,
    details:     { banned_by: req.admin.username, duration_hours, source: 'dashboard' },
  });

  res.json({ message: 'Ban created.', ban: data });
});

// ── POST /api/moderation/unban ───────────────────────────────────────
router.post('/unban', requireAuth, requireRole('owner', 'admin'), async (req, res) => {
  const { user_id } = req.body;
  if (!user_id) return res.status(400).json({ error: 'user_id required.' });

  const { data: ban } = await supabase
    .from('bans')
    .select('username')
    .eq('user_id', parseInt(user_id))
    .eq('is_active', true)
    .single();

  if (!ban) return res.status(404).json({ error: 'No active ban found for that user.' });

  const { error } = await supabase
    .from('bans')
    .update({ is_active: false, updated_at: new Date().toISOString() })
    .eq('user_id', parseInt(user_id));

  if (error) return res.status(500).json({ error: 'Failed to unban.' });

  // Log the action
  await supabase.from('logs').insert({
    type:        'unban',
    player_name: ban.username,
    player_id:   parseInt(user_id),
    details:     { unbanned_by: req.admin.username, source: 'dashboard' },
  });

  res.json({ message: 'Player unbanned.' });
});

// ── POST /api/moderation/kick-note ───────────────────────────────────
// Record a kick note (dashboard can't directly kick, but logs it)
router.post('/kick-note', requireAuth, requireRole('owner', 'admin', 'moderator'), async (req, res) => {
  const { user_id, username, reason } = req.body;
  if (!user_id || !reason) return res.status(400).json({ error: 'user_id and reason required.' });

  await supabase.from('logs').insert({
    type:        'kick',
    player_name: username || `UID:${user_id}`,
    player_id:   parseInt(user_id),
    message:     reason,
    details:     { kicked_by: req.admin.username, source: 'dashboard' },
  });

  res.json({ message: 'Kick note recorded. Player will be removed on next server sync.' });
});

// ── GET /api/moderation/admins ───────────────────────────────────────
router.get('/admins', requireAuth, requireRole('owner'), async (req, res) => {
  const { data, error } = await supabase
    .from('admins')
    .select('id, username, email, role, is_verified, last_login, created_at')
    .order('created_at');

  if (error) return res.status(500).json({ error: 'Failed to fetch admins.' });
  res.json({ admins: data });
});

// ── PATCH /api/moderation/admins/:id/role ────────────────────────────
router.patch('/admins/:id/role', requireAuth, requireRole('owner'), async (req, res) => {
  const { role } = req.body;
  if (!['admin', 'moderator'].includes(role)) {
    return res.status(400).json({ error: 'Role must be admin or moderator.' });
  }
  if (req.params.id === req.admin.id) {
    return res.status(400).json({ error: 'Cannot change your own role.' });
  }
  const { error } = await supabase.from('admins').update({ role }).eq('id', req.params.id);
  if (error) return res.status(500).json({ error: 'Failed to update role.' });
  res.json({ message: 'Role updated.' });
});

module.exports = router;