# cdmx-lidar

Paseo de la Reforma, Mexico City, measured from public LiDAR and drawn as a
wireframe city in the browser, for [alberthiggs.com](https://alberthiggs.com).

![The wireframe viewer at station 00: the Ángel de la Independencia ahead, the towers of Reforma closing the view, simulated traffic on the streets](docs/viewer.webp)

_The viewer at station 00, over the avenue: the Ángel mid-frame, the towers of
Reforma behind it, the traffic on the streets, and the controls to orbit, tilt
and zoom._

Building footprints for Mexico City are easy to come by. Their **heights** are
not: along Reforma only **7%** of buildings carry a height or even a floor
count, and barely **0.7%** an explicit height. This repository measures them
instead, from INEGI's public 1.5 m LiDAR, packs the result into streaming tiles
(**12,414 buildings in 3.9 MB**) and ships the viewer that flies them.

Three things live here, and they meet in `data/city/`:

- **The pipeline** (Python, [`cdmx_lidar/`](cdmx_lidar/)) cross-references open
  building footprints against INEGI's elevation models, recovers a measured
  height for **99.5%** of the buildings along the corridor, and writes the
  tiles.
- **The data** ([`data/city/`](data/city/)): 77 tiles of ~50 KB, the index, the
  corridor's streets for the traffic, and still pictures for browsers that
  cannot draw. Committed, and shipped inside the package.
- **The viewer** (TypeScript, [`src/`](src/)), the npm package
  `@alberthiggs/ciudad-viewer`: the wireframe engine driven by scroll, its React
  bindings, the HUD and the landmark labels, the Ángel, the Diana and the
  Castillo de Chapultepec in wire, façades on the avenue's buildings,
  simulated traffic, and a frame with orbit, tilt and zoom controls.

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

**Use the viewer in a page.** The package is consumed from a git tag of this
repository and builds itself on install:

```json
"dependencies": {
  "@alberthiggs/ciudad-viewer": "github:alberto-moreno-sa/cdmx-lidar#v0.7.0"
}
```

Serve the package's `data/city/` at `/data/city`, mount the stage, and let
scroll drive it: see [The viewer](#the-viewer).

**Rebuild the data.** Python 3.10 or newer:

```bash
pip install -r requirements.txt
python build.py                      # Reforma–Chapultepec, into data/city/
python preview.py --out preview.png  # a look at the tiles without a browser
```

See [The pipeline](#the-pipeline) for what runs, and what to expect.

## The pipeline

### How it works

```
INEGI 1.5 m surface model  ─┐
INEGI 1.5 m terrain model  ─┼─► measure each footprint ─► tiles + flight path
Overture building footprints┘
```

1. **Discover and download the elevation models.** INEGI's download portal is an
   interactive map with no documented API, but its own JavaScript talks to three
   endpoints. `cdmx_lidar.inegi` uses them to find the 1:10 000 sheets covering a
   bounding box and fetch both the _superficie_ (first return: buildings and
   canopy) and _terreno_ (bare earth) rasters.

2. **Pull the footprints without downloading the planet.** Overture's buildings
   theme is ~512 Parquet parts of half a gigabyte each. `cdmx_lidar.overture`
   reads only the Parquet footers: each row group carries bbox statistics, so a
   few hundred range requests narrow 65,000 row groups down to the two or three
   that intersect the area.

3. **Measure.** For each footprint, rasterise it onto the 1.5 m grid, take the
   85th percentile of the surface model inside it, and subtract the median
   terrain underneath. The percentile matters: a maximum latches onto antennas
   and lift housings, a median sits halfway down a pitched roof.

4. **Pack.** Tiles carry a ground+canopy height grid (the surface model with
   building roofs punched out and replaced by terrain, so parks read as parks)
   plus the buildings whose centroid falls inside, quantised to 16 bits and
   gzipped.

### Does it work?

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

Against the 85 buildings for which Overture _did_ carry a height, the median
difference is **+0.8 m** with a mean absolute error of 7.1 m.

The rest of the distribution is what you would expect of the neighbourhood:
56% of buildings between 2 and 5 floors, 28% between 5 and 10.

### Known limits

- **Fragmentary footprints pick up a neighbour's roof.** A tiny footprint next to
  a tower measures as a needle. Buildings over 6 on height/√area with a footprint
  under 500 m² are dropped: 45 of 12,459 here. Real towers run 2.3–5.1, so none
  is affected.
- **~278 buildings measure at roughly zero.** Car parks, demolished lots and
  footprints that no longer match the ground. They are kept; filter on height if
  you do not want them.
- **Heights are to the roof deck, not the architectural spire.** Torre Reforma
  measures 236 m rather than its 246 m tip.
- **Coverage is only where INEGI flew at 1.5 m.** `sheets_covering` returns
  nothing for areas that only have the 5 m product.

### Running it

```bash
pip install -r requirements.txt

# Defaults to Reforma–Chapultepec, written to data/city/, where the viewer
# package ships the tiles from.
python build.py

# Anywhere else INEGI has flown at 1.5 m:
python build.py --bbox -99.145 19.425 -99.125 19.442 --out centro
```

Downloads are cached under `--work`, so re-running only redoes the cheap steps.
Expect ~350 MB of rasters for a four-sheet area.

Output is a directory of `t_<x>_<y>.bin` tiles plus an `index.json` holding the
tile grid, the attribution string and a camera flight path derived from the
principal axis of the tall buildings; on Reforma, that is the avenue itself.
The builder only writes tiles and the index, so `roads.bin` and the stills in
the same directory survive a rebuild.

Tiles are byte-reproducible: gzip's timestamp field is zeroed, so an unchanged
area rebuilds to identical files.

To check the output without a browser:

```bash
python preview.py --out preview.png   # reads data/city/ unless --tiles says otherwise
```

That reads the tiles back through the documented format, so it exercises the
decode path as well as the geometry.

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

The package is consumed from a git tag of this repository; it builds itself on
install (`prepare` runs `tsup`), and only `dist/`, `data/` and this README end
up in `node_modules`.

```json
"dependencies": {
  "@alberthiggs/ciudad-viewer": "github:alberto-moreno-sa/cdmx-lidar#v0.7.0"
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

The camera flies 50 stations down the avenue, 1.8 km from north-east of the
Ángel to the Castillo de Chapultepec, as the page scrolls. The last sixth of the way leaves the line and comes down to the Castillo, over the corner of its terrace (`FINALE` in `src/wire/avenue.ts`). Where the copy stands on the left, put an empty element with `VEIL_COLUMN_ID` in the veil, as wide as that column and its margin: the camera then looks into what the column leaves, at any width (`stageView`), and the canvas only spans what the column leaves, so what the copy hides is not drawn (`coveredWidth`). `useVeilHole(ref, enabled)` cuts the element under `ref` out of the veil while it is on screen and hands the camera to the viewer (`ciudadStore.activateViewer()`), which is how a frame in the middle of a page shows the live city (see [Moving over the city](#moving-over-the-city)). A window that should leave the camera with the scroll passes a third argument, `useVeilHole(ref, true, { x, y, zoom, span })`: where in the window the camera's axis falls, at what scale and how much has to fit across it, so a small window still frames what the flight looks at (`windowView`). `ciudadStore.setFocus(0–1)` dims the wire while something else has the page's attention (`cityDim`).

### Moving over the city

`useViewerGestures(ref, { enabled, roam, area })` gives the element under `ref` the hands: it turns, moves and zooms the camera, which leaves the avenue and goes anywhere the tiles reach.

| With     | Turns                           | Moves                               | Zooms                         |
| -------- | ------------------------------- | ----------------------------------- | ----------------------------- |
| trackpad | drag, or Option and two fingers | two fingers                         | pinch, at the pointer         |
| mouse    | drag                            | Shift and drag, or the right button | the wheel, at the pointer     |
| touch    | one finger, or two that twist   | two fingers                         | two fingers apart or together |
| keys     | ← → and Q E, Shift ↑ ↓ to tilt  | ↑ ↓ and W A S D                     | + −                           |

With `roam`, for a viewer that is the whole page, the wheel and the keys are the camera's wherever the pointer or the focus is. Without it, for a frame inside a page that scrolls, a thumb going up or down still scrolls, and the wheel has two owners: the page keeps it while the frame only passes under a resting cursor, and the city takes it once the cursor has been brought to the frame, until it leaves (a mouse's wheel, once the frame has been pressed; `src/wire/claim.ts`). The keys work while the frame has the focus. When controls lie over that frame, `area` is a ref to the element that holds the two, so the wheel and the keys also work on them. Give the element `touch-action: none` in the first case and `pan-y` in the second, and make it focusable.

For buttons, `nudge(viewer, what, path)` is one step (`forward`, `slideLeft`, `up`, `in`…), and `holdNudge(what)` / `releaseNudge(what)` keep the camera going for as long as one is held. Moving takes the playhead with it, so a scrubber stays at the nearest point of the flight; `returnTo(t)` is the way back to the avenue, and `viewerBearing(viewer, path)` turns a compass. Whatever is laid over the viewer and marked with the `KEEP_CLEAR_ATTR` attribute is kept free of the towers' labels.

### Fetching ahead

The canvas chunk arrives late (it is lazy, and it carries three.js), and it is
the canvas that asks for `index.json` and the streets in `roads.bin`: left to
it, the first buildings and the traffic start half a second after the HTML. To
have both files on their way with the HTML, write `cityPreloadScript()` inline
into the document's `<head>`, right after `<meta charset>` and before the
stylesheet, with the page's CSP nonce:

```html
<head>
  <meta charset="utf-8" />
  <script nonce="…">
    (function(){…})(); /* cityPreloadScript() */
  </script>
  <link rel="stylesheet" href="…" />
</head>
```

The script starts the two `fetch()` calls at low priority and leaves the
promises where the canvas picks them up when it mounts; a page without it
loses nothing but the head start. It replaces `<link rel="preload"
as="fetch">`, which WebKit never matches to a `fetch()`: Safari downloaded
both files twice. Call it after `setCityDataBase` if the data is hosted
elsewhere.

Place it before any stylesheet, since an inline script waits for every
stylesheet above it. React 19 renders a stylesheet ahead of every other child
of `<head>`, so a React page cannot put the script there from a component:
write the tag into the HTML outside React, at the server, as alberthiggs.com
does with Cloudflare's `HTMLRewriter`.

### Fallbacks

`useWebGL` probes for hardware WebGL 2 once. Without it, or without
`DecompressionStream`, with a lost context, or with `prefers-reduced-motion`
set, `StaticCity` shows the stills from `data/city/` (landscape in three widths,
portrait in two) and the HUD keeps its text. Everything the page says is in the
HTML, so a browser with no JavaScript still gets the facts.

### Where the data lives

Every fetch goes through one base URL, `/data/city` by default: serve the contents of this package's `data/city/` there. To host them elsewhere call, once, before the first component mounts:

```ts
import { setCityDataBase } from "@alberthiggs/ciudad-viewer";
setCityDataBase("https://cdn.example/city");
```

A cross-origin host needs CORS on the files and the host in the page's `connect-src` and `img-src`.

#### `data/city/`

| File                             | What                                                                                                                                                                                                                               |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.json`                     | the tile grid (`nx × ny`, origin, tile and grid sizes), the byte size and building count of each tile, and the flight's ground level (the 50-station line itself is built in `src/wire/avenue.ts`, down the avenue from the Ángel) |
| `t_{x}_{y}.bin` (77 files)       | one tile: a JSON header, then a gzip stream with the ground + canopy height grid and every footprint ring; ~50 KB each, decoded by `tileLoader.ts`                                                                                 |
| `roads.bin`                      | the corridor's streets from OpenStreetMap as a graph of edges on the LiDAR ground, for the simulated traffic; same wire layout as the tiles, written by `bake-roads.py`                                                            |
| `still-{1000,1600,2400}.webp`    | the live stage at station 00 (over the avenue, the Ángel mid-frame), landscape, for browsers without hardware WebGL 2 or with reduced motion (`StaticCity`)                                                                        |
| `still-portrait-{720,1080}.webp` | the same view framed for a phone                                                                                                                                                                                                   |

The tiles and `index.json` are what `build.py` writes here by default (see [Running it](#running-it)); a rebuild leaves `roads.bin` and the stills alone, and an unchanged area comes back byte for byte. `index.json` also carries the pipeline's own flight line and attribution string; the viewer takes only the ground level from it and builds its own line down the avenue.

#### Regenerating `roads.bin`

```bash
python3 scripts/bake-roads.py --fetch /tmp/osm   # downloads the OSM ways inside the tile grid, then bakes
python3 scripts/bake-roads.py roads.json metrobus.json   # from Overpass JSON already on disk
```

It reads the tiles in `data/city/` for the ground and writes `data/city/roads.bin`; `pyproj` comes with `requirements.txt`.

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

Python 3.10 or newer; `pip install -r requirements.txt` brings numpy, pillow,
pyarrow, shapely and pyproj. There is no test suite on this side: the check is
`python preview.py`, which reads the tiles back through the documented format
and draws them, and the byte-reproducible output, which turns `git diff` into
the regression test after a rebuild.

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
