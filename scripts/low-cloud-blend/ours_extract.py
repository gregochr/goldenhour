"""Part B of low-cloud-blend-at-our-places-plan.md: the four models at our own places' horizon points.

Each stored run is replayed at its own timestamp. Private inputs and downloads stay in cache/ours/ (ignored
by git). Steps, each resumable: prepare, index, fetch (repeat until "remaining: 0"), bucket, assemble, obs.
No airport report and no reader rating is read by the forecast steps.
"""
from __future__ import annotations

import argparse
import collections
import http.client
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime, timedelta, timezone

import numpy as np

import common
import cone_common as cc
import cone_extract as ce
import extract
import observe
import omio
import s3

CACHE = os.path.join(common.CACHE, "ours")  # private, not in git
INPUT = "forecasts.csv.gz"
LAST_TARGET = date(2026, 12, 30)
MARGINS = [15, 45, 75]  # minutes between a run becoming available and the stored run using it
STATION_KM = 25.0
ICON_BOX = (51.0, 60.0, -9.0, 7.0)  # around every one of our points
WORKERS = 8
MODELS = cc.MODELS


def path(*parts):
    return os.path.join(CACHE, *parts)


def floor5(t: datetime) -> datetime:
    return t.replace(minute=t.minute - t.minute % 5, second=0, microsecond=0)


def band(hour: int) -> str:
    """The look a stored run belongs to, by its UTC hour (runs sit at 01-05, 12-14 and 20-21)."""
    if hour < 11:
        return "overnight"
    return "afternoon" if hour < 18 else "evening"


def percent(text: str):
    return None if text == "" else int(text)


# ---------------------------------------------------------------- the stored runs


def load_rows(now: datetime):
    """Stored runs whose event is past and whose target date is in range, in file order."""
    out = []
    for r in common.read_csv_gz(path(INPUT)):
        when = common.parse_iso(r["solar_event_time"])
        day = date.fromisoformat(r["target_date"])
        if when >= now or day > LAST_TARGET:
            continue
        event = r["target_type"].lower()
        run_at = common.parse_iso(r["forecast_run_at"])
        out.append({"location": r["location_id"], "name": r["loc_name"], "region": r["region_name"],
                    "lat": float(r["lat"]), "lon": float(r["lon"]), "az": int(r["azimuth_deg"]),
                    "date": r["target_date"], "event": event, "run_at": run_at, "floor": floor5(run_at),
                    "hour": cc.event_hour(when, event), "lead": r["days_ahead"], "band": band(run_at.hour),
                    "near": percent(r["solar_low_cloud"]), "far": percent(r["far_solar_low_cloud"]),
                    "reason": r["triage_reason"], "rating": percent(r["rating"])})
    return out


def rows_now():
    return load_rows(datetime.now(timezone.utc))


def slot_key(row):
    return row["location"], row["date"], row["event"]


def last_runs(rows):
    """{slot: index of its last stored run} (every row is a run before the event)."""
    out = {}
    for i, r in enumerate(rows):
        key = slot_key(r)
        if key not in out or r["run_at"] > rows[out[key]]["run_at"]:
            out[key] = i
    return out


def horizon(row):
    """Production's three cone points and the far point, from the place's own exact coordinates."""
    g = cc.geometry
    return g.cone_points(row["lat"], row["lon"], row["az"]) + [g.far_point(row["lat"], row["lon"], row["az"])]


def slot_points(rows):
    """(slot number of every row, points [slot, 4, (lat, lon)])."""
    index, points, numbers = {}, [], []
    for r in rows:
        key = (r["lat"], r["lon"], r["az"])
        if key not in index:
            index[key] = len(points)
            points.append(horizon(r))
        numbers.append(index[key])
    return np.array(numbers), np.array(points)


def cmd_prepare(_a):
    rows = rows_now()
    numbers, points = slot_points(rows)
    ce.ICON_BOX = ICON_BOX
    flat = [(float(p[0]), float(p[1])) for p in points.reshape(-1, 2)]
    for model in MODELS:
        each = ce.cells_of(model, flat)
        cells = sorted(set(each))
        where = {c: i for i, c in enumerate(cells)}
        np.savez_compressed(path(f"cells_{model}.npz"), cells=np.array(cells),
                            point=np.array([where[c] for c in each]).reshape(len(points), 4))
        print(model, "cells", len(cells), flush=True)
    print(len(rows), "stored runs,", len(last_runs(rows)), "slots,", len(points), "geometries")


