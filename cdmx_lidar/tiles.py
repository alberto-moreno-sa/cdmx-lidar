"""Pack the measured city into streaming tiles for the viewer in ``src/``.

The tiles land in ``data/city/`` by default (``build.py --out``), where the npm
package ships them from; ``src/solid/tileLoader.ts`` decodes them in the browser.

Each tile carries two things:

* a ground + canopy height grid — the surface model with building roofs punched
  out and replaced by terrain, so what remains is the ground and the tree
  canopy (which is what makes a park read as a park rather than a hole);
* the buildings whose centroid falls in the tile, as extrusion footprints with
  the measured height.

Wire format, little-endian::

    uint32          header length
    <headerLen>     UTF-8 JSON header
    <rest>          gzip stream:
                        grid  : gw*gw uint16, row-major, quantised over z range
                        rings : per building, uint16 pairs, tile-local

Heights are quantised to 16 bits over each tile's own range, which is well
under a centimetre for a 500 m tile, and footprint rings the same way over a
1500 m span. The whole of Reforma–Chapultepec comes to under 4 MB.
"""
from __future__ import annotations

import gzip
import json
import math
import os
import struct

import numpy as np
import shapely

from .heights import Measurement, is_needle
from .inegi import Raster

#: Ring coordinates are packed over this span, offset to allow footprints that
#: overhang the tile edge.
RING_SPAN = 1500.0
RING_OFFSET = 250.0


def punch_roofs(surface: Raster, terrain: Raster, geoms, keep: list[int]) -> Raster:
    """Replace building roofs with terrain, leaving ground and canopy."""
    out = surface.z.copy()
    h, w = surface.shape
    for i in keep:
        g = geoms[i]
        minx, miny, maxx, maxy = g.bounds
        c0 = max(0, int((minx - surface.x0) / surface.step))
        c1 = min(w, int(math.ceil((maxx - surface.x0) / surface.step)))
        r0 = max(0, int((surface.y1 - maxy) / surface.step))
        r1 = min(h, int(math.ceil((surface.y1 - miny) / surface.step)))
        if c1 <= c0 or r1 <= r0:
            continue
        ys, xs = np.mgrid[r0:r1, c0:c1]
        inside = shapely.contains_xy(
            g,
            surface.x0 + (xs + 0.5) * surface.step,
            surface.y1 - (ys + 0.5) * surface.step,
        )
        np.copyto(out[r0:r1, c0:c1], terrain.z[r0:r1, c0:c1], where=inside)
    return Raster(out, surface.x0, surface.y1, surface.step)


