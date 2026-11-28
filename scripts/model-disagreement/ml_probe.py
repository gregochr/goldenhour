"""Phase 0 of the low-cloud disagreement study: does a lead-fair replay reproduce production? (the owner runs it)

Plan: docs/engineering/low-cloud-disagreement-plan.md section 2. Subcommands:

* ``meta``       per model, ``/data/<model>/static/meta.json`` if Open-Meteo serves it (latency evidence).
* ``retention``  per model, one run per month back to 2026-02 plus the candidate runs around a collection time.
* ``align``      the gate: UK 2 km lead-fair run against production's stored low cloud on 10 dated T+0 units.
* ``case``       the 19 Nov worked example (descriptive only).

Every subcommand stops cleanly (exit 2) on a spent budget or a rate limit, and supports ``--dry-run`` (plans and
prints the weighted calls without fetching) and ``--no-wait``. Read Open-Meteo's usage before and after a run:
the weighted-call count printed here is P1's ASSUMED formula, not the real cost. Never run on the same UTC day
as a P1 or ``md_fetch.py`` fetch (one shared cache and one budget counter, but the free limit is per day).
Standard library only.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import random
import sys
from collections import namedtuple
from datetime import datetime, timedelta, timezone
from typing import Callable, Dict, List, Optional, Sequence, Tuple

import md_common as mc
import ml_common as ml

om = mc.om
HERE = os.path.dirname(os.path.abspath(__file__))
META_URL = "https://api.open-meteo.com/data/%s/static/meta.json"
RETENTION_START = (2026, 2)
DEFAULT_DATE, DEFAULT_COLLECTION, DEFAULT_EVENT = "2026-11-19", "13:33", "15:58:01"
DEFAULT_SEED = 20261128
MAE_MAX, WITHIN, NEED_FRAC = 15, 20, 0.8
LOW_ONLY = ml.CONE_LOW
LAYERS = list(om.CLOUD_VARS)

Rule = namedtuple("Rule", "name run_step slot_shift")
BASE_RULE = Rule("lead-fair run, production slot hour", 0, 0)
DIAGNOSIS_RULES = (Rule("previous run on the cycle", -1, 0), Rule("next run on the cycle", +1, 0),
                   Rule("slot hour - 1 h", 0, -1), Rule("slot hour + 1 h", 0, +1))


def cost_footer(client: om.Client) -> str:
    """The weighted-call reminder every subcommand prints."""
    if client.dry_run:
        spent = "dry run: %d request(s), %d weighted call(s) WOULD be spent" % (
            client.projected_requests, client.projected_weight)
    else:
        spent = "%d weighted call(s) spent by this run (P1's assumed formula, NOT the real cost)" % client.weight_spent
    return ("\n%s.\nRead Open-Meteo's usage (dashboard or response headers) BEFORE and AFTER this command and "
            "report the measured cost: Phase 1's day estimate uses it.\n%s" % (spent, client.summary()))


def _month_runs(now: datetime) -> List[datetime]:
    """The 00 UTC run on the 15th of every month from 2026-02 to ``now`` (future 15ths are left out)."""
    y, m = RETENTION_START
    out: List[datetime] = []
    while True:
        t = datetime(y, m, 15, 0, 0)
        if t > now:
            return out
        out.append(t)
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)


def _hm(s: str) -> Tuple[int, int, int]:
    parts = [int(x) for x in s.split(":")]
    return parts[0], parts[1], parts[2] if len(parts) > 2 else 0


def _at(day: str, hms: str) -> datetime:
    h, mi, s = _hm(hms)
    return datetime.strptime(day, "%Y-%m-%d").replace(hour=h, minute=mi, second=s)


# ------------------------------------------------------------------------------ meta
def _meta_time(v) -> Optional[datetime]:
    """A meta.json time: unix seconds or an ISO string."""
    try:
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            return datetime.fromtimestamp(v, tz=timezone.utc).replace(tzinfo=None)
        if isinstance(v, str) and v:
            return datetime.fromisoformat(v.replace("Z", "+00:00")).replace(tzinfo=None)
    except (ValueError, OverflowError, OSError):
        return None
    return None


def meta(client: om.Client, models: Dict[str, dict]) -> List[str]:
    """One line per model. A 404 or any other error is 'not available' (it is unverified that the file exists)."""
    lines = ["%-28s %-20s %-20s %s" % ("model", "last run init (UTC)", "available (UTC)", "gap")]
    for mid, cfg in models.items():
        shown = None
        for cand in ml.model_ids(cfg):
            url = META_URL % cand
            if client.dry_run:
                client.projected_requests += 1
                shown = "%-28s dry run: would GET %s" % (mid, url)
                break
            try:
                nodes = client._live(url, 0)
            except (om.RateLimited, om.BudgetExhausted, om.BudgetFileCorrupt):
                raise
            except om.OpenMeteoError as e:
                shown = "%-28s not available (%s: %s)" % (mid, cand, str(e)[:80])
                continue
            node = nodes[0] if nodes else {}
            init = _meta_time(node.get("last_run_initialisation_time"))
            avail = _meta_time(node.get("last_run_availability_time"))
            if init is None or avail is None:
                shown = "%-28s not available (%s answered without the two time fields)" % (mid, cand)
                continue
            gap = (avail - init).total_seconds() / 3600.0
            shown = "%-28s %-20s %-20s %.2f h  (id %s)" % (mid, init.strftime("%Y-%m-%d %H:%M"),
                                                          avail.strftime("%Y-%m-%d %H:%M"), gap, cand)
            break
        lines.append(shown or "%-28s not available" % mid)
    return lines


# ------------------------------------------------------------------------------ retention
def _probe_run(client: ml.SingleRunsClient, cfg: dict, run: datetime, lat: float, lon: float, days: int) -> dict:
    mid, pts, note = ml.get_with_fallback(client, cfg, run, [om.round_coord(lat, lon)], LOW_ONLY, days)
    rec = {"run": ml.run_str(run), "id": mid, "note": note}
    rec["served"] = None if client.dry_run else (mid is not None)
    return rec


def retention(client: ml.SingleRunsClient, models: Dict[str, dict], lat: float, lon: float, date: str,
              collection: str, event_time: str, now: datetime) -> dict:
    """Per model: one probe per month, and the candidate runs around the collection time."""
    coll, slot = _at(date, collection), _at(date, event_time)
    result: dict = {"point": [lat, lon], "collection": coll.isoformat(), "slot": slot.isoformat(), "models": {}}
    for mid, cfg in models.items():
        months = {}
        for run in _month_runs(now):
            months[run.strftime("%Y-%m")] = _probe_run(client, cfg, run, lat, lon, 1)
        cands = []
        lf = ml.lead_fair_run(cfg, coll, slot)
        if lf is None:
            cands.append({"run": None, "label": "no lead-fair run", "served": None})
        else:
            for label, run in (("previous", ml.adjacent_run(cfg, lf, -1)), ("lead-fair", lf),
                               ("next (not yet available)", ml.adjacent_run(cfg, lf, +1))):
                days = (slot.date() - run.date()).days + 1
                rec = _probe_run(client, cfg, run, lat, lon, max(days, 1))
                rec["label"] = label
                cands.append(rec)
        result["models"][mid] = {"role": cfg["role"], "months": months, "candidates": cands}
    return result


def render_retention(res: dict) -> List[str]:
    """A human table of ``retention``'s result."""
    lines = []
    for mid, r in res["models"].items():
        marks = " ".join("%s:%s" % (m[2:], "?" if v["served"] is None else "Y" if v["served"] else "-")
                         for m, v in r["months"].items())
        unserved = [m for m, v in r["months"].items() if v["served"] is False]
        lines.append("%-28s %s" % (mid, marks))
        if unserved:
            lines.append("%-28s UNSERVED months (excluded from Phase 1): %s" % ("", ", ".join(unserved)))
        for c in r["candidates"]:
            lines.append("%-28s   candidate %-26s run %s  %s" % (
                "", c.get("label"), c.get("run"),
                "?" if c["served"] is None else "served (%s)" % c.get("id") if c["served"] else "not served"))
    return lines


