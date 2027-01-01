"""Step 1 of two-day-low-cloud-plan.md: five models at three leads. No observation is read here.

``index``     the made-up viewpoints, their cells (Open-Meteo's land rule, twoday_cells.py), and every run with its
              availability and own times.
``fetch``     the runs the looks use (rerun until "remaining: 0").
``assemble``  forecasts.csv.gz, runs.csv.gz, extract_stats.json (counts only).
``proofs``    the 10 km grid's orientation, nearest cells and direct reads. Forecasts only.

``--january`` works on the January window. Run ``twoday_observe.py download`` first (it fixes the last day).
"""
from __future__ import annotations

import argparse
import collections
import json
import math
import os
import random
import sys
import time
import urllib.error
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, timedelta

import numpy as np
from omfiles import OmFileReader

import common
import cone_extract as ce
import extract
import grids
import more_extract
import twoday_cells as cells_rule
import twoday_curve as curve
import omio
import s3
import twoday_common as tc

WORKERS = 16
INDEX_FROM = date(2026, 9, 28)
RANGED = ("glob",)  # 180 to 290 MB a file: read by range, never downloaded whole
HSURF = f"data/{tc.GLOB_NAME}/static/HSURF.om"


# ---------------------------------------------------------------- index


def index_model(model: str, first: date, last: date):
    """extract.index_model, also for the 10 km model, plus each run's own times from its file."""
    added = model not in common.MODELS
    if added:
        common.MODELS[model] = tc.MODEL_NAMES[model]
    try:
        return extract.index_model(model, first, last)
    finally:
        if added:
            del common.MODELS[model]


def run_times(fs, key: str):
    """Seconds since 1970 of every step, read by range from the file itself."""
    reader = OmFileReader.from_fsspec(more_extract.BlockCache(fs), "openmeteo/" + key)
    times = omio.times_of(reader)
    if len(times) != reader.shape[-1]:
        raise ValueError(f"{key}: time axis {len(times)} != {reader.shape[-1]}")
    return [int((t - extract.EPOCH).total_seconds()) for t in times]


def view_points(views):
    return [(float(v[f"{p}_lat"]), float(v[f"{p}_lon"])) for v in views for p in tc.POINTS]


def views_and_cells(window: tc.Window):
    """viewpoints.csv.gz, then every model's cells by Open-Meteo's land rule (and the nearest, to count changes)."""
    with tc.part_a(window):
        ce.cmd_viewpoints(None)  # its nearest cells are overwritten below
        views = ce.load_viewpoints()
    points = view_points(views)
    targets = cells_rule.target_elevations(points, window.raw("dem"))
    table = {"target_m": [number(t) for t in targets]}
    counts = {"points": len(points), "target_at_zero": int((targets == 0).sum()), "models": {}}
    for model in tc.MODELS:
        chosen = cells_rule.choose(model, window, points, targets)
        each = [c for c, _ in chosen]
        cells = sorted(set(each))
        where = {c: i for i, c in enumerate(cells)}
        np.savez_compressed(window.raw(f"cells_{model}.npz"), cells=np.array(cells),
                            point=np.array([where[c] for c in each]).reshape(len(views), len(tc.POINTS)))
        changed = sum(c != n for c, n in chosen)
        counts["models"][model] = {"cells": len(cells), "points_whose_cell_changed": int(changed),
                                   "share_changed": round(changed / len(points), 4)}
        table[f"{model}_cell"] = [f"{c[0]}:{c[1]}" for c in each]
        table[f"{model}_nearest"] = [f"{n[0]}:{n[1]}" for _, n in chosen]
        print(model, counts["models"][model], flush=True)
    keys = [(v["station"], v["date"], v["event"], p) for v in views for p in tc.POINTS]
    common.write_csv_gz(window.file("cells.csv.gz"), ["station", "date", "event", "point", *table],
                        [[*k, *(table[name][i] for name in table)] for i, k in enumerate(keys)])
    with open(window.file("cell_stats.json"), "w") as fh:
        json.dump(counts, fh, indent=1, sort_keys=True)
    with open(window.raw(CELLS_META), "w") as fh:
        json.dump(cache_meta(window), fh, sort_keys=True)


CELLS_META = "cells_meta.json"


