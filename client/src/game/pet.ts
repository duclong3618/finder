// Mèo nhỏ đi theo người chơi (chỉ trang trí).
import Phaser from 'phaser';

export class Pet {
  private c: Phaser.GameObjects.Container;
  private tail: Phaser.GameObjects.Graphics;
  private x: number;
  private y: number;
  private t = 0;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    this.x = x;
    this.y = y;
    this.c = scene.add.container(x, y).setDepth(11);
    const shadow = scene.add.ellipse(0, 1, 14, 6, 0x000000, 0.28);
    const body = scene.add.ellipse(0, -5, 14, 10, 0xf0a53c).setStrokeStyle(1, 0x8a5a22, 0.7);
    const head = scene.add.circle(0, -12, 5.5, 0xf0a53c).setStrokeStyle(1, 0x8a5a22, 0.7);
    const earL = scene.add.triangle(-3.5, -17, -2, 4, 3, 4, 1, -1, 0xf0a53c);
    const earR = scene.add.triangle(3.5, -17, -2, 4, 3, 4, 1, -1, 0xf0a53c);
    const eyeL = scene.add.circle(-2, -12, 1, 0x2a1a33);
    const eyeR = scene.add.circle(2, -12, 1, 0x2a1a33);
    const nose = scene.add.circle(0, -9.5, 1, 0xf07a8c);
    const tail = scene.add.graphics();
    tail.lineStyle(2.2, 0xe08f2c, 1);
    tail.beginPath();
    tail.moveTo(6, -5);
    tail.lineTo(11, -9);
    tail.lineTo(13, -14);
    tail.strokePath();
    this.tail = tail;
    this.c.add([shadow, body, tail, head, earL, earR, eyeL, eyeR, nose]);
  }

  /** Chạy theo vị trí chủ; offset là chỗ đứng sau lưng chủ. */
  update(tx: number, ty: number, dt: number, offsetX = -18, offsetY = 8): void {
    const gx = tx + offsetX;
    const gy = ty + offsetY;
    const k = Math.min(1, dt * 6);
    this.x += (gx - this.x) * k;
    this.y += (gy - this.y) * k;
    this.t += dt;
    this.c.setPosition(Math.round(this.x), Math.round(this.y + Math.sin(this.t * 6) * 1.2));
    this.c.setScale(tx < this.x ? -1 : 1, 1);
    this.tail.setRotation(Math.sin(this.t * 5) * 0.25);
  }

  destroy(): void {
    this.c.destroy();
  }
}
