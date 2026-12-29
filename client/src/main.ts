import Phaser from 'phaser';
import QRCode from 'qrcode';
import './game/adventure';
import {
  BASE_STATS,
  CANVAS_SIZE,
  KIND_INFO,
  WEAPON_KINDS,
  moveSpeed,
  normalizeKind,
  skillKit,
  type SkillDef,
  type WeaponKind,
} from '../../shared/weapon';
import {
  carryItems,
  ITEM_IDS,
  ITEM_INFO,
  MAX_ITEM_STACK,
  levelFromXp,
  normalizeItemCounts,
  rewardFor,
  type MatchOutcome,
} from '../../shared/items';
import {
  addReward,
  buyItem,
  loadProfile,
  profileLevel,
  saveProfile,
} from './profile';
import {
  normalizeCode,
  packWeaponRgba,
  teamOfSeat,
  unpackWeaponRgba,
  type EndMsg,
  type LobbyMsg,
  type NetWeapon,
  type SnapMsg,
  type StartMsg,
} from '../../shared/pvp';
import {
  MAP_LIST,
  normalizeMapId,
  type MapId,
} from '../../shared/maps';
import {
  ArenaScene,
  type ArenaHooks,
  type ArenaResult,
  type WeaponPayload,
} from './game/ArenaScene';
import { PvpScene, type PvpSceneData } from './game/PvpScene';
import { OnlineSession } from './net/online';
import { DrawEditor, type DrawState } from './ui/drawEditor';
import { sfx } from './game/sound';

const STORAGE_KEY = 'sd4n_weapon_v1';
const NAME_KEY = 'sd4n_name_v1';
const KIND_KEY = 'sd4n_kind_v1';
const MAP_KEY = 'sd4n_map_v1';

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Thiếu phần tử #${id}`);
  return el;
}
function inputEl(id: string): HTMLInputElement {
  return $(id) as HTMLInputElement;
}
function buttonEl(id: string): HTMLButtonElement {
  return $(id) as HTMLButtonElement;
}

/* ---------- Chuyển màn hình ---------- */

type ScreenName = 'lobby' | 'draw' | 'arena' | 'online' | 'room' | 'shop';
const ALL_SCREENS: ScreenName[] = ['lobby', 'draw', 'arena', 'online', 'room', 'shop'];
let currentScreen: ScreenName = 'lobby';

function show(name: ScreenName): void {
  currentScreen = name;
  for (const s of ALL_SCREENS) {
    $(`screen-${s}`).classList.toggle('active', s === name);
  }
  // Chỉ bắt xoay ngang khi vào trận; các màn hình menu chơi được cả chiều dọc.
  document.body.classList.toggle('in-battle', name === 'arena');
  if (name !== 'arena') hidePvpStatus();
}

/* ---------- Thông báo nhanh ---------- */

let toastTimer = 0;
function showToast(msg: string): void {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('show'), 2600);
}

/* ---------- Hồ sơ: cấp độ, xu, đạo cụ ---------- */

const profile = loadProfile();

function refreshProfileBar(): void {
  const lv = levelFromXp(profile.xp);
  const bar = $('profile-bar');
  bar.innerHTML =
    `<span class="lv">Lv.${lv.level}</span>` +
    `<span>${lv.level >= 10 ? 'Cấp tối đa' : `${lv.into}/${lv.need} XP`}</span>` +
    `<b>${profile.coins} xu</b>` +
    `<span>${ITEM_IDS.map((id) => `${ITEM_INFO[id].icon} ${profile.items[id]}`).join(' · ')}</span>`;
}

function renderShop(): void {
  const lv = levelFromXp(profile.xp);
  const prof = $('shop-profile');
  prof.innerHTML = '';
  const badge = document.createElement('div');
  badge.className = 'lv-badge';
  badge.textContent = `Lv.${lv.level}`;
  const xpWrap = document.createElement('div');
  xpWrap.className = 'xp-wrap';
  const pct = lv.need > 0 ? Math.round((lv.into / lv.need) * 100) : 100;
  xpWrap.innerHTML =
    `<span>${lv.level >= 10 ? 'Đã đạt cấp tối đa (mỗi cấp +2% máu, +1% sát thương)' : `XP ${lv.into}/${lv.need} · cấp kế tiếp +2% máu, +1% sát thương`}</span>` +
    `<div class="xp-bar"><i style="width:${pct}%"></i></div>`;
  const coins = document.createElement('div');
  coins.className = 'coins';
  coins.textContent = `🪙 ${profile.coins} xu`;
  prof.append(badge, xpWrap, coins);

  const grid = $('shop-grid');
  grid.innerHTML = '';
  for (const id of ITEM_IDS) {
    const info = ITEM_INFO[id];
    const card = document.createElement('div');
    card.className = 'item-card';
    const ic = document.createElement('div');
    ic.className = 'ic';
    ic.textContent = info.icon;
    const h = document.createElement('h3');
    h.textContent = info.fullName;
    const owned = document.createElement('div');
    owned.className = 'owned';
    owned.textContent = `Đang có: ${profile.items[id]}/${MAX_ITEM_STACK}`;
    const keyTag = document.createElement('div');
    keyTag.className = 'key-tag';
    keyTag.textContent = `Phím ${info.key} · hồi ${info.cd}s · mang tối đa ${info.carry}/trận`;
    const desc = document.createElement('div');
    desc.className = 'desc';
    desc.textContent = info.desc;
    const buy = document.createElement('button');
    buy.className = 'btn primary';
    buy.textContent = `Mua · ${info.cost} xu`;
    buy.disabled = profile.coins < info.cost || profile.items[id] >= MAX_ITEM_STACK;
    buy.addEventListener('click', () => {
      if (buyItem(profile, id)) {
        showToast(`Đã mua ${info.fullName}.`);
        renderShop();
        refreshProfileBar();
      }
    });
    card.append(ic, h, owned, keyTag, desc, buy);
    grid.appendChild(card);
  }
}

