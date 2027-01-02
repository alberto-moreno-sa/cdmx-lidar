/**
 * Towers are matched in the tiles by name and height: the corridor has two
 * "Torre Reforma".
 */
import { cameraPose, type FlightPath, type Vec2 } from "./corridor";

export interface LandmarkDef {
  id: string;
  /** as spelled in the tiles */
  name: string;
  short: string;
  /** metres */
  published: number;
  kind?: "monument";
  note?: string;
}

export interface Landmark extends LandmarkDef {
  measured: number;
  /** projected metres */
  x: number;
  y: number;
  /** roof, in scene metres */
  top: number;
}

/**
 * Published heights: venue pages, Mexico City tallest-building lists and the
 * CTBUH Skyscraper Center (Torre HSBC).
 */
export const LANDMARKS: readonly LandmarkDef[] = [
  {
    id: "torre-reforma",
    name: "Torre Reforma",
    short: "Reforma",
    published: 246,
  },
  {
    id: "chapultepec-uno",
    name: "Chapultepec Uno",
    short: "Chap. Uno",
    published: 241,
  },
  { id: "torre-bbva", name: "Torre BBVA", short: "BBVA", published: 235 },
  { id: "torre-mayor", name: "Torre Mayor", short: "Mayor", published: 225 },
  {
    id: "punta-reforma",
    name: "Torre Punta Reforma",
    short: "Punta",
    published: 163.7,
  },
  { id: "torre-diana", name: "Torre Diana", short: "Diana", published: 158 },
  {
    id: "torre-libertad",
    name: "Torre Libertad",
    short: "Libertad",
    published: 150,
  },
  { id: "hsbc", name: "HSBC", short: "HSBC", published: 131 },
];

/** Not in the tiles: placed by hand at the centres of their roundabouts. */
export const MONUMENTS: readonly Landmark[] = [
  {
    id: "angel",
    name: "Ángel de la Independencia",
    short: "Ángel",
    published: 45,
    kind: "monument",
    note: "Column of 1910 · 45 m · roundabout",
    measured: 45,
    x: 482402,
    y: 2148097,
    top: 45,
  },
  {
    id: "diana",
    name: "Diana Cazadora",
    short: "Diana",
    published: 7,
    kind: "monument",
    note: "Fountain of 1942 · roundabout",
    measured: 7,
    x: 481997,
    y: 2147882,
    top: 7,
  },
];

/** Minimum share of the published height. */
const HEIGHT_FLOOR = 0.7;

export const matchLandmark = (building: {
  t?: string | null;
  h: number;
}): LandmarkDef | undefined =>
  building.t
    ? LANDMARKS.find(
        (l) =>
          l.name === building.t && building.h >= l.published * HEIGHT_FLOOR,
      )
    : undefined;

export const nearestStation = (
  x: number,
  y: number,
  stations: readonly Vec2[],
): number => {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < stations.length; i++) {
    const dx = stations[i][0] - x;
    const dy = stations[i][1] - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
};

/** Yaw that brings `point` in front of the camera. */
export const yawToward = (t: number, point: Vec2, path: FlightPath): number => {
  const origin = path.stations[0];
  const pose = cameraPose(t, path, origin);
  const vx = pose.position[0] - pose.target[0];
  const vy = pose.position[1] - pose.target[1];
  const dx = pose.target[0] + origin[0] - point[0];
  const dy = pose.target[1] + origin[1] - point[1];
  const yaw = Math.atan2(dy, dx) - Math.atan2(vy, vx);
  return Math.atan2(Math.sin(yaw), Math.cos(yaw));
};

/** [x0,y0, x1,y1, …] */
export const ringCentroid = (ring: Float32Array): Vec2 => {
  const n = ring.length / 2;
  let x = 0;
  let y = 0;
  for (let i = 0; i < n; i++) {
    x += ring[i * 2];
    y += ring[i * 2 + 1];
  }
  return [x / n, y / n];
};

export const formatHeight = (m: number): string => `${m.toFixed(1)} m`;

/** metres */
const FLOOR_M = 3.2;

export const formatFloors = (m: number): string => {
  const floors = Math.max(1, Math.round(m / FLOOR_M));
  return `~${floors} ${floors === 1 ? "floor" : "floors"}`;
};

export const formatPublished = (m: number): string =>
  Number.isInteger(m) ? `${m} m` : `${m.toFixed(1)} m`;

export const LABELS_ID = "ciudad-labels";
export const LABEL_ATTR = "data-landmark";
/** Labels are not placed under elements with this attribute. */
export const KEEP_CLEAR_ATTR = "data-keep-clear";
