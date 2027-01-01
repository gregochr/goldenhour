"""Looks, run choice, interpolation and the 10 km grid, on made-up runs."""
import os
import json
import sys
import tempfile
import unittest
from datetime import date, datetime, timedelta, timezone

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), os.pardir))

import common  # noqa: E402
import twoday_cells as cells  # noqa: E402
import twoday_common as tc  # noqa: E402
import twoday_curve as curve  # noqa: E402
import twoday_observe as to  # noqa: E402
import twoday_extract as te  # noqa: E402


def at(day, hour, minute=0, month=10):
    return datetime(2026, month, day, hour, minute, tzinfo=timezone.utc)


def run(init, available, hours, step=1):
    times = [init + timedelta(hours=h) for h in range(0, hours + 1, step)]
    return {"run": init.strftime("%Y%m%d%H"), "init": init, "available": available, "times": times}


class LookTest(unittest.TestCase):
    def test_look_is_255_minutes_before_durham_sunrise_on_its_own_day(self):
        early = tc.look_time(date(2026, 10, 9), 1)
        self.assertEqual(date(2026, 10, 8), early.date())
        self.assertTrue(at(8, 1, 55) <= early <= at(8, 2, 15), early)
        late = tc.look_time(date(2026, 12, 27), 2)
        self.assertEqual(date(2026, 12, 25), late.date())
        self.assertTrue(at(25, 4, 5, 12) <= late <= at(25, 4, 25, 12), late)

    def test_each_lead_steps_back_one_day(self):
        for lead in tc.LEADS:
            self.assertEqual(date(2026, 10, 20) - timedelta(days=lead), tc.look_time(date(2026, 10, 20), lead).date())

    def test_fixed_look_is_0250(self):
        self.assertEqual(at(18, 2, 50), tc.look_time(date(2026, 10, 20), 2, tc.FIXED))


class RunChoiceTest(unittest.TestCase):
    look = at(8, 2, 10)

    def test_sixty_hour_run_that_stops_short_is_passed_over_for_an_older_long_one(self):
        short = run(at(7, 18), at(8, 0, 30), 60)  # ends 10 October 06 UTC
        long_ = run(at(7, 12), at(7, 19), 168)
        self.assertIs(short, common.choose_run([long_, short], self.look, at(10, 6)))
        self.assertIs(long_, common.choose_run([long_, short], self.look, at(10, 7)))

    def test_a_run_must_be_available_fifteen_minutes_before_the_look(self):
        older = run(at(7, 12), at(7, 19), 168)
        newer = run(at(7, 18), at(8, 1, 55), 60)
        self.assertIs(newer, common.choose_run([older, newer], self.look, at(9, 7)))
        newer["available"] = at(8, 1, 56)
        self.assertIs(older, common.choose_run([older, newer], self.look, at(9, 7)))

    def test_no_2km_run_reaches_two_days_ahead(self):
        runs = [run(at(7, 0) - timedelta(hours=3 * k), at(7, 5) - timedelta(hours=3 * k), 54) for k in range(8)]
        self.assertIsNone(common.choose_run(runs, tc.look_time(date(2026, 10, 9), 2), at(9, 17)))

    def test_same_start_takes_the_newest_start_both_hold(self):
        ukmo = [run(at(7, 21), at(8, 1), 54), run(at(7, 18), at(7, 22), 54), run(at(7, 12), at(7, 16), 54)]
        glob = [run(at(7, 18), at(8, 0), 60), run(at(7, 12), at(7, 19), 168)]
        got = tc.same_start(ukmo, glob, self.look, at(9, 7))
        self.assertEqual([at(7, 18), at(7, 18)], [r["init"] for r in got])
        glob[0]["available"] = at(8, 2)  # too late: both fall back to 12 UTC
        got = tc.same_start(ukmo, glob, self.look, at(9, 7))
        self.assertEqual([at(7, 12), at(7, 12)], [r["init"] for r in got])
        self.assertEqual((None, None), tc.same_start(ukmo[:1], glob, self.look, at(9, 7)))


