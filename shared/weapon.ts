// Quy tắc chung cho vũ khí tự vẽ. Dùng ở máy người chơi và máy chủ phòng.

export const CANVAS_SIZE = 128;
export const GRIP = { x: 64, y: 112 } as const;

export const MIN_INK = 40;
export const MIN_LENGTH = 14;

export interface WeaponStats {
  /** Tầm đánh của đòn thường (px trong game). */
  range: number;
  /** Thời gian hồi giữa hai đòn thường (giây). */
  cooldown: number;
  /** Sát thương đòn thường. */
  damage: number;
  /** Lực đẩy lùi ban đầu (px/giây). */
  knockback: number;
  /** Tốc độ di chuyển (px/giây). */
  speed: number;
  /** Máu tối đa. */
  hp: number;
}

/** Mức chuẩn. Chỉ số lệch +-20% so với mức này, riêng sát thương tối đa +40%. */
export const BASE_STATS: WeaponStats = {
  range: 34,
  cooldown: 0.5,
  damage: 16,
  knockback: 80,
  speed: 92,
  hp: 120,
};

/** Biên độ lệch tối đa so với mức chuẩn. */
export const STAT_LIMIT = 0.2;

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

/** 0 = ngắn nhất, 1 = dài nhất (chạm đỉnh khung vẽ). */
export function lengthFactor(lengthPx: number): number {
  return clamp01((lengthPx - MIN_LENGTH) / (GRIP.y - 12 - MIN_LENGTH));
}

/**
 * Chấm độ đẹp 0..1 từ ảnh RGBA 128x128. Máy không hiểu thẩm mỹ, chỉ đo vài dấu hiệu:
 * phối nhiều màu, đối xứng trái/phải, nét liền một khối, có hình dáng (không tô kín), đủ chi tiết.
 */
