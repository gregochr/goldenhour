"""B1: every model's low cloud at every airport station for every run a look may use.

No observation value is read here (only the station list). Resumable: each run is cached; rerun until
``fetch`` reports nothing left. Steps: index, fetch, bucket, assemble.
"""
from __future__ import annotations

import argparse
import collections
import json
import os
import sys
import time
import urllib.error
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

import numpy as np

import common
import omio
import s3

WORKERS = 16
VAR = "cloud_cover_low.om"
EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)


def stamp(t: datetime) -> str:
    return f"{t:%Y%m%d%H}"


def from_stamp(text: str) -> datetime:
    return datetime.strptime(text, "%Y%m%d%H").replace(tzinfo=timezone.utc)


def load_json(path, default):
    if not os.path.exists(path):
        return default
    with open(path) as fh:
        return json.load(fh)


def save_json(path, value):
    with open(path + ".tmp", "w") as fh:
        json.dump(value, fh)
    os.replace(path + ".tmp", path)


def save_npz(path, **arrays):
    np.savez_compressed(path + ".tmp.npz", **arrays)
    os.replace(path + ".tmp.npz", path)


def stations_of(data_dir):
    return common.read_stations(os.path.join(data_dir, "stations.csv"), included_only=False)


def last_day_of(data_dir):
    return date.fromisoformat(load_json(os.path.join(data_dir, "obs_stats.json"), {})["last_day"])


# ---------------------------------------------------------------- index


def index_model(model, first: date, last: date):
    """{run stamp: {"available": iso, "created_at": iso, "modified": iso, "key": key}}."""
    name = common.MODELS[model]
    files, metas = {}, {}
    for month in sorted({(d.year, d.month) for d in common.days(first, last)}):
        for key, modified, _ in s3.list_objects("openmeteo", f"data_run/{name}/{month[0]}/{month[1]:02d}/"):
            parts = key.split("/")
            init = datetime.strptime("".join(parts[2:5]) + parts[5][:4], "%Y%m%d%H%M").replace(tzinfo=timezone.utc)
            if not first <= init.date() <= last:
                continue
            if parts[-1] == VAR:
                files[stamp(init)] = (key, modified)
            elif parts[-1] == "meta.json":
                metas[stamp(init)] = key

    def created(run):
        if run in metas:
            return run, json.loads(s3.get(s3.url("openmeteo", metas[run])))["created_at"], "meta"
        reader = omio.open_om(omio.filesystem(), files[run][0])
        epoch = reader.get_child_by_name("created_at").read_scalar()
        return run, common.iso(datetime.fromtimestamp(int(epoch), tz=timezone.utc)), "file"

    out = {}
    with ThreadPoolExecutor(WORKERS) as pool:
        for run, created_at, source in pool.map(created, sorted(files)):
            key, modified = files[run]
            available = max(common.parse_iso(created_at), common.parse_iso(modified))
            out[run] = {"key": key, "created_at": created_at, "modified": modified,
                        "available": common.iso(available), "created_from": source}
    return out


def cmd_index(a):
    first, last = common.FIRST_DAY - timedelta(days=4), last_day_of(a.data_dir)
    for model in common.MODELS:
        path = os.path.join(a.cache, f"runs_{model}.json")
        if not os.path.exists(path):
            save_json(path, index_model(model, first, last))
        print(model, len(load_json(path, {})), "runs")


# ---------------------------------------------------------------- selection


class Selector:
    """Chooses runs using the file times of cached runs (unread runs are assumed to cover)."""

    def __init__(self, cache):
        self.cache = cache
        self.index = {m: load_json(os.path.join(cache, f"runs_{m}.json"), {}) for m in common.MODELS}
        self.loaded = {}

    def path(self, model, run):
        return os.path.join(self.cache, "pts", f"{model}_{run}.npz")

    def data(self, model, run):
        if (model, run) not in self.loaded:
            path = self.path(model, run)
            if not os.path.exists(path):
                return None
            with np.load(path) as z:
                entry = {k: z[k] for k in z.files}
            entry["times"] = [EPOCH + timedelta(seconds=int(t)) for t in entry["times"]]
            self.loaded[(model, run)] = entry
        return self.loaded[(model, run)]

    def runs(self, model):
        out = []
        for run, meta in self.index[model].items():
            data = self.data(model, run)
            out.append({"run": run, "init": from_stamp(run), "available": common.parse_iso(meta["available"]),
                        "times": None if data is None else data["times"]})
        return out


def units(stations, last):
    """(station position, station, day, event, event time, event hour, look, look time)."""
    for k, s in enumerate(stations):
        for day in common.days(common.FIRST_DAY, last):
            for event in ("sunrise", "sunset"):
                when = common.event_time(day, event, s["lat"], s["lon"])
                hour = common.event_hour(when)
                for look, at in common.looks(day, event, when):
                    yield k, s, day, event, when, hour, look, at


