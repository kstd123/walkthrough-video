"""privacy_blur.py — blur sensitive regions recorded by the recorder (timeline.privacy.samples).

Boxes are in capture pixels (same space as the raw video). Each sample lists the
boxes visible at that moment; for a frame at time t we use the latest sample at or
before t (small tolerance), and blur those rectangles on the source frame before
the camera crop, so the blur follows zooms and pans.
"""
import bisect
from PIL import Image, ImageFilter


class PrivacyBlur:
    def __init__(self, tl, strength=1.0, pad=4):
        pr = tl.get("privacy") or {}
        self.samples = sorted(pr.get("samples") or [], key=lambda s: s["t"])
        self.times = [s["t"] for s in self.samples]
        self.strength = strength
        self.pad = pad
        self.frames_blurred = 0
        self.kinds = {}

    @property
    def active(self):
        return any(s["boxes"] for s in self.samples)

    def boxes_at(self, t):
        if not self.samples:
            return []
        i = bisect.bisect_right(self.times, t + 0.06) - 1
        if i < 0:
            i = 0
        boxes = list(self.samples[i]["boxes"])
        # be conservative around DOM changes: also cover boxes from the next sample
        # if it is close in time (element appears between samples)
        if i + 1 < len(self.samples) and self.samples[i + 1]["t"] - t < 0.25:
            boxes += self.samples[i + 1]["boxes"]
        return boxes

    def apply(self, img, t):
        boxes = self.boxes_at(t)
        if not boxes:
            return img
        W, H = img.size
        img = img.copy()
        done = set()
        for b in boxes:
            pad = max(self.pad, b["h"] * 0.12)
            x0 = max(0, int(b["x"] - pad)); y0 = max(0, int(b["y"] - pad))
            x1 = min(W, int(b["x"] + b["w"] + pad + 0.5)); y1 = min(H, int(b["y"] + b["h"] + pad + 0.5))
            if x1 - x0 < 2 or y1 - y0 < 2 or (x0, y0, x1, y1) in done:
                continue
            done.add((x0, y0, x1, y1))
            crop = img.crop((x0, y0, x1, y1))
            h = max(1, y1 - y0)
            # strong gaussian blur plus pixelation so glyphs cannot be recovered
            f = max(4, int(h / 3 * self.strength))
            small = crop.resize((max(1, crop.width // f), max(1, crop.height // f)), Image.BILINEAR)
            pix = small.resize(crop.size, Image.NEAREST)
            blurred = pix.filter(ImageFilter.GaussianBlur(radius=max(3.0, h * 0.22 * self.strength)))
            img.paste(blurred, (x0, y0))
            self.kinds[b.get("kind", "?")] = self.kinds.get(b.get("kind", "?"), 0) + 1
        self.frames_blurred += 1
        return img
