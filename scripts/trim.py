#!/usr/bin/env python3
"""trim.py — P0 smart trim: find dead time in a raw capture (blank loading, network
waits, idle pauses) and speed through it in the render time map.

The plan is a list of source-time spans with a playback speed:
  {"src0": 10.3, "src1": 11.5, "speed": 4.0, "reason": "idle"}
Spans not listed play at 1x. Static spans (screen unchanged) are sped up a lot,
which looks like a jump cut; spans where the page keeps animating (spinners,
skeletons) are only sped up moderately so the wait still reads as a wait.

The plan is written to <capture>/trim.json so it can be inspected. Re-renders
recompute it deterministically from raw.webm + timeline.json.
"""
import json, os, subprocess
import numpy as np

ANALYSIS_FPS = 10
AW, AH = 288, 180

DEFAULTS = {
    "minIdle": 0.55,        # idle runs shorter than this are left alone
    "keepLead": 0.25,      # keep this much 1x at the start of an idle run
    "keepTail": 0.15,      # keep this much 1x at the end of an idle run
    "staticSpeed": 6.0,    # base speed for a frozen screen
    "motionSpeed": 3.0,    # speed while the page animates but nothing happens (spinner)
    "loadingSpeed": 4.0,   # speed for blank / loading screens
    "maxStaticOut": 0.3,   # a sped-up static stretch lasts at most this long in the output
    "captionMin": 1.4,     # captions stay on screen at least this long (output seconds)
    "captionPerChar": 0.045,
    "captionMax": 2.6,
    "endKeep": 0.9,        # keep this much of the final hold
    "settle": 0.3,         # time after the last visible change before a moment counts as idle
}


def _decode(raw):
    cmd = ["ffmpeg", "-v", "error", "-i", raw, "-vf",
           f"fps={ANALYSIS_FPS},scale={AW}:{AH},format=gray", "-f", "rawvideo", "-"]
    buf = subprocess.check_output(cmd)
    n = len(buf) // (AW * AH)
    return np.frombuffer(buf[: n * AW * AH], np.uint8).reshape(n, AH, AW).astype(np.float32)


def _cursor_moving(tl, times):
    cur = [(e["t"], e["x"], e["y"]) for e in tl["events"] if e["type"] == "cursor"]
    moving = np.zeros(len(times), bool)
    if len(cur) < 2:
        return moving
    ct = np.array([c[0] for c in cur])
    cx = np.array([c[1] for c in cur])
    cy = np.array([c[2] for c in cur])
    dt = np.diff(ct)
    dist = np.hypot(np.diff(cx), np.diff(cy))
    mv_t = ct[1:][(dist > 1.5) & (dt < 0.5)]
    for mt in mv_t:
        moving |= np.abs(times - mt) <= 0.1
    return moving


def _typing_intervals(tl):
    out, start = [], None
    for e in tl["events"]:
        if e["type"] != "typing":
            continue
        if e.get("state") == "start":
            start = e["t"]
        elif start is not None:
            out.append((start, e["t"]))
            start = None
    return out


