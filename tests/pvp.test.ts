import { describe, expect, it } from 'vitest';
import {
  analyzeWeaponPixels,
  CANVAS_SIZE,
  GRIP,
  MIN_LENGTH,
  weaponStats,
  beautyScore,
} from '../shared/weapon';
import {
  distToSegment,
  hitCone,
  nextAim,
  normalizeCode,
  normalizeMode,
  normalizeMove,
  normalizeName,
  normalizeSkillIndex,
  teamOfSeat,
  packWeaponRgba,
  ROOM_CODE_LEN,
  unpackWeaponRgba,
  WEAPON_PIXELS,
  MAX_WEAPON_PACKED,
} from '../shared/pvp';

function blankPixels(): Uint8Array {
  return new Uint8Array(CANVAS_SIZE * CANVAS_SIZE * 4);
}

function paintRect(
  data: Uint8Array,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  g: number,
  b: number,
): void {
  for (let py = y; py < y + h; py++) {
    for (let px = x; px < x + w; px++) {
      const i = (py * CANVAS_SIZE + px) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
}

describe('chuẩn hóa dữ liệu vào', () => {
  it('mã phòng: chữ in hoa, bỏ ký tự lạ, tối đa 5 ký tự', () => {
    expect(normalizeCode(' ab-c12 ')).toBe('ABC12');
    expect(normalizeCode('abcdefgh')).toBe('ABCDE');
    expect(normalizeCode('áàảãạ')).toBe('');
    expect(normalizeCode(null)).toBe('');
    expect(normalizeCode(12345)).toBe('');
    expect(normalizeCode('abcde')).toHaveLength(ROOM_CODE_LEN);
  });

  it('tên: gộp khoảng trắng, tối đa 16 ký tự, có mặc định', () => {
    expect(normalizeName('  An   Nhiên ')).toBe('An Nhiên');
    expect(normalizeName('x'.repeat(40))).toHaveLength(16);
    expect(normalizeName('')).toBe('Người chơi');
    expect(normalizeName(undefined)).toBe('Người chơi');
  });

  it('hướng di chuyển: kẹp trong [-1, 1] và chuẩn hóa độ dài <= 1', () => {
    expect(normalizeMove('abc', 2)).toEqual({ x: 0, y: 0 });
    const diag = normalizeMove(1, 1);
    expect(diag.x).toBeCloseTo(Math.SQRT1_2);
    expect(diag.y).toBeCloseTo(Math.SQRT1_2);
    expect(normalizeMove(-5, 0)).toEqual({ x: -1, y: 0 });
    expect(normalizeMove(NaN, 1)).toEqual({ x: 0, y: 0 });
  });

  it('chế độ phòng: chỉ nhận đấu đội hoặc hỗn chiến, giá trị lạ về đấu đội', () => {
    expect(normalizeMode('ffa')).toBe('ffa');
    expect(normalizeMode('team')).toBe('team');
    expect(normalizeMode(undefined)).toBe('team');
    expect(normalizeMode('xyz')).toBe('team');
  });

  it('phe theo ghế: đấu đội chia Xanh/Đỏ, hỗn chiến mỗi ghế một phe', () => {
    expect([0, 1, 2, 3].map((s) => teamOfSeat(s))).toEqual([0, 1, 0, 1]);
    expect([0, 1, 2, 3].map((s) => teamOfSeat(s, 'team'))).toEqual([0, 1, 0, 1]);
    expect([0, 1, 2, 3].map((s) => teamOfSeat(s, 'ffa'))).toEqual([0, 1, 2, 3]);
  });

  it('chỉ số chiêu chỉ nhận 0, 1, 2 (chiêu thường) và 3 (chiêu cuối)', () => {
    expect(normalizeSkillIndex(0)).toBe(0);
    expect(normalizeSkillIndex('2')).toBe(2);
    expect(normalizeSkillIndex(3)).toBe(3);
    expect(normalizeSkillIndex(4)).toBe(-1);
    expect(normalizeSkillIndex(-1)).toBe(-1);
    expect(normalizeSkillIndex(1.5)).toBe(-1);
    expect(normalizeSkillIndex('x')).toBe(-1);
  });
});

describe('hình học va chạm', () => {
  it('Chém trúng mục tiêu phía trước trong tầm, trượt mục tiêu sau lưng', () => {
    expect(hitCone(100, 100, 0, 34, 11, 130, 100)).toBe(true);
    expect(hitCone(100, 100, 0, 34, 11, 150, 100)).toBe(false);
    expect(hitCone(100, 100, 0, 34, 11, 70, 100)).toBe(false);
    expect(hitCone(100, 100, 0, 34, 11, 120, 125)).toBe(false);
  });

  it('khoảng cách tới đoạn thẳng dùng cho Lướt chém', () => {
    expect(distToSegment(5, 5, 0, 0, 10, 0)).toBeCloseTo(5);
    expect(distToSegment(-5, 0, 0, 0, 10, 0)).toBeCloseTo(5);
    expect(distToSegment(5, 0, 0, 0, 10, 0)).toBeCloseTo(0);
    expect(distToSegment(3, 4, 3, 4, 3, 4)).toBe(0);
  });

  it('tự nhắm: ưu tiên địch gần trong tầm, rồi hướng đi, rồi giữ nguyên', () => {
    const s = weaponStats(60, 600);
    // Địch trong tầm nhắm
    expect(nextAim(0, 0, s, 0, 1, 0, 30, 30, true)).toBeCloseTo(Math.PI / 4);
    // Địch ngoài tầm thì theo hướng đi
    expect(nextAim(0, 0, s, 0, 0, -1, 300, 0, true)).toBeCloseTo(-Math.PI / 2);
    // Không có địch, đứng yên thì giữ hướng cũ
    expect(nextAim(0, 0, s, 1.23, 0, 0, 50, 0, false)).toBe(1.23);
  });
});

describe('nén ảnh vũ khí qua mạng', () => {
  it('nén rồi giải nén ra đúng ảnh gốc, gói tin nhỏ hơn nhiều so với thô', () => {
    const src = blankPixels();
    paintRect(src, 60, 40, 6, 70, 210, 215, 230);
    paintRect(src, 56, 96, 14, 5, 120, 80, 40);
    const packed = packWeaponRgba(src);
    expect(packed).not.toBeNull();
    expect(packed!.length).toBeLessThan(2048);
    expect(packed!.length).toBeLessThanOrEqual(MAX_WEAPON_PACKED);
    expect(unpackWeaponRgba(packed!)).toEqual(src);
  });

  it('từ chối dữ liệu nén hỏng hoặc sai kích thước', () => {
    expect(packWeaponRgba(new Uint8Array(10))).toBeNull();
    expect(unpackWeaponRgba(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(unpackWeaponRgba(new Uint8Array([0, 0, 0, 0, 0]))).toBeNull();
    // Tổng số pixel không đủ
    expect(unpackWeaponRgba(new Uint8Array([10, 255, 0, 0, 255]))).toBeNull();
  });

  it('ảnh nhiễu ngẫu nhiên bị từ chối do vượt giới hạn gói tin', () => {
    const noise = new Uint8Array(WEAPON_PIXELS * 4);
    for (let i = 0; i < noise.length; i++) noise[i] = (i * 37) & 255;
    expect(packWeaponRgba(noise)).toBeNull();
  });
});

describe('phân tích ảnh vũ khí trên máy chủ', () => {
  it('từ chối dữ liệu sai kích thước hoặc rỗng', () => {
    expect(analyzeWeaponPixels(new Uint8Array(10))).toBeNull();
    expect(analyzeWeaponPixels(blankPixels())).toBeNull();
  });

  it('từ chối vũ khí quá ngắn hoặc thiếu mực', () => {
    const short = blankPixels();
    paintRect(short, GRIP.x - 1, GRIP.y - 6, 2, 6, 200, 200, 200); // dài 6 < MIN_LENGTH
    const a1 = analyzeWeaponPixels(short);
    expect(a1?.valid).toBe(false);
    expect(a1?.stats).toBeNull();
  });

  it('tự tính chiều dài, mực, màu và chỉ số giống quy tắc chung', () => {
    const data = blankPixels();
    paintRect(data, GRIP.x - 2, GRIP.y - 70, 4, 62, 220, 100, 50); // cán + lưỡi dài 70
    const a = analyzeWeaponPixels(data);
    expect(a).not.toBeNull();
    expect(a!.lengthPx).toBeCloseTo(70, 0);
    expect(a!.inkPx).toBe(4 * 62);
    expect(a!.inkPx).toBeGreaterThanOrEqual(1);
    expect(a!.lengthPx).toBeGreaterThanOrEqual(MIN_LENGTH);
    expect(a!.valid).toBe(true);
    const expected = weaponStats(a!.lengthPx, beautyScore(data));
    expect(a!.stats).toEqual(expected);
    // Màu chủ đạo ngả cam (R > G > B)
    const r = (a!.color >> 16) & 255;
    const g = (a!.color >> 8) & 255;
    const b = a!.color & 255;
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
  });

  it('vẽ đầy mực vẫn hợp lệ và chỉ số không vượt ±20%', () => {
    const data = blankPixels();
    paintRect(data, 0, 0, 128, 128, 120, 160, 220);
    const a = analyzeWeaponPixels(data);
    expect(a!.inkPx).toBeGreaterThan(1000);
    expect(a!.valid).toBe(true);
    const s = a!.stats!;
    expect(s.range).toBeLessThanOrEqual(34 * 1.2 + 1e-9);
    expect(s.damage).toBeLessThanOrEqual(16 * 1.2 + 1e-9);
    expect(s.damage).toBeLessThan(16);
  });
});
