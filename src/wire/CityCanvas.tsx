/**
 * wire/CityCanvas.tsx — The measured city, as wire, driven by scroll.
 *
 * Client-only. Streams the CDMX LiDAR tiles (77 × ~50 KB under
 * `/data/city/`) nearest-first around the camera, turns each into wire —
 * building edges and a sparse ground — and flies a camera
 * along the 50 flight stations as the page scrolls. Nothing blocks: the HTML
 * is already on screen, the reference grid draws on the first frame, and each
 * tile fades in as it lands. While the viewer frame is on screen the
 * camera is the viewer's instead (ciudadStore, roam.ts): its playhead, its
 * orbit, and the corridor eased back to the centre of the screen. The same
 * footprints then also get glass faces (volumes.ts), the towers the tiles
 * name get a label placed over their roof each frame (landmarks.ts), and the
 * building under the cursor is picked for the hover readout. Once the
 * streets have landed (roads.ts) the traffic runs on them every frame
 * (traffic.ts, trafficLayer.ts): simulated, and the HUD says so. The
 * buildings on the avenue carry façades that fade in as the camera nears them
 * (facades.ts), and the Castillo de Chapultepec is drawn in place of its box
 * (castle.ts), on a finer mesh of its hill.
 *
 * Plain three.js rather than react-three-fiber: the scene is a few dozen
 * objects that change on scroll, not a component tree, and skipping the
 * reconciler keeps this chunk small. If the index is unreachable the
 * deterministic sample tile from `sampleTile.ts` is drawn instead, so the
 * hero never shows an empty stage.
 */
import { useEffect, useRef } from "react";
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Fog,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Vector2 as ScreenPoint,
  Vector3,
  WebGLRenderer,
} from "three";
import {
  fetchTile,
  MAX_BUILDING_HEIGHT,
  type Building,
  type ParsedTile,
} from "./tileLoader";
import { reformaFlight } from "./avenue";
import { ciudadStore } from "./ciudadStore";
import { fetchCityIndex, indexBounds, indexUrl } from "./cityIndex";
import { CASTLE, castleBuffers, isCastle, onCastle } from "./castle";
import { facadeDetail } from "./facades";
import { monumentSegments } from "./monuments";
import { takeCityPreload } from "../preload";
import { fetchRoads, roadsUrl, type RoadNetwork } from "./roads";
import { frameWork } from "./startup";
import { cityDim } from "./dim";
import {
  KIND_BUS,
  KIND_CAR,
  KIND_CYCLIST,
  KIND_PERSON,
  plannedCounts,
  seededRng,
  setLive,
  spawnTraffic,
  startTable,
  stepTraffic,
  type Rng,
  type Traffic,
} from "./traffic";
import { createTrafficLayer, type TrafficLayer } from "./trafficLayer";
import { VEIL_COLUMN_ID } from "./useVeilHole";
import {
  advancePlayhead,
  coveredWidth,
  pixelRatio,
  stageView,
  windowView,
} from "./viewer";
import { FOV, advanceDrive, driveOf, viewerPose } from "./roam";
import { heldFor } from "./holds";
import { handOver } from "./handOver";
import { UNIT, packColors, packPositions } from "./pack";
import { buildingAt, buildingVolumes } from "./volumes";
import {
  KEEP_CLEAR_ATTR,
  LABEL_ATTR,
  MONUMENTS,
  matchLandmark,
  ringCentroid,
  type Landmark,
} from "./landmarks";
import {
  cameraPose,
  damp,
  finaleProgress,
  stationAt,
  type FlightPath,
  type Vec2,
  type Vec3,
} from "./corridor";
import { generateSampleTile } from "./sampleTile";
import {
  WIRE_ACCENT,
  WIRE_GROUND,
  buildingEdges,
  hillWire,
  terrainWire,
  type Rgb,
  type WireBuffers,
} from "./wireframe";

const BACKGROUND = 0x05070a;
/** How long the city's hidden side stays drawn once nothing opens it: a scroll back and forth over the edge resizes nothing. */
const COVER_AFTER_MS = 700;
const FOG_NEAR = 500;
const FOG_FAR = 3400;
/** Every 12th LiDAR post: 14×14 posts per tile, 36 m apart. */
const TERRAIN_STRIDE = 12;
/**
 * Tiles in flight at once. Over HTTP/2 the fetches share one connection,
 * so with a 50 KB tile the stream is bound by the round trip, not the
 * bandwidth: eight in flight land the city in about half the time of four.
 */
const CONCURRENCY = 8;
/** Camera follow rate; ~95% of the way to the target in two thirds of a second. */
const CAMERA_LAMBDA = 4.5;
/** …and while the visitor has it in hand: close behind the fingers, with just enough ease to hide their steps. */
const HAND_LAMBDA = 13;
/** How long after the last move by hand the camera is still in it, so it lands as it was led. */
const HAND_MS = 500;
/** Each tile fades in over this long after it lands. */
const FADE_MS = 900;
const EDGE_OPACITY = 0.95;
const GROUND_OPACITY = 0.42;
const MARKER_OPACITY = 0.9;
/** The glass fades in and out over about half a second as the viewer takes and gives back the camera. */
const GLASS_LAMBDA = 6;
/** Hover picks at most this often; the frame is not held up by the raycast. */
const PICK_MS = 66;
/** Labels for towers farther than this from the camera are not placed. */
const LABEL_MAX_DIST = 2600;
/** Size assumed for a label that has not been laid out yet; the real one is measured. */
const LABEL_W = 290;
const LABEL_H = 36;
/** The label's box starts this far above its roof point. */
const LABEL_RISE = 10;
/** Inset from the frame's edges inside which a label may sit. */
const LABEL_MARGIN = 8;
/** Pixels a frame's corner captions take at its top and bottom, kept clear of labels. */
const LABEL_CAPTION = 30;
/** Pixels a label stays away from what the page lays over the viewer: its backing can fade out past its edge. */
const KEEP_CLEAR_PX = 20;
/**
 * Traffic runs this much faster than the speeds it was dealt. Seen from a
 * kilometre up the corridor a car at 15 m/s crosses the frame in a minute;
 * a little tempo keeps the streets visibly alive without looking sped up.
 */
