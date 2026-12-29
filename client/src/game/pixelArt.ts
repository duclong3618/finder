import Phaser from 'phaser';
import { getMap, type PropKind, type WallTone } from '../../../shared/maps';

type Palette = Record<string, string>;

function validateRows(rows: string[]): void {
  const w = rows[0].length;
  rows.forEach((row, i) => {
    if (row.length !== w) {
      throw new Error(`Hàng ${i} có ${row.length} ký tự, cần ${w}: "${row}"`);
    }
  });
}

export function makePixelTexture(
  scene: Phaser.Scene,
  key: string,
  rows: string[],
  palette: Palette,
): void {
  validateRows(rows);
  const w = rows[0].length;
  const h = rows.length;
  const tex = scene.textures.createCanvas(key, w, h);
  if (!tex) throw new Error(`Không tạo được texture ${key}`);
  const g = tex.getContext();
  rows.forEach((row, y) => {
    for (let x = 0; x < w; x++) {
      const ch = row[x];
      if (ch === '.') continue;
      const col = palette[ch];
      if (!col) continue;
      g.fillStyle = col;
      g.fillRect(x, y, 1, 1);
    }
  });
  tex.refresh();
}

/* ---------- Mặt sàn đấu ---------- */

interface GroundTheme {
  base: string;
  floor: string[];
  checker: string;
  flecks: string[];
  path: string;
  haloRgb: string;
  ringDark: string;
  ringMain: string;
  ringSoft: string;
  ringMid: string;
  ringCore: string;
  ringCore2: string;
  runeA: string;
  runeB: string;
  star: string;
  core: string;
  cross: string;
  grass: string[];
  pebbles: string[];
  flowers: string[];
  wallBg: string;
  bricks: string[];
}

