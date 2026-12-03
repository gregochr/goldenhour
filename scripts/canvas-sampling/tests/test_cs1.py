"""Tests for cs1.py on synthetic rows."""
import csv
import itertools
import os
import re
import sys
import tempfile
import unittest
from datetime import datetime

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..')
sys.path.insert(0, ROOT)
import cs1  # noqa: E402
import premise  # noqa: E402

_ids = itertools.count(1)


def mk(date='2026-10-13', loc=1, event='SUNSET', lead=0, **kw):
    """A parsed row; the event is 17:10 and the run 10:00 the same day unless given."""
    base = {c: None for c in premise.COLUMNS}
    base.update({c: None for c in cs1.NEW_COLUMNS})
    y, m, d = (int(x) for x in date.split('-'))
    base.update({
        'location_id': loc, 'target_date': date, 'target_type': event, 'days_ahead': lead,
        'forecast_run_at': datetime(y, m, d, 10, 0, 0), 'solar_event_time': datetime(y, m, d, 17, 10, 0),
        'evaluation_model': 'SONNET_55', 'batch_state': 'SCORED', 'rating': 4, 'loc_name': 'Somewhere',
        'loc_lat': 54.9, 'loc_lon': -1.6, 'loc_region_id': 1, 'loc_types': 'LANDSCAPE', 'cv_id': 1,
    })
    base.update(kw)
    base['evaluation_id'] = kw.get('evaluation_id', next(_ids))
    return base


def slots_of(rows):
    return premise.build_slots(rows)[0]


class AucTest(unittest.TestCase):
    def test_all_good_above(self):
        self.assertEqual(cs1.auc([5, 6], [1, 2]), 1.0)

    def test_inverse(self):
        self.assertEqual(cs1.auc([1, 2], [5, 6]), 0.0)

    def test_ties_count_half(self):
        self.assertEqual(cs1.auc([3, 3], [3, 3]), 0.5)
        self.assertAlmostEqual(cs1.auc([3, 5], [3]), 0.75)

    def test_empty_class_is_none(self):
        self.assertIsNone(cs1.auc([], [1]))
        self.assertIsNone(cs1.auc([1], []))


class ClassingTest(unittest.TestCase):
    def test_boundaries(self):
        self.assertEqual(cs1.classify(4.0), 'good')
        self.assertEqual(cs1.classify(2.0), 'bad')
        self.assertIsNone(cs1.classify(3.0))
        self.assertIsNone(cs1.classify(3.99))
        self.assertIsNone(cs1.classify(2.01))

    def test_units_mean_and_unstarred_excluded(self):
        rows = [mk(loc=1), mk(loc=2), mk(loc=3)]
        ratings = {(1, '2026-10-13', 'SUNSET'): [{'rating': 5, 'seen': 'COLOUR'}],
                   (2, '2026-10-13', 'SUNSET'): [{'rating': 3, 'seen': 'COLOUR'}],
                   (3, '2026-10-13', 'SUNSET'): [{'rating': None, 'seen': None}]}  # no star: ignored
        built = cs1.build_units(rows, slots_of(rows), ratings)
        self.assertEqual(len(built['units']), 1)
        self.assertEqual(built['units'][0]['mean_rating'], 4.0)
        self.assertTrue(built['units'][0]['good'])
        self.assertEqual(built['units'][0]['locations'], 2)

    def test_three_star_mean_is_excluded_and_counted(self):
        rows = [mk(loc=1)]
        ratings = {(1, '2026-10-13', 'SUNSET'): [{'rating': 3, 'seen': 'COLOUR'}]}
        built = cs1.build_units(rows, slots_of(rows), ratings)
        self.assertEqual(built['units'], [])
        self.assertEqual(built['excluded3'], 1)

    def test_predictors_average_over_rated_locations(self):
        rows = [mk(loc=1, cv_observer_mid_cloud=10.0, cv_observer_high_cloud=30.0,
                   cv_horizon_mid_cloud=0.0, cv_horizon_high_cloud=20.0,
                   mid_cloud=40, high_cloud=60, solar_mid_cloud=5, solar_high_cloud=15),
                mk(loc=2, cv_observer_mid_cloud=50.0, cv_observer_high_cloud=20.0,
                   cv_horizon_mid_cloud=10.0, cv_horizon_high_cloud=0.0,
                   mid_cloud=80, high_cloud=20, solar_mid_cloud=25, solar_high_cloud=5)]
        ratings = {(1, '2026-10-13', 'SUNSET'): [{'rating': 5, 'seen': 'COLOUR'}],
                   (2, '2026-10-13', 'SUNSET'): [{'rating': 5, 'seen': 'COLOUR'}]}
        u = cs1.build_units(rows, slots_of(rows), ratings)['units'][0]
        self.assertEqual(u['era5_oh'], 40.0)    # (30 + 50) / 2
        self.assertEqual(u['era5_cone'], 15.0)  # (20 + 10) / 2
        self.assertEqual(u['fc_oh'], 70.0)      # (60 + 80) / 2
        self.assertEqual(u['fc_cone'], 20.0)    # (15 + 25) / 2


