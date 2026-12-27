#!/usr/bin/env python3
"""Late low-cloud downgrade measurement for late-downgrade-plan.md. No network, no spend.

Usage: python3 latedown.py p1_forecasts.csv --out out/ [--draws N] [--seed S] [--same-day [--min-gap-hours 2]]

Question (plan section 2): among slots where the T+0 run rated lower than the T+1 run AND read clearly more horizon
low cloud (a late downgrade, D), how often does ERA5 side with the T+1 run's low cloud (a)? And is that more than
ERA5's general disagreement with the forecast would produce on its own (S = a - u_w, where u_w is the mirror set U,
runs that rated higher and read clearly less low cloud, level-matched to D's mix of cloud amounts)? The verdict
table of plan section 4 is fixed in advance and is implemented here exactly; the first row that holds wins. This is
measurement, not a decision: only a LATE-RISE FLAW leads to a next step, a separate reviewed plan (section 7), and
nothing here changes the prompt, triage or any rating.

--same-day (same-day-downgrade-plan.md) runs the same definitions and statistics on a different pair: L is the latest
eligible days_ahead = 0 run (the one served at the event) and E the latest eligible days_ahead = 0 run at least
--min-gap-hours before it. E takes the T+1 run's place and L the T+0 run's, so "a" is the share of D slots where ERA5
sides with the earlier T+0 run. It adds the overwrite subset O and its mirror O' (S_O, no verdict of its own), the
same-day sensitivities and splits and a selection report, and writes out/sameday.md and out/sameday_slots.csv. The
default mode's output is unchanged.

ERA5 is a reanalysis, not an observation. It is a model reconstruction on a ~31 km grid; it cannot see a river
corridor, and where it and the forecast models share a bias (a North Sea winter stratus bias is the suspected case) the
comparison flatters both runs equally and pushes a toward 50%. A verdict says "the late run moved away from ERA5",
never "the sky was better than forecast". Nothing here says whether any sky was good.

The Wilson intervals (W) treat slots as independent. They are not: many locations share one weather situation on a
date. The verdict uses the 95% date-block bootstrap interval (5-day moving blocks of calendar days, 2,000 draws;
stats.bootstrap_counts_ex as premise.block_rate uses it), with 3 and 7 days as sensitivity. D and U are resampled on
the same days and u_w is recomputed in every draw. Read W as a floor on the width.

Population: sky locations (premise.is_sky_location), SUNRISE and SUNSET, rows eligible as in premise.build_slots (run
before the event, batch state null or SCORED; build_slots itself keeps only the latest run, so only its filter is
reused). Per (location, date, event) the T+1 run is the latest eligible run with days_ahead = 1 and the T+0 run the
latest with days_ahead = 0. A run weather triage stood down on low cloud (lowdeck.low_cloud_triage) counts as rating 1.
Every engine is kept (batch, sync, triage). ERA5 is read from the T+0 run's cloud_verification row; newer slots with
none are dropped and counted, never imputed.
"""
from __future__ import annotations

import argparse
import csv
import os
import sys
from collections import Counter, defaultdict
from datetime import timedelta
from statistics import median
from typing import Callable, Dict, List, NamedTuple, Optional, Sequence, Tuple

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lowdeck  # noqa: E402
import premise  # noqa: E402
import stats  # noqa: E402

# ------------------------------------------------------------------ plan constants (sections 3 and 4; fixed)

RISE_MIN = 20                 # D: the driver rose by at least this many points (U: fell by at least this)
RISE_MIN_SENSITIVITY = 30     # sensitivity: rise threshold 30 instead of 20
DECISIVE_MARGIN = 10          # sensitivity: the winning run closer to ERA5 by at least this many points
ERA5_MISMATCH_POINTS = 5      # T+0 and T+1 ERA5 rows on the driver may differ by this much
ERA5_MISMATCH_MAX_SHARE = 0.01   # more than this share of eligible pairs differing stops the script
PHANTOM_FORECAST_MIN = 60     # phantom (descriptive): driver forecast at T+0 at or above this
PHANTOM_ERA5_MAX = 20         # ... and ERA5 below this
LEVEL_BANDS = ((0, 40), (40, 70), (70, 100))   # on (T0 + T1) / 2, lower bound inclusive, upper exclusive
BAND_LABELS = ('0-40', '40-70', '70-100')
A_NULL = 0.5                  # a under the null: ERA5 sides with T+1 half the time
S_NEGLIGIBLE = 0.10           # verdict 7: upper bound of S below this
D_MIN_SLOTS = 30
D_MIN_DATES = 10
U_MIN_SLOTS = 20
U_MIN_DATES = 8
MAX_DROPPED_FRACTION = stats.MAX_DROPPED_FRACTION   # 5% of the draws
BLOCK_DAYS = (stats.DEFAULT_BLOCK_DAYS, 3, 7)       # 5 is the verdict's; 3 and 7 are sensitivity
DEFAULT_DRAWS = stats.DEFAULT_DRAWS
DEFAULT_SEED = stats.DEFAULT_SEED
SPLIT_MIN_SLOTS = 10          # a split with fewer slots prints its count and no rate
TRIAGE_60_ROLLOUT = '2026-11-16'   # CloudVerificationService.TRIAGE_60_ROLLOUT (compared with the T+0 run date)
DENSEST_DATE = lowdeck.SENSITIVITY_EXCLUDE_DATE    # 2026-10-15
TRIGGER_DATES = ('2026-11-30', '2026-12-05')
TRIGGER_SLOTS = (('Copt Hill', 'copt hill', '2026-11-30', 'SUNRISE'),
                 ('Bamburgh Castle', 'bamburgh castle', '2026-12-05', 'SUNRISE'))
EVENTS = ('SUNRISE', 'SUNSET')
STAND_DOWN_RATING = 1         # a run stood down on low cloud counts as this rating

# (name, forecast column, ERA5 column); cone first so a tie in the rise goes to the cone
VARIABLES = (('cone', 'solar_low_cloud', 'cv_horizon_low_cloud'),
             ('far', 'far_solar_low_cloud', 'cv_far_low_cloud'))

# verdict rows, in the order they are tried
V_COUNTS, V_DRAWS, V_NO_FLAW, V_INCONCLUSIVE, V_A_ONLY, V_FLAW, V_BOTH_WAYS, V_CONTROL = (
    'INCONCLUSIVE (counts)', 'INCONCLUSIVE (draws)', 'NO FLAW', 'INCONCLUSIVE', 'A ONLY', 'LATE-RISE FLAW',
    'ERA5 DISAGREES BOTH WAYS', 'A, CONTROL INCONCLUSIVE')
VERDICT_NAMES = (V_COUNTS, V_DRAWS, V_NO_FLAW, V_INCONCLUSIVE, V_A_ONLY, V_FLAW, V_BOTH_WAYS, V_CONTROL)

Interval = Optional[Tuple[float, float]]

# ------------------------------------------------------------------ same-day plan constants (same-day-downgrade-plan.md)

SAME_DAY_MIN_GAP_HOURS = 2.0          # E is at least this long before L (plan 3)
SAME_DAY_GAP_SENSITIVITY = 4.0        # sensitivity: gap of this many hours or more
SAME_DAY_TRIGGER_DATES = ('2026-12-16',)
SAME_DAY_TRIGGER_SLOTS = (('Copt Hill', 'copt hill', '2026-12-16', 'SUNSET'),)
O_E_MIN_RATING = 3            # O: E was rated at least this ...
O_PRIME_L_MIN_RATING = 3      # O': ... and L (mirror) was rated at least this
O_MIN_SLOTS, O_MIN_DATES = D_MIN_SLOTS, D_MIN_DATES           # O gates as D's (30 slots, 10 dates)
O_PRIME_MIN_SLOTS, O_PRIME_MIN_DATES = U_MIN_SLOTS, U_MIN_DATES   # O' gates as U's (20 slots, 8 dates)
SWING_MIN = 40                # split: cone reading swung by this many points across the slot's T+0 and T+1 runs
LEAD_SHORT_HOURS, LEAD_LONG_HOURS = 3.0, 6.0   # split: L's lead under 3 h / 3-6 h / over 6 h


class Mode(NamedTuple):
    """What the pairing and the output call things. Internally the 't0' role is the later run (T+0, or L the served
    run) and the 't1' role the earlier (T+1, or E the earlier T+0 run); a, D, U and the siding read the same way."""
    same_day: bool
    late: str               # the 't0' role's label
    early: str              # the 't1' role's label
    suffix_early: str       # CSV column suffix replacing '_t1'
    suffix_late: str        # CSV column suffix replacing '_t0'
    side_names: Tuple[str, str]     # how the internal sides 'T1' and 'T0' print in prose and in the CSV
    trigger_dates: Tuple[str, ...]
    trigger_slots: Tuple[Tuple[str, str, str, str], ...]
    title: str
    plan: str
    out_md: str
    out_csv: str
    min_gap_hours: float = SAME_DAY_MIN_GAP_HOURS
    first_run: bool = False         # E is the first eligible T+0 run at least the gap before L (a sensitivity)


