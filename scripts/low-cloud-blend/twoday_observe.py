"""Airport truth at the event hours, by cone_observe's own rules. No forecast is read here.

``download``  fetches the airport files and fixes the last day (window.json).
``build``     writes observations.csv.gz (after ``twoday_extract.py index`` has written viewpoints.csv.gz).

``--january`` works on the January days (1 to 28 January; ``--extended`` to 11 February).
"""
from __future__ import annotations

import argparse
import collections
import json
import os
import sys
import urllib.error
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

import common
import cone_common as cc
import cone_observe
import s3
import twoday_common as tc

COMPLETE_AIRPORTS = 50  # the last day is the newest with a later report at this many airports


def station_file(folder: str, sid: str, year: int) -> str:
    return os.path.join(folder, f"GHCNh_{sid}_{year}.psv")


def download_station(sid: str, year: int, folder: str) -> None:
    name = f"GHCNh_{sid}_{year}.psv"
    try:
        s3.download("noaa-ghcnh-pds", f"hourly/access/by-year/{year}/psv/{name}", os.path.join(folder, name))
    except urllib.error.HTTPError as err:
        if err.code != 404:
            raise


def judged(folder: str, sid: str, year: int):
    path = station_file(folder, sid, year)
    return cone_observe.judged_reports(path) if os.path.exists(path) else []


def last_complete_day(newest_by_station) -> date:
    """The latest day d with a report after d at ``COMPLETE_AIRPORTS`` airports."""
    days = sorted((d for d in newest_by_station if d), reverse=True)
    if len(days) < COMPLETE_AIRPORTS:
        raise SystemExit("too few airports hold any report")
    return days[COMPLETE_AIRPORTS - 1] - timedelta(days=1)


def obs_folder(january: bool) -> str:
    return os.path.join(tc.CACHE_TWODAY, "obs-january" if january else "obs")


def download(january: bool, extended: bool) -> None:
    folder, year = obs_folder(january), 2027 if january else 2026
    os.makedirs(folder, exist_ok=True)
    ids = [s["id"] for s in cc.stations()]
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(lambda sid: download_station(sid, year, folder), ids))
    newest = [max((t for t, *_ in judged(folder, sid, year)), default=None) for sid in ids]
    newest = [t.date() if t else None for t in newest]
    if january:
        first, last = tc.JANUARY_FIRST, tc.JANUARY_EXTENDED if extended else tc.JANUARY_LAST
        holding = sum(d is not None and d >= last for d in newest)
        if holding < COMPLETE_AIRPORTS:
            raise SystemExit(f"only {holding} airports hold a report dated {last}: try another day")
    else:
        first, last = tc.FIRST_EVENT, last_complete_day(newest)
    tc.save_window(january, first, last)
    print(f"window: events {first} to {last}")


def compare_with_cone(rows):
    """Counts only: how data-cone's observations agree with these on the days it holds."""
    held = {(r["station"], r["date"], r["event"]): [r[k] for k in cone_observe.HEADER]
            for r in common.read_csv_gz(os.path.join(cc.DATA_CONE, "observations.csv.gz"))}
    both = [(r, held[tuple(r[:3])]) for r in rows if tuple(r[:3]) in held]
    return {"rows_in_both": len(both), "equal": sum([str(x) for x in a] == b for a, b in both)}


def build(january: bool) -> None:
    window = tc.load_window(january)
    folder, year = obs_folder(january), window.first.year
    views = common.read_csv_gz(window.file("viewpoints.csv.gz"))
    cache, rows = {}, []
    for view in views:
        sid = view["station"]
        if sid not in cache:
            cache[sid] = judged(folder, sid, year)
        rows.append(cone_observe.row_for(view, cache[sid]))
    common.write_csv_gz(window.file("observations.csv.gz"), cone_observe.HEADER, rows)
    stats = {"rows": len(rows), "first": window.first.isoformat(), "last": window.last.isoformat(),
             "status": dict(sorted(collections.Counter(r[4] for r in rows).items())),
             "days_with_a_usable_report": len({r[1] for r in rows if r[4] == "ok"})}
    if not january:
        stats["against_data_cone"] = compare_with_cone(rows)
    with open(window.file("observe_stats.json"), "w") as fh:
        json.dump(stats, fh, indent=1, sort_keys=True)
    print(json.dumps(stats, indent=1, sort_keys=True))


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("step", choices=["download", "build"])
    p.add_argument("--january", action="store_true")
    p.add_argument("--extended", action="store_true", help="January only: to 11 February")
    a = p.parse_args(argv)
    if a.step == "download":
        download(a.january, a.extended)
    else:
        build(a.january)


if __name__ == "__main__":
    sys.exit(main())
