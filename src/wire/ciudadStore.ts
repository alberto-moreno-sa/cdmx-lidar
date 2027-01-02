/**
 * Outside React: progress is written and read every frame. The HUD only
 * subscribes to the slices that change what it shows.
 */
import { useSyncExternalStore } from "react";
import { stationIndex, type FlightPath } from "./corridor";
import { releaseHolds } from "./holds";
import type { Landmark } from "./landmarks";
import {
  INITIAL_VIEWER,
  clamp01,
  type ViewerState,
  type WindowView,
} from "./viewer";

export type TileSource = "none" | "lidar" | "sample";

export interface LoadState {
  source: TileSource;
  tiles: number;
  total: number;
  bytes: number;
  ready: boolean;
  /**
   * Context lost, renderer threw or chunk failed. Survives resetCanvas():
   * clearing it would remount the canvas and fail again.
   */
  lost: boolean;
}

/** Viewport pixels and clip space. */
export interface PointerState {
  x: number;
  y: number;
  nx: number;
  ny: number;
}

/** Viewport pixels. */
export interface FrameRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  view?: WindowView;
}

export interface HoverState {
  name: string | null;
  /** metres */
  h: number;
  /** m² */
  a: number;
  use: string | null;
  /** viewport px */
  x: number;
  y: number;
}

/** Null until roads.bin loads. */
export interface TrafficSummary {
  vehicles: number;
  people: number;
  km: number;
}

const INITIAL_LOAD: LoadState = {
  source: "none",
  tiles: 0,
  total: 0,
  bytes: 0,
  ready: false,
  lost: false,
};

const NO_LANDMARKS: Landmark[] = [];

type Listener = () => void;
const listeners = new Set<Listener>();

let progress = 0;
let station = 0;
/** 0–1 */
let focus = 0;
let path: FlightPath | null = null;
let load: LoadState = INITIAL_LOAD;
let viewer: ViewerState = INITIAL_VIEWER;
let steeredAt = -Infinity;
let landmarks: Landmark[] = NO_LANDMARKS;
let pointer: PointerState | null = null;
let hover: HoverState | null = null;
let frame: FrameRect | null = null;
let traffic: TrafficSummary | null = null;

const emit = () => {
  for (const l of listeners) l();
};

const subscribe = (l: Listener): (() => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

const flightT = (): number => (viewer.active ? viewer.t : progress);

/** True when it changed. */
const syncStation = (): boolean => {
  const next = path ? stationIndex(flightT(), path.stations.length) : 0;
  if (next === station) return false;
  station = next;
  return true;
};

export const ciudadStore = {
  getProgress: () => progress,
  setProgress(p: number) {
    progress = p;
    const drives = viewer.active && !viewer.touched;
    if (drives) viewer = { ...viewer, t: p };
    if (syncStation() || drives) emit();
  },
  getFlightT: flightT,
  getFocus: () => focus,
  /** Nothing subscribes to it: the canvas reads it every frame. */
  setFocus(next: number) {
    focus = next;
  },
  getStation: () => station,
  getPath: () => path,
  setPath(next: FlightPath) {
    path = next;
    syncStation();
    emit();
  },
  getViewer: () => viewer,
  /** Starts where the scroll is, so there is no cut. */
  activateViewer() {
    viewer = { ...INITIAL_VIEWER, active: true, t: progress };
    syncStation();
    emit();
  },
  deactivateViewer() {
    if (!viewer.active) return;
    viewer = { ...viewer, active: false, playing: false };
    releaseHolds();
    pointer = null;
    if (hover) hover = null;
    syncStation();
    emit();
  },
  setViewer(patch: Partial<ViewerState>) {
    viewer = { ...viewer, ...patch, t: clamp01(patch.t ?? viewer.t) };
    syncStation();
    emit();
  },
  /** setViewer for gestures: the camera follows more closely. */
  steer(patch: Partial<ViewerState>) {
    steeredAt = performance.now();
    ciudadStore.setViewer(patch);
  },
  getSteeredAt: () => steeredAt,
  getLandmarks: () => landmarks,
  addLandmarks(found: Landmark[]) {
    const fresh = found.filter((f) => !landmarks.some((l) => l.id === f.id));
    if (fresh.length === 0) return;
    landmarks = [...landmarks, ...fresh];
    emit();
  },
  getFrame: () => frame,
  setFrame(next: FrameRect | null) {
    frame = next;
  },
  getPointer: () => pointer,
  setPointer(next: PointerState | null) {
    pointer = next;
  },
  getHover: () => hover,
  setHover(next: HoverState | null) {
    if (next === hover) return;
    hover = next;
    emit();
  },
  getLoad: () => load,
  setLoad(patch: Partial<LoadState>) {
    load = { ...load, ...patch };
    emit();
  },
  getTraffic: () => traffic,
  setTraffic(next: TrafficSummary | null) {
    traffic = next;
    emit();
  },
  /** Keeps the scroll, `lost` and whether the viewer is active. */
  resetCanvas() {
    path = null;
    station = 0;
    viewer = { ...INITIAL_VIEWER, active: viewer.active, t: progress };
    landmarks = NO_LANDMARKS;
    pointer = null;
    hover = null;
    frame = null;
    traffic = null;
    load = { ...INITIAL_LOAD, lost: load.lost };
    emit();
  },
  resetAll() {
    progress = 0;
    station = 0;
    focus = 0;
    path = null;
    viewer = INITIAL_VIEWER;
    steeredAt = -Infinity;
    releaseHolds();
    landmarks = NO_LANDMARKS;
    pointer = null;
    hover = null;
    frame = null;
    traffic = null;
    load = INITIAL_LOAD;
    emit();
  },
  subscribe,
};

const serverStation = () => 0;
const serverPath = (): FlightPath | null => null;
const serverLoad = () => INITIAL_LOAD;
const serverViewer = () => INITIAL_VIEWER;
const viewerActive = (): boolean => viewer.active;
const serverViewerActive = () => false;
const serverLandmarks = () => NO_LANDMARKS;
const serverHover = (): HoverState | null => null;
const serverTraffic = (): TrafficSummary | null => null;

export const useStation = (): number =>
  useSyncExternalStore(subscribe, ciudadStore.getStation, serverStation);

export const useFlightPath = (): FlightPath | null =>
  useSyncExternalStore(subscribe, ciudadStore.getPath, serverPath);

export const useLoadState = (): LoadState =>
  useSyncExternalStore(subscribe, ciudadStore.getLoad, serverLoad);

export const useViewer = (): ViewerState =>
  useSyncExternalStore(subscribe, ciudadStore.getViewer, serverViewer);

export const useViewerActive = (): boolean =>
  useSyncExternalStore(subscribe, viewerActive, serverViewerActive);

export const useLandmarks = (): Landmark[] =>
  useSyncExternalStore(subscribe, ciudadStore.getLandmarks, serverLandmarks);

export const useHover = (): HoverState | null =>
  useSyncExternalStore(subscribe, ciudadStore.getHover, serverHover);

export const useTraffic = (): TrafficSummary | null =>
  useSyncExternalStore(subscribe, ciudadStore.getTraffic, serverTraffic);
