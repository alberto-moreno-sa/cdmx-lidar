/**
 * Simulated, not measured: agents spread over the OpenStreetMap graph by length
 * and class. Seeded, so a run can be replayed.
 */
import {
  FLAG,
  ROAD_CYCLE,
  ROAD_MAJOR,
  ROAD_MINOR,
  ROAD_WALK,
  hasFlag,
  sampleEdge,
  type RoadEdge,
  type RoadNetwork,
} from "./roads";

export const KIND_CAR = 0;
export const KIND_BUS = 1;
export const KIND_PERSON = 2;
export const KIND_CYCLIST = 3;
export type Kind = 0 | 1 | 2 | 3;

/** Agents per kilometre, by road class. */
const DENSITY: Record<Kind, Partial<Record<number, number>>> = {
  [KIND_CAR]: { [ROAD_MAJOR]: 150, [ROAD_MINOR]: 28 },
  [KIND_BUS]: {},
  [KIND_PERSON]: { [ROAD_WALK]: 60, [ROAD_MINOR]: 16, [ROAD_MAJOR]: 12 },
  [KIND_CYCLIST]: { [ROAD_CYCLE]: 24, [ROAD_MINOR]: 0.6 },
};
/** metres */
const BUS_SPACING = 200;
export const MAX_AGENTS = 40000;
/** metres */
export const PERSON_HEIGHT = 1.7;

/** Spawn weight by road class; 0 means never. */
const PREFER: Record<Kind, number[]> = {
  [KIND_CAR]: [3, 1, 0, 0],
  [KIND_BUS]: [1, 1, 0, 0],
  [KIND_PERSON]: [0.5, 1, 2, 0.5],
  [KIND_CYCLIST]: [0, 0.3, 0, 3],
};
/** m/s */
const SPEED: Record<Kind, [number, number]> = {
  [KIND_CAR]: [5, 9],
  [KIND_BUS]: [7, 11],
  [KIND_PERSON]: [1.0, 1.7],
  [KIND_CYCLIST]: [3.5, 6],
};
/** Rush hour. */
const SPEED_MAJOR: [number, number] = [6, 12];
/** metres */
export const STREAK: Record<Kind, number> = {
  [KIND_CAR]: 12,
  [KIND_BUS]: 26,
  [KIND_PERSON]: 0,
  [KIND_CYCLIST]: 4,
};
/** Clears the ground wire. */
const LIFT: Record<Kind, number> = {
  [KIND_CAR]: 0.8,
  [KIND_BUS]: 1.6,
  [KIND_PERSON]: 1.0,
  [KIND_CYCLIST]: 0.9,
};
/** Metres, by road class. */
const WIDTH = [10.5, 7, 0, 0];

export interface Traffic {
  count: number;
  /** [0, vehicles) are streaks; the rest, people */
  vehicles: number;
  people: number;
  kind: Uint8Array;
  edge: Int32Array;
  /** +1 a→b, −1 b→a */
  dir: Int8Array;
  /** metres along the edge */
  s: Float32Array;
  /** hint for sampleEdge */
  seg: Int32Array;
  speed: Float32Array;
  /** metres to the right of travel */
  lane: Float32Array;
  liveVehicles: number;
  livePeople: number;
}

export type Rng = () => number;

/** mulberry32 */
export const seededRng = (seed: number): Rng => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const between = (rng: Rng, [lo, hi]: [number, number]): number =>
  lo + (hi - lo) * rng();

export const allowed = (edge: RoadEdge, dir: number, kind: Kind): boolean => {
  const oneway = hasFlag(edge, FLAG.oneway);
  switch (kind) {
    case KIND_CAR:
      return (
        (edge.cls === ROAD_MAJOR || edge.cls === ROAD_MINOR) &&
        !hasFlag(edge, FLAG.busonly) &&
        (!oneway || dir > 0)
      );
    case KIND_BUS:
      return hasFlag(edge, FLAG.bus) && (!oneway || dir > 0);
    case KIND_PERSON:
      return (
        edge.cls === ROAD_WALK ||
        edge.cls === ROAD_CYCLE ||
        !hasFlag(edge, FLAG.nofoot)
      );
    case KIND_CYCLIST:
      return (
        (edge.cls === ROAD_CYCLE || edge.cls === ROAD_MINOR) &&
        !hasFlag(edge, FLAG.busonly) &&
        (!oneway || dir > 0)
      );
  }
};