# ------------------------------------------------------------------------------ alignment
def select_spread(units: Sequence[mc.Unit], n: int, min_months: int, seed: int) -> List[mc.Unit]:
    """``n`` units by fixed seed spanning at least ``min_months`` distinct months: one unit from each of
    ``min_months`` randomly ordered months first, then the rest drawn from what remains."""
    by_month: Dict[str, List[mc.Unit]] = {}
    for u in sorted(units, key=lambda u: u.eval_id):
        by_month.setdefault(u.month, []).append(u)
    if len(by_month) < min_months:
        raise ValueError("only %d distinct month(s) among the candidate units, need %d" % (len(by_month), min_months))
    if len(units) < n:
        raise ValueError("only %d candidate unit(s), need %d" % (len(units), n))
    rng = random.Random(seed)
    months = sorted(by_month)
    rng.shuffle(months)
    chosen: List[mc.Unit] = []
    for m in months[:min_months]:
        chosen.append(rng.choice(by_month[m]))
    ids = {u.eval_id for u in chosen}
    rest = [u for u in sorted(units, key=lambda u: u.eval_id) if u.eval_id not in ids]
    rng.shuffle(rest)
    chosen.extend(rest[:n - len(chosen)])
    return sorted(chosen, key=lambda u: u.eval_id)


