import { afterEach, describe, expect, it } from "vitest";
import { cityDataUrl, getCityDataBase, setCityDataBase } from "./data";

afterEach(() => setCityDataBase("/data/city"));

describe("city data base", () => {
  it("defaults to the site's /data/city", () => {
    expect(getCityDataBase()).toBe("/data/city");
    expect(cityDataUrl("index.json")).toBe("/data/city/index.json");
    expect(cityDataUrl("t_3_4.bin")).toBe("/data/city/t_3_4.bin");
  });

  it("accepts an absolute base and drops its trailing slash", () => {
    setCityDataBase("https://cdn.example/city/");
    expect(cityDataUrl("still-1600.webp")).toBe(
      "https://cdn.example/city/still-1600.webp",
    );
  });
});
