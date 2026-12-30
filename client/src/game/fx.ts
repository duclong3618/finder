import Phaser from 'phaser';
import { sfx } from './sound';
import type { InkEffect, WeaponKind } from '../../../shared/weapon';

/** Hiệu ứng chiêu thức dùng chung cho sân offline và sân online 1v1. */

const FONT = '"Courier New", ui-monospace, monospace';

function textStyle(size: number, color: string, stroke = '#141022'): Phaser.Types.GameObjects.Text.TextStyle {
  return {
    fontFamily: FONT,
    fontSize: `${size}px`,
    fontStyle: 'bold',
    color,
    stroke,
    strokeThickness: 2,
  };
}

/** Bảng màu hiệu ứng chiêu theo mực đặc biệt. */
const INK_FX: Record<'glow' | 'fire' | 'ice' | 'electric', { main: number; alt: number; tints: number[] }> = {
  glow: { main: 0xffe9a0, alt: 0xffffff, tints: [0xfff0a8, 0xffffff, 0xffd166] },
  fire: { main: 0xff8c42, alt: 0xfff1a8, tints: [0xff8c42, 0xffc857, 0xfff1a8, 0xe63946] },
  ice: { main: 0x9be7ff, alt: 0xffffff, tints: [0x9be7ff, 0xd7f6ff, 0x5cc8ff, 0xffffff] },
  electric: { main: 0xfff36b, alt: 0xb388ff, tints: [0xfff36b, 0xb388ff, 0x9ae6ff, 0xffffff] },
};
const RAINBOW = [0xff4d6d, 0xff9f1c, 0xffe66d, 0x5fd06a, 0x4f9de0, 0x9b6be0];

function inkStyle(effect: InkEffect, base: number): { main: number; alt: number; tints: number[] } {
  if (effect === 'rainbow') return { main: base, alt: 0xffffff, tints: RAINBOW };
  if (effect === 'none') return { main: base, alt: 0xffffff, tints: [base, 0xffffff] };
  return INK_FX[effect];
}

/** Vệt/hạt đặc trưng của mực đặc biệt, vẽ thêm tại điểm chiêu. */
function inkExtras(
  scene: Phaser.Scene,
  x: number,
  y: number,
  radius: number,
  effect: InkEffect,
  base: number,
): void {
  if (effect === 'none') return;
  const p = inkStyle(effect, base);
  const r = Math.max(18, radius);
  if (effect === 'fire') {
    // Đốm lửa bay lên
    glowFlash(scene, x, y, 0xff8c42, Math.max(1.1, r / 26), 0.35, 260, 14);
    sparks(scene, x, y, p.tints, 12, { speed: r * 2.2, life: 520, scale: 1.8, gravityY: -120 });
  } else if (effect === 'ice') {
    // Mảnh băng văng ra
    const g = scene.add.graphics({ x, y }).setDepth(15);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.3;
      const rr = r * (0.35 + (i % 3) * 0.12);
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr * 0.8;
      g.fillStyle(i % 2 === 0 ? 0xd7f6ff : 0x9be7ff, 0.95);
      g.fillTriangle(px, py - 4, px - 3, py + 3, px + 3, py + 3);
    }
    scene.tweens.add({
      targets: g,
      scaleX: 1.25,
      scaleY: 1.25,
      alpha: 0,
      duration: 420,
      ease: 'Quad.easeOut',
      onComplete: () => g.destroy(),
    });
    glowFlash(scene, x, y, 0x9be7ff, Math.max(1.1, r / 24), 0.35, 300, 13);
    sparks(scene, x, y, p.tints, 8, { speed: r * 1.6, life: 420, scale: 1.4, gravityY: 140 });
  } else if (effect === 'electric') {
    // Tia chớp gấp khúc
    const g = scene.add.graphics({ x, y }).setDepth(15);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.2;
      let px = Math.cos(a) * r * 0.25;
      let py = Math.sin(a) * r * 0.2;
      g.lineStyle(i % 2 === 0 ? 2.5 : 1.5, i % 2 === 0 ? 0xfff36b : 0xb388ff, 0.9);
      g.beginPath();
      g.moveTo(px, py);
      for (let s = 1; s <= 3; s++) {
        const rr = r * (0.25 + s * 0.22);
        const off = s % 2 ? 0.18 : -0.18;
        px = Math.cos(a + off) * rr;
        py = Math.sin(a + off) * rr * 0.8;
        g.lineTo(px, py);
      }
      g.strokePath();
    }
    scene.tweens.add({
      targets: g,
      alpha: 0,
      duration: 240,
      ease: 'Quad.easeOut',
      onComplete: () => g.destroy(),
    });
    glowFlash(scene, x, y, 0xb388ff, Math.max(1.1, r / 26), 0.3, 220, 14);
    sparks(scene, x, y, p.tints, 10, { speed: r * 2.4, life: 300, scale: 1.5 });
  } else if (effect === 'glow') {
    // Đốm sao lấp lánh
    const g = scene.add.graphics({ x, y }).setDepth(15);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.5;
      const px = Math.cos(a) * r * 0.55;
      const py = Math.sin(a) * r * 0.45;
      g.lineStyle(1.5, i % 2 === 0 ? 0xffffff : 0xfff0a8, 0.95);
      g.lineBetween(px - 4, py, px + 4, py);
      g.lineBetween(px, py - 4, px, py + 4);
    }
    scene.tweens.add({
      targets: g,
      scaleX: 1.3,
      scaleY: 1.3,
      alpha: 0,
      duration: 380,
      ease: 'Quad.easeOut',
      onComplete: () => g.destroy(),
    });
    glowFlash(scene, x, y, 0xfff0a8, Math.max(1.3, r / 22), 0.45, 320, 14);
    sparks(scene, x, y, p.tints, 8, { speed: r * 1.8, life: 380, scale: 1.6 });
  } else {
    // Cầu vồng: vòng cung nhiều màu
    const g = scene.add.graphics({ x, y }).setDepth(14);
    RAINBOW.forEach((c, i) => {
      g.lineStyle(2.5, c, 0.85);
      g.beginPath();
      g.arc(0, 0, r * (0.55 + i * 0.09), 0, Math.PI * 1.4, false);
      g.strokePath();
    });
    scene.tweens.add({
      targets: g,
      angle: 90,
      scaleX: 1.15,
      scaleY: 1.15,
      alpha: 0,
      duration: 420,
      ease: 'Quad.easeOut',
      onComplete: () => g.destroy(),
    });
    sparks(scene, x, y, RAINBOW, 14, { speed: r * 2, life: 420, scale: 1.6 });
  }
}

