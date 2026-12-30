/**
 * wire/facades.ts — Floors and fronts for the buildings on the avenue.
 *
 * The tiles give a building its footprint and its height; everywhere but on
 * Paseo de la Reforma that is all the wire draws. Along the avenue, which
 * the page flies, each one also gets its storeys and its bays, dealt from
 * those same two measurements: the published number of floors where a tower
 * has one, otherwise the measured height over a usual storey. Two towers are
 * known by their structure and wear it: Torre BBVA its chevrons in modules
 * of three floors, Torre Mayor its braced diamonds.
 *
 * The lines are fine, so each knows how far it carries (`reach`, metres from
 * the camera): a floor shows only near the lens, every fourth floor and the
 * structure from farther off, and the skyline at the end of the avenue stays
 * what it was. They are drawn on the faces that look at the camera, over a
 * depth mask (`mask`) made of the same buildings.
 */
import { REFORMA_AXIS, avenueDirection, distanceToAvenue } from "./avenue";
import { MONUMENTS, ringCentroid } from "./landmarks";
import type { Building, ParsedTile } from "./tileLoader";
import { buildingSolids } from "./volumes";
import { WIRE_ACCENT, WIRE_DIM, type Rgb } from "./wireframe";

/** Published floors, by the name the tiles carry (Wikipedia's list of the city's tallest). */
export const FLOORS: Readonly<Record<string, number>> = {
  "Torre Reforma": 57,
  "Chapultepec Uno": 58,
  "Torre BBVA": 50,
  "Torre Mayor": 55,
  "Torre Reforma Latino": 46,
  "Sofitel Hotel Mexico City": 41,
  "Torre Punta Reforma": 37,
  "Torre Diana": 33,
  "Torre Libertad": 32,
};

/** The stretch that gets fronts, metres either side of the axis and along it from the Ángel, south-west positive. */
export const AVENUE_SIDE = 170;
export const AVENUE_FROM = -700;
export const AVENUE_TO = 1100;
/** Under this a building is all ground floor from the air. */
const MIN_HEIGHT = 9;
/** A usual storey, office and house, metres; towers are offices. */
const STOREY = 3.9;
const STOREY_LOW = 3.3;
const TOWER = 40;
/** Bays, metres. */
const BAY = 4.5;
/** Every so many floors one line carries farther. */
const MAJOR = 4;
/** How far from the camera each class of line is drawn, metres. */
export const REACH = { minor: 620, major: 1500, structure: 1900 } as const;

export interface FacadeBuffers {
  /** [x,y,z] per vertex, two vertices per segment */
  positions: Float32Array;
  /** [r,g,b] per vertex */
  colors: Float32Array;
  /** metres from the camera at which the segment is gone, per vertex */
  reach: Float32Array;
  /** triangles of the same buildings, to hide the far sides */
  mask: { positions: Float32Array; index: Uint32Array };
  segments: number;
}

/** Storeys of a building: published, or its height over a usual one. */
export const storeys = (b: { t?: string | null; h: number }): number =>
  (b.t && FLOORS[b.t]) ||
  Math.max(2, Math.round(b.h / (b.h > TOWER ? STOREY : STOREY_LOW)));

/** Does this building front the avenue? `x`, `y`: its centroid, projected metres. */
export const onAvenue = (x: number, y: number): boolean => {
  if (distanceToAvenue(x, y) > AVENUE_SIDE) return false;
  const angel = MONUMENTS[0] ?? {
    x: REFORMA_AXIS.to[0],
    y: REFORMA_AXIS.to[1],
  };
  const [ux, uy] = avenueDirection();
  const along = -((x - angel.x) * ux + (y - angel.y) * uy);
  return along >= AVENUE_FROM && along <= AVENUE_TO;
};

/** The buildings of a tile that get a front. */
export const avenueBuildings = (tile: ParsedTile): Building[] =>
  tile.buildings.filter((b) => {
    if (b.h < MIN_HEIGHT) return false;
    const [cx, cy] = ringCentroid(b.ring);
    return onAvenue(tile.x0 + cx, tile.y1 + cy);
  });

const mix = (k: number): Rgb => [
  WIRE_DIM[0] + (WIRE_ACCENT[0] - WIRE_DIM[0]) * k,
  WIRE_DIM[1] + (WIRE_ACCENT[1] - WIRE_DIM[1]) * k,
  WIRE_DIM[2] + (WIRE_ACCENT[2] - WIRE_DIM[2]) * k,
];
const MINOR_TINT: Rgb = [
  WIRE_DIM[0] * 0.8,
  WIRE_DIM[1] * 0.8,
  WIRE_DIM[2] * 0.8,
];
const MAJOR_TINT = mix(0.4);
const STRUCTURE_TINT = mix(0.85);

/** A footprint unrolled: points by metres round it, so a pattern turns the corners. */
class Perimeter {
  readonly length: number;
  private readonly starts: number[] = [];

  constructor(
    private readonly ring: Float32Array,
    private readonly n: number,
  ) {
    let total = 0;
    for (let i = 0; i < n; i++) {
      this.starts.push(total);
      total += this.edge(i);
    }
    this.length = total;
  }

  edge(i: number): number {
    const j = (i + 1) % this.n;
    return Math.hypot(
      this.ring[j * 2] - this.ring[i * 2],
      this.ring[j * 2 + 1] - this.ring[i * 2 + 1],
    );
  }

