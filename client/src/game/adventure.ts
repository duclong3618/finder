// Chế độ "Đánh quái": 4 chức nghiệp, 15 vũ khí, quái theo đợt, bản đồ Đảo Dung Nham (offline).
import Phaser from 'phaser';
import { makePixelTexture } from './pixelArt';
import {
  BTN_LAYOUT,
  JOY,
  VIEW_W,
  VIEW_H,
  hitIndex,
  clampJoyBase,
  haptic,
  skillFontSize,
  skillLabel,
} from './touch';
import { addRun } from './rank';
import { setMusic, sfx } from './sound';
import { buildMap, ring, slash, burst, trail } from './vfx';
import { HitFeel } from './hitFeel';
import { UltShow } from './ultShow';
import { weaponPose, type WeaponAnim } from './weaponAnim';
import { Pet } from './pet';
import { applyHeroTint } from './customize';

type Kind = 'arc' | 'shot' | 'dash' | 'area';
interface Skill { name: string; kind: Kind; dmg: number; r: number; cd: number; color: number; n?: number }
const S = (name: string, kind: Kind, dmg: number, r: number, cd: number, color: number, n = 1): Skill =>
  ({ name, kind, dmg, r, cd, color, n });

const CLASSES = {
  sword: { name: 'Kiếm sĩ', hp: 160, speed: 82, body: '#c0453a', skills: [
    S('Chém', 'arc', 18, 34, 420, 0xffffff), S('Lướt', 'dash', 24, 30, 2500, 0x8fd3ff),
    S('Xoáy', 'arc', 34, 56, 5000, 0xffd166), S('Địa chấn', 'arc', 90, 100, 14000, 0xff7b39)] },
  bow: { name: 'Cung thủ', hp: 100, speed: 96, body: '#3f8f4f', skills: [
    S('Bắn', 'shot', 14, 6, 380, 0xfff1b8), S('Lộn né', 'dash', 8, 20, 2000, 0xa8e6a1),
    S('Tên chùm', 'shot', 14, 6, 4500, 0xfff1b8, 5), S('Mưa tên', 'area', 75, 64, 13000, 0xffe27a)] },
  mage: { name: 'Pháp sư', hp: 115, speed: 80, body: '#5a4fcf', skills: [
    S('Cầu lửa', 'shot', 17, 10, 500, 0xff8c42), S('Dịch chuyển', 'dash', 0, 20, 3000, 0xc9a7ff),
    S('Vòng băng', 'arc', 26, 68, 5500, 0x9be7ff), S('Thiên thạch', 'area', 110, 70, 15000, 0xff5d3a)] },
  rogue: { name: 'Sát thủ', hp: 95, speed: 108, body: '#2f3340', skills: [
    S('Đâm', 'arc', 13, 26, 250, 0xe0e0ff), S('Ám bộ', 'dash', 40, 26, 2800, 0xb388ff),
    S('Phóng dao', 'shot', 16, 6, 4000, 0xdfe8f2, 3), S('Loạn trảm', 'arc', 80, 70, 12000, 0xff4d6d)] },
};
type ClassId = keyof typeof CLASSES;

