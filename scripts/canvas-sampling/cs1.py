#!/usr/bin/env python3
"""Canvas sampling CS1 (docs/engineering/canvas-sampling-plan.md): free re-cuts of stored forecasts. No network.

Usage: python3 cs1.py canvas_forecasts.csv --ratings outcome_ratings.csv --out out/

Writes out/cs1.md plus one small CSV per question. Q0, Q1, Q3 (apart from its table) and Q4 are descriptive; Q2 is
the pre-registered test and its verdict rule is fixed in the constants below. Standard library only; the loader,
slot builder, bootstrap and Wilson interval come from ../far-cloud-p1.
"""
from __future__ import annotations

import argparse
import csv
import math
import os
import statistics
import sys
from collections import defaultdict
from typing import Callable, Dict, List, Optional, Sequence, Tuple

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'far-cloud-p1'))
import canvas  # noqa: E402
import premise  # noqa: E402
import stats  # noqa: E402

NEW_COLUMNS = ('far_solar_cloud_250hpa', 'far_solar_cloud_200hpa')
LEVELS = ('850', '700', '600', '500', '400', '300', '250', '200')
LEVEL_COLS = ['far_solar_cloud_%shpa' % lv for lv in LEVELS]

LOW_DECK = 60          # Q0 forecast observer low cloud
GO_MIN = 4
CANOPY_HIGH = 50       # Q1 forecast/ERA5 canopy present
CANOPY_LOW = 20        # Q1 canopy absent
DECISION_LEADS = (0, 1)
GOOD_MEAN = 4.0        # Q2 truth classing
BAD_MEAN = 2.0
MIN_DAUC = 0.10        # Q2 verdict
MIN_DATES = 15         # distinct rated dates
MIN_PER_CLASS = 5
BLOCK_DAYS = 3
DRAWS = 2000
SEED = 20261202


# ------------------------------------------------------------------ loading

def safe_path(p: str, base: Optional[str] = None) -> str:
    """Resolve ``p`` and require it to be the working directory or under it; otherwise exit with a clear message."""
    root = os.path.realpath(base or os.getcwd())
    full = os.path.realpath(os.path.join(root, p))
    if full != root and not full.startswith(root + os.sep):
        raise SystemExit('error: %s is outside the working directory %s; run from a directory that holds it'
                         % (p, root))
    return full


def load_rows(path: str) -> List[dict]:
    """premise.load_rows plus the two pressure levels premise does not know (matched by evaluation_id)."""
    path = safe_path(path)
    rows = premise.load_rows(path)
    extra: Dict[int, dict] = {}
    with open(path, newline='', encoding='utf-8-sig') as f:
        for raw in csv.DictReader(f):
            key = raw.get('evaluation_id')
            if key in (None, ''):
                continue
            extra[int(float(key))] = {c: (float(raw[c]) if raw.get(c) not in (None, '') else None)
                                      for c in NEW_COLUMNS}
    for r in rows:
        e = extra.get(r['evaluation_id'], {})
        for c in NEW_COLUMNS:
            r[c] = e.get(c)
    return rows


def load_ratings(path: str) -> Dict[tuple, List[dict]]:
    """key (location_id, date, event) -> [{'rating': int|None, 'seen': tag|None}] (several readers may rate a slot).
    A rating counts when the star is present; ``seen`` is the SeenTag name (COLOUR, MIST, ...) kept as a label only."""
    out: Dict[tuple, List[dict]] = {}
    for key, raws in canvas.load_ratings(safe_path(path)).items():
        for r in raws:
            seen = (r.get('seen') or '').strip() or None
            rv = r.get('rating')
            rating = int(float(rv)) if rv not in (None, '') else None
            out.setdefault(key, []).append({'rating': rating, 'seen': seen})
    return out


# ------------------------------------------------------------------ small numerics

def mx(a: Optional[float], b: Optional[float]) -> Optional[float]:
    return None if a is None or b is None else max(a, b)


def overhead_fc(r: dict) -> Optional[float]:
    return mx(r['mid_cloud'], r['high_cloud'])


def overhead_era5(r: dict) -> Optional[float]:
    return mx(r['cv_observer_mid_cloud'], r['cv_observer_high_cloud'])


def cone_fc(r: dict) -> Optional[float]:
    return mx(r['solar_mid_cloud'], r['solar_high_cloud'])


