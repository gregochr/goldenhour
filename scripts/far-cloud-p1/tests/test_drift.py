"""Tests for drift.py (skipped-slot drift, plan section 5) on synthetic exports."""
import contextlib
import csv
import io
import itertools
import os
import sys
import tempfile
import unittest
from datetime import date, datetime, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, ".."))
sys.path.insert(0, HERE)
import drift  # noqa: E402
import stats  # noqa: E402
from test_latedown import in_dir, write_export  # noqa: E402
from test_premise import mk  # noqa: E402

BASE = date(2026, 12, 20)
DRAWS = 300
SEED = 11
_loc = itertools.count(5000)
_did = itertools.count(1)
LOW = 'Solar horizon low cloud 71% \u2014 sun blocked'
EVENING = "tonight's evening refresh re-rates it"


def day(i):
    return (BASE + timedelta(days=i)).isoformat()


def disp(loc, date_iso, cone, created, kind=drift.SKIP, detail=EVENING, event='SUNSET', job=1, lat=55.0, lon=-2.3,
         types='LANDSCAPE', lead=1):
    return {'disposition_id': next(_did), 'job_run_id': job, 'location_id': loc, 'location_name': 'Loc %s' % loc,
            'evaluation_date': date_iso, 'event_type': event, 'days_ahead': lead, 'disposition': kind,
            'detail': detail, 'solar_low_cloud': cone, 'far_solar_low_cloud': None, 'low_cloud': None,
            'created_at': datetime.fromisoformat(created) if isinstance(created, str) else created, 'loc_lat': lat, 'loc_lon': lon, 'loc_types': types, 'region_name': 'Wall'}


def frow(loc, date_iso, run_at, event='SUNSET', **kw):
    d = datetime.fromisoformat(date_iso)
    base = dict(location_id=loc, target_date=date_iso, target_type=event, forecast_run_at=run_at,
                solar_event_time=d.replace(hour=16), days_ahead=1, loc_types='LANDSCAPE', batch_state='SCORED',
                cv_horizon_low_cloud=None, region_name='Wall')
    base.update(kw)
    return mk(**base)


def slot(i, served, fresh, outcome='held', rating=4, kind=drift.SKIP, detail=EVENING, loc=None, event='SUNSET',
         served_kw=None, next_kw=None, era5=None):
    """One slot on day i: a 05:01 run the day before, the 13:16 skip, then the 21:05 run. ``outcome`` is held, down
    (rating 2), low (a low-cloud stand-down), other (visibility stand-down) or none (no later row)."""
    loc = loc or next(_loc)
    d = day(i)
    prev = datetime.fromisoformat(d) - timedelta(days=1)
    rows = [frow(loc, d, prev.replace(hour=5, minute=1), event=event, rating=rating, solar_low_cloud=served,
                 cv_horizon_low_cloud=era5, **(served_kw or {}))]
    nxt = prev.replace(hour=21, minute=5)
    nk = dict(next_kw or {})
    if outcome == 'held':
        rows.append(frow(loc, d, nxt, event=event, rating=rating, solar_low_cloud=fresh, **nk))
    elif outcome == 'down':
        rows.append(frow(loc, d, nxt, event=event, rating=rating - 1, solar_low_cloud=fresh, **nk))
    elif outcome == 'low':
        nk.setdefault('triage_message', LOW)
        rows.append(frow(loc, d, nxt, event=event, rating=None, triage_reason='HIGH_CLOUD',
                         solar_low_cloud=fresh, **nk))
    elif outcome == 'other':
        rows.append(frow(loc, d, nxt, event=event, rating=None, triage_reason='VISIBILITY',
                         triage_message='Visibility 800m \u2014 fog', **nk))
    dis = disp(loc, d, fresh, prev.replace(hour=13, minute=16).isoformat(), kind=kind, detail=detail, event=event)
    return rows, dis


def world(specs):
    frows, disps = [], []
    for kw in specs:
        r, dd = slot(**kw)
        frows += r
        disps.append(dd)
    return frows, disps


def many(n, start=0, span=12, **kw):
    return [dict(kw, i=start + (k % span)) for k in range(n)]


def run(specs, draws=DRAWS, extra_disps=()):
    frows, disps = world(specs)
    return drift.render(frows, disps + list(extra_disps), 0, draws, SEED)


def matters_world():
    """Drifted slots (cone 20 -> 45) all downgraded; steady ones at the same cloud level (45 -> 45) all held."""
    return (many(50, served=20, fresh=45, outcome='down') + many(60, served=45, fresh=45, outcome='held')
            + many(60, served=30, fresh=30, outcome='held'))


class LowCloudReason(unittest.TestCase):
    def test_both_rule1_texts_match(self):
        self.assertTrue(drift.is_low_cloud_reason('Solar horizon low cloud 71% \u2014 sun blocked'))
        self.assertTrue(drift.is_low_cloud_reason('Low cloud cover 85% \u2014 sun blocked'))

    def test_other_texts_do_not(self):
        for t in (None, '', EVENING, 'Visibility 800m \u2014 fog', 'Solar horizon low cloud 71%',
                  'High cloud cover 90% \u2014 sun blocked'):
            self.assertFalse(drift.is_low_cloud_reason(t), t)


