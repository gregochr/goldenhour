"""The far point (226 km) two and three days ahead: step T0 of low-cloud-blend-all-days-plan.md.

Forecasts only. No observation or ERA5 file is opened and nothing is scored.

``index``     copy the run lists of the cone extraction's cache (read only) and choose the far points' cells.
``fetch``     the runs the looks use (rerun until "remaining: 0").
``assemble``  data-twoday/far-forecasts.csv.gz, far-cells.csv.gz, far-stats.json (counts only).
``fit``       data-twoday/far-choice.json: the tables for leads 2 and 3, tuning days only. Needs no cache.
``vectors``   data-twoday/java-vectors.json: input and output cases for the Java tests.
``proofs``    data-twoday/far-proofs.json: direct reads from the bucket, geometry by hand, run choice.

The new files are the only ones written in data-twoday; choice.json and the rest are read only.
"""
from __future__ import annotations

import argparse
import collections
import json
import math
import os
import random
import shutil
import sys
import time
import urllib.error
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date

import numpy as np

import blend_score as bs
import common
import cone_common as cc
import cone_score as cs
import extract
import omio
import twoday_cells as cells_rule
import twoday_common as tc
import twoday_curve as curve
import twoday_extract as te

FROM_CACHE = os.path.expanduser("/home/user/goldenhour-twoday-cache")  # the cone extraction's, read only
FAR_CACHE = "/home/user/goldenhour-twoday-far-cache"
FIT_LEADS = [2, 3]
TARGET_LEAD, TARGET_MODEL = 1, "ukmo"  # the 2 km model's far point one day ahead
COLLECT = {TARGET_LEAD: [TARGET_MODEL], 2: tc.BLEND, 3: tc.BLEND}
JAVA_MEMBERS = ["met_office", "icon", "arpege", "ecmwf"]  # lead 1: the 2 km model; leads 2 and 3: the 10 km model

FORECASTS, CELLS, STATS = "far-forecasts.csv.gz", "far-cells.csv.gz", "far-stats.json"
CHOICE, VECTORS, PROOFS = "far-choice.json", "java-vectors.json", "far-proofs.json"


def data_file(name: str, data=None) -> str:
    return os.path.join(data or tc.DATA_TWODAY, name)


def far_window(cache: str) -> tc.Window:
    """The cone extraction's window (same days), with a cache of our own."""
    window = tc.load_window(False)
    return tc.Window(window.first, window.last, window.data, cache)


def load_views(data=None):
    return common.read_csv_gz(data_file("viewpoints.csv.gz", data))


def far_points(views):
    return [(float(v["far_lat"]), float(v["far_lon"])) for v in views]


# ---------------------------------------------------------------- index and cells


def copy_inputs(source: str, cache: str) -> None:
    """Run lists, ICON coordinates and model elevations, copied from the old cache. It is never written."""
    if os.path.realpath(source) == os.path.realpath(cache):
        raise SystemExit("the far cache must not be the cone extraction's cache")
    os.makedirs(os.path.join(cache, "static"), exist_ok=True)
    names = [f"runs_{m}.json" for m in tc.MODELS] + ["icon_coords.npz"]
    names += [os.path.join("static", f"HSURF_{m}.om") for m in tc.MODELS]
    for name in names:
        have, want = os.path.join(source, name), os.path.join(cache, name)
        if os.path.exists(have) and not os.path.exists(want):
            shutil.copyfile(have, want + ".tmp")
            os.replace(want + ".tmp", want)


def cell_or_outside(choose, point, target):
    """(chosen, nearest), or None where the model's grid does not reach the point."""
    try:
        return choose(point, target)
    except ValueError as err:
        if "outside" not in str(err):
            raise
        return None


def pack(chosen):
    """(unique cells, position of each point or -1 where outside) from [(chosen, nearest) or None]."""
    cells = sorted({c[0] for c in chosen if c is not None})
    where = {c: i for i, c in enumerate(cells)}
    return cells, [-1 if c is None else where[c[0]] for c in chosen]


def chooser(model: str, window):
    if model == "icon":
        grid = cells_rule.icon_grid(window)
        return lambda p, t: tuple((0, c) for c in grid.cell(p[0], p[1], t))
    grid, field = cells_rule.GRIDS[model], cells_rule.surface(model, window.raw("static"))
    return lambda p, t: cells_rule.terrain_cell(grid, field, p[0], p[1], t)


