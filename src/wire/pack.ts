/**
 * wire/pack.ts — The same vertices in fewer bytes.
 *
 * The builders (wireframe.ts, volumes.ts) think in float metres and unit
 * colours: 24 bytes a line vertex, 28 a glass one. The GPU needs neither.
 * Inside a tile four centimetres is finer than the measurement, so a position
 * is three 16-bit integers on a grid of `GRID` steps a metre and the object
 * that draws it carries the scale back (`UNIT`); a colour is four bytes, as
 * it reached the page in the first place. Twelve bytes a vertex, each
 * attribute on the four-byte boundary the graphics APIs want.
 */

/** Steps a metre; 16 bits then reach 1,310 m either way, past anything a tile's file can say (tileLoader.ts). */
export const GRID = 25;
/** The scale of the object that draws packed positions. */
export const UNIT = 1 / GRID;

const LIMIT = 32767;

/** One coordinate, metres, on the grid; anything out of reach stops at its edge. */
export const pack = (metres: number): number =>
  Math.max(-LIMIT, Math.min(LIMIT, Math.round(metres * GRID)));

/** One colour channel or alpha, 0–1, as a byte. */
export const byte = (unit: number): number =>
  Math.max(0, Math.min(255, Math.round(unit * 255)));

/** [x,y,z] in metres → [x,y,z,0] on the grid. */
export const packPositions = (xyz: Float32Array): Int16Array => {
  const n = xyz.length / 3;
  const out = new Int16Array(n * 4);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 3; k++) out[i * 4 + k] = pack(xyz[i * 3 + k]);
  return out;
};

/** [r,g,b] in unit floats → [r,g,b,255] in bytes. */
export const packColors = (rgb: Float32Array): Uint8Array => {
  const n = rgb.length / 3;
  const out = new Uint8Array(n * 4).fill(255);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 3; k++) out[i * 4 + k] = byte(rgb[i * 3 + k]);
  return out;
};
