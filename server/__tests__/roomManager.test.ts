import { afterEach, describe, expect, it } from 'vitest';
import { ROOM_CLEANUP_MS } from '../../shared/constants';
import type { ServerMessage } from '../../shared/types';
import { RoomManager, type ClientConnection } from '../RoomManager';

class TestClient implements ClientConnection {
  readonly id: string;
  readonly messages: ServerMessage[] = [];
  private readonly manager: RoomManager;

  constructor(manager: RoomManager, id: string) {
    this.manager = manager;
    this.id = id;
  }

  send(message: ServerMessage): void {
    this.messages.push(message);
  }

  sendToServer(message: Parameters<RoomManager['handleMessage']>[1]): void {
    this.manager.handleMessage(this, message);
  }

  lastRoom() {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const message = this.messages[i];
      if (message.type === 'room_update') return message.room;
    }
    return null;
  }
}

const managers: RoomManager[] = [];
function makeManager(): RoomManager {
  const manager = new RoomManager();
  managers.push(manager);
  return manager;
}

afterEach(() => {
  while (managers.length > 0) managers.pop()?.dispose();
});

describe('RoomManager lobby flows', () => {
  it('quick-joins open lobbies, fills them, and creates a new room when all are full', () => {
    const manager = makeManager();
    const c1 = new TestClient(manager, 'c1');
    const c2 = new TestClient(manager, 'c2');
    const c3 = new TestClient(manager, 'c3');
    const c4 = new TestClient(manager, 'c4');
    const c5 = new TestClient(manager, 'c5');

    c1.sendToServer({ type: 'quick_join', nickname: 'One', colorId: 'coral' });
    const code1 = c1.lastRoom()?.code ?? '';
    expect(code1).toMatch(/^[A-Z]{4}$/);
    expect(c1.lastRoom()?.hostId).toBe('c1');

    c2.sendToServer({ type: 'quick_join', nickname: 'Two', colorId: 'coral' });
    c3.sendToServer({ type: 'quick_join', nickname: 'Three', colorId: 'azure' });
    c4.sendToServer({ type: 'quick_join', nickname: 'Four', colorId: 'lime' });
    const fullRoom = c4.lastRoom();
    expect(fullRoom?.code).toBe(code1);
    expect(fullRoom?.players.map((p) => p.nickname)).toEqual(['One', 'Two', 'Three', 'Four']);
    // Duplicate color requests fall back to the first free palette entry.
    expect(fullRoom?.players.map((p) => p.colorId)).toEqual(['coral', 'azure', 'lime', 'gold']);

    c5.sendToServer({ type: 'quick_join', nickname: 'Five', colorId: 'gold' });
    expect(c5.lastRoom()?.code).not.toBe(code1);
    expect(manager.getStats()).toMatchObject({ rooms: 2, connectedPlayers: 5 });
  });

  it('rejects joins for full / missing rooms and limits profile edits to the lobby', () => {
    const manager = makeManager();
    const host = new TestClient(manager, 'host');
    host.sendToServer({ type: 'create_room', nickname: 'Host', colorId: 'coral' });
    const code = host.lastRoom()?.code ?? '';

    const guest = new TestClient(manager, 'guest');
    guest.sendToServer({ type: 'join_room', roomCode: 'QQQQ', nickname: 'Guest', colorId: 'azure' });
    expect(guest.messages.at(-1)).toMatchObject({ type: 'error', code: 'ROOM_NOT_FOUND' });

    guest.sendToServer({ type: 'join_room', roomCode: code, nickname: 'Guest', colorId: 'azure' });
    guest.sendToServer({ type: 'update_player', colorId: 'coral' });
    expect(guest.messages.at(-1)).toMatchObject({ type: 'error', code: 'INVALID_COLOR' });
    guest.sendToServer({ type: 'update_player', nickname: '  Guest   Star  ', colorId: 'lime' });
    expect(guest.lastRoom()?.players.find((p) => p.id === 'guest')).toMatchObject({
      nickname: 'Guest Star',
      colorId: 'lime',
    });

    guest.sendToServer({ type: 'add_bot' });
    expect(guest.messages.at(-1)).toMatchObject({ type: 'error', code: 'NOT_HOST' });

    host.sendToServer({ type: 'add_bot' });
    host.sendToServer({ type: 'add_bot' });
    expect(host.lastRoom()?.players).toHaveLength(4);
    host.sendToServer({ type: 'add_bot' });
    expect(host.messages.at(-1)).toMatchObject({ type: 'error', code: 'ROOM_FULL_BOTS' });

    // Toggle ready and make sure the host can start with a guest + bots.
    guest.sendToServer({ type: 'toggle_ready', ready: true });
    host.sendToServer({ type: 'start_game' });
    expect(host.lastRoom()?.phase).toBe('playing');
    const snapshot = host.messages.find((message) => message.type === 'game_state');
    expect(snapshot?.type).toBe('game_state');
    if (snapshot?.type === 'game_state') {
      expect(snapshot.state.players).toHaveLength(4);
      expect(snapshot.state.players.filter((p) => p.isBot)).toHaveLength(2);
    }

    // Profile changes are locked during a match.
    guest.sendToServer({ type: 'update_player', nickname: 'Renamed' });
    expect(guest.messages.at(-1)).toMatchObject({ type: 'error', code: 'INVALID_STATE' });
  });

  it('migrates host to the next human when the host leaves the lobby', () => {
    const manager = makeManager();
    const host = new TestClient(manager, 'host');
    const guest = new TestClient(manager, 'guest');
    host.sendToServer({ type: 'create_room', nickname: 'Host', colorId: 'coral' });
    const code = host.lastRoom()?.code ?? '';
    guest.sendToServer({ type: 'join_room', roomCode: code, nickname: 'Guest', colorId: 'azure' });

    manager.removeClient(host);
    const updated = guest.lastRoom();
    expect(updated?.players).toHaveLength(1);
    expect(updated?.hostId).toBe('guest');
  });
});

