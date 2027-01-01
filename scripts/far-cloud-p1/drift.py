#!/usr/bin/env python3
"""Skipped-slot drift measurement for skipped-slot-drift-plan.md section 5 (Part C). No network, no spend.

Usage: python3 drift.py --forecasts p1_forecasts.csv [more.csv ...] --dispositions p1_dispositions.csv [more.csv ...]
                        --out out/ [--draws N] [--seed S] [--cutoff YYYY-MM-DDTHH:MM:SS]

Question: when a rated slot is left alone (a skip: SKIPPED_NO_REFRESH_NEEDED, SETTLED or the evening deferral) and its
fresh solar low-cloud cone has risen at least 20 points above the cone of the rating readers saw (a drifted slot), is the
next look (usually the evening refresh) more often a downgrade than for a steady slot at the same cloud level? The rules,
gates, verdict rows and sensitivities of plan section 5 are pre-registered and implemented here exactly; the first
verdict row that holds wins, with strict bounds. This is measurement, not a decision, and no sensitivity or split may
justify a follow-on plan.

Inputs: the two read-only exports of the same day, export_forecasts.sql and export_dispositions.sql. Several files of
each may be given (the day-42 rerun joins the earlier export; rows are de-duplicated by id). Join on location_id, never
the name; a disposition with a null location_id is dropped and counted. Timestamps are naive UTC.

Stopping rule: day 1 is the first created_at date of a disposition row with a non-null cone. No verdict is printed before
the 10th distinct such date, nor (day 1 .. day 27) while ANY count gate (population, steady or drifted) is unmet; from
day 28 it runs whatever the counts are, so rows 1, 3 and 4 decide (e.g. INCONCLUSIVE (counts)). The counts are printed either way. Exit code 3 means "no
verdict yet".

--cutoff (naive UTC; the first switch-on of a low-cloud blend, which changes which slots are skipped and how they end):
only slots whose skip AND next look both come before it are used. A skip at or after it is never considered. The slot's
unit is chosen by the usual rules, then dropped if its next look is at or after the cut-off, or if it has no next look
and its event date is not before the cut-off's date; no later skip replaces it. These drops are counted on their own
line and are outside the population. Neighbour marks, context and date counts use only dispositions before the cut-off;
the day number still runs to the export's latest date, so from day 28 the counts no longer hold back a verdict. ERA5
and other fields written later onto a row stay usable.

ERA5 (item 5) is a ~31 km reanalysis, not an observation; it is a cross-check and never deciding.
"""
from __future__ import annotations

import argparse
import csv
import math
import os
import re
import sys
from collections import Counter, defaultdict
from datetime import date, datetime
from typing import Dict, List, Optional, Sequence, Tuple

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lowdeck  # noqa: E402
import premise  # noqa: E402
import stats  # noqa: E402

# ---- pre-registered constants (plan section 5): do not change
SEED = 20261217
DRAWS = 2000
DRIFT_BAR = 20
BAR_SENSITIVITY = (15, 30)
BLOCKS = (5, 3, 7)               # the deciding block first, then the sensitivities
DECIDING_BLOCK = 5
MIN_SERVED_RATING = 3
BAND_EDGES = (0, 40, 50, 60)     # a fresh cone at or above the last edge is the 60-80 (thin strip) band
BAND_LABELS = ('0-40', '40-50', '50-60', '60-80')
NEIGHBOUR_KM = 5.0
MIN_POP = 150
MIN_POP_DATES = 10
MIN_DRIFTED = 30
MIN_DRIFTED_DATES = 8
MIN_STEADY = 60
MIN_B_DATES = 10                 # the stopping rule: never a verdict before the 10th distinct date of B data
GIVE_UP_DAY = 28                 # inside the 30-day retention
HARM_BAR = 1.0                   # drifted-and-downgraded 3-star-plus slots per day
DOWN_BAR = 0.40                  # p_down|drift
SPLIT_MIN = 10
SKIP = 'SKIPPED_NO_REFRESH_NEEDED'
TRIAGED = 'SKIPPED_TRIAGED'
EVENING_MARK = 'evening refresh'   # IntradayCandidateCollectionStrategy.EVENING_DEFERRAL_REASON
EVENTS = ('SUNRISE', 'SUNSET')
# WeatherTriageEvaluator.isLowCloudReason: both rule-1 texts end with the suffix and start with one prefix.
LOW_CLOUD_PREFIXES = ('Solar horizon low cloud ', 'Low cloud cover ')
LOW_CLOUD_SUFFIX = '% \u2014 sun blocked'

CUT_NEXT = 'next look at or after the cut-off'
CUT_OPEN = 'no next look and the event not over at the cut-off'

V_COUNTS, V_DRAWS, V_RARE, V_DRIFTED, V_MATTERS, V_HARMLESS, V_INCONCLUSIVE = range(1, 8)
V_NAMES = {V_COUNTS: 'INCONCLUSIVE (counts)', V_DRAWS: 'INCONCLUSIVE (draws)', V_RARE: 'RARE',
           V_DRIFTED: 'INCONCLUSIVE (drifted)', V_MATTERS: 'DRIFT MATTERS', V_HARMLESS: 'DRIFT HARMLESS',
           V_INCONCLUSIVE: 'INCONCLUSIVE'}

