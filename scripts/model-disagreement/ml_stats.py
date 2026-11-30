"""Weighted statistics and the pre-registered decision of the low-cloud study (plan section 3).

Every metric is a ratio of weighted sums (the inverse sampling weights make them estimate P). Lower bounds are
one-sided 95%: the 5th percentile of a circular moving-block bootstrap (2,000 draws) over each stratum's own sampled dates
across months (``resample_stratum``; P1's calendar-day bootstrap would draw empty days; the per-month totals
of each draw summed, so a draw is joint across months). Weighted counts never reach ``stats.wilson``.

Standard library only.
"""
from __future__ import annotations

import random
from dataclasses import dataclass, replace
from typing import Dict, List, Optional, Sequence, Tuple

import md_common as mc

stats = mc.stats

BLOCK_DAYS = stats.DEFAULT_BLOCK_DAYS            # 5
DRAWS = stats.DEFAULT_DRAWS                      # 2,000
SEED = 20261130
MAX_DROPPED = stats.MAX_DROPPED_FRACTION         # a bound conditioned on more than 5% survivors is inconclusive
MIN_SL2_PER_MONTH = 5

# thresholds (plan section 3, "Decision")
T_MATTERS, T_PRECISION, T_SEPARATION, T_RECALL, T_FLAG_RATE = 0.05, 0.50, 0.20, 0.30, 0.20
# minimum counts, unweighted
MIN_ARM, MIN_SL2_DATES, MIN_Y, MIN_Y_HI = 30, 20, 20, 15
MIN_STRATUM_DATES = 10                           # per stratum, else no date-level bound is meaningful

# counter layout: one tuple of weighted sums per date
W, SL2, SL2Y, NSL2Y, HI, HIY, NB, NB_SL2, NB_SL2Y, NB_NSL2Y = range(10)
WIDTH = 10


@dataclass
class Ev:
    """One analysed unit. ``sl2`` is None when not all voters voted: such a unit is outside the decision set
    (reported separately) but still counts in the criterion-1 base (``hi``)."""
    date: str
    w: float
    y: bool
    sl2: Optional[bool]
    b_any: bool
    hi: bool
    stratum: str = ""        # sampling stratum (Y-date or clear-date); dates are resampled within it

    @property
    def month(self) -> str:
        """``YYYY-MM``."""
        return self.date[:7]


def vector(e: Ev) -> Tuple[float, ...]:
    """The weighted counters of one unit."""
    v = [0.0] * WIDTH
    if e.hi:
        v[HI] += e.w
        if e.y:
            v[HIY] += e.w
    if e.sl2 is None:
        return tuple(v)
    v[W] = e.w
    if e.sl2:
        v[SL2] = e.w
        if e.y:
            v[SL2Y] = e.w
    elif e.y:
        v[NSL2Y] = e.w
    if not e.b_any:
        v[NB] = e.w
        if e.sl2:
            v[NB_SL2] = e.w
            if e.y:
                v[NB_SL2Y] = e.w
        elif e.y:
            v[NB_NSL2Y] = e.w
    return tuple(v)


def add(a: Sequence[float], b: Sequence[float]) -> Tuple[float, ...]:
    """Element-wise sum."""
    return tuple(x + y for x, y in zip(a, b))


def totals(evs: Sequence[Ev]) -> Tuple[float, ...]:
    """Summed counters."""
    t: Tuple[float, ...] = (0.0,) * WIDTH
    for e in evs:
        t = add(t, vector(e))
    return t


def by_date(evs: Sequence[Ev]) -> Dict[str, Tuple[float, ...]]:
    """date -> counters."""
    out: Dict[str, Tuple[float, ...]] = {}
    for e in evs:
        out[e.date] = add(out.get(e.date, (0.0,) * WIDTH), vector(e))
    return out


# ------------------------------------------------------------------------------ statistics on a counter total
def _d(a: float, b: float) -> Optional[float]:
    return None if b < 0.5 else a / b


def s_matters(t) -> Optional[float]:
    """P(Y | in P, stored rating >= 4 stars)."""
    return _d(t[HIY], t[HI])


def s_precision(t) -> Optional[float]:
    """P(Y | SL2)."""
    return _d(t[SL2Y], t[SL2])


def s_separation(t) -> Optional[float]:
    """P(Y | SL2) - P(Y | not SL2)."""
    a, b = _d(t[SL2Y], t[SL2]), _d(t[NSL2Y], t[W] - t[SL2])
    return None if a is None or b is None else a - b


def s_recall(t) -> Optional[float]:
    """P(SL2 | Y)."""
    return _d(t[SL2Y], t[SL2Y] + t[NSL2Y])


def s_flag_rate(t) -> Optional[float]:
    """P(SL2)."""
    return _d(t[SL2], t[W])


