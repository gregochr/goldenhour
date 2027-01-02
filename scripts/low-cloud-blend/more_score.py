"""M3: the scorer for docs/engineering/low-cloud-more-models-plan.md, sections 3 to 6.

``tune``    each candidate's table onto today's scale, from the tuning days' forecasts alone: data-more/tables.json.
``power``   forecasts alone, choosing days: how many calls each candidate changes against "Now": data-more/power.json.
``choose``  section 4's rule, once: data-more/choice.json and choice.md. ``--rehearse`` runs the same path on
            shuffled (fake) truth and writes nothing.
``prove``   the chosen candidate against "Now" on 42 days of 2027, once: data-more/proof/result.md.

"tune" and "power" open no observation file. The method is Part A's, by its own code (cone_score, blend_score).

What ``prove`` reads, collected by M4 into data-more/proof/ (forecasts and observations never in one file):

- ``forecasts.csv.gz``      the columns of data-cone/forecasts.csv.gz (the four current models, ukmo_source)
- ``forecasts_new.csv.gz``  the columns of data-more/forecasts_uk.csv.gz (the new models, made by more_extract's
                            ``assemble``, so AIFS is filled between steps as Open-Meteo does)
- ``observations.csv.gz``   cone_observe.HEADER, one row for every station, date and event, reports or not

Each must hold every station, date, event (and look) of the window, blank cells allowed. M4 downloads the
airport reports only once, when 50 airports hold the last day (plan section 5); this step does not check that.
"""
from __future__ import annotations

import argparse
import collections
import json
import os
import random
import sys
from datetime import date, timedelta

import numpy as np

import blend_score as bs
import common
import cone_common as cc
import cone_observe
import cone_score as cs
import fresh
import more_common as mc

NOW = ["ukmo", "icon", "arpege", "ecmwf"]
A_MODELS = ["ukmo", "icon", "arpege", "ecmwf9"]
CANDIDATES = {"A": A_MODELS, "B": NOW + ["dmi"], "C": NOW + ["aifs"], "D": A_MODELS + ["dmi"],
              "E": A_MODELS + ["dmi", "aifs"]}
NEEDED = sorted({m for models in CANDIDATES.values() for m in models} | set(NOW))  # when choosing
SHOWN = {**{f"{m} alone": [m] for m in mc.ALL_MODELS}, "Now + AIGFS": NOW + ["aigfs"]}

MIN_CUT_PERCENT = 3  # a candidate must make at least this share fewer wrong calls than "Now"
STEP_PERCENT = 98  # a bigger size replaces the holder at no more than this share of the holder's wrong calls
PROOF_FIRST, PROOF_LENGTH = date(2027, 1, 1), 42
PROOF_MIN_DAYS, PROOF_MIN_AIRPORTS, PROOF_MIN_BLOCKED = 34, 50, 500
REHEARSAL_SEED = 20270101
FORMS = {"all": "the blend decides everything", "rescue": "rescue only (stood down if both say so)"}
BANNER = "REHEARSAL ON FAKE TRUTH (reports shuffled between units). NOT A RESULT. Nothing is written."
EVERYTHING = "Next: plan to use the blend for everything."
LET_BACK = "Next: plan to use it only to let slots back in."
CODE = ["more_score.py", "cone_score.py", "blend_score.py", "cone_common.py"]


def out(*parts):
    return os.path.join(mc.DATA_MORE, *parts)


def proof(name):
    return out("proof", name)


def stations():
    return cc.stations()


def now_tables():
    """Part A's frozen tables for "Now", checked against the sha256 pinned in the fresh-days plan."""
    return fresh.load_choice()


def forecast_inputs():
    return {"data-cone/forecasts.csv.gz": os.path.join(cc.DATA_CONE, "forecasts.csv.gz"),
            "data-more/forecasts_uk.csv.gz": out("forecasts_uk.csv.gz"),
            "data-cone/choice.json": fresh.CHOICE, "data/stations.csv": fresh.STATIONS}