  at(u: number): readonly [number, number] {
    const w = ((u % this.length) + this.length) % this.length;
    let i = this.n - 1;
    while (i > 0 && this.starts[i] > w) i--;
    const j = (i + 1) % this.n;
    const k = Math.min(1, (w - this.starts[i]) / (this.edge(i) || 1));
    return [
      this.ring[i * 2] + (this.ring[j * 2] - this.ring[i * 2]) * k,
      this.ring[i * 2 + 1] + (this.ring[j * 2 + 1] - this.ring[i * 2 + 1]) * k,
    ];
  }
}

type Put = (
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  tint: Rgb,
  reach: number,
) => void;

/** A diagonal over the unrolled footprint, bent where the footprint bends. */
const slant = (
  put: Put,
  round: Perimeter,
  u0: number,
  z0: number,
  u1: number,
  z1: number,
): void => {
  const n = Math.max(1, Math.round(Math.abs(u1 - u0) / 6));
  for (let i = 0; i < n; i++) {
    const p = round.at(u0 + ((u1 - u0) * i) / n);
    const q = round.at(u0 + ((u1 - u0) * (i + 1)) / n);
    put(
      [p[0], p[1], z0 + ((z1 - z0) * i) / n],
      [q[0], q[1], z0 + ((z1 - z0) * (i + 1)) / n],
      STRUCTURE_TINT,
      REACH.structure,
    );
  }
};

/** Torre BBVA: chevrons all round, three floors tall. */
const chevrons = (
  put: Put,
  round: Perimeter,
  z0: number,
  storey: number,
  floors: number,
): void => {
  const tall = storey * 3;
  const cols = Math.max(3, Math.round(round.length / (tall * 1.1)));
  const wide = round.length / cols;
  for (let m = 1; m * 3 < floors; m++) {
    const z = z0 + tall * m;
    for (let c = 0; c < cols; c++) {
      const u = c * wide;
      slant(put, round, u, z, u + wide / 2, z + tall);
      slant(put, round, u + wide / 2, z + tall, u + wide, z);
    }
  }
};

/** Torre Mayor: braced diamonds, twelve floors tall. */
const diamonds = (
  put: Put,
  round: Perimeter,
  z0: number,
  storey: number,
  floors: number,
): void => {
  const tall = storey * 12;
  const cols = Math.max(2, Math.round(round.length / 34));
  const wide = round.length / cols;
  const base = z0 + storey * 4;
  for (let m = 0; m < Math.floor((floors - 4) / 12); m++) {
    const z = base + tall * m;
    for (let c = 0; c < cols; c++) {
      const u = c * wide;
      slant(put, round, u, z + tall / 2, u + wide / 2, z + tall);
      slant(put, round, u + wide / 2, z + tall, u + wide, z + tall / 2);
      slant(put, round, u, z + tall / 2, u + wide / 2, z);
      slant(put, round, u + wide / 2, z, u + wide, z + tall / 2);
    }
  }
};

const STRUCTURES: Readonly<Record<string, typeof chevrons>> = {
  "Torre BBVA": chevrons,
  "Torre Mayor": diamonds,
};

/** Fronts for the tile's buildings on the avenue, tile-local like its wire; null when it has none. */
export const facadeDetail = (
  tile: ParsedTile,
  groundRef: number,
): FacadeBuffers | null => {
  const buildings = avenueBuildings(tile);
  if (buildings.length === 0) return null;

  const pos: number[] = [];
  const col: number[] = [];
  const far: number[] = [];
  const put: Put = (a, b, tint, reach) => {
    pos.push(...a, ...b);
    col.push(...tint, ...tint);
    far.push(reach, reach);
  };

  for (const b of buildings) {
    const base = b.b - groundRef;
    const top = base + b.h;
    const floors = storeys(b);
    const storey = b.h / floors;
    const xy = (i: number): readonly [number, number] => {
      const k = i % b.n;
      return [b.ring[k * 2], b.ring[k * 2 + 1]];
    };
    for (let f = 1; f < floors; f++) {
      const z = base + storey * f;
      const major = f % MAJOR === 0;
      for (let i = 0; i < b.n; i++) {
        const p = xy(i);
        const q = xy(i + 1);
        put(
          [p[0], p[1], z],
          [q[0], q[1], z],
          major ? MAJOR_TINT : MINOR_TINT,
          major && b.h > TOWER ? REACH.major : REACH.minor,
        );
      }
    }
    const round = new Perimeter(b.ring, b.n);
    const structure = b.t ? STRUCTURES[b.t] : undefined;
    if (structure) {
      structure(put, round, base, storey, floors);
      continue;
    }
    for (let i = 0; i < b.n; i++) {
      const len = round.edge(i);
      const bays = Math.round(len / BAY);
      const p = xy(i);
      const q = xy(i + 1);
      for (let j = 1; j < bays; j++) {
        const x = p[0] + ((q[0] - p[0]) * j) / bays;
        const y = p[1] + ((q[1] - p[1]) * j) / bays;
        put([x, y, base + storey], [x, y, top], MINOR_TINT, REACH.minor);
      }
    }
  }

  return {
    positions: new Float32Array(pos),
    colors: new Float32Array(col),
    reach: new Float32Array(far),
    mask: buildingSolids(buildings, groundRef),
    segments: pos.length / 6,
  };
};
