// Bản đồ sân đấu, vật cản (cây/đá/tinh thạch/tường) và luật va chạm dùng chung cho offline + online.
import { clamp } from './weapon';

export type MapId = 'arena' | 'forest' | 'lava' | 'ruins' | 'maze' | 'ice' | 'volcano';
export type PropKind = 'tree' | 'rock' | 'crystal';
export type WallTone = 'stone' | 'wood' | 'lava';

/** Vật cản tròn (cây, đá, tinh thạch). x, y là tâm; r là bán kính. */
export interface PropObstacle {
  kind: PropKind;
  x: number;
  y: number;
  r: number;
}

/** Tường chữ nhật. x, y là tâm; w, h là chiều rộng và chiều cao. */
export interface WallObstacle {
  kind: 'wall';
  x: number;
  y: number;
  w: number;
  h: number;
  tone?: WallTone;
}

export type ObstacleDef = PropObstacle | WallObstacle;

/** Bụi cỏ: vào trong thì ẩn thân với đối thủ. x, y là tâm; r là bán kính. */
export interface BushDef {
  x: number;
  y: number;
  r: number;
}

export interface GameMapDef {
  id: MapId;
  name: string;
  icon: string;
  blurb: string;
  /** Màu quầng sáng chủ đạo của sân. */
  glow: number;
  obstacles: ObstacleDef[];
  /** Bụi cỏ để núp. */
  bushes: BushDef[];
}

