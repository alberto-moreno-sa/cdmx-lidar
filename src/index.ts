/**
 * @alberthiggs/ciudad-viewer — the measured city.
 *
 * This entry has no three.js in it: the store, the hooks, the HUD and the
 * labels, the still picture and the pure maths a page needs around the
 * stage. The stage itself is `@alberthiggs/ciudad-viewer/canvas` and the
 * solid flyover `@alberthiggs/ciudad-viewer/survey`, both meant for
 * `lazy(() => import(...))`.
 */
export { setCityDataBase, getCityDataBase, cityDataUrl } from "./data";
export { useWebGL } from "./hooks/useWebGL";
export { usePrefersReducedMotion } from "./hooks/usePrefersReducedMotion";
export {
  ciudadStore,
  useStation,
  useFlightPath,
  useLoadState,
  useViewer,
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
export { useVeilHole, VEIL_ID, VEIL_SOLID_ID } from "./wire/useVeilHole";
export { cityDim, CITY_DIM } from "./wire/dim";
export {
  CAMERA,
  HOLD_DRIFT,
  flightProgress,
  scrollProgress,
  stationAt,
  stationIndex,
  cameraPose,
  damp,
} from "./wire/corridor";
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
export type { ViewerState } from "./wire/viewer";
export {
  LANDMARKS,
  LABELS_ID,
  LABEL_ATTR,
  matchLandmark,
  nearestStation,
  yawToward,
  ringCentroid,
  formatHeight,
  formatPublished,
} from "./wire/landmarks";
export type { Landmark, LandmarkDef } from "./wire/landmarks";
export {
  HERO_COORDS,
  heroPoint,
  formatCoords,
  formatMetres,
} from "./wire/geojson";
export type { HeroPoint, HeroPointProperties } from "./wire/geojson";
export { fetchTile, tileUrl, tileKey } from "./solid/tileLoader";
export type {
  ParsedTile,
  Building,
  BuildingAttrs,
  TileHeader,
} from "./solid/tileLoader";