DEFAULT_MODE = Mode(False, 'T+0', 'T+1', '_t1', '_t0', ('T1', 'T0'), TRIGGER_DATES, TRIGGER_SLOTS,
                    'Late low-cloud downgrades', 'late-downgrade-plan.md', 'latedown.md', 'latedown_slots.csv')


def same_day_mode(min_gap_hours: float = SAME_DAY_MIN_GAP_HOURS, first_run: bool = False) -> Mode:
    return Mode(True, 'served T+0', 'earlier T+0', '_earlier', '_served', ('E', 'L'), SAME_DAY_TRIGGER_DATES,
                SAME_DAY_TRIGGER_SLOTS, 'Same-day low-cloud downgrades', 'same-day-downgrade-plan.md',
                'sameday.md', 'sameday_slots.csv', min_gap_hours, first_run)


# ------------------------------------------------------------------ pairs

def eligible_run(r: Dict[str, object]) -> bool:
    """premise.build_slots' filter: run before the event, batch state null or SCORED."""
    return (r['solar_event_time'] is not None and r['forecast_run_at'] is not None
            and r['forecast_run_at'] < r['solar_event_time']
            and (r['batch_state'] is None or r['batch_state'] == 'SCORED'))


def run_rating(r: Dict[str, object]) -> Tuple[Optional[int], str]:
    """(rating for this study, how it was obtained). A triage stand-down on low cloud is 1; any other triage, or a
    prompted run with no rating, is unusable (None)."""
    if r['triage_reason']:
        if lowdeck.low_cloud_triage(r):
            return STAND_DOWN_RATING, 'stand-down'
        return None, 'other triage'
    if r['rating'] is None:
        return None, 'unrated'
    return r['rating'], 'prompted'


def run_order(r: Dict[str, object]) -> tuple:
    return (r['forecast_run_at'], r['evaluation_id'] or 0)


def latest_by_lead(rows: Sequence[Dict[str, object]], mode: Mode = DEFAULT_MODE
                   ) -> Dict[tuple, Dict[int, Dict[str, object]]]:
    """(location, date, event) -> {0: the late run, 1: the early run}. Default: the latest eligible T+0 run and the
    latest eligible T+1 run. Same-day: L is the latest eligible T+0 run and E the latest (the first, in the
    first-run sensitivity) eligible T+0 run whose forecast_run_at is at least ``mode.min_gap_hours`` before L's;
    a slot with no such run has only {0: L}."""
    groups: Dict[tuple, Dict[int, list]] = defaultdict(lambda: {0: [], 1: []})
    for r in rows:
        if r['days_ahead'] in (0, 1) and eligible_run(r):
            groups[(r['location_id'], r['target_date'], r['target_type'])][r['days_ahead']].append(r)
    out: Dict[tuple, Dict[int, Dict[str, object]]] = {}
    for key, by in groups.items():
        out[key] = {}
        if mode.same_day:
            grp = by[0]
            if not grp:
                del out[key]        # no eligible T+0 run (a T+1-only slot): not a slot for this mode
                continue
            late = max(grp, key=run_order)
            out[key][0] = late
            cutoff = late['forecast_run_at'] - timedelta(hours=mode.min_gap_hours)
            early = [r for r in grp if r is not late and r['forecast_run_at'] <= cutoff]
            if early:
                out[key][1] = (min if mode.first_run else max)(early, key=run_order)
            continue
        for lead, grp in by.items():
            if grp:
                out[key][lead] = max(grp, key=run_order)
    return out


def lead_hours(r: Dict[str, object]) -> float:
    return (r['solar_event_time'] - r['forecast_run_at']).total_seconds() / 3600.0


def make_pair(key: tuple, t0: Dict[str, object], t1: Dict[str, object]) -> Dict[str, object]:
    r0, how0 = run_rating(t0)
    r1, how1 = run_rating(t1)
    why = []
    if r0 is None:
        why.append('T+0 %s' % how0)
    if r1 is None:
        why.append('T+1 %s' % how1)
    return {'key': key, 'location_id': key[0], 'date': key[1], 'event': key[2], 't0': t0, 't1': t1,
            'name': t0['loc_name'], 'sky': premise.is_sky_location(t0['loc_types']),
            'r0': r0, 'r1': r1, 'how0': how0, 'how1': how1, 'unusable': why,
            'lead0': lead_hours(t0), 'lead1': lead_hours(t1)}


def deltas(p: Dict[str, object]) -> Dict[str, Tuple[float, float, float]]:
    """name -> (T+0 forecast, T+1 forecast, rise) for each variable known at both runs."""
    out = {}
    for name, fc, _ in VARIABLES:
        a, b = p['t0'][fc], p['t1'][fc]
        if a is not None and b is not None:
            out[name] = (a, b, a - b)
    return out


def era5_of(r: Dict[str, object], name: str) -> Optional[float]:
    """The ERA5 value for a variable from a run's cloud_verification row; None with no row."""
    cv = dict((n, c) for n, _, c in VARIABLES)[name]
    return None if r['cv_id'] is None else r[cv]


def pick_driver(d: Dict[str, Tuple[float, float, float]], fall: bool) -> str:
    """The variable with the larger rise (or, for U, the larger fall); the cone on a tie."""
    best = None
    for name, _, _ in VARIABLES:
        if name not in d:
            continue
        v = -d[name][2] if fall else d[name][2]
        if best is None or v > best[1]:
            best = (name, v)
    return best[0]


def band_of(mean: float) -> int:
    """Index of the level band of (T0 + T1) / 2: [0, 40), [40, 70), [70, 100]."""
    for i, (_, hi) in enumerate(LEVEL_BANDS):
        if mean < hi:
            return i
    return len(LEVEL_BANDS) - 1


def classify(p: Dict[str, object], rise_min: float = RISE_MIN) -> Dict[str, object]:
    """{'kind': 'D' | 'U' | None, 'reason': why not, plus the driver details when kind is set}.
    D: rating(T0) < rating(T1) and the driver rose by at least rise_min. U: rating(T0) > rating(T1) and the driver
    fell by at least rise_min. The driver's ERA5 value must exist (read from the T+0 run's row)."""
    if p['unusable']:
        return {'kind': None, 'reason': 'rating unusable (%s)' % '; '.join(p['unusable'])}
    d = deltas(p)
    if not d:
        return {'kind': None, 'reason': 'no low-cloud forecast pair at both runs'}
    if p['r0'] == p['r1']:
        return {'kind': None, 'reason': 'rating unchanged'}
    fall = p['r0'] > p['r1']
    name = pick_driver(d, fall)
    f0, f1, rise = d[name]
    change = -rise if fall else rise
    if change < rise_min:
        return {'kind': None, 'reason': 'driver %s %s %g points (needs a %s of %g)' % (
            name, 'rose' if rise >= 0 else 'fell', abs(rise), 'fall' if fall else 'rise', rise_min), 'driver': name}
    e = era5_of(p['t0'], name)
    if e is None:
        return {'kind': None, 'reason': 'driver %s ERA5 missing' % name, 'driver': name, 'era5_missing': True}
    mean = (f0 + f1) / 2.0
    e1, e0 = abs(f1 - e), abs(f0 - e)
    side = 'T1' if e1 < e0 else ('T0' if e0 < e1 else 'tie')
    return {'kind': 'U' if fall else 'D', 'reason': '', 'driver': name, 'f0': f0, 'f1': f1, 'e': e,
            'mean': mean, 'band': band_of(mean), 'side': side, 'margin': abs(e1 - e0), 'change': change}


def cone_swing(runs: Sequence[Dict[str, object]]) -> Optional[float]:
    """Largest minus smallest cone reading (`solar_low_cloud`) across the runs; None with fewer than two readings."""
    vals = [r['solar_low_cloud'] for r in runs if r['solar_low_cloud'] is not None]
    return max(vals) - min(vals) if len(vals) >= 2 else None


def build_pairs(rows: Sequence[Dict[str, object]], mode: Mode = DEFAULT_MODE) -> Dict[str, object]:
    """Pairs of (late, early) runs. 't1_only' holds the slots with only one run to compare: in the default mode a T+1
    run and no T+0 run, in same-day mode a single T+0 run (no second one at least the gap before it)."""
    by_key = latest_by_lead(rows, mode)
    pairs, t1_only, t0_only = [], [], 0
    for key, by in by_key.items():
        if not by:
            continue
        if 0 in by and 1 in by:
            pairs.append(make_pair(key, by[0], by[1]))
        elif mode.same_day:
            if 0 in by:
                t1_only.append((key, by[0]))
        elif 1 in by:
            t1_only.append((key, by[1]))
        else:
            t0_only += 1
    no_t0 = 0
    if mode.same_day:
        slot_runs: Dict[tuple, list] = defaultdict(list)
        for r in rows:
            if r['days_ahead'] in (0, 1) and eligible_run(r):
                slot_runs[(r['location_id'], r['target_date'], r['target_type'])].append(r)
        for p in pairs:
            p['swing'] = cone_swing(slot_runs[p['key']])
        no_t0 = sum(1 for k, rs in slot_runs.items() if k not in by_key and premise.is_sky_location(rs[0]['loc_types']))
    pairs.sort(key=lambda p: (p['date'], p['event'], str(p['location_id'])))
    return {'by_key': by_key, 'pairs': pairs, 't1_only': t1_only, 't0_only': t0_only, 'no_t0': no_t0}


