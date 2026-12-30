import { describe, expect, it } from 'vitest';
import {
  BASE_STATS,
  GRIP,
  INK_EFFECTS,
  INK_EFFECT_INFO,
  KIND_INFO,
  KIND_PASSIVE,
  SKILL_KITS,
  WEAPON_KINDS,
  STAT_LIMIT,
  aimRange,
  inkFactor,
  lengthFactor,
  modifyDamage,
  modifyKnockback,
  moveSpeed,
  normalizeInkEffect,
  normalizeKind,
  resolveSkillEffect,
  skillEffectOf,
  skillKit,
  skillReach,
  weaponStats,
} from '../shared/weapon';

describe('chỉ số vũ khí tự vẽ', () => {
  it('mọi chỉ số chỉ lệch trong khoảng ±20% so với mức chuẩn', () => {
    const keys = ['range', 'cooldown', 'damage', 'knockback', 'speed'] as const;
    for (let len = 0; len <= 140; len += 7) {
      for (let beauty = 0; beauty <= 1.001; beauty += 0.2) {
        const s = weaponStats(len, beauty);
        for (const key of keys) {
          const ratio = s[key] / BASE_STATS[key];
          expect(ratio).toBeGreaterThanOrEqual(1 - STAT_LIMIT - 1e-9);
          expect(ratio).toBeLessThanOrEqual(1 + STAT_LIMIT + 1e-9);
        }
        expect(s.hp).toBe(BASE_STATS.hp);
      }
    }
  });

  it('vũ khí dài hơn thì tầm xa hơn nhưng ra đòn chậm hơn', () => {
    const short = weaponStats(20, 300);
    const long = weaponStats(90, 300);
    expect(long.range).toBeGreaterThan(short.range);
    expect(long.cooldown).toBeGreaterThan(short.cooldown);
  });

  it('nhiều mực thì sát thương và đẩy lùi cao hơn', () => {
    const thin = weaponStats(70, inkFactor(200));
    const thick = weaponStats(70, inkFactor(1200));
    expect(thick.damage).toBeGreaterThan(thin.damage);
    expect(thick.knockback).toBeGreaterThan(thin.knockback);
  });

  it('hệ số chiều dài và mực luôn nằm trong [0, 1]', () => {
    expect(lengthFactor(0)).toBe(0);
    expect(lengthFactor(GRIP.y)).toBe(1);
    expect(lengthFactor(999)).toBe(1);
    expect(inkFactor(-10)).toBe(0);
    expect(inkFactor(600)).toBeCloseTo(0.5);
    expect(inkFactor(5000)).toBe(1);
  });

  it('máu tối đa theo loại vũ khí: cung thấp hơn, rìu cao hơn', () => {
    const sword = weaponStats(60, 600, 'sword');
    expect(weaponStats(60, 600, 'bow').hp).toBeLessThan(sword.hp);
    expect(weaponStats(60, 600, 'axe').hp).toBeGreaterThan(sword.hp);
    expect(weaponStats(60, 600, 'trident').hp).toBeGreaterThanOrEqual(sword.hp);
    expect(KIND_INFO.bow.hpMul).toBeLessThan(1);
  });
});