const TRAFFIC_TEMPO = 1.3;
/** The same seed every visit: the same cars in the same places, so a capture can be repeated. */
const TRAFFIC_SEED = 20261226;
/** Below this width the rush hour is thinned to TRAFFIC_PHONE_SCALE of itself: fewer pixels, slower chips. */
const TRAFFIC_PHONE_WIDTH = 768;
const TRAFFIC_PHONE_SCALE = 0.4;
/** The traffic fades in over this long once it is up: with the first buildings, not after the last. */
const TRAFFIC_FADE_MS = 600;
/** Milliseconds of a frame given to building the tiles that have landed; at least one is built. */
const TILE_BUDGET_MS = 6;
/** A machine with this many cores or gigabytes, or fewer, starts with TRAFFIC_WEAK_SCALE of the traffic. */
const WEAK_CORES = 4;
const WEAK_GB = 4;
const TRAFFIC_WEAK_SCALE = 0.5;
/**
 * The governor: every GOVERN_MS, a smoothed frame time above GOVERN_SLOW_MS
 * multiplies the live share by GOVERN_STEP (never below GOVERN_MIN); below
 * GOVERN_FAST_MS it divides it back, never above what the machine started
 * with. A gap longer than GOVERN_PAUSE_MS is a hidden tab, not a slow frame.
 */
const GOVERN_MS = 1000;
const GOVERN_SLOW_MS = 24;
const GOVERN_FAST_MS = 11;
const GOVERN_STEP = 0.6;
const GOVERN_MIN = 0.2;
const GOVERN_PAUSE_MS = 500;
/** View depth, metres, over which glass right in front of the camera dissolves. */
const GLASS_NEAR = [80, 320] as const;
/** View depth over which far glass thins out, to GLASS_FAR_KEEP of itself. */
const GLASS_FAR = [450, 1800] as const;
const GLASS_FAR_KEEP = 0.2;

/**
 * Two fades on the glass, by view depth, spliced into MeshBasicMaterial's
 * fragment shader: a wall the camera is about to pass through dissolves
 * instead of filling the frame, and the far field thins so a hundred
 * overlapping faces do not pile up into a pale wall where the fog should
 * be carrying the distance. `vFogDepth` is what the fog itself reads.
 */
const glassShader: MeshBasicMaterial["onBeforeCompile"] = (shader) => {
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <color_fragment>",
    `#include <color_fragment>
#ifdef USE_FOG
  diffuseColor.a *= smoothstep(${GLASS_NEAR[0].toFixed(1)}, ${GLASS_NEAR[1].toFixed(1)}, vFogDepth);
  diffuseColor.a *= 1.0 - ${(1 - GLASS_FAR_KEEP).toFixed(2)} * smoothstep(${GLASS_FAR[0].toFixed(1)}, ${GLASS_FAR[1].toFixed(1)}, vFogDepth);
#endif`,
  );
};

/** Drawn over everything else, the mask first: only the fronts test against it. */
const FACADE_MASK_ORDER = 10;
const FACADE_ORDER = 11;

/** Each line of a front fades out over the second half of its reach (facades.ts). */
const reachShader: LineBasicMaterial["onBeforeCompile"] = (shader) => {
  shader.vertexShader = shader.vertexShader
    .replace(
      "#include <common>",
      `#include <common>
attribute float reach;
varying float vReach;`,
    )
    .replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
  vReach = reach;`,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `#include <common>
varying float vReach;`,
    )
    .replace(
      "#include <color_fragment>",
      `#include <color_fragment>
#ifdef USE_FOG
  diffuseColor.a *= 1.0 - smoothstep(vReach * 0.5, vReach, vFogDepth);
#endif`,
    );
};

/** Writes depth and no colour, a hair behind its own surface, so lines drawn on it win. */
const maskMaterial = (transparent: boolean): MeshBasicMaterial =>
  new MeshBasicMaterial({
    colorWrite: false,
    side: DoubleSide,
    transparent,
    // Depth is depth: three would otherwise draw it back and front, and work
    // the program out again for each, every frame.
    forceSinglePass: true,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 4,
  });

interface QueuedTile {
  tx: number;
  ty: number;
  bytes: number;
  /** tile centre, projected metres */
  cx: number;
  cy: number;
}

interface TileNode {
  group: Group;
  materials: LineBasicMaterial[];
  geometries: BufferGeometry[];
  /** the glass faces, drawn only while the viewer has the camera */
  volumes: Mesh;
  volumeMaterial: MeshBasicMaterial;
  /** the fronts on the avenue and the mask they are drawn over; none off it */
  facades: null | {
    material: LineBasicMaterial;
    mask: MeshBasicMaterial;
  };
  picks: Array<{ start: number; count: number }>;
  /** what the hover says of each, in the picks' order; the rest of the tile is let go */
  facts: Array<Pick<Building, "t" | "h" | "a" | "c">>;
  born: number;
  fading: boolean;
}

/** Lines that never change, handed over to the GPU whole. */
const lineGeometry = (
  position: BufferAttribute,
  colors: Float32Array,
): BufferGeometry => {
  const g = new BufferGeometry();
  g.setAttribute("position", position);
  g.computeBoundingSphere();
  handOver(position);
  g.setAttribute(
    "color",
    handOver(new BufferAttribute(packColors(colors), 4, true)),
  );
  return g;
};

/** The same on pack.ts's grid: whatever draws it takes `UNIT` for scale. */
const packedLines = (w: WireBuffers): BufferGeometry =>
  lineGeometry(new BufferAttribute(packPositions(w.positions), 4), w.colors);

