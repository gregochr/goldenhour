"""The scorer on made-up data only."""
import csv
import io
import json
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from datetime import date, timedelta
from unittest import mock

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), os.pardir))

import common  # noqa: E402
import cone_common as cc  # noqa: E402
import cone_score as cs  # noqa: E402

LOOKS = [("sunrise", "overnight"), ("sunrise", "evening"), ("sunset", "afternoon")]


class TableTest(unittest.TestCase):
    def test_same_spread_is_the_identity(self):
        values = np.arange(101)
        self.assertEqual(list(range(101)), cs.fit_table(values, values))

    def test_ties_take_the_middle_rank(self):
        # blend: half at 10, half at 20 (mid-ranks .25 and .75); Met: a quarter at 0, three quarters at 100
        # (mid-ranks .125 and .625)
        table = cs.fit_table(np.array([10, 10, 20, 20]), np.array([0, 100, 100, 100]))
        self.assertEqual(0, table[10])  # .25 is nearer .125 than .625
        self.assertEqual(100, table[20])  # above every Met mid-rank: the largest seen
        self.assertEqual(0, table[0])

    def test_output_never_decreases_and_stays_in_range(self):
        rng = np.random.default_rng(1)
        table = cs.fit_table(rng.integers(20, 80, 500), rng.choice([0, 5, 60, 100], 500))
        self.assertEqual(101, len(table))
        self.assertTrue(all(a <= b for a, b in zip(table, table[1:])))
        self.assertTrue(set(table) <= {0, 5, 60, 100})

    def test_thin_strip_and_exemption(self):
        near = np.array([70, 70, 85, 49, 70])
        far = np.array([40, 41, 10, 0, 40])
        self.assertEqual([True, False, True, False, True], list(cs.thin(near, far)))
        self.assertEqual([False, True, True, False, False], list(cs.with_exemption(near, far)))


class RuleTest(unittest.TestCase):
    def arrays(self, days=40, per_day=20):
        n = days * per_day
        dates = np.repeat([f"d{i:02d}" for i in range(days)], per_day)
        truth = np.arange(n) % 2 == 0
        event = np.where(np.arange(n) % 4 < 2, "sunrise", "sunset")
        look = np.array(["afternoon", "overnight", "evening"])[np.arange(n) % 3]
        return n, dates, truth, event, look

    def judge(self, ours_bad, blend_bad, own_bad):
        n, dates, truth, event, look = self.arrays()
        calls = [truth ^ np.isin(np.arange(n), bad) for bad in (ours_bad, blend_bad, own_bad)]
        return cs.judge(truth, *calls, event, look, dates)

    def test_clear_gain_passes_all_three(self):
        every = np.arange(800)
        result = self.judge(every[every % 4 == 0], every[every % 8 == 0], every[every % 4 == 0])
        self.assertEqual({1: True, 2: True, 3: True}, result["rules"])
        self.assertEqual("PASS", cs.outcome(result, 40, 55, 600))
        self.assertEqual("not enough data", cs.outcome(result, 29, 55, 600))
        self.assertEqual("not enough data", cs.outcome(result, 40, 49, 600))
        self.assertEqual("not enough data", cs.outcome(result, 40, 55, 499))

    def test_small_gain_is_weak_and_none_fails(self):
        every = np.arange(800)
        ours = every[every % 4 == 0]
        self.assertEqual("WEAK", cs.outcome(self.judge(ours, ours[10:], ours), 40, 55, 600))
        self.assertEqual("FAIL", cs.outcome(self.judge(ours, ours, ours), 40, 55, 600))

    def test_one_harmed_slice_blocks_the_pass(self):
        n, dates, truth, event, look = self.arrays()
        every = np.arange(n)
        ours = every[(every % 4 == 0)]
        blend = every[(~truth) & (every % 40 == 1)]  # far fewer errors, but all of a new kind
        result = self.judge(ours, blend, ours)
        self.assertTrue(result["harms"]["missed chances (stood down, clear)"]["harmed"])
        self.assertFalse(result["rules"][3])
        self.assertEqual(7, len(result["harms"]))