def cache_meta(window):
    return {"first": window.first.isoformat(), "last": window.last.isoformat(), "rule": cells_rule.CELL_RULE,
            "viewpoints": bs.sha(data_file("viewpoints.csv.gz", window.data))}


def check_cache(window):
    meta = extract.load_json(window.raw("far_meta.json"), None)
    if meta != cache_meta(window):
        raise SystemExit(f"cells not made for these inputs ({meta}): run index in an empty far cache")


def cmd_index(window, a):
    os.makedirs(window.raw(), exist_ok=True)
    copy_inputs(a.from_cache, window.cache)
    if os.path.exists(window.raw("far_meta.json")):
        check_cache(window)
        print("cells already chosen")
        return
    if os.path.isdir(window.raw("pts")) and os.listdir(window.raw("pts")):
        raise SystemExit("point values without far_meta.json: empty pts/ in the far cache")
    for model in tc.MODELS:
        index = extract.load_json(window.raw(f"runs_{model}.json"), {})
        if not index or any("times" not in v for v in index.values()):
            raise SystemExit(f"run list missing or incomplete: {model}")
    views = load_views(window.data)
    points = far_points(views)
    targets = cells_rule.target_elevations(points, window.raw("dem"))
    for model in tc.MODELS:
        choose = chooser(model, window)
        chosen = [cell_or_outside(choose, p, t) for p, t in zip(points, targets)]
        cells, position = pack(chosen)
        np.savez_compressed(window.raw(f"cells_{model}.npz"), cells=np.array(cells), point=np.array(position))
        extract.save_json(window.raw(f"chosen_{model}.json"),
                          [None if c is None else [list(map(int, c[0])), list(map(int, c[1]))] for c in chosen])
        print(model, "cells", len(cells), "outside", position.count(-1), flush=True)
    extract.save_json(window.raw("targets.json"), [te.number(t) for t in targets])
    extract.save_json(window.raw("far_meta.json"), cache_meta(window))


# ---------------------------------------------------------------- fetch


def far_units(views):
    """(viewpoint number, viewpoint, event day, event hour, lead)."""
    for n, v in enumerate(views):
        day, hour = date.fromisoformat(v["date"]), common.parse_iso(v["event_hour"])
        for lead in COLLECT:
            yield n, v, day, hour, lead


def needed_runs(choices, views):
    wanted = set()
    for _n, _v, day, hour, lead in far_units(views):
        run = choices.get(day, hour, lead, tc.MAIN)
        wanted.update((m, run[m]["run"]) for m in COLLECT[lead] if run[m])
    return wanted


def cmd_fetch(window, a):
    check_cache(window)
    for name in ("pts", "tmp"):
        os.makedirs(window.raw(name), exist_ok=True)
    selector = te.Selector(window.cache)
    views = load_views(window.data)
    cells = {m: te.load_cells(window, m)[0] for m in tc.MODELS}
    fs = omio.filesystem()
    todo = [j for j in needed_runs(te.Choices(selector), views) if not os.path.exists(selector.path(*j))]
    todo.sort(key=lambda j: (j[1], j[0]))  # oldest first: the archive deletes its oldest day
    print(f"to fetch: {len(todo)}", flush=True)
    started, done, failed = time.time(), 0, 0

    def fetch(job):
        model, run = job
        if time.time() - started > a.max_seconds:
            return job, "skipped"
        try:
            te.fetch_run(window, fs, selector, model, run, cells[model])
        except Exception as err:  # reported and retried on the next run of this command
            return job, f"{type(err).__name__}: {str(err)[:150]}"
        return job, "ok"

    with ThreadPoolExecutor(te.WORKERS) as pool:
        for future in as_completed([pool.submit(fetch, j) for j in todo]):
            job, status = future.result()
            if status == "ok":
                done += 1
                if done % 50 == 0:
                    print(f"  {done}/{len(todo)} at {time.time() - started:.0f}s", flush=True)
            elif status != "skipped":
                failed += 1
                print("FAILED", job, status, flush=True)
    print(f"failed: {failed} remaining: {len(todo) - done}")


# ---------------------------------------------------------------- assemble


