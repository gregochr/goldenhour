"""Shared pieces of the low-cloud disagreement study, Phase 0 (docs/engineering/low-cloud-disagreement-plan.md).

* ``load_models``: the pinned component models (``ml_models.json``), validated.
* ``SingleRunsClient``: a cached, budgeted client for Open-Meteo's Single Runs API. It subclasses P1's
  ``openmeteo.Client`` and reuses its private cache, live-call, budget and node helpers (a test pins their
  names and signatures); it never patches ``om.HOSTS`` and never smuggles ``run=`` inside ``models=``.
* ``lead_fair_run``: the latest run a reader could have had at the production collection time.
* ``l_value``: the plan's ``L = max(observer, floor-mean cone)``.
* ``load_raw_index``: raw export rows by evaluation id (``md_common.row_to_unit`` drops several columns).

Imports ``md_common`` (which appends P1 to ``sys.path``; never ``insert(0)``). Standard library only.
"""
from __future__ import annotations

import json
import os
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Dict, Iterable, List, Optional, Sequence, Tuple

import md_common as mc

om = mc.om

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPTS_BASE = os.path.realpath(os.path.join(HERE, ".."))     # every CLI path must lie inside scripts/
DEFAULT_MODELS_PATH = os.path.join(HERE, "ml_models.json")
SINGLE_RUNS_HOST = "https://single-runs-api.open-meteo.com/v1/forecast"
RUN_FORMAT = "%Y-%m-%dT%H:%M"
ROLES = ("align", "voter", "descriptive")
DEFAULT_MAX_LEAD_H = 48            # how far back lead_fair_run looks for a qualifying run
CONSERVATIVE_EXTRA_H = 1           # plan section 2 step 2: measured/documented latency + 1 h
CONE_LOW = ["cloud_cover_low"]


# ------------------------------------------------------------------------------ paths
def safe_path(p: str, base: str, *, must_exist_file: bool = False, suffix: Optional[str] = None) -> str:
    """Resolve ``p`` (symlinks and ``..`` included) and require it to lie inside ``base``. Optionally require an
    existing regular file and a case-insensitive suffix. Returns the resolved path; ValueError otherwise.
    (Same rule as far-cloud-p1/bl_size.py's helper, copied so this module does not import it.)"""
    resolved = os.path.realpath(p)
    root = os.path.realpath(base)
    if os.path.commonpath([root, resolved]) != root:
        raise ValueError('refusing path outside %s: %s' % (root, p))
    if must_exist_file and not os.path.isfile(resolved):
        raise ValueError('not an existing file: %s' % p)
    if suffix and not resolved.lower().endswith(suffix):
        raise ValueError('expected a %s file: %s' % (suffix, p))
    return resolved


# ------------------------------------------------------------------------------ models
def load_models(path: str = DEFAULT_MODELS_PATH, base: str = SCRIPTS_BASE) -> Dict[str, dict]:
    """The pinned models keyed by id, each validated and carrying ``id``. ValueError names the problem.
    ``path`` must be an existing .json file inside ``base``."""
    path = safe_path(path, base, must_exist_file=True, suffix=".json")
    with open(path, encoding="utf-8") as f:
        doc = json.load(f)
    models = doc.get("models") if isinstance(doc, dict) else None
    if not isinstance(models, dict) or not models:
        raise ValueError("%s: needs a non-empty 'models' object" % path)
    out: Dict[str, dict] = {}
    for mid, cfg in models.items():
        if not isinstance(cfg, dict):
            raise ValueError("%s: model %s must be an object" % (path, mid))
        if cfg.get("role") not in ROLES:
            raise ValueError("%s: model %s role must be one of %s" % (path, mid, "/".join(ROLES)))
        hours = cfg.get("run_hours")
        if (not isinstance(hours, list) or not hours
                or any(not isinstance(h, int) or isinstance(h, bool) or not 0 <= h <= 23 for h in hours)):
            raise ValueError("%s: model %s run_hours must be a non-empty list of hours 0-23" % (path, mid))
        lat = cfg.get("latency_h")
        if isinstance(lat, bool) or not isinstance(lat, (int, float)) or lat < 0:
            raise ValueError("%s: model %s latency_h must be a number >= 0" % (path, mid))
        mx = cfg.get("max_forecast_h")
        if mx is not None and (isinstance(mx, bool) or not isinstance(mx, (int, float)) or mx <= 0):
            raise ValueError("%s: model %s max_forecast_h must be a positive number" % (path, mid))
        fb = cfg.get("fallback_ids", [])
        if not isinstance(fb, list) or any(not isinstance(x, str) or not x for x in fb):
            raise ValueError("%s: model %s fallback_ids must be a list of ids" % (path, mid))
        if not isinstance(cfg.get("verified"), bool):
            raise ValueError("%s: model %s needs a boolean 'verified'" % (path, mid))
        entry = dict(cfg)
        entry["id"] = mid
        entry["run_hours"] = sorted(set(hours))
        entry["fallback_ids"] = list(fb)
        out[mid] = entry
    aligns = [m for m, c in out.items() if c["role"] == "align"]
    if len(aligns) != 1:
        raise ValueError("%s: exactly one model must have role 'align', found %d" % (path, len(aligns)))
    return out


