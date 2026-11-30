"""Phase 1, step 2 of the low-cloud disagreement study: fetch the replay values (the owner runs it, daily).

Plan: docs/engineering/low-cloud-disagreement-plan.md sections 3 and 4. Reads ``out/ml_fetch_list.csv`` (written by
``ml_sample.py --go``) and, per unit:

* UKMO UK 2 km: the lead-fair run AND the next run on its cycle (the alignment rule Phase 0 fitted);
* each voter: ``lead_fair_run`` with the conservative latency (latency + 1 h);
* ECMWF: the same, at the observer point only (descriptive).

Requests are grouped by (model, run): many coordinates per request through ``SingleRunsClient`` (its cache
dedupes per coordinate). It is resumable: it stops cleanly on the budget or a rate limit (exit 2) and a re-run
carries on from the cache. A (model, run) that Open-Meteo does not serve goes into ``out/ml_unserved.json`` and is
skipped on resume. Output: ``out/ml_values.csv``.

NEVER run this on the same UTC day as a P1 or ``md_fetch.py`` fetch: the cache and the budget counter are shared,
but the free daily limit is Open-Meteo's. Standard library only.
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import sys
from datetime import datetime
from typing import Dict, List, Optional

import md_common as mc
import ml_common as ml
import ml_study as ms

om = mc.om
HERE = os.path.dirname(os.path.abspath(__file__))
SAME_DAY_WARNING = ("WARNING: never run ml_fetch on the same UTC day as a far-cloud-p1 or md_fetch fetch. The cache "
                    "and the budget counter are shared, but the free daily limit is Open-Meteo's, not ours.")


def load_unserved(path: str) -> Dict[str, str]:
    """The unserved (model, run) map (``model|run`` -> note); {} if the file does not exist."""
    try:
        with open(path, encoding="utf-8") as f:
            doc = json.load(f)
    except FileNotFoundError:
        return {}
    if not isinstance(doc, dict) or not all(isinstance(k, str) and isinstance(v, str) for k, v in doc.items()):
        raise ValueError("%s: expected an object of 'model|run' -> note" % path)
    return doc


def save_unserved(path: str, unserved: Dict[str, str]) -> None:
    """Write the unserved map atomically."""
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    om.atomic_write(path, json.dumps(unserved, indent=2, sort_keys=True))


def _blank(u, req: ms.Req, note: str, run: str = "") -> dict:
    return {"eval_id": u.eval_id, "model": req.model, "tag": req.tag, "run": run, "id_used": "", "slot": "",
            "obs_low": "", "obs_mid": "", "obs_high": "", "cone_low_1": "", "cone_low_2": "", "cone_low_3": "",
            "l_value": "", "note": note}


def _num(v) -> str:
    return "" if v is None else "%g" % v


def value_row(u, req: ms.Req, used: str, run: str, idx: Dict[om.Coord, om.Point]) -> dict:
    """One values row from the points the group returned (observer, and the cone unless observer-only)."""
    row = _blank(u, req, "", run)
    row["id_used"] = used
    obs_pt = idx[om.round_coord(u.lat, u.lon)]
    times = sorted(obs_pt.hours)
    if not times:
        row["note"] = "no hours returned"
        return row
    hour = times[mc.slots.find_best_index(times, u.event, u.ttype)]
    diff = abs((datetime.strptime(hour, "%Y-%m-%dT%H:%M") - u.event).total_seconds())
    if diff > 3600:
        row["note"] = "slot %s not within an hour of the event" % hour
        return row
    row["slot"] = hour
    obs = [obs_pt.value(hour, v) for v in ms.LAYERS]
    row["obs_low"], row["obs_mid"], row["obs_high"] = (_num(x) for x in obs)
    if not req.observer_only:
        cone = [idx[c].value(hour, "cloud_cover_low") for c in ms.unit_coords(u, False)[1:]]
        row["cone_low_1"], row["cone_low_2"], row["cone_low_3"] = (_num(x) for x in cone)
        lv = ml.l_value(obs[0], cone)
        row["l_value"] = "" if lv is None else str(lv)
    return row


def run_fetch(client: ml.SingleRunsClient, models: Dict[str, dict], units: List[ms.FetchRow],
              unserved: Dict[str, str], unserved_path: Optional[str], rows: List[dict], log=print) -> None:
    """Fetch every (model, run, days) group; append values rows to ``rows`` as groups complete (so a stop keeps
    what was done). Raises ``RateLimited``, ``BudgetExhausted`` or ``OpenMeteoError`` for the caller to turn into
    a clean exit."""
    groups = ms.group_requests(models, units)
    keys = ms.ordered_keys(groups)
    for i, key in enumerate(keys, 1):
        mid, run, days = key
        g = groups[key]
        if not run:
            rows.extend(_blank(u, req, "no lead-fair run") for u, req in g["units"])
            continue
        if ms.unserved_key(mid, run) in unserved:
            log("[%d/%d] %s %s: unserved earlier, skipped" % (i, len(keys), mid, run))
            rows.extend(_blank(u, req, "unserved: " + unserved[ms.unserved_key(mid, run)], run)
                        for u, req in g["units"])
            continue
        used, pts, note = ml.get_with_fallback(client, models[mid], run, g["coords"], ms.LAYERS, days)
        if client.dry_run:
            log("[%d/%d] %s %s: %d coordinate(s), %d unit(s) (dry run)" % (i, len(keys), mid, run, len(g["coords"]),
                                                                          len(g["units"])))
            continue
        if used is None:
            unserved[ms.unserved_key(mid, run)] = note or "not served"
            if unserved_path:
                save_unserved(unserved_path, unserved)
            log("[%d/%d] %s %s: UNSERVED (%s)" % (i, len(keys), mid, run, note))
            rows.extend(_blank(u, req, "unserved: " + (note or "not served"), run) for u, req in g["units"])
            continue
        idx = dict(zip(g["coords"], pts))
        rows.extend(value_row(u, req, used, run, idx) for u, req in g["units"])
        log("[%d/%d] %s %s: %d coordinate(s), %d unit(s) ok (%s)" % (i, len(keys), mid, run, len(g["coords"]),
                                                                    len(g["units"]), used))


def write_values(path: str, rows: List[dict]) -> None:
    """Write ``ml_values.csv`` atomically, sorted."""
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=ms.VALUES_COLUMNS)
        w.writeheader()
        for r in sorted(rows, key=lambda r: (r["eval_id"], r["model"], r["tag"])):
            w.writerow(r)
    os.replace(tmp, path)


def main(argv: Optional[List[str]] = None, client: Optional[ml.SingleRunsClient] = None,
         base: str = ml.SCRIPTS_BASE) -> int:
    """CLI entry point. Exit 0 done (or a dry run), 1 bad input, 2 stopped early (budget, rate limit, network) or
    a path refused. Every CLI path must lie inside ``base`` (default: the ``scripts/`` directory)."""
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("fetch_list", help="out/ml_fetch_list.csv")
    ap.add_argument("--models", default=ml.DEFAULT_MODELS_PATH)
    ap.add_argument("--cache", default=mc.DEFAULT_CACHE, help="cache dir (default: the shared far-cloud-p1/cache)")
    ap.add_argument("--out", default=os.path.join(HERE, "out"))
    ap.add_argument("--budget", type=int, default=600)
    ap.add_argument("--pause", type=float, default=om.DEFAULT_PAUSE_S)
    ap.add_argument("--no-wait", action="store_true")
    ap.add_argument("--dry-run", action="store_true", help="plan and print the weighted calls, fetch nothing")
    a = ap.parse_args(argv)
    try:
        a.fetch_list = ml.safe_path(a.fetch_list, base, must_exist_file=True, suffix=".csv")
        a.models = ml.safe_path(a.models, base, must_exist_file=True, suffix=".json")
        a.out = ml.safe_path(a.out, base)
        a.cache = ml.safe_path(a.cache, base)
    except ValueError as e:
        print("REFUSING PATH: %s" % e)
        return 2
    try:
        models = ml.load_models(a.models, base)
        units = ms.read_fetch_list(a.fetch_list)
        unserved_path = ml.safe_path(os.path.join(a.out, "ml_unserved.json"), a.out)
        unserved = load_unserved(unserved_path)
    except (OSError, ValueError) as e:
        print("BAD INPUT: %s" % e)
        return 1
    print(SAME_DAY_WARNING)
    rows: List[dict] = []
    code = 0
    try:
        client = client or ml.SingleRunsClient(a.cache, a.budget, pause_s=a.pause, dry_run=a.dry_run,
                                               wait_for_hour=not a.no_wait)
        print("%d weighted call(s) already used today in the shared budget counter (budget %d)." % (
            client.used_today(), client.budget))
        run_fetch(client, models, units, unserved, unserved_path, rows)
    except om.BudgetFileCorrupt as e:
        print("REFUSING TO RUN: %s" % e)
        return 2
    except (om.RateLimited, om.BudgetExhausted, om.OpenMeteoError) as e:
        print("STOPPED: %s\nRe-run (tomorrow, on a fresh UTC day) to resume from the cache." % e)
        code = 2
    if client.dry_run:
        print("dry run: %d request(s), %d weighted call(s) WOULD be spent" % (client.projected_requests,
                                                                             client.projected_weight))
        return 0
    vpath = ml.safe_path(os.path.join(a.out, "ml_values.csv"), a.out)
    write_values(vpath, rows)
    print("wrote %s (%d row(s)%s)" % (vpath, len(rows), ", PARTIAL" if code else ""))
    print("%d weighted call(s) spent by this run (P1's assumed formula)\n%s" % (client.weight_spent, client.summary()))
    return code


if __name__ == "__main__":
    sys.exit(main())
