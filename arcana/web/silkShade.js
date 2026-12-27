/*!
 * silkShade.js — Bản port JavaScript của thuật toán xé tất trong LcL-SilkAndShade.
 *
 * Copyright (c) 2026 Li ChangLong (csdjk) — MIT License
 * Nguồn gốc: https://github.com/csdjk/LcL-SilkAndShade
 *   - Assets/Scripts/Stockings/TearProfile.cs   (hình dáng vết rách, nấc thang sợi dọc)
 *   - Assets/Scripts/Stockings/StockingDamage.cs (atlas R=thủng, G=viền, B=sợi còn, A=áp lực)
 * Bản gốc đầy đủ nằm trong third_party/LcL-SilkAndShade (giấy phép MIT).
 * Khi sao chép/phát hành tiếp, giữ thông báo bản quyền và giấy phép MIT này.
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
(function (global) {
  "use strict";
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const clamp01 = (v) => clamp(v, 0, 1);
  const fract = (x) => x - Math.floor(x);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smoothStep = (a, b, x) => {
    const t = clamp01((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
  const smoothStep01 = (x) => {
    const t = clamp01(x);
    return t * t * (3 - 2 * t);
  };
  /** Bản port của TearProfile.Random01 (băm uint32 giống unchecked của C#). */
  function random01(x, seed) {
    let h = (Math.imul(x | 0, 374761393) + Math.imul(seed | 0, 668265263)) >>> 0;
    h = Math.imul((h ^ (h >>> 13)) >>> 0, 1274126177) >>> 0;
    return (((h ^ (h >>> 16)) >>> 0) & 65535) / 65535;
  }

  /** Port của TearProfile.cs: đường bao vết rách, độ lệch tâm, độ dài nấc thang sợi dọc. */
  class TearProfile {
    constructor(anchor, pull, strain, id, opts = {}) {
      this.id = id;
      this.noiseSeed = opts.noiseSeed || id;
      this.net = !!opts.net;
      this.point = { u: anchor.u, y: anchor.y, radius: anchor.radius };
      this.strength = clamp01(strain);
      const scale = Math.max(0.05, opts.scale == null ? 1 : opts.scale);
      const severity = smoothStep01(this.strength);
      const pullLen = Math.hypot(pull.x, pull.y);
      if (pullLen * pullLen > 0.00001) {
        pull = { x: pull.x / pullLen, y: pull.y / pullLen };
      } else {
        pull = { x: 0, y: 1 };
      }
      const horizontal = Math.abs(pull.x), vertical = Math.abs(pull.y);
      const ns = this.noiseSeed;
      this.phase = TAU * random01(11, ns);
      this.circumference = TAU * clamp(anchor.radius, 0.029, 0.095);

      const minW = 0.014, minL = 0.028;
      this.openingWidth = clamp(
        1.20 * scale * (0.0042 + 0.0215 * severity) *
          (0.62 + 0.60 * horizontal) * (0.84 + 0.32 * random01(23, ns)),
        minW, 0.032
      );
      const length = Math.max(
        minL,
        1.15 * scale * (0.013 + 0.027 * severity) *
          (0.87 + 0.40 * vertical) * (0.84 + 0.30 * random01(37, ns))
      );
      const lead = vertical > 0.28 ? Math.sign(pull.y) : (random01(41, ns) < 0.5 ? -1 : 1);
      const imbalance = lead * (0.18 + 0.24 * random01(43, ns));
      const longest = length * (1 + Math.abs(imbalance));
      const fit = Math.min(1, 0.052 / longest);
      this.upperHeight = length * (1 + imbalance) * fit;
      this.lowerHeight = length * (1 - imbalance) * fit;
      this.height = Math.max(this.upperHeight, this.lowerHeight);

      const diagonal = 2 * horizontal * vertical;
      this.lean = (0.12 + 0.38 * diagonal) * pull.x * (pull.y < 0 ? -1 : 1) +
        0.10 * (random01(53, ns) - 0.5);
      this.curve = 0.56 * (random01(59, ns) - 0.5);
      this.twist = 0.66 * (random01(61, ns) - 0.5);
      this.centerLimit = Math.min(
        0.016,
        Math.abs(this.lean) * this.height +
          this.openingWidth * (Math.abs(this.curve) + 0.385 * Math.abs(this.twist) + 0.26)
      );
      this.width = 1.35 * this.openingWidth + this.centerLimit + (this.net ? this.circumference / 48 : 0);

      this.leftShoulder = -0.34 + 0.68 * random01(67, ns);
      this.rightShoulder = -0.34 + 0.68 * random01(71, ns);
      this.upperSharpness = 0.58 + 0.86 * random01(73, ns);
      this.lowerSharpness = 0.58 + 0.86 * random01(79, ns);
      this.sideBias = 0.12 * pull.x + 0.22 * (random01(83, ns) - 0.5);
      this.roughness = 0.15 + 0.28 * severity;
      this.runScale = (0.14 + 0.86 * severity) * Math.min(1.14, 0.8 + 0.2 * scale);
      this.runBias = 0.12 * pull.y + 0.30 * (random01(89, ns) - 0.5);
      this.originNoise = 0;
      this.originFine = 0;
      this.originNoise = this.noise(this.phase, 17);
      this.originFine = this.noise(this.phase, 39);
    }

    noise(t, salt) {
      const k = Math.floor(t);
      const key = (this.noiseSeed + salt) | 0;
      return lerp(random01(k, key), random01(k + 1, key), smoothStep01(t - k)) * 2 - 1;
    }
    tipHeight(sign) { return sign < 0 ? this.lowerHeight : this.upperHeight; }
    center(y) {
      const tip = this.tipHeight(y < 0 ? -1 : 1);
      const v = clamp(y / tip, -1, 1);
      const bend = this.curve * v * v + this.twist * v * (1 - v * v) +
        0.095 * (this.noise(v * 3.1 + this.phase, 17) - this.originNoise) +
        0.035 * (this.noise(v * 8.7 + this.phase, 39) - this.originFine);
      const localY = v * tip;
      return clamp(this.lean * localY + this.openingWidth * bend, -this.centerLimit, this.centerLimit);
    }
    halfWidth(y, side) {
      const tip = this.tipHeight(y < 0 ? -1 : 1);
      if (Math.abs(y) >= tip) return 0;
      const v = y / tip;
      const shoulder = side < 0 ? this.leftShoulder : this.rightShoulder;
      const distance = v < shoulder ? (shoulder - v) / (1 + shoulder) : (v - shoulder) / (1 - shoulder);
      const sharpness = (v < shoulder ? this.lowerSharpness : this.upperSharpness) +
        0.10 * side + 0.16 * (1 - this.strength);
      const cap = Math.pow(Math.max(0, 1 - distance), sharpness);
      const lobes = (0.94 + 0.32 * this.noise(v * 2.7 + this.phase, side * 23 + 101) +
        0.17 * this.noise(v * 6.3 + this.phase, side * 41 + 151)) * (1 + side * this.sideBias);
      const bites = this.roughness * Math.max(0, this.noise(v * 10.7 + this.phase, side * 59 + 211));
      const stitches = 0.10 * this.noise(y * 380 + this.phase, side * 13 + 263) +
        0.045 * this.noise(y * 810 + this.phase, side * 67 + 307);
      return this.openingWidth * cap * clamp(lobes - bites + stitches, 0.12, 1.35);
    }
    runLength(lane, sign) {
      if (this.net) return 0;
      const x = (lane * 0.00165) / this.openingWidth;
      const mainCenter = 0.16 * Math.sin(this.phase + sign);
      const branchSide = random01(97, this.noiseSeed) < 0.5 ? -1 : 1;
      const branchCenter = branchSide * (0.40 + 0.16 * random01(sign, this.noiseSeed + 109));
      const main = clamp01(1 - Math.abs(x - mainCenter) / (0.22 + 0.18 * this.strength));
      const branch = clamp01(1 - Math.abs(x - branchCenter) / (0.11 + 0.17 * this.strength)) *
        smoothStep(0.20, 0.72, this.strength);
      const fork = clamp01(1 - Math.abs(x + 0.84 * branchCenter) / (0.10 + 0.10 * this.strength)) *
        smoothStep(0.62, 0.96, this.strength);
      const spread = Math.max(main, Math.max(0.86 * branch, 0.68 * fork));
      if (spread <= 0) return 0;
      const random = random01(lane, this.noiseSeed + sign * 31);
      if (random < 0.06 + 0.09 * (1 - this.strength)) return 0;
      const bundle = random01(Math.floor(lane / 3), this.noiseSeed + sign * 137);
      const reach = 0.35 * random + 0.65 * bundle;
      return Math.min(
        0.110,
        Math.pow(spread, 0.55) * (0.028 + 0.102 * reach * reach) *
          this.runScale * (1 + sign * this.runBias)
      );
    }
  }

  /**
   * Port của StockingDamage.cs: vẽ vết rách + nấc thang sợi dọc + bản đồ áp lực (A) vào atlas RGBA.
   * R = sợi mất (lỗ), G = viền nén, B = sợi còn sót, A = áp lực (đỉnh/rãnh vải).
   */
  class StockingDamage {
    constructor(size = 512) {
      this.Size = size;
      this.pixels = new Uint8ClampedArray(size * size * 4);
      this.history = [];
      this.revision = 0;
      // Bộ đệm trường áp lực 241x241 (lưới 1mm quanh vết rách), giống bản gốc.
      this.FieldSize = 241;
      this.Middle = 120;
      this.field = new Float32Array(241 * 241);
      this.broad = new Float32Array(241 * 241);
      this.scratch = new Float32Array(241 * 241);
      this.columns = new Int32Array(241);
      this.sampleX = new Int32Array(size);
      this.fractionX = new Float32Array(size);
      this.canvas = document.createElement("canvas");
      this.canvas.width = this.canvas.height = size;
      this.ctx = this.canvas.getContext("2d");
      this.image = this.ctx.createImageData(size, size);
      this.dirty = true;
    }

    reset() {
      this.history.length = 0;
      this.pixels.fill(0);
      this.revision++;
      this.dirty = true;
    }

    /** Thêm một vết rách: rec = {u, y, radius, pullX, pullY, strain, noiseSeed, net, scale}. */
    addTear(rec) {
      const profile = new TearProfile(
        { u: rec.u, y: rec.y, radius: rec.radius },
        { x: rec.pullX, y: rec.pullY },
        rec.strain,
        this.history.length + 1,
        { noiseSeed: rec.noiseSeed, net: rec.net, scale: rec.scale }
      );
      this.history.push(profile);
      this.draw(profile);
      this.updatePressure(profile);
      this.revision++;
      this.dirty = true;
      return profile;
    }

    /** Vẽ lại toàn bộ từ danh sách vết rách (giữ nguyên seed để hình dạng không đổi khi kéo dài). */
    rebuild(records) {
      this.history.length = 0;
      this.pixels.fill(0);
      for (const rec of records) this.addTear(rec);
    }

    blur(values, radius, left, right, bottom, top) {
      const F = this.FieldSize;
      const scale = 1 / (2 * radius + 1);
      for (let pass = 0; pass < 6; pass++) {
        const src = (pass & 1) === 0 ? values : this.scratch;
        const dst = (pass & 1) === 0 ? this.scratch : values;
        dst.fill(0);
        const first = Math.max(0, left - radius), last = Math.min(F - 1, right + radius);
        for (let y = bottom; y <= top; y++) {
          const row = y * F;
          let sum = 0;
          for (let x = left; x < first + radius; x++) sum += src[row + x];
          for (let x = first; x <= last; x++) {
            if (x + radius < F) sum += src[row + x + radius];
            if (x > radius) sum -= src[row + x - radius - 1];
            dst[x * F + y] = sum * scale;
          }
        }
        left = bottom; right = top; bottom = first; top = last;
      }
    }
    sample(map, i, x, y) {
      const F = this.FieldSize;
      const a = map[i] + (map[i + 1] - map[i]) * x;
      i += F;
      const b = map[i] + (map[i + 1] - map[i]) * x;
      return a + (b - a) * y;
    }
    updatePressure(tear) {
      const Size = this.Size, F = this.FieldSize, M = this.Middle;
      const cx = Math.round(tear.point.u * Size);
      const cy = clamp(Math.floor(tear.point.y * Size), 0, Size - 1);
      let left = F, right = -1, bottom = F, top = -1;
      const columnsPerMm = Size / (1000 * tear.circumference);
      for (let x = 0; x < F; x++) this.columns[x] = (cx + Math.round((x - M) * columnsPerMm)) & (Size - 1);
      for (let y = 0; y < F; y++) {
        const row = clamp(cy + Math.round((y - M) * Size * 0.001), 0, Size - 1);
        for (let x = 0; x < F; x++) {
          const col = this.columns[x];
          const missing = clamp01((this.pixels[(row * Size + col) * 4] - 122) / 133);
          this.field[y * F + x] = missing;
          if (missing <= 0) continue;
          if (x < left) left = x;
          if (x > right) right = x;
          if (y < bottom) bottom = y;
          if (y > top) top = y;
        }
      }
      if (right < left) return;
      this.broad.set(this.field);
      this.blur(this.field, 3, left, right, bottom, top);
      this.blur(this.broad, 12, left, right, bottom, top);
      const span = Math.min(Size / 2, Math.ceil((tear.width + 0.039) * Size / tear.circumference));
      for (let dx = -span; dx < span; dx++) {
        const x = M + dx / columnsPerMm;
        this.sampleX[dx + span] = Math.floor(x);
        this.fractionX[dx + span] = x - Math.floor(x);
      }
      const minDx = Math.max(-span, Math.floor((left - 37 - M) * columnsPerMm));
      const maxDx = Math.min(span, Math.ceil((right + 37 - M) * columnsPerMm));
      const rows = Math.min(96, Math.ceil((tear.height + 0.039) * Size));
      const r0 = Math.max(0, cy - rows), r1 = Math.min(Size - 1, cy + rows);
      for (let row = r0; row <= r1; row++) {
        const y = M + (row - cy) * (1000 / Size);
        const iy = Math.floor(y);
        if (iy < bottom - 37 || iy > top + 36) continue;
        for (let dx = minDx; dx < maxDx; dx++) {
          const i = iy * F + this.sampleX[dx + span];
          const fx = this.fractionX[dx + span];
          const pressure = 0.27 * this.sample(this.field, i, fx, y - iy) +
            0.73 * this.sample(this.broad, i, fx, y - iy);
          if (pressure < 0.5 / 255) continue;
          const index = (row * Size + ((cx + dx) & (Size - 1))) * 4;
          const a = Math.round(255 * clamp01(pressure));
          if (a > this.pixels[index + 3]) this.pixels[index + 3] = a;
        }
      }
    }

    /** Port của StockingDamage.Draw: vẽ lỗ, viền, sợi ngang còn sót và nấc thang sợi dọc. */
    draw(s) {
      const Size = this.Size, px = this.pixels;
      const centerU = s.point.u;
      const cx = Math.round(centerU * Size);
      const cy = clamp(Math.floor(s.point.y * Size), 0, Size - 1);
      const reach = Math.min(0.117, s.width + 0.039);
      const dx = Math.min(Size / 2, Math.ceil(reach * Size / s.circumference));
      const rowReach = Math.round(0.17 * Size);
      const y0 = Math.max(0, cy - rowReach), y1 = Math.min(Size - 1, cy + rowReach);
      for (let row = y0; row <= y1; row++) {
        const y = (row + 0.5) / Size - s.point.y;
        const sign = y < 0 ? -1 : 1;
        const tipHeight = s.tipHeight(sign);
        const end = Math.abs(y) - tipHeight;
        const runs = !s.net && end > -0.038 && end < 0.117;
        if (!runs && end > 0.00211) continue;
        const center = s.center(y);
        const leftWidth = s.halfWidth(y, -1), right = s.halfWidth(y, 1);
        const track = s.center(sign * tipHeight) + 0.035 * end * Math.sin(s.phase) + 0.0007 * Math.sin(82 * end + s.phase);
        let lo = center - leftWidth - 0.00211, hi = center + right + 0.00211;
        if (runs) {
          lo = Math.min(lo, track - s.width);
          hi = Math.max(hi, track + s.width);
        }
        const firstColumn = Math.max(cx - dx, Math.floor((centerU + lo / s.circumference) * Size) - 1);
        const last = Math.min(cx + dx, Math.ceil((centerU + hi / s.circumference) * Size) + 1);
        const wave = 0.21 * Math.sin(96 * y + s.phase);
        const sag = 0.33 * Math.sin(y * 131);
        let lastLane = -2147483648;
        let length = 0, entry = 0;
        for (let col = firstColumn; col < last; col++) {
          const x = ((col + 0.5) / Size - centerU) * s.circumference;
          const horizontal = x - center;
          const edge = Math.max(end, Math.abs(horizontal) - (horizontal < 0 ? leftWidth : right));
          let hole = clamp01(0.5 - edge / 0.00115);
          let rim = clamp01(1 - Math.abs(edge - 0.00045) / 0.00165);
          let thread = 0;
          if (runs && Math.abs(x - track) < s.width) {
            let column = (x - track) / 0.00165;
            column += 0.12 * Math.sin(column * 1.7 + y * 54) + wave;
            const lane = Math.round(column);
            if (lane !== lastLane) {
              lastLane = lane;
              length = s.runLength(lane, sign);
              const origin = -0.029 + 0.019 * random01(lane, sign + s.noiseSeed + 93);
              entry = smoothStep(0, 1, clamp01((end - origin) / 0.014));
            }
            if (length > 0.005 && end < length) {
              const across = column - lane;
              const course = y * 294 + 0.35 * across * across + 0.19 * Math.sin(2 * column + s.phase) + sag;
              const snag = random01(lane, Math.floor(course) + s.noiseSeed);
              let warp = 1 - smoothStep(0, 1, clamp01((Math.abs(across) - 0.17) / 0.32));
              let weft = clamp01(1 - Math.abs(fract(course) - 0.5) * 4.7);
              const fade = entry * clamp01((length - end) / 0.011);
              weft *= snag < 0.17 ? 0.05 : 1;
              warp *= 0.73 + 0.27 * snag;
              const keep = Math.max(warp, weft);
              thread = Math.max(thread, keep * fade * (1 - hole));
              hole = Math.max(hole, (0.46 - 0.42 * keep) * fade * (1 - 0.48 * clamp01(end / length)));
              rim *= 1 - fade;
            }
          }
          if (hole <= 0 && rim <= 0 && thread === 0) continue;
          const index = (row * Size + (col & (Size - 1))) * 4;
          const missing = Math.round(255 * hole);
          const rimV = Math.round(255 * rim);
          const threadV = Math.round(255 * thread);
          if (missing > px[index]) px[index] = missing;
          if (rimV > px[index + 1]) px[index + 1] = rimV;
          if (threadV > px[index + 2]) px[index + 2] = threadV;
        }
      }
    }

    /** Chép atlas lên canvas; gọi sau khi thêm/xóa vết rách. */
    flush() {
      if (!this.dirty) return false;
      const data = this.image.data;
      data.set(this.pixels);
      this.ctx.putImageData(this.image, 0, 0);
      this.dirty = false;
      return true;
    }
  }

  global.SilkShade = { TearProfile, StockingDamage, random01 };
})(window);
