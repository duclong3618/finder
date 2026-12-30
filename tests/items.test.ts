import { describe, expect, it } from 'vitest';
import {
  ENCHANT_COST,
  ENCHANT_INFO,
  ENCHANT_MAX,
  ENCHANT_MIN,
  ENCHANT_STATS,
  applyEnchant,
  applyRewardTo,
  carryItems,
  defaultProfileData,
  enchantLabel,
  enchantShort,
  enchantTier,
  ITEM_IDS,
  ITEM_INFO,
  ITEM_TUNING,
  MAX_ITEM_STACK,
  MAX_LEVEL,
  levelDmgMul,
  levelFromXp,
  levelHpMul,
  normalizeEnchant,
  normalizeItemCounts,
  normalizeItemId,
  normalizeLevel,
  normalizeProfileData,
  rewardFor,
  rollEnchant,
  totalXpForLevel,
  xpToNext,
} from '../shared/items';

describe('cấp độ nhân vật', () => {
  it('cấp 1 bắt đầu từ 0 XP, cộng dồn XP để lên cấp, tối đa cấp 10', () => {
    expect(levelFromXp(0)).toEqual({ level: 1, into: 0, need: xpToNext(1) });
    const need1 = xpToNext(1);
    expect(levelFromXp(need1 - 1).level).toBe(1);
    expect(levelFromXp(need1).level).toBe(2);
    expect(levelFromXp(need1 + 5)).toEqual({ level: 2, into: 5, need: xpToNext(2) });
    const cap = totalXpForLevel(MAX_LEVEL);
    expect(levelFromXp(cap).level).toBe(MAX_LEVEL);
    expect(levelFromXp(cap + 99999)).toEqual({ level: MAX_LEVEL, into: 0, need: 0 });
    expect(levelFromXp(-50).level).toBe(1);
    expect(levelFromXp(NaN).level).toBe(1);
  });

  it('ngưỡng lên cấp: Lv.1→2 cần 80 XP, Lv.9→10 cần 320 XP, tổng Lv.1→10 cần 1800 XP', () => {
    expect(xpToNext(1)).toBe(80);
    expect(xpToNext(9)).toBe(320);
    expect(totalXpForLevel(MAX_LEVEL)).toBe(1800);
  });

  it('cấp càng cao càng cần nhiều XP hơn', () => {
    for (let l = 1; l < MAX_LEVEL; l++) {
      expect(xpToNext(l + 1)).toBeGreaterThan(xpToNext(l));
    }
  });

  it('mỗi cấp: +2% máu, +1% sát thương, kẹp cấp trong 1..10', () => {
    expect(normalizeLevel(0)).toBe(1);
    expect(normalizeLevel('3')).toBe(3);
    expect(normalizeLevel(99)).toBe(MAX_LEVEL);
    expect(normalizeLevel('abc')).toBe(1);
    expect(levelHpMul(1)).toBe(1);
    expect(levelHpMul(6)).toBeCloseTo(1.1);
    expect(levelHpMul(MAX_LEVEL)).toBeCloseTo(1.18);
    expect(levelDmgMul(1)).toBe(1);
    expect(levelDmgMul(MAX_LEVEL)).toBeCloseTo(1.09);
  });
});

