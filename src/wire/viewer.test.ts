import { beforeEach, describe, expect, it } from "vitest";
import { ciudadStore } from "./ciudadStore";
import {
  CAMERA,
  cameraPose,
  stationIndex,
  type FlightPath,
  type Pose,
  type Vec3,
} from "./corridor";
import {
  INITIAL_VIEWER,
  ORBIT,
  PLAY_SECONDS,
  TILT_STEP,
  TURN_STEP,
  advancePlayhead,
  clampPitch,
  holePolygon,
  keyNudge,
  nudge,
  orbitPose,
  pinchZoom,
  playheadLabel,
  zoomLabel,
  type ViewerState,
} from "./viewer";

const path: FlightPath = {
  ground: 2240,
  heading: 100,
  stations: [
    [0, 0],
    [500, -90],
    [1000, -180],
  ],
};
const origin = path.stations[0];

const dist = (a: Vec3, b: Vec3): number =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const elevation = (p: Pose): number =>
  Math.atan2(
    p.position[2] - p.target[2],
    Math.hypot(p.position[0] - p.target[0], p.position[1] - p.target[1]),
  );

const round = (v: Vec3): Vec3 =>
  v.map((n) => Math.round(n * 1e6) / 1e6) as Vec3;

describe("orbitPose", () => {
  const base = cameraPose(0.3, path, origin);

  it("is the flight's own pose at rest", () => {
    const p = orbitPose(base, 0, 0, 1);
    expect(round(p.position)).toEqual(round(base.position));
    expect(p.target).toEqual(base.target);
  });

  it("turns around the target at the same distance and height", () => {
    const p = orbitPose(base, Math.PI / 2, 0, 1);
    expect(p.target).toEqual(base.target);
    expect(dist(p.position, base.target)).toBeCloseTo(
      dist(base.position, base.target),
      6,
    );
    expect(p.position[2]).toBeCloseTo(base.position[2], 6);
    expect(round(p.position)).not.toEqual(round(base.position));
  });

  it("comes closer with zoom, and no closer than the limit", () => {
    const d = dist(base.position, base.target);
    expect(dist(orbitPose(base, 0, 0, 2).position, base.target)).toBeCloseTo(
      d / 2,
      6,
    );
    expect(dist(orbitPose(base, 0, 0, 100).position, base.target)).toBeCloseTo(
      d / ORBIT.maxZoom,
      6,
    );
  });

  it("never goes under the roofline nor straight down", () => {
    expect(elevation(orbitPose(base, 0, -5, 1))).toBeCloseTo(
      ORBIT.minElevation,
      6,
    );
    expect(elevation(orbitPose(base, 0, 5, 1))).toBeCloseTo(
      ORBIT.maxElevation,
      6,
    );
  });
});

describe("clampPitch", () => {
  it("keeps the rig's elevation inside the orbit's limits", () => {
    const base = Math.atan2(
      CAMERA.up - CAMERA.targetZ,
      Math.hypot(CAMERA.back + CAMERA.ahead, CAMERA.side),
    );
    expect(clampPitch(-10)).toBeCloseTo(ORBIT.minElevation - base, 9);
    expect(clampPitch(10)).toBeCloseTo(ORBIT.maxElevation - base, 9);
    expect(clampPitch(0.2)).toBe(0.2);
  });
});

describe("advancePlayhead", () => {
  it("walks the line in real time and stops at the end", () => {
    expect(advancePlayhead(0, PLAY_SECONDS / 2)).toEqual({
      t: 0.5,
      playing: true,
    });
    expect(advancePlayhead(0.99, 1)).toEqual({ t: 1, playing: false });
  });
});

describe("pinchZoom", () => {
  it("scales the zoom the pinch started at, within the limits", () => {
    expect(pinchZoom(1, 100, 200)).toBe(2);
    expect(pinchZoom(2, 100, 50)).toBe(1);
    expect(pinchZoom(2, 100, 1000)).toBe(ORBIT.maxZoom);
    expect(pinchZoom(1, 0, 200)).toBe(1);
  });
});

describe("labels", () => {
  it("count like the HUD", () => {
    expect(playheadLabel(0, 50)).toBe("00 / 49");
    expect(playheadLabel(0.5, 50)).toBe("25 / 49");
    expect(playheadLabel(1, 50)).toBe("49 / 49");
    expect(zoomLabel(1)).toBe("1.0×");
    expect(zoomLabel(2.5)).toBe("2.5×");
  });
});

describe("holePolygon", () => {
  it("traces the viewport, then the frame, even-odd", () => {
    expect(holePolygon(10, 20.04, 110, 220)).toBe(
      "polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, 10px 20px, 10px 220px, 110px 220px, 110px 20px, 10px 20px)",
    );
  });
});

