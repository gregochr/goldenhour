"""Tests for summer_models.py: no network (far-cloud-p1's FakeOM stands in for Open-Meteo)."""
import contextlib
import io
import json
import os
import sys
import tempfile
import unittest
from datetime import date, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..'))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, '..', '..', 'far-cloud-p1', 'tests'))
import summer_models as sm  # noqa: E402
from om_fake import FakeOM  # noqa: E402
from test_cs1 import _write_forecasts, mk  # noqa: E402

BASE = dict(solar_low_cloud=90, cv_horizon_low_cloud=20.0, low_cloud=70, cv_observer_low_cloud=30.0,
            cv_horizon_low_min=10.0, cv_horizon_low_max=60.0, cv_horizon_sample_lat=55.0,
            cv_horizon_sample_lon=-1.0, loc_lat=54.9, loc_lon=-1.6)


def rows_for(start, days, locs=3, lead=0, event='SUNSET'):
    out = []
    d0 = date.fromisoformat(start)
    for i in range(days):
        d = (d0 + timedelta(days=i)).isoformat()
        for loc in range(1, locs + 1):
            out.append(mk(date=d, loc=loc, lead=lead, event=event,
                          **dict(BASE, loc_lat=54.0 + loc / 10.0, cv_horizon_sample_lat=54.2 + loc / 10.0)))
    return out


def quiet(fn, *a, **k):
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        r = fn(*a, **k)
    return r, buf.getvalue()


class SampleTest(unittest.TestCase):
    def setUp(self):
        self.rows = rows_for('2026-06-01', 30) + rows_for('2026-10-01', 10)

    def test_seasons_cap_and_size(self):
        picked = sm.sample(self.rows, 20, 5, 2, 7)
        summer = [p for p in picked if sm.season_of(p['date']) == 'summer']
        rest = [p for p in picked if sm.season_of(p['date']) == 'rest']
        self.assertEqual((len(summer), len(rest)), (20, 5))
        per = {}
        for p in picked:
            per[p['date']] = per.get(p['date'], 0) + 1
        self.assertLessEqual(max(per.values()), 2)
        self.assertEqual(len({p['date'] for p in summer}), 20)   # spreads across dates before doubling up

    def test_cap_one_and_few_dates(self):
        picked = sm.sample(self.rows, 100, 0, 1, 7)
        self.assertEqual(len(picked), 30)  # one per date, 30 summer dates

    def test_deterministic_and_seed_sensitive(self):
        a = sm.sample(self.rows, 10, 3, 2, 7)
        b = sm.sample(self.rows, 10, 3, 2, 7)
        c = sm.sample(self.rows, 10, 3, 2, 8)
        self.assertEqual(a, b)
        self.assertNotEqual([x['evaluation_id'] for x in a], [x['evaluation_id'] for x in c])

    def test_t0_only(self):
        rows = rows_for('2026-06-01', 5, lead=1)
        self.assertEqual(sm.sample(rows, 10, 10, 2, 7), [])

    def test_other_months_excluded(self):
        rows = rows_for('2026-03-01', 5)
        self.assertEqual(sm.sample(rows, 10, 10, 2, 7), [])


def sample_rows(n_days=2, event='SUNSET', start='2026-06-01'):
    return sm.sample(rows_for(start, n_days, locs=2, event=event), 100, 0, 2, 1)


class ProjectionTest(unittest.TestCase):
    def test_arithmetic_and_dedupe(self):
        rows = sample_rows(2)
        self.assertEqual(len(rows), 4)
        with tempfile.TemporaryDirectory() as d:
            proj = sm.project(rows, ['best_match', 'icon_eu'], d)
        # per date: 2 slots x 2 points = 4 coords; weight 4 per (model, date); 2 models, 2 dates
        self.assertEqual(proj['historical'], (16, 4))
        self.assertEqual(proj['archive'], (8, 2))      # point ERA5: one source, 2 dates, counted separately

    def test_same_point_counts_once(self):
        r = sample_rows(1)[:1]
        r[0]['cv_horizon_sample_lat'], r[0]['cv_horizon_sample_lon'] = r[0]['loc_lat'], r[0]['loc_lon']
        with tempfile.TemporaryDirectory() as d:
            self.assertEqual(sm.project(r, ['best_match'], d), {'historical': (1, 1), 'archive': (1, 1)})


def hour_provider(var, lat, lon, hour, url):
    return int(hour[11:13])