class Decide(unittest.TestCase):
    OK = dict(pop=200, pop_dates=12, steady=100, drifted=40, drifted_dates=10, dropped_fraction=0.0,
              harm_ci=(2.0, 5.0), delta_ci=(0.1, 0.5), pdown_ci=(0.5, 0.9))

    def d(self, **kw):
        a = dict(self.OK, **kw)
        return drift.decide(a['pop'], a['pop_dates'], a['steady'], a['drifted'], a['drifted_dates'],
                            a['dropped_fraction'], a['harm_ci'], a['delta_ci'], a['pdown_ci'])

    def test_every_row(self):
        self.assertEqual(self.d(pop=149), drift.V_COUNTS)
        self.assertEqual(self.d(dropped_fraction=0.0501), drift.V_DRAWS)
        self.assertEqual(self.d(harm_ci=(0.0, 0.9)), drift.V_RARE)
        self.assertEqual(self.d(drifted=29), drift.V_DRIFTED)
        self.assertEqual(self.d(), drift.V_MATTERS)
        self.assertEqual(self.d(delta_ci=(-0.5, -0.1)), drift.V_HARMLESS)
        self.assertEqual(self.d(delta_ci=(-0.1, 0.1)), drift.V_INCONCLUSIVE)

    def test_gate_edges(self):
        self.assertEqual(self.d(pop=150), drift.V_MATTERS)
        self.assertEqual(self.d(pop_dates=9), drift.V_COUNTS)
        self.assertEqual(self.d(steady=59), drift.V_COUNTS)
        self.assertEqual(self.d(drifted=30), drift.V_MATTERS)
        self.assertEqual(self.d(drifted_dates=7), drift.V_DRIFTED)

    def test_counts_before_draws_before_rare_before_drifted(self):
        self.assertEqual(self.d(pop=1, dropped_fraction=1.0, harm_ci=(0, 0)), drift.V_COUNTS)
        self.assertEqual(self.d(dropped_fraction=1.0, harm_ci=(0, 0)), drift.V_DRAWS)
        self.assertEqual(self.d(drifted=1, harm_ci=(0, 0.5)), drift.V_RARE)     # rare whatever the drifted gate says
        self.assertEqual(self.d(drifted=1), drift.V_DRIFTED)

    def test_strict_bounds_at_a_bar(self):
        self.assertEqual(self.d(dropped_fraction=0.05), drift.V_MATTERS)        # exactly 5% is not "more than"
        self.assertEqual(self.d(harm_ci=(0.0, 1.0)), drift.V_MATTERS)           # an upper bound of exactly 1 is not RARE
        self.assertEqual(self.d(delta_ci=(0.0, 0.5)), drift.V_INCONCLUSIVE)     # a lower bound of exactly 0
        self.assertEqual(self.d(pdown_ci=(0.40, 0.9)), drift.V_INCONCLUSIVE)    # exactly 40% is neither side
        self.assertEqual(self.d(delta_ci=(-0.5, 0.0)), drift.V_INCONCLUSIVE)    # an upper bound of exactly 0
        self.assertEqual(self.d(delta_ci=(-0.1, 0.1), pdown_ci=(0.1, 0.40)), drift.V_INCONCLUSIVE)
        self.assertEqual(self.d(delta_ci=(-0.1, 0.1), pdown_ci=(0.1, 0.399)), drift.V_HARMLESS)

    def test_harmless_on_either_bound(self):
        self.assertEqual(self.d(delta_ci=(-0.1, 0.1), pdown_ci=(0.05, 0.3)), drift.V_HARMLESS)
        self.assertEqual(self.d(delta_ci=(-0.5, -0.2), pdown_ci=(0.5, 0.9)), drift.V_HARMLESS)

    def test_matters_needs_both_bounds(self):
        self.assertEqual(self.d(pdown_ci=(0.3, 0.9)), drift.V_INCONCLUSIVE)
        self.assertEqual(self.d(delta_ci=(-0.1, 0.5)), drift.V_INCONCLUSIVE)


class EndToEndVerdicts(unittest.TestCase):
    def verdict(self, specs):
        return run(specs)[1]

    def test_row1_counts(self):
        self.assertEqual(self.verdict(many(30, span=30, served=20, fresh=45)), drift.V_COUNTS)

    def test_row2_draws(self):
        specs = (many(100, span=30, served=30, fresh=30, outcome='held') + many(40, span=30, served=45, fresh=45, outcome='held')
                 + [dict(i=3, served=20, fresh=45, outcome='down') for _ in range(35)])   # every drifted slot, one day
        self.assertEqual(self.verdict(specs), drift.V_DRAWS)

    def test_row3_rare(self):
        # 29 drifted slots (under the drifted gate), one down: RARE whatever the drifted gate says (day 30 runs)
        specs = (many(28, span=29, served=20, fresh=45, outcome='held') + [dict(i=28, served=20, fresh=45, outcome='down')]
                 + many(60, span=30, served=45, fresh=45) + many(100, span=30, served=30, fresh=30))
        self.assertEqual(self.verdict(specs), drift.V_RARE)

    def test_row4_drifted_gate(self):
        specs = (many(29, span=15, served=20, fresh=45, outcome='down') + many(60, span=30, served=45, fresh=45)
                 + many(100, span=30, served=30, fresh=30))
        self.assertEqual(self.verdict(specs), drift.V_DRIFTED)

    def test_row5_matters(self):
        self.assertEqual(self.verdict(matters_world()), drift.V_MATTERS)

    def test_row6_harmless(self):
        specs = (many(30 * 12, served=20, fresh=45, outcome='held')
                 + [dict(i=k % 12, served=20, fresh=45, outcome='down') for k in range(60)]
                 + many(60, served=45, fresh=45) + many(60, served=30, fresh=30))
        self.assertEqual(self.verdict(specs), drift.V_HARMLESS)

    def test_row7_inconclusive(self):
        specs = (many(40, served=20, fresh=45, outcome='held')[:20] + many(20, served=20, fresh=45, outcome='down')
                 + many(30, served=45, fresh=45, outcome='held') + many(30, served=45, fresh=45, outcome='down')
                 + many(80, served=30, fresh=30))
        self.assertEqual(self.verdict(specs), drift.V_INCONCLUSIVE)


