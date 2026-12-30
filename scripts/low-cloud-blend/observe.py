"""B2: download (if missing) and parse the UK GHCNh 2026 files; truth per station and event.

Outputs data/stations.csv, data/observations.csv.gz and data/obs_stats.json. No forecast is read here.
"""
from __future__ import annotations

import argparse
import collections
import csv
import json
import os
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta

import common
import metar
import s3

BUCKET = "noaa-ghcnh-pds"
PREFIX = "hourly/access/by-year/2026/psv/GHCNh_UK"
AIRPORT = {"FM15", "FM16"}
MAX_OFFSET = timedelta(minutes=40)


def download(obs_dir: str) -> None:
    os.makedirs(obs_dir, exist_ok=True)
    missing = [k for k, _, _ in s3.list_objects(BUCKET, PREFIX)
               if not os.path.exists(os.path.join(obs_dir, k.rsplit("/", 1)[1]))]

    def get(key):
        s3.download(BUCKET, key, os.path.join(obs_dir, key.rsplit("/", 1)[1]))

    with ThreadPoolExecutor(8) as pool:
        list(pool.map(get, missing))
    print(f"downloaded {len(missing)} files")


def airport_reports(path: str):
    """Airport (FM15/FM16) reports since 1 October in one station file."""
    csv.field_size_limit(10 ** 9)
    station, reports = None, []
    with open(path, newline="") as fh:
        reader = csv.reader(fh, delimiter="|", quoting=csv.QUOTE_NONE)
        col = {n: i for i, n in enumerate(next(reader))}

        def cell(row, name):
            i = col[name]
            return row[i] if i < len(row) else ""

        for row in reader:
            stamp = cell(row, "DATE")
            if stamp < common.HOURS_SINCE:
                continue
            rem_air = cell(row, "REM_Report_Type") in AIRPORT
            layers = []
            for k in range(1, 5):
                if cell(row, f"sky_cover_layer_{k}_Report_Type") in AIRPORT:
                    layers.append((cell(row, f"sky_cover_layer_{k}"), cell(row, f"sky_cover_layer_baseht_{k}")))
            vis_air = cell(row, "visibility_Report_Type") in AIRPORT
            wind_air = cell(row, "wind_speed_Report_Type") in AIRPORT
            temp_air = cell(row, "temperature_Report_Type") in AIRPORT
            if not (rem_air or layers or vis_air or wind_air or temp_air):
                continue
            if station is None:
                station = {"id": cell(row, "STATION"), "name": cell(row, "Station_name"),
                           "lat": cell(row, "LATITUDE"), "lon": cell(row, "LONGITUDE"),
                           "elevation": cell(row, "ELEVATION")}
            reports.append((common.parse_iso(stamp), cell(row, "REM_Report_Type") == "FM15",
                            layers, cell(row, "REM") if rem_air else ""))
    return station, reports


def pick(reports, when: datetime, judged):
    """Nearest usable report within 40 minutes of ``when``; ties go to the earlier, then FM15.

    ``judged`` is a list of (time, is_fm15, truth). Returns (status, time, truth).
    """
    near = sorted((r for r in judged if abs(r[0] - when) <= MAX_OFFSET),
                  key=lambda r: (abs(r[0] - when), r[0], not r[1]))
    if not near:
        return "no_report", None, None
    for t, _, result in near:
        if result["low"] is not None:
            return "ok", t, result
    return "unusable", None, None


def extra_flags(rem: str):
    body = " ".join(metar.body_tokens(rem))
    flags = []
    if re.search(r"(BKN|OVC)///", body):
        flags.append("broken_unknown_height")
    if "//////" in body:
        flags.append("slashes")
    return flags


def build(obs_dir: str, data_dir: str, last_day=None) -> None:
    files = sorted(f for f in os.listdir(obs_dir) if f.endswith("_2026.psv"))
    loaded = [airport_reports(os.path.join(obs_dir, f)) for f in files]
    loaded = [(s, r) for s, r in loaded if s]
    newest = max(t for _, reports in loaded for t, *_ in reports)
    last_day = last_day or (newest.date() - timedelta(days=1))
    stats = collections.Counter()
    stations, rows = [], []
    for station, reports in sorted(loaded, key=lambda x: x[0]["id"]):
        hours = {(t.date(), t.hour) for t, *_ in reports if t.date() <= last_day}
        station["hours"] = len(hours)
        station["included"] = 1 if len(hours) > common.MIN_STATION_HOURS else 0
        stations.append(station)
        judged = []
        for t, fm15, layers, rem in reports:
            result = metar.truth(layers, rem)
            result["flags"] = extra_flags(rem)
            judged.append((t, fm15, result))
        if station["included"]:
            stats["reports"] += len(judged)
            stats["reports_unusable"] += sum(j[2]["low"] is None for j in judged)
            stats["reports_fog"] += sum(j[2]["fog"] for j in judged)
        judged.sort(key=lambda j: j[0])
        lat, lon = float(station["lat"]), float(station["lon"])
        for day in common.days(common.FIRST_DAY, last_day):
            for event in ("sunrise", "sunset"):
                when = common.event_time(day, event, lat, lon)
                hour = common.event_hour(when)
                status, t, result = pick(judged, hour, judged)
                row = [station["id"], day.isoformat(), event, common.iso(hour), status]
                if status == "ok":
                    nofog = result["low_no_fog"]
                    row += [common.iso(t), int((t - hour).total_seconds() // 60), int(result["low"]),
                            "" if nofog is None else int(nofog), int(result["fog"]), " ".join(result["flags"])]
                else:
                    row += ["", "", "", "", "", ""]
                rows.append(row)
    os.makedirs(data_dir, exist_ok=True)
    with open(os.path.join(data_dir, "stations.csv"), "w", newline="") as fh:
        writer = csv.writer(fh, lineterminator="\n")
        writer.writerow(["id", "name", "lat", "lon", "elevation", "hours", "included"])
        for s in stations:
            writer.writerow([s[k] for k in ("id", "name", "lat", "lon", "elevation", "hours", "included")])
    common.write_csv_gz(os.path.join(data_dir, "observations.csv.gz"),
                        ["station", "date", "event", "event_hour", "status", "report_time", "offset_min",
                         "low", "low_no_fog", "fog", "flags"], rows)
    stats["last_day"] = last_day.isoformat()
    stats["files"] = len(files)
    stats["airport_stations"] = len(stations)
    stats["included_stations"] = sum(s["included"] for s in stations)
    with open(os.path.join(data_dir, "obs_stats.json"), "w") as fh:
        json.dump(dict(stats), fh, indent=1, sort_keys=True)
    print(json.dumps(dict(stats), sort_keys=True))


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("--obs-dir", required=True)
    p.add_argument("--data-dir", default=common.DATA)
    p.add_argument("--last-day", type=date.fromisoformat)
    p.add_argument("--download", action="store_true")
    a = p.parse_args(argv)
    if a.download:
        download(a.obs_dir)
    build(a.obs_dir, a.data_dir, a.last_day)


if __name__ == "__main__":
    sys.exit(main())
