/**
 * wire/viewer.ts — The maths of the viewer frame: orbit, playhead, nudges.
 *
 * Inside the frame the camera that flies the page can be taken by hand: the
 * flight's pose for a point on the line is orbited around its own target
 * (`orbitPose`), the playhead walks the line in real time (`advancePlayhead`)
 * and the stage veil opens over the frame (`holePolygon`). Pure functions, no
 * DOM or three.js, so the canvas, the frame and vitest agree on every
 * number.
 */
import { CAMERA, stationIndex, type Pose, type Vec3 } from "./corridor";

export interface ViewerState {
  /** the frame is on screen and owns the camera */
  active: boolean;
  /** 0–1 along the flight line */
  t: number;
  /** radians around the target, positive counter-clockwise seen from above */
  yaw: number;
  /** radians added to the rig's elevation above the target */
  pitch: number;
  /** magnification: 1 is the flight's distance, 2 half of it */
  zoom: number;
  playing: boolean;
  /**
   * the visitor has taken the playhead — seeking, playing, a nudge, an
   * orbit — so the scroll no longer drives t
   */
  touched: boolean;
}

/**
 * Radians the viewer tilts the flight's camera down by when it takes it: the
 * flight looks from above the roofline; the viewer drops a little under it,
 * so the towers rise past the camera, and comes closer (VIEWER_ZOOM).
 */
export const VIEWER_PITCH = -0.04;

/** Magnification the viewer opens at: inside the city, under the towers. */
export const VIEWER_ZOOM = 1.25;

export const INITIAL_VIEWER: ViewerState = {
  active: false,
  t: 0,
  yaw: 0,
  pitch: VIEWER_PITCH,
  zoom: VIEWER_ZOOM,
  playing: false,
  touched: false,
};

/** Limits of the hand-held camera. */
export const ORBIT = {
  /** elevation over the target, radians: never under the roofline's edge */
  minElevation: 0.06,
  /** nor straight down, where the wire reads as a map */
  maxElevation: 1.32,
  minZoom: 0.5,
  maxZoom: 3,
  /** radians per CSS pixel dragged */
  yawPerPx: 0.005,
  pitchPerPx: 0.004,
} as const;

/** Seconds the playhead takes for the whole flight: 50 stations, 1.8 km. */
export const PLAY_SECONDS = 36;

const clamp = (v: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, v));

export const clamp01 = (v: number): number => clamp(v, 0, 1);

export const clampZoom = (zoom: number): number =>
  clamp(zoom, ORBIT.minZoom, ORBIT.maxZoom);

/** The rig's own elevation (corridor.ts), which `pitch` adds to. */
const BASE_ELEVATION = Math.atan2(
  CAMERA.up - CAMERA.targetZ,
  Math.hypot(CAMERA.back + CAMERA.ahead, CAMERA.side),
);

/**
 * Keep `pitch` where `orbitPose` can honour it, so a drag past a limit does
 * not wind up slack that the next drag has to unwind first.
 */
export const clampPitch = (pitch: number): number =>
  clamp(
    pitch,
    ORBIT.minElevation - BASE_ELEVATION,
    ORBIT.maxElevation - BASE_ELEVATION,
  );

/**
 * The flight's pose, turned by `yaw` around its target, tilted by `pitch`
 * and brought `zoom` times closer. The target never moves, so whatever the
 * visitor does the view stays on the avenue.
 */
export const orbitPose = (
  pose: Pose,
  yaw: number,
  pitch: number,
  zoom: number,
): Pose => {
  const [tx, ty, tz] = pose.target;
  const vx = pose.position[0] - tx;
  const vy = pose.position[1] - ty;
  const vz = pose.position[2] - tz;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const rx = vx * c - vy * s;
  const ry = vx * s + vy * c;
  const horizontal = Math.hypot(rx, ry);
  const distance = Math.hypot(horizontal, vz) / clampZoom(zoom);
  const elevation = clamp(
    Math.atan2(vz, horizontal) + pitch,
    ORBIT.minElevation,
    ORBIT.maxElevation,
  );
  const ux = horizontal > 0 ? rx / horizontal : 1;
  const uy = horizontal > 0 ? ry / horizontal : 0;
  const h = Math.cos(elevation) * distance;
  const position: Vec3 = [
    tx + ux * h,
    ty + uy * h,
    tz + Math.sin(elevation) * distance,
  ];
  return { position, target: pose.target };
};