class Bands(unittest.TestCase):
    def test_band_edges(self):
        self.assertEqual([drift.band_of(c) for c in (0, 39, 40, 49, 50, 59, 60, 79)], [0, 0, 1, 1, 2, 2, 3, 3])

    @staticmethod
    def unit(i, drift_pts, band, outcome):
        return {'date': day(i), 'drift': drift_pts, 'band': band, 'outcome': outcome}

    def test_steady_is_weighted_to_the_drifted_band_mix(self):
        units = ([self.unit(k % 6, 25, 0, 'held') for k in range(10)]
                 + [self.unit(k % 6, 25, 2, 'down') for k in range(10)]
                 + [self.unit(k % 6, 0, 0, 'down' if k < 8 else 'held') for k in range(80)]
                 + [self.unit(k % 6, 0, 2, 'down' if k < 10 else 'held') for k in range(20)])
        r = drift.analyse(units, 20, 50, SEED, blocks=(5,))
        self.assertAlmostEqual(r['pdown_drift'], 0.5)
        self.assertAlmostEqual(r['pdown_steady_raw'], 0.18)
        self.assertAlmostEqual(r['pdown_steady_w'], 0.30)          # 0.5 * 10% + 0.5 * 50%
        self.assertAlmostEqual(r['delta_w'], 0.20)
        self.assertAlmostEqual(r['delta_raw'], 0.32)

    def test_empty_matched_band_is_undefined(self):
        units = [self.unit(0, 25, 3, 'down'), self.unit(1, 0, 0, 'held')]
        r = drift.analyse(units, 20, 20, SEED, blocks=(5,))
        self.assertIsNone(r['pdown_steady_w'])
        self.assertIsNone(r['delta_w'])
        self.assertEqual(r['dropped'][('delta_w', 5)], 1.0)

    def test_thin_strip_band_holds_a_60_to_80_cone(self):
        frows, disps = world([dict(i=0, served=40, fresh=65)])
        units = drift.build_units(disps, *drift.forecast_index(frows))[0]
        self.assertEqual(units[0]['band'], 3)

    def test_drift_groups_at_the_bar(self):
        u = lambda d: {'drift': d}  # noqa: E731
        self.assertEqual([drift.group_of(u(d), 20) for d in (20, 19, -19, -20)],
                         ['drifted', 'steady', 'steady', 'mirror'])
        self.assertEqual(drift.group_of(u(15), 15), 'drifted')
        self.assertEqual(drift.group_of(u(25), 30), 'steady')