def cache_meta(window):
    return {"first": window.first.isoformat(), "last": window.last.isoformat(), "rule": cells_rule.CELL_RULE}


def check_cache(window):
    """Refuse cached cells or point values made for another last day or cell rule (they would be read silently)."""
    root = window.raw()
    names = os.listdir(root) if os.path.isdir(root) else []
    points = window.raw("pts")
    stale_files = [n for n in names if n.startswith("cells_") and n.endswith(".npz")]
    stale_files += ["pts/"] if os.path.isdir(points) and os.listdir(points) else []
    if not stale_files:
        return
    meta = extract.load_json(window.raw(CELLS_META), None)
    if meta != cache_meta(window):
        raise SystemExit(f"cached cells or values were made for {meta or 'an unknown window and rule'}, not "
                         f"{cache_meta(window)}: delete cells_*.npz and pts/ in {root} (keep runs_*.json)")


def cmd_index(window, a):
    os.makedirs(window.raw(), exist_ok=True)
    check_cache(window)
    fs = omio.filesystem()
    omio.native_coordinates(fs, window.cache)
    if not os.path.exists(window.raw(CELLS_META)):
        views_and_cells(window)
    for model in tc.MODELS:
        path = window.raw(f"runs_{model}.json")
        if not os.path.exists(path):
            first = max(INDEX_FROM, window.first - timedelta(days=9))
            extract.save_json(path, index_model(model, first, window.last))
        index = extract.load_json(path, {})
        todo = [r for r in index if "times" not in index[r]]
        started = time.time()

        def read(run):
            if time.time() - started > a.max_seconds:
                return run, None
            try:
                return run, run_times(fs, index[run]["key"])
            except Exception as err:  # reported; retried on the next run of this command
                print("FAILED", model, run, type(err).__name__, str(err)[:150], flush=True)
                return run, None

        with ThreadPoolExecutor(WORKERS) as pool:
            for run, times in pool.map(read, todo):
                if times is not None:
                    index[run]["times"] = times
        extract.save_json(path, index)
        print(model, len(index), "runs, without times:", sum("times" not in v for v in index.values()), flush=True)


class Selector(extract.Selector):
    """extract.Selector over these five models, every run's times already known from its file."""

    def __init__(self, directory):
        self.cache = directory
        self.index = {m: extract.load_json(os.path.join(directory, f"runs_{m}.json"), {}) for m in tc.MODELS}
        self.loaded = {}

    def runs(self, model):
        out = []
        for run, meta in self.index[model].items():
            if "times" not in meta:
                raise SystemExit(f"run times not read: {model} {run} (run index again)")
            times = [extract.EPOCH + timedelta(seconds=t) for t in meta["times"]]
            out.append({"run": run, "init": extract.from_stamp(run),
                        "available": common.parse_iso(meta["available"]), "times": times})
        return out


# ---------------------------------------------------------------- what each unit uses


def variants():
    """(lead, variant, models) of every table row of one viewpoint."""
    out = [(lead, v, tc.MODELS) for lead in tc.LEADS for v in (tc.MAIN, tc.FIXED)]
    return out + [(1, tc.SAME, ["ukmo", "glob"])]


class Choices:
    """Run choice per (model, lead, variant, event day, event hour), remembered."""

    def __init__(self, selector):
        self.runs = {m: selector.runs(m) for m in tc.MODELS}
        self.seen = {}

    def get(self, day, hour, lead, variant):
        """{model: run or None}."""
        key = (day, hour, lead, variant)
        if key not in self.seen:
            look = tc.look_time(day, lead, tc.MAIN if variant == tc.SAME else variant)
            if variant == tc.SAME:
                ukmo, glob = tc.same_start(self.runs["ukmo"], self.runs["glob"], look, hour)
                self.seen[key] = {"ukmo": ukmo, "glob": glob}
            else:
                self.seen[key] = {m: common.choose_run(self.runs[m], look, hour) for m in tc.MODELS}
        return self.seen[key]


def unit_rows(views):
    """(viewpoint number, viewpoint, event day, event hour, lead, variant, models)."""
    for n, v in enumerate(views):
        day, hour = date.fromisoformat(v["date"]), common.parse_iso(v["event_hour"])
        for lead, variant, models in variants():
            yield n, v, day, hour, lead, variant, models


