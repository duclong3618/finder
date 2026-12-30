// Chuyển động vũ khí theo từng loại: kéo cung, chém kiếm, chọc giáo, bổ rìu, vung búa, phóng phép…
import type { WeaponKind } from '../../../shared/weapon';

/** Kiểu động tác khi ra đòn. */
export type WeaponAnim = 'slash' | 'sweep' | 'chop' | 'slam' | 'thrust' | 'ram' | 'shoot' | 'cast';

/** Kết quả một khung hình: xoay thêm, dịch theo hướng ngắm/dịch ngang, phóng to nhẹ. */
export interface WeaponPose {
  /** Xoay thêm (radian) so với hướng cầm cơ bản. */
  rot: number;
  /** Dịch theo hướng ngắm (px, dương = ra trước). */
  forward: number;
  /** Dịch ngang so với hướng ngắm (px). */
  side: number;
  /** Nhân cỡ vũ khí (1 = giữ nguyên). */
  scale: number;
}

/** Tiến độ p từ 0 đến 1, làm mượt dần về cuối. */
function easeOut(p: number): number {
  return 1 - (1 - p) * (1 - p);
}

/** Tiến độ p từ 0 đến 1, chậm lúc đầu rồi nhanh dần (bổ xuống). */
function easeIn(p: number): number {
  return p * p * p;
}

/**
 * Tư thế vũ khí ở khung hình p (0..1) của đòn đánh.
 * kind: loại vũ khí; anim: kiểu đòn. Không đổi với đòn xoay.
 */
export function weaponPose(kind: WeaponKind, anim: WeaponAnim, p: number): WeaponPose {
  const q = Math.max(0, Math.min(1, p));
  const bump = Math.sin(q * Math.PI);

  if (anim === 'shoot') {
    // Cung: kéo dây về sau rồi bật mũi tên tới trước.
    if (q < 0.45) {
      const d = q / 0.45;
      return { rot: 0.14 * d, forward: -5 * d, side: 0, scale: 1 };
    }
    const r = (q - 0.45) / 0.55;
    return {
      rot: -0.12 * Math.sin(r * Math.PI),
      forward: 8 * Math.sin(r * Math.PI),
      side: 0,
      scale: 1 + 0.06 * Math.sin(r * Math.PI),
    };
  }

  if (anim === 'cast') {
    // Trượng phép: nhấc lên rồi vung nhẹ tới trước, đầu trượng sáng.
    const wave = Math.sin(q * Math.PI * 2);
    return {
      rot: -0.55 * bump + 0.25 * wave,
      forward: 5 * bump,
      side: 2 * wave,
      scale: 1 + 0.08 * bump,
    };
  }

  if (anim === 'chop' || anim === 'slam') {
    // Rìu / búa: giơ cao rồi bổ thẳng xuống.
    const big = anim === 'slam';
    const from = big ? -2.7 : -2.2;
    const to = big ? 0.9 : 0.55;
    const e = easeIn(q);
    return {
      rot: from + (to - from) * e,
      forward: (big ? 12 : 8) * e,
      side: 0,
      scale: 1 + (big ? 0.16 : 0.1) * bump,
    };
  }

  if (anim === 'thrust' || anim === 'ram') {
    // Giáo / đinh ba / ngựa đồng: rụt nhẹ rồi lao mũi nhọn tới trước.
    const long = anim === 'thrust' && kind !== 'horse';
    const pull = q < 0.25 ? q / 0.25 : 1 - (q - 0.25) / 0.75;
    const push = q < 0.2 ? 0 : (q - 0.2) / 0.8;
    const reach = long ? 15 : 18;
    const rot = anim === 'ram' ? 0 : -0.06 * pull + 0.04 * Math.sin(push * Math.PI);
    const side = anim === 'thrust' && kind === 'trident' ? 1.5 * Math.sin(q * Math.PI) : 0;
    return {
      rot,
      forward: -5 * pull + reach * easeOut(push),
      side,
      scale: 1 + 0.05 * Math.sin(push * Math.PI),
    };
  }

  if (anim === 'sweep') {
    // Giáo / đinh ba quét ngang: cung rộng hơn kiếm, có nhấc nhẹ.
    const e = easeOut(q);
    return {
      rot: -1.7 + 3.4 * e,
      forward: 4 * bump,
      side: 3 * bump,
      scale: 1 + 0.05 * bump,
    };
  }

  // Kiếm và các loại còn lại: chém ngang nhanh, tay đưa nhẹ ra trước.
  if (kind === 'sword') {
    const e = easeOut(q);
    return { rot: -1.4 + 2.8 * e, forward: 5 * bump, side: 1.5 * bump, scale: 1 };
  }
  const e = easeOut(q);
  return { rot: -1.3 + 2.6 * e, forward: 4 * bump, side: 0, scale: 1 };
}
