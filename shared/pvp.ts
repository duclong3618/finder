// Dùng chung cho phòng online 1v1: kiểu dữ liệu tin nhắn, luật va chạm, chuẩn hóa dữ liệu vào.
import {
  BODY_RADIUS,
  CANVAS_SIZE,
  clamp,
  aimRange,
  type InkEffect,
  type WeaponKind,
  type WeaponStats,
} from './weapon';
import type { Enchant, ItemCounts, ItemId, MatchReward, ProfileData } from './items';

export const ARENA_W = 640;
export const ARENA_H = 360;
export const PVP_BOUNDS = { minX: 28, maxX: 612, minY: 62, maxY: 336 } as const;

/** Vị trí xuất phát theo ghế và hướng nhìn ban đầu. Ghế chẵn = đội Xanh, ghế lẻ = đội Đỏ. */
export const PVP_SPAWN: readonly { x: number; y: number; aim: number }[] = [
  { x: 130, y: 200, aim: 0 },
  { x: 510, y: 200, aim: Math.PI },
  { x: 130, y: 292, aim: 0 },
  { x: 510, y: 292, aim: Math.PI },
];

/** Số ghế tối đa trong phòng (1v1 = 2 ghế, 2v2 / hỗn chiến = 4 ghế). */
export const MAX_SEATS = 4;

/** Chế độ phòng: 'team' = đấu đội (1v1, 2v2), 'ffa' = hỗn chiến mỗi người một phe, 'survival' = hỗn chiến sinh tồn (có bão sát thương). */
export type GameMode = 'team' | 'ffa' | 'survival';

export function normalizeMode(raw: unknown): GameMode {
  if (raw === 'ffa' || raw === 'survival') return raw;
  return 'team';
}

/** Chế độ mỗi người một phe (hỗn chiến và sinh tồn). */
export function isSoloMode(mode: GameMode): boolean {
  return mode === 'ffa' || mode === 'survival';
}

/**
 * Phe của một ghế: chế độ đội thì ghế chẵn Xanh (0), ghế lẻ Đỏ (1);
 * hỗn chiến thì mỗi ghế là một phe riêng (0..3).
 */
export function teamOfSeat(seat: number, mode: GameMode = 'team'): number {
  return isSoloMode(mode) ? seat : seat % 2;
}

/** Sau khi ra chiêu trong bụi, người chơi hiện hình bao lâu (giây). */
export const BUSH_EXPOSE_SEC = 1.5;

export const MATCH_TIME = 120;
export const TICK_MS = 1000 / 30;
export const RECONNECT_SECONDS = 12;

export const ROOM_CODE_LEN = 5;
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/* ---------- Nén ảnh vũ khí để gửi qua mạng ---------- */

// Ảnh RGBA 128x128 thô nặng 64 KiB, vượt giới hạn gói tin WebSocket.
// Nén theo đoạn màu liên tiếp: mỗi đoạn 5 byte [số pixel 1..255, r, g, b, a].
export const WEAPON_PIXELS = CANVAS_SIZE * CANVAS_SIZE;
export const MAX_WEAPON_PACKED = WEAPON_PIXELS * 5;

export function packWeaponRgba(rgba: Uint8Array): Uint8Array | null {
  if (rgba.length !== WEAPON_PIXELS * 4) return null;
  const out: number[] = [];
  let i = 0;
  let runs = 0;
  while (i < WEAPON_PIXELS) {
    const p = i * 4;
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    const a = rgba[p + 3];
    let run = 1;
    while (run < 255 && i + run < WEAPON_PIXELS) {
      const q = (i + run) * 4;
      if (rgba[q] !== r || rgba[q + 1] !== g || rgba[q + 2] !== b || rgba[q + 3] !== a) break;
      run++;
    }
    if (out.length + 5 > MAX_WEAPON_PACKED) return null;
    out.push(run, r, g, b, a);
    runs++;
    if (runs > 8192) return null;
    i += run;
  }
  return new Uint8Array(out);
}

export function unpackWeaponRgba(packed: Uint8Array): Uint8Array | null {
  if (packed.length === 0 || packed.length > MAX_WEAPON_PACKED || packed.length % 5 !== 0) return null;
  const out = new Uint8Array(WEAPON_PIXELS * 4);
  let px = 0;
  for (let i = 0; i < packed.length; i += 5) {
    const run = packed[i];
    if (run === 0 || px + run > WEAPON_PIXELS) return null;
    const r = packed[i + 1];
    const g = packed[i + 2];
    const b = packed[i + 3];
    const a = packed[i + 4];
    for (let k = 0; k < run; k++) {
      const q = (px + k) * 4;
      out[q] = r;
      out[q + 1] = g;
      out[q + 2] = b;
      out[q + 3] = a;
    }
    px += run;
  }
  if (px !== WEAPON_PIXELS) return null;
  return out;
}

/* ---------- Chuẩn hóa dữ liệu người chơi gửi lên ---------- */

export function normalizeCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, ROOM_CODE_LEN);
}

export function normalizeName(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, 16) : '';
  return s || 'Người chơi';
}

export function normalizeMove(x: unknown, y: unknown): { x: number; y: number } {
  let nx = Number(x);
  let ny = Number(y);
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) return { x: 0, y: 0 };
  nx = clamp(nx, -1, 1);
  ny = clamp(ny, -1, 1);
  const len = Math.hypot(nx, ny);
  if (len > 1) {
    nx /= len;
    ny /= len;
  }
  return { x: nx, y: ny };
}

export function normalizeSkillIndex(raw: unknown): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= 3 ? n : -1;
}

/* ---------- Kiểu tin nhắn giữa máy chủ và máy khách ---------- */

