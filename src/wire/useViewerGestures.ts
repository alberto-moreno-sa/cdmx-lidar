/**
 * wire/useViewerGestures.ts — The hand on the viewer: mouse, trackpad, touch
 * and keys.
 *
 * On a computer a drag turns the camera, two fingers on the trackpad move over
 * the city, and a pinch or the wheel zooms where the cursor is; Shift or the
 * right button makes a drag move, Option makes two fingers turn. On a touch
 * screen one finger turns, and two move, zoom and twist at once. The maths is
 * roam.ts's; this only reads the events, and writes the store.
 *
 * `roam` is for a page that is nothing but the viewer: its wheel, its keys and
 * both ways of a finger belong to the camera, wherever on the page they
 * happen. Without it, in a frame on a page that scrolls, a thumb still
 * scrolls, the page keeps the wheel until the cursor is brought to the frame
 * (claim.ts), and the keys only work with the focus in it. Controls laid over
 * such a frame would take the wheel and the keys with them: `area` is the
 * element that holds both.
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

/** A wheel event this long after the last starts a new gesture: a trackpad's glide is one with it. */
const GESTURE_GAP_MS = 250;

/** Safari's own pinch and twist on a trackpad. */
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

/** The key is for what has the focus: a field to write in, or a slider and its arrows. */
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
    /** Where the wheel, the trackpad and the keys are listened to. */
    const wide: HTMLElement | Window = roam ? window : (area?.current ?? el);
    // The page would zoom, scroll or go back a page with these: they have to
    // be cancelled, so the listeners cannot be passive (React's are).
    const taking = { signal, passive: false };

    // ── What a gesture does ───────────────────────────────────────────────
    /** Where on the frame `at` is, as roam.ts aims: the camera's axis falls on the frame's centre. */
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

    // ── Pointers ──────────────────────────────────────────────────────────
    const down = new Map<number, Point>();
    /** The two fingers' middle, distance and angle. */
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
    /** The drag that began with Shift or the other button moves the city. */
    let pulling = false;

    const onDown = (e: PointerEvent): void => {
      if (e.target instanceof Element && e.target.closest("button, a")) return;
      el.setPointerCapture(e.pointerId);
      down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      pulling = e.shiftKey || e.button > 0;
      last = down.size === 2 ? pair() : null;
    };
    const onMove = (e: PointerEvent): void => {
      // A mouse with nothing pressed is not dragging: a dialog, or the menu
      // of a Ctrl-click, can keep the release to itself.
      if (e.pointerType === "mouse" && e.buttons === 0)
        down.delete(e.pointerId);
      const prev = down.get(e.pointerId);
      if (!prev) {
        // A free cursor: tell the canvas where, so it can name the building.
        if (e.pointerType === "mouse")
          ciudadStore.setPointer({
            x: e.clientX,
            y: e.clientY,
            nx: (e.clientX / window.innerWidth) * 2 - 1,
            ny: -(e.clientY / window.innerHeight) * 2 + 1,
          });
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
      // Taking a finger over from a child of the frame is not letting it go.
      (e) => e.target === el && onUp(e),
      { signal },
    );
    el.addEventListener("pointerleave", onLeave, { signal });
    // The other button drags; its menu would come up at the end of it.
    el.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });
    // A thumb scrolls the page (`touch-action: pan-y`), but two fingers going
    // up or down would too, and take the pointers away from the city.
    const onTouch = (e: TouchEvent): void => {
      if (e.touches.length > 1 && e.cancelable) e.preventDefault();
    };
    el.addEventListener("touchstart", onTouch, taking);
    el.addEventListener("touchmove", onTouch, taking);

    /**
     * Whether the camera is the visitor's. A frame that has scrolled away can
     * still have the focus, or half of itself under the cursor: by then the
     * keys and the pinch are the page's again.
     */
    const isOurs = (): boolean => roam || ciudadStore.getViewer().active;

    // ── Wheel and trackpad ────────────────────────────────────────────────
    const claim = createClaim();
    if (wide instanceof HTMLElement) {
      const onHover = (e: PointerEvent): void => {
        if (e.pointerType === "mouse") claim.moved(e.clientX, e.clientY);
      };
      const onGone = (e: PointerEvent): void => {
        // Letting go of a button that held the pointer, Safari says it left
        // and came back, without moving.
        const r = wide.getBoundingClientRect();
        const isInside =
          e.clientX > r.left &&
          e.clientX < r.right &&
          e.clientY > r.top &&
          e.clientY < r.bottom;
        if (!isInside) claim.left();
      };
      // A finger presses too, on a laptop with both: it says nothing of where
      // the mouse is.
      const onPress = (e: PointerEvent): void => {
        if (e.pointerType === "mouse") claim.pressed();
      };
      wide.addEventListener("pointermove", onHover, { signal });
      wide.addEventListener("pointerdown", onPress, { signal });
      wide.addEventListener("pointerleave", onGone, { signal });
    }
    /** Whether the page keeps this turn of the wheel. */
    const isPages = (e: WheelEvent): boolean => {
      if (roam) return false;
      if (!claim.has(notched)) {
        claim.scrolled();
        return true;
      }
      // Already scrolling the page: a browser asks only at the start.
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
      // The fingers move the city by what a page would have scrolled.
      const { x, y } = wheelPixels(e);
      (e.altKey ? turn : pull)(-x, -y);
    };
    wide.addEventListener("wheel", onWheel as EventListener, taking);

    // Safari's trackpad pinch comes as its own events. On a touch screen it
    // sends them too, on top of the pointers': there they are only cancelled,
    // or the page would zoom under the city.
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

    // ── Keys ──────────────────────────────────────────────────────────────
    /** What each key that is down is holding, by its place on the keyboard: Shift can change its letter meanwhile. */
    const keys = new Map<string, Nudge>();
    const letGo = (): void => {
      keys.clear();
      releaseHolds();
    };
    const onKeyDown = (event: Event): void => {
      const e = event as KeyboardEvent;
      // With ⌘ down a Mac never says the other key came up.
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