/* ---------- Khung vẽ vũ khí ---------- */

const editor = new DrawEditor(
  $('draw-canvas') as HTMLCanvasElement,
  $('draw-guide') as HTMLCanvasElement,
);

const inkFill = $('ink-fill');
const inkPct = $('ink-pct');
const inkMeter = document.querySelector('.ink-meter');
const warnEl = $('draw-warn');
const fightBtn = buttonEl('btn-fight');
const drawTitle = $('draw-title');

type DrawMode = 'offline' | 'online';
let drawMode: DrawMode = 'offline';

const STAT_ROWS: { key: 'range' | 'cooldown' | 'damage' | 'knockback' | 'speed'; label: string; higherBetter: boolean }[] = [
  { key: 'range', label: 'Tầm đánh', higherBetter: true },
  { key: 'cooldown', label: 'Hồi đòn', higherBetter: false },
  { key: 'damage', label: 'Sát thương', higherBetter: true },
  { key: 'knockback', label: 'Đẩy lùi', higherBetter: true },
  { key: 'speed', label: 'Tốc chạy', higherBetter: true },
];

const barsHost = $('stat-bars');
const barRefs = new Map<string, { row: HTMLElement; fill: HTMLElement; val: HTMLElement }>();
for (const def of STAT_ROWS) {
  const row = document.createElement('div');
  row.className = 'stat-row';
  row.innerHTML = `<span class="stat-name">${def.label}</span><div class="stat-bar"><i></i><u></u></div><b class="stat-val">0%</b>`;
  barsHost.appendChild(row);
  barRefs.set(def.key, {
    row,
    fill: row.querySelector('i') as HTMLElement,
    val: row.querySelector('b') as HTMLElement,
  });
}

function onState(s: DrawState): void {
  inkFill.style.width = `${Math.round(s.beauty * 100)}%`;
  inkPct.textContent = `${Math.round(s.beauty * 100)}%`;
  inkMeter?.classList.toggle('full', s.beauty >= 0.9);

  for (const def of STAT_ROWS) {
    const ref = barRefs.get(def.key);
    if (!ref) continue;
    const base = BASE_STATS[def.key];
    const stat = s.stats ? (def.key === 'speed' ? moveSpeed(s.stats, s.kind) : s.stats[def.key]) : base;
    const ratio = stat / base;
    // good > 1 là có lợi. Chỉ số càng thấp càng tốt thì đảo lại.
    const good = def.higherBetter ? ratio : 2 - ratio;
    const pct = Math.round((good - 1) * 100);
    ref.fill.style.width = `${Math.max(0, Math.min(100, (good / 1.2) * 100))}%`;
    ref.val.textContent = pct > 0 ? `+${pct}%` : `${pct}%`;
    ref.row.classList.toggle('up', pct > 0);
    ref.row.classList.toggle('down', pct < 0);
  }

  warnEl.textContent = s.valid
    ? `Cấp ${profileLevel(profile)}: +${Math.round((levelFromXp(profile.xp).level - 1) * 2)}% máu, +${levelFromXp(profile.xp).level - 1}% sát thương. Đạo cụ không tốn khi tập offline.`
    : 'Vẽ vũ khí dài hơn và tô thêm để vào đấu.';
  fightBtn.disabled = !s.valid;
}

editor.onChange = onState;

/* ---------- Công cụ vẽ ---------- */

const palette = $('palette');
palette.querySelectorAll<HTMLButtonElement>('.swatch').forEach((btn) => {
  btn.addEventListener('click', () => {
    palette.querySelectorAll('.swatch').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    editor.color = btn.dataset.color ?? '#cfd8ea';
    editor.eraser = false;
    eraserBtn.classList.remove('active');
  });
});

document.querySelectorAll<HTMLButtonElement>('.chip[data-size]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.chip[data-size]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    editor.size = Number(btn.dataset.size) || 4;
  });
});