const GROUND_THEMES: Record<string, GroundTheme> = {
  arena: {
    base: '#232844',
    floor: ['#333a5d', '#2f3658', '#2b3253', '#363e63', '#30375a', '#2d3456', '#353d62'],
    checker: '#2a3152',
    flecks: ['#3c446c', '#272d4c', '#404a75', '#485282'],
    path: 'rgba(130,150,220,0.055)',
    haloRgb: '95,140,230',
    ringDark: 'rgba(8,10,28,0.4)',
    ringMain: 'rgba(132,158,238,0.36)',
    ringSoft: 'rgba(196,214,255,0.14)',
    ringMid: 'rgba(132,158,238,0.2)',
    ringCore: 'rgba(95,214,255,0.24)',
    ringCore2: 'rgba(95,214,255,0.12)',
    runeA: 'rgba(143,232,255,0.55)',
    runeB: 'rgba(131,148,220,0.4)',
    star: 'rgba(170,196,255,0.18)',
    core: 'rgba(95,214,255,0.22)',
    cross: 'rgba(130,150,220,0.2)',
    grass: ['#2c6e63', '#358374', '#27605a', '#3d917f'],
    pebbles: ['#474f7a', '#3d4469', '#555f8f'],
    flowers: ['#f0c45c', '#f3ecff', '#ff8ad8'],
    wallBg: '#171930',
    bricks: ['#2c3157', '#272c4f', '#343a64', '#2a2f54', '#303663'],
  },
  forest: {
    base: '#1d3026',
    floor: ['#2b4a36', '#284434', '#243f30', '#2f5039', '#2a4735', '#274234', '#2d4c38'],
    checker: '#25402f',
    flecks: ['#356046', '#223c2d', '#3b6a4d', '#44785a'],
    path: 'rgba(150,220,160,0.06)',
    haloRgb: '95,210,140',
    ringDark: 'rgba(6,18,12,0.4)',
    ringMain: 'rgba(130,225,160,0.34)',
    ringSoft: 'rgba(205,250,220,0.14)',
    ringMid: 'rgba(130,225,160,0.2)',
    ringCore: 'rgba(150,255,190,0.26)',
    ringCore2: 'rgba(150,255,190,0.12)',
    runeA: 'rgba(180,255,200,0.55)',
    runeB: 'rgba(140,200,160,0.4)',
    star: 'rgba(190,255,215,0.18)',
    core: 'rgba(150,255,190,0.22)',
    cross: 'rgba(150,220,170,0.2)',
    grass: ['#3a8f5a', '#4aa66a', '#2f7a52', '#5ab878'],
    pebbles: ['#3d5a48', '#354d3e', '#48684f'],
    flowers: ['#f0c45c', '#f3ecff', '#ff8ad8'],
    wallBg: '#13231b',
    bricks: ['#234231', '#1f3a2b', '#2a4c38', '#224030', '#274836'],
  },
  ruins: {
    base: '#3a2f28',
    floor: ['#5a4a3a', '#544436', '#4e3f32', '#60503e', '#584838', '#523f32', '#5d4c3c'],
    checker: '#4a3a2e',
    flecks: ['#6b5846', '#43342a', '#75604c', '#806a52'],
    path: 'rgba(255,210,140,0.06)',
    haloRgb: '240,180,100',
    ringDark: 'rgba(24,14,8,0.42)',
    ringMain: 'rgba(240,190,120,0.34)',
    ringSoft: 'rgba(255,230,190,0.14)',
    ringMid: 'rgba(240,190,120,0.2)',
    ringCore: 'rgba(255,210,120,0.26)',
    ringCore2: 'rgba(255,210,120,0.12)',
    runeA: 'rgba(255,225,160,0.55)',
    runeB: 'rgba(220,170,110,0.4)',
    star: 'rgba(255,215,170,0.18)',
    core: 'rgba(255,190,100,0.22)',
    cross: 'rgba(255,200,140,0.2)',
    grass: ['#7a6a4a', '#8a7a54', '#6a5a3e', '#9a8a5e'],
    pebbles: ['#6a5744', '#5b4a3a', '#7a6650'],
    flowers: ['#f0c45c', '#ffe9b0', '#ff9d6c'],
    wallBg: '#241c18',
    bricks: ['#4a3a2e', '#43342a', '#564334', '#46362a', '#4e3d30'],
  },
  maze: {
    base: '#1f2a30',
    floor: ['#2c4148', '#293c43', '#25363d', '#31484f', '#2e434a', '#2a3e45', '#2f464d'],
    checker: '#22333a',
    flecks: ['#38535c', '#1d2d33', '#3f5d67', '#476874'],
    path: 'rgba(140,225,235,0.06)',
    haloRgb: '110,205,225',
    ringDark: 'rgba(6,18,22,0.42)',
    ringMain: 'rgba(140,220,235,0.32)',
    ringSoft: 'rgba(215,248,255,0.14)',
    ringMid: 'rgba(140,220,235,0.2)',
    ringCore: 'rgba(150,235,255,0.26)',
    ringCore2: 'rgba(150,235,255,0.12)',
    runeA: 'rgba(180,240,250,0.55)',
    runeB: 'rgba(130,190,205,0.4)',
    star: 'rgba(180,230,240,0.18)',
    core: 'rgba(140,225,240,0.22)',
    cross: 'rgba(150,215,225,0.2)',
    grass: ['#3a7a78', '#4a8f8a', '#2f6668', '#5aa5a0'],
    pebbles: ['#46606a', '#3a525b', '#546e78'],
    flowers: ['#f0c45c', '#d8f6ff', '#7ad8ff'],
    wallBg: '#121a20',
    bricks: ['#24404a', '#1f3841', '#2c4a54', '#223e48', '#29454f'],
  },
  lava: {
    base: '#26161f',
    floor: ['#3a2229', '#351e26', '#301a22', '#40262d', '#382027', '#341c24', '#3e242b'],
    checker: '#2c1720',
    flecks: ['#4a2a30', '#28141c', '#5a3034', '#6a3a38'],
    path: 'rgba(255,150,90,0.06)',
    haloRgb: '255,120,70',
    ringDark: 'rgba(20,6,8,0.45)',
    ringMain: 'rgba(255,140,90,0.32)',
    ringSoft: 'rgba(255,210,170,0.14)',
    ringMid: 'rgba(255,140,90,0.18)',
    ringCore: 'rgba(255,190,90,0.28)',
    ringCore2: 'rgba(255,190,90,0.12)',
    runeA: 'rgba(255,200,120,0.6)',
    runeB: 'rgba(230,140,100,0.42)',
    star: 'rgba(255,190,150,0.18)',
    core: 'rgba(255,160,90,0.22)',
    cross: 'rgba(255,160,110,0.2)',
    grass: ['#7a3a2a', '#8a4430', '#6a2e24', '#9a5238'],
    pebbles: ['#5a3a46', '#4d303c', '#6b4550'],
    flowers: ['#ffb347', '#ff7b54', '#ffe28a'],
    wallBg: '#1a0f16',
    bricks: ['#3a222c', '#331d26', '#452a34', '#38202a', '#3f2630'],
  },
};