class FetchTest(unittest.TestCase):
    def test_grouping_and_hour_pick(self):
        rows = sample_rows(1, 'SUNSET')  # event 17:10 -> hour 17
        rows += [dict(r, event='SUNRISE', solar_event_time='2026-06-01T04:30:00',
                      evaluation_id=r['evaluation_id'] + 1000) for r in rows[:1]]
        fake = FakeOM(hour_provider)
        with tempfile.TemporaryDirectory() as d:
            client = sm.om.Client(cache_dir=d, fetch=fake, pause_s=0)
            self.assertTrue(sm.fetch_all(rows, ['best_match', 'icon_eu'], client, 1000, lambda m: None))
            self.assertEqual(len(fake.urls), 3)                    # one request per source (ERA5 + 2 models), one date
            self.assertTrue(all('start_date=2026-06-01' in u and 'end_date=2026-06-01' in u for u in fake.urls))
            vals = sm.collect_values(rows, ['best_match', 'icon_eu'], d)
        sunset = [v for v in vals if v[0] == rows[0]['evaluation_id'] and v[1] == 'best_match']
        self.assertEqual({v[2] for v in sunset}, {'observer', 'cone'})
        self.assertTrue(all(v[3] == 17 for v in sunset))
        sunrise = [v for v in vals if v[0] == rows[-1]['evaluation_id'] and v[1] == 'best_match']
        self.assertTrue(all(v[3] == 5 for v in sunrise))             # earliest slot at or after 04:30

    def test_resume_costs_nothing(self):
        rows = sample_rows(2)
        fake = FakeOM(hour_provider)
        with tempfile.TemporaryDirectory() as d:
            sm.fetch_all(rows, ['best_match'], sm.om.Client(cache_dir=d, fetch=fake, pause_s=0), 1000, lambda m: None)
            n = len(fake.urls)
            sm.fetch_all(rows, ['best_match'], sm.om.Client(cache_dir=d, fetch=fake, pause_s=0), 1000, lambda m: None)
        self.assertEqual(len(fake.urls), n)

    def test_null_model_tolerated(self):
        rows = sample_rows(5)

        def provider(var, lat, lon, hour, url):
            return None if 'models=icon_eu' in url else 40
        fake = FakeOM(provider)
        msgs = []
        with tempfile.TemporaryDirectory() as d:
            client = sm.om.Client(cache_dir=d, fetch=fake, pause_s=0)
            sm.fetch_all(rows, ['icon_eu', 'best_match'], client, 1000, msgs.append)
            vals = sm.collect_values(rows, ['icon_eu', 'best_match'], d)
        self.assertTrue(any('dropped' in m for m in msgs))
        self.assertEqual({v[1] for v in vals}, {'best_match', 'era5'})

    def test_error_model_tolerated(self):
        rows = sample_rows(5)
        good = FakeOM(lambda *a: 40)

        def fetch(url):
            if 'models=bad_model' in url:
                return 200, json.dumps({'error': True, 'reason': 'Cannot initialize model'})
            return good(url)
        msgs = []
        with tempfile.TemporaryDirectory() as d:
            client = sm.om.Client(cache_dir=d, fetch=fetch, pause_s=0)
            sm.fetch_all(rows, ['bad_model', 'best_match'], client, 1000, msgs.append)
            vals = sm.collect_values(rows, ['bad_model', 'best_match'], d)
        self.assertTrue(any('dropped' in m for m in msgs))
        self.assertEqual({v[1] for v in vals}, {'best_match', 'era5'})

    def test_max_calls_stops_cleanly(self):
        rows = sample_rows(3)
        fake = FakeOM(lambda *a: 40)
        msgs = []
        with tempfile.TemporaryDirectory() as d:
            client = sm.om.Client(cache_dir=d, fetch=fake, pause_s=0)
            ok = sm.fetch_all(rows, ['best_match'], client, 8, msgs.append)  # 4 coords per date: two dates fit
        self.assertFalse(ok)
        self.assertEqual(len(fake.urls), 2)
        self.assertTrue(any('--max-calls' in m for m in msgs))

    def test_rate_limit_stops_cleanly(self):
        rows = sample_rows(3)
        msgs = []
        with tempfile.TemporaryDirectory() as d:
            client = sm.om.Client(cache_dir=d, fetch=lambda u: (200, json.dumps(
                {'error': True, 'reason': 'Daily API request limit exceeded'})), pause_s=0)
            self.assertFalse(sm.fetch_all(rows, ['best_match'], client, 1000, msgs.append))
        self.assertTrue(any('resume' in m for m in msgs))


