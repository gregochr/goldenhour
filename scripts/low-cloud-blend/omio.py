"""Read .om files and Met Office netCDF files from the public buckets."""
from __future__ import annotations

import os
import tempfile
from datetime import datetime, timezone

import fsspec
import numpy as np
from omfiles import OmFileReader

import grids
import s3


def filesystem():
    return fsspec.filesystem("s3", anon=True)


def open_om(fs, key: str):
    return OmFileReader.from_fsspec(fs, "openmeteo/" + key)


def open_local(path: str):
    return OmFileReader(path)


def times_of(reader):
    stamps = reader.get_child_by_name("time").read_array(...)
    return [datetime.fromtimestamp(int(t), tz=timezone.utc) for t in np.asarray(stamps)]


def native_coordinates(fs, cache: str):
    path = os.path.join(cache, "icon_coords.npz")
    if not os.path.exists(path):
        reader = open_om(fs, "data/dwd_icon_eu_native/static/coordinates.om")
        lat = np.asarray(reader.get_child_by_name("lat").read_array(...)).ravel()
        lon = np.asarray(reader.get_child_by_name("lon").read_array(...)).ravel()
        np.savez(path + ".tmp.npz", lat=lat, lon=lon)
        os.replace(path + ".tmp.npz", path)
    with np.load(path) as z:
        return z["lat"], z["lon"]


def station_index(model: str, stations, fs=None, cache=None):
    if model == "ukmo":
        return [grids.ukmo_box(s["lat"], s["lon"]) + (grids.ukmo_nearest(s["lat"], s["lon"]),)
                for s in stations]
    if model == "icon":
        lats, lons = native_coordinates(fs, cache)
        return [(0, grids.native_nearest(lats, lons, s["lat"], s["lon"])) for s in stations]
    return [grids.regular_nearest(model, s["lat"], s["lon"]) for s in stations]


def box_values(field, box, nearest, mask):
    """(point, mean within 10 km, cell count) from a box of shape (rows, cols, time)."""
    rows, cols = box
    j, i = nearest
    point = field[j - rows.start, i - cols.start]
    cells = field[mask]
    count = np.sum(~np.isnan(cells), axis=0)
    with np.errstate(invalid="ignore"):
        mean = np.nansum(cells, axis=0) / np.where(count == 0, np.nan, count)
    return point, mean, int(mask.sum())


def read_run(reader, model: str, index):
    """Values at every station for all times: (point [n, t], mean10 [n, t] or None)."""
    n_times = reader.shape[-1]
    point = np.full((len(index), n_times), np.nan, dtype="float32")
    mean = np.full((len(index), n_times), np.nan, dtype="float32") if model == "ukmo" else None
    for k, entry in enumerate(index):
        if model == "ukmo":
            rows, cols, mask, nearest = entry
            field = np.asarray(reader[rows, cols, :]).reshape(mask.shape + (n_times,))
            point[k], mean[k], _ = box_values(field, (rows, cols), nearest, mask)
        else:
            j, i = entry
            point[k] = np.asarray(reader[j, i, :]).reshape(n_times)
    return point, mean


def bucket_key(init: datetime, valid: datetime) -> str:
    hours = int((valid - init).total_seconds() // 3600)
    return (f"uk-deterministic-2km/{init:%Y%m%dT%H}00Z/{valid:%Y%m%dT%H}00Z-PT{hours:04d}H00M"
            "-cloud_amount_of_low_cloud.nc")


def read_bucket_field(path: str):
    """(field in percent [ny, nx], x, y, valid epoch, init epoch) from a Met Office netCDF."""
    import h5py
    with h5py.File(path, "r") as f:
        name = next(k for k in f if k.endswith("cloud_area_fraction"))
        data = f[name]
        units = data.attrs["units"].decode()
        field = np.array(data[:], dtype="float32")
        fill = data.attrs.get("_FillValue")
        if fill is not None:
            field[field == np.asarray(fill).ravel()[0]] = np.nan
        if units == "1":
            field *= 100.0
        elif units != "%":
            raise ValueError(f"unexpected units {units!r}")
        return (field, np.array(f["projection_x_coordinate"][:]), np.array(f["projection_y_coordinate"][:]),
                int(f["time"][()]), int(f["forecast_reference_time"][()]))


def fetch_bucket_field(key: str):
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "f.nc")
        s3.download("met-office-atmospheric-model-data", key, path)
        return read_bucket_field(path)
