import { useEffect, useRef } from 'react';
import {
  BOMB_FUSE_MS,
  DIRECTION_DELTAS,
  EXPLOSION_DURATION_MS,
  GRID_HEIGHT,
  GRID_WIDTH,
  PLAYER_COLOR_MAP,
  TILE_EMPTY,
  TILE_INDESTRUCTIBLE,
  TILE_SIZE,
  type Direction,
  type PlayerColorId,
  type PowerUpType,
} from '@shared/constants';
import { POWER_UP_META } from '@shared/types';
import type {
  BombSnapshot,
  GameSnapshot,
  PlayerSnapshot,
  TileValue,
} from '@shared/types';
import { sound } from '../audio/sound';

const BOARD_PAD = 12;
const CANVAS_W = GRID_WIDTH * TILE_SIZE + BOARD_PAD * 2; // 744
const CANVAS_H = GRID_HEIGHT * TILE_SIZE + BOARD_PAD * 2; // 648
const INTERP_DELAY_MS = 100;
const FALL_ANIMATION_MS = 340;
const TAU = Math.PI * 2;

/* ------------------------------------------------------------------ */
/* Small math / canvas helpers                                         */
/* ------------------------------------------------------------------ */

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - clamp(t, 0, 1), 3);
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = clamp(t, 0, 1);
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function hexToRgba(hex: string, alpha: number): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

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

function rrPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function fillCircle(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number): void {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fill();
}

function fillEllipse(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
  ctx.fill();
}

function cellKey(col: number, row: number): string {
  return `${col},${row}`;
}

function tileIndex(col: number, row: number): number {
  return row * GRID_WIDTH + col;
}

/** Logical canvas pixel X of a continuous tile-space coordinate (integer = cell center). */
function coordX(x: number): number {
  return BOARD_PAD + (x + 0.5) * TILE_SIZE;
}

function coordY(y: number): number {
  return BOARD_PAD + (y + 0.5) * TILE_SIZE;
}

/* ------------------------------------------------------------------ */
/* Procedural sprite atlas (cached offscreen canvases, rendered @2x)   */
/* ------------------------------------------------------------------ */

interface TileSprites {
  floorGrass: HTMLCanvasElement[];
  floorStone: HTMLCanvasElement[];
  wall: HTMLCanvasElement;
  crate: HTMLCanvasElement;
}

let tileSpritesCache: TileSprites | null = null;

function createSpriteCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = TILE_SIZE * 2;
  canvas.height = TILE_SIZE * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not supported in this browser.');
  ctx.scale(2, 2);
  return { canvas, ctx };
}

function makeFloorSprite(kind: 'grass' | 'stone', variant: number): HTMLCanvasElement {
  const { canvas, ctx: c } = createSpriteCanvas();
  const rng = mulberry32(variant * 997 + (kind === 'grass' ? 17 : 53));

  if (kind === 'grass') {
    const g = c.createLinearGradient(0, 0, 48, 48);
    g.addColorStop(0, variant === 0 ? '#52a575' : '#4a9b6c');
    g.addColorStop(1, variant === 0 ? '#3a835d' : '#357b57');
    c.fillStyle = g;
    c.fillRect(0, 0, 48, 48);

    // Subtle mowing stripe / light wedge
    c.fillStyle = 'rgba(255,255,255,0.035)';
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(27, 0);
    c.lineTo(0, 31);
    c.closePath();
    c.fill();

    // Grass blades
    c.lineCap = 'round';
    for (let i = 0; i < 10; i++) {
      const x = 4 + rng() * 40;
      const y = 6 + rng() * 37;
      const len = 2.2 + rng() * 2.4;
      const lean = (rng() - 0.5) * 2.2;
      c.strokeStyle = rng() > 0.48 ? 'rgba(190,240,192,0.24)' : 'rgba(14,62,44,0.3)';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + lean * 0.4, y - len * 0.6, x + lean, y - len);
      c.moveTo(x + 1.4, y);
      c.quadraticCurveTo(x + 1.7 + lean * 0.3, y - len * 0.5, x + 2.3 + lean * 0.7, y - len * 0.8);
      c.stroke();
    }

    // Tiny wildflowers / clover
    if (variant === 0) {
      c.fillStyle = 'rgba(255,246,196,0.62)';
      fillCircle(c, 12, 35, 1.15);
      fillCircle(c, 35.5, 13, 0.95);
      fillCircle(c, 38.5, 33, 0.75);
    } else {
      c.fillStyle = 'rgba(206,246,198,0.36)';
      fillCircle(c, 18, 15, 1.1);
      fillCircle(c, 33, 38, 1.25);
      fillCircle(c, 8.5, 27, 0.8);
    }
  } else {
    const g = c.createLinearGradient(0, 0, 48, 48);
    g.addColorStop(0, variant === 0 ? '#8d9b9e' : '#879499');
    g.addColorStop(1, variant === 0 ? '#748388' : '#6f7d84');
    c.fillStyle = g;
    c.fillRect(0, 0, 48, 48);

    // Large irregular flagstone seams
    c.lineCap = 'round';
    c.strokeStyle = 'rgba(26, 40, 52, 0.3)';
    c.lineWidth = 1.2;
    c.beginPath();
    if (variant === 0) {
      c.moveTo(0, 26);
      c.lineTo(20, 24.6);
      c.lineTo(48, 25.8);
      c.moveTo(20, 0);
      c.lineTo(19, 24.6);
      c.moveTo(33.5, 25.2);
      c.lineTo(32.4, 48);
    } else {
      c.moveTo(0, 17);
      c.lineTo(22, 18);
      c.lineTo(48, 16.4);
      c.moveTo(29.5, 0);
      c.lineTo(28.5, 17.5);
      c.moveTo(10, 17.8);
      c.lineTo(9.5, 48);
      c.moveTo(24, 26);
      c.lineTo(48, 27.2);
    }
    c.stroke();

    // Bevel highlight on the lower edge of seams
    c.strokeStyle = 'rgba(255,255,255,0.13)';
    c.lineWidth = 1;
    c.beginPath();
    if (variant === 0) {
      c.moveTo(1, 27.2);
      c.lineTo(20, 25.8);
      c.lineTo(47, 27);
      c.moveTo(21.2, 1);
      c.lineTo(20.2, 24);
    } else {
      c.moveTo(1, 18.2);
      c.lineTo(22, 19.2);
      c.lineTo(47, 17.6);
      c.moveTo(30.7, 1);
      c.lineTo(29.7, 17);
      c.moveTo(11.2, 19);
      c.lineTo(10.7, 47);
    }
    c.stroke();

    // Speckles and fine cracks
    for (let i = 0; i < 9; i++) {
      c.fillStyle = rng() > 0.35 ? 'rgba(30,45,55,0.2)' : 'rgba(255,255,255,0.16)';
      fillCircle(c, 3 + rng() * 42, 3 + rng() * 42, 0.55 + rng() * 0.85);
    }
    if (variant === 1) {
      c.strokeStyle = 'rgba(30,45,55,0.24)';
      c.lineWidth = 0.8;
      c.beginPath();
      c.moveTo(36, 32);
      c.lineTo(39.5, 35);
      c.lineTo(38.2, 38.5);
      c.lineTo(41, 40);
      c.stroke();
    }

    // Moss creeping in the corners
    c.fillStyle = 'rgba(74, 142, 102, 0.26)';
    fillEllipse(c, variant === 0 ? 5 : 42, variant === 0 ? 43 : 6, 7.5, 4.2);
    fillEllipse(c, variant === 0 ? 11 : 36, variant === 0 ? 45.5 : 3.5, 4.5, 2.4);
    c.fillStyle = 'rgba(116, 178, 128, 0.22)';
    fillCircle(c, variant === 0 ? 8 : 40, variant === 0 ? 41 : 8, 1.3);
  }

  // Tile edge definition
  c.fillStyle = 'rgba(4, 12, 20, 0.12)';
  c.fillRect(0, 0, 48, 1.3);
  c.fillRect(0, 0, 1.3, 48);
  c.fillStyle = 'rgba(255,255,255,0.055)';
  c.fillRect(0, 46.7, 48, 1.3);
  c.fillRect(46.7, 0, 1.3, 48);

  return canvas;
}

