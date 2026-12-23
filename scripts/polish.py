#!/usr/bin/env python3
"""polish.py - P1 "Screen Studio polish" helpers for render.py.

Everything here is additive: render.py calls into this module only when the
matching option / template key is used, so the original looks keep working.

  * spring camera easing (slightly under-damped spring)
  * edge crop guard for zoom keyframes
  * spotlight (target stays bright, surroundings dim slightly)
  * frosted-glass macOS window chrome
  * keyword-highlighted captions
  * restrained typing + page-change sound effects
  * narration script + TTS voice-over (edge-tts or espeak-ng) aligned to steps
"""
import hashlib, json, math, os, re, shutil, subprocess, wave
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

# ---------------------------------------------------------------- spring easing
class SpringTrack:
    """Analytic camera evaluation with spring easing and velocity continuity.

    keys: [(t, scale, cx, cy)] sorted, as produced by build_camera().
    Each key starts a spring move toward its target. If another key arrives
    before the previous move settled, the move restarts from the current
    position and velocity, so chained zooms / pans never jerk.
    """
    def __init__(self, keys, settle, zeta=0.8):
        self.keys = keys
        self.settle = max(0.15, settle)
        self.zeta = zeta
        self.wn = 4.6 / (zeta * self.settle)
        self._cache = {}

    def _free(self, tau, d0, v0):
        z, wn = self.zeta, self.wn
        if z < 1:
            wd = wn * math.sqrt(1 - z * z)
            e = math.exp(-z * wn * tau)
            A = d0
            B = (v0 + z * wn * d0) / wd
            d = e * (A * math.cos(wd * tau) + B * math.sin(wd * tau))
            dd = -z * wn * d + e * (-A * wd * math.sin(wd * tau) + B * wd * math.cos(wd * tau))
        else:
            e = math.exp(-wn * tau)
            A = d0
            B = v0 + wn * d0
            d = e * (A + B * tau)
            dd = -wn * d + e * B
        return d, dd

    def _state_before(self, i):
        if i in self._cache: return self._cache[i]
        if i <= 0:
            st = (list(self.keys[0][1:4]), [0.0, 0.0, 0.0])
        else:
            pos0, vel0 = self._state_before(i - 1)
            tau = max(0.0, self.keys[i][0] - self.keys[i - 1][0])
            tgt = self.keys[i - 1][1:4]
            pos, vel = [], []
            for j in range(3):
                d, dd = self._free(tau, pos0[j] - tgt[j], vel0[j])
                pos.append(tgt[j] + d); vel.append(dd)
            st = (pos, vel)
        self._cache[i] = st
        return st

    def at(self, t):
        keys = self.keys
        i = 0
        for j in range(1, len(keys)):
            if keys[j][0] <= t: i = j
            else: break
        if i == 0:
            return tuple(keys[0][1:4])
        pos0, vel0 = self._state_before(i)
        tgt = keys[i][1:4]
        tau = t - keys[i][0]
        out = []
        for j in range(3):
            d, _ = self._free(tau, pos0[j] - tgt[j], vel0[j])
            out.append(tgt[j] + d)
        return tuple(out)

def spring_curve(n=60, settle=1.0, zeta=0.8):
    tr = SpringTrack([(0.0, 0.0, 0, 0), (0.0, 1.0, 0, 0)], settle, zeta)
    return [round(tr.at(i / (n - 1) * settle * 1.0)[0], 4) for i in range(n)]

