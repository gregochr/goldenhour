"""Phase 1 plumbing of the low-cloud disagreement study (docs/engineering/low-cloud-disagreement-plan.md section 3).

Shared by ``ml_sample.py``, ``ml_fetch.py`` and ``ml_size.py``; offline and deterministic:

* ``SUnit`` / ``build_units``: the T+0 units of the export with every column Phase 1 needs.
* ``population``: P (a forecast "clear low" call) with its funnel; ``is_y``: the outcome.
* ``draw_sample``: the date-stratified sample with inverse sampling weights.
* ``unit_requests`` / ``group_requests``: which (model, run) each unit needs, grouped for fetching.
* the fetch-list CSV and the values CSV formats.

A "date" in the sampling sense is a (calendar date, event) cell: sunrise and sunset of one day are different
weather, and the plan's Y-date counts (section 1) are per event. Imports ``md_common`` and ``ml_common`` (which
append P1 to ``sys.path``; never ``insert(0)``). Standard library only.
"""
from __future__ import annotations

import csv
import os
import random
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Dict, Iterable, List, Optional, Sequence, Tuple

import md_common as mc
import ml_common as ml

om = mc.om

# ------------------------------------------------------------------------------ constants
HOME_IDS = ("176853", "176875", "176835")        # Copt Hill, Penshaw Monument, Angel of the North
EXCLUDED_DATE = "2026-11-19"                     # the worked example, at the home locations only
FIRST_MONTH = "2026-04"                          # February and March are not served (plan, Phase 0 result)
P_CONE_MAX = 20                                  # stored solar_low_cloud < 20
P_OBS_MAX = 30                                   # stored low_cloud < 30
Y_THRESH = 60
Y80_THRESH = 80
PER_DATE_CAP = 8                                 # other units per sampled date, beyond the home locations
CLEAR_RATIO = 2                                  # clear-dates per Y-date
DEFAULT_SEED = 20261130
DEFAULT_DAILY_CALLS = 600
LAYERS = list(om.CLOUD_VARS)                     # low, mid, high at every point: one weighted call per coordinate
FETCH_LIST_COLUMNS = ("eval_id", "location_id", "location", "lat", "lon", "az", "date", "event",
                      "solar_event_time", "forecast_run_at", "stratum", "weight")
VALUES_COLUMNS = ("eval_id", "model", "tag", "run", "id_used", "slot", "obs_low", "obs_mid", "obs_high",
                  "cone_low_1", "cone_low_2", "cone_low_3", "l_value", "note")
TAG_PRIMARY, TAG_NEXT = "primary", "next"


# ------------------------------------------------------------------------------ units
@dataclass
class SUnit:
    """One T+0 unit with the stored forecast columns and the ERA5 outcome columns Phase 1 reads."""
    eval_id: int
    location_id: str
    name: str
    lat: Optional[float]
    lon: Optional[float]
    az: Optional[int]
    date: str
    ttype: str
    run_at: datetime
    event: datetime
    rating: Optional[int]
    sky_rating: Optional[int]
    obs_low: Optional[float]               # stored overhead low_cloud
    cone_low: Optional[float]              # stored solar_low_cloud (113 km cone, integer floor mean)
    cv_obs_low: Optional[float]
    cv_hor_low: Optional[float]
    cv_obs_mid: Optional[float]
    cv_hor_mid: Optional[float]
    cv_observed_at: Optional[datetime]
    trend: Optional[float]                 # solar_trend_earliest_low_cloud
    upwind: Optional[float]                # upwind_current_low_cloud

    @property
    def month(self) -> str:
        """``YYYY-MM`` of the target date."""
        return self.date[:7]

    @property
    def lead_h(self) -> float:
        """Hours from the production run to the solar event."""
        return (self.event - self.run_at).total_seconds() / 3600.0

    @property
    def stars(self) -> Optional[int]:
        """The stored rating the plan calls "stars": ``sky_rating``, falling back to ``rating`` when null."""
        return self.sky_rating if self.sky_rating is not None else self.rating

    @property
    def cell(self) -> Tuple[str, str]:
        """The sampling "date": (calendar date, event)."""
        return (self.date, self.ttype)


def _ts(v) -> Optional[datetime]:
    v = (v or "").strip()
    if not v:
        return None
    try:
        return mc.parse_event(v)
    except ValueError:
        return None


