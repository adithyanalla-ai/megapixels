"""Shared image helpers for the MEGA PIXELS asset preparation pipeline."""
from __future__ import annotations

import glob
import os
from dataclasses import dataclass, field
from typing import Iterable

import cv2
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

ALPHA_CUT = 40  # source alpha below this is treated as background


def find_asset(src_dir: str, number: int) -> str:
    """Locate 'Asset NN*' inside the original archive folder (names are discovered, never assumed)."""
    hits = sorted(glob.glob(os.path.join(src_dir, f"Asset {number:02d}*")))
    if not hits:
        raise FileNotFoundError(f"Asset {number:02d} not found in {src_dir}")
    return hits[0]


def load_rgba(path: str) -> np.ndarray:
    return np.array(Image.open(path).convert("RGBA"))


def hard_alpha(img: np.ndarray, cut: int = ALPHA_CUT) -> np.ndarray:
    """Binarise alpha (pixel-art has no soft edges) and zero RGB of transparent pixels."""
    out = img.copy()
    mask = out[..., 3] >= cut
    out[..., 3] = np.where(mask, 255, 0)
    out[~mask] = 0
    return out


def remove_specks(img: np.ndarray, min_area: int) -> np.ndarray:
    """Remove tiny disconnected opaque islands (residual studio dust)."""
    out = img.copy()
    m = (out[..., 3] > 0).astype(np.uint8)
    closed = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    lab, n = ndi.label(closed)
    if n == 0:
        return out
    areas = ndi.sum(m, lab, index=np.arange(1, n + 1))
    for i, a in enumerate(areas, start=1):
        if a < min_area:
            sel = lab == i
            out[sel] = 0
    return out


def bbox(img: np.ndarray, cut: int = 1):
    ys, xs = np.where(img[..., 3] >= cut)
    if len(xs) == 0:
        return None
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def crop(img: np.ndarray, box) -> np.ndarray:
    x0, y0, x1, y1 = box
    return img[y0:y1, x0:x1].copy()


def trim(img: np.ndarray) -> np.ndarray:
    b = bbox(img)
    return crop(img, b) if b else img


def resize_rgba(img: np.ndarray, scale: float | None = None, size: tuple[int, int] | None = None) -> np.ndarray:
    """Area-filtered resample on premultiplied alpha, then hard-threshold alpha.

    The AI art is not on an integer pixel grid (block size 4-25 px, non-integer), so a plain
    nearest-neighbour *down*scale would drop random rows/columns.  We area-average once here at
    preparation time and hard-threshold alpha so the runtime asset is crisp.  All *runtime* scaling
    is nearest-neighbour (see src/game/config/gameConfig.ts).
    """
    h, w = img.shape[:2]
    if size is None:
        assert scale is not None
        size = (max(1, round(w * scale)), max(1, round(h * scale)))
    nw, nh = size
    f = img.astype(np.float32)
    a = f[..., 3:4] / 255.0
    pm = np.concatenate([f[..., :3] * a, a], axis=2)
    interp = cv2.INTER_AREA if (nw < w or nh < h) else cv2.INTER_NEAREST
    r = cv2.resize(pm, (nw, nh), interpolation=interp)
    ra = r[..., 3:4]
    rgb = np.where(ra > 1e-4, r[..., :3] / np.maximum(ra, 1e-4), 0)
    out = np.concatenate([np.clip(rgb, 0, 255), (ra >= 0.5) * 255.0], axis=2)
    out = out.astype(np.uint8)
    out[out[..., 3] == 0] = 0
    return out


def paste(dst: np.ndarray, src: np.ndarray, x: int, y: int) -> None:
    """Alpha-composite src onto dst in place (both RGBA uint8, hard alpha)."""
    h, w = src.shape[:2]
    dx0, dy0 = max(0, x), max(0, y)
    dx1, dy1 = min(dst.shape[1], x + w), min(dst.shape[0], y + h)
    if dx1 <= dx0 or dy1 <= dy0:
        return
    s = src[dy0 - y : dy1 - y, dx0 - x : dx1 - x]
    m = s[..., 3] > 0
    d = dst[dy0:dy1, dx0:dx1]
    d[m] = s[m]


