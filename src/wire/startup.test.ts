import { describe, expect, it } from "vitest";
import { frameWork } from "./startup";

describe("frameWork", () => {
  it("brings the traffic up as soon as the streets are in, ahead of the tiles that have landed", () => {
    expect(frameWork({ roads: true, traffic: false, pending: 5 })).toBe(
      "traffic",
    );
    expect(frameWork({ roads: true, traffic: false, pending: 0 })).toBe(
      "traffic",
    );
  });

  it("builds the tiles once the traffic is up, or while the streets are still on their way", () => {
    expect(frameWork({ roads: true, traffic: true, pending: 5 })).toBe("tiles");
    expect(frameWork({ roads: false, traffic: false, pending: 5 })).toBe(
      "tiles",
    );
  });

  it("has nothing to do when nothing has landed", () => {
    expect(frameWork({ roads: false, traffic: false, pending: 0 })).toBe(
      "none",
    );
    expect(frameWork({ roads: true, traffic: true, pending: 0 })).toBe("none");
  });
});
