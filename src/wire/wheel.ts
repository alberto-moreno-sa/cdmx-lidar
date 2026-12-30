/**
 * wire/wheel.ts — What a `wheel` event means to the viewer.
 *
 * Browsers send the same event for a mouse's wheel and for two fingers on a
 * trackpad, and mark a trackpad's pinch with `ctrlKey`. The viewer needs them
 * apart: two fingers move the city, a wheel and a pinch zoom it.
 */

/** The part of a WheelEvent read here; `wheelDeltaY` is not standard, but every browser but Firefox has it. */
export interface WheelLike {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  wheelDeltaY?: number;
}

/** Pixels a line of `deltaMode` 1 stands for. */
const LINE = 16;
/** A notch of a mouse's wheel is at least this many pixels, on a Mac turned slowly… */
const SLOW_NOTCH = 4;
/** …and this many anywhere else. */
const NOTCH = 60;
/** What `wheelDelta` counts a notch as. */
const NOTCH_TICKS = 120;

/**
 * Whether the first event of a gesture comes from a wheel with notches. A
 * trackpad speaks in whole pixels, starting with one or two; a wheel in lines,
 * in whole notches, or, on a Mac, in fractions of a pixel. A page zoomed in
 * the browser gets everything in fractions, so there it is taken for a
 * trackpad: moving when zooming was meant is the lesser surprise.
 */
export const isNotched = (e: WheelLike, devicePixelRatio: number): boolean => {
  if (e.deltaMode !== 0) return true;
  if (e.deltaX !== 0) return false;
  const size = Math.abs(e.deltaY);
  if (size >= NOTCH && Math.abs(e.wheelDeltaY ?? 0) % NOTCH_TICKS === 0)
    return true;
  return (
    size >= SLOW_NOTCH &&
    !Number.isInteger(e.deltaY) &&
    Number.isInteger(devicePixelRatio)
  );
};

/** The event's own pixels, whatever it counts in. */
export const wheelPixels = (e: WheelLike): { x: number; y: number } => {
  const unit = e.deltaMode === 0 ? 1 : LINE;
  return { x: e.deltaX * unit, y: e.deltaY * unit };
};

/** Pixels one event of a wheel counts as, whatever it says, and the zoom a pixel makes, as a power of e. */
const WHEEL = { min: 30, max: 120, perPx: 0.0024 } as const;

/** How many times closer a turn of the wheel brings the camera. */
export const wheelFactor = (e: WheelLike): number => {
  const { y } = wheelPixels(e);
  if (y === 0) return 1;
  const size = Math.min(WHEEL.max, Math.max(WHEEL.min, Math.abs(y)));
  return Math.exp(-Math.sign(y) * size * WHEEL.perPx);
};

/** The most one event of a pinch may ask for: Ctrl with a mouse's wheel comes in big steps. */
const PINCH_MAX = 30;

/** How many times closer a trackpad's pinch brings the camera: Chrome and Firefox send −100 · ln(scale). */
export const pinchFactor = (e: WheelLike): number => {
  const { y } = wheelPixels(e);
  return Math.exp(-Math.min(PINCH_MAX, Math.max(-PINCH_MAX, y)) / 100);
};