def items_of(pairs: Sequence[Dict[str, object]], rise_min: float = RISE_MIN
             ) -> Tuple[List[dict], List[dict], int]:
    """(D items, U items, count of would-be D/U slots dropped for a missing driver ERA5 value); sky pairs only."""
    d_items, u_items, missing = [], [], 0
    for p in pairs:
        if not p['sky']:
            continue
        c = classify(p, rise_min)
        if c['kind'] == 'D':
            d_items.append(dict(c, pair=p, date=p['date']))
        elif c['kind'] == 'U':
            u_items.append(dict(c, pair=p, date=p['date']))
        elif c.get('era5_missing'):
            missing += 1
    return d_items, u_items, missing


def era5_mismatch(pairs: Sequence[Dict[str, object]]) -> Tuple[int, int, List[dict]]:
    """(eligible pairs, count of pairs whose two ERA5 rows differ by more than ERA5_MISMATCH_POINTS on the driver,
    those pairs). Eligible: sky, usable ratings, a forecast driver, an ERA5 value on it at the T+0 run. The driver is
    the rise driver (the fall driver when the rating went up, the variable U would use)."""
    eligible, bad = 0, []
    for p in pairs:
        if not p['sky'] or p['unusable']:
            continue
        d = deltas(p)
        if not d:
            continue
        name = pick_driver(d, p['r0'] > p['r1'])
        e0 = era5_of(p['t0'], name)
        if e0 is None:
            continue
        eligible += 1
        e1 = era5_of(p['t1'], name)
        if e1 is not None and abs(e0 - e1) > ERA5_MISMATCH_POINTS:
            bad.append({'pair': p, 'driver': name, 'e0': e0, 'e1': e1})
    return eligible, len(bad), bad


# ------------------------------------------------------------------ statistics

def counts_of(items: Sequence[dict], offset: int, hit_side: str) -> Dict[str, List[int]]:
    """date -> additive counters (width 12): per band (hits, n) at offset + 2 * band, ties left out."""
    acc: Dict[str, List[int]] = {}
    for it in items:
        if it['side'] == 'tie':
            continue
        cur = acc.setdefault(it['date'], [0] * 12)
        cur[offset + 2 * it['band'] + 1] += 1
        if it['side'] == hit_side:
            cur[offset + 2 * it['band']] += 1
    return acc


def date_counts_of(d_items: Sequence[dict], u_items: Sequence[dict], span: Sequence[str] = ()
                   ) -> Dict[str, Tuple[int, ...]]:
    """Joint per-date counters for D (indices 0..5) and U (6..11); ``span`` dates are added as empty days so the
    resample covers the whole study window."""
    acc = {k: list(v) for k, v in counts_of(d_items, 0, 'T1').items()}
    for k, v in counts_of(u_items, 6, 'T0').items():
        cur = acc.setdefault(k, [0] * 12)
        for i in range(6, 12):
            cur[i] += v[i]
    for d in span:
        acc.setdefault(d, [0] * 12)
    return {k: tuple(v) for k, v in acc.items()}


def a_of(t: Sequence[int]) -> Optional[float]:
    n = t[1] + t[3] + t[5]
    return (t[0] + t[2] + t[4]) / n if n else None


def u_w_of(t: Sequence[int]) -> Optional[float]:
    """U's per-band rate weighted to D's band mix; None when D is empty or a band holding D has no U."""
    nd = t[1] + t[3] + t[5]
    if not nd:
        return None
    total = 0.0
    for b in range(3):
        dn, un, uk = t[2 * b + 1], t[6 + 2 * b + 1], t[6 + 2 * b]
        if dn and not un:
            return None
        if dn:
            total += (dn / nd) * (uk / un)
    return total


def s_of(t: Sequence[int]) -> Optional[float]:
    a, u = a_of(t), u_w_of(t)
    return None if a is None or u is None else a - u


def boot(dc: Dict[str, Tuple[int, ...]], fn: Callable[[Tuple[int, ...]], Optional[float]], block: int, draws: int,
         seed: int) -> Tuple[Interval, float]:
    """(95% percentile interval or None, fraction of draws dropped). The same seed gives the same resamples for a
    and S, so they are bootstrapped jointly."""
    if not dc:
        return None, 1.0
    bs, dropped = stats.bootstrap_counts_ex(dc, fn, block_days=block, draws=draws, seed=seed)
    return stats.percentile_interval(bs), dropped / draws


def distinct_dates(items: Sequence[dict]) -> int:
    return len({it['date'] for it in items if it['side'] != 'tie'})


def verdict_row(n_d: int, dates_d: int, n_u: int, dates_u: int, a_ci: Interval, a_drop: float,
                s_ci: Interval, s_drop: float, s_available: bool = True) -> Tuple[int, str, str]:
    """(row number, verdict, reason): plan section 4's ordered table, first row that holds wins, bounds strict."""
    if n_d < D_MIN_SLOTS or dates_d < D_MIN_DATES:
        return 1, V_COUNTS, 'D has %d slots on %d dates; it needs at least %d on at least %d' % (
            n_d, dates_d, D_MIN_SLOTS, D_MIN_DATES)
    if a_ci is None or a_drop > MAX_DROPPED_FRACTION:
        return 2, V_DRAWS, '%.1f%% of the draws for a were dropped (no D slot in the resample), more than %d%%' % (
            100 * a_drop, int(100 * MAX_DROPPED_FRACTION))
    lo, hi = a_ci
    if hi < A_NULL:
        return 3, V_NO_FLAW, ('the upper bound of a (%.1f%%) is below 50%%: the late downgrade sides with ERA5 more '
                              'often than not' % (100 * hi))
    if lo <= A_NULL:
        return 4, V_INCONCLUSIVE, 'the interval of a [%.1f%%, %.1f%%] includes 50%%' % (100 * lo, 100 * hi)
    why = []
    if n_u < U_MIN_SLOTS or dates_u < U_MIN_DATES:
        why.append('U has %d slots on %d dates; it needs at least %d on at least %d' % (
            n_u, dates_u, U_MIN_SLOTS, U_MIN_DATES))
    if not s_available:
        why.append('S is unavailable (a band holding D slots holds no U slot)')
    if s_available and s_ci is not None and s_drop > MAX_DROPPED_FRACTION:
        why.append('%.1f%% of the draws for S were dropped, more than %d%%' % (
            100 * s_drop, int(100 * MAX_DROPPED_FRACTION)))
    if s_available and s_ci is None and not why:
        why.append('S has no defined draw')
    if why:
        return 5, V_A_ONLY, ('the lower bound of a (%.1f%%) is above 50%%, but the control cannot be read: %s'
                             % (100 * lo, '; '.join(why)))
    slo, shi = s_ci
    if slo > 0:
        return 6, V_FLAW, 'the lower bound of S (%+.1f points) is above 0' % (100 * slo)
    if shi < S_NEGLIGIBLE:
        return 7, V_BOTH_WAYS, ('the upper bound of S (%+.1f points) is below +10: the late rise is no worse than '
                                'the late fall, within 10 points' % (100 * shi))
    return 8, V_CONTROL, 'the interval of S [%+.1f, %+.1f] points includes 0 and reaches +10 or more' % (
        100 * slo, 100 * shi)


def summarise(d_items: Sequence[dict], u_items: Sequence[dict], draws: int, seed: int,
              span: Sequence[str] = (), blocks: Sequence[int] = (BLOCK_DAYS[0],)) -> Dict[str, object]:
    """Counts, point estimates, bootstrap intervals per block length (the first is the verdict's) and the verdict."""
    dc = date_counts_of(d_items, u_items, span)
    total = tuple(sum(v[i] for v in dc.values()) for i in range(12)) if dc else (0,) * 12
    nd, nu = total[1] + total[3] + total[5], total[7] + total[9] + total[11]
    kd, ku = total[0] + total[2] + total[4], total[6] + total[8] + total[10]
    out: Dict[str, object] = {
        'n_d': nd, 'k_d': kd, 'n_u': nu, 'k_u': ku, 'ties_d': sum(1 for i in d_items if i['side'] == 'tie'),
        'ties_u': sum(1 for i in u_items if i['side'] == 'tie'), 'dates_d': distinct_dates(d_items),
        'dates_u': distinct_dates(u_items), 'a': a_of(total), 'u': (ku / nu if nu else None), 'u_w': u_w_of(total),
        's': s_of(total), 'bands_d': [(total[2 * b], total[2 * b + 1]) for b in range(3)],
        'bands_u': [(total[6 + 2 * b], total[6 + 2 * b + 1]) for b in range(3)], 'a_ci': {}, 's_ci': {},
        'a_drop': {}, 's_drop': {}}
    for b in blocks:
        out['a_ci'][b], out['a_drop'][b] = boot(dc, a_of, b, draws, seed)
        out['s_ci'][b], out['s_drop'][b] = boot(dc, s_of, b, draws, seed)
    b0 = blocks[0]
    out['verdict'] = verdict_row(nd, out['dates_d'], nu, out['dates_u'], out['a_ci'][b0], out['a_drop'][b0],
                                 out['s_ci'][b0], out['s_drop'][b0], out['s'] is not None)
    return out