DISP_STR = ('location_name', 'evaluation_date', 'event_type', 'disposition', 'detail', 'loc_types', 'region_name')
DISP_INT = ('disposition_id', 'job_run_id', 'location_id', 'days_ahead', 'solar_low_cloud', 'far_solar_low_cloud',
            'low_cloud')
DISP_REQUIRED = ('disposition_id', 'job_run_id', 'location_id', 'evaluation_date', 'event_type', 'days_ahead',
                 'disposition', 'detail', 'solar_low_cloud', 'created_at')

Interval = Optional[Tuple[float, float]]


# ------------------------------------------------------------------ loading

def is_low_cloud_reason(detail: Optional[str]) -> bool:
    """Python twin of WeatherTriageEvaluator.isLowCloudReason: both rule-1 texts."""
    return (detail is not None and detail.endswith(LOW_CLOUD_SUFFIX)
            and detail.startswith(LOW_CLOUD_PREFIXES))


def load_dispositions(paths: Sequence[str]) -> Tuple[List[Dict[str, object]], int]:
    """Parse by column NAME, de-duplicate by disposition_id across files. Returns (rows, rows with a null
    location_id). Null-id rows are counted here and kept out of ``rows``."""
    seen = set()
    rows: List[Dict[str, object]] = []
    null_id = 0
    for path in paths:
        with open(path, newline='', encoding='utf-8-sig') as f:
            reader = csv.DictReader(f)
            missing = [c for c in DISP_REQUIRED if c not in set(reader.fieldnames or [])]
            if missing:
                raise ValueError('%s: header is missing required column(s): %s' % (path, ', '.join(missing)))
            for raw in reader:
                out: Dict[str, object] = {}
                for c in DISP_STR:
                    out[c] = raw.get(c) or None
                for c in DISP_INT:
                    v = raw.get(c)
                    out[c] = int(float(v)) if v not in (None, '') else None
                for c in ('loc_lat', 'loc_lon'):
                    v = raw.get(c)
                    out[c] = float(v) if v not in (None, '') else None
                out['created_at'] = datetime.strptime(raw['created_at'][:19], '%Y-%m-%dT%H:%M:%S')
                if out['disposition_id'] in seen:
                    continue
                seen.add(out['disposition_id'])
                if out['location_id'] is None:
                    null_id += 1
                    continue
                rows.append(out)
    return rows, null_id


def load_forecasts(paths: Sequence[str]) -> List[Dict[str, object]]:
    """premise.load_rows over each file, de-duplicated by evaluation_id."""
    seen = set()
    rows: List[Dict[str, object]] = []
    for p in paths:
        for r in premise.load_rows(p):
            if r['evaluation_id'] in seen:
                continue
            seen.add(r['evaluation_id'])
            rows.append(r)
    return rows


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = (math.sin((p2 - p1) / 2) ** 2
         + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2)
    return 2 * 6371.0088 * math.asin(math.sqrt(a))


# ------------------------------------------------------------------ units

def band_of(cone: int) -> int:
    """0-40, 40-50, 50-60 and the thin-strip 60-80 band (a skipped slot cannot be above the line, so a cone of 60 or
    more means the thin-strip line of 80 applied)."""
    b = 0
    for i, edge in enumerate(BAND_EDGES):
        if cone >= edge:
            b = i
    return b


def forecast_index(frows: Sequence[Dict[str, object]]):
    """(rows per slot key, sorted by run time; location -> (loc_types, region_name))."""
    by_slot: Dict[tuple, List[Dict[str, object]]] = defaultdict(list)
    loc: Dict[int, Tuple[Optional[str], Optional[str]]] = {}
    for r in frows:
        if r['forecast_run_at'] is None or r['solar_event_time'] is None:
            continue
        if r['forecast_run_at'] >= r['solar_event_time']:
            continue
        if not (r['batch_state'] is None or r['batch_state'] == 'SCORED'):
            continue
        by_slot[(r['location_id'], r['target_date'], r['target_type'])].append(r)
        loc[r['location_id']] = (r['loc_types'], r['region_name'])
    for rows in by_slot.values():
        rows.sort(key=lambda r: (r['forecast_run_at'], r['evaluation_id'] or 0))
    return by_slot, loc


def served_row(rows: Sequence[Dict[str, object]], at: datetime):
    """The latest rated row before ``at``, or None."""
    best = None
    for r in rows:
        if r['rating'] is not None and r['forecast_run_at'] < at:
            best = r
    return best


def next_outcome(rows: Sequence[Dict[str, object]], at: datetime, served: Dict[str, object]):
    """(outcome, next row): the first usable row after the disposition. 'down' = a low-cloud stand-down or a rating at
    least 1 star below the served one; 'held' = a rating not lower; 'other_standdown' and 'none' are excluded."""
    for r in rows:
        if r['forecast_run_at'] <= at:
            continue
        if r['rating'] is None and not r['triage_reason']:
            continue                      # no usable look
        if r['rating'] is None:
            return ('down', r) if lowdeck.low_cloud_triage(r) else ('other_standdown', r)
        return ('down' if r['rating'] <= served['rating'] - 1 else 'held'), r
    return 'none', None


