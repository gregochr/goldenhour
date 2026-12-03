#!/usr/bin/env python3
"""Splits CS1's Q4 summer low-cloud bias (forecast cone low minus ERA5 horizon low). No network, no verdict.

Usage: python3 q4split.py canvas_forecasts.csv --out out/

Population: cs1's Q4 slots (latest eligible run, T+0/T+1, verified, both values present). Every table is split by
season (summer = May to August, rest = the other months) and gives slots, distinct dates, bias (forecast minus ERA5),
MAE and a 95% interval for the bias from a moving-block bootstrap over dates (3-day blocks, 2000 draws, seed
20261202; computed through stats.bootstrap_counts_ex, which draws exactly as stats.moving_block_bootstrap does).
Writes out/q4split.md and out/q4split.csv.
"""
from __future__ import annotations

import argparse
import math
import os
import sys
from collections import defaultdict
from typing import Callable, Dict, List, Optional, Sequence, Tuple

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import cs1  # noqa: E402  (also puts ../far-cloud-p1 on sys.path)
import premise  # noqa: E402
import stats  # noqa: E402

SUMMER_MONTHS = ('05', '06', '07', '08')
NEAR_COAST_DEG = 0.15

# Coarse coastlines as (lon, lat) rings. Deliberately simplified: good to roughly +-10 km near coasts.
GREAT_BRITAIN = [
    (-5.7, 50.05), (-5.2, 49.96), (-5.05, 50.15), (-3.65, 50.22), (-2.45, 50.52), (-1.95, 50.7), (-0.78, 50.72),
    (-0.14, 50.82), (0.25, 50.73), (0.97, 50.91), (1.37, 51.13), (1.45, 51.38), (0.9, 51.45), (0.7, 51.55),
    (1.0, 51.78), (1.3, 51.95), (1.75, 52.47), (1.73, 52.6), (1.3, 52.95), (0.5, 52.95), (0.35, 52.85),
    (0.35, 53.15), (0.1, 53.58), (-0.08, 54.12), (-0.6, 54.49), (-1.15, 54.63), (-1.35, 54.9), (-1.98, 55.77),
    (-2.13, 55.9), (-2.5, 56.0), (-2.7, 56.06), (-3.2, 55.98), (-3.7, 56.05), (-3.15, 56.12), (-2.58, 56.28),
    (-2.95, 56.45), (-2.58, 56.56), (-2.45, 56.7), (-2.2, 56.95), (-2.07, 57.15), (-1.78, 57.5), (-2.0, 57.69),
    (-2.5, 57.67), (-3.3, 57.72), (-3.85, 57.6), (-4.2, 57.5), (-3.77, 57.86), (-3.65, 58.1), (-3.08, 58.44),
    (-3.03, 58.64), (-3.38, 58.67), (-3.5, 58.6), (-5.0, 58.63), (-5.17, 57.9), (-5.7, 57.28), (-6.2, 56.73),
    (-5.5, 56.4), (-5.6, 56.1), (-5.8, 55.31), (-5.55, 55.45), (-4.87, 55.8), (-4.7, 55.9), (-4.63, 55.46),
    (-4.9, 55.25), (-5.15, 55.0), (-4.85, 54.63), (-4.05, 54.8), (-3.5, 54.97), (-3.05, 54.95), (-3.5, 54.72),
    (-3.65, 54.5), (-3.25, 54.05), (-2.85, 54.07), (-3.0, 53.92), (-3.05, 53.8), (-3.05, 53.65), (-3.0, 53.42),
    (-3.18, 53.37), (-3.4, 53.35), (-3.7, 53.3), (-4.4, 53.42), (-4.7, 53.3), (-4.7, 52.8), (-4.1, 52.5),
    (-4.7, 52.1), (-5.3, 51.9), (-4.9, 51.65), (-4.3, 51.7), (-3.95, 51.6), (-3.3, 51.4), (-2.95, 51.55),
    (-2.7, 51.5), (-3.0, 51.35), (-3.45, 51.2), (-4.1, 51.2), (-4.55, 51.02), (-4.95, 50.55), (-5.2, 50.3),
]
IRELAND = [
    (-7.35, 55.38), (-6.15, 55.22), (-5.9, 54.7), (-5.5, 54.45), (-6.1, 54.0), (-5.95, 53.4), (-5.95, 53.3),
    (-5.9, 52.95), (-6.35, 52.2), (-6.9, 52.12), (-7.6, 51.98), (-8.3, 51.8), (-9.8, 51.45), (-10.4, 52.1),
    (-9.9, 52.55), (-9.3, 53.25), (-10.1, 53.4), (-10.0, 53.95), (-10.0, 54.25), (-9.2, 54.3), (-8.4, 54.5),
    (-8.7, 54.65), (-8.3, 55.15),
]
ISLE_OF_MAN = [(-4.82, 54.06), (-4.45, 54.05), (-4.35, 54.35), (-4.37, 54.42), (-4.7, 54.23)]
LAND_RINGS = (GREAT_BRITAIN, IRELAND, ISLE_OF_MAN)


