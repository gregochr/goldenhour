"""M1: forecasts of the new models at Part A's points, and of every model at Irish airports' viewpoints.

No cloud observation is compared or written here: the only use of airport reports is counting each Irish
station's hours. Steps, each resumable: stations, viewpoints, index, fetch (repeat until "remaining: 0"),
bucket, assemble, proofs.
"""
from __future__ import annotations

import argparse
import collections
import csv
import json
import os
import sys
import threading
import time
import urllib.error
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import timedelta

import numpy as np
from omfiles import OmFileReader

import common
import cone_common as cc
import cone_extract
import extract
import more_common as mc
import observe
import omio
import s3

WHOLE_WORKERS = 8  # 30 to 100 MB files, downloaded whole
RANGED_WORKERS = 8  # ECMWF 9 km, ranged reads only
RANGED_MODELS = ("ecmwf9",)  # about 600 MB a file: never downloaded whole
BLOCK = 32 * 1024
ROW_GAP = 1500  # ECMWF 9 km cells closer than this are read in one slice (same latitude line)
EI_PREFIX = "hourly/access/by-year/2026/psv/GHCNh_EI"
GROUPS = ("uk", "ie")


def cache(*parts):
    return os.path.join(mc.CACHE_MORE, *parts)


def data(*parts):
    return os.path.join(mc.DATA_MORE, *parts)


def write_json(name, value):
    with open(data(name) + ".tmp", "w") as fh:
        json.dump(value, fh, indent=1, sort_keys=True)
    os.replace(data(name) + ".tmp", data(name))


# ---------------------------------------------------------------- Irish stations


def cmd_stations(a):
    """data-more/stations_ie.csv by Part A's rule: over 1,500 hours of airport reports, to the same last day."""
    last = extract.last_day_of(common.DATA).isoformat()
    os.makedirs(cache("obs"), exist_ok=True)
    out = []
    for key, _, _ in s3.list_objects(observe.BUCKET, EI_PREFIX):
        path = cache("obs", key.rsplit("/", 1)[1])
        if not os.path.exists(path):
            s3.download(observe.BUCKET, key, path)
        station, reports = observe.airport_reports(path)
        if station:  # only the report times are used
            station["hours"] = len({(t.date(), t.hour) for t, *_ in reports if t.date().isoformat() <= last})
            station["included"] = 1 if station["hours"] > common.MIN_STATION_HOURS else 0
            out.append(station)
    fields = ["id", "name", "lat", "lon", "elevation", "hours", "included"]
    with open(data("stations_ie.csv"), "w", newline="") as fh:
        writer = csv.writer(fh, lineterminator="\n")
        writer.writerow(fields)
        writer.writerows([s[k] for k in fields] for s in sorted(out, key=lambda s: s["id"]))
    print("airport stations", len(out), "kept", sum(s["included"] for s in out), "hours counted to", last)


# ---------------------------------------------------------------- viewpoints and cells


def cmd_viewpoints(a):
    stations = common.read_stations(data("stations_ie.csv"))
    rows = []
    for day in common.days(cc.FIRST_DAY, cc.LAST_DAY):
        for s in stations:
            for event in cc.EVENTS:
                smp = cc.sample(day, event, (s["lat"], s["lon"]))
                row = [s["id"], day.isoformat(), event, common.iso(smp["when"]), common.iso(smp["hour"]), smp["az"],
                       f"{smp['az_exact']:.4f}", f"{smp['vp'][0]:.6f}", f"{smp['vp'][1]:.6f}"]
                for lat, lon in smp["points"]:
                    row += [f"{lat:.6f}", f"{lon:.6f}"]
                rows.append(row + [f"{smp['miss_km']:.3f}"])
    header = list(common.read_csv_gz(os.path.join(cc.DATA_CONE, "viewpoints.csv.gz"))[0])
    common.write_csv_gz(data("viewpoints_ie.csv.gz"), header, rows)
    print(len(rows), "Irish viewpoints")


def views_of(group):
    path = os.path.join(cc.DATA_CONE, "viewpoints.csv.gz") if group == "uk" else data("viewpoints_ie.csv.gz")
    return common.read_csv_gz(path)


