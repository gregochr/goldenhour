"""A2: the scorer for Part A of docs/engineering/low-cloud-blend-at-our-places-plan.md.

``tune``  fits the two tables (forecasts alone) and the Met Office cone's own line on tuning days.
``stats`` forecast-only shares under the 60% rule and thin strips, plus unit counts. Reads no cloud report.
``test``  scores the test days once: needs choice.json, checks the input hashes, refuses if result.md exists.

The table (quantile map). p(x) is the mid-rank cumulative fraction of the blend at x: the share below x
plus half the share at x (for a value never seen this is the share below it). m(y) is the same for the
Met Office cone. The output for x is the smallest Met Office value y seen on tuning days with m(y) >= p(x),
or the seen value just below it when that one's m is strictly nearer to p(x); above every m it is the
largest seen value. The table is then made non-decreasing (running maximum). One entry per whole percent
0..100, whole percents out, all looks pooled, separate tables for the cone and the far point.
"""
from __future__ import annotations

import argparse
import collections
import json
import os
import sys

import numpy as np

import blend_score as bs
import common
import cone_common as cc

BLOCKED = 60  # production: stood down when the number is over 60
EXEMPT_UP_TO = 80  # a thin strip is stood down only above this
THIN_NEAR, THIN_DROP = 50, 30  # DirectionalCloudData.isThinStrip
MIN_REDUCTION = 0.10
MIN_TEST_DAYS, MIN_STATIONS, MIN_BLOCKED = 30, 50, 500
EAST, SOUTH = 1.8, 49.9  # beyond these best_match may not serve the Met Office
INPUTS = ["forecasts.csv.gz", "viewpoints.csv.gz", "observations.csv.gz"]


def paths():
    return {**{n: os.path.join(cc.DATA_CONE, n) for n in INPUTS},
            "stations.csv": os.path.join(common.DATA, "stations.csv")}


def data_file(name):
    return os.path.join(cc.DATA_CONE, name)


def hashes():
    return {name: bs.sha(path) for name, path in paths().items()}


def in_split(day: str, split: str) -> bool:
    tuning = day <= common.LAST_TUNING_DAY.isoformat()
    return {"tuning": tuning, "test": not tuning, "all": True}[split]


# ---------------------------------------------------------------- forecasts


def complete(row) -> bool:
    return all(row[f"{m}_{p}"] != "" for m in cc.MODELS for p in cc.POINTS)


def forecasts(split: str):
    """Arrays for every row of one split with all four models at all four points."""
    rows = [r for r in common.read_csv_gz(data_file("forecasts.csv.gz"))
            if in_split(r["date"], split) and complete(r)]
    values = np.array([[[int(r[f"{m}_{p}"]) for m in cc.MODELS] for p in cc.POINTS] for r in rows])
    values = values.reshape(len(rows), len(cc.POINTS), len(cc.MODELS))
    blend = cc.blend_point(values)
    met = values[:, :, 0]
    out = {"met": cc.cone_of(*met[:, :3].T), "met_far": met[:, 3],
           "blend": cc.cone_of(*blend[:, :3].T), "blend_far": blend[:, 3]}
    for key in ("station", "date", "event", "look"):
        out[key] = np.array([r[key] for r in rows])
    return out


def mid_rank(values):
    """(mid-rank cumulative fraction, count) for every whole percent 0..100."""
    counts = np.bincount(values, minlength=101)
    return (np.cumsum(counts) - counts / 2) / counts.sum(), counts


def fit_table(blend, met):
    p, _ = mid_rank(blend)
    m, counts = mid_rank(met)
    seen = np.flatnonzero(counts)
    ranks = m[seen]
    table = []
    for target in p:
        i = min(int(np.searchsorted(ranks, target - 1e-12)), len(seen) - 1)
        if i and target - ranks[i - 1] < ranks[i] - target - 1e-12:
            i -= 1
        table.append(int(seen[i]))
    return [int(v) for v in np.maximum.accumulate(table)]


def translate(units, choice):
    units["new"] = np.array(choice["table_cone"])[units["blend"]]
    units["new_far"] = np.array(choice["table_far"])[units["blend_far"]]
    return units


