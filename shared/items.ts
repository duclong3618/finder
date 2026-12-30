// Cấp độ nhân vật, đạo cụ dùng trong trận, phần thưởng sau trận và phù phép vũ khí.
// Dùng chung cho máy khách (hồ sơ, cửa hàng) và máy chủ phòng.

import type { WeaponStats } from './weapon';

/* ---------- Cấp độ nhân vật ---------- */

export const MAX_LEVEL = 10;
/** Mỗi cấp trên cấp 1: +2% máu tối đa. */
export const LEVEL_HP_PER = 0.02;
/** Mỗi cấp trên cấp 1: +1% sát thương. */
export const LEVEL_DMG_PER = 0.01;

/**
 * XP cần để lên cấp kế tiếp (từ cấp `level`).
 * Cấp đầu 80 XP, cấp cuối 320 XP; tổng Lv.1 → Lv.10 là 1800 XP (khoảng 36 trận thắng online).
 */
export function xpToNext(level: number): number {
  return 50 + normalizeLevel(level) * 30;
}

export function normalizeLevel(raw: unknown): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(MAX_LEVEL, n);
}

export interface LevelInfo {
  level: number;
  /** XP đã tích trong cấp hiện tại. */
  into: number;
  /** XP cần để lên cấp kế tiếp (0 nếu đã cấp tối đa). */
  need: number;
}

/** Tính cấp từ tổng XP. */
export function levelFromXp(xpRaw: number): LevelInfo {
  let xp = Math.max(0, Math.floor(Number(xpRaw) || 0));
  let level = 1;
  while (level < MAX_LEVEL) {
    const need = xpToNext(level);
    if (xp < need) return { level, into: xp, need };
    xp -= need;
    level++;
  }
  return { level: MAX_LEVEL, into: 0, need: 0 };
}

/** Tổng XP cần để đạt một cấp (dùng khi cộng thưởng). */
export function totalXpForLevel(level: number): number {
  const target = normalizeLevel(level);
  let sum = 0;
  for (let l = 1; l < target; l++) sum += xpToNext(l);
  return sum;
}

/** Hệ số máu tối đa theo cấp. */
export function levelHpMul(level: unknown): number {
  return 1 + (normalizeLevel(level) - 1) * LEVEL_HP_PER;
}

/** Hệ số sát thương theo cấp. */
export function levelDmgMul(level: unknown): number {
  return 1 + (normalizeLevel(level) - 1) * LEVEL_DMG_PER;
}

/* ---------- Đạo cụ ---------- */

export type ItemId = 'dodge' | 'hide' | 'potion';
export const ITEM_IDS: readonly ItemId[] = ['dodge', 'hide', 'potion'];

export interface ItemInfo {
  id: ItemId;
  /** Tên ngắn trên nút. */
  name: string;
  fullName: string;
  icon: string;
  /** Phím tắt bàn phím. */
  key: string;
  /** Giá mua trong cửa hàng (xu). */
  cost: number;
  /** Hồi chiêu giữa hai lần dùng (giây). */
  cd: number;
  /** Số tối đa được mang vào một trận. */
  carry: number;
  desc: string;
}

export const ITEM_INFO: Record<ItemId, ItemInfo> = {
  dodge: {
    id: 'dodge',
    name: 'Né',
    fullName: 'Lộn né',
    icon: '💨',
    key: 'Z',
    cost: 35,
    cd: 6,
    carry: 1,
    desc: 'Lộn nhanh 64 px, bất tử 0,25 giây, tránh mọi đòn. Mỗi trận mang tối đa 1 cái.',
  },
  hide: {
    id: 'hide',
    name: 'Núp',
    fullName: 'Ẩn mình',
    icon: '🌫',
    key: 'X',
    cost: 50,
    cd: 10,
    carry: 1,
    desc: 'Ẩn 1,2 giây: đối thủ mất tự nhắm, khó trúng đòn. Ra chiêu thì hiện hình. Mỗi trận mang tối đa 1 cái.',
  },
  potion: {
    id: 'potion',
    name: 'Thuốc',
    fullName: 'Thuốc hồi máu',
    icon: '🧪',
    key: 'C',
    cost: 40,
    cd: 5,
    carry: 2,
    desc: 'Hồi ngay 25% máu tối đa. Mỗi trận mang tối đa 2 cái.',
  },
};

/** Số đạo cụ tối đa giữ trong túi mỗi loại (mua ở cửa hàng). */
export const MAX_ITEM_STACK = 9;

export type ItemCounts = Record<ItemId, number>;

