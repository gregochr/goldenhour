"""Looks, run choice, interpolation and the 10 km grid, on made-up runs."""
import os
import sys
import unittest
from datetime import date, datetime, timedelta, timezone

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), os.pardir))

import common  # noqa: E402
import twoday_common as tc  # noqa: E402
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


class InterpolationTest(unittest.TestCase):
    def test_linear_between_three_hourly_steps(self):
        times = [at(10, 3), at(10, 6), at(10, 9)]
        self.assertEqual(20.0, common.value_at(times, [0, 30, 60], at(10, 5)))
        self.assertIsNone(common.value_at(times, [0, 30, 60], at(10, 10)))

    def test_bounds_are_utc_multiples_of_three(self):
        self.assertEqual((at(10, 6), at(10, 9)), tc.three_hour_bounds(at(10, 7)))
        self.assertEqual((at(10, 6), at(10, 6)), tc.three_hour_bounds(at(10, 6)))

    def test_thinned_value(self):
        self.assertEqual(40.0, tc.thinned(30, 60, at(10, 7)))
        self.assertEqual(50.0, tc.thinned(30, 60, at(10, 8)))
        self.assertEqual(30.0, tc.thinned(30, 30, at(10, 6)))


class GlobGridTest(unittest.TestCase):
    def test_corners_and_nearest(self):
        self.assertEqual((0, 0), tc.glob_nearest(-90, -180))
        self.assertEqual((1919, 2559), tc.glob_nearest(89.90625, 179.859375))
        self.assertEqual(tc.glob_nearest(54.776, -1.575), te.brute_glob(54.776, -1.575))
        for lat, lon in np.random.default_rng(3).uniform([49, -10], [61, 2], (20, 2)):
            self.assertEqual(te.brute_glob(lat, lon), tc.glob_nearest(lat, lon))


if __name__ == "__main__":
    unittest.main()
