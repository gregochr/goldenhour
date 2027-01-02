"""A model's value at an hour its steps do not hold, as Open-Meteo serves low cloud (no network).

Source: github.com/open-meteo/open-meteo at commit cb8253f6b00bbf22edcbca460421ab85a434cae3, under Sources/App.

- 10 km Met Office: hermite held to 0..100 (UKMO/UkmoVariable.swift:111-121), filled run by run into the hourly
  database when downloaded (Helper/Writer/GenericVariableHandle.swift:450, Helper/InterpolationInplace.swift:174-238,
  with its own end-of-series rule: no later step means D = C and the last spacing is kept).
- ECMWF 0.25: its database is three-hourly (Ecmwf/EcmwfDomain.swift dtSeconds) and the hourly value is made when
  asked for (Helper/Reader/GenericReader.swift:265-269, Helper/Interpolation.swift:168-187: hermite held to 0..100,
  Ecmwf/EcmwfVariable.swift:846-849).
- ICON-EU: low cloud is filled **linearly**, not by the curve (Icon/IconVariable.swift:343-350).
- ARPEGE Europe and the 2 km model are hourly throughout the hours used here.
"""
from __future__ import annotations

from datetime import datetime, timedelta

import numpy as np

import common

HOUR = timedelta(hours=1)


def hermite(a: float, b: float, c: float, d: float, fraction: float) -> float:
    """Open-Meteo's cubic between B and C, held between 0 and 100 (Helper/BiasCorrection.swift:573-581)."""
    p = -a / 2 + 3 * b / 2 - 3 * c / 2 + d / 2
    q = a - 5 * b / 2 + 2 * c - d / 2
    r = -a / 2 + c / 2
    value = b if fraction == 0 else p * fraction ** 3 + q * fraction ** 2 + r * fraction + b
    return min(100.0, max(0.0, value))


def filled_hourly(offsets, values):
    """interpolateInplaceHermite over an hourly series from offset 0: NaN where there is no step."""
    series = np.full(offsets[-1] + 1, np.nan)
    series[list(offsets)] = values
    steps = [int(k) for k in np.flatnonzero(~np.isnan(series))]
    width, t = 0, 0
    for n, pos_c in enumerate(steps):
        if pos_c > t:  # a gap from t up to the step C
            c = series[pos_c]
            if n + 1 < len(steps):
                pos_d = steps[n + 1]
                d, width = series[pos_d], pos_d - pos_c
            else:
                d = c  # no later step: C again, and the last spacing is kept
            pos_b = max(pos_c - width, 0)
            pos_a = pos_b - width if pos_b - width >= 0 else pos_b
            a, b = series[pos_a], series[pos_b]
            for k in range(t, pos_c):
                series[k] = hermite(a, b, c, d, (k - pos_b) / (pos_c - pos_b))
        t = pos_c + 1
    return series


THREE_HOURS = timedelta(hours=3)


def database_hermite(times, values, hour: datetime):
    """ECMWF: a three-hourly database read at ``hour`` (interpolateHermite and its missing-D rule).

    Where the run's own steps are six hours (beyond 144 h) the download has already filled the database's missing
    three-hourly slots with the same cubic (filled_hourly, counted here in slots instead of hours).
    """
    offsets = [int((t - times[0]) // THREE_HOURS) for t in times]
    values = filled_hourly(offsets, [float(v) for v in values])
    step = THREE_HOURS
    i = int((hour - times[0]) // step)
    fraction = ((hour - times[0]) - i * step) / step
    b = float(values[i])
    if fraction == 0:
        return b
    if i + 1 >= len(values) or np.isnan(values[i + 1]):
        return None
    c = float(values[i + 1])
    a = b if i - 1 < 0 or np.isnan(values[i - 1]) else float(values[i - 1])
    if i + 2 >= len(values):
        d = c
    else:
        d = b if np.isnan(values[i + 2]) else float(values[i + 2])  # the source's own choice of B here
    return hermite(a, b, c, d, fraction)


def value_at(model: str, times, values, hour: datetime):
    """The value Open-Meteo would serve from this run at ``hour``; None outside it."""
    if not times or hour < times[0] or hour > times[-1]:
        return None
    if model in ("icon", "arpege", "ukmo"):
        return common.value_at(times, values, hour)
    if hour in times:
        return float(values[times.index(hour)])
    if model == "ecmwf":
        return database_hermite(times, values, hour)
    offsets = [int((t - times[0]) // HOUR) for t in times]
    got = filled_hourly(offsets, [float(v) for v in values])[int((hour - times[0]) // HOUR)]
    return None if np.isnan(got) else float(got)


def thinned(times, values, hour: datetime):
    """G1 from the run's steps at UTC multiples of three only, filled by the 10 km model's own curve."""
    keep = [i for i, t in enumerate(times) if t.hour % 3 == 0]
    return value_at("glob", [times[i] for i in keep], [values[i] for i in keep], hour)
