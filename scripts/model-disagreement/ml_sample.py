"""Phase 1, step 1 of the low-cloud disagreement study: the date-stratified sample (the owner runs it).

Plan: docs/engineering/low-cloud-disagreement-plan.md section 3. Reads the P1 export, builds the T+0 units and the
population P (stored cone low < 20, overhead low < 30, ERA5 observer and horizon low present, April 2026 onward,
19 Nov at the home locations set aside), draws the date-stratified sample with its inverse weights, and PRINTS
the funnel, counts per stratum, the expected fetch days and a power table. It then STOPS: nothing is written
without ``--go`` (then ``out/ml_fetch_list.csv``). It never touches the network (the cost estimate is a dry run
over the cache). Standard library only.
"""
from __future__ import annotations

import argparse
import os
import sys
from typing import Dict, List, Optional, Sequence

import md_common as mc
import ml_common as ml
import ml_stats as st
import ml_study as ms

om = mc.om
HERE = os.path.dirname(os.path.abspath(__file__))


def evs_for_power(sample: Sequence[ms.Sampled]) -> List[st.Ev]:
    """The sample as ``Ev`` rows for the power simulation: Y, weight and date as sampled; flags are simulated."""
    return [st.Ev(s.unit.date, s.weight, bool(ms.is_y(s.unit)), None, ms.b_any(s.unit),
                  s.unit.stars is not None and s.unit.stars >= 4, s.stratum) for s in sample]


def cost(models: Dict[str, dict], sample: Sequence[ms.Sampled], cache: str, daily_calls: int):
    """(distinct weighted calls, naive weighted calls, calls not yet cached, requests groups, days)."""
    groups = ms.group_requests(models, [s.unit for s in sample])
    dedup, naive = ms.estimate_calls(groups)
    client = ml.SingleRunsClient(cache, 10 ** 9, dry_run=True)
    for key in ms.ordered_keys(groups):
        mid, run, days = key
        if not run:
            continue
        ml.get_with_fallback(client, models[mid], run, groups[key]["coords"], ms.LAYERS, days)
    return dedup, naive, client.projected_weight, groups, dedup / float(daily_calls)


def power_lines(rows: Sequence[dict], recall: float) -> List[str]:
    """The power table, with its assumptions."""
    L = ["Power (weighted bounds, date-level block bootstrap; %d simulated flag draws per row):" % rows[0]["sims"],
         "  Assumptions, stated: the sample's own units, dates, weights and Y labels are used as drawn. SL2 is",
         "  simulated: a Y unit fires with probability %.2f (recall); a non-Y unit with the probability that makes" % recall,
         "  P(Y | SL2) equal the true precision at the sample's weighted Y rate; flags are independent between",
         "  units; all three voters are assumed to vote. Cells show the share of draws where the criterion's",
         "  one-sided 95%% lower bound clears its threshold (2: >= %s, 3: >= +%s, 4: >= %s)." % (
             st.pct5(st.T_PRECISION), st.pct5(st.T_SEPARATION), st.pct5(st.T_RECALL)),
         "  %-9s %-9s %-9s %-9s %-14s %-14s %s" % ("true prec", "crit 2", "crit 3", "crit 4", "minimums met",
                                                   "mean SL2 units", "mean SL2 dates")]
    for r in rows:
        L.append("  %-9.2f %-9s %-9s %-9s %-14s %-14.1f %.1f" % (
            r["precision"], ms.pct(r["criterion_2"], 0), ms.pct(r["criterion_3"], 0), ms.pct(r["criterion_4"], 0),
            ms.pct(r["minimums"], 0), r["mean_sl2_units"], r["mean_sl2_dates"]))
    L.append("  If criteria 2-4 are unreachable at every precision, STOP and record 'not powered' (plan section 3).")
    return L