describe('RoomManager cleanup', () => {
  it('keeps empty rooms for a 60 second grace period, then garbage-collects them', () => {
    const manager = makeManager();
    const host = new TestClient(manager, 'host');
    host.sendToServer({ type: 'create_room', nickname: 'Host', colorId: 'coral' });
    host.sendToServer({ type: 'add_bot' });
    const roomCode = host.lastRoom()?.code ?? '';

    manager.removeClient(host);
    const state = manager as unknown as {
      rooms: Map<string, { emptySince: number | null }>;
    };
    const room = state.rooms.get(roomCode);
    expect(room).toBeDefined();
    const emptySince = room?.emptySince ?? 0;
    expect(emptySince).toBeGreaterThan(0);

    expect(manager.cleanup(emptySince + ROOM_CLEANUP_MS - 1)).toBe(0);
    expect(state.rooms.has(roomCode)).toBe(true);
    expect(manager.cleanup(emptySince + ROOM_CLEANUP_MS)).toBe(1);
    expect(state.rooms.has(roomCode)).toBe(false);
    expect(manager.getStats().rooms).toBe(0);
  });

  it('marks a room abandoned when its last client disconnects mid-match', () => {
    const manager = makeManager();
    const host = new TestClient(manager, 'host');
    host.sendToServer({ type: 'create_room', nickname: 'Host', colorId: 'coral' });
    host.sendToServer({ type: 'add_bot' });
    const code = host.lastRoom()?.code ?? '';
    host.sendToServer({ type: 'start_game' });
    expect(host.lastRoom()?.phase).toBe('playing');

    manager.removeClient(host);
    const state = manager as unknown as {
      rooms: Map<string, { emptySince: number | null; loopTimer: ReturnType<typeof setTimeout> | null }>;
    };
    const room = state.rooms.get(code);
    expect(room?.emptySince).not.toBeNull();
    expect(room?.loopTimer).toBeNull();
    expect(manager.cleanup(Date.now() + ROOM_CLEANUP_MS + 100)).toBe(1);
    expect(manager.getStats().rooms).toBe(0);
  });
});