export function makeGround(scene: Phaser.Scene, mapId: string = 'arena'): void {
  const W = 640;
  const H = 360;
  const T = 16;
  const theme = GROUND_THEMES[mapId] ?? GROUND_THEMES.arena;
  const tex = scene.textures.createCanvas(`ground-${mapId}`, W, H);
  if (!tex) return;
  const g = tex.getContext();

  let seed = 20261229;
  const rnd = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pick = <T>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)];

  g.fillStyle = theme.base;
  g.fillRect(0, 0, W, H);

  // Gạch đá kiểu bàn cờ mờ, có vân và vết nứt nhỏ
  const floorCols = theme.floor;
  for (let ty = 0; ty < H; ty += T) {
    const row = ty / T;
    for (let tx = 0; tx < W; tx += T) {
      const checker = (tx / T + row) % 2 === 0;
      g.fillStyle = checker ? pick(floorCols) : theme.checker;
      g.fillRect(tx, ty, T, T);
      g.fillStyle = 'rgba(255,255,255,0.045)';
      g.fillRect(tx + 1, ty + 1, T - 2, 1);
      g.fillStyle = 'rgba(8,8,22,0.4)';
      g.fillRect(tx, ty + T - 1, T, 1);
      g.fillRect(tx + T - 1, ty, 1, T);
      if (rnd() < 0.45) {
        g.fillStyle = pick(theme.flecks);
        g.fillRect(tx + 2 + Math.floor(rnd() * 10), ty + 3 + Math.floor(rnd() * 9), 2, 2);
      }
      if (rnd() < 0.07) {
        // Vết nứt nhỏ
        g.fillStyle = 'rgba(9,10,26,0.55)';
        let cx0 = tx + 3;
        let cy0 = ty + 3;
        for (let s = 0; s < 5; s++) {
          g.fillRect(cx0, cy0, 1, 1);
          cx0 += rnd() < 0.5 ? 1 : -1;
          cy0 += 2;
        }
      }
    }
  }

  // Hai lối đi sáng nhẹ hình chữ thập
  g.fillStyle = theme.path;
  g.fillRect(28, 160, 584, 40);
  g.fillRect(300, 24, 40, 312);

  // Vòng tròn giữa sân
  const cx = 320;
  const cy = 180;
  const ring = (r: number, col: string, thick: number): void => {
    g.fillStyle = col;
    for (let a = 0; a < Math.PI * 2; a += 2 / r) {
      g.fillRect(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r), thick, thick);
    }
  };

  // Quầng sáng xanh giữa sân (nhẹ, không lấn nhân vật)
  const halo = g.createRadialGradient(cx, cy, 4, cx, cy, 86);
  halo.addColorStop(0, `rgba(${theme.haloRgb},0.13)`);
  halo.addColorStop(0.6, `rgba(${theme.haloRgb},0.04)`);
  halo.addColorStop(1, `rgba(${theme.haloRgb},0)`);
  g.fillStyle = halo;
  g.fillRect(cx - 88, cy - 88, 176, 176);

  // Huy hiệu đấu trường: nhỏ, mảnh và mờ hơn
  ring(72, theme.ringDark, 3);
  ring(69, theme.ringMain, 1);
  ring(67, theme.ringSoft, 1);
  ring(48, theme.ringMid, 1);
  ring(22, theme.ringCore, 1);
  ring(18, theme.ringCore2, 1);

  // Vạch rune 12 hướng
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const x1 = Math.round(cx + Math.cos(a) * 53);
    const y1 = Math.round(cy + Math.sin(a) * 53);
    const x2 = Math.round(cx + Math.cos(a) * 62);
    const y2 = Math.round(cy + Math.sin(a) * 62);
    g.fillStyle = i % 3 === 0 ? theme.runeA : theme.runeB;
    g.fillRect(x1 - 1, y1 - 1, 2, 2);
    g.fillRect(x2 - 1, y2 - 1, 2, 2);
  }

  // Ngôi sao 8 cánh mờ trong huy hiệu
  g.save();
  g.translate(cx, cy);
  g.strokeStyle = theme.star;
  g.lineWidth = 1;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const inner = i % 2 === 0 ? 20 : 26;
    g.beginPath();
    g.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
    g.lineTo(Math.cos(a) * 56, Math.sin(a) * 56);
    g.stroke();
  }
  g.strokeStyle = theme.core;
  g.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const x = Math.cos(a) * 20;
    const y = Math.sin(a) * 20;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
  g.stroke();
  g.restore();

  g.fillStyle = theme.cross;
  g.fillRect(cx - 68, cy - 1, 136, 1);
  g.fillRect(cx - 1, cy - 68, 1, 136);

  // Hai bệ xuất phát (xanh bên trái, đỏ bên phải)
  const pad = (px: number, py: number, col: string): void => {
    g.fillStyle = 'rgba(8,10,26,0.4)';
    for (let a = 0; a < Math.PI * 2; a += 0.08) {
      g.fillRect(Math.round(px + Math.cos(a) * 20), Math.round(py + Math.sin(a) * 20), 3, 3);
    }
    g.fillStyle = col;
    for (let a = 0; a < Math.PI * 2; a += 0.1) {
      g.fillRect(Math.round(px + Math.cos(a) * 17), Math.round(py + Math.sin(a) * 17), 2, 2);
    }
  };
  pad(130, 200, 'rgba(62,198,179,0.55)');
  pad(510, 200, 'rgba(226,87,76,0.55)');

  // Cỏ, rêu, sỏi trang trí
  for (let i = 0; i < 95; i++) {
    const x = 34 + Math.floor(rnd() * 572);
    const y = 36 + Math.floor(rnd() * 288);
    if (Math.hypot(x - cx, y - cy) < 82) continue;
    if (Math.hypot(x - 130, y - 200) < 26) continue;
    if (Math.hypot(x - 510, y - 200) < 26) continue;
    const kindRoll = rnd();
    if (kindRoll < 0.45) {
      g.fillStyle = pick(theme.grass);
      g.fillRect(x, y, 2, 3);
      g.fillRect(x + 2, y - 1, 2, 4);
      g.fillRect(x - 2, y + 1, 2, 2);
    } else if (kindRoll < 0.8) {
      g.fillStyle = pick(theme.pebbles);
      g.fillRect(x, y, 3, 2);
      g.fillRect(x + 1, y - 1, 2, 1);
    } else {
      g.fillStyle = pick(theme.grass);
      g.fillRect(x, y, 1, 4);
      g.fillStyle = pick(theme.flowers);
      g.fillRect(x - 1, y - 2, 3, 2);
    }
  }

  // Đổ bóng phối cảnh nhẹ: trên sáng hơn, dưới tối hơn cho sân có chiều sâu
  const BAND = 18;
  const shade = g.createLinearGradient(0, BAND, 0, H - BAND);
  shade.addColorStop(0, 'rgba(255,255,255,0.06)');
  shade.addColorStop(0.4, 'rgba(255,255,255,0)');
  shade.addColorStop(1, 'rgba(0,0,0,0.2)');
  g.fillStyle = shade;
  g.fillRect(BAND, BAND, W - BAND * 2, H - BAND * 2);

  // Tường đá quanh sân
  g.fillStyle = theme.wallBg;
  g.fillRect(0, 0, W, BAND);
  g.fillRect(0, H - BAND, W, BAND);
  g.fillRect(0, 0, BAND, H);
  g.fillRect(W - BAND, 0, BAND, H);

  const brickCols = theme.bricks;
  for (let by = 0; by + 9 <= BAND; by += 9) {
    for (let bx = 0; bx < W; bx += 20) {
      const off = by > 0 ? 10 : 0;
      g.fillStyle = pick(brickCols);
      g.fillRect(bx + 1 + off, by + 1, 18, 7);
      g.fillRect(bx + 1 + off, H - BAND + by + 1, 18, 7);
      g.fillStyle = 'rgba(255,255,255,0.05)';
      g.fillRect(bx + 1 + off, by + 1, 18, 1);
      g.fillRect(bx + 1 + off, H - BAND + by + 1, 18, 1);
    }
  }
  for (let bx = 0; bx + 9 <= BAND; bx += 9) {
    for (let by = 0; by < H; by += 20) {
      const off = bx > 0 ? 10 : 0;
      g.fillStyle = pick(brickCols);
      g.fillRect(bx + 1, by + 1 + off, 7, 18);
      g.fillRect(W - BAND + bx + 1, by + 1 + off, 7, 18);
      g.fillStyle = 'rgba(255,255,255,0.05)';
      g.fillRect(bx + 1, by + 1 + off, 7, 1);
      g.fillRect(W - BAND + bx + 1, by + 1 + off, 7, 1);
    }
  }

  // Đá đỉnh tường bốn góc
  const corners: [number, number][] = [
    [0, 0],
    [W - 26, 0],
    [0, H - 26],
    [W - 26, H - 26],
  ];
  for (const [bx, by] of corners) {
    g.fillStyle = '#1f2340';
    g.fillRect(bx, by, 26, 26);
    g.fillStyle = '#3c4473';
    g.fillRect(bx + 2, by + 2, 22, 22);
    g.fillStyle = '#535d9c';
    g.fillRect(bx + 4, by + 4, 18, 3);
    g.fillStyle = '#f0c45c';
    g.fillRect(bx + 10, by + 10, 6, 6);
    g.fillStyle = '#8a6a2f';
    g.fillRect(bx + 12, by + 12, 2, 2);
  }

  // Mép trong tường + đường viền vàng mảnh
  g.fillStyle = '#4d568c';
  g.fillRect(BAND, BAND, W - BAND * 2, 2);
  g.fillRect(BAND, H - BAND - 2, W - BAND * 2, 2);
  g.fillRect(BAND, BAND, 2, H - BAND * 2);
  g.fillRect(W - BAND - 2, BAND, 2, H - BAND * 2);
  g.fillStyle = 'rgba(240,196,92,0.28)';
  g.fillRect(26, BAND + 3, W - 52, 1);
  g.fillRect(26, H - BAND - 4, W - 52, 1);
  g.fillRect(BAND + 3, 26, 1, H - 52);
  g.fillRect(W - BAND - 4, 26, 1, H - 52);
  g.fillStyle = 'rgba(8,8,20,0.28)';
  g.fillRect(BAND + 2, BAND + 2, W - BAND * 2 - 4, 3);
  g.fillRect(BAND + 2, BAND + 2, 3, H - BAND * 2 - 4);

  // Tối dần bốn góc cho nổi nhân vật
  const vig = g.createRadialGradient(W / 2, H / 2, H * 0.34, W / 2, H / 2, W * 0.64);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(5,5,16,0.42)');
  g.fillStyle = vig;
  g.fillRect(0, 0, W, H);

  tex.refresh();
}

