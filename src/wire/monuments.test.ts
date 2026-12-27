import { describe, expect, it } from "vitest";
import { MONUMENTS } from "./landmarks";
import {
  ANGEL_TOP,
  DIANA_TOP,
  angelSegments,
  dianaSegments,
  monumentSegments,
} from "./monuments";

const measure = (s: ArrayLike<number>) => {
  let maxZ = -Infinity;
  let minZ = Infinity;
  let maxR = 0;
  let apex: [number, number] = [0, 0];
  for (let i = 0; i < s.length; i += 3) {
    const a = s[i];
    const b = s[i + 1];
    const z = s[i + 2];
    expect(Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(z)).toBe(
      true,
    );
    if (z > maxZ) {
      maxZ = z;
      apex = [a, b];
    }
    minZ = Math.min(minZ, z);
    maxR = Math.max(maxR, Math.hypot(a, b));
  }
  return { maxZ, minZ, maxR, apex, segments: s.length / 6 };
};

describe("the Ángel", () => {
  it("stands 45 m to the wreath on a 34 m platform, in a few hundred lines", () => {
    const s = angelSegments();
    expect(s.length % 6).toBe(0);
    const m = measure(s);
    expect(m.maxZ).toBeCloseTo(ANGEL_TOP, 6);
    expect(m.maxZ).toBeGreaterThan(45);
    expect(m.maxZ).toBeLessThan(46);
    expect(m.minZ).toBe(0);
    expect(m.maxR).toBeLessThanOrEqual(17.001);
    expect(m.segments).toBeGreaterThan(300);
    expect(m.segments).toBeLessThan(1500);
    // The wreath is in her raised hand, off the axis, but not by much.
    expect(Math.hypot(...m.apex)).toBeLessThan(2);
  });
});

describe("the Diana", () => {
  it("kneels on her rock inside a 26 m basin", () => {
    const s = dianaSegments();
    expect(s.length % 6).toBe(0);
    const m = measure(s);
    expect(m.maxZ).toBeCloseTo(DIANA_TOP, 6);
    expect(m.minZ).toBeGreaterThanOrEqual(0);
    expect(m.maxR).toBeLessThanOrEqual(13.001);
    expect(m.segments).toBeGreaterThan(150);
  });
});

describe("monumentSegments", () => {
  it("sets each on its roundabout, in scene metres", () => {
    const origin: [number, number] = [482000, 2148000];
    const all = monumentSegments(origin);
    expect(all.length).toBe(angelSegments().length + dianaSegments().length);
    const angel = MONUMENTS.find((m) => m.id === "angel")!;
    const m = measure(all);
    // The highest vertex is the Ángel's wreath, over the Ángel's roundabout
    // (float32, so to the millimetre).
    expect(m.maxZ).toBeCloseTo(ANGEL_TOP, 3);
    expect(
      Math.hypot(
        m.apex[0] - (angel.x - origin[0]),
        m.apex[1] - (angel.y - origin[1]),
      ),
    ).toBeLessThan(2);
  });
});
