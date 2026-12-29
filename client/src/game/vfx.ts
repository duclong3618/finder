// Hiệu ứng và bản đồ cho chế độ Đánh quái (vẽ bằng code, không cần file ảnh).
import Phaser from 'phaser';
import { sfx } from './sound';

const ADD = Phaser.BlendModes.ADD;
const R = Phaser.Math.Between;

export function burst(s: Phaser.Scene, x: number, y: number, color: number, n = 10, reach = 30): void {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, d = R(reach / 2, reach);
    const p = s.add.rectangle(x, y, R(2, 4), R(2, 4), color).setBlendMode(ADD).setDepth(9);
    s.tweens.add({ targets: p, x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, alpha: 0, angle: R(-180, 180),
      duration: R(220, 420), ease: 'Cubic.out', onComplete: () => p.destroy() });
  }
}

export function ring(s: Phaser.Scene, x: number, y: number, r: number, color: number): void {
  sfx('slam');
  const glow = s.add.circle(x, y, r, color, 0.18).setBlendMode(ADD).setDepth(8).setScale(0.3);
  const edge = s.add.circle(x, y, r).setStrokeStyle(2, 0xffffff, 0.55).setDepth(8).setScale(0.2);
  s.tweens.add({ targets: [glow, edge], scale: 1, alpha: 0, duration: 300, ease: 'Quad.out',
    onComplete: () => { glow.destroy(); edge.destroy(); } });
  burst(s, x, y, color, Math.min(24, Math.round(r / 4) + 6), r);
}

export function slash(s: Phaser.Scene, x: number, y: number, angle: number, r: number, color: number): void {
  sfx('slash');
  const g = s.add.graphics({ x, y }).setBlendMode(ADD).setDepth(9).setRotation(angle - 0.9);
  [[7, color, 0.2], [3, color, 0.5], [1.5, 0xffffff, 0.75]].forEach(([w, c, al]) => {
    g.lineStyle(w, c, al).beginPath().arc(0, 0, r, -0.8, 0.8).strokePath();
  });
  s.tweens.add({ targets: g, rotation: angle + 0.9, alpha: 0, duration: 180, onComplete: () => g.destroy() });
}

export function damageText(s: Phaser.Scene, x: number, y: number, n: number): void {
  const t = s.add.text(x, y - 8, String(Math.round(n)), { fontFamily: 'monospace', fontSize: n >= 50 ? '14px' : '10px',
    color: n >= 50 ? '#ffd166' : '#ffffff', stroke: '#141022', strokeThickness: 3 }).setOrigin(0.5).setDepth(19);
  s.tweens.add({ targets: t, y: y - 28, alpha: 0, duration: 520, onComplete: () => t.destroy() });
}

export function trail(s: Phaser.Scene, x: number, y: number, r: number, color: number): void {
  const p = s.add.circle(x, y, r, color, 0.6).setBlendMode(ADD).setDepth(6);
  s.tweens.add({ targets: p, alpha: 0, scale: 0.2, duration: 180, onComplete: () => p.destroy() });
}

/** Đảo Dung Nham: biển lửa sủi bọt, nền đá lát, vết nứt phát sáng, tàn lửa bay. */
export function buildMap(s: Phaser.Scene): void {
  s.add.rectangle(240, 135, 480, 270, 0x5c140f);
  for (let i = 0; i < 26; i++) {
    const b = s.add.circle(R(0, 480), i % 2 ? R(0, 20) : R(258, 270), R(3, 9), 0xff6b1a, 0.7);
    s.tweens.add({ targets: b, scale: 1.8, alpha: 0, duration: R(900, 2200), delay: R(0, 1500), repeat: -1 });
  }
  const g = s.add.graphics();
  g.fillStyle(0xff7b25, 0.5).fillRoundedRect(10, 22, 460, 244, 30);
  g.fillStyle(0x241f2e).fillRoundedRect(14, 30, 452, 234, 28);
  g.fillStyle(0x3b3447).fillRoundedRect(14, 24, 452, 232, 28);
  for (let y = 36; y < 236; y += 20) for (let x = 28 + ((y / 20) % 2) * 12; x < 432; x += 30) {
    g.fillStyle(Phaser.Utils.Array.GetRandom([0x443c52, 0x3f374c, 0x494058])).fillRoundedRect(x, y, 27, 17, 3);
    g.fillStyle(0xffffff, 0.06).fillRect(x + 2, y + 1, 22, 2);
  }
  for (let i = 0; i < 9; i++) {
    let x = R(40, 430), y = R(45, 230);
    g.lineStyle(1, 0xff8c42, 0.7).beginPath().moveTo(x, y);
    for (let k = 0; k < 3; k++) g.lineTo((x += R(-14, 14)), (y += R(-8, 10)));
    g.strokePath();
  }
  [[130, 90, 44, 22], [340, 190, 52, 26]].forEach(([x, y, w, h]) => {
    s.add.ellipse(x, y, w + 8, h + 6, 0x17121f);
    s.add.ellipse(x, y, w, h, 0xff5a14);
    const core = s.add.ellipse(x, y, w * 0.55, h * 0.55, 0xffd166, 0.9).setBlendMode(ADD);
    s.tweens.add({ targets: core, scale: 1.45, alpha: 0.35, duration: 900, yoyo: true, repeat: -1 });
  });
  for (let i = 0; i < 22; i++) {
    const e = s.add.rectangle(R(20, 460), R(120, 270), 2, 2, 0xffb347).setBlendMode(ADD).setDepth(10);
    s.tweens.add({ targets: e, y: `-=${R(60, 150)}`, x: `+=${R(-25, 25)}`, alpha: 0, duration: R(2000, 4500), delay: R(0, 2000), repeat: -1 });
  }
}
