/**
 * preload.ts — The city's index and its streets, asked for by the page
 * before the canvas chunk has arrived.
 *
 * The canvas is loaded lazily (three.js), and it is the canvas that asks for
 * `index.json` and `roads.bin`: left to it, those two requests start half a
 * second after the HTML, and the first buildings and the traffic with them.
 * A `<link rel="preload" as="fetch">` closes that gap in Chromium and
 * Firefox, but WebKit never matches a `fetch()` to such a preload and
 * downloads both files twice. So the page runs this script inline in its
 * `<head>` instead: it starts the two `fetch()` calls itself and leaves the
 * promises where the canvas finds them (`takeCityPreload`), and every
 * engine makes exactly one request per file.
 *
 * Place the script before the stylesheet — an inline script waits for every
 * stylesheet above it — and give it the page's CSP nonce. A page that does
 * not run it loses nothing: the canvas asks for the files itself.
 */
import { cityDataUrl } from "./data";

/** What the page fetched ahead; either may be missing. */
export interface CityPreload {
  index?: Promise<Response>;
  roads?: Promise<Response>;
}

const KEY = "__ciudadPreload";

/**
 * The inline script, built for the data base in force when it is called.
 * Low priority, like the preload links it replaces: the files land in time
 * either way and should not delay the scripts the page needs first. A
 * rejection is marked handled so an offline page logs nothing until the
 * canvas asks and falls back.
 */
export const cityPreloadScript = (): string =>
  `(function(){if(typeof fetch!=="function")return;` +
  `var f=function(u){var p=fetch(u,{priority:"low"});p.catch(function(){});return p};` +
  `globalThis.${KEY}={index:f(${JSON.stringify(cityDataUrl("index.json"))}),` +
  `roads:f(${JSON.stringify(cityDataUrl("roads.bin"))})}})();`;

/**
 * What the page fetched ahead, to the first caller only: a Response is read
 * once, so a canvas mounted later asks for its own.
 */
export const takeCityPreload = (): CityPreload | undefined => {
  const g = globalThis as Record<string, unknown>;
  const taken = g[KEY] as CityPreload | undefined;
  if (taken) delete g[KEY];
  return taken;
};
