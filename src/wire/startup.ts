/**
 * The traffic's start-up goes before the tiles, and never both in one frame.
 */
export type FrameWork = "traffic" | "tiles" | "none";

export interface LoadState {
  roads: boolean;
  traffic: boolean;
  pending: number;
}

export const frameWork = (s: LoadState): FrameWork =>
  s.roads && !s.traffic ? "traffic" : s.pending > 0 ? "tiles" : "none";
