#!/usr/bin/env python3
"""Score the early-look check (docs/engineering/early-look-check-plan.md sections 3 to 5). Standard library only.

Classes are coded 0 = Promising/Good, 1 = Unclear/Middling, 2 = Grim/Bad, so a word's own outcome is its code
and the bad-way outcome is ``2 - code``. Missing is None.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import random
import sys
from datetime import date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Dict, List, NamedTuple, Optional, Tuple

sys.dont_write_bytecode = True
import fetch  # noqa: E402

GO, MARGINAL, STANDDOWN = "GO", "MARGINAL", "STANDDOWN"

# BriefingVerdictEvaluator thresholds (backend/.../service/BriefingVerdictEvaluator.java).
CLOUD_STANDDOWN = 80             # low > this: STANDDOWN
CLOUD_MARGINAL = 50              # low > this: MARGINAL
PRECIP_STANDDOWN = Decimal("2.0")
PRECIP_MARGINAL = Decimal("0.5")
VISIBILITY_STANDDOWN = 5000      # visibility < this
VISIBILITY_MARGINAL = 10000
HUMIDITY_MARGINAL = 90           # humidity > this
MID_CLOUD_STANDDOWN = 80         # mid >= this
MID_CLOUD_MARGINAL = 60          # mid >= this
BUILDING_TREND_MIN_PEAK = 40     # peak >= this and event > earliest
CLEAR_ALL_LAYERS_MAX = 15        # every layer < this
SUNWARD_CANVAS_MIN = 40          # sun-side mid or high >= this
HORIZON_CLOUD_STANDDOWN = 70     # sun-side low >= this
HORIZON_CLOUD_MARGINAL = 40

WORDS = ((0, "Promising"), (2, "Grim"))
OUTCOME_NAMES = {0: "Good", 2: "Bad"}
SCREEN = "screen"
DRAWS = 2000
BLOCK = 7
SEED = 20261231
MISSING_LIMIT = 0.10
LIFT_MIN = 0.15
PRECISION_MIN = 0.50
BAD_MAX = 0.25
USEFUL_MIN = 0.25
MIN_SHOWN = 20
BASE_MAX = 0.80
B_SHARE_RANGE = (0.25, 0.42)
EPS = 1e-9


class Sample(NamedTuple):
    """One answer: a target date, lead and place (region name or ``screen``)."""

    day: date
    lead: int
    region: str
    event: str
    fc: Optional[int]
    strict: Optional[int]
    persist: Optional[int]
    a: Optional[int]
    b: Optional[int]
    rollup: Optional[int]


# ---------------------------------------------------------------- rules

def find_best_index(times: List[datetime], target: datetime, event: str) -> int:
    """Port of ``TimeSlotUtils.findBestIndex``: sunset at or before, sunrise at or after, else nearest."""
    best, best_diff = -1, None
    for i, t in enumerate(times):
        diff = (target - t).total_seconds()
        valid = diff >= 0 if event == "sunset" else diff <= 0
        if valid and (best_diff is None or abs(diff) < best_diff):
            best, best_diff = i, abs(diff)
    if best == -1:
        best = min(range(len(times)), key=lambda i: abs((target - times[i]).total_seconds())) if times else 0
    return best


def event_hour(target: datetime, event: str) -> datetime:
    """The hour ``find_best_index`` picks from an hourly series around ``target``."""
    base = target.replace(minute=0, second=0, microsecond=0)
    window = [base + timedelta(hours=k) for k in range(-3, 5)]
    return window[find_best_index(window, target, event)]


def stamp(t: datetime) -> str:
    """Open-Meteo hourly timestamp."""
    return t.strftime("%Y-%m-%dT%H:%M")


def scaled_precip(value: float) -> Decimal:
    """``BigDecimal.valueOf(x).setScale(2, HALF_UP)``."""
    return Decimal(str(float(value))).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def determine_verdict(low: int, precip: Decimal, visibility: int, humidity: int) -> str:
    """Base check."""
    if low > CLOUD_STANDDOWN or precip > PRECIP_STANDDOWN or visibility < VISIBILITY_STANDDOWN:
        return STANDDOWN
    if (low > CLOUD_MARGINAL or precip > PRECIP_MARGINAL or visibility < VISIBILITY_MARGINAL
            or humidity > HUMIDITY_MARGINAL):
        return MARGINAL
    return GO


def judge(low: int, mid: int, high: int, precip: Decimal, visibility: int, humidity: int,
          trend: List[int], sun_low: int, sun_mid: Optional[int], sun_high: Optional[int]) -> str:
    """``BriefingSlotBuilder.judge`` without the tide override."""
    v = determine_verdict(low, precip, visibility, humidity)
    if mid >= MID_CLOUD_STANDDOWN:
        v = STANDDOWN
    elif mid >= MID_CLOUD_MARGINAL and v == GO:
        v = MARGINAL
    if v == GO and len(trend) >= 2 and max(trend) >= BUILDING_TREND_MIN_PEAK and trend[-1] > trend[0]:
        v = MARGINAL
    canvas = (sun_mid is not None and sun_high is not None and sun_low < CLEAR_ALL_LAYERS_MAX
              and max(sun_mid, sun_high) >= SUNWARD_CANVAS_MIN)
    if (v == GO and low < CLEAR_ALL_LAYERS_MAX and mid < CLEAR_ALL_LAYERS_MAX
            and high < CLEAR_ALL_LAYERS_MAX and not canvas):
        v = MARGINAL
    if sun_low >= HORIZON_CLOUD_STANDDOWN:
        return STANDDOWN
    if sun_low >= HORIZON_CLOUD_MARGINAL and v == GO:
        v = MARGINAL
    return v


class Series:
    """One coordinate's hourly values."""

    def __init__(self, hourly: dict):
        self.index = {t: i for i, t in enumerate(hourly.get("time") or [])}
        self.hourly = hourly

    def get(self, hour: str, var: str) -> Optional[float]:
        """The value at a timestamp, or None."""
        i = self.index.get(hour)
        values = self.hourly.get(var)
        if i is None or values is None or i >= len(values):
            return None
        return values[i]