class VerdictTest(unittest.TestCase):
    def test_pass_at_every_threshold_exactly(self):
        self.assertEqual(cs1.decide(15, 5, 10, 0.10, 0.0001)[0], 'PASS')
        self.assertEqual(cs1.decide(15, 10, 5, 0.10, 0.0001)[0], 'PASS')

    def test_one_date_short(self):
        st, why = cs1.decide(14, 7, 7, 0.5, 0.2)
        self.assertEqual(st, 'INCONCLUSIVE')
        self.assertIn('14 rated dates, need 15', why)

    def test_one_per_class_short(self):
        st, why = cs1.decide(20, 4, 16, 0.5, 0.2)
        self.assertEqual(st, 'INCONCLUSIVE')
        self.assertIn('4 good, 16 bad, need 5 each', why)
        self.assertEqual(cs1.decide(20, 16, 4, 0.5, 0.2)[0], 'INCONCLUSIVE')

    def test_delta_below_threshold(self):
        st, why = cs1.decide(20, 10, 10, 0.099, 0.05)
        self.assertEqual(st, 'INCONCLUSIVE')
        self.assertIn('below', why)

    def test_lower_bound_zero_fails(self):
        st, why = cs1.decide(20, 10, 10, 0.3, 0.0)
        self.assertEqual(st, 'INCONCLUSIVE')
        self.assertIn('lower bound', why)
        self.assertEqual(cs1.decide(20, 10, 10, 0.3, None)[0], 'INCONCLUSIVE')

    def test_undefined_delta(self):
        self.assertEqual(cs1.decide(20, 10, 10, None, None)[0], 'INCONCLUSIVE')

    def test_eight_dates_reason_text(self):
        _, why = cs1.decide(8, 3, 2, 0.4, 0.1)
        self.assertEqual(why, '8 rated dates, need 15; 3 good, 2 bad, need 5 each')


class Q0Test(unittest.TestCase):
    def test_lead_split_and_matching_ratings(self):
        rows = [mk(loc=1, lead=0, low_cloud=80, rating=5, cv_observer_low_cloud=70.0),
                mk(loc=2, lead=1, low_cloud=60, rating=4, cv_observer_low_cloud=10.0),
                mk(loc=3, lead=1, low_cloud=59, rating=4),   # below 60
                mk(loc=4, lead=2, low_cloud=90, rating=3),   # not a go
                mk(loc=5, lead=3, low_cloud=90, rating=4)]
        ratings = {(1, '2026-10-13', 'SUNSET'): [{'rating': 2, 'seen': 'COLOUR'}]}
        lines, table, matched = cs1.q0(slots_of(rows), ratings)
        by_lead = {r[0]: r for r in table}
        self.assertEqual(by_lead['T+0'][1], 1)
        self.assertEqual(by_lead['T+1'][1], 1)
        self.assertEqual(by_lead['T+2'][1], 0)
        self.assertEqual(by_lead['T+3'][1], 1)
        self.assertEqual(by_lead['T+0'][5], '1/1')
        self.assertEqual(by_lead['T+1'][5], '0/1')
        self.assertEqual(len(matched), 1)
        self.assertEqual(matched[0][:3], [1, '2026-10-13', 'SUNSET'])


