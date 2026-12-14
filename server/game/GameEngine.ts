import {
  BASE_BLAST_RADIUS,
  BASE_MOVE_SPEED,
  BOMB_FUSE_MS,
  BOMB_HALF_SIZE,
  BOMB_KICK_SPEED,
  CORNER_ASSIST_SPEED,
  CORNER_ASSIST_THRESHOLD,
  DIRECTION_DELTAS,
  DIRECTIONS,
  EXPLOSION_DURATION_MS,
  GRID_HEIGHT,
  MAX_BLAST_RADIUS,
  MAX_BOMBS,
  MAX_SPEED_MULTIPLIER,
  MATCH_DURATION_MS,
  PLAYER_RADIUS,
  POWER_UP_DROP_CHANCE,
  POWER_UP_TYPES,
  POWER_UP_WEIGHTS,
  SPAWN_INVULNERABILITY_MS,
  SPAWN_POINTS,
  SPEED_UP_MULTIPLIER,
  SUDDEN_DEATH_INTERVAL_MS,
  SUDDEN_DEATH_START_MS,
  TICK_MS,
  TICK_SECONDS,
  TILE_DESTRUCTIBLE,
  TILE_EMPTY,
  TILE_INDESTRUCTIBLE,
} from '../../shared/constants';
import type { Direction, PlayerColorId, PowerUpType } from '../../shared/constants';
import type {
  GameEvent,
  GameSnapshot,
  MatchEndReason,
  MatchResults,
  PlayerResult,
  TileValue,
} from '../../shared/types';
import { BotAI } from './BotAI';
import {
  buildSuddenDeathSpiral,
  cellKey,
  generateMap,
  idx,
  inBounds,
  type Cell,
} from './map';

const BOMB_FUSE_TICKS = Math.round(BOMB_FUSE_MS / TICK_MS);
const EXPLOSION_TTL_TICKS = Math.round(EXPLOSION_DURATION_MS / TICK_MS);
const MATCH_DURATION_TICKS = Math.round(MATCH_DURATION_MS / TICK_MS);
const SUDDEN_DEATH_START_TICKS = Math.round(SUDDEN_DEATH_START_MS / TICK_MS);
const SUDDEN_DEATH_INTERVAL_TICKS = Math.round(SUDDEN_DEATH_INTERVAL_MS / TICK_MS);
const SPAWN_INVULNERABILITY_TICKS = Math.round(SPAWN_INVULNERABILITY_MS / TICK_MS);
const EPSILON = 1e-9;

export interface EnginePlayerConfig {
  id: string;
  nickname: string;
  colorId: PlayerColorId;
  isBot: boolean;
}

export interface EnginePlayer {
  id: string;
  nickname: string;
  colorId: PlayerColorId;
  isBot: boolean;
  spawnIndex: number;
  x: number;
  y: number;
  /** Last accepted / facing direction. Also used as the buffered movement axis. */
  dir: Direction;
  desiredDir: Direction | null;
  alive: boolean;
  invulnerableTicks: number;
  maxBombs: number;
  blastRadius: number;
  speed: number;
  hasKick: boolean;
  kills: number;
  cratesBroken: number;
  powerUpsCollected: number;
  bombRequested: boolean;
  lastInputSeq: number;
  eliminatedAtTick: number | null;
  eliminatedBy: string | null;
}

export interface EngineBomb {
  id: number;
  ownerId: string;
  x: number;
  y: number;
  fuseTicks: number;
  range: number;
  /** Players who may still walk off this bomb's tile. Cleared once they leave. */
  passable: Set<string>;
  slideDir: Direction | null;
  slideTarget: Cell | null;
}

export interface EnginePowerUp {
  id: number;
  type: PowerUpType;
  col: number;
  row: number;
}

export interface EngineExplosion {
  id: number;
  col: number;
  row: number;
  ownerId: string;
  ttl: number;
  maxTtl: number;
}

export interface GameEngineConfig {
  matchId: number;
  players: EnginePlayerConfig[];
  rng?: () => number;
}

function overlapAABB(
  ax: number,
  ay: number,
  ah: number,
  bx: number,
  by: number,
  bh: number,
): boolean {
  return Math.abs(ax - bx) < ah + bh - EPSILON && Math.abs(ay - by) < ah + bh - EPSILON;
}

function isPerpendicular(a: Direction, b: Direction): boolean {
  const aHorizontal = a === 'left' || a === 'right';
  const bHorizontal = b === 'left' || b === 'right';
  return aHorizontal !== bHorizontal;
}

