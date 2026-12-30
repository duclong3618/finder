// Hồ sơ người chơi lưu trên máy chủ: mã người chơi (token) → hồ sơ.
// Dữ liệu nằm trong một tệp JSON (DATA_DIR/profiles.json) để không cần cơ sở dữ liệu ngoài.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  ENCHANT_COST,
  ITEM_IDS,
  ITEM_INFO,
  MAX_ITEM_STACK,
  applyRewardTo,
  defaultProfileData,
  levelFromXp,
  normalizeItemCounts,
  normalizeItemId,
  normalizeProfileData,
  rollEnchant,
  type ItemCounts,
  type MatchReward,
  type ProfileData,
} from '../../shared/items';

const TOKEN_RE = /^[a-f0-9]{32}$/;
const FILE_NAME = 'profiles.json';

function dataDir(): string {
  return process.env.DATA_DIR?.trim() || path.resolve(process.cwd(), 'data');
}

function filePath(): string {
  return path.join(dataDir(), FILE_NAME);
}

let profiles: Record<string, ProfileData> | null = null;

function store(): Record<string, ProfileData> {
  if (profiles) return profiles;
  profiles = {};
  try {
    const raw = JSON.parse(fs.readFileSync(filePath(), 'utf8')) as Record<string, unknown>;
    if (raw && typeof raw === 'object') {
      for (const [token, value] of Object.entries(raw)) {
        if (TOKEN_RE.test(token)) profiles[token] = normalizeProfileData(value);
      }
    }
  } catch {
    // Chưa có tệp hoặc tệp hỏng: bắt đầu rỗng.
  }
  return profiles;
}

function persist(): void {
  const list = store();
  try {
    fs.mkdirSync(dataDir(), { recursive: true });
    const tmp = `${filePath()}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(list), 'utf8');
    fs.renameSync(tmp, filePath());
  } catch {
    // Không ghi được đĩa thì vẫn giữ hồ sơ trong bộ nhớ.
  }
}

function clone(p: ProfileData): ProfileData {
  return {
    xp: p.xp,
    coins: p.coins,
    items: { ...p.items },
    enchant: p.enchant ? { ...p.enchant } : null,
    rp: p.rp,
    name: p.name,
  };
}

/** Lưu tên hiển thị của người chơi (dùng cho bảng xếp hạng). */
export function setProfileName(token: unknown, name: unknown): void {
  if (!isValidToken(token) || typeof name !== 'string') return;
  const p = store()[token];
  if (!p) return;
  const clean = name.trim().slice(0, 16);
  if (!clean || p.name === clean) return;
  p.name = clean;
  persist();
}

/** Cộng/trừ điểm xếp hạng online, không để âm. */
export function addRankPoints(token: unknown, delta: number): void {
  if (!isValidToken(token) || !Number.isFinite(delta)) return;
  const p = store()[token];
  if (!p) return;
  p.rp = Math.max(0, Math.min(999999, p.rp + Math.round(delta)));
  persist();
}

/** Cộng xu (thưởng nhiệm vụ hằng ngày), kẹp theo giới hạn hồ sơ. */
export function creditCoins(
  token: unknown,
  amount: unknown,
): { profile: ProfileData } | { error: ProfileActionError } {
  if (!isValidToken(token)) return { error: 'not_found' };
  const p = store()[token];
  if (!p) return { error: 'not_found' };
  const n = Math.floor(Number(amount));
  if (!Number.isFinite(n) || n <= 0 || n > 200) return { error: 'bad_item' };
  p.coins = Math.min(999999, p.coins + n);
  persist();
  return { profile: clone(p) };
}

/** Bảng xếp hạng online: 10 người có điểm cao nhất. */
export function leaderboard(): { name: string; rp: number; level: number; id: string }[] {
  return Object.entries(store())
    .filter(([, p]) => p.rp > 0)
    .sort((a, b) => b[1].rp - a[1].rp)
    .slice(0, 10)
    .map(([token, p]) => ({
      name: p.name || `Người chơi ${token.slice(0, 4)}`,
      rp: p.rp,
      level: levelFromXp(p.xp).level,
      id: token.slice(0, 4),
    }));
}

export function isValidToken(raw: unknown): raw is string {
  return typeof raw === 'string' && TOKEN_RE.test(raw);
}

/** Lấy hồ sơ theo mã người chơi; trả về bản sao để bên ngoài không sửa trực tiếp. */
export function getProfile(token: unknown): ProfileData | null {
  if (!isValidToken(token)) return null;
  const p = store()[token];
  return p ? clone(p) : null;
}

/** Cấp độ hiện tại theo hồ sơ trên máy chủ (1 nếu không có hồ sơ). */
export function profileLevelOf(token: unknown): number {
  const p = getProfile(token);
  return p ? levelFromXp(p.xp).level : 1;
}

/** Tạo hồ sơ mới, trả về mã người chơi mới. */
export function createProfile(): { token: string; profile: ProfileData } {
  const list = store();
  let token = crypto.randomBytes(16).toString('hex');
  while (list[token]) token = crypto.randomBytes(16).toString('hex');
  list[token] = defaultProfileData();
  persist();
  return { token, profile: clone(list[token]) };
}

export type ProfileActionError = 'not_found' | 'not_enough' | 'max_stack' | 'bad_item';

/** Cộng thưởng sau trận cho một mã người chơi. */
export function creditReward(
  token: unknown,
  reward: MatchReward,
): { profile: ProfileData; leveledUp: boolean; levelAfter: number } | null {
  if (!isValidToken(token)) return null;
  const p = store()[token];
  if (!p) return null;
  const res = applyRewardTo(p, reward);
  persist();
  return { profile: clone(p), leveledUp: res.leveledUp, levelAfter: res.levelAfter };
}

/** Mua một đạo cụ: máy chủ tự kiểm tra xu và túi. */
export function buyItemFor(token: unknown, idRaw: unknown): { profile: ProfileData } | { error: ProfileActionError } {
  const id = normalizeItemId(idRaw);
  if (!id) return { error: 'bad_item' };
  if (!isValidToken(token)) return { error: 'not_found' };
  const p = store()[token];
  if (!p) return { error: 'not_found' };
  if (p.items[id] >= MAX_ITEM_STACK) return { error: 'max_stack' };
  if (p.coins < ITEM_INFO[id].cost) return { error: 'not_enough' };
  p.coins -= ITEM_INFO[id].cost;
  p.items[id] += 1;
  persist();
  return { profile: clone(p) };
}

/** Rèn phù phép: máy chủ tự trừ xu và quay kết quả. */
export function forgeFor(token: unknown): { profile: ProfileData } | { error: ProfileActionError } {
  if (!isValidToken(token)) return { error: 'not_found' };
  const p = store()[token];
  if (!p) return { error: 'not_found' };
  if (p.coins < ENCHANT_COST) return { error: 'not_enough' };
  const rolled = rollEnchant();
  p.coins -= ENCHANT_COST;
  p.enchant = rolled;
  persist();
  return { profile: clone(p) };
}

/** Trừ số đạo cụ đã dùng trong trận khỏi túi. */
export function deductItems(token: unknown, used: ItemCounts): ProfileData | null {
  if (!isValidToken(token)) return null;
  const p = store()[token];
  if (!p) return null;
  const u = normalizeItemCounts(used);
  let changed = false;
  for (const id of ITEM_IDS) {
    if (u[id] > 0) {
      p.items[id] = Math.max(0, p.items[id] - u[id]);
      changed = true;
    }
  }
  if (changed) persist();
  return clone(p);
}
