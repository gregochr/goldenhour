#!/usr/bin/env python3
"""Counted budget for the backend code-metrics gate (docs/engineering/code-quality-plan.md, section 2.2).

    python3 -I scripts/quality/checkstyle_budget.py check [--result PATH] [--budget PATH]
    python3 -I scripts/quality/checkstyle_budget.py write [--result PATH] [--budget PATH]

The `metrics` Checkstyle execution (backend/checkstyle-metrics.xml) writes every finding as a warning to
backend/target/checkstyle-metrics.xml. This script adds one FileLength finding for each main source file with more than
500 CODE lines (Checkstyle 9.3 cannot skip comments, and the hard gate makes Javadoc compulsory), sets aside the
findings named in backend/checkstyle-metrics-exemptions.json, and compares what is left with two files:

- backend/checkstyle-metrics-budget.json, {"<path from src/main/java/>": {"<CheckName>": n}}: how MANY findings;
- backend/checkstyle-metrics-sizes.json, {"<path>": {"<CheckName>": [value, ...]}}: how BIG each one is, so a file or
  method already over a limit cannot grow while its count stays the same.

`check` (CI) exits 1, naming each case, when a count exceeds its budget (a pair missing from the budget has budget 0),
a budget row is no longer reached, a value is above (or has no) recorded size, an exempt value is above its ceiling,
or an exemption no longer matches a finding. A value BELOW its recorded size passes with a note.

`write` rewrites the budget and the sizes from the result. It refuses, exit 1, when the new sum would exceed the
current budget's (creating a budget that does not exist yet is the one exception) or when a value would grow. A
cleanup PR lowers rows, a pure move re-homes them, and nothing raises the total. It never touches the exemptions:
a new exemption, or a higher ceiling, is the owner's decision. CI repeats the sum comparison against the base branch
(scripts/quality/ratchet_sum.py), so editing the budget by hand does not help.

The source root, the exemptions and the sizes are fixed paths beside this script (no command-line override).
"""

import argparse
import collections
import json
import os
import re
import sys
import xml.etree.ElementTree as ET

SOURCE_ROOT = "src/main/java/"
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
DEFAULT_RESULT = os.path.join(REPO, "backend", "target", "checkstyle-metrics.xml")
DEFAULT_BUDGET = os.path.join(REPO, "backend", "checkstyle-metrics-budget.json")
SOURCES = os.path.join(REPO, "backend", "src", "main", "java")
EXEMPTIONS = os.path.join(REPO, "backend", "checkstyle-metrics-exemptions.json")
SIZES = os.path.join(REPO, "backend", "checkstyle-metrics-sizes.json")
MAX_CODE_LINES = 500
LIMITS = ("ClassFanOutComplexity", "CyclomaticComplexity", "FileLength", "MethodLength", "NPathComplexity",
          "ParameterNumber")
EXEMPTION_KEYS = {"file", "limit", "findings", "ceiling", "reason", "lowerIn"}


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
    """A result, budget, sizes or exemptions file that cannot be read or has the wrong shape."""


def measured(check, message):
    """The value a finding measured, from Checkstyle's English message (the config pins localeLanguage=en)."""
    pattern = r"\(found ([\d,]+)\)" if check == "ParameterNumber" else r" is ([\d,]+)"
    match = re.search(pattern, message or "")
    if not match:
        raise BudgetError(f"cannot read the value of a {check} finding from its message: {message!r}")
    return int(match.group(1).replace(",", ""))


def read_result(path):
    """Findings from a Checkstyle XML report as {file: {check: [value, ...]}}."""
    values = collections.defaultdict(lambda: collections.defaultdict(list))
    try:
        root = ET.parse(path).getroot()
    except (OSError, ET.ParseError) as exc:
        raise BudgetError(f"cannot read the Checkstyle result {path}: {exc}") from exc
    for node in root.iter("file"):
        key = file_key(node.get("name", ""))
        for error in node.iter("error"):
            rule = check_name(error.get("source"))
            values[key][rule].append(measured(rule, error.get("message")))
    return {f: dict(c) for f, c in values.items()}


# One token of Java that matters for counting: comments and every kind of literal, so that `//` or `/*` inside a
# string or a character is not read as a comment. Order matters: a text block before a string.
JAVA_TOKEN = re.compile(
    r"""(?P<comment>//[^\n]*|/\*.*?(?:\*/|\Z))
      | (?P<literal>\"\"\"(?:\\.|[^\\])*?\"\"\"|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')
      | (?P<newline>\n)
      | (?P<code>[^\s"'/]+|\S)""",
    re.DOTALL | re.VERBOSE)


