// Kiểm tra giao diện Friendly bằng Chrome headless (CDP) — chụp ảnh các màn hình.
// Chạy: node scripts/ui_check.mjs http://127.0.0.1:8011
// Cần: Chrome đã cài, server Friendly đang chạy. Chỉ dùng để kiểm thử, không phải một phần của app.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const BASE = (process.argv[2] || 'http://127.0.0.1:8011').replace(/\/$/, '');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT = path.resolve('ui_shots');
const PORT = 9333;
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(path.join(OUT, 'profile'), { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(OUT, 'profile')}`, 'about:blank',
], { stdio: 'ignore' });

async function target() {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch (e) { /* chưa sẵn sàng */ }
    await sleep(250);
  }
  throw new Error('Không kết nối được Chrome DevTools');
}

const ws = new WebSocket(await target());
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let seq = 0;
const waiting = new Map();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && waiting.has(msg.id)) {
    const { resolve, reject } = waiting.get(msg.id);
    waiting.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
  }
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq;
  waiting.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});

async function evaluate(expression) {
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || 'JS error');
  return res.result.value;
}

async function shot(name, fullPage = false) {
  let params = { format: 'png' };
  if (fullPage) {
    const m = await send('Page.getLayoutMetrics');
    params = { format: 'png', clip: { x: 0, y: 0, width: m.cssContentSize.width, height: m.cssContentSize.height, scale: 1 }, captureBeyondViewport: true };
  }
  const { data } = await send('Page.captureScreenshot', params);
  fs.writeFileSync(path.join(OUT, name), Buffer.from(data, 'base64'));
  console.log('shot', name);
}

async function go(hash) {
  await evaluate(`location.hash = ${JSON.stringify(hash)}`);
  await sleep(1400);
}

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Browser.grantPermissions', { origin: BASE, permissions: ['geolocation'] });
  await send('Emulation.setGeolocationOverride', { latitude: 21.0285, longitude: 105.8542, accuracy: 12 });

  // ---- Mobile: màn hình đăng nhập ----
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: `${BASE}/friendly` });
  await sleep(2200);
  await shot('01_mobile_login.png');

  // ---- Tạo dữ liệu mẫu qua API (2 tài khoản, 1 lời mời đã đồng ý, 1 lời mời chờ) ----
  const stamp = Date.now().toString(36).slice(-5);
  const setup = await evaluate(`(async () => {
    const call = async (p, token, method = 'GET', body) => {
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = 'Bearer ' + token;
      const r = await fetch('/api/friendly' + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
      return { status: r.status, data: await r.json().catch(() => null) };
    };
    const a = await call('/auth/register', null, 'POST', { username: 'an_${stamp}', display_name: 'Minh An', password: 'matkhau123' });
    const b = await call('/auth/register', null, 'POST', { username: 'binh_${stamp}', display_name: 'Bảo Bình', password: 'matkhau123' });
    const c = await call('/auth/register', null, 'POST', { username: 'chi_${stamp}', display_name: 'Chi Lan', password: 'matkhau123' });
    const invA = await call('/invite', a.data.token);
    const req = await call('/requests', b.data.token, 'POST', { code: invA.data.code });
    const incoming = await call('/requests', a.data.token);
    await call('/requests/' + incoming.data.incoming[0].link_id + '/accept', a.data.token, 'POST', { hours: 24 });
    const invC = await call('/invite', c.data.token);
    await call('/requests', a.data.token, 'POST', { code: invC.data.code });
    await call('/location', b.data.token, 'POST', { lat: 21.0305, lng: 105.8490, accuracy: 10 });
    await call('/location', a.data.token, 'POST', { lat: 21.0285, lng: 105.8542, accuracy: 12 });
    return { token: a.data.token, bToken: b.data.token, name: a.data.user.username };
  })()`);
  console.log('sample users:', setup.name);

  await evaluate(`localStorage.setItem('friendly_token', ${JSON.stringify(setup.token)}); location.hash = '#/home'; location.reload();`);
  await sleep(3500);
  await shot('02_mobile_home.png');

  await go('#/friends');
  await shot('03_mobile_friends.png');

  await go('#/invite');
  await sleep(1200);
  await shot('04_mobile_invite.png');

  await go('#/consent');
  await shot('05_mobile_consent.png');

  const linkId = await evaluate(`(async () => {
    const r = await fetch('/api/friendly/friends', { headers: { Authorization: 'Bearer ' + localStorage.getItem('friendly_token') } });
    const d = await r.json();
    return d.friends[0].link_id;
  })()`);
  await go('#/friend/' + linkId);
  await shot('06_mobile_friend.png');

  await go('#/settings');
  await shot('07_mobile_settings.png');

  // ---- Desktop: các màn hình chính ----
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await go('#/home');
  await sleep(2200);
  await shot('08_desktop_home.png');
  await go('#/settings');
  await shot('09_desktop_settings.png');
  // ---- Kiểm tra nút trong Cài đặt (đang đứng ở màn hình Cài đặt) ----
  const settingsCheck = await evaluate(`({
    passwordForm: !!document.getElementById('password-form'),
    logoutAll: !!document.querySelector('[data-action="logout-all"]'),
    chip: (document.getElementById('topbar-status') || {}).textContent || '',
  })`);
  console.log('settings check:', JSON.stringify(settingsCheck));
  await go('#/friends');
  await shot('10_desktop_friends.png');
  console.log('UI_CHECK_OK');
} catch (err) {
  console.error('UI_CHECK_FAIL', err.message);
  process.exitCode = 1;
} finally {
  try { ws.close(); } catch (e) { /* ignore */ }
  chrome.kill();
}
