#!/usr/bin/env python3
"""Multi-model check of the summer low-cloud bias: is the model over-calling or is ERA5 under-calling?

Usage (from scripts/canvas-sampling; every input and output path must sit under the working directory):
  python3 summer_models.py probe  canvas_forecasts.csv [--evaluation-id N] [--models a,b,...]
  python3 summer_models.py sample canvas_forecasts.csv --out out/ [--summer 120] [--rest 40] [--per-date 2]
  python3 summer_models.py fetch  --out out/ --go [--max-calls 600]
  python3 summer_models.py report --out out/

Production reads Open-Meteo ``best_match`` (UKMO-led). CS1's Q4 and q4split found the cone's forecast low cloud
far above ERA5's in summer, concentrated in forecast readings of 80-100. This tool fetches the Historical Forecast
API for several models at ERA5's own horizon sample point and at the observer, so each model is compared with ERA5
at the same coordinate. The sample is T+0 only: Historical Forecast is stitched short-lead forecasts, so it
matches a T+0 forecast, not T+1. ``fetch`` spends weighted calls: run it from the Mac, never the production host
(README). No verdict is computed anywhere.
"""
from __future__ import annotations

import argparse
import csv
import os
import random
import sys
from collections import defaultdict
from datetime import datetime
from typing import Callable, Dict, List, Optional, Sequence, Tuple

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPTS = os.path.realpath(os.path.join(HERE, '..'))
sys.path.insert(0, HERE)
import cs1  # noqa: E402  (also puts ../far-cloud-p1 on sys.path)
import openmeteo as om  # noqa: E402
import premise  # noqa: E402
import q4split  # noqa: E402
from slots import find_best_index  # noqa: E402

KIND = 'historical_forecast'
HOURLY = ['cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high']
DEFAULT_MODELS = ['best_match', 'ukmo_seamless', 'icon_eu', 'meteofrance_arpege_europe', 'ecmwf_ifs025',
                  'gfs_global']
DEFAULT_CACHE = os.path.join(SCRIPTS, 'far-cloud-p1', 'cache')
SUMMER = ('05', '06', '07', '08')
REST = ('09', '10', '11')
DEFAULT_SUMMER_N = 120
DEFAULT_REST_N = 40
DEFAULT_PER_DATE = 2
DEFAULT_MAX_CALLS = 600
DISABLE_AFTER = 3
SAMPLE_FILE = 'summer_models_sample.csv'
VALUES_FILE = 'summer_models_values.csv'
SAMPLE_COLUMNS = ['evaluation_id', 'date', 'event', 'solar_event_time', 'loc_lat', 'loc_lon',
                  'cv_horizon_sample_lat', 'cv_horizon_sample_lon', 'low_cloud', 'mid_cloud', 'high_cloud',
                  'solar_low_cloud', 'cv_observer_low_cloud', 'cv_horizon_low_cloud', 'cv_horizon_low_min',
                  'cv_horizon_low_max']
VALUE_COLUMNS = ['evaluation_id', 'model', 'point', 'low', 'mid', 'high']
REF = 'era5'   # the fetched point ERA5 reference (archive API, models=era5), same hour rule


def sources(models: Sequence[str]) -> List[Tuple[str, str, Optional[str]]]:
    """(name, API kind, models parameter): fetched point ERA5 first, then each model on Historical Forecast."""
    return [(REF, 'archive', None)] + [(m, KIND, m) for m in models if m != REF]


# ------------------------------------------------------------------ paths

def safe_cache(p: str) -> str:
    """The cache may sit under the working directory or under the scripts directory (the shared far-cloud-p1 cache)."""
    full = os.path.realpath(p)
    for root in (os.path.realpath(os.getcwd()), SCRIPTS):
        if full == root or full.startswith(root + os.sep):
            return full
    raise SystemExit('error: cache %s is outside the working directory and %s' % (p, SCRIPTS))


def season_of(date: str) -> str:
    return 'summer' if date[5:7] in SUMMER else 'rest'


# ------------------------------------------------------------------ sampling

