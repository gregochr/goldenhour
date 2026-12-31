#!/usr/bin/env python3
"""Fetch the Open-Meteo data for the early-look check (docs/engineering/early-look-check-plan.md section 2).

Standard library only. One JSON cache file per request, written atomically and never refetched, so a stopped
run resumes. The plan of requests (``plan_requests``) is deterministic and score.py reads the cache through it.

Usage: fetch.py [--dry-run] [--max-cost N]. The cache directory is fixed (``CACHE_DIR``).
"""
from __future__ import annotations

import argparse
import functools
import hashlib
import http.client
import json
import math
import os
import socket
import sys
import time
import urllib.error
import urllib.request
from collections import deque
from datetime import date, datetime, timedelta
from typing import Callable, Dict, List, Optional, Tuple

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(os.path.join(HERE, "..", "..", "far-cloud-p1"))

import geometry  # noqa: E402
import sun  # noqa: E402

# Fixed folders outside any repository; no command-line argument chooses a path.
CACHE_DIR = os.path.join(os.path.expanduser("~"), "early-look-cache")
OUT_DIR = os.path.join(os.path.expanduser("~"), "early-look-out")

START = date(2026, 4, 2)
END = date(2026, 12, 24)
RUN_STEP_DAYS = 2
LEADS = (4, 5, 6)
EARLY_FORECAST_DAYS = 7
EVENTS = ("sunrise", "sunset")

REGIONS: Dict[str, List[Tuple[float, float]]] = {
    "Northumberland & Tyneside": [(55.609, -1.709), (55.489, -1.594), (55.003, -2.374), (55.233, -2.598),
                                  (55.018, -1.419)],
    "North York Moors & Coast": [(54.488, -0.607), (54.585, -0.974), (54.505, -1.107), (54.238, -1.212),
                                 (54.399, -0.490)],
    "The Lake District": [(54.577, -3.145), (54.443, -3.301), (54.575, -2.880), (54.447, -3.080),
                          (54.350, -3.075)],
    "The Yorkshire Dales": [(54.073, -2.158), (54.210, -2.370), (54.293, -1.985), (54.390, -1.943),
                            (53.984, -1.888)],
}

EARLY_URL = "https://single-runs-api.open-meteo.com/v1/forecast"
A_URL = "https://historical-forecast-api.open-meteo.com/v1/forecast"
B_URL = "https://archive-api.open-meteo.com/v1/archive"
FORECAST_VARS = ["cloud_cover_low", "cloud_cover_mid", "cloud_cover_high", "precipitation", "visibility",
                 "relative_humidity_2m"]
ERA5_VARS = ["cloud_cover_low", "cloud_cover_mid", "cloud_cover_high", "precipitation"]

USER_AGENT = "open-meteo-measurement/1"
MAX_COST_DEFAULT = 7500
PACE_PER_MINUTE = 450
REMAINING_FLOOR = 60
BATCH_COST = 300
RETRIES = 3
EXIT_STOPPED = 75

Coord = Tuple[float, float]


class Stop(Exception):
    """The run must stop cleanly; everything fetched so far is cached."""


def snap(x: float) -> float:
    """Snap to the 0.25 degree grid."""
    return round(x * 4) / 4


def region_mean(region: str) -> Coord:
    """Mean latitude and longitude of a region's points."""
    pts = REGIONS[region]
    return (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))


@functools.lru_cache(maxsize=None)
def event_time(lat: float, lon: float, day: date, event: str) -> datetime:
    """UTC time of sunrise or sunset."""
    fn = sun.sunrise_utc if event == "sunrise" else sun.sunset_utc
    t = fn(day, lat, lon)
    if t is None:
        raise ValueError("no %s at %s %s on %s" % (event, lat, lon, day))
    return t


