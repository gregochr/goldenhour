#!/usr/bin/env python3
"""Judge the Near-Term replay (HAIKU_55_T twice, yardstick a fresh SONNET_55) against fixed pass bars.

Usage: python3 -I analyse_near_term.py --haiku-runs haiku.csv --sonnet-runs sonnet.csv --manifest manifest.csv
Exit 0 = pass, 1 = fail, 2 = bad or incomplete input (no verdict). See README.md.
"""
import argparse
import csv
import importlib.util
import sys
from collections import Counter
from pathlib import Path

# Loaded by path: under -I the script's own directory is not on sys.path.
_spec = importlib.util.spec_from_file_location("analyse", Path(__file__).resolve().parent / "analyse.py")
analyse = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(analyse)

BadInput, share, table = analyse.BadInput, analyse.share, analyse.table

CANDIDATE, YARDSTICK = "HAIKU_55_T", "SONNET_55"
ATTEMPTS = ("1", "2")
H1, H2 = (f"{CANDIDATE} #{a}" for a in ATTEMPTS)
HAIKUS = (H1, H2)
STORED = "stored Sonnet"
FRESH = (*HAIKUS, YARDSTICK)
ALL = (*FRESH, STORED)


def stored_ratings(prompts):
    """{evaluation_id: production's stored rating}; every prompt must have one."""
    stored = {}
    for key, prompt in prompts.items():
        if prompt["stored"] not in ("1", "2", "3", "4", "5"):
            raise BadInput(f"manifest: stored_sky_rating for {key} must be 1 to 5, not {prompt['stored']!r}")
        stored[key] = int(prompt["stored"])
    return stored


def load_file(path, prompts, model, attempts):
    """Returns {(evaluation_id, attempt): run}, holding exactly the given model and attempts for every prompt."""
    runs = {}
    for row in analyse.read_csv(path, analyse.RUN_COLUMNS):
        label, attempt = row["label"], row["attempt"]
        if label not in prompts:
            raise BadInput(f"{path}: unknown label {label}")
        if row["model"] != model:
            raise BadInput(f"{path}: unexpected model {row['model']}; only {model} is allowed")
        if attempt not in attempts:
            raise BadInput(f"{path}: ({label}, {model}) has unexpected attempt {attempt}")
        if (label, attempt) in runs:
            raise BadInput(f"{path}: duplicate row for ({label}, {model}, attempt {attempt})")
        runs[(label, attempt)] = analyse.parse_run(row)
    missing = [(label, a) for label in prompts for a in attempts if (label, a) not in runs]
    if missing:
        raise BadInput(f"{path}: incomplete run, {len(missing)} {model} request(s) missing, "
                       f"e.g. (label, attempt) {missing[0]}")
    return runs


def load_runs(haiku_path, sonnet_path, prompts):
    """Returns {name: {evaluation_id: run}} for the two Haiku attempts and fresh Sonnet."""
    haiku = load_file(haiku_path, prompts, CANDIDATE, ATTEMPTS)
    sonnet = load_file(sonnet_path, prompts, YARDSTICK, ("1",))
    runs = {name: {i: haiku[(i, a)] for i in prompts} for name, a in zip(HAIKUS, ATTEMPTS)}
    runs[YARDSTICK] = {i: sonnet[(i, "1")] for i in prompts}
    return runs