def model_ids(cfg: dict) -> List[str]:
    """The ids to try for a model, primary first."""
    return [cfg["id"]] + list(cfg.get("fallback_ids", []))


def conservative_latency_h(model: dict) -> float:
    """The documented (or measured) latency plus one hour: the primary latency of the study."""
    return model["latency_h"] + CONSERVATIVE_EXTRA_H


# ------------------------------------------------------------------------------ lead-fair run
def _floor_hour(t: datetime) -> datetime:
    return t.replace(minute=0, second=0, microsecond=0)


def run_str(run: datetime) -> str:
    """A run initialisation time as the API's ``run=`` value."""
    return run.strftime(RUN_FORMAT)


def lead_fair_run(model_cfg: dict, collection_utc: datetime, slot_hour_utc: datetime,
                  served_runs: Optional[Iterable[datetime]] = None,
                  max_lead_h: float = DEFAULT_MAX_LEAD_H) -> Optional[datetime]:
    """The latest run on the model's cycle whose init + conservative latency <= ``collection_utc`` and whose
    forecast range covers ``slot_hour_utc`` (a run that ends before the slot is skipped, not an abstention).
    ``served_runs`` restricts the choice to runs the API is known to serve. Runs older than ``max_lead_h``
    before the collection are not considered. None when nothing qualifies. All times are naive UTC."""
    latency = timedelta(hours=conservative_latency_h(model_cfg))
    cycle = set(model_cfg["run_hours"])
    served = None if served_runs is None else {_floor_hour(r) for r in served_runs}
    max_h = model_cfg.get("max_forecast_h")
    t = _floor_hour(collection_utc - latency)
    while (collection_utc - t) <= timedelta(hours=max_lead_h):
        if t.hour in cycle and t + latency <= collection_utc:
            ok = t <= slot_hour_utc
            if ok and max_h is not None and slot_hour_utc > t + timedelta(hours=max_h):
                ok = False
            if ok and served is not None and t not in served:
                ok = False
            if ok:
                return t
        t -= timedelta(hours=1)
    return None


def adjacent_run(model_cfg: dict, run: datetime, step: int) -> datetime:
    """The neighbouring run on the model's cycle: ``step`` -1 the previous run, +1 the next one."""
    if step not in (-1, 1):
        raise ValueError("step must be -1 or 1")
    cycle = set(model_cfg["run_hours"])
    t = run + timedelta(hours=step)
    while t.hour not in cycle:
        t += timedelta(hours=step)
    return t


