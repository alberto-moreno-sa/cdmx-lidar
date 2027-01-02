/**
 * With `roam` the viewer is the whole page and takes every input. Otherwise the
 * page keeps the wheel until claim.ts hands it over, and the keys need the
 * focus inside `area`, the element that holds the frame and its controls.
 */
import { useEffect, type RefObject } from "react";
import { ciudadStore } from "./ciudadStore";
import { createClaim } from "./claim";
import { holdNudge, releaseHolds, releaseNudge } from "./holds";
import {
  dragCity,
  keyNudge,
  nudge,
  turnCity,
  zoomAt,
  type Aim,
  type Nudge,
} from "./roam";
import { ORBIT } from "./viewer";
import { isNotched, pinchFactor, wheelFactor, wheelPixels } from "./wheel";

/** Longer than the gaps in a trackpad's glide. */
const GESTURE_GAP_MS = 250;

/** Safari only. */
interface SafariGesture extends UIEvent {
  readonly scale: number;
  readonly rotation: number;
  readonly clientX: number;
  readonly clientY: number;
}

interface Point {
  x: number;
  y: number;
}

/** Fields, and sliders with their arrows, keep the key. */
const isTaken = ({ target, key }: KeyboardEvent): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) ||
    (key.startsWith("Arrow") && target.closest('[role="slider"]') !== null));

