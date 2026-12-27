/**
 * data.ts — Where the city's files live.
 *
 * Everything the viewer fetches — `index.json`, the `t_{x}_{y}.bin` tiles,
 * `roads.bin` and the still pictures — sits under one base URL. It defaults
 * to `/data/city`, the path alberthiggs.com has always served the tiles
 * from; a consumer that hosts them elsewhere (a bucket, a CDN) sets the base
 * once, before the first component mounts.
 */
let base = "/data/city";

/** Points the viewer at another copy of the data. Trailing slashes are dropped. */
export const setCityDataBase = (url: string): void => {
  base = url.replace(/\/+$/, "");
};

export const getCityDataBase = (): string => base;

/** The URL of one file of the data set, e.g. `cityDataUrl("index.json")`. */
export const cityDataUrl = (file: string): string => `${base}/${file}`;