def observation_path():
    return os.path.join(cc.DATA_CONE, "observations.csv.gz")


def hashes(paths):
    return {name: bs.sha(path) for name, path in paths.items()}


def changed(recorded, paths):
    return sorted(name for name, path in paths.items() if recorded.get(name) != bs.sha(path))


# ---------------------------------------------------------------- forecasts


def mean(values):
    """Equal mean of n whole percents along the last axis, rounded half up."""
    values = np.asarray(values)
    n = values.shape[-1]
    return (2 * values.sum(axis=-1) + n) // (2 * n)


def joined(current, new):
    """Rows of the two forecast tables joined on station, date, event and look."""
    key = lambda r: (r["station"], r["date"], r["event"], r["look"])  # noqa: E731
    others = {key(r): r for r in common.read_csv_gz(new)}
    rows = common.read_csv_gz(current)
    if len(rows) != len(others) or any(key(r) not in others for r in rows):
        raise SystemExit("the two forecast tables do not hold the same units")
    return [{**r, **others[key(r)]} for r in rows]


def present(row, models) -> bool:
    return all(row.get(f"{m}_{p}", "") != "" for m in models for p in cc.POINTS)


def arrays(rows):
    """Labels and {model: [unit, point]}; a model with any blank point is -1 there."""
    f = {k: np.array([r[k] for r in rows], dtype=str) for k in ("station", "date", "event", "look")}
    f["values"] = {}
    for m in mc.ALL_MODELS:
        if rows and f"{m}_c1" in rows[0]:
            f["values"][m] = np.array([[int(r[f"{m}_{p}"]) if present(r, [m]) else -1 for p in cc.POINTS]
                                       for r in rows])
    return f


def has(f, models):
    """Which units hold every one of these models."""
    mask = np.ones(len(f["date"]), bool)
    for m in models:
        mask &= (f["values"][m] >= 0).all(axis=1) if m in f["values"] else False
    return mask


def take(f, mask):
    return {k: ({m: v[mask] for m, v in value.items()} if k == "values" else value[mask]) for k, value in f.items()}


def numbers(f, models):
    """The set's cone (integer mean of three points, rounded down) and far point, before translation."""
    point = mean(np.stack([f["values"][m] for m in models], axis=-1))
    return {"blend": cc.cone_of(*point[:, :3].T), "blend_far": point[:, 3]}


def translated(f, models, table):
    """(today's scale at the cone, at the far point)."""
    units = cs.translate(numbers(f, models), {"table_cone": table["cone"], "table_far": table["far"]})
    return units["new"], units["new_far"]


def met(f):
    u = numbers(f, ["ukmo"])
    return u["blend"], u["blend_far"]


def now_table():
    choice = now_tables()
    return {"cone": choice["table_cone"], "far": choice["table_far"]}


# ---------------------------------------------------------------- tune


def split_rows(tuning: bool):
    rows = joined(os.path.join(cc.DATA_CONE, "forecasts.csv.gz"), out("forecasts_uk.csv.gz"))
    first_choosing = (common.LAST_TUNING_DAY + timedelta(days=1)).isoformat()
    low, high = ((common.FIRST_DAY.isoformat(), common.LAST_TUNING_DAY.isoformat()) if tuning
                 else (first_choosing, cc.LAST_DAY.isoformat()))
    return [r for r in rows if low <= r["date"] <= high and present(r, NEEDED)]


