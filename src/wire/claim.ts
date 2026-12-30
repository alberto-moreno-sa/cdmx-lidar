/**
 * wire/claim.ts — Whose the wheel is, over a frame on a page that scrolls.
 *
 * Both want it: two fingers move the city, and they also scroll the page past
 * it. A frame that always took them would stop every visitor on their way
 * down, and one that never did would not answer a trackpad. So the page keeps
 * the wheel while the frame only passes under a resting cursor, and the city
 * takes it once the cursor has been brought to it, until it leaves.
 *
 * A mouse is moved all the time, and its wheel is the only way down the page
 * for the hand that holds it: that one has to press the city first.
 */

/** How far the cursor goes over the frame, px, since the page last scrolled, before it was brought there. */
const REACH_PX = 8;

export interface Claim {
  /** The cursor is over the frame, here in the window: a scroll repeats the place, and does not count. */
  moved: (x: number, y: number) => void;
  /** Something in the frame was pressed. */
  pressed: () => void;
  /** The page took a turn of the wheel. */
  scrolled: () => void;
  /** The cursor, or the frame, has gone. */
  left: () => void;
  /** Whether the wheel is the city's. */
  has: (notched: boolean) => boolean;
}

export const createClaim = (): Claim => {
  let at: readonly [number, number] | null = null;
  let reach = 0;
  let hand = false;
  return {
    moved: (x, y) => {
      if (at) reach += Math.hypot(x - at[0], y - at[1]);
      at = [x, y];
    },
    pressed: () => {
      hand = true;
    },
    scrolled: () => {
      reach = 0;
    },
    left: () => {
      at = null;
      reach = 0;
      hand = false;
    },
    has: (notched) => hand || (!notched && reach >= REACH_PX),
  };
};
