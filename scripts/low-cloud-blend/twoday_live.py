"""The cell rule and the gap filling against the live Open-Meteo API, on forecasts only.

``request``  5 requests, one a model, 36 points each (180 point-models), spaced; stops on a 429. Replies are cached
             and are never asked for twice.
``compare``  each reply against the archived runs at this code's cells: data-twoday/live_proof.json.

No observation is read here. Run ``compare`` soon after ``request``: the API moves on to newer runs.
"""
from __future__ import annotations

import argparse
import json
import os
import random
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

import numpy as np
from omfiles import OmFileReader

import common
import extract
import more_extract
import omio
import s3
import twoday_cells as cells_rule
import twoday_common as tc
import twoday_curve as curve

API = "https://api.open-meteo.com/v1/forecast"
SPACING_SECONDS = 20
SEED = 20270101
SAMPLE = {"coast, cell moved": 12, "target at sea level": 10, "high ground": 7, "any": 7}


def live_dir(window):
    return window.raw("live")


def sample(window):
    """36 cone points: where the land rule moves the 10 km cell, at sea, on high ground, and any."""
    views = {(v["station"], v["date"], v["event"]): v
             for v in common.read_csv_gz(window.file("viewpoints.csv.gz"))}
    rows = common.read_csv_gz(window.file("cells.csv.gz"))
    rng = random.Random(SEED)
    moved = lambda r: r["glob_cell"] != r["glob_nearest"]  # noqa: E731
    wanted = {"coast, cell moved": lambda r: moved(r) and 0 < float(r["target_m"]) < 100,
              "target at sea level": lambda r: float(r["target_m"]) == 0,
              "high ground": lambda r: float(r["target_m"]) > 250,
              "any": lambda r: True}
    picked, stations = [], set()
    for kind, n in SAMPLE.items():
        pool = [r for r in rows if wanted[kind](r)]
        rng.shuffle(pool)
        got = 0
        for r in pool:
            if got == n:
                break
            if (kind, r["station"]) in stations:
                continue
            stations.add((kind, r["station"]))
            v = views[(r["station"], r["date"], r["event"])]
            picked.append({"kind": kind, "lat": v[f"{r['point']}_lat"], "lon": v[f"{r['point']}_lon"]})
            got += 1
    return picked


def request(window):
    os.makedirs(live_dir(window), exist_ok=True)
    picked = sample(window)
    extract.save_json(os.path.join(live_dir(window), "points.json"), picked)
    for model in tc.MODELS:
        path = os.path.join(live_dir(window), f"{model}.json")
        if os.path.exists(path):
            continue
        query = urllib.parse.urlencode({"latitude": ",".join(p["lat"] for p in picked),
                                        "longitude": ",".join(p["lon"] for p in picked),
                                        "hourly": "cloud_cover_low", "models": tc.MODEL_NAMES[model],
                                        "forecast_days": 7, "timezone": "UTC"}, safe=",")
        at = datetime.now(timezone.utc)
        try:
            with urllib.request.urlopen(f"{API}?{query}", timeout=60) as response:
                reply = json.load(response)
        except urllib.error.HTTPError as err:
            raise SystemExit(f"{model}: the API answered {err.code}; stopped")
        extract.save_json(path, {"at": common.iso(at), "reply": reply})
        print(model, len(reply), "points", common.iso(at), flush=True)
        time.sleep(SPACING_SECONDS)


def recent_runs(model: str, at: datetime):
    """Newest first: archived runs created by ``at``, back to the first reaching four days past it."""
    keys = {}
    for back in range(3):
        day = at - timedelta(days=back)
        prefix = f"data_run/{tc.MODEL_NAMES[model]}/{day:%Y/%m/%d}/"
        for key, _, _ in s3.list_objects("openmeteo", prefix):
            if key.endswith("/cloud_cover_low.om"):
                parts = key.split("/")
                keys["".join(parts[2:5]) + parts[5][:2]] = key
    return [(extract.from_stamp(stamp), keys[stamp]) for stamp in sorted(keys, reverse=True)]


def read_run(fs, model: str, key: str, cells):
    """(times, [point, time]) at each point's own cell."""
    reader = OmFileReader.from_fsspec(more_extract.BlockCache(fs), "openmeteo/" + key)
    created = datetime.fromtimestamp(int(reader.get_child_by_name("created_at").read_scalar()), tz=timezone.utc)
    times = omio.times_of(reader)
    if model == "icon":
        values = [np.asarray(reader[0, int(c[1]), :]).ravel() for c in cells]
    else:
        values = [np.asarray(reader[int(c[0]), int(c[1]), :]).ravel() for c in cells]
    return created, times, np.array(values, dtype=float)


