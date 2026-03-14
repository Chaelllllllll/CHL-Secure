const MAX_STRING = 200;
const MAX_LIST = 250;
const MAX_PHRASE = 80;
const MAX_WEBHOOK = 300;

const GUI_ACTIONS = new Set(['ban', 'kick', 'log']);
const CHAT_PUNISH = new Set(['kick', 'log', 'warn']);

const WEBHOOK_KEYS = [
  'AccountScreening',
  'AltDetection',
  'GuiDetection',
  'ExploitDetection',
  'ServerLogs',
  'PlayerLogs',
  'ChatLogs',
];

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function asString(value, maxLen = MAX_STRING) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.length > maxLen) return trimmed.slice(0, maxLen);
  return trimmed;
}

function asBool(value) {
  if (typeof value === 'boolean') return value;
  return null;
}

function asNumber(value, opts = {}) {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return null;
  let out = num;
  if (opts.integer) out = Math.round(out);
  if (typeof opts.min === 'number') out = Math.max(opts.min, out);
  if (typeof opts.max === 'number') out = Math.min(opts.max, out);
  return out;
}

function asStringArray(value, opts = {}) {
  if (!Array.isArray(value)) return [];
  const maxItems = opts.maxItems || MAX_LIST;
  const maxLen = opts.maxLen || MAX_STRING;
  const out = [];
  for (const item of value) {
    const str = asString(item, maxLen);
    if (str === null) continue;
    if (str === '' && opts.allowEmpty !== true) continue;
    out.push(str);
    if (out.length >= maxItems) break;
  }
  return out;
}

function asNumberArray(value, opts = {}) {
  if (!Array.isArray(value)) return [];
  const maxItems = opts.maxItems || MAX_LIST;
  const out = [];
  for (const item of value) {
    const num = asNumber(item, opts);
    if (num === null) continue;
    out.push(num);
    if (out.length >= maxItems) break;
  }
  return out;
}

function pickNumberMap(value, allowedKeys, opts = {}) {
  if (!isPlainObject(value)) return null;
  const out = {};
  for (const key of allowedKeys) {
    if (value[key] === undefined) continue;
    const num = asNumber(value[key], opts);
    if (num === null) continue;
    out[key] = num;
  }
  return Object.keys(out).length ? out : null;
}

function sanitizeAdminGroups(value) {
  if (!value) return null;
  const out = [];
  if (Array.isArray(value)) {
    for (const entry of value) {
      if (!entry) continue;
      const groupId = asNumber(entry.groupId ?? entry.id ?? entry[0], { integer: true, min: 1 });
      const minRole = asNumber(entry.minRole ?? entry.role ?? entry[1], { integer: true, min: 0 });
      if (groupId === null || minRole === null) continue;
      out.push({ groupId, minRole });
      if (out.length >= MAX_LIST) break;
    }
  } else if (isPlainObject(value)) {
    for (const [key, val] of Object.entries(value)) {
      const groupId = asNumber(key, { integer: true, min: 1 });
      const minRole = asNumber(val, { integer: true, min: 0 });
      if (groupId === null || minRole === null) continue;
      out.push({ groupId, minRole });
      if (out.length >= MAX_LIST) break;
    }
  }
  return out.length ? out : null;
}

function sanitizeWebhooks(value) {
  if (!isPlainObject(value)) return null;
  const out = {};
  for (const key of WEBHOOK_KEYS) {
    if (value[key] === undefined) continue;
    const url = asString(value[key], MAX_WEBHOOK);
    if (url === null) continue;
    out[key] = url;
  }
  return Object.keys(out).length ? out : null;
}

