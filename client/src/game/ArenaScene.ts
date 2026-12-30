import Phaser from 'phaser';
import {
  BODY_RADIUS,
  CANVAS_SIZE,
  GRIP,
  KIND_INFO,
  KIND_PASSIVE,
  aimRange,
  clamp,
  modifyDamage,
  modifyKnockback,
  moveSpeed,
  skillEffectOf,
  skillKit,
  skillReach,
  type InkEffect,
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
  normalizeMapId,
  resolveCircle,
  segmentHitsObstacle,
  type MapId,
  type ObstacleDef,
} from '../../../shared/maps';
import {
  drawMapBushes,
  drawMapProps,
  makeBannerTexture,
  makeDummyTexture,
  makeFlameTextures,
  makeGlowTexture,
  makeGround,
  makeHeroTextures,
  makePillarTexture,
  makePxTexture,
  makeShadowTexture,
} from './pixelArt';
import {
  fxBurst,
  fxDodge,
  fxFireHit,
  fxHide,
  fxHitSpark,
  fxPotion,
  fxRain,
  fxSlam,
  fxSlash,
  fxSpin,
  fxThrust,
  spawnArrow,
  type ArrowFx,
} from './fx';
import {
  BTN_LAYOUT,
  ITEM_BTN_LAYOUT,
  JOY,
  VIEW_W,
  clampJoyBase,
  haptic,
  hitIndex,
  skillFontSize,
  skillLabel,
} from './touch';
import { HitFeel } from './hitFeel';
import { UltShow } from './ultShow';
import { setMusic, sfx } from './sound';
import { punchZoom } from './punchZoom';
import { weaponPose, type WeaponAnim } from './weaponAnim';
import { Pet } from './pet';
import { addWeather } from './weather';
import { applyHeroTint } from './customize';
import { WeaponFly, type FlySource } from './weaponFly';

export interface WeaponPayload {
  canvas: HTMLCanvasElement;
  kind: WeaponKind;
  stats: WeaponStats;
  color: number;
  lengthPx: number;
  /** Mực đặc biệt của vũ khí (đổi hiệu ứng chiêu). */
  effect?: InkEffect;
}

export interface ArenaResult {
  timeSec: number;
  hits: number;
  damage: number;
  /** Hướng cú đẩy hạ gục hình nộm (để màn kết quả trượt cùng hướng). */
  dirX: number;
  dirY: number;
}

export interface ArenaHooks {
  onResult: (r: ArenaResult) => void;
}

export interface ArenaData {
  weapon: WeaponPayload;
  hooks: ArenaHooks;
  /** Cấp nhân vật (cộng sát thương). */
  level?: number;
  /** Bản đồ sân đấu. */
  mapId?: string;
  /** Vị trí khung vẽ trên màn hình để bản vẽ bay vào tay khi vào trận. */
  flyFrom?: FlySource | null;
}

const ARENA_W = 640;
const ARENA_H = 360;

const BOUNDS = { minX: 28, maxX: 612, minY: 62, maxY: 336 };
const DUMMY_BOUNDS = { minX: 36, maxX: 604, minY: 72, maxY: 328 };

const PLAYER_START = { x: 150, y: 196 };
const DUMMY_START = { x: 350, y: 158 };
const DUMMY_HP = 320;

interface DummyState {
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  vx: number;
  vy: number;
  alive: boolean;
  flash: number;
  wobble: number;
}

interface LiveArrow {
  fx: ArrowFx;
  dmg: number;
  kb: number;
  ult?: boolean;
  halfWidth: number;
  pierce: boolean;
  dx: number;
  dy: number;
}

interface PendingRain {
  x: number;
  y: number;
  radius: number;
  dmg: number;
  kb: number;
  ult?: boolean;
  at: number;
}

const FONT = '"Courier New", ui-monospace, monospace';