def build_units(rows: Iterable[dict]) -> Tuple[List[SUnit], mc.DedupCounts]:
    """T+0 units (latest pre-event run per (location, date, event), batch_state NULL or SCORED: md_common's
    dedup) joined to their raw export row."""
    rows = list(rows)
    units, counts = mc.dedup_units(rows)
    by_id: Dict[int, dict] = {}
    for r in rows:
        try:
            by_id[int(r["evaluation_id"])] = r
        except (KeyError, ValueError, TypeError):
            continue
    out: List[SUnit] = []
    for u in units:
        if u.days_ahead != 0:
            continue
        r = by_id[u.eval_id]
        out.append(SUnit(
            eval_id=u.eval_id, location_id=u.location_id, name=u.name, lat=u.lat, lon=u.lon, az=u.az,
            date=u.date, ttype=u.ttype, run_at=u.run_at, event=u.event, rating=u.rating,
            sky_rating=mc.inum(r.get("sky_rating")), obs_low=mc.num(r.get("low_cloud")),
            cone_low=u.stored_low, cv_obs_low=mc.num(r.get("cv_observer_low_cloud")),
            cv_hor_low=mc.num(r.get("cv_horizon_low_cloud")), cv_obs_mid=mc.num(r.get("cv_observer_mid_cloud")),
            cv_hor_mid=mc.num(r.get("cv_horizon_mid_cloud")), cv_observed_at=_ts(r.get("cv_observed_at")),
            trend=mc.num(r.get("solar_trend_earliest_low_cloud")),
            upwind=mc.num(r.get("upwind_current_low_cloud"))))
    return out, counts


def is_y(u: SUnit, thresh: float = Y_THRESH) -> Optional[bool]:
    """Outcome Y: ERA5 ``max(observer low, horizon low) >= thresh``. None when either is missing."""
    if u.cv_obs_low is None or u.cv_hor_low is None:
        return None
    return max(u.cv_obs_low, u.cv_hor_low) >= thresh


def b_any(u: SUnit) -> bool:
    """The free baselines ``B_trend`` or ``B_upwind`` (a null column does not flag)."""
    return bool((u.trend is not None and u.trend >= Y_THRESH) or (u.upwind is not None and u.upwind >= Y_THRESH))


# ------------------------------------------------------------------------------ population
def population(units: Sequence[SUnit]) -> Tuple[List[SUnit], List[Tuple[str, int]]]:
    """P and its funnel: stored cone low < 20 and overhead low < 30, ERA5 observer and horizon low present,
    geometry present, April 2026 onward, and 19 Nov at the three home locations set aside."""
    funnel: List[Tuple[str, int]] = [("T+0 units after deduplication", len(units))]
    cur = list(units)

    def step(label: str, keep) -> None:
        nonlocal cur
        cur = [u for u in cur if keep(u)]
        funnel.append((label, len(cur)))

    step("SUNRISE or SUNSET", lambda u: u.ttype in ("SUNRISE", "SUNSET"))
    step("stored solar_low_cloud < %d" % P_CONE_MAX, lambda u: u.cone_low is not None and u.cone_low < P_CONE_MAX)
    step("stored low_cloud < %d" % P_OBS_MAX, lambda u: u.obs_low is not None and u.obs_low < P_OBS_MAX)
    step("ERA5 observer and horizon low present", lambda u: is_y(u) is not None)
    step("geometry present (lat, lon, azimuth)", lambda u: None not in (u.lat, u.lon, u.az))
    step("month %s onward (Feb and Mar unserved)" % FIRST_MONTH, lambda u: u.month >= FIRST_MONTH)
    step("not 19 Nov at the home locations", lambda u: not (u.date == EXCLUDED_DATE and u.location_id in HOME_IDS))
    return cur, funnel


# ------------------------------------------------------------------------------ the date-stratified sample
@dataclass
class Sampled:
    """A sampled unit, its stratum (``Y`` or ``clear``) and its inverse sampling weight."""
    unit: SUnit
    stratum: str
    f_date: float
    f_within: float

    @property
    def weight(self) -> float:
        """Inverse of (date stratum fraction x within-date fraction)."""
        return 1.0 / (self.f_date * self.f_within)


@dataclass
class SampleInfo:
    """What the draw did, for the funnel printout."""
    y_cells: int = 0
    clear_cells_available: int = 0
    clear_cells_drawn: int = 0
    shortfall: List[str] = field(default_factory=list)      # groups with fewer clear-dates than 2 per Y-date
    uncovered: List[str] = field(default_factory=list)      # groups with clear-dates but no Y-date: not sampled
    uncovered_units: int = 0


def _rng(seed: int, *parts) -> random.Random:
    """A seeded generator per (purpose, cell): string seeds are hashed deterministically (not by PYTHONHASHSEED),
    so a draw never depends on the iteration order of anything else."""
    return random.Random("|".join([str(seed)] + [str(p) for p in parts]))