def cone_era5(r: dict) -> Optional[float]:
    return mx(r['cv_horizon_mid_cloud'], r['cv_horizon_high_cloud'])


def mean(vals: Sequence[float]) -> Optional[float]:
    return sum(vals) / len(vals) if vals else None


def median(vals: Sequence[float]) -> Optional[float]:
    return statistics.median(vals) if vals else None


def auc(good: Sequence[float], bad: Sequence[float]) -> Optional[float]:
    """Mann-Whitney AUC = P(good > bad) + 0.5 P(tie); None when either class is empty."""
    if not good or not bad:
        return None
    total = 0.0
    for g in good:
        for b in bad:
            total += 1.0 if g > b else 0.5 if g == b else 0.0
    return total / (len(good) * len(bad))


def ranks(vals: Sequence[float]) -> List[float]:
    order = sorted(range(len(vals)), key=lambda i: vals[i])
    out = [0.0] * len(vals)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and vals[order[j + 1]] == vals[order[i]]:
            j += 1
        for k in range(i, j + 1):
            out[order[k]] = (i + j) / 2.0 + 1.0
        i = j + 1
    return out


def pearson(xs: Sequence[float], ys: Sequence[float]) -> Optional[float]:
    n = len(xs)
    if n < 3:
        return None
    mx_, my_ = sum(xs) / n, sum(ys) / n
    sxx = sum((x - mx_) ** 2 for x in xs)
    syy = sum((y - my_) ** 2 for y in ys)
    if sxx == 0 or syy == 0:
        return None
    return sum((x - mx_) * (y - my_) for x, y in zip(xs, ys)) / math.sqrt(sxx * syy)


def spearman(xs: Sequence[float], ys: Sequence[float]) -> Optional[float]:
    return pearson(ranks(xs), ranks(ys)) if len(xs) >= 3 else None


def fmt(x: Optional[float], nd: int = 1) -> str:
    return '-' if x is None else '%.*f' % (nd, x)


def rate_txt(k: int, n: int) -> str:
    w = stats.wilson(k, n)
    if w is None:
        return '0/0'
    return '%d/%d %s [%s, %s]' % (k, n, premise.pct(w[0]), premise.pct(w[1]), premise.pct(w[2]))


