"""The far-point step, on made-up runs and rows: no file of real forecasts is read."""
import json
import os
import sys
import tempfile
import unittest
from datetime import date, datetime, timedelta, timezone

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), os.pardir))

import twoday_common as tc  # noqa: E402
import twoday_far as tf  # noqa: E402

START = datetime(2026, 10, 7, 12, tzinfo=timezone.utc)
VIEW = {"station": "A", "date": "2026-10-09", "event": "sunrise", "event_hour": "2026-10-09T07:00:00Z"}
DAY, HOUR = date(2026, 10, 9), datetime(2026, 10, 9, 7, tzinfo=timezone.utc)


def row(lead, models=tc.MODELS, position=1):
    times = [START + timedelta(hours=3 * k) for k in range(20)]
    values = np.array([np.arange(20) * 3.0 + 10 * c for c in range(3)])
    entry = {"times": times, "values": values}
    run = {m: {"run": "x", "init": START} for m in models}
    where = {m: np.array([position]) for m in tc.MODELS}
    out = tf.assemble_row(VIEW, DAY, HOUR, lead, run, lambda m, r: entry, where, 0)
    assert len(out) == len(tf.header())
    return dict(zip(tf.header(), out))


class RowTest(unittest.TestCase):
    def test_leads_2_and_3_hold_the_four_blend_models_only(self):
        r = row(2)
        self.assertEqual(["53"] * 4, [r[f"{m}_far"] for m in tc.BLEND])  # a straight series: 43 hours on, plus 10 for the cell
        self.assertEqual(("", ""), (r["ukmo_run"], r["ukmo_far"]))

    def test_lead_1_holds_the_2km_model_only(self):
        r = row(1)
        self.assertEqual("53", r["ukmo_far"])
        self.assertEqual([""] * 4, [r[f"{m}_run"] for m in tc.BLEND])

    def test_no_run_and_outside_the_grid_are_told_apart(self):
        self.assertEqual("", row(2, models=["glob"])["icon_run"])
        outside = row(2, position=-1)
        self.assertNotEqual("", outside["icon_run"])
        self.assertEqual("", outside["icon_far"])
        counts = tf.counts_of([[outside[k] for k in tf.header()]])
        self.assertEqual(1, counts["missing"]["lead 2 icon: value missing"])


class CellTest(unittest.TestCase):
    def test_only_an_outside_grid_error_is_swallowed(self):
        def outside(p, t):
            raise ValueError("1,2 outside the grid")

        def broken(p, t):
            raise ValueError("shape")

        self.assertIsNone(tf.cell_or_outside(outside, (1, 2), 0))
        with self.assertRaises(ValueError):
            tf.cell_or_outside(broken, (1, 2), 0)

    def test_pack_marks_outside_points(self):
        cells, position = tf.pack([((2, 2), (2, 2)), None, ((1, 1), (1, 2))])
        self.assertEqual([(1, 1), (2, 2)], cells)
        self.assertEqual([1, -1, 0], position)

    def test_the_old_cache_is_copied_and_never_used_as_the_far_cache(self):
        with tempfile.TemporaryDirectory() as old, tempfile.TemporaryDirectory() as new:
            with open(os.path.join(old, "runs_glob.json"), "w") as fh:
                fh.write("{}")
            with self.assertRaises(SystemExit):
                tf.copy_inputs(old, old)
            tf.copy_inputs(old, new)
            self.assertEqual(["runs_glob.json"], os.listdir(old))
            self.assertTrue(os.path.exists(os.path.join(new, "runs_glob.json")))


def far_row(day, lead, values, station="A"):
    r = {k: "" for k in tf.header()}
    r.update(station=station, date=day, event="sunrise", lead=str(lead))
    models = ["ukmo"] if lead == 1 else tc.BLEND
    r.update({f"{m}_far": v for m, v in zip(models, values)})
    return r


class FitTest(unittest.TestCase):
    def test_blend_and_target_are_whole_percents_rounded_half_up(self):
        rows = [far_row("2026-10-20", 1, ["40.5"]), far_row("2026-10-20", 2, ["10.5", "11", "12", "12"])]
        raw, target, days = tf.tuning_units(rows, 2)
        self.assertEqual(([12], [41], ["2026-10-20"]), (raw.tolist(), target.tolist(), days))  # 46/4 = 11.5

    def test_a_missing_member_or_target_means_no_unit(self):
        rows = [far_row("2026-10-20", 1, ["40"]), far_row("2026-10-20", 2, ["1", "", "1", "1"]),
                far_row("2026-10-21", 2, ["1", "1", "1", "1"])]
        self.assertEqual([], tf.tuning_units(rows, 2)[2])

    def test_only_tuning_days_are_read(self):
        rows = []
        for day in ("2026-10-08", "2026-11-15"):  # outside: their values are not even parsed
            rows += [far_row(day, 1, ["junk"]), far_row(day, 3, ["junk"] * 4)]
        rows += [far_row("2026-10-09", 1, ["5"]), far_row("2026-10-09", 3, ["5"] * 4),
                 far_row("2026-10-10", 1, ["5"]), far_row("2026-10-10", 3, ["5"] * 4)]
        self.assertEqual(["2026-10-10"], tf.tuning_units(rows, 3)[2])  # lead 3 starts a day later
        self.assertEqual(date(2026, 11, 14), tc.LAST_TUNING)


class VectorTest(unittest.TestCase):
    def test_point_mean_rounds_half_up_and_needs_every_member(self):
        self.assertEqual(1, tf.point_mean([0, 0, 0, 2]))  # 0.5
        self.assertEqual(2, tf.point_mean([1, 1, 2, 2]))  # 1.5
        self.assertEqual(0, tf.point_mean([0, 0, 0, 1]))
        self.assertIsNone(tf.point_mean([0, None, 0, 0]))

    def test_the_cone_mean_is_rounded_down(self):
        table = list(range(101))
        case = tf.cone_case(2, [[1] * 4, [0] * 4, [0] * 4], table)
        self.assertEqual((0, 0), (case["raw"], case["mapped"]))
        self.assertIsNone(tf.cone_case(2, [[1] * 4, [None] * 4, [1] * 4], table)["mapped"])

    def test_the_committed_vectors_follow_the_committed_tables(self):
        with open(tf.data_file(tf.VECTORS)) as fh:
            held = json.load(fh)
        self.assertEqual(json.loads(json.dumps(tf.vectors())), held)
        cone, far, _ = tf.tables()
        for kind, table in (("cone", cone), ("far", far)):
            self.assertEqual({1, 2, 3}, {c["lead"] for c in held[kind]})
            for c in held[kind]:
                if c["mapped"] is not None:
                    self.assertEqual(table[c["lead"]][c["raw"]], c["mapped"])
            self.assertTrue(any(c["mapped"] is None for c in held[kind]))

    def test_the_frozen_two_day_choice_is_untouched(self):
        self.assertEqual("b398278a11f86cecb50a909334c3f3a0c1674847aa89dae74f8486031865d39e",
                         tf.bs.sha(tf.data_file("choice.json")))


class BearingTest(unittest.TestCase):
    def test_due_north_and_east(self):
        self.assertAlmostEqual(0.0, tf.initial_bearing((50, 0), (51, 0)))
        self.assertAlmostEqual(90.0, tf.initial_bearing((0, 0), (0, 1)))


if __name__ == "__main__":
    unittest.main()