def analyze(capture, tl, opts=None):
    o = dict(DEFAULTS)
    if opts:
        o.update(opts)
    raw = os.path.join(capture, "raw.webm")
    frames = _decode(raw)
    n = len(frames)
    times = np.arange(n) / ANALYSIS_FPS
    dur = float(tl.get("duration", tl["events"][-1]["t"]))
    ev = tl["events"]

    diff = np.zeros(n)
    chg = np.zeros(n)
    for i in range(1, n):
        d = np.abs(frames[i] - frames[i - 1])
        diff[i] = d.mean()
        chg[i] = (d > 12).mean() * 100
    visual = (diff > 0.25) | (chg > 0.2)
    last_change = np.full(n, -1e9)
    lc = -1e9
    for i in range(n):
        if visual[i]:
            lc = times[i]
        last_change[i] = lc

    moving = _cursor_moving(tl, times)
    std = frames.reshape(n, -1).std(axis=1)
    blank = std < 6.0
    typing = _typing_intervals(tl)
    scenes = [e["t"] for e in ev if e["type"] == "scene"]
    cuts = [e["t"] for e in ev if e["type"] == "cut"]

    # pending network requests sampled by the recorder (captureVersion >= 2)
    pending = np.zeros(n, bool)
    for a in tl.get("activity") or []:
        if a.get("pendingRequests", 0) > 0 or a.get("readyState") == "loading":
            j = int(round(a["t"] * ANALYSIS_FPS))
            for k in range(max(0, j - 1), min(n, j + 2)):
                pending[k] = True

    step = 1.0 / ANALYSIS_FPS
    active = np.zeros(n, bool)
    for i in range(n):
        t = times[i]
        if t > dur:
            active[i] = True
            continue
        if moving[i]:
            active[i] = True
        # pending requests do not make a moment active; they label it as a network wait
        if any(a - 0.05 <= t <= b + 0.25 for a, b in typing):
            active[i] = True
        if last_change[i] > t - o["settle"] - step:
            active[i] = True
    # keep clicks, keys, scrolls and explicit hovers at normal speed
    for e in ev:
        if e["type"] in ("click", "key", "scroll", "cut"):
            active |= (times >= e["t"] - 0.1) & (times <= e["t"] + 0.45)
        if e["type"] == "hover" and e.get("kind") == "hover":
            active |= (times >= e["t"] - e.get("dwellMs", 200) / 1000.0) & (times <= e["t"] + 0.3)

    runs = []
    i = 0
    while i < n:
        if active[i] or times[i] > dur:
            i += 1
            continue
        j = i
        while j + 1 < n and not active[j + 1] and times[j + 1] <= dur:
            j += 1
        runs.append((times[i], min(dur, times[j] + step), i, j))
        i = j + 1

    # caption windows (source time), same rule as the renderer
    caps = []
    for k, e in enumerate(ev):
        if e["type"] != "caption":
            continue
        end_t = dur
        for e2 in ev[k + 1:]:
            if e2["type"] in ("caption", "scene"):
                end_t = e2["t"]
                break
        caps.append({"text": e["text"], "t0": e["t"], "t1": max(e["t"] + 0.8, end_t)})

    # split idle runs at scene cards / cuts instead of dropping them
    split_runs = []
    for a, b, i0, i1 in runs:
        pts = [a] + sorted(s for s in scenes + cuts if a < s < b) + [b]
        for x, y in zip(pts, pts[1:]):
            split_runs.append((x, y, int(round(x * ANALYSIS_FPS)), max(int(round(x * ANALYSIS_FPS)), int(round(y * ANALYSIS_FPS)) - 1)))
    runs = split_runs

    cands = []
    for a, b, i0, i1 in runs:
        i1 = min(i1, n - 1)
        if b - a < o["minIdle"]:
            continue
        a2, b2 = a + o["keepLead"], b - o["keepTail"]
        if b >= dur - 0.05:
            b2 = min(b2, dur - o["endKeep"])
        if b2 - a2 < 0.25:
            continue
        seg_blank = bool(blank[i0:i1 + 1].mean() > 0.6)
        motion = bool(visual[i0 + 1:i1 + 1].any())
        net = bool(pending[i0:i1 + 1].any())
        if seg_blank:
            speed, reason = o["loadingSpeed"], "blank-loading"
        elif net:
            speed, reason = o["motionSpeed"] if motion else o["staticSpeed"], "network-wait"
        elif motion:
            speed, reason = o["motionSpeed"], "waiting"
        else:
            speed, reason = o["staticSpeed"], "idle"
        length = b2 - a2
        if reason in ("idle", "network-wait") and not motion and length / speed > o["maxStaticOut"]:
            speed = length / o["maxStaticOut"]
        cands.append({"src0": float(a2), "src1": float(b2), "speed": float(speed), "reason": reason})

    def out_len_between(t0, t1, spans):
        total = max(0.0, t1 - t0)
        for s in spans:
            a, b = max(t0, s["src0"]), min(t1, s["src1"])
            if b > a:
                total -= (b - a) * (1 - 1 / s["speed"])
        return total

    # caption readability: every caption stays on screen long enough (output time)
    for c in caps:
        chars = len(c["text"].strip())
        need = min(c["t1"] - c["t0"], min(o["captionMax"], o["captionMin"] + o["captionPerChar"] * max(0, chars - 12)))
        guard = 0
        while out_len_between(c["t0"], c["t1"], cands) < need - 1e-6 and guard < 300:
            guard += 1
            overlapping = [s for s in cands if s["src1"] > c["t0"] and s["src0"] < c["t1"] and s["speed"] > 1.0]
            if not overlapping:
                break
            deficit = need - out_len_between(c["t0"], c["t1"], cands)
            s = max(overlapping, key=lambda s: s["src1"] - s["src0"])
            overlap = min(c["t1"], s["src1"]) - max(c["t0"], s["src0"])
            give = deficit / max(1 - 1 / s["speed"], 1e-6)
            if give >= overlap - 0.05:
                # not enough: play this overlap at 1x by shrinking the span away from the caption
                if s["src0"] >= c["t0"] and s["src1"] <= c["t1"]:
                    s["speed"] = 1.0
                elif s["src1"] > c["t1"]:
                    s["src0"] = max(s["src0"], c["t1"])
                else:
                    s["src1"] = min(s["src1"], c["t0"])
            else:
                s["src1"] = max(s["src0"] + 0.1, s["src1"] - give)
        cands = [s for s in cands if s["speed"] > 1.01 and s["src1"] - s["src0"] > 0.15]

    spans = [{"src0": round(s["src0"], 3), "src1": round(s["src1"], 3),
              "speed": round(s["speed"], 3), "reason": s["reason"]} for s in cands]
    saved = sum((s["src1"] - s["src0"]) * (1 - 1 / s["speed"]) for s in spans)
    caption_report = []
    for c in caps:
        caption_report.append({"text": c["text"], "srcDuration": round(c["t1"] - c["t0"], 3),
                               "outDuration": round(out_len_between(c["t0"], c["t1"], spans), 3)})
    return {
        "version": 1,
        "rawDuration": round(dur, 3),
        "trimmedContentDuration": round(dur - saved, 3),
        "savedSeconds": round(saved, 3),
        "spans": spans,
        "captions": caption_report,
        "options": o,
    }