const eraserBtn = $('btn-eraser');
eraserBtn.addEventListener('click', () => {
  editor.eraser = !editor.eraser;
  eraserBtn.classList.toggle('active', editor.eraser);
});

$('btn-undo').addEventListener('click', () => editor.undo());
$('btn-clear').addEventListener('click', () => editor.clearAll());
$('btn-sample').addEventListener('click', () => editor.loadSample());

function skillDesc(def: SkillDef): string {
  if (def.ult) return 'Chiêu cuối: hồi 22 giây, hiệu ứng lớn, sát thương mạnh.';
  if (def.id === 'swing') return 'Quét hình quạt trước mặt.';
  if (def.id === 'thrust') return 'Đâm thẳng tầm xa, vùng hẹp.';
  if (def.id === 'dash') return def.backward ? 'Lộn lùi về sau để né đòn.' : 'Lao tới, gây sát thương dọc đường.';
  if (def.id === 'spin') return 'Xoáy vòng quanh người.';
  if (def.id === 'slam') return 'Đập đất, sát thương và đẩy lùi quanh người.';
  if (def.id === 'shot') return def.pierce ? 'Bắn tên khổng lồ xuyên qua đối thủ.' : 'Bắn tên bay thẳng tới đối thủ.';
  return 'Mưa tên rơi xuống chỗ đối thủ.';
}

function renderDrawKit(kind: WeaponKind): void {
  const host = $('draw-kit');
  host.innerHTML = '';
  for (const def of skillKit(kind)) {
    const row = document.createElement('div');
    if (def.ult) row.classList.add('ult');
    const k = document.createElement('b');
    k.textContent = def.key1;
    const s = document.createElement('span');
    s.textContent = `${def.name} — ${skillDesc(def)}`;
    row.append(k, s);
    host.appendChild(row);
  }
}

function enterDraw(mode: DrawMode, kind?: WeaponKind): void {
  drawMode = mode;
  const k = kind ?? selectedKind;
  if (mode === 'offline' && k !== selectedKind) setSelectedKind(k);
  editor.setKind(k);
  const info = KIND_INFO[k];
  drawTitle.textContent = mode === 'online' ? `Vẽ ${info.role.toLowerCase()} — gửi vào phòng` : `Vẽ ${info.role.toLowerCase()} — ${info.name}`;
  fightBtn.textContent = mode === 'online' ? 'Xong ✓' : 'Vào đấu ⚔';
  renderDrawKit(k);
  show('draw');
  editor.emit();
}

function saveWeaponLocally(): void {
  try {
    localStorage.setItem(STORAGE_KEY, editor.toDataURL());
  } catch {
    /* trình duyệt chặn lưu trữ thì bỏ qua */
  }
}

/* ---------- Sân đấu (dùng chung cho offline và online) ---------- */

let arenaGame: Phaser.Game | null = null;
const offlineOverlay = $('result-overlay');
const pvpOverlay = $('pvp-result-overlay');
const pvpStatus = $('pvp-status');

function hideResult(): void {
  offlineOverlay.classList.add('hidden');
}
function hidePvpResult(): void {
  pvpOverlay.classList.add('hidden');
}
function hidePvpStatus(): void {
  pvpStatus.classList.add('hidden');
}
function showPvpStatus(text: string): void {
  $('pvp-status-line').textContent = text;
  pvpStatus.classList.remove('hidden');
}

function showResult(r: ArenaResult): void {
  sfx('win');
  const rew = rewardFor('win', false);
  const res = addReward(profile, rew);
  let line = `Thời gian ${r.timeSec.toFixed(1)} giây · ${r.hits} đòn · ${r.damage} sát thương`;
  line += ` · +${rew.xp} XP, +${rew.coins} xu`;
  if (res.leveledUp) line += ` · LÊN Lv.${res.levelAfter}!`;
  $('result-line').textContent = line;
  refreshProfileBar();
  if (res.leveledUp) showToast(`Lên cấp ${res.levelAfter}! +2% máu, +1% sát thương mỗi cấp.`);
  offlineOverlay.classList.remove('hidden');
}

function newGame(): Phaser.Game {
  return new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'arena-host',
    width: 480,
    height: 270,
    backgroundColor: '#12101f',
    pixelArt: true,
    roundPixels: true,
    // Âm thanh tự tổng hợp ở game/sound.ts nên không dùng AudioContext của Phaser.
    audio: { noAudio: true },
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    input: { activePointers: 4 },
    scene: [],
  });
}

function stopArena(): void {
  if (arenaGame) {
    arenaGame.destroy(true);
    arenaGame = null;
    // Phaser dọn canvas ở nhịp kế tiếp; xóa ngay để không sót canvas khi đổi màn hình.
    $('arena-host').innerHTML = '';
  }
}

