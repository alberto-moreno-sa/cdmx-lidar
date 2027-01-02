"""INEGI 1.5 m elevation models: discovery, download and rasters.

The portal has no documented API; these are the endpoints its own page uses:

    getFormato10k.do    -> 1:10 000 sheets for a resolution/model
    getF10KDescarga.do  -> download record for one sheet
    <url_descarga>_b.zip / _t.zip -> BIL / GeoTIFF archive

Rasters are flat float32 BIL with an ESRI ``.hdr``, in EPSG:6369.

Free use with attribution ("Fuente: INEGI"):
https://www.inegi.org.mx/inegi/terminos.html
"""
from __future__ import annotations

import math
import os
import shutil
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from dataclasses import dataclass

import numpy as np

PORTAL = "https://www.inegi.org.mx/app/geo2/elevacionesmex"
UTM14N = "EPSG:6369"
UA = "Mozilla/5.0 (compatible; cdmx-lidar/1.0)"

SURFACE, TERRAIN = "S", "T"


def _post(path: str, data: dict) -> bytes:
    req = urllib.request.Request(
        f"{PORTAL}/{path}",
        data=urllib.parse.urlencode(data).encode(),
        headers={
            "User-Agent": UA,
            "X-Requested-With": "XMLHttpRequest",
            "Referer": f"{PORTAL}/",
        },
    )
    with urllib.request.urlopen(req, timeout=90) as r:
        return r.read()


def sheets(resolution: str = "1.5", model: str = SURFACE) -> list[dict]:
    """``{"cve": sheet code, "x": ..., "y": ...}`` per sheet, centres in EPSG:3857."""
    import json

    return json.loads(_post("getFormato10k.do", {"res": resolution, "mod": model}))


def download_record(cve: str, resolution: str = "1.5", model: str = SURFACE) -> dict | None:
    """None when the sheet is not published."""
    import json

    rows = json.loads(
        _post("getF10KDescarga.do", {"res": resolution, "mod": model, "cve": cve})
    )
    return rows[0] if rows else None


def wgs84_to_mercator(lon: float, lat: float) -> tuple[float, float]:
    x = lon * 20037508.34 / 180
    y = math.log(math.tan((90 + lat) * math.pi / 360)) / (math.pi / 180)
    return x, y * 20037508.34 / 180


def sheets_covering(
    bbox_wgs84: tuple[float, float, float, float],
    resolution: str = "1.5",
    model: str = SURFACE,
) -> list[str]:
    """Sheet codes that intersect a west/south/east/north box.

    The portal only gives centres: the sheet size is the smallest spacing
    between them.
    """
    grid = sheets(resolution, model)
    w, s, e, n = bbox_wgs84
    x0, y0 = wgs84_to_mercator(w, s)
    x1, y1 = wgs84_to_mercator(e, n)

    xs = sorted({round(p["x"], 1) for p in grid})
    ys = sorted({round(p["y"], 1) for p in grid})
    dx = min((b - a for a, b in zip(xs, xs[1:]) if b - a > 1), default=6000.0)
    dy = min((b - a for a, b in zip(ys, ys[1:]) if b - a > 1), default=7000.0)

    return [
        p["cve"]
        for p in grid
        if p["x"] - dx / 2 < x1 and p["x"] + dx / 2 > x0
        and p["y"] - dy / 2 < y1 and p["y"] + dy / 2 > y0
    ]


def fetch(url: str, dest: str, tries: int = 4) -> str:
    """Download with retries, through a temp name so a partial file is never kept."""
    if os.path.exists(dest):
        return dest
    os.makedirs(os.path.dirname(dest) or ".", exist_ok=True)
    last: Exception | None = None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=900) as r, open(dest + ".part", "wb") as f:
                while chunk := r.read(1 << 20):
                    f.write(chunk)
                size, expected = f.tell(), r.headers.get("Content-Length")
            if expected and size != int(expected):
                raise OSError(f"got {size} of {expected} bytes")
            os.replace(dest + ".part", dest)
            return dest
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            last = exc
            time.sleep(2**attempt)
    raise RuntimeError(f"download failed after {tries} tries: {url}") from last


