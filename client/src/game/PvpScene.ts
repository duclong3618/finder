import Phaser from 'phaser';
import {
  CANVAS_SIZE,
  GRIP,
  KIND_INFO,
  KIND_PASSIVE,
  clamp,
  moveSpeed,
  skillEffectOf,
  skillKit,
  type SkillDef,
  type WeaponKind,
  type WeaponStats,
} from '../../../shared/weapon';
import {
  ITEM_IDS,
  ITEM_INFO,
  type ItemCounts,
} from '../../../shared/items';
import {
  ARENA_H,
  ARENA_W,
  MATCH_TIME,
  PVP_SPAWN,
  normalizeMode,
  teamOfSeat,
  unpackWeaponRgba,
  type GameMode,
  WEAPON_PIXELS,
  type EndMsg,
  type MatchPlayerInit,
  type NetEvent,
  type SeatSnap,
  type SnapMsg,
  type StartMsg,
} from '../../../shared/pvp';
import {
  getMap,
  normalizeMapId,
  segmentHitsObstacle,
  type MapId,
  type ObstacleDef,
} from '../../../shared/maps';
import type { OnlineSession } from '../net/online';
import {
  drawMapBushes,
  drawMapProps,
  makeBannerTexture,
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
  VIEW_H,
  clampJoyBase,
  haptic,
  hitIndex,
  skillFontSize,
  skillLabel,
} from './touch';
import { HitFeel } from './hitFeel';
import { UltShow } from './ultShow';
import { WeaponFly, type FlySource } from './weaponFly';
import { setMusic, sfx } from './sound';
import { punchZoom } from './punchZoom';
import { weaponPose, type WeaponAnim } from './weaponAnim';
import { Pet } from './pet';
import { addWeather } from './weather';
import { applyHeroTint } from './customize';
import { saveReplay, type ReplayFrame } from './replay';

export interface PvpSceneData {
  session: OnlineSession;
  start: StartMsg;
  snap?: SnapMsg | null;
  /** Gọi khi trận kết thúc: số đạo cụ còn lại của bạn (để trừ vào túi). */
  onLeftItems?: (left: ItemCounts) => void;
  /** Vị trí thẻ vũ khí trên màn hình để bản vẽ bay vào tay khi vào trận. */
  flyFrom?: FlySource | null;
}

const FONT = '"Courier New", ui-monospace, monospace';

function textStyle(
  size: number,
  color: string,
  stroke = '#141022',
): Phaser.Types.GameObjects.Text.TextStyle {
  return {
    fontFamily: FONT,
    fontSize: `${size}px`,
    fontStyle: 'bold',
    color,
    stroke,
    strokeThickness: 2,
  };
}

interface Fighter {
  init: MatchPlayerInit;
  c: Phaser.GameObjects.Container;
  body: Phaser.GameObjects.Image;
  weapon: Phaser.GameObjects.Image;
  /** Cỡ vũ khí khi cầm trong tay. */
  weaponScale: number;
  /** Đang bay từ thẻ vũ khí vào tay (chỉ người chơi của máy này). */
  fly: WeaponFly | null;
  /** Vị trí/hướng đang hiển thị. */
  x: number;
  y: number;
  aim: number;
  /** Vị trí/hướng đích từ máy chủ. */
  tx: number;
  ty: number;
  taim: number;
  hp: number;
  cds: [number, number, number, number];
  dashing: boolean;
  walkFrame: number;
  walkT: number;
  walkToggle: number;
  swing: { t: number; dur: number; base: number; anim: WeaponAnim } | null;
  spin: { t: number; base: number } | null;
  flash: number;
  afterT: number;
  hidden: boolean;
  /** Đang núp trong bụi cỏ (ẩn với đối thủ). */
  bushHidden: boolean;
  /** Bị Pháp sư trúng đòn, đi chậm tạm thời. */
  slow: number;
  fireGlow?: Phaser.GameObjects.Image | null;
  /** Đấu đội: 0 = Xanh, 1 = Đỏ. Hỗn chiến: số ghế (mỗi người một phe). */
  team: number;
  invuln: boolean;
  items: ItemCounts;
  itemCds: ItemCounts;
}

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Sân đấu online 1v1 / 2v2 / hỗn chiến: hiển thị theo gói tin máy chủ, gửi thao tác lên máy chủ. */
export class PvpScene extends Phaser.Scene {
  private session!: OnlineSession;
  private start!: StartMsg;
  private initialSnap: SnapMsg | null = null;
  private onLeftItems?: (left: ItemCounts) => void;
  private keyItems: Phaser.Input.Keyboard.Key[] = [];
  private itemCdTexts: Phaser.GameObjects.Text[] = [];
  private itemCountTexts: Phaser.GameObjects.Text[] = [];
  private fighters: Fighter[] = [];
  private mySeat = 0;
  private myTeam = 0;
  private mode: GameMode = 'team';
  private myStats!: WeaponStats;
  private myKind: WeaponKind = 'sword';
  private kit: SkillDef[] = [];
  private arrows: ArrowFx[] = [];
  private myName = '';
  private oppName = '';

  private lastSnap: SnapMsg | null = null;
  private firstSnap = true;
  private ended = false;
  private matchTime = 0;
  private mapId: MapId = 'arena';
  private obstacles: ObstacleDef[] = [];
  private flySource: FlySource | null = null;

