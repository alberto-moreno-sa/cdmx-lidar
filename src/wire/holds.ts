/**
 * wire/holds.ts — The movement controls being held down.
 *
 * A tap on a control is a step (`nudge`); held, the camera keeps moving until
 * it is let go. The keys and the buttons write here and the canvas reads it in
 * its own loop, so the motion is as even as the frames are and does not depend
 * on how fast a keyboard repeats.
 */
import type { Nudge } from "./roam";

/** Milliseconds a control is held before the camera starts to move by itself. */
export const HOLD_MS = 180;

const held = new Map<Nudge, number>();

/** The control is down; again while it already is, as a repeating key says it, changes nothing. */
export const holdNudge = (what: Nudge, now = performance.now()): void => {
  if (!held.has(what)) held.set(what, now);
};

/** The control is up; true if it had been moving the camera, false if it was a tap. */
export const releaseNudge = (what: Nudge, now = performance.now()): boolean => {
  const since = held.get(what);
  held.delete(what);
  return since !== undefined && now - since >= HOLD_MS;
};

/** Everything up: the page lost the keyboard, or the viewer the camera. */
export const releaseHolds = (): void => held.clear();

/** The controls moving the camera at `now`. */
export const heldFor = (now: number): Nudge[] =>
  held.size === 0
    ? []
    : [...held].filter(([, at]) => now - at >= HOLD_MS).map(([what]) => what);