def point_verdict(point: Optional[Series], sunward: Optional[Series], when: datetime) -> Optional[str]:
    """The verdict at one point for one event hour, or None when the point is missing."""
    if point is None or sunward is None:
        return None
    hour = stamp(when)
    low = point.get(hour, "cloud_cover_low")
    rain = point.get(hour, "precipitation")
    vis = point.get(hour, "visibility")
    hum = point.get(hour, "relative_humidity_2m")
    sun_low = sunward.get(hour, "cloud_cover_low")
    if None in (low, rain, vis, hum, sun_low):
        return None
    trend = []
    for back in (2, 1, 0):
        h = stamp(when - timedelta(hours=back))
        if h in point.index:
            value = point.get(h, "cloud_cover_low")
            if value is None:
                return None
            trend.append(value)
    mid = point.get(hour, "cloud_cover_mid")
    high = point.get(hour, "cloud_cover_high")
    return judge(low, 0 if mid is None else mid, 0 if high is None else high, scaled_precip(rain), int(vis),
                 hum, trend, sun_low, sunward.get(hour, "cloud_cover_mid"),
                 sunward.get(hour, "cloud_cover_high"))


def region_answer(verdicts: List[Optional[str]], strict: bool = False) -> Optional[int]:
    """Promising at 3 of 5 GO, Grim at 4 of 5 STANDDOWN (strict: 5 and 5); None unless all five present."""
    if len(verdicts) != 5 or None in verdicts:
        return None
    if verdicts.count(GO) >= (5 if strict else 3):
        return 0
    if verdicts.count(STANDDOWN) >= (5 if strict else 4):
        return 2
    return 1


def screen_answer(regions: List[Optional[int]]) -> Optional[int]:
    """Promising if any region is; Grim if all four are; None unless all four present."""
    if len(regions) != 4 or None in regions:
        return None
    if 0 in regions:
        return 0
    if all(r == 2 for r in regions):
        return 2
    return 1


