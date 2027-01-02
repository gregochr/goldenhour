"""Proofs for the new grids (model against model, smooth variables; no observation is read).

ECMWF 9 km, AIFS and AIGFS against ECMWF 0.25 degrees; DMI against the Met Office 2 km grid; each chosen cell
against deliberately wrong ones. Then the nearest-cell formulae against a search of every cell, and table
values against fresh reads from the bucket. Run by ``more_extract.py proofs``.
"""
from __future__ import annotations

import math
import os
import random
import urllib.error

import numpy as np
from omfiles import OmFileReader

import common
import cone_common as cc
import cone_extract
import extract
import grids
import more_common as mc
import more_extract as me
import omio
import s3

PROOF_DAYS = ["20261015", "20261105", "20261126", "20261217"]
LEADS = [6, 12, 18, 24]
VARIABLES = ["temperature_2m", "pressure_msl"]
LATTICE = [(50.0 + 0.5 * a, -10.0 + 0.5 * b) for a in range(19) for b in range(24)]  # nodes of the 0.25 grid


def series(fs, model, name, run, variable, cells):
    """(times, [cell, time]) of one variable of one run at sorted flat cells, or None if the file is gone."""
    day = extract.from_stamp(run)
    key = f"data_run/{name}/{day:%Y/%m/%d/%H}00Z/{variable}.om"
    local = None
    try:
        if model == "ecmwf9":
            reader = OmFileReader.from_fsspec(me.BlockCache(fs), "openmeteo/" + key)
        else:
            local = me.cache("tmp", f"proof_{model}_{run}_{variable}.om")
            s3.download("openmeteo", key, local)
            reader = omio.open_local(local)
        values = me.read_cells(reader, model, cells)
        if variable == "pressure_msl" and np.nanmedian(values) > 20000:  # ECMWF 9 km stores pascals
            values = values / 100.0
        return omio.times_of(reader), values
    finally:
        if local and os.path.exists(local):
            os.remove(local)


def shifted(model, cells, down=0, right=0):
    ny, nx = mc.SHAPES[model]
    rows, cols = np.divmod(np.asarray(cells), nx)
    return np.clip(rows + down, 0, ny - 1) * nx + (cols + right) % nx


def o_shift(index, lines=0, points=0):
    """The cell ``lines`` further south and ``points`` further east, keeping the longitude."""
    line, column = mc.o_position(index)
    other = line + lines
    x = round(column / mc.o_line_points(line) * mc.o_line_points(other)) + points
    return mc.o_line_start(other) + x % mc.o_line_points(other)


def variants(model):
    """{name: flat cell for every lattice point}."""
    good = [mc.flat_cell(model, *p) for p in LATTICE]
    out = {"chosen": good}
    if model == "ecmwf9":
        for name, kw in [("1_line_south", {"lines": 1}), ("1_line_north", {"lines": -1}), ("1_east", {"points": 1}),
                         ("1_west", {"points": -1}), ("5_lines_south", {"lines": 5}), ("5_east", {"points": 5})]:
            out[name] = [o_shift(c, **kw) for c in good]
        out["south_first"] = [mc.o_line_start(2 * mc.O_LINES - 1 - mc.o_position(c)[0]) + mc.o_position(c)[1]
                              for c in good]
        out["starts_at_180"] = [mc.o_nearest(lat, lon + 180) for lat, lon in LATTICE]
        return out
    ny, nx = mc.SHAPES[model]
    step = 3 if model == "dmi" else 1
    for name, down, right in [("north_shift", step, 0), ("south_shift", -step, 0), ("east_shift", 0, step),
                              ("west_shift", 0, -step)]:
        out[f"{step}_cells_{name}"] = [int(c) for c in shifted(model, good, down, right)]
    rows, cols = np.divmod(np.asarray(good), nx)
    out["rows_flipped"] = [int(c) for c in (ny - 1 - rows) * nx + cols]
    out["columns_flipped"] = [int(c) for c in rows * nx + (nx - 1 - cols)]
    if model == "dmi":
        out["30_cells_east"] = [int(c) for c in shifted(model, good, 0, 30)]
    return out