function startArena(weapon: WeaponPayload): void {
  stopArena();
  hideResult();
  hidePvpResult();
  hidePvpStatus();
  show('arena');
  buttonEl('btn-arena-back').style.display = '';
  buttonEl('btn-pvp-leave').style.display = 'none';
  const hooks: ArenaHooks = { onResult: showResult };
  const game = newGame();
  arenaGame = game;
  game.scene.add('arena', ArenaScene, true, { weapon, hooks, level: profileLevel(profile), mapId: selectedMap });
}

function startPvp(start: StartMsg, snap: SnapMsg | null): void {
  stopArena();
  hideResult();
  hidePvpResult();
  hidePvpStatus();
  show('arena');
  buttonEl('btn-arena-back').style.display = 'none';
  buttonEl('btn-pvp-leave').style.display = '';
  pvpAwarded = false;
  // Số đạo cụ thực sự mang vào trận (máy chủ đã kẹp theo giới hạn mỗi trận).
  const mineInit = start.players.find((p) => p.id === session.sessionId);
  myTeam = teamOfSeat(mineInit?.seat ?? 0);
  const carried = normalizeItemCounts(mineInit?.items);
  const data: PvpSceneData = {
    session,
    start,
    snap,
    onLeftItems: (left) => {
      // Chỉ trừ phần đã dùng khỏi túi; đạo cụ không mang theo vẫn còn trong túi.
      const l = normalizeItemCounts(left);
      for (const id of ITEM_IDS) {
        const used = Math.max(0, carried[id] - l[id]);
        profile.items[id] = Math.max(0, profile.items[id] - used);
      }
      saveProfile(profile);
      refreshProfileBar();
    },
  };
  const game = newGame();
  arenaGame = game;
  game.scene.add('pvp', PvpScene, true, data);
}

let pvpAwarded = false;
let myTeam = 0;

function showPvpEnd(e: EndMsg): void {
  const myId = session.sessionId;
  const winnerTeam = e.winnerTeam ?? null;
  const outcome: MatchOutcome =
    winnerTeam === null
      ? e.winnerId === null
        ? 'draw'
        : e.winnerId === myId
          ? 'win'
          : 'lose'
      : winnerTeam === myTeam
        ? 'win'
        : 'lose';
  $('pvp-result-title').textContent = outcome === 'draw' ? 'Hòa!' : outcome === 'win' ? 'Thắng!' : 'Thua!';
  const reason =
    e.reason === 'time' ? 'Hết giờ' : e.reason === 'forfeit' ? 'Có người rời phòng' : 'Hạ hết đối thủ';
  let line = `${reason} · ${e.timeSec.toFixed(1)} giây`;
  if (!pvpAwarded) {
    pvpAwarded = true;
    if (outcome !== 'draw') sfx(outcome);
    const rew = rewardFor(outcome, true);
    const res = addReward(profile, rew);
    line += ` · +${rew.xp} XP, +${rew.coins} xu`;
    if (res.leveledUp) {
      line += ` · LÊN Lv.${res.levelAfter}!`;
      showToast(`Lên cấp ${res.levelAfter}! +2% máu, +1% sát thương mỗi cấp.`);
    }
    refreshProfileBar();
  }
  $('pvp-result-line').textContent = line;
  pvpOverlay.classList.remove('hidden');
}

/* ---------- Online 1v1: phòng, mã, QR, link mời ---------- */

let lobby: LobbyMsg | null = null;
let qrFor = '';

function inviteLink(code: string): string {
  return `${location.origin}${location.pathname}?phong=${code}`;
}

function myPlayer(): LobbyMsg['players'][number] | null {
  return lobby?.players.find((p) => p.id === session.sessionId) ?? null;
}

function setOnlineError(msg: string): void {
  $('online-error').textContent = msg;
}

function handleLobby(l: LobbyMsg): void {
  lobby = l;
  const me = l.players.find((p) => p.id === session.sessionId);
  if (!me) return;
  if (currentScreen === 'draw') return; // đang vẽ thì chỉ cập nhật dữ liệu
  if (l.phase === 'lobby') {
    if (currentScreen === 'arena') {
      stopArena();
      hidePvpResult();
      hidePvpStatus();
    }
    if (currentScreen !== 'room') show('room');
    renderRoom();
  } else {
    if (currentScreen === 'room') renderRoom();
    else if (l.phase === 'ended' && (currentScreen === 'online' || currentScreen === 'lobby')) {
      show('room');
      renderRoom();
    }
  }
}

function onSessionClosed(detail: string): void {
  lobby = null;
  hidePvpResult();
  hidePvpStatus();
  if (currentScreen === 'arena' || currentScreen === 'room') {
    stopArena();
    show('online');
  }
  setOnlineError(detail || 'Mất kết nối với phòng.');
}

