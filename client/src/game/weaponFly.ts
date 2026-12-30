import Phaser from 'phaser';
import { CANVAS_SIZE } from '../../../shared/weapon';
import { VIEW_H, VIEW_W } from './touch';

/** Vị trí khung vẽ vũ khí trên màn hình (pixel CSS) lúc bấm vào trận. */
export interface FlySource {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Thời gian bản vẽ bay từ khung vẽ vào tay nhân vật (giây). */
const FLY_DURATION = 0.42;

/** Chụp vị trí một khung vẽ / thẻ vũ khí đang hiện trên màn hình. */
export function captureFlySource(selector: string): FlySource | null {
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 8 || r.height < 8) return null;
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

/**
 * Bản vẽ vũ khí bay từ chỗ khung vẽ vào đúng bàn tay nhân vật khi vào trận.
 * Chỉ đổi hình ảnh trên máy khách; không đổi vị trí hay va chạm.
 */
export class WeaponFly {
  private t = 0;
  private started = false;
  private sx = 0;
  private sy = 0;
  private ss = 1;

  constructor(
    private scene: Phaser.Scene,
    private src: FlySource,
    private targetScale: number,
  ) {}

  /** Trả về vị trí, cỡ và góc cho khung hình này; null khi bản vẽ đã vào tay. */
  step(
    dt: number,
    hx: number,
    hy: number,
    hrot: number,
  ): { x: number; y: number; scale: number; rot: number } | null {
    if (!this.started) this.begin();
    this.t += dt;
    const p = Math.min(1, this.t / FLY_DURATION);
    if (p >= 1) return null;
    const e = 1 - Math.pow(1 - p, 3);
    // Xoay theo cung ngắn nhất: bản vẽ dựng thẳng rồi nghiêng dần vào tay.
    const rot = Math.atan2(Math.sin(hrot), Math.cos(hrot));
    return {
      x: this.sx + (hx - this.sx) * e,
      y: this.sy + (hy - this.sy) * e,
      scale: this.ss + (this.targetScale - this.ss) * e,
      rot: rot * e,
    };
  }

  private begin(): void {
    this.started = true;
    const canvas = this.scene.game.canvas.getBoundingClientRect();
    const cw = Math.max(1, canvas.width);
    const ch = Math.max(1, canvas.height);
    const cx = ((this.src.left + this.src.width / 2 - canvas.left) / cw) * VIEW_W;
    const cy = ((this.src.top + this.src.height / 2 - canvas.top) / ch) * VIEW_H;
    // Chỗ xuất phát nằm ngoài khung hình thì kéo về sát mép để bản vẽ vẫn bay vào rõ.
    const gx = Math.max(-60, Math.min(VIEW_W + 60, cx));
    const gy = Math.max(-60, Math.min(VIEW_H + 60, cy));
    const wp = this.scene.cameras.main.getWorldPoint(gx, gy);
    this.sx = wp.x;
    this.sy = wp.y;
    // Cỡ ban đầu bằng cỡ khung vẽ trên màn hình, rồi thu về cỡ cầm trong tay.
    this.ss = Math.max(0.2, Math.min(2.2, ((this.src.width / cw) * VIEW_W) / CANVAS_SIZE));
  }
}
