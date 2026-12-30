import { describe, expect, it } from "vitest";
import { reformaFlight } from "./avenue";
import { cameraPose, stationAt, type Pose, type Vec2 } from "./corridor";
import {
  FOV,
  NO_PAN,
  STILL,
  TILT_STEP,
  TURN_STEP,
  advanceDrive,
  dragCity,
  driveOf,
  keyNudge,
  nudge,
  returnTo,
  travel,
  turnCity,
  viewerBearing,
  viewerPose,
  zoomAt,
} from "./roam";
import { INITIAL_VIEWER, ORBIT, clampPitch, type ViewerState } from "./viewer";

const BOUNDS = {
  min: [478500, 2146500] as Vec2,
  max: [484000, 2150000] as Vec2,
};
const path = reformaFlight(2234, BOUNDS);
const origin = path.stations[0];

const at = (patch: Partial<ViewerState> = {}): ViewerState => ({
  ...INITIAL_VIEWER,
  active: true,
  t: 0.3,
  pitch: 0,
  zoom: 1,
  ...patch,
});

const poseOf = (v: ViewerState): Pose => viewerPose(v, path, origin);

/** The horizontal way the camera looks, and the way to its right. */
const axes = (p: Pose): { ahead: Vec2; right: Vec2 } => {
  const x = p.target[0] - p.position[0];
  const y = p.target[1] - p.position[1];
  const len = Math.hypot(x, y);
  return { ahead: [x / len, y / len], right: [y / len, -x / len] };
};

/** Where a point of the scene falls, from the frame's centre in half screen heights, y up. */
const project = (p: Pose, [x, y, z]: number[]): { x: number; y: number } => {
  const f = [0, 1, 2].map((i) => p.target[i] - p.position[i]);
  const len = Math.hypot(...f);
  const [fx, fy, fz] = f.map((n) => n / len);
  const h = Math.hypot(fx, fy);
  const r = [fy / h, -fx / h, 0];
  const u = [r[1] * fz, -r[0] * fz, r[0] * fy - r[1] * fx];
  const d = [x - p.position[0], y - p.position[1], z - p.position[2]];
  const dot = (a: number[]) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2];
  const depth = dot([fx, fy, fz]) * Math.tan((FOV * Math.PI) / 360);
  return { x: dot(r) / depth, y: dot(u) / depth };
};

describe("viewerPose", () => {
  it("is the flight's own pose on the line", () => {
    const flight = cameraPose(0.3, path, origin);
    poseOf(at()).position.forEach((n, i) =>
      expect(n).toBeCloseTo(flight.position[i], 6),
    );
  });

  it("moves the camera and what it looks at together", () => {
    const here = poseOf(at({ yaw: 0.7, zoom: 2 }));
    const there = poseOf(at({ yaw: 0.7, zoom: 2, pan: [120, -80] }));
    for (const k of ["position", "target"] as const) {
      expect(there[k][0] - here[k][0]).toBeCloseTo(120, 6);
      expect(there[k][1] - here[k][1]).toBeCloseTo(-80, 6);
      expect(there[k][2]).toBe(here[k][2]);
    }
  });
});

describe("viewerBearing", () => {
  it("reads like a compass: down the avenue at rest, less for a turn to the left", () => {
    const degrees = (v: ViewerState) =>
      ((viewerBearing(v, path) * 180) / Math.PI + 360) % 360;
    expect(degrees(at())).toBeCloseTo(path.heading, 6);
    expect(degrees(at({ yaw: Math.PI / 2 }))).toBeCloseTo(path.heading - 90, 6);
  });
});

