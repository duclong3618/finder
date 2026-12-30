// Hiệu ứng thời tiết theo bản đồ: lá rơi (rừng), tuyết (hang băng), tro lửa (hang lửa), bụi sáng (thành cổ).
import Phaser from 'phaser';

interface WeatherCfg {
  tint: number[];
  yMin: number;
  yMax: number;
  speedY: [number, number];
  speedX: [number, number];
  life: number;
  scale: [number, number];
  every: number;
}

const CFG: Record<string, WeatherCfg> = {
  forest: {
    tint: [0x7ad88a, 0x4fa76a, 0xd8f6a0, 0xf0c45c],
    yMin: -20,
    yMax: 10,
    speedY: [16, 38],
    speedX: [-28, 10],
    life: 6500,
    scale: [1.8, 1.4],
    every: 240,
  },
  ice: {
    tint: [0xffffff, 0xd7f6ff, 0x9be7ff],
    yMin: -16,
    yMax: 6,
    speedY: [14, 32],
    speedX: [-14, 14],
    life: 6500,
    scale: [1.7, 1.3],
    every: 150,
  },
  lava: {
    tint: [0xff8c42, 0xffd166, 0xff5a14],
    yMin: 346,
    yMax: 366,
    speedY: [-34, -14],
    speedX: [-8, 8],
    life: 3600,
    scale: [1.5, 1],
    every: 260,
  },
  volcano: {
    tint: [0xff8c42, 0xffd166, 0xff5a14, 0xfff1a8],
    yMin: 346,
    yMax: 366,
    speedY: [-40, -18],
    speedX: [-12, 12],
    life: 3600,
    scale: [1.7, 1.1],
    every: 140,
  },
  ruins: {
    tint: [0xffe9b0, 0xd8b06a],
    yMin: 10,
    yMax: 350,
    speedY: [-6, 8],
    speedX: [-10, 10],
    life: 4200,
    scale: [1.3, 0.9],
    every: 360,
  },
};

/** Thêm hạt thời tiết cho bản đồ đang chơi. */
export function addWeather(scene: Phaser.Scene, mapId: string): void {
  const w = CFG[mapId];
  if (!w || !scene.textures.exists('px')) return;
  scene.add
    .particles(0, 0, 'px', {
      x: { min: 0, max: 640 },
      y: { min: w.yMin, max: w.yMax },
      lifespan: w.life,
      speedY: { min: w.speedY[0], max: w.speedY[1] },
      speedX: { min: w.speedX[0], max: w.speedX[1] },
      scale: { start: w.scale[0], end: w.scale[1] },
      alpha: { start: 0.75, end: 0 },
      rotate: { min: 0, max: 360 },
      frequency: w.every,
      quantity: 1,
      tint: w.tint,
    })
    .setDepth(3);
}
