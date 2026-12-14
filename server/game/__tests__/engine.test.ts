import { describe, expect, it } from 'vitest';
import {
  BASE_MOVE_SPEED,
  GRID_HEIGHT,
  GRID_WIDTH,
  MAX_BLAST_RADIUS,
  MAX_BOMBS,
  SPAWN_POINTS,
  SPAWN_SAFE_ZONES,
  TILE_DESTRUCTIBLE,
  TILE_EMPTY,
  TILE_INDESTRUCTIBLE,
} from '../../../shared/constants';
import { GameEngine, type EnginePlayerConfig } from '../GameEngine';
import { generateMap, idx, inBounds } from '../map';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TWO_PLAYERS: EnginePlayerConfig[] = [
  { id: 'p1', nickname: 'Coral', colorId: 'coral', isBot: false },
  { id: 'p2', nickname: 'Azure', colorId: 'azure', isBot: false },
];

function makeEngine(players: EnginePlayerConfig[] = TWO_PLAYERS, rng: () => number = () => 1): GameEngine {
  return new GameEngine({ matchId: 1, players, rng });
}

function clearInterior(engine: GameEngine): void {
  for (let row = 1; row < GRID_HEIGHT - 1; row++) {
    for (let col = 1; col < GRID_WIDTH - 1; col++) {
      engine.tiles[idx(col, row)] = TILE_EMPTY;
    }
  }
}

function player(engine: GameEngine, id: string) {
  const found = engine.players.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`Missing player ${id}`);
  return found;
}

function setPosition(engine: GameEngine, id: string, x: number, y: number): void {
  const target = player(engine, id);
  target.x = x;
  target.y = y;
}

function tickMany(engine: GameEngine, count: number): void {
  for (let i = 0; i < count; i++) engine.tick();
}

describe('procedural 15x13 map', () => {
  it('builds the border, pillars, safe L-shaped spawn zones, and ~65% crate density', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const tiles = generateMap(mulberry32(seed));
      expect(tiles).toHaveLength(GRID_WIDTH * GRID_HEIGHT);

      for (let row = 0; row < GRID_HEIGHT; row++) {
        for (let col = 0; col < GRID_WIDTH; col++) {
          const tile = tiles[idx(col, row)];
          const isBorder =
            col === 0 || row === 0 || col === GRID_WIDTH - 1 || row === GRID_HEIGHT - 1;
          if (isBorder) expect(tile).toBe(TILE_INDESTRUCTIBLE);
          if (col % 2 === 0 && row % 2 === 0) expect(tile).toBe(TILE_INDESTRUCTIBLE);
        }
      }

      for (const zone of SPAWN_SAFE_ZONES) {
        for (const cell of zone) {
          expect(tiles[idx(cell.col, cell.row)]).toBe(TILE_EMPTY);
        }
      }
      for (const spawn of SPAWN_POINTS) {
        expect(tiles[idx(spawn.col, spawn.row)]).toBe(TILE_EMPTY);
      }

      let eligible = 0;
      let crates = 0;
      for (let row = 1; row < GRID_HEIGHT - 1; row++) {
        for (let col = 1; col < GRID_WIDTH - 1; col++) {
          if (col % 2 === 0 && row % 2 === 0) continue;
          if (SPAWN_SAFE_ZONES.some((zone) => zone.some((cell) => cell.col === col && cell.row === row))) {
            continue;
          }
          eligible++;
          if (tiles[idx(col, row)] === TILE_DESTRUCTIBLE) crates++;
        }
      }
      expect(eligible).toBe(101);
      expect(crates / eligible).toBeGreaterThan(0.5);
      expect(crates / eligible).toBeLessThan(0.8);
    }
  });
});

describe('snapshots, spawns & invulnerability', () => {
  it('spawns up to four bombers in the corners with brief spawn protection', () => {
    const engine = makeEngine([
      ...TWO_PLAYERS,
      { id: 'p3', nickname: 'Lime', colorId: 'lime', isBot: false },
      { id: 'p4', nickname: 'Gold', colorId: 'gold', isBot: false },
    ]);
    const initial = engine.getSnapshot();
    expect(initial.players).toHaveLength(4);
    initial.players.forEach((snapshotPlayer, index) => {
      expect(snapshotPlayer.x).toBe(SPAWN_POINTS[index].col);
      expect(snapshotPlayer.y).toBe(SPAWN_POINTS[index].row);
      expect(snapshotPlayer.invulnerable).toBe(true);
    });
    tickMany(engine, 39);
    expect(engine.getSnapshot().players.every((p) => p.invulnerable)).toBe(true);
    engine.tick();
    expect(engine.getSnapshot().players.every((p) => !p.invulnerable)).toBe(true);
  });
});