@functools.lru_cache(maxsize=None)
def sunward_cell(region: str, day: date, event: str) -> Coord:
    """The 0.25 degree cell 113 km toward the sun from the region's mean position on ``day``."""
    lat, lon = region_mean(region)
    azimuth = sun.sun_position(event_time(lat, lon, day, event), lat, lon)[1]
    plat, plon = geometry.offset_point(lat, lon, azimuth, geometry.DIRECTIONAL_OFFSET_M)
    return (snap(plat), snap(plon))


def run_dates(start: date = START, end: date = END) -> List[date]:
    """Every second day from ``start`` while the run's T+6 date is not after ``end``."""
    out, r = [], start
    while r + timedelta(days=max(LEADS)) <= end:
        out.append(r)
        r += timedelta(days=RUN_STEP_DAYS)
    return out


def target_dates(start: date = START, end: date = END) -> List[date]:
    """All distinct target dates over every run and lead."""
    return sorted({r + timedelta(days=lead) for r in run_dates(start, end) for lead in LEADS})


def all_points() -> List[Coord]:
    """The twenty viewpoints."""
    return [p for pts in REGIONS.values() for p in pts]


def early_coords(run: date) -> List[Coord]:
    """Twenty points then eight sunward points (region by event) using the T+5 azimuth."""
    mid = run + timedelta(days=5)
    return all_points() + [sunward_cell(r, mid, e) for r in REGIONS for e in EVENTS]


def outcome_coords(start: date = START, end: date = END) -> List[Coord]:
    """Twenty points then the union of sunward cells over all target dates."""
    cells = {sunward_cell(r, d, e) for r in REGIONS for e in EVENTS for d in target_dates(start, end)}
    return all_points() + sorted(cells - set(all_points()))


def estimate_cost(n_points: int, n_vars: int, n_days: int) -> float:
    """Weighted cost: points * max(1, variables/10) * max(1, days/14)."""
    return n_points * max(1.0, n_vars / 10.0) * max(1.0, n_days / 14.0)


def _query(base: str, coords: List[Coord], extra: List[Tuple[str, str]]) -> str:
    params = [("latitude", ",".join("%.4f" % c[0] for c in coords)),
              ("longitude", ",".join("%.4f" % c[1] for c in coords))] + extra
    return base + "?" + "&".join("%s=%s" % kv for kv in params)


def _request(kind: str, tag: str, url: str, coords: List[Coord], cost: float) -> dict:
    digest = hashlib.sha1(url.encode("utf-8")).hexdigest()[:12]
    return {"kind": kind, "tag": tag, "url": url, "coords": coords, "cost": cost,
            "file": "%s_%s_%s.json" % (kind, tag, digest)}


def plan_requests(start: date = START, end: date = END) -> List[dict]:
    """The full, deterministic list of requests: early runs, then outcome A, then outcome B."""
    out = []
    for run in run_dates(start, end):
        coords = early_coords(run)
        url = _query(EARLY_URL, coords, [
            ("hourly", ",".join(FORECAST_VARS)), ("forecast_days", str(EARLY_FORECAST_DAYS)),
            ("timezone", "UTC"), ("models", "best_match"), ("run", run.isoformat() + "T00:00")])
        out.append(_request("early", run.isoformat(), url, coords,
                            estimate_cost(len(coords), len(FORECAST_VARS), EARLY_FORECAST_DAYS)))
    coords = outcome_coords(start, end)
    n_days = (end - start).days + 1
    size = max(1, int(math.floor(BATCH_COST / max(1.0, n_days / 14.0))))
    for kind, base, variables, extra in (("a", A_URL, FORECAST_VARS, []),
                                         ("b", B_URL, ERA5_VARS, [("models", "era5")])):
        for i in range(0, len(coords), size):
            chunk = coords[i:i + size]
            url = _query(base, chunk, [("hourly", ",".join(variables))] + extra + [
                ("timezone", "UTC"), ("start_date", start.isoformat()), ("end_date", end.isoformat())])
            out.append(_request(kind, "%02d" % (i // size), url, chunk,
                                estimate_cost(len(chunk), len(variables), n_days)))
    return out


def atomic_write_json(path: str, obj: object) -> None:
    """Write via a temp file in the same directory, then ``os.replace``."""
    tmp = "%s.%d.tmp" % (path, os.getpid())
    try:
        with open(tmp, "w") as f:
            json.dump(obj, f)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def spent_cost(cache_dir: str) -> float:
    """Total cost recorded in every cache file (cumulative across resumed runs)."""
    total = 0.0
    if os.path.isdir(cache_dir):
        for name in os.listdir(cache_dir):
            if name.endswith(".json"):
                with open(os.path.join(cache_dir, name)) as f:
                    total += float(json.load(f).get("cost", 0.0))
    return total


def inside_repo(path: str) -> bool:
    """True if ``path`` or any ancestor holds a ``.git`` entry."""
    p = os.path.realpath(path)
    while True:
        if os.path.exists(os.path.join(p, ".git")):
            return True
        parent = os.path.dirname(p)
        if parent == p:
            return False
        p = parent


def default_opener(url: str) -> Tuple[int, Dict[str, str], str]:
    """Live GET. HTTP errors are returned; network failures raise OSError or HTTPException."""
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, dict(r.headers.items()), r.read().decode("utf-8")
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers.items()), e.read().decode("utf-8", "replace")