def draw_sample(pop: Sequence[SUnit], seed: int = DEFAULT_SEED, cap: int = PER_DATE_CAP,
                ratio: int = CLEAR_RATIO) -> Tuple[List[Sampled], SampleInfo]:
    """Plan section 3 "Sampling by date". Y-dates: every (date, event) cell with at least one Y unit in P; all
    its P units at the home locations plus up to ``cap`` other P units. Clear-dates: ``ratio`` for every Y-date,
    drawn from the other cells matched on event and month, with the same per-date draw. Weights are the inverse
    of date-stratum fraction x within-date fraction. Clear cells in an (event, month) group with no Y-date are
    not sampled (reported in ``SampleInfo.uncovered``)."""
    cells: Dict[Tuple[str, str], List[SUnit]] = {}
    for u in sorted(pop, key=lambda x: x.eval_id):
        cells.setdefault(u.cell, []).append(u)
    info = SampleInfo()
    y_cells = sorted(k for k, us in cells.items() if any(is_y(u) for u in us))
    y_set = set(y_cells)
    clear_cells = sorted(k for k in cells if k not in y_set)
    info.y_cells = len(y_cells)
    info.clear_cells_available = len(clear_cells)

    def group(k: Tuple[str, str]) -> Tuple[str, str]:
        return (k[1], k[0][:7])

    y_by_g: Dict[Tuple[str, str], List] = {}
    for k in y_cells:
        y_by_g.setdefault(group(k), []).append(k)
    clear_by_g: Dict[Tuple[str, str], List] = {}
    for k in clear_cells:
        clear_by_g.setdefault(group(k), []).append(k)

    chosen: List[Tuple[Tuple[str, str], str, float]] = [(k, "Y", 1.0) for k in y_cells]
    for g in sorted(set(clear_by_g) | set(y_by_g)):
        avail = clear_by_g.get(g, [])
        n_y = len(y_by_g.get(g, []))
        if n_y == 0:
            info.uncovered.append("%s %s: %d clear date(s), %d unit(s)" % (g[0], g[1], len(avail),
                                                                           sum(len(cells[k]) for k in avail)))
            info.uncovered_units += sum(len(cells[k]) for k in avail)
            continue
        want = ratio * n_y
        take = min(want, len(avail))
        if take < want:
            info.shortfall.append("%s %s: wanted %d clear date(s), only %d exist" % (g[0], g[1], want, len(avail)))
        if not avail:
            continue
        picked = sorted(_rng(seed, "clear", g[0], g[1]).sample(avail, take))
        chosen.extend((k, "clear", take / len(avail)) for k in picked)
        info.clear_cells_drawn += take

    out: List[Sampled] = []
    for k, stratum, f_date in sorted(chosen):
        us = cells[k]
        homes = [u for u in us if u.location_id in HOME_IDS]
        others = [u for u in us if u.location_id not in HOME_IDS]
        out.extend(Sampled(u, stratum, f_date, 1.0) for u in homes)
        if others:
            n = min(cap, len(others))
            picked_u = sorted(_rng(seed, "units", k[0], k[1]).sample(others, n), key=lambda x: x.eval_id)
            out.extend(Sampled(u, stratum, f_date, n / len(others)) for u in picked_u)
    return sorted(out, key=lambda s: s.unit.eval_id), info


# ------------------------------------------------------------------------------ the fetch plan
@dataclass(frozen=True)
class Req:
    """One (model, run) a unit needs. ``run`` None: no lead-fair run exists."""
    model: str
    tag: str
    run: Optional[datetime]
    observer_only: bool
    days: int


def unit_requests(models: Dict[str, dict], u) -> List[Req]:
    """The runs a unit needs (``u``: anything with ``run_at`` and ``event``). The alignment model uses the
    lead-fair run AND the next run on its cycle (Phase 0's fitted rule: alignment needs both); each voter and
    the descriptive model use ``lead_fair_run`` with the conservative latency (latency + 1 h), the descriptive
    model at the observer point only."""
    out: List[Req] = []
    for mid, cfg in models.items():
        lf = ml.lead_fair_run(cfg, u.run_at, u.event)
        runs = [(TAG_PRIMARY, lf)]
        if cfg["role"] == "align":
            runs.append((TAG_NEXT, None if lf is None else ml.adjacent_run(cfg, lf, +1)))
        for tag, run in runs:
            days = 1 if run is None else max((u.event.date() - run.date()).days + 1, 1)
            out.append(Req(mid, tag, run, cfg["role"] == "descriptive", days))
    return out


def unit_coords(u, observer_only: bool) -> List[om.Coord]:
    """The observer point, then (unless ``observer_only``) the three cone points."""
    pts = [om.round_coord(u.lat, u.lon)]
    if not observer_only:
        pts += [om.round_coord(*p) for p in mc.geometry.cone_points(u.lat, u.lon, u.az)]
    return pts


GroupKey = Tuple[str, str, int]          # (model id, run string, forecast_days)