export const plannedCounts = (
  net: RoadNetwork,
  scale = 1,
): Record<Kind, number> => {
  const km = (cls: number) =>
    net.km[["major", "minor", "walk", "cycle"][cls]] ?? 0;
  const byDensity = (kind: Kind) =>
    Math.round(
      scale *
        Object.entries(DENSITY[kind]).reduce(
          (n, [cls, d]) => n + km(Number(cls)) * (d ?? 0),
          0,
        ),
    );
  let busMetres = 0;
  for (const e of net.edges) if (hasFlag(e, FLAG.bus)) busMetres += e.length;
  const counts: Record<Kind, number> = {
    [KIND_CAR]: byDensity(KIND_CAR),
    [KIND_BUS]: Math.round((scale * busMetres) / BUS_SPACING),
    [KIND_PERSON]: byDensity(KIND_PERSON),
    [KIND_CYCLIST]: byDensity(KIND_CYCLIST),
  };
  const total = counts[0] + counts[1] + counts[2] + counts[3];
  if (total > MAX_AGENTS) {
    const k = MAX_AGENTS / total;
    for (const kind of [0, 1, 2, 3] as const)
      counts[kind] = Math.floor(counts[kind] * k);
  }
  return counts;
};

const laneFor = (edge: RoadEdge, kind: Kind, rng: Rng): number => {
  const w = WIDTH[edge.cls];
  const oneway = hasFlag(edge, FLAG.oneway);
  switch (kind) {
    case KIND_CAR:
      return oneway
        ? between(rng, [-w / 2 + 1, w / 2 - 1])
        : between(rng, [1, w / 2 - 0.5]);
    case KIND_BUS:
      return between(rng, [-0.5, 0.5]);
    case KIND_PERSON:
      return w > 0
        ? w / 2 + 2 + between(rng, [-0.8, 0.8])
        : between(rng, [-1, 1]);
    case KIND_CYCLIST:
      return w > 0
        ? w / 2 - 1 + between(rng, [-0.4, 0.4])
        : between(rng, [-0.8, 0.8]);
  }
};

const speedFor = (edge: RoadEdge, kind: Kind, rng: Rng): number =>
  kind === KIND_CAR && edge.cls === ROAD_MAJOR
    ? between(rng, SPEED_MAJOR)
    : between(rng, SPEED[kind]);

const enter = (
  net: RoadNetwork,
  tr: Traffic,
  i: number,
  edge: number,
  dir: number,
  s: number,
  rng: Rng,
): void => {
  const e = net.edges[edge];
  tr.edge[i] = edge;
  tr.dir[i] = dir;
  tr.s[i] = s;
  tr.seg[i] = dir > 0 ? 0 : e.cum.length - 2;
  tr.lane[i] = laneFor(e, tr.kind[i] as Kind, rng);
  tr.speed[i] = speedFor(e, tr.kind[i] as Kind, rng);
};

/** Cumulative weights, for a binary search. */
export interface StartTable {
  edges: Int32Array;
  cum: Float64Array;
  total: number;
}
const startTables = new WeakMap<RoadNetwork, Map<Kind, StartTable>>();

/**
 * Cached on the network: rebuilding it per agent froze the page for seconds.
 */
export const startTable = (net: RoadNetwork, kind: Kind): StartTable => {
  let byKind = startTables.get(net);
  if (!byKind) {
    byKind = new Map();
    startTables.set(net, byKind);
  }
  const have = byKind.get(kind);
  if (have) return have;
  const edges: number[] = [];
  const cum: number[] = [];
  let total = 0;
  net.edges.forEach((e, i) => {
    const w = PREFER[kind][e.cls] * e.length;
    if (w > 0 && (allowed(e, 1, kind) || allowed(e, -1, kind))) {
      total += w;
      edges.push(i);
      cum.push(total);
    }
  });
  const table: StartTable = {
    edges: Int32Array.from(edges),
    cum: Float64Array.from(cum),
    total,
  };
  byKind.set(kind, table);
  return table;
};

