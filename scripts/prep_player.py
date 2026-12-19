"""Player sprite preparation: split, scale-normalise, align and re-pack the Chiranjeevi-inspired hero."""
from __future__ import annotations

import numpy as np

from asset_lib import (
    ShelfPacker,
    bbox,
    crop,
    find_asset,
    hard_alpha,
    load_rgba,
    paste,
    remove_specks,
    resize_rgba,
)

R = 2  # texels per logical pixel
STAND_H = 44 * R  # reference standing height (visible) in texels

# name, asset number, frame count, alignment kind per frame index (G = grounded feet, A = airborne torso)
PLAYER_SHEETS = [
    ("idle", 2, 4, "GGGG"),
    ("run", 3, 6, "GGGGGG"),
    ("song", 4, 6, "GGGGGG"),
    ("jump", 5, 6, "GAAAAG"),
    ("reward", 6, 6, "GGGGGG"),
    ("defeat1", 7, 8, "GGGGGGGG"),
    ("defeat2", 8, 8, "GGGGGGGG"),
    ("dance", 9, 8, "GGGGGGGG"),
]


def split_frames(sheet: np.ndarray, n: int) -> list[tuple[int, int]]:
    """Return n (x0, x1) column ranges.

    Expected boundaries are the equal divisions of the sheet; each is snapped to the emptiest column
    inside a +-30 % window so detached hands/feet are never sliced when a real gap exists.
    """
    h, w = sheet.shape[:2]
    occ = (sheet[..., 3] > 0).sum(axis=0)
    cell = w / n
    cuts = [0]
    for k in range(1, n):
        c = int(k * cell)
        lo, hi = int(c - cell * 0.3), int(c + cell * 0.3)
        window = occ[lo:hi]
        mn = window.min()
        cand = np.where(window == mn)[0] + lo
        cuts.append(int(cand[np.argmin(np.abs(cand - c))]))
    cuts.append(w)
    return [(cuts[i], cuts[i + 1]) for i in range(n)]


def head_width(frame: np.ndarray) -> int:
    h = frame.shape[0]
    top = frame[: max(4, int(h * 0.22))]
    b = bbox(top)
    return b[2] - b[0]


def hair_width(frame: np.ndarray, window_rows: int) -> int:
    """Widest row of dark (hair/outline) pixels within the head window at the top of the frame."""
    win = frame[: max(4, window_rows)]
    r, g, b, a = (win[..., i].astype(int) for i in range(4))
    dark = (a > 0) & (r < 70) & (g < 70) & (b < 100)
    best = 0
    for row in dark:
        xs = np.where(row)[0]
        if len(xs):
            best = max(best, xs.max() - xs.min() + 1)
    return int(best)


def shirt_centroid(frame: np.ndarray):
    r, g, b, a = (frame[..., i].astype(int) for i in range(4))
    m = (a > 0) & (r > 150) & (g < 70) & (b < 70)
    if m.sum() < 20:
        return None
    ys, xs = np.where(m)
    return float(xs.mean()), float(ys.mean())


