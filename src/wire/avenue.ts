/**
 * wire/avenue.ts — Paseo de la Reforma itself, as a line, and the flight
 * down it.
 *
 * The page opens over the avenue and flies it: the camera on its axis, the
 * carriageway running straight up the frame, from north-east of the Ángel
 * south-west past the Diana and the tallest towers, through the park gate
 * and over the Bosque to the Castillo de Chapultepec on its hill — which the
 * avenue was laid out to face. Pure maths, so the store, the controls and
 * vitest agree on where the line is.
 */
import type { Finale, FlightPath, Vec2 } from "./corridor";

/**
 * The avenue's centreline in projected metres (EPSG:6369), bearing 64°:
 * fitted through the carriageways in roads.bin (OpenStreetMap, 73 vertices,
 * 20 m rms) from the gap between Torre Mayor and Torre BBVA — Reforma 505
 * and 510, which face each other across it — to the Ángel, whose column
 * stands 5 m off the line. The towers located in the tiles agree: Mayor,
 * Chapultepec Uno, Torre Reforma, Libertad, Diana and HSBC 70–150 m to the
 * north of it, BBVA and Punta Reforma 60–90 m to the south. It is straight
 * well past both ends, and its south-western prolongation crosses the park
 * to the Castillo (the museum's footprint lies 35 m off it, 2.1 km from the
 * Ángel).
 */
export const REFORMA_AXIS: { readonly from: Vec2; readonly to: Vec2 } = {
  from: [481630, 2147708],
  to: [482404, 2148089],
};

/** The flight down the avenue, metres. */
export const FLIGHT = {
  /**
   * How far north-east of the Ángel the first station is: with the camera
   * rig (corridor.ts: CAMERA) this puts the column 630 m ahead of the lens,
   * mid-frame, the four tallest towers closing the vista beyond it.
   */
  lead: 440,
  /**
   * How far the line runs south-west from there: past the Ángel at 440 m,
   * the Diana at 870 m, between Torre Mayor and BBVA at 1,290 m, through the
   * gate at 1,300 m and up the hill, the last station's look-ahead on the
   * Castillo.
   */
  length: 1800,
  stations: 50,
} as const;

/**
 * How the flight ends: over the corner of the Castillo's terrace, the long
 * front on the esplanade and the end that faces the avenue both in view, the
 * towers of Polanco behind. It looks 20 m along the building from the tower
 * (castle.ts: CASTLE), nearer the middle of what is seen.
 */
export const FINALE = {
  around: [480944.8, 2147373.4],
  from: 0.84,
  // Forty-eight degrees round from the avenue end (CASTLE.turn), to the south.
  bearing: 0.3556 - 0.8378,
  radius: 160,
  up: 86,
  targetZ: 55,
  span: 0.92,
} as const satisfies Finale;

/** Unit vector up the avenue, south-west to north-east. */
export const avenueDirection = (): Vec2 => {
  const dx = REFORMA_AXIS.to[0] - REFORMA_AXIS.from[0];
  const dy = REFORMA_AXIS.to[1] - REFORMA_AXIS.from[1];
  const len = Math.hypot(dx, dy);
  return [dx / len, dy / len];
};

/** Metres from a projected point to the avenue's axis, as a line. */
export const distanceToAvenue = (x: number, y: number): number => {
  const [ux, uy] = avenueDirection();
  const px = x - REFORMA_AXIS.from[0];
  const py = y - REFORMA_AXIS.from[1];
  return Math.abs(px * uy - py * ux);
};

/**
 * The flight path: FLIGHT.stations points FLIGHT.length / (stations − 1)
 * apart down the avenue's axis, heading south-west, with `ground` (metres
 * above the ellipsoid the scene calls z = 0) and `bounds`, how much city
 * there is, from the LiDAR index.
 */
export const reformaFlight = (
  ground: number,
  bounds?: FlightPath["bounds"],
): FlightPath => {
  const [ux, uy] = avenueDirection();
  const [ax, ay] = REFORMA_AXIS.to;
  const sx = ax + ux * FLIGHT.lead;
  const sy = ay + uy * FLIGHT.lead;
  const n = FLIGHT.stations;
  const step = FLIGHT.length / (n - 1);
  const stations: Vec2[] = Array.from({ length: n }, (_, i) => [
    sx - ux * step * i,
    sy - uy * step * i,
  ]);
  // Degrees clockwise from north, of the way the flight goes.
  const heading = (Math.atan2(-ux, -uy) * 180) / Math.PI;
  return {
    ground,
    heading: (heading + 360) % 360,
    stations,
    ...(bounds ? { bounds } : {}),
    finale: { ...FINALE, around: [...FINALE.around] },
  };
};