export function emptyItems(): ItemCounts {
  return { dodge: 0, hide: 0, potion: 0 };
}

export function normalizeItemId(raw: unknown): ItemId | null {
  return typeof raw === 'string' && (ITEM_IDS as readonly string[]).includes(raw) ? (raw as ItemId) : null;
}

export function normalizeItemCount(value: unknown): number {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(MAX_ITEM_STACK, n);
}

export function normalizeItemCounts(raw: unknown): ItemCounts {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    dodge: normalizeItemCount(o.dodge),
    hide: normalizeItemCount(o.hide),
    potion: normalizeItemCount(o.potion),
  };
}

/** Kẹp túi đạo cụ theo giới hạn mang vào một trận. */
export function carryItems(counts: ItemCounts): ItemCounts {
  const out = emptyItems();
  for (const id of ITEM_IDS) {
    out[id] = Math.min(ITEM_INFO[id].carry, normalizeItemCount(counts[id]));
  }
  return out;
}

/** Thời gian hiệu ứng đạo cụ dùng chung cho offline và máy chủ. */
export const ITEM_TUNING = {
  /** Quãng lộn né (px). */
  dodgeDist: 64,
  /** Thời gian lộn né (giây). */
  dodgeDur: 0.14,
  /** Thời gian bất tử khi né (giây). */
  dodgeInvuln: 0.25,
  /** Thời gian ẩn mình (giây). */
  hideDur: 1.2,
  /** Tốc độ khi đang ẩn mình (hệ số). */
  hideSpeedMul: 0.55,
  /** Tỉ lệ hồi máu của thuốc. */
  potionHeal: 0.25,
};

/* ---------- Thưởng sau trận ---------- */

export type MatchOutcome = 'win' | 'lose' | 'draw';

export interface MatchReward {
  xp: number;
  coins: number;
}

export function rewardFor(outcome: MatchOutcome, online: boolean): MatchReward {
  if (outcome === 'win') return online ? { xp: 50, coins: 35 } : { xp: 22, coins: 10 };
  if (outcome === 'draw') return { xp: 30, coins: 22 };
  return online ? { xp: 18, coins: 12 } : { xp: 8, coins: 3 };
}

/* ---------- Hồ sơ người chơi ---------- */

export const MAX_COINS = 999999;
export const MAX_XP = 1000000;

/** Hồ sơ người chơi (lưu trên máy chủ hoặc trên máy khi không có máy chủ). */
export interface ProfileData {
  xp: number;
  coins: number;
  items: ItemCounts;
  enchant: Enchant | null;
  /** Điểm xếp hạng online (thắng +25, hòa +10, thua -10, không dưới 0). */
  rp: number;
  /** Tên hiển thị trên bảng xếp hạng (có thể rỗng). */
  name: string;
}

export function defaultProfileData(): ProfileData {
  return { xp: 0, coins: 70, items: { dodge: 1, hide: 1, potion: 1 }, enchant: null, rp: 0, name: '' };
}

/** Điểm xếp hạng cộng/trừ sau trận online. */
export function rpDelta(outcome: MatchOutcome): number {
  return outcome === 'win' ? 25 : outcome === 'draw' ? 10 : -10;
}

