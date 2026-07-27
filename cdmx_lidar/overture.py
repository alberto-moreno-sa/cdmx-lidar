"""Overture Maps building footprints, pulled straight from the public S3 release.

The buildings theme is ~512 Parquet parts of half a gigabyte each, spatially
sorted. Downloading any of them to cover a few square kilometres would be
absurd, so this reads only the Parquet footers: every row group carries bbox
statistics, and scanning those costs a few hundred range requests and narrows
65 000 row groups down to the two or three that intersect the area.

Footprints only. Overture's own ``height`` is present for a small minority of
buildings in Mexico City — the heights this project uses are measured from
LiDAR instead, see :mod:`cdmx_lidar.heights`.

Data licence: ODbL. Attribution: © OpenStreetMap contributors, © Overture Maps
Foundation. See https://docs.overturemaps.org/attribution/
"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pyarrow as pa
import pyarrow.fs as fs
import pyarrow.parquet as pq
import shapely
from pyproj import Transformer

BUCKET = "overturemaps-us-west-2"
REGION = "us-west-2"
THEME = "theme=buildings/type=building"

COLUMNS = ["id", "height", "num_floors", "subtype", "class", "names", "geometry", "bbox"]
BBOX_FIELDS = ("xmin", "xmax", "ymin", "ymax")


def _fs() -> fs.S3FileSystem:
    return fs.S3FileSystem(anonymous=True, region=REGION)


def latest_release() -> str:
    """Newest release prefix in the bucket, e.g. ``release/2026-07-22.0``."""
    sel = fs.FileSelector(f"{BUCKET}/release", recursive=False)
    names = [f.path.rsplit("/", 1)[-1] for f in _fs().get_file_info(sel) if f.type == fs.FileType.Directory]
    if not names:
        raise RuntimeError("no Overture releases found")
    return f"release/{sorted(names)[-1]}"


def _scan_part(args: tuple[str, tuple[float, float, float, float]]) -> list[tuple[str, int]]:
    path, (w, s, e, n) = args
    try:
        md = pq.ParquetFile(_fs().open_input_file(path)).metadata
        leaves = [md.row_group(0).column(i).path_in_schema for i in range(md.row_group(0).num_columns)]
        idx = {f: leaves.index(f"bbox.{f}") for f in BBOX_FIELDS}
        hits = []
        for g in range(md.num_row_groups):
            rg = md.row_group(g)
            stats = {f: rg.column(idx[f]).statistics for f in BBOX_FIELDS}
            if any(v is None for v in stats.values()):
                continue
            if (stats["xmax"].max < w or stats["xmin"].min > e
                    or stats["ymax"].max < s or stats["ymin"].min > n):
                continue
            hits.append((path, g))
        return hits
    except Exception:
        # A single unreadable part must not sink the scan.
        return []


def find_row_groups(
    bbox_wgs84: tuple[float, float, float, float],
    release: str | None = None,
    workers: int = 16,
    progress: bool = True,
) -> list[tuple[str, int]]:
    """Row groups whose bbox statistics intersect the area of interest."""
    release = release or latest_release()
    sel = fs.FileSelector(f"{BUCKET}/{release}/{THEME}", recursive=False)
    parts = sorted(f.path for f in _fs().get_file_info(sel) if f.path.endswith(".parquet"))
    if progress:
        print(f"scanning footers of {len(parts)} parts in {release}")

    hits: list[tuple[str, int]] = []
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for i, res in enumerate(pool.map(_scan_part, ((p, bbox_wgs84) for p in parts))):
            hits.extend(res)
            if progress and (i + 1) % 128 == 0:
                print(f"  {i + 1}/{len(parts)} parts, {len(hits)} matching row groups")
    if progress:
        print(f"{len(hits)} row groups intersect the area, in {len({p for p, _ in hits})} parts")
    return hits


def load_buildings(
    bbox_wgs84: tuple[float, float, float, float],
    crs_out: str = "EPSG:6369",
    release: str | None = None,
) -> tuple[np.ndarray, dict]:
    """Footprints inside the area, reprojected to ``crs_out``.

    Returns the geometries and a dict of parallel attribute lists.
    """
    hits = find_row_groups(bbox_wgs84, release)
    by_part: dict[str, list[int]] = {}
    for path, g in hits:
        by_part.setdefault(path, []).append(g)

    s3 = _fs()
    table = pa.concat_tables(
        pq.ParquetFile(s3.open_input_file(p)).read_row_groups(g, columns=COLUMNS)
        for p, g in by_part.items()
    )

    w, s, e, n = bbox_wgs84
    bb = table.column("bbox").combine_chunks()
    keep = (
        (np.asarray(bb.field("xmax")) >= w) & (np.asarray(bb.field("xmin")) <= e)
        & (np.asarray(bb.field("ymax")) >= s) & (np.asarray(bb.field("ymin")) <= n)
    )
    table = table.filter(pa.array(keep))

    geoms = shapely.from_wkb(
        table.column("geometry").combine_chunks().to_numpy(zero_copy_only=False)
    )
    tr = Transformer.from_crs("EPSG:4326", crs_out, always_xy=True)
    geoms = shapely.transform(
        geoms, lambda c: np.column_stack(tr.transform(c[:, 0], c[:, 1]))
    )

    names = table.column("names").combine_chunks()
    try:
        primary = names.field("primary").to_pylist()
    except Exception:
        primary = [None] * table.num_rows

    attrs = {
        "id": table.column("id").to_pylist(),
        "subtype": table.column("subtype").to_pylist(),
        "class": table.column("class").to_pylist(),
        "name": primary,
        "overture_height": table.column("height").combine_chunks()
        .to_numpy(zero_copy_only=False).tolist(),
        "overture_floors": table.column("num_floors").combine_chunks()
        .to_numpy(zero_copy_only=False).tolist(),
    }
    return geoms, attrs