describe('đạo cụ trong trận', () => {
  it('có 3 đạo cụ Né, Núp, Thuốc với giá, hồi chiêu và phím riêng', () => {
    expect([...ITEM_IDS].sort()).toEqual(['dodge', 'hide', 'potion']);
    const keys = ITEM_IDS.map((id) => ITEM_INFO[id].key);
    expect(new Set(keys).size).toBe(3);
    for (const id of ITEM_IDS) {
      const info = ITEM_INFO[id];
      expect(info.cost).toBeGreaterThan(0);
      expect(info.cost).toBeLessThanOrEqual(60);
      expect(info.cd).toBeGreaterThanOrEqual(3);
      expect(info.name.length).toBeGreaterThan(0);
    }
    // Né rẻ nhất nhưng hồi lâu; Núp đắt nhất vì gây khó chịu nhất.
    expect(ITEM_INFO.hide.cost).toBeGreaterThan(ITEM_INFO.potion.cost);
    expect(ITEM_INFO.potion.cost).toBeGreaterThan(ITEM_INFO.dodge.cost);
    expect(ITEM_INFO.hide.cd).toBeGreaterThanOrEqual(ITEM_INFO.dodge.cd);
    expect(ITEM_INFO.dodge.cd).toBeGreaterThanOrEqual(5);
    expect(ITEM_TUNING.potionHeal).toBeCloseTo(0.25);
    expect(ITEM_TUNING.dodgeDist).toBeGreaterThan(40);
    expect(ITEM_TUNING.dodgeInvuln).toBeLessThanOrEqual(0.3);
    expect(ITEM_TUNING.hideDur).toBeLessThanOrEqual(1.5);
  });

  it('giới hạn mang theo mỗi trận: Né 1, Núp 1, Thuốc 2; túi tối đa 9', () => {
    expect(ITEM_INFO.dodge.carry).toBe(1);
    expect(ITEM_INFO.hide.carry).toBe(1);
    expect(ITEM_INFO.potion.carry).toBe(2);
    for (const id of ITEM_IDS) {
      expect(ITEM_INFO[id].carry).toBeLessThan(MAX_ITEM_STACK);
      expect(ITEM_INFO[id].carry).toBeGreaterThan(0);
    }
    expect(carryItems({ dodge: 9, hide: 9, potion: 9 })).toEqual({ dodge: 1, hide: 1, potion: 2 });
    expect(carryItems({ dodge: 1, hide: 0, potion: 2 })).toEqual({ dodge: 1, hide: 0, potion: 2 });
    expect(carryItems({ dodge: -3, hide: NaN, potion: 'x' as unknown as number })).toEqual({
      dodge: 0,
      hide: 0,
      potion: 0,
    });
  });

  it('chuẩn hóa mã đạo cụ và số lượng trong túi', () => {
    expect(normalizeItemId('dodge')).toBe('dodge');
    expect(normalizeItemId('potion')).toBe('potion');
    expect(normalizeItemId('bomb')).toBeNull();
    expect(normalizeItemId(undefined)).toBeNull();
    expect(normalizeItemCounts({ dodge: 2, hide: 99, potion: -3 })).toEqual({
      dodge: 2,
      hide: MAX_ITEM_STACK,
      potion: 0,
    });
    expect(normalizeItemCounts(null)).toEqual({ dodge: 0, hide: 0, potion: 0 });
    expect(normalizeItemCounts({ dodge: 'abc', hide: 1.9 })).toEqual({ dodge: 0, hide: 1, potion: 0 });
  });

  it('thưởng sau trận cân bằng: thắng online 50 XP/35 xu, thua 18/12, hòa 30/22, offline thắng 22/10', () => {
    // (giá trị bên dưới phải khớp shared/items.ts)
    const winOn = rewardFor('win', true);
    const loseOn = rewardFor('lose', true);
    const drawOn = rewardFor('draw', true);
    const winOff = rewardFor('win', false);
    expect(winOn).toEqual({ xp: 50, coins: 35 });
    expect(loseOn).toEqual({ xp: 18, coins: 12 });
    expect(drawOn).toEqual({ xp: 30, coins: 22 });
    expect(winOff).toEqual({ xp: 22, coins: 10 });
    // Thắng online đủ mua 1 đạo cụ Né, không dư dả mua liền nhiều cái.
    expect(winOn.coins).toBeGreaterThanOrEqual(ITEM_INFO.dodge.cost);
    expect(winOn.coins).toBeLessThan(ITEM_INFO.hide.cost);
    expect(winOn.xp).toBeGreaterThan(loseOn.xp);
    expect(drawOn.xp).toBeGreaterThan(loseOn.xp);
    expect(winOn.coins).toBeGreaterThan(winOff.coins);
    for (const r of [winOn, loseOn, drawOn, winOff, rewardFor('lose', false)]) {
      expect(r.xp).toBeGreaterThan(0);
      expect(r.coins).toBeGreaterThan(0);
    }
  });
});

