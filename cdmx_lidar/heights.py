"""Measure building heights from a LiDAR surface and terrain model.

Overture carries height information for about 7% of the buildings along Paseo
de la Reforma, so instead of trusting the attribute this measures every footprint:
rasterise it onto the 1.5 m grid, take a high percentile of the surface model
inside it, and subtract the median terrain under the same footprint.

The percentile matters. A maximum would latch onto antennas, lift housings and
stray returns; the median would sit halfway down a pitched roof. The 85th
percentile lands on the roof deck for both flat and pitched buildings.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
import shapely

from .inegi import Raster

ROOF_PERCENTILE = 85
MIN_CELLS = 4


@dataclass
class Measurement:
    """One building's measured extent, in metres above the projection's datum."""

    top: float
    base: float
    height: float
    area: float
    cells: int


def measure(
    geoms: np.ndarray,
    surface: Raster,
    terrain: Raster,
    roof_percentile: int = ROOF_PERCENTILE,
    progress: bool = True,
) -> list[Measurement | None]:
    """Measure each footprint. Entries are None where there is too little data."""
    if surface.shape != terrain.shape or abs(surface.x0 - terrain.x0) > 1e-6:
        terrain = _align(terrain, surface)

    h, w = surface.shape
    out: list[Measurement | None] = []
    done = 0
    for i, g in enumerate(geoms):
        minx, miny, maxx, maxy = g.bounds
        c0 = max(0, int((minx - surface.x0) / surface.step))
        c1 = min(w, int(math.ceil((maxx - surface.x0) / surface.step)))
        r0 = max(0, int((surface.y1 - maxy) / surface.step))
        r1 = min(h, int(math.ceil((surface.y1 - miny) / surface.step)))
        if c1 <= c0 or r1 <= r0:
            out.append(None)
            continue

        ys, xs = np.mgrid[r0:r1, c0:c1]
        px = surface.x0 + (xs + 0.5) * surface.step
        py = surface.y1 - (ys + 0.5) * surface.step
        inside = shapely.contains_xy(g, px.ravel(), py.ravel()).reshape(px.shape)
        if inside.sum() < MIN_CELLS:
            out.append(None)
            continue

        roof = surface.z[r0:r1, c0:c1][inside]
        ground = terrain.z[r0:r1, c0:c1][inside]
        roof = roof[np.isfinite(roof)]
        ground = ground[np.isfinite(ground)]
        if roof.size < MIN_CELLS or ground.size < MIN_CELLS:
            out.append(None)
            continue

        top = float(np.percentile(roof, roof_percentile))
        base = float(np.median(ground))
        out.append(Measurement(top, base, top - base, float(shapely.area(g)),
                               int(inside.sum())))
        done += 1
        if progress and (i + 1) % 2000 == 0:
            print(f"  {i + 1:,}/{len(geoms):,} footprints, {done:,} measured")

    if progress:
        print(f"measured {done:,} of {len(geoms):,} ({100 * done / len(geoms):.1f}%)")
    return out


def _align(src: Raster, ref: Raster) -> Raster:
    """Place ``src`` onto ``ref``'s grid so the two can be indexed together."""
    out = np.full(ref.shape, np.nan, np.float32)
    dc = int(round((src.x0 - ref.x0) / ref.step))
    dr = int(round((ref.y1 - src.y1) / ref.step))
    r0, c0 = max(dr, 0), max(dc, 0)
    h = min(ref.shape[0] - r0, src.shape[0] - max(-dr, 0))
    w = min(ref.shape[1] - c0, src.shape[1] - max(-dc, 0))
    if h > 0 and w > 0:
        out[r0:r0 + h, c0:c0 + w] = src.z[max(-dr, 0):max(-dr, 0) + h,
                                          max(-dc, 0):max(-dc, 0) + w]
    return Raster(out, ref.x0, ref.y1, ref.step)


def is_needle(m: Measurement, max_slenderness: float = 6.0, min_area: float = 500.0) -> bool:
    """True for a tiny footprint carrying an implausible height.

    These happen when a fragmentary footprint overlaps a taller neighbour and
    picks up its roof. Real towers on Reforma run 2.3–5.1 on height/√area and
    none has a footprint under 500 m², so the pair of thresholds removes the
    artefacts without touching a genuine building.
    """
    return m.height / math.sqrt(max(m.area, 1)) > max_slenderness and m.area < min_area


def validate(
    measured: list[Measurement | None], overture_height: list[float | None]
) -> dict:
    """Compare against whatever heights Overture did carry, as a sanity check."""
    pairs = [
        (m.height, float(o))
        for m, o in zip(measured, overture_height)
        if m is not None and o is not None and np.isfinite(o)
    ]
    if not pairs:
        return {"n": 0}
    diff = np.array([a - b for a, b in pairs])
    return {
        "n": len(pairs),
        "median_difference_m": round(float(np.median(diff)), 2),
        "mean_absolute_error_m": round(float(np.abs(diff).mean()), 2),
    }
