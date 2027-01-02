import { useEffect, type RefObject } from "react";
import { ciudadStore } from "./ciudadStore";
import { LABELS_ID } from "./landmarks";
import { holePolygon, type WindowView } from "./viewer";

export const VEIL_ID = "ciudad-veil";

/** Darkens everything around the frame. */
export const VEIL_SOLID_ID = "ciudad-veil-solid";

/** As wide as the copy's column; `stageView` reads it. */
export const VEIL_COLUMN_ID = "ciudad-veil-column";

/**
 * Share of the viewport the frame fills when its surroundings go fully dark.
 */
const SOLID_AT = 0.45;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Only runs while the frame is on screen. `view` must be stable between
 * renders.
 */
export const useVeilHole = (
  ref: RefObject<HTMLElement | null>,
  enabled: boolean,
  view?: WindowView,
): void => {
  useEffect(() => {
    if (!enabled) return;
    const veil = document.getElementById(VEIL_ID);
    const solid = document.getElementById(VEIL_SOLID_ID);
    const labels = document.getElementById(LABELS_ID);
    const frame = ref.current;
    if (!veil || !frame) return;

    let raf = 0;
    let open = false;
    const close = () => {
      veil.style.clipPath = "";
      if (solid) {
        solid.style.clipPath = "";
        solid.style.opacity = "";
      }
      if (labels) labels.style.clipPath = "";
      ciudadStore.setFrame(null);
      open = false;
    };
    const update = () => {
      raf = 0;
      const r = frame.getBoundingClientRect();
      const vh = window.innerHeight;
      const onScreen =
        r.bottom > 0 && r.top < vh && r.right > 0 && r.left < window.innerWidth;
      if (!onScreen) {
        if (open) close();
        return;
      }
      const hole = holePolygon(r.left, r.top, r.right, r.bottom);
      veil.style.clipPath = hole;
      if (labels) {
        labels.style.clipPath = `inset(${r.top}px ${window.innerWidth - r.right}px ${vh - r.bottom}px ${r.left}px)`;
      }
      ciudadStore.setFrame({
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
        view,
      });
      if (solid) {
        const visible = Math.min(r.bottom, vh) - Math.max(r.top, 0);
        solid.style.clipPath = hole;
        solid.style.opacity = String(
          clamp01(visible / Math.min(r.height, vh * SOLID_AT)),
        );
      }
      open = true;
      // The reveal transition moves the frame without a scroll event.
      raf = requestAnimationFrame(update);
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(raf);
      close();
    };
  }, [ref, enabled, view]);
};
