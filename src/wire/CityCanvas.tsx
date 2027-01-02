/**
 * Plain three.js instead of react-three-fiber: a few dozen objects that only
 * change on scroll. Falls back to sampleTile.ts when the index can't be
 * fetched.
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
/**
 * Waits before dropping the hidden side, so scrolling over the edge doesn't
 * resize the canvas.
 */
const COVER_AFTER_MS = 700;
const FOG_NEAR = 500;
const FOG_FAR = 3400;
/** 36 m between posts. */
const TERRAIN_STRIDE = 12;
/** Over HTTP/2, eight land the city in half the time of four. */
const CONCURRENCY = 8;
const CAMERA_LAMBDA = 4.5;
/** While the visitor has the camera in hand. */
const HAND_LAMBDA = 13;
const HAND_MS = 500;
const FADE_MS = 900;
const EDGE_OPACITY = 0.95;
const GROUND_OPACITY = 0.42;
const MARKER_OPACITY = 0.9;
const GLASS_LAMBDA = 6;
const PICK_MS = 66;
/** metres */
const LABEL_MAX_DIST = 2600;
/** Until the label is measured. */
const LABEL_W = 290;
const LABEL_H = 36;
const LABEL_RISE = 10;
const LABEL_MARGIN = 8;
const LABEL_CAPTION = 30;
const KEEP_CLEAR_PX = 20;
/** Slightly faster than real: a kilometre away, cars read as still. */
const TRAFFIC_TEMPO = 1.3;
/** Fixed, so captures can be repeated. */
const TRAFFIC_SEED = 20261226;
const TRAFFIC_PHONE_WIDTH = 768;
const TRAFFIC_PHONE_SCALE = 0.4;
const TRAFFIC_FADE_MS = 600;
/** Per frame; at least one tile is built. */
const TILE_BUDGET_MS = 6;
const WEAK_CORES = 4;
const WEAK_GB = 4;
const TRAFFIC_WEAK_SCALE = 0.5;
/**
 * Frame-time governor: thins the traffic on slow machines and restores it if
 * they recover.
 */
const GOVERN_MS = 1000;
const GOVERN_SLOW_MS = 24;
const GOVERN_FAST_MS = 11;
const GOVERN_STEP = 0.6;
const GOVERN_MIN = 0.2;
const GOVERN_PAUSE_MS = 500;
/** View depth in metres over which near glass dissolves. */
const GLASS_NEAR = [80, 320] as const;
/** The same for far glass, down to GLASS_FAR_KEEP. */
const GLASS_FAR = [450, 1800] as const;
const GLASS_FAR_KEEP = 0.2;

/** `vFogDepth` is three's own fog depth. */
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

const FACADE_MASK_ORDER = 10;
const FACADE_ORDER = 11;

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

/** Depth only, slightly behind its surface so the lines drawn on it win. */
const maskMaterial = (transparent: boolean): MeshBasicMaterial =>
  new MeshBasicMaterial({
    colorWrite: false,
    side: DoubleSide,
    transparent,
    // Otherwise three draws it twice and recompiles the program every frame.
    forceSinglePass: true,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 4,
  });

interface QueuedTile {
  tx: number;
  ty: number;
  bytes: number;
  /** projected metres */
  cx: number;
  cy: number;
}

interface TileNode {
  group: Group;
  materials: LineBasicMaterial[];
  geometries: BufferGeometry[];
  volumes: Mesh;
  volumeMaterial: MeshBasicMaterial;
  facades: null | {
    material: LineBasicMaterial;
    mask: MeshBasicMaterial;
  };
  picks: Array<{ start: number; count: number }>;
  facts: Array<Pick<Building, "t" | "h" | "a" | "c">>;
  born: number;
  fading: boolean;
}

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

const packedLines = (w: WireBuffers): BufferGeometry =>
  lineGeometry(new BufferAttribute(packPositions(w.positions), 4), w.colors);

const onGrid = <T extends LineSegments | Mesh>(object: T): T => {
  object.scale.setScalar(UNIT);
  return object;
};

const lineMaterial = (opacity: number): LineBasicMaterial =>
  new LineBasicMaterial({ vertexColors: true, transparent: true, opacity });

