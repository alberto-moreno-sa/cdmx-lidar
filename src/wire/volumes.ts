import { ShapeUtils, Vector2 } from "three";
import { byte, pack } from "./pack";
import type { Building, ParsedTile } from "./tileLoader";
import { WIRE_ACCENT, WIRE_DIM, type Rgb } from "./wireframe";

export interface VolumeBuffers {
  /** xyz0 per vertex, on pack.ts's grid */
  positions: Int16Array;
  /** rgba per vertex, in bytes */
  colors: Uint8Array;
  index: Uint16Array | Uint32Array;
  /** triangle ranges per building, for picking */
  picks: Array<{ start: number; count: number }>;
  triangles: number;
}

export const BASE_ALPHA = 0.012;
export const TOP_ALPHA_LOW = 0.05;
export const TOP_ALPHA_HIGH = 0.28;
export const ROOF_GAIN = 1.2;
/** Walls are split in two bands here, so the glow gathers at the roofline. */
export const KNEE = 0.62;
export const KNEE_ALPHA = 0.3;

const lerp = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** Four per wall (two bands) and n − 2 for the roof. */
export const triangleCount = (n: number): number => n * 4 + Math.max(0, n - 2);

/** foot, knee, roofline, roof */
const RINGS = 4;

const roofOf = (ring: Float32Array, n: number): number[][] =>
  n < 3
    ? []
    : ShapeUtils.triangulateShape(
        Array.from(
          { length: n },
          (_, i) => new Vector2(ring[i * 2], ring[i * 2 + 1]),
        ),
        [],
      );

/** Buildings matched by `clear` stay pickable but invisible. */
export function buildingVolumes(
  tile: ParsedTile,
  groundRef: number,
  maxHeight: number,
  clear: (b: Building) => boolean = () => false,
): VolumeBuffers {
  let triangles = 0;
  let corners = 0;
  for (const b of tile.buildings) {
    triangles += triangleCount(b.n);
    corners += b.n;
  }
  const vertices = corners * RINGS;
  const positions = new Int16Array(vertices * 4);
  const colors = new Uint8Array(vertices * 4);
  const index =
    vertices > 65535
      ? new Uint32Array(triangles * 3)
      : new Uint16Array(triangles * 3);
  const picks: VolumeBuffers["picks"] = [];
  let v = 0;
  let t = 0;

  for (const b of tile.buildings) {
    const start = t / 3;
    const n = b.n;
    const first = v;
    const base = b.b - groundRef;
    const top = base + b.h;
    const share = Math.pow(Math.min(1, b.h / maxHeight), 0.45);
    const tint = lerp(WIRE_DIM, WIRE_ACCENT, 0.3 + 0.7 * share);
    const topAlpha = TOP_ALPHA_LOW + (TOP_ALPHA_HIGH - TOP_ALPHA_LOW) * share;
    const shown = clear(b) ? 0 : 1;
    const rings: ReadonlyArray<readonly [z: number, alpha: number]> = [
      [base, BASE_ALPHA],
      [base + b.h * KNEE, BASE_ALPHA + (topAlpha - BASE_ALPHA) * KNEE_ALPHA],
      [top, topAlpha],
      [top, Math.min(1, topAlpha * ROOF_GAIN)],
    ];
    for (const [z, alpha] of rings) {
      for (let i = 0; i < n; i++) {
        positions[v * 4] = pack(b.ring[i * 2]);
        positions[v * 4 + 1] = pack(b.ring[i * 2 + 1]);
        positions[v * 4 + 2] = pack(z);
        for (let k = 0; k < 3; k++) colors[v * 4 + k] = byte(tint[k]);
        colors[v * 4 + 3] = byte(alpha * shown);
        v++;
      }
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      for (let band = 0; band < 2; band++) {
        const lo = first + band * n;
        const hi = lo + n;
        index.set(wall(lo, hi, i, j), t);
        t += 6;
      }
    }
    const roof = first + 3 * n;
    for (const f of roofOf(b.ring, n)) {
      index.set([roof + f[0], roof + f[1], roof + f[2]], t);
      t += 3;
    }
    picks.push({ start, count: t / 3 - start });
  }

  // Earcut can drop degenerate triangles.
  return {
    positions,
    colors,
    index: t === index.length ? index : index.slice(0, t),
    picks,
    triangles: t / 3,
  };
}

const wall = (lo: number, hi: number, i: number, j: number): number[] => [
  lo + i,
  lo + j,
  hi + j,
  lo + i,
  hi + j,
  hi + i,
];

/** The depth mask of the fronts (facades.ts). */
export function buildingSolids(
  buildings: readonly Building[],
  groundRef: number,
): { positions: Float32Array; index: Uint32Array } {
  const positions: number[] = [];
  const index: number[] = [];
  for (const b of buildings) {
    const lo = positions.length / 3;
    const hi = lo + b.n;
    const base = b.b - groundRef;
    for (const z of [base, base + b.h])
      for (let i = 0; i < b.n; i++)
        positions.push(b.ring[i * 2], b.ring[i * 2 + 1], z);
    for (let i = 0; i < b.n; i++) index.push(...wall(lo, hi, i, (i + 1) % b.n));
    for (const f of roofOf(b.ring, b.n)) index.push(...f.map((k) => hi + k));
  }
  return {
    positions: new Float32Array(positions),
    index: new Uint32Array(index),
  };
}

export const buildingAt = (
  picks: VolumeBuffers["picks"],
  triangle: number,
): number => {
  let lo = 0;
  let hi = picks.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const p = picks[mid];
    if (triangle < p.start) hi = mid - 1;
    else if (triangle >= p.start + p.count) lo = mid + 1;
    else return mid;
  }
  return -1;
};
