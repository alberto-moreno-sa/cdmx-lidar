/**
 * wire/corridor.ts — Where the camera is for a given scroll position.
 *
 * The flight line is built in avenue.ts: 50 stations 37 m apart down the
 * centreline of Paseo de la Reforma, in EPSG:6369 metres, heading south-west
 * from north-east of the Ángel to the Castillo de Chapultepec (the ground
 * reference comes from `data/city/index.json`). Scroll progress 0→1 walks
 * that line end to end, except through a pinned stretch of the page (the
 * `holdId` of `useScrollDrive`), where the flight all but holds (see
 * `flightProgress`). All of the maths
 * lives here, with no DOM or three.js, so it is testable and the canvas only
 * has to copy numbers into vectors.
 */

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

export interface FlightPath {
  /** metres above the ellipsoid the scene treats as z = 0 */
  ground: number;
  /** degrees clockwise from north */
  heading: number;
  stations: Vec2[];
  /** how much city there is to move over by hand, projected metres */
  bounds?: { min: Vec2; max: Vec2 };
  /** what the flight comes down to at its end, if anything */
  finale?: Finale;
}

/** The closing move: off the line and down to a place, to stop on the side it is best seen from. */
export interface Finale {
  /** the place, projected metres */
  around: Vec2;
  /** progress at which the camera leaves the line */
  from: number;
  /** the side it ends on: direction from the place to the camera, radians from east */
  bearing: number;
  /** how far from the place it ends, metres */
  radius: number;
  /** altitude there */
  up: number;
  /** height it ends up looking at */
  targetZ: number;
  /** how wide the closing view needs to be, in screen heights (viewer.ts: stageView) */
  span: number;
}

export interface Pose {
  position: Vec3;
  target: Vec3;
}

/**
 * Camera rig relative to the active station, in metres: 530 m behind its
 * look-ahead point and 154 m up, on the avenue's own axis, so the
 * carriageway runs straight up the frame and the Ángel's column stands
 * mid-frame when the page opens, the towers rising a kilometre beyond.
 */
export const CAMERA = {
  /** behind the station, against the heading */
  back: 210,
  /** off the axis; zero keeps the camera over the carriageway */
  side: 0,
  /** altitude for the flyover: below the tallest roofs, above the rest */
  up: 154,
  /** how far past the station the camera looks */
  ahead: 320,
  /** look slightly above street level, at the lower floors */
  targetZ: 50,
  /** extra altitude gained in the closing overview, on a line without a finale */
  finaleRise: 300,
} as const;

const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));

/** Fraction of the document scrolled, clamped to [0, 1]. */
export const scrollProgress = (
  scrollY: number,
  scrollHeight: number,
  viewportHeight: number,
): number => {
  const range = scrollHeight - viewportHeight;
  if (range <= 0) return 0;
  return Math.min(1, Math.max(0, scrollY / range));
};

/**
 * A stretch of scrollY where the flight nearly stands still: a pinned
 * section of the page (`useScrollDrive`'s `holdId`) that is the protagonist
 * while the city only drifts.
 */
export interface Hold {
  /** scrollY where the stretch begins */
  start: number;
  /** scrollY where it ends; at most `start` means no hold */
  end: number;
  /** how much of that scroll still moves the camera, 0 (frozen) to 1 (none) */
  drift: number;
}

/** During a hold the camera gets a tenth of the scroll: alive, not travelling. */
export const HOLD_DRIFT = 0.1;

/**
 * Scroll progress for the camera: like `scrollProgress`, but the scroll
 * inside `hold` counts only `drift` of its length, and the rest of the page
 * is stretched so the flight still ends exactly at the bottom. Continuous at
 * both edges of the hold, so the camera never jumps.
 */
export const flightProgress = (
  scrollY: number,
  scrollHeight: number,
  viewportHeight: number,
  hold?: Hold | null,
): number => {
  const range = scrollHeight - viewportHeight;
  if (range <= 0) return 0;
  const y = Math.min(range, Math.max(0, scrollY));
  if (!hold) return y / range;

  const start = Math.min(range, Math.max(0, hold.start));
  const end = Math.min(range, Math.max(start, hold.end));
  const held = end - start;
  const drift = clamp01(hold.drift);
  const effective = range - held * (1 - drift);
  if (held <= 0 || effective <= 0) return y / range;

  const walked =
    y <= start
      ? y
      : y <= end
        ? start + (y - start) * drift
        : start + held * drift + (y - end);
  return Math.min(1, Math.max(0, walked / effective));
};

