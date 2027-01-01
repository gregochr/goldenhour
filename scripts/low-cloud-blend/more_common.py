"""M1 of low-cloud-more-models-plan.md: model list and the new grids (no network here).

Each new grid is proved against a second source by ``more_extract.py proofs``.
"""
from __future__ import annotations

import math
import os

import numpy as np

import common
import cone_common as cc
import grids

DATA_MORE = os.path.join(common.HERE, "data-more")
CACHE_MORE = os.path.join(common.CACHE, "more")  # raw downloads, not in git

NEW_MODELS = {
    "dmi": "dmi_harmonie_arome_europe",
    "aifs": "ecmwf_aifs025_single",
    "ecmwf9": "ecmwf_ifs",
    "aigfs": "ncep_aigfs025",  # shown only, decides nothing
}
DECIDING = ["dmi", "aifs", "ecmwf9"]
CURRENT_MODELS = {m: common.MODELS[m] for m in cc.MODELS}
ALL_MODELS = {**CURRENT_MODELS, **NEW_MODELS}
OFF_GRID = -1
# Open-Meteo fills between these models' six-hour steps with a cubic curve (checked against its API, 2027-01-01).
# The hourly models, and ECMWF 0.25 degrees as the frozen "Now" defines it, stay linear.
HERMITE_MODELS = ("aifs", "aigfs")

# ---------------------------------------------------------------- DMI: Lambert conformal conic on a sphere

DMI_R = 6371229.0
DMI_PHI, DMI_LON0 = 55.5, -8.0  # both standard parallels and the origin latitude; 352 E
DMI_FIRST = (39.671, -25.421997)  # row 0 (southern), column 0
DMI_D, DMI_NX, DMI_NY = 2000.0, 1906, 1606

_N = math.sin(math.radians(DMI_PHI))
_F = math.cos(math.radians(DMI_PHI)) * math.tan(math.pi / 4 + math.radians(DMI_PHI) / 2) ** _N / _N


def _rho(lat: float) -> float:
    return DMI_R * _F / math.tan(math.pi / 4 + math.radians(lat) / 2) ** _N


def dmi_forward(lat: float, lon: float):
    theta = _N * math.radians((lon - DMI_LON0 + 180.0) % 360.0 - 180.0)
    return _rho(lat) * math.sin(theta), _rho(DMI_PHI) - _rho(lat) * math.cos(theta)


def dmi_inverse(x: float, y: float):
    south = _rho(DMI_PHI) - y
    rho = math.hypot(x, south)
    lat = 2 * math.atan((DMI_R * _F / rho) ** (1 / _N)) - math.pi / 2
    return math.degrees(lat), DMI_LON0 + math.degrees(math.atan2(x, south) / _N)


DMI_X0, DMI_Y0 = dmi_forward(*DMI_FIRST)


def dmi_nearest(lat: float, lon: float):
    """(row, column) of the nearest cell in projected metres (Open-Meteo's ProjectionGrid), or None."""
    x, y = dmi_forward(lat, lon)
    j, i = math.floor((y - DMI_Y0) / DMI_D + 0.5), math.floor((x - DMI_X0) / DMI_D + 0.5)
    return (j, i) if 0 <= j < DMI_NY and 0 <= i < DMI_NX else None


# ---------------------------------------------------------------- ECMWF 9 km: reduced Gaussian O1280
# Open-Meteo's GaussianGrid.swift: line 0 is the northern one, 20 + 4*line points a line to the equator
# (mirrored south of it), each line starting at 0 E and running eastwards.

O_LINES = 1280
O_COUNT = 4 * O_LINES * (O_LINES + 9)
O_DY = 180.0 / (2 * O_LINES + 0.5)


def o_line_points(line: int) -> int:
    return 20 + 4 * line if line < O_LINES else 20 + 4 * (2 * O_LINES - line - 1)


def o_line_start(line: int) -> int:
    if line < O_LINES:
        return 2 * line * line + 18 * line
    rest = 2 * O_LINES - line
    return O_COUNT - (2 * rest * rest + 18 * rest)


def o_latitude(line: int) -> float:
    return (O_LINES - line - 1) * O_DY + O_DY / 2


def o_position(index: int):
    """(line, column) of a flat index."""
    if index < O_COUNT // 2:
        line = int((math.sqrt(2 * index + 81) - 9) / 2)
    else:
        line = 2 * O_LINES - 1 - int((math.sqrt(2 * (O_COUNT - index - 1) + 81) - 9) / 2)
    return line, index - o_line_start(line)


def o_coordinates(index: int):
    line, column = o_position(index)
    lon = column * 360.0 / o_line_points(line)
    return o_latitude(line), lon - 360 if lon >= 180 else lon