def needed_runs(selector, stations, last):
    wanted = set()
    runs = {m: selector.runs(m) for m in common.MODELS}
    seen = {}
    for *_, hour, _look, at in units(stations, last):
        key = (hour, at)
        if key not in seen:
            seen[key] = [(m, common.choose_run(runs[m], at, hour)) for m in common.MODELS]
        wanted.update((m, r["run"]) for m, r in seen[key] if r)
    return wanted


# ---------------------------------------------------------------- fetch


def cmd_fetch(a):
    stations = stations_of(a.data_dir)
    last = last_day_of(a.data_dir)
    os.makedirs(os.path.join(a.cache, "pts"), exist_ok=True)
    os.makedirs(os.path.join(a.cache, "tmp"), exist_ok=True)
    fs = omio.filesystem()
    index = {m: omio.station_index(m, stations, fs, a.cache) for m in common.MODELS}
    started = time.time()
    failed = {}

    def fetch(job):
        model, run = job
        if time.time() - started > a.max_seconds:
            return job, "skipped"
        try:
            key = selector.index[model][run]["key"]
            local = None
            if model != "gfs":  # small files: download whole, far faster than ranged reads
                local = os.path.join(a.cache, "tmp", f"{model}_{run}.om")
                s3.download("openmeteo", key, local)
            reader = omio.open_local(local) if local else omio.open_om(fs, key)
            times = omio.times_of(reader)
            if len(times) != reader.shape[-1]:
                return job, f"time axis {len(times)} != {reader.shape[-1]}"
            point, mean = omio.read_run(reader, model, index[model])
        except Exception as err:  # reported and retried on the next run of this command
            return job, f"{type(err).__name__}: {str(err)[:150]}"
        finally:
            local = os.path.join(a.cache, "tmp", f"{model}_{run}.om")
            if os.path.exists(local):
                os.remove(local)
        arrays = {"times": np.array([int((t - EPOCH).total_seconds()) for t in times]), "point": point,
                  "stations": np.array([s["id"] for s in stations])}
        if mean is not None:
            arrays["mean10"] = mean
        save_npz(selector.path(model, run), **arrays)
        return job, "ok"

    while True:
        selector = Selector(a.cache)
        todo = sorted(j for j in needed_runs(selector, stations, last)
                      if j not in failed and not os.path.exists(selector.path(*j)))
        todo.sort(key=lambda j: (j[1], j[0]))  # oldest first: the archive deletes its oldest day
        print(f"to fetch: {len(todo)}", flush=True)
        if not todo or time.time() - started > a.max_seconds:
            break
        done = 0
        with ThreadPoolExecutor(a.workers) as pool:
            for future in as_completed([pool.submit(fetch, j) for j in todo]):
                job, status = future.result()
                if status == "ok":
                    done += 1
                    if done % 50 == 0:
                        print(f"  {done}/{len(todo)} at {time.time() - started:.0f}s", flush=True)
                elif status != "skipped":
                    failed[job] = status
        if done == 0:
            break
    for job, status in sorted(failed.items()):
        print("FAILED", job, status)
    print("remaining:", len(todo))


# ---------------------------------------------------------------- Met Office bucket (afternoon)


def bucket_listing(cache, init: datetime):
    """Keys of the low-cloud files of one Met Office run (cached)."""
    path = os.path.join(cache, "bucket", f"list_{stamp(init)}.json")
    if not os.path.exists(path):
        prefix = f"uk-deterministic-2km/{init:%Y%m%dT%H}00Z/"
        keys = [k for k, _, _ in s3.list_objects("met-office-atmospheric-model-data", prefix)
                if k.endswith("-cloud_amount_of_low_cloud.nc")]
        save_json(path, keys)
    return load_json(path, [])


def bucket_path(cache, init, hour):
    return os.path.join(cache, "bucket", f"{stamp(init)}_{stamp(hour)}.npz")


def bucket_newest(cache, look: datetime, hour: datetime):
    """Newest hourly run usable at ``look`` that published ``hour`` (init + 4 h 40)."""
    limit = look - common.LOOK_MARGIN - common.HOURLY_LAG
    init = limit.replace(minute=0, second=0, microsecond=0)
    for back in range(12):
        candidate = init - timedelta(hours=back)
        if omio.bucket_key(candidate, hour) in bucket_listing(cache, candidate):
            return candidate
    return None


