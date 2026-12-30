/**
 * @alberthiggs/ciudad-viewer — the measured city.
 *
 * The viewer half of the cdmx-lidar repository: the tiles it streams are
 * written by the Python pipeline in `cdmx_lidar/` and shipped in `data/city/`.
 *
 * This entry has no three.js in it: the store, the hooks, the HUD and the
 * labels, the still picture and the pure maths a page needs around the
 * stage. The stage itself is `@alberthiggs/ciudad-viewer/canvas`, meant for
 * `lazy(() => import(...))`.
 */
export { setCityDataBase, getCityDataBase, cityDataUrl } from "./data";
export { cityPreloadScript } from "./preload";
export { useWebGL } from "./hooks/useWebGL";
export { usePrefersReducedMotion } from "./hooks/usePrefersReducedMotion";
export {
  ciudadStore,
  useStation,
  useFlightPath,
  useLoadState,
  useViewer,
  useViewerActive,
  useLandmarks,
  useHover,
  useTraffic,
} from "./wire/ciudadStore";
export type {
  TileSource,
  LoadState,
  PointerState,
  FrameRect,
  HoverState,
  TrafficSummary,
} from "./wire/ciudadStore";
export { Hud } from "./wire/Hud";
export { StaticCity } from "./wire/StaticCity";
export { LandmarkLabels } from "./wire/LandmarkLabels";
export { useScrollDrive } from "./wire/useScrollDrive";
export {
  useVeilHole,
  VEIL_COLUMN_ID,
  VEIL_ID,
  VEIL_SOLID_ID,
} from "./wire/useVeilHole";
export { cityDim, CITY_DIM } from "./wire/dim";
export {
  CAMERA,
  HOLD_DRIFT,
  flightProgress,
  scrollProgress,
  stationAt,
  stationIndex,
  alongPath,
  cameraPose,
  damp,
} from "./wire/corridor";
export {
  REFORMA_AXIS,
  FLIGHT,
  avenueDirection,
  distanceToAvenue,
  reformaFlight,
} from "./wire/avenue";
export type { FlightPath, Hold, Pose, Vec2, Vec3 } from "./wire/corridor";
export {
  ORBIT,
  INITIAL_VIEWER,
  VIEWER_PITCH,
  VIEWER_ZOOM,
  PLAY_SECONDS,
  clamp01,
  clampZoom,
  clampPitch,
  orbitPose,
  advancePlayhead,
  pinchZoom,
  playheadLabel,
  zoomLabel,
  holePolygon,
} from "./wire/viewer";
export type { ViewerState, WindowView } from "./wire/viewer";
export {
  FOV,
  NO_PAN,
  TURN_STEP,
  TILT_STEP,
  ZOOM_STEP,
  wrapYaw,
  nudge,
  keyNudge,
  viewerPose,
  viewerPlace,
  viewerBearing,
  travel,
  dragCity,
  turnCity,
  zoomAt,
  returnTo,
} from "./wire/roam";
export type { Aim, Nudge } from "./wire/roam";
export { holdNudge, releaseNudge, releaseHolds, HOLD_MS } from "./wire/holds";
export { useViewerGestures } from "./wire/useViewerGestures";
export {
  LANDMARKS,
  MONUMENTS,
  LABELS_ID,
  LABEL_ATTR,
  KEEP_CLEAR_ATTR,
  matchLandmark,
  nearestStation,
  yawToward,
  ringCentroid,
  formatHeight,
  formatPublished,
} from "./wire/landmarks";
export type { Landmark, LandmarkDef } from "./wire/landmarks";
export {
  ANGEL_TOP,
  DIANA_TOP,
  angelSegments,
  dianaSegments,
  monumentSegments,
} from "./wire/monuments";
export {
  HERO_COORDS,
  heroPoint,
  formatCoords,
  formatMetres,
} from "./wire/geojson";
export type { HeroPoint, HeroPointProperties } from "./wire/geojson";
export { fetchTile, tileUrl, tileKey } from "./wire/tileLoader";
export type {
  ParsedTile,
  Building,
  BuildingAttrs,
  TileHeader,
} from "./wire/tileLoader";
