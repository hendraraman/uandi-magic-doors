"""Magic Doors pronunciation service: Pronunciada (offline, ONNX) behind a tiny local HTTP API.

Started by the app's Node server. Prints "READY <port>" on stdout once the model is loaded.
POST /score  {audio: base64 float32 16 kHz mono, word, gb: [phones], accents: ["gb","us"], strictness}
GET  /health
"""
from __future__ import annotations

import base64
import faulthandler
import json
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

faulthandler.enable()


def log(msg):
    print(msg, file=sys.stderr, flush=True)


log("start")
if getattr(sys, "frozen", False) and os.name == "nt":
    # Windows ships an older onnxruntime.dll in System32 that the frozen app would otherwise pick up (and crash
    # on). Load the bundled one first, by full path; later loads by name reuse it.
    import ctypes

    _ort = os.path.join(getattr(sys, "_MEIPASS", os.path.dirname(sys.executable)), "onnxruntime", "capi")
    if os.path.isdir(_ort):
        os.add_dll_directory(_ort)
        ctypes.WinDLL(os.path.join(_ort, "onnxruntime.dll"))
import numpy as np
log("numpy ok")

HERE = os.path.dirname(os.path.abspath(sys.executable if getattr(sys, "frozen", False) else __file__))
# bundled model folder next to the service (packaged app) unless the caller chose one
os.environ.setdefault("PRONUNCIADA_CACHE", os.path.join(HERE, "models"))

import pronunciada  # noqa: E402
log("pronunciada ok")
from pronunciada.text import _eu_common as C  # noqa: E402
from pronunciada.text import ipa as I  # noqa: E402
from pronunciada.text.en import build as build_en  # noqa: E402

PRECISION = os.environ.get("MAGICDOORS_PRECISION", "q4")
_scorers: dict[str, "pronunciada.Scorer"] = {}
_lock = threading.Lock()
g2p_us = build_en()          # stock (US, CMUdict) front-end
g2p_gb = build_en()          # same rules, British pronunciations swapped in per word
log("g2p ok")
_gb_over: dict[str, list[str]] = {}
_orig_lookup = g2p_gb.lookup


def _gb_lookup(w: str):
    if w in _gb_over:
        return [_gb_over[w]]
    return _orig_lookup(w)


g2p_gb.lookup = _gb_lookup


