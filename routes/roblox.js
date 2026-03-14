const express  = require('express');
const supabase = require('../utils/supabase');
const events = require('../utils/events');
const { requireRobloxSecret, requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// ── GET /api/roblox/config — fetch security config for a place
router.get('/config', requireRobloxSecret, async (req, res) => {
  // Disabled: security config is now managed only in the SecurityConfig ModuleScript.
  return res.status(410).json({ error: 'Disabled: security config managed in SecurityConfig ModuleScript.' });
});

// ── POST /api/roblox/log
router.post('/log', requireRobloxSecret, async (req, res) => {
  const { type, gameName, placeId, jobId, timestamp, data } = req.body;
  if (!type || !data) return res.status(400).json({ error: 'type and data required.' });
  const logEntry = {
    type,
    game_name:   gameName || null,
    place_id:    placeId  || null,
    job_id:      jobId    || null,
    player_name: data.player_name  || null,
    player_id:   data.player_id    ? parseInt(data.player_id) : null,
    account_age: data.account_age  || null,
    message:     data.message || data.reason || data.detection || null,
    details:     data,
    created_at:  timestamp ? new Date(timestamp * 1000).toISOString() : new Date().toISOString(),
  };
  const { error } = await supabase.from('logs').insert(logEntry);
  if (error) { console.error('[Roblox Log]', error); return res.status(500).json({ error: 'Failed to store log.' }); }
  try { events.publishLog(logEntry); } catch (e) { /* ignore */ }
  res.json({ ok: true });
});

// ── GET /api/roblox/bans — active bans updated in last 24h
router.get('/bans', requireRobloxSecret, async (req, res) => {
  const fetchAll = req.query.all === '1';
  const placeId = req.query.place_id || req.query.placeId || null;
  const since    = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  if (!placeId) return res.status(400).json({ error: 'place_id required.' });
  let query = supabase
    .from('bans')
    .select('user_id, username, reason, is_permanent, expires_at, is_active, updated_at, place_id')
    .eq('is_active', true)
    .eq('place_id', placeId);
  if (!fetchAll) query = query.gte('updated_at', since);
  const { data, error } = await query;
  if (error) return res.status(500).json({ error: 'Failed to fetch bans.' });
  res.json({ bans: data || [], timestamp: Date.now() });
});

// ── GET /api/roblox/unbans — FIX: users unbanned in the last 2 minutes
// Roblox polls this and removes them from its local DataStore
router.get('/unbans', requireRobloxSecret, async (req, res) => {
  const placeId = req.query.place_id || req.query.placeId || null;
  if (!placeId) return res.status(400).json({ error: 'place_id required.' });
  const since = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  const { data, error } = await supabase
    .from('bans')
    .select('user_id, username, updated_at')
    .eq('is_active', false)
    .eq('place_id', placeId)
    .gte('updated_at', since);
  if (error) return res.status(500).json({ error: 'Failed to fetch unbans.' });
  res.json({ unbanned_ids: (data || []).map(r => r.user_id) });
});

// ── GET /api/roblox/banned/:userId
router.get('/banned/:userId', requireRobloxSecret, async (req, res) => {
  const userId = parseInt(req.params.userId);
  const placeId = req.query.place_id || req.query.placeId || null;
  if (!userId) return res.status(400).json({ error: 'Invalid userId.' });
  if (!placeId) return res.status(400).json({ error: 'place_id required.' });
  const { data, error } = await supabase
    .from('bans')
    .select('user_id, reason, is_permanent, expires_at, is_active, place_id')
    .eq('user_id', userId)
    .eq('is_active', true)
    .eq('place_id', placeId)
    .single();
  if (error || !data) return res.json({ banned: false });
  if (!data.is_permanent && data.expires_at && new Date() > new Date(data.expires_at)) {
    await supabase.from('bans').update({ is_active: false }).eq('user_id', userId);
    return res.json({ banned: false });
  }
  res.json({ banned: true, reason: data.reason, is_permanent: data.is_permanent, expires_at: data.expires_at });
});

// ── POST /api/roblox/ban
router.post('/ban', requireRobloxSecret, async (req, res) => {
  const { user_id, username, reason, source, duration_secs, place_id } = req.body;
  if (!user_id || !reason || !place_id) return res.status(400).json({ error: 'user_id, reason and place_id required.' });
  const is_permanent = !duration_secs || duration_secs <= 0;
  const expires_at   = is_permanent ? null : new Date(Date.now() + duration_secs * 1000).toISOString();
  const banPayload = {
    place_id: place_id,
    user_id: parseInt(user_id), username: username || `UID:${user_id}`,
    reason, banned_by: source || 'CHL Secure (in-game)',
    is_permanent, expires_at, is_active: true,
    updated_at: new Date().toISOString(),
  };
  try {
    const { data: existing } = await supabase.from('bans').select('user_id').eq('user_id', banPayload.user_id).eq('place_id', place_id).single();
    if (existing) {
      await supabase.from('bans').update(banPayload).eq('user_id', banPayload.user_id).eq('place_id', place_id);
    } else {
      await supabase.from('bans').insert(banPayload);
    }
  } catch (e) {
    console.error('[Roblox ban]', e);
    return res.status(500).json({ error: 'Failed to store ban.' });
  }
  res.json({ ok: true });
});

// ── POST /api/roblox/attach-admin — bind an admin (by api_key) to this place_id
router.post('/attach-admin', requireRobloxSecret, async (req, res) => {
  const { admin_api_key, placeId, jobId, gameName } = req.body || {};
  if (!admin_api_key || !placeId) return res.status(400).json({ error: 'admin_api_key and placeId required.' });
  const { data: admin, error } = await supabase.from('admins').select('id, username, place_id, role').eq('api_key', admin_api_key).single();
  if (error || !admin) return res.status(404).json({ error: 'Admin not found for that API key.' });
  if (admin.place_id && admin.place_id !== placeId) {
    return res.status(409).json({ error: 'Admin already bound to a different place_id.' });
  }
  let newlyBound = false;
  if (!admin.place_id) {
    await supabase.from('admins').update({ place_id: placeId }).eq('id', admin.id);
    newlyBound = true;
  }
  // Only insert an admin_attach log when we actually bound the admin to this place for the first time
  if (newlyBound) {
    const adminAttachLog = { type: 'admin_attach', player_name: admin.username || null, player_id: null, place_id: placeId, details: { jobId, gameName }, created_at: new Date().toISOString() };
    const { error: attachErr } = await supabase.from('logs').insert(adminAttachLog);
    if (attachErr) console.error('[admin_attach log]', attachErr);
    try { events.publishLog(adminAttachLog); } catch (e) { /* ignore */ }
  }
  res.json({ ok: true, bound: true, place_id: placeId, newlyBound });
});

// ── POST /api/roblox/unban — called by a Roblox server to mark a ban inactive
router.post('/unban', requireRobloxSecret, async (req, res) => {
  const { user_id } = req.body || {};
  if (!user_id) return res.status(400).json({ error: 'user_id required.' });
  const uid = parseInt(user_id);
  const placeId = req.body.place_id || req.query.place_id || null;
  if (!placeId) return res.status(400).json({ error: 'place_id required.' });
  const { data: ban } = await supabase.from('bans').select('username').eq('user_id', uid).eq('place_id', placeId).eq('is_active', true).single();
  if (!ban) return res.status(404).json({ error: 'No active ban found for that user.' });
  const { error } = await supabase.from('bans').update({ is_active: false, updated_at: new Date().toISOString() }).eq('user_id', uid).eq('place_id', placeId);
  if (error) return res.status(500).json({ error: 'Failed to unban.' });
  const unbanLog = { type: 'unban', player_name: ban.username, player_id: uid, place_id: placeId, details: { source: 'roblox_server' }, created_at: new Date().toISOString() };
  const { error: unbanErr } = await supabase.from('logs').insert(unbanLog);
  if (unbanErr) console.error('[Unban log]', unbanErr);
  try { events.publishLog(unbanLog); } catch (e) { /* ignore */ }
  res.json({ ok: true });
});

// ── POST /api/roblox/heartbeat — Roblox sends player list every 10s
router.post('/heartbeat', requireRobloxSecret, async (req, res) => {
  const { jobId, gameName, placeId, players } = req.body;
  if (!jobId || !Array.isArray(players) || !placeId) return res.status(400).json({ error: 'jobId, placeId and players[] required.' });
  const now = new Date().toISOString();
  if (players.length > 0) {
    const rows = players.map(p => ({
      user_id:    parseInt(p.user_id),
      username:   p.username,
      account_age: p.account_age || 0,
      flags:      p.flags || 0,
      game_name:  gameName || null,
      place_id:   placeId  || null,
      job_id:     jobId,
      last_seen:  now,
    }));
    await supabase.from('online_players').upsert(rows, { onConflict: 'user_id,job_id', ignoreDuplicates: false });
  }
  const activeIds = players.map(p => parseInt(p.user_id));
  if (activeIds.length > 0) {
    await supabase.from('online_players').delete().eq('job_id', jobId).eq('place_id', placeId).not('user_id', 'in', `(${activeIds.join(',')})`);
  } else {
    await supabase.from('online_players').delete().eq('job_id', jobId).eq('place_id', placeId);
  }
  res.json({ ok: true });
});

// ── DELETE /api/roblox/heartbeat/:jobId — server shutdown
router.delete('/heartbeat/:jobId', requireRobloxSecret, async (req, res) => {
  const placeId = req.query.place_id || req.query.placeId || null;
  if (!placeId) return res.status(400).json({ error: 'place_id required.' });
  await supabase.from('online_players').delete().eq('job_id', req.params.jobId).eq('place_id', placeId);
  res.json({ ok: true });
});

// ── GET /api/roblox/online — dashboard fetches live player list
router.get('/online', requireAuth, async (req, res) => {
  const placeId = req.admin && req.admin.place_id;
  if (!placeId) return res.status(400).json({ error: 'Admin missing place_id.' });
  const staleThreshold = new Date(Date.now() - 30 * 1000).toISOString();
  await supabase.from('online_players').delete().eq('place_id', placeId).lt('last_seen', staleThreshold);
  const { data, error } = await supabase
    .from('online_players')
    .select('*')
    .eq('place_id', placeId)
    .order('joined_at', { ascending: false });
  if (error) return res.status(500).json({ error: 'Failed to fetch online players.' });
  res.json({ players: data || [] });
});

// ── GET /api/roblox/servers — list active servers (grouped by job_id)
router.get('/servers', requireAuth, async (req, res) => {
  const placeId = req.admin && req.admin.place_id;
  if (!placeId) return res.status(400).json({ error: 'Admin missing place_id.' });
  const staleThreshold = new Date(Date.now() - 30 * 1000).toISOString();
  await supabase.from('online_players').delete().eq('place_id', placeId).lt('last_seen', staleThreshold);
  const { data, error } = await supabase
    .from('online_players')
    .select('*')
    .eq('place_id', placeId)
    .order('last_seen', { ascending: false });
  if (error) return res.status(500).json({ error: 'Failed to fetch servers.' });
  const groups = {};
  (data || []).forEach(r => {
    const key = r.job_id || 'unknown';
    if (!groups[key]) groups[key] = { job_id: r.job_id, place_id: r.place_id, game_name: r.game_name, players: [], last_seen: r.last_seen };
    groups[key].players.push({ user_id: r.user_id, username: r.username, account_age: r.account_age, flags: r.flags, joined_at: r.joined_at, last_seen: r.last_seen });
    if (!groups[key].last_seen || new Date(r.last_seen) > new Date(groups[key].last_seen)) groups[key].last_seen = r.last_seen;
  });
  const servers = Object.values(groups).map(s => ({ job_id: s.job_id, place_id: s.place_id, game_name: s.game_name, player_count: s.players.length, last_seen: s.last_seen }));
  res.json({ servers });
});

// ── GET /api/roblox/servers/:jobId — details for a single server (players)
router.get('/servers/:jobId', requireAuth, async (req, res) => {
  const jobId = req.params.jobId;
  const placeId = req.admin && req.admin.place_id;
  if (!placeId) return res.status(400).json({ error: 'Admin missing place_id.' });
  const staleThreshold = new Date(Date.now() - 30 * 1000).toISOString();
  await supabase.from('online_players').delete().eq('place_id', placeId).lt('last_seen', staleThreshold);
  const { data, error } = await supabase
    .from('online_players')
    .select('*')
    .eq('job_id', jobId)
    .eq('place_id', placeId)
    .order('joined_at', { ascending: false });
  if (error) return res.status(500).json({ error: 'Failed to fetch server details.' });
  res.json({ players: data || [] });
});

// ── GET /api/roblox/commands/pending — Roblox polls every 5s
router.get('/commands/pending', requireRobloxSecret, async (req, res) => {
  const placeId = req.query.place_id || req.query.placeId || null;
  if (!placeId) return res.status(400).json({ error: 'place_id required.' });
  const { data, error } = await supabase
    .from('pending_commands')
    .select('*')
    .eq('executed', false)
    .eq('place_id', placeId)
    .order('created_at', { ascending: true })
    .limit(20);
  if (error) return res.status(500).json({ error: 'Failed.' });
  res.json({ commands: data || [] });
});

// ── POST /api/roblox/commands/executed — Roblox marks done
router.post('/commands/executed', requireRobloxSecret, async (req, res) => {
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ error: 'ids[] required.' });
  const placeId = req.body.place_id || req.query.place_id || null;
  if (!placeId) return res.status(400).json({ error: 'place_id required.' });
  await supabase.from('pending_commands').update({ executed: true }).in('id', ids).eq('place_id', placeId);
  res.json({ ok: true });
});

