import {
  NICKNAME_MAX_LENGTH,
  ROOM_CODE_LENGTH,
  isDirection,
  isPlayerColorId,
} from '../shared/constants';
import type { ClientMessage, ServerErrorCode } from '../shared/types';

export type ParseClientMessageResult =
  | { ok: true; message: ClientMessage }
  | { ok: false; code: ServerErrorCode; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalid(message: string): ParseClientMessageResult {
  return { ok: false, code: 'INVALID_MESSAGE', message };
}

function isValidNickname(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= NICKNAME_MAX_LENGTH * 4 &&
    !value.includes('\u0000')
  );
}

/**
 * Validates untrusted WebSocket JSON into the strictly typed ClientMessage
 * union. Room-manager level errors (room not found, not host, ...) are handled
 * separately once a syntactically valid message arrives.
 */
export function parseClientMessage(raw: unknown): ParseClientMessageResult {
  if (!isRecord(raw)) return invalid('Message must be a JSON object.');
  const type = raw.type;
  if (typeof type !== 'string') return invalid('Message is missing a type.');

  switch (type) {
    case 'create_room':
    case 'quick_join': {
      if (!isValidNickname(raw.nickname)) return invalid('Invalid nickname.');
      if (!isPlayerColorId(raw.colorId)) {
        return { ok: false, code: 'INVALID_COLOR', message: 'Invalid player color.' };
      }
      return { ok: true, message: { type, nickname: raw.nickname, colorId: raw.colorId } };
    }

    case 'join_room': {
      if (typeof raw.roomCode !== 'string') {
        return { ok: false, code: 'INVALID_ROOM_CODE', message: 'Enter a 4-letter room code.' };
      }
      const roomCode = raw.roomCode.trim().toUpperCase();
      if (roomCode.length !== ROOM_CODE_LENGTH || !/^[A-Z]+$/.test(roomCode)) {
        return {
          ok: false,
          code: 'INVALID_ROOM_CODE',
          message: 'Room codes are exactly 4 letters (A–Z).',
        };
      }
      if (!isValidNickname(raw.nickname)) return invalid('Invalid nickname.');
      if (!isPlayerColorId(raw.colorId)) {
        return { ok: false, code: 'INVALID_COLOR', message: 'Invalid player color.' };
      }
      return { ok: true, message: { type, roomCode, nickname: raw.nickname, colorId: raw.colorId } };
    }

    case 'update_player': {
      const nickname = raw.nickname;
      const colorId = raw.colorId;
      if (nickname === undefined && colorId === undefined) {
        return invalid('Nothing to update.');
      }
      if (nickname !== undefined && !isValidNickname(nickname)) {
        return invalid('Invalid nickname.');
      }
      if (colorId !== undefined && !isPlayerColorId(colorId)) {
        return { ok: false, code: 'INVALID_COLOR', message: 'Invalid player color.' };
      }
      const message: ClientMessage = { type: 'update_player' };
      if (nickname !== undefined) message.nickname = nickname;
      if (colorId !== undefined) message.colorId = colorId;
      return { ok: true, message };
    }

    case 'toggle_ready': {
      if (typeof raw.ready !== 'boolean') return invalid('Ready state must be a boolean.');
      return { ok: true, message: { type, ready: raw.ready } };
    }

    case 'remove_bot': {
      if (raw.botId !== undefined && (typeof raw.botId !== 'string' || raw.botId.length > 64)) {
        return invalid('Invalid bot id.');
      }
      const message: ClientMessage = { type: 'remove_bot' };
      if (typeof raw.botId === 'string') message.botId = raw.botId;
      return { ok: true, message };
    }

    case 'input': {
      if (typeof raw.seq !== 'number' || !Number.isInteger(raw.seq) || raw.seq < 0 || raw.seq > 1e9) {
        return invalid('Input sequence must be a non-negative integer.');
      }
      if (raw.direction !== null && !isDirection(raw.direction)) {
        return invalid('Invalid direction.');
      }
      return {
        ok: true,
        message: { type: 'input', seq: raw.seq, direction: raw.direction },
      };
    }

    case 'ping': {
      if (typeof raw.t !== 'number' || !Number.isFinite(raw.t)) return invalid('Invalid ping.');
      return { ok: true, message: { type: 'ping', t: raw.t } };
    }

    case 'add_bot':
    case 'start_game':
    case 'return_to_lobby':
    case 'leave_room':
    case 'place_bomb':
      return { ok: true, message: { type } };

    default:
      return invalid(`Unknown message type: ${type}`);
  }
}
