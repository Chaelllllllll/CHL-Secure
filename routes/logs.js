const express  = require('express');
const supabase = require('../utils/supabase');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

const LOG_TYPES = [
  'join', 'leave', 'ban', 'kick', 'unban',
  'exploit', 'chat', 'chat_violation',
  'alt_detection', 'gui_injection',
  'screening_kick', 'screening_warn',
  'server_start', 'server_stop',
];

// ── GET /api/logs ────────────────────────────────────────────────────
// Query params:
//   type        — filter by log type (or comma-separated list)
//   player_id   — filter by Roblox UserId
//   player_name — partial match on player name
//   game_name   — filter by game
//   from        — ISO date start
//   to          — ISO date end
//   page        — page number (default 1)
//   limit       — results per page (default 50, max 200)
router.get('/', requireAuth, async (req, res) => {
  const {
    type, player_id, player_name, game_name,
    from, to, page = 1, limit = 50,
  } = req.query;

  const pageNum  = Math.max(1, parseInt(page));
  const limitNum = Math.min(200, Math.max(1, parseInt(limit)));
  const offset   = (pageNum - 1) * limitNum;

  let query = supabase
    .from('logs')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(offset, offset + limitNum - 1);

  if (type) {
    const types = type.split(',').map(t => t.trim()).filter(t => LOG_TYPES.includes(t));
    if (types.length === 1) query = query.eq('type', types[0]);
    else if (types.length > 1) query = query.in('type', types);
  }
  if (player_id) query = query.eq('player_id', parseInt(player_id));
  if (player_name) query = query.ilike('player_name', `%${player_name}%`);
  if (game_name)   query = query.ilike('game_name', `%${game_name}%`);
  if (from) query = query.gte('created_at', new Date(from).toISOString());
  if (to)   query = query.lte('created_at', new Date(to).toISOString());

  const { data, error, count } = await query;

  if (error) {
    console.error('[Logs GET]', error);
    return res.status(500).json({ error: 'Failed to fetch logs.' });
  }

  res.json({
    logs: data,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total: count,
      totalPages: Math.ceil(count / limitNum),
    },
  });
});

// ── GET /api/logs/stats ──────────────────────────────────────────────
// Returns counts per log type for the last 24 hours
router.get('/stats', requireAuth, async (req, res) => {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  const { data, error } = await supabase
    .from('logs')
    .select('type')
    .gte('created_at', since);

  if (error) return res.status(500).json({ error: 'Failed to fetch stats.' });

  const stats = {};
  for (const row of data) {
    stats[row.type] = (stats[row.type] || 0) + 1;
  }
  res.json({ stats, since });
});

// ── GET /api/logs/types ───────────────────────────────────────────────
router.get('/types', requireAuth, (req, res) => {
  res.json({ types: LOG_TYPES });
});

// ── DELETE /api/logs/:id ─────────────────────────────────────────────
router.delete('/:id', requireAuth, async (req, res) => {
  if (req.admin.role !== 'owner') {
    return res.status(403).json({ error: 'Only owners can delete logs.' });
  }
  const { error } = await supabase.from('logs').delete().eq('id', req.params.id);
  if (error) return res.status(500).json({ error: 'Failed to delete log.' });
  res.json({ message: 'Log deleted.' });
});

module.exports = router;