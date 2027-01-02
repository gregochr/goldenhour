#!/usr/bin/env python3
"""Judge the star check against the marks of low-cloud-blend-all-days-plan.md §6 and §10, fixed here.

Usage: python3 -I analyse.py run [--runs run/batch/runs.csv] > run/report.md
Exit 0 = two days passes, 1 = stop, 2 = bad input or no verdict.
"""
import argparse
import csv
import json
import os
import sys
from collections import Counter

# The marks. Fixed before any data.
EXTRA_CHANGE_POINTS = 25    # small-move group: this many points or more above the chance group stops
MIN_TWO_DAY = 30            # usable slots a two-day group needs for a verdict
MIN_THREE_DAY = 10          # usable slots each three-day group needs for a verdict
TWO_DAY = ("higher", "lower", "small", "chance")
GROUPS = TWO_DAY + ("higher3", "lower3")
NAMES = {"higher": "2 days, blend 20+ higher", "lower": "2 days, blend 20+ lower", "small": "2 days, moved < 10",
         "chance": "2 days, today's number twice", "higher3": "3 days, blend 20+ higher",
         "lower3": "3 days, blend 20+ lower"}


class BadInput(Exception):
    """Input that allows no verdict."""


def read_csv(path, required):
    csv.field_size_limit(10_000_000)
    with open(path, newline="", encoding="utf-8") as handle:
        reader = csv.DictReader(handle)
        missing = [c for c in required if c not in (reader.fieldnames or [])]
        if missing:
            raise BadInput(f"{path}: missing columns {', '.join(missing)}")
        return list(reader)


def load_manifest(path):
    slots = {}
    for row in read_csv(path, ("evaluation_id", "group")):
        if row["evaluation_id"] in slots:
            raise BadInput(f"manifest: duplicate evaluation_id {row['evaluation_id']}")
        if row["group"] not in GROUPS:
            raise BadInput(f"manifest: unknown group {row['group']}")
        slots[row["evaluation_id"]] = row["group"]
    if not slots:
        raise BadInput("manifest: no slots")
    return slots


def load_runs(path, slots):
    """{(evaluation_id, 'a'|'b'): (rating or None, 'ok'|'refused'|'failed')}."""
    runs = {}
    for row in read_csv(path, ("label", "model", "rating", "failure")):
        ident, _, side = row["label"].rpartition("-")
        if ident not in slots or side not in ("a", "b"):
            raise BadInput(f"runs: unknown label {row['label']}")
        if row["model"] != "HAIKU_55_T":
            raise BadInput(f"runs: unexpected model {row['model']}")
        if (ident, side) in runs:
            raise BadInput(f"runs: duplicate row for {row['label']}")
        failure = row["failure"]
        if failure.startswith("BatchNotCollected"):
            raise BadInput("runs: a batch was not collected; rerun send.py (it resumes, nothing is paid twice)")
        rating = None
        if not failure and row["rating"].isdigit() and 1 <= int(row["rating"]) <= 5:
            rating = int(row["rating"])
        status = "ok" if rating else ("refused" if failure.startswith("ClaudeRefusal") else "failed")
        runs[(ident, side)] = (rating, status)
    return runs


def measure(slots, runs):
    """Per group: sent slots, usable (before, after) pairs, and the replies missing or refused."""
    result = {g: {"slots": 0, "pairs": [], "refused": 0, "missing": 0} for g in GROUPS}
    for ident, group in slots.items():
        part = result[group]
        part["slots"] += 1
        got = []
        for side in ("a", "b"):
            rating, status = runs.get((ident, side), (None, "failed"))
            if status == "refused":
                part["refused"] += 1
            elif status == "failed":
                part["missing"] += 1
            got.append(rating)
        if None not in got:
            part["pairs"].append(tuple(got))
    return result


def changed(pairs):
    return sum(a != b for a, b in pairs)


def total_move(pairs):
    return sum(b - a for a, b in pairs)


def mean_move(pairs):
    return f"{total_move(pairs) / len(pairs):+.2f}" if pairs else "n/a"


def share(count, of):
    return f"{count}/{of} ({100 * count / of:.1f}%)" if of else "n/a"