// ── POST /api/roblox/commands/issue — dashboard issues kick or ban
router.post('/commands/issue', requireAuth, requireRole('owner', 'admin', 'moderator'), async (req, res) => {
  const { user_id, username, command, reason, duration_hrs } = req.body;
  if (!user_id || !command || !['kick', 'ban'].includes(command)) {
    return res.status(400).json({ error: 'user_id and command (kick|ban) required.' });
  }
  if (command === 'ban') {
    const is_permanent = !duration_hrs || duration_hrs <= 0;
    const expires_at   = is_permanent ? null : new Date(Date.now() + duration_hrs * 3600 * 1000).toISOString();
    const placeId = req.admin && req.admin.place_id;
    if (!placeId) return res.status(400).json({ error: 'Admin missing place_id.' });
    const banPayload = {
      place_id: placeId,
      user_id: parseInt(user_id), username: username || `UID:${user_id}`,
      reason: reason || 'Banned via dashboard',
      banned_by: req.admin.username, is_permanent, expires_at,
      is_active: true, updated_at: new Date().toISOString(),
    };
    try {
      const { data: existing } = await supabase.from('bans').select('user_id').eq('user_id', banPayload.user_id).eq('place_id', placeId).single();
      if (existing) {
        await supabase.from('bans').update(banPayload).eq('user_id', banPayload.user_id).eq('place_id', placeId);
      } else {
        await supabase.from('bans').insert(banPayload);
      }
    } catch (e) { console.error('[Dashboard ban]', e); }
  }
  const placeId = req.admin && req.admin.place_id;
  const { data, error } = await supabase.from('pending_commands').insert({
    place_id:     placeId,
    user_id:     parseInt(user_id),
    username:    username || `UID:${user_id}`,
    command,
    reason:      reason || null,
    duration_hrs: duration_hrs || null,
    issued_by:   req.admin.username,
    executed:    false,
  }).select().single();
  if (error) return res.status(500).json({ error: 'Failed to issue command.' });
  const cmdLog = {
    type: command,
    player_name: username || `UID:${user_id}`,
    player_id:   parseInt(user_id),
    message:     reason || null,
    place_id:    placeId,
    details: { issued_by: req.admin.username, source: 'dashboard_online', duration_hrs },
    created_at: new Date().toISOString(),
  };
  const { error: cmdLogErr } = await supabase.from('logs').insert(cmdLog);
  if (cmdLogErr) console.error('[Command log]', cmdLogErr);
  try { events.publishLog(cmdLog); } catch (e) { /* ignore */ }
  res.json({ ok: true, command: data });
});