// dmg / cd / tầm: được cái này thì mất cái kia
const WEAPONS: { cls: ClassId; name: string; dmg: number; cd: number; reach: number; blade: string; shape?: string[] }[] = [
  { cls: 'sword', name: 'Trường kiếm', dmg: 1, cd: 1, reach: 1, blade: '#dfe8f2' },
  { cls: 'sword', name: 'Rìu chiến', dmg: 1.35, cd: 1.3, reach: 0.95, blade: '#b0673a' },
  { cls: 'bow', name: 'Cung dài', dmg: 1.2, cd: 1.2, reach: 1.2, blade: '#d8a15c' },
  { cls: 'bow', name: 'Nỏ liên', dmg: 0.75, cd: 0.7, reach: 0.85, blade: '#8d99ae' },
  { cls: 'mage', name: 'Trượng lửa', dmg: 1.15, cd: 1.1, reach: 1, blade: '#ff8c42' },
  { cls: 'mage', name: 'Sách băng', dmg: 0.85, cd: 0.8, reach: 1.1, blade: '#9be7ff' },
  { cls: 'sword', name: 'Giáo dài', dmg: 0.95, cd: 1.1, reach: 1.35, blade: '#cfd8e3',
    shape: ['......ww', '......ww', '.....k..', '....k...', '...k....', '..k.....', '.k......', 'k.......'] },
  { cls: 'sword', name: 'Dao găm', dmg: 0.65, cd: 0.6, reach: 0.75, blade: '#e8f1ff',
    shape: ['........', '........', '.....ww.', '....www.', '..kwww..', '...kw...', '..kk....', '.kk.....'] },
  { cls: 'bow', name: 'Phi tiêu', dmg: 0.7, cd: 0.65, reach: 0.8, blade: '#b8c0cc',
    shape: ['...ww...', '...ww...', '...ww...', 'wwwkkwww', 'wwwkkwww', '...ww...', '...ww...', '...ww...'] },
  { cls: 'bow', name: 'Súng hỏa mai', dmg: 1.55, cd: 1.6, reach: 1.1, blade: '#6c7280',
    shape: ['........', '.......w', '.....www', '...wwww.', '..kwww..', '.kkk....', 'kkk.....', 'kk......'] },
  { cls: 'mage', name: 'Ngọc sấm', dmg: 1.3, cd: 1.35, reach: 1.05, blade: '#ffe45e',
    shape: ['...ww...', '..wwww..', '.wwwwww.', '.wwwwww.', '..wwww..', '...ww...', '..kkkk..', '.kkkkkk.'] },
  { cls: 'mage', name: 'Đũa phép', dmg: 0.7, cd: 0.65, reach: 0.9, blade: '#ff8fd8',
    shape: ['......w.', '.....www', '......w.', '....k...', '...k....', '..k.....', '.k......', 'k.......'] },
  { cls: 'mage', name: 'Trượng phép', dmg: 1.08, cd: 1.05, reach: 1.15, blade: '#d79cff',
    shape: ['...ww...', '..wwww..', '.wwwwww.', '..wkkw..', '...kk...', '...kk...', '..kkkk..', '..kkkk..'] },
  { cls: 'rogue', name: 'Song đao', dmg: 1, cd: 0.9, reach: 1, blade: '#c9d6ff' },
  { cls: 'rogue', name: 'Liềm xích', dmg: 1.25, cd: 1.3, reach: 1.3, blade: '#9aa5b1',
    shape: ['..wwww..', '.ww..ww.', '.....kw.', '....k...', '...k....', '..k.....', '.k......', 'k.......'] },
];

const HERO = ['..hhhh..', '.hhhhhh.', '.hsssss.', '.sesses.', '..ssss..', '.bbbbbb.', 'sbbbbbbs', '.bbbbbb.', '..k..k..', '..k..k..'];
const BLADE = ['......ww', '.....www', '....www.', '...www..', 'k.www...', '.kww....', '.kk.....', 'kk.k....'];
const MOBS = {
  slime: { hp: 40, speed: 34, dmg: 8, scale: 2, c: '#5fd06a', rows: ['...gg...', '..gggg..', '.gggggg.', '.gkggkg.', 'gggggggg', 'gggggggg'] },
  bat: { hp: 24, speed: 62, dmg: 6, scale: 2, c: '#9b5de5', rows: ['g......g', 'gg.gg.gg', 'gggggggg', '.gkggkg.', '...gg...'] },
  golem: { hp: 420, speed: 24, dmg: 22, scale: 4, c: '#8a7f8d', rows: ['..gggg..', '..kggk..', 'gggggggg', 'gg.gg.gg', 'gg.gg.gg', '..g..g..'] },
  skeleton: { hp: 55, speed: 44, dmg: 11, scale: 2, c: '#e8e4d0', rows: ['..gggg..', '..kggk..', '...gg...', '.gggggg.', '...gg...', '..g..g..'] },
  spider: { hp: 18, speed: 82, dmg: 5, scale: 2, c: '#c0392b', rows: ['g..gg..g', '.ggkkgg.', 'g.gggg.g', '.gggggg.', 'g..gg..g', '........'] },
  imp: { hp: 45, speed: 30, dmg: 10, scale: 2, c: '#ff7043', rows: ['g......g', '.gggggg.', '.gkggkg.', '..gggg..', '.gggggg.', '..g..g..'] },
  king: { hp: 520, speed: 30, dmg: 18, scale: 5, c: '#2ecc71', rows: ['g.g..g.g', 'gggggggg', '.gggggg.', 'ggkggkgg', 'gggggggg', 'gggggggg'] },
  dragon: { hp: 650, speed: 36, dmg: 24, scale: 5, c: '#e53935', rows: ['g......g', 'gg.gg.gg', 'gggkkggg', '.gggggg.', '..gggg..', '.g....g.'] },
};

