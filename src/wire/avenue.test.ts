import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  FLIGHT,
  REFORMA_AXIS,
  avenueDirection,
  distanceToAvenue,
  reformaFlight,
} from "./avenue";
import { CAMERA, alongPath, cameraPose } from "./corridor";
import { MONUMENTS } from "./landmarks";

const index = JSON.parse(readFileSync("data/city/index.json", "utf8")) as {
  x0: number;
  y1: number;
  tile: number;
  flight: { ground: number };
  tiles: Array<{ tx: number; ty: number }>;
};

const ANGEL: [number, number] = [482402, 2148097];
const CASTILLO: [number, number] = [480927, 2147369];
const TORRE_MAYOR: [number, number] = [481609.9, 2147775.5];
const PUNTA_REFORMA: [number, number] = [483133.3, 2148375.6];

describe("the avenue", () => {
  it("runs north-east at 64°, through both ends of its axis", () => {
    const [ux, uy] = avenueDirection();
    const bearing = (Math.atan2(ux, uy) * 180) / Math.PI;
    expect(bearing).toBeGreaterThan(62);
    expect(bearing).toBeLessThan(66);
    expect(distanceToAvenue(...REFORMA_AXIS.from)).toBeCloseTo(0, 6);
    expect(distanceToAvenue(...REFORMA_AXIS.to)).toBeCloseTo(0, 6);
  });

  it("has the towers to either side and the monuments on it", () => {
    const mayor = distanceToAvenue(...TORRE_MAYOR);
    expect(mayor).toBeGreaterThan(55);
    expect(mayor).toBeLessThan(85);
    const bbva = distanceToAvenue(481658.5, 2147619.7);
    expect(bbva).toBeGreaterThan(75);
    expect(bbva).toBeLessThan(110);
    for (const m of MONUMENTS) {
      expect(m.kind).toBe("monument");
      expect(distanceToAvenue(m.x, m.y)).toBeLessThan(12);
    }
  });
});

describe("reformaFlight", () => {
  const path = reformaFlight(index.flight.ground);
  const origin = path.stations[0];

  it("is fifty stations down the axis, heading south-west", () => {
    expect(path.stations).toHaveLength(FLIGHT.stations);
    expect(path.ground).toBe(index.flight.ground);
    expect(path.heading).toBeGreaterThan(243);
    expect(path.heading).toBeLessThan(245);
    for (const [x, y] of path.stations)
      expect(distanceToAvenue(x, y)).toBeLessThan(0.01);
    const step = FLIGHT.length / (FLIGHT.stations - 1);
    for (let i = 1; i < path.stations.length; i++) {
      const [ax, ay] = path.stations[i - 1];
      const [bx, by] = path.stations[i];
      expect(Math.hypot(bx - ax, by - ay)).toBeCloseTo(step, 6);
    }
  });

  it("starts north-east of the Ángel and ends with the Castillo ahead", () => {
    expect(alongPath(ANGEL, path)).toBeGreaterThan(FLIGHT.lead - 10);
    expect(alongPath(ANGEL, path)).toBeLessThan(FLIGHT.lead + 10);
    expect(alongPath(PUNTA_REFORMA, path)).toBeLessThan(0);
    expect(alongPath(TORRE_MAYOR, path)).toBeGreaterThan(1200);
    expect(alongPath(TORRE_MAYOR, path)).toBeLessThan(1400);
    const { target } = cameraPose(1, path, origin);
    const miss = Math.hypot(
      target[0] + origin[0] - CASTILLO[0],
      target[1] + origin[1] - CASTILLO[1],
    );
    expect(miss).toBeLessThan(150);
  });

  it("opens with the camera on the avenue, the Ángel straight ahead", () => {
    const { position, target } = cameraPose(0, path, origin);
    expect(
      distanceToAvenue(position[0] + origin[0], position[1] + origin[1]),
    ).toBeLessThan(1);
    expect(position[2]).toBe(CAMERA.up);
    const vx = ANGEL[0] - (position[0] + origin[0]);
    const vy = ANGEL[1] - (position[1] + origin[1]);
    const lx = target[0] - position[0];
    const ly = target[1] - position[1];
    const cos = (vx * lx + vy * ly) / (Math.hypot(vx, vy) * Math.hypot(lx, ly));
    expect(cos).toBeGreaterThan(Math.cos(Math.PI / 180));
    const dist = Math.hypot(vx, vy);
    expect(dist).toBeGreaterThan(600);
    expect(dist).toBeLessThan(700);
  });

  it("stays inside the tile grid", () => {
    const txs = index.tiles.map((t) => t.tx);
    const tys = index.tiles.map((t) => t.ty);
    const xMin = index.x0 + Math.min(...txs) * index.tile;
    const xMax = index.x0 + (Math.max(...txs) + 1) * index.tile;
    const yMax = index.y1 - Math.min(...tys) * index.tile;
    const yMin = index.y1 - (Math.max(...tys) + 1) * index.tile;
    for (const t of [0, 0.5, 1]) {
      const { position } = cameraPose(t, path, origin);
      const x = position[0] + origin[0];
      const y = position[1] + origin[1];
      expect(x).toBeGreaterThan(xMin);
      expect(x).toBeLessThan(xMax);
      expect(y).toBeGreaterThan(yMin);
      expect(y).toBeLessThan(yMax);
    }
  });
});
