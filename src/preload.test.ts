import { afterEach, describe, expect, it, vi } from "vitest";
import { setCityDataBase } from "./data";
import { cityPreloadScript, takeCityPreload } from "./preload";

/** Runs the inline script as a page's <head> would. */
const run = (script: string): void => {
  new Function(script)();
};

afterEach(() => {
  vi.unstubAllGlobals();
  setCityDataBase("/data/city");
  takeCityPreload();
});

describe("cityPreloadScript", () => {
  it("asks for the index and the streets, from where the data lives", () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", (url: string) => {
      asked.push(url);
      return Promise.resolve(new Response("{}"));
    });
    setCityDataBase("https://cdn.example/city/");
    run(cityPreloadScript());
    expect(asked).toEqual([
      "https://cdn.example/city/index.json",
      "https://cdn.example/city/roads.bin",
    ]);
  });

  it("asks at low priority, behind the scripts the page needs first", () => {
    let init: RequestInit | undefined;
    vi.stubGlobal("fetch", (_url: string, i?: RequestInit) => {
      init = i;
      return Promise.resolve(new Response("{}"));
    });
    run(cityPreloadScript());
    expect(init).toEqual({ priority: "low" });
  });

  it("hands the canvas the responses, once: a response is read once", async () => {
    const index = new Response("{}");
    const roads = new Response("");
    vi.stubGlobal("fetch", (url: string) =>
      Promise.resolve(url.endsWith("index.json") ? index : roads),
    );
    run(cityPreloadScript());
    const taken = takeCityPreload();
    await expect(taken?.index).resolves.toBe(index);
    await expect(taken?.roads).resolves.toBe(roads);
    expect(takeCityPreload()).toBeUndefined();
  });

  it("keeps a failed request quiet until the canvas asks for it", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    run(cityPreloadScript());
    await new Promise((r) => setTimeout(r, 0));
    process.off("unhandledRejection", unhandled);
    expect(unhandled).not.toHaveBeenCalled();
    await expect(takeCityPreload()?.index).rejects.toThrow("offline");
  });

  it("does nothing where there is no fetch", () => {
    vi.stubGlobal("fetch", undefined);
    expect(() => run(cityPreloadScript())).not.toThrow();
    expect(takeCityPreload()).toBeUndefined();
  });
});

describe("takeCityPreload", () => {
  it("has nothing when the page did not run the script", () => {
    expect(takeCityPreload()).toBeUndefined();
  });
});