def s_separation_nb(t) -> Optional[float]:
    """Separation among units ``B_any`` does not flag (criterion 6)."""
    a, b = _d(t[NB_SL2Y], t[NB_SL2]), _d(t[NB_NSL2Y], t[NB] - t[NB_SL2])
    return None if a is None or b is None else a - b


def mh_groups(evs: Sequence[Ev], min_sl2: int = MIN_SL2_PER_MONTH) -> List[List[str]]:
    """Months in order, adjacent months pooled until each group holds at least ``min_sl2`` SL2 units
    (unweighted). A short final group is merged into the one before it."""
    months = sorted({e.month for e in evs if e.sl2 is not None})
    n = {m: sum(1 for e in evs if e.month == m and e.sl2) for m in months}
    groups: List[List[str]] = []
    cur: List[str] = []
    for m in months:
        cur.append(m)
        if sum(n[x] for x in cur) >= min_sl2:
            groups.append(cur)
            cur = []
    if cur:
        if groups:
            groups[-1].extend(cur)
        else:
            groups.append(cur)
    return groups


def s_mantel_haenszel(group_totals: Sequence[Sequence[float]]) -> Optional[float]:
    """Mantel-Haenszel pooled risk difference of SL2 vs not, weighted counts, one total per month group:
    sum(n1 n0 / (n1 + n0) x rd) / sum(n1 n0 / (n1 + n0)). Groups with an empty arm carry no weight."""
    num = den = 0.0
    for t in group_totals:
        n1, n0 = t[SL2], t[W] - t[SL2]
        if n1 < 0.5 or n0 < 0.5:
            continue
        wt = n1 * n0 / (n1 + n0)
        num += wt * (t[SL2Y] / n1 - t[NSL2Y] / n0)
        den += wt
    return None if den <= 0 else num / den


