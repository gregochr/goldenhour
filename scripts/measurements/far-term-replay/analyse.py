#!/usr/bin/env python3
"""Judge the Far-Term replay (HAIKU_55_T vs HAIKU, yardstick SONNET_55) against fixed pass bars.

Usage: python3 -I analyse.py --runs runs.csv --manifest manifest.csv
Exit 0 = pass, 1 = fail, 2 = bad or incomplete input (no verdict). See README.md.
"""
import argparse
import csv
import math
import os
import sys
from collections import Counter, defaultdict

CANDIDATE, INCUMBENT, YARDSTICK = "HAIKU_55_T", "HAIKU", "SONNET_55"
MODELS = (CANDIDATE, INCUMBENT, YARDSTICK)
CLOUDS = ("solar_low_cloud", "solar_mid_cloud", "solar_high_cloud")
WINDOW = ("target_date", "target_type", "run_hour", "days_ahead")
MANIFEST_COLUMNS = ("evaluation_id", "location_id", "lat", "lon", "grid_lat", "grid_lng", *WINDOW, *CLOUDS,
                    "stored_sky_rating", "coastal")
RUN_COLUMNS = ("label", "model", "attempt", "rating", "failure")
TOKENS = ("input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens", "cache_write_1h_tokens")
NO_RATING = "reply with no rating"


class BadInput(Exception):
    """Input that allows no verdict."""


def safe_path(p, base=None):
    """Resolves p and requires it to be the working directory or under it; otherwise it is bad input."""
    root = os.path.realpath(base or os.getcwd())
    full = os.path.realpath(os.path.join(root, p))
    if full != root and not full.startswith(root + os.sep):
        raise BadInput(f"{p} is outside the working directory {root}; run from a directory that holds it")
    return full


def read_csv(path, required):
    path = safe_path(path)
    csv.field_size_limit(10_000_000)
    with open(path, newline="", encoding="utf-8") as handle:
        reader = csv.DictReader(handle)
        missing = [c for c in required if c not in (reader.fieldnames or [])]
        if missing:
            raise BadInput(f"{path}: missing columns {', '.join(missing)}")
        rows = list(reader)
    for number, row in enumerate(rows, start=2):
        if None in row or None in row.values():
            raise BadInput(f"{path}: record {number} has the wrong number of fields")
    return rows


def load_manifest(path):
    prompts = {}
    for row in read_csv(path, MANIFEST_COLUMNS):
        key = row["evaluation_id"]
        if key in prompts:
            raise BadInput(f"manifest: duplicate evaluation_id {key}")
        if row["coastal"] not in ("True", "False"):
            raise BadInput(f"manifest: coastal for {key} must be True or False, not {row['coastal']!r}")
        prompts[key] = {
            "id": key,
            "location": int(row["location_id"]),
            "lat": float(row["lat"]),
            "lon": float(row["lon"]),
            "cell": (float(row["grid_lat"]), float(row["grid_lng"])),
            "window": tuple(row[c] for c in WINDOW),
            "days_ahead": int(row["days_ahead"]),
            "clouds": tuple(int(row[c]) if row[c] != "" else None for c in CLOUDS),
            "coastal": row["coastal"] == "True",
            "stored": row["stored_sky_rating"],
        }
    if not prompts:
        raise BadInput("manifest: no prompts")
    return prompts


def parse_run(row):
    """One runs.csv row as {rating (None if unusable), kind, tokens}; an uncollected batch is bad input."""
    failure = row["failure"]
    if failure.startswith("BatchNotCollected"):
        raise BadInput(f"runs: incomplete run, ({row['label']}, {row['model']}) is BatchNotCollected")
    rating, kind = None, None
    if failure:
        kind = failure.split(":", 1)[0]
    elif row["rating"] == "":
        kind = NO_RATING
    else:
        rating = int(row["rating"])
        if not 1 <= rating <= 5:
            rating, kind = None, "rating out of range"
    tokens = {t: int(row[t]) for t in TOKENS if row.get(t)}
    return {"rating": rating, "kind": kind, "tokens": tokens}


def load_runs(path, prompts):
    """Returns {(evaluation_id, model): run}; a run has rating (None if unusable), kind and tokens."""
    runs = {}
    for row in read_csv(path, RUN_COLUMNS):
        label, model = row["label"], row["model"]
        if label not in prompts:
            raise BadInput(f"runs: unknown label {label}")
        if model not in MODELS:
            raise BadInput(f"runs: unexpected model {model}")
        if row["attempt"] != "1":
            raise BadInput(f"runs: ({label}, {model}) has attempt {row['attempt']}; only one attempt is allowed")
        if (label, model) in runs:
            raise BadInput(f"runs: duplicate row for ({label}, {model})")
        runs[(label, model)] = parse_run(row)
    missing = [(label, m) for label in prompts for m in MODELS if (label, m) not in runs]
    if missing:
        raise BadInput(f"runs: incomplete run, {len(missing)} request(s) missing, e.g. {missing[0]}")
    return runs


