import { Room, type Client } from 'colyseus';
import {
  analyzeWeaponPixels,
  BODY_RADIUS,
  clamp,
  modifyDamage,
  modifyKnockback,
  moveSpeed,
  normalizeKind,
  skillKit,
  skillReach,
  type WeaponKind,
  type WeaponStats,
} from '../../shared/weapon';
import {
  DEFAULT_MAP_ID,
  getMap,
  normalizeMapId,
  resolveCircle,
  segmentHitsObstacle,
  type MapId,
} from '../../shared/maps';
import {
  ARENA_H,
  ARENA_W,
  TICK_MS,
  RECONNECT_SECONDS,
  PVP_BOUNDS,
  PVP_SPAWN,
  MATCH_TIME,
  distToSegment,
  hitCone,
  nextAim,
  normalizeMove,
  normalizeName,
  normalizeSkillIndex,
  MAX_WEAPON_PACKED,
  unpackWeaponRgba,
  type EndMsg,
  type EndReason,
  type LobbyMsg,
  type LobbyPlayer,
  type MatchPlayerInit,
  type NetEvent,
  type NetWeapon,
  type Phase,
  type ResumeMsg,
  type SeatSnap,
  type SnapMsg,
  type StartMsg,
} from '../../shared/pvp';
import {
  carryItems,
  ITEM_IDS,
  ITEM_INFO,
  ITEM_TUNING,
  levelDmgMul,
  levelHpMul,
  normalizeItemCounts,
  normalizeItemId,
  normalizeLevel,
  type ItemCounts,
  type ItemId,
} from '../../shared/items';
import { makeRoomCode, registerRoomCode, unregisterRoomCode } from './registry';

interface RoomPlayer {
  id: string;
  seat: number;
  name: string;
  level: number;
  items: ItemCounts;
  kind: WeaponKind;
  ready: boolean;
  connected: boolean;
  weapon: NetWeapon | null;
}

interface SimPlayer {
  id: string;
  seat: number;
  name: string;
  level: number;
  kind: WeaponKind;
  weapon: NetWeapon;
  stats: WeaponStats;
  items: ItemCounts;
  itemCds: Record<ItemId, number>;
  /** Thời gian còn ẩn mình (giây). */
  hidden: number;
  /** Thời gian còn bất tử do lộn né (giây). */
  invuln: number;
  x: number;
  y: number;
  aim: number;
  hp: number;
  maxHp: number;
  kx: number;
  ky: number;
  inX: number;
  inY: number;
  cds: number[];
  dash: {
    t: number;
    dur: number;
    dx: number;
    dy: number;
    speed: number;
    dmg: number;
    kb: number;
    halfWidth: number;
    hit: boolean;
  } | null;
  spin: { t: number } | null;
  swing: { t: number } | null;
}

/** Đạn bay (tên của Cung thủ). */
interface Proj {
  seat: number;
  kind: WeaponKind;
  x: number;
  y: number;
  dx: number;
  dy: number;
  speed: number;
  left: number;
  halfWidth: number;
  dmg: number;
  kb: number;
  pierce: boolean;
  hit: boolean;
  dead: boolean;
}

/** Vùng mưa tên chờ rơi. */
interface Rain {
  seat: number;
  t: number;
  x: number;
  y: number;
  radius: number;
  dmg: number;
  kb: number;
  done: boolean;
}

const DASH_DURATION = 0.14;
const SPIN_DURATION = 0.42;

function round(v: number, step: number): number {
  return Math.round(v * step) / step;
}

/**
 * Phòng đấu 1v1: tối đa 2 người.
 * Máy chủ quyết định vị trí, sát thương và hồi chiêu; máy người chơi chỉ gửi thao tác.
 */
export class DuelRoom extends Room {
  private code = '';
  private hostId = '';
  private phase: Phase = 'lobby';
  private mapId: MapId = DEFAULT_MAP_ID;
  private players = new Map<string, RoomPlayer>();
  /** Theo ghế: [ghế 0, ghế 1]. */
  private sim: (SimPlayer | null)[] = [null, null];
  private projs: Proj[] = [];
  private rains: Rain[] = [];
  private matchTime = 0;
  private lastEnd: EndMsg | null = null;

