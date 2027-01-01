import os
import sys
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), os.pardir))

import common  # noqa: E402
import cone_common as cc  # noqa: E402
import extract  # noqa: E402
import more_common as mc  # noqa: E402
import more_extract as me  # noqa: E402


def at(day, hour):
    return datetime(2026, 10, day, hour, tzinfo=timezone.utc)


class DmiGridTest(unittest.TestCase):
    def test_corners(self):
        self.assertEqual((0, 0), mc.dmi_nearest(*mc.DMI_FIRST))
        x, y = mc.DMI_X0 + mc.DMI_D * (mc.DMI_NX - 1), mc.DMI_Y0 + mc.DMI_D * (mc.DMI_NY - 1)
        lat, lon = mc.dmi_inverse(x, y)
        self.assertAlmostEqual(62.667618, lat, delta=1e-4)
        self.assertAlmostEqual(40.069855, lon, delta=1e-4)
        self.assertEqual((mc.DMI_NY - 1, mc.DMI_NX - 1), mc.dmi_nearest(lat, lon))

    def test_north_is_up_east_is_right_and_outside_is_none(self):
        j, i = mc.dmi_nearest(55.0, -8.0)
        self.assertGreater(mc.dmi_nearest(56.0, -8.0)[0], j)
        self.assertGreater(mc.dmi_nearest(55.0, -7.0)[1], i)
        self.assertEqual(i, mc.dmi_nearest(56.0, -8.0)[1])  # the central meridian is one column
        self.assertIsNone(mc.dmi_nearest(30.0, -8.0))
        self.assertEqual(mc.OFF_GRID, mc.flat_cell("dmi", 30.0, -8.0))


