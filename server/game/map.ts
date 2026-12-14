import {
  CRATE_DENSITY,
  GRID_HEIGHT,
  GRID_WIDTH,
  SPAWN_SAFE_ZONES,
  TILE_DESTRUCTIBLE,
  TILE_EMPTY,
  TILE_INDESTRUCTIBLE,
} from '../../shared/constants';
import type { TileValue } from '../../shared/types';

export interface Cell {
  col: number;
  row: number;
}

export const TILE_COUNT = GRID_WIDTH * GRID_HEIGHT;

export function idx(col: number, row: number): number {
  return row * GRID_WIDTH + col;
}

export function inBounds(col: number, row: number): boolean {
  return col >= 0 && col < GRID_WIDTH && row >= 0 && row < GRID_HEIGHT;
}

export function cellKey(col: number, row: number): string {
  return `${col},${row}`;
}

export function isPillar(col: number, row: number): boolean {
  return col % 2 === 0 && row % 2 === 0;
}

/**
 * Generates the classic 15x13 arena:
 *  - a solid indestructible outer border
 *  - indestructible pillars on every even/even intersection
 *  - ~65% wooden crates on all remaining floor cells
 *  - guaranteed empty L-shaped 3-tile safe zones at all four spawn corners
 */
export function generateMap(rng: () => number = Math.random): TileValue[] {
  const tiles: TileValue[] = new Array<TileValue>(TILE_COUNT).fill(TILE_EMPTY);

  for (let row = 0; row < GRID_HEIGHT; row++) {
    for (let col = 0; col < GRID_WIDTH; col++) {
      const isBorder = col === 0 || row === 0 || col === GRID_WIDTH - 1 || row === GRID_HEIGHT - 1;
      if (isBorder || isPillar(col, row)) {
        tiles[idx(col, row)] = TILE_INDESTRUCTIBLE;
      }
    }
  }

  const safe = new Set<string>();
  for (const zone of SPAWN_SAFE_ZONES) {
    for (const cell of zone) {
      safe.add(cellKey(cell.col, cell.row));
    }
  }

  for (let row = 1; row < GRID_HEIGHT - 1; row++) {
    for (let col = 1; col < GRID_WIDTH - 1; col++) {
      const i = idx(col, row);
      if (tiles[i] !== TILE_EMPTY) continue;
      if (safe.has(cellKey(col, row))) continue;
      if (rng() < CRATE_DENSITY) {
        tiles[i] = TILE_DESTRUCTIBLE;
      }
    }
  }

  return tiles;
}

/**
 * Clockwise inward spiral over the playable interior. Starting at the
 * top-left interior cell, it walks across the top row, down the right edge,
 * across the bottom, up the left edge, then repeats on the next inner ring.
 *
 * Cells that are already indestructible pillars are skipped so every sudden
 * death drop produces a visible new block.
 */
export function buildSuddenDeathSpiral(tiles: readonly TileValue[]): Cell[] {
  const spiral: Cell[] = [];
  let top = 1;
  let bottom = GRID_HEIGHT - 2;
  let left = 1;
  let right = GRID_WIDTH - 2;

  const push = (col: number, row: number): void => {
    if (tiles[idx(col, row)] !== TILE_INDESTRUCTIBLE) {
      spiral.push({ col, row });
    }
  };

  while (top <= bottom && left <= right) {
    for (let col = left; col <= right; col++) push(col, top);
    top++;

    for (let row = top; row <= bottom; row++) push(right, row);
    right--;

    if (top <= bottom) {
      for (let col = right; col >= left; col--) push(col, bottom);
      bottom--;
    }

    if (left <= right) {
      for (let row = bottom; row >= top; row--) push(left, row);
      left++;
    }
  }

  return spiral;
}
