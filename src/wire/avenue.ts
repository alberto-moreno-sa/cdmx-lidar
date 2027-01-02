import type { Finale, FlightPath, Vec2 } from "./corridor";

/**
 * EPSG:6369 metres, bearing 64°. Fitted to the carriageways in roads.bin (73
 * vertices, 20 m rms), from Reforma 505/510 to the Ángel.
 */
export const REFORMA_AXIS: { readonly from: Vec2; readonly to: Vec2 } = {
  from: [481630, 2147708],
  to: [482404, 2148089],
};

/** metres */
export const FLIGHT = {
  /** From the Ángel to the first station. */
  lead: 440,
  /** Ángel at 440 m, Diana at 870 m, Torre Mayor at 1,290 m. */
  length: 1800,
  stations: 50,
} as const;

export const FINALE = {
  around: [480944.8, 2147373.4],
  from: 0.84,
  // 48° south of CASTLE.turn.
  bearing: 0.3556 - 0.8378,
  radius: 160,
  up: 86,
  targetZ: 55,
  span: 0.92,
} as const satisfies Finale;

/** South-west to north-east. */
export const avenueDirection = (): Vec2 => {
  const dx = REFORMA_AXIS.to[0] - REFORMA_AXIS.from[0];
  const dy = REFORMA_AXIS.to[1] - REFORMA_AXIS.from[1];
  const len = Math.hypot(dx, dy);
  return [dx / len, dy / len];
};

export const distanceToAvenue = (x: number, y: number): number => {
  const [ux, uy] = avenueDirection();
  const px = x - REFORMA_AXIS.from[0];
  const py = y - REFORMA_AXIS.from[1];
  return Math.abs(px * uy - py * ux);
};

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
  // Clockwise from north.
  const heading = (Math.atan2(-ux, -uy) * 180) / Math.PI;
  return {
    ground,
    heading: (heading + 360) % 360,
    stations,
    ...(bounds ? { bounds } : {}),
    finale: { ...FINALE, around: [...FINALE.around] },
  };
};