def thin(near, far):
    return (near >= THIN_NEAR) & (near - far >= THIN_DROP)


def with_exemption(near, far):
    return (near > BLOCKED) & (~thin(near, far) | (near > EXEMPT_UP_TO))


# ---------------------------------------------------------------- observations


def observed():
    """{(station, date, event): (low, low without fog or None)} for usable reports."""
    out = {}
    for r in common.read_csv_gz(data_file("observations.csv.gz")):
        if r["status"] == "ok":
            nofog = None if r["low_no_fog"] == "" else r["low_no_fog"] == "1"
            out[(r["station"], r["date"], r["event"])] = (r["low"] == "1", nofog)
    return out


def outside_viewpoints():
    """Viewpoints with a cone point where best_match may serve another model than the Met Office."""
    return {(v["station"], v["date"], v["event"]) for v in common.read_csv_gz(data_file("viewpoints.csv.gz"))
            if any(float(v[f"{p}_lon"]) > EAST or float(v[f"{p}_lat"]) < SOUTH for p in cc.POINTS[:3])}


def units_of(split: str, choice_tables=None):
    """Scored units of one split: all models and a usable report. Other dates are never joined."""
    f = forecasts(split)
    seen = observed() if split == "all" else {k: v for k, v in observed().items() if in_split(k[1], split)}
    keys = list(zip(f["station"], f["date"], f["event"]))
    keep = np.array([k in seen for k in keys], dtype=bool)
    units = {name: value[keep] for name, value in f.items()}
    keys = [k for k, kept in zip(keys, keep) if kept]
    units["low"] = np.array([seen[k][0] for k in keys], dtype=bool)
    units["low_no_fog"] = np.array([np.nan if seen[k][1] is None else float(seen[k][1]) for k in keys])
    outside = outside_viewpoints()
    units["outside"] = np.array([k in outside for k in keys], dtype=bool)
    where = {s["id"]: bs.region(s["lat"], s["lon"]) for s in cc.stations()}
    units["region"] = np.array([where[s] for s in units["station"]])
    if choice_tables:
        translate(units, choice_tables)
    return units


# ---------------------------------------------------------------- tune


def tune():
    if os.path.exists(data_file("result.md")):
        raise SystemExit("result.md exists: the test days are scored, nothing is re-fitted")
    f = forecasts("tuning")
    units = units_of("tuning")
    has = ~np.isnan(units["low_no_fog"])
    choice = {"table_cone": fit_table(f["blend"], f["met"]), "table_far": fit_table(f["blend_far"], f["met_far"]),
              "own_line": bs.fit_line(units["met"], units["low"]),
              "own_line_no_fog": bs.fit_line(units["met"][has], units["low_no_fog"][has] == 1),
              "hashes": hashes(), "tuning_forecast_rows": int(len(f["met"])),
              "tuning_units": int(len(units["low"])), "tuning_units_no_fog": int(has.sum()),
              "tuning_days": int(len(np.unique(units["date"])))}
    with open(data_file("choice.json"), "w") as fh:
        json.dump(choice, fh, sort_keys=True, indent=None)
    print(f"choice.json written: {choice['tuning_units']} tuning units, {choice['tuning_days']} days")
    return choice


def load_choice():
    if not os.path.exists(data_file("choice.json")):
        raise SystemExit("no choice.json: run tune first")
    with open(data_file("choice.json")) as fh:
        choice = json.load(fh)
    changed = [n for n, h in hashes().items() if choice["hashes"].get(n) != h]
    if changed:
        raise SystemExit(f"input files changed since tune: {', '.join(changed)}")
    return choice


# ---------------------------------------------------------------- forecast-only figures


def shares(f):
    groups = {"all": np.ones(len(f["met"]), bool)}
    groups.update({look: f["look"] == look for look in bs.LOOKS})
    out = {}
    for name, mask in groups.items():
        n = int(mask.sum())
        if n:
            out[name] = {"rows": n,
                         "met_over_60": round(float((f["met"][mask] > BLOCKED).mean()), 4),
                         "blend_over_60": round(float((f["new"][mask] > BLOCKED).mean()), 4),
                         "met_thin": round(float(thin(f["met"], f["met_far"])[mask].mean()), 4),
                         "blend_thin": round(float(thin(f["new"], f["new_far"])[mask].mean()), 4)}
    return out