def needed_runs(selector, views):
    choices, wanted = Choices(selector), set()
    for _n, _v, day, hour, lead, variant, models in unit_rows(views):
        run = choices.get(day, hour, lead, variant)
        wanted.update((m, run[m]["run"]) for m in models if run[m])
    return wanted


# ---------------------------------------------------------------- fetch


def load_cells(window, model):
    with np.load(window.raw(f"cells_{model}.npz")) as z:
        return z["cells"], z["point"]


def read_cells(reader, model: str, cells):
    """[cell, time]: cone_extract's reader; the 10 km model's cells are (row, column) on a regular grid."""
    if model == "glob" and reader.shape[:2] != (tc.GLOB_NY, tc.GLOB_NX):
        raise ValueError(f"glob: grid {reader.shape[:2]}")
    return ce.read_cells(reader, model, cells)


def fetch_run(window, fs, selector, model, run, cells):
    meta = selector.index[model][run]
    local = None
    try:
        if model in RANGED:
            reader = OmFileReader.from_fsspec(more_extract.BlockCache(fs), "openmeteo/" + meta["key"])
        else:
            local = window.raw("tmp", f"{model}_{run}.om")
            s3.download("openmeteo", meta["key"], local)
            reader = omio.open_local(local)
        values = read_cells(reader, model, cells)
    finally:
        if local and os.path.exists(local):
            os.remove(local)
    if values.shape[1] != len(meta["times"]):
        raise ValueError(f"{model} {run}: {values.shape[1]} steps, index has {len(meta['times'])}")
    extract.save_npz(selector.path(model, run), values=values, times=np.array(meta["times"]))


def cmd_fetch(window, a):
    check_cache(window)
    for name in ("pts", "tmp"):
        os.makedirs(window.raw(name), exist_ok=True)
    selector = Selector(window.cache)
    views = common.read_csv_gz(window.file("viewpoints.csv.gz"))
    cells = {m: load_cells(window, m)[0] for m in tc.MODELS}
    fs = omio.filesystem()
    todo = [j for j in needed_runs(selector, views) if not os.path.exists(selector.path(*j))]
    todo.sort(key=lambda j: (j[1], j[0]))  # oldest first: the archive deletes its oldest day
    print(f"to fetch: {len(todo)}", flush=True)
    started, failed, done = time.time(), {}, 0

    def fetch(job):
        model, run = job
        if time.time() - started > a.max_seconds:
            return job, "skipped"
        try:
            fetch_run(window, fs, selector, model, run, cells[model])
        except Exception as err:  # reported and retried on the next run of this command
            return job, f"{type(err).__name__}: {str(err)[:150]}"
        return job, "ok"

    with ThreadPoolExecutor(WORKERS) as pool:
        for future in as_completed([pool.submit(fetch, j) for j in todo]):
            job, status = future.result()
            if status == "ok":
                done += 1
                if done % 50 == 0:
                    print(f"  {done}/{len(todo)} at {time.time() - started:.0f}s", flush=True)
            elif status != "skipped":
                failed[job] = status
                print("FAILED", job, status, flush=True)
    print(f"failed: {len(failed)} remaining: {len(todo) - done}")


# ---------------------------------------------------------------- assemble


def number(x) -> str:
    """Unrounded (to 4 decimals, the float error of the interpolation), blank if missing."""
    return "" if x is None or np.isnan(x) else f"{float(x):.4f}".rstrip("0").rstrip(".")


def header():
    out = ["station", "date", "event", "lead", "variant", "look_time", "event_hour"]
    for model in tc.MODELS:
        out += [f"{model}_run"] + [f"{model}_{p}" for p in tc.POINTS]
    return out + [f"glob_thin_{p}" for p in tc.POINTS]


def assemble_row(v, day, hour, lead, variant, run, data, cells, n):
    """One table row. ``data(model, run)`` gives the fetched entry, ``cells[model][n]`` this unit's cells."""
    look = tc.look_time(day, lead, tc.MAIN if variant == tc.SAME else variant)
    row = [v["station"], v["date"], v["event"], lead, variant, common.iso(look), v["event_hour"]]
    thin = ["", "", ""]
    for model in tc.MODELS:
        chosen = run.get(model)
        if not chosen:
            row += ["", "", "", ""]
            continue
        entry = data(model, chosen["run"])
        series = [entry["values"][c] for c in cells[model][n]]
        row += [common.iso(chosen["init"])] + [number(curve.value_at(model, entry["times"], s, hour)) for s in series]
        if model == "glob" and lead == 1 and variant == tc.MAIN:
            thin = [number(curve.thinned(entry["times"], s, hour)) for s in series]
    return row + thin