function sanitizeSecurityConfig(input) {
  const errors = [];
  if (!isPlainObject(input)) {
    return { clean: null, errors: ['Config must be an object.'] };
  }

  const clean = {};

  if (input.GameName !== undefined) {
    const name = asString(input.GameName, 80);
    if (name !== null) clean.GameName = name;
  }

  if (isPlainObject(input.Commands)) {
    const src = input.Commands;
    const cmd = {};
    const enable = asBool(src.Enable);
    if (enable !== null) cmd.Enable = enable;
    const prefix = asString(src.Prefix, 6);
    if (prefix !== null) cmd.Prefix = prefix;
    const admins = asNumberArray(src.Admins, { integer: true, min: 1 });
    if (admins.length) cmd.Admins = admins;
    if (Object.keys(cmd).length) clean.Commands = cmd;
  }

  const adminGroups = sanitizeAdminGroups(input.AdminGroups);
  if (adminGroups) clean.AdminGroups = adminGroups;

  const adminExemptions = asNumberArray(input.AdminExemptions, { integer: true, min: 1 });
  if (adminExemptions.length) clean.AdminExemptions = adminExemptions;

  if (isPlainObject(input.Webhooks)) {
    const hooks = sanitizeWebhooks(input.Webhooks);
    if (hooks) clean.Webhooks = hooks;
  }

  if (isPlainObject(input.AccountScreening)) {
    const src = input.AccountScreening;
    const out = {};
    const enable = asBool(src.Enable);
    if (enable !== null) out.Enable = enable;
    const kick = asNumber(src.KickThreshold, { integer: true, min: 0, max: 200 });
    if (kick !== null) out.KickThreshold = kick;
    const warn = asNumber(src.WarnThreshold, { integer: true, min: 0, max: 200 });
    if (warn !== null) out.WarnThreshold = warn;
    const hard = asNumber(src.HardMinAgeDays, { integer: true, min: 0, max: 3650 });
    if (hard !== null) out.HardMinAgeDays = hard;
    const prem = asNumber(src.PremiumDeduction, { integer: true, min: 0, max: 100 });
    if (prem !== null) out.PremiumDeduction = prem;

    const ageScore = pickNumberMap(src.AgeScore, ['Under1Day', 'Under3Days', 'Under7Days', 'Under30Days', 'Under90Days'], { integer: true, min: 0, max: 200 });
    if (ageScore) out.AgeScore = ageScore;

    const friendScore = pickNumberMap(src.FriendScore, ['ZeroFriends', 'Under5'], { integer: true, min: 0, max: 200 });
    if (friendScore) out.FriendScore = friendScore;

    const trusted = asNumberArray(src.TrustedBadgeIds, { integer: true, min: 1 });
    if (trusted.length) out.TrustedBadgeIds = trusted;

    if (Object.keys(out).length) clean.AccountScreening = out;
  }

  if (isPlainObject(input.AltDetection)) {
    const src = input.AltDetection;
    const out = {};
    const enable = asBool(src.Enable);
    if (enable !== null) out.Enable = enable;
    const flag = asNumber(src.FlagThreshold, { integer: true, min: 0, max: 100 });
    if (flag !== null) out.FlagThreshold = flag;
    const kick = asNumber(src.KickThreshold, { integer: true, min: 0, max: 100 });
    if (kick !== null) out.KickThreshold = kick;
    const retention = asNumber(src.RetentionDays, { integer: true, min: 1, max: 3650 });
    if (retention !== null) out.RetentionDays = retention;

    const weights = pickNumberMap(
      src.SignalWeights,
      ['Platform', 'Locale', 'ScreenWidth', 'ScreenHeight', 'GraphicsMode', 'QualityLevel', 'KeyboardType', 'TouchEnabled', 'GyroEnabled', 'DeviceType'],
      { integer: true, min: 0, max: 100 }
    );
    if (weights) out.SignalWeights = weights;

    if (Object.keys(out).length) clean.AltDetection = out;
  }

  if (isPlainObject(input.GuiDetection)) {
    const src = input.GuiDetection;
    const out = {};
    const enable = asBool(src.Enable);
    if (enable !== null) out.Enable = enable;
    const action = asString(src.Action, 10);
    if (action && GUI_ACTIONS.has(action)) out.Action = action;
    const scanDelay = asNumber(src.ScanDelay, { min: 0, max: 300 });
    if (scanDelay !== null) out.ScanDelay = scanDelay;
    const rescan = asNumber(src.RescanInterval, { min: 1, max: 600 });
    if (rescan !== null) out.RescanInterval = rescan;
    const confirm = asBool(src.ConfirmBeforeAct);
    if (confirm !== null) out.ConfirmBeforeAct = confirm;
    const confirmSecs = asNumber(src.ConfirmWindowSecs, { min: 1, max: 300 });
    if (confirmSecs !== null) out.ConfirmWindowSecs = confirmSecs;
    const whitelist = asStringArray(src.WhitelistedNames, { maxItems: 500, maxLen: 80 });
    if (whitelist.length) out.WhitelistedNames = whitelist;
    if (Object.keys(out).length) clean.GuiDetection = out;
  }

  if (isPlainObject(input.Anticheat)) {
    const src = input.Anticheat;
    const out = {};
    const enable = asBool(src.Enable);
    if (enable !== null) out.Enable = enable;
    const tick = asNumber(src.TickRate, { min: 0.1, max: 10 });
    if (tick !== null) out.TickRate = tick;
    const confirm = asNumber(src.ConfirmHits, { integer: true, min: 1, max: 10 });
    if (confirm !== null) out.ConfirmHits = confirm;
    const speed = asNumber(src.MaxWalkSpeed, { min: 0, max: 500 });
    if (speed !== null) out.MaxWalkSpeed = speed;
    const jump = asNumber(src.MaxJumpPower, { min: 0, max: 500 });
    if (jump !== null) out.MaxJumpPower = jump;
    const maxHealth = asNumber(src.MaxHealth, { min: 0, max: 100000 });
    if (maxHealth !== null) out.MaxHealth = maxHealth;
    const travel = asNumber(src.MaxTravelPerTick, { min: 0, max: 10000 });
    if (travel !== null) out.MaxTravelPerTick = travel;
    const teleport = asNumber(src.TeleportThreshold, { min: 0, max: 100000 });
    if (teleport !== null) out.TeleportThreshold = teleport;
    const air = asNumber(src.MaxAirTimeSecs, { min: 0, max: 120 });
    if (air !== null) out.MaxAirTimeSecs = air;
    const fall = asNumber(src.SafeFallVelocity, { min: -1000, max: 0 });
    if (fall !== null) out.SafeFallVelocity = fall;
    const remotes = asNumber(src.MaxRemotePerSec, { min: 1, max: 500 });
    if (remotes !== null) out.MaxRemotePerSec = remotes;
    const kick = asNumber(src.FlagsBeforeKick, { integer: true, min: 1, max: 50 });
    if (kick !== null) out.FlagsBeforeKick = kick;
    const ban = asNumber(src.FlagsBeforeBan, { integer: true, min: 1, max: 200 });
    if (ban !== null) out.FlagsBeforeBan = ban;
    const decay = asNumber(src.FlagDecaySecs, { min: 0, max: 3600 });
    if (decay !== null) out.FlagDecaySecs = decay;
    const tol = asNumber(src.SpeedTolerancePct, { min: 0, max: 200 });
    if (tol !== null) out.SpeedTolerancePct = tol;
    if (Object.keys(out).length) clean.Anticheat = out;
  }

  if (isPlainObject(input.ChatMonitor)) {
    const src = input.ChatMonitor;
    const out = {};
    const enable = asBool(src.Enable);
    if (enable !== null) out.Enable = enable;
    const repeat = asNumber(src.RepeatLimit, { integer: true, min: 1, max: 50 });
    if (repeat !== null) out.RepeatLimit = repeat;
    const flood = asNumber(src.FloodLimit, { integer: true, min: 1, max: 100 });
    if (flood !== null) out.FloodLimit = flood;
    const floodInterval = asNumber(src.FloodInterval, { min: 1, max: 120 });
    if (floodInterval !== null) out.FloodInterval = floodInterval;
    const punish = asString(src.PhrasePunishment, 8);
    if (punish && CHAT_PUNISH.has(punish)) out.PhrasePunishment = punish;
    const phrases = asStringArray(src.BannedPhrases, { maxItems: 200, maxLen: MAX_PHRASE });
    if (phrases.length) out.BannedPhrases = phrases;
    if (Object.keys(out).length) clean.ChatMonitor = out;
  }

  if (isPlainObject(input.Moderation)) {
    const src = input.Moderation;
    const out = {};
    const bans = asNumberArray(src.PermanentBanList, { integer: true, min: 1 });
    if (bans.length) out.PermanentBanList = bans;
    const banMsg = asString(src.BanMessage, 200);
    if (banMsg !== null) out.BanMessage = banMsg;
    const kickMsg = asString(src.KickMessage, 200);
    if (kickMsg !== null) out.KickMessage = kickMsg;
    const warnMsg = asString(src.WarnMessage, 200);
    if (warnMsg !== null) out.WarnMessage = warnMsg;
    if (Object.keys(out).length) clean.Moderation = out;
  }

  return { clean, errors };
}

module.exports = { sanitizeSecurityConfig };
