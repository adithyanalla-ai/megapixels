#!/usr/bin/env python3
"""MEGA PIXELS — reproducible asset preparation.

Reads the untouched originals from ``assets-original/`` and writes normalised runtime assets to
``public/assets/processed/`` plus ``manifest.json`` (consumed by the game) and ``ASSET-MANIFEST.md``.

Run:  python3 scripts/prepare_assets.py
Deps: numpy, pillow, opencv-python-headless, scipy   (see scripts/requirements.txt)

Texel density: every runtime texture is prepared at R = 2 texels per logical pixel.  The game renders a
480x270 logical world to a 960x540 canvas at camera zoom 2, so one texel maps to exactly one canvas pixel
(no runtime resampling; nearest-neighbour everywhere).
"""
from __future__ import annotations

import hashlib
import json
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as ndi
import cv2

sys.path.insert(0, os.path.dirname(__file__))
from asset_lib import (  # noqa: E402
    ShelfPacker,
    bbox,
    checker,
    crop,
    find_asset,
    hard_alpha,
    load_rgba,
    mirror_pair_h,
    mirror_quad,
    paste,
    phaser_json,
    preview,
    remove_specks,
    resize_rgba,
    save_png,
    trim,
)
from prep_player import R, build_player  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "assets-original")
OUT = os.path.join(ROOT, "public", "assets", "processed")
PREV = os.path.join(ROOT, "docs", "asset-previews")

MANIFEST: dict = {"version": 1, "texelsPerLogical": R, "atlases": {}, "images": {}, "entries": []}


def rel(p: str) -> str:
    return os.path.relpath(p, ROOT).replace(os.sep, "/")


def src_info(num: int):
    p = find_asset(SRC, num)
    im = Image.open(p)
    return os.path.basename(p), list(im.size), im.mode


def transparency_status(arr: np.ndarray) -> str:
    a = arr[..., 3]
    return "has-transparency" if (a == 0).any() else "opaque"


def entry(num, runtime, frames, **kw):
    name, size, mode = src_info(num)
    e = {"asset": num, "source": name, "sourceSize": size, "sourceMode": mode, "runtime": runtime, "frames": frames}
    e.update(kw)
    MANIFEST["entries"].append(e)
    return e


def components(img: np.ndarray, close: int = 9, minarea: int = 200, cut: int = 40):
    m = (img[..., 3] > cut).astype(np.uint8)
    if close:
        m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((close, close), np.uint8))
    lab, n = ndi.label(m)
    out = []
    for i, sl in enumerate(ndi.find_objects(lab), 1):
        ar = int((lab[sl] == i).sum())
        if ar >= minarea:
            out.append((sl[1].start, sl[0].start, sl[1].stop, sl[0].stop))
    return out