def against(fs, model, reference):
    """Mean absolute difference and correlation with ``reference`` for the chosen cells and each wrong one."""
    wrong = variants(model)
    cells = np.unique(np.concatenate([np.array(v) for v in wrong.values()]))
    ref_cells = np.array([mc.flat_cell(reference, *p) for p in LATTICE])
    ref_unique = np.unique(ref_cells)
    out = {}
    for variable in VARIABLES:
        pairs = {name: [[], []] for name in wrong}
        used = []
        for day in PROOF_DAYS:
            run = day + "00"
            try:
                times, values = series(fs, model, mc.ALL_MODELS[model], run, variable, cells)
                ref_times, ref_values = series(fs, reference, mc.ALL_MODELS[reference], run, variable, ref_unique)
            except (OSError, ValueError, urllib.error.HTTPError) as err:
                print("skipped", model, run, variable, type(err).__name__, flush=True)
                continue
            used.append(run)
            for lead in LEADS:
                when = extract.from_stamp(run) + extract.timedelta(hours=lead)
                if when not in times or when not in ref_times:
                    continue
                truth = ref_values[np.searchsorted(ref_unique, ref_cells), ref_times.index(when)]
                column = values[:, times.index(when)]
                for name, wanted in wrong.items():
                    pairs[name][0].append(truth)
                    pairs[name][1].append(column[np.searchsorted(cells, wanted)])
        result = {}
        for name, (x, y) in pairs.items():
            x, y = np.concatenate(x), np.concatenate(y)
            ok = ~np.isnan(x) & ~np.isnan(y)
            result[name] = {"n": int(ok.sum()), "mean_abs_diff": round(float(np.abs(x[ok] - y[ok]).mean()), 3),
                            "r": round(float(np.corrcoef(x[ok], y[ok])[0, 1]), 4)}
        out[variable] = {"runs": used, "cells": result}
        print(model, "vs", reference, variable, {k: v["mean_abs_diff"] for k, v in result.items()}, flush=True)
    return out


# ---------------------------------------------------------------- search every cell


def great_circle_argmin(lats, lons, lat, lon):
    q = math.radians(lat)
    h = np.sin((lats - q) / 2) ** 2 + np.cos(lats) * math.cos(q) * np.sin((lons - math.radians(lon)) / 2) ** 2
    return int(np.argmin(h))


def all_coordinates(model):
    """(latitudes, longitudes) in radians of every cell, in file order."""
    if model == "ecmwf9":
        lats, lons = [], []
        for line in range(2 * mc.O_LINES):
            n = mc.o_line_points(line)
            lats.append(np.full(n, mc.o_latitude(line)))
            lon = np.arange(n) * 360.0 / n
            lons.append(np.where(lon >= 180, lon - 360, lon))
        return np.radians(np.concatenate(lats)), np.radians(np.concatenate(lons))
    x = mc.DMI_X0 + mc.DMI_D * np.arange(mc.DMI_NX)[None, :]
    y = mc.DMI_Y0 + mc.DMI_D * np.arange(mc.DMI_NY)[:, None]
    n, f = mc._N, mc._F
    south = mc.DMI_R * f / math.tan(math.pi / 4 + math.radians(mc.DMI_PHI) / 2) ** n - y
    rho = np.hypot(x, south)
    lats = 2 * np.arctan((mc.DMI_R * f / rho) ** (1 / n)) - math.pi / 2
    lons = math.radians(mc.DMI_LON0) + np.arctan2(x, south) / n
    return lats.ravel(), lons.ravel()


def brute_force(views):
    rng = random.Random(20261231)
    points = [(float(v[f"{p}_lat"]), float(v[f"{p}_lon"])) for v in rng.sample(views, 50) for p in cc.POINTS]
    out = {}
    for model in ("dmi", "ecmwf9"):
        lats, lons = all_coordinates(model)
        same = sum(great_circle_argmin(lats, lons, *p) == mc.flat_cell(model, *p) for p in points)
        out[model] = {"points": len(points), "cells_searched": int(lats.size), "same_as_great_circle": same}
        if model == "ecmwf9":
            deg_lat, deg_lon = np.degrees(lats), np.degrees(lons)
            out[model]["same_as_plain_degrees"] = sum(
                int(np.argmin((deg_lat - p[0]) ** 2 + (deg_lon - p[1]) ** 2)) == mc.flat_cell(model, *p)
                for p in points)
        del lats, lons
        print(model, out[model], flush=True)
    return out