def _unpack(zip_path: str, target: str) -> None:
    part = target + ".part"
    shutil.rmtree(part, ignore_errors=True)
    root = os.path.realpath(part)
    with zipfile.ZipFile(zip_path) as z:
        for m in z.namelist():
            # Member names use Windows separators.
            name = m.replace("\\", "/")
            if name.endswith("/"):
                continue
            dst = os.path.realpath(os.path.join(root, name))
            if not dst.startswith(root + os.sep):
                raise ValueError(f"unsafe path in {zip_path}: {m}")
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            with z.open(m) as src, open(dst, "wb") as f:
                shutil.copyfileobj(src, f)
    os.replace(part, target)


def download_sheets(
    codes: list[str],
    out_dir: str,
    resolution: str = "1.5",
    model: str = SURFACE,
    fmt: str = "b",
) -> list[str]:
    """``fmt`` is 'b' for BIL or 't' for GeoTIFF."""
    paths = []
    for cve in codes:
        rec = download_record(cve, resolution, model)
        if rec is None:
            print(f"  {cve}: not published for res={resolution} model={model}")
            continue
        zip_path = os.path.join(out_dir, f"{cve}_{fmt}.zip")
        fetch(f"{rec['url_descarga']}_{fmt}.zip", zip_path)
        target = os.path.join(out_dir, cve)
        if not os.path.isdir(target):
            _unpack(zip_path, target)
        paths.append(target)
        print(f"  {cve}: {rec['titulo'][:60]}… ({rec['archivo']})")
    return paths


@dataclass
class Raster:
    """North-up float32 grid: upper-left cell centre and step."""

    z: np.ndarray
    x0: float
    y1: float
    step: float

    @property
    def shape(self) -> tuple[int, int]:
        return self.z.shape

    def index_of(self, x: np.ndarray, y: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """Projected coordinates -> (row, col), clamped."""
        c = np.clip(((x - self.x0) / self.step).astype(int), 0, self.z.shape[1] - 1)
        r = np.clip(((self.y1 - y) / self.step).astype(int), 0, self.z.shape[0] - 1)
        return r, c


def read_hdr(path: str) -> dict:
    out = {}
    with open(path) as f:
        for line in f:
            parts = line.split()
            if len(parts) == 2:
                out[parts[0]] = parts[1]
    return out


def read_bil(base: str) -> Raster:
    """``base`` is the path without extension."""
    h = read_hdr(base + ".hdr")
    z = np.fromfile(base + ".bil", dtype="<f4").reshape(int(h["NROWS"]), int(h["NCOLS"]))
    nodata = float(h["NODATA"])
    # The header rounds the NODATA value: compare with a margin.
    z = np.where(z <= nodata * 0.999, np.nan, z)
    return Raster(z, float(h["ULXMAP"]), float(h["ULYMAP"]), float(h["XDIM"]))


def mosaic(rasters: list[Raster]) -> Raster:
    """Union rasters that share a step.

    Placed by offset, not resampled: interpolating would blur the roof edges.
    """
    if not rasters:
        raise ValueError("nothing to mosaic")
    step = rasters[0].step
    if any(abs(r.step - step) > 1e-9 for r in rasters):
        raise ValueError("cannot mosaic rasters with different steps")

    x0 = min(r.x0 for r in rasters)
    y1 = max(r.y1 for r in rasters)
    x1 = max(r.x0 + r.shape[1] * step for r in rasters)
    y0 = min(r.y1 - r.shape[0] * step for r in rasters)
    w = int(round((x1 - x0) / step))
    h = int(round((y1 - y0) / step))

    out = np.full((h, w), np.nan, np.float32)
    for r in rasters:
        c = int(round((r.x0 - x0) / step))
        rr = int(round((y1 - r.y1) / step))
        window = out[rr:rr + r.shape[0], c:c + r.shape[1]]
        np.copyto(window, r.z, where=np.isfinite(r.z))
    return Raster(out, x0, y1, step)


def load_mosaic(dirs: list[str], suffix: str) -> Raster:
    import glob

    bases = sorted(
        p[:-4]
        for d in dirs
        for p in glob.glob(os.path.join(d, "**", f"*_{suffix}.bil"), recursive=True)
    )
    if not bases:
        raise FileNotFoundError(f"no *_{suffix}.bil found under {dirs}")
    return mosaic([read_bil(b) for b in bases])
