"""The low-cloud blend on fresh days: docs/engineering/low-cloud-blend-fresh-days-plan.md (marks fixed in advance).

``collect``   forecasts for the fresh days (rerun until it says done); ``--extended`` runs to 11 February.
``observe``   the 2027 airport reports, once, when 50 airports hold the last day.
``counts``    counts only: days, airports, units, flips each way, against the minimums.
``score``     marks 1 to 5, once: data-fresh/result.md.
``rehearse``  the same marks on the old test days (data-cone, already scored); prints, writes nothing.

The method is Part A's, run by its own code: the dates and folders in cone_common are swapped while it runs.
"""
from __future__ import annotations

import argparse
import contextlib
import json
import os
import shutil
import sys
import tempfile
import time
import urllib.error
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

import numpy as np

import blend_score as bs
import common
import cone_common as cc
import cone_extract as ce
import cone_observe
import cone_score as cs
import extract
import omio
import s3

FIRST_DAY, LAST_DAY = date(2027, 1, 1), date(2027, 1, 28)
EXTENDED_LAST_DAY = date(2027, 2, 11)
GIVE_UP_AFTER = date(2027, 3, 15)
DATA_FRESH = os.path.join(common.HERE, "data-fresh")
CACHE_FRESH = os.path.join(common.CACHE, "fresh")
CHOICE = os.path.join(common.HERE, "data-cone", "choice.json")
STATIONS = os.path.join(common.DATA, "stations.csv")
PINNED = {"choice.json": "e4be93a9b20f828c273b6514a8d94b89ea397acfd4a2078aa42783c4ab8d8ba2",
          "stations.csv": "e6e9aab2ee4f4dd230923051fe849dd154e5aaf52ba0b1090d4549f171905469"}
BUDGET_SECONDS = 540

MIN_DAYS, MIN_AIRPORTS, MIN_FLIPS = 24, 50, 200
GATE_AIRPORTS = 50
MIN_GROUP = 30
MIN_REDUCTION, MIN_SHARE, SHARE_FLOOR, GROUP_SHARE = 0.05, 0.60, 0.50, 0.50
NAMED = ["sunrise", "sunset", "north"]  # fewer than MIN_GROUP here and the mark is not met


def today() -> date:
    return datetime.now(timezone.utc).date()


def fresh(name: str) -> str:
    return os.path.join(DATA_FRESH, name)


def read_json(name: str):
    return extract.load_json(fresh(name), None)


def window():
    """(first, last) of the collected days, once collect has finished them."""
    w = read_json("window.json")
    if not w or not w["complete"]:
        raise SystemExit("the forecasts are not collected: run collect until it says done")
    return date.fromisoformat(w["first"]), date.fromisoformat(w["last"])


def refuse_if_scored():
    if os.path.exists(fresh("result.md")):
        raise SystemExit("data-fresh/result.md exists: the fresh days are scored once")


def check_pinned():
    for name, path in (("choice.json", CHOICE), ("stations.csv", STATIONS)):
        if bs.sha(path) != PINNED[name]:
            raise SystemExit(f"{name} does not match the sha256 fixed in the plan")


def load_choice():
    check_pinned()
    with open(CHOICE) as fh:
        return json.load(fh)


@contextlib.contextmanager
def part_a(first: date, last: date, data: str, cache: str):
    """Point Part A's modules at other days and folders, and put them back."""
    names = ("FIRST_DAY", "LAST_DAY", "DATA_CONE", "CACHE_CONE")
    saved = [getattr(cc, n) for n in names]
    for name, value in zip(names, (first, last, data, cache)):
        setattr(cc, name, value)
    try:
        yield
    finally:
        for name, value in zip(names, saved):
            setattr(cc, name, value)


# ---------------------------------------------------------------- collect


def missing_runs(views):
    selector = extract.Selector(cc.CACHE_CONE)
    return [j for j in ce.needed_runs(selector, views) if not os.path.exists(selector.path(*j))]


def missing_hourly(views):
    found = ce.bucket_jobs(extract.Selector(cc.CACHE_CONE), views)
    used = {(init, hour) for (_, hour), (init, _om) in found.items() if init}
    return [j for j in used if not os.path.exists(extract.bucket_path(cc.CACHE_CONE, *j))]