# ---------------------------------------------------------------- table values from the bucket


def spot_values(fs, group):
    """Random table values read again, one cell at a time, straight from the bucket."""
    rows = common.read_csv_gz(me.data(f"forecasts_{group}.csv.gz"))
    index = {m: extract.load_json(me.cache(f"runs_{m}.json"), {}) for m in mc.ALL_MODELS}
    rng = random.Random(20261231)
    cells = me.all_cells([group])
    order = [(v["station"], v["date"], v["event"]) for v in me.views_of(group)]
    out = {}
    for model in me.models_of(group):
        have = [r for r in rows if r[f"{model}_c1"] != "" and not (model == "ukmo" and r["ukmo_source"] == "bucket")]
        equal = total = 0
        for r in rng.sample(have, 3):
            n = order.index((r["station"], r["date"], r["event"]))
            key = index[model][extract.stamp(common.parse_iso(r[f"{model}_run"]))]["key"]
            reader = omio.open_om(fs, key)
            times = omio.times_of(reader)
            hour = common.parse_iso(r["event_hour"])
            for k, p in enumerate(cc.POINTS):
                cell = int(cells[(group, model)][n][k])
                nx = mc.SHAPES.get(model, (1, 0))[1]  # ICON and ECMWF 9 km are one row
                if model in ("icon", "ecmwf9"):
                    value = np.asarray(reader[0:1, cell:cell + 1, :], float).ravel()
                else:
                    value = np.asarray(reader[cell // nx, cell % nx, :], float).ravel()
                x = mc.value_at(model, times, value, hour)
                total += 1
                equal += int(int(r[f"{model}_{p}"]) == int(cc.round_half_up(x)))
        out[model] = f"{equal}/{total}"
        print(group, model, out[model], flush=True)
    return out


# ---------------------------------------------------------------- Part A's own values, by this code's read path


def part_a_reproduced(fs, units=40):
    """Random units of data-cone/forecasts.csv.gz read again through this module's cells and reads."""
    views = me.views_of("uk")
    rows = common.read_csv_gz(os.path.join(cc.DATA_CONE, "forecasts.csv.gz"))
    table = {(r["station"], r["date"], r["event"], r["look"]): r for r in rows}
    selector = me.Selector(mc.CACHE_MORE)
    picked = random.Random(20261231).sample(list(cone_extract.units(views)), units)
    cells = {m: me.view_cells(m, [views[u[0]] for u in picked]) for m in cc.MODELS}
    out, read = {m: [0, 0] for m in cc.MODELS}, {}
    for k, (_n, v, hour, look, _at) in enumerate(picked):
        row = table[(v["station"], v["date"], v["event"], look)]
        for model in cc.MODELS:
            if row[f"{model}_c1"] == "" or (model == "ukmo" and row["ukmo_source"] == "bucket"):
                continue
            run = extract.stamp(common.parse_iso(row[f"{model}_run"]))
            wanted = [int(c) for c in cells[model][k]]
            got = np.unique(wanted)
            times, values = series(fs, model, mc.ALL_MODELS[model], run, "cloud_cover_low", got)
            read[(model, run)] = selector.index[model][run]["key"]
            fresh = mc.point_values(model, times, values, got, wanted, hour)
            out[model][0] += sum(int(row[f"{model}_{p}"]) == x for p, x in zip(cc.POINTS, fresh))
            out[model][1] += len(cc.POINTS)
    print("part A reproduced", out, flush=True)
    return {m: f"{a}/{b}" for m, (a, b) in out.items()}


def run():
    fs = omio.filesystem()
    os.makedirs(me.cache("tmp"), exist_ok=True)
    result = {"lattice_points": len(LATTICE),
              "ecmwf9_vs_ecmwf025": against(fs, "ecmwf9", "ecmwf"),
              "dmi_vs_ukmo": against(fs, "dmi", "ukmo"),
              "aifs_vs_ecmwf025": against(fs, "aifs", "ecmwf"),
              "aigfs_vs_ecmwf025": against(fs, "aigfs", "ecmwf"),
              "nearest_cell_search": brute_force(me.views_of("uk")),
              "part_a_values_reproduced": part_a_reproduced(fs),
              "table_values_reread": {g: spot_values(fs, g) for g in me.GROUPS}}
    me.write_json("grid_proofs.json", result)