def qualify(skip: Dict[str, object], rows: Sequence[Dict[str, object]]):
    """(unit fields or None, exclusion reason). The served-row rules of plan section 5."""
    at = skip['created_at']
    sv = served_row(rows, at)
    if sv is None:
        return None, 'no served row'
    if sv['solar_low_cloud'] is None:
        return None, 'served row has no cone'
    if any(r['rating'] is None and r['triage_reason'] and sv['forecast_run_at'] < r['forecast_run_at'] < at
           for r in rows):
        return None, 'a null-rating stand-down intervened'
    if sv['rating'] < MIN_SERVED_RATING:
        return None, 'served rating below %d' % MIN_SERVED_RATING
    outcome, nxt = next_outcome(rows, at, sv)
    fresh = skip['solar_low_cloud']
    era5 = next((r['cv_horizon_low_cloud'] for r in reversed(rows) if r['cv_horizon_low_cloud'] is not None), None)
    return {
        'location_id': skip['location_id'], 'name': skip['location_name'], 'date': skip['evaluation_date'],
        'event': skip['event_type'], 'lead': skip['days_ahead'], 'created_at': at,
        'kind': 'evening' if EVENING_MARK in (skip['detail'] or '') else 'settled',
        'fresh': fresh, 'served_cone': sv['solar_low_cloud'], 'drift': fresh - sv['solar_low_cloud'],
        'served_rating': sv['rating'], 'band': band_of(fresh), 'served_model': sv['evaluation_model'],
        'region': sv['region_name'], 'outcome': outcome, 'next_model': nxt['evaluation_model'] if nxt else None,
        'next_at': nxt['forecast_run_at'] if nxt else None,
        'next_triage': bool(nxt and nxt['rating'] is None),
        'stale_hours': (nxt['forecast_run_at'] - at).total_seconds() / 3600.0 if nxt else None,
        'era5': era5, 'job_run_id': skip['job_run_id'], 'neighbour': False,
    }, None


def sky_of(r: Dict[str, object], loc: Dict[int, tuple]) -> bool:
    types = loc[r['location_id']][0] if r['location_id'] in loc else r['loc_types']
    return premise.is_sky_location(types)


def parse_cutoff(text: str) -> datetime:
    """Strictly YYYY-MM-DDTHH:MM:SS (naive UTC, zero-padded, no zone or fraction)."""
    if re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}', text):
        try:
            return datetime.strptime(text, '%Y-%m-%dT%H:%M:%S')
        except ValueError:
            pass
    raise argparse.ArgumentTypeError('not a naive UTC YYYY-MM-DDTHH:MM:SS: %r' % text)


def cutoff_drop(u: Dict[str, object], cutoff: datetime) -> Optional[str]:
    """Why the cut-off removes a chosen unit, or None. With no next look, the event must already have been over (its
    date before the cut-off's), or a look at or after the cut-off could have been missed."""
    if u['next_at'] is not None:
        return CUT_NEXT if u['next_at'] >= cutoff else None
    return None if u['date'] < cutoff.date().isoformat() else CUT_OPEN


def build_units(disps: Sequence[Dict[str, object]], by_slot, loc, keep=None, cutoff: Optional[datetime] = None,
                cut: Optional[Counter] = None):
    """One unit per slot: its FIRST qualifying skip (a later skip of the slot is not a new observation).
    ``keep`` filters skips before the first is chosen. With ``cutoff`` the caller passes only dispositions before it,
    and a chosen unit that ``cutoff_drop`` rejects is counted in ``cut``, not replaced by a later skip. Returns (units,
    exclusion counts, slots with a skip)."""
    skips: Dict[tuple, List[Dict[str, object]]] = defaultdict(list)
    for d in disps:
        if (d['disposition'] != SKIP or d['solar_low_cloud'] is None or d['event_type'] not in EVENTS
                or not sky_of(d, loc) or (keep is not None and not keep(d))):
            continue
        skips[(d['location_id'], d['evaluation_date'], d['event_type'])].append(d)
    units: List[Dict[str, object]] = []
    excl: Counter = Counter()
    for key in sorted(skips, key=str):
        rows = by_slot.get(key, ())
        first_reason = None
        found = None
        for s in sorted(skips[key], key=lambda x: (x['created_at'], x['disposition_id'])):
            u, why = qualify(s, rows)
            if u is not None:
                found = u
                break
            first_reason = first_reason or why
        if found is None:
            excl[first_reason] += 1
            continue
        why_cut = cutoff_drop(found, cutoff) if cutoff is not None else None
        if why_cut is None:
            units.append(found)
        elif cut is not None:
            cut[why_cut] += 1
    mark_neighbours(units, disps)
    return units, excl, len(skips)


def mark_neighbours(units: Sequence[Dict[str, object]], disps: Sequence[Dict[str, object]]) -> None:
    """Item 4: a low-cloud SKIPPED_TRIAGED within 5 km, same cycle (job run), date and event (the cases A marks)."""
    stood: Dict[tuple, List[Dict[str, object]]] = defaultdict(list)
    for d in disps:
        if d['disposition'] == TRIAGED and is_low_cloud_reason(d['detail']) and d.get('loc_lat') is not None:
            stood[(d['job_run_id'], d['evaluation_date'], d['event_type'])].append(d)
    coords: Dict[int, Tuple[float, float]] = {}
    for d in disps:
        if d.get('loc_lat') is not None and d.get('loc_lon') is not None:
            coords[d['location_id']] = (d['loc_lat'], d['loc_lon'])
    for u in units:
        me = coords.get(u['location_id'])
        if me is None:
            continue
        u['neighbour'] = any(
            n['location_id'] != u['location_id'] and haversine_km(me[0], me[1], n['loc_lat'], n['loc_lon']) <= NEIGHBOUR_KM
            for n in stood.get((u['job_run_id'], u['date'], u['event']), ()))