def judge(result):
    """(two_day, three_day, checks). two_day is 'pass', 'stop' or 'none'; three_day also 'fail'."""
    checks = []
    pairs = {g: result[g]["pairs"] for g in GROUPS}
    if any(len(pairs[g]) < MIN_TWO_DAY for g in TWO_DAY):
        two = "none"
        checks.append(f"NO VERDICT: a two-day group has under {MIN_TWO_DAY} usable slots.")
    else:
        small, chance = pairs["small"], pairs["chance"]
        # integer arithmetic: sc/ns - cc/nc >= 25/100
        over = (100 * (changed(small) * len(chance) - changed(chance) * len(small))
                >= EXTRA_CHANGE_POINTS * len(small) * len(chance))
        higher_falls = total_move(pairs["higher"]) < 0
        lower_rises = total_move(pairs["lower"]) > 0
        checks.append(f"{'STOP' if over else 'ok'}: small moves changed stars on {share(changed(small), len(small))}"
                      f", chance on {share(changed(chance), len(chance))} (stops at {EXTRA_CHANGE_POINTS} points"
                      " or more above).")
        checks.append(f"{'ok' if higher_falls else 'STOP'}: blend 20+ higher, average star change "
                      f"{mean_move(pairs['higher'])} (must fall).")
        checks.append(f"{'ok' if lower_rises else 'STOP'}: blend 20+ lower, average star change "
                      f"{mean_move(pairs['lower'])} (must rise).")
        two = "pass" if not over and higher_falls and lower_rises else "stop"
    high3, low3 = pairs["higher3"], pairs["lower3"]
    if min(len(high3), len(low3)) < MIN_THREE_DAY:
        three = "none"
        checks.append(f"NO VERDICT, three days ahead: {len(high3)} higher and {len(low3)} lower usable slots "
                      f"(needs {MIN_THREE_DAY} in each).")
    else:
        good = total_move(high3) < 0 and total_move(low3) > 0
        three = "pass" if good else "fail"
        checks.append(f"{'ok' if good else 'FAIL'}: three days, higher {mean_move(high3)} (must fall), lower "
                      f"{mean_move(low3)} (must rise).")
    return two, three, checks


FAR_TAB = "the Batch Far-Term tab of Model Config"


def verdict_line(two, three):
    if two == "stop":
        return f'STOP: do not switch on. On {FAR_TAB}, keep only "Record what it says" ticked, and look.'
    if two == "none":
        return f'NO VERDICT: on {FAR_TAB}, keep only "Record what it says" ticked.'
    if three == "pass":
        return (f'SWITCH ON two and three days ahead: on {FAR_TAB}, tick "Use it two days ahead" and '
                '"Use it three days ahead as well".')
    why = "failed" if three == "fail" else "has no verdict"
    return (f'SWITCH ON two days ahead only (three days ahead {why}): on {FAR_TAB}, tick "Use it two days '
            'ahead" and leave "Use it three days ahead as well" unticked.')


def table(header, rows):
    lines = ["| " + " | ".join(str(h) for h in header) + " |", "|" + "---|" * len(header)]
    lines += ["| " + " | ".join(str(c) for c in row) + " |" for row in rows]
    return "\n".join(lines) + "\n"


def report(slots, runs, notes, cost):
    """Returns (markdown, exit code)."""
    result = measure(slots, runs)
    two, three, checks = judge(result)
    out = ["# Star check\n", f"**{verdict_line(two, three)}**\n", "\n".join(f"- {c}" for c in checks) + "\n"]
    out += [f"- {n}" for n in notes]
    out.append("\n## Counts\n")
    out.append(table(["Group", "Slots", "Usable pairs", "Replies missing", "Replies refused"],
                     [[NAMES[g], result[g]["slots"], len(result[g]["pairs"]), result[g]["missing"],
                       result[g]["refused"]] for g in GROUPS]))
    out.append("## Star change, second reply minus first (first is today's number)\n")
    moves = range(-4, 5)
    rows = []
    for g in GROUPS:
        pairs = result[g]["pairs"]
        counts = Counter(b - a for a, b in pairs)
        rows.append([NAMES[g], *(counts[m] for m in moves), share(changed(pairs), len(pairs)), mean_move(pairs)])
    out.append(table(["Group", *(f"{m:+d}" if m else "0" for m in moves), "Changed", "Mean"], rows))
    out.append("## Cost\n")
    out.append(cost.strip() or "Not recorded.")
    return "\n".join(out) + "\n", {"pass": 0, "stop": 1, "none": 2}[two]


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("run_dir")
    parser.add_argument("--runs", help="runs.csv (default run_dir/batch/runs.csv)")
    args = parser.parse_args(argv)
    try:
        slots = load_manifest(os.path.join(args.run_dir, "manifest.csv"))
        runs_path = args.runs or os.path.join(args.run_dir, "batch", "runs.csv")
        runs = load_runs(runs_path, slots)
        with open(os.path.join(args.run_dir, "selection.json"), encoding="utf-8") as handle:
            notes = json.load(handle)["notes"]
        cost_path = os.path.join(os.path.dirname(runs_path), "cost.txt")
        cost = ""
        if os.path.exists(cost_path):
            with open(cost_path, encoding="utf-8") as handle:
                cost = handle.read()
        text, code = report(slots, runs, notes, cost)
    except (BadInput, OSError, ValueError, KeyError, csv.Error) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2
    print(text)
    return code


if __name__ == "__main__":
    sys.exit(main())