def composite(model: str, runs, point: int, hour: datetime):
    """(value, on a step) as the API's database holds it: the newest run covering the hour, else None."""
    if model == "ecmwf":  # a three-hourly database of the newest values, read with the curve
        series = {}
        for times, values in reversed(runs):
            series.update(zip(times, values[point]))
        times = sorted(series)
        if not times[0] <= hour <= times[-1]:
            return None
        return curve.value_at(model, times, [series[t] for t in times], hour), hour in series
    for times, values in runs:
        if times[0] <= hour <= times[-1]:
            return curve.value_at(model, times, [float(x) for x in values[point]], hour), hour in times
    return None


def differences(pairs):
    d = np.array(pairs, dtype=float)
    if not len(d):
        return None
    return {"values": int(len(d)), "mean_abs": round(float(d.mean()), 3), "max": round(float(d.max()), 2),
            "within_1": round(float((d <= 1.0 + 1e-6).mean()), 5)}


def compare(window):
    fs = omio.filesystem()
    picked = extract.load_json(os.path.join(live_dir(window), "points.json"), [])
    points = [(float(p["lat"]), float(p["lon"])) for p in picked]
    targets = cells_rule.target_elevations(points, window.raw("dem"))
    out = {"points": {k: sum(p["kind"] == k for p in picked) for k in SAMPLE},
           "combinations_requested": len(points) * len(tc.MODELS), "models": {}}
    for model in tc.MODELS:
        saved = extract.load_json(os.path.join(live_dir(window), f"{model}.json"), None)
        at, reply = common.parse_iso(saved["at"]), saved["reply"]
        grid = cells_rule.icon_grid(window) if model == "icon" else cells_rule.GRIDS[model]
        field = None if model == "icon" else cells_rule.surface(model, window.raw("static"))
        chosen = cells_rule.choose(model, window, points, targets, grid, field)
        exact, moved, moved_exact, elevation = 0, 0, 0, 0
        for reply_point, (cell, nearest), target in zip(reply, chosen, targets):
            if model == "icon":
                lats, lons = omio.native_coordinates(fs, window.cache)
                lat, lon = lats[cell[1]], lons[cell[1]]
            else:
                lat, lon = grid.coordinates(cell[1], cell[0])
            same = abs(reply_point["latitude"] - lat) < 1e-3 and abs(reply_point["longitude"] - lon) < 1e-3
            exact += same
            moved += cell != nearest
            moved_exact += same and cell != nearest
            elevation += abs(reply_point["elevation"] - float(target)) < 0.51
        runs, used = [], []
        for init, key in recent_runs(model, at):
            created, times, values = read_run(fs, model, key, [c for c, _ in chosen])
            if created > at:
                continue
            runs.append((times, values))
            used.append({"run": extract.stamp(init), "created_at": common.iso(created)})
            if times[-1] >= at + timedelta(days=4) or (model == "ukmo" and len(runs) >= 3):
                break
        # the 2 km database also holds hourly runs (13 hours) that the archive of runs does not
        first = at + timedelta(hours=14 if model == "ukmo" else 1)
        last = at + timedelta(hours=138)
        found = {"on a step": [], "between steps": [], "between steps, straight line": [],
                 "between steps, the cubic instead": []}
        for i, reply_point in enumerate(reply):
            for text, api in zip(reply_point["hourly"]["time"], reply_point["hourly"]["cloud_cover_low"]):
                hour = common.parse_iso(text + ":00Z")
                if api is None or not first <= hour <= last:
                    continue
                got = composite(model, runs, i, hour)
                if got is None or got[0] is None:
                    continue
                found["on a step" if got[1] else "between steps"].append(abs(api - got[0]))
                if model == "icon" and not got[1]:
                    times, values = next(r for r in runs if r[0][0] <= hour <= r[0][-1])
                    offsets = [int((t - times[0]) / curve.HOUR) for t in times]
                    cubic = curve.filled_hourly(offsets, values[i])[int((hour - times[0]) / curve.HOUR)]
                    found["between steps, the cubic instead"].append(abs(api - cubic))
                if model == "glob" and not got[1]:
                    times, values = next(r for r in runs if r[0][0] <= hour <= r[0][-1])
                    found["between steps, straight line"].append(abs(api - common.value_at(times, values[i], hour)))
        out["models"][model] = {
            "requested_at": saved["at"], "cells_equal": f"{exact}/{len(points)}",
            "points_whose_cell_moved_from_nearest": int(moved),
            "of_those_equal": int(moved_exact), "elevation_equal": f"{elevation}/{len(points)}",
            "runs_newest_first": used, **{k: differences(v) for k, v in found.items()}}
        print(model, json.dumps(out["models"][model]), flush=True)
    with open(window.file("live_proof.json"), "w") as fh:
        json.dump(out, fh, indent=1, sort_keys=True)


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("step", choices=["request", "compare"])
    a = p.parse_args(argv)
    window = tc.load_window()
    {"request": request, "compare": compare}[a.step](window)


if __name__ == "__main__":
    sys.exit(main())