# ------------------------------------------------------------------ rendering helpers

def pct(x: Optional[float]) -> str:
    return '-' if x is None else '%.1f%%' % (100 * x)


def pts(x: Optional[float]) -> str:
    return '-' if x is None else '%+.1f' % (100 * x)


def ci_txt(ci: Interval, signed: bool = False) -> str:
    if ci is None:
        return 'n/a'
    f = pts if signed else pct
    return '[%s, %s]' % (f(ci[0]), f(ci[1]))


def wilson_txt(k: int, n: int) -> str:
    w = stats.wilson(k, n)
    return '-' if w is None else '%s [%s, %s]' % (pct(w[0]), pct(w[1]), pct(w[2]))


def drop_txt(frac: float) -> str:
    if not frac:
        return ''
    return ' (drop %s%s)' % (pct(frac), ', over %d%%' % int(100 * MAX_DROPPED_FRACTION)
                             if frac > MAX_DROPPED_FRACTION else '')


def bands_txt(bands: Sequence[Tuple[int, int]]) -> str:
    return ', '.join('%s: %d/%d' % (BAND_LABELS[i], k, n) for i, (k, n) in enumerate(bands))


def num(v: object) -> str:
    return '' if v is None else ('%g' % v if isinstance(v, float) else str(v))


def rate_cell(k: int, n: int) -> str:
    """Count only below SPLIT_MIN_SLOTS slots; else 'k/n p% [Wilson]'."""
    if n < SPLIT_MIN_SLOTS:
        return '%d/%d' % (k, n)
    return '%d/%d %s' % (k, n, wilson_txt(k, n))


# ------------------------------------------------------------------ splits

def run_time_bucket(r: Dict[str, object]) -> str:
    h = r['forecast_run_at'].hour
    if h >= 18:
        return 'evening (18:00-23:59 UTC)'
    return 'overnight (00:00-05:59 UTC)' if h < 6 else 'daytime (06:00-17:59 UTC)'


def t1_run_time(it: dict) -> str:
    return run_time_bucket(it['pair']['t1'])


def t0_run_time(it: dict) -> str:
    return run_time_bucket(it['pair']['t0'])


def lead_key(it: dict) -> str:
    h = it['pair']['lead0']
    if h < LEAD_SHORT_HOURS:
        return 'under %g h' % LEAD_SHORT_HOURS
    return '%g-%g h' % (LEAD_SHORT_HOURS, LEAD_LONG_HOURS) if h <= LEAD_LONG_HOURS else 'over %g h' % LEAD_LONG_HOURS


def swing_key(it: dict) -> str:
    s = it['pair'].get('swing')
    if s is None:
        return 'unknown (fewer than two cone readings)'
    return ('swung %d points or more' % SWING_MIN) if s >= SWING_MIN else ('under %d points' % SWING_MIN)


def triage_era(it: dict) -> str:
    if it['pair']['t0']['forecast_run_at'].date().isoformat() >= TRIAGE_60_ROLLOUT:
        return 'from %s (60%% rule)' % TRIAGE_60_ROLLOUT
    return 'before %s (80%% rule)' % TRIAGE_60_ROLLOUT


def coastal_key(it: dict) -> str:
    c = it['pair']['t0']['loc_is_coastal_tidal']
    return 'unknown' if c is None else ('coastal (tidal)' if c else 'inland')


def canopy_key(it: dict) -> str:
    c = lowdeck.era5_canopy(it['pair']['t0'])
    return 'unknown' if c is None else ('canopy overhead' if c else 'no canopy')


def months_key(it: dict) -> List[str]:
    m = it['date'][:7]
    return [m] + (['Nov-Dec 2026'] if m in ('2026-11', '2026-12') else [])


def fall_key(it: dict) -> str:
    p = it['pair']
    if p['how0'] == 'stand-down':
        return 'to a stand-down'
    return '1 star' if abs(p['r1'] - p['r0']) == 1 else '2 or more stars'


# titles carry {L} and {E}: the late and the early run's label (T+0 and T+1 by default)
SPLITS: Tuple[Tuple[str, Callable[[dict], object]], ...] = (
    ('triage era ({L} run date)', triage_era),
    ('{E} run time', t1_run_time),
    ('coastal / inland', coastal_key),
    ('event', lambda it: it['pair']['event']),
    ('month', months_key),
    ('driver', lambda it: it['driver']),
    ('{L} evaluation model', lambda it: it['pair']['t0']['evaluation_model'] or 'unknown'),
    ('{L} run', lambda it: 'triage stand-down' if it['pair']['how0'] == 'stand-down' else 'prompted rating'),
    ('ERA5 canopy overhead ({L} row)', canopy_key),
    ('size of the rating change', fall_key),
)

# same-day adds: L's run time, L's lead to the event and the cone swing across the slot's T+0 and T+1 runs
SAME_DAY_SPLITS: Tuple[Tuple[str, Callable[[dict], object]], ...] = (
    ('{L} run time', t0_run_time),
    ('{L} lead to the event', lead_key),
    ('cone swing across the slot\'s T+0 and T+1 runs', swing_key),
)


def splits_for(mode: Mode) -> List[Tuple[str, Callable[[dict], object]]]:
    return [(t.format(L=mode.late, E=mode.early), k) for t, k in SPLITS + (SAME_DAY_SPLITS if mode.same_day else ())]


def split_table(d_items: Sequence[dict], u_items: Sequence[dict], key: Callable[[dict], object],
                mode: Mode = DEFAULT_MODE) -> List[str]:
    groups: Dict[str, Dict[str, list]] = defaultdict(lambda: {'D': [], 'U': []})
    for kind, items in (('D', d_items), ('U', u_items)):
        for it in items:
            ks = key(it)
            for k in (ks if isinstance(ks, list) else [ks]):
                groups[k][kind].append(it)
    rows = []
    for k in sorted(groups):
        g = groups[k]
        dn = [i for i in g['D'] if i['side'] != 'tie']
        un = [i for i in g['U'] if i['side'] != 'tie']
        rows.append([k, len(g['D']), rate_cell(sum(1 for i in dn if i['side'] == 'T1'), len(dn)),
                     len(g['U']), rate_cell(sum(1 for i in un if i['side'] == 'T0'), len(un))])
    return premise.md_table(['group', 'D slots', 'a: ERA5 sides with %s' % mode.early, 'U slots',
                             'u: ERA5 sides with %s' % mode.late], rows)


# ------------------------------------------------------------------ report

def side_name(side: str, mode: Mode = DEFAULT_MODE) -> str:
    """The internal side ('T1' the early run, 'T0' the late run, 'tie') as this mode names it."""
    return mode.side_names[0] if side == 'T1' else (mode.side_names[1] if side == 'T0' else side)


def side_phrase(side: str, mode: Mode = DEFAULT_MODE) -> str:
    """Which run ERA5 sides with, as prose."""
    return 'ERA5 equidistant from both runs' if side == 'tie' else 'ERA5 sides with %s' % side_name(side, mode)


def in_overwrite(p: Dict[str, object], kind: Optional[str]) -> bool:
    """O: a D slot where E was rated O_E_MIN_RATING or more and L was stood down on low cloud."""
    return kind == 'D' and p['r1'] >= O_E_MIN_RATING and p['how0'] == 'stand-down'


def in_overwrite_mirror(p: Dict[str, object], kind: Optional[str]) -> bool:
    """O': a U slot where E was stood down on low cloud and L was rated O_PRIME_L_MIN_RATING or more."""
    return kind == 'U' and p['how1'] == 'stand-down' and p['r0'] >= O_PRIME_L_MIN_RATING


def t0_run_listing(rows: Sequence[dict], lid: object, date: str, event: str) -> List[str]:
    """Every days_ahead = 0 row of one slot (eligible or not), oldest first, for the same-day trigger printout."""
    runs = sorted((r for r in rows if r['location_id'] == lid and r['target_date'] == date
                   and r['target_type'] == event and r['days_ahead'] == 0), key=run_order)
    out = []
    for r in runs:
        rating, how = run_rating(r)
        what = ('rating %s (%s)' % (num(rating) or 'none', how) if how != 'other triage'
                else 'triaged, %s' % r['triage_reason'])
        if how == 'stand-down':
            what += ': %s' % (r['triage_message'] or r['triage_reason'])
        out.append('- %s UTC (evaluation %s): %s; cone %s, far %s; %s' % (
            r['forecast_run_at'].strftime('%Y-%m-%d %H:%M'), num(r['evaluation_id']) or '?', what,
            num(r['solar_low_cloud']) or 'null', num(r['far_solar_low_cloud']) or 'null',
            'eligible' if eligible_run(r) else 'not eligible (after the event or batch state not SCORED)'))
    return out


