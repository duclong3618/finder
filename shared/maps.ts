// Bản đồ sân đấu, vật cản và luật va chạm dùng chung cho offline + online.
import { clamp } from './weapon';

export type MapId = 'arena' | 'forest' | 'lava';
export type PropKind = 'tree' | 'rock' | 'crystal';

export interface ObstacleDef {
  x: number;
  y: number;
  r: number;
  kind: PropKind;
}

export interface GameMapDef {
  id: MapId;
  name: string;
  icon: string;
  blurb: string;
  /** Màu quầng sáng chủ đạo của sân. */
  glow: number;
  obstacles: ObstacleDef[];
}

export const MAP_LIST: readonly GameMapDef[] = [
  {
    id: 'arena',
    name: 'Sân Cổ',
    icon: '🏛',
    blurb: 'Sàn đá rộng, không vật cản — đấu tay đôi thoáng.',
    glow: 0x6f8cff,
    obstacles: [],
  },
  {
    id: 'forest',
    name: 'Rừng Sương',
    icon: '🌲',
    blurb: 'Cây và đá chắn giữa sân, dùng vật cản để né đòn.',
    glow: 0x4fe08a,
    obstacles: [
      { x: 320, y: 106, r: 26, kind: 'tree' },
      { x: 320, y: 254, r: 26, kind: 'tree' },
      { x: 208, y: 120, r: 17, kind: 'rock' },
      { x: 432, y: 240, r: 17, kind: 'rock' },
    ],
  },
  {
    id: 'lava',
    name: 'Hang Lửa',
    icon: '🔥',
    blurb: 'Tinh thạch và đá đỏ giữa hang, sáng rực lửa.',
    glow: 0xff8a4a,
    obstacles: [
      { x: 320, y: 110, r: 24, kind: 'crystal' },
      { x: 320, y: 250, r: 24, kind: 'crystal' },
      { x: 228, y: 236, r: 16, kind: 'rock' },
      { x: 412, y: 124, r: 16, kind: 'rock' },
    ],
  },
];

export const DEFAULT_MAP_ID: MapId = 'arena';

export function normalizeMapId(raw: unknown): MapId {
  return MAP_LIST.find((m) => m.id === raw)?.id ?? DEFAULT_MAP_ID;
}

export function getMap(id: unknown): GameMapDef {
  return MAP_LIST.find((m) => m.id === id) ?? MAP_LIST[0];
}

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** Đẩy một hình tròn ra khỏi vật cản và giữ trong sân. */
export function resolveCircle(
  x: number,
  y: number,
  radius: number,
  obstacles: readonly ObstacleDef[],
  bounds: Bounds,
): { x: number; y: number } {
  let nx = clamp(x, bounds.minX, bounds.maxX);
  let ny = clamp(y, bounds.minY, bounds.maxY);
  for (const ob of obstacles) {
    const dx = nx - ob.x;
    const dy = ny - ob.y;
    const min = ob.r + radius;
    const d = Math.hypot(dx, dy);
    if (d < min) {
      if (d < 0.001) {
        nx = ob.x;
        ny = ob.y - min;
      } else {
        nx = ob.x + (dx / d) * min;
        ny = ob.y + (dy / d) * min;
      }
    }
  }
  return {
    x: clamp(nx, bounds.minX, bounds.maxX),
    y: clamp(ny, bounds.minY, bounds.maxY),
  };
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : clamp(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

/** Đoạn thẳng có cắt qua vật cản nào không (dùng cho tên bay). */
export function segmentHitsObstacle(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  pad: number,
  obstacles: readonly ObstacleDef[],
): boolean {
  for (const ob of obstacles) {
    if (segDist(ob.x, ob.y, ax, ay, bx, by) <= ob.r + pad) return true;
  }
  return false;
}
