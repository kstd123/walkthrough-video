#!/usr/bin/env python3
"""render.py — turn a raw capture (raw.webm + timeline.json) into a finished,
templated demo video: background, device frame, camera zooms on interactions,
synthetic cursor with click ripples, captions, intro / scene / outro cards,
optional beat-synced pacing and a procedural soundtrack.

Usage:
  render.py --capture out/capture --template gradient-launch --aspect 16:9 --out demo.mp4 [--gif] [--music] [--beat-sync]
"""
import argparse, json, math, os, re, subprocess, sys, wave
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import polish
import trim as smart_trim  # P0 smart trim
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from privacy_blur import PrivacyBlur  # noqa: E402
from anim_export import export_anim, parse_size  # noqa: E402
from i18n import Translator, norm_lang  # noqa: E402

ASPECTS = {"16:9": (1920, 1080), "1:1": (1080, 1080), "9:16": (1080, 1920), "4:5": (1080, 1350)}

# ---------------------------------------------------------------- utils
def hex_rgb(h):
    h = h.lstrip("#")
    if len(h) == 3: h = "".join(c * 2 for c in h)
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))

def clamp(v, a, b): return max(a, min(b, v))
def lerp(a, b, t): return a + (b - a) * t
def ease_in_out(t):
    t = clamp(t, 0, 1)
    return 4 * t ** 3 if t < 0.5 else 1 - (-2 * t + 2) ** 3 / 2
def ease_out(t):
    t = clamp(t, 0, 1)
    return 1 - (1 - t) ** 3
def smooth(t):
    t = clamp(t, 0, 1)
    return t * t * (3 - 2 * t)

_font_cache = {}
def font(path, size, weight=None):
    key = (path, int(size), weight)
    if key in _font_cache: return _font_cache[key]
    f = ImageFont.truetype(path, int(size))
    if weight:
        try:
            axes = f.get_variation_axes()
            vals = []
            for ax in axes:
                name = ax.get("name", b"")
                name = name.decode() if isinstance(name, bytes) else str(name)
                vals.append(weight if "weight" in name.lower() else ax.get("default"))
            f.set_variation_by_axes(vals)
        except Exception:
            pass
    _font_cache[key] = f
    return f

def has_cjk(s): return any(ord(c) > 0x2E80 for c in s)

class Typo:
    def __init__(self, tpl):
        self.f = tpl["font"]
    def get(self, text, size, weight=None, body=False):
        if has_cjk(text): return font(self.f["cjk"], size)
        return font(self.f["body"] if body else self.f["display"], size, weight or self.f.get("displayWeight"))

def text_size(draw, text, fnt):
    l, t, r, b = draw.textbbox((0, 0), text, font=fnt)
    return r - l, b - t, l, t

def wrap_text(draw, text, fnt, max_w):
    if has_cjk(text) and " " not in text:
        lines, cur = [], ""
        for ch in text:
            if text_size(draw, cur + ch, fnt)[0] > max_w and cur:
                lines.append(cur); cur = ch
            else: cur += ch
        if cur: lines.append(cur)
        return lines
    words, lines, cur = text.split(), [], ""
    for w in words:
        trial = (cur + " " + w).strip()
        if text_size(draw, trial, fnt)[0] > max_w and cur:
            lines.append(cur); cur = w
        else: cur = trial
    if cur: lines.append(cur)
    return lines or [""]

def draw_centered_lines(img, lines, fnt, cy, color, alpha=1.0, line_gap=1.18, cx=None, align="center", left=None):
    if alpha <= 0: return
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    heights = [text_size(d, ln, fnt)[1] for ln in lines]
    lh = max(heights + [fnt.size]) * line_gap
    total = lh * len(lines)
    y = cy - total / 2
    for ln in lines:
        w, h, ox, oy = text_size(d, ln, fnt)
        x = (cx if cx is not None else img.size[0] / 2) - w / 2 - ox if align == "center" else left - ox
        d.text((x, y + (lh - h) / 2 - oy), ln, font=fnt, fill=hex_rgb(color) + (int(255 * alpha),))
        y += lh
    img.alpha_composite(layer)

