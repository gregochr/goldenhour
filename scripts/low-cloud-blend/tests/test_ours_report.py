import json
import os
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), os.pardir))

import ours_extract as oe  # noqa: E402
import ours_report as orp  # noqa: E402

IDENTITY = list(range(101))


def row(name="Place", day=0, event="sunset", near=70, reason="", rating=None, band="afternoon",
        region="North", location=None):
    date = (datetime(2026, 10, 9) + timedelta(days=day)).date().isoformat()
    return {"location": location or name, "name": name, "region": region, "lat": 55.0, "lon": -1.5, "az": 230,
            "date": date, "event": event, "band": band, "lead": "0", "near": near, "far": near,
            "reason": reason, "rating": rating, "run_at": datetime(2026, 10, 9, 13, tzinfo=timezone.utc),
            "hour": datetime(2026, 10, 9, 16, tzinfo=timezone.utc)}


class ValuesTest(unittest.TestCase):
    def test_cone_rounds_each_point_then_takes_the_floor_of_the_mean(self):
        cone, far = orp.cone_and_far(np.array([[60.5, 60.4, 62.0, 12.5], [1.0, np.nan, 1.0, 3.0]]))
        self.assertEqual(61, cone[0])
        self.assertTrue(np.isnan(cone[1]))
        self.assertEqual([13, 3], far.tolist())

    def test_blend_is_translated_through_the_tables(self):
        values = np.tile(np.array([100.0, 50.0, 50.0, 0.0]), (1, 4, 1))
        cone, far = orp.blended(values, [v + 1 for v in IDENTITY], [v // 2 for v in IDENTITY])
        self.assertEqual((51, 25), (cone[0], far[0]))
        values[0, 3, 1] = np.nan
        cone, far = orp.blended(values, IDENTITY, IDENTITY)
        self.assertEqual(50, cone[0])
        self.assertTrue(np.isnan(far[0]))


class MatchTest(unittest.TestCase):
    def test_figures(self):
        got = orp.match(np.array([60.0, 70.0, 100.0, np.nan]), np.array([55.0, 40.0, 100.0, 1.0]))
        self.assertEqual(3, got["n"])
        self.assertAlmostEqual(2 / 3, got["within_5"])
        self.assertAlmostEqual(2 / 3, got["within_20"])
        self.assertAlmostEqual(35 / 3, got["mean_abs"])
        self.assertAlmostEqual(2 / 3, got["over_60_agree"])

    def test_best_variant_has_the_highest_within_20(self):
        checks = {orp.variant_name(v): {"near": {"all": {"within_20": 0.5}}} for v in orp.VARIANTS}
        checks[orp.variant_name((45, False))]["near"]["all"]["within_20"] = 0.9
        self.assertEqual((45, False), orp.best_variant(checks))


class FlipTest(unittest.TestCase):
    def test_counts_use_over_60(self):
        now = np.array([60.0, 61.0, 61.0, 10.0])
        new = np.array([61.0, 60.0, 90.0, 10.0])
        got = orp.flips(now, new, np.ones(4, bool))
        self.assertEqual((2, 2, 1, 1), (got["now_down"], got["blend_down"], got["newly_down"],
                                        got["newly_through"]))

    def test_thin_strip_is_kept_below_80(self):
        got = orp.exempt_flips(np.array([70.0]), np.array([10.0]), np.array([70.0]), np.array([70.0]),
                               np.ones(1, bool))
        self.assertEqual((0, 1, 1), (got["now_down"], got["blend_down"], got["newly_down"]))

    def test_twenty_takes_one_per_date_event_region(self):
        rows = [row("a", near=0), row("b", near=0), row("c", near=0, region="South"),
                row("d", day=1, near=100, rating=None, reason="HIGH_CLOUD"), row("e", day=2, near=50)]
        now = orp.column(rows, "near")
        new = np.array([70.0, 90.0, 80.0, 10.0, 55.0])
        got = orp.twenty(rows, now, new, range(5))
        self.assertEqual(["b", "c", "d"], [f["name"] for f in got])
        self.assertEqual(["stood down", "stood down", "let through"], [f["outcome"] for f in got])
        self.assertEqual("HIGH_CLOUD", got[2]["stored"])

    def test_rating_load_leaves_rain_and_visibility_stops_out(self):
        rows = [row("a", near=10, rating=4), row("b", near=10, reason="PRECIPITATION"),
                row("c", near=90, reason="HIGH_CLOUD"), row("d", near=90, reason="LOW_VISIBILITY"),
                row("e", day=1, near=10, rating=3)]
        now = orp.column(rows, "near")
        new = np.array([90.0, 90.0, 10.0, 10.0, 10.0])
        got = orp.rating_cost(rows, now, new, range(5))
        self.assertEqual({"4": 1}, got["stars"])
        self.assertEqual((0.5, 0.5, 0.0), (got["extra_ratings_per_day"], got["lost_ratings_per_day"],
                                           got["net_ratings_per_day"]))
        self.assertEqual(2, orp.reasons(rows, [2, 3])["let_through"])
        self.assertEqual(1, orp.reasons(rows, [2, 3])["still_stopped"])

    def test_flip_source_separates_the_replay_gap(self):
        now = np.array([10.0, 10.0])
        new = np.array([90.0, 90.0])
        got = orp.flip_source([row(), row()], now, new, np.array([80.0, 20.0]), [0, 1])
        self.assertEqual((1, 1), (got["replay_already_differs"], got["other_models"]))

    def test_rated_slots_totals_and_private_lines(self):
        rows = [row("a", location="7", near=10)]
        last = oe.last_runs(rows)
        ratings = [{"location_id": "7", "event_date": "2026-10-09", "event_type": "SUNSET", "rating": "4",
                    "seen": "COLOUR", "forecast_rating": "3"},
                   {"location_id": "8", "event_date": "2026-10-09", "event_type": "SUNSET", "rating": "1",
                    "seen": "", "forecast_rating": ""}]
        totals, lines = orp.rated_slots(rows, last, ratings, np.array([10.0]), np.array([90.0]))
        self.assertEqual(1, totals["without_a_slot"])
        self.assertEqual(1, totals["by_reader_rating"]["rated 3 or more"]["newly_down"])
        self.assertIn("| a | 2026-10-09 | sunset | 4 | COLOUR | 3 | 10 | 90 | no | yes |",
                      orp.private_table(lines))


class EndToEndTest(unittest.TestCase):
    """Synthetic stored runs over 40 days: the replay equals the stored value, the other models disagree."""

    def build(self, stored_value):
        rows = [row("a", day=d, near=stored_value) for d in range(40)]
        values = np.full((40, 3, 4, 4), 100.0)
        values[:, :, :, 0] = 70.0
        values[::2, :, :, 1:] = 0.0
        return rows, values, values[..., 0].copy()

    def analyse(self, rows, values, hourly, tmp):
        os.makedirs(os.path.join(tmp, "obs"))
        stations = [("S", 1.0)] * len(rows)
        with mock.patch.object(oe, "CACHE", tmp), \
                mock.patch.object(orp, "truths", lambda _r, index, _s: {i: ("S", False) for i in index}):
            return orp.analyse(rows, values, hourly, (IDENTITY, IDENTITY), stations, [])

    def test_flips_truth_and_render(self):
        with tempfile.TemporaryDirectory() as tmp:
            s, _ = self.analyse(*self.build(70), tmp)
        self.assertTrue(s["passed"])
        self.assertEqual([15, True], s["chosen"])
        plain = s["per_slot"]["all"]["plain"]
        self.assertEqual((40, 40, 20, 20), (plain["units"], plain["now_down"], plain["blend_down"],
                                            plain["newly_through"]))
        self.assertEqual(1.0, s["right"]["interval"]["reduction"] * 2)
        self.assertEqual(20, s["right"]["flips"]["all"]["blend_right"])
        text = orp.render(json.loads(json.dumps(s)))
        self.assertIn("## 6. Twenty flips", text)
        self.assertIn("**(moves over 10 points)**", text)

    def test_nothing_about_flips_below_the_floor(self):
        rows, values, hourly = self.build(0)
        with tempfile.TemporaryDirectory() as tmp:
            s, lines = self.analyse(rows, values, hourly, tmp)
        self.assertFalse(s["passed"])
        self.assertEqual([], lines)
        self.assertNotIn("per_slot", s)
        self.assertNotIn("twenty", s)
        self.assertIn("Stopped", orp.render(s))


if __name__ == "__main__":
    unittest.main()
