import Phaser from 'phaser';
import QRCode from 'qrcode';
import './game/adventure';
import {
  BASE_STATS,
  CANVAS_SIZE,
  INK_EFFECT_INFO,
  KIND_INFO,
  WEAPON_KINDS,
  moveSpeed,
  normalizeInkEffect,
  normalizeKind,
  skillEffectOf,
  skillKit,
  weaponStats,
  type InkEffect,
  type SkillDef,
  type WeaponKind,
} from '../../shared/weapon';
import {
  ENCHANT_COST,
  ENCHANT_INFO,
  applyEnchant,
  carryItems,
  enchantLabel,
  enchantShort,
  enchantTier,
  ITEM_IDS,
  ITEM_INFO,
  MAX_ITEM_STACK,
  levelFromXp,
  normalizeEnchant,
  normalizeItemCounts,
  rewardFor,
  rollEnchant,
  type MatchOutcome,
} from '../../shared/items';
import {
  addReward,
  buyItem,
  loadProfile,
  profileLevel,
  saveProfile,
  type Profile,
} from './profile';
import {
  normalizeCode,
  packWeaponRgba,
  teamOfSeat,
  unpackWeaponRgba,
  type EndMsg,
  type GameMode,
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
import { captureFlySource, type FlySource } from './game/weaponFly';
import { OnlineSession } from './net/online';
import {
  buyItemOnServer,
  claimCoinsOnServer,
  fetchRank,
  fetchServerProfile,
  forgeOnServer,
  loadToken,
  offlineRewardOnServer,
  type RankRow,
} from './net/profileApi';
import { DrawEditor, type DrawState } from './ui/drawEditor';
import { setMusic, sfx } from './game/sound';
import { renderQuests, takeClaimable, trackQuest } from './quests';
import { hasReplay, ReplayScene } from './game/replay';
import { LocalDuelScene } from './game/LocalDuelScene';
import { HERO_COLORS, getHeroColorId, getHeroTint, setHeroColorId } from './game/customize';

const STORAGE_KEY = 'sd4n_weapon_v1';
const EFFECT_KEY = 'sd4n_effect_v1';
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
  if (name !== currentScreen) sfx('whoosh');
  currentScreen = name;
  for (const s of ALL_SCREENS) {
    $(`screen-${s}`).classList.toggle('active', s === name);
  }
  // Chỉ bắt xoay ngang khi vào trận; các màn hình menu chơi được cả chiều dọc.
  document.body.classList.toggle('in-battle', name === 'arena');
  if (name !== 'arena') {
    hidePvpStatus();
    // Mọi màn hình ngoài sân đấu dùng nhạc sảnh; sân đấu tự đổi nhạc khi vào trận.
    setMusic('lobby');
  }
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
/** true khi hồ sơ đang lấy từ máy chủ (máy chủ giữ tiến trình và tự kiểm tra). */
let serverProfile = false;

/** Chép hồ sơ máy chủ trả về vào hồ sơ đang dùng và lưu tạm trên máy. */
function applyServerProfile(next: Profile): void {
  profile.xp = next.xp;
  profile.coins = next.coins;
  profile.items = { ...next.items };
  profile.enchant = next.enchant ? { ...next.enchant } : null;
  profile.rp = next.rp ?? 0;
  profile.name = next.name ?? '';
  saveProfile(profile);
}

/** Đồng bộ hồ sơ với máy chủ. Không gọi được thì chạy tiếp bằng hồ sơ trên máy. */
async function syncProfileFromServer(): Promise<boolean> {
  try {
    applyServerProfile(await fetchServerProfile());
    serverProfile = true;
    refreshProfileBar();
    if (currentScreen === 'shop') renderShop();
    return true;
  } catch {
    serverProfile = false;
    return false;
  }
}

async function ensureServerProfile(): Promise<void> {
  if (serverProfile) return;
  await syncProfileFromServer();
}

function refreshProfileBar(): void {
  const lv = levelFromXp(profile.xp);
  const bar = $('profile-bar');
  bar.innerHTML =
    `<span class="lv">Lv.${lv.level}</span>` +
    `<span>${lv.level >= 10 ? 'Cấp tối đa' : `${lv.into}/${lv.need} XP`}</span>` +
    `<b>${profile.coins} xu</b>` +
    `<span>🏆 ${profile.rp ?? 0} RP</span>` +
    `<span>${ITEM_IDS.map((id) => `${ITEM_INFO[id].icon} ${profile.items[id]}`).join(' · ')}</span>`;
}

/** Xu thưởng nhiệm vụ hằng ngày: tự nhận nhiệm vụ nào đã xong. */
function refreshQuests(): void {
  const el = document.getElementById('daily-quests');
  if (el) renderQuests(el);
  const { coins } = takeClaimable();
  if (coins <= 0) return;
  profile.coins += coins;
  saveProfile(profile);
  refreshProfileBar();
  showToast(`Nhiệm vụ xong! +${coins} xu`);
  if (serverProfile) {
    void claimCoinsOnServer(coins)
      .then((next) => {
        applyServerProfile(next);
        refreshProfileBar();
      })
      .catch(() => {
        /* máy chủ lỗi: giữ phần thưởng tạm trên máy */
      });
  }
  if (el) renderQuests(el);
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
    buy.addEventListener('click', async () => {
      if (buy.disabled) return;
      buy.disabled = true;
      if (serverProfile) {
        // Hồ sơ trên máy chủ: máy chủ tự kiểm tra xu và túi rồi trả hồ sơ mới.
        try {
          applyServerProfile(await buyItemOnServer(id));
        } catch (e) {
          const code = e instanceof Error ? e.message : '';
          if (code !== 'not_enough' && code !== 'max_stack' && code !== 'bad_item') {
            showToast('Không kết nối được máy chủ, thử lại.');
          }
          renderShop();
          return;
        }
      } else if (!buyItem(profile, id)) {
        renderShop();
        return;
      }
      // Giữ nút lại một nhịp để thấy nó nhún rồi nhả ra trước khi vẽ lại lưới.
      buy.disabled = true;
      buy.textContent = 'Đã mua ✓';
      showToast(`Đã mua ${info.fullName}.`);
      refreshProfileBar();
      window.setTimeout(renderShop, 190);
    });
    card.append(ic, h, owned, keyTag, desc, buy);
    grid.appendChild(card);
  }

  // Rèn phù phép ngẫu nhiên cho vũ khí
  const ecard = document.createElement('div');
  ecard.className = 'item-card enchant';
  const eic = document.createElement('div');
  eic.className = 'ic';
  eic.textContent = '✨';
  const eh = document.createElement('h3');
  eh.textContent = 'Rèn phù phép';
  const ecur = document.createElement('div');
  ecur.className = 'owned';
  ecur.textContent = `Đang gắn: ${enchantLabel(profile.enchant)}`;
  const etag = document.createElement('div');
  etag.className = 'key-tag';
  etag.textContent = 'Tốn xu, ra ngẫu nhiên 1 dòng phù phép (+3..10%), dùng cả offline và online.';
  const edesc = document.createElement('div');
  edesc.className = 'desc';
  edesc.textContent =
    '60% Thường (+3–4%), 30% Hiếm (+5–7%), 10% Cực phẩm (+8–10%). Rèn lại sẽ thay dòng cũ. ' +
    'Chỉ số phù hợp với mọi loại vũ khí, máy chủ tự cộng lại khi đấu online.';
  const ebtn = document.createElement('button');
  ebtn.className = 'btn primary';
  ebtn.textContent = `Rèn · ${ENCHANT_COST} xu`;
  ebtn.disabled = profile.coins < ENCHANT_COST;
  ebtn.addEventListener('click', () => startForge(ebtn, ecard, ecur));
  ecard.append(eic, eh, ecur, etag, edesc, ebtn);
  grid.appendChild(ecard);

  // Đổi màu áo nhân vật
  const ccard = document.createElement('div');
  ccard.className = 'item-card';
  const cich = document.createElement('div');
  cich.className = 'ic';
  cich.textContent = '🎨';
  const ch = document.createElement('h3');
  ch.textContent = 'Màu áo';
  const cdesc = document.createElement('div');
  cdesc.className = 'desc';
  cdesc.textContent = 'Chọn màu áo cho nhân vật. Miễn phí, áp dụng cho sân offline lẫn Đánh quái.';
  const crow = document.createElement('div');
  crow.className = 'brush-row';
  const curColor = getHeroColorId();
  for (const c of HERO_COLORS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (c.id === curColor ? ' active' : '');
    b.textContent = c.name;
    b.style.borderColor = c.swatch;
    b.addEventListener('click', () => {
      setHeroColorId(c.id);
      showToast(`Đã đổi màu áo: ${c.name}`);
      renderShop();
    });
    crow.appendChild(b);
  }
  ccard.append(cich, ch, cdesc, crow);
  grid.appendChild(ccard);

  // Bảng xếp hạng online
  const rcard = document.createElement('div');
  rcard.className = 'item-card';
  const ric = document.createElement('div');
  ric.className = 'ic';
  ric.textContent = '🏆';
  const rh = document.createElement('h3');
  rh.textContent = 'Xếp hạng online';
  const rline = document.createElement('div');
  rline.className = 'owned';
  rline.textContent = `Điểm của bạn: ${profile.rp ?? 0} RP`;
  const rlist = document.createElement('div');
  rlist.className = 'desc';
  rlist.textContent = 'Đang tải bảng xếp hạng…';
  const rnote = document.createElement('div');
  rnote.className = 'key-tag';
  rnote.textContent = 'Thắng online +25 RP · hòa +10 RP · thua -10 RP (không âm).';
  rcard.append(ric, rh, rline, rlist, rnote);
  grid.appendChild(rcard);
  void fillRankList(rlist, rcard);
}

