import { randomUUID } from 'node:crypto';
import {
  MAX_PLAYERS,
  MIN_PLAYERS,
  NICKNAME_MAX_LENGTH,
  PLAYER_COLOR_IDS,
  ROOM_CLEANUP_MS,
  ROOM_CLEANUP_SWEEP_MS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  TICK_MS,
  isPlayerColorId,
} from '../shared/constants';
import type { PlayerColorId } from '../shared/constants';
import type {
  ClientMessage,
  MatchResults,
  RoomPhase,
  RoomPlayer,
  RoomState,
  ServerErrorCode,
  ServerMessage,
} from '../shared/types';
import { GameEngine, type EnginePlayerConfig } from './game/GameEngine';

export interface ClientConnection {
  id: string;
  send(message: ServerMessage): void;
}

const BOT_NAMES = ['Blaze', 'Bolt', 'Nova', 'Rocco', 'Pixel', 'Ember', 'Turbo', 'Sable'];
const MAX_NICKNAME_CODE_POINTS = NICKNAME_MAX_LENGTH;

export function sanitizeNickname(raw: string, fallback = 'Player'): string {
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return fallback;
  return Array.from(cleaned).slice(0, MAX_NICKNAME_CODE_POINTS).join('').trim() || fallback;
}

function normalizeRoomCode(raw: string): string {
  return raw.trim().toUpperCase();
}

/**
 * One lobby / match room. Owns its 20 Hz fixed-timestep timer, its connected
 * client sockets, its lobby roster, and the current authoritative GameEngine.
 */
export class Room {
  readonly code: string;
  phase: RoomPhase = 'lobby';
  hostId = '';
  /** Connected human players plus AI bots. Disconnected humans are removed. */
  members: RoomPlayer[] = [];
  results: MatchResults | null = null;
  matchId = 0;
  engine: GameEngine | null = null;
  readonly clients = new Map<string, ClientConnection>();
  /** Set when the last client leaves; drives the 60 second garbage collection. */
  emptySince: number | null = null;

  private loopTimer: ReturnType<typeof setTimeout> | null = null;
  private nextTickAt = 0;

  constructor(code: string) {
    this.code = code;
  }

  getRoomState(): RoomState {
    return {
      code: this.code,
      phase: this.phase,
      hostId: this.hostId,
      players: this.members.map((member) => ({
        id: member.id,
        nickname: member.nickname,
        colorId: member.colorId,
        isBot: member.isBot,
        ready: member.isBot ? true : member.ready,
      })),
      maxPlayers: MAX_PLAYERS,
      minPlayers: MIN_PLAYERS,
      matchId: this.matchId,
      results: this.results,
    };
  }

  broadcast(message: ServerMessage): void {
    for (const client of this.clients.values()) {
      try {
        client.send(message);
      } catch {
        // A dead socket is cleaned up by its close handler / heartbeat.
      }
    }
  }

  private broadcastRoomUpdate(): void {
    this.broadcast({ type: 'room_update', room: this.getRoomState() });
  }

  /* ------------------------------------------------------------------ */
  /* Match lifecycle & timer                                             */
  /* ------------------------------------------------------------------ */

  startMatch(): void {
    this.matchId++;
    this.phase = 'playing';
    this.results = null;

    for (const member of this.members) {
      if (!member.isBot) member.ready = false;
    }

    const enginePlayers: EnginePlayerConfig[] = this.members.map((member) => ({
      id: member.id,
      nickname: member.nickname,
      colorId: member.colorId,
      isBot: member.isBot,
    }));
    this.engine = new GameEngine({ matchId: this.matchId, players: enginePlayers });

    // room_update first so clients can reset match UI before snapshots arrive.
    this.broadcastRoomUpdate();
    this.broadcast({ type: 'game_state', state: this.engine.getSnapshot() });
    this.startLoop();
  }

  returnToLobby(): void {
    this.stopLoop();
    this.engine = null;
    this.results = null;
    this.phase = 'lobby';
    for (const member of this.members) {
      member.ready = member.isBot;
    }
    this.broadcastRoomUpdate();
  }

  private startLoop(): void {
    this.stopLoop();
    if (this.phase !== 'playing' || !this.engine || this.clients.size === 0) return;
    this.nextTickAt = performance.now() + TICK_MS;
    this.scheduleTick();
  }