class GaussianGridTest(unittest.TestCase):
    def test_size_corners_and_line_starts(self):
        self.assertEqual(6599680, mc.O_COUNT)
        self.assertEqual((0, 0), mc.o_position(0))
        self.assertEqual((2559, 19), mc.o_position(mc.O_COUNT - 1))
        total = 0
        for line in range(2 * mc.O_LINES):
            self.assertEqual(total, mc.o_line_start(line))
            total += mc.o_line_points(line)
        self.assertEqual(mc.O_COUNT, total)
        for index in (19, 20, mc.O_COUNT // 2 - 1, mc.O_COUNT // 2, 1234567, 5000000):
            line, column = mc.o_position(index)
            self.assertEqual(index, mc.o_line_start(line) + column)
            self.assertTrue(0 <= column < mc.o_line_points(line))

    def test_every_chosen_point_is_its_own_nearest(self):
        for lat, lon in [(55.0, -1.7), (53.4, -6.3), (50.1, 0.0), (58.9, -0.05), (54.0, 1.5), (-33.0, 151.0)]:
            index = mc.o_nearest(lat, lon)
            got = mc.o_coordinates(index)
            self.assertLess(abs(got[0] - lat), mc.O_DY)
            self.assertLess(abs(got[1] - lon), 360 / mc.o_line_points(mc.o_position(index)[0]))
            self.assertEqual(index, mc.o_nearest(*got))

    def test_west_longitudes_wrap_to_the_end_of_the_line(self):
        line, column = mc.o_position(mc.o_nearest(55.0, -0.3))
        self.assertGreater(column, mc.o_line_points(line) - 20)


class OtherCellsTest(unittest.TestCase):
    def test_flat_cells_and_off_grid(self):
        self.assertEqual(mc.flat_cell("ecmwf", 55.0, -1.7), mc.flat_cell("aifs", 55.0, -1.7))
        self.assertEqual(580 * 1440 + 713, mc.flat_cell("aigfs", 55.0, -1.7))
        self.assertEqual(mc.OFF_GRID, mc.flat_cell("ukmo", 30.0, -1.7))
        self.assertEqual(mc.OFF_GRID, mc.flat_cell("arpege", 10.0, -1.7))

    def test_segments(self):
        self.assertEqual([(3, 41), (999, 1000)], mc.segments([3, 40, 999], 64))
        self.assertEqual([], mc.segments([], 64))


class ReadTest(unittest.TestCase):
    def test_box_and_row_reads(self):
        field = np.arange(721 * 1440).reshape(721, 1440, 1)
        cells = [5 * 1440 + 7, 9 * 1440 + 2]
        np.testing.assert_array_equal([[cells[0]], [cells[1]]], me.read_cells(field, "aifs", cells))
        row = np.arange(9000).reshape(1, 9000, 1)
        np.testing.assert_array_equal([[2], [40], [8000]], me.read_cells(row, "ecmwf9", [2, 40, 8000]))

    def test_wrong_grid_shape_is_refused(self):
        with self.assertRaises(ValueError):
            me.read_cells(np.zeros((10, 10, 1)), "dmi", [3])

    def test_block_cache_returns_the_same_bytes_with_fewer_requests(self):
        blob = bytes(range(256)) * 1000

        class Fs:
            def size(self, path):
                return len(blob)

            def cat_file(self, path, start, end):
                return blob[start:end]

        cached = me.BlockCache(Fs())
        for start, end in [(0, 10), (5, 50), (me.BLOCK - 3, me.BLOCK + 3), (len(blob) - 7, len(blob))]:
            self.assertEqual(blob[start:end], cached.cat_file("f", start=start, end=end))
        self.assertEqual(3, cached.requests)


class BucketFieldTest(unittest.TestCase):
    INIT, HOUR = at(8, 6), at(8, 12)

    def check(self, x=(-1158000, -1156000), y=(-1036000, -1034000), valid=None, reference=None):
        valid = int(self.HOUR.timestamp()) if valid is None else valid
        reference = int(self.INIT.timestamp()) if reference is None else reference
        me.check_bucket_field(np.array(x), np.array(y), valid, reference, self.INIT, self.HOUR)

    def test_a_good_field_passes(self):
        self.check()

    def test_each_bad_field_raises(self):
        for message, bad in [("valid time", {"valid": int(self.INIT.timestamp())}),
                             ("reference time", {"reference": int(self.HOUR.timestamp())}),
                             ("grid origin", {"x": (-1156000, -1154000)}),
                             ("grid origin", {"y": (-1034000, -1032000)}),
                             ("axis direction", {"x": (-1158000, -1160000)}),
                             ("axis direction", {"y": (-1036000, -1038000)})]:
            with self.subTest(bad=bad), self.assertRaisesRegex(ValueError, message):
                self.check(**bad)


class ChoiceAndValueTest(unittest.TestCase):
    def test_linear_values_are_interpolated_and_rounded_half_up(self):
        times = [at(10, 6), at(10, 12)]
        values = np.array([[0.0, 100.0], [10.0, 13.0]], dtype="float32")
        cells = np.array([3, 8])
        self.assertEqual([50, 12], mc.point_values("ecmwf", times, values, cells, [3, 8], at(10, 9)))  # 11.5 -> 12
        self.assertIsNone(mc.point_values("ecmwf", times, values, cells, [3], at(10, 13)))
        self.assertIsNone(mc.point_values("ecmwf", times, values, cells, [3, mc.OFF_GRID], at(10, 9)))
        with self.assertRaises(KeyError):
            mc.point_values("ecmwf", times, values, cells, [4], at(10, 9))

    def test_a_missing_value_stays_missing(self):
        values = np.array([[np.nan, 100.0]], dtype="float32")
        self.assertIsNone(mc.point_values("dmi", [at(10, 6), at(10, 12)], values, np.array([1]), [1], at(10, 9)))

    def test_a_run_starting_after_the_hour_is_passed_over(self):
        def run(init, first):
            return {"init": init, "available": init + timedelta(hours=4), "times": [first, init + timedelta(days=5)]}

        old, new = run(at(9, 12), at(9, 18)), run(at(9, 18), at(10, 0))
        self.assertIs(old, common.choose_run([old, new], at(9, 23), at(9, 21)))

    def test_a_stored_run_lacking_a_cell_is_fetched_again_with_all_of_them(self):
        with mock.patch.object(me, "stored", return_value=(np.array([1, 2]), None, None)):
            self.assertEqual([], me.lacking(None, {("dmi", "r"): {2}}))
            self.assertEqual([("dmi", "r", [1, 2, 5])], me.lacking(None, {("dmi", "r"): {5}}))


class HermiteTest(unittest.TestCase):
    TIMES = [at(10, 0) + timedelta(hours=6 * k) for k in range(5)]

    def test_midway_uses_the_two_steps_each_side(self):
        # halfway the curve is (-A + 9B + 9C - E) / 16
        self.assertAlmostEqual((-10 + 9 * 20 + 9 * 60 - 30) / 16,
                               mc.hermite_at(self.TIMES, [10, 20, 60, 30, 0], at(10, 9)))

    def test_an_uneven_fraction_by_hand(self):
        # A 0, B 0, C 100, E 100 at f = 1/6: a = -100, b = 150, c = 50
        self.assertAlmostEqual(-100 / 216 + 150 / 36 + 50 / 6, mc.hermite_at(self.TIMES, [0, 0, 100, 100, 0], at(10, 7)))

    def test_ends_repeat_the_nearest_step(self):
        self.assertAlmostEqual((-20 + 9 * 20 + 9 * 60 - 30) / 16, mc.hermite_at(self.TIMES, [20, 60, 30, 0, 0], at(10, 3)))
        self.assertAlmostEqual((-30 + 9 * 20 + 9 * 60 - 60) / 16, mc.hermite_at(self.TIMES, [0, 0, 30, 20, 60], at(10, 21)))

    def test_clamped_on_steps_and_outside(self):
        self.assertEqual(100.0, mc.hermite_at(self.TIMES, [0, 100, 100, 0, 0], at(10, 9)))
        self.assertEqual(0.0, mc.hermite_at(self.TIMES, [100, 0, 0, 100, 0], at(10, 9)))
        self.assertEqual(60.0, mc.hermite_at(self.TIMES, [10, 20, 60, np.nan, 0], at(10, 12)))
        self.assertIsNone(mc.hermite_at(self.TIMES, [10, 20, 60, 30, 0], at(11, 1)))

    def test_a_missing_neighbour_invents_nothing(self):
        for k in range(4):
            values = [10.0, 20.0, 60.0, 30.0, 0.0]
            values[k] = np.nan
            self.assertIsNone(mc.hermite_at(self.TIMES, values, at(10, 9)))

    def test_only_the_six_hourly_ai_models_use_it(self):
        values = [0.0, 0.0, 100.0, 100.0, 0.0]
        for model in ("aifs", "aigfs"):
            self.assertAlmostEqual(12.037, mc.value_at(model, self.TIMES, values, at(10, 7)), places=3)
        for model in ("ecmwf", "ecmwf9", "dmi", "ukmo"):
            self.assertAlmostEqual(100 / 6, mc.value_at(model, self.TIMES, values, at(10, 7)))


class Runs:
    """A selector holding one run a model."""

    def __init__(self, cells):
        self.cells = cells

    def runs(self, model):
        return [{"run": "2026100800", "init": at(8, 0), "available": at(8, 6), "times": None}]

    def data(self, model, run):
        times = [at(8, 0) + timedelta(hours=h) for h in range(0, 96, 6)]
        return {"cells": np.array(self.cells), "values": np.full((len(self.cells), len(times)), 40.0, "float32"),
                "times": times}


class AssembleTest(unittest.TestCase):
    VIEW = {"station": "S", "date": "2026-10-09", "event": "sunrise", "event_time": "2026-10-09T06:40:00Z",
            "event_hour": "2026-10-09T07:00:00Z"}

    def test_shape_blanks_and_counts(self):
        cells = {("uk", "dmi"): np.array([[1, 2, 3, 4]]), ("uk", "aifs"): np.array([[1, 2, 3, mc.OFF_GRID]])}
        rows, counts = me.assemble("uk", [self.VIEW], cells, ["dmi", "aifs"], Runs([1, 2, 3, 4]))
        header = me.header_of("uk", ["dmi", "aifs"])
        self.assertEqual(["overnight", "evening"], [r[3] for r in rows])
        self.assertTrue(all(len(r) == len(header) for r in rows))
        row = dict(zip(header, rows[0]))
        self.assertEqual([40, 40, 40, 40], [row[f"dmi_{p}"] for p in cc.POINTS])
        self.assertEqual("2026-10-08T00:00:00Z", row["dmi_run"])
        self.assertEqual(["", "", "", "", ""], [row[f"aifs_{p}"] for p in cc.POINTS] + [row["aifs_run"]])
        self.assertEqual({"overnight needed": 1, "overnight off_grid": 1, "evening needed": 1, "evening off_grid": 1},
                         dict(counts["aifs"]))
        self.assertNotIn("ukmo_source", header)

    def test_an_added_model_is_removed_from_the_first_tests_list(self):
        before = dict(common.MODELS)
        with mock.patch.object(extract, "index_model", return_value={}) as index:
            me.index_model("dmi", "dmi_harmonie_arome_europe")
        index.assert_called_once()
        self.assertEqual(before, common.MODELS)


if __name__ == "__main__":
    unittest.main()