def trigger_lines(rows: Sequence[dict], by_key: Dict[tuple, Dict[int, dict]], mode: Mode = DEFAULT_MODE
                  ) -> List[str]:
    """The trigger slots: late and early run values and whether each qualifies as D (same-day: every T+0 run of the
    slot first, then E, L and membership of D and O)."""
    out: List[str] = []
    early, late = mode.early, mode.late
    for label, frag, date, event in mode.trigger_slots:
        match = [r for r in rows if frag in (r['loc_name'] or '').lower()
                 and r['target_date'] == date and r['target_type'] == event]
        out += ['**%s, %s %s**' % (label, date, event.lower()), '']
        if not match:
            out += ['- No row in the export for a location whose name contains "%s" on that date and event.' % frag,
                    '']
            continue
        names = {r['location_id']: r['loc_name'] for r in match}
        for lid in sorted(names):
            by = by_key.get((lid, date, event), {})
            if mode.same_day:
                out += ['%s: every T+0 run for the slot:' % names[lid], ''] + t0_run_listing(rows, lid, date, event)
                out.append('')
            if 0 not in by or 1 not in by:
                if mode.same_day:
                    gone = [('E (no eligible T+0 run at least %g h before L)' % mode.min_gap_hours) if k else
                            'L (no eligible T+0 run)' for k in (1, 0) if k not in by]
                    out.append('- %s: no pair, missing %s; not a D, not in O. **Qualifies as D: no**' % (
                        names[lid], ' and '.join(gone)))
                else:
                    out.append('- %s: no eligible %s run; not a pair, so not a D. **Qualifies as D: no**' % (
                        names[lid], ' or '.join('T+%d' % k for k in (1, 0) if k not in by)))
                continue
            p = make_pair((lid, date, event), by[0], by[1])
            c = classify(p)
            ok = c['kind'] == 'D' and p['sky']
            vals = '; '.join('%s %s %s, %s %s, ERA5 (%s row) %s' % (
                name, early, num(by[1][fc]) or 'null', late, num(by[0][fc]) or 'null', late,
                num(era5_of(by[0], name)) or 'null')
                for name, fc, _ in VARIABLES)
            if ok:
                why = 'driver %s, %s' % (c['driver'], side_phrase(c['side'], mode))
            elif c['kind'] == 'U':
                why = 'a late upgrade: U slot, driver %s, %s' % (c['driver'], side_phrase(c['side'], mode))
            elif c['kind'] == 'D':
                why = 'not a sky location'
            else:
                why = c['reason'] or 'no reason recorded (kind %s)' % c['kind']
            out.append('- %s: rating %s %s (%s), %s %s (%s); %s. **Qualifies as D: %s** (%s)' % (
                names[lid], early, num(p['r1']) or 'none', p['how1'], late, num(p['r0']) or 'none', p['how0'], vals,
                'yes' if ok else 'no', why))
            if mode.same_day:
                out.append('- E %s UTC, L %s UTC (gap %.1f h, L %.1f h before the event). In D: **%s**. In O: **%s**. '
                           "In O': **%s**." % (
                               by[1]['forecast_run_at'].strftime('%H:%M'), by[0]['forecast_run_at'].strftime('%H:%M'),
                               (by[0]['forecast_run_at'] - by[1]['forecast_run_at']).total_seconds() / 3600.0,
                               p['lead0'], 'yes' if ok else 'no', 'yes' if ok and in_overwrite(p, c['kind']) else 'no',
                               'yes' if p['sky'] and in_overwrite_mirror(p, c['kind']) else 'no'))
        out.append('')
    return out


def stats_line(values: Sequence[float]) -> str:
    return 'none' if not values else 'min %.1f, median %.1f, max %.1f' % (min(values), median(values), max(values))


def funnel(sky: Sequence[Dict[str, object]]) -> Tuple[Counter, int]:
    """(where each sky pair went, usable-rating pairs with a null far forecast at either run)."""
    cnt: Counter = Counter()
    far_null = 0
    for p in sky:
        c = classify(p)
        if not p['unusable'] and (p['t0']['far_solar_low_cloud'] is None or p['t1']['far_solar_low_cloud'] is None):
            far_null += 1
        if c['kind'] is not None:
            r = 'in %s' % c['kind']
        elif c.get('era5_missing'):
            r = 'would be D or U, driver ERA5 missing (dropped)'
        elif c['reason'].startswith('driver '):
            r = 'driver moved under %d points' % RISE_MIN
        else:
            r = c['reason'].split(' (')[0]
        cnt[r] += 1
    return cnt, far_null


def population_lines(rows: Sequence[dict], built: Dict[str, object], d_items: Sequence[dict],
                     u_items: Sequence[dict], missing: int, mode: Mode = DEFAULT_MODE) -> List[str]:
    pairs = built['pairs']
    sky = [p for p in pairs if p['sky']]
    cnt, far_null = funnel(sky)
    ph = sum(1 for i in d_items if i['f0'] >= PHANTOM_FORECAST_MIN and i['e'] < PHANTOM_ERA5_MAX)
    if mode.same_day:
        head = ['- Rows in the export: %d. Slots with an eligible %s run and an eligible %s run at least %g h before it '
                '(pairs): **%d**, of which %d are sky locations and %d are not (left out).' % (
                    len(rows), mode.late, mode.early, mode.min_gap_hours, len(pairs), len(sky),
                    len(pairs) - len(sky)),
                '- Slots with a single eligible T+0 run (no second one at least %g h before it): %d (not pairs).'
                % (mode.min_gap_hours, len(built['t1_only']))]
    else:
        head = ['- Rows in the export: %d. Slots with an eligible T+1 and an eligible T+0 run (pairs): **%d**, of which '
                '%d are sky locations and %d are not (left out).' % (len(rows), len(pairs), len(sky),
                                                                      len(pairs) - len(sky)),
                '- Slots with an eligible T+0 run and no eligible T+1 run: %d (not pairs).' % built['t0_only']]
    L = ['## Population', ''] + head + ['', 'Where the sky pairs went (each pair in exactly one row):', '']
    L += premise.md_table(['outcome', 'pairs'], [[k, v] for k, v in sorted(cnt.items(), key=lambda kv: (-kv[1], kv[0]))])
    L += ['- D: %d slots (%d tied, left out of a). U: %d slots (%d tied, left out of u). Would-be D or U slots '
          'dropped because the driver has no ERA5 value (no `cloud_verification` row, mostly the newest week): %d.'
          % (len(d_items), sum(1 for i in d_items if i['side'] == 'tie'), len(u_items),
             sum(1 for i in u_items if i['side'] == 'tie'), missing),
          '- Context: D is %s of the %d sky pairs with both runs.' % (pct(len(d_items) / len(sky) if sky else None),
                                                                      len(sky)),
          '- Null `far_solar_low_cloud` at either run (usable-rating sky pairs; older rows): %d. With the far reading '
          'missing the cone is the only candidate driver.' % far_null,
          '- Phantom within D (driver forecast at %s >= %d and ERA5 < %d): %s.' % (
              mode.late, PHANTOM_FORECAST_MIN, PHANTOM_ERA5_MAX, rate_cell(ph, len(d_items))),
          '- Lead hours (run to event), sky pairs: %s run %s; %s run %s.' % (
              mode.late, stats_line([p['lead0'] for p in sky]), mode.early, stats_line([p['lead1'] for p in sky])),
          '']
    return L


def missing_t0_lines(built: Dict[str, object]) -> List[str]:
    t1_only = [(k, r) for k, r in built['t1_only'] if premise.is_sky_location(r['loc_types'])]
    cnt: Counter = Counter()
    for (_, date, event), _r in t1_only:
        cnt[(date[:7], event)] += 1
    paired: Counter = Counter()
    for p in built['pairs']:
        if p['sky']:
            paired[(p['date'][:7], p['event'])] += 1
    rows = []
    for m in sorted({m for m, _ in list(cnt) + list(paired)}):
        for ev in EVENTS:
            t1o, pr = cnt[(m, ev)], paired[(m, ev)]
            if t1o or pr:
                rows.append([m, ev, pr, t1o, pct(t1o / (t1o + pr))])
    return (['## Slots with a T+1 run and no T+0 run (who gets a T+0 row is itself selected)', '',
             'Sky slots: **%d**. By month and event:' % len(t1_only), '']
            + premise.md_table(['month', 'event', 'pairs', 'T+1 only', 'share with no T+0'], rows))


def sunrise_counts(d_items: Sequence[dict], u_items: Sequence[dict]) -> Tuple[List[dict], List[dict]]:
    """The sunrise D and U items, ties excluded (the slots the count gates are read from)."""
    return ([i for i in d_items if i['pair']['event'] == 'SUNRISE' and i['side'] != 'tie'],
            [i for i in u_items if i['pair']['event'] == 'SUNRISE' and i['side'] != 'tie'])


