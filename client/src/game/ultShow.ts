import Phaser from 'phaser';
import { CANVAS_SIZE, GRIP } from '../../../shared/weapon';
import { VIEW_H, VIEW_W } from './touch';

const FONT = '"Courier New", ui-monospace, monospace';

export interface UltShowTarget {
  canvas: HTMLCanvasElement;
  color: number;
  name: string;
  x: number;
  y: number;
  aim?: number;
  scale?: number;
}

/** Cutscene chieu cuoi: toi nhe, hien ten chieu, zoom ngan roi tra lai. Chi ve tren may khach. */
export class UltShow {
  private busy = false;
  private overlay?: Phaser.GameObjects.Rectangle;
  private panel?: Phaser.GameObjects.Container;
  private displayed = new Set<string>();

  constructor(private scene: Phaser.Scene) {}

  reset(): void {
    this.overlay?.destroy();
    this.panel?.destroy();
    this.overlay = undefined;
    this.panel = undefined;
    this.displayed.clear();
    this.busy = false;
  }

  play(target: UltShowTarget, key = ''): void {
    if (this.busy || (key && this.displayed.has(key))) return;
    if (key) this.displayed.add(key);
    this.busy = true;
    const s = this.scene;
    const cam = s.cameras.main;
    const baseZoom = cam.zoom;
    const cx = VIEW_W / 2;

    const overlay = s.add
      .rectangle(cx, VIEW_H / 2, VIEW_W, VIEW_H, 0x07050f, 0.42)
      .setScrollFactor(0)
      .setDepth(190);
    this.overlay = overlay;

    const panel = s.add.container(cx, VIEW_H / 2).setScrollFactor(0).setDepth(191).setAlpha(0);
    const back = s.add.graphics();
    back.fillStyle(0x0c0a1a, 0.9);
    back.fillRect(-150, -52, 300, 104);
    back.lineStyle(2, target.color, 0.95);
    back.strokeRect(-150, -52, 300, 104);
    back.fillStyle(target.color, 0.16);
    back.fillRect(-146, -48, 292, 96);
    const beam = s.add.rectangle(0, 0, 300, 3, target.color, 0.75).setBlendMode(Phaser.BlendModes.ADD);
    panel.add([back, beam]);

    const texKey = `ult-cut-${s.time.now}-${Math.floor(Math.random() * 1e6)}`;
    const c2d = document.createElement('canvas');
    c2d.width = CANVAS_SIZE;
    c2d.height = CANVAS_SIZE;
    c2d.getContext('2d')?.drawImage(target.canvas, 0, 0);
    s.textures.addCanvas(texKey, c2d);
    const weapon = s.add
      .image(0, 6, texKey)
      .setOrigin(GRIP.x / CANVAS_SIZE, GRIP.y / CANVAS_SIZE)
      .setScale((target.scale ?? 1) * 0.62)
      .setRotation((target.aim ?? 0) + Math.PI / 4)
      .setTint(target.color);
    panel.add(weapon);

    const name = s.add
      .text(0, 32, target.name, {
        fontFamily: FONT,
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#fff5d6',
        stroke: '#141022',
        strokeThickness: 3,
      })
      .setOrigin(0.5);
    panel.add(name);
    this.panel = panel;

    const glow = s.add
      .image(target.x, target.y, 'glow')
      .setTint(target.color)
      .setScale(1.5)
      .setAlpha(0.6)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(45);

    s.tweens.add({ targets: overlay, alpha: 0.7, duration: 110, yoyo: true, hold: 260, onComplete: () => overlay.destroy() });
    s.tweens.add({
      targets: panel,
      alpha: 1,
      scaleX: 1.06,
      scaleY: 1.06,
      duration: 140,
      ease: 'Back.easeOut',
      onComplete: () => {
        s.tweens.add({ targets: panel, scaleX: 1, scaleY: 1, duration: 120 });
      },
    });
    s.tweens.add({ targets: weapon, angle: '+=10', scaleX: (target.scale ?? 1) * 0.72, duration: 480, ease: 'Quad.easeOut' });
    s.tweens.add({ targets: beam, scaleY: 3, alpha: 0.15, duration: 380, ease: 'Quad.easeOut' });
    s.tweens.add({ targets: glow, scale: 4.2, alpha: 0, duration: 420, onComplete: () => glow.destroy() });
    s.tweens.add({ targets: cam, zoom: Math.min(1.18, baseZoom * 1.14), duration: 130, ease: 'Quad.easeOut' });

    s.time.delayedCall(430, () => {
      s.tweens.add({ targets: panel, alpha: 0, duration: 120, onComplete: () => panel.destroy() });
      s.tweens.add({ targets: cam, zoom: baseZoom, duration: 180, ease: 'Sine.easeOut' });
    });
    s.time.delayedCall(580, () => {
      this.busy = false;
      this.panel = undefined;
      this.overlay = undefined;
    });
  }
}