  onCreate(): void {
    this.maxClients = 2;
    this.code = makeRoomCode();
    registerRoomCode(this.code, this.roomId);
    this.setTimestep((dt) => this.tick(dt), TICK_MS);
    this.bindMessages();
  }

  onDispose(): void {
    unregisterRoomCode(this.code);
  }

  /* ---------- Vòng đời kết nối ---------- */

  onJoin(
    client: Client,
    options: { name?: string; level?: unknown; items?: unknown; mapId?: unknown } | undefined,
  ): void {
    const seat = this.freeSeat();
    const name = normalizeName(options?.name);
    this.players.set(client.sessionId, {
      id: client.sessionId,
      seat,
      name,
      level: normalizeLevel(options?.level),
      items: normalizeItemCounts(options?.items),
      kind: 'sword',
      ready: false,
      connected: true,
      weapon: null,
    });
    if (!this.hostId) {
      this.hostId = client.sessionId;
      // Chủ phòng chọn bản đồ khi tạo phòng.
      this.mapId = normalizeMapId(options?.mapId);
    }
    if (this.phase !== 'lobby') {
      // Người mới vào khi trận trước đã xong / đang dở: đưa phòng về sảnh chờ.
      this.phase = 'lobby';
      this.clearMatch();
      for (const p of this.players.values()) p.ready = false;
    }
    this.broadcastLobby();
  }

  onDrop(client: Client): void {
    const p = this.players.get(client.sessionId);
    if (p) {
      p.connected = false;
      const sim = this.sim[p.seat];
      if (sim) {
        sim.inX = 0;
        sim.inY = 0;
      }
    }
    // Giữ ghế một lúc để người chơi kịp vào lại.
    this.allowReconnection(client, RECONNECT_SECONDS);
    if (this.phase === 'lobby') this.broadcastLobby();
  }

  onReconnect(client: Client): void {
    const p = this.players.get(client.sessionId);
    if (!p) return;
    p.connected = true;
    // Gửi trạng thái sau một nhịp ngắn để máy khách kịp gắn lại trình nghe tin nhắn.
    setTimeout(() => this.sendStateTo(client), 60);
  }

  /** Gửi trạng thái phòng hiện tại cho một người chơi (lúc vào lại / đồng bộ). */
  private sendStateTo(client: Client): void {
    if (this.phase === 'playing' && this.sim[0] && this.sim[1]) {
      const msg: ResumeMsg = { start: this.startPayload(), snap: this.snapPayload() };
      client.send('resume', msg);
    } else {
      client.send('lobby', this.lobbyState());
      if (this.phase === 'ended' && this.lastEnd) client.send('end', this.lastEnd);
    }
  }

  onLeave(client: Client): void {
    const p = this.players.get(client.sessionId);
    if (!p) return;
    this.players.delete(client.sessionId);
    this.sim[p.seat] = null;

    const rest = [...this.players.values()];
    if (this.hostId === client.sessionId) this.hostId = rest[0]?.id ?? '';
    if (this.phase === 'playing') {
      const other = rest.find((x) => x.seat !== p.seat) ?? rest[0] ?? null;
      this.endMatch(other?.id ?? null, 'forfeit');
      return;
    }
    if (rest.length === 0) return;
    this.broadcastLobby();
  }

  /* ---------- Tin nhắn từ người chơi ---------- */