def sunrise_passes_gates(d_items: Sequence[dict], u_items: Sequence[dict]) -> bool:
    """True when sunrise pairs pass the D and U count gates on their own."""
    d, u = sunrise_counts(d_items, u_items)
    return (len(d) >= D_MIN_SLOTS and distinct_dates(d) >= D_MIN_DATES
            and len(u) >= U_MIN_SLOTS and distinct_dates(u) >= U_MIN_DATES)


def sunrise_scope_line(d_items: Sequence[dict], u_items: Sequence[dict]) -> str:
    """Whether the verdict covers sunsets only: it does unless sunrise pairs pass the D and U count gates alone."""
    d, u = sunrise_counts(d_items, u_items)
    ok = sunrise_passes_gates(d_items, u_items)
    counts = ('Sunrise pairs on their own: D %d slots on %d dates (gate %d on %d), U %d slots on %d dates (gate %d on '
              '%d), so they %s the count gates.' % (len(d), distinct_dates(d), D_MIN_SLOTS, D_MIN_DATES, len(u),
                                                    distinct_dates(u), U_MIN_SLOTS, U_MIN_DATES,
                                                    'pass' if ok else 'do not pass'))
    if ok:
        return '- **Scope of the verdict: sunrises and sunsets.** %s No separate sunrise verdict is computed.' % counts
    return ('- **Scope of the verdict: sunsets only.** %s Sunrise slots are left out of the verdict, the subsets, the '
            'sensitivities, the splits and the CSV.' % counts)


def selection_lines(built: Dict[str, object], d_items: Sequence[dict], u_items: Sequence[dict], mode: Mode
                    ) -> List[str]:
    """Same-day selection report: sky slots paired (a second T+0 run at least the gap before L) against slots with a
    single T+0 run, by event, month and L's run time. Only slots with a second T+0 run are paired, so who gets one
    is itself selected."""
    single = [(k, r) for k, r in built['t1_only'] if premise.is_sky_location(r['loc_types'])]
    paired = [p for p in built['pairs'] if p['sky']]
    tables = (('event', lambda key, r: key[2]), ('month', lambda key, r: key[1][:7]),
              ("%s run time" % mode.late, lambda key, r: run_time_bucket(r)))
    L = ['## Selection into pairs (only slots with a second T+0 run at least %g h before the served run are paired)'
         % mode.min_gap_hours, '',
         'Sky slots with a T+0 run: **%d**, of which **%d** paired and **%d** with a single T+0 run (no second run '
         'far enough before it).' % (len(paired) + len(single), len(paired), len(single)), '']
    for title, fn in tables:
        cnt: Dict[str, List[int]] = defaultdict(lambda: [0, 0])
        for p in paired:
            cnt[fn(p['key'], p['t0'])][0] += 1
        for key, r in single:
            cnt[fn(key, r)][1] += 1
        rows = [[k, v[0], v[1], pct(v[0] / (v[0] + v[1]))] for k, v in sorted(cnt.items())]
        L += ['### By %s' % title, ''] + premise.md_table([title, 'paired', 'single T+0 run', 'share paired'], rows)
    L.append('- Sky slots with only a T+1 run and no eligible T+0 run: **%d**. They are excluded from this mode (no '
             'T+0 run to serve), paired or single.' % built.get('no_t0', 0))
    return L + [sunrise_scope_line(d_items, u_items), '']


def subset_items(d_items: Sequence[dict], u_items: Sequence[dict]) -> Tuple[List[dict], List[dict]]:
    """(O, O'): D slots where E was rated 3 or more and L was stood down on low cloud; U slots where E was stood
    down on low cloud and L was rated 3 or more."""
    return ([i for i in d_items if in_overwrite(i['pair'], 'D')],
            [i for i in u_items if in_overwrite_mirror(i['pair'], 'U')])


def subset_lines(o_items: Sequence[dict], o2_items: Sequence[dict], draws: int, seed: int, span: Sequence[str],
                 mode: Mode) -> List[str]:
    """O, O' and S_O = a_O - u'_w (level-matched to O's band mix, bootstrapped jointly). No verdict of its own: the
    gates are reported, a_O alone is printed and never gates (ERA5's bias alone can push it above 50%)."""
    s = summarise(o_items, o2_items, draws, seed, span, BLOCK_DAYS)
    o_met = s['n_d'] >= O_MIN_SLOTS and s['dates_d'] >= O_MIN_DATES
    o2_met = s['n_u'] >= O_PRIME_MIN_SLOTS and s['dates_u'] >= O_PRIME_MIN_DATES
    lo = s['s_ci'][BLOCK_DAYS[0]]
    drop = s['s_drop'][BLOCK_DAYS[0]]
    if not (o_met and o2_met):
        read = 'not read as a positive S_O (a gate is not met)'
    elif s['s'] is None:
        read = 'not read as a positive S_O (S_O is unavailable: a band holding O slots holds no O\' slot)'
    elif drop > MAX_DROPPED_FRACTION:
        read = 'not read as a positive S_O (%.1f%% of its 5-day draws were dropped, over %d%%, so its control is ' \
               'unreadable)' % (100 * drop, int(100 * MAX_DROPPED_FRACTION))
    elif lo is None or lo[0] <= 0:
        read = 'not read as a positive S_O (its lower bound is at or below 0 or has no defined draw)'
    else:
        read = 'through its gates with a block lower bound above 0'
    L = ['## The overwrite subset O and its mirror O\' (subordinate; no verdict of its own)', '',
         '- **O:** D slots where E was rated %d or more and L was stood down on low cloud (a worthwhile rating erased '
         'before Claude saw the sky). **O\':** U slots where E was stood down on low cloud and L was rated %d or more '
         '(the mirror, which absorbs ERA5\'s over-read at high levels the way U does for D).'
         % (O_E_MIN_RATING, O_PRIME_L_MIN_RATING),
         '- **S_O = a_O - u\'_w**: a_O is the share of O slots where ERA5 sides with %s; u\'_w is the share of O\' '
         'slots where ERA5 sides with %s, per band weighted to O\'s band mix; bootstrapped jointly on the same days.'
         % (mode.early, mode.late), '',
         '| quantity | value | B 5-day | B 3-day | B 7-day |', '|---|---|---|---|---|',
         '| a_O (printed, never gating) | %d/%d = %s, W %s | %s%s | %s | %s |' % (
             s['k_d'], s['n_d'], pct(s['a']), wilson_txt(s['k_d'], s['n_d']), ci_txt(s['a_ci'][5]),
             drop_txt(s['a_drop'][5]), ci_txt(s['a_ci'][3]) + drop_txt(s['a_drop'][3]),
             ci_txt(s['a_ci'][7]) + drop_txt(s['a_drop'][7])),
         '| S_O = a_O - u\'_w, level-matched (points) | %s (u\'_w %s) | %s%s | %s | %s |' % (
             pts(s['s']), pct(s['u_w']), ci_txt(s['s_ci'][5], True), drop_txt(s['s_drop'][5]),
             ci_txt(s['s_ci'][3], True) + drop_txt(s['s_drop'][3]),
             ci_txt(s['s_ci'][7], True) + drop_txt(s['s_drop'][7])), '',
         '- Raw u\' (O\' slots where ERA5 sides with %s): %d/%d = %s, W %s.' % (
             mode.late, s['k_u'], s['n_u'], pct(s['u']), wilson_txt(s['k_u'], s['n_u'])),
         '- Band histograms (siding count / slots, ties excluded): O %s; O\' %s.' % (
             bands_txt(s['bands_d']), bands_txt(s['bands_u'])),
         '- Gates: O %d slots on %d dates (needs %d on %d): %s. O\' %d slots on %d dates (needs %d on %d): %s.' % (
             s['n_d'], s['dates_d'], O_MIN_SLOTS, O_MIN_DATES, 'met' if o_met else 'NOT met',
             s['n_u'], s['dates_u'], O_PRIME_MIN_SLOTS, O_PRIME_MIN_DATES, 'met' if o2_met else 'NOT met'),
         '- Ties (left out of the denominators): O %d, O\' %d.' % (s['ties_d'], s['ties_u']),
         '- Reading (plan section 6): S_O is %s. It is read only once the primary verdict is LATE-RISE FLAW.' % read,
         '']
    return L