def tune():
    if os.path.exists(out("choice.json")):
        raise SystemExit("data-more/choice.json exists: the candidate is chosen, no table is re-fitted")
    now_tables()  # the pinned files
    f = arrays(split_rows(tuning=True))
    tables, rows = {}, {}
    for name, models in {**CANDIDATES, **SHOWN}.items():
        sub = take(f, has(f, models))
        blend, own = numbers(sub, models), numbers(sub, ["ukmo"])
        tables[name] = {"cone": cs.fit_table(blend["blend"], own["blend"]),
                        "far": cs.fit_table(blend["blend_far"], own["blend_far"])}
        rows[name] = int(len(sub["date"]))
    result = {"tables": tables, "rows": rows, "days": int(len(np.unique(f["date"]))),
              "hashes": hashes(forecast_inputs())}
    with open(out("tables.json") + ".tmp", "w") as fh:
        json.dump(result, fh, sort_keys=True)
    os.replace(out("tables.json") + ".tmp", out("tables.json"))
    print(f"tables.json written: {len(tables)} tables, {len(f['date'])} tuning rows, {result['days']} days")
    return result


def load_tables():
    if not os.path.exists(out("tables.json")):
        raise SystemExit("no tables.json: run tune first")
    with open(out("tables.json")) as fh:
        result = json.load(fh)
    stale = changed(result["hashes"], forecast_inputs())
    if stale:
        raise SystemExit(f"input files changed since tune: {', '.join(stale)}")
    return result["tables"]


# ---------------------------------------------------------------- power


def rescue(own, new):
    """Stood down only if the Met Office cone and the set are both over 60."""
    return (own > cs.BLOCKED) & (new > cs.BLOCKED)


def changes(own, now, cand):
    """Calls changed against "Now" in both forms."""
    a, b = now > cs.BLOCKED, cand > cs.BLOCKED
    ra, rb = rescue(own, now), rescue(own, cand)
    return {"all: let back in": int((a & ~b).sum()), "all: newly stood down": int((b & ~a).sum()),
            "all: changed": int((a != b).sum()), "rescue: let back in": int((ra & ~rb).sum()),
            "rescue: newly stood down": int((rb & ~ra).sum()), "rescue: changed": int((ra != rb).sum())}


def power():
    tables = load_tables()
    f = arrays(split_rows(tuning=False))
    own = met(f)[0]
    now = translated(f, NOW, now_table())[0]
    result = {"units": int(len(own)), "days": int(len(np.unique(f["date"]))),
              "now_stood_down": int((now > cs.BLOCKED).sum()),
              "now_stood_down_rescue": int(rescue(own, now).sum()),
              "candidates": {c: changes(own, now, translated(f, m, tables[c])[0]) for c, m in CANDIDATES.items()}}
    with open(out("power.json"), "w") as fh:
        json.dump(result, fh, indent=1, sort_keys=True)
    columns = list(next(iter(result["candidates"].values())))
    print(f"{result['units']} units on {result['days']} days (before missing reports). Now stands down "
          f"{result['now_stood_down']}, in rescue form {result['now_stood_down_rescue']}.")
    print("| Candidate | " + " | ".join(columns) + " |\n|" + "---|" * (len(columns) + 1))
    for c, row in result["candidates"].items():
        print(f"| {c} | " + " | ".join(str(row[k]) for k in columns) + " |")
    return result


# ---------------------------------------------------------------- the choosing rule


def decide(counts):
    """Section 4. ``counts``: {name: (wrong calls, wrong calls in rescue form)} for "Now" and A to E.

    Returns (candidate or None, {candidate: reasons it was dropped}, the steps taken).
    """
    now, now_rescue = counts["Now"]
    dropped, steps = {}, []
    for name in CANDIDATES:
        wrong, wrong_rescue = counts[name]
        reasons = []
        if now == 0 or 100 * wrong > (100 - MIN_CUT_PERCENT) * now:
            reasons.append(f"fewer than {MIN_CUT_PERCENT}% fewer wrong calls")
        if wrong_rescue >= now_rescue:
            reasons.append("no fewer in rescue form")
        if reasons:
            dropped[name] = reasons
    left = [c for c in CANDIDATES if c not in dropped]
    holder = None
    for size in sorted({len(CANDIDATES[c]) for c in left}):
        best = min((c for c in left if len(CANDIDATES[c]) == size), key=lambda c: (counts[c][0], c))
        if holder is None:
            holder = best
            steps.append(f"{best} is the best of the smallest size left ({size} models)")
        elif 100 * counts[best][0] <= STEP_PERCENT * counts[holder][0]:
            steps.append(f"{best} ({size} models) replaces {holder}: {counts[best][0]} is at most "
                         f"{STEP_PERCENT}% of {counts[holder][0]}")
            holder = best
        else:
            steps.append(f"{best} ({size} models) does not replace {holder}: {counts[best][0]} is over "
                         f"{STEP_PERCENT}% of {counts[holder][0]}")
    if holder is None:
        steps.append("no gain worth its cost was shown")
    return holder, dropped, steps


