/**
 * wire/castle.ts — The Castillo de Chapultepec as wire, where the flight ends.
 *
 * In the tiles it is one footprint raised to its roof: a box. Here it is the
 * building. The plan is the tiles' own (Overture / OpenStreetMap: the outline,
 * the roof garden, the tower), and so are the heights, all from the LiDAR:
 * the roof 15.1 m over the terrace, the garden 7.9 m, the tower's square foot
 * 16 m and its deck 24.5 m. What stands on them follows the building as it is
 * seen from the air: the front of five arches and five windows that looks
 * down the avenue, between its two round turrets; the Alcázar's galleries;
 * the Caballero Alto in the middle of the garden with its ring of arched
 * windows, its battlements and the flag; the Colegio Militar behind, under
 * two barrel vaults; and the terrace on its rubble wall.
 *
 * Unlike the city it is solid: `faces` hides whatever is behind it, so the
 * front reads as a front. Local metres: a along the building (east-north-east,
 * toward the avenue), b across it (north-north-west), z up from the terrace,
 * the origin under the tower.
 */
import { ShapeUtils, Vector2 } from "three";
import type { Vec2 } from "./corridor";
import { Wire, polygon, type P } from "./pen";
import { WIRE_ACCENT, WIRE_DIM, type Rgb } from "./wireframe";

/** The tower's centre in projected metres, and the way the building lies. */
export const CASTLE = {
  x: 480963.6,
  y: 2147380.4,
  /** radians from east to the long axis */
  turn: Math.atan2(20.8, 56),
  /** the terrace, metres above the ellipsoid: the LiDAR ground under the footprint */
  base: 2279.7,
} as const;

/** Its name in the tiles, on the footprint this drawing replaces. */
export const CASTLE_NAME = "Museo Nacional de Historia Castillo de Chapultepec";

/** Heights over the terrace, metres, as the LiDAR gives them. */
export const ROOF = 15.1;
export const GARDEN = 7.9;
export const TOWER_FOOT = 16;
export const TOWER_DECK = 24.5;
/** Half the side of the tower's square foot: its footprint is 10.5 m. */
const TOWER_HALF = 5.25;
/** The masonry over the last roof: parapets and balustrades. */
const PARAPET = 1.1;
/** Where the upper floor starts, on the outside. */
const FLOOR = 7.6;

type Pt = readonly [a: number, b: number];

/** The outline, corner by corner. */
const OUTLINE: readonly Pt[] = [
  [-69.6, 32.4],
  [-75.1, 31.2],
  [-78, 28.2],
  [-78.8, 26.3],
  [-138.5, 26.3],
  [-138.4, -20.4],
  [-125.6, -20.5],
  [-125.7, -10],
  [-102, -10],
  [-101.9, -13.3],
  [-75.7, -13.3],
  [-75.7, -19.3],
  [-61.9, -19.3],
  [-62, -12.3],
  [-41.4, -12.4],
  [-41.4, -5.6],
  [-25.5, -5.6],
  [-25.4, -26.8],
  [-5.2, -26.8],
  [-3.5, -29.5],
  [2.4, -29.3],
  [3.9, -26.9],
  [23.7, -26.9],
  [23.7, -16.5],
  [35.2, -16.6],
  [35.1, 17.9],
  [33.8, 20.5],
  [31, 22],
  [22.8, 22],
  [22.7, 26.2],
  [4.2, 26.2],
  [1.9, 29.2],
  [-3.1, 29.2],
  [-5.5, 26.2],
  [-59.5, 26.3],
  [-60.1, 28.3],
  [-64.3, 31.3],
];

/** The roof garden in the Alcázar, open to the sky around the tower. */
const COURT: readonly Pt[] = [
  [-20.5, 20.6],
  [10.3, 20.5],
  [10.4, 10.4],
  [20.4, 10.5],
  [20.1, -12.4],
  [10.1, -12.3],
  [9.8, -19.8],
  [-20.3, -21],
];