/* ---------- Nhân vật ---------- */

export function makeHeroTextures(scene: Phaser.Scene): void {
  const pal: Palette = {
    '1': '#1b1428',
    '2': '#4e3524',
    '3': '#75522f',
    '4': '#f4caa0',
    '5': '#cf9b70',
    '6': '#24161f',
    '7': '#2f9e8f',
    '8': '#1f6e66',
    '9': '#f0c45c',
    a: '#3b4563',
    b: '#6e4728',
    c: '#472c19',
  };
  const body = [
    '....111111....',
    '...12222221...',
    '..1223222221..',
    '..1222222221..',
    '..1244444421..',
    '..1246446421..',
    '...14544541...',
    '..1997777991..',
    '.177777777771.',
    '.147777777741.',
    '.147788887741.',
    '..1bb9999bb1..',
    '..1777777771..',
    '...17777771...',
    '...1aaaaaa1...',
  ];
  const legsIdle = [
    '...1aa11aa1...',
    '...1aa11aa1...',
    '...1bb11bb1...',
    '..1bbc11cbb1..',
    '..1111111111..',
  ];
  const legsWalk = [
    '..1aa1111aa1..',
    '..1aa1111aa1..',
    '..1bb1111bb1..',
    '.1bbc1111cbb1.',
    '.111111111111.',
  ];
  makePixelTexture(scene, 'hero0', [...body, ...legsIdle], pal);
  makePixelTexture(scene, 'hero1', [...body, ...legsWalk], pal);
}

