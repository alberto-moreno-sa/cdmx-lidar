import {
  cameraPose,
  lineUntil,
  stationAt,
  type FlightPath,
  type Pose,
  type Vec2,
} from "./corridor";
import {
  ORBIT,
  clamp01,
  clampPitch,
  clampZoom,
  orbitPose,
  type ViewerState,
} from "./viewer";

export const NO_PAN: Vec2 = [0, 0];

/** Vertical, in degrees. */
export const FOV = 48;
const HALF_VIEW = Math.tan((FOV * Math.PI) / 360);

/** metres */
const LOOSE_MARGIN = 800;
/**
 * Caps how fast the city moves when pulled: a low camera sees the ground edge
 * on.
 */
const MAX_FORESHORTENING = 3;
/** Camera distances. */
const AIM_REACH = 2.2;

export const viewerPose = (
  v: ViewerState,
  path: FlightPath,
  origin: Vec2,
): Pose => {
  const { position: p, target: q } = orbitPose(
    cameraPose(v.t, path, origin),
    v.yaw,
    v.pitch,
    v.zoom,
  );
  const [x, y] = v.pan;
  return {
    position: [p[0] + x, p[1] + y, p[2]],
    target: [q[0] + x, q[1] + y, q[2]],
  };
};

/** Projected metres. */
export const viewerPlace = (v: ViewerState, path: FlightPath): Vec2 => {
  const [x, y] = stationAt(v.t, path.stations);
  return [x + v.pan[0], y + v.pan[1]];
};

/** Radians clockwise from north. */
export const viewerBearing = (v: ViewerState, path: FlightPath): number => {
  const [x, y] = sightOf(v, path).ahead;
  return Math.atan2(x, y);
};

interface Sight {
  ahead: Vec2;
  right: Vec2;
  /** metres */
  distance: number;
  sin: number;
  cos: number;
  position: Pose["position"];
  target: Pose["target"];
}

const sightOf = (v: ViewerState, path: FlightPath): Sight => {
  const { position, target } = viewerPose(v, path, path.stations[0]);
  const x = target[0] - position[0];
  const y = target[1] - position[1];
  const flat = Math.hypot(x, y) || 1;
  const distance = Math.hypot(flat, target[2] - position[2]);
  const ahead: Vec2 = [x / flat, y / flat];
  return {
    ahead,
    right: [ahead[1], -ahead[0]],
    distance,
    sin: (position[2] - target[2]) / distance,
    cos: flat / distance,
    position,
    target,
  };
};

const clamp = (v: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, v));

/** Projected metres. */
const boundsOf = (path: FlightPath): { min: Vec2; max: Vec2 } => {
  if (path.bounds) return path.bounds;
  const xs = path.stations.map((s) => s[0]);
  const ys = path.stations.map((s) => s[1]);
  return {
    min: [Math.min(...xs) - LOOSE_MARGIN, Math.min(...ys) - LOOSE_MARGIN],
    max: [Math.max(...xs) + LOOSE_MARGIN, Math.max(...ys) + LOOSE_MARGIN],
  };
};

/**
 * Clamps the target to the city and moves the playhead along with it, except
 * past `lineUntil`.
 */
const settle = (
  v: ViewerState,
  pan: Vec2,
  path: FlightPath,
): Pick<ViewerState, "t" | "pan"> => {
  const [ox, oy] = path.stations[0];
  const { target } = cameraPose(v.t, path, path.stations[0]);
  const { min, max } = boundsOf(path);
  const tx = target[0] + ox;
  const ty = target[1] + oy;
  const x = clamp(tx + pan[0], min[0], max[0]) - tx;
  const y = clamp(ty + pan[1], min[1], max[1]) - ty;

  const until = lineUntil(path);
  if (v.t > until) return { t: v.t, pan: [x, y] };
  const [ax, ay] = path.stations[0];
  const [bx, by] = path.stations[path.stations.length - 1];
  const length2 = (bx - ax) ** 2 + (by - ay) ** 2;
  if (length2 === 0) return { t: v.t, pan: [x, y] };
  const t = clamp(v.t + (x * (bx - ax) + y * (by - ay)) / length2, 0, until);
  const [fx, fy] = stationAt(v.t, path.stations);
  const [gx, gy] = stationAt(t, path.stations);
  return { t, pan: [x + fx - gx, y + fy - gy] };
};