/** Điền top 10 người chơi có điểm cao nhất từ máy chủ. */
async function fillRankList(el: HTMLElement, card: HTMLElement): Promise<void> {
  let top: RankRow[] = [];
  try {
    top = await fetchRank();
  } catch {
    el.textContent = 'Không lấy được bảng xếp hạng (máy chủ không phản hồi).';
    return;
  }
  if (!card.isConnected) return;
  el.textContent =
    top.length === 0
      ? 'Chưa ai có điểm. Hãy thắng một trận online để lên bảng.'
      : top.map((r, i) => `${i + 1}. ${r.name} · ${r.rp} RP · Lv.${r.level}`).join('\n');
  el.style.whiteSpace = 'pre-line';
}

// Bấm rèn: trừ xu và quay kết quả ngay, nhưng giữ kín một nhịp rồi mới lộ.
const FORGE_SUSPENSE_MS = 520;
let forgeBusy = false;
let forgeTimer = 0;

async function startForge(btn: HTMLButtonElement, card: HTMLElement, line: HTMLElement): Promise<void> {
  if (forgeBusy || profile.coins < ENCHANT_COST) return;
  forgeBusy = true;
  btn.disabled = true;
  btn.textContent = 'Đang rèn…';
  line.textContent = 'Đang gõ búa…';
  card.classList.add('forging');
  sfx('forge');

  if (serverProfile) {
    // Hồ sơ trên máy chủ: máy chủ tự trừ xu và quay kết quả.
    try {
      applyServerProfile(await forgeOnServer());
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      if (code !== 'not_enough') showToast('Không kết nối được máy chủ, thử lại.');
      forgeBusy = false;
      renderShop();
      return;
    }
  } else {
    const rolled = rollEnchant();
    profile.coins -= ENCHANT_COST;
    profile.enchant = rolled;
    saveProfile(profile);
  }
  refreshProfileBar();
  const rolled = profile.enchant;
  if (!rolled) {
    forgeBusy = false;
    renderShop();
    return;
  }

  trackQuest('forge');
  refreshQuests();
  window.clearTimeout(forgeTimer);
  forgeTimer = window.setTimeout(() => {
    forgeBusy = false;
    const tier = enchantTier(rolled.value);
    renderShop();
    const fresh = document.querySelector<HTMLElement>('.item-card.enchant');
    if (fresh) {
      fresh.classList.add('revealed');
      if (tier === 'Hiếm') fresh.classList.add('tier-rare');
      else if (tier === 'Cực phẩm') fresh.classList.add('tier-epic');
      fresh.querySelector('.owned')?.classList.add('fresh');
    }
    // Cực phẩm đã có tiếng trầm riêng trong forgeEpic nên không phát thêm boom.
    sfx(tier === 'Cực phẩm' ? 'forgeEpic' : tier === 'Hiếm' ? 'forgeRare' : 'forgeCommon');
    showToast(`Rèn xong: ${ENCHANT_INFO[rolled.stat].icon} ${enchantLabel(rolled)}`);
    onState(editor.state());
  }, FORGE_SUSPENSE_MS);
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
  $('draw-enchant').textContent = profile.enchant
    ? `Phù phép: ${enchantLabel(profile.enchant)}`
    : 'Phù phép: chưa có — rèn ở Cửa hàng.';
  fightBtn.disabled = !s.valid;
}