describe('bombs, explosions, crates & chain reactions', () => {
  it('places bombs at grid centers, enforces maxBombs, and explodes in a 3s cross', () => {
    const engine = makeEngine();
    clearInterior(engine);
    const p1 = player(engine, 'p1');
    p1.maxBombs = 2;
    p1.blastRadius = 2;
    setPosition(engine, 'p1', 5, 5);
    setPosition(engine, 'p2', 12, 11);

    engine.requestPlaceBomb('p1');
    engine.tick();
    expect(engine.bombs).toHaveLength(1);
    expect(engine.bombs[0]).toMatchObject({ x: 5, y: 5, range: 2 });
    expect(engine.getSnapshot().bombs[0].fuseMs).toBe(2950);

    // Second bomb on a neighboring tile is allowed; a third is rejected by maxBombs=2.
    engine.tick();
    setPosition(engine, 'p1', 6, 5);
    engine.requestPlaceBomb('p1');
    engine.tick();
    expect(engine.bombs).toHaveLength(2);
    engine.requestPlaceBomb('p1');
    engine.tick();
    expect(engine.bombs).toHaveLength(2);

    // Move p1 clear of the blast so the explosion can be inspected cleanly.
    setPosition(engine, 'p1', 1, 11);
    p1.desiredDir = null;
    let explosionSeen = false;
    let sawExplosionCount = 0;
    let earliestExplosionTick = 0;
    for (let i = 0; i < 70; i++) {
      engine.tick();
      const snapshot = engine.getSnapshot();
      if (snapshot.explosions.length > 0 && !explosionSeen) {
        explosionSeen = true;
        earliestExplosionTick = snapshot.tick;
        const cells = new Set(snapshot.explosions.map((e) => `${e.col},${e.row}`));
        // Bomb A at (5,5) radius 2 -> center + 4 arms x 2 cells = 9 cells.
        for (const [col, row] of [
          [5, 5],
          [4, 5],
          [3, 5],
          [6, 5],
          [7, 5],
          [5, 4],
          [5, 3],
          [5, 6],
          [5, 7],
        ] as const) {
          expect(cells.has(`${col},${row}`)).toBe(true);
        }
        sawExplosionCount = snapshot.explosions.length;
      }
    }
    expect(explosionSeen).toBe(true);
    expect(earliestExplosionTick).toBe(60);
    expect(sawExplosionCount).toBeGreaterThanOrEqual(9);
    expect(engine.bombs).toHaveLength(0);
    expect(player(engine, 'p1').alive).toBe(true);
  });

  it('destroys the first crate in each direction, stops the flame, and rolls power-up drops', () => {
    const engine = makeEngine();
    clearInterior(engine);
    // Place crates to the right and left of the bomb; the crate wall stops flame.
    engine.tiles[idx(7, 5)] = TILE_DESTRUCTIBLE; // within range 2
    engine.tiles[idx(8, 5)] = TILE_DESTRUCTIBLE; // behind it, must survive
    engine.tiles[idx(5, 3)] = TILE_DESTRUCTIBLE; // range 2 stops here (not at 5,2)
    engine.tiles[idx(5, 2)] = TILE_DESTRUCTIBLE;
    // Force a guaranteed power-up drop (chance + type roll = BOMB_UP).
    (engine as unknown as { rng: () => number }).rng = () => 0.1;

    const p1 = player(engine, 'p1');
    p1.blastRadius = 2;
    setPosition(engine, 'p1', 5, 5);
    setPosition(engine, 'p2', 12, 11);
    engine.requestPlaceBomb('p1');
    engine.tick();
    setPosition(engine, 'p1', 1, 11);
    p1.desiredDir = null;

    // One tick already elapsed for placement; 59 more puts us exactly on the
    // detonation tick (tick 60 overall).
    tickMany(engine, 59);
    const snapshot = engine.getSnapshot();
    expect(snapshot.tick).toBe(60);
    expect(snapshot.tiles[idx(7, 5)]).toBe(TILE_EMPTY);
    expect(snapshot.tiles[idx(8, 5)]).toBe(TILE_DESTRUCTIBLE);
    expect(snapshot.tiles[idx(5, 3)]).toBe(TILE_EMPTY);
    expect(snapshot.tiles[idx(5, 2)]).toBe(TILE_DESTRUCTIBLE);
    expect(p1.cratesBroken).toBe(2);

    // Flame must not reach behind the first crate.
    const flameCells = new Set(snapshot.explosions.map((e) => `${e.col},${e.row}`));
    expect(flameCells.has('7,5')).toBe(true);
    expect(flameCells.has('8,5')).toBe(false);
    expect(flameCells.has('5,3')).toBe(true);
    expect(flameCells.has('5,2')).toBe(false);

    expect(snapshot.powerUps).toHaveLength(2);
    expect(snapshot.powerUps.every((powerUp) => powerUp.type === 'BOMB_UP')).toBe(true);
    const crateEvents = snapshot.events.filter((event) => event.type === 'crate_destroyed');
    expect(crateEvents).toHaveLength(2);
    expect(
      crateEvents.every(
        (event) => event.type === 'crate_destroyed' && event.byPlayerId === 'p1' && event.powerUp === 'BOMB_UP',
      ),
    ).toBe(true);
  });

  it('chain-detonates bombs touched by a flame immediately', () => {
    const engine = makeEngine();
    clearInterior(engine);
    const p1 = player(engine, 'p1');
    const p2 = player(engine, 'p2');
    p1.blastRadius = 2;
    p2.blastRadius = 2;
    setPosition(engine, 'p1', 3, 5);
    setPosition(engine, 'p2', 12, 11);
    engine.requestPlaceBomb('p1');
    engine.tick();
    setPosition(engine, 'p1', 1, 11);
    p1.desiredDir = null;

    // Place bomb B at (5,5) with 30 ticks left on the clock when A fires.
    tickMany(engine, 29);
    setPosition(engine, 'p2', 5, 5);
    engine.requestPlaceBomb('p2');
    engine.tick();
    setPosition(engine, 'p2', 12, 11);
    p2.desiredDir = null;

    // Bomb A was placed on tick 1 and fires on tick 60.
    let chainSnapshot = null as ReturnType<GameEngine['getSnapshot']> | null;
    for (let i = 0; i < 40; i++) {
      engine.tick();
      if (hasExplosion(engine)) {
        chainSnapshot = engine.getSnapshot();
        break;
      }
    }
    expect(chainSnapshot).not.toBeNull();
    expect(chainSnapshot?.tick).toBe(60);
    expect(engine.bombs).toHaveLength(0);

    const cells = new Set(chainSnapshot?.explosions.map((e) => `${e.col},${e.row}`));
    // A's flame reaches B's tile (5,5) and triggers B's own cross in the same tick.
    expect(cells.has('5,5')).toBe(true);
    expect(cells.has('7,5')).toBe(true);
    expect(cells.has('5,7')).toBe(true);
    expect(cells.has('3,5')).toBe(true);
  });

  function hasExplosion(engine: GameEngine): boolean {
    return engine.explosions.length > 0;
  }

  it('only credits the owner when a rival is caught in the blast, and declares a winner', () => {
    const engine = makeEngine();
    clearInterior(engine);
    const p1 = player(engine, 'p1');
    const p2 = player(engine, 'p2');
    p1.blastRadius = 2;
    setPosition(engine, 'p1', 5, 5);
    setPosition(engine, 'p2', 7, 5);
    engine.requestPlaceBomb('p1');
    engine.tick();
    // p1 walks left out of range while p2 stays put.
    engine.setInput('p1', 'left', 1);
    p2.desiredDir = null;

    tickMany(engine, 70);

    expect(engine.phase).toBe('ended');
    expect(engine.isPlaying).toBe(false);
    expect(p1.alive).toBe(true);
    expect(p2.alive).toBe(false);
    expect(p1.kills).toBe(1);

    const results = engine.getResults();
    expect(results.winnerId).toBe('p1');
    expect(results.isDraw).toBe(false);
    expect(results.reason).toBe('last_survivor');
    expect(results.standings[0]).toMatchObject({
      playerId: 'p1',
      placement: 1,
      kills: 1,
      survivedMs: results.durationMs,
    });
    expect(results.standings[1].playerId).toBe('p2');
  });

  it('declares a draw when the final bombers eliminate each other simultaneously', () => {
    const engine = makeEngine();
    clearInterior(engine);
    const p1 = player(engine, 'p1');
    const p2 = player(engine, 'p2');
    p1.blastRadius = 2;
    setPosition(engine, 'p1', 5, 5);
    setPosition(engine, 'p2', 6, 5);
    engine.requestPlaceBomb('p1');

    tickMany(engine, 70);

    expect(engine.phase).toBe('ended');
    expect(p1.alive).toBe(false);
    expect(p2.alive).toBe(false);
    const results = engine.getResults();
    expect(results.winnerId).toBeNull();
    expect(results.isDraw).toBe(true);
    expect(results.reason).toBe('draw');
  });

  it('lets the owner walk off a freshly placed bomb, then treats it as solid', () => {
    const engine = makeEngine();
    clearInterior(engine);
    const p1 = player(engine, 'p1');
    setPosition(engine, 'p1', 3, 3);
    engine.requestPlaceBomb('p1');
    engine.tick();

    // Move right off the bomb tile.
    engine.setInput('p1', 'right', 1);
    tickMany(engine, 8);
    expect(p1.x).toBeGreaterThan(4.2);
    expect(engine.bombs[0].passable.size).toBe(0);

    // Walk back toward the solid bomb; collision box + player radius is 0.72,
    // so the discrete 50ms step stops within one movement step of x = 3.72.
    engine.setInput('p1', 'left', 2);
    tickMany(engine, 20);
    expect(p1.x).toBeGreaterThan(3.7);
    expect(p1.x).toBeLessThan(3.9);
  });
});

