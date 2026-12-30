"""A1: the four models at the made-up viewpoints' points. No observation is read here.

Steps, each resumable: viewpoints, fetch (repeat until "remaining: 0"), bucket, assemble, proofs.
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
from datetime import timedelta

import numpy as np

import common
import cone_common as cc
import extract
import grids
import omio
import s3

WORKERS = 16
ICON_BOX = (45.0, 66.0, -20.0, 12.0)  # lat, lat, lon, lon around every point
GAP = 64  # icon cells closer than this are read in one slice


def cache_path(*parts):
    return os.path.join(cc.CACHE_CONE, *parts)


def all_samples():
    """(station, day, event, sample) for every station, day and event, oldest day first."""
    stations = cc.stations()
    for day in common.days(cc.FIRST_DAY, cc.LAST_DAY):
        for s in stations:
            for event in cc.EVENTS:
                yield s, day, event, cc.sample(day, event, (s["lat"], s["lon"]))


# ---------------------------------------------------------------- viewpoints and cells


def icon_cells(points):
    lats, lons = omio.native_coordinates(None, cc.CACHE_CONE)
    keep = np.flatnonzero((lats > ICON_BOX[0]) & (lats < ICON_BOX[1]) & (lons > ICON_BOX[2]) & (lons < ICON_BOX[3]))

    def xyz(lat, lon):
        p, q = np.radians(np.asarray(lat, "float64")), np.radians(np.asarray(lon, "float64"))  # not float32
        return np.stack([np.cos(p) * np.cos(q), np.cos(p) * np.sin(q), np.sin(p)], axis=-1)

    grid = xyz(lats[keep], lons[keep])
    pts = xyz(np.array([p[0] for p in points]), np.array([p[1] for p in points]))
    out = np.concatenate([np.argmax(pts[i:i + 200] @ grid.T, axis=1) for i in range(0, len(pts), 200)])
    return [(0, int(i)) for i in keep[out]]


def cells_of(model, points):
    if model == "icon":
        return icon_cells(points)
    if model == "ukmo":
        return [grids.ukmo_nearest(*p) for p in points]
    return [grids.regular_nearest(model, *p) for p in points]


def cmd_viewpoints(a):
    rows, points, misses = [], [], []
    for s, day, event, smp in all_samples():
        row = [s["id"], day.isoformat(), event, common.iso(smp["when"]), common.iso(smp["hour"]), smp["az"],
               f"{smp['az_exact']:.4f}", f"{smp['vp'][0]:.6f}", f"{smp['vp'][1]:.6f}"]
        for lat, lon in smp["points"]:
            row += [f"{lat:.6f}", f"{lon:.6f}"]
        rows.append(row + [f"{smp['miss_km']:.3f}"])
        points += smp["points"]
        misses.append(smp["miss_km"])
    os.makedirs(cc.DATA_CONE, exist_ok=True)
    header = ["station", "date", "event", "event_time", "event_hour", "az", "az_exact", "vp_lat", "vp_lon"]
    header += [f"{p}_{x}" for p in cc.POINTS for x in ("lat", "lon")]
    common.write_csv_gz(os.path.join(cc.DATA_CONE, "viewpoints.csv.gz"), header + ["miss_km"], rows)
    for model in cc.MODELS:
        each = cells_of(model, points)
        cells = sorted(set(each))
        where = {c: i for i, c in enumerate(cells)}
        np.savez_compressed(cache_path(f"cells_{model}.npz"), cells=np.array(cells),
                            point=np.array([where[c] for c in each]).reshape(len(rows), len(cc.POINTS)))
        print(model, "cells", len(cells))
    print(len(rows), "viewpoints, middle point to station km: max", round(max(misses), 3),
          "median", round(float(np.median(misses)), 3))


def load_viewpoints():
    return common.read_csv_gz(os.path.join(cc.DATA_CONE, "viewpoints.csv.gz"))


def load_cells(model):
    with np.load(cache_path(f"cells_{model}.npz")) as z:
        return z["cells"], z["point"]


def units(views):
    """(viewpoint row, row, event hour, look, look time)."""
    for n, v in enumerate(views):
        when, hour = common.parse_iso(v["event_time"]), common.parse_iso(v["event_hour"])
        day = common.parse_iso(v["date"] + "T00:00:00Z").date()
        for look, at in common.looks(day, v["event"], when):
            yield n, v, hour, look, at


def needed_runs(selector, views):
    runs = {m: selector.runs(m) for m in cc.MODELS}
    wanted, seen = set(), set()
    for _n, _v, hour, _look, at in units(views):
        if (hour, at) in seen:
            continue
        seen.add((hour, at))
        for m in cc.MODELS:
            run = common.choose_run(runs[m], at, hour)
            if run:
                wanted.add((m, run["run"]))
    return wanted


# ---------------------------------------------------------------- fetch


def segments(indexes):
    """[(first, end)] slices covering the sorted indexes, merging gaps under GAP."""
    out = [[indexes[0], indexes[0] + 1]]
    for i in indexes[1:]:
        if i - out[-1][1] < GAP:
            out[-1][1] = i + 1
        else:
            out.append([i, i + 1])
    return out


def read_cells(reader, model, cells):
    """Values [cell, time] for sorted unique (row, column) cells."""
    n = reader.shape[-1]
    out = np.full((len(cells), n), np.nan, dtype="float32")
    rows, cols = cells[:, 0], cells[:, 1]
    if model == "icon":
        for first, end in segments([int(c) for c in cols]):
            block = np.asarray(reader[0:1, first:end, :]).reshape(end - first, n)
            inside = (cols >= first) & (cols < end)
            out[inside] = block[cols[inside] - first]
        return out
    j0, i0 = int(rows.min()), int(cols.min())
    block = np.asarray(reader[j0:int(rows.max()) + 1, i0:int(cols.max()) + 1, :])
    block = block.reshape(int(rows.max()) + 1 - j0, int(cols.max()) + 1 - i0, n)
    return block[rows - j0, cols - i0].astype("float32")


def cmd_fetch(a):
    for name in ("pts", "tmp"):
        os.makedirs(cache_path(name), exist_ok=True)
    views = load_viewpoints()
    cells = {m: load_cells(m)[0] for m in cc.MODELS}
    started = time.time()
    failed = {}

    def fetch(job):
        model, run = job
        if time.time() - started > a.max_seconds:
            return job, "skipped"
        local = cache_path("tmp", f"{model}_{run}.om")
        try:
            s3.download("openmeteo", selector.index[model][run]["key"], local)
            reader = omio.open_local(local)
            times = omio.times_of(reader)
            if len(times) != reader.shape[-1]:
                return job, f"time axis {len(times)} != {reader.shape[-1]}"
            values = read_cells(reader, model, cells[model])
        except Exception as err:  # reported and retried on the next run of this command
            return job, f"{type(err).__name__}: {str(err)[:150]}"
        finally:
            if os.path.exists(local):
                os.remove(local)
        extract.save_npz(selector.path(model, run), values=values,
                         times=np.array([int((t - extract.EPOCH).total_seconds()) for t in times]))
        return job, "ok"

    while True:
        selector = extract.Selector(cc.CACHE_CONE)
        todo = [j for j in needed_runs(selector, views)
                if j not in failed and not os.path.exists(selector.path(*j))]
        todo.sort(key=lambda j: (j[1], j[0]))  # oldest first: the archive deletes its oldest day
        print(f"to fetch: {len(todo)}", flush=True)
        if not todo or time.time() - started > a.max_seconds:
            break
        done = 0
        with ThreadPoolExecutor(WORKERS) as pool:
            for future in as_completed([pool.submit(fetch, j) for j in todo]):
                job, status = future.result()
                if status == "ok":
                    done += 1
                    if done % 100 == 0:
                        print(f"  {done}/{len(todo)} at {time.time() - started:.0f}s", flush=True)
                elif status != "skipped":
                    failed[job] = status
                    print("FAILED", job, status, flush=True)
        if done == 0:
            break
    print("failed:", len(failed), "remaining:", len(todo))


# ---------------------------------------------------------------- Met Office bucket (afternoon)


def bucket_jobs(selector, views):
    """{(look time, hour): (hourly run to use or None, Open-Meteo run stamp or None)}."""
    runs = selector.runs("ukmo")
    pairs = sorted({(at, hour) for _n, _v, hour, look, at in units(views) if look == "afternoon"})
    inits = set()
    for at, _hour in pairs:
        newest = (at - common.LOOK_MARGIN - common.HOURLY_LAG).replace(minute=0, second=0, microsecond=0)
        inits.update(newest - timedelta(hours=b) for b in range(4))
    with ThreadPoolExecutor(WORKERS) as pool:
        list(pool.map(lambda i: extract.bucket_listing(cc.CACHE_CONE, i), sorted(inits)))
    out = {}
    for at, hour in pairs:
        om = common.choose_run(runs, at, hour)
        hourly = extract.bucket_newest(cc.CACHE_CONE, at, hour)
        if hourly and om and hourly <= om["init"]:
            hourly = None  # the archived run is as new: it is used, as in the first test
        out[(at, hour)] = (hourly, om["run"] if om else None)
    return out


def cell_values(field, cells):
    return field[cells[:, 0], cells[:, 1]].astype("float32")


def fetch_bucket(job, cells):
    init, hour = job
    path = extract.bucket_path(cc.CACHE_CONE, init, hour)
    if os.path.exists(path):
        return
    field, x, y, valid, reference = omio.fetch_bucket_field(omio.bucket_key(init, hour))
    assert valid == int((hour - extract.EPOCH).total_seconds())
    assert reference == int((init - extract.EPOCH).total_seconds())
    assert x[0] == -1158000 and y[0] == -1036000 and x[1] > x[0] and y[1] > y[0]
    extract.save_npz(path, values=cell_values(field, cells))


def cmd_bucket(a):
    os.makedirs(cache_path("bucket"), exist_ok=True)
    views = load_viewpoints()
    cells = load_cells("ukmo")[0]
    selector = extract.Selector(cc.CACHE_CONE)
    found = bucket_jobs(selector, views)
    jobs = {(init, hour) for (_, hour), (init, _om) in found.items() if init}
    # the same run from both sources, for the agreement check
    check = sorted({(extract.from_stamp(om), hour) for (_, hour), (_i, om) in found.items() if om})[::4]
    todo = sorted(j for j in jobs | set(check) if not os.path.exists(extract.bucket_path(cc.CACHE_CONE, *j)))
    print(f"bucket files: {len(jobs)} used, {len(check)} for agreement, to fetch: {len(todo)}", flush=True)
    started = time.time()

    def fetch(job):
        if time.time() - started > a.max_seconds:
            return
        try:
            fetch_bucket(job, cells)
        except urllib.error.HTTPError as err:
            print("missing", extract.stamp(job[0]), extract.stamp(job[1]), err.code)

    with ThreadPoolExecutor(8) as pool:
        list(pool.map(fetch, todo))
    print("remaining:", sum(not os.path.exists(extract.bucket_path(cc.CACHE_CONE, *j)) for j in todo))


# ---------------------------------------------------------------- assemble


def agreement(selector):
    """Met Office bucket against Open-Meteo at the same cells, run and valid time."""
    diffs, files = [], 0
    for name in sorted(os.listdir(cache_path("bucket"))):
        if not name.endswith(".npz"):
            continue
        run, valid = name[:-4].split("_")
        data = selector.data("ukmo", run) if run in selector.index["ukmo"] else None
        if data is None or extract.from_stamp(valid) not in data["times"]:
            continue
        with np.load(cache_path("bucket", name)) as z:
            diff = np.abs(data["values"][:, data["times"].index(extract.from_stamp(valid))] - z["values"])
        diffs.append(diff[~np.isnan(diff)])
        files += 1
    d = np.concatenate(diffs)
    return {"files": files, "pairs": int(d.size), "mean_abs": round(float(d.mean()), 4),
            "within_1_point": round(float((d <= 1.0).mean()), 6), "max": round(float(d.max()), 3)}


def cmd_assemble(a):
    views = load_viewpoints()
    selector = extract.Selector(cc.CACHE_CONE)
    runs = {m: selector.runs(m) for m in cc.MODELS}
    cells = {m: load_cells(m)[1] for m in cc.MODELS}
    chosen, hourly_of, rows = {}, {}, []
    drops, sources = collections.Counter(), collections.Counter()
    for n, v, hour, look, at in units(views):
        row = [v["station"], v["date"], v["event"], look, v["event_hour"], common.iso(at)]
        reasons, source = [], ""
        for model in cc.MODELS:
            key = (model, hour, at)
            if key not in chosen:
                chosen[key] = common.choose_run(runs[model], at, hour)
            run = chosen[key]
            init, values = None, None
            if run:
                data = selector.data(model, run["run"])
                if data is None:
                    raise SystemExit(f"run not fetched: {model} {run['run']} (run fetch again)")
                init = run["init"]
                values = [common.value_at(data["times"], data["values"][c], hour) for c in cells[model][n]]
                if model == "ukmo":
                    source = "om"
            if model == "ukmo" and look == "afternoon":
                if (at, hour) not in hourly_of:
                    hourly_of[(at, hour)] = extract.bucket_newest(cc.CACHE_CONE, at, hour)
                hourly = hourly_of[(at, hour)]
                if hourly and (init is None or hourly > init):
                    path = extract.bucket_path(cc.CACHE_CONE, hourly, hour)
                    if not os.path.exists(path):
                        raise SystemExit(f"bucket file not fetched: {extract.stamp(hourly)} {extract.stamp(hour)}")
                    with np.load(path) as z:
                        init, values, source = hourly, [float(z["values"][c]) for c in cells[model][n]], "bucket"
            if values is None:
                reasons.append(f"{model}: no run available")
                row += [""] * len(cc.POINTS)
            elif any(x is None or np.isnan(x) for x in values):
                reasons.append(f"{model}: value missing in run")
                row += [""] * len(cc.POINTS)
            else:
                row += [int(x) for x in cc.round_half_up(values)]
            row.append("" if init is None else common.iso(init))
        rows.append(row + [source])
        sources[f"{look} ukmo {source or 'none'}"] += 1
        drops["; ".join(reasons) or "complete"] += 1
    header = ["station", "date", "event", "look", "event_hour", "look_time"]
    for model in cc.MODELS:
        header += [f"{model}_{p}" for p in cc.POINTS] + [f"{model}_run"]
    common.write_csv_gz(os.path.join(cc.DATA_CONE, "forecasts.csv.gz"), header + ["ukmo_source"], rows)
    stats = {"rows": len(rows), "drops": dict(sorted(drops.items())), "ukmo_source": dict(sorted(sources.items())),
             "bucket_vs_openmeteo": agreement(selector),
             "miss_km_max": max(float(v["miss_km"]) for v in views)}
    write_json("extract_stats.json", stats)
    print(json.dumps(stats, indent=1))


def write_json(name, value):
    with open(os.path.join(cc.DATA_CONE, name), "w") as fh:
        json.dump(value, fh, indent=1, sort_keys=True)


# ---------------------------------------------------------------- proofs (separate code on purpose)


def brute_cell(model, lat, lon, coords):
    """Nearest cell by searching every cell of the grid (great circle; plane distance for the Met Office)."""
    if model == "ukmo":
        x, y = grids.laea(lat, lon)
        xs = grids.UKMO_X0 + grids.UKMO_D * np.arange(grids.UKMO_NX)
        ys = grids.UKMO_Y0 + grids.UKMO_D * np.arange(grids.UKMO_NY)
        d = (xs[None, :] - x) ** 2 + (ys[:, None] - y) ** 2
        return tuple(int(i) for i in np.unravel_index(np.argmin(d), d.shape))
    if model == "icon":
        lats, lons = (np.asarray(c, "float64") for c in coords)
    else:
        lat0, lon0, dlat, dlon, ny, nx = grids.REGULAR[model]
        lats, lons = np.broadcast_arrays((lat0 + dlat * np.arange(ny))[:, None], (lon0 + dlon * np.arange(nx))[None, :])
    p, q = np.radians(lats), math.radians(lat)
    h = np.sin((p - q) / 2) ** 2 + np.cos(p) * math.cos(q) * np.sin(np.radians(lons - lon) / 2) ** 2
    best = np.unravel_index(np.argmin(h), h.shape)
    return (0, int(best[0])) if model == "icon" else tuple(int(i) for i in best)


def direct_value(fs, model, key, cell, hour):
    """One cell's value at ``hour``, by ranged reads straight from the bucket."""
    reader = omio.open_om(fs, key)
    times = omio.times_of(reader)
    series = np.asarray(reader[cell[0], cell[1], :], dtype=float).ravel()
    stamps = np.array([t.timestamp() for t in times])
    return float(np.interp(hour.timestamp(), stamps, series))


