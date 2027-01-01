"""The scorer for docs/engineering/two-day-low-cloud-plan.md sections 4 and 5.

``tune``   the two rank-match tables to the 2 km model's scale and the own lines, tuning days only: choice.json.
``stats``  unit, missing and run-start counts. No forecast value and no cloud value is read into a figure.
``cause``  question 1 (section 4), once: cause.md and cause.json.
``test``   questions 2 and 3 (section 5), once: result.md and result.json. ``test --january`` scores the January
           days with the tables and lines frozen in choice.json (no refit): january/result.md.

See the README for the readings of the plan that this code fixes.
"""
from __future__ import annotations

import argparse
import collections
import json
import os
import sys
from datetime import date

import numpy as np

import blend_score as bs
import common
import cone_common as cc
import cone_score as cs
import twoday_common as tc

SEED = 20261231
DRAWS = 2000
STATIONS = os.path.join(common.DATA, "stations.csv")
INPUTS = ["forecasts.csv.gz", "observations.csv.gz", "viewpoints.csv.gz", "runs.csv.gz"]

OPEN_LINE = 60  # low cloud is called when the number is over this
LIVE_LINE = 80  # the stand-down line two days ahead
SHOWN_LINE = 80
MIN_REDUCTION = 0.10
OWNER_SHARE_CHANGE = 5.0  # points of slots stood down at the live line
JUMP_MIN = 3.0
MIN_TEST_DAYS, MIN_JANUARY_DAYS, MIN_STATIONS, MIN_BLOCKED = 30, 24, 50, 500
VERDICT_LEAD = 2
RULES_CHEAP = (1, 4, 5)
FIXES = {"blend": (1, 2, 3, 4, 5), "cheap": RULES_CHEAP}
NAMES = {"today": "today's number (10 km)", "cheap": "cheap fix (10 km on the 2 km scale)",
         "blend": "blend (on the 2 km scale)"}


def input_paths(window):
    return {**{n: window.file(n) for n in INPUTS}, "stations.csv": STATIONS}


def hashes(window):
    return {name: bs.sha(path) for name, path in input_paths(window).items()}


def write_new(path, text):
    with open(path, "x") as fh:
        fh.write(text)


def write_json(path, value):
    with open(path, "w") as fh:
        json.dump(value, fh, sort_keys=True, indent=None)


# ---------------------------------------------------------------- tables of forecasts


def unit_key(row):
    return (row["station"], row["date"], row["event"])


def forecasts(window):
    """{"keys": [(station, date, event)], "hour": [...], (lead, variant): {column: [..]}} with rows aligned."""
    by = collections.defaultdict(dict)
    for r in common.read_csv_gz(window.file("forecasts.csv.gz")):
        by[(int(r["lead"]), r["variant"])][unit_key(r)] = r
    keys = sorted(by[(1, tc.MAIN)])
    out = {"keys": keys, "station": np.array([k[0] for k in keys]), "date": np.array([k[1] for k in keys]),
           "event": np.array([k[2] for k in keys]),
           "hour": np.array([common.parse_iso(by[(1, tc.MAIN)][k]["event_hour"]) for k in keys])}
    for slot, rows in by.items():
        if sorted(rows) != keys:
            raise SystemExit(f"rows of lead {slot[0]} {slot[1]} do not match lead 1")
        ordered = [rows[k] for k in keys]
        out[slot] = {name: [r[name] for r in ordered] for name in ordered[0]}
    return out


def assert_no_2km(window, data):
    """No unit two or three days ahead is covered by the 2 km model: by the table and by the run list."""
    runs = [(common.parse_iso(r["available"]), common.parse_iso(r["first_time"]), common.parse_iso(r["last_time"]))
            for r in common.read_csv_gz(window.file("runs.csv.gz")) if r["model"] == "ukmo"]
    seen = set()
    for slot, columns in data.items():
        if not isinstance(slot, tuple) or slot[0] < 2:
            continue
        if any(columns["ukmo_run"]):
            raise AssertionError(f"a lead {slot[0]} unit has a 2 km run")
        for look, hour in zip(columns["look_time"], data["hour"]):
            if (look, hour) in seen:
                continue
            seen.add((look, hour))
            at = common.parse_iso(look)
            for available, first, last in runs:
                if available <= at - common.LOOK_MARGIN and first <= hour <= last:
                    raise AssertionError(f"the 2 km model covers a lead {slot[0]} unit: look {look}, hour {hour}")


def points(columns, model, prefix=None):
    """[unit, point] values, NaN where blank."""
    name = prefix or model
    return np.array([[np.nan if x == "" else float(x) for x in columns[f"{name}_{p}"]] for p in tc.POINTS]).T


