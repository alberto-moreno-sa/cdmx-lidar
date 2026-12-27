# Changelog

Releases are git tags, `vX.Y.Z`. The npm package `@alberthiggs/ciudad-viewer`
and the Python module `cdmx_lidar` carry the same number.

## Unreleased

- Documentation for the merged repository: the README as one document with a
  layout table, the viewer's picture, fallbacks, the tile format, development
  and release notes; this changelog; every docstring and module header
  describing where things live now.
- `bake-roads.py` identifies itself to Overpass as this repository.
- `package.json` carries keywords and the author; `cdmx_lidar.__version__`
  follows the release tag.

## 0.3.0 (2026-12-27)

- The viewer joins this repository: the `ciudad-viewer` repository is merged
  in with its history, and the package is built and released from here from
  now on (`github:alberto-moreno-sa/cdmx-lidar#vX.Y.Z`).
- Licence: MIT → GPL-2.0-only, for the pipeline and the viewer alike.
- `build.py --out` and `preview.py --tiles` default to `data/city/`, where the
  package ships the tiles from.
- `package.json` names this repository, its homepage and its issue tracker.

## 0.2.0 (2026-12-27, released from `ciudad-viewer`)

- The flight down Reforma: 50 stations, 1.8 km, from north-east of the Ángel
  de la Independencia to the Castillo de Chapultepec (`src/wire/avenue.ts`);
  the page opens over the avenue with the Ángel mid-frame.
- The Ángel and the Diana Cazadora as detailed wire models with labels
  (`src/wire/monuments.ts`, `MONUMENTS` in `landmarks.ts`).
- Movement inside the viewer frame: a station back or forward, turn, tilt and
  zoom, from buttons or the keyboard (`nudge`, `keyNudge`).
- The scrubber's marks keep their distance and leave out towers behind the
  first station (`alongPath`).
- Stills regenerated for the new opening view.

## 0.1.0 (2026-12-26, released from `ciudad-viewer`)

- The wireframe city engine, its React bindings, the HUD and labels, the
  simulated traffic and the solid flyover, extracted from alberthiggs.com at
  commit 15faf9a into one package with three entries: `.` (no three.js),
  `./canvas` and `./survey`.
- `data/city/` ships with the package: 77 tiles, `index.json`, `roads.bin`
  and five stills; `setCityDataBase` for hosting them elsewhere.
- `scripts/check-dist.mjs` guards the entries' import graphs and the single
  store; `scripts/bake-roads.py` bakes the streets.

## Pipeline (2026-07-27)

- `cdmx_lidar`: INEGI sheet discovery and download, Overture footprints read
  through Parquet footers, heights measured as the 85th percentile of the
  surface model minus the median terrain, tiles with a ground + canopy grid and
  the footprint rings, and a flight path along the tall buildings' axis.
- `build.py` runs it end to end; `preview.py` renders the tiles without a
  browser. Reforma–Chapultepec: 12,414 buildings in 3.9 MB.
