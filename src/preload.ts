/**
 * Inline script that starts fetching the index and the streets while the HTML
 * is parsed. Not a <link rel="preload">: WebKit doesn't reuse it for fetch().
 * Place it before the stylesheet.
 */
import { cityDataUrl } from "./data";

export interface CityPreload {
  index?: Promise<Response>;
  roads?: Promise<Response>;
}

const KEY = "__ciudadPreload";

/** Rejections are marked as handled: the canvas retries. */
export const cityPreloadScript = (): string =>
  `(function(){if(typeof fetch!=="function")return;` +
  `var f=function(u){var p=fetch(u,{priority:"low"});p.catch(function(){});return p};` +
  `globalThis.${KEY}={index:f(${JSON.stringify(cityDataUrl("index.json"))}),` +
  `roads:f(${JSON.stringify(cityDataUrl("roads.bin"))})}})();`;

/** Only once: a Response can be read a single time. */
export const takeCityPreload = (): CityPreload | undefined => {
  const g = globalThis as Record<string, unknown>;
  const taken = g[KEY] as CityPreload | undefined;
  if (taken) delete g[KEY];
  return taken;
};