def rollup_answer(verdicts: List[Optional[str]]) -> Optional[int]:
    """``BriefingVerdictEvaluator.rollUpVerdict`` (GO=0, MARGINAL=1, STANDDOWN=2)."""
    if not verdicts or None in verdicts:
        return None
    go, marginal = verdicts.count(GO), verdicts.count(MARGINAL)
    viable = go + marginal
    if viable == 0:
        return 2
    if go * 100 >= viable * 20:
        return 0
    return 1 if viable * 100 >= len(verdicts) * 20 else 2


def b_score(lows: List[Optional[float]], mids: List[Optional[float]], rains: List[Optional[float]],
            sun_low: Optional[float]) -> Optional[float]:
    """Outcome B region score; None when any low, rain or the sunward low is missing."""
    if len(lows) != 5 or None in lows or None in rains or sun_low is None:
        return None
    wet = sum(1 for m, r in zip(mids, rains)
              if scaled_precip(r) > PRECIP_MARGINAL or (m or 0) >= MID_CLOUD_STANDDOWN)
    if wet >= 3:
        return 0.0
    return 100.0 - max(sum(lows) / len(lows), sun_low)


def percentile(values: List[float], q: float) -> float:
    """Linear-interpolation percentile, ``q`` in 0..100."""
    s = sorted(values)
    pos = (len(s) - 1) * q / 100.0
    lo = int(math.floor(pos))
    hi = min(lo + 1, len(s) - 1)
    return s[lo] + (s[hi] - s[lo]) * (pos - lo)


def thirds(scores: Dict[date, Optional[float]]) -> Dict[date, Optional[int]]:
    """Bad at or below the 33rd percentile, Good above the 67th."""
    present = [v for v in scores.values() if v is not None]
    if not present:
        return {d: None for d in scores}
    lo, hi = percentile(present, 33), percentile(present, 67)
    return {d: None if v is None else 2 if v <= lo + EPS else 0 if v > hi + EPS else 1
            for d, v in scores.items()}


def shares(classes: List[Optional[int]]) -> Tuple[float, float, int]:
    """(Good share, Bad share, n) over the present classes."""
    present = [c for c in classes if c is not None]
    n = len(present)
    if not n:
        return 0.0, 0.0, 0
    return present.count(0) / n, present.count(2) / n, n


def b_usable(good: float, bad: float, n: int) -> bool:
    """Both shares within 25 to 42 per cent."""
    lo, hi = B_SHARE_RANGE
    return n > 0 and all(lo - EPS <= s <= hi + EPS for s in (good, bad))


# ---------------------------------------------------------------- data

class Data(NamedTuple):
    """Loaded cache: early runs (None when not available), outcome A and outcome B series by coordinate."""

    early: Dict[date, Optional[Dict[tuple, Series]]]
    a: Dict[tuple, Series]
    b: Dict[tuple, Series]


def load(cache_dir: str, requests: List[dict]) -> Data:
    """Read every planned cache file, keyed by the REQUESTED coordinates."""
    early: Dict[date, Optional[Dict[tuple, Series]]] = {}
    out = {"a": {}, "b": {}}
    for req in requests:
        path = os.path.join(cache_dir, req["file"])
        if not os.path.exists(path):
            raise SystemExit("cache is incomplete (%s): run fetch.py first" % req["file"])
        with open(path) as f:
            doc = json.load(f)
        series = None
        if not doc["missing"]:
            series = {tuple(c): Series(n.get("hourly") or {}) for c, n in zip(req["coords"], doc["response"])}
        if req["kind"] == "early":
            early[date.fromisoformat(req["tag"])] = series
        else:
            out[req["kind"]].update(series or {})
    return Data(early, out["a"], out["b"])


def region_verdicts(series: Optional[Dict[tuple, Series]], region: str, day: date, event: str,
                    sun_cell: tuple) -> List[Optional[str]]:
    """The five point verdicts for a region, date and event."""
    if series is None:
        return [None] * 5
    return [point_verdict(series.get(p), series.get(sun_cell),
                          event_hour(fetch.event_time(p[0], p[1], day, event), event))
            for p in fetch.REGIONS[region]]


