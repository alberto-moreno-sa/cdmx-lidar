import { describe, expect, it } from "vitest";
import { GRID, UNIT, byte, pack, packColors, packPositions } from "./pack";

describe("pack", () => {
  it("keeps a position within two centimetres, wherever a ring can reach", () => {
    for (const m of [0, 0.013, 12.34, -1249.99, 1250, 236])
      expect(Math.abs(pack(m) * UNIT - m)).toBeLessThanOrEqual(UNIT / 2 + 1e-9);
  });

  it("stops at the edge of its reach instead of wrapping round", () => {
    expect(pack(9000)).toBe(32767);
    expect(pack(-9000)).toBe(-32767);
  });

  it("writes four aligned components a vertex", () => {
    const p = packPositions(new Float32Array([1, 2, 3, -4, 5, -6]));
    expect([...p]).toEqual([
      GRID,
      2 * GRID,
      3 * GRID,
      0,
      -4 * GRID,
      5 * GRID,
      -6 * GRID,
      0,
    ]);
    const c = packColors(new Float32Array([1, 0, 0.5]));
    expect([...c]).toEqual([255, 0, 128, 255]);
  });

  it("gives a hex colour back exactly", () => {
    for (const v of [0x66, 0xd9, 0xed, 0x1f]) expect(byte(v / 255)).toBe(v);
  });
});