describe("travel", () => {
  it("goes the way the camera looks, whichever way that is", () => {
    for (const yaw of [0, 1, -2.5, Math.PI]) {
      const v = at({ yaw });
      const from = poseOf(v);
      const { ahead, right } = axes(from);
      const to = poseOf({ ...v, ...travel(v, path, 30, 100) });
      expect(to.target[0] - from.target[0]).toBeCloseTo(
        ahead[0] * 100 + right[0] * 30,
        5,
      );
      expect(to.target[1] - from.target[1]).toBeCloseTo(
        ahead[1] * 100 + right[1] * 30,
        5,
      );
      expect(to.position[2]).toBeCloseTo(from.position[2], 6);
    }
  });

  it("takes the playhead along the avenue with it, so the scrubber shows where it is", () => {
    const v = at();
    const next = travel(v, path, 0, 180);
    expect(next.t).toBeCloseTo(0.3 + 180 / 1800, 6);
    expect(next.pan[0]).toBeCloseTo(0, 5);
    expect(next.pan[1]).toBeCloseTo(0, 5);
    const aside = travel(v, path, 200, 0);
    expect(aside.t).toBeCloseTo(0.3, 6);
    expect(Math.hypot(...aside.pan)).toBeCloseTo(200, 5);
  });

  it("never lets the playhead into the closing move, where the camera swings by itself", () => {
    const v = at({ t: 0.8 });
    const next = travel(v, path, 0, 600);
    expect(next.t).toBeLessThanOrEqual(path.finale!.from);
    const from = poseOf(v);
    const to = poseOf({ ...v, ...next });
    expect(
      Math.hypot(to.target[0] - from.target[0], to.target[1] - from.target[1]),
    ).toBeCloseTo(600, 4);
  });

  it("stays over the city", () => {
    for (const [right, ahead] of [
      [0, 9e4],
      [0, -9e4],
      [9e4, 0],
      [-9e4, 0],
    ]) {
      const v = at();
      const { target } = poseOf({ ...v, ...travel(v, path, right, ahead) });
      expect(target[0] + origin[0]).toBeGreaterThanOrEqual(BOUNDS.min[0]);
      expect(target[0] + origin[0]).toBeLessThanOrEqual(BOUNDS.max[0]);
      expect(target[1] + origin[1]).toBeGreaterThanOrEqual(BOUNDS.min[1]);
      expect(target[1] + origin[1]).toBeLessThanOrEqual(BOUNDS.max[1]);
    }
  });
});

describe("dragCity", () => {
  it("brings the city along with the fingers", () => {
    const v = at();
    const from = poseOf(v);
    const mark = from.target;
    const right = poseOf({ ...v, ...dragCity(v, path, 60, 0, 900) });
    expect(project(right, mark).x * 450).toBeCloseTo(60, 0);
    const down = poseOf({ ...v, ...dragCity(v, path, 0, 40, 900) });
    // Pulled towards the visitor: the camera goes ahead.
    expect(project(down, mark).y).toBeLessThan(0);
    const { ahead } = axes(from);
    expect(
      (down.target[0] - from.target[0]) * ahead[0] +
        (down.target[1] - from.target[1]) * ahead[1],
    ).toBeGreaterThan(0);
  });

  it("covers less ground the closer the camera is", () => {
    const far = at();
    const near = at({ zoom: 2 });
    const step = (v: ViewerState) =>
      Math.hypot(...(dragCity(v, path, 50, 0, 900).pan as Vec2));
    expect(step(near)).toBeCloseTo(step(far) / 2, 4);
  });

  it("stops the flight and takes the camera from the scroll", () => {
    expect(dragCity(at({ playing: true }), path, 5, 5, 900)).toMatchObject({
      playing: false,
      touched: true,
    });
  });
});

