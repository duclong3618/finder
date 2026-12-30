import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAP_ID,
  MAP_LIST,
  getMap,
  normalizeMapId,
  resolveCircle,
  segmentHitsObstacle,
} from '../shared/maps';

const BOUNDS = { minX: 28, maxX: 612, minY: 62, maxY: 336 };

describe('bản đồ sân đấu', () => {
  it('có 7 bản đồ, mặc định là Sân Cổ, map nào cũng có vật cản', () => {
    expect(MAP_LIST.length).toBe(7);
    expect(normalizeMapId('không-có')).toBe(DEFAULT_MAP_ID);
    for (const m of MAP_LIST) {
      expect(m.obstacles.length).toBeGreaterThan(0);
    }
    expect(getMap('maze').obstacles.some((o) => o.kind === 'wall')).toBe(true);
  });

  it('vật cản không đè lên điểm xuất phát hai bên', () => {
    for (const m of MAP_LIST) {
      for (const [sx, sy] of [
        [130, 200],
        [510, 200],
      ]) {
        const p = resolveCircle(sx, sy, 10, m.obstacles, BOUNDS);
        expect(Math.hypot(p.x - sx, p.y - sy)).toBeLessThan(0.001);
      }
    }
  });

  it('hành lang giữa y≈200 thông ở các map thường, bị chặn ở Mê Cung Đá', () => {
    for (const id of ['arena', 'forest', 'lava', 'ruins', 'ice', 'volcano']) {
      const m = getMap(id);
      expect(segmentHitsObstacle(130, 200, 510, 200, 10, m.obstacles)).toBe(false);
    }
    expect(segmentHitsObstacle(130, 200, 510, 200, 10, getMap('maze').obstacles)).toBe(true);
  });

  it('resolveCircle đẩy người chơi ra khỏi vật cản tròn và tường', () => {
    const circle = [{ x: 200, y: 150, r: 20, kind: 'rock' as const }];
    const p = resolveCircle(205, 152, 10, circle, BOUNDS);
    expect(Math.hypot(p.x - 200, p.y - 150)).toBeCloseTo(30, 4);

    const wall = [{ kind: 'wall' as const, x: 300, y: 180, w: 100, h: 40 }];
    // Đi từ trái vào tường thì bị chặn ở mép trái (250 - bán kính 10).
    const q = resolveCircle(245, 180, 10, wall, BOUNDS);
    expect(q.x).toBeCloseTo(240, 4);
    expect(q.y).toBeCloseTo(180, 4);
    // Tâm nằm trong tường thì bị đẩy ra cạnh gần nhất.
    const inside = resolveCircle(295, 181, 10, wall, BOUNDS);
    expect(inside.x).toBe(295);
    expect(inside.y).toBeGreaterThanOrEqual(209.999);
    // Đi vòng qua trên đầu tường thì không bị cản.
    const above = resolveCircle(300, 140, 10, wall, BOUNDS);
    expect(above.x).toBe(300);
    expect(above.y).toBe(140);

    const edge = resolveCircle(999, -50, 10, circle, BOUNDS);
    expect(edge.x).toBe(BOUNDS.maxX);
    expect(edge.y).toBe(BOUNDS.minY);
  });

  it('tên bay bị vật cản tròn và tường chặn', () => {
    const obstacles = [
      { x: 320, y: 100, r: 26, kind: 'tree' as const },
      { kind: 'wall' as const, x: 320, y: 280, w: 120, h: 24 },
    ];
    expect(segmentHitsObstacle(250, 100, 400, 100, 3, obstacles)).toBe(true);
    expect(segmentHitsObstacle(150, 280, 500, 280, 3, obstacles)).toBe(true);
    expect(segmentHitsObstacle(130, 200, 510, 200, 3, obstacles)).toBe(false);
  });
});
