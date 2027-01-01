"""Open-Meteo's default grid cell (cell_selection=land), ported from its source (no network but for the files).

Source: github.com/open-meteo/open-meteo at commit cb8253f6b00bbf22edcbca460421ab85a434cae3, under Sources/App.

- Controllers/ForecastapiController.swift:270  the default is ``land``.
- Helper/ForecastapiQuery.swift:640            the target elevation is the 90 m Copernicus DEM at the point.
- Dem/DownloadDem.swift:48-101                 how that DEM is indexed.
- Domains/Gridable.swift:223-289               ``findPointTerrainOptimised``: nearest cell if within 100 m of the
  target, else the best of 3x3 by elevation difference plus 30 m per km, sea (<= -999) left out, the nearest
  again if nothing beats it or the best score is over 1500.
- Domains/RegularGrid.swift:66-77, ProjectionGrid.swift:64-75 (and LambertAzimuthalEqualAreaProjection.swift:44-69,
  UKMO/UkmoDomain.swift:49-58) the nearest cell of the 10 km, ARPEGE, ECMWF and 2 km grids.
- Icon/NativeGrid/Runtime/IconNativeGrid.swift:115-175, Integration/Domain.swift:60-100  ICON's native grid: the
  same rule over the ten nearest points within 19.5 km (nearest must be within 13 km).
"""
from __future__ import annotations

import math
import os
from concurrent.futures import ThreadPoolExecutor

import numpy as np

import omio
import s3
import twoday_common as tc

CELL_RULE = "land-v1 (open-meteo cb8253f6)"
F = np.float32
SEA, NO_ELEVATION = -999, 9999


# ---------------------------------------------------------------- the target elevation


def dem_pixels(lat_floor: int) -> int:
    for limit, pixels in ((-85, 120), (-80, 240), (-70, 400), (-60, 600), (-50, 800), (50, 1200), (60, 800),
                          (70, 600), (80, 400), (85, 240)):
        if lat_floor < limit:
            return pixels
    return 120


def dem_index(lat: float, lon: float):
    """(latitude file, row, column), in single precision as the source computes it."""
    la, lo = F(lat), F(lon)
    band = int(math.floor(la))
    return band, int(la * F(1200) + F(90 * 1200)) % 1200, int((lo + F(180)) * F(dem_pixels(band)))


