import { describe, expect, it } from "vitest";
import { CITY_DIM, cityDim } from "./dim";

describe("cityDim", () => {
  it("takes 62 % of the wire's opacity at full focus and none at rest", () => {
    expect(CITY_DIM).toBe(0.62);
    expect(cityDim(0)).toBe(1);
    expect(cityDim(1)).toBeCloseTo(0.38, 9);
    expect(cityDim(0.5)).toBeCloseTo(0.69, 9);
  });
});