# ---------------------------------------------------------------- units with truth


def seen_of(rows):
    """{(station, date, event): (low, low without fog or None)} for usable reports."""
    found = {}
    for r in rows:
        if r["status"] == "ok":
            nofog = None if str(r["low_no_fog"]) == "" else str(r["low_no_fog"]) == "1"
            found[(r["station"], r["date"], r["event"])] = (str(r["low"]) == "1", nofog)
    return found


def choosing_only(seen):
    first = (common.LAST_TUNING_DAY + timedelta(days=1)).isoformat()
    return {k: v for k, v in seen.items() if first <= k[1] <= cc.LAST_DAY.isoformat()}


def shuffled(seen, seed=REHEARSAL_SEED):
    """The same reports handed to other units: fake truth for a rehearsal."""
    keys = sorted(seen)
    values = [seen[k] for k in keys]
    random.Random(seed).shuffle(values)
    return dict(zip(keys, values))


def with_truth(f, seen):
    keys = list(zip(f["station"].tolist(), f["date"].tolist(), f["event"].tolist()))
    keep = np.array([k in seen for k in keys], bool)
    units = take(f, keep)
    kept = [k for k, good in zip(keys, keep) if good]
    units["low"] = np.array([seen[k][0] for k in kept], bool)
    units["low_no_fog"] = np.array([np.nan if seen[k][1] is None else float(seen[k][1]) for k in kept])
    return units


def irish_rows():
    """Observation rows at the Irish viewpoints, by the existing reader of the 2026 station files."""
    views = common.read_csv_gz(out("viewpoints_ie.csv.gz"))
    folder = mc.CACHE_MORE + os.sep + "obs"
    os.makedirs(folder, exist_ok=True)
    judged, rows = {}, []
    for view in views:
        sid = view["station"]
        if sid not in judged:
            path = os.path.join(folder, f"GHCNh_{sid}_2026.psv")
            if not os.path.exists(path):
                path = fresh.download_station(sid, 2026, folder)
            judged[sid] = cone_observe.judged_reports(path) if path else []
        rows.append(cone_observe.row_for(view, judged[sid]))
    return [dict(zip(cone_observe.HEADER, row)) for row in rows]


# ---------------------------------------------------------------- the choose report


def calls_of(units, tables, exempt=False):
    """{name: (stood down by the set, stood down in rescue form)} for "Now" and A to E."""
    own, own_far = met(units)
    own_call = cs.with_exemption(own, own_far) if exempt else own > cs.BLOCKED
    result = {}
    for name, models in {"Now": NOW, **CANDIDATES}.items():
        near, far = translated(units, models, now_table() if name == "Now" else tables[name])
        call = cs.with_exemption(near, far) if exempt else near > cs.BLOCKED
        result[name] = (call, own_call & call)
    return result


def counts_of(truth, calls, mask=None):
    mask = np.ones(len(truth), bool) if mask is None else mask
    return {name: (int((a != truth)[mask].sum()), int((r != truth)[mask].sum())) for name, (a, r) in calls.items()}


def cut(wrong, base):
    return bs.pct(1 - wrong / base) if base else "n/a"


