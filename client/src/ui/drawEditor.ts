import {
  CANVAS_SIZE,
  GRIP,
  MAX_INK,
  MIN_INK,
  MIN_LENGTH,
  weaponStats,
  type WeaponKind,
  type WeaponStats,
} from '../../../shared/weapon';

export interface DrawState {
  kind: WeaponKind;
  inkPx: number;
  lengthPx: number;
  inkRatio: number;
  valid: boolean;
  full: boolean;
  stats: WeaponStats | null;
  color: number;
  colorCss: string;
}

export interface WeaponExport {
  canvas: HTMLCanvasElement;
  kind: WeaponKind;
  stats: WeaponStats;
  color: number;
  lengthPx: number;
}

const DEFAULT_COLOR = '#cfd8ea';
const S = CANVAS_SIZE;

function cssToInt(css: string): number {
  const hex = css.replace('#', '');
  return parseInt(hex, 16) & 0xffffff;
}

/** Khung vẽ vũ khí 128x128. Vẽ bằng ngón tay hoặc chuột, có giới hạn mực và hoàn tác. */
export class DrawEditor {
  private ctx: CanvasRenderingContext2D;
  private guide: HTMLCanvasElement;
  /** 1 = điểm ảnh có mực. */
  private mask = new Uint8Array(S * S);
  private inkCount = 0;
  private undoStack: { img: ImageData; mask: Uint8Array; ink: number }[] = [];
  private drawing = false;
  private pointerId: number | null = null;
  private last: { x: number; y: number } | null = null;

  color = DEFAULT_COLOR;
  size = 4;
  eraser = false;
  kind: WeaponKind = 'sword';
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

  /** Đổi loại vũ khí: cập nhật hình gợi ý và chỉ số (máu, nội tại). */
  setKind(kind: WeaponKind): void {
    if (this.kind === kind) return;
    this.kind = kind;
    this.drawGuide();
    this.emit();
  }

