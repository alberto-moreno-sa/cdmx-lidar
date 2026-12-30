/**
 * wire/pen.ts — The pen the monuments and the Castillo are drawn with.
 *
 * Local metres, z up; what a and b point along is each drawing's business
 * (monuments.ts, castle.ts), which also turns them into scene coordinates.
 */

/** A point in a drawing's own frame: along, across, up. */
export type P = readonly [a: number, b: number, z: number];

export const polygon = (r: number, z: number, n: number, a = 0, b = 0): P[] =>
  Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2;
    return [a + Math.cos(t) * r, b + Math.sin(t) * r, z] as const;
  });

/** A pen that draws line segments into a flat list: a0 b0 z0 a1 b1 z1 … */
export class Wire {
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