class SeenTagTest(unittest.TestCase):
    def test_load_ratings_counts_every_star_and_header_counts(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, 'r.csv')
            with open(p, 'w') as f:
                f.write('location_id,event_date,event_type,rating,seen,forecast_rating\n'
                        '1,2026-10-13,SUNSET,5,COLOUR,4\n2,2026-10-13,SUNSET,2,FLAT,4\n'
                        '3,2026-10-13,SUNSET,3,,4\n4,2026-10-13,SUNSET,,,4\n')
            old = os.getcwd()
            os.chdir(d)
            try:
                ratings = cs1.load_ratings('r.csv')
            finally:
                os.chdir(old)
        self.assertEqual(ratings[(1, '2026-10-13', 'SUNSET')], [{'rating': 5, 'seen': 'COLOUR'}])
        self.assertEqual(ratings[(3, '2026-10-13', 'SUNSET')], [{'rating': 3, 'seen': None}])
        self.assertEqual(ratings[(4, '2026-10-13', 'SUNSET')], [{'rating': None, 'seen': None}])
        head = '\n'.join(cs1.header([mk()], [], ratings))
        self.assertIn('4 rows, 3 with a star (didn\'t-see-it: 1)', head)
        self.assertIn('-  1, COLOUR 1, FLAT 1'.replace('-  1', '- 1'), head)

    def test_unit_counts_flat_and_untagged_stars_and_lists_tags(self):
        rows = [mk(loc=1), mk(loc=2), mk(loc=3)]
        ratings = {(1, '2026-10-13', 'SUNSET'): [{'rating': 5, 'seen': 'COLOUR'}],
                   (2, '2026-10-13', 'SUNSET'): [{'rating': 4, 'seen': 'FLAT'}],
                   (3, '2026-10-13', 'SUNSET'): [{'rating': 4, 'seen': None}]}
        u = cs1.build_units(rows, slots_of(rows), ratings)['units'][0]
        self.assertEqual(u['locations'], 3)
        self.assertEqual(u['tags'], '-, COLOUR, FLAT')


class Q0AllLeadsTest(unittest.TestCase):
    def test_earlier_lead_survives_a_later_t0_run(self):
        rows = [mk(loc=1, lead=3, low_cloud=80, rating=4, forecast_run_at=datetime(2026, 10, 10, 10, 0)),
                mk(loc=1, lead=0, low_cloud=10, rating=2)]
        _, table, _ = cs1.q0(cs1.lead_slots(rows), {})
        by = {r[0]: r for r in table}
        self.assertEqual(by['T+3'][1], 1)
        self.assertEqual(by['T+0'][1], 0)


class PathConfinementTest(unittest.TestCase):
    def setUp(self):
        self.old = os.getcwd()
        self.tmp = tempfile.TemporaryDirectory()
        os.chdir(self.tmp.name)

    def tearDown(self):
        os.chdir(self.old)
        self.tmp.cleanup()

    def test_inside_ok_and_escape_rejected(self):
        self.assertTrue(cs1.safe_path('a/b.csv').startswith(os.path.realpath(self.tmp.name)))
        with self.assertRaises(SystemExit):
            cs1.safe_path('../escape.csv')
        with self.assertRaises(SystemExit):
            cs1.safe_path('/etc/passwd')

    def test_main_rejects_outside_path(self):
        with self.assertRaises(SystemExit):
            cs1.main(['../x.csv', '--ratings', 'r.csv', '--out', 'out'])


class Q1Test(unittest.TestCase):
    def test_phantom_and_missed_thresholds(self):
        self.assertTrue(cs1.is_phantom(50, 19.9))
        self.assertFalse(cs1.is_phantom(49.9, 0))
        self.assertFalse(cs1.is_phantom(80, 20))
        self.assertTrue(cs1.is_missed(19.9, 50))
        self.assertFalse(cs1.is_missed(20, 90))
        self.assertFalse(cs1.is_missed(0, 49.9))

    def test_table_counts_and_bands(self):
        rows = [mk(loc=1, mid_cloud=80, high_cloud=10, cv_observer_mid_cloud=5.0, cv_observer_high_cloud=10.0),
                mk(loc=2, mid_cloud=5, high_cloud=10, cv_observer_mid_cloud=60.0, cv_observer_high_cloud=10.0,
                   rating=2),
                mk(loc=3, mid_cloud=5, high_cloud=10, cv_observer_mid_cloud=5.0, cv_observer_high_cloud=10.0,
                   rating=None, triage_reason='X'),
                mk(loc=4, lead=2, mid_cloud=5, high_cloud=10, cv_observer_mid_cloud=5.0,
                   cv_observer_high_cloud=10.0)]  # T+2 is out of scope
        _, out = cs1.q1(slots_of(rows))
        by = {r[0]: r for r in out}
        self.assertEqual(by['all'][1], 3)
        self.assertTrue(by['all'][5].startswith('1/3'))
        self.assertTrue(by['all'][6].startswith('1/3'))
        self.assertEqual(by['rating 4-5'][1], 1)
        self.assertEqual(by['rating 1-2'][1], 1)
        self.assertEqual(by['rating unrated/triaged'][1], 1)