/** Màu nhấn theo mực đặc biệt hoặc theo loại vũ khí: đinh ba xanh nước, cung vàng nắng. */
function accentOf(kind: WeaponKind, color: number, effect: InkEffect = 'none'): number {
  if (effect !== 'none' && effect !== 'rainbow') return INK_FX[effect].main;
  if (kind === 'trident') return 0x5fd6ff;
  if (kind === 'mage') return 0x9b6be0;
  if (kind === 'bow') return 0xffe28a;
  if (kind === 'axe') return 0xffb06a;
  if (kind === 'horse') return 0xffd76a;
  if (kind === 'mace') return 0xffc27a;
  return color;
}

/* ---------- Hàm phụ trợ hạt sáng / quầng sáng ---------- */

function hasTex(scene: Phaser.Scene, key: string): boolean {
  return scene.textures.exists(key);
}

/** Quầng sáng mềm có viền, dùng làm lõi cầu lửa / sao rơi. */
function orb(
  scene: Phaser.Scene,
  x: number,
  y: number,
  color: number,
  radius: number,
  core = 0xffffff,
): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics({ x, y }).setDepth(15);
  g.fillStyle(color, 0.22);
  g.fillCircle(0, 0, radius * 1.8);
  g.fillStyle(color, 0.55);
  g.fillCircle(0, 0, radius * 1.25);
  g.fillStyle(color, 0.95);
  g.fillCircle(0, 0, radius);
  g.fillStyle(core, 1);
  g.fillCircle(0, 0, radius * 0.55);
  return g;
}

/** Loé sáng tròn mềm rồi tan (dùng 'glow'). */
function glowFlash(
  scene: Phaser.Scene,
  x: number,
  y: number,
  color: number,
  scale: number,
  alpha: number,
  duration: number,
  depth = 14,
): void {
  if (!hasTex(scene, 'glow')) return;
  const img = scene.add
    .image(x, y, 'glow')
    .setTint(color)
    .setScale(scale * 0.6)
    .setAlpha(alpha)
    .setBlendMode(Phaser.BlendModes.ADD)
    .setDepth(depth);
  scene.tweens.add({
    targets: img,
    scaleX: scale,
    scaleY: scale,
    alpha: 0,
    duration,
    ease: 'Quad.easeOut',
    onComplete: () => img.destroy(),
  });
}

/** Bắn hạt sáng bốn phía. */
function sparks(
  scene: Phaser.Scene,
  x: number,
  y: number,
  tint: number | number[],
  count: number,
  opts: { speed?: number; life?: number; scale?: number; gravityY?: number } = {},
): void {
  if (!hasTex(scene, 'px') || count <= 0) return;
  const speed = opts.speed ?? 120;
  const life = opts.life ?? 320;
  const em = scene.add
    .particles(x, y, 'px', {
      lifespan: { min: Math.round(life * 0.55), max: life },
      speed: { min: speed * 0.3, max: speed },
      angle: { min: 0, max: 360 },
      scale: { start: opts.scale ?? 1.7, end: 0 },
      alpha: { start: 1, end: 0 },
      gravityY: opts.gravityY ?? 95,
      tint,
      blendMode: Phaser.BlendModes.ADD,
      emitting: false,
    })
    .setDepth(16);
  em.explode(count);
  scene.time.delayedCall(life + 90, () => em.destroy());
}

/** Bắn hạt theo hình quạt về phía một góc. */
function coneSparks(
  scene: Phaser.Scene,
  x: number,
  y: number,
  angle: number,
  spread: number,
  tint: number | number[],
  count: number,
  speed: number,
  life: number,
): void {
  if (!hasTex(scene, 'px') || count <= 0) return;
  const deg = Phaser.Math.RadToDeg(angle);
  const half = Phaser.Math.RadToDeg(spread);
  const em = scene.add
    .particles(x, y, 'px', {
      lifespan: { min: Math.round(life * 0.5), max: life },
      speed: { min: speed * 0.35, max: speed },
      angle: { min: deg - half, max: deg + half },
      scale: { start: 1.8, end: 0 },
      alpha: { start: 1, end: 0 },
      gravityY: 70,
      tint,
      blendMode: Phaser.BlendModes.ADD,
      emitting: false,
    })
    .setDepth(16);
  em.explode(count);
  scene.time.delayedCall(life + 90, () => em.destroy());
}

/** Vệt vòng tròn mở rộng (dùng cho xung kích, nổ). */
function shockRing(
  scene: Phaser.Scene,
  x: number,
  y: number,
  radius: number,
  color: number,
  duration: number,
  thick = 3,
  depth = 14,
): void {
  const ring = scene.add.graphics({ x, y }).setDepth(depth);
  ring.lineStyle(Math.max(1, thick - 0.8), color, 0.62);
  ring.strokeCircle(0, 0, radius);
  ring.lineStyle(1, 0xffffff, 0.35);
  ring.strokeCircle(0, 0, radius * 0.96);
  ring.setScale(0.3);
  scene.tweens.add({
    targets: ring,
    scaleX: 1.05,
    scaleY: 1.05,
    alpha: 0,
    duration,
    ease: 'Cubic.easeOut',
    onComplete: () => ring.destroy(),
  });
}

/* ---------- Đòn quét (Chém / Quét giáo / Thiên Kiếm Trảm) ---------- */