def stats():
    choice = load_choice()
    out = {split: {"forecast": shares(translate(forecasts(split), choice))} for split in ("tuning", "test")}
    usable = {(r["station"], r["date"], r["event"]) for r in common.read_csv_gz(data_file("observations.csv.gz"))
              if r["status"] == "ok"}  # the status column only: no cloud value is read
    for split, entry in out.items():
        f = forecasts(split)
        counted = [(k_look, k_event) for k_look, k_event, *key in
                   zip(f["look"], f["event"], f["station"], f["date"], f["event"]) if tuple(key) in usable]
        entry["units"] = {"total": len(counted), "look_event": {
            f"{look} {event}": n for (look, event), n in sorted(collections.Counter(counted).items())}}
    with open(data_file("forecast_stats.json"), "w") as fh:
        json.dump(out, fh, indent=1, sort_keys=True)
    print(json.dumps(out, indent=1, sort_keys=True))
    return out


# ---------------------------------------------------------------- the rules


def judge(truth, ours, blend, own, event, look, dates):
    """Rules 1 to 3. ``ours`` and ``blend`` are calls at 60; ``own`` is the Met Office at its own line."""
    names, day_index = np.unique(dates, return_inverse=True)
    weights = bs.day_weights(len(names))
    a = bs.compare(truth, blend, ours, day_index, weights)
    b = bs.compare(truth, blend, own, day_index, weights)
    wrong_new, wrong_old = blend != truth, ours != truth
    slices = {"wasted trips (let through, blocked)": (truth & ~blend, truth & ~ours),
              "missed chances (stood down, clear)": (~truth & blend, ~truth & ours)}
    for values, keys in ((event, bs.EVENTS), (look, bs.LOOKS)):
        for key in keys:
            slices[key] = (wrong_new & (values == key), wrong_old & (values == key))
    harms = {name: bs.harm(c, base, day_index, weights) for name, (c, base) in slices.items()}
    rules = {1: a["reduction"] >= MIN_REDUCTION - 1e-12 and a["lower"] > 0,
             2: b["reduction"] > 0 and b["lower"] > 0,
             3: not any(h["harmed"] for h in harms.values())}
    return {"vs_60": a, "vs_own": b, "harms": harms, "rules": rules}


def outcome(result, days: int, stations: int, blocked: int) -> str:
    if days < MIN_TEST_DAYS or stations < MIN_STATIONS or blocked < MIN_BLOCKED:
        return "not enough data"
    if all(result["rules"].values()):
        return "PASS"
    return "WEAK" if result["vs_60"]["reduction"] > 0 else "FAIL"


def score(units, truth, line, ours=None, blend=None):
    ours = units["met"] > BLOCKED if ours is None else ours
    blend = units["new"] > BLOCKED if blend is None else blend
    result = judge(truth, ours, blend, units["met"] >= line, units["event"], units["look"], units["date"])
    result.update(units=int(len(truth)), days=int(len(np.unique(units["date"]))),
                  stations=int(len(np.unique(units["station"]))), blocked=int(truth.sum()))
    result["outcome"] = outcome(result, result["days"], result["stations"], result["blocked"])
    return result


def subset(units, mask):
    return {k: v[mask] for k, v in units.items()}


# ---------------------------------------------------------------- the report