describe('8 loại vũ khí và bộ chiêu', () => {
  it('có đủ 8 loại: cung, kiếm, rìu, giáo, đinh ba, ngựa đồng, trọng kích, pháp sư', () => {
    expect([...WEAPON_KINDS].sort()).toEqual(['axe', 'bow', 'horse', 'mace', 'mage', 'spear', 'sword', 'trident']);
    expect(normalizeKind('bow')).toBe('bow');
    expect(normalizeKind('trident')).toBe('trident');
    expect(normalizeKind('horse')).toBe('horse');
    expect(normalizeKind('mace')).toBe('mace');
    expect(normalizeKind('búa')).toBe('sword');
    expect(normalizeKind(undefined)).toBe('sword');
  });

  it('mỗi loại có 4 chiêu: 3 chiêu thường và 1 chiêu cuối hồi lâu', () => {
    const s = weaponStats(60, 600);
    for (const kind of WEAPON_KINDS) {
      const kit = skillKit(kind);
      expect(kit).toHaveLength(4);
      expect(kit[3].ult).toBe(true);
      expect(kit[0].ult).toBeUndefined();
      for (const def of kit) {
        expect(def.cd(s)).toBeGreaterThan(0);
        expect(def.name.length).toBeGreaterThan(0);
        if (def.id === 'spin' || def.id === 'slam' || def.id === 'rain') {
          expect(def.radius(s)).toBeGreaterThan(0);
        } else {
          expect(def.reach(s)).toBeGreaterThan(0);
        }
      }
      // Chiêu cuối hồi lâu hơn hẳn chiêu thường
      expect(kit[3].cd(s)).toBeGreaterThan(kit[0].cd(s) * 5);
    }
  });

  it('mỗi loại có bộ chiêu khác nhau (tên chiêu cuối riêng)', () => {
    const ults = WEAPON_KINDS.map((k) => SKILL_KITS[k][3].name);
    expect(new Set(ults).size).toBe(WEAPON_KINDS.length);
    expect(SKILL_KITS.sword[3].name).toBe('Thiên Kiếm Trảm');
    expect(SKILL_KITS.bow[3].name).toBe('Xuyên Vân Tiễn');
    expect(SKILL_KITS.axe[3].name).toBe('Địa Chấn Bổ');
    expect(SKILL_KITS.spear[3].name).toBe('Bách Xuyên Thích');
    expect(SKILL_KITS.trident[3].name).toBe('Hải Triều Nộ');
    expect(SKILL_KITS.horse[3].name).toBe('Vạn Mã Bôn Đằng');
    expect(SKILL_KITS.mace[3].name).toBe('Thiên Thạch Kích');
    expect(SKILL_KITS.mage[0].name).toBe('Cầu lửa');
    expect(SKILL_KITS.mage[3].name).toBe('Thiên Thạch');
    expect(SKILL_KITS.mage[3].cd(BASE_STATS)).toBe(22);
  });

  it('pháp sư: cầu lửa xuyên, dịch chuyển, vòng băng, thiên thạch và tự nhắm xa', () => {
    const kit = skillKit('mage');
    expect(kit.map((k) => k.id)).toEqual(['shot', 'dash', 'spin', 'rain']);
    expect(kit[0].pierce).toBe(true);
    expect(kit[1].damageMul).toBe(0);
    expect(kit[2].radius(BASE_STATS)).toBeGreaterThan(20);
    expect(kit[3].ult).toBe(true);
    expect(kit[3].delay).toBeGreaterThan(0);
    const s = weaponStats(60, 600, 'mage');
    expect(s.hp).toBe(Math.round(BASE_STATS.hp * 0.9));
    expect(aimRange(s, 'mage')).toBeGreaterThan(aimRange(s, 'sword'));
    expect(KIND_PASSIVE.mageSlowFactor).toBeLessThan(1);
    expect(KIND_PASSIVE.mageSlowDur).toBeGreaterThan(0);
  });

  it('ngựa đồng: húc, phi nước đại, vó sắt, chiêu cuối lao xuyên và chạy nhanh hơn', () => {
    const kit = skillKit('horse');
    expect(kit.map((k) => k.id)).toEqual(['thrust', 'dash', 'spin', 'dash']);
    expect(kit[3].ult).toBe(true);
    expect(kit[3].damageMul).toBeGreaterThanOrEqual(1.8);
    const s = weaponStats(60, 600);
    expect(kit[1].reach(s)).toBeGreaterThan(kit[0].reach(s));
    expect(moveSpeed(s, 'horse')).toBeCloseTo(s.speed * 1.12);
    expect(moveSpeed(s, 'sword')).toBeCloseTo(s.speed);
  });

  it('trọng kích: máu cao nhất, đập búa, chiêu cuối đập đất, xuyên nội tại Kiếm sĩ', () => {
    const kit = skillKit('mace');
    expect(kit.map((k) => k.id)).toEqual(['swing', 'dash', 'spin', 'slam']);
    expect(kit[3].ult).toBe(true);
    const s = weaponStats(60, 600, 'mace');
    expect(s.hp).toBe(Math.round(120 * 1.15));
    expect(s.hp).toBeGreaterThan(weaponStats(60, 600, 'axe').hp);
    expect(kit[3].radius(s)).toBeGreaterThan(kit[2].radius(s));
    // +10% sát thương và không bị giảm 20% khi đánh Kiếm sĩ ở cự ly gần
    expect(modifyDamage('mace', 'sword', 100, 30)).toBeCloseTo(110);
    expect(modifyDamage('mace', 'axe', 100, 50)).toBeCloseTo(110);
    // Kiếm sĩ vẫn được giảm sát thương trước các loại khác
    expect(modifyDamage('trident', 'sword', 100, 30)).toBeCloseTo(108 * 0.8);
  });

  it('cung bắn đạn, cung thủ có chiêu lộn lùi và mưa tên', () => {
    const bow = skillKit('bow');
    expect(bow[0].id).toBe('shot');
    expect(bow[1].id).toBe('dash');
    expect(bow[1].backward).toBe(true);
    expect(bow[1].damageMul).toBe(0);
    expect(bow[2].id).toBe('rain');
    expect(bow[3].id).toBe('shot');
    expect(bow[3].pierce).toBe(true);
    const s = weaponStats(60, 600);
    // Tầm bắn tầm trung, không phủ hết sân (sân rộng 640 px)
    expect(bow[0].reach(s)).toBeGreaterThan(100);
    expect(bow[0].reach(s)).toBeLessThan(170);
    expect(bow[0].speed).toBeLessThanOrEqual(300);
    expect(bow[3].reach(s)).toBeLessThanOrEqual(340);
    expect(bow[3].speed).toBeLessThanOrEqual(460);
  });

  it('các loại cận chiến dùng đòn quét, đâm, xoáy hoặc đập đất', () => {
    const s = weaponStats(60, 600);
    expect(skillKit('axe')[3].id).toBe('slam');
    expect(skillKit('trident')[3].id).toBe('slam');
    expect(skillKit('spear')[0].id).toBe('thrust');
    expect(skillKit('trident')[0].id).toBe('thrust');
    // Giáo có tầm đâm xa hơn nhờ nội tại
    const spear = skillKit('spear')[0];
    expect(skillReach('spear', spear, s)).toBeCloseTo(s.range * 1.45 * KIND_PASSIVE.spearReachMul);
    expect(skillReach('sword', skillKit('sword')[0], s)).toBeCloseTo(s.range);
  });
});