def load_cells(model):
    with np.load(path(f"cells_{model}.npz")) as z:
        return z["cells"], z["point"]


def cmd_index(_a):
    """Extend the copied run lists to 30 December."""
    for model in MODELS:
        old = extract.load_json(path(f"runs_{model}.json"), {})
        newest = max((extract.from_stamp(r).date() for r in old), default=common.FIRST_DAY - timedelta(days=4))
        old.update(extract.index_model(model, min(newest, LAST_TARGET), LAST_TARGET))
        extract.save_json(path(f"runs_{model}.json"), old)
        print(model, len(old), "runs", min(old), "to", max(old), flush=True)


# ---------------------------------------------------------------- run choice


def run_path(model, run):
    return path("pts", f"{model}_{run}.npz")


def load_runs(model, index, times):
    """Run records for common.choose_run; ``times`` caches each fetched run's time axis."""
    out = []
    for run, meta in index.items():
        if (model, run) not in times and os.path.exists(run_path(model, run)):
            with np.load(run_path(model, run)) as z:
                times[(model, run)] = [extract.EPOCH + timedelta(seconds=int(t)) for t in z["times"]]
        out.append({"run": run, "init": extract.from_stamp(run), "available": common.parse_iso(meta["available"]),
                    "times": times.get((model, run))})
    return out


def look_of(floor: datetime, margin: int) -> datetime:
    """The look time that makes choose_run's cutoff (look - 15 min) equal floor - margin."""
    return floor - timedelta(minutes=margin) + common.LOOK_MARGIN


def pairs_of(rows):
    return sorted({(r["floor"], r["hour"]) for r in rows})


def choose_all(runs, pairs):
    """{(margin, floor, hour): run record or None} for one model."""
    ordered = sorted(runs, key=lambda r: r["init"], reverse=True)
    out = {}
    for floor, hour in pairs:
        for margin in MARGINS:
            look = look_of(floor, margin)
            out[(margin, floor, hour)] = next((r for r in ordered if common.usable(r, look, hour)), None)
    return out


def newer_hourly(hourly, om):
    """The bucket run to use instead of the archived one, or None."""
    return hourly if hourly and (om is None or hourly > om["init"]) else None


def listing(init):
    """extract.bucket_listing, retried: s3.get does not retry a transfer cut off part way."""
    for attempt in range(4):
        try:
            return extract.bucket_listing(CACHE, init)
        except (http.client.HTTPException, OSError):
            if attempt == 3:
                raise
            time.sleep(2 ** attempt)


def hourly_choices(pairs, chosen):
    """{(margin, floor, hour): hourly Met Office run that beats the archived run, or None}."""
    inits = set()
    for floor, _hour in pairs:
        for margin in MARGINS:
            newest = (floor - timedelta(minutes=margin) - common.HOURLY_LAG).replace(minute=0)
            inits.update(newest - timedelta(hours=b) for b in range(12))
    os.makedirs(path("bucket"), exist_ok=True)
    with ThreadPoolExecutor(16) as pool:
        list(pool.map(listing, sorted(inits)))
    listings = {i: set(listing(i)) for i in inits}
    out = {}
    for (margin, floor, hour), om in chosen.items():
        newest = (floor - timedelta(minutes=margin) - common.HOURLY_LAG).replace(minute=0)
        found = next((c for c in (newest - timedelta(hours=b) for b in range(12))
                      if omio.bucket_key(c, hour) in listings[c]), None)
        out[(margin, floor, hour)] = newer_hourly(found, om)
    return out


# ---------------------------------------------------------------- fetch


def fetch_run(job, index, cells):
    model, run = job
    local = path("tmp", f"{model}_{run}.om")
    try:
        s3.download("openmeteo", index[model][run]["key"], local)
        reader = omio.open_local(local)
        times = omio.times_of(reader)
        if len(times) != reader.shape[-1]:
            return job, f"time axis {len(times)} != {reader.shape[-1]}"
        values = ce.read_cells(reader, model, cells[model])
    except Exception as err:  # reported, and retried on the next run of this command
        return job, f"{type(err).__name__}: {str(err)[:150]}"
    finally:
        if os.path.exists(local):
            os.remove(local)
    extract.save_npz(run_path(model, run), values=values,
                     times=np.array([int((t - extract.EPOCH).total_seconds()) for t in times]))
    return job, "ok"