function makeWallSprite(): HTMLCanvasElement {
  const { canvas, ctx: c } = createSpriteCanvas();

  // 2.5D side / front thickness
  let g = c.createLinearGradient(0, 8, 0, 48);
  g.addColorStop(0, '#25334c');
  g.addColorStop(0.65, '#19253b');
  g.addColorStop(1, '#0f1729');
  c.fillStyle = g;
  rrPath(c, 1.5, 5, 45, 42, 4);
  c.fill();

  // Bottom face seam highlight
  c.fillStyle = 'rgba(255,255,255,0.06)';
  rrPath(c, 5, 43.3, 38, 1.4, 0.7);
  c.fill();

  // Top steel face
  g = c.createLinearGradient(2, 1.5, 44, 42);
  g.addColorStop(0, '#b8cde0');
  g.addColorStop(0.36, '#8fa6c0');
  g.addColorStop(0.72, '#6b819c');
  g.addColorStop(1, '#526781');
  c.fillStyle = g;
  rrPath(c, 1.5, 1.5, 45, 39.5, 4.5);
  c.fill();

  // Diagonal metallic sheen
  c.save();
  rrPath(c, 1.5, 1.5, 45, 39.5, 4.5);
  c.clip();
  const sheen = c.createLinearGradient(0, 0, 48, 46);
  sheen.addColorStop(0, 'rgba(255,255,255,0.27)');
  sheen.addColorStop(0.28, 'rgba(255,255,255,0.03)');
  sheen.addColorStop(0.62, 'rgba(255,255,255,0)');
  sheen.addColorStop(1, 'rgba(6,12,28,0.26)');
  c.fillStyle = sheen;
  c.fillRect(0, 0, 48, 48);
  c.restore();

  // Outer ink
  c.strokeStyle = 'rgba(8,15,28,0.6)';
  c.lineWidth = 1.2;
  rrPath(c, 1.5, 1.5, 45, 39.5, 4.5);
  c.stroke();

  // Bevel highlight
  c.strokeStyle = 'rgba(238,248,255,0.42)';
  c.lineWidth = 1.1;
  rrPath(c, 2.7, 2.7, 42.6, 36.7, 3.4);
  c.stroke();

  // Recessed inner panel
  rrPath(c, 8, 7.5, 32, 27.5, 3);
  c.fillStyle = 'rgba(24,42,68,0.22)';
  c.fill();
  c.strokeStyle = 'rgba(230,245,255,0.2)';
  c.lineWidth = 1;
  c.stroke();

  // Embossed center diamond
  c.beginPath();
  c.moveTo(24, 12.6);
  c.lineTo(33.4, 21.2);
  c.lineTo(24, 29.8);
  c.lineTo(14.6, 21.2);
  c.closePath();
  c.fillStyle = 'rgba(222,239,255,0.1)';
  c.fill();
  c.strokeStyle = 'rgba(18,32,52,0.3)';
  c.lineWidth = 1.1;
  c.stroke();

  // Rivets
  const rivet = (x: number, y: number): void => {
    c.fillStyle = 'rgba(12,23,42,0.75)';
    fillCircle(c, x, y, 1.65);
    c.fillStyle = 'rgba(232,245,255,0.62)';
    fillCircle(c, x - 0.45, y - 0.5, 0.62);
  };
  rivet(7.2, 6.9);
  rivet(40.8, 6.9);
  rivet(7.2, 35.8);
  rivet(40.8, 35.8);

  // Bottom edge of top face
  c.strokeStyle = 'rgba(5,10,22,0.55)';
  c.lineWidth = 1.2;
  c.beginPath();
  c.moveTo(5, 41.2);
  c.lineTo(43, 41.2);
  c.stroke();

  return canvas;
}

function makeCrateSprite(): HTMLCanvasElement {
  const { canvas, ctx: c } = createSpriteCanvas();
  const rng = mulberry32(4242);

  // 2.5D dark side/base
  let g = c.createLinearGradient(0, 8, 0, 48);
  g.addColorStop(0, '#6d401e');
  g.addColorStop(1, '#3d2110');
  c.fillStyle = g;
  rrPath(c, 2.5, 6.5, 43, 40, 3.5);
  c.fill();

  // Side plank grooves
  c.strokeStyle = 'rgba(25,12,5,0.48)';
  c.lineWidth = 1;
  for (const x of [14, 24, 34]) {
    c.beginPath();
    c.moveTo(x, 42.5);
    c.lineTo(x, 46.2);
    c.stroke();
  }
  c.fillStyle = 'rgba(255,220,170,0.09)';
  c.fillRect(5, 42.5, 38, 1);

  // Top wooden face
  g = c.createLinearGradient(3, 2.5, 44, 42);
  g.addColorStop(0, '#e7aa66');
  g.addColorStop(0.42, '#c9884a');
  g.addColorStop(1, '#9b5b2a');
  c.fillStyle = g;
  rrPath(c, 2.5, 2.5, 43, 39.5, 3.5);
  c.fill();

  c.save();
  rrPath(c, 2.5, 2.5, 43, 39.5, 3.5);
  c.clip();

  // Horizontal plank seams
  for (const y of [15.2, 28.2]) {
    c.fillStyle = 'rgba(66,33,12,0.55)';
    c.fillRect(0, y, 48, 1.1);
    c.fillStyle = 'rgba(255,225,180,0.16)';
    c.fillRect(0, y + 1.1, 48, 0.8);
  }

  // Wood grain squiggles
  c.strokeStyle = 'rgba(88,46,18,0.24)';
  c.lineWidth = 0.8;
  for (let i = 0; i < 7; i++) {
    const x = 4 + rng() * 38;
    const y = 4 + rng() * 36;
    c.beginPath();
    c.moveTo(x, y);
    c.bezierCurveTo(x + 4, y - 1.5 + rng() * 3, x + 8, y - 1.5 + rng() * 3, x + 13, y + rng() * 2 - 1);
    c.stroke();
  }

  // Diagonal X braces
  const beam = (x1: number, y1: number, x2: number, y2: number): void => {
    c.lineCap = 'butt';
    c.strokeStyle = 'rgba(74,37,14,0.85)';
    c.lineWidth = 7.2;
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.stroke();
    c.strokeStyle = '#cb8a4d';
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.stroke();
    c.strokeStyle = 'rgba(255,225,175,0.3)';
    c.lineWidth = 1.1;
    c.beginPath();
    c.moveTo(x1 - 0.9, y1 - 1.1);
    c.lineTo(x2 - 0.9, y2 - 1.1);
    c.stroke();
    c.strokeStyle = 'rgba(73,36,13,0.35)';
    c.lineWidth = 0.9;
    c.beginPath();
    c.moveTo(x1 + 0.9, y1 + 1.1);
    c.lineTo(x2 + 0.9, y2 + 1.1);
    c.stroke();
  };
  beam(5.5, 5.5, 42.5, 39.5);
  beam(42.5, 5.5, 5.5, 39.5);

  // Inner shading for depth
  const shade = c.createLinearGradient(0, 0, 48, 48);
  shade.addColorStop(0, 'rgba(255,255,255,0.1)');
  shade.addColorStop(0.5, 'rgba(255,255,255,0)');
  shade.addColorStop(1, 'rgba(38,16,4,0.24)');
  c.fillStyle = shade;
  c.fillRect(0, 0, 48, 48);
  c.restore();

  // Ink outline
  c.strokeStyle = 'rgba(45,22,8,0.85)';
  c.lineWidth = 1.3;
  rrPath(c, 2.5, 2.5, 43, 39.5, 3.5);
  c.stroke();

  // Warm inner highlight
  c.strokeStyle = 'rgba(255,232,192,0.32)';
  c.lineWidth = 1;
  rrPath(c, 4.3, 4.3, 39.4, 35.9, 2.5);
  c.stroke();

  // Steel corner brackets
  const corner = (x: number, y: number, sx: 1 | -1, sy: 1 | -1): void => {
    c.save();
    c.translate(x, y);
    c.scale(sx, sy);
    c.fillStyle = '#c9d6e3';
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(10, 0);
    c.lineTo(10, 3.7);
    c.lineTo(3.7, 3.7);
    c.lineTo(3.7, 10);
    c.lineTo(0, 10);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(30,45,65,0.58)';
    c.lineWidth = 0.9;
    c.stroke();
    c.fillStyle = '#31455e';
    fillCircle(c, 1.95, 1.95, 1);
    c.fillStyle = 'rgba(255,255,255,0.72)';
    fillCircle(c, 1.7, 1.7, 0.4);
    c.restore();
  };
  corner(3.8, 3.8, 1, 1);
  corner(44.2, 3.8, -1, 1);
  corner(3.8, 40.7, 1, -1);
  corner(44.2, 40.7, -1, -1);

  return canvas;
}

