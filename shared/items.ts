// Cấp độ nhân vật, đạo cụ dùng trong trận và phần thưởng sau trận.
// Dùng chung cho máy khách (hồ sơ, cửa hàng) và máy chủ phòng.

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
