import type { Direction, PlayerColorId, PowerUpType } from './constants';

export type TileValue = 0 | 1 | 2;

export type RoomPhase = 'lobby' | 'playing' | 'ended';

export type GameEvent =
  | { type: 'bomb_placed'; playerId: string; col: number; row: number }
  | { type: 'kick'; playerId: string; bombId: number }
  | {
      type: 'crate_destroyed';
      col: number;
      row: number;
      byPlayerId: string | null;
      powerUp: PowerUpType | null;
    }
  | { type: 'pickup'; playerId: string; powerUp: PowerUpType }
  | {
      type: 'eliminated';
      playerId: string;
      cause: 'flame' | 'sudden_death' | 'disconnect';
      byPlayerId: string | null;
    }
  | { type: 'block_fall'; col: number; row: number };

/* ------------------------------------------------------------------ */
/* Lobby / room snapshots                                              */
/* ------------------------------------------------------------------ */

export interface RoomPlayer {
  id: string;
  nickname: string;
  colorId: PlayerColorId;
  isBot: boolean;
  ready: boolean;
}

export interface RoomState {
  code: string;
  phase: RoomPhase;
  hostId: string;
  players: RoomPlayer[];
  maxPlayers: number;
  minPlayers: number;
  /** Increments every time a new match starts. */
  matchId: number;
  results: MatchResults | null;
}

/* ------------------------------------------------------------------ */
/* Game snapshot (server -> client, 20 Hz)                             */
/* ------------------------------------------------------------------ */

export interface PlayerSnapshot {
  id: string;
  nickname: string;
  colorId: PlayerColorId;
  isBot: boolean;
  /** Continuous tile-space coordinates where integers are cell centers. */
  x: number;
  y: number;
  dir: Direction;
  alive: boolean;
  invulnerable: boolean;
  maxBombs: number;
  blastRadius: number;
  speed: number;
  hasKick: boolean;
  kills: number;
  cratesBroken: number;
  powerUpsCollected: number;
}

export interface BombSnapshot {
  id: number;
  ownerId: string;
  x: number;
  y: number;
  /** Milliseconds left on the 3 second fuse. */
  fuseMs: number;
  range: number;
  slidingDir: Direction | null;
}

export interface ExplosionSnapshot {
  id: number;
  col: number;
  row: number;
  ownerId: string;
  /** Ticks left before this flame cell disappears (for reference / debugging). */
  ttl: number;
  maxTtl: number;
}

export interface PowerUpSnapshot {
  id: number;
  type: PowerUpType;
  col: number;
  row: number;
}

export interface GameSnapshot {
  matchId: number;
  tick: number;
  /** Server-side match phase. */
  phase: 'playing' | 'ended';
  remainingMs: number;
  suddenDeath: boolean;
  /** Before sudden death: countdown to it. During: countdown to the next falling block. */
  nextSuddenDeathMs: number;
  /** Row-major tile array of GRID_WIDTH * GRID_HEIGHT values. */
  tiles: TileValue[];
  players: PlayerSnapshot[];
  bombs: BombSnapshot[];
  explosions: ExplosionSnapshot[];
  powerUps: PowerUpSnapshot[];
  /** Ephemeral events produced on this tick. */
  events: GameEvent[];
  aliveCount: number;
}

/* ------------------------------------------------------------------ */
/* Match results                                                       */
/* ------------------------------------------------------------------ */

export type MatchEndReason = 'last_survivor' | 'draw' | 'timeout';

export interface PlayerResult {
  playerId: string;
  nickname: string;
  colorId: PlayerColorId;
  isBot: boolean;
  placement: number;
  kills: number;
  cratesBroken: number;
  powerUpsCollected: number;
  survivedMs: number;
  eliminatedBy: string | null;
}

export interface MatchResults {
  matchId: number;
  winnerId: string | null;
  isDraw: boolean;
  reason: MatchEndReason;
  durationMs: number;
  standings: PlayerResult[];
}

/* ------------------------------------------------------------------ */
/* Strictly typed WebSocket protocol                                   */
/* ------------------------------------------------------------------ */

export type ClientMessage =
  | { type: 'create_room'; nickname: string; colorId: PlayerColorId }
  | { type: 'join_room'; roomCode: string; nickname: string; colorId: PlayerColorId }
  | { type: 'quick_join'; nickname: string; colorId: PlayerColorId }
  | { type: 'update_player'; nickname?: string; colorId?: PlayerColorId }
  | { type: 'toggle_ready'; ready: boolean }
  | { type: 'add_bot' }
  | { type: 'remove_bot'; botId?: string }
  | { type: 'start_game' }
  | { type: 'return_to_lobby' }
  | { type: 'leave_room' }
  | { type: 'input'; seq: number; direction: Direction | null }
  | { type: 'place_bomb' }
  | { type: 'ping'; t: number };

export type ServerErrorCode =
  | 'BAD_JSON'
  | 'INVALID_MESSAGE'
  | 'RATE_LIMITED'
  | 'NOT_IN_ROOM'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'ROOM_IN_PROGRESS'
  | 'ROOM_ENDED'
  | 'INVALID_ROOM_CODE'
  | 'INVALID_COLOR'
  | 'NOT_HOST'
  | 'NOT_ENOUGH_PLAYERS'
  | 'NOT_ALL_READY'
  | 'ROOM_FULL_BOTS'
  | 'NO_BOTS'
  | 'ALREADY_PLAYING'
  | 'INVALID_STATE'
  | 'SERVER_ERROR';

export type ServerMessage =
  | { type: 'welcome'; clientId: string; serverTime: number }
  | { type: 'room_update'; room: RoomState }
  | { type: 'game_state'; state: GameSnapshot }
  | { type: 'match_over'; results: MatchResults }
  | { type: 'left_room' }
  | { type: 'pong'; t: number; serverTime: number }
  | { type: 'error'; code: ServerErrorCode; message: string };

/** Local-only helper used by the renderer for power-up badge styling. */
export interface PowerUpMeta {
  label: string;
  shortLabel: string;
  color: string;
  light: string;
  dark: string;
}

export const POWER_UP_META: Record<PowerUpType, PowerUpMeta> = {
  BOMB_UP: {
    label: '+1 BOMB',
    shortLabel: 'Bomb Up',
    color: '#2f9bff',
    light: '#8fd2ff',
    dark: '#0d58b5',
  },
  FIRE_UP: {
    label: '+1 FIRE',
    shortLabel: 'Fire Up',
    color: '#ff6b35',
    light: '#ffb07a',
    dark: '#b52c0c',
  },
  SPEED_UP: {
    label: '+15% SPEED',
    shortLabel: 'Speed Up',
    color: '#ffd23f',
    light: '#fff0a3',
    dark: '#b37700',
  },
  KICK: {
    label: 'KICK!',
    shortLabel: 'Kick',
    color: '#45dc8a',
    light: '#a5f5c8',
    dark: '#117a46',
  },
};
