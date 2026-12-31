import os
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), os.pardir))

import common  # noqa: E402
import extract  # noqa: E402
import ours_extract as oe  # noqa: E402

HEADER = ["location_id", "loc_name", "region_name", "lat", "lon", "enabled", "target_date", "target_type",
          "days_ahead", "forecast_run_at", "solar_event_time", "azimuth_deg", "solar_low_cloud",
          "far_solar_low_cloud", "low_cloud", "triage_reason", "rating"]


def at(*args):
    return datetime(*args, tzinfo=timezone.utc)


def stored(day="2026-11-01", event="SUNSET", run="2026-11-01 13:07:59.99036", when="2026-11-01 16:30:00",
           near="70", location="1"):
    return [location, "Place", "Region", "55.0", "-1.5", "t", day, event, "0", run, when, "230", near, "",
            "10", "HIGH_CLOUD", ""]


class RowsTest(unittest.TestCase):
    def load(self, rows, now=at(2026, 12, 31, 12)):
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(oe, "CACHE", tmp):
            common.write_csv_gz(oe.path(oe.INPUT), HEADER, rows)
            return oe.load_rows(now)

    def test_keeps_past_events_up_to_30_december(self):
        rows = [stored(), stored(day="2026-12-31", when="2026-12-31 15:40:00"),
                stored(day="2026-12-30", when="2026-12-30 15:40:00")]
        self.assertEqual(["2026-11-01", "2026-12-30"], [r["date"] for r in self.load(rows)])
        self.assertEqual([], self.load(rows, now=at(2026, 11, 1, 16)))

    def test_run_time_hour_and_band(self):
        sunset, sunrise = self.load([stored(), stored(event="SUNRISE", when="2026-11-02 07:10:00",
                                                      run="2026-11-01 21:04:00")])
        self.assertEqual(at(2026, 11, 1, 13, 5), sunset["floor"])
        self.assertEqual(at(2026, 11, 1, 16), sunset["hour"])  # last whole hour before a sunset
        self.assertEqual(at(2026, 11, 2, 8), sunrise["hour"])  # first at or after a sunrise
        self.assertEqual(["afternoon", "evening"], [sunset["band"], sunrise["band"]])
        self.assertEqual("overnight", oe.band(3))
        self.assertEqual((70, None), (sunset["near"], sunset["far"]))

    def test_a_slot_is_its_last_run(self):
        rows = self.load([stored(run="2026-11-01 13:00:00"), stored(run="2026-11-01 03:00:00"),
                          stored(location="2")])
        self.assertEqual({("1", "2026-11-01", "sunset"): 0, ("2", "2026-11-01", "sunset"): 2},
                         oe.last_runs(rows))

    def test_points_are_from_the_places_own_coordinates(self):
        rows = self.load([stored(), stored(location="2"), stored(day="2026-11-02", when="2026-11-02 16:28:00")])
        numbers, points = oe.slot_points(rows)
        self.assertEqual([0, 0, 0], list(numbers))
        middle, far = points[0][1], points[0][3]
        self.assertAlmostEqual(113.0, oe.cc.distance_km((55.0, -1.5), middle), delta=0.2)
        self.assertAlmostEqual(226.0, oe.cc.distance_km((55.0, -1.5), far), delta=0.4)