class ReportTest(unittest.TestCase):
    def values(self, rows):
        out = []
        for r in rows:
            i = r['evaluation_id']
            out += [{'evaluation_id': i, 'model': 'era5', 'point': 'cone', 'low': 50.0},      # stored cone mean is 20
                    {'evaluation_id': i, 'model': 'era5', 'point': 'observer', 'low': 32.0},  # stored observer is 30
                    {'evaluation_id': i, 'model': 'best_match', 'point': 'cone', 'low': 90.0},
                    {'evaluation_id': i, 'model': 'best_match', 'point': 'observer', 'low': 50.0},
                    {'evaluation_id': i, 'model': 'icon_eu', 'point': 'cone', 'low': 20.0}]
        return out

    def test_bias_is_against_fetched_point_era5_not_the_cone_mean(self):
        rows = sample_rows(2)
        text, csv_rows = sm.report(rows, self.values(rows))
        by = {(r[0], r[1], r[2]): r for r in csv_rows}
        bm = by[('best_match', 'summer', 'cone')]
        self.assertEqual(bm[3], 4)
        self.assertEqual(bm[4], 2)
        self.assertEqual(bm[5], 40.0)      # 90 - 50 (point ERA5); against the stored mean 20 it would be 70
        self.assertEqual(by[('best_match', 'summer', 'observer')][5], 18.0)   # 50 - 32
        self.assertEqual(by[('icon_eu', 'summer', 'cone')][5], -30.0)
        self.assertEqual(by[('production (stored)', 'summer', 'cone')][5], 40.0)   # stored 90 - 50
        self.assertEqual(by[('ERA5 stored (cone: 3-bearing mean)', 'summer', 'cone')][5], -30.0)  # 20 - 50
        self.assertEqual(by[('ERA5 point (fetched)', 'summer', 'cone')][5], 0.0)
        self.assertIn('100.0% (4/4)', bm[9])
        self.assertIn('How to read this', text)
        self.assertIn('T+0 only', text)
        self.assertIn('archive minus stored', text)

    def test_observer_check_row_and_dropped_count(self):
        rows = sample_rows(2)
        vals = [v for v in self.values(rows) if not (v['evaluation_id'] == rows[0]['evaluation_id']
                                                     and v['model'] == 'era5' and v['point'] == 'cone')]
        text, _ = sm.report(rows, vals)
        self.assertIn('| observer | 4 | 2.0 | 2.0 | ', text)        # fetched 32 vs stored 30
        self.assertIn('cone point (dropped from that comparison): 1 of 4', text)


class PathTest(unittest.TestCase):
    def setUp(self):
        self.old = os.getcwd()
        self.tmp = tempfile.TemporaryDirectory()
        os.chdir(self.tmp.name)

    def tearDown(self):
        os.chdir(self.old)
        self.tmp.cleanup()

    def test_every_path_is_confined(self):
        for argv in (['sample', '../x.csv', '--out', 'out'], ['sample', 'x.csv', '--out', '../out'],
                     ['fetch', '--out', '../out'], ['report', '--out', '../out'],
                     ['probe', '../x.csv']):
            with self.assertRaises(SystemExit, msg=argv):
                quiet(sm.main, argv)
        with self.assertRaises(SystemExit):
            sm.safe_cache('/etc')
        self.assertTrue(sm.safe_cache(sm.DEFAULT_CACHE))

    def test_end_to_end(self):
        rows = rows_for('2026-06-01', 6, locs=2) + rows_for('2026-10-01', 3, locs=2)
        _write_forecasts('canvas_forecasts.csv', rows)
        fake = FakeOM(lambda var, lat, lon, hour, url: 85 if 'low' in var else 10)
        common = ['--cache', 'cache', '--models', 'best_match,icon_eu']
        rc, out = quiet(sm.main, ['sample', 'canvas_forecasts.csv', '--out', 'out', '--summer', '6', '--rest', '2']
                        + common)
        self.assertEqual(rc, 0)
        self.assertIn('projected fetch with 2 models', out)
        self.assertEqual(len(fake.urls), 0)
        rc, out = quiet(sm.main, ['fetch', '--out', 'out'] + common, fetch=fake)
        self.assertIn('refusing to fetch without --go', out)
        self.assertEqual(len(fake.urls), 0)
        rc, out = quiet(sm.main, ['fetch', '--out', 'out', '--go', '--pause', '0'] + common, fetch=fake)
        self.assertEqual(rc, 0)
        self.assertGreater(len(fake.urls), 0)
        self.assertTrue(os.path.exists('out/summer_models_values.csv'))
        rc, out = quiet(sm.main, ['report', '--out', 'out'])
        self.assertEqual(rc, 0)
        with open('out/summer_models.md', encoding='utf-8') as f:
            text = f.read()
        self.assertIn('best_match', text)
        self.assertIn('icon_eu', text)
        rc, out = quiet(sm.main, ['probe', 'canvas_forecasts.csv', '--pause', '0'] + common, fetch=fake)
        self.assertEqual(rc, 0)
        self.assertIn('best_match: low non-null, mid non-null, high non-null', out)


if __name__ == '__main__':
    unittest.main()
