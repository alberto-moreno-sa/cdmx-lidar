/**
 * Who gets the wheel over a frame on a scrolling page: the page, until the
 * cursor is moved over the frame. A mouse with a notched wheel has to press it
 * first.
 */

/** px moved since the page last scrolled */
const REACH_PX = 8;

export interface Claim {
  moved: (x: number, y: number) => void;
  pressed: () => void;
  scrolled: () => void;
  left: () => void;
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