  private sparks!: Phaser.GameObjects.Particles.ParticleEmitter;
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
  private winnerSeat: number | null = null;
  private winnerZoom = 0;
  private eventQueue: NetEvent[] = [];
  /** Còn trong khoảng này (giây) sau khi có chiêu cuối ra đòn: đòn trúng kế tiếp là của chiêu cuối. */
  private ultHitWindow = 0;

  private joyId: number | null = null;
  private joyBase = { x: JOY.x, y: JOY.y };
  private joyVec = { x: 0, y: 0 };
  private keys: Record<string, Phaser.Input.Keyboard.Key> = {};
  private keySkills: Phaser.Input.Keyboard.Key[] = [];
  private sendT = 0;
  private lastSent = { x: 99, y: 99 };
  private pet: Pet | null = null;
  private replayFrames: ReplayFrame[] = [];
  private stepT = 0;

  constructor() {
    super('pvp');
  }

  init(data: PvpSceneData): void {
    this.session = data.session;
    this.start = data.start;
    this.initialSnap = data.snap ?? null;
    this.onLeftItems = data.onLeftItems;
    this.flySource = data.flyFrom ?? null;
  }

  create(): void {
    setMusic('arena');
    for (const f of this.fighters) if (f) f.fireGlow?.destroy();
    this.fighters = [];
    this.lastSnap = null;
    this.firstSnap = true;
    this.ended = false;
    this.matchTime = this.start.matchTime ?? 0;
    this.cdTexts = [];
    this.keySkills = [];
    this.keyItems = [];
    this.itemCdTexts = [];
    this.itemCountTexts = [];
    this.ultHitWindow = 0;
    this.joyId = null;
    this.joyBase = { x: JOY.x, y: JOY.y };
    this.joyVec = { x: 0, y: 0 };
    this.lastSent = { x: 99, y: 99 };

    const map = getMap(normalizeMapId(this.start.mapId));
    this.mapId = map.id;
    this.obstacles = map.obstacles;

    makeGlowTexture(this);
    makeBannerTexture(this);
    makeGround(this, this.mapId);
    makeHeroTextures(this);
    makePillarTexture(this);
    makeFlameTextures(this);
    makeShadowTexture(this);
    makePxTexture(this);
    this.makeRingTexture();

    this.cameras.main.setBounds(0, 0, ARENA_W, ARENA_H);
    this.cameras.main.setBackgroundColor('#12101f');
    this.cameras.main.roundPixels = true;

    this.add.image(0, 0, `ground-${this.mapId}`).setOrigin(0, 0).setDepth(0);

    // Huy hiệu giữa sân phát sáng nhẹ, nhịp thở chậm
    const emblemGlow = this.add
      .image(ARENA_W / 2, ARENA_H / 2, 'glow')
      .setTint(map.glow)
      .setScale(3.4, 1.9)
      .setAlpha(0.09)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(1);
    this.tweens.add({
      targets: emblemGlow,
      alpha: 0.16,
      duration: 2400,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    // Cờ treo tường trên
    this.add.image(140, 2, 'banner').setOrigin(0.5, 0).setScale(0.55).setDepth(3);
    this.add.image(ARENA_W - 140, 2, 'banner').setOrigin(0.5, 0).setScale(0.55).setDepth(3);

    const pillars: [number, number][] = [
      [46, 74],
      [594, 74],
      [46, 322],
      [594, 322],
    ];
    pillars.forEach(([px, py], i) => {
      this.add.image(px, py, 'pillar').setOrigin(0.5, 1).setDepth(4);
      this.wobbleFlame(px, py - 28, i);
      // Quầng lửa ấm quanh bát lửa
      const glow = this.add
        .image(px, py - 28, 'glow')
        .setTint(0xffa24a)
        .setScale(1.9)
        .setAlpha(0.34)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(5);
      this.tweens.add({
        targets: glow,
        scaleX: 2.1,
        scaleY: 2.1,
        alpha: 0.5,
        duration: 620 + i * 90,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    });

    // Vật cản của bản đồ + bụi cỏ để núp
    drawMapProps(this, this.mapId);
    drawMapBushes(this, this.mapId);

    // Hạt lửa than bay lên khắp sân
    this.add
      .particles(0, 0, 'px', {
        x: { min: 34, max: ARENA_W - 34 },
        y: { min: ARENA_H - 34, max: ARENA_H - 20 },
        lifespan: { min: 1700, max: 3200 },
        speedY: { min: -28, max: -12 },
        speedX: { min: -8, max: 8 },
        scale: { start: 1.2, end: 0 },
        alpha: { start: 0.5, end: 0 },
        tint: [0xffd35c, 0xff9d3c, 0x8fe8ff],
        frequency: 240,
        quantity: 1,
        blendMode: Phaser.BlendModes.ADD,
      })
      .setDepth(3);

    this.mode = normalizeMode(this.start.mode);
    const players = [...this.start.players].sort((a, b) => a.seat - b.seat);
    const me = players.find((p) => p.id === this.session.sessionId) ?? players[0];
    this.mySeat = me.seat;
    this.myTeam = this.teamOf(me.seat);
    this.myStats = me.stats;
    this.myKind = me.weapon.kind;
    this.kit = skillKit(this.myKind);
    this.arrows = [];
    const mates = players.filter((p) => p.seat !== me.seat && this.teamOf(p.seat) === this.myTeam);
    const foes = players.filter((p) => this.teamOf(p.seat) !== this.myTeam);
    this.myName = [me.name, ...mates.map((m) => m.name)].join(' + ');
    this.oppName =
      this.mode === 'ffa'
        ? `Hỗn chiến · ${foes.length} đối thủ`
        : this.mode === 'survival'
          ? `Sinh tồn · ${foes.length} đối thủ`
          : foes.map((p) => p.name).join(' + ') || 'Đối thủ';

    for (const init of players) this.buildFighter(init);

    this.sparks = this.add
      .particles(0, 0, 'px', {
        lifespan: 240,
        speed: { min: 30, max: 95 },
        angle: { min: 0, max: 360 },
        scale: { start: 1.5, end: 0 },
        gravityY: 140,
        emitting: false,
        tint: [0xffffff, 0xffe28a],
      })
      .setDepth(15);

    this.buildHud();
    this.bindInput();
    const myFighter = this.fighters[this.mySeat];
    if (myFighter) applyHeroTint(myFighter.body);
    addWeather(this, this.mapId);
    this.pet = new Pet(this, myFighter?.x ?? 130, (myFighter?.y ?? 200) + 8);
    this.replayFrames = [];

    // Camera luôn canh giữa hai người chơi để cả hai cùng trong khung hình.
    this.cameras.main.centerOn(ARENA_W / 2, ARENA_H / 2);

    if (this.initialSnap) this.onSnap(this.initialSnap);

    const sink = {
      pushSnap: (s: SnapMsg): void => this.onSnap(s),
      pushEvents: (evs: NetEvent[]): void => this.onEvents(evs),
      showEnd: (e: EndMsg): void => this.onEnd(e),
    };
    this.session.scene = sink;
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      if (this.session.scene === sink) this.session.scene = null;
    });
  }

  /** Phe của một ghế theo chế độ trận hiện tại. */
  private teamOf(seat: number): number {
    return teamOfSeat(seat, this.mode);
  }

  /** Màu vòng sáng dưới chân theo phe. */
  private seatColor(seat: number): number {
    if (this.mode !== 'team') return [0x3ec6b3, 0xe2574c, 0xf0c45c, 0xc07bff][this.teamOf(seat) % 4];
    return this.teamOf(seat) === this.myTeam ? 0x3ec6b3 : 0xe2574c;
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

  private makeRingTexture(): void {
    const tex = this.textures.createCanvas('ring', 26, 12);
    if (!tex) return;
    const g = tex.getContext();
    g.fillStyle = '#ffffff';
    for (let a = 0; a < Math.PI * 2; a += 0.08) {
      g.fillRect(Math.round(12.5 + Math.cos(a) * 11.5), Math.round(5.5 + Math.sin(a) * 4.5), 2, 2);
    }
    tex.refresh();
  }

  private fighter(seat: number): Fighter {
    return this.fighters[seat];
  }

  private buildFighter(init: MatchPlayerInit): void {
    const seat = init.seat;
    const texKey = `w${seat}`;
    const c2d = document.createElement('canvas');
    c2d.width = CANVAS_SIZE;
    c2d.height = CANVAS_SIZE;
    const rgba = unpackWeaponRgba(init.weapon.bytes) ?? new Uint8Array(WEAPON_PIXELS * 4);
    const img = new ImageData(new Uint8ClampedArray(rgba), CANVAS_SIZE, CANVAS_SIZE);
    c2d.getContext('2d')?.putImageData(img, 0, 0);
    this.textures.addCanvas(texKey, c2d);

    const c = this.add.container(0, 0).setDepth(10 + seat);
    const shadow = this.add.image(0, -1, 'shadow').setScale(1.05, 0.8);
    const ring = this.add
      .image(0, 1, 'ring')
      .setTint(this.seatColor(seat))
      .setAlpha(0.85);
    const body = this.add.image(0, 0, 'hero0').setOrigin(0.5, 1);
    c.add([shadow, ring, body]);

    const weapon = this.add
      .image(0, 0, texKey)
      .setOrigin(GRIP.x / CANVAS_SIZE, GRIP.y / CANVAS_SIZE)
      .setDepth(13);
    const targetLen = Math.max(12, init.stats.range - 6);
    const weaponScale = clamp(targetLen / Math.max(1, init.weapon.lengthPx), 0.18, 2.6);
    weapon.setScale(weaponScale);

    const spawn = PVP_SPAWN[seat] ?? PVP_SPAWN[0];
    this.fighters[seat] = {
      init,
      c,
      body,
      weapon,
      weaponScale,
      fly: seat === this.mySeat && this.flySource ? new WeaponFly(this, this.flySource, weaponScale) : null,
      x: spawn.x,
      y: spawn.y,
      aim: spawn.aim,
      tx: spawn.x,
      ty: spawn.y,
      taim: spawn.aim,
      hp: init.hp,
      cds: [0, 0, 0, 0],
      dashing: false,
      walkFrame: 0,
      walkT: 0,
      walkToggle: 0,
      swing: null,
      spin: null,
      flash: 0,
      afterT: 0,
      hidden: false,
      bushHidden: false,
      slow: 0,
      team: this.teamOf(seat),
      invuln: false,
      items: { ...init.items },
      itemCds: { dodge: 0, hide: 0, potion: 0 },
    };
  }

  /* ---------- Giao diện ---------- */

  private truncate(s: string, n: number): string {
    return s.length > n ? `${s.slice(0, n - 1)}…` : s;
  }

  private buildHud(): void {
    this.hud = this.add.container(0, 0).setScrollFactor(0).setDepth(100);
    this.hudG = this.add.graphics();
    this.hpG = this.add.graphics();
    this.hud.add([this.hudG, this.hpG]);

    const left = this.add
      .text(12, 5, `BẠN · ${this.truncate(this.myName, 16)}`, textStyle(8, '#3ec6b3'))
      .setOrigin(0, 0);
    const right = this.add
      .text(468, 5, this.truncate(this.oppName, 18), textStyle(8, '#ff8a80'))
      .setOrigin(1, 0);
    this.timerText = this.add.text(240, 5, '2:00', textStyle(10, '#f0c45c')).setOrigin(0.5, 0);
    this.hud.add([left, right, this.timerText]);

    // Chỉ số vũ khí gọn ở góc trái
    const s = this.myStats;
    const info = KIND_INFO[this.myKind];
    const l1 = this.add.text(8, 33, `${info.icon} ${info.name.toUpperCase()}`, textStyle(7, '#f0c45c'));
    const l2 = this.add.text(
      8,
      43,
      `Tầm ${Math.round(s.range)} · Hồi ${s.cooldown.toFixed(2)}s · ST ${Math.round(s.damage)} · Chạy ${Math.round(moveSpeed(s, this.myKind))}`,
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

    // Nút đạo cụ: Né, Núp, Thuốc — nhỏ, ở góc trên phải.
    ITEM_BTN_LAYOUT.forEach((b, i) => {
      const info = ITEM_INFO[ITEM_IDS[i]];
      g.fillStyle(0x142234, 0.68);
      g.fillCircle(b.x, b.y, b.r);
      g.lineStyle(1.5, 0x5fd6ff, 0.9);
      g.strokeCircle(b.x, b.y, b.r);
      const keyT = this.add.text(b.x, b.y, info.icon, textStyle(10, '#bfefff')).setOrigin(0.5);
      const nm = this.add.text(b.x, b.y + b.r + 2, info.name, textStyle(6, '#d9f6ff')).setOrigin(0.5, 0);
      this.hud.add([keyT, nm]);
    });
    this.itemCountTexts = ITEM_IDS.map((_, i) => {
      const b = ITEM_BTN_LAYOUT[i];
      const t = this.add
        .text(b.x + b.r - 2, b.y - b.r + 2, '0', textStyle(8, '#f0c45c'))
        .setOrigin(0.5);
      this.hud.add(t);
      return t;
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
      this.tryItem(item);
      return;
    }
    const skill = hitIndex(p.x, p.y, BTN_LAYOUT, 6);
    if (skill >= 0) this.trySkill(skill);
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

  private trySkill(i: number): void {
    if (this.ended) return;
    const mine = this.fighter(this.mySeat);
    if (!mine || mine.cds[i] > 0) {
      haptic(6);
      return;
    }
    const b = BTN_LAYOUT[i];
    this.flashBtn(b.x, b.y, b.r, i === 3 ? 0xff8ad8 : 0xf0c45c);
    haptic(10);
    this.session.sendSkill(i);
  }

  private tryItem(i: number): void {
    if (this.ended) return;
    const mine = this.fighter(this.mySeat);
    const id = ITEM_IDS[i];
    if (!mine || !id || mine.items[id] <= 0 || mine.itemCds[id] > 0) {
      haptic(6);
      return;
    }
    const b = ITEM_BTN_LAYOUT[i];
    this.flashBtn(b.x, b.y, b.r, 0x5fd6ff);
    haptic(12);
    this.session.sendItem(id);
  }

  private readMove(): { x: number; y: number } {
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
    return { x: mx, y: my };
  }

  /* ---------- Dữ liệu từ máy chủ ---------- */

  private onSnap(s: SnapMsg): void {
    this.lastSnap = s;
    // Ghi lại đoạn cuối trận để xem lại (tối đa 600 khung ≈ 20 giây).
    this.replayFrames.push({ t: s.t, p: s.p.map((q) => (q ? [q[0], q[1], q[2], q[3]] : [])) });
    if (this.replayFrames.length > 600) this.replayFrames.shift();
    this.matchTime = s.t;
    for (const f of this.fighters) {
      const p: SeatSnap | undefined = s.p[f.init.seat];
      if (!p) continue;
      f.tx = p[0];
      f.ty = p[1];
      f.taim = p[2];
      f.hp = p[3];
      f.cds[0] = p[4];
      f.cds[1] = p[5];
      f.cds[2] = p[6];
      f.dashing = p[7] === 1;
      f.cds[3] = p[9] ?? 0;
      f.hidden = p[10] === 1;
      f.bushHidden = p[18] === 1;
      f.invuln = p[11] === 1;
      f.items.dodge = p[12] ?? 0;
      f.items.hide = p[13] ?? 0;
      f.items.potion = p[14] ?? 0;
      f.itemCds.dodge = p[15] ?? 0;
      f.itemCds.hide = p[16] ?? 0;
      f.itemCds.potion = p[17] ?? 0;
      if (this.firstSnap) {
        f.x = f.tx;
        f.y = f.ty;
        f.aim = f.taim;
      }
    }
    if (this.firstSnap) {
      this.firstSnap = false;
      for (const f of this.fighters) {
        f.c.setPosition(Math.round(f.x), Math.round(f.y));
      }
    }
  }

  private onEvents(list: NetEvent[]): void {
    this.eventQueue.push(...list);
  }

  private processEvents(): void {
    const list = this.eventQueue;
    this.eventQueue = [];
    for (const ev of list) {
      if (ev.k === 'slash') {
        const f = this.fighter(ev.seat);
        if (!f) continue;
        const kind = f.init.weapon.kind;
        const dur = ev.ult ? 0.26 : 0.15;
        const anim: WeaponAnim =
          kind === 'axe' || kind === 'mace' ? 'chop' : kind === 'spear' || kind === 'trident' ? 'sweep' : 'slash';
        f.swing = { t: dur, dur, base: ev.angle, anim };
        fxSlash(this, f.x, f.y, ev.angle, ev.reach, ev.half, f.init.weapon.color, kind, ev.ult === true, skillEffectOf(f.init.weapon));
        if (ev.ult) {
          this.cameras.main.shake(150, ev.seat === this.mySeat ? 0.01 : 0.006);
          this.playUlt(f, ev.angle);
        }
      } else if (ev.k === 'thrust') {
        const f = this.fighter(ev.seat);
        if (!f) continue;
        const kind = f.init.weapon.kind;
        const anim: WeaponAnim = kind === 'horse' ? 'ram' : 'thrust';
        f.swing = { t: 0.14, dur: 0.14, base: ev.angle, anim };
        fxThrust(this, f.x, f.y, ev.angle, ev.reach, ev.half, f.init.weapon.color, kind, ev.ult === true, skillEffectOf(f.init.weapon));
        if (ev.ult) {
          this.cameras.main.shake(140, ev.seat === this.mySeat ? 0.009 : 0.005);
          this.playUlt(f, ev.angle);
        }
      } else if (ev.k === 'dash') {
        const f = this.fighter(ev.seat);
        if (!f) continue;
        if (ev.seat === this.mySeat) sfx('dash');
        const kind = f.init.weapon.kind;
        if (kind === 'bow') {
          // Lộn né: chỉ có bụi mờ
          fxBurst(this, f.x, f.y - 8, 0xcfc6ee, 6, 0.8);
        } else if (ev.ult) {
          this.playUlt(f, ev.angle);
          // Ngựa đồng: Vạn Mã Bôn Đằng — lao xuyên qua đối thủ
          const dur = 0.22;
          f.swing = { t: dur, dur, base: ev.angle, anim: 'ram' };
          fxSlash(this, f.x, f.y, ev.angle, Math.max(24, f.init.stats.range + 6), 1.3, f.init.weapon.color, kind, true, skillEffectOf(f.init.weapon));
          fxBurst(this, f.x, f.y - 8, 0xffd76a, 12, 1.5);
          this.cameras.main.shake(150, ev.seat === this.mySeat ? 0.011 : 0.006);
        } else {
          const dashAnim: WeaponAnim = kind === 'horse' ? 'ram' : kind === 'axe' || kind === 'mace' ? 'chop' : 'slash';
          f.swing = { t: 0.16, dur: 0.16, base: ev.angle, anim: dashAnim };
          fxSlash(this, f.x, f.y, ev.angle, Math.max(18, f.init.stats.range), 0.8, f.init.weapon.color, kind, false, skillEffectOf(f.init.weapon));
        }
      } else if (ev.k === 'spin') {
        const f = this.fighter(ev.seat);
        if (!f) continue;
        f.spin = { t: 0.42, base: f.aim };
        fxSpin(this, f.x, f.y, ev.radius, f.init.weapon.color, f.init.weapon.kind, ev.ult === true, skillEffectOf(f.init.weapon));
        if (ev.ult) {
          this.cameras.main.shake(130, 0.007);
          this.playUlt(f, f.aim);
        }
      } else if (ev.k === 'slam') {
        const f = this.fighter(ev.seat);
        if (!f) continue;
        f.swing = { t: 0.34, dur: 0.34, base: f.aim, anim: 'slam' };
        fxSlam(this, ev.x, ev.y - 4, ev.radius, f.init.weapon.color, f.init.weapon.kind, skillEffectOf(f.init.weapon));
        this.cameras.main.shake(170, ev.seat === this.mySeat ? 0.012 : 0.007);
        if (this.kit[3]?.ult) this.playUlt(f, 0);
      } else if (ev.k === 'shot') {
        const f = this.fighter(ev.seat);
        if (!f) continue;
        const kind = f.init.weapon.kind;
        const anim: WeaponAnim = kind === 'mage' ? 'cast' : 'shoot';
        f.swing = { t: 0.16, dur: 0.16, base: ev.angle, anim };
        const ox = ev.x + Math.cos(ev.angle) * 14;
        const oy = ev.y - 6 + Math.sin(ev.angle) * 10;
        this.arrows.push(
          spawnArrow(this, ox, oy, ev.angle, ev.speed, ev.dist, f.init.weapon.color, ev.ult === true, kind, skillEffectOf(f.init.weapon)),
        );
        if (ev.ult) {
          this.cameras.main.shake(110, 0.007);
          this.playUlt(f, ev.angle);
        }
      } else if (ev.k === 'rain') {
        const f = this.fighter(ev.seat);
        if (!f) continue;
        fxRain(this, ev.x, ev.y, ev.radius, ev.delay, f.init.weapon.color, f.init.weapon.kind, skillEffectOf(f.init.weapon));
        if (this.kit[3]?.ult) this.playUlt(f, -Math.PI / 2);
      } else if (ev.k === 'hit') {
        const f = this.fighter(ev.target);
        if (!f) continue;
        const isMageHit = this.fighters.some(
          (q) => q && this.teamOf(q.init.seat) !== f.team && q.init.weapon.kind === 'mage',
        );
        if (isMageHit) {
          f.slow = KIND_PASSIVE.mageSlowDur;
          fxFireHit(this, ev.x, ev.y - 10, f.init.weapon.color);
        }
        if (f.fireGlow) {
          f.fireGlow.destroy();
          f.fireGlow = null;
        }
        f.flash = 0.09;
        if (ev.amount >= 25) sfx('heavy');
        f.body.setTintFill(0xffffff);
        this.sparks.explode(6, ev.x, ev.y - 14);
        fxHitSpark(this, ev.x, ev.y - 14, f.init.weapon.color, skillEffectOf(f.init.weapon));
        this.hitFeel.trigger({
          tint: f.body,
          x: ev.x,
          y: ev.y - 14,
          amount: ev.amount,
          flash: f.flash,
          onFlashEnd: () => {
            if (f.body.active) f.body.clearTint();
          },
        });
        // Chiêu cuối trúng thì punch-zoom nhẹ; đòn thường thì không.
        if (this.ultHitWindow > 0) {
          this.ultHitWindow = 0;
          punchZoom(this, 1.16);
        }
        if (ev.target === this.mySeat) {
          this.cameras.main.shake(70, 0.004);
          haptic(28);
        }
      } else if (ev.k === 'item') {
        const f = this.fighter(ev.seat);
        if (!f) continue;
        if (ev.item === 'dodge') {
          f.flash = 0.08;
          fxDodge(this, ev.x, ev.y, ev.angle ?? f.aim + Math.PI);
        } else if (ev.item === 'hide') {
          fxHide(this, ev.x, ev.y);
          this.floatText('Ẩn mình', ev.x, ev.y - 30, '#c9b8ff');
        } else {
          fxPotion(this, ev.x, ev.y);
          const heal = ev.heal ?? 0;
          this.floatText(heal > 0 ? `+${heal}` : 'Thuốc', ev.x, ev.y - 30, '#8ff29c');
        }
      }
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

  private playUlt(f: Fighter, angle: number): void {
    this.ultHitWindow = 0.7;
    const canvas = document.createElement('canvas');
    canvas.width = CANVAS_SIZE;
    canvas.height = CANVAS_SIZE;
    const rgba = unpackWeaponRgba(f.init.weapon.bytes) ?? new Uint8Array(WEAPON_PIXELS * 4);
    canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(rgba), CANVAS_SIZE, CANVAS_SIZE), 0, 0);
    const targetLen = Math.max(12, f.init.stats.range - 6);
    const scale = clamp(targetLen / Math.max(1, f.init.weapon.lengthPx), 0.18, 2.6);
    this.ultShow.play({
      canvas,
      color: f.init.weapon.color,
      name: skillKit(f.init.weapon.kind)[3]?.name ?? 'Chiêu cuối',
      x: f.x,
      y: f.y,
      aim: angle,
      scale,
    }, `${this.matchTime.toFixed(2)}-${f.init.seat}`);
  }

  private onEnd(_e: EndMsg): void {
    if (this.replayFrames.length >= 10) {
      saveReplay({ mapId: this.mapId, frames: this.replayFrames.slice(), seats: this.start.players.length });
    }
    if (_e.reason === 'ko') sfx('boom');
    this.ultHitWindow = 0;
    this.ended = true;
    this.koSlow = 0.6;
    this.winnerSeat = _e.winnerTeam === null ? null : this.fighters.find((f) => f && f.team === _e.winnerTeam)?.init.seat ?? null;
    this.winnerZoom = this.winnerSeat !== null ? 1.0 : 0;
    if (this.winnerSeat !== null) {
      this.cameras.main.zoomTo(1.18, 200, 'Quad.easeOut');
      const w = this.fighter(this.winnerSeat);
      if (w) {
        w.weapon.setDepth(60);
        this.tweens.add({
          targets: w.weapon,
          scaleX: w.weapon.scaleX * 2.1,
          scaleY: w.weapon.scaleY * 2.1,
          angle: w.weapon.angle + 18,
          duration: 550,
          ease: 'Back.easeOut',
        });
        this.cameras.main.pan(w.x, w.y, 550, 'Quad.easeOut');
      }
    }
    this.lastSent = { x: 0, y: 0 };
    this.eventQueue = [];
    this.hitFeel?.reset();
    this.ultShow?.reset();
    this.koSlow = 0;
    this.winnerSeat = null;
    this.winnerZoom = 0;
    this.session.sendInput(0, 0);
    const mine = this.fighter(this.mySeat);
    if (mine) this.onLeftItems?.({ ...mine.items });
  }

  /* ---------- Vòng lặp ---------- */

  update(_time: number, delta: number): void {
    const rawDt = Math.min(delta / 1000, 0.05);
    if (this.ultHitWindow > 0) this.ultHitWindow = Math.max(0, this.ultHitWindow - rawDt);
    const dt = this.hitFeel.tick(this.koSlow > 0 ? rawDt * 0.28 : rawDt);
    if (this.koSlow > 0) this.koSlow = Math.max(0, this.koSlow - rawDt);
    if (this.winnerZoom > 0) {
      this.winnerZoom = Math.max(0, this.winnerZoom - rawDt);
      if (this.winnerZoom === 0) this.tweens.add({ targets: this.cameras.main, zoom: 1, duration: 260, ease: 'Sine.easeOut' });
    }

    // Gửi hướng di chuyển lên máy chủ (khi đổi hướng hoặc nhắc lại mỗi 0.5 giây)
    this.sendT += dt;
    const mv = this.ended ? { x: 0, y: 0 } : this.readMove();
    const changed = Math.abs(mv.x - this.lastSent.x) > 0.02 || Math.abs(mv.y - this.lastSent.y) > 0.02;
    if (changed && this.sendT > 0.03) {
      this.session.sendInput(mv.x, mv.y);
      this.lastSent = { x: mv.x, y: mv.y };
      this.sendT = 0;
    } else if (this.sendT > 0.5) {
      this.session.sendInput(mv.x, mv.y);
      this.lastSent = { x: mv.x, y: mv.y };
      this.sendT = 0;
    }

    if (!this.ended && this.keySkills.length >= 8) {
      for (let i = 0; i < 4; i++) {
        if (
          Phaser.Input.Keyboard.JustDown(this.keySkills[i]) ||
          Phaser.Input.Keyboard.JustDown(this.keySkills[i + 4])
        ) {
          this.trySkill(i);
        }
      }
      for (let i = 0; i < this.keyItems.length; i++) {
        if (Phaser.Input.Keyboard.JustDown(this.keyItems[i])) this.tryItem(i);
      }
    }

    for (const a of this.arrows) {
      const px = a.x;
      const py = a.y;
      a.step(dt);
      if (this.obstacles.length && segmentHitsObstacle(px, py, a.x, a.y, 3, this.obstacles)) {
        a.destroy();
        a.dead = true;
      }
    }
    if (this.arrows.length) this.arrows = this.arrows.filter((a) => !a.dead);

    const k = 1 - Math.exp(-dt * 20);
    if (dt > 0) this.processEvents();
    for (const f of this.fighters) this.updateFighter(f, dt, k);
    const mine = this.fighter(this.mySeat);
    if (mine) {
      this.pet?.update(mine.x, mine.y, dt);
      // Tiếng bước chân khi người chơi của máy này đi lại.
      if (!this.ended && (Math.abs(mv.x) > 0.1 || Math.abs(mv.y) > 0.1)) {
        this.stepT -= dt;
        if (this.stepT <= 0) {
          this.stepT = 0.26;
          sfx('step');
        }
      } else {
        this.stepT = 0;
      }
    }
    this.updateCamera(dt);
    this.updateHud();
  }

  private updateCamera(dt: number): void {
    if (this.winnerZoom > 0) return;
    const list = this.fighters.filter((f): f is Fighter => !!f);
    if (!list.length) return;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const f of list) {
      minX = Math.min(minX, f.x);
      maxX = Math.max(maxX, f.x);
      minY = Math.min(minY, f.y);
      maxY = Math.max(maxY, f.y);
    }
    const cam = this.cameras.main;
    const tx = clamp((minX + maxX) / 2 - VIEW_W / 2, 0, ARENA_W - VIEW_W);
    const ty = clamp((minY + maxY) / 2 - VIEW_H / 2, 0, ARENA_H - VIEW_H);
    const t = Math.min(1, dt * 6);
    cam.scrollX += (tx - cam.scrollX) * t;
    cam.scrollY += (ty - cam.scrollY) * t;
  }

  private updateFighter(f: Fighter, dt: number, k: number): void {
    const prevX = f.x;
    const prevY = f.y;
    f.x += (f.tx - f.x) * k;
    f.y += (f.ty - f.y) * k;
    f.aim += wrapAngle(f.taim - f.aim) * Math.min(1, k * 1.6);

    const moved = Math.hypot(f.x - prevX, f.y - prevY) > 0.15;
    if (moved || f.dashing) {
      f.walkT += dt;
      if (f.walkT >= 0.12) {
        f.walkT = 0;
        f.walkFrame = f.walkToggle = 1 - f.walkToggle;
      }
    } else {
      f.walkFrame = 0;
      f.walkT = 0;
    }

    if (f.swing) {
      f.swing.t -= dt;
      if (f.swing.t <= 0) f.swing = null;
    }
    if (f.spin) {
      f.spin.t -= dt;
      if (f.spin.t <= 0) f.spin = null;
    }
    if (f.flash > 0) {
      f.flash -= dt;
      if (f.flash <= 0) f.body.clearTint();
    }
    if (f.dashing) {
      f.afterT -= dt;
      if (f.afterT <= 0) {
        f.afterT = 0.035;
        this.afterimage(f.x, f.y, f.walkFrame);
      }
    }

    if (f.slow > 0) f.slow = Math.max(0, f.slow - dt);
    f.c.setPosition(Math.round(f.x), Math.round(f.y));
    const showFire = f.slow > 0 && Math.floor(this.matchTime * 12) % 2 === 0;
    if (showFire) {
      if (!f.fireGlow) {
        f.fireGlow = this.add.image(0, -8, 'glow').setTint(0xff8c42).setScale(0.7).setAlpha(0.5).setBlendMode(Phaser.BlendModes.ADD).setDepth(12);
      }
      f.fireGlow.setPosition(Math.round(f.x), Math.round(f.y) - 8);
    } else if (f.slow <= 0 && f.fireGlow) {
      f.fireGlow.destroy();
      f.fireGlow = null;
    }
    f.body.setTexture(f.walkFrame ? 'hero1' : 'hero0');
    const ax = Math.cos(f.aim);
    if (Math.abs(ax) > 0.15) f.body.setFlipX(ax < 0);

    let handX = f.x + ax * 5;
    let handY = f.y - 6 + Math.sin(f.aim) * 1.5;
    let wRot = f.aim + Math.PI / 2;
    let wScale = f.weaponScale;
    if (f.swing) {
      const p = clamp(1 - f.swing.t / f.swing.dur, 0, 1);
      const pose = weaponPose(f.init.weapon.kind, f.swing.anim, p);
      const base = f.swing.base;
      const c = Math.cos(base);
      const s = Math.sin(base);
      wRot = f.swing.base + Math.PI / 2 + pose.rot;
      handX += c * pose.forward - s * pose.side;
      handY += s * pose.forward + c * pose.side;
      wScale *= pose.scale;
    } else if (f.spin) {
      const p = clamp(1 - f.spin.t / 0.42, 0, 1);
      wRot = f.spin.base + Math.PI / 2 + p * Math.PI * 4;
      // Nhịp thở nhẹ của vũ khí khi đứng yên.
    } else {
      wRot += Math.sin(this.matchTime * 3 + f.init.seat) * 0.05;
      handY += Math.sin(this.matchTime * 3 + f.init.seat) * 0.6;
    }
    // Bản vẽ vũ khí bay từ thẻ trong sảnh chờ vào tay khi vào trận.
    const flyPos = f.fly?.step(dt, handX, handY, wRot);
    if (flyPos) {
      f.weapon
        .setPosition(Math.round(flyPos.x), Math.round(flyPos.y))
        .setRotation(flyPos.rot)
        .setScale(flyPos.scale);
    } else {
      if (f.fly) {
        f.fly = null;
        f.weapon.setScale(f.weaponScale);
      }
      f.weapon.setPosition(Math.round(handX), Math.round(handY)).setRotation(wRot).setScale(wScale);
    }

    // Ẩn mình: gần như tàng hình với đối thủ; núp bụi: đối thủ không thấy, đồng đội thấy mờ.
    const isAlly = f.team === this.myTeam;
    let alpha = 1;
    if (f.hidden) alpha = isAlly ? 0.55 : 0.14;
    else if (f.bushHidden) alpha = f.init.seat === this.mySeat ? 0.65 : isAlly ? 0.5 : 0;
    else if (f.invuln) alpha = 0.6 + 0.35 * Math.sin(this.matchTime * 45);
    const visible = alpha > 0.01;
    f.c.setAlpha(alpha).setVisible(visible);
    f.weapon.setAlpha(alpha).setVisible(visible);
  }

  private updateHud(): void {
    this.hpG.clear();
    const mine = this.fighter(this.mySeat);
    const allies = this.fighters.filter((f) => !!f && f.init.seat !== this.mySeat && f.team === this.myTeam);
    const foes = this.fighters.filter((f) => !!f && f.team !== this.myTeam);

    const drawBar = (x: number, y: number, w: number, h: number, hp: number, maxHp: number, flip: boolean): void => {
      this.hpG.fillStyle(0x120e24, 0.85);
      this.hpG.fillRect(x, y, w, h);
      this.hpG.lineStyle(1, 0x8a78d6, 0.8);
      this.hpG.strokeRect(x, y, w, h);
      const frac = clamp(hp / Math.max(1, maxHp), 0, 1);
      const col = frac > 0.5 ? 0x69d17a : frac > 0.25 ? 0xf0c45c : 0xe2574c;
      const fw = Math.round((w - 4) * frac);
      if (fw > 0) {
        this.hpG.fillStyle(col, 1);
        this.hpG.fillRect(flip ? x + 2 + (w - 4 - fw) : x + 2, y + 2, fw, h - 4);
      }
    };
    if (mine) drawBar(12, 19, 196, 10, mine.hp, mine.init.maxHp, false);
    allies.forEach((f, i) => drawBar(12, 33 + i * 10, 150, 7, f.hp, f.init.maxHp, false));
    foes.forEach((f, i) => {
      if (i === 0) drawBar(272, 19, 196, 10, f.hp, f.init.maxHp, true);
      else drawBar(318, 33 + (i - 1) * 10, 150, 7, f.hp, f.init.maxHp, true);
    });

    const remain = Math.max(0, MATCH_TIME - this.matchTime);
    const mm = Math.floor(remain / 60);
    const ss = Math.floor(remain % 60);
    this.timerText.setText(`${mm}:${ss.toString().padStart(2, '0')}`);

    this.cdG.clear();
    if (mine) {
      for (let i = 0; i < this.kit.length; i++) {
        const b = BTN_LAYOUT[i];
        const def = this.kit[i];
        const rem = mine.cds[i];
        if (rem > 0) {
          const total = def.cd(this.myStats);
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
        const count = mine.items[id];
        this.itemCountTexts[i].setText(`${count}`);
        this.itemCountTexts[i].setColor(count > 0 ? '#f0c45c' : '#6d6490');
        const rem = mine.itemCds[id];
        if (count <= 0) {
          // Hết đạo cụ mang theo: làm tối nút để biết bấm cũng không dùng được.
          this.cdG.fillStyle(0x0a0816, 0.66);
          this.cdG.fillCircle(b.x, b.y, b.r);
        }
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
  }

  /* ---------- Hiệu ứng ---------- */

  private afterimage(x: number, y: number, frame: number): void {
    const img = this.add
      .image(Math.round(x), Math.round(y), frame ? 'hero1' : 'hero0')
      .setOrigin(0.5, 1)
      .setTint(0x8fe8ff)
      .setAlpha(0.4)
      .setDepth(9.5);
    this.tweens.add({ targets: img, alpha: 0, duration: 170, onComplete: () => img.destroy() });
  }
}
