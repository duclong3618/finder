import { Room, type Client } from 'colyseus';
import {
  analyzeWeaponPixels,
  BODY_RADIUS,
  clamp,
  modifyDamage,
  modifyKnockback,
  moveSpeed,
  normalizeInkEffect,
  normalizeKind,
  KIND_PASSIVE,
  skillKit,
  skillReach,
  type WeaponKind,
  type WeaponStats,
} from '../../shared/weapon';
import {
  DEFAULT_MAP_ID,
  getMap,
  inBush,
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
  BUSH_EXPOSE_SEC,
  MAX_SEATS,
  teamOfSeat,
  normalizeMode,
  type GameMode,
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
  applyEnchant,
  carryItems,
  normalizeEnchant,
  ITEM_IDS,
  ITEM_INFO,
  ITEM_TUNING,
  levelDmgMul,
  levelFromXp,
  levelHpMul,
  normalizeItemCounts,
  normalizeItemId,
  normalizeLevel,
  rewardFor,
  type ItemCounts,
  type ItemId,
  type MatchOutcome,
} from '../../shared/items';
import { makeRoomCode, registerRoomCode, unregisterRoomCode } from './registry';
import { addRankPoints, creditReward, deductItems, getProfile, setProfileName } from './profiles';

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
  /** Mã hồ sơ trên máy chủ (rỗng = khách, dùng chỉ số do máy khách gửi lên). */
  token: string;
  /** Chỉ số vũ khí trước khi cộng phù phép (để cộng lại khi hồ sơ đổi). */
  baseStats: WeaponStats | null;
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
  /** Thời gian còn hiện hình sau khi ra chiêu trong bụi (giây). */
  expose: number;
  /** Đang núp trong bụi cỏ (ẩn với đối thủ). */
  bushHidden: boolean;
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
  slow: number;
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
 * Phòng đấu: 1v1 (2 người), 2v2 (4 người) hoặc hỗn chiến (2–4 người, mỗi người một phe).
 * Chế độ đội: ghế chẵn = đội Xanh, ghế lẻ = đội Đỏ. Chế độ hỗn chiến: mỗi ghế là một phe.
 * Máy chủ quyết định vị trí, sát thương và hồi chiêu; máy người chơi chỉ gửi thao tác.
 */
export class DuelRoom extends Room {
  private code = '';
  private hostId = '';
  private phase: Phase = 'lobby';
  private mapId: MapId = DEFAULT_MAP_ID;
  /** Chế độ trận: đấu đội (1v1 / 2v2) hoặc hỗn chiến mỗi người một phe (chủ phòng chọn). */
  private mode: GameMode = 'team';
  /** Đồng hồ bão sát thương của chế độ sinh tồn. */
  private survivalT = 4;
  private players = new Map<string, RoomPlayer>();
  /** Theo ghế (0..MAX_SEATS-1). */
  private sim: (SimPlayer | null)[] = new Array(MAX_SEATS).fill(null);
  private projs: Proj[] = [];
  private rains: Rain[] = [];
  private matchTime = 0;
  /** Tin kết thúc riêng cho từng người chơi (kèm thưởng và hồ sơ đã cộng). */
  private lastEnds = new Map<string, EndMsg>();
  /** Số đạo cụ mang vào trận theo ghế (để trừ số đã dùng khi hết trận). */
  private carried: (ItemCounts | null)[] = new Array(MAX_SEATS).fill(null);
  /** Hướng cú đẩy của đòn hạ gục gần nhất (vector đơn vị). */
  private koDir = { x: 0, y: 0 };