def header():
    out = ["station", "date", "event", "lead", "look_time", "event_hour"]
    for model in tc.MODELS:
        out += [f"{model}_run", f"{model}_far"]
    return out


def assemble_row(v, day, hour, lead, run, data, position, n):
    """One row. Models not collected at this lead are blank, as are missing runs, points and values."""
    row = [v["station"], v["date"], v["event"], lead, common.iso(tc.look_time(day, lead)), v["event_hour"]]
    for model in tc.MODELS:
        chosen = run.get(model) if model in COLLECT[lead] else None
        if not chosen:
            row += ["", ""]
            continue
        value = None
        if position[model][n] >= 0:
            entry = data(model, chosen["run"])
            value = curve.value_at(model, entry["times"], entry["values"][position[model][n]], hour)
        row += [common.iso(chosen["init"]), te.number(value)]
    return row


def counts_of(rows):
    """Rows and missing values by lead, model and event day."""
    columns = header()
    totals, missing, by_day = collections.Counter(), collections.Counter(), collections.Counter()
    for r in rows:
        r = dict(zip(columns, r))
        lead = int(r["lead"])
        totals[f"lead {lead}"] += 1
        for model in COLLECT[lead]:
            why = "no run" if not r[f"{model}_run"] else "value missing" if r[f"{model}_far"] == "" else None
            if why:
                missing[f"lead {lead} {model}: {why}"] += 1
                by_day[f"lead {lead} {model} {r['date']}"] += 1
    return {"rows": dict(sorted(totals.items())), "missing": dict(sorted(missing.items())),
            "missing_by_day": dict(sorted(by_day.items()))}


def cell_checks(window, views):
    """The cell table and its counts: land rule against nearest, and points outside each grid."""
    targets = extract.load_json(window.raw("targets.json"), [])
    chosen = {m: extract.load_json(window.raw(f"chosen_{m}.json"), []) for m in tc.MODELS}
    names = ["station", "date", "event", "far_lat", "far_lon", "target_m"]
    names += [f"{m}_{x}" for m in tc.MODELS for x in ("cell", "nearest")]
    rows = []
    for n, v in enumerate(views):
        row = [v["station"], v["date"], v["event"], v["far_lat"], v["far_lon"], targets[n]]
        for m in tc.MODELS:
            pair = chosen[m][n]
            row += ["", ""] if pair is None else [f"{c[0]}:{c[1]}" for c in pair]
        rows.append(row)
    stats = {}
    for m in tc.MODELS:
        inside = [c for c in chosen[m] if c is not None]
        changed = sum(c[0] != c[1] for c in inside)
        stats[m] = {"cells": len({tuple(c[0]) for c in inside}), "points_outside_grid": len(views) - len(inside),
                    "points_whose_cell_changed": changed, "share_changed": round(changed / len(views), 4)}
    return names, rows, stats


def cmd_assemble(window, a):
    check_cache(window)
    selector = te.Selector(window.cache)
    views = load_views(window.data)
    position = {m: te.load_cells(window, m)[1] for m in tc.MODELS}
    choices, rows = te.Choices(selector), []

    def data(model, run):
        entry = selector.data(model, run)
        if entry is None:
            raise SystemExit(f"run not fetched: {model} {run} (run fetch again)")
        return entry

    for n, v, day, hour, lead in far_units(views):
        rows.append(assemble_row(v, day, hour, lead, choices.get(day, hour, lead, tc.MAIN), data, position, n))
    common.write_csv_gz(data_file(FORECASTS), header(), rows)
    names, cell_rows, cells = cell_checks(window, views)
    common.write_csv_gz(data_file(CELLS), names, cell_rows)
    stats = counts_of(rows)
    stats["cells"] = cells
    stats["points"] = len(views)
    stats["window"] = {"first": window.first.isoformat(), "last": window.last.isoformat()}
    write_json(data_file(STATS), stats)
    print(json.dumps({k: stats[k] for k in ("rows", "missing", "cells")}, indent=1))


def write_json(path, value):
    with open(path + ".tmp", "w") as fh:
        json.dump(value, fh, indent=1, sort_keys=True)
        fh.write("\n")
    os.replace(path + ".tmp", path)


# ---------------------------------------------------------------- fit


def unit_key(r):
    return (r["station"], r["date"], r["event"])