def measure(prompts, runs):
    """Counts over a subset of prompts. Comparisons use only prompts rated by all of ALL."""
    rated = [p for p in prompts if all(runs[m][p["id"]]["rating"] is not None for m in FRESH)]
    pairs = analyse.twin_pairs(rated)
    groups = analyse.cell_groups(rated)
    r = {m: {p["id"]: runs[m][p["id"]]["rating"] for p in rated} for m in FRESH}
    r[STORED] = {p["id"]: int(p["stored"]) for p in rated}
    n, total = len(rated), len(prompts)

    def apart(x, y):
        return sum(abs(r[x][i] - r[y][i]) >= 2 for i in r[x])

    def same(x, y):
        return sum(r[x][i] == r[y][i] for i in r[x])

    far = {m: sum(abs(r[m][a["id"]] - r[m][b["id"]]) >= 2 for a, b in pairs) for m in ALL}
    spread = {m: sum(max(r[m][p["id"]] for p in g) - min(r[m][p["id"]] for p in g) >= 2 for g in groups)
              for m in ALL}
    sums = {m: sum(r[m].values()) for m in ALL}
    off = {m: apart(m, YARDSTICK) for m in ALL}
    unusable = {m: sum(runs[m][p["id"]]["rating"] is None for p in prompts) for m in FRESH}

    def mean(m):
        return f"{sums[m] / n:.3f}" if n else "n/a"

    def difference(m):
        return f"{(sums[m] - sums[YARDSTICK]) / n:+.3f}" if n else "n/a"

    # Each verdict is integer arithmetic only; None means there was nothing to judge.
    bars = [
        ("1. prompts 2+ stars from fresh Sonnet (at most 1%)", {m: share(off[m], n) for m in HAIKUS},
         {m: off[m] * 100 <= n if n else None for m in HAIKUS}),
        ("2. twin pairs 2+ stars apart (at most 1%)", {m: share(far[m], len(pairs)) for m in HAIKUS},
         {m: far[m] * 100 <= len(pairs) if pairs else None for m in HAIKUS}),
        ("3. mean rating minus fresh Sonnet's (within 0.15)", {m: difference(m) for m in HAIKUS},
         {m: abs(sums[m] - sums[YARDSTICK]) * 100 <= 15 * n if n else None for m in HAIKUS}),
        ("4. prompts with no usable rating (under 1%)", {m: share(unusable[m], total) for m in HAIKUS},
         {m: unusable[m] * 100 < total if total else None for m in HAIKUS}),
    ]
    return {"prompts": total, "rated": rated, "pairs": pairs, "groups": groups, "ratings": r, "bars": bars,
            "same": {m: share(same(m, YARDSTICK), n) for m in (*HAIKUS, STORED)},
            "off": {m: share(off[m], n) for m in (*HAIKUS, STORED)},
            "difference": {m: difference(m) for m in (*HAIKUS, STORED)},
            "mean": {m: mean(m) for m in ALL},
            "far": {m: share(far[m], len(pairs)) for m in ALL},
            "spread": {m: f"{spread[m]}/{len(groups)}" for m in ALL},
            "attempts_same": share(same(H1, H2), n), "attempts_apart": share(apart(H1, H2), n),
            "unusable": {m: share(unusable[m], total) for m in FRESH}}


def bar_passes(passes):
    """A bar passes only if both attempts pass."""
    return all(passes[m] for m in HAIKUS)


def counts_line(result):
    return (f"Prompts: {result['prompts']}; usable in all four ratings: {len(result['rated'])}; "
            f"twin pairs: {len(result['pairs'])}; same-cell groups: {len(result['groups'])}.\n")


def beside_table(result):
    rows = [("same stars as fresh Sonnet", "same"), ("2+ stars from fresh Sonnet", "off"),
            ("mean minus fresh Sonnet's", "difference"), ("mean rating", "mean"),
            ("twin pairs 2+ stars apart", "far"), ("same-cell groups with spread 2+", "spread"),
            ("no usable rating (all prompts)", "unusable")]
    return table(["Measure", *ALL], [[name, *(result[key].get(m, "-") for m in ALL)] for name, key in rows])


def attempts_line(result):
    return (f"{H1} against {H2}: same stars {result['attempts_same']}; "
            f"2+ stars apart {result['attempts_apart']}.\n")


def disagreements(prompts, runs):
    """Every prompt where either attempt is 2+ stars from fresh Sonnet, whether or not the others are usable."""
    found = []
    for p in prompts:
        ratings = [runs[m][p["id"]]["rating"] for m in FRESH]
        sonnet = ratings[-1]
        gap = max((abs(x - sonnet) for x in ratings[:-1] if x is not None and sonnet is not None), default=0)
        if gap >= 2:
            found.append((gap, p, [*("-" if x is None else x for x in ratings), int(p["stored"])]))
    found.sort(key=lambda x: (-x[0], int(x[1]["id"])))
    return [[p["id"], p["location"], " ".join(p["window"]), *cells] for _, p, cells in found]