def candidates(rows: Sequence[dict]) -> List[dict]:
    """cs1's Q4 population at T+0 only, with both sample coordinates present, as flat sample rows."""
    slots, _ = premise.build_slots(rows)
    out = []
    for s in cs1.q4_slots(slots):
        r = s['row']
        if s['lead'] != 0 or r['cv_horizon_sample_lat'] is None or r['cv_horizon_sample_lon'] is None \
                or r['loc_lat'] is None or r['loc_lon'] is None or r['solar_event_time'] is None:
            continue
        out.append({'evaluation_id': r['evaluation_id'], 'date': s['date'], 'event': s['event'],
                    'solar_event_time': r['solar_event_time'].strftime('%Y-%m-%dT%H:%M:%S'),
                    'loc_lat': r['loc_lat'], 'loc_lon': r['loc_lon'],
                    'cv_horizon_sample_lat': r['cv_horizon_sample_lat'],
                    'cv_horizon_sample_lon': r['cv_horizon_sample_lon'],
                    'low_cloud': r['low_cloud'], 'mid_cloud': r['mid_cloud'], 'high_cloud': r['high_cloud'],
                    'solar_low_cloud': r['solar_low_cloud'], 'cv_observer_low_cloud': r['cv_observer_low_cloud'],
                    'cv_horizon_low_cloud': r['cv_horizon_low_cloud'], 'cv_horizon_low_min': r['cv_horizon_low_min'],
                    'cv_horizon_low_max': r['cv_horizon_low_max']})
    return out


def draw(cands: Sequence[dict], months: Sequence[str], n: int, per_date: int, rng: random.Random) -> List[dict]:
    """Date-stratified draw: dates in random order, then rounds of one slot per date (at most ``per_date`` rounds),
    so the sample spreads over as many dates as it can before taking a second slot from any."""
    by_date: Dict[str, List[dict]] = defaultdict(list)
    for c in cands:
        if c['date'][5:7] in months:
            by_date[c['date']].append(c)
    dates = sorted(by_date)
    rng.shuffle(dates)
    picks: Dict[str, List[dict]] = {}
    for d in dates:
        pool = sorted(by_date[d], key=lambda c: c['evaluation_id'])
        rng.shuffle(pool)
        picks[d] = pool[:per_date]
    out: List[dict] = []
    for rnd in range(per_date):
        for d in dates:
            if len(out) >= n:
                return out
            if rnd < len(picks[d]):
                out.append(picks[d][rnd])
    return out


def sample(rows: Sequence[dict], n_summer: int, n_rest: int, per_date: int, seed: int) -> List[dict]:
    cands = candidates(rows)
    rng = random.Random(seed)
    picked = draw(cands, SUMMER, n_summer, per_date, rng) + draw(cands, REST, n_rest, per_date, rng)
    return sorted(picked, key=lambda c: (c['date'], c['evaluation_id']))


def read_sample(path: str) -> List[dict]:
    out = []
    with open(cs1.safe_path(path), newline='', encoding='utf-8') as f:
        for r in csv.DictReader(f):
            for k in SAMPLE_COLUMNS:
                if k not in ('date', 'event', 'solar_event_time'):
                    r[k] = float(r[k]) if r.get(k) not in (None, '') else None
            r['evaluation_id'] = int(r['evaluation_id'])
            out.append(r)
    return out


# ------------------------------------------------------------------ planning and fetching

def points_of(slot: dict) -> Dict[str, om.Coord]:
    return {'observer': om.round_coord(slot['loc_lat'], slot['loc_lon']),
            'cone': om.round_coord(slot['cv_horizon_sample_lat'], slot['cv_horizon_sample_lon'])}


def event_date(slot: dict) -> str:
    return slot['solar_event_time'][:10]


def plan(sample_rows: Sequence[dict]) -> Dict[str, List[om.Coord]]:
    """date -> sorted unique coordinates (observer and cone points of every slot that date)."""
    acc: Dict[str, set] = defaultdict(set)
    for s in sample_rows:
        acc[event_date(s)].update(points_of(s).values())
    return {d: sorted(c) for d, c in sorted(acc.items())}


def project(sample_rows: Sequence[dict], models: Sequence[str], cache_dir: str) -> Dict[str, Tuple[int, int]]:
    """{'historical': (weighted calls, requests), 'archive': (...)} still to fetch, with the cache honoured. No
    network. The archive (point ERA5 reference) is counted separately from the model fetch."""
    out = {}
    for kind_name, kind in (('historical', KIND), ('archive', 'archive')):
        client = om.Client(cache_dir=cache_dir, dry_run=True)
        for name, k, mp in sources(models):
            if k != kind:
                continue
            for d, coords in plan(sample_rows).items():
                client.get(k, coords, HOURLY, d, d, mp)
        out[kind_name] = (client.projected_weight, client.projected_requests)
    return out