// ── POST /api/roblox/fingerprint — store/replace fingerprint for a user
router.post('/fingerprint', requireRobloxSecret, async (req, res) => {
  const { user_id, fingerprint } = req.body || {};
  const placeId = req.body.place_id || req.query.place_id || null;
  if (!user_id || !fingerprint || !placeId) return res.status(400).json({ error: 'user_id, fingerprint and place_id required.' });
  const fpPayload = { user_id: parseInt(user_id), place_id: placeId, fingerprint, timestamp: new Date().toISOString() };
  try {
    const { data: existing } = await supabase.from('fingerprints').select('user_id').eq('user_id', fpPayload.user_id).eq('place_id', placeId).single();
    if (existing) {
      const { error: updErr } = await supabase.from('fingerprints').update(fpPayload).eq('user_id', fpPayload.user_id).eq('place_id', placeId);
      if (updErr) { console.error('[Fingerprint update]', updErr); return res.status(500).json({ error: 'Failed to store fingerprint.' }); }
    } else {
      const { error: insErr } = await supabase.from('fingerprints').insert(fpPayload);
      if (insErr) { console.error('[Fingerprint insert]', insErr); return res.status(500).json({ error: 'Failed to store fingerprint.' }); }
    }
  } catch (e) {
    console.error('[Fingerprint upsert]', e);
    return res.status(500).json({ error: 'Failed to store fingerprint.' });
  }
  res.json({ ok: true });
});