editor.onChange = onState;

/* ---------- Công cụ vẽ ---------- */

/** Bảng màu 96 ô, xếp theo hàng: xám, gỗ-da, kim loại-vàng, đỏ-cam, hồng, vàng-chanh, lục, lam ngọc, lam, tím, hồng tím-neon, đất-rêu. */
const PALETTE_COLORS = [
  '#0d0a1c', '#1b1630', '#2c2640', '#4b4366', '#6f658f', '#9a91b8', '#cfd8ea', '#f4f7ff',
  '#3b2415', '#5c3a21', '#6b4529', '#8f5e34', '#b88245', '#d9a066', '#f0c9a0', '#ffe3c4',
  '#3a3f55', '#5d6488', '#7d879e', '#9aa6c4', '#b8c2da', '#e8b45a', '#f0c45c', '#fff0a8',
  '#5a1620', '#8c1d40', '#a83232', '#d63c3c', '#e2574c', '#f08a3c', '#ff6b35', '#ffb36b',
  '#7a2048', '#b02a5b', '#e83e6d', '#ff4d6d', '#ff8fab', '#ffb3c6', '#ffc9d8', '#ffd9e6',
  '#6b5a10', '#a8871c', '#d4a017', '#ffd166', '#ffe45e', '#fff3a0', '#d4f28a', '#9be870',
  '#123a24', '#1f5c33', '#2f8f4f', '#3fae5a', '#5fd06a', '#4de08a', '#8fffb0', '#c8ffd8',
  '#0f3a40', '#1f6f75', '#1f8a8a', '#2aa8a0', '#3ec6b3', '#3ad6e0', '#9ff0e4', '#c9fbff',
  '#12224a', '#1b3f7a', '#2f6fb0', '#4f9de0', '#6fb8ff', '#8fc4f0', '#cbe9ff', '#e6f4ff',
  '#24164a', '#3b2a8c', '#5a4fcf', '#7b6cf6', '#9b6be0', '#b388ff', '#c9a7ff', '#e0c3ff',
  '#5a1060', '#9c2bb0', '#d43cc4', '#f06fd0', '#ff9de2', '#ff5ad9', '#bfffa0', '#7df9ff',
  '#2a2a1a', '#4a5d23', '#6b8e23', '#8fbf4a', '#c2b280', '#a07050', '#c98a6b', '#f2d0b3',
];