class SelectionTest(unittest.TestCase):
    def run_at(self, hour, available, key):
        return {"run": key, "init": at(2026, 11, 1, hour), "available": available, "times": None}

    def test_newest_run_available_by_run_time_less_margin(self):
        runs = [self.run_at(6, at(2026, 11, 1, 9), "early"), self.run_at(9, at(2026, 11, 1, 12, 30), "late")]
        floor, hour = at(2026, 11, 1, 13), at(2026, 11, 1, 16)
        chosen = oe.choose_all(runs, [(floor, hour)])
        self.assertEqual("late", chosen[(15, floor, hour)]["run"])
        self.assertEqual("early", chosen[(45, floor, hour)]["run"])
        self.assertEqual("early", chosen[(75, floor, hour)]["run"])

    def test_cutoff_is_exact(self):
        floor, hour = at(2026, 11, 1, 13), at(2026, 11, 1, 16)
        for minute, found in ((45, True), (46, False)):
            runs = [self.run_at(9, at(2026, 11, 1, 12, minute), "r")]
            self.assertEqual(found, oe.choose_all(runs, [(floor, hour)])[(15, floor, hour)] is not None)

    def test_hourly_run_is_used_only_when_newer(self):
        om = {"init": at(2026, 11, 1, 9)}
        self.assertIsNone(oe.newer_hourly(at(2026, 11, 1, 9), om))
        self.assertEqual(at(2026, 11, 1, 10), oe.newer_hourly(at(2026, 11, 1, 10), om))
        self.assertEqual(at(2026, 11, 1, 1), oe.newer_hourly(at(2026, 11, 1, 1), None))
        self.assertIsNone(oe.newer_hourly(None, om))

    def test_hourly_run_must_publish_the_hour_and_be_out_in_time(self):
        floor, hour = at(2026, 11, 1, 13), at(2026, 11, 1, 16)
        # published: 07 reaches 16h; 08 does not reach it
        listings = {at(2026, 11, 1, 7): [oe.omio.bucket_key(at(2026, 11, 1, 7), hour)]}
        chosen = {(m, floor, hour): None for m in oe.MARGINS}
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(oe, "CACHE", tmp), \
                mock.patch.object(extract, "bucket_listing", lambda _c, i: listings.get(i, [])):
            found = oe.hourly_choices([(floor, hour)], chosen)
        # 13:00 less 15 min less 4 h 40 = 08:05; less 75 min = 07:05
        self.assertEqual({at(2026, 11, 1, 7)}, set(found.values()))


class AssembleTest(unittest.TestCase):
    def test_interpolation_matches_value_at(self):
        times = [at(2026, 11, 1, 0) + timedelta(hours=3 * i) for i in range(4)]
        values = np.array([[0.0, 30.0, 90.0, 10.0], [5.0, 5.0, 5.0, 5.0]])
        cells = np.array([[0, 1, 0, 1]])
        for h in (0, 1, 3, 5, 9):
            hour = at(2026, 11, 1, h)
            want = [common.value_at(times, values[c], hour) for c in cells[0]]
            np.testing.assert_allclose(oe.at_hour(values, times, hour, cells)[0], want)
        self.assertTrue(np.isnan(oe.at_hour(values, times, at(2026, 11, 1, 10), cells)).all())

    def test_assemble_keeps_the_archived_and_the_hourly_values_apart(self):
        hour, floor = at(2026, 11, 1, 16), at(2026, 11, 1, 13)
        row = {"lat": 55.0, "lon": -1.5, "az": 230, "floor": floor, "hour": hour}
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(oe, "CACHE", tmp):
            os.makedirs(oe.path("pts"))
            os.makedirs(oe.path("bucket"))
            seconds = [int((hour - extract.EPOCH).total_seconds())]
            chosen = {}
            for number, model in enumerate(oe.MODELS):
                np.savez(oe.path(f"cells_{model}.npz"), cells=np.array([[0, 0]]), point=np.zeros((1, 4), int))
                extract.save_npz(oe.run_path(model, "r"), values=np.full((1, 1), 10.0 * (number + 1)),
                                 times=np.array(seconds))
                chosen[model] = {(m, floor, hour): {"run": "r"} for m in oe.MARGINS}
            hourly = {(m, floor, hour): (at(2026, 11, 1, 8) if m == 15 else None) for m in oe.MARGINS}
            extract.save_npz(oe.bucket_file((at(2026, 11, 1, 8), hour)), values=np.array([99.0]))
            with mock.patch.object(oe, "rows_now", lambda: [row]), \
                    mock.patch.object(oe, "selection", lambda _r: (chosen, hourly)):
                oe.cmd_assemble(None)
            with np.load(oe.path("replay.npz")) as z:
                self.assertEqual((1, 3, 4, 4), z["values"].shape)
                self.assertEqual([10, 20, 30, 40], z["values"][0, 0, 0].tolist())
                self.assertEqual([99, 10, 10], z["ukmo_hourly"][0, :, 0].tolist())


class StationTest(unittest.TestCase):
    def test_only_the_middle_point_within_25_km(self):
        row = {"lat": 55.0, "lon": -1.5, "az": 230}
        middle = oe.horizon(row)[1]
        near = [{"id": "near", "lat": middle[0] + 0.1, "lon": middle[1]}]
        far = [{"id": "far", "lat": middle[0] + 0.3, "lon": middle[1]}]
        with mock.patch.object(oe.cc, "stations", lambda: near):
            self.assertEqual("near", oe.near_stations([row])[0][0])
        with mock.patch.object(oe.cc, "stations", lambda: far):
            self.assertEqual([None], oe.near_stations([row]))


if __name__ == "__main__":
    unittest.main()