export const travel = (
  v: ViewerState,
  path: FlightPath,
  right: number,
  ahead: number,
): Pick<ViewerState, "t" | "pan"> => {
  const s = sightOf(v, path);
  return settle(
    v,
    [
      v.pan[0] + s.ahead[0] * ahead + s.right[0] * right,
      v.pan[1] + s.ahead[1] * ahead + s.right[1] * right,
    ],
    path,
  );
};

/** Any manual move stops the flight. */
const TAKEN = { playing: false, touched: true } as const;

/** Pixels on a screen `h` high; down brings the city closer. */
export const dragCity = (
  v: ViewerState,
  path: FlightPath,
  dx: number,
  dy: number,
  h: number,
): Partial<ViewerState> => {
  const s = sightOf(v, path);
  const metres = (2 * s.distance * HALF_VIEW) / Math.max(1, h);
  return {
    ...TAKEN,
    ...travel(
      v,
      path,
      -dx * metres,
      (dy * metres) / Math.max(s.sin, 1 / MAX_FORESHORTENING),
    ),
  };
};

export const turnCity = (
  v: ViewerState,
  dx: number,
  dy: number,
): Partial<ViewerState> => ({
  yaw: wrapYaw(v.yaw - dx * ORBIT.yawPerPx),
  pitch: clampPitch(v.pitch + dy * ORBIT.pitchPerPx),
  touched: true,
});

/** Half screen heights from the frame's centre, y up. */
export interface Aim {
  x: number;
  y: number;
}

/** Zooms towards the point under `aim`. */
export const zoomAt = (
  v: ViewerState,
  path: FlightPath,
  zoom: number,
  aim?: Aim,
): Partial<ViewerState> => {
  const next = clampZoom(zoom);
  const k = 1 - clampZoom(v.zoom) / next;
  if (!aim || k === 0) return { zoom: next, touched: true };
  const s = sightOf(v, path);
  const x = aim.x * HALF_VIEW;
  const y = aim.y * HALF_VIEW;
  const ahead = s.cos + s.sin * y;
  const down = s.sin - s.cos * y;
  const flat = Math.hypot(ahead, x) || 1;
  const reach = s.distance * AIM_REACH;
  const height = s.position[2] - s.target[2];
  const far = down > 0 ? Math.min(reach, (height / down) * flat) : reach;
  const [a, r] = [(ahead / flat) * far, (x / flat) * far];
  const gx = s.position[0] + s.ahead[0] * a + s.right[0] * r;
  const gy = s.position[1] + s.ahead[1] * a + s.right[1] * r;
  return {
    zoom: next,
    touched: true,
    ...settle(
      v,
      [v.pan[0] + (gx - s.target[0]) * k, v.pan[1] + (gy - s.target[1]) * k],
      path,
    ),
  };
};

export const returnTo = (t: number): Partial<ViewerState> => ({
  ...TAKEN,
  t: clamp01(t),
  pan: NO_PAN,
});

export type Nudge =
  | "back"
  | "forward"
  | "slideLeft"
  | "slideRight"
  | "left"
  | "right"
  | "up"
  | "down"
  | "in"
  | "out";

/** 12° */
export const TURN_STEP = Math.PI / 15;
/** 4.5° */
export const TILT_STEP = Math.PI / 40;
export const ZOOM_STEP = 1.25;

/** (-π, π] */
export const wrapYaw = (yaw: number): number =>
  Math.atan2(Math.sin(yaw), Math.cos(yaw));

const stepOf = (path: FlightPath): number => {
  const [a, b] = path.stations;
  return b ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 0;
};