describe('continuous movement & corner assist', () => {
  it('moves continuously and stops flush against indestructible walls', () => {
    const engine = makeEngine();
    clearInterior(engine);
    const p1 = player(engine, 'p1');
    engine.tiles[idx(8, 3)] = TILE_INDESTRUCTIBLE;
    // 6.99 + 0.21 = 7.20, exactly flush with the wall at 7.5 minus radius 0.3.
    setPosition(engine, 'p1', 6.99, 3);
    engine.setInput('p1', 'right', 1);
    tickMany(engine, 30);
    // Wall cell center 8 spans 7.5..8.5; player radius 0.3 -> stops at 7.2.
    expect(p1.x).toBeCloseTo(7.2, 6);
    expect(p1.y).toBeCloseTo(3, 5);
  });

  it('nudges smoothly toward the lane center within the 0.35-tile assist window', () => {
    const engine = makeEngine();
    clearInterior(engine);
    const p1 = player(engine, 'p1');
    // Corridor along row 3, walled off above/below at column 4.
    engine.tiles[idx(4, 2)] = TILE_INDESTRUCTIBLE;
    engine.tiles[idx(4, 4)] = TILE_INDESTRUCTIBLE;
    setPosition(engine, 'p1', 3, 3.35);
    engine.setInput('p1', 'right', 1);

    engine.tick();
    // Nudged toward y=3 by up to 6 tiles/s * 0.05s = 0.3, and advanced forward.
    expect(p1.y).toBeCloseTo(3.05, 5);
    expect(p1.x).toBeGreaterThan(3.2);

    tickMany(engine, 12);
    expect(p1.y).toBeCloseTo(3, 5);
    expect(p1.x).toBeGreaterThan(4.2);
  });

  it('buffers a turn until the next lane center is within the corner-assist window', () => {
    const engine = makeEngine();
    clearInterior(engine);
    const p1 = player(engine, 'p1');
    p1.dir = 'up';
    setPosition(engine, 'p1', 3, 3.45); // 0.45 past the row-3 center -> just outside 0.35
    engine.setInput('p1', 'right', 1);

    engine.tick();
    // Not yet eligible: keeps moving along the previous lane, no sideways snap.
    expect(p1.x).toBe(3);
    expect(p1.y).toBeLessThan(3.45);

    tickMany(engine, 3);
    // Turn accepted once inside the 0.35 window: lane y returns to 3 and x advances.
    expect(p1.x).toBeGreaterThan(3);
    expect(p1.y).toBeCloseTo(3, 5);
  });

  it('stops at a solid bomb but kicks it across empty tiles with KICK', () => {
    const engine = makeEngine();
    clearInterior(engine);
    const p1 = player(engine, 'p1');
    setPosition(engine, 'p2', 12, 11);
    setPosition(engine, 'p1', 3, 3);
    engine.requestPlaceBomb('p1');
    engine.tick();
    engine.setInput('p1', 'right', 1);
    tickMany(engine, 8);
    engine.setInput('p1', null, 2);
    tickMany(engine, 1);

    // No KICK: walks back and stops right of the solid bomb.
    engine.setInput('p1', 'left', 3);
    tickMany(engine, 12);
    expect(engine.bombs[0].x).toBe(3);
    expect(engine.bombs[0].slideDir).toBeNull();
    expect(p1.x).toBeGreaterThan(3.7);

    // With KICK: walking into the bomb sends it sliding left until the border.
    p1.hasKick = true;
    tickMany(engine, 14);
    const bomb = engine.bombs[0];
    expect(bomb.x).toBeLessThan(3);
    tickMany(engine, 10);
    expect(engine.bombs[0].x).toBe(1);
    expect(engine.bombs[0].slideDir).toBeNull();
  });

  it('does not let a kicked bomb slide through another player', () => {
    const engine = makeEngine();
    clearInterior(engine);
    const p1 = player(engine, 'p1');
    p1.hasKick = true;
    setPosition(engine, 'p2', 2, 3); // directly in the bomb's path
    setPosition(engine, 'p1', 4, 3);
    // Place a bomb in (3,3) by moving p1 there and then stepping back.
    setPosition(engine, 'p1', 3, 3);
    engine.requestPlaceBomb('p1');
    engine.tick();
    engine.setInput('p1', 'right', 1);
    tickMany(engine, 7);
    engine.setInput('p1', null, 2);
    tickMany(engine, 1);
    engine.setInput('p1', 'left', 3);
    tickMany(engine, 10);
    expect(engine.bombs[0].x).toBe(3);
    expect(engine.bombs[0].slideDir).toBeNull();
  });
});