# ---------------------------------------------------------------- backgrounds
def make_background(tpl, W, H, t=0.0):
    bg = tpl["background"]
    kind = bg.get("type", "solid")
    if kind == "solid":
        return Image.new("RGB", (W, H), hex_rgb(bg["color"]))
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    xx /= W; yy /= H
    if kind == "linear":
        a = math.radians(bg.get("angle", 160))
        g = xx * math.cos(a) + yy * math.sin(a)
        g = (g - g.min()) / (g.max() - g.min() + 1e-6)
        cols = [np.array(hex_rgb(c), np.float32) for c in bg["colors"]]
        seg = g * (len(cols) - 1)
        out = np.zeros((H, W, 3), np.float32)
        for i in range(len(cols) - 1):
            m = (seg >= i) & (seg <= i + 1 + 1e-6)
            f = (seg - i)[..., None]
            out[m] = (cols[i] * (1 - f) + cols[i + 1] * f)[m]
        return Image.fromarray(out.clip(0, 255).astype(np.uint8))
    if kind in ("mesh", "blobs"):
        # smooth gradients: compute at low resolution and upscale (much faster, same look)
        f = 6
        small = _mesh_small(bg, kind, max(2, W // f), max(2, H // f), t)
        return small.resize((W, H), Image.BICUBIC)
    if kind == "grid":
        img = Image.new("RGB", (W, H), hex_rgb(bg["color"]))
        glow = np.array(hex_rgb(bg.get("glow", "#3333ff")), np.float32)
        base = np.array(hex_rgb(bg["color"]), np.float32)
        d2 = ((xx - 0.5) * 1.2) ** 2 + ((yy + 0.15)) ** 2
        wgt = np.exp(-d2 / 0.25)[..., None] * 0.28
        arr = base * (1 - wgt) + glow * wgt
        img = Image.fromarray(arr.clip(0, 255).astype(np.uint8))
        d = ImageDraw.Draw(img)
        step = int(W / 24)
        gc = hex_rgb(bg.get("grid", "#16161c"))
        for x in range(0, W, step): d.line([(x, 0), (x, H)], fill=gc, width=1)
        for y in range(0, H, step): d.line([(0, y), (W, y)], fill=gc, width=1)
        return img
    if kind == "paper":
        base = np.array(hex_rgb(bg["base"]), np.float32)
        tint = np.array(hex_rgb(bg.get("tint", bg["base"])), np.float32)
        d2 = ((xx - 0.5)) ** 2 + ((yy - 0.5)) ** 2
        wgt = (d2 / d2.max())[..., None]
        arr = base * (1 - wgt * 0.8) + tint * wgt * 0.8
        rng = np.random.default_rng(7)
        arr += rng.normal(0, 2.2, (H, W, 1))
        return Image.fromarray(arr.clip(0, 255).astype(np.uint8))
    return Image.new("RGB", (W, H), (0, 0, 0))

# ---------------------------------------------------------------- frames / chrome

def _mesh_small(bg, kind, W, H, t):
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    xx /= W; yy /= H
    if True:
        base = np.array(hex_rgb(bg.get("base", "#ffffff")), np.float32)
        out = np.ones((H, W, 3), np.float32) * base
        spots = [(0.15, 0.2), (0.85, 0.15), (0.8, 0.85), (0.2, 0.9), (0.5, 0.5)]
        drift = 0.04 if bg.get("animate") else 0.0
        for i, c in enumerate(bg["colors"]):
            sx, sy = spots[i % len(spots)]
            sx += drift * math.sin(t * 0.35 + i * 1.7)
            sy += drift * math.cos(t * 0.3 + i * 1.1)
            r = 0.55 if kind == "mesh" else 0.42
            d2 = ((xx - sx) * (W / max(W, H))) ** 2 + ((yy - sy) * (H / max(W, H))) ** 2
            wgt = np.exp(-d2 / (2 * r * r))[..., None]
            col = np.array(hex_rgb(c), np.float32)
            strength = 0.95 if kind == "mesh" else 0.85
            out = out * (1 - wgt * strength) + col * wgt * strength
        img = Image.fromarray(out.clip(0, 255).astype(np.uint8))
        return img.filter(ImageFilter.GaussianBlur(radius=max(W, H) / 60))
def rounded_mask(w, h, r):
    m = Image.new("L", (w, h), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, w - 1, h - 1], radius=r, fill=255)
    return m

def shadow_layer(W, H, box, r, strength):
    if strength <= 0: return None
    x, y, w, h = box
    sh = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(sh)
    off = int(h * 0.035)
    d.rounded_rectangle([x, y + off, x + w, y + h + off], radius=r, fill=(0, 0, 0, int(255 * strength)))
    return sh.filter(ImageFilter.GaussianBlur(radius=max(12, h * 0.035)))

# ---------------------------------------------------------------- cursor
def cursor_sprite(scale, style="mac"):
    s = 2  # supersample
    w, h = int(22 * scale * s), int(32 * scale * s)
    img = Image.new("RGBA", (w + 8 * s, h + 8 * s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pts = [(0, 0), (0, 24), (6, 18.5), (10, 28), (14, 26.3), (10.2, 17), (18, 17)]
    pts = [(x * scale * s + 3 * s, y * scale * s + 3 * s) for x, y in pts]
    shadow = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(shadow).polygon([(x + 1.5 * s, y + 2 * s) for x, y in pts], fill=(0, 0, 0, 110))
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=1.6 * s))
    img.alpha_composite(shadow)
    d.polygon(pts, fill=(17, 17, 17, 255), outline=(255, 255, 255, 255), width=max(1, int(1.6 * scale * s)))
    return img.resize((img.width // s, img.height // s), Image.LANCZOS), (3 * scale, 3 * scale)

# ---------------------------------------------------------------- timeline analysis
def build_camera(tl, tpl, src_w, src_h):
    """Camera keyframes [(t, scale, cx, cy)] in source pixels.

    Rules:
    - zoom toward the interaction target, but keep the target's *context* in frame:
      clicks often open dialogs near the centre, so the centre is pulled toward a
      context box (explicit `context` selector, the open dialog, or the page centre).
    - stay zoomed and pan when the next interaction follows soon; otherwise release.
    """
    z = tpl["zoom"]
    ev = tl["events"]
    focuses = [e for e in ev if e["type"] == "focus"]
    keys = [(0.0, 1.0, src_w / 2, src_h / 2)]
    base = z["scale"]
    pull = z.get("contextPull", 0.6)

    def target_for(f):
        box = f["box"]
        bw, bh = box["w"], box["h"]
        tx, ty = box["x"] + bw / 2, box["y"] + bh / 2
        s = base
        if isinstance(f.get("zoom"), (int, float)) and not isinstance(f.get("zoom"), bool):
            s = float(f["zoom"])
        ctx = f.get("context")
        if ctx:
            # fit target + context together
            x0 = min(box["x"], ctx["x"]); y0 = min(box["y"], ctx["y"])
            x1 = max(box["x"] + bw, ctx["x"] + ctx["w"]); y1 = max(box["y"] + bh, ctx["y"] + ctx["h"])
            cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
            fit = min(src_w / ((x1 - x0) * 1.25), src_h / ((y1 - y0) * 1.35))
            s = clamp(min(s, fit), 1.0, z["maxScale"])
        else:
            cx = lerp(tx, src_w / 2, pull)
            cy = lerp(ty, src_h / 2, pull * 0.6)
        s = clamp(s, 1.0, z["maxScale"])
        # edge-aware zoom: an interaction near the left/right edge (nav, search) usually
        # changes content elsewhere on the page, so zoom less to keep that content visible.
        manual = isinstance(f.get("zoom"), (int, float)) and not isinstance(f.get("zoom"), bool)
        if not ctx and not manual and ty < src_h * 0.12:
            # top bars (nav, search, toolbars) act on content elsewhere: gentle, centred zoom
            s = min(s, z.get("topBarScale", 1.18))
            cx, cy = src_w / 2, max(src_h / s / 2, ty + src_h * 0.25)
        elif not ctx and not manual:
            edge = abs(tx - src_w / 2) / (src_w / 2)  # 0 centre .. 1 edge
            s = max(1.2, s - z.get("edgeEase", 0.3) * max(0.0, edge - 0.35) / 0.65)
        # keep the target inside the view with margin
        for _ in range(20):
            vw, vh = src_w / s, src_h / s
            mx, my = vw * 0.12, vh * 0.12
            ok = (tx - bw / 2 - mx * 0.3 >= cx - vw / 2) and (tx + bw / 2 + mx * 0.3 <= cx + vw / 2) and \
                 (ty - bh / 2 >= cy - vh / 2) and (ty + bh / 2 <= cy + vh / 2)
            if ok or s <= 1.05: break
            # first try moving the centre toward the target, then reduce zoom
            ncx = clamp(cx, tx + bw / 2 + mx - vw / 2, tx - bw / 2 - mx + vw / 2) if vw > bw + 2 * mx else tx
            ncy = clamp(cy, ty + bh / 2 + my - vh / 2, ty - bh / 2 - my + vh / 2) if vh > bh + 2 * my else ty
            if abs(ncx - cx) > 0.5 or abs(ncy - cy) > 0.5:
                cx, cy = ncx, ncy
            else:
                s = max(1.0, s - 0.05)
        vw, vh = src_w / s, src_h / s
        cx = clamp(cx, vw / 2, src_w - vw / 2)
        cy = clamp(cy, vh / 2, src_h - vh / 2)
        return s, cx, cy

    zoomouts = [e["t"] for e in ev if e["type"] == "zoomout"]
    scenes = [e["t"] for e in ev if e["type"] == "scene"]
    cuts = [e["t"] for e in ev if e["type"] == "cut"]
    end = tl.get("duration", ev[-1]["t"])
    for i, f in enumerate(focuses):
        if f.get("zoom") is False: continue
        s, cx, cy = target_for(f)
        keys.append((max(0, f["t"] - 0.1), s, cx, cy))
        nxt = focuses[i + 1]["t"] if i + 1 < len(focuses) else end + 10
        rel = f["t"] + z["release"]
        for zo in zoomouts + scenes + cuts:
            if f["t"] < zo < nxt: rel = min(rel, zo)
        if nxt - f["t"] < z["release"] + 1.2 and i + 1 < len(focuses):
            continue
        if rel < nxt:
            keys.append((rel, s, cx, cy))
            keys.append((rel + 0.8, 1.0, src_w / 2, src_h / 2))
    keys.append((end + 0.2, 1.0, src_w / 2, src_h / 2)) if keys[-1][1] != 1.0 else None
    keys.sort(key=lambda k: k[0])
    if z.get("edgeGuard"):
        ext = content_extent_of_video(tl.get("_raw"), src_w, src_h, tl.get("duration", 0))
        keys = polish.guard_edges(keys, src_w, src_h, [f for f in focuses if f.get("zoom") is not False],
                                  extent=ext, slack=z.get("edgeGuardSlack", 0.3))
    return keys

def eval_camera(keys, t, ease_dur):
    """Camera state at time t: each key starts an eased transition of ease_dur."""
    s, cx, cy = keys[0][1:]
    for k in keys[1:]:
        if t <= k[0]:
            break
        p = ease_in_out((t - k[0]) / max(ease_dur, 1e-3))
        s, cx, cy = lerp(s, k[1], p), lerp(cx, k[2], p), lerp(cy, k[3], p)
        if p < 1:
            break
    return s, cx, cy

def fr_glass(tpl):
    return bool((tpl.get("frame") or {}).get("glass"))

def content_extent_of_video(raw, src_w, src_h, dur, samples=6):
    if not raw or not os.path.exists(raw): return None
    frames = []
    for i in range(samples):
        t = max(0.0, dur * (i + 0.5) / samples)
        try:
            buf = subprocess.check_output(["ffmpeg", "-v", "error", "-ss", f"{t:.2f}", "-i", raw, "-frames:v", "1",
                                           "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])
            if len(buf) >= src_w * src_h * 3:
                frames.append(np.frombuffer(buf[: src_w * src_h * 3], np.uint8).reshape(src_h, src_w, 3))
        except Exception:
            pass
    return polish.content_extent(frames)

def make_camera_eval(keys, ease_dur, mode="ease", zeta=0.8):
    if mode == "spring":
        track = polish.SpringTrack(keys, settle=ease_dur * 1.9, zeta=zeta)
        return lambda t: track.at(t)
    return lambda t: eval_camera(keys, t, ease_dur)

def cursor_at(track, t):
    if not track: return None
    if t <= track[0][0]: return track[0][1], track[0][2]
    lo, hi = 0, len(track) - 1
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if track[mid][0] <= t: lo = mid
        else: hi = mid - 1
    if lo >= len(track) - 1: return track[-1][1], track[-1][2]
    a, b = track[lo], track[lo + 1]
    if b[0] - a[0] <= 1e-6: return b[1], b[2]
    p = (t - a[0]) / (b[0] - a[0])
    return lerp(a[1], b[1], p), lerp(a[2], b[2], p)

# ---------------------------------------------------------------- pacing / time map
def build_time_map(tl, intro, outro, scene_dur, fps, beat=None, beat_sync=False):
    """Map output time -> ('intro'|'scene'|'content'|'outro', local).
    Returns segments list and helper functions. Content may be padded (freeze) for beat sync."""
    ev = tl["events"]
    dur = tl.get("duration", ev[-1]["t"])
    scenes = [e for e in ev if e["type"] == "scene"]
    # content pieces: list of (src_start, src_end, pads) where pads = [(src_time, freeze_dur)]
    pieces = []
    cuts = [0.0] + [s["t"] for s in scenes] + [dur]
    for i in range(len(cuts) - 1):
        pieces.append({"src0": cuts[i], "src1": cuts[i + 1], "scene": scenes[i - 1] if i > 0 else None, "pads": []})
    segs = []
    t = 0.0
    if intro > 0:
        segs.append({"kind": "intro", "t0": t, "t1": t + intro}); t += intro
    for p in pieces:
        if p["scene"] is not None:
            segs.append({"kind": "scene", "t0": t, "t1": t + scene_dur, "scene": p["scene"]}); t += scene_dur
        p["out0"] = t
        length = p["src1"] - p["src0"]
        segs.append({"kind": "content", "t0": t, "t1": t + length, "piece": p}); t += length
    if outro > 0:
        segs.append({"kind": "outro", "t0": t, "t1": t + outro}); t += outro
    return segs, t

def output_time_of_src(segs, src_t):
    if smart_trim.has_speeds(segs):  # P0: speed spans from smart trim
        r = smart_trim.output_time_of_src(segs, src_t, _output_time_of_src_legacy)
    else:
        r = _output_time_of_src_legacy(segs, src_t)
    if r is None:  # P1: scene-card narration anchor at the card start
        for s in segs:
            if s["kind"] == "scene" and abs(s["scene"]["t"] - src_t) < 1e-6:
                return s["t0"]
    return r

def _output_time_of_src_legacy(segs, src_t):
    for s in segs:
        if s["kind"] == "content":
            p = s["piece"]
            if p["src0"] - 1e-6 <= src_t <= p["src1"] + 1e-6:
                extra = sum(d for (pt, d) in p["pads"] if pt <= src_t)
                return s["t0"] + (src_t - p["src0"]) + extra
    for s in segs:  # scene-card narration: anchor at the card start
        if s["kind"] == "scene" and abs(s["scene"]["t"] - src_t) < 1e-6:
            return s["t0"]
    return None

def recompute_segments(segs):
    """Lay segments out again from their base lengths: content = source span (minus P0
    speed-ups) + freeze pads; cards = their own duration + narration holds."""
    t = 0.0
    for s in segs:
        if s["kind"] == "content":
            length = smart_trim.piece_out_length(s["piece"])
        else:
            length = s.setdefault("base", s["t1"] - s["t0"]) + s.get("hold", 0.0)
        s["t0"], s["t1"] = t, t + length
        t += length
    return t

def hold_before_src(segs, src_t, amount):
    """Freeze the picture just before source time src_t (end of the previous step)
    for 'amount' seconds, so a voice-over line can finish. Pads inside content,
    extends scene cards."""
    if amount <= 0: return
    target = None
    for s in segs:
        if s["kind"] == "content":
            p = s["piece"]
            if p["src0"] - 1e-6 <= src_t <= p["src1"] + 1e-6:
                target = s; break
        elif s["kind"] == "scene" and abs(s["scene"]["t"] - src_t) < 1e-6:
            # hold at the end of the content before this card
            i = segs.index(s)
            prev = [q for q in segs[:i] if q["kind"] == "content"]
            if prev:
                pp = prev[-1]["piece"]; pp["pads"].append((pp["src1"], amount))
            else:
                s["hold"] = s.get("hold", 0.0) + amount
            return
    if target is None:
        cont = [q for q in segs if q["kind"] == "content"]
        if cont:
            pp = cont[-1]["piece"]; pp["pads"].append((pp["src1"], amount))
        return
    target["piece"]["pads"].append((max(target["piece"]["src0"], src_t - 0.05), amount))

def apply_beat_sync(segs, tl, beat, max_pad=0.45):
    """Freeze briefly before each click so the click lands on a beat."""
    clicks = [e["t"] for e in tl["events"] if e["type"] == "click"]
    added_total = 0
    for c in clicks:
        ot = output_time_of_src(segs, c)
        if ot is None: continue
        target = math.ceil((ot - 1e-3) / beat) * beat
        pad = target - ot
        if pad < 0.02 or pad > max_pad: continue
        for s in segs:
            if s["kind"] == "content" and s["piece"]["src0"] <= c <= s["piece"]["src1"]:
                # freeze just before the click (cursor already arrived)
                s["piece"]["pads"].append((max(s["piece"]["src0"], c - 0.12), pad))
                break
    # recompute segment boundaries with pads
    t = 0.0
    for s in segs:
        length = s["t1"] - s["t0"]
        if s["kind"] == "content":
            length += sum(d for _, d in s["piece"]["pads"])
        s["t0"], s["t1"] = t, t + length
        t += length
    return t

def src_time_at(seg, out_t):
    if seg.get("piece") and seg["piece"].get("speeds"):  # P0: speed spans from smart trim
        return smart_trim.src_time_at(seg, out_t, _src_time_at_legacy)
    return _src_time_at_legacy(seg, out_t)

def _src_time_at_legacy(seg, out_t):
    p = seg["piece"]
    local = out_t - seg["t0"]
    src = p["src0"]
    for pt, d in sorted(p["pads"]):
        rel = pt - p["src0"]
        # pads shift
        pass
    # walk
    consumed_src = 0.0
    remaining = local
    cur = p["src0"]
    for pt, d in sorted(p["pads"]):
        span = pt - cur
        if remaining <= span: return cur + remaining
        remaining -= span
        if remaining <= d: return pt  # frozen
        remaining -= d
        cur = pt
    return min(p["src1"], cur + remaining)

# ---------------------------------------------------------------- audio
def synth_audio(path, total, clicks, bpm=120, style="soft", sr=44100):
    n = int(total * sr) + sr // 2
    mix = np.zeros(n, np.float32)
    rng = np.random.default_rng(3)
    beat = 60.0 / bpm
    def add(sig, at, gain=1.0):
        i = int(at * sr)
        if i >= n: return
        j = min(n, i + len(sig))
        mix[i:j] += sig[: j - i] * gain
    def env(length, a=0.005, d=0.3):
        t = np.arange(int(length * sr)) / sr
        return np.minimum(1, t / a) * np.exp(-t / d)
    # chords: I - V - vi - IV in a pleasant key, soft pads + plucks
    prog = {
        "soft": [[220.0, 261.63, 329.63], [196.0, 246.94, 293.66], [174.61, 220.0, 261.63], [196.0, 246.94, 329.63]],
        "bright": [[261.63, 329.63, 392.0], [220.0, 261.63, 329.63], [174.61, 220.0, 261.63], [196.0, 246.94, 392.0]],
        "dark": [[110.0, 164.81, 220.0], [87.31, 130.81, 174.61], [98.0, 146.83, 196.0], [82.41, 123.47, 164.81]],
    }[style]
    bar = beat * 4
    k = 0
    tt = 0.0
    while tt < total:
        chord = prog[k % 4]
        length = min(bar, total - tt) + 0.4
        t = np.arange(int(length * sr)) / sr
        pad = sum(np.sin(2 * np.pi * f * t) + 0.3 * np.sin(2 * np.pi * f * 2 * t + 0.5) for f in chord) / len(chord)
        e = np.minimum(1, t / 0.25) * np.minimum(1, (length - t) / 0.5).clip(0, 1)
        add(pad * e, tt, 0.16)
        # pluck arpeggio on 8th notes
        for j in range(8):
            at = tt + j * beat / 2
            if at >= total: break
            f = chord[j % 3] * 2
            lt = np.arange(int(0.35 * sr)) / sr
            pl = np.sin(2 * np.pi * f * lt) * np.exp(-lt / 0.12)
            add(pl, at, 0.07 if style != "dark" else 0.05)
        # kick on beats
        for j in range(4):
            at = tt + j * beat
            if at >= total: break
            lt = np.arange(int(0.25 * sr)) / sr
            kick = np.sin(2 * np.pi * (50 + 80 * np.exp(-lt / 0.04)) * lt) * np.exp(-lt / 0.09)
            add(kick, at, 0.22)
        k += 1
        tt += bar
    # click sounds: crisp recorded mouse clicks when the key bank is present
    for c in clicks:
        sampled = polish.sampled_click(sr, rng, "mouse") if hasattr(polish, "sampled_click") else None
        if sampled is not None:
            add(sampled, c, 0.46)
        else:
            lt = np.arange(int(0.06 * sr)) / sr
            click = (np.sin(2 * np.pi * 1800 * lt) * 0.6 + rng.normal(0, 0.3, len(lt))) * np.exp(-lt / 0.012)
            add(click, c, 0.35)
    # fades
    fi = int(0.4 * sr); fo = int(1.2 * sr)
    mix[:fi] *= np.linspace(0, 1, fi)
    end = int(total * sr)
    mix[max(0, end - fo):end] *= np.linspace(1, 0, min(fo, end))
    mix = mix[:end]
    peak = np.max(np.abs(mix)) or 1
    mix = mix / peak * 0.7
    pcm = (mix * 32767).astype(np.int16)
    stereo = np.repeat(pcm[:, None], 2, axis=1)
    with wave.open(path, "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(sr)
        w.writeframes(stereo.tobytes())

# ---------------------------------------------------------------- P3: brand kit + editable timeline
import copy

def _resolve_font(spec, base_dir):
    """A font can be a file path (relative to the brand kit) or an installed family name."""
    if not spec: return None
    cand = spec if os.path.isabs(spec) else os.path.join(base_dir, spec)
    if os.path.exists(cand): return cand
    if os.path.exists(spec): return spec
    try:
        out = subprocess.check_output(["fc-match", "-f", "%{file}\t%{family}", spec], text=True).strip()
        f, fam = (out.split("\t") + [""])[:2]
        if f and os.path.exists(f):
            if spec.lower() not in fam.lower():
                print(f"[brand] font '{spec}' not installed; using {f}", file=sys.stderr)
            return f
    except Exception:
        pass
    print(f"[brand] font '{spec}' not found; keeping template font", file=sys.stderr)
    return None

def load_brand(path):
    brand = json.load(open(path))
    brand["_dir"] = os.path.dirname(os.path.abspath(path))
    logo = brand.get("logo")
    if isinstance(logo, str): logo = {"path": logo}
    if logo and logo.get("path"):
        lp = logo["path"] if os.path.isabs(logo["path"]) else os.path.join(brand["_dir"], logo["path"])
        if os.path.exists(lp):
            logo = dict(logo); logo["_img"] = Image.open(lp).convert("RGBA")
        else:
            print("[brand] logo not found: " + lp, file=sys.stderr); logo = None
    brand["_logo"] = logo
    return brand

def apply_brand_to_template(tpl, brand):
    tpl = copy.deepcopy(tpl)
    primary = brand.get("primaryColor") or brand.get("primary")
    if primary:
        tpl["colors"]["accent"] = primary
        if brand.get("tintBackground", True):
            bg = tpl["background"]
            if bg.get("type") in ("mesh", "blobs") and bg.get("colors"):
                bg["colors"] = [primary] + list(bg["colors"][1:])
            elif bg.get("type") == "grid":
                bg["glow"] = primary
        if brand.get("tintRipple", False):
            tpl["cursor"]["rippleColor"] = primary
        if tpl.get("highlight"):
            tpl["highlight"]["color"] = primary
    f = brand.get("font")
    if isinstance(f, str): f = {"display": f, "body": f}
    if isinstance(f, dict):
        for k in ("display", "body", "cjk"):
            fp = _resolve_font(f.get(k), brand["_dir"])
            if fp: tpl["font"][k] = fp
        if "displayWeight" in f: tpl["font"]["displayWeight"] = f["displayWeight"]
    for k in ("background", "colors"):
        if isinstance(brand.get(k), dict):
            if k == "background": tpl["background"] = brand[k]
            else: tpl["colors"].update(brand[k])
    for card in ("intro", "outro", "scene"):
        c = brand.get(card)
        if isinstance(c, dict):
            for k in ("duration", "style"):
                if k in c: tpl[card][k] = c[k]
    return tpl

def apply_edit_timeline(tl, edit):
    """Overlay an editable timeline.edit.json on the recorded log (in memory only)."""
    tl = copy.deepcopy(tl)
    ev = tl["events"]
    steps = {s["i"]: s for s in tl.get("steps", [])}
    warnings = []

    ordered = sorted(tl.get("steps", []), key=lambda s: s["t"])
    nxt = {}
    for k, s0 in enumerate(ordered):
        nxt[s0["i"]] = ordered[k + 1]["t"] if k + 1 < len(ordered) else float("inf")

    def in_step(e, st):
        # zero-length steps (caption, scene) share a start time with the next step: the
        # first step starting at the event time owns it, otherwise the last step started before it.
        same = [s0 for s0 in ordered if abs(s0["t"] - e["t"]) <= 0.0015]
        if same:
            owner = same[0]
            if e["type"] == "zoomout":  # zoomOut is pushed at the end of its step
                k = ordered.index(owner)
                if k > 0: owner = ordered[k - 1]
        else:
            before = [s0 for s0 in ordered if s0["t"] <= e["t"]]
            owner = before[-1] if before else (ordered[0] if ordered else None)
        return owner is not None and owner["i"] == st["i"]

    meta = tl.setdefault("meta", {})
    cards = edit.get("cards") or {}
    if cards.get("title") is not None: meta["title"] = cards["title"]
    if cards.get("tagline") is not None: meta["tagline"] = cards["tagline"]
    if isinstance(cards.get("outro"), dict):
        o = dict(meta.get("outro") or {})
        for k in ("headline", "cta"):
            if cards["outro"].get(k) is not None: o[k] = cards["outro"][k]
        meta["outro"] = o

    for es in edit.get("steps", []):
        idx = es.get("step", es.get("index", es.get("i")))
        st = steps.get(idx)
        if st is None:
            warnings.append(f"step {idx} is not in the capture"); continue
        if es.get("action") and st.get("action") and es["action"] != st["action"]:
            warnings.append(f"step {idx}: action '{st['action']}' -> '{es['action']}' cannot be applied without re-recording (run rerun)")
        if "caption" in es:
            caps = [e for e in ev if e["type"] == "caption" and in_step(e, st)]
            new = es["caption"]
            if new in (None, ""):
                for c in caps: ev.remove(c)
            elif caps:
                caps[0]["text"] = str(new)
                for c in caps[1:]: ev.remove(c)
            else:
                ev.append({"t": st["t"], "type": "caption", "text": str(new)})
        if "zoom" in es:
            z = es["zoom"]
            foc = [e for e in ev if e["type"] == "focus" and in_step(e, st)]
            if not foc and z not in ("auto", None):
                warnings.append(f"step {idx}: no camera focus recorded for this step; zoom ignored")
            for f in foc:
                if z in ("auto", None): f.pop("zoom", None)
                elif z is False or (isinstance(z, str) and z.lower() in ("off", "none", "false")): f["zoom"] = False
                else: f["zoom"] = float(z)
        if "zoomOut" in es:
            zo = [e for e in ev if e["type"] == "zoomout" and in_step(e, st)]
            if es["zoomOut"] and not zo:
                ev.append({"t": round(st.get("end", st["t"]), 3), "type": "zoomout"})
            if not es["zoomOut"]:
                for e in zo: ev.remove(e)
        if "title" in es or "subtitle" in es:
            sc = [e for e in ev if e["type"] == "scene" and in_step(e, st)]
            for e in sc:
                if es.get("title") is not None: e["title"] = es["title"]
                if es.get("subtitle") is not None: e["subtitle"] = es["subtitle"]
    ev.sort(key=lambda e: e["t"])  # stable: keeps recorded order for equal times
    cam = {k: v for k, v in (edit.get("camera") or {}).items() if isinstance(v, (int, float)) and not isinstance(v, bool)}
    return tl, cam, warnings

def _paste_logo(img, logo, cx, cy_bottom, height):
    im = logo["_img"]
    h = max(8, int(height)); w = max(1, int(im.width * h / im.height))
    im = im.resize((w, h), Image.LANCZOS)
    op = logo.get("opacity", 1.0)
    if op < 1:
        a = im.getchannel("A").point(lambda v: int(v * op)); im.putalpha(a)
    img.alpha_composite(im, (int(cx - w / 2), int(cy_bottom - h)))
    return w, h

# ---------------------------------------------------------------- main render
def probe(path):
    out = subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                                   "stream=width,height,avg_frame_rate:format=duration", "-of", "json", path])
    j = json.loads(out)
    s = j["streams"][0]
    num, den = s["avg_frame_rate"].split("/")
    return int(s["width"]), int(s["height"]), float(num) / float(den or 1), float(j["format"]["duration"])

class FrameReader:
    def __init__(self, path, w, h):
        self.w, self.h = w, h
        self.p = subprocess.Popen(["ffmpeg", "-v", "error", "-i", path, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE, bufsize=w * h * 3 * 2)
        self.idx = -1
        self.cur = None
    def get(self, i):
        if i <= self.idx and self.cur is not None: return self.cur
        while self.idx < i:
            buf = self.p.stdout.read(self.w * self.h * 3)
            if len(buf) < self.w * self.h * 3:
                break
            self.cur = np.frombuffer(buf, np.uint8).reshape(self.h, self.w, 3)
            self.idx += 1
        return self.cur
    def close(self):
        try: self.p.stdout.close(); self.p.kill()
        except Exception: pass

LANG_VOICES = {
    "edge-tts": {"en": "en-US-JennyNeural", "zh": "zh-CN-XiaoxiaoNeural", "ja": "ja-JP-NanamiNeural", "es": "es-ES-ElviraNeural"},
    "espeak-ng": {"en": "en-us", "zh": "zh", "ja": "ja", "es": "es"},
}

def render(args):
    cap = args.capture
    tl = json.load(open(os.path.join(cap, "timeline.json")))
    cam_override = {}
    if args.edit_timeline:
        edit = json.load(open(args.edit_timeline))
        tl, cam_override, warns = apply_edit_timeline(tl, edit)
        for w in warns: print("[timeline] " + w, file=sys.stderr)
    tpl_path = args.template if os.path.exists(args.template) else os.path.join(ROOT, "templates", args.template + ".json")
    tpl = json.load(open(tpl_path))
    brand = load_brand(args.brand) if args.brand else None
    if brand: tpl = apply_brand_to_template(tpl, brand)
    if cam_override: tpl = copy.deepcopy(tpl); tpl["zoom"].update(cam_override)
    aspect = args.aspect or tpl.get("defaultAspect", "16:9")
    W, H = ASPECTS[aspect]
    fps = args.fps
    raw = os.path.join(cap, "raw.webm")
    src_w, src_h, src_fps, raw_dur = probe(raw)
    typo = Typo(tpl)
    colors = tpl["colors"]
    meta = tl.get("meta", {})

    # ---- P1 polish switches (CLI flag wins over template key; defaults keep the original look)
    def pick(flag, key, default):
        v = getattr(args, flag, None)
        if v is not None: return v
        return tpl.get(key, default)
    zoom_ease = pick("zoom_ease", "zoomEase", "ease")
    spring_zeta = float(getattr(args, "spring_damping", None) or tpl.get("zoom", {}).get("springDamping", 0.8))
    edge_guard = pick("edge_guard", "edgeGuard", False)
    if edge_guard: tpl["zoom"]["edgeGuard"] = True
    spotlight_on = bool(pick("spotlight", "spotlight", False))
    glass_on = bool(pick("glass", "glass", False)) or fr_glass(tpl)
    kw_on = bool(pick("keyword_captions", "keywordCaptions", False))
    sfx_on = bool(getattr(args, "sfx", False))
    voice_on = bool(getattr(args, "voice", False))
    title = args.title or meta.get("title") or "Product demo"
    tagline = args.tagline or meta.get("tagline") or ""
    outro_meta = dict(meta.get("outro") or {})
    if brand:
        bi, bo = brand.get("intro"), brand.get("outro")
        if isinstance(bi, dict):
            if bi.get("headline") is not None and not args.title: title = bi["headline"]
            if bi.get("tagline") is not None and not args.tagline: tagline = bi["tagline"]
        if isinstance(bo, dict):
            outro_meta = dict(outro_meta)
            if bo.get("headline") is not None: outro_meta["headline"] = bo["headline"]
            if bo.get("cta") is not None: outro_meta["cta"] = bo["cta"]

    # P2 multilingual: translate captions, scene cards, title/tagline/outro in memory
    # (the capture on disk is never modified, so other languages need no re-recording).
    lang = norm_lang(args.lang) if args.lang else None
    translator = None
    i18n_segments = []
    if lang:
        translator = Translator(lang, args.source_lang or meta.get("lang") or "en", args.translations, meta.get("i18n"))
        texts = [title, tagline, outro_meta.get("headline"), outro_meta.get("cta")]
        for e in tl["events"]:
            if e["type"] == "caption": texts.append(e.get("text"))
            if e["type"] == "scene": texts += [e.get("title"), e.get("subtitle")]
        translator.translate_all([t for t in texts if t])
        title = translator.translate(title)
        tagline = translator.translate(tagline) if tagline else tagline
        for k in ("headline",):
            if outro_meta.get(k): outro_meta[k] = translator.translate(outro_meta[k])
        if outro_meta.get("cta") and not re.search(r"\.[a-z]{2,}|/", outro_meta["cta"]):
            outro_meta["cta"] = translator.translate(outro_meta["cta"])
        for e in tl["events"]:
            if e["type"] == "caption" and e.get("text"):
                i18n_segments.append({"t": e["t"], "kind": "caption", "source": e["text"]})
                e["text"] = translator.translate(e["text"])
                i18n_segments[-1]["text"] = e["text"]
            if e["type"] == "scene":
                i18n_segments.append({"t": e["t"], "kind": "scene", "source": e.get("title", ""), "sourceSubtitle": e.get("subtitle", "")})
                e["title"] = translator.translate(e.get("title", ""))
                e["subtitle"] = translator.translate(e.get("subtitle", "")) if e.get("subtitle") else e.get("subtitle", "")
                i18n_segments[-1]["text"] = e["title"]; i18n_segments[-1]["subtitle"] = e["subtitle"]

    intro = 0 if args.no_cards else tpl["intro"]["duration"]
    outro = 0 if args.no_cards else tpl["outro"]["duration"]
    if brand and not args.no_cards:
        if isinstance(brand.get("intro"), dict) and brand["intro"].get("enabled") is False: intro = 0
        if isinstance(brand.get("outro"), dict) and brand["outro"].get("enabled") is False: outro = 0
    scene_dur = tpl["scene"]["duration"]
    bpm = args.bpm
    beat = 60.0 / bpm
    if args.beat_sync:
        # snap card durations to whole beats
        q = lambda d: max(beat, round(d / beat) * beat)
        intro, outro, scene_dur = (q(intro) if intro else 0), (q(outro) if outro else 0), q(scene_dur)
    segs, total = build_time_map(tl, intro, outro, scene_dur, fps, beat)
    # --- P0 smart trim hook: speed through idle / loading / network waits ---
    trim_info = None
    if not getattr(args, "no_trim", False) and not (tl.get("meta") or {}).get("trim") is False:
        try:
            plan = smart_trim.analyze(cap, tl)
            total = smart_trim.apply_trim(segs, plan)
            plan["enabled"] = True
            trim_info = plan
            with open(os.path.join(cap, "trim.json"), "w") as fh:
                json.dump(plan, fh, indent=2, ensure_ascii=False)
            print(f"[trim] content {plan['rawDuration']:.2f}s -> {plan['trimmedContentDuration']:.2f}s "
                  f"({len(plan['spans'])} spans sped up)", file=sys.stderr)
        except Exception as e:  # never fail a render because of trim analysis
            print(f"[trim] skipped: {e}", file=sys.stderr)
    # --- end P0 smart trim hook ---
    if args.beat_sync:
        total = apply_beat_sync(segs, tl, beat)
        if smart_trim.has_speeds(segs):
            total = smart_trim.relayout(segs)

    narration = []
    tts_engine = None
    if voice_on:
        narration = polish.narration_script(tl, include_scenes=not getattr(args, "voice_no_scenes", False))
        if not narration:
            raise SystemExit("voice-over requested but the capture has no captions or scenes to narrate")
        vdir = os.path.join(os.path.dirname(os.path.abspath(args.out)), "voice")
        voice_name = getattr(args, "voice_name", None)
        if not voice_name and lang:  # P2 + P1: pick a neural voice matching --lang
            eng = polish.find_tts(getattr(args, "tts", "auto") or "auto")[0]
            voice_name = LANG_VOICES.get(eng, {}).get(lang)
            if voice_name: print(f"[voice] --lang {lang}: using {voice_name}", file=sys.stderr)
        tts_engine = polish.synthesize_lines(narration, vdir, getattr(args, "tts", "auto") or "auto",
                                             voice_name, getattr(args, "voice_rate", None))
        # anchor: scene lines start shortly after the card appears; captions at their caption time
        for l in narration:
            l["anchor_src"] = l["src_t"]
        # align: each line starts at its step; if it would run into the next line, freeze the
        # picture just before the next line's step until this line has finished (+ a short pause)
        gap = 0.35
        lead = 0.25
        for i, l in enumerate(narration):
            start = output_time_of_src(segs, l["anchor_src"])
            if start is None: continue
            if l["kind"] == "scene": start += 0.3
            else: start += 0.05
            l["start"] = start
            if i + 1 < len(narration):
                nxt = narration[i + 1]
                nstart = output_time_of_src(segs, nxt["anchor_src"])
                if nstart is None: continue
                nstart += 0.3 if nxt["kind"] == "scene" else 0.05
                need = (start + l["dur"] + gap) - nstart
                if need > 0.02:
                    hold_before_src(segs, nxt["anchor_src"], need)
                    total = recompute_segments(segs)
            else:
                # last line: make sure it finishes before the video ends (extend outro / tail)
                end_limit = total - (outro * 0.35 if outro else 0.0)
                need = (start + l["dur"] + 0.3) - end_limit
                if need > 0.02:
                    tail = [q for q in segs if q["kind"] == "outro"]
                    if tail: tail[0]["hold"] = tail[0].get("hold", 0.0) + need
                    else:
                        cont = [q for q in segs if q["kind"] == "content"][-1]["piece"]
                        cont["pads"].append((cont["src1"], need))
                    total = recompute_segments(segs)
        for l in narration:
            st = output_time_of_src(segs, l["anchor_src"])
            l["start"] = None if st is None else st + (0.3 if l["kind"] == "scene" else 0.05)

    # layout of the app window
    lay = tpl["layout"].get(aspect) or tpl["layout"]["16:9"]
    fr = tpl["frame"]
    chrome_h = 0
    glass_added_chrome = False
    win_w = int(W * lay["width"]) // 2 * 2
    screen_h = int(win_w * src_h / src_w)
    if fr.get("style") == "browser":
        chrome_h = int(win_w * 0.034)
    elif glass_on:
        # frameless templates get a slim macOS glass title bar when --glass is on
        chrome_h = int(win_w * 0.03)
        glass_added_chrome = True
    win_h = screen_h + chrome_h
    # fit vertically
    max_h = H * (0.80 if aspect == "16:9" else 0.62 if aspect == "9:16" else 0.72)
    if win_h > max_h:
        k = max_h / win_h
        win_w = int(win_w * k) // 2 * 2; screen_h = int(screen_h * k); chrome_h = int(chrome_h * k); win_h = screen_h + chrome_h
    win_x = (W - win_w) // 2
    win_y = int(H * lay["cy"] - win_h / 2)
    radius = int(fr.get("radius", 18) * W / 1920) if aspect != "9:16" else int(fr.get("radius", 18) * W / 1080 * 0.8)

    # background(s)
    bg_static = None if tpl["background"].get("animate") else make_background(tpl, W, H).convert("RGBA")
    shadow = shadow_layer(W, H, (win_x, win_y, win_w, win_h), radius, fr.get("shadow", 0.4))
    mask = rounded_mask(win_w, win_h, radius)

    tl["_raw"] = raw
    keys = build_camera(tl, tpl, src_w, src_h)
    ease_dur = tpl["zoom"]["ease"]
    camera_at = make_camera_eval(keys, ease_dur, zoom_ease, spring_zeta)
    track = [(e["t"], e["x"], e["y"]) for e in tl["events"] if e["type"] == "cursor"]
    clicks = [e for e in tl["events"] if e["type"] == "click"]
    focuses = [e for e in tl["events"] if e["type"] == "focus"]

    # captions: from caption events until next caption/scene/end
    caps = []
    ev = tl["events"]
    cap_ev = [(i, e) for i, e in enumerate(ev) if e["type"] == "caption"]
    for j, (i, e) in enumerate(cap_ev):
        end_t = tl.get("duration", ev[-1]["t"])
        for e2 in ev[i + 1:]:
            if e2["type"] in ("caption", "scene"):
                end_t = e2["t"]; break
        caps.append({"text": e["text"], "t0": e["t"], "t1": max(e["t"] + 0.8, end_t)})

    cur_scale = (W / 1920) * tpl["cursor"].get("scale", 1.0) * (1.35 if aspect == "9:16" else 1.15 if aspect == "1:1" else 1.0)
    sprite, hot = cursor_sprite(cur_scale * 1.25)

    reader = FrameReader(raw, src_w, src_h)
    # P2 privacy auto-blur from boxes recorded in timeline.privacy
    blur = None if args.no_blur else PrivacyBlur(tl, strength=args.blur_strength)
    if blur is not None and not blur.active:
        blur = None
    out_path = args.out
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    tmp_video = out_path + ".video.mp4"
    enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(fps),
                            "-i", "-", "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", tmp_video], stdin=subprocess.PIPE)

    nframes = int(round(total * fps))
    trans = 0.45
    click_out_times = [output_time_of_src(segs, c["t"]) for c in clicks]

    def draw_card(kind, local, dur, scene=None, alpha=1.0):
        img = (bg_static.copy() if bg_static is not None else make_background(tpl, W, H, local).convert("RGBA"))
        style = tpl[kind if kind != "scene" else "scene"].get("style", "center")
        if kind == "intro":
            head, sub = title, tagline
        elif kind == "outro":
            head, sub = outro_meta.get("headline") or title, outro_meta.get("cta") or tagline
        else:
            head, sub = scene.get("title", ""), scene.get("subtitle", "")
        logo = brand.get("_logo") if brand else None
        logo_card = bool(logo) and kind in ("intro", "outro") and kind in logo.get("cards", ["intro", "outro"])
        p_in = ease_out(local / 0.6)
        p_out = 1.0 if local < dur - 0.4 else 1 - smooth((local - (dur - 0.4)) / 0.4)
        a = alpha * p_out
        base = min(W, H)
        size = base * (0.088 if kind != "scene" else 0.075)
        if aspect == "16:9": size = H * (0.105 if kind != "scene" else 0.085)
        fnt = typo.get(head, size)
        d = ImageDraw.Draw(img)
        lines = wrap_text(d, head, fnt, W * 0.84)
        while len(lines) > 3 and size > 20:
            size *= 0.9; fnt = typo.get(head, size); lines = wrap_text(d, head, fnt, W * 0.84)
        rise = (1 - p_in) * H * 0.03
        cy = H * 0.47 + rise
        if logo_card: cy += H * 0.06
        if style == "left":
            left = W * 0.1
            # accent rule
            layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
            ld = ImageDraw.Draw(layer)
            rule_w = int(W * 0.06 * p_in)
            ld.rectangle([left, cy - size * (len(lines) / 2 + 0.75), left + rule_w, cy - size * (len(lines) / 2 + 0.75) + max(3, H * 0.005)], fill=hex_rgb(colors["accent"]) + (int(255 * a),))
            img.alpha_composite(layer)
            draw_centered_lines(img, lines, fnt, cy, colors["text"], a * p_in, align="left", left=left)
            if sub:
                sf = typo.get(sub, size * 0.36, body=True)
                draw_centered_lines(img, [sub], sf, cy + size * (len(lines) / 2 + 0.75), colors["muted"], a * ease_out((local - 0.25) / 0.6), align="left", left=left)
        else:
            if kind == "scene":
                sf = typo.get("01", size * 0.28, body=True)
            draw_centered_lines(img, lines, fnt, cy, colors["text"], a * p_in)
            if sub:
                sf = typo.get(sub, size * (0.34 if kind != "outro" else 0.36), body=True)
                sy = cy + size * (len(lines) * 0.62 + 0.55)
                if kind == "outro" and outro_meta.get("cta"):
                    # CTA pill
                    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
                    ld = ImageDraw.Draw(layer)
                    tw, th, _, _ = text_size(ld, sub, sf)
                    pw, ph = tw + sf.size * 2.2, th + sf.size * 1.2
                    aa = a * ease_out((local - 0.3) / 0.6)
                    ld.rounded_rectangle([W / 2 - pw / 2, sy - ph / 2, W / 2 + pw / 2, sy + ph / 2], radius=ph / 2,
                                         fill=hex_rgb(colors["accent"]) + (int(255 * aa),))
                    img.alpha_composite(layer)
                    txt_col = "#000000" if sum(hex_rgb(colors["accent"])) > 500 else "#ffffff"
                    if tpl["id"] in ("gradient-launch",): txt_col = "#4b3fd8"
                    draw_centered_lines(img, [sub], sf, sy, txt_col, aa)
                else:
                    draw_centered_lines(img, wrap_text(d, sub, sf, W * 0.8), sf, sy, colors["muted"], a * ease_out((local - 0.25) / 0.6))
        if logo_card:
            lh_ = min(W, H) * float(logo.get("cardScale", 0.14))
            top = cy - size * (len(lines) / 2 + 0.75) - H * 0.035
            lx = W * 0.1 + (logo["_img"].width * lh_ / logo["_img"].height) / 2 if style == "left" else W / 2
            _paste_logo(img, dict(logo, opacity=logo.get("opacity", 1.0) * a * p_in), lx, top, lh_)
        return img

    def draw_caption(img, text, alpha, local_in, kws=None):
        if alpha <= 0 or not text: return
        cs = tpl["caption"]
        d0 = ImageDraw.Draw(img)
        size = min(W, H) * cs["size"] if aspect == "16:9" else W * cs["size"] * (1.25 if aspect != "16:9" else 1)
        fnt = typo.get(text, size, body=(cs["style"] == "mono-bar"))
        lines = wrap_text(d0, text, fnt, W * 0.8)
        lh = size * 1.3
        block_h = lh * len(lines)
        pos = cs.get("position", "bottom")
        if aspect == "9:16" and pos == "bottom":
            cy = win_y + win_h + (H - win_y - win_h) * 0.38
        elif aspect == "9:16" or pos == "top":
            cy = max(H * 0.06, win_y * 0.5) if aspect == "9:16" else win_y * 0.5
            if aspect != "9:16": cy = win_y * 0.5
        else:
            gap_top = win_y + win_h
            cy = gap_top + (H - gap_top) * 0.5
        rise = (1 - ease_out(local_in / 0.35)) * size * 0.5
        cy += rise
        layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
        ld = ImageDraw.Draw(layer)
        widths = [text_size(ld, ln, fnt)[0] for ln in lines]
        bw = max(widths)
        style = cs["style"]
        if style in ("pill", "hook", "mono-bar"):
            padx, pady = size * (0.9 if style != "hook" else 0.7), size * 0.5
            x0, y0 = W / 2 - bw / 2 - padx, cy - block_h / 2 - pady
            x1, y1 = W / 2 + bw / 2 + padx, cy + block_h / 2 + pady
            if style == "pill":
                fill = (255, 255, 255, 240) if tpl["id"] == "material-light" else (17, 17, 24, 215)
                ld.rounded_rectangle([x0, y0, x1, y1], radius=(y1 - y0) / 2 if len(lines) == 1 else size * 0.6, fill=fill[:3] + (int(fill[3] * alpha),))
                col = "#1f1f1f" if tpl["id"] == "material-light" else "#ffffff"
            elif style == "hook":
                ld.rounded_rectangle([x0, y0, x1, y1], radius=size * 0.45, fill=hex_rgb(colors["accent"]) + (int(245 * alpha),))
                col = "#111111"
            else:
                ld.rectangle([x0, y0, x1, y1], fill=(10, 10, 14, int(225 * alpha)), outline=hex_rgb("#2a2a33") + (int(255 * alpha),), width=2)
                col = "#ededed"
            img.alpha_composite(layer)
            if kws:
                draw_kw_lines(img, lines, fnt, cy, col, kw_color_on(style), kws, alpha)
            else:
                draw_centered_lines(img, lines, fnt, cy, col, alpha, line_gap=1.3)
        else:
            # subtitle with soft shadow for legibility
            shadow_col = "#000000" if sum(hex_rgb(colors["text"])) > 380 else "#ffffff"
            if kws:
                draw_centered_lines(img, lines, fnt, cy + 2, shadow_col, alpha * 0.35, line_gap=1.3)
                draw_kw_lines(img, lines, fnt, cy, colors["text"], kw_color_on("subtitle"), kws, alpha)
            else:
                draw_centered_lines(img, lines, fnt, cy + 2, shadow_col, alpha * 0.35, line_gap=1.3)
                draw_centered_lines(img, lines, fnt, cy, colors["text"], alpha, line_gap=1.3)

    def kw_color_on(style):
        if tpl.get("caption", {}).get("keywordColor"): return tpl["caption"]["keywordColor"]
        if style == "pill":
            return "#0b57d0" if tpl["id"] == "material-light" else "#ffd84d"
        if style == "mono-bar": return "#8f8fff"
        if style == "hook": return "#ffffff" if tpl["id"] != "social-vertical" else "#5b3df5"
        acc = colors.get("accent", "#ffd84d")
        txt = colors["text"]
        # accent must differ from the text colour to read as a highlight
        if sum(abs(a - b) for a, b in zip(hex_rgb(acc), hex_rgb(txt))) < 90:
            return "#ffd84d" if sum(hex_rgb(txt)) > 380 else "#b5532a"
        return acc

    def draw_kw_lines(img, lines, fnt, cy, col, hl, kws, alpha, line_gap=1.3):
        layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
        d = ImageDraw.Draw(layer)
        heights = [text_size(d, ln, fnt)[1] for ln in lines]
        lh = max(heights + [fnt.size]) * line_gap
        y = cy - lh * len(lines) / 2
        for ln in lines:
            w, h, ox, oy = text_size(d, ln, fnt)
            x = img.size[0] / 2 - w / 2 - ox
            yy = y + (lh - h) / 2 - oy
            if " " not in ln and polish.has_cjk(ln) if hasattr(polish, "has_cjk") else False:
                d.text((x, yy), ln, font=fnt, fill=hex_rgb(col) + (int(255 * alpha),))
            else:
                parts = re.split(r"(\s+)", ln)
                cxp = x
                for part in parts:
                    if not part: continue
                    c = hl if polish.norm_tok(part) in kws else col
                    d.text((cxp, yy), part, font=fnt, fill=hex_rgb(c) + (int(255 * alpha),))
                    cxp += d.textlength(part, font=fnt)
            y += lh
        img.alpha_composite(layer)

    def content_frame(src_t, out_t):
        idx = int(round(src_t * src_fps))
        arr = reader.get(idx)
        src = Image.fromarray(arr) if arr is not None else Image.new("RGB", (src_w, src_h), (255, 255, 255))
        s, cx, cy = camera_at(src_t)
        s = max(1.0, s)
        if blur is not None:  # P2 privacy auto-blur on the captured view, before the camera crop
            src = blur.apply(src, idx / src_fps if src_fps else src_t)
        vw, vh = src_w / s, src_h / s
        x0 = clamp(cx - vw / 2, 0, src_w - vw)
        y0 = clamp(cy - vh / 2, 0, src_h - vh)
        view = src.resize((win_w, screen_h), Image.LANCZOS, box=(x0, y0, x0 + vw, y0 + vh))
        win = Image.new("RGB", (win_w, win_h), (255, 255, 255))
        if chrome_h:
            dark = fr.get("chrome") == "dark" or (glass_added_chrome and sum(hex_rgb(tpl["background"].get("color", tpl["background"].get("base", "#ffffff")))) < 300)
            cd = ImageDraw.Draw(win)
            cd.rectangle([0, 0, win_w, chrome_h], fill=(28, 28, 34) if dark else (243, 243, 246))
            r = chrome_h * 0.17
            for i, c in enumerate([(255, 95, 87), (254, 188, 46), (40, 200, 64)]):
                ccx = chrome_h * (0.55 + i * 0.55); ccy = chrome_h / 2
                cd.ellipse([ccx - r, ccy - r, ccx + r, ccy + r], fill=c)
            # address pill
            pw = win_w * 0.36
            cd.rounded_rectangle([win_w / 2 - pw / 2, chrome_h * 0.22, win_w / 2 + pw / 2, chrome_h * 0.78], radius=chrome_h * 0.28,
                                 fill=(44, 44, 52) if dark else (228, 228, 233))
        win.paste(view, (0, chrome_h))

        # highlight active element
        hl = tpl.get("highlight")
        if hl:
            for f in focuses:
                if f["t"] <= src_t <= f["t"] + 1.6:
                    b = f["box"]
                    a = 1.0 if src_t < f["t"] + 1.1 else 1 - (src_t - f["t"] - 1.1) / 0.5
                    ov = Image.new("RGBA", win.size, (0, 0, 0, 0))
                    od = ImageDraw.Draw(ov)
                    k = win_w / vw
                    pad = 6 * k
                    rx0 = (b["x"] - pad - x0) * k; ry0 = (b["y"] - pad - y0) * k + chrome_h
                    rx1 = (b["x"] + b["w"] + pad - x0) * k; ry1 = (b["y"] + b["h"] + pad - y0) * k + chrome_h
                    od.rounded_rectangle([rx0, ry0, rx1, ry1], radius=10 * k, outline=hex_rgb(hl["color"]) + (int(255 * hl["alpha"] * a),), width=max(2, int(2.5 * k)))
                    win.paste(Image.alpha_composite(win.convert("RGBA"), ov).convert("RGB"))

        if spotlight_on:
            best = None
            for f in focuses:
                if f.get("kind") == "hover" and not getattr(args, "spotlight_hover", False): continue
                a_in = smooth((src_t - (f["t"] - 0.15)) / 0.35)
                a_out = 1.0 if src_t < f["t"] + 1.25 else 1 - smooth((src_t - f["t"] - 1.25) / 0.55)
                a = min(a_in, a_out)
                if a > 0.01 and (best is None or a > best[0]): best = (a, f)
            if best:
                a, f = best
                b = f["box"]
                k = win_w / vw
                rect = ((b["x"] - x0) * k, (b["y"] - y0) * k + chrome_h, (b["x"] + b["w"] - x0) * k, (b["y"] + b["h"] - y0) * k + chrome_h)
                win = polish.spotlight(win, rect, a, dim=float(tpl.get("spotlightDim", 0.34)), chrome_h=chrome_h)

        img = (bg_static.copy() if bg_static is not None else make_background(tpl, W, H, out_t).convert("RGBA"))
        if shadow is not None: img.alpha_composite(shadow)
        img.paste(win, (win_x, win_y), mask)
        if glass_on and chrome_h:
            gdark = fr.get("chrome") == "dark" or (glass_added_chrome and sum(hex_rgb(tpl["background"].get("color", tpl["background"].get("base", "#ffffff")))) < 300)
            tf = None
            gtitle = meta.get("url") or meta.get("title")
            if gtitle:
                gtitle = re.sub(r"^https?://", "", str(gtitle)).rstrip("/")
                tf = typo.get(gtitle, chrome_h * 0.38, body=True)
            polish.glass_chrome(img, (win_x, win_y, win_w, win_h), chrome_h, radius, gdark, gtitle, tf)
            polish.glass_rim(img, (win_x, win_y, win_w, win_h), radius)
        elif fr.get("border"):
            bd = ImageDraw.Draw(img)
            bc = hex_rgb(fr["border"])
            bd.rounded_rectangle([win_x, win_y, win_x + win_w - 1, win_y + win_h - 1], radius=radius, outline=bc + (70,), width=2)

        # cursor + ripples (mapped through camera)
        k = win_w / vw
        overlay = Image.new("RGBA", img.size, (0, 0, 0, 0))
        od = ImageDraw.Draw(overlay)
        rc = hex_rgb(tpl["cursor"].get("rippleColor", "#ffffff"))
        rstyle = tpl["cursor"].get("ripple", "ring")
        for c in clicks:
            dt = src_t - c["t"]
            if 0 <= dt <= 0.6:
                p = dt / 0.6
                px = win_x + (c["x"] - x0) * k
                py = win_y + chrome_h + (c["y"] - y0) * k
                R = (10 + 46 * ease_out(p)) * cur_scale * k / max(1.0, k) * max(1.0, min(k, 2.0))
                a = int(200 * (1 - p))
                if rstyle == "ring":
                    od.ellipse([px - R, py - R, px + R, py + R], outline=rc + (a,), width=max(2, int(4 * cur_scale)))
                elif rstyle == "square":
                    od.rounded_rectangle([px - R, py - R, px + R, py + R], radius=R * 0.25, outline=rc + (a,), width=max(2, int(3 * cur_scale)))
                else:
                    od.ellipse([px - R, py - R, px + R, py + R], fill=rc + (int(110 * (1 - p)),), outline=rc + (a,), width=max(2, int(3 * cur_scale)))
        cp = cursor_at(track, src_t)
        if cp:
            px = win_x + (cp[0] - x0) * k
            py = win_y + chrome_h + (cp[1] - y0) * k
            # click press shrink
            pressed = any(0 <= src_t - c["t"] <= 0.12 for c in clicks)
            sp = sprite
            if pressed:
                sp = sprite.resize((int(sprite.width * 0.88), int(sprite.height * 0.88)), Image.LANCZOS)
            overlay.alpha_composite(sp, (int(px - hot[0]), int(py - hot[1])))
        # clip cursor overlay to window? allow slight overflow; just composite
        img.alpha_composite(overlay)

        # brand watermark on content frames
        if brand and brand.get("_logo") and brand["_logo"].get("watermark", True):
            lg = brand["_logo"]
            wh = H * float(lg.get("watermarkScale", 0.055))
            ww = lg["_img"].width * wh / lg["_img"].height
            m = H * 0.035
            pos = lg.get("watermarkPosition", "top-right")
            wx = W - m - ww / 2 if "right" in pos else m + ww / 2
            wy = H - m if "bottom" in pos else m + wh
            _paste_logo(img, dict(lg, opacity=lg.get("watermarkOpacity", 0.9)), wx, wy, wh)

        # caption
        for c in caps:
            if c["t0"] <= src_t < c["t1"] + 0.3:
                a_in = ease_out((src_t - c["t0"]) / 0.3)
                a_out = 1.0 if src_t < c["t1"] - 0.05 else max(0, 1 - (src_t - (c["t1"] - 0.05)) / 0.3)
                kws = polish.keywords(c["text"], c.get("keywords")) if kw_on else None
                draw_caption(img, c["text"], min(a_in, a_out), src_t - c["t0"], kws)
        return img

    def frame_at(out_t):
        seg = None
        for s in segs:
            if s["t0"] <= out_t < s["t1"]:
                seg = s; break
        if seg is None: seg = segs[-1]
        local = out_t - seg["t0"]
        dur = seg["t1"] - seg["t0"]
        if seg["kind"] == "content":
            img = content_frame(src_time_at(seg, out_t), out_t)
        else:
            img = draw_card(seg["kind"], local, dur, seg.get("scene"))
        # transitions at segment starts
        if local < trans and seg is not segs[0] and tpl.get("transition", "fade") != "cut":
            i = segs.index(seg)
            prev = segs[i - 1]
            if prev["kind"] == "content":
                pimg = content_frame(src_time_at(prev, prev["t1"] - 1e-3), prev["t1"] - 1e-3)
            else:
                pimg = draw_card(prev["kind"], prev["t1"] - prev["t0"] - 1e-3, prev["t1"] - prev["t0"], prev.get("scene"))
            p = smooth(local / trans)
            mode = tpl.get("transition", "fade")
            if mode == "slide":
                off = int((1 - p) * W)
                canvas = pimg.copy()
                canvas.paste(img, (off, 0))
                img = canvas
            elif mode == "zoom-fade":
                z = 1.06 - 0.06 * p
                zw, zh = int(W * z), int(H * z)
                im2 = img.resize((zw, zh), Image.BICUBIC).crop(((zw - W) // 2, (zh - H) // 2, (zw - W) // 2 + W, (zh - H) // 2 + H))
                img = Image.blend(pimg, im2, p)
            else:
                img = Image.blend(pimg, img, p)
        return img

    qa_dir = args.frames_dir
    if qa_dir: os.makedirs(qa_dir, exist_ok=True)
    saved = []
    for n in range(nframes):
        t = n / fps
        img = frame_at(t).convert("RGB")
        enc.stdin.write(img.tobytes())
    enc.stdin.close()
    enc.wait()
    reader.close()

    # audio
    final = out_path
    if args.music and not (sfx_on or voice_on):
        wav = out_path + ".wav"
        # map clicks to output time
        co = [output_time_of_src(segs, c["t"]) for c in clicks]
        co = [c for c in co if c is not None]
        style = {"dark-devtool": "dark", "gradient-launch": "bright", "social-vertical": "bright"}.get(tpl["id"], "soft")
        synth_audio(wav, total, co, bpm=bpm, style=style)
        subprocess.check_call(["ffmpeg", "-v", "error", "-y", "-i", tmp_video, "-i", wav, "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-shortest", "-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-movflags", "+faststart", final])
        os.remove(wav)
    elif sfx_on or voice_on:
        sr = 44100
        n = int(total * sr)
        bed = np.zeros(n, np.float32)
        if args.music:
            wav = out_path + ".music.wav"
            co = [output_time_of_src(segs, c["t"]) for c in clicks]
            co = [c for c in co if c is not None]
            style = {"dark-devtool": "dark", "gradient-launch": "bright", "social-vertical": "bright"}.get(tpl["id"], "soft")
            synth_audio(wav, total, co, bpm=bpm, style=style)
            m = polish.read_audio_mono(wav, sr)
            os.remove(wav)
            bed[: min(n, len(m))] += m[:n] * (0.6 if voice_on else 1.0)
        # sound effects: clicks (only if music did not already add them), typing, page changes
        sxs = []
        for c in clicks:
            ot = output_time_of_src(segs, c["t"])
            if ot is not None: sxs.append(("click", ot))
        evs = tl["events"]
        tstart = None
        for e in evs:
            if e["type"] == "typing" and e.get("state") == "start": tstart = e["t"]
            elif e["type"] == "typing" and e.get("state") == "end" and tstart is not None:
                a, b = output_time_of_src(segs, tstart), output_time_of_src(segs, e["t"])
                if a is not None and b is not None: sxs.append(("typing", a, b))
                tstart = None
        for sg in segs:
            if sg["kind"] == "scene": sxs.append(("page", sg["t0"] + 0.1))
        for e in evs:
            if e["type"] in ("navigate", "navigation", "page"):
                ot = output_time_of_src(segs, e["t"])
                if ot is not None: sxs.append(("page", ot))
        if sfx_on or args.music:
            fx = polish.sfx_track(total, sxs, sr, gain=float(getattr(args, "sfx_gain", None) or 1.0), clicks=not args.music)
            bed[: min(n, len(fx))] += fx[:n] * (0.8 if voice_on else 1.0)
        if not args.music:
            # gentle fades for sfx-only beds
            fo = min(n, int(0.6 * sr))
            if fo > 0: bed[n - fo:n] *= np.linspace(1, 0, fo)
        voice = np.zeros(n, np.float32)
        if voice_on:
            duck = np.ones(n, np.float32)
            ramp = int(0.15 * sr)
            for l in narration:
                if l.get("start") is None: continue
                a = l["samples"]
                i = int(l["start"] * sr)
                j = min(n, i + len(a))
                if j <= i: continue
                voice[i:j] += a[: j - i] * 0.95
                d0, d1 = max(0, i - ramp), min(n, j + ramp)
                duck[d0:d1] = 0.22
            # smooth duck transitions
            kern = np.ones(ramp) / ramp
            duck = np.convolve(duck, kern, mode="same")
            bed *= duck
        mix = bed + voice
        wav = out_path + ".wav"
        polish.write_wav_stereo(wav, mix, sr)
        subprocess.check_call(["ffmpeg", "-v", "error", "-y", "-i", tmp_video, "-i", wav, "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-t", f"{total:.3f}", "-movflags", "+faststart", final])
        os.remove(wav)
    else:
        os.replace(tmp_video, final)
    if os.path.exists(tmp_video): os.remove(tmp_video)

    outputs = {"mp4": final, "duration": round(total, 2), "rawDuration": round(float(tl.get("duration", 0)), 2),
               "trim": ({"enabled": True, "savedSeconds": trim_info["savedSeconds"], "spans": trim_info["spans"]} if trim_info else {"enabled": False}), "aspect": aspect, "template": tpl["id"], "size": [W, H]}
    outputs["polish"] = {"zoomEase": zoom_ease, "edgeGuard": bool(edge_guard), "spotlight": spotlight_on,
                         "glass": glass_on, "keywordCaptions": kw_on, "sfx": sfx_on, "voice": voice_on}
    if voice_on:
        outputs["voice"] = {"engine": tts_engine, "lines": [
            {"kind": l["kind"], "text": l["speech"], "start": None if l.get("start") is None else round(l["start"], 2),
             "duration": round(l["dur"], 2), "audio": l["audio"]} for l in narration]}
        sp = os.path.splitext(final)[0] + ".narration.json"
        json.dump({"engine": tts_engine, "lines": [{k: v for k, v in x.items() if k != "samples"} for x in narration]},
                  open(sp, "w"), indent=2, ensure_ascii=False)
        outputs["voice"]["script"] = sp
    budget = parse_size(args.max_size)
    outputs["bytes"] = os.path.getsize(final)
    if args.gif:
        gif = os.path.splitext(final)[0] + ".gif"
        info = export_anim(final, gif, "gif", aspect, budget)
        outputs["gif"] = gif
        outputs["gifInfo"] = info
    if args.webp:
        webp = os.path.splitext(final)[0] + ".webp"
        outputs["webpInfo"] = export_anim(final, webp, "webp", aspect, budget)
        outputs["webp"] = webp
    if blur is not None:
        outputs["privacyBlur"] = {"framesBlurred": blur.frames_blurred, "regionsByKind": blur.kinds}
    if translator is not None:
        summ = translator.summary()
        outputs["i18n"] = {k: v for k, v in summ.items() if k != "entries"}
        base = os.path.splitext(final)[0]
        nar = {"lang": lang, "sourceLang": translator.source_lang, "title": title, "tagline": tagline,
               "outro": outro_meta, "segments": i18n_segments,
               "voice": {"status": "not-generated", "hook": "WALKTHROUGH_TTS_CMD",
                         "note": "Per-language voice hook: set WALKTHROUGH_TTS_CMD to a command that reads this JSON path as argv[1] and writes audio to argv[2]."}}
        nar_path = base + ".narration.json"
        json.dump(nar, open(nar_path, "w"), indent=2, ensure_ascii=False)
        outputs["narration"] = nar_path
        tts = os.environ.get("WALKTHROUGH_TTS_CMD")
        if tts:
            wav = base + ".voice.wav"
            try:
                subprocess.check_call(f'{tts} "{nar_path}" "{wav}"', shell=True)
                if os.path.exists(wav):
                    voiced = base + ".voiced.mp4"
                    subprocess.check_call(["ffmpeg", "-v", "error", "-y", "-i", final, "-i", wav, "-map", "0:v", "-map", "1:a",
                                           "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", voiced])
                    outputs["voiced"] = voiced
                    nar["voice"]["status"] = "generated"
            except Exception as ex:
                print(f"[tts] hook failed: {ex}", file=sys.stderr)
        json.dump(summ, open(base + ".i18n.json", "w"), indent=2, ensure_ascii=False)
    # poster
    poster = os.path.splitext(final)[0] + ".poster.png"
    # poster: a content moment ~ 35% in
    pt = total * 0.38
    subprocess.check_call(["ffmpeg", "-v", "error", "-y", "-ss", f"{pt:.2f}", "-i", final, "-frames:v", "1", poster])
    outputs["poster"] = poster
    if qa_dir:
        # frames: intro, first zoom/click, mid caption, outro
        picks = {}
        if intro: picks["intro"] = intro * 0.6
        content_segs = [s for s in segs if s["kind"] == "content"]
        if click_out_times and click_out_times[0] is not None: picks["click"] = click_out_times[0] + 0.45
        if len(click_out_times) > 2 and click_out_times[2] is not None: picks["click2"] = click_out_times[2] + 0.5
        sc = [s for s in segs if s["kind"] == "scene"]
        if sc: picks["scene"] = sc[0]["t0"] + (sc[0]["t1"] - sc[0]["t0"]) * 0.6
        if outro: picks["outro"] = total - outro * 0.5
        for name, tt in picks.items():
            fp = os.path.join(qa_dir, f"{tpl['id']}_{aspect.replace(':','x')}_{name}.png")
            subprocess.check_call(["ffmpeg", "-v", "error", "-y", "-ss", f"{tt:.2f}", "-i", final, "-frames:v", "1", fp])
            saved.append(fp)
        outputs["frames"] = saved
    print(json.dumps(outputs))

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--capture", required=True)
    ap.add_argument("--template", default="keynote-minimal")
    ap.add_argument("--aspect", choices=list(ASPECTS), default=None)
    ap.add_argument("--out", required=True)
    ap.add_argument("--fps", type=int, default=30)
    ap.add_argument("--gif", action="store_true")
    ap.add_argument("--music", action="store_true")
    ap.add_argument("--bpm", type=float, default=120)
    ap.add_argument("--beat-sync", action="store_true")
    ap.add_argument("--no-cards", action="store_true")
    ap.add_argument("--title")
    ap.add_argument("--tagline")
    ap.add_argument("--frames-dir")
    ap.add_argument("--no-trim", action="store_true", help="disable P0 smart trim of idle / loading time")
    # P2 distribution
    ap.add_argument("--webp", action="store_true", help="also export an animated WebP")
    ap.add_argument("--max-size", help="size budget for GIF/WebP, e.g. 5MB")
    ap.add_argument("--lang", help="caption/card language: en, zh, ja, es (re-render only)")
    ap.add_argument("--source-lang", default=None)
    ap.add_argument("--translations", help="JSON translations file")
    ap.add_argument("--no-blur", action="store_true", help="disable privacy auto-blur")
    ap.add_argument("--blur-strength", type=float, default=1.0)
    ap.add_argument("--brand", help="brand kit JSON (logo, primaryColor, font, intro/outro cards)")
    ap.add_argument("--edit-timeline", help="editable timeline.edit.json applied over the recorded log")
    # ---- P1 polish flags (all optional)
    ap.add_argument("--zoom-ease", choices=["ease", "spring"], default=None, help="camera easing (default: template zoomEase or ease)")
    ap.add_argument("--spring-damping", type=float, default=None, help="spring damping ratio, <1 overshoots slightly (default 0.8)")
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--edge-guard", dest="edge_guard", action="store_true", default=None, help="avoid thin slivers of page edge in zooms")
    g.add_argument("--no-edge-guard", dest="edge_guard", action="store_false")
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--spotlight", dest="spotlight", action="store_true", default=None, help="dim surroundings around the active target")
    g.add_argument("--no-spotlight", dest="spotlight", action="store_false")
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--glass", dest="glass", action="store_true", default=None, help="frosted-glass macOS window chrome")
    g.add_argument("--no-glass", dest="glass", action="store_false")
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--keyword-captions", dest="keyword_captions", action="store_true", default=None, help="highlight keywords in captions")
    g.add_argument("--no-keyword-captions", dest="keyword_captions", action="store_false")
    ap.add_argument("--sfx", action="store_true", help="typing and page-change sounds (plus click sounds if --music is off)")
    ap.add_argument("--sfx-gain", type=float, default=None)
    ap.add_argument("--voice", action="store_true", help="TTS voice-over from captions/scenes, aligned to steps")
    ap.add_argument("--tts", choices=["auto", "edge-tts", "espeak-ng"], default="auto")
    ap.add_argument("--voice-name", default=None, help="TTS voice, e.g. en-US-GuyNeural")
    ap.add_argument("--voice-rate", default=None, help="edge-tts rate, e.g. +10%%")
    ap.add_argument("--voice-no-scenes", action="store_true", help="do not narrate scene cards")
    ap.add_argument("--polish", action="store_true", help="preset: spring zoom + edge guard + glass + keyword captions + sfx")
    a = ap.parse_args()
    if a.polish:
        if a.zoom_ease is None: a.zoom_ease = "spring"
        if a.edge_guard is None: a.edge_guard = True
        if a.glass is None: a.glass = True
        if a.keyword_captions is None: a.keyword_captions = True
        a.sfx = True
    try:
        render(a)
    except RuntimeError as e:
        print("[render] " + str(e), file=sys.stderr)
        sys.exit(2)

if __name__ == "__main__":
    main()