def build(
    out_dir: str,
    surface: Raster,
    terrain: Raster,
    geoms,
    measured: list[Measurement | None],
    attrs: dict,
    tile_size: float = 500.0,
    grid_step: float = 3.0,
    min_height: float = 2.0,
    max_height: float = 270.0,
    max_ring_points: int = 48,
) -> dict:
    """Write every tile plus an ``index.json``, and return the index."""
    os.makedirs(out_dir, exist_ok=True)

    keep = [
        i for i, m in enumerate(measured)
        if m is not None and min_height <= m.height <= max_height and not is_needle(m)
    ]
    print(f"buildings kept: {len(keep):,} of {len(measured):,}")

    ground = punch_roofs(surface, terrain, geoms, keep)

    bounds = shapely.bounds(np.asarray(geoms, dtype=object)[keep])
    ax0 = math.floor(bounds[:, 0].min() / tile_size) * tile_size
    ax1 = math.ceil(bounds[:, 2].max() / tile_size) * tile_size
    ay0 = math.floor(bounds[:, 1].min() / tile_size) * tile_size
    ay1 = math.ceil(bounds[:, 3].max() / tile_size) * tile_size
    nx = int((ax1 - ax0) / tile_size)
    ny = int((ay1 - ay0) / tile_size)
    print(f"tiles {nx} x {ny} over {(ax1-ax0)/1000:.2f} x {(ay1-ay0)/1000:.2f} km")

    centroids = shapely.centroid(np.asarray(geoms, dtype=object)[keep])
    cx = shapely.get_x(centroids)
    cy = shapely.get_y(centroids)
    tix = np.clip(((cx - ax0) / tile_size).astype(int), 0, nx - 1)
    tiy = np.clip(((ay1 - cy) / tile_size).astype(int), 0, ny - 1)

    gw = int(tile_size / grid_step) + 1
    written, total = [], 0

    for ty in range(ny):
        for tx in range(nx):
            tx0 = ax0 + tx * tile_size
            ty1 = ay1 - ty * tile_size
            gy, gx = np.mgrid[0:gw, 0:gw]
            r, c = ground.index_of(tx0 + gx * grid_step, ty1 - gy * grid_step)
            grid = ground.z[r, c]
            if not np.isfinite(grid).any():
                continue
            grid = np.where(np.isfinite(grid), grid, np.nanmedian(grid))

            rings, records = [], []
            for k in np.where((tix == tx) & (tiy == ty))[0]:
                i = keep[k]
                g = geoms[i]
                poly = g if g.geom_type == "Polygon" else max(g.geoms, key=lambda p: p.area)
                ring = np.asarray(poly.exterior.coords)[:-1]
                if not 3 <= len(ring) <= max_ring_points:
                    continue
                q = np.empty((len(ring), 2), np.uint16)
                q[:, 0] = np.clip((ring[:, 0] - tx0 + RING_OFFSET) / RING_SPAN * 65535, 0, 65535)
                q[:, 1] = np.clip((ty1 - ring[:, 1] + RING_OFFSET) / RING_SPAN * 65535, 0, 65535)
                rings.append(q)
                m = measured[i]
                records.append({
                    "n": len(ring),
                    "b": round(m.base, 1),
                    "h": round(m.height, 1),
                    "a": round(m.area),
                    "c": attrs["class"][i] or attrs["subtype"][i] or None,
                    "t": attrs["name"][i] or None,
                })
            if not records and float(np.ptp(grid)) < 0.5:
                continue

            zlo, zhi = float(grid.min()), float(grid.max())
            q16 = np.round((grid - zlo) / max(zhi - zlo, 1e-3) * 65535).astype("<u2")
            # mtime=0: gzip stamps the current time into its header by default,
            # which would make every run produce different bytes for identical
            # data and defeat caching and diffing downstream.
            body = gzip.compress(
                q16.tobytes() + b"".join(r.astype("<u2").tobytes() for r in rings),
                9, mtime=0,
            )
            header = {
                "v": 1, "tx": tx, "ty": ty,
                "x0": round(tx0, 2), "y1": round(ty1, 2),
                "tile": tile_size, "grid": grid_step, "gw": gw,
                "zlo": round(zlo, 2), "zhi": round(zhi, 2),
                "buildings": records,
            }
            hb = json.dumps(header, separators=(",", ":"), ensure_ascii=False).encode()
            path = os.path.join(out_dir, f"t_{tx}_{ty}.bin")
            with open(path, "wb") as f:
                f.write(struct.pack("<I", len(hb)))
                f.write(hb)
                f.write(body)
            size = os.path.getsize(path)
            total += size
            written.append({"tx": tx, "ty": ty, "n": len(records), "bytes": size})

    print(f"{len(written)} tiles, {total/1e6:.2f} MB, mean {total/max(len(written),1)/1024:.0f} KB")
    index = {
        "nx": nx, "ny": ny, "x0": ax0, "y1": ay1,
        "tile": tile_size, "grid": grid_step, "gw": gw,
        "tiles": written,
        "crs": "EPSG:6369",
        "source": "INEGI, Modelos Digitales de Elevacion de alta resolucion LiDAR 1.5 m "
                  "(superficie y terreno); building footprints (c) Overture Maps "
                  "Foundation / (c) OpenStreetMap contributors (ODbL)",
    }
    with open(os.path.join(out_dir, "index.json"), "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False)
    return index


def flight_path(
    index: dict,
    geoms,
    measured: list[Measurement | None],
    stations: int = 50,
    min_tall: float = 40.0,
    margin: float = 300.0,
) -> dict:
    """A straight camera path along the axis of the tall buildings.

    The corridor is not in the data as a line, so it is derived: the principal
    axis of everything above ``min_tall`` metres is the skyline's spine, which
    on Reforma is the avenue itself.
    """
    # Same needle rule as the tiles: a fragmentary footprint measuring 280 m
    # would drag the fitted axis off the real corridor.
    pts = np.array([
        shapely.centroid(geoms[i]).coords[0]
        for i, m in enumerate(measured)
        if m is not None and min_tall < m.height <= 270 and not is_needle(m)
    ])
    if len(pts) < 3:
        raise ValueError("not enough tall buildings to fit a corridor")

    mu = pts.mean(0)
    _, _, vt = np.linalg.svd(pts - mu, full_matrices=False)
    axis = vt[0]
    t = (pts - mu) @ axis
    lo, hi = np.percentile(t, [2, 98])
    path = mu + np.linspace(lo, hi, stations)[:, None] * axis

    x0, y1, tile = index["x0"], index["y1"], index["tile"]
    x1 = x0 + index["nx"] * tile
    y0 = y1 - index["ny"] * tile
    path[:, 0] = np.clip(path[:, 0], x0 + margin, x1 - margin)
    path[:, 1] = np.clip(path[:, 1], y0 + margin, y1 - margin)

    return {
        "ground": round(float(np.median([m.base for m in measured if m])), 1),
        "heading": float(np.degrees(np.arctan2(axis[0], axis[1])) % 360),
        "stations": [[round(p[0], 1), round(p[1], 1)] for p in path],
    }
