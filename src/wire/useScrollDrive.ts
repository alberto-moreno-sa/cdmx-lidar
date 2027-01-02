import { useEffect } from "react";
import { ciudadStore } from "./ciudadStore";
import { HOLD_DRIFT, flightProgress, type Hold } from "./corridor";

/**
 * Document coordinates. Null when the section is no taller than the viewport.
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

/** `holdId` is the pinned section where the camera holds. */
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