const palette = $('palette');
const recentHost = $('recent-colors');
const hexInput = $('hex-input') as HTMLInputElement;
const eraserBtn = $('btn-eraser');

function setActiveSwatch(css: string): void {
  palette.querySelectorAll<HTMLButtonElement>('.swatch').forEach((b) => {
    b.classList.toggle('active', b.dataset.color === css.toLowerCase());
  });
  hexInput.value = css.toLowerCase();
  editor.color = css.toLowerCase();
  editor.eraser = false;
  eraserBtn.classList.remove('active');
}

PALETTE_COLORS.forEach((css, i) => {
  const btn = document.createElement('button');
  btn.className = `swatch${css === '#cfd8ea' ? ' active' : ''}`;
  btn.dataset.color = css;
  btn.style.setProperty('--c', css);
  btn.title = css;
  btn.addEventListener('click', () => setActiveSwatch(css));
  palette.appendChild(btn);
});
$('swatch-count').textContent = String(PALETTE_COLORS.length);

editor.onColorChange = (css) => {
  hexInput.value = css;
  setActiveSwatch(css);
};

editor.onRecentChange = (colors) => {
  recentHost.innerHTML = '';
  for (const css of colors) {
    const btn = document.createElement('button');
    btn.className = 'swatch small';
    btn.style.setProperty('--c', css);
    btn.title = css;
    btn.addEventListener('click', () => setActiveSwatch(css));
    recentHost.appendChild(btn);
  }
};

hexInput.addEventListener('change', () => {
  const v = hexInput.value.trim();
  const css = v.startsWith('#') ? v : `#${v}`;
  if (/^#[0-9a-fA-F]{6}$/.test(css)) setActiveSwatch(css);
  else hexInput.value = editor.color;
});

const wheel = $('color-wheel') as HTMLCanvasElement;
const wctx = wheel.getContext('2d')!;
const wr = 58;
for (let y = 0; y < 128; y++) {
  for (let x = 0; x < 128; x++) {
    const dx = x - 64, dy = y - 64;
    const d = Math.hypot(dx, dy);
    if (d > wr) continue;
    const h = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
    const l = 0.25 + (1 - Math.min(1, d / wr)) * 0.68;
    const c = (1 - Math.abs(2 * l - 1)) * 0.9;
    const xx = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) [r, g, b] = [c, xx, 0];
    else if (h < 120) [r, g, b] = [xx, c, 0];
    else if (h < 180) [r, g, b] = [0, c, xx];
    else if (h < 240) [r, g, b] = [0, xx, c];
    else if (h < 300) [r, g, b] = [xx, 0, c];
    else [r, g, b] = [c, 0, xx];
    wctx.fillStyle = `rgb(${Math.round((r + m) * 255)},${Math.round((g + m) * 255)},${Math.round((b + m) * 255)})`;
    wctx.fillRect(x, y, 1, 1);
  }
}

let wheelPicking = false;
function pickWheel(e: PointerEvent): void {
  const rect = wheel.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * 128 - 64;
  const y = ((e.clientY - rect.top) / rect.height) * 128 - 64;
  if (Math.hypot(x, y) > wr) return;
  const d = wctx.getImageData(Math.round(x + 64), Math.round(y + 64), 1, 1).data;
  setActiveSwatch(`#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`);
}
wheel.addEventListener('pointerdown', (e) => { wheelPicking = true; wheel.setPointerCapture(e.pointerId); pickWheel(e); });
wheel.addEventListener('pointermove', (e) => { if (wheelPicking) pickWheel(e); });
wheel.addEventListener('pointerup', () => { wheelPicking = false; });

document.querySelectorAll<HTMLButtonElement>('.chip[data-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.chip[data-mode]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    editor.mode = btn.dataset.mode as typeof editor.mode;
  });
});
editor.onModeChange = (mode) => {
  document.querySelectorAll<HTMLButtonElement>('.chip[data-mode]').forEach((b) => {
    b.classList.toggle('active', b.dataset.mode === mode);
  });
};

document.querySelectorAll<HTMLButtonElement>('.chip[data-size]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.chip[data-size]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    editor.size = Number(btn.dataset.size) || 4;
  });
});

function setInkEffect(effect: InkEffect): void {
  editor.effect = normalizeInkEffect(effect);
  document.querySelectorAll<HTMLButtonElement>('.chip[data-effect]').forEach((b) => {
    b.classList.toggle('active', b.dataset.effect === editor.effect);
  });
  editor.emit();
}

document.querySelectorAll<HTMLButtonElement>('.chip[data-effect]').forEach((btn) => {
  btn.addEventListener('click', () => setInkEffect(normalizeInkEffect(btn.dataset.effect)));
});

eraserBtn.addEventListener('click', () => {
  editor.eraser = !editor.eraser;
  eraserBtn.classList.toggle('active', editor.eraser);
});