def mirror_pair_h(img: np.ndarray) -> np.ndarray:
    """[A | flip(A)] — guarantees a seamless horizontal repeat."""
    return np.concatenate([img, img[:, ::-1]], axis=1)


def mirror_quad(img: np.ndarray) -> np.ndarray:
    top = mirror_pair_h(img)
    return np.concatenate([top, top[::-1]], axis=0)


def save_png(img: np.ndarray, path: str) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    Image.fromarray(img, "RGBA").save(path)  # no optimize=True (slow, negligible gain)


def checker(size, s=8):
    w, h = size
    yy, xx = np.mgrid[0:h, 0:w]
    c = ((xx // s + yy // s) % 2) * 40 + 120
    return np.stack([c, c, c, np.full_like(c, 255)], axis=2).astype(np.uint8)


def preview(img: np.ndarray, path: str, scale: int = 1) -> None:
    bg = checker((img.shape[1], img.shape[0]))
    paste(bg, img, 0, 0)
    im = Image.fromarray(bg, "RGBA").convert("RGB")
    if scale != 1:
        im = im.resize((im.width * scale, im.height * scale), Image.NEAREST)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im.save(path)


@dataclass
class FrameRec:
    name: str
    x: int
    y: int
    w: int
    h: int
    pivot: tuple[float, float] = (0.5, 0.5)  # normalised origin inside the frame
    meta: dict = field(default_factory=dict)


class ShelfPacker:
    """Tiny shelf packer producing one RGBA atlas + Phaser JSON-hash data."""

    def __init__(self, width: int = 2048, pad: int = 2):
        self.width = width
        self.pad = pad
        self.items: list[tuple[str, np.ndarray, tuple[float, float], dict]] = []

    def add(self, name: str, img: np.ndarray, pivot=(0.5, 0.5), meta: dict | None = None):
        self.items.append((name, img, pivot, meta or {}))

    def pack(self):
        x = y = shelf_h = 0
        recs: list[FrameRec] = []
        placements = []
        for name, img, pivot, meta in sorted(self.items, key=lambda t: -t[1].shape[0]):
            h, w = img.shape[:2]
            if x + w + self.pad > self.width:
                x = 0
                y += shelf_h + self.pad
                shelf_h = 0
            placements.append((name, img, x + self.pad // 2, y + self.pad // 2))
            recs.append(FrameRec(name, x + self.pad // 2, y + self.pad // 2, w, h, pivot, meta))
            x += w + self.pad
            shelf_h = max(shelf_h, h)
        total_h = y + shelf_h + self.pad
        # round up to a multiple of 4 for friendlier GPU textures
        total_h = (total_h + 3) // 4 * 4
        atlas = np.zeros((total_h, self.width, 4), np.uint8)
        for name, img, px, py in placements:
            paste(atlas, img, px, py)
        order = {n: i for i, (n, *_r) in enumerate(self.items)}
        recs.sort(key=lambda r: order[r.name])
        return atlas, recs


def phaser_json(image_name: str, atlas: np.ndarray, recs: Iterable[FrameRec]) -> dict:
    frames = {}
    for r in recs:
        frames[r.name] = {
            "frame": {"x": r.x, "y": r.y, "w": r.w, "h": r.h},
            "rotated": False,
            "trimmed": False,
            "spriteSourceSize": {"x": 0, "y": 0, "w": r.w, "h": r.h},
            "sourceSize": {"w": r.w, "h": r.h},
            "pivot": {"x": r.pivot[0], "y": r.pivot[1]},
        }
    return {
        "frames": frames,
        "meta": {
            "app": "mega-pixels/scripts/prepare_assets.py",
            "version": "1.0",
            "image": image_name,
            "format": "RGBA8888",
            "size": {"w": int(atlas.shape[1]), "h": int(atlas.shape[0])},
            "scale": "1",
        },
    }
