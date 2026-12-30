import json
import os
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), os.pardir))

import common  # noqa: E402
import extract  # noqa: E402
import grids  # noqa: E402
import observe  # noqa: E402
import omio  # noqa: E402


def t(hour, minute=0, day=10):
    return datetime(2026, 11, day, hour, minute, tzinfo=timezone.utc)


def run(init, available, first=None, last=None):
    return {"init": init, "available": available,
            "times": [first or init, last or init + timedelta(hours=48)]}


class RunChoiceTest(unittest.TestCase):
    def test_a_run_must_be_available_15_minutes_before_the_look(self):
        old, new = run(t(6), t(9)), run(t(9), t(12, 46))
        self.assertIs(common.choose_run([old, new], t(13), t(16)), old)
        new["available"] = t(12, 45)
        self.assertIs(common.choose_run([old, new], t(13), t(16)), new)

    def test_a_run_must_cover_the_event_hour(self):
        old, late_start = run(t(6), t(9)), run(t(9), t(10), first=t(17))
        self.assertIs(common.choose_run([old, late_start], t(13), t(16)), old)
        self.assertIsNone(common.choose_run([run(t(6), t(9), last=t(15))], t(13), t(16)))

    def test_hourly_run_needs_4_h_40(self):
        with tempfile.TemporaryDirectory() as cache:
            os.makedirs(os.path.join(cache, "bucket"))
            hour = t(16)
            for back in range(14):
                init = t(14) - timedelta(hours=back)
                with open(os.path.join(cache, "bucket", f"list_{extract.stamp(init)}.json"), "w") as fh:
                    json.dump([omio.bucket_key(init, hour)], fh)
            # 13:30 look: a run must be out by 13:15, so it started by 08:35.
            self.assertEqual(extract.bucket_newest(cache, t(13, 30), hour), t(8))
            # 13:55 look: the 09:00 run is out at 13:40, exactly 15 minutes before.
            self.assertEqual(extract.bucket_newest(cache, t(13, 55), hour), t(9))
            self.assertEqual(extract.bucket_newest(cache, t(13, 54), hour), t(8))

    def test_looks(self):
        sunset = t(16, 10)
        got = dict(common.looks(sunset.date(), "sunset", sunset))
        self.assertEqual(got, {"afternoon": t(13, 40), "overnight": t(5), "evening": t(21, day=9)})
        self.assertNotIn("afternoon", dict(common.looks(sunset.date(), "sunrise", t(7))))

    def test_event_hour_is_the_nearest_full_hour(self):
        self.assertEqual(common.event_hour(t(16, 29)), t(16))
        self.assertEqual(common.event_hour(t(16, 30)), t(17))

    def test_three_hourly_values_are_interpolated(self):
        self.assertAlmostEqual(common.value_at([t(15), t(18)], [30, 90], t(16)), 50.0)
        self.assertEqual(common.value_at([t(15), t(18)], [30, 90], t(18)), 90.0)
        self.assertIsNone(common.value_at([t(15), t(18)], [30, 90], t(19)))


class PickReportTest(unittest.TestCase):
    def test_nearest_usable_within_40_minutes(self):
        usable, not_usable = {"low": False}, {"low": None}
        judged = [(t(15, 20), True, usable), (t(15, 50), True, not_usable)]
        self.assertEqual(observe.pick(judged, t(16), judged)[:2], ("ok", t(15, 20)))
        self.assertEqual(observe.pick(judged[1:], t(16), judged[1:])[0], "unusable")
        self.assertEqual(observe.pick(judged, t(16, 31), judged)[0], "no_report")


class GridTest(unittest.TestCase):
    def test_ukmo_origin_is_the_bbox_corner(self):
        self.assertEqual(grids.ukmo_nearest(44.508755, -17.152863), (0, 0))
        self.assertEqual(grids.ukmo_nearest(61.92511, 15.352753), (969, 1041))

    def test_box_holds_the_cells_within_10_km(self):
        rows, cols, mask = grids.ukmo_box(54.0, -1.0)
        self.assertEqual(mask.shape, (rows.stop - rows.start, cols.stop - cols.start))
        self.assertAlmostEqual(mask.sum() * 4e6 / 3.14159e8, 1.0, delta=0.08)


if __name__ == "__main__":
    unittest.main()