def sensitivity_rows(pairs: Sequence[dict], draws: int, seed: int, span: Sequence[str],
                     mode: Mode = DEFAULT_MODE, export_rows: Sequence[dict] = (),
                     event: Optional[str] = None) -> List[List[object]]:
    """Sensitivity rows. `event` restricts every pair set, the rebuilt ones included, to that event."""
    def scoped(ps):
        return [p for p in ps if p['event'] == event] if event else ps
    pairs = scoped(pairs)
    d0, u0, _ = items_of(pairs)
    d30, u30, _ = items_of(pairs, RISE_MIN_SENSITIVITY)

    def decisive(items):
        return [i for i in items if i['margin'] >= DECISIVE_MARGIN]

    def without(items, dates):
        return [i for i in items if i['date'] not in dates]

    def only(items, name):
        return [i for i in items if i['driver'] == name]
    cases = [('rise threshold %d instead of %d' % (RISE_MIN_SENSITIVITY, RISE_MIN), d30, u30),
             ('decisive siding only (closer by at least %d points)' % DECISIVE_MARGIN, decisive(d0), decisive(u0)),
             ('without %s' % DENSEST_DATE, without(d0, {DENSEST_DATE}), without(u0, {DENSEST_DATE})),
             ('without %s' % ' and '.join(mode.trigger_dates), without(d0, set(mode.trigger_dates)),
              without(u0, set(mode.trigger_dates))),
             ('cone driver only', only(d0, 'cone'), only(u0, 'cone')),
             ('far driver only', only(d0, 'far'), only(u0, 'far'))]
    if mode.same_day:
        def no_stand_down(items):
            return [i for i in items if 'stand-down' not in (i['pair']['how0'], i['pair']['how1'])]
        wide = items_of(scoped(build_pairs(export_rows, mode._replace(min_gap_hours=SAME_DAY_GAP_SENSITIVITY))['pairs']))
        first = items_of(scoped(build_pairs(export_rows, mode._replace(first_run=True))['pairs']))
        cases[2:2] = [('gap between %s and %s of %g hours or more instead of %g' % (
            mode.early, mode.late, SAME_DAY_GAP_SENSITIVITY, mode.min_gap_hours), wide[0], wide[1]),
            ('%s as the first eligible T+0 run at least %g h before %s, instead of the latest' % (
                mode.early, mode.min_gap_hours, mode.late), first[0], first[1]),
            ('no stand-down at %s or %s' % (mode.early, mode.late), no_stand_down(d0), no_stand_down(u0))]
    rows = []
    for label, d, u in cases:
        s = summarise(d, u, draws, seed, span)
        b0 = BLOCK_DAYS[0]
        rows.append([label, s['n_d'], s['dates_d'], pct(s['a']), ci_txt(s['a_ci'][b0]), s['n_u'], pct(s['u_w']),
                     pts(s['s']), ci_txt(s['s_ci'][b0], True), 'row %d, %s' % s['verdict'][:2]])
    return rows


def stop_report(eligible: int, nbad: int, bad: Sequence[dict], mode: Mode = DEFAULT_MODE) -> str:
    L = ['# %s (%s)' % (mode.title, mode.plan), '',
         '## Verdict: STOPPED, no verdict printed', '',
         'The %s and %s runs\' ERA5 rows differ by more than %d points on the driver variable in %d of %d eligible '
         'pairs (%s), more than %s. Plan section 3 stops the script here: the ERA5 reference is not stable enough to '
         'side with. The pairs are below; check the join, or whether the backfill revised preliminary ERA5 data.'
         % (mode.late, mode.early, ERA5_MISMATCH_POINTS, nbad, eligible, pct(nbad / eligible),
            pct(ERA5_MISMATCH_MAX_SHARE)), '']
    rows = [[b['pair']['name'], b['pair']['date'], b['pair']['event'], b['driver'], num(b['e0']), num(b['e1'])]
            for b in bad]
    return '\n'.join(L + premise.md_table(['location', 'date', 'event', 'driver', 'ERA5 at %s row' % mode.late,
                                           'ERA5 at %s row' % mode.early], rows))


def headline_lines(s: Dict[str, object], draws: int, seed: int, eligible: int, nbad: int,
                   mode: Mode = DEFAULT_MODE) -> List[str]:
    row, name, reason = s['verdict']
    b0 = BLOCK_DAYS[0]
    raw = None if s['u'] is None or s['a'] is None else s['a'] - s['u']
    d_met = s['n_d'] >= D_MIN_SLOTS and s['dates_d'] >= D_MIN_DATES
    u_met = s['n_u'] >= U_MIN_SLOTS and s['dates_u'] >= U_MIN_DATES
    L = ['## Verdict: %s (row %d)' % (name, row), '', reason + '.', '',
         'Measurement, not a decision: only LATE-RISE FLAW leads to a next step (a separate reviewed plan); nothing '
         'here changes the prompt, triage or any rating. **ERA5 is a reanalysis, not an observation** (a ~31 km model '
         'field): this says whether the late run moved away from ERA5, never whether the sky was better than '
         'forecast. Where ERA5 and the forecast share a stratus bias (the North Sea in winter) a is pushed toward '
         '50%%. Intervals B are 95%% date-block bootstrap (%d-day blocks of calendar days, %d draws, seed %d; D and U '
         'resampled on the same days); W is Wilson (slots treated as independent, so only a floor on the width).'
         % (b0, draws, seed), '',
         '| quantity | value | B 5-day | B 3-day | B 7-day |', '|---|---|---|---|---|',
         '| a: D slots where ERA5 sides with %s | %d/%d = %s, W %s | %s%s | %s | %s |' % (
             mode.early, s['k_d'], s['n_d'], pct(s['a']), wilson_txt(s['k_d'], s['n_d']), ci_txt(s['a_ci'][5]),
             drop_txt(s['a_drop'][5]), ci_txt(s['a_ci'][3]) + drop_txt(s['a_drop'][3]),
             ci_txt(s['a_ci'][7]) + drop_txt(s['a_drop'][7])),
         '| S = a - u_w, level-matched (points) | %s (u_w %s) | %s%s | %s | %s |' % (
             pts(s['s']), pct(s['u_w']), ci_txt(s['s_ci'][5], True), drop_txt(s['s_drop'][5]),
             ci_txt(s['s_ci'][3], True) + drop_txt(s['s_drop'][3]),
             ci_txt(s['s_ci'][7], True) + drop_txt(s['s_drop'][7])), '',
         '- Raw u (U slots where ERA5 sides with %s, the lower run in U): %d/%d = %s, W %s. Raw a - u: %s points.'
         % (mode.late, s['k_u'], s['n_u'], pct(s['u']), wilson_txt(s['k_u'], s['n_u']), pts(raw)),
         '- Band histograms (siding count / slots, ties excluded), bands on (T0 + T1) / 2: D %s; U %s.' % (
             bands_txt(s['bands_d']), bands_txt(s['bands_u'])),
         '- Gates: D %d slots on %d dates (needs %d on %d): %s. U %d slots on %d dates (needs %d on %d): %s.' % (
             s['n_d'], s['dates_d'], D_MIN_SLOTS, D_MIN_DATES, 'met' if d_met else 'NOT met',
             s['n_u'], s['dates_u'], U_MIN_SLOTS, U_MIN_DATES, 'met' if u_met else 'NOT met'),
         '- Ties (ERA5 equally close to both runs, left out of the denominators): D %d, U %d. The gates count the '
         'slots a and u are computed from, so ties do not count towards them.' % (s['ties_d'], s['ties_u']),
         '- ERA5 stability check: %d of %d eligible pairs have %s and %s ERA5 rows more than %d points apart on '
         'the driver (the stop is above %s).' % (nbad, eligible, mode.late, mode.early, ERA5_MISMATCH_POINTS, pct(ERA5_MISMATCH_MAX_SHARE)),
         '']
    return L


def same_day_definitions(mode: Mode) -> List[str]:
    return ['- **Pair (same-day-downgrade-plan.md section 3):** L, the served run, is the latest eligible run with '
            'days_ahead = 0; E, the earlier run, is the latest eligible days_ahead = 0 run whose forecast_run_at is at '
            'least %g hours before L\'s. E takes the T+1 run\'s place and L the T+0 run\'s in every definition: in the '
            'text above "T0" and "T1" in a band mean L and E, "ERA5 sides with E" is the late-downgrade "T1", and ERA5 '
            'is read from L\'s row.' % mode.min_gap_hours,
            '- **O:** D slots where E was rated %d or more and L was stood down on low cloud. **O\':** U slots where E was '
            'stood down on low cloud and L was rated %d or more. S_O = a_O - u\'_w, level-matched to O\'s bands.'
            % (O_E_MIN_RATING, O_PRIME_L_MIN_RATING)]