class Units(unittest.TestCase):
    def build(self, specs, extra=()):
        frows, disps = world(specs)
        by_slot, loc = drift.forecast_index(frows)
        return drift.build_units(disps + list(extra), by_slot, loc)

    def test_a_qualifying_slot(self):
        units, excl, n = self.build([dict(i=0, served=20, fresh=45, outcome='down')])
        self.assertEqual((len(units), sum(excl.values()), n), (1, 0, 1))
        u = units[0]
        self.assertEqual((u['drift'], u['outcome'], u['kind'], u['served_rating']), (25, 'down', 'evening', 4))
        self.assertAlmostEqual(u['stale_hours'], 7 + 49 / 60)

    def test_first_skip_is_the_unit(self):
        frows, (d1,) = world([dict(i=0, served=20, fresh=45)])
        d2 = dict(d1, disposition_id=next(_did), solar_low_cloud=22, created_at=datetime(2026, 12, 19, 15, 0))
        d3 = dict(d1, disposition_id=next(_did), solar_low_cloud=60, created_at=datetime(2026, 12, 19, 9, 0))
        by_slot, loc = drift.forecast_index(frows)
        for order in ([d1, d2], [d2, d1], [d2, d3, d1]):
            units, excl, n = drift.build_units(order, by_slot, loc)
            self.assertEqual(len(units), 1)
            self.assertEqual(units[0]['fresh'], 60 if d3 in order else 45)
            self.assertEqual(n, 1)

    def test_dispositions_after_a_failed_first_skip_can_qualify(self):
        # the first skip came before any rated row; a later skip (after the 05:01 run) qualifies
        frows, (d1,) = world([dict(i=0, served=20, fresh=45)])
        early = dict(d1, disposition_id=next(_did), created_at=datetime(2026, 12, 18, 20, 0), solar_low_cloud=50)
        units, excl, _ = drift.build_units([early, d1], *drift.forecast_index(frows))
        self.assertEqual((len(units), units[0]['fresh'], sum(excl.values())), (1, 45, 0))

    def test_exclusions_are_counted_by_reason(self):
        specs = [
            dict(i=0, served=None, fresh=45),                                          # null-cone served row
            dict(i=1, served=20, fresh=45, rating=2),                                  # served below 3 stars
            dict(i=2, served=20, fresh=45, rating=3),                                  # 3 stars qualifies
        ]
        units, excl, _ = self.build(specs)
        self.assertEqual(len(units), 1)
        self.assertEqual(excl, {'served row has no cone': 1, 'served rating below 3': 1})

    def test_no_served_row(self):
        frows, disps = world([dict(i=0, served=20, fresh=45)])
        units, excl, _ = drift.build_units(disps, *drift.forecast_index([]))
        self.assertEqual((units, dict(excl)), ([], {'no served row': 1}))

    def test_intervening_null_rating_triage_row_excludes(self):
        frows, disps = world([dict(i=0, served=20, fresh=45)])
        d = day(0)
        frows.append(frow(frows[0]['location_id'], d, datetime(2026, 12, 19, 9, 0), rating=None,
                          triage_reason='HIGH_CLOUD', triage_message=LOW))
        units, excl, _ = drift.build_units(disps, *drift.forecast_index(frows))
        self.assertEqual((units, dict(excl)), ([], {'a null-rating stand-down intervened': 1}))

    def test_a_stand_down_before_the_served_row_does_not_exclude(self):
        frows, disps = world([dict(i=0, served=20, fresh=45)])
        frows.append(frow(frows[0]['location_id'], day(0), datetime(2026, 12, 18, 9, 0), rating=None,
                          triage_reason='HIGH_CLOUD', triage_message=LOW))
        self.assertEqual(len(drift.build_units(disps, *drift.forecast_index(frows))[0]), 1)

    def test_next_run_outcomes(self):
        for outcome, expect in (('held', 'held'), ('down', 'down'), ('low', 'down'), ('other', 'other_standdown'),
                                ('none', 'none')):
            units = self.build([dict(i=0, served=20, fresh=45, outcome=outcome)])[0]
            self.assertEqual(units[0]['outcome'], expect, outcome)

    def test_observer_text_stand_down_counts_as_low_cloud(self):
        units = self.build([dict(i=0, served=20, fresh=45, outcome='low',
                                 next_kw=dict(triage_message='Low cloud cover 85% \u2014 sun blocked'))])[0]
        self.assertEqual(units[0]['outcome'], 'down')

    def test_high_cloud_stand_down_not_naming_low_cloud_is_other(self):
        units = self.build([dict(i=0, served=20, fresh=45, outcome='low',
                                 next_kw=dict(triage_message='High cloud 95% \u2014 sky blocked'))])[0]
        self.assertEqual(units[0]['outcome'], 'other_standdown')

    def test_a_same_star_rating_is_held_and_one_star_lower_is_down(self):
        self.assertEqual(self.build([dict(i=0, served=20, fresh=45, rating=5, outcome='held')])[0][0]['outcome'], 'held')
        self.assertEqual(self.build([dict(i=0, served=20, fresh=45, rating=5, outcome='down')])[0][0]['outcome'], 'down')

    def test_unusable_rows_are_skipped_when_looking_for_the_next_run(self):
        frows, disps = world([dict(i=0, served=20, fresh=45, outcome='none')])
        frows.append(frow(frows[0]['location_id'], day(0), datetime(2026, 12, 19, 20, 0), rating=None,
                          batch_state='PENDING'))
        frows.append(frow(frows[0]['location_id'], day(0), datetime(2026, 12, 19, 21, 0), rating=2))
        self.assertEqual(drift.build_units(disps, *drift.forecast_index(frows))[0][0]['outcome'], 'down')

    def test_only_sky_sunrise_sunset_skips_with_a_cone(self):
        specs = [dict(i=0, served=20, fresh=45, served_kw=dict(loc_types='WILDLIFE'), next_kw=dict(loc_types='WILDLIFE')),
                 dict(i=1, served=20, fresh=45, kind='SKIPPED_TRIAGED'),
                 dict(i=2, served=20, fresh=None)]
        units, excl, n = self.build(specs)
        self.assertEqual((units, n), ([], 0))

    def test_settled_and_evening_kinds(self):
        units = self.build([dict(i=0, served=20, fresh=45, detail='settled, and two further looks are guaranteed'),
                            dict(i=1, served=20, fresh=45)])[0]
        self.assertEqual(sorted(u['kind'] for u in units), ['evening', 'settled'])

    def test_era5_comes_from_any_row_of_the_slot(self):
        units = self.build([dict(i=0, served=20, fresh=45, era5=40.0)])[0]
        self.assertEqual(units[0]['era5'], 40.0)

    def test_null_location_id_rows_are_dropped_and_counted(self):
        with tempfile.TemporaryDirectory() as td:
            rows = [disp(5, day(0), 40, '2026-12-19T13:16:00'), disp(None, day(0), 40, '2026-12-19T13:16:00')]
            path = os.path.join(td, 'd.csv')
            write_dispositions(rows, path)
            loaded, null_id = drift.load_dispositions([path, path])      # the second copy is de-duplicated
            self.assertEqual((len(loaded), null_id), (1, 1))

    def test_missing_disposition_column_is_named(self):
        with tempfile.TemporaryDirectory() as td:
            path = os.path.join(td, 'd.csv')
            with open(path, 'w') as f:
                f.write('disposition_id\n1\n')
            with self.assertRaises(ValueError) as cm:
                drift.load_dispositions([path])
            self.assertIn('job_run_id', str(cm.exception))


class Neighbours(unittest.TestCase):
    def setUp(self):
        frows, disps = world([dict(i=0, served=20, fresh=45)])
        self.frows, self.d = frows, disps[0]

    def units(self, others):
        by_slot, loc = drift.forecast_index(self.frows)
        return drift.build_units([self.d] + others, by_slot, loc)[0][0]

    def stood(self, **kw):
        base = dict(kind='SKIPPED_TRIAGED', detail=LOW, cone=71, job=1, lat=55.01, lon=-2.3)
        base.update(kw)
        return disp(next(_loc), day(0), base['cone'], '2026-12-19T13:16:00', kind=base['kind'], detail=base['detail'],
                    job=base['job'], lat=base['lat'], lon=base['lon'])

    def test_low_cloud_stand_down_within_5km_marks_the_slot(self):
        self.assertTrue(self.units([self.stood()])['neighbour'])           # about 1.1 km

    def test_too_far_other_cycle_or_other_reason_do_not(self):
        self.assertFalse(self.units([self.stood(lat=55.06)])['neighbour'])  # about 6.7 km
        self.assertFalse(self.units([self.stood(job=2)])['neighbour'])
        self.assertFalse(self.units([self.stood(detail='Visibility 800m \u2014 fog')])['neighbour'])
        self.assertFalse(self.units([self.stood(kind=drift.SKIP)])['neighbour'])
        self.assertFalse(self.units([])['neighbour'])