def distance_km(a, b):
    """The equirectangular formula of neighbour-pairs.sql, cosine of the lower location_id's latitude."""
    if b["location"] < a["location"]:
        a, b = b, a
    dlat = a["lat"] - b["lat"]
    dlon = (a["lon"] - b["lon"]) * math.cos(math.radians(a["lat"]))
    return 111.32 * math.sqrt(dlat * dlat + dlon * dlon)


def is_twin(a, b):
    if a["location"] == b["location"] or a["window"] != b["window"]:
        return False
    for x, y in zip(a["clouds"], b["clouds"]):
        if x is None or y is None or abs(x - y) > 5:
            return False
    return distance_km(a, b) <= 12


def twin_pairs(prompts):
    by_window = defaultdict(list)
    for p in prompts:
        by_window[p["window"]].append(p)
    return [(a, b) for members in by_window.values()
            for i, a in enumerate(members) for b in members[i + 1:] if is_twin(a, b)]


def cell_groups(prompts):
    groups = defaultdict(list)
    for p in prompts:
        groups[(p["cell"], p["window"])].append(p)
    return [g for g in groups.values() if len({p["location"] for p in g}) >= 2]


def share(count, of):
    return f"{count}/{of} ({100 * count / of:.2f}%)" if of else "n/a"


def measure(prompts, runs):
    """All six bars over a subset of prompts. Comparisons use only prompts all three models rated."""
    rated = [p for p in prompts if all(runs[(p["id"], m)]["rating"] is not None for m in MODELS)]
    pairs = twin_pairs(rated)
    groups = cell_groups(rated)
    r = {m: {p["id"]: runs[(p["id"], m)]["rating"] for p in rated} for m in MODELS}
    n, total = len(rated), len(prompts)
    far = {m: sum(abs(r[m][a["id"]] - r[m][b["id"]]) >= 2 for a, b in pairs) for m in MODELS}
    spread = {m: sum(max(r[m][p["id"]] for p in g) - min(r[m][p["id"]] for p in g) >= 2 for g in groups)
              for m in MODELS}
    same = {m: sum(r[m][i] == r[YARDSTICK][i] for i in r[m]) for m in MODELS}
    off = {m: sum(abs(r[m][i] - r[YARDSTICK][i]) >= 2 for i in r[m]) for m in MODELS}
    sums = {m: sum(r[m].values()) for m in MODELS}
    unusable = {m: sum(runs[(p["id"], m)]["rating"] is None for p in prompts) for m in MODELS}

    def mean(m):
        return f"{sums[m] / n:.3f}" if n else "n/a"

    # Each verdict is integer arithmetic only; None means there was nothing to judge.
    bars = [
        ("1. twin pairs 2+ apart (candidate <= half incumbent)", {m: share(far[m], len(pairs)) for m in MODELS},
         far[CANDIDATE] * 2 <= far[INCUMBENT] if pairs else None),
        ("2. same-cell groups with spread 2+ (candidate <= incumbent)",
         {m: f"{spread[m]}/{len(groups)}" for m in MODELS}, spread[CANDIDATE] <= spread[INCUMBENT]),
        ("3. same stars as yardstick (candidate >= incumbent + 5 points)",
         {m: share(same[m], n) for m in MODELS},
         (same[CANDIDATE] - same[INCUMBENT]) * 20 >= n if n else None),
        ("4. 2+ stars from yardstick (candidate <= incumbent)", {m: share(off[m], n) for m in MODELS},
         off[CANDIDATE] <= off[INCUMBENT] if n else None),
        ("5. abs(mean - yardstick mean) <= 0.25 (cells show the mean)", {m: mean(m) for m in MODELS},
         abs(sums[CANDIDATE] - sums[YARDSTICK]) * 4 <= n if n else None),
        ("6. prompts with no usable rating (candidate < 1%)", {m: share(unusable[m], total) for m in MODELS},
         unusable[CANDIDATE] * 100 < total if total else None),
    ]
    return {"prompts": total, "rated": rated, "pairs": pairs, "groups": groups, "ratings": r, "bars": bars}


def table(header, rows):
    lines = ["| " + " | ".join(str(h) for h in header) + " |", "|" + "---|" * len(header)]
    lines += ["| " + " | ".join(str(c) for c in row) + " |" for row in rows]
    return "\n".join(lines) + "\n"


def bar_table(result):
    verdict = {True: "PASS", False: "FAIL", None: "n/a"}
    return table(["Bar", "Candidate", "Incumbent", "Yardstick", "Result"],
                 [[name, *(cells[m] for m in MODELS), verdict[ok]] for name, cells, ok in result["bars"]])