# ------------------------------------------------------------------------------ bootstrap
def block_length(n: int, block_days: int = BLOCK_DAYS) -> int:
    """``max(1, min(block_days, n // 2))``: short enough that a stratum of two or more dates still varies."""
    return max(1, min(block_days, n // 2))


def resample_stratum(day_counts: Dict[str, Tuple[float, ...]], draws: int, seed: int,
                     block_days: int = BLOCK_DAYS) -> List[Dict[str, Tuple[float, ...]]]:
    """Circular moving-block bootstrap over ONE stratum's distinct sampled dates, in calendar order across all
    months (not calendar days, so no empty days are ever drawn). ``ceil(n / L)`` blocks of ``L = block_length``
    dates at uniform starts, truncated to exactly ``n`` dates; a date drawn twice counts twice. Each drawn date
    carries its month, so a draw is a month -> counter total dict (months not drawn are absent)."""
    dates = sorted(day_counts)
    n = len(dates)
    if n == 0:
        return []
    width = len(day_counts[dates[0]])
    length = block_length(n, block_days)
    nblocks = -(-n // length)
    rng = random.Random(seed)
    out: List[Dict[str, Tuple[float, ...]]] = []
    for _ in range(draws):
        picked: List[str] = []
        for _b in range(nblocks):
            start = rng.randrange(n)
            picked.extend(dates[(start + k) % n] for k in range(length))
        tot: Dict[str, List[float]] = {}
        for d in picked[:n]:
            row = tot.setdefault(d[:7], [0.0] * width)
            c = day_counts[d]
            for i in range(width):
                row[i] += c[i]
        out.append({m: tuple(v) for m, v in tot.items()})
    return out


def month_draws(evs: Sequence[Ev], draws: int, seed: int, block_days: int = BLOCK_DAYS) -> Dict[str, List[Tuple]]:
    """month -> one counter total per draw. Dates are resampled WITHIN each sampling stratum across its months
    (plan section 3; ``resample_stratum``, a per-stratum seed), so every draw keeps each stratum's date count and
    a stratum of two or more dates always varies. A month's total is the sum over strata of the dates drawn from
    it; the month totals of a draw sum to the draw's pooled total."""
    zero = (0.0,) * WIDTH
    months = sorted({e.month for e in evs})
    out: Dict[str, List[Tuple]] = {m: [zero] * draws for m in months}
    for i, stratum in enumerate(sorted({e.stratum for e in evs})):
        dc = by_date([e for e in evs if e.stratum == stratum])
        for k, one in enumerate(resample_stratum(dc, draws, seed + 1009 * (i + 1), block_days)):
            for m, v in one.items():
                out[m][k] = add(out[m][k], v)
    return out


def stratum_dates(evs: Sequence[Ev]) -> Dict[str, int]:
    """Distinct sampled dates per stratum."""
    return {st_: len({e.date for e in evs if e.stratum == st_}) for st_ in sorted({e.stratum for e in evs})}


def lower_bound(vals: Sequence[float]) -> Optional[float]:
    """One-sided 95% lower bound: the 5th percentile."""
    iv = stats.percentile_interval(vals, alpha=0.10)
    return None if iv is None else iv[0]


def bootstrap_lowers(evs: Sequence[Ev], draws: int = DRAWS, seed: int = SEED,
                     block_days: int = BLOCK_DAYS) -> Dict[str, dict]:
    """Per statistic: ``{"lower": 5th percentile or None, "dropped": share of draws where it was undefined}``.
    Statistics: matters, precision, separation, recall, separation_nb, mh."""
    md = month_draws(evs, draws, seed, block_days)
    months = sorted(md)
    groups = mh_groups(evs)
    series: Dict[str, List[Optional[float]]] = {k: [] for k in
                                                ("matters", "precision", "separation", "recall", "separation_nb", "mh")}
    for i in range(draws):
        t: Tuple[float, ...] = (0.0,) * WIDTH
        per_month = {}
        for m in months:
            per_month[m] = md[m][i]
            t = add(t, md[m][i])
        series["matters"].append(s_matters(t))
        series["precision"].append(s_precision(t))
        series["separation"].append(s_separation(t))
        series["recall"].append(s_recall(t))
        series["separation_nb"].append(s_separation_nb(t))
        gt = []
        for g in groups:
            gv: Tuple[float, ...] = (0.0,) * WIDTH
            for m in g:
                gv = add(gv, per_month[m])
            gt.append(gv)
        series["mh"].append(s_mantel_haenszel(gt))
    out = {}
    for k, vals in series.items():
        ok = [v for v in vals if v is not None]
        out[k] = {"lower": lower_bound(ok) if ok else None, "dropped": 1.0 - len(ok) / draws if draws else 1.0}
    return out


# ------------------------------------------------------------------------------ minimum counts
def minimum_counts(evs: Sequence[Ev]) -> List[Tuple[str, int, int, bool]]:
    """(label, have, need, ok): unweighted counts over the decision set (units with all voters voting)."""
    d = [e for e in evs if e.sl2 is not None]
    n_sl2 = sum(1 for e in d if e.sl2)
    n_non = len(d) - n_sl2
    dates = len({e.date for e in d if e.sl2})
    n_y = sum(1 for e in d if e.y)
    n_yhi = sum(1 for e in d if e.y and e.hi)
    rows = [("units with SL2", n_sl2, MIN_ARM), ("units without SL2", n_non, MIN_ARM),
            ("distinct SL2 dates", dates, MIN_SL2_DATES), ("Y units", n_y, MIN_Y),
            ("Y units with stored sky_rating >= 4", n_yhi, MIN_Y_HI)]
    return [(lab, have, need, have >= need) for lab, have, need in rows]


# ------------------------------------------------------------------------------ the decision
def decide(evs: Sequence[Ev], draws: int = DRAWS, seed: int = SEED, block_days: int = BLOCK_DAYS) -> dict:
    """Criteria 1-7 and the minimum counts. ``verdict``: INCONCLUSIVE when a minimum fails or when more than 5%
    of a bound's draws were undefined; else PASS when all seven hold, else FAIL."""
    t = totals(evs)
    mins = minimum_counts(evs)
    lows = bootstrap_lowers(evs, draws, seed, block_days) if evs else {}
    groups = mh_groups(evs)
    gt = []
    for g in groups:
        gv: Tuple[float, ...] = (0.0,) * WIDTH
        for m in g:
            gv = add(gv, totals([e for e in evs if e.month == m]))
        gt.append(gv)
    pts = {"matters": s_matters(t), "precision": s_precision(t), "separation": s_separation(t),
           "recall": s_recall(t), "flag_rate": s_flag_rate(t), "separation_nb": s_separation_nb(t),
           "mh": s_mantel_haenszel(gt)}

    def lo(k):
        return lows.get(k, {}).get("lower")

    def ok(v, thr, strict=False):
        return v is not None and (v > thr if strict else v >= thr)

    crit = [
        (1, "It matters: P(Y | P, stored >= 4 stars), lower bound", pts["matters"], lo("matters"), ">= %s" % pct5(T_MATTERS),
         ok(lo("matters"), T_MATTERS)),
        (2, "Precision P(Y | SL2), lower bound", pts["precision"], lo("precision"), ">= %s" % pct5(T_PRECISION),
         ok(lo("precision"), T_PRECISION)),
        (3, "Separation P(Y | SL2) - P(Y | not SL2), lower bound", pts["separation"], lo("separation"),
         ">= +%s" % pct5(T_SEPARATION), ok(lo("separation"), T_SEPARATION)),
        (4, "Recall P(SL2 | Y), lower bound", pts["recall"], lo("recall"), ">= %s" % pct5(T_RECALL),
         ok(lo("recall"), T_RECALL)),
        (5, "Flag rate P(SL2), point estimate", pts["flag_rate"], None, "<= %s" % pct5(T_FLAG_RATE),
         pts["flag_rate"] is not None and pts["flag_rate"] <= T_FLAG_RATE),
        (6, "Separation among units B_any does not flag, lower bound", pts["separation_nb"], lo("separation_nb"),
         "> 0", ok(lo("separation_nb"), 0.0, strict=True)),
        (7, "Mantel-Haenszel separation within month, lower bound", pts["mh"], lo("mh"), "> 0",
         ok(lo("mh"), 0.0, strict=True)),
    ]
    dropped = {k: v["dropped"] for k, v in lows.items()}
    verdict, why = "PASS", "all seven criteria hold"
    failed_min = [m for m in mins if not m[3]]
    over = [k for k, v in dropped.items() if v > MAX_DROPPED]
    sdates = stratum_dates(evs)
    few = {k: v for k, v in sdates.items() if v < MIN_STRATUM_DATES}
    if failed_min:
        verdict = "INCONCLUSIVE"
        why = "minimum counts not met: " + "; ".join("%s %d < %d" % (m[0], m[1], m[2]) for m in failed_min)
    elif few:
        verdict = "INCONCLUSIVE"
        why = "too few dates for a date-level bound: " + "; ".join(
            "stratum %r has %d sampled date(s), need %d" % (k, v, MIN_STRATUM_DATES) for k, v in few.items())
    elif over:
        verdict = "INCONCLUSIVE"
        why = "more than %d%% of bootstrap draws undefined for: %s" % (int(100 * MAX_DROPPED), ", ".join(over))
    elif not all(c[5] for c in crit):
        verdict = "FAIL"
        why = "criteria failed: " + ", ".join(str(c[0]) for c in crit if not c[5])
    return {"verdict": verdict, "why": why, "criteria": crit, "minimums": mins, "points": pts, "lowers": lows,
            "dropped": dropped, "mh_groups": groups, "totals": t, "stratum_dates": sdates}


def pct5(x: float) -> str:
    """A threshold as a percentage."""
    return "%g%%" % (100 * x)


# ------------------------------------------------------------------------------ power
def simulate_flags(evs: Sequence[Ev], precision: float, rng: random.Random, recall: float) -> List[Ev]:
    """Give every unit a synthetic SL2 flag under the stated assumptions: a Y unit fires with probability
    ``recall``; a non-Y unit with the probability that makes P(Y | SL2) equal ``precision`` at the sample's
    weighted Y rate (capped at 1). Flags are independent between units; all voters are assumed to vote."""
    wy = sum(e.w for e in evs if e.y)
    wt = sum(e.w for e in evs) or 1.0
    pi = wy / wt
    q = 1.0 if pi >= 1.0 else min(1.0, recall * pi * (1.0 - precision) / (precision * (1.0 - pi))) if pi > 0 else 0.0
    return [replace(e, sl2=(rng.random() < (recall if e.y else q))) for e in evs]


def power_table(evs: Sequence[Ev], precisions: Sequence[float] = (0.6, 0.7, 0.8), sims: int = 30,
                draws: int = 400, seed: int = SEED, recall: float = 0.5) -> List[dict]:
    """For each true precision: over ``sims`` simulated flag draws on the sample's own units (dates, weights and
    Y labels as sampled), the share of simulations where criteria 2, 3 and 4 hold on their bounds and where the
    minimum counts are met, with the mean SL2 count. The bootstrap resamples dates, not units."""
    rows = []
    for p in precisions:
        c2 = c3 = c4 = mn = 0
        n_sl2 = n_dates = 0.0
        for s in range(sims):
            sim = simulate_flags(evs, p, random.Random("%d|%s|%d" % (seed, p, s)), recall)
            lows = bootstrap_lowers(sim, draws, seed + s)
            c2 += (lows["precision"]["lower"] or 0.0) >= T_PRECISION
            c3 += (lows["separation"]["lower"] or -1.0) >= T_SEPARATION
            c4 += (lows["recall"]["lower"] or 0.0) >= T_RECALL
            mc_ = minimum_counts(sim)
            mn += all(m[3] for m in mc_)
            n_sl2 += mc_[0][1]
            n_dates += mc_[2][1]
        rows.append({"precision": p, "criterion_2": c2 / sims, "criterion_3": c3 / sims, "criterion_4": c4 / sims,
                     "minimums": mn / sims, "mean_sl2_units": n_sl2 / sims, "mean_sl2_dates": n_dates / sims,
                     "sims": sims})
    return rows
