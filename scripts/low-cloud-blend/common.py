"""Constants, events, looks and run choice for the low-cloud blend test (no network here)."""
from __future__ import annotations

import csv
import gzip
import importlib.util
import io
import os
from datetime import date, datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "data")
CACHE = os.path.join(HERE, "cache")  # raw downloads, not in git
OBS = os.path.join(CACHE, "obs")

FIRST_DAY = date(2026, 10, 6)
LAST_TUNING_DAY = date(2026, 11, 14)
MIN_STATION_HOURS = 1500  # "over 1,500 distinct reported hours since 1 October"
HOURS_SINCE = "2026-10-01"

MODELS = {
    "ukmo": "ukmo_uk_deterministic_2km",
    "icon": "dwd_icon_eu_native",
    "arpege": "meteofrance_arpege_europe",
    "gfs": "ncep_gfs013",
    "ecmwf": "ecmwf_ifs025",
}

LOOK_MARGIN = timedelta(minutes=15)
HOURLY_LAG = timedelta(hours=4, minutes=40)
AFTERNOON_BEFORE_SUNSET = timedelta(minutes=150)


def _load_sun():
    path = os.path.join(HERE, os.pardir, "far-cloud-p1", "sun.py")
    spec = importlib.util.spec_from_file_location("far_cloud_sun", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


_SUN = _load_sun()


def utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def parse_iso(text: str) -> datetime:
    return utc(datetime.fromisoformat(text.replace("Z", "+00:00")))


def iso(dt: datetime) -> str:
    return utc(dt).strftime("%Y-%m-%dT%H:%M:%SZ")


def event_time(day: date, event: str, lat: float, lon: float) -> datetime:
    fn = _SUN.sunrise_utc if event == "sunrise" else _SUN.sunset_utc
    return utc(fn(day, lat, lon))


def event_hour(when: datetime) -> datetime:
    """The full UTC hour nearest the event (half past rounds up)."""
    return (when + timedelta(minutes=30)).replace(minute=0, second=0, microsecond=0)


def looks(day: date, event: str, when: datetime):
    """(look name, look time) pairs for one station's event."""
    midnight = datetime(day.year, day.month, day.day, tzinfo=timezone.utc)
    out = []
    if event == "sunset":
        out.append(("afternoon", when - AFTERNOON_BEFORE_SUNSET))
    out.append(("overnight", midnight + timedelta(hours=5)))
    out.append(("evening", midnight - timedelta(hours=3)))
    return out


def usable(run, look: datetime, hour: datetime) -> bool:
    """A run is usable if available 15 minutes before the look and its file covers the event hour.

    ``run`` has ``available`` (datetime) and ``times`` (list of datetimes, None if not read yet).
    """
    if run["available"] > look - LOOK_MARGIN:
        return False
    times = run["times"]
    return times is None or (bool(times) and times[0] <= hour <= times[-1])


def choose_run(runs, look: datetime, hour: datetime):
    """Newest usable run (by start time), or None."""
    for run in sorted(runs, key=lambda r: r["init"], reverse=True):
        if usable(run, look, hour):
            return run
    return None


def value_at(times, values, hour: datetime):
    """Value at ``hour``, linear in time between the bracketing steps (ECMWF is three-hourly)."""
    if not times or hour < times[0] or hour > times[-1]:
        return None
    for i, t in enumerate(times):
        if t == hour:
            return float(values[i])
        if t > hour:
            t0 = times[i - 1]
            w = (hour - t0) / (t - t0)
            return float(values[i - 1]) * (1 - w) + float(values[i]) * w
    return None


def days(first: date, last: date):
    d = first
    while d <= last:
        yield d
        d += timedelta(days=1)


def write_csv_gz(path: str, header, rows) -> None:
    """Deterministic gzip CSV (no timestamp in the header), written atomically."""
    tmp = path + ".tmp"
    with open(tmp, "wb") as raw, gzip.GzipFile(filename="", mode="wb", fileobj=raw, mtime=0) as gz:
        text = io.TextIOWrapper(gz, newline="")
        writer = csv.writer(text, lineterminator="\n")
        writer.writerow(header)
        writer.writerows(rows)
        text.flush()
        text.detach()
    os.replace(tmp, path)


def read_csv_gz(path: str):
    with gzip.open(path, "rt", newline="") as fh:
        return list(csv.DictReader(fh))


def read_stations(path: str, included_only: bool = True):
    with open(path, newline="") as fh:
        rows = list(csv.DictReader(fh))
    for r in rows:
        r["lat"], r["lon"] = float(r["lat"]), float(r["lon"])
    return [r for r in rows if r["included"] == "1" or not included_only]