describe('nội tại từng loại vũ khí', () => {
  it('cung thủ đứng xa đau hơn, tối đa +25%', () => {
    const near = modifyDamage('bow', 'axe', 100, 0);
    const far = modifyDamage('bow', 'axe', 100, KIND_PASSIVE.bowFarDist);
    const veryFar = modifyDamage('bow', 'axe', 100, 5000);
    expect(near).toBe(100);
    expect(far).toBeCloseTo(125);
    expect(veryFar).toBeCloseTo(125);
  });

  it('kiếm sĩ áp sát giảm 20% sát thương phải chịu, xa hơn thì không', () => {
    expect(modifyDamage('axe', 'sword', 100, 30)).toBeCloseTo(80);
    expect(modifyDamage('axe', 'sword', 100, 80)).toBeCloseTo(100);
  });

  it('đinh ba +8% sát thương, rìu đẩy lùi mạnh hơn 20%', () => {
    expect(modifyDamage('trident', 'axe', 100, 50)).toBeCloseTo(108);
    expect(modifyKnockback('axe', 100)).toBeCloseTo(120);
    expect(modifyKnockback('sword', 100)).toBeCloseTo(100);
  });
});

describe('mực đặc biệt và hiệu ứng chiêu', () => {
  it('có đủ 6 mực đặc biệt, mực lạ thì về Thường', () => {
    expect([...INK_EFFECTS]).toEqual(['none', 'glow', 'rainbow', 'fire', 'ice', 'electric']);
    for (const e of INK_EFFECTS) expect(INK_EFFECT_INFO[e].name.length).toBeGreaterThan(0);
    expect(normalizeInkEffect('fire')).toBe('fire');
    expect(normalizeInkEffect('ice')).toBe('ice');
    expect(normalizeInkEffect('bogus')).toBe('none');
    expect(normalizeInkEffect(undefined)).toBe('none');
    expect(normalizeInkEffect(42)).toBe('none');
  });

  it('chọn mực đặc biệt thì hiệu ứng chiêu theo đúng mực đó', () => {
    expect(resolveSkillEffect('fire', 0x4f9de0)).toBe('fire');
    expect(resolveSkillEffect('ice', 0xe2574c)).toBe('ice');
    expect(resolveSkillEffect('electric', 0xcfd8ea)).toBe('electric');
    expect(resolveSkillEffect('glow', 0xcfd8ea)).toBe('glow');
    expect(resolveSkillEffect('rainbow', 0xcfd8ea)).toBe('rainbow');
  });

  it('mực Thường thì đoán hiệu ứng theo màu chủ đạo', () => {
    expect(resolveSkillEffect('none', 0xe2574c)).toBe('fire'); // đỏ
    expect(resolveSkillEffect('none', 0xff8c42)).toBe('fire'); // cam
    expect(resolveSkillEffect('none', 0xffd166)).toBe('glow'); // vàng
    expect(resolveSkillEffect('none', 0x4f9de0)).toBe('ice'); // xanh lam
    expect(resolveSkillEffect('none', 0x3ec6b3)).toBe('ice'); // xanh ngọc
    expect(resolveSkillEffect('none', 0x9b6be0)).toBe('electric'); // tím
    expect(resolveSkillEffect('none', 0xcfd8ea)).toBe('none'); // xám thép
    expect(resolveSkillEffect('none', 0x8f5e34)).toBe('none'); // nâu gỗ
    expect(resolveSkillEffect('none', 0x5fd06a)).toBe('none'); // lục
    expect(resolveSkillEffect(undefined, 0xe2574c)).toBe('fire');
  });

  it('skillEffectOf đọc hiệu ứng từ vũ khí, thiếu hiệu ứng thì đoán theo màu', () => {
    expect(skillEffectOf({ effect: 'glow', color: 0xe2574c })).toBe('glow');
    expect(skillEffectOf({ color: 0xe2574c })).toBe('fire');
    expect(skillEffectOf({ effect: 'bogus', color: 0xcfd8ea })).toBe('none');
  });
});
