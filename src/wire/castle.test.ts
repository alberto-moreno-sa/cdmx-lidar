import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import {
  CASTLE,
  CASTLE_NAME,
  CASTLE_TOP,
  ROOF,
  TOWER_DECK,
  castleBuffers,
  castleFaces,
  castleLines,
  isCastle,
  onCastle,
} from "./castle";
import { ringCentroid } from "./landmarks";
import { parseTile, type ParsedTile } from "./tileLoader";
import { HILL_REACH, hillWire } from "./wireframe";

const index = JSON.parse(readFileSync("data/city/index.json", "utf8")) as {
  x0: number;
  y1: number;
  tile: number;
};

const bounds = (s: ArrayLike<number>) => {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < s.length; i++) {
    expect(Number.isFinite(s[i])).toBe(true);
    lo[i % 3] = Math.min(lo[i % 3], s[i]);
    hi[i % 3] = Math.max(hi[i % 3], s[i]);
  }
  return { lo, hi };
};

describe("the Castillo's drawing", () => {
  const { strong, soft } = castleLines();

  it("is whole segments, a few thousand of them", () => {
    expect(strong.length % 6).toBe(0);
    expect(soft.length % 6).toBe(0);
    const segments = (strong.length + soft.length) / 6;
    expect(segments).toBeGreaterThan(1000);
    expect(segments).toBeLessThan(8000);
  });

  it("stands as high as the LiDAR measured it, flag on top", () => {
    const { hi } = bounds([...strong, ...soft]);
    expect(hi[2]).toBeCloseTo(CASTLE_TOP, 6);
    expect(TOWER_DECK).toBeGreaterThan(ROOF);
  });

  it("is solid: triangles that stay under the tower's deck", () => {
    const faces = castleFaces();
    expect(faces.length % 9).toBe(0);
    expect(faces.length).toBeGreaterThan(0);
    expect(bounds(faces).hi[2]).toBeLessThanOrEqual(CASTLE_TOP);
  });

  it("lands on its hill in the city's own metres", () => {
    const origin: [number, number] = [CASTLE.x - 100, CASTLE.y - 50];
    const b = castleBuffers(origin, CASTLE.base - 40);
    expect(b.colors.length).toBe(b.positions.length);
    const { lo, hi } = bounds(b.positions);
    expect(lo[0]).toBeLessThan(100);
    expect(hi[0]).toBeGreaterThan(100);
    expect(lo[1]).toBeLessThan(50);
    expect(hi[1]).toBeGreaterThan(50);
    expect(hi[2]).toBeCloseTo(40 + CASTLE_TOP, 3);
  });
});

describe("the Castillo's place in the tiles", () => {
  let tile: ParsedTile;
  const tx = Math.floor((CASTLE.x - index.x0) / index.tile);
  const ty = Math.floor((index.y1 - CASTLE.y) / index.tile);

  beforeAll(async () => {
    const raw = readFileSync(`data/city/t_${tx}_${ty}.bin`);
    tile = await parseTile(new Uint8Array(raw).buffer);
  });

  it("knows the boxes it replaces, and only those", () => {
    const own = tile.buildings.filter((b) => {
      const [cx, cy] = ringCentroid(b.ring);
      return isCastle(b, [tile.x0 + cx, tile.y1 + cy]);
    });
    expect(own.some((b) => b.t === CASTLE_NAME)).toBe(true);
    expect(own.length).toBeLessThanOrEqual(2);
  });

  it("covers its own footprint and not the park round it", () => {
    expect(onCastle(CASTLE.x, CASTLE.y)).toBe(true);
    expect(onCastle(CASTLE.x + 200, CASTLE.y)).toBe(false);
    expect(onCastle(CASTLE.x, CASTLE.y - 200)).toBe(false);
  });

  it("gets a fine hill that ends at its reach and stays off the terrace", () => {
    const hill = hillWire(
      tile,
      CASTLE.base - 40,
      [CASTLE.x, CASTLE.y],
      onCastle,
    );
    expect(hill).not.toBeNull();
    if (!hill) return;
    expect(hill.positions.length).toBe(hill.segments * 6);
    // A segment may cross the edge of the reach, by one step of the mesh.
    const step = 3 * tile.grid * Math.SQRT2;
    for (let i = 0; i < hill.positions.length; i += 3) {
      const x = tile.x0 + hill.positions[i];
      const y = tile.y1 + hill.positions[i + 1];
      expect(Math.hypot(x - CASTLE.x, y - CASTLE.y)).toBeLessThan(
        HILL_REACH + step,
      );
      expect(onCastle(x, y)).toBe(false);
    }
  });

  it("has no hill in a tile out of reach", () => {
    expect(
      hillWire(tile, 0, [CASTLE.x + 5000, CASTLE.y], () => false),
    ).toBeNull();
  });
});