def counts_line(result):
    return (f"Prompts: {result['prompts']}; rated by all three: {len(result['rated'])}; "
            f"twin pairs: {len(result['pairs'])}; same-cell groups: {len(result['groups'])}.\n")


def cross_table(name, ratings, yardstick):
    """Stars of one set (rows) against the yardstick (columns), over the ids in ratings."""
    cross = Counter((v, yardstick[i]) for i, v in ratings.items())
    return table([name, 1, 2, 3, 4, 5], [[a, *(cross[(a, b)] for b in range(1, 6))] for a in range(1, 6)])


def token_section(runs_by_name):
    """Mean tokens per reply for {name: [run]}, as report lines; empty when no run has a token column."""
    present = [t for t in TOKENS if any(t in run["tokens"] for group in runs_by_name.values() for run in group)]
    if not present:
        return []
    rows = []
    for name, group in runs_by_name.items():
        used = [run["tokens"] for run in group if any(run["tokens"].values())]
        rows.append([name, len(used), *(f"{sum(u.get(t, 0) for u in used) / len(used):.1f}" if used else "n/a"
                                        for t in present)])
    return ["## Mean tokens per reply (rows with any usage)\n", table(["Model", "Rows", *present], rows)]


def report(prompts, runs):
    """Returns (markdown, passed)."""
    everything = list(prompts.values())
    result = measure(everything, runs)
    if not result["rated"] or not result["pairs"]:
        raise BadInput(f"nothing to judge: {len(result['rated'])} prompts rated by all three models, "
                       f"{len(result['pairs'])} twin pairs")
    out = ["# Far-Term replay: " + f"{CANDIDATE} vs {INCUMBENT}, yardstick {YARDSTICK}\n",
           counts_line(result), "## Pass bars\n", bar_table(result)]

    out.append("## Unusable ratings by kind\n")
    kinds = {m: Counter(runs[(i, m)]["kind"] for i in prompts if runs[(i, m)]["kind"]) for m in MODELS}
    names = sorted({NO_RATING}.union(*kinds.values()))
    out.append(table(["Kind", *MODELS], [[k, *(kinds[m][k] for m in MODELS)] for k in names]))

    out.append("## Rating distribution (prompts rated by all three)\n")
    dist = {m: Counter(result["ratings"][m].values()) for m in MODELS}
    out.append(table(["Model", 1, 2, 3, 4, 5], [[m, *(dist[m][s] for s in range(1, 6))] for m in MODELS]))

    for model in (CANDIDATE, INCUMBENT):
        out.append(f"## {model} (rows) vs {YARDSTICK} (columns)\n")
        out.append(cross_table(model, result["ratings"][model], result["ratings"][YARDSTICK]))

    out.append("## Splits (informational, no verdict)\n")
    out.append("A pair or group that mixes inland and coastal places is in neither of those two splits.\n")
    splits = [("inland", [p for p in everything if not p["coastal"]]),
              ("coastal", [p for p in everything if p["coastal"]])]
    splits += [(f"days_ahead {d}", [p for p in everything if p["days_ahead"] == d])
               for d in sorted({p["days_ahead"] for p in everything})]
    for name, subset in splits:
        part = measure(subset, runs)
        out += [f"### {name}\n", counts_line(part), bar_table(part)]

    out += token_section({m: [run for (_, model), run in runs.items() if model == m] for m in MODELS})

    out.append("## Widest candidate twin disagreements\n")
    ratings = result["ratings"][CANDIDATE]
    apart = [(abs(ratings[a["id"]] - ratings[b["id"]]), a, b) for a, b in result["pairs"]]
    apart = sorted((x for x in apart if x[0]), key=lambda x: (-x[0], int(x[1]["id"]), int(x[2]["id"])))[:10]
    out.append(table(["Stars apart", "Evaluation ids", "Location ids", "Candidate stars", "Window", "km"],
                     [[d, f"{a['id']}, {b['id']}", f"{a['location']}, {b['location']}",
                       f"{ratings[a['id']]}, {ratings[b['id']]}", " ".join(a["window"]),
                       f"{distance_km(a, b):.1f}"] for d, a, b in apart]))

    passed = all(ok for _, _, ok in result["bars"])
    out.append(f"## Verdict: {'PASS' if passed else 'FAIL'}\n")
    return "\n".join(out), passed


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--runs", required=True)
    parser.add_argument("--manifest", required=True)
    args = parser.parse_args(argv)
    try:
        prompts = load_manifest(args.manifest)
        text, passed = report(prompts, load_runs(args.runs, prompts))
    except (BadInput, OSError, ValueError, csv.Error) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2
    print(text)
    return 0 if passed else 1


if __name__ == "__main__":
    sys.exit(main())