def models_of(group):
    return list(mc.NEW_MODELS) if group == "uk" else list(mc.ALL_MODELS)


def view_cells(model, views):
    """Flat cell numbers [viewpoint, point] for one model."""
    points = [(float(v[f"{p}_lat"]), float(v[f"{p}_lon"])) for v in views for p in cc.POINTS]
    if model == "icon":
        os.makedirs(cc.CACHE_CONE, exist_ok=True)
        omio.native_coordinates(omio.filesystem(), cc.CACHE_CONE)
        cells = [i for _, i in cone_extract.icon_cells(points)]
    else:
        cells = [mc.flat_cell(model, *p) for p in points]
    return np.array(cells, dtype="int64").reshape(len(views), len(cc.POINTS))


def all_cells(groups):
    """{(group, model): cells}, cached."""
    out = {}
    for group in groups:
        views = views_of(group)
        for model in models_of(group):
            path = cache(f"cells_{group}_{model}.npz")
            if not os.path.exists(path):
                extract.save_npz(path, cells=view_cells(model, views))
            with np.load(path) as z:
                out[(group, model)] = z["cells"]
    return out


# ---------------------------------------------------------------- index and selection


def index_model(model, name):
    """extract.index_model for a model that is not one of the first test's five."""
    added = model not in common.MODELS
    if added:
        common.MODELS[model] = name
    try:
        return extract.index_model(model, cc.FIRST_DAY - timedelta(days=4), cc.LAST_DAY)
    finally:
        if added:
            del common.MODELS[model]


def cmd_index(a):
    for model, name in mc.ALL_MODELS.items():
        path = cache(f"runs_{model}.json")
        if not os.path.exists(path):
            extract.save_json(path, index_model(model, name))
        print(model, len(extract.load_json(path, {})), "runs", flush=True)


class Selector(extract.Selector):
    """extract.Selector over this test's models and cache."""

    def __init__(self, directory):
        self.cache = directory
        self.index = {m: extract.load_json(os.path.join(directory, f"runs_{m}.json"), {}) for m in mc.ALL_MODELS}
        self.loaded = {}


def needed_cells(selector, views, cells):
    """{(model, run): set of cells} and the (group, model) run choice of every unit."""
    models = collections.defaultdict(list)
    for group, model in cells:
        models[model].append(group)
    runs = {m: selector.runs(m) for m in models}
    units = {g: list(cone_extract.units(views[g])) for g in views}
    wanted, chosen = collections.defaultdict(set), {}
    for model, groups in models.items():
        for group in groups:
            for n, _v, hour, _look, at in units[group]:
                if (model, hour, at) not in chosen:
                    chosen[(model, hour, at)] = common.choose_run(runs[model], at, hour)
                run = chosen[(model, hour, at)]
                if run:
                    wanted[(model, run["run"])].update(int(c) for c in cells[(group, model)][n] if c != mc.OFF_GRID)
    return wanted


# ---------------------------------------------------------------- fetch


class BlockCache:
    """The two calls OmFileReader makes, answered from 32 KB blocks so that neighbouring chunks share a request."""

    def __init__(self, fs):
        self.fs, self.blocks, self.sizes, self.requests, self.bytes = fs, {}, {}, 0, 0

    def size(self, path):
        if path not in self.sizes:
            self.sizes[path] = self.fs.size(path)
        return self.sizes[path]

    def block(self, path, number):
        if (path, number) not in self.blocks:
            start = number * BLOCK
            raw = self.fs.cat_file(path, start=start, end=min(start + BLOCK, self.size(path)))
            self.requests += 1
            self.bytes += len(raw)
            self.blocks[(path, number)] = raw
        return self.blocks[(path, number)]

    def cat_file(self, path, start=None, end=None, **_):
        start = 0 if start is None else start
        end = self.size(path) if end is None else end
        first, final = start // BLOCK, (end - 1) // BLOCK
        joined = b"".join(self.block(path, k) for k in range(first, final + 1))
        return joined[start - first * BLOCK:end - first * BLOCK]