def in_ring(lon: float, lat: float, ring: Sequence[Tuple[float, float]]) -> bool:
    """Ray casting point-in-polygon."""
    inside = False
    n = len(ring)
    for i in range(n):
        x1, y1 = ring[i]
        x2, y2 = ring[(i + 1) % n]
        if (y1 > lat) != (y2 > lat) and lon < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def edge_distance(lon: float, lat: float, ring: Sequence[Tuple[float, float]]) -> float:
    """Distance in plain degrees from the point to the ring's nearest edge."""
    best = float('inf')
    n = len(ring)
    for i in range(n):
        x1, y1 = ring[i]
        x2, y2 = ring[(i + 1) % n]
        dx, dy = x2 - x1, y2 - y1
        L = dx * dx + dy * dy
        t = 0.0 if L == 0 else max(0.0, min(1.0, ((lon - x1) * dx + (lat - y1) * dy) / L))
        best = min(best, math.hypot(lon - (x1 + t * dx), lat - (y1 + t * dy)))
    return best


def is_land(lat: float, lon: float) -> bool:
    """Polygon test only: inside any ring."""
    return any(in_ring(lon, lat, r) for r in LAND_RINGS)


def is_near_coast(lat: float, lon: float) -> bool:
    return min(edge_distance(lon, lat, r) for r in LAND_RINGS) <= NEAR_COAST_DEG


def surface_class(lat: Optional[float], lon: Optional[float]) -> str:
    """'near_coast' (within ~0.15 degrees of a coastline edge, either side), else 'land' or 'sea'; 'unknown'
    when the sample point is missing."""
    if lat is None or lon is None:
        return 'unknown'
    if is_near_coast(lat, lon):
        return 'near_coast'
    return 'land' if is_land(lat, lon) else 'sea'


# ------------------------------------------------------------------ statistics

def season(slot: dict) -> str:
    return 'summer' if slot['date'][5:7] in SUMMER_MONTHS else 'rest'


def bias_stats(items: Sequence[Tuple[str, float]]) -> dict:
    """items: (date, forecast minus ERA5). Bias, MAE and the bootstrap interval of the bias."""
    n = len(items)
    if n == 0:
        return {'n': 0, 'dates': 0, 'bias': None, 'mae': None, 'lo': None, 'hi': None}
    dc: Dict[str, Tuple[float, int]] = {}
    for d, v in items:
        s, c = dc.get(d, (0.0, 0))
        dc[d] = (s + v, c + 1)
    draws, _ = stats.bootstrap_counts_ex(dc, lambda t: t[0] / t[1] if t[1] else None,
                                         block_days=cs1.BLOCK_DAYS, draws=cs1.DRAWS, seed=cs1.SEED)
    ci = stats.percentile_interval(draws)
    return {'n': n, 'dates': len(dc), 'bias': sum(v for _, v in items) / n,
            'mae': sum(abs(v) for _, v in items) / n, 'lo': ci[0] if ci else None, 'hi': ci[1] if ci else None}


def diffs(slots: Sequence[dict], fc: str, cv: str) -> List[Tuple[str, float]]:
    return [(s['date'], s['row'][fc] - s['row'][cv]) for s in slots
            if s['row'][fc] is not None and s['row'][cv] is not None]