def tuning_units(rows, lead):
    """(raw blend, 2 km far value one day ahead, event days) of the units with every member, tuning days only.

    The day filter comes first, so no later day's value is ever turned into a number here.
    """
    first, last = tc.FIRST_TUNING[lead].isoformat(), tc.LAST_TUNING.isoformat()
    by = {lead: {}, TARGET_LEAD: {}}
    for r in rows:
        if int(r["lead"]) in by and first <= r["date"] <= last:
            by[int(r["lead"])][unit_key(r)] = r
    members, target, days = [], [], []
    for key in sorted(by[lead]):
        values = [by[lead][key][f"{m}_far"] for m in tc.BLEND]
        u1 = by[TARGET_LEAD].get(key, {}).get(f"{TARGET_MODEL}_far", "")
        if u1 == "" or "" in values:
            continue
        members.append([float(x) for x in values])
        target.append(float(u1))
        days.append(key[1])
    raw = cc.blend_point(cc.round_half_up(members))
    return raw, cc.round_half_up(target), days


def fit(data=None):
    rows = common.read_csv_gz(data_file(FORECASTS, data))
    out = {"what": "far point (226 km) tables: the four-model blend two and three days ahead to the 2 km model's "
                   "far point one day ahead. Forecasts only, tuning days only. No skill test.",
           "members": tc.BLEND, "target": "ukmo far point, lead 1",
           "hashes": {n: bs.sha(data_file(n, data)) for n in (FORECASTS, CELLS, "viewpoints.csv.gz")},
           "leads": {}}
    for lead in FIT_LEADS:
        raw, target, days = tuning_units(rows, lead)
        out["leads"][str(lead)] = {"table_blend": cs.fit_table(raw, target), "table_units": len(days),
                                   "tuning_days": sorted(set(days))}
    return out


def cmd_fit(window, a):
    path = data_file(CHOICE)
    out = fit()
    write_json(path, out)
    for lead, c in out["leads"].items():
        print(f"lead {lead}: {c['table_units']} units, {len(c['tuning_days'])} days, "
              f"at 0,10..100: {c['table_blend'][::10]}")


# ---------------------------------------------------------------- vectors for the Java tests


def point_mean(members):
    """One point's blend from four raw percents; None if any is missing."""
    if any(x is None for x in members):
        return None
    return int(cc.blend_point(cc.round_half_up(members)))


def table_case(lead, members, table):
    raw = point_mean(members)
    return {"lead": lead, "members": members, "raw": raw, "mapped": None if raw is None else table[raw]}


def cone_case(lead, points, table):
    """``points``: three lists of four member values."""
    means = [point_mean(p) for p in points]
    raw = None if None in means else int(cc.cone_of(*means))
    return {"lead": lead, "points": points, "point_means": means, "raw": raw,
            "mapped": None if raw is None else table[raw]}


def tables(data=None):
    """({lead: cone table}, {lead: far table}, {file: sha256})."""
    one = os.path.join(cc.DATA_CONE, "choice.json")
    two, far = data_file("choice.json", data), data_file(CHOICE, data)
    loaded = {}
    for path in (one, two, far):
        with open(path) as fh:
            loaded[path] = json.load(fh)
    cone = {1: loaded[one]["table_cone"]}
    farther = {1: loaded[one]["table_far"]}
    for lead in FIT_LEADS:
        cone[lead] = loaded[two]["leads"][str(lead)]["table_blend"]
        farther[lead] = loaded[far]["leads"][str(lead)]["table_blend"]
    return cone, farther, {"data-cone/choice.json": bs.sha(one), "data-twoday/choice.json": bs.sha(two),
                           "data-twoday/far-choice.json": bs.sha(far)}


