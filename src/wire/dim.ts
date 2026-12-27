/**
 * wire/dim.ts — How far the city steps back while something else has the
 * page's focus.
 *
 * The store carries a `focus` of 0–1 (a page raises it while something of
 * its own, say a pinned section, has the visitor's attention); CityCanvas
 * reads it every frame and
 * scales the edge and ground opacities by this factor.
 */
import { clamp01 } from "./viewer";

/** How much of the city's line opacity the focused element takes at full focus. */
export const CITY_DIM = 0.62;

/** Factor CityCanvas applies to EDGE_OPACITY and GROUND_OPACITY. */
export const cityDim = (focus: number): number => 1 - CITY_DIM * clamp01(focus);