def group_of(u: Dict[str, object], bar: int) -> str:
    if u['drift'] >= bar:
        return 'drifted'
    if u['drift'] <= -bar:
        return 'mirror'
    return 'steady'


# ------------------------------------------------------------------ statistics

NB = len(BAND_LABELS)
I_POP, I_DRIFTED, I_HARM = 0, 1, 2
I_BAND = 3                       # then per band: drifted n, drifted downgraded, steady n, steady downgraded


def date_counts(units: Sequence[Dict[str, object]], bar: int) -> Dict[str, Tuple[int, ...]]:
    """Additive counters per slot date: population, drifted, harm, then the four counters of each band (outcome-usable
    slots only)."""
    out: Dict[str, List[int]] = {}
    for u in units:
        c = out.setdefault(u['date'], [0] * (I_BAND + 4 * NB))
        g = group_of(u, bar)
        c[I_POP] += 1
        c[I_DRIFTED] += g == 'drifted'
        if u['outcome'] not in ('down', 'held') or g == 'mirror':
            continue
        down = u['outcome'] == 'down'
        o = I_BAND + 4 * u['band']
        if g == 'drifted':
            c[o] += 1
            c[o + 1] += down
            c[I_HARM] += down
        else:
            c[o + 2] += 1
            c[o + 3] += down
    return {d: tuple(c) for d, c in out.items()}


def _band(t: Tuple[int, ...], b: int) -> Tuple[int, int, int, int]:
    o = I_BAND + 4 * b
    return t[o], t[o + 1], t[o + 2], t[o + 3]


def s_pdrift(t):
    return t[I_DRIFTED] / t[I_POP] if t[I_POP] else None


def s_pdown_drift(t):
    nd = sum(_band(t, b)[0] for b in range(NB))
    return sum(_band(t, b)[1] for b in range(NB)) / nd if nd else None


def s_pdown_steady_raw(t):
    ns = sum(_band(t, b)[2] for b in range(NB))
    return sum(_band(t, b)[3] for b in range(NB)) / ns if ns else None


def s_pdown_steady_w(t):
    """Steady downgrade rate weighted to the drifted slots' band mix; None when a drifted band has no steady slot."""
    nd = sum(_band(t, b)[0] for b in range(NB))
    if not nd:
        return None
    total = 0.0
    for b in range(NB):
        d, _, ns, ks = _band(t, b)
        if d == 0:
            continue
        if ns == 0:
            return None
        total += (d / nd) * (ks / ns)
    return total


def s_delta_w(t):
    a, b = s_pdown_drift(t), s_pdown_steady_w(t)
    return None if a is None or b is None else a - b


def s_delta_raw(t):
    a, b = s_pdown_drift(t), s_pdown_steady_raw(t)
    return None if a is None or b is None else a - b


def analyse(units: Sequence[Dict[str, object]], bar: int, draws: int, seed: int, blocks: Sequence[int] = BLOCKS):
    """Counts, gates inputs, point estimates and bootstrap intervals for one drift bar."""
    dc = date_counts(units, bar)
    tot = tuple(sum(c[i] for c in dc.values()) for i in range(I_BAND + 4 * NB)) if dc else (0,) * (I_BAND + 4 * NB)
    groups = Counter(group_of(u, bar) for u in units)
    n_days = len(stats._calendar_days(dc)) if dc else 0
    res = {
        'pop': len(units), 'dates': len({u['date'] for u in units}), 'groups': groups,
        'drifted_dates': len({u['date'] for u in units if group_of(u, bar) == 'drifted'}),
        'n_days': n_days, 'tot': tot,
        'pdrift': s_pdrift(tot), 'pdown_drift': s_pdown_drift(tot), 'pdown_steady_w': s_pdown_steady_w(tot),
        'pdown_steady_raw': s_pdown_steady_raw(tot), 'delta_w': s_delta_w(tot), 'delta_raw': s_delta_raw(tot),
        'harm_per_day': tot[I_HARM] / n_days if n_days else None,
        'nd': sum(_band(tot, b)[0] for b in range(NB)), 'kd': sum(_band(tot, b)[1] for b in range(NB)),
        'ns': sum(_band(tot, b)[2] for b in range(NB)), 'ks': sum(_band(tot, b)[3] for b in range(NB)),
        'ci': {}, 'dropped': {},
    }

    def harm(t):
        return t[I_HARM] / n_days if n_days else None
    stat_fns = {'pdrift': s_pdrift, 'pdown_drift': s_pdown_drift, 'pdown_steady_w': s_pdown_steady_w,
                'delta_w': s_delta_w, 'delta_raw': s_delta_raw, 'harm': harm}
    for blk in blocks:
        for name, fn in stat_fns.items():
            vals, dropped = stats.bootstrap_counts_ex(dc, fn, blk, draws, seed) if dc else ([], 0)
            res['ci'][(name, blk)] = stats.percentile_interval(vals)
            res['dropped'][(name, blk)] = dropped / draws if draws else 0.0
    return res