class FileTest(unittest.TestCase):
    """Synthetic files: the blend equals the truth, the Met Office is wrong one unit in four."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.data = os.path.join(tmp.name, "cone")
        base = os.path.join(tmp.name, "data")
        os.makedirs(self.data)
        os.makedirs(base)
        for target, name, value in ((cc, "DATA_CONE", self.data), (common, "DATA", base)):
            patcher = mock.patch.object(target, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        with open(os.path.join(base, "stations.csv"), "w", newline="") as fh:
            writer = csv.writer(fh)
            writer.writerow(["id", "name", "lat", "lon", "included"])
            writer.writerows([[f"S{i}", "x", 52 + i / 100, -1.0, 1] for i in range(4)])
        self.write(date(2026, 11, 10), 12)

    def write(self, first, days, flip_test_truth=False):
        forecasts, obs, views = [], [], []
        for d in range(days):
            day = (first + timedelta(days=d)).isoformat()
            test = day > common.LAST_TUNING_DAY.isoformat()
            for s in range(4):
                for event in cc.EVENTS:
                    low = (d + s) % 2 == 0
                    met = low ^ ((d + 2 * s) % 4 == 0)
                    truth = low ^ (flip_test_truth and test)
                    obs.append([f"S{s}", day, event, "ok", int(truth), int(truth)])
                    views.append([f"S{s}", day, event] + [52.0, -1.0 if s else 2.5] * 3)
                for event, look in LOOKS:
                    low = (d + s) % 2 == 0
                    met = low ^ ((d + 2 * s) % 4 == 0)
                    row = [f"S{s}", day, event, look]
                    for _ in cc.POINTS:
                        row += [95 if met else 5] + [90 if low else 10] * 3
                    forecasts.append(row)
        names = [f"{m}_{p}" for p in cc.POINTS for m in cc.MODELS]
        common.write_csv_gz(cs.data_file("forecasts.csv.gz"), ["station", "date", "event", "look"] + names,
                            forecasts)
        common.write_csv_gz(cs.data_file("observations.csv.gz"),
                            ["station", "date", "event", "status", "low", "low_no_fog"], obs)
        header = ["station", "date", "event"] + [f"{p}_{x}" for p in cc.POINTS[:3] for x in ("lat", "lon")]
        common.write_csv_gz(cs.data_file("viewpoints.csv.gz"), header, views)

    def quiet(self, fn):
        with redirect_stdout(io.StringIO()):
            return fn()

    def test_tune_never_uses_a_test_day(self):
        choice = self.quiet(cs.tune)
        self.assertEqual(5, choice["tuning_days"])  # 10 to 14 November
        self.assertEqual(5 * 4 * len(LOOKS), choice["tuning_units"])
        self.write(date(2026, 11, 10), 12, flip_test_truth=True)
        again = self.quiet(cs.tune)
        for key in ("table_cone", "table_far", "own_line", "own_line_no_fog", "tuning_units"):
            self.assertEqual(choice[key], again[key])
        self.assertEqual({"2026-11-10", "2026-11-14"},
                         {min(cs.units_of("tuning")["date"]), max(cs.units_of("tuning")["date"])})

    def test_blend_and_viewpoint_flags(self):
        units = cs.units_of("tuning", self.quiet(cs.tune))
        self.assertEqual({91, 69, 31, 9}, set(units["blend"]))  # four-model means, cone floored
        self.assertEqual(set(units["station"][units["outside"]]), {"S0"})

    def test_stats_is_forecast_only(self):
        self.quiet(cs.tune)
        out = self.quiet(cs.stats)
        self.assertEqual(7 * 4 * len(LOOKS), out["test"]["units"]["total"])
        self.assertIn("blend_over_60", out["test"]["forecast"]["all"])

    def test_one_scoring_only(self):
        self.quiet(cs.tune)
        with mock.patch.object(cs, "MIN_TEST_DAYS", 5), mock.patch.object(cs, "MIN_STATIONS", 4), \
                mock.patch.object(cs, "MIN_BLOCKED", 10):
            verdict = self.quiet(cs.run_test)
        with open(cs.data_file("result.md")) as fh:
            text = fh.read()
        self.assertIn(f"**Verdict: {verdict}**", text)
        self.assertIn("Days 7, stations 4, units 84", text)
        self.assertIn("newly let through", text)
        with self.assertRaisesRegex(SystemExit, "scored once"):
            cs.run_test()
        with self.assertRaisesRegex(SystemExit, "result.md exists"):
            cs.tune()

    def test_changed_input_is_refused(self):
        self.quiet(cs.tune)
        self.write(date(2026, 11, 10), 13)
        with self.assertRaisesRegex(SystemExit, "changed since tune"):
            cs.run_test()
        self.assertFalse(os.path.exists(cs.data_file("result.md")))

    def test_no_choice_is_refused(self):
        with self.assertRaisesRegex(SystemExit, "run tune first"):
            cs.run_test()


if __name__ == "__main__":
    unittest.main()
