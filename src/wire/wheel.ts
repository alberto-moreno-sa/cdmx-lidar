/** Firefox has no `wheelDeltaY`. */
export interface WheelLike {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  wheelDeltaY?: number;
}

/** px per line */
const LINE = 16;
/** px per notch, on a Mac turned slowly */
const SLOW_NOTCH = 4;
/** px per notch elsewhere */
const NOTCH = 60;
const NOTCH_TICKS = 120;

/**
 * True for a mouse wheel, false for a trackpad, which sends whole pixels. With
 * the page zoomed everything comes in fractions, and counts as a trackpad.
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

export const wheelPixels = (e: WheelLike): { x: number; y: number } => {
  const unit = e.deltaMode === 0 ? 1 : LINE;
  return { x: e.deltaX * unit, y: e.deltaY * unit };
};

/** `perPx` is a power of e. */
const WHEEL = { min: 30, max: 120, perPx: 0.0024 } as const;

export const wheelFactor = (e: WheelLike): number => {
  const { y } = wheelPixels(e);
  if (y === 0) return 1;
  const size = Math.min(WHEEL.max, Math.max(WHEEL.min, Math.abs(y)));
  return Math.exp(-Math.sign(y) * size * WHEEL.perPx);
};

/** Ctrl + mouse wheel sends big steps. */
const PINCH_MAX = 30;

/** Chrome and Firefox send −100 · ln(scale). */
export const pinchFactor = (e: WheelLike): number => {
  const { y } = wheelPixels(e);
  return Math.exp(-Math.min(PINCH_MAX, Math.max(-PINCH_MAX, y)) / 100);
};