def region_b_score(series: Dict[tuple, Series], region: str, day: date, event: str) -> Optional[float]:
    """Outcome B score: sunward low read at the region mean position's event hour."""
    lows, mids, rains = [], [], []
    for p in fetch.REGIONS[region]:
        s = series.get(p)
        hour = stamp(event_hour(fetch.event_time(p[0], p[1], day, event), event))
        lows.append(None if s is None else s.get(hour, "cloud_cover_low"))
        mids.append(None if s is None else s.get(hour, "cloud_cover_mid"))
        rains.append(None if s is None else s.get(hour, "precipitation"))
    lat, lon = fetch.region_mean(region)
    sunward = series.get(fetch.sunward_cell(region, day, event))
    hour = stamp(event_hour(fetch.event_time(lat, lon, day, event), event))
    return b_score(lows, mids, rains, None if sunward is None else sunward.get(hour, "cloud_cover_low"))


def build_samples(data: Data, start: date = fetch.START,
                  end: date = fetch.END) -> Tuple[List[Sample], dict]:
    """All samples (screen and region level) and the B class shares."""
    days = fetch.target_dates(start, end)
    samples: List[Sample] = []
    b_info: dict = {}
    for event in fetch.EVENTS:
        scores = {r: {d: region_b_score(data.b, r, d, event) for d in days} for r in fetch.REGIONS}
        screen_scores = {}
        for d in days:
            values = [scores[r][d] for r in fetch.REGIONS]
            screen_scores[d] = None if None in values else max(values)
        classes = {r: thirds(s) for r, s in scores.items()}
        classes[SCREEN] = thirds(screen_scores)
        b_info[event] = {k: shares(list(v.values())) for k, v in classes.items()}
        b_info[event]["regions pooled"] = shares([c for r in fetch.REGIONS for c in classes[r].values()])

        a_verdicts = {(r, d): region_verdicts(data.a, r, d, event, fetch.sunward_cell(r, d, event))
                      for r in fetch.REGIONS for d in days}
        for run in fetch.run_dates(start, end):
            series = data.early.get(run)
            mid = run + timedelta(days=5)
            persist = {r: region_answer(region_verdicts(series, r, run, event,
                                                        fetch.sunward_cell(r, mid, event)))
                       for r in fetch.REGIONS}
            for lead in fetch.LEADS:
                day = run + timedelta(days=lead)
                fc, strict, roll, a = {}, {}, {}, {}
                for r in fetch.REGIONS:
                    v = region_verdicts(series, r, day, event, fetch.sunward_cell(r, mid, event))
                    fc[r], strict[r], roll[r] = region_answer(v), region_answer(v, True), rollup_answer(v)
                    a[r] = region_answer(a_verdicts[(r, day)])
                    samples.append(Sample(day, lead, r, event, fc[r], strict[r], persist[r], a[r],
                                          classes[r][day], roll[r]))
                samples.append(Sample(
                    day, lead, SCREEN, event, screen_answer(list(fc.values())),
                    screen_answer(list(strict.values())), screen_answer(list(persist.values())),
                    screen_answer(list(a.values())), classes[SCREEN][day], screen_answer(list(roll.values()))))
    return samples, b_info


def completeness(samples: List[Sample]) -> Tuple[dict, bool]:
    """Missing share of screen samples by event and lead; True if any exceeds 10 per cent."""
    out, stop = {}, False
    for event in fetch.EVENTS:
        for lead in fetch.LEADS:
            group = [s for s in samples if s.region == SCREEN and s.event == event and s.lead == lead]
            n = len(group)
            row = {"n": n}
            for name, fields in (("forecast", ("fc",)), ("A", ("a",)), ("B", ("b",)),
                                 ("any", ("fc", "a", "b"))):
                missing = sum(1 for s in group if any(getattr(s, f) is None for f in fields))
                row[name] = missing / n if n else 1.0
            stop = stop or row["any"] > MISSING_LIMIT + EPS
            out["%s +%d" % (event, lead)] = row
    return out, stop


# ---------------------------------------------------------------- statistics