def candidate_units(rows: Sequence[dict], raw: Dict[int, ml.RawRow]) -> List[mc.Unit]:
    """T+0 units (latest pre-event run per location/date/type, md_common's dedup) with full geometry and
    stored low cloud at the observer and the cone."""
    units, _ = mc.dedup_units(rows)
    out = []
    for u in units:
        r = raw.get(u.eval_id)
        if (u.days_ahead == 0 and u.lat is not None and u.lon is not None and u.az is not None
                and u.stored_low is not None and r is not None and r.low_cloud is not None):
            out.append(u)
    return out


def evaluate_rule(client: ml.SingleRunsClient, cfg: dict, picks: Sequence[Tuple[mc.Unit, ml.RawRow]],
                  rule: Rule) -> List[dict]:
    """Replay each unit under ``rule``; one result dict per unit (errors are None when a value is missing)."""
    out = []
    for u, raw in picks:
        res = {"eval_id": u.eval_id, "date": u.date, "type": u.ttype, "run": None, "slot": None, "obs": None,
               "cone": [None, None, None], "cone_mean": None, "stored_obs": raw.low_cloud,
               "stored_cone": u.stored_low, "obs_err": None, "cone_err": None, "note": ""}
        out.append(res)
        init = ml.lead_fair_run(cfg, u.run_at, u.event)
        if init is None:
            res["note"] = "no lead-fair run"
            continue
        if rule.run_step:
            init = ml.adjacent_run(cfg, init, rule.run_step)
        res["run"] = ml.run_str(init)
        coords = [om.round_coord(u.lat, u.lon)] + [om.round_coord(*p) for p in mc.geometry.cone_points(u.lat, u.lon, u.az)]
        days = max((u.event.date() - init.date()).days + 1, 1)
        mid, pts, note = ml.get_with_fallback(client, cfg, init, coords, LOW_ONLY, days)
        if mid is None or client.dry_run:
            res["note"] = note or "no data"
            continue
        times = sorted(pts[0].hours)
        if not times:
            res["note"] = "no hours returned"
            continue
        idx = mc.slots.find_best_index(times, u.event, u.ttype) + rule.slot_shift
        if not 0 <= idx < len(times):
            res["note"] = "shifted slot outside the run"
            continue
        hour = times[idx]
        res["slot"] = hour
        res["obs"] = pts[0].value(hour, "cloud_cover_low")
        res["cone"] = [p.value(hour, "cloud_cover_low") for p in pts[1:]]
        res["cone_mean"] = ml.floor_mean3(res["cone"])
        if res["obs"] is not None:
            res["obs_err"] = abs(res["obs"] - raw.low_cloud)
        if res["cone_mean"] is not None and u.stored_low is not None:
            res["cone_err"] = abs(res["cone_mean"] - u.stored_low)
    return out


def align_gate(results: Sequence[dict]) -> dict:
    """The plan's gate: MAE <= 15 on the observer and on the cone, and at least 80% (8 of 10) of the units
    within 20 points on both. A unit with a missing value counts against the 8-of-10 rule."""
    n = len(results)
    obs = [r["obs_err"] for r in results if r.get("obs_err") is not None]
    cone = [r["cone_err"] for r in results if r.get("cone_err") is not None]
    mae_obs = sum(obs) / len(obs) if obs else None
    mae_cone = sum(cone) / len(cone) if cone else None
    within = sum(1 for r in results if r.get("obs_err") is not None and r.get("cone_err") is not None
                 and r["obs_err"] <= WITHIN and r["cone_err"] <= WITHIN)
    need = math.ceil(NEED_FRAC * n)
    reasons = []
    if mae_obs is None or mae_obs > MAE_MAX:
        reasons.append("observer MAE %s > %d" % ("n/a" if mae_obs is None else "%.1f" % mae_obs, MAE_MAX))
    if mae_cone is None or mae_cone > MAE_MAX:
        reasons.append("cone MAE %s > %d" % ("n/a" if mae_cone is None else "%.1f" % mae_cone, MAE_MAX))
    if n == 0 or within < need:
        reasons.append("%d of %d within %d on both (need %d)" % (within, n, WITHIN, need))
    return {"pass": not reasons, "n": n, "mae_obs": mae_obs, "mae_cone": mae_cone, "within": within,
            "need": need, "reasons": reasons}