def cell(st: dict) -> List[str]:
    if st['n'] == 0:
        return ['0', '0', '-', '-', '-']
    ci = '-' if st['lo'] is None else '[%+.1f, %+.1f]' % (st['lo'], st['hi'])
    return [str(st['n']), str(st['dates']), '%+.1f' % st['bias'], '%.1f' % st['mae'], ci]


CONE = ('solar_low_cloud', 'cv_horizon_low_cloud')
OBSERVER = ('low_cloud', 'cv_observer_low_cloud')
HEAD = ['slots', 'dates', 'bias', 'MAE', 'bias 95% interval']
CSV_HEAD = ['table', 'group', 'season', 'measure', 'slots', 'dates', 'bias', 'mae', 'lo', 'hi']


def split_table(table: str, slots: Sequence[dict], key: Callable[[dict], str], csv_rows: List[list],
                measures: Sequence[Tuple[str, Tuple[str, str]]] = (('cone', CONE),)) -> List[str]:
    """One row per (group, season); one block of columns per measure."""
    groups: Dict[tuple, List[dict]] = defaultdict(list)
    for s in slots:
        groups[(key(s), season(s))].append(s)
    headers = ['group', 'season']
    for name, _ in measures:
        headers += ['%s %s' % (name, h) for h in HEAD]
    rows = []
    for (g, se), grp in sorted(groups.items(), key=lambda kv: (kv[0][0], kv[0][1] != 'summer')):
        row: List[str] = [g, se]
        for name, (fc, cv) in measures:
            st = bias_stats(diffs(grp, fc, cv))
            row += cell(st)
            csv_rows.append([table, g, se, name, st['n'], st['dates'],
                             '' if st['bias'] is None else round(st['bias'], 2),
                             '' if st['mae'] is None else round(st['mae'], 2),
                             '' if st['lo'] is None else round(st['lo'], 2),
                             '' if st['hi'] is None else round(st['hi'], 2)])
        rows.append(row)
    return premise.md_table(headers, rows)