def whole(values):
    """Whole percents with NaN rows kept as zeros, and which rows are complete."""
    ok = ~np.isnan(values).any(axis=1)
    return cc.round_half_up(np.where(ok[:, None], values, 0.0)), ok


def cone(columns, model):
    """(cone value per unit, complete)."""
    v, ok = whole(points(columns, model))
    return cc.cone_of(*v.T), ok


def blend_cone(columns):
    """The equal mean of the four models at each point, then the cone."""
    parts = [whole(points(columns, m)) for m in tc.BLEND]
    ok = np.logical_and.reduce([p[1] for p in parts])
    mixed = cc.blend_point(np.stack([p[0] for p in parts], axis=-1))
    return cc.cone_of(*mixed.T), ok


def thinned_cone(columns):
    """G1 from its three-hourly steps only, filled by the curve as G2 is (made in assemble)."""
    v, ok = whole(points(columns, "glob", "glob_thin"))
    return cc.cone_of(*v.T), ok


# ---------------------------------------------------------------- observations


def observed(window):
    """{(station, date, event): (low, low without fog or NaN)} for usable reports."""
    out = {}
    for r in common.read_csv_gz(window.file("observations.csv.gz")):
        if r["status"] == "ok":
            nofog = np.nan if r["low_no_fog"] == "" else float(r["low_no_fog"] == "1")
            out[unit_key(r)] = (r["low"] == "1", nofog)
    return out


def truth_arrays(keys, seen):
    has = np.array([k in seen for k in keys], dtype=bool)
    low = np.array([bool(seen[k][0]) if k in seen else False for k in keys], dtype=bool)
    nofog = np.array([seen[k][1] if k in seen else np.nan for k in keys], dtype=float)
    return has, low, nofog


def in_days(dates, first: date, last: date):
    return (dates >= first.isoformat()) & (dates <= last.isoformat())


def regions(stations_col):
    where = {s["id"]: bs.region(s["lat"], s["lon"]) for s in common.read_stations(STATIONS)}
    return np.array([where[s] for s in stations_col])


# ---------------------------------------------------------------- units at one lead


def lead_units(window, data, seen, lead, first, last, variant=tc.MAIN):
    """Units of one lead with all four blend models, between two event days. U1 and reports may be absent."""
    columns = data[(lead, variant)]
    values = {m: cone(columns, m) for m in tc.BLEND}
    blend, ok = blend_cone(columns)
    u1, u1_ok = cone(data[(1, variant)], "ukmo")
    keep = ok & in_days(data["date"], first, last)
    has, low, nofog = truth_arrays(data["keys"], seen)
    units = {m: values[m][0][keep] for m in tc.BLEND}
    units.update(raw_blend=blend[keep], u1=u1[keep], u1_ok=u1_ok[keep], has=has[keep], low=low[keep],
                 low_no_fog=nofog[keep], station=data["station"][keep], date=data["date"][keep],
                 event=data["event"][keep])
    return units


def subset(units, mask):
    return {k: v[mask] for k, v in units.items()}


def translate(units, frozen):
    units["today"] = units["glob"]
    units["cheap"] = np.array(frozen["table_glob"])[units["glob"]]
    units["blend"] = np.array(frozen["table_blend"])[units["raw_blend"]]
    return units


# ---------------------------------------------------------------- tune


def tune(window=None):
    window = window or tc.load_window()
    if os.path.exists(window.file("result.md")):
        raise SystemExit("result.md exists: the test days are scored, nothing is re-fitted")
    data = forecasts(window)
    assert_no_2km(window, data)
    # only tuning days' cloud reports are ever held here
    seen = {k: v for k, v in observed(window).items() if date.fromisoformat(k[1]) <= tc.LAST_TUNING}
    choice = {"leads": {}, "hashes": hashes(window)}
    for lead in (2, 3):
        units = lead_units(window, data, seen, lead, tc.FIRST_TUNING[lead], tc.LAST_TUNING)
        both = units["u1_ok"]  # the tables need the 2 km model too; forecasts alone, reports not needed
        scored = subset(units, units["has"])
        fog_free = subset(scored, ~np.isnan(scored["low_no_fog"]))
        choice["leads"][str(lead)] = {
            "table_blend": cs.fit_table(units["raw_blend"][both], units["u1"][both]),
            "table_glob": cs.fit_table(units["glob"][both], units["u1"][both]),
            "own_line": bs.fit_line(scored["glob"], scored["low"]),
            "own_line_no_fog": bs.fit_line(fog_free["glob"], fog_free["low_no_fog"] == 1),
            "model_lines": {m: bs.fit_line(scored[m], scored["low"]) for m in tc.BLEND},
            "table_units": int(both.sum()), "line_units": int(len(scored["low"])),
            "tuning_days": int(len(np.unique(scored["date"])))}
    write_json(window.file("choice.json"), choice)
    for lead, c in choice["leads"].items():
        print(f"choice.json: lead {lead}: {c['table_units']} table units, {c['line_units']} with a report, "
              f"{c['tuning_days']} days")
    return choice