const onGrid = <T extends LineSegments | Mesh>(object: T): T => {
  object.scale.setScalar(UNIT);
  return object;
};

const lineMaterial = (opacity: number): LineBasicMaterial =>
  new LineBasicMaterial({ vertexColors: true, transparent: true, opacity });

/** One tile → one group, positioned in scene metres: its wire, its glass and, by the avenue or the Castillo's hill, their detail. */
const buildTileNode = (
  tile: ParsedTile,
  groundRef: number,
  origin: Vec2,
  now: number,
): TileNode => {
  // The Castillo's boxes: castle.ts draws them, so the wire leaves them out
  // and the glass only keeps them for the cursor.
  const ownDrawing = (b: Building) => {
    const [cx, cy] = ringCentroid(b.ring);
    return isCastle(b, [tile.x0 + cx, tile.y1 + cy]);
  };
  const edges = packedLines(
    buildingEdges(tile, groundRef, MAX_BUILDING_HEIGHT, ownDrawing),
  );
  const ground = packedLines(
    terrainWire(tile, groundRef, TERRAIN_STRIDE, onCastle),
  );
  const edgeMat = lineMaterial(0);
  const groundMat = lineMaterial(0);

  // Glass: a 4-component colour attribute switches three to vertex alpha.
  // No depth write, so the wire and the far volumes show through the near
  // ones; drawn after the lines so the wire never fights it for a pixel.
  const glass = buildingVolumes(
    tile,
    groundRef,
    MAX_BUILDING_HEIGHT,
    ownDrawing,
  );
  const volumeGeometry = new BufferGeometry();
  // The cursor's ray reads the positions and the index; the colours it can let go.
  volumeGeometry.setAttribute(
    "position",
    new BufferAttribute(glass.positions, 4),
  );
  volumeGeometry.setAttribute(
    "color",
    handOver(new BufferAttribute(glass.colors, 4, true)),
  );
  volumeGeometry.setIndex(new BufferAttribute(glass.index, 1));
  volumeGeometry.computeBoundingSphere();
  const volumeMaterial = new MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: DoubleSide,
    forceSinglePass: true,
  });
  volumeMaterial.onBeforeCompile = glassShader;
  const volumes = onGrid(new Mesh(volumeGeometry, volumeMaterial));
  volumes.renderOrder = 1;
  volumes.visible = false;

  const group = new Group();
  group.position.set(tile.x0 - origin[0], tile.y1 - origin[1], 0);
  group.add(
    onGrid(new LineSegments(edges, edgeMat)),
    onGrid(new LineSegments(ground, groundMat)),
    volumes,
  );
  const geometries = [edges, ground, volumeGeometry];
  const materials = [edgeMat, groundMat];

  // The Castillo's hill, at the edges' opacity: its own colours carry the fade.
  const hill = hillWire(tile, groundRef, [CASTLE.x, CASTLE.y], onCastle);
  if (hill) {
    const slope = packedLines(hill);
    group.add(onGrid(new LineSegments(slope, edgeMat)));
    geometries.push(slope);
  }

  // The avenue's fronts: a mask of their own buildings, then the lines on it.
  const detail = facadeDetail(tile, groundRef);
  let facades: TileNode["facades"] = null;
  if (detail) {
    // In float metres: they lie on their mask, closer than the grid's step.
    const lines = lineGeometry(
      new BufferAttribute(detail.positions, 3),
      detail.colors,
    );
    lines.setAttribute("reach", handOver(new BufferAttribute(detail.reach, 1)));
    const material = lineMaterial(0);
    material.onBeforeCompile = reachShader;
    const front = new LineSegments(lines, material);
    front.renderOrder = FACADE_ORDER;
    const solid = new BufferGeometry();
    const surface = new BufferAttribute(detail.mask.positions, 3);
    solid.setAttribute("position", surface);
    solid.setIndex(handOver(new BufferAttribute(detail.mask.index, 1)));
    solid.computeBoundingSphere();
    handOver(surface);
    const maskMat = maskMaterial(true);
    const mask = new Mesh(solid, maskMat);
    mask.renderOrder = FACADE_MASK_ORDER;
    group.add(mask, front);
    geometries.push(lines, solid);
    facades = { material, mask: maskMat };
  }
  return {
    group,
    materials,
    geometries,
    facades,
    volumes,
    volumeMaterial,
    picks: glass.picks,
    facts: tile.buildings.map(({ t, h, a, c }) => ({ t, h, a, c })),
    born: now,
    fading: true,
  };
};

/** The towers of Reforma this tile holds, placed in projected metres. */
const findLandmarks = (tile: ParsedTile, groundRef: number): Landmark[] => {
  const found: Landmark[] = [];
  for (const b of tile.buildings) {
    const def = matchLandmark(b);
    if (!def) continue;
    const [cx, cy] = ringCentroid(b.ring);
    found.push({
      ...def,
      measured: b.h,
      x: tile.x0 + cx,
      y: tile.y1 + cy,
      top: b.b - groundRef + b.h,
    });
  }
  return found;
};

/** Flat reference grid, 100 m spacing, so frame one is never an empty stage. */
const referenceGrid = (
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  color: Rgb,
): LineSegments => {
  const step = 100;
  const cols = Math.floor((x1 - x0) / step) + 1;
  const rows = Math.floor((y1 - y0) / step) + 1;
  const segments = cols + rows;
  const pos = new Float32Array(segments * 6);
  const col = new Float32Array(segments * 6);
  let i = 0;
  const put = (ax: number, ay: number, bx: number, by: number) => {
    pos.set([ax, ay, -1.5, bx, by, -1.5], i);
    col.set([...color, ...color], i);
    i += 6;
  };
  for (let c = 0; c < cols; c++) put(x0 + c * step, y0, x0 + c * step, y1);
  for (let r = 0; r < rows; r++) put(x0, y0 + r * step, x1, y0 + r * step);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("color", new BufferAttribute(col, 3));
  return new LineSegments(g, lineMaterial(0.35));
};