def read_cells(reader, model, cells):
    """[cell, time] for sorted flat cell numbers."""
    n = reader.shape[-1]
    out = np.full((len(cells), n), np.nan, dtype="float32")
    cells = np.asarray(cells, dtype="int64")
    if model in ("icon", "ecmwf9"):
        for first, end in mc.segments(cells.tolist(), ROW_GAP if model == "ecmwf9" else cone_extract.GAP):
            block = np.asarray(reader[0:1, first:end, :]).reshape(end - first, n)
            inside = (cells >= first) & (cells < end)
            out[inside] = block[cells[inside] - first]
        return out
    ny, nx = mc.SHAPES[model]
    if reader.shape[:2] != (ny, nx):
        raise ValueError(f"{model}: grid {reader.shape[:2]}, expected {(ny, nx)}")
    rows, cols = np.divmod(cells, nx)
    j0, j1, i0, i1 = int(rows.min()), int(rows.max()) + 1, int(cols.min()), int(cols.max()) + 1
    block = np.asarray(reader[j0:j1, i0:i1, :]).reshape(j1 - j0, i1 - i0, n)
    return block[rows - j0, cols - i0].astype("float32")


def stored(selector, model, run):
    """(cells, values, times) of a fetched run, or None."""
    entry = selector.data(model, run)
    return None if entry is None else (entry["cells"], entry["values"], entry["times"])


def lacking(selector, wanted):
    """[(model, run, cells)] still to fetch, a run's cells including those already stored."""
    out = []
    for (model, run), cells in wanted.items():
        have = stored(selector, model, run)
        got = set() if have is None else set(have[0].tolist())
        if have is None or not cells <= got:
            out.append((model, run, sorted(cells | got)))
    return out


def fetch_run(selector, fs, model, run, cells, stats):
    key = selector.index[model][run]["key"]
    local = None
    try:
        if model in RANGED_MODELS:
            blocks = BlockCache(fs)
            reader = OmFileReader.from_fsspec(blocks, "openmeteo/" + key)
        else:
            local = cache("tmp", f"{model}_{run}.om")
            s3.download("openmeteo", key, local)
            stats["bytes"] += os.path.getsize(local)
            reader = omio.open_local(local)
        times = omio.times_of(reader)
        if len(times) != reader.shape[-1]:
            raise ValueError(f"time axis {len(times)} != {reader.shape[-1]}")
        values = read_cells(reader, model, cells)
        if model in RANGED_MODELS:
            stats["bytes"] += blocks.bytes
            stats["requests"] += blocks.requests
    finally:
        if local and os.path.exists(local):
            os.remove(local)
    extract.save_npz(selector.path(model, run), cells=np.array(cells, dtype="int64"), values=values,
                     times=np.array([int((t - extract.EPOCH).total_seconds()) for t in times]))


def cmd_fetch(a):
    for name in ("pts", "tmp"):
        os.makedirs(cache(name), exist_ok=True)
    groups = a.groups
    views = {g: views_of(g) for g in groups}
    cells = all_cells(groups)
    if a.models:
        cells = {k: v for k, v in cells.items() if k[1] in a.models}
    fs = omio.filesystem()
    started = time.time()
    failed, stats, lock = {}, collections.Counter(), threading.Lock()

    def fetch(job):
        model, run, wanted = job
        if time.time() - started > a.max_seconds:
            return job, "skipped"
        local = collections.Counter()
        try:
            fetch_run(selector, fs, model, run, wanted, local)
        except Exception as err:  # reported and retried on the next run of this command
            return job, f"{type(err).__name__}: {str(err)[:150]}"
        with lock:
            stats.update(local)
        return job, "ok"

    while True:
        selector = Selector(mc.CACHE_MORE)
        todo = lacking(selector, needed_cells(selector, views, cells))
        todo = [j for j in todo if (j[0], j[1]) not in failed]
        todo.sort(key=lambda j: (j[1], j[0]))  # oldest first: the archive deletes its oldest day
        print(f"to fetch: {len(todo)}", flush=True)
        if not todo or time.time() - started > a.max_seconds:
            break
        done = 0
        with ThreadPoolExecutor(RANGED_WORKERS if a.models == list(RANGED_MODELS) else WHOLE_WORKERS) as pool:
            for future in as_completed([pool.submit(fetch, j) for j in todo]):
                job, status = future.result()
                if status == "ok":
                    done += 1
                    if done % 50 == 0:
                        print(f"  {done}/{len(todo)} at {time.time() - started:.0f}s, {stats['bytes'] / 1e9:.2f} GB, "
                              f"{stats['requests']} ranged requests", flush=True)
                elif status != "skipped":
                    failed[(job[0], job[1])] = status
                    print("FAILED", job[0], job[1], status, flush=True)
        if done == 0:
            break
    print(f"failed: {len(failed)} remaining: {len(todo)} ({time.time() - started:.0f}s, "
          f"{stats['bytes'] / 1e9:.2f} GB, {stats['requests']} ranged requests)")


