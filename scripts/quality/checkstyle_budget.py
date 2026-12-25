#!/usr/bin/env python3
"""Counted budget for the backend code-metrics gate (docs/engineering/code-quality-plan.md, section 2.2).

    python3 -I scripts/quality/checkstyle_budget.py check [--result PATH] [--budget PATH]
    python3 -I scripts/quality/checkstyle_budget.py write [--result PATH] [--budget PATH]
    python3 -I scripts/quality/checkstyle_budget.py compare

The `metrics` Checkstyle execution (backend/checkstyle-metrics.xml) writes every finding as a warning to
backend/target/checkstyle-metrics.xml. This script adds one FileLength finding for each main source file with more than
500 CODE lines (Checkstyle 9.3 cannot skip comments, and the hard gate makes Javadoc compulsory), sets aside the
findings named in backend/checkstyle-metrics-exemptions.json, and compares what is left with two files:

- backend/checkstyle-metrics-budget.json, {"<path from src/main/java/>": {"<CheckName>": n}}: how MANY findings;
- backend/checkstyle-metrics-sizes.json, {"<path>": {"<CheckName>": [value, ...]}}: how BIG each one is, so a file or
  method already over a limit cannot grow while its count stays the same.

`check` (CI) exits 1, naming each case, when a count exceeds its budget (a pair missing from the budget has budget 0),
a budget row is no longer reached, a value is past what its recorded size allows (or has none), an exempt value is
above its ceiling, or an exemption no longer matches a finding. File length, method length and fan-out may reach 10%
above their recorded size, so ordinary work fits; path count, branch count and parameters may not grow at all. A
value below its recorded size passes with a note.

`write` rewrites the budget and the sizes from the result. A recorded size never rises: growth inside the allowance
keeps the old record, and a finding that moved inherits the record it came from. It refuses, exit 1, when the new sum
would exceed the current budget's (creating a budget that does not exist yet is the one exception), when a value is
past what its record allows, or when the sizes file is missing while the budget is not empty. It never touches the
exemptions: a new exemption, or a higher ceiling, is the owner's decision.

`compare` (CI, pull requests) reads the base branch's copies of the exemptions and the sizes, which the workflow puts
in backend/target/metrics-base/, and prints one `::warning::` for each new exemption and each raised `findings`,
ceiling or size. It never fails for a rise: a person decides. A file the base does not have is not compared. CI also
compares the budget's sum with the base's (scripts/quality/ratchet_sum.py).

The source root, the exemptions, the sizes and the base copies are fixed paths beside this script (no command-line
override).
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
BASE_EXEMPTIONS = os.path.join(REPO, "backend", "target", "metrics-base", "exemptions.json")
BASE_SIZES = os.path.join(REPO, "backend", "target", "metrics-base", "sizes.json")
MAX_CODE_LINES = 500
# The limits where a finding may grow to 10% above its recorded size: one line more must not fail a build.
ROOM_TO_GROW = ("ClassFanOutComplexity", "FileLength", "MethodLength")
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


def read_sizes(path=SIZES):
    """The recorded sizes, or None when there is no file yet."""
    data = read_json(path, "sizes")
    valid = data is None or isinstance(data, dict) and all(
        isinstance(checks, dict)
        and all(isinstance(v, list) and v and all(type(n) is int and n > 0 for n in v) for v in checks.values())
        for checks in data.values())
    if not valid:
        raise BudgetError(f"the sizes {path} must be {{file: {{check: [positive integer, ...]}}}}")
    return data


def read_exemptions(path=EXEMPTIONS):
    """The exemptions as {(file, limit): entry}; every entry needs a reason and a ceiling."""
    data = read_json(path, "exemptions")
    if data is None:
        return {}
    if not isinstance(data, list):
        raise BudgetError(f"the exemptions {path} must be a list")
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


def fits(rule, value, record, room):
    """Whether a value is within what its recorded size allows."""
    if room and rule in ROOM_TO_GROW:
        return value * 10 <= record * 11
    return value <= record


def grown_sizes(findings, sizes):
    """(values past what their record allows or without one, pairs now below their record)."""
    grown, shrunk = [], []
    for name in sorted(set(findings) | set(sizes)):
        for rule in sorted(set(findings.get(name, {})) | set(sizes.get(name, {}))):
            got = findings.get(name, {}).get(rule, [])
            recorded = sorted(sizes.get(name, {}).get(rule, []), reverse=True)
            for value, record in zip(got, recorded):
                if not fits(rule, value, record, room=True):
                    most = f", may reach {record * 11 // 10}" if rule in ROOM_TO_GROW else ""
                    grown.append(f"  {name} {rule}: {value} (recorded {record}{most})")
            for value in got[len(recorded):]:
                grown.append(f"  {name} {rule}: {value} (no recorded size)")
            if len(got) < len(recorded) or any(value < record for value, record in zip(got, recorded)):
                shrunk.append(f"  {name} {rule}")
    return grown, shrunk


def match_sizes(findings, sizes, room):
    """(the new records, what is refused) when `findings` succeed `sizes`.

    Each value takes a record from its own file and limit first. A value beyond the old count there is a move, and
    takes a record of the same limit that was left unused elsewhere. The new record is the smaller of the old record
    and the value, so a record never rises. A value past what every record it may take allows is refused.
    """
    records, refused = collections.defaultdict(lambda: collections.defaultdict(list)), []
    spare, arrived = collections.defaultdict(list), []
    for name in sorted(set(findings) | set(sizes)):
        for rule in sorted(set(findings.get(name, {})) | set(sizes.get(name, {}))):
            unmatched = sorted(findings.get(name, {}).get(rule, []), reverse=True)
            recorded = sorted(sizes.get(name, {}).get(rule, []), reverse=True)
            extra = max(0, len(unmatched) - len(recorded))
            for record in recorded:
                value = next((v for v in unmatched if fits(rule, v, record, room)), None)
                if value is None:
                    spare[rule].append(record)
                else:
                    unmatched.remove(value)
                    records[name][rule].append(min(record, value))
            refused += [(name, rule, v, "grew") for v in unmatched[extra:]]
            arrived += [(v, name, rule) for v in unmatched[:extra]]
    for value, name, rule in sorted(arrived, reverse=True):
        usable = sorted(record for record in spare[rule] if fits(rule, value, record, room))
        if usable:
            spare[rule].remove(usable[0])
            records[name][rule].append(min(usable[0], value))
        else:
            refused.append((name, rule, value, "is larger than anything that left"))
    ordered = {f: {rule: sorted(v, reverse=True) for rule, v in c.items()} for f, c in records.items()}
    return ordered, refused


def annotation(text):
    """One GitHub Actions warning line, with the characters that would break out of it escaped."""
    return "::warning::" + text.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")


def compare():
    """Warn, never fail, for every exemption, ceiling or size that is higher than the base branch's."""
    warnings = []
    if os.path.exists(BASE_EXEMPTIONS):
        base, head = read_exemptions(BASE_EXEMPTIONS), read_exemptions()
        for (name, limit), entry in sorted(head.items()):
            before = base.get((name, limit))
            if before is None:
                warnings.append(f"new exemption: {name} {limit} (ceiling {entry['ceiling']})")
                continue
            for key in ("findings", "ceiling"):
                was, now = before.get(key, 1), entry.get(key, 1)
                if now > was:
                    warnings.append(f"exemption {name} {limit}: {key} raised from {was} to {now}")
    base_sizes = read_sizes(BASE_SIZES)
    if base_sizes is not None:
        _, refused = match_sizes(read_sizes() or {}, base_sizes, room=False)
        warnings += [f"recorded size raised: {name} {rule} {value}" for name, rule, value, _ in refused]
    for text in warnings:
        print(annotation(text))
    print(f"compared with the base branch: {len(warnings)} rise(s)")
    return 0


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
    report("Grown (already over a limit and now too much bigger; bring it back within what is allowed):", grown)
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
    if sizes is None and total(budget) > 0:
        print(f"Refusing: {SIZES} is missing but the budget is not empty. Restore it from main; without it any"
              " growth would be recorded.")
        return 1
    records, refused = (findings, []) if sizes is None else match_sizes(findings, sizes, room=True)
    if refused:
        report("Refusing: these would record growth.",
               [f"  {name} {rule}: {value} {why}" for name, rule, value, why in refused])
        return 1
    for target, data in ((path, counts), (SIZES, records)):
        ordered = {f: dict(sorted(data[f].items())) for f in sorted(data)}
        with open(target, "w", encoding="utf-8") as handle:
            json.dump(ordered, handle, indent=2)
            handle.write("\n")
    print(f"Wrote {path}: sum {total(counts)} (was {total(budget)}).")
    return 0


def main(argv):
    """Entry point."""
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("mode", choices=("check", "write", "compare"))
    parser.add_argument("--result", default=DEFAULT_RESULT)
    parser.add_argument("--budget", default=DEFAULT_BUDGET)
    args = parser.parse_args(argv)
    try:
        if args.mode == "compare":
            return compare()
        result, budget = read_result(args.result), read_budget(args.budget)
        return check(result, budget) if args.mode == "check" else write(result, budget, args.budget)
    except BudgetError as exc:
        print(exc)
        return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