def count_table(counts, dropped=None):
    now, now_rescue = counts["Now"]
    head = ["Set", "Wrong calls", "Fewer than Now", "Wrong, rescue form", "Fewer than Now"]
    head += [] if dropped is None else ["Dropped because"]
    lines = ["| " + " | ".join(head) + " |", "|" + "---|" * len(head)]
    for name, (wrong, wrong_rescue) in counts.items():
        row = [name, str(wrong), "" if name == "Now" else cut(wrong, now), str(wrong_rescue),
               "" if name == "Now" else cut(wrong_rescue, now_rescue)]
        row += [] if dropped is None else [", ".join(dropped.get(name, []))]
        lines.append("| " + " | ".join(row) + " |")
    return lines


def group_table(units, calls):
    region = {s["id"]: bs.region(s["lat"], s["lon"]) for s in stations()}
    where = np.array([region[s] for s in units["station"]], dtype=str)
    groups = [(k, units["look"] == k) for k in bs.LOOKS] + [(k, units["event"] == k) for k in bs.EVENTS]
    groups += [(r, where == r) for r in bs.REGIONS]
    lines = ["| Group | Units | " + " | ".join(calls) + " |", "|---|---|" + "---|" * len(calls)]
    for label, mask in groups:
        if mask.any():
            counts = counts_of(units["low"], calls, mask)
            lines.append(f"| {label} | {int(mask.sum())} | " + " | ".join(f"{w} / {r}" for w, r in counts.values())
                         + " |")
    return lines


def disagreement_table(units, calls, chosen):
    cones = np.stack([numbers(units, [m])["blend"] for m in NOW])
    spread = np.ptp(cones, axis=0)
    names = ["Now"] + ([chosen] if chosen else [])
    lines = ["| Spread between Now's four cones | Units | " + " | ".join(f"{n} wrong" for n in names) + " |",
             "|---|---|" + "---|" * len(names)]
    for label, mask in (("under 20 points", spread < 20), ("20 to 49", (spread >= 20) & (spread < 50)),
                        ("50 and over", spread >= 50)):
        if mask.any():
            lines.append(f"| {label} | {int(mask.sum())} | "
                         + " | ".join(bs.pct((calls[n][0] != units['low'])[mask].mean()) for n in names) + " |")
    return lines


def shown_table(units, tables):
    now = translated(units, NOW, now_table())[0]
    own = met(units)[0]
    lines = ["| Set | Units | Wrong | Now's wrong, same units | Wrong, rescue form | Now's, rescue form |",
             "|---|---|---|---|---|---|"]
    for name, models in SHOWN.items():
        mask = has(units, models)
        sub, truth = take(units, mask), units["low"][mask]
        if not len(truth):
            continue
        near = translated(sub, models, tables[name])[0]
        lines.append(f"| {name} | {len(truth)} | {int(((near > cs.BLOCKED) != truth).sum())} | "
                     f"{int(((now[mask] > cs.BLOCKED) != truth).sum())} | "
                     f"{int((rescue(own[mask], near) != truth).sum())} | "
                     f"{int((rescue(own[mask], now[mask]) != truth).sum())} |")
    return lines


def irish_lines(tables, rehearsal: bool):
    title = ["", "## Irish airports, scored apart (decide nothing)", ""]
    try:
        seen = seen_of(irish_rows())
    except (OSError, ValueError) as err:
        return title + [f"Left out: their reports could not be read ({type(err).__name__}: {err})."]
    rows = common.read_csv_gz(out("forecasts_ie.csv.gz"))
    first = (common.LAST_TUNING_DAY + timedelta(days=1)).isoformat()
    f = arrays([r for r in rows if first <= r["date"] <= cc.LAST_DAY.isoformat() and present(r, NEEDED)])
    units = with_truth(f, shuffled(choosing_only(seen)) if rehearsal else seen)
    if not len(units["low"]):
        return title + ["No usable unit."]
    counts = counts_of(units["low"], calls_of(units, tables))
    return title + [f"Units {len(units['low'])}, blocked {int(units['low'].sum())}.", ""] + count_table(counts)