/** The terrace's edge, from the north wall round the front to the patio's gate. */
const TERRACE: readonly Pt[] = [
  [-56, 26.3],
  [-50, 33],
  [-40, 35.6],
  [-28, 36.4],
  [-16, 36],
  [-4, 34.6],
  [10, 32.4],
  [24, 29.6],
  [33, 27],
  [39, 22],
  [41, 16],
  [40.9, -19.8],
  [36, -28],
  [30, -35],
  [21, -42],
  [10.3, -48.2],
  [5.4, -54],
  [-5.8, -57.3],
  [-18, -56.8],
  [-25, -54],
  [-30, -47.5],
  [-57, -48],
  [-83, -44.5],
  [-102, -38],
  [-136, -36],
];
/** How far the terrace's rubble wall goes down into the hill. */
const WALL_DEPTH = 9;

/** The Colegio Militar's two barrel vaults, end to end. */
const VAULTS: ReadonlyArray<{ a0: number; a1: number }> = [
  { a0: -131, a1: -99 },
  { a0: -97, a1: -63 },
];
const VAULT = { b0: 3, b1: 18, spring: 16, rise: 4.6 } as const;

const at = (p: Pt, z: number): P => [p[0], p[1], z];
const level = (pts: readonly Pt[], z: number): P[] => pts.map((p) => at(p, z));

/** A wall between two corners, addressed in metres along it. */
class Wall {
  readonly len: number;

  constructor(
    readonly p: Pt,
    readonly q: Pt,
  ) {
    this.len = Math.hypot(q[0] - p[0], q[1] - p[1]);
  }

  at(u: number, z: number): P {
    const k = u / this.len;
    return [
      this.p[0] + (this.q[0] - this.p[0]) * k,
      this.p[1] + (this.q[1] - this.p[1]) * k,
      z,
    ];
  }
}

const wallsOf = (pts: readonly Pt[]): Wall[] =>
  pts.map((p, i) => new Wall(p, pts[(i + 1) % pts.length]));

/** A round-headed opening, `w` wide and `h` tall, its middle at `u`. */
const arch = (
  w: Wire,
  wall: Wall,
  u: number,
  z: number,
  width: number,
  h: number,
): void => {
  const r = width / 2;
  const spring = z + h - r;
  const pts: P[] = [wall.at(u - r, z), wall.at(u - r, spring)];
  for (let i = 1; i < 7; i++) {
    const t = Math.PI - (i / 6) * Math.PI;
    pts.push(wall.at(u + Math.cos(t) * r, spring + Math.sin(t) * r));
  }
  pts.push(wall.at(u + r, z));
  w.poly(pts);
};

/** A square-headed window with `cols` × `rows` panes. */
const panes = (
  frame: Wire,
  bars: Wire,
  wall: Wall,
  u0: number,
  u1: number,
  z0: number,
  z1: number,
  cols: number,
  rows: number,
): void => {
  frame.poly(
    [wall.at(u0, z0), wall.at(u1, z0), wall.at(u1, z1), wall.at(u0, z1)],
    true,
  );
  for (let i = 1; i < cols; i++) {
    const u = u0 + ((u1 - u0) * i) / cols;
    bars.seg(wall.at(u, z0), wall.at(u, z1));
  }
  for (let i = 1; i < rows; i++) {
    const z = z0 + ((z1 - z0) * i) / rows;
    bars.seg(wall.at(u0, z), wall.at(u1, z));
  }
};

/** A rail on balusters along a line of corners. */
const balustrade = (
  rail: Wire,
  posts: Wire,
  pts: readonly Pt[],
  z: number,
  close: boolean,
  every = 2.4,
): void => {
  rail.poly(level(pts, z + PARAPET), close);
  const walls = wallsOf(pts).slice(0, close ? undefined : -1);
  for (const wall of walls) {
    const n = Math.max(1, Math.round(wall.len / every));
    for (let i = 0; i < n; i++) {
      const u = (wall.len * i) / n;
      posts.seg(wall.at(u, z), wall.at(u, z + PARAPET));
    }
  }
};

/** A vertical cylinder of `n` sides standing off the origin. */
const drum = (
  w: Wire,
  c: Pt,
  r0: number,
  z0: number,
  r1: number,
  z1: number,
  n: number,
): void => {
  const lo = polygon(r0, z0, n, c[0], c[1]);
  const hi = polygon(r1, z1, n, c[0], c[1]);
  lo.forEach((p, i) => w.seg(p, hi[i]));
};
const hoop = (w: Wire, c: Pt, r: number, z: number, n: number): void =>
  w.poly(polygon(r, z, n, c[0], c[1]), true);

