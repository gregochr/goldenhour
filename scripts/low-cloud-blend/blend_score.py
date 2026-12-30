"""B3: the pre-registered scorer (docs/engineering/low-cloud-blend-plan.md section 3).

``tune`` reads tuning days only, fits each forecast's own line and writes choice.json.
``test`` scores the test days once: it needs choice.json and refuses to run if result.md exists.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from datetime import date

import numpy as np

import common

SEED = 20261230
DRAWS = 2000
BLOCK_DAYS = 5
BOUND_PCT = 5  # one-sided 95%
MIN_REDUCTION = 0.15
OURS_LINE = 60  # production: low cloud when the number is over 60
MIN_TEST_DAYS, MIN_STATIONS, MIN_LOW_UNITS = 30, 50, 500

MODELS = ["ukmo", "icon", "arpege", "gfs", "ecmwf"]
OTHERS = ["icon", "arpege", "gfs", "ecmwf"]
BLENDS = ["mean_all", "mean_no_gfs", "ukmo_half"]
FORECASTS = ["ukmo", "ukmo10"] + OTHERS + BLENDS
LOOKS = ["afternoon", "overnight", "evening"]
EVENTS = ["sunrise", "sunset"]
REGIONS = ["scotland_ni", "north", "south_west", "south_east"]
OMITTED = ["results on days with and without rain (not extracted)",
           "the Met Office 10 km global model as a sixth member (not extracted)",
           "mean of three stations along one sun line (not built)",
           "mid and high cloud (airport reports omit it)"]


def region(lat: float, lon: float) -> str:
    if lat >= 55.0 or (lat >= 54.0 and lon <= -5.4):
        return "scotland_ni"
    if lat >= 53.0:
        return "north"
    return "south_east" if lon > -2.0 else "south_west"


def blends(values):
    """The three fixed blends from {model: array}."""
    others = sum(values[m] for m in OTHERS)
    return {"mean_all": (values["ukmo"] + others) / 5,
            "mean_no_gfs": (values["ukmo"] + values["icon"] + values["arpege"] + values["ecmwf"]) / 4,
            "ukmo_half": values["ukmo"] / 2 + others / 8}


def load(data_dir: str, split: str):
    """Paired complete-case units of one split ('tuning' or 'test'); other dates are never read in."""
    wanted = (lambda d: d <= common.LAST_TUNING_DAY) if split == "tuning" else (
        lambda d: d > common.LAST_TUNING_DAY)
    stations = {s["id"]: s for s in common.read_stations(os.path.join(data_dir, "stations.csv"))}
    truth = {}
    for r in common.read_csv_gz(os.path.join(data_dir, "observations.csv.gz")):
        if r["station"] in stations and r["status"] == "ok" and wanted(date.fromisoformat(r["date"])):
            truth[(r["station"], r["date"], r["event"])] = (r["low"], r["low_no_fog"])
    columns = {name: [] for name in MODELS + ["ukmo10", "low", "low_no_fog", "lead"]}
    labels = {name: [] for name in ["station", "date", "event", "look", "region"]}
    for r in common.read_csv_gz(os.path.join(data_dir, "forecasts.csv.gz")):
        key = (r["station"], r["date"], r["event"])
        if key not in truth or any(r[m] == "" for m in MODELS + ["ukmo10"]):
            continue
        for name in MODELS + ["ukmo10"]:
            columns[name].append(float(r[name]))
        low, no_fog = truth[key]
        columns["low"].append(float(low))
        columns["low_no_fog"].append(float(no_fog) if no_fog != "" else np.nan)
        columns["lead"].append(float(r["ukmo_lead_h"]))
        s = stations[r["station"]]
        for name, value in (("station", r["station"]), ("date", r["date"]), ("event", r["event"]),
                            ("look", r["look"]), ("region", region(s["lat"], s["lon"]))):
            labels[name].append(value)
    units = {k: np.array(v, dtype=float) for k, v in columns.items()}
    units.update({k: np.array(v) for k, v in labels.items()})
    units.update({k: np.round(v, 4) for k, v in blends(units).items()})
    return units


def subset(units, mask):
    return {k: v[mask] for k, v in units.items()}


def fit_line(values, observed) -> float:
    """The line (low cloud when value >= line) whose call rate is closest to the observed rate.

    Call counts are compared as whole numbers; at a tie the higher line wins.
    """
    target = int(np.sum(observed))
    ordered = np.sort(values)
    lines = np.append(np.unique(ordered), ordered[-1] + 1.0)  # ascending; the last calls nothing
    calls = len(ordered) - np.searchsorted(ordered, lines, side="left")
    gap = np.abs(calls - target)
    return float(lines[len(gap) - 1 - int(np.argmin(gap[::-1]))])


def wrong_calls(calls, observed) -> int:
    return int(np.sum(calls != observed))


def fit_lines(units, column: str):
    observed = units[column] == 1
    lines = {name: fit_line(units[name], observed) for name in FORECASTS}
    wrong = {name: wrong_calls(units[name] >= lines[name], observed) for name in FORECASTS}
    return lines, wrong


def choose(wrong):
    """(candidate, best single other model); ties go to the first listed."""
    single = min(OTHERS, key=lambda m: wrong[m])
    return min(BLENDS + [single], key=lambda m: wrong[m]), single


def sha(path: str) -> str:
    with open(path, "rb") as fh:
        return hashlib.sha256(fh.read()).hexdigest()


def tune(data_dir: str, out_dir: str) -> dict:
    if os.path.exists(os.path.join(out_dir, "result.md")):
        raise SystemExit("result.md exists: the test days are scored, lines are not re-fitted")
    units = load(data_dir, "tuning")
    lines, wrong = fit_lines(units, "low")
    candidate, single = choose(wrong)
    no_fog = subset(units, ~np.isnan(units["low_no_fog"]))
    lines_nf, wrong_nf = fit_lines(no_fog, "low_no_fog")
    choice = {"candidate": candidate, "best_single": single, "lines": lines, "lines_no_fog": lines_nf,
              "tuning_wrong": wrong, "tuning_wrong_no_fog": wrong_nf,
              "tuning_wrong_ours_60": wrong_calls(units["ukmo"] > OURS_LINE, units["low"] == 1),
              "tuning_units": int(len(units["low"])), "tuning_units_no_fog": int(len(no_fog["low"])),
              "tuning_low_rate": float(np.mean(units["low"])),
              "tuning_days": int(len(np.unique(units["date"])))}
    with open(os.path.join(out_dir, "choice.json"), "w") as fh:
        json.dump(choice, fh, indent=1, sort_keys=True)
    print(json.dumps(choice, indent=1, sort_keys=True))
    return choice


def day_weights(n_days: int, draws: int = DRAWS, seed: int = SEED):
    """How often each day appears in each circular moving-block resample: array (draws, n_days)."""
    rng = np.random.default_rng(seed)
    blocks = -(-n_days // BLOCK_DAYS)
    starts = rng.integers(0, n_days, size=(draws, blocks))
    picks = ((starts[:, :, None] + np.arange(BLOCK_DAYS)) % n_days).reshape(draws, -1)[:, :n_days]
    weights = np.zeros((draws, n_days))
    np.add.at(weights, (np.arange(draws)[:, None], picks), 1)
    return weights


def per_day(flags, day_index, n_days: int):
    return np.bincount(day_index, weights=flags.astype(float), minlength=n_days)


def reduction(candidate_wrong, baseline_wrong):
    """1 - candidate/baseline; a baseline with no wrong calls can show no gain."""
    c = np.asarray(candidate_wrong, float)
    b = np.asarray(baseline_wrong, float)
    with np.errstate(divide="ignore", invalid="ignore"):
        return np.where(b > 0, 1 - c / b, np.where(c > 0, -1.0, 0.0))


def compare(observed, cand, base, day_index, weights):
    """Wrong calls of both, the percent reduction and its one-sided 95% lower bound."""
    n = weights.shape[1]
    c = per_day(cand != observed, day_index, n)
    b = per_day(base != observed, day_index, n)
    draws = reduction(weights @ c, weights @ b)
    return {"wrong": int(c.sum()), "baseline_wrong": int(b.sum()),
            "reduction": float(reduction(c.sum(), b.sum())), "lower": float(np.percentile(draws, BOUND_PCT))}


def harm(cand_errors, base_errors, day_index, weights):
    """Extra errors of the candidate; harmed when the one-sided 95% bound of the extra is above zero."""
    extra = per_day(cand_errors, day_index, weights.shape[1]) - per_day(base_errors, day_index, weights.shape[1])
    low = float(np.percentile(weights @ extra, BOUND_PCT))
    return {"extra": int(extra.sum()), "lower": low, "harmed": low > 0}


def rules(observed, cand, base_a, ours, base_b, event, look, day_index, n_days: int):
    """The four pass rules. All call arrays are boolean, one entry per unit."""
    weights = day_weights(n_days)
    a = compare(observed, cand, base_a, day_index, weights)
    b = compare(observed, cand, base_b, day_index, weights)
    ours_wrong = wrong_calls(ours, observed)
    cand_wrong, a_wrong = cand != observed, base_a != observed
    slices = {"missed low cloud": (observed & ~cand, observed & ~base_a),
              "low cloud that never came": (~observed & cand, ~observed & base_a)}
    for name, values, keys in (("event", event, EVENTS), ("look", look, LOOKS)):
        for key in keys:
            slices[f"{name} {key}"] = (cand_wrong & (values == key), a_wrong & (values == key))
    harms = {name: harm(c, base, day_index, weights) for name, (c, base) in slices.items()}
    passed = {1: a["reduction"] >= MIN_REDUCTION - 1e-12 and a["wrong"] < ours_wrong,
              2: a["lower"] > 0,
              3: b["wrong"] < b["baseline_wrong"] and b["lower"] > 0,
              4: not any(h["harmed"] for h in harms.values())}
    return {"vs_a": a, "vs_b": b, "ours_60_wrong": ours_wrong, "harms": harms, "rules": passed}


def outcome(result, test_days: int, n_stations: int, low_units: int) -> str:
    if test_days < MIN_TEST_DAYS or n_stations < MIN_STATIONS or low_units < MIN_LOW_UNITS:
        return "inconclusive"
    if all(result["rules"].values()):
        return "pass"
    if result["vs_a"]["reduction"] > 0 and result["vs_a"]["lower"] > 0:
        return "weak"
    return "not passed"


def score(units, choice, column: str, lines):
    observed = units[column] == 1
    names, day_index = np.unique(units["date"], return_inverse=True)
    name = choice["candidate"]
    result = rules(observed, units[name] >= lines[name], units["ukmo"] >= lines["ukmo"],
                   units["ukmo"] > OURS_LINE, units["ukmo10"] >= lines["ukmo10"],
                   units["event"], units["look"], day_index, len(names))
    counts = {"units": int(len(observed)), "test_days": int(len(names)),
              "stations": int(len(np.unique(units["station"]))), "low_units": int(observed.sum())}
    result.update(counts)
    result["outcome"] = outcome(result, counts["test_days"], counts["stations"], counts["low_units"])
    return result


def pct(x: float) -> str:
    return f"{100 * x:.1f}%"


def verdict_lines(result):
    a, b = result["vs_a"], result["vs_b"]
    out = [f"**Outcome: {result['outcome'].upper()}**", "",
           f"Test days {result['test_days']}, stations {result['stations']}, units {result['units']}, "
           f"observed low-cloud units {result['low_units']}.", "",
           f"- Rule 1 ({'met' if result['rules'][1] else 'NOT met'}): {a['wrong']} wrong calls against "
           f"{a['baseline_wrong']} for the Met Office point at its own line ({pct(a['reduction'])} fewer; needs "
           f"{pct(MIN_REDUCTION)}), and {result['ours_60_wrong']} for ours at 60%.",
           f"- Rule 2 ({'met' if result['rules'][2] else 'NOT met'}): 95% lower bound {pct(a['lower'])}.",
           f"- Rule 3 ({'met' if result['rules'][3] else 'NOT met'}): {b['wrong']} against {b['baseline_wrong']} "
           f"for the 10 km Met Office mean ({pct(b['reduction'])} fewer, lower bound {pct(b['lower'])}).",
           f"- Rule 4 ({'met' if result['rules'][4] else 'NOT met'}): harm against the Met Office point.", ""]
    out += ["| Slice | Extra errors | 95% bound of extra | Harm |", "|---|---|---|---|"]
    for name, h in result["harms"].items():
        out.append(f"| {name} | {h['extra']} | {h['lower']:.0f} | {'YES' if h['harmed'] else 'no'} |")
    return out


def group_table(title, units, column, choice, lines, groups):
    observed = units[column] == 1
    name = choice["candidate"]
    cand = units[name] >= lines[name]
    base = units["ukmo"] >= lines["ukmo"]
    out = ["", f"### {title}", "", "| Group | Units | Observed low | Candidate wrong | Met Office point wrong |",
           "|---|---|---|---|---|"]
    for label, mask in groups:
        n = int(mask.sum())
        if n:
            out.append(f"| {label} | {n} | {pct(observed[mask].mean())} | {pct((cand != observed)[mask].mean())} "
                       f"| {pct((base != observed)[mask].mean())} |")
    return out


def describe(units, choice):
    lines = choice["lines"]
    observed = units["low"] == 1
    out = ["", "## Shown, but unable to change the verdict", "", "### Each forecast at its own line", "",
           "| Forecast | Line | Wrong calls | Average error, points |", "|---|---|---|---|"]
    for name in FORECASTS:
        wrong = (units[name] >= lines[name]) != observed
        error = np.abs(units[name] - 100 * units["low"]).mean()
        out.append(f"| {name} | {lines[name]:.2f} | {pct(wrong.mean())} | {error:.1f} |")
    out.append(f"| ukmo at 60% (ours) | >60 | {pct(((units['ukmo'] > OURS_LINE) != observed).mean())} | |")
    n = len(np.unique(units["date"]))
    day_index = np.unique(units["date"], return_inverse=True)[1]
    smooth = compare(observed, units["ukmo10"] >= lines["ukmo10"], units["ukmo"] >= lines["ukmo"],
                     day_index, day_weights(n))
    out += ["", f"The 10 km Met Office mean alone against the point: {pct(smooth['reduction'])} fewer wrong calls "
            f"(95% lower bound {pct(smooth['lower'])})."]
    args = (units, "low", choice, lines)
    spread = np.ptp(np.stack([units[m] for m in MODELS]), axis=0)
    lead = units["lead"]
    out += group_table("Regions (lat/lon boxes, see blend_score.region)", *args,
                       [(r, units["region"] == r) for r in REGIONS])
    out += group_table("Looks", *args, [(k, units["look"] == k) for k in LOOKS])
    out += group_table("Sunrise and sunset", *args, [(k, units["event"] == k) for k in EVENTS])
    out += group_table("Met Office lead", *args,
                       [("0-6 h", lead <= 6), ("7-12 h", (lead > 6) & (lead <= 12)),
                        ("13-18 h", (lead > 12) & (lead <= 18)), ("19 h and over", lead > 18)])
    out += group_table("Spread between the five models (max minus min)", *args,
                       [("under 20 points", spread < 20), ("20 to 50", (spread >= 20) & (spread < 50)),
                        ("50 and over", spread >= 50)])
    return out


def run_test(data_dir: str, out_dir: str) -> str:
    result_path = os.path.join(out_dir, "result.md")
    if os.path.exists(result_path):
        raise SystemExit("result.md exists: the test days are scored once")
    choice_path = os.path.join(out_dir, "choice.json")
    if not os.path.exists(choice_path):
        raise SystemExit("no choice.json: run tune first")
    with open(choice_path) as fh:
        choice = json.load(fh)
    units = load(data_dir, "test")
    main_result = score(units, choice, "low", choice["lines"])
    no_fog = subset(units, ~np.isnan(units["low_no_fog"]))
    no_fog_result = score(no_fog, choice, "low_no_fog", choice["lines_no_fog"])
    text = ["# Low-cloud blend: test-day result", "",
            f"Candidate chosen on tuning days: `{choice['candidate']}` (best single other model: "
            f"`{choice['best_single']}`). Observed low cloud on test days {pct(units['low'].mean())}, tuning "
            f"{pct(choice['tuning_low_rate'])}. Bootstrap: {DRAWS} draws of {BLOCK_DAYS}-day circular blocks, "
            f"seed {SEED}.", ""]
    text += verdict_lines(main_result) + describe(units, choice)
    text += ["", "## The verdict without fog (lines fitted without fog on tuning days)", ""]
    text += verdict_lines(no_fog_result)
    text += ["", "## Omitted descriptive items", ""] + [f"- {item}" for item in OMITTED]
    text += ["", "## Inputs", ""] + [f"- {n}: sha256 {sha(os.path.join(data_dir, n))}"
                                     for n in ("forecasts.csv.gz", "observations.csv.gz", "stations.csv")]
    with open(result_path, "x") as fh:
        fh.write("\n".join(text) + "\n")
    print(f"{main_result['outcome']}: wrote {result_path}")
    return main_result["outcome"]


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("step", choices=["tune", "test"])
    p.add_argument("--data-dir", default=common.DATA)
    p.add_argument("--out-dir")
    a = p.parse_args(argv)
    out = a.out_dir or a.data_dir
    tune(a.data_dir, out) if a.step == "tune" else run_test(a.data_dir, out)


if __name__ == "__main__":
    sys.exit(main())
