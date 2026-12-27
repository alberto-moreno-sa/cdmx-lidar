import { describe, expect, it } from "vitest";
import { holdRange } from "./useScrollDrive";

describe("holdRange", () => {
  it("holds from the section's top until its bottom meets the viewport", () => {
    expect(holdRange(1000, 3000, 0, 900)).toEqual({
      start: 1000,
      end: 3100,
      drift: 0.1,
    });
  });

  it("is null for a section no taller than the viewport", () => {
    expect(holdRange(1000, 800, 0, 900)).toBeNull();
    expect(holdRange(1000, 900, 0, 900)).toBeNull();
  });

  it("measures from the document, not the viewport", () => {
    expect(holdRange(1000, 3000, 400, 900)).toEqual({
      start: 1400,
      end: 3500,
      drift: 0.1,
    });
  });
});
