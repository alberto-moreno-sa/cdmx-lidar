# cdmx-lidar

Paseo de la Reforma, Mexico City, measured from public LiDAR and drawn as a
wireframe city in the browser, for [alberthiggs.com](https://alberthiggs.com).

![The wireframe viewer at station 00: the Ángel de la Independencia ahead, the towers of Reforma closing the view, simulated traffic on the streets](docs/viewer.webp)

Open footprints for Mexico City rarely carry a height: along Reforma, 7% of the
buildings have one or a floor count. This repository measures them from INEGI's
public 1.5 m LiDAR, packs them into tiles (12,414 buildings in 3.9 MB) and ships
the viewer that draws them.

- **The pipeline** (Python, [`cdmx_lidar/`](cdmx_lidar/)) crosses open building
  footprints with INEGI's elevation models and writes the tiles.
- **The data** ([`data/city/`](data/city/)): 77 tiles of ~50 KB, the index, the
  streets and the stills. Committed, and shipped inside the package.
- **The viewer** (TypeScript, [`src/`](src/)), the npm package
  `@alberthiggs/ciudad-viewer`: the engine, its React bindings, the landmarks,
  the simulated traffic and the camera controls.

## Layout

| Path                                               | What                                                                                                                                           |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| [`cdmx_lidar/`](cdmx_lidar/)                       | the pipeline: `inegi.py` (sheets, downloads, rasters), `overture.py` (footprints), `heights.py` (measuring), `tiles.py` (packing, wire format) |
| [`build.py`](build.py), [`preview.py`](preview.py) | run the pipeline end to end; read the tiles back and draw them, as a decode check without a browser                                            |
| [`data/city/`](data/city/)                         | the built tiles, `index.json`, `roads.bin` and the stills: committed, and shipped in the package                                               |
| [`src/`](src/)                                     | the viewer: the `index` and `canvas` entries, `wire/` (the engine, its React bindings and the tile decoder), `hooks/`                          |
| [`scripts/`](scripts/)                             | `bake-roads.py` (OpenStreetMap streets → `roads.bin`), `check-dist.mjs` (what the built package may import)                                    |
| [`docs/`](docs/)                                   | `viewer.webp`, the picture above                                                                                                               |

## Quick start

**Use the viewer in a page:** see [The viewer](#the-viewer).

**Rebuild the data.** Python 3.10 or newer:

```bash
pip install -r requirements.txt
python build.py                      # Reforma–Chapultepec, into data/city/
python preview.py --out preview.png  # a look at the tiles without a browser
```

## The pipeline

### How it works

```
INEGI 1.5 m surface model  ─┐
INEGI 1.5 m terrain model  ─┼─► measure each footprint ─► tiles + flight path
Overture building footprints┘
```

1. **Elevation models.** `cdmx_lidar.inegi` finds the 1:10 000 sheets that cover
   the area, through the endpoints INEGI's download page uses, and fetches the
   _superficie_ (buildings and canopy) and _terreno_ (bare earth) rasters.

2. **Footprints.** Overture's buildings are ~512 Parquet parts of half a gigabyte.
   `cdmx_lidar.overture` reads only the footers, and their bbox statistics narrow
   65,000 row groups down to the two or three in the area.

3. **Heights.** The 85th percentile of the surface inside each footprint, minus
   the median terrain under it. A maximum would pick up antennas and lift
   housings; a median sits halfway down a pitched roof.

4. **Tiles.** A ground and canopy height grid, with the roofs replaced by terrain,
   plus the buildings whose centroid falls inside. 16 bits, gzipped.

### Results

Measured heights against published figures for buildings on Reforma:

| Building                    | Measured | Published      |
| --------------------------- | -------- | -------------- |
| Torre Reforma               | 236.1 m  | ~236 m to roof |
| Torre BBVA                  | 224.2 m  | ~220 m to roof |
| Torre Mayor                 | 221.7 m  | 225 m          |
| Chapultepec Uno             | 215.6 m  | ~216 m to roof |
| Torre Ejecutiva PEMEX       | 211.4 m  | 214 m          |
| Torre Diana                 | 156.6 m  | 158 m          |
| InterContinental Presidente | 117.4 m  | ~120 m         |

99.5% of the buildings get a height. Against the 85 for which Overture has one,
the median difference is +0.8 m and the mean absolute error 7.1 m.

### Known limits

- **Tiny footprints next to a tower pick up its roof.** Those over 6 on
  height/√area and under 500 m² are dropped: 45 of 12,459. Real towers run
  2.3–5.1.
- **~278 buildings measure roughly zero**: car parks, demolished lots, outdated
  footprints. They are kept.
- **Heights are to the roof deck, not the spire.** Torre Reforma measures 236 m,
  not 246 m.
- **Only where INEGI flew at 1.5 m.** `sheets_covering` returns nothing elsewhere.

### Running it

```bash
pip install -r requirements.txt

# Reforma–Chapultepec, into data/city/
python build.py

# Anywhere else INEGI has flown at 1.5 m:
python build.py --bbox -99.145 19.425 -99.125 19.442 --out centro
```

Downloads are cached under `--work`: ~350 MB for a four-sheet area.

The output is one `t_<x>_<y>.bin` per tile and an `index.json`. `roads.bin` and the
stills in the same directory are left alone. An unchanged area rebuilds to
identical files.

To check the output without a browser:

```bash
python preview.py --out preview.png   # reads data/city/ unless --tiles says otherwise
```

### The tile format

Little-endian throughout: a `uint32` header length, a UTF-8 JSON header (the
tile's place in the grid, its grid step and z range, and one record per
building), then a gzip stream with the height grid (`gw × gw` uint16, quantised
over the tile's own z range) and every footprint ring (uint16 pairs, tile-local).
`roads.bin` uses the same layout for the street graph. The full description is
at the top of [`cdmx_lidar/tiles.py`](cdmx_lidar/tiles.py) and
[`scripts/bake-roads.py`](scripts/bake-roads.py); `src/wire/tileLoader.ts` and
`src/wire/roads.ts` are the readers.

## The viewer

### Install

From a git tag of this repository; it builds itself on install.

```json
"dependencies": {
  "@alberthiggs/ciudad-viewer": "github:alberto-moreno-sa/cdmx-lidar#v0.9.0"
}
```

Peer dependencies: `react` and `react-dom` 19, `three` 0.185.

### Entries

Two entry points, so a page pays for three.js only when it draws:

| Import                              | What                                                                                                | three.js |
| ----------------------------------- | --------------------------------------------------------------------------------------------------- | -------- |
| `@alberthiggs/ciudad-viewer`        | store and hooks, `Hud`, `LandmarkLabels`, `StaticCity`, `useScrollDrive`, `useVeilHole`, pure maths | no       |
| `@alberthiggs/ciudad-viewer/canvas` | `CityCanvas` (default export): the wireframe stage, driven by the store                             | yes      |

The two share chunks, so the store is one instance wherever it is imported from.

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
  "REFORMA CORRIDOR · CDMX · 19.4270° N, 99.1676° W",
  "12,414 BUILDINGS · PUBLIC LIDAR + OPEN FOOTPRINTS",
  "3.9 MB · 50 KB / TILE",
];

export function Page() {
  const webgl = useWebGL(); // null until probed, then true/false
  const load = useLoadState();
  // Scroll progress drives the camera; `holdId` names a pinned section
  // (a tall track with a sticky stage) where the camera holds instead.
  useScrollDrive({ holdId: "pinned" });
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

The camera flies 50 stations down the avenue, 1.8 km from north-east of the Ángel to the Castillo de Chapultepec, as the page scrolls. The last sixth leaves the line and comes down to the Castillo (`FINALE` in `src/wire/avenue.ts`).

- `VEIL_COLUMN_ID`: put an empty element with this id in the veil, as wide as the column of copy. The camera frames what the column leaves, and nothing is drawn under it.
- `useVeilHole(ref, enabled)` cuts the element under `ref` out of the veil and hands the camera to the viewer, for a frame that shows the live city. A third argument, `{ x, y, zoom, span }`, leaves the camera with the scroll and sets how it frames the window.
- `ciudadStore.setFocus(0–1)` dims the city.

### Moving over the city

`useViewerGestures(ref, { enabled, roam, area })` lets the element under `ref` move the camera anywhere the tiles reach.

| With     | Turns                           | Moves                               | Zooms                         |
| -------- | ------------------------------- | ----------------------------------- | ----------------------------- |
| trackpad | drag, or Option and two fingers | two fingers                         | pinch, at the pointer         |
| mouse    | drag                            | Shift and drag, or the right button | the wheel, at the pointer     |
| touch    | one finger, or two that twist   | two fingers                         | two fingers apart or together |
| keys     | ← → and Q E, Shift ↑ ↓ to tilt  | ↑ ↓ and W A S D                     | + −                           |

With `roam`, for a viewer that is the whole page, the wheel and the keys always move the camera. Give the element `touch-action: none`.

Without it, for a frame inside a page that scrolls, a thumb going up or down still scrolls. The wheel moves the city once the cursor has been brought to the frame, until it leaves (a mouse's wheel, once the frame has been pressed; `src/wire/claim.ts`), and the keys work while the frame has the focus. `area` is a ref to the element that holds the frame and its controls. Give the element `touch-action: pan-y` and make it focusable.

For buttons: `nudge(viewer, what, path)` is one step (`forward`, `slideLeft`, `up`, `in`…), `holdNudge(what)` and `releaseNudge(what)` keep going while one is held, `returnTo(t)` goes back to the avenue and `viewerBearing(viewer, path)` turns a compass. The towers' labels stay clear of whatever carries `KEEP_CLEAR_ATTR`.

### Fetching ahead

`cityPreloadScript()` returns an inline script that starts fetching `index.json` and `roads.bin` before the canvas chunk arrives. Write it right after `<meta charset>`, before any stylesheet, with the page's CSP nonce:

```html
<head>
  <meta charset="utf-8" />
  <script nonce="…">
    (function(){…})(); /* cityPreloadScript() */
  </script>
  <link rel="stylesheet" href="…" />
</head>
```

It is optional. Call it after `setCityDataBase` if the data is hosted elsewhere.

React 19 puts stylesheets first in `<head>`, so a React page has to write the script at the server, outside React; alberthiggs.com uses Cloudflare's `HTMLRewriter`. `<link rel="preload" as="fetch">` is no substitute: Safari downloads both files twice.

### Fallbacks

`useWebGL` looks for hardware WebGL 2. Without it, without `DecompressionStream`, with a lost context or with `prefers-reduced-motion`, `StaticCity` shows the stills from `data/city/` and the HUD keeps its text.

### Where the data lives

Every fetch goes through one base URL, `/data/city` by default: serve the contents of this package's `data/city/` there. To host them elsewhere call, once, before the first component mounts:

```ts
import { setCityDataBase } from "@alberthiggs/ciudad-viewer";
setCityDataBase("https://cdn.example/city");
```

A cross-origin host needs CORS on the files and the host in the page's `connect-src` and `img-src`.

#### `data/city/`

| File                             | What                                                                                                                                                                              |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.json`                     | the tile grid (`nx × ny`, origin, tile and grid sizes), the byte size and building count of each tile, and the flight's ground level (the line itself is in `src/wire/avenue.ts`) |
| `t_{x}_{y}.bin` (77 files)       | one tile: a JSON header, then a gzip stream with the ground + canopy height grid and every footprint ring; ~50 KB each, decoded by `tileLoader.ts`                                |
| `roads.bin`                      | the corridor's streets from OpenStreetMap as a graph of edges on the LiDAR ground, for the simulated traffic; same wire layout as the tiles, written by `bake-roads.py`           |
| `still-{1000,1600,2400}.webp`    | the live stage at station 00 (over the avenue, the Ángel mid-frame), landscape, for browsers without hardware WebGL 2 or with reduced motion (`StaticCity`)                       |
| `still-portrait-{720,1080}.webp` | the same view framed for a phone                                                                                                                                                  |

The viewer takes only the ground level from `index.json` and builds its own flight line.

#### Regenerating `roads.bin`

```bash
python3 scripts/bake-roads.py --fetch /tmp/osm   # downloads the OSM ways inside the tile grid, then bakes
python3 scripts/bake-roads.py roads.json metrobus.json   # from Overpass JSON already on disk
```

It takes the ground from the tiles in `data/city/`.

#### Regenerating the stills

1. Load a page with the live stage at **2400×1350** and again at **1080×1920** in Chrome with hardware WebGL; wait until the HUD reads `TILES 77 / 77` and the traffic is on the streets (about two seconds more).
2. Take the element with `VEIL_COLUMN_ID` out and resize the window once, so the canvas spans the whole stage; then hide everything but the canvas (the veil included; it is applied again on top of the picture) and capture the canvas only.
3. Encode with cwebp:

```bash
cwebp -q 82 -resize 2400 0 landscape.png -o still-2400.webp
cwebp -q 82 -resize 1600 0 landscape.png -o still-1600.webp
cwebp -q 82 -resize 1000 0 landscape.png -o still-1000.webp
cwebp -q 82 -resize 1080 0 portrait.png -o still-portrait-1080.webp
cwebp -q 82 -resize 720 0 portrait.png -o still-portrait-720.webp
```

### Styling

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

## Development

### The pipeline

Python 3.10 or newer. There is no test suite: check with `python preview.py` and
with `git diff` after a rebuild, since the output is byte-reproducible.

### The viewer

Node 22 ([`.nvmrc`](.nvmrc)).

```bash
npm install
npm run build        # tsup → dist/
npm run check:dist   # the root entry has no three.js, one store
npm test             # vitest: geometry, camera maths, traffic, decoders
npm run typecheck
npm run lint
npm run format:check
```

### Releasing

Releases are git tags, `vX.Y.Z`; the npm package and the Python module carry the
same number, and a consumer pins the tag.

1. `npm version X.Y.Z --no-git-tag-version`, and the same number in
   `cdmx_lidar/__init__.py`.
2. `git tag -a vX.Y.Z -m "…"`, then `git push origin main vX.Y.Z`.
3. Point the consumer's `package.json` at the new tag.

## Data sources and attribution

Both sources are open, and both require credit.

**Elevation models**: <span lang="es">Fuente: INEGI, Modelos Digitales de
Elevación de alta resolución LiDAR 1.5 m (superficie y terreno)</span>, sheets
E14A39 B1–B4, 2020 edition. INEGI's
[Términos de Libre Uso](https://www.inegi.org.mx/inegi/terminos.html) permit
copying, publishing, adapting and commercial use, with attribution, and require
that you not imply INEGI endorses your work.

**Building footprints**: © Overture Maps Foundation, © OpenStreetMap
contributors, under [ODbL](https://opendatacommons.org/licenses/odbl/). ODbL is
share-alike: a visualisation built from this data is a Produced Work and needs
only attribution, but if you redistribute the derived _data_ it must stay ODbL.

**Streets** (`roads.bin`): © OpenStreetMap contributors, ODbL, via Overpass.

## Licence

Copyright © 2026 Alberto Moreno.

Code under the GNU General Public License, version 2 only ([LICENSE](LICENSE)),
the licence the Linux kernel uses; the npm package declares `GPL-2.0-only`. The
data, whether downloaded by the pipeline or shipped under `data/city/`, stays
under the terms above (INEGI's Términos de Libre Uso and ODbL).
