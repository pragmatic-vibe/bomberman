/**
 * Shared constants used by both the authoritative server engine and the client.
 * Keeping these in one place guarantees the renderer and simulation agree on
 * grid dimensions, timings, movement thresholds, and power-up caps.
 */

export const GRID_WIDTH = 15;
export const GRID_HEIGHT = 13;
export const TILE_SIZE = 48;

export const TICK_RATE = 20;
export const TICK_MS = 1000 / TICK_RATE;
export const TICK_SECONDS = 1 / TICK_RATE;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;

/** A four-letter uppercase room code, e.g. BOOM. */
export const ROOM_CODE_LENGTH = 4;
export const NICKNAME_MAX_LENGTH = 14;

/** Empty/abandoned rooms are garbage-collected after this grace period. */
export const ROOM_CLEANUP_MS = 60_000;
export const ROOM_CLEANUP_SWEEP_MS = 10_000;

export const MATCH_DURATION_MS = 120_000;
export const SUDDEN_DEATH_START_MS = 30_000;
export const SUDDEN_DEATH_INTERVAL_MS = 1_500;

export const SPAWN_INVULNERABILITY_MS = 2_000;

export const BASE_MOVE_SPEED = 4.2; // tiles per second
export const SPEED_UP_MULTIPLIER = 1.15;
export const MAX_SPEED_MULTIPLIER = 1.8;
export const MAX_BOMBS = 6;
export const BASE_BLAST_RADIUS = 2;
export const MAX_BLAST_RADIUS = 7;

export const BOMB_FUSE_MS = 3_000;
export const EXPLOSION_DURATION_MS = 450;
export const BOMB_KICK_SPEED = 6.0; // tiles per second

/** Continuous players move in a 1-tile corridor with this collision radius. */
export const PLAYER_RADIUS = 0.3;
/** Half-size of a bomb's solid axis-aligned collision box, in tiles. */
export const BOMB_HALF_SIZE = 0.42;

/** Corner assist window: a turn is accepted within this many tiles of a lane center. */
export const CORNER_ASSIST_THRESHOLD = 0.35;
/** Lateral speed used to smoothly nudge a player toward the lane center. */
export const CORNER_ASSIST_SPEED = 6.0; // tiles per second

/** Procedural arena generation. */
export const CRATE_DENSITY = 0.65;
export const POWER_UP_DROP_CHANCE = 0.35;

export const TILE_EMPTY = 0 as const;
export const TILE_INDESTRUCTIBLE = 1 as const;
export const TILE_DESTRUCTIBLE = 2 as const;

export const TileType = {
  EMPTY: TILE_EMPTY,
  INDESTRUCTIBLE: TILE_INDESTRUCTIBLE,
  DESTRUCTIBLE: TILE_DESTRUCTIBLE,
} as const;

export const DIRECTIONS = ['up', 'down', 'left', 'right'] as const;
export type Direction = (typeof DIRECTIONS)[number];

export const POWER_UP_TYPES = ['BOMB_UP', 'FIRE_UP', 'SPEED_UP', 'KICK'] as const;
export type PowerUpType = (typeof POWER_UP_TYPES)[number];

export const POWER_UP_WEIGHTS: Record<PowerUpType, number> = {
  BOMB_UP: 0.28,
  FIRE_UP: 0.28,
  SPEED_UP: 0.24,
  KICK: 0.2,
};

export const DIRECTION_DELTAS: Record<Direction, { dx: number; dy: number }> = {
  up: { dx: 0, dy: -1 },
  down: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
};

export const PLAYER_COLOR_IDS = ['coral', 'azure', 'lime', 'gold'] as const;
export type PlayerColorId = (typeof PLAYER_COLOR_IDS)[number];

export interface PlayerColor {
  id: PlayerColorId;
  name: string;
  hex: string;
  light: string;
  dark: string;
}

export const PLAYER_COLORS: readonly PlayerColor[] = [
  { id: 'coral', name: 'Coral', hex: '#ff5d73', light: '#ff9aa8', dark: '#a91f3b' },
  { id: 'azure', name: 'Azure', hex: '#35a7ff', light: '#8bd0ff', dark: '#0f5ca8' },
  { id: 'lime', name: 'Lime', hex: '#64d95a', light: '#aef4a1', dark: '#237f2a' },
  { id: 'gold', name: 'Gold', hex: '#ffc63d', light: '#ffe68d', dark: '#a86c00' },
] as const;

export const PLAYER_COLOR_MAP: Record<PlayerColorId, PlayerColor> = {
  coral: PLAYER_COLORS[0],
  azure: PLAYER_COLORS[1],
  lime: PLAYER_COLORS[2],
  gold: PLAYER_COLORS[3],
};

export function isPlayerColorId(value: unknown): value is PlayerColorId {
  return typeof value === 'string' && (PLAYER_COLOR_IDS as readonly string[]).includes(value);
}

export function isPowerUpType(value: unknown): value is PowerUpType {
  return typeof value === 'string' && (POWER_UP_TYPES as readonly string[]).includes(value);
}

export function isDirection(value: unknown): value is Direction {
  return typeof value === 'string' && (DIRECTIONS as readonly string[]).includes(value);
}

/** Classic four-corner spawn points, clockwise from top-left. */
export const SPAWN_POINTS: ReadonlyArray<{ col: number; row: number }> = [
  { col: 1, row: 1 },
  { col: GRID_WIDTH - 2, row: 1 },
  { col: 1, row: GRID_HEIGHT - 2 },
  { col: GRID_WIDTH - 2, row: GRID_HEIGHT - 2 },
];

/** The three-tile L-shaped safe zone at each spawn. */
export const SPAWN_SAFE_ZONES: ReadonlyArray<ReadonlyArray<{ col: number; row: number }>> = [
  [
    { col: 1, row: 1 },
    { col: 2, row: 1 },
    { col: 1, row: 2 },
  ],
  [
    { col: GRID_WIDTH - 2, row: 1 },
    { col: GRID_WIDTH - 3, row: 1 },
    { col: GRID_WIDTH - 2, row: 2 },
  ],
  [
    { col: 1, row: GRID_HEIGHT - 2 },
    { col: 2, row: GRID_HEIGHT - 2 },
    { col: 1, row: GRID_HEIGHT - 3 },
  ],
  [
    { col: GRID_WIDTH - 2, row: GRID_HEIGHT - 2 },
    { col: GRID_WIDTH - 3, row: GRID_HEIGHT - 2 },
    { col: GRID_WIDTH - 2, row: GRID_HEIGHT - 3 },
  ],
];

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