def _fit_key(g: dict) -> Tuple[float, int]:
    if g["mae_obs"] is None or g["mae_cone"] is None:
        return (float("inf"), -g["within"])
    return (g["mae_obs"] + g["mae_cone"], -g["within"])


def run_align(evaluate: Callable[[Rule], List[dict]]) -> dict:
    """Evaluate the base rule; on a miss run the one-shot diagnosis (each alternative rule once), pick the best
    fit (lowest summed MAE, then most within 20) and re-evaluate the gate once with it."""
    base_results = evaluate(BASE_RULE)
    base = align_gate(base_results)
    out = {"base": {"rule": BASE_RULE, "results": base_results, "gate": base}, "diagnosis": [], "final": None,
           "verdict": "PASS" if base["pass"] else "FAIL"}
    if base["pass"]:
        return out
    for rule in DIAGNOSIS_RULES:
        res = evaluate(rule)
        out["diagnosis"].append({"rule": rule, "results": res, "gate": align_gate(res)})
    best = min(out["diagnosis"], key=lambda d: _fit_key(d["gate"]))
    out["best"] = best["rule"]
    out["final"] = {"rule": best["rule"], "results": best["results"], "gate": align_gate(best["results"])}
    out["verdict"] = "PASS" if out["final"]["gate"]["pass"] else "FAIL"
    return out


def _fmt(v) -> str:
    return "-" if v is None else ("%g" % v)


def render_align(out: dict, models_verified: bool) -> str:
    """The ``out/ml_align.md`` report."""
    L = ["# Phase 0 alignment: UK 2 km lead-fair run vs production's stored low cloud", ""]
    if not models_verified:
        L += ["WARNING: ml_models.json still has unverified values; fill them from Open-Meteo's model pages first.", ""]

    def block(title, rule, results, gate):
        L.append("## %s: %s" % (title, rule.name))
        L.append("")
        L.append("| eval | date | type | run | slot | replay obs | stored obs | replay cone | stored cone | err obs | err cone |")
        L.append("|---|---|---|---|---|---|---|---|---|---|---|")
        for r in results:
            L.append("| %s | %s | %s | %s | %s | %s | %s | %s (%s) | %s | %s | %s |" % (
                r["eval_id"], r["date"], r["type"], r["run"] or "-", r["slot"] or r["note"] or "-", _fmt(r["obs"]),
                _fmt(r["stored_obs"]), _fmt(r["cone_mean"]), "/".join(_fmt(c) for c in r["cone"]),
                _fmt(r["stored_cone"]), _fmt(r["obs_err"]), _fmt(r["cone_err"])))
        L.append("")
        L.append("MAE observer %s, MAE cone %s, %d of %d within %d on both (need %d): **%s**%s" % (
            _fmt(None if gate["mae_obs"] is None else round(gate["mae_obs"], 1)),
            _fmt(None if gate["mae_cone"] is None else round(gate["mae_cone"], 1)),
            gate["within"], gate["n"], WITHIN, gate["need"], "pass" if gate["pass"] else "miss",
            "" if gate["pass"] else " (" + "; ".join(gate["reasons"]) + ")"))
        L.append("")

    b = out["base"]
    block("Primary rule", b["rule"], b["results"], b["gate"])
    if out["diagnosis"]:
        L.append("## One-shot diagnosis (each alternative once)")
        L.append("")
        for d in out["diagnosis"]:
            g = d["gate"]
            L.append("- %s: MAE obs %s, MAE cone %s, %d within: %s" % (
                d["rule"].name, _fmt(None if g["mae_obs"] is None else round(g["mae_obs"], 1)),
                _fmt(None if g["mae_cone"] is None else round(g["mae_cone"], 1)), g["within"],
                "pass" if g["pass"] else "miss"))
        L.append("")
        L.append("Best-fitting rule: **%s**. Phase 1 must use it if the re-evaluated gate passes." % out["best"].name)
        L.append("")
        f = out["final"]
        block("Re-evaluation (once)", f["rule"], f["results"], f["gate"])
    L.append("## Verdict: **%s**" % out["verdict"])
    return "\n".join(L) + "\n"