function laneOffset(player: EnginePlayer, dir: Direction): number {
  if (dir === 'left' || dir === 'right') {
    return Math.round(player.y) - player.y;
  }
  return Math.round(player.x) - player.x;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Server-authoritative Bomberman simulation. The engine owns every piece of
 * mutable match state and advances deterministically by one fixed 50ms tick.
 */
export class GameEngine {
  readonly matchId: number;
  readonly tiles: TileValue[];
  readonly players: EnginePlayer[];
  bombs: EngineBomb[] = [];
  powerUps: EnginePowerUp[] = [];
  explosions: EngineExplosion[] = [];

  tickCount = 0;
  remainingTicks: number = MATCH_DURATION_TICKS;
  suddenDeath = false;
  nextDropTick = 0;
  phase: 'playing' | 'ended' = 'playing';

  private events: GameEvent[] = [];
  private results: MatchResults | null = null;
  private readonly rng: () => number;
  private readonly bots = new BotAI();
  private readonly spiral: Cell[];
  private suddenDeathIndex = 0;
  private nextBombId = 1;
  private nextPowerUpId = 1;
  private nextExplosionId = 1;

  constructor(config: GameEngineConfig) {
    this.matchId = config.matchId;
    this.rng = config.rng ?? Math.random;
    this.tiles = generateMap(this.rng);
    this.spiral = buildSuddenDeathSpiral(this.tiles);

    this.players = config.players.slice(0, SPAWN_POINTS.length).map((configPlayer, index) => {
      const spawn = SPAWN_POINTS[index];
      const upperSpawn = spawn.row < GRID_HEIGHT / 2;
      return {
        id: configPlayer.id,
        nickname: configPlayer.nickname,
        colorId: configPlayer.colorId,
        isBot: configPlayer.isBot,
        spawnIndex: index,
        x: spawn.col,
        y: spawn.row,
        dir: upperSpawn ? 'down' : 'up',
        desiredDir: null,
        alive: true,
        invulnerableTicks: SPAWN_INVULNERABILITY_TICKS,
        maxBombs: 1,
        blastRadius: BASE_BLAST_RADIUS,
        speed: BASE_MOVE_SPEED,
        hasKick: false,
        kills: 0,
        cratesBroken: 0,
        powerUpsCollected: 0,
        bombRequested: false,
        lastInputSeq: 0,
        eliminatedAtTick: null,
        eliminatedBy: null,
      };
    });
  }

  get isPlaying(): boolean {
    return this.phase === 'playing';
  }

  get aliveCount(): number {
    let count = 0;
    for (const player of this.players) {
      if (player.alive) count++;
    }
    return count;
  }

  /* ------------------------------------------------------------------ */
  /* Public controls used by the room and bot AI                         */
  /* ------------------------------------------------------------------ */

  setInput(playerId: string, direction: Direction | null, seq: number): void {
    const player = this.players.find((p) => p.id === playerId);
    if (!player || player.isBot || !player.alive) return;
    if (!Number.isInteger(seq) || seq <= player.lastInputSeq) return;
    player.lastInputSeq = seq;
    player.desiredDir = direction;
  }

  requestPlaceBomb(playerId: string): void {
    const player = this.players.find((p) => p.id === playerId);
    if (!player || player.isBot || !player.alive) return;
    player.bombRequested = true;
  }

  setBotAction(playerId: string, direction: Direction | null, placeBomb: boolean): void {
    const player = this.players.find((p) => p.id === playerId);
    if (!player || !player.isBot || !player.alive) return;
    player.desiredDir = direction;
    player.bombRequested = placeBomb;
  }

  /** Removes a player who left / disconnected mid-match without exploding them. */
  forfeitPlayer(playerId: string): void {
    if (this.phase !== 'playing') return;
    const player = this.players.find((p) => p.id === playerId);
    if (!player) return;
    // The forfeit snapshot carries only this elimination event.
    this.events = [];
    if (player.alive) {
      this.eliminatePlayer(player, 'disconnect', null);
    }
    this.finalizeIfNeeded();
  }

  /* ------------------------------------------------------------------ */
  /* Fixed-timestep simulation                                           */
  /* ------------------------------------------------------------------ */

  tick(): void {
    if (this.phase !== 'playing') return;

    this.tickCount++;
    this.events = [];
    const dt = TICK_SECONDS;

    // 1. Bots observe the world and pick an action for this tick.
    this.bots.update(this);

    // 2. Resolve queued bomb placements (bots + humans).
    for (const player of this.players) {
      if (!player.alive) {
        player.bombRequested = false;
        continue;
      }
      if (player.bombRequested) {
        player.bombRequested = false;
        this.tryPlaceBomb(player);
      }
    }

    // 3. Continuous movement with corner assist, bomb collision, and kicking.
    for (const player of this.players) {
      if (player.alive) this.movePlayer(player, dt);
    }
    this.releasePassableBombOwners();

    // 4. Fuses, sliding bombs, explosions, chain reactions, crates, damage.
    this.updateBombs(dt);

    // 5. Power-up pickups.
    this.collectPowerUps();

    // 6. Match clock + sudden death falling blocks.
    this.updateMatchClock();

    // 7. Winner / draw resolution.
    this.finalizeIfNeeded();

    // 8. Spawn protection wears off at the end of the tick.
    for (const player of this.players) {
      if (player.invulnerableTicks > 0) player.invulnerableTicks--;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Bomb placement                                                      */
  /* ------------------------------------------------------------------ */

  private tryPlaceBomb(player: EnginePlayer): boolean {
    let activeBombs = 0;
    for (const bomb of this.bombs) {
      if (bomb.ownerId === player.id) activeBombs++;
    }
    if (activeBombs >= player.maxBombs) return false;

    const col = Math.round(player.x);
    const row = Math.round(player.y);
    if (!inBounds(col, row)) return false;
    if (this.tiles[idx(col, row)] !== TILE_EMPTY) return false;
    if (this.bombs.some((bomb) => this.bombOccupiesCell(bomb, col, row))) return false;

    const bomb: EngineBomb = {
      id: this.nextBombId++,
      ownerId: player.id,
      x: col,
      y: row,
      fuseTicks: BOMB_FUSE_TICKS,
      range: player.blastRadius,
      passable: new Set<string>([player.id]),
      slideDir: null,
      slideTarget: null,
    };

    // Anyone already overlapping the newly placed bomb must be able to walk out.
    for (const other of this.players) {
      if (
        other.alive &&
        overlapAABB(other.x, other.y, PLAYER_RADIUS, col, row, BOMB_HALF_SIZE)
      ) {
        bomb.passable.add(other.id);
      }
    }

    this.bombs.push(bomb);
    this.events.push({ type: 'bomb_placed', playerId: player.id, col, row });
    return true;
  }

  private releasePassableBombOwners(): void {
    for (const bomb of this.bombs) {
      if (bomb.passable.size === 0) continue;
      for (const id of Array.from(bomb.passable)) {
        const player = this.players.find((p) => p.id === id);
        if (
          !player ||
          !player.alive ||
          !overlapAABB(player.x, player.y, PLAYER_RADIUS, bomb.x, bomb.y, BOMB_HALF_SIZE)
        ) {
          bomb.passable.delete(id);
        }
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Movement, collision & corner assist                                 */
  /* ------------------------------------------------------------------ */

  private movePlayer(player: EnginePlayer, dt: number): void {
    const desired = player.desiredDir;
    if (!desired) return;

    if (desired !== player.dir && isPerpendicular(desired, player.dir)) {
      const offset = laneOffset(player, desired);
      if (Math.abs(offset) > CORNER_ASSIST_THRESHOLD + EPSILON) {
        // Buffer the turn: carry the player toward the next lane center. Once
        // they enter the 0.35 tile window, the turn is accepted automatically.
        const keptMoving = this.advancePlayer(player, player.dir, dt);
        if (keptMoving) return;
        // The old lane is blocked right now (wall / crate / solid bomb), so
        // fall through and let corner assist curve toward the requested lane.
      }
    }

    player.dir = desired;
    this.advancePlayer(player, desired, dt);
  }

  /**
   * Advances one player along `dir` for a tick. Returns true when the player
   * moved forward or kicked a bomb (used to decide whether a buffered turn
   * should keep going). Lateral movement nudges smoothly toward lane center.
   */
  private advancePlayer(player: EnginePlayer, dir: Direction, dt: number): boolean {
    const horizontal = dir === 'left' || dir === 'right';
    const delta = DIRECTION_DELTAS[dir];
    const maxNudge = CORNER_ASSIST_SPEED * dt;

    if (horizontal) {
      const align = Math.round(player.y) - player.y;
      let newY = player.y;
      if (Math.abs(align) > 1e-6) {
        const nudge = Math.max(-maxNudge, Math.min(maxNudge, align));
        const candidateY = player.y + nudge;
        if (!this.collidesAt(player.x, candidateY, player)) newY = candidateY;
      }

      const candidateX = player.x + delta.dx * player.speed * dt;
      if (!this.collidesAt(candidateX, newY, player)) {
        player.x = candidateX;
        player.y = newY;
        return true;
      }

      player.y = newY;
      return this.tryKickFrom(player, dir);
    }

    const align = Math.round(player.x) - player.x;
    let newX = player.x;
    if (Math.abs(align) > 1e-6) {
      const nudge = Math.max(-maxNudge, Math.min(maxNudge, align));
      const candidateX = player.x + nudge;
      if (!this.collidesAt(candidateX, player.y, player)) newX = candidateX;
    }

    const candidateY = player.y + delta.dy * player.speed * dt;
    if (!this.collidesAt(newX, candidateY, player)) {
      player.x = newX;
      player.y = candidateY;
      return true;
    }

    player.x = newX;
    return this.tryKickFrom(player, dir);
  }

  private collidesAt(x: number, y: number, player: EnginePlayer): boolean {
    if (this.collidesWithWalls(x, y)) return true;

    for (const bomb of this.bombs) {
      if (bomb.passable.has(player.id)) continue;
      if (overlapAABB(x, y, PLAYER_RADIUS, bomb.x, bomb.y, BOMB_HALF_SIZE)) return true;
      if (
        bomb.slideTarget &&
        overlapAABB(
          x,
          y,
          PLAYER_RADIUS,
          bomb.slideTarget.col,
          bomb.slideTarget.row,
          BOMB_HALF_SIZE,
        )
      ) {
        return true;
      }
    }
    return false;
  }

  private collidesWithWalls(x: number, y: number): boolean {
    const minCol = Math.floor(x - PLAYER_RADIUS + 0.5);
    const maxCol = Math.floor(x + PLAYER_RADIUS + 0.5);
    const minRow = Math.floor(y - PLAYER_RADIUS + 0.5);
    const maxRow = Math.floor(y + PLAYER_RADIUS + 0.5);

    for (let col = minCol; col <= maxCol; col++) {
      for (let row = minRow; row <= maxRow; row++) {
        if (!inBounds(col, row)) return true;
        if (this.tiles[idx(col, row)] === TILE_EMPTY) continue;
        if (overlapAABB(x, y, PLAYER_RADIUS, col, row, 0.5)) return true;
      }
    }
    return false;
  }

  /* ------------------------------------------------------------------ */
  /* Kicking                                                             */
  /* ------------------------------------------------------------------ */

  private tryKickFrom(player: EnginePlayer, dir: Direction): boolean {
    if (!player.hasKick) return false;

    const delta = DIRECTION_DELTAS[dir];
    const currentCol = Math.round(player.x);
    const currentRow = Math.round(player.y);
    const targetCol = currentCol + delta.dx;
    const targetRow = currentRow + delta.dy;

    const bomb = this.bombs.find(
      (candidate) =>
        !candidate.slideDir &&
        this.bombOccupiesCell(candidate, targetCol, targetRow) &&
        !candidate.passable.has(player.id),
    );
    if (!bomb) return false;

    const nextCol = targetCol + delta.dx;
    const nextRow = targetRow + delta.dy;
    if (this.isCellBlockedForSlidingBomb(nextCol, nextRow, bomb)) return false;

    bomb.slideDir = dir;
    bomb.slideTarget = null;
    bomb.passable.clear();
    this.events.push({ type: 'kick', playerId: player.id, bombId: bomb.id });
    return true;
  }

  private isCellBlockedForSlidingBomb(col: number, row: number, self: EngineBomb): boolean {
    if (!inBounds(col, row)) return true;
    if (this.tiles[idx(col, row)] !== TILE_EMPTY) return true;

    for (const other of this.bombs) {
      if (other.id !== self.id && this.bombOccupiesCell(other, col, row)) return true;
    }

    for (const player of this.players) {
      if (!player.alive) continue;
      if (
        Math.abs(player.x - col) < 0.5 + PLAYER_RADIUS - EPSILON &&
        Math.abs(player.y - row) < 0.5 + PLAYER_RADIUS - EPSILON
      ) {
        return true;
      }
    }
    return false;
  }

  private advanceSlidingBomb(bomb: EngineBomb, dt: number): void {
    if (!bomb.slideDir) return;

    let budget = BOMB_KICK_SPEED * dt;
    let guard = 0;

    while (budget > EPSILON && bomb.slideDir && guard++ < 16) {
      if (!bomb.slideTarget) {
        const curCol = Math.round(bomb.x);
        const curRow = Math.round(bomb.y);
        const delta = DIRECTION_DELTAS[bomb.slideDir];
        const nextCol = curCol + delta.dx;
        const nextRow = curRow + delta.dy;
        if (this.isCellBlockedForSlidingBomb(nextCol, nextRow, bomb)) {
          bomb.slideDir = null;
          break;
        }
        // Snap exact center before departing so cells stay cleanly aligned.
        bomb.x = curCol;
        bomb.y = curRow;
        bomb.slideTarget = { col: nextCol, row: nextRow };
      }

      const target = bomb.slideTarget;
      const remaining = Math.abs(target.col - bomb.x) + Math.abs(target.row - bomb.y);
      const step = Math.min(budget, remaining);
      const dx = Math.sign(target.col - bomb.x);
      const dy = Math.sign(target.row - bomb.y);
      bomb.x += dx * step;
      bomb.y += dy * step;
      budget -= step;

      if (remaining - step <= EPSILON) {
        bomb.x = target.col;
        bomb.y = target.row;
        bomb.slideTarget = null;
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Bombs, explosions, chain reactions, crates, damage                  */
  /* ------------------------------------------------------------------ */

  private bombCell(bomb: EngineBomb): Cell {
    return { col: Math.round(bomb.x), row: Math.round(bomb.y) };
  }

  private bombOccupiesCell(bomb: EngineBomb, col: number, row: number): boolean {
    const roundedCol = Math.round(bomb.x);
    const roundedRow = Math.round(bomb.y);
    if (roundedCol === col && roundedRow === row) return true;
    return (
      bomb.slideTarget !== null &&
      bomb.slideTarget.col === col &&
      bomb.slideTarget.row === row
    );
  }

  private updateBombs(dt: number): void {
    // Age existing flames first; expired cells are removed before chain checks.
    for (const explosion of this.explosions) explosion.ttl--;
    this.explosions = this.explosions.filter((explosion) => explosion.ttl > 0);

    for (const bomb of this.bombs) bomb.fuseTicks--;

    for (const bomb of this.bombs) {
      if (bomb.slideDir) this.advanceSlidingBomb(bomb, dt);
    }

    const activeFlameCells = new Set<string>();
    for (const explosion of this.explosions) {
      activeFlameCells.add(cellKey(explosion.col, explosion.row));
    }

    const queue: number[] = [];
    const queued = new Set<number>();
    for (const bomb of this.bombs) {
      const cell = this.bombCell(bomb);
      let touched =
        bomb.fuseTicks <= 0 || activeFlameCells.has(cellKey(cell.col, cell.row));
      if (!touched && bomb.slideTarget) {
        touched = activeFlameCells.has(cellKey(bomb.slideTarget.col, bomb.slideTarget.row));
      }
      if (touched) {
        queue.push(bomb.id);
        queued.add(bomb.id);
      }
    }

    if (queue.length > 0) this.detonateBombs(queue, queued);
  }

  private detonateBombs(queue: number[], queued: Set<number>): void {
    const detonated = new Set<number>();
    const flames = new Map<string, { col: number; row: number; owners: Set<string> }>();
    const destroyedCrateCells = new Set<string>();

    const addFlame = (col: number, row: number, ownerId: string): void => {
      const key = cellKey(col, row);
      const existing = flames.get(key);
      if (existing) {
        existing.owners.add(ownerId);
      } else {
        flames.set(key, { col, row, owners: new Set([ownerId]) });
      }
    };

    const queueBombsAt = (col: number, row: number): void => {
      for (const candidate of this.bombs) {
        if (queued.has(candidate.id)) continue;
        if (this.bombOccupiesCell(candidate, col, row)) {
          queued.add(candidate.id);
          queue.push(candidate.id);
        }
      }
    };

    while (queue.length > 0) {
      const id = queue.shift();
      if (id === undefined || detonated.has(id)) continue;
      const bomb = this.bombs.find((candidate) => candidate.id === id);
      if (!bomb) {
        detonated.add(id);
        continue;
      }
      detonated.add(id);

      const center = this.bombCell(bomb);
      addFlame(center.col, center.row, bomb.ownerId);
      this.removePowerUpAt(center.col, center.row);
      queueBombsAt(center.col, center.row);

      for (const dir of DIRECTIONS) {
        const delta = DIRECTION_DELTAS[dir];
        for (let step = 1; step <= bomb.range; step++) {
          const col = center.col + delta.dx * step;
          const row = center.row + delta.dy * step;
          if (!inBounds(col, row)) break;

          const tile = this.tiles[idx(col, row)];
          if (tile === TILE_INDESTRUCTIBLE) break;

          addFlame(col, row, bomb.ownerId);
          const key = cellKey(col, row);

          if (tile === TILE_DESTRUCTIBLE) {
            if (!destroyedCrateCells.has(key)) {
              destroyedCrateCells.add(key);
              this.destroyCrate(col, row, bomb.ownerId);
            }
            // Flames always stop at the crate cell, even when several bombs of
            // the same chain volley reach the same crate on the same tick.
            break;
          }

          if (destroyedCrateCells.has(key)) {
            // Another bomb in this volley already turned the crate into empty
            // floor; this flame still stops at the former crate cell.
            break;
          }

          this.removePowerUpAt(col, row);
          queueBombsAt(col, row);
        }
      }
    }

    if (detonated.size > 0) {
      this.bombs = this.bombs.filter((bomb) => !detonated.has(bomb.id));
    }

    for (const cell of flames.values()) {
      const ownerId = cell.owners.values().next().value ?? '';
      this.explosions.push({
        id: this.nextExplosionId++,
        col: cell.col,
        row: cell.row,
        ownerId,
        ttl: EXPLOSION_TTL_TICKS,
        maxTtl: EXPLOSION_TTL_TICKS,
      });
    }

    // All flames for this tick are resolved before any player is eliminated,
    // so simultaneous eliminations are detected correctly.
    const pending: Array<{ player: EnginePlayer; owners: Set<string> }> = [];
    for (const player of this.players) {
      if (!player.alive || player.invulnerableTicks > 0) continue;
      const key = cellKey(Math.round(player.x), Math.round(player.y));
      const hit = flames.get(key);
      if (hit) pending.push({ player, owners: hit.owners });
    }

    for (const { player, owners } of pending) {
      if (!player.alive) continue;
      let killerId: string | null = null;
      for (const ownerId of owners) {
        if (ownerId !== player.id) {
          killerId = ownerId;
          break;
        }
      }
      if (killerId) {
        const killer = this.players.find((candidate) => candidate.id === killerId);
        if (killer) killer.kills++;
      }
      this.eliminatePlayer(player, 'flame', killerId);
    }
  }

  private destroyCrate(col: number, row: number, byPlayerId: string): void {
    const tileIndex = idx(col, row);
    if (this.tiles[tileIndex] !== TILE_DESTRUCTIBLE) return;

    this.tiles[tileIndex] = TILE_EMPTY;
    const owner = this.players.find((player) => player.id === byPlayerId);
    if (owner) owner.cratesBroken++;

    let droppedPowerUp: PowerUpType | null = null;
    if (this.rng() < POWER_UP_DROP_CHANCE) {
      droppedPowerUp = this.rollPowerUpType();
      this.powerUps.push({
        id: this.nextPowerUpId++,
        type: droppedPowerUp,
        col,
        row,
      });
    }

    this.events.push({
      type: 'crate_destroyed',
      col,
      row,
      byPlayerId: owner ? byPlayerId : null,
      powerUp: droppedPowerUp,
    });
  }

  private rollPowerUpType(): PowerUpType {
    const roll = this.rng();
    let cumulative = 0;
    for (const type of POWER_UP_TYPES) {
      cumulative += POWER_UP_WEIGHTS[type];
      if (roll < cumulative) return type;
    }
    return POWER_UP_TYPES[POWER_UP_TYPES.length - 1];
  }

  private removePowerUpAt(col: number, row: number): void {
    if (this.powerUps.length === 0) return;
    this.powerUps = this.powerUps.filter((powerUp) => powerUp.col !== col || powerUp.row !== row);
  }

  private eliminatePlayer(
    player: EnginePlayer,
    cause: 'flame' | 'sudden_death' | 'disconnect',
    byPlayerId: string | null,
  ): void {
    if (!player.alive) return;
    player.alive = false;
    player.eliminatedAtTick = this.tickCount;
    player.eliminatedBy = byPlayerId;
    player.desiredDir = null;
    player.bombRequested = false;
    this.events.push({
      type: 'eliminated',
      playerId: player.id,
      cause,
      byPlayerId,
    });
  }

  /* ------------------------------------------------------------------ */
  /* Power-ups                                                           */
  /* ------------------------------------------------------------------ */

  private collectPowerUps(): void {
    if (this.powerUps.length === 0) return;

    for (const player of this.players) {
      if (!player.alive) continue;
      const col = Math.round(player.x);
      const row = Math.round(player.y);
      const powerUpIndex = this.powerUps.findIndex(
        (powerUp) => powerUp.col === col && powerUp.row === row,
      );
      if (powerUpIndex < 0) continue;

      const [powerUp] = this.powerUps.splice(powerUpIndex, 1);
      this.applyPowerUp(player, powerUp.type);
      player.powerUpsCollected++;
      this.events.push({ type: 'pickup', playerId: player.id, powerUp: powerUp.type });
    }
  }

  private applyPowerUp(player: EnginePlayer, type: PowerUpType): void {
    switch (type) {
      case 'BOMB_UP':
        player.maxBombs = Math.min(MAX_BOMBS, player.maxBombs + 1);
        break;
      case 'FIRE_UP':
        player.blastRadius = Math.min(MAX_BLAST_RADIUS, player.blastRadius + 1);
        break;
      case 'SPEED_UP':
        player.speed = Math.min(
          BASE_MOVE_SPEED * MAX_SPEED_MULTIPLIER,
          player.speed * SPEED_UP_MULTIPLIER,
        );
        break;
      case 'KICK':
        player.hasKick = true;
        break;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Match clock, sudden death & resolution                              */
  /* ------------------------------------------------------------------ */

  private updateMatchClock(): void {
    this.remainingTicks = Math.max(0, this.remainingTicks - 1);

    if (!this.suddenDeath && this.remainingTicks <= SUDDEN_DEATH_START_TICKS) {
      this.suddenDeath = true;
      this.nextDropTick = this.tickCount;
    }

    if (
      this.suddenDeath &&
      this.remainingTicks > 0 &&
      this.tickCount >= this.nextDropTick
    ) {
      this.dropSuddenDeathBlock();
      this.nextDropTick = this.tickCount + SUDDEN_DEATH_INTERVAL_TICKS;
    }
  }

  private dropSuddenDeathBlock(): void {
    if (this.suddenDeathIndex >= this.spiral.length) return;
    const cell = this.spiral[this.suddenDeathIndex++];
    const tileIndex = idx(cell.col, cell.row);
    this.tiles[tileIndex] = TILE_INDESTRUCTIBLE;

    this.powerUps = this.powerUps.filter(
      (powerUp) => powerUp.col !== cell.col || powerUp.row !== cell.row,
    );

    // Crushed bombs are neutralised silently with the rest of the tile.
    this.bombs = this.bombs.filter((bomb) => {
      const rounded = this.bombCell(bomb);
      const inCurrent = rounded.col === cell.col && rounded.row === cell.row;
      const inRounded = Math.round(bomb.x) === cell.col && Math.round(bomb.y) === cell.row;
      const inTarget =
        bomb.slideTarget !== null &&
        bomb.slideTarget.col === cell.col &&
        bomb.slideTarget.row === cell.row;
      return !(inCurrent || inRounded || inTarget);
    });

    this.events.push({ type: 'block_fall', col: cell.col, row: cell.row });

    const crushed = this.players.filter(
      (player) =>
        player.alive &&
        Math.round(player.x) === cell.col &&
        Math.round(player.y) === cell.row,
    );
    for (const player of crushed) {
      this.eliminatePlayer(player, 'sudden_death', null);
    }
  }

  private finalizeIfNeeded(): void {
    if (this.phase !== 'playing') return;

    const survivors = this.players.filter((player) => player.alive);
    if (survivors.length === 1) {
      this.finishMatch('last_survivor', survivors[0].id);
    } else if (survivors.length === 0) {
      this.finishMatch('draw', null);
    } else if (this.remainingTicks <= 0) {
      this.finishMatch('timeout', null);
    }
  }

  private finishMatch(reason: MatchEndReason, winnerId: string | null): void {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    this.results = this.buildResults(reason, winnerId);
  }

  private buildResults(reason: MatchEndReason, winnerId: string | null): MatchResults {
    const finalTick = this.tickCount;
    const order = this.players.map((player, index) => ({ player, index }));

    order.sort((a, b) => {
      const pa = a.player;
      const pb = b.player;
      const aWinner = pa.id === winnerId ? 1 : 0;
      const bWinner = pb.id === winnerId ? 1 : 0;
      if (aWinner !== bWinner) return bWinner - aWinner;
      if (pa.alive !== pb.alive) return pa.alive ? -1 : 1;
      if (!pa.alive && !pb.alive) {
        const later = (pb.eliminatedAtTick ?? 0) - (pa.eliminatedAtTick ?? 0);
        if (later !== 0) return later;
      }
      if (pa.kills !== pb.kills) return pb.kills - pa.kills;
      if (pa.cratesBroken !== pb.cratesBroken) return pb.cratesBroken - pa.cratesBroken;
      if (pa.powerUpsCollected !== pb.powerUpsCollected) {
        return pb.powerUpsCollected - pa.powerUpsCollected;
      }
      return a.index - b.index;
    });

    const standings: PlayerResult[] = order.map(({ player }, index) => ({
      playerId: player.id,
      nickname: player.nickname,
      colorId: player.colorId,
      isBot: player.isBot,
      placement: index + 1,
      kills: player.kills,
      cratesBroken: player.cratesBroken,
      powerUpsCollected: player.powerUpsCollected,
      survivedMs: Math.round((player.eliminatedAtTick ?? finalTick) * TICK_MS),
      eliminatedBy: player.eliminatedBy,
    }));

    return {
      matchId: this.matchId,
      winnerId,
      isDraw: winnerId === null,
      reason,
      durationMs: Math.round(finalTick * TICK_MS),
      standings,
    };
  }

  getResults(): MatchResults {
    if (this.results) {
      return {
        ...this.results,
        standings: this.results.standings.map((row) => ({ ...row })),
      };
    }
    const survivor = this.players.find((player) => player.alive);
    return this.buildResults(this.aliveCount === 1 ? 'last_survivor' : 'timeout', survivor?.id ?? null);
  }

  /* ------------------------------------------------------------------ */
  /* Snapshot serialization                                              */
  /* ------------------------------------------------------------------ */

  getSnapshot(): GameSnapshot {
    let nextSuddenDeathMs: number;
    if (this.remainingTicks <= 0) {
      nextSuddenDeathMs = 0;
    } else if (!this.suddenDeath) {
      nextSuddenDeathMs = Math.max(0, this.remainingTicks - SUDDEN_DEATH_START_TICKS) * TICK_MS;
    } else {
      nextSuddenDeathMs = Math.max(0, this.nextDropTick - this.tickCount) * TICK_MS;
    }

    return {
      matchId: this.matchId,
      tick: this.tickCount,
      phase: this.phase,
      remainingMs: Math.max(0, Math.round(this.remainingTicks * TICK_MS)),
      suddenDeath: this.suddenDeath,
      nextSuddenDeathMs: Math.round(nextSuddenDeathMs),
      tiles: this.tiles.slice(),
      players: this.players.map((player) => ({
        id: player.id,
        nickname: player.nickname,
        colorId: player.colorId,
        isBot: player.isBot,
        x: round3(player.x),
        y: round3(player.y),
        dir: player.dir,
        alive: player.alive,
        invulnerable: player.invulnerableTicks > 0,
        maxBombs: player.maxBombs,
        blastRadius: player.blastRadius,
        speed: round3(player.speed),
        hasKick: player.hasKick,
        kills: player.kills,
        cratesBroken: player.cratesBroken,
        powerUpsCollected: player.powerUpsCollected,
      })),
      bombs: this.bombs.map((bomb) => ({
        id: bomb.id,
        ownerId: bomb.ownerId,
        x: round3(bomb.x),
        y: round3(bomb.y),
        fuseMs: Math.max(0, Math.round(bomb.fuseTicks * TICK_MS)),
        range: bomb.range,
        slidingDir: bomb.slideDir,
      })),
      explosions: this.explosions.map((explosion) => ({
        id: explosion.id,
        col: explosion.col,
        row: explosion.row,
        ownerId: explosion.ownerId,
        ttl: explosion.ttl,
        maxTtl: explosion.maxTtl,
      })),
      powerUps: this.powerUps.map((powerUp) => ({
        id: powerUp.id,
        type: powerUp.type,
        col: powerUp.col,
        row: powerUp.row,
      })),
      events: [...this.events],
      aliveCount: this.aliveCount,
    };
  }
}
