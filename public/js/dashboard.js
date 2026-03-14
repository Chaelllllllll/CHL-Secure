window.tailwind = window.tailwind || {};
window.tailwind.config = { darkMode: 'class' };

const TOKEN = localStorage.getItem('chl_token');
const USER = JSON.parse(localStorage.getItem('chl_user') || '{}');
let currentSection = 'overview';
let unbanTargetId = null;
let currentPage = 1;
const PAGE_SIZE = 50;

const SECTION_META = {
  overview: { title: 'Overview', subtitle: 'Welcome back' },
  logs: { title: 'All Logs', subtitle: 'Recent events & activity' },
  exploits: { title: 'Exploits', subtitle: 'Exploit detections & actions' },
  online: { title: 'Online Now', subtitle: 'Active servers' },
  players: { title: 'Player Logs', subtitle: 'Player join/leave events' },
  bans: { title: 'Bans', subtitle: 'Ban manager & history' },
  chat: { title: 'Chat Logs', subtitle: 'Chat messages & violations' },
  server: { title: 'Server Logs', subtitle: 'Server lifecycle & system logs' },
  alts: { title: 'Alt Accounts', subtitle: 'Alt detection alerts' },
  screening: { title: 'Screening', subtitle: 'Account screening events' },
  gui: { title: 'GUI Injections', subtitle: 'Suspicious GUI reports' },
  settings: { title: 'Account', subtitle: 'Your API key & settings' },
};

// Security config UI removed — managed in the SecurityConfig ModuleScript.
const SECURITY_CONFIG_EXAMPLE = {};

let currentSecurityConfig = null;

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function deepMerge(base, patch) {
  if (Array.isArray(patch)) return patch.slice();
  if (!isPlainObject(patch)) return patch;
  const out = isPlainObject(base) ? { ...base } : {};
  Object.keys(patch).forEach((key) => {
    out[key] = deepMerge(out[key], patch[key]);
  });
  return out;
}

function parseNumberList(raw) {
  if (!raw) return [];
  return raw
    .split(/[\n,]+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => Number(t))
    .filter((n) => Number.isFinite(n));
}

