import { useEffect } from "react";
import { ciudadStore } from "./ciudadStore";
import { HOLD_DRIFT, flightProgress, type Hold } from "./corridor";

/**
 * The hold for a pinned section: a track taller than the viewport with a
 * 100vh sticky stage, so the camera holds while the section's top is above
 * the viewport and its bottom still below it. `top` and `height` are the
 * section's viewport rectangle and `scrollY` the current scroll, so the
 * range is in document coordinates. Null when the section is no taller than
 * the viewport — without JavaScript or under reduced motion it is short and
 * there is nothing to hold.
 */
export const holdRange = (
  top: number,
  height: number,
  scrollY: number,
  viewportHeight: number,
): Hold | null => {
  const start = top + scrollY;
  const end = start + height - viewportHeight;
  return end > start ? { start, end, drift: HOLD_DRIFT } : null;
};

const holdFor = (
  holdId: string | undefined,
  viewportHeight: number,
): Hold | null => {
  if (!holdId) return null;
  const el = document.getElementById(holdId);
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  return holdRange(rect.top, rect.height, window.scrollY, viewportHeight);
};

/**
 * Publish document scroll progress to the store, at most once a frame.
 *
 * A passive listener plus requestAnimationFrame is the whole scroll library:
 * the browser batches wheel events, we coalesce them to one store write, and
 * the canvas picks the value up in its own loop. `holdId` names the pinned
 * section where the camera holds (on alberthiggs.com, the taco's station);
 * without it, or without the element, the flight is plain.
 */
export const useScrollDrive = ({ holdId }: { holdId?: string } = {}): void => {
  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const doc = document.documentElement;
      const vh = window.innerHeight;
      ciudadStore.setProgress(
        flightProgress(
          window.scrollY,
          doc.scrollHeight,
          vh,
          holdFor(holdId, vh),
        ),
      );
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    update();
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(raf);
      ciudadStore.setProgress(0);
    };
  }, [holdId]);
};
