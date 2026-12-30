import { readFileSync, readdirSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import {
  AVENUE_SIDE,
  FLOORS,
  REACH,
  avenueBuildings,
  facadeDetail,
  onAvenue,
  storeys,
} from "./facades";
import { parseTile, type ParsedTile } from "./tileLoader";

const TORRE_MAYOR: [number, number] = [481609.9, 2147775.5];
const TORRE_BBVA: [number, number] = [481658.5, 2147619.7];
const REFERENCE = 2233.9;

describe("storeys", () => {
  it("takes a tower's published count over its height", () => {
    expect(storeys({ t: "Torre Mayor", h: 100 })).toBe(FLOORS["Torre Mayor"]);
  });

  it("reads the rest off the measured height, never under two", () => {
    expect(storeys({ h: 33 })).toBe(10);
    expect(storeys({ t: "Some office", h: 78 })).toBe(20);
    expect(storeys({ h: 1 })).toBe(2);
  });
});

describe("onAvenue", () => {
  it("has both towers at the park's gate, and not a street further off", () => {
    expect(onAvenue(...TORRE_MAYOR)).toBe(true);
    expect(onAvenue(...TORRE_BBVA)).toBe(true);
    // Square to the axis, past the depth of a block.
    const off = AVENUE_SIDE + 60;
    expect(
      onAvenue(TORRE_MAYOR[0] - 0.4416 * off, TORRE_MAYOR[1] + 0.897 * off),
    ).toBe(false);
  });
});

describe("facadeDetail over the city's tiles", () => {
  let tiles: ParsedTile[];
  beforeAll(async () => {
    const files = readdirSync("data/city").filter((f) => /^t_.*\.bin$/.test(f));
    tiles = await Promise.all(
      files.map((f) =>
        parseTile(new Uint8Array(readFileSync(`data/city/${f}`)).buffer),
      ),
    );
  });

  it("draws the avenue and nothing else, within a budget", () => {
    const drawn = tiles.map((t) => facadeDetail(t, REFERENCE));
    const segments = drawn.reduce((n, f) => n + (f?.segments ?? 0), 0);
    expect(drawn.filter((f) => f === null).length).toBeGreaterThan(
      tiles.length / 2,
    );
    expect(segments).toBeGreaterThan(20000);
    expect(segments).toBeLessThan(160000);
    drawn.forEach((f, i) => {
      expect(f === null).toBe(avenueBuildings(tiles[i]).length === 0);
    });
  });

  it("gives every vertex a place, a colour and a reach, inside its building", () => {
    const tile = tiles.find((t) =>
      t.buildings.some((b) => b.t === "Torre Mayor"),
    );
    expect(tile).toBeDefined();
    if (!tile) return;
    const f = facadeDetail(tile, REFERENCE);
    expect(f).not.toBeNull();
    if (!f) return;
    const vertices = f.segments * 2;
    expect(f.positions.length).toBe(vertices * 3);
    expect(f.colors.length).toBe(vertices * 3);
    expect(f.reach.length).toBe(vertices);
    expect(f.mask.positions.length % 3).toBe(0);
    expect(f.mask.index.length % 3).toBe(0);
    expect(Math.max(...f.mask.index)).toBe(f.mask.positions.length / 3 - 1);
    expect(f.positions.every(Number.isFinite)).toBe(true);
    const known = new Set<number>(Object.values(REACH));
    expect(f.reach.every((r) => known.has(r))).toBe(true);
    const roof = Math.max(
      ...avenueBuildings(tile).map((b) => b.b + b.h - REFERENCE),
    );
    let top = -Infinity;
    for (let i = 2; i < f.positions.length; i += 3)
      top = Math.max(top, f.positions[i]);
    expect(top).toBeLessThanOrEqual(roof + 0.01);
  });
});