# ---------------------------------------------------------------- Met Office bucket (Irish, afternoon)


def bucket_path(init, hour):
    return cache("bucket", f"{extract.stamp(init)}_{extract.stamp(hour)}.npz")


def check_bucket_field(x, y, valid, reference, init, hour):
    """Raise ValueError unless a Met Office file is the run and hour asked for, on the expected grid."""
    if valid != int((hour - extract.EPOCH).total_seconds()):
        raise ValueError(f"wrong valid time {valid} for {extract.stamp(hour)}")
    if reference != int((init - extract.EPOCH).total_seconds()):
        raise ValueError(f"wrong reference time {reference} for run {extract.stamp(init)}")
    if not (x[0] == -1158000 and y[0] == -1036000 and x[1] > x[0] and y[1] > y[0]):
        raise ValueError(f"unexpected grid origin or axis direction: x {x[0]}, {x[1]}; y {y[0]}, {y[1]}")


def cmd_bucket(a):
    os.makedirs(cache("bucket"), exist_ok=True)
    os.makedirs(os.path.join(cc.CACHE_CONE, "bucket"), exist_ok=True)  # bucket_jobs keeps its listings there
    views = views_of("ie")
    cells = all_cells(["ie"])[("ie", "ukmo")]
    wanted = np.unique(cells[cells != mc.OFF_GRID])
    found = cone_extract.bucket_jobs(Selector(mc.CACHE_MORE), views)
    jobs = sorted({(init, hour) for (_, hour), (init, _om) in found.items() if init})
    todo = [j for j in jobs if not os.path.exists(bucket_path(*j))]
    print(f"bucket files: {len(jobs)}, to fetch: {len(todo)}", flush=True)
    started = time.time()

    def fetch(job):
        init, hour = job
        if time.time() - started > a.max_seconds:
            return
        try:
            field, x, y, valid, reference = omio.fetch_bucket_field(omio.bucket_key(init, hour))
            check_bucket_field(x, y, valid, reference, init, hour)
            extract.save_npz(bucket_path(init, hour), cells=wanted, values=field.ravel()[wanted].astype("float32"))
        except Exception as err:  # reported and retried on the next run of this command
            print("FAILED", extract.stamp(init), extract.stamp(hour), type(err).__name__, str(err)[:100])

    with ThreadPoolExecutor(8) as pool:
        list(pool.map(fetch, todo))
    print("remaining:", sum(not os.path.exists(bucket_path(*j)) for j in todo))


# ---------------------------------------------------------------- assemble


def header_of(group, models):
    header = ["station", "date", "event", "look", "event_hour", "look_time"]
    for model in models:
        header += [f"{model}_{p}" for p in cc.POINTS] + [f"{model}_run"]
    return header + (["ukmo_source"] if "ukmo" in models else [])


