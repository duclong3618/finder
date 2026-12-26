/* FRIENDLY — web app MVP (vanilla JS, không phụ thuộc build tool) */
'use strict';

const API_BASE = '/api/friendly';
const STORAGE_TOKEN = 'friendly_token';
const STORAGE_CACHE = 'friendly_cache';
const STORAGE_PENDING = 'friendly_pending_location';

const NAV_ITEMS = [
  { name: 'home', label: 'Bản đồ', icon: 'map' },
  { name: 'friends', label: 'Bạn bè', icon: 'users' },
  { name: 'invite', label: 'Mời', icon: 'qr' },
  { name: 'consent', label: 'Xác nhận', icon: 'shield' },
  { name: 'settings', label: 'Cài đặt', icon: 'settings' },
];

const state = {
  token: localStorage.getItem(STORAGE_TOKEN) || '',
  me: null,
  friends: [],
  requests: { incoming: [], outgoing: [] },
  invite: null,
  inviteLoading: false,
  inviteError: '',
  route: { name: 'home', param: null },
  authMode: 'login',
  booted: false,
  online: navigator.onLine !== false,
  dataError: '',
  lastSyncAt: 0,
  fromCache: false,
  cachedAt: 0,
  geo: { status: 'idle', error: '', position: null },
  geoNotified: false,
  geoWatchId: null,
  map: null,
  markers: new Map(),
  mapFitDone: false,
  pollTimer: null,
  sse: null,
  sseConnected: false,
  pendingInvite: null,
  lastSent: { lat: null, lng: null, at: 0 },
  consentHours: {},
  friendHours: {},
};

/* --------------------------------------------------------------------------
   Helpers
   -------------------------------------------------------------------------- */

const ICONS = {
  map: '<path d="M12 21s7-5.4 7-11a7 7 0 1 0-14 0c0 5.6 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20v.01M20 20v.01M20 17h.01M17 20h.01"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.14.6.67 1.03 1.29 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>',
  pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
  play: '<path d="M7 4l13 8-13 8V4z"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  locate: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="8"/>',
  arrowLeft: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  wifiOff: '<path d="m2 2 20 20"/><path d="M8.5 16.5a5 5 0 0 1 7 0"/><path d="M2 8.82a15 15 0 0 1 4.17-2.65"/><path d="M10.66 5c4.01-.36 8.14.9 11.34 3.76"/><path d="M16.85 11.25a10 10 0 0 1 2.22 1.68"/><path d="M5 12.86a10 10 0 0 1 5.17-2.69"/><path d="M12 20h.01"/>',
  alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.7 3.86a2 2 0 0 0-3.4 0z"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  send: '<path d="m22 2-7 20-4-9-9-4 20-7z"/>',
};

function icon(name, cls = 'icon') {
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function initial(name) {
  const text = String(name || '?').trim();
  return (text[0] || '?').toUpperCase();
}

const AVATAR_TONES = ['', 'mint', 'peach'];
function toneFor(id) {
  return AVATAR_TONES[(Number(id) || 0) % AVATAR_TONES.length];
}
function avatarHtml(user, size = '') {
  return `<span class="avatar ${toneFor(user.id)} ${size}">${esc(initial(user.display_name || user.username))}</span>`;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseDate(value) {
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d;
}

function ageText(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 45) return 'vừa xong';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} phút trước`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} giờ trước`;
  return `${Math.floor(h / 24)} ngày trước`;
}

function leftText(seconds) {
  if (seconds <= 0) return 'đã hết hạn';
  const m = Math.max(1, Math.floor(seconds / 60));
  if (m < 60) return `còn ${m} phút`;
  const h = Math.floor(m / 60);
  if (h < 24) return `còn ${h} giờ ${m % 60} phút`;
  const d = Math.floor(h / 24);
  return `còn ${d} ngày ${h % 24} giờ`;
}

function lastSeenText(user) {
  if (user.online) return 'Đang hoạt động';
  const d = parseDate(user.last_seen_at);
  if (!d) return 'Chưa hoạt động';
  return 'Hoạt động ' + ageText((Date.now() - d.getTime()) / 1000);
}