export function fxSlash(
  scene: Phaser.Scene,
  x: number,
  y: number,
  angle: number,
  reach: number,
  halfArc: number,
  color: number,
  kind: WeaponKind,
  ult = false,
  effect: InkEffect = 'none',
): void {
  sfx(ult ? 'ult' : 'slash');
  const accent = accentOf(kind, color, effect);
  const heavy = kind === 'axe' || kind === 'mace';
  const layers = ult ? 4 : heavy ? 2 : 1;

  // Quầng sáng phía sau lưỡi chém
  glowFlash(
    scene,
    x + Math.cos(angle) * reach * 0.45,
    y + Math.sin(angle) * reach * 0.45,
    accent,
    Math.max(1.4, reach / 26),
    ult ? 0.4 : 0.22,
    ult ? 320 : 190,
    13,
  );

  const g = scene.add.graphics({ x, y }).setDepth(14);
  // Lớp quầng mờ phía ngoài (mảnh, nhẹ để không lấn nhân vật)
  g.lineStyle(ult ? 10 : heavy ? 8 : 6, accent, 0.13);
  g.beginPath();
  g.arc(0, 0, Math.max(8, reach), angle - halfArc, angle + halfArc, false);
  g.strokePath();

  for (let i = 0; i < layers; i++) {
    const r = reach - i * (ult ? 7 : 4);
    if (r < 6) continue;
    const h = halfArc * (1 - i * 0.14);
    const lw = (ult ? 6 : heavy ? 5 : 3.5) - i * 1.1;
    g.lineStyle(Math.max(1, lw * 0.8), i === 0 ? accent : 0xffffff, ult ? 0.78 - i * 0.1 : 0.72);
    g.beginPath();
    g.arc(0, 0, r, angle - h, angle + h, false);
    g.strokePath();
  }
  // Vệt sáng mỏng phía trong
  g.lineStyle(1.2, 0xffffff, 0.62);
  g.beginPath();
  g.arc(0, 0, Math.max(6, reach - (ult ? 10 : 3)), angle - halfArc * 0.7, angle + halfArc * 0.7, false);
  g.strokePath();

  g.setScale(0.78);
  scene.tweens.add({
    targets: g,
    scaleX: ult ? 1.12 : 1.05,
    scaleY: ult ? 1.12 : 1.05,
    alpha: 0,
    duration: ult ? 330 : 190,
    ease: 'Quad.easeOut',
    onComplete: () => g.destroy(),
  });

  // Lưỡi sáng quét theo cung
  const sweep = scene.add.graphics({ x, y }).setDepth(15);
  const state = { a: angle - halfArc };
  scene.tweens.add({
    targets: state,
    a: angle + halfArc,
    duration: ult ? 250 : 150,
    ease: 'Cubic.easeOut',
    onUpdate: () => {
      const tail = Math.max(0.1, halfArc * 0.55);
      const from = Math.max(angle - halfArc, state.a - tail);
      sweep.clear();
      sweep.lineStyle(ult ? 9 : heavy ? 7 : 5, accent, 0.35);
      sweep.beginPath();
      sweep.arc(0, 0, reach * 0.93, from, state.a, false);
      sweep.strokePath();
      sweep.lineStyle(ult ? 4 : 2.5, 0xffffff, 0.95);
      sweep.beginPath();
      sweep.arc(0, 0, reach * 0.97, from, state.a, false);
      sweep.strokePath();
    },
    onComplete: () => sweep.destroy(),
  });

  // Tia lửa theo vòng cung
  const sparkCount = ult ? 16 : heavy ? 8 : 0;
  if (sparkCount > 0) {
    for (let i = 0; i < 3; i++) {
      const a = angle + (i - 1) * halfArc * 0.7;
      sparks(
        scene,
        x + Math.cos(a) * reach * 0.85,
        y + Math.sin(a) * reach * 0.85,
        [accent, 0xffffff],
        Math.round(sparkCount / 3),
        { speed: ult ? 150 : 90, life: 320, scale: 1.6 },
      );
    }
  }

  if (ult) {
    // Lưỡi kiếm khí khổng lồ bay tới trước
    const wave = scene.add.graphics({ x, y }).setDepth(14);
    const r = reach * 0.92;
    const h = halfArc * 0.95;
    wave.fillStyle(accent, 0.28);
    wave.slice(0, 0, r, angle - h, angle + h, false);
    wave.fillPath();
    wave.lineStyle(3, 0xffffff, 0.95);
    wave.beginPath();
    wave.arc(0, 0, r, angle - h, angle + h, false);
    wave.strokePath();
    wave.setAlpha(0.9);
    scene.tweens.add({
      targets: wave,
      x: x + Math.cos(angle) * reach * 0.35,
      y: y + Math.sin(angle) * reach * 0.35,
      alpha: 0,
      scaleX: 1.08,
      scaleY: 1.08,
      duration: 420,
      ease: 'Cubic.easeOut',
      onComplete: () => wave.destroy(),
    });
    // Tia sáng loé ở mũi chém
    const tipX = x + Math.cos(angle) * reach * 0.7;
    const tipY = y + Math.sin(angle) * reach * 0.7;
    glowFlash(scene, tipX, tipY, 0xffffff, 1.6, 0.7, 260, 15);
    fxBurst(scene, tipX, tipY, accent, 12, 1.5);
    sparks(scene, tipX, tipY, [accent, 0xffffff], 14, { speed: 190, life: 420 });
  }
  inkExtras(scene, x + Math.cos(angle) * reach * 0.6, y + Math.sin(angle) * reach * 0.6, reach * 0.55, effect, color);
}

/* ---------- Đòn đâm (Đâm giáo / Đâm ba mũi / Bách Xuyên Thích) ---------- */

