import {
  CAMERA,
  stationIndex,
  type Pose,
  type Vec2,
  type Vec3,
} from "./corridor";

export interface ViewerState {
  active: boolean;
  /** 0–1 along the flight */
  t: number;
  /** metres east and north of the line */
  pan: Vec2;
  /** radians, counter-clockwise from above */
  yaw: number;
  /** radians over the rig's own elevation */
  pitch: number;
  /** 1 is the flight's distance, 2 is half */
  zoom: number;
  playing: boolean;
  /** the visitor has taken the playhead from the scroll */
  touched: boolean;
}

/** radians */
export const VIEWER_PITCH = -0.04;

export const VIEWER_ZOOM = 1.25;

export const INITIAL_VIEWER: ViewerState = {
  active: false,
  t: 0,
  pan: [0, 0],
  yaw: 0,
  pitch: VIEWER_PITCH,
  zoom: VIEWER_ZOOM,
  playing: false,
  touched: false,
};

export const ORBIT = {
  /** radians */
  minElevation: 0.06,
  /** straight down, the wire reads as a map */
  maxElevation: 1.32,
  minZoom: 0.5,
  maxZoom: 3,
  /** radians per CSS px */
  yawPerPx: 0.005,
  pitchPerPx: 0.004,
} as const;

export const PLAY_SECONDS = 36;

const clamp = (v: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, v));

export const clamp01 = (v: number): number => clamp(v, 0, 1);

export const clampZoom = (zoom: number): number =>
  clamp(zoom, ORBIT.minZoom, ORBIT.maxZoom);

const BASE_ELEVATION = Math.atan2(
  CAMERA.up - CAMERA.targetZ,
  Math.hypot(CAMERA.back + CAMERA.ahead, CAMERA.side),
);

/** Stops at the limits, so a drag past them leaves no slack. */
export const clampPitch = (pitch: number): number =>
  clamp(
    pitch,
    ORBIT.minElevation - BASE_ELEVATION,
    ORBIT.maxElevation - BASE_ELEVATION,
  );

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

export const advancePlayhead = (
  t: number,
  dt: number,
): { t: number; playing: boolean } => {
  const next = t + dt / PLAY_SECONDS;
  return next >= 1 ? { t: 1, playing: false } : { t: next, playing: true };
};

/** "23 / 49" */
export const playheadLabel = (t: number, count: number): string =>
  `${String(stationIndex(t, count)).padStart(2, "0")} / ${count - 1}`;

/** clip-path with the frame cut out, in viewport pixels. */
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

/** For a window that leaves the camera with the scroll. */
export interface WindowView {
  /** 0 left, 1 right */
  x: number;
  /** 0 top, 1 bottom */
  y: number;
  /** below 1 more of the city fits */
  zoom: number;
  /** screen heights that have to fit across */
  span?: number;
}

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

/** Share of the width, without a column. */
const WIDE_AXIS = 0.675;
/** Share of what the column leaves. */
const CLEAR_AXIS = 0.3;
/** px */
const VEIL_FADE = 160;
const MIN_CLOSING_ZOOM = 0.28;

/**
 * `column`: px of copy at the left. `closing`: 0–1 into the finale. `span`:
 * width of the closing view, in screen heights.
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

/** At 2, a retina screen renders 4× the pixels. */
const MAX_RATIO = 1.5;
/** ~50 bytes a pixel with multisampling, and a 5K monitor has 15 million. */
const MAX_PIXELS = 1920 * 1080 * MAX_RATIO * MAX_RATIO;

export const pixelRatio = (w: number, h: number, device: number): number =>
  Math.max(
    // Below one the lines break up.
    Math.min(1, device),
    Math.min(device, MAX_RATIO, Math.sqrt(MAX_PIXELS / Math.max(1, w * h))),
  );

/** px, hides the seam */
const COVER_LAP = 2;

export const coveredWidth = (w: number, column: number): number =>
  column > COVER_LAP && column < w ? Math.floor(column) - COVER_LAP : 0;