function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (v) => (v * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function distanceText(meters) {
  if (meters < 1000) return `${Math.max(1, Math.round(meters))} m`;
  if (meters < 10000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.round(meters / 1000)} km`;
}

function locAge(loc) {
  const base = Number(loc.age_seconds) || 0;
  const drift = state.lastSyncAt ? Math.max(0, (Date.now() - state.lastSyncAt) / 1000) : 0;
  return base + drift;
}

function hoursOptions(selected) {
  const base = [[1, '1 giờ'], [8, '8 giờ'], [24, '24 giờ'], [72, '3 ngày'], [168, '7 ngày']];
  const list = base.slice();
  if (!list.some(([h]) => String(h) === String(selected))) list.push([Number(selected) || 24, `${selected} giờ`]);
  return list.map(([h, l]) => `<option value="${h}" ${String(h) === String(selected) ? 'selected' : ''}>${l}</option>`).join('');
}

function toast(message, type = 'ok') {
  const wrap = document.getElementById('toasts');
  if (!wrap) return;
  const node = document.createElement('div');
  node.className = 'toast' + (type === 'error' ? ' error' : '');
  node.innerHTML = icon(type === 'error' ? 'alert' : 'check') + `<span>${esc(message)}</span>`;
  wrap.appendChild(node);
  setTimeout(() => {
    node.classList.add('out');
    setTimeout(() => node.remove(), 280);
  }, 3400);
}

/* --------------------------------------------------------------------------
   API
   -------------------------------------------------------------------------- */

async function api(path, options = {}) {
  const headers = {};
  if (state.token) headers.Authorization = 'Bearer ' + state.token;
  const init = { method: options.method || 'GET', headers };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(options.body);
  }
  let res;
  try {
    res = await fetch(API_BASE + path, init);
  } catch (e) {
    const err = new Error('Không kết nối được máy chủ. Kiểm tra mạng và thử lại.');
    err.network = true;
    throw err;
  }
  let data = null;
  try { data = await res.json(); } catch (e) { /* phản hồi không phải JSON */ }
  if (!res.ok) {
    let msg = 'Đã có lỗi xảy ra. Hãy thử lại.';
    const detail = data && data.detail;
    if (typeof detail === 'string') msg = detail;
    else if (Array.isArray(detail)) msg = 'Dữ liệu nhập chưa hợp lệ. Kiểm tra lại giúp mình.';
    const err = new Error(msg);
    err.status = res.status;
    if (res.status === 401 && !path.startsWith('/auth/')) handleSessionExpired();
    throw err;
  }
  return data;
}

/* --------------------------------------------------------------------------
   Cache & pending location (offline)
   -------------------------------------------------------------------------- */

function saveCache() {
  try {
    localStorage.setItem(STORAGE_CACHE, JSON.stringify({
      me: state.me, friends: state.friends, requests: state.requests, at: Date.now(),
    }));
  } catch (e) { /* bộ nhớ trình duyệt đầy */ }
}

function clearCache() {
  try { localStorage.removeItem(STORAGE_CACHE); } catch (e) { /* ignore */ }
}

function loadCache() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_CACHE) || 'null');
    if (!raw || !raw.me) return false;
    if (!state.friends.length) state.friends = raw.friends || [];
    if (!state.requests.incoming.length && !state.requests.outgoing.length) {
      state.requests = raw.requests || { incoming: [], outgoing: [] };
    }
    state.cachedAt = raw.at || 0;
    state.fromCache = true;
    return true;
  } catch (e) {
    return false;
  }
}

function getPendingLocation() {
  try { return JSON.parse(localStorage.getItem(STORAGE_PENDING) || 'null'); } catch (e) { return null; }
}
function savePendingLocation(loc) {
  try { localStorage.setItem(STORAGE_PENDING, JSON.stringify(loc)); } catch (e) { /* ignore */ }
}
function clearPendingLocation() {
  try { localStorage.removeItem(STORAGE_PENDING); } catch (e) { /* ignore */ }
}
function hasPendingLocation() {
  return !!getPendingLocation();
}

/* --------------------------------------------------------------------------
   Auth screen
   -------------------------------------------------------------------------- */

function setAuthError(message) {
  const box = document.getElementById('auth-error');
  if (box) box.innerHTML = message ? `<div class="banner error">${icon('alert')}<span>${esc(message)}</span></div>` : '';
}

function renderAuth() {
  unmountMap();
  stopGeolocation();
  stopEvents();
  const mode = state.authMode;
  const app = document.getElementById('app');
  app.innerHTML = `
    <div class="auth-wrap">
      <section class="auth-card">
        <div class="brand">
          <span class="brand-orb"></span>
          <div><div class="brand-name">Friendly</div><div class="brand-tag">Chia sẻ vị trí bạn bè</div></div>
        </div>
        <div class="auth-hero">
          <h1>Gần nhau hơn,<br><span>riêng tư hơn.</span></h1>
          <p>Chia sẻ vị trí với bạn bè khi bạn muốn. Người nhận phải tự đồng ý. Bạn tạm dừng hoặc chấm dứt bất cứ lúc nào.</p>
        </div>
        <div class="auth-tabs" role="tablist">
          <button type="button" role="tab" class="${mode === 'login' ? 'active' : ''}" data-action="auth-tab" data-mode="login" aria-selected="${mode === 'login'}">Đăng nhập</button>
          <button type="button" role="tab" class="${mode === 'register' ? 'active' : ''}" data-action="auth-tab" data-mode="register" aria-selected="${mode === 'register'}">Tạo tài khoản</button>
        </div>
        <div id="auth-error"></div>
        <form id="${mode === 'login' ? 'login-form' : 'register-form'}" novalidate autocomplete="on">
          <div class="field">
            <label for="auth-username">Tên đăng nhập</label>
            <input id="auth-username" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="vd: minh.an" minlength="3" maxlength="24" required>
          </div>
          ${mode === 'register' ? `
          <div class="field">
            <label for="auth-display">Tên hiển thị</label>
            <input id="auth-display" name="display_name" maxlength="40" placeholder="Nguyễn Minh An">
          </div>` : ''}
          <div class="field">
            <label for="auth-password">Mật khẩu</label>
            <input id="auth-password" name="password" type="password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" placeholder="${mode === 'register' ? 'Ít nhất 6 ký tự' : '••••••••'}" minlength="${mode === 'register' ? 6 : 1}" required>
            ${mode === 'register' ? '<span class="hint">Tên đăng nhập gồm 3–24 ký tự: chữ, số, dấu chấm hoặc gạch dưới.</span>' : ''}
          </div>
          <button class="btn primary block" type="submit" id="auth-submit">${mode === 'login' ? 'Đăng nhập' : 'Tạo tài khoản'}</button>
        </form>
        ${state.pendingInvite ? `<div class="banner mint" style="margin-top:14px">${icon('qr')}<span>Bạn được mời kết nối bằng mã <strong>${esc(state.pendingInvite)}</strong>. Đăng nhập để gửi lời mời.</span></div>` : ''}
        <div class="auth-privacy">${icon('shield')}<span>Không theo dõi ngầm. Không lưu lịch sử di chuyển. Chia sẻ tự hết hạn và có thể thu hồi ngay lập tức.</span></div>
      </section>
    </div>`;
  const input = document.getElementById('auth-username');
  if (input) input.focus();
}

async function submitAuth(form, mode) {
  setAuthError('');
  const username = (form.username.value || '').trim();
  const password = form.password.value || '';
  const displayName = form.display_name ? (form.display_name.value || '').trim() : '';
  if (mode === 'register') {
    if (!/^[A-Za-z0-9_.]{3,24}$/.test(username)) {
      setAuthError('Tên đăng nhập gồm 3–24 ký tự: chữ, số, dấu chấm hoặc gạch dưới.');
      return;
    }
    if (password.length < 6) {
      setAuthError('Mật khẩu cần ít nhất 6 ký tự.');
      return;
    }
  } else if (!username || !password) {
    setAuthError('Nhập tên đăng nhập và mật khẩu.');
    return;
  }
  const btn = document.getElementById('auth-submit');
  if (btn) btn.disabled = true;
  try {
    const body = mode === 'login' ? { username, password } : { username, password, display_name: displayName };
    const res = await api(mode === 'login' ? '/auth/login' : '/auth/register', { method: 'POST', body });
    onAuthed(res.token, res.user);
  } catch (err) {
    setAuthError(err.message || 'Không đăng nhập được');
  } finally {
    if (btn) btn.disabled = false;
  }
}

function onAuthed(token, user) {
  state.token = token;
  state.me = user;
  state.friends = [];
  state.requests = { incoming: [], outgoing: [] };
  state.invite = null;
  state.inviteLoading = false;
  state.inviteError = '';
  state.lastSyncAt = 0;
  state.dataError = '';
  state.fromCache = false;
  state.cachedAt = 0;
  state.geo = { status: 'idle', error: '', position: null };
  state.geoNotified = false;
  state.geoWatchId = null;
  state.lastSent = { lat: null, lng: null, at: 0 };
  state.consentHours = {};
  state.friendHours = {};
  localStorage.setItem(STORAGE_TOKEN, token);
  clearCache();
  if (!location.hash || !validRoute(parseHash())) {
    history.replaceState(null, '', location.pathname + '#/home');
  }
  startApp();
}

function resetSession() {
  stopGeolocation();
  stopEvents();
  state.token = '';
  state.me = null;
  state.friends = [];
  state.requests = { incoming: [], outgoing: [] };
  state.invite = null;
  state.inviteLoading = false;
  state.inviteError = '';
  state.booted = false;
  state.lastSyncAt = 0;
  state.dataError = '';
  state.fromCache = false;
  state.cachedAt = 0;
  state.route = { name: 'home', param: null };
  localStorage.removeItem(STORAGE_TOKEN);
  clearCache();
  clearPendingLocation();
  unmountMap();
  renderAuth();
}

function handleSessionExpired() {
  const hadSession = !!state.token;
  resetSession();
  if (hadSession) toast('Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.', 'error');
}

async function doLogout() {
  try { await api('/auth/logout', { method: 'POST' }); } catch (e) { /* vẫn đăng xuất cục bộ */ }
  resetSession();
  toast('Đã đăng xuất');
}

/* --------------------------------------------------------------------------
   Shell & router
   -------------------------------------------------------------------------- */

function parseHash() {
  const raw = (location.hash || '#/home').replace(/^#\/?/, '');
  const [name, param] = raw.split('/');
  if (name === 'friend' && param) return { name: 'friend', param: Number(param) || param };
  const known = ['home', 'friends', 'invite', 'consent', 'settings'];
  return { name: known.includes(name) ? name : 'home', param: null };
}

function validRoute(route) {
  return route.name !== 'friend' || !!route.param;
}

function navigate(name, param) {
  const hash = '#/' + name + (param !== undefined && param !== null ? '/' + param : '');
  if (location.hash === hash) {
    state.route = parseHash();
    renderScreen();
    if (['home', 'friends', 'consent'].includes(state.route.name)) syncData();
  } else {
    location.hash = hash;
  }
}

function onHashChange() {
  if (!state.booted) return;
  state.route = parseHash();
  renderScreen();
  if (['home', 'friends', 'consent'].includes(state.route.name)) syncData();
  if (state.route.name === 'invite' && !state.invite && !state.inviteLoading) loadInvite();
}

function navLinkHtml(kind) {
  return NAV_ITEMS.map((item) =>
    `<button type="button" class="${kind}" data-action="nav" data-screen="${item.name}" data-nav="${item.name}">${icon(item.icon)}<span>${item.label}</span><span class="nav-badge" data-badge="${item.name}" hidden></span></button>`
  ).join('');
}

function renderShell() {
  const app = document.getElementById('app');
  if (!document.getElementById('shell')) {
    app.innerHTML = `
      <div class="shell" id="shell">
        <aside class="rail glass" aria-label="Điều hướng">
          <div class="brand">
            <span class="brand-orb"></span>
            <div><div class="brand-name">Friendly</div><div class="brand-tag">Chia sẻ vị trí bạn bè</div></div>
          </div>
          <nav class="rail-nav">${navLinkHtml('rail-link')}</nav>
          <div class="rail-foot">
            <div class="rail-user">
              <span id="rail-avatar"></span>
              <div class="grow"><div class="name" id="rail-name"></div><div class="sub" id="rail-handle"></div></div>
            </div>
            <button type="button" class="btn ghost small block" data-action="logout">${icon('logout')} Đăng xuất</button>
          </div>
        </aside>
        <div class="main">
          <header class="topbar">
            <div class="topbar-mobile-brand"><span class="brand-orb"></span><span class="brand-name">Friendly</span></div>
            <div class="topbar-status" id="topbar-status"></div>
          </header>
          <div id="data-banner" class="data-banner"></div>
          <main id="screen" class="screen"></main>
          <nav class="tabbar glass" aria-label="Điều hướng">${navLinkHtml('tab')}</nav>
        </div>
      </div>`;
  }
  renderScreen();
  updateChrome();
}

function renderScreen() {
  if (!state.booted || !state.me) return;
  const screen = document.getElementById('screen');
  if (!screen) { renderShell(); return; }
  const route = state.route;
  if (route.name !== 'home') unmountMap();
  let html = '';
  switch (route.name) {
    case 'home': html = screenHome(); break;
    case 'friends': html = screenFriends(); break;
    case 'invite': html = screenInvite(); break;
    case 'consent': html = screenConsent(); break;
    case 'friend': html = screenFriend(); break;
    case 'settings': html = screenSettings(); break;
    default: html = screenHome();
  }
  screen.innerHTML = html;
  screen.style.animation = 'none';
  void screen.offsetWidth;
  screen.style.animation = '';
  updateChrome();
  if (route.name === 'home') mountMap();
  if (route.name === 'invite' && !state.invite && !state.inviteLoading) loadInvite();
  if (route.name === 'friend' && !findFriend(route.param)) syncData();
}

function updateChrome() {
  if (!state.booted) return;
  const me = state.me;

  const status = document.getElementById('topbar-status');
  if (status) {
    let html = '';
    if (!state.online) html = `<span class="chip rose">${icon('wifiOff')} Mất mạng</span>`;
    else if (state.dataError) html = `<span class="chip amber">${icon('alert')} Dữ liệu cũ</span>`;
    else if (state.sseConnected) html = `<span class="chip mint live"><span class="dot"></span> Trực tiếp</span>`;
    else html = `<span class="chip mint live"><span class="dot"></span> Trực tuyến</span>`;
    status.innerHTML = html;
  }

  const banner = document.getElementById('data-banner');
  if (banner) banner.innerHTML = dataBannerHtml();

  if (me) {
    const av = document.getElementById('rail-avatar');
    if (av) av.innerHTML = avatarHtml(me, 'sm');
    const nameEl = document.getElementById('rail-name');
    if (nameEl) nameEl.textContent = me.display_name || me.username;
    const handleEl = document.getElementById('rail-handle');
    if (handleEl) handleEl.textContent = '@' + me.username;
  }

  const activeName = state.route.name === 'friend' ? 'friends' : state.route.name;
  document.querySelectorAll('[data-nav]').forEach((el) => {
    const on = el.dataset.nav === activeName;
    el.classList.toggle('active', on);
    if (on) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });

  const count = (state.requests && state.requests.incoming ? state.requests.incoming.length : 0);
  document.querySelectorAll('[data-badge]').forEach((el) => {
    const show = (el.dataset.badge === 'consent' || el.dataset.badge === 'friends') && count > 0;
    el.hidden = !show;
    if (show) el.textContent = String(count);
  });
}

function dataBannerHtml() {
  if (!state.online) {
    const when = state.cachedAt ? ' (' + ageText((Date.now() - state.cachedAt) / 1000) + ')' : '';
    return `<div class="banner warn">${icon('wifiOff')}<span>Bạn đang mất mạng. Dữ liệu hiển thị là bản lưu gần nhất${esc(when)}. Vị trí mới sẽ tự gửi khi có mạng.</span></div>`;
  }
  if (state.dataError) {
    return `<div class="banner error">${icon('alert')}<span>${esc(state.dataError)}</span></div>`;
  }
  if (state.fromCache) {
    const when = state.cachedAt ? ageText((Date.now() - state.cachedAt) / 1000) : '';
    return `<div class="banner warn">${icon('clock')}<span>Đang hiển thị dữ liệu lưu gần nhất${when ? ' (' + esc(when) + ')' : ''}. Bấm để thử tải lại.</span></div>`;
  }
  return '';
}

function refreshVisible() {
  if (!state.booted) return;
  const route = state.route;
  if (!document.getElementById('screen')) return;
  if (route.name === 'home') updateHomeLive();
  else if (route.name === 'friends') updateFriendsLive();
  else if (route.name === 'consent') updateConsentLive();
  else if (route.name === 'friend') renderScreen();
  else if (route.name === 'invite' && state.invite) updateInviteLive();
}

/* --------------------------------------------------------------------------
   Data sync
   -------------------------------------------------------------------------- */

let syncInFlight = false;

async function syncData() {
  if (!state.token || syncInFlight) return;
  syncInFlight = true;
  try {
    const [friendsRes, requestsRes, meRes] = await Promise.all([
      api('/friends'), api('/requests'), api('/me'),
    ]);
    state.friends = (friendsRes && friendsRes.friends) || [];
    state.requests = requestsRes || { incoming: [], outgoing: [] };
    state.me = meRes;
    state.dataError = '';
    state.fromCache = false;
    state.lastSyncAt = Date.now();
    saveCache();
  } catch (err) {
    if (err.status === 401) return;
    state.dataError = err.message || 'Không thể tải dữ liệu';
    if (!state.friends.length) loadCache();
  } finally {
    syncInFlight = false;
    updateChrome();
    refreshVisible();
  }
}

function startApp() {
  state.route = parseHash();
  state.booted = true;
  renderShell();
  startGeolocation();
  startPolling();
  startEvents();
  syncData();
  flushPendingLocation();
  if (state.pendingInvite) {
    const code = state.pendingInvite;
    state.pendingInvite = null;
    navigate('friends');
    setTimeout(() => prefillInviteCode(code), 80);
  }
}

function startPolling() {
  if (state.pollTimer) clearInterval(state.pollTimer);
  state.pollTimer = setInterval(() => {
    if (!state.token || document.hidden || !state.online || !state.booted) return;
    // Khi kênh realtime (SSE) đang mở thì không cần gọi lại theo chu kỳ ngắn.
    if (state.sseConnected) return;
    syncData();
    if (state.route.name === 'invite' && state.invite) updateInviteLive();
  }, 12000);
}

/* --------------------------------------------------------------------------
   Realtime (SSE) — tự động chuyển về polling nếu kết nối bị đứt
   -------------------------------------------------------------------------- */

function stopEvents() {
  if (state.sse) {
    try { state.sse.close(); } catch (e) { /* ignore */ }
  }
  state.sse = null;
  state.sseConnected = false;
}

function startEvents() {
  stopEvents();
  if (!state.token || typeof EventSource === 'undefined') return;
  const es = new EventSource(API_BASE + '/events?token=' + encodeURIComponent(state.token));
  state.sse = es;
  es.onopen = () => {
    if (state.sse !== es) return;
    state.sseConnected = true;
    updateChrome();
  };
  es.addEventListener('sync', () => {
    if (state.sse !== es || !state.token || document.hidden || !state.online) return;
    syncData();
    if (state.route.name === 'invite' && state.invite) updateInviteLive();
  });
  es.onerror = () => {
    if (state.sse !== es) return;
    state.sseConnected = false;
    updateChrome();
  };
}

function tick() {
  if (!state.token) return;
  if (state.route.name === 'invite' && state.invite) {
    const t = parseDate(state.invite.expires_at);
    const el = document.getElementById('invite-timer');
    if (t && el) {
      const left = Math.max(0, Math.floor((t.getTime() - Date.now()) / 1000));
      el.innerHTML = `Mã hết hạn sau <strong>${esc(leftText(left).replace('còn ', ''))}</strong>`;
      if (left <= 0 && !state.inviteLoading) {
        state.invite = null;
        loadInvite();
      }
    }
  }
  document.querySelectorAll('[data-expires]').forEach((el) => {
    const t = parseDate(el.dataset.expires);
    if (!t) return;
    const left = Math.max(0, Math.floor((t.getTime() - Date.now()) / 1000));
    el.textContent = (el.dataset.prefix || '') + leftText(left);
  });
}

/* --------------------------------------------------------------------------
   Geolocation
   -------------------------------------------------------------------------- */

function ownPosition() {
  if (state.geo.position) return state.geo.position;
  const loc = state.me && state.me.location;
  return loc ? { lat: loc.lat, lng: loc.lng } : null;
}

function startGeolocation() {
  if (!('geolocation' in navigator)) {
    state.geo = { status: 'unsupported', error: '', position: null };
    refreshGeoDom();
    return;
  }
  const kept = state.geo.position;
  state.geo = { status: kept ? 'ok' : 'locating', error: '', position: kept };
  refreshGeoDom();
  if (state.geoWatchId !== null) {
    try { navigator.geolocation.clearWatch(state.geoWatchId); } catch (e) { /* ignore */ }
    state.geoWatchId = null;
  }
  const opts = { enableHighAccuracy: false, maximumAge: 30000, timeout: 15000 };
  navigator.geolocation.getCurrentPosition(onGeoSuccess, onGeoError, opts);
  state.geoWatchId = navigator.geolocation.watchPosition(onGeoSuccess, onGeoError, opts);
}

function stopGeolocation() {
  if (state.geoWatchId !== null && 'geolocation' in navigator) {
    try { navigator.geolocation.clearWatch(state.geoWatchId); } catch (e) { /* ignore */ }
  }
  state.geoWatchId = null;
}

function onGeoSuccess(pos) {
  const c = pos.coords;
  state.geo = {
    status: 'ok',
    error: '',
    position: { lat: c.latitude, lng: c.longitude, accuracy: c.accuracy, timestamp: pos.timestamp },
  };
  refreshGeoDom();
  maybeSendLocation();
}

function onGeoError(err) {
  const map = { 1: 'denied', 2: 'unavailable', 3: 'timeout' };
  const status = map[err && err.code] || 'error';
  if (status === 'timeout' && state.geo.position) return;
  const keep = status === 'denied' ? null : state.geo.position;
  state.geo = { status, error: (err && err.message) || '', position: keep };
  refreshGeoDom();
  if (status === 'denied' && !state.geoNotified) {
    state.geoNotified = true;
    toast('Bạn chưa cấp quyền vị trí. Bạn vẫn xem được vị trí bạn bè.', 'error');
  }
}

function refreshGeoDom() {
  const note = document.getElementById('home-geo-note');
  if (note) note.innerHTML = geoNoteHtml();
  if (state.route.name === 'home') updateMap();
}

function geoNoteHtml() {
  const g = state.geo;
  const hint = '<div class="small faint" style="margin-top:6px">Lưu ý: trình duyệt chỉ cho phép định vị trên HTTPS hoặc localhost.</div>';
  if (g.status === 'denied') {
    return `<div class="banner error">${icon('lock')}<div><strong>Chưa có quyền vị trí.</strong> Trình duyệt đã từ chối quyền định vị. Hãy bật quyền vị trí cho trang này (biểu tượng ổ khóa cạnh địa chỉ), rồi bấm “Thử lại”.${hint}<div style="margin-top:8px"><button type="button" class="btn small ghost" data-action="request-geo">${icon('refresh')} Thử lại</button></div></div></div>`;
  }
  if (g.status === 'unavailable') {
    return `<div class="banner error">${icon('alert')}<div><strong>Không lấy được vị trí.</strong> Thiết bị chưa có tín hiệu định vị.${hint}<div style="margin-top:8px"><button type="button" class="btn small ghost" data-action="request-geo">${icon('refresh')} Thử lại</button></div></div></div>`;
  }
  if (g.status === 'timeout') {
    return `<div class="banner warn">${icon('clock')}<div>Hết thời gian chờ định vị. Hãy kiểm tra GPS và thử lại.<div style="margin-top:8px"><button type="button" class="btn small ghost" data-action="request-geo">${icon('refresh')} Thử lại</button></div></div></div>`;
  }
  if (g.status === 'unsupported' || g.status === 'error') {
    return `<div class="banner error">${icon('alert')}<div><strong>Trình duyệt không hỗ trợ định vị.</strong> Bạn vẫn có thể xem Vị trí bạn bè.${hint}</div></div>`;
  }
  if (g.status === 'locating' && !g.position) {
    return `<div class="banner">${icon('locate')}<span>Đang xác định vị trí của bạn…</span></div>`;
  }
  if (hasPendingLocation()) {
    return `<div class="banner warn">${icon('wifiOff')}<span>Một vị trí chưa gửi được (mất mạng). Hệ thống sẽ tự gửi lại khi có kết nối.</span></div>`;
  }
  if (g.status === 'ok') {
    return `<div class="banner mint">${icon('info')}<span>Vị trí của bạn được cập nhật tự động. Ứng dụng chỉ lưu vị trí mới nhất, không lưu lịch sử di chuyển.</span></div>`;
  }
  return `<div class="banner">${icon('info')}<span>Bấm nút định vị trên bản đồ để chia sẻ vị trí của bạn.</span></div>`;
}

function maybeSendLocation(force = false) {
  const pos = state.geo.position;
  if (!pos || !state.me || !state.token) return;
  if (state.me.share_paused && !force) return; // tạm dừng: không gửi vị trí
  const now = Date.now();
  const last = state.lastSent;
  if (!force && last.lat !== null) {
    const moved = haversine(last.lat, last.lng, pos.lat, pos.lng);
    // Tiết kiệm pin: chỉ gửi khi di chuyển > 25 m hoặc sau 30 giây.
    if (moved < 25 && now - last.at < 30000) return;
  }
  const pending = getPendingLocation();
  if (pending && state.online) {
    sendLocation(pending, { silent: true });
  }
  sendLocation({
    lat: pos.lat,
    lng: pos.lng,
    accuracy: pos.accuracy,
    captured_at: new Date(pos.timestamp || now).toISOString(),
  });
}

async function sendLocation(loc, opts = {}) {
  if (!state.token) return;
  if (!state.online) {
    savePendingLocation(loc);
    refreshGeoDom();
    return;
  }
  try {
    const res = await api('/location', { method: 'POST', body: loc });
    state.lastSent = { lat: loc.lat, lng: loc.lng, at: Date.now() };
    clearPendingLocation();
    if (res && res.location && state.me) state.me.location = res.location;
    refreshGeoDom();
  } catch (err) {
    if (err.status === 401) return;
    if (err.network) {
      savePendingLocation(loc);
      if (!opts.silent) toast('Chưa gửi được vị trí. Sẽ tự gửi lại khi có mạng.', 'error');
    } else if (!opts.silent) {
      toast(err.message || 'Không gửi được vị trí', 'error');
    }
    refreshGeoDom();
  }
}

async function flushPendingLocation() {
  const pending = getPendingLocation();
  if (!pending || !state.token || !state.online) return;
  await sendLocation(pending, { silent: true });
}

/* --------------------------------------------------------------------------
   Map
   -------------------------------------------------------------------------- */

function unmountMap() {
  if (state.map) {
    try { state.map.remove(); } catch (e) { /* ignore */ }
  }
  state.map = null;
  state.markers = new Map();
  state.mapFitDone = false;
}

function mountMap() {
  const el = document.getElementById('map');
  if (!el) return;
  if (!window.L) {
    el.innerHTML = `<div class="map-fallback">${icon('map', 'state-icon')}<strong>Không tải được bản đồ</strong><span>Thư viện bản đồ cần Internet. Danh sách bạn bè vẫn hoạt động bình thường.</span></div>`;
    state.map = null;
    return;
  }
  if (state.map) unmountMap();
  state.map = window.L.map(el, { zoomControl: false, attributionControl: true }).setView([16.047, 108.206], 6);
  // Nền OSM chuẩn (không cần API key) + bộ lọc CSS tối ở styles.css để giữ tông cosmic.
  window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors',
  }).addTo(state.map);
  window.L.control.zoom({ position: 'bottomleft' }).addTo(state.map);
  state.markers = new Map();
  state.mapFitDone = false;
  updateMap();
}

function pinHtml(name, isSelf, stale, label) {
  let cls = 'pin self';
  if (!isSelf) cls = 'pin friend-fresh' + (stale ? ' stale' : '');
  return `<div class="${cls}"><div class="pin-inner">${esc(initial(name))}</div><div class="pin-label">${esc(label)}${stale && !isSelf ? ' · cũ' : ''}</div></div>`;
}

function mapPoints() {
  const pts = [];
  const self = ownPosition();
  if (self) pts.push(self);
  state.friends.forEach((f) => {
    if (f.sharing.they_share && f.location) pts.push(f.location);
  });
  return pts;
}

function fitAll(initial = false) {
  if (!state.map) return;
  const pts = mapPoints();
  if (!pts.length) return;
  if (pts.length === 1) {
    state.map.setView([pts[0].lat, pts[0].lng], 14, { animate: !initial });
  } else {
    state.map.fitBounds(pts.map((p) => [p.lat, p.lng]), { padding: [56, 56], maxZoom: 15, animate: !initial });
  }
  state.mapFitDone = true;
}

function updateMap() {
  if (!state.map || !window.L) return;
  const seen = new Set();
  const L = window.L;
  const addMarker = (lat, lng, html, key) => {
    const icon = L.divIcon({ html, className: '', iconSize: [42, 42], iconAnchor: [21, 21] });
    if (state.markers.has(key)) {
      const m = state.markers.get(key);
      m.setLatLng([lat, lng]);
      m.setIcon(icon);
    } else {
      const m = L.marker([lat, lng], { icon, keyboard: false }).addTo(state.map);
      state.markers.set(key, m);
    }
    seen.add(key);
  };

  const self = ownPosition();
  if (self) addMarker(self.lat, self.lng, pinHtml(state.me ? state.me.display_name : 'Bạn', true, false, 'Bạn'), 'self');

  state.friends.forEach((f) => {
    if (!f.sharing.they_share || !f.location) return;
    const loc = f.location;
    const stale = loc.stale || locAge(loc) > 300;
    addMarker(loc.lat, loc.lng, pinHtml(f.user.display_name, false, stale, f.user.display_name), 'f' + f.link_id);
  });

  for (const [key, marker] of Array.from(state.markers.entries())) {
    if (!seen.has(key)) {
      state.map.removeLayer(marker);
      state.markers.delete(key);
    }
  }
  if (!state.mapFitDone && seen.size > 0) fitAll(false);
}

/* --------------------------------------------------------------------------
   Shared HTML
   -------------------------------------------------------------------------- */

function homeStatusHtml() {
  const me = state.me;
  if (!me) return '';
  if (me.share_paused) return `<span class="chip amber">${icon('pause')} Đang tạm dừng chia sẻ</span>`;
  return `<span class="chip mint live"><span class="dot"></span> Đang chia sẻ vị trí</span>`;
}

function distanceLabel(f) {
  const self = ownPosition();
  if (!self || !f.location) return '';
  return 'Cách bạn ' + distanceText(haversine(self.lat, self.lng, f.location.lat, f.location.lng));
}

function friendCardHtml(f) {
  const u = f.user;
  const s = f.sharing;
  const loc = f.location;
  let chip;
  if (loc) {
    const age = locAge(loc);
    chip = (loc.stale || age > 300)
      ? `<span class="chip amber">${icon('clock')} Dữ liệu cũ · ${esc(ageText(age))}</span>`
      : `<span class="chip mint">${icon('map')} ${esc(ageText(age))}</span>`;
  } else if (s.they_paused_global) {
    chip = `<span class="chip amber">Đã tạm dừng chia sẻ</span>`;
  } else if (s.expired) {
    chip = `<span class="chip rose">Chia sẻ đã hết hạn</span>`;
  } else if (!s.their_share_enabled) {
    chip = `<span class="chip">Không chia sẻ với bạn</span>`;
  } else {
    chip = `<span class="chip">Chưa có vị trí</span>`;
  }
  const dist = distanceLabel(f);
  return `
    <button type="button" class="friend-card" data-action="open-friend" data-id="${f.link_id}">
      <span class="avatar ${toneFor(u.id)}">${esc(initial(u.display_name || u.username))}</span>
      <span class="grow">
        <span class="name-row"><span class="online-dot ${u.online ? 'on' : ''}"></span><span class="name">${esc(u.display_name)}</span></span>
        <span class="meta">${chip}${dist ? `<span>${esc(dist)}</span>` : ''}</span>
      </span>
      <span class="chev">${icon('chevron')}</span>
    </button>`;
}

function skeletonList() {
  return `<div class="skeleton"></div><div class="skeleton"></div>`;
}

function homeListHtml() {
  if (!state.lastSyncAt && !state.friends.length && !state.dataError) return skeletonList();
  if (!state.friends.length) {
    return `<div class="state">
      <div class="state-icon">${icon('users')}</div>
      <h3>Chưa có bạn bè</h3>
      <p>Mời bạn bè bằng mã 6 số hoặc QR. Khi họ đồng ý, vị trí sẽ xuất hiện trên bản đồ.</p>
      <button type="button" class="btn primary" data-action="nav" data-screen="invite">${icon('qr')} Mời bạn bè</button>
    </div>`;
  }
  return state.friends.map(friendCardHtml).join('');
}

function updateHomeLive() {
  const statusEl = document.getElementById('home-map-status');
  if (statusEl) statusEl.innerHTML = homeStatusHtml();
  const listEl = document.getElementById('home-list');
  if (listEl) listEl.innerHTML = homeListHtml();
  const noteEl = document.getElementById('home-geo-note');
  if (noteEl) noteEl.innerHTML = geoNoteHtml();
  const countEl = document.getElementById('home-count');
  if (countEl) {
    const sharing = state.friends.filter((f) => f.sharing.they_share && f.location).length;
    countEl.textContent = state.friends.length ? `${sharing}/${state.friends.length} đang chia sẻ vị trí` : '';
  }
  updateMap();
}

/* --------------------------------------------------------------------------
   Screen: Home
   -------------------------------------------------------------------------- */

function screenHome() {
  return `
    <div class="screen-head">
      <div>
        <h1>Bản đồ bạn bè</h1>
        <p>Chỉ những người đã đồng thuận mới thấy vị trí của nhau. Chia sẻ tự hết hạn sau thời gian bạn chọn.</p>
      </div>
    </div>
    <div class="home-grid">
      <section class="map-card" aria-label="Bản đồ">
        <div id="map"></div>
        <div class="map-overlay-top" id="home-map-status">${homeStatusHtml()}</div>
        <div class="map-controls">
          <button type="button" class="icon-btn" data-action="locate-me" title="Về vị trí của tôi" aria-label="Về vị trí của tôi">${icon('locate')}</button>
          <button type="button" class="icon-btn" data-action="fit-all" title="Xem tất cả bạn bè" aria-label="Xem tất cả bạn bè">${icon('users')}</button>
        </div>
      </section>
      <aside class="home-side">
        <div class="side-title"><h2>Bạn bè</h2><span class="count" id="home-count"></span></div>
        <div id="home-list" class="friend-list">${homeListHtml()}</div>
        <div id="home-geo-note">${geoNoteHtml()}</div>
      </aside>
    </div>`;
}

/* --------------------------------------------------------------------------
   Screen: Friends
   -------------------------------------------------------------------------- */

function outgoingHtml(req) {
  const u = req.user;
  return `
    <div class="friend-card">
      <span class="avatar ${toneFor(u.id)}">${esc(initial(u.display_name || u.username))}</span>
      <span class="grow">
        <span class="name-row"><span class="name">${esc(u.display_name)}</span></span>
        <span class="meta"><span class="chip amber">${icon('clock')} Chờ ${esc(u.display_name)} đồng ý</span></span>
      </span>
    </div>`;
}

function friendsLiveHtml() {
  const reqs = state.requests || { incoming: [], outgoing: [] };
  const incoming = reqs.incoming || [];
  const outgoing = reqs.outgoing || [];
  return `
    ${incoming.length ? `<div class="banner warn">${icon('shield')}<span>Bạn có ${incoming.length} lời mời đang chờ xác nhận. <button type="button" class="btn small ghost" data-action="nav" data-screen="consent">Mở màn hình xác nhận</button></span></div>` : ''}
    ${outgoing.length ? `
      <div class="section-title">Đang chờ xác nhận</div>
      <div class="stack">${outgoing.map(outgoingHtml).join('')}</div>` : ''}
    <div class="section-title">Bạn bè của bạn</div>
    <div class="friend-list" id="friends-list">${friendsListHtml()}</div>`;
}

function friendsListHtml() {
  if (!state.lastSyncAt && !state.friends.length && !state.dataError) return skeletonList();
  if (!state.friends.length) {
    return `<div class="state">
      <div class="state-icon">${icon('users')}</div>
      <h3>Chưa có bạn bè</h3>
      <p>Nhập mã mời ở trên hoặc chia sẻ mã của bạn để bắt đầu kết nối.</p>
      <button type="button" class="btn primary" data-action="nav" data-screen="invite">${icon('qr')} Mời bạn bè</button>
    </div>`;
  }
  return state.friends.map(friendCardHtml).join('');
}

function screenFriends() {
  return `
    <div class="screen-head">
      <div>
        <h1>Bạn bè</h1>
        <p>Kết nối bằng mã mời 6 số. Mỗi yêu cầu phải được đối phương chủ động đồng ý.</p>
      </div>
    </div>
    <div class="stack">
      <section class="card add-card">
        <h2>Thêm bạn bằng mã mời</h2>
        <p>Nhập mã 6 số trong mục “Mời” của bạn bè, hoặc quét QR của họ. Mã có hiệu lực 24 giờ.</p>
        <form id="add-friend-form" class="add-row" autocomplete="off" novalidate>
          <input class="input code-input" id="invite-code-input" name="code" inputmode="numeric" maxlength="6" placeholder="000000" aria-label="Mã mời 6 số" required>
          <button class="btn primary" type="submit">${icon('send')} Gửi lời mời</button>
        </form>
        <div id="add-friend-note" style="margin-top:10px"></div>
      </section>
      <div id="friends-live" class="stack">${friendsLiveHtml()}</div>
    </div>`;
}

function updateFriendsLive() {
  const live = document.getElementById('friends-live');
  if (live) live.innerHTML = friendsLiveHtml();
}

function prefillInviteCode(code) {
  const input = document.getElementById('invite-code-input');
  if (!input) return;
  input.value = code;
  const note = document.getElementById('add-friend-note');
  if (note) note.innerHTML = `<div class="banner mint">${icon('qr')}<span>Mã mời từ QR đã được điền sẵn. Bấm “Gửi lời mời”.</span></div>`;
  input.focus();
}

async function submitAddFriend(form) {
  const input = form.querySelector('[name="code"]');
  const code = (input.value || '').replace(/\D/g, '');
  if (code.length !== 6) {
    toast('Mã mời phải gồm đúng 6 chữ số', 'error');
    input.focus();
    return;
  }
  const btn = form.querySelector('button[type="submit"]');
  if (btn) btn.disabled = true;
  try {
    const res = await api('/requests', { method: 'POST', body: { code } });
    input.value = '';
    const note = document.getElementById('add-friend-note');
    if (note) note.innerHTML = '';
    toast(res.status === 'accepted'
      ? 'Hai bạn đã kết nối và bắt đầu chia sẻ vị trí'
      : 'Đã gửi lời mời. Chờ đối phương đồng ý.');
    await syncData();
  } finally {
    if (btn) btn.disabled = false;
  }
}

/* --------------------------------------------------------------------------
   Screen: Invite
   -------------------------------------------------------------------------- */

function inviteHtml() {
  if (!state.invite) {
    if (state.inviteLoading || (!state.lastSyncAt && !state.inviteError && !state.dataError)) {
      return `<div class="skeleton" style="height:320px"></div>`;
    }
    return `<div class="state error">
      <div class="state-icon">${icon('qr')}</div>
      <h3>Chưa tải được mã mời</h3>
      <p>${esc(state.inviteError || state.dataError || 'Có lỗi khi tạo mã mời.')}</p>
      <button type="button" class="btn primary" data-action="load-invite">${icon('refresh')} Thử lại</button>
    </div>`;
  }
  const inv = state.invite;
  const digits = String(inv.code).split('');
  const exp = parseDate(inv.expires_at);
  const left = exp ? Math.max(0, Math.floor((exp.getTime() - Date.now()) / 1000)) : 0;
  return `
    <div class="invite-grid">
      <section class="card invite-card">
        <div class="invite-label">Mã mời của bạn</div>
        <div class="code-boxes" aria-label="Mã mời ${esc(inv.code)}">${digits.map((d) => `<span class="code-box">${esc(d)}</span>`).join('')}</div>
        <div class="invite-timer" id="invite-timer">Mã hết hạn sau <strong>${esc(leftText(left).replace('còn ', ''))}</strong></div>
        <div class="invite-actions">
          <button type="button" class="btn primary" data-action="copy-code">${icon('copy')} Sao chép mã</button>
          <button type="button" class="btn ghost" data-action="regen-invite">${icon('refresh')} Tạo mã mới</button>
        </div>
        <div class="steps">
          <div class="step"><span class="step-num">1</span><span>Đưa mã hoặc QR cho bạn bè.</span></div>
          <div class="step"><span class="step-num">2</span><span>Họ nhập mã để gửi lời mời kết nối tới bạn.</span></div>
          <div class="step"><span class="step-num">3</span><span>Bạn mở mục <strong>Xác nhận</strong> để đồng ý hoặc từ chối.</span></div>
        </div>
      </section>
      <section class="card qr-card">
        <div class="invite-label">Quét QR để kết nối</div>
        ${inv.qr_url ? `<div class="qr-frame"><img src="${esc(inv.qr_url)}" alt="QR chứa mã mời ${esc(inv.code)}" width="216" height="216"></div>` : ''}
        <p class="muted small">Quét bằng camera điện thoại sẽ mở trang Friendly kèm mã mời được điền sẵn.</p>
      </section>
    </div>`;
}

function updateInviteLive() {
  const live = document.getElementById('invite-live');
  if (live) live.innerHTML = inviteHtml();
}

async function loadInvite() {
  if (state.inviteLoading) return;
  state.inviteLoading = true;
  state.inviteError = '';
  updateInviteLive();
  try {
    state.invite = await api('/invite');
    state.inviteError = '';
  } catch (err) {
    if (err.status !== 401) state.inviteError = err.message || 'Không tạo được mã mời';
  } finally {
    state.inviteLoading = false;
    updateInviteLive();
  }
}

function screenInvite() {
  return `
    <div class="screen-head">
      <div>
        <h1>Mời bạn bè</h1>
        <p>Chia sẻ mã 6 số hoặc QR. Người kia nhập mã để gửi lời mời; bạn là người quyết định đồng ý.</p>
      </div>
    </div>
    <div id="invite-live">${inviteHtml()}</div>`;
}

async function copyInviteCode() {
  if (!state.invite) return;
  try {
    await navigator.clipboard.writeText(state.invite.code);
    toast('Đã sao chép mã mời ' + state.invite.code);
  } catch (e) {
    toast('Không sao chép được. Mã mời của bạn: ' + state.invite.code, 'error');
  }
}

async function regenInvite(btn) {
  if (btn.disabled) return;
  btn.disabled = true;
  try {
    state.invite = await api('/invite/regenerate', { method: 'POST' });
    state.inviteError = '';
    toast('Đã tạo mã mời mới. Mã cũ không còn hiệu lực.');
  } catch (err) {
    if (err.status !== 401) toast(err.message || 'Không tạo được mã mời', 'error');
  } finally {
    btn.disabled = false;
    updateInviteLive();
  }
}

/* --------------------------------------------------------------------------
   Screen: Consent
   -------------------------------------------------------------------------- */

function consentCardHtml(req) {
  const u = req.user;
  const selected = Number(state.consentHours[req.link_id] || 24);
  return `
    <div class="request-card" data-request="${req.link_id}">
      <div class="request-head">
        ${avatarHtml(u)}
        <div class="grow">
          <div class="name">${esc(u.display_name)}</div>
          <div class="sub">@${esc(u.username)} · muốn kết nối và chia sẻ vị trí với bạn</div>
        </div>
      </div>
      <div class="request-actions">
        <label class="small muted" for="hours-${req.link_id}">Chia sẻ trong</label>
        <select id="hours-${req.link_id}" data-change="consent-hours" data-id="${req.link_id}">${hoursOptions(selected)}</select>
        <span class="spacer"></span>
        <button type="button" class="btn ghost" data-action="decline-request" data-id="${req.link_id}">${icon('x')} Từ chối</button>
        <button type="button" class="btn primary" data-action="accept-request" data-id="${req.link_id}">${icon('check')} Đồng ý</button>
      </div>
    </div>`;
}

function consentListHtml() {
  if (!state.lastSyncAt && !state.dataError) {
    return `<div class="skeleton" style="height:130px"></div>`;
  }
  const incoming = (state.requests && state.requests.incoming) || [];
  if (!incoming.length) {
    return `<div class="state">
      <div class="state-icon">${icon('shield')}</div>
      <h3>Không có lời mời nào</h3>
      <p>Khi ai đó gửi lời mời kết nối tới bạn, nó sẽ xuất hiện ở đây để bạn tự quyết định đồng ý hoặc từ chối.</p>
      <button type="button" class="btn ghost" data-action="nav" data-screen="invite">${icon('qr')} Chia sẻ mã mời của bạn</button>
    </div>`;
  }
  return incoming.map(consentCardHtml).join('');
}

function screenConsent() {
  return `
    <div class="screen-head">
      <div>
        <h1>Xác nhận chia sẻ</h1>
        <p>Mỗi yêu cầu cần bạn chủ động đồng ý. Khi đồng ý, hai bạn sẽ thấy vị trí của nhau trong thời gian bạn chọn.</p>
      </div>
    </div>
    <div class="banner mint">${icon('shield')}<span>Bạn có thể tạm dừng hoặc xoá bạn bất cứ lúc nào. Chia sẻ tự hết hạn, không lưu lịch sử di chuyển.</span></div>
    <div class="stack" id="consent-list">${consentListHtml()}</div>`;
}

function updateConsentLive() {
  const list = document.getElementById('consent-list');
  if (list) list.innerHTML = consentListHtml();
}

async function respondRequest(id, accept) {
  const card = document.querySelector(`[data-request="${id}"]`);
  const buttons = card ? card.querySelectorAll('button') : [];
  buttons.forEach((b) => { b.disabled = true; });
  const hours = Number(state.consentHours[id] || 24);
  try {
    await api(`/requests/${id}/${accept ? 'accept' : 'decline'}`, {
      method: 'POST',
      body: accept ? { hours } : {},
    });
    delete state.consentHours[id];
    if (card) {
      card.classList.add('leaving');
      await wait(220);
    }
    toast(accept ? 'Đã đồng ý. Hai bạn có thể thấy vị trí của nhau.' : 'Đã từ chối lời mời');
    await syncData();
  } catch (err) {
    buttons.forEach((b) => { b.disabled = false; });
    throw err;
  }
}

/* --------------------------------------------------------------------------
   Screen: Friend detail
   -------------------------------------------------------------------------- */

function findFriend(linkId) {
  return state.friends.find((f) => String(f.link_id) === String(linkId));
}

function friendSharePanelHtml(f) {
  const u = f.user;
  const s = f.sharing;
  const name = esc(u.display_name);
  let action = '';
  if (s.i_share) {
    action = `<button type="button" class="btn danger" data-action="friend-share" data-id="${f.link_id}" data-enabled="0">${icon('pause')} Tạm dừng chia sẻ với ${name}</button>`;
  } else if (s.i_paused_global) {
    action = `<div class="banner warn">${icon('pause')}<span>Bạn đang tạm dừng chia sẻ toàn bộ. Hãy bật lại trong Cài đặt để chia sẻ với người này.</span><button type="button" class="btn small ghost" data-action="nav" data-screen="settings">Mở Cài đặt</button></div>`;
  } else {
    const label = s.expired ? 'Gia hạn chia sẻ' : 'Chia sẻ lại';
    const selected = Number(state.friendHours[f.link_id] || 24);
    action = `
      <div class="share-row">
        <label class="small muted" for="friend-hours-${f.link_id}">Chia sẻ trong</label>
        <select id="friend-hours-${f.link_id}" data-change="friend-hours" data-id="${f.link_id}" style="padding:9px 12px;border-radius:999px;border:1px solid var(--stroke);background:rgba(8,12,34,.6)">${hoursOptions(selected)}</select>
        <button type="button" class="btn primary" data-action="friend-share" data-id="${f.link_id}" data-enabled="1">${icon('play')} ${label}</button>
      </div>`;
  }
  return `
    <section class="card share-panel">
      <h3>Quyền chia sẻ của bạn với ${name}</h3>
      <p>Bạn quyết định có chia sẻ vị trí của mình hay không. Tạm dừng có hiệu lực ngay lập tức với người này.</p>
      <div class="share-row">
        <span class="chip ${s.i_share ? 'mint' : 'amber'}"><span class="dot"></span> ${s.i_share ? 'Đang chia sẻ vị trí của bạn' : 'Không chia sẻ vị trí của bạn'}</span>
        ${s.expires_at ? `<span class="chip ${s.expired ? 'rose' : 'lavender'}" data-expires="${esc(s.expires_at)}" data-prefix="Hạn chia sẻ ">Hạn chia sẻ ${esc(leftText(s.seconds_left))}</span>` : ''}
      </div>
      ${action}
    </section>`;
}

function screenFriend() {
  const f = findFriend(state.route.param);
  if (!f) {
    if (!state.lastSyncAt && !state.dataError) {
      return `<div class="stack"><div class="skeleton"></div><div class="skeleton" style="height:160px"></div></div>`;
    }
    return `
      <button type="button" class="btn ghost small back-btn" data-action="nav" data-screen="friends">${icon('arrowLeft')} Bạn bè</button>
      <div class="state ${state.dataError ? 'error' : ''}">
        <div class="state-icon">${icon('user')}</div>
        <h3>Không tìm thấy bạn bè này</h3>
        <p>${esc(state.dataError || 'Người này có thể đã xoá bạn hoặc bạn đã xoá họ.')}</p>
        <button type="button" class="btn primary" data-action="nav" data-screen="friends">Về danh sách bạn bè</button>
      </div>`;
  }
  const u = f.user;
  const s = f.sharing;
  const loc = f.location;
  const name = esc(u.display_name);

  let locCard;
  if (loc) {
    const age = locAge(loc);
    const stale = loc.stale || age > 300;
    locCard = `
      <div class="info-card card">
        <div class="k">Vị trí gần nhất</div>
        <div class="v">${stale ? 'Dữ liệu cũ' : 'Đang cập nhật'}</div>
        <div class="d">Cập nhật ${esc(ageText(age))}${loc.accuracy ? ` · sai số ±${Math.round(loc.accuracy)} m` : ''}</div>
        ${stale ? `<div class="banner warn" style="margin-top:12px">${icon('clock')}<span>Vị trí này đã cũ hơn 5 phút. Người bạn này có thể đang mất mạng hoặc tắt định vị.</span></div>` : ''}
        <div style="margin-top:12px"><button type="button" class="btn ghost small" data-action="view-on-map" data-id="${f.link_id}">${icon('map')} Xem trên bản đồ</button></div>
      </div>`;
  } else {
    let reason = `${name} chưa gửi vị trí nào.`;
    if (s.they_paused_global) reason = `${name} đang tạm dừng chia sẻ vị trí.`;
    else if (s.expired) reason = 'Thời gian chia sẻ đã hết hạn. Hãy chia sẻ lại để tiếp tục thấy nhau.';
    else if (!s.their_share_enabled) reason = `${name} đã dừng chia sẻ vị trí với bạn.`;
    locCard = `
      <div class="info-card card">
        <div class="k">Vị trí gần nhất</div>
        <div class="v">Không có vị trí</div>
        <div class="d">${reason}</div>
      </div>`;
  }

  const chips = [
    `<span class="chip ${u.online ? 'mint' : ''}"><span class="dot"></span> ${esc(lastSeenText(u))}</span>`,
    s.expired ? `<span class="chip rose">Chia sẻ hết hạn</span>` : `<span class="chip lavender">${esc(leftText(s.seconds_left))}</span>`,
  ].join('');

  return `
    <button type="button" class="btn ghost small back-btn" data-action="nav" data-screen="friends">${icon('arrowLeft')} Bạn bè</button>
    <section class="card detail-hero">
      ${avatarHtml(u, 'lg')}
      <div class="grow">
        <h2>${name}</h2>
        <div class="sub">@${esc(u.username)}</div>
        <div class="chips">${chips}</div>
      </div>
    </section>
    <div class="info-grid" style="margin-top:14px">
      ${locCard}
      <div class="info-card card">
        <div class="k">Thấy vị trí của nhau</div>
        <div class="v">${s.they_share ? 'Đang thấy vị trí của ' + name : 'Chưa thấy vị trí của ' + name}</div>
        <div class="d">${s.i_share ? 'Bạn đang chia sẻ vị trí của mình với người này.' : 'Bạn không chia sẻ vị trí của mình với người này.'}</div>
      </div>
    </div>
    <div style="margin-top:14px">${friendSharePanelHtml(f)}</div>
    <section class="card share-panel" style="margin-top:14px">
      <h3>Xoá kết nối</h3>
      <p>Xoá bạn sẽ cắt chia sẻ cả hai chiều ngay lập tức. Hai bạn sẽ không còn thấy vị trí của nhau.</p>
      <div>
        <button type="button" class="btn danger" data-action="friend-remove" data-id="${f.link_id}">${icon('trash')} Xoá bạn</button>
      </div>
    </section>`;
}

async function friendShare(id, enabled, btn) {
  const sel = document.querySelector(`[data-change="friend-hours"][data-id="${id}"]`);
  const hours = sel ? Number(sel.value) : (state.friendHours[id] || undefined);
  if (btn) btn.disabled = true;
  try {
    const body = { enabled };
    if (enabled && hours) body.hours = hours;
    await api(`/friends/${id}/share`, { method: 'POST', body });
    toast(enabled ? 'Đã bật chia sẻ vị trí với người này' : 'Đã tạm dừng chia sẻ với người này');
    await syncData();
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function friendRemove(id, btn) {
  if (!window.confirm('Xoá bạn này? Hai bạn sẽ không còn thấy vị trí của nhau.')) return;
  if (btn) btn.disabled = true;
  try {
    await api(`/friends/${id}`, { method: 'DELETE' });
    toast('Đã xoá bạn và thu hồi chia sẻ');
    await syncData();
    navigate('friends');
  } finally {
    if (btn) btn.disabled = false;
  }
}

function focusFriendOnMap(id) {
  const f = findFriend(id);
  navigate('home');
  setTimeout(() => {
    if (!state.map || !f || !f.location) return;
    state.map.setView([f.location.lat, f.location.lng], 15, { animate: true });
  }, 90);
}

function locateMe() {
  const self = ownPosition();
  if (self && state.map) {
    state.map.setView([self.lat, self.lng], 15, { animate: true });
    return;
  }
  toast('Chưa có vị trí của bạn. Hãy cho phép quyền định vị.', 'error');
  if (!('geolocation' in navigator)) return;
  if (state.geo.status === 'denied' || state.geo.status === 'idle' || state.geo.status === 'unsupported' || state.geo.status === 'unavailable' || state.geo.status === 'timeout') {
    startGeolocation();
  }
}

/* --------------------------------------------------------------------------
   Screen: Settings
   -------------------------------------------------------------------------- */

function screenSettings() {
  const me = state.me;
  if (!me) return '';
  return `
    <div class="screen-head">
      <div>
        <h1>Cài đặt</h1>
        <p>Quyền riêng tư, thời hạn chia sẻ và tài khoản của bạn.</p>
      </div>
    </div>
    <div class="settings-grid">
      <section class="card setting-card">
        <h2>Hồ sơ</h2>
        <form id="profile-form" novalidate>
          <div class="field">
            <label for="profile-name">Tên hiển thị</label>
            <input id="profile-name" name="display_name" maxlength="40" value="${esc(me.display_name)}" required>
          </div>
          <div class="field">
            <label>Tên đăng nhập</label>
            <input value="@${esc(me.username)}" disabled>
          </div>
          <button class="btn primary" type="submit">${icon('check')} Lưu tên</button>
        </form>
      </section>
      <section class="card setting-card">
        <h2>Chia sẻ vị trí</h2>
        <div class="setting-row">
          <div class="grow">
            <div class="t">Tạm dừng toàn bộ chia sẻ</div>
            <div class="s">${me.share_paused ? 'Đang tạm dừng. Không ai thấy vị trí của bạn.' : 'Khi bật, mọi bạn bè sẽ không thấy vị trí của bạn.'}</div>
          </div>
          <button type="button" class="switch ${me.share_paused ? 'on' : ''}" data-action="toggle-pause" role="switch" aria-checked="${me.share_paused ? 'true' : 'false'}" aria-label="Tạm dừng toàn bộ chia sẻ"></button>
        </div>
        <div class="setting-row">
          <div class="grow">
            <div class="t">Thời hạn chia sẻ mặc định</div>
            <div class="s">Dùng khi bạn đồng ý lời mời hoặc chia sẻ lại.</div>
          </div>
          <select class="input" style="width:auto" data-change="default-hours" aria-label="Thời hạn chia sẻ mặc định">${hoursOptions(me.share_duration_hours)}</select>
        </div>
      </section>
      <section class="card setting-card">
        <h2>Quyền riêng tư</h2>
        <div class="privacy-list">
          <div class="privacy-item">${icon('shield')}<span>Không theo dõi ngầm. Vị trí chỉ cập nhật khi bạn mở ứng dụng và đã cấp quyền.</span></div>
          <div class="privacy-item">${icon('clock')}<span>Chỉ lưu vị trí mới nhất. Không lưu lịch sử di chuyển.</span></div>
          <div class="privacy-item">${icon('lock')}<span>Chỉ bạn bè đã đồng thuận và còn thời hạn mới xem được vị trí của bạn.</span></div>
          <div class="privacy-item">${icon('check')}<span>Thu hồi quyền hoặc xoá bạn có hiệu lực ngay lập tức.</span></div>
        </div>
      </section>
      <section class="card setting-card">
        <h2>Đổi mật khẩu</h2>
        <form id="password-form" novalidate autocomplete="off">
          <div class="field">
            <label for="pw-current">Mật khẩu hiện tại</label>
            <input id="pw-current" name="current_password" type="password" autocomplete="current-password" maxlength="128" required>
          </div>
          <div class="field">
            <label for="pw-new">Mật khẩu mới</label>
            <input id="pw-new" name="new_password" type="password" autocomplete="new-password" placeholder="Ít nhất 6 ký tự" minlength="6" maxlength="128" required>
          </div>
          <div class="field">
            <label for="pw-confirm">Nhập lại mật khẩu mới</label>
            <input id="pw-confirm" name="confirm_password" type="password" autocomplete="new-password" maxlength="128" required>
          </div>
          <button class="btn primary" type="submit">${icon('lock')} Đổi mật khẩu</button>
          <p class="small faint" style="margin-top:10px">Đổi mật khẩu sẽ đăng xuất mọi thiết bị khác.</p>
        </form>
      </section>
      <section class="card setting-card">
        <h2>Tài khoản</h2>
        <div class="setting-row">
          <div class="grow">
            <div class="t">Đăng xuất</div>
            <div class="s">Xoá phiên đăng nhập trên thiết bị này.</div>
          </div>
          <button type="button" class="btn ghost small" data-action="logout">${icon('logout')} Đăng xuất</button>
        </div>
        <div class="setting-row">
          <div class="grow">
            <div class="t">Đăng xuất mọi thiết bị</div>
            <div class="s">Thu hồi toàn bộ phiên đăng nhập của tài khoản này.</div>
          </div>
          <button type="button" class="btn danger small" data-action="logout-all">${icon('logout')} Đăng xuất tất cả</button>
        </div>
        <p class="small faint">Friendly · Vị trí chỉ dùng để hiển thị cho bạn bè đã đồng thuận.</p>
      </section>
    </div>`;
}

async function submitPassword(form) {
  const current = form.current_password.value || '';
  const next = form.new_password.value || '';
  const confirm = form.confirm_password.value || '';
  if (!current) {
    toast('Nhập mật khẩu hiện tại', 'error');
    return;
  }
  if (next.length < 6) {
    toast('Mật khẩu mới cần ít nhất 6 ký tự', 'error');
    return;
  }
  if (next !== confirm) {
    toast('Mật khẩu xác nhận chưa khớp', 'error');
    return;
  }
  const btn = form.querySelector('button[type="submit"]');
  if (btn) btn.disabled = true;
  try {
    const res = await api('/auth/change-password', {
      method: 'POST',
      body: { current_password: current, new_password: next },
    });
    if (res && res.token) {
      state.token = res.token;
      localStorage.setItem(STORAGE_TOKEN, res.token);
      startEvents();
    }
    form.reset();
    toast('Đã đổi mật khẩu. Các thiết bị khác đã đăng xuất.');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function logoutAll(btn) {
  if (!window.confirm('Đăng xuất khỏi tất cả thiết bị? Bạn sẽ cần đăng nhập lại.')) return;
  if (btn) btn.disabled = true;
  try {
    await api('/auth/logout-all', { method: 'POST' });
  } catch (e) { /* vẫn đăng xuất cục bộ */ }
  resetSession();
  toast('Đã đăng xuất khỏi tất cả thiết bị');
}

async function submitProfile(form) {
  const name = (form.display_name.value || '').trim();
  if (!name) {
    toast('Tên hiển thị không được để trống', 'error');
    return;
  }
  const btn = form.querySelector('button[type="submit"]');
  if (btn) btn.disabled = true;
  try {
    state.me = await api('/me', { method: 'PATCH', body: { display_name: name } });
    toast('Đã lưu tên hiển thị');
    updateChrome();
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function togglePause(btn) {
  if (!state.me) return;
  const next = !state.me.share_paused;
  if (btn) btn.disabled = true;
  try {
    state.me = await api('/me', { method: 'PATCH', body: { share_paused: next } });
    toast(next ? 'Đã tạm dừng toàn bộ chia sẻ. Không ai thấy vị trí của bạn.' : 'Đã bật lại chia sẻ vị trí');
    if (!next) {
      if (state.geo.position) {
        const pos = state.geo.position;
        state.lastSent = { lat: null, lng: null, at: 0 };
        sendLocation({
          lat: pos.lat,
          lng: pos.lng,
          accuracy: pos.accuracy,
          captured_at: new Date(pos.timestamp || Date.now()).toISOString(),
        });
      } else if (state.geo.status !== 'locating') {
        startGeolocation();
      }
    }
    renderScreen();
    syncData();
  } finally {
    if (btn) btn.disabled = false;
  }
}

/* --------------------------------------------------------------------------
   Events
   -------------------------------------------------------------------------- */

async function onClick(ev) {
  const target = ev.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  const id = target.dataset.id;
  try {
    switch (action) {
      case 'nav': navigate(target.dataset.screen); break;
      case 'open-friend': navigate('friend', id); break;
      case 'auth-tab': state.authMode = target.dataset.mode === 'register' ? 'register' : 'login'; renderAuth(); break;
      case 'logout': await doLogout(); break;
      case 'logout-all': await logoutAll(target); break;
      case 'copy-code': await copyInviteCode(); break;
      case 'regen-invite': await regenInvite(target); break;
      case 'load-invite': state.invite = null; state.inviteError = ''; loadInvite(); break;
      case 'accept-request': await respondRequest(id, true); break;
      case 'decline-request': await respondRequest(id, false); break;
      case 'friend-share': await friendShare(id, target.dataset.enabled === '1', target); break;
      case 'friend-remove': await friendRemove(id, target); break;
      case 'view-on-map': focusFriendOnMap(id); break;
      case 'locate-me': locateMe(); break;
      case 'fit-all': fitAll(false); break;
      case 'request-geo': startGeolocation(); break;
      case 'toggle-pause': await togglePause(target); break;
      default: break;
    }
  } catch (err) {
    if (err && err.status !== 401) toast(err.message || 'Có lỗi xảy ra', 'error');
  }
}

async function onSubmit(ev) {
  const form = ev.target;
  if (!form || !form.id) return;
  if (!['login-form', 'register-form', 'add-friend-form', 'profile-form', 'password-form'].includes(form.id)) return;
  ev.preventDefault();
  try {
    if (form.id === 'login-form') await submitAuth(form, 'login');
    else if (form.id === 'register-form') await submitAuth(form, 'register');
    else if (form.id === 'add-friend-form') await submitAddFriend(form);
    else if (form.id === 'profile-form') await submitProfile(form);
    else if (form.id === 'password-form') await submitPassword(form);
  } catch (err) {
    if (err && err.status !== 401) toast(err.message || 'Có lỗi xảy ra', 'error');
  }
}

async function onChange(ev) {
  const el = ev.target.closest('[data-change]');
  if (!el) return;
  try {
    if (el.dataset.change === 'consent-hours') {
      state.consentHours[el.dataset.id] = Number(el.value);
    } else if (el.dataset.change === 'friend-hours') {
      state.friendHours[el.dataset.id] = Number(el.value);
    } else if (el.dataset.change === 'default-hours') {
      state.me = await api('/me', { method: 'PATCH', body: { share_duration_hours: Number(el.value) } });
      toast('Đã lưu thời hạn chia sẻ mặc định');
    }
  } catch (err) {
    if (err && err.status !== 401) toast(err.message || 'Có lỗi xảy ra', 'error');
  }
}

/* --------------------------------------------------------------------------
   Boot
   -------------------------------------------------------------------------- */

function readInviteFromUrl() {
  try {
    const params = new URLSearchParams(location.search);
    const code = (params.get('invite') || '').replace(/\D/g, '');
    if (code.length === 6) state.pendingInvite = code;
    if (params.has('invite')) {
      params.delete('invite');
      const qs = params.toString();
      history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
    }
  } catch (e) { /* ignore */ }
}

function showSplash() {
  document.getElementById('app').innerHTML = `
    <div class="splash">
      <div>
        <div class="brand-orb"></div>
        <div class="brand-name">Friendly</div>
        <div class="small faint" style="margin-top:6px">Đang kết nối…</div>
      </div>
    </div>`;
}

function boot() {
  readInviteFromUrl();
  document.addEventListener('click', onClick);
  document.addEventListener('submit', onSubmit);
  document.addEventListener('change', onChange);
  window.addEventListener('hashchange', onHashChange);
  window.addEventListener('online', () => {
    state.online = true;
    updateChrome();
    if (!state.token) return;
    toast('Đã kết nối lại');
    flushPendingLocation();
    syncData();
  });
  window.addEventListener('offline', () => {
    state.online = false;
    updateChrome();
    if (!state.token) return;
    refreshVisible();
    toast('Mất kết nối mạng. Đang hiển thị dữ liệu gần nhất.', 'error');
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.token && state.online && state.booted) syncData();
  });
  setInterval(tick, 1000);

  if (!state.token) {
    renderAuth();
    return;
  }
  showSplash();
  api('/me')
    .then((me) => {
      state.me = me;
      startApp();
    })
    .catch((err) => {
      if (err.status === 401) return; // handleSessionExpired đã hiển thị màn hình đăng nhập
      state.dataError = err.message || '';
      loadCache();
      if (state.me) startApp();
      else {
        state.token = '';
        localStorage.removeItem(STORAGE_TOKEN);
        renderAuth();
      }
    });
}

boot();