def collect(extended: bool = False):
    refuse_if_scored()
    started = time.time()
    first, last = FIRST_DAY, EXTENDED_LAST_DAY if extended else LAST_DAY
    if today() <= last:
        raise SystemExit(f"{last} has not passed: collect from {last + timedelta(days=1)}")
    prior = read_json("window.json")
    already = bool(prior) and prior["last"] == EXTENDED_LAST_DAY.isoformat()
    if already and not extended:
        raise SystemExit("the days are already extended: use collect --extended")
    if extended and not already and not (read_json("observe.json") and short_of(tally(load_units()))):
        raise SystemExit("--extended is only for when the counts to 28 January fall short (observe, then counts)")
    cache = os.path.join(CACHE_FRESH, last.isoformat())  # grid cells differ by window, so caches do too
    os.makedirs(cache, exist_ok=True)
    os.makedirs(DATA_FRESH, exist_ok=True)
    left = lambda: BUDGET_SECONDS - (time.time() - started)  # noqa: E731
    with part_a(first, last, DATA_FRESH, cache):
        record = {"first": first.isoformat(), "last": last.isoformat(), "complete": False}
        extract.save_json(fresh("window.json"), record)
        for model in cc.MODELS:  # always re-listed: a cached list may predate the last days
            extract.save_json(ce.cache_path(f"runs_{model}.json"),
                              extract.index_model(model, first - timedelta(days=4), last))
        omio.native_coordinates(omio.filesystem(), cache)
        ce.cmd_viewpoints(None)
        views = ce.load_viewpoints()
        for label, step, missing in (("forecast runs", ce.cmd_fetch, missing_runs),
                                     ("Met Office hourly files", ce.cmd_bucket, missing_hourly)):
            if left() > 0:
                step(SimpleNamespace(max_seconds=left()))
            todo = missing(views)
            if todo:
                print(f"NOT done: {len(todo)} {label} remain. Run the same collect command again.")
                return False
        ce.cmd_assemble(None)
        extract.save_json(fresh("window.json"), {**record, "complete": True})
    print(f"done: data-fresh/forecasts.csv.gz for {first} to {last}")
    return True


# ---------------------------------------------------------------- observe


def check_year_boundary(views, first: date):
    """No report from the year before can be within 40 minutes of a first-day UK sunrise or sunset."""
    for v in views:
        if v["date"] == first.isoformat():
            earliest = common.parse_iso(v["event_hour"]) - timedelta(minutes=40)
            assert earliest.year == first.year, "a first-day event could need a report from the year before"


def download_station(sid: str, year: int, folder: str):
    """The station's psv path, or None when the bucket has no file for it."""
    name = f"GHCNh_{sid}_{year}.psv"
    path = os.path.join(folder, name)
    try:
        s3.download("noaa-ghcnh-pds", f"hourly/access/by-year/{year}/psv/{name}", path)
    except urllib.error.HTTPError as err:
        if err.code != 404:
            raise
        return None
    return path


def observe():
    refuse_if_scored()
    first, last = window()
    seen = read_json("observe.json")
    if seen and seen["last"] == last.isoformat():
        raise SystemExit("the airport reports for these days are already downloaded: once only")
    if today() < last + timedelta(days=2):
        raise SystemExit(f"too early: the plan downloads from {last + timedelta(days=2)}")
    if today() > GIVE_UP_AFTER:
        raise SystemExit(f"past {GIVE_UP_AFTER}: under these marks the answer is \"not enough data\"")
    views = common.read_csv_gz(fresh("viewpoints.csv.gz"))
    check_year_boundary(views, first)
    stations = [s["id"] for s in cc.stations()]
    os.makedirs(CACHE_FRESH, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=CACHE_FRESH) as tmp:
        judged = {}
        for sid in stations:
            path = download_station(sid, first.year, tmp)
            judged[sid] = cone_observe.judged_reports(path) if path else []
        holding = sum(any(t.date() == last for t, *_ in judged[sid]) for sid in stations)
        if holding < GATE_AIRPORTS:
            print(f"only {holding} of {len(stations)} airports hold a report dated {last} "
                  f"(needs {GATE_AIRPORTS}): nothing written, try again another day")
            return False
        folder = os.path.join(CACHE_FRESH, "obs", last.isoformat())
        shutil.rmtree(folder, ignore_errors=True)
        shutil.copytree(tmp, folder)
    rows = [cone_observe.row_for(v, judged[v["station"]]) for v in views]
    common.write_csv_gz(fresh("observations.csv.gz"), cone_observe.HEADER, rows)
    extract.save_json(fresh("observe.json"), {"last": last.isoformat(), "downloaded": today().isoformat(),
                                              "airports_holding_last_day": holding})
    print(f"data-fresh/observations.csv.gz written ({len(rows)} rows)")
    return True


# ---------------------------------------------------------------- units and counts


def load_units():
    """Scored units of the collected days: all four models and a usable report."""
    choice = load_choice()
    first, last = window()
    seen = read_json("observe.json")
    if not seen or seen["last"] != last.isoformat():
        raise SystemExit("no airport reports for the collected days: run observe")
    with part_a(first, last, DATA_FRESH, CACHE_FRESH):
        units = cs.units_of("test", choice)
    return cs.subset(units, (units["date"] >= first.isoformat()) & (units["date"] <= last.isoformat()))