const session = new OnlineSession({
  onLobby: handleLobby,
  onStart: (s) => startPvp(s, null),
  onResume: (s, snap) => {
    hidePvpResult();
    startPvp(s, snap);
  },
  onEnd: (e) => {
    if (currentScreen === 'arena') showPvpEnd(e);
  },
  onToast: showToast,
  onDrop: () => {
    if (currentScreen === 'arena') showPvpStatus('Mất kết nối — đang vào lại phòng…');
    else if (currentScreen === 'room') $('room-status').textContent = 'Mất kết nối — đang vào lại phòng…';
  },
  onReconnect: () => {
    hidePvpStatus();
    if (currentScreen === 'room') renderRoom();
  },
  onClosed: onSessionClosed,
});

function getPlayerName(): string {
  const raw = inputEl('inp-name').value.trim().slice(0, 16);
  const name = raw || 'Người chơi';
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    /* bỏ qua */
  }
  inputEl('inp-name').value = name;
  return name;
}

function enterOnline(prefillCode?: string): void {
  setOnlineError('');
  show('online');
  if (prefillCode) inputEl('inp-code').value = prefillCode;
}

async function joinRoom(codeRaw: string): Promise<void> {
  setOnlineError('');
  const code = normalizeCode(codeRaw);
  inputEl('inp-code').value = code;
  if (code.length !== 5) {
    setOnlineError('Mã phòng gồm 5 ký tự (chữ và số).');
    return;
  }
  const btn = buttonEl('btn-join-room');
  btn.disabled = true;
  try {
    await session.joinByCode(code, getPlayerName(), profileLevel(profile), { ...profile.items });
    history.replaceState({}, '', location.pathname);
  } catch (e) {
    setOnlineError(e instanceof Error ? e.message : 'Không vào được phòng.');
  } finally {
    btn.disabled = false;
  }
}

function leaveOnline(): void {
  session.leave();
  lobby = null;
  hidePvpResult();
  hidePvpStatus();
  stopArena();
  setOnlineError('');
  show('online');
}

function paintWeapon(canvas: HTMLCanvasElement, weapon: NetWeapon): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  try {
    const rgba = unpackWeaponRgba(weapon.bytes);
    if (!rgba) return;
    const img = new ImageData(new Uint8ClampedArray(rgba), CANVAS_SIZE, CANVAS_SIZE);
    ctx.putImageData(img, 0, 0);
  } catch {
    /* dữ liệu lỗi thì bỏ qua */
  }
}