def choose_report(units, tables, rehearsal: bool):
    truth = units["low"]
    calls = calls_of(units, tables)
    counts = counts_of(truth, calls)
    chosen, dropped, steps = decide(counts)
    text = ["# More models in the low-cloud blend: the choice", ""]
    if rehearsal:
        text += [f"**{BANNER}**", ""]
    text += [f"**Chosen: {chosen or 'none'}.**", "",
             f"Days {len(np.unique(units['date']))}, airports {len(np.unique(units['station']))}, units "
             f"{len(truth)}, blocked units {int(truth.sum())}.", ""]
    text += count_table(counts, dropped) + [""] + [f"- {s}" for s in steps]
    text += ["", "## Shown, but deciding nothing", "", "### Each model alone, and Now with AIGFS", ""]
    text += shown_table(units, tables)
    text += ["", "### By look, event and region (wrong calls / wrong calls in rescue form)", ""]
    text += group_table(units, calls)
    nofog = take({k: v for k, v in units.items() if k not in ("low", "low_no_fog")},
                 ~np.isnan(units["low_no_fog"]))
    nofog_truth = units["low_no_fog"][~np.isnan(units["low_no_fog"])] == 1
    text += ["", "### Without fog", ""] + count_table(counts_of(nofog_truth, calls_of(nofog, tables)))
    text += ["", "### With the thin-strip exemption on both sides", ""]
    text += count_table(counts_of(truth, calls_of(units, tables, exempt=True)))
    text += ["", "### Disagreement", ""] + disagreement_table(units, calls, chosen)
    return chosen, counts, steps, text


def choose_inputs():
    """Every file a choice depends on; ``prove`` checks them all again."""
    inputs = forecast_inputs()
    inputs["data-cone/observations.csv.gz"] = observation_path()
    inputs["data-more/tables.json"] = out("tables.json")
    inputs.update({name: os.path.join(common.HERE, name) for name in CODE})
    return inputs


def choose(rehearse: bool = False):
    if not rehearse and any(os.path.exists(out(n)) for n in ("choice.json", "choice.md")):
        raise SystemExit("data-more/choice.json or choice.md exists: the candidate is chosen once")
    tables = load_tables()
    seen = seen_of(common.read_csv_gz(observation_path()))
    units = with_truth(arrays(split_rows(tuning=False)), shuffled(choosing_only(seen)) if rehearse else seen)
    chosen, counts, steps, text = choose_report(units, tables, rehearse)
    text += irish_lines(tables, rehearse)
    if rehearse:
        print("\n".join(text + ["", BANNER]))
        return chosen
    record = {"candidate": chosen, "models": CANDIDATES.get(chosen), "table": tables.get(chosen),
              "counts": counts, "steps": steps, "units": int(len(units["low"])),
              "days": int(len(np.unique(units["date"]))), "hashes": hashes(choose_inputs())}
    text += ["", "## Inputs", ""] + [f"- {n}: sha256 {h}" for n, h in sorted(record["hashes"].items())]
    with open(out("choice.md"), "x") as fh:
        fh.write("\n".join(text) + "\n")
    with open(out("choice.json"), "x") as fh:
        json.dump(record, fh, indent=1, sort_keys=True)
    print("\n".join(text))
    return chosen


# ---------------------------------------------------------------- prove


def load_choice():
    if not os.path.exists(out("choice.json")):
        raise SystemExit("no data-more/choice.json: run choose first")
    with open(out("choice.json")) as fh:
        choice = json.load(fh)
    if not choice.get("candidate"):
        raise SystemExit("no candidate was chosen: the 2027 days are not used")
    stale = changed(choice["hashes"], choose_inputs())
    if stale:
        raise SystemExit(f"files changed since choose: {', '.join(stale)}")
    if choice["table"] != load_tables()[choice["candidate"]] or choice["models"] != CANDIDATES[choice["candidate"]]:
        raise SystemExit("choice.json does not hold the candidate's own models and table")
    return choice