def group_requests(models: Dict[str, dict], units: Sequence) -> Dict[GroupKey, dict]:
    """(model, run, days) -> {"coords": sorted unique coordinates, "units": [(unit, Req)]}. One request group is
    many coordinates for one (model, run). Runs of None are returned under run ``""``."""
    groups: Dict[GroupKey, dict] = {}
    for u in sorted(units, key=lambda x: x.eval_id):
        for req in unit_requests(models, u):
            key = (req.model, "" if req.run is None else ml.run_str(req.run), req.days)
            g = groups.setdefault(key, {"coords": set(), "units": []})
            if req.run is not None:
                g["coords"].update(unit_coords(u, req.observer_only))
            g["units"].append((u, req))
    for g in groups.values():
        g["coords"] = sorted(g["coords"])
    return groups


def ordered_keys(groups: Dict[GroupKey, dict]) -> List[GroupKey]:
    """Fetch order: by run, then model, then days."""
    return sorted(groups, key=lambda k: (k[1], k[0], k[2]))


def estimate_calls(groups: Dict[GroupKey, dict]) -> Tuple[int, int]:
    """(weighted calls with every distinct (model, run, coordinate, days) fetched once, weighted calls with no
    sharing at all). Each coordinate costs ``om.weight(1, 3 layers, days)``, P1's formula."""
    dedup = naive = 0
    for (mid, run, days), g in groups.items():
        if not run:
            continue
        w = om.weight(1, len(LAYERS), days)
        dedup += len(g["coords"]) * w
        for u, req in g["units"]:
            naive += len(unit_coords(u, req.observer_only)) * w
    return dedup, naive


def unserved_key(model: str, run: str) -> str:
    """The ``out/ml_unserved.json`` key of a (model, run)."""
    return "%s|%s" % (model, run)


# ------------------------------------------------------------------------------ the fetch list
@dataclass
class FetchRow:
    """One row of ``out/ml_fetch_list.csv``; duck-types the unit attributes ``unit_requests`` needs."""
    eval_id: int
    location_id: str
    location: str
    lat: float
    lon: float
    az: int
    date: str
    ttype: str
    event: datetime
    run_at: datetime
    stratum: str
    weight: float


def write_fetch_list(path: str, sample: Sequence[Sampled]) -> None:
    """Write the fetch list atomically, one row per sampled unit."""
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(FETCH_LIST_COLUMNS)
        for s in sample:
            u = s.unit
            w.writerow([u.eval_id, u.location_id, u.name, repr(u.lat), repr(u.lon), u.az, u.date, u.ttype,
                        u.event.strftime(mc.EVENT_FORMAT), u.run_at.strftime(mc.EVENT_FORMAT), s.stratum,
                        "%.10g" % s.weight])
    os.replace(tmp, path)


def read_fetch_list(path: str) -> List[FetchRow]:
    """Read the fetch list; ValueError names a missing column or an unparseable row."""
    with open(path, newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        missing = [c for c in FETCH_LIST_COLUMNS if c not in (reader.fieldnames or [])]
        if missing:
            raise ValueError("%s: header is missing column(s): %s" % (path, ", ".join(missing)))
        out: List[FetchRow] = []
        for i, r in enumerate(reader, 2):
            try:
                out.append(FetchRow(
                    eval_id=int(r["eval_id"]), location_id=r["location_id"], location=r["location"],
                    lat=float(r["lat"]), lon=float(r["lon"]), az=int(r["az"]), date=r["date"], ttype=r["event"],
                    event=mc.parse_event(r["solar_event_time"]), run_at=mc.parse_event(r["forecast_run_at"]),
                    stratum=r["stratum"], weight=float(r["weight"])))
            except (ValueError, KeyError, TypeError) as e:
                raise ValueError("%s line %d: %s" % (path, i, e))
        return out


# ------------------------------------------------------------------------------ slots
def slot_hour(event: datetime, ttype: str) -> datetime:
    """Production's slot hour for an event (``slots.find_best_index`` over a day of hours each side)."""
    d = event.date()
    times = ["%sT%02d:00" % ((d + timedelta(days=k)).isoformat(), h) for k in (-1, 0, 1) for h in range(24)]
    return datetime.strptime(times[mc.slots.find_best_index(times, event, ttype)], "%Y-%m-%dT%H:%M")


def fmt(v, nd: int = 0) -> str:
    """A number for tables: '-' for None."""
    if v is None:
        return "-"
    return ("%.*f" % (nd, v)) if nd else ("%g" % round(v, 6))


def pct(v: Optional[float], nd: int = 1) -> str:
    """A fraction as a percentage, '-' for None."""
    return "-" if v is None else "%.*f%%" % (nd, 100.0 * v)


def safe_div(a: float, b: float, eps: float = 0.5) -> Optional[float]:
    """``a / b``, None when ``b`` is below ``eps`` (weights are all >= 1, so 0.5 means 'empty')."""
    return None if b < eps else a / b