interface Mob { img: Phaser.GameObjects.Image; hp: number; type: keyof typeof MOBS; hit: number }
interface Shot { img: Phaser.GameObjects.Arc; vx: number; vy: number; dmg: number; r: number; life: number }

class Adventure extends Phaser.Scene {
  private hero?: Phaser.GameObjects.Image;
  private held!: Phaser.GameObjects.Image;
  private w = WEAPONS[0];
  private mobs: Mob[] = [];
  private shots: Shot[] = [];
  private cds = [0, 0, 0, 0];
  private labels: Phaser.GameObjects.Text[] = [];
  private hud!: Phaser.GameObjects.Text;
  private weaponCanvas!: HTMLCanvasElement;
  private hitFeel!: HitFeel;
  private ultShow!: UltShow;
  private koSlow = 0;
  private winnerZoom = 0;
  private hp = 0;
  private wave = 0;
  private kills = 0;
  private dir = { x: 1, y: 0 };
  private atk: { t: number; dur: number; anim: WeaponAnim; base: number } | null = null;
  private pet: Pet | null = null;
  private joy = { id: -1, x: JOY.x, y: JOY.y, dx: 0, dy: 0 };
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;

  constructor() { super('adventure'); }

  private text(x: number, y: number, s: string, size = 10) {
    return this.add.text(x, y, s, { fontFamily: 'monospace', fontSize: `${size}px`, color: '#fff', stroke: '#141022', strokeThickness: 3 }).setOrigin(0.5).setDepth(20);
  }

  create(): void {
    setMusic('adventure');
    buildMap(this);
    this.keys = this.input.keyboard!.addKeys('W,A,S,D,J,K,L,U') as Record<string, Phaser.Input.Keyboard.Key>;
    this.text(240, 50, 'CHỌN CHỨC NGHIỆP & VŨ KHÍ', 14);
    const rows: Record<ClassId, number> = { sword: 0, bow: 0, mage: 0, rogue: 0 };
    WEAPONS.forEach((w, i) => {
      const t = this.text(90 + ['sword', 'bow', 'mage', 'rogue'].indexOf(w.cls) * 118 - 27, 88 + rows[w.cls]++ * 45, `${CLASSES[w.cls].name}\n${w.name}`, 10)
        .setAlign('center').setBackgroundColor('#2a2350').setPadding(14, 6).setInteractive();
      t.once('pointerdown', () => this.begin(i));
    });
  }