def counts_of(rows):
    """Missing counts and run start times used, by lead, variant and model. No forecast value is read."""
    columns = header()
    missing, inits, totals = collections.Counter(), collections.Counter(), collections.Counter()
    for r in rows:
        r = dict(zip(columns, r))
        key = f"lead {r['lead']} {r['variant']}"
        totals[key] += 1
        hour = common.parse_iso(r["event_hour"])
        for model in ["ukmo", "glob"] if r["variant"] == tc.SAME else tc.MODELS:
            run = r[f"{model}_run"]
            if not run:
                missing[f"{key} {model}: no run"] += 1
                continue
            if any(r[f"{model}_{p}"] == "" for p in tc.POINTS):
                missing[f"{key} {model}: value missing"] += 1
            init = common.parse_iso(run)
            before = (hour.date() - init.date()).days
            inits[f"{key} {model} {r['event']}: {init:%H}Z, {before} days before"] += 1
    return {"rows": dict(sorted(totals.items())), "missing": dict(sorted(missing.items())),
            "run_starts": dict(sorted(inits.items()))}


def cmd_assemble(window, a):
    check_cache(window)
    selector = Selector(window.cache)
    views = common.read_csv_gz(window.file("viewpoints.csv.gz"))
    cells = {m: load_cells(window, m)[1] for m in tc.MODELS}
    choices, rows = Choices(selector), []

    def data(model, run):
        entry = selector.data(model, run)
        if entry is None:
            raise SystemExit(f"run not fetched: {model} {run} (run fetch again)")
        return entry

    for n, v, day, hour, lead, variant, _models in unit_rows(views):
        rows.append(assemble_row(v, day, hour, lead, variant, choices.get(day, hour, lead, variant), data, cells, n))
    common.write_csv_gz(window.file("forecasts.csv.gz"), header(), rows)
    common.write_csv_gz(
        window.file("runs.csv.gz"),
        ["model", "run", "created_at", "modified", "available", "first_time", "last_time", "steps"],
        [[m, common.iso(extract.from_stamp(r)), v["created_at"], v["modified"], v["available"],
          common.iso(extract.EPOCH + timedelta(seconds=v["times"][0])),
          common.iso(extract.EPOCH + timedelta(seconds=v["times"][-1])), len(v["times"])]
         for m in tc.MODELS for r, v in sorted(selector.index[m].items())])
    stats = counts_of(rows)
    stats["runs_indexed"] = {m: len(selector.index[m]) for m in tc.MODELS}
    stats["first_run"] = {m: min(selector.index[m]) for m in tc.MODELS}
    stats["absent_runs"] = absent_runs(selector, window)
    with open(window.file("extract_stats.json"), "w") as fh:
        json.dump(stats, fh, indent=1, sort_keys=True)
    print(json.dumps({k: stats[k] for k in ("rows", "missing", "runs_indexed", "absent_runs")}, indent=1))


def absent_runs(selector, window):
    """Run start times of a model's usual daily cycle that the archive does not hold."""
    out = {}
    for model in tc.MODELS:
        stamps = set(selector.index[model])
        end = extract.from_stamp(max(stamps)).date()  # the lists end at the last look, not the last event
        hours = collections.Counter(s[8:] for s in stamps)
        usual = [h for h, c in hours.items() if c > 0.5 * max(hours.values())]
        first = extract.from_stamp(min(stamps))
        gone = [f"{d:%Y%m%d}{h}" for d in common.days(first.date(), end) for h in sorted(usual)
                if f"{d:%Y%m%d}{h}" not in stamps and f"{d:%Y%m%d}{h}" >= min(stamps)]
        out[model] = gone
    return out


# ---------------------------------------------------------------- proofs (forecasts and fixed files only)


