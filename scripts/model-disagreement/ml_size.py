"""Phase 1, step 3 of the low-cloud disagreement study: size the signal (no network, the owner runs it).

Plan: docs/engineering/low-cloud-disagreement-plan.md section 3. Inputs: ``out/ml_fetch_list.csv`` (the sampled units
and their weights), ``out/ml_values.csv`` (the fetched replay values) and the P1 export (stored values and the ERA5
outcome). Steps: the verification-hour check, the alignment of UKMO's next-run rule over the sample, SL2 and the
baselines, the seven pre-registered criteria with their minimum counts, then a descriptive section that can never
change the verdict. Writes ``out/ml_report.md`` and prints ``VERDICT PASS|FAIL|INCONCLUSIVE`` with the reason.
Weighted counts never reach ``stats.wilson``. Standard library only.
"""
from __future__ import annotations

import argparse
import csv
import os
import sys
from dataclasses import dataclass, field
from typing import Callable, Dict, List, Optional, Sequence, Tuple

import md_common as mc
import ml_common as ml
import ml_stats as st
import ml_study as ms

om = mc.om
HERE = os.path.dirname(os.path.abspath(__file__))
HIGH = 60                       # L >= 60 is a vote for a deck
CLEAR_L = 20                    # SL2_clear: L < 20
ALIGN_WITHIN, ALIGN_MIN_SHARE = 20, 0.70
VERIFY_TOL_H = 1.0
WORKED_DATE = ms.EXCLUDED_DATE