def target_elevations(points, folder: str):
    """The DEM height at every (lat, lon). Latitude files are downloaded whole and removed afterwards."""
    wanted = [dem_index(*p) for p in points]
    out = np.full(len(points), np.nan, dtype=F)
    os.makedirs(folder, exist_ok=True)

    def one(band):
        path = os.path.join(folder, f"lat_{band}.om")
        s3.download("openmeteo", f"data/copernicus_dem90/static/lat_{band}.om", path)
        reader = omio.open_local(path)
        here = [i for i, w in enumerate(wanted) if w[0] == band]
        rows = np.array([wanted[i][1] for i in here])
        cols = np.array([wanted[i][2] for i in here])
        size = 60  # the file's own chunk size
        for r0, c0 in sorted(set(zip(rows // size * size, cols // size * size))):
            block = np.asarray(reader[int(r0):int(r0) + size, int(c0):min(int(c0) + size, reader.shape[1])])
            block = block.reshape(size, -1)
            for k in np.flatnonzero((rows // size * size == r0) & (cols // size * size == c0)):
                out[here[k]] = block[rows[k] - r0, cols[k] - c0]
        os.remove(path)

    with ThreadPoolExecutor(6) as pool:
        list(pool.map(one, sorted({w[0] for w in wanted})))
    return out


def surface(model: str, folder: str):
    """The model's own elevation file (sea is -999), cached."""
    path = os.path.join(folder, f"HSURF_{model}.om")
    if not os.path.exists(path):
        os.makedirs(folder, exist_ok=True)
        s3.download("openmeteo", f"data/{tc.MODEL_NAMES[model]}/static/HSURF.om", path)
    reader = omio.open_local(path)
    return np.asarray(reader[:, :]).reshape(reader.shape)


# ---------------------------------------------------------------- the nearest cell of each grid


class Regular:
    """A latitude/longitude grid."""

    def __init__(self, nx, ny, lat_min, lon_min, dx, dy):
        self.nx, self.ny = nx, ny
        self.lat_min, self.lon_min, self.dx, self.dy = F(lat_min), F(lon_min), F(dx), F(dy)

    def nearest(self, lat, lon):
        """(column, row) or None: half away from zero, edges clamped on a global grid."""
        x = _round((F(lon) - self.lon_min) / self.dx)
        y = _round((F(lat) - self.lat_min) / self.dy)
        if F(self.nx) * self.dx >= 359:
            x = 0 if x == -1 else self.nx - 1 if x in (self.nx, self.nx + 1) else x
        if F(self.ny) * self.dy >= 179:
            y = 0 if y == -1 else self.ny - 1 if y == self.ny else y
        return (x, y) if 0 <= x < self.nx and 0 <= y < self.ny else None

    def coordinates(self, x, y):
        return self.lat_min + F(y) * self.dy, self.lon_min + F(x) * self.dx


class Lambert:
    """The Met Office 2 km grid: Lambert azimuthal equal-area on a sphere."""

    nx, ny = 1042, 970

    def __init__(self):
        self.lon0, self.lat1, self.r = np.radians(F(-2.5)), np.radians(F(54.9)), F(6371229)
        self.origin, self.d = (F(-1158000), F(-1036000)), F(2000)

    def forward(self, lat, lon):
        la, lo, p = np.radians(F(lat)), np.radians(F(lon)), self.lat1
        k = np.sqrt(F(2) / (F(1) + np.sin(p) * np.sin(la) + np.cos(p) * np.cos(la) * np.cos(lo - self.lon0)))
        return (self.r * k * np.cos(la) * np.sin(lo - self.lon0),
                self.r * k * (np.cos(p) * np.sin(la) - np.sin(p) * np.cos(la) * np.cos(lo - self.lon0)))

    def nearest(self, lat, lon):
        x, y = self.forward(lat, lon)
        i, j = _round((x - self.origin[0]) / self.d), _round((y - self.origin[1]) / self.d)
        return (i, j) if 0 <= i < self.nx and 0 <= j < self.ny else None

    def coordinates(self, i, j):
        x = (F(i) * self.d + self.origin[0]) / self.r
        y = (F(j) * self.d + self.origin[1]) / self.r
        p = np.sqrt(x * x + y * y)
        if p == 0:
            return np.degrees(self.lat1), F(-2.5)
        c = F(2) * np.arcsin(F(0.5) * p)
        lat = np.arcsin(np.cos(c) * np.sin(self.lat1) + (y * np.sin(c) * np.cos(self.lat1)) / p)
        lon = self.lon0 + np.arctan(x * np.sin(c) / (p * np.cos(self.lat1) * np.cos(c)
                                                     - y * np.sin(self.lat1) * np.sin(c)))
        return np.degrees(lat), np.degrees(lon)


def _round(value) -> int:
    """C's roundf: half away from zero."""
    return int(math.copysign(math.floor(abs(float(value)) + 0.5), float(value)))


GRIDS = {"ukmo": Lambert(), "glob": Regular(tc.GLOB_NX, tc.GLOB_NY, -90, -180, 360 / 2560, 180 / 1920),
         "arpege": Regular(741, 521, 20, -32, 0.1, 0.1),  # MeteoFrance/MeteoFranceDomain.swift:342
         "ecmwf": Regular(1440, 721, -90, -180, 360 / 1440, 180 / 720)}  # Ecmwf/EcmwfDomain.swift, ifs025


# ---------------------------------------------------------------- the land rule on a rectangular grid


def terrain_cell(grid, field, lat: float, lon: float, target: float):
    """((row, column) Open-Meteo answers from, (row, column) nearest)."""
    centre = grid.nearest(lat, lon)
    if centre is None:
        raise ValueError(f"{lat},{lon} outside the grid")
    x, y = centre
    nearest = (y, x)
    if np.isnan(target):
        return nearest, nearest
    xs = range(max(x - 1, 0), min(x + 2, grid.nx))
    ys = range(max(y - 1, 0), min(y + 2, grid.ny))
    patch = [(i, j, F(field[j, i])) for j in ys for i in xs]
    centre_height = patch[len(patch) // 2][2]
    min_delta = abs(centre_height - F(target))
    if min_delta <= 100:
        return nearest, nearest
    best, best_height = None, F(np.nan)
    for i, j, height in patch:
        if np.isnan(height) or height <= SEA:
            continue
        cell_lat, cell_lon = grid.coordinates(i, j)
        distance = np.sqrt((F(cell_lat) - F(lat)) ** 2 + (F(cell_lon) - F(lon)) ** 2) * F(111)
        delta = (F(0) if height >= NO_ELEVATION else abs(height - F(target))) + distance * F(30)
        if delta < min_delta and distance < 50:
            min_delta, best, best_height = delta, (j, i), height
    if best is None or np.isnan(best_height) or min_delta > 1500:
        return nearest, nearest
    return best, nearest


# ---------------------------------------------------------------- ICON's unstructured grid

EARTH_M = 6371229.0
ICON_MAX_M = 13000.0
ICON_BOX = (45.0, 66.0, -20.0, 12.0)


def _chord2(metres):
    return F((2 * math.sin(metres / EARTH_M * 0.5)) ** 2)


def _unit(lat, lon):
    p, q = np.radians(np.asarray(lat, F)), np.radians(np.asarray(lon, F))
    return np.stack([np.cos(p) * np.cos(q), np.cos(p) * np.sin(q), np.sin(p)], axis=-1).astype(F)


class Icon:
    def __init__(self, lats, lons, heights):
        keep = np.flatnonzero((lats > ICON_BOX[0]) & (lats < ICON_BOX[1]) & (lons > ICON_BOX[2])
                              & (lons < ICON_BOX[3]))
        self.ids, self.xyz = keep, _unit(lats[keep], lons[keep])
        self.heights = np.asarray(heights).ravel()

    def cell(self, lat: float, lon: float, target: float):
        """(point Open-Meteo answers from, nearest point)."""
        d2 = ((self.xyz - _unit(lat, lon)) ** 2).sum(axis=1)
        near = np.flatnonzero(d2 <= _chord2(ICON_MAX_M * 1.5))
        order = near[np.lexsort((self.ids[near], d2[near]))][:10]
        if not len(order) or d2[order[0]] > _chord2(ICON_MAX_M):
            raise ValueError(f"{lat},{lon} outside ICON")
        nearest = int(self.ids[order[0]])
        height = F(self.heights[nearest])
        if np.isnan(target) or (np.isfinite(height) and height > SEA and abs(height - F(target)) <= 100):
            return nearest, nearest
        best, score = None, None
        for k in order:
            point = int(self.ids[k])
            h = F(self.heights[point])
            if not np.isfinite(h) or h <= SEA:
                continue
            km = np.sqrt(max(F(0), d2[k])) * F(EARTH_M / 1000)
            value = (F(0) if h >= NO_ELEVATION else abs(h - F(target))) + km * F(30)
            if score is None or value < score or (value == score and point < best):
                best, score = point, value
        if best is None or score > 1500:
            return nearest, nearest
        return best, nearest


def icon_grid(window):
    lats, lons = omio.native_coordinates(omio.filesystem(), window.cache)
    return Icon(np.asarray(lats), np.asarray(lons), surface("icon", window.raw("static")))


def choose(model: str, window, points, targets, grid=None, field=None):
    """[(chosen, nearest)] for every point; ICON cells are (0, point) as its files are laid out."""
    if model == "icon":
        grid = grid or icon_grid(window)
        return [tuple((0, c) for c in grid.cell(la, lo, t)) for (la, lo), t in zip(points, targets)]
    grid = grid or GRIDS[model]
    field = surface(model, window.raw("static")) if field is None else field
    return [terrain_cell(grid, field, la, lo, t) for (la, lo), t in zip(points, targets)]
