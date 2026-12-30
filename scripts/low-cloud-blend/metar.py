"""Truth from one airport report: four cloud layers plus fog read from the raw METAR (plan section 3)."""
from __future__ import annotations

import re

LOW_BASE_M = 1500
BROKEN_OKTAS = 5
FOG_VIS_M = 1000

_TREND = re.compile(r"\s(TEMPO|BECMG|RMK|NOSIG)\b.*$")
_VV = re.compile(r"^VV(\d{3}|///)$")
_VIS = re.compile(r"^(\d{4})(NDV)?$")
_VIS_DIR = re.compile(r"^\d{4}(N|NE|E|SE|S|SW|W|NW)$")
_WIND = re.compile(r"(KT|MPS)$")
_NONE_WORDS = {"CAVOK", "NSC", "NCD", "SKC", "CLR"}


def body_tokens(rem: str):
    """Observation part of the report: trend and remarks cut off."""
    return _TREND.sub("", " " + (rem or "").strip().rstrip("=")).split()


def visibility_m(tokens):
    """Prevailing visibility in metres: the first 4-digit group after the wind; None if absent.

    A directional minimum ("0600E") is not the prevailing visibility and is skipped.
    """
    start = next((i + 1 for i, t in enumerate(tokens) if _WIND.search(t)), None)
    if start is None:
        return None
    for tok in tokens[start:]:
        if tok == "CAVOK":
            return 10000
        m = _VIS.match(tok)
        if m:
            return int(m.group(1))
        if _VIS_DIR.match(tok):
            continue
    return None


def fog_in(tokens) -> bool:
    """Vertical visibility reported, or under 1 km with FG (not MIFG, BCFG, PRFG or VCFG)."""
    if any(_VV.match(t) for t in tokens):
        return True
    vis = visibility_m(tokens)
    return vis is not None and vis < FOG_VIS_M and any(t in ("FG", "FZFG", "+FG") for t in tokens)


def parse_layer(amount: str, base: str):
    """('BKN:07', '1402') -> ('BKN', 7, 1402.0); None for an empty column."""
    if not amount:
        return None
    code, _, oktas = amount.partition(":")
    try:
        height = float(base) if base not in (None, "") else None
    except ValueError:
        height = None
    return code, int(oktas) if oktas.isdigit() else 0, height


def truth(layers, rem: str):
    """Return dict(low, low_no_fog, fog); ``low`` None means no usable cloud group (drop the report).

    ``layers`` is a list of (amount, base) column strings. ``low_no_fog`` None means the report has no
    cloud information apart from fog.
    """
    parsed = [p for p in (parse_layer(a, b) for a, b in layers) if p]
    cloud = [p for p in parsed if p[0] != "VV"]
    tokens = body_tokens(rem)
    fog = fog_in(tokens) or any(p[0] == "VV" for p in parsed)
    nothing = bool(_NONE_WORDS.intersection(tokens))
    low_layer = any(o >= BROKEN_OKTAS and h is not None and h < LOW_BASE_M for _, o, h in cloud)
    low = True if fog else (low_layer if (cloud or nothing) else None)
    low_no_fog = low_layer if (cloud or nothing) else None
    return {"low": low, "low_no_fog": low_no_fog, "fog": fog}