# ------------------------------------------------------------------------------ case
def case(client: ml.SingleRunsClient, models: Dict[str, dict], lat: float, lon: float, az: int, date: str,
         event_time: str, collection: str, ttype: str = "SUNSET") -> List[str]:
    """The worked example: each model's lead-fair run and low/mid/high at the observer and cone, plus L."""
    coll, event = _at(date, collection), _at(date, event_time)
    coords = [om.round_coord(lat, lon)] + [om.round_coord(*p) for p in mc.geometry.cone_points(lat, lon, az)]
    lines = ["Descriptive only: this cannot pass or fail the idea (plan section 2, step 6).",
             "point %.4f,%.4f az %d, %s event %s UTC, collected %s UTC" % (lat, lon, az, ttype, event, coll), ""]
    for mid, cfg in models.items():
        init = ml.lead_fair_run(cfg, coll, event)
        if init is None:
            lines.append("%-28s no lead-fair run" % mid)
            continue
        days = max((event.date() - init.date()).days + 1, 1)
        used, pts, note = ml.get_with_fallback(client, cfg, init, coords, LAYERS, days)
        if used is None or client.dry_run:
            lines.append("%-28s run %s  %s" % (mid, ml.run_str(init), note or "not served"))
            continue
        times = sorted(pts[0].hours)
        if not times:
            lines.append("%-28s run %s  no hours returned" % (mid, ml.run_str(init)))
            continue
        hour = times[mc.slots.find_best_index(times, event, ttype)]
        row = {v: [p.value(hour, v) for p in pts] for v in LAYERS}
        low = row["cloud_cover_low"]
        lines.append("%-28s run %s (id %s) slot %s" % (mid, ml.run_str(init), used, hour))
        for v, label in (("cloud_cover_low", "low"), ("cloud_cover_mid", "mid"), ("cloud_cover_high", "high")):
            lines.append("    %-5s observer %-5s cone %s" % (label, _fmt(row[v][0]), "/".join(_fmt(x) for x in row[v][1:])))
        lines.append("    L = max(observer low, floor-mean cone low) = %s%s" % (
            _fmt(ml.l_value(low[0], low[1:])), "  (descriptive role: observer only in Phase 1)" if cfg["role"] == "descriptive" else ""))
    return lines


# ------------------------------------------------------------------------------ CLI
def _write(out_dir: str, name: str, text: str) -> str:
    """Write ``name`` under ``out_dir``, re-checking that the final path is under the resolved out dir."""
    root = os.path.realpath(out_dir)
    path = ml.safe_path(os.path.join(root, name), root)
    os.makedirs(root, exist_ok=True)
    om.atomic_write(path, text)
    return path


def build_parser() -> argparse.ArgumentParser:
    """The argument parser (shared options on every subcommand)."""
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--models", default=ml.DEFAULT_MODELS_PATH, help="pinned models json")
    common.add_argument("--cache", default=mc.DEFAULT_CACHE, help="cache dir (default: the shared far-cloud-p1/cache)")
    common.add_argument("--budget", type=int, default=600)
    common.add_argument("--pause", type=float, default=om.DEFAULT_PAUSE_S)
    common.add_argument("--no-wait", action="store_true")
    common.add_argument("--dry-run", action="store_true", help="plan and print the weighted calls, fetch nothing")
    common.add_argument("--out", default=os.path.join(HERE, "out"))
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("meta", parents=[common], help="per-model meta.json latency evidence")
    p = sub.add_parser("retention", parents=[common], help="monthly retention and candidate-run probes")
    p.add_argument("--lat", type=float, required=True)
    p.add_argument("--lon", type=float, required=True)
    p.add_argument("--date", default=DEFAULT_DATE)
    p.add_argument("--collection", default=DEFAULT_COLLECTION, help="UTC HH:MM")
    p.add_argument("--event-time", default=DEFAULT_EVENT, help="UTC HH:MM:SS (the candidate slot)")
    p = sub.add_parser("align", parents=[common], help="the alignment gate")
    p.add_argument("export")
    p.add_argument("--n", type=int, default=10)
    p.add_argument("--min-months", type=int, default=4)
    p.add_argument("--seed", type=int, default=DEFAULT_SEED)
    p = sub.add_parser("case", parents=[common], help="the 19 Nov worked example")
    p.add_argument("--lat", type=float, required=True)
    p.add_argument("--lon", type=float, required=True)
    p.add_argument("--az", type=int, required=True)
    p.add_argument("--date", required=True)
    p.add_argument("--event-time", required=True)
    p.add_argument("--collection", required=True, help="UTC HH:MM")
    p.add_argument("--type", default="SUNSET", choices=["SUNSET", "SUNRISE"])
    return ap


