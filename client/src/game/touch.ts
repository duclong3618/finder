// Bố cục điều khiển cảm ứng dùng chung cho sân offline và sân online.
// Tọa độ tính theo khung ảo 480x270 của Phaser.

export const VIEW_W = 480;
export const VIEW_H = 270;

/** Cần ảo mặc định (khi chưa chạm, cần nằm ở đây; khi chạm thì cần bám theo ngón tay). */
export const JOY = { x: 56, y: 214, r: 34, knob: 13, max: 26 };

/** [đòn thường, chiêu 2, chiêu 3, chiêu cuối] — nút to, tên chiêu rõ, không chồng nhau. */
export const BTN_LAYOUT = [
  { x: 438, y: 226, r: 28 },
  { x: 392, y: 246, r: 20 },
  { x: 444, y: 170, r: 20 },
  { x: 386, y: 190, r: 21 },
];

/** Ba nút đạo cụ: Né, Núp, Thuốc — hàng ngang nhỏ ở góc trên phải, không che giữa sân. */
export const ITEM_BTN_LAYOUT = [
  { x: 388, y: 64, r: 14 },
  { x: 422, y: 64, r: 14 },
  { x: 456, y: 64, r: 14 },
];

export interface HitCircle {
  x: number;
  y: number;
  r: number;
}

/** Tìm nút gần nhất được chạm (trả về -1 nếu không trúng nút nào). */
export function hitIndex(x: number, y: number, list: HitCircle[], pad = 8): number {
  let best = -1;
  let bestDist = Infinity;
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    const d = Math.hypot(x - b.x, y - b.y);
    if (d <= b.r + pad && d < bestDist) {
      best = i;
      bestDist = d;
    }
  }
  return best;
}

/** Rung nhẹ trên điện thoại nếu máy hỗ trợ. */
export function haptic(ms = 10): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch {
    /* trình duyệt chặn thì bỏ qua */
  }
}

/** Giới hạn điểm đặt cần ảo trong khung hình. */
export function clampJoyBase(x: number, y: number): { x: number; y: number } {
  return {
    x: Math.max(6, Math.min(VIEW_W * 0.5, x)),
    y: Math.max(6, Math.min(VIEW_H - 6, y)),
  };
}

/** Ngắt tên chiêu dài thành 2 dòng cân đối để nằm gọn trong nút nhỏ. */
export function skillLabel(name: string): string {
  if (name.length <= 8) return name;
  const parts = name.split(' ');
  if (parts.length < 2) return name;
  let best = 1;
  let bestMax = Infinity;
  for (let i = 1; i < parts.length; i++) {
    const maxLen = Math.max(parts.slice(0, i).join(' ').length, parts.slice(i).join(' ').length);
    if (maxLen <= bestMax) {
      bestMax = maxLen;
      best = i;
    }
  }
  return `${parts.slice(0, best).join(' ')}\n${parts.slice(best).join(' ')}`;
}

/** Cỡ chữ tên chiêu cho nút chiêu thứ index (0 = đòn thường, 3 = chiêu cuối). */
export function skillFontSize(index: number, label: string): number {
  const lines = label.split('\n');
  const longest = Math.max(...lines.map((l) => l.length));
  if (index === 0) return lines.length > 1 ? (longest > 11 ? 8 : 9) : longest > 5 ? 10 : 11;
  return longest > 8 ? 6 : longest > 6 ? 7 : 8;
}
