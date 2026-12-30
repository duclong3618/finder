// Bản 3D tách riêng (Three.js): sân đấu 3D theo bản đồ đang chọn, chiêu thức và đạo cụ giống bản 2D.
// Chỉ nằm trong tệp này và lớp phủ riêng; chế độ 2D không đổi.
import * as THREE from 'three';
import {
  BODY_RADIUS,
  GRIP,
  KIND_INFO,
  KIND_PASSIVE,
  clamp,
  modifyDamage,
  modifyKnockback,
  moveSpeed,
  skillKit,
  skillReach,
  type SkillDef,
  type WeaponKind,
  type WeaponStats,
} from '../../../shared/weapon';
import {
  ITEM_IDS,
  ITEM_INFO,
  ITEM_TUNING,
  levelDmgMul,
  type ItemId,
} from '../../../shared/items';
import {
  getMap,
  inBush,
  resolveCircle,
  segmentHitsObstacle,
  type MapId,
  type ObstacleDef,
} from '../../../shared/maps';
import { getHeroTint } from './customize';
import { setMusic, sfx } from './sound';
import { weaponPose, type WeaponAnim } from './weaponAnim';

export interface ThreeWeapon {
  kind: WeaponKind;
  stats: WeaponStats;
  color: number;
  lengthPx: number;
  canvas: HTMLCanvasElement | null;
}

export interface ThreeArenaOpts {
  weapon: ThreeWeapon;
  level: number;
  mapId: MapId;
  /** Gọi khi thắng: truyền phần tử hiển thị thưởng để cộng XP/xu. */
  onWin: (rewardEl: HTMLElement) => void;
}

/* ---------- Hằng số sân 2D (mô phỏng) → thế giới 3D ---------- */

const MAP_W = 640;
const MAP_H = 360;
/** 1 đơn vị 3D = 20 px bản đồ. */
const S = 0.05;
const BOUNDS = { minX: 28, maxX: 612, minY: 62, maxY: 336 };
const DUMMY_BOUNDS = { minX: 36, maxX: 604, minY: 72, maxY: 328 };
const PLAYER_START = { x: 150, y: 196 };
const DUMMY_START = { x: 350, y: 158 };
const DUMMY_HP = 320;
const DUMMY_RADIUS = 12;

const wx = (mx: number): number => (mx - MAP_W / 2) * S;
const wz = (my: number): number => (my - MAP_H / 2) * S;

function hexCss(c: number): string {
  return `#${c.toString(16).padStart(6, '0')}`;
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : clamp(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

/** Vẽ lại bản vẽ vũ khí ra canvas riêng; chưa có bản vẽ thì tự vẽ hình mặc định theo loại. */
function makeWeaponCanvas(src: HTMLCanvasElement | null, color: number, kind: WeaponKind): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  if (!g) return c;
  if (src) {
    g.drawImage(src, 0, 0);
    return c;
  }
  const css = hexCss(color);
  g.strokeStyle = '#1b1428';
  g.lineWidth = 3;
  g.fillStyle = css;
  if (kind === 'bow') {
    g.lineWidth = 9;
    g.strokeStyle = css;
    g.beginPath();
    g.arc(64, 64, 42, -Math.PI * 0.6, Math.PI * 0.6);
    g.stroke();
    g.lineWidth = 2;
    g.strokeStyle = '#cfd8ea';
    g.beginPath();
    g.moveTo(64 + 42 * Math.cos(-Math.PI * 0.6), 64 + 42 * Math.sin(-Math.PI * 0.6));
    g.lineTo(64 + 42 * Math.cos(Math.PI * 0.6), 64 + 42 * Math.sin(Math.PI * 0.6));
    g.stroke();
  } else if (kind === 'mage') {
    g.fillStyle = '#6e4728';
    g.fillRect(59, 44, 10, 72);
    g.fillStyle = css;
    g.beginPath();
    g.arc(64, 36, 15, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  } else {
    g.beginPath();
    g.moveTo(64, 12);
    g.lineTo(73, 32);
    g.lineTo(72, 94);
    g.lineTo(56, 94);
    g.lineTo(55, 32);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = '#f0c45c';
    g.fillRect(46, 94, 36, 8);
    g.fillStyle = '#6e4728';
    g.fillRect(59, 102, 10, 20);
  }
  return c;
}

interface MapTheme {
  bg: number;
  floor: [number, number];
  wall: number;
  weather: 'leaves' | 'snow' | 'embers' | 'dust' | 'none';
}

const THEMES: Record<MapId, MapTheme> = {
  arena: { bg: 0x121022, floor: [0x2e2f52, 0x262745], wall: 0x4d5080, weather: 'none' },
  forest: { bg: 0x0e1a16, floor: [0x24483a, 0x1d3a2f], wall: 0x3a5a3e, weather: 'leaves' },
  lava: { bg: 0x1a0d10, floor: [0x3a2320, 0x2c1a19], wall: 0x6a2f22, weather: 'embers' },
  ruins: { bg: 0x1a1410, floor: [0x4a3d2c, 0x3a3024], wall: 0x6a5a3e, weather: 'dust' },
  maze: { bg: 0x10161c, floor: [0x2c3a4a, 0x24303e], wall: 0x4a5a6e, weather: 'none' },
  ice: { bg: 0x0c1620, floor: [0x2e4a5c, 0x243c4c], wall: 0x4a7088, weather: 'snow' },
  volcano: { bg: 0x1c0c0c, floor: [0x3e2622, 0x2f1c1a], wall: 0x6a3024, weather: 'embers' },
};

function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    const list = Array.isArray(mat) ? mat : mat ? [mat] : [];
    for (const m of list) {
      const tex = (m as THREE.MeshStandardMaterial).map;
      if (tex) tex.dispose();
      m.dispose();
    }
  });
}