export function makeDummyTexture(scene: Phaser.Scene): void {
  const pal: Palette = {
    '1': '#1b1428',
    '2': '#b47a44',
    '3': '#8a5a2f',
    a: '#c9a46e',
    '7': '#d6453c',
    '8': '#f3ead8',
    '9': '#8a6a3f',
  };
  const rows = [
    '.....111111.....',
    '....12222221....',
    '...122322221....',
    '...122222221....',
    '...122222221....',
    '....12222221....',
    '....19999991....',
    '..111111111111..',
    '.1aaaaaaaaaaaa1.',
    '.1aa11111111aa1.',
    '.1a1177777711a1.',
    '.1a1788888871a1.',
    '.1a1788778871a1.',
    '.1a1788778871a1.',
    '.1a1788888871a1.',
    '.1a1177777711a1.',
    '.1aa11111111aa1.',
    '.1aaaaaaaaaaaa1.',
    '..111111111111..',
    '......1221......',
    '......1221......',
    '......1221......',
    '..1222222222221.',
    '..1111111111111.',
  ];
  makePixelTexture(scene, 'dummy', rows, pal);
}

/* ---------- Cột lửa ---------- */

export function makePillarTexture(scene: Phaser.Scene): void {
  const tex = scene.textures.createCanvas('pillar', 16, 30);
  if (!tex) return;
  const g = tex.getContext();
  g.fillStyle = '#1b1d33';
  g.fillRect(2, 5, 12, 25);
  g.fillStyle = '#343a63';
  g.fillRect(4, 5, 8, 24);
  g.fillStyle = '#4a5184';
  g.fillRect(4, 5, 2, 24);
  g.fillStyle = '#2a2f52';
  g.fillRect(10, 5, 2, 24);
  g.fillStyle = '#262b4b';
  g.fillRect(7, 10, 2, 10);
  // Đường chỉ vàng chạy dọc thân cột
  g.fillStyle = 'rgba(240,196,92,0.55)';
  g.fillRect(7, 6, 1, 22);
  // Bát lửa
  g.fillStyle = '#23263f';
  g.fillRect(0, 2, 16, 5);
  g.fillStyle = '#565d94';
  g.fillRect(1, 2, 14, 2);
  g.fillStyle = '#3b4270';
  g.fillRect(2, 4, 12, 2);
  g.fillStyle = '#141628';
  g.fillRect(3, 5, 10, 1);
  tex.refresh();
}