export const MAP_LIST: readonly GameMapDef[] = [
  {
    id: 'arena',
    name: 'Sân Cổ',
    icon: '🏛',
    blurb: 'Sàn đá rộng, hai tường thấp trên dưới — đấu thoáng.',
    glow: 0x6f8cff,
    obstacles: [
      { kind: 'wall', x: 320, y: 94, w: 96, h: 28, tone: 'stone' },
      { kind: 'wall', x: 320, y: 294, w: 96, h: 28, tone: 'stone' },
    ],
    bushes: [
      { x: 220, y: 170, r: 38 },
      { x: 420, y: 170, r: 38 },
      { x: 320, y: 250, r: 36 },
    ],
  },
  {
    id: 'forest',
    name: 'Rừng Sương',
    icon: '🌲',
    blurb: 'Cây, đá và hàng rào gỗ chắn sân — dùng vật cản né đòn.',
    glow: 0x4fe08a,
    obstacles: [
      { kind: 'tree', x: 320, y: 104, r: 26 },
      { kind: 'tree', x: 320, y: 256, r: 26 },
      { kind: 'rock', x: 180, y: 128, r: 15 },
      { kind: 'rock', x: 460, y: 232, r: 15 },
      { kind: 'wall', x: 170, y: 290, w: 100, h: 22, tone: 'wood' },
      { kind: 'wall', x: 470, y: 290, w: 100, h: 22, tone: 'wood' },
    ],
    bushes: [
      { x: 235, y: 195, r: 36 },
      { x: 405, y: 195, r: 36 },
      { x: 320, y: 298, r: 30 },
    ],
  },
  {
    id: 'lava',
    name: 'Hang Lửa',
    icon: '🔥',
    blurb: 'Tinh thạch, tường dung nham và đá đỏ giữa hang.',
    glow: 0xff8a4a,
    obstacles: [
      { kind: 'crystal', x: 320, y: 108, r: 24 },
      { kind: 'crystal', x: 320, y: 252, r: 24 },
      { kind: 'rock', x: 200, y: 230, r: 15 },
      { kind: 'rock', x: 440, y: 130, r: 15 },
      { kind: 'wall', x: 140, y: 100, w: 80, h: 24, tone: 'lava' },
      { kind: 'wall', x: 500, y: 100, w: 80, h: 24, tone: 'lava' },
      { kind: 'wall', x: 320, y: 300, w: 150, h: 20, tone: 'lava' },
    ],
    bushes: [
      { x: 250, y: 180, r: 36 },
      { x: 390, y: 180, r: 36 },
      { x: 150, y: 250, r: 32 },
      { x: 490, y: 250, r: 32 },
    ],
  },
  {
    id: 'ruins',
    name: 'Thành Cổ',
    icon: '🏯',
    blurb: 'Hai tường dài chắn trên dưới, mở lối giữa và hai bên.',
    glow: 0xf0b45c,
    obstacles: [
      { kind: 'wall', x: 320, y: 116, w: 190, h: 24, tone: 'stone' },
      { kind: 'wall', x: 320, y: 244, w: 190, h: 24, tone: 'stone' },
      { kind: 'rock', x: 120, y: 104, r: 16 },
      { kind: 'rock', x: 520, y: 104, r: 16 },
      { kind: 'rock', x: 120, y: 296, r: 16 },
      { kind: 'rock', x: 520, y: 296, r: 16 },
    ],
    bushes: [
      { x: 230, y: 200, r: 36 },
      { x: 410, y: 200, r: 36 },
      { x: 320, y: 300, r: 32 },
    ],
  },
  {
    id: 'maze',
    name: 'Mê Cung Đá',
    icon: '🧱',
    blurb: 'Tường xếp lệch tạo lối đi zíc zắc, khối giữa chặn đường thẳng.',
    glow: 0x63d6e8,
    obstacles: [
      { kind: 'wall', x: 180, y: 104, w: 130, h: 22, tone: 'stone' },
      { kind: 'wall', x: 360, y: 304, w: 150, h: 22, tone: 'stone' },
      { kind: 'wall', x: 456, y: 110, w: 24, h: 84, tone: 'stone' },
      { kind: 'wall', x: 210, y: 268, w: 24, h: 80, tone: 'stone' },
      { kind: 'wall', x: 320, y: 212, w: 48, h: 48, tone: 'stone' },
      { kind: 'rock', x: 320, y: 108, r: 14 },
      { kind: 'rock', x: 500, y: 266, r: 16 },
    ],
    bushes: [
      { x: 130, y: 180, r: 34 },
      { x: 520, y: 240, r: 34 },
      { x: 320, y: 150, r: 32 },
      { x: 390, y: 300, r: 30 },
    ],
  },
  {
    id: 'ice',
    name: 'Hang Băng',
    icon: '❄',
    blurb: 'Tinh thạch băng và đá trơn hai bên, tuyết rơi suốt trận.',
    glow: 0x9be7ff,
    obstacles: [
      { kind: 'crystal', x: 320, y: 100, r: 24 },
      { kind: 'crystal', x: 320, y: 264, r: 24 },
      { kind: 'rock', x: 160, y: 118, r: 15 },
      { kind: 'rock', x: 480, y: 282, r: 15 },
      { kind: 'wall', x: 150, y: 278, w: 92, h: 22, tone: 'stone' },
      { kind: 'wall', x: 490, y: 112, w: 92, h: 22, tone: 'stone' },
    ],
    bushes: [
      { x: 230, y: 176, r: 36 },
      { x: 410, y: 226, r: 36 },
      { x: 320, y: 300, r: 30 },
    ],
  },
  {
    id: 'volcano',
    name: 'Núi Lửa',
    icon: '🌋',
    blurb: 'Tường dung nham, tinh thạch lửa và tro nóng bốc lên.',
    glow: 0xff6a3a,
    obstacles: [
      { kind: 'crystal', x: 230, y: 112, r: 22 },
      { kind: 'crystal', x: 410, y: 270, r: 22 },
      { kind: 'rock', x: 470, y: 132, r: 15 },
      { kind: 'rock', x: 170, y: 276, r: 15 },
      { kind: 'wall', x: 320, y: 104, w: 110, h: 22, tone: 'lava' },
      { kind: 'wall', x: 320, y: 286, w: 110, h: 22, tone: 'lava' },
    ],
    bushes: [
      { x: 250, y: 196, r: 36 },
      { x: 390, y: 190, r: 36 },
      { x: 130, y: 130, r: 30 },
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

/** Tâm người chơi (x, y) có nằm trong bụi cỏ không. */
export function inBush(x: number, y: number, bushes: readonly BushDef[]): boolean {
  for (const b of bushes) {
    if (Math.hypot(x - b.x, y - b.y) <= b.r - 4) return true;
  }
  return false;
}

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** Đẩy một hình tròn ra khỏi vật cản (tròn hoặc tường chữ nhật) và giữ trong sân. */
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
    if (ob.kind === 'wall') {
      const hw = ob.w / 2;
      const hh = ob.h / 2;
      const cx = clamp(nx, ob.x - hw, ob.x + hw);
      const cy = clamp(ny, ob.y - hh, ob.y + hh);
      let dx = nx - cx;
      let dy = ny - cy;
      const d = Math.hypot(dx, dy);
      if (d >= radius) continue;
      if (d > 0.001) {
        // Đang ở ngoài nhưng chạm tường: đẩy ra theo pháp tuyến.
        nx = cx + (dx / d) * radius;
        ny = cy + (dy / d) * radius;
      } else {
        // Tâm nằm trong tường: đẩy ra cạnh gần nhất.
        const left = nx - (ob.x - hw);
        const right = ob.x + hw - nx;
        const top = ny - (ob.y - hh);
        const bottom = ob.y + hh - ny;
        const min = Math.min(left, right, top, bottom);
        if (min === left) nx = ob.x - hw - radius;
        else if (min === right) nx = ob.x + hw + radius;
        else if (min === top) ny = ob.y - hh - radius;
        else ny = ob.y + hh + radius;
      }
      continue;
    }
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

/** Đoạn thẳng có cắt hình chữ nhật không (kiểm tra theo trục, đã nới pad). */
function segRect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  let t0 = 0;
  let t1 = 1;
  const axes: [number, number, number, number][] = [
    [ax, dx, minX, maxX],
    [ay, dy, minY, maxY],
  ];
  for (const [p, d, lo, hi] of axes) {
    if (Math.abs(d) < 1e-9) {
      if (p < lo || p > hi) return false;
      continue;
    }
    let a = (lo - p) / d;
    let b = (hi - p) / d;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, b);
    if (t0 > t1) return false;
  }
  return true;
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
    if (ob.kind === 'wall') {
      if (
        segRect(
          ax,
          ay,
          bx,
          by,
          ob.x - ob.w / 2 - pad,
          ob.y - ob.h / 2 - pad,
          ob.x + ob.w / 2 + pad,
          ob.y + ob.h / 2 + pad,
        )
      ) {
        return true;
      }
      continue;
    }
    if (segDist(ob.x, ob.y, ax, ay, bx, by) <= ob.r + pad) return true;
  }
  return false;
}
