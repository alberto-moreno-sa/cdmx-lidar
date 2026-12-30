/**
 * wire/roam.ts — Moving through the city by hand.
 *
 * The viewer's camera is the flight's, orbited (viewer.ts) and then carried
 * `pan` metres off the line: two fingers or a key move it over the streets,
 * the way it is looking, a pinch closes in on what is under the cursor, and a
 * drag turns it. As it moves along the avenue it takes the playhead with it,
 * so the scrubber and the HUD always say where it is. Pure functions, no DOM
 * or three.js: the gestures (useViewerGestures), the controls and the canvas
 * agree on every number.
 */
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

/** On the line. */
export const NO_PAN: Vec2 = [0, 0];

/** The camera's vertical field of view, degrees: over the whole screen's height. */
export const FOV = 48;
const HALF_VIEW = Math.tan((FOV * Math.PI) / 360);

/** How far outside its line a flight that does not say how much city there is may be left, metres. */
const LOOSE_MARGIN = 800;
/**
 * The ground is seen edge on: a finger's width up the screen is many times
 * one across it. Pulling the city moves it at most this many times faster
 * than sliding it, or a low camera would bolt.
 */
const MAX_FORESHORTENING = 3;
/** How far a zoom may aim, in camera distances: towards the horizon, not all the way to it. */
const AIM_REACH = 2.2;

/** The pose the viewer gives the camera: the flight's at `t`, orbited, `pan` metres off the line. */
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

/** Where the camera is over the city, projected metres: the station's place, or where the visitor has taken it. */
export const viewerPlace = (v: ViewerState, path: FlightPath): Vec2 => {
  const [x, y] = stationAt(v.t, path.stations);
  return [x + v.pan[0], y + v.pan[1]];
};

/** The way the camera looks, radians clockwise from north, as a compass gives it. */
export const viewerBearing = (v: ViewerState, path: FlightPath): number => {
  const [x, y] = sightOf(v, path).ahead;
  return Math.atan2(x, y);
};

interface Sight {
  /** the horizontal way the camera looks */
  ahead: Vec2;
  /** and the way to its right */
  right: Vec2;
  /** metres from the camera to what it looks at */
  distance: number;
  /** sine and cosine of how far it looks down */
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

/** The box the camera's target has to stay in, projected metres. */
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
 * `v` with the camera's target at most at the city's edge, and the playhead
 * at the foot of where it stands on the line. Up to `lineUntil` the flight
 * only slides along the avenue, so what the playhead takes on the pan gives
 * back and the view does not change by a hair; past it the camera swings
 * round the finale, and the playhead is left where it is.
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

/** `right` and `ahead` metres over the city, the way the camera looks. */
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

/** Every move by hand stops the flight and takes the camera from the scroll. */
const TAKEN = { playing: false, touched: true } as const;

/**
 * The city pulled `dx`, `dy` pixels on a screen `h` high, as a sheet under the
 * fingers: down brings it closer, so the camera goes ahead.
 */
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

/** The camera turned and tilted by a drag of `dx`, `dy` pixels; a flight goes on under it. */
export const turnCity = (
  v: ViewerState,
  dx: number,
  dy: number,
): Partial<ViewerState> => ({
  yaw: wrapYaw(v.yaw - dx * ORBIT.yawPerPx),
  pitch: clampPitch(v.pitch + dy * ORBIT.pitchPerPx),
  touched: true,
});

/** A point of the frame, from its centre in half screen heights, y up. */
export interface Aim {
  x: number;
  y: number;
}

/**
 * The camera at `zoom`, closing in on the ground under `aim` and not on the
 * centre of the frame: what is under the cursor stays under it, which is how
 * a pinch takes the visitor somewhere. Over the horizon it aims as far as
 * AIM_REACH lets it.
 */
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
  // The ray through the point: how far it goes ahead, aside and down a unit.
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

/** Back on the avenue, at `t`: what the scrubber and its marks do. */
export const returnTo = (t: number): Partial<ViewerState> => ({
  ...TAKEN,
  t: clamp01(t),
  pan: NO_PAN,
});

/** One press of a movement control. */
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

/** Radians a turn moves the camera round its target: 12°, thirty presses a circle. */
export const TURN_STEP = Math.PI / 15;
/** Radians a tilt raises or lowers the camera: 4.5°. */
export const TILT_STEP = Math.PI / 40;
/** Factor a zoom step closes in by. */
export const ZOOM_STEP = 1.25;

/** A yaw kept in (-π, π], so a full circle of turns comes home. */
export const wrapYaw = (yaw: number): number =>
  Math.atan2(Math.sin(yaw), Math.cos(yaw));

/** Metres between two stations: what one press moves the camera. */
const stepOf = (path: FlightPath): number => {
  const [a, b] = path.stations;
  return b ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 0;
};

/**
 * The change one press of a movement control makes, for the store: the
 * controls and the keys both press these. Moving goes a station's length the
 * way the camera looks; turning left takes the camera anticlockwise round its
 * target, so the view pans left; every press takes the camera from the scroll
 * and stops the flight.
 */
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

/**
 * The nudge a key makes, or null for any other key: the arrows turn and move,
 * Shift with up or down tilts, W A S D move and slide, Q and E turn, plus and
 * minus zoom.
 */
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

/** Which way the controls being held push the camera, each from −1 to 1. */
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

/** The controls held at once, added up. */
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

/** What a held control does in a second. */
const PER_SECOND = {
  /** camera distances travelled: quick from above, slow between the towers */
  move: 0.55,
  /** radians */
  turn: 0.9,
  tilt: 0.45,
  /** how much closer, as a power of e */
  zoom: 0.8,
} as const;

/** Where the controls being held have the camera `dt` seconds later. */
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
