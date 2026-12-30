import { describe, expect, it } from "vitest";
import { createClaim } from "./claim";

const NOTCHED = true;
const TRACKPAD = false;

describe("createClaim", () => {
  it("leaves the page its scroll when the frame comes under a cursor that rests", () => {
    const claim = createClaim();
    claim.moved(700, 400);
    // The browser repeats the cursor's place as the page goes by under it.
    for (let i = 0; i < 20; i++) {
      claim.scrolled();
      claim.moved(700, 400);
    }
    expect(claim.has(TRACKPAD)).toBe(false);
  });

  it("takes the two fingers once the cursor has been brought to the city", () => {
    const claim = createClaim();
    claim.moved(700, 400);
    claim.moved(706, 400);
    expect(claim.has(TRACKPAD)).toBe(false);
    claim.moved(706, 404);
    expect(claim.has(TRACKPAD)).toBe(true);
  });

  it("does not add up the tremble of a cursor between two turns of the page", () => {
    const claim = createClaim();
    claim.moved(700, 400);
    for (let i = 1; i < 10; i++) {
      claim.moved(700 + (i % 2) * 3, 400);
      claim.scrolled();
    }
    expect(claim.has(TRACKPAD)).toBe(false);
  });

  it("asks more of a mouse's wheel: a press on the city", () => {
    const claim = createClaim();
    claim.moved(0, 0);
    claim.moved(500, 300);
    expect(claim.has(NOTCHED)).toBe(false);
    claim.pressed();
    expect(claim.has(NOTCHED)).toBe(true);
    expect(claim.has(TRACKPAD)).toBe(true);
  });

  it("gives it all back when the cursor leaves", () => {
    const claim = createClaim();
    claim.pressed();
    claim.moved(0, 0);
    claim.moved(500, 300);
    claim.left();
    expect(claim.has(NOTCHED)).toBe(false);
    expect(claim.has(TRACKPAD)).toBe(false);
    // Nor does coming back somewhere else count as having gone there.
    claim.moved(900, 100);
    expect(claim.has(TRACKPAD)).toBe(false);
  });
});
