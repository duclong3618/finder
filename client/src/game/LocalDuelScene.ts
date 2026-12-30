// Đấu 2 người cùng máy: P1 dùng W A S D + F, P2 dùng phím mũi tên + dấu chấm (.).
import Phaser from 'phaser';

const W = 480;
const H = 270;
const SPEED = 96;
const MAX_HP = 120;
const DMG = 14;
const RANGE = 44;
const CD = 0.42;

interface Fighter {
  x: number;
  y: number;
  hp: number;
  cd: number;
  swing: number;
  dir: number;
  flash: number;
}

export class LocalDuelScene extends Phaser.Scene {
  private p1!: Fighter;
  private p2!: Fighter;
  private g!: Phaser.GameObjects.Graphics;
  private gTop!: Phaser.GameObjects.Graphics;
  private msg!: Phaser.GameObjects.Text;
  private k1!: Record<string, Phaser.Input.Keyboard.Key>;
  private k2!: Record<string, Phaser.Input.Keyboard.Key>;
  private over = false;
  private t = 0;

  constructor() {
    super('local-duel');
  }

  create(): void {
    this.cameras.main.setBackgroundColor('#171226');
    this.add.rectangle(W / 2, H / 2, W, H, 0x1d1830);
    this.add.rectangle(W / 2, H / 2, W - 40, H - 40).setStrokeStyle(2, 0x4a3d7a);
    this.add.rectangle(W / 2, H / 2, 3, H - 40, 0x2e2650);
    this.g = this.add.graphics().setDepth(10);
    this.gTop = this.add.graphics().setDepth(20);
    this.msg = this.add
      .text(W / 2, 20, 'Đấu 2 người cùng máy · P1: WASD + F · P2: mũi tên + .', {
        fontFamily: 'monospace',
        fontSize: '10px',
        color: '#f0c45c',
        stroke: '#141022',
        strokeThickness: 2,
      })
      .setOrigin(0.5, 0);
    const kb = this.input.keyboard!;
    this.k1 = kb.addKeys('W,A,S,D,F') as Record<string, Phaser.Input.Keyboard.Key>;
    this.k2 = kb.addKeys('UP,DOWN,LEFT,RIGHT,PERIOD') as Record<string, Phaser.Input.Keyboard.Key>;
    this.reset();
  }

  private reset(): void {
    this.over = false;
    this.t = 0;
    this.p1 = { x: 130, y: H / 2, hp: MAX_HP, cd: 0, swing: 0, dir: 1, flash: 0 };
    this.p2 = { x: W - 130, y: H / 2, hp: MAX_HP, cd: 0, swing: 0, dir: -1, flash: 0 };
  }

  private step(f: Fighter, dx: number, dy: number, dt: number): void {
    const len = Math.hypot(dx, dy);
    if (len > 0) {
      f.x = Phaser.Math.Clamp(f.x + (dx / len) * SPEED * dt, 40, W - 40);
      f.y = Phaser.Math.Clamp(f.y + (dy / len) * SPEED * dt, 52, H - 31);
      if (dx !== 0) f.dir = dx > 0 ? 1 : -1;
    }
    if (f.cd > 0) f.cd = Math.max(0, f.cd - dt);
    if (f.swing > 0) f.swing = Math.max(0, f.swing - dt);
    if (f.flash > 0) f.flash = Math.max(0, f.flash - dt);
  }

  private tryHit(a: Fighter, b: Fighter): void {
    if (a.cd > 0 || this.over) return;
    a.cd = CD;
    a.swing = 0.16;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (Math.hypot(dx, dy) <= RANGE) {
      b.hp = Math.max(0, b.hp - DMG);
      b.flash = 0.1;
      this.cameras.main.shake(60, 0.004);
    }
  }

  update(_t: number, delta: number): void {
    const dt = Math.min(delta / 1000, 0.05);
    this.t += dt;
    if (this.over) {
      if (Phaser.Input.Keyboard.JustDown(this.k1.F) || Phaser.Input.Keyboard.JustDown(this.k2.PERIOD)) {
        this.reset();
      }
      this.draw();
      return;
    }
    const k1 = this.k1;
    const k2 = this.k2;
    this.step(this.p1, Number(k1.D?.isDown) - Number(k1.A?.isDown), Number(k1.S?.isDown) - Number(k1.W?.isDown), dt);
    this.step(this.p2, Number(k2.RIGHT?.isDown) - Number(k2.LEFT?.isDown), Number(k2.DOWN?.isDown) - Number(k2.UP?.isDown), dt);
    if (Phaser.Input.Keyboard.JustDown(k1.F)) this.tryHit(this.p1, this.p2);
    if (Phaser.Input.Keyboard.JustDown(k2.PERIOD)) this.tryHit(this.p2, this.p1);
    if (this.p1.hp <= 0 || this.p2.hp <= 0) {
      this.over = true;
    }
    this.draw();
  }

  private draw(): void {
    const g = this.g;
    g.clear();
    const drawBody = (f: Fighter, color: number, name: string): void => {
      const c = f.flash > 0 ? 0xffffff : color;
      g.fillStyle(0x000000, 0.3);
      g.fillEllipse(f.x, f.y + 10, 22, 8);
      g.fillStyle(c, 1);
      g.fillCircle(f.x, f.y, 11);
      g.lineStyle(2, 0x141022, 1);
      g.strokeCircle(f.x, f.y, 11);
      // Vũ khí quét theo hướng nhìn
      const p = f.swing > 0 ? 1 - f.swing / 0.16 : 1;
      const ang = f.swing > 0 ? -1.1 + 2.2 * p : 0.2;
      const dir = f.dir >= 0 ? 1 : -1;
      g.lineStyle(3, 0xe8f1ff, 0.95);
      g.lineBetween(f.x + dir * 8, f.y + 2, f.x + dir * (8 + Math.cos(ang) * 34), f.y + 2 + Math.sin(ang) * 34);
      void name;
    };
    drawBody(this.p1, 0x3ec6b3, 'P1');
    drawBody(this.p2, 0xe2574c, 'P2');
    const top = this.gTop;
    top.clear();
    const bar = (x: number, y: number, hp: number, w: number, flip: boolean, color: number): void => {
      top.fillStyle(0x120e24, 0.9);
      top.fillRect(x, y, w, 7);
      top.lineStyle(1, 0x8a78d6, 0.8);
      top.strokeRect(x, y, w, 7);
      const fw = Math.round((w - 4) * Math.max(0, hp / MAX_HP));
      top.fillStyle(color, 1);
      top.fillRect(flip ? x + w - 2 - fw : x + 2, y + 2, fw, 3);
    };
    bar(16, 16, this.p1.hp, 180, false, 0x3ec6b3);
    bar(W - 196, 16, this.p2.hp, 180, true, 0xe2574c);
    if (this.p1.hp <= 0 || this.p2.hp <= 0) {
      const winner = this.p1.hp <= 0 ? (this.p2.hp <= 0 ? 'Hòa!' : 'P2 thắng!') : 'P1 thắng!';
      this.msg.setText(`${winner} · bấm F hoặc . để đấu lại`);
    }
  }
}