def scorer(precision: str = PRECISION):
    if precision not in _scorers:
        _scorers[precision] = pronunciada.Scorer("en", precision=precision, threads=max(1, (os.cpu_count() or 2) // 2))
    return _scorers[precision]


def _clean_phone(p: str) -> str | None:
    stress = p[-1] if p[-1] in "012" else ""
    base = p[:-1] if stress else p
    base = I.normalize(base.replace("ɡ", "ɡ"))
    if not base or not I.is_valid(base):
        return None
    return base + stress


def reference(text: str, accent: str, gb: list[str] | None, gb_map: dict | None = None):
    """A word or a whole sentence. British phones come as `gb` (one word) or `gb_map` ({word: phones}, sentences)."""
    if accent == "gb" and (gb or gb_map):
        over = dict(gb_map or {})
        if gb:
            over[text.lower().strip()] = gb
        changed = False
        for w, ph in over.items():
            phones = [q for q in (_clean_phone(p) for p in ph) if q]
            if phones and _gb_over.get(w) != phones:
                _gb_over[w] = phones
                changed = True
        if changed:
            g2p_gb._cache.cache_clear()
        return g2p_gb(text)
    return g2p_us(text)


def word_json(w):
    return {
        "text": w.text,
        "prob": float(w.prob),
        "sounds": None if w.sounds_prob is None else float(w.sounds_prob),
        "stress": None if w.stress_prob is None else float(w.stress_prob),
        "present": None if w.present_prob is None else float(w.present_prob),
        "omitted": bool(w.omitted),
        "phones": [{"ipa": p.ipa, "prob": float(p.prob), "heard": p.heard, "start": float(p.start), "end": float(p.end), "llr": float((p.features or {}).get("llr_sub", 0.0))} for p in w.phones],
        "syllables": [{"text": s.text, "start": float(s.start), "end": float(s.end), "stress_prob": s.stress_prob} for s in w.syllables],
    }


def result_json(res, accent: str):
    if not res.words:
        return {"prob": 0.0, "accent": accent, "words": []}
    first = word_json(res.words[0])
    many = len(res.words) > 1
    return {
        **first,
        "accent": accent,
        # one word: that word's probability; a sentence: the calibrated whole-utterance probability
        "prob": float(res.prob) if many else first["prob"],
        "sentence": float(res.prob),
        "fluency": None if res.fluency is None else float(res.fluency),
        "completeness": None if res.completeness is None else float(res.completeness),
        "words": [word_json(w) for w in res.words] if many else [],
        "timing_ms": {k: round(float(v), 1) for k, v in (res.timing_ms or {}).items()},
    }


def score(req: dict):
    pcm = np.frombuffer(base64.b64decode(req["audio"]), dtype=np.float32).copy()
    word = req["word"]
    strictness = float(req.get("strictness", 0.5))
    accents = req.get("accents") or ["gb"]
    sc = scorer(req.get("precision") or PRECISION)
    out, contrast = [], []
    with _lock:
        for accent in accents:
            ref = reference(word, accent, req.get("gb"), req.get("gbMap"))
            res = sc.score(pcm, ref, strictness=strictness)
            out.append(result_json(res, accent))
            # twin doors: how much does the same recording sound like the other word?
            if req.get("contrast"):
                cref = reference(req["contrast"], accent, req.get("contrastGb"))
                cres = sc.score(pcm, cref, strictness=strictness)
                cw = cres.words[0] if cres.words else None
                contrast.append({"accent": accent, "prob": float(cres.prob),
                                 "phones": [{"ipa": p.ipa, "prob": float(p.prob), "llr": float((p.features or {}).get("llr_sub", 0.0))} for p in (cw.phones if cw else [])]})
    best = max(out, key=lambda r: r["prob"])
    r = {"best": best, "all": out}
    if contrast:
        r["contrast"] = max(contrast, key=lambda c: c["prob"])
    return r


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):  # quiet
        pass

    def _send(self, code: int, obj):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            return self._send(200, {"ok": True, "precision": PRECISION, "version": pronunciada.__version__})
        self._send(404, {"error": "unknown"})

    def do_POST(self):
        try:
            n = int(self.headers.get("Content-Length", "0"))
            req = json.loads(self.rfile.read(n).decode("utf-8"))
            if self.path == "/check":
                # is each word in the pronunciation dictionary? (False = a typo or a made-up word, probably)
                out = []
                for w in req.get("words", [])[:60]:
                    parts = [x for x in str(w).lower().replace("-", " ").split() if x]
                    ok = bool(parts)
                    for x in parts:
                        try:
                            prons, oov, _ = g2p_us._cache(x.strip("'"))
                            ok = ok and bool(prons) and not oov
                        except Exception:
                            ok = False
                    out.append(ok)
                return self._send(200, {"known": out})
            if self.path == "/score":
                t = time.perf_counter()
                r = score(req)
                r["ms"] = round((time.perf_counter() - t) * 1000)
                return self._send(200, r)
            self._send(404, {"error": "unknown"})
        except Exception as e:  # report, keep serving
            self._send(500, {"error": f"{type(e).__name__}: {e}"})


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 0
    scorer()  # load the model before saying READY
    log("model ok")
    # warm-up pass so the first child does not wait
    scorer().score(np.zeros(16000, dtype=np.float32) + 1e-4, "hello")
    srv = HTTPServer(("127.0.0.1", port), Handler)
    print(f"READY {srv.server_address[1]}", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