// ── GET /api/roblox/fingerprint/:userId — fetch fingerprint for a user
router.get('/fingerprint/:userId', requireRobloxSecret, async (req, res) => {
  const userId = parseInt(req.params.userId);
  if (!userId) return res.status(400).json({ error: 'Invalid userId.' });
  const { data, error } = await supabase.from('fingerprints').select('user_id, fingerprint, timestamp').eq('user_id', userId).single();
  if (error || !data) return res.json({ fingerprint: null });
  res.json({ fingerprint: data.fingerprint, timestamp: data.timestamp });
});

// ── POST /api/roblox/altcheck — compare fingerprint against banned fingerprints
router.post('/altcheck', requireRobloxSecret, async (req, res) => {
  const { user_id, fingerprint } = req.body || {};
  if (!user_id || !fingerprint) return res.status(400).json({ error: 'user_id and fingerprint required.' });
  const placeId = req.body.place_id || req.query.place_id || null;
  if (!placeId) return res.status(400).json({ error: 'place_id required.' });

  // Fetch active bans (limit to a reasonable number)
  const { data: bannedRows, error: banErr } = await supabase.from('bans').select('user_id').eq('is_active', true).eq('place_id', placeId).limit(500);
  if (banErr) { console.error('[AltCheck bans]', banErr); return res.status(500).json({ error: 'Failed to query bans.' }); }
  const bannedIds = (bannedRows || []).map(r => r.user_id);
  if (bannedIds.length === 0) {
    // Still store incoming fingerprint for future comparisons (global)
    const fpPayloadGlobal = { user_id: parseInt(user_id), fingerprint, timestamp: new Date().toISOString() };
    try {
      const { data: existingG } = await supabase.from('fingerprints').select('user_id').eq('user_id', fpPayloadGlobal.user_id).single();
      if (existingG) {
        await supabase.from('fingerprints').update(fpPayloadGlobal).eq('user_id', fpPayloadGlobal.user_id);
      } else {
        await supabase.from('fingerprints').insert(fpPayloadGlobal);
      }
    } catch (e) { console.error('[Fingerprint global upsert]', e); }
    return res.json({ action: null });
  }

  const { data: fps, error: fpErr } = await supabase.from('fingerprints').select('user_id, fingerprint').in('user_id', bannedIds).eq('place_id', placeId);
  if (fpErr) { console.error('[AltCheck fps]', fpErr); return res.status(500).json({ error: 'Failed to fetch fingerprints.' }); }

  // Simple comparator: percent of matching keys (only keys present in both objects)
  const compare = (a, b) => {
    const keys = Object.keys(a || {}).filter(k => b && b[k] !== undefined);
    let total = keys.length, matched = 0;
    for (const k of keys) { if (String(a[k]) === String(b[k])) matched++; }
    return total > 0 ? Math.floor((matched / total) * 100) : 0;
  };

  let best = { conf: 0, user_id: null };
  for (const row of (fps || [])) {
    const conf = compare(fingerprint, row.fingerprint || {});
    if (conf > best.conf) best = { conf, user_id: row.user_id };
  }

  const FLAG_THRESHOLD = 72;
  const BAN_THRESHOLD = 90;

  // Upsert incoming fingerprint for future comparisons (place-scoped)
  const fpPayload2 = { user_id: parseInt(user_id), place_id: placeId, fingerprint, timestamp: new Date().toISOString() };
  try {
    const { data: existing2 } = await supabase.from('fingerprints').select('user_id').eq('user_id', fpPayload2.user_id).eq('place_id', placeId).single();
    if (existing2) {
      await supabase.from('fingerprints').update(fpPayload2).eq('user_id', fpPayload2.user_id).eq('place_id', placeId);
    } else {
      await supabase.from('fingerprints').insert(fpPayload2);
    }
  } catch (e) { console.error('[Fingerprint upsert place]', e); }

  if (best.conf >= BAN_THRESHOLD) {
    // create ban record for this user
    // Create or update ban for this user (don't rely on ON CONFLICT)
    const banPayload = { place_id: placeId, user_id: parseInt(user_id), username: `UID:${user_id}`, reason: 'Alt of banned user', banned_by: 'CHL Secure — Alt Detection', is_permanent: true, is_active: true, updated_at: new Date().toISOString() };
    try {
      const { data: existingBan } = await supabase.from('bans').select('user_id').eq('user_id', banPayload.user_id).eq('place_id', placeId).single();
      if (existingBan) {
        await supabase.from('bans').update(banPayload).eq('user_id', banPayload.user_id).eq('place_id', placeId);
      } else {
        await supabase.from('bans').insert(banPayload);
      }
    } catch (e) { console.error('[Alt ban upsert]', e); }
    const altLog = { type: 'alt_detection', player_name: `UID:${user_id}`, player_id: parseInt(user_id), place_id: placeId, details: { matched_id: best.user_id, confidence: best.conf, action: 'ban' }, created_at: new Date().toISOString() };
    const { error: altErr } = await supabase.from('logs').insert(altLog);
    if (altErr) console.error('[Alt log ban]', altErr);
    try { events.publishLog(altLog); } catch (e) { /* ignore */ }
    return res.json({ action: 'ban', matched_user_id: best.user_id, confidence: best.conf });
  }
  if (best.conf >= FLAG_THRESHOLD) {
    const altLog = { type: 'alt_detection', player_name: `UID:${user_id}`, player_id: parseInt(user_id), place_id: placeId, details: { matched_id: best.user_id, confidence: best.conf, action: 'flag' }, created_at: new Date().toISOString() };
    const { error: altErr } = await supabase.from('logs').insert(altLog);
    if (altErr) console.error('[Alt log flag]', altErr);
    try { events.publishLog(altLog); } catch (e) { /* ignore */ }
    return res.json({ action: 'flag', matched_user_id: best.user_id, confidence: best.conf });
  }

  return res.json({ action: null });
});

// ── GET /api/roblox/thumbnail/:userId — proxy Roblox avatars
router.get('/thumbnail/:userId', requireAuth, async (req, res) => {
  const userId = parseInt(req.params.userId);
  if (!userId) return res.status(400).json({ error: 'Invalid userId.' });
  const size = req.query.size === 'full' ? '150x150' : '48x48';
  const url  = `https://thumbnails.roproxy.com/v1/users/avatar-headshot?userIds=${userId}&size=${size}&format=Png&isCircular=false`;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    const json     = await response.json();
    const imageUrl = json?.data?.[0]?.imageUrl || null;
    res.json({ imageUrl, userId });
  } catch {
    res.json({ imageUrl: null, userId });
  }
});

module.exports = router;