def load_choice(window):
    path = window.file("choice.json")
    if not os.path.exists(path):
        raise SystemExit("no choice.json: run tune first")
    with open(path) as fh:
        choice = json.load(fh)
    changed = [n for n, h in hashes(window).items() if choice["hashes"].get(n) != h]
    if changed:
        raise SystemExit(f"input files changed since tune: {', '.join(changed)}")
    return choice


# ---------------------------------------------------------------- stats (counts only)


def stats(window=None):
    window = window or tc.load_window()
    data = forecasts(window)
    assert_no_2km(window, data)
    usable = {unit_key(r) for r in common.read_csv_gz(window.file("observations.csv.gz"))
              if r["status"] == "ok"}  # the status column only: no cloud value is read
    has = np.array([k in usable for k in data["keys"]], dtype=bool)
    out = {"units": {}, "missing": {}}
    for lead in tc.LEADS:
        columns = data[(lead, tc.MAIN)]
        ok = blend_cone(columns)[1]
        for model in tc.MODELS:
            out["missing"][f"lead {lead} {model}"] = int((~cone(columns, model)[1]).sum())
        for split, (first, last) in splits(window, lead).items():
            mask = in_days(data["date"], first, last) & ok & has
            if lead == 1:
                mask &= cone(columns, "ukmo")[1]
            out["units"][f"lead {lead} {split}"] = {
                "units": int(mask.sum()), "days": int(len(np.unique(data["date"][mask]))),
                "airports": int(len(np.unique(data["station"][mask])))}
    write_json(window.file("forecast_stats.json"), out)
    print(json.dumps(out, indent=1, sort_keys=True))
    return out


def splits(window, lead):
    after = date.fromordinal(tc.LAST_TUNING.toordinal() + 1)
    return {"tuning": (tc.FIRST_TUNING[lead], tc.LAST_TUNING), "test": (after, window.last)}


# ---------------------------------------------------------------- question 1


def day_bootstrap(values, dates, weights_of=None):
    """(estimate, 2.5%, 97.5%) of each named per-unit series' mean, days resampled in blocks."""
    names, index = np.unique(dates, return_inverse=True)
    weights = bs.day_weights(len(names), DRAWS, SEED) if weights_of is None else weights_of
    count = np.bincount(index, minlength=len(names)).astype(float)
    bottom = weights @ count
    out = {}
    for name, series in values.items():
        top = np.bincount(index, weights=series.astype(float), minlength=len(names))
        draws = (weights @ top)[bottom > 0] / bottom[bottom > 0]
        low, high = np.percentile(draws, [2.5, 97.5])
        out[name] = (float(series.mean()), float(low), float(high))
    return out


def split_of(g2, g1, u1, dates):
    """The jump U1 - G2 and its two parts, with intervals."""
    g2, g1, u1 = (np.asarray(x, float) for x in (g2, g1, u1))
    return day_bootstrap({"jump": u1 - g2, "freshness": g1 - g2, "model": u1 - g1,
                          "model_minus_freshness": (u1 - g1) - (g1 - g2)}, dates)


def clear_of_zero(part) -> bool:
    return part[1] > 0 or part[2] < 0


def reading(split):
    """The plan's table, read in order; the first match wins."""
    jump, fresh, model, gap = (split[k] for k in ("jump", "freshness", "model", "model_minus_freshness"))
    if jump[2] < 0:
        return "the other way round"
    if jump[1] <= 0 <= jump[2] or jump[0] < JUMP_MIN - 1e-9:
        cancel = any(abs(p[0]) >= JUMP_MIN - 1e-9 and clear_of_zero(p) for p in (fresh, model))
        return "no average jump" + (" (the parts cancel)" if cancel else "")
    if model[1] > 0 and gap[1] > 0:
        return "the model change is the main cause"
    if fresh[1] > 0 and gap[2] < 0:
        return "the forecast itself moves; not the model"
    return "mixed"