export function fxThrust(
  scene: Phaser.Scene,
  x: number,
  y: number,
  angle: number,
  reach: number,
  half: number,
  color: number,
  kind: WeaponKind,
  ult = false,
  effect: InkEffect = 'none',
): void {
  sfx(ult ? 'ult' : 'thrust');
  const accent = accentOf(kind, color, effect);
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const g = scene.add.graphics({ x, y }).setDepth(14);

  // Quầng sáng dọc đường đâm
  g.lineStyle(ult ? 18 : 11, accent, 0.18);
  g.beginPath();
  g.moveTo(ca * 8, sa * 8);
  g.lineTo(ca * reach, sa * reach);
  g.strokePath();

  if (kind === 'trident' && !ult) {
    // Ba mũi đinh ba song song
    for (const off of [-half, 0, half]) {
      const lw = off === 0 ? 5 : 3;
      g.lineStyle(lw + 3, accent, 0.2);
      g.beginPath();
      g.moveTo(ca * 8 - sa * off, sa * 8 + ca * off);
      g.lineTo(ca * reach - sa * off, sa * reach + ca * off);
      g.strokePath();
      g.lineStyle(lw, off === 0 ? 0xd9f6ff : accent, 0.95);
      g.beginPath();
      g.moveTo(ca * 8 - sa * off, sa * 8 + ca * off);
      g.lineTo(ca * reach - sa * off, sa * reach + ca * off);
      g.strokePath();
    }
  } else if (kind === 'horse' && !ult) {
    // Ngựa đồng húc: một đường vàng dày kèm vệt gió hai bên
    g.lineStyle(10, accent, 0.3);
    g.beginPath();
    g.moveTo(ca * 6, sa * 6);
    g.lineTo(ca * reach, sa * reach);
    g.strokePath();
    g.lineStyle(4.5, accent, 0.95);
    g.beginPath();
    g.moveTo(ca * 8, sa * 8);
    g.lineTo(ca * reach, sa * reach);
    g.strokePath();
    g.lineStyle(2, 0xffffff, 0.9);
    g.beginPath();
    g.moveTo(ca * 12, sa * 12);
    g.lineTo(ca * (reach - 4), sa * (reach - 4));
    g.strokePath();
    for (const off of [-9, 9]) {
      g.lineStyle(1.5, 0xffffff, 0.55);
      g.beginPath();
      g.moveTo(ca * 14 - sa * off, sa * 14 + ca * off);
      g.lineTo(ca * (reach * 0.72) - sa * off, sa * (reach * 0.72) + ca * off);
      g.strokePath();
    }
  } else if (ult && kind === 'spear') {
    // Năm đường đâm xuyên dài
    for (let i = 0; i < 5; i++) {
      const off = (i - 2) * 3;
      const start = 10 + i * 6;
      g.lineStyle(i === 2 ? 5 : 2.5 - i * 0.25, i === 2 ? 0xffffff : accent, 0.9 - i * 0.1);
      g.beginPath();
      g.moveTo(ca * start - sa * off, sa * start + ca * off);
      g.lineTo(ca * reach - sa * off * 2, sa * reach + ca * off * 2);
      g.strokePath();
    }
    // Chớp ở mũi giáo
    glowFlash(scene, x + ca * reach, y + sa * reach, accent, 1.8, 0.75, 300, 15);
    fxBurst(scene, x + ca * reach, y + sa * reach, accent, 14, 1.8);
    sparks(scene, x + ca * reach, y + sa * reach, [accent, 0xffffff], 12, { speed: 170, life: 380 });
  } else {
    g.lineStyle((ult ? 6 : 4) + 6, accent, 0.22);
    g.beginPath();
    g.moveTo(ca * 8, sa * 8);
    g.lineTo(ca * reach, sa * reach);
    g.strokePath();
    g.lineStyle(ult ? 6 : 4, accent, 0.95);
    g.beginPath();
    g.moveTo(ca * 10, sa * 10);
    g.lineTo(ca * reach, sa * reach);
    g.strokePath();
    g.lineStyle(2, 0xffffff, 0.9);
    g.beginPath();
    g.moveTo(ca * 14, sa * 14);
    g.lineTo(ca * (reach - 4), sa * (reach - 4));
    g.strokePath();
    // Vệt gió mảnh hai bên
    for (const off of [-1, 1]) {
      g.lineStyle(1.2, 0xffffff, 0.45);
      g.beginPath();
      g.moveTo(ca * 16 - sa * off * 7, sa * 16 + ca * off * 7);
      g.lineTo(ca * reach * 0.8 - sa * off * 10, sa * reach * 0.8 + ca * off * 10);
      g.strokePath();
    }
  }
  // Mũi nhọn loé
  const tipX = ca * reach;
  const tipY = sa * reach;
  g.fillStyle(0xffffff, 0.95);
  const tip = ult ? 9 : 5;
  g.fillTriangle(
    tipX + ca * tip,
    tipY + sa * tip,
    tipX - ca * 2 - sa * tip,
    tipY - sa * 2 + ca * tip,
    tipX - ca * 2 + sa * tip,
    tipY - sa * 2 - ca * tip,
  );

  g.setAlpha(1);
  scene.tweens.add({
    targets: g,
    alpha: 0,
    duration: ult ? 360 : 170,
    ease: 'Quad.easeOut',
    onComplete: () => g.destroy(),
  });
  if (ult) {
    glowFlash(scene, x + ca * reach * 0.6, y + sa * reach * 0.6, accent, 1.4, 0.45, 260, 15);
    fxBurst(scene, x + ca * reach * 0.6, y + sa * reach * 0.6, accent, 10, 1.2);
  } else {
    coneSparks(scene, x + ca * reach * 0.8, y + sa * reach * 0.8, angle, 0.35, [accent, 0xffffff], 4, 70, 180);
  }
  inkExtras(scene, x + ca * reach * 0.7, y + sa * reach * 0.7, reach * 0.45, effect, color);
}

/* ---------- Vòng xoáy (Xoáy kiếm / Xoay rìu / Xoáy nước) ---------- */

