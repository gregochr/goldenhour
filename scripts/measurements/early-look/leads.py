#!/usr/bin/env python3
"""Low-cloud gap by lead day (docs/engineering/forecast-horizon-story-plan.md section 1). Standard library only.

Exploratory: worked out after the early-look check, not part of its pass mark. For leads 0 to 6 it takes the mean
absolute difference in low cloud at the event hour, forecast against ERA5 and against the same-day forecast, over the
archived runs, the viewpoints and both events.

The "hint" block counts the early-look check's screen-level answers at leads 4 to 6, and how many matched each outcome.

Usage: leads.py. Reads ``fetch.CACHE_DIR`` and writes by-day.json to ``fetch.OUT_DIR``.
"""
from __future__ import annotations

import argparse
import math
import os
import random
import sys
from datetime import date, timedelta
from typing import Dict, List, Optional, Tuple

sys.dont_write_bytecode = True
import fetch  # noqa: E402
import score  # noqa: E402

LEADS = tuple(range(7))
VAR = "cloud_cover_low"
SEED = 7
DRAWS = 1000
BLOCK_RUNS = 4
COMPARISONS = ("vs_era5", "vs_same_day")
HINT_LEADS = (4, 5, 6)
HINT_WORDS = ("Promising", "Unclear", "Grim")  # in class-code order: 0, 1, 2
STEPS = ((0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 6), (3, 6))


class Tally:
    """Sum of absolute differences, pairs counted and pairs skipped for a missing value."""

    def __init__(self) -> None:
        self.total, self.pairs, self.skipped = 0.0, 0, 0

    def add(self, x: Optional[float], y: Optional[float]) -> None:
        """Count one pair, or skip it when either side is missing."""
        if x is None or y is None:
            self.skipped += 1
        else:
            self.total += abs(x - y)
            self.pairs += 1

    def merge(self, other: "Tally") -> None:
        """Add another tally to this one."""
        self.total += other.total
        self.pairs += other.pairs
        self.skipped += other.skipped

    def mean(self) -> Optional[float]:
        """Mean absolute difference, or None with no pairs."""
        return self.total / self.pairs if self.pairs else None


def value(series, when) -> Optional[float]:
    """Low cloud at one hour, or None."""
    return None if series is None else series.get(when, VAR)


def event_stamp(point: fetch.Coord, day: date, event: str) -> str:
    """The Open-Meteo timestamp of the event hour at a point."""
    return score.stamp(score.event_hour(fetch.event_time(point[0], point[1], day, event), event))


def run_tallies(data: score.Data, runs: List[date]) -> Dict[int, List[Dict[str, Tally]]]:
    """lead -> one {comparison: Tally} per run, over every viewpoint and both events."""
    out: Dict[int, List[Dict[str, Tally]]] = {lead: [] for lead in LEADS}
    for run in runs:
        forecast = data.early[run]
        for lead in LEADS:
            day = run + timedelta(days=lead)
            tallies = {name: Tally() for name in COMPARISONS}
            for event in fetch.EVENTS:
                for point in fetch.all_points():
                    when = event_stamp(point, day, event)
                    early = value(forecast.get(point), when)
                    tallies["vs_era5"].add(early, value(data.b.get(point), when))
                    tallies["vs_same_day"].add(early, value(data.a.get(point), when))
            out[lead].append(tallies)
    return out


def total(rows: List[Dict[str, Tally]], name: str, picks: List[int]) -> Tally:
    """One comparison's tally over the picked runs (repeats count again)."""
    out = Tally()
    for i in picks:
        out.merge(rows[i][name])
    return out


def block_draws(n_runs: int, draws: int = DRAWS, block: int = BLOCK_RUNS, seed: int = SEED) -> List[List[int]]:
    """Seeded moving-block resamples of run indices, each ``n_runs`` long."""
    rng = random.Random(seed)
    length = min(block, n_runs)
    out = []
    for _ in range(draws):
        picks: List[int] = []
        while len(picks) < n_runs:
            start = rng.randrange(n_runs - length + 1)
            picks.extend(range(start, start + length))
        out.append(picks[:n_runs])
    return out


def interval(values: List[float]) -> Optional[List[float]]:
    """Central 95 per cent of the bootstrap values."""
    if not values:
        return None
    ordered = sorted(values)
    cut = int(0.025 * len(ordered))
    return [ordered[cut], ordered[len(ordered) - cut - 1]]


def rounded(x: Optional[float]) -> Optional[int]:
    """Half-up to a whole percentage point."""
    return None if x is None else int(math.floor(x + 0.5))