function renderRoom(): void {
  if (!lobby) return;
  $('room-code').textContent = lobby.code;
  const link = inviteLink(lobby.code);
  inputEl('room-link').value = link;
  if (qrFor !== link) {
    qrFor = link;
    const qrCanvas = $('room-qr') as HTMLCanvasElement;
    void QRCode.toCanvas(qrCanvas, link, {
      width: 168,
      margin: 1,
      color: { dark: '#0f0b20', light: '#f3ecff' },
    }).catch(() => {
      qrFor = '';
    });
  }

  const host = $('room-players');
  host.innerHTML = '';
  for (const seat of [0, 1, 2, 3]) {
    const p = lobby.players.find((x) => x.seat === seat) ?? null;
    const slot = document.createElement('div');
    slot.className = 'player-slot';
    const teamName = teamOfSeat(seat) === 0 ? 'Đội Xanh' : 'Đội Đỏ';
    if (!p) {
      slot.classList.add('empty');
      slot.innerHTML = `<div class="slot-empty">${teamName} · chỗ trống<br /><span>Người thứ ${seat + 1}. Đủ 2 người (1v1) hoặc 4 người (2v2) là đấu được.</span></div>`;
    } else {
      const isMe = p.id === session.sessionId;
      if (isMe) slot.classList.add('me');
      const head = document.createElement('div');
      head.className = 'slot-head';
      const nm = document.createElement('b');
      nm.textContent = p.name + (isMe ? ' (bạn)' : '');
      const teamTag = document.createElement('span');
      teamTag.className = 'tag ' + (teamOfSeat(seat) === 0 ? 'team0' : 'team1');
      teamTag.textContent = teamName;
      head.appendChild(teamTag);
      head.appendChild(nm);
      const lvTag = document.createElement('span');
      lvTag.className = 'tag lv';
      lvTag.textContent = `Lv.${p.level ?? 1}`;
      head.appendChild(lvTag);
      if (p.id === lobby.hostId) {
        const t = document.createElement('span');
        t.className = 'tag host';
        t.textContent = 'Chủ phòng';
        head.appendChild(t);
      }
      const st = document.createElement('span');
      st.className = 'tag ' + (!p.connected ? 'off' : p.ready ? 'ready' : 'wait');
      st.textContent = !p.connected ? 'Mất kết nối' : p.ready ? 'Sẵn sàng' : 'Chưa sẵn sàng';
      head.appendChild(st);
      slot.appendChild(head);

      const body = document.createElement('div');
      body.className = 'slot-body';
      if (p.weapon) {
        const cv = document.createElement('canvas');
        cv.width = CANVAS_SIZE;
        cv.height = CANVAS_SIZE;
        cv.className = 'weapon-prev';
        body.appendChild(cv);
        paintWeapon(cv, p.weapon);
        const kinfo = KIND_INFO[p.weapon.kind] ?? KIND_INFO.sword;
        const ktag = document.createElement('p');
        ktag.className = 'slot-kind';
        ktag.textContent = `${kinfo.icon} ${kinfo.name} · ${kinfo.role}`;
        slot.appendChild(ktag);
        const stt = document.createElement('p');
        stt.className = 'slot-stats';
        const s = p.weapon.stats;
        stt.textContent = `Tầm ${Math.round(s.range)} · Hồi ${s.cooldown.toFixed(2)}s · ST ${Math.round(s.damage)} · Đẩy ${Math.round(s.knockback)} · Chạy ${Math.round(moveSpeed(s, p.weapon.kind))}`;
        slot.appendChild(body);
        slot.appendChild(stt);
      } else {
        body.innerHTML = '<p class="slot-none">Chưa vẽ vũ khí</p>';
        slot.appendChild(body);
      }
    }
    host.appendChild(slot);
  }

  const me = myPlayer();
  const others = lobby.players.filter((p) => p.id !== session.sessionId);
  const isHost = lobby.hostId === session.sessionId;

  const readyBtn = buttonEl('btn-room-ready');
  readyBtn.disabled = !me?.weapon || lobby.phase !== 'lobby';
  readyBtn.textContent = me?.ready ? 'Hủy sẵn sàng' : 'Sẵn sàng';

  const startBtn = buttonEl('btn-room-start');
  startBtn.style.display = isHost ? '' : 'none';
  const countOk = others.length === 1 || others.length === 3;
  const allReady =
    !!me?.weapon &&
    !!me.ready &&
    others.every((o) => o.connected && !!o.weapon && o.ready);
  const canStart = lobby.phase === 'lobby' && countOk && allReady;
  startBtn.disabled = !canStart;

  let status = '';
  if (lobby.phase === 'ended') status = 'Trận đấu đã kết thúc.';
  else if (others.length === 0) status = 'Đang chờ bạn bè vào phòng… Gửi mã, link hoặc mã QR cho họ. Đấu được 1v1 (2 người) hoặc 2v2 (4 người).';
  else if (others.length === 2) status = 'Có 3 người. Cần thêm 1 người nữa để đấu 2v2.';
  else if (others.some((o) => !o.connected)) status = 'Có người đang mất kết nối, chờ chút…';
  else if (!me?.weapon || others.some((o) => !o.weapon)) status = 'Mỗi người cần vẽ vũ khí trước khi đấu.';
  else if (!me.ready || others.some((o) => !o.ready)) status = 'Mọi người bấm Sẵn sàng để chủ phòng bắt đầu.';
  else status = isHost ? 'Đủ điều kiện! Bấm "Bắt đầu trận".' : 'Đang chờ chủ phòng bắt đầu…';
  $('room-status').textContent = status;
  const carried = carryItems(profile.items);
  $('room-items').textContent =
    `Đạo cụ mang theo (tối đa mỗi trận: Né ${ITEM_INFO.dodge.carry}, Núp ${ITEM_INFO.hide.carry}, Thuốc ${ITEM_INFO.potion.carry}): ` +
    ITEM_IDS.map((id) => `${ITEM_INFO[id].icon} ${ITEM_INFO[id].name} ×${carried[id]}`).join(' · ');
  buttonEl('btn-room-weapon').disabled = lobby.phase !== 'lobby';
  buttonEl('btn-room-weapon').textContent = me?.weapon ? '✎ Đổi vũ khí' : '✎ Vẽ vũ khí';
  renderMapPickers();
}

/* ---------- Chọn bản đồ sân đấu ---------- */

let selectedMap: MapId = 'arena';
try {
  selectedMap = normalizeMapId(localStorage.getItem(MAP_KEY));
} catch {
  selectedMap = 'arena';
}

function setSelectedMap(id: MapId): void {
  selectedMap = normalizeMapId(id);
  try {
    localStorage.setItem(MAP_KEY, selectedMap);
  } catch {
    /* bỏ qua */
  }
  renderMapPickers();
}

function makeMapCard(map: (typeof MAP_LIST)[number], active: boolean, disabled: boolean, onClick: () => void): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'map-card' + (active ? ' active' : '');
  btn.disabled = disabled;
  btn.innerHTML =
    `<span class="map-icon">${map.icon}</span>` +
    `<span class="map-info">` +
    `<b class="map-name">${map.name}</b>` +
    `<span class="map-blurb">${map.blurb}</span>` +
    `<span class="map-tag">${map.obstacles.length ? `🪨 ${map.obstacles.length} vật cản` : '✨ Trống'}${map.bushes.length ? ` · 🌿 ${map.bushes.length} bụi cỏ` : ''}</span>` +
    `</span>`;
  btn.addEventListener('click', onClick);
  return btn;
}