class CurveTest(unittest.TestCase):
    """Open-Meteo's own filling, against values worked by hand."""

    def test_the_cubic(self):
        # A=0 B=10 C=50 D=60 at a third of the way: a=-30, b=45, c=25, d=10
        self.assertAlmostEqual(10 + 25 / 3 + 45 / 9 - 30 / 27, curve.hermite(0, 10, 50, 60, 1 / 3))
        self.assertEqual((10, 30.0), (curve.hermite(0, 10, 50, 60, 0), curve.hermite(0, 10, 50, 60, 0.5)))

    def test_held_between_0_and_100(self):
        self.assertEqual(0.0, curve.hermite(90, 0, 0, 90, 0.5))
        self.assertEqual(100.0, curve.hermite(10, 100, 100, 10, 0.5))

    def test_three_hourly_run(self):
        times = [at(10, 0), at(10, 3), at(10, 6), at(10, 9)]
        # 04 UTC: A=0 (00), B=10 (03), C=50 (06), D=60 (09)
        self.assertAlmostEqual(10 + 25 / 3 + 45 / 9 - 30 / 27,
                               curve.value_at("glob", times, [0, 10, 50, 60], at(10, 4)))

    def test_where_hourly_steps_turn_three_hourly(self):
        # hours 0,1,2,3 then 6, 9: at hour 4, C is hour 6, D hour 9, so B is hour 3 and A hour 0
        series = curve.filled_hourly([0, 1, 2, 3, 6, 9], [0, 99, 99, 10, 50, 60])
        self.assertAlmostEqual(10 + 25 / 3 + 45 / 9 - 30 / 27, series[4])

    def test_the_end_of_a_series(self):
        # the last gap has no D: C is used again, and the spacing of the gap before is kept
        series = curve.filled_hourly([0, 3, 6, 9], [0, 10, 50, 60])
        # 07 UTC: A=10 (03), B=50 (06), C=D=60 (09)
        self.assertAlmostEqual(curve.hermite(10, 50, 60, 60, 1 / 3), series[7])

    def test_icon_is_a_straight_line_and_nothing_outside_the_run(self):
        times = [at(10, 3), at(10, 6), at(10, 9)]
        self.assertEqual(20.0, curve.value_at("icon", times, [0, 30, 60], at(10, 5)))
        self.assertIsNone(curve.value_at("glob", times, [0, 30, 60], at(10, 10)))

    def test_ecmwf_database_takes_b_for_a_missing_d(self):
        times = [at(10, 0), at(10, 3), at(10, 6), at(10, 9)]
        got = curve.value_at("ecmwf", times, [0.0, 10.0, 50.0, float("nan")], at(10, 4))
        self.assertAlmostEqual(curve.hermite(0, 10, 50, 10, 1 / 3), got)

    def test_ecmwf_six_hour_steps_are_filled_twice(self):
        times = [at(10, 0), at(10, 6), at(10, 12), at(10, 18)]
        values = [0.0, 20.0, 80.0, 80.0]
        slots = curve.filled_hourly([0, 2, 4, 6], values)  # the download's fill, in three-hour slots
        self.assertAlmostEqual(curve.hermite(slots[1], slots[2], slots[3], slots[4], 1 / 3),
                               curve.value_at("ecmwf", times, values, at(10, 7)))

    def test_thinned_keeps_utc_multiples_of_three(self):
        times = [at(10, h) for h in range(10)]
        values = [0, 77, 77, 10, 77, 77, 50, 77, 77, 60]
        self.assertAlmostEqual(curve.value_at("glob", times[::3], [0, 10, 50, 60], at(10, 4)),
                               curve.thinned(times, values, at(10, 4)))
        self.assertEqual(50, curve.thinned(times, values, at(10, 6)))


