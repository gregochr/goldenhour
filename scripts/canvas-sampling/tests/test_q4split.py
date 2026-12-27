"""Tests for q4split.py on synthetic rows."""
import os
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..'))
sys.path.insert(0, HERE)
import q4split  # noqa: E402
from test_cs1 import _write_forecasts, mk, slots_of  # noqa: E402

CONE = dict(solar_low_cloud=80, cv_horizon_low_cloud=20.0, low_cloud=50, cv_observer_low_cloud=40.0,
            cv_horizon_low_min=10.0, cv_horizon_low_max=60.0, azimuth_deg=285.0,
            cv_horizon_sample_lat=55.5, cv_horizon_sample_lon=1.0, loc_is_coastal_tidal=True,
            region_name='North East')


class ClassifierTest(unittest.TestCase):
    def test_land_points(self):
        for lat, lon in [(55.95, -3.19), (53.96, -1.08), (53.48, -2.24), (53.35, -6.26)]:
            self.assertTrue(q4split.is_land(lat, lon), (lat, lon))
        self.assertEqual(q4split.surface_class(53.96, -1.08), 'land')
        self.assertEqual(q4split.surface_class(53.48, -2.24), 'land')
        self.assertEqual(q4split.surface_class(53.35, -6.26), 'land')

    def test_sea_points(self):
        self.assertEqual(q4split.surface_class(55.5, 1.0), 'sea')
        self.assertEqual(q4split.surface_class(54.0, -5.5), 'sea')
        self.assertFalse(q4split.is_land(55.5, 1.0))

    def test_forth_is_near_coast_or_sea(self):
        self.assertIn(q4split.surface_class(56.0, -3.0), ('near_coast', 'sea'))

    def test_unknown(self):
        self.assertEqual(q4split.surface_class(None, 1.0), 'unknown')


class StatsTest(unittest.TestCase):
    def test_bias_and_mae(self):
        st = q4split.bias_stats([('2026-06-01', 10.0), ('2026-06-02', -4.0), ('2026-06-03', 12.0)])
        self.assertEqual(st['n'], 3)
        self.assertEqual(st['dates'], 3)
        self.assertAlmostEqual(st['bias'], 6.0)
        self.assertAlmostEqual(st['mae'], 26.0 / 3)
        self.assertLessEqual(st['lo'], st['bias'] + 1e-9)
        self.assertGreaterEqual(st['hi'], st['bias'] - 1e-9)

    def test_empty(self):
        self.assertIsNone(q4split.bias_stats([])['bias'])

    def test_season_split_and_bands(self):
        rows = [mk(date='2026-06-10', loc=1, **CONE), mk(date='2026-09-10', loc=1, **CONE),
                mk(date='2026-05-01', loc=2, **CONE), mk(date='2026-08-31', loc=3, **CONE)]
        slots = slots_of(rows)
        by = {s['date']: q4split.season(s) for s in slots}
        self.assertEqual(by['2026-06-10'], 'summer')
        self.assertEqual(by['2026-09-10'], 'rest')
        self.assertEqual(by['2026-05-01'], 'summer')
        self.assertEqual(by['2026-08-31'], 'summer')
        self.assertEqual(q4split.azimuth_band(slots[0]), '270-299')
        self.assertEqual(q4split.forecast_band(slots[0]), '80-100')


class CliTest(unittest.TestCase):
    def test_end_to_end(self):
        rows = [mk(date='2026-06-10', loc=1, **CONE), mk(date='2026-06-11', loc=1, event='SUNRISE', **CONE),
                mk(date='2026-10-10', loc=2, **dict(CONE, solar_low_cloud=25, cv_horizon_low_cloud=20.0))]
        with tempfile.TemporaryDirectory() as d:
            fc = os.path.join(d, 'canvas_forecasts.csv')
            _write_forecasts(fc, rows)
            old = os.getcwd()
            os.chdir(d)
            try:
                self.assertEqual(q4split.main(['canvas_forecasts.csv', '--out', 'out']), 0)
                with open(os.path.join(d, 'out', 'q4split.md'), encoding='utf-8') as f:
                    text = f.read()
                with open(os.path.join(d, 'out', 'q4split.csv'), encoding='utf-8') as f:
                    csv_text = f.read()
                with self.assertRaises(SystemExit):
                    q4split.main(['../x.csv', '--out', 'out'])
            finally:
                os.chdir(old)
        for h in ('## 1. Observer control', '## 2. Event', '## 5. Sea vs land', '## 6. Robustness',
                  '## 8. Level', 'How to read this', 'summer', 'rest'):
            self.assertIn(h, text)
        self.assertIn('observer_control', csv_text)


if __name__ == '__main__':
    unittest.main()