def report(funnel, pop, sample, info, cost_t, power, n_sims_recall, args) -> str:
    """The printed funnel, strata, days and power table."""
    L = ["Population funnel (T+0 units):"]
    L += ["  %-52s %7d" % (lab, n) for lab, n in funnel]
    y_units = [u for u in pop if ms.is_y(u)]
    L += ["", "P: %d units; Y (max(observer, horizon) low >= %d): %d units (%s)" % (
        len(pop), ms.Y_THRESH, len(y_units), ms.pct(len(y_units) / len(pop)) if pop else "-"),
          "  Y-dates (date x event cells with a Y unit): %d; clear cells available: %d" % (
              info.y_cells, info.clear_cells_available)]
    for stratum in ("Y", "clear"):
        s = [x for x in sample if x.stratum == stratum]
        cells = {x.unit.cell for x in s}
        L.append("Sample, stratum %-5s %5d units on %4d date cell(s), total weight %.1f" % (
            stratum, len(s), len(cells), sum(x.weight for x in s)))
    homes = sum(1 for x in sample if x.unit.location_id in ms.HOME_IDS)
    L.append("  home-location units: %d; Y units sampled: %d; sample total %d units, weights sum to %.1f (P in covered "
             "groups: %d)" % (homes, sum(1 for x in sample if ms.is_y(x.unit)), len(sample),
                              sum(x.weight for x in sample), len(pop) - info.uncovered_units))
    for lab, items in (("SHORTFALL (fewer clear dates than 2 per Y-date)", info.shortfall),
                       ("NOT COVERED (clear dates in a group with no Y-date; the weights estimate P without them)",
                        info.uncovered)):
        if items:
            L.append("%s:" % lab)
            L += ["    " + x for x in items]
    dedup, naive, todo, groups, days = cost_t
    n_req = sum(1 for k in groups if k[1])
    L += ["", "Cost (P1's weighted-call formula; UKMO 4 points x 2 runs, 3 voters x 4 points, ECMWF 1 point, each "
              "point one weighted call):",
          "  distinct (model, run, point) after sharing: %d weighted calls; with no sharing: %d" % (dedup, naive),
          "  not yet in the cache: %d weighted calls in %d (model, run) group(s)" % (todo, n_req),
          "  expected fetch days at %d weighted calls/day: %.1f (%.1f for what is not yet cached)" % (
              args.daily_calls, days, todo / float(args.daily_calls)),
          "  Phase 0 measured the real cost; if it differs from P1's formula, scale --daily-calls accordingly.", ""]
    sd = st.stratum_dates(evs_for_power(sample))
    L.append("Sampled dates per stratum for the date-level bootstrap: %s (each needs at least %d, else the verdict "
             "is INCONCLUSIVE)." % (", ".join("%s %d" % (k, v) for k, v in sd.items()), st.MIN_STRATUM_DATES))
    L += power_lines(power, n_sims_recall)
    return "\n".join(L)


def main(argv: Optional[List[str]] = None, base: str = ml.SCRIPTS_BASE) -> int:
    """CLI entry point. Exit 0 (stopped, or written with --go), 1 bad input, 2 a path refused."""
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("export", help="the P1 export (export_forecasts.sql output)")
    ap.add_argument("--models", default=ml.DEFAULT_MODELS_PATH)
    ap.add_argument("--cache", default=mc.DEFAULT_CACHE, help="cache dir (default: the shared far-cloud-p1/cache)")
    ap.add_argument("--out", default=os.path.join(HERE, "out"))
    ap.add_argument("--seed", type=int, default=ms.DEFAULT_SEED)
    ap.add_argument("--daily-calls", type=int, default=ms.DEFAULT_DAILY_CALLS,
                    help="weighted calls per UTC day Open-Meteo allows (default %(default)s)")
    ap.add_argument("--power-sims", type=int, default=30)
    ap.add_argument("--power-draws", type=int, default=400)
    ap.add_argument("--power-recall", type=float, default=0.5, help="assumed recall of SL2 in the power table")
    ap.add_argument("--go", action="store_true", help="write out/ml_fetch_list.csv (the owner's explicit go)")
    a = ap.parse_args(argv)
    try:
        a.export = ml.safe_path(a.export, base, must_exist_file=True, suffix=".csv")
        a.models = ml.safe_path(a.models, base, must_exist_file=True, suffix=".json")
        a.out = ml.safe_path(a.out, base)
        a.cache = ml.safe_path(a.cache, base)
    except ValueError as e:
        print("REFUSING PATH: %s" % e)
        return 2
    try:
        models = ml.load_models(a.models, base)
        units, _ = ms.build_units(mc.load_rows(a.export))
    except (OSError, ValueError) as e:
        print("BAD INPUT: %s" % e)
        return 1
    pop, funnel = ms.population(units)
    if not pop:
        print("BAD INPUT: the population is empty\n" + "\n".join("  %-52s %7d" % f for f in funnel))
        return 1
    sample, info = ms.draw_sample(pop, a.seed)
    try:
        cost_t = cost(models, sample, a.cache, a.daily_calls)
    except om.BudgetFileCorrupt as e:
        print("REFUSING TO RUN: %s" % e)
        return 2
    power = power_table_safe(sample, a)
    print(report(funnel, pop, sample, info, cost_t, power, a.power_recall, a))
    if not a.go:
        print("\nSTOPPED. Nothing written, no network touched. Read the days and the power table, then re-run with "
              "--go to write %s." % os.path.join(a.out, "ml_fetch_list.csv"))
        return 0
    path = ml.safe_path(os.path.join(a.out, "ml_fetch_list.csv"), a.out)
    ms.write_fetch_list(path, sample)
    print("\nwrote %s (%d units). Next: ml_fetch.py %s (daily, until done)" % (path, len(sample), path))
    return 0


def power_table_safe(sample: Sequence[ms.Sampled], a) -> List[dict]:
    """The power table for the drawn sample."""
    return st.power_table(evs_for_power(sample), sims=a.power_sims, draws=a.power_draws, seed=a.seed,
                          recall=a.power_recall)


if __name__ == "__main__":
    sys.exit(main())