$('btn-mirror').addEventListener('click', (e) => {
  editor.mirror = !editor.mirror;
  (e.currentTarget as HTMLElement).classList.toggle('active', editor.mirror);
});
$('btn-undo').addEventListener('click', () => editor.undo());
$('btn-redo').addEventListener('click', () => editor.redo());
$('btn-clear').addEventListener('click', () => editor.clearAll());
$('btn-sample').addEventListener('click', () => editor.loadSample());
const zoomLabel = $('zoom-label');
const setZoom = (z: number): void => {
  editor.setZoom(z);
  zoomLabel.textContent = `${Math.round(editor.getZoom() * 100)}%`;
};
$('btn-zoom-in').addEventListener('click', () => setZoom(editor.getZoom() + 0.5));
$('btn-zoom-out').addEventListener('click', () => setZoom(editor.getZoom() - 0.5));

function skillDesc(def: SkillDef, kind?: WeaponKind): string {
  if (def.ult && !(kind === 'mage' && def.id === 'rain')) {
    return 'Chiêu cuối: hồi 22 giây, hiệu ứng lớn, sát thương mạnh.';
  }
  if (def.id === 'swing') return 'Quét hình quạt trước mặt.';
  if (def.id === 'thrust') return 'Đâm thẳng tầm xa, vùng hẹp.';
  if (kind === 'mage' && def.id === 'dash') return 'Dịch chuyển tức thì về phía đang nhắm.';
  if (kind === 'mage' && def.id === 'spin') return 'Vòng băng giá quanh người, làm chậm đối thủ.';
  if (def.id === 'dash') return def.backward ? 'Lộn lùi về sau để né đòn.' : 'Lao tới, gây sát thương dọc đường.';
  if (def.id === 'spin') return 'Xoáy vòng quanh người.';
  if (def.id === 'slam') return 'Đập đất, sát thương và đẩy lùi quanh người.';
  if (def.id === 'shot') {
    if (kind === 'mage') return 'Cầu lửa bay xa và xuyên qua đối thủ.';
    return def.pierce ? 'Bắn tên khổng lồ xuyên qua đối thủ.' : 'Bắn tên bay thẳng tới đối thủ.';
  }
  if (def.id === 'rain' && kind === 'mage') return 'Gọi sao rơi xuống chỗ đối thủ.';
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
    s.textContent = `${def.name} — ${skillDesc(def, kind)}`;
    row.append(k, s);
    host.appendChild(row);
  }
}

function enterDraw(mode: DrawMode, kind?: WeaponKind): void {
  drawMode = mode;
  const k = kind ?? selectedKind;
  if (mode === 'offline' && k !== selectedKind) setSelectedKind(k);
  editor.setZoom(1);
  zoomLabel.textContent = '100%';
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
    localStorage.setItem(EFFECT_KEY, editor.effect);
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
  cancelRewardFx();
  offlineOverlay.classList.add('hidden');
}
function hidePvpResult(): void {
  cancelRewardFx();
  pvpOverlay.classList.add('hidden');
}
function hidePvpStatus(): void {
  pvpStatus.classList.add('hidden');
}
function showPvpStatus(text: string): void {
  $('pvp-status-line').textContent = text;
  pvpStatus.classList.remove('hidden');
}

/* ---------- Bảng kết quả: hiện thắng/thua trước, khựng một nhịp rồi đếm XP/xu ---------- */

const REDUCE_MOTION =
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Thời gian khựng giữa lúc hiện kết quả và lúc bắt đầu đếm thưởng (giây). */
const RESULT_PAUSE_MS = 460;
const REWARD_COUNT_MS = 640;

interface RewardView {
  xp?: number;
  coins?: number;
  leveledUp?: boolean;
  levelAfter?: number;
}

let rewardRaf = 0;
const rewardTimers: number[] = [];

function cancelRewardFx(): void {
  if (rewardRaf) cancelAnimationFrame(rewardRaf);
  rewardRaf = 0;
  for (const id of rewardTimers.splice(0)) window.clearTimeout(id);
}

/**
 * Thẻ kết quả vào từ phía ngược cú đẩy hạ gục rồi trượt theo đúng hướng cú đẩy.
 * Không có hướng (hết giờ, xin thua, hòa) thì dùng hiệu ứng bật lên mặc định.
 */
function setResultSlide(el: HTMLElement, dir: { x: number; y: number } | null): void {
  const len = dir ? Math.hypot(dir.x, dir.y) : 0;
  if (!dir || len < 0.05) {
    el.classList.remove('slide-dir');
    el.style.removeProperty('--slide-x');
    el.style.removeProperty('--slide-y');
    return;
  }
  el.style.setProperty('--slide-x', `${((-dir.x / len) * 72).toFixed(1)}px`);
  el.style.setProperty('--slide-y', `${((-dir.y / len) * 52).toFixed(1)}px`);
  el.classList.add('slide-dir');
}

/** Punch-zoom ngắn cho phần tử giao diện ở khoảnh khắc lớn (ví dụ lên cấp). */
function punchZoomEl(el: HTMLElement): void {
  if (REDUCE_MOTION) return;
  el.classList.remove('punch-zoom');
  void el.offsetWidth; // ép trình duyệt tính lại để chạy lại hiệu ứng
  el.classList.add('punch-zoom');
  window.setTimeout(() => el.classList.remove('punch-zoom'), 420);
}