class StoppingRule(unittest.TestCase):
    def dates(self, n, step=1):
        return [BASE + timedelta(days=step * i) for i in range(n)]

    def test_before_the_tenth_date_there_is_no_verdict_even_with_counts_met(self):
        self.assertEqual(drift.stopping_state(self.dates(9), True)[0], 'wait_dates')
        self.assertEqual(drift.stopping_state(self.dates(10), True)[0], 'run')
        self.assertEqual(drift.stopping_state([], True)[0], 'wait_dates')

    def test_gates_unmet_waits_until_day_28(self):
        self.assertEqual(drift.stopping_state(self.dates(12), False)[0], 'wait_gates')
        self.assertEqual(drift.stopping_state(self.dates(27), False)[0], 'wait_gates')
        self.assertEqual(drift.stopping_state(self.dates(28), False)[0], 'run')
        self.assertEqual(drift.stopping_state(self.dates(12), True)[0], 'run')

    def test_day_number_counts_calendar_days_since_day_one(self):
        self.assertEqual(drift.stopping_state(self.dates(10, step=3), True)[1:], (10, 28))
        self.assertEqual(drift.stopping_state(self.dates(10, step=3), False)[0], 'run')   # day 28, gates unmet

    def test_render_before_day_10_prints_counts_and_no_verdict(self):
        report, row, state, units, _ = run(many(40, span=5, served=20, fresh=45, outcome='down'))
        self.assertEqual((row, state), (None, 'wait_dates'))
        self.assertIn('NO VERDICT YET', report)
        self.assertIn('Population gate', report)
        self.assertEqual(len(units), 40)

    def test_render_between_day_10_and_28_with_unmet_gates_waits(self):
        report, row, state, _, _ = run(many(40, served=20, fresh=45))
        self.assertEqual((row, state), (None, 'wait_gates'))
        self.assertIn('NO VERDICT YET', report)

    def test_render_at_day_28_with_unmet_gates_is_inconclusive_counts(self):
        report, row, state, _, _ = run(many(40, span=30, served=20, fresh=45))
        self.assertEqual((row, state), (drift.V_COUNTS, 'run'))
        self.assertIn('VERDICT: INCONCLUSIVE (counts)', report)
        self.assertIn('NOT met', report)

    def test_drifted_gate_unmet_before_day_28_waits(self):
        specs = (many(24, served=20, fresh=45, outcome='down') + many(60, served=45, fresh=45)
                 + many(100, served=30, fresh=30))
        report, row, state, _, _ = run(specs)       # population and steady met on day 12, drifted 24 < 30
        self.assertEqual((row, state), (None, 'wait_gates'))
        self.assertIn('NO VERDICT YET', report)

    def test_drifted_gate_unmet_at_day_28_prints_a_verdict(self):
        specs = (many(29, span=15, served=20, fresh=45, outcome='down') + many(60, span=30, served=45, fresh=45)
                 + many(100, span=30, served=30, fresh=30))
        report, row, state, _, _ = run(specs)
        self.assertEqual(state, 'run')
        self.assertIn(row, (drift.V_RARE, drift.V_DRIFTED))
        self.assertIn('VERDICT', report)

    def test_a_met_population_runs_on_day_10(self):
        report, row, state, _, _ = run(matters_world())
        self.assertEqual((state, row), ('run', drift.V_MATTERS))
        self.assertIn('VERDICT: DRIFT MATTERS', report)


class Report(unittest.TestCase):
    def test_numbers_sensitivities_and_splits_are_printed(self):
        report = run(matters_world())[0]
        for text in ('p_drift', 'p_down|drift', 'p_down|steady,w', 'Delta_w', 'Harm per day', 'Neighbour split',
                     'ERA5 cross-check', 'Context', 'drift bar 15', 'drift bar 30', 'SETTLED skips only',
                     'evening deferrals only', 'sunsets only', 'same model at served and next row', 'By month',
                     'By region', 'By lead', '3-day', '7-day', 'never deciding'):
            self.assertIn(text, report)

    def test_era5_not_available_when_no_verification_rows(self):
        self.assertIn('not available', run(matters_world())[0])

    def test_era5_sides_with_the_fresh_cone_on_drifted_slots_and_is_a_control_on_the_mirror(self):
        specs = (many(40, served=20, fresh=45, era5=44.0) + many(40, served=60, fresh=30, era5=31.0)
                 + many(40, served=20, fresh=45, era5=21.0) + many(60, served=30, fresh=30))
        report = run(specs)[0]
        self.assertIn('drifted 40/80', report)
        self.assertIn('mirror', report)
        self.assertIn('40/40 100.0%', report)

    def test_sensitivities_use_their_own_filters(self):
        specs = (many(20, served=20, fresh=45, detail='settled') + many(20, served=20, fresh=45, event='SUNRISE')
                 + many(20, served=20, fresh=45))
        frows, disps = world(specs)
        by_slot, loc = drift.forecast_index(frows)
        settled = drift.build_units(disps, by_slot, loc, lambda d: drift.EVENING_MARK not in d['detail'])[0]
        sunset = drift.build_units(disps, by_slot, loc, lambda d: d['event_type'] == 'SUNSET')[0]
        self.assertEqual((len(settled), len(sunset)), (20, 40))

    def test_same_seed_same_report(self):
        first = run(matters_world())[0]
        second = run(matters_world())[0]
        self.assertEqual(first, second)
        frows, disps = world(matters_world())
        other = drift.render(frows, disps, 0, DRAWS, SEED + 1)[0]
        self.assertNotEqual(first, other)

    def test_context_counts_stand_downs_too(self):
        specs = [dict(i=0, served=20, fresh=75, kind='SKIPPED_TRIAGED', detail=LOW)]
        frows, disps = world(specs)
        buckets, cats, _ = drift.context_rows(disps, *drift.forecast_index(frows))
        self.assertEqual(buckets['>= 40'], 1)
        self.assertEqual(cats[('SKIPPED_TRIAGED', True)], 1)


def at(text):
    return datetime.fromisoformat(text)