/** Cross on the ground plus a mast: marks the active station. */
const reticle = (): LineSegments => {
  const arm = 28;
  const pos = new Float32Array([
    -arm,
    0,
    0.5,
    arm,
    0,
    0.5,
    0,
    -arm,
    0.5,
    0,
    arm,
    0.5,
    0,
    0,
    0,
    0,
    0,
    90,
  ]);
  const col = new Float32Array(18);
  for (let i = 0; i < 18; i += 3) col.set(WIRE_ACCENT, i);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("color", new BufferAttribute(col, 3));
  return new LineSegments(g, lineMaterial(MARKER_OPACITY));
};

/** The Ángel and the Diana as wire (monuments.ts), in scene metres. */
const monumentWires = (origin: Vec2): LineSegments => {
  const pos = monumentSegments(origin);
  const col = new Float32Array(pos.length);
  for (let i = 0; i < col.length; i += 3) col.set(WIRE_ACCENT, i);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("color", new BufferAttribute(col, 3));
  return new LineSegments(g, lineMaterial(1));
};

/** The Castillo (castle.ts) in scene metres: its lines, and the faces that make it solid. */
const castleWires = (origin: Vec2, groundRef: number) => {
  const c = castleBuffers(origin, groundRef);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(c.positions, 3));
  g.setAttribute("color", new BufferAttribute(c.colors, 3));
  const f = new BufferGeometry();
  f.setAttribute("position", new BufferAttribute(c.faces, 3));
  // Opaque, so it goes in ahead of every line in the scene.
  const faces = new Mesh(f, maskMaterial(false));
  const lines = new LineSegments(g, lineMaterial(1));
  const group = new Group();
  group.add(faces, lines);
  return {
    group,
    lines,
    dispose: () => {
      for (const o of [faces, lines]) o.geometry.dispose();
      faces.material.dispose();
      lines.material.dispose();
    },
  };
};

/** Move `v` toward `target`; returns how far it still has to go. */
const dampVec = (v: Vector3, target: Vec3, lambda: number, dt: number) => {
  v.set(
    damp(v.x, target[0], lambda, dt),
    damp(v.y, target[1], lambda, dt),
    damp(v.z, target[2], lambda, dt),
  );
  return Math.max(
    Math.abs(v.x - target[0]),
    Math.abs(v.y - target[1]),
    Math.abs(v.z - target[2]),
  );
};

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * Synthetic flight line through the sample tile, so the same camera code
 * flies it: 25 stations along the avenue heading, centre to centre.
 */
const samplePath = (tile: ParsedTile): FlightPath => {
  const h = (100 * Math.PI) / 180;
  const ux = Math.sin(h);
  const uy = Math.cos(h);
  const stations: Vec2[] = [];
  for (let k = 0; k < 25; k++) {
    const t = -230 + (460 * k) / 24;
    stations.push([tile.x0 + 250 + ux * t, tile.y1 - 250 + uy * t]);
  }
  return { ground: tile.zMin, heading: 100, stations };
};