def fetch_bucket_point(cache, init, hour, stations, index):
    path = bucket_path(cache, init, hour)
    if os.path.exists(path):
        return
    field, x, y, valid, reference = omio.fetch_bucket_field(omio.bucket_key(init, hour))
    assert valid == int((hour - EPOCH).total_seconds()) and reference == int((init - EPOCH).total_seconds())
    assert x[0] == -1158000 and y[0] == -1036000 and x[1] > x[0] and y[1] > y[0]
    point = np.full(len(stations), np.nan, dtype="float32")
    mean = point.copy()
    flipped_ns = point.copy()
    flipped_ew = point.copy()
    for k, (rows, cols, mask, nearest) in enumerate(index):
        box = field[rows, cols][..., None]
        p, m, _ = omio.box_values(box, (rows, cols), nearest, mask)
        point[k], mean[k] = p[0], m[0]
        flipped_ns[k] = field[field.shape[0] - 1 - nearest[0], nearest[1]]
        flipped_ew[k] = field[nearest[0], field.shape[1] - 1 - nearest[1]]
    save_npz(path, point=point, mean10=mean, flipped_ns=flipped_ns, flipped_ew=flipped_ew,
             stations=np.array([s["id"] for s in stations]))


def afternoon_jobs(selector, cache, stations, last):
    """{(look, hour): (bucket init or None, Open-Meteo run stamp or None)}."""
    runs = selector.runs("ukmo")
    pairs = sorted({(at, hour) for *_, hour, look, at in units(stations, last) if look == "afternoon"})
    inits = set()
    for at, hour in pairs:
        newest = (at - common.LOOK_MARGIN - common.HOURLY_LAG).replace(minute=0, second=0, microsecond=0)
        inits.update(newest - timedelta(hours=b) for b in range(4))
    with ThreadPoolExecutor(WORKERS) as pool:
        list(pool.map(lambda i: bucket_listing(cache, i), sorted(inits)))
    out = {}
    for at, hour in pairs:
        om = common.choose_run(runs, at, hour)
        out[(at, hour)] = (bucket_newest(cache, at, hour), om["run"] if om else None)
    return out


def cmd_bucket(a):
    stations = stations_of(a.data_dir)
    os.makedirs(os.path.join(a.cache, "bucket"), exist_ok=True)
    index = omio.station_index("ukmo", stations)
    jobs = set()
    for (_, hour), (init, om) in afternoon_jobs(Selector(a.cache), a.cache, stations, last_day_of(a.data_dir)).items():
        if init:
            jobs.add((init, hour))
        if om:  # same run from both sources, for the agreement check
            jobs.add((from_stamp(om), hour))
    todo = sorted(j for j in jobs if not os.path.exists(bucket_path(a.cache, *j)))
    print(f"bucket files: {len(jobs)}, to fetch: {len(todo)}", flush=True)
    started = time.time()

    def fetch(job):
        if time.time() - started > a.max_seconds:
            return
        try:
            fetch_bucket_point(a.cache, job[0], job[1], stations, index)
        except urllib.error.HTTPError as err:
            print("missing", stamp(job[0]), stamp(job[1]), err.code)

    with ThreadPoolExecutor(12) as pool:
        list(pool.map(fetch, todo))
    print("remaining:", sum(not os.path.exists(bucket_path(a.cache, *j)) for j in todo))


# ---------------------------------------------------------------- assemble


def agreement(selector, cache, stations, last):
    """Met Office bucket against Open-Meteo, same run and valid time (point and 10 km mean)."""
    found = {"point": [], "mean10": []}
    for name in sorted(os.listdir(os.path.join(cache, "bucket"))):
        if not name.endswith(".npz") or name.startswith("list"):
            continue
        run, valid = name[:-4].split("_")
        data = selector.data("ukmo", run) if run in selector.index["ukmo"] else None
        if data is None or from_stamp(valid) not in data["times"]:
            continue
        t = data["times"].index(from_stamp(valid))
        with np.load(os.path.join(cache, "bucket", name)) as z:
            for key in found:
                found[key].append(np.stack([data[key][:, t], z[key]]))
    out = {}
    for key, pairs in found.items():
        both = np.concatenate(pairs, axis=1)
        both = both[:, ~np.isnan(both).any(axis=0)]
        diff = np.abs(both[0] - both[1])
        out[key] = {"files": len(pairs), "pairs": int(diff.size), "mean_abs": float(diff.mean()),
                    "within_1_point": float((diff <= 1.0).mean()), "within_5_points": float((diff <= 5).mean()),
                    "max": float(diff.max())}
    return out


def fmt(value):
    return "" if value is None or np.isnan(value) else f"{value:.2f}"