def code_lines(text):
    """Lines that hold something other than white space and comments. A text block's non-blank lines count."""
    lines, line = set(), 1
    for token in JAVA_TOKEN.finditer(text):
        kind, value = token.lastgroup, token.group()
        if kind == "literal":
            for offset, part in enumerate(value.split("\n")):
                if part.strip():
                    lines.add(line + offset)
        elif kind == "code":
            lines.add(line)
        line += value.count("\n")
    return len(lines)


def long_files():
    """{file: code lines} for every main source file over the limit."""
    found = {}
    for folder, _, names in os.walk(SOURCES):
        for name in names:
            if name.endswith(".java"):
                path = os.path.join(folder, name)
                with open(path, encoding="utf-8") as handle:
                    count = code_lines(handle.read())
                if count > MAX_CODE_LINES:
                    found[os.path.relpath(path, SOURCES).replace(os.sep, "/")] = count
    return found


def all_findings(result):
    """The Checkstyle findings plus this script's own FileLength ones, each list largest first."""
    findings = {f: {rule: sorted(v, reverse=True) for rule, v in checks.items() if rule != "FileLength"}
                for f, checks in result.items()}
    for name, count in long_files().items():
        findings.setdefault(name, {})["FileLength"] = [count]
    return {f: c for f, c in findings.items() if c}


def read_json(path, what):
    """A JSON file, or None when it does not exist."""
    if not os.path.exists(path):
        return None
    try:
        with open(path, encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, ValueError) as exc:
        raise BudgetError(f"cannot read the {what} {path}: {exc}") from exc


def read_sizes():
    """The recorded sizes, or None when there is no file yet."""
    data = read_json(SIZES, "sizes")
    valid = data is None or isinstance(data, dict) and all(
        isinstance(checks, dict)
        and all(isinstance(v, list) and v and all(type(n) is int and n > 0 for n in v) for v in checks.values())
        for checks in data.values())
    if not valid:
        raise BudgetError(f"the sizes {SIZES} must be {{file: {{check: [positive integer, ...]}}}}")
    return data


def read_exemptions():
    """The exemptions as {(file, limit): entry}; every entry needs a reason and a ceiling."""
    data = read_json(EXEMPTIONS, "exemptions")
    if data is None:
        return {}
    if not isinstance(data, list):
        raise BudgetError(f"the exemptions {EXEMPTIONS} must be a list")
    entries = {}
    for entry in data:
        if not isinstance(entry, dict) or not set(entry) <= EXEMPTION_KEYS:
            raise BudgetError(f"an exemption must be an object with only {sorted(EXEMPTION_KEYS)}: {entry!r}")
        name, limit = entry.get("file"), entry.get("limit")
        label = f"{name} {limit}"
        if not isinstance(name, str) or limit not in LIMITS:
            raise BudgetError(f"exemption {label}: needs a file and a limit from {', '.join(LIMITS)}")
        if not isinstance(entry.get("reason"), str) or not entry["reason"].strip():
            raise BudgetError(f"exemption {label}: has no reason")
        for key, value in (("ceiling", entry.get("ceiling")), ("findings", entry.get("findings", 1))):
            if type(value) is not int or value < 1:
                raise BudgetError(f"exemption {label}: {key} must be a positive integer")
        if (name, limit) in entries:
            raise BudgetError(f"exemption {label}: listed twice")
        entries[(name, limit)] = entry
    return entries


def apply_exemptions(findings, exemptions):
    """(what the budget counts, ceiling breaches, stale exemptions). The largest findings are the exempt ones."""
    rest = {f: dict(c) for f, c in findings.items()}
    over, stale = [], []
    for (name, limit), entry in sorted(exemptions.items()):
        values = rest.get(name, {}).pop(limit, [])
        exempt = entry.get("findings", 1)
        if len(values) < exempt:
            stale.append(f"  {name} {limit}: {len(values)} findings (exempts {exempt})")
        if values[:exempt] and values[0] > entry["ceiling"]:
            over.append(f"  {name} {limit}: {values[0]} (ceiling {entry['ceiling']})")
        if values[exempt:]:
            rest[name][limit] = values[exempt:]
    return {f: c for f, c in rest.items() if c}, over, stale


def counts_of(findings):
    """{file: {check: n}} from {file: {check: [value, ...]}}."""
    return {f: {rule: len(v) for rule, v in checks.items()} for f, checks in findings.items()}