def azimuth_band(slot: dict) -> str:
    az = slot['row']['azimuth_deg']
    if az is None:
        return 'unknown'
    lo = int((az % 360) // 30) * 30
    return '%03d-%03d' % (lo, lo + 29)


def forecast_band(slot: dict) -> str:
    v = slot['row']['solar_low_cloud']
    return '0-19' if v < 20 else '20-49' if v < 50 else '50-79' if v < 80 else '80-100'


def coastal(slot: dict) -> str:
    v = slot['row']['loc_is_coastal_tidal']
    return 'unknown' if v is None else 'coastal' if v else 'inland'


def surface(slot: dict) -> str:
    r = slot['row']
    return surface_class(r['cv_horizon_sample_lat'], r['cv_horizon_sample_lon'])


def robustness(slots: Sequence[dict], csv_rows: List[list]) -> List[str]:
    rows = []
    for se in ('summer', 'rest'):
        grp = [s for s in slots if season(s) == se]
        above = [s for s in grp if s['row']['cv_horizon_low_max'] is not None
                 and s['row']['solar_low_cloud'] > s['row']['cv_horizon_low_max']]
        below = [s for s in grp if s['row']['cv_horizon_low_min'] is not None
                 and s['row']['solar_low_cloud'] < s['row']['cv_horizon_low_min']]
        n_max = sum(1 for s in grp if s['row']['cv_horizon_low_max'] is not None)
        n_min = sum(1 for s in grp if s['row']['cv_horizon_low_min'] is not None)
        rows.append([se, cs1.rate_txt(len(above), n_max), len({s['date'] for s in above}),
                     cs1.rate_txt(len(below), n_min), len({s['date'] for s in below})])
        csv_rows.append(['robustness', 'above max', se, 'share', n_max, len({s['date'] for s in above}),
                         '' if not n_max else round(len(above) / n_max, 4), '', '', ''])
        csv_rows.append(['robustness', 'below min', se, 'share', n_min, len({s['date'] for s in below}),
                         '' if not n_min else round(len(below) / n_min, 4), '', '', ''])
    return premise.md_table(['season', 'forecast > ERA5 cone max', 'dates', 'forecast < ERA5 cone min', 'dates'],
                            rows)


READING = (
    'How to read this. The observer control comes first: if the observer low cloud shows the same summer bias as '
    'the cone, the cause is general (the model\'s low cloud or ERA5\'s), not where the cone looks. If the bias '
    'concentrates on sea cones or on sunrise, that is the marine layer / haar situation in which ERA5 is known to '
    'be weak, so part of it may be the reference rather than the forecast. If the forecast sits above ERA5\'s '
    'highest cone cell (table 6) the gap is not explained by which cell was sampled. The level table shows whether '
    'the bias comes from the forecast calling decks that ERA5 lacks. Nothing here decides anything.')


def render(rows: Sequence[dict]) -> Tuple[str, List[list]]:
    slots, _ = premise.build_slots(rows)
    sel = cs1.q4_slots(slots)
    csv_rows: List[list] = []
    out = ['# Q4 split: summer low-cloud bias', '',
           'Population: %d slots (latest run, T+0/T+1, verified, forecast and ERA5 values present) on %d dates. '
           'Bias = forecast minus ERA5, in percentage points; summer = May to August, rest = other months. '
           'Interval: moving-block bootstrap over dates, %d-day blocks, %d draws, seed %d.'
           % (len(sel), len({s['date'] for s in sel}), cs1.BLOCK_DAYS, cs1.DRAWS, cs1.SEED), '']
    out += ['## 1. Observer control (cone vs observer, same slots)', '',
            'Cone = `solar_low_cloud` vs ERA5 `horizon_low_cloud`; observer = `low_cloud` vs ERA5 `observer_low_cloud`.',
            '']
    out += split_table('observer_control', sel, lambda s: 'all', csv_rows,
                       (('cone', CONE), ('observer', OBSERVER)))
    out += ['## 2. Event', '']
    out += split_table('event', sel, lambda s: s['event'].lower(), csv_rows)
    out += ['## 3a. Event x region', '']
    out += split_table('event_region', sel, lambda s: '%s / %s' % (s['event'].lower(),
                                                                      s['row']['region_name'] or '-'), csv_rows)
    out += ['## 3b. Event x coastal', '']
    out += split_table('event_coastal', sel, lambda s: '%s / %s' % (s['event'].lower(), coastal(s)), csv_rows)
    out += ['## 4. Azimuth band (30 degrees)', '']
    out += split_table('azimuth', sel, azimuth_band, csv_rows)
    out += ['## 5. Sea vs land cone', '',
            'The ERA5 horizon sample point is classed with a coarse embedded coastline of Great Britain, Ireland and '
            'the Isle of Man (a few dozen vertices each): good to roughly +-10 km near coasts. Points within about '
            '%.2f degrees of a coastline edge are reported separately as near_coast.' % NEAR_COAST_DEG, '']
    out += split_table('surface', sel, surface, csv_rows)
    out += ['## 6. Robustness: against ERA5\'s own cone cells', '',
            'Shares of slots whose forecast cone low is above the highest ERA5 cone cell, or below the lowest.', '']
    out += robustness(sel, csv_rows)
    out += ['## 7. Lead', '']
    out += split_table('lead', sel, lambda s: 'T+%s' % s['lead'], csv_rows)
    out += ['## 8. Level of the forecast cone low', '']
    out += split_table('forecast_level', sel, forecast_band, csv_rows)
    out += [READING, '']
    return '\n'.join(out) + '\n', csv_rows


def main(argv: Optional[Sequence[str]] = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('csv')
    ap.add_argument('--out', default='out')
    args = ap.parse_args(argv)
    csv_path = cs1.safe_path(args.csv)
    out_dir = cs1.safe_path(args.out)
    try:
        rows = cs1.load_rows(csv_path)
    except ValueError as e:
        print('error: %s' % e, file=sys.stderr)
        return 2
    report, csv_rows = render(rows)
    os.makedirs(out_dir, exist_ok=True)
    report_path = cs1.safe_path(os.path.join(out_dir, 'q4split.md'))
    with open(report_path, 'w', encoding='utf-8') as f:
        f.write(report)
    cs1.write_csv(os.path.join(out_dir, 'q4split.csv'), CSV_HEAD, csv_rows)
    print('wrote %s' % report_path)
    return 0


if __name__ == '__main__':
    sys.exit(main())