function finishRewardFx(el: HTMLElement, r: RewardView): void {
  if (r.xp === undefined || r.coins === undefined) return;
  el.textContent = `+${r.xp} XP · +${r.coins} xu`;
  if (!r.leveledUp) return;
  const badge = document.createElement('span');
  badge.className = 'lvl-up';
  badge.textContent = `LÊN Lv.${r.levelAfter}!`;
  el.appendChild(badge);
  punchZoomEl(el);
  sfx('levelup');
  showToast(`Lên cấp ${r.levelAfter}! +2% máu, +1% sát thương mỗi cấp.`);
}

function playRewardFx(el: HTMLElement, r: RewardView): void {
  cancelRewardFx();
  el.textContent = '';
  if (r.xp === undefined || r.coins === undefined) return;
  if (REDUCE_MOTION) {
    finishRewardFx(el, r);
    return;
  }
  // Khựng lại một nhịp cho tiêu đề kịp đập vào mắt, rồi mới đếm số thưởng.
  rewardTimers.push(
    window.setTimeout(() => {
      sfx('count');
      const start = performance.now();
      let lastTick = start;
      const step = (now: number): void => {
        const t = Math.min(1, (now - start) / REWARD_COUNT_MS);
        const k = 1 - Math.pow(1 - t, 3);
        el.textContent = `+${Math.round(r.xp! * k)} XP · +${Math.round(r.coins! * k)} xu`;
        if (t < 1) {
          if (now - lastTick >= 80) {
            lastTick = now;
            sfx('count');
          }
          rewardRaf = requestAnimationFrame(step);
        } else {
          rewardRaf = 0;
          finishRewardFx(el, r);
        }
      };
      rewardRaf = requestAnimationFrame(step);
    }, RESULT_PAUSE_MS),
  );
}

function showResult(r: ArenaResult): void {
  sfx('win');
  $('result-line').textContent = `Thời gian ${r.timeSec.toFixed(1)} giây · ${r.hits} đòn · ${r.damage} sát thương`;
  setResultSlide(offlineOverlay, { x: r.dirX, y: r.dirY });
  offlineOverlay.classList.remove('hidden');
  void grantOfflineReward();
}

