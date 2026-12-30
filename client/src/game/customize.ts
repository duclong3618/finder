// Tùy chỉnh màu áo nhân vật (lưu trên máy).
import type Phaser from 'phaser';

export interface HeroColor {
  id: string;
  name: string;
  /** 0 = giữ màu gốc. */
  tint: number;
  swatch: string;
}

export const HERO_COLORS: readonly HeroColor[] = [
  { id: 'default', name: 'Mặc định', tint: 0, swatch: '#c0453a' },
  { id: 'blue', name: 'Xanh dương', tint: 0x6fa8ff, swatch: '#6fa8ff' },
  { id: 'green', name: 'Xanh lá', tint: 0x7fe08a, swatch: '#7fe08a' },
  { id: 'gold', name: 'Vàng', tint: 0xffd76a, swatch: '#ffd76a' },
  { id: 'purple', name: 'Tím', tint: 0xc99bff, swatch: '#c99bff' },
  { id: 'pink', name: 'Hồng', tint: 0xff9de2, swatch: '#ff9de2' },
];

const KEY = 'sd4n_hero_color_v1';

export function getHeroColorId(): string {
  try {
    const id = localStorage.getItem(KEY) ?? 'default';
    return HERO_COLORS.some((c) => c.id === id) ? id : 'default';
  } catch {
    return 'default';
  }
}

export function getHeroTint(): number {
  return HERO_COLORS.find((c) => c.id === getHeroColorId())?.tint ?? 0;
}

export function setHeroColorId(id: string): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* bỏ qua */
  }
}

/** Tô màu áo đã chọn cho ảnh nhân vật. */
export function applyHeroTint(img: Phaser.GameObjects.Image): void {
  const tint = getHeroTint();
  if (tint) img.setTint(tint);
  else img.clearTint();
}
