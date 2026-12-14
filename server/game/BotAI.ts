import {
  BOMB_FUSE_MS,
  CORNER_ASSIST_THRESHOLD,
  GRID_HEIGHT,
  GRID_WIDTH,
  TICK_MS,
  TILE_DESTRUCTIBLE,
  TILE_EMPTY,
  TILE_INDESTRUCTIBLE,
} from '../../shared/constants';
import type { Direction } from '../../shared/constants';
import type { EngineBomb, EnginePlayer, GameEngine } from './GameEngine';
import { cellKey, idx, inBounds, TILE_COUNT, type Cell } from './map';

const INF = 1_000_000;
const BOMB_FUSE_TICKS = Math.round(BOMB_FUSE_MS / TICK_MS);
/** Extra ticks of headroom demanded while crossing a tile that will explode. */
const DANGER_MARGIN_TICKS = 2;

interface Move {
  dir: Direction;
  dx: number;
  dy: number;
}

const MOVES: readonly Move[] = [
  { dir: 'up', dx: 0, dy: -1 },
  { dir: 'down', dx: 0, dy: 1 },
  { dir: 'left', dx: -1, dy: 0 },
  { dir: 'right', dx: 1, dy: 0 },
];

function bombOccupiesCell(bomb: EngineBomb, col: number, row: number): boolean {
  if (Math.round(bomb.x) === col && Math.round(bomb.y) === row) return true;
  return (
    bomb.slideTarget !== null &&
    bomb.slideTarget.col === col &&
    bomb.slideTarget.row === row
  );
}

function collectBombCells(engine: GameEngine): Set<string> {
  const cells = new Set<string>();
  for (const bomb of engine.bombs) {
    const col = Math.round(bomb.x);
    const row = Math.round(bomb.y);
    if (inBounds(col, row)) cells.add(cellKey(col, row));
    if (bomb.slideTarget) cells.add(cellKey(bomb.slideTarget.col, bomb.slideTarget.row));
  }
  return cells;
}

/** Cells hit by a hypothetical bomb at (col,row); crates are hit and stop the flame. */
function computeBlastCells(
  engine: GameEngine,
  col: number,
  row: number,
  range: number,
): Cell[] {
  const cells: Cell[] = [{ col, row }];
  for (const move of MOVES) {
    for (let step = 1; step <= range; step++) {
      const nc = col + move.dx * step;
      const nr = row + move.dy * step;
      if (!inBounds(nc, nr)) break;
      const tile = engine.tiles[idx(nc, nr)];
      if (tile === TILE_INDESTRUCTIBLE) break;
      cells.push({ col: nc, row: nr });
      if (tile === TILE_DESTRUCTIBLE) break;
    }
  }
  return cells;
}

/**
 * Builds a grid of "ticks until this cell becomes deadly".
 * Active flames are 0, safe cells are INF, and bomb blast crosses use the
 * earliest time they can detonate, including chain reactions between bombs.
 */
function computeDanger(engine: GameEngine): number[] {
  const danger: number[] = new Array<number>(TILE_COUNT).fill(INF);

  for (const explosion of engine.explosions) {
    if (inBounds(explosion.col, explosion.row)) {
      danger[idx(explosion.col, explosion.row)] = 0;
    }
  }

  const bombs = engine.bombs;
  if (bombs.length === 0) return danger;

  const blasts = new Map<number, Cell[]>();
  const effectiveFuse = new Map<number, number>();
  for (const bomb of bombs) {
    const col = Math.round(bomb.x);
    const row = Math.round(bomb.y);
    blasts.set(bomb.id, computeBlastCells(engine, col, row, bomb.range));
    effectiveFuse.set(bomb.id, Math.max(0, bomb.fuseTicks));
  }

  // Relax chain reactions: if bomb A's flame reaches bomb B earlier than B's
  // own fuse, B becomes deadly at A's detonation time.
  for (let iteration = 0; iteration < bombs.length; iteration++) {
    let changed = false;
    for (const a of bombs) {
      const timeA = effectiveFuse.get(a.id) ?? 0;
      const cellsA = blasts.get(a.id) ?? [];
      for (const cell of cellsA) {
        for (const b of bombs) {
          if (b.id === a.id) continue;
          const timeB = effectiveFuse.get(b.id) ?? 0;
          if (timeB <= timeA) continue;
          if (bombOccupiesCell(b, cell.col, cell.row)) {
            effectiveFuse.set(b.id, timeA);
            changed = true;
          }
        }
      }
    }
    if (!changed) break;
  }

  for (const bomb of bombs) {
    const time = effectiveFuse.get(bomb.id) ?? 0;
    for (const cell of blasts.get(bomb.id) ?? []) {
      const cellIndex = idx(cell.col, cell.row);
      if (time < danger[cellIndex]) danger[cellIndex] = time;
    }
  }

  return danger;
}

