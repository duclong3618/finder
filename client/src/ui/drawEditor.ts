import {
  CANVAS_SIZE,
  GRIP,
  beautyScore,
  MIN_LENGTH,
  weaponStats,
  type InkEffect,
  type WeaponKind,
  type WeaponStats,
} from '../../../shared/weapon';

export interface DrawState {
  kind: WeaponKind;
  inkPx: number;
  lengthPx: number;
  beauty: number;
  valid: boolean;
  stats: WeaponStats | null;
  color: number;
  colorCss: string;
  effect: InkEffect;
}

export interface WeaponExport {
  canvas: HTMLCanvasElement;
  kind: WeaponKind;
  stats: WeaponStats;
  color: number;
  lengthPx: number;
  effect: InkEffect;
}

export type { InkEffect };
export type BrushMode = 'pen' | 'bucket' | 'picker' | 'hue';

const DEFAULT_COLOR = '#cfd8ea';
const S = CANVAS_SIZE;
const MAX_HISTORY = 24;

const EFFECT_PALETTE: Record<Exclude<InkEffect, 'none'>, string[]> = {
  glow: ['#fff7c2', '#ffe28a', '#ffd166', '#fff0b3'],
  rainbow: ['#ff4d6d', '#ff9f1c', '#ffe66d', '#5fd06a', '#4f9de0', '#9b6be0'],
  fire: ['#fff1a8', '#ffc857', '#ff8c42', '#f2542d', '#e63946'],
  ice: ['#ffffff', '#d7f6ff', '#9be7ff', '#5cc8ff', '#3f9de0'],
  electric: ['#ffffff', '#e9f7ff', '#9ae6ff', '#56ccff', '#b388ff'],
};

function hexToInt(css: string): number {
  return parseInt(css.replace('#', ''), 16) & 0xffffff;
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
}

function hueToHex(h: number, s = 0.78, l = 0.58): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

function hexToHue(css: string): number {
  const n = hexToInt(css);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d < 1e-6) return 0;
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return ((h * 60) + 360) % 360;
}

interface HistoryItem {
  img: ImageData;
  ink: Uint8Array;
  count: number;
}

/** Khung vẽ vũ khí 128x128: nhiều công cụ, mực không giới hạn, mực hiệu ứng. */
export class DrawEditor {
  private ctx: CanvasRenderingContext2D;
  private guide: HTMLCanvasElement;
  private ink = new Uint8Array(S * S);
  private inkCount = 0;
  private undoStack: HistoryItem[] = [];
  private redoStack: HistoryItem[] = [];
  private pointers = new Map<number, { x: number; y: number }>();
  private strokePointer: number | null = null;
  private last: { x: number; y: number } | null = null;
  private pinchDist = 0;
  private zoom = 1;
  private pan = { x: 0, y: 0 };
  private strokeStart = 0;
  private recentColors: string[] = [];
  private effectSeq = 0;