export function makeFlameTextures(scene: Phaser.Scene): void {
  const pal: Palette = { d: '#fff3b0', a: '#ffd35c', b: '#ff9d3c', c: '#ff6a2a' };
  makePixelTexture(
    scene,
    'flame0',
    [
      '...dd...',
      '..dadd..',
      '..daad..',
      '.ddaabb.',
      '.daabbc.',
      '..dabbc.',
      '..cbbcc.',
      '...cc...',
    ],
    pal,
  );
  makePixelTexture(
    scene,
    'flame1',
    [
      '...dd...',
      '...daa..',
      '..ddaa..',
      '.ddaabb.',
      '.daabbc.',
      '..dabbc.',
      '..cbbcc.',
      '...cc...',
    ],
    pal,
  );
}

/* ---------- Trang trí sân đấu ---------- */

/** Cờ treo tường hai bên sân. */
export function makeBannerTexture(scene: Phaser.Scene): void {
  const tex = scene.textures.createCanvas('banner', 20, 40);
  if (!tex) return;
  const g = tex.getContext();
  // Thanh treo
  g.fillStyle = '#1b1428';
  g.fillRect(0, 0, 20, 2);
  g.fillStyle = '#f0c45c';
  g.fillRect(1, 2, 18, 2);
  g.fillStyle = '#8a6a2f';
  g.fillRect(2, 3, 16, 1);
  // Vải cờ
  g.fillStyle = '#7a2f45';
  g.fillRect(2, 4, 16, 28);
  g.fillStyle = '#9c3c58';
  g.fillRect(3, 5, 5, 26);
  g.fillStyle = '#5c2034';
  g.fillRect(14, 5, 3, 26);
  g.fillStyle = '#f0c45c';
  g.fillRect(2, 10, 16, 2);
  g.fillRect(2, 27, 16, 2);
  // Đuôi cờ nhọn
  g.fillStyle = '#7a2f45';
  g.beginPath();
  g.moveTo(2, 32);
  g.lineTo(18, 32);
  g.lineTo(10, 40);
  g.closePath();
  g.fill();
  g.fillStyle = '#5c2034';
  g.beginPath();
  g.moveTo(10, 32);
  g.lineTo(18, 32);
  g.lineTo(10, 40);
  g.closePath();
  g.fill();
  // Huy hiệu giữa cờ
  g.fillStyle = '#2b1a3a';
  g.fillRect(5, 15, 10, 10);
  g.fillStyle = '#5fd6ff';
  g.fillRect(8, 16, 4, 8);
  g.fillRect(6, 18, 8, 4);
  g.fillStyle = '#f3ecff';
  g.fillRect(9, 19, 2, 2);
  tex.refresh();
}