  private bindMessages(): void {
    this.onMessage('sync', (client) => {
      if (this.players.has(client.sessionId)) this.sendStateTo(client);
    });

    this.onMessage('hello', (client, msg: { name?: string }) => {
      const p = this.players.get(client.sessionId);
      if (!p) return;
      p.name = normalizeName(msg?.name);
      this.broadcastLobby();
    });

    this.onMessage('weapon', (client, msg: { data?: unknown; kind?: unknown }) => {
      const p = this.players.get(client.sessionId);
      if (!p || this.phase !== 'lobby') return;
      const raw = msg?.data;
      if (!(raw instanceof Uint8Array) || raw.length > MAX_WEAPON_PACKED) {
        client.send('toast', { msg: 'Dữ liệu vũ khí không hợp lệ.' });
        return;
      }
      const kind = normalizeKind(msg?.kind);
      const rgba = unpackWeaponRgba(raw);
      const info = rgba ? analyzeWeaponPixels(rgba, kind) : null;
      if (!info || !info.stats || !info.valid) {
        client.send('toast', { msg: 'Vũ khí quá ngắn hoặc thiếu mực.' });
        return;
      }
      p.kind = kind;
      p.weapon = {
        bytes: raw,
        kind,
        stats: info.stats,
        color: info.color,
        lengthPx: info.lengthPx,
      };
      p.ready = false;
      this.broadcastLobby();
    });

    this.onMessage('ready', (client, msg: { value?: boolean }) => {
      const p = this.players.get(client.sessionId);
      if (!p || this.phase !== 'lobby') return;
      p.ready = !!msg?.value && !!p.weapon;
      this.broadcastLobby();
    });

    this.onMessage('map', (client, msg: { id?: unknown }) => {
      if (client.sessionId !== this.hostId || this.phase !== 'lobby') return;
      this.mapId = normalizeMapId(msg?.id);
      this.broadcastLobby();
    });

    this.onMessage('start', (client) => {
      if (client.sessionId !== this.hostId || this.phase !== 'lobby') return;
      const list = [...this.players.values()];
      if (list.length !== 2) {
        client.send('toast', { msg: 'Cần đủ 2 người chơi.' });
        return;
      }
      if (list.some((p) => !p.connected)) {
        client.send('toast', { msg: 'Đối thủ đang mất kết nối.' });
        return;
      }
      if (list.some((p) => !p.weapon)) {
        client.send('toast', { msg: 'Cả hai cần vẽ vũ khí trước.' });
        return;
      }
      if (list.some((p) => !p.ready)) {
        client.send('toast', { msg: 'Cả hai cần bấm Sẵn sàng.' });
        return;
      }
      this.startMatch();
    });

    this.onMessage('input', (client, msg: { x?: unknown; y?: unknown }) => {
      if (this.phase !== 'playing') return;
      const p = this.players.get(client.sessionId);
      const sim = p ? this.sim[p.seat] : null;
      if (!sim || sim.hp <= 0) return;
      const mv = normalizeMove(msg?.x, msg?.y);
      sim.inX = mv.x;
      sim.inY = mv.y;
    });

    this.onMessage('skill', (client, msg: { i?: unknown }) => {
      if (this.phase !== 'playing') return;
      const p = this.players.get(client.sessionId);
      const sim = p ? this.sim[p.seat] : null;
      if (!sim) return;
      const i = normalizeSkillIndex(msg?.i);
      if (i < 0) return;
      this.castSkill(sim, i);
    });

    this.onMessage('item', (client, msg: { id?: unknown }) => {
      if (this.phase !== 'playing') return;
      const p = this.players.get(client.sessionId);
      const sim = p ? this.sim[p.seat] : null;
      if (!sim) return;
      const id = normalizeItemId(msg?.id);
      if (!id) return;
      this.useItem(sim, id);
    });

    this.onMessage('again', (client, msg: { ready?: boolean }) => {
      if (this.phase !== 'ended') return;
      this.phase = 'lobby';
      this.clearMatch();
      for (const p of this.players.values()) p.ready = false;
      const me = this.players.get(client.sessionId);
      if (me && me.weapon && msg?.ready) me.ready = true;
      this.broadcastLobby();
    });
  }

  /* ---------- Sảnh chờ ---------- */

  private freeSeat(): number {
    const used = new Set([...this.players.values()].map((p) => p.seat));
    return used.has(0) ? 1 : 0;
  }