function renderMapPickers(): void {
  const host = document.getElementById('map-picker');
  if (host) {
    host.innerHTML = '';
    for (const m of MAP_LIST) {
      host.appendChild(makeMapCard(m, m.id === selectedMap, false, () => setSelectedMap(m.id)));
    }
  }
  const roomHost = document.getElementById('room-map-picker');
  if (!roomHost) return;
  roomHost.innerHTML = '';
  if (!lobby) return;
  const isHost = lobby.hostId === session.sessionId;
  const locked = !isHost || lobby.phase !== 'lobby';
  const current = normalizeMapId(lobby.mapId);
  for (const m of MAP_LIST) {
    roomHost.appendChild(makeMapCard(m, m.id === current, locked, () => session.setMap(m.id)));
  }
  const note = document.createElement('p');
  note.className = 'hint center map-note';
  note.textContent = isHost
    ? 'Bạn là chủ phòng — chọn sân đấu cho trận này.'
    : 'Chủ phòng chọn sân đấu. Bạn sẽ đấu trên sân này.';
  roomHost.appendChild(note);
}

/* ---------- Trợ giúp, toàn màn hình, chép mã ---------- */

const helpOverlay = $('help-overlay');
$('help-carry').textContent = ITEM_IDS.map((id) => `${ITEM_INFO[id].name} ${ITEM_INFO[id].carry}`).join(' · ');
$('btn-help').addEventListener('click', () => helpOverlay.classList.remove('hidden'));
$('btn-help-close').addEventListener('click', () => helpOverlay.classList.add('hidden'));
helpOverlay.addEventListener('click', (e) => {
  if (e.target === helpOverlay) helpOverlay.classList.add('hidden');
});

const helpCat = $('help-cat');
helpCat.addEventListener('click', () => {
  helpCat.classList.remove('meo');
  void helpCat.offsetWidth;
  helpCat.classList.add('meo');
});

const fsBtn = buttonEl('btn-fullscreen');
if (typeof document.documentElement.requestFullscreen !== 'function') {
  fsBtn.style.display = 'none';
} else {
  fsBtn.addEventListener('click', () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void document.documentElement.requestFullscreen().catch(() => {
        showToast('Trình duyệt không cho bật toàn màn hình.');
      });
    }
  });
  document.addEventListener('fullscreenchange', () => {
    fsBtn.textContent = document.fullscreenElement ? '⤢' : '⛶';
  });
}

$('btn-copy-code').addEventListener('click', async () => {
  if (!lobby) return;
  const btn = buttonEl('btn-copy-code');
  let ok = false;
  try {
    await navigator.clipboard.writeText(lobby.code);
    ok = true;
  } catch {
    ok = false;
  }
  btn.textContent = ok ? 'Đã chép!' : 'Không chép được';
  window.setTimeout(() => {
    btn.textContent = 'Chép mã';
  }, 1600);
});

/* ---------- Nút điều hướng ---------- */

$('btn-start').addEventListener('click', () => enterDraw('offline'));
$('btn-online').addEventListener('click', () => enterOnline());
$('btn-shop').addEventListener('click', () => {
  renderShop();
  show('shop');
});
$('btn-shop-back').addEventListener('click', () => {
  refreshProfileBar();
  show('lobby');
});
$('btn-online-back').addEventListener('click', () => {
  setOnlineError('');
  show('lobby');
});

$('btn-create-room').addEventListener('click', async () => {
  setOnlineError('');
  const btn = buttonEl('btn-create-room');
  btn.disabled = true;
  try {
    await session.createRoom(getPlayerName(), profileLevel(profile), { ...profile.items }, selectedMap);
    history.replaceState({}, '', location.pathname);
  } catch {
    setOnlineError('Không tạo được phòng. Kiểm tra mạng rồi thử lại.');
  } finally {
    btn.disabled = false;
  }
});

inputEl('inp-code').addEventListener('input', () => {
  inputEl('inp-code').value = normalizeCode(inputEl('inp-code').value);
});
inputEl('inp-code').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') void joinRoom(inputEl('inp-code').value);
});
inputEl('inp-name').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  if (normalizeCode(inputEl('inp-code').value).length === 5) void joinRoom(inputEl('inp-code').value);
  else buttonEl('btn-create-room').click();
});
$('btn-join-room').addEventListener('click', () => void joinRoom(inputEl('inp-code').value));

$('btn-draw-back').addEventListener('click', () => {
  if (drawMode === 'online') {
    show('room');
    renderRoom();
  } else {
    show('lobby');
  }
});