def vectors(data=None):
    cone, far, sources = tables(data)
    rng = random.Random(20270101)
    means = [[0, 0, 0, 0], [100, 100, 100, 100], [0, 0, 0, 2], [0, 0, 1, 1], [1, 1, 2, 2], [0, 0, 0, 1],
             [0, 1, 1, 1], [79, 80, 81, 82], [59, 60, 61, 62], [99, 100, 100, 99], [100, 100, 100, 99],
             [None, 10, 20, 30], [10, None, 20, 30], [10, 20, None, 30], [10, 20, 30, None],
             [None, None, None, None]]
    cones = [[0, 0, 0], [100, 100, 100], [0, 0, 1], [0, 1, 1], [1, 1, 0], [99, 100, 100], [60, 60, 59],
             [80, 81, 81], [10, 20, 30]]
    fixed = [[0, 0, 0, 0], [100, 100, 100, 100], [60, 60, 61, 61], [None, 50, 50, 50], [50, 50, 50, None]]
    out = {"member_order": JAVA_MEMBERS,
           "note": "Lead 1's Met Office member is the 2 km model, leads 2 and 3 the 10 km one. Percents are "
                   "rounded half up to whole numbers, then averaged and rounded half up; the cone is the integer "
                   "mean of three point means, rounded down. Any member missing gives null.",
           "sources": sources,
           "whole_percent": [{"value": x, "whole": int(cc.round_half_up(x))}
                             for x in (0, 0.4999, 0.5, 12.5, 33.3333, 59.5, 60.4999, 99.5, 100)],
           "point_mean": [{"members": m, "mean": point_mean(m)} for m in means],
           "cone_mean": [{"points": p, "cone": int(cc.cone_of(*p))} for p in cones],
           "cone": [], "far": []}
    for lead in [1, *FIT_LEADS]:
        drawn = [[rng.randint(0, 100) for _ in range(4)] for _ in range(3)]
        out["far"] += [table_case(lead, m, far[lead]) for m in fixed + drawn]
        points = [[[x] * 4] * 3 for x in (0, 100)]
        points.append([[50, 50, 50, 50], [50, None, 50, 50], [50, 50, 50, 50]])
        points += [[[rng.randint(0, 100) for _ in range(4)] for _ in range(3)] for _ in range(3)]
        out["cone"] += [cone_case(lead, p, cone[lead]) for p in points]
    return out


def cmd_vectors(window, a):
    out = vectors()
    write_json(data_file(VECTORS), out)
    print({k: len(out[k]) for k in ("whole_percent", "point_mean", "cone_mean", "cone", "far")})


# ---------------------------------------------------------------- proofs (forecasts and fixed files only)


def initial_bearing(a, b) -> float:
    p, q = math.radians(a[0]), math.radians(b[0])
    d = math.radians(b[1] - a[1])
    y = math.sin(d) * math.cos(q)
    x = math.cos(p) * math.sin(q) - math.sin(p) * math.cos(q) * math.cos(d)
    return math.degrees(math.atan2(y, x)) % 360.0


def geometry_check(views, sample: int = 8):
    """Far point from the viewpoint by distance and bearing, with formulas other than the one that made it."""
    rng = random.Random(20270101)
    picked, worst = [], {"km_from_226": 0.0, "bearing_from_azimuth_deg": 0.0}
    for n, v in enumerate(views):
        vp = (float(v["vp_lat"]), float(v["vp_lon"]))
        far = (float(v["far_lat"]), float(v["far_lon"]))
        km, bearing = cc.distance_km(vp, far), initial_bearing(vp, far)
        off = (bearing - float(v["az"]) + 180) % 360 - 180
        worst["km_from_226"] = max(worst["km_from_226"], abs(km - 226))
        worst["bearing_from_azimuth_deg"] = max(worst["bearing_from_azimuth_deg"], abs(off))
        picked.append({"station": v["station"], "date": v["date"], "event": v["event"], "azimuth": int(v["az"]),
                       "viewpoint": vp, "far": far, "km": round(km, 4), "bearing": round(bearing, 4)})
    return {"points": len(views), "largest_error": {k: round(v, 5) for k, v in worst.items()},
            "sample": rng.sample(picked, sample)}


def run_choice_check(data=None):
    """Every run in far-forecasts equals the run the cone extraction used for the same unit, lead and model."""
    cone = {(*unit_key(r), r["lead"]): r for r in common.read_csv_gz(data_file("forecasts.csv.gz", data))
            if r["variant"] == tc.MAIN}
    checked, differ = 0, 0
    for r in common.read_csv_gz(data_file(FORECASTS, data)):
        for model in COLLECT[int(r["lead"])]:
            checked += 1
            differ += r[f"{model}_run"] != cone[(*unit_key(r), r["lead"])][f"{model}_run"]
    return {"compared": checked, "different": differ}