def decide(pop: int, pop_dates: int, steady: int, drifted: int, drifted_dates: int, dropped_fraction: float,
           harm_ci: Interval, delta_ci: Interval, pdown_ci: Interval) -> int:
    """The seven verdict rows in order; the first that holds wins. Every bound is strict: a bound exactly at a bar
    meets neither side."""
    if pop < MIN_POP or pop_dates < MIN_POP_DATES or steady < MIN_STEADY:
        return V_COUNTS
    if dropped_fraction > stats.MAX_DROPPED_FRACTION:
        return V_DRAWS
    if harm_ci is not None and harm_ci[1] < HARM_BAR:
        return V_RARE
    if drifted < MIN_DRIFTED or drifted_dates < MIN_DRIFTED_DATES:
        return V_DRIFTED
    if delta_ci is not None and pdown_ci is not None and delta_ci[0] > 0 and pdown_ci[0] > DOWN_BAR:
        return V_MATTERS
    if (delta_ci is not None and delta_ci[1] < 0) or (pdown_ci is not None and pdown_ci[1] < DOWN_BAR):
        return V_HARMLESS
    return V_INCONCLUSIVE


def stopping_state(cone_dates: Sequence[date], counts_met: bool,
                   latest: Optional[date] = None) -> Tuple[str, int, int]:
    """('wait_dates' | 'wait_gates' | 'run', distinct dates, day number). Day 1 is the first date with a non-null cone;
    the day number is today's position since it (latest B date, or ``latest`` when a cut-off has trimmed
    ``cone_dates``: time goes on after the cut-off although its data is not used)."""
    ds = sorted(set(cone_dates))
    if not ds:
        return 'wait_dates', 0, 0
    day_no = ((latest or ds[-1]) - ds[0]).days + 1
    if len(ds) < MIN_B_DATES:
        return 'wait_dates', len(ds), day_no
    if not counts_met and day_no < GIVE_UP_DAY:
        return 'wait_gates', len(ds), day_no
    return 'run', len(ds), day_no


# ------------------------------------------------------------------ report

def pct(x: Optional[float]) -> str:
    return '-' if x is None else '%.1f%%' % (100 * x)


def ci_txt(ci: Interval, as_pct: bool = True) -> str:
    if ci is None:
        return '[-]'
    return '[%s, %s]' % ((pct(ci[0]), pct(ci[1])) if as_pct else ('%.2f' % ci[0], '%.2f' % ci[1]))


def wilson_txt(k: int, n: int) -> str:
    w = stats.wilson(k, n)
    return '-' if w is None else '%d/%d %s [%s, %s]' % (k, n, pct(w[0]), pct(w[1]), pct(w[2]))


def blocks_txt(res, name: str, as_pct: bool = True) -> str:
    return '; '.join('%d-day %s' % (b, ci_txt(res['ci'][(name, b)], as_pct)) for b in BLOCKS)


def median(vals: Sequence[float]) -> float:
    s = sorted(vals)
    n = len(s)
    return s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2


def era5_share(units: Sequence[Dict[str, object]]) -> Tuple[int, int, int]:
    """(ERA5 sides with the fresh cone, with either side counted, no ERA5 or an exact tie)."""
    side = n = skipped = 0
    for u in units:
        if u['era5'] is None or abs(u['era5'] - u['fresh']) == abs(u['era5'] - u['served_cone']):
            skipped += 1
            continue
        n += 1
        side += abs(u['era5'] - u['fresh']) < abs(u['era5'] - u['served_cone'])
    return side, n, skipped


def sens_line(label: str, units: Sequence[Dict[str, object]], bar: int, draws: int, seed: int) -> str:
    r = analyse(units, bar, draws, seed, blocks=(DECIDING_BLOCK,))
    return ('| %s | %d | %d | %d | %s %s | %s %s | %s %s |' % (
        label, r['pop'], r['groups']['drifted'], r['groups']['steady'],
        pct(r['pdrift']), ci_txt(r['ci'][('pdrift', DECIDING_BLOCK)]),
        pct(r['pdown_drift']), ci_txt(r['ci'][('pdown_drift', DECIDING_BLOCK)]),
        '-' if r['delta_w'] is None else '%+.1f pts' % (100 * r['delta_w']),
        ci_txt(r['ci'][('delta_w', DECIDING_BLOCK)])))


def split_table(title: str, units: Sequence[Dict[str, object]], keyfn, bar: int) -> List[str]:
    groups: Dict[object, List[Dict[str, object]]] = defaultdict(list)
    for u in units:
        groups[keyfn(u)].append(u)
    L = ['', '**%s** (descriptive)' % title, '', '| group | slots | drifted | downgraded among drifted |', '|---|---|---|---|']
    for k in sorted(groups, key=str):
        us = groups[k]
        dr = [u for u in us if group_of(u, bar) == 'drifted']
        dd = [u for u in dr if u['outcome'] in ('down', 'held')]
        down = sum(u['outcome'] == 'down' for u in dd)
        L.append('| %s | %d | %s | %s |' % (
            k, len(us), '%d/%d' % (len(dr), len(us)) if len(us) < SPLIT_MIN else wilson_txt(len(dr), len(us)),
            '%d/%d' % (down, len(dd)) if len(dd) < SPLIT_MIN else wilson_txt(down, len(dd))))
    return L


