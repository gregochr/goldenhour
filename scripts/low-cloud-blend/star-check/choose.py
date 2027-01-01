#!/usr/bin/env python3
"""Choose the star check's slots (low-cloud-blend-all-days-plan.md §6 and §10) from one or more exports.

Usage: python3 -I choose.py night1.jsonl [night2.jsonl ...] --out run
Writes run/manifest.csv, run/messages/<evaluation_id>.txt and run/selection.json. Exit 0 = selected,
2 = a two-day group is under 30 (add the next night's export) or bad input. Nothing is written on exit 2.
"""
import argparse
import csv
import json
import os
import random
import sys
from collections import Counter

SEED = 20270102
MAX_LOW = 80
MOVED = 20
SMALL = 10
SIZE_TWO_DAY, MIN_TWO_DAY = 50, 30
SIZE_THREE_DAY, MIN_THREE_DAY = 20, 10
FIELDS = ("evaluation_id", "group", "location_id", "target_date", "target_type", "days_ahead", "prompt_hash",
          "today_cone", "today_far", "blend_cone", "blend_far", "trend_t3", "trend_t2", "trend_t1",
          "upwind_now", "upwind_event")
REQUIRED = ("evaluation_id", "location_id", "target_date", "target_type", "days_ahead", "prompt_hash",
            "today_cone", "today_far", "blend_cone", "blend_far", "user_message")
NAMES = {"higher": "two days, blend 20+ higher", "lower": "two days, blend 20+ lower",
         "small": "two days, moved by under 10", "chance": "two days, sent twice on today's number",
         "higher3": "three days, blend 20+ higher", "lower3": "three days, blend 20+ lower"}


class BadInput(Exception):
    """Input that allows no selection."""


def safe_path(p, base=None):
    """Resolves p and requires it to be the working directory or under it; otherwise it is bad input."""
    root = os.path.realpath(base or os.getcwd())
    full = os.path.realpath(os.path.join(root, p))
    if full != root and not full.startswith(root + os.sep):
        raise BadInput(f"{p} is outside the working directory {root}; run from a folder that holds it")
    return full


def read_rows(paths):
    rows = []
    for path in [safe_path(p) for p in paths]:
        with open(path, encoding="utf-8") as handle:
            for number, line in enumerate(handle, start=1):
                if not line.strip():
                    continue
                try:
                    row = json.loads(line)
                except ValueError as error:
                    raise BadInput(f"{path}: line {number} is not JSON ({error})") from None
                missing = [k for k in REQUIRED if k not in row]
                if missing:
                    raise BadInput(f"{path}: line {number} lacks {', '.join(missing)}")
                rows.append(row)
    if not rows:
        raise BadInput('the export is empty: check the night\'s date, and that "Record what it says" was ticked on '
                       'the Batch Far-Term tab of Model Config')
    return rows


def slot(row):
    return (row["location_id"], row["target_date"], row["target_type"])


def eligible(rows):
    """Complete blend, both cone figures at most 80; the latest row of each slot at each days_ahead."""
    latest = {}
    for row in rows:
        values = [row[k] for k in ("today_cone", "today_far", "blend_cone", "blend_far")]
        if row["days_ahead"] not in (2, 3) or any(v is None for v in values):
            continue
        key = (row["days_ahead"], slot(row))
        if key not in latest or row["evaluation_id"] > latest[key]["evaluation_id"]:
            latest[key] = row
    return sorted((r for r in latest.values() if r["today_cone"] <= MAX_LOW and r["blend_cone"] <= MAX_LOW),
                  key=lambda r: r["evaluation_id"])


def move(row):
    return row["blend_cone"] - row["today_cone"]


def spread(pool, size, rng):
    """Up to size rows, one slot each, always taking the place and event used least so far (ties random)."""
    pool = list(pool)
    rng.shuffle(pool)
    places, events, chosen, used = Counter(), Counter(), [], set()
    while len(chosen) < size:
        left = [(places[r["location_id"]], events[r["target_type"]], i, r)
                for i, r in enumerate(pool) if slot(r) not in used]
        if not left:
            break
        row = min(left, key=lambda item: item[:3])[3]
        chosen.append(row)
        used.add(slot(row))
        places[row["location_id"]] += 1
        events[row["target_type"]] += 1
    return chosen