def pick_values(pt: om.Point, event: str, ttype: str) -> Optional[Dict[str, Optional[float]]]:
    """low/mid/high at the hour production's TimeSlotUtils.findBestIndex rule picks, or None for an empty point."""
    times = sorted(pt.hours)
    if not times:
        return None
    ev = datetime.strptime(event[:19], '%Y-%m-%dT%H:%M:%S')
    hour = times[find_best_index(times, ev, ttype)]
    return {'low': pt.value(hour, HOURLY[0]), 'mid': pt.value(hour, HOURLY[1]), 'high': pt.value(hour, HOURLY[2])}


def fetch_all(sample_rows: Sequence[dict], models: Sequence[str], client: om.Client, max_calls: int,
              say: Callable[[str], None] = print) -> bool:
    """Fetch every (source, date) not yet cached, point ERA5 first. Returns True if nothing was dropped or cut short.
    Stops cleanly on the daily/hourly budget, a rate limit, a network failure or ``max_calls``; a source that errors
    or answers null three times running is dropped for the rest of the run."""
    streak: Dict[str, int] = defaultdict(int)
    disabled = set()
    for name, kind, mp in sources(models):
        for d, coords in plan(sample_rows).items():
            if name in disabled:
                break
            todo = [c for c in coords if not client.is_cached(om.build_url(kind, [c], HOURLY, d, d, mp))]
            if not todo:
                continue
            if client.weight_spent + om.weight(len(todo), len(HOURLY), 1) > max_calls:
                say('stopped at --max-calls %d (%d spent this run); re-run to resume from cache'
                    % (max_calls, client.weight_spent))
                return False
            try:
                pts = client.get(kind, coords, HOURLY, d, d, mp)
            except (om.BudgetExhausted, om.RateLimited, om.NetworkError) as e:
                say('stopped: %s; re-run to resume from cache' % e)
                return False
            except om.OpenMeteoError as e:
                streak[name] += 1
                say('%s, %s: %s' % (name, d, e))
            else:
                served = any(p.served(v) for p in pts for v in HOURLY)
                streak[name] = 0 if served else streak[name] + 1
                if not served:
                    say('%s, %s: answered with no cloud data' % (name, d))
            if streak[name] >= DISABLE_AFTER:
                say('%s dropped for this run after %d failures in a row' % (name, DISABLE_AFTER))
                disabled.add(name)
    return not disabled


def collect_values(sample_rows: Sequence[dict], models: Sequence[str], cache_dir: str) -> List[list]:
    """Long-format values for everything in the cache (a dry-run client never touches the network)."""
    client = om.Client(cache_dir=cache_dir, dry_run=True)
    out: List[list] = []
    by_date: Dict[str, List[dict]] = defaultdict(list)
    for s in sample_rows:
        by_date[event_date(s)].append(s)
    for model, kind, mp in sources(models):
        for d, slots in sorted(by_date.items()):
            coords = plan(slots)[d]
            got = dict(zip(coords, client.get(kind, coords, HOURLY, d, d, mp)))
            for s in slots:
                for name, c in points_of(s).items():
                    v = pick_values(got[c], s['solar_event_time'], s['event'])
                    if v is None:
                        continue
                    out.append([s['evaluation_id'], model, name] + ['' if v[k] is None else v[k]
                                                                    for k in ('low', 'mid', 'high')])
    return out


# ------------------------------------------------------------------ report

def read_values(path: str) -> List[dict]:
    out = []
    with open(cs1.safe_path(path), newline='', encoding='utf-8') as f:
        for r in csv.DictReader(f):
            out.append({'evaluation_id': int(r['evaluation_id']), 'model': r['model'], 'point': r['point'],
                        'low': float(r['low']) if r['low'] != '' else None})
    return out


def share_80(vals: Sequence[float]) -> str:
    return '-' if not vals else '%s (%d/%d)' % (premise.pct(sum(1 for v in vals if v >= 80) / len(vals)),
                                                 sum(1 for v in vals if v >= 80), len(vals))