def cmd_proofs(a):
    views = {(v["station"], v["date"], v["event"]): v for v in load_viewpoints()}
    rows = common.read_csv_gz(os.path.join(cc.DATA_CONE, "forecasts.csv.gz"))
    full = [r for r in rows if all(r[f"{m}_{p}"] != "" for m in cc.MODELS for p in cc.POINTS)]
    rng = random.Random(20261230)
    fs = omio.filesystem()
    coords = omio.native_coordinates(fs, cc.CACHE_CONE)
    index = {m: extract.load_json(cache_path(f"runs_{m}.json"), {}) for m in cc.MODELS}
    values, checked, agree = [], collections.Counter(), collections.Counter()
    # five random units (those still in the bucket), every model and point
    for r in rng.sample(full, len(full)):
        if len({(v["station"], v["date"], v["event"], v["look"]) for v in values}) >= 5:
            break
        v = views[(r["station"], r["date"], r["event"])]
        hour = common.parse_iso(r["event_hour"])
        got = []
        try:
            for model in cc.MODELS:
                init = common.parse_iso(r[f"{model}_run"])
                for p in cc.POINTS:
                    cell = brute_cell(model, float(v[f"{p}_lat"]), float(v[f"{p}_lon"]), coords)
                    if model == "ukmo" and r["ukmo_source"] == "bucket":
                        x = float(omio.fetch_bucket_field(omio.bucket_key(init, hour))[0][cell])
                    else:
                        x = direct_value(fs, model, index[model][extract.stamp(init)]["key"], cell, hour)
                    got.append({"station": r["station"], "date": r["date"], "event": r["event"], "look": r["look"],
                                "model": model, "point": p, "table": int(r[f"{model}_{p}"]),
                                "bucket": int(math.floor(x + 0.5 + 1e-6))})
        except (FileNotFoundError, OSError, urllib.error.HTTPError) as err:
            print("skipped (gone from the bucket):", r["station"], r["date"], type(err).__name__)
            continue
        values += got
    for r in rng.sample(list(views.values()), 40):
        lat_lon = [(float(r[f"{p}_lat"]), float(r[f"{p}_lon"])) for p in cc.POINTS[:3]]
        for model in cc.MODELS:
            for lat, lon in lat_lon:
                checked[model] += 1
                agree[model] += int(brute_cell(model, lat, lon, coords) == tuple(cells_of(model, [(lat, lon)])[0]))
    out = {"values_checked": len(values), "values_equal": sum(v["table"] == v["bucket"] for v in values),
           "mismatches": [v for v in values if v["table"] != v["bucket"]],
           "units": sorted({f"{v['station']} {v['date']} {v['event']} {v['look']}" for v in values}),
           "nearest_cell_brute_force": {m: f"{agree[m]}/{checked[m]}" for m in cc.MODELS}}
    write_json("proofs.json", out)
    print(json.dumps(out, indent=1))


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("step", choices=["viewpoints", "fetch", "bucket", "assemble", "proofs"])
    p.add_argument("--max-seconds", type=int, default=480)
    a = p.parse_args(argv)
    os.makedirs(cc.CACHE_CONE, exist_ok=True)
    if a.step in ("viewpoints", "fetch"):
        for model in cc.MODELS:
            path = cache_path(f"runs_{model}.json")
            if not os.path.exists(path):
                extract.save_json(path, extract.index_model(model, cc.FIRST_DAY - timedelta(days=4), cc.LAST_DAY))
    {"viewpoints": cmd_viewpoints, "fetch": cmd_fetch, "bucket": cmd_bucket,
     "assemble": cmd_assemble, "proofs": cmd_proofs}[a.step](a)


if __name__ == "__main__":
    sys.exit(main())