  private lobbyState(): LobbyMsg {
    const players: LobbyPlayer[] = [...this.players.values()]
      .sort((a, b) => a.seat - b.seat)
      .map((p) => ({
        id: p.id,
        seat: p.seat,
        name: p.name,
        level: p.level,
        ready: p.ready,
        connected: p.connected,
        weapon: p.weapon
          ? {
              bytes: p.weapon.bytes,
              kind: p.weapon.kind,
              stats: p.weapon.stats,
              color: p.weapon.color,
              lengthPx: p.weapon.lengthPx,
            }
          : null,
      }));
    return { code: this.code, hostId: this.hostId, phase: this.phase, mapId: this.mapId, players };
  }

  private broadcastLobby(): void {
    this.broadcast('lobby', this.lobbyState());
  }

  /* ---------- Trận đấu ---------- */

  private clearMatch(): void {
    this.sim = [null, null];
    this.projs = [];
    this.rains = [];
    this.matchTime = 0;
    this.lastEnd = null;
  }

  private startPayload(): StartMsg {
    const players: MatchPlayerInit[] = [];
    for (const p of this.sim) {
      if (!p) continue;
      players.push({
        id: p.id,
        seat: p.seat,
        name: p.name,
        level: p.level,
        hp: p.hp,
        maxHp: p.maxHp,
        stats: p.stats,
        weapon: p.weapon,
        items: { ...p.items },
      });
    }
    return { players, matchTime: round(this.matchTime, 100), mapId: this.mapId };
  }

  private snapPayload(): SnapMsg {
    const p: SeatSnap[] = [];
    for (let seat = 0; seat < 2; seat++) {
      const s = this.sim[seat];
      if (!s) continue;
      p.push([
        round(s.x, 10),
        round(s.y, 10),
        round(s.aim, 100),
        Math.round(s.hp),
        round(s.cds[0], 20),
        round(s.cds[1], 20),
        round(s.cds[2], 20),
        s.dash ? 1 : 0,
        s.spin ? 1 : 0,
        round(s.cds[3], 20),
        s.hidden > 0 ? 1 : 0,
        s.invuln > 0 ? 1 : 0,
        s.items.dodge,
        s.items.hide,
        s.items.potion,
        round(s.itemCds.dodge, 20),
        round(s.itemCds.hide, 20),
        round(s.itemCds.potion, 20),
      ]);
    }
    return { t: round(this.matchTime, 100), p };
  }

  private startMatch(): void {
    this.phase = 'playing';
    this.clearMatch();
    for (const p of this.players.values()) {
      if (!p.weapon) continue;
      const spawn = PVP_SPAWN[p.seat] ?? PVP_SPAWN[0];
      const maxHp = Math.round(p.weapon.stats.hp * levelHpMul(p.level));
      this.sim[p.seat] = {
        id: p.id,
        seat: p.seat,
        name: p.name,
        level: p.level,
        kind: p.kind,
        weapon: p.weapon,
        stats: p.weapon.stats,
        // Giới hạn số đạo cụ được mang vào mỗi trận (chống lạm dụng Né/Núp).
        items: carryItems(normalizeItemCounts(p.items)),
        itemCds: { dodge: 0, hide: 0, potion: 0 },
        hidden: 0,
        invuln: 0,
        x: spawn.x,
        y: spawn.y,
        aim: spawn.aim,
        hp: maxHp,
        maxHp,
        kx: 0,
        ky: 0,
        inX: 0,
        inY: 0,
        cds: [0, 0, 0, 0],
        dash: null,
        spin: null,
        swing: null,
      };
      p.ready = false;
    }
    this.broadcast('start', this.startPayload());
    this.broadcast('snap', this.snapPayload());
  }

  private other(p: SimPlayer): SimPlayer | null {
    return this.sim[p.seat === 0 ? 1 : 0];
  }

