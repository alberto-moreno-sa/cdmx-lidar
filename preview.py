#!/usr/bin/env python3
"""Render a PNG straight from the built tiles — a check that does not need a browser.

    python preview.py --tiles data/city --out preview.png

Reads the tiles back through the documented wire format and draws the extruded
buildings with a painter's algorithm, so it exercises the decode path as well as
the geometry. If this looks right, the viewer in ``src/`` fed the same tiles will too.
"""
from __future__ import annotations

import argparse
import glob
import gzip
import json
import math
import os
import struct

import numpy as np
from PIL import Image, ImageDraw

RING_SPAN = 1500.0
RING_OFFSET = 250.0


def read_tile(path: str) -> dict:
    raw = open(path, "rb").read()
    (hl,) = struct.unpack("<I", raw[:4])
    header = json.loads(raw[4:4 + hl])
    body = gzip.decompress(raw[4 + hl:])
    u16 = np.frombuffer(body, dtype="<u2")

    cells = header["gw"] ** 2
    span = (header["zhi"] - header["zlo"]) / 65535
    header["heights"] = header["zlo"] + u16[:cells].astype(np.float64) * span

    p = cells
    for b in header["buildings"]:
        n = b["n"]
        q = u16[p:p + 2 * n].reshape(n, 2).astype(np.float64)
        p += 2 * n
        b["ring"] = np.column_stack([
            header["x0"] + q[:, 0] / 65535 * RING_SPAN - RING_OFFSET,
            header["y1"] - (q[:, 1] / 65535 * RING_SPAN - RING_OFFSET),
        ])
    return header


HEIGHT_RAMP = [
    (0.00, (0x4a, 0x5a, 0x70)),
    (0.25, (0x7d, 0x8b, 0x93)),
    (0.45, (0xb3, 0xac, 0x8c)),
    (0.62, (0xdc, 0xb4, 0x78)),
    (0.80, (0xec, 0x8b, 0x4c)),
    (1.00, (0xf8, 0xe2, 0xb6)),
]


def ramp(t: float) -> tuple[int, int, int]:
    t = min(1.0, max(0.0, t))
    i = 0
    while i < len(HEIGHT_RAMP) - 2 and t > HEIGHT_RAMP[i + 1][0]:
        i += 1
    t0, c0 = HEIGHT_RAMP[i]
    t1, c1 = HEIGHT_RAMP[i + 1]
    k = (t - t0) / (t1 - t0) if t1 > t0 else 0.0
    return tuple(int(a + (b - a) * k) for a, b in zip(c0, c1))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--tiles", default="data/city")
    ap.add_argument("--out", default="preview.png")
    ap.add_argument("--size", nargs=2, type=int, default=(1600, 900))
    ap.add_argument("--station", type=int, default=8, help="camera station along the flight path")
    ap.add_argument("--radius", type=float, default=1900.0, help="metres of city to draw")
    ap.add_argument("--max-height", type=float, default=240.0)
    args = ap.parse_args()

    index = json.load(open(os.path.join(args.tiles, "index.json")))
    flight = index["flight"]
    stations = np.array(flight["stations"])
    eye_xy = stations[min(args.station, len(stations) - 1)]
    heading = math.radians(flight["heading"])
    ground = flight["ground"]

    tiles = [read_tile(p) for p in sorted(glob.glob(os.path.join(args.tiles, "t_*.bin")))]
    print(f"{len(tiles)} tiles, {sum(len(t['buildings']) for t in tiles):,} buildings")

    W, H = args.size
    fov = math.radians(55)
    eye = np.array([eye_xy[0] - math.sin(heading) * 900,
                    eye_xy[1] - math.cos(heading) * 900,
                    ground + 430.0])
    target = np.array([eye_xy[0], eye_xy[1], ground + 40.0])
    up = np.array([0.0, 0.0, 1.0])

    fwd = target - eye
    fwd /= np.linalg.norm(fwd)
    right = np.cross(fwd, up)
    right /= np.linalg.norm(right)
    cam_up = np.cross(right, fwd)
    R = np.stack([right, cam_up, -fwd])
    f = (W / 2) / math.tan(fov / 2)

    def project(pts: np.ndarray):
        v = (pts - eye) @ R.T
        z = -v[:, 2]
        xy = np.full((len(pts), 2), np.nan)
        ok = z > 1.0
        xy[ok, 0] = W / 2 + f * v[ok, 0] / z[ok]
        xy[ok, 1] = H / 2 - f * v[ok, 1] / z[ok]
        return xy, z

    faces = []
    for t in tiles:
        for b in t["buildings"]:
            ring = b["ring"]
            centre = ring.mean(0)
            if np.hypot(*(centre - eye_xy)) > args.radius:
                continue
            base, top = b["b"], b["b"] + b["h"]
            n = len(ring)
            pb, zb = project(np.column_stack([ring, np.full(n, base)]))
            pt, zt = project(np.column_stack([ring, np.full(n, top)]))
            if np.isnan(pt).any():
                continue
            col = ramp(min(1.0, b["h"] / args.max_height) ** 0.45)
            for k in range(n):
                j = (k + 1) % n
                e = ring[j] - ring[k]
                nrm = np.array([e[1], -e[0]])
                ln = np.hypot(*nrm)
                lit = 0.5 + 0.5 * abs(nrm @ [0.6, 0.8] / ln) if ln > 0 else 0.7
                faces.append((
                    (zb[k] + zb[j] + zt[k] + zt[j]) / 4,
                    [tuple(pb[k]), tuple(pb[j]), tuple(pt[j]), tuple(pt[k])],
                    tuple(int(c * lit) for c in col),
                ))
            faces.append((zt.mean(), [tuple(p) for p in pt],
                          tuple(min(255, int(c * 1.12)) for c in col)))

    faces.sort(key=lambda x: -x[0])
    print(f"{len(faces):,} faces")

    img = Image.new("RGB", (W, H), (10, 11, 13))
    draw = ImageDraw.Draw(img)
    for _, quad, col in faces:
        if any(not np.isfinite(v) for p in quad for v in p):
            continue
        draw.polygon(quad, fill=col, outline=tuple(c // 2 for c in col))
    img.save(args.out)
    print(f"wrote {args.out}")


if __name__ == "__main__":
    main()
