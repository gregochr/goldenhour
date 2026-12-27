#!/usr/bin/env python3
"""Sum ratchet for the code-quality budgets (docs/engineering/code-quality-plan.md, section 2.3).

    python3 -I scripts/quality/ratchet_sum.py --base FILE --head FILE

Sums a JSON file of either shape: the ESLint bulk suppressions, {file: {rule: {"count": n}}}, or the Checkstyle
budget, {file: {check: n}}. Prints `base=<n> head=<n>` and exits 1 when the head's sum exceeds the base's.

CI runs it on a pull request with the base branch's copy of the file, so a per-file budget can be moved or lowered
but the total can never rise, whatever the file says. A missing or empty base (the first PR that adds the file)
passes.
"""

import argparse
import json
import os
import sys


def is_count(value):
    """A non-negative integer that is not a bool (True and 3.0 must not pass as counts)."""
    return type(value) is int and value >= 0


def leaf_sum(node):
    """Sum a leaf: an int, a {"count": n} object, or a mapping of either. Anything else raises ValueError."""
    if is_count(node):
        return node
    if isinstance(node, dict):
        if "count" in node:
            if not is_count(node["count"]):
                raise ValueError(f"count must be a non-negative integer, got {node['count']!r}")
            return node["count"]
        return sum(leaf_sum(child) for child in node.values())
    raise ValueError(f"expected a count or an object, got {node!r}")


def file_sum(path):
    """The sum of a budget file, or None when it is missing or empty."""
    if not os.path.isfile(path) or os.path.getsize(path) == 0:
        return None
    with open(path, encoding="utf-8") as handle:
        data = json.load(handle)
    if not isinstance(data, dict):
        raise ValueError("the top level must be an object")
    return leaf_sum(data)


def main(argv):
    """Entry point."""
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--base", required=True)
    parser.add_argument("--head", required=True)
    args = parser.parse_args(argv)
    try:
        head, base = file_sum(args.head), file_sum(args.base)
    except (OSError, ValueError) as exc:
        print(f"cannot sum the budget files: {exc}")
        return 2
    if head is None:
        print(f"head file {args.head} is missing or empty")
        return 1
    if base is None:
        print(f"no base file at {args.base} (first PR): head={head}")
        return 0
    print(f"base={base} head={head}")
    return 1 if head > base else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