def _cell_metrics(counts: List[int], cells: List[int], word: int) -> dict:
    """Lift and shares for one word over some (month, lead) cells of a 27-per-cell count table."""
    bad = 2 - word
    total = shown = shown_a = shown_b = shown_bad_a = shown_bad_b = 0
    all_a = all_bad_a = 0
    used_w = used_left = 0
    hit = {"a": 0.0, "b": 0.0, "bad_a": 0.0, "bad_b": 0.0}
    other = {"a": 0.0, "b": 0.0, "bad_a": 0.0, "bad_b": 0.0}
    for c in cells:
        block = counts[c * 27:c * 27 + 27]
        n = sum(block)
        if not n:
            continue
        mine = block[word * 9:word * 9 + 9]
        n_w = sum(mine)

        def tally(part):
            return (sum(part[word * 3:word * 3 + 3]), sum(part[word::3]),
                    sum(part[bad * 3:bad * 3 + 3]), sum(part[bad::3]))

        everyone = [block[i] + block[9 + i] + block[18 + i] for i in range(9)]
        mine_t, all_t = tally(mine), tally(everyone)
        total += n
        shown += n_w
        shown_a += mine_t[0]
        shown_b += mine_t[1]
        shown_bad_a += mine_t[2]
        shown_bad_b += mine_t[3]
        all_a += all_t[0]
        all_bad_a += all_t[2]
        if not n_w:
            continue
        n_o = n - n_w
        if not n_o:
            used_left += 1
            continue
        used_w += n_w
        for key, m, t in zip(("a", "b", "bad_a", "bad_b"), mine_t, all_t):
            hit[key] += m
            other[key] += n_w * (t - m) / n_o

    def ratio(x, y):
        return x / y if y else None

    res = {"n": total, "shown": shown, "coverage": ratio(shown, total), "left_out_cells": used_left,
           "observed_a": ratio(shown_a, shown), "observed_b": ratio(shown_b, shown),
           "bad_a": ratio(shown_bad_a, shown), "bad_b": ratio(shown_bad_b, shown),
           "base_a": ratio(all_a, total), "base_bad_a": ratio(all_bad_a, total)}
    for key in ("a", "b", "bad_a", "bad_b"):
        res["matched_shown_" + key] = ratio(hit[key], used_w)
        res["comparison_" + key] = ratio(other[key], used_w)
        res["lift_" + key] = ratio(hit[key] - other[key], used_w)
    return res


def analyse(samples: List[Sample], field: str = "fc", draws: int = DRAWS, seed: int = SEED,
            block: int = BLOCK) -> dict:
    """Per scope (pooled, "+4", "+5", "+6") and word: point estimates and 95 per cent block-bootstrap
    intervals. ``samples`` are one level and one event; those lacking the answer, A or B are dropped."""
    used = [s for s in samples if getattr(s, field) is not None and s.a is not None and s.b is not None]
    if not used:
        return {}
    cell_keys = sorted({((s.day.year, s.day.month), s.lead) for s in used})
    cell_of = {k: i for i, k in enumerate(cell_keys)}
    first = min(s.day for s in used)
    n_days = (max(s.day for s in used) - first).days + 1
    by_day: List[List[int]] = [[] for _ in range(n_days)]
    for s in used:
        code = (cell_of[((s.day.year, s.day.month), s.lead)] * 27 + getattr(s, field) * 9 + s.a * 3 + s.b)
        by_day[(s.day - first).days].append(code)

    scopes = {"pooled": list(range(len(cell_keys)))}
    for lead in sorted({k[1] for k in cell_keys}):
        scopes["+%d" % lead] = [i for i, k in enumerate(cell_keys) if k[1] == lead]

    size = len(cell_keys) * 27
    counts = [0] * size
    for codes in by_day:
        for code in codes:
            counts[code] += 1
    result = {scope: {name: _cell_metrics(counts, cells, w) for w, name in WORDS}
              for scope, cells in scopes.items()}

    rng = random.Random(seed)
    length = min(block, n_days)
    n_blocks = int(math.ceil(n_days / length))
    boot: Dict[tuple, List[float]] = {}
    for _ in range(draws):
        picked: List[int] = []
        for _ in range(n_blocks):
            start = rng.randrange(n_days - length + 1)
            picked.extend(range(start, start + length))
        counts = [0] * size
        for d in picked[:n_days]:
            for code in by_day[d]:
                counts[code] += 1
        for scope, cells in scopes.items():
            for w, name in WORDS:
                m = _cell_metrics(counts, cells, w)
                for key in ("a", "b"):
                    if m["lift_" + key] is not None:
                        boot.setdefault((scope, name, key), []).append(m["lift_" + key])
    for scope in scopes:
        for _, name in WORDS:
            for key in ("a", "b"):
                values = boot.get((scope, name, key))
                result[scope][name]["ci_" + key] = (
                    [percentile(values, 2.5), percentile(values, 97.5)] if values else None)
                result[scope][name]["draws_" + key] = len(values) if values else 0
    return result


