import { beforeEach, describe, expect, it } from "vitest";
import {
  HOLD_MS,
  heldFor,
  holdNudge,
  releaseHolds,
  releaseNudge,
} from "./holds";

describe("held controls", () => {
  beforeEach(releaseHolds);

  it("start moving once they have been held a moment, and stop when let go", () => {
    holdNudge("forward", 1000);
    expect(heldFor(1000 + HOLD_MS - 1)).toEqual([]);
    expect(heldFor(1000 + HOLD_MS)).toEqual(["forward"]);
    expect(releaseNudge("forward", 1000 + HOLD_MS)).toBe(true);
    expect(heldFor(9000)).toEqual([]);
  });

  it("say a short press was a tap", () => {
    holdNudge("left", 0);
    expect(releaseNudge("left", HOLD_MS - 1)).toBe(false);
    expect(releaseNudge("left", 9000)).toBe(false);
  });

  it("do not start over while the key repeats", () => {
    holdNudge("in", 0);
    holdNudge("in", HOLD_MS - 10);
    expect(heldFor(HOLD_MS)).toEqual(["in"]);
  });
});