/** Two weights of line: the building's edges, and what is drawn on its walls. */
export interface CastleLines {
  strong: number[];
  soft: number[];
}

/** Openings on every outer wall but the front: doors and arches below, galleries or windows above. */
const drawWalls = (strong: Wire, soft: Wire): void => {
  for (const wall of wallsOf(OUTLINE)) {
    strong.seg(wall.at(0, 0), wall.at(0, ROOF));
    if (wall.len < 6) continue;
    const front = wall.p[0] > 35 && wall.q[0] > 35;
    if (front) {
      drawFront(strong, soft, wall);
      continue;
    }
    // The Alcázar and the wing beside it open in galleries; the college in windows.
    const gallery = Math.min(wall.p[0], wall.q[0]) > -60;
    const n = Math.max(1, Math.round(wall.len / 4.6));
    const bay = wall.len / n;
    for (let i = 0; i < n; i++) {
      const u = bay * (i + 0.5);
      arch(soft, wall, u, 0, 2.3, 4.6);
      if (gallery) {
        soft.seg(wall.at(bay * i, FLOOR + 1), wall.at(bay * i, ROOF - 1.4));
        soft.seg(
          wall.at(bay * i + 0.5, FLOOR + 1),
          wall.at(bay * i + 0.5, ROOF - 1.4),
        );
      } else {
        panes(soft, soft, wall, u - 0.8, u + 0.8, FLOOR + 1.4, ROOF - 2, 1, 1);
      }
    }
    if (gallery) {
      soft.seg(wall.at(0, ROOF - 1.4), wall.at(wall.len, ROOF - 1.4));
      soft.seg(wall.at(0, FLOOR + 1), wall.at(wall.len, FLOOR + 1));
    }
  }
};

/** The front: five arches under five tall windows, a door and a window at each end. */
const drawFront = (strong: Wire, soft: Wire, wall: Wall): void => {
  const end = 4.6;
  const bay = (wall.len - end * 2) / 5;
  for (let i = 0; i < 5; i++) {
    const u0 = end + bay * i;
    arch(strong, wall, u0 + bay / 2, 0, bay - 0.9, 6);
    panes(strong, soft, wall, u0 + 0.4, u0 + bay - 0.4, 8.6, 13.6, 4, 3);
  }
  for (const u of [end / 2, wall.len - end / 2]) {
    arch(strong, wall, u, 0, 1.9, 4.4);
    arch(strong, wall, u, 8.4, 1.9, 4.4);
  }
};

/** The outline's level lines: the cornice between floors, the roof and its balustrade. */
const drawCornices = (strong: Wire, soft: Wire): void => {
  strong.poly(level(OUTLINE, 0), true);
  strong.poly(level(OUTLINE, ROOF), true);
  soft.poly(level(OUTLINE, FLOOR), true);
  soft.poly(level(OUTLINE, FLOOR - 0.6), true);
  balustrade(strong, soft, OUTLINE, ROOF, true);
};

/** The garden on the roof: its gallery, and the beds round the tower. */
const drawGarden = (strong: Wire, soft: Wire): void => {
  strong.poly(level(COURT, ROOF), true);
  strong.poly(level(COURT, GARDEN), true);
  soft.poly(level(COURT, ROOF - 1.4), true);
  for (const wall of wallsOf(COURT)) {
    const n = Math.max(1, Math.round(wall.len / 3.4));
    for (let i = 0; i < n; i++) {
      const u = (wall.len * i) / n;
      soft.seg(wall.at(u, GARDEN), wall.at(u, ROOF - 1.4));
    }
  }
  const beds: ReadonlyArray<readonly [number, number, number, number]> = [
    [-18, 8.5, -8.5, 18.2],
    [-6, 8.5, 7.8, 18.2],
    [-18, -18.6, -8.5, -8.5],
    [-6, -17.6, 7.6, -8.5],
    [-18, -6, -9.5, 6],
    [9.5, -10, 17.8, -1.5],
    [9.5, 0.5, 17.8, 8.2],
  ];
  for (const [a0, b0, a1, b1] of beds) {
    for (const inset of [0, 1.6]) {
      const box: Pt[] = [
        [a0 + inset, b0 + inset],
        [a1 - inset, b0 + inset],
        [a1 - inset, b1 - inset],
        [a0 + inset, b1 - inset],
      ];
      soft.poly(level(box, GARDEN + 0.8), true);
    }
  }
};

