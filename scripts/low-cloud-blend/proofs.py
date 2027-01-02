"""Grid orientation proofs (model against model and against the Met Office's own file; no observations).

UKMO: Open-Meteo values against the Met Office netCDF at the same run and time, with flipped controls.
Other grids: correlation with UKMO across stations and hours, correct indexing against wrong ones.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
from types import SimpleNamespace

import numpy as np

import common
import extract
import grids
import omio
import s3

PROOF_DAYS = ["20261015", "20261029", "20261110", "20261123", "20261205", "20261219"]


def variants(model, stations, a):
    """{variant name: per-station index} for one model."""
    if model == "icon":
        lats, lons = omio.native_coordinates(omio.filesystem(), a.cache)
        good = [(0, grids.native_nearest(lats, lons, s["lat"], s["lon"])) for s in stations]
        return {"correct": good, "index_reversed": [(0, len(lats) - 1 - i) for _, i in good]}
    ny, nx = grids.REGULAR[model][4:]
    good = [grids.regular_nearest(model, s["lat"], s["lon"]) for s in stations]
    out = {"correct": good, "north_south_flipped": [(ny - 1 - j, i) for j, i in good],
           "east_west_flipped": [(j, nx - 1 - i) for j, i in good]}
    if model in ("gfs", "ecmwf"):
        out["lon_origin_0"] = [(j, (i + nx // 2) % nx) for j, i in good]
    return out


def correlations(a, stations):
    selector = extract.Selector(a.cache)
    out = {}
    for model in ("icon", "arpege", "gfs", "ecmwf"):
        index = variants(model, stations, a)
        pairs = {name: [[], []] for name in index}
        for day in PROOF_DAYS:
            run = day + "06"
            ref = selector.data("ukmo", run)
            if ref is None or run not in selector.index[model]:
                continue
            local = os.path.join(a.cache, f"proof_{model}_{run}.om")
            s3.download("openmeteo", selector.index[model][run]["key"], local)
            reader = omio.open_local(local)
            times = omio.times_of(reader)
            values = {name: omio.read_run(reader, model, idx)[0] for name, idx in index.items()}
            os.remove(local)
            for hours in (6, 12, 18, 24):
                when = extract.from_stamp(run) + extract.timedelta(hours=hours)
                if when not in ref["times"] or when < times[0]:
                    continue
                truth = ref["point"][:, ref["times"].index(when)]
                for name, v in values.items():
                    other = np.array([common.value_at(times, v[k], when) for k in range(len(stations))])
                    pairs[name][0].extend(truth)
                    pairs[name][1].extend(other)
        out[model] = {}
        for name, (x, y) in pairs.items():
            x, y = np.array(x, float), np.array(y, float)
            ok = ~np.isnan(x) & ~np.isnan(y)
            out[model][name] = {"r": round(float(np.corrcoef(x[ok], y[ok])[0, 1]), 3), "n": int(ok.sum())}
        print(model, out[model], flush=True)
    return out


def ukmo_proof(a):
    """Open-Meteo point values against the Met Office file at the same index, and at flipped indices."""
    selector = extract.Selector(a.cache)
    pairs = {"point": [], "flipped_ns": [], "flipped_ew": []}
    folder = os.path.join(a.cache, "bucket")
    for name in sorted(os.listdir(folder)):
        if not name.endswith(".npz"):
            continue
        run, valid = name[:-4].split("_")
        data = selector.data("ukmo", run) if run in selector.index["ukmo"] else None
        if data is None or extract.from_stamp(valid) not in data["times"]:
            continue
        column = data["point"][:, data["times"].index(extract.from_stamp(valid))]
        with np.load(os.path.join(folder, name)) as z:
            for key in pairs:
                pairs[key].append(np.stack([column, z[key]]))
    out = {}
    for key, value in pairs.items():
        both = np.concatenate(value, axis=1)
        both = both[:, ~np.isnan(both).any(axis=0)]
        label = "same_index" if key == "point" else key
        out[label] = {"n": int(both.shape[1]), "mean_abs_diff": round(float(np.abs(both[0] - both[1]).mean()), 3),
                      "r": round(float(np.corrcoef(both)[0, 1]), 3)}
    return out


def ellipsoid_laea(lat, lon):
    """LAEA on WGS84, as the Met Office netCDF's own grid mapping states (Snyder's formulae)."""
    axis, flat = 6378137.0, 1 / 298.257223563
    e2 = flat * (2 - flat)
    e = math.sqrt(e2)

    def q(phi):
        s = math.sin(phi)
        return (1 - e2) * (s / (1 - e2 * s * s) - math.log((1 - e * s) / (1 + e * s)) / (2 * e))

    p, p0, dl = math.radians(lat), math.radians(grids.LAT0), math.radians(lon - grids.LON0)
    qp = q(math.pi / 2)
    b, b0 = math.asin(q(p) / qp), math.asin(q(p0) / qp)
    rq = axis * math.sqrt(qp / 2)
    d = axis * (math.cos(p0) / math.sqrt(1 - e2 * math.sin(p0) ** 2)) / (rq * math.cos(b0))
    k = rq * math.sqrt(2 / (1 + math.sin(b0) * math.sin(b) + math.cos(b0) * math.cos(b) * math.cos(dl)))
    return (k * d * math.cos(b) * math.sin(dl),
            (k / d) * (math.cos(b0) * math.sin(b) - math.sin(b0) * math.cos(b) * math.cos(dl)))


def sphere_against_ellipsoid(stations):
    shifts = [math.dist(grids.laea(s["lat"], s["lon"]), ellipsoid_laea(s["lat"], s["lon"])) for s in stations]
    return {"median_m": round(float(np.median(shifts))), "max_m": round(max(shifts))}


def main(argv=None):
    argparse.ArgumentParser(description=__doc__).parse_args(argv)
    a = SimpleNamespace(cache=common.CACHE, data_dir=common.DATA)
    stations = extract.stations_of(a.data_dir)
    included = [s for s in stations if s["included"] == "1"]
    result = {"ukmo_vs_metoffice": ukmo_proof(a),
              "correlation_with_ukmo": correlations(a, stations),
              "sphere_vs_wgs84_station_shift": sphere_against_ellipsoid(included)}
    with open(os.path.join(a.data_dir, "grid_proofs.json"), "w") as fh:
        json.dump(result, fh, indent=1, sort_keys=True)
    print(json.dumps(result, sort_keys=True))


if __name__ == "__main__":
    sys.exit(main())
