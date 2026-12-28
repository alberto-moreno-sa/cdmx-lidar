/**
 * wire/startup.ts — What the loop does first in a frame while the city loads.
 *
 * The streets land in one piece (roads.ts) while the tiles stream in over a
 * second or two, and the traffic's start-up takes three frames
 * (CityCanvas.tsx). Those frames come as soon as the streets are in, ahead
 * of any tile that has landed, so the people and the cars arrive with the
 * first buildings rather than after the last one; and a frame carries one
 * or the other, never both, so none of them runs long.
 */
export type FrameWork = "traffic" | "tiles" | "none";

export interface LoadState {
  /** the streets have landed */
  roads: boolean;
  /** the traffic is up and moving */
  traffic: boolean;
  /** decoded tiles waiting to be built */
  pending: number;
}

export const frameWork = (s: LoadState): FrameWork =>
  s.roads && !s.traffic ? "traffic" : s.pending > 0 ? "tiles" : "none";