/** Quầng sáng tròn mềm (dùng cho lửa, huy hiệu, hiệu ứng). */
export function makeGlowTexture(scene: Phaser.Scene): void {
  if (scene.textures.exists('glow')) return;
  const size = 64;
  const tex = scene.textures.createCanvas('glow', size, size);
  if (!tex) return;
  const g = tex.getContext();
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.7, 'rgba(255,255,255,0.16)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  tex.refresh();
}

/* ---------- Hiệu ứng ---------- */

export function makeShadowTexture(scene: Phaser.Scene): void {
  const tex = scene.textures.createCanvas('shadow', 16, 8);
  if (!tex) return;
  const g = tex.getContext();
  g.fillStyle = 'rgba(8,6,20,0.45)';
  for (let x = 0; x < 16; x++) {
    const dx = (x - 7.5) / 7.5;
    const hh = Math.sqrt(Math.max(0, 1 - dx * dx)) * 3.5;
    const top = Math.round(3.5 - hh);
    const bot = Math.round(3.5 + hh);
    g.fillRect(x, top, 1, bot - top + 1);
  }
  tex.refresh();
}

export function makePxTexture(scene: Phaser.Scene): void {
  const tex = scene.textures.createCanvas('px', 2, 2);
  if (!tex) return;
  const g = tex.getContext();
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 2, 2);
  tex.refresh();
}

/* ---------- Vật cản trang trí theo bản đồ ---------- */

const PROP_ART: Record<PropKind, { rows: string[]; palette: Palette }> = {
  tree: {
    rows: ['..hggg..', '.hggggg.', 'hgggkggg', '.gggggg.', '..gggg..', '...kk...', '...kk...', '...kk...'],
    palette: { g: '#2f9a63', h: '#54c987', k: '#6b4526' },
  },
  rock: {
    rows: ['........', '..hggg..', '.hggggg.', 'hgggkggg', 'gggggggg', '.gggggg.', '..gggg..', '........'],
    palette: { g: '#8f97bd', h: '#b3bce0', k: '#5d6488' },
  },
  crystal: {
    rows: ['...h....', '..hgg...', '.hgggg..', '.gggggg.', '..gggg..', '..gkkg..', '..kkkk..', '...kk...'],
    palette: { g: '#ff8a4a', h: '#ffd08a', k: '#7a3420' },
  },
};

function makePropTextures(scene: Phaser.Scene): void {
  for (const kind of Object.keys(PROP_ART) as PropKind[]) {
    const key = `prop-${kind}`;
    if (scene.textures.exists(key)) continue;
    makePixelTexture(scene, key, PROP_ART[kind].rows, PROP_ART[kind].palette);
  }
}

/** Vẽ bụi cỏ (chỗ núp) đè lên trên người chơi để che thân. */
export function drawMapBushes(scene: Phaser.Scene, mapId: string): void {
  const map = getMap(mapId);
  for (const b of map.bushes) {
    const g = scene.add.graphics().setDepth(14);
    // Bóng đổ dưới bụi
    g.fillStyle(0x000000, 0.26);
    g.fillEllipse(b.x + 2, b.y + b.r * 0.42, b.r * 2.1, b.r * 0.8);
    // Lá tối phía sau
    g.fillStyle(0x1c5c36, 0.96);
    g.fillCircle(b.x - b.r * 0.5, b.y - b.r * 0.2, b.r * 0.55);
    g.fillCircle(b.x + b.r * 0.5, b.y - b.r * 0.15, b.r * 0.55);
    g.fillCircle(b.x, b.y - b.r * 0.4, b.r * 0.6);
    // Lá giữa
    g.fillStyle(0x2f8a4f, 0.96);
    g.fillCircle(b.x, b.y, b.r * 0.72);
    g.fillCircle(b.x - b.r * 0.45, b.y + b.r * 0.15, b.r * 0.5);
    g.fillCircle(b.x + b.r * 0.45, b.y + b.r * 0.15, b.r * 0.5);
    // Lá sáng
    g.fillStyle(0x54c987, 0.9);
    g.fillCircle(b.x - b.r * 0.25, b.y - b.r * 0.5, b.r * 0.26);
    g.fillCircle(b.x + b.r * 0.3, b.y - b.r * 0.35, b.r * 0.22);
    g.fillCircle(b.x + b.r * 0.05, b.y - b.r * 0.05, b.r * 0.2);
    // Viền mờ đánh dấu vùng núp
    g.lineStyle(1.5, 0x0e3a24, 0.45);
    g.strokeCircle(b.x, b.y, b.r);
  }
}