def assemble(group, views, cells, models, selector):
    """(rows, counts) of one group's table. A missing value leaves that model's four cells blank."""
    runs = {m: selector.runs(m) for m in models}
    chosen, hourly_of, rows = {}, {}, []
    counts = {m: collections.Counter() for m in models}
    for n, v, hour, look, at in cone_extract.units(views):
        row = [v["station"], v["date"], v["event"], look, v["event_hour"], common.iso(at)]
        source = ""
        for model in models:
            if (model, hour, at) not in chosen:
                chosen[(model, hour, at)] = common.choose_run(runs[model], at, hour)
            run = chosen[(model, hour, at)]
            wanted = [int(c) for c in cells[(group, model)][n]]
            init, values, reason = None, None, "no_run"
            if run:
                have = stored(selector, model, run["run"])
                if have is None:
                    raise SystemExit(f"run not fetched: {model} {run['run']} (run fetch again)")
                init, reason = run["init"], "value_missing"
                values = mc.point_values(model, have[2], have[1], have[0], wanted, hour)
                if model == "ukmo":
                    source = "om"
            if model == "ukmo" and look == "afternoon":
                if (at, hour) not in hourly_of:
                    hourly_of[(at, hour)] = extract.bucket_newest(cc.CACHE_CONE, at, hour)
                hourly = hourly_of[(at, hour)]
                if hourly and (init is None or hourly > init):
                    path = bucket_path(hourly, hour)
                    if not os.path.exists(path):
                        raise SystemExit(f"bucket file not fetched: {extract.stamp(hourly)} {extract.stamp(hour)}")
                    with np.load(path) as z:
                        init, source, reason = hourly, "bucket", "value_missing"
                        values = mc.point_values(model, [hour], z["values"][:, None], z["cells"], wanted, hour)
            if mc.OFF_GRID in wanted:
                reason = "off_grid"
            counts[model][f"{look} needed"] += 1
            counts[model][f"{look} found" if values is not None else f"{look} {reason}"] += 1
            row += values if values is not None else [""] * len(cc.POINTS)
            row.append("" if init is None or values is None else common.iso(init))
        rows.append(row + ([source] if "ukmo" in models else []))
    return rows, counts


def off_grid_points(cells):
    return {f"{g} {m}": int((c == mc.OFF_GRID).sum()) for (g, m), c in cells.items() if (c == mc.OFF_GRID).any()}


def cmd_assemble(a):
    selector = Selector(mc.CACHE_MORE)
    stats = {}
    cells = all_cells(a.groups)
    for group in a.groups:
        models = [m for m in models_of(group) if not a.models or m in a.models]
        rows, counts = assemble(group, views_of(group), cells, models, selector)
        common.write_csv_gz(data(f"forecasts_{group}.csv.gz"), header_of(group, models), rows)
        stats[group] = {"rows": len(rows), "models": {m: dict(sorted(c.items())) for m, c in counts.items()}}
    stats["off_grid_points"] = off_grid_points(cells)
    stats["runs_indexed"] = {m: len(selector.index[m]) for m in mc.ALL_MODELS}
    write_json("extract_stats.json", stats)
    common.write_csv_gz(data("runs.csv.gz"), ["model", "run", "created_at", "modified", "available"],
                        [[m, common.iso(extract.from_stamp(r)), v["created_at"], v["modified"], v["available"]]
                         for m in mc.ALL_MODELS for r, v in sorted(selector.index[m].items())])
    print(json.dumps(stats, indent=1, sort_keys=True))


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("step", choices=["stations", "viewpoints", "index", "fetch", "bucket", "assemble", "proofs"])
    p.add_argument("--max-seconds", type=int, default=480)
    p.add_argument("--groups", nargs="+", choices=GROUPS, default=list(GROUPS))
    p.add_argument("--models", nargs="+", choices=list(mc.ALL_MODELS))
    a = p.parse_args(argv)
    os.makedirs(mc.CACHE_MORE, exist_ok=True)
    os.makedirs(mc.DATA_MORE, exist_ok=True)
    if a.step == "proofs":
        import more_proofs
        more_proofs.run()
        return
    {"stations": cmd_stations, "viewpoints": cmd_viewpoints, "index": cmd_index, "fetch": cmd_fetch,
     "bucket": cmd_bucket, "assemble": cmd_assemble}[a.step](a)


if __name__ == "__main__":
    sys.exit(main())