  private castSkill(p: SimPlayer, i: number): void {
    if (this.phase !== 'playing' || p.hp <= 0) return;
    const def = skillKit(p.kind)[i];
    if (!def || p.cds[i] > 0) return;
    const s = p.stats;
    const o = this.other(p);

    p.aim = nextAim(
      p.x,
      p.y,
      s,
      p.aim,
      p.inX,
      p.inY,
      o?.x ?? 0,
      o?.y ?? 0,
      !!o && o.hp > 0 && o.hidden <= 0,
      p.kind,
    );
    p.cds[i] = def.cd(s);
    // Ra chiêu thì hiện hình.
    p.hidden = 0;

    const events: NetEvent[] = [];
    if (def.id === 'swing' || def.id === 'thrust') {
      const reach = skillReach(p.kind, def, s);
      const ult = def.ult === true;
      p.swing = { t: ult ? 0.26 : def.id === 'thrust' ? 0.12 : 0.15 };
      if (def.id === 'swing') {
        events.push({
          k: 'slash',
          seat: p.seat,
          angle: p.aim,
          reach: reach + 2,
          half: ult ? 1.5 : 1.1,
          ult: ult || undefined,
        });
      } else {
        events.push({
          k: 'thrust',
          seat: p.seat,
          angle: p.aim,
          reach,
          half: def.halfWidth,
          ult: ult || undefined,
        });
      }
      if (o && o.hp > 0 && hitCone(p.x, p.y, p.aim, reach, def.halfWidth, o.x, o.y)) {
        this.applyHit(p, o, s.damage * def.damageMul, p.aim, s.knockback * def.knockbackMul, events);
      }
    } else if (def.id === 'dash') {
      const dist = def.reach(s);
      const sign = def.backward ? -1 : 1;
      const dx = Math.cos(p.aim) * sign;
      const dy = Math.sin(p.aim) * sign;
      const noHit = def.damageMul <= 0;
      p.dash = {
        t: DASH_DURATION,
        dur: DASH_DURATION,
        dx,
        dy,
        speed: dist / DASH_DURATION,
        dmg: s.damage * def.damageMul,
        kb: s.knockback * def.knockbackMul,
        halfWidth: def.halfWidth,
        hit: noHit,
      };
      if (!noHit) p.swing = { t: 0.16 };
      events.push({ k: 'dash', seat: p.seat, angle: p.aim, ult: def.ult || undefined });
    } else if (def.id === 'spin' || def.id === 'slam') {
      const radius = def.radius(s);
      const ult = def.id === 'slam' || def.ult === true;
      p.spin = { t: def.id === 'slam' ? 0.34 : SPIN_DURATION };
      if (def.id === 'slam') {
        events.push({ k: 'slam', seat: p.seat, x: round(p.x, 10), y: round(p.y, 10), radius, ult: true });
      } else {
        events.push({ k: 'spin', seat: p.seat, radius, ult: ult || undefined });
      }
      if (o && o.hp > 0) {
        const dx = o.x - p.x;
        const dy = o.y - p.y;
        const d = Math.hypot(dx, dy);
        if (d <= radius + BODY_RADIUS + 4) {
          const ang = d > 0.01 ? Math.atan2(dy, dx) : p.aim;
          this.applyHit(p, o, s.damage * def.damageMul, ang, s.knockback * def.knockbackMul, events);
        }
      }
    } else if (def.id === 'shot') {
      const dist = def.reach(s);
      const speed = def.speed ?? 360;
      p.swing = { t: 0.12 };
      this.projs.push({
        seat: p.seat,
        kind: p.kind,
        x: p.x,
        y: p.y,
        dx: Math.cos(p.aim),
        dy: Math.sin(p.aim),
        speed,
        left: dist,
        halfWidth: def.halfWidth,
        dmg: s.damage * def.damageMul,
        kb: s.knockback * def.knockbackMul,
        pierce: def.pierce === true,
        hit: false,
        dead: false,
      });
      events.push({
        k: 'shot',
        seat: p.seat,
        x: round(p.x, 10),
        y: round(p.y, 10),
        angle: round(p.aim, 100),
        dist,
        speed,
        pierce: def.pierce || undefined,
        ult: def.ult || undefined,
      });
    } else if (def.id === 'rain') {
      const delay = def.delay ?? 0.45;
      const radius = def.radius(s);
      const spotted = !!o && o.hp > 0 && o.hidden <= 0;
      const tx = spotted && o ? o.x : p.x + Math.cos(p.aim) * 90;
      const ty = spotted && o ? o.y : p.y + Math.sin(p.aim) * 90;
      const cx = clamp(tx, PVP_BOUNDS.minX, PVP_BOUNDS.maxX);
      const cy = clamp(ty, PVP_BOUNDS.minY, PVP_BOUNDS.maxY);
      p.swing = { t: 0.2 };
      this.rains.push({
        seat: p.seat,
        t: delay,
        x: cx,
        y: cy,
        radius,
        dmg: s.damage * def.damageMul,
        kb: s.knockback * def.knockbackMul,
        done: false,
      });
      events.push({ k: 'rain', seat: p.seat, x: round(cx, 10), y: round(cy, 10), radius, delay });
    }
    if (events.length) this.broadcast('ev', events);

    if (this.phase === 'playing') this.checkKo();
  }