function textStyle(size: number, color: string, stroke = '#141022'): Phaser.Types.GameObjects.Text.TextStyle {
  return {
    fontFamily: FONT,
    fontSize: `${size}px`,
    fontStyle: 'bold',
    color,
    stroke,
    strokeThickness: 2,
  };
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : clamp(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

/** Sân đấu offline: vũ khí tự vẽ theo loại đã chọn, 4 chiêu, một hình nộm. */
export class ArenaScene extends Phaser.Scene {
  private weapon!: WeaponPayload;
  private hooks!: ArenaHooks;
  private stats!: WeaponStats;
  private kit: SkillDef[] = [];
  private level = 1;
  private mapId: MapId = 'arena';
  private obstacles: ObstacleDef[] = [];
  private itemCds: Record<ItemId, number> = { dodge: 0, hide: 0, potion: 0 };
  private invuln = 0;
  private hidden = 0;
  private slow = 0;
  private keyItems: Phaser.Input.Keyboard.Key[] = [];
  private itemCdTexts: Phaser.GameObjects.Text[] = [];

  private player = { ...PLAYER_START };
  private aimAngle = 0;
  private moveDir = { x: 0, y: 0 };
  private dummy: DummyState = {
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

  private cds = [0, 0, 0, 0];
  private elapsed = 0;
  private hits = 0;
  private totalDamage = 0;
  private ended = false;

  private swing: { t: number; dur: number; base: number; anim: WeaponAnim } | null = null;
  private lunge = { t: 0, dur: 0.12 };
  private spin = { t: 0, base: 0 };
  private pet: Pet | null = null;
  private stepT = 0;
  private dash = { t: 0, dur: 0, dirX: 1, dirY: 0, speed: 0, dmg: 0, kb: 0, halfWidth: 0, hit: true, ult: false };
  private arrows: LiveArrow[] = [];
  private rains: PendingRain[] = [];

  private walkT = 0;
  private walkFrame = 0;
  private moving = false;
  private weaponScale = 1;
  private flySource: FlySource | null = null;
  private fly: WeaponFly | null = null;
  private koDir = { x: 0, y: -1 };

  private playerC!: Phaser.GameObjects.Container;
  private body!: Phaser.GameObjects.Image;
  private weaponSprite!: Phaser.GameObjects.Image;
  private dummyC!: Phaser.GameObjects.Container;
  private dummySprite!: Phaser.GameObjects.Image;
  private sparks!: Phaser.GameObjects.Particles.ParticleEmitter;

  private joyId: number | null = null;
  private joyBase = { x: JOY.x, y: JOY.y };
  private joyVec = { x: 0, y: 0 };
  private keys: Record<string, Phaser.Input.Keyboard.Key> = {};
  private keySkills: Phaser.Input.Keyboard.Key[] = [];

  private hud!: Phaser.GameObjects.Container;
  private hudG!: Phaser.GameObjects.Graphics;
  private hpG!: Phaser.GameObjects.Graphics;
  private cdG!: Phaser.GameObjects.Graphics;
  private joyKnob!: Phaser.GameObjects.Graphics;
  private joyG!: Phaser.GameObjects.Graphics;
  private cdTexts: Phaser.GameObjects.Text[] = [];
  private timerText!: Phaser.GameObjects.Text;
  private hitFeel!: HitFeel;
  private ultShow!: UltShow;
  private koSlow = 0;
  private winnerZoom = 0;

  constructor() {
    super('arena');
  }

  init(data: ArenaData): void {
    this.weapon = data.weapon;
    this.hooks = data.hooks;
    this.level = data.level ?? 1;
    this.mapId = normalizeMapId(data.mapId);
    this.obstacles = getMap(this.mapId).obstacles;
    this.flySource = data.flyFrom ?? null;
  }

  create(): void {
    setMusic('arena');
    this.stats = this.weapon.stats;
    this.kit = skillKit(this.weapon.kind);
    this.resetState();

    makeGlowTexture(this);
    makeBannerTexture(this);
    makeGround(this, this.mapId);
    makeHeroTextures(this);
    makeDummyTexture(this);
    makePillarTexture(this);
    makeFlameTextures(this);
    makeShadowTexture(this);
    makePxTexture(this);

    this.cameras.main.setBounds(0, 0, ARENA_W, ARENA_H);
    this.cameras.main.setBackgroundColor('#12101f');
    this.cameras.main.roundPixels = true;

    this.add.image(0, 0, `ground-${this.mapId}`).setOrigin(0, 0).setDepth(0);

    // Cột lửa bốn góc
    const pillars: [number, number][] = [
      [46, 74],
      [594, 74],
      [46, 322],
      [594, 322],
    ];
    pillars.forEach(([px, py], i) => {
      this.add.image(px, py, 'pillar').setOrigin(0.5, 1).setDepth(4);
      this.wobbleFlame(px, py - 28, i);
    });

    // Vật cản của bản đồ + bụi cỏ để núp
    drawMapProps(this, this.mapId);
    drawMapBushes(this, this.mapId);

    // Hình nộm
    this.dummyC = this.add.container(this.dummy.x, this.dummy.y).setDepth(10);
    const dShadow = this.add.image(0, -1, 'shadow').setScale(1.35, 1);
    this.dummySprite = this.add.image(0, 0, 'dummy').setOrigin(0.5, 1);
    this.dummyC.add([dShadow, this.dummySprite]);

    // Người chơi
    this.playerC = this.add.container(this.player.x, this.player.y).setDepth(11);
    const pShadow = this.add.image(0, -1, 'shadow').setScale(1.05, 0.8);
    this.body = this.add.image(0, 0, 'hero0').setOrigin(0.5, 1);
    this.playerC.add([pShadow, this.body]);

    // Vũ khí tự vẽ: xoay và vung quanh điểm cầm
    const wc = document.createElement('canvas');
    wc.width = CANVAS_SIZE;
    wc.height = CANVAS_SIZE;
    wc.getContext('2d')?.drawImage(this.weapon.canvas, 0, 0);
    this.textures.addCanvas('weapon', wc);
    this.weaponSprite = this.add
      .image(0, 0, 'weapon')
      .setOrigin(GRIP.x / CANVAS_SIZE, GRIP.y / CANVAS_SIZE)
      .setDepth(13);
    const targetLen = Math.max(12, this.stats.range - 6);
    this.weaponScale = clamp(targetLen / Math.max(1, this.weapon.lengthPx), 0.18, 2.6);
    this.weaponSprite.setScale(this.weaponScale);
    this.fly = this.flySource ? new WeaponFly(this, this.flySource, this.weaponScale) : null;

    // Hạt bụi khi trúng đòn
    this.sparks = this.add
      .particles(0, 0, 'px', {
        lifespan: 240,
        speed: { min: 30, max: 95 },
        angle: { min: 0, max: 360 },
        scale: { start: 1.5, end: 0 },
        gravityY: 140,
        emitting: false,
        tint: [0xffffff, 0xffe28a, this.weapon.color],
      })
      .setDepth(15);

    this.buildHud();
    this.bindInput();
    applyHeroTint(this.body);
    addWeather(this, this.mapId);
    this.pet = new Pet(this, this.player.x, this.player.y);

    this.cameras.main.startFollow(this.playerC, true, 0.15, 0.15);
  }

  private resetState(): void {
    this.player = { ...PLAYER_START };
    this.aimAngle = 0;
    this.moveDir = { x: 0, y: 0 };
    this.dummy = {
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
    this.cds = [0, 0, 0, 0];
    this.elapsed = 0;
    this.hits = 0;
    this.totalDamage = 0;
    this.ended = false;
    this.swing = null;
    this.lunge = { t: 0, dur: 0.12 };
    this.spin = { t: 0, base: 0 };
    this.dash = { t: 0, dur: 0, dirX: 1, dirY: 0, speed: 0, dmg: 0, kb: 0, halfWidth: 0, hit: true, ult: false };
    this.arrows = [];
    this.rains = [];
    this.hitFeel = new HitFeel(this);
    this.ultShow = new UltShow(this);
    this.hitFeel?.reset();
    this.ultShow.reset();
    this.koSlow = 0;
    this.winnerZoom = 0;
    this.walkT = 0;
    this.walkFrame = 0;
    this.moving = false;
    this.itemCds = { dodge: 0, hide: 0, potion: 0 };
    this.invuln = 0;
    this.hidden = 0;
    this.slow = 0;
    this.fly = null;
    this.koDir = { x: 0, y: -1 };
  }

  private wobbleFlame(x: number, y: number, i: number): void {
    const flame = this.add.image(x, y, 'flame0').setOrigin(0.5, 0.9).setDepth(5);
    this.time.addEvent({
      delay: 100 + i * 23,
      loop: true,
      callback: () => {
        flame.setTexture(flame.texture.key === 'flame0' ? 'flame1' : 'flame0');
      },
    });
  }

  /* ---------- Giao diện trong sân ---------- */

  private buildHud(): void {
    this.hud = this.add.container(0, 0).setScrollFactor(0).setDepth(100);

    this.hudG = this.add.graphics();
    this.hud.add(this.hudG);

    // Thanh máu hình nộm
    this.hpG = this.add.graphics();
    this.hud.add(this.hpG);
    const hpLabel = this.add.text(240, 3, 'HÌNH NỘM', textStyle(7, '#f0c45c')).setOrigin(0.5, 0);
    this.hud.add(hpLabel);

    // Đồng hồ
    // Đặt gần giữa trên để không bị nút toàn màn hình che ở góc phải.
    this.timerText = this.add.text(356, 6, '0.0s', textStyle(9, '#f3ecff')).setOrigin(0.5, 0);
    this.hud.add(this.timerText);

    // Chỉ số vũ khí gọn ở góc trái
    const s = this.stats;
    const info = KIND_INFO[this.weapon.kind];
    const l1 = this.add.text(8, 33, `${info.icon} ${info.name.toUpperCase()} · Lv.${this.level}`, textStyle(7, '#f0c45c'));
    const l2 = this.add.text(
      8,
      43,
      `Tầm ${Math.round(s.range)} · Hồi ${s.cooldown.toFixed(2)}s · ST ${Math.round(s.damage)} · Chạy ${Math.round(moveSpeed(s, this.weapon.kind))}`,
      textStyle(6, '#cfc6ee'),
    );
    const l3 = this.add.text(8, 52, info.passive, textStyle(6, '#9d92c8'));
    this.hud.add([l1, l2, l3]);

    // Cần ảo: nền mờ, vẽ riêng để bám theo ngón tay
    this.joyG = this.add.graphics();
    this.hud.add(this.joyG);
    this.drawJoyBase(JOY.x, JOY.y);

    const g = this.hudG;
    BTN_LAYOUT.forEach((b, i) => {
      const ult = i === 3;
      // Quầng tối mỏng dưới nút để chữ tên chiêu nổi rõ trên nền sân
      g.fillStyle(0x0a0716, 0.35);
      g.fillCircle(b.x, b.y + 1.5, b.r + 1.5);
      g.fillStyle(ult ? 0x3a1f45 : i === 0 ? 0x2c2148 : 0x231b40, 0.7);
      g.fillCircle(b.x, b.y, b.r);
      g.lineStyle(1.6, i === 0 ? 0xf0c45c : ult ? 0xff8ad8 : 0x9a88e8, 0.95);
      g.strokeCircle(b.x, b.y, b.r);
    });

    this.cdG = this.add.graphics();
    this.hud.add(this.cdG);

    // Tên chiêu nhỏ nằm gọn trong nút; khi hồi chiêu thì thay bằng số giây.
    this.cdTexts = this.kit.map((skill, i) => {
      const b = BTN_LAYOUT[i];
      const label = skillLabel(skill.name);
      const t = this.add
        .text(b.x, b.y, label, textStyle(skillFontSize(i, label), i === 3 ? '#ffc4f0' : '#f3ecff'))
        .setOrigin(0.5)
        .setAlign('center')
        .setLineSpacing(-1);
      this.hud.add(t);
      return t;
    });

    // Nút đạo cụ: Né, Núp, Thuốc — nhỏ, ở góc trên phải. Offline dùng thử không tốn đạo cụ.
    ITEM_BTN_LAYOUT.forEach((b, i) => {
      const info = ITEM_INFO[ITEM_IDS[i]];
      g.fillStyle(0x142234, 0.68);
      g.fillCircle(b.x, b.y, b.r);
      g.lineStyle(1.5, 0x5fd6ff, 0.9);
      g.strokeCircle(b.x, b.y, b.r);
      const keyT = this.add.text(b.x, b.y, info.icon, textStyle(10, '#bfefff')).setOrigin(0.5);
      const nm = this.add.text(b.x, b.y + b.r + 2, info.name, textStyle(6, '#d9f6ff')).setOrigin(0.5, 0);
      const badge = this.add
        .text(b.x + b.r - 2, b.y - b.r + 2, '∞', textStyle(8, '#f0c45c'))
        .setOrigin(0.5);
      this.hud.add([keyT, nm, badge]);
    });
    this.itemCdTexts = ITEM_IDS.map((_, i) => {
      const b = ITEM_BTN_LAYOUT[i];
      const t = this.add.text(b.x, b.y, '', textStyle(8, '#f0c45c')).setOrigin(0.5).setVisible(false);
      this.hud.add(t);
      return t;
    });

    this.joyKnob = this.add.graphics();
    this.hud.add(this.joyKnob);
    this.drawKnob(this.joyBase.x, this.joyBase.y);
  }

  private drawJoyBase(x: number, y: number): void {
    this.joyG.clear();
    this.joyG.fillStyle(0x000000, 0.2);
    this.joyG.fillCircle(x, y, JOY.r);
    this.joyG.lineStyle(1.2, 0xffffff, 0.24);
    this.joyG.strokeCircle(x, y, JOY.r);
    this.joyG.fillStyle(0xffffff, 0.2);
    this.joyG.fillCircle(x, y - JOY.r + 6, 2);
    this.joyG.fillCircle(x, y + JOY.r - 6, 2);
    this.joyG.fillCircle(x - JOY.r + 6, y, 2);
    this.joyG.fillCircle(x + JOY.r - 6, y, 2);
  }

  /** Vòng sáng ngắn khi bấm trúng nút để người chơi biết đã ăn. */
  private flashBtn(x: number, y: number, r: number, color: number): void {
    const ring = this.add.graphics();
    ring.lineStyle(2, color, 0.9);
    ring.strokeCircle(x, y, r + 2);
    this.tweens.add({ targets: ring, alpha: 0, duration: 190, onComplete: () => ring.destroy() });
  }

  private drawKnob(x: number, y: number): void {
    this.joyKnob.clear();
    this.joyKnob.fillStyle(0xf3ecff, 0.7);
    this.joyKnob.fillCircle(x, y, JOY.knob);
    this.joyKnob.lineStyle(1.4, 0x1b1428, 0.6);
    this.joyKnob.strokeCircle(x, y, JOY.knob);
  }

  /* ---------- Nhập liệu ---------- */

  private bindInput(): void {
    this.input.on('pointerdown', this.onPointerDown, this);
    this.input.on('pointermove', this.onPointerMove, this);
    this.input.on('pointerup', this.onPointerUp, this);
    this.input.on('pointerupoutside', this.onPointerUp, this);

    const kb = this.input.keyboard;
    if (kb) {
      kb.addCapture(['UP', 'DOWN', 'LEFT', 'RIGHT', 'SPACE']);
      this.keys = kb.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT') as Record<
        string,
        Phaser.Input.Keyboard.Key
      >;
      this.keySkills = [
        kb.addKey('J'),
        kb.addKey('K'),
        kb.addKey('L'),
        kb.addKey('U'),
        kb.addKey('ONE'),
        kb.addKey('TWO'),
        kb.addKey('THREE'),
        kb.addKey('FOUR'),
      ];
      this.keyItems = [kb.addKey('Z'), kb.addKey('X'), kb.addKey('C')];
    }

    const restart = (): void => this.restartMatch();
    this.game.events.on('arena:restart', restart);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.game.events.off('arena:restart', restart);
    });
  }

  private onPointerDown(p: Phaser.Input.Pointer): void {
    // Nửa trái = cần ảo bám theo ngón tay; nửa phải = nút chiêu và đạo cụ.
    if (p.x < VIEW_W * 0.5) {
      this.joyId = p.id;
      this.joyBase = clampJoyBase(p.x, p.y);
      this.drawJoyBase(this.joyBase.x, this.joyBase.y);
      this.updateJoy(p.x, p.y);
      return;
    }
    const item = hitIndex(p.x, p.y, ITEM_BTN_LAYOUT, 8);
    if (item >= 0) {
      this.castItem(item);
      return;
    }
    const skill = hitIndex(p.x, p.y, BTN_LAYOUT, 6);
    if (skill >= 0) this.castSkill(skill);
  }

  private onPointerMove(p: Phaser.Input.Pointer): void {
    if (this.joyId === p.id) this.updateJoy(p.x, p.y);
  }

  private onPointerUp(p: Phaser.Input.Pointer): void {
    if (this.joyId !== p.id) return;
    this.joyId = null;
    this.joyVec = { x: 0, y: 0 };
    this.joyBase = { x: JOY.x, y: JOY.y };
    this.drawJoyBase(JOY.x, JOY.y);
    this.drawKnob(JOY.x, JOY.y);
  }

  private updateJoy(x: number, y: number): void {
    let dx = x - this.joyBase.x;
    let dy = y - this.joyBase.y;
    const len = Math.hypot(dx, dy);
    if (len > JOY.max) {
      dx = (dx / len) * JOY.max;
      dy = (dy / len) * JOY.max;
    }
    this.joyVec = { x: dx / JOY.max, y: dy / JOY.max };
    this.drawKnob(this.joyBase.x + dx, this.joyBase.y + dy);
  }

  /* ---------- Vòng lặp chính ---------- */

  update(_time: number, delta: number): void {
    const rawDt = Math.min(delta / 1000, 0.05);
    const dt = this.hitFeel.tick(this.koSlow > 0 ? rawDt * 0.28 : rawDt);
    if (this.koSlow > 0) this.koSlow = Math.max(0, this.koSlow - rawDt);
    if (this.winnerZoom > 0) {
      this.winnerZoom = Math.max(0, this.winnerZoom - rawDt);
      if (this.winnerZoom === 0) this.tweens.add({ targets: this.cameras.main, zoom: 1, duration: 260, ease: 'Sine.easeOut' });
    }
    this.readMovement();
    this.updateAim();

    if (!this.ended) {
      this.elapsed += dt;
      for (let i = 0; i < this.cds.length; i++) {
        if (this.cds[i] > 0) this.cds[i] = Math.max(0, this.cds[i] - dt);
      }
      for (const id of ITEM_IDS) {
        if (this.itemCds[id] > 0) this.itemCds[id] = Math.max(0, this.itemCds[id] - dt);
      }
      if (this.invuln > 0) this.invuln = Math.max(0, this.invuln - dt);
      if (this.hidden > 0) this.hidden = Math.max(0, this.hidden - dt);
      if (this.slow > 0) this.slow = Math.max(0, this.slow - dt);
      this.readSkillKeys();
      this.readItemKeys();
      this.updatePlayer(dt);
      this.updateDummy(dt);
      this.updateProjectiles(dt);
      this.updateRains();
    }

    this.updateVisuals(dt);
    this.pet?.update(this.player.x, this.player.y, dt);
    if (!this.ended && this.walkFrame && this.dash.t <= 0) {
      this.stepT -= dt;
      if (this.stepT <= 0) {
        this.stepT = 0.26;
        sfx('step');
      }
    } else {
      this.stepT = 0;
    }
    this.updateHud();
  }

  private readMovement(): void {
    let mx = 0;
    let my = 0;
    const k = this.keys;
    if (k.A?.isDown || k.LEFT?.isDown) mx -= 1;
    if (k.D?.isDown || k.RIGHT?.isDown) mx += 1;
    if (k.W?.isDown || k.UP?.isDown) my -= 1;
    if (k.S?.isDown || k.DOWN?.isDown) my += 1;
    if (mx !== 0 || my !== 0) {
      const l = Math.hypot(mx, my);
      mx /= l;
      my /= l;
    }
    const jl = Math.hypot(this.joyVec.x, this.joyVec.y);
    if (jl > 0.18) {
      mx = this.joyVec.x;
      my = this.joyVec.y;
      if (jl > 1) {
        mx /= jl;
        my /= jl;
      }
    }
    this.moveDir = { x: mx, y: my };
  }

  private updateAim(): void {
    const d = this.dummy;
    let aimed = false;
    if (d.alive) {
      const dist = Math.hypot(d.x - this.player.x, d.y - this.player.y);
      if (dist <= aimRange(this.stats, this.weapon.kind)) {
        this.aimAngle = Math.atan2(d.y - this.player.y, d.x - this.player.x);
        aimed = true;
      }
    }
    if (!aimed && Math.hypot(this.moveDir.x, this.moveDir.y) > 0.15) {
      this.aimAngle = Math.atan2(this.moveDir.y, this.moveDir.x);
    }
  }

  private readSkillKeys(): void {
    if (this.keySkills.length < 8) return;
    for (let i = 0; i < 4; i++) {
      const a = this.keySkills[i];
      const b = this.keySkills[i + 4];
      if (Phaser.Input.Keyboard.JustDown(a) || Phaser.Input.Keyboard.JustDown(b)) {
        this.castSkill(i);
      }
    }
  }

  private readItemKeys(): void {
    for (let i = 0; i < this.keyItems.length; i++) {
      if (Phaser.Input.Keyboard.JustDown(this.keyItems[i])) this.castItem(i);
    }
  }

  /* ---------- Đạo cụ ---------- */

  private castItem(i: number): void {
    if (this.ended) return;
    const id = ITEM_IDS[i];
    const info = ITEM_INFO[id];
    if (!info || this.itemCds[id] > 0) {
      haptic(6);
      return;
    }
    const b = ITEM_BTN_LAYOUT[i];
    this.flashBtn(b.x, b.y, b.r, 0x5fd6ff);
    haptic(12);
    this.itemCds[id] = info.cd;
    const px = this.player.x;
    const py = this.player.y;
    if (id === 'dodge') {
      const moving = Math.hypot(this.moveDir.x, this.moveDir.y) > 0.2;
      const ang = moving ? Math.atan2(this.moveDir.y, this.moveDir.x) : this.aimAngle + Math.PI;
      const dur = ITEM_TUNING.dodgeDur;
      this.dash = {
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
      this.invuln = ITEM_TUNING.dodgeInvuln;
      fxDodge(this, px, py, ang);
    } else if (id === 'hide') {
      this.hidden = ITEM_TUNING.hideDur;
      fxHide(this, px, py);
      this.floatText('Ẩn mình', px, py - 30, '#c9b8ff');
    } else {
      fxPotion(this, px, py);
      this.floatText(`+${Math.round(ITEM_TUNING.potionHeal * 100)}% máu`, px, py - 30, '#8ff29c');
    }
  }

  private floatText(msg: string, x: number, y: number, color: string): void {
    const t = this.add.text(Math.round(x), Math.round(y), msg, textStyle(8, color)).setOrigin(0.5).setDepth(30);
    this.tweens.add({
      targets: t,
      y: y - 16,
      alpha: 0,
      duration: 650,
      ease: 'Quad.easeOut',
      onComplete: () => t.destroy(),
    });
  }

  /* ---------- Chiêu thức ---------- */

  private castSkill(i: number): void {
    if (this.ended || this.cds[i] > 0) {
      haptic(6);
      return;
    }
    const s = this.stats;
    const def = this.kit[i];
    if (!def) return;
    const b = BTN_LAYOUT[i];
    this.flashBtn(b.x, b.y, b.r, def.ult ? 0xff8ad8 : 0xf0c45c);
    haptic(10);
    const kind = this.weapon.kind;
    const fxEff = skillEffectOf(this.weapon);
    const ult = def.ult === true;
    this.cds[i] = def.cd(s);
    this.hidden = 0;
    const angle = this.aimAngle;
    if (ult) {
      this.ultShow.play({
        canvas: this.weapon.canvas,
        color: this.weapon.color,
        name: def.name,
        x: this.player.x,
        y: this.player.y,
        aim: angle,
        scale: this.weaponScale,
      });
    }
    const c = Math.cos(angle);
    const sn = Math.sin(angle);

    if (def.id === 'swing' || def.id === 'thrust') {
      const reach = skillReach(kind, def, s);
      const dur = ult ? 0.26 : def.id === 'thrust' ? 0.14 : 0.15;
      if (def.id === 'swing') {
        const anim: WeaponAnim =
          kind === 'axe' || kind === 'mace' ? 'chop' : kind === 'spear' || kind === 'trident' ? 'sweep' : 'slash';
        this.startSwing(anim, dur);
        fxSlash(this, this.player.x, this.player.y, angle, reach + 2, ult ? 1.5 : 1.1, this.weapon.color, kind, ult, fxEff);
      } else {
        const anim: WeaponAnim = kind === 'horse' ? 'ram' : 'thrust';
        this.startSwing(anim, dur);
        this.lunge = { t: dur, dur };
        fxThrust(this, this.player.x, this.player.y, angle, reach, def.halfWidth, this.weapon.color, kind, ult, fxEff);
      }
      if (this.hitCone(angle, reach, def.halfWidth)) {
        this.hitDummy(
          this.scaledDamage(s.damage * def.damageMul),
          angle,
          modifyKnockback(kind, s.knockback * def.knockbackMul),
          ult,
        );
      }
      if (ult) this.cameras.main.shake(150, 0.01);
    } else if (def.id === 'dash') {
      sfx('dash');
      const dist = def.reach(s);
      const sign = def.backward ? -1 : 1;
      const speed = dist / 0.14;
      const noHit = def.damageMul <= 0;
      this.dash = {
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
        this.startSwing(anim, dur);
        fxSlash(this, this.player.x, this.player.y, angle, Math.max(18, s.range), ult ? 1.3 : 0.8, this.weapon.color, kind, ult, fxEff);
        if (ult) {
          fxBurst(this, this.player.x, this.player.y - 8, 0xffd76a, 12, 1.5);
          this.cameras.main.shake(150, 0.011);
        }
      } else {
        // Lộn né: bụi mờ phía sau
        fxBurst(this, this.player.x, this.player.y - 8, 0xcfc6ee, 6, 0.8);
      }
    } else if (def.id === 'spin' || def.id === 'slam') {
      const radius = def.radius(s);
      const dur = def.id === 'slam' ? 0.34 : 0.42;
      if (def.id === 'slam') {
        // Đập đất: giơ cao rồi bổ thẳng xuống.
        this.startSwing('slam', dur);
        fxSlam(this, this.player.x, this.player.y - 4, radius, this.weapon.color, kind, fxEff);
        this.cameras.main.shake(170, 0.012);
      } else {
        this.spin = { t: dur, base: angle };
        fxSpin(this, this.player.x, this.player.y, radius, this.weapon.color, kind, ult, fxEff);
        if (ult) this.cameras.main.shake(130, 0.008);
      }
      const d = this.dummy;
      if (d.alive) {
        const dx = d.x - this.player.x;
        const dy = d.y - this.player.y;
        const dist = Math.hypot(dx, dy);
        if (dist <= radius + BODY_RADIUS + 4) {
          const ang = dist > 0.01 ? Math.atan2(dy, dx) : angle;
          this.hitDummy(
            this.scaledDamage(s.damage * def.damageMul),
            ang,
            modifyKnockback(kind, s.knockback * def.knockbackMul),
            ult,
          );
        }
      }
    } else if (def.id === 'shot') {
      const dist = def.reach(s);
      const speed = def.speed ?? 360;
      this.lunge = { t: 0.12, dur: 0.12 };
      this.startSwing(kind === 'mage' ? 'cast' : 'shoot', 0.18);
      const ox = this.player.x + c * 14;
      const oy = this.player.y - 6 + sn * 10;
      const fx = spawnArrow(this, ox, oy, angle, speed, dist, this.weapon.color, ult, kind, fxEff);
      if (kind === 'mage') this.slow = KIND_PASSIVE.mageSlowDur;
      this.arrows.push({
        fx,
        dmg: s.damage * def.damageMul,
        ult,
        kb: s.knockback * def.knockbackMul,
        halfWidth: def.halfWidth,
        pierce: def.pierce === true,
        dx: c,
        dy: sn,
      });
      if (ult) this.cameras.main.shake(110, 0.007);
    } else if (def.id === 'rain') {
      const delay = def.delay ?? 0.45;
      const radius = def.radius(s);
      const d = this.dummy;
      const tx = clamp(d.alive ? d.x : this.player.x + c * 90, BOUNDS.minX, BOUNDS.maxX);
      const ty = clamp(d.alive ? d.y : this.player.y + sn * 90, BOUNDS.minY, BOUNDS.maxY);
      this.startSwing(kind === 'mage' ? 'cast' : 'shoot', 0.24);
      fxRain(this, tx, ty, radius, delay, this.weapon.color, kind, fxEff);
      if (kind === 'mage') this.slow = KIND_PASSIVE.mageSlowDur;
      this.rains.push({
        x: tx,
        y: ty,
        radius,
        dmg: s.damage * def.damageMul,
        ult,
        kb: s.knockback * def.knockbackMul,
        at: this.elapsed + delay,
      });
    }
  }

  /** Sát thương sau nội tại của loại vũ khí (hình nộm không có nội tại phòng thủ). */
  private scaledDamage(base: number): number {
    const d = this.dummy;
    const dist = Math.hypot(d.x - this.player.x, d.y - this.player.y);
    return modifyDamage(this.weapon.kind, 'axe', base * levelDmgMul(this.level), dist);
  }

  private startSwing(anim: WeaponAnim, dur: number): void {
    this.swing = { t: dur, dur, base: this.aimAngle, anim };
  }

  /** Vùng trúng đòn phía trước theo hướng và tầm. */
  private hitCone(angle: number, reach: number, halfWidth: number): boolean {
    const d = this.dummy;
    if (!d.alive) return false;
    const dx = d.x - this.player.x;
    const dy = d.y - (this.player.y - 6);
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const fwd = dx * c + dy * s;
    const lat = Math.abs(-dx * s + dy * c);
    return fwd >= -6 && fwd <= reach + BODY_RADIUS && lat <= halfWidth + BODY_RADIUS;
  }

  private updatePlayer(dt: number): void {
    if (this.swing) {
      this.swing.t -= dt;
      if (this.swing.t <= 0) this.swing = null;
    }
    if (this.lunge.t > 0) this.lunge.t = Math.max(0, this.lunge.t - dt);
    if (this.spin.t > 0) this.spin.t = Math.max(0, this.spin.t - dt);

    if (this.dash.t > 0) {
      this.dash.t -= dt;
      const ox = this.player.x;
      const oy = this.player.y;
      const step = this.dash.speed * (this.slow > 0 ? KIND_PASSIVE.mageSlowFactor : 1) * dt;
      const dp = resolveCircle(
        clamp(ox + this.dash.dirX * step, BOUNDS.minX, BOUNDS.maxX),
        clamp(oy + this.dash.dirY * step, BOUNDS.minY, BOUNDS.maxY),
        BODY_RADIUS,
        this.obstacles,
        BOUNDS,
      );
      const nx = dp.x;
      const ny = dp.y;
      this.player.x = nx;
      this.player.y = ny;
      this.afterimage(ox, oy);
      const d = this.dummy;
      if (d.alive && !this.dash.hit) {
        const hitDist = distToSegment(d.x, d.y - 6, ox, oy - 6, nx, ny - 6);
        if (hitDist <= this.dash.halfWidth + BODY_RADIUS + 4) {
          this.dash.hit = true;
          this.hitDummy(
            this.scaledDamage(this.dash.dmg),
            Math.atan2(this.dash.dirY, this.dash.dirX),
            modifyKnockback(this.weapon.kind, this.dash.kb),
            this.dash.ult === true,
          );
        }
      }
      return;
    }

    const sp =
      moveSpeed(this.stats, this.weapon.kind) *
      (this.slow > 0 ? KIND_PASSIVE.mageSlowFactor : 1) *
      (this.spin.t > 0 ? 0.6 : 1) *
      (this.hidden > 0 ? ITEM_TUNING.hideSpeedMul : 1);
    const mp = resolveCircle(
      clamp(this.player.x + this.moveDir.x * sp * dt, BOUNDS.minX, BOUNDS.maxX),
      clamp(this.player.y + this.moveDir.y * sp * dt, BOUNDS.minY, BOUNDS.maxY),
      BODY_RADIUS,
      this.obstacles,
      BOUNDS,
    );
    this.player.x = mp.x;
    this.player.y = mp.y;

    this.moving = Math.hypot(this.moveDir.x, this.moveDir.y) > 0.12;
    if (this.moving) {
      this.walkT += dt;
      if (this.walkT >= 0.13) {
        this.walkT = 0;
        this.walkFrame ^= 1;
      }
    } else {
      this.walkT = 0;
      this.walkFrame = 0;
    }
  }

  private updateProjectiles(dt: number): void {
    if (this.arrows.length === 0) return;
    const d = this.dummy;
    for (const a of this.arrows) {
      const px = a.fx.x;
      const py = a.fx.y;
      a.fx.step(dt);
      // Tên bay bị vật cản chặn.
      if (segmentHitsObstacle(px, py, a.fx.x, a.fx.y, a.halfWidth, this.obstacles)) {
        a.fx.destroy();
        a.fx.dead = true;
        continue;
      }
      if (d.alive) {
        const dist = distToSegment(d.x, d.y - 8, px, py, a.fx.x, a.fx.y);
        if (dist <= a.halfWidth + BODY_RADIUS + 2) {
          this.hitDummy(
            this.scaledDamage(a.dmg),
            Math.atan2(a.dy, a.dx),
            modifyKnockback(this.weapon.kind, a.kb),
            a.ult === true,
          );
          if (!a.pierce) {
            a.fx.destroy();
            a.fx.dead = true;
          } else {
            // Đạn xuyên: một mục tiêu chỉ trúng một lần
            a.pierce = false;
          }
        }
      }
    }
    this.arrows = this.arrows.filter((a) => !a.fx.dead);
  }

  private updateRains(): void {
    if (this.rains.length === 0) return;
    const d = this.dummy;
    for (const r of this.rains) {
      if (this.elapsed < r.at) continue;
      r.at = -1;
      if (d.alive) {
        const dx = d.x - r.x;
        const dy = d.y - r.y;
        if (Math.hypot(dx, dy) <= r.radius + BODY_RADIUS) {
          const ang = Math.abs(dx) + Math.abs(dy) > 0.01 ? Math.atan2(dy, dx) : 0;
          this.hitDummy(
            this.scaledDamage(r.dmg),
            ang,
            modifyKnockback(this.weapon.kind, r.kb),
            r.ult === true,
          );
        }
      }
    }
    this.rains = this.rains.filter((r) => r.at >= 0);
  }

  private updateDummy(dt: number): void {
    const d = this.dummy;
    if (d.flash > 0) {
      d.flash -= dt;
      if (d.flash <= 0) this.dummySprite.clearTint();
    }
    if (d.wobble > 0) {
      d.wobble = Math.max(0, d.wobble - dt);
      this.dummySprite.setRotation(Math.sin(d.wobble * 55) * 0.12 * (d.wobble / 0.18));
    } else {
      this.dummySprite.setRotation(0);
    }
    if (d.alive && (Math.abs(d.vx) > 0.5 || Math.abs(d.vy) > 0.5)) {
      const kp = resolveCircle(
        clamp(d.x + d.vx * dt, DUMMY_BOUNDS.minX, DUMMY_BOUNDS.maxX),
        clamp(d.y + d.vy * dt, DUMMY_BOUNDS.minY, DUMMY_BOUNDS.maxY),
        12,
        this.obstacles,
        DUMMY_BOUNDS,
      );
      d.x = kp.x;
      d.y = kp.y;
      const decay = Math.exp(-7 * dt);
      d.vx *= decay;
      d.vy *= decay;
    } else {
      d.vx = 0;
      d.vy = 0;
    }
  }

  /* ---------- Sát thương ---------- */

  private hitDummy(dmg: number, angle: number, kb: number, ult = false): void {
    if (ult || this.weapon.kind === 'axe' || this.weapon.kind === 'mace') sfx('heavy');
    const d = this.dummy;
    if (!d.alive || this.ended) return;
    const amount = Math.max(1, Math.round(dmg));
    if (this.weapon.kind === 'mage') {
      this.slow = KIND_PASSIVE.mageSlowDur;
      fxFireHit(this, d.x, d.y - 10, this.weapon.color);
    }
    this.hits += 1;
    this.totalDamage += amount;
    d.hp = Math.max(0, d.hp - amount);
    d.flash = 0.09;
    d.wobble = 0.18;
    d.vx += Math.cos(angle) * kb;
    d.vy += Math.sin(angle) * kb;
    this.sparks.explode(6, d.x, d.y - 14);
    fxHitSpark(this, d.x, d.y - 14, this.weapon.color, skillEffectOf(this.weapon));
    this.hitFeel.trigger({
      name: ult ? this.kit[3]?.name : undefined,
      tint: this.dummySprite,
      x: d.x,
      y: d.y - 14,
      amount,
      ult,
      flash: 0.09,
      onFlashEnd: () => {
        if (this.dummySprite.active) this.dummySprite.clearTint();
      },
    });
    if (amount >= 18) this.cameras.main.shake(70, 0.004);
    haptic(Math.min(26, 10 + amount));

    // Chiêu cuối trúng thì punch-zoom nhẹ; đòn thường thì không.
    if (ult && d.hp > 0) punchZoom(this, 1.15);

    if (d.hp <= 0) {
      this.koDir = { x: Math.cos(angle), y: Math.sin(angle) };
      this.killDummy();
    }
  }

  private killDummy(): void {
    const d = this.dummy;
    sfx('boom');
    d.alive = false;
    this.ended = true;
    this.koSlow = 0.6;
    this.winnerZoom = 1.0;
    this.tweens.add({ targets: this.cameras.main, zoom: 1.18, duration: 200, ease: 'Quad.easeOut' });
    this.weaponSprite.setDepth(60);
    this.tweens.add({
      targets: this.weaponSprite,
      scaleX: this.weaponScale * 2.1,
      scaleY: this.weaponScale * 2.1,
      angle: 18,
      duration: 520,
      ease: 'Back.easeOut',
    });
    this.sparks.explode(18, d.x, d.y - 14);
    this.tweens.add({
      targets: this.dummyC,
      alpha: 0,
      y: d.y - 6,
      duration: 320,
      ease: 'Quad.easeIn',
      onComplete: () => this.dummyC.setVisible(false),
    });
    const result: ArenaResult = {
      timeSec: this.elapsed,
      hits: this.hits,
      damage: this.totalDamage,
      dirX: this.koDir.x,
      dirY: this.koDir.y,
    };
    this.time.delayedCall(1050, () => {
      if (this.scene.isActive()) this.hooks.onResult(result);
    });
  }

  private restartMatch(): void {
    this.tweens.killTweensOf(this.dummyC);
    for (const a of this.arrows) a.fx.destroy();
    this.resetState();
    this.dummyC.setVisible(true).setAlpha(1).setPosition(DUMMY_START.x, DUMMY_START.y);
    this.dummySprite.clearTint().setRotation(0);
    this.playerC.setPosition(PLAYER_START.x, PLAYER_START.y);
    this.weaponSprite.setAlpha(1);
    this.weaponSprite.setDepth(13).setAngle(0).setScale(this.weaponScale);
    this.cameras.main.setZoom(1);
    this.joyId = null;
    this.joyVec = { x: 0, y: 0 };
    this.joyBase = { x: JOY.x, y: JOY.y };
    this.drawJoyBase(JOY.x, JOY.y);
    this.drawKnob(JOY.x, JOY.y);
  }

  /* ---------- Hình ảnh ---------- */

  private updateVisuals(dt: number): void {
    this.playerC.setPosition(Math.round(this.player.x), Math.round(this.player.y));
    this.dummyC.setPosition(Math.round(this.dummy.x), Math.round(this.dummy.y));

    this.body.setTexture(this.walkFrame ? 'hero1' : 'hero0');
    const ax = Math.cos(this.aimAngle);
    if (Math.abs(ax) > 0.15) this.body.setFlipX(ax < 0);

    // Đòn đâm / bắn: lao nhẹ người và vũ khí về trước
    let lungeOff = 0;
    if (this.lunge.t > 0) {
      const p = 1 - this.lunge.t / this.lunge.dur;
      lungeOff = Math.sin(Math.min(1, p) * Math.PI) * 9;
    }
    let handX = this.player.x + ax * (5 + lungeOff);
    let handY = this.player.y - 6 + Math.sin(this.aimAngle) * (1.5 + lungeOff);
    let wRot = this.aimAngle + Math.PI / 2;
    let wScale = this.weaponScale;
    if (this.swing) {
      const p = 1 - this.swing.t / this.swing.dur;
      const pose = weaponPose(this.weapon.kind, this.swing.anim, p);
      const c = Math.cos(this.swing.base);
      const s = Math.sin(this.swing.base);
      wRot = this.swing.base + Math.PI / 2 + pose.rot;
      handX += c * pose.forward - s * pose.side;
      handY += s * pose.forward + c * pose.side;
      wScale *= pose.scale;
    } else if (this.spin.t > 0) {
      const total = this.weapon.kind === 'axe' || this.weapon.kind === 'trident' ? 0.34 : 0.42;
      const p = 1 - this.spin.t / total;
      wRot = this.spin.base + Math.PI / 2 + p * Math.PI * 4;
    } else {
      // Nhịp thở nhẹ của vũ khí khi đứng yên.
      wRot += Math.sin(this.elapsed * 3) * 0.05;
      handY += Math.sin(this.elapsed * 3) * 0.6;
    }
    // Bản vẽ vũ khí bay từ khung vẽ vào tay sau khi vào trận.
    const flyPos = this.fly?.step(dt, handX, handY, wRot);
    if (flyPos) {
      this.weaponSprite
        .setPosition(Math.round(flyPos.x), Math.round(flyPos.y))
        .setRotation(flyPos.rot)
        .setScale(flyPos.scale);
    } else {
      if (this.fly) {
        this.fly = null;
        this.weaponSprite.setScale(this.weaponScale);
      }
      this.weaponSprite.setPosition(Math.round(handX), Math.round(handY)).setRotation(wRot).setScale(wScale);
    }

    // Ẩn mình: mờ đi; bất tử khi né: nhấp nháy.
    let alpha = 1;
    if (this.hidden > 0) alpha = 0.5;
    else if (this.invuln > 0) alpha = 0.6 + 0.35 * Math.sin(this.elapsed * 45);
    this.playerC.setAlpha(alpha);
    this.weaponSprite.setAlpha(alpha);
  }

  private updateHud(): void {
    const d = this.dummy;

    // Thanh máu hình nộm: ngắn và mỏng hơn
    this.hpG.clear();
    this.hpG.fillStyle(0x120e24, 0.75);
    this.hpG.fillRect(192, 14, 96, 6);
    this.hpG.lineStyle(1, 0x8a78d6, 0.65);
    this.hpG.strokeRect(192, 14, 96, 6);
    const frac = clamp(d.hp / d.maxHp, 0, 1);
    const col = frac > 0.5 ? 0x69d17a : frac > 0.25 ? 0xf0c45c : 0xe2574c;
    if (frac > 0) {
      this.hpG.fillStyle(col, 1);
      this.hpG.fillRect(193, 15, Math.max(0, Math.round(94 * frac)), 4);
    }

    this.timerText.setText(`${this.elapsed.toFixed(1)}s`);

    // Hồi chiêu
    this.cdG.clear();
    for (let i = 0; i < this.kit.length; i++) {
      const b = BTN_LAYOUT[i];
      const def = this.kit[i];
      const rem = this.cds[i];
      if (rem > 0) {
        const total = def.cd(this.stats);
        const f = clamp(rem / total, 0, 1);
        this.cdG.fillStyle(0x0a0816, 0.55);
        this.cdG.slice(b.x, b.y, b.r - 1, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f, false);
        this.cdG.fillPath();
        this.cdTexts[i].setFontSize(i === 0 ? 11 : 9).setText(rem >= 1 ? rem.toFixed(0) : rem.toFixed(1));
      } else {
        const label = skillLabel(def.name);
        if (this.cdTexts[i].text !== label) {
          this.cdTexts[i].setFontSize(skillFontSize(i, label)).setText(label);
        }
      }
    }

    for (let i = 0; i < ITEM_IDS.length; i++) {
      const b = ITEM_BTN_LAYOUT[i];
      const id = ITEM_IDS[i];
      const rem = this.itemCds[id];
      if (rem > 0) {
        const f = clamp(rem / ITEM_INFO[id].cd, 0, 1);
        this.cdG.fillStyle(0x0a0816, 0.68);
        this.cdG.slice(b.x, b.y, b.r - 1, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f, false);
        this.cdG.fillPath();
        this.itemCdTexts[i].setText(rem >= 1 ? rem.toFixed(0) : rem.toFixed(1)).setVisible(true);
      } else if (this.itemCdTexts[i].visible) {
        this.itemCdTexts[i].setVisible(false);
      }
    }
  }

  private afterimage(x: number, y: number): void {
    const img = this.add
      .image(Math.round(x), Math.round(y), this.walkFrame ? 'hero1' : 'hero0')
      .setOrigin(0.5, 1)
      .setTint(0x8fe8ff)
      .setAlpha(0.45)
      .setDepth(9.5);
    this.tweens.add({ targets: img, alpha: 0, duration: 170, onComplete: () => img.destroy() });
  }
}
