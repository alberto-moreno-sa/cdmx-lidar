/**
 * Positions as int16 on a 4 cm grid and colours as bytes: 12 bytes a vertex
 * instead of 24 to 28.
 */

/** Steps per metre: 16 bits reach 1,310 m either way. */
export const GRID = 25;
export const UNIT = 1 / GRID;

const LIMIT = 32767;

/** Clamped to the range. */
export const pack = (metres: number): number =>
  Math.max(-LIMIT, Math.min(LIMIT, Math.round(metres * GRID)));

export const byte = (unit: number): number =>
  Math.max(0, Math.min(255, Math.round(unit * 255)));

export const packPositions = (xyz: Float32Array): Int16Array => {
  const n = xyz.length / 3;
  const out = new Int16Array(n * 4);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 3; k++) out[i * 4 + k] = pack(xyz[i * 3 + k]);
  return out;
};

export const packColors = (rgb: Float32Array): Uint8Array => {
  const n = rgb.length / 3;
  const out = new Uint8Array(n * 4).fill(255);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 3; k++) out[i * 4 + k] = byte(rgb[i * 3 + k]);
  return out;
};
