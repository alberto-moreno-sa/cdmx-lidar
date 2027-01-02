/**
 * Little-endian: uint32 header length, JSON header, then gzip: gw × gw uint16
 * heights and the uint16 ring pairs of each building.
 */
import { cityDataUrl } from "../data";

export interface BuildingAttrs {
  /** vertices in the ring */
  n: number;
  /** ground, metres above the ellipsoid */
  b: number;
  /** measured height, metres */
  h: number;
  /** footprint, m² */
  a: number;
  /** Overture class */
  c?: string | null;
  /** Overture name */
  t?: string | null;
}

export interface TileHeader {
  v: number;
  tx: number;
  ty: number;
  x0: number;
  y1: number;
  tile: number;
  grid: number;
  gw: number;
  zlo: number;
  zhi: number;
  buildings: BuildingAttrs[];
}

export interface Building extends BuildingAttrs {
  /** tile-local metres, [x0,y0, x1,y1, …], y north */
  ring: Float32Array;
}

export interface ParsedTile {
  tx: number;
  ty: number;
  /** north-west corner, projected metres */
  x0: number;
  y1: number;
  tile: number;
  grid: number;
  gw: number;
  /** metres, row-major */
  heights: Float32Array;
  zMin: number;
  zMax: number;
  buildings: Building[];
}

export const tileUrl = (tx: number, ty: number): string =>
  cityDataUrl(`t_${tx}_${ty}.bin`);

async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Rings are packed over 1500 m with a 250 m offset. */
const RING_SPAN = 1500 / 65535;
const RING_OFFSET = 250;

export const fetchTile = async (
  tx: number,
  ty: number,
  signal?: AbortSignal,
): Promise<ParsedTile> => {
  const res = await fetch(tileUrl(tx, ty), { signal });
  if (!res.ok)
    throw new Error(`Failed to fetch tile ${tx},${ty}: ${res.status}`);
  return parseTile(await res.arrayBuffer());
};

export const parseTile = async (buf: ArrayBuffer): Promise<ParsedTile> => {
  const headerLen = new DataView(buf).getUint32(0, true);
  const header = JSON.parse(
    new TextDecoder().decode(new Uint8Array(buf, 4, headerLen)),
  ) as TileHeader;
  if (header.v !== 1) throw new Error(`Unsupported tile version ${header.v}`);

  const raw = await gunzip(new Uint8Array(buf, 4 + headerLen));
  const u16 = new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength >> 1);

  const cells = header.gw * header.gw;
  const span = (header.zhi - header.zlo) / 65535;
  const heights = new Float32Array(cells);
  for (let i = 0; i < cells; i++) heights[i] = header.zlo + u16[i] * span;

  const buildings: Building[] = [];
  let p = cells;
  for (const b of header.buildings) {
    const ring = new Float32Array(b.n * 2);
    for (let i = 0; i < b.n; i++) {
      ring[i * 2] = u16[p + i * 2] * RING_SPAN - RING_OFFSET;
      // stored as distance south of the north edge
      ring[i * 2 + 1] = -(u16[p + i * 2 + 1] * RING_SPAN - RING_OFFSET);
    }
    p += b.n * 2;
    buildings.push({ ...b, ring });
  }

  return {
    tx: header.tx,
    ty: header.ty,
    x0: header.x0,
    y1: header.y1,
    tile: header.tile,
    grid: header.grid,
    gw: header.gw,
    heights,
    zMin: header.zlo,
    zMax: header.zhi,
    buildings,
  };
};

/** Metres; the tallest measures 236. */
export const MAX_BUILDING_HEIGHT = 240;