# ---------------------------------------------------------------- edge guard
def content_extent(frames, bg_tol=14, min_hits=3):
    """Estimate horizontal extent (x0, x1) of visible page content, in source px.

    Looks at rows: a pixel belongs to content if it differs from the row's
    background colour (the median of the row's outer margins). Columns hit on
    several sampled rows count as content. Returns None if it cannot tell.
    """
    if not frames: return None
    W = frames[0].shape[1]
    hits = np.zeros(W, np.int32)
    rows_used = 0
    for fr in frames:
        H = fr.shape[0]
        for y in np.linspace(H * 0.04, H * 0.96, 48).astype(int):
            row = fr[y].astype(np.int16)
            m = max(4, W // 100)
            bg = np.median(np.concatenate([row[:m], row[-m:]]), axis=0)
            diff = np.abs(row - bg).sum(axis=1) > bg_tol * 3
            # ignore rows that are almost entirely non-background (full-bleed images)
            if diff.mean() > 0.92: continue
            hits += diff.astype(np.int32); rows_used += 1
    if rows_used == 0: return None
    cols = np.where(hits >= min_hits)[0]
    if len(cols) == 0: return None
    return float(cols[0]), float(cols[-1] + 1)

def guard_edges(keys, src_w, src_h, focuses=None, extent=None, slack=0.3):
    """Keep zoomed views from slicing a thin strip off the page edges.

    A zoom whose view starts a little inside the left edge leaves a sliver of
    page content half cut (e.g. "l morning, Alex"). When the page's content
    starts near the left edge (extent), shift the view so the content start is
    visible, as far as the interaction targets / context boxes shown during that
    keyframe still fit on the right. Without an extent estimate, fall back to
    snapping flush to the page edge when the sliver is small.
    """
    focuses = focuses or []
    out = []
    n = len(keys)
    for idx, (t, s, cx, cy) in enumerate(keys):
        if s <= 1.02:
            out.append((t, s, cx, cy)); continue
        vw, vh = src_w / s, src_h / s
        x0, y0 = cx - vw / 2, cy - vh / 2
        t_next = keys[idx + 1][0] if idx + 1 < n else 1e9
        boxes = []
        for f in focuses:
            if t - 0.35 <= f["t"] <= t_next + 0.35:
                b = f["box"]; boxes.append((b["x"], b["y"], b["x"] + b["w"], b["y"] + b["h"]))
                c = f.get("context")
                if c: boxes.append((c["x"], c["y"], c["x"] + c["w"], c["y"] + c["h"]))
        mx = vw * 0.03
        def fits_x(nx0):
            return all(b[0] - mx * 0.3 >= nx0 and b[2] + mx * 0.3 <= nx0 + vw for b in boxes)
        if extent is not None:
            cl, cr = extent
            pad = src_w * 0.012
            want_left = max(0.0, cl - pad)
            if want_left < x0 <= want_left + vw * slack:
                # furthest left we may go without losing targets on the right
                lo = 0.0
                if boxes:
                    lo = max(0.0, max(b[2] for b in boxes) + mx * 0.3 - vw)
                nx0 = max(want_left, lo)
                if nx0 < x0 and fits_x(nx0):
                    x0 = nx0
        else:
            if 0 < x0 <= vw * slack and fits_x(0):
                x0 = 0.0
            elif 0 < src_w - (x0 + vw) <= vw * 0.08 and x0 == 0:
                pass
        # top edge: thin sliver above -> snap flush if targets stay visible
        if 0 < y0 <= vh * 0.2 and all(b[1] >= 0 and b[3] <= vh for b in boxes):
            y0 = 0.0
        x0 = max(0.0, min(x0, src_w - vw))
        out.append((t, s, x0 + vw / 2, y0 + vh / 2))
    return out

# ---------------------------------------------------------------- spotlight
def spotlight(win, rect, strength, dim=0.34, chrome_h=0):
    """Keep rect bright and dim the rest of the window content slightly."""
    if strength <= 0: return win
    W, H = win.size
    x0, y0, x1, y1 = rect
    m = Image.new("L", (W, H), 0)
    d = ImageDraw.Draw(m)
    pad = max(10.0, (y1 - y0) * 0.55, (x1 - x0) * 0.06)
    r = max(12.0, min(x1 - x0 + 2 * pad, y1 - y0 + 2 * pad) * 0.3)
    d.rounded_rectangle([x0 - pad, y0 - pad, x1 + pad, y1 + pad], radius=r, fill=255)
    feather = max(24.0, min(W, H) * 0.07)
    m = m.filter(ImageFilter.GaussianBlur(radius=feather))
    if chrome_h:
        ImageDraw.Draw(m).rectangle([0, 0, W, chrome_h], fill=255)
    arr = np.asarray(win.convert("RGB"), np.float32)
    mk = np.asarray(m, np.float32)[..., None] / 255.0
    dark = arr * (1 - dim * strength)
    lit = arr + (255 - arr) * 0.05 * strength
    out = dark * (1 - mk) + lit * mk
    return Image.fromarray(out.clip(0, 255).astype(np.uint8))

# ---------------------------------------------------------------- glass chrome
def glass_chrome(img, box, chrome_h, radius, dark=False, title=None, font=None):
    """Replace the opaque browser bar with a frosted-glass macOS title bar."""
    x, y, w, h = box
    reg = img.crop((x, y, x + w, y + chrome_h)).filter(ImageFilter.GaussianBlur(radius=max(6, chrome_h * 0.7)))
    tint = (28, 28, 34) if dark else (250, 250, 252)
    g = Image.alpha_composite(reg.convert("RGBA"), Image.new("RGBA", reg.size, tint + (int(255 * (0.6 if dark else 0.64)),)))
    gd = ImageDraw.Draw(g)
    gd.line([(0, 0), (w, 0)], fill=(255, 255, 255, 110 if not dark else 45), width=max(1, chrome_h // 22))
    gd.line([(0, chrome_h - 1), (w, chrome_h - 1)], fill=(0, 0, 0, 36) if not dark else (255, 255, 255, 30), width=1)
    r = chrome_h * 0.17
    for i, c in enumerate([(255, 95, 87), (254, 188, 46), (40, 200, 64)]):
        ccx = chrome_h * (0.55 + i * 0.55); ccy = chrome_h / 2
        gd.ellipse([ccx - r, ccy - r, ccx + r, ccy + r], fill=c + (255,))
    pw = w * 0.36
    gd.rounded_rectangle([w / 2 - pw / 2, chrome_h * 0.22, w / 2 + pw / 2, chrome_h * 0.78], radius=chrome_h * 0.28,
                         fill=(255, 255, 255, 60) if dark else (110, 110, 125, 36))
    if title and font:
        tw = gd.textlength(title, font=font)
        if tw < pw * 0.9:
            gd.text((w / 2 - tw / 2, chrome_h * 0.5), title, font=font, anchor="lm",
                    fill=(235, 235, 240, 225) if dark else (80, 80, 92, 235))
    full = Image.new("L", (w, h), 0)
    ImageDraw.Draw(full).rounded_rectangle([0, 0, w - 1, h - 1], radius=radius, fill=255)
    img.paste(g, (x, y), full.crop((0, 0, w, chrome_h)))
    return img

def glass_rim(img, box, radius):
    """Hairline light rim, the glass edge of a macOS window."""
    x, y, w, h = box
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle([x, y, x + w - 1, y + h - 1], radius=radius, outline=(255, 255, 255, 160), width=2)
    d.rounded_rectangle([x + 2, y + 2, x + w - 3, y + h - 3], radius=max(1, radius - 2), outline=(255, 255, 255, 45), width=1)
    img.alpha_composite(layer)
    return img

# ---------------------------------------------------------------- keyword captions
STOP = set('''a an the and or but if of to in on at by for with from as is are was were be been being it its this that
these those your you yours our we us my me i they them their he she his her just only all any some every each
what which who whom whose how why when where than then so too very can could will would should may might must
do does did done not no yes into onto over under about up down out off again more most other such own same
one click tap see get got make made let lets now here there'''.split())

def keywords(text, explicit=None, max_n=2):
    if explicit:
        return set(w.lower().strip(".,!?;:\"'()") for w in explicit)
    toks = re.findall(r"[\w'’-]+", text, flags=re.UNICODE)
    scored = []
    for i, w in enumerate(toks):
        lw = norm_tok(w)
        if not lw: continue
        if any(ord(c) > 0x2E80 for c in lw):
            continue  # CJK: no segmentation available, left unhighlighted unless explicit
        if lw in STOP or len(lw) < 3: continue
        score = len(lw) + (3 if any(ch.isdigit() for ch in lw) else 0) + (2 if w[0].isupper() and i > 0 else 0)
        scored.append((score, -i, lw))
    scored.sort(reverse=True)
    return set(s[2] for s in scored[:max_n])

def norm_tok(w):
    return w.lower().strip(".,!?;:\"'()’")

# ---------------------------------------------------------------- sound effects
def _key_tick(sr, rng, soft=False):
    n = int(0.045 * sr)
    t = np.arange(n) / sr
    f = rng.uniform(2600, 3600) if not soft else rng.uniform(1500, 1900)
    body = np.sin(2 * np.pi * f * t) * np.exp(-t / 0.006)
    noise = rng.normal(0, 1, n) * np.exp(-t / 0.004)
    noise = np.convolve(noise, np.ones(3) / 3, mode="same")
    thock = np.sin(2 * np.pi * rng.uniform(180, 240) * t) * np.exp(-t / 0.014)
    return body * 0.35 + noise * 0.45 + thock * (0.5 if soft else 0.35)

def _whoosh(sr, dur=0.42):
    n = int(dur * sr)
    t = np.arange(n) / sr
    rng = np.random.default_rng(5)
    noise = rng.normal(0, 1, n)
    low = np.convolve(noise, np.ones(24) / 24, mode="same")
    mid = np.convolve(noise, np.ones(6) / 6, mode="same") - low
    p = t / dur
    sig = low * (1 - p) * 1.2 + mid * np.sin(np.pi * p)
    env = np.sin(np.pi * p) ** 2
    return sig * env

_SFX_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets", "sfx")
_KEY_BANK = None

def _load_key_bank(sr=44100):
    """Topre Purple Hybrid PBT electrostatic capacitive keystrokes (press and release), sliced from SquishyLoop kb-thocky.mp3.
    Adapted from MIT-licensed Mechvibes soundpacks. Falls back to synthesis if missing."""
    global _KEY_BANK
    if _KEY_BANK is not None and _KEY_BANK[0] == sr:
        return _KEY_BANK[1]
    bank = []
    if os.path.isdir(_SFX_DIR):
        for name in sorted(os.listdir(_SFX_DIR)):
            if not (name.startswith("key-") and name.endswith(".wav")):
                continue
            path = os.path.join(_SFX_DIR, name)
            try:
                with wave.open(path, "rb") as w:
                    ch, sw, file_sr = w.getnchannels(), w.getsampwidth(), w.getframerate()
                    raw = w.readframes(w.getnframes())
                if sw != 2:
                    continue
                x = np.frombuffer(raw, np.int16).astype(np.float32) / 32767.0
                if ch > 1:
                    x = x.reshape(-1, ch).mean(axis=1)
                if file_sr != sr and len(x) > 1:
                    n = int(round(len(x) * sr / file_sr))
                    x = np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x).astype(np.float32)
                if len(x):
                    bank.append(x)
            except Exception:
                continue
    _KEY_BANK = (sr, bank)
    return bank

_MOUSE_BANK = None

def _read_wav_mono(path, sr):
    with wave.open(path, "rb") as w:
        ch, sw, file_sr = w.getnchannels(), w.getsampwidth(), w.getframerate()
        raw = w.readframes(w.getnframes())
    if sw != 2:
        return None
    x = np.frombuffer(raw, np.int16).astype(np.float32) / 32767.0
    if ch > 1:
        x = x.reshape(-1, ch).mean(axis=1)
    if file_sr != sr and len(x) > 1:
        n = int(round(len(x) * sr / file_sr))
        x = np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x).astype(np.float32)
    return x if len(x) else None

def _load_mouse_bank(sr=44100):
    """Real mouse clicks (press and release), separate from keyboard samples."""
    global _MOUSE_BANK
    if _MOUSE_BANK is not None and _MOUSE_BANK[0] == sr:
        return _MOUSE_BANK[1]
    bank = []
    if os.path.isdir(_SFX_DIR):
        for name in sorted(os.listdir(_SFX_DIR)):
            if not (name.startswith("mouse-") and name.endswith(".wav")):
                continue
            try:
                x = _read_wav_mono(os.path.join(_SFX_DIR, name), sr)
            except Exception:
                x = None
            if x is not None:
                bank.append(x)
    _MOUSE_BANK = (sr, bank)
    return bank

def sampled_click(sr=44100, rng=None, kind="mouse"):
    """Mouse clicks use a real mouse recording. Typing uses Topre electrostatic capacitive keystrokes."""
    rng = rng or np.random.default_rng(11)
    if kind == "mouse":
        bank = _load_mouse_bank(sr)
        if not bank:
            bank = _load_key_bank(sr)
        if not bank:
            return None
        sig = bank[0].copy()
    else:
        bank = _load_key_bank(sr)
        if not bank:
            return None
        sig = bank[int(rng.integers(0, len(bank)))].copy()
        sig *= float(rng.uniform(0.94, 1.05))
    peak = float(np.max(np.abs(sig))) or 1.0
    return sig / peak

def sfx_track(total, events, sr=44100, gain=1.0, clicks=True):
    """events: (kind, out_time[, out_end]); kind in click|typing|page."""
    n = int(total * sr) + sr
    mix = np.zeros(n, np.float32)
    rng = np.random.default_rng(11)
    def add(sig, at, g):
        i = int(max(0.0, at) * sr)
        if i >= n: return
        j = min(n, i + len(sig))
        mix[i:j] += sig[: j - i] * g
    for ev in events:
        kind, at = ev[0], ev[1]
        if kind == "click" and clicks:
            sampled = sampled_click(sr, rng, "mouse")
            if sampled is not None:
                add(sampled, at, 0.42 * gain)
            else:
                lt = np.arange(int(0.06 * sr)) / sr
                click = (np.sin(2 * np.pi * 1800 * lt) * 0.6 + rng.normal(0, 0.3, len(lt))) * np.exp(-lt / 0.012)
                add(click, at, 0.30 * gain)
        elif kind == "typing":
            end = ev[2]
            tt = at
            while tt < end:
                sampled = sampled_click(sr, rng, "key")
                if sampled is not None:
                    add(sampled, tt, rng.uniform(0.28, 0.40) * gain)
                else:
                    add(_key_tick(sr, rng, rng.random() < 0.12), tt, rng.uniform(0.16, 0.24) * gain)
                tt += rng.uniform(0.075, 0.14)
        elif kind == "page":
            add(_whoosh(sr), at - 0.12, 0.16 * gain)
    return mix[: int(total * sr)]

def read_audio_mono(path, sr=44100):
    tmp = path + ".rd.wav"
    subprocess.check_call(["ffmpeg", "-v", "error", "-y", "-i", path, "-ac", "1", "-ar", str(sr), "-f", "wav", tmp])
    with wave.open(tmp, "rb") as w:
        data = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32767.0
    os.remove(tmp)
    return data

def write_wav_stereo(path, mono, sr=44100):
    peak = float(np.max(np.abs(mono))) if len(mono) else 0.0
    if peak > 0.98: mono = mono / peak * 0.98
    pcm = (mono * 32767).astype(np.int16)
    with wave.open(path, "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(sr)
        w.writeframes(np.repeat(pcm[:, None], 2, axis=1).tobytes())

# ---------------------------------------------------------------- narration + TTS
def is_cjk(s): return any(ord(c) > 0x2E80 for c in s)

def spoken(text):
    t = text.strip()
    if t and t[-1] not in ".!?。！？":
        t += "。" if is_cjk(t) else "."
    return t

def narration_script(tl, include_scenes=True):
    """Spoken lines from the recorded timeline: captions, plus scene cards."""
    ev = tl["events"]
    lines = []
    for e in ev:
        if e["type"] == "caption" and e.get("text"):
            lines.append({"kind": "caption", "text": e["text"], "speech": spoken(e["text"]), "src_t": e["t"],
                          "keywords": e.get("keywords")})
        elif include_scenes and e["type"] == "scene" and e.get("title"):
            sep = "。" if is_cjk(e["title"]) else ". "
            txt = e["title"] + (sep + e["subtitle"] if e.get("subtitle") else "")
            lines.append({"kind": "scene", "text": txt, "speech": spoken(txt), "src_t": e["t"]})
    for i, l in enumerate(lines): l["id"] = i
    return lines

def find_tts(engine="auto"):
    home_bin = os.path.expanduser("~/.local/bin")
    local_edge = os.path.join(home_bin, "edge-tts")
    cands = {
        "edge-tts": shutil.which("edge-tts") or (local_edge if os.path.exists(local_edge) else None),
        "espeak-ng": shutil.which("espeak-ng") or shutil.which("espeak"),
    }
    if engine and engine != "auto":
        return engine, cands.get(engine)
    for k in ("edge-tts", "espeak-ng"):
        if cands[k]: return k, cands[k]
    return None, None

def tts_say(engine, exe, text, out_path, voice=None, rate=None):
    if engine == "edge-tts":
        v = voice or ("zh-CN-XiaoxiaoNeural" if is_cjk(text) else "en-US-JennyNeural")
        cmd = [exe, "--voice", v, "--text", text, "--write-media", out_path]
        if rate: cmd += ["--rate", rate]
    elif engine == "espeak-ng":
        v = voice or ("zh" if is_cjk(text) else "en-us")
        cmd = [exe, "-v", v, "-w", out_path, text]
    else:
        raise RuntimeError("unknown TTS engine " + str(engine))
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if r.returncode != 0 or not os.path.exists(out_path) or os.path.getsize(out_path) < 200:
        raise RuntimeError("TTS failed (%s): %s" % (engine, (r.stderr or r.stdout).strip()[-400:]))
    return out_path

def synthesize_lines(lines, work_dir, engine="auto", voice=None, rate=None):
    name, exe = find_tts(engine)
    if not exe:
        raise RuntimeError("voice-over requested but no TTS engine is available. Install one, e.g. "
                           "uv tool install edge-tts  (or pip install edge-tts; free Microsoft neural voices), "
                           "or apt-get install espeak-ng. No audio was faked.")
    os.makedirs(work_dir, exist_ok=True)
    sr = 44100
    for l in lines:
        h = hashlib.sha1((name + "|" + str(voice) + "|" + str(rate) + "|" + l["speech"]).encode()).hexdigest()[:12]
        p = os.path.join(work_dir, "line_%02d_%s.%s" % (l["id"], h, "mp3" if name == "edge-tts" else "wav"))
        if not os.path.exists(p):
            tts_say(name, exe, l["speech"], p, voice, rate)
        a = read_audio_mono(p, sr)
        idx = np.where(np.abs(a) > 0.012)[0]
        if len(idx):
            a = a[max(0, idx[0] - int(0.02 * sr)): min(len(a), idx[-1] + int(0.06 * sr))]
        l["audio"] = p
        l["samples"] = a
        l["dur"] = len(a) / sr
    return name
