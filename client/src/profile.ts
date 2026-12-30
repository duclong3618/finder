// Hồ sơ người chơi lưu trên máy: cấp độ, xu, đạo cụ trong túi.
import {
  ITEM_INFO,
  MAX_ITEM_STACK,
  levelFromXp,
  normalizeEnchant,
  normalizeItemCounts,
  type Enchant,
  type ItemId,
  type MatchReward,
} from '../../shared/items';

const PROFILE_KEY = 'sd4n_profile_v1';
const MAX_COINS = 999999;

export interface Profile {
  xp: number;
  coins: number;
  items: Record<ItemId, number>;
  /** Phù phép đang gắn vào vũ khí (null = chưa rèn). */
  enchant: Enchant | null;
}

export function defaultProfile(): Profile {
  return { xp: 0, coins: 70, items: { dodge: 1, hide: 1, potion: 1 }, enchant: null };
}

function clampInt(v: unknown, lo: number, hi: number): number {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

export function loadProfile(): Profile {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return defaultProfile();
    const o = JSON.parse(raw) as Record<string, unknown>;
    return {
      xp: clampInt(o.xp, 0, 1000000),
      coins: clampInt(o.coins, 0, MAX_COINS),
      items: normalizeItemCounts(o.items),
      enchant: normalizeEnchant(o.enchant),
    };
  } catch {
    return defaultProfile();
  }
}

export function saveProfile(p: Profile): void {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
  } catch {
    /* trình duyệt chặn lưu trữ thì bỏ qua */
  }
}

export function profileLevel(p: Profile): number {
  return levelFromXp(p.xp).level;
}

export interface RewardResult {
  levelBefore: number;
  levelAfter: number;
  leveledUp: boolean;
}

/** Cộng XP và xu sau trận, lưu lại hồ sơ. */
export function addReward(p: Profile, r: MatchReward): RewardResult {
  const levelBefore = profileLevel(p);
  p.xp += Math.max(0, Math.floor(r.xp));
  p.coins = clampInt(p.coins + Math.max(0, Math.floor(r.coins)), 0, MAX_COINS);
  saveProfile(p);
  const levelAfter = profileLevel(p);
  return { levelBefore, levelAfter, leveledUp: levelAfter > levelBefore };
}

/** Mua một đạo cụ trong cửa hàng. Trả về true nếu mua được. */
export function buyItem(p: Profile, id: ItemId): boolean {
  const cost = ITEM_INFO[id].cost;
  if (p.items[id] >= MAX_ITEM_STACK || p.coins < cost) return false;
  p.coins -= cost;
  p.items[id] += 1;
  saveProfile(p);
  return true;
}
