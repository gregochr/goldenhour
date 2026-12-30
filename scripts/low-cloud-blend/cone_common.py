"""Part A of low-cloud-blend-at-our-places-plan.md: production's geometry at made-up viewpoints (no network)."""
from __future__ import annotations

import importlib.util
import math
import os
from datetime import date, datetime, timedelta, timezone

import numpy as np

import common

DATA_CONE = os.path.join(common.HERE, "data-cone")
CACHE_CONE = os.path.join(common.CACHE, "cone")  # raw downloads, not in git
MODELS = ["ukmo", "icon", "arpege", "ecmwf"]
POINTS = ["c1", "c2", "c3", "far"]
FIRST_DAY, LAST_DAY = common.FIRST_DAY, date(2026, 12, 27)
EVENTS = ["sunrise", "sunset"]


def _load_geometry():
    path = os.path.join(common.HERE, os.pardir, "far-cloud-p1", "geometry.py")
    spec = importlib.util.spec_from_file_location("far_cloud_geometry", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


geometry = _load_geometry()


# ---------------------------------------------------------------- solar-utils 2.1.0, ported exactly


def _solar(day: date):
    """(declination degrees, equation of time minutes) at 0 h UT of ``day``, as SolarCalculator does."""
    y, m, d = day.year, day.month, day.day
    if m <= 2:
        y, m = y - 1, m + 12
    a = y // 100
    jd = math.floor(365.25 * (y + 4716)) + math.floor(30.6001 * (m + 1)) + d + (2 - a + a // 4) - 1524.5
    t = (jd - 2451545.0) / 36525.0
    l0 = math.fmod(280.46646 + t * (36000.76983 + t * 3.032e-4), 360.0)
    anomaly = 357.52911 + t * (35999.05029 - 1.537e-4 * t)
    mr = math.radians(anomaly)
    centre = (math.sin(mr) * (1.914602 - t * (0.004817 + 1.4e-5 * t))
              + math.sin(2.0 * mr) * (0.019993 - 1.01e-4 * t) + math.sin(3.0 * mr) * 2.89e-4)
    omega = 125.04 - 1934.136 * t
    app_long = l0 + centre - 0.00569 - 0.00478 * math.sin(math.radians(omega))
    mean_obl = 23.0 + (26.0 + (21.448 - t * (46.815 + t * (5.9e-4 - t * 0.001813))) / 60.0) / 60.0
    obl = mean_obl + 0.00256 * math.cos(math.radians(omega))
    decl = math.degrees(math.asin(math.sin(math.radians(obl)) * math.sin(math.radians(app_long))))
    var_y = math.pow(math.tan(math.radians(obl / 2.0)), 2.0)
    e = 0.016708634 - t * (4.2037e-5 + 1.267e-7 * t)
    l0r, mr = math.radians(l0), math.radians(anomaly)
    eqt = 4.0 * math.degrees(var_y * math.sin(2.0 * l0r) - 2.0 * e * math.sin(mr)
                             + 4.0 * e * var_y * math.sin(mr) * math.cos(2.0 * l0r)
                             - 0.5 * var_y * var_y * math.sin(4.0 * l0r)
                             - 1.25 * e * e * math.sin(2.0 * mr))
    return decl, eqt


def event_time(day: date, event: str, lat: float, lon: float) -> datetime:
    """SolarCalculator.sunrise/sunset (zenith 90.833), rounded to the second."""
    decl, eqt = _solar(day)
    p, d, z = math.radians(lat), math.radians(decl), math.radians(90.833)
    angle = math.degrees(math.acos((math.cos(z) - math.sin(p) * math.sin(d)) / (math.cos(p) * math.cos(d))))
    sign = -1.0 if event == "sunrise" else 1.0
    minutes = 720.0 - 4.0 * lon - eqt + sign * angle * 4.0
    midnight = datetime(day.year, day.month, day.day, tzinfo=timezone.utc)
    return midnight + timedelta(seconds=geometry.java_round(minutes * 60.0))


def azimuth_exact(day: date, event: str, lat: float) -> float:
    """SolarCalculator.calculateAzimuth before its final Math.round (depends on latitude and date only)."""
    decl = math.radians(_solar(day)[0])
    p, h = math.radians(lat), math.radians(-0.8329999999999984)
    cos_az = (math.sin(decl) - math.sin(p) * math.sin(h)) / (math.cos(p) * math.cos(h))
    az = math.degrees(math.acos(max(-1.0, min(1.0, cos_az))))
    return az if event == "sunrise" else 360.0 - az


def azimuth(day: date, event: str, lat: float) -> int:
    return geometry.java_round(azimuth_exact(day, event, lat))


# ---------------------------------------------------------------- viewpoints


def distance_km(a, b) -> float:
    p, q = math.radians(a[0]), math.radians(b[0])
    h = (math.sin((q - p) / 2) ** 2
         + math.cos(p) * math.cos(q) * math.sin(math.radians(b[1] - a[1]) / 2) ** 2)
    return 2 * geometry.EARTH_RADIUS_M * math.asin(math.sqrt(h)) / 1000.0


def viewpoint(day: date, event: str, station):
    """The place whose middle horizon point (113 km, unrounded azimuth) is ``station`` (lat, lon)."""
    dist = geometry.DIRECTIONAL_OFFSET_M
    lat, lon = geometry.offset_point(station[0], station[1],
                                     geometry.antisolar_bearing(azimuth_exact(day, event, station[0])), dist)
    for _ in range(30):
        got = geometry.offset_point(lat, lon, azimuth_exact(day, event, lat), dist)
        lat, lon = lat + station[0] - got[0], lon + station[1] - got[1]
    return lat, lon


def sample(day: date, event: str, station):
    """Everything production derives for one station's made-up viewpoint."""
    lat, lon = viewpoint(day, event, station)
    az = azimuth(day, event, lat)
    points = geometry.cone_points(lat, lon, az) + [geometry.far_point(lat, lon, az)]
    when = event_time(day, event, lat, lon)
    return {"vp": (lat, lon), "az": az, "az_exact": azimuth_exact(day, event, lat), "points": points,
            "when": when, "hour": event_hour(when, event), "miss_km": distance_km(points[1], station)}


def event_hour(when: datetime, event: str) -> datetime:
    """Production's slot (TimeSlotUtils): last whole hour at or before a sunset, first at or after a sunrise."""
    floor = when.replace(minute=0, second=0, microsecond=0)
    if event == "sunset" or floor == when:
        return floor
    return floor + timedelta(hours=1)


# ---------------------------------------------------------------- numbers


def round_half_up(value):
    """Whole percent; the small offset undoes float error from the three-hourly interpolation."""
    return np.floor(np.asarray(value, float) + 0.5 + 1e-6).astype(int)


def cone_of(c1, c2, c3):
    """Production's cone: integer mean, rounded down."""
    return (np.asarray(c1) + np.asarray(c2) + np.asarray(c3)) // 3


def blend_point(values):
    """Equal mean of the four models' whole percents, rounded half up. ``values``: array (..., 4)."""
    return (np.asarray(values).sum(axis=-1) + 2) // 4


def stations():
    return common.read_stations(os.path.join(common.DATA, "stations.csv"))