def tests_for(m: dict) -> dict:
    """The four pass-mark tests (a) to (d)."""
    lift, ci_a, ci_b = m["lift_a"], m["ci_a"], m["ci_b"]
    return {
        "a": lift is not None and lift >= LIFT_MIN - EPS and ci_a is not None and ci_a[0] > EPS,
        "b": m["lift_b"] is not None and ci_b is not None and ci_b[0] > EPS,
        "c": m["observed_a"] is not None and m["observed_a"] >= PRECISION_MIN - EPS,
        "d": (m["bad_a"] is not None and m["bad_a"] <= BAD_MAX + EPS and m["lift_bad_a"] is not None
              and m["lift_bad_a"] < -EPS),
    }


def word_status(m: dict) -> str:
    """"pass", "fail", "not enough data" or "cannot be judged"."""
    if m["shown"] < MIN_SHOWN:
        return "not enough data"
    if m["base_a"] > BASE_MAX + EPS:
        return "cannot be judged"
    return "pass" if all(tests_for(m).values()) else "fail"


def event_result(words: dict, usable: bool) -> dict:
    """The section 5 decision for one event from its pooled screen metrics."""
    statuses = {name: word_status(words[name]) for _, name in WORDS}
    passing = [n for n, s in statuses.items() if s == "pass"]
    coverage = sum(words[n]["coverage"] for n in passing)
    useful = bool(passing) and coverage >= USEFUL_MIN - EPS
    if not usable:
        verdict, rec = "cannot be judged", "do not build for that event"
        passing = []
    elif useful and len(passing) == 2:
        verdict, rec = "both pass and useful", "build the design for that event"
    elif useful:
        verdict, rec = ("only %s passes, and useful" % passing[0],
                        "show that word, Unclear otherwise; go back to design")
    else:
        if all(s == "cannot be judged" for s in statuses.values()):
            verdict = "cannot be judged"
        else:
            verdict = "passes but not useful" if passing else "neither passes"
        rec = "do not build for that event"
    return {"words": statuses, "passing": passing, "coverage": coverage, "useful": useful,
            "verdict": verdict, "recommendation": rec,
            "builds": rec != "do not build for that event"}


def lead_cut(result: dict, passing: List[str]) -> Optional[int]:
    """The first lead at which a passing word, shown at least 20 times, fails (a) or (b)."""
    for lead in fetch.LEADS:
        for name in passing:
            m = result.get("+%d" % lead, {}).get(name)
            if m and m["shown"] >= MIN_SHOWN:
                t = tests_for(m)
                if not (t["a"] and t["b"]):
                    return lead
    return None


def keep_region_name(result: dict, usable: bool) -> bool:
    """Region-level Promising must pass (a) and (b) (and be judgeable)."""
    if not result or not usable:
        return False
    m = result["pooled"]["Promising"]
    if m["shown"] < MIN_SHOWN or m["base_a"] > BASE_MAX + EPS:
        return False
    t = tests_for(m)
    return t["a"] and t["b"]


def breakdown(samples: List[Sample], field: str, key) -> dict:
    """Point estimates (no intervals) per group, e.g. by month or region."""
    groups: Dict[str, List[Sample]] = {}
    for s in samples:
        groups.setdefault(key(s), []).append(s)
    out = {}
    for name in sorted(groups):
        out[name] = analyse(groups[name], field, draws=0).get("pooled", {})
    return out