/** Where the playhead is `dt` seconds later; it stops at the end of the line. */
export const advancePlayhead = (
  t: number,
  dt: number,
): { t: number; playing: boolean } => {
  const next = t + dt / PLAY_SECONDS;
  return next >= 1 ? { t: 1, playing: false } : { t: next, playing: true };
};

/** Pinch: the distance between two fingers scales the zoom they started at. */
export const pinchZoom = (
  zoom: number,
  startDistance: number,
  distance: number,
): number =>
  startDistance > 0 ? clampZoom(zoom * (distance / startDistance)) : zoom;

/** The flight station nearest `t`, as the HUD counts them: "23 / 49". */
export const playheadLabel = (t: number, count: number): string =>
  `${String(stationIndex(t, count)).padStart(2, "0")} / ${count - 1}`;

/** Zoom as the frame prints it: "1.0×", "2.5×". */
export const zoomLabel = (zoom: number): string => `${zoom.toFixed(1)}×`;

/**
 * A `clip-path` that paints the veil everywhere but inside the frame: the
 * viewport's outline, then the frame's, joined through the origin and filled
 * even-odd. Coordinates are viewport pixels, as `getBoundingClientRect` gives
 * them, which is what a fixed veil uses.
 */
export const holePolygon = (
  left: number,
  top: number,
  right: number,
  bottom: number,
): string => {
  const px = (v: number) => `${Math.round(v * 10) / 10}px`;
  const l = px(left);
  const t = px(top);
  const r = px(right);
  const b = px(bottom);
  return `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${l} ${t}, ${l} ${b}, ${r} ${b}, ${r} ${t}, ${l} ${t})`;
};

/** One press of a movement control: a station along the line, a turn, a tilt, a zoom step. */
export type Nudge =
  "back" | "forward" | "left" | "right" | "up" | "down" | "in" | "out";

/** Radians a turn moves the camera round its target: 12°, thirty presses a circle. */
export const TURN_STEP = Math.PI / 15;
/** Radians a tilt raises or lowers the camera: 4.5°. */
export const TILT_STEP = Math.PI / 40;
/** Factor a zoom step closes in by. */
export const ZOOM_STEP = 1.25;

/** A yaw kept in (-π, π], so a full circle of turns comes home. */
export const wrapYaw = (yaw: number): number =>
  Math.atan2(Math.sin(yaw), Math.cos(yaw));

/**
 * The change a movement control makes, for the store: the controls under
 * the frame and the arrow keys on it both press these. Moving goes a
 * station at a time along the flight line, in the frame's own count;
 * turning left takes the camera anticlockwise round its target, so the
 * view pans left; every press takes the camera from the scroll (touched)
 * and stops the flight.
 */
export const nudge = (
  viewer: ViewerState,
  what: Nudge,
  count: number,
): Partial<ViewerState> => {
  const last = Math.max(1, count - 1);
  const station = Math.round(viewer.t * last);
  const patch: Partial<ViewerState> = { playing: false, touched: true };
  switch (what) {
    case "back":
      return { ...patch, t: Math.max(0, station - 1) / last };
    case "forward":
      return { ...patch, t: Math.min(last, station + 1) / last };
    case "left":
      return { ...patch, yaw: wrapYaw(viewer.yaw + TURN_STEP) };
    case "right":
      return { ...patch, yaw: wrapYaw(viewer.yaw - TURN_STEP) };
    case "up":
      return { ...patch, pitch: clampPitch(viewer.pitch + TILT_STEP) };
    case "down":
      return { ...patch, pitch: clampPitch(viewer.pitch - TILT_STEP) };
    case "in":
      return { ...patch, zoom: clampZoom(viewer.zoom * ZOOM_STEP) };
    case "out":
      return { ...patch, zoom: clampZoom(viewer.zoom / ZOOM_STEP) };
  }
};

/**
 * The nudge a key on the frame makes, or null for any other key: the arrows
 * turn and step, Shift with up or down tilts, plus and minus zoom.
 */
export const keyNudge = (key: string, shift: boolean): Nudge | null => {
  switch (key) {
    case "ArrowLeft":
      return "left";
    case "ArrowRight":
      return "right";
    case "ArrowUp":
      return shift ? "up" : "forward";
    case "ArrowDown":
      return shift ? "down" : "back";
    case "+":
    case "=":
      return "in";
    case "-":
    case "_":
      return "out";
    default:
      return null;
  }
};

