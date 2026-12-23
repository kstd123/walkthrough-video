"""i18n.py — offline caption / card translation for multi-language re-renders (no re-recording).

Resolution order for every text, for a target language:
  1. user translations file (--translations file.json):
       {"zh": {"Source text": "译文"}, "ja": {...}}        (per language)
       or {"Source text": {"zh": "译文", "ja": "..."}}      (per phrase)
  2. timeline.meta.i18n (same formats; copied from storyboard.i18n at record time if present)
  3. external hook: env WALKTHROUGH_TRANSLATE_CMD, run as a shell command; it receives
       {"source": "en", "target": "zh", "texts": [...]} on stdin and must print
       {"translations": [...]} (same order; null/"" = not translated) or a JSON list.
  4. built-in phrase dictionary scripts/i18n/phrases.json (fallback; sample captions + common UI phrases)
  5. otherwise the source text is kept and reported as untranslated.

No paid API is required. Quality of 1-3 depends on what the user supplies; 4 is
hand-written for the sample and generic phrases only.
"""
import json, os, re, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
LANGS = ("en", "zh", "ja", "es")
ALIASES = {"zh-cn": "zh", "zh-hans": "zh", "cn": "zh", "chinese": "zh", "jp": "ja", "japanese": "ja",
           "en-us": "en", "en-gb": "en", "english": "en", "es-es": "es", "spanish": "es", "es-419": "es"}


def norm_lang(code):
    c = str(code).strip().lower()
    c = ALIASES.get(c, c)
    return c


def _norm(s):
    return re.sub(r"\s+", " ", str(s)).strip()


def _lookup_table(table, lang, text):
    if not isinstance(table, dict):
        return None
    # per-language form
    per = table.get(lang)
    if isinstance(per, dict):
        for k, v in per.items():
            if _norm(k) == _norm(text) and isinstance(v, str) and v.strip():
                return v
    # per-phrase form
    for k, v in table.items():
        if _norm(k) == _norm(text) and isinstance(v, dict):
            tv = v.get(lang)
            if isinstance(tv, str) and tv.strip():
                return tv
    return None


class Translator:
    def __init__(self, lang, source_lang="en", translations_file=None, meta_i18n=None, log=None):
        self.lang = norm_lang(lang)
        self.source_lang = norm_lang(source_lang)
        self.log = log or (lambda m: print(m, file=sys.stderr))
        self.user = json.load(open(translations_file)) if translations_file else None
        self.meta = meta_i18n
        d = json.load(open(os.path.join(HERE, "i18n", "phrases.json")))
        self.dict = d.get("phrases", {})
        self.dict_source = d.get("sourceLang", "en")
        self.report = {}  # text -> {"text":..., "via":...}
        self._hook_cache = {}
        self.hook_used = False

    def _hook(self, texts):
        cmd = os.environ.get("WALKTHROUGH_TRANSLATE_CMD")
        todo = [t for t in texts if t not in self._hook_cache]
        if not cmd or not todo:
            return
        try:
            r = subprocess.run(cmd, shell=True, input=json.dumps({"source": self.source_lang, "target": self.lang, "texts": todo}),
                               capture_output=True, text=True, timeout=600)
            out = json.loads(r.stdout)
            lst = out.get("translations") if isinstance(out, dict) else out
            for t, v in zip(todo, lst or []):
                self._hook_cache[t] = v if isinstance(v, str) and v.strip() else None
            self.hook_used = True
        except Exception as e:
            self.log(f"[i18n] translation hook failed: {e}")
            for t in todo:
                self._hook_cache[t] = None

    def translate_all(self, texts):
        texts = [t for t in dict.fromkeys(texts) if t]
        if self.lang != self.source_lang:
            missing = [t for t in texts if not (_lookup_table(self.user, self.lang, t) or _lookup_table(self.meta, self.lang, t))]
            self._hook(missing)
        return {t: self.translate(t) for t in texts}

    def translate(self, text):
        if text is None or text == "":
            return text
        if self.lang == self.source_lang:
            self.report[text] = {"text": text, "via": "source"}
            return text
        for table, via in ((self.user, "translations-file"), (self.meta, "storyboard-i18n")):
            v = _lookup_table(table, self.lang, text)
            if v:
                self.report[text] = {"text": v, "via": via}
                return v
        v = self._hook_cache.get(text)
        if v:
            self.report[text] = {"text": v, "via": "hook"}
            return v
        if self.source_lang == self.dict_source:
            v = _lookup_table(self.dict, self.lang, text)
            if v:
                self.report[text] = {"text": v, "via": "builtin-dictionary"}
                return v
        if re.fullmatch(r"\S*\.[a-z]{2,}(/\S*)?", _norm(text)) or _norm(text).startswith(("http://", "https://")):
            self.report[text] = {"text": text, "via": "kept-url"}
            return text
        self.report[text] = {"text": text, "via": "untranslated"}
        return text

    def summary(self):
        vias = {}
        for r in self.report.values():
            vias[r["via"]] = vias.get(r["via"], 0) + 1
        return {"lang": self.lang, "sourceLang": self.source_lang, "via": vias,
                "untranslated": [k for k, r in self.report.items() if r["via"] == "untranslated"],
                "entries": self.report}