def report(sample_rows: Sequence[dict], values: Sequence[dict]) -> Tuple[str, List[list]]:
    by_id = {s['evaluation_id']: s for s in sample_rows}
    stored_era = {'observer': 'cv_observer_low_cloud', 'cone': 'cv_horizon_low_cloud'}
    prod_key = {'observer': 'low_cloud', 'cone': 'solar_low_cloud'}
    ref = {(v['evaluation_id'], v['point']): v['low'] for v in values if v['model'] == REF and v['low'] is not None}
    models = sorted({v['model'] for v in values if v['model'] != REF}, key=lambda m: (m != 'best_match', m))
    csv_rows: List[list] = []
    lines = ['# Summer low-cloud bias: models against point ERA5', '',
             '%d slots sampled (T+0 only: Historical Forecast is stitched short-lead forecasts, so it matches a T+0 '
             'forecast, not T+1), on %d distinct dates. Every model and ERA5 are read at the SAME coordinate and the '
             'same hour: the observer (the location) and ERA5\'s horizon sample point (the centre cone bearing). '
             'The reference is ERA5 fetched at that point (archive API, `models=era5`), never the stored '
             '`cv_horizon_low_cloud`, which is a mean over three bearings. Bias = value minus point ERA5 low cloud, in '
             'points. Summer = May to August, rest = September to November. Interval: moving-block bootstrap over '
             'dates, %d-day blocks, %d draws, seed %d.'
             % (len(sample_rows), len({s['date'] for s in sample_rows}), cs1.BLOCK_DAYS, cs1.DRAWS, cs1.SEED), '']
    for pt in ('cone', 'observer'):
        missing = sum(1 for s in sample_rows if (s['evaluation_id'], pt) not in ref)
        lines.append('- Slots with no point-ERA5 value at the %s point (dropped from that comparison): %d of %d.'
                     % (pt, missing, len(sample_rows)))
    lines.append('')
    rows = []
    sources_ = [(m, 'model') for m in models] + [('production (stored)', 'prod'),
                                                 ('ERA5 stored (cone: 3-bearing mean)', 'stored'),
                                                 ('ERA5 point (fetched)', 'ref')]
    for name, kind in sources_:
        for se in ('summer', 'rest'):
            for pt in ('cone', 'observer'):
                items, vals = [], []
                if kind == 'model':
                    for v in values:
                        s = by_id.get(v['evaluation_id'])
                        r = ref.get((v['evaluation_id'], pt))
                        if v['model'] == name and v['point'] == pt and s and v['low'] is not None \
                                and r is not None and season_of(s['date']) == se:
                            items.append((s['date'], v['low'] - r))
                            vals.append(v['low'])
                else:
                    for s in sample_rows:
                        r = ref.get((s['evaluation_id'], pt))
                        if r is None or season_of(s['date']) != se:
                            continue
                        x = {'prod': s[prod_key[pt]], 'stored': s[stored_era[pt]], 'ref': r}[kind]
                        if x is not None:
                            items.append((s['date'], x - r))
                            vals.append(x)
                st = q4split.bias_stats(items)
                cells = q4split.cell(st)
                rows.append([name, se, pt] + cells + [share_80(vals)])
                csv_rows.append([name, se, pt, st['n'], st['dates'],
                                 '' if st['bias'] is None else round(st['bias'], 2),
                                 '' if st['mae'] is None else round(st['mae'], 2),
                                 '' if st['lo'] is None else round(st['lo'], 2),
                                 '' if st['hi'] is None else round(st['hi'], 2), share_80(vals)])
    lines += premise.md_table(['source', 'season', 'point', 'slots', 'dates', 'bias', 'MAE', 'bias 95% interval',
                               'readings 80-100'], rows)
    lines += ['## Check: fetched point ERA5 against the stored verification', '',
              'At the observer both are the same single point, so they should agree; this shows the fetch reproduces '
              'verification. At the cone the stored value is a 3-bearing mean, so a difference is expected.', '']
    chk = []
    for pt in ('observer', 'cone'):
        pairs = [(ref[(s['evaluation_id'], pt)], s[stored_era[pt]]) for s in sample_rows
                 if (s['evaluation_id'], pt) in ref and s[stored_era[pt]] is not None]
        d = [a - b for a, b in pairs]
        chk.append([pt, len(pairs), cs1.fmt(cs1.mean(d)), cs1.fmt(cs1.mean([abs(x) for x in d])),
                    cs1.fmt(cs1.pearson([a for a, _ in pairs], [b for _, b in pairs]), 2)])
    lines += premise.md_table(['point', 'slots', 'fetched minus stored (bias)', 'MAE', 'correlation'], chk)
    lines += ['## best_match (historical) against the stored production forecast', '',
              'The archive should reproduce what production stored. Production\'s cone is a 3-cell mean; this is '
              'the single ERA5 sample point, so some difference is expected.', '']
    agree = []
    for pt in ('cone', 'observer'):
        pairs = [(v['low'], by_id[v['evaluation_id']][prod_key[pt]]) for v in values
                 if v['model'] == 'best_match' and v['point'] == pt and v['low'] is not None
                 and v['evaluation_id'] in by_id and by_id[v['evaluation_id']][prod_key[pt]] is not None]
        d = [a - b for a, b in pairs]
        r = cs1.pearson([a for a, _ in pairs], [b for _, b in pairs])
        agree.append([pt, len(pairs), cs1.fmt(cs1.mean(d)), cs1.fmt(cs1.mean([abs(x) for x in d])), cs1.fmt(r, 2)])
    lines += premise.md_table(['point', 'slots', 'archive minus stored (bias)', 'MAE', 'correlation'], agree)
    lines += ['How to read this. If only the UKMO-led models (best_match, ukmo_seamless) show the summer 80-100 '
              'pattern, that points to a model over-call. If every model shows it, ERA5 is the outlier. If it is '
              'mixed, say so and look at which models differ. The point-ERA5, stored-ERA5 and production rows show '
              'the reference and what was stored. Nothing here decides anything.', '']
    return '\n'.join(lines) + '\n', csv_rows