/**
 * How a window that leaves the camera with the scroll wants the view in it.
 * The camera flies for the whole screen; a window shows a part of that, so it
 * says where on it the camera should look and how much should fit.
 */
export interface WindowView {
  /** where the camera's axis falls across the window, 0 left to 1 right */
  x: number;
  /** and down it, 0 top to 1 bottom */
  y: number;
  /** scale of the view: below 1 more of the city fits */
  zoom: number;
  /** how much has to fit across the window, in screen heights: smaller than `zoom` when it takes that */
  span?: number;
}

/**
 * The view offset, in pixels, and the zoom that put the camera's axis where
 * `view` wants it in the window. They come in with how much of the window is
 * on screen, so it scrolls into view without a jump.
 */
export const windowView = (
  rect: { left: number; top: number; right: number; bottom: number },
  view: WindowView,
  w: number,
  h: number,
): { x: number; y: number; zoom: number } => {
  const height = rect.bottom - rect.top;
  const width = rect.right - rect.left;
  if (height <= 0 || width <= 0) return { x: 0, y: 0, zoom: 1 };
  const shown = clamp01(
    (Math.min(rect.bottom, h) - Math.max(rect.top, 0)) / Math.min(height, h),
  );
  const k = shown * shown * (3 - 2 * shown);
  const zoom = view.span
    ? Math.min(view.zoom, width / (h * view.span))
    : view.zoom;
  return {
    x: (w / 2 - (rect.left + width * view.x)) * k,
    y: (h / 2 - (rect.top + height * view.y)) * k,
    zoom: 1 + (zoom - 1) * k,
  };
};

/** On a wide screen without a column to clear, the flight looks at this share of the width. */
const WIDE_AXIS = 0.675;
/** …and beside a column, at least this share of what the column leaves. */
const CLEAR_AXIS = 0.3;
/** Pixels the veil takes to fade out past the column. */
const VEIL_FADE = 160;
/** The closing view never gets smaller than this. */
const MIN_CLOSING_ZOOM = 0.28;

/**
 * Where across the screen the camera's axis falls, in pixels, and at what
 * scale, on the page itself: the copy stands on the left, `column` pixels of
 * it counting its margin (0 where it runs over the city), so the flight
 * looks into what is left on the right. `closing` is how far into the finale
 * the camera is, and `span` how wide that view is in screen heights: it is
 * centred in the clear part of the screen, and made to fit it.
 */
export const stageView = (
  w: number,
  h: number,
  column: number,
  closing: number,
  span: number,
): { axis: number; zoom: number } => {
  const wide = w > h ? w * WIDE_AXIS : w / 2;
  if (column <= 0 || column >= w) return { axis: wide, zoom: 1 };
  const clear = w - column;
  const flying = Math.max(
    wide,
    column + Math.max(clear * CLEAR_AXIS, Math.min(VEIL_FADE, clear / 2)),
  );
  const left = column + Math.min(VEIL_FADE, clear) / 2;
  const fit = Math.min(1, Math.max(MIN_CLOSING_ZOOM, (w - left) / (span * h)));
  return {
    axis: flying + ((left + w) / 2 - flying) * closing,
    zoom: 1 + (fit - 1) * closing,
  };
};

/** Retina at 2 renders 4× the pixels; 1.5 keeps lines crisp for a third less. */
const MAX_RATIO = 1.5;
/**
 * …and never more pixels than a 1920 × 1080 screen takes at that: each one
 * costs some fifty bytes with its four samples, its depth and the copies the
 * browser hands on, and a 5K monitor has fifteen million of them.
 */
const MAX_PIXELS = 1920 * 1080 * MAX_RATIO * MAX_RATIO;

/** Device pixels a CSS pixel for a canvas `w` × `h` on a screen that has `device` of them. */
export const pixelRatio = (w: number, h: number, device: number): number =>
  Math.max(
    // Not below one: there the lines would come apart.
    Math.min(1, device),
    Math.min(device, MAX_RATIO, Math.sqrt(MAX_PIXELS / Math.max(1, w * h))),
  );

/** Pixels of the opaque part of the veil left over the canvas, so no seam shows. */
const COVER_LAP = 2;

/** How much of the screen's left the copy's column hides whole: whole pixels, and none where the copy runs over the city. */
export const coveredWidth = (w: number, column: number): number =>
  column > COVER_LAP && column < w ? Math.floor(column) - COVER_LAP : 0;