/** The Caballero Alto: the square foot, the shaft, the ring of windows, the battlements, the flag. */
const drawTower = (strong: Wire, soft: Wire): void => {
  const h = TOWER_HALF;
  const foot: Pt[] = [
    [-h, -h],
    [h, -h],
    [h, h],
    [-h, h],
  ];
  strong.poly(level(foot, GARDEN), true);
  strong.poly(level(foot, TOWER_FOOT), true);
  for (const wall of wallsOf(foot)) {
    strong.seg(wall.at(0, GARDEN), wall.at(0, TOWER_FOOT));
    arch(soft, wall, h, GARDEN, 2, 4.6);
    for (const u of [2, wall.len - 2])
      panes(soft, soft, wall, u - 0.5, u + 0.5, GARDEN + 1.6, 12.6, 1, 1);
  }
  balustrade(strong, soft, foot, TOWER_FOOT, true, 1.5);

  const c: Pt = [0, 0];
  const n = 16;
  // The shaft up to the corbels, then the lookout, a little wider.
  const corbel = 19.6;
  hoop(strong, c, 3.9, TOWER_FOOT, n);
  drum(soft, c, 3.9, TOWER_FOOT, 3.9, corbel - 0.6, n);
  drum(strong, c, 3.9, corbel - 0.6, 4.5, corbel, n);
  hoop(strong, c, 4.5, corbel, n);
  hoop(strong, c, 4.5, TOWER_DECK - 0.4, n);
  drum(soft, c, 4.5, corbel, 4.5, TOWER_DECK - 0.4, n);
  const ring = polygon(4.52, 0, n).map(([a, b]): Pt => [a, b]);
  wallsOf(ring).forEach((wall) => {
    arch(strong, wall, wall.len / 2, corbel + 0.7, 1.15, 3);
  });
  hoop(strong, c, 5, TOWER_DECK, n);
  drum(soft, c, 4.5, TOWER_DECK - 0.4, 5, TOWER_DECK, n);
  // Battlements: every other face of a ring of thirty-two.
  const teeth = polygon(5, 0, 32).map(([a, b]): Pt => [a, b]);
  hoop(strong, c, 5, TOWER_DECK + 0.6, 32);
  wallsOf(teeth).forEach((wall, i) => {
    if (i % 2) return;
    strong.poly([
      wall.at(0, TOWER_DECK + 0.6),
      wall.at(0, TOWER_DECK + PARAPET + 0.4),
      wall.at(wall.len, TOWER_DECK + PARAPET + 0.4),
      wall.at(wall.len, TOWER_DECK + 0.6),
    ]);
  });
  // The flag, flying down the avenue's cross wind.
  strong.seg([0, 0, TOWER_DECK], [0, 0, CASTLE_TOP]);
  const top = CASTLE_TOP - 0.4;
  const cloth = (z: number): P[] =>
    [0, 1.3, 2.6, 3.9, 5.2].map((b, i) => [
      Math.sin(i * 1.5) * 0.45,
      -b,
      z - i * 0.12,
    ]);
  strong.poly(cloth(top));
  strong.poly(cloth(top - 3));
  strong.seg(cloth(top)[4], cloth(top - 3)[4]);
};

/** Top of the flagpole over the terrace: nine metres of it above the deck, as in the photographs. */
export const CASTLE_TOP = TOWER_DECK + 9;

/** The front's turrets: one in the corner by the patio, from the ground; one over the north corner. */
const TURRETS: ReadonlyArray<{ c: Pt; r: number; z0: number; z1: number }> = [
  { c: [24.6, -17.4], r: 2.4, z0: 0, z1: ROOF + 5.4 },
  { c: [32.2, 19.6], r: 2.2, z0: ROOF, z1: ROOF + 6 },
];
const drawTurrets = (strong: Wire, soft: Wire): void => {
  for (const { c, r, z0, z1 } of TURRETS) {
    const n = 12;
    drum(soft, c, r, z0, r, z1, n);
    for (const z of [z0, FLOOR, ROOF, z1 - 1.5])
      if (z >= z0) hoop(strong, c, r, z, n);
    hoop(strong, c, r + 0.4, z1 - 1, n);
    hoop(strong, c, r + 0.4, z1, n);
    drum(strong, c, r + 0.4, z1 - 1, r + 0.4, z1, n);
  }
};