describe('phù phép vũ khí (rèn ngẫu nhiên)', () => {
  const base = { range: 34, cooldown: 0.5, damage: 16, knockback: 80, speed: 92, hp: 120 };

  it('có 5 dòng phù phép, giá rèn và giá trị trong khoảng cho phép', () => {
    expect(ENCHANT_STATS.length).toBe(5);
    for (const stat of ENCHANT_STATS) {
      expect(ENCHANT_INFO[stat].name.length).toBeGreaterThan(0);
      expect(ENCHANT_INFO[stat].desc(6)).toContain('6%');
    }
    expect(ENCHANT_COST).toBe(40);
    expect(ENCHANT_MIN).toBe(3);
    expect(ENCHANT_MAX).toBe(12);
  });

  it('chuẩn hóa phù phép: mã lạ trả về null, giá trị bị kẹp 3..12', () => {
    expect(normalizeEnchant({ stat: 'damage', value: 6 })).toEqual({ stat: 'damage', value: 6 });
    expect(normalizeEnchant({ stat: 'hp', value: 99 })).toEqual({ stat: 'hp', value: ENCHANT_MAX });
    expect(normalizeEnchant({ stat: 'speed', value: 0 })).toEqual({ stat: 'speed', value: ENCHANT_MIN });
    expect(normalizeEnchant({ stat: 'luck', value: 5 })).toBeNull();
    expect(normalizeEnchant({ stat: 'range', value: 'abc' })).toBeNull();
    expect(normalizeEnchant(null)).toBeNull();
    expect(normalizeEnchant(undefined)).toBeNull();
    expect(normalizeEnchant('damage')).toBeNull();
  });

  it('rèn ngẫu nhiên theo rng: đủ 3 bậc Thường, Hiếm, Cực phẩm', () => {
    const seq = (arr: number[]) => {
      let i = 0;
      return () => arr[i++ % arr.length];
    };
    expect(rollEnchant(seq([0, 0, 0]))).toEqual({ stat: 'damage', value: 3 });
    expect(rollEnchant(seq([0.5, 0.7, 0.5]))).toEqual({ stat: 'cooldown', value: 6 });
    expect(rollEnchant(seq([0.99, 0.95, 0.99]))).toEqual({ stat: 'hp', value: 10 });
    // Chạy nhiều lần với bộ sinh giả ngẫu nhiên có hạt giống: luôn ra mã hợp lệ, giá trị 3..10
    let seed = 12345;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const seen = new Set<string>();
    for (let i = 0; i < 400; i++) {
      const e = rollEnchant(rng);
      expect(ENCHANT_STATS).toContain(e.stat);
      expect(Number.isInteger(e.value)).toBe(true);
      expect(e.value).toBeGreaterThanOrEqual(3);
      expect(e.value).toBeLessThanOrEqual(10);
      seen.add(e.stat);
    }
    expect(seen.size).toBe(5);
    expect(enchantTier(3)).toBe('Thường');
    expect(enchantTier(5)).toBe('Hiếm');
    expect(enchantTier(8)).toBe('Cực phẩm');
  });

  it('cộng phù phép vào chỉ số vũ khí, không sửa chỉ số gốc', () => {
    expect(applyEnchant(base, null)).toEqual(base);
    expect(applyEnchant(base, undefined)).toEqual(base);
    expect(applyEnchant(base, { stat: 'damage', value: 10 }).damage).toBeCloseTo(17.6);
    expect(applyEnchant(base, { stat: 'range', value: 6 }).range).toBeCloseTo(36.04);
    expect(applyEnchant(base, { stat: 'cooldown', value: 8 }).cooldown).toBeCloseTo(0.46);
    expect(applyEnchant(base, { stat: 'speed', value: 6 }).speed).toBeCloseTo(97.52);
    expect(applyEnchant(base, { stat: 'hp', value: 10 }).hp).toBe(132);
    const out = applyEnchant(base, { stat: 'damage', value: 12 });
    expect(out.damage).toBeCloseTo(17.92);
    expect(out.hp).toBe(120);
    expect(base.damage).toBe(16);
    expect(applyEnchant(base, { stat: 'luck', value: 9 } as never)).toEqual(base);
  });

  it('nhãn hiển thị phù phép đầy đủ và ngắn gọn', () => {
    expect(enchantLabel(null)).toBe('Chưa phù phép');
    expect(enchantLabel({ stat: 'damage', value: 6 })).toBe('Sắc bén · +6% sát thương (Hiếm)');
    expect(enchantLabel({ stat: 'cooldown', value: 9 })).toBe('Nhanh tay · -9% hồi chiêu (Cực phẩm)');
    expect(enchantShort({ stat: 'hp', value: 4 })).toBe('Bền bỉ +4% máu tối đa');
    expect(enchantShort(null)).toBe('');
  });
});

describe('hồ sơ người chơi', () => {
  it('hồ sơ mặc định và chuẩn hóa dữ liệu lỗi', () => {
    const d = defaultProfileData();
    expect(d).toEqual({ xp: 0, coins: 70, items: { dodge: 1, hide: 1, potion: 1 }, enchant: null, rp: 0, name: '' });
    expect(normalizeProfileData(null)).toEqual(d);
    const p = normalizeProfileData({
      xp: -5,
      coins: 9e9,
      items: { dodge: 99, hide: -2, potion: 2.7 },
      enchant: { stat: 'damage', value: 99 },
    });
    expect(p.xp).toBe(0);
    expect(p.coins).toBe(999999);
    expect(p.items).toEqual({ dodge: 9, hide: 0, potion: 2 });
    expect(p.enchant).toEqual({ stat: 'damage', value: 12 });
    expect(p.rp).toBe(0);
    expect(p.name).toBe('');
  });

  it('cộng thưởng vào hồ sơ và báo lên cấp', () => {
    const p = defaultProfileData();
    const a = applyRewardTo(p, { xp: 80, coins: 10 });
    expect(a.levelBefore).toBe(1);
    expect(a.levelAfter).toBe(2);
    expect(a.leveledUp).toBe(true);
    expect(p.xp).toBe(80);
    expect(p.coins).toBe(80);
    const b = applyRewardTo(p, { xp: 0, coins: 0 });
    expect(b.leveledUp).toBe(false);
    expect(b.levelAfter).toBe(2);
  });
});