def context_rows(disps, by_slot, loc):
    """Item 6: the drift of every triaged slot (any disposition with a fresh cone) with a 3-star-plus served row,
    stand-downs included. The first such disposition of each slot. Returns (bucket counts, per-category counts, labels)."""
    lower = (-39, -19, 0, 20, 40)
    labels = ('<= -40', '-39..-20', '-19..-1', '0..19', '20..39', '>= 40')
    first: Dict[tuple, Dict[str, object]] = {}
    for d in sorted(disps, key=lambda x: (x['created_at'], x['disposition_id'])):
        if d['solar_low_cloud'] is None or d['event_type'] not in EVENTS or not sky_of(d, loc):
            continue
        first.setdefault((d['location_id'], d['evaluation_date'], d['event_type']), d)
    buckets: Counter = Counter()
    cats: Counter = Counter()
    for key, d in first.items():
        sv = served_row(by_slot.get(key, ()), d['created_at'])
        if sv is None or sv['solar_low_cloud'] is None or sv['rating'] < MIN_SERVED_RATING:
            continue
        drift = d['solar_low_cloud'] - sv['solar_low_cloud']
        i = sum(drift >= lb for lb in lower)
        buckets[labels[i]] += 1
        cats[(d['disposition'], drift >= DRIFT_BAR)] += 1
    return buckets, cats, labels


def cone_dates_of(disps: Sequence[Dict[str, object]]) -> List[date]:
    return sorted({d['created_at'].date() for d in disps if d['solar_low_cloud'] is not None})