/** The attic over the front, a storey back from its balustrade. */
const ATTIC: readonly Pt[] = [
  [22.6, -12.6],
  [32.6, -12.6],
  [32.6, 16.4],
  [22.6, 16.4],
];
const ATTIC_TOP = ROOF + 2.2;

const vaultRib = (a: number): P[] => {
  const mid = (VAULT.b0 + VAULT.b1) / 2;
  const half = (VAULT.b1 - VAULT.b0) / 2;
  return Array.from({ length: 9 }, (_, i) => {
    const t = Math.PI - (i / 8) * Math.PI;
    return [
      a,
      mid + Math.cos(t) * half,
      VAULT.spring + Math.sin(t) * VAULT.rise,
    ] as const;
  });
};
const drawRoofs = (strong: Wire, soft: Wire): void => {
  strong.poly(level(ATTIC, ATTIC_TOP), true);
  for (const p of ATTIC) strong.seg(at(p, ROOF), at(p, ATTIC_TOP));
  for (const { a0, a1 } of VAULTS) {
    const n = 8;
    const ribs = Array.from({ length: n + 1 }, (_, i) =>
      vaultRib(a0 + ((a1 - a0) * i) / n),
    );
    ribs.forEach((rib, i) => (i % n ? soft : strong).poly(rib));
    for (const k of [0, 2, 4, 6, 8])
      (k % 8 ? soft : strong).seg(ribs[0][k], ribs[n][k]);
  }
};

/** The terrace: its balustrade, the rubble wall under it with its courses, the fountain in the patio. */
const drawTerrace = (strong: Wire, soft: Wire): void => {
  strong.poly(level(TERRACE, 0));
  balustrade(strong, soft, TERRACE, 0, false, 3);
  for (const z of [-3, -6, -WALL_DEPTH]) soft.poly(level(TERRACE, z));
  wallsOf(TERRACE)
    .slice(0, -1)
    .forEach((wall) => {
      const n = Math.max(1, Math.round(wall.len / 5));
      for (let i = 0; i < n; i++)
        soft.seg(
          wall.at((wall.len * i) / n, 0),
          wall.at((wall.len * i) / n, -WALL_DEPTH),
        );
    });
  const fountain: Pt = [-1.7, -39.9];
  for (const [r, z] of [
    [3.4, 0.7],
    [2.9, 0.7],
    [0.9, 1.6],
  ])
    hoop(strong, fountain, r, z, 20);
};

/** The Castillo's lines, in its own frame. */
export const castleLines = (): CastleLines => {
  const strong = new Wire();
  const soft = new Wire();
  drawWalls(strong, soft);
  drawCornices(strong, soft);
  drawGarden(strong, soft);
  drawTower(strong, soft);
  drawTurrets(strong, soft);
  drawRoofs(strong, soft);
  drawTerrace(strong, soft);
  return { strong: strong.out, soft: soft.out };
};

/** Triangles that hide what is behind the building, three points each, in its own frame. */
export const castleFaces = (): number[] => {
  const out: number[] = [];
  const tri = (p: P, q: P, r: P) => out.push(...p, ...q, ...r);
  const skirt = (pts: readonly Pt[], z0: number, z1: number, close = true) => {
    const walls = wallsOf(pts).slice(0, close ? undefined : -1);
    for (const { p, q } of walls) {
      tri(at(p, z0), at(q, z0), at(q, z1));
      tri(at(p, z0), at(q, z1), at(p, z1));
    }
  };
  const lid = (pts: readonly Pt[], z: number, holes: Array<readonly Pt[]>) => {
    const v = (r: readonly Pt[]) => r.map(([a, b]) => new Vector2(a, b));
    const all = [...pts, ...holes.flat()];
    for (const [i, j, k] of ShapeUtils.triangulateShape(v(pts), holes.map(v)))
      tri(at(all[i], z), at(all[j], z), at(all[k], z));
  };
  const round = (c: Pt, r: number, n: number): Pt[] =>
    polygon(r, 0, n, c[0], c[1]).map(([a, b]) => [a, b] as const);

  skirt(OUTLINE, 0, ROOF);
  lid(OUTLINE, ROOF, [COURT]);
  skirt(COURT, GARDEN, ROOF);
  lid(COURT, GARDEN, []);
  const h = TOWER_HALF;
  const foot: Pt[] = [
    [-h, -h],
    [h, -h],
    [h, h],
    [-h, h],
  ];
  skirt(foot, GARDEN, TOWER_FOOT);
  lid(foot, TOWER_FOOT, []);
  const shaft = round([0, 0], 3.88, 16);
  skirt(shaft, TOWER_FOOT, 19);
  const lookout = round([0, 0], 4.46, 16);
  skirt(lookout, 19.4, TOWER_DECK);
  lid(lookout, TOWER_DECK, []);
  for (const { c, r, z0, z1 } of TURRETS) {
    skirt(round(c, r, 12), z0, z1);
    lid(round(c, r, 12), z1, []);
  }
  skirt(ATTIC, ROOF, ATTIC_TOP);
  lid(ATTIC, ATTIC_TOP, []);
  for (const { a0, a1 } of VAULTS) {
    const r0 = vaultRib(a0);
    const r1 = vaultRib(a1);
    for (let i = 1; i < r0.length; i++) {
      tri(r0[i - 1], r1[i - 1], r1[i]);
      tri(r0[i - 1], r1[i], r0[i]);
    }
  }
  skirt(TERRACE, -WALL_DEPTH, 0, false);
  lid(TERRACE, 0, []);
  return out;
};