const randomStart = (
  net: RoadNetwork,
  kind: Kind,
  rng: Rng,
): [number, number] | null => {
  const t = startTable(net, kind);
  if (t.total === 0) return null;
  const r = rng() * t.total;
  let lo = 0;
  let hi = t.cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (t.cum[mid] < r) lo = mid + 1;
    else hi = mid;
  }
  const i = t.edges[lo];
  const e = net.edges[i];
  const fwd = allowed(e, 1, kind);
  const back = allowed(e, -1, kind);
  const dir = fwd && back ? (rng() < 0.5 ? 1 : -1) : fwd ? 1 : -1;
  return [i, dir];
};

export const spawnTraffic = (
  net: RoadNetwork,
  counts: Record<Kind, number>,
  rng: Rng,
): Traffic => {
  const kinds: Kind[] = [];
  for (const kind of [KIND_CAR, KIND_BUS, KIND_CYCLIST] as const)
    for (let n = 0; n < counts[kind]; n++) kinds.push(kind);
  // Shuffled, so any prefix keeps the mix of kinds.
  for (let i = kinds.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = kinds[i];
    kinds[i] = kinds[j];
    kinds[j] = t;
  }
  for (let n = 0; n < counts[KIND_PERSON]; n++) kinds.push(KIND_PERSON);
  const count = kinds.length;
  const people = counts[KIND_PERSON];
  const tr: Traffic = {
    count,
    vehicles: count - people,
    people,
    liveVehicles: count - people,
    livePeople: people,
    kind: Uint8Array.from(kinds),
    edge: new Int32Array(count),
    dir: new Int8Array(count),
    s: new Float32Array(count),
    seg: new Int32Array(count),
    speed: new Float32Array(count),
    lane: new Float32Array(count),
  };
  let alive = 0;
  for (let i = 0; i < count; i++) {
    const start = randomStart(net, kinds[i], rng);
    if (!start) continue;
    tr.kind[alive] = kinds[i];
    enter(net, tr, alive, start[0], start[1], 0, rng);
    const e = net.edges[start[0]];
    tr.s[alive] = rng() * e.length;
    tr.seg[alive] = 0;
    alive++;
  }
  // Close the gaps left by kinds with no edge to run on.
  if (alive < count) {
    const kept = Array.from({ length: alive }, (_, i) => i);
    const sub = <T extends { subarray(a: number, b: number): T }>(a: T) =>
      a.subarray(0, alive);
    const peopleKept = kept.filter((i) => tr.kind[i] === KIND_PERSON).length;
    return {
      ...tr,
      count: alive,
      vehicles: alive - peopleKept,
      people: peopleKept,
      liveVehicles: alive - peopleKept,
      livePeople: peopleKept,
      kind: sub(tr.kind),
      edge: sub(tr.edge),
      dir: sub(tr.dir),
      s: sub(tr.s),
      seg: sub(tr.seg),
      speed: sub(tr.speed),
      lane: sub(tr.lane),
    };
  }
  return tr;
};

export const setLive = (tr: Traffic, share: number): void => {
  const k = Math.min(1, Math.max(0, share));
  tr.liveVehicles = Math.round(tr.vehicles * k);
  tr.livePeople = Math.round(tr.people * k);
};

const heading = new Float32Array(5);
/** Reused: this runs thousands of times a second. */
let weights = new Float32Array(16);
let dirs = new Int8Array(16);