def january_form():
    """The form January's result for the four-model blend allows; refuses without one."""
    path = fresh.fresh("result.md")
    if not os.path.exists(path):
        raise SystemExit("no data-fresh/result.md: January's marks are scored first")
    with open(path) as fh:
        text = fh.read()
    verdict = text.split("## Shown", 1)[0]
    if "Not enough data" in verdict:
        raise SystemExit("January ended as not enough data: stop and decide afresh")
    if EVERYTHING in verdict:
        return "all"
    if LET_BACK in verdict:
        return "rescue"
    raise SystemExit("January did not pass the four-model blend: stop and decide afresh")


def window_of(start: date):
    if start < PROOF_FIRST:
        raise SystemExit(f"the proof days start on {PROOF_FIRST} or later")
    return [d.isoformat() for d in common.days(start, start + timedelta(days=PROOF_LENGTH - 1))]


def proof_data(days):
    """(forecast rows, observation rows) of the window, refused unless every unit of it was collected."""
    paths = [proof(n) for n in ("forecasts.csv.gz", "forecasts_new.csv.gz", "observations.csv.gz")]
    missing = [p for p in paths if not os.path.exists(p)]
    if missing:
        raise SystemExit(f"not collected yet: {', '.join(os.path.basename(p) for p in missing)}")
    rows = joined(paths[0], paths[1])
    observations = common.read_csv_gz(paths[2])
    ids = [s["id"] for s in stations()]
    looks = {"sunrise": ("overnight", "evening"), "sunset": ("afternoon", "overnight", "evening")}
    held = {(r["station"], r["date"], r["event"], r["look"]) for r in rows}
    observed = {(r["station"], r["date"], r["event"]) for r in observations}
    short = sum((s, d, e, k) not in held for s in ids for d in days for e in looks for k in looks[e])
    short += sum((s, d, e) not in observed for s in ids for d in days for e in looks)
    if short:
        raise SystemExit(f"the collection does not cover the window: {short} units absent")
    return [r for r in rows if r["date"] in set(days)], observations


def judge_proof(truth, now, cand, units):
    """The three pass conditions and the minimums for one form."""
    region = {s["id"]: bs.region(s["lat"], s["lon"]) for s in stations()}
    north = np.array([region[s] == "north" for s in units["station"]], bool)
    part_a = cs.judge(truth, now, cand, now, units["event"], units["look"], units["date"])
    names, day_index = np.unique(units["date"], return_inverse=True)
    harms = dict(part_a["harms"])
    harms["north of England"] = bs.harm((cand != truth) & north, (now != truth) & north, day_index,
                                        bs.day_weights(len(names)))
    gain = part_a["vs_60"]
    conditions = {1: gain["reduction"] >= MIN_CUT_PERCENT / 100 - 1e-12, 2: gain["lower"] > 0,
                  3: not any(h["harmed"] for h in harms.values())}
    size = {"days": int(len(names)), "airports": int(len(np.unique(units["station"]))),
            "blocked units": int(truth.sum())}
    if (size["days"] < PROOF_MIN_DAYS or size["airports"] < PROOF_MIN_AIRPORTS
            or size["blocked units"] < PROOF_MIN_BLOCKED):
        outcome = "not enough data"
    else:
        outcome = "PASS" if all(conditions.values()) else "not passed"
    return {"gain": gain, "harms": harms, "conditions": conditions, "size": size, "outcome": outcome}