  /** Dùng đạo cụ: Né (Z), Núp (X), Thuốc (C). Máy chủ tự kiểm tra số lượng và hồi chiêu. */
  private useItem(p: SimPlayer, id: ItemId): void {
    if (this.phase !== 'playing' || p.hp <= 0) return;
    if (p.items[id] <= 0 || p.itemCds[id] > 0) return;
    const def = ITEM_INFO[id];
    p.items[id] -= 1;
    p.itemCds[id] = def.cd;

    if (id === 'dodge') {
      // Lộn theo hướng đang đi, không đi thì lộn về phía sau.
      const moving = Math.hypot(p.inX, p.inY) > 0.2;
      const ang = moving ? Math.atan2(p.inY, p.inX) : p.aim + Math.PI;
      const dx = Math.cos(ang);
      const dy = Math.sin(ang);
      p.dash = {
        t: ITEM_TUNING.dodgeDur,
        dur: ITEM_TUNING.dodgeDur,
        dx,
        dy,
        speed: ITEM_TUNING.dodgeDist / ITEM_TUNING.dodgeDur,
        dmg: 0,
        kb: 0,
        halfWidth: 0,
        hit: true,
      };
      p.invuln = ITEM_TUNING.dodgeInvuln;
      this.broadcast('ev', [{ k: 'item', seat: p.seat, item: id, x: round(p.x, 10), y: round(p.y, 10), angle: round(ang, 100) }]);
    } else if (id === 'hide') {
      p.hidden = ITEM_TUNING.hideDur;
      this.broadcast('ev', [{ k: 'item', seat: p.seat, item: id, x: round(p.x, 10), y: round(p.y, 10) }]);
    } else {
      const heal = Math.min(p.maxHp - p.hp, Math.round(p.maxHp * ITEM_TUNING.potionHeal));
      p.hp += heal;
      this.broadcast('ev', [{ k: 'item', seat: p.seat, item: id, x: round(p.x, 10), y: round(p.y, 10), heal }]);
    }
  }

  private applyHit(
    from: SimPlayer,
    to: SimPlayer,
    dmg: number,
    angle: number,
    kb: number,
    events: NetEvent[],
  ): void {
    // Đang lộn né thì bất tử, không mất máu hay bị đẩy.
    if (to.invuln > 0) return;
    const dist = Math.hypot(from.x - to.x, from.y - to.y);
    const amount = Math.max(
      1,
      Math.round(modifyDamage(from.kind, to.kind, dmg * levelDmgMul(from.level), dist)),
    );
    const force = modifyKnockback(from.kind, kb);
    to.hp = Math.max(0, to.hp - amount);
    to.kx += Math.cos(angle) * force;
    to.ky += Math.sin(angle) * force;
    events.push({ k: 'hit', target: to.seat, amount, x: round(to.x, 10), y: round(to.y, 10) });
  }

