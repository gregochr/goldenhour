#!/usr/bin/env python3
"""Counted budget for the backend code-metrics gate (docs/engineering/code-quality-plan.md, section 2.2).

    python3 -I scripts/quality/checkstyle_budget.py check [--result PATH] [--budget PATH]
    python3 -I scripts/quality/checkstyle_budget.py write [--result PATH] [--budget PATH]

The `metrics` Checkstyle execution (backend/checkstyle-metrics.xml) writes every finding as a warning to
backend/target/checkstyle-metrics.xml. This script counts them per (file, check) and compares the counts with
backend/checkstyle-metrics-budget.json, shape {"<path from src/main/java/>": {"<CheckName>": n}}. `check` (CI) exits 1
when any count exceeds its budget (a pair missing from the budget has budget 0) or when the budget lists a count the
result no longer reaches (a stale row: lower the budget with `write`), naming each pair, and exits 0 otherwise.

`write` rewrites the budget from the result and refuses, exit 1, when the new sum would exceed the current budget's
sum (creating a budget file that does not exist yet is the one exception). A cleanup PR lowers rows, a pure move
re-homes rows at an equal sum, and nothing raises the total. CI repeats the sum comparison against the base branch
(scripts/quality/ratchet_sum.py), so editing the budget by hand does not help.
"""

import argparse
import collections
import json
import os
import sys
import xml.etree.ElementTree as ET

SOURCE_ROOT = "src/main/java/"
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
DEFAULT_RESULT = os.path.join(REPO, "backend", "target", "checkstyle-metrics.xml")
DEFAULT_BUDGET = os.path.join(REPO, "backend", "checkstyle-metrics-budget.json")


def file_key(name):
    """The path from src/main/java/ onward, with forward slashes, so a runner and a laptop agree."""
    name = name.replace("\\", "/")
    index = name.find(SOURCE_ROOT)
    return name[index + len(SOURCE_ROOT):] if index >= 0 else name


def check_name(source):
    """`com.puppycrawl...MethodLengthCheck` becomes `MethodLength`."""
    simple = (source or "unknown").rsplit(".", 1)[-1]
    return simple[:-len("Check")] if simple.endswith("Check") else simple


class BudgetError(Exception):
    """A result or budget file that cannot be read or has the wrong shape."""


def read_result(path):
    """Counts from a Checkstyle XML report as {file: {check: n}}."""
    counts = collections.defaultdict(lambda: collections.defaultdict(int))
    try:
        root = ET.parse(path).getroot()
    except (OSError, ET.ParseError) as exc:
        raise BudgetError(f"cannot read the Checkstyle result {path}: {exc}") from exc
    for node in root.iter("file"):
        key = file_key(node.get("name", ""))
        for error in node.iter("error"):
            counts[key][check_name(error.get("source"))] += 1
    return {f: dict(c) for f, c in counts.items()}


def read_budget(path):
    """The budget, or an empty one when the file does not exist (so a first run fails loudly)."""
    if not os.path.exists(path):
        return {}
    try:
        with open(path, encoding="utf-8") as handle:
            data = json.load(handle)
    except (OSError, ValueError) as exc:
        raise BudgetError(f"cannot read the budget {path}: {exc}") from exc
    valid = isinstance(data, dict) and all(
        isinstance(checks, dict)
        and all(isinstance(rule, str) and type(n) is int and n >= 0 for rule, n in checks.items())
        for checks in data.values())
    if not valid:
        raise BudgetError(f"the budget {path} must be {{file: {{check: non-negative integer}}}}")
    return data


def total(counts):
    """The sum of every count."""
    return sum(n for checks in counts.values() for n in checks.values())


def check(result, budget):
    """Print every offending pair and return the exit code."""
    over, stale = [], []
    for name in sorted(set(result) | set(budget)):
        for rule in sorted(set(result.get(name, {})) | set(budget.get(name, {}))):
            got, allowed = result.get(name, {}).get(rule, 0), budget.get(name, {}).get(rule, 0)
            if got > allowed:
                over.append(f"  {name} {rule}: {got} (budget {allowed})")
            elif got < allowed:
                stale.append(f"  {name} {rule}: {got} (budget {allowed})")
    if over:
        print("Over budget (new debt; fix the code, never raise the budget):")
        print("\n".join(over))
    if stale:
        print("Stale budget rows (debt paid down or moved; run `checkstyle_budget.py write` and commit):")
        print("\n".join(stale))
    print(f"result={total(result)} budget={total(budget)}")
    return 1 if over or stale else 0


def write(result, budget, path):
    """Rewrite the budget from the result unless that would raise its sum."""
    if os.path.exists(path) and total(result) > total(budget):
        print(f"Refusing: the new sum {total(result)} exceeds the current budget's {total(budget)}.")
        return 1
    ordered = {f: dict(sorted(result[f].items())) for f in sorted(result)}
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(ordered, handle, indent=2)
        handle.write("\n")
    print(f"Wrote {path}: sum {total(result)} (was {total(budget)}).")
    return 0


def main(argv):
    """Entry point."""
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("mode", choices=("check", "write"))
    parser.add_argument("--result", default=DEFAULT_RESULT)
    parser.add_argument("--budget", default=DEFAULT_BUDGET)
    args = parser.parse_args(argv)
    try:
        result, budget = read_result(args.result), read_budget(args.budget)
    except BudgetError as exc:
        print(exc)
        return 2
    return check(result, budget) if args.mode == "check" else write(result, budget, args.budget)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