def agreement(samples: List[Sample]) -> dict:
    """Early answer against the 20 per cent roll-up rule on the same early forecast."""
    pairs = [(s.fc, s.rollup) for s in samples if s.fc is not None and s.rollup is not None]
    table = [[sum(1 for p in pairs if p == (i, j)) for j in range(3)] for i in range(3)]
    n = len(pairs)
    return {"n": n, "agree": sum(table[i][i] for i in range(3)) / n if n else None,
            "table_answer_by_rollup": table}


def score(samples: List[Sample], b_info: dict, draws: int = DRAWS) -> dict:
    """Everything in sections 4 and 5."""
    out: dict = {"events": {}}
    for event in fetch.EVENTS:
        screen = [s for s in samples if s.event == event and s.region == SCREEN]
        region = [s for s in samples if s.event == event and s.region != SCREEN]
        usable = {"screen": b_usable(*b_info[event][SCREEN]),
                  "region": b_usable(*b_info[event]["regions pooled"])}
        ev: dict = {"b_usable": usable}
        for variant, field in (("main", "fc"), ("strict", "strict"), ("persistence", "persist")):
            block = {"screen": analyse(screen, field, draws), "region": analyse(region, field, draws)}
            if block["screen"]:
                block["result"] = event_result(block["screen"]["pooled"], usable["screen"])
                block["row_ends_before_lead"] = lead_cut(block["screen"], block["result"]["passing"])
                block["keep_region_name"] = keep_region_name(block["region"], usable["region"])
                block["tests"] = {
                    level: {sc: {n: dict(tests_for(m), status=word_status(m)) for n, m in ws.items()}
                            for sc, ws in block[level].items()} for level in ("screen", "region")}
            ev[variant] = block
        ev["by_month"] = {
            "screen": breakdown(screen, "fc", lambda s: "%d-%02d" % (s.day.year, s.day.month)),
            "region": breakdown(region, "fc", lambda s: "%d-%02d" % (s.day.year, s.day.month))}
        ev["by_region"] = breakdown(region, "fc", lambda s: s.region)
        ev["agreement_with_20pc_rule"] = {"screen": agreement(screen), "region": agreement(region)}
        out["events"][event] = ev
    building = [e for e, v in out["events"].items() if v["main"].get("result", {}).get("builds")]
    out["overall"] = ("back to design: a row for %s alone" % building[0] if len(building) == 1
                      else "both events: follow each event's recommendation" if building
                      else "do not build")
    return out


# ---------------------------------------------------------------- printing

def pct(x: Optional[float], signed: bool = False) -> str:
    """A share as a percentage."""
    if x is None:
        return "-"
    return ("%+.1f" if signed else "%.1f") % (100 * x)


def interval(ci: Optional[list]) -> str:
    """An interval in percentage points."""
    return "-" if not ci else "[%s, %s]" % (pct(ci[0], True), pct(ci[1], True))


def print_completeness(samples: List[Sample], b_info: dict) -> bool:
    """Missing by lead, A distribution and B shares. Returns True if the run must stop."""
    table, stop = completeness(samples)
    print("COMPLETENESS (screen answers, % missing)")
    for name, row in table.items():
        print("  %-11s n=%d forecast %s  A %s  B %s  any %s"
              % (name, row["n"], pct(row["forecast"]), pct(row["A"]), pct(row["B"]), pct(row["any"])))
    print("OUTCOME A classes (distinct target dates, Good / Middling / Bad %)")
    for event in fetch.EVENTS:
        for level in [SCREEN] + list(fetch.REGIONS):
            by_day = {s.day: s.a for s in samples if s.event == event and s.region == level}
            good, bad, n = shares(list(by_day.values()))
            print("  %-8s %-27s %s / %s / %s (n=%d)"
                  % (event, level, pct(good), pct(1 - good - bad) if n else "-", pct(bad), n))
    print("OUTCOME B shares (Good / Bad %; usable 25 to 42)")
    for event in fetch.EVENTS:
        for level, (good, bad, n) in b_info[event].items():
            print("  %-8s %-27s %s / %s (n=%d)%s" % (event, level, pct(good), pct(bad), n,
                                                     "" if b_usable(good, bad, n) else "  OUTSIDE"))
    if stop:
        print("STOP: more than 10% missing at a lead. No results.")
    return stop