def l_value(obs_low: Optional[float], cone_lows: Sequence[Optional[float]]) -> Optional[int]:
    """``max(observer, floor-mean of the cone)``; None when the observer or any cone point is None."""
    if obs_low is None or len(cone_lows) == 0 or any(c is None for c in cone_lows):
        return None
    return int(max(obs_low, sum(cone_lows) // 3))


def floor_mean3(values: Sequence[Optional[float]]) -> Optional[int]:
    """Production's integer floor mean of the three cone points (None if any is missing)."""
    if len(values) != 3 or any(v is None for v in values):
        return None
    return int(sum(values) // 3)


# ------------------------------------------------------------------------------ Single Runs client
def single_runs_url(model: str, run: str, coords: Sequence[om.Coord], hourly: Sequence[str],
                    forecast_days: int) -> str:
    """The request URL, with a FIXED parameter order and a sorted, de-duplicated variable list, so that a
    single coordinate gets the same URL (and so the same cache key) however the caller grouped it."""
    if not 1 <= len(coords) <= om.MAX_COORDS:
        raise ValueError("1..%d coordinates per request, got %d" % (om.MAX_COORDS, len(coords)))
    rc = [om.round_coord(*c) for c in coords]
    params = [
        ("latitude", ",".join("%.4f" % c[0] for c in rc)),
        ("longitude", ",".join("%.4f" % c[1] for c in rc)),
        ("hourly", ",".join(sorted(set(hourly)))),
        ("models", model),
        ("run", run),
        ("forecast_days", str(int(forecast_days))),
        ("timezone", "UTC"),
    ]
    return "%s?%s" % (SINGLE_RUNS_HOST, "&".join("%s=%s" % kv for kv in params))


class SingleRunsClient(om.Client):
    """Single Runs (``run=``) on top of P1's client. ``get`` replaces the parent's ``get`` (different
    signature on purpose); everything below it (cache files, the budget, pacing, ``_live``) is the parent's."""

    def get(self, model: str, run, coords: Sequence[om.Coord], hourly: Sequence[str],  # type: ignore[override]
            forecast_days: int) -> List[om.Point]:
        """One Point per input coordinate for ``model``'s run ``run`` (a datetime or ``YYYY-MM-DDTHH:MM``).
        Cached per coordinate; missing coordinates go live in sorted chunks of 20. Dry run: empty Points."""
        run_s = run_str(run) if isinstance(run, datetime) else str(run)
        variables = sorted(set(hourly))
        rounded = [om.round_coord(*c) for c in coords]
        unique = sorted(set(rounded))
        by_coord: Dict[om.Coord, om.Point] = {}
        urls: Dict[om.Coord, str] = {}
        missing: List[om.Coord] = []
        for c in unique:
            urls[c] = single_runs_url(model, run_s, [c], variables, forecast_days)
            node = self._cache_read_url(urls[c])
            if node is not None:
                self.cache_hits += 1
                by_coord[c] = om.parse_point(node)
            else:
                missing.append(c)
        for i in range(0, len(missing), om.MAX_COORDS):
            chunk = missing[i:i + om.MAX_COORDS]
            w = om.weight(len(chunk), len(variables), forecast_days)
            if self.dry_run:
                self.projected_weight += w
                self.projected_requests += 1
                for c in chunk:
                    by_coord[c] = om.Point()
                continue
            nodes = self._live(single_runs_url(model, run_s, chunk, variables, forecast_days), w)
            if len(nodes) != len(chunk):
                raise om.OpenMeteoError("expected %d points, got %d" % (len(chunk), len(nodes)))
            far = [c for c, n in zip(chunk, nodes)
                   if isinstance(n.get("latitude"), (int, float)) and isinstance(n.get("longitude"), (int, float))
                   and max(abs(n["latitude"] - c[0]), abs(n["longitude"] - c[1])) > om.SNAP_TOL]
            if far:
                raise om.OpenMeteoError("%d point(s) answered for a cell more than %s degrees from the request, "
                                        "e.g. %s: batch order is not trusted" % (len(far), om.SNAP_TOL, far[0]))
            for c, node in zip(chunk, nodes):
                by_coord[c] = om.parse_point(node)
                if om.node_cacheable(node, variables):
                    self._cache_write_url(urls[c], node, run_s[:10], "single_runs")
                else:
                    self.uncached_nodes += 1
                    self.log.append("not cached (no hourly data / all variables null): %s" % urls[c])
        return [by_coord[c] for c in rounded]


RUN_UNAVAILABLE = "the requested model run is not available"


class TransientError(om.OpenMeteoError):
    """A failure that is not a definite 'this run does not exist' (5xx, other 4xx, malformed answer, batch
    mismatch). The caller must stop and stay resumable; it must never record the run as unserved."""


def is_run_unavailable(err: Exception) -> bool:
    """True only for the API's explicit 'The requested model run is not available' error."""
    return RUN_UNAVAILABLE in str(err).lower()


def get_with_fallback(client: SingleRunsClient, cfg: dict, run, coords: Sequence[om.Coord],
                      hourly: Sequence[str], forecast_days: int) -> Tuple[Optional[str], List[om.Point], str]:
    """Try the model's ids in order. Returns (id that served, points, note). Only a definite answer makes an id
    'unserved' (the API's 'run not available' error, or all variables null at every point); the next id is then
    tried. Any other error raises ``TransientError`` and no fallback id is tried. Rate limits, budget stops and
    network errors propagate. ``(None, [], note)`` when no id serves."""
    notes: List[str] = []
    for mid in model_ids(cfg):
        try:
            pts = client.get(mid, run, coords, hourly, forecast_days)
        except (om.RateLimited, om.BudgetExhausted, om.BudgetFileCorrupt, om.NetworkError):
            raise
        except om.OpenMeteoError as e:
            if not is_run_unavailable(e):
                raise TransientError("%s: %s" % (mid, e)) from e      # never try a fallback id on a transient error
            notes.append("%s: error %s" % (mid, e))
            continue
        if client.dry_run:
            return mid, pts, "dry run"
        if any(p.served(v) for p in pts for v in hourly):
            return mid, pts, "; ".join(notes)
        notes.append("%s: not served" % mid)
    return None, [], "; ".join(notes)


# ------------------------------------------------------------------------------ raw export rows
@dataclass
class RawRow:
    """The raw columns Phase 0 and Phase 1 need that ``md_common.Unit`` drops."""
    eval_id: int
    low_cloud: Optional[float]
    solar_low_cloud: Optional[float]
    forecast_run_at: Optional[datetime]
    solar_event_time: Optional[datetime]
    azimuth_deg: Optional[float]
    lat: Optional[float]
    lon: Optional[float]
    cv_observer_low_cloud: Optional[float]
    cv_horizon_low_cloud: Optional[float]
    solar_trend_earliest_low_cloud: Optional[float]
    upwind_current_low_cloud: Optional[float]


def _ts(v) -> Optional[datetime]:
    v = (v or "").strip()
    if not v:
        return None
    try:
        return mc.parse_event(v)
    except ValueError:
        return None


def raw_row(r: dict) -> Optional[RawRow]:
    """One CSV row to a RawRow; None without a usable evaluation id."""
    try:
        eid = int(r["evaluation_id"])
    except (KeyError, ValueError, TypeError):
        return None
    return RawRow(
        eval_id=eid, low_cloud=mc.num(r.get("low_cloud")), solar_low_cloud=mc.num(r.get("solar_low_cloud")),
        forecast_run_at=_ts(r.get("forecast_run_at")), solar_event_time=_ts(r.get("solar_event_time")),
        azimuth_deg=mc.num(r.get("azimuth_deg")), lat=mc.num(r.get("loc_lat")), lon=mc.num(r.get("loc_lon")),
        cv_observer_low_cloud=mc.num(r.get("cv_observer_low_cloud")),
        cv_horizon_low_cloud=mc.num(r.get("cv_horizon_low_cloud")),
        solar_trend_earliest_low_cloud=mc.num(r.get("solar_trend_earliest_low_cloud")),
        upwind_current_low_cloud=mc.num(r.get("upwind_current_low_cloud")))


def raw_index(rows: Iterable[dict]) -> Dict[int, RawRow]:
    """Raw rows keyed by evaluation id."""
    out: Dict[int, RawRow] = {}
    for r in rows:
        rr = raw_row(r)
        if rr is not None:
            out[rr.eval_id] = rr
    return out


def load_raw_index(path: str) -> Dict[int, RawRow]:
    """The export CSV as a lookup by evaluation id (the same reader and required-column check as the
    other study scripts)."""
    return raw_index(mc.load_rows(path))