function clampInt(value: unknown, lo: number, hi: number): number {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

/** Chuẩn hóa hồ sơ đọc từ nơi lưu trữ; dữ liệu thiếu thì dùng mặc định. */
export function normalizeProfileData(raw: unknown): ProfileData {
  if (!raw || typeof raw !== 'object') return defaultProfileData();
  const o = raw as Record<string, unknown>;
  return {
    xp: clampInt(o.xp, 0, MAX_XP),
    coins: clampInt(o.coins, 0, MAX_COINS),
    items: normalizeItemCounts(o.items),
    enchant: normalizeEnchant(o.enchant),
    rp: clampInt(o.rp, 0, 999999),
    name: typeof o.name === 'string' ? o.name.slice(0, 16) : '',
  };
}

/** Cộng thưởng vào hồ sơ (sửa trực tiếp) và trả về cấp trước/sau. */
export function applyRewardTo(p: ProfileData, r: MatchReward): { levelBefore: number; levelAfter: number; leveledUp: boolean } {
  const levelBefore = levelFromXp(p.xp).level;
  p.xp = clampInt(p.xp + Math.max(0, Math.floor(r.xp)), 0, MAX_XP);
  p.coins = clampInt(p.coins + Math.max(0, Math.floor(r.coins)), 0, MAX_COINS);
  const levelAfter = levelFromXp(p.xp).level;
  return { levelBefore, levelAfter, leveledUp: levelAfter > levelBefore };
}

/* ---------- Phù phép vũ khí (rèn ngẫu nhiên) ---------- */

export type EnchantStat = 'damage' | 'range' | 'cooldown' | 'speed' | 'hp';

export interface EnchantDef {
  stat: EnchantStat;
  name: string;
  icon: string;
  /** Mô tả ngắn theo giá trị phần trăm. */
  desc: (value: number) => string;
}

export const ENCHANT_STATS: readonly EnchantStat[] = ['damage', 'range', 'cooldown', 'speed', 'hp'];

export const ENCHANT_INFO: Record<EnchantStat, EnchantDef> = {
  damage: { stat: 'damage', name: 'Sắc bén', icon: '⚔', desc: (v) => `+${v}% sát thương` },
  range: { stat: 'range', name: 'Trường khí', icon: '🏹', desc: (v) => `+${v}% tầm đánh` },
  cooldown: { stat: 'cooldown', name: 'Nhanh tay', icon: '⚡', desc: (v) => `-${v}% hồi chiêu` },
  speed: { stat: 'speed', name: 'Phong hành', icon: '💨', desc: (v) => `+${v}% tốc chạy` },
  hp: { stat: 'hp', name: 'Bền bỉ', icon: '❤', desc: (v) => `+${v}% máu tối đa` },
};

export interface Enchant {
  stat: EnchantStat;
  /** Phần trăm cộng thêm (số nguyên dương, ví dụ 6 = +6%). */
  value: number;
}

/** Giá một lần rèn phù phép (xu). */
export const ENCHANT_COST = 40;
export const ENCHANT_MIN = 3;
export const ENCHANT_MAX = 12;

export function normalizeEnchant(raw: unknown): Enchant | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const stat = ENCHANT_STATS.find((s) => s === o.stat);
  if (!stat) return null;
  const v = Math.round(Number(o.value));
  if (!Number.isFinite(v)) return null;
  return { stat, value: Math.max(ENCHANT_MIN, Math.min(ENCHANT_MAX, v)) };
}

/**
 * Rèn ngẫu nhiên: 60% Thường (+3..4%), 30% Hiếm (+5..7%), 10% Cực phẩm (+8..10%).
 * Chỉ số và mức đều lấy ngẫu nhiên từ `rng` (mặc định Math.random).
 */
export function rollEnchant(rng: () => number = Math.random): Enchant {
  const stat = ENCHANT_STATS[Math.min(ENCHANT_STATS.length - 1, Math.floor(rng() * ENCHANT_STATS.length))];
  const tier = rng();
  let value: number;
  if (tier < 0.6) value = 3 + Math.floor(rng() * 2);
  else if (tier < 0.9) value = 5 + Math.floor(rng() * 3);
  else value = 8 + Math.floor(rng() * 3);
  return { stat, value };
}

export function enchantTier(value: number): 'Thường' | 'Hiếm' | 'Cực phẩm' {
  return value >= 8 ? 'Cực phẩm' : value >= 5 ? 'Hiếm' : 'Thường';
}

/** Chuỗi đầy đủ: "Sắc bén · +6% sát thương (Hiếm)". */
export function enchantLabel(e: Enchant | null | undefined): string {
  const n = normalizeEnchant(e);
  if (!n) return 'Chưa phù phép';
  return `${ENCHANT_INFO[n.stat].name} · ${ENCHANT_INFO[n.stat].desc(n.value)} (${enchantTier(n.value)})`;
}

/** Chuỗi ngắn cho danh sách phòng: "Sắc bén +6% sát thương". */
export function enchantShort(e: Enchant | null | undefined): string {
  const n = normalizeEnchant(e);
  if (!n) return '';
  return `${ENCHANT_INFO[n.stat].name} ${ENCHANT_INFO[n.stat].desc(n.value)}`;
}

/** Cộng chỉ số phù phép vào chỉ số vũ khí. */
export function applyEnchant(stats: WeaponStats, enchant?: Enchant | null): WeaponStats {
  const e = normalizeEnchant(enchant);
  const out = { ...stats };
  if (!e) return out;
  const k = e.value / 100;
  if (e.stat === 'damage') out.damage = stats.damage * (1 + k);
  else if (e.stat === 'range') out.range = stats.range * (1 + k);
  else if (e.stat === 'cooldown') out.cooldown = stats.cooldown * (1 - k);
  else if (e.stat === 'speed') out.speed = stats.speed * (1 + k);
  else out.hp = Math.round(stats.hp * (1 + k));
  return out;
}
