import { Client, type Room } from '@colyseus/sdk';
import type { InkEffect, WeaponKind } from '../../../shared/weapon';
import type { Enchant, ItemCounts, ItemId } from '../../../shared/items';
import type {
  EndMsg,
  GameMode,
  LobbyMsg,
  NetEvent,
  ResumeMsg,
  SnapMsg,
  StartMsg,
  ToastMsg,
} from '../../../shared/pvp';

const TOKEN_KEY = 'sd4n_reconnect_v1';

/**
 * Địa chỉ máy chủ phòng online. Mặc định là cùng tên miền (chạy chung một máy chủ).
 * Khi đưa phần giao diện lên Vercel, đặt VITE_SERVER_URL trỏ tới máy chủ game (ví dụ Render).
 */
export const SERVER_URL = (
  (import.meta.env.VITE_SERVER_URL as string | undefined)?.trim().replace(/\/+$/, '') ||
  window.location.origin
);

/** Phần sân đấu nhận dữ liệu trực tiếp từ máy chủ. */
export interface PvpSceneSink {
  pushSnap(s: SnapMsg): void;
  pushEvents(list: NetEvent[]): void;
  showEnd(e: EndMsg): void;
}

export interface OnlineCallbacks {
  onLobby(l: LobbyMsg): void;
  onStart(s: StartMsg): void;
  onResume(s: StartMsg, snap: SnapMsg | null): void;
  onEnd(e: EndMsg): void;
  onToast(msg: string): void;
  onDrop(): void;
  onReconnect(): void;
  onClosed(detail: string): void;
}

/** Bọc Colyseus Client: tạo/vào phòng, gửi thao tác, tự vào lại khi mất mạng. */
export class OnlineSession {
  readonly client = new Client(SERVER_URL);
  room: Room | null = null;
  sessionId = '';
  scene: PvpSceneSink | null = null;
  private leaving = false;

  constructor(private cb: OnlineCallbacks) {}

  /** Tạo phòng mới (bạn là chủ phòng). Máy chủ sinh mã phòng và gửi trong tin 'lobby'. */
  async createRoom(name: string, level: number, items: ItemCounts, mapId?: string, token = ''): Promise<void> {
    const room = await this.client.create('duel', { name, level, items, mapId, token: token || undefined });
    this.attach(room);
  }

  /** Vào phòng bằng mã 5 ký tự: tra roomId qua HTTP rồi vào bằng joinById. */
  async joinByCode(code: string, name: string, level: number, items: ItemCounts, token = ''): Promise<void> {
    const res = await fetch(`${SERVER_URL}/api/rooms/${encodeURIComponent(code)}`);
    if (res.status === 404) {
      const err = new Error('Không tìm thấy phòng mã ' + code + '.');
      err.name = 'NotFound';
      throw err;
    }
    if (!res.ok) throw new Error('Máy chủ chưa sẵn sàng, thử lại sau.');
    const data = (await res.json()) as { roomId?: string };
    if (!data.roomId) throw new Error('Không tìm thấy phòng.');
    let room: Room;
    try {
      room = await this.client.joinById(data.roomId, { name, level, items, token: token || undefined });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/full|locked|max/i.test(msg)) {
        const err = new Error('Phòng đã đầy hoặc đang khóa.');
        err.name = 'Full';
        throw err;
      }
      throw new Error('Không vào được phòng. Thử lại.');
    }
    this.attach(room);
  }

  /** Thử vào lại phòng cũ sau khi tải lại trang (còn trong thời gian giữ ghế). */
  async resumeSaved(): Promise<boolean> {
    let token = '';
    try {
      token = sessionStorage.getItem(TOKEN_KEY) ?? '';
    } catch {
      return false;
    }
    if (!token) return false;
    try {
      const room = await this.client.reconnect(token);
      this.attach(room);
      room.send('sync', {});
      return true;
    } catch {
      this.clearToken();
      return false;
    }
  }

  private attach(room: Room): void {
    this.room = room;
    this.leaving = false;
    this.sessionId = room.sessionId;
    this.saveToken(room.reconnectionToken);
    try {
      room.reconnection.maxRetries = 8;
      room.reconnection.minDelay = 250;
      room.reconnection.maxDelay = 1500;
      room.reconnection.minUptime = 800;
    } catch {
      /* phiên bản SDK khác thì dùng mặc định */
    }

    room.onMessage('lobby', (m: LobbyMsg) => this.cb.onLobby(m));
    room.onMessage('start', (m: StartMsg) => this.cb.onStart(m));
    room.onMessage('resume', (m: ResumeMsg) => this.cb.onResume(m.start, m.snap));
    room.onMessage('snap', (m: SnapMsg) => this.scene?.pushSnap(m));
    room.onMessage('ev', (list: NetEvent[]) => this.scene?.pushEvents(list));
    room.onMessage('end', (m: EndMsg) => {
      this.cb.onEnd(m);
      this.scene?.showEnd(m);
    });
    room.onMessage('toast', (m: ToastMsg) => this.cb.onToast(m.msg));

    room.onDrop(() => this.cb.onDrop());
    room.onReconnect(() => {
      this.saveToken(room.reconnectionToken);
      this.cb.onReconnect();
    });
    room.onLeave((code: number) => {
      if (this.leaving) return;
      this.room = null;
      this.clearToken();
      this.cb.onClosed(`Mất kết nối với phòng (mã ${code}).`);
    });
  }

  setName(name: string): void {
    this.room?.send('hello', { name });
  }

  sendWeapon(
    bytes: Uint8Array,
    kind: WeaponKind,
    effect: InkEffect = 'none',
    enchant: Enchant | null = null,
  ): void {
    this.room?.send('weapon', { data: bytes, kind, effect, enchant });
  }

  setReady(value: boolean): void {
    this.room?.send('ready', { value });
  }

  /** Chủ phòng đổi bản đồ sân đấu trong sảnh chờ. */
  setMap(id: string): void {
    this.room?.send('map', { id });
  }

  /** Chủ phòng đổi chế độ trận: đấu đội hoặc hỗn chiến. */
  setMode(mode: GameMode): void {
    this.room?.send('mode', { mode });
  }

  startMatch(): void {
    this.room?.send('start', {});
  }

  again(ready: boolean): void {
    this.room?.send('again', { ready });
  }

  sendInput(x: number, y: number): void {
    this.room?.send('input', { x, y });
  }

  sendSkill(i: number): void {
    this.room?.send('skill', { i });
  }

  sendItem(id: ItemId): void {
    this.room?.send('item', { id });
  }

  /** Chủ động rời phòng (không thử vào lại). */
  leave(): void {
    this.leaving = true;
    const room = this.room;
    this.room = null;
    this.scene = null;
    this.clearToken();
    try {
      void room?.leave();
    } catch {
      /* bỏ qua */
    }
  }

  private saveToken(token: string): void {
    try {
      sessionStorage.setItem(TOKEN_KEY, token);
    } catch {
      /* bỏ qua */
    }
  }

  private clearToken(): void {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      /* bỏ qua */
    }
  }
}