class Cutoff(unittest.TestCase):
    """--cutoff: only slots whose skip AND next look come before it. The slot on day 0 is skipped 12-19 13:16, looked at
    again 12-19 21:05, and its event date is 12-20."""
    SKIP_AT = datetime(2026, 12, 19, 13, 16)
    NEXT_AT = datetime(2026, 12, 19, 21, 5)
    SEC = timedelta(seconds=1)

    def render(self, frows, disps, cutoff, draws=50):
        report, row, state, units, det = drift.render(frows, disps, 0, draws, SEED, cutoff)
        return report, units, det

    def one(self, cutoff, outcome='held', **kw):
        frows, disps = world([dict(i=0, served=20, fresh=45, outcome=outcome, **kw)])
        return self.render(frows, disps, cutoff)

    def test_skip_before_at_and_after_the_cut_off(self):
        # no later look and an event date far past, so only the skip's own time decides
        frows, (d,) = world([dict(i=0, served=20, fresh=45, outcome='none')])
        d['evaluation_date'] = frows[0]['target_date'] = '2026-12-10'
        frows[0]['forecast_run_at'] = at('2026-12-09T05:01:00')
        frows[0]['solar_event_time'] = at('2026-12-10T16:00:00')
        d['created_at'] = at('2026-12-19T13:16:00')
        _, units, det = self.render(frows, [d], self.SKIP_AT + self.SEC)
        self.assertEqual((len(units), det['main']['pop']), (1, 1))
        for cutoff in (self.SKIP_AT, self.SKIP_AT - self.SEC):
            report, units, det = self.render(frows, [d], cutoff)
            self.assertEqual((units, sum(det['excluded'].values()), sum(det['cut'].values())), ([], 0, 0))
            self.assertIn('non-null cone): 0;', report)                    # never considered at all

    def test_next_look_before_at_and_after_the_cut_off(self):
        self.assertEqual(len(self.one(self.NEXT_AT + self.SEC)[1]), 1)
        for cutoff in (self.NEXT_AT, self.NEXT_AT - self.SEC):
            report, units, det = self.one(cutoff)
            self.assertEqual((units, dict(det['cut'])), ([], {drift.CUT_NEXT: 1}))
            self.assertIn('in no rate or gate): 1 (%s: 1; %s: 0).' % (drift.CUT_NEXT, drift.CUT_OPEN), report)
            self.assertIn('no later row 0', report)                       # not turned into "none"

    def test_a_late_next_look_drops_the_slot_whatever_its_outcome(self):
        for outcome in ('held', 'down', 'low', 'other'):
            _, units, det = self.one(self.NEXT_AT, outcome=outcome)
            self.assertEqual((units, dict(det['cut'])), ([], {drift.CUT_NEXT: 1}), outcome)
            self.assertEqual(len(self.one(self.NEXT_AT + self.SEC, outcome=outcome)[1]), 1, outcome)

    def test_no_next_look_needs_the_event_over_before_the_cut_off_date(self):
        for cutoff in (at('2026-12-20T00:00:00'), at('2026-12-20T23:59:59'), at('2026-12-19T23:59:59')):
            report, units, det = self.one(cutoff, outcome='none')
            self.assertEqual((units, dict(det['cut'])), ([], {drift.CUT_OPEN: 1}), cutoff)
            self.assertIn('%s: 1).' % drift.CUT_OPEN, report)
        _, units, det = self.one(at('2026-12-21T00:00:00'), outcome='none')
        self.assertEqual(([u['outcome'] for u in units], sum(det['cut'].values())), (['none'], 0))

    def test_no_later_skip_replaces_a_dropped_unit(self):
        frows, (d1,) = world([dict(i=0, served=20, fresh=45, outcome='none')])
        loc = frows[0]['location_id']
        # first skip 13:16, its next look 16:00; a second skip at 15:00 would also have a next look
        frows.append(frow(loc, day(0), at('2026-12-19T16:00:00'), rating=4, solar_low_cloud=45))
        d2 = dict(d1, disposition_id=next(_did), created_at=at('2026-12-19T15:00:00'), solar_low_cloud=22)
        _, units, det = self.render(frows, [d1, d2], at('2026-12-19T15:30:00'))
        self.assertEqual((units, dict(det['cut'])), ([], {drift.CUT_NEXT: 1}))

    def test_a_skip_after_the_cut_off_does_not_stand_in_for_an_excluded_earlier_one(self):
        frows, (d1,) = world([dict(i=0, served=20, fresh=45)])
        early = dict(d1, disposition_id=next(_did), created_at=at('2026-12-18T20:00:00'))
        _, units, det = self.render(frows, [early, d1], at('2026-12-19T00:00:00'))
        self.assertEqual((units, dict(det['excluded'])), ([], {'no served row': 1}))

    def test_era5_written_on_a_later_row_stays_usable(self):
        frows, disps = world([dict(i=0, served=20, fresh=45)])
        frows.append(frow(frows[0]['location_id'], day(0), at('2026-12-20T09:00:00'), rating=2,
                          cv_horizon_low_cloud=40.0))
        _, units, _ = self.render(frows, disps, self.NEXT_AT + self.SEC)
        self.assertEqual((units[0]['era5'], units[0]['outcome']), (40.0, 'held'))

    def test_neighbours_and_context_use_only_dispositions_before_the_cut_off(self):
        frows, disps = world([dict(i=0, served=20, fresh=45)])
        stood = disp(next(_loc), day(0), 71, '2026-12-19T13:16:00', kind='SKIPPED_TRIAGED', detail=LOW, lat=55.01)
        late = dict(stood, disposition_id=next(_did), created_at=at('2026-12-25T13:16:00'))
        cutoff = at('2026-12-22T00:00:00')
        _, units, _ = self.render(frows, disps + [stood], cutoff)
        self.assertTrue(units[0]['neighbour'])
        _, units, _ = self.render(frows, disps + [late], cutoff)
        self.assertFalse(units[0]['neighbour'])
        frows2, (d2,) = world([dict(i=10, served=20, fresh=75, kind='SKIPPED_TRIAGED', detail=LOW)])
        report, _, _ = self.render(frows + frows2, disps + [d2], cutoff)
        self.assertIn('>= 40: 0.', report)
        report, _, _ = self.render(frows + frows2, disps + [d2], at('2027-01-05T00:00:00'))
        self.assertIn('>= 40: 1.', report)

    def test_sensitivities_apply_the_cut_off(self):
        frows, disps = world([dict(i=0, served=20, fresh=45), dict(i=5, served=20, fresh=45)])    # the second: looked at late
        report, _, _ = self.render(frows, disps, at('2026-12-24T15:00:00'))
        for label in ('SETTLED skips only', 'evening deferrals only', 'sunsets only'):
            line = next(x for x in report.split('\n') if x.startswith('| %s |' % label))
            self.assertEqual(line.split('|')[2].strip(), '0' if label.startswith('SETTLED') else '1', label)

    def test_dropped_units_do_not_move_the_verdict_or_its_gates(self):
        frows, disps = world(matters_world())
        late_rows, late_disps = [], []
        for _ in range(200):                      # skipped before the cut-off, looked at after it
            loc = next(_loc)
            r, d = slot(i=11, served=20, fresh=45, loc=loc)
            r[1]['forecast_run_at'] = at('2027-01-01T08:00:00')
            r[1]['solar_event_time'] = at('2027-01-01T16:00:00')
            late_rows += r
            late_disps.append(d)
        cutoff = at('2027-01-01T00:00:00')
        plain = drift.render(frows, disps, 0, DRAWS, SEED, cutoff)
        mixed = drift.render(frows + late_rows, disps + late_disps, 0, DRAWS, SEED, cutoff)
        self.assertEqual((mixed[1], mixed[2]), (plain[1], plain[2]))
        self.assertEqual(plain[1], drift.V_MATTERS)
        self.assertEqual(mixed[4]['main'], plain[4]['main'])
        self.assertEqual(sum(mixed[4]['cut'].values()), 200)

    def test_day_number_runs_past_the_cut_off_but_dates_do_not(self):
        frows, disps = world(many(40, span=12, served=20, fresh=45))    # skips 12-19 .. 12-30, gates unmet
        late = disp(next(_loc), day(30), 40, '2027-01-18T13:16:00')      # day 31
        cutoff = at('2027-01-05T00:00:00')
        report, row, state, _, _ = drift.render(frows, disps, 0, 50, SEED, cutoff)
        self.assertEqual((row, state), (None, 'wait_gates'))
        report, row, state, _, _ = drift.render(frows, disps + [late], 0, 50, SEED, cutoff)
        self.assertEqual((row, state), (drift.V_COUNTS, 'run'))
        self.assertIn('B data: 12 distinct', report)
        self.assertIn('day 31 (day 1 = 2026-12-19)', report)

    def test_too_few_dates_before_the_cut_off_gives_no_verdict_however_late(self):
        frows, disps = world(matters_world())                            # 12 skip dates from 12-19
        late = disp(next(_loc), day(30), 40, '2027-01-18T13:16:00')
        _, row, state, _, _ = drift.render(frows, disps + [late], 0, 50, SEED, at('2026-12-28T00:00:00'))
        self.assertEqual((row, state), (None, 'wait_dates'))

    def test_header_states_the_cut_off_and_without_it_nothing_is_said(self):
        report, _, _ = self.one(at('2026-12-25T12:00:00'))
        head = report.split('## Counts and gates')[0]
        self.assertIn('Cut-off 2026-12-25T12:00:00 UTC', head)
        self.assertIn('Fewer days may mean no verdict', head)
        plain = run(matters_world())[0]
        self.assertNotIn('ut-off', plain)

    def test_parse_is_strict(self):
        self.assertEqual(drift.parse_cutoff('2027-01-05T06:07:08'), datetime(2027, 1, 5, 6, 7, 8))
        for bad in ('', '2027-01-05', '2027-01-05T06:07', '2027-01-05 06:07:08', '2027-1-5T6:07:08',
                    '2027-01-05T06:07:08Z', '2027-01-05T06:07:08+00:00', '2027-01-05T06:07:08.5',
                    '2027-13-01T00:00:00', '2027-02-30T00:00:00', ' 2027-01-05T06:07:08', '2027-01-05T06:07:08\n'):
            with self.assertRaises(drift.argparse.ArgumentTypeError, msg=repr(bad)):
                drift.parse_cutoff(bad)

    def test_the_command_line_passes_it_and_rejects_bad_text(self):
        with tempfile.TemporaryDirectory() as td:
            frows, disps = world(matters_world())
            write_export(frows, os.path.join(td, 'f.csv'))
            write_dispositions(disps, os.path.join(td, 'd.csv'))
            args = ['--forecasts', 'f.csv', '--dispositions', 'd.csv', '--out', 'out', '--draws', '50', '--cutoff']
            err = io.StringIO()
            with in_dir(td), contextlib.redirect_stderr(err), self.assertRaises(SystemExit) as cm:
                drift.main(args + ['27 January'])
            self.assertEqual(cm.exception.code, 2)
            self.assertIn('not a naive UTC', err.getvalue())
            self.assertFalse(os.path.exists(os.path.join(td, 'out')))
            with in_dir(td), contextlib.redirect_stderr(io.StringIO()), contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(drift.main(args + ['2026-12-19T00:00:00']), 3)
            with open(os.path.join(td, 'out', 'drift_slots.csv')) as fh:
                self.assertEqual(len(fh.readlines()), 1)                   # header only


