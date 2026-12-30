/**
 * wire/cityIndex.ts — `index.json`: the tile grid and the flight's ground.
 */
import { cityDataUrl } from "../data";
import type { FlightPath, Vec2 } from "./corridor";

export interface CityIndex {
  nx: number;
  ny: number;
  x0: number;
  y1: number;
  tile: number;
  tiles: Array<{ tx: number; ty: number; n: number; bytes: number }>;
  flight: { ground: number; heading: number; stations: Vec2[] };
}

/** How far inside the last tiles the visitor is kept, metres: there is city to see past where they look. */
const EDGE_MARGIN = 300;

/** The box the tiles fill, a margin in: as far as the viewer can be taken by hand. */
export const indexBounds = (
  i: Pick<CityIndex, "nx" | "ny" | "x0" | "y1" | "tile">,
): NonNullable<FlightPath["bounds"]> => ({
  min: [i.x0 + EDGE_MARGIN, i.y1 - i.ny * i.tile + EDGE_MARGIN],
  max: [i.x0 + i.nx * i.tile - EDGE_MARGIN, i.y1 - EDGE_MARGIN],
});

/** Where the real data lives; setCityDataBase (data.ts) points it elsewhere. */
export const indexUrl = (): string => cityDataUrl("index.json");

/**
 * The index, from the response the page fetched ahead (preload.ts) when
 * there is one, else from the network. The abort is honoured after every
 * await even on a preloaded response, which carries no signal: a canvas
 * that has gone must not write the store.
 */
export const fetchCityIndex = async (
  url: string,
  signal?: AbortSignal,
  preloaded?: Promise<Response>,
): Promise<CityIndex> => {
  const res = await (preloaded ?? fetch(url, { signal }));
  signal?.throwIfAborted();
  if (!res.ok) throw new Error(`index ${res.status}`);
  const index = (await res.json()) as CityIndex;
  signal?.throwIfAborted();
  return index;
};