  color = DEFAULT_COLOR;
  size = 4;
  eraser = false;
  mode: BrushMode = 'pen';
  mirror = false;
  effect: InkEffect = 'none';
  kind: WeaponKind = 'sword';
  onColorChange: ((css: string) => void) | null = null;
  onRecentChange: ((colors: string[]) => void) | null = null;
  onChange: ((s: DrawState) => void) | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    guide: HTMLCanvasElement,
  ) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Không lấy được canvas 2D');
    this.ctx = ctx;
    this.ctx.imageSmoothingEnabled = false;
    this.guide = guide;
    this.drawGuide();
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onUp);
  }

  setKind(kind: WeaponKind): void {
    if (this.kind === kind) return;
    this.kind = kind;
    this.drawGuide();
    this.emit();
  }

  setColor(css: string): void {
    if (!/^#[0-9a-fA-F]{6}$/.test(css)) return;
    this.color = css.toLowerCase();
    this.eraser = false;
    this.recentColors = [this.color, ...this.recentColors.filter((c) => c !== this.color)].slice(0, 8);
    this.onColorChange?.(this.color);
    this.onRecentChange?.(this.recentColors);
  }

  setZoom(zoom: number): void {
    this.zoom = Math.max(1, Math.min(3, zoom));
    if (this.zoom === 1) this.pan = { x: 0, y: 0 };
    this.applyTransform();
  }

  getZoom(): number {
    return this.zoom;
  }

  private applyTransform(): void {
    const scale = this.canvas.clientWidth / S || 1;
    this.canvas.style.transform =
      this.zoom > 1
        ? `translate(${this.pan.x * scale}px, ${this.pan.y * scale}px) scale(${this.zoom})`
        : '';
    this.guide.style.transform = this.canvas.style.transform;
  }

  private toCanvas(e: PointerEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * S);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * S);
    return {
      x: Math.max(0, Math.min(S - 1, x)),
      y: Math.max(0, Math.min(S - 1, y)),
    };
  }

  private onDown = (e: PointerEvent): void => {
    e.preventDefault();
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* bỏ qua */ }
    const p = this.toCanvas(e);
    this.pointers.set(e.pointerId, p);
    if (this.pointers.size === 2) {
      this.strokePointer = null;
      this.last = null;
      const [a, b] = [...this.pointers.values()];
      this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
      this.undo();
      return;
    }
    if (this.pointers.size > 1) return;
    this.strokePointer = e.pointerId;
    this.strokeStart = performance.now();
    this.effectSeq = 0;
    if (this.mode === 'hue') {
      this.hueDrag(p);
      return;
    }
    if (this.mode === 'picker') {
      const idx = p.y * S + p.x;
      if (this.ink[idx]) {
        const d = this.ctx.getImageData(p.x, p.y, 1, 1).data;
        this.setColor(rgbToHex(d[0], d[1], d[2]));
        this.mode = 'pen';
        this.onModeChange?.('pen');
      }
      return;
    }
    this.pushUndo();
    if (this.mode === 'bucket') {
      this.flood(p.x, p.y);
      this.emit();
      return;
    }
    this.last = p;
    this.stamp(p.x, p.y);
    this.emit();
  };

  onModeChange: ((mode: BrushMode) => void) | null = null;

  private onMove = (e: PointerEvent): void => {
    if (!this.pointers.has(e.pointerId)) return;
    e.preventDefault();
    const p = this.toCanvas(e);
    this.pointers.set(e.pointerId, p);
    if (this.pointers.size === 2 && this.zoom > 1) {
      const [a, b] = [...this.pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinchDist > 0) this.setZoom(this.zoom * (dist / this.pinchDist));
      this.pinchDist = dist;
      const mid = { x: (a.x + b.x) / 2 - S / 2, y: (a.y + b.y) / 2 - S / 2 };
      this.pan = {
        x: Math.max(-S * (this.zoom - 1) / 2, Math.min(S * (this.zoom - 1) / 2, mid.x)),
        y: Math.max(-S * (this.zoom - 1) / 2, Math.min(S * (this.zoom - 1) / 2, mid.y)),
      };
      this.applyTransform();
      return;
    }
    if (e.pointerId !== this.strokePointer || !this.last) return;
    if (this.mode === 'hue') {
      this.hueDrag(p);
      return;
    }
    this.strokeLine(this.last.x, this.last.y, p.x, p.y);
    this.last = p;
    this.emit();
  };

  private onUp = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinchDist = 0;
    if (e.pointerId !== this.strokePointer) return;
    this.strokePointer = null;
    this.last = null;
    this.emit();
  };

  private hueDrag(p: { x: number; y: number }): void {
    const hue = ((Math.atan2(p.y - S / 2, p.x - S / 2) * 180) / Math.PI + 360) % 360;
    this.setColor(hueToHex(hue));
    this.mode = 'pen';
    this.onModeChange?.('pen');
  }

  private paintAt(x: number, y: number, css: string): void {
    const idx = y * S + x;
    this.ink[idx] = 1;
    this.ctx.fillStyle = css;
    this.ctx.fillRect(x, y, 1, 1);
  }

  private strokeColor(x: number, y: number): string {
    if (this.eraser) return '';
    if (this.effect === 'none') return this.color;
    const palette = EFFECT_PALETTE[this.effect];
    if (this.effect === 'rainbow' || this.effect === 'fire' || this.effect === 'ice' || this.effect === 'electric') {
      const phase = Math.floor(performance.now() / 90) + Math.floor((x + y) / 5) + this.effectSeq;
      return palette[((phase % palette.length) + palette.length) % palette.length];
    }
    const d = Math.hypot(x - GRIP.x, y - GRIP.y);
    const pulse = (Math.sin(d / 7 - performance.now() / 260) + 1) / 2;
    return palette[Math.min(palette.length - 1, Math.floor(pulse * palette.length))];
  }

  private stamp(x: number, y: number): void {
    const r = this.size / 2;
    const rr = this.eraser ? r + 0.9 : r + 0.25;
    const rrn = Math.ceil(rr);
    const stamps: [number, number][] = [[x, y]];
    if (this.mirror) stamps.push([S - 1 - x, y]);
    for (const [cx, cy] of stamps) {
      for (let dy = -rrn; dy <= rrn; dy++) {
        for (let dx = -rrn; dx <= rrn; dx++) {
          if (dx * dx + dy * dy > rr * rr) continue;
          const px = cx + dx, py = cy + dy;
          if (px < 0 || py < 0 || px >= S || py >= S) continue;
          const idx = py * S + px;
          if (this.eraser) {
            if (this.ink[idx]) { this.ink[idx] = 0; this.inkCount--; }
            this.ctx.clearRect(px, py, 1, 1);
          } else if (!this.ink[idx]) {
            this.ink[idx] = 1;
            this.inkCount++;
            this.ctx.fillStyle = this.strokeColor(px, py);
            this.ctx.fillRect(px, py, 1, 1);
          }
        }
      }
    }
    this.effectSeq++;
  }

  private strokeLine(x0: number, y0: number, x1: number, y1: number): void {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist / Math.max(1, this.size * 0.35)));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      this.stamp(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t));
    }
  }

  private flood(sx: number, sy: number): void {
    const startIdx = sy * S + sx;
    const target = this.ctx.getImageData(sx, sy, 1, 1).data;
    const tr = target[0], tg = target[1], tb = target[2], ta = target[3];
    const fill = this.eraser ? null : this.strokeColor(sx, sy);
    const seen = new Uint8Array(S * S);
    const stack = [startIdx];
    seen[startIdx] = 1;
    while (stack.length) {
      const idx = stack.pop()!;
      const x = idx % S, y = (idx / S) | 0;
      const d = this.ctx.getImageData(x, y, 1, 1).data;
      if (d[0] !== tr || d[1] !== tg || d[2] !== tb || d[3] !== ta) continue;
      if (fill) {
        this.paintAt(x, y, fill);
        if (!this.ink[idx]) { this.ink[idx] = 1; this.inkCount++; }
      } else {
        if (this.ink[idx]) { this.ink[idx] = 0; this.inkCount--; }
        this.ctx.clearRect(x, y, 1, 1);
      }
      const neighbors = [x > 0 ? idx - 1 : -1, x < S - 1 ? idx + 1 : -1, y > 0 ? idx - S : -1, y < S - 1 ? idx + S : -1];
      for (const j of neighbors) if (j >= 0 && !seen[j]) { seen[j] = 1; stack.push(j); }
    }
  }

  private pushUndo(): void {
    this.undoStack.push({
      img: this.ctx.getImageData(0, 0, S, S),
      ink: this.ink.slice(),
      count: this.inkCount,
    });
    if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
    this.redoStack = [];
  }

  private applyHistory(from: HistoryItem[], to: HistoryItem[]): void {
    const snap = from.pop();
    if (!snap) return;
    to.push({ img: this.ctx.getImageData(0, 0, S, S), ink: this.ink.slice(), count: this.inkCount });
    this.ctx.putImageData(snap.img, 0, 0);
    this.ink.set(snap.ink);
    this.inkCount = snap.count;
    this.emit();
  }

  undo(): void { this.applyHistory(this.undoStack, this.redoStack); }
  redo(): void { this.applyHistory(this.redoStack, this.undoStack); }

  clearAll(): void {
    this.pushUndo();
    this.ctx.clearRect(0, 0, S, S);
    this.ink.fill(0);
    this.inkCount = 0;
    this.emit();
  }

  loadSample(): void {
    this.pushUndo();
    this.ctx.clearRect(0, 0, S, S);
    this.ink.fill(0);
    this.inkCount = 0;
    const g = this.ctx;
    const R = (x: number, y: number, w: number, h: number, c: string): void => {
      g.fillStyle = c;
      g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    };

    if (this.kind === 'sword') {
      R(60, 16, 8, 76, '#cfd8ea'); R(60, 16, 2, 76, '#eef3fb'); R(66, 16, 2, 76, '#93a7c9');
      R(63, 12, 2, 2, '#eef3fb'); R(62, 14, 4, 1, '#cfd8ea'); R(61, 15, 6, 1, '#cfd8ea');
      R(46, 92, 36, 6, '#f0c45c'); R(46, 92, 36, 1, '#ffe08a'); R(46, 96, 36, 2, '#c79a3a');
      R(60, 98, 8, 20, '#6b4529'); R(60, 98, 2, 20, '#8a5f3a');
      for (const y of [101, 106, 111]) R(60, y, 8, 2, '#4a2f1c');
      R(59, 118, 10, 4, '#c79a3a'); R(60, 118, 8, 2, '#f0c45c');
    } else if (this.kind === 'axe') {
      R(61, 44, 6, 74, '#6b4529'); R(61, 44, 2, 74, '#8a5f3a'); R(65, 44, 2, 74, '#4a2f1c');
      for (const y of [80, 88, 96, 104]) R(61, y, 6, 2, '#4a2f1c');
      R(59, 118, 10, 4, '#c79a3a'); R(60, 118, 8, 2, '#f0c45c');
      R(68, 22, 8, 40, '#cfd8ea'); R(76, 26, 8, 32, '#b7c4dd'); R(84, 30, 4, 24, '#93a7c9');
      R(68, 22, 2, 40, '#eef3fb'); R(68, 18, 6, 4, '#eef3fb'); R(68, 62, 8, 4, '#93a7c9');
      R(60, 38, 8, 10, '#f0c45c'); R(60, 38, 8, 2, '#ffe08a');
    } else if (this.kind === 'spear') {
      R(62, 34, 4, 84, '#8a5f3a'); R(62, 34, 1, 84, '#b07a4a'); R(65, 34, 1, 84, '#5c3d24');
      R(63, 8, 2, 2, '#eef3fb'); R(62, 10, 4, 2, '#cfd8ea'); R(61, 12, 6, 4, '#cfd8ea');
      R(60, 16, 8, 6, '#cfd8ea'); R(61, 22, 6, 4, '#b7c4dd'); R(62, 26, 4, 4, '#93a7c9');
      R(64, 9, 1, 19, '#eef3fb'); R(56, 36, 16, 3, '#e2574c'); R(60, 34, 8, 2, '#f0c45c');
      R(60, 118, 8, 4, '#c79a3a');
    } else if (this.kind === 'trident') {
      R(62, 38, 4, 80, '#4f9de0'); R(62, 38, 1, 80, '#8fc4f0'); R(65, 38, 1, 80, '#2f6fb0');
      R(44, 36, 40, 6, '#f0c45c'); R(44, 36, 40, 1, '#ffe08a'); R(44, 40, 40, 2, '#c79a3a');
      for (const x of [44, 80]) {
        R(x, 14, 4, 22, '#f0c45c'); R(x, 14, 1, 22, '#ffe08a'); R(x, 10, 4, 2, '#eef3fb');
      }
      R(62, 8, 4, 28, '#f0c45c'); R(62, 8, 1, 28, '#ffe08a'); R(62, 4, 4, 2, '#eef3fb');
      R(62, 34, 4, 10, '#3ec6b3'); R(63, 35, 2, 8, '#9ff0e4'); R(60, 118, 8, 4, '#c79a3a');
    } else if (this.kind === 'bow') {
      const P0 = { x: 14, y: 100 }, P1 = { x: 64, y: -30 }, P2 = { x: 114, y: 100 };
      for (let i = 0; i <= 30; i++) {
        const t = i / 30, u = 1 - t;
        const x = u * u * P0.x + 2 * u * t * P1.x + t * t * P2.x;
        const y = u * u * P0.y + 2 * u * t * P1.y + t * t * P2.y;
        R(x - 2, y - 2, 5, 5, '#6b4529'); R(x - 2, y - 2, 2, 2, '#a06c42');
        if (i % 5 === 0) R(x - 1, y - 1, 3, 3, '#f0c45c');
      }
      R(14, 99, 101, 1, '#e8e2d0'); R(12, 98, 4, 4, '#f0c45c'); R(113, 98, 4, 4, '#f0c45c');
      R(58, 44, 12, 8, '#f0c45c'); R(58, 44, 12, 2, '#ffe08a');
    } else if (this.kind === 'mace') {
      R(62, 44, 4, 74, '#6b4529'); R(62, 44, 1, 74, '#8a5f3a');
      for (const y of [58, 68, 78, 88]) R(62, y, 4, 2, '#4a2f1c');
      R(56, 42, 16, 5, '#c79a3a'); R(56, 42, 16, 1, '#ffe08a'); R(59, 118, 10, 4, '#c79a3a');
      R(51, 16, 26, 24, '#9aa6c4'); R(51, 16, 3, 24, '#c7d0e6'); R(74, 16, 3, 24, '#69738f');
      R(51, 36, 26, 4, '#4a5270'); R(58, 16, 3, 24, '#f0c45c'); R(67, 16, 3, 24, '#f0c45c');
      R(62, 8, 4, 8, '#cfd8ea'); R(46, 24, 5, 8, '#cfd8ea'); R(77, 24, 5, 8, '#cfd8ea');
    } else if (this.kind === 'mage') {
      // Trượng phép: thân gỗ chạm vàng, vòng trăng ôm viên ngọc tím phát sáng.
      const disc = (cx: number, cy: number, r: number, c: string): void => {
        for (let yy = -r; yy <= r; yy++) {
          for (let xx = -r; xx <= r; xx++) {
            if (xx * xx + yy * yy <= r * r) R(cx + xx, cy + yy, 1, 1, c);
          }
        }
      };
      // Thân trượng
      R(62, 42, 4, 76, '#6b4529'); R(62, 42, 1, 76, '#8a5f3a'); R(65, 42, 1, 76, '#4a2f1c');
      for (const y of [58, 68, 78, 88, 98]) R(62, y, 4, 2, '#4a2f1c');
      // Đai vàng dưới đầu trượng + viên ngọc nhỏ
      R(55, 38, 18, 5, '#f0c45c'); R(55, 38, 18, 1, '#ffe08a'); R(55, 41, 18, 2, '#c79a3a');
      R(62, 37, 4, 4, '#9be7ff'); R(63, 38, 2, 1, '#ffffff');
      // Đuôi trượng
      R(59, 114, 10, 4, '#c79a3a'); R(60, 114, 8, 2, '#f0c45c'); R(62, 112, 4, 2, '#f0c45c');
      // Vòng trăng vàng ôm quanh ngọc
      for (let a = 0; a < Math.PI * 2; a += 0.07) {
        const px = Math.cos(a), py = Math.sin(a);
        const c = py < -0.35 ? '#ffe08a' : py > 0.45 ? '#c79a3a' : '#f0c45c';
        R(64 + px * 14 - 1, 23 + py * 14 - 1, 3, 3, c);
      }
      // Hai mấu vàng hai bên và mũi nhọn trên đỉnh
      R(47, 22, 3, 9, '#f0c45c'); R(48, 17, 3, 6, '#ffe08a'); R(48, 17, 2, 2, '#fff5d6');
      R(78, 22, 3, 9, '#f0c45c'); R(77, 17, 3, 6, '#ffe08a'); R(78, 17, 2, 2, '#fff5d6');
      R(63, 5, 2, 5, '#f0c45c'); R(63, 3, 2, 2, '#fff5d6');
      // Viên ngọc tím nhiều lớp sáng
      disc(64, 23, 10, '#4f3bb0');
      disc(64, 23, 9, '#7a5cf0');
      disc(64, 23, 6, '#c9a7ff');
      disc(62, 21, 3, '#f3e8ff');
      R(61, 20, 2, 2, '#ffffff');
      // Đốm sáng lấp lánh
      R(44, 32, 1, 3, '#9be7ff'); R(43, 33, 3, 1, '#9be7ff');
      R(82, 32, 1, 3, '#c9a7ff'); R(81, 33, 3, 1, '#c9a7ff');
      R(56, 8, 1, 3, '#fff5d6'); R(55, 9, 3, 1, '#fff5d6');
      R(73, 10, 1, 2, '#9be7ff');
    } else {
      R(44, 114, 28, 4, '#8a5a22'); R(44, 114, 28, 1, '#f0c45c');
      for (const x of [46, 51, 58, 62]) R(x, 102, 3, 12, '#c98a3a');
      R(44, 90, 24, 12, '#c98a3a'); R(44, 90, 24, 2, '#e8b45a'); R(44, 99, 24, 3, '#8a5a22');
      R(46, 92, 14, 4, '#3ec6b3'); R(46, 92, 14, 1, '#9ff0e4');
      R(62, 74, 8, 16, '#c98a3a'); R(64, 64, 12, 10, '#d99b45'); R(76, 68, 5, 5, '#c98a3a');
      R(68, 68, 2, 2, '#141022'); R(66, 58, 3, 6, '#e8b45a'); R(60, 72, 4, 14, '#8a5a22');
      R(38, 88, 6, 3, '#8a5a22'); R(33, 91, 5, 10, '#8a5a22');
    }

    this.rebuildMask();
    this.emit();
  }

  private rebuildMask(): void {
    const data = this.ctx.getImageData(0, 0, S, S).data;
    this.ink.fill(0);
    let count = 0;
    for (let i = 0; i < S * S; i++) {
      if (data[i * 4 + 3] > 127) { this.ink[i] = 1; count++; }
    }
    this.inkCount = count;
  }

  toDataURL(): string {
    return this.canvas.toDataURL('image/png');
  }

  loadDataURL(url: string): Promise<boolean> {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        this.ctx.clearRect(0, 0, S, S);
        this.ctx.drawImage(img, 0, 0, S, S);
        this.rebuildMask();
        this.undoStack = [];
        this.redoStack = [];
        this.emit();
        resolve(true);
      };
      img.onerror = () => resolve(false);
      img.src = url;
    });
  }

  state(): DrawState {
    let lengthPx = 0;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        if (!this.ink[y * S + x]) continue;
        const d = Math.hypot(x - GRIP.x, y - GRIP.y);
        if (d > lengthPx) lengthPx = d;
      }
    }
    const inkPx = this.inkCount;
    const valid = inkPx >= 1 && lengthPx >= MIN_LENGTH;
    const beauty = beautyScore(this.ctx.getImageData(0, 0, S, S).data);
    const stats = valid ? weaponStats(lengthPx, beauty, this.kind) : null;
    const colorCss = this.dominantColor();
    return {
      kind: this.kind,
      inkPx,
      lengthPx,
      beauty,
      valid,
      stats,
      color: hexToInt(colorCss),
      colorCss,
      effect: this.effect,
    };
  }

  private dominantColor(): string {
    if (this.inkCount === 0) return DEFAULT_COLOR;
    const d = this.ctx.getImageData(0, 0, S, S).data;
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < S * S; i++) {
      if (d[i * 4 + 3] <= 127) continue;
      r += d[i * 4]; g += d[i * 4 + 1]; b += d[i * 4 + 2]; n++;
    }
    if (n === 0) return DEFAULT_COLOR;
    r /= n; g /= n; b /= n;
    const m = Math.max(r, g, b, 1);
    const k = Math.min(1.8, 225 / m);
    return rgbToHex(r * k, g * k, b * k);
  }

  emit(): void {
    this.onChange?.(this.state());
  }

  exportWeapon(): WeaponExport | null {
    const s = this.state();
    if (!s.valid || !s.stats || this.inkCount === 0) return null;
    return {
      canvas: this.canvas,
      kind: this.kind,
      stats: s.stats,
      color: s.color,
      lengthPx: s.lengthPx,
      effect: this.effect,
    };
  }

  private drawGuide(): void {
    const g = this.guide.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, S, S);
    g.fillStyle = 'rgba(243,236,255,0.16)';
    g.strokeStyle = 'rgba(243,236,255,0.16)';
    const R = (x: number, y: number, w: number, h: number): void => { g.fillRect(x, y, w, h); };
    if (this.kind === 'sword') {
      g.beginPath(); g.moveTo(64, 10); g.lineTo(72, 24); g.lineTo(72, 90); g.lineTo(56, 90); g.lineTo(56, 24);
      g.closePath(); g.fill(); R(44, 90, 40, 7); R(60, 97, 8, 20);
      g.beginPath(); g.arc(64, 121, 5, 0, Math.PI * 2); g.fill();
    } else if (this.kind === 'axe') {
      R(61, 42, 6, 76); g.beginPath(); g.moveTo(66, 18); g.lineTo(90, 26); g.lineTo(90, 62); g.lineTo(66, 70);
      g.closePath(); g.fill();
    } else if (this.kind === 'spear') {
      R(62, 34, 4, 84); g.beginPath(); g.moveTo(64, 6); g.lineTo(71, 18); g.lineTo(67, 32);
      g.lineTo(61, 32); g.lineTo(57, 18); g.closePath(); g.fill();
    } else if (this.kind === 'trident') {
      R(62, 36, 4, 82); R(44, 36, 40, 5); R(44, 10, 4, 26); R(62, 4, 4, 32); R(80, 10, 4, 26);
    } else if (this.kind === 'bow') {
      g.lineWidth = 5; g.lineJoin = 'round'; g.beginPath(); g.moveTo(14, 100); g.quadraticCurveTo(64, -24, 114, 100); g.stroke();
      R(14, 99, 101, 2);
    } else if (this.kind === 'mace') {
      R(62, 44, 4, 76); R(51, 16, 26, 28); R(62, 6, 4, 10); R(46, 24, 5, 10); R(77, 24, 5, 10);
    } else if (this.kind === 'mage') {
      R(62, 42, 4, 76);
      R(56, 36, 16, 6);
      g.beginPath(); g.arc(64, 24, 12, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(64, 4); g.lineTo(70, 16); g.lineTo(64, 12); g.lineTo(58, 16); g.closePath(); g.fill();
      R(59, 118, 10, 4);
    } else {
      R(44, 112, 32, 6); R(42, 84, 28, 18); R(62, 62, 12, 22); R(66, 52, 16, 12); R(68, 46, 4, 6);
      R(46, 102, 4, 12); R(54, 102, 4, 12); R(62, 102, 4, 12); R(34, 80, 8, 4); R(28, 84, 6, 12);
    }
    g.strokeStyle = '#f0c45c'; g.lineWidth = 2;
    g.beginPath(); g.arc(GRIP.x, GRIP.y, 4.5, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#f0c45c'; g.beginPath(); g.arc(GRIP.x, GRIP.y, 1.6, 0, Math.PI * 2); g.fill();
  }
}