/** Null at a dead end. */
export const nextEdge = (
  net: RoadNetwork,
  edge: number,
  dir: number,
  kind: Kind,
  rng: Rng,
): [number, number] | null => {
  const e = net.edges[edge];
  const node = dir > 0 ? e.b : e.a;
  sampleEdge(
    e,
    dir > 0 ? e.length : 0,
    dir > 0 ? e.cum.length - 2 : 0,
    heading,
  );
  const hx = heading[3] * dir;
  const hy = heading[4] * dir;
  const options = net.incident[node];
  let total = 0;
  if (options.length > weights.length) {
    weights = new Float32Array(options.length);
    dirs = new Int8Array(options.length);
  }
  for (let k = 0; k < options.length; k++) {
    const j = options[k];
    weights[k] = 0;
    if (j === edge) continue;
    const n = net.edges[j];
    const d = n.a === node ? 1 : -1;
    if (!allowed(n, d, kind)) continue;
    sampleEdge(n, d > 0 ? 0 : n.length, d > 0 ? 0 : n.cum.length - 2, heading);
    const cos = (heading[3] * hx + heading[4] * hy) * d;
    const w = Math.pow(1 + cos, 3) + 0.05;
    weights[k] = w;
    dirs[k] = d;
    total += w;
  }
  if (total === 0) return null;
  let r = rng() * total;
  for (let k = 0; k < options.length; k++) {
    r -= weights[k];
    if (r <= 0 && weights[k] > 0) return [options[k], dirs[k]];
  }
  return null;
};

const stepRange = (
  net: RoadNetwork,
  tr: Traffic,
  dt: number,
  rng: Rng,
  from: number,
  to: number,
): void => {
  for (let i = from; i < to; i++) {
    let s = tr.s[i] + tr.speed[i] * dt;
    let e = net.edges[tr.edge[i]];
    let guard = 0;
    while (s >= e.length && guard++ < 8) {
      const over = s - e.length;
      const kind = tr.kind[i] as Kind;
      const next = nextEdge(net, tr.edge[i], tr.dir[i], kind, rng);
      if (next) {
        enter(net, tr, i, next[0], next[1], over, rng);
      } else if (allowed(e, -tr.dir[i], kind)) {
        enter(net, tr, i, tr.edge[i], -tr.dir[i], over, rng);
      } else {
        const start = randomStart(net, kind, rng);
        if (!start) break;
        enter(net, tr, i, start[0], start[1], 0, rng);
      }
      s = tr.s[i];
      e = net.edges[tr.edge[i]];
    }
    tr.s[i] = Math.min(s, e.length);
  }
};

export const stepTraffic = (
  net: RoadNetwork,
  tr: Traffic,
  dt: number,
  rng: Rng,
): void => {
  stepRange(net, tr, dt, rng, 0, tr.liveVehicles);
  stepRange(net, tr, dt, rng, tr.vehicles, tr.vehicles + tr.livePeople);
};

const sample = new Float32Array(5);

/** Two xyz vertices per live agent, tail then head. */
export const writePositions = (
  net: RoadNetwork,
  tr: Traffic,
  streaks: Float32Array,
  people: Float32Array,
): void => {
  const put = (i: number) => {
    const e = net.edges[tr.edge[i]];
    const dir = tr.dir[i];
    const d = dir > 0 ? tr.s[i] : e.length - tr.s[i];
    tr.seg[i] = sampleEdge(e, d, tr.seg[i], sample);
    const hx = sample[3] * dir;
    const hy = sample[4] * dir;
    const kind = tr.kind[i] as Kind;
    // right of travel: (hy, -hx)
    const x = sample[0] + hy * tr.lane[i];
    const y = sample[1] - hx * tr.lane[i];
    const z = sample[2] + LIFT[kind];
    if (kind === KIND_PERSON) {
      const p = (i - tr.vehicles) * 6;
      people[p] = x;
      people[p + 1] = y;
      people[p + 2] = z;
      people[p + 3] = x;
      people[p + 4] = y;
      people[p + 5] = z + PERSON_HEIGHT;
    } else {
      const v = i * 6;
      const len = STREAK[kind];
      streaks[v] = x - hx * len;
      streaks[v + 1] = y - hy * len;
      streaks[v + 2] = z;
      streaks[v + 3] = x;
      streaks[v + 4] = y;
      streaks[v + 5] = z;
    }
  };
  for (let i = 0; i < tr.liveVehicles; i++) put(i);
  for (let i = tr.vehicles; i < tr.vehicles + tr.livePeople; i++) put(i);
};
