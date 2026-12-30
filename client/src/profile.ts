// Hồ sơ người chơi: bản lưu trên máy (dự phòng khi không gọi được máy chủ) và bộ nhớ đệm của hồ sơ máy chủ.
import {
  ITEM_INFO,
  MAX_COINS,
  MAX_ITEM_STACK,
  defaultProfileData,
  levelFromXp,
  normalizeProfileData,
  type ItemId,
  type MatchReward,
  type ProfileData,
} from '../../shared/items';

const PROFILE_KEY = 'sd4n_profile_v1';

export type Profile = ProfileData;

export function defaultProfile(): Profile {
  return defaultProfileData();
}

export function loadProfile(): Profile {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return defaultProfile();
    return normalizeProfileData(JSON.parse(raw) as unknown);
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
  p.coins = Math.min(MAX_COINS, Math.max(0, Math.floor(p.coins + Math.max(0, Math.floor(r.coins)))));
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
