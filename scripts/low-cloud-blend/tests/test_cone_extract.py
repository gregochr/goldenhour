import os
import sys
import unittest
from datetime import datetime, timezone
from unittest import mock

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), os.pardir))

import cone_extract as ce  # noqa: E402
import cone_observe  # noqa: E402
import omio  # noqa: E402


class ReadTest(unittest.TestCase):
    def test_box_read_picks_the_cells(self):
        field = np.arange(10 * 8 * 3).reshape(10, 8, 3)
        cells = np.array([[2, 1], [2, 6], [9, 0]])
        np.testing.assert_array_equal(field[cells[:, 0], cells[:, 1]], ce.read_cells(field, "ukmo", cells))

    def test_unstructured_read_in_segments(self):
        field = np.arange(1000 * 2).reshape(1, 1000, 2)
        cells = np.array([[0, 3], [0, 40], [0, 999]])
        self.assertEqual([[3, 41], [999, 1000]], ce.segments([3, 40, 999]))
        np.testing.assert_array_equal(field[0, cells[:, 1]], ce.read_cells(field, "icon", cells))

    def test_icon_cell_is_not_lost_to_single_precision(self):
        lats = np.array([55.0, 55.01, 55.02], dtype="float32")
        lons = np.array([-2.0, -2.0, -2.0], dtype="float32")
        with mock.patch.object(omio, "native_coordinates", return_value=(lats, lons)):
            self.assertEqual([(0, 0), (0, 1), (0, 2)],
                             ce.icon_cells([(55.001, -2.0), (55.009, -2.0), (55.019, -2.0)]))

    def test_brute_force_agrees_with_the_grid_lookup(self):
        for model in ("ukmo", "arpege", "ecmwf"):
            self.assertEqual(ce.cells_of(model, [(55.04, -1.71)])[0], ce.brute_cell(model, 55.04, -1.71, None))


class ObserveTest(unittest.TestCase):
    VIEW = {"station": "S", "date": "2026-10-10", "event": "sunset", "event_hour": "2026-10-10T17:00:00Z"}

    def judged(self, minute, low):
        when = datetime(2026, 10, 10, 17, minute, tzinfo=timezone.utc)
        return (when, True, {"low": low, "low_no_fog": low, "fog": False})

    def test_report_within_forty_minutes_of_the_hour(self):
        row = cone_observe.row_for(self.VIEW, [self.judged(20, True)])
        self.assertEqual(["ok", "2026-10-10T17:20:00Z", 20, 1, 1, 0], row[4:])
        self.assertEqual(["no_report", ""], cone_observe.row_for(self.VIEW, [self.judged(41, True)])[4:6])
        self.assertEqual("unusable", cone_observe.row_for(self.VIEW, [self.judged(0, None)])[4])


if __name__ == "__main__":
    unittest.main()
