"""Nearest grid cell for each model, and the Met Office cells within 10 km.

Each grid is checked against another source by proofs.py; do not change one without re-running it.
"""
from __future__ import annotations

import math

import numpy as np

# ukmo_uk_deterministic_2km: Lambert azimuthal equal-area on a sphere. Row 0 is the southern edge.
# The x0/y0 below are the projection of the crs_wkt BBOX south-west corner (to 0.3 m).
R = 6371229.0
LAT0, LON0 = 54.9, -2.5
UKMO_X0, UKMO_Y0, UKMO_D, UKMO_NX, UKMO_NY = -1158000.0, -1036000.0, 2000.0, 1042, 970
RADIUS_M = 10000.0

# Regular latitude/longitude grids: (lat0, lon0, dlat, dlon, ny, nx), row 0 southern.
REGULAR = {
    "arpege": (20.0, -32.0, 0.1, 0.1, 521, 741),
    "gfs": (-0.11714935 * 1535 / 2, -180.0, 0.11714935, 360.0 / 3072, 1536, 3072),
    "ecmwf": (-90.0, -180.0, 0.25, 0.25, 721, 1440),
}


def laea(lat: float, lon: float):
    p, l = math.radians(lat), math.radians(lon - LON0)
    p0 = math.radians(LAT0)
    k = math.sqrt(2 / (1 + math.sin(p0) * math.sin(p) + math.cos(p0) * math.cos(p) * math.cos(l)))
    return (R * k * math.cos(p) * math.sin(l),
            R * k * (math.cos(p0) * math.sin(p) - math.sin(p0) * math.cos(p) * math.cos(l)))


def ukmo_nearest(lat: float, lon: float):
    """(row, column) of the nearest cell."""
    x, y = laea(lat, lon)
    return round((y - UKMO_Y0) / UKMO_D), round((x - UKMO_X0) / UKMO_D)


def ukmo_box(lat: float, lon: float):
    """(row slice, column slice, boolean mask) of the cells whose centre is within 10 km."""
    x, y = laea(lat, lon)
    j, i = ukmo_nearest(lat, lon)
    half = int(RADIUS_M // UKMO_D) + 1
    j0, j1 = max(j - half, 0), min(j + half + 1, UKMO_NY)
    i0, i1 = max(i - half, 0), min(i + half + 1, UKMO_NX)
    yy = UKMO_Y0 + UKMO_D * np.arange(j0, j1)
    xx = UKMO_X0 + UKMO_D * np.arange(i0, i1)
    mask = (xx[None, :] - x) ** 2 + (yy[:, None] - y) ** 2 <= RADIUS_M ** 2
    return slice(j0, j1), slice(i0, i1), mask


def regular_nearest(model: str, lat: float, lon: float):
    lat0, lon0, dlat, dlon, ny, nx = REGULAR[model]
    j = round((lat - lat0) / dlat)
    i = round((lon - lon0) / dlon) % nx if model in ("gfs", "ecmwf") else round((lon - lon0) / dlon)
    if not (0 <= j < ny and 0 <= i < nx):
        raise ValueError(f"{model}: {lat},{lon} outside the grid")
    return j, i


def native_nearest(lats, lons, lat: float, lon: float) -> int:
    """Index of the nearest point of an unstructured grid (great-circle)."""
    p, q = np.radians(lats), math.radians(lat)
    dl = np.radians(lons) - math.radians(lon)
    cos_d = np.sin(p) * math.sin(q) + np.cos(p) * math.cos(q) * np.cos(dl)
    return int(np.argmax(cos_d))