export interface NetWeapon {
  /** Ảnh đã nén bằng packWeaponRgba. */
  bytes: Uint8Array;
  kind: WeaponKind;
  stats: WeaponStats;
  color: number;
  lengthPx: number;
  /** Mực đặc biệt của vũ khí (đổi hiệu ứng chiêu). */
  effect: InkEffect;
  /** Phù phép ngẫu nhiên gắn vào vũ khí (nếu có). */
  enchant: Enchant | null;
}

export interface LobbyPlayer {
  id: string;
  seat: number;
  name: string;
  level: number;
  ready: boolean;
  connected: boolean;
  weapon: NetWeapon | null;
}

export type Phase = 'lobby' | 'playing' | 'ended';

export interface LobbyMsg {
  code: string;
  hostId: string;
  phase: Phase;
  /** Mã bản đồ sân đấu (chủ phòng chọn). */
  mapId: string;
  /** Chế độ trận (chủ phòng chọn): đấu đội hoặc hỗn chiến. */
  mode: GameMode;
  players: LobbyPlayer[];
}

export interface MatchPlayerInit {
  id: string;
  seat: number;
  name: string;
  /** Cấp nhân vật (1..10), đã kẹp hợp lệ. */
  level: number;
  hp: number;
  maxHp: number;
  stats: WeaponStats;
  weapon: NetWeapon;
  /** Đạo cụ mang vào trận. */
  items: ItemCounts;
}

export interface StartMsg {
  players: MatchPlayerInit[];
  matchTime: number;
  /** Mã bản đồ sân đấu dùng cho trận này. */
  mapId: string;
  /** Chế độ trận: đấu đội hoặc hỗn chiến. */
  mode: GameMode;
}

/**
 * Mỗi ghế: [x, y, góc nhìn, máu, hồi chiêu 0, 1, 2, đang lướt (0/1), đang xoáy (0/1), hồi chiêu chiêu cuối,
 *   đang ẩn mình (0/1), đang bất tử (0/1), còn Né, còn Núp, còn Thuốc, hồi Né, hồi Núp, hồi Thuốc,
 *   đang núp bụi (0/1)].
 */
export type SeatSnap = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export interface SnapMsg {
  t: number;
  p: SeatSnap[];
}

export type NetEvent =
  | { k: 'slash'; seat: number; angle: number; reach: number; half: number; ult?: boolean }
  | { k: 'thrust'; seat: number; angle: number; reach: number; half: number; ult?: boolean }
  | { k: 'dash'; seat: number; angle: number; ult?: boolean }
  | { k: 'spin'; seat: number; radius: number; ult?: boolean }
  | { k: 'slam'; seat: number; x: number; y: number; radius: number; ult?: boolean }
  | {
      k: 'shot';
      seat: number;
      x: number;
      y: number;
      angle: number;
      dist: number;
      speed: number;
      pierce?: boolean;
      ult?: boolean;
    }
  | { k: 'rain'; seat: number; x: number; y: number; radius: number; delay: number }
  | {
      k: 'item';
      seat: number;
      item: ItemId;
      x: number;
      y: number;
      /** Hướng lộn né (nếu có). */
      angle?: number;
      /** Máu hồi được của thuốc (nếu có). */
      heal?: number;
    }
  | { k: 'hit'; target: number; amount: number; x: number; y: number };

export type EndReason = 'ko' | 'time' | 'forfeit';

export interface EndMsg {
  winnerId: string | null;
  /** Phe thắng (đấu đội: 0 = Xanh, 1 = Đỏ; hỗn chiến: số ghế người thắng), null nếu hòa. */
  winnerTeam: number | null;
  reason: EndReason;
  timeSec: number;
  /** Hướng cú đẩy hạ gục (vector đơn vị) để màn kết quả trượt cùng hướng. */
  koDirX?: number;
  koDirY?: number;
  /** Thưởng máy chủ đã cộng vào hồ sơ (chỉ có khi người chơi dùng hồ sơ trên máy chủ). */
  reward?: MatchReward;
  /** Hồ sơ sau trận do máy chủ trả về. */
  profile?: ProfileData;
  leveledUp?: boolean;
  levelAfter?: number;
}

export interface ResumeMsg {
  start: StartMsg;
  snap: SnapMsg | null;
}

export interface ToastMsg {
  msg: string;
}

/* ---------- Hình học va chạm ---------- */

/** Hình quạt phía trước theo hướng và tầm (dùng cho Chém). */
export function hitCone(
  px: number,
  py: number,
  angle: number,
  reach: number,
  halfWidth: number,
  tx: number,
  ty: number,
): boolean {
  const dx = tx - px;
  const dy = ty - py;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const fwd = dx * c + dy * s;
  const lat = Math.abs(-dx * s + dy * c);
  return fwd >= -4 && fwd <= reach + BODY_RADIUS && lat <= halfWidth + BODY_RADIUS;
}

export function distToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : clamp(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

/** Chọn hướng nhìn: nhắm địch gần nhất trong tầm, không có thì theo hướng đi, không nữa thì giữ nguyên. */
export function nextAim(
  px: number,
  py: number,
  stats: WeaponStats,
  currentAim: number,
  inX: number,
  inY: number,
  targetX: number,
  targetY: number,
  targetAlive: boolean,
  kind: WeaponKind = 'sword',
): number {
  if (targetAlive) {
    const dx = targetX - px;
    const dy = targetY - py;
    if (Math.hypot(dx, dy) <= aimRange(stats, kind)) return Math.atan2(dy, dx);
  }
  if (Math.hypot(inX, inY) > 0.15) return Math.atan2(inY, inX);
  return currentAim;
}