def cause_variants(window, data):
    """{name: (g2, g1, u1, mask)} over every unit; the plan's main split and its sensitivities."""
    hours = data["hour"]
    g2, g2ok = cone(data[(2, tc.MAIN)], "glob")
    g1, g1ok = cone(data[(1, tc.MAIN)], "glob")
    u1, u1ok = cone(data[(1, tc.MAIN)], "ukmo")
    days = in_days(data["date"], tc.FIRST_TUNING[2], window.last)
    out = {"main": (g2, g1, u1, days & g2ok & g1ok & u1ok)}
    sg1, sg1ok = cone(data[(1, tc.SAME)], "glob")
    su1, su1ok = cone(data[(1, tc.SAME)], "ukmo")
    out["G1 and U1 from the same start time"] = (g2, sg1, su1, days & g2ok & sg1ok & su1ok)
    tg1, tg1ok = thinned_cone(data[(1, tc.MAIN)])
    out["G1 thinned to three-hourly steps"] = (g2, tg1, u1, days & g2ok & tg1ok & u1ok)
    on_step = np.array([h.hour % 3 == 0 for h in hours], dtype=bool)
    out["event hours on a three-hourly step only"] = (g2, g1, u1, out["main"][3] & on_step)
    f2, f2ok = cone(data[(2, tc.FIXED)], "glob")
    f1, f1ok = cone(data[(1, tc.FIXED)], "glob")
    fu, fuok = cone(data[(1, tc.FIXED)], "ukmo")
    out["a fixed 02:50 look"] = (f2, f1, fu, days & f2ok & f1ok & fuok)
    return out


STATISTICS = {"mean low cloud, points": lambda v: v.astype(float),
              f"share over {OPEN_LINE}, percentage points": lambda v: 100.0 * (v > OPEN_LINE)}


def fmt(part) -> str:
    return f"{part[0]:+.2f} ({part[1]:+.2f} to {part[2]:+.2f})"


def cause_compute(window, data):
    """{statistic: {variant: (units, days, split, reading)}} with nothing joined to a report."""
    out = {}
    variants = cause_variants(window, data)
    for stat, of in STATISTICS.items():
        out[stat] = {}
        for name, (g2, g1, u1, mask) in variants.items():
            if not mask.any():
                out[stat][name] = (0, 0, None, "no units")
                continue
            split = split_of(of(g2[mask]), of(g1[mask]), of(u1[mask]), data["date"][mask])
            out[stat][name] = (int(mask.sum()), int(len(np.unique(data["date"][mask]))), split, reading(split))
    return out


def dropped_counts(window, data, seen, lead, first, last, variant=tc.MAIN):
    """What leaves the units at one lead, by reason. A unit without two models counts under both."""
    days = in_days(data["date"], first, last)
    missing = {m: ~cone(data[(lead, variant)], m)[1] for m in tc.BLEND}
    forecast_ok = days & ~np.logical_or.reduce(list(missing.values()))
    has = truth_arrays(data["keys"], seen)[0]
    return {"all": int(days.sum()), "missing": {m: int((v & days).sum()) for m, v in missing.items()},
            "no_forecast": int((days & ~forecast_ok).sum()), "no_report": int((forecast_ok & ~has).sum()),
            "scored": int((forecast_ok & has).sum()),
            "scored_without_2km": int((forecast_ok & has & ~cone(data[(1, variant)], "ukmo")[1]).sum())}


def dropped_lines(title, c):
    each = ", ".join(f"{m} {n}" for m, n in c["missing"].items())
    return [f"- {title}: {c['all']} units; {c['no_forecast']} dropped for a missing model ({each}); "
            f"{c['no_report']} for no usable report; {c['scored']} scored, {c['scored_without_2km']} of them without "
            "the 2 km model (left out of the promise's next-day column only)."]


def cause_dropped_lines(window, data):
    """Units of the days that each split leaves out for a missing value (reports play no part in question 1)."""
    days = in_days(data["date"], tc.FIRST_TUNING[2], window.last)
    out = ["## Dropped units", "", f"{int(days.sum())} units from {tc.FIRST_TUNING[2]} to {window.last}.", ""]
    for name, (_, _, _, mask) in cause_variants(window, data).items():
        out.append(f"- {name}: {int((days & ~mask).sum())} dropped, {int(mask.sum())} kept")
    parts = {"G2": data[(2, tc.MAIN)], "G1": data[(1, tc.MAIN)]}
    each = [f"{n} {int((days & ~cone(c, 'glob')[1]).sum())}" for n, c in parts.items()]
    each.append(f"U1 {int((days & ~cone(data[(1, tc.MAIN)], 'ukmo')[1]).sum())}")
    return out + ["", "In the main split, missing: " + ", ".join(each) + ".", ""]


