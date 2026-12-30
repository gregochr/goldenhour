"""A1: what each airport reported at production's hour. No forecast is read here.

Same parser, station rules, 40-minute window and fog rule as observe.py and metar.py. The station
files are the GHCNh UK 2026 psv files in cache/cone/obs/.
"""
from __future__ import annotations

import collections
import os
import sys

import common
import cone_common as cc
import metar
import observe

HEADER = ["station", "date", "event", "event_hour", "status", "report_time", "offset_min", "low",
          "low_no_fog", "fog"]


def judged_reports(path: str):
    _station, reports = observe.airport_reports(path)
    return sorted(((t, fm15, metar.truth(layers, rem)) for t, fm15, layers, rem in reports), key=lambda j: j[0])


def row_for(view, judged):
    hour = common.parse_iso(view["event_hour"])
    status, t, result = observe.pick(judged, hour, judged)
    row = [view["station"], view["date"], view["event"], view["event_hour"], status]
    if status != "ok":
        return row + [""] * 5
    nofog = result["low_no_fog"]
    return row + [common.iso(t), int((t - hour).total_seconds() // 60), int(result["low"]),
                  "" if nofog is None else int(nofog), int(result["fog"])]


def main():
    views = common.read_csv_gz(os.path.join(cc.DATA_CONE, "viewpoints.csv.gz"))
    folder = os.path.join(cc.CACHE_CONE, "obs")
    judged, rows = {}, []
    for view in views:
        sid = view["station"]
        if sid not in judged:
            judged[sid] = judged_reports(os.path.join(folder, f"GHCNh_{sid}_2026.psv"))
        rows.append(row_for(view, judged[sid]))
    common.write_csv_gz(os.path.join(cc.DATA_CONE, "observations.csv.gz"), HEADER, rows)
    print(len(rows), "rows", dict(collections.Counter(r[4] for r in rows)))


if __name__ == "__main__":
    sys.exit(main())
