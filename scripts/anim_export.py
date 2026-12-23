"""anim_export.py — GIF / animated WebP export with an optional size budget (e.g. README < 5 MB).

Starts from the default quality settings and steps down width, fps and palette /
quality until the file fits the budget (or the lowest rung is reached).
"""
import os, subprocess

# (width_scale relative to base width, fps, gif colors, webp quality)
LADDER = [
    (1.00, 12, 128, 80),
    (1.00, 12, 96, 70),
    (0.85, 12, 96, 65),
    (0.85, 10, 64, 60),
    (0.72, 10, 64, 55),
    (0.72, 8, 48, 50),
    (0.60, 8, 48, 45),
    (0.60, 6, 32, 40),
    (0.50, 6, 32, 35),
    (0.42, 5, 24, 30),
    (0.34, 4, 16, 25),
]


def parse_size(s):
    """'5MB', '5mb', '800KB', '5000000' -> bytes"""
    if s is None or s is True:
        return None
    t = str(s).strip().upper().replace(" ", "")
    mult = 1
    for suf, m in (("KB", 1000), ("MB", 1000 ** 2), ("GB", 1000 ** 3), ("K", 1024), ("M", 1024 ** 2)):
        if t.endswith(suf):
            mult = m; t = t[: -len(suf)]; break
    return int(float(t) * mult)


def _encode(src, dst, fmt, w, fps, colors, quality):
    if fmt == "gif":
        vf = f"fps={fps},scale={w}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors={colors}[p];[b][p]paletteuse=dither=bayer:bayer_scale=4"
        cmd = ["ffmpeg", "-v", "error", "-y", "-i", src, "-vf", vf, dst]
    else:
        vf = f"fps={fps},scale={w}:-1:flags=lanczos"
        cmd = ["ffmpeg", "-v", "error", "-y", "-i", src, "-vf", vf, "-c:v", "libwebp_anim", "-lossless", "0",
               "-quality", str(quality), "-compression_level", "6", "-loop", "0", "-an", dst]
    subprocess.check_call(cmd)


def export_anim(src, dst, fmt, aspect="16:9", budget=None, width=None):
    base = width or (960 if aspect == "16:9" else 540)
    attempts = []
    ladder = LADDER if budget else LADDER[:1]
    for scale, fps, colors, q in ladder:
        w = max(160, int(base * scale) // 2 * 2)
        _encode(src, dst, fmt, w, fps, colors, q)
        size = os.path.getsize(dst)
        attempts.append({"width": w, "fps": fps, ("colors" if fmt == "gif" else "quality"): colors if fmt == "gif" else q, "bytes": size})
        if not budget or size <= budget:
            break
    size = os.path.getsize(dst)
    info = {"path": dst, "bytes": size, "mb": round(size / 1e6, 2), **{k: v for k, v in attempts[-1].items() if k != "bytes"}}
    if budget:
        info["budget"] = budget
        info["withinBudget"] = size <= budget
        info["attempts"] = len(attempts)
    return info