def verdict_lines(r):
    a, b = r["vs_60"], r["vs_own"]
    met = {k: "met" if v else "NOT met" for k, v in r["rules"].items()}
    out = [f"**Verdict: {r['outcome']}**", "",
           f"Days {r['days']}, stations {r['stations']}, units {r['units']}, blocked units {r['blocked']}.", "",
           f"- Rule 1 ({met[1]}): blend {a['wrong']} wrong calls, Met Office cone at 60 {a['baseline_wrong']} "
           f"({bs.pct(a['reduction'])} fewer, needs {bs.pct(MIN_REDUCTION)}; 95% lower bound {bs.pct(a['lower'])}).",
           f"- Rule 2 ({met[2]}): against the Met Office cone at its own line {b['baseline_wrong']} "
           f"({bs.pct(b['reduction'])} fewer; lower bound {bs.pct(b['lower'])}).",
           f"- Rule 3 ({met[3]}): harm against the Met Office cone at 60.", "",
           "| Check | Extra errors | 95% bound of extra | Harm |", "|---|---|---|---|"]
    out += [f"| {n} | {h['extra']} | {h['lower']:.0f} | {'YES' if h['harmed'] else 'no'} |"
            for n, h in r["harms"].items()]
    return out


def group_lines(title, truth, ours, blend, groups):
    out = ["", f"### {title}", "", "| Group | Units | Blocked | Met Office wrong | Blend wrong |",
           "|---|---|---|---|---|"]
    for label, mask in groups:
        n = int(mask.sum())
        if n:
            out.append(f"| {label} | {n} | {bs.pct(truth[mask].mean())} | {bs.pct((ours != truth)[mask].mean())} "
                       f"| {bs.pct((blend != truth)[mask].mean())} |")
    return out


def flip_lines(truth, ours, blend):
    out = ["", "### Flips", "", "| Flip | Count | Blend right | Met Office right |", "|---|---|---|---|"]
    for label, mask in (("newly stood down", blend & ~ours), ("newly let through", ours & ~blend)):
        out.append(f"| {label} | {int(mask.sum())} | {int((blend == truth)[mask].sum())} "
                   f"| {int((ours == truth)[mask].sum())} |")
    return out


def report(units, choice):
    truth, line = units["low"], choice["own_line"]
    ours, blend = units["met"] > BLOCKED, units["new"] > BLOCKED
    main_result = score(units, truth, line)
    text = ["# The blend at our own places: Part A result", "",
            f"Met Office cone's own line (tuning days): {line:g}. Bootstrap {bs.DRAWS} draws of "
            f"{bs.BLOCK_DAYS}-day blocks, seed {bs.SEED}.", ""] + verdict_lines(main_result)
    text += ["", "## Shown, but not deciding"]
    has = ~np.isnan(units["low_no_fog"])
    nofog = subset(units, has)
    text += ["", "### Without fog", ""] + verdict_lines(score(nofog, nofog["low_no_fog"] == 1,
                                                              choice["own_line_no_fog"]))
    text += group_lines("By region", truth, ours, blend, [(r, units["region"] == r) for r in bs.REGIONS])
    text += group_lines("By look and event", truth, ours, blend,
                        [(f"{k} {e}", (units["look"] == k) & (units["event"] == e))
                         for k in bs.LOOKS for e in bs.EVENTS])
    exempt = score(units, truth, line, with_exemption(units["met"], units["met_far"]),
                   with_exemption(units["new"], units["new_far"]))
    text += ["", "### With the thin-strip exemption on both sides", ""] + verdict_lines(exempt)
    text += flip_lines(truth, ours, blend)
    inside = subset(units, ~units["outside"])
    text += ["", f"### Without the {int(units['outside'].sum())} units with a cone point east of {EAST}E or "
             f"south of {SOUTH}N", ""] + verdict_lines(score(inside, inside["low"], line))
    text += ["", "## Inputs", ""] + [f"- {n}: sha256 {h}" for n, h in sorted(choice["hashes"].items())]
    return main_result["outcome"], "\n".join(text) + "\n"


def run_test():
    path = data_file("result.md")
    if os.path.exists(path):
        raise SystemExit("result.md exists: the test days are scored once")
    choice = load_choice()
    result, text = report(units_of("test", choice), choice)
    with open(path, "x") as fh:
        fh.write(text)
    print(text)
    return result


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("step", choices=["tune", "stats", "test"])
    a = p.parse_args(argv)
    {"tune": tune, "stats": stats, "test": run_test}[a.step]()


if __name__ == "__main__":
    sys.exit(main())