export function fxSpin(
  scene: Phaser.Scene,
  x: number,
  y: number,
  radius: number,
  color: number,
  kind: WeaponKind,
  ult = false,
  effect: InkEffect = 'none',
): void {
  sfx(ult ? 'ult' : 'spin');
  const accent = accentOf(kind, color, effect);
  glowFlash(scene, x, y, accent, Math.max(1.2, radius / 30), ult ? 0.4 : 0.25, 300, 13);

  const g = scene.add.graphics({ x, y }).setDepth(14);
  // Nền vòng xoáy mờ
  g.fillStyle(accent, 0.05);
  g.fillCircle(0, 0, radius);
  g.lineStyle(8, accent, 0.09);
  g.strokeCircle(0, 0, radius);

  if (kind === 'trident') {
    // Sóng nước xoáy ba vòng
    g.lineStyle(4, accent, 0.6);
    g.strokeCircle(0, 0, radius);
    g.lineStyle(2, 0xffffff, 0.45);
    g.strokeCircle(0, 0, radius * 0.74);
    g.lineStyle(1.5, accent, 0.4);
    g.strokeCircle(0, 0, radius * 0.48);
    // Giọt nước bắn ra
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      g.fillStyle(0xd9f6ff, 0.9);
      g.fillCircle(Math.cos(a) * radius, Math.sin(a) * radius, 2);
    }
  } else if (kind === 'mage') {
    // Vòng băng: vòng băng giá kèm tia sáu cánh và đốm tuyết
    g.lineStyle(5, 0x9be7ff, 0.75);
    g.strokeCircle(0, 0, radius);
    g.lineStyle(2, 0xffffff, 0.65);
    g.strokeCircle(0, 0, radius * 0.78);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      g.lineStyle(2.5, 0xd7f6ff, 0.9);
      g.lineBetween(ca * radius * 0.72, sa * radius * 0.72, ca * radius * 1.08, sa * radius * 1.08);
      g.lineBetween(ca * radius - sa * 5, sa * radius + ca * 5, ca * radius + sa * 5, sa * radius - ca * 5);
    }
  } else if (kind === 'axe' || kind === 'mace') {
    g.lineStyle(kind === 'mace' ? 6 : 5, accent, 0.55);
    g.strokeCircle(0, 0, radius);
    g.lineStyle(2, 0xffffff, 0.55);
    g.strokeCircle(0, 0, radius - 4);
    // Lưỡi rìu / đầu búa xoay: các vệt quạt
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      g.lineStyle(3, accent, 0.8);
      g.beginPath();
      g.arc(0, 0, radius * 0.85, a, a + 0.5, false);
      g.strokePath();
    }
  } else if (kind === 'horse') {
    // Vó ngựa sắt: vòng vàng kèm dấu móng
    g.lineStyle(4, accent, 0.6);
    g.strokeCircle(0, 0, radius);
    g.lineStyle(2, 0xffffff, 0.5);
    g.strokeCircle(0, 0, radius - 5);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const px = Math.cos(a) * radius * 0.72;
      const py = Math.sin(a) * radius * 0.72;
      g.fillStyle(0xfff3c4, 0.95);
      g.fillTriangle(px + 4, py, px - 3, py - 4, px - 3, py + 4);
    }
  } else {
    g.lineStyle(4, accent, 0.62);
    g.strokeCircle(0, 0, radius);
    g.lineStyle(1.5, 0xffffff, 0.45);
    g.strokeCircle(0, 0, radius - 4);
    // Hai cung sáng ngược chiều
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      g.lineStyle(2, 0xffffff, 0.36);
      g.beginPath();
      g.arc(0, 0, radius * 0.72, a, a + 0.7, false);
      g.strokePath();
    }
  }

  if (ult) {
    glowFlash(scene, x, y, 0xffffff, 1.4, 0.55, 260, 15);
    fxBurst(scene, x, y, accent, 12, 1.3);
  }
  if (kind === 'mage' || effect === 'ice') sfx('frost');
  sparks(scene, x, y, [accent, 0xffffff], ult ? 14 : 7, { speed: radius * 2.2, life: 340, gravityY: 40 });
  inkExtras(scene, x, y, radius * 0.8, effect, color);

  g.setScale(0.5);
  scene.tweens.add({
    targets: g,
    scaleX: 1,
    scaleY: 1,
    angle: kind === 'trident' ? -90 : 160,
    alpha: 0,
    duration: kind === 'trident' ? 460 : 340,
    ease: 'Quad.easeOut',
    onComplete: () => g.destroy(),
  });
}

/* ---------- Chiêu cuối đập đất (Địa Chấn Bổ / Hải Triều Nộ) ---------- */

export function fxSlam(
  scene: Phaser.Scene,
  x: number,
  y: number,
  radius: number,
  color: number,
  kind: WeaponKind,
  effect: InkEffect = 'none',
): void {
  sfx('slam');
  const accent = accentOf(kind, color, effect);
  const water = kind === 'trident';
  const golden = kind === 'horse';
  const meteor = kind === 'mage';

  // Loé sáng mặt đất
  glowFlash(scene, x, y, accent, Math.max(2, radius / 20), 0.55, 420, 13);

  // Vòng xung kích lan ra (mảnh và mờ hơn)
  for (let i = 0; i < 4; i++) {
    const ring = scene.add.graphics({ x, y }).setDepth(i === 0 ? 14 : 13);
    ring.lineStyle(4 - i * 0.8, i === 0 ? 0xffffff : accent, 0.62 - i * 0.12);
    if (water) {
      ring.strokeCircle(0, 0, radius * (0.92 - i * 0.06));
    } else {
      // Vòng méo như mặt đất nứt
      ring.beginPath();
      const pts = 14;
      for (let k = 0; k <= pts; k++) {
        const a = (k / pts) * Math.PI * 2;
        const rr = radius * (0.86 + ((k * 7 + i * 3) % 5) * 0.04) * (0.9 - i * 0.05);
        const px = Math.cos(a) * rr;
        const py = Math.sin(a) * rr * 0.8;
        if (k === 0) ring.moveTo(px, py);
        else ring.lineTo(px, py);
      }
      ring.closePath();
      ring.strokePath();
    }
    ring.setScale(0.25);
    ring.setAlpha(0.7);
    scene.tweens.add({
      targets: ring,
      scaleX: 1 + i * 0.06,
      scaleY: 1 + i * 0.06,
      alpha: 0,
      duration: 460 + i * 110,
      delay: i * 70,
      ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy(),
    });
  }

  // Vết nứt / cột sóng
  const g = scene.add.graphics({ x, y }).setDepth(13);
  if (meteor) {
    // Thiên thạch rơi: vệt lửa từ trời xuống và hố nổ rực
    for (let i = 0; i < 5; i++) {
      const ox = (i - 2) * radius * 0.24;
      const oy = -radius * (1.6 + (i % 2) * 0.45);
      g.lineStyle(8 - i, 0xff8c42, 0.45);
      g.lineBetween(ox + radius * 0.22, oy - radius * 0.7, ox, oy);
      g.lineStyle(2.5, 0xfff1a8, 0.9);
      g.lineBetween(ox + radius * 0.16, oy - radius * 0.55, ox, oy);
      orb(scene, x + ox, y + oy, 0xff8c42, 7 - i, 0xfff1a8);
    }
    g.fillStyle(0xff8c42, 0.35);
    g.fillEllipse(0, 0, radius * 1.1, radius * 0.72);
    g.lineStyle(3, 0xfff1a8, 0.8);
    g.strokeEllipse(0, 0, radius * 1.35, radius * 0.9);
  } else if (water) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const r0 = radius * 0.35;
      const r1 = radius * (1 + (i % 3) * 0.12);
      g.lineStyle(i % 2 === 0 ? 3 : 1.5, i % 2 === 0 ? 0xd9f6ff : accent, 0.6);
      g.beginPath();
      g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0 * 0.8);
      g.lineTo(Math.cos(a) * r1, Math.sin(a) * r1 * 0.8);
      g.strokePath();
    }
    // Cột nước dâng giữa
    g.fillStyle(0x5fd6ff, 0.35);
    g.fillEllipse(0, 0, radius * 0.7, radius * 0.45);
  } else if (golden) {
    // Bụi vàng và dấu móng ngựa bốn phía
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.6;
      const px = Math.cos(a) * radius * 0.55;
      const py = Math.sin(a) * radius * 0.55 * 0.8;
      g.fillStyle(i % 2 === 0 ? 0xfff3c4 : accent, 0.85);
      g.fillTriangle(px + 8, py, px - 6, py - 7, px - 6, py + 7);
      g.lineStyle(2, accent, 0.6);
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(px + Math.cos(a) * radius * 0.35, py + Math.sin(a) * radius * 0.28);
      g.strokePath();
    }
  } else {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.2;
      let px = Math.cos(a) * radius * 0.2;
      let py = Math.sin(a) * radius * 0.2;
      g.lineStyle(2.2, i % 2 === 0 ? 0xffe28a : accent, 0.65);
      g.beginPath();
      g.moveTo(px, py);
      for (let s = 1; s <= 4; s++) {
        const rr = radius * (0.2 + s * 0.2);
        px = Math.cos(a + (s % 2 ? 0.12 : -0.12)) * rr;
        py = Math.sin(a + (s % 2 ? 0.12 : -0.12)) * rr * 0.8;
        g.lineTo(px, py);
      }
      g.strokePath();
    }
    g.fillStyle(0xffb06a, 0.3);
    g.fillEllipse(0, 0, radius * 0.8, radius * 0.5);
  }
  scene.tweens.add({
    targets: g,
    alpha: 0,
    duration: 560,
    ease: 'Quad.easeOut',
    onComplete: () => g.destroy(),
  });

  // Hạt bụi / nước / tia lửa bắn lên
  const dust = meteor ? [0xff8c42, 0xfff1a8, 0xffffff]
    : water ? [0x5fd6ff, 0xd9f6ff] : golden ? [0xfff3c4, 0xffd76a] : [0xffb06a, 0xffe28a];
  sparks(scene, x, y, dust, 20, { speed: 180, life: 480, scale: 2, gravityY: 180 });
  shockRing(scene, x, y, radius * 0.8, accent, 380, 3, 12);

  fxBurst(scene, x, y, accent, 16, 1.8);
  inkExtras(scene, x, y, radius * 0.85, effect, color);
}