function parseStringList(raw) {
  if (!raw) return [];
  return raw
    .split(/\n+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

function parseAdminGroups(raw) {
  if (!raw) return [];
  const lines = raw.split(/\n+/).map((t) => t.trim()).filter(Boolean);
  const out = [];
  lines.forEach((line) => {
    const parts = line.split(/[: ,]+/).map((p) => p.trim()).filter(Boolean);
    if (parts.length < 2) return;
    const groupId = Number(parts[0]);
    const minRole = Number(parts[1]);
    if (Number.isFinite(groupId) && Number.isFinite(minRole)) {
      out.push({ groupId, minRole });
    }
  });
  return out;
}

function setFieldValue(id, value) {
  const el = document.getElementById(id);
  if (!el) return;
  el.value = value == null ? '' : String(value);
}

function setFieldChecked(id, value) {
  const el = document.getElementById(id);
  if (!el) return;
  el.checked = !!value;
}

function applySecurityConfigToForm() {
  // removed: security editing is handled in the SecurityConfig ModuleScript
  return;
}

function buildSecurityConfigFromForm() {
  // removed: building config from UI
  return {};
}

async function api(path, opts = {}) {
  try {
    const headers = Object.assign({}, opts.headers || {});
    if (TOKEN) headers['Authorization'] = 'Bearer ' + TOKEN;
    let body = opts.body;
    if (body && typeof body !== 'string') {
      headers['Content-Type'] = headers['Content-Type'] || 'application/json';
      body = JSON.stringify(body);
    } else if (body && typeof body === 'string') {
      headers['Content-Type'] = headers['Content-Type'] || 'application/json';
    }

    const res = await fetch(path, { method: opts.method || 'GET', headers, body, credentials: 'same-origin' });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (e) { json = { raw: text }; }
    if (!res.ok) {
      return json || { error: res.statusText || 'Request failed' };
    }
    return json;
  } catch (e) {
    console.error('API error', e);
    return null;
  }
}

function updateUserDisplays() {
  const name = USER.username || '—';
  const role = USER.role || '—';
  const initial = (USER.username || '?')[0].toUpperCase();
  const ids = ['sidebarUsername', 'accountUsername'];
  ids.forEach(id => { const el = document.getElementById(id); if (el) el.textContent = name; });
  ['sidebarRole', 'accountRole'].forEach(id => { const el = document.getElementById(id); if (el) el.textContent = role; });
  const a = document.getElementById('avatarInitial'); if (a) a.textContent = initial;
  const aa = document.getElementById('accountAvatar'); if (aa) aa.textContent = initial;
}

function logout() {
  localStorage.removeItem('chl_token');
  localStorage.removeItem('chl_user');
  window.location.href = '/';
}

async function deleteLog(id) {
  if (!id) return;
  if (!await showConfirm('Delete this log?')) return;
  const res = await api('/api/logs/' + id, { method: 'DELETE' });
  if (!res) { showToast('Failed to delete log', 'error'); return; }
  if (res.error) { showToast(res.error, 'error'); return; }
  try {
    const idStr = String(id);
    const rows = document.querySelectorAll('tr.log-row');
    let removed = 0;
    rows.forEach(r => {
      if (r.dataset && String(r.dataset.logId) === idStr) {
        r.remove();
        removed++;
      }
    });
    if (currentSection === 'logs') {
      await loadLogs(sectionToTypes(currentSection));
    } else if (removed === 0) {
      refreshCurrent();
    }
  } catch (e) {}
  showToast('Log deleted', 'success');
}

function handleIncomingLog(log) {
  if (!log) return;
  if (currentSection === 'online') { loadOnlineServers(); return; }

  const types = sectionToTypes(currentSection) || [];
  if (currentSection !== 'logs' && types.length === 0) { refreshCurrent(); return; }

  if (types.length > 0 && !types.includes(log.type)) return;

  const playerSearch = document.getElementById('searchPlayer')?.value?.trim().toLowerCase() || '';
  if (playerSearch && !(log.player_name && log.player_name.toLowerCase().includes(playerSearch))) return;
  const from = document.getElementById('fromDate')?.value || '';
  const to = document.getElementById('toDate')?.value || '';
  const created = log.created_at ? new Date(log.created_at) : null;
  if (from && created && created < new Date(from)) return;
  if (to && created && created > new Date(to + 'T23:59:59')) return;

  if (currentPage !== 1) {
    showToast('New logs available — go to All Logs to view.', 'success');
    return;
  }

  if (currentSection === 'logs') {
    loadLogs(sectionToTypes(currentSection));
  } else {
    refreshCurrent();
  }
}

function showSection(name) {
  currentSection = name;
  currentPage = 1;
  try { localStorage.setItem('chl_section', name); } catch (e) { /* ignore */ }
  document.querySelectorAll('.nav-item').forEach(el => {
    el.classList.toggle('active', el.dataset.section === name);
  });
  const meta = SECTION_META[name] || { title: name, subtitle: '' };
  const title = document.getElementById('pageTitle');
  const subtitle = document.getElementById('pageSubtitle');
  if (title) title.textContent = meta.title;
  if (subtitle) subtitle.textContent = meta.subtitle;

  if (name === 'overview') renderOverview();
  else if (name === 'bans') renderBans();
  else if (name === 'online') renderOnline();
  else if (name === 'settings') renderSettings();
  else renderLogs(sectionToTypes(name));
}

function sectionToTypes(section) {
  const map = {
    logs: [],
    exploits: ['exploit', 'ban', 'kick'],
    players: ['join', 'leave'],
    chat: ['chat', 'chat_violation'],
    server: ['server_start', 'server_stop'],
    alts: ['alt_detection'],
    screening: ['screening_kick', 'screening_warn'],
    gui: ['gui_injection'],
  };
  return map[section] || [];
}

function refreshCurrent() { showSection(currentSection); }

async function renderOverview() {
  const content = document.getElementById('contentArea');
  content.innerHTML = '<div class="text-center py-20 text-slate-500">Loading stats...</div>';
  const data = await api('/api/logs/stats');
  if (!data) return;
  const s = data.stats || {};
  const total = Object.values(s).reduce((a, b) => a + b, 0);

  const statCards = [
    { label: 'Total Events', val: total, color: 'border-indigo-700' },
    { label: 'Exploits', val: (s.exploit || 0) + (s.ban || 0), color: 'border-red-700' },
    { label: 'Players Joined', val: s.join || 0, color: 'border-green-700' },
    { label: 'Bans Issued', val: s.ban || 0, color: 'border-orange-700' },
    { label: 'Chat Violations', val: s.chat_violation || 0, color: 'border-yellow-700' },
    { label: 'Alt Detections', val: s.alt_detection || 0, color: 'border-purple-700' },
    { label: 'GUI Injections', val: s.gui_injection || 0, color: 'border-pink-700' },
    { label: 'Account Kicks', val: s.screening_kick || 0, color: 'border-cyan-700' },
  ];

  content.innerHTML = `
    <div class="card p-4 mb-4">
      <div class="flex items-center gap-3">
        <div id="accountAvatar" class="w-10 h-10 rounded-full bg-indigo-700 flex items-center justify-center text-sm font-bold text-white">${(USER.username || '?')[0].toUpperCase()}</div>
        <div>
          <div id="accountUsername" class="text-sm font-semibold text-white">${USER.username || '—'}</div>
          <div id="accountRole" class="text-xs text-slate-400">${USER.role || '—'}</div>
        </div>
        <div class="ml-auto"><button onclick="logout()" class="btn-ghost text-xs">Logout</button></div>
      </div>
    </div>
    <div class="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
      ${statCards.map(c => `
        <div class="stat-card border-l-4 ${c.color}">
          <div class="text-2xl font-bold text-white">${c.val}</div>
          <div class="text-xs text-slate-500 mt-1">${c.label}</div>
          <div class="text-xs text-slate-600 mt-1">Last 24h</div>
        </div>
      `).join('')}
    </div>
    <div class="card p-4">
      <h3 class="text-sm font-semibold text-slate-300 mb-4">Recent Events</h3>
      <div id="recentLogs">Loading...</div>
    </div>
  `;

  try { updateUserDisplays(); } catch (e) { }
  const logs = await api('/api/logs?limit=15');
  if (logs && logs.logs) {
    document.getElementById('recentLogs').innerHTML = renderLogTable(logs.logs, false);
  }
}

const TYPE_BADGES = {
  join: 'badge-green',
  leave: 'badge-gray',
  ban: 'badge-red',
  kick: 'badge-red',
  unban: 'badge-green',
  exploit: 'badge-red',
  chat: 'badge-blue',
  chat_violation: 'badge-yellow',
  alt_detection: 'badge-purple',
  gui_injection: 'badge-red',
  screening_kick: 'badge-yellow',
  screening_warn: 'badge-yellow',
  server_start: 'badge-green',
  server_stop: 'badge-gray',
};

function renderLogTable(logs, showBanBtn = true) {
  if (!logs || logs.length === 0) return '<div class="text-center py-12 text-slate-500 text-sm">No logs found.</div>';
  return `
    <div class="overflow-x-auto">
      <table class="w-full text-sm responsive">
        <thead>
          <tr class="text-xs text-slate-500 uppercase border-b border-slate-800">
            <th class="pb-2 pr-4 text-left font-medium"><input id="selectAllLogs" type="checkbox" onchange="toggleSelectAll(this.checked)"></th>
            <th class="pb-2 pr-4 text-left font-medium">Time</th>
            <th class="pb-2 pr-4 text-left font-medium">Type</th>
            <th class="pb-2 pr-4 text-left font-medium">Player</th>
            <th class="pb-2 pr-4 text-left font-medium">Message</th>
            <th class="pb-2 pr-4 text-left font-medium">Game</th>
            ${showBanBtn ? '<th class="pb-2 text-left font-medium">Actions</th>' : ''}
          </tr>
        </thead>
        <tbody>
          ${logs.map(log => {
            const d = log.details || {};
            const msg = log.message || d.detection || d.violation || d.reason || d.phrase || '—';
            return `
            <tr class="log-row" data-log-id="${log.id || ''}">
              <td class="py-2.5 pr-4" data-label="Select"><input type="checkbox" class="log-select" data-log-id="${log.id || ''}" onchange="onRowSelect(this)"></td>
              <td class="py-2.5 pr-4 text-slate-500 whitespace-nowrap text-xs" data-label="Time">${fmtDate(log.created_at)}</td>
              <td class="py-2.5 pr-4" data-label="Type"><span class="badge ${TYPE_BADGES[log.type] || 'badge-gray'}">${log.type}</span></td>
              <td class="py-2.5 pr-4" data-label="Player">
                ${log.player_name ? `
                  <div class="flex items-center gap-2">
                    ${log.player_id ? avatarEl(log.player_id, log.player_name, 28) : ''}
                    <div>
                      <div class="text-slate-200 font-medium text-xs">${esc(log.player_name)}</div>
                      ${log.player_id ? `<div class="text-slate-600 text-xs">${log.player_id}</div>` : ''}
                    </div>
                  </div>
                ` : '<span class="text-slate-600">—</span>'}
              </td>
              <td class="py-2.5 pr-4 text-slate-400 max-w-xs truncate" title="${esc(msg)}" data-label="Message">${esc(msg.slice(0, 80))}</td>
              <td class="py-2.5 pr-4 text-slate-500 text-xs" data-label="Game">${esc(log.game_name || '—')}</td>
              ${showBanBtn || (USER && (USER.role === 'owner' || USER.role === 'admin')) ? `
                <td class="py-2.5" data-label="Actions">
                  <div class="action-cell">
                        ${showBanBtn && log.player_id ? `<button onclick="openBanModalFor(${log.player_id},'${esc(log.player_name || '')}')" class="action-btn ban-btn">Ban</button>` : ''}
                          ${USER && (USER.role === 'owner' || USER.role === 'admin') ? `<button onclick='deleteLog(${JSON.stringify(log.id)})' class="action-btn delete-btn">Delete</button>` : ''}
                  </div>
                </td>
              ` : ''}
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function fmtDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
function esc(s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

function updateSelectedCount() {
  const cnt = document.querySelectorAll('input.log-select:checked').length;
  const el = document.getElementById('selectedCount'); if (el) el.textContent = `${cnt} selected`;
  const btn = document.getElementById('deleteSelectedBtn'); if (btn) btn.disabled = (cnt === 0);
  const all = document.querySelectorAll('input.log-select').length;
  const checked = document.querySelectorAll('input.log-select:checked').length;
  const selectAllA = document.getElementById('selectAllLogs'); if (selectAllA) selectAllA.checked = (all > 0 && checked === all);
  const selectAllB = document.getElementById('selectAllVisible'); if (selectAllB) selectAllB.checked = (all > 0 && checked === all);
}

function toggleSelectAll(checked) {
  document.querySelectorAll('input.log-select').forEach(cb => cb.checked = checked);
  const h1 = document.getElementById('selectAllLogs'); if (h1) h1.checked = checked;
  const h2 = document.getElementById('selectAllVisible'); if (h2) h2.checked = checked;
  updateSelectedCount();
}

function onRowSelect(el) { updateSelectedCount(); }

function clearSelection() {
  document.querySelectorAll('input.log-select').forEach(cb => cb.checked = false);
  const selectAll = document.getElementById('selectAllLogs'); if (selectAll) selectAll.checked = false;
  updateSelectedCount();
}

async function batchDeleteSelected() {
  const selected = Array.from(document.querySelectorAll('input.log-select:checked'))
    .map(cb => cb.dataset.logId || cb.getAttribute('data-log-id') || cb.value)
    .filter(Boolean);
  if (!selected.length) { showToast('No logs selected', 'error'); return; }
  if (!await showConfirm(`Delete ${selected.length} selected logs?`)) return;
  const btn = document.getElementById('deleteSelectedBtn'); const prevText = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = 'Deleting...'; }
  const res = await api('/api/logs/batch-delete', { method: 'POST', body: JSON.stringify({ ids: selected }) });
  if (!res) { showToast('Failed to delete logs', 'error'); if (btn) { btn.disabled = false; btn.textContent = prevText; } return; }
  if (res.error) { showToast(res.error, 'error'); if (btn) { btn.disabled = false; btn.textContent = prevText; } return; }
  selected.forEach(id => {
    const row = document.querySelector(`tr.log-row[data-log-id="${id}"]`);
    if (row) row.remove();
  });
  showToast(`Deleted ${selected.length} logs`, 'success');
  await loadLogs(sectionToTypes(currentSection));
  if (btn) { btn.disabled = false; btn.textContent = prevText; }
}

function toggleSidebarMobile(open) {
  const sb = document.querySelector('.sidebar');
  const overlay = document.getElementById('mobileOverlay');
  const bodyEl = document.body;
  if (!sb) return;
  const isOpen = sb.classList.contains('open');
  const shouldOpen = (typeof open === 'boolean') ? open : !isOpen;
  if (shouldOpen) {
    sb.classList.add('open');
    if (overlay) overlay.style.display = 'block';
    bodyEl.classList.add('sidebar-open');
    const userCard = sb.querySelector('.sidebar-user-card');
    if (userCard) userCard.style.display = 'flex';
  } else {
    sb.classList.remove('open');
    if (overlay) overlay.style.display = 'none';
    bodyEl.classList.remove('sidebar-open');
  }
}

function syncSidebarState() {
  const sb = document.querySelector('.sidebar');
  const isMobile = window.innerWidth < 900;
  if (!sb) return;

  if (!isMobile) {
    sb.classList.remove('open');
    document.body.classList.remove('sidebar-open');
    const overlay = document.getElementById('mobileOverlay');
    if (overlay) overlay.style.display = 'none';
    const userCard = sb.querySelector('.sidebar-user-card');
    if (userCard) {
      userCard.style.display = 'flex';
      userCard.style.flexDirection = 'row';
    }
  } else {
    const userCard = sb.querySelector('.sidebar-user-card');
    if (userCard) userCard.style.display = 'flex';
  }

  const usernameEl = document.getElementById('sidebarUsername');
  const roleEl = document.getElementById('sidebarRole');
  if (usernameEl && roleEl) {
    usernameEl.style.opacity = '1';
    roleEl.style.opacity = '1';
  }
}

async function renderLogs(types = []) {
  const content = document.getElementById('contentArea');
  content.innerHTML = `
    <div class="card p-4 mb-4">
      <div class="flex flex-wrap gap-3 items-center">
        <input type="text" id="searchPlayer" placeholder="Search player name..." class="input-field flex-1 min-w-0" oninput="delayedSearch()">
        <input type="date" id="fromDate" class="input-field" onchange="doSearch()">
        <span class="text-slate-600 text-sm">to</span>
        <input type="date" id="toDate" class="input-field" onchange="doSearch()">
        <button onclick="doSearch()" class="btn-primary text-xs">Search</button>
        <button onclick="clearFilters()" class="btn-ghost text-xs">Clear</button>
      </div>
    </div>
    <div class="card p-4">
      <div class="flex items-center justify-between mb-3">
        <div class="flex items-center gap-2">
          <label class="flex items-center gap-2 cursor-pointer text-sm text-slate-400">
            <input id="selectAllVisible" type="checkbox" onchange="toggleSelectAll(this.checked)">
            <span class="ml-1">Select visible</span>
          </label>
          <button id="deleteSelectedBtn" onclick="batchDeleteSelected()" class="btn-danger text-xs ml-2" disabled>Delete Selected</button>
          <button onclick="clearSelection()" class="btn-ghost text-xs ml-2">Clear Selection</button>
        </div>
        <div id="selectedCount" class="text-xs text-slate-400">0 selected</div>
      </div>
      <div id="logsTable"><div class="text-center py-12 text-slate-500">Loading...</div></div>
      <div id="pagination" class="flex items-center justify-between mt-4 pt-4 border-t border-slate-800"></div>
    </div>
  `;
  await loadLogs(types);
}

let searchTimeout;
function delayedSearch() { clearTimeout(searchTimeout); searchTimeout = setTimeout(() => doSearch(), 400); }
function doSearch() { currentPage = 1; loadLogs(sectionToTypes(currentSection)); }
function clearFilters() {
  document.getElementById('searchPlayer').value = '';
  document.getElementById('fromDate').value = '';
  document.getElementById('toDate').value = '';
  doSearch();
}

async function loadLogs(types = []) {
  const player = document.getElementById('searchPlayer')?.value?.trim() || '';
  const from = document.getElementById('fromDate')?.value || '';
  const to = document.getElementById('toDate')?.value || '';
  let url = `/api/logs?page=${currentPage}&limit=${PAGE_SIZE}`;
  if (types.length) url += `&type=${types.join(',')}`;
  if (player) url += `&player_name=${encodeURIComponent(player)}`;
  if (from) url += `&from=${from}`;
  if (to) url += `&to=${to}T23:59:59`;

  const data = await api(url);
  if (!data) return;
  document.getElementById('logsTable').innerHTML = renderLogTable(data.logs || [], true);
  try { updateSelectedCount(); } catch (e) { }
  renderPagination(data.pagination, types);
}

function renderPagination(pg, types) {
  if (!pg) return;
  const el = document.getElementById('pagination');
  const start = (pg.page - 1) * pg.limit + 1;
  const end = Math.min(pg.page * pg.limit, pg.total);
  el.innerHTML = `
    <span class="text-xs text-slate-500">${pg.total} total • showing ${start}–${end}</span>
    <div class="flex gap-2">
      <button onclick="changePage(-1,${JSON.stringify(types).replace(/"/g, "'")})"
        class="btn-ghost text-xs px-3 ${pg.page <= 1 ? 'opacity-30 cursor-not-allowed' : ''}"
        ${pg.page <= 1 ? 'disabled' : ''}>← Prev</button>
      <span class="flex items-center px-3 text-xs text-slate-400">Page ${pg.page} / ${pg.totalPages || 1}</span>
      <button onclick="changePage(1,${JSON.stringify(types).replace(/"/g, "'")})"
        class="btn-ghost text-xs px-3 ${pg.page >= pg.totalPages ? 'opacity-30 cursor-not-allowed' : ''}"
        ${pg.page >= pg.totalPages ? 'disabled' : ''}>Next →</button>
    </div>
  `;
}
function changePage(delta, types) {
  currentPage = Math.max(1, currentPage + delta);
  loadLogs(types);
}

async function renderBans() {
  const content = document.getElementById('contentArea');
  content.innerHTML = `
    <div class="card p-4 mb-4">
      <div class="flex flex-wrap gap-3 items-center">
        <input type="text" id="banSearch" placeholder="Search by username..." class="input-field flex-1 min-w-0" oninput="delayedBanSearch()">
        <label class="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" id="showAll" class="rounded" onchange="loadBans()">
          <span class="text-sm text-slate-400">Show inactive bans</span>
        </label>
        <button onclick="openBanModal()" class="btn-danger text-xs flex items-center gap-1.5">
          + Ban Player
        </button>
      </div>
    </div>
    <div class="card p-4">
      <div id="bansTable"><div class="text-center py-12 text-slate-500">Loading...</div></div>
      <div id="bansPagination" class="flex items-center justify-between mt-4 pt-4 border-t border-slate-800"></div>
    </div>
  `;
  await loadBans();
}

let banSearchTimeout;
function delayedBanSearch() { clearTimeout(banSearchTimeout); banSearchTimeout = setTimeout(loadBans, 400); }

async function loadBans() {
  const search = document.getElementById('banSearch')?.value?.trim() || '';
  const showAll = document.getElementById('showAll')?.checked ? 'false' : 'true';
  let url = `/api/moderation/bans?page=${currentPage}&limit=${PAGE_SIZE}&active_only=${showAll}`;
  if (search) url += `&player_name=${encodeURIComponent(search)}`;
  const data = await api(url);
  if (!data) return;
  const bans = data.bans || [];
  if (!bans.length) {
    document.getElementById('bansTable').innerHTML = '<div class="text-center py-12 text-slate-500 text-sm">No bans found.</div>';
    document.getElementById('bansPagination').innerHTML = '';
    return;
  }
  document.getElementById('bansTable').innerHTML = `
    <div class="overflow-x-auto">
      <table class="w-full text-sm responsive">
        <thead>
          <tr class="text-xs text-slate-500 uppercase border-b border-slate-800">
            <th class="pb-2 pr-4 text-left font-medium">Player</th>
            <th class="pb-2 pr-4 text-left font-medium">Reason</th>
            <th class="pb-2 pr-4 text-left font-medium">Banned By</th>
            <th class="pb-2 pr-4 text-left font-medium">Duration</th>
            <th class="pb-2 pr-4 text-left font-medium">Status</th>
            <th class="pb-2 text-left font-medium">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${bans.map(ban => `
          <tr class="log-row">
            <td class="py-2.5 pr-4" data-label="Player">
              <div class="flex items-center gap-2">
                ${avatarEl(ban.user_id, ban.username || '?', 32)}
                <div>
                  <div class="text-slate-200 font-medium text-sm">${esc(ban.username || 'Unknown')}</div>
                  <div class="text-slate-600 text-xs">${ban.user_id}</div>
                </div>
              </div>
            </td>
            <td class="py-2.5 pr-4 text-slate-400 max-w-xs truncate" title="${esc(ban.reason)}" data-label="Reason">${esc(ban.reason.slice(0, 60))}</td>
            <td class="py-2.5 pr-4 text-slate-400 text-xs" data-label="Banned By">${esc(ban.banned_by || '—')}</td>
            <td class="py-2.5 pr-4 text-slate-400 text-xs" data-label="Duration">
              ${ban.is_permanent ? '<span class="text-red-400 font-medium">Permanent</span>'
                : ban.expires_at ? `<span class="text-orange-400">${fmtDate(ban.expires_at)}</span>` : '—'}
            </td>
            <td class="py-2.5 pr-4" data-label="Status">
              <span class="badge ${ban.is_active ? 'badge-red' : 'badge-gray'}">${ban.is_active ? 'Active' : 'Inactive'}</span>
            </td>
            <td class="py-2.5" data-label="Actions">
              ${ban.is_active ? `
                <button onclick="openUnbanModal(${ban.user_id},'${esc(ban.username || ban.user_id)}')" class="action-btn unban-btn">Unban</button>
              ` : ''}
            </td>
          </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
  renderBansPagination(data.pagination);
}

function renderBansPagination(pg) {
  if (!pg) return;
  const el = document.getElementById('bansPagination');
  el.innerHTML = `
    <span class="text-xs text-slate-500">${pg.total} total bans</span>
    <div class="flex gap-2">
      <button onclick="changeBanPage(-1)" class="btn-ghost text-xs px-3 ${pg.page <= 1 ? 'opacity-30' : ''}" ${pg.page <= 1 ? 'disabled' : ''}>← Prev</button>
      <span class="text-xs text-slate-400 flex items-center px-2">Page ${pg.page}/${pg.totalPages || 1}</span>
      <button onclick="changeBanPage(1)" class="btn-ghost text-xs px-3 ${pg.page >= pg.totalPages ? 'opacity-30' : ''}" ${pg.page >= pg.totalPages ? 'disabled' : ''}>Next →</button>
    </div>
  `;
}
function changeBanPage(delta) { currentPage = Math.max(1, currentPage + delta); loadBans(); }

function openBanModal() {
  document.getElementById('banModal').classList.remove('hidden');
  document.getElementById('banModalAlert').classList.add('hidden');
  document.getElementById('banUserId').value = '';
  document.getElementById('banUsername').value = '';
  document.getElementById('banReason').value = '';
  document.getElementById('banDuration').value = '0';
}
function openBanModalFor(uid, name) {
  openBanModal();
  document.getElementById('banUserId').value = uid;
  document.getElementById('banUsername').value = name || '';
}
function closeBanModal() { document.getElementById('banModal').classList.add('hidden'); }

async function submitBan() {
  const userId = document.getElementById('banUserId').value.trim();
  const username = document.getElementById('banUsername').value.trim();
  const reason = document.getElementById('banReason').value.trim();
  const duration = parseInt(document.getElementById('banDuration').value) || 0;
  const alertEl = document.getElementById('banModalAlert');

  if (!userId || !reason) {
    alertEl.className = 'mb-4 px-4 py-3 rounded-lg text-sm bg-red-900 bg-opacity-50 border border-red-700 text-red-300';
    alertEl.textContent = 'User ID and reason are required.';
    alertEl.classList.remove('hidden');
    return;
  }

  const btn = document.getElementById('banSubmitBtn');
  btn.disabled = true; btn.textContent = 'Banning...';

  const data = await api('/api/moderation/ban', {
    method: 'POST',
    body: JSON.stringify({ user_id: userId, username, reason, duration_hours: duration || null }),
  });

  btn.disabled = false; btn.textContent = 'Ban Player';

  if (!data || data.error) {
    alertEl.className = 'mb-4 px-4 py-3 rounded-lg text-sm bg-red-900 bg-opacity-50 border border-red-700 text-red-300';
    alertEl.textContent = data?.error || 'Failed to ban.';
    alertEl.classList.remove('hidden');
    return;
  }

  closeBanModal();
  if (currentSection === 'bans') loadBans();
}

function openUnbanModal(uid, name) {
  unbanTargetId = uid;
  document.getElementById('unbanName').textContent = name;
  document.getElementById('unbanAlert').classList.add('hidden');
  document.getElementById('unbanModal').classList.remove('hidden');
}
function closeUnbanModal() { document.getElementById('unbanModal').classList.add('hidden'); unbanTargetId = null; }

async function confirmUnban() {
  if (!unbanTargetId) return;
  const btn = document.getElementById('unbanConfirmBtn');
  btn.disabled = true; btn.textContent = 'Unbanning...';
  const data = await api('/api/moderation/unban', { method: 'POST', body: JSON.stringify({ user_id: unbanTargetId }) });
  btn.disabled = false; btn.textContent = 'Confirm Unban';
  if (!data || data.error) {
    const alertEl = document.getElementById('unbanAlert');
    alertEl.className = 'mb-4 px-4 py-3 rounded-lg text-sm bg-red-900 bg-opacity-50 border border-red-700 text-red-300';
    alertEl.textContent = data?.error || 'Failed to unban.';
    alertEl.classList.remove('hidden');
    return;
  }
  closeUnbanModal();
  if (currentSection === 'bans') loadBans();
}

function showConfirm(message) {
  return new Promise(resolve => {
    const modal = document.getElementById('confirmModal');
    const msgEl = document.getElementById('confirmModalMessage');
    const input = document.getElementById('confirmModalInput');
    const btnConfirm = document.getElementById('confirmModalConfirmBtn');
    const btnCancel = document.getElementById('confirmModalCancelBtn');
    const btnClose = document.getElementById('confirmModalClose');
    btnConfirm.onclick = null; btnCancel.onclick = null; btnClose.onclick = null;
    msgEl.textContent = message || 'Are you sure?';
    input.classList.add('hidden'); input.value = '';
    modal.classList.remove('hidden');
    btnConfirm.onclick = () => { modal.classList.add('hidden'); resolve(true); };
    btnCancel.onclick = () => { modal.classList.add('hidden'); resolve(false); };
    btnClose.onclick = () => { modal.classList.add('hidden'); resolve(false); };
    modal.onclick = (e) => { if (e.target === modal) { modal.classList.add('hidden'); resolve(false); } };
  });
}

function showPrompt(message, defaultValue = '') {
  return new Promise(resolve => {
    const modal = document.getElementById('confirmModal');
    const msgEl = document.getElementById('confirmModalMessage');
    const input = document.getElementById('confirmModalInput');
    const btnConfirm = document.getElementById('confirmModalConfirmBtn');
    const btnCancel = document.getElementById('confirmModalCancelBtn');
    const btnClose = document.getElementById('confirmModalClose');
    btnConfirm.onclick = null; btnCancel.onclick = null; btnClose.onclick = null;
    msgEl.textContent = message || '';
    input.classList.remove('hidden'); input.value = defaultValue || '';
    modal.classList.remove('hidden');
    setTimeout(() => input.focus(), 50);
    btnConfirm.onclick = () => { const v = input.value; modal.classList.add('hidden'); resolve(v); };
    btnCancel.onclick = () => { modal.classList.add('hidden'); resolve(null); };
    btnClose.onclick = () => { modal.classList.add('hidden'); resolve(null); };
    modal.onclick = (e) => { if (e.target === modal) { modal.classList.add('hidden'); resolve(null); } };
  });
}

const thumbCache = {};

async function getThumb(userId) {
  if (thumbCache[userId] !== undefined) return thumbCache[userId];
  thumbCache[userId] = null;
  try {
    const d = await api(`/api/roblox/thumbnail/${userId}`);
    thumbCache[userId] = d?.imageUrl || null;
  } catch { thumbCache[userId] = null; }
  return thumbCache[userId];
}

function avatarEl(userId, username, size = 40) {
  const initials = (username || '?')[0].toUpperCase();
  const id = `thumb-${userId}-${Math.random().toString(36).slice(2, 6)}`;
  setTimeout(async () => {
    const url = await getThumb(userId);
    const el = document.getElementById(id);
    if (el && url) {
      el.outerHTML = `<img src="${url}" alt="${esc(username)}" width="${size}" height="${size}"
        style="width:${size}px;height:${size}px;border-radius:50%;object-fit:cover;flex-shrink:0;" loading="lazy">`;
    }
  }, 0);
  return `<div id="${id}" style="width:${size}px;height:${size}px;border-radius:50%;background:#4338ca;color:#e0e7ff;
    display:flex;align-items:center;justify-content:center;font-size:${Math.floor(size * 0.4)}px;
    font-weight:600;flex-shrink:0;">${initials}</div>`;
}

let onlineRefreshTimer = null;

async function renderOnline() {
  const content = document.getElementById('contentArea');
  content.innerHTML = `
    <div class="flex items-center justify-between mb-4">
      <div class="flex items-center gap-3">
        <div class="pulse-dot"></div>
        <span class="text-sm text-slate-400">Auto-refreshes every 10 seconds</span>
      </div>
      <button onclick="loadOnlineServers()" class="btn-ghost text-xs">Refresh now</button>
    </div>
    <div id="onlineContent"><div class="text-center py-16 text-slate-500">Loading...</div></div>
  `;
  await loadOnlineServers();
  if (onlineRefreshTimer) clearInterval(onlineRefreshTimer);
  onlineRefreshTimer = setInterval(() => {
    if (currentSection === 'online') loadOnlineServers();
    else { clearInterval(onlineRefreshTimer); onlineRefreshTimer = null; }
  }, 10000);
}

async function loadOnlineServers() {
  const data = await api('/api/roblox/servers');
  const el = document.getElementById('onlineContent');
  if (!el) return;
  const servers = data?.servers || [];

  const badge = document.getElementById('onlineCountBadge');
  if (badge) {
    badge.textContent = servers.length;
    badge.classList.toggle('hidden', servers.length === 0);
  }

  if (!servers.length) {
    el.innerHTML = `
      <div class="card p-12 text-center">
        <div style="font-size:48px;margin-bottom:12px;">&#127918;</div>
        <div class="text-slate-400 text-sm">No servers are online right now.</div>
        <div class="text-slate-600 text-xs mt-2">Make sure the web dashboard is connected in SecurityConfig.lua</div>
      </div>`;
    return;
  }

  let html = '';
  for (const srv of servers) {
    html += `
      <div class="card p-4 mb-4">
        <div class="flex items-center justify-between mb-3 pb-3 border-b border-slate-800">
          <div class="flex items-center gap-2">
            <div class="pulse-dot"></div>
            <span class="text-sm font-semibold text-slate-200">${esc(srv.game_name || 'Unknown Game')}</span>
            <span class="badge badge-green">${srv.player_count} player${srv.player_count !== 1 ? 's' : ''}</span>
          </div>
          <div class="flex items-center gap-3">
            <span class="text-xs text-slate-600 font-mono mr-2" title="Job ID">${(srv.job_id || '').slice(0, 12)}…</span>
            <button class="btn-ghost text-xs" onclick="viewServer('${esc(srv.job_id || 'unknown')}')">View</button>
          </div>
        </div>
        <div class="text-xs text-slate-500">Last seen: ${srv.last_seen ? fmtDate(srv.last_seen) : '—'}</div>
      </div>
    `;
  }
  el.innerHTML = html;
}

async function viewServer(jobId) {
  const content = document.getElementById('contentArea');
  content.innerHTML = `
    <div class="flex items-center justify-between mb-4">
      <div class="flex items-center gap-3">
        <button class="btn-ghost text-xs" onclick="renderOnline()">← Back to servers</button>
        <h3 class="text-sm font-semibold text-slate-200">Server ${jobId}</h3>
      </div>
      <div></div>
    </div>
    <div id="serverDetail"><div class="text-center py-12 text-slate-500">Loading server details...</div></div>
  `;
  const data = await api(`/api/roblox/servers/${encodeURIComponent(jobId)}`);
  const el = document.getElementById('serverDetail');
  if (!el) return;
  const players = data?.players || [];
  if (!players.length) {
    el.innerHTML = '<div class="card p-6 text-center text-slate-500">No players found for this server.</div>';
    return;
  }
  el.innerHTML = `
    <div class="card p-4 mb-4">
      <h4 class="text-sm font-semibold text-slate-200 mb-3">Players (${players.length})</h4>
      <div id="serverPlayersList">${players.map(p => renderPlayerCard(p)).join('')}</div>
    </div>
  `;
  for (const p of players) getThumb(p.user_id);
}

function renderPlayerCard(p) {
  const joinedAgo = p.joined_at ? timeSince(new Date(p.joined_at)) : '—';
  const flagColor = p.flags >= 5 ? 'badge-red' : p.flags >= 2 ? 'badge-yellow' : 'badge-gray';
  return `
    <div class="flex items-center gap-3 p-3 rounded-xl hover:bg-slate-800 transition-colors" style="border:1px solid #1e293b">
      ${avatarEl(p.user_id, p.username, 40)}
      <div class="flex-1 min-w-0">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="text-sm font-semibold text-slate-200">${esc(p.username)}</span>
          <span class="text-xs text-slate-600">${p.user_id}</span>
          ${p.flags > 0 ? `<span class="badge ${flagColor}">&#9873; ${p.flags} flag${p.flags !== 1 ? 's' : ''}</span>` : ''}
        </div>
        <div class="text-xs text-slate-500 mt-0.5">Acct age: ${p.account_age || 0}d · Joined ${joinedAgo} ago</div>
      </div>
      <div class="flex items-center gap-2 flex-shrink-0">
        <button onclick="onlineKick(${p.user_id},'${esc(p.username)}')"
          class="action-btn kick-btn text-xs">
          Kick
        </button>
        <button onclick="openBanModalFor(${p.user_id},'${esc(p.username)}')"
          class="action-btn ban-btn text-xs">
          Ban
        </button>
      </div>
    </div>
  `;
}

function timeSince(date) {
  const s = Math.floor((Date.now() - date) / 1000);
  if (s < 60) return s + 's';
  if (s < 3600) return Math.floor(s / 60) + 'm';
  return Math.floor(s / 3600) + 'h';
}

async function onlineKick(userId, username) {
  if (!await showConfirm(`Kick ${username}?`)) return;
  let reason = await showPrompt('Kick reason (optional):');
  if (reason === null || reason.trim() === '') reason = 'Kicked by admin via dashboard';
  const data = await api('/api/roblox/commands/issue', {
    method: 'POST',
    body: JSON.stringify({ user_id: userId, username, command: 'kick', reason }),
  });
  if (data?.ok) {
    showToast(`Kick command sent for ${username}. Takes effect within 5 seconds.`, 'success');
    setTimeout(loadOnlineServers, 6000);
  } else {
    showToast(data?.error || 'Failed to issue kick command.', 'error');
  }
}

function showToast(msg, type = 'success') {
  const el = document.createElement('div');
  el.style.cssText = `position:fixed;bottom:24px;right:24px;z-index:9999;padding:12px 18px;border-radius:10px;
    font-size:13px;font-weight:500;max-width:360px;transition:opacity .3s;
    background:${type === 'success' ? '#14532d' : '#450a0a'};
    border:1px solid ${type === 'success' ? '#166534' : '#7f1d1d'};
    color:${type === 'success' ? '#86efac' : '#fca5a5'}`;
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 300); }, 3500);
}

async function renderSettings() {
  const content = document.getElementById('contentArea');
  content.innerHTML = '<div class="text-center py-20 text-slate-500">Loading account...</div>';
  const data = await api('/api/auth/me');
  if (!data || !data.user) { content.innerHTML = '<div class="text-center py-20 text-slate-500">Failed to load account.</div>'; return; }
  const u = data.user;
  const apiKey = u.api_key || '';
  content.innerHTML = `
    <div class="card p-6">
      <h3 class="text-lg font-semibold text-white mb-2">Account</h3>
      <div class="text-sm text-slate-400 mb-4">Username: <strong class="text-white">${esc(u.username)}</strong></div>
      <div class="mb-4">
        <label class="text-xs text-slate-400">Admin API Key</label>
        <div class="mt-2 api-key-row">
          <input id="apiKeyField" readonly class="input-field" value="${apiKey}">
          <button onclick="copyApiKey()" class="btn-ghost">Copy</button>
          <button onclick="regenerateApiKey()" class="btn-danger">Regenerate</button>
        </div>
        <p class="text-xs text-slate-500 mt-2">Use this key in your game's SecurityConfig to bind the dashboard to your place. Keep it secret.</p>
      </div>
    </div>
  `;
}

function copyApiKey() {
  const el = document.getElementById('apiKeyField');
  if (!el || !el.value) { showToast('No API key set. Click Regenerate to create one.', 'error'); return; }
  try { navigator.clipboard.writeText(el.value); showToast('API key copied to clipboard', 'success'); } catch (e) { showToast('Copy failed', 'error'); }
}

async function regenerateApiKey() {
  if (!await showConfirm('Regenerate your admin API key? This will invalidate the previous key.')) return;
  const data = await api('/api/auth/regenerate-key', { method: 'POST' });
  if (!data) return;
  if (data.api_key) {
    try { navigator.clipboard.writeText(data.api_key); } catch (e) {}
    showToast('New API key generated and copied to clipboard', 'success');
    renderSettings();
  } else {
    showToast(data.error || 'Failed to regenerate API key', 'error');
  }
}

async function renderSecurityConfig() {
  const content = document.getElementById('contentArea');
  content.innerHTML = `
    <div class="card p-6">
      <h3 class="text-lg font-semibold text-white">Security Config Removed</h3>
      <p class="text-sm text-slate-400">Manage configuration directly in the SecurityConfig ModuleScript.</p>
    </div>
  `;
}

async function loadSecurityConfig() {
  showToast('Security config removed; use SecurityConfig ModuleScript', 'error');
  return null;
}

function loadSecurityConfigExample() {
  showToast('Security config removed; UI disabled', 'error');
}

async function saveSecurityConfig() {
  showToast('Security config removed; server-side editing disabled', 'error');
  return null;
}

function startSSE() {
  try {
    const tokenParam = TOKEN || '';
    const url = tokenParam ? `/api/logs/stream?token=${encodeURIComponent(tokenParam)}` : '/api/logs/stream';
    const es = new EventSource(url);
    es.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        handleIncomingLog(data);
      } catch (e) {}
    };
    es.onerror = (err) => {
      console.error('SSE error', err);
      try { es.close(); } catch (e) {}
      setTimeout(startSSE, 5000);
    };
  } catch (e) {
    console.warn('SSE initialization failed', e);
  }
}

function initDashboard() {
  if (!TOKEN) {
    window.location.href = '/';
    return;
  }

  updateUserDisplays();
  const subtitle = document.getElementById('pageSubtitle');
  if (subtitle) subtitle.textContent = `Welcome back, ${USER.username || 'admin'} (${USER.role || ''})`;

  document.getElementById('banModal').addEventListener('click', e => { if (e.target === e.currentTarget) closeBanModal(); });
  document.getElementById('unbanModal').addEventListener('click', e => { if (e.target === e.currentTarget) closeUnbanModal(); });

  window.addEventListener('resize', syncSidebarState);
  syncSidebarState();

  try {
    const start = localStorage.getItem('chl_section') || 'overview';
    showSection(start);
  } catch (e) {
    showSection('overview');
  }

  startSSE();
}

document.addEventListener('DOMContentLoaded', initDashboard);