def calls(units):
    """(now, blend): stood down by today's number, and by the translated blend."""
    return units["met"] > cs.BLOCKED, units["new"] > cs.BLOCKED


def tally(units):
    now, blend = calls(units)
    return {"days": int(len(np.unique(units["date"]))), "airports": int(len(np.unique(units["station"]))),
            "units": int(len(now)), "let back in": int((now & ~blend).sum()),
            "newly stood down": int((blend & ~now).sum())}


def short_of(t):
    """The minimums not met."""
    needs = {"days": MIN_DAYS, "airports": MIN_AIRPORTS, "let back in": MIN_FLIPS, "newly stood down": MIN_FLIPS}
    return [name for name, need in needs.items() if t[name] < need]


def count_lines(t):
    needs = {"days": MIN_DAYS, "airports": MIN_AIRPORTS, "let back in": MIN_FLIPS, "newly stood down": MIN_FLIPS}
    return [f"{name}: {value}" + (f" (needs {needs[name]}: {'met' if value >= needs[name] else 'SHORT'})"
                                  if name in needs else "") for name, value in t.items()]


def counts():
    first, last = window()
    t = tally(load_units())
    print("\n".join([f"{first} to {last}"] + count_lines(t)))
    if short_of(t):
        print("short: " + ("not enough data" if last == EXTENDED_LAST_DAY else "run collect --extended, then observe"))
    return t


# ---------------------------------------------------------------- the marks


def share(hit, flipped, day_index, weights):
    """(hits, flips, share, one-sided lower bound): a ratio of sums over the resampled days."""
    n_days = weights.shape[1]
    top = bs.per_day(hit & flipped, day_index, n_days)
    bottom = bs.per_day(flipped, day_index, n_days)
    hits, total = int(top.sum()), int(bottom.sum())
    with np.errstate(divide="ignore", invalid="ignore"):
        draws = np.where(weights @ bottom > 0, (weights @ top) / (weights @ bottom), 0.0)
    return {"hits": hits, "total": total, "share": hits / total if total else 0.0,
            "lower": float(np.percentile(draws, bs.BOUND_PCT))}


def group_shares(hit, flipped, event, region, others):
    """Shares by sunrise, sunset and north (always) and, with ``others``, every other region of 30 or more."""
    masks = {"sunrise": event == "sunrise", "sunset": event == "sunset", "north": region == "north"}
    if others:
        masks.update({r: region == r for r in bs.REGIONS
                      if r != "north" and int((flipped & (region == r)).sum()) >= MIN_GROUP})
    out = {}
    for name, mask in masks.items():
        total = int((flipped & mask).sum())
        hits = int((hit & flipped & mask).sum())
        out[name] = {"hits": hits, "total": total,
                     "met": total >= (MIN_GROUP if name in NAMED else 1) and hits >= GROUP_SHARE * total - 1e-9}
    return out


def share_met(s) -> bool:
    return s["total"] > 0 and s["share"] >= MIN_SHARE - 1e-12 and s["lower"] > SHARE_FLOOR


def marks(units, truth, now, blend):
    _names, day_index = np.unique(units["date"], return_inverse=True)
    weights = bs.day_weights(len(_names))
    rescue = now & blend  # stood down only if both say so
    back, out_ = now & ~blend, blend & ~now
    gain = bs.compare(truth, rescue, now, day_index, weights)
    clear = share(~truth, back, day_index, weights)
    blocked = share(truth, out_, day_index, weights)
    clear_by = group_shares(~truth, back, units["event"], units["region"], True)
    blocked_by = group_shares(truth, out_, units["event"], units["region"], False)
    met = {1: gain["reduction"] >= MIN_REDUCTION - 1e-12 and gain["lower"] > 0,
           2: share_met(clear), 3: all(g["met"] for g in clear_by.values()),
           4: share_met(blocked), 5: all(g["met"] for g in blocked_by.values())}
    rescue_passes = met[1] and met[2] and met[3]
    return {"gain": gain, "clear": clear, "blocked": blocked, "clear_by": clear_by, "blocked_by": blocked_by,
            "met": met, "rescue": rescue_passes, "out": rescue_passes and met[4] and met[5]}


def next_step(m) -> str:
    if not m["rescue"]:
        return "stop; the app stays as it is"
    return "plan to use the blend for everything" if m["out"] else "plan to use it only to let slots back in"