# ------------------------------------------------------------------ CLI

def write_rows(path: str, header: Sequence[str], rows: Sequence[Sequence[object]]) -> None:
    cs1.write_csv(path, header, rows)


def pick_probe_slot(rows: Sequence[dict], evaluation_id: Optional[int]) -> Optional[dict]:
    cands = candidates(rows)
    if evaluation_id is not None:
        return next((c for c in cands if c['evaluation_id'] == evaluation_id), None)
    summer = [c for c in cands if season_of(c['date']) == 'summer']
    return max(summer, key=lambda c: c['solar_low_cloud'] - c['cv_horizon_low_cloud'], default=None)


def cmd_probe(args, fetch) -> int:
    rows = cs1.load_rows(cs1.safe_path(args.csv))
    slot = pick_probe_slot(rows, args.evaluation_id)
    if slot is None:
        print('error: no matching T+0 slot', file=sys.stderr)
        return 2
    client = om.Client(cache_dir=safe_cache(args.cache), fetch=fetch, pause_s=args.pause, budget=args.budget)
    print('slot %s %s %s at %s' % (slot['evaluation_id'], slot['date'], slot['event'], slot['solar_event_time']))
    for model in [m for m in args.models.split(',') if m]:
        try:
            pt = client.get_one(KIND, points_of(slot)['observer'], HOURLY, event_date(slot), event_date(slot), model)
        except (om.BudgetExhausted, om.RateLimited, om.NetworkError) as e:
            print('%s: stopped, %s' % (model, e))
            return 0
        except om.OpenMeteoError as e:
            print('%s: error, %s' % (model, e))
            continue
        v = pick_values(pt, slot['solar_event_time'], slot['event'])
        if v is None:
            print('%s: no hourly data' % model)
        else:
            print('%s: %s' % (model, ', '.join('%s %s' % (k, 'non-null' if v[k] is not None else 'NULL')
                                               for k in ('low', 'mid', 'high'))))
    print(client.summary())
    return 0


