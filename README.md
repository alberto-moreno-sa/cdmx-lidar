# @alberthiggs/ciudad-viewer

The Paseo de la Reforma corridor as a wireframe city: **12,414 buildings** at heights measured from public LiDAR, packed into **3.9 MB** of streaming tiles, flown by scroll. This package is the engine, its React bindings, the data, and the solid flyover viewer that [alberthiggs.com](https://alberthiggs.com) shows at `/lab/ciudad` and `/lab/survey`.

The measurements come from [cdmx-lidar](https://github.com/alberto-moreno-sa/cdmx-lidar), which cross-references open building footprints against INEGI's 1.5 m elevation models and writes the tiles this package streams.

## Install

The package is consumed from a git tag; it builds itself on install (`prepare` runs `tsup`).

```json
"dependencies": {
  "@alberthiggs/ciudad-viewer": "github:alberto-moreno-sa/ciudad-viewer#v0.2.0"
}
```

Peer dependencies: `react` and `react-dom` 19, `three` 0.185. `@react-three/fiber` 9 and `@react-three/drei` 10 are optional and only needed by the `./survey` entry.

## Entries

Three entry points, so a page pays for three.js only when it draws:

| Import                              | What                                                                                                | three.js  |
| ----------------------------------- | --------------------------------------------------------------------------------------------------- | --------- |
| `@alberthiggs/ciudad-viewer`        | store and hooks, `Hud`, `LandmarkLabels`, `StaticCity`, `useScrollDrive`, `useVeilHole`, pure maths | no        |
| `@alberthiggs/ciudad-viewer/canvas` | `CityCanvas` (default export): the wireframe stage, driven by the store                             | yes       |
| `@alberthiggs/ciudad-viewer/survey` | `CityViewer` (default export): the solid flyover with timeline, hover picking and tile cache        | yes + R3F |

The three share chunks, so the store is one instance wherever it is imported from.

### A page around the stage

```tsx
import { Suspense, lazy } from "react";
import {
  Hud,
  LandmarkLabels,
  StaticCity,
  VEIL_ID,
  VEIL_SOLID_ID,
  useLoadState,
  useScrollDrive,
  useWebGL,
} from "@alberthiggs/ciudad-viewer";

const CityCanvas = lazy(() => import("@alberthiggs/ciudad-viewer/canvas"));

const HUD_LINES = [
  "CORREDOR REFORMA · CDMX · 19.4270° N, 99.1676° W",
  "12,414 EDIFICIOS · LIDAR PÚBLICO + HUELLAS ABIERTAS",
  "3.9 MB · 50 KB / TILE",
];

export function Page() {
  const webgl = useWebGL(); // null until probed, then true/false
  const load = useLoadState();
  // Scroll progress drives the camera; `holdId` names a pinned section
  // (a tall track with a sticky stage) where the camera holds instead.
  useScrollDrive({ holdId: "taco" });
  const live = webgl === true && !load.lost;

  return (
    <>
      <div className="fixed inset-0">
        {live ? (
          <Suspense fallback={null}>
            <CityCanvas />
          </Suspense>
        ) : webgl === false ? (
          <StaticCity />
        ) : null}
        <div id={VEIL_ID} className="pointer-events-none absolute inset-0" />
        <div
          id={VEIL_SOLID_ID}
          className="pointer-events-none absolute inset-0 bg-[#05070a] opacity-0"
        />
        <LandmarkLabels />
      </div>
      <Hud lines={HUD_LINES} still={webgl === false} />
      {/* …the page's own copy, sections, a frame that calls useVeilHole(ref, true)… */}
    </>
  );
}
```

`useVeilHole(ref, enabled)` cuts the element under `ref` out of the veil while it is on screen and hands the camera to the viewer (`ciudadStore.activateViewer()`), which is how a frame in the middle of a page shows the live city. `ciudadStore.setFocus(0–1)` dims the wire while something else has the page's attention (`cityDim`).

### The solid viewer

```tsx
const CityViewer = lazy(() => import("@alberthiggs/ciudad-viewer/survey"));
```

Self-contained: fetches the index, streams tiles through a memory-bounded LRU cache, flies the corridor on its own timeline. Mount it only on the client (it needs WebGL).

## Where the data lives

Every fetch goes through one base URL, `/data/city` by default — serve the contents of this package's `data/city/` there. To host them elsewhere call, once, before the first component mounts:

```ts
import { setCityDataBase } from "@alberthiggs/ciudad-viewer";
setCityDataBase("https://cdn.example/city");
```

A cross-origin host needs CORS on the files and the host in the page's `connect-src` and `img-src`.

### `data/city/`

| File                             | What                                                                                                                                                                                                                               |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.json`                     | the tile grid (`nx × ny`, origin, tile and grid sizes), the byte size and building count of each tile, and the flight's ground level (the 50-station line itself is built in `src/wire/avenue.ts`, down the avenue from the Ángel) |
| `t_{x}_{y}.bin` (77 files)       | one tile: a JSON header, then a gzip stream with the ground + canopy height grid and every footprint ring; ~50 KB each, decoded by `tileLoader.ts`                                                                                 |
| `roads.bin`                      | the corridor's streets from OpenStreetMap as a graph of edges on the LiDAR ground, for the simulated traffic; same wire layout as the tiles, written by `bake-roads.py`                                                            |
| `still-{1000,1600,2400}.webp`    | the live stage at station 00 (over the avenue, the Ángel mid-frame), landscape, for browsers without hardware WebGL 2 or with reduced motion (`StaticCity`)                                                                        |
| `still-portrait-{720,1080}.webp` | the same view framed for a phone                                                                                                                                                                                                   |

The tiles and `index.json` are built by [cdmx-lidar](https://github.com/alberto-moreno-sa/cdmx-lidar); regenerate them there and copy the output here.

### Regenerating `roads.bin`

```bash
pip install pyproj
python3 scripts/bake-roads.py --fetch /tmp/osm   # downloads the OSM ways inside the tile grid, then bakes
python3 scripts/bake-roads.py roads.json metrobus.json   # from Overpass JSON already on disk
```

It reads the tiles in `data/city/` for the ground and writes `data/city/roads.bin`.

### Regenerating the stills

1. Load a page with the live stage at **2400×1350** and again at **1080×1920** in Chrome with hardware WebGL; wait until the HUD reads `TILES 77 / 77` and the traffic is on the streets (about two seconds more).
2. Hide everything but the canvas — the veil included; it is applied again on top of the picture — and capture the canvas only.
3. Encode with cwebp:

```bash
cwebp -q 82 -resize 2400 0 landscape.png -o still-2400.webp
cwebp -q 82 -resize 1600 0 landscape.png -o still-1600.webp
cwebp -q 82 -resize 1000 0 landscape.png -o still-1000.webp
cwebp -q 82 -resize 1080 0 portrait.png -o still-portrait-1080.webp
cwebp -q 82 -resize 720 0 portrait.png -o still-portrait-720.webp
```

## Styling

`Hud`, `LandmarkLabels` and `StaticCity` are styled with Tailwind utility classes and expect the consumer's Tailwind v4 build to generate them. Add the package to the CSS sources and define the four theme tokens they use:

```css
@import "tailwindcss";
@source "../node_modules/@alberthiggs/ciudad-viewer/dist";

@theme {
  --color-accent: #66d9ed;
  --color-text-primary: #e5e5e5;
  --color-text-muted: #808080;
  --font-mono: "JetBrains Mono", ui-monospace, monospace;
}
```

The solid viewer uses inline styles and needs nothing.

## Development

```bash
npm install
npm run build        # tsup → dist/
npm run check:dist   # the root entry has no three.js, the canvas no R3F, one store
npm test             # vitest: geometry, camera maths, traffic, decoders
npm run typecheck
npm run lint
npm run format:check
```

Node 22 (`.nvmrc`).

## Credits

Elevation data — <span lang="es">Fuente: INEGI, Modelos Digitales de Elevación de alta resolución LiDAR 1.5 m</span>, sheets E14A39 B1–B4, 2020 edition. Building footprints © Overture Maps Foundation / © OpenStreetMap contributors (ODbL). Streets © OpenStreetMap contributors (ODbL).

Extracted from [alberthiggs.com](https://github.com/alberto-moreno-sa/alberthiggs.com) at commit 15faf9a.

License: to be decided.