def print_block(title: str, block: dict) -> None:
    """One level and variant: every scope and word."""
    for level in ("screen", "region"):
        if not block.get(level):
            continue
        print("  %s, %s level" % (title, level))
        for scope, words in block[level].items():
            for name, m in words.items():
                t = tests_for(m)
                good = OUTCOME_NAMES[0 if name == "Promising" else 2]
                print("    %-6s %-9s shown %d (%s%% of %d) | A %s share %s vs %s, lift %s %s"
                      " | B share %s vs %s, lift %s %s"
                      % (scope, name, m["shown"], pct(m["coverage"]), m["n"], good, pct(m["observed_a"]),
                         pct(m["comparison_a"]), pct(m["lift_a"], True), interval(m["ci_a"]),
                         pct(m["observed_b"]), pct(m["comparison_b"]), pct(m["lift_b"], True),
                         interval(m["ci_b"])))
                print("           bad-way A %s shown (matched %s) vs %s not; B %s vs %s | left-out cells %d"
                      % (pct(m["bad_a"]), pct(m["matched_shown_bad_a"]), pct(m["comparison_bad_a"]),
                         pct(m["bad_b"]), pct(m["comparison_bad_b"]), m["left_out_cells"]))
                print("           tests %s -> %s"
                      % (" ".join("(%s) %s" % (k, "pass" if v else "FAIL") for k, v in t.items()),
                         word_status(m)))


def print_breakdown(title: str, table: dict) -> None:
    """By month or by region."""
    print("  " + title)
    for group, words in table.items():
        for name, m in words.items():
            print("    %-27s %-9s shown %d/%d  A share %s lift %s | B share %s lift %s"
                  % (group, name, m["shown"], m["n"], pct(m["observed_a"]), pct(m["lift_a"], True),
                     pct(m["observed_b"]), pct(m["lift_b"], True)))


def print_results(res: dict) -> None:
    """The full results."""
    for event, ev in res["events"].items():
        print("\n==== %s ====" % event.upper())
        print("B usable: screen %s, region %s" % (ev["b_usable"]["screen"], ev["b_usable"]["region"]))
        for variant, title in (("main", "MAIN"), ("strict", "STRICT (reported only)"),
                               ("persistence", "PERSISTENCE baseline")):
            block = ev[variant]
            print_block(title, block)
            if "result" in block:
                r = block["result"]
                print("  %s VERDICT: %s -> %s (passing words cover %s%%); row ends before lead: %s;"
                      " region name: %s"
                      % (title, r["verdict"], r["recommendation"], pct(r["coverage"]),
                         block["row_ends_before_lead"] or "no cut",
                         "keep" if block["keep_region_name"] else "drop"))
        print_breakdown("BY MONTH, screen", ev["by_month"]["screen"])
        print_breakdown("BY MONTH, region", ev["by_month"]["region"])
        print_breakdown("BY REGION", ev["by_region"])
        for level, ag in ev["agreement_with_20pc_rule"].items():
            print("  agreement with 20%% rule (%s): %s%% of %d; answer(rows P,U,G) by rule(cols GO,MARG,STDN) %s"
                  % (level, pct(ag["agree"]), ag["n"], ag["table_answer_by_rollup"]))
    print("\nOVERALL: %s" % res["overall"])


def main(argv: Optional[List[str]] = None) -> int:
    """Command line entry point."""
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--cache", required=True)
    ap.add_argument("--out", help="directory for results.json (not needed with --completeness-only)")
    ap.add_argument("--completeness-only", action="store_true")
    args = ap.parse_args(argv)
    if not args.completeness_only and not args.out:
        ap.error("--out is required")
    samples, b_info = build_samples(load(args.cache, fetch.plan_requests()))
    if print_completeness(samples, b_info):
        return 1
    if args.completeness_only:
        return 0
    res = score(samples, b_info)
    res["completeness"] = completeness(samples)[0]
    res["b_shares"] = b_info
    print_results(res)
    os.makedirs(args.out, exist_ok=True)
    fetch.atomic_write_json(os.path.join(args.out, "results.json"), res)
    return 0


if __name__ == "__main__":
    sys.exit(main())