def cmd_sample(args) -> None:
    csv_path = cs1.safe_path(args.csv)
    out_dir = cs1.safe_path(args.out)
    rows = cs1.load_rows(csv_path)
    picked = sample(rows, args.summer, args.rest, args.per_date, args.seed)
    os.makedirs(out_dir, exist_ok=True)
    write_rows(os.path.join(out_dir, SAMPLE_FILE), SAMPLE_COLUMNS, [[s[c] if s[c] is not None else ''
                                                                    for c in SAMPLE_COLUMNS] for s in picked])
    models = [m for m in args.models.split(',') if m]
    proj = project(picked, models, safe_cache(args.cache))
    w, n = proj['historical']
    aw, an = proj['archive']
    ns = sum(1 for s in picked if season_of(s['date']) == 'summer')
    print('sampled %d slots (%d summer, %d rest) on %d dates, T+0 only -> %s'
          % (len(picked), ns, len(picked) - ns, len({s['date'] for s in picked}), os.path.join(out_dir, SAMPLE_FILE)))
    print('projected fetch with %d models: %d requests, %d weighted calls on Historical Forecast, plus %d requests, '
          '%d weighted calls on the archive (point ERA5 reference); cache honoured. At about %d a day that is about '
          '%d day(s). Nothing fetched; run `fetch --go` from the Mac.'
          % (len(models), n, w, an, aw, DEFAULT_MAX_CALLS, -(-(w + aw) // DEFAULT_MAX_CALLS)))


def cmd_fetch(args, fetch) -> None:
    out_dir = cs1.safe_path(args.out)
    sample_rows = read_sample(os.path.join(out_dir, SAMPLE_FILE))
    models = [m for m in args.models.split(',') if m]
    cache = safe_cache(args.cache)
    proj = project(sample_rows, models, cache)
    print('projected: Historical Forecast %d requests, %d weighted calls; archive (point ERA5) %d requests, %d '
          'weighted calls; still to fetch (cap this run: %d)'
          % (proj['historical'][1], proj['historical'][0], proj['archive'][1], proj['archive'][0], args.max_calls))
    if not args.go:
        print('refusing to fetch without --go')
        return
    client = om.Client(cache_dir=cache, fetch=fetch, pause_s=args.pause, budget=args.budget, wait_for_hour=False)
    complete = fetch_all(sample_rows, models, client, args.max_calls)
    print(client.summary())
    write_rows(os.path.join(out_dir, VALUES_FILE), VALUE_COLUMNS, collect_values(sample_rows, models, cache))
    print('%s %s' % ('complete:' if complete else 'partial (re-run to resume):', os.path.join(out_dir, VALUES_FILE)))


def cmd_report(args) -> None:
    out_dir = cs1.safe_path(args.out)
    text, csv_rows = report(read_sample(os.path.join(out_dir, SAMPLE_FILE)),
                            read_values(os.path.join(out_dir, VALUES_FILE)))
    path = cs1.safe_path(os.path.join(out_dir, 'summer_models.md'))
    with open(path, 'w', encoding='utf-8') as f:
        f.write(text)
    write_rows(os.path.join(out_dir, 'summer_models.csv'),
               ['model', 'season', 'point', 'slots', 'dates', 'bias', 'mae', 'lo', 'hi', 'share_80_100'], csv_rows)
    print('wrote %s' % path)


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    sub = ap.add_subparsers(dest='cmd', required=True)

    def common(p, models=True):
        p.add_argument('--cache', default=DEFAULT_CACHE)
        p.add_argument('--pause', type=float, default=om.DEFAULT_PAUSE_S)
        p.add_argument('--budget', type=int, default=om.DEFAULT_BUDGET)
        if models:
            p.add_argument('--models', default=','.join(DEFAULT_MODELS))
    p = sub.add_parser('probe')
    p.add_argument('csv')
    p.add_argument('--evaluation-id', type=int)
    common(p)
    p = sub.add_parser('sample')
    p.add_argument('csv')
    p.add_argument('--out', default='out')
    p.add_argument('--summer', type=int, default=DEFAULT_SUMMER_N)
    p.add_argument('--rest', type=int, default=DEFAULT_REST_N)
    p.add_argument('--per-date', type=int, default=DEFAULT_PER_DATE)
    p.add_argument('--seed', type=int, default=cs1.SEED)
    common(p)
    p = sub.add_parser('fetch')
    p.add_argument('--out', default='out')
    p.add_argument('--go', action='store_true')
    p.add_argument('--max-calls', type=int, default=DEFAULT_MAX_CALLS)
    common(p)
    p = sub.add_parser('report')
    p.add_argument('--out', default='out')
    return ap


def main(argv: Optional[Sequence[str]] = None, fetch=None) -> int:
    args = build_parser().parse_args(argv)
    try:
        if args.cmd == 'probe':
            return cmd_probe(args, fetch)
        if args.cmd == 'sample':
            cmd_sample(args)
        elif args.cmd == 'fetch':
            cmd_fetch(args, fetch)
        else:
            cmd_report(args)
        return 0
    except (ValueError, om.BudgetFileCorrupt) as e:
        print('error: %s' % e, file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main())