/** Lửa dính trên mục tiêu khi bị Pháp sư trúng đòn. */
export function fxFireHit(scene: Phaser.Scene, x: number, y: number, color: number): void {
  glowFlash(scene, x, y, 0xff8c42, 1.1, 0.5, 260, 16);
  const flame = scene.add.graphics({ x, y }).setDepth(16);
  flame.fillStyle(0xff8c42, 0.8);
  flame.fillTriangle(0, -12, -6, 2, 6, 2);
  flame.fillStyle(0xfff1a8, 0.95);
  flame.fillTriangle(0, -7, -3, 2, 3, 2);
  scene.tweens.add({
    targets: flame,
    y: y - 10,
    alpha: 0,
    scaleX: 1.3,
    scaleY: 1.3,
    duration: 300,
    ease: 'Quad.easeOut',
    onComplete: () => flame.destroy(),
  });
  sparks(scene, x, y, [0xff8c42, 0xfff1a8, color], 6, { speed: 90, life: 260, scale: 1.3, gravityY: -50 });
}

/* ---------- Mưa tên ---------- */

export function fxRain(
  scene: Phaser.Scene,
  x: number,
  y: number,
  radius: number,
  delay: number,
  color: number,
  kind: WeaponKind = 'bow',
  effect: InkEffect = 'none',
): void {
  const stars = kind === 'mage';
  const tint = stars ? 0x9be7ff : 0xffe28a;
  sfx(stars ? 'meteor' : 'rain');
  // Vòng báo trước có vạch ngắm và quầng sáng (mảnh, mờ)
  const warn = scene.add.graphics({ x, y }).setDepth(12);
  warn.lineStyle(1.5, tint, 0.55);
  warn.strokeEllipse(0, 0, radius * 1.9, radius * 1.24);
  warn.lineStyle(1, tint, 0.22);
  warn.strokeEllipse(0, 0, radius * 1.24, radius * 0.82);
  // Bốn vạch chữ thập chỉ tâm
  warn.lineStyle(1.2, tint, 0.4);
  warn.lineBetween(-9, 0, 9, 0);
  warn.lineBetween(0, -6, 0, 6);
  warn.setAlpha(0.3);
  scene.tweens.add({
    targets: warn,
    alpha: 0.75,
    scaleX: 1.04,
    scaleY: 1.04,
    yoyo: true,
    repeat: -1,
    duration: 160,
  });
  glowFlash(scene, x, y, tint, Math.max(1, radius / 30), 0.1, Math.max(180, delay * 1000), 11);

  scene.time.delayedCall(Math.max(0, delay * 1000), () => {
    scene.tweens.killTweensOf(warn);
    warn.destroy();

    // Mũi tên / ngôi sao rơi từ trên xuống (mỗi viên trễ nhẹ)
    const drops = 14;
    for (let i = 0; i < drops; i++) {
      const a = (i / drops) * Math.PI * 2 + (i % 3) * 0.3;
      const rr = radius * (0.25 + ((i * 5) % 7) / 10);
      const ax = Math.round(Math.cos(a) * rr);
      const ay = Math.round(Math.sin(a) * rr * 0.7);
      const len = 16 + (i % 3) * 4;
      const arrow = scene.add.graphics({ x: x + ax, y: y + ay - 26 }).setDepth(15);
      if (stars) {
        // Ngôi sao năm cánh rực sáng kèm vệt đuôi
        arrow.lineStyle(3, 0x9be7ff, 0.45);
        arrow.lineBetween(1, -len - 8, 0, -2);
        arrow.fillStyle(i % 3 === 0 ? 0xfff1a8 : 0x9be7ff, 0.95);
        const r1 = 7 + (i % 3), r2 = r1 * 0.45;
        arrow.beginPath();
        for (let k = 0; k < 10; k++) {
          const sa = -Math.PI / 2 + (k * Math.PI) / 5;
          const r = k % 2 === 0 ? r1 : r2;
          const px = Math.cos(sa) * r, py = Math.sin(sa) * r;
          if (k === 0) arrow.moveTo(px, py);
          else arrow.lineTo(px, py);
        }
        arrow.closePath();
        arrow.fillPath();
        arrow.fillStyle(0xffffff, 1);
        arrow.fillCircle(0, 0, 2.2);
      } else {
        arrow.lineStyle(2.5, i % 3 === 0 ? 0xffffff : 0xffe28a, 0.95);
        arrow.lineBetween(4, -len, 0, 0);
        arrow.lineStyle(1, color, 0.9);
        arrow.lineBetween(2, -len * 0.6, 0, 0);
        arrow.fillStyle(0xffffff, 1);
        arrow.fillTriangle(0, 3, -3, -4, 3, -4);
      }
      arrow.setAlpha(0);
      scene.tweens.add({
        targets: arrow,
        y: y + ay,
        alpha: { from: 0, to: 1 },
        duration: 110,
        delay: (i % 4) * 24,
        ease: 'Quad.easeIn',
        onComplete: () => {
          scene.tweens.add({
            targets: arrow,
            alpha: 0,
            duration: 180,
            delay: 90,
            onComplete: () => arrow.destroy(),
          });
        },
      });
    }

    const ring = scene.add.graphics({ x, y }).setDepth(14);
    ring.lineStyle(3, tint, 0.9);
    ring.strokeEllipse(0, 0, radius * 1.6, radius * 1.05);
    scene.tweens.add({
      targets: ring,
      scaleX: 1.35,
      scaleY: 1.35,
      alpha: 0,
      duration: 320,
      ease: 'Quad.easeOut',
      onComplete: () => ring.destroy(),
    });
    glowFlash(scene, x, y, tint, Math.max(1.4, radius / 22), 0.55, 300, 14);
    fxBurst(scene, x, y, tint, 12, 1.2);
    sparks(scene, x, y, [tint, color, 0xffffff], 16, { speed: 150, life: 380 });
    inkExtras(scene, x, y, radius * 0.8, effect, color);
  });
}