class Fetcher:
    """Paced, resumable fetching. ``opener``, ``sleep``, ``clock`` and ``wall`` are injectable."""

    def __init__(self, cache_dir: str, max_cost: float = MAX_COST_DEFAULT,
                 opener: Callable = default_opener, sleep: Callable = time.sleep,
                 clock: Callable = time.monotonic, wall: Callable = time.time,
                 log: Callable = print):
        self.cache_dir = cache_dir
        self.max_cost = max_cost
        self.opener, self.sleep, self.clock, self.wall, self.log = opener, sleep, clock, wall, log
        self.window: deque = deque()

    def _pace(self, cost: float) -> None:
        while True:
            now = self.clock()
            while self.window and now - self.window[0][0] >= 60.0:
                self.window.popleft()
            used = sum(c for _, c in self.window)
            if not self.window or used + cost < PACE_PER_MINUTE:
                return
            self.sleep(60.0 - (now - self.window[0][0]))

    def _after_headers(self, headers: Dict[str, str]) -> None:
        remaining = _number(headers.get("x-ratelimit-remaining"))
        if remaining is None or remaining >= REMAINING_FLOOR:
            return
        reset = _number(headers.get("x-ratelimit-reset"))
        if reset is None:
            wait = 60.0
        else:
            wait = reset - self.wall() if reset > 1e9 else reset
        wait = min(max(wait, 1.0), 3600.0)
        self.log("rate limit remaining %d, sleeping %.0f s" % (remaining, wait))
        self.sleep(wait)
        self.window.clear()

    def _get(self, req: dict) -> Tuple[Dict[str, str], Optional[object], Optional[str]]:
        """Return (headers, payload, None) or (headers, None, not-available reason)."""
        last = ""
        for attempt in range(RETRIES + 1):
            if attempt:
                self.sleep(2.0 ** attempt)
            self._pace(req["cost"])
            try:
                status, headers, body = self.opener(req["url"])
            except (OSError, socket.timeout, http.client.HTTPException) as e:
                last = "network error %s: %s" % (type(e).__name__, e)
                self.window.append((self.clock(), req["cost"]))
                continue
            headers = {k.lower(): v for k, v in headers.items()}
            cost = _number(headers.get("x-ratelimit-cost"))
            self.window.append((self.clock(), req["cost"] if cost is None else cost))
            try:
                payload = json.loads(body)
            except ValueError:
                payload = None
            reason = ""
            if isinstance(payload, dict) and payload.get("error"):
                reason = str(payload.get("reason", "unknown error"))
            elif status != 200:
                reason = body[:200]
            low = reason.lower()
            if status == 429 or "limit exceeded" in low or "too many" in low or "request limit" in low:
                raise Stop("rate limited (HTTP %d): %s" % (status, reason))
            if status >= 500:
                last = "HTTP %d: %s" % (status, reason)
                continue
            if "not available" in low and req["kind"] == "early":
                return headers, None, reason
            if status != 200 or reason:
                raise Stop("request %s failed (HTTP %d): %s" % (req["file"], status, reason))
            if payload is None:
                last = "unreadable body"
                continue
            return headers, payload, None
        raise Stop("gave up after %d retries on %s: %s" % (RETRIES, req["file"], last))

    def run(self, requests: List[dict]) -> Tuple[int, int]:
        """Fetch everything not cached. Returns (fetched now, runs cached as missing in total)."""
        os.makedirs(self.cache_dir, exist_ok=True)
        spent = spent_cost(self.cache_dir)
        fetched = 0
        for i, req in enumerate(requests):
            path = os.path.join(self.cache_dir, req["file"])
            if os.path.exists(path):
                continue
            if spent + req["cost"] > self.max_cost:
                raise Stop("max cost %.0f would be exceeded (spent %.1f, next %.1f)"
                           % (self.max_cost, spent, req["cost"]))
            headers, payload, reason = self._get(req)
            cost = _number(headers.get("x-ratelimit-cost"))
            cost = req["cost"] if cost is None else cost
            if payload is not None:
                nodes = payload if isinstance(payload, list) else [payload]
                if len(nodes) != len(req["coords"]):
                    raise Stop("%s: %d points answered for %d asked"
                               % (req["file"], len(nodes), len(req["coords"])))
            else:
                nodes = None
            atomic_write_json(path, {"kind": req["kind"], "url": req["url"], "coords": req["coords"],
                                     "cost": cost, "missing": nodes is None, "reason": reason,
                                     "response": nodes})
            spent += cost
            fetched += 1
            self.log("%d/%d %s cost %.1f total %.1f" % (i + 1, len(requests), req["file"], cost, spent))
            self._after_headers(headers)
        missing = 0
        for req in requests:
            if req["kind"] == "early":
                with open(os.path.join(self.cache_dir, req["file"])) as f:
                    missing += bool(json.load(f)["missing"])
        return fetched, missing


