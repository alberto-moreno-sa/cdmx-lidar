/**
 * wire/wireframe.ts — Buildings and ground as line segments.
 *
 * The city as its edges, not its surfaces: each footprint ring becomes its
 * base ring, its roof ring and one vertical per vertex, which is three
 * segments a vertex and nothing else. A whole tile is one `LineSegments` draw
 * call, and the entire corridor stays well under a million vertices.
 *
 * Pure functions over typed arrays — no three.js import — so they run under
 * Node for tests and could move to a worker without change.
 */
import type { Building, ParsedTile } from "./tileLoader";

export interface WireBuffers {
  /** [x,y,z] per vertex, two vertices per segment */
  positions: Float32Array;
  /** [r,g,b] per vertex, unit floats */
  colors: Float32Array;
  segments: number;
}

export type Rgb = [number, number, number];

export const hexToRgb = (hex: string): Rgb => {
  const n = parseInt(hex.replace("#", ""), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

/** Site accent; the roof of the tallest tower reaches it fully. */
export const WIRE_ACCENT: Rgb = hexToRgb("#66d9ed");
/** Where a one-storey roof sits: accent sunk most of the way into the page. */
export const WIRE_DIM: Rgb = hexToRgb("#1f5d6b");
/** Base rings and ground: barely there, so the skyline reads above them. */
export const WIRE_GROUND: Rgb = hexToRgb("#0d2a31");

const lerp = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

class WireWriter {
  readonly positions: Float32Array;
  readonly colors: Float32Array;
  private i = 0;

  constructor(segments: number) {
    this.positions = new Float32Array(segments * 6);
    this.colors = new Float32Array(segments * 6);
  }

  segment(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    c: Rgb,
  ): void {
    const p = this.positions;
    const k = this.colors;
    const i = this.i;
    p[i] = x0;
    p[i + 1] = y0;
    p[i + 2] = z0;
    p[i + 3] = x1;
    p[i + 4] = y1;
    p[i + 5] = z1;
    k[i] = c[0];
    k[i + 1] = c[1];
    k[i + 2] = c[2];
    k[i + 3] = c[0];
    k[i + 4] = c[1];
    k[i + 5] = c[2];
    this.i += 6;
  }
}

/**
 * Edges of every building in the tile, in tile-local metres with Z up.
 *
 * Colour follows measured height — the value this project recovers — on a
 * 0.45 exponent, since the distribution is skewed: median 12 m against a
 * 240 m maximum. A building `skip` picks is left out: one drawn elsewhere
 * in more than its box (castle.ts).
 */
export function buildingEdges(
  tile: ParsedTile,
  groundRef: number,
  maxHeight: number,
  skip: (b: Building) => boolean = () => false,
): WireBuffers {
  const buildings = tile.buildings.filter((b) => !skip(b));
  let segments = 0;
  for (const b of buildings) segments += b.n * 3;
  const w = new WireWriter(segments);

  for (const b of buildings) {
    const base = b.b - groundRef;
    const top = base + b.h;
    const t = Math.pow(Math.min(1, b.h / maxHeight), 0.45);
    const edge = lerp(WIRE_DIM, WIRE_ACCENT, 0.3 + 0.7 * t);
    const n = b.n;
    // Base ring first, then verticals, then the roof ring, so a consumer can
    // address each class of edge by offset.
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      w.segment(
        b.ring[i * 2],
        b.ring[i * 2 + 1],
        base,
        b.ring[j * 2],
        b.ring[j * 2 + 1],
        base,
        WIRE_GROUND,
      );
    }
    for (let i = 0; i < n; i++) {
      const x = b.ring[i * 2];
      const y = b.ring[i * 2 + 1];
      w.segment(x, y, base, x, y, top, edge);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      w.segment(
        b.ring[i * 2],
        b.ring[i * 2 + 1],
        top,
        b.ring[j * 2],
        b.ring[j * 2 + 1],
        top,
        edge,
      );
    }
  }

  return { positions: w.positions, colors: w.colors, segments };
}

/** Points along a ground segment at which it is asked whether it crosses something drawn. */
const CROSSINGS = [0, 0.25, 0.5, 0.75, 1];

/**
 * The LiDAR ground as a sparse wire grid: every `stride`-th post, rows and
 * columns. At stride 12 a tile is 14×14 posts and ~360 segments. A segment
 * that crosses what `inside` marks, in projected metres, is left out: at 36 m
 * a step it would cut straight through a building drawn in detail there.
 */
export function terrainWire(
  tile: ParsedTile,
  groundRef: number,
  stride: number,
  inside: (x: number, y: number) => boolean = () => false,
): WireBuffers {
  const { gw, grid, heights } = tile;
  const posts = Math.floor((gw - 1) / stride) + 1;

  const at = (r: number, c: number): [number, number, number] => {
    const sr = Math.min(r * stride, gw - 1);
    const sc = Math.min(c * stride, gw - 1);
    return [sc * grid, -sr * grid, heights[sr * gw + sc] - groundRef];
  };
  const pairs: Array<[[number, number, number], [number, number, number]]> = [];
  for (let r = 0; r < posts; r++)
    for (let c = 0; c < posts - 1; c++) pairs.push([at(r, c), at(r, c + 1)]);
  for (let c = 0; c < posts; c++)
    for (let r = 0; r < posts - 1; r++) pairs.push([at(r, c), at(r + 1, c)]);

  const drawn = pairs.filter(
    ([a, b]) =>
      !CROSSINGS.some((k) =>
        inside(
          tile.x0 + a[0] + (b[0] - a[0]) * k,
          tile.y1 + a[1] + (b[1] - a[1]) * k,
        ),
      ),
  );
  const w = new WireWriter(drawn.length);
  for (const [a, b] of drawn)
    w.segment(a[0], a[1], a[2], b[0], b[1], b[2], WIRE_GROUND);
  return { positions: w.positions, colors: w.colors, segments: drawn.length };
}

/** The hill's mesh: every so many LiDAR posts, metres of reach, and its brightest line. */
const HILL_STRIDE = 3;
export const HILL_REACH = 250;
const HILL_TINT = lerp(WIRE_GROUND, WIRE_DIM, 0.65);
const PAGE: Rgb = hexToRgb("#05070a");

/**
 * The same ground four times finer round one place, fading into the page
 * with distance: the wooded hill the Castillo stands on, as the LiDAR saw
 * its trees. `inside` marks what is already drawn there and is left out.
 * Null when the tile is out of reach.
 */
export function hillWire(
  tile: ParsedTile,
  groundRef: number,
  centre: readonly [number, number],
  inside: (x: number, y: number) => boolean,
): WireBuffers | null {
  const { gw, grid, heights } = tile;
  // Most tiles are nowhere near: tell from the rectangle, before any post.
  const side = (gw - 1) * grid;
  const dx = Math.max(tile.x0 - centre[0], 0, centre[0] - tile.x0 - side);
  const dy = Math.max(centre[1] - tile.y1, 0, tile.y1 - side - centre[1]);
  if (Math.hypot(dx, dy) >= HILL_REACH) return null;

  const posts = Math.floor((gw - 1) / HILL_STRIDE) + 1;
  const point = (r: number, c: number) => {
    const sr = Math.min(r * HILL_STRIDE, gw - 1);
    const sc = Math.min(c * HILL_STRIDE, gw - 1);
    const x = sc * grid;
    const y = -sr * grid;
    const px = tile.x0 + x;
    const py = tile.y1 + y;
    const near = 1 - Math.hypot(px - centre[0], py - centre[1]) / HILL_REACH;
    return {
      x,
      y,
      z: heights[sr * gw + sc] - groundRef,
      near,
      out: near <= 0 || !inside(px, py),
    };
  };
  const mesh = Array.from({ length: posts * posts }, (_, i) =>
    point(Math.floor(i / posts), i % posts),
  );
  const positions: number[] = [];
  const colors: number[] = [];
  const join = (a: (typeof mesh)[number], b: (typeof mesh)[number]) => {
    if (!a.out || !b.out || (a.near <= 0 && b.near <= 0)) return;
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
    colors.push(...lerp(PAGE, HILL_TINT, Math.max(0, a.near)));
    colors.push(...lerp(PAGE, HILL_TINT, Math.max(0, b.near)));
  };
  for (let r = 0; r < posts; r++)
    for (let c = 0; c < posts; c++) {
      const here = mesh[r * posts + c];
      if (c + 1 < posts) join(here, mesh[r * posts + c + 1]);
      if (r + 1 < posts) join(here, mesh[(r + 1) * posts + c]);
    }
  if (positions.length === 0) return null;
  return {
    positions: new Float32Array(positions),
    colors: new Float32Array(colors),
    segments: positions.length / 6,
  };
}