def splits(everything):
    named = [("inland", [p for p in everything if not p["coastal"]]),
             ("coastal", [p for p in everything if p["coastal"]])]
    named += [(f"days_ahead {d}", [p for p in everything if p["days_ahead"] == d])
              for d in sorted({p["days_ahead"] for p in everything})]
    named += [(f"event {t}", [p for p in everything if p["window"][1] == t])
              for t in sorted({p["window"][1] for p in everything})]
    return named


def report(prompts, runs):
    """Returns (markdown, passed)."""
    everything = list(prompts.values())
    result = measure(everything, runs)
    if not result["rated"] or not result["pairs"]:
        raise BadInput(f"nothing to judge: {len(result['rated'])} prompts usable in all four ratings, "
                       f"{len(result['pairs'])} twin pairs")
    verdict = {True: "PASS", False: "FAIL"}
    out = [f"# Near-Term replay: {CANDIDATE} (two attempts), yardstick {YARDSTICK}\n",
           counts_line(result),
           "The Sky Eval band bar is judged elsewhere and is not part of this verdict.\n",
           "## Pass bars (both attempts must pass)\n",
           table(["Bar", H1, H2, f"{H1} result", f"{H2} result", "Result"],
                 [[name, *(cells[m] for m in HAIKUS), *(verdict[passes[m]] for m in HAIKUS),
                   verdict[bar_passes(passes)]] for name, cells, passes in result["bars"]]),
           "## Reported beside the bars (no verdict)\n",
           f"The {STORED} column is production's earlier answer to the same prompt, so against fresh Sonnet it is "
           "Sonnet against itself.\n",
           beside_table(result), attempts_line(result)]

    out.append("## Unusable ratings by kind\n")
    kinds = {m: Counter(run["kind"] for run in runs[m].values() if run["kind"]) for m in FRESH}
    names = sorted({analyse.NO_RATING}.union(*kinds.values()))
    out.append(table(["Kind", *FRESH], [[k, *(kinds[m][k] for m in FRESH)] for k in names]))

    out.append("## Rating distribution (prompts usable in all four)\n")
    dist = {m: Counter(result["ratings"][m].values()) for m in ALL}
    out.append(table(["Ratings", 1, 2, 3, 4, 5], [[m, *(dist[m][s] for s in range(1, 6))] for m in ALL]))

    for m in HAIKUS:
        out.append(f"## {m} (rows) vs fresh {YARDSTICK} (columns)\n")
        out.append(analyse.cross_table(m, result["ratings"][m], result["ratings"][YARDSTICK]))

    out.append("## Splits (no verdict)\n")
    out.append("A pair or group that mixes inland and coastal places is in neither of those two splits.\n")
    for name, subset in splits(everything):
        part = measure(subset, runs)
        out += [f"### {name}\n", counts_line(part), beside_table(part), attempts_line(part)]

    out += analyse.token_section({m: list(runs[m].values()) for m in FRESH})

    listed = disagreements(everything, runs)
    out.append(f"## Every prompt where either attempt is 2+ stars from fresh Sonnet ({len(listed)})\n")
    out.append('"-" is no usable rating.\n')
    out.append(table(["Evaluation id", "Location id", "Window", *ALL], listed))

    passed = all(bar_passes(passes) for _, _, passes in result["bars"])
    out.append(f"## Verdict on the four bars here: {verdict[passed]}\n")
    return "\n".join(out), passed


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--haiku-runs", required=True)
    parser.add_argument("--sonnet-runs", required=True)
    parser.add_argument("--manifest", required=True)
    args = parser.parse_args(argv)
    try:
        prompts = analyse.load_manifest(args.manifest)
        stored_ratings(prompts)
        text, passed = report(prompts, load_runs(args.haiku_runs, args.sonnet_runs, prompts))
    except (BadInput, OSError, ValueError, csv.Error) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2
    print(text)
    return 0 if passed else 1


if __name__ == "__main__":
    sys.exit(main())
