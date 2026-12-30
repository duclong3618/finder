import Phaser from 'phaser';

const REDUCE_MOTION =
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Hệ số zoom tối đa cho phép: 1,12–1,18 lần. */
const MIN_FACTOR = 1.12;
const MAX_FACTOR = 1.18;

/**
 * Punch-zoom ngắn: phóng nhanh camera lên 1,12–1,18 lần rồi lùi về.
 * Chỉ dùng cho khoảnh khắc lớn (hạ gục, chiêu cuối trúng), không dùng cho đòn thường.
 */
export function punchZoom(scene: Phaser.Scene, factor = 1.15): void {
  if (REDUCE_MOTION) return;
  const cam = scene.cameras.main;
  const peak = Math.max(cam.zoom, Math.min(MAX_FACTOR, Math.max(MIN_FACTOR, factor)));
  // Hủy tween zoom cũ (ví dụ cảnh chiêu cuối) để không giành nhau.
  for (const tw of scene.tweens.getTweensOf(cam)) {
    const data = tw.data as Phaser.Tweens.TweenData[];
    if (data.some((d) => d.key === 'zoom')) tw.stop();
  }
  scene.tweens.add({
    targets: cam,
    zoom: peak,
    duration: 90,
    ease: 'Quad.easeOut',
    onComplete: () => {
      scene.tweens.add({ targets: cam, zoom: 1, duration: 210, ease: 'Sine.easeOut' });
    },
  });
}