describe("zoomAt", () => {
  const ground = (p: Pose, x: number, y: number): number[] | null => {
    // March the ray by the projection's own inverse: solve for the point at the target's height.
    const T = Math.tan((FOV * Math.PI) / 360);
    const f = [0, 1, 2].map((i) => p.target[i] - p.position[i]);
    const len = Math.hypot(...f);
    const [fx, fy, fz] = f.map((n) => n / len);
    const h = Math.hypot(fx, fy);
    const r = [fy / h, -fx / h, 0];
    const u = [r[1] * fz, -r[0] * fz, r[0] * fy - r[1] * fx];
    const d = [0, 1, 2].map((i) => [fx, fy, fz][i] + (r[i] * x + u[i] * y) * T);
    if (d[2] >= 0) return null;
    const s = (p.target[2] - p.position[2]) / d[2];
    return p.position.map((n, i) => n + d[i] * s);
  };

  it("keeps what is under the cursor under the cursor", () => {
    const v = at({ yaw: 0.4, pitch: 0.5 });
    const cursor = { x: 0.5, y: -0.3 };
    const mark = ground(poseOf(v), cursor.x, cursor.y)!;
    for (const zoom of [1.5, 0.8]) {
      const after = poseOf({ ...v, ...zoomAt(v, path, zoom, cursor) });
      const p = project(after, mark);
      expect(p.x).toBeCloseTo(cursor.x, 4);
      expect(p.y).toBeCloseTo(cursor.y, 4);
    }
  });

  it("closes on the centre without a cursor, and stops at the limits", () => {
    const v = at();
    expect(zoomAt(v, path, 2)).toMatchObject({ zoom: 2, touched: true });
    expect(zoomAt(v, path, 2).pan ?? NO_PAN).toEqual(NO_PAN);
    expect(zoomAt(v, path, 99).zoom).toBe(ORBIT.maxZoom);
    const full = at({ zoom: ORBIT.maxZoom });
    const more = zoomAt(full, path, 99, { x: 0.8, y: 0 });
    expect(poseOf({ ...full, ...more }).target[0]).toBeCloseTo(
      poseOf(full).target[0],
      6,
    );
  });

  it("does not leap when the cursor crosses the horizon", () => {
    const v = at();
    const target = (y: number) =>
      poseOf({ ...v, ...zoomAt(v, path, 1.1, { x: 0.2, y }) }).target;
    let last = target(0);
    for (let y = 0.01; y < 0.9; y += 0.01) {
      const next = target(y);
      expect(Math.hypot(next[0] - last[0], next[1] - last[1])).toBeLessThan(25);
      last = next;
    }
  });
});

describe("turnCity", () => {
  it("turns with the drag and tilts within the limits", () => {
    const v = at({ yaw: 0.2 });
    const t = turnCity(v, 10, 0);
    expect(t.yaw).toBeCloseTo(0.2 - 10 * ORBIT.yawPerPx, 12);
    expect(turnCity(v, 0, 9999).pitch).toBe(clampPitch(99));
    expect(turnCity(at({ playing: true }), 3, 0).playing).toBeUndefined();
  });
});

describe("nudge", () => {
  it("steps ahead where the camera looks, a station's length at a time", () => {
    const v = at();
    const next = { ...v, ...nudge(v, "forward", path) };
    expect(next).toMatchObject({ playing: false, touched: true });
    expect(next.t).toBeCloseTo(0.3 + 1 / 49, 6);
    const back = { ...next, ...nudge(next, "back", path) };
    expect(back.t).toBeCloseTo(0.3, 6);
    const turned = at({ yaw: Math.PI });
    expect(nudge(turned, "forward", path).t).toBeCloseTo(0.3 - 1 / 49, 6);
  });

  it("slides aside without turning", () => {
    const v = at();
    const { right } = axes(poseOf(v));
    const pan = nudge(v, "slideRight", path).pan!;
    expect(pan[0] * right[0] + pan[1] * right[1]).toBeGreaterThan(20);
    const other = nudge(v, "slideLeft", path).pan!;
    expect(other[0]).toBeCloseTo(-pan[0], 6);
    expect(nudge(v, "slideRight", path).yaw).toBeUndefined();
  });

  it("holds still until the line has landed", () => {
    expect(nudge(at(), "forward", null)).toEqual({
      playing: false,
      touched: true,
    });
  });

  it("turns left anticlockwise, and a circle of turns comes home", () => {
    const v = at({ yaw: 0.6 });
    expect(nudge(v, "left", path).yaw).toBeCloseTo(0.6 + TURN_STEP, 12);
    expect(nudge(v, "right", path).yaw).toBeCloseTo(0.6 - TURN_STEP, 12);
    let yaw = v.yaw;
    for (let i = 0; i < 30; i++) yaw = nudge({ ...v, yaw }, "left", path).yaw!;
    expect(yaw).toBeCloseTo(v.yaw, 9);
    expect(Math.abs(yaw)).toBeLessThanOrEqual(Math.PI);
  });

  it("tilts and zooms within the orbit's limits", () => {
    const v = at({ zoom: 1.6 });
    expect(nudge(v, "up", path).pitch).toBeCloseTo(TILT_STEP, 12);
    expect(nudge(at({ pitch: 9 }), "up", path).pitch).toBe(clampPitch(9));
    expect(nudge(v, "in", path).zoom).toBeCloseTo(2, 12);
    expect(nudge(at({ zoom: ORBIT.maxZoom }), "in", path).zoom).toBe(
      ORBIT.maxZoom,
    );
    expect(nudge(at({ zoom: ORBIT.minZoom }), "out", path).zoom).toBe(
      ORBIT.minZoom,
    );
  });
});