class Q2EndToEndTest(unittest.TestCase):
    def _fixture(self, n_dates):
        rows, ratings = [], {}
        for i in range(n_dates):
            date = '2026-10-%02d' % (i + 1)
            good = i % 2 == 0
            oh = 80.0 if good else 10.0
            rows.append(mk(date=date, loc=1, cv_observer_mid_cloud=oh, cv_observer_high_cloud=oh,
                           cv_horizon_mid_cloud=30.0, cv_horizon_high_cloud=30.0,
                           mid_cloud=oh, high_cloud=oh, solar_mid_cloud=30, solar_high_cloud=30))
            ratings[(1, date, 'SUNSET')] = [{'rating': 5 if good else 1, 'seen': 'COLOUR'}]
        return rows, ratings

    def test_small_sample_is_inconclusive_and_does_not_crash(self):
        rows, ratings = self._fixture(8)
        built = cs1.build_units(rows, slots_of(rows), ratings)
        lines, _, res = cs1.q2(built)
        self.assertEqual(res['ERA5']['status'], 'INCONCLUSIVE')
        self.assertIn('8 rated dates, need 15', '\n'.join(lines))

    def test_sixteen_date_events_on_eight_dates_is_inconclusive(self):
        rows, ratings = [], {}
        for i in range(8):
            date = '2026-10-%02d' % (i + 1)
            good = i % 2 == 0
            oh = 80.0 if good else 10.0
            for ev in ('SUNRISE', 'SUNSET'):
                rows.append(mk(date=date, loc=1, event=ev, cv_observer_mid_cloud=oh, cv_observer_high_cloud=oh,
                               cv_horizon_mid_cloud=30.0, cv_horizon_high_cloud=30.0,
                               mid_cloud=oh, high_cloud=oh, solar_mid_cloud=30, solar_high_cloud=30))
                ratings[(1, date, ev)] = [{'rating': 5 if good else 1, 'seen': 'COLOUR'}]
        built = cs1.build_units(rows, slots_of(rows), ratings)
        self.assertEqual(len(built['units']), 16)
        _, _, res = cs1.q2(built)
        self.assertEqual(res['ERA5']['status'], 'INCONCLUSIVE')
        self.assertIn('8 rated dates, need 15', res['ERA5']['reason'])

    def test_fifteen_dates_passes_the_date_gate(self):
        rows, ratings = self._fixture(15)
        built = cs1.build_units(rows, slots_of(rows), ratings)
        _, _, res = cs1.q2(built)
        self.assertNotIn('rated dates', res['ERA5']['reason'])
        self.assertEqual(res['ERA5']['status'], 'PASS')

    def test_large_clean_sample_passes(self):
        rows, ratings = self._fixture(24)
        built = cs1.build_units(rows, slots_of(rows), ratings)
        _, _, res = cs1.q2(built)
        self.assertEqual(res['ERA5']['status'], 'PASS')
        self.assertGreaterEqual(res['ERA5']['dauc'], 0.10)

    def test_no_ratings_at_all(self):
        rows = [mk()]
        built = cs1.build_units(rows, slots_of(rows), {})
        lines, _, res = cs1.q2(built)
        self.assertEqual(res['ERA5']['status'], 'INCONCLUSIVE')