  private begin(i: number): void {
    this.children.list.filter((o) => o instanceof Phaser.GameObjects.Text).forEach((o) => o.destroy());
    this.hitFeel = new HitFeel(this);
    this.ultShow = new UltShow(this);
    this.hitFeel.reset();
    this.ultShow.reset();
    this.koSlow = 0;
    this.winnerZoom = 0;
    this.w = WEAPONS[i];
    const c = CLASSES[this.w.cls];
    makePixelTexture(this, 'adv-hero', HERO, { h: '#3a2a20', s: '#f2c29b', e: '#141022', b: c.body, k: '#141022' });
    makePixelTexture(this, 'adv-weapon', this.w.shape ?? BLADE, { w: this.w.blade, k: '#6b4423' });
    this.weaponCanvas = document.createElement('canvas');
    this.weaponCanvas.width = 8;
    this.weaponCanvas.height = 8;
    const wctx = this.weaponCanvas.getContext('2d')!;
    wctx.fillStyle = this.w.blade;
    wctx.fillRect(1, 1, 6, 6);
    for (const [id, m] of Object.entries(MOBS)) makePixelTexture(this, id, m.rows, { g: m.c, k: '#141022' });
    this.hero = this.add.image(240, 140, 'adv-hero').setScale(2.4).setDepth(5);
    applyHeroTint(this.hero);
    this.held = this.add.image(252, 140, 'adv-weapon').setScale(1.8).setDepth(6);
    this.atk = null;
    this.pet = new Pet(this, 226, 148);
    this.hp = c.hp;
    this.hud = this.text(240, 12, '');
    this.add.circle(JOY.x, JOY.y, JOY.r, 0xffffff, 0.08).setStrokeStyle(1.2, 0xffffff, 0.22).setDepth(15);
    BTN_LAYOUT.forEach((b, k) => {
      this.add.circle(b.x, b.y, b.r, c.skills[k].color, 0.16).setStrokeStyle(1.2, c.skills[k].color, 0.7).setDepth(15);
      const label = skillLabel(c.skills[k].name);
      this.labels[k] = this.text(b.x, b.y, label, skillFontSize(k, label))
        .setLineSpacing(-1);
    });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      const k = hitIndex(p.x, p.y, BTN_LAYOUT);
      if (k >= 0) this.cast(k);
      else if (p.x < VIEW_W / 2) Object.assign(this.joy, clampJoyBase(p.x, p.y), { id: p.id, dx: 0, dy: 0 });
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (p.id !== this.joy.id) return;
      const dx = p.x - this.joy.x, dy = p.y - this.joy.y, d = Math.max(JOY.max, Math.hypot(dx, dy));
      this.joy.dx = dx / d; this.joy.dy = dy / d;
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (p.id === this.joy.id) Object.assign(this.joy, { id: -1, dx: 0, dy: 0 });
    });
    this.nextWave();
  }

  private nextWave(): void {
    this.wave++;
    this.hp = Math.min(CLASSES[this.w.cls].hp, this.hp + CLASSES[this.w.cls].hp * 0.3);
    const pool: Mob['type'][] = (['slime', 'bat', 'skeleton', 'spider', 'imp'] as const).slice(0, Math.min(5, this.wave));
    const list: Mob['type'][] = Array.from({ length: 2 + this.wave }, (_, i) => pool[i % pool.length]);
    if (this.wave % 3 === 0) list.push((['golem', 'king', 'dragon'] as const)[(this.wave / 3 - 1) % 3]);
    list.forEach((type, i) => {
      const img = this.add.image(i % 2 ? 40 : 440, 50 + Math.random() * 190, type).setScale(MOBS[type].scale).setDepth(4);
      this.mobs.push({ img, type, hp: MOBS[type].hp * (1 + this.wave * 0.12), hit: 1000 });
    });
  }

  private hurt(x: number, y: number, r: number, dmg: number): boolean {
    const ult = this.cds[3] > 0;
    let any = false;
    for (const m of [...this.mobs]) {
      if (Phaser.Math.Distance.Between(x, y, m.img.x, m.img.y) > r + m.img.displayWidth / 2) continue;
      any = true;
      m.hp -= dmg;
      burst(this, m.img.x, m.img.y, 0xffffff, 4, 16);
      this.hitFeel.trigger({
        tint: m.img,
        x: m.img.x,
        y: m.img.y,
        amount: dmg,
        ult,
        flash: 0.07,
        onFlashEnd: () => {
          if (m.img.active) m.img.clearTint();
        },
      });
      if (m.hp <= 0) { burst(this, m.img.x, m.img.y, Phaser.Display.Color.HexStringToColor(MOBS[m.type].c).color, 22, 40); m.img.destroy(); this.mobs.splice(this.mobs.indexOf(m), 1); this.kills++; }
    }
    return any;
  }

  private cast(k: number): void {
    const h = this.hero;
    if (!h || this.hp <= 0 || this.cds[k] > 0) return;
    const s = CLASSES[this.w.cls].skills[k];
    if (k === 3) {
      this.ultShow.play({
        canvas: this.weaponCanvas,
        color: s.color,
        name: s.name,
        x: h.x,
        y: h.y,
        scale: 1,
      });
    }
    this.cds[k] = s.cd * this.w.cd;
    haptic();
    const near = [...this.mobs].sort((a, b) => Phaser.Math.Distance.BetweenPoints(h, a.img) - Phaser.Math.Distance.BetweenPoints(h, b.img))[0];
    const a = near && s.kind !== 'dash' ? Math.atan2(near.img.y - h.y, near.img.x - h.x) : Math.atan2(this.dir.y, this.dir.x);
    const dmg = s.dmg * this.w.dmg, r = s.r * this.w.reach;
    // Động tác vũ khí theo nghề và kiểu chiêu.
    const cls = this.w.cls;
    const anim: WeaponAnim =
      s.kind === 'arc' ? (cls === 'mage' ? 'cast' : 'slash')
        : s.kind === 'dash' ? 'ram'
          : s.kind === 'area' ? (cls === 'bow' ? 'shoot' : cls === 'mage' ? 'cast' : 'slam')
            : cls === 'mage' ? 'cast' : 'shoot';
    this.atk = { t: 0.2, dur: 0.2, anim, base: a };
    if (s.kind === 'arc') {
      const off = k === 0 ? 22 : 0, x = h.x + Math.cos(a) * off, y = h.y + Math.sin(a) * off;
      if (k === 0) slash(this, h.x, h.y, a, r, s.color); else ring(this, x, y, r, s.color);
      this.hurt(x, y, r, dmg);
    } else if (s.kind === 'dash') {
      ring(this, h.x, h.y, 14, s.color);
      h.x = Phaser.Math.Clamp(h.x + Math.cos(a) * 70, 28, 452);
      h.y = Phaser.Math.Clamp(h.y + Math.sin(a) * 70, 40, 244);
      ring(this, h.x, h.y, r, s.color); this.hurt(h.x, h.y, r, dmg);
    } else if (s.kind === 'area') {
      const x = near?.img.x ?? h.x, y = near?.img.y ?? h.y;
      ring(this, x, y, 8, s.color);
      this.time.delayedCall(450, () => { ring(this, x, y, r, s.color); this.hurt(x, y, r, dmg); this.cameras.main.shake(150, 0.01); });
    } else {
      sfx('shot');
      for (let i = 0; i < s.n!; i++) {
        const b = a + (i - (s.n! - 1) / 2) * 0.22;
        const img = this.add.circle(h.x, h.y, s.r / 2, s.color).setDepth(7);
        this.shots.push({ img, vx: Math.cos(b) * 260, vy: Math.sin(b) * 260, dmg, r: s.r, life: 0.8 * this.w.reach });
      }
    }
  }

  update(_t: number, ms: number): void {
    const rawDt = Math.min(ms, 50) / 1000;
    const dt = this.hitFeel.tick(this.koSlow > 0 ? rawDt * 0.28 : rawDt);
    if (this.koSlow > 0) this.koSlow = Math.max(0, this.koSlow - rawDt);
    if (this.winnerZoom > 0) {
      this.winnerZoom = Math.max(0, this.winnerZoom - rawDt);
      if (this.winnerZoom === 0) this.tweens.add({ targets: this.cameras.main, zoom: 1, duration: 260, ease: 'Sine.easeOut' });
    }
    const h = this.hero;
    if (!h || this.hp <= 0) return;
    const c = CLASSES[this.w.cls], K = this.keys;
    let x = this.joy.dx + Number(K.D.isDown) - Number(K.A.isDown);
    let y = this.joy.dy + Number(K.S.isDown) - Number(K.W.isDown);
    const len = Math.hypot(x, y);
    if (len > 0.1) {
      x /= Math.max(1, len); y /= Math.max(1, len);
      this.dir = { x, y };
      h.x = Phaser.Math.Clamp(h.x + x * c.speed * dt, 28, 452);
      h.y = Phaser.Math.Clamp(h.y + y * c.speed * dt, 40, 244);
      h.setFlipX(x < 0);
    }
    // Vũ khí trên tay: nghiêng và đưa ra trước theo động tác.
    let heldX = h.x + (h.flipX ? -12 : 12);
    let heldY = h.y + 2;
    let heldRot = 0;
    let heldScale = 1.8;
    if (this.atk) {
      this.atk.t -= dt;
      if (this.atk.t <= 0) {
        this.atk = null;
      } else {
        const p = 1 - this.atk.t / this.atk.dur;
        const pk = this.w.cls === 'rogue' ? 'sword' : this.w.cls;
        const pose = weaponPose(pk, this.atk.anim, p);
        heldRot = pose.rot * 0.7;
        heldX += Math.cos(this.atk.base) * pose.forward;
        heldY += Math.sin(this.atk.base) * pose.forward;
        heldScale *= pose.scale;
      }
    }
    this.held.setPosition(heldX, heldY).setFlipX(h.flipX).setAngle((heldRot * 180) / Math.PI).setScale(heldScale);
    this.pet?.update(h.x, h.y, dt, h.flipX ? 16 : -16, 12);
    [K.J, K.K, K.L, K.U].forEach((key, i) => key.isDown && this.cast(i));
    this.cds = this.cds.map((v, i) => {
      const n = Math.max(0, v - ms);
      const label = skillLabel(c.skills[i].name);
      this.labels[i]
        .setFontSize(n > 600 ? (i === 0 ? 9 : 8) : skillFontSize(i, label))
        .setText(n > 600 ? String(Math.ceil(n / 1000)) : label);
      return n;
    });
    for (const s of [...this.shots]) {
      s.img.x += s.vx * dt; s.img.y += s.vy * dt; s.life -= dt;
      trail(this, s.img.x, s.img.y, s.img.radius, s.img.fillColor);
      if (this.hurt(s.img.x, s.img.y, s.r, s.dmg) || s.life <= 0) { s.img.destroy(); this.shots.splice(this.shots.indexOf(s), 1); }
    }
    // Đứng trên hố lửa thì mất máu
    if (Math.hypot(h.x - 130, (h.y - 90) * 2) < 22 || Math.hypot(h.x - 340, (h.y - 190) * 2) < 26) this.hp -= 14 * dt;
    for (const m of this.mobs) {
      const d = MOBS[m.type], a = Math.atan2(h.y - m.img.y, h.x - m.img.x);
      const dist = Phaser.Math.Distance.BetweenPoints(h, m.img);
      m.hit += ms;
      if ((m.type === 'imp' || m.type === 'dragon') && m.hit > 2200 && dist > 40) {
        m.hit = 0;
        const fire = this.add.circle(m.img.x, m.img.y, 5, 0xff5a14).setDepth(9);
        this.tweens.add({ targets: fire, x: h.x, y: h.y, duration: 800, onComplete: () => {
          if (Phaser.Math.Distance.BetweenPoints(h, fire) < 16) this.hp -= d.dmg;
          ring(this, fire.x, fire.y, 14, 0xff5a14);
          fire.destroy();
        } });
      }
      if (dist > 14) { m.img.x += Math.cos(a) * d.speed * dt; m.img.y += Math.sin(a) * d.speed * dt; }
      else if (m.hit > 900) { sfx('hit'); m.hit = 0; this.hp -= d.dmg; this.cameras.main.shake(80, 0.006); }
    }
    this.hud.setText(`${c.name} · HP ${Math.max(0, Math.ceil(this.hp))} · Đợt ${this.wave}`);
    if (this.hp <= 0) {
      sfx('lose');
      this.koSlow = 0.6;
      this.winnerZoom = 1.0;
      this.tweens.add({ targets: this.cameras.main, zoom: 1.25, duration: 260, ease: 'Quad.easeOut' });
      this.held.setDepth(60);
      this.tweens.add({ targets: this.held, scaleX: 4, scaleY: 4, angle: 18, duration: 550, ease: 'Back.easeOut' });
      addRun({ cls: c.name, weapon: this.w.name, wave: this.wave, kills: this.kills });
      this.text(240, 130, `Bạn gục ở đợt ${this.wave}\nChạm để chơi lại`, 16).setAlign('center');
      this.time.delayedCall(600, () => this.input.once('pointerdown', () => {
        this.mobs = []; this.shots = []; this.cds = [0, 0, 0, 0]; this.wave = 0; this.kills = 0; this.hero = undefined;
        this.input.removeAllListeners();
        ['adv-hero', 'adv-weapon', ...Object.keys(MOBS)].forEach((k) => this.textures.remove(k));
        this.scene.restart();
      }));
    } else if (!this.mobs.length) this.nextWave();
  }
}

// Gắn nút vào sảnh; chế độ này chạy trong lớp phủ riêng.
const btn = document.createElement('button');
btn.className = 'btn big';
btn.textContent = '⚔ Đánh quái';
btn.onclick = () => {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;inset:0;z-index:999;background:#12101f;touch-action:none';
  document.body.appendChild(host);
  // Bật lớp in-battle để màn hình dọc hiện lời nhắc xoay ngang như sân đấu.
  document.body.classList.add('in-battle');
  const game = new Phaser.Game({
    type: Phaser.AUTO, parent: host, width: VIEW_W, height: VIEW_H, pixelArt: true,
    audio: { noAudio: true }, input: { activePointers: 4 },
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH }, scene: [Adventure],
  });
  const close = document.createElement('button');
  close.textContent = '✕';
  close.className = 'btn small';
  close.style.cssText = 'position:absolute;top:max(8px, env(safe-area-inset-top));left:max(8px, env(safe-area-inset-left));min-width:40px;min-height:40px;z-index:5';
  close.onclick = () => {
    game.destroy(true);
    host.remove();
    document.body.classList.remove('in-battle');
    setMusic('lobby');
  };
  host.appendChild(close);
};
document.querySelector('.lobby-actions')?.appendChild(btn);