/** Is this building of the tiles one this drawing replaces: the box itself, or the tower's? */
export const isCastle = (
  b: { t?: string | null },
  centre: Vec2 | null = null,
): boolean =>
  b.t === CASTLE_NAME ||
  (centre !== null &&
    Math.hypot(centre[0] - CASTLE.x, centre[1] - CASTLE.y) < 3);

export interface CastleBuffers {
  positions: Float32Array;
  colors: Float32Array;
  faces: Float32Array;
}

/** Strong lines at the accent; soft ones sunk toward the page. */
const SOFT: Rgb = [
  WIRE_DIM[0] + (WIRE_ACCENT[0] - WIRE_DIM[0]) * 0.32,
  WIRE_DIM[1] + (WIRE_ACCENT[1] - WIRE_DIM[1]) * 0.32,
  WIRE_DIM[2] + (WIRE_ACCENT[2] - WIRE_DIM[2]) * 0.32,
];

/** The Castillo in scene metres (relative to `origin`), its terrace at the height the LiDAR gives. */
export const castleBuffers = (
  origin: Vec2,
  groundRef: number,
): CastleBuffers => {
  const cos = Math.cos(CASTLE.turn);
  const sin = Math.sin(CASTLE.turn);
  const cx = CASTLE.x - origin[0];
  const cy = CASTLE.y - origin[1];
  const cz = CASTLE.base - groundRef;
  const place = (local: readonly number[]): Float32Array => {
    const out = new Float32Array(local.length);
    for (let i = 0; i < local.length; i += 3) {
      const a = local[i];
      const b = local[i + 1];
      out[i] = cx + a * cos - b * sin;
      out[i + 1] = cy + a * sin + b * cos;
      out[i + 2] = cz + local[i + 2];
    }
    return out;
  };
  const { strong, soft } = castleLines();
  const positions = place([...strong, ...soft]);
  const colors = new Float32Array(positions.length);
  for (let i = 0; i < colors.length; i += 3)
    colors.set(i < strong.length ? WIRE_ACCENT : SOFT, i);
  return { positions, colors, faces: place(castleFaces()) };
};

const within = (pts: readonly Pt[], a: number, b: number): boolean => {
  let odd = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ai, bi] = pts[i];
    const [aj, bj] = pts[j];
    if (bi > b !== bj > b && a < ((aj - ai) * (b - bi)) / (bj - bi) + ai)
      odd = !odd;
  }
  return odd;
};

/** No part of the building or its terrace is farther than this from the tower, metres. */
const REACH = 150;

/** Is this point, in projected metres, on the building or its terrace? */
export const onCastle = (x: number, y: number): boolean => {
  const dx = x - CASTLE.x;
  const dy = y - CASTLE.y;
  if (Math.hypot(dx, dy) > REACH) return false;
  const cos = Math.cos(CASTLE.turn);
  const sin = Math.sin(CASTLE.turn);
  const a = dx * cos + dy * sin;
  const b = -dx * sin + dy * cos;
  return within(OUTLINE, a, b) || within(TERRACE, a, b);
};