def direct_reads(fs, window, per_group: int = 12):
    """Random rows per lead and model: one cell's series by ranged reads from the bucket's source file."""
    selector = te.Selector(window.cache)
    cells = {(r["station"], r["date"], r["event"]): r for r in common.read_csv_gz(data_file(CELLS))}
    rows = common.read_csv_gz(data_file(FORECASTS))
    rng = random.Random(20270101)
    checks, gone, local = [], [], {}
    for lead, models in COLLECT.items():
        for model in models:
            pool = [r for r in rows if int(r["lead"]) == lead and r[f"{model}_far"] != ""]
            done = 0
            for r in rng.sample(pool, len(pool)):
                if done >= per_group:
                    break
                hour = common.parse_iso(r["event_hour"])
                run = extract.stamp(common.parse_iso(r[f"{model}_run"]))
                cell = te.cell_of(cells[unit_key(r)][f"{model}_cell"])
                try:
                    x = te.direct_value(fs, model, selector.index[model][run]["key"], cell, hour)
                except (FileNotFoundError, OSError, urllib.error.HTTPError) as err:
                    gone.append(f"{model} {run} {type(err).__name__}")
                    continue
                done += 1
                checks.append({"lead": lead, "model": model, "station": r["station"], "date": r["date"],
                               "event": r["event"], "run": run, "table": float(r[f"{model}_far"]),
                               "source": round(float(x), 4)})
    differ = [abs(c["table"] - c["source"]) for c in checks]
    return {"values_checked": len(checks), "values_equal_to_0.01": sum(d < 0.01 for d in differ),
            "largest_difference": round(max(differ, default=0.0), 4), "gone_from_bucket": gone, "values": checks}


def nearest_brute(window, sample: int = 60):
    """The nearest cell of a sample of far points by distance over the grid's cells."""
    cells = common.read_csv_gz(data_file(CELLS))
    coords = omio.native_coordinates(None, window.cache)
    rng = random.Random(20270101)
    agree = collections.Counter()
    picked = rng.sample(cells, sample)
    for r in picked:
        lat, lon = float(r["far_lat"]), float(r["far_lon"])
        for model in tc.MODELS:
            if not r[f"{model}_nearest"]:
                continue
            brute = te.brute_glob(lat, lon) if model == "glob" else te.ce.brute_cell(model, lat, lon, coords)
            agree[model] += brute == te.cell_of(r[f"{model}_nearest"])
    return {m: f"{agree[m]}/{sum(bool(r[f'{m}_nearest']) for r in picked)}" for m in tc.MODELS}


def table_check(data=None):
    with open(data_file(CHOICE, data)) as fh:
        choice = json.load(fh)
    out = {lead: {"entries": len(c["table_blend"]), "non_decreasing": bool((np.diff(c["table_blend"]) >= 0).all()),
                  "lowest": min(c["table_blend"]), "highest": max(c["table_blend"])}
           for lead, c in choice["leads"].items()}
    first, second = json.dumps(fit(data), sort_keys=True), json.dumps(fit(data), sort_keys=True)
    out["refit_equals_file"] = first == second == json.dumps(choice, sort_keys=True)
    return out


def cmd_proofs(window, a):
    check_cache(window)
    out = {"geometry": geometry_check(load_views(window.data)), "run_choice_against_cone": run_choice_check(),
           "nearest_cell_brute_force": nearest_brute(window), "tables": table_check(),
           "direct_reads": direct_reads(omio.filesystem(), window)}
    write_json(data_file(PROOFS), out)
    shown = {**out, "direct_reads": {k: v for k, v in out["direct_reads"].items() if k != "values"}}
    print(json.dumps(shown, indent=1))


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("step", choices=["index", "fetch", "assemble", "fit", "vectors", "proofs"])
    p.add_argument("--cache", default=FAR_CACHE)
    p.add_argument("--from-cache", default=FROM_CACHE)
    p.add_argument("--max-seconds", type=int, default=480)
    a = p.parse_args(argv)
    window = far_window(a.cache) if a.step not in ("fit", "vectors") else None
    {"index": cmd_index, "fetch": cmd_fetch, "assemble": cmd_assemble, "fit": cmd_fit, "vectors": cmd_vectors,
     "proofs": cmd_proofs}[a.step](window, a)


if __name__ == "__main__":
    sys.exit(main())
