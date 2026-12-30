import { describe, expect, it } from "vitest";
import type { ParsedTile } from "./tileLoader";
import { UNIT } from "./pack";
import {
  BASE_ALPHA,
  KNEE,
  ROOF_GAIN,
  TOP_ALPHA_HIGH,
  TOP_ALPHA_LOW,
  buildingAt,
  buildingSolids,
  buildingVolumes,
  triangleCount,
  type VolumeBuffers,
} from "./volumes";

const box = (
  x: number,
  y: number,
  size: number,
  h: number,
  b = 2240,
): ParsedTile["buildings"][number] => ({
  n: 4,
  b,
  h,
  a: size * size,
  ring: new Float32Array([x, y, x + size, y, x + size, y - size, x, y - size]),
});

const tile = (buildings: ParsedTile["buildings"]): ParsedTile => ({
  tx: 0,
  ty: 0,
  x0: 0,
  y1: 0,
  tile: 500,
  grid: 3,
  gw: 2,
  heights: new Float32Array(4),
  zMin: 2240,
  zMax: 2300,
  buildings,
});

/** Corner `k` of triangle `t`, unpacked. */
const corner = (out: VolumeBuffers, t: number, k: number) => {
  const v = out.index[t * 3 + k];
  return {
    x: out.positions[v * 4] * UNIT,
    y: out.positions[v * 4 + 1] * UNIT,
    z: out.positions[v * 4 + 2] * UNIT,
    alpha: out.colors[v * 4 + 3] / 255,
  };
};

describe("buildingVolumes", () => {
  const low = box(10, -10, 20, 6);
  const tall = box(100, -100, 30, 240);
  const out = buildingVolumes(tile([low, tall]), 2240, 240);

  it("writes four wall triangles an edge and n − 2 for the roof", () => {
    expect(triangleCount(4)).toBe(18);
    expect(out.triangles).toBe(36);
    expect(out.index.length).toBe(36 * 3);
    expect(out.picks).toEqual([
      { start: 0, count: 18 },
      { start: 18, count: 18 },
    ]);
  });

  it("writes each corner once a ring", () => {
    expect(out.positions.length).toBe(2 * 4 * 4 * 4);
    expect(out.colors.length).toBe(2 * 4 * 4 * 4);
    expect(Math.max(...out.index)).toBe(2 * 4 * 4 - 1);
  });

  it("fades from the base to a roofline that brightens with height", () => {
    // first wall triangle of the low box: base, base, knee
    expect(corner(out, 0, 0).alpha).toBeCloseTo(BASE_ALPHA, 2);
    expect(corner(out, 0, 1).alpha).toBeCloseTo(BASE_ALPHA, 2);
    const knee = corner(out, 0, 2);
    expect(knee.alpha).toBeGreaterThan(BASE_ALPHA);
    expect(Math.abs(knee.z - 6 * KNEE)).toBeLessThanOrEqual(UNIT / 2);
    // the upper band of that edge ends at the roofline, brighter still
    const roofline = corner(out, 2, 2);
    expect(roofline.z).toBeCloseTo(6, 6);
    expect(roofline.alpha).toBeGreaterThan(knee.alpha);
    expect(roofline.alpha).toBeLessThan(TOP_ALPHA_LOW + 0.1);
    // the tall box's roof reaches the top of the ramp, at its measured height
    const roof = corner(out, 18 + 16, 0);
    expect(roof.alpha).toBeCloseTo(Math.min(1, TOP_ALPHA_HIGH * ROOF_GAIN), 2);
    expect(roof.z).toBeCloseTo(240, 6);
  });

  it("covers each roof whole", () => {
    let area = 0;
    for (let t = 16; t < 18; t++) {
      const [a, b, c] = [0, 1, 2].map((k) => corner(out, t, k));
      const twice = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
      area += Math.abs(twice) / 2;
    }
    expect(area).toBeCloseTo(20 * 20, 6);
  });

  it("finds a building from a triangle index", () => {
    const picks = [
      { start: 0, count: 10 },
      { start: 10, count: 14 },
      { start: 24, count: 10 },
    ];
    expect(buildingAt(picks, 0)).toBe(0);
    expect(buildingAt(picks, 9)).toBe(0);
    expect(buildingAt(picks, 10)).toBe(1);
    expect(buildingAt(picks, 33)).toBe(2);
    expect(buildingAt(picks, 34)).toBe(-1);
  });
});

describe("a building drawn elsewhere", () => {
  it("stays for the cursor and is not seen", () => {
    const own = box(0, 0, 10, 20);
    const t = tile([own, box(30, 0, 10, 20)]);
    const plain = buildingVolumes(t, 2240, 240);
    const v = buildingVolumes(t, 2240, 240, (b) => b === own);
    expect(v.triangles).toBe(plain.triangles);
    expect(v.picks).toEqual(plain.picks);
    const alpha = (k: number) => {
      const { start, count } = v.picks[k];
      let sum = 0;
      for (let i = start * 3; i < (start + count) * 3; i++)
        sum += v.colors[v.index[i] * 4 + 3];
      return sum;
    };
    expect(alpha(0)).toBe(0);
    expect(alpha(1)).toBeGreaterThan(0);
    expect(buildingAt(v.picks, 0)).toBe(0);
  });
});

describe("buildingSolids", () => {
  it("closes each building with two triangles a wall and its roof", () => {
    const { positions, index } = buildingSolids(
      [box(0, 0, 10, 20), box(30, 0, 10, 20)],
      2240,
    );
    expect(positions.length).toBe(2 * 8 * 3);
    expect(index.length).toBe(2 * (8 + 2) * 3);
    expect(Math.max(...index)).toBe(15);
    expect(Math.max(...positions)).toBe(40);
  });
});