/* ---------- Tên bay (Bắn tên / Xuyên Vân Tiễn) ---------- */

export interface ArrowFx {
  x: number;
  y: number;
  dead: boolean;
  step(dt: number): void;
  destroy(): void;
}

/**
 * Tạo một mũi tên bay có vệt sáng. Sân tự gọi step(dt) mỗi khung hình.
 * Trả về vị trí để sân offline tự kiểm tra va chạm (online thì máy chủ lo va chạm).
 */
export function spawnArrow(
  scene: Phaser.Scene,
  ax: number,
  ay: number,
  angle: number,
  speed: number,
  dist: number,
  color: number,
  ult: boolean,
  kind: WeaponKind = 'bow',
  effect: InkEffect = 'none',
): ArrowFx {
  const fireball = kind === 'mage';
  sfx(fireball && !ult ? 'fireball' : ult ? 'ult' : 'shot');
  const ink = inkStyle(effect, color);
  const main = effect === 'rainbow' ? color : ink.main;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const len = ult ? 30 : 16;
  const accent = ult || effect === 'none' ? 0xffe28a : ink.alt;
  const g = scene.add.graphics({ x: ax, y: ay }).setRotation(angle).setDepth(15);
  const orbColor = fireball ? 0xff8c42 : main;
  const orbFx = fireball || effect === 'fire' ? orb(scene, ax, ay, orbColor, ult ? 12 : 8, 0xfff1a8) : null;
  // Quầng sáng thân tên
  g.lineStyle((ult ? 11 : 7), main, 0.22);
  g.lineBetween(-len - 4, 0, 2, 0);
  // Đuôi lông
  g.fillStyle(main, 0.95);
  g.fillTriangle(-len, 0, -len - 7, -4.5, -len - 1, 0);
  g.fillTriangle(-len, 0, -len - 7, 4.5, -len - 1, 0);
  // Thân tên phát sáng
  g.lineStyle(ult ? 6 : 3, main, 0.45);
  g.lineBetween(-len, 0, 0, 0);
  g.lineStyle(ult ? 3 : 1.8, effect === 'rainbow' ? 0xffffff : accent, 1);
  g.lineBetween(-len + 1, 0, -1, 0);
  // Mũi tên
  g.fillStyle(0xffffff, 1);
  const head = ult ? 11 : 7;
  g.fillTriangle(2, 0, -head, -(ult ? 5.5 : 4), -head, ult ? 5.5 : 4);
  if (ult) {
    g.lineStyle(2, 0xffe28a, 0.8);
    g.strokeCircle(-4, 0, 9);
  }

  // Quầng sáng đi kèm đầu tên
  let glow: Phaser.GameObjects.Image | null = null;
  if (hasTex(scene, 'glow')) {
    glow = scene.add
      .image(ax, ay, 'glow')
      .setTint(effect === 'rainbow' ? color : main)
      .setScale(ult ? 0.9 : 0.55)
      .setAlpha(ult ? 0.6 : 0.4)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(14);
  }

  let emitter: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
  if (hasTex(scene, 'px')) {
    emitter = scene.add
      .particles(0, 0, 'px', {
        follow: g,
        speed: { min: 4, max: 30 },
        lifespan: ult ? 360 : 200,
        scale: { start: ult ? 2.6 : 1.3, end: 0 },
        alpha: { start: 0.9, end: 0 },
        tint: effect === 'rainbow' ? RAINBOW : ult ? [main, ink.alt, 0xffffff] : [main, 0xffffff],
        frequency: ult ? 14 : 26,
        quantity: 1,
        blendMode: Phaser.BlendModes.ADD,
      })
      .setDepth(14);
  }

  inkExtras(scene, ax, ay, 16, effect, color);
  let passed = 0;
  let destroyed = false;
  const arrow: ArrowFx = {
    x: ax,
    y: ay,
    dead: false,
    step(dt: number): void {
      if (arrow.dead) return;
      const s = speed * dt;
      arrow.x += dx * s;
      arrow.y += dy * s;
      passed += s;
      g.setPosition(Math.round(arrow.x), Math.round(arrow.y));
      glow?.setPosition(Math.round(arrow.x), Math.round(arrow.y));
      orbFx?.setPosition(Math.round(arrow.x), Math.round(arrow.y));
      if (passed >= dist) {
        arrow.dead = true;
        emitter?.stop();
        g.destroy();
        glow?.destroy();
        if (orbFx) {
          fxBurst(scene, arrow.x, arrow.y, 0xff8c42, 8, 1);
          orbFx.destroy();
        }
        scene.time.delayedCall(ult ? 380 : 230, () => {
          if (!destroyed) {
            destroyed = true;
            emitter?.destroy();
          }
        });
      }
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      emitter?.destroy();
      glow?.destroy();
      orbFx?.destroy();
      g.destroy();
    },
  };
  return arrow;
}