interface WallPalette {
  top: number;
  dark: number;
  edge: number;
  seam: number;
}

const WALL_TONES: Record<WallTone, WallPalette> = {
  stone: { top: 0x6f789c, dark: 0x3d4362, edge: 0xb8c2e6, seam: 0x4a5274 },
  wood: { top: 0x7a5634, dark: 0x4e3520, edge: 0xd0a26a, seam: 0x5c3f24 },
  lava: { top: 0x6e332f, dark: 0x351619, edge: 0xff9a62, seam: 0x4a2528 },
};

/** Vẽ vật cản của bản đồ (cây, đá, tinh thạch, tường) lên sân theo phối cảnh 2.5D. */
export function drawMapProps(scene: Phaser.Scene, mapId: string): void {
  const map = getMap(mapId);
  if (map.obstacles.length === 0) return;
  makePropTextures(scene);
  const g = scene.add.graphics().setDepth(6);
  for (const ob of map.obstacles) {
    if (ob.kind === 'wall') {
      const p = WALL_TONES[ob.tone ?? 'stone'];
      const x0 = Math.round(ob.x - ob.w / 2);
      const y0 = Math.round(ob.y - ob.h / 2);
      const faceH = 11;
      // Bóng đổ dưới chân tường
      g.fillStyle(0x000000, 0.3);
      g.fillRoundedRect(x0 + 4, y0 + 5 + faceH, ob.w, ob.h, 5);
      // Mặt trước (khối nổi cao)
      g.fillStyle(p.dark, 1);
      g.fillRect(x0, y0 + ob.h - 1, ob.w, faceH);
      g.fillStyle(0x000000, 0.28);
      g.fillRect(x0, y0 + ob.h + faceH - 3, ob.w, 3);
      // Cạnh phải tạo khối 3D
      g.fillStyle(p.dark, 0.95);
      g.fillRect(x0 + ob.w, y0 + 4, 4, ob.h + faceH - 4);
      // Mặt trên sáng
      g.fillStyle(p.top, 1);
      g.fillRoundedRect(x0, y0, ob.w, ob.h, 4);
      g.fillStyle(0xffffff, 0.1);
      g.fillRect(x0 + 5, y0 + 3, ob.w - 10, 2);
      // Rãnh gạch trên mặt tường
      g.lineStyle(1, p.seam, 0.55);
      for (let sx = x0 + 20; sx < x0 + ob.w - 6; sx += 22) {
        g.lineBetween(sx, y0 + 4, sx, y0 + ob.h - 4);
      }
      g.lineStyle(1.5, p.edge, 0.9);
      g.strokeRoundedRect(x0, y0, ob.w, ob.h, 4);
    } else {
      const scale = (ob.r * 2.5) / 8;
      // Bóng đổ + đế nổi 2.5D
      scene.add.ellipse(ob.x + 2, ob.y + ob.r * 0.46, ob.r * 2.3, ob.r * 0.88, 0x000000, 0.32).setDepth(5);
      scene.add.ellipse(ob.x, ob.y + ob.r * 0.22, ob.r * 1.7, ob.r * 1.0, 0x151022, 0.5).setDepth(5);
      scene.add.image(ob.x, ob.y - ob.r * 0.12, `prop-${ob.kind}`).setOrigin(0.5, 0.62).setScale(scale).setDepth(6);
      scene.add.ellipse(ob.x, ob.y - ob.r * 0.62, ob.r * 1.25, ob.r * 0.45, 0xffffff, 0.07).setDepth(7);
    }
  }
}