export default function CityCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    renderer.setClearColor(BACKGROUND, 1);

    const scene = new Scene();
    scene.fog = new Fog(BACKGROUND, FOG_NEAR, FOG_FAR);

    const camera = new PerspectiveCamera(FOV, 1, 1, 12000);
    camera.up.set(0, 0, 1);

    // The tiles run ~4.3 km west and ~1.2 km east of the first station, and
    // ~1.8 km to either side of it.
    const grid = referenceGrid(-4400, 1300, -1900, 1800, WIRE_GROUND);
    scene.add(grid);
    const marker = reticle();
    scene.add(marker);
    // The monuments go in with the real flight (loadIndex): the sample city
    // has none.
    let monuments: LineSegments | null = null;
    let castle: ReturnType<typeof castleWires> | null = null;

    const state = {
      path: null as FlightPath | null,
      origin: [0, 0] as Vec2,
      groundRef: 0,
      nodes: [] as TileNode[],
      traffic: null as null | {
        net: RoadNetwork;
        sim: Traffic;
        layer: TrafficLayer;
        rng: Rng;
        born: number;
        fading: boolean;
      },
      queue: [] as QueuedTile[],
      /** decoded tiles waiting for the loop to build them */
      pending: [] as Array<{ tile: ParsedTile; bytes: number }>,
      /** the streets, decoded, until the loop spawns the agents on them */
      roads: null as RoadNetwork | null,
      /** the start-up's stage, one a frame: 0 tables, 1 spawn, 2 layer */
      trafficStage: 0,
      spawned: null as null | { sim: Traffic; rng: Rng },
      /** share of the traffic moving and drawn, and the most this machine gets */
      live: 1,
      liveCap: 1,
      frameEma: 16.7,
      governedAt: 0,
      active: 0,
      loaded: 0,
      bytes: 0,
      dirty: true,
      snapped: false,
      readyPending: false,
      stopped: false,
      w: 1,
      h: 1,
    };
    const controller = new AbortController();
    const { signal } = controller;
    // The index and the streets, if the page asked for them ahead of this
    // chunk (preload.ts); taken once, so a later mount asks for its own.
    const ahead = takeCityPreload() ?? {};
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const cur = { pos: new Vector3(), tgt: new Vector3() };
    const raycaster = new Raycaster();
    const pointerNdc = new ScreenPoint();
    const projected = new Vector3();
    /** label element per landmark id; refreshed when React has rendered new ones */
    const labelEls = new Map<string, HTMLElement>();

    // ── Sizing ────────────────────────────────────────────────────────────
    const host = canvas.parentElement ?? canvas;
    // On wide screens the copy sits on the left; the view is offset so the
    // avenue's vanishing point lands in what the copy leaves (`stageView`).
    // While the viewer has the camera that offset eases out (see the loop)
    // and the view's centre moves to the centre of the viewer frame, so
    // the window looks where the camera looks: on a phone the frame covers
    // half the screen's height, and without this it would only ever see the
    // ground half of the view.
    let aside = 1;
    let column = 0;
    let offX = 0;
    let offY = 0;
    let zoom = 1;
    /** Pixels at the left the copy's veil hides whole: there is no canvas under them. */
    let covered = 0;
    /** Since when nothing has opened the veil, or 0 while something does. */
    let closedAt = 0;
    const applyView = () => {
      const { w, h } = state;
      if (covered > 0 || Math.abs(offX) > 0.5 || Math.abs(offY) > 0.5)
        camera.setViewOffset(w, h, offX + covered, offY, w - covered, h);
      else camera.clearViewOffset();
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
    };
    /** The view offset that puts the frame's centre on the camera's axis, by `k` of the way. */
    const frameOffset = (k: number): [number, number] => {
      const f = ciudadStore.getFrame();
      if (!f || k <= 0) return [0, 0];
      return [
        (state.w / 2 - (f.left + f.right) / 2) * k,
        (state.h / 2 - (f.top + f.bottom) / 2) * k,
      ];
    };
    /** Fit the canvas to what of the stage can be seen, `left` pixels in. */
    const cover = (left: number) => {
      covered = left;
      const width = state.w - left;
      canvas.style.marginLeft = `${left}px`;
      canvas.style.width = `${width}px`;
      renderer.setPixelRatio(
        pixelRatio(width, state.h, window.devicePixelRatio || 1),
      );
      renderer.setSize(width, state.h, false);
      applyView();
      state.dirty = true;
    };
    const resize = () => {
      state.w = host.clientWidth || window.innerWidth;
      state.h = host.clientHeight || window.innerHeight;
      camera.aspect = state.w / state.h;
      column = document.getElementById(VEIL_COLUMN_ID)?.offsetWidth ?? 0;
      cover(ciudadStore.getFrame() ? 0 : coveredWidth(state.w, column));
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    // ── Tiles ─────────────────────────────────────────────────────────────
    const setPath = (path: FlightPath) => {
      state.path = path;
      state.origin = path.stations[0];
      state.groundRef = path.ground;
      ciudadStore.setPath(path);
    };

    const addTile = (tile: ParsedTile, bytes: number) => {
      if (state.stopped) return;
      const node = buildTileNode(
        tile,
        state.groundRef,
        state.origin,
        performance.now(),
      );
      scene.add(node.group);
      state.nodes.push(node);
      state.loaded++;
      state.bytes += bytes;
      state.dirty = true;
      state.readyPending = true;
      ciudadStore.setLoad({ tiles: state.loaded, bytes: state.bytes });
      const found = findLandmarks(tile, state.groundRef);
      if (found.length > 0) ciudadStore.addLandmarks(found);
    };

    // ── Labels and hover ──────────────────────────────────────────────────
    /** Move each landmark's label to its roof on screen; hide the ones that would collide or sit too far. */
    const placeLabels = (show: boolean) => {
      const landmarks = ciudadStore.getLandmarks();
      if (labelEls.size !== landmarks.length) {
        labelEls.clear();
        document
          .querySelectorAll<HTMLElement>(`[${LABEL_ATTR}]`)
          .forEach((el) => {
            const id = el.getAttribute(LABEL_ATTR);
            if (id) labelEls.set(id, el);
          });
      }
      // What the page lays over the viewer is taken before any label is.
      const placed: Array<{ x0: number; x1: number; y0: number; y1: number }> =
        show
          ? [...document.querySelectorAll(`[${KEEP_CLEAR_ATTR}]`)].map((o) => {
              const r = o.getBoundingClientRect();
              return {
                x0: r.left - KEEP_CLEAR_PX,
                x1: r.right + KEEP_CLEAR_PX,
                y0: r.top - KEEP_CLEAR_PX,
                y1: r.bottom + KEEP_CLEAR_PX,
              };
            })
          : [];
      const fits = (x0: number, x1: number, y0: number, y1: number) =>
        placed.every(
          (p) => p.x1 <= x0 || p.x0 >= x1 || p.y1 <= y0 || p.y0 >= y1,
        );
      // Inside the frame when it is open, clear of the captions in its
      // corners (ReformaFrame); the canvas otherwise.
      const f = ciudadStore.getFrame();
      const left = (f ? f.left : 0) + LABEL_MARGIN;
      const right = (f ? f.right : state.w) - LABEL_MARGIN;
      const top = f ? f.top + LABEL_CAPTION : LABEL_MARGIN;
      const bottom = f ? f.bottom - LABEL_CAPTION : state.h - LABEL_MARGIN;
      const byDistance = landmarks
        .map((l) => {
          projected.set(
            l.x - state.origin[0],
            l.y - state.origin[1],
            l.top + 4,
          );
          const dist = projected.distanceTo(camera.position);
          projected.project(camera);
          return { l, dist, nx: projected.x, ny: projected.y, nz: projected.z };
        })
        .sort((a, b) => a.dist - b.dist);
      for (const { l, dist, nx, ny, nz } of byDistance) {
        const el = labelEls.get(l.id);
        if (!el) continue;
        const x = covered + ((nx + 1) / 2) * (state.w - covered);
        const y = ((1 - ny) / 2) * state.h;
        const w = el.offsetWidth || LABEL_W;
        const h = el.offsetHeight || LABEL_H;
        // The label runs right of its roof, or left when the frame's edge is
        // in the way: on a phone the frame is narrower than two labels.
        const flip = x + w > right;
        const x0 = flip ? x - w : x;
        const x1 = x0 + w;
        let y0 = y - LABEL_RISE;
        // A label that would print on a neighbour's moves up one row first;
        // the Torre Mayor group stands four roofs within 150 m. One whose
        // roof is at the frame's top hangs under its dot instead.
        if (!fits(x0, x1, y0, y0 + h)) y0 -= h;
        if (y0 < top && y - 6 + h < bottom) y0 = y - 6;
        const onScreen =
          show &&
          nz < 1 &&
          dist < LABEL_MAX_DIST &&
          x0 > left &&
          x1 < right &&
          y0 > top &&
          y0 + h < bottom &&
          fits(x0, x1, y0, y0 + h);
        if (onScreen) {
          placed.push({ x0, x1, y0, y1: y0 + h });
          el.toggleAttribute("data-flip", flip);
          el.style.transform = `translate3d(${x0.toFixed(1)}px, ${y0.toFixed(1)}px, 0)`;
          el.style.opacity = "1";
        } else {
          el.style.opacity = "0";
        }
      }
    };

    let lastPick = 0;
    /** Name the building under the cursor, from the glass faces. */
    const pick = (now: number) => {
      const pointer = ciudadStore.getPointer();
      if (!pointer) {
        if (ciudadStore.getHover()) ciudadStore.setHover(null);
        return;
      }
      if (now - lastPick < PICK_MS) return;
      lastPick = now;
      pointerNdc.set(pointer.nx, pointer.ny);
      raycaster.setFromCamera(pointerNdc, camera);
      const meshes = state.nodes.filter((n) => n.volumes.visible);
      const hits = raycaster.intersectObjects(
        meshes.map((n) => n.volumes),
        false,
      );
      const hit = hits[0];
      if (!hit || hit.faceIndex == null) {
        ciudadStore.setHover(null);
        return;
      }
      const node = meshes.find((n) => n.volumes === hit.object);
      const i = node ? buildingAt(node.picks, hit.faceIndex) : -1;
      if (!node || i < 0) {
        ciudadStore.setHover(null);
        return;
      }
      const b = node.facts[i];
      const prev = ciudadStore.getHover();
      if (
        prev &&
        prev.h === b.h &&
        prev.a === b.a &&
        prev.name === (b.t ?? null)
      )
        return;
      ciudadStore.setHover({
        name: b.t ?? null,
        h: b.h,
        a: b.a,
        use: b.c ?? null,
        x: pointer.x,
        y: pointer.y,
      });
    };

    /** Pull the tile nearest the camera's current station off the queue. */
    const nextTile = (): QueuedTile | undefined => {
      if (!state.path || state.queue.length === 0) return undefined;
      const [sx, sy] = stationAt(ciudadStore.getFlightT(), state.path.stations);
      let best = 0;
      let bestD = Infinity;
      for (let i = 0; i < state.queue.length; i++) {
        const q = state.queue[i];
        const d = Math.hypot(q.cx - sx, q.cy - sy);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      return state.queue.splice(best, 1)[0];
    };

    const pump = () => {
      // Aborted fetches still settle through `finally`; without this guard
      // leaving mid-stream would start every queued tile with a dead signal.
      if (state.stopped) return;
      while (state.active < CONCURRENCY) {
        const q = nextTile();
        if (!q) return;
        state.active++;
        fetchTile(q.tx, q.ty, signal)
          .then((tile) => {
            if (!state.stopped) state.pending.push({ tile, bytes: q.bytes });
          })
          .catch((err: unknown) => {
            if (!signal.aborted) {
              console.warn(`[ciudad] tile ${q.tx},${q.ty} skipped:`, err);
            }
          })
          .finally(() => {
            state.active--;
            pump();
          });
      }
    };

    // ── Traffic ───────────────────────────────────────────────────────────
    /** The share of the traffic this machine starts with; the governor moves it from there, never above. */
    const initialLive = (): number => {
      if (window.innerWidth < TRAFFIC_PHONE_WIDTH) return TRAFFIC_PHONE_SCALE;
      const nav = navigator as Navigator & { deviceMemory?: number };
      const weak =
        (nav.hardwareConcurrency ?? 8) <= WEAK_CORES ||
        (nav.deviceMemory ?? 8) <= WEAK_GB;
      return weak ? TRAFFIC_WEAK_SCALE : 1;
    };
    /** The HUD shows what moves, not what was allocated. */
    const reportTraffic = () => {
      const t = state.traffic;
      if (!t) return;
      ciudadStore.setTraffic({
        vehicles: t.sim.liveVehicles,
        people: t.sim.livePeople,
        km: Object.values(t.net.km).reduce((a, b) => a + b, 0),
      });
    };
    /** The streets land as soon as they are decoded; the loop brings the agents up on the frames after (startup.ts). */
    const loadRoads = async () => {
      try {
        const net = await fetchRoads(
          roadsUrl(),
          state.origin,
          state.groundRef,
          signal,
          ahead.roads,
        );
        if (!state.stopped) state.roads = net;
      } catch (err: unknown) {
        if (!signal.aborted)
          console.warn("[ciudad] streets unavailable, nothing moves:", err);
      }
    };
    /**
     * Bring the traffic up over three frames once the streets are in:
     * the start tables, then the spawn, then the layer. Together they are
     * one long frame on a slow machine; apart, none is.
     */
    const startTraffic = (net: RoadNetwork, now: number) => {
      if (state.trafficStage === 0) {
        for (const k of [
          KIND_CAR,
          KIND_BUS,
          KIND_CYCLIST,
          KIND_PERSON,
        ] as const)
          startTable(net, k);
        state.trafficStage = 1;
      } else if (state.trafficStage === 1) {
        const rng = seededRng(TRAFFIC_SEED);
        const sim = spawnTraffic(net, plannedCounts(net), rng);
        state.liveCap = initialLive();
        state.live = state.liveCap;
        setLive(sim, state.live);
        state.spawned = { sim, rng };
        state.trafficStage = 2;
      } else if (state.spawned) {
        const { sim, rng } = state.spawned;
        state.spawned = null;
        const layer = createTrafficLayer(net, sim);
        layer.update(net, sim);
        scene.add(layer.group);
        state.traffic = { net, sim, layer, rng, born: now, fading: true };
        state.governedAt = now;
        state.frameEma = 16.7;
        state.dirty = true;
        reportTraffic();
      }
    };

    const drawSample = () => {
      const tile = generateSampleTile();
      setPath(samplePath(tile));
      ciudadStore.setLoad({ source: "sample", total: 1 });
      addTile(tile, 0);
    };

    const loadIndex = async () => {
      try {
        const index = await fetchCityIndex(indexUrl(), signal, ahead.index);
        // The flight is the avenue's (avenue.ts); the index gives the ground.
        setPath(reformaFlight(index.flight.ground, indexBounds(index)));
        ciudadStore.addLandmarks([...MONUMENTS]);
        monuments = monumentWires(state.origin);
        scene.add(monuments);
        castle = castleWires(state.origin, state.groundRef);
        scene.add(castle.group);
        ciudadStore.setLoad({ source: "lidar", total: index.tiles.length });
        state.queue = index.tiles.map((t) => ({
          tx: t.tx,
          ty: t.ty,
          bytes: t.bytes,
          cx: index.x0 + (t.tx + 0.5) * index.tile,
          cy: index.y1 - (t.ty + 0.5) * index.tile,
        }));
        pump();
        void loadRoads();
      } catch (err: unknown) {
        if (signal.aborted) return;
        console.warn("[ciudad] LiDAR index unavailable, drawing sample:", err);
        drawSample();
      }
    };
    void loadIndex();

    // ── Loop ──────────────────────────────────────────────────────────────
    let raf = 0;
    let last = performance.now();
    let appliedDim = 1;
    /** 0–1: how far the glass has faded in; follows the viewer's activity. */
    let glass = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const frameMs = now - last;
      const dt = Math.min(0.1, frameMs / 1000);
      last = now;
      let dirty = state.dirty;
      state.dirty = false;

      // The traffic comes up as soon as the streets are in, one start-up
      // stage a frame and ahead of the tiles that have landed (startup.ts).
      // Tiles are built here, within a budget, never in the fetch callback:
      // decodes landing together used to block the page for all of them.
      const work = frameWork({
        roads: state.roads !== null,
        traffic: state.traffic !== null,
        pending: state.pending.length,
      });
      if (work === "traffic" && state.roads) {
        startTraffic(state.roads, now);
      } else if (work === "tiles") {
        const deadline = performance.now() + TILE_BUDGET_MS;
        do {
          const next = state.pending.shift();
          if (next) addTile(next.tile, next.bytes);
        } while (state.pending.length > 0 && performance.now() < deadline);
        dirty = true;
      }

      if (state.path) {
        // While its frame is on screen, the viewer owns the camera:
        // its playhead instead of the scroll, orbited by hand (viewer.ts).
        // The damping below carries the camera between the two without a cut.
        let viewer = ciudadStore.getViewer();
        if (viewer.active && viewer.playing) {
          ciudadStore.setViewer(advancePlayhead(viewer.t, dt));
          viewer = ciudadStore.getViewer();
        }
        const held = viewer.active ? heldFor(now) : [];
        if (held.length > 0) {
          ciudadStore.steer(
            advanceDrive(viewer, state.path, driveOf(held), dt),
          );
          viewer = ciudadStore.getViewer();
        }
        const p = ciudadStore.getFlightT();
        const pose = viewer.active
          ? viewerPose(viewer, state.path, state.origin)
          : cameraPose(p, state.path, state.origin);
        const inHand =
          viewer.active && now - ciudadStore.getSteeredAt() < HAND_MS;
        const lambda = inHand ? HAND_LAMBDA : CAMERA_LAMBDA;
        if (!state.snapped) {
          cur.pos.set(...pose.position);
          cur.tgt.set(...pose.target);
          state.snapped = true;
          dirty = true;
        } else {
          const a = dampVec(cur.pos, pose.position, lambda, dt);
          const b = dampVec(cur.tgt, pose.target, lambda, dt);
          if (a > 0.02 || b > 0.02) dirty = true;
        }
        camera.position.copy(cur.pos);
        camera.lookAt(cur.tgt);
        const [sx, sy] = stationAt(p, state.path.stations);
        marker.position.set(sx - state.origin[0], sy - state.origin[1], 0);
        // The mast marks where the flight is; once it leaves the line there
        // is nothing to mark, and it would stand in the closing view.
        (marker.material as LineBasicMaterial).opacity =
          MARKER_OPACITY * (1 - finaleProgress(p, state.path));
      }

      // The glass follows the viewer: in while it has the camera, out after.
      const glassTarget = ciudadStore.getViewer().active ? 1 : 0;
      let reglass = false;
      if (glass !== glassTarget) {
        const next = damp(glass, glassTarget, GLASS_LAMBDA, dt);
        glass = Math.abs(next - glassTarget) < 0.002 ? glassTarget : next;
        reglass = true;
      }

      // The offset beside the copy eases out while the viewer has the camera,
      // so the corridor comes to the centre of the screen, and back in after;
      // the view's centre follows the frame with the glass. A window that
      // leaves the camera with the scroll (`WindowView`) moves the view the
      // same way, by how much of it is on screen.
      const rect = ciudadStore.getFrame();
      // A frame opens the veil anywhere: the canvas is whole while there is
      // one, and gives back the side the copy hides a moment after it goes.
      if (rect) {
        closedAt = 0;
        if (covered > 0) cover(0);
      } else {
        const hidden = coveredWidth(state.w, column);
        if (covered !== hidden) {
          closedAt ||= now;
          if (now - closedAt > COVER_AFTER_MS) cover(hidden);
        }
      }
      const view = rect?.view && windowView(rect, rect.view, state.w, state.h);
      const beside = view || ciudadStore.getViewer().active ? 0 : 1;
      if (aside !== beside) {
        const next = damp(aside, beside, CAMERA_LAMBDA, dt);
        aside = Math.abs(next - beside) < 0.0005 ? beside : next;
      }
      const finale = state.path?.finale;
      const stage = stageView(
        state.w,
        state.h,
        column,
        state.path ? finaleProgress(ciudadStore.getFlightT(), state.path) : 0,
        finale?.span ?? 1,
      );
      const [fx, fy] = view ? [view.x, view.y] : frameOffset(glass);
      const nextX = fx + (state.w / 2 - stage.axis) * aside;
      const nextZoom = (view ? view.zoom : 1) + (stage.zoom - 1) * aside;
      if (
        Math.abs(nextZoom - zoom) > 0.0005 ||
        Math.abs(nextX - offX) > 0.5 ||
        Math.abs(fy - offY) > 0.5
      ) {
        offX = nextX;
        offY = fy;
        zoom = nextZoom;
        applyView();
        dirty = true;
      }

      // The page's focus (`setFocus`) dims the wire. A new dim
      // restyles every tile; otherwise only the ones still fading in.
      const dim = cityDim(ciudadStore.getFocus());
      const redim = dim !== appliedDim;
      appliedDim = dim;
      if (castle && redim) castle.lines.material.opacity = dim;
      for (const n of state.nodes) {
        if (!n.fading && !redim && !reglass) continue;
        let k = 1;
        if (n.fading) {
          const t = Math.min(1, (now - n.born) / FADE_MS);
          k = easeOutCubic(t);
          if (t >= 1) n.fading = false;
        }
        n.materials[0].opacity = EDGE_OPACITY * k * dim;
        n.materials[1].opacity = GROUND_OPACITY * k * dim;
        if (n.facades) n.facades.material.opacity = k * dim;
        n.volumeMaterial.opacity = k * dim * glass;
        n.volumes.visible = glass > 0;
        dirty = true;
      }

      // The traffic moves every frame; with reduced motion it is placed
      // once, when it lands, and stays. It fades in with the tiles' easing
      // and dims with them when the page takes the focus.
      const traffic = state.traffic;
      if (traffic) {
        if (!reducedMotion.matches) {
          stepTraffic(
            traffic.net,
            traffic.sim,
            dt * TRAFFIC_TEMPO,
            traffic.rng,
          );
          traffic.layer.update(traffic.net, traffic.sim);
          dirty = true;
        }
        if (traffic.fading || redim) {
          const t = Math.min(1, (now - traffic.born) / TRAFFIC_FADE_MS);
          traffic.layer.setOpacity(easeOutCubic(t) * dim);
          if (t >= 1) traffic.fading = false;
          dirty = true;
        }
        // The governor: a machine that cannot keep up gets a thinner rush
        // hour rather than a slow page, and gets it back if it recovers.
        if (
          !reducedMotion.matches &&
          !traffic.fading &&
          state.pending.length === 0
        ) {
          if (frameMs < GOVERN_PAUSE_MS)
            state.frameEma += (frameMs - state.frameEma) * 0.1;
          if (now - state.governedAt >= GOVERN_MS) {
            state.governedAt = now;
            let live = state.live;
            if (state.frameEma > GOVERN_SLOW_MS)
              live = Math.max(GOVERN_MIN, live * GOVERN_STEP);
            else if (state.frameEma < GOVERN_FAST_MS)
              live = Math.min(state.liveCap, live / GOVERN_STEP);
            if (live !== state.live) {
              state.live = live;
              setLive(traffic.sim, live);
              state.frameEma = (GOVERN_SLOW_MS + GOVERN_FAST_MS) / 2;
              reportTraffic();
            }
          }
        }
      }

      if (glass > 0 || labelEls.size > 0) {
        placeLabels(glass > 0.5);
        if (glass === 1) pick(now);
        else if (ciudadStore.getHover()) ciudadStore.setHover(null);
      }

      // Resizing the canvas on the way here (`cover`) cleared it: it has to be
      // drawn in this same frame, whatever else is still.
      if (dirty || state.dirty) {
        state.dirty = false;
        renderer.render(scene, camera);
        if (state.readyPending) {
          state.readyPending = false;
          if (!ciudadStore.getLoad().ready)
            ciudadStore.setLoad({ ready: true });
        }
      }
    };
    raf = requestAnimationFrame(tick);

    // A lost context means no more frames; hand the stage back to the card.
    const onLost = (e: Event) => {
      e.preventDefault();
      cancelAnimationFrame(raf);
      state.stopped = true;
      ciudadStore.setLoad({ lost: true });
    };
    canvas.addEventListener("webglcontextlost", onLost);

    return () => {
      state.stopped = true;
      cancelAnimationFrame(raf);
      controller.abort();
      ro.disconnect();
      canvas.removeEventListener("webglcontextlost", onLost);
      for (const n of state.nodes) {
        for (const g of n.geometries) g.dispose();
        for (const m of n.materials) m.dispose();
        n.volumeMaterial.dispose();
        n.facades?.material.dispose();
        n.facades?.mask.dispose();
      }
      state.traffic?.layer.dispose();
      grid.geometry.dispose();
      (grid.material as LineBasicMaterial).dispose();
      marker.geometry.dispose();
      (marker.material as LineBasicMaterial).dispose();
      if (monuments) {
        monuments.geometry.dispose();
        (monuments.material as LineBasicMaterial).dispose();
      }
      castle?.dispose();
      renderer.dispose();
      // dispose() frees buffers but keeps the context. Release it too, unless
      // the canvas is still mounted — StrictMode re-runs this effect on the
      // same element, and a renderer cannot be rebuilt on a lost context.
      if (!canvas.isConnected) renderer.forceContextLoss();
      ciudadStore.resetCanvas();
    };
  }, []);

  return <canvas ref={canvasRef} className="block h-full w-full" />;
}