def cmd_assemble(a):
    stations = stations_of(a.data_dir)
    last = last_day_of(a.data_dir)
    selector = Selector(a.cache)
    runs = {m: selector.runs(m) for m in common.MODELS}
    chosen, buckets, rows = {}, {}, []
    counts = collections.Counter()
    for k, s, day, event, when, hour, look, at in units(stations, last):
        row = [s["id"], day.isoformat(), event, look, common.iso(when), common.iso(hour), common.iso(at)]
        mean10, source = None, ""
        for model in common.MODELS:
            key = (model, hour, at)
            if key not in chosen:
                chosen[key] = common.choose_run(runs[model], at, hour)
            run = chosen[key]
            init, value = None, None
            data = selector.data(model, run["run"]) if run else None
            if run and data is None:
                raise SystemExit(f"run not fetched: {model} {run['run']} (run fetch again)")
            if data is not None:
                init = run["init"]
                value = common.value_at(data["times"], data["point"][k], hour)
                if model == "ukmo":
                    mean10 = common.value_at(data["times"], data["mean10"][k], hour)
                    source = "om"
            if model == "ukmo" and look == "afternoon":
                if (at, hour) not in buckets:
                    buckets[(at, hour)] = bucket_newest(a.cache, at, hour)
                hourly = buckets[(at, hour)]
                if hourly and (init is None or hourly > init):
                    path = bucket_path(a.cache, hourly, hour)
                    if not os.path.exists(path):
                        raise SystemExit(f"bucket file not fetched: {stamp(hourly)} {stamp(hour)}")
                    with np.load(path) as z:
                        init, value, mean10, source = hourly, float(z["point"][k]), float(z["mean10"][k]), "bucket"
            lead = "" if init is None else int((hour - init).total_seconds() // 3600)
            row += [fmt(value), "" if init is None else common.iso(init), lead]
            if model == "ukmo":
                row += [fmt(mean10), source]
                if s["included"] == "1" and look == "afternoon":
                    counts[f"afternoon_ukmo_source_{source or 'none'}"] += 1
        rows.append(row)
    header = ["station", "date", "event", "look", "event_time", "event_hour", "look_time"]
    for model in common.MODELS:
        header += [model, f"{model}_run", f"{model}_lead_h"]
        if model == "ukmo":
            header += ["ukmo10", "ukmo_source"]
    common.write_csv_gz(os.path.join(a.data_dir, "forecasts.csv.gz"), header, rows)
    common.write_csv_gz(os.path.join(a.data_dir, "runs.csv.gz"), ["model", "run", "created_at", "modified", "available"],
                        [[m, common.iso(from_stamp(r)), v["created_at"], v["modified"], v["available"]]
                         for m in common.MODELS for r, v in sorted(selector.index[m].items())])

    lags = {}
    for model in common.MODELS:
        hours = sorted((common.parse_iso(m["available"]) - from_stamp(r)).total_seconds() / 3600
                       for r, m in selector.index[model].items())
        late = sum((common.parse_iso(m["modified"]) - common.parse_iso(m["created_at"])) > timedelta(minutes=15)
                   for m in selector.index[model].values())
        per_day = collections.Counter(r[:8] for r in selector.index[model])
        usual = max(per_day.values())
        short = {d: usual - n for d, n in sorted(per_day.items()) if n < usual}
        absent = [d.isoformat() for d in common.days(common.FIRST_DAY - timedelta(days=1), last)
                  if f"{d:%Y%m%d}" not in per_day]
        lags[model] = {"runs": len(hours), "lag_h_median": round(hours[len(hours) // 2], 2),
                       "lag_h_max": round(hours[-1], 1), "file_15min_after_created": late,
                       "runs_per_day": usual, "days_short_of_runs": short, "days_without_runs": absent,
                       "created_from_file": sum(m["created_from"] == "file" for m in selector.index[model].values())}
    with open(os.path.join(a.data_dir, "forecast_stats.json"), "w") as fh:
        json.dump({"rows": len(rows), "counts": dict(counts), "runs": lags,
                   "bucket_vs_openmeteo": agreement(selector, a.cache, stations, last)},
                  fh, indent=1, sort_keys=True)
    print(len(rows), "rows")


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("step", choices=["index", "fetch", "bucket", "assemble"])
    p.add_argument("--max-seconds", type=int, default=420)
    p.add_argument("--workers", type=int, default=WORKERS)
    parsed = p.parse_args(argv)
    a = SimpleNamespace(cache=common.CACHE, data_dir=common.DATA, max_seconds=parsed.max_seconds,
                        workers=parsed.workers)
    os.makedirs(a.cache, exist_ok=True)
    {"index": cmd_index, "fetch": cmd_fetch, "bucket": cmd_bucket, "assemble": cmd_assemble}[parsed.step](a)


if __name__ == "__main__":
    sys.exit(main())
