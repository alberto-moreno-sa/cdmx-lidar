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

/** metres */
const EDGE_MARGIN = 300;

export const indexBounds = (
  i: Pick<CityIndex, "nx" | "ny" | "x0" | "y1" | "tile">,
): NonNullable<FlightPath["bounds"]> => ({
  min: [i.x0 + EDGE_MARGIN, i.y1 - i.ny * i.tile + EDGE_MARGIN],
  max: [i.x0 + i.nx * i.tile - EDGE_MARGIN, i.y1 - EDGE_MARGIN],
});

export const indexUrl = (): string => cityDataUrl("index.json");

/**
 * Checks the abort after every await: a preloaded response carries no signal.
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