def render(frows, disps, null_id: int, draws: int, seed: int, cutoff: Optional[datetime] = None):
    """(report text, verdict row or None, state, units, details)."""
    by_slot, loc = forecast_index(frows)
    latest = None
    if cutoff is not None:
        all_dates = cone_dates_of(disps)
        latest = all_dates[-1] if all_dates else None
        disps = [d for d in disps if d['created_at'] < cutoff]
    cut: Counter = Counter()
    units, excl, n_skip_slots = build_units(disps, by_slot, loc, cutoff=cutoff, cut=cut)
    main = analyse(units, DRIFT_BAR, draws, seed)
    g = main['groups']
    counts_met = (main['pop'] >= MIN_POP and main['dates'] >= MIN_POP_DATES and g['steady'] >= MIN_STEADY
                  and g['drifted'] >= MIN_DRIFTED and main['drifted_dates'] >= MIN_DRIFTED_DATES)
    cone_dates = cone_dates_of(disps)
    state, n_dates, day_no = stopping_state(cone_dates, counts_met, latest)
    dropped = max(main['dropped'][('delta_w', DECIDING_BLOCK)], main['dropped'][('pdown_drift', DECIDING_BLOCK)])
    row = None
    if state == 'run':
        row = decide(main['pop'], main['dates'], g['steady'], g['drifted'], main['drifted_dates'], dropped,
                     main['ci'][('harm', DECIDING_BLOCK)], main['ci'][('delta_w', DECIDING_BLOCK)],
                     main['ci'][('pdown_drift', DECIDING_BLOCK)])
    A = []
    A.append('# Skipped-slot drift (plan section 5)')
    A.append('')
    if cutoff is not None:
        A.append('**Cut-off %s UTC:** only slots whose skip and next look both come before it are used, and only '
                 'dispositions before it (the day number still runs to the latest export date). Fewer days may mean no '
                 'verdict.' % cutoff.isoformat())
        A.append('')
    if state == 'wait_dates':
        A.append('**NO VERDICT YET: %d distinct date(s) of disposition data with a non-null cone; the first verdict is '
                 'allowed on the %dth.**' % (n_dates, MIN_B_DATES))
    elif state == 'wait_gates':
        A.append('**NO VERDICT YET: day %d of %d, and a count gate (population, steady or drifted) is not met. Counts below; run '
                 'again.**' % (day_no, GIVE_UP_DAY))
    else:
        A.append('**VERDICT: %s** (row %d)' % (V_NAMES[row], row))
    A.append('')
    A.append('Measurement, not a decision. ERA5 is a ~31 km reanalysis, not an observation. This says only "the next '
             'look disagreed with what was served", never "the served rating was wrong".')
    A.append('')
    A.append('## Counts and gates')
    A.append('')
    A.append('- B data: %d distinct created_at date(s) with a non-null cone, day %d (day 1 = %s). Stopping rule: no '
             'verdict before date %d, nor before day %d while any count gate (population, steady, drifted) is unmet.'
             % (n_dates, day_no, cone_dates[0].isoformat() if cone_dates else '-', MIN_B_DATES, GIVE_UP_DAY))
    A.append('- Disposition rows dropped for a null location_id: %d.' % null_id)
    A.append('- Slots with a qualifying-type skip (sky, SUNRISE/SUNSET, %s, non-null cone): %d; in the population: %d; '
             'excluded: %d.' % (SKIP, n_skip_slots, main['pop'], sum(excl.values())))
    for why, n in sorted(excl.items()):
        A.append('  - excluded, %s: %d' % (why, n))
    if cutoff is not None:
        A.append('- Dropped by the cut-off (outside the population, in no rate or gate): %d (%s: %d; %s: %d).' % (
            sum(cut.values()), CUT_NEXT, cut[CUT_NEXT], CUT_OPEN, cut[CUT_OPEN]))
    A.append('- **Population gate** (>= %d slots on >= %d dates): %d slots on %d dates, %s.' % (
        MIN_POP, MIN_POP_DATES, main['pop'], main['dates'],
        'met' if main['pop'] >= MIN_POP and main['dates'] >= MIN_POP_DATES else 'NOT met'))
    A.append('- **Drifted gate** (>= %d slots on >= %d dates): %d on %d, %s.' % (
        MIN_DRIFTED, MIN_DRIFTED_DATES, g['drifted'], main['drifted_dates'],
        'met' if g['drifted'] >= MIN_DRIFTED and main['drifted_dates'] >= MIN_DRIFTED_DATES else 'NOT met'))
    A.append('- **Steady gate** (>= %d slots): %d, %s.' % (MIN_STEADY, g['steady'],
                                                         'met' if g['steady'] >= MIN_STEADY else 'NOT met'))
    A.append('- Mirror (fell by %d or more): %d.' % (DRIFT_BAR, g['mirror']))
    out = Counter(u['outcome'] for u in units)
    A.append('- Next run: downgraded %d, held %d; excluded and counted: other stand-down %d, no later row %d.' % (
        out['down'], out['held'], out['other_standdown'], out['none']))
    A.append('- **Bootstrap draws dropped** (no drifted slot or an empty matched band), %d-day: %s (more than %d%% is '
             'INCONCLUSIVE (draws)).' % (DECIDING_BLOCK, pct(dropped), int(100 * stats.MAX_DROPPED_FRACTION)))
    A.append('')
    A.append('## Numbers')
    A.append('')
    A.append('1. **p_drift** = drifted / population = %s. Wilson %s. Date-block bootstrap: %s.' % (
        pct(main['pdrift']), wilson_txt(g['drifted'], main['pop']), blocks_txt(main, 'pdrift')))
    A.append('2. **p_down|drift** = %s (%s). Bootstrap: %s.' % (
        pct(main['pdown_drift']), wilson_txt(main['kd'], main['nd']), blocks_txt(main, 'pdown_drift')))
    A.append('   **p_down|steady,w** (band-weighted to the drifted mix) = %s. Bootstrap: %s. Raw steady, unweighted: %s.' % (
        pct(main['pdown_steady_w']), blocks_txt(main, 'pdown_steady_w'), wilson_txt(main['ks'], main['ns'])))
    A.append('   **Delta_w** = %s. Bootstrap: %s.' % (
        '-' if main['delta_w'] is None else '%+.1f pts' % (100 * main['delta_w']), blocks_txt(main, 'delta_w')))
    A.append('   Raw Delta (unweighted) = %s. Bootstrap: %s.' % (
        '-' if main['delta_raw'] is None else '%+.1f pts' % (100 * main['delta_raw']),
        blocks_txt(main, 'delta_raw')))
    A.append('   Drifted slots by band (drifted n, downgraded; steady n, downgraded): ' + '; '.join(
        '%s: %s' % (BAND_LABELS[b], '/'.join(str(x) for x in _band(main['tot'], b))) for b in range(NB)))
    stale = [u['stale_hours'] for u in units if group_of(u, DRIFT_BAR) == 'drifted' and u['outcome'] == 'down'
             and u['stale_hours'] is not None]
    A.append('3. **Harm per day**: drifted-and-downgraded %d+ star slots per day = %s over %d calendar days. '
             'Bootstrap: %s. Hours each served stale (disposition to next row): %s.' % (
                 MIN_SERVED_RATING, '-' if main['harm_per_day'] is None else '%.2f' % main['harm_per_day'],
                 main['n_days'], blocks_txt(main, 'harm', False),
                 'n=%d, median %.1f, mean %.1f, max %.1f' % (len(stale), median(stale), sum(stale) / len(stale),
                                                              max(stale)) if stale else 'none'))
    nb = [u for u in units if u['neighbour']]
    nbd = [u for u in nb if group_of(u, DRIFT_BAR) == 'drifted']
    nbo = [u for u in nbd if u['outcome'] in ('down', 'held')]
    A.append('4. **Neighbour split** (descriptive): slots with a low-cloud %s within %g km in the same cycle: %d of %d. '
             'Drifted among them: %s. Downgrade rate among drifted: %s. Drift of those slots (min / median / max): %s.' % (
                 TRIAGED, NEIGHBOUR_KM, len(nb), len(units), wilson_txt(len(nbd), len(nb)),
                 wilson_txt(sum(u['outcome'] == 'down' for u in nbo), len(nbo)),
                 '%d / %.0f / %d' % (min(u['drift'] for u in nb), median([u['drift'] for u in nb]),
                                     max(u['drift'] for u in nb)) if nb else '-'))
    dr_e, mi_e = era5_share([u for u in units if group_of(u, DRIFT_BAR) == 'drifted']), \
        era5_share([u for u in units if group_of(u, DRIFT_BAR) == 'mirror'])
    if dr_e[1] == 0 and mi_e[1] == 0:
        A.append('5. **ERA5 cross-check** (never deciding): not available (no cloud_verification row on any drifted or '
                 'mirror slot).')
    else:
        diff = ('-' if not dr_e[1] or not mi_e[1] else '%+.1f pts' % (100 * (dr_e[0] / dr_e[1] - mi_e[0] / mi_e[1])))
        A.append('5. **ERA5 cross-check** (never deciding): share where ERA5 sides with the fresh cone: drifted %s '
                 '(no ERA5 or tie: %d); mirror (the control for ERA5\'s known under-read) %s (%d). Drifted minus '
                 'mirror: %s.' % (wilson_txt(dr_e[0], dr_e[1]), dr_e[2], wilson_txt(mi_e[0], mi_e[1]), mi_e[2], diff))
    buckets, cats, labels = context_rows(disps, by_slot, loc)
    A.append('6. **Context**: drift of every triaged slot with a %d+ star served row, stand-downs included (the '
             'truncation at the line is visible; drifts that crossed it left through triage): %s.' % (
                 MIN_SERVED_RATING, ', '.join('%s: %d' % (b, buckets[b]) for b in labels)))
    A.append('   Drift >= %d by disposition: %s.' % (DRIFT_BAR, '; '.join(
        '%s %d of %d' % (k, cats[(k, True)], cats[(k, True)] + cats[(k, False)])
        for k in sorted({c[0] for c in cats})) or 'none'))
    A.append('')
    A.append('## Sensitivities (printed beside; never deciding)')
    A.append('')
    A.append('| variant | slots | drifted | steady | p_drift | p_down\\|drift | Delta_w |')
    A.append('|---|---|---|---|---|---|---|')
    for bar in BAR_SENSITIVITY:
        A.append(sens_line('drift bar %d' % bar, units, bar, draws, seed))
    for label, keep in (('SETTLED skips only', lambda d: EVENING_MARK not in (d['detail'] or '')),
                        ('evening deferrals only', lambda d: EVENING_MARK in (d['detail'] or '')),
                        ('sunsets only', lambda d: d['event_type'] == 'SUNSET')):
        A.append(sens_line(label, build_units(disps, by_slot, loc, keep, cutoff)[0], DRIFT_BAR, draws, seed))
    same = [u for u in units if u['next_triage'] or (u['served_model'] and u['served_model'] == u['next_model'])]
    A.append(sens_line('same model at served and next row', same, DRIFT_BAR, draws, seed))
    A.append('')
    A.append('3- and 7-day blocks are printed beside each interval above.')
    A.append('')
    A.append('## Splits (descriptive; no follow-on plan may rest on a split)')
    A += split_table('By month', units, lambda u: u['date'][:7], DRIFT_BAR)
    A += split_table('By region', units, lambda u: u['region'] or 'unknown', DRIFT_BAR)
    A += split_table('By lead', units, lambda u: 'T+%s' % u['lead'], DRIFT_BAR)
    A.append('')
    return '\n'.join(A) + '\n', row, state, units, {'excluded': excl, 'cut': cut, 'null_id': null_id, 'main': main}