def _round_away(value: float) -> int:
    return int(math.copysign(math.floor(abs(value) + 0.5), value))


def o_nearest(lat: float, lon: float) -> int:
    """Flat index, by Open-Meteo's findPointXY: the better of the two lines around ``lat``.

    Its distance is in plain degrees (longitude not scaled by the cosine of the latitude).
    """
    upper = max(0, min(2 * O_LINES - 2, int(O_LINES - 1 - (lat - O_DY / 2) / O_DY)))
    best = None
    for line in (upper, upper + 1):
        n = o_line_points(line)
        dx = 360.0 / n
        x = _round_away(lon / dx)
        distance = (o_latitude(line) - lat) ** 2 + (x * dx - lon) ** 2
        if best is None or distance <= best[0]:  # ties go to the second line, as in the source
            best = (distance, o_line_start(line) + (x + n) % n)
    return best[1]


# ---------------------------------------------------------------- one flat cell number per model

SHAPES = {  # (rows, columns) of each .om file; ICON and ECMWF 9 km are one row
    "ukmo": (grids.UKMO_NY, grids.UKMO_NX),
    "arpege": grids.REGULAR["arpege"][4:],
    "ecmwf": grids.REGULAR["ecmwf"][4:],
    "aifs": grids.REGULAR["ecmwf"][4:],
    "aigfs": grids.REGULAR["ecmwf"][4:],
    "dmi": (DMI_NY, DMI_NX),
    "ecmwf9": (1, O_COUNT),
}


def flat_cell(model: str, lat: float, lon: float) -> int:
    """Flat cell number of the nearest point, or OFF_GRID. ICON needs its coordinate file (see more_extract)."""
    if model == "ecmwf9":
        return o_nearest(lat, lon)
    if model == "dmi":
        cell = dmi_nearest(lat, lon)
    elif model == "ukmo":
        cell = grids.ukmo_nearest(lat, lon)
    else:
        try:
            cell = grids.regular_nearest("ecmwf" if model in ("aifs", "aigfs") else model, lat, lon)
        except ValueError:
            cell = None
    ny, nx = SHAPES[model]
    if cell is None or not (0 <= cell[0] < ny and 0 <= cell[1] < nx):
        return OFF_GRID
    return cell[0] * nx + cell[1]


def segments(indexes, gap: int):
    """[(first, end)] slices covering the sorted indexes, merging gaps under ``gap``."""
    out = []
    for i in indexes:
        if out and i - out[-1][1] < gap:
            out[-1][1] = i + 1
        else:
            out.append([i, i + 1])
    return [tuple(s) for s in out]


# ---------------------------------------------------------------- values


def hermite_at(times, values, hour):
    """Value at ``hour`` on a Catmull-Rom curve through the stored steps, held within 0 to 100.

    With B the last step at or before ``hour`` and C the next, A is the step before B (B if none) and E the
    step after C (C if none). On a step the value is B. Any value used that is missing (NaN) makes it None.
    """
    if not times or hour < times[0] or hour > times[-1]:
        return None
    k = max(i for i, t in enumerate(times) if t <= hour)
    b = float(values[k])
    if times[k] == hour:
        return None if math.isnan(b) else b
    a = float(values[k - 1]) if k else b
    c = float(values[k + 1])
    e = float(values[k + 2]) if k + 2 < len(times) else c
    if any(math.isnan(x) for x in (a, b, c, e)):
        return None
    f = (hour - times[k]) / (times[k + 1] - times[k])
    cubic = -a / 2 + 1.5 * b - 1.5 * c + e / 2
    square = a - 2.5 * b + 2 * c - e / 2
    slope = -a / 2 + c / 2
    return min(100.0, max(0.0, ((cubic * f + square) * f + slope) * f + b))


def value_at(model, times, values, hour):
    """One model's value at ``hour``, filled between steps as that model is."""
    return (hermite_at if model in HERMITE_MODELS else common.value_at)(times, values, hour)


def point_values(model, times, stored, cells, wanted, hour):
    """Whole percents at the wanted cells and hour, or None where any is missing (off grid or NaN).

    ``stored`` is [cell, time] for the sorted ``cells``.
    """
    out = []
    for cell in wanted:
        if cell == OFF_GRID:
            return None
        k = int(np.searchsorted(cells, cell))
        if k >= len(cells) or cells[k] != cell:
            raise KeyError(f"cell {cell} not fetched")
        out.append(value_at(model, times, stored[k], hour))
    if any(x is None or np.isnan(x) for x in out):
        return None
    return [int(x) for x in cc.round_half_up(out)]