# ------------------------------------------------------------------------------ values
def _f(s) -> Optional[float]:
    s = (s or "").strip()
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def load_values(path: str) -> Dict[Tuple[int, str, str], dict]:
    """``ml_values.csv`` keyed by (eval_id, model, tag). ValueError names a missing column."""
    with open(path, newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        missing = [c for c in ms.VALUES_COLUMNS if c not in (reader.fieldnames or [])]
        if missing:
            raise ValueError("%s: header is missing column(s): %s" % (path, ", ".join(missing)))
        out: Dict[Tuple[int, str, str], dict] = {}
        for i, r in enumerate(reader, 2):
            try:
                out[(int(r["eval_id"]), r["model"], r["tag"])] = r
            except (ValueError, KeyError):
                raise ValueError("%s line %d: bad eval_id" % (path, i))
        return out


@dataclass
class Rec:
    """A sampled unit with its replay values."""
    f: ms.FetchRow
    u: ms.SUnit
    L: Dict[str, Optional[int]] = field(default_factory=dict)          # voters: L (None = not voting)
    obs: Dict[str, Optional[float]] = field(default_factory=dict)      # voters: observer low
    cone: Dict[str, Optional[int]] = field(default_factory=dict)       # voters: floor-mean cone low
    e_obs: Optional[float] = None                                       # ECMWF observer low
    uk_next: Tuple[Optional[float], Optional[int]] = (None, None)       # UKMO next run: (observer, cone mean)
    uk_primary_L: Optional[int] = None

    @property
    def w(self) -> float:
        """The inverse sampling weight."""
        return self.f.weight


def make_rec(f: ms.FetchRow, u: ms.SUnit, values: Dict, voters: Sequence[str], align: str,
             descriptive: Sequence[str]) -> Rec:
    """Join one unit to its values rows."""
    rec = Rec(f, u)
    for m in voters:
        r = values.get((f.eval_id, m, ms.TAG_PRIMARY))
        if r is None:
            rec.L[m], rec.obs[m], rec.cone[m] = None, None, None
            continue
        rec.obs[m] = _f(r["obs_low"])
        cone = [_f(r["cone_low_%d" % i]) for i in (1, 2, 3)]
        rec.cone[m] = ml.floor_mean3(cone)
        rec.L[m] = ml.l_value(rec.obs[m], cone)
    for m in descriptive:
        r = values.get((f.eval_id, m, ms.TAG_PRIMARY))
        rec.e_obs = None if r is None else _f(r["obs_low"])
    r = values.get((f.eval_id, align, ms.TAG_NEXT))
    if r is not None:
        rec.uk_next = (_f(r["obs_low"]), ml.floor_mean3([_f(r["cone_low_%d" % i]) for i in (1, 2, 3)]))
    r = values.get((f.eval_id, align, ms.TAG_PRIMARY))
    if r is not None:
        rec.uk_primary_L = ml.l_value(_f(r["obs_low"]), [_f(r["cone_low_%d" % i]) for i in (1, 2, 3)])
    return rec


# ------------------------------------------------------------------------------ signals
def n_voting(rec: Rec) -> int:
    """How many voters have an L."""
    return sum(1 for v in rec.L.values() if v is not None)


def sl2(rec: Rec, thresh: int = HIGH) -> Optional[bool]:
    """At least two of the voters with L >= ``thresh``, and only when every voter is voting (else None)."""
    vals = list(rec.L.values())
    if not vals or any(v is None for v in vals):
        return None
    return sum(1 for v in vals if v >= thresh) >= 2


def sl2_e(rec: Rec) -> Optional[bool]:
    """Descriptive: ECMWF's observer low as a fourth voter (at least two of four, all four voting)."""
    vals = list(rec.L.values())
    if not vals or any(v is None for v in vals) or rec.e_obs is None:
        return None
    return sum(1 for v in vals + [rec.e_obs] if v >= HIGH) >= 2


def sl2_clear(rec: Rec) -> Optional[bool]:
    """At least two voters with L < 20, all voting (the reverse-error signal)."""
    vals = list(rec.L.values())
    if not vals or any(v is None for v in vals):
        return None
    return sum(1 for v in vals if v < CLEAR_L) >= 2


def y_of(rec: Rec, thresh: float = ms.Y_THRESH) -> bool:
    """ERA5 deck: ``max(observer, horizon) low >= thresh``."""
    return bool(ms.is_y(rec.u, thresh))


def hi_star(rec: Rec) -> bool:
    """Stored rating of four stars or more."""
    return rec.u.stars is not None and rec.u.stars >= 4


def ev_of(rec: Rec) -> st.Ev:
    """The decision row of a unit."""
    return st.Ev(rec.u.date, rec.w, y_of(rec), sl2(rec), ms.b_any(rec.u), hi_star(rec), rec.f.stratum)


# ------------------------------------------------------------------------------ checks
def verification_check(recs: Sequence[Rec]) -> Tuple[List[Rec], List[Tuple[Rec, str]], int]:
    """Drop units whose ERA5 ``cv_observed_at`` differs from the production slot hour by more than an hour.
    Returns (kept, [(unit, why)], units with no ``cv_observed_at`` kept unchecked)."""
    kept, dropped, unchecked = [], [], 0
    for r in recs:
        if r.u.cv_observed_at is None:
            kept.append(r)
            unchecked += 1
            continue
        slot = ms.slot_hour(r.u.event, r.u.ttype)
        gap = abs((r.u.cv_observed_at - slot).total_seconds()) / 3600.0
        if gap > VERIFY_TOL_H:
            dropped.append((r, "observed %s vs slot %s (%.1f h)" % (r.u.cv_observed_at.strftime("%Y-%m-%d %H:%M"),
                                                                   slot.strftime("%Y-%m-%d %H:%M"), gap)))
        else:
            kept.append(r)
    return kept, dropped, unchecked


def alignment(recs: Sequence[Rec]) -> dict:
    """UKMO's next-run rule against the stored overhead ``low_cloud`` and cone ``solar_low_cloud``, over the
    sample (unweighted): MAE on each, and the share within 20 on both, overall and by month."""
    n = within = 0
    eo, ec = [], []
    by_month: Dict[str, List[int]] = {}
    missing = 0
    for r in recs:
        obs, cone = r.uk_next
        if obs is None or cone is None or r.u.obs_low is None or r.u.cone_low is None:
            missing += 1
            continue
        a, b = abs(obs - r.u.obs_low), abs(cone - r.u.cone_low)
        eo.append(a)
        ec.append(b)
        ok = a <= ALIGN_WITHIN and b <= ALIGN_WITHIN
        n += 1
        within += ok
        m = by_month.setdefault(r.u.month, [0, 0])
        m[0] += 1
        m[1] += ok
    return {"n": n, "missing": missing, "within": within, "share": (within / n) if n else None,
            "mae_obs": sum(eo) / n if n else None, "mae_cone": sum(ec) / n if n else None, "by_month": by_month}


# ------------------------------------------------------------------------------ descriptive tables
def rate(recs: Sequence[Rec], flag: Callable[[Rec], Optional[bool]],
         y: Callable[[Rec], bool] = y_of) -> dict:
    """Weighted precision, recall, flag rate and base rate over the units where ``flag`` is defined; ``n`` and
    ``n_flag`` are unweighted. (Point estimates only: weighted counts never reach Wilson.)"""
    d = [r for r in recs if flag(r) is not None]
    wt = sum(r.w for r in d)
    wf = sum(r.w for r in d if flag(r))
    wy = sum(r.w for r in d if y(r))
    wfy = sum(r.w for r in d if flag(r) and y(r))
    return {"n": len(d), "n_flag": sum(1 for r in d if flag(r)), "precision": ms.safe_div(wfy, wf),
            "recall": ms.safe_div(wfy, wy), "flag_rate": ms.safe_div(wf, wt), "base": ms.safe_div(wy, wt)}


def _row(label: str, r: dict) -> str:
    return "| %s | %d | %d | %s | %s | %s | %s |" % (label, r["n"], r["n_flag"], ms.pct(r["precision"]),
                                                    ms.pct(r["recall"]), ms.pct(r["flag_rate"]), ms.pct(r["base"]))


TABLE_HEAD = ["| signal | n | flagged | precision | recall | flag rate | base rate of Y |",
              "|---|---|---|---|---|---|---|"]


def era5_mid_high(rec: Rec) -> bool:
    """ERA5 mid >= 60 at the observer or the horizon (a frontal regime)."""
    mids = [v for v in (rec.u.cv_obs_mid, rec.u.cv_hor_mid) if v is not None]
    return bool(mids) and max(mids) >= HIGH


def descriptive(recs: Sequence[Rec], voters: Sequence[str], align: str, descr: Sequence[str]) -> List[str]:
    """The descriptive section. Nothing here feeds the verdict."""
    L = ["## Descriptive only (never able to change the verdict)", "",
         "Weighted point estimates over the units where the signal is defined; n and flagged are unweighted.", ""]
    L += ["### SL2, SL2+E and Y80", ""] + TABLE_HEAD
    L.append(_row("SL2 vs Y (ERA5 max low >= 60)", rate(recs, sl2)))
    L.append(_row("SL2+E (ECMWF observer a fourth voter, >= 2 of 4) vs Y", rate(recs, sl2_e)))
    L.append(_row("SL2 vs Y80 (max low >= 80)", rate(recs, sl2, lambda r: y_of(r, ms.Y80_THRESH))))
    L += ["", "SL2+E is optimistic: ERA5 is ECMWF's reanalysis.", "", "### Lead bands (SL2 vs Y)", ""] + TABLE_HEAD
    for lab, lo, hi in (("lead < 6 h", 0, 6), ("lead 6-12 h", 6, 12), ("lead > 12 h", 12, 10 ** 6)):
        band = [r for r in recs if lo <= r.u.lead_h < hi]
        L.append(_row(lab, rate(band, sl2)))
    L += ["", "### Per model (L >= 60 as the flag, vs Y)", ""] + TABLE_HEAD
    for m in voters:
        L.append(_row(m, rate(recs, lambda r, m=m: None if r.L.get(m) is None else r.L[m] >= HIGH)))
    L.append(_row("%s (UKMO next run; replay L)" % align, rate(recs, lambda r: None if r.uk_next[0] is None
                                                               or r.uk_next[1] is None else max(r.uk_next) >= HIGH)))
    L.append(_row("%s (UKMO primary run)" % align, rate(recs, lambda r: None if r.uk_primary_L is None
                                                        else r.uk_primary_L >= HIGH)))
    for m in descr:
        L.append(_row("%s (observer only)" % m, rate(recs, lambda r: None if r.e_obs is None else r.e_obs >= HIGH)))

    def obs_flag(r: Rec) -> Optional[bool]:
        v = list(r.obs.values())
        return None if not v or any(x is None for x in v) else sum(1 for x in v if x >= HIGH) >= 2

    def cone_flag(r: Rec) -> Optional[bool]:
        v = list(r.cone.values())
        return None if not v or any(x is None for x in v) else sum(1 for x in v if x >= HIGH) >= 2

    L += ["", "### Observer vs observer, cone vs cone (an overhead lid and a blocked horizon differ)", ""] + TABLE_HEAD
    L.append(_row("2 of 3 observer lows >= 60 vs ERA5 observer low >= 60",
                  rate(recs, obs_flag, lambda r: (r.u.cv_obs_low or 0) >= HIGH)))
    L.append(_row("2 of 3 cone lows >= 60 vs ERA5 horizon low >= 60",
                  rate(recs, cone_flag, lambda r: (r.u.cv_hor_low or 0) >= HIGH)))
    L += ["", "### Split by ERA5 mid >= 60 (is SL2 detecting low cloud or a frontal regime?)", ""] + TABLE_HEAD
    L.append(_row("SL2, ERA5 mid >= 60", rate([r for r in recs if era5_mid_high(r)], sl2)))
    L.append(_row("SL2, ERA5 mid < 60", rate([r for r in recs if not era5_mid_high(r)], sl2)))
    L += ["", "### Within stored >= 4 stars", ""] + TABLE_HEAD
    L.append(_row("SL2, stored >= 4 stars", rate([r for r in recs if hi_star(r)], sl2)))
    L += ["", "### The reverse error (stored overhead >= 60, ERA5 < 30)", ""]
    rev = [r for r in recs if r.u.obs_low is not None and r.u.obs_low >= HIGH
           and max(r.u.cv_obs_low or 0, r.u.cv_hor_low or 0) < 30]
    if not rev:
        L.append("None sampled: P holds only stored overhead < 30, so this error cannot appear in this sample.")
    else:
        d = [r for r in rev if sl2_clear(r) is not None]
        L.append("%d unit(s); SL2_clear (at least two voters with L < 20, all voting) on %d of %d with all voters "
                 "voting." % (len(rev), sum(1 for r in d if sl2_clear(r)), len(d)))
    return L


def worked_example(values: Dict, units: Dict[int, ms.SUnit], models: Dict[str, dict]) -> List[str]:
    """The 19 Nov example, if any of its units is in the values file."""
    ids = sorted({k[0] for k in values if k[0] in units and units[k[0]].date == WORKED_DATE})
    if not ids:
        return ["## 19 Nov worked example", "", "Not in the values file (19 Nov at the home locations is excluded from "
                "the sample by design)."]
    L = ["## 19 Nov worked example (descriptive)", ""]
    for eid in ids:
        u = units[eid]
        L.append("- eval %d, %s, %s: stored overhead %s, cone %s" % (eid, u.name, u.ttype, ms.fmt(u.obs_low),
                                                                     ms.fmt(u.cone_low)))
        for (e, m, tag), r in sorted(values.items()):
            if e == eid:
                L.append("    %s %s run %s: L = %s (observer %s)" % (m, tag, r["run"] or "-", r["l_value"] or "-",
                                                                     r["obs_low"] or "-"))
    return L


# ------------------------------------------------------------------------------ the report
def analyse(recs_all: Sequence[Rec], draws: int, seed: int, voters: Sequence[str], align: str,
            descr: Sequence[str]) -> dict:
    """Everything the report prints, and the verdict."""
    kept, dropped, unchecked = verification_check(recs_all)
    al = alignment(kept)
    evs = [ev_of(r) for r in kept]
    dec = st.decide(evs, draws, seed)
    verdict, why = dec["verdict"], dec["why"]
    if al["n"] == 0 or al["share"] < ALIGN_MIN_SHARE:
        verdict = "INCONCLUSIVE"
        why = ("replay does not reproduce production: %s of the sample's UKMO next-run values within %d of "
               "production on both" % ("none" if al["n"] == 0 else ms.pct(al["share"]), ALIGN_WITHIN))
    return {"kept": kept, "dropped": dropped, "unchecked": unchecked, "alignment": al, "evs": evs, "decision": dec,
            "verdict": verdict, "why": why}


def render(res: dict, voters: Sequence[str], align: str, descr: Sequence[str], values: Dict,
           units: Dict[int, ms.SUnit], models: Dict[str, dict], n_listed: int) -> str:
    """``out/ml_report.md``."""
    dec, al, kept = res["decision"], res["alignment"], res["kept"]
    L = ["# Low-cloud disagreement, Phase 1 sizing", "",
         "## VERDICT: %s" % res["verdict"], "", res["why"], ""]
    L += ["## Units", "",
          "- in the fetch list: %d; excluded on the verification hour: %d; kept: %d (%d without a `cv_observed_at`, "
          "kept unchecked)" % (n_listed, len(res["dropped"]), len(kept), res["unchecked"])]
    for r, why in res["dropped"]:
        L.append("    - eval %d %s %s: %s" % (r.f.eval_id, r.u.date, r.u.ttype, why))
    n3 = sum(1 for r in kept if n_voting(r) == len(voters))
    part = [r for r in kept if n_voting(r) < len(voters)]
    L += ["- with all %d voters voting (the decision set): %d" % (len(voters), n3),
          "- with fewer voters (reported separately, never decide): %d; of those, %d have at least two voters with "
          "L >= 60 among those voting" % (len(part), sum(1 for r in part if sum(1 for v in r.L.values()
                                                                               if v is not None and v >= HIGH) >= 2)),
          "", "## Alignment over the sample (UKMO next-run rule vs production)", ""]
    if al["n"]:
        L += ["- units with values: %d (missing: %d); MAE overhead %.1f, MAE cone %.1f" % (
            al["n"], al["missing"], al["mae_obs"], al["mae_cone"]),
              "- within %d on both: %d of %d = %s (INCONCLUSIVE below %s)" % (
                  ALIGN_WITHIN, al["within"], al["n"], ms.pct(al["share"]), ms.pct(ALIGN_MIN_SHARE, 0)),
              "", "| month | units | within 20 on both |", "|---|---|---|"]
        for m, (n, w) in sorted(al["by_month"].items()):
            L.append("| %s | %d | %d (%s) |" % (m, n, w, ms.pct(w / n)))
    else:
        L.append("- no unit has UKMO next-run values")
    L += ["", "## Decision (pooled sunrise + sunset, T+0; weighted; one-sided 95%% bounds from a %d-day moving-block "
              "bootstrap by calendar day, %d draws, blocks within month)" % (st.BLOCK_DAYS, res["draws"]), "",
          "| # | criterion | point | lower bound | needs | holds |", "|---|---|---|---|---|---|"]
    for num, label, point, lower, need, ok in dec["criteria"]:
        L.append("| %d | %s | %s | %s | %s | %s |" % (num, label, ms.pct(point), ms.pct(lower) if lower is not None
                                                    else "-", need, "yes" if ok else "NO"))
    L += ["", "Criterion 7 month groups (adjacent months pooled to reach %d SL2 units): %s" % (
        st.MIN_SL2_PER_MONTH, "; ".join("+".join(g) for g in dec["mh_groups"]) or "none"), "",
          "### Minimum counts (unweighted, else INCONCLUSIVE)", "", "| count | have | need | met |", "|---|---|---|---|"]
    for lab, have, need, ok in dec["minimums"]:
        L.append("| %s | %d | %d | %s |" % (lab, have, need, "yes" if ok else "NO"))
    L += ["", "Sampled dates per stratum (each needs at least %d for a date-level bound, else INCONCLUSIVE): %s" % (
        st.MIN_STRATUM_DATES, ", ".join("%s %d" % (k or "-", v) for k, v in dec["stratum_dates"].items()))]
    bad = {k: v for k, v in dec["dropped"].items() if v > 0}
    if bad:
        L += ["", "Bootstrap draws where a statistic was undefined (an empty arm): " +
              ", ".join("%s %s" % (k, ms.pct(v)) for k, v in sorted(bad.items()))]
    L += [""] + descriptive(kept, voters, align, descr) + [""] + worked_example(values, units, models)
    return "\n".join(L) + "\n"


# ------------------------------------------------------------------------------ CLI
def main(argv: Optional[List[str]] = None, base: str = ml.SCRIPTS_BASE) -> int:
    """CLI entry point. Exit 0 once the report is written (whatever the verdict), 1 bad input, 2 a path refused."""
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("fetch_list", help="out/ml_fetch_list.csv")
    ap.add_argument("values", help="out/ml_values.csv")
    ap.add_argument("export", help="the P1 export")
    ap.add_argument("--models", default=ml.DEFAULT_MODELS_PATH)
    ap.add_argument("--out", default=os.path.join(HERE, "out"))
    ap.add_argument("--draws", type=int, default=st.DRAWS)
    ap.add_argument("--seed", type=int, default=st.SEED)
    a = ap.parse_args(argv)
    try:
        a.fetch_list = ml.safe_path(a.fetch_list, base, must_exist_file=True, suffix=".csv")
        a.values = ml.safe_path(a.values, base, must_exist_file=True, suffix=".csv")
        a.export = ml.safe_path(a.export, base, must_exist_file=True, suffix=".csv")
        a.models = ml.safe_path(a.models, base, must_exist_file=True, suffix=".json")
        a.out = ml.safe_path(a.out, base)
    except ValueError as e:
        print("REFUSING PATH: %s" % e)
        return 2
    try:
        models = ml.load_models(a.models, base)
        listed = ms.read_fetch_list(a.fetch_list)
        values = load_values(a.values)
        units_l, _ = ms.build_units(mc.load_rows(a.export))
    except (OSError, ValueError) as e:
        print("BAD INPUT: %s" % e)
        return 1
    units = {u.eval_id: u for u in units_l}
    voters = [m for m, c in models.items() if c["role"] == "voter"]
    descr = [m for m, c in models.items() if c["role"] == "descriptive"]
    align = next(m for m, c in models.items() if c["role"] == "align")
    recs, absent = [], 0
    for f in listed:
        u = units.get(f.eval_id)
        if u is None:
            absent += 1
            continue
        recs.append(make_rec(f, u, values, voters, align, descr))
    if absent:
        print("NOTE: %d fetch-list unit(s) are not T+0 units of this export and were skipped" % absent)
    if not recs:
        print("BAD INPUT: no fetch-list unit matches the export")
        return 1
    res = analyse(recs, a.draws, a.seed, voters, align, descr)
    res["draws"] = a.draws
    text = render(res, voters, align, descr, values, units, models, len(listed))
    path = ml.safe_path(os.path.join(a.out, "ml_report.md"), a.out)
    os.makedirs(a.out, exist_ok=True)
    om.atomic_write(path, text)
    print(text)
    print("wrote %s" % path)
    print("VERDICT %s: %s" % (res["verdict"], res["why"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