def cause_shown(window, data, seen):
    g2, g1, u1, mask = cause_variants(window, data)["main"]
    has, low, _ = truth_arrays(data["keys"], seen)
    rep = mask & has
    out = ["## Shown, unable to change either reading", "",
           f"Share over {SHOWN_LINE}, percent: G2 {100 * (g2[mask] > SHOWN_LINE).mean():.2f}, "
           f"G1 {100 * (g1[mask] > SHOWN_LINE).mean():.2f}, U1 {100 * (u1[mask] > SHOWN_LINE).mean():.2f}.", "",
           f"### Beside the airport reports ({int(rep.sum())} units with a usable report)", "",
           f"Observed low cloud: {bs.pct(low[rep].mean())}.", "",
           f"| | Mean | Share over {OPEN_LINE} | Wrong calls at {OPEN_LINE} |", "|---|---|---|---|"]
    for name, v in (("G2", g2), ("G1", g1), ("U1", u1)):
        out.append(f"| {name} | {v[rep].mean():.2f} | {bs.pct((v[rep] > OPEN_LINE).mean())} "
                   f"| {int(((v[rep] > OPEN_LINE) != low[rep]).sum())} |")
    flip = mask & (g2 <= OPEN_LINE) & (u1 > OPEN_LINE)
    out += ["", f"{OPEN_LINE} or less on G2 and over {OPEN_LINE} on U1: {int(flip.sum())} units "
            f"({bs.pct(flip.sum() / mask.sum())}). Of the {int((flip & has).sum())} with a report, U1 was right "
            f"(low cloud) in {int((flip & has & low).sum())} and G2 was right (clear) in "
            f"{int((flip & has & ~low).sum())}.", ""]
    return out


def run_start_lines(window):
    path = window.file("extract_stats.json")
    if not os.path.exists(path):
        return []
    with open(path) as fh:
        starts = json.load(fh)["run_starts"]
    total = collections.defaultdict(list)
    for name, n in starts.items():
        head, rest = name.split(": ", 1)
        total[head.rsplit(" ", 1)[0]].append(f"{head.rsplit(' ', 1)[1]} {rest}: {n}")
    return ["## Run start times used (viewpoint rows)", ""] + [
        f"- {k}: " + "; ".join(v) for k, v in sorted(total.items())]


def cause(window=None):
    window = window or tc.load_window()
    md, js = window.file("cause.md"), window.file("cause.json")
    if os.path.exists(md) or os.path.exists(js):
        raise SystemExit("cause.md exists: question 1 is answered once")
    data = forecasts(window)
    assert_no_2km(window, data)
    computed = cause_compute(window, data)
    text = ["# Why low cloud jumps the next day: question 1", "",
            f"Jump = U1 - G2 = freshness (G1 - G2) + model (U1 - G1). All days pooled; 95% intervals from "
            f"{DRAWS} draws of {bs.BLOCK_DAYS}-day blocks, seed {SEED}.", ""]
    result = {}
    for stat, variants in computed.items():
        result[stat] = variants["main"][3]
        text += [f"## {stat[0].upper()}{stat[1:]}", "", f"**Reading: {variants['main'][3]}.**", "",
                 "| Split | Units | Days | Jump | Freshness | Model | Model minus freshness | Reading |",
                 "|---|---|---|---|---|---|---|---|"]
        for name, (n, days, split, read) in variants.items():
            if split is None:
                text.append(f"| {name} | 0 | 0 | - | - | - | - | {read} |")
                continue
            text.append(f"| {name} | {n} | {days} | {fmt(split['jump'])} | {fmt(split['freshness'])} "
                        f"| {fmt(split['model'])} | {fmt(split['model_minus_freshness'])} | {read} |")
        text.append("")
    text += cause_dropped_lines(window, data)
    text += cause_shown(window, data, observed(window)) + run_start_lines(window)
    text += ["", "## Inputs", ""] + [f"- {n}: sha256 {h}" for n, h in sorted(hashes(window).items())]
    body = "\n".join(text) + "\n"
    write_new(md, body)
    write_json(js, {"readings": result, "hashes": hashes(window),
                    "model_change_main": any(r == "the model change is the main cause" for r in result.values())})
    print(body)
    return result


# ---------------------------------------------------------------- questions 2 and 3: the rules


def calls(units, name, line=OPEN_LINE):
    return units[name] > line


def judge(truth, fix, today, own, cheap, event, dates):
    """Rules 1 to 5 for one fix. ``fix``, ``today`` and ``cheap`` are numbers; ``own`` is calls."""
    names, index = np.unique(dates, return_inverse=True)
    weights = bs.day_weights(len(names), DRAWS, SEED)
    new, old = fix > OPEN_LINE, today > OPEN_LINE
    vs_60 = bs.compare(truth, new, old, index, weights)
    vs_own = bs.compare(truth, new, own, index, weights)
    vs_cheap = bs.compare(truth, new, cheap > OPEN_LINE, index, weights)

    def harms(cand, base, by_event):
        slices = {"wasted trips (let through, blocked)": (truth & ~cand, truth & ~base),
                  "missed chances (stood down, clear)": (~truth & cand, ~truth & base)}
        if by_event:
            for key in bs.EVENTS:
                slices[key] = ((cand != truth) & (event == key), (base != truth) & (event == key))
        else:
            slices = {"wrong calls": (cand != truth, base != truth), **slices}
        return {n: bs.harm(c, b, index, weights) for n, (c, b) in slices.items()}

    at_60 = harms(new, old, True)
    at_80 = harms(fix > LIVE_LINE, today > LIVE_LINE, False)
    share_change = float(100 * ((fix > LIVE_LINE).mean() - (today > LIVE_LINE).mean()))
    rules = {1: vs_60["reduction"] >= MIN_REDUCTION - 1e-12 and vs_60["lower"] > 0,
             2: vs_own["reduction"] > 0 and vs_own["lower"] > 0,
             3: vs_cheap["reduction"] > 0 and vs_cheap["lower"] > 0,
             4: not any(h["harmed"] for h in at_60.values()),
             5: not any(h["harmed"] for h in at_80.values())}
    return {"vs_60": vs_60, "vs_own": vs_own, "vs_cheap": vs_cheap, "harms_60": at_60, "harms_80": at_80,
            "share_change_80": share_change, "owner_decides": abs(share_change) > OWNER_SHARE_CHANGE,
            "rules": rules}