describe("nudge", () => {
  const v: ViewerState = {
    ...INITIAL_VIEWER,
    active: true,
    t: 0.5,
    yaw: 0.6,
    pitch: 0,
    zoom: 1.6,
  };

  it("moves a station at a time and stops at the ends", () => {
    expect(nudge(v, "forward", 50)).toMatchObject({
      t: 26 / 49,
      playing: false,
      touched: true,
    });
    expect(nudge(v, "back", 50).t).toBe(24 / 49);
    expect(nudge({ ...v, t: 1 }, "forward", 50).t).toBe(1);
    expect(nudge({ ...v, t: 0 }, "back", 50).t).toBe(0);
  });

  it("turns left anticlockwise, and a circle of turns comes home", () => {
    expect(nudge(v, "left", 50).yaw).toBeCloseTo(0.6 + TURN_STEP, 12);
    expect(nudge(v, "right", 50).yaw).toBeCloseTo(0.6 - TURN_STEP, 12);
    let yaw = v.yaw;
    for (let i = 0; i < 30; i++) yaw = nudge({ ...v, yaw }, "left", 50).yaw!;
    expect(yaw).toBeCloseTo(v.yaw, 9);
    expect(Math.abs(yaw)).toBeLessThanOrEqual(Math.PI);
  });

  it("reads the frame's keys", () => {
    expect(keyNudge("ArrowLeft", false)).toBe("left");
    expect(keyNudge("ArrowUp", false)).toBe("forward");
    expect(keyNudge("ArrowUp", true)).toBe("up");
    expect(keyNudge("ArrowDown", true)).toBe("down");
    expect(keyNudge("+", false)).toBe("in");
    expect(keyNudge("-", false)).toBe("out");
    expect(keyNudge("a", false)).toBeNull();
    expect(keyNudge("Tab", false)).toBeNull();
  });

  it("tilts and zooms within the orbit's limits", () => {
    expect(nudge(v, "up", 50).pitch).toBeCloseTo(TILT_STEP, 12);
    expect(nudge({ ...v, pitch: 9 }, "up", 50).pitch).toBe(clampPitch(9));
    expect(nudge(v, "in", 50).zoom).toBeCloseTo(2, 12);
    expect(nudge({ ...v, zoom: ORBIT.maxZoom }, "in", 50).zoom).toBe(
      ORBIT.maxZoom,
    );
    expect(nudge({ ...v, zoom: ORBIT.minZoom }, "out", 50).zoom).toBe(
      ORBIT.minZoom,
    );
  });
});

describe("ciudadStore's viewer", () => {
  beforeEach(() => ciudadStore.resetAll());

  it("takes the camera where the scroll has it, and follows the scroll until the visitor takes it", () => {
    ciudadStore.setPath(path);
    ciudadStore.setProgress(0.4);
    ciudadStore.activateViewer();
    expect(ciudadStore.getViewer()).toMatchObject({
      active: true,
      t: 0.4,
      yaw: 0,
      touched: false,
    });
    ciudadStore.setProgress(0.6);
    expect(ciudadStore.getViewer().t).toBe(0.6);
    expect(ciudadStore.getFlightT()).toBe(0.6);

    ciudadStore.setViewer({ t: 0.2, touched: true });
    ciudadStore.setProgress(0.9);
    expect(ciudadStore.getViewer().t).toBe(0.2);
    expect(ciudadStore.getFlightT()).toBe(0.2);
    expect(ciudadStore.getStation()).toBe(stationIndex(0.2, 3));
  });

  it("keeps the frame's camera through a canvas remount, back on the scroll's pose", () => {
    ciudadStore.setPath(path);
    ciudadStore.setProgress(0.4);
    ciudadStore.activateViewer();
    ciudadStore.setViewer({ t: 0.2, yaw: 1, touched: true });
    ciudadStore.resetCanvas();
    expect(ciudadStore.getPath()).toBeNull();
    expect(ciudadStore.getViewer()).toMatchObject({
      active: true,
      t: 0.4,
      yaw: 0,
      touched: false,
    });
    ciudadStore.setPath(path);
    ciudadStore.setProgress(0.5);
    expect(ciudadStore.getViewer().t).toBe(0.5);
  });

  it("gives the camera back to the scroll when the frame goes", () => {
    ciudadStore.setPath(path);
    ciudadStore.setProgress(0.9);
    ciudadStore.activateViewer();
    ciudadStore.setViewer({ t: 0.1, playing: true, touched: true });
    ciudadStore.deactivateViewer();
    expect(ciudadStore.getViewer()).toMatchObject({
      active: false,
      playing: false,
    });
    expect(ciudadStore.getFlightT()).toBe(0.9);
    expect(ciudadStore.getStation()).toBe(stationIndex(0.9, 3));
  });

  it("keeps the playhead on the line", () => {
    ciudadStore.activateViewer();
    ciudadStore.setViewer({ t: 1.4 });
    expect(ciudadStore.getViewer().t).toBe(1);
    ciudadStore.setViewer({ t: -2 });
    expect(ciudadStore.getViewer().t).toBe(0);
  });
});
