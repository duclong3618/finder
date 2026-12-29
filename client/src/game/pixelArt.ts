import Phaser from 'phaser';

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

export function makeGround(scene: Phaser.Scene): void {
  const W = 640;
  const H = 360;
  const T = 16;
  const tex = scene.textures.createCanvas('ground', W, H);
  if (!tex) return;
  const g = tex.getContext();

  let seed = 20261229;
  const rnd = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pick = <T>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)];

  g.fillStyle = '#232844';
  g.fillRect(0, 0, W, H);

  // Gạch đá kiểu bàn cờ mờ, có vân và vết nứt nhỏ
  const floorCols = ['#333a5d', '#2f3658', '#2b3253', '#363e63', '#30375a', '#2d3456', '#353d62'];
  for (let ty = 0; ty < H; ty += T) {
    const row = ty / T;
    for (let tx = 0; tx < W; tx += T) {
      const checker = (tx / T + row) % 2 === 0;
      g.fillStyle = checker ? pick(floorCols) : '#2a3152';
      g.fillRect(tx, ty, T, T);
      g.fillStyle = 'rgba(255,255,255,0.045)';
      g.fillRect(tx + 1, ty + 1, T - 2, 1);
      g.fillStyle = 'rgba(8,8,22,0.4)';
      g.fillRect(tx, ty + T - 1, T, 1);
      g.fillRect(tx + T - 1, ty, 1, T);
      if (rnd() < 0.45) {
        g.fillStyle = pick(['#3c446c', '#272d4c', '#404a75', '#485282']);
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
  g.fillStyle = 'rgba(130,150,220,0.055)';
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
  halo.addColorStop(0, 'rgba(95,140,230,0.13)');
  halo.addColorStop(0.6, 'rgba(95,140,230,0.04)');
  halo.addColorStop(1, 'rgba(95,140,230,0)');
  g.fillStyle = halo;
  g.fillRect(cx - 88, cy - 88, 176, 176);

  // Huy hiệu đấu trường: nhỏ, mảnh và mờ hơn
  ring(72, 'rgba(8,10,28,0.4)', 3);
  ring(69, 'rgba(132,158,238,0.36)', 1);
  ring(67, 'rgba(196,214,255,0.14)', 1);
  ring(48, 'rgba(132,158,238,0.2)', 1);
  ring(22, 'rgba(95,214,255,0.24)', 1);
  ring(18, 'rgba(95,214,255,0.12)', 1);

  // Vạch rune 12 hướng
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const x1 = Math.round(cx + Math.cos(a) * 53);
    const y1 = Math.round(cy + Math.sin(a) * 53);
    const x2 = Math.round(cx + Math.cos(a) * 62);
    const y2 = Math.round(cy + Math.sin(a) * 62);
    g.fillStyle = i % 3 === 0 ? 'rgba(143,232,255,0.55)' : 'rgba(131,148,220,0.4)';
    g.fillRect(x1 - 1, y1 - 1, 2, 2);
    g.fillRect(x2 - 1, y2 - 1, 2, 2);
  }

  // Ngôi sao 8 cánh mờ trong huy hiệu
  g.save();
  g.translate(cx, cy);
  g.strokeStyle = 'rgba(170,196,255,0.18)';
  g.lineWidth = 1;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const inner = i % 2 === 0 ? 20 : 26;
    g.beginPath();
    g.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
    g.lineTo(Math.cos(a) * 56, Math.sin(a) * 56);
    g.stroke();
  }
  g.strokeStyle = 'rgba(95,214,255,0.22)';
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

  g.fillStyle = 'rgba(130,150,220,0.2)';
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
      g.fillStyle = pick(['#2c6e63', '#358374', '#27605a', '#3d917f']);
      g.fillRect(x, y, 2, 3);
      g.fillRect(x + 2, y - 1, 2, 4);
      g.fillRect(x - 2, y + 1, 2, 2);
    } else if (kindRoll < 0.8) {
      g.fillStyle = pick(['#474f7a', '#3d4469', '#555f8f']);
      g.fillRect(x, y, 3, 2);
      g.fillRect(x + 1, y - 1, 2, 1);
    } else {
      g.fillStyle = pick(['#3a7d6d', '#4a8f7c']);
      g.fillRect(x, y, 1, 4);
      g.fillStyle = pick(['#f0c45c', '#f3ecff', '#ff8ad8']);
      g.fillRect(x - 1, y - 2, 3, 2);
    }
  }

  // Tường đá quanh sân
  const BAND = 18;
  g.fillStyle = '#171930';
  g.fillRect(0, 0, W, BAND);
  g.fillRect(0, H - BAND, W, BAND);
  g.fillRect(0, 0, BAND, H);
  g.fillRect(W - BAND, 0, BAND, H);

  const brickCols = ['#2c3157', '#272c4f', '#343a64', '#2a2f54', '#303663'];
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
