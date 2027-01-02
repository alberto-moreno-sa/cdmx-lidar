/** Camera maths for the flight, in EPSG:6369 metres. */

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

export interface FlightPath {
  /** metres above the ellipsoid at z = 0 */
  ground: number;
  /** degrees clockwise from north */
  heading: number;
  stations: Vec2[];
  /** projected metres */
  bounds?: { min: Vec2; max: Vec2 };
  finale?: Finale;
}

export interface Finale {
  /** projected metres */
  around: Vec2;
  /** progress at which the camera leaves the line */
  from: number;
  /** radians from east */
  bearing: number;
  /** metres */
  radius: number;
  /** metres */
  up: number;
  /** metres */
  targetZ: number;
  /** screen heights */
  span: number;
}

export interface Pose {
  position: Vec3;
  target: Vec3;
}

/** Metres, relative to the active station. */
export const CAMERA = {
  /** behind the station */
  back: 210,
  /** 0 keeps it over the carriageway */
  side: 0,
  /** altitude */
  up: 154,
  /** how far ahead it looks */
  ahead: 320,
  targetZ: 50,
  /** only without a finale */
  finaleRise: 300,
} as const;

const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));

/** Scroll range where the camera nearly stops, for a pinned section. */
export interface Hold {
  start: number;
  /** `<= start` means no hold */
  end: number;
  /** share of the scroll that still moves the camera */
  drift: number;
}

export const HOLD_DRIFT = 0.1;

/** Continuous at both ends of the hold, so the camera never jumps. */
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

/** Negative before the first station. */
export const alongPath = (point: Vec2, path: FlightPath): number => {
  const h = (path.heading * Math.PI) / 180;
  const [sx, sy] = path.stations[0];
  return (point[0] - sx) * Math.sin(h) + (point[1] - sy) * Math.cos(h);
};

export const stationIndex = (t: number, count: number): number =>
  Math.round(clamp01(t) * (count - 1));

const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

/** Relative to `origin`: projected coordinates lose precision in float32. */
export const cameraPose = (t: number, path: FlightPath, origin: Vec2): Pose =>
  path.finale
    ? finalePose(linePose(t, path, origin, 0), t, path.finale, origin)
    : linePose(t, path, origin, CAMERA.finaleRise);

const RISE_FROM = 0.82;

export const lineUntil = (path: FlightPath): number =>
  path.finale ? path.finale.from : RISE_FROM;

export const finaleProgress = (t: number, path: FlightPath): number =>
  path.finale ? smoothstep(path.finale.from, 1, clamp01(t)) : 0;

/** Shortest way round, in radians. */
const turnTo = (a: number, b: number): number =>
  Math.atan2(Math.sin(b - a), Math.cos(b - a));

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
  const px = dy;
  const py = -dx;

  const [sx, sy] = stationAt(t, path.stations);
  const x = sx - origin[0];
  const y = sy - origin[1];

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

/** Frame-rate independent. A `lambda` of 6 reaches ~95% in half a second. */
export const damp = (
  current: number,
  target: number,
  lambda: number,
  dt: number,
): number => current + (target - current) * (1 - Math.exp(-lambda * dt));