describe('power-ups', () => {
  it('applies each pickup and respects the caps', () => {
    const engine = makeEngine();
    clearInterior(engine);
    const p1 = player(engine, 'p1');
    setPosition(engine, 'p2', 12, 11);
    setPosition(engine, 'p1', 3, 3);
    p1.desiredDir = null;

    const dropAtPlayer = (type: 'BOMB_UP' | 'FIRE_UP' | 'SPEED_UP' | 'KICK'): void => {
      const col = Math.round(p1.x);
      const row = Math.round(p1.y);
      engine.powerUps.push({ id: 9000 + p1.powerUpsCollected, type, col, row });
      engine.tick();
      const pickedUp = engine.getSnapshot().events.some(
        (event) => event.type === 'pickup' && event.playerId === 'p1' && event.powerUp === type,
      );
      expect(pickedUp).toBe(true);
    };

    for (let i = 0; i < 9; i++) dropAtPlayer('BOMB_UP');
    expect(p1.maxBombs).toBe(MAX_BOMBS);
    for (let i = 0; i < 9; i++) dropAtPlayer('FIRE_UP');
    expect(p1.blastRadius).toBe(MAX_BLAST_RADIUS);
    for (let i = 0; i < 10; i++) dropAtPlayer('SPEED_UP');
    expect(p1.speed).toBeCloseTo(BASE_MOVE_SPEED * 1.8, 5);
    expect(p1.hasKick).toBe(false);
    dropAtPlayer('KICK');
    expect(p1.hasKick).toBe(true);
    expect(p1.powerUpsCollected).toBe(29);
  });
});