  private scheduleTick(): void {
    const delay = Math.max(0, this.nextTickAt - performance.now());
    this.loopTimer = setTimeout(() => {
      this.loopTimer = null;
      if (this.phase !== 'playing' || !this.engine) return;
      // If every human vanished, the room is paused and awaits cleanup.
      if (this.clients.size === 0) return;

      const now = performance.now();
      this.nextTickAt += TICK_MS;
      // If the process stalled, skip missed ticks instead of spiralling.
      if (this.nextTickAt < now - TICK_MS * 2) this.nextTickAt = now;

      this.tickOnce();
      if (this.phase === 'playing' && this.loopTimer === null) this.scheduleTick();
    }, delay);
  }

  stopLoop(): void {
    if (this.loopTimer !== null) {
      clearTimeout(this.loopTimer);
      this.loopTimer = null;
    }
  }

  private tickOnce(): void {
    if (this.phase !== 'playing' || !this.engine) return;
    this.engine.tick();
    const snapshot = this.engine.getSnapshot();
    this.broadcast({ type: 'game_state', state: snapshot });

    if (!this.engine.isPlaying) {
      this.completeMatch(false);
    }
  }

  /**
   * @param sendFinalSnapshot true when the match ended outside a tick (forfeit),
   * so the final elimination event has not been broadcast yet.
   */
  completeMatch(sendFinalSnapshot: boolean): void {
    if (!this.engine) return;
    if (this.phase === 'ended' && this.results) return;

    this.stopLoop();
    this.phase = 'ended';
    this.results = this.engine.getResults();

    if (sendFinalSnapshot) {
      this.broadcast({ type: 'game_state', state: this.engine.getSnapshot() });
    }
    this.broadcast({ type: 'match_over', results: this.results });
    this.broadcastRoomUpdate();
  }
}

/**
 * In-memory room registry and lobby/match coordinator. All lobby rules are
 * enforced here: unique colors, host-only controls, ready checks, bot
 * management, quick-join, and empty-room cleanup.
 */