function isWalkableCell(
  engine: GameEngine,
  col: number,
  row: number,
  bombCells: Set<string>,
): boolean {
  if (!inBounds(col, row)) return false;
  if (engine.tiles[idx(col, row)] !== TILE_EMPTY) return false;
  return !bombCells.has(cellKey(col, row));
}

/**
 * "Blaze" — a tactical bot that:
 *  - avoids tiles inside active bomb blast crosses (including chain reactions)
 *  - flees danger with timed BFS that can cross a blast lane before it fires
 *  - only drops a bomb when its flame hits a crate/enemy AND a timed escape
 *    path to a permanently safe tile exists
 *  - prioritizes power-ups, then destructible crates, then enemy bombers
 */
export class BotAI {
  update(engine: GameEngine): void {
    const bots = engine.players.filter((player) => player.isBot && player.alive);
    if (bots.length === 0) return;

    // Base danger is identical for every bot during this tick. Virtual bombs
    // are layered on top per-bot before deciding to place one.
    const baseDanger = computeDanger(engine);

    for (const bot of bots) {
      if (!bot.alive) continue;
      this.decide(engine, bot, baseDanger);
    }
  }

  private decide(engine: GameEngine, bot: EnginePlayer, baseDanger: number[]): void {
    const start: Cell = { col: Math.round(bot.x), row: Math.round(bot.y) };
    if (!inBounds(start.col, start.row)) return;

    const startIdx = idx(start.col, start.row);
    const bombCells = collectBombCells(engine);
    const ticksPerTile = 1 / (bot.speed * (TICK_MS / 1000));

    // 1. Standing in a danger zone: escape immediately, never bomb.
    if (baseDanger[startIdx] < INF) {
      const escape = this.findEscapeDirection(
        engine,
        start,
        baseDanger,
        bombCells,
        ticksPerTile,
        true,
      );
      engine.setBotAction(bot.id, escape, false);
      return;
    }

    // 2. A power-up is right underfoot; stay and collect it at the end of the tick.
    const onPowerUp = engine.powerUps.some(
      (powerUp) => powerUp.col === start.col && powerUp.row === start.row,
    );
    if (onPowerUp) {
      engine.setBotAction(bot.id, null, false);
      return;
    }

    // 3. Consider placing a bomb if it is useful and escapable.
    const activeBombs = engine.bombs.reduce(
      (count, bomb) => count + (bomb.ownerId === bot.id ? 1 : 0),
      0,
    );
    const nearCellCenter =
      Math.abs(bot.x - start.col) <= CORNER_ASSIST_THRESHOLD &&
      Math.abs(bot.y - start.row) <= CORNER_ASSIST_THRESHOLD;
    const canPlaceHere =
      activeBombs < bot.maxBombs &&
      engine.tiles[startIdx] === TILE_EMPTY &&
      !bombCells.has(cellKey(start.col, start.row));

    if (canPlaceHere && this.isBombUseful(engine, bot, start)) {
      const virtualDanger = baseDanger.slice();
      const blast = computeBlastCells(engine, start.col, start.row, bot.blastRadius);
      for (const cell of blast) {
        const cellIndex = idx(cell.col, cell.row);
        if (BOMB_FUSE_TICKS < virtualDanger[cellIndex]) {
          virtualDanger[cellIndex] = BOMB_FUSE_TICKS;
        }
      }

      // Crucially, placing a bomb requires a *guaranteed* permanently-safe
      // escape path. A merely "least bad" fallback move is never enough.
      const escape = this.findEscapeDirection(
        engine,
        start,
        virtualDanger,
        bombCells,
        ticksPerTile,
        false,
      );
      if (escape) {
        if (!nearCellCenter) {
          // The bot just crossed into this cell's rounding window. Nudge to
          // the center first so the corner-assist turn / escape executes
          // exactly as planned on the following tick.
          const alignDir = this.centerDirection(bot, start);
          if (alignDir) {
            engine.setBotAction(bot.id, alignDir, false);
            return;
          }
        }
        // Engine order is place -> move, so the bot starts its escape this tick.
        engine.setBotAction(bot.id, escape, true);
        return;
      }
    }

    // 4. Walk along the safest path toward the best goal.
    const step = this.chooseGoalDirection(engine, bot, start, baseDanger, bombCells);
    engine.setBotAction(bot.id, step, false);
  }