/* ---------- Nổ / va chạm ---------- */

/** Hiệu ứng nổ nhỏ (bụi sáng bắn ra). */
export function fxBurst(
  scene: Phaser.Scene,
  x: number,
  y: number,
  color: number,
  count = 8,
  scale = 1,
): void {
  glowFlash(scene, x, y, color, 1.1 * scale, 0.5, 240, 15);
  const g = scene.add.graphics({ x, y }).setDepth(15);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const len = (8 + (i % 3) * 4) * scale;
    g.lineStyle(i % 2 === 0 ? 2.5 : 1.2, i % 2 === 0 ? 0xffffff : color, 0.95);
    g.lineBetween(Math.cos(a) * 2 * scale, Math.sin(a) * 2 * scale, Math.cos(a) * len, Math.sin(a) * len);
  }
  scene.tweens.add({
    targets: g,
    scaleX: 1.7,
    scaleY: 1.7,
    alpha: 0,
    duration: 230,
    ease: 'Quad.easeOut',
    onComplete: () => g.destroy(),
  });
  sparks(scene, x, y, [color, 0xffffff], Math.min(10, Math.max(3, Math.round(count * 0.7))), {
    speed: 110 * scale,
    life: 260,
    scale: 1.4,
  });
}

/** Hiệu ứng khi trúng đòn tại chỗ. */
export function fxHitSpark(
  scene: Phaser.Scene,
  x: number,
  y: number,
  color: number,
  effect: InkEffect = 'none',
): void {
  sfx('hit');
  const ink = inkStyle(effect, color);
  const main = effect === 'none' || effect === 'rainbow' ? color : ink.main;
  // Vệt chéo hình chữ X
  const g = scene.add.graphics({ x, y }).setDepth(16);
  g.lineStyle(3, 0xffffff, 0.95);
  g.lineBetween(-7, -7, 7, 7);
  g.lineBetween(7, -7, -7, 7);
  g.lineStyle(1.5, main, 0.9);
  g.strokeCircle(0, 0, 9);
  scene.tweens.add({
    targets: g,
    scaleX: 1.9,
    scaleY: 1.9,
    angle: 35,
    alpha: 0,
    duration: 210,
    ease: 'Quad.easeOut',
    onComplete: () => g.destroy(),
  });
  glowFlash(scene, x, y, main, 0.9, 0.55, 180, 15);
  sparks(scene, x, y, effect === 'none' ? [0xffffff, main, 0xffe28a] : ink.tints, 7, { speed: 130, life: 280, scale: 1.4 });
}

/* ---------- Hiệu ứng đạo cụ ---------- */

/** Né: vệt lướt và vòng khí. */
export function fxDodge(scene: Phaser.Scene, x: number, y: number, angle: number): void {
  sfx('dodge');
  const color = 0x8fe8ff;
  glowFlash(scene, x, y - 8, color, 1.3, 0.5, 240, 14);
  // Vệt lướt theo hướng lộn
  const g = scene.add.graphics({ x, y: y - 8 }).setDepth(14).setRotation(angle);
  g.lineStyle(8, color, 0.25);
  g.lineBetween(-26, 0, 10, 0);
  g.lineStyle(3, 0xffffff, 0.85);
  g.lineBetween(-16, -5, 8, 0);
  g.lineBetween(-16, 5, 8, 0);
  scene.tweens.add({
    targets: g,
    x: x + Math.cos(angle) * 18,
    y: y - 8 + Math.sin(angle) * 18,
    alpha: 0,
    duration: 260,
    ease: 'Quad.easeOut',
    onComplete: () => g.destroy(),
  });
  shockRing(scene, x, y - 8, 12, color, 280, 2, 13);
  sparks(scene, x, y - 8, [color, 0xffffff], 10, { speed: 140, life: 320, gravityY: 30 });
}

/** Núp: khói mờ và đốm tím tan ra. */
export function fxHide(scene: Phaser.Scene, x: number, y: number): void {
  sfx('hide');
  const color = 0xb9a8ff;
  glowFlash(scene, x, y - 10, color, 1.4, 0.4, 320, 14);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const puff = scene.add.graphics({ x, y: y - 10 }).setDepth(14);
    puff.fillStyle(i % 2 === 0 ? color : 0x8d7ad6, 0.45);
    puff.fillCircle(0, 0, 5);
    scene.tweens.add({
      targets: puff,
      x: x + Math.cos(a) * 18,
      y: y - 10 + Math.sin(a) * 10 - 8,
      scaleX: 2,
      scaleY: 2,
      alpha: 0,
      duration: 360 + i * 25,
      ease: 'Quad.easeOut',
      onComplete: () => puff.destroy(),
    });
  }
  sparks(scene, x, y - 10, [color, 0xffffff], 12, { speed: 95, life: 380, gravityY: -30, scale: 1.5 });
}

/** Thuốc: vòng hồi máu xanh và hạt bay lên. */
export function fxPotion(scene: Phaser.Scene, x: number, y: number): void {
  sfx('potion');
  const color = 0x69d17a;
  glowFlash(scene, x, y - 10, color, 1.5, 0.55, 380, 14);
  shockRing(scene, x, y - 4, 18, color, 380, 2.5, 13);
  // Dấu cộng hồi máu bay lên
  for (let i = 0; i < 3; i++) {
    const plus = scene.add.graphics({ x: x + (i - 1) * 8, y: y - 12 - i * 4 }).setDepth(15);
    plus.fillStyle(i % 2 === 0 ? 0xffffff : color, 0.95);
    plus.fillRect(-1.5, -5, 3, 10);
    plus.fillRect(-5, -1.5, 10, 3);
    scene.tweens.add({
      targets: plus,
      y: plus.y - 20 - i * 4,
      alpha: 0,
      duration: 520 + i * 80,
      ease: 'Quad.easeOut',
      onComplete: () => plus.destroy(),
    });
  }
  sparks(scene, x, y - 10, [color, 0x8ff29c, 0xffffff], 14, { speed: 85, life: 480, gravityY: -70, scale: 1.6 });
}
