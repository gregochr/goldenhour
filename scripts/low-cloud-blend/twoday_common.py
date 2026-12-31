"""Constants, looks, run choice and the 10 km grid for docs/engineering/two-day-low-cloud-plan.md (no network)."""
from __future__ import annotations

import contextlib
import json
import math
import os
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

import common
import cone_common as cc

DATA_TWODAY = os.path.join(common.HERE, "data-twoday")
DATA_JANUARY = os.path.join(DATA_TWODAY, "january")
CACHE_TWODAY = os.path.join(common.CACHE, "twoday")  # raw downloads, not in git

GLOB_NAME = "ukmo_global_deterministic_10km"
MODEL_NAMES = {"ukmo": common.MODELS["ukmo"], "glob": GLOB_NAME, "icon": common.MODELS["icon"],
               "arpege": common.MODELS["arpege"], "ecmwf": common.MODELS["ecmwf"]}
MODELS = list(MODEL_NAMES)
BLEND = ["glob", "icon", "arpege", "ecmwf"]  # the equal mean; nothing is chosen between
LEADS = [1, 2, 3]
POINTS = ["c1", "c2", "c3"]  # the far point is not needed

# main: the documented overnight run. 0250: the sensitivity look. same: G1 and U1 from a shared start time.
MAIN, FIXED, SAME = "main", "0250", "same"

DURHAM = (54.776, -1.575)
BEFORE_SUNRISE = timedelta(minutes=255)
FIXED_LOOK = timedelta(hours=2, minutes=50)

FIRST_EVENT = common.FIRST_DAY  # extraction starts here; tuning starts later (below)
FIRST_TUNING = {1: date(2026, 10, 9), 2: date(2026, 10, 9), 3: date(2026, 10, 10)}
LAST_TUNING = common.LAST_TUNING_DAY  # 14 November
JANUARY_FIRST, JANUARY_LAST, JANUARY_EXTENDED = date(2027, 1, 1), date(2027, 1, 28), date(2027, 2, 11)


@dataclass(frozen=True)
class Window:
    first: date
    last: date
    data: str
    cache: str

    def file(self, name: str) -> str:
        return os.path.join(self.data, name)

    def raw(self, *parts) -> str:
        return os.path.join(self.cache, *parts)


def window_path(january: bool) -> str:
    return os.path.join(DATA_JANUARY if january else DATA_TWODAY, "window.json")


def save_window(january: bool, first: date, last: date) -> None:
    path = window_path(january)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as fh:
        json.dump({"first": first.isoformat(), "last": last.isoformat()}, fh)


def load_window(january: bool = False) -> Window:
    path = window_path(january)
    if not os.path.exists(path):
        raise SystemExit("no window.json: run twoday_observe.py download first")
    with open(path) as fh:
        w = json.load(fh)
    cache = os.path.join(CACHE_TWODAY, "january", w["last"]) if january else CACHE_TWODAY
    return Window(date.fromisoformat(w["first"]), date.fromisoformat(w["last"]),
                  DATA_JANUARY if january else DATA_TWODAY, cache)


@contextlib.contextmanager
def part_a(window: Window):
    """Point Part A's modules at this window's days and folders, and put them back."""
    names = ("FIRST_DAY", "LAST_DAY", "DATA_CONE", "CACHE_CONE")
    saved = [getattr(cc, n) for n in names]
    for name, value in zip(names, (window.first, window.last, window.data, window.cache)):
        setattr(cc, name, value)
    try:
        yield
    finally:
        for name, value in zip(names, saved):
            setattr(cc, name, value)


# ---------------------------------------------------------------- looks and runs


def look_day(event_day: date, lead: int) -> date:
    return event_day - timedelta(days=lead)


def look_time(event_day: date, lead: int, variant: str = MAIN) -> datetime:
    """The overnight run that sees ``event_day`` from ``lead`` days ahead, on the look's own UTC day."""
    day = look_day(event_day, lead)
    if variant == FIXED:
        return datetime(day.year, day.month, day.day, tzinfo=timezone.utc) + FIXED_LOOK
    return cc.event_time(day, "sunrise", *DURHAM) - BEFORE_SUNRISE


def same_start(ukmo_runs, glob_runs, look: datetime, hour: datetime):
    """(2 km run, 10 km run) of the newest start time both have usable at ``look``, or (None, None)."""
    ukmo = {r["init"]: r for r in ukmo_runs if common.usable(r, look, hour)}
    glob = {r["init"]: r for r in glob_runs if common.usable(r, look, hour)}
    shared = sorted(set(ukmo) & set(glob))
    return (ukmo[shared[-1]], glob[shared[-1]]) if shared else (None, None)


def three_hour_bounds(hour: datetime):
    """The UTC multiples of three hours on either side of ``hour`` (the same hour twice when on a step)."""
    low = hour - timedelta(hours=hour.hour % 3)
    return (low, low) if low == hour else (low, low + timedelta(hours=3))


def thinned(a: float, b: float, hour: datetime) -> float:
    """A value at ``hour`` from the two three-hourly steps only, linear in time."""
    w = (hour.hour % 3) / 3
    return a * (1 - w) + b * w


# ---------------------------------------------------------------- the 10 km Met Office grid
# A regular latitude/longitude grid, row 0 southern (crs_wkt BBOX -90,-180 to 89.90625,179.85938).
# Proved by twoday_extract.py proofs.

GLOB_LAT0, GLOB_LON0, GLOB_DLAT, GLOB_DLON = -90.0, -180.0, 0.09375, 0.140625
GLOB_NY, GLOB_NX = 1920, 2560


def glob_nearest(lat: float, lon: float):
    """(row, column) of the nearest cell."""
    j = math.floor((lat - GLOB_LAT0) / GLOB_DLAT + 0.5)
    i = math.floor((lon - GLOB_LON0) / GLOB_DLON + 0.5) % GLOB_NX
    if not 0 <= j < GLOB_NY:
        raise ValueError(f"glob: {lat},{lon} outside the grid")
    return j, i
