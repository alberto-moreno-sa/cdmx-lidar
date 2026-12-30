import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchCityIndex, indexBounds, type CityIndex } from "./cityIndex";

const INDEX: CityIndex = {
  nx: 1,
  ny: 1,
  x0: 0,
  y1: 0,
  tile: 500,
  tiles: [{ tx: 0, ty: 0, n: 12, bytes: 4096 }],
  flight: { ground: 2240, heading: 100, stations: [] },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchCityIndex", () => {
  it("reads the index from the response the page fetched ahead, without asking again", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const index = await fetchCityIndex(
      "/data/city/index.json",
      undefined,
      Promise.resolve(Response.json(INDEX)),
    );
    expect(index).toEqual(INDEX);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("asks for the index itself when the page did not", async () => {
    const fetch = vi.fn(() => Promise.resolve(Response.json(INDEX)));
    vi.stubGlobal("fetch", fetch);
    const { signal } = new AbortController();
    const index = await fetchCityIndex("/data/city/index.json", signal);
    expect(index).toEqual(INDEX);
    expect(fetch).toHaveBeenCalledWith("/data/city/index.json", { signal });
  });

  it("refuses a response that is not the index", async () => {
    await expect(
      fetchCityIndex(
        "/data/city/index.json",
        undefined,
        Promise.resolve(new Response("gone", { status: 404 })),
      ),
    ).rejects.toThrow("index 404");
  });

  it("drops an index fetched ahead that lands after the canvas has gone", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      fetchCityIndex(
        "/data/city/index.json",
        controller.signal,
        Promise.resolve(Response.json(INDEX)),
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("indexBounds", () => {
  it("is the box the tiles fill, a margin in", () => {
    const { min, max } = indexBounds({
      ...INDEX,
      nx: 11,
      ny: 7,
      x0: 478500,
      y1: 2150000,
    });
    expect(min[0]).toBeGreaterThan(478500);
    expect(max[0]).toBeLessThan(484000);
    expect(min[1]).toBeGreaterThan(2146500);
    expect(max[1]).toBeLessThan(2150000);
  });
});