def build_player(src_dir: str, report: dict):
    raw = {}
    for name, num, n, kinds in PLAYER_SHEETS:
        img = hard_alpha(load_rgba(find_asset(src_dir, num)))
        img = remove_specks(img, 80)
        raw[name] = (num, img)

    # ----- reference scale from the idle sheet (standing pose) ---------------------------------
    idle = raw["idle"][1]
    idle_frames = [crop(idle, (a, 0, b, idle.shape[0])) for a, b in split_frames(idle, 4)]
    idle_boxes = [bbox(f) for f in idle_frames]
    idle_h = float(np.median([b[3] - b[1] for b in idle_boxes]))
    idle_hw = float(np.median([head_width(crop(f, bb)) for f, bb in zip(idle_frames, idle_boxes)]))
    s_idle = STAND_H / idle_h
    head_target = idle_hw * s_idle  # head width (texels) every sheet is normalised to

    frames_out: dict[str, list[np.ndarray]] = {}
    meta: dict[str, dict] = {}
    fixes: list = []
    for name, num, n, kinds in PLAYER_SHEETS:
        _, img = raw[name]
        cols = split_frames(img, n)
        frs = []
        for a, b in cols:
            f = crop(img, (a, 0, b, img.shape[0]))
            bb = bbox(f)
            frs.append(crop(f, bb))
        hw = float(np.median([head_width(f) for f in frs]))
        scale = head_target / hw
        # per-frame correction only for frames whose hair width drifts >12 % from the sheet median
        win = int(0.2 * max(f.shape[0] for f in frs))
        hws = [hair_width(f, win) for f in frs]
        med = float(np.median(hws))
        scales = []
        for i, f in enumerate(frs):
            ratio = hws[i] / med if med else 1.0
            if abs(ratio - 1) > 0.12:
                scales.append(scale / ratio)
                fixes.append((name, i, round(ratio, 3)))
            else:
                scales.append(scale)
        scaled = [resize_rgba(f, scale=sc) for f, sc in zip(frs, scales)]
        frames_out[name] = scaled
        meta[name] = {
            "asset": num,
            "source_size": list(img.shape[1::-1]),
            "frame_count": n,
            "scale": round(scale, 5),
            "median_head_width_src": hw,
            "frame_boxes_src": [(a, b) for a, b in cols],
        }

    # ----- reference standing metrics (idle frame 0) -------------------------------------------
    ref = frames_out["idle"][0]
    ref_h = ref.shape[0]
    sc = shirt_centroid(ref)
    ref_shirt_from_feet = ref_h - sc[1]  # distance of shirt centroid above the feet baseline

    # ----- uniform cell ------------------------------------------------------------------------
    max_w = max(f.shape[1] for fs in frames_out.values() for f in fs)
    max_h = max(f.shape[0] for fs in frames_out.values() for f in fs)
    CELL_W = ((max_w + 12) + 7) // 8 * 8
    CELL_H = ((max_h + 14) + 7) // 8 * 8
    BASE = CELL_H - 6  # feet baseline row inside the cell
    CX = CELL_W // 2

    packer = ShelfPacker(width=CELL_W * 8 + 16, pad=0)
    frames_meta = {}
    for name, num, n, kinds in PLAYER_SHEETS:
        for i, f in enumerate(frames_out[name]):
            h, w = f.shape[:2]
            cell = np.zeros((CELL_H, CELL_W, 4), np.uint8)
            c = shirt_centroid(f)
            cx = c[0] if c else w / 2.0
            ox = int(round(CX - cx))
            if kinds[i] == "A":
                # Airborne: keep the torso at its standing height so vertical travel comes from physics only.
                oy = int(round(BASE - ref_shirt_from_feet - (c[1] if c else h / 2)))
            else:
                oy = BASE - h
            paste(cell, f, ox, oy)
            b = bbox(cell)
            fname = f"{name}_{i}"
            packer.add(fname, cell, pivot=(CX / CELL_W, BASE / CELL_H), meta={"opaque_box": b})
            frames_meta[fname] = {"opaque_box": list(b)}

    # fixed grid: place by row/col instead of shelf order so atlas stays predictable
    atlas = np.zeros((CELL_H * len(PLAYER_SHEETS), CELL_W * 8, 4), np.uint8)
    recs = []
    from asset_lib import FrameRec

    for r, (name, num, n, kinds) in enumerate(PLAYER_SHEETS):
        for i in range(n):
            fname = f"{name}_{i}"
            cell = next(p for p in packer.items if p[0] == fname)[1]
            paste(atlas, cell, i * CELL_W, r * CELL_H)
            recs.append(FrameRec(fname, i * CELL_W, r * CELL_H, CELL_W, CELL_H, (CX / CELL_W, BASE / CELL_H), frames_meta[fname]))

    # Collision body: stable, independent of pose (logical 16 x 40, centred over the feet baseline)
    body_w, body_h = 16 * R, 40 * R
    collision = {
        "width": body_w,
        "height": body_h,
        "offsetX": CX - body_w // 2,
        "offsetY": BASE - body_h,
        "note": "stable body; never resized per frame",
    }
    report.update(
        {
            "cell": [CELL_W, CELL_H],
            "baseline_row": BASE,
            "center_col": CX,
            "reference_standing_height_texels": STAND_H,
            "idle_source_height": idle_h,
            "head_target_texels": round(head_target, 2),
            "sheets": meta,
            "per_frame_scale_fixes": fixes,
            "collision": collision,
        }
    )
    return atlas, recs, report
