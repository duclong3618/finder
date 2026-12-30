import Phaser from 'phaser';
import { sfx } from './sound';

export interface HitVisual {
  name?: string;
  tint: Phaser.GameObjects.Image;
  x: number;
  y: number;
  amount: number;
  ult?: boolean;
  flash?: number;
  onFlashEnd?: () => void;
}

export class HitFeel {
  private hitStop = 0;
  private lastHit = -1;

  constructor(private scene: Phaser.Scene) {}

  reset(): void {
    this.hitStop = 0;
  }

  /** Chi khung hinh cua may khach cham lai; khong anh huong input hay mo phong may chu. */
  tick(dt: number): number {
    if (this.hitStop <= 0) return dt;
    this.hitStop = Math.max(0, this.hitStop - dt);
    return 0;
  }

  trigger(v: HitVisual): void {
    const s = this.scene;
    const now = s.time.now;
    if (now - this.lastHit > 160) {
      this.hitStop = v.ult ? 0.08 : 0.05 + Math.min(0.03, v.amount * 0.0008);
    }
    this.lastHit = now;

    v.tint.setTintFill(0xffffff);
    if (v.flash === undefined) {
      const delay = Math.max(35, this.hitStop * 1000);
      s.time.delayedCall(delay, () => {
        if (v.tint.active) v.tint.clearTint();
        v.onFlashEnd?.();
      });
    }

    if (v.name) {
      const label = s.add
        .text(v.x, v.y - 42, v.name, {
          fontFamily: '"Courier New", ui-monospace, monospace',
          fontSize: '9px',
          fontStyle: 'bold',
          color: '#f0c45c',
          stroke: '#141022',
          strokeThickness: 2,
        })
        .setOrigin(0.5)
        .setDepth(31);
      s.tweens.add({ targets: label, y: label.y - 10, alpha: 0, duration: 420, onComplete: () => label.destroy() });
    }

    sfx(v.ult ? 'ultHit' : 'hit');
    this.damageNumber(v.x, v.y, v.amount, v.ult === true);
  }

  private damageNumber(x: number, y: number, amount: number, ult: boolean): void {
    const s = this.scene;
    const t = s.add
      .text(Math.round(x), Math.round(y), `${ult ? '' : '-'}${Math.round(amount)}`, {
        fontFamily: '"Courier New", ui-monospace, monospace',
        fontSize: ult ? '22px' : '12px',
        fontStyle: 'bold',
        color: ult ? '#ffd166' : '#ffffff',
        stroke: '#141022',
        strokeThickness: ult ? 4 : 2,
      })
      .setOrigin(0.5)
      .setDepth(32)
      .setScale(ult ? 1.6 : 1.2);
    s.tweens.add({ targets: t, scaleX: 1, scaleY: 1, duration: 110, ease: 'Back.easeOut' });
    s.tweens.add({
      targets: t,
      y: y - (ult ? 34 : 18),
      alpha: 0,
      duration: ult ? 680 : 480,
      delay: 80,
      ease: 'Quad.easeOut',
      onComplete: () => t.destroy(),
    });
  }
}