export function beautyScore(data: Uint8Array | Uint8ClampedArray): number {
  const N = CANVAS_SIZE;
  const on = (i: number): boolean => data[i * 4 + 3] > 127;
  const colors = new Map<number, number>();
  let ink = 0;
  let mirrored = 0;
  let minX = N, maxX = 0, minY = N, maxY = 0;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      if (!on(i)) continue;
      ink++;
      const key = (data[i * 4] << 16) | (data[i * 4 + 1] << 8) | data[i * 4 + 2];
      colors.set(key, (colors.get(key) ?? 0) + 1);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
  }
  if (ink === 0) return 0;
  // Đối xứng quanh trục giữa của chính hình vẽ (lệch 2 px vẫn tính).
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (!on(y * N + x)) continue;
      const m = minX + maxX - x;
      for (let d = -2; d <= 2; d++) {
        if (m + d >= 0 && m + d < N && on(y * N + m + d)) {
          mirrored++;
          break;
        }
      }
    }
  }
  // Khối liền lớn nhất (chấm rải rác bị trừ điểm).
  const seen = new Uint8Array(N * N);
  let biggest = 0;
  for (let start = 0; start < N * N; start++) {
    if (seen[start] || !on(start)) continue;
    seen[start] = 1;
    const stack = [start];
    let size = 0;
    while (stack.length) {
      const i = stack.pop()!;
      size++;
      const x = i % N;
      for (const j of [x > 0 ? i - 1 : -1, x < N - 1 ? i + 1 : -1, i - N, i + N]) {
        if (j >= 0 && j < N * N && !seen[j] && on(j)) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    biggest = Math.max(biggest, size);
  }
  const palette = [...colors.values()].filter((c) => c >= ink * 0.03).length;
  const fill = ink / ((maxX - minX + 1) * (maxY - minY + 1));
  // Tô kín khung chữ nhật thì gần như không có hình dáng.
  const shape = clamp01((0.95 - fill) / 0.35);
  const detail = clamp01(ink / 700);
  const score =
    0.4 * clamp01((palette - 1) / 3) + 0.3 * (mirrored / ink) + 0.3 * clamp01((biggest / ink - 0.5) / 0.5);
  const clean = 0.3 + 0.7 * (biggest / ink);
  return clamp01(score * (0.3 + 0.7 * shape) * (0.4 + 0.6 * detail) * clean);
}

/* ---------- Loại vũ khí ---------- */

export type WeaponKind = 'sword' | 'bow' | 'axe' | 'spear' | 'trident' | 'horse' | 'mace';

export const WEAPON_KINDS: readonly WeaponKind[] = [
  'sword',
  'bow',
  'axe',
  'spear',
  'trident',
  'horse',
  'mace',
];

export interface KindInfo {
  /** Tên chức nghiệp. */
  name: string;
  /** Vũ khí chính. */
  role: string;
  icon: string;
  passive: string;
  /** Hệ số máu tối đa. */
  hpMul: number;
  /** Câu giới thiệu ngắn. */
  blurb: string;
}

export const KIND_INFO: Record<WeaponKind, KindInfo> = {
  sword: {
    name: 'Kiếm sĩ',
    role: 'Kiếm',
    icon: '⚔',
    passive: 'Áp sát: giảm 20% sát thương phải chịu',
    hpMul: 1,
    blurb: 'Cân bằng, vào đòn nhanh, chém quét rộng.',
  },
  bow: {
    name: 'Cung thủ',
    role: 'Cung',
    icon: '🏹',
    passive: 'Đứng xa: sát thương tăng, xa nhất +25%',
    hpMul: 0.85,
    blurb: 'Bắn tên tầm trung, lộn né, mưa tên.',
  },
  axe: {
    name: 'Chiến binh rìu',
    role: 'Rìu',
    icon: '🪓',
    passive: 'Đẩy lùi mạnh hơn 20%',
    hpMul: 1.1,
    blurb: 'Chậm nhưng nặng, bổ rìu đẩy lùi cực mạnh.',
  },
  spear: {
    name: 'Thương sĩ',
    role: 'Giáo',
    icon: '🗡',
    passive: 'Tầm đánh xa hơn 12%',
    hpMul: 1,
    blurb: 'Đâm tầm dài, quét giáo rộng.',
  },
  trident: {
    name: 'Hải vương',
    role: 'Đinh ba',
    icon: '♆',
    passive: 'Mọi đòn gây thêm 8% sát thương',
    hpMul: 1.05,
    blurb: 'Ba mũi đinh ba, xoáy nước, gọi sóng lớn.',
  },
  horse: {
    name: 'Kỵ sĩ đồng',
    role: 'Ngựa đồng',
    icon: '♞',
    passive: 'Tốc chạy +12%',
    hpMul: 1,
    blurb: 'Ngựa đồng lao húc, phi nước đại, vó sắt.',
  },
  mace: {
    name: 'Trọng binh',
    role: 'Trọng kích',
    icon: '🔨',
    passive: 'Bỏ qua giảm sát thương áp sát của Kiếm sĩ, +10% sát thương',
    hpMul: 1.15,
    blurb: 'Chậm, máu nhiều, đập búa nặng và đẩy lùi rất mạnh.',
  },
};

export function normalizeKind(raw: unknown): WeaponKind {
  return typeof raw === 'string' && (WEAPON_KINDS as readonly string[]).includes(raw)
    ? (raw as WeaponKind)
    : 'sword';
}

/**
 * Tính chỉ số từ hình vẽ.
 * Dài -> tầm xa, ra đòn chậm. Ngắn -> ra đòn nhanh.
 * Vẽ càng đẹp (beauty 0..1) -> sát thương (-20%..+40%) và đẩy lùi (-20%..+20%) càng cao. Mực không giới hạn.
 * Máu tối đa lấy theo loại vũ khí.
 */
export function weaponStats(lengthPx: number, beauty: number, kind: WeaponKind = 'sword'): WeaponStats {
  const L = lengthFactor(lengthPx);
  const B = clamp01(beauty);
  return {
    range: BASE_STATS.range * (1 - STAT_LIMIT + 2 * STAT_LIMIT * L),
    cooldown: BASE_STATS.cooldown * (1 - STAT_LIMIT + 2 * STAT_LIMIT * L),
    damage: BASE_STATS.damage * (1 - STAT_LIMIT + 3 * STAT_LIMIT * B),
    knockback: BASE_STATS.knockback * (1 - STAT_LIMIT + 2 * STAT_LIMIT * B),
    speed: BASE_STATS.speed,
    hp: Math.round(BASE_STATS.hp * KIND_INFO[kind].hpMul),
  };
}

/* ---------- Chiêu thức theo loại vũ khí ---------- */

export type SkillAction = 'swing' | 'thrust' | 'dash' | 'spin' | 'slam' | 'shot' | 'rain';

export interface SkillDef {
  id: SkillAction;
  name: string;
  /** Phím tắt bàn phím. */
  key1: string;
  key2: string;
  damageMul: number;
  knockbackMul: number;
  cd: (s: WeaponStats) => number;
  /** Chiều dài đòn / quãng lướt / tầm bay của đạn. */
  reach: (s: WeaponStats) => number;
  /** Bề ngang vùng trúng (đòn thẳng, đạn). */
  halfWidth: number;
  /** Bán kính vòng tròn (xoáy, đập đất, mưa tên). */
  radius: (s: WeaponStats) => number;
  /** Tốc độ đạn (px/giây). */
  speed?: number;
  /** Đạn xuyên qua mục tiêu. */
  pierce?: boolean;
  /** Lướt lùi về sau thay vì lao tới. */
  backward?: boolean;
  /** Độ trễ trước khi mưa tên rơi (giây). */
  delay?: number;
  /** Chiêu cuối: hồi lâu, hiệu ứng lớn. */
  ult?: boolean;
}

const noRadius = (): number => 0;

function skill(def: SkillDef): SkillDef {
  return def;
}

/**
 * Bộ 4 chiêu của từng loại vũ khí: [đòn thường, chiêu 2, chiêu 3, chiêu cuối].
 * Máy khách, sân offline và máy chủ phòng đều đọc chung bảng này.
 */
export const SKILL_KITS: Record<WeaponKind, SkillDef[]> = {
  sword: [
    skill({
      id: 'swing',
      name: 'Chém',
      key1: 'J',
      key2: '1',
      damageMul: 1,
      knockbackMul: 1,
      cd: (s) => s.cooldown,
      reach: (s) => s.range,
      halfWidth: 11,
      radius: noRadius,
    }),
    skill({
      id: 'dash',
      name: 'Lướt chém',
      key1: 'K',
      key2: '2',
      damageMul: 0.75,
      knockbackMul: 1,
      cd: () => 4,
      reach: (s) => 44 + s.range * 0.5,
      halfWidth: 12,
      radius: noRadius,
    }),
    skill({
      id: 'spin',
      name: 'Xoáy kiếm',
      key1: 'L',
      key2: '3',
      damageMul: 1.25,
      knockbackMul: 1.15,
      cd: () => 8,
      reach: () => 0,
      halfWidth: 0,
      radius: (s) => 20 + s.range * 0.8,
    }),
    skill({
      id: 'swing',
      name: 'Thiên Kiếm Trảm',
      key1: 'U',
      key2: '4',
      damageMul: 2.2,
      knockbackMul: 1.8,
      cd: () => 22,
      reach: (s) => 30 + s.range * 2.6,
      halfWidth: 26,
      radius: noRadius,
      ult: true,
    }),
  ],
  bow: [
    skill({
      id: 'shot',
      name: 'Bắn tên',
      key1: 'J',
      key2: '1',
      damageMul: 0.95,
      knockbackMul: 0.7,
      cd: (s) => s.cooldown * 1.1,
      // Tầm trung: khoảng 125–160 px (trước đây 215–260 px, quá mạnh).
      reach: (s) => s.range * 2.4 + 60,
      halfWidth: 6,
      radius: noRadius,
      speed: 300,
    }),
    skill({
      id: 'dash',
      name: 'Lộn né',
      key1: 'K',
      key2: '2',
      damageMul: 0,
      knockbackMul: 0,
      cd: () => 4.2,
      reach: () => 66,
      halfWidth: 0,
      radius: noRadius,
      backward: true,
    }),
    skill({
      id: 'rain',
      name: 'Mưa tên',
      key1: 'L',
      key2: '3',
      damageMul: 1.1,
      knockbackMul: 0.8,
      cd: () => 10,
      reach: () => 0,
      halfWidth: 0,
      radius: () => 38,
      delay: 0.45,
    }),
    skill({
      id: 'shot',
      name: 'Xuyên Vân Tiễn',
      key1: 'U',
      key2: '4',
      damageMul: 1.85,
      knockbackMul: 1.5,
      cd: () => 22,
      reach: () => 330,
      halfWidth: 11,
      radius: noRadius,
      speed: 460,
      pierce: true,
      ult: true,
    }),
  ],
  axe: [
    skill({
      id: 'swing',
      name: 'Bổ rìu',
      key1: 'J',
      key2: '1',
      damageMul: 1.15,
      knockbackMul: 1.15,
      cd: (s) => s.cooldown * 1.15,
      reach: (s) => s.range * 1.02,
      halfWidth: 14,
      radius: noRadius,
    }),
    skill({
      id: 'dash',
      name: 'Lao bổ',
      key1: 'K',
      key2: '2',
      damageMul: 0.9,
      knockbackMul: 1.3,
      cd: () => 4.5,
      reach: (s) => 38 + s.range * 0.45,
      halfWidth: 14,
      radius: noRadius,
    }),
    skill({
      id: 'spin',
      name: 'Xoay rìu',
      key1: 'L',
      key2: '3',
      damageMul: 1.35,
      knockbackMul: 1.25,
      cd: () => 8,
      reach: () => 0,
      halfWidth: 0,
      radius: (s) => 18 + s.range * 0.78,
    }),
    skill({
      id: 'slam',
      name: 'Địa Chấn Bổ',
      key1: 'U',
      key2: '4',
      damageMul: 1.9,
      knockbackMul: 2,
      cd: () => 22,
      reach: () => 0,
      halfWidth: 0,
      radius: (s) => 34 + s.range * 1.5,
      ult: true,
    }),
  ],
  spear: [
    skill({
      id: 'thrust',
      name: 'Đâm giáo',
      key1: 'J',
      key2: '1',
      damageMul: 1,
      knockbackMul: 0.9,
      cd: (s) => s.cooldown * 0.95,
      reach: (s) => s.range * 1.45,
      halfWidth: 7,
      radius: noRadius,
    }),
    skill({
      id: 'dash',
      name: 'Lướt đâm',
      key1: 'K',
      key2: '2',
      damageMul: 0.85,
      knockbackMul: 1,
      cd: () => 4,
      reach: (s) => 52 + s.range * 0.65,
      halfWidth: 10,
      radius: noRadius,
    }),
    skill({
      id: 'swing',
      name: 'Quét giáo',
      key1: 'L',
      key2: '3',
      damageMul: 1.15,
      knockbackMul: 1.25,
      cd: () => 7,
      reach: (s) => s.range * 1.25,
      halfWidth: 20,
      radius: noRadius,
    }),
    skill({
      id: 'thrust',
      name: 'Bách Xuyên Thích',
      key1: 'U',
      key2: '4',
      damageMul: 2.3,
      knockbackMul: 1.6,
      cd: () => 22,
      reach: (s) => 20 + s.range * 3.2,
      halfWidth: 12,
      radius: noRadius,
      ult: true,
    }),
  ],
  trident: [
    skill({
      id: 'thrust',
      name: 'Đâm ba mũi',
      key1: 'J',
      key2: '1',
      damageMul: 1.05,
      knockbackMul: 1,
      cd: (s) => s.cooldown,
      reach: (s) => s.range * 1.3,
      halfWidth: 10,
      radius: noRadius,
    }),
    skill({
      id: 'dash',
      name: 'Lướt sóng',
      key1: 'K',
      key2: '2',
      damageMul: 0.8,
      knockbackMul: 1,
      cd: () => 4,
      reach: (s) => 46 + s.range * 0.55,
      halfWidth: 13,
      radius: noRadius,
    }),
    skill({
      id: 'spin',
      name: 'Xoáy nước',
      key1: 'L',
      key2: '3',
      damageMul: 1.25,
      knockbackMul: 1.2,
      cd: () => 8,
      reach: () => 0,
      halfWidth: 0,
      radius: (s) => 24 + s.range * 0.85,
    }),
    skill({
      id: 'slam',
      name: 'Hải Triều Nộ',
      key1: 'U',
      key2: '4',
      damageMul: 1.85,
      knockbackMul: 2,
      cd: () => 22,
      reach: () => 0,
      halfWidth: 0,
      radius: (s) => 40 + s.range * 1.6,
      ult: true,
    }),
  ],
  horse: [
    skill({
      id: 'thrust',
      name: 'Húc đồng',
      key1: 'J',
      key2: '1',
      damageMul: 1.05,
      knockbackMul: 1.15,
      cd: (s) => s.cooldown * 0.95,
      reach: (s) => s.range * 1.25,
      halfWidth: 12,
      radius: noRadius,
    }),
    skill({
      id: 'dash',
      name: 'Phi nước đại',
      key1: 'K',
      key2: '2',
      damageMul: 0.95,
      knockbackMul: 1.1,
      cd: () => 4.5,
      reach: (s) => 70 + s.range * 0.7,
      halfWidth: 14,
      radius: noRadius,
    }),
    skill({
      id: 'spin',
      name: 'Vó ngựa sắt',
      key1: 'L',
      key2: '3',
      damageMul: 1.2,
      knockbackMul: 1.35,
      cd: () => 8,
      reach: () => 0,
      halfWidth: 0,
      radius: (s) => 22 + s.range * 0.78,
    }),
    skill({
      id: 'dash',
      name: 'Vạn Mã Bôn Đằng',
      key1: 'U',
      key2: '4',
      damageMul: 2,
      knockbackMul: 2,
      cd: () => 22,
      reach: () => 210,
      halfWidth: 22,
      radius: noRadius,
      ult: true,
    }),
  ],
  mace: [
    skill({
      id: 'swing',
      name: 'Đập búa',
      key1: 'J',
      key2: '1',
      damageMul: 1.2,
      knockbackMul: 1.2,
      cd: (s) => s.cooldown * 1.2,
      reach: (s) => s.range,
      halfWidth: 16,
      radius: noRadius,
    }),
    skill({
      id: 'dash',
      name: 'Xung kích',
      key1: 'K',
      key2: '2',
      damageMul: 0.9,
      knockbackMul: 1.3,
      cd: () => 4.5,
      reach: (s) => 40 + s.range * 0.45,
      halfWidth: 16,
      radius: noRadius,
    }),
    skill({
      id: 'spin',
      name: 'Bão sắt',
      key1: 'L',
      key2: '3',
      damageMul: 1.3,
      knockbackMul: 1.3,
      cd: () => 8.5,
      reach: () => 0,
      halfWidth: 0,
      radius: (s) => 20 + s.range * 0.8,
    }),
    skill({
      id: 'slam',
      name: 'Thiên Thạch Kích',
      key1: 'U',
      key2: '4',
      damageMul: 2,
      knockbackMul: 2.1,
      cd: () => 22,
      reach: () => 0,
      halfWidth: 0,
      radius: (s) => 44 + s.range * 1.7,
      ult: true,
    }),
  ],
};

export function skillKit(kind: WeaponKind): SkillDef[] {
  return SKILL_KITS[kind];
}

/** Nội tại của từng loại vũ khí. */
export const KIND_PASSIVE = {
  /** Kiếm sĩ: đang áp sát đối thủ thì chịu ít sát thương hơn. */
  swordCloseRange: 44,
  swordCloseMult: 0.8,
  /** Cung thủ: càng xa càng đau, tối đa +25% ở 170 px. */
  bowFarDist: 170,
  bowFarMaxBonus: 0.25,
  /** Rìu: đẩy lùi mạnh hơn. */
  axeKbMul: 1.2,
  /** Giáo: tầm đòn đánh/đâm xa hơn. */
  spearReachMul: 1.12,
  /** Đinh ba: mọi đòn gây thêm sát thương. */
  tridentDmgMul: 1.08,
  /** Trọng kích: +10% sát thương và xuyên qua nội tại phòng thủ của Kiếm sĩ. */
  maceDmgMul: 1.1,
  /** Ngựa đồng: chạy nhanh hơn. */
  horseSpeedMul: 1.12,
};

/** Tốc độ di chuyển thực tế sau nội tại loại vũ khí. */
export function moveSpeed(s: WeaponStats, kind: WeaponKind = 'sword'): number {
  return s.speed * (kind === 'horse' ? KIND_PASSIVE.horseSpeedMul : 1);
}

/** Sát thương sau khi tính nội tại của người đánh và người bị đánh. */
export function modifyDamage(
  attacker: WeaponKind,
  target: WeaponKind,
  base: number,
  dist: number,
): number {
  let d = base;
  if (attacker === 'bow') {
    d *= 1 + Math.min(KIND_PASSIVE.bowFarMaxBonus, (dist / KIND_PASSIVE.bowFarDist) * KIND_PASSIVE.bowFarMaxBonus);
  }
  if (attacker === 'trident') d *= KIND_PASSIVE.tridentDmgMul;
  if (attacker === 'mace') d *= KIND_PASSIVE.maceDmgMul;
  // Trọng kích nặng, bỏ qua giảm sát thương áp sát của Kiếm sĩ.
  if (target === 'sword' && attacker !== 'mace' && dist <= KIND_PASSIVE.swordCloseRange) {
    d *= KIND_PASSIVE.swordCloseMult;
  }
  return d;
}

/** Lực đẩy lùi sau khi tính nội tại người đánh. */
export function modifyKnockback(attacker: WeaponKind, baseKb: number): number {
  return attacker === 'axe' ? baseKb * KIND_PASSIVE.axeKbMul : baseKb;
}

/** Chiều dài thực của đòn đánh (giáo được cộng tầm). */
export function skillReach(kind: WeaponKind, def: SkillDef, s: WeaponStats): number {
  const base = def.reach(s);
  if (kind === 'spear' && (def.id === 'thrust' || def.id === 'swing')) {
    return base * KIND_PASSIVE.spearReachMul;
  }
  return base;
}

/** Tầm tự nhắm: địch gần nhất trong khoảng này sẽ bị nhắm tới. */
export function aimRange(s: WeaponStats, kind: WeaponKind = 'sword'): number {
  if (kind === 'bow') return Math.max(150, s.range * 2.4 + 90);
  return 20 + s.range * 0.8 + 16;
}

/** Bán kính thân người chơi / hình nộm, dùng cho vùng trúng đòn. */
export const BODY_RADIUS = 7;

export interface WeaponAnalysis {
  inkPx: number;
  lengthPx: number;
  /** Màu chủ đạo (số nguyên RGB) đã làm sáng nhẹ cho hiệu ứng. */
  color: number;
  valid: boolean;
  stats: WeaponStats | null;
}

/**
 * Phân tích ảnh vẽ vũ khí từ dữ liệu RGBA 128x128 (máy chủ dùng để tự tính chỉ số).
 * Trả về null nếu dữ liệu sai kích thước hoặc không có nét vẽ.
 */
export function analyzeWeaponPixels(
  data: Uint8Array | Uint8ClampedArray,
  kind: WeaponKind = 'sword',
): WeaponAnalysis | null {
  if (data.length !== CANVAS_SIZE * CANVAS_SIZE * 4) return null;
  let ink = 0;
  let length = 0;
  let r = 0;
  let g = 0;
  let b = 0;
  for (let y = 0; y < CANVAS_SIZE; y++) {
    for (let x = 0; x < CANVAS_SIZE; x++) {
      const i = (y * CANVAS_SIZE + x) * 4;
      if (data[i + 3] <= 127) continue;
      ink++;
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      const d = Math.hypot(x - GRIP.x, y - GRIP.y);
      if (d > length) length = d;
    }
  }
  if (ink === 0) return null;
  r /= ink;
  g /= ink;
  b /= ink;
  const m = Math.max(r, g, b, 1);
  const k = Math.min(1.8, 225 / m);
  const ch = (v: number): number => Math.max(0, Math.min(255, Math.round(v * k)));
  const color = (ch(r) << 16) | (ch(g) << 8) | ch(b);
  const valid = ink >= MIN_INK && length >= MIN_LENGTH;
  return {
    inkPx: ink,
    lengthPx: length,
    color,
    valid,
    stats: valid ? weaponStats(length, beautyScore(data), kind) : null,
  };
}