def reference(data: score.Data, start: date, end: date) -> Tally:
    """A forecast for another day in the same month (same viewpoint and event) against ERA5."""
    groups: Dict[tuple, List[Tuple[Optional[float], Optional[float]]]] = {}
    for event in fetch.EVENTS:
        for point in fetch.all_points():
            day = start
            while day <= end:
                when = event_stamp(point, day, event)
                groups.setdefault((event, point, day.year, day.month), []).append(
                    (value(data.a.get(point), when), value(data.b.get(point), when)))
                day += timedelta(days=1)
    out = Tally()
    for days in groups.values():
        for i, (_, outcome) in enumerate(days):
            for j, (forecast, _) in enumerate(days):
                if i != j:
                    out.add(forecast, outcome)
    return out


def hint_counts(samples: List[score.Sample]) -> dict:
    """Screen-level answers at leads 4 to 6 with forecast and both outcomes present: how many were shown and held."""
    usable = [s for s in samples if s.region == score.SCREEN and s.lead in HINT_LEADS
              and None not in (s.fc, s.a, s.b)]

    def counts(group: List[score.Sample]) -> Dict[str, int]:
        return {"shown": len(group), "held_final_forecast": sum(1 for s in group if s.a == s.fc),
                "held_era5": sum(1 for s in group if s.b == s.fc)}

    return {"leads": list(HINT_LEADS), "overall": counts(usable),
            "words": {word: counts([s for s in usable if s.fc == code]) for code, word in enumerate(HINT_WORDS)}}


def analyse(data: score.Data, runs: List[date], start: date, end: date, draws: int = DRAWS) -> dict:
    """Everything written to by-day.json, apart from the description of the inputs."""
    tallies = run_tallies(data, runs)
    every = list(range(len(runs)))
    samples = block_draws(len(runs), draws) if runs else []
    boot = {(lead, name): [total(tallies[lead], name, picks).mean() for picks in samples]
            for lead in LEADS for name in COMPARISONS}
    leads = []
    for lead in LEADS:
        row: dict = {"lead": lead}
        for name in COMPARISONS:
            t = total(tallies[lead], name, every)
            row[name] = {"value": t.mean(), "rounded": rounded(t.mean()),
                         "ci95": interval([v for v in boot[(lead, name)] if v is not None]),
                         "pairs": t.pairs, "skipped": t.skipped}
        leads.append(row)
    steps = []
    for a, b in STEPS:
        row = {"from": a, "to": b}
        for name in COMPARISONS:
            x, y = leads[a][name]["value"], leads[b][name]["value"]
            diffs = [q - p for p, q in zip(boot[(a, name)], boot[(b, name)]) if p is not None and q is not None]
            row[name] = {"value": None if x is None or y is None else y - x, "ci95": interval(diffs)}
        steps.append(row)
    ref = reference(data, start, end)
    return {"leads": leads, "steps": steps,
            "reference_vs_era5": {"value": ref.mean(), "rounded": rounded(ref.mean()),
                                  "pairs": ref.pairs, "skipped": ref.skipped}}


def main(argv: Optional[List[str]] = None) -> int:
    """Command line entry point."""
    argparse.ArgumentParser(description=__doc__.splitlines()[0]).parse_args(argv)
    data = score.load(fetch.CACHE_DIR, fetch.plan_requests())
    runs = [r for r in fetch.run_dates() if data.early.get(r)]
    start, end = fetch.START, fetch.END
    result = {
        "note": "Exploratory: worked out after the early-look check, not part of its pass mark. "
                "Mean absolute difference in low cloud at the event hour, in percentage points.",
        "bootstrap": {"seed": SEED, "draws": DRAWS, "block_runs": BLOCK_RUNS},
        "events": list(fetch.EVENTS),
        "viewpoints": [{"region": region, "lat": p[0], "lon": p[1]}
                       for region, points in fetch.REGIONS.items() for p in points],
        "run_count": len(runs),
        "runs": [r.isoformat() for r in runs],
        "target_dates": [(runs[0] + timedelta(days=min(LEADS))).isoformat(),
                         (runs[-1] + timedelta(days=max(LEADS))).isoformat()] if runs else [],
        "reference_dates": [start.isoformat(), end.isoformat()],
    }
    result.update(analyse(data, runs, start, end))
    result["hint"] = hint_counts(score.build_samples(data, start, end)[0])
    os.makedirs(fetch.OUT_DIR, exist_ok=True)
    fetch.atomic_write_json(os.path.join(fetch.OUT_DIR, "by-day.json"), result)
    return 0


if __name__ == "__main__":
    sys.exit(main())
