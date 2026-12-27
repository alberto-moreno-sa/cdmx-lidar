/**
 * ciudad/monuments.ts — The Ángel de la Independencia and the Diana
 * Cazadora as wire, to scale.
 *
 * Neither is a building, so neither is in the tiles; they are drawn here
 * from their published dimensions, in the same line as the city, and set on
 * the centres of their roundabouts (landmarks.ts: MONUMENTS). The Ángel: the
 * stepped platform, the square pedestal with its four seated bronzes, the
 * fluted column on its torus, the capital and the orb, and the Victoria with
 * her wings spread and the laurel raised — 45 m to the wreath — facing up the
 * avenue to the Centro, as she does. The Diana: the round basin with its ring
 * of jets, the rock, and the archer kneeling to draw her bow. Local metres: a
 * along the avenue (north-east), b across it (north-west), z up from the
 * roundabout; `monumentSegments` turns them onto the avenue's bearing and
 * into scene coordinates. Pure geometry, so vitest can measure it.
 */
import { avenueDirection } from "./avenue";
import type { Vec2 } from "./corridor";
import { MONUMENTS } from "./landmarks";

/** A point in a monument's own frame: along, across, up. */
type P = readonly [a: number, b: number, z: number];

const polygon = (r: number, z: number, n: number, a = 0, b = 0): P[] =>
  Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2;
    return [a + Math.cos(t) * r, b + Math.sin(t) * r, z] as const;
  });

const mirror = (pts: readonly P[]): P[] => pts.map(([a, b, z]) => [a, -b, z]);

/** Line segments as a flat list: a0 b0 z0 a1 b1 z1 … */
class Wire {
  readonly out: number[] = [];

  seg(p: P, q: P): void {
    this.out.push(p[0], p[1], p[2], q[0], q[1], q[2]);
  }

  /** A polyline through `pts`, closed back to the first when `close`. */
  poly(pts: readonly P[], close = false): void {
    for (let i = 1; i < pts.length; i++) this.seg(pts[i - 1], pts[i]);
    if (close && pts.length > 2) this.seg(pts[pts.length - 1], pts[0]);
  }

  /** A level regular polygon of `n` sides and radius `r` at height `z`. */
  ring(r: number, z: number, n = 24): void {
    this.poly(polygon(r, z, n), true);
  }

  /** `n` lines from one ring to another: a cylinder, a cone, a flare. */
  struts(r0: number, z0: number, r1: number, z1: number, n: number): void {
    const lo = polygon(r0, z0, n);
    const hi = polygon(r1, z1, n);
    for (let i = 0; i < n; i++) this.seg(lo[i], hi[i]);
  }

  /** A level square of half-side `s` at height `z`. */
  square(s: number, z: number): void {
    this.poly(
      [
        [-s, -s, z],
        [s, -s, z],
        [s, s, z],
        [-s, s, z],
      ],
      true,
    );
  }

  /** The four vertical edges of a square prism. */
  posts(s: number, z0: number, z1: number): void {
    for (const [a, b] of [
      [-s, -s],
      [s, -s],
      [s, s],
      [-s, s],
    ])
      this.seg([a, b, z0], [a, b, z1]);
  }

  /** A small ring standing in the across plane: a head, a wreath. */
  disc(a: number, b: number, z: number, r: number, n = 8): void {
    const pts: P[] = [];
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2;
      pts.push([a, b + Math.cos(t) * r, z + Math.sin(t) * r]);
    }
    this.poly(pts, true);
  }
}

/** Height of the Ángel's wreath, the top of the monument, metres. */
export const ANGEL_TOP = 45.6;
/** Top of the Diana's bow, metres. */
export const DIANA_TOP = 7.2;