def outcome(result, needed, counts, min_days) -> str:
    days, airports, blocked = counts
    if days < min_days or airports < MIN_STATIONS or blocked < MIN_BLOCKED:
        return "INCONCLUSIVE"
    if all(result["rules"][n] for n in needed):
        return "PASS"
    gain = result["vs_60"]
    return "WEAK" if gain["reduction"] > 0 and gain["lower"] > 0 else "NOT PASSED"


def counts_of(units, truth):
    return int(len(np.unique(units["date"]))), int(len(np.unique(units["station"]))), int(truth.sum())


def score(units, truth, own_line, min_days):
    """Both fixes on one set of units."""
    own = units["glob"] >= own_line
    counts = counts_of(units, truth)
    out = {"days": counts[0], "airports": counts[1], "blocked": counts[2], "units": int(len(truth))}
    for name in FIXES:
        result = judge(truth, units[name], units["today"], own, units["cheap"], units["event"], units["date"])
        result["outcome"] = outcome(result, FIXES[name], counts, min_days)
        out[name] = result
    return out


def next_step(lead2, cause_json) -> str:
    if lead2["blend"]["outcome"] == "PASS":
        return "the blend passes: January, then a build plan beside low-cloud-blend-rescue-plan.md"
    if lead2["cheap"]["outcome"] == "PASS":
        return "only the cheap fix passes: January, then a small plan"
    if cause_json is None:
        return "neither passes: what follows depends on question 1 (run cause)"
    if cause_json["model_change_main"]:
        return ("neither passes and the model change is the main cause: nothing changes in the ratings; the owner "
                "decides whether two-day stars should say they are less settled")
    return "neither passes and the model change is not the main cause: recorded and closed"


# ---------------------------------------------------------------- the report


def rule_lines(score_, name, verdict):
    r, needed = score_[name], FIXES[name]
    word = {n: ("met" if r["rules"][n] else "NOT met") + ("" if n in needed else ", not asked of this fix")
            for n in r["rules"]}
    a, b, c = r["vs_60"], r["vs_own"], r["vs_cheap"]
    head = f"#### {NAMES[name].capitalize()}" + (f": **{r['outcome']}**" if verdict else " (no verdict)")
    out = [head, "",
           f"- Rule 1 ({word[1]}): {a['wrong']} wrong calls against {a['baseline_wrong']} for today's number at 60 "
           f"({bs.pct(a['reduction'])} fewer, needs {bs.pct(MIN_REDUCTION)}; 95% lower bound {bs.pct(a['lower'])})."]
    if name == "blend":
        out += [f"- Rule 2 ({word[2]}): against today's number at its own line, {b['baseline_wrong']} "
                f"({bs.pct(b['reduction'])} fewer; lower bound {bs.pct(b['lower'])}).",
                f"- Rule 3 ({word[3]}): against the cheap fix, {c['baseline_wrong']} ({bs.pct(c['reduction'])} "
                f"fewer; lower bound {bs.pct(c['lower'])})."]
    out += [f"- Rule 4 ({word[4]}): harm against today's number at 60.",
            f"- Rule 5 ({word[5]}): harm at the live line of {LIVE_LINE}. Share stood down changes by "
            f"{r['share_change_80']:+.2f} points" + (
                f": more than {OWNER_SHARE_CHANGE:g}, the owner decides before any build." if r["owner_decides"]
                else "."), "",
            "| Check | Extra errors | 95% bound of extra | Harm |", "|---|---|---|---|"]
    for label, harms in (("at 60", r["harms_60"]), (f"at {LIVE_LINE}", r["harms_80"])):
        out += [f"| {n} {label} | {h['extra']} | {h['lower']:.0f} | {'YES' if h['harmed'] else 'no'} |"
                for n, h in harms.items()]
    return out + [""]