function getTileSprites(): TileSprites {
  if (tileSpritesCache) return tileSpritesCache;
  tileSpritesCache = {
    floorGrass: [makeFloorSprite('grass', 0), makeFloorSprite('grass', 1)],
    floorStone: [makeFloorSprite('stone', 0), makeFloorSprite('stone', 1)],
    wall: makeWallSprite(),
    crate: makeCrateSprite(),
  };
  return tileSpritesCache;
}

/* ------------------------------------------------------------------ */
/* Effect data structures                                              */
/* ------------------------------------------------------------------ */

interface BufferedSnapshot {
  state: GameSnapshot;
  receivedAt: number;
}

interface Popup {
  text: string;
  color: string;
  x: number;
  y: number;
  start: number;
}

type ParticleKind = 'wood' | 'dust' | 'puff' | 'spark';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  kind: ParticleKind;
  rot: number;
  vr: number;
  gravity: number;
}

interface Scorch {
  col: number;
  row: number;
  seed: number;
}

interface FallingBlock {
  col: number;
  row: number;
  start: number;
}

interface PlayerAnim {
  lastX: number;
  lastY: number;
  walk: number;
  moveBlend: number;
}

interface InterpolatedPlayer extends PlayerSnapshot {
  ix: number;
  iy: number;
}

interface InterpolatedBomb extends BombSnapshot {
  ix: number;
  iy: number;
}

interface RenderPlayer {
  player: InterpolatedPlayer;
  px: number;
  py: number;
  anim: PlayerAnim;
}

interface InterpolationResult {
  prev: GameSnapshot;
  next: GameSnapshot;
  alpha: number;
  state: GameSnapshot;
  renderTime: number;
}

/* ------------------------------------------------------------------ */
/* Power-up / explosion canvas drawing                                 */
/* ------------------------------------------------------------------ */

function drawPowerUpIcon(
  ctx: CanvasRenderingContext2D,
  type: PowerUpType,
  meta: (typeof POWER_UP_META)[PowerUpType],
): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (type === 'BOMB_UP') {
    ctx.fillStyle = '#ffffff';
    fillCircle(ctx, -1, 2.4, 6.1);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(3.2, -2.4);
    ctx.quadraticCurveTo(6.2, -6.6, 8.8, -4.4);
    ctx.stroke();
    ctx.fillStyle = '#fff4bd';
    fillCircle(ctx, 9.2, -5.8, 1.5);
    ctx.strokeStyle = '#fff7d6';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 4; i++) {
      const angle = i * (Math.PI / 2) + 0.5;
      ctx.beginPath();
      ctx.moveTo(9.2 + Math.cos(angle) * 2.8, -5.8 + Math.sin(angle) * 2.8);
      ctx.lineTo(9.2 + Math.cos(angle) * 4.2, -5.8 + Math.sin(angle) * 4.2);
      ctx.stroke();
    }
    ctx.fillStyle = hexToRgba(meta.dark, 0.45);
    fillCircle(ctx, -2.8, 0.9, 1.25);
  } else if (type === 'FIRE_UP') {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(-0.5, 10.5);
    ctx.bezierCurveTo(-8.2, 6.2, -7.2, -0.6, -1.2, -11);
    ctx.bezierCurveTo(-1.4, -6.4, 1.8, -5.2, 2.8, -1.4);
    ctx.bezierCurveTo(4.6, -3, 4.8, -5.2, 4.8, -6.8);
    ctx.bezierCurveTo(9.2, -0.8, 8.4, 6.4, -0.5, 10.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = hexToRgba(meta.dark, 0.42);
    ctx.beginPath();
    ctx.moveTo(-0.2, 8);
    ctx.bezierCurveTo(-3.6, 5.2, -3.2, 1.8, -0.4, -2.4);
    ctx.bezierCurveTo(0.4, -0.2, 2.4, 1.2, 2.2, 4);
    ctx.bezierCurveTo(2.2, 6, 1.2, 7.4, -0.2, 8);
    ctx.closePath();
    ctx.fill();
  } else if (type === 'SPEED_UP') {
    ctx.fillStyle = '#4b2d00';
    ctx.beginPath();
    ctx.moveTo(2.4, -11);
    ctx.lineTo(-7.2, 1.2);
    ctx.lineTo(-1.2, 1.2);
    ctx.lineTo(-3.2, 11);
    ctx.lineTo(7.2, -2.2);
    ctx.lineTo(1.2, -2.2);
    ctx.lineTo(2.4, -11);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(1.1, -7.6);
    ctx.lineTo(-2.4, -2.6);
    ctx.stroke();
  } else {
    // KICK — a sturdy boot with speed lines
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(-6.8, -9.5);
    ctx.lineTo(-0.8, -9.5);
    ctx.lineTo(-0.8, -4.4);
    ctx.lineTo(4.6, -2.2);
    ctx.quadraticCurveTo(8.4, -0.8, 8.4, 2.8);
    ctx.lineTo(8.4, 6);
    ctx.lineTo(-6.8, 6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = hexToRgba(meta.dark, 0.55);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-5.6, 3);
    ctx.lineTo(7.2, 3);
    ctx.moveTo(1.6, -3.4);
    ctx.lineTo(1.6, -0.6);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-11, -3.2);
    ctx.lineTo(-8.6, -3.2);
    ctx.moveTo(-11.6, 1.2);
    ctx.lineTo(-9.6, 1.2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawPowerUpBadge(
  ctx: CanvasRenderingContext2D,
  type: PowerUpType,
  x: number,
  y: number,
  now: number,
  seed: number,
): void {
  const meta = POWER_UP_META[type];
  const tilt = Math.sin(now * 0.003 + seed * 1.3) * 0.08;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);

  // Soft drop shadow under the floating badge
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(1, 17, 12, 4.2, 0, 0, TAU);
  ctx.fill();

  // Badge body
  const gradient = ctx.createLinearGradient(-13, -14, 13, 13);
  gradient.addColorStop(0, meta.light);
  gradient.addColorStop(0.48, meta.color);
  gradient.addColorStop(1, meta.dark);
  ctx.fillStyle = gradient;
  rrPath(ctx, -13, -14, 26, 26, 7);
  ctx.fill();

  // Dark rim + bright white border for readability on any floor
  ctx.strokeStyle = 'rgba(5, 10, 22, 0.42)';
  ctx.lineWidth = 3.2;
  rrPath(ctx, -13, -14, 26, 26, 7);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
  ctx.lineWidth = 1.6;
  rrPath(ctx, -13, -14, 26, 26, 7);
  ctx.stroke();

  // Glossy top highlight
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(-9, -10.6);
  ctx.lineTo(8, -10.6);
  ctx.stroke();

  drawPowerUpIcon(ctx, type, meta);
  ctx.restore();
}

function drawPowerUps(ctx: CanvasRenderingContext2D, state: GameSnapshot, now: number): void {
  for (const powerUp of state.powerUps) {
    const meta = POWER_UP_META[powerUp.type];
    const cx = coordX(powerUp.col);
    const cy = coordY(powerUp.row);
    const bob = Math.sin(now * 0.0046 + powerUp.id * 1.7) * 3.1;
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.006 + powerUp.id);

    // Soft colored glow on the tile
    const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, 25 + pulse * 5);
    glow.addColorStop(0, hexToRgba(meta.color, 0.42));
    glow.addColorStop(0.55, hexToRgba(meta.color, 0.16));
    glow.addColorStop(1, hexToRgba(meta.color, 0));
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, 30 + pulse * 5, 0, TAU);
    ctx.fill();

    // Ground shadow shrinks as the badge floats higher
    ctx.fillStyle = 'rgba(0,0,0,0.24)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 16, 10.5 - bob * 0.45, 4.1 - bob * 0.16, 0, 0, TAU);
    ctx.fill();

    drawPowerUpBadge(ctx, powerUp.type, cx, cy - 1 + bob, now, powerUp.id);

    // Orbiting sparkle dots
    for (let i = 0; i < 2; i++) {
      const angle = now * 0.0028 + i * Math.PI + powerUp.id;
      const sx = cx + Math.cos(angle) * 18;
      const sy = cy - 2 + bob + Math.sin(angle) * 8;
      const twinkle = 0.45 + 0.55 * Math.abs(Math.sin(now * 0.007 + i * 2 + powerUp.id));
      ctx.fillStyle = `rgba(255, 255, 255, ${twinkle * 0.8})`;
      fillCircle(ctx, sx, sy, 1.2 + twinkle * 0.9);
    }
  }
}