def grown_sizes(findings, sizes):
    """(values above or without a recorded size, values now below one)."""
    grown, shrunk = [], []
    for name in sorted(set(findings) | set(sizes)):
        for rule in sorted(set(findings.get(name, {})) | set(sizes.get(name, {}))):
            got, recorded = findings.get(name, {}).get(rule, []), sizes.get(name, {}).get(rule, [])
            for value, allowed in zip(got, recorded):
                if value > allowed:
                    grown.append(f"  {name} {rule}: {value} (recorded {allowed})")
            for value in got[len(recorded):]:
                grown.append(f"  {name} {rule}: {value} (no recorded size)")
            if len(got) < len(recorded) or any(value < allowed for value, allowed in zip(got, recorded)):
                shrunk.append(f"  {name} {rule}")
    return grown, shrunk


def raised_sizes(findings, sizes):
    """What `write` must not record. A value may come from another file (a move), never grow where it is."""
    refused, spare, arrived = [], collections.defaultdict(list), []
    for name in sorted(set(findings) | set(sizes)):
        for rule in sorted(set(findings.get(name, {})) | set(sizes.get(name, {}))):
            unmatched = list(findings.get(name, {}).get(rule, []))
            recorded = sizes.get(name, {}).get(rule, [])
            extra = max(0, len(unmatched) - len(recorded))
            for allowed in recorded:
                fits = next((v for v in unmatched if v <= allowed), None)
                if fits is None:
                    spare[rule].append(allowed)
                else:
                    unmatched.remove(fits)
            refused += [f"  {name} {rule}: {v} grew" for v in unmatched[extra:]]
            arrived += [(v, name, rule) for v in unmatched[:extra]]
    for value, name, rule in sorted(arrived, reverse=True):
        room = sorted(v for v in spare[rule] if v >= value)
        if room:
            spare[rule].remove(room[0])
        else:
            refused.append(f"  {name} {rule}: {value} is larger than anything that left")
    return refused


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


def report(title, lines):
    """Print a heading and its lines, when there are any."""
    if lines:
        print(title)
        print("\n".join(lines))


def check(result, budget):
    """Print every offending pair and return the exit code."""
    findings, over_ceiling, unused = apply_exemptions(all_findings(result), read_exemptions())
    counts = counts_of(findings)
    over, stale = [], []
    for name in sorted(set(counts) | set(budget)):
        for rule in sorted(set(counts.get(name, {})) | set(budget.get(name, {}))):
            got, allowed = counts.get(name, {}).get(rule, 0), budget.get(name, {}).get(rule, 0)
            if got > allowed:
                over.append(f"  {name} {rule}: {got} (budget {allowed})")
            elif got < allowed:
                stale.append(f"  {name} {rule}: {got} (budget {allowed})")
    grown, shrunk = grown_sizes(findings, read_sizes() or {})
    report("Over budget (new debt; fix the code, never raise the budget):", over)
    report("Stale budget rows (debt paid down or moved; run `checkstyle_budget.py write` and commit):", stale)
    report("Grown (already over a limit and now bigger; make it no bigger than recorded):", grown)
    report("Over an exemption's ceiling (shrink it; only the owner raises a ceiling):", over_ceiling)
    report("Stale exemptions (lower `findings`, or delete the entry):", unused)
    report("Note: smaller than recorded (`write` tightens this; not a failure):", shrunk)
    print(f"result={total(counts)} budget={total(budget)}")
    return 1 if over or stale or grown or over_ceiling or unused else 0


def write(result, budget, path):
    """Rewrite the budget and the sizes from the result unless that would raise the sum or a size."""
    findings, _, _ = apply_exemptions(all_findings(result), read_exemptions())
    counts = counts_of(findings)
    if os.path.exists(path) and total(counts) > total(budget):
        print(f"Refusing: the new sum {total(counts)} exceeds the current budget's {total(budget)}.")
        return 1
    sizes = read_sizes()
    refused = [] if sizes is None else raised_sizes(findings, sizes)
    if refused:
        report("Refusing: these would record growth.", refused)
        return 1
    for target, data in ((path, counts), (SIZES, findings)):
        ordered = {f: dict(sorted(data[f].items())) for f in sorted(data)}
        with open(target, "w", encoding="utf-8") as handle:
            json.dump(ordered, handle, indent=2)
            handle.write("\n")
    print(f"Wrote {path}: sum {total(counts)} (was {total(budget)}).")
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
        return check(result, budget) if args.mode == "check" else write(result, budget, args.budget)
    except BudgetError as exc:
        print(exc)
        return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