def score_lines(title, score_, verdict):
    out = [f"### {title}", "", f"Days {score_['days']}, airports {score_['airports']}, units {score_['units']}, "
           f"blocked units {score_['blocked']}.", ""]
    for name in FIXES:
        out += rule_lines(score_, name, verdict)
    return out


def promise_lines(units, truth):
    """Of slots called open two days ahead: truly open, and still open on the 2 km model next day."""
    out = ["### Does a promise hold?", "",
           "| Number | Called open | Truly open | With the 2 km model next day | Still open on it | Average error |",
           "|---|---|---|---|---|---|"]
    for name in NAMES:
        open_ = ~calls(units, name)
        next_day = open_ & units["u1_ok"]
        share = lambda flags, base: bs.pct(flags[base].mean()) if base.any() else "-"  # noqa: E731
        error = np.abs(units[name] - 100 * truth).mean()
        out.append(f"| {NAMES[name]} | {int(open_.sum())} | {share(~truth, open_)} | {int(next_day.sum())} "
                   f"| {share(units['u1'] <= OPEN_LINE, next_day)} | {error:.1f} |")
    return out + [""]


def alone_lines(units, truth, lines):
    out = ["### Each model alone, as it is", "",
           "| Model | Wrong at 60 | Own line (tuning) | Wrong at it | Average error |", "|---|---|---|---|---|"]
    for model in tc.BLEND:
        v = units[model]
        out.append(f"| {model} | {bs.pct(((v > OPEN_LINE) != truth).mean())} | {lines[model]:g} "
                   f"| {bs.pct(((v >= lines[model]) != truth).mean())} | {np.abs(v - 100 * truth).mean():.1f} |")
    return out + [""]


def group_lines(title, units, truth, groups):
    out = [f"### {title}", "", "| Group | Units | Blocked | Today wrong | Cheap wrong | Blend wrong |",
           "|---|---|---|---|---|---|"]
    for label, mask in groups:
        n = int(mask.sum())
        if n:
            out.append(f"| {label} | {n} | {bs.pct(truth[mask].mean())} | " + " | ".join(
                bs.pct((calls(units, name) != truth)[mask].mean()) for name in NAMES) + " |")
    return out + [""]


def scored_units(window, data, seen, lead, first, last, frozen, variant=tc.MAIN):
    units = lead_units(window, data, seen, lead, first, last, variant)
    return translate(subset(units, units["has"]), frozen)


def report_body(window, data, seen, choice, first, last, min_days, eligible=tuple(FIXES)):
    """(lead 2 score, text) for the verdict and everything shown beside it. Only ``eligible`` fixes may PASS."""
    text, scores = [], {}
    for lead in (2, 3):
        frozen = choice["leads"][str(lead)]
        start = max(first, tc.FIRST_TUNING[lead])
        units = scored_units(window, data, seen, lead, start, last, frozen)
        truth = units["low"]
        scores[lead] = score(units, truth, frozen["own_line"], min_days)
        for name in FIXES:
            if lead == VERDICT_LEAD and name not in eligible and scores[lead][name]["outcome"] == "PASS":
                scores[lead][name]["outcome"] = NO_VERDICT
        title = "Two days ahead (T+2): the verdict" if lead == VERDICT_LEAD else "Three days ahead (T+3): shown only"
        text += ["## " + title, ""] + dropped_lines("Dropped units", dropped_counts(window, data, seen, lead, start,
                                                                                   last)) + [""]
        text += score_lines("The rules", scores[lead], lead == VERDICT_LEAD)
        text += ["### Shown, unable to change the verdict", ""] if lead == VERDICT_LEAD else []
        text += promise_lines(units, truth) + alone_lines(units, truth, frozen["model_lines"])
        where = regions(units["station"])
        text += group_lines("By region", units, truth, [(r, where == r) for r in bs.REGIONS])
        text += group_lines("By event", units, truth, [(e, units["event"] == e) for e in bs.EVENTS])
        fog_free = subset(units, ~np.isnan(units["low_no_fog"]))
        text += score_lines("Without fog", score(fog_free, fog_free["low_no_fog"] == 1, frozen["own_line_no_fog"],
                                                 min_days), False)
        fixed = scored_units(window, data, seen, lead, start, last, frozen, tc.FIXED)
        text += score_lines("A fixed 02:50 look (same tables and lines)",
                            score(fixed, fixed["low"], frozen["own_line"], min_days), False)
    return scores[VERDICT_LEAD], text


NO_VERDICT = "NO VERDICT (did not pass in autumn)"


def read_cause(window):
    path = window.file("cause.json")
    if not os.path.exists(path):
        return None
    with open(path) as fh:
        return json.load(fh)


def verdict_summary(lead2):
    return (f"**Blend: {lead2['blend']['outcome']}. Cheap fix: {lead2['cheap']['outcome']}.**")