$('btn-fight').addEventListener('click', () => {
  const weapon = editor.exportWeapon();
  if (!weapon) return;
  saveWeaponLocally();
  if (drawMode === 'online') {
    const ctx = (weapon.canvas as HTMLCanvasElement).getContext('2d');
    if (!ctx) return;
    const data = ctx.getImageData(0, 0, CANVAS_SIZE, CANVAS_SIZE).data;
    const packed = packWeaponRgba(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    if (!packed) {
      showToast('Vũ khí quá nhiều chi tiết lộn xộn, hãy vẽ gọn hơn.');
      return;
    }
    session.sendWeapon(packed, weapon.kind);
    show('room');
    renderRoom();
    return;
  }
  startArena(weapon);
});

$('btn-arena-back').addEventListener('click', () => {
  stopArena();
  hideResult();
  show('draw');
  editor.emit();
});
$('btn-rewrite').addEventListener('click', () => {
  hideResult();
  stopArena();
  show('draw');
  editor.emit();
});
$('btn-again').addEventListener('click', () => {
  hideResult();
  arenaGame?.events.emit('arena:restart');
});

$('btn-room-back').addEventListener('click', leaveOnline);
$('btn-pvp-leave').addEventListener('click', leaveOnline);
$('btn-pvp-again').addEventListener('click', () => {
  hidePvpResult();
  session.again(true);
});
$('btn-pvp-lobby').addEventListener('click', () => {
  hidePvpResult();
  session.again(false);
});

$('btn-room-weapon').addEventListener('click', () =>
  enterDraw('online', myPlayer()?.weapon?.kind ?? selectedKind),
);
$('btn-room-ready').addEventListener('click', () => {
  const me = myPlayer();
  if (!me?.weapon) return;
  session.setReady(!me.ready);
});
$('btn-room-start').addEventListener('click', () => session.startMatch());

$('btn-room-copy').addEventListener('click', async () => {
  if (!lobby) return;
  const btn = buttonEl('btn-room-copy');
  const link = inviteLink(lobby.code);
  let ok = false;
  try {
    await navigator.clipboard.writeText(link);
    ok = true;
  } catch {
    const inp = inputEl('room-link');
    inp.select();
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
  }
  btn.textContent = ok ? 'Đã chép!' : 'Không chép được';
  window.setTimeout(() => {
    btn.textContent = 'Chép link mời';
  }, 1600);
});

/* ---------- Chọn loại vũ khí ---------- */

let selectedKind: WeaponKind = 'sword';

try {
  selectedKind = normalizeKind(localStorage.getItem(KIND_KEY));
} catch {
  selectedKind = 'sword';
}

function setSelectedKind(kind: WeaponKind): void {
  selectedKind = kind;
  try {
    localStorage.setItem(KIND_KEY, kind);
  } catch {
    /* bỏ qua */
  }
  renderKindPicker();
}

function renderKindPicker(): void {
  const picker = $('kind-picker');
  picker.innerHTML = '';
  for (const kind of WEAPON_KINDS) {
    const info = KIND_INFO[kind];
    const btn = document.createElement('button');
    btn.className = 'kind-card' + (kind === selectedKind ? ' active' : '');
    btn.dataset.kind = kind;
    btn.innerHTML = `<span class="ico">${info.icon}</span><b>${info.role}</b><span class="role">${info.name}</span>`;
    btn.addEventListener('click', () => setSelectedKind(kind));
    picker.appendChild(btn);
  }
  const info = KIND_INFO[selectedKind];
  const detail = $('kind-detail');
  detail.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'kd-head';
  head.innerHTML = `<b>${info.icon} ${info.name} — vũ khí: ${info.role.toLowerCase()}</b><span>${info.blurb} · Nội tại: ${info.passive}</span>`;
  detail.appendChild(head);
  const skills = document.createElement('div');
  skills.className = 'kd-skills';
  for (const def of skillKit(selectedKind)) {
    const cell = document.createElement('div');
    cell.className = 'kd-skill' + (def.ult ? ' ult' : '');
    cell.innerHTML = `<span class="k">${def.key1} · ${def.ult ? 'Chiêu cuối' : 'Chiêu'}</span><span class="n">${def.name}</span><span class="d">${skillDesc(def)}</span>`;
    skills.appendChild(cell);
  }
  detail.appendChild(skills);
}

renderKindPicker();
renderMapPickers();
editor.setKind(selectedKind);
refreshProfileBar();

/* ---------- Khởi động: nạp bản vẽ, tên, link mời ---------- */

onState(editor.state());
try {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) {
    void editor.loadDataURL(saved).then((ok) => {
      if (!ok) onState(editor.state());
    });
  }
} catch {
  /* bỏ qua */
}

let savedName = '';
try {
  savedName = localStorage.getItem(NAME_KEY) ?? '';
} catch {
  savedName = '';
}
inputEl('inp-name').value = savedName;

const params = new URLSearchParams(location.search);
const invite = normalizeCode(params.get('phong') ?? '');
if (invite) {
  enterOnline(invite);
  if (savedName) {
    void joinRoom(invite);
  } else {
    setOnlineError('Nhập tên của bạn rồi bấm Vào phòng (mã phòng đã điền sẵn).');
  }
} else {
  // Nếu vừa tải lại trang giữa lúc chơi, thử vào lại phòng cũ trong thời gian giữ ghế.
  void session.resumeSaved();
}