def render(rows: Sequence[dict], draws: int = DEFAULT_DRAWS, seed: int = DEFAULT_SEED, mode: Mode = DEFAULT_MODE
           ) -> Tuple[str, List[dict], Dict[str, object]]:
    """(report text, D and U items for the CSV, details). details['stopped'] is True when the ERA5 mismatch rule
    fired (no verdict then)."""
    built = build_pairs(rows, mode)
    pairs = built['pairs']
    eligible, nbad, bad = era5_mismatch(pairs)
    if eligible and nbad > ERA5_MISMATCH_MAX_SHARE * eligible:
        return stop_report(eligible, nbad, bad, mode), [], {'stopped': True, 'eligible': eligible, 'bad': nbad}
    span_dates = sorted({p['date'] for p in pairs if p['sky']})
    span = [span_dates[0], span_dates[-1]] if span_dates else []
    d_items, u_items, missing = items_of(pairs)
    # Same-day: when sunrise fails its own count gates the verdict covers sunsets only, so everything that feeds a
    # number is built from the sunset pairs. The selection report, population and ERA5 check stay over all events.
    only_sunsets = mode.same_day and not sunrise_passes_gates(d_items, u_items)
    if only_sunsets:
        v_d, v_u, _ = items_of([p for p in pairs if p['event'] == 'SUNSET'])
    else:
        v_d, v_u = d_items, u_items
    s = summarise(v_d, v_u, draws, seed, span, BLOCK_DAYS)
    L = ['# %s (%s)' % (mode.title, mode.plan), '']
    L += headline_lines(s, draws, seed, eligible, nbad, mode)
    details: Dict[str, object] = {'stopped': False, 'summary': s, 'eligible': eligible, 'bad': nbad}
    if mode.same_day:
        o_items, o2_items = subset_items(v_d, v_u)
        o_ids, o2_ids = {id(i) for i in o_items}, {id(i) for i in o2_items}
        for it in v_d + v_u:
            it['subset'] = 'O' if id(it) in o_ids else ("O'" if id(it) in o2_ids else '')
        L += subset_lines(o_items, o2_items, draws, seed, span, mode)
        details['subsets'] = (o_items, o2_items)
    L += ['## Sensitivities (printed beside the verdict; they never change it)', '']
    L += premise.md_table(['case', 'D', 'D dates', 'a', 'a B 5-day', 'U', 'u_w', 'S points', 'S B 5-day',
                           'would read'], sensitivity_rows(pairs, draws, seed, span, mode, rows,
                                                       'SUNSET' if only_sunsets else None))
    L += ['## The trigger slot%s' % ('s' if len(mode.trigger_slots) > 1 else '') if mode.same_day
          else '## The two trigger slots', ''] + trigger_lines(rows, built['by_key'], mode)
    L += population_lines(rows, built, d_items, u_items, missing, mode)
    L += (selection_lines(built, d_items, u_items, mode) if mode.same_day else missing_t0_lines(built))
    L += ['## Splits (descriptive; no verdict; a split with fewer than %d slots prints its count and no rate)'
          % SPLIT_MIN_SLOTS, '']
    if mode.same_day:
        L += ['No follow-on plan may be justified by a split. The 40-point swing split, the 4-hour sensitivity and the '
              'O definition all come from one evening, so they describe; they never decide.', '']
    for title, key in splits_for(mode):
        L += ['### By %s' % title, ''] + split_table(v_d, v_u, key, mode)
    L += ['## Definitions', '',
          '- **D:** rating(T+0) < rating(T+1) and the driver rose by at least %d points. **U:** rating(T+0) > '
          'rating(T+1) and the driver fell by at least %d. The driver is the variable (cone: `solar_low_cloud` vs '
          '`cv_horizon_low_cloud`; far: `far_solar_low_cloud` vs `cv_far_low_cloud`) with the larger rise (U: fall), '
          'the cone on a tie; a variable with a null forecast at either run is not a candidate.' % (RISE_MIN, RISE_MIN),
          '- **Siding:** ERA5 sides with T+1 when |T1 - E| < |T0 - E|, with T+0 when |T0 - E| < |T1 - E|; an exact tie '
          'is left out. E is read from the T+0 run\'s `cloud_verification` row.',
          '- **Rating:** `rating`; a HIGH_CLOUD triage naming low cloud counts as %d; any other triage, or a prompted '
          'run with no rating, makes the slot ineligible.' % STAND_DOWN_RATING,
          '- **Bands** on (T0 + T1) / 2 of the driver, %s (lower bound inclusive). S = a - u_w, u_w = U\'s per-band '
          'rate weighted to D\'s band mix; a band with D slots and no U slot makes S unavailable.'
          % ', '.join(BAND_LABELS),
          '- **Verdict rows**, tried in order, strict bounds: %s.' % '; '.join(
              '%d %s' % (i + 1, n) for i, n in enumerate(VERDICT_NAMES))]
    if mode.same_day:
        L += same_day_definitions(mode)
    L.append('')
    return '\n'.join(L), v_d + v_u, details


CSV_HEADER = ['kind', 'location', 'location_id', 'date', 'event', 'driver', 'rating_t1', 'rating_t0', 'how_t1',
              'how_t0', 'driver_t1', 'driver_t0', 'era5_driver', 'mean', 'band', 'era5_sides_with', 'margin',
              'cone_t1', 'cone_t0', 'far_t1', 'far_t0', 'era5_cone', 'era5_far', 'model_t0', 'run_t1', 'run_t0',
              'lead_hours_t1', 'lead_hours_t0', 'coastal', 'canopy', 'headline_t0']
SAME_DAY_CSV_EXTRA = ['subset', 'gap_hours', 'cone_swing']


def csv_header(mode: Mode = DEFAULT_MODE) -> List[str]:
    """The column names; same-day renames the _t1 and _t0 suffixes (earlier / served) and adds the O columns."""
    def rename(c: str) -> str:
        if c.endswith('_t1'):
            return c[:-3] + mode.suffix_early
        return c[:-3] + mode.suffix_late if c.endswith('_t0') else c
    return [rename(c) for c in CSV_HEADER] + (SAME_DAY_CSV_EXTRA if mode.same_day else [])


def write_csv(items: Sequence[dict], path: str, mode: Mode = DEFAULT_MODE) -> None:
    with open(path, 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        w.writerow(csv_header(mode))
        for it in sorted(items, key=lambda i: (i['date'], i['pair']['event'], str(i['pair']['location_id']),
                                               i['kind'])):
            p = it['pair']
            t0, t1 = p['t0'], p['t1']
            row = [it['kind'], p['name'], p['location_id'], p['date'], p['event'], it['driver'], p['r1'],
                   p['r0'], p['how1'], p['how0'], num(it['f1']), num(it['f0']), num(it['e']),
                   num(it['mean']), BAND_LABELS[it['band']], side_name(it['side'], mode), num(it['margin']),
                   num(t1['solar_low_cloud']), num(t0['solar_low_cloud']), num(t1['far_solar_low_cloud']),
                   num(t0['far_solar_low_cloud']), num(era5_of(t0, 'cone')), num(era5_of(t0, 'far')),
                   t0['evaluation_model'] or '', t1['forecast_run_at'].isoformat(),
                   t0['forecast_run_at'].isoformat(), '%.1f' % p['lead1'], '%.1f' % p['lead0'],
                   coastal_key(it), canopy_key(it), t0['headline'] or '']
            if mode.same_day:
                row += [it.get('subset', ''), '%.1f' % ((t0['forecast_run_at'] - t1['forecast_run_at']
                                                         ).total_seconds() / 3600.0), num(p.get('swing'))]
            w.writerow(row)


def main(argv: Optional[Sequence[str]] = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('csv')
    ap.add_argument('--out', default='out')
    ap.add_argument('--draws', type=int, default=DEFAULT_DRAWS)
    ap.add_argument('--seed', type=int, default=DEFAULT_SEED)
    ap.add_argument('--same-day', action='store_true',
                    help='pair the served T+0 run (L) with an earlier T+0 run (E): same-day-downgrade-plan.md')
    ap.add_argument('--min-gap-hours', type=float, default=SAME_DAY_MIN_GAP_HOURS,
                    help='with --same-day: E is at least this many hours before L (default %g)'
                    % SAME_DAY_MIN_GAP_HOURS)
    args = ap.parse_args(argv)
    if not args.same_day and args.min_gap_hours != SAME_DAY_MIN_GAP_HOURS:
        print('error: --min-gap-hours needs --same-day', file=sys.stderr)
        return 2
    if args.min_gap_hours <= 0:
        print('error: --min-gap-hours must be positive', file=sys.stderr)
        return 2
    mode = same_day_mode(args.min_gap_hours) if args.same_day else DEFAULT_MODE
    out_dir = os.path.realpath(args.out)
    root = os.path.realpath(os.getcwd())
    if os.path.commonpath([root, out_dir]) != root:
        print('error: --out must be inside the working directory (%s)' % root, file=sys.stderr)
        return 2
    try:
        rows = premise.load_rows(os.path.realpath(args.csv))
    except ValueError as e:
        print('error: %s' % e, file=sys.stderr)
        return 2
    report, items, details = render(rows, args.draws, args.seed, mode)
    os.makedirs(out_dir, exist_ok=True)
    report_path = os.path.join(out_dir, mode.out_md)
    with open(report_path, 'w', encoding='utf-8') as f:
        f.write(report)
    write_csv(items, os.path.join(out_dir, mode.out_csv), mode)
    print('wrote %s' % report_path)
    if details['stopped']:
        print('STOPPED: %d of %d eligible pairs have ERA5 rows more than %d points apart; no verdict' % (
            details['bad'], details['eligible'], ERA5_MISMATCH_POINTS), file=sys.stderr)
        return 3
    return 0


if __name__ == '__main__':
    sys.exit(main())
