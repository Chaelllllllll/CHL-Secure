const express  = require('express');
const supabase = require('../utils/supabase');
const { requireRobloxSecret } = require('../middleware/auth');

const router = express.Router();

// All routes here require the shared Roblox API secret header

// ── POST /api/roblox/log ─────────────────────────────────────────────
// Roblox game server sends logs here
router.post('/log', requireRobloxSecret, async (req, res) => {
  const { type, gameName, placeId, jobId, timestamp, data } = req.body;

  if (!type || !data) {
    return res.status(400).json({ error: 'type and data required.' });
  }

  const logEntry = {
    type,
    game_name:   gameName || null,
    place_id:    placeId  || null,
    job_id:      jobId    || null,
    player_name: data.player_name  || null,
    player_id:   data.player_id    ? parseInt(data.player_id) : null,
    account_age: data.account_age  || null,
    message:     data.message      || data.reason || data.detection || null,
    details:     data,
    created_at:  timestamp ? new Date(timestamp * 1000).toISOString() : new Date().toISOString(),
  };

  const { error } = await supabase.from('logs').insert(logEntry);

  if (error) {
    console.error('[Roblox Log]', error);
    return res.status(500).json({ error: 'Failed to store log.' });
  }

  res.status(200).json({ ok: true });
});

// ── GET /api/roblox/bans ─────────────────────────────────────────────
// Roblox game server polls this to sync bans from dashboard
// Only returns bans created/updated in the last 24 hours (or all if ?all=1)
router.get('/bans', requireRobloxSecret, async (req, res) => {
  const fetchAll = req.query.all === '1';
  const since    = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  let query = supabase
    .from('bans')
    .select('user_id, username, reason, is_permanent, expires_at, is_active, updated_at')
    .eq('is_active', true);

  if (!fetchAll) {
    query = query.gte('updated_at', since);
  }

  const { data, error } = await query;
  if (error) return res.status(500).json({ error: 'Failed to fetch bans.' });

  res.json({ bans: data, timestamp: Date.now() });
});

// ── GET /api/roblox/banned/:userId ───────────────────────────────────
// Quick lookup: is a specific player banned?
router.get('/banned/:userId', requireRobloxSecret, async (req, res) => {
  const userId = parseInt(req.params.userId);
  if (!userId) return res.status(400).json({ error: 'Invalid userId.' });

  const { data, error } = await supabase
    .from('bans')
    .select('user_id, reason, is_permanent, expires_at, is_active')
    .eq('user_id', userId)
    .eq('is_active', true)
    .single();

  if (error || !data) {
    return res.json({ banned: false });
  }

  // Check expiry
  if (!data.is_permanent && data.expires_at) {
    if (new Date() > new Date(data.expires_at)) {
      // Auto-deactivate expired ban
      await supabase.from('bans').update({ is_active: false }).eq('user_id', userId);
      return res.json({ banned: false });
    }
  }

  res.json({ banned: true, reason: data.reason, is_permanent: data.is_permanent, expires_at: data.expires_at });
});

// ── POST /api/roblox/ban ─────────────────────────────────────────────
// Roblox can also push bans directly (e.g. from anticheat)
router.post('/ban', requireRobloxSecret, async (req, res) => {
  const { user_id, username, reason, source, duration_secs } = req.body;
  if (!user_id || !reason) return res.status(400).json({ error: 'user_id and reason required.' });

  const is_permanent = !duration_secs || duration_secs <= 0;
  const expires_at   = is_permanent
    ? null
    : new Date(Date.now() + duration_secs * 1000).toISOString();

  await supabase.from('bans').upsert({
    user_id:     parseInt(user_id),
    username:    username || `UID:${user_id}`,
    reason,
    banned_by:   source || 'CHL Secure (in-game)',
    is_permanent,
    expires_at,
    is_active:   true,
    updated_at:  new Date().toISOString(),
  }, { onConflict: 'user_id' });

  res.json({ ok: true });
});

module.exports = router;