def write_csv(path: str, headers: Sequence[str], rows: Sequence[Sequence[object]]) -> None:
    with open(safe_path(path), 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        w.writerow(headers)
        w.writerows(rows)


def ndates(units: Sequence[dict]) -> int:
    return len({u['date'] for u in units})


# ------------------------------------------------------------------ Q0

def lead_slots(rows: Sequence[dict]) -> List[dict]:
    """Latest eligible run per (location, date, event, days_ahead): build_slots run once per lead, so an earlier
    lead's forecast is not hidden by a later T+0 run."""
    out: List[dict] = []
    for lead in sorted({r['days_ahead'] for r in rows if r['days_ahead'] is not None}):
        out += premise.build_slots([r for r in rows if r['days_ahead'] == lead])[0]
    return out


def q0(slots: Sequence[dict], ratings: Dict[tuple, List[dict]]) -> Tuple[List[str], List[list], List[list]]:
    """Forecast observer low >= 60 with a 4-5 star rating, by lead."""
    hits = [s for s in slots if s['row']['low_cloud'] is not None and s['row']['low_cloud'] >= LOW_DECK
            and s['row']['rating'] is not None and s['row']['rating'] >= GO_MIN and s['prompted']]
    lines = ['## Q0. Overhead low deck under a go', '',
             'Forecast observer `low_cloud >= %d` with a %d-5 star latest-run rating, by lead (`days_ahead`). '
             'Descriptive. ERA5 columns count only verified slots.' % (LOW_DECK, GO_MIN), '']
    table: List[list] = []
    for lead in range(4):
        sub = [s for s in hits if s['lead'] == lead]
        era = [s['row']['cv_observer_low_cloud'] for s in sub if s['row']['cv_observer_low_cloud'] is not None]
        table.append(['T+%d' % lead, len(sub), ndates(sub), len(era), fmt(median(era)),
                      '%d/%d' % (sum(1 for v in era if v >= LOW_DECK), len(era)) if era else '-'])
    lines += premise.md_table(['lead', 'slots', 'dates', 'verified', 'ERA5 observer low median',
                               'ERA5 low >= 60'], table)
    matched: List[list] = []
    for s in hits:
        for rt in ratings.get(s['key'], []):
            matched.append([s['key'][0], s['date'], s['event'], 'T+%s' % s['lead'],
                            rt['rating'] if rt['rating'] is not None else '', rt['seen'] or '-'])
    lines.append('Outcome ratings on these slots: %d.' % len(matched))
    lines.append('')
    if matched:
        lines += premise.md_table(['location_id', 'date', 'event', 'lead', 'star', 'tag'], matched)
    return lines, table, matched


# ------------------------------------------------------------------ Q1

def rating_band(r: Optional[int]) -> str:
    if r is None:
        return 'unrated/triaged'
    return '1-2' if r <= 2 else '3' if r == 3 else '4-5'


def q1(slots: Sequence[dict]) -> Tuple[List[str], List[list]]:
    sel = [s for s in slots if s['lead'] in DECISION_LEADS and overhead_fc(s['row']) is not None
           and overhead_era5(s['row']) is not None]
    lines = ['## Q1. Overhead canvas error', '',
             'Latest run per slot at T+0/T+1; forecast `max(mid, high)` against ERA5 `max(observer_mid, observer_high)`. '
             'Bias = forecast minus ERA5. Phantom canopy = forecast >= %d and ERA5 < %d; missed = forecast < %d and '
             'ERA5 >= %d; both rates are shares of all verified slots in the row, Wilson 95%%.'
             % (CANOPY_HIGH, CANOPY_LOW, CANOPY_LOW, CANOPY_HIGH), '']

    def row(label: str, grp: Sequence[dict]) -> list:
        d = [overhead_fc(s['row']) - overhead_era5(s['row']) for s in grp]
        ph = sum(1 for s in grp if is_phantom(overhead_fc(s['row']), overhead_era5(s['row'])))
        ms = sum(1 for s in grp if is_missed(overhead_fc(s['row']), overhead_era5(s['row'])))
        return [label, len(grp), ndates(grp), fmt(mean(d)), fmt(mean([abs(x) for x in d])),
                rate_txt(ph, len(grp)), rate_txt(ms, len(grp))]
    headers = ['group', 'slots', 'dates', 'bias', 'MAE', 'phantom canopy', 'missed canopy']
    out: List[list] = [row('all', sel)]
    for ev in ('SUNRISE', 'SUNSET'):
        out.append(row(ev.lower(), [s for s in sel if s['event'] == ev]))
    for b in ('1-2', '3', '4-5', 'unrated/triaged'):
        out.append(row('rating ' + b, [s for s in sel if rating_band(s['row']['rating']) == b]))
    for ev in ('SUNRISE', 'SUNSET'):
        for b in ('1-2', '3', '4-5', 'unrated/triaged'):
            out.append(row('%s x %s' % (ev.lower(), b),
                           [s for s in sel if s['event'] == ev and rating_band(s['row']['rating']) == b]))
    lines += premise.md_table(headers, out)
    return lines, out


def is_phantom(fc: float, era: float) -> bool:
    return fc >= CANOPY_HIGH and era < CANOPY_LOW


def is_missed(fc: float, era: float) -> bool:
    return fc < CANOPY_LOW and era >= CANOPY_HIGH


# ------------------------------------------------------------------ Q2

def classify(mean_rating: float) -> Optional[str]:
    if mean_rating >= GOOD_MEAN:
        return 'good'
    if mean_rating <= BAD_MEAN:
        return 'bad'
    return None


def _latest(rows: Sequence[dict], pred: Callable[[dict], bool]) -> Optional[dict]:
    c = [r for r in rows if pred(r)]
    return max(c, key=lambda r: (r['forecast_run_at'], r['evaluation_id'] or 0)) if c else None


def build_units(rows: Sequence[dict], slots: Sequence[dict], ratings: Dict[tuple, List[dict]]) -> dict:
    """One unit per (event_date, event_type). Returns {'units', 'excluded3', 'groups'}."""
    groups: Dict[tuple, Dict[tuple, List[int]]] = defaultdict(lambda: defaultdict(list))
    tags: Dict[tuple, set] = defaultdict(set)
    for key, rs in ratings.items():
        for rt in rs:
            if rt['rating'] is not None:
                groups[(key[1], key[2])][key].append(rt['rating'])
                tags[(key[1], key[2])].add(rt['seen'] or '-')
    by_key: Dict[tuple, List[dict]] = defaultdict(list)
    for r in rows:
        by_key[(r['location_id'], r['target_date'], r['target_type'])].append(r)
    slot_by_key = {s['key']: s['row'] for s in slots}
    units: List[dict] = []
    excluded3 = 0
    for (date, ev), locs in sorted(groups.items()):
        all_r = [v for vs in locs.values() for v in vs]
        cls = classify(sum(all_r) / len(all_r))
        if cls is None:
            excluded3 += 1
            continue
        e_oh, e_cone, f_oh, f_cone = [], [], [], []
        verified_rows = []
        for key in locs:
            vr = _latest(by_key.get(key, []), lambda r: r['cv_id'] is not None)
            if vr is not None:
                verified_rows.append(vr)
                if overhead_era5(vr) is not None:
                    e_oh.append(overhead_era5(vr))
                if cone_era5(vr) is not None:
                    e_cone.append(cone_era5(vr))
            fr = slot_by_key.get(key)
            if fr is not None:
                if overhead_fc(fr) is not None:
                    f_oh.append(overhead_fc(fr))
                if cone_fc(fr) is not None:
                    f_cone.append(cone_fc(fr))
        units.append({'date': date, 'event': ev, 'good': cls == 'good', 'class': cls,
                      'mean_rating': sum(all_r) / len(all_r), 'locations': len(locs),
                      'tags': ', '.join(sorted(tags[(date, ev)])),
                      'era5_oh': mean(e_oh), 'era5_cone': mean(e_cone),
                      'fc_oh': mean(f_oh), 'fc_cone': mean(f_cone),
                      'level_rows': verified_rows + [slot_by_key[k] for k in locs if k in slot_by_key]})
    return {'units': units, 'excluded3': excluded3, 'groups': len(groups)}


def delta_auc(units: Sequence[dict], oh: str, cone: str) -> Optional[float]:
    g = [u for u in units if u['good']]
    b = [u for u in units if not u['good']]
    a1 = auc([u[oh] for u in g], [u[oh] for u in b])
    a2 = auc([u[cone] for u in g], [u[cone] for u in b])
    return None if a1 is None or a2 is None else a1 - a2


def decide(n_dates: int, n_good: int, n_bad: int, dauc: Optional[float],
           lo: Optional[float]) -> Tuple[str, str]:
    """The pre-registered verdict. PASS only if every threshold holds: >= 15 distinct rated dates, and >= 5 good and
    >= 5 bad date-event units."""
    short = []
    if n_dates < MIN_DATES:
        short.append('%d rated dates, need %d' % (n_dates, MIN_DATES))
    if n_good < MIN_PER_CLASS or n_bad < MIN_PER_CLASS:
        short.append('%d good, %d bad, need %d each' % (n_good, n_bad, MIN_PER_CLASS))
    if short:
        return 'INCONCLUSIVE', '; '.join(short)
    if dauc is None:
        return 'INCONCLUSIVE', 'delta AUC is undefined'
    if dauc < MIN_DAUC - 1e-12:
        return 'INCONCLUSIVE', 'delta AUC %.3f is below the %.2f threshold' % (dauc, MIN_DAUC)
    if lo is None or lo <= 0:
        return 'INCONCLUSIVE', 'the 95%% interval lower bound is %s, need > 0' % fmt(lo, 3)
    return 'PASS', 'delta AUC %.3f >= %.2f with lower bound %.3f > 0' % (dauc, MIN_DAUC, lo)


def monotone(units: Sequence[dict], key: str) -> str:
    """Good-rate across terciles of the predictor (decides nothing)."""
    us = sorted(units, key=lambda u: u[key])
    n = len(us)
    if n < 3:
        return 'n/a (fewer than 3 units)'
    cut = [0, n // 3, (2 * n) // 3, n]
    rates = []
    for i in range(3):
        grp = us[cut[i]:cut[i + 1]]
        rates.append(sum(1 for u in grp if u['good']) / len(grp))
    ok = rates[0] <= rates[1] <= rates[2] or rates[0] >= rates[1] >= rates[2]
    return '%s (good-rate by tercile: %s)' % ('monotone' if ok else 'not monotone',
                                              ', '.join(premise.pct(x) for x in rates))


def _pair(units: Sequence[dict], oh: str, cone: str) -> Tuple[List[dict], int]:
    keep = [u for u in units if u[oh] is not None and u[cone] is not None]
    return keep, len(units) - len(keep)


def q2(built: dict) -> Tuple[List[str], List[list], dict]:
    units = built['units']
    lines = ['## Q2. Does overhead canvas predict the outcome better than the cone\'s? (pre-registered)', '',
             'Truth: outcome ratings with a star (a null star is "didn\'t see it"; the `seen` tag is only a label), one unit per (date, event): the mean rating, good if '
             '>= %g, bad if <= %g, otherwise excluded. Statistic: delta AUC = AUC(overhead) - AUC(cone), '
             'AUC = P(good > bad) + 0.5 P(tie), higher canvas read as good (not flipped). 95%% interval: moving-block '
             'bootstrap over dates, %d-day blocks, %d draws, seed %d. PASS needs delta AUC >= %.2f, lower bound > 0, '
             '>= %d distinct rated dates, >= %d good and >= %d bad date-events; otherwise INCONCLUSIVE.'
             % (GOOD_MEAN, BAD_MEAN, BLOCK_DAYS, DRAWS, SEED, MIN_DAUC, MIN_DATES, MIN_PER_CLASS, MIN_PER_CLASS), '',
             '%d rated date-events; %d excluded (mean rating between 2 and 4); %d good, %d bad.'
             % (built['groups'], built['excluded3'], sum(1 for u in units if u['good']),
                sum(1 for u in units if not u['good'])), '']
    res: dict = {}
    for name, oh, cone, decides in (('ERA5', 'era5_oh', 'era5_cone', True),
                                    ('Forecast', 'fc_oh', 'fc_cone', False)):
        keep, dropped = _pair(units, oh, cone)
        ng = sum(1 for u in keep if u['good'])
        nb = len(keep) - ng
        d = delta_auc(keep, oh, cone)
        ci = stats.moving_block_bootstrap(keep, lambda s, o=oh, c=cone: delta_auc(s, o, c),
                                          date_key=lambda u: u['date'], block_days=BLOCK_DAYS, draws=DRAWS,
                                          seed=SEED) if keep else None
        a_oh = auc([u[oh] for u in keep if u['good']], [u[oh] for u in keep if not u['good']])
        a_cone = auc([u[cone] for u in keep if u['good']], [u[cone] for u in keep if not u['good']])
        status, reason = decide(ndates(keep), ng, nb, d, ci[0] if ci else None)
        res[name] = {'status': status, 'reason': reason, 'dauc': d, 'ci': ci, 'n': len(keep)}
        tag = 'decides the verdict' if decides else 'reported, decides nothing'
        lines.append('### %s pair (%s)' % (name, tag))
        lines.append('')
        lines.append('- Units used: %d (%d dropped for a missing predictor); %d good, %d bad; %d dates.'
                     % (len(keep), dropped, ng, nb, ndates(keep)))
        lines.append('- AUC overhead %s, AUC cone %s, delta AUC %s, 95%% interval %s.'
                     % (fmt(a_oh, 3), fmt(a_cone, 3), fmt(d, 3),
                        'n/a' if ci is None else '[%.3f, %.3f]' % ci))
        if decides:
            lines.append('- **Verdict: %s** (%s).' % (status, reason))
        else:
            lines.append('- Would read: %s (%s). Reported, decides nothing.' % (status, reason))
        lines.append('- Monotone, overhead: %s.' % monotone(keep, oh))
        lines.append('- Monotone, cone: %s.' % monotone(keep, cone))
        lines.append('')
    rows = [[u['date'], u['event'], u['class'], fmt(u['mean_rating'], 2), u['locations'],
             fmt(u['era5_oh']), fmt(u['era5_cone']), fmt(u['fc_oh']), fmt(u['fc_cone']), u['tags']] for u in units]
    lines.append('Units:')
    lines.append('')
    lines += premise.md_table(['date', 'event', 'class', 'mean rating', 'locations', 'ERA5 overhead',
                               'ERA5 cone', 'forecast overhead', 'forecast cone', 'seen tags (decides nothing)'], rows)
    return lines, rows, res


# ------------------------------------------------------------------ Q3

FAR_PAIRS = (('far_solar_mid_cloud', 'cv_far_mid_cloud'), ('far_solar_high_cloud', 'cv_far_high_cloud'),
             ('far_solar_low_cloud_dark', 'cv_far_low_cloud_dark'),
             ('far_solar_mid_cloud_dark', 'cv_far_mid_cloud_dark'),
             ('far_solar_high_cloud_dark', 'cv_far_high_cloud_dark'))


def q3(slots: Sequence[dict], built: dict) -> Tuple[List[str], List[list], List[list]]:
    sel = [s for s in slots if s['lead'] in DECISION_LEADS]
    lines = ['## Q3. Unused far columns', '',
             'Latest run per slot at T+0/T+1. Q3 gates CS4a.', '',
             '### Far mid/high and the dark-hour trio against ERA5', '']
    far_rows: List[list] = []
    for fc, cv in FAR_PAIRS:
        pairs = [(s['row'][fc], s['row'][cv], s) for s in sel if s['row'][fc] is not None
                 and s['row'][cv] is not None]
        d = [a - b for a, b, _ in pairs]
        far_rows.append([fc, len(pairs), len({s['date'] for _, _, s in pairs}), fmt(mean(d)),
                         fmt(mean([abs(x) for x in d]))])
    lines += premise.md_table(['column', 'slots', 'dates', 'bias (forecast - ERA5)', 'MAE'], far_rows)
    lines += ['### Pressure levels (no ERA5 match)', '']
    lvl_rows: List[list] = []
    good_rows = [r for u in built['units'] if u['good'] for r in u['level_rows']]
    bad_rows = [r for u in built['units'] if not u['good'] for r in u['level_rows']]
    for lv, col in zip(LEVELS, LEVEL_COLS):
        vals = [s['row'][col] for s in sel if s['row'].get(col) is not None]
        share = len(vals) / len(sel) if sel else None
        cells = [lv + ' hPa', '%d/%d %s' % (len(vals), len(sel), premise.pct(share))]
        for far in ('far_solar_mid_cloud', 'far_solar_high_cloud'):
            xs = [(s['row'][col], s['row'][far]) for s in sel
                  if s['row'].get(col) is not None and s['row'][far] is not None]
            p = pearson([a for a, _ in xs], [b for _, b in xs])
            sp = spearman([a for a, _ in xs], [b for _, b in xs])
            cells.append('%s / %s (n=%d)' % (fmt(p, 2), fmt(sp, 2), len(xs)))
        g = [r[col] for r in good_rows if r.get(col) is not None]
        b = [r[col] for r in bad_rows if r.get(col) is not None]
        cells += [fmt(median(g)), fmt(median(b))]
        lvl_rows.append(cells)
    lines += premise.md_table(['level', 'non-null share', 'vs far mid (Pearson / Spearman)',
                               'vs far high (Pearson / Spearman)', 'median, Q2 good units',
                               'median, Q2 bad units'], lvl_rows)
    lines.append('The good/bad medians decide nothing; they are the table the plan asks for.')
    lines.append('')
    return lines, far_rows, lvl_rows


# ------------------------------------------------------------------ Q4

def lat_band(lat: Optional[float]) -> str:
    if lat is None:
        return 'unknown'
    return '<54' if lat < 54 else '54-55' if lat < 55 else '>=55'


def q4_slots(slots: Sequence[dict]) -> List[dict]:
    """Q4's population: latest run, T+0/T+1, forecast cone low and ERA5 horizon low both present."""
    return [s for s in slots if s['lead'] in DECISION_LEADS and s['row']['solar_low_cloud'] is not None
            and s['row']['cv_horizon_low_cloud'] is not None]


def q4(slots: Sequence[dict]) -> Tuple[List[str], List[list]]:
    sel = q4_slots(slots)
    lines = ['## Q4. Swept azimuth: cone low-cloud error', '',
             'Forecast `solar_low_cloud` against ERA5 `horizon_low_cloud`, latest run at T+0/T+1; '
             'bias = forecast minus ERA5. Descriptive.', '']
    groups: Dict[tuple, List[dict]] = defaultdict(list)
    for s in sel:
        groups[(lat_band(s['row']['loc_lat']), s['date'][5:7])].append(s)
    out: List[list] = []
    for (band, month), grp in sorted(groups.items()):
        d = [s['row']['solar_low_cloud'] - s['row']['cv_horizon_low_cloud'] for s in grp]
        out.append([band, month, len(grp), ndates(grp), fmt(mean(d)), fmt(mean([abs(x) for x in d]))])
    lines += premise.md_table(['latitude band', 'month', 'slots', 'dates', 'bias', 'MAE'], out)
    return lines, out


# ------------------------------------------------------------------ report

def header(rows: Sequence[dict], slots: Sequence[dict], ratings: Dict[tuple, List[dict]]) -> List[str]:
    dates = sorted({r['target_date'] for r in rows if r['target_date']})
    ver = sum(1 for r in rows if r['cv_id'] is not None)
    n_rt = sum(len(v) for v in ratings.values())
    starred = sum(1 for v in ratings.values() for r in v if r['rating'] is not None)
    tag_counts: Dict[str, int] = defaultdict(int)
    for v in ratings.values():
        for r in v:
            if r['rating'] is not None:
                tag_counts[r['seen'] or '-'] += 1
    tags = ', '.join('%s %d' % (k, tag_counts[k]) for k in sorted(tag_counts)) or 'none'
    share = ver / len(rows) if rows else None
    return ['# Canvas sampling CS1', '',
            '- Forecast rows: %d (%d slots with an eligible latest run; %d at T+0/T+1).'
            % (len(rows), len(slots), sum(1 for s in slots if s['lead'] in DECISION_LEADS)),
            '- Date span: %s to %s (%d distinct dates).' % (dates[0] if dates else '-', dates[-1] if dates else '-',
                                                              len(dates)),
            '- Verified (ERA5) share of rows: %d/%d %s.' % (ver, len(rows), premise.pct(share)),
            '- Outcome ratings: %d rows, %d with a star (didn\'t-see-it: %d).' % (n_rt, starred, n_rt - starred),
            '- Seen tags among starred ratings: %s.' % tags, '']


def render(rows: Sequence[dict], ratings: Dict[tuple, List[dict]], out_dir: Optional[str] = None) -> str:
    slots, _ = premise.build_slots(rows)
    lines = header(rows, slots, ratings)
    l0, t0, m0 = q0(lead_slots(rows), ratings)
    l1, t1 = q1(slots)
    built = build_units(rows, slots, ratings)
    l2, t2, _res = q2(built)
    l3, far, lvl = q3(slots, built)
    l4, t4 = q4(slots)
    lines += l0 + l1 + l2 + l3 + l4
    if out_dir:
        out_dir = safe_path(out_dir)
        os.makedirs(out_dir, exist_ok=True)
        write_csv(os.path.join(out_dir, 'q0_by_lead.csv'),
                  ['lead', 'slots', 'dates', 'verified', 'era5_low_median', 'era5_low_ge60'], t0)
        write_csv(os.path.join(out_dir, 'q0_ratings.csv'),
                  ['location_id', 'date', 'event', 'lead', 'star', 'tag'], m0)
        write_csv(os.path.join(out_dir, 'q1_overhead_error.csv'),
                  ['group', 'slots', 'dates', 'bias', 'mae', 'phantom', 'missed'], t1)
        write_csv(os.path.join(out_dir, 'q2_units.csv'),
                  ['date', 'event', 'class', 'mean_rating', 'locations', 'era5_overhead', 'era5_cone',
                   'forecast_overhead', 'forecast_cone', 'seen_tags'], t2)
        write_csv(os.path.join(out_dir, 'q3_far.csv'), ['column', 'slots', 'dates', 'bias', 'mae'], far)
        write_csv(os.path.join(out_dir, 'q3_levels.csv'),
                  ['level', 'non_null', 'vs_far_mid', 'vs_far_high', 'median_good', 'median_bad'], lvl)
        write_csv(os.path.join(out_dir, 'q4_cone_low.csv'),
                  ['lat_band', 'month', 'slots', 'dates', 'bias', 'mae'], t4)
    return '\n'.join(lines) + '\n'


def main(argv: Optional[Sequence[str]] = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('csv')
    ap.add_argument('--ratings', required=True, help='outcome_rating export (far-cloud-p1/export_outcome_ratings.sql)')
    ap.add_argument('--out', default='out')
    args = ap.parse_args(argv)
    csv_path = safe_path(args.csv)
    ratings_path = safe_path(args.ratings)
    out_dir = safe_path(args.out)
    try:
        rows = load_rows(csv_path)
        ratings = load_ratings(ratings_path)
    except ValueError as e:
        print('error: %s' % e, file=sys.stderr)
        return 2
    report = render(rows, ratings, out_dir)
    report_path = safe_path(os.path.join(out_dir, 'cs1.md'))
    with open(report_path, 'w', encoding='utf-8') as f:
        f.write(report)
    print('wrote %s' % report_path)
    return 0


if __name__ == '__main__':
    sys.exit(main())