export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private readonly clientRooms = new Map<string, Room>();
  private readonly sweepTimer: ReturnType<typeof setInterval>;

  constructor() {
    this.sweepTimer = setInterval(() => {
      this.cleanup();
    }, ROOM_CLEANUP_SWEEP_MS);
    // Do not keep a test runner or CLI process alive because of housekeeping.
    this.sweepTimer.unref?.();
  }

  /* ------------------------------------------------------------------ */
  /* Public API used by the WebSocket server                             */
  /* ------------------------------------------------------------------ */

  handleMessage(client: ClientConnection, message: ClientMessage): void {
    switch (message.type) {
      case 'ping':
        client.send({ type: 'pong', t: message.t, serverTime: Date.now() });
        return;
      case 'leave_room':
        this.leaveRoom(client);
        return;
      case 'create_room':
        this.handleCreateRoom(client, message.nickname, message.colorId);
        return;
      case 'join_room':
        this.handleJoinRoom(client, message.roomCode, message.nickname, message.colorId);
        return;
      case 'quick_join':
        this.handleQuickJoin(client, message.nickname, message.colorId);
        return;
      case 'update_player':
        this.handleUpdatePlayer(client, message.nickname, message.colorId);
        return;
      case 'toggle_ready':
        this.handleToggleReady(client, message.ready);
        return;
      case 'add_bot':
        this.handleAddBot(client);
        return;
      case 'remove_bot':
        this.handleRemoveBot(client, message.botId);
        return;
      case 'start_game':
        this.handleStartGame(client);
        return;
      case 'return_to_lobby':
        this.handleReturnToLobby(client);
        return;
      case 'input': {
        const room = this.getClientRoom(client);
        if (!room || room.phase !== 'playing' || !room.engine) return;
        room.engine.setInput(client.id, message.direction, message.seq);
        return;
      }
      case 'place_bomb': {
        const room = this.getClientRoom(client);
        if (!room || room.phase !== 'playing' || !room.engine) return;
        room.engine.requestPlaceBomb(client.id);
        return;
      }
    }
  }

  /** Called by the WebSocket layer when a socket closes or times out. */
  removeClient(client: ClientConnection): void {
    const room = this.getClientRoom(client);
    if (!room) return;
    this.detachClient(room, client.id);
  }

  cleanup(now: number = Date.now()): number {
    let removed = 0;
    for (const [code, room] of this.rooms) {
      if (
        room.clients.size === 0 &&
        room.emptySince !== null &&
        now - room.emptySince >= ROOM_CLEANUP_MS
      ) {
        room.stopLoop();
        room.engine = null;
        this.rooms.delete(code);
        removed++;
      }
    }
    return removed;
  }

  getStats(): { rooms: number; activeGames: number; connectedPlayers: number } {
    let activeGames = 0;
    for (const room of this.rooms.values()) {
      if (room.phase === 'playing') activeGames++;
    }
    return {
      rooms: this.rooms.size,
      activeGames,
      connectedPlayers: this.clientRooms.size,
    };
  }

  dispose(): void {
    clearInterval(this.sweepTimer);
    for (const room of this.rooms.values()) room.stopLoop();
    this.rooms.clear();
    this.clientRooms.clear();
  }

  /* ------------------------------------------------------------------ */
  /* Lobby handlers                                                      */
  /* ------------------------------------------------------------------ */

  private handleCreateRoom(
    client: ClientConnection,
    nickname: string,
    colorId: PlayerColorId,
  ): void {
    this.leaveCurrentRoomSilently(client);
    const room = new Room(this.generateRoomCode());
    this.rooms.set(room.code, room);
    this.attachClient(room, client, nickname, colorId);
  }

  private handleJoinRoom(
    client: ClientConnection,
    rawCode: string,
    nickname: string,
    colorId: PlayerColorId,
  ): void {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) {
      this.sendError(client, 'ROOM_NOT_FOUND', `No room found with code ${code}.`);
      return;
    }
    if (room.phase === 'playing') {
      this.sendError(client, 'ROOM_IN_PROGRESS', 'That room is already in a match. Wait for it to finish.');
      return;
    }
    if (room.phase === 'ended') {
      this.sendError(client, 'ROOM_ENDED', "That room's match has ended. Ask the host for a fresh room code.");
      return;
    }
    if (room.members.length >= MAX_PLAYERS) {
      this.sendError(client, 'ROOM_FULL', 'That room is full (4 / 4 players).');
      return;
    }

    this.leaveCurrentRoomSilently(client);
    this.attachClient(room, client, nickname, colorId);
  }

  private handleQuickJoin(
    client: ClientConnection,
    nickname: string,
    colorId: PlayerColorId,
  ): void {
    // Prefer the fullest joinable public lobby so matches start sooner.
    const candidates = Array.from(this.rooms.values())
      .filter(
        (room) =>
          room.phase === 'lobby' &&
          room.clients.size > 0 &&
          room.members.length < MAX_PLAYERS,
      )
      .sort((a, b) => b.members.length - a.members.length || a.code.localeCompare(b.code));

    this.leaveCurrentRoomSilently(client);

    const target = candidates[0];
    if (target) {
      this.attachClient(target, client, nickname, colorId);
      return;
    }

    const room = new Room(this.generateRoomCode());
    this.rooms.set(room.code, room);
    this.attachClient(room, client, nickname, colorId);
  }

  private handleUpdatePlayer(
    client: ClientConnection,
    nickname: string | undefined,
    colorId: PlayerColorId | undefined,
  ): void {
    const room = this.getClientRoom(client);
    if (!room) {
      this.sendError(client, 'NOT_IN_ROOM', 'Join a room before editing your profile.');
      return;
    }
    if (room.phase !== 'lobby') {
      this.sendError(client, 'INVALID_STATE', 'Names and colors can only be changed in the lobby.');
      return;
    }
    const member = room.members.find((candidate) => candidate.id === client.id);
    if (!member) return;

    if (colorId !== undefined) {
      const takenByOther = room.members.some(
        (other) => other.id !== member.id && other.colorId === colorId,
      );
      if (takenByOther) {
        this.sendError(client, 'INVALID_COLOR', 'That color is already taken in this room.');
        return;
      }
    }

    if (nickname !== undefined) {
      const cleaned = sanitizeNickname(nickname, '');
      if (!cleaned) {
        this.sendError(client, 'INVALID_MESSAGE', 'Nickname cannot be empty.');
        return;
      }
      member.nickname = cleaned;
    }
    if (colorId !== undefined) {
      member.colorId = colorId;
    }

    room.broadcast({ type: 'room_update', room: room.getRoomState() });
  }

  private handleToggleReady(client: ClientConnection, ready: boolean): void {
    const room = this.getClientRoom(client);
    if (!room) {
      this.sendError(client, 'NOT_IN_ROOM', 'Join a room before readying up.');
      return;
    }
    if (room.phase !== 'lobby') {
      this.sendError(client, 'INVALID_STATE', 'Ready states can only be changed in the lobby.');
      return;
    }
    const member = room.members.find((candidate) => candidate.id === client.id && !candidate.isBot);
    if (!member) return;
    member.ready = ready;
    room.broadcast({ type: 'room_update', room: room.getRoomState() });
  }

  private handleAddBot(client: ClientConnection): void {
    const room = this.getClientRoom(client);
    if (!room) {
      this.sendError(client, 'NOT_IN_ROOM', 'Create or join a room first.');
      return;
    }
    if (room.hostId !== client.id) {
      this.sendError(client, 'NOT_HOST', 'Only the host can add bots.');
      return;
    }
    if (room.phase !== 'lobby') {
      this.sendError(client, 'INVALID_STATE', 'Bots can only be added in the lobby.');
      return;
    }
    if (room.members.length >= MAX_PLAYERS) {
      this.sendError(client, 'ROOM_FULL_BOTS', 'The room is full (4 / 4 players).');
      return;
    }

    const usedNames = new Set(room.members.map((member) => member.nickname.toLowerCase()));
    const botName =
      BOT_NAMES.find((name) => !usedNames.has(name.toLowerCase())) ??
      `Bot ${room.members.filter((member) => member.isBot).length + 1}`;
    const bot: RoomPlayer = {
      id: `bot-${randomUUID().slice(0, 8)}`,
      nickname: sanitizeNickname(botName, 'Bot'),
      colorId: this.pickColor(undefined, room.members),
      isBot: true,
      ready: true,
    };
    room.members.push(bot);
    room.broadcast({ type: 'room_update', room: room.getRoomState() });
  }

  private handleRemoveBot(client: ClientConnection, botId: string | undefined): void {
    const room = this.getClientRoom(client);
    if (!room) {
      this.sendError(client, 'NOT_IN_ROOM', 'Create or join a room first.');
      return;
    }
    if (room.hostId !== client.id) {
      this.sendError(client, 'NOT_HOST', 'Only the host can remove bots.');
      return;
    }
    if (room.phase !== 'lobby') {
      this.sendError(client, 'INVALID_STATE', 'Bots can only be removed in the lobby.');
      return;
    }

    let index = -1;
    if (botId !== undefined) {
      index = room.members.findIndex((member) => member.isBot && member.id === botId);
    } else {
      for (let i = room.members.length - 1; i >= 0; i--) {
        if (room.members[i].isBot) {
          index = i;
          break;
        }
      }
    }

    if (index < 0) {
      this.sendError(client, 'NO_BOTS', 'There are no bots to remove.');
      return;
    }
    room.members.splice(index, 1);
    room.broadcast({ type: 'room_update', room: room.getRoomState() });
  }

  private handleStartGame(client: ClientConnection): void {
    const room = this.getClientRoom(client);
    if (!room) {
      this.sendError(client, 'NOT_IN_ROOM', 'Create or join a room first.');
      return;
    }
    if (room.hostId !== client.id) {
      this.sendError(client, 'NOT_HOST', 'Only the host can start the match.');
      return;
    }
    if (room.phase === 'playing') {
      this.sendError(client, 'ALREADY_PLAYING', 'A match is already in progress.');
      return;
    }
    if (room.members.length < MIN_PLAYERS) {
      this.sendError(client, 'NOT_ENOUGH_PLAYERS', 'You need at least 2 players. Add an AI bot to play solo!');
      return;
    }
    if (room.members.length > MAX_PLAYERS) {
      this.sendError(client, 'ROOM_FULL', 'A room can hold at most 4 players.');
      return;
    }
    if (room.phase === 'lobby') {
      const notReady = room.members.find(
        (member) => !member.isBot && member.id !== room.hostId && !member.ready,
      );
      if (notReady) {
        this.sendError(client, 'NOT_ALL_READY', `Waiting for ${notReady.nickname} to ready up.`);
        return;
      }
    }
    room.startMatch();
  }

  private handleReturnToLobby(client: ClientConnection): void {
    const room = this.getClientRoom(client);
    if (!room) {
      this.sendError(client, 'NOT_IN_ROOM', 'You are not in a room.');
      return;
    }
    if (room.hostId !== client.id) {
      this.sendError(client, 'NOT_HOST', 'Only the host can return the room to the lobby.');
      return;
    }
    if (room.phase === 'playing') {
      this.sendError(client, 'INVALID_STATE', 'Finish the current match before returning to the lobby.');
      return;
    }
    if (room.phase === 'ended') {
      room.returnToLobby();
    }
  }

  private leaveRoom(client: ClientConnection): void {
    const room = this.getClientRoom(client);
    if (room) {
      this.detachClient(room, client.id);
    }
    client.send({ type: 'left_room' });
  }

  /* ------------------------------------------------------------------ */
  /* Membership helpers                                                  */
  /* ------------------------------------------------------------------ */

  private attachClient(
    room: Room,
    client: ClientConnection,
    rawNickname: string,
    requestedColor: PlayerColorId,
  ): void {
    const colorId = this.pickColor(requestedColor, room.members);
    const member: RoomPlayer = {
      id: client.id,
      nickname: sanitizeNickname(rawNickname),
      colorId,
      isBot: false,
      ready: false,
    };

    room.clients.set(client.id, client);
    room.members.push(member);
    room.emptySince = null;
    this.clientRooms.set(client.id, room);

    const hostPresent = room.members.some(
      (candidate) => candidate.id === room.hostId && !candidate.isBot,
    );
    if (!hostPresent) {
      room.hostId = member.id;
    }

    room.broadcast({ type: 'room_update', room: room.getRoomState() });
  }

  /**
   * Removes a human client from a room. Handles mid-match forfeits, host
   * migration, empty-room marking, and all resulting broadcasts.
   */
  private detachClient(room: Room, clientId: string): void {
    if (!room.clients.has(clientId)) return;

    const wasHost = room.hostId === clientId;
    const wasPlaying = room.phase === 'playing';
    const engine = room.engine;

    room.clients.delete(clientId);
    if (this.clientRooms.get(clientId) === room) {
      this.clientRooms.delete(clientId);
    }
    room.members = room.members.filter((member) => member.id !== clientId);

    if (wasHost || !room.members.some((m) => m.id === room.hostId && !m.isBot)) {
      const nextHost = room.members.find((member) => !member.isBot);
      room.hostId = nextHost ? nextHost.id : '';
    }

    if (room.clients.size === 0) {
      room.emptySince = Date.now();
      room.stopLoop();
    }

    if (wasPlaying && engine) {
      let forfeited = false;
      if (engine.isPlaying && engine.players.some((player) => player.id === clientId)) {
        engine.forfeitPlayer(clientId);
        forfeited = true;
      }

      if (engine.phase === 'ended') {
        room.completeMatch(forfeited);
        return;
      }

      if (room.clients.size > 0) {
        if (forfeited) {
          room.broadcast({ type: 'game_state', state: engine.getSnapshot() });
        }
        room.broadcast({ type: 'room_update', room: room.getRoomState() });
      }
      return;
    }

    if (room.clients.size > 0) {
      room.broadcast({ type: 'room_update', room: room.getRoomState() });
    }
  }

  private leaveCurrentRoomSilently(client: ClientConnection): void {
    const room = this.getClientRoom(client);
    if (room) this.detachClient(room, client.id);
  }

  private getClientRoom(client: ClientConnection): Room | undefined {
    return this.clientRooms.get(client.id);
  }

  private sendError(client: ClientConnection, code: ServerErrorCode, message: string): void {
    client.send({ type: 'error', code, message });
  }

  private pickColor(requested: PlayerColorId | undefined, members: RoomPlayer[]): PlayerColorId {
    const used = new Set(members.map((member) => member.colorId));
    if (requested && isPlayerColorId(requested) && !used.has(requested)) {
      return requested;
    }
    const free = PLAYER_COLOR_IDS.find((id) => !used.has(id));
    return free ?? requested ?? PLAYER_COLOR_IDS[0];
  }

  private generateRoomCode(): string {
    for (let attempt = 0; attempt < 256; attempt++) {
      let code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
        code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    // Extremely unlikely fallback for a nearly saturated code space.
    for (const a of ROOM_CODE_ALPHABET) {
      for (const b of ROOM_CODE_ALPHABET) {
        const code = `${a}${b}${ROOM_CODE_ALPHABET[0]}${ROOM_CODE_ALPHABET[1]}`;
        if (!this.rooms.has(code)) return code;
      }
    }
    return `ZZ${Math.floor(Math.random() * 90 + 10)}`;
  }
}