class ExportSqlTest(unittest.TestCase):
    def _aliases(self, path):
        text = open(path, encoding='utf-8').read()
        select = text.split('SELECT', 1)[1].split('FROM forecast_evaluation', 1)[0]
        select = re.sub(r'--[^\n]*', '', select)
        return re.findall(r'AS\s+(\w+)\s*,?\s*(?=\n|$)', select)

    def test_new_columns_and_tide_types_last(self):
        cols = self._aliases(os.path.join(ROOT, 'export_canvas.sql'))
        self.assertIn('far_solar_cloud_250hpa', cols)
        self.assertIn('far_solar_cloud_200hpa', cols)
        self.assertEqual(cols[-1], 'loc_tide_types')
        self.assertEqual(cols.index('far_solar_cloud_250hpa'), cols.index('far_solar_cloud_300hpa') + 1)
        self.assertEqual(cols.index('far_solar_cloud_200hpa'), cols.index('far_solar_cloud_250hpa') + 1)
        self.assertIn('days_ahead', cols)

    def test_superset_of_the_shared_export_in_order(self):
        base = self._aliases(os.path.join(ROOT, '..', 'far-cloud-p1', 'export_forecasts.sql'))
        new = [c for c in self._aliases(os.path.join(ROOT, 'export_canvas.sql'))
               if c not in cs1.NEW_COLUMNS]
        self.assertEqual(base, new)


HEADER = premise.COLUMNS + list(cs1.NEW_COLUMNS) + ['loc_tide_types']


def _write_forecasts(path, rows):
    with open(path, 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        w.writerow(HEADER)
        for r in rows:
            out = []
            for c in HEADER:
                v = r.get(c)
                if isinstance(v, datetime):
                    v = v.strftime('%Y-%m-%dT%H:%M:%S')
                out.append('' if v is None else v)
            w.writerow(out)


class CliSmokeTest(unittest.TestCase):
    def test_end_to_end(self):
        rows = [mk(date='2026-10-13', loc=1, low_cloud=80, mid_cloud=50, high_cloud=60, rating=5,
                   cv_observer_low_cloud=70.0, cv_observer_mid_cloud=40.0, cv_observer_high_cloud=10.0,
                   cv_horizon_mid_cloud=5.0, cv_horizon_high_cloud=5.0, cv_horizon_low_cloud=20.0,
                   solar_low_cloud=10, solar_mid_cloud=10, solar_high_cloud=10,
                   far_solar_mid_cloud=30, far_solar_high_cloud=40, cv_far_mid_cloud=20.0, cv_far_high_cloud=20.0,
                   far_solar_cloud_850hpa=10.0, far_solar_cloud_250hpa=55.0, far_solar_cloud_200hpa=60.0),
                mk(date='2026-10-14', loc=1, mid_cloud=5, high_cloud=5, rating=2,
                   cv_observer_mid_cloud=5.0, cv_observer_high_cloud=5.0)]
        with tempfile.TemporaryDirectory() as d:
            fc = os.path.join(d, 'canvas_forecasts.csv')
            rt = os.path.join(d, 'outcome_ratings.csv')
            _write_forecasts(fc, rows)
            with open(rt, 'w', newline='') as f:
                f.write('location_id,event_date,event_type,rating,seen,forecast_rating\n'
                        '1,2026-10-13,SUNSET,2,COLOUR,5\n1,2026-10-14,SUNSET,,,2\n')
            out = os.path.join(d, 'out')
            old = os.getcwd()
            os.chdir(d)
            try:
                self.assertEqual(cs1.main([fc, '--ratings', rt, '--out', out]), 0)
            finally:
                os.chdir(old)
            text = open(os.path.join(out, 'cs1.md'), encoding='utf-8').read()
            for h in ('## Q0.', '## Q1.', '## Q2.', '## Q3.', '## Q4.', 'INCONCLUSIVE', 'Q3 gates CS4a',
                      'decides nothing'):
                self.assertIn(h, text)
            self.assertTrue(os.path.exists(os.path.join(out, 'q2_units.csv')))
            os.chdir(d)
            try:
                loaded = cs1.load_rows(fc)
            finally:
                os.chdir(old)
            self.assertEqual(loaded[0]['far_solar_cloud_250hpa'], 55.0)

    def test_missing_column_is_error_not_crash(self):
        with tempfile.TemporaryDirectory() as d:
            fc = os.path.join(d, 'f.csv')
            with open(fc, 'w') as f:
                f.write('evaluation_id\n1\n')
            rt = os.path.join(d, 'r.csv')
            with open(rt, 'w') as f:
                f.write('location_id,event_date,event_type,rating,seen\n')
            old = os.getcwd()
            os.chdir(d)
            try:
                self.assertEqual(cs1.main([fc, '--ratings', rt, '--out', os.path.join(d, 'o')]), 2)
            finally:
                os.chdir(old)


if __name__ == '__main__':
    unittest.main()