def write_dispositions(rows, path):
    cols = ['disposition_id', 'job_run_id', 'location_id', 'location_name', 'evaluation_date', 'event_type',
            'days_ahead', 'disposition', 'detail', 'solar_low_cloud', 'far_solar_low_cloud', 'low_cloud',
            'created_at', 'loc_lat', 'loc_lon', 'loc_types', 'region_name']
    with open(path, 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        w.writerow(cols)
        for r in rows:
            w.writerow(['' if r[c] is None else (r[c].isoformat() if isinstance(r[c], datetime) else r[c])
                        for c in cols])


class Cli(unittest.TestCase):
    def files(self, td, specs):
        frows, disps = world(specs)
        f, d = os.path.join(td, 'f.csv'), os.path.join(td, 'd.csv')
        write_export(frows, f)
        write_dispositions(disps, d)
        return f, d

    def test_writes_outputs_and_exits_zero_on_a_verdict(self):
        with tempfile.TemporaryDirectory() as td:
            f, d = self.files(td, matters_world())
            out = io.StringIO()
            with in_dir(td), contextlib.redirect_stdout(out):
                code = drift.main(['--forecasts', f, '--dispositions', d, '--out', 'out', '--draws', '200'])
            self.assertEqual(code, 0)
            self.assertIn('VERDICT: DRIFT MATTERS', out.getvalue())
            self.assertTrue(os.path.exists(os.path.join(td, 'out', 'drift.md')))
            with open(os.path.join(td, 'out', 'drift_slots.csv')) as fh:
                self.assertEqual(len(fh.readlines()), 171)

    def test_exit_3_and_counts_when_no_verdict_is_allowed(self):
        with tempfile.TemporaryDirectory() as td:
            f, d = self.files(td, many(40, span=5, served=20, fresh=45))
            with in_dir(td), contextlib.redirect_stderr(io.StringIO()), contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(drift.main(['--forecasts', f, '--dispositions', d, '--out', 'out']), 3)
            with open(os.path.join(td, 'out', 'drift.md')) as fh:
                self.assertIn('NO VERDICT YET', fh.read())

    def test_a_second_export_is_joined_and_deduplicated(self):
        with tempfile.TemporaryDirectory() as td:
            f, d = self.files(td, matters_world())
            with in_dir(td), contextlib.redirect_stdout(io.StringIO()):
                code = drift.main(['--forecasts', f, f, '--dispositions', d, d, '--out', 'out', '--draws', '100'])
            self.assertEqual(code, 0)
            with open(os.path.join(td, 'out', 'drift_slots.csv')) as fh:
                self.assertEqual(len(fh.readlines()), 171)

    def test_missing_column_is_exit_2(self):
        with tempfile.TemporaryDirectory() as td:
            f, d = self.files(td, many(3, served=20, fresh=45))
            with open(d, 'w') as fh:
                fh.write('disposition_id\n1\n')
            with in_dir(td), contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(drift.main(['--forecasts', f, '--dispositions', d, '--out', 'out']), 2)

    def test_out_outside_the_working_directory_is_refused(self):
        with tempfile.TemporaryDirectory() as cwd, tempfile.TemporaryDirectory() as elsewhere:
            f, d = self.files(cwd, many(3, served=20, fresh=45))
            err = io.StringIO()
            for out in (os.path.join(elsewhere, 'out'), os.path.join(cwd, '..', 'escape')):
                with in_dir(cwd), contextlib.redirect_stderr(err):
                    self.assertEqual(drift.main(['--forecasts', f, '--dispositions', d, '--out', out]), 2)
            self.assertIn('inside the working directory', err.getvalue())
            self.assertEqual(os.listdir(elsewhere), [])
            self.assertEqual(sorted(os.listdir(cwd)), ['d.csv', 'f.csv'])
            self.assertFalse(os.path.exists(os.path.join(cwd, '..', 'escape')))

    def test_an_input_outside_the_working_directory_is_refused(self):
        with tempfile.TemporaryDirectory() as td:
            cwd, elsewhere = os.path.join(td, 'cwd'), os.path.join(td, 'elsewhere')
            os.mkdir(cwd)
            os.mkdir(elsewhere)
            f, d = self.files(cwd, many(3, served=20, fresh=45))
            of, od = self.files(elsewhere, many(3, served=20, fresh=45))
            for outside_f, outside_d in ((of, od),
                                         (os.path.join('..', 'elsewhere', 'f.csv'),
                                          os.path.join('..', 'elsewhere', 'd.csv'))):
                for inputs in (([outside_f], [d]), ([f], [outside_d]), ([f, outside_f], [d])):
                    err = io.StringIO()
                    with in_dir(cwd), contextlib.redirect_stderr(err):
                        code = drift.main(['--forecasts', *inputs[0], '--dispositions', *inputs[1], '--out', 'out'])
                    self.assertEqual(code, 2)
                    self.assertIn('--forecasts/--dispositions must be inside the working directory', err.getvalue())
                    self.assertEqual(sorted(os.listdir(cwd)), ['d.csv', 'f.csv'])

    def test_an_output_file_linked_outside_the_working_directory_is_refused(self):
        with tempfile.TemporaryDirectory() as cwd, tempfile.TemporaryDirectory() as elsewhere:
            f, d = self.files(cwd, many(3, served=20, fresh=45))
            os.mkdir(os.path.join(cwd, 'out'))
            os.symlink(os.path.join(elsewhere, 'x.csv'), os.path.join(cwd, 'out', 'drift_slots.csv'))
            with in_dir(cwd), contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(drift.main(['--forecasts', f, '--dispositions', d, '--out', 'out']), 2)
            self.assertEqual(os.listdir(elsewhere), [])

    def test_relative_inputs_inside_the_working_directory_work(self):
        with tempfile.TemporaryDirectory() as td:
            self.files(td, matters_world())
            with in_dir(td), contextlib.redirect_stdout(io.StringIO()):
                code = drift.main(['--forecasts', 'f.csv', '--dispositions', 'd.csv', '--out', 'out', '--draws', '100'])
            self.assertEqual(code, 0)

    def test_defaults_are_the_pre_registered_ones(self):
        self.assertEqual((drift.SEED, drift.DRAWS, drift.DRIFT_BAR), (20261217, 2000, 20))
        self.assertEqual(stats.MAX_DROPPED_FRACTION, 0.05)


if __name__ == '__main__':
    unittest.main()