def proof_lines(r):
    g, met_ = r["gain"], {k: "met" if v else "NOT met" for k, v in r["conditions"].items()}
    lines = [f"- Condition 1 ({met_[1]}): {g['wrong']} wrong calls against {g['baseline_wrong']} for Now, "
             f"{bs.pct(g['reduction'])} fewer (needs {MIN_CUT_PERCENT}%).",
             f"- Condition 2 ({met_[2]}): one-sided 95% lower bound of the cut {bs.pct(g['lower'])}.",
             f"- Condition 3 ({met_[3]}): harm against Now.", "",
             "| Check | Extra errors | 95% bound of extra | Harm |", "|---|---|---|---|"]
    return lines + [f"| {n} | {h['extra']} | {h['lower']:.0f} | {'YES' if h['harmed'] else 'no'} |"
                    for n, h in r["harms"].items()]


def prove(form: str, start: date = PROOF_FIRST):
    if os.path.exists(proof("result.md")):
        raise SystemExit("data-more/proof/result.md exists: there is no second attempt on these days")
    choice = load_choice()
    allowed = january_form()
    if form != allowed:
        raise SystemExit(f"January allows the form \"{allowed}\", not \"{form}\"")
    days = window_of(start)
    rows, observations = proof_data(days)
    name, models = choice["candidate"], choice["models"]
    needed = sorted(set(NOW) | set(models))  # only these two sets' models
    units = with_truth(arrays([r for r in rows if present(r, needed)]), seen_of(observations))
    own = met(units)[0]
    now = translated(units, NOW, now_table())[0]
    cand = translated(units, models, choice["table"])[0]
    calls = {"all": (now > cs.BLOCKED, cand > cs.BLOCKED), "rescue": (rescue(own, now), rescue(own, cand))}
    results = {k: judge_proof(units["low"], *v, units) for k, v in calls.items()}
    main_result, other = results[form], "rescue" if form == "all" else "all"
    size = main_result["size"]
    text = ["# More models in the low-cloud blend: proof", "",
            f"**{name} against Now: {main_result['outcome']}.** Form that decides: {FORMS[form]}.", "",
            f"Days {days[0]} to {days[-1]}; scored days {size['days']} (needs {PROOF_MIN_DAYS}), airports "
            f"{size['airports']} (needs {PROOF_MIN_AIRPORTS}), units {len(units['low'])}, blocked units "
            f"{size['blocked units']} (needs {PROOF_MIN_BLOCKED}). Bootstrap {bs.DRAWS} draws of "
            f"{bs.BLOCK_DAYS}-day blocks, seed {bs.SEED}.", ""] + proof_lines(main_result)
    text += ["", f"## Shown, deciding nothing: {FORMS[other]}", ""] + proof_lines(results[other])
    inputs = {"data-more/choice.json": out("choice.json"), "data-fresh/result.md": fresh.fresh("result.md")}
    inputs.update({f"data-more/proof/{n}": proof(n)
                   for n in ("forecasts.csv.gz", "forecasts_new.csv.gz", "observations.csv.gz")})
    text += ["", "## Inputs", ""] + [f"- {n}: sha256 {h}" for n, h in sorted(hashes(inputs).items())]
    os.makedirs(os.path.dirname(proof("result.md")), exist_ok=True)
    with open(proof("result.md"), "x") as fh:
        fh.write("\n".join(text) + "\n")
    print("\n".join(text))
    return main_result["outcome"]


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("step", choices=["tune", "power", "choose", "prove"])
    p.add_argument("--rehearse", action="store_true", help="choose only: fake truth, writes nothing")
    p.add_argument("--form", choices=list(FORMS), help="prove only: the form January allows, which decides")
    p.add_argument("--start", type=date.fromisoformat, default=PROOF_FIRST,
                   help="prove only: first proof day, if the merge was late")
    a = p.parse_args(argv)
    if a.rehearse and a.step != "choose":
        p.error("--rehearse belongs to choose")
    if a.step == "prove":
        if not a.form:
            p.error("prove needs --form")
        prove(a.form, a.start)
    elif a.step == "choose":
        choose(a.rehearse)
    else:
        {"tune": tune, "power": power}[a.step]()


if __name__ == "__main__":
    sys.exit(main())
