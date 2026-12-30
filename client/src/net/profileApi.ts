// Gọi API hồ sơ trên máy chủ: lấy hồ sơ theo mã người chơi, mua đạo cụ, rèn phù phép, cộng thưởng trận offline.
import { SERVER_URL } from './online';
import type { ItemId, MatchOutcome, MatchReward, ProfileData } from '../../../shared/items';

/** Khóa lưu mã người chơi do máy chủ cấp trên máy này. */
const TOKEN_KEY = 'sd4n_account_v1';

export function loadToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}

function saveToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    /* bỏ qua */
  }
}

async function post<T>(path: string, body: Record<string, unknown>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${SERVER_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    const err = new Error('offline');
    err.name = 'Offline';
    throw err;
  }
  if (!res.ok) {
    let code = '';
    try {
      code = String(((await res.json()) as { error?: unknown }).error ?? '');
    } catch {
      code = '';
    }
    const err = new Error(code || `http_${res.status}`);
    err.name = 'ApiError';
    throw err;
  }
  return (await res.json()) as T;
}

/** Lấy hồ sơ từ máy chủ. Lần đầu máy chủ tạo hồ sơ mới và trả mã người chơi. */
export async function fetchServerProfile(): Promise<ProfileData> {
  const data = await post<{ token: string; profile: ProfileData }>('/api/profile', { token: loadToken() });
  if (data.token) saveToken(data.token);
  return data.profile;
}

export async function buyItemOnServer(id: ItemId): Promise<ProfileData> {
  const data = await post<{ profile: ProfileData }>('/api/profile/buy', { token: loadToken(), id });
  return data.profile;
}

export async function forgeOnServer(): Promise<ProfileData> {
  const data = await post<{ profile: ProfileData }>('/api/profile/forge', { token: loadToken() });
  return data.profile;
}

export interface OfflineRewardResult {
  profile: ProfileData;
  reward: MatchReward;
  leveledUp: boolean;
  levelAfter: number;
}

export async function offlineRewardOnServer(outcome: MatchOutcome): Promise<OfflineRewardResult> {
  return post<OfflineRewardResult>('/api/profile/reward', { token: loadToken(), outcome });
}

/** Cộng xu thưởng nhiệm vụ hằng ngày trên máy chủ. */
export async function claimCoinsOnServer(amount: number): Promise<ProfileData> {
  const data = await post<{ profile: ProfileData }>('/api/profile/coins', { token: loadToken(), amount });
  return data.profile;
}

export interface RankRow {
  name: string;
  rp: number;
  level: number;
  id: string;
}

/** Lấy bảng xếp hạng online (top 10). */
export async function fetchRank(): Promise<RankRow[]> {
  let res: Response;
  try {
    res = await fetch(`${SERVER_URL}/api/rank`);
  } catch {
    throw new Error('offline');
  }
  if (!res.ok) throw new Error(`http_${res.status}`);
  const data = (await res.json()) as { top?: RankRow[] };
  return Array.isArray(data.top) ? data.top : [];
}
