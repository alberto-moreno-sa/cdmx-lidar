import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Hud } from "./Hud";

const LINES = ["REFORMA CORRIDOR · CDMX", "12,414 BUILDINGS"] as const;

describe("Hud", () => {
  it("renders the fixed lines first, pinned to the corner", () => {
    const html = renderToStaticMarkup(createElement(Hud, { lines: LINES }));
    expect(html).toContain('aria-label="Corridor readout"');
    expect(html.indexOf(LINES[0])).toBeLessThan(html.indexOf(LINES[1]));
    expect(html).toMatch(/class="[^"]*\bfixed\b/);
  });

  it("takes the consumer's classes after its own", () => {
    const html = renderToStaticMarkup(
      createElement(Hud, { lines: LINES, className: "max-lg:absolute" }),
    );
    const cls = /class="([^"]*)"/.exec(html)?.[1] ?? "";
    expect(cls.indexOf("fixed")).toBeLessThan(cls.indexOf("max-lg:absolute"));
  });

  it("says the stage is a still when told so", () => {
    const html = renderToStaticMarkup(
      createElement(Hud, { lines: LINES, still: true }),
    );
    expect(html).toContain("STILL VIEW");
  });
});