def brute_glob(lat: float, lon: float):
    """Nearest cell of the 10 km grid by great-circle distance over every cell near the point."""
    lats = tc.GLOB_LAT0 + tc.GLOB_DLAT * np.arange(tc.GLOB_NY)
    lons = tc.GLOB_LON0 + tc.GLOB_DLON * np.arange(tc.GLOB_NX)
    p, q = np.radians(lats)[:, None], math.radians(lat)
    h = np.sin((p - q) / 2) ** 2 + np.cos(p) * math.cos(q) * np.sin(np.radians(lons - lon)[None, :] / 2) ** 2
    return tuple(int(i) for i in np.unravel_index(np.argmin(h), h.shape))


def flips(field, rows, cols):
    """The field sampled as laid out, upside down, mirrored and both."""
    ny, nx = field.shape
    return {"as_stated": field[rows, cols], "north_south_flipped": field[ny - 1 - rows, cols],
            "east_west_flipped": field[rows, nx - 1 - cols],
            "both_flipped": field[ny - 1 - rows, nx - 1 - cols]}


def elevation_proof(fs, window):
    """The model's own surface height at the airports against the airports' listed heights."""
    local = window.raw("tmp", "HSURF.om")
    s3.download("openmeteo", HSURF, local)
    reader = omio.open_local(local)
    field = np.asarray(reader[:, :]).reshape(tc.GLOB_NY, tc.GLOB_NX)
    os.remove(local)
    rows_in = common.read_stations(os.path.join(common.DATA, "stations.csv"))
    heights = np.array([float(s["elevation"]) for s in rows_in])
    cells = np.array([tc.glob_nearest(s["lat"], s["lon"]) for s in rows_in])
    out = {"shape": list(field.shape), "airports": len(rows_in)}
    for name, got in flips(field, cells[:, 0], cells[:, 1]).items():
        land = got > -900  # -999 marks sea
        if land.sum() < 2:
            out[name] = {"airports_on_land": int(land.sum()), "correlation": None, "median_abs_difference_m": None}
            continue
        out[name] = {"airports_on_land": int(land.sum()),
                     "correlation": round(float(np.corrcoef(got[land], heights[land])[0, 1]), 3),
                     "median_abs_difference_m": round(float(np.median(np.abs(got[land] - heights[land]))), 1)}
    return out