# ---------------------------------------------------------------- time map helpers
def _spans_for(piece):
    return piece.get("speeds") or []


def piece_out_length(p):
    length = p["src1"] - p["src0"]
    for s in _spans_for(p):
        a, b = max(p["src0"], s["src0"]), min(p["src1"], s["src1"])
        if b > a:
            length -= (b - a) * (1 - 1 / s["speed"])
    length += sum(d for _, d in p["pads"])
    return length


def relayout(segs):
    t = 0.0
    for s in segs:
        length = s["t1"] - s["t0"]
        if s["kind"] == "content":
            length = piece_out_length(s["piece"])
        s["t0"], s["t1"] = t, t + length
        t += length
    return t


def apply_trim(segs, plan):
    """Attach speed spans to content pieces and lay segments out again."""
    spans = plan.get("spans", [])
    for s in segs:
        if s["kind"] == "content":
            p = s["piece"]
            p["speeds"] = [x for x in spans if x["src1"] > p["src0"] and x["src0"] < p["src1"]]
    return relayout(segs)


def has_speeds(segs):
    return any(s["kind"] == "content" and s["piece"].get("speeds") for s in segs)


def _pieces(p):
    bounds = {p["src0"], p["src1"]}
    for s in _spans_for(p):
        bounds.add(min(max(s["src0"], p["src0"]), p["src1"]))
        bounds.add(min(max(s["src1"], p["src0"]), p["src1"]))
    bs = sorted(bounds)
    out = []
    for a, b in zip(bs, bs[1:]):
        if b - a <= 1e-9:
            continue
        mid = (a + b) / 2
        sp = 1.0
        for s in _spans_for(p):
            if s["src0"] <= mid < s["src1"]:
                sp = max(float(s["speed"]), 1e-3)
        out.append((a, b, sp))
    return out


def src_time_at(seg, out_t, legacy):
    p = seg["piece"]
    if not _spans_for(p):
        return legacy(seg, out_t)
    remaining = out_t - seg["t0"]
    pads = sorted(p["pads"])
    pi = 0
    for a, b, sp in _pieces(p):
        cur = a
        while True:
            nxt = pads[pi] if pi < len(pads) and pads[pi][0] <= b + 1e-9 else None
            if nxt is not None and nxt[0] >= cur - 1e-9:
                pt, d = nxt
                span = (pt - cur) / sp
                if remaining <= span:
                    return cur + remaining * sp
                remaining -= span
                if remaining <= d:
                    return pt
                remaining -= d
                cur = pt
                pi += 1
                continue
            if nxt is not None:
                pi += 1
                continue
            span = (b - cur) / sp
            if remaining <= span:
                return cur + remaining * sp
            remaining -= span
            break
    return p["src1"]


def output_time_of_src(segs, src_t, legacy):
    if not has_speeds(segs):
        return legacy(segs, src_t)
    for s in segs:
        if s["kind"] == "content":
            p = s["piece"]
            if p["src0"] - 1e-6 <= src_t <= p["src1"] + 1e-6:
                acc = 0.0
                for a, b, sp in _pieces(p):
                    if src_t >= b:
                        acc += (b - a) / sp
                    else:
                        acc += max(0.0, src_t - a) / sp
                        break
                acc += sum(d for (pt, d) in p["pads"] if pt <= src_t)
                return s["t0"] + acc
    return None