  private checkKo(): void {
    if (this.phase !== 'playing') return;
    const dead = [...this.sim].find((q): q is SimPlayer => !!q && q.hp <= 0);
    if (dead) {
      const alive = [...this.sim].find((q): q is SimPlayer => !!q && q.hp > 0) ?? null;
      this.endMatch(alive ? alive.id : null, 'ko');
    }
  }

  private endMatch(winnerId: string | null, reason: EndReason): void {
    if (this.phase !== 'playing') return;
    this.phase = 'ended';
    // Hạ gục nhau giữa 2 nhịp mô phỏng: gửi trạng thái cuối (máu 0) trước khi báo kết thúc.
    if (reason === 'ko') this.broadcast('snap', this.snapPayload());
    const end: EndMsg = { winnerId, reason, timeSec: round(this.matchTime, 10) };
    this.lastEnd = end;
    for (const p of this.players.values()) p.ready = false;
    this.broadcast('end', end);
  }

  /* ---------- Vòng lặp mô phỏng (30 Hz) ---------- */

  private tick(dtMs: number): void {
    if (this.phase !== 'playing') return;
    const dt = Math.min(dtMs / 1000, 0.05);
    this.matchTime += dt;
    const events: NetEvent[] = [];
    const obstacles = getMap(this.mapId).obstacles;

    for (const p of this.sim) {
      if (!p) continue;
      for (let i = 0; i < p.cds.length; i++) {
        if (p.cds[i] > 0) p.cds[i] = Math.max(0, p.cds[i] - dt);
      }
      if (p.swing) {
        p.swing.t -= dt;
        if (p.swing.t <= 0) p.swing = null;
      }
      if (p.spin) {
        p.spin.t -= dt;
        if (p.spin.t <= 0) p.spin = null;
      }
      if (p.hidden > 0) p.hidden = Math.max(0, p.hidden - dt);
      if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
      for (const id of ITEM_IDS) {
        if (p.itemCds[id] > 0) p.itemCds[id] = Math.max(0, p.itemCds[id] - dt);
      }

      if (p.dash) {
        const d = p.dash;
        d.t -= dt;
        const ox = p.x;
        const oy = p.y;
        const step = d.speed * dt;
        const dp = resolveCircle(
          clamp(ox + d.dx * step, PVP_BOUNDS.minX, PVP_BOUNDS.maxX),
          clamp(oy + d.dy * step, PVP_BOUNDS.minY, PVP_BOUNDS.maxY),
          BODY_RADIUS,
          obstacles,
          PVP_BOUNDS,
        );
        p.x = dp.x;
        p.y = dp.y;
        const o = this.other(p);
        if (o && !d.hit && o.hp > 0) {
          if (distToSegment(o.x, o.y, ox, oy, p.x, p.y) <= d.halfWidth + BODY_RADIUS + 4) {
            d.hit = true;
            this.applyHit(p, o, d.dmg, Math.atan2(d.dy, d.dx), d.kb, events);
          }
        }
        if (d.t <= 0) p.dash = null;
      } else {
        const sp =
          moveSpeed(p.stats, p.kind) *
          (p.spin ? 0.6 : 1) *
          (p.hidden > 0 ? ITEM_TUNING.hideSpeedMul : 1);
        const mp = resolveCircle(
          clamp(p.x + p.inX * sp * dt, PVP_BOUNDS.minX, PVP_BOUNDS.maxX),
          clamp(p.y + p.inY * sp * dt, PVP_BOUNDS.minY, PVP_BOUNDS.maxY),
          BODY_RADIUS,
          obstacles,
          PVP_BOUNDS,
        );
        p.x = mp.x;
        p.y = mp.y;
      }

      if (Math.abs(p.kx) > 1 || Math.abs(p.ky) > 1) {
        const kp = resolveCircle(
          clamp(p.x + p.kx * dt, PVP_BOUNDS.minX, PVP_BOUNDS.maxX),
          clamp(p.y + p.ky * dt, PVP_BOUNDS.minY, PVP_BOUNDS.maxY),
          BODY_RADIUS,
          obstacles,
          PVP_BOUNDS,
        );
        p.x = kp.x;
        p.y = kp.y;
        const dec = Math.exp(-7 * dt);
        p.kx *= dec;
        p.ky *= dec;
      } else {
        p.kx = 0;
        p.ky = 0;
      }

      const o = this.other(p);
      p.aim = nextAim(
        p.x,
        p.y,
        p.stats,
        p.aim,
        p.inX,
        p.inY,
        o?.x ?? 0,
        o?.y ?? 0,
        !!o && o.hp > 0 && o.hidden <= 0,
        p.kind,
      );
    }

    this.updateProjectiles(dt, events);
    this.updateRains(dt, events);

    if (events.length) this.broadcast('ev', events);

    const alive = this.sim.filter((p): p is SimPlayer => !!p && p.hp > 0);
    if (alive.length < 2) {
      this.endMatch(alive[0]?.id ?? null, 'ko');
      return;
    }
    if (this.matchTime >= MATCH_TIME) {
      const a = this.sim[0];
      const b = this.sim[1];
      if (!a || !b) {
        this.endMatch(null, 'time');
        return;
      }
      const winner = a.hp === b.hp ? null : a.hp > b.hp ? a : b;
      this.endMatch(winner ? winner.id : null, 'time');
      return;
    }

    this.broadcast('snap', this.snapPayload());
  }