describe("keyNudge", () => {
  it("reads the arrows, the letters and the signs", () => {
    expect(keyNudge("ArrowLeft", false)).toBe("left");
    expect(keyNudge("ArrowUp", false)).toBe("forward");
    expect(keyNudge("ArrowUp", true)).toBe("up");
    expect(keyNudge("ArrowDown", true)).toBe("down");
    expect(keyNudge("w", false)).toBe("forward");
    expect(keyNudge("S", false)).toBe("back");
    expect(keyNudge("a", false)).toBe("slideLeft");
    expect(keyNudge("d", false)).toBe("slideRight");
    expect(keyNudge("q", false)).toBe("left");
    expect(keyNudge("e", false)).toBe("right");
    expect(keyNudge("+", false)).toBe("in");
    expect(keyNudge("-", false)).toBe("out");
    expect(keyNudge("Tab", false)).toBeNull();
    expect(keyNudge("f", false)).toBeNull();
  });
});

describe("a held control", () => {
  it("adds up, and opposite ones cancel", () => {
    expect(driveOf([])).toEqual(STILL);
    expect(driveOf(["forward", "left"])).toMatchObject({ ahead: 1, turn: 1 });
    expect(driveOf(["forward", "back"])).toEqual(STILL);
  });

  it("covers the same ground in one second at any frame rate", () => {
    const drive = driveOf(["forward", "slideRight"]);
    const run = (n: number) => {
      let v = at({ yaw: 0.5 });
      for (let i = 0; i < n; i++)
        v = { ...v, ...advanceDrive(v, path, drive, 1 / n) };
      return poseOf(v).target;
    };
    const a = run(30);
    const b = run(120);
    expect(a[0]).toBeCloseTo(b[0], 3);
    expect(a[1]).toBeCloseTo(b[1], 3);
  });

  it("goes no faster on the diagonal", () => {
    const v = at();
    const run = (what: Parameters<typeof driveOf>[0]) => {
      const to = poseOf({ ...v, ...advanceDrive(v, path, driveOf(what), 0.1) });
      const from = poseOf(v);
      return Math.hypot(
        to.target[0] - from.target[0],
        to.target[1] - from.target[1],
      );
    };
    expect(run(["forward", "slideLeft"])).toBeCloseTo(run(["forward"]), 6);
  });
});

describe("returnTo", () => {
  it("puts the camera back on the avenue", () => {
    expect(returnTo(0.4)).toEqual({
      t: 0.4,
      pan: NO_PAN,
      playing: false,
      touched: true,
    });
    const [x, y] = stationAt(0.4, path.stations);
    const p = poseOf(at({ pan: [300, 40], ...returnTo(0.4) }));
    const line = cameraPose(0.4, path, origin);
    expect(p.target[0]).toBeCloseTo(line.target[0], 6);
    expect(x).toBeGreaterThan(BOUNDS.min[0]);
    expect(y).toBeGreaterThan(BOUNDS.min[1]);
  });
});