  onCreate(): void {
    this.maxClients = MAX_SEATS;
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
    options: { name?: string; level?: unknown; items?: unknown; mapId?: unknown; token?: unknown } | undefined,
  ): void {
    const seat = this.freeSeat();
    const name = normalizeName(options?.name);
    // Có mã hồ sơ hợp lệ thì lấy cấp và túi đạo cụ từ máy chủ, bỏ qua số máy khách gửi lên.
    const prof = getProfile(options?.token);
    const token = prof && typeof options?.token === 'string' ? options.token : '';
    if (token) setProfileName(token, name);
    this.players.set(client.sessionId, {
      id: client.sessionId,
      seat,
      name,
      level: prof ? levelFromXp(prof.xp).level : normalizeLevel(options?.level),
      items: prof ? normalizeItemCounts(prof.items) : normalizeItemCounts(options?.items),
      kind: 'sword',
      ready: false,
      connected: true,
      weapon: null,
      token,
      baseStats: null,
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
    if (this.phase === 'playing' && this.sim.some((s) => !!s)) {
      const msg: ResumeMsg = { start: this.startPayload(), snap: this.snapPayload() };
      client.send('resume', msg);
    } else {
      client.send('lobby', this.lobbyState());
      const ended = this.lastEnds.get(client.sessionId);
      if (this.phase === 'ended' && ended) client.send('end', ended);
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
      const team = this.teamOf(p.seat);
      const mate = rest.find((x) => this.teamOf(x.seat) === team) ?? null;
      if (mate) {
        // 2v2: đồng đội còn ở lại thì trận tiếp tục.
        return;
      }
      const winners = rest.filter((x) => this.teamOf(x.seat) !== team);
      this.endMatch(winners[0]?.id ?? null, winners.length ? this.teamOf(winners[0].seat) : null, 'forfeit');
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

    this.onMessage('weapon', (client, msg: { data?: unknown; kind?: unknown; effect?: unknown; enchant?: unknown }) => {
      const p = this.players.get(client.sessionId);
      if (!p || this.phase !== 'lobby') return;
      const raw = msg?.data;
      if (!(raw instanceof Uint8Array) || raw.length > MAX_WEAPON_PACKED) {
        client.send('toast', { msg: 'Dữ liệu vũ khí không hợp lệ.' });
        return;
      }
      const kind = normalizeKind(msg?.kind);
      const effect = normalizeInkEffect(msg?.effect);
      // Có hồ sơ trên máy chủ thì dùng phù phép trong hồ sơ, không tin số máy khách gửi.
      const enchant = p.token ? (getProfile(p.token)?.enchant ?? null) : normalizeEnchant(msg?.enchant);
      const rgba = unpackWeaponRgba(raw);
      const info = rgba ? analyzeWeaponPixels(rgba, kind) : null;
      if (!info || !info.stats || !info.valid) {
        client.send('toast', { msg: 'Vũ khí quá ngắn hoặc thiếu mực.' });
        return;
      }
      p.kind = kind;
      p.baseStats = info.stats;
      p.weapon = {
        bytes: raw,
        kind,
        stats: applyEnchant(info.stats, enchant),
        color: info.color,
        lengthPx: info.lengthPx,
        effect,
        enchant,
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

    this.onMessage('mode', (client, msg: { mode?: unknown }) => {
      if (client.sessionId !== this.hostId || this.phase !== 'lobby') return;
      this.mode = normalizeMode(msg?.mode);
      this.broadcastLobby();
    });

    this.onMessage('start', (client) => {
      if (client.sessionId !== this.hostId || this.phase !== 'lobby') return;
      const list = [...this.players.values()];
      const solo = this.mode !== 'team';
      const okCount = solo ? list.length >= 2 && list.length <= MAX_SEATS : list.length === 2 || list.length === 4;
      if (!okCount) {
        client.send('toast', {
          msg: solo
            ? 'Hỗn chiến / sinh tồn cần 2–4 người.'
            : 'Cần đủ 2 người (1v1) hoặc 4 người (2v2).',
        });
        return;
      }
      if (list.some((p) => !p.connected)) {
        client.send('toast', { msg: 'Có người chơi đang mất kết nối.' });
        return;
      }
      if (list.some((p) => !p.weapon)) {
        client.send('toast', { msg: 'Mọi người cần vẽ vũ khí trước.' });
        return;
      }
      if (list.some((p) => !p.ready)) {
        client.send('toast', { msg: 'Mọi người cần bấm Sẵn sàng.' });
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
      for (const p of this.players.values()) {
        p.ready = false;
        this.syncProfile(p);
      }
      const me = this.players.get(client.sessionId);
      if (me && me.weapon && msg?.ready) me.ready = true;
      this.broadcastLobby();
    });
  }

  /* ---------- Sảnh chờ ---------- */

  private freeSeat(): number {
    const used = new Set([...this.players.values()].map((p) => p.seat));
    for (let s = 0; s < MAX_SEATS; s++) {
      if (!used.has(s)) return s;
    }
    return 0;
  }

  private lobbyState(): LobbyMsg {
    for (const p of this.players.values()) this.syncProfile(p);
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
              effect: p.weapon.effect,
              enchant: p.weapon.enchant,
            }
          : null,
      }));
    return { code: this.code, hostId: this.hostId, phase: this.phase, mapId: this.mapId, mode: this.mode, players };
  }

  private broadcastLobby(): void {
    this.broadcast('lobby', this.lobbyState());
  }

  /* ---------- Trận đấu ---------- */

  /** Phe của một ghế theo chế độ hiện tại (đấu đội: 0/1; hỗn chiến: số ghế). */
  private teamOf(seat: number): number {
    return teamOfSeat(seat, this.mode);
  }

  /** Danh sách mã phe có thể có trong trận. */
  private teamIds(): number[] {
    return this.mode !== 'team' ? [0, 1, 2, 3] : [0, 1];
  }

  /** Các phe hiện còn người sống. */
  private aliveTeams(): number[] {
    return this.teamIds().filter((t) => this.teamAlive(t));
  }

  /** Đối thủ còn sống của một phe (khác phe). */
  private aliveTeamPlayer(team: number): SimPlayer | null {
    return this.sim.find((q): q is SimPlayer => !!q && q.hp > 0 && this.teamOf(q.seat) === team) ?? null;
  }

  /** Người thắng trận theo số máu còn lại (hòa thì null). */
  private topTeamByHp(): number | null {
    let best: number | null = null;
    let bestHp = -1;
    let tie = false;
    for (const team of this.teamIds()) {
      let hp = 0;
      for (const q of this.sim) {
        if (q && this.teamOf(q.seat) === team) hp += Math.max(0, q.hp);
      }
      if (hp > bestHp) {
        bestHp = hp;
        best = team;
        tie = false;
      } else if (hp === bestHp) {
        tie = true;
      }
    }
    return tie ? null : best;
  }

  /** Đồng bộ cấp, túi đạo cụ và phù phép từ hồ sơ trên máy chủ (nếu người chơi có mã hồ sơ). */
  private syncProfile(p: RoomPlayer): void {
    if (!p.token) return;
    const prof = getProfile(p.token);
    if (!prof) return;
    p.level = levelFromXp(prof.xp).level;
    p.items = normalizeItemCounts(prof.items);
    if (p.weapon && p.baseStats) {
      p.weapon = { ...p.weapon, stats: applyEnchant(p.baseStats, prof.enchant), enchant: prof.enchant };
    }
  }

  private clearMatch(): void {
    this.sim = new Array(MAX_SEATS).fill(null);
    this.projs = [];
    this.rains = [];
    this.matchTime = 0;
    this.lastEnds.clear();
    this.carried = new Array(MAX_SEATS).fill(null);
    this.koDir = { x: 0, y: 0 };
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
    return { players, matchTime: round(this.matchTime, 100), mapId: this.mapId, mode: this.mode };
  }

  private snapPayload(): SnapMsg {
    const p: SeatSnap[] = [];
    for (let seat = 0; seat < MAX_SEATS; seat++) {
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
        s.bushHidden ? 1 : 0,
      ]);
    }
    return { t: round(this.matchTime, 100), p };
  }

  private startMatch(): void {
    this.phase = 'playing';
    this.clearMatch();
    for (const p of this.players.values()) {
      if (!p.weapon) continue;
      this.syncProfile(p);
      const spawn = PVP_SPAWN[p.seat] ?? PVP_SPAWN[0];
      const maxHp = Math.round(p.weapon.stats.hp * levelHpMul(p.level));
      // Giới hạn số đạo cụ được mang vào mỗi trận (chống lạm dụng Né/Núp).
      const items = carryItems(normalizeItemCounts(p.items));
      this.carried[p.seat] = { ...items };
      this.sim[p.seat] = {
        id: p.id,
        seat: p.seat,
        name: p.name,
        level: p.level,
        kind: p.kind,
        weapon: p.weapon,
        stats: p.weapon.stats,
        items,
        itemCds: { dodge: 0, hide: 0, potion: 0 },
        hidden: 0,
        expose: 0,
        bushHidden: false,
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
        slow: 0,
      };
      p.ready = false;
    }
    this.broadcast('start', this.startPayload());
    this.broadcast('snap', this.snapPayload());
  }

  /** Các đối thủ còn sống của p (khác phe). */
  private enemiesOf(p: SimPlayer): SimPlayer[] {
    const team = this.teamOf(p.seat);
    return this.sim.filter((q): q is SimPlayer => !!q && q.hp > 0 && this.teamOf(q.seat) !== team);
  }

  /** Đối thủ gần nhất đang lộ diện (không ẩn mình, không núp bụi). */
  private nearestVisibleEnemy(p: SimPlayer): SimPlayer | null {
    let best: SimPlayer | null = null;
    let bestD = Infinity;
    for (const q of this.enemiesOf(p)) {
      if (q.hidden > 0 || q.bushHidden) continue;
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < bestD) {
        bestD = d;
        best = q;
      }
    }
    return best;
  }