def sort_reading(boxes, row_h=200):
    return sorted(boxes, key=lambda b: ((b[1] + b[3]) // 2 // row_h, b[0]))


def cell_place(img, cw, ch, base: str = "center", x_mode: str = "bbox"):
    """Place a trimmed sprite in a uniform cell. base: 'center' | 'bottom'."""
    cell = np.zeros((ch, cw, 4), np.uint8)
    h, w = img.shape[:2]
    x = (cw - w) // 2
    y = (ch - h) // 2 if base == "center" else ch - 2 - h
    paste(cell, img, x, y)
    return cell


# ----------------------------------------------------------------------------------------------
def build_player_assets():
    report: dict = {}
    atlas, recs, report = build_player(SRC, report)
    path = os.path.join(OUT, "player.png")
    save_png(atlas, path)
    with open(os.path.join(OUT, "player.json"), "w") as f:
        json.dump(phaser_json("player.png", atlas, recs), f)
    preview(atlas, os.path.join(PREV, "player.png"))
    MANIFEST["atlases"]["player"] = {"image": "player.png", "data": "player.json"}
    MANIFEST["player"] = report
    names = {2: "idle", 3: "run", 4: "song", 5: "jump", 6: "reward", 7: "defeat1", 8: "defeat2", 9: "dance"}
    cw, ch = report["cell"]
    for num, key in names.items():
        sh = report["sheets"][key]
        entry(
            num,
            "player.png / player.json",
            [f"{key}_{i}" for i in range(sh["frame_count"])],
            animationFrames=sh["frame_count"],
            renderScale=sh["scale"],
            origin={"x": report["center_col"], "y": report["baseline_row"], "cell": [cw, ch]},
            collision=report["collision"],
            transparency="has-transparency (hard alpha, residual specks removed)",
            limitations=(
                "Frames were re-aligned on a shared feet baseline (airborne jump frames anchored by torso). "
                "Source art frame heights are normalised per sheet by the generator."
            ),
        )
    # Master character (Asset 01) — reference + HUD head icon
    master = hard_alpha(load_rgba(find_asset(SRC, 1)))
    mb = trim(master)
    head = trim(mb[: int(mb.shape[0] * 0.37)])
    return master, head


def build_terrain():
    raw = hard_alpha(load_rgba(find_asset(SRC, 11)))
    S = 64 / 274.0  # tile height 274 src px -> 64 texels (= 32 logical)
    y0, y1 = 128, 402

    def piece(x0, x1, ya=y0, yb=y1):
        return trim(crop(raw, (x0, ya, x1, yb)))

    mid = crop(raw, (286, y0, 532, y1))
    surface_strip = resize_rgba(mirror_pair_h(mid), scale=S)
    left_cap = resize_rgba(piece(14, 266), scale=S)
    right_cap = resize_rgba(piece(554, 802), scale=S)
    soil_src = crop(raw, (1096, 132, 1348, 398))
    soil_tile = resize_rgba(mirror_quad(soil_src), scale=S)
    # The inner edge column of each soil cap carries baked edge shading; trim 2 texels so it blends into the tiled soil.
    soil_left = resize_rgba(piece(1372, 1628), scale=S)[:, :-2]
    soil_right = resize_rgba(piece(1632, 1886), scale=S)[:, 2:]
    # Island/pit-lip: bottom strip of the sheet
    soil_bottom = resize_rgba(piece(1900, 2172, 128, 340), scale=S)

    save_png(surface_strip, os.path.join(OUT, "ground_top.png"))
    save_png(soil_tile, os.path.join(OUT, "ground_soil.png"))
    items = {
        "ground_left": left_cap,
        "ground_right": right_cap,
        "soil_left": soil_left,
        "soil_right": soil_right,
        "soil_bottom": soil_bottom,
    }
    pk = ShelfPacker(512, 2)
    for k, v in items.items():
        pk.add(k, v, pivot=(0, 0))
    atlas, recs = pk.pack()
    save_png(atlas, os.path.join(OUT, "terrain.png"))
    with open(os.path.join(OUT, "terrain.json"), "w") as f:
        json.dump(phaser_json("terrain.png", atlas, recs), f)
    MANIFEST["atlases"]["terrain"] = {"image": "terrain.png", "data": "terrain.json"}
    MANIFEST["images"]["ground_top"] = {"file": "ground_top.png", "size": list(surface_strip.shape[1::-1]), "note": "mirror-paired strip: seamless horizontal tiling"}
    MANIFEST["images"]["ground_soil"] = {"file": "ground_soil.png", "size": list(soil_tile.shape[1::-1]), "note": "2x2 mirrored soil: seamless tiling both axes"}
    pv = np.zeros((max(a.shape[0] for a in [surface_strip, soil_tile]) + 140, 900, 4), np.uint8)
    paste(pv, surface_strip, 0, 0)
    paste(pv, soil_tile, 140, 0)
    paste(pv, left_cap, 280, 0)
    paste(pv, right_cap, 350, 0)
    paste(pv, soil_left, 420, 0)
    paste(pv, soil_right, 490, 0)
    paste(pv, soil_bottom, 560, 0)
    # preview of an assembled ground strip
    strip = np.zeros((140, 480 * 2 // 1, 4), np.uint8)
    x = 0
    paste(strip, left_cap, 0, 0)
    xx = left_cap.shape[1]
    while xx < 480 * 2 - right_cap.shape[1] - 120:
        paste(strip, surface_strip[:, : min(surface_strip.shape[1], 480 * 2 - right_cap.shape[1] - 120 - xx)], xx, 0)
        xx += surface_strip.shape[1]
    paste(strip, right_cap, xx, 0)
    paste(pv, strip[:, :900], 0, 0 + soil_tile.shape[0] if False else 70)
    preview(pv, os.path.join(PREV, "terrain.png"), 2)
    entry(
        11,
        "ground_top.png, ground_soil.png, terrain.png",
        list(items) + ["ground_top", "ground_soil"],
        renderScale=round(S, 5),
        origin="top-left",
        collision="invisible static rectangles per ground segment (surface = top of grass tile)",
        transparency="has-transparency",
        limitations=(
            "Source tiles were joined/seamed; caps are cut at seam lines. Tileable textures derived by mirroring "
            "supplied terrain segments (no new artwork). The arch/L-shaped segments are unused in World 1-1."
        ),
    )
    return {"top": surface_strip.shape, "cap": left_cap.shape, "soil": soil_tile.shape}


def build_platforms():
    raw = load_rgba(find_asset(SRC, 12)).astype(int)
    rgb = raw[..., :3]
    mn = rgb.min(2)
    chroma = rgb.max(2) - mn
    cand = ((mn > 222) & (chroma < 30)).astype(np.uint8)
    lab, n = ndi.label(cand)
    bg = np.zeros(cand.shape, bool)
    H, W = cand.shape
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    areas = ndi.sum(cand, lab, index=np.arange(1, n + 1))
    for i, a in enumerate(areas, start=1):
        if i in border or a > 20000:
            bg |= lab == i
    fg = ~bg
    fg = cv2.morphologyEx(fg.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)).astype(bool)
    # drop faint grid lines & specks: keep only big components
    lab2, n2 = ndi.label(cv2.morphologyEx(fg.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8)))
    keep = np.zeros_like(fg)
    for i in range(1, n2 + 1):
        if (lab2 == i).sum() > 2500:
            keep |= (lab2 == i) & fg
    # fringe removal: light pixels touching the removed background
    near_bg = cv2.dilate((~keep).astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)
    light = (mn > 175) & (chroma < 45)
    keep &= ~(near_bg & light)
    keep = cv2.morphologyEx(keep.astype(np.uint8), cv2.MORPH_OPEN, np.ones((2, 2), np.uint8)).astype(bool)
    out = np.zeros((H, W, 4), np.uint8)
    out[..., :3] = raw[..., :3]
    out[..., 3] = np.where(keep, 255, 0)
    out[~keep] = 0
    boxes = components(out, close=9, minarea=2500)
    boxes = sort_reading(boxes, 300)
    # reading order: row 1 -> wood_long, grass_long ; row 2 -> wood_small, grass_small, roof_long, ornate
    row1 = sorted([b for b in boxes if b[1] < 300], key=lambda b: b[0])
    row2 = sorted([b for b in boxes if b[1] >= 300], key=lambda b: b[0])
    names1 = ["wood_long", "grass_long"]
    names2 = ["wood_small", "grass_small", "roof_long", "ornate"]
    # row2 x order by component start: wood_small(67), grass_small(428), roof_long(733), ornate(1841)
    parts = dict(zip(names1, row1))
    parts.update(dict(zip(names2, row2)))
    S = 0.255
    sprites = {}
    for k, b in parts.items():
        sprites[k] = crop(out, b)
    # Variants assembled from the joined segments (cut at the seam lines)
    def segs(img, seams):
        xs = [0] + seams + [img.shape[1]]
        return [img[:, xs[i] : xs[i + 1]] for i in range(len(xs) - 1)]

    def med(img, seams):
        s = segs(img, seams)
        return np.concatenate([s[0], s[-1]], axis=1)

    wl = sprites["wood_long"]
    gl = sprites["grass_long"]
    rl = sprites["roof_long"]
    # seam positions (relative to each crop) located by darkest vertical lines
    def find_seams(img, n=2):
        a = img[..., :3].astype(int).sum(2)
        solid = img[..., 3] > 0
        h, w = img.shape[:2]
        col = np.where(solid.sum(0) > h * 0.35, (a * solid).sum(0) / np.maximum(solid.sum(0), 1), 1e9)
        w3 = w // 3
        res = []
        for k in range(1, n + 1):
            c = k * w3
            lo, hi = c - 40, c + 40
            res.append(int(np.argmin(col[lo:hi]) + lo))
        return res

    sw = find_seams(wl)
    sg = find_seams(gl)
    sr = find_seams(rl)
    variants = {
        "plat_wood_small": sprites["wood_small"],
        "plat_wood_med": med(wl, sw),
        "plat_wood_long": wl,
        "plat_grass_small": sprites["grass_small"],
        "plat_grass_med": med(gl, sg),
        "plat_grass_long": gl,
        "plat_roof_med": med(rl, sr),
        "plat_roof_long": rl,
        "plat_ornate": sprites["ornate"],
    }
    pk = ShelfPacker(1024, 2)
    meta = {}
    for k, v in variants.items():
        sv = resize_rgba(v, scale=S)
        pk.add(k, sv, pivot=(0.5, 0))
        meta[k] = list(sv.shape[1::-1])
    atlas, recs = pk.pack()
    save_png(atlas, os.path.join(OUT, "platforms.png"))
    with open(os.path.join(OUT, "platforms.json"), "w") as f:
        json.dump(phaser_json("platforms.png", atlas, recs), f)
    MANIFEST["atlases"]["platforms"] = {"image": "platforms.png", "data": "platforms.json"}
    preview(atlas, os.path.join(PREV, "platforms.png"), 2)
    entry(
        12,
        "platforms.png / platforms.json",
        list(variants),
        renderScale=S,
        origin="top-centre (walkable surface is the top ~6 logical px)",
        collision="one-way thin top band, built at runtime",
        transparency="source had NO transparency (alpha 77-252 everywhere, light baked background); background removed by border-connected light-pixel flood fill + fringe cleanup",
        limitations="*_med variants are assembled from the first and last joined segments of the long strips (cut at the seam line).",
        sizesTexels=meta,
    )
    return meta


def build_world_objects(master_head):
    pk = ShelfPacker(1536, 2)
    meta: dict = {}

    # ----- tickets (Asset 15) -----------------------------------------------------------------
    t = hard_alpha(load_rgba(find_asset(SRC, 15)))
    boxes = sorted(components(t, 9, 800), key=lambda b: b[0])
    s = 40 / 341.0
    cw, chh = 44, 32
    for i, b in enumerate(boxes):
        sp = resize_rgba(trim(crop(t, b)), scale=s)
        pk.add(f"ticket_{i}", cell_place(sp, cw, chh), pivot=(0.5, 0.5))
    entry(15, "objects.png", [f"ticket_{i}" for i in range(len(boxes))], animationFrames=len(boxes), renderScale=round(s, 4), origin="centre", collision="circle r=8 logical (static overlap)", transparency="has-transparency", limitations="Spin cycle of 3 distinct poses duplicated in the source.")

    # ----- surprise boxes (Asset 13) ----------------------------------------------------------
    b13 = hard_alpha(load_rgba(find_asset(SRC, 13)))
    boxes = sorted(components(b13, 9, 5000), key=lambda b: b[0])
    for i, b in enumerate(boxes):
        sp = resize_rgba(trim(crop(b13, b)), size=(56, 56))
        pk.add("box_used" if i == 3 else f"box_{i}", sp, pivot=(0.5, 0.5))
    entry(13, "objects.png", ["box_0", "box_1", "box_2", "box_used"], animationFrames=3, renderScale="exact 56x56 texels (28x28 logical)", origin="centre", collision="28x28 logical static solid", transparency="has-transparency", limitations="Frames 0-2 are shine variants; frame 3 is the used state.")

    # ----- clay blocks (Asset 14) -------------------------------------------------------------
    c14 = hard_alpha(load_rgba(find_asset(SRC, 14)))
    cb = sorted(components(c14, 5, 5000), key=lambda b: (b[1] // 200, b[0]))
    full = [b for b in cb if (b[2] - b[0]) > 400]
    frag = sorted([b for b in cb if (b[2] - b[0]) <= 400], key=lambda b: (b[1] // 200, b[0]))
    for i, b in enumerate(full):
        pk.add(f"clay_{i}", resize_rgba(trim(crop(c14, b)), size=(56, 56)), pivot=(0.5, 0.5))
    fs = 56 / 453.0
    for i, b in enumerate(frag):
        pk.add(f"clay_frag_{i}", resize_rgba(trim(crop(c14, b)), scale=fs), pivot=(0.5, 0.5))
    entry(14, "objects.png", ["clay_0", "clay_1", "clay_2"] + [f"clay_frag_{i}" for i in range(len(frag))], animationFrames=3, renderScale="56x56 texels for blocks; fragments 0.1236", origin="centre", collision="28x28 logical static solid (removed on break)", transparency="has-transparency", limitations="Four fragments are used as particle sprites.")

    # ----- chicken (Asset 16) -----------------------------------------------------------------
    c16 = hard_alpha(load_rgba(find_asset(SRC, 16)))
    boxes = sorted(components(c16, 9, 3000), key=lambda b: b[0])
    cs = 52 / 359.0
    ccw, cch = 56, 60
    for i, b in enumerate(boxes):
        sp = resize_rgba(trim(crop(c16, b)), scale=cs)
        cell = np.zeros((cch, ccw, 4), np.uint8)
        h, w = sp.shape[:2]
        paste(cell, sp, (ccw - w) // 2, cch - 4 - h)
        pk.add(f"chicken_{i}", cell, pivot=(0.5, (cch - 4) / cch))
    entry(16, "objects.png", [f"chicken_{i}" for i in range(len(boxes))], animationFrames=len(boxes), renderScale=round(cs, 4), origin={"x": ccw // 2, "y": cch - 4, "cell": [ccw, cch]}, collision="18x20 logical, bottom aligned", transparency="has-transparency", limitations="0 idle, 1-2 walk steps, 3 surprised, 4 squashed, 5 dazed. Faces right; mirrored at runtime.")

    # ----- coconut (Asset 17) -----------------------------------------------------------------
    c17 = hard_alpha(load_rgba(find_asset(SRC, 17)))
    ct = trim(c17)
    cs2 = 44 / max(ct.shape[:2])
    cc = resize_rgba(ct, scale=cs2)
    pk.add("coconut", cc, pivot=(0.5, 0.5))
    entry(17, "objects.png", ["coconut"], animationFrames=1, renderScale=round(cs2, 4), origin="centre", collision="circle r=9.5 logical", transparency="has-transparency", limitations="Single static coconut; rolling is produced by programmatic rotation at runtime.")

    # ----- power-ups (Asset 18) ---------------------------------------------------------------
    p18 = hard_alpha(load_rgba(find_asset(SRC, 18)))
    pb = components(p18, 9, 5000)
    # place by position: reel, heart, chai / life, mass, gift
    row1 = sorted([b for b in pb if b[1] < 500], key=lambda b: b[0])
    row2 = sorted([b for b in pb if b[1] >= 500], key=lambda b: b[0])
    pnames = ["reel", "heart", "chai", "life", "mass", "gift"]
    ps = 44 / 375.0
    for nme, b in zip(pnames, row1 + row2):
        sp = resize_rgba(trim(crop(p18, b)), scale=ps)
        pk.add(f"pu_{nme}", cell_place(sp, 48, 48), pivot=(0.5, 0.5))
    entry(18, "objects.png", [f"pu_{n}" for n in pnames], animationFrames=6, renderScale=round(ps, 4), origin="centre", collision="circle r=11 logical", transparency="has-transparency", limitations="Six distinct sprites (not an animation).")

    # ----- Dappu drum (Asset 20) --------------------------------------------------------------
    d20 = hard_alpha(load_rgba(find_asset(SRC, 20)))
    db = sorted(components(d20, 9, 5000), key=lambda b: b[0])
    ds = 80 / 500.0
    dcw, dch = 84, 52
    for i, b in enumerate(db):
        sp = resize_rgba(trim(crop(d20, b)), scale=ds)
        cell = np.zeros((dch, dcw, 4), np.uint8)
        h, w = sp.shape[:2]
        paste(cell, sp, (dcw - w) // 2, dch - 2 - h)
        pk.add(f"drum_{i}", cell, pivot=(0.5, (dch - 2) / dch))
    entry(20, "objects.png", [f"drum_{i}" for i in range(len(db))], animationFrames=len(db), renderScale=ds, origin={"x": dcw // 2, "y": dch - 2, "cell": [dcw, dch]}, collision="40x20 logical, top surface triggers the bounce", transparency="has-transparency", limitations="Frames bottom-aligned; frame 2 is the most compressed.")

    # ----- tunnel (Asset 19) & cinema (Asset 21) ----------------------------------------------
    t19 = hard_alpha(load_rgba(find_asset(SRC, 19)))
    tb = sorted(components(t19, 15, 20000), key=lambda b: b[0])
    ts = 176 / 747.0
    for nme, b in zip(["closed", "open"], tb):
        pk.add(f"tunnel_{nme}", resize_rgba(trim(crop(t19, b)), scale=ts), pivot=(0.5, 1))
    entry(19, "objects.png", ["tunnel_closed", "tunnel_open"], animationFrames=2, renderScale=round(ts, 4), origin="bottom-centre", collision="trigger zone only", transparency="has-transparency", limitations="Closed (wooden door) and open (dark passage) states.")
    c21 = hard_alpha(load_rgba(find_asset(SRC, 21)))
    cb2 = sorted(components(c21, 15, 20000), key=lambda b: b[0])
    cis = 240 / 835.0
    for nme, b in zip(["closed", "open"], cb2):
        pk.add(f"cinema_{nme}", resize_rgba(trim(crop(c21, b)), scale=cis), pivot=(0.5, 1))
    entry(21, "objects.png", ["cinema_closed", "cinema_open"], animationFrames=2, renderScale=round(cis, 4), origin="bottom-centre", collision="goal trigger zone only", transparency="has-transparency", limitations="Marquee panel is blank cream; text is rendered at runtime.")

    # ----- effects (Asset 22) -----------------------------------------------------------------
    f22 = hard_alpha(load_rgba(find_asset(SRC, 22)))
    cell_w, cell_h = f22.shape[1] // 4, f22.shape[0] // 2
    fx_names = ["fx_dust_0", "fx_dust_1", "fx_dust_2", "fx_spark_s", "fx_spark_l", "fx_burst", "fx_confetti", "fx_ring"]
    fx_w = [28, 44, 40, 14, 40, 40, 48, 60]
    for idx, (nme, tw) in enumerate(zip(fx_names, fx_w)):
        r_, c_ = divmod(idx, 4)
        cell = crop(f22, (c_ * cell_w, r_ * cell_h, (c_ + 1) * cell_w, (r_ + 1) * cell_h))
        tc = trim(cell)
        sp = resize_rgba(tc, scale=tw / tc.shape[1])
        pk.add(nme, sp, pivot=(0.5, 0.5))
    entry(22, "objects.png", fx_names, animationFrames=len(fx_names), renderScale="per-effect (target widths in texels: " + str(fx_w) + ")", origin="centre", collision="none", transparency="has-transparency (93% empty)", limitations="Detached debris specks inside each cell are kept as part of that effect.")

    # ----- UI: logo (Asset 23), head icon (Asset 01) -------------------------------------------
    l23 = hard_alpha(load_rgba(find_asset(SRC, 23)))
    lt = trim(l23)
    ls = 440 / lt.shape[1]
    pk.add("logo", resize_rgba(lt, scale=ls), pivot=(0.5, 0.5))
    entry(23, "objects.png", ["logo"], animationFrames=1, renderScale=round(ls, 4), origin="centre", collision="none", transparency="has-transparency", limitations="Title screen logo only.")
    hs = 36 / master_head.shape[0]
    pk.add("icon_head", resize_rgba(master_head, scale=hs), pivot=(0.5, 0.5))
    entry(1, "objects.png (icon_head)", ["icon_head"], animationFrames=1, renderScale=round(hs, 4), origin="centre", collision="none", transparency="has-transparency", limitations="Master art is used as the source of the HUD lives icon (head crop).")

    atlas, recs = pk.pack()
    save_png(atlas, os.path.join(OUT, "objects.png"))
    with open(os.path.join(OUT, "objects.json"), "w") as f:
        json.dump(phaser_json("objects.png", atlas, recs), f)
    MANIFEST["atlases"]["objects"] = {"image": "objects.png", "data": "objects.json"}
    preview(atlas, os.path.join(PREV, "objects.png"))
    return atlas.shape


def build_background():
    raw = load_rgba(find_asset(SRC, 10))
    H, W = raw.shape[:2]
    y1 = 822
    # visible rows: bottom 214 logical (=428 texels) at k texels per source px
    k = 0.8
    rows = int(round(428 / k))
    crop_ = raw[y1 - rows : y1]
    # fade the top 6 rows to the sky colour is unnecessary (they are sky); simply mirror-pair for a seamless repeat
    pair = mirror_pair_h(crop_)
    out = cv2.resize(pair, (int(pair.shape[1] * k), int(crop_.shape[0] * k)), interpolation=cv2.INTER_AREA)
    out[..., 3] = 255
    save_png(out, os.path.join(OUT, "bg_village.png"))
    MANIFEST["images"]["bg_village"] = {"file": "bg_village.png", "size": [out.shape[1], out.shape[0]], "note": "mirror-paired for a seamless repeat; bottom decorative field cropped so it cannot be mistaken for playable ground"}
    preview(out[:, :1400], os.path.join(PREV, "bg_village.png"))
    entry(
        10,
        "bg_village.png",
        ["bg_village"],
        animationFrames=1,
        renderScale=k,
        origin="top-left (screen-space parallax)",
        collision="none (decorative; never used for collisions)",
        transparency="opaque",
        limitations="Bottom 119 source rows (decorative grass field) are cropped away; image is mirrored once so it tiles without a visible seam.",
    )
    return out.shape


def write_markdown():
    lines = ["# ASSET-MANIFEST", "", "Generated by `scripts/prepare_assets.py` — do not edit by hand.", ""]
    lines += [f"Texel density: **{MANIFEST['texelsPerLogical']} texels per logical pixel** (logical world 480×270, canvas 960×540, camera zoom 2, nearest-neighbour).", ""]
    lines += ["## Originals", "", "Unchanged copies live in `assets-original/` (SHA-256 in `CHECKSUMS.sha256`).", ""]
    lines += ["## Atlases / images", ""]
    for k, v in MANIFEST["atlases"].items():
        lines.append(f"- **{k}**: `{v['image']}` + `{v['data']}`")
    for k, v in MANIFEST["images"].items():
        lines.append(f"- **{k}**: `{v['file']}` {v['size']} — {v['note']}")
    lines += ["", "## Per-asset records", ""]
    for e in sorted(MANIFEST["entries"], key=lambda e: (e["asset"], e["runtime"])):
        lines.append(f"### Asset {e['asset']:02d} — `{e['source']}`")
        lines.append(f"- Source dimensions: {e['sourceSize'][0]}×{e['sourceSize'][1]} ({e['sourceMode']})")
        lines.append(f"- Runtime file: `{e['runtime']}`")
        fr = e["frames"]
        lines.append(f"- Frames ({len(fr)}): " + ", ".join(f"`{f}`" for f in fr[:12]) + (" …" if len(fr) > 12 else ""))
        lines.append(f"- Animation frame count: {e.get('animationFrames')}")
        lines.append(f"- Rendering scale: {e.get('renderScale')}")
        lines.append(f"- Origin: {e.get('origin')}")
        lines.append(f"- Collision bounds: {e.get('collision')}")
        lines.append(f"- Transparency: {e.get('transparency')}")
        lines.append(f"- Known limitations: {e.get('limitations')}")
        lines.append("")
    lines += ["## Audio", ""]
    for a in MANIFEST.get("audio", []):
        lines.append(f"- `{a['file']}` — {a['duration']:.2f}s — {a['role']}")
    lines.append("")
    with open(os.path.join(ROOT, "ASSET-MANIFEST.md"), "w") as f:
        f.write("\n".join(lines))


def verify_originals():
    chk = os.path.join(SRC, "CHECKSUMS.sha256")
    bad = []
    for line in open(chk):
        h, name = line.rstrip("\n").split("  ", 1)
        if hashlib.sha256(open(os.path.join(SRC, name), "rb").read()).hexdigest() != h:
            bad.append(name)
    if bad:
        raise SystemExit(f"ORIGINAL ASSETS MODIFIED: {bad}")


def main():
    verify_originals()
    os.makedirs(OUT, exist_ok=True)
    master, head = build_player_assets()
    build_terrain()
    build_platforms()
    build_world_objects(head)
    build_background()
    # Audio inventory (files are copied by the build step, never re-encoded)
    audio = []
    import subprocess

    roles = {
        "Running.mp3": "main gameplay soundtrack (Raamma Chilakamma per embedded metadata)",
        "Runnning.mp3": "alternate humorous running clip",
        "Out 1.mp3": "life-loss reaction 1 (DEFEAT_01)",
        "Out 2.mp3": "life-loss reaction 2 (DEFEAT_02)",
    }
    for f, role in roles.items():
        p = os.path.join(SRC, f)
        d = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", p]).decode().strip())
        audio.append({"file": f, "duration": d, "role": role})
    MANIFEST["audio"] = audio
    with open(os.path.join(OUT, "manifest.json"), "w") as f:
        json.dump(MANIFEST, f, indent=1)
    write_markdown()
    print("OK — wrote", rel(OUT))


if __name__ == "__main__":
    main()
