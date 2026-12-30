// Lưu và phát lại đoạn cuối trận online (khoảng 20 giây gần nhất).
import Phaser from 'phaser';
import { ARENA_H, ARENA_W } from '../../../shared/pvp';
import { getMap, normalizeMapId, type MapId } from '../../../shared/maps';
import {
  drawMapBushes,
  drawMapProps,
  makeGlowTexture,
  makeGround,
  makePxTexture,
} from './pixelArt';

export interface ReplayFrame {
  t: number;
  /** Mỗi phần tử: [x, y, aim, hp]. */
  p: number[][];
}

export interface ReplayData {
  mapId: MapId;
  frames: ReplayFrame[];
  /** Số người trong trận (2..4). */
  seats: number;
}

const KEY = 'sd4n_replay_v1';
const COLORS = [0x3ec6b3, 0xe2574c, 0xf0c45c, 0xc07bff];

export function saveReplay(data: ReplayData): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* bộ nhớ đầy thì bỏ qua */
  }
}

export function loadReplay(): ReplayData | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const o = JSON.parse(raw) as Partial<ReplayData>;
    if (!o || !Array.isArray(o.frames) || o.frames.length < 10) return null;
    return {
      mapId: normalizeMapId(o.mapId),
      seats: Math.max(2, Math.min(4, Math.floor(Number(o.seats) || 2))),
      frames: o.frames.filter((f): f is ReplayFrame => !!f && Array.isArray(f.p)),
    };
  } catch {
    return null;
  }
}

export function hasReplay(): boolean {
  return !!loadReplay();
}

/** Sân phát lại: chỉ vẽ chấm màu theo vị trí từng người, không có đòn đánh. */
export class ReplayScene extends Phaser.Scene {
  private data2!: ReplayData;
  private dots: Phaser.GameObjects.Container[] = [];
  private bars: Phaser.GameObjects.Graphics | null = null;
  private idx = 0;
  private acc = 0;
  private label!: Phaser.GameObjects.Text;

  constructor() {
    super('replay');
  }

  create(): void {
    this.data2 = loadReplay() ?? { mapId: 'arena', frames: [], seats: 2 };
    this.idx = 0;
    this.acc = 0;
    this.dots = [];
    const map = getMap(this.data2.mapId);
    makeGlowTexture(this);
    makeGround(this, map.id);
    makePxTexture(this);
    this.add.image(0, 0, `ground-${map.id}`).setOrigin(0, 0).setDepth(0);
    drawMapProps(this, map.id);
    drawMapBushes(this, map.id);
    this.cameras.main.setBounds(0, 0, ARENA_W, ARENA_H);
    this.cameras.main.setBackgroundColor('#12101f');
    for (let i = 0; i < this.data2.seats; i++) {
      const c = this.add.container(0, 0).setDepth(10);
      const ring = this.add.circle(0, 0, 11, 0x000000, 0).setStrokeStyle(2, COLORS[i % 4], 0.9);
      const body = this.add.circle(0, -8, 7, COLORS[i % 4], 0.95).setStrokeStyle(1.5, 0x141022, 1);
      const tag = this.add
        .text(0, -22, `P${i + 1}`, { fontFamily: 'monospace', fontSize: '9px', color: '#ffffff', stroke: '#141022', strokeThickness: 2 })
        .setOrigin(0.5);
      c.add([ring, body, tag]);
      this.dots.push(c);
    }
    this.bars = this.add.graphics().setDepth(20);
    this.label = this.add
      .text(240, 8, '🎬 Xem lại trận đấu', { fontFamily: 'monospace', fontSize: '10px', color: '#f0c45c', stroke: '#141022', strokeThickness: 2 })
      .setOrigin(0.5, 0)
      .setScrollFactor(0)
      .setDepth(30);
    this.applyFrame(0);
  }

  private applyFrame(i: number): void {
    const frames = this.data2.frames;
    if (!frames.length) return;
    const f = frames[Math.max(0, Math.min(frames.length - 1, i))];
    this.bars?.clear();
    f.p.forEach((q, seat) => {
      const dot = this.dots[seat];
      if (!dot) return;
      if (!q || q.length < 4) {
        dot.setVisible(false);
        return;
      }
      const hp = q[3];
      dot.setVisible(hp > 0);
      dot.setPosition(Math.round(q[0]), Math.round(q[1]));
      // Thanh máu nhỏ trên đầu
      if (hp > 0) {
        const w = 16;
        const frac = Math.max(0, Math.min(1, hp / 120));
        this.bars?.fillStyle(0x120e24, 0.9);
        this.bars?.fillRect(q[0] - w / 2, q[1] - 34, w, 3);
        this.bars?.fillStyle(frac > 0.4 ? 0x69d17a : 0xe2574c, 1);
        this.bars?.fillRect(q[0] - w / 2, q[1] - 34, Math.round(w * frac), 3);
      }
    });
    const last = frames[frames.length - 1]?.t ?? 0;
    this.label.setText(`🎬 Xem lại · ${f.t.toFixed(1)} / ${last.toFixed(1)} giây · bấm ✕ để đóng`);
  }

  update(_t: number, delta: number): void {
    const frames = this.data2.frames;
    if (frames.length < 2) return;
    this.acc += (Math.min(delta, 50) / 1000) * 30; // 30 khung/giây
    const steps = Math.floor(this.acc);
    if (steps <= 0) return;
    this.acc -= steps;
    this.idx = Math.min(frames.length - 1, this.idx + steps);
    this.applyFrame(this.idx);
    if (this.idx >= frames.length - 1) this.idx = 0;
  }
}
