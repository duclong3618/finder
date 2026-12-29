import { randomInt } from 'node:crypto';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LEN } from '../../shared/pvp';

/** Bảng tra mã phòng 5 ký tự -> roomId của Colyseus (trong cùng tiến trình máy chủ). */
const codeToRoomId = new Map<string, string>();

export function makeRoomCode(): string {
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < ROOM_CODE_LEN; i++) {
      code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
    }
    if (!codeToRoomId.has(code)) return code;
  }
  throw new Error('Hết mã phòng trống');
}

export function registerRoomCode(code: string, roomId: string): void {
  codeToRoomId.set(code, roomId);
}

export function unregisterRoomCode(code: string): void {
  codeToRoomId.delete(code);
}

export function findRoomIdByCode(code: string): string | undefined {
  return codeToRoomId.get(code);
}