def cmd_fetch(a):
    for name in ("pts", "tmp"):
        os.makedirs(path(name), exist_ok=True)
    pairs = pairs_of(rows_now())
    index = {m: extract.load_json(path(f"runs_{m}.json"), {}) for m in MODELS}
    cells = {m: load_cells(m)[0] for m in MODELS}
    started, failed, times = time.time(), {}, {}
    while True:
        todo = set()
        for model in MODELS:
            chosen = choose_all(load_runs(model, index[model], times), pairs)
            todo.update((model, r["run"]) for r in chosen.values() if r)
        todo = sorted((j for j in todo if j not in failed and not os.path.exists(run_path(*j))),
                      key=lambda j: (j[1], j[0]))  # oldest first: the archive deletes its oldest day
        print(f"to fetch: {len(todo)}", flush=True)
        if not todo or time.time() - started > a.max_seconds:
            break
        batch = todo[:120]
        with ThreadPoolExecutor(WORKERS) as pool:
            for future in as_completed([pool.submit(fetch_run, j, index, cells) for j in batch]):
                job, status = future.result()
                if status != "ok":
                    failed[job] = status
                    print("FAILED", job, status, flush=True)
    print("failed:", len(failed), "remaining:", len(todo))


def bucket_file(job):
    return extract.bucket_path(CACHE, *job)


def fetch_bucket(job, cells):
    init, hour = job
    field, x, y, valid, reference = omio.fetch_bucket_field(omio.bucket_key(init, hour))
    assert valid == int((hour - extract.EPOCH).total_seconds())
    assert reference == int((init - extract.EPOCH).total_seconds())
    assert x[0] == -1158000 and y[0] == -1036000 and x[1] > x[0] and y[1] > y[0]
    extract.save_npz(bucket_file(job), values=ce.cell_values(field, cells))


def selection(rows):
    """(archived-run choices per model, hourly choices for the Met Office). Unfetched runs are kept."""
    pairs = pairs_of(rows)
    times = {}
    chosen = {m: choose_all(load_runs(m, extract.load_json(path(f"runs_{m}.json"), {}), times), pairs)
              for m in MODELS}
    return chosen, hourly_choices(pairs, chosen["ukmo"])


def cmd_bucket(a):
    _chosen, hourly = selection(rows_now())
    jobs = {(init, hour) for (_m, _f, hour), init in hourly.items() if init}
    todo = sorted(j for j in jobs if not os.path.exists(bucket_file(j)))
    print(f"bucket files: {len(jobs)} used, to fetch: {len(todo)}", flush=True)
    cells = load_cells("ukmo")[0]
    started = time.time()

    def fetch(job):
        if time.time() - started > a.max_seconds:
            return
        try:
            fetch_bucket(job, cells)
        except (http.client.HTTPException, OSError) as err:
            print("FAILED", extract.stamp(job[0]), extract.stamp(job[1]), str(err)[:100])

    with ThreadPoolExecutor(WORKERS) as pool:
        list(pool.map(fetch, todo))
    print("remaining:", sum(not os.path.exists(bucket_file(j)) for j in todo))


# ---------------------------------------------------------------- assemble


def time_weights(times, hour):
    """(first step, second step, weight) giving common.value_at's number, or None outside the run."""
    if not times or hour < times[0] or hour > times[-1]:
        return None
    k = next(i for i, t in enumerate(times) if t >= hour)
    if times[k] == hour:
        return k, k, 0.0
    return k - 1, k, (hour - times[k - 1]) / (times[k] - times[k - 1])


def at_hour(values, times, hour, cells):
    """Values [n, 4] at ``hour`` for cell numbers [n, 4]; NaN where the run does not reach."""
    w = time_weights(times, hour)
    if w is None:
        return np.full(cells.shape, np.nan)
    a, b, frac = w
    return values[cells, a].astype(float) * (1 - frac) + values[cells, b].astype(float) * frac