  private updateProjectiles(dt: number, events: NetEvent[]): void {
    if (this.projs.length === 0) return;
    for (const pr of this.projs) {
      if (pr.dead) continue;
      const step = pr.speed * dt;
      const ox = pr.x;
      const oy = pr.y;
      pr.x += pr.dx * step;
      pr.y += pr.dy * step;
      pr.left -= step;
      if (pr.left <= 0 || pr.x < 2 || pr.x > ARENA_W - 2 || pr.y < 2 || pr.y > ARENA_H - 2) {
        pr.dead = true;
      }
      // Vật cản chặn tên bay.
      if (!pr.dead && segmentHitsObstacle(ox, oy, pr.x, pr.y, pr.halfWidth, getMap(this.mapId).obstacles)) {
        pr.dead = true;
      }
      const shooter = this.sim[pr.seat];
      const o = this.sim[pr.seat === 0 ? 1 : 0];
      if (shooter && o && o.hp > 0 && !pr.hit && !pr.dead) {
        if (distToSegment(o.x, o.y, ox, oy, pr.x, pr.y) <= pr.halfWidth + BODY_RADIUS + 2) {
          pr.hit = true;
          this.applyHit(shooter, o, pr.dmg, Math.atan2(pr.dy, pr.dx), pr.kb, events);
          if (!pr.pierce) pr.dead = true;
          if (shooter.hp <= 0 || o.hp <= 0) {
            pr.dead = true;
            break;
          }
        }
      }
    }
    this.projs = this.projs.filter((pr) => !pr.dead);
  }

  private updateRains(dt: number, events: NetEvent[]): void {
    if (this.rains.length === 0) return;
    for (const rn of this.rains) {
      if (rn.done) continue;
      rn.t -= dt;
      if (rn.t > 0) continue;
      rn.done = true;
      const caster = this.sim[rn.seat];
      const o = this.sim[rn.seat === 0 ? 1 : 0];
      if (!caster || !o || o.hp <= 0) continue;
      const dx = o.x - rn.x;
      const dy = o.y - rn.y;
      if (Math.hypot(dx, dy) <= rn.radius + BODY_RADIUS) {
        const ang = Math.abs(dx) + Math.abs(dy) > 0.01 ? Math.atan2(dy, dx) : 0;
        this.applyHit(caster, o, rn.dmg, ang, rn.kb, events);
      }
    }
    this.rains = this.rains.filter((rn) => !rn.done);
  }
}