const buildTileNode = (
  tile: ParsedTile,
  groundRef: number,
  origin: Vec2,
  now: number,
): TileNode => {
  // castle.ts draws these; the glass keeps them for picking.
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

  // Four components switch three to vertex alpha. No depth write: near glass
  // must not hide the wire.
  const glass = buildingVolumes(
    tile,
    groundRef,
    MAX_BUILDING_HEIGHT,
    ownDrawing,
  );
  const volumeGeometry = new BufferGeometry();
  // Picking only needs the positions and the index.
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

  const hill = hillWire(tile, groundRef, [CASTLE.x, CASTLE.y], onCastle);
  if (hill) {
    const slope = packedLines(hill);
    group.add(onGrid(new LineSegments(slope, edgeMat)));
    geometries.push(slope);
  }

  const detail = facadeDetail(tile, groundRef);
  let facades: TileNode["facades"] = null;
  if (detail) {
    // Float metres: they sit closer to their mask than the packed grid's step.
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

const monumentWires = (origin: Vec2): LineSegments => {
  const pos = monumentSegments(origin);
  const col = new Float32Array(pos.length);
  for (let i = 0; i < col.length; i += 3) col.set(WIRE_ACCENT, i);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("color", new BufferAttribute(col, 3));
  return new LineSegments(g, lineMaterial(1));
};

const castleWires = (origin: Vec2, groundRef: number) => {
  const c = castleBuffers(origin, groundRef);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(c.positions, 3));
  g.setAttribute("color", new BufferAttribute(c.colors, 3));
  const f = new BufferGeometry();
  f.setAttribute("position", new BufferAttribute(c.faces, 3));
  // Opaque: drawn before the lines.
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

/** Returns the distance left. */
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

    const grid = referenceGrid(-4400, 1300, -1900, 1800, WIRE_GROUND);
    scene.add(grid);
    const marker = reticle();
    scene.add(marker);
    // The sample city has none.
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
      pending: [] as Array<{ tile: ParsedTile; bytes: number }>,
      roads: null as RoadNetwork | null,
      /** 0 tables, 1 spawn, 2 layer */
      trafficStage: 0,
      spawned: null as null | { sim: Traffic; rng: Rng },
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
    const ahead = takeCityPreload() ?? {};
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const cur = { pos: new Vector3(), tgt: new Vector3() };
    const raycaster = new Raycaster();
    const pointerNdc = new ScreenPoint();
    const projected = new Vector3();
    const labelEls = new Map<string, HTMLElement>();

    const host = canvas.parentElement ?? canvas;
    // Moves the vanishing point to the part of the screen the copy leaves
    // clear.
    let aside = 1;
    let column = 0;
    let offX = 0;
    let offY = 0;
    let zoom = 1;
    /** px hidden by the veil */
    let covered = 0;
    /** 0 while the veil is open */
    let closedAt = 0;
    const applyView = () => {
      const { w, h } = state;
      if (covered > 0 || Math.abs(offX) > 0.5 || Math.abs(offY) > 0.5)
        camera.setViewOffset(w, h, offX + covered, offY, w - covered, h);
      else camera.clearViewOffset();
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
    };
    const frameOffset = (k: number): [number, number] => {
      const f = ciudadStore.getFrame();
      if (!f || k <= 0) return [0, 0];
      return [
        (state.w / 2 - (f.left + f.right) / 2) * k,
        (state.h / 2 - (f.top + f.bottom) / 2) * k,
      ];
    };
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
        const flip = x + w > right;
        const x0 = flip ? x - w : x;
        const x1 = x0 + w;
        let y0 = y - LABEL_RISE;
        // Try one row up, or under the dot at the top of the frame.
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
        prev.name === (b.t ?? null) &&
        prev.x === pointer.x &&
        prev.y === pointer.y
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
      // Aborted fetches still reach `finally`.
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

    const initialLive = (): number => {
      if (window.innerWidth < TRAFFIC_PHONE_WIDTH) return TRAFFIC_PHONE_SCALE;
      const nav = navigator as Navigator & { deviceMemory?: number };
      const weak =
        (nav.hardwareConcurrency ?? 8) <= WEAK_CORES ||
        (nav.deviceMemory ?? 8) <= WEAK_GB;
      return weak ? TRAFFIC_WEAK_SCALE : 1;
    };
    const reportTraffic = () => {
      const t = state.traffic;
      if (!t) return;
      ciudadStore.setTraffic({
        vehicles: t.sim.liveVehicles,
        people: t.sim.livePeople,
        km: Object.values(t.net.km).reduce((a, b) => a + b, 0),
      });
    };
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
    /** Split over three frames to avoid one long one. */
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
        setPath(reformaFlight(index.flight.ground, indexBounds(index)));
        ciudadStore.addLandmarks([...MONUMENTS]);
        monuments = monumentWires(state.origin);
        scene.add(monuments);
        castle = castleWires(state.origin, state.groundRef);
        castle.lines.material.opacity = appliedDim;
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

    let raf = 0;
    let last = performance.now();
    let appliedDim = 1;
    let glass = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const frameMs = now - last;
      const dt = Math.min(0.1, frameMs / 1000);
      last = now;
      let dirty = state.dirty;
      state.dirty = false;

      // Tiles are built here and not in the fetch callback, which blocked the
      // page when several landed at once.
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
        (marker.material as LineBasicMaterial).opacity =
          MARKER_OPACITY * (1 - finaleProgress(p, state.path));
      }

      const glassTarget = ciudadStore.getViewer().active ? 1 : 0;
      let reglass = false;
      if (glass !== glassTarget) {
        const next = damp(glass, glassTarget, GLASS_LAMBDA, dt);
        glass = Math.abs(next - glassTarget) < 0.002 ? glassTarget : next;
        reglass = true;
      }

      const rect = ciudadStore.getFrame();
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

      // A new dim restyles every tile; otherwise only the ones fading in.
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

      // Placed once under reduced motion.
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

      // cover() may have resized the canvas, which clears it: draw in this same
      // frame.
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
      // Not while the canvas is mounted: StrictMode re-runs this effect, and a
      // lost context can't be reused.
      if (!canvas.isConnected) renderer.forceContextLoss();
      ciudadStore.resetCanvas();
    };
  }, []);

  return <canvas ref={canvasRef} className="block h-full w-full" />;
}