/** The Ángel de la Independencia, in its own frame. */
export const angelSegments = (): number[] => {
  const w = new Wire();
  // The platform: four steps a metre high, 17 m down to 9.5 m in radius.
  const steps: Array<[r: number, z: number]> = [
    [17, 0],
    [17, 1],
    [14.5, 1],
    [14.5, 2],
    [12, 2],
    [12, 3],
    [9.5, 3],
    [9.5, 4],
  ];
  for (const [r, z] of steps) w.ring(r, z, 32);
  // The pedestal: plinth, the body with the mausoleum, cornice.
  w.square(5.5, 4);
  w.square(5.5, 5);
  w.posts(5.5, 4, 5);
  w.square(5, 5);
  w.square(5, 11);
  w.posts(5, 5, 11);
  w.square(5.6, 11);
  w.square(5.6, 12);
  w.posts(5.6, 11, 12);
  // The four seated bronzes at its corners — Law, Justice, War, Peace.
  for (const [a, b] of [
    [-6.3, -6.3],
    [6.3, -6.3],
    [6.3, 6.3],
    [-6.3, 6.3],
  ]) {
    w.seg([a, b, 4], [a, b, 6.4]);
    w.seg([a, b - 0.5, 6], [a, b + 0.5, 6]);
    w.disc(a, b, 6.8, 0.35, 6);
  }
  // The column: a torus at its foot, sixteen flutes tapering from 2 m to
  // 1.7 m over 24 m, a flared capital under a square abacus.
  w.ring(2.6, 12, 16);
  w.ring(2.2, 12.8, 16);
  w.struts(2.6, 12, 2.2, 12.8, 16);
  w.struts(2.0, 12.8, 1.7, 37, 16);
  for (const z of [20, 28]) w.ring(2.0 - (0.3 * (z - 12.8)) / 24.2, z, 16);
  w.ring(1.7, 37, 16);
  w.struts(1.7, 37, 2.5, 38.6, 16);
  w.ring(2.5, 38.6, 16);
  w.square(2.8, 38.6);
  w.square(2.8, 39.2);
  w.posts(2.8, 38.6, 39.2);
  // The orb she stands on.
  w.ring(1.0, 40.0, 12);
  w.ring(0.6, 40.6, 12);
  w.struts(1.0, 40.0, 0.6, 40.6, 12);
  // The Victoria, facing up the avenue, 5 m from her feet to the wreath.
  const f = 40.7;
  w.seg([0.2, -0.35, f], [0, -0.1, f + 1.5]);
  w.seg([-0.4, 0.45, f], [0, 0.1, f + 1.5]);
  w.seg([0, 0, f + 1.5], [0, 0, f + 2.9]);
  w.seg([0, -0.55, f + 2.8], [0, 0.55, f + 2.8]);
  w.disc(0, 0, f + 3.4, 0.3, 8);
  // The right arm raised with the laurel: the top of the monument.
  w.poly([
    [0, 0.55, f + 2.8],
    [0.1, 1.1, f + 3.8],
    [0.1, 1.25, f + 4.3],
  ]);
  w.disc(0.1, 1.3, f + 4.5, 0.4, 8);
  // The left arm down, with the broken chain.
  w.poly([
    [0, -0.55, f + 2.8],
    [0.1, -1.0, f + 1.5],
    [0.1, -1.05, f + 0.8],
  ]);
  // The wings, spread across the avenue, 6.4 m tip to tip.
  const wing: P[] = [
    [-0.3, 0.3, f + 2.5],
    [-0.4, 1.6, f + 3.5],
    [-0.5, 3.2, f + 4.4],
    [-0.5, 2.6, f + 2.8],
    [-0.4, 1.9, f + 1.2],
    [-0.3, 0.4, f + 1.4],
  ];
  const feather: P[] = [
    [-0.4, 1.0, f + 2.2],
    [-0.5, 2.4, f + 3.5],
  ];
  w.poly(wing, true);
  w.poly(feather);
  w.poly(mirror(wing), true);
  w.poly(mirror(feather));
  return w.out;
};

/** The Diana Cazadora and her fountain, in their own frame. */
export const dianaSegments = (): number[] => {
  const w = new Wire();
  // The basin: 26 m across, its rim a metre high, a step inside.
  w.ring(13, 0.3, 32);
  w.ring(13, 1.1, 32);
  w.struts(13, 0.3, 13, 1.1, 16);
  w.ring(12.2, 1.1, 32);
  w.ring(9, 0.5, 24);
  // Twelve jets arching in toward her.
  for (let i = 0; i < 12; i++) {
    const t = (i / 12) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    w.poly([
      [9 * c, 9 * s, 0.6],
      [7 * c, 7 * s, 2.6],
      [5 * c, 5 * s, 3.6],
      [3.4 * c, 3.4 * s, 3.3],
    ]);
  }
  // The rock she kneels on.
  w.ring(2.2, 1.0, 8);
  w.ring(1.6, 2.4, 8);
  w.ring(1.1, 3.4, 8);
  w.struts(2.2, 1.0, 1.6, 2.4, 8);
  w.struts(1.6, 2.4, 1.1, 3.4, 8);
  // The archer, kneeling, drawing her bow across the avenue.
  const g = 3.4;
  w.poly([
    [0, -1.1, g],
    [0, -0.4, g],
    [0, 0, g + 1.1],
  ]);
  w.poly([
    [0, 0, g + 1.1],
    [0, 0.7, g + 0.9],
    [0, 0.9, g],
  ]);
  w.seg([0, 0, g + 1.1], [0, 0.35, g + 2.1]);
  w.disc(0, 0.45, g + 2.45, 0.18, 6);
  w.seg([0, 0.35, g + 2.1], [0, 1.35, g + 2.7]);
  w.seg([0, 0.35, g + 2.1], [0, 0, g + 2.15]);
  w.poly([
    [0, 1.05, g + 3.8],
    [0, 1.5, g + 3.15],
    [0, 1.6, g + 2.7],
    [0, 1.5, g + 2.25],
    [0, 1.05, g + 1.6],
  ]);
  w.poly([
    [0, 1.05, g + 3.8],
    [0, 0, g + 2.15],
    [0, 1.05, g + 1.6],
  ]);
  w.seg([0, 0, g + 2.15], [0, 1.9, g + 2.95]);
  return w.out;
};

const BUILDERS: Record<string, () => number[]> = {
  angel: angelSegments,
  diana: dianaSegments,
};

/**
 * Both monuments as one list of line segments in scene metres (relative to
 * `origin`, like the tiles), each turned onto the avenue's bearing and set
 * on its roundabout's centre, its base at the flight's ground.
 */
export const monumentSegments = (origin: Vec2): Float32Array => {
  const [ux, uy] = avenueDirection();
  const parts: number[] = [];
  for (const m of MONUMENTS) {
    const build = BUILDERS[m.id];
    if (!build) continue;
    const local = build();
    const cx = m.x - origin[0];
    const cy = m.y - origin[1];
    for (let i = 0; i < local.length; i += 3) {
      const a = local[i];
      const b = local[i + 1];
      parts.push(cx + a * ux - b * uy, cy + a * uy + b * ux, local[i + 2]);
    }
  }
  return new Float32Array(parts);
};