export function start3DTest(opts: ThreeArenaOpts): void {
  const weapon = opts.weapon;
  const kind = weapon.kind;
  const stats = weapon.stats;
  const level = opts.level;
  const map = getMap(opts.mapId);
  const obstacles: readonly ObstacleDef[] = map.obstacles;
  const theme = THEMES[opts.mapId] ?? THEMES.arena;
  const glow = map.glow;
  const heroColor = getHeroTint() || 0xc0453a;
  const kit: SkillDef[] = skillKit(kind);
  const info = KIND_INFO[kind];
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

  /* ---------- Lớp phủ, khung giao diện ---------- */

  const host = document.createElement('div');
  host.id = 't3d-root';
  host.style.cssText =
    'position:fixed;inset:0;z-index:999;background:#0d0b18;touch-action:none;overflow:hidden;font-family:system-ui,sans-serif;color:#f3ecff;user-select:none;-webkit-user-select:none';
  document.body.appendChild(host);
  document.body.classList.add('in-battle');

  const style = document.createElement('style');
  style.textContent = `
#t3d-root .t3d-hud{position:absolute;inset:0;pointer-events:none}
#t3d-root .t3d-hud .overlay,#t3d-root .t3d-hud button{pointer-events:auto}
#t3d-root .t3d-top{position:absolute;top:max(10px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);width:min(460px,72vw);text-align:center;font:700 11px/1.4 system-ui,sans-serif;text-shadow:0 1px 3px #000}
#t3d-root .t3d-top .lbl{font-size:10px;letter-spacing:1.5px;color:#f0c45c}
#t3d-root .t3d-bar{height:13px;background:rgba(24,18,52,.85);border:1px solid #6a5bb5;border-radius:7px;overflow:hidden;box-shadow:0 2px 8px #0008;margin:4px 0 2px}
#t3d-root .t3d-bar i{display:block;height:100%;width:100%;background:#69d17a;border-radius:5px;transition:width .12s}
#t3d-root .t3d-timer{font-weight:800;font-size:12px;color:#f0c45c}
#t3d-root .t3d-info{position:absolute;top:max(60px,calc(env(safe-area-inset-top) + 52px));left:max(10px,env(safe-area-inset-left));font:600 11px/1.5 system-ui,sans-serif;color:#cfc6ee;text-shadow:0 1px 3px #000;max-width:min(46vw,300px)}
#t3d-root .t3d-info b{color:#f0c45c}
#t3d-root .t3d-info .p{color:#9d92c8;font-weight:500}
#t3d-root .t3d-skills{position:absolute;right:max(12px,env(safe-area-inset-right));bottom:max(14px,env(safe-area-inset-bottom));display:flex;gap:8px;align-items:flex-end}
#t3d-root .t3d-btn{position:relative;width:58px;height:58px;border-radius:50%;background:rgba(27,20,56,.82);border:2px solid #8f7be0;color:#f3ecff;cursor:pointer;display:flex;align-items:center;justify-content:center;text-align:center;padding:5px;touch-action:none;box-shadow:0 4px 12px #0008,inset 0 1px 0 #ffffff1c;-webkit-tap-highlight-color:transparent}
#t3d-root .t3d-btn.main{width:66px;height:66px;border-color:#f0c45c;background:rgba(44,33,72,.85)}
#t3d-root .t3d-btn.ult{border-color:#ff8ad8;background:rgba(58,31,69,.85);color:#ffc4f0}
#t3d-root .t3d-btn .k{position:absolute;top:-7px;left:50%;transform:translateX(-50%);background:#0f0b20;border:1px solid #6a5bb5;border-radius:6px;font:800 9px system-ui,sans-serif;padding:0 5px;color:#f0c45c;line-height:14px}
#t3d-root .t3d-btn .nm{font:600 8.5px/1.1 system-ui,sans-serif;max-width:54px}
#t3d-root .t3d-btn .cd{position:absolute;inset:0;border-radius:50%;display:none;align-items:center;justify-content:center;font:800 15px system-ui,sans-serif;color:#ffe28a;background:conic-gradient(rgba(7,5,18,.72) calc(var(--f,0) * 360deg), transparent 0)}
#t3d-root .t3d-btn.on-cd .cd{display:flex}
#t3d-root .t3d-btn.on-cd .nm{opacity:.25}
#t3d-root .t3d-items{position:absolute;right:max(12px,env(safe-area-inset-right));top:max(56px,calc(env(safe-area-inset-top) + 46px));display:flex;gap:8px}
#t3d-root .t3d-item{position:relative;width:44px;height:44px;border-radius:50%;background:rgba(20,34,52,.82);border:2px solid #5fd6ff;color:#bfefff;font-size:17px;display:flex;align-items:center;justify-content:center;cursor:pointer;touch-action:none;box-shadow:0 3px 10px #0008;-webkit-tap-highlight-color:transparent}
#t3d-root .t3d-item .k{position:absolute;bottom:-15px;left:50%;transform:translateX(-50%);font:800 9px system-ui,sans-serif;color:#f0c45c;text-shadow:0 1px 2px #000}
#t3d-root .t3d-item .cd{position:absolute;inset:0;border-radius:50%;display:none;align-items:center;justify-content:center;font:800 13px system-ui,sans-serif;color:#ffe28a;background:conic-gradient(rgba(7,5,18,.72) calc(var(--f,0) * 360deg), transparent 0)}
#t3d-root .t3d-item.on-cd .cd{display:flex}
#t3d-root .t3d-item.on-cd{font-size:0}
#t3d-root .t3d-hint{position:absolute;bottom:max(8px,env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);font:500 10px/1.4 system-ui,sans-serif;color:#bfb6e0cc;text-shadow:0 1px 2px #000;text-align:center;max-width:56vw;pointer-events:none}
#t3d-root .t3d-joy{position:absolute;width:96px;height:96px;border-radius:50%;border:2px solid rgba(154,136,232,.7);background:rgba(27,20,56,.35);display:none;pointer-events:none;transform:translate(-50%,-50%);box-shadow:0 0 14px #0006 inset}
#t3d-root .t3d-joy i{position:absolute;left:50%;top:50%;width:40px;height:40px;margin:-20px 0 0 -20px;border-radius:50%;background:rgba(240,196,92,.8);box-shadow:0 0 12px #f0c45c88}
#t3d-root .t3d-dmg{position:absolute;font:800 17px system-ui,sans-serif;color:#ffe28a;text-shadow:0 2px 0 #3a1f1f,0 0 8px #000;pointer-events:none;white-space:nowrap;transform:translate(-50%,-50%);will-change:left,top}
#t3d-root .t3d-dmg.ult{font-size:23px;color:#ff9de2}
#t3d-root .t3d-dmg.soft{font-weight:700;font-size:14px}
`;
  host.appendChild(style);

  /* ---------- Dựng cảnh 3D ---------- */

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(theme.bg);
  scene.fog = new THREE.Fog(theme.bg, 30, 64);

  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 140);
  camera.position.set(0, 17, 15);
  camera.lookAt(0, 1, -1);
  camera.updateMatrixWorld();
  const camE = camera.matrixWorld.elements;
  const camRight = new THREE.Vector3(camE[0], camE[1], camE[2]);
  const camUp = new THREE.Vector3(camE[4], camE[5], camE[6]);

  scene.add(new THREE.HemisphereLight(0xbfd0ff, 0x33284a, 1.15));
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.2);
  sun.position.set(10, 20, 12);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -24;
  sun.shadow.camera.right = 24;
  sun.shadow.camera.top = 24;
  sun.shadow.camera.bottom = -24;
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  // Sàn đấu
  const groundCanvas = document.createElement('canvas');
  groundCanvas.width = 128;
  groundCanvas.height = 128;
  const gg = groundCanvas.getContext('2d');
  if (gg) {
    gg.fillStyle = hexCss(theme.floor[0]);
    gg.fillRect(0, 0, 128, 128);
    gg.fillStyle = hexCss(theme.floor[1]);
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        if ((i + j) % 2 === 0) gg.fillRect(i * 64, j * 64, 64, 64);
      }
    }
    gg.strokeStyle = 'rgba(255,255,255,0.07)';
    gg.lineWidth = 2;
    for (let k = 0; k <= 128; k += 64) {
      gg.beginPath();
      gg.moveTo(k, 0);
      gg.lineTo(k, 128);
      gg.stroke();
      gg.beginPath();
      gg.moveTo(0, k);
      gg.lineTo(128, k);
      gg.stroke();
    }
    gg.fillStyle = hexCss(glow);
    gg.globalAlpha = 0.16;
    for (let i = 0; i < 10; i++) {
      gg.beginPath();
      gg.arc(Math.random() * 128, Math.random() * 128, 2 + Math.random() * 3, 0, Math.PI * 2);
      gg.fill();
    }
  }
  const groundTex = new THREE.CanvasTexture(groundCanvas);
  groundTex.wrapS = THREE.RepeatWrapping;
  groundTex.wrapT = THREE.RepeatWrapping;
  groundTex.repeat.set(5, 3);
  groundTex.colorSpace = THREE.SRGBColorSpace;
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(MAP_W * S, MAP_H * S),
    new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.95 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  // Vòng rune giữa sân
  const runeMat = new THREE.MeshBasicMaterial({
    color: glow,
    transparent: true,
    opacity: 0.38,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const rune = new THREE.Mesh(new THREE.RingGeometry(2.4, 2.9, 48), runeMat);
  rune.rotation.x = -Math.PI / 2;
  rune.position.set(wx(320), 0.02, wz(180));
  scene.add(rune);
  const rune2 = new THREE.Mesh(new THREE.RingGeometry(1.4, 1.5, 48), runeMat.clone());
  rune2.rotation.x = -Math.PI / 2;
  rune2.position.set(wx(320), 0.025, wz(180));
  scene.add(rune2);

  // Tường thấp quanh sân
  const wallMat = new THREE.MeshStandardMaterial({ color: theme.wall, roughness: 0.85 });
  const wallTrimMat = new THREE.MeshBasicMaterial({ color: glow, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending });
  const halfW = (MAP_W * S) / 2;
  const halfH = (MAP_H * S) / 2;
  const walls: [number, number, number, number, number][] = [
    [MAP_W * S + 0.8, 0.5, 1.1, 0, -halfH - 0.25],
    [MAP_W * S + 0.8, 0.5, 1.1, 0, halfH + 0.25],
    [0.5, 0.5, MAP_H * S + 0.8, -halfW - 0.25, 0],
    [0.5, 0.5, MAP_H * S + 0.8, halfW + 0.25, 0],
  ];
  for (const [w, h, d, x, z] of walls) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h * 2, d), wallMat);
    m.position.set(x, h, z);
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(w * 0.98, 0.06, d * 0.98), wallTrimMat);
    trim.position.set(x, h * 2 + 0.03, z);
    scene.add(trim);
  }

  // Bốn cột lửa ở góc (giống bản 2D)
  const pillarLights: THREE.PointLight[] = [];
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x3b3360, roughness: 0.8 });
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xffb04a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  const corners: [number, number][] = [
    [46, 74],
    [594, 74],
    [46, 322],
    [594, 322],
  ];
  for (const [mx, my] of corners) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.55, 3.4, 10), pillarMat);
    col.position.set(wx(mx), 1.7, wz(my));
    col.castShadow = true;
    col.receiveShadow = true;
    scene.add(col);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.42, 0.32, 10), pillarMat);
    bowl.position.set(wx(mx), 3.5, wz(my));
    scene.add(bowl);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.9, 8), flameMat);
    flame.position.set(wx(mx), 4.1, wz(my));
    scene.add(flame);
    const light = new THREE.PointLight(0xffa040, 9, 14, 2);
    light.position.set(wx(mx), 4.4, wz(my));
    scene.add(light);
    pillarLights.push(light);
  }

  // Vật cản + bụi cỏ theo bản đồ
  const obstacleGroup = new THREE.Group();
  scene.add(obstacleGroup);
  const propMats = {
    trunk: new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.9 }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x2f7a45, roughness: 0.85 }),
    rock: new THREE.MeshStandardMaterial({ color: 0x5d6488, roughness: 0.95, flatShading: true }),
    crystal: new THREE.MeshStandardMaterial({ color: glow, roughness: 0.25, metalness: 0.3, emissive: glow, emissiveIntensity: 0.7, flatShading: true }),
    wood: new THREE.MeshStandardMaterial({ color: 0x6e4728, roughness: 0.9 }),
    stone: new THREE.MeshStandardMaterial({ color: theme.wall, roughness: 0.85 }),
    lava: new THREE.MeshStandardMaterial({ color: 0x5a2418, roughness: 0.8, emissive: glow, emissiveIntensity: 0.55 }),
  };
  for (const ob of obstacles) {
    if (ob.kind === 'wall') {
      const h = ob.tone === 'lava' ? 1.0 : 1.5;
      const mat = ob.tone === 'wood' ? propMats.wood : ob.tone === 'lava' ? propMats.lava : propMats.stone;
      const m = new THREE.Mesh(new THREE.BoxGeometry(ob.w * S, h, ob.h * S), mat);
      m.position.set(wx(ob.x), h / 2, wz(ob.y));
      m.castShadow = true;
      m.receiveShadow = true;
      obstacleGroup.add(m);
      continue;
    }
    const g = new THREE.Group();
    g.position.set(wx(ob.x), 0, wz(ob.y));
    const r = ob.r * S;
    if (ob.kind === 'tree') {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.16, r * 0.22, 1.5, 8), propMats.trunk);
      trunk.position.y = 0.75;
      trunk.castShadow = true;
      const c1 = new THREE.Mesh(new THREE.ConeGeometry(r * 0.95, r * 1.8, 9), propMats.leaf);
      c1.position.y = 1.5 + r * 0.9;
      c1.castShadow = true;
      const c2 = new THREE.Mesh(new THREE.ConeGeometry(r * 0.7, r * 1.4, 9), propMats.leaf);
      c2.position.y = 1.5 + r * 1.75;
      c2.castShadow = true;
      g.add(trunk, c1, c2);
    } else if (ob.kind === 'rock') {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(r * 0.95), propMats.rock);
      rock.position.y = r * 0.55;
      rock.scale.y = 0.78;
      rock.rotation.y = ob.x * 0.07;
      rock.castShadow = true;
      rock.receiveShadow = true;
      g.add(rock);
    } else {
      const cr = new THREE.Mesh(new THREE.OctahedronGeometry(r * 0.72), propMats.crystal);
      cr.position.y = r * 0.9;
      cr.scale.y = 1.7;
      cr.rotation.y = ob.y * 0.05;
      cr.castShadow = true;
      g.add(cr);
    }
    obstacleGroup.add(g);
  }
  for (const b of map.bushes) {
    const q = new THREE.Group();
    q.position.set(wx(b.x), 0, wz(b.y));
    const br = b.r * S;
    const bushMat = new THREE.MeshStandardMaterial({ color: 0x2f8a4a, roughness: 0.9, transparent: true, opacity: 0.72 });
    const blobs: [number, number, number, number][] = [
      [0, br * 0.42, 0, br * 0.62],
      [-br * 0.45, br * 0.32, br * 0.2, br * 0.42],
      [br * 0.42, br * 0.34, -br * 0.15, br * 0.45],
    ];
    for (const [bx, by, bz, brr] of blobs) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(brr, 10, 8), bushMat);
      s.position.set(bx, by, bz);
      s.scale.y = 0.8;
      s.castShadow = true;
      s.receiveShadow = true;
      q.add(s);
    }
    obstacleGroup.add(q);
  }

  // Thời tiết (hạt bay) theo bản đồ
  let weatherUpdate: ((dt: number) => void) | null = null;
  if (theme.weather !== 'none') {
    const count = 130;
    const pos = new Float32Array(count * 3);
    const vel: number[] = [];
    const posX = () => (Math.random() - 0.5) * (MAP_W * S);
    const posZ = () => (Math.random() - 0.5) * (MAP_H * S);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = posX();
      pos[i * 3 + 2] = posZ();
      if (theme.weather === 'embers') {
        pos[i * 3 + 1] = Math.random() * 3;
        vel.push((Math.random() - 0.5) * 0.6, 1.4 + Math.random() * 1.6, (Math.random() - 0.5) * 0.6);
      } else if (theme.weather === 'snow') {
        pos[i * 3 + 1] = 2 + Math.random() * 9;
        vel.push((Math.random() - 0.5) * 0.7, -(0.9 + Math.random() * 0.8), (Math.random() - 0.5) * 0.4);
      } else if (theme.weather === 'leaves') {
        pos[i * 3 + 1] = 2 + Math.random() * 7;
        vel.push(1.1 + Math.random() * 1.2, -(0.5 + Math.random() * 0.5), (Math.random() - 0.5) * 0.6);
      } else {
        pos[i * 3 + 1] = 0.4 + Math.random() * 4;
        vel.push((Math.random() - 0.5) * 0.5, 0.15 + Math.random() * 0.25, (Math.random() - 0.5) * 0.5);
      }
    }
    const wGeo = new THREE.BufferGeometry();
    wGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const wColor = theme.weather === 'embers' ? 0xff9a4a : theme.weather === 'snow' ? 0xe8f8ff : theme.weather === 'leaves' ? 0x9fe08a : 0xffe9b0;
    const wMat = new THREE.PointsMaterial({
      color: wColor,
      size: theme.weather === 'snow' ? 0.16 : 0.13,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: theme.weather === 'embers' ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const wPts = new THREE.Points(wGeo, wMat);
    scene.add(wPts);
    weatherUpdate = (dt: number) => {
      const arr = wGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < count; i++) {
        let y = arr.getY(i) + vel[i * 3 + 1] * dt;
        let x = arr.getX(i) + vel[i * 3] * dt;
        let z = arr.getZ(i) + vel[i * 3 + 2] * dt;
        if (y > 10 || y < 0.05) {
          y = theme.weather === 'embers' ? 0.1 : 8 + Math.random() * 2;
          x = posX();
          z = posZ();
        }
        if (Math.abs(x) > halfW) x = -Math.sign(x) * halfW;
        if (Math.abs(z) > halfH) z = -Math.sign(z) * halfH;
        arr.setXYZ(i, x, y, z);
      }
      arr.needsUpdate = true;
    };
  }

  /* ---------- Nhân vật 3D ---------- */

  // Người chơi
  const heroMats: THREE.MeshStandardMaterial[] = [];
  function mkMat(color: number, rough: number, metal = 0.05): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
    heroMats.push(m);
    return m;
  }
  const hero = new THREE.Group();
  {
    const shirt = mkMat(heroColor, 0.65);
    const shirtDark = mkMat(0x000000, 0.65, 0);
    shirtDark.color.setHex(heroColor).multiplyScalar(0.72);
    const skin = mkMat(0xf0c9a0, 0.85);
    const pants = mkMat(0x2a2038, 0.85);
    const boot = mkMat(0x1b1428, 0.8);
    const belt = mkMat(0xf0c45c, 0.5, 0.4);
    const dark = mkMat(0x1b1630, 0.6);

    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.56, 6, 14), shirt);
    torso.position.y = 1.08;
    torso.castShadow = true;
    hero.add(torso);

    const hips = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.26, 0.22, 12), pants);
    hips.position.y = 0.68;
    hips.castShadow = true;
    hero.add(hips);

    const beltM = new THREE.Mesh(new THREE.CylinderGeometry(0.315, 0.315, 0.1, 12), belt);
    beltM.position.y = 0.8;
    hero.add(beltM);

    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.32, 4, 10), pants);
      leg.position.set(side * 0.17, 0.32, 0);
      leg.castShadow = true;
      hero.add(leg);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.3), boot);
      foot.position.set(side * 0.17, 0.06, 0.04);
      foot.castShadow = true;
      hero.add(foot);
      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), shirtDark);
      shoulder.position.set(side * 0.42, 1.38, 0);
      shoulder.castShadow = true;
      hero.add(shoulder);
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.34, 4, 10), shirt);
      arm.position.set(side * 0.47, 1.06, 0.08);
      arm.rotation.z = side * 0.32;
      arm.rotation.x = -0.3;
      arm.castShadow = true;
      hero.add(arm);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), skin);
      hand.position.set(side * 0.52, 0.84, 0.22);
      hero.add(hand);
    }

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.29, 14, 12), skin);
    head.position.y = 1.85;
    head.castShadow = true;
    hero.add(head);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.31, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), mkMat(0x2f2030, 0.85));
    hair.position.y = 1.9;
    hair.castShadow = true;
    hero.add(hair);
    const headband = new THREE.Mesh(new THREE.TorusGeometry(0.285, 0.035, 8, 20), belt);
    headband.position.y = 1.86;
    headband.rotation.x = Math.PI / 2;
    hero.add(headband);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), dark);
      eye.position.set(side * 0.1, 1.87, 0.265);
      hero.add(eye);
    }
    const cape = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.85), mkMat(0x000000, 0.85, 0));
    const capeMat = heroMats[heroMats.length - 1];
    capeMat.color.setHex(heroColor).multiplyScalar(0.55);
    capeMat.side = THREE.DoubleSide;
    cape.position.set(0, 1.15, -0.32);
    cape.rotation.x = 0.12;
    cape.castShadow = true;
    hero.add(cape);
  }
  scene.add(hero);

  // Vũ khí tự vẽ (sprite luôn nhìn về camera, quay quanh điểm cầm)
  const wCanvas = makeWeaponCanvas(weapon.canvas, weapon.color, kind);
  const wTex = new THREE.CanvasTexture(wCanvas);
  wTex.colorSpace = THREE.SRGBColorSpace;
  wTex.magFilter = THREE.NearestFilter;
  wTex.minFilter = THREE.NearestFilter;
  const wMat = new THREE.SpriteMaterial({ map: wTex, transparent: true, alphaTest: 0.06, depthWrite: false });
  const wSprite = new THREE.Sprite(wMat);
  wSprite.renderOrder = 3;
  const targetLen = Math.max(12, stats.range - 6);
  const wScale2D = clamp(targetLen / Math.max(1, weapon.lengthPx), 0.18, 2.6);
  const wSize = 128 * wScale2D * S;
  wSprite.scale.set(wSize, wSize, 1);
  scene.add(wSprite);

  // Hình nộm
  const dummyMats: THREE.MeshStandardMaterial[] = [];
  const dummyGroup = new THREE.Group();
  {
    const wood = new THREE.MeshStandardMaterial({ color: 0x8a5f3a, roughness: 0.9 });
    const woodL = new THREE.MeshStandardMaterial({ color: 0xc9a46e, roughness: 0.85 });
    const red = new THREE.MeshStandardMaterial({ color: 0xd6453c, roughness: 0.75 });
    const cream = new THREE.MeshStandardMaterial({ color: 0xf3ead8, roughness: 0.8 });
    const base = new THREE.MeshStandardMaterial({ color: 0x3a3050, roughness: 0.85 });
    dummyMats.push(wood, woodL, red, cream);

    const b0 = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.56, 0.22, 12), base);
    b0.position.y = 0.11;
    b0.castShadow = true;
    b0.receiveShadow = true;
    dummyGroup.add(b0);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 1.6, 10), wood);
    post.position.y = 1.0;
    post.castShadow = true;
    dummyGroup.add(post);
    const arms = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.17, 0.17), woodL);
    arms.position.y = 1.6;
    arms.castShadow = true;
    dummyGroup.add(arms);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.33, 14, 12), woodL);
    head.position.y = 2.12;
    head.castShadow = true;
    dummyGroup.add(head);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.3, 10), red);
    band.position.y = 1.32;
    dummyGroup.add(band);
    const target = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.05, 14), cream);
    target.rotation.x = Math.PI / 2;
    target.position.set(0, 1.36, 0.18);
    dummyGroup.add(target);
    const bull = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.06, 12), red);
    bull.rotation.x = Math.PI / 2;
    bull.position.set(0, 1.36, 0.2);
    dummyGroup.add(bull);
  }
  dummyGroup.position.set(wx(DUMMY_START.x), 0, wz(DUMMY_START.y));
  scene.add(dummyGroup);

  // Mèo nhỏ đi theo (trang trí) — giống bản 2D
  const pet = new THREE.Group();
  {
    const orange = new THREE.MeshStandardMaterial({ color: 0xf0a53c, roughness: 0.8 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a1a33, roughness: 0.8 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), orange);
    body.scale.set(1.3, 0.9, 1);
    body.position.y = 0.24;
    body.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), orange);
    head.position.set(0, 0.46, 0.16);
    head.castShadow = true;
    const earGeo = new THREE.ConeGeometry(0.06, 0.14, 4);
    const earL = new THREE.Mesh(earGeo, orange);
    earL.position.set(-0.09, 0.62, 0.16);
    const earR = new THREE.Mesh(earGeo, orange);
    earR.position.set(0.09, 0.62, 0.16);
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.02, 0.32, 6), orange);
    tail.position.set(0, 0.38, -0.24);
    tail.rotation.x = -0.95;
    const eyeGeo = new THREE.SphereGeometry(0.022, 6, 6);
    const eyeL = new THREE.Mesh(eyeGeo, dark);
    eyeL.position.set(-0.06, 0.48, 0.3);
    const eyeR = new THREE.Mesh(eyeGeo, dark);
    eyeR.position.set(0.06, 0.48, 0.3);
    pet.add(body, head, earL, earR, tail, eyeL, eyeR);
  }
  pet.position.set(wx(PLAYER_START.x - 18), 0, wz(PLAYER_START.y + 8));
  scene.add(pet);

  /* ---------- Giao diện ---------- */

  const hud = document.createElement('div');
  hud.className = 't3d-hud';
  hud.innerHTML =
    '<div class="t3d-top">' +
    '<div class="lbl">HÌNH NỘM</div>' +
    '<div class="t3d-bar"><i id="t3d-hp"></i></div>' +
    '<div class="t3d-timer" id="t3d-timer">0.0s</div>' +
    '</div>' +
    `<div class="t3d-info"><b>${info.icon} ${info.name.toUpperCase()} · Lv.${level}</b><br>` +
    `Tầm ${Math.round(stats.range)} · Hồi ${stats.cooldown.toFixed(2)}s · ST ${Math.round(stats.damage)} · Chạy ${Math.round(moveSpeed(stats, kind))}<br>` +
    `<span class="p">${info.passive}</span></div>` +
    '<div class="t3d-items" id="t3d-items"></div>' +
    '<div class="t3d-skills" id="t3d-skills"></div>' +
    '<div class="t3d-hint" id="t3d-hint"></div>' +
    '<div class="t3d-joy" id="t3d-joy"><i></i></div>' +
    '<div class="overlay hidden" id="t3d-result">' +
    '<div class="result-card">' +
    '<h2 id="t3d-result-title">Hạ hình nộm!</h2>' +
    '<p id="t3d-result-line"></p>' +
    '<p id="t3d-result-reward" class="result-reward"></p>' +
    '<div class="row">' +
    '<button id="t3d-again" class="btn primary">Đấu lại</button>' +
    '<button id="t3d-back" class="btn">Về sảnh</button>' +
    '</div></div></div>';
  host.appendChild(hud);

  const elHp = hud.querySelector<HTMLElement>('#t3d-hp')!;
  const elTimer = hud.querySelector<HTMLElement>('#t3d-timer')!;
  const elHint = hud.querySelector<HTMLElement>('#t3d-hint')!;
  const elSkills = hud.querySelector<HTMLElement>('#t3d-skills')!;
  const elItems = hud.querySelector<HTMLElement>('#t3d-items')!;
  const elJoy = hud.querySelector<HTMLElement>('#t3d-joy')!;
  const elJoyKnob = elJoy.firstElementChild as HTMLElement;
  const elResult = hud.querySelector<HTMLElement>('#t3d-result')!;
  const elResultLine = hud.querySelector<HTMLElement>('#t3d-result-line')!;
  const elResultReward = hud.querySelector<HTMLElement>('#t3d-result-reward')!;
  elHint.textContent = coarse
    ? 'Chạm nửa trái để đi · nút phải để ra chiêu'
    : 'WASD đi · chuột nhắm · chuột trái / Space / J: đòn thường · K L U chiêu · Z X C đạo cụ';

  interface SkillBtn {
    el: HTMLButtonElement;
    cd: HTMLElement;
  }
  const skillBtns: SkillBtn[] = kit.map((def, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 't3d-btn' + (i === 0 ? ' main' : '') + (def.ult ? ' ult' : '');
    b.innerHTML = `<span class="k">${def.key1}</span><span class="nm">${def.name}</span><span class="cd"></span>`;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      castSkill(i);
    });
    elSkills.appendChild(b);
    return { el: b, cd: b.querySelector<HTMLElement>('.cd')! };
  });

  interface ItemBtn {
    el: HTMLButtonElement;
    cd: HTMLElement;
  }
  const itemBtns: ItemBtn[] = ITEM_IDS.map((id, i) => {
    const inf = ITEM_INFO[id];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 't3d-item';
    b.innerHTML = `<span>${inf.icon}</span><span class="k">${inf.key}</span><span class="cd"></span>`;
    b.title = inf.fullName;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      castItem(i);
    });
    elItems.appendChild(b);
    return { el: b, cd: b.querySelector<HTMLElement>('.cd')! };
  });

  const closeBtn = document.createElement('button');
  closeBtn.textContent = '✕';
  closeBtn.className = 'btn small';
  closeBtn.style.cssText =
    'position:absolute;top:max(8px, env(safe-area-inset-top));left:max(8px, env(safe-area-inset-left));min-width:40px;min-height:40px;z-index:5';
  closeBtn.addEventListener('click', () => close3D());
  host.appendChild(closeBtn);

  /* ---------- Trạng thái trận ---------- */

  const player = { x: PLAYER_START.x, y: PLAYER_START.y, aim: 0, invuln: 0, hidden: 0, slow: 0 };
  const dummy = {
    x: DUMMY_START.x,
    y: DUMMY_START.y,
    hp: DUMMY_HP,
    maxHp: DUMMY_HP,
    vx: 0,
    vy: 0,
    alive: true,
    flash: 0,
    wobble: 0,
  };
  const cds = [0, 0, 0, 0];
  const itemCds: Record<ItemId, number> = { dodge: 0, hide: 0, potion: 0 };
  const petPos = { x: PLAYER_START.x - 18, y: PLAYER_START.y + 8 };
  let elapsed = 0;
  let hits = 0;
  let totalDamage = 0;
  let ended = false;
  let dummyFall = 0;
  let rewardGiven = false;
  let resultTimer = 0;
  let swing: { t: number; dur: number; base: number; anim: WeaponAnim } | null = null;
  let lunge = { t: 0, dur: 0.12 };
  let spin = { t: 0, base: 0 };
  interface DashState {
    t: number;
    dur: number;
    dirX: number;
    dirY: number;
    speed: number;
    dmg: number;
    kb: number;
    halfWidth: number;
    hit: boolean;
    ult: boolean;
  }
  let dash: DashState = { t: 0, dur: 0, dirX: 1, dirY: 0, speed: 0, dmg: 0, kb: 0, halfWidth: 0, hit: true, ult: false };
  interface Arrow3D {
    x: number;
    y: number;
    dx: number;
    dy: number;
    speed: number;
    remain: number;
    dmg: number;
    kb: number;
    halfWidth: number;
    pierce: boolean;
    ult: boolean;
    mesh: THREE.Object3D;
    dead: boolean;
  }
  let arrows: Arrow3D[] = [];
  interface Rain3D {
    x: number;
    y: number;
    radius: number;
    dmg: number;
    kb: number;
    ult: boolean;
    at: number;
    mesh: THREE.Mesh;
  }
  let rains: Rain3D[] = [];

  /* ---------- Hiệu ứng tạm ---------- */

  interface FxItem {
    obj: THREE.Object3D;
    t: number;
    dur: number;
    tick: (f: FxItem, dt: number) => void;
  }
  const fxList: FxItem[] = [];
  function addFx(obj: THREE.Object3D, dur: number, tick: (f: FxItem, dt: number) => void): void {
    scene.add(obj);
    fxList.push({ obj, t: 0, dur, tick });
  }

  function spawnSparks(x: number, y: number, z: number, color: number, count: number): void {
    const pos = new Float32Array(count * 3);
    const vel: number[] = [];
    for (let i = 0; i < count; i++) {
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;
      const a = Math.random() * Math.PI * 2;
      const sp = 1.5 + Math.random() * 3.5;
      vel.push(Math.cos(a) * sp, 2 + Math.random() * 4, Math.sin(a) * sp);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color,
      size: 0.18,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const pts = new THREE.Points(geo, mat);
    addFx(pts, 0.42, (f, dt) => {
      const arr = geo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < count; i++) {
        vel[i * 3 + 1] -= 15 * dt;
        arr.setXYZ(
          i,
          arr.getX(i) + vel[i * 3] * dt,
          Math.max(0.05, arr.getY(i) + vel[i * 3 + 1] * dt),
          arr.getZ(i) + vel[i * 3 + 2] * dt,
        );
      }
      arr.needsUpdate = true;
      mat.opacity = Math.max(0, 1 - f.t / f.dur);
    });
  }

  const fxColor = () => new THREE.Color(weapon.color);

  function fxSlash3D(angle: number, reachPx: number, ult: boolean): void {
    const r = Math.max(0.9, reachPx * S);
    const half = ult ? 1.35 : clamp(0.5 + reachPx * 0.012, 0.6, 1.15);
    const geo = new THREE.RingGeometry(r * 0.32, r, 24, 1, -angle - half, half * 2);
    const mat = new THREE.MeshBasicMaterial({
      color: fxColor(),
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(wx(player.x), 1.05, wz(player.y));
    addFx(m, ult ? 0.3 : 0.2, (f) => {
      const p = f.t / f.dur;
      mat.opacity = (1 - p) * 0.85;
      const s = 0.85 + p * 0.35;
      m.scale.set(s, s, 1);
    });
  }

  function fxThrust3D(angle: number, reachPx: number, halfWidth: number, ult: boolean): void {
    const len = Math.max(1, reachPx * S);
    const wid = Math.max(0.4, halfWidth * 2 * S * 1.6);
    const group = new THREE.Group();
    group.position.set(wx(player.x), 1.05, wz(player.y));
    group.rotation.y = -angle;
    const mat = new THREE.MeshBasicMaterial({
      color: fxColor(),
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, wid), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.x = len / 2;
    group.add(m);
    addFx(group, ult ? 0.26 : 0.16, (f) => {
      const p = f.t / f.dur;
      mat.opacity = (1 - p) * 0.85;
      m.scale.x = 0.6 + p * 0.6;
    });
  }

  function fxRing(centerMapX: number, centerMapY: number, radiusPx: number, ult: boolean, fromRain = false): void {
    const r = Math.max(0.6, radiusPx * S);
    const mat = new THREE.MeshBasicMaterial({
      color: fromRain ? 0xffe28a : fxColor(),
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const m = new THREE.Mesh(new THREE.RingGeometry(r * 0.82, r, 44), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(wx(centerMapX), 0.08, wz(centerMapY));
    addFx(m, ult || fromRain ? 0.4 : 0.32, (f) => {
      const p = f.t / f.dur;
      mat.opacity = (1 - p) * 0.85;
      const s = 0.55 + p * 0.65;
      m.scale.set(s, s, 1);
    });
  }

  function spawnDrop(centerMapX: number, centerMapY: number, mage: boolean): void {
    const mat = new THREE.MeshBasicMaterial({
      color: mage ? 0xff8a3c : 0xffe28a,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const geo = mage ? new THREE.SphereGeometry(0.3, 10, 8) : new THREE.CylinderGeometry(0.05, 0.02, 1.3, 6);
    if (!mage) geo.rotateX(0.25);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(wx(centerMapX), 7.5, wz(centerMapY));
    addFx(m, 0.3, (f, dt) => {
      m.position.y -= 26 * dt;
      if (m.position.y < 0.2) m.position.y = 0.2;
      mat.opacity = Math.max(0, 1 - f.t / f.dur);
    });
  }

  function makeShotMesh(angle: number, ult: boolean): THREE.Object3D {
    const g = new THREE.Group();
    g.rotation.y = -angle;
    const col = weapon.color;
    if (kind === 'mage') {
      const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
      const core = new THREE.Mesh(new THREE.SphereGeometry(ult ? 0.32 : 0.22, 10, 8), mat);
      const glowM = new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false });
      const glowS = new THREE.Mesh(new THREE.SphereGeometry(ult ? 0.52 : 0.38, 10, 8), glowM);
      g.add(core, glowS);
    } else {
      const mat = new THREE.MeshBasicMaterial({ color: ult ? 0xffd76a : 0xffe28a });
      const arrow = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, ult ? 1.5 : 1.05, 6), mat);
      arrow.rotation.z = Math.PI / 2;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.34, 6), mat);
      tip.rotation.z = -Math.PI / 2;
      tip.position.x = ult ? 0.9 : 0.68;
      g.add(arrow, tip);
      if (ult) {
        const glow = new THREE.Mesh(
          new THREE.SphereGeometry(0.22, 8, 8),
          new THREE.MeshBasicMaterial({ color: 0xffd76a, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        g.add(glow);
      }
    }
    return g;
  }

  function makeRainMarker(tx: number, ty: number, radiusPx: number): THREE.Mesh {
    const r = Math.max(0.6, radiusPx * S);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffe28a,
      transparent: true,
      opacity: 0.6,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const m = new THREE.Mesh(new THREE.RingGeometry(r * 0.9, r, 40), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(wx(tx), 0.06, wz(ty));
    return m;
  }

  // Số sát thương / chữ nổi trên màn hình
  interface Floater {
    el: HTMLDivElement;
    x: number;
    y: number;
    z: number;
    t: number;
    dur: number;
  }
  const floaters: Floater[] = [];
  function spawnFloater(text: string, mapX: number, mapY: number, cls = ''): void {
    const el = document.createElement('div');
    el.className = `t3d-dmg${cls ? ` ${cls}` : ''}`;
    el.textContent = text;
    host.appendChild(el);
    floaters.push({ el, x: wx(mapX), y: 2.35, z: wz(mapY), t: 0, dur: 0.72 });
  }

  /* ---------- Luật chơi (giống ArenaScene bản 2D) ---------- */

  function scaledDamage(base: number): number {
    const dist = Math.hypot(dummy.x - player.x, dummy.y - player.y);
    return modifyDamage(kind, 'axe', base * levelDmgMul(level), dist);
  }

  function hitCone(angle: number, reach: number, halfWidth: number): boolean {
    if (!dummy.alive) return false;
    const dx = dummy.x - player.x;
    const dy = dummy.y - (player.y - 6);
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const fwd = dx * c + dy * s;
    const lat = Math.abs(-dx * s + dy * c);
    return fwd >= -6 && fwd <= reach + BODY_RADIUS && lat <= halfWidth + BODY_RADIUS;
  }

  let shakeT = 0;
  let shakeMag = 0;
  function shake(dur: number, mag: number): void {
    shakeT = Math.max(shakeT, dur);
    shakeMag = Math.max(shakeMag, mag);
  }

  function hitDummy(dmg: number, angle: number, kb: number, ult = false): void {
    if (!dummy.alive || ended) return;
    if (ult || kind === 'axe' || kind === 'mace') sfx('heavy');
    else sfx('hit');
    if (ult) sfx('ultHit');
    const amount = Math.max(1, Math.round(dmg));
    hits += 1;
    totalDamage += amount;
    dummy.hp = Math.max(0, dummy.hp - amount);
    dummy.flash = 0.1;
    dummy.wobble = 0.18;
    dummy.vx += Math.cos(angle) * kb;
    dummy.vy += Math.sin(angle) * kb;
    spawnSparks(wx(dummy.x), 1.35, wz(dummy.y), weapon.color, ult ? 14 : 7);
    spawnFloater(String(amount), dummy.x, dummy.y - 14, ult ? 'ult' : '');
    if (amount >= 18 || ult) shake(0.09, 0.004);
    if (dummy.hp <= 0) killDummy();
  }

  function killDummy(): void {
    sfx('boom');
    dummy.alive = false;
    ended = true;
    dummyFall = 0.0001;
    spawnSparks(wx(dummy.x), 1.4, wz(dummy.y), 0xffe28a, 22);
    shake(0.2, 0.009);
    resultTimer = window.setTimeout(() => {
      if (disposed) return;
      sfx('win');
      elResultLine.textContent = `Thời gian ${elapsed.toFixed(1)} giây · ${hits} đòn · ${totalDamage} sát thương`;
      elResultReward.textContent = '';
      elResult.classList.remove('hidden');
      if (!rewardGiven) {
        rewardGiven = true;
        opts.onWin(elResultReward);
      }
    }, 1000);
  }

  function castSfx(def: SkillDef): void {
    if (def.id === 'shot') sfx(kind === 'mage' ? 'fireball' : 'shot');
    else if (def.id === 'rain') sfx(kind === 'mage' ? 'meteor' : 'rain');
    else if (def.id === 'spin') sfx(kind === 'mage' ? 'frost' : 'spin');
    else if (def.id === 'slam') sfx('slam');
    else if (def.id === 'dash') sfx('dash');
    else if (def.id === 'thrust') sfx('thrust');
    else sfx('slash');
    if (def.ult) sfx('ult');
  }

  function castSkill(i: number): void {
    if (ended || cds[i] > 0) return;
    const s = stats;
    const def = kit[i];
    if (!def) return;
    const ult = def.ult === true;
    cds[i] = def.cd(s);
    player.hidden = 0;
    const angle = player.aim;
    const c = Math.cos(angle);
    const sn = Math.sin(angle);
    castSfx(def);

    if (def.id === 'swing' || def.id === 'thrust') {
      const reach = skillReach(kind, def, s);
      const dur = ult ? 0.26 : def.id === 'thrust' ? 0.14 : 0.15;
      if (def.id === 'swing') {
        const anim: WeaponAnim =
          kind === 'axe' || kind === 'mace' ? 'chop' : kind === 'spear' || kind === 'trident' ? 'sweep' : 'slash';
        swing = { t: dur, dur, base: angle, anim };
        fxSlash3D(angle, reach, ult);
      } else {
        const anim: WeaponAnim = kind === 'horse' ? 'ram' : 'thrust';
        swing = { t: dur, dur, base: angle, anim };
        lunge = { t: dur, dur };
        fxThrust3D(angle, reach, def.halfWidth, ult);
      }
      if (hitCone(angle, reach, def.halfWidth)) {
        hitDummy(
          scaledDamage(s.damage * def.damageMul),
          angle,
          modifyKnockback(kind, s.knockback * def.knockbackMul),
          ult,
        );
      }
      if (ult) shake(0.16, 0.01);
    } else if (def.id === 'dash') {
      const dist = def.reach(s);
      const sign = def.backward ? -1 : 1;
      const speed = dist / 0.14;
      const noHit = def.damageMul <= 0;
      dash = {
        t: 0.14,
        dur: 0.14,
        ult,
        dirX: c * sign,
        dirY: sn * sign,
        speed,
        dmg: s.damage * def.damageMul,
        kb: s.knockback * def.knockbackMul,
        halfWidth: def.halfWidth,
        hit: noHit,
      };
      if (!noHit) {
        const dur = ult ? 0.22 : 0.16;
        const anim: WeaponAnim = kind === 'horse' ? 'ram' : kind === 'axe' || kind === 'mace' ? 'chop' : 'slash';
        swing = { t: dur, dur, base: angle, anim };
        fxSlash3D(angle, Math.max(18, s.range), ult);
        if (ult) shake(0.15, 0.011);
      } else {
        spawnSparks(wx(player.x), 0.45, wz(player.y), 0xcfc6ee, 6);
      }
    } else if (def.id === 'spin' || def.id === 'slam') {
      const radius = def.radius(s);
      const dur = def.id === 'slam' ? 0.34 : 0.42;
      if (def.id === 'slam') {
        swing = { t: dur, dur, base: angle, anim: 'slam' };
        fxRing(player.x, player.y, radius, ult);
        spawnSparks(wx(player.x), 0.3, wz(player.y), weapon.color, ult ? 16 : 8);
        shake(0.17, 0.012);
      } else {
        spin = { t: dur, base: angle };
        fxRing(player.x, player.y, radius, ult);
        if (ult) shake(0.13, 0.008);
      }
      if (dummy.alive) {
        const dx = dummy.x - player.x;
        const dy = dummy.y - player.y;
        const dist = Math.hypot(dx, dy);
        if (dist <= radius + BODY_RADIUS + 4) {
          const ang = dist > 0.01 ? Math.atan2(dy, dx) : angle;
          hitDummy(
            scaledDamage(s.damage * def.damageMul),
            ang,
            modifyKnockback(kind, s.knockback * def.knockbackMul),
            ult,
          );
        }
      }
    } else if (def.id === 'shot') {
      const dist = def.reach(s);
      const speed = def.speed ?? 360;
      lunge = { t: 0.12, dur: 0.12 };
      swing = { t: 0.18, dur: 0.18, base: angle, anim: kind === 'mage' ? 'cast' : 'shoot' };
      const ox = player.x + c * 14;
      const oy = player.y + sn * 14;
      const mesh = makeShotMesh(angle, ult);
      mesh.position.set(wx(ox), 1.25, wz(oy));
      scene.add(mesh);
      if (kind === 'mage') player.slow = KIND_PASSIVE.mageSlowDur;
      arrows.push({
        x: ox,
        y: oy,
        dx: c,
        dy: sn,
        speed,
        remain: dist,
        dmg: s.damage * def.damageMul,
        kb: s.knockback * def.knockbackMul,
        halfWidth: def.halfWidth,
        pierce: def.pierce === true,
        ult,
        mesh,
        dead: false,
      });
      if (ult) shake(0.11, 0.007);
    } else if (def.id === 'rain') {
      const delay = def.delay ?? 0.45;
      const radius = def.radius(s);
      const tx = clamp(dummy.alive ? dummy.x : player.x + c * 90, BOUNDS.minX, BOUNDS.maxX);
      const ty = clamp(dummy.alive ? dummy.y : player.y + sn * 90, BOUNDS.minY, BOUNDS.maxY);
      swing = { t: 0.24, dur: 0.24, base: angle, anim: kind === 'mage' ? 'cast' : 'shoot' };
      if (kind === 'mage') player.slow = KIND_PASSIVE.mageSlowDur;
      const marker = makeRainMarker(tx, ty, radius);
      scene.add(marker);
      rains.push({ x: tx, y: ty, radius, dmg: s.damage * def.damageMul, kb: s.knockback * def.knockbackMul, ult, at: elapsed + delay, mesh: marker });
      if (ult) shake(0.1, 0.006);
    }
  }

  function castItem(i: number): void {
    if (ended) return;
    const id = ITEM_IDS[i];
    const inf = ITEM_INFO[id];
    if (!inf || itemCds[id] > 0) return;
    itemCds[id] = inf.cd;
    const px = player.x;
    const py = player.y;
    if (id === 'dodge') {
      const moving = Math.hypot(moveDir.x, moveDir.y) > 0.2;
      const ang = moving ? Math.atan2(moveDir.y, moveDir.x) : player.aim + Math.PI;
      const dur = ITEM_TUNING.dodgeDur;
      dash = {
        t: dur,
        dur,
        ult: false,
        dirX: Math.cos(ang),
        dirY: Math.sin(ang),
        speed: ITEM_TUNING.dodgeDist / dur,
        dmg: 0,
        kb: 0,
        halfWidth: 0,
        hit: true,
      };
      player.invuln = ITEM_TUNING.dodgeInvuln;
      spawnSparks(wx(px), 0.4, wz(py), 0x8fe8ff, 6);
      sfx('dodge');
    } else if (id === 'hide') {
      player.hidden = ITEM_TUNING.hideDur;
      spawnSparks(wx(px), 0.8, wz(py), 0xc9b8ff, 6);
      spawnFloater('Ẩn mình', px, py - 30, 'soft');
      sfx('hide');
    } else {
      spawnSparks(wx(px), 1.0, wz(py), 0x8ff29c, 8);
      spawnFloater(`+${Math.round(ITEM_TUNING.potionHeal * 100)}% máu`, px, py - 30, 'soft');
      sfx('potion');
    }
  }

  /* ---------- Điều khiển ---------- */

  const keys = new Set<string>();
  const moveDir = { x: 0, y: 0 };
  let usingMouse = false;
  let touchMode = coarse;
  const mouseNdc = new THREE.Vector2(0, 0);
  const raycaster = new THREE.Raycaster();
  const aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.0);
  const aimHit = new THREE.Vector3();

  const joy = { id: -1, baseX: 0, baseY: 0, x: 0, y: 0 };
  const JOY_R = 42;

  function enableJoy(e: PointerEvent): void {
    joy.id = e.pointerId;
    joy.baseX = e.clientX;
    joy.baseY = e.clientY;
    joy.x = 0;
    joy.y = 0;
    elJoy.style.display = 'block';
    elJoy.style.left = `${e.clientX}px`;
    elJoy.style.top = `${e.clientY}px`;
    elJoyKnob.style.transform = 'translate(0px, 0px)';
  }
  function updateJoy(e: PointerEvent): void {
    let dx = e.clientX - joy.baseX;
    let dy = e.clientY - joy.baseY;
    const len = Math.hypot(dx, dy);
    if (len > JOY_R) {
      dx = (dx / len) * JOY_R;
      dy = (dy / len) * JOY_R;
    }
    joy.x = dx / JOY_R;
    joy.y = dy / JOY_R;
    elJoyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  }
  function endJoy(e: PointerEvent): void {
    if (joy.id !== e.pointerId) return;
    joy.id = -1;
    joy.x = 0;
    joy.y = 0;
    elJoy.style.display = 'none';
  }

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Space') e.preventDefault();
    keys.add(e.code);
    if (e.repeat) return;
    if (e.code === 'Space' || e.code === 'KeyJ' || e.code === 'Digit1') castSkill(0);
    else if (e.code === 'KeyK' || e.code === 'Digit2') castSkill(1);
    else if (e.code === 'KeyL' || e.code === 'Digit3') castSkill(2);
    else if (e.code === 'KeyU' || e.code === 'Digit4') castSkill(3);
    else if (e.code === 'KeyZ') castItem(0);
    else if (e.code === 'KeyX') castItem(1);
    else if (e.code === 'KeyC') castItem(2);
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    keys.delete(e.code);
  };
  const onPointerMove = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') {
      if (joy.id === e.pointerId) updateJoy(e);
      return;
    }
    const r = renderer.domElement.getBoundingClientRect();
    mouseNdc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    usingMouse = true;
    touchMode = false;
  };
  const onPointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') {
      touchMode = true;
      usingMouse = false;
      if (e.clientX < window.innerWidth * 0.5) {
        enableJoy(e);
        renderer.domElement.setPointerCapture?.(e.pointerId);
      } else {
        castSkill(0);
      }
      return;
    }
    if (e.button === 0) {
      const r = renderer.domElement.getBoundingClientRect();
      mouseNdc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      usingMouse = true;
      castSkill(0);
    }
  };
  const onPointerUp = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') endJoy(e);
  };
  const onResize = (): void => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  renderer.domElement.addEventListener('pointermove', onPointerMove);
  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointerup', onPointerUp);
  renderer.domElement.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('resize', onResize);

  hud.querySelector<HTMLButtonElement>('#t3d-again')!.addEventListener('click', () => resetMatch());
  hud.querySelector<HTMLButtonElement>('#t3d-back')!.addEventListener('click', () => close3D());

  /* ---------- Vòng lặp trận ---------- */

  const clock = new THREE.Clock();
  let raf = 0;
  let disposed = false;
  const tmpV = new THREE.Vector3();

  function resetMatch(): void {
    if (resultTimer) {
      window.clearTimeout(resultTimer);
      resultTimer = 0;
    }
    player.x = PLAYER_START.x;
    player.y = PLAYER_START.y;
    player.aim = Math.atan2(DUMMY_START.y - PLAYER_START.y, DUMMY_START.x - PLAYER_START.x);
    player.invuln = 0;
    player.hidden = 0;
    player.slow = 0;
    dummy.x = DUMMY_START.x;
    dummy.y = DUMMY_START.y;
    dummy.hp = DUMMY_HP;
    dummy.vx = 0;
    dummy.vy = 0;
    dummy.alive = true;
    dummy.flash = 0;
    dummy.wobble = 0;
    cds.fill(0);
    itemCds.dodge = 0;
    itemCds.hide = 0;
    itemCds.potion = 0;
    elapsed = 0;
    hits = 0;
    totalDamage = 0;
    ended = false;
    dummyFall = 0;
    rewardGiven = false;
    swing = null;
    lunge = { t: 0, dur: 0.12 };
    spin = { t: 0, base: 0 };
    dash = { t: 0, dur: 0, dirX: 1, dirY: 0, speed: 0, dmg: 0, kb: 0, halfWidth: 0, hit: true, ult: false };
    for (const a of arrows) {
      scene.remove(a.mesh);
      disposeTree(a.mesh);
    }
    arrows = [];
    for (const r of rains) {
      scene.remove(r.mesh);
      disposeTree(r.mesh);
    }
    rains = [];
    dummyGroup.visible = true;
    dummyGroup.rotation.set(0, 0, 0);
    dummyGroup.position.set(wx(DUMMY_START.x), 0, wz(DUMMY_START.y));
    dummyGroup.scale.setScalar(1);
    petPos.x = PLAYER_START.x - 18;
    petPos.y = PLAYER_START.y + 8;
    elResult.classList.add('hidden');
    elResultReward.textContent = '';
  }

  function updateAim(): void {
    if (!usingMouse || touchMode) {
      if (dummy.alive) player.aim = Math.atan2(dummy.y - player.y, dummy.x - player.x);
      return;
    }
    camera.updateMatrixWorld();
    raycaster.setFromCamera(mouseNdc, camera);
    if (raycaster.ray.intersectPlane(aimPlane, aimHit)) {
      const mx = aimHit.x / S + MAP_W / 2;
      const my = aimHit.z / S + MAP_H / 2;
      player.aim = Math.atan2(my - (player.y - 6), mx - player.x);
    }
  }

  function updateDummy(dt: number): void {
    if (dummy.flash > 0) dummy.flash = Math.max(0, dummy.flash - dt);
    if (dummy.wobble > 0) dummy.wobble = Math.max(0, dummy.wobble - dt);
    if (dummy.alive && (Math.abs(dummy.vx) > 0.5 || Math.abs(dummy.vy) > 0.5)) {
      const kp = resolveCircle(
        clamp(dummy.x + dummy.vx * dt, DUMMY_BOUNDS.minX, DUMMY_BOUNDS.maxX),
        clamp(dummy.y + dummy.vy * dt, DUMMY_BOUNDS.minY, DUMMY_BOUNDS.maxY),
        DUMMY_RADIUS,
        obstacles,
        DUMMY_BOUNDS,
      );
      dummy.x = kp.x;
      dummy.y = kp.y;
      const decay = Math.exp(-7 * dt);
      dummy.vx *= decay;
      dummy.vy *= decay;
    } else {
      dummy.vx = 0;
      dummy.vy = 0;
    }
  }

  function updatePlayer(dt: number): void {
    if (dash.t > 0) {
      dash.t -= dt;
      const ox = player.x;
      const oy = player.y;
      const step = dash.speed * dt;
      const dp = resolveCircle(
        clamp(ox + dash.dirX * step, BOUNDS.minX, BOUNDS.maxX),
        clamp(oy + dash.dirY * step, BOUNDS.minY, BOUNDS.maxY),
        BODY_RADIUS,
        obstacles,
        BOUNDS,
      );
      player.x = dp.x;
      player.y = dp.y;
      if (dummy.alive && !dash.hit) {
        const hitDist = distToSegment(dummy.x, dummy.y - 6, ox, oy - 6, dp.x, dp.y - 6);
        if (hitDist <= dash.halfWidth + BODY_RADIUS + 4) {
          dash.hit = true;
          hitDummy(
            scaledDamage(dash.dmg),
            Math.atan2(dash.dirY, dash.dirX),
            modifyKnockback(kind, dash.kb),
            dash.ult,
          );
        }
      }
      return;
    }
    const sp =
      moveSpeed(stats, kind) *
      (player.slow > 0 ? KIND_PASSIVE.mageSlowFactor : 1) *
      (spin.t > 0 ? 0.6 : 1) *
      (player.hidden > 0 ? ITEM_TUNING.hideSpeedMul : 1);
    if (Math.abs(moveDir.x) > 0.01 || Math.abs(moveDir.y) > 0.01) {
      const mp = resolveCircle(
        clamp(player.x + moveDir.x * sp * dt, BOUNDS.minX, BOUNDS.maxX),
        clamp(player.y + moveDir.y * sp * dt, BOUNDS.minY, BOUNDS.maxY),
        BODY_RADIUS,
        obstacles,
        BOUNDS,
      );
      player.x = mp.x;
      player.y = mp.y;
    }
  }

  function updateArrows(dt: number): void {
    for (const a of arrows) {
      if (a.dead) continue;
      const step = a.speed * dt;
      const nx = a.x + a.dx * step;
      const ny = a.y + a.dy * step;
      a.remain -= step;
      if (segmentHitsObstacle(a.x, a.y, nx, ny, a.halfWidth, obstacles)) {
        scene.remove(a.mesh);
        disposeTree(a.mesh);
        a.dead = true;
        continue;
      }
      if (dummy.alive) {
        const dist = distToSegment(dummy.x, dummy.y - 8, a.x, a.y, nx, ny);
        if (dist <= a.halfWidth + BODY_RADIUS + 2) {
          hitDummy(scaledDamage(a.dmg), Math.atan2(a.dy, a.dx), modifyKnockback(kind, a.kb), a.ult);
          if (!a.pierce) {
            scene.remove(a.mesh);
            disposeTree(a.mesh);
            a.dead = true;
            continue;
          }
          a.pierce = false;
        }
      }
      a.x = nx;
      a.y = ny;
      a.mesh.position.set(wx(nx), 1.25, wz(ny));
      if (a.remain <= 0) {
        scene.remove(a.mesh);
        disposeTree(a.mesh);
        a.dead = true;
      }
    }
    arrows = arrows.filter((a) => !a.dead);
  }

  function updateRains(dt: number): void {
    for (const r of rains) {
      const mat = r.mesh.material as THREE.MeshBasicMaterial;
      if (r.at >= 0) {
        const pulse = 0.5 + 0.5 * Math.sin(elapsed * 18);
        mat.opacity = 0.35 + pulse * 0.35;
        const sc = 0.95 + pulse * 0.07;
        r.mesh.scale.set(sc, sc, 1);
        if (elapsed >= r.at) {
          r.at = -1;
          scene.remove(r.mesh);
          disposeTree(r.mesh);
          fxRing(r.x, r.y, r.radius, r.ult, true);
          spawnDrop(r.x, r.y, kind === 'mage');
          spawnSparks(wx(r.x), 0.6, wz(r.y), 0xffe28a, r.ult ? 18 : 10);
          shake(r.ult ? 0.18 : 0.1, r.ult ? 0.012 : 0.005);
          if (dummy.alive) {
            const dx = dummy.x - r.x;
            const dy = dummy.y - r.y;
            if (Math.hypot(dx, dy) <= r.radius + BODY_RADIUS) {
              const ang = Math.abs(dx) + Math.abs(dy) > 0.01 ? Math.atan2(dy, dx) : 0;
              hitDummy(scaledDamage(r.dmg), ang, modifyKnockback(kind, r.kb), r.ult);
            }
          }
        }
      }
    }
    rains = rains.filter((r) => r.at >= 0);
  }

  function update(dt: number): void {
    if (!ended) elapsed += dt;
    for (let i = 0; i < cds.length; i++) cds[i] = Math.max(0, cds[i] - dt);
    for (const id of ITEM_IDS) itemCds[id] = Math.max(0, itemCds[id] - dt);
    if (player.invuln > 0) player.invuln = Math.max(0, player.invuln - dt);
    if (player.hidden > 0) player.hidden = Math.max(0, player.hidden - dt);
    if (player.slow > 0) player.slow = Math.max(0, player.slow - dt);
    if (swing) {
      swing.t -= dt;
      if (swing.t <= 0) swing = null;
    }
    if (lunge.t > 0) lunge.t = Math.max(0, lunge.t - dt);
    if (spin.t > 0) spin.t = Math.max(0, spin.t - dt);

    // Hướng đi từ bàn phím + cần ảo
    let mx = 0;
    let my = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) my -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) my += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
    if (joy.id !== -1) {
      mx += joy.x;
      my += joy.y;
    }
    const mLen = Math.hypot(mx, my);
    if (mLen > 1) {
      mx /= mLen;
      my /= mLen;
    }
    moveDir.x = mx;
    moveDir.y = my;

    updateAim();
    if (!ended) updatePlayer(dt);
    updateDummy(dt);
    updateArrows(dt);
    updateRains(dt);

    // Hình nộm đổ xuống khi bị hạ
    if (!dummy.alive && dummyFall > 0 && dummyFall < 1) {
      dummyFall = Math.min(1, dummyFall + dt / 0.32);
      dummyGroup.rotation.z = dummyFall * 0.9;
      dummyGroup.position.y = -dummyFall * 0.15;
      dummyGroup.scale.setScalar(1 - dummyFall * 0.2);
      if (dummyFall >= 1) dummyGroup.visible = false;
    }

    // Hiệu ứng tạm
    for (let i = fxList.length - 1; i >= 0; i--) {
      const f = fxList[i];
      f.t += dt;
      f.tick(f, dt);
      if (f.t >= f.dur) {
        scene.remove(f.obj);
        disposeTree(f.obj);
        fxList.splice(i, 1);
      }
    }

    // Người chơi: vị trí, hướng, đi bộ, vũ khí
    const aimX = Math.cos(player.aim);
    const aimY = Math.sin(player.aim);
    hero.position.set(wx(player.x), 0, wz(player.y));
    hero.rotation.y = Math.PI / 2 - player.aim;
    const moving = Math.hypot(moveDir.x, moveDir.y) > 0.12 && dash.t <= 0;
    hero.position.y = moving ? Math.abs(Math.sin(elapsed * 11)) * 0.06 : Math.sin(elapsed * 2.2) * 0.02;

    let alpha = 1;
    if (player.hidden > 0 || inBush(player.x, player.y, map.bushes)) alpha = 0.5;
    else if (player.invuln > 0) alpha = 0.6 + 0.35 * Math.sin(elapsed * 45);
    for (const m of heroMats) {
      m.transparent = alpha < 1;
      m.opacity = alpha;
    }

    // Vũ khí: bám tay, xoay theo hướng ngắm / động tác chém
    let lungeOff = 0;
    if (lunge.t > 0) {
      const p = 1 - lunge.t / lunge.dur;
      lungeOff = Math.sin(Math.min(1, p) * Math.PI) * 9;
    }
    let wRot = 0;
    let wScale = 1;
    let handForward = 5 + lungeOff;
    let handSide = 0;
    if (swing) {
      const p = 1 - swing.t / swing.dur;
      const pose = weaponPose(kind, swing.anim, p);
      const c = Math.cos(swing.base);
      const s = Math.sin(swing.base);
      wRot = swing.base + Math.PI / 2 + pose.rot;
      handForward = 5 + lungeOff + c * pose.forward - s * pose.side;
      handSide = s * pose.forward + c * pose.side;
      wScale = pose.scale;
    } else if (spin.t > 0) {
      const total = kind === 'axe' || kind === 'trident' ? 0.34 : 0.42;
      const p = 1 - spin.t / total;
      wRot = spin.base + Math.PI / 2 + p * Math.PI * 4;
    } else {
      const wig = Math.sin(elapsed * 3) * 0.05;
      wRot = player.aim + Math.PI / 2 + wig;
    }
    const handX = player.x + aimX * handForward - aimY * handSide;
    const handY = player.y - 6 + aimY * (handForward - 5) + aimX * handSide + (moving ? 0 : 0);
    wSprite.position.set(wx(handX), 1.2 + hero.position.y, wz(handY));
    wMat.rotation = -wRot;
    const sprScale = wSize * wScale;
    wSprite.scale.set(sprScale, sprScale, 1);
    // Điểm cầm (64, 112) nằm dưới tâm sprite: bù vị trí để vũ khí quay quanh đúng điểm cầm.
    const gripDown = ((1 - GRIP.y / 128) - 0.5) * sprScale;
    const sr = wMat.rotation;
    wSprite.position.addScaledVector(camRight, gripDown * Math.sin(sr));
    wSprite.position.addScaledVector(camUp, -gripDown * Math.cos(sr));
    wMat.opacity = alpha;

    // Hình nộm: vị trí, lắc lư, nháy đỏ khi trúng đòn
    dummyGroup.position.x = wx(dummy.x);
    dummyGroup.position.z = wz(dummy.y);
    if (dummy.wobble > 0) {
      dummyGroup.rotation.z = Math.sin(dummy.wobble * 55) * 0.12 * (dummy.wobble / 0.18);
    } else if (dummy.alive) {
      dummyGroup.rotation.z = 0;
    }
    for (const m of dummyMats) m.emissive.setHex(dummy.flash > 0 ? 0x661111 : 0x000000);

    // Mèo nhỏ đi theo
    {
      const k = Math.min(1, dt * 6);
      petPos.x += (player.x - 18 - petPos.x) * k;
      petPos.y += (player.y + 8 - petPos.y) * k;
      pet.position.set(wx(petPos.x), 0.05 + Math.abs(Math.sin(elapsed * 6)) * 0.04, wz(petPos.y));
      pet.rotation.y = Math.atan2(player.x - petPos.x, player.y - petPos.y);
    }

    // Đèn cột lửa nhấp nháy, vòng rune đập nhẹ
    for (let i = 0; i < pillarLights.length; i++) {
      pillarLights[i].intensity = 9 + Math.sin(elapsed * 10 + i * 1.7) * 2.2;
    }
    runeMat.opacity = 0.3 + 0.1 * Math.sin(elapsed * 2.4);
    rune.rotation.z = elapsed * 0.15;
    rune2.rotation.z = -elapsed * 0.22;

    if (weatherUpdate) weatherUpdate(dt);

    // Camera bám người chơi
    const camTX = wx(player.x);
    const camTZ = wz(player.y);
    camera.position.set(camTX, 17, camTZ + 15);
    if (shakeT > 0) {
      shakeT = Math.max(0, shakeT - dt);
      camera.position.x += (Math.random() - 0.5) * shakeMag * 2;
      camera.position.y += (Math.random() - 0.5) * shakeMag * 2;
      if (shakeT <= 0) shakeMag = 0;
    }
    camera.lookAt(camTX, 1.0, camTZ - 1.0);
    camera.updateMatrixWorld();

    // Chữ bay (sát thương / thông báo)
    const winW = window.innerWidth;
    const winH = window.innerHeight;
    for (let i = floaters.length - 1; i >= 0; i--) {
      const f = floaters[i];
      f.t += dt;
      if (f.t >= f.dur) {
        f.el.remove();
        floaters.splice(i, 1);
        continue;
      }
      tmpV.set(f.x, f.y, f.z).project(camera);
      const sx = (tmpV.x * 0.5 + 0.5) * winW;
      const sy = (-tmpV.y * 0.5 + 0.5) * winH;
      f.el.style.left = `${sx.toFixed(1)}px`;
      f.el.style.top = `${(sy - f.t * 46).toFixed(1)}px`;
      f.el.style.opacity = String(clamp(1 - f.t / f.dur, 0, 1));
    }

    // Giao diện
    const frac = clamp(dummy.hp / dummy.maxHp, 0, 1);
    elHp.style.width = `${frac * 100}%`;
    elHp.style.background = frac > 0.5 ? '#69d17a' : frac > 0.25 ? '#f0c45c' : '#e2574c';
    elTimer.textContent = `${elapsed.toFixed(1)}s`;
    for (let i = 0; i < kit.length; i++) {
      const b = skillBtns[i];
      const rem = cds[i];
      if (rem > 0) {
        const total = kit[i].cd(stats);
        b.el.classList.add('on-cd');
        b.cd.style.setProperty('--f', String(clamp(rem / total, 0, 1)));
        const txt = rem >= 1 ? rem.toFixed(0) : rem.toFixed(1);
        if (b.cd.textContent !== txt) b.cd.textContent = txt;
      } else if (b.el.classList.contains('on-cd')) {
        b.el.classList.remove('on-cd');
        b.cd.textContent = '';
      }
    }
    for (let i = 0; i < ITEM_IDS.length; i++) {
      const b = itemBtns[i];
      const id = ITEM_IDS[i];
      const rem = itemCds[id];
      if (rem > 0) {
        b.el.classList.add('on-cd');
        b.cd.style.setProperty('--f', String(clamp(rem / ITEM_INFO[id].cd, 0, 1)));
        const txt = rem >= 1 ? rem.toFixed(0) : rem.toFixed(1);
        if (b.cd.textContent !== txt) b.cd.textContent = txt;
      } else if (b.el.classList.contains('on-cd')) {
        b.el.classList.remove('on-cd');
        b.cd.textContent = '';
      }
    }
  }

  function close3D(): void {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(raf);
    if (resultTimer) window.clearTimeout(resultTimer);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('resize', onResize);
    renderer.domElement.removeEventListener('pointermove', onPointerMove);
    renderer.domElement.removeEventListener('pointerdown', onPointerDown);
    renderer.domElement.removeEventListener('pointerup', onPointerUp);
    renderer.domElement.removeEventListener('pointercancel', onPointerUp);
    for (const a of arrows) disposeTree(a.mesh);
    for (const r of rains) disposeTree(r.mesh);
    for (const f of fxList) disposeTree(f.obj);
    arrows = [];
    rains = [];
    fxList.length = 0;
    disposeTree(scene);
    renderer.dispose();
    host.remove();
    document.body.classList.remove('in-battle');
    setMusic('lobby');
  }

  setMusic('arena');
  resetMatch();
  const loop = (): void => {
    if (disposed) return;
    raf = requestAnimationFrame(loop);
    const dt = Math.min(clock.getDelta(), 0.05);
    update(dt);
    renderer.render(scene, camera);
  };
  loop();
}