def groups(keys):
    """{key: array of positions} for a list of keys."""
    out = collections.defaultdict(list)
    for i, k in enumerate(keys):
        out[k].append(i)
    return {k: np.array(v) for k, v in out.items()}


def archived_values(model, chosen, rows, cells):
    """Raw values [row, margin, point] from the archived runs."""
    out = np.full((len(rows), len(MARGINS), 4), np.nan, dtype="float32")
    wanted = collections.defaultdict(list)
    for m, margin in enumerate(MARGINS):
        for (floor, hour), where in groups([(r["floor"], r["hour"]) for r in rows]).items():
            run = chosen[(margin, floor, hour)]
            if run:
                wanted[run["run"]].append((m, hour, where))
    for run, uses in wanted.items():
        if not os.path.exists(run_path(model, run)):
            print("not fetched:", model, run)
            continue
        with np.load(run_path(model, run)) as z:
            values, times = z["values"], [extract.EPOCH + timedelta(seconds=int(t)) for t in z["times"]]
        for m, hour, where in uses:
            out[where, m] = at_hour(values, times, hour, cells[where])
    return out


def cmd_assemble(_a):
    rows = rows_now()
    numbers, _points = slot_points(rows)
    chosen, hourly = selection(rows)
    values = np.stack([archived_values(m, chosen[m], rows, load_cells(m)[1][numbers]) for m in MODELS], axis=2)
    with_hourly = values[:, :, 0].copy()
    cells = load_cells("ukmo")[1][numbers]
    used = np.zeros((len(rows), len(MARGINS)), bool)
    loaded = {}
    for m, margin in enumerate(MARGINS):
        for (floor, hour), where in groups([(r["floor"], r["hour"]) for r in rows]).items():
            init = hourly[(margin, floor, hour)]
            if not init:
                continue
            if (init, hour) not in loaded:
                if not os.path.exists(bucket_file((init, hour))):
                    raise SystemExit("bucket file not fetched (run bucket again)")
                with np.load(bucket_file((init, hour))) as z:
                    loaded[(init, hour)] = z["values"]
            with_hourly[where, m] = loaded[(init, hour)][cells[where]]
            used[where, m] = True
    # values[row, margin, point, model]; with_hourly replaces only the Met Office
    extract.save_npz(path("replay.npz"), values=values.transpose(0, 1, 3, 2), ukmo_hourly=with_hourly,
                     hourly_used=used, rows=np.array(len(rows)))
    missing = np.isnan(values).any(axis=(2, 3)).mean(axis=0)
    print(len(rows), "rows; share missing a model by margin", dict(zip(MARGINS, missing.round(4))),
          "; hourly run used", dict(zip(MARGINS, used.mean(axis=0).round(3))))


# ---------------------------------------------------------------- airport reports


def near_stations(rows):
    """For every row, (station id, km) of the nearest included station within 25 km of the middle point."""
    stations = cc.stations()
    found = {}
    out = []
    for r in rows:
        key = (r["lat"], r["lon"], r["az"])
        if key not in found:
            middle = horizon(r)[1]
            km, sid = min((cc.distance_km(middle, (s["lat"], s["lon"])), s["id"]) for s in stations)
            found[key] = (sid, km) if km <= STATION_KM else None
        out.append(found[key])
    return out


def cmd_obs(_a):
    """Fresh GHCNh files for the stations that cover one of our middle points."""
    wanted = {s[0] for s in near_stations(rows_now()) if s}
    os.makedirs(path("obs"), exist_ok=True)
    for key, _modified, _size in s3.list_objects(observe.BUCKET, observe.PREFIX):
        name = key.rsplit("/", 1)[1]
        if any(name == f"GHCNh_{sid}_2026.psv" for sid in wanted):
            s3.download(observe.BUCKET, key, path("obs", name))
    print(len(wanted), "stations", sorted(wanted))


def main(argv=None):
    steps = {"prepare": cmd_prepare, "index": cmd_index, "fetch": cmd_fetch, "bucket": cmd_bucket,
             "assemble": cmd_assemble, "obs": cmd_obs}
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("step", choices=list(steps))
    p.add_argument("--max-seconds", type=int, default=420)
    a = p.parse_args(argv)
    os.makedirs(CACHE, exist_ok=True)
    steps[a.step](a)


if __name__ == "__main__":
    sys.exit(main())