function drawExplosion(
  ctx: CanvasRenderingContext2D,
  state: GameSnapshot,
  explosionSeenAt: Map<number, number>,
  renderTime: number,
  now: number,
): void {
  const activeCells = new Set<string>();
  const entries: Array<{
    col: number;
    row: number;
    age: number;
    seed: number;
  }> = [];

  for (const explosion of state.explosions) {
    const seenAt = explosionSeenAt.get(explosion.id);
    const age = seenAt === undefined ? -1 : renderTime - seenAt;
    if (age < 0 || age >= EXPLOSION_DURATION_MS + 12) continue;
    activeCells.add(cellKey(explosion.col, explosion.row));
    entries.push({
      col: explosion.col,
      row: explosion.row,
      age,
      seed: explosion.col * 3.17 + explosion.row * 5.31 + explosion.id * 0.73,
    });
  }
  if (entries.length === 0) return;

  // Center / inner cells carry more flame mass than arm tips.
  const neighborCount = (col: number, row: number): number => {
    let count = 0;
    if (activeCells.has(cellKey(col - 1, row))) count++;
    if (activeCells.has(cellKey(col + 1, row))) count++;
    if (activeCells.has(cellKey(col, row - 1))) count++;
    if (activeCells.has(cellKey(col, row + 1))) count++;
    return count;
  };

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  for (const entry of entries) {
    const progress = clamp(entry.age / EXPLOSION_DURATION_MS, 0, 1);
    const alphaIn = smoothstep(0, 0.12, progress);
    const alphaOut = 1 - smoothstep(0.58, 1, progress);
    const alpha = alphaIn * alphaOut;
    if (alpha <= 0.01) continue;

    const neighbors = neighborCount(entry.col, entry.row);
    const scale =
      (0.62 + 0.38 * easeOutBack(clamp(progress / 0.28, 0, 1))) *
      (1 + 0.09 * Math.min(4, neighbors)) *
      (1 + 0.045 * Math.sin(now * 0.036 + entry.seed * 2.1));
    const cx = coordX(entry.col);
    const cy = coordY(entry.row);

    // 1. Wide outer glow
    const outerRadius = 35 * scale;
    const outer = ctx.createRadialGradient(cx, cy, 2, cx, cy, outerRadius);
    outer.addColorStop(0, `rgba(255, 92, 12, ${0.5 * alpha})`);
    outer.addColorStop(0.55, `rgba(255, 66, 6, ${0.25 * alpha})`);
    outer.addColorStop(1, 'rgba(255, 40, 0, 0)');
    ctx.fillStyle = outer;
    ctx.beginPath();
    ctx.arc(cx, cy, outerRadius, 0, TAU);
    ctx.fill();

    // 2. Flickering flame lobes
    const lobeCount = 6;
    for (let i = 0; i < lobeCount; i++) {
      const angle = (i / lobeCount) * TAU + entry.seed + now * 0.0022;
      const wobble = 0.78 + 0.3 * Math.sin(now * 0.021 + i * 1.9 + entry.seed * 3);
      const orbit = (9.5 + 2.6 * Math.cos(now * 0.017 + i * 2.3 + entry.seed)) * scale;
      const lx = cx + Math.cos(angle) * orbit;
      const ly = cy + Math.sin(angle) * orbit;
      const lobeR = (9.2 + 3.8 * wobble) * scale;
      const lobeGradient = ctx.createRadialGradient(lx, ly, 0, lx, ly, lobeR);
      lobeGradient.addColorStop(0, `rgba(255, 146, 22, ${0.48 * alpha})`);
      lobeGradient.addColorStop(0.65, `rgba(255, 86, 4, ${0.3 * alpha})`);
      lobeGradient.addColorStop(1, 'rgba(255, 60, 0, 0)');
      ctx.fillStyle = lobeGradient;
      ctx.beginPath();
      ctx.arc(lx, ly, lobeR, 0, TAU);
      ctx.fill();
    }

    // 3. Mid orange fireball
    const midR = 24 * scale;
    const mid = ctx.createRadialGradient(cx, cy, 1, cx, cy, midR);
    mid.addColorStop(0, `rgba(255, 205, 46, ${0.92 * alpha})`);
    mid.addColorStop(0.48, `rgba(255, 128, 12, ${0.7 * alpha})`);
    mid.addColorStop(1, 'rgba(255, 66, 0, 0)');
    ctx.fillStyle = mid;
    ctx.beginPath();
    ctx.arc(cx, cy, midR, 0, TAU);
    ctx.fill();

    // 4. White-hot core
    const coreR = (12.5 + Math.min(4, neighbors) * 1.1) * scale;
    const core = ctx.createRadialGradient(cx, cy - 1, 0, cx, cy, coreR);
    core.addColorStop(0, `rgba(255, 252, 226, ${alpha})`);
    core.addColorStop(0.42, `rgba(255, 226, 92, ${0.95 * alpha})`);
    core.addColorStop(1, 'rgba(255, 140, 10, 0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(cx, cy, coreR, 0, TAU);
    ctx.fill();

    // 5. Radiating embers
    ctx.strokeStyle = `rgba(255, 224, 126, ${0.55 * alpha})`;
    ctx.lineWidth = 1.5;
    ctx.lineCap = 'round';
    for (let i = 0; i < 5; i++) {
      const angle = i * 1.31 + entry.seed * 1.7 + now * 0.001;
      const inner = 21 * scale;
      const outerR = (27 + 4 * Math.sin(now * 0.03 + i * 2.1 + entry.seed)) * scale;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
      ctx.lineTo(cx + Math.cos(angle) * outerR, cy + Math.sin(angle) * outerR);
      ctx.stroke();
    }
  }

  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Bomber character drawing                                            */
/* ------------------------------------------------------------------ */

function drawBomber(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  colorId: PlayerColorId,
  dir: Direction,
  anim: PlayerAnim,
  isLocal: boolean,
  invulnerable: boolean,
  now: number,
): void {
  const color = PLAYER_COLOR_MAP[colorId];
  const move = anim.moveBlend;
  const bob = Math.abs(Math.sin(anim.walk)) * 1.8 * move;
  const stride = Math.sin(anim.walk) * 3.4 * move;
  const waddle = Math.sin(anim.walk) * 0.045 * move;

  // Ground shadow
  ctx.save();
  ctx.fillStyle = 'rgba(2, 6, 14, 0.34)';
  ctx.beginPath();
  ctx.ellipse(px, py + 14, 12.5 * (1 - bob * 0.03), 4.6, 0, 0, TAU);
  ctx.fill();
  if (isLocal) {
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(px, py + 14, 14, 5.2, 0, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.translate(px, py - bob);
  ctx.rotate(waddle);

  // Boots
  ctx.fillStyle = '#1a2335';
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(-5.2 + stride, 13.4, 4.4, 2.8, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(5.2 - stride, 13.4, 4.4, 2.8, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  fillEllipse(ctx, -6 + stride, 12.6, 1.8, 0.9);
  fillEllipse(ctx, 4.4 - stride, 12.6, 1.8, 0.9);

  // Tunic body
  const bodyGradient = ctx.createLinearGradient(0, -5, 0, 12);
  bodyGradient.addColorStop(0, color.light);
  bodyGradient.addColorStop(0.45, color.hex);
  bodyGradient.addColorStop(1, color.dark);
  ctx.fillStyle = bodyGradient;
  rrPath(ctx, -10, -4.5, 20, 15, 7);
  ctx.fill();
  ctx.strokeStyle = 'rgba(7, 12, 24, 0.4)';
  ctx.lineWidth = 1;
  rrPath(ctx, -10, -4.5, 20, 15, 7);
  ctx.stroke();

  // Belt
  ctx.fillStyle = 'rgba(9, 14, 27, 0.56)';
  rrPath(ctx, -9.5, 4.2, 19, 4.2, 1.6);
  ctx.fill();
  ctx.fillStyle = '#ffe39a';
  rrPath(ctx, -2.4, 4.8, 4.8, 3.4, 1.1);
  ctx.fill();
  ctx.fillStyle = 'rgba(80, 45, 5, 0.5)';
  ctx.fillRect(-0.5, 5.6, 1, 1.8);

  // Mitts
  ctx.fillStyle = color.dark;
  fillCircle(ctx, -11.2, 1.8, 3.2);
  fillCircle(ctx, 11.2, 1.8, 3.2);
  ctx.strokeStyle = 'rgba(7, 12, 24, 0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(-11.2, 1.8, 3.2, 0, TAU);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(11.2, 1.8, 3.2, 0, TAU);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.24)';
  fillCircle(ctx, -12, 0.7, 1);
  fillCircle(ctx, 10.4, 0.7, 1);

  // Head — shifted a touch toward the facing direction
  const lookX = dir === 'left' ? -1 : dir === 'right' ? 1 : 0;
  const lookY = dir === 'up' ? -1 : dir === 'down' ? 1 : 0;
  const hx = lookX * 1.1;
  const hy = -11.5 + lookY * 0.7;

  const faceGradient = ctx.createRadialGradient(hx - 3, hy - 4, 1, hx, hy, 12);
  faceGradient.addColorStop(0, '#fff1df');
  faceGradient.addColorStop(1, '#efba88');
  ctx.fillStyle = faceGradient;
  fillCircle(ctx, hx, hy, 11.2);
  ctx.strokeStyle = 'rgba(76, 38, 20, 0.38)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(hx, hy, 11.2, 0, TAU);
  ctx.stroke();

  // Rosy cheeks
  ctx.fillStyle = 'rgba(255, 104, 120, 0.32)';
  fillCircle(ctx, hx - 7.6, hy + 3.3, 2.2);
  fillCircle(ctx, hx + 7.6, hy + 3.3, 2.2);

  // Directional eyes
  const eyeY = hy - 0.8;
  for (const side of [-1, 1]) {
    const ex = hx + side * 4.3;
    ctx.fillStyle = '#ffffff';
    fillEllipse(ctx, ex, eyeY, 3.1, 3.7);
    const pupilX = ex + lookX * 1.25;
    const pupilY = eyeY + lookY * 1.15 + 0.2;
    ctx.fillStyle = '#192238';
    fillCircle(ctx, pupilX, pupilY, 1.65);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    fillCircle(ctx, pupilX - 0.55, pupilY - 0.58, 0.56);
  }

  // Smile
  ctx.strokeStyle = '#7a3b25';
  ctx.lineWidth = 1.3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(hx, hy + 4.1, 2.2, Math.PI * 0.16, Math.PI * 0.84);
  ctx.stroke();

  // Helmet cap (drawn after the face so the brim overlaps the brow)
  const helmetGradient = ctx.createLinearGradient(hx - 10, hy - 14, hx + 10, hy - 1);
  helmetGradient.addColorStop(0, color.light);
  helmetGradient.addColorStop(0.55, color.hex);
  helmetGradient.addColorStop(1, color.dark);
  ctx.fillStyle = helmetGradient;
  ctx.beginPath();
  ctx.arc(hx, hy, 12.4, Math.PI, Math.PI * 2);
  ctx.quadraticCurveTo(hx, hy - 6.3, hx - 12.4, hy);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(7, 12, 24, 0.42)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Ear flaps
  for (const side of [-1, 1]) {
    const ex = hx + side * 11.2;
    const ey = hy + 0.6;
    ctx.fillStyle = color.dark;
    fillCircle(ctx, ex, ey, 3.1);
    ctx.strokeStyle = 'rgba(7, 12, 24, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(ex, ey, 3.1, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    fillCircle(ctx, ex - 0.7, ey - 0.8, 0.85);
  }

  // Glossy helmet highlight
  ctx.strokeStyle = 'rgba(255,255,255,0.48)';
  ctx.lineWidth = 2.1;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(hx, hy, 8.5, Math.PI * 1.1, Math.PI * 1.42);
  ctx.stroke();

  // Little rivet on the helmet crown
  ctx.fillStyle = 'rgba(255,255,255,0.36)';
  fillCircle(ctx, hx, hy - 9.2, 1.5);

  ctx.restore();

  // Spawn shield
  if (invulnerable) {
    const shimmer = 0.62 + 0.28 * Math.sin(now * 0.018);
    ctx.save();
    ctx.translate(px, py);
    const shieldGradient = ctx.createRadialGradient(0, 0, 7, 0, 0, 25);
    shieldGradient.addColorStop(0, 'rgba(120, 225, 255, 0)');
    shieldGradient.addColorStop(0.78, 'rgba(120, 225, 255, 0.1)');
    shieldGradient.addColorStop(1, 'rgba(120, 225, 255, 0.32)');
    ctx.fillStyle = shieldGradient;
    ctx.beginPath();
    ctx.ellipse(0, 0, 19.5, 23, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = `rgba(140, 232, 255, ${shimmer})`;
    ctx.lineWidth = 1.7;
    ctx.setLineDash([6, 5]);
    ctx.lineDashOffset = -now * 0.025;
    ctx.beginPath();
    ctx.ellipse(0, 0, 19.5, 23, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }
}

function drawNameTags(
  ctx: CanvasRenderingContext2D,
  players: RenderPlayer[],
  localPlayerId: string | null,
  now: number,
): void {
  ctx.save();
  ctx.font = '700 11px "Avenir Next", "Segoe UI", system-ui, sans-serif';
  ctx.textBaseline = 'middle';

  players.forEach((entry, index) => {
    const { player, px, py } = entry;
    const color = PLAYER_COLOR_MAP[player.colorId];
    const isLocal = player.id === localPlayerId;
    const label = `${player.nickname}${isLocal ? ' · YOU' : ''}`;
    const textWidth = ctx.measureText(label).width;
    const width = textWidth + 25;
    const height = 18;
    const float = Math.sin(now * 0.0032 + index * 1.7) * 1.3;
    const centerX = clamp(px, BOARD_PAD + width / 2 + 2, CANVAS_W - BOARD_PAD - width / 2 - 2);
    const centerY = py - 35 + float;

    ctx.fillStyle = 'rgba(7, 12, 24, 0.82)';
    rrPath(ctx, centerX - width / 2, centerY - height / 2, width, height, 9);
    ctx.fill();
    ctx.strokeStyle = isLocal ? color.light : 'rgba(255,255,255,0.2)';
    ctx.lineWidth = isLocal ? 1.5 : 1;
    rrPath(ctx, centerX - width / 2, centerY - height / 2, width, height, 9);
    ctx.stroke();

    ctx.fillStyle = color.hex;
    fillCircle(ctx, centerX - width / 2 + 9, centerY, 2.7);

    ctx.textAlign = 'left';
    ctx.fillStyle = isLocal ? '#ffffff' : '#e8eefb';
    ctx.fillText(label, centerX - width / 2 + 15.5, centerY + 0.6);
  });

  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Bomb drawing                                                        */
/* ------------------------------------------------------------------ */

function drawBomb(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  bomb: InterpolatedBomb,
  now: number,
): void {
  const fuseRatio = clamp(bomb.fuseMs / BOMB_FUSE_MS, 0, 1);
  const urgency = 1 - fuseRatio;
  const pulseSpeed = 0.012 + urgency * 0.036;
  const pulse =
    Math.sin(now * pulseSpeed + bomb.id * 1.3) * 0.055 +
    Math.sin(now * 0.024 + bomb.id) * urgency * 0.03;
  const scale = 1 + pulse;

  // Ground shadow
  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
  ctx.beginPath();
  ctx.ellipse(px, py + 13.5, 13.2 * scale, 4.8 * scale, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  // Motion streaks for kicked bombs
  if (bomb.slidingDir) {
    const delta = DIRECTION_DELTAS[bomb.slidingDir];
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const offset = (i - 1) * 7;
      ctx.lineWidth = i === 1 ? 2.2 : 1.4;
      const bx = px - delta.dx * (16 + i * 4) + (delta.dy !== 0 ? offset : 0);
      const by = py - delta.dy * (16 + i * 4) + (delta.dx !== 0 ? offset : 0);
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx - delta.dx * 9, by - delta.dy * 9);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.save();
  ctx.translate(px, py - 0.5);
  ctx.scale(scale, scale);

  // Red-hot pre-explosion glow
  if (urgency > 0.45) {
    const intensity = (urgency - 0.45) / 0.55;
    const glowAlpha = intensity * (0.32 + 0.22 * Math.abs(Math.sin(now * 0.045 + bomb.id)));
    const glow = ctx.createRadialGradient(0, 0, 5, 0, 0, 30);
    glow.addColorStop(0, `rgba(255, 96, 34, ${glowAlpha})`);
    glow.addColorStop(1, 'rgba(255, 60, 0, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 30, 0, TAU);
    ctx.fill();
  }

  // Sphere
  const body = ctx.createRadialGradient(-5.2, -5.8, 1.5, 0, 1, 15);
  body.addColorStop(0, '#8397be');
  body.addColorStop(0.28, '#3f4d71');
  body.addColorStop(0.68, '#1b233e');
  body.addColorStop(1, '#090d1c');
  ctx.fillStyle = body;
  fillCircle(ctx, 0, 0.6, 14);

  // Faint warm bounce light near the bottom
  const bounce = ctx.createRadialGradient(2.5, 9.5, 0.5, 2.5, 9.5, 8.5);
  bounce.addColorStop(0, `rgba(255, 122, 58, ${0.16 + urgency * 0.28})`);
  bounce.addColorStop(1, 'rgba(255, 122, 58, 0)');
  ctx.fillStyle = bounce;
  fillCircle(ctx, 2.5, 9.5, 8.5);

  // Rim light
  ctx.strokeStyle = 'rgba(170, 196, 246, 0.24)';
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  ctx.arc(0, 0.6, 13.6, 0, TAU);
  ctx.stroke();

  // Specular highlights
  ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
  ctx.beginPath();
  ctx.ellipse(-5.2, -4.8, 3.5, 2.05, -0.55, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  fillCircle(ctx, -7.4, -1.7, 1.15);

  // Cap
  ctx.fillStyle = '#29344f';
  rrPath(ctx, -5, -15.7, 10, 5.5, 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1;
  rrPath(ctx, -5, -15.7, 10, 5.5, 2);
  ctx.stroke();
  ctx.fillStyle = '#566a8e';
  ctx.beginPath();
  ctx.ellipse(0, -15.3, 4.1, 1.7, 0, 0, TAU);
  ctx.fill();

  // Fuse
  ctx.strokeStyle = '#d8b387';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0.6, -16.2);
  ctx.quadraticCurveTo(2.4, -21, 5.5, -21.2);
  ctx.stroke();

  // Sparking fuse tip
  const flicker = 0.75 + 0.35 * Math.sin(now * 0.041 + bomb.id * 3.1);
  const sx = 5.8;
  const sy = -21.4;
  const sparkGlow = ctx.createRadialGradient(sx, sy, 0, sx, sy, 8.5 * flicker);
  sparkGlow.addColorStop(0, 'rgba(255, 252, 210, 0.96)');
  sparkGlow.addColorStop(0.35, 'rgba(255, 190, 62, 0.78)');
  sparkGlow.addColorStop(1, 'rgba(255, 100, 0, 0)');
  ctx.fillStyle = sparkGlow;
  ctx.beginPath();
  ctx.arc(sx, sy, 9 * flicker, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 234, 150, 0.9)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 4; i++) {
    const angle = i * (Math.PI / 2) + now * 0.012 + bomb.id;
    ctx.beginPath();
    ctx.moveTo(sx + Math.cos(angle) * 3, sy + Math.sin(angle) * 3);
    ctx.lineTo(sx + Math.cos(angle) * (4.8 + flicker * 1.6), sy + Math.sin(angle) * (4.8 + flicker * 1.6));
    ctx.stroke();
  }
  ctx.fillStyle = '#fff8d2';
  fillCircle(ctx, sx, sy, 1.7 + 0.4 * flicker);

  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

interface GameCanvasProps {
  state: GameSnapshot | null;
  localPlayerId: string | null;
}

export function GameCanvas({ state, localPlayerId }: GameCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const localIdRef = useRef<string | null>(localPlayerId);
  localIdRef.current = localPlayerId;

  const snapshotsRef = useRef<BufferedSnapshot[]>([]);
  const seenExplosionsRef = useRef<Set<number>>(new Set());
  const explosionSeenAtRef = useRef<Map<number, number>>(new Map());
  const popupsRef = useRef<Popup[]>([]);
  const particlesRef = useRef<Particle[]>([]);
  const scorchRef = useRef<Map<string, Scorch>>(new Map());
  const fallingRef = useRef<Map<string, FallingBlock>>(new Map());
  const shakeRef = useRef(0);
  const playerAnimRef = useRef<Map<string, PlayerAnim>>(new Map());
  const resetMatchRef = useRef<number | null>(null);

  const spawnParticles = (
    x: number,
    y: number,
    count: number,
    kind: ParticleKind,
    colors: string[],
    speedMin: number,
    speedMax: number,
    lifeMin: number,
    lifeMax: number,
    sizeMin: number,
    sizeMax: number,
    gravity: number,
  ): void => {
    const particles = particlesRef.current;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * TAU;
      const speed = lerp(speedMin, speedMax, Math.random());
      const life = lerp(lifeMin, lifeMax, Math.random());
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (kind === 'dust' ? 0.4 : 0),
        life,
        maxLife: life,
        size: lerp(sizeMin, sizeMax, Math.random()),
        color: colors[Math.floor(Math.random() * colors.length)],
        kind,
        rot: Math.random() * TAU,
        vr: (Math.random() - 0.5) * 11,
        gravity,
      });
    }
    if (particles.length > 240) particles.splice(0, particles.length - 240);
  };

  /* ---------------------------------------------------------------- */
  /* Process authoritative snapshots into the interpolation buffer    */
  /* and trigger one-shot effects (sound, shake, particles, popups).  */
  /* ---------------------------------------------------------------- */
  useEffect(() => {
    if (!state) return;
    const now = performance.now();

    if (resetMatchRef.current !== state.matchId) {
      resetMatchRef.current = state.matchId;
      snapshotsRef.current = [];
      seenExplosionsRef.current = new Set();
      explosionSeenAtRef.current = new Map();
      popupsRef.current = [];
      particlesRef.current = [];
      scorchRef.current = new Map();
      fallingRef.current = new Map();
      shakeRef.current = 0;
      playerAnimRef.current = new Map();
      // Seed explosions already alive on the very first snapshot so late
      // initialization can never produce a burst of delayed sound effects.
      for (const explosion of state.explosions) {
        seenExplosionsRef.current.add(explosion.id);
        explosionSeenAtRef.current.set(explosion.id, now - 2_000);
      }
    }

    const buffer = snapshotsRef.current;
    buffer.push({ state, receivedAt: now });
    if (buffer.length > 12) buffer.shift();

    // New explosions -> screenshake + deep rumble.
    let newExplosionCount = 0;
    for (const explosion of state.explosions) {
      if (!seenExplosionsRef.current.has(explosion.id)) {
        seenExplosionsRef.current.add(explosion.id);
        explosionSeenAtRef.current.set(explosion.id, now);
        newExplosionCount++;
      }
    }
    if (newExplosionCount > 0) {
      const strength = 3.6 + Math.min(8.5, newExplosionCount * 0.72);
      shakeRef.current = Math.min(13.5, Math.max(shakeRef.current, strength));
      sound.explosion(0.68 + Math.min(0.6, newExplosionCount * 0.08));
    }

    // Ephemeral server events.
    for (const event of state.events) {
      switch (event.type) {
        case 'bomb_placed':
          sound.bombDrop(event.playerId === localIdRef.current);
          break;
        case 'kick':
          if (event.playerId === localIdRef.current) sound.kick();
          break;
        case 'pickup': {
          const meta = POWER_UP_META[event.powerUp];
          const player = state.players.find((candidate) => candidate.id === event.playerId);
          const x = player?.x ?? 0;
          const y = player?.y ?? 0;
          popupsRef.current.push({ text: meta.label, color: meta.light, x, y, start: now });
          spawnParticles(
            x,
            y,
            8,
            'spark',
            [meta.light, meta.color, '#ffffff'],
            0.6,
            2.3,
            0.3,
            0.58,
            1.6,
            3.4,
            1.6,
          );
          if (event.playerId === localIdRef.current) sound.powerUp();
          break;
        }
        case 'crate_destroyed': {
          const cellX = event.col;
          const cellY = event.row;
          scorchRef.current.set(cellKey(event.col, event.row), {
            col: event.col,
            row: event.row,
            seed: Math.floor(Math.random() * 100000),
          });
          spawnParticles(
            cellX,
            cellY,
            10,
            'wood',
            ['#e0a15f', '#bd7a3d', '#8d5629', '#f1c084'],
            1.4,
            3.9,
            0.55,
            0.92,
            2.4,
            4.8,
            9.5,
          );
          spawnParticles(
            cellX,
            cellY,
            4,
            'dust',
            ['#e2d2bd', '#b9a48f', '#8c7a68'],
            0.5,
            1.6,
            0.35,
            0.55,
            2.6,
            4.5,
            1.2,
          );
          break;
        }
        case 'eliminated': {
          const player = state.players.find((candidate) => candidate.id === event.playerId);
          const color = PLAYER_COLOR_MAP[player?.colorId ?? 'coral'];
          spawnParticles(
            player?.x ?? 0,
            player?.y ?? 0,
            16,
            'puff',
            [color.hex, color.light, color.dark, '#ffffff', '#ffd166'],
            0.8,
            3.4,
            0.45,
            0.78,
            2.6,
            5.6,
            1.9,
          );
          shakeRef.current = Math.min(13.5, shakeRef.current + 2.4);
          sound.elimination();
          break;
        }
        case 'block_fall': {
          fallingRef.current.set(cellKey(event.col, event.row), {
            col: event.col,
            row: event.row,
            start: now,
          });
          spawnParticles(
            event.col,
            event.row + 0.15,
            12,
            'dust',
            ['#d6dee8', '#a8b5c6', '#7f8da3', '#eef2f7'],
            0.9,
            3.1,
            0.4,
            0.68,
            2.8,
            5.6,
            1.4,
          );
          shakeRef.current = Math.min(13.5, shakeRef.current + 3.2);
          sound.blockFall();
          break;
        }
      }
    }
  }, [state]);

  /* ---------------------------------------------------------------- */
  /* 60 FPS render loop                                               */
  /* ---------------------------------------------------------------- */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(CANVAS_W * dpr);
    canvas.height = Math.round(CANVAS_H * dpr);
    const sprites = getTileSprites();

    let rafId = 0;
    let lastFrame = performance.now();

    const getInterpolation = (now: number): InterpolationResult | null => {
      const snapshots = snapshotsRef.current;
      if (snapshots.length === 0) return null;
      const renderTime = now - INTERP_DELAY_MS;

      if (snapshots.length === 1 || renderTime <= snapshots[0].receivedAt) {
        return {
          prev: snapshots[0].state,
          next: snapshots[0].state,
          alpha: 0,
          state: snapshots[0].state,
          renderTime,
        };
      }

      const last = snapshots[snapshots.length - 1];
      if (renderTime >= last.receivedAt) {
        return { prev: last.state, next: last.state, alpha: 0, state: last.state, renderTime };
      }

      for (let i = snapshots.length - 2; i >= 0; i--) {
        const a = snapshots[i];
        const b = snapshots[i + 1];
        if (renderTime >= a.receivedAt && renderTime <= b.receivedAt) {
          const span = Math.max(1, b.receivedAt - a.receivedAt);
          const alpha = clamp((renderTime - a.receivedAt) / span, 0, 1);
          return { prev: a.state, next: b.state, alpha, state: b.state, renderTime };
        }
      }

      return { prev: last.state, next: last.state, alpha: 0, state: last.state, renderTime };
    };

    const drawBackdrop = (ctx: CanvasRenderingContext2D): void => {
      const bg = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H);
      bg.addColorStop(0, '#0d172c');
      bg.addColorStop(0.55, '#080f1f');
      bg.addColorStop(1, '#060b16');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      // Soft spotlight behind the board
      const spotlight = ctx.createRadialGradient(
        CANVAS_W / 2,
        CANVAS_H * 0.42,
        40,
        CANVAS_W / 2,
        CANVAS_H / 2,
        CANVAS_W * 0.62,
      );
      spotlight.addColorStop(0, 'rgba(84, 128, 214, 0.16)');
      spotlight.addColorStop(1, 'rgba(84, 128, 214, 0)');
      ctx.fillStyle = spotlight;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      // Board frame
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      rrPath(ctx, BOARD_PAD - 4, BOARD_PAD - 3, GRID_WIDTH * TILE_SIZE + 8, GRID_HEIGHT * TILE_SIZE + 8, 10);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.lineWidth = 1.5;
      rrPath(ctx, BOARD_PAD - 3, BOARD_PAD - 3, GRID_WIDTH * TILE_SIZE + 6, GRID_HEIGHT * TILE_SIZE + 6, 9);
      ctx.stroke();
    };

    const drawScorchMarks = (
      ctx: CanvasRenderingContext2D,
      state: GameSnapshot,
    ): void => {
      for (const scorch of scorchRef.current.values()) {
        const tile = state.tiles[tileIndex(scorch.col, scorch.row)];
        if (tile === TILE_INDESTRUCTIBLE) continue;
        const cx = coordX(scorch.col);
        const cy = coordY(scorch.row);
        const rng = mulberry32(scorch.seed + 1);
        ctx.save();
        const scorchGradient = ctx.createRadialGradient(cx, cy, 1, cx, cy, 20);
        scorchGradient.addColorStop(0, 'rgba(8, 10, 18, 0.36)');
        scorchGradient.addColorStop(0.6, 'rgba(8, 10, 18, 0.2)');
        scorchGradient.addColorStop(1, 'rgba(8, 10, 18, 0)');
        ctx.fillStyle = scorchGradient;
        ctx.beginPath();
        ctx.ellipse(cx, cy + 1, 20, 15.5, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(6, 8, 14, 0.26)';
        for (let i = 0; i < 7; i++) {
          const angle = rng() * TAU;
          const distance = 8 + rng() * 11;
          fillCircle(ctx, cx + Math.cos(angle) * distance, cy + Math.sin(angle) * distance * 0.8, 0.9 + rng() * 1.7);
        }
        ctx.restore();
      }
    };

    const drawTiles = (
      ctx: CanvasRenderingContext2D,
      state: GameSnapshot,
      now: number,
    ): void => {
      for (const [key, block] of Array.from(fallingRef.current.entries())) {
        if (now - block.start > 700) fallingRef.current.delete(key);
      }

      for (let row = 0; row < GRID_HEIGHT; row++) {
        for (let col = 0; col < GRID_WIDTH; col++) {
          const tile: TileValue = state.tiles[tileIndex(col, row)];
          if (tile === TILE_EMPTY) continue;
          const x = BOARD_PAD + col * TILE_SIZE;
          const y = BOARD_PAD + row * TILE_SIZE;
          const isWall = tile === TILE_INDESTRUCTIBLE;
          const key = cellKey(col, row);
          const falling = isWall ? fallingRef.current.get(key) : undefined;

          if (falling) {
            const age = now - falling.start;
            if (age < FALL_ANIMATION_MS) {
              const t = clamp(age / FALL_ANIMATION_MS, 0, 1);
              const eased = easeOutCubic(t);
              const offsetY = -(1 - eased) * 88;
              const squash = t > 0.82 ? 1 + 0.06 * Math.sin(((t - 0.82) / 0.18) * Math.PI) : 1;

              // Target shadow grows as the block drops
              ctx.fillStyle = `rgba(0, 0, 0, ${0.32 * eased})`;
              rrPath(ctx, x + 4, y + 6, TILE_SIZE - 7, TILE_SIZE - 6, 5);
              ctx.fill();

              ctx.save();
              ctx.globalAlpha = 0.25 + 0.75 * eased;
              ctx.translate(x + TILE_SIZE / 2, y + offsetY + TILE_SIZE / 2);
              ctx.scale(squash, 1 / squash);
              ctx.drawImage(sprites.wall, -TILE_SIZE / 2, -TILE_SIZE / 2, TILE_SIZE, TILE_SIZE);
              ctx.restore();
              continue;
            }
            fallingRef.current.delete(key);
          }

          // Drop shadow
          ctx.fillStyle = 'rgba(3, 7, 15, 0.3)';
          rrPath(ctx, x + 3.6, y + 5.6, TILE_SIZE - 5, TILE_SIZE - 5, 5);
          ctx.fill();

          ctx.drawImage(isWall ? sprites.wall : sprites.crate, x, y, TILE_SIZE, TILE_SIZE);
        }
      }
    };

    const interpolatePlayers = (
      prev: GameSnapshot,
      next: GameSnapshot,
      alpha: number,
    ): InterpolatedPlayer[] => {
      const prevPlayers = new Map(prev.players.map((player) => [player.id, player]));
      return next.players.map((player) => {
        const before = prevPlayers.get(player.id) ?? player;
        return {
          ...player,
          ix: lerp(before.x, player.x, alpha),
          iy: lerp(before.y, player.y, alpha),
        };
      });
    };

    const interpolateBombs = (
      prev: GameSnapshot,
      next: GameSnapshot,
      alpha: number,
    ): InterpolatedBomb[] => {
      const prevBombs = new Map(prev.bombs.map((bomb) => [bomb.id, bomb]));
      const nextIds = new Set(next.bombs.map((bomb) => bomb.id));
      const result: InterpolatedBomb[] = [];

      for (const bomb of next.bombs) {
        const before = prevBombs.get(bomb.id);
        result.push({
          ...bomb,
          ix: before ? lerp(before.x, bomb.x, alpha) : bomb.x,
          iy: before ? lerp(before.y, bomb.y, alpha) : bomb.y,
        });
      }
      // Keep bombs that vanish in `next` visible until the end of the
      // interpolation window so there is no gap before the explosion appears.
      for (const bomb of prev.bombs) {
        if (nextIds.has(bomb.id)) continue;
        result.push({ ...bomb, ix: bomb.x, iy: bomb.y });
      }
      return result;
    };

    const drawFrame = (now: number, dt: number): void => {
      const ctx = context;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      drawBackdrop(ctx);

      const interp = getInterpolation(now);
      if (!interp) return;
      const { prev, next, alpha, state, renderTime } = interp;
      const localId = localIdRef.current;

      // Decay screenshake
      shakeRef.current = Math.max(0, shakeRef.current * Math.exp(-dt * 8.5));
      const shake = shakeRef.current > 0.05 ? shakeRef.current : 0;
      const shakeX = shake > 0 ? (Math.random() * 2 - 1) * shake : 0;
      const shakeY = shake > 0 ? (Math.random() * 2 - 1) * shake : 0;

      ctx.save();
      ctx.translate(shakeX, shakeY);

      // 1. Checkerboard grass / stone floor
      for (let row = 0; row < GRID_HEIGHT; row++) {
        for (let col = 0; col < GRID_WIDTH; col++) {
          const isGrass = (col + row) % 2 === 0;
          const variant = (col * 7 + row * 13 + (col ^ row)) & 1;
          const sprite = isGrass ? sprites.floorGrass[variant] : sprites.floorStone[variant];
          ctx.drawImage(sprite, BOARD_PAD + col * TILE_SIZE, BOARD_PAD + row * TILE_SIZE, TILE_SIZE, TILE_SIZE);
        }
      }

      // 2. Scorch decals from broken crates
      drawScorchMarks(ctx, state);

      // 3. Solid steel walls & wooden crates (top-to-bottom so shadows layer well)
      drawTiles(ctx, state, now);

      // 4. Floating power-up badges
      drawPowerUps(ctx, state, now);

      // 5. Bombs (interpolated, including sliding kicks)
      const bombs = interpolateBombs(prev, next, alpha).sort((a, b) => a.iy - b.iy);
      for (const bomb of bombs) {
        drawBomb(ctx, coordX(bomb.ix), coordY(bomb.iy), bomb, now);
      }

      // 6. Players + walk animation state
      const players = interpolatePlayers(prev, next, alpha);
      const renderPlayers: RenderPlayer[] = [];
      const animMap = playerAnimRef.current;

      for (const player of players) {
        if (!player.alive) {
          animMap.delete(player.id);
          continue;
        }
        const px = coordX(player.ix);
        const py = coordY(player.iy);
        let anim = animMap.get(player.id);
        if (!anim) {
          anim = { lastX: px, lastY: py, walk: 0, moveBlend: 0 };
          animMap.set(player.id, anim);
        }
        const moved = Math.hypot(px - anim.lastX, py - anim.lastY);
        if (moved > 0.04 && moved < 20) {
          anim.walk += moved * 0.22;
          anim.moveBlend = Math.min(1, anim.moveBlend + dt * 14);
        } else {
          anim.moveBlend = Math.max(0, anim.moveBlend - dt * 10);
        }
        anim.lastX = px;
        anim.lastY = py;
        renderPlayers.push({ player, px, py, anim });
      }

      renderPlayers.sort((a, b) => a.py - b.py);
      for (const entry of renderPlayers) {
        drawBomber(
          ctx,
          entry.px,
          entry.py,
          entry.player.colorId,
          entry.player.dir,
          entry.anim,
          entry.player.id === localId,
          entry.player.invulnerable,
          now,
        );
      }

      // 7. Multi-layered additive explosions
      drawExplosion(ctx, state, explosionSeenAtRef.current, renderTime, now);

      // 8. Floating name tags (kept readable above flames)
      drawNameTags(ctx, renderPlayers, localId, now);

      // 9. Particles (crate chips, dust, elimination puffs, pickup sparks)
      const particles = particlesRef.current;
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= dt;
        if (p.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        p.vy += p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
      }

      for (const p of particles) {
        const lifeRatio = clamp(p.life / p.maxLife, 0, 1);
        const px = coordX(p.x);
        const py = coordY(p.y);
        if (p.kind === 'wood') {
          ctx.save();
          ctx.globalAlpha = Math.min(1, lifeRatio * 1.8);
          ctx.translate(px, py);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          rrPath(ctx, -p.size / 2, -p.size / 4, p.size, p.size * 0.55, 1.2);
          ctx.fill();
          ctx.fillStyle = 'rgba(60, 28, 8, 0.35)';
          ctx.fillRect(-p.size / 2 + 0.7, p.size * 0.12, p.size - 1.4, 0.75);
          ctx.restore();
        } else if (p.kind === 'dust') {
          ctx.save();
          ctx.globalAlpha = lifeRatio * 0.52;
          ctx.fillStyle = p.color;
          fillCircle(ctx, px, py, p.size * (1.45 - lifeRatio * 0.45));
          ctx.restore();
        } else if (p.kind === 'puff') {
          ctx.save();
          ctx.globalAlpha = lifeRatio * 0.86;
          ctx.fillStyle = p.color;
          fillCircle(ctx, px, py, p.size * (1.2 - lifeRatio * 0.35));
          ctx.restore();
        } else {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = lifeRatio;
          ctx.fillStyle = p.color;
          fillCircle(ctx, px, py, p.size * (0.6 + lifeRatio * 0.6));
          ctx.restore();
        }
      }

      // 10. Floating "+1 FIRE / +1 BOMB" pickup popups
      const popups = popupsRef.current;
      for (let i = popups.length - 1; i >= 0; i--) {
        if (now - popups[i].start > 1200) popups.splice(i, 1);
      }
      for (const popup of popups) {
        const t = clamp((now - popup.start) / 1200, 0, 1);
        const alphaOut = t < 0.66 ? 1 : 1 - (t - 0.66) / 0.34;
        const rise = easeOutCubic(Math.min(1, t / 0.9)) * 34;
        const scale = 0.82 + 0.22 * easeOutBack(Math.min(1, t / 0.2));
        const px = coordX(popup.x);
        const py = coordY(popup.y) - 30 - rise;
        ctx.save();
        ctx.globalAlpha = clamp(alphaOut, 0, 1);
        ctx.translate(px, py);
        ctx.scale(scale, scale);
        ctx.font = '900 15px "Arial Black", "Avenir Next", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(5, 9, 18, 0.92)';
        ctx.lineWidth = 4.6;
        ctx.strokeText(popup.text, 0, 0);
        ctx.fillStyle = popup.color;
        ctx.fillText(popup.text, 0, 0);
        ctx.restore();
      }

      ctx.restore();

      // Sudden death edge warning vignette
      if (state.suddenDeath) {
        const pulse = 0.5 + 0.5 * Math.sin(now * 0.006);
        const vignette = ctx.createRadialGradient(
          CANVAS_W / 2,
          CANVAS_H / 2,
          CANVAS_H * 0.3,
          CANVAS_W / 2,
          CANVAS_H / 2,
          CANVAS_W * 0.68,
        );
        vignette.addColorStop(0, 'rgba(255, 40, 60, 0)');
        vignette.addColorStop(1, `rgba(255, 40, 60, ${0.09 + 0.06 * pulse})`);
        ctx.fillStyle = vignette;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      }
    };

    const frame = (now: number): void => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
      lastFrame = now;
      drawFrame(now, dt);
      rafId = window.requestAnimationFrame(frame);
    };
    rafId = window.requestAnimationFrame(frame);

    return () => {
      window.cancelAnimationFrame(rafId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="game-canvas"
      role="img"
      aria-label="Bomberman arena — use WASD or arrow keys to move and Space to drop bombs"
    />
  );
}
