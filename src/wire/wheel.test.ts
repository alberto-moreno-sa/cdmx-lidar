import { describe, expect, it } from "vitest";
import { isNotched, pinchFactor, wheelFactor, type WheelLike } from "./wheel";

const wheel = (patch: Partial<WheelLike>): WheelLike => ({
  deltaX: 0,
  deltaY: 0,
  deltaMode: 0,
  ...patch,
});

describe("isNotched", () => {
  it("tells a mouse's wheel from two fingers on a trackpad", () => {
    // Chrome on Windows, a notch; Firefox, by lines; Chrome on a Mac, a slow notch.
    expect(isNotched(wheel({ deltaY: 100, wheelDeltaY: -120 }), 1)).toBe(true);
    expect(isNotched(wheel({ deltaY: 3, deltaMode: 1 }), 1)).toBe(true);
    expect(
      isNotched(wheel({ deltaY: 4.000244140625, wheelDeltaY: -12 }), 2),
    ).toBe(true);
    // A trackpad: whole pixels, small at first, often a little sideways.
    expect(isNotched(wheel({ deltaY: 1, wheelDeltaY: -3 }), 2)).toBe(false);
    expect(isNotched(wheel({ deltaY: 40, wheelDeltaY: -120 }), 2)).toBe(false);
    expect(isNotched(wheel({ deltaX: -2, deltaY: 120 }), 2)).toBe(false);
  });

  it("gives a zoomed page, whose pixels come in fractions, the benefit of the doubt", () => {
    expect(isNotched(wheel({ deltaY: 10.909, wheelDeltaY: -36 }), 2.2)).toBe(
      false,
    );
  });
});

describe("the zoom a wheel asks for", () => {
  it("closes in turning it up, by a bounded step", () => {
    expect(wheelFactor(wheel({ deltaY: -100 }))).toBeGreaterThan(1);
    expect(wheelFactor(wheel({ deltaY: 100 }))).toBeLessThan(1);
    expect(wheelFactor(wheel({ deltaY: -5000 }))).toBeLessThan(1.4);
    // A slow notch on a Mac still does something to see.
    expect(wheelFactor(wheel({ deltaY: -4 }))).toBeGreaterThan(1.05);
  });

  it("is the pinch's own scale on a trackpad", () => {
    expect(pinchFactor(wheel({ deltaY: -10 }))).toBeCloseTo(Math.exp(0.1), 9);
    expect(pinchFactor(wheel({ deltaY: 10 }))).toBeCloseTo(Math.exp(-0.1), 9);
    expect(pinchFactor(wheel({ deltaY: -900 }))).toBeLessThan(1.4);
  });
});