  /** Direction that walks the bot toward its current logical cell's center. */
  private centerDirection(bot: EnginePlayer, cell: Cell): Direction | null {
    const dx = cell.col - bot.x;
    const dy = cell.row - bot.y;
    if (Math.abs(dx) > 0.03) return dx > 0 ? 'right' : 'left';
    if (Math.abs(dy) > 0.03) return dy > 0 ? 'down' : 'up';
    return null;
  }

  /** Would a bomb at `center` hit a crate or an enemy bomber? */
  private isBombUseful(engine: GameEngine, bot: EnginePlayer, center: Cell): boolean {
    const blast = computeBlastCells(engine, center.col, center.row, bot.blastRadius);
    for (const cell of blast) {
      if (!inBounds(cell.col, cell.row)) continue;
      if (engine.tiles[idx(cell.col, cell.row)] === TILE_DESTRUCTIBLE) return true;
      for (const other of engine.players) {
        if (!other.alive || other.id === bot.id) continue;
        if (other.invulnerableTicks > 0) continue;
        if (Math.round(other.x) === cell.col && Math.round(other.y) === cell.row) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * BFS from `start` to the nearest tile that is permanently safe (danger INF).
   * The bot may run through tiles that become dangerous later as long as it
   * clears them before their explosion time. Returns only the first step.
   */
  private findEscapeDirection(
    engine: GameEngine,
    start: Cell,
    danger: number[],
    bombCells: Set<string>,
    ticksPerTile: number,
    allowFallback: boolean,
  ): Direction | null {
    const startIdx = idx(start.col, start.row);
    const startDanger = danger[startIdx];

    // If the current tile is already safe (only possible for callers other than
    // the flee path) there is nothing to escape.
    if (startDanger === INF) return null;

    const distance = new Int16Array(TILE_COUNT).fill(-1);
    const firstDir: Array<Direction | null> = new Array<Direction | null>(TILE_COUNT).fill(null);
    const queue = new Int16Array(TILE_COUNT);
    let head = 0;
    let tail = 0;
    distance[startIdx] = 0;
    queue[tail++] = startIdx;

    let fallbackDir: Direction | null = null;
    let fallbackScore = -Infinity;

    while (head < tail) {
      const currentIdx = queue[head++];
      const col = currentIdx % GRID_WIDTH;
      const row = Math.floor(currentIdx / GRID_WIDTH);
      const depth = distance[currentIdx];

      for (const move of MOVES) {
        const nc = col + move.dx;
        const nr = row + move.dy;
        if (!inBounds(nc, nr)) continue;
        if (!isWalkableCell(engine, nc, nr, bombCells)) continue;

        const nextIdx = idx(nc, nr);
        const arrivalTicks = Math.ceil((depth + 1) * ticksPerTile);
        const cellDanger = danger[nextIdx];

        // Last-resort option: an adjacent free tile that doesn't explode
        // immediately, even if no fully safe path exists. Only used while
        // fleeing an already-armed bomb, never to justify placing a new one.
        if (allowFallback && depth === 0 && cellDanger > 0) {
          const score = cellDanger === INF ? 1_000_000 : cellDanger - arrivalTicks;
          if (score > fallbackScore) {
            fallbackScore = score;
            fallbackDir = move.dir;
          }
        }

        if (distance[nextIdx] !== -1) continue;

        if (cellDanger !== INF) {
          if (cellDanger === 0) continue;
          if (arrivalTicks + DANGER_MARGIN_TICKS > cellDanger) continue;
        }

        const first = depth === 0 ? move.dir : firstDir[currentIdx];
        if (!first) continue;

        if (cellDanger === INF) {
          // BFS discovers cells in non-decreasing path length, so the first
          // permanently safe cell is a shortest-time escape.
          return first;
        }

        distance[nextIdx] = depth + 1;
        firstDir[nextIdx] = first;
        queue[tail++] = nextIdx;
      }
    }

    return allowFallback ? fallbackDir : null;
  }

  /**
   * BFS over permanently safe cells only. Scores reachable goals and returns
   * the first step toward the best one:
   *   power-ups  -> score distance - 4
   *   crates     -> score distance to a safe tile adjacent to a crate
   *   enemies    -> score distance + penalty (so crates are preferred)
   */
  private chooseGoalDirection(
    engine: GameEngine,
    bot: EnginePlayer,
    start: Cell,
    danger: number[],
    bombCells: Set<string>,
  ): Direction | null {
    const startIdx = idx(start.col, start.row);
    const distance = new Int16Array(TILE_COUNT).fill(-1);
    const firstDir: Array<Direction | null> = new Array<Direction | null>(TILE_COUNT).fill(null);
    const queue = new Int16Array(TILE_COUNT);
    let head = 0;
    let tail = 0;
    distance[startIdx] = 0;
    queue[tail++] = startIdx;

    while (head < tail) {
      const currentIdx = queue[head++];
      const col = currentIdx % GRID_WIDTH;
      const row = Math.floor(currentIdx / GRID_WIDTH);
      const depth = distance[currentIdx];

      for (const move of MOVES) {
        const nc = col + move.dx;
        const nr = row + move.dy;
        if (!inBounds(nc, nr)) continue;
        if (!isWalkableCell(engine, nc, nr, bombCells)) continue;
        const nextIdx = idx(nc, nr);
        if (distance[nextIdx] !== -1) continue;
        if (danger[nextIdx] !== INF) continue;

        const first = depth === 0 ? move.dir : firstDir[currentIdx];
        if (!first) continue;
        distance[nextIdx] = depth + 1;
        firstDir[nextIdx] = first;
        queue[tail++] = nextIdx;
      }
    }

    let bestScore = Infinity;
    let bestTarget = -1;
    const consider = (score: number, targetIdx: number): void => {
      if (score < bestScore - 1e-9) {
        bestScore = score;
        bestTarget = targetIdx;
      }
    };

    // Power-ups first (strong priority, but still only if safely reachable).
    for (const powerUp of engine.powerUps) {
      if (!inBounds(powerUp.col, powerUp.row)) continue;
      const targetIdx = idx(powerUp.col, powerUp.row);
      const dist = distance[targetIdx];
      if (dist > 0) consider(dist - 4, targetIdx);
    }

    // Destructible crates: navigate to a safe tile adjacent to the crate.
    let cratesRemain = false;
    for (let row = 1; row < GRID_HEIGHT - 1; row++) {
      for (let col = 1; col < GRID_WIDTH - 1; col++) {
        if (engine.tiles[idx(col, row)] !== TILE_DESTRUCTIBLE) continue;
        cratesRemain = true;
        for (const move of MOVES) {
          const ac = col + move.dx;
          const ar = row + move.dy;
          if (!inBounds(ac, ar)) continue;
          const adjacencyIdx = idx(ac, ar);
          const dist = distance[adjacencyIdx];
          // dist === 0 means we're already next to this crate; if it were safe
          // to bomb here, step 3 above would already have done so.
          if (dist > 0) consider(dist + 0.5, adjacencyIdx);
        }
      }
    }

    // Enemy bombers: chase their cell or an adjacent reachable tile.
    const enemyPenalty = cratesRemain ? 2.5 : 0;
    for (const enemy of engine.players) {
      if (!enemy.alive || enemy.id === bot.id) continue;
      const ec = Math.round(enemy.x);
      const er = Math.round(enemy.y);
      if (inBounds(ec, er)) {
        const enemyIdx = idx(ec, er);
        if (distance[enemyIdx] > 0) consider(distance[enemyIdx] + enemyPenalty, enemyIdx);
        for (const move of MOVES) {
          const nc = ec + move.dx;
          const nr = er + move.dy;
          if (!inBounds(nc, nr)) continue;
          const neighborIdx = idx(nc, nr);
          if (distance[neighborIdx] > 0) {
            consider(distance[neighborIdx] + 1 + enemyPenalty, neighborIdx);
          }
        }
      }
    }

    if (bestTarget < 0) return null;
    return firstDir[bestTarget];
  }
}