def mark_lines(m):
    word = {k: "met" if v else "NOT met" for k, v in m["met"].items()}
    g, c, b = m["gain"], m["clear"], m["blocked"]
    groups = lambda by: ", ".join(f"{n} {v['hits']}/{v['total']}{'' if v['met'] else ' (NOT met)'}"  # noqa: E731
                                  for n, v in by.items())
    return [f"**Rescue only: {'PASS' if m['rescue'] else 'not passed'}. Ruling out: "
            f"{'PASS' if m['out'] else 'not passed'}. Next: {next_step(m)}.**", "",
            f"- Mark 1 ({word[1]}): rescue only {g['wrong']} wrong calls against {g['baseline_wrong']} now, "
            f"{bs.pct(g['reduction'])} fewer (needs {bs.pct(MIN_REDUCTION)}; lower bound {bs.pct(g['lower'])}).",
            f"- Mark 2 ({word[2]}): let back in and truly clear {c['hits']} of {c['total']}, {bs.pct(c['share'])} "
            f"(needs {bs.pct(MIN_SHARE)}; lower bound {bs.pct(c['lower'])}).",
            f"- Mark 3 ({word[3]}): truly clear by group: {groups(m['clear_by'])}.",
            f"- Mark 4 ({word[4]}): newly stood down and truly blocked {b['hits']} of {b['total']}, "
            f"{bs.pct(b['share'])} (needs {bs.pct(MIN_SHARE)}; lower bound {bs.pct(b['lower'])}).",
            f"- Mark 5 ({word[5]}): truly blocked by group: {groups(m['blocked_by'])}."]


def side_lines(units, truth):
    now, blend = calls(units)
    groups = [(look, units["look"] == look) for look in bs.LOOKS]
    groups += [(f"{look} {event}", (units["look"] == look) & (units["event"] == event))
               for look in bs.LOOKS for event in bs.EVENTS]
    groups += [(r, units["region"] == r) for r in bs.REGIONS]
    out = ["### By look, look and event, and region", "",
           "| Group | Units | Wrong now | Wrong, rescue only | Wrong, everything | Let back in, clear | "
           "Stood down, blocked |", "|---|---|---|---|---|---|---|"]
    for name, mask in groups:
        if mask.any():
            back, stood = mask & now & ~blend, mask & blend & ~now
            out.append(f"| {name} | {int(mask.sum())} | {int((now != truth)[mask].sum())} "
                       f"| {int(((now & blend) != truth)[mask].sum())} | {int((blend != truth)[mask].sum())} "
                       f"| {int((back & ~truth).sum())}/{int(back.sum())} "
                       f"| {int((stood & truth).sum())}/{int(stood.sum())} |")
    return out


def report(units):
    truth = units["low"]
    now, blend = calls(units)
    text = mark_lines(marks(units, truth, now, blend))
    text += ["", "## Shown, but deciding nothing", ""] + side_lines(units, truth)
    has = ~np.isnan(units["low_no_fog"])
    sub = cs.subset(units, has)
    text += ["", "### Without fog", ""] + mark_lines(marks(sub, sub["low_no_fog"] == 1, *calls(sub)))
    exempt = (cs.with_exemption(units["met"], units["met_far"]), cs.with_exemption(units["new"], units["new_far"]))
    text += ["", "### With the thin-strip exemption on both sides", ""] + mark_lines(marks(units, truth, *exempt))
    return text


def score():
    refuse_if_scored()
    units = load_units()
    first, last = window()
    t = tally(units)
    short = short_of(t)
    if short and last != EXTENDED_LAST_DAY:
        raise SystemExit(f"short of the minimums ({', '.join(short)}): run collect --extended, then observe")
    text = ["# The low-cloud blend on fresh days: result", "",
            f"Days {first} to {last}. Bootstrap {bs.DRAWS} draws of {bs.BLOCK_DAYS}-day blocks, seed {bs.SEED}.", ""]
    text += [f"- {line}" for line in count_lines(t)] + [""]
    text += ["**Not enough data: the app stays as it is.**"] if short else report(units)
    text += ["", "## Inputs", ""] + [f"- {n}: sha256 {h}" for n, h in PINNED.items()]
    text += [f"- {n}: sha256 {bs.sha(fresh(n))}" for n in cs.INPUTS]
    body = "\n".join(text) + "\n"
    with open(fresh("result.md"), "x") as fh:
        fh.write(body)
    print(body)


def rehearse():
    units = cs.units_of("test", load_choice())
    print("\n".join(["Rehearsal on the old test days (data-cone); nothing is written.", ""]
                    + [f"- {line}" for line in count_lines(tally(units))] + [""] + report(units)))


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("step", choices=["collect", "observe", "counts", "score", "rehearse"])
    p.add_argument("--extended", action="store_true", help="collect only: 1 January to 11 February")
    a = p.parse_args(argv)
    if a.step == "collect":
        collect(a.extended)
    else:
        if a.extended:
            p.error("--extended belongs to collect; the other steps follow what was collected")
        {"observe": observe, "counts": counts, "score": score, "rehearse": rehearse}[a.step]()


if __name__ == "__main__":
    sys.exit(main())
