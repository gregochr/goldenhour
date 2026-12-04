#!/usr/bin/env python3
"""Hotspots: churn times size (docs/engineering/code-quality-plan.md, section 2.4).

    python3 -I scripts/quality/hotspots.py 2026-06-01

Counts the commits that touched each file on origin/main since the given date (merges excluded) and multiplies by
the file's current line count, then prints the top 15 backend `src/main` files and the top 15 frontend `src` files
(tests excluded). A big file nobody touches is cheap debt; a big file touched every week is where the next bug is
written. Run from the repository root, after `git fetch origin`. Stdlib only, no network. Not run in CI: re-run it at
each release and append the top five to the plan's log.
"""

import collections
import os
import subprocess
import sys

TOP = 15
TABLES = (
    ("BACKEND src/main", "backend/src/main/java", (".java",), ()),
    ("FRONTEND src (non-test)", "frontend/src", (".js", ".jsx"), (".test.", ".spec.", "/test/")),
)


def churn_since(since):
    """Commits per path on origin/main since the date."""
    log = subprocess.run(
        ["git", "log", "origin/main", "--since=" + since, "--format=", "--name-only", "--no-merges"],
        capture_output=True, text=True, check=True).stdout.split("\n")
    return collections.Counter(path for path in log if path)


def rows(churn, prefix, extensions, exclude):
    """(score, commits, lines, path) for each matching file that still exists, highest score first."""
    out = []
    for path, commits in churn.items():
        if not path.startswith(prefix) or not path.endswith(extensions):
            continue
        if any(part in path for part in exclude) or not os.path.exists(path):
            continue
        with open(path, errors="ignore") as handle:
            lines = sum(1 for _ in handle)
        out.append((commits * lines, commits, lines, path))
    return sorted(out, reverse=True)


def main(argv):
    """Entry point."""
    if len(argv) != 1:
        print("usage: hotspots.py YYYY-MM-DD", file=sys.stderr)
        return 2
    churn = churn_since(argv[0])
    for title, prefix, extensions, exclude in TABLES:
        print(f"\n== {title}, commits since {argv[0]}: churn x lines (top {TOP}) ==")
        print(f"{'score':>8} {'commits':>7} {'lines':>6}  file")
        for score, commits, lines, path in rows(churn, prefix, extensions, exclude)[:TOP]:
            print(f"{score:>8} {commits:>7} {lines:>6}  {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
