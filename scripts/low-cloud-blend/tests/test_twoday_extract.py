"""The table rows, on made-up runs: no file of real forecasts is read."""
import os
import sys
import unittest
from datetime import datetime, timedelta, timezone

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), os.pardir))

import twoday_common as tc  # noqa: E402
import twoday_extract as te  # noqa: E402

START = datetime(2026, 10, 7, 12, tzinfo=timezone.utc)
VIEW = {"station": "A", "date": "2026-10-09", "event": "sunrise", "event_hour": "2026-10-09T07:00:00Z"}


class RowTest(unittest.TestCase):
    def row(self, lead=1, variant=tc.MAIN, models=tc.MODELS):
        times = [START + timedelta(hours=3 * k) for k in range(20)]
        values = np.array([np.arange(20) * 3.0 + c for c in range(4)])
        entry = {"times": times, "values": values}
        run = {m: {"run": "x", "init": START} for m in models}
        cells = {m: np.array([[0, 1, 2, 3]]) for m in tc.MODELS}
        day = datetime(2026, 10, 9).date()
        hour = datetime(2026, 10, 9, 7, tzinfo=timezone.utc)
        row = te.assemble_row(VIEW, day, hour, lead, variant, run, lambda m, r: entry, cells, 0)
        self.assertEqual(len(te.header()), len(row))
        return dict(zip(te.header(), row))

    def test_three_points_only_and_unrounded(self):
        r = self.row()
        self.assertEqual(["43", "44", "45"], [r[f"icon_{p}"] for p in tc.POINTS])
        self.assertNotIn("icon_far", r)

    def test_bounds_of_the_10km_model_reproduce_the_thinned_value(self):
        r = self.row()
        self.assertEqual("42", r["glob_low3_c1"])  # 06 UTC
        self.assertEqual("45", r["glob_high3_c1"])  # 09 UTC
        hour = datetime(2026, 10, 9, 7, tzinfo=timezone.utc)
        self.assertAlmostEqual(43.0, tc.thinned(42, 45, hour))
        self.assertEqual("", self.row(lead=2)["glob_low3_c1"])

    def test_missing_models_are_blank(self):
        r = self.row(variant=tc.SAME, models=["ukmo", "glob"])
        self.assertEqual("", r["icon_run"])
        self.assertEqual("", r["ecmwf_c3"])
        self.assertNotEqual("", r["ukmo_c1"])

    def test_counts_name_missing_runs(self):
        row = [self.row(lead=2, models=["glob"])[k] for k in te.header()]
        out = te.counts_of([row])
        self.assertEqual(1, out["missing"]["lead 2 main ukmo: no run"])
        self.assertEqual(1, out["run_starts"]["lead 2 main glob sunrise: 12Z, 2 days before"])

    def test_number_keeps_fractions(self):
        self.assertEqual("33.3333", te.number(100 / 3))
        self.assertEqual("", te.number(float("nan")))
        self.assertEqual("", te.number(None))


if __name__ == "__main__":
    unittest.main()