export const nudge = (
  v: ViewerState,
  what: Nudge,
  path: FlightPath | null,
): Partial<ViewerState> => {
  const move = (right: number, ahead: number): Partial<ViewerState> => {
    if (!path) return { ...TAKEN };
    const step = stepOf(path);
    return { ...TAKEN, ...travel(v, path, right * step, ahead * step) };
  };
  switch (what) {
    case "back":
      return move(0, -1);
    case "forward":
      return move(0, 1);
    case "slideLeft":
      return move(-1, 0);
    case "slideRight":
      return move(1, 0);
    case "left":
      return { ...TAKEN, yaw: wrapYaw(v.yaw + TURN_STEP) };
    case "right":
      return { ...TAKEN, yaw: wrapYaw(v.yaw - TURN_STEP) };
    case "up":
      return { ...TAKEN, pitch: clampPitch(v.pitch + TILT_STEP) };
    case "down":
      return { ...TAKEN, pitch: clampPitch(v.pitch - TILT_STEP) };
    case "in":
      return { ...TAKEN, zoom: clampZoom(v.zoom * ZOOM_STEP) };
    case "out":
      return { ...TAKEN, zoom: clampZoom(v.zoom / ZOOM_STEP) };
  }
};

export const keyNudge = (key: string, shift: boolean): Nudge | null => {
  switch (key.length === 1 ? key.toLowerCase() : key) {
    case "ArrowLeft":
    case "q":
      return "left";
    case "ArrowRight":
    case "e":
      return "right";
    case "ArrowUp":
      return shift ? "up" : "forward";
    case "ArrowDown":
      return shift ? "down" : "back";
    case "w":
      return "forward";
    case "s":
      return "back";
    case "a":
      return "slideLeft";
    case "d":
      return "slideRight";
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

/** −1 to 1 each. */
export interface Drive {
  ahead: number;
  right: number;
  turn: number;
  tilt: number;
  zoom: number;
}

export const STILL: Drive = { ahead: 0, right: 0, turn: 0, tilt: 0, zoom: 0 };

const PUSH: Record<Nudge, Partial<Drive>> = {
  back: { ahead: -1 },
  forward: { ahead: 1 },
  slideLeft: { right: -1 },
  slideRight: { right: 1 },
  left: { turn: 1 },
  right: { turn: -1 },
  up: { tilt: 1 },
  down: { tilt: -1 },
  in: { zoom: 1 },
  out: { zoom: -1 },
};

export const driveOf = (held: readonly Nudge[]): Drive =>
  held.reduce<Drive>(
    (d, what) => ({
      ahead: d.ahead + (PUSH[what].ahead ?? 0),
      right: d.right + (PUSH[what].right ?? 0),
      turn: d.turn + (PUSH[what].turn ?? 0),
      tilt: d.tilt + (PUSH[what].tilt ?? 0),
      zoom: d.zoom + (PUSH[what].zoom ?? 0),
    }),
    STILL,
  );

const PER_SECOND = {
  /** camera distances */
  move: 0.55,
  /** radians */
  turn: 0.9,
  tilt: 0.45,
  /** power of e */
  zoom: 0.8,
} as const;

export const advanceDrive = (
  v: ViewerState,
  path: FlightPath,
  drive: Drive,
  dt: number,
): Partial<ViewerState> => {
  const zoom = clampZoom(v.zoom * Math.exp(drive.zoom * PER_SECOND.zoom * dt));
  const yaw = wrapYaw(v.yaw + drive.turn * PER_SECOND.turn * dt);
  const pitch = clampPitch(v.pitch + drive.tilt * PER_SECOND.tilt * dt);
  const push = Math.hypot(drive.right, drive.ahead);
  const next = { ...TAKEN, zoom, yaw, pitch };
  if (push === 0) return next;
  const metres =
    (sightOf(v, path).distance * PER_SECOND.move * dt) / Math.max(1, push);
  return {
    ...next,
    ...travel(v, path, drive.right * metres, drive.ahead * metres),
  };
};