def field_correlation(fs, window, selector):
    """10 km low cloud against ECMWF 0.25 at the same run and hours on a British box, as laid out and flipped."""
    shared = sorted(set(selector.index["glob"]) & set(selector.index["ecmwf"]))
    out = []
    lats, lons = np.arange(49.0, 60.01, 0.25), np.arange(-8.0, 2.01, 0.25)
    for run in [shared[len(shared) // 4], shared[len(shared) // 2], shared[-20]]:
        fields = {}
        for model in ("glob", "ecmwf"):
            reader = OmFileReader.from_fsspec(more_extract.BlockCache(fs),
                                              "openmeteo/" + selector.index[model][run]["key"])
            steps = selector.index[model][run]["times"]
            at = steps.index(int((extract.from_stamp(run) - extract.EPOCH).total_seconds()) + 12 * 3600)
            if model == "glob":
                idx = [[tc.glob_nearest(a, o) for o in lons] for a in lats]
            else:
                idx = [[grids.regular_nearest("ecmwf", a, o) for o in lons] for a in lats]
            rows = np.array([[c[0] for c in line] for line in idx])
            cols = np.array([[c[1] for c in line] for line in idx])
            box = np.asarray(reader[int(rows.min()):int(rows.max()) + 1, int(cols.min()):int(cols.max()) + 1,
                                    at:at + 1])
            box = box.reshape(rows.max() + 1 - rows.min(), cols.max() + 1 - cols.min())
            fields[model] = box[rows - rows.min(), cols - cols.min()]
        ref = fields["ecmwf"].ravel()
        got = fields["glob"]
        out.append({"run": run, "as_stated": round(float(np.corrcoef(got.ravel(), ref)[0, 1]), 3),
                    "north_south_flipped": round(float(np.corrcoef(got[::-1].ravel(), ref)[0, 1]), 3),
                    "east_west_flipped": round(float(np.corrcoef(got[:, ::-1].ravel(), ref)[0, 1]), 3)})
    return out


def direct_value(fs, model, key, cell, hour):
    """One cell's value at ``hour``: its whole series by ranged reads from the bucket, filled as Open-Meteo does."""
    reader = omio.open_om(fs, key)
    times = omio.times_of(reader)
    series = np.asarray(reader[cell[0], cell[1], :], dtype=float).ravel()
    return curve.value_at(model, times, [float(x) for x in series], hour)


def load_cell_table(window):
    """{(station, date, event, point): row} of cells.csv.gz."""
    return {(r["station"], r["date"], r["event"], r["point"]): r
            for r in common.read_csv_gz(window.file("cells.csv.gz"))}


def cell_of(text):
    return tuple(int(i) for i in text.split(":"))


def direct_reads(fs, window, selector):
    """Five random viewpoints, every model at lead 1 and the blend models at lead 2, straight from the bucket."""
    table = load_cell_table(window)
    rows = [r for r in common.read_csv_gz(window.file("forecasts.csv.gz"))
            if r["variant"] == tc.MAIN and r["lead"] in ("1", "2")]
    rng = random.Random(20261231)
    values, units = [], set()
    for r in rng.sample(rows, len(rows)):
        if len(units) >= 10:
            break
        hour = common.parse_iso(r["event_hour"])
        got = []
        try:
            for model in tc.MODELS:
                if not r[f"{model}_run"]:
                    continue
                run = extract.stamp(common.parse_iso(r[f"{model}_run"]))
                for p in tc.POINTS:
                    if r[f"{model}_{p}"] == "":
                        continue
                    cell = cell_of(table[(r["station"], r["date"], r["event"], p)][f"{model}_cell"])
                    x = direct_value(fs, model, selector.index[model][run]["key"], cell, hour)
                    got.append({"model": model, "table": float(r[f"{model}_{p}"]), "bucket": round(float(x), 4)})
        except (FileNotFoundError, OSError, urllib.error.HTTPError) as err:
            print("skipped (gone from the bucket):", r["station"], r["date"], type(err).__name__)
            continue
        values += got
        units.add(f"{r['station']} {r['date']} {r['event']} lead {r['lead']}")
    return {"units": sorted(units), "values_checked": len(values),
            "values_equal_to_0.01": sum(abs(x["table"] - x["bucket"]) < 0.01 for x in values),
            "by_model": dict(collections.Counter(x["model"] for x in values))}


def cmd_proofs(window, a):
    check_cache(window)
    fs = omio.filesystem()
    selector = Selector(window.cache)
    views = common.read_csv_gz(window.file("viewpoints.csv.gz"))
    table = load_cell_table(window)
    rng = random.Random(20261231)
    coords = omio.native_coordinates(fs, window.cache)
    checked, agree = collections.Counter(), collections.Counter()
    for v in rng.sample(views, 40):
        for p in tc.POINTS:
            lat, lon = float(v[f"{p}_lat"]), float(v[f"{p}_lon"])
            row = table[(v["station"], v["date"], v["event"], p)]
            for model in tc.MODELS:
                brute = brute_glob(lat, lon) if model == "glob" else ce.brute_cell(model, lat, lon, coords)
                checked[model] += 1
                agree[model] += brute == cell_of(row[f"{model}_nearest"])
    out = {"cell_rule": cells_rule.CELL_RULE,
           "nearest_cell_brute_force": {m: f"{agree[m]}/{checked[m]}" for m in tc.MODELS},
           "land_cells": extract.load_json(window.file("cell_stats.json"), None),
           "live_api": extract.load_json(window.file("live_proof.json"), None),
           "glob_elevation": elevation_proof(fs, window),
           "glob_against_ecmwf_low_cloud": field_correlation(fs, window, selector),
           "direct_reads": direct_reads(fs, window, selector)}
    with open(window.file("proofs.json"), "w") as fh:
        json.dump(out, fh, indent=1, sort_keys=True)
    print(json.dumps({k: v for k, v in out.items() if k not in ("live_api", "land_cells")}, indent=1))


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("step", choices=["index", "fetch", "assemble", "proofs"])
    p.add_argument("--january", action="store_true")
    p.add_argument("--max-seconds", type=int, default=480)
    a = p.parse_args(argv)
    window = tc.load_window(a.january)
    {"index": cmd_index, "fetch": cmd_fetch, "assemble": cmd_assemble, "proofs": cmd_proofs}[a.step](window, a)


if __name__ == "__main__":
    sys.exit(main())