def run_test(window=None):
    window = window or tc.load_window()
    md, js = window.file("result.md"), window.file("result.json")
    if os.path.exists(md) or os.path.exists(js):
        raise SystemExit("result.md exists: the test days are scored once")
    choice = load_choice(window)
    if read_cause(window) is None or not os.path.exists(window.file("cause.md")):
        raise SystemExit("no cause.md: question 1 is answered (run cause) before the test days are scored")
    data = forecasts(window)
    assert_no_2km(window, data)
    first = splits(window, VERDICT_LEAD)["test"][0]
    lead2, body = report_body(window, data, observed(window), choice, first, window.last, MIN_TEST_DAYS)
    step = next_step(lead2, read_cause(window))
    text = ["# Low cloud two days ahead: questions 2 and 3", "",
            f"Test days {first} to {window.last}. Bootstrap {DRAWS} draws of {bs.BLOCK_DAYS}-day blocks, seed "
            f"{SEED}.", "", verdict_summary(lead2), "", f"Next (plan section 6): {step}.", ""]
    text += body + run_start_lines(window)
    text += ["", "## Inputs", ""] + [f"- {n}: sha256 {h}" for n, h in sorted(choice["hashes"].items())]
    write_new(md, "\n".join(text) + "\n")
    write_json(js, {"blend": lead2["blend"]["outcome"], "cheap": lead2["cheap"]["outcome"],
                    "choice_sha256": bs.sha(window.file("choice.json"))})
    print("\n".join(text))
    return lead2


# ---------------------------------------------------------------- January


def january_last(window, data, seen):
    """1 to 28 January if that meets the minimums; else to the extended end; else ask for the extension."""
    for last in (tc.JANUARY_LAST, window.last):
        if window.last < last:
            break
        units = lead_units(window, data, seen, VERDICT_LEAD, tc.JANUARY_FIRST, last)
        units = subset(units, units["has"])
        days, airports, blocked = counts_of(units, units["low"])
        if days >= MIN_JANUARY_DAYS and airports >= MIN_STATIONS and blocked >= MIN_BLOCKED:
            return last
    if window.last < tc.JANUARY_EXTENDED:
        raise SystemExit("short of the January minimums: extend once to 11 February (--extended), then rerun")
    return window.last


def run_january(window=None, frozen=None):
    """``frozen`` is the autumn window holding choice.json and result.json; nothing is fitted here."""
    window = window or tc.load_window(january=True)
    frozen = frozen or tc.load_window()
    md = window.file("result.md")
    if os.path.exists(md):
        raise SystemExit("january/result.md exists: January is scored once")
    result_json = frozen.file("result.json")
    if not os.path.exists(result_json):
        raise SystemExit("no autumn result: January follows a pass only")
    with open(result_json) as fh:
        autumn = json.load(fh)
    if "PASS" not in (autumn["blend"], autumn["cheap"]):
        raise SystemExit("neither fix passed: January is not scored")
    if bs.sha(frozen.file("choice.json")) != autumn["choice_sha256"]:
        raise SystemExit("choice.json changed since the autumn result: tables and lines are frozen")
    with open(frozen.file("choice.json")) as fh:
        choice = json.load(fh)
    data = forecasts(window)
    assert_no_2km(window, data)
    seen = observed(window)
    last = january_last(window, data, seen)
    passed = tuple(name for name in FIXES if autumn[name] == "PASS")
    lead2, body = report_body(window, data, seen, choice, tc.JANUARY_FIRST, last, MIN_JANUARY_DAYS, passed)
    text = ["# Low cloud two days ahead: January", "",
            f"Events {tc.JANUARY_FIRST} to {last}. Tables and lines frozen from the autumn tuning days; no refit. "
            f"Bootstrap {DRAWS} draws of {bs.BLOCK_DAYS}-day blocks, seed {SEED}.", "", verdict_summary(lead2), "",
            f"Autumn: blend {autumn['blend']}, cheap fix {autumn['cheap']}.", ""] + body + run_start_lines(window)
    text += ["", "## Inputs", ""] + [f"- {n}: sha256 {h}" for n, h in sorted(hashes(window).items())]
    text += [f"- choice.json: sha256 {autumn['choice_sha256']}"]
    write_new(md, "\n".join(text) + "\n")
    print("\n".join(text))
    return lead2


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("step", choices=["tune", "stats", "cause", "test"])
    p.add_argument("--january", action="store_true", help="test or stats on the January days")
    a = p.parse_args(argv)
    if a.january and a.step in ("tune", "cause"):
        p.error("January is scored with the frozen tables: only test and stats take --january")
    if a.step == "test":
        run_january() if a.january else run_test()
    elif a.step == "stats":
        stats(tc.load_window(a.january))
    else:
        {"tune": tune, "cause": cause}[a.step]()


if __name__ == "__main__":
    sys.exit(main())