/** Point on the flight line at progress t, linearly between stations. */
export const stationAt = (t: number, stations: Vec2[]): Vec2 => {
  const last = stations.length - 1;
  if (last < 1) return stations[0];
  const s = clamp01(t) * last;
  const i = Math.min(last - 1, Math.floor(s));
  const k = s - i;
  const [ax, ay] = stations[i];
  const [bx, by] = stations[i + 1];
  if (k === 0) return [ax, ay];
  if (k === 1) return [bx, by];
  return [ax + (bx - ax) * k, ay + (by - ay) * k];
};

/**
 * Metres from the first station to the foot of `point` on the flight line;
 * negative behind the start. For sorting what the flight passes.
 */
export const alongPath = (point: Vec2, path: FlightPath): number => {
  const h = (path.heading * Math.PI) / 180;
  const [sx, sy] = path.stations[0];
  return (point[0] - sx) * Math.sin(h) + (point[1] - sy) * Math.cos(h);
};

/** Nearest station index for the HUD readout. */
export const stationIndex = (t: number, count: number): number =>
  Math.round(clamp01(t) * (count - 1));

const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

/**
 * Camera position and look-at for progress t, in scene coordinates — metres
 * relative to `origin` (the first station), so vertex data never carries
 * million-metre UTM values into float32.
 */
export const cameraPose = (t: number, path: FlightPath, origin: Vec2): Pose =>
  path.finale
    ? finalePose(linePose(t, path, origin, 0), t, path.finale, origin)
    : linePose(t, path, origin, CAMERA.finaleRise);

/** Where a line without a finale starts to lift. */
const RISE_FROM = 0.82;

/** Progress up to which the flight only slides along the line, its angle and height unchanged. */
export const lineUntil = (path: FlightPath): number =>
  path.finale ? path.finale.from : RISE_FROM;

/** How far into the closing move the camera is, 0 to 1. */
export const finaleProgress = (t: number, path: FlightPath): number =>
  path.finale ? smoothstep(path.finale.from, 1, clamp01(t)) : 0;

/** The turn from `a` to `b`, radians, the short way round. */
const turnTo = (a: number, b: number): number =>
  Math.atan2(Math.sin(b - a), Math.cos(b - a));

/**
 * The closing move. The camera leaves the line's own pose without a jump,
 * swings to the side of the place it is to be seen from, closing in and
 * coming down as it goes, and stops there, looking straight at it.
 */
const finalePose = (
  line: Pose,
  t: number,
  finale: Finale,
  origin: Vec2,
): Pose => {
  const k = smoothstep(finale.from, 1, clamp01(t));
  if (k === 0) return line;
  const cx = finale.around[0] - origin[0];
  const cy = finale.around[1] - origin[1];
  const vx = line.position[0] - cx;
  const vy = line.position[1] - cy;
  const mix = (a: number, b: number, w: number) => a + (b - a) * w;
  const start = Math.atan2(vy, vx);
  const angle = start + turnTo(start, finale.bearing) * k;
  const radius = mix(Math.hypot(vx, vy), finale.radius, k);
  // It finds the place well before it reaches it.
  const look = smoothstep(finale.from, mix(finale.from, 1, 0.55), clamp01(t));
  return {
    position: [
      cx + Math.cos(angle) * radius,
      cy + Math.sin(angle) * radius,
      mix(line.position[2], finale.up, k),
    ],
    target: [
      mix(line.target[0], cx, look),
      mix(line.target[1], cy, look),
      mix(line.target[2], finale.targetZ, look),
    ],
  };
};

const linePose = (
  t: number,
  path: FlightPath,
  origin: Vec2,
  finaleRise: number,
): Pose => {
  const h = (path.heading * Math.PI) / 180;
  const dx = Math.sin(h);
  const dy = Math.cos(h);
  // Perpendicular, to the right of the heading.
  const px = dy;
  const py = -dx;

  const [sx, sy] = stationAt(t, path.stations);
  const x = sx - origin[0];
  const y = sy - origin[1];

  // Without a finale, the last stretch lifts into an overview of the corridor.
  const rise = finaleRise * smoothstep(RISE_FROM, 1, t);

  return {
    position: [
      x - dx * CAMERA.back + px * CAMERA.side,
      y - dy * CAMERA.back + py * CAMERA.side,
      CAMERA.up + rise,
    ],
    target: [x + dx * CAMERA.ahead, y + dy * CAMERA.ahead, CAMERA.targetZ],
  };
};

/**
 * Exponential approach: frame-rate independent damping toward `target`.
 * `lambda` is the rate — 6 reaches ~95% in half a second.
 */
export const damp = (
  current: number,
  target: number,
  lambda: number,
  dt: number,
): number => current + (target - current) * (1 - Math.exp(-lambda * dt));
