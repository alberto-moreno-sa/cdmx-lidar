# cdmx-lidar

Building footprints for Mexico City are easy to come by. Their **heights** are
not — along Paseo de la Reforma, only **7%** of buildings carry a height or even
a floor count, and barely **0.7%** carry an explicit height.

This measures them instead. It cross-references open building footprints
against INEGI's public 1.5 m LiDAR elevation models and recovers a measured
height for **99.5%** of the buildings in the area, then packs the result into
streaming tiles small enough to fly through in a browser.

For Reforma–Chapultepec that is **12,414 buildings in 3.9 MB**.

![Extruded buildings along Paseo de la Reforma, coloured by measured height](docs/preview.png)

*Rendered by `preview.py` straight from the built tiles — no browser involved.*

## How it works

```
INEGI 1.5 m surface model  ─┐
INEGI 1.5 m terrain model  ─┼─► measure each footprint ─► tiles + flight path
Overture building footprints┘
```

1. **Discover and download the elevation models.** INEGI's download portal is an
   interactive map with no documented API, but its own JavaScript talks to three
   endpoints. `cdmx_lidar.inegi` uses them to find the 1:10 000 sheets covering a
   bounding box and fetch both the *superficie* (first return — buildings and
   canopy) and *terreno* (bare earth) rasters.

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

## Does it work?

Measured heights against published figures for buildings on Reforma:

| Building | Measured | Published |
|---|---|---|
| Torre Reforma | 236.1 m | ~236 m to roof |
| Torre BBVA | 224.2 m | ~220 m to roof |
| Torre Mayor | 221.7 m | 225 m |
| Chapultepec Uno | 215.6 m | ~216 m to roof |
| Torre Ejecutiva PEMEX | 211.4 m | 214 m |
| Torre Diana | 156.6 m | 158 m |
| InterContinental Presidente | 117.4 m | ~120 m |

Against the 85 buildings for which Overture *did* carry a height, the median
difference is **+0.8 m** with a mean absolute error of 7.1 m.

The rest of the distribution is what you would expect of the neighbourhood:
56% of buildings between 2 and 5 floors, 28% between 5 and 10.

## Known limits

* **Fragmentary footprints pick up a neighbour's roof.** A tiny footprint next to
  a tower measures as a needle. Buildings over 6 on height/√area with a footprint
  under 500 m² are dropped — 45 of 12,459 here. Real towers run 2.3–5.1, so
  none is affected.
* **~278 buildings measure at roughly zero.** Car parks, demolished lots and
  footprints that no longer match the ground. They are kept; filter on height if
  you do not want them.
* **Heights are to the roof deck, not the architectural spire.** Torre Reforma
  measures 236 m rather than its 246 m tip.
* **Coverage is only where INEGI flew at 1.5 m.** `sheets_covering` returns
  nothing for areas that only have the 5 m product.

## Usage

```bash
pip install -r requirements.txt

# Defaults to Reforma–Chapultepec.
python build.py --out tiles

# Anywhere else INEGI has flown at 1.5 m:
python build.py --bbox -99.145 19.425 -99.125 19.442 --out centro
```

Downloads are cached under `--work`, so re-running only redoes the cheap steps.
Expect ~350 MB of rasters for a four-sheet area.

Output is a directory of `t_<x>_<y>.bin` tiles plus an `index.json` holding the
tile grid, the attribution string and a camera flight path derived from the
principal axis of the tall buildings — on Reforma, that is the avenue itself.

The wire format is documented at the top of [`cdmx_lidar/tiles.py`](cdmx_lidar/tiles.py).

Tiles are byte-reproducible: gzip's timestamp field is zeroed, so an unchanged
area rebuilds to identical files.

To check the output without a browser:

```bash
python preview.py --tiles tiles --out preview.png
```

That reads the tiles back through the documented format, so it exercises the
decode path as well as the geometry.

## Data sources and attribution

Both sources are open, and both require credit.

**Elevation models** — Fuente: INEGI, Modelos Digitales de Elevación de alta
resolución LiDAR 1.5 m (superficie y terreno). INEGI's
[Términos de Libre Uso](https://www.inegi.org.mx/inegi/terminos.html) permit
copying, publishing, adapting and commercial use, with attribution, and require
that you not imply INEGI endorses your work.

**Building footprints** — © Overture Maps Foundation, © OpenStreetMap
contributors, under [ODbL](https://opendatacommons.org/licenses/odbl/). ODbL is
share-alike: a visualisation built from this data is a Produced Work and needs
only attribution, but if you redistribute the derived *data* it must stay ODbL.

## Licence

Code under MIT. The data it downloads is governed by the licences above.