def main(argv: Optional[List[str]] = None, client: Optional[ml.SingleRunsClient] = None,
         now: Optional[datetime] = None, base: str = ml.SCRIPTS_BASE) -> int:
    """CLI entry point. Exit 0 ok (align: PASS), 1 align FAIL or bad input, 2 stopped early or a path refused.
    Every CLI path (models, export, out, cache) must lie inside ``base`` (default: the ``scripts/`` directory)."""
    a = build_parser().parse_args(argv)
    try:
        a.models = ml.safe_path(a.models, base, must_exist_file=True, suffix=".json")
        a.out = ml.safe_path(a.out, base)
        a.cache = ml.safe_path(a.cache, base)
        if a.cmd == "align":
            a.export = ml.safe_path(a.export, base, must_exist_file=True, suffix=".csv")
    except ValueError as e:
        print("REFUSING PATH: %s" % e)
        return 2
    try:
        models = ml.load_models(a.models, base)
    except (OSError, ValueError) as e:
        print("BAD MODELS FILE: %s" % e)
        return 1
    unverified = [m for m, c in models.items() if not c["verified"]]
    if unverified:
        print("NOTE: ml_models.json values are still unverified for: %s" % ", ".join(unverified))
    try:
        client = client or ml.SingleRunsClient(a.cache, a.budget, pause_s=a.pause, dry_run=a.dry_run,
                                               wait_for_hour=not a.no_wait)
        code = _dispatch(a, client, models, now or datetime.now(timezone.utc).replace(tzinfo=None), not unverified)
    except om.BudgetFileCorrupt as e:
        print("REFUSING TO RUN: %s" % e)
        return 2
    except (om.RateLimited, om.BudgetExhausted, om.OpenMeteoError) as e:
        print("STOPPED: %s\nRe-run to resume from the cache." % e)
        return 2
    print(cost_footer(client))
    return code


def _dispatch(a, client: ml.SingleRunsClient, models: Dict[str, dict], now: datetime, verified: bool) -> int:
    if a.cmd == "meta":
        print("\n".join(meta(client, models)))
        return 0
    if a.cmd == "retention":
        res = retention(client, models, a.lat, a.lon, a.date, a.collection, a.event_time, now)
        print("\n".join(render_retention(res)))
        if not client.dry_run:
            print("\nwrote %s" % _write(a.out, "ml_retention.json", json.dumps(res, indent=2)))
        return 0
    if a.cmd == "case":
        print("\n".join(case(client, models, a.lat, a.lon, a.az, a.date, a.event_time, a.collection, a.type)))
        return 0
    return _align(a, client, models, verified)


def _align(a, client: ml.SingleRunsClient, models: Dict[str, dict], verified: bool) -> int:
    cfg = next(c for c in models.values() if c["role"] == "align")
    rows = mc.load_rows(a.export)
    raw = ml.raw_index(rows)
    try:
        units = select_spread(candidate_units(rows, raw), a.n, a.min_months, a.seed)
    except ValueError as e:
        print("CANNOT SELECT UNITS: %s" % e)
        return 1
    picks = [(u, raw[u.eval_id]) for u in units]
    print("selected %d unit(s) over months %s (seed %d)" % (
        len(units), ", ".join(sorted({u.month for u in units})), a.seed))
    if client.dry_run:
        evaluate_rule(client, cfg, picks, BASE_RULE)
        print("dry run: primary rule only; the diagnosis runs only if the gate misses")
        return 0
    out = run_align(lambda rule: evaluate_rule(client, cfg, picks, rule))
    text = render_align(out, verified)
    path = _write(a.out, "ml_align.md", text)
    print(text)
    print("wrote %s" % path)
    print("ALIGNMENT %s" % out["verdict"])
    return 0 if out["verdict"] == "PASS" else 1


if __name__ == "__main__":
    sys.exit(main())
