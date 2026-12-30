"""Counts, drops, gaps and observed base rates into data/report.txt.

Forecast values are never compared with observations here: only whether a value is present.
"""
from __future__ import annotations

import argparse
import collections
import json
import os
import sys
from datetime import date

import blend_score
import common


def split_of(day: str) -> str:
    return "tuning" if date.fromisoformat(day) <= common.LAST_TUNING_DAY else "test"


def rate(values) -> str:
    return f"{100 * sum(values) / len(values):.1f}% of {len(values)}" if values else "none"


def build(data_dir: str) -> str:
    stations = {s["id"]: s for s in common.read_stations(os.path.join(data_dir, "stations.csv"), False)}
    used = {i for i, s in stations.items() if s["included"] == "1"}
    obs = {(r["station"], r["date"], r["event"]): r
           for r in common.read_csv_gz(os.path.join(data_dir, "observations.csv.gz")) if r["station"] in used}
    rows = [r for r in common.read_csv_gz(os.path.join(data_dir, "forecasts.csv.gz")) if r["station"] in used]
    drops = {s: collections.Counter() for s in ("tuning", "test")}
    complete = collections.defaultdict(list)
    missing = collections.Counter()
    days = collections.defaultdict(set)
    for r in rows:
        split = split_of(r["date"])
        o = obs[(r["station"], r["date"], r["event"])]
        drops[split]["units"] += 1
        for m in blend_score.MODELS + ["ukmo10"]:
            if r[m] == "":
                why = "value empty" if m == "ukmo10" or r[f"{m}_run"] else "no usable run"
                missing[f"{m}: {why}"] += 1
        if o["status"] != "ok":
            drops[split][f"observation {o['status']}"] += 1
        elif any(r[m] == "" for m in blend_score.MODELS + ["ukmo10"]):
            drops[split]["a model missing"] += 1
        else:
            drops[split]["kept"] += 1
            s = stations[r["station"]]
            low = int(o["low"])
            for key in ("all", f"look {r['look']}", f"event {r['event']}",
                        f"region {blend_score.region(s['lat'], s['lon'])}"):
                complete[(split, key)].append(low)
            if o["low_no_fog"] != "":
                complete[(split, "no fog")].append(int(o["low_no_fog"]))
            days[split].add(r["date"])
    with open(os.path.join(data_dir, "obs_stats.json")) as fh:
        obs_stats = json.load(fh)
    with open(os.path.join(data_dir, "forecast_stats.json")) as fh:
        fc_stats = json.load(fh)

    out = ["Low-cloud blend: extraction and observation report (no forecast is compared with any observation)", "",
           f"Days {common.FIRST_DAY} to {obs_stats['last_day']}; tuning through {common.LAST_TUNING_DAY}.",
           f"Stations: {len(used)} with over {common.MIN_STATION_HOURS} airport-report hours since "
           f"{common.HOURS_SINCE} (of {len(stations)} with any airport report, all extracted).",
           "Excluded airport stations (hours): " + ", ".join(
               f"{i[-4:]} {s['hours']}" for i, s in sorted(stations.items()) if i not in used), "",
           "Units (station, event, look) at included stations"]
    for split in ("tuning", "test"):
        out.append(f"  {split}: {len(days[split])} days; " + ", ".join(
            f"{k} {v}" for k, v in sorted(drops[split].items())))
    out += ["  forecast values missing (rows): " + (", ".join(f"{k} {v}" for k, v in sorted(missing.items()))
                                                    or "none"), "",
            "Observed low-cloud base rate over kept units"]
    for split in ("tuning", "test"):
        for (s, key), values in sorted(complete.items()):
            if s == split:
                out.append(f"  {split} {key}: {rate(values)}")
    events = list(obs.values())
    ok = [o for o in events if o["status"] == "ok"]
    offsets = collections.Counter(abs(int(o["offset_min"])) // 10 * 10 for o in ok)
    flags = collections.Counter()
    for o in ok:
        for f in o["flags"].split():
            flags[(f, o["low"])] += 1
    out += ["", "Observations (station-events at included stations)",
            "  status: " + ", ".join(f"{k} {v}" for k, v in sorted(collections.Counter(
                o["status"] for o in events).items())),
            f"  reports since 1 October: {obs_stats['reports']}, no usable cloud group "
            f"{obs_stats['reports_unusable']} (dropped), fog {obs_stats['reports_fog']}",
            f"  events in fog: {sum(o['fog'] == '1' for o in ok)}; fog only (no cloud layer, blank no-fog): "
            f"{sum(o['low_no_fog'] == '' for o in ok)}",
            "  minutes from event hour (bucket start: count): " + ", ".join(
                f"{k}: {v}" for k, v in sorted(offsets.items())),
            f"  BKN/OVC with unknown base in the chosen report: read as low {flags[('broken_unknown_height', '1')]}, "
            f"read as not low {flags[('broken_unknown_height', '0')]}",
            f"  '//////' beside other groups: low {flags[('slashes', '1')]}, not low {flags[('slashes', '0')]}"]
    gaps = collections.Counter(o["station"] for o in events if o["status"] != "ok")
    per_day = collections.Counter(o["date"] for o in events)
    lost = collections.Counter(o["date"] for o in events if o["status"] != "ok")
    out.append("  days losing over 10% of station-events (gaps in the source): " + (", ".join(
        f"{d} {lost[d]}/{per_day[d]}" for d in sorted(lost) if lost[d] > 0.1 * per_day[d]) or "none"))
    out.append("  most events lost, by station: " + ", ".join(f"{k[-4:]} {v}" for k, v in gaps.most_common(8)))
    out += ["", "Runs (hours from start to available; files landing over 15 minutes after created_at)"]
    for model, s in sorted(fc_stats["runs"].items()):
        out.append(f"  {model}: {s['runs']} runs, median lag {s['lag_h_median']} h, max {s['lag_h_max']} h, late files "
                   f"{s['file_15min_after_created']}; days short of {s['runs_per_day']} runs: "
                   f"{s['days_short_of_runs'] or 'none'}; days with none: {s['days_without_runs'] or 'none'}")
    out += ["", "Afternoon Met Office source (rows, included stations): " + ", ".join(
        f"{k.rsplit('_', 1)[1]} {v}" for k, v in sorted(fc_stats["counts"].items())),
        "Met Office bucket against Open-Meteo, same run and time (points of cloud):"]
    for key, a in sorted(fc_stats["bucket_vs_openmeteo"].items()):
        out.append(f"  {key}: {a['pairs']} pairs, mean abs {a['mean_abs']:.3f}, within 1 point "
                   f"{100 * a['within_1_point']:.2f}%, max {a['max']:.2f}")
    proofs = os.path.join(data_dir, "grid_proofs.json")
    if os.path.exists(proofs):
        with open(proofs) as fh:
            p = json.load(fh)
        out += ["", "Grid proofs"]
        out += [f"  UKMO against the Met Office file, {k}: r {v['r']}, mean abs {v['mean_abs_diff']}, n {v['n']}"
                for k, v in p["ukmo_vs_metoffice"].items()]
        out += [f"  {m} against UKMO: " + ", ".join(f"{k} r {v['r']}" for k, v in sorted(d.items()))
                for m, d in sorted(p["correlation_with_ukmo"].items())]
        shift = p["sphere_vs_wgs84_station_shift"]
        out.append(f"  station position, sphere against the WGS84 ellipsoid named in the Met Office file: median "
                   f"{shift['median_m']} m, max {shift['max_m']} m (sphere used, as planned)")
    return "\n".join(out) + "\n"


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("--data-dir", default=common.DATA)
    a = p.parse_args(argv)
    text = build(a.data_dir)
    with open(os.path.join(a.data_dir, "report.txt"), "w") as fh:
        fh.write(text)
    print(text)


if __name__ == "__main__":
    sys.exit(main())