def write_units(units, path: str) -> None:
    cols = ['location_id', 'name', 'date', 'event', 'lead', 'created_at', 'kind', 'fresh', 'served_cone', 'drift',
            'served_rating', 'band', 'outcome', 'stale_hours', 'neighbour', 'era5', 'served_model', 'next_model']
    with open(path, 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        w.writerow(cols)
        for u in units:
            w.writerow([BAND_LABELS[u[c]] if c == 'band' else ('' if u[c] is None else u[c]) for c in cols])


def confined(path: str, root: str) -> str:
    """The resolved ``path``; ValueError when it is not inside ``root`` (symlinks and ``..`` are resolved first)."""
    resolved = os.path.realpath(path)
    if os.path.commonpath([root, resolved]) != root:
        raise ValueError('%s is outside %s' % (resolved, root))
    return resolved


def main(argv: Optional[Sequence[str]] = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--forecasts', nargs='+', required=True, help='export_forecasts.sql output (several: joined)')
    ap.add_argument('--dispositions', nargs='+', required=True, help='export_dispositions.sql output (several: joined)')
    ap.add_argument('--out', default='out')
    ap.add_argument('--draws', type=int, default=DRAWS)
    ap.add_argument('--seed', type=int, default=SEED)
    ap.add_argument('--cutoff', type=parse_cutoff,
                    help='naive UTC YYYY-MM-DDTHH:MM:SS: use only skips and next looks before it')
    args = ap.parse_args(argv)
    root = os.path.realpath(os.getcwd())
    try:
        out_dir = confined(args.out, root)
        path = confined(os.path.join(out_dir, 'drift.md'), root)
        units_path = confined(os.path.join(out_dir, 'drift_slots.csv'), root)
    except ValueError:
        print('error: --out must be inside the working directory (%s)' % root, file=sys.stderr)
        return 2
    try:
        forecast_paths = [confined(p, root) for p in args.forecasts]
        disposition_paths = [confined(p, root) for p in args.dispositions]
    except ValueError:
        print('error: --forecasts/--dispositions must be inside the working directory (%s)' % root, file=sys.stderr)
        return 2
    try:
        frows = load_forecasts(forecast_paths)
        disps, null_id = load_dispositions(disposition_paths)
    except (ValueError, OSError) as e:
        print('error: %s' % e, file=sys.stderr)
        return 2
    report, row, state, units, _ = render(frows, disps, null_id, args.draws, args.seed, args.cutoff)
    os.makedirs(out_dir, exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(report)
    write_units(units, units_path)
    print('wrote %s' % path)
    if row is None:
        print('NO VERDICT YET (%s): see the counts in %s' % (state, path), file=sys.stderr)
        return 3
    print('VERDICT: %s' % V_NAMES[row])
    return 0


if __name__ == '__main__':
    sys.exit(main())