class CellTest(unittest.TestCase):
    """The land rule on a made-up grid: 0.1 degree cells around 54.0, -1.0; sea is -999."""

    grid = cells.Regular(21, 21, 53.0, -2.0, 0.1, 0.1)

    def field(self, height=10.0):
        return np.full((21, 21), height)

    def test_inland_the_nearest_cell_is_kept_within_100_m(self):
        field = self.field(150.0)
        got = cells.terrain_cell(self.grid, field, 54.02, -1.03, 60.0)
        self.assertEqual(((10, 10), (10, 10)), got)

    def test_inland_a_closer_height_wins(self):
        field = self.field(600.0)
        field[10, 9] = 70.0
        self.assertEqual(((10, 9), (10, 10)), cells.terrain_cell(self.grid, field, 54.02, -1.03, 60.0))

    def test_coast_a_land_cell_replaces_a_sea_cell(self):
        field = self.field(cells.SEA)
        field[9, 10] = 5.0
        self.assertEqual(((9, 10), (10, 10)), cells.terrain_cell(self.grid, field, 54.0, -1.0, 20.0))

    def test_open_sea_keeps_the_nearest(self):
        field = self.field(cells.SEA)
        self.assertEqual(((10, 10), (10, 10)), cells.terrain_cell(self.grid, field, 54.0, -1.0, 0.0))

    def test_nothing_within_1500_keeps_the_nearest(self):
        field = self.field(3000.0)
        self.assertEqual(((10, 10), (10, 10)), cells.terrain_cell(self.grid, field, 54.0, -1.0, 0.0))

    def test_icon_points(self):
        lats = np.array([54.0, 54.05, 54.0])
        lons = np.array([-1.0, -1.0, -0.9])
        sea = cells.SEA
        self.assertEqual((1, 0), cells.Icon(lats, lons, [sea, 12.0, 300.0]).cell(54.0, -1.0, 10.0))
        self.assertEqual((0, 0), cells.Icon(lats, lons, [sea, sea, sea]).cell(54.0, -1.0, 0.0))
        self.assertEqual((0, 0), cells.Icon(lats, lons, [40.0, 12.0, 11.0]).cell(54.0, -1.0, 10.0))

    def test_dem_index(self):
        self.assertEqual((54, 931, int((-1.575 + 180) * 800)), cells.dem_index(54.776, -1.575))


class StaleCacheTest(unittest.TestCase):
    def window(self, folder, last=tc.LAST_EVENT):
        os.makedirs(os.path.join(folder, "pts"), exist_ok=True)
        return tc.Window(tc.FIRST_EVENT, last, folder, folder)

    def test_empty_cache_is_accepted(self):
        with tempfile.TemporaryDirectory() as folder:
            te.check_cache(self.window(folder))

    def test_cells_without_a_record_are_refused(self):
        with tempfile.TemporaryDirectory() as folder:
            window = self.window(folder)
            open(window.raw("cells_glob.npz"), "w").close()
            with self.assertRaisesRegex(SystemExit, "delete cells"):
                te.check_cache(window)

    def test_another_last_day_or_rule_is_refused(self):
        with tempfile.TemporaryDirectory() as folder:
            window = self.window(folder)
            open(window.raw("pts", "x"), "w").close()
            for meta, ok in ((te.cache_meta(window), True),
                             (te.cache_meta(self.window(folder, date(2026, 12, 27))), False),
                             ({**te.cache_meta(window), "rule": "nearest"}, False)):
                with open(window.raw(te.CELLS_META), "w") as fh:
                    json.dump(meta, fh)
                if ok:
                    te.check_cache(window)
                else:
                    with self.assertRaisesRegex(SystemExit, "delete cells"):
                        te.check_cache(window)


class HoldingTest(unittest.TestCase):
    def test_january_needs_a_report_after_the_last_day(self):
        newest = [date(2027, 1, 28), date(2027, 1, 29), None]
        self.assertEqual(1, to.holding(newest, date(2027, 1, 28), True))
        self.assertEqual(2, to.holding(newest, date(2027, 1, 28), False))


class GlobGridTest(unittest.TestCase):
    def test_corners_and_nearest(self):
        self.assertEqual((0, 0), tc.glob_nearest(-90, -180))
        self.assertEqual((1919, 2559), tc.glob_nearest(89.90625, 179.859375))
        self.assertEqual(tc.glob_nearest(54.776, -1.575), te.brute_glob(54.776, -1.575))
        for lat, lon in np.random.default_rng(3).uniform([49, -10], [61, 2], (20, 2)):
            self.assertEqual(te.brute_glob(lat, lon), tc.glob_nearest(lat, lon))


if __name__ == "__main__":
    unittest.main()