def _number(value) -> Optional[float]:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def dry_run_text(requests: List[dict], cache_dir: str) -> str:
    """Call and weighted-cost estimate, whole and still to fetch."""
    lines, total, todo_total = [], 0.0, 0.0
    for kind in ("early", "a", "b"):
        group = [r for r in requests if r["kind"] == kind]
        todo = [r for r in group if not os.path.exists(os.path.join(cache_dir, r["file"]))]
        cost = sum(r["cost"] for r in group)
        total += cost
        todo_total += sum(r["cost"] for r in todo)
        lines.append("%-5s %4d requests, max %2d points, cost %.1f (%d still to fetch)"
                     % (kind, len(group), max(len(r["coords"]) for r in group), cost, len(todo)))
    lines.append("total %d calls, estimated weighted cost %.1f, still to fetch %.1f"
                 % (len(requests), total, todo_total))
    return "\n".join(lines)


def main(argv: Optional[List[str]] = None) -> int:
    """Command line entry point."""
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--max-cost", type=float, default=MAX_COST_DEFAULT)
    args = ap.parse_args(argv)
    if inside_repo(CACHE_DIR):
        ap.error("cache directory %s must be outside the repository" % CACHE_DIR)
    requests = plan_requests()
    if args.dry_run:
        print(dry_run_text(requests, CACHE_DIR))
        return 0
    try:
        fetched, missing = Fetcher(CACHE_DIR, args.max_cost).run(requests)
    except Stop as e:
        print("STOPPED: %s\nRun again to resume from the cache." % e)
        return EXIT_STOPPED
    print("done: %d fetched now, %d early runs not available, total cost %.1f"
          % (fetched, missing, spent_cost(CACHE_DIR)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