export const useViewerGestures = (
  ref: RefObject<HTMLElement | null>,
  {
    enabled,
    roam = false,
    area,
  }: {
    enabled: boolean;
    roam?: boolean;
    area?: RefObject<HTMLElement | null>;
  },
): void => {
  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return;
    const controller = new AbortController();
    const { signal } = controller;
    const wide: HTMLElement | Window = roam ? window : (area?.current ?? el);
    // Not passive: these have to be cancelled.
    const taking = { signal, passive: false };

    const aimAt = (at: Point): Aim => {
      const f = ciudadStore.getFrame() ?? el.getBoundingClientRect();
      const half = window.innerHeight / 2;
      return {
        x: (at.x - (f.left + f.right) / 2) / half,
        y: ((f.top + f.bottom) / 2 - at.y) / half,
      };
    };
    const zoomBy = (factor: number, at: Point): void => {
      const path = ciudadStore.getPath();
      const v = ciudadStore.getViewer();
      if (path) ciudadStore.steer(zoomAt(v, path, v.zoom * factor, aimAt(at)));
    };
    const pull = (dx: number, dy: number): void => {
      const path = ciudadStore.getPath();
      const v = ciudadStore.getViewer();
      if (path && (dx !== 0 || dy !== 0))
        ciudadStore.steer(dragCity(v, path, dx, dy, window.innerHeight));
    };
    const turn = (dx: number, dy: number): void => {
      if (dx !== 0 || dy !== 0)
        ciudadStore.steer(turnCity(ciudadStore.getViewer(), dx, dy));
    };

    const down = new Map<number, Point>();
    const pair = (): Point & { d: number; a: number } => {
      const [p, q] = [...down.values()];
      return {
        x: (p.x + q.x) / 2,
        y: (p.y + q.y) / 2,
        d: Math.hypot(q.x - p.x, q.y - p.y),
        a: Math.atan2(q.y - p.y, q.x - p.x),
      };
    };
    let last: ReturnType<typeof pair> | null = null;
    let pulling = false;

    const onDown = (e: PointerEvent): void => {
      if (e.target instanceof Element && e.target.closest("button, a")) return;
      el.setPointerCapture(e.pointerId);
      down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      pulling = e.shiftKey || e.button > 0;
      last = down.size === 2 ? pair() : null;
    };
    const onMove = (e: PointerEvent): void => {
      // The release can be lost to a dialog or a context menu.
      if (e.pointerType === "mouse" && e.buttons === 0)
        down.delete(e.pointerId);
      const prev = down.get(e.pointerId);
      if (!prev) {
        if (e.pointerType === "mouse") {
          // Without the scrollbar, like the canvas.
          const { clientWidth, clientHeight } = document.documentElement;
          ciudadStore.setPointer({
            x: e.clientX,
            y: e.clientY,
            nx: (e.clientX / clientWidth) * 2 - 1,
            ny: -(e.clientY / clientHeight) * 2 + 1,
          });
        }
        return;
      }
      ciudadStore.setPointer(null);
      const at = { x: e.clientX, y: e.clientY };
      down.set(e.pointerId, at);
      if (down.size === 2 && last) {
        const now = pair();
        pull(now.x - last.x, now.y - last.y);
        const twist = Math.atan2(
          Math.sin(now.a - last.a),
          Math.cos(now.a - last.a),
        );
        turn(-twist / ORBIT.yawPerPx, 0);
        if (last.d > 0) zoomBy(now.d / last.d, now);
        last = now;
        return;
      }
      if (down.size > 1) return;
      (pulling ? pull : turn)(at.x - prev.x, at.y - prev.y);
    };
    const onUp = (e: PointerEvent): void => {
      down.delete(e.pointerId);
      last = down.size === 2 ? pair() : null;
      if (el.hasPointerCapture(e.pointerId))
        el.releasePointerCapture(e.pointerId);
    };
    const onLeave = (): void => {
      ciudadStore.setPointer(null);
      ciudadStore.setHover(null);
    };
    el.addEventListener("pointerdown", onDown, { signal });
    el.addEventListener("pointermove", onMove, { signal });
    el.addEventListener("pointerup", onUp, { signal });
    el.addEventListener("pointercancel", onUp, { signal });
    el.addEventListener(
      "lostpointercapture",
      // Not when a child of the frame hands its pointer over.
      (e) => e.target === el && onUp(e),
      { signal },
    );
    el.addEventListener("pointerleave", onLeave, { signal });
    el.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });
    // `touch-action: pan-y` would let two fingers scroll the page.
    const onTouch = (e: TouchEvent): void => {
      if (e.touches.length > 1 && e.cancelable) e.preventDefault();
    };
    el.addEventListener("touchstart", onTouch, taking);
    el.addEventListener("touchmove", onTouch, taking);

    /** A frame scrolled away can keep the focus or the cursor. */
    const isOurs = (): boolean => roam || ciudadStore.getViewer().active;

    const claim = createClaim();
    if (wide instanceof HTMLElement) {
      const onHover = (e: PointerEvent): void => {
        if (e.pointerType === "mouse") claim.moved(e.clientX, e.clientY);
      };
      const onGone = (e: PointerEvent): void => {
        // Safari fires pointerleave when a captured pointer is released, with
        // the cursor still inside.
        const r = wide.getBoundingClientRect();
        const isInside =
          e.clientX > r.left &&
          e.clientX < r.right &&
          e.clientY > r.top &&
          e.clientY < r.bottom;
        if (!isInside) claim.left();
      };
      // Touch says nothing about where the mouse is.
      const onPress = (e: PointerEvent): void => {
        if (e.pointerType === "mouse") claim.pressed();
      };
      wide.addEventListener("pointermove", onHover, { signal });
      wide.addEventListener("pointerdown", onPress, { signal });
      wide.addEventListener("pointerleave", onGone, { signal });
    }
    const isPages = (e: WheelEvent): boolean => {
      if (roam) return false;
      if (!claim.has(notched)) {
        claim.scrolled();
        return true;
      }
      // The page is already scrolling.
      return !e.cancelable;
    };
    let lastWheel = -Infinity;
    let notched = false;
    const onWheel = (e: WheelEvent): void => {
      if (!isOurs()) {
        claim.left();
        return;
      }
      if (!e.ctrlKey) {
        if (e.timeStamp - lastWheel > GESTURE_GAP_MS)
          notched = isNotched(e, window.devicePixelRatio);
        lastWheel = e.timeStamp;
        if (isPages(e)) return;
      }
      e.preventDefault();
      ciudadStore.setPointer(null);
      const at = { x: e.clientX, y: e.clientY };
      if (e.ctrlKey) {
        zoomBy(pinchFactor(e), at);
        return;
      }
      if (notched) {
        zoomBy(wheelFactor(e), at);
        return;
      }
      const { x, y } = wheelPixels(e);
      (e.altKey ? turn : pull)(-x, -y);
    };
    wide.addEventListener("wheel", onWheel as EventListener, taking);

    // On touch, Safari sends these on top of the pointer events: just cancel
    // them.
    let scale = 1;
    let rotation = 0;
    const onGesture = (event: Event): void => {
      if (!isOurs()) return;
      event.preventDefault();
      const e = event as SafariGesture;
      if (e.type === "gesturechange" && down.size === 0 && e.scale > 0) {
        zoomBy(e.scale / scale, { x: e.clientX, y: e.clientY });
        turn(-((e.rotation - rotation) * Math.PI) / 180 / ORBIT.yawPerPx, 0);
      }
      scale = e.type === "gesturechange" ? e.scale : 1;
      rotation = e.type === "gesturechange" ? e.rotation : 0;
    };
    for (const type of ["gesturestart", "gesturechange", "gestureend"])
      wide.addEventListener(type, onGesture, taking);

    /** By `code`: Shift changes the letter of a key that is down. */
    const keys = new Map<string, Nudge>();
    const letGo = (): void => {
      keys.clear();
      releaseHolds();
    };
    const onKeyDown = (event: Event): void => {
      const e = event as KeyboardEvent;
      // macOS sends no keyup while ⌘ is down.
      if (e.metaKey || e.ctrlKey || e.altKey) {
        letGo();
        return;
      }
      if (e.defaultPrevented || isTaken(e) || !isOurs()) return;
      const what = keyNudge(e.key, e.shiftKey);
      if (!what) return;
      e.preventDefault();
      if (keys.get(e.code) === what) return;
      const before = keys.get(e.code);
      if (before) releaseNudge(before);
      keys.set(e.code, what);
      holdNudge(what);
      ciudadStore.steer(
        nudge(ciudadStore.getViewer(), what, ciudadStore.getPath()),
      );
    };
    const onKeyUp = (e: KeyboardEvent): void => {
      const what = keys.get(e.code);
      if (!what) return;
      keys.delete(e.code);
      if (![...keys.values()].includes(what)) releaseNudge(what);
    };
    wide.addEventListener("keydown", onKeyDown, { signal });
    window.addEventListener("keyup", onKeyUp, { signal });
    window.addEventListener("blur", letGo, { signal });

    return () => {
      controller.abort();
      letGo();
    };
  }, [ref, enabled, roam, area]);
};
