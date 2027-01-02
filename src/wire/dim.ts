import { clamp01 } from "./viewer";

export const CITY_DIM = 0.62;

export const cityDim = (focus: number): number => 1 - CITY_DIM * clamp01(focus);
