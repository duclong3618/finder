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
  it('có 3 bản đồ, mặc định là Sân Cổ không vật cản', () => {
    expect(MAP_LIST.length).toBe(3);
    expect(normalizeMapId('không-có')).toBe(DEFAULT_MAP_ID);
    expect(getMap(DEFAULT_MAP_ID).obstacles.length).toBe(0);
    expect(getMap('forest').obstacles.length).toBeGreaterThan(0);
    expect(getMap('lava').obstacles.length).toBeGreaterThan(0);
  });

  it('vật cản không chặn hành lang giữa hai người chơi (y≈200)', () => {
    for (const m of MAP_LIST) {
      if (m.id === 'arena') continue;
      // Đường đi thẳng A(130,200) → B(510,200) phải thông.
      expect(segmentHitsObstacle(130, 200, 510, 200, 10, m.obstacles)).toBe(false);
      // Không vật cản nào đè lên điểm xuất phát.
      for (const ob of m.obstacles) {
        expect(Math.hypot(ob.x - 130, ob.y - 200)).toBeGreaterThan(ob.r + 10);
        expect(Math.hypot(ob.x - 510, ob.y - 200)).toBeGreaterThan(ob.r + 10);
      }
    }
  });

  it('resolveCircle đẩy người chơi ra khỏi vật cản và giữ trong sân', () => {
    const obstacles = [{ x: 200, y: 150, r: 20, kind: 'rock' as const }];
    const p = resolveCircle(205, 152, 10, obstacles, BOUNDS);
    expect(Math.hypot(p.x - 200, p.y - 150)).toBeCloseTo(30, 4);
    const edge = resolveCircle(999, -50, 10, obstacles, BOUNDS);
    expect(edge.x).toBe(BOUNDS.maxX);
    expect(edge.y).toBe(BOUNDS.minY);
  });

  it('tên bay bị vật cản chặn', () => {
    const obstacles = [{ x: 320, y: 100, r: 26, kind: 'tree' as const }];
    expect(segmentHitsObstacle(250, 100, 400, 100, 3, obstacles)).toBe(true);
    expect(segmentHitsObstacle(130, 200, 510, 200, 3, obstacles)).toBe(false);
  });
});