describe('sudden death & match clock', () => {
  it('spawns clockwise inward-spiral blocks at 0:30, crushes players, and resolves timeout draws', () => {
    const engine = makeEngine([
      { id: 'p1', nickname: 'TopLeft', colorId: 'coral', isBot: false },
      { id: 'p2', nickname: 'TopRight', colorId: 'azure', isBot: false },
      { id: 'p3', nickname: 'BottomLeft', colorId: 'lime', isBot: false },
    ]);

    tickMany(engine, 1799);
    let snapshot = engine.getSnapshot();
    expect(snapshot.suddenDeath).toBe(false);
    expect(snapshot.remainingMs).toBe(30_050);
    expect(snapshot.nextSuddenDeathMs).toBe(50);
    expect(engine.phase).toBe('playing');

    engine.tick(); // tick 1800: remaining hits 30s -> sudden death begins immediately
    snapshot = engine.getSnapshot();
    expect(snapshot.suddenDeath).toBe(true);
    expect(snapshot.remainingMs).toBe(30_000);
    expect(snapshot.nextSuddenDeathMs).toBe(1500);
    expect(snapshot.tiles[idx(1, 1)]).toBe(TILE_INDESTRUCTIBLE);
    // Top-left spawn tile (1,1) is the first spiral cell, so p1 is crushed.
    expect(player(engine, 'p1').alive).toBe(false);
    expect(player(engine, 'p2').alive).toBe(true);
    expect(player(engine, 'p3').alive).toBe(true);
    expect(snapshot.events.some((event) => event.type === 'block_fall')).toBe(true);
    expect(engine.phase).toBe('playing');

    // Next block falls 1.5s later at (2,1).
    tickMany(engine, 29);
    expect(engine.getSnapshot().tiles[idx(2, 1)]).not.toBe(TILE_INDESTRUCTIBLE);
    engine.tick();
    expect(engine.getSnapshot().tiles[idx(2, 1)]).toBe(TILE_INDESTRUCTIBLE);

    // Top-right (13,1) is the 13th spiral cell (index 12) -> crushed at tick 2160.
    tickMany(engine, 150);
    expect(engine.getSnapshot().tick).toBe(1980);
    expect(player(engine, 'p2').alive).toBe(true);
    tickMany(engine, 179); // tick 2159: p2 still hangs on
    expect(engine.getSnapshot().tick).toBe(2159);
    expect(player(engine, 'p2').alive).toBe(true);
    expect(engine.phase).toBe('playing');

    engine.tick(); // tick 2160: p2 crushed -> p3 becomes the last survivor
    expect(engine.getSnapshot().tick).toBe(2160);
    expect(player(engine, 'p2').alive).toBe(false);
    expect(player(engine, 'p3').alive).toBe(true);
    expect(engine.phase).toBe('ended');

    const results = engine.getResults();
    expect(results.winnerId).toBe('p3');
    expect(results.reason).toBe('last_survivor');
    expect(results.durationMs).toBe(2160 * 50);
    expect(player(engine, 'p3').alive).toBe(true);
  });

  it('ends in a timeout draw when time expires with multiple bombers still alive', () => {
    const engine = makeEngine([
      { id: 'p1', nickname: 'MidLeft', colorId: 'coral', isBot: false },
      { id: 'p2', nickname: 'MidRight', colorId: 'azure', isBot: false },
    ]);
    clearInterior(engine);
    // Park both bombers deep in the safe interior, away from the outer spiral ring.
    setPosition(engine, 'p1', 7, 7);
    setPosition(engine, 'p2', 7, 7);
    tickMany(engine, 2400);
    const snapshot = engine.getSnapshot();
    expect(snapshot.tick).toBe(2400);
    expect(snapshot.remainingMs).toBe(0);
    expect(snapshot.suddenDeath).toBe(true);
    expect(engine.phase).toBe('ended');
    const results = engine.getResults();
    expect(results.isDraw).toBe(true);
    expect(results.reason).toBe('timeout');
    expect(results.winnerId).toBeNull();
    expect(player(engine, 'p1').alive).toBe(true);
    expect(player(engine, 'p2').alive).toBe(true);
  });
});

