import type { Nudge } from "./roam";

/** ms */
export const HOLD_MS = 180;

const held = new Map<Nudge, number>();

/** Repeated keydowns are ignored. */
export const holdNudge = (what: Nudge, now = performance.now()): void => {
  if (!held.has(what)) held.set(what, now);
};

/** True if it had been moving the camera, false for a tap. */
export const releaseNudge = (what: Nudge, now = performance.now()): boolean => {
  const since = held.get(what);
  held.delete(what);
  return since !== undefined && now - since >= HOLD_MS;
};

export const releaseHolds = (): void => held.clear();

export const heldFor = (now: number): Nudge[] =>
  held.size === 0
    ? []
    : [...held].filter(([, at]) => now - at >= HOLD_MS).map(([what]) => what);