  /* ---------- Sự kiện vẽ ---------- */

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
    if (this.drawing) return;
    e.preventDefault();
    this.pointerId = e.pointerId;
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* một số trình duyệt không hỗ trợ */
    }
    this.pushUndo();
    this.drawing = true;
    const p = this.toCanvas(e);
    this.last = p;
    this.stamp(p.x, p.y);
    this.emit();
  };

  private onMove = (e: PointerEvent): void => {
    if (!this.drawing || e.pointerId !== this.pointerId || !this.last) return;
    e.preventDefault();
    const p = this.toCanvas(e);
    this.strokeLine(this.last.x, this.last.y, p.x, p.y);
    this.last = p;
    this.emit();
  };

  private onUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId) return;
    this.drawing = false;
    this.pointerId = null;
    this.last = null;
    this.emit();
  };

  /* ---------- Tô điểm ảnh ---------- */

  private stamp(x: number, y: number): void {
    const r = this.size / 2;
    const pen = !this.eraser;
    const rr = pen ? r + 0.25 : r + 0.9;
    const rrn = Math.ceil(rr);
    for (let dy = -rrn; dy <= rrn; dy++) {
      for (let dx = -rrn; dx <= rrn; dx++) {
        if (dx * dx + dy * dy > rr * rr) continue;
        const px = x + dx;
        const py = y + dy;
        if (px < 0 || py < 0 || px >= S || py >= S) continue;
        const idx = py * S + px;
        if (pen) {
          if (this.mask[idx]) continue;
          if (this.inkCount >= MAX_INK) continue;
          this.mask[idx] = 1;
          this.inkCount++;
          this.ctx.fillStyle = this.color;
          this.ctx.fillRect(px, py, 1, 1);
        } else {
          if (this.mask[idx]) {
            this.mask[idx] = 0;
            this.inkCount--;
          }
          this.ctx.clearRect(px, py, 1, 1);
        }
      }
    }
  }

  private strokeLine(x0: number, y0: number, x1: number, y1: number): void {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist / Math.max(1, this.size * 0.4)));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      this.stamp(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t));
    }
  }

  /* ---------- Hoàn tác / xóa / mẫu ---------- */

  private pushUndo(): void {
    this.undoStack.push({
      img: this.ctx.getImageData(0, 0, S, S),
      mask: this.mask.slice(),
      ink: this.inkCount,
    });
    if (this.undoStack.length > 12) this.undoStack.shift();
  }

  undo(): void {
    const snap = this.undoStack.pop();
    if (!snap) return;
    this.ctx.putImageData(snap.img, 0, 0);
    this.mask.set(snap.mask);
    this.inkCount = snap.ink;
    this.emit();
  }

  clearAll(): void {
    this.pushUndo();
    this.ctx.clearRect(0, 0, S, S);
    this.mask.fill(0);
    this.inkCount = 0;
    this.emit();
  }

  /** Vẽ mẫu vũ khí theo loại đang chọn để người chơi thử ngay. */
  loadSample(): void {
    this.pushUndo();
    this.ctx.clearRect(0, 0, S, S);
    this.mask.fill(0);
    this.inkCount = 0;
    const g = this.ctx;
    const R = (x: number, y: number, w: number, h: number, c: string): void => {
      g.fillStyle = c;
      g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    };

    if (this.kind === 'sword') {
      // Lưỡi kiếm
      R(60, 16, 8, 76, '#cfd8ea');
      R(60, 16, 2, 76, '#eef3fb');
      R(66, 16, 2, 76, '#93a7c9');
      R(64, 22, 1, 66, '#a9b8d6');
      // Mũi nhọn
      R(63, 12, 2, 2, '#eef3fb');
      R(62, 14, 4, 1, '#cfd8ea');
      R(61, 15, 6, 1, '#cfd8ea');
      // Chắn tay
      R(46, 92, 36, 6, '#f0c45c');
      R(46, 92, 36, 1, '#ffe08a');
      R(46, 96, 36, 2, '#c79a3a');
      // Cán
      R(60, 98, 8, 20, '#6b4529');
      R(60, 98, 2, 20, '#8a5f3a');
      for (const y of [101, 106, 111]) R(60, y, 8, 2, '#4a2f1c');
      // Núm
      R(59, 118, 10, 4, '#c79a3a');
      R(60, 118, 8, 2, '#f0c45c');
    } else if (this.kind === 'axe') {
      // Cán rìu
      R(61, 44, 6, 74, '#6b4529');
      R(61, 44, 2, 74, '#8a5f3a');
      R(65, 44, 2, 74, '#4a2f1c');
      for (const y of [80, 88, 96, 104]) R(61, y, 6, 2, '#4a2f1c');
      R(59, 118, 10, 4, '#c79a3a');
      R(60, 118, 8, 2, '#f0c45c');
      // Lưỡi rìu lớn bên phải
      R(68, 22, 8, 40, '#cfd8ea');
      R(76, 26, 8, 32, '#b7c4dd');
      R(84, 30, 4, 24, '#93a7c9');
      R(68, 22, 2, 40, '#eef3fb');
      R(68, 18, 6, 4, '#eef3fb');
      R(68, 62, 8, 4, '#93a7c9');
      // Nêm vàng giữ lưỡi
      R(60, 38, 8, 10, '#f0c45c');
      R(60, 38, 8, 2, '#ffe08a');
    } else if (this.kind === 'spear') {
      // Cán giáo dài
      R(62, 34, 4, 84, '#8a5f3a');
      R(62, 34, 1, 84, '#b07a4a');
      R(65, 34, 1, 84, '#5c3d24');
      // Ngọn giáo hình lá
      R(63, 8, 2, 2, '#eef3fb');
      R(62, 10, 4, 2, '#cfd8ea');
      R(61, 12, 6, 4, '#cfd8ea');
      R(60, 16, 8, 6, '#cfd8ea');
      R(61, 22, 6, 4, '#b7c4dd');
      R(62, 26, 4, 4, '#93a7c9');
      R(64, 9, 1, 19, '#eef3fb');
      // Tua đỏ và đai vàng
      R(56, 36, 16, 3, '#e2574c');
      R(56, 39, 16, 2, '#b23a32');
      R(60, 34, 8, 2, '#f0c45c');
      R(60, 118, 8, 4, '#c79a3a');
    } else if (this.kind === 'trident') {
      // Cán đinh ba
      R(62, 38, 4, 80, '#4f9de0');
      R(62, 38, 1, 80, '#8fc4f0');
      R(65, 38, 1, 80, '#2f6fb0');
      // Thanh ngang
      R(44, 36, 40, 6, '#f0c45c');
      R(44, 36, 40, 1, '#ffe08a');
      R(44, 40, 40, 2, '#c79a3a');
      // Ba mũi nhọn
      for (const x of [44, 80]) {
        R(x, 14, 4, 22, '#f0c45c');
        R(x, 14, 1, 22, '#ffe08a');
        R(x, 10, 4, 2, '#eef3fb');
        R(x + 1, 8, 2, 2, '#ffe08a');
      }
      R(62, 8, 4, 28, '#f0c45c');
      R(62, 8, 1, 28, '#ffe08a');
      R(62, 4, 4, 2, '#eef3fb');
      R(63, 2, 2, 2, '#ffe08a');
      // Ngọc xanh giữa thanh ngang
      R(62, 34, 4, 10, '#3ec6b3');
      R(63, 35, 2, 8, '#9ff0e4');
      R(60, 118, 8, 4, '#c79a3a');
    } else if (this.kind === 'bow') {
      // Cung: thân cong hình cánh cung, dây và tay cầm
      const P0 = { x: 14, y: 100 };
      const P1 = { x: 64, y: -30 };
      const P2 = { x: 114, y: 100 };
      for (let i = 0; i <= 30; i++) {
        const t = i / 30;
        const u = 1 - t;
        const x = u * u * P0.x + 2 * u * t * P1.x + t * t * P2.x;
        const y = u * u * P0.y + 2 * u * t * P1.y + t * t * P2.y;
        R(x - 2, y - 2, 5, 5, '#6b4529');
        R(x - 2, y - 2, 2, 2, '#a06c42');
        if (i % 5 === 0) R(x - 1, y - 1, 3, 3, '#f0c45c');
      }
      // Dây cung
      R(14, 99, 101, 1, '#e8e2d0');
      R(12, 98, 4, 4, '#f0c45c');
      R(113, 98, 4, 4, '#f0c45c');
      // Tay cầm giữa cung (gần điểm cầm)
      R(58, 44, 12, 8, '#f0c45c');
      R(58, 44, 12, 2, '#ffe08a');
    } else if (this.kind === 'mace') {
      // Cán búa dài
      R(62, 44, 4, 74, '#6b4529');
      R(62, 44, 1, 74, '#8a5f3a');
      for (const y of [58, 68, 78, 88]) R(62, y, 4, 2, '#4a2f1c');
      R(56, 42, 16, 5, '#c79a3a');
      R(56, 42, 16, 1, '#ffe08a');
      R(59, 118, 10, 4, '#c79a3a');
      R(60, 118, 8, 2, '#f0c45c');
      // Đầu búa sắt lớn
      R(51, 16, 26, 24, '#9aa6c4');
      R(51, 16, 3, 24, '#c7d0e6');
      R(74, 16, 3, 24, '#69738f');
      R(51, 36, 26, 4, '#4a5270');
      R(58, 16, 3, 24, '#f0c45c');
      R(67, 16, 3, 24, '#f0c45c');
      // Mũi nhọn trên và hai bên
      R(62, 8, 4, 8, '#cfd8ea');
      R(63, 5, 2, 3, '#eef3fb');
      R(46, 24, 5, 8, '#cfd8ea');
      R(77, 24, 5, 8, '#cfd8ea');
      R(46, 24, 5, 2, '#eef3fb');
      R(77, 24, 5, 2, '#eef3fb');
    } else {
      // Ngựa đồng: tượng ngựa đồng trên bệ, đầu hướng sang phải
      // Bệ đồng
      R(44, 114, 28, 4, '#8a5a22');
      R(44, 114, 28, 1, '#f0c45c');
      // Bốn chân
      R(46, 102, 3, 12, '#a8702e');
      R(51, 102, 3, 12, '#c98a3a');
      R(58, 102, 3, 12, '#a8702e');
      R(62, 102, 3, 12, '#c98a3a');
      // Thân
      R(44, 90, 24, 12, '#c98a3a');
      R(44, 90, 24, 2, '#e8b45a');
      R(44, 99, 24, 3, '#8a5a22');
      // Yên đồng xanh (patina)
      R(46, 92, 14, 4, '#3ec6b3');
      R(46, 92, 14, 1, '#9ff0e4');
      // Cổ và đầu
      R(62, 74, 8, 16, '#c98a3a');
      R(62, 74, 2, 16, '#e8b45a');
      R(64, 64, 12, 10, '#d99b45');
      R(64, 64, 12, 2, '#e8b45a');
      R(76, 68, 5, 5, '#c98a3a');
      R(68, 68, 2, 2, '#141022');
      // Tai
      R(66, 58, 3, 6, '#e8b45a');
      // Bờm
      R(60, 72, 4, 14, '#8a5a22');
      R(61, 68, 3, 4, '#8a5a22');
      // Đuôi
      R(38, 88, 6, 3, '#8a5a22');
      R(33, 91, 5, 10, '#8a5a22');
    }

    this.rebuildMask();
    this.emit();
  }

  private rebuildMask(): void {
    const data = this.ctx.getImageData(0, 0, S, S).data;
    this.mask.fill(0);
    let count = 0;
    for (let i = 0; i < S * S; i++) {
      if (data[i * 4 + 3] > 127) {
        this.mask[i] = 1;
        count++;
      }
    }
    this.inkCount = count;
  }

  /* ---------- Lưu / nạp ---------- */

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
        this.emit();
        resolve(true);
      };
      img.onerror = () => resolve(false);
      img.src = url;
    });
  }

  /* ---------- Chỉ số ---------- */

  state(): DrawState {
    let lengthPx = 0;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        if (!this.mask[y * S + x]) continue;
        const d = Math.hypot(x - GRIP.x, y - GRIP.y);
        if (d > lengthPx) lengthPx = d;
      }
    }
    const inkPx = this.inkCount;
    const valid = inkPx >= MIN_INK && lengthPx >= MIN_LENGTH;
    const stats = valid ? weaponStats(lengthPx, inkPx, this.kind) : null;
    const colorCss = this.dominantColor();
    return {
      kind: this.kind,
      inkPx,
      lengthPx,
      inkRatio: inkPx / MAX_INK,
      valid,
      full: inkPx >= MAX_INK,
      stats,
      color: cssToInt(colorCss),
      colorCss,
    };
  }

  /** Màu chủ đạo của nét vẽ (làm sáng nhẹ để hiệu ứng chiêu nổi rõ). */
  private dominantColor(): string {
    if (this.inkCount === 0) return DEFAULT_COLOR;
    const d = this.ctx.getImageData(0, 0, S, S).data;
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let i = 0; i < S * S; i++) {
      if (d[i * 4 + 3] <= 127) continue;
      r += d[i * 4];
      g += d[i * 4 + 1];
      b += d[i * 4 + 2];
      n++;
    }
    if (n === 0) return DEFAULT_COLOR;
    r /= n;
    g /= n;
    b /= n;
    const m = Math.max(r, g, b, 1);
    const k = Math.min(1.8, 225 / m);
    const h = (v: number): string =>
      Math.max(0, Math.min(255, Math.round(v * k)))
        .toString(16)
        .padStart(2, '0');
    return `#${h(r)}${h(g)}${h(b)}`;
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
    };
  }

  /* ---------- Hình gợi ý ---------- */

  private drawGuide(): void {
    const g = this.guide.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, S, S);
    g.fillStyle = 'rgba(243,236,255,0.16)';
    g.strokeStyle = 'rgba(243,236,255,0.16)';
    const R = (x: number, y: number, w: number, h: number): void => {
      g.fillRect(x, y, w, h);
    };
    if (this.kind === 'sword') {
      g.beginPath();
      g.moveTo(64, 10);
      g.lineTo(72, 24);
      g.lineTo(72, 90);
      g.lineTo(56, 90);
      g.lineTo(56, 24);
      g.closePath();
      g.fill();
      R(44, 90, 40, 7);
      R(60, 97, 8, 20);
      g.beginPath();
      g.arc(64, 121, 5, 0, Math.PI * 2);
      g.fill();
    } else if (this.kind === 'axe') {
      R(61, 42, 6, 76);
      g.beginPath();
      g.moveTo(66, 18);
      g.lineTo(90, 26);
      g.lineTo(90, 62);
      g.lineTo(66, 70);
      g.closePath();
      g.fill();
    } else if (this.kind === 'spear') {
      R(62, 34, 4, 84);
      g.beginPath();
      g.moveTo(64, 6);
      g.lineTo(71, 18);
      g.lineTo(67, 32);
      g.lineTo(61, 32);
      g.lineTo(57, 18);
      g.closePath();
      g.fill();
    } else if (this.kind === 'trident') {
      R(62, 36, 4, 82);
      R(44, 36, 40, 5);
      R(44, 10, 4, 26);
      R(62, 4, 4, 32);
      R(80, 10, 4, 26);
    } else if (this.kind === 'bow') {
      g.lineWidth = 5;
      g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(14, 100);
      g.quadraticCurveTo(64, -24, 114, 100);
      g.stroke();
      g.fillStyle = 'rgba(243,236,255,0.16)';
      R(14, 99, 101, 2);
    } else if (this.kind === 'mace') {
      R(62, 44, 4, 76);
      R(51, 16, 26, 28);
      R(62, 6, 4, 10);
      R(46, 24, 5, 10);
      R(77, 24, 5, 10);
    } else {
      // Ngựa đồng
      R(44, 112, 32, 6);
      R(42, 84, 28, 18);
      R(62, 62, 12, 22);
      R(66, 52, 16, 12);
      R(68, 46, 4, 6);
      R(46, 102, 4, 12);
      R(54, 102, 4, 12);
      R(62, 102, 4, 12);
      R(34, 80, 8, 4);
      R(28, 84, 6, 12);
    }
    // Điểm cầm
    g.strokeStyle = '#f0c45c';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(GRIP.x, GRIP.y, 4.5, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#f0c45c';
    g.beginPath();
    g.arc(GRIP.x, GRIP.y, 1.6, 0, Math.PI * 2);
    g.fill();
  }
}