  private castSkill(p: SimPlayer, i: number): void {
    if (this.phase !== 'playing' || p.hp <= 0) return;
    const def = skillKit(p.kind)[i];
    if (!def || p.cds[i] > 0) return;
    const s = p.stats;
    const enemies = this.enemiesOf(p);
    const target = this.nearestVisibleEnemy(p);

    p.aim = nextAim(
      p.x,
      p.y,
      s,
      p.aim,
      p.inX,
      p.inY,
      target?.x ?? 0,
      target?.y ?? 0,
      !!target,
      p.kind,
    );
    p.cds[i] = def.cd(s);
    // Ra chiêu thì hiện hình, kể cả đang núp bụi.
    p.hidden = 0;
    p.bushHidden = false;
    p.expose = BUSH_EXPOSE_SEC;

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
      for (const o of enemies) {
        if (hitCone(p.x, p.y, p.aim, reach, def.halfWidth, o.x, o.y)) {
          this.applyHit(p, o, s.damage * def.damageMul, p.aim, s.knockback * def.knockbackMul, events);
        }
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
      for (const o of enemies) {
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
      const spotted = !!target;
      const tx = spotted && target ? target.x : p.x + Math.cos(p.aim) * 90;
      const ty = spotted && target ? target.y : p.y + Math.sin(p.aim) * 90;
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
    const wasAlive = to.hp > 0;
    to.hp = Math.max(0, to.hp - amount);
    // Đòn làm máu về 0: nhớ hướng đẩy để màn kết quả trượt cùng hướng.
    if (wasAlive && to.hp <= 0) this.koDir = { x: Math.cos(angle), y: Math.sin(angle) };
    to.kx += Math.cos(angle) * force;
    to.ky += Math.sin(angle) * force;
    if (from.kind === 'mage') to.slow = KIND_PASSIVE.mageSlowDur;
    events.push({ k: 'hit', target: to.seat, amount, x: round(to.x, 10), y: round(to.y, 10) });
  }

  /** Đội còn người sống không. */
  private teamAlive(team: number): boolean {
    return this.sim.some((q) => !!q && q.hp > 0 && this.teamOf(q.seat) === team);
  }

  private checkKo(): void {
    if (this.phase !== 'playing') return;
    const aliveTeams = this.aliveTeams();
    if (aliveTeams.length >= 2) return;
    const winnerTeam = aliveTeams.length === 1 ? aliveTeams[0] : null;
    const winner = winnerTeam === null ? null : this.aliveTeamPlayer(winnerTeam);
    this.endMatch(winner ? winner.id : null, winnerTeam, 'ko');
  }

  private endMatch(winnerId: string | null, winnerTeam: number | null, reason: EndReason): void {
    if (this.phase !== 'playing') return;
    this.phase = 'ended';
    // Hạ gục nhau giữa 2 nhịp mô phỏng: gửi trạng thái cuối (máu 0) trước khi báo kết thúc.
    if (reason === 'ko') this.broadcast('snap', this.snapPayload());
    const end: EndMsg =
      reason === 'ko'
        ? {
            winnerId,
            winnerTeam,
            reason,
            timeSec: round(this.matchTime, 10),
            koDirX: round(this.koDir.x, 100),
            koDirY: round(this.koDir.y, 100),
          }
        : { winnerId, winnerTeam, reason, timeSec: round(this.matchTime, 10) };
    this.lastEnds.clear();
    for (const p of this.players.values()) {
      p.ready = false;
      let msg: EndMsg = end;
      if (p.token) {
        // Người chơi có hồ sơ trên máy chủ: máy chủ tự trừ đạo cụ đã dùng và cộng thưởng.
        const sim = this.sim[p.seat];
        const carried = this.carried[p.seat] ?? carryItems(normalizeItemCounts(p.items));
        if (sim) {
          const used: ItemCounts = { dodge: 0, hide: 0, potion: 0 };
          for (const id of ITEM_IDS) used[id] = Math.max(0, carried[id] - sim.items[id]);
          deductItems(p.token, used);
        }
        const outcome: MatchOutcome =
          winnerTeam !== null ? (this.teamOf(p.seat) === winnerTeam ? 'win' : 'lose') : 'draw';
        const reward = rewardFor(outcome, true);
        const cred = creditReward(p.token, reward);
        addRankPoints(p.token, outcome === 'win' ? 25 : outcome === 'draw' ? 10 : -10);
        if (cred) {
          msg = { ...end, reward, profile: cred.profile, leveledUp: cred.leveledUp, levelAfter: cred.levelAfter };
        }
      }
      this.lastEnds.set(p.id, msg);
      this.clients.find((c) => c.sessionId === p.id)?.send('end', msg);
    }
  }

  /* ---------- Vòng lặp mô phỏng (30 Hz) ---------- */

  private tick(dtMs: number): void {
    if (this.phase !== 'playing') return;
    const dt = Math.min(dtMs / 1000, 0.05);
    this.matchTime += dt;
    const events: NetEvent[] = [];
    const map = getMap(this.mapId);
    const obstacles = map.obstacles;
    const bushes = map.bushes;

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
      if (p.expose > 0) p.expose = Math.max(0, p.expose - dt);
      if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
      if (p.slow > 0) p.slow = Math.max(0, p.slow - dt);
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
        if (!d.hit) {
          for (const o of this.enemiesOf(p)) {
            if (distToSegment(o.x, o.y, ox, oy, p.x, p.y) <= d.halfWidth + BODY_RADIUS + 4) {
              d.hit = true;
              this.applyHit(p, o, d.dmg, Math.atan2(d.dy, d.dx), d.kb, events);
              break;
            }
          }
        }
        if (d.t <= 0) p.dash = null;
      } else {
        const sp =
          moveSpeed(p.stats, p.kind) *
          (p.slow > 0 ? KIND_PASSIVE.mageSlowFactor : 1) *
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

      // Núp bụi: đứng trong bụi thì ẩn với đối thủ, trừ khi vừa ra chiêu.
      p.bushHidden = p.hidden <= 0 && p.expose <= 0 && inBush(p.x, p.y, bushes);

      const target = this.nearestVisibleEnemy(p);
      p.aim = nextAim(
        p.x,
        p.y,
        p.stats,
        p.aim,
        p.inX,
        p.inY,
        target?.x ?? 0,
        target?.y ?? 0,
        !!target,
        p.kind,
      );
    }

    this.updateProjectiles(dt, events);
    this.updateRains(dt, events);

    // Sinh tồn: sau 8 giây, cứ 3,5 giây bão giáng ngẫu nhiên 8% máu tối đa vào một người còn sống.
    if (this.mode === 'survival' && this.matchTime > 8) {
      this.survivalT -= dt;
      if (this.survivalT <= 0) {
        this.survivalT = 3.5;
        const alive = this.sim.filter((q): q is SimPlayer => !!q && q.hp > 0);
        if (alive.length >= 2) {
          const victim = alive[Math.floor(Math.random() * alive.length)];
          const dmg = Math.max(4, Math.round(victim.maxHp * 0.08));
          victim.hp = Math.max(0, victim.hp - dmg);
          events.push({ k: 'hit', target: victim.seat, amount: dmg, x: round(victim.x, 10), y: round(victim.y, 10) });
        }
      }
    }

    if (events.length) this.broadcast('ev', events);

    const aliveTeams = this.aliveTeams();
    if (aliveTeams.length < 2) {
      const winnerTeam = aliveTeams.length === 1 ? aliveTeams[0] : null;
      const winner = winnerTeam === null ? null : this.aliveTeamPlayer(winnerTeam);
      this.endMatch(winner ? winner.id : null, winnerTeam, 'ko');
      return;
    }
    if (this.matchTime >= MATCH_TIME) {
      const winnerTeam = this.topTeamByHp();
      const winner = winnerTeam === null ? null : this.aliveTeamPlayer(winnerTeam);
      this.endMatch(winner ? winner.id : null, winnerTeam, 'time');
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
      if (shooter && !pr.hit && !pr.dead) {
        for (const o of this.enemiesOf(shooter)) {
          if (distToSegment(o.x, o.y, ox, oy, pr.x, pr.y) <= pr.halfWidth + BODY_RADIUS + 2) {
            pr.hit = true;
            this.applyHit(shooter, o, pr.dmg, Math.atan2(pr.dy, pr.dx), pr.kb, events);
            if (!pr.pierce) {
              pr.dead = true;
              break;
            }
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
      if (!caster) continue;
      for (const o of this.enemiesOf(caster)) {
        const dx = o.x - rn.x;
        const dy = o.y - rn.y;
        if (Math.hypot(dx, dy) <= rn.radius + BODY_RADIUS) {
          const ang = Math.abs(dx) + Math.abs(dy) > 0.01 ? Math.atan2(dy, dx) : 0;
          this.applyHit(caster, o, rn.dmg, ang, rn.kb, events);
        }
      }
    }
    this.rains = this.rains.filter((rn) => !rn.done);
  }
}