/** Cộng thưởng trận offline: máy chủ tính khi có hồ sơ máy chủ, không thì cộng trên máy. */
async function grantOfflineReward(target?: HTMLElement): Promise<void> {
  const el = target ?? $('result-reward');
  if (serverProfile) {
    try {
      const res = await offlineRewardOnServer('win');
      applyServerProfile(res.profile);
      refreshProfileBar();
      playRewardFx(el, { xp: res.reward.xp, coins: res.reward.coins, leveledUp: res.leveledUp, levelAfter: res.levelAfter });
      trackQuest('offlineWin');
      refreshQuests();
      return;
    } catch {
      /* mất kết nối giữa chừng: cộng tạm trên máy */
    }
  }
  const rew = rewardFor('win', false);
  const res = addReward(profile, rew);
  refreshProfileBar();
  playRewardFx(el, { xp: rew.xp, coins: rew.coins, leveledUp: res.leveledUp, levelAfter: res.levelAfter });
  trackQuest('offlineWin');
  refreshQuests();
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

function startArena(weapon: WeaponPayload, from?: FlySource | null): void {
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
  const boosted: WeaponPayload = { ...weapon, stats: applyEnchant(weapon.stats, profile.enchant) };
  const flyFrom = REDUCE_MOTION ? null : from ?? null;
  game.scene.add('arena', ArenaScene, true, {
    weapon: boosted,
    hooks,
    level: profileLevel(profile),
    mapId: selectedMap,
    flyFrom,
  });
}

function startPvp(start: StartMsg, snap: SnapMsg | null): void {
  // Chụp vị trí thẻ vũ khí của bạn trong sảnh chờ trước khi ẩn sảnh.
  const flyFrom = REDUCE_MOTION ? null : captureFlySource('.player-slot.me .weapon-prev');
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
  myTeam = teamOfSeat(mineInit?.seat ?? 0, start.mode ?? 'team');
  const carried = normalizeItemCounts(mineInit?.items);
  const data: PvpSceneData = {
    session,
    start,
    snap,
    flyFrom,
    onLeftItems: (left) => {
      // Hồ sơ trên máy chủ: máy chủ tự trừ đạo cụ đã dùng khi hết trận.
      if (serverProfile) return;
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
  const title = $('pvp-result-title');
  title.textContent = outcome === 'draw' ? 'Hòa!' : outcome === 'win' ? 'Thắng!' : 'Thua!';
  title.className = `res-${outcome}`;
  const reason =
    e.reason === 'time' ? 'Hết giờ' : e.reason === 'forfeit' ? 'Có người rời phòng' : 'Hạ hết đối thủ';
  let line = `${reason} · ${e.timeSec.toFixed(1)} giây`;
  let reward: RewardView = {};
  if (!pvpAwarded) {
    pvpAwarded = true;
    if (e.reward && e.profile) {
      // Máy chủ đã tự cộng thưởng và trừ đạo cụ đã dùng; chỉ hiện số và cập nhật hồ sơ.
      const before = levelFromXp(profile.xp).level;
      applyServerProfile(e.profile);
      const after = levelFromXp(profile.xp).level;
      serverProfile = true;
      reward = { xp: e.reward.xp, coins: e.reward.coins, leveledUp: !!e.leveledUp || after > before, levelAfter: after };
    } else {
      const rew = rewardFor(outcome, true);
      const res = addReward(profile, rew);
      reward = { xp: rew.xp, coins: rew.coins, leveledUp: res.leveledUp, levelAfter: res.levelAfter };
    }
    refreshProfileBar();
    if (outcome === 'win') {
      trackQuest('onlineWin');
      refreshQuests();
    }
  }
  $('pvp-result-line').textContent = line;
  setResultSlide(
    pvpOverlay,
    e.koDirX !== undefined && e.koDirY !== undefined ? { x: e.koDirX, y: e.koDirY } : null,
  );
  pvpOverlay.classList.remove('hidden');
  // Tiếng thắng/thua phát ngay khi tiêu đề hiện ra; thưởng đếm sau đó một nhịp.
  if (outcome !== 'draw') sfx(outcome);
  playRewardFx($('pvp-result-reward'), reward);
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
    await ensureServerProfile();
    await session.joinByCode(code, getPlayerName(), profileLevel(profile), { ...profile.items }, loadToken());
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
  const mode = lobby.mode ?? 'team';
  const soloMode = mode !== 'team';
  const teamNameOf = (seat: number): string =>
    soloMode ? `Người ${seat + 1}` : teamOfSeat(seat) === 0 ? 'Đội Xanh' : 'Đội Đỏ';
  const teamClassOf = (seat: number): string =>
    soloMode ? `p${seat % 4}` : teamOfSeat(seat) === 0 ? 'team0' : 'team1';
  for (const seat of [0, 1, 2, 3]) {
    const p = lobby.players.find((x) => x.seat === seat) ?? null;
    const slot = document.createElement('div');
    slot.className = 'player-slot';
    const teamName = teamNameOf(seat);
    if (!p) {
      slot.classList.add('empty');
      const need = soloMode
        ? 'Hỗn chiến / sinh tồn nhận 2–4 người, ai còn sống cuối cùng thắng.'
        : 'Đủ 2 người (1v1) hoặc 4 người (2v2) là đấu được.';
      slot.innerHTML = `<div class="slot-empty">${teamName} · chỗ trống<br /><span>Người thứ ${seat + 1}. ${need}</span></div>`;
    } else {
      const isMe = p.id === session.sessionId;
      if (isMe) slot.classList.add('me');
      const head = document.createElement('div');
      head.className = 'slot-head';
      const nm = document.createElement('b');
      nm.textContent = p.name + (isMe ? ' (bạn)' : '');
      const teamTag = document.createElement('span');
      teamTag.className = 'tag ' + teamClassOf(seat);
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
        const fxName = INK_EFFECT_INFO[skillEffectOf(p.weapon)].name;
        const ech = enchantShort(p.weapon.enchant);
        stt.textContent =
          `Tầm ${Math.round(s.range)} · Hồi ${s.cooldown.toFixed(2)}s · ST ${Math.round(s.damage)} · Đẩy ${Math.round(s.knockback)} · Chạy ${Math.round(moveSpeed(s, p.weapon.kind))}` +
          (fxName !== 'Thường' ? ` · ${fxName}` : '') +
          (ech ? ` · ${ech}` : '');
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
  const total = lobby.players.length;
  const countOk = soloMode ? total >= 2 && total <= 4 : others.length === 1 || others.length === 3;
  const allReady =
    !!me?.weapon &&
    !!me.ready &&
    others.every((o) => o.connected && !!o.weapon && o.ready);
  const canStart = lobby.phase === 'lobby' && countOk && allReady;
  startBtn.disabled = !canStart;

  let status = '';
  if (lobby.phase === 'ended') status = 'Trận đấu đã kết thúc.';
  else if (others.length === 0)
    status = soloMode
      ? 'Đang chờ bạn bè vào phòng… Hỗn chiến / sinh tồn nhận 2–4 người, mỗi người một phe.'
      : 'Đang chờ bạn bè vào phòng… Gửi mã, link hoặc mã QR cho họ. Đấu được 1v1 (2 người) hoặc 2v2 (4 người).';
  else if (others.length === 2 && mode === 'team') status = 'Có 3 người. Cần thêm 1 người nữa để đấu 2v2 (hoặc chủ phòng đổi sang Hỗn chiến).';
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
  renderModePicker();
  renderMapPickers();
}

/* ---------- Chọn chế độ trận trong phòng ---------- */

const ROOM_MODES: readonly { id: GameMode; label: string }[] = [
  { id: 'team', label: '🤝 Đấu đội (1v1 / 2v2)' },
  { id: 'ffa', label: '⚔ Hỗn chiến (mỗi người một phe)' },
  { id: 'survival', label: '🌪 Sinh tồn (bão sát thương)' },
];

function renderModePicker(): void {
  const host = document.getElementById('room-mode-picker');
  if (!host) return;
  host.innerHTML = '';
  if (!lobby) return;
  const isHost = lobby.hostId === session.sessionId;
  const locked = !isHost || lobby.phase !== 'lobby';
  const current = lobby.mode ?? 'team';
  for (const m of ROOM_MODES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (m.id === current ? ' active' : '');
    b.textContent = m.label;
    b.disabled = locked;
    b.addEventListener('click', () => session.setMode(m.id));
    host.appendChild(b);
  }
  const note = document.createElement('p');
  note.className = 'hint center map-note';
  note.textContent = isHost
    ? current === 'survival'
      ? 'Sinh tồn: 2–4 người, mỗi người một phe. Sau 8 giây, cứ 3,5 giây bão giáng ngẫu nhiên 8% máu tối đa vào một người còn sống. Ai sống cuối cùng thắng.'
      : current === 'ffa'
        ? 'Hỗn chiến: 2–4 người, mỗi người một phe, ai còn sống cuối cùng thắng (hết giờ thì ai nhiều máu nhất thắng).'
        : 'Đấu đội: 2 người là 1v1, 4 người là 2v2 (ghế chẵn đội Xanh, ghế lẻ đội Đỏ).'
    : 'Chủ phòng chọn chế độ: đấu đội, hỗn chiến hoặc sinh tồn.';
  host.appendChild(note);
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
    await ensureServerProfile();
    await session.createRoom(getPlayerName(), profileLevel(profile), { ...profile.items }, selectedMap, loadToken());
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
    session.sendWeapon(packed, weapon.kind, normalizeInkEffect(weapon.effect), normalizeEnchant(profile.enchant));
    show('room');
    renderRoom();
    return;
  }
  startArena(weapon, captureFlySource('#draw-canvas'));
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
    cell.innerHTML = `<span class="k">${def.key1} · ${def.ult ? 'Chiêu cuối' : 'Chiêu'}</span><span class="n">${def.name}</span><span class="d">${skillDesc(def, selectedKind)}</span>`;
    skills.appendChild(cell);
  }
  detail.appendChild(skills);
}

renderKindPicker();
renderMapPickers();
editor.setKind(selectedKind);
refreshProfileBar();
refreshQuests();

/* ---------- Nút thêm ở sảnh: 2 người cùng máy + xem lại trận online ---------- */

/** Mở một màn chơi phụ dạng lớp phủ toàn màn hình (có nút ✕ để đóng). */
function openOverlayGame(scenes: Phaser.Types.Scenes.SceneType[]): void {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;inset:0;z-index:999;background:#12101f;touch-action:none';
  document.body.appendChild(host);
  document.body.classList.add('in-battle');
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: host,
    width: 480,
    height: 270,
    pixelArt: true,
    roundPixels: true,
    audio: { noAudio: true },
    input: { activePointers: 4 },
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    scene: scenes,
  });
  const close = document.createElement('button');
  close.textContent = '✕';
  close.className = 'btn small';
  close.style.cssText =
    'position:absolute;top:max(8px, env(safe-area-inset-top));left:max(8px, env(safe-area-inset-left));min-width:40px;min-height:40px;z-index:5';
  close.onclick = () => {
    game.destroy(true);
    host.remove();
    document.body.classList.remove('in-battle');
    setMusic('lobby');
  };
  host.appendChild(close);
}

const lobbyActions = document.querySelector('.lobby-actions');
if (lobbyActions) {
  // Chế độ 3D đứng đầu sảnh, tách riêng; chỉ tải Three.js khi bấm.
  const btn3d = document.createElement('button');
  btn3d.className = 'btn primary big';
  btn3d.textContent = '🧊 Chơi chế độ 3D';
  btn3d.addEventListener('click', () => {
    const exp = editor.exportWeapon();
    const wStats = applyEnchant(exp?.stats ?? weaponStats(40, 0.5, selectedKind), profile.enchant);
    const weapon = {
      kind: exp?.kind ?? selectedKind,
      stats: wStats,
      color: exp?.color ?? 0xcfd8ea,
      lengthPx: exp?.lengthPx ?? 40,
      canvas: exp?.canvas ?? null,
    };
    void import('./game/threeTest').then((m) =>
      m.start3DTest({
        weapon,
        level: profileLevel(profile),
        mapId: selectedMap,
        onWin: (el) => {
          void grantOfflineReward(el);
        },
      }),
    );
  });
  lobbyActions.prepend(btn3d);

  const btnLocal = document.createElement('button');
  btnLocal.className = 'btn big';
  btnLocal.textContent = '👥 2 người cùng máy';
  btnLocal.addEventListener('click', () => openOverlayGame([LocalDuelScene]));
  lobbyActions.appendChild(btnLocal);

  const btnReplay = document.createElement('button');
  btnReplay.className = 'btn big';
  btnReplay.textContent = '🎬 Xem lại trận online';
  btnReplay.addEventListener('click', () => {
    if (!hasReplay()) {
      showToast('Chưa có trận online nào để xem lại.');
      return;
    }
    openOverlayGame([ReplayScene]);
  });
  lobbyActions.appendChild(btnReplay);

}

/* ---------- Khởi động: nạp bản vẽ, tên, link mời ---------- */

onState(editor.state());
// Lấy hồ sơ từ máy chủ (hoặc tạo mã người chơi mới). Lỗi mạng thì vẫn dùng hồ sơ trên máy.
void syncProfileFromServer();
try {
  setInkEffect(normalizeInkEffect(localStorage.getItem(EFFECT_KEY)));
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