describe('bot AI', () => {
  it('bombs a nearby crate and escapes the blast safely', () => {
    const engine = makeEngine([
      { id: 'human', nickname: 'Human', colorId: 'coral', isBot: false },
      { id: 'bot', nickname: 'Blaze', colorId: 'azure', isBot: true },
    ]);
    clearInterior(engine);
    for (let row = 1; row < GRID_HEIGHT - 1; row++) {
      for (let col = 1; col < GRID_WIDTH - 1; col++) {
        if (col > 4) engine.tiles[idx(col, row)] = TILE_INDESTRUCTIBLE;
      }
    }
    // Open pocket around the bot with one destructible crate at (3,1).
    for (let row = 1; row <= 5; row++) {
      for (let col = 1; col <= 4; col++) {
        engine.tiles[idx(col, row)] = TILE_EMPTY;
      }
    }
    engine.tiles[idx(3, 1)] = TILE_DESTRUCTIBLE;
    // Start the bot in the pocket's top-left and park the human behind walls.
    setPosition(engine, 'bot', 1, 1);
    setPosition(engine, 'human', 12, 11);

    const bot = player(engine, 'bot');
    const startX = bot.x;
    const startY = bot.y;
    let sawBomb = false;
    for (let i = 0; i < 110; i++) {
      engine.tick();
      if (engine.bombs.some((bomb) => bomb.ownerId === 'bot')) sawBomb = true;
    }

    expect(sawBomb).toBe(true);
    expect(bot.alive).toBe(true);
    expect(bot.cratesBroken).toBeGreaterThanOrEqual(1);
    expect(engine.tiles[idx(3, 1)]).toBe(TILE_EMPTY);
    expect(bot.x !== startX || bot.y !== startY).toBe(true);
  });

  it('refuses to drop a bomb when only doomed fallback moves exist inside the blast', () => {
    const engine = makeEngine([
      { id: 'human', nickname: 'Human', colorId: 'coral', isBot: false },
      { id: 'bot', nickname: 'Blaze', colorId: 'azure', isBot: true },
    ]);
    clearInterior(engine);
    for (let row = 1; row < GRID_HEIGHT - 1; row++) {
      for (let col = 1; col < GRID_WIDTH - 1; col++) {
        engine.tiles[idx(col, row)] = TILE_INDESTRUCTIBLE;
      }
    }
    // A 2-tile dead-end pocket with a crate at the far end: the bot has a free
    // neighbor inside the blast cross (so a fallback move exists), but there is
    // no permanently safe tile reachable before the fuse fires.
    engine.tiles[idx(13, 1)] = TILE_EMPTY;
    engine.tiles[idx(12, 1)] = TILE_EMPTY;
    engine.tiles[idx(11, 1)] = TILE_DESTRUCTIBLE;
    setPosition(engine, 'bot', 13, 1);
    setPosition(engine, 'human', 12, 11);

    const bot = player(engine, 'bot');
    for (let i = 0; i < 100; i++) {
      engine.tick();
      // Do not let a fallback move inside the blast cross trick the bot into
      // believing it can safely place a bomb.
      expect(engine.bombs).toHaveLength(0);
    }
    expect(bot.alive).toBe(true);
    expect(engine.tiles[idx(11, 1)]).toBe(TILE_DESTRUCTIBLE);
  });

  it('aligns to a crate-adjacent cell center, bombs safely, and escapes through the L pocket', () => {
    const engine = makeEngine([
      { id: 'human', nickname: 'Human', colorId: 'coral', isBot: false },
      { id: 'bot', nickname: 'Blaze', colorId: 'azure', isBot: true },
    ]);
    clearInterior(engine);
    for (let row = 1; row < GRID_HEIGHT - 1; row++) {
      for (let col = 1; col < GRID_WIDTH - 1; col++) {
        engine.tiles[idx(col, row)] = TILE_INDESTRUCTIBLE;
      }
    }
    // Classic 3-tile L safe zone with crates sealing both outward lanes.
    engine.tiles[idx(1, 1)] = TILE_EMPTY;
    engine.tiles[idx(2, 1)] = TILE_EMPTY;
    engine.tiles[idx(1, 2)] = TILE_EMPTY;
    engine.tiles[idx(3, 1)] = TILE_DESTRUCTIBLE;
    engine.tiles[idx(1, 3)] = TILE_DESTRUCTIBLE;
    setPosition(engine, 'bot', 1, 1);
    setPosition(engine, 'human', 12, 11);

    const bot = player(engine, 'bot');
    // The bot cannot safely bomb from (1,1), so it must walk to (2,1), nudge
    // to the cell center, bomb from there, and escape via (1,1) -> (1,2)
    // (diagonal from the blast, shielded by the pillar at 2,2).
    for (let i = 0; i < 110; i++) engine.tick();

    expect(bot.alive).toBe(true);
    expect(bot.cratesBroken).toBeGreaterThanOrEqual(1);
    expect(engine.tiles[idx(3, 1)]).toBe(TILE_EMPTY);
    expect(engine.tiles[idx(1, 3)]).toBe(TILE_DESTRUCTIBLE);
  });
});

describe('grid helpers', () => {
  it('keeps bounds checks consistent', () => {
    expect(inBounds(0, 0)).toBe(true);
    expect(inBounds(GRID_WIDTH - 1, GRID_HEIGHT - 1)).toBe(true);
    expect(inBounds(-1, 0)).toBe(false);
    expect(inBounds(GRID_WIDTH, 0)).toBe(false);
  });
});
