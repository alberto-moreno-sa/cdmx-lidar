#!/usr/bin/env python3
"""Run the whole pipeline for an area of interest.

    python build.py                                   # Reforma–Chapultepec, into data/city/
    python build.py --bbox -99.200 19.415 -99.155 19.440 --out somewhere-else

By default the tiles land in data/city/, where the viewer package ships them
from. Downloads are cached under --work, so re-running only redoes the cheap steps.
"""
from __future__ import annotations

import argparse
import json
import os

import numpy as np

from cdmx_lidar import heights, inegi, overture, tiles

# Paseo de la Reforma, from the Ángel de la Independencia to Chapultepec.
DEFAULT_BBOX = (-99.200, 19.415, -99.155, 19.440)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--bbox", nargs=4, type=float, metavar=("W", "S", "E", "N"),
                    default=DEFAULT_BBOX, help="area of interest in WGS84 degrees")
    ap.add_argument("--out", default="data/city",
                    help="output directory for tiles (default: where the viewer package ships them)")
    ap.add_argument("--work", default="work", help="cache for downloads")
    ap.add_argument("--tile", type=float, default=500.0, help="tile size, metres")
    ap.add_argument("--grid", type=float, default=3.0, help="tile height-grid step, metres")
    ap.add_argument("--stations", type=int, default=50, help="camera stations along the corridor")
    args = ap.parse_args()

    bbox = tuple(args.bbox)
    surf_dir = os.path.join(args.work, "surface")
    terr_dir = os.path.join(args.work, "terrain")

    print("== INEGI sheets ==")
    codes = inegi.sheets_covering(bbox)
    if not codes:
        raise SystemExit("no 1.5 m sheets published for this area")
    print(f"covering sheets: {', '.join(codes)}")

    print("\n== surface model ==")
    surf_dirs = inegi.download_sheets(codes, surf_dir, model=inegi.SURFACE)
    print("\n== terrain model ==")
    terr_dirs = inegi.download_sheets(codes, terr_dir, model=inegi.TERRAIN)

    surface = inegi.load_mosaic(surf_dirs, "ms")
    terrain = inegi.load_mosaic(terr_dirs, "mt")
    print(f"\nmosaic {surface.shape[1]} x {surface.shape[0]} cells at {surface.step} m")

    print("\n== Overture footprints ==")
    geoms, attrs = overture.load_buildings(bbox, crs_out=inegi.UTM14N)
    print(f"{len(geoms):,} buildings in the area")
    def _known(key):
        return sum(1 for v in attrs[key] if v is not None and np.isfinite(v))

    h_only, f_only = _known("overture_height"), _known("overture_floors")
    either = sum(
        1 for a, b in zip(attrs["overture_height"], attrs["overture_floors"])
        if (a is not None and np.isfinite(a)) or (b is not None and np.isfinite(b))
    )
    print(f"  with an explicit height : {h_only:,} ({100*h_only/len(geoms):.1f}%)")
    print(f"  with a floor count      : {f_only:,} ({100*f_only/len(geoms):.1f}%)")
    print(f"  with either             : {either:,} ({100*either/len(geoms):.1f}%)")

    print("\n== measuring heights ==")
    measured = heights.measure(geoms, surface, terrain)
    print("cross-check vs Overture:", heights.validate(measured, attrs["overture_height"]))

    hs = np.array([m.height for m in measured if m])
    print(f"height: median {np.median(hs):.1f} m, p95 {np.percentile(hs,95):.1f} m, "
          f"max {hs.max():.1f} m")

    print("\n== tiles ==")
    index = tiles.build(args.out, surface, terrain, geoms, measured, attrs,
                        tile_size=args.tile, grid_step=args.grid)
    index["flight"] = tiles.flight_path(index, geoms, measured, stations=args.stations)
    with open(os.path.join(args.out, "index.json"), "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False)
    print(f"\nwrote {args.out}/index.json with a {args.stations}-station flight path")


if __name__ == "__main__":
    main()