def choose(rows):
    """Returns (groups, notes); raises BadInput if a two-day group is under its minimum."""
    pool = eligible(rows)
    two = [r for r in pool if r["days_ahead"] == 2]
    three = [r for r in pool if r["days_ahead"] == 3]
    wanted = (("higher", two, SIZE_TWO_DAY, lambda r: move(r) >= MOVED),
              ("lower", two, SIZE_TWO_DAY, lambda r: move(r) <= -MOVED),
              ("small", two, SIZE_TWO_DAY, lambda r: abs(move(r)) < SMALL),
              ("chance", two, SIZE_TWO_DAY, lambda r: True),
              ("higher3", three, SIZE_THREE_DAY, lambda r: move(r) >= MOVED),
              ("lower3", three, SIZE_THREE_DAY, lambda r: move(r) <= -MOVED))
    groups, taken = {}, set()
    for name, source, size, test in wanted:
        rng = random.Random(f"{SEED}-{name}")
        groups[name] = spread([r for r in source if test(r) and slot(r) not in taken], size, rng)
        taken.update(slot(r) for r in groups[name])
    short = [f"{NAMES[n]}: {len(groups[n])} (needs {MIN_TWO_DAY})"
             for n in ("higher", "lower", "small", "chance") if len(groups[n]) < MIN_TWO_DAY]
    if short:
        raise BadInput("too few two-day slots; export the next night too and pass both files.\n  "
                       + "\n  ".join(short))
    notes = []
    if min(len(groups["higher3"]), len(groups["lower3"])) < MIN_THREE_DAY:
        notes.append(f"Three days ahead: {len(groups['higher3'])} higher and {len(groups['lower3'])} lower, "
                     f"under {MIN_THREE_DAY} in one: no verdict, only two days ahead can be switched on. None of "
                     "them is sent. (Adding the next night's export may fill them.)")
        groups["higher3"], groups["lower3"] = [], []
    return groups, notes


def write(groups, notes, out):
    out = safe_path(out)
    if out == os.path.realpath(os.getcwd()):
        raise BadInput("--out must be a folder of its own under the working directory, such as run")
    if os.path.exists(os.path.join(out, "batch")):
        raise BadInput(f"{out} already holds a sent check; choose another --out folder")
    messages = safe_path(os.path.join(out, "messages"))
    os.makedirs(messages, exist_ok=True)
    for name in os.listdir(messages):
        os.remove(os.path.join(messages, name))
    with open(os.path.join(out, "manifest.csv"), "w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=FIELDS)
        writer.writeheader()
        for group, rows in groups.items():
            for row in rows:
                writer.writerow({k: group if k == "group" else ("" if row.get(k) is None else row[k])
                                 for k in FIELDS})
                with open(os.path.join(messages, f"{row['evaluation_id']}.txt"), "wb") as message:
                    message.write(row["user_message"].encode("utf-8"))
    summary = {"seed": SEED, "notes": notes, "groups": {n: len(r) for n, r in groups.items()}}
    with open(os.path.join(out, "selection.json"), "w", encoding="utf-8") as handle:
        json.dump(summary, handle, indent=2)
    return summary


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("exports", nargs="+")
    parser.add_argument("--out", required=True)
    args = parser.parse_args(argv)
    try:
        groups, notes = choose(read_rows(args.exports))
        summary = write(groups, notes, args.out)
    except (BadInput, OSError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2
    for name, count in summary["groups"].items():
        events = Counter(r["target_type"] for r in groups[name])
        print(f"{NAMES[name]}: {count} ({events['SUNRISE']} sunrise, {events['SUNSET']} sunset, "
              f"{len({r['location_id'] for r in groups[name]})} places)")
    for note in summary["notes"]:
        print(note)
    print(f"Written to {args.out}. Next: python3 -I send.py {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
