"""Tests for latedown.py (late low-cloud downgrades) on synthetic rows. Rows come from test_premise.mk."""
import contextlib
import csv
import io
import os
import sys
import tempfile
import unittest
from collections import Counter
from datetime import date, datetime, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, ".."))
sys.path.insert(0, HERE)
import latedown as ld  # noqa: E402
import premise  # noqa: E402
import stats  # noqa: E402
from test_premise import mk  # noqa: E402

DRAWS = 300
SEED = 7
BASE = date(2026, 11, 1)
# (T+1 value, T+0 value) of the driver per level band: the pair's mean falls in band 0, 1 and 2
LEVELS = {0: (10, 40), 1: (30, 60), 2: (70, 100)}
_loc = [1000]


def day(i):
    return (BASE + timedelta(days=i)).isoformat()


def run_pair(loc, date_iso, r1, r0, c1, c0, e0, e1=None, f1=None, f0=None, ef=None, event='SUNRISE', name=None,
             t0kw=None, t1kw=None, types='LANDSCAPE', ef1=None):
    """The T+1 and T+0 runs of one slot. c = cone forecast, f = far forecast, e0/ef = ERA5 cone / far."""
    d = datetime.fromisoformat(date_iso)
    ev = d.replace(hour=7, minute=30)
    common = dict(location_id=loc, target_date=date_iso, target_type=event, solar_event_time=ev,
                  loc_name=name or 'Loc %d' % loc, loc_types=types)
    t1 = dict(common, forecast_run_at=d - timedelta(hours=10), days_ahead=1, rating=r1, solar_low_cloud=c1,
              far_solar_low_cloud=f1, cv_horizon_low_cloud=e0 if e1 is None else e1,
              cv_far_low_cloud=ef if ef1 is None else ef1)
    t0 = dict(common, forecast_run_at=d + timedelta(hours=3), days_ahead=0, rating=r0, solar_low_cloud=c0,
              far_solar_low_cloud=f0, cv_horizon_low_cloud=e0, cv_far_low_cloud=ef)
    t1.update(t1kw or {})
    t0.update(t0kw or {})
    return [mk(**t1), mk(**t0)]


def d_slot(i, band, hit, r1=4, r0=3, **kw):
    """A D slot on day i: the driver rose across the band; ERA5 sides with T+1 when ``hit``."""
    _loc[0] += 1
    lo, hi = LEVELS[band]
    return run_pair(_loc[0], day(i), r1, r0, lo, hi, lo if hit else hi, **kw)


def u_slot(i, band, hit, **kw):
    """A U slot on day i: the driver fell across the band; ``hit`` = ERA5 sides with T+0 (the lower run)."""
    _loc[0] += 1
    lo, hi = LEVELS[band]
    return run_pair(_loc[0], day(i), 3, 4, hi, lo, lo if hit else hi, **kw)


def many(fn, n, hits, band=1, dates=None):
    """n slots, the first ``hits`` of them hits, one per day over ``dates`` days (default n)."""
    dates = dates or n
    return [r for k in range(n) for r in fn(k % dates, band, k < hits)]


def run(rows, draws=DRAWS):
    text, items, details = ld.render(rows, draws, SEED)
    return text, items, details


def verdict_of(rows, draws=DRAWS):
    return run(rows, draws)[2]['summary']['verdict']


class ConstantsTest(unittest.TestCase):
    def test_plan_constants(self):
        self.assertEqual((ld.RISE_MIN, ld.RISE_MIN_SENSITIVITY, ld.DECISIVE_MARGIN), (20, 30, 10))
        self.assertEqual((ld.D_MIN_SLOTS, ld.D_MIN_DATES, ld.U_MIN_SLOTS, ld.U_MIN_DATES), (30, 10, 20, 8))
        self.assertEqual(ld.LEVEL_BANDS, ((0, 40), (40, 70), (70, 100)))
        self.assertEqual((ld.ERA5_MISMATCH_POINTS, ld.ERA5_MISMATCH_MAX_SHARE, ld.S_NEGLIGIBLE), (5, 0.01, 0.10))
        self.assertEqual(ld.MAX_DROPPED_FRACTION, stats.MAX_DROPPED_FRACTION)
        self.assertEqual((ld.DEFAULT_DRAWS, ld.BLOCK_DAYS), (2000, (5, 3, 7)))
        self.assertEqual(ld.TRIAGE_60_ROLLOUT, '2026-11-16')

    def test_band_edges(self):
        self.assertEqual([ld.band_of(v) for v in (0, 39.9, 40, 69.9, 70, 100)], [0, 0, 1, 1, 2, 2])


class VerdictTableTest(unittest.TestCase):
    """verdict_row(n_d, dates_d, n_u, dates_u, a_ci, a_drop, s_ci, s_drop, s_available) in the plan's order."""

    def v(self, a_ci=(0.6, 0.9), a_drop=0.0, s_ci=(-0.2, 0.3), s_drop=0.0, n_d=30, dates_d=10, n_u=20, dates_u=8,
          s_available=True):
        return ld.verdict_row(n_d, dates_d, n_u, dates_u, a_ci, a_drop, s_ci, s_drop, s_available)

    def test_row1_counts_gate(self):
        self.assertEqual(self.v(n_d=29)[:2], (1, ld.V_COUNTS))
        self.assertEqual(self.v(dates_d=9)[:2], (1, ld.V_COUNTS))
        self.assertNotEqual(self.v(n_d=30, dates_d=10)[0], 1)
        # row 1 beats everything below it
        self.assertEqual(self.v(n_d=0, dates_d=0, a_ci=None, a_drop=1.0)[0], 1)

    def test_row2_dropped_draws_strict(self):
        self.assertEqual(self.v(a_drop=0.0501)[:2], (2, ld.V_DRAWS))
        self.assertNotEqual(self.v(a_drop=0.05)[0], 2)      # exactly 5% is not "more than"
        self.assertEqual(self.v(a_ci=None, a_drop=1.0)[0], 2)

    def test_row3_no_flaw_upper_bound_strictly_below_half(self):
        self.assertEqual(self.v(a_ci=(0.1, 0.4999))[:2], (3, ld.V_NO_FLAW))
        self.assertEqual(self.v(a_ci=(0.1, 0.5))[:2], (4, ld.V_INCONCLUSIVE))   # exactly 50% is neither side

    def test_row4_interval_includes_half(self):
        self.assertEqual(self.v(a_ci=(0.4, 0.7))[:2], (4, ld.V_INCONCLUSIVE))
        self.assertEqual(self.v(a_ci=(0.5, 0.9))[:2], (4, ld.V_INCONCLUSIVE))   # lower bound exactly 50%
        self.assertNotEqual(self.v(a_ci=(0.5001, 0.9))[0], 4)

    def test_row5_a_only_when_the_control_cannot_be_read(self):
        self.assertEqual(self.v(n_u=19)[:2], (5, ld.V_A_ONLY))
        self.assertEqual(self.v(dates_u=7)[:2], (5, ld.V_A_ONLY))
        self.assertEqual(self.v(s_available=False, s_ci=None)[:2], (5, ld.V_A_ONLY))
        self.assertEqual(self.v(s_drop=0.0501)[:2], (5, ld.V_A_ONLY))
        self.assertNotEqual(self.v(s_drop=0.05)[0], 5)
        self.assertEqual(self.v(s_ci=None)[:2], (5, ld.V_A_ONLY))

    def test_row6_late_rise_flaw_lower_bound_strictly_above_zero(self):
        self.assertEqual(self.v(s_ci=(0.0001, 0.4))[:2], (6, ld.V_FLAW))
        self.assertNotEqual(self.v(s_ci=(0.0, 0.4))[0], 6)

    def test_row7_both_ways_upper_bound_strictly_below_ten_points(self):
        self.assertEqual(self.v(s_ci=(-0.2, 0.0999))[:2], (7, ld.V_BOTH_WAYS))
        self.assertEqual(self.v(s_ci=(-0.2, 0.10))[:2], (8, ld.V_CONTROL))

    def test_row8_control_inconclusive(self):
        self.assertEqual(self.v(s_ci=(-0.2, 0.3))[:2], (8, ld.V_CONTROL))

    def test_every_row_has_a_reason(self):
        for kw in (dict(n_d=1), dict(a_drop=0.5), dict(a_ci=(0.1, 0.2)), dict(a_ci=(0.4, 0.6)), dict(n_u=0),
                   dict(s_ci=(0.1, 0.2)), dict(s_ci=(-0.3, 0.05)), dict(s_ci=(-0.2, 0.3))):
            self.assertTrue(self.v(**kw)[2])


class VerdictEndToEndTest(unittest.TestCase):
    """The same rows through the whole pipeline (small draws, fixed seed)."""

    def test_row1_counts(self):
        rows = many(d_slot, 29, 29)                       # 29 D slots only
        self.assertEqual(verdict_of(rows)[:2], (1, ld.V_COUNTS))
        rows = many(d_slot, 30, 30, dates=9)              # 30 slots but 9 dates
        self.assertEqual(verdict_of(rows)[:2], (1, ld.V_COUNTS))

    def test_row2_dropped_draws(self):
        # 10 D slots on the last 10 days of a 60-day window (a filler pair with an unchanged rating opens it): a
        # resample misses them all in about 9% of the draws
        rows = [r for k in range(10) for r in d_slot(50 + k, 1, True)]
        rows += [r for k in range(20) for r in d_slot(50 + k % 10, 1, True)]
        rows += run_pair(1, day(0), 4, 4, 30, 30, 30)
        text, _, det = run(rows, draws=400)
        s = det['summary']
        self.assertEqual(s['n_d'], 30)
        self.assertGreater(s['a_drop'][5], ld.MAX_DROPPED_FRACTION)
        self.assertEqual(s['verdict'][:2], (2, ld.V_DRAWS))
        self.assertIn('INCONCLUSIVE (draws)', text)

    def test_row3_no_flaw(self):
        rows = many(d_slot, 40, 0)
        self.assertEqual(verdict_of(rows)[:2], (3, ld.V_NO_FLAW))

    def test_row4_inconclusive(self):
        rows = many(d_slot, 40, 20)
        self.assertEqual(verdict_of(rows)[:2], (4, ld.V_INCONCLUSIVE))

    def test_row5_a_only_without_u(self):
        rows = many(d_slot, 40, 40)
        self.assertEqual(verdict_of(rows)[:2], (5, ld.V_A_ONLY))

    def test_row5_a_only_when_a_band_holding_d_has_no_u(self):
        rows = many(d_slot, 40, 40, band=2) + many(u_slot, 30, 15, band=0)
        s = run(rows)[2]['summary']
        self.assertIsNone(s['s'])
        self.assertEqual(s['verdict'][:2], (5, ld.V_A_ONLY))
        self.assertIn('unavailable', s['verdict'][2])

    def test_row6_late_rise_flaw(self):
        rows = many(d_slot, 40, 40) + many(u_slot, 30, 0)
        s = run(rows)[2]['summary']
        self.assertAlmostEqual(s['s'], 1.0)
        self.assertEqual(s['verdict'][:2], (6, ld.V_FLAW))

    def test_row7_both_ways(self):
        rows = many(d_slot, 40, 40) + many(u_slot, 30, 30)
        s = run(rows)[2]['summary']
        self.assertAlmostEqual(s['s'], 0.0)
        self.assertEqual(s['verdict'][:2], (7, ld.V_BOTH_WAYS))    # S interval [0, 0]: lower bound 0 is not above 0

    def test_row8_control_inconclusive(self):
        rows = many(d_slot, 40, 32) + many(u_slot, 30, 24)
        s = run(rows)[2]['summary']
        self.assertEqual(s['verdict'][:2], (8, ld.V_CONTROL), s['verdict'])

    def test_u_gate_fails_below_twenty_slots(self):
        rows = many(d_slot, 40, 40) + many(u_slot, 19, 0)
        self.assertEqual(verdict_of(rows)[:2], (5, ld.V_A_ONLY))
        # U on every fifth day, so every 5-day block of the 40-day window holds one (no dropped S draw)
        def u_on(n_dates):
            return [r for k in range(20) for r in u_slot(5 * (k % n_dates), 1, False)]
        self.assertEqual(verdict_of(many(d_slot, 40, 40) + u_on(7))[:2], (5, ld.V_A_ONLY))
        self.assertEqual(verdict_of(many(d_slot, 40, 40) + u_on(8))[:2], (6, ld.V_FLAW))

    def test_verdict_comes_first_in_the_report(self):
        text, _, det = run(many(d_slot, 40, 0))
        lines = text.splitlines()
        self.assertTrue(lines[2].startswith('## Verdict: NO FLAW (row 3)'), lines[:4])
        self.assertLess(text.index('## Verdict'), text.index('## Sensitivities'))
        self.assertIn('reanalysis, not an observation', text)


class RatingTest(unittest.TestCase):
    def test_triage_on_low_cloud_counts_as_one(self):
        tri = dict(rating=None, batch_state=None, triage_reason='HIGH_CLOUD',
                   triage_message='Solar horizon low cloud 90% - sun blocked')
        rows = []
        for i in range(30):
            rows += run_pair(2000 + i, day(i), 3, None, 30, 60, 30, t0kw=tri)
        s = run(rows)[2]['summary']
        self.assertEqual(s['n_d'], 30)                     # r1 3 > r0 1, rise 30
        _, items, _ = run(rows)
        self.assertTrue(all(i['pair']['r0'] == 1 and i['pair']['how0'] == 'stand-down' for i in items))
        # a T+1 stand-down is a 1 too: a rise in rating makes a U
        rows = run_pair(1, day(0), None, 3, 60, 30, 30, t1kw=tri)
        p = ld.build_pairs(rows)['pairs'][0]
        self.assertEqual((p['r1'], p['r0'], ld.classify(p)['kind']), (1, 3, 'U'))

    def test_other_triage_and_unrated_make_the_pair_ineligible(self):
        other = dict(rating=None, batch_state=None, triage_reason='PRECIPITATION', triage_message='low cloud 90%')
        nomsg = dict(rating=None, batch_state=None, triage_reason='HIGH_CLOUD', triage_message='mid cloud')
        unrated = dict(rating=None)
        for kw in (other, nomsg, unrated):
            p = ld.build_pairs(run_pair(1, day(0), 4, None, 30, 60, 30, t0kw=kw))['pairs'][0]
            self.assertIsNone(p['r0'])
            c = ld.classify(p)
            self.assertIsNone(c['kind'])
            self.assertIn('rating unusable', c['reason'])
        p = ld.build_pairs(run_pair(1, day(0), None, 3, 30, 60, 30, t1kw=other))['pairs'][0]
        self.assertIn('T+1 other triage', ld.classify(p)['reason'])


class DriverTest(unittest.TestCase):
    def classify(self, c1, c0, f1, f0, e, ef, r1=4, r0=3):
        p = ld.build_pairs(run_pair(1, day(0), r1, r0, c1, c0, e, f1=f1, f0=f0, ef=ef))['pairs'][0]
        return ld.classify(p)

    def test_larger_rise_wins(self):
        c = self.classify(c1=30, c0=55, f1=10, f0=40, e=30, ef=10)     # cone +25, far +30
        self.assertEqual((c['kind'], c['driver'], c['f1'], c['f0'], c['e']), ('D', 'far', 10, 40, 10))
        c = self.classify(c1=30, c0=60, f1=10, f0=35, e=30, ef=10)     # cone +30, far +25
        self.assertEqual((c['kind'], c['driver']), ('D', 'cone'))

    def test_cone_on_a_tie(self):
        c = self.classify(c1=30, c0=55, f1=10, f0=35, e=30, ef=10)     # both +25
        self.assertEqual((c['driver'], c['e']), ('cone', 30))

    def test_far_can_drive_alone_and_a_small_cone_rise_does_not_qualify(self):
        c = self.classify(c1=30, c0=35, f1=10, f0=45, e=30, ef=20)
        self.assertEqual((c['kind'], c['driver'], c['e']), ('D', 'far', 20))

    def test_null_far_leaves_the_cone(self):
        c = self.classify(c1=30, c0=60, f1=None, f0=None, e=30, ef=None)
        self.assertEqual((c['kind'], c['driver']), ('D', 'cone'))
        c = self.classify(c1=30, c0=60, f1=10, f0=None, e=30, ef=10)     # null at one run only: far has no rise
        self.assertEqual(c['driver'], 'cone')

    def test_rise_threshold_is_inclusive_at_twenty(self):
        self.assertEqual(self.classify(30, 50, None, None, 30, None)['kind'], 'D')
        c = self.classify(30, 49, None, None, 30, None)
        self.assertIsNone(c['kind'])
        self.assertIn('needs a rise of 20', c['reason'])
        p = ld.build_pairs(run_pair(1, day(0), 4, 3, 30, 59, 30))['pairs'][0]
        self.assertIsNone(ld.classify(p, ld.RISE_MIN_SENSITIVITY)['kind'])
        p = ld.build_pairs(run_pair(1, day(0), 4, 3, 30, 60, 30))['pairs'][0]
        self.assertEqual(ld.classify(p, ld.RISE_MIN_SENSITIVITY)['kind'], 'D')

    def test_driver_without_era5_is_dropped_and_counted(self):
        p = ld.build_pairs(run_pair(1, day(0), 4, 3, 30, 60, None))['pairs'][0]
        self.assertTrue(ld.classify(p)['era5_missing'])
        p = ld.build_pairs(run_pair(1, day(0), 4, 3, 30, 60, 30, t0kw=dict(cv_id=None)))['pairs'][0]
        self.assertTrue(ld.classify(p)['era5_missing'])
        # the cone is the driver; far ERA5 being present does not rescue it
        p = ld.build_pairs(run_pair(1, day(0), 4, 3, 30, 60, None, f1=10, f0=15, ef=10))['pairs'][0]
        self.assertTrue(ld.classify(p)['era5_missing'])

    def test_u_uses_the_larger_fall(self):
        p = ld.build_pairs(run_pair(1, day(0), 3, 4, 60, 40, 40, f1=80, f0=40, ef=40))['pairs'][0]
        c = ld.classify(p)
        self.assertEqual((c['kind'], c['driver']), ('U', 'far'))
        p = ld.build_pairs(run_pair(1, day(0), 3, 4, 60, 40, 40, f1=60, f0=40, ef=40))['pairs'][0]
        self.assertEqual(ld.classify(p)['driver'], 'cone')

    def test_equal_ratings_are_neither(self):
        p = ld.build_pairs(run_pair(1, day(0), 3, 3, 30, 90, 30))['pairs'][0]
        self.assertEqual(ld.classify(p)['reason'], 'rating unchanged')


class SidingTest(unittest.TestCase):
    def side(self, e, **kw):
        p = ld.build_pairs(run_pair(1, day(0), 4, 3, 30, 60, e, **kw))['pairs'][0]
        return ld.classify(p)

    def test_sides(self):
        self.assertEqual(self.side(30)['side'], 'T1')
        self.assertEqual(self.side(44.9)['side'], 'T1')
        self.assertEqual(self.side(60)['side'], 'T0')
        self.assertEqual(self.side(45.1)['side'], 'T0')

    def test_exact_tie_is_reported_and_left_out_of_the_denominator(self):
        self.assertEqual(self.side(45)['side'], 'tie')
        rows = many(d_slot, 30, 20)
        rows += [r for k in range(5) for r in run_pair(3000 + k, day(k), 4, 3, 30, 60, 45)]
        s = run(rows)[2]['summary']
        self.assertEqual((s['n_d'], s['k_d'], s['ties_d']), (30, 20, 5))
        self.assertAlmostEqual(s['a'], 20 / 30)

    def test_ties_do_not_count_towards_the_gate(self):
        rows = many(d_slot, 29, 29) + [r for k in range(5) for r in run_pair(3000 + k, day(k), 4, 3, 30, 60, 45)]
        self.assertEqual(verdict_of(rows)[:2], (1, ld.V_COUNTS))

    def test_decisive_margin(self):
        p = ld.build_pairs(run_pair(1, day(0), 4, 3, 30, 60, 35))['pairs'][0]
        self.assertEqual(ld.classify(p)['margin'], 20)       # |30-35| = 5 vs |60-35| = 25
        p = ld.build_pairs(run_pair(1, day(0), 4, 3, 30, 60, 40))['pairs'][0]
        self.assertEqual(ld.classify(p)["margin"], 10)       # 20 vs 30: exactly the decisive margin


class BandWeightingTest(unittest.TestCase):
    def rows(self):
        # D: band 0 4 slots (all hits), band 2 36 slots (18 hits): a = 22/40
        # U: band 0 36 slots (all hits), band 2 15 slots (6 hits): raw u = 42/51
        rows = [r for k in range(4) for r in d_slot(k, 0, True)]
        rows += [r for k in range(36) for r in d_slot(k, 2, k < 18)]
        rows += [r for k in range(36) for r in u_slot(k, 0, True)]
        rows += [r for k in range(15) for r in u_slot(k, 2, k < 6)]
        return rows

    def test_weighted_s_differs_in_sign_from_raw(self):
        s = run(self.rows())[2]['summary']
        self.assertAlmostEqual(s['a'], 22 / 40)
        self.assertAlmostEqual(s['u'], 42 / 51)
        self.assertLess(s['a'] - s['u'], 0)                   # raw a - u: negative
        w0, w2 = 4 / 40, 36 / 40
        self.assertAlmostEqual(s['u_w'], w0 * 1.0 + w2 * 6 / 15)
        self.assertGreater(s['s'], 0)                         # level-matched S: positive
        self.assertAlmostEqual(s['s'], 22 / 40 - s['u_w'])
        self.assertEqual(s['bands_d'], [(4, 4), (0, 0), (18, 36)])
        self.assertEqual(s['bands_u'], [(36, 36), (0, 0), (6, 15)])
        text = run(self.rows())[0]
        self.assertIn('0-40: 4/4, 40-70: 0/0, 70-100: 18/36', text)
        self.assertIn('Raw a - u: -', text)

    def test_weighting_changes_the_gate_outcome(self):
        # raw u matches a (S raw = 0) but D sits in the band where U never agrees: weighted S is large
        rows = [r for k in range(40) for r in d_slot(k, 2, True)]
        rows += [r for k in range(60) for r in u_slot(k % 40, 0, True)]
        rows += [r for k in range(40) for r in u_slot(k, 2, False)]
        s = run(rows)[2]['summary']
        self.assertAlmostEqual(s['a'] - s['u'], 1 - 60 / 100)
        self.assertAlmostEqual(s['u_w'], 0.0)
        self.assertAlmostEqual(s['s'], 1.0)
        self.assertEqual(s['verdict'][:2], (6, ld.V_FLAW))

    def test_s_unavailable_helper(self):
        # D in band 0 and 1, U only in band 0
        t = (5, 10, 0, 0, 3, 10) + (4, 8, 0, 0, 0, 0)
        self.assertIsNone(ld.u_w_of(t))
        self.assertIsNone(ld.s_of(t))
        self.assertIsNone(ld.a_of((0,) * 12))
        self.assertIsNone(ld.u_w_of((0,) * 12))


class IneligibleTest(unittest.TestCase):
    def test_eligibility_filter_and_counts(self):
        rows = many(d_slot, 30, 20)
        # a post-event T+0 run, a PENDING one and an ABANDONED one do not count
        rows += run_pair(5001, day(0), 4, 3, 30, 60, 30, t0kw=dict(forecast_run_at=datetime(2026, 11, 1, 9, 0)))
        rows += run_pair(5002, day(0), 4, 3, 30, 60, 30, t0kw=dict(batch_state='PENDING'))
        rows += run_pair(5003, day(0), 4, 3, 30, 60, 30, t0kw=dict(batch_state='ABANDONED'))
        # T+1 only; T+0 only
        rows += [run_pair(5004, day(1), 4, 3, 30, 60, 30)[0]]
        rows += [run_pair(5005, day(1), 4, 3, 30, 60, 30)[1]]
        # not a sky location
        rows += run_pair(5006, day(2), 4, 3, 30, 60, 30, types='WILDLIFE')
        # no ERA5
        rows += run_pair(5007, day(3), 4, 3, 30, 60, None)
        rows += run_pair(5008, day(3), 4, 3, 30, 60, 30, t0kw=dict(cv_id=None))
        # the latest T+0 wins over an earlier one
        rows += run_pair(5009, day(4), 4, 3, 30, 60, 30)
        rows += [mk(location_id=5009, target_date=day(4), target_type='SUNRISE', days_ahead=0, rating=4,
                    solar_low_cloud=30, cv_horizon_low_cloud=30,
                    solar_event_time=datetime.fromisoformat(day(4)).replace(hour=7, minute=30),
                    forecast_run_at=datetime.fromisoformat(day(4)) + timedelta(hours=1), loc_name='Loc 5009')]
        built = ld.build_pairs(rows)
        keys = {p['location_id'] for p in built['pairs']}
        self.assertIn(5009, keys)
        self.assertFalse(keys & {5001, 5002, 5003})    # no eligible T+0 run: no pair
        self.assertEqual(built['t0_only'], 1)          # 5005
        self.assertEqual({k[0] for k, _ in built['t1_only']}, {5001, 5002, 5003, 5004})
        d, u, missing = ld.items_of(built['pairs'])
        self.assertEqual(missing, 2)
        self.assertNotIn(5006, {i['pair']['location_id'] for i in d})
        self.assertEqual(len(d), 30 + 1)               # the 30, plus 5009 (its latest T+0 is 3, ERA5 30)
        text = run(rows)[0]
        self.assertIn('driver ERA5 missing (dropped) | 2', text)
        self.assertIn('Slots with an eligible T+0 run and no eligible T+1 run', text)

    def test_t1_only_report_by_event_and_month(self):
        rows = many(d_slot, 30, 20)
        rows += [run_pair(6001, '2026-12-03', 4, 3, 30, 60, 30)[0]]
        rows += [run_pair(6002, '2026-12-04', 4, 3, 30, 60, 30, event='SUNSET')[0]]
        text = run(rows)[0]
        self.assertIn('Sky slots: **2**', text)
        self.assertIn('| 2026-12 | SUNRISE | 0 | 1 | 100.0% |', text)
        self.assertIn('| 2026-12 | SUNSET | 0 | 1 | 100.0% |', text)

    def test_null_far_is_counted_separately(self):
        rows = many(d_slot, 30, 20)                       # far forecast null at both runs
        text = run(rows)[0]
        self.assertIn('Null `far_solar_low_cloud` at either run (usable-rating sky pairs; older rows): 30', text)

    def test_lead_hours_reported(self):
        text = run(many(d_slot, 30, 20))[0]
        self.assertIn('Lead hours (run to event), sky pairs: T+0 run min 4.5, median 4.5, max 4.5; '
                      'T+1 run min 17.5, median 17.5, max 17.5.', text)


class Era5MismatchTest(unittest.TestCase):
    def rows(self, bad, total=100):
        rows = []
        for k in range(total):
            e1 = 40 if k < bad else None                 # T+1 row 10 points off the T+0 row's 30
            rows += run_pair(7000 + k, day(k % 30), 4, 4, 30, 30, 30, e1=e1)
        return rows

    def test_stop_above_one_percent(self):
        text, items, det = run(self.rows(2))
        self.assertTrue(det['stopped'])
        self.assertEqual((det['bad'], det['eligible']), (2, 100))
        self.assertIn('STOPPED', text)
        self.assertNotIn('LATE-RISE', text)
        self.assertEqual(items, [])
        self.assertEqual(text.count('Loc 70'), 2)       # the pairs are printed

    def test_exactly_one_percent_does_not_stop_and_five_points_is_not_a_mismatch(self):
        det = run(self.rows(1))[2]
        self.assertFalse(det['stopped'])
        self.assertEqual(det['bad'], 1)
        rows = []
        for k in range(100):
            rows += run_pair(7000 + k, day(k % 30), 4, 4, 30, 30, 30, e1=35)     # exactly 5 apart
        self.assertEqual(ld.era5_mismatch(ld.build_pairs(rows)['pairs'])[1], 0)

    def test_cli_stop_exit_code_and_outputs(self):
        with tempfile.TemporaryDirectory() as td:
            src = os.path.join(td, 'f.csv')
            write_export(self.rows(5), src)
            err = io.StringIO()
            with in_dir(td), contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(err):
                rc = ld.main([src, '--out', os.path.join(td, 'out')])
            self.assertEqual(rc, 3)
            self.assertIn('STOPPED', err.getvalue())
            self.assertTrue(os.path.exists(os.path.join(td, 'out', 'latedown.md')))


class TriggerSlotTest(unittest.TestCase):
    def rows(self):
        rows = many(d_slot, 30, 20)
        # Copt Hill: cone fell 73 -> 60; far rose 2 -> 25 (23 points): qualifies on the far
        rows += run_pair(8001, '2026-11-30', 3, 2, 73, 60, 10, f1=2, f0=25, ef=8, name='Copt Hill (Durham)')
        # Bamburgh Castle: far corridor 40 -> 98
        rows += run_pair(8002, '2026-12-05', 4, 3, 20, 25, 20, f1=40, f0=98, ef=55, name='Bamburgh Castle')
        return rows

    def test_both_print_values_and_qualify(self):
        text = run(self.rows())[0]
        self.assertIn('**Copt Hill, 2026-11-30 sunrise**', text)
        self.assertIn('Copt Hill (Durham): rating T+1 3 (prompted), T+0 2 (prompted); cone T+1 73, T+0 60, '
                      'ERA5 (T+0 row) 10; far T+1 2, T+0 25, ERA5 (T+0 row) 8. **Qualifies as D: yes** '
                      '(driver far, ERA5 sides with T1)', text)
        self.assertIn('Bamburgh Castle: rating T+1 4 (prompted), T+0 3 (prompted)', text)
        self.assertIn('far T+1 40, T+0 98, ERA5 (T+0 row) 55', text)
        self.assertEqual(text.count('**Qualifies as D: yes**'), 2)

    def test_copt_hill_without_a_far_reading_does_not_qualify(self):
        rows = many(d_slot, 30, 20)
        rows += run_pair(8001, '2026-11-30', 3, 2, 73, 60, 10, f1=2, f0=None, ef=8, name='Copt Hill (Durham)')
        text = run(rows)[0]
        self.assertIn('**Qualifies as D: no** (driver cone fell 13 points (needs a rise of 20))', text)

    def test_missing_slot_and_missing_runs_are_stated(self):
        text = run(many(d_slot, 30, 20))[0]
        self.assertIn('No row in the export for a location whose name contains "copt hill"', text)
        self.assertIn('No row in the export for a location whose name contains "bamburgh castle"', text)
        rows = many(d_slot, 30, 20) + [run_pair(8001, '2026-11-30', 3, 2, 73, 60, 10, name='Copt Hill')[0]]
        text = run(rows)[0]
        self.assertIn('Copt Hill: no eligible T+0 run; not a pair, so not a D. **Qualifies as D: no**', text)

    def u_text(self, c1, c0, e0):
        rows = many(d_slot, 30, 20)
        rows += run_pair(8002, '2026-12-05', 3, 4, c1, c0, e0, f1=95, f0=98, ef=100, name='Bamburgh Castle')
        return run(rows)[0]

    def test_a_u_slot_is_named_with_era5_on_t1(self):
        text = self.u_text(68, 11, 81)
        self.assertIn('**Qualifies as D: no** (a late upgrade: U slot, driver cone, ERA5 sides with T1)', text)
        self.assertNotIn('()', text)

    def test_a_u_slot_is_named_with_era5_on_t0(self):
        text = self.u_text(68, 11, 20)
        self.assertIn('(a late upgrade: U slot, driver cone, ERA5 sides with T0)', text)
        self.assertNotIn('()', text)

    def test_a_u_slot_tie_reads_sensibly(self):
        text = self.u_text(60, 20, 40)
        self.assertIn('(a late upgrade: U slot, driver cone, ERA5 equidistant from both runs)', text)
        self.assertNotIn('()', text)

    def test_the_trigger_dates_are_excluded_in_a_sensitivity(self):
        text = run(self.rows())[0]
        self.assertIn('without 2026-11-30 and 2026-12-05', text)
        self.assertIn('without 2026-10-15', text)


class SensitivityAndSplitTest(unittest.TestCase):
    def test_sensitivity_cases_present(self):
        rows = many(d_slot, 40, 30) + many(u_slot, 30, 10)
        text = run(rows)[0]
        for label in ('rise threshold 30 instead of 20', 'decisive siding only', 'cone driver only',
                      'far driver only'):
            self.assertIn(label, text)

    def test_decisive_only_drops_close_calls(self):
        rows = many(d_slot, 30, 30)
        rows += [r for k in range(5) for r in run_pair(9000 + k, day(k), 4, 3, 30, 60, 44)]   # 14 vs 16: margin 2
        d, u, _ = ld.items_of(ld.build_pairs(rows)['pairs'])
        self.assertEqual(len(d), 35)
        self.assertEqual(len([i for i in d if i['margin'] >= ld.DECISIVE_MARGIN]), 30)

    def test_small_split_rows_print_count_only(self):
        rows = many(d_slot, 40, 30)
        rows += [r for k in range(3) for r in d_slot(k, 1, True, t0kw=dict(evaluation_model='HAIKU_45'))]
        text = run(rows)[0]
        self.assertIn('| HAIKU_45 | 3 | 3/3 |', text)
        self.assertIn('| SONNET_55 | 40 | 30/40 75.0%', text)

    def test_triage_era_split_by_t0_run_date(self):
        rows = [r for k in range(12) for r in d_slot(k, 1, True)]            # 1 - 12 Nov: before
        rows += [r for k in range(20, 32) for r in d_slot(k, 1, False)]       # 21 Nov on: after
        text = run(rows)[0]
        self.assertIn('| before 2026-11-16 (80% rule) | 12 | 12/12', text)
        self.assertIn('| from 2026-11-16 (60% rule) | 12 | 0/12', text)

    def test_month_split_has_a_nov_dec_row(self):
        rows = many(d_slot, 40, 30)
        text = run(rows)[0]
        self.assertIn('| Nov-Dec 2026 | 40 |', text)
        self.assertIn('| 2026-12 | 10 |', text)
        self.assertIn('| 2026-11 | 30 |', text)

    def test_phantom_share_and_fall_size(self):
        rows = [r for k in range(10) for r in d_slot(k, 2, True, r1=5, r0=3)]    # f0 = 100, ERA5 = 70: not phantom
        rows += [r for k in range(10) for r in run_pair(9100 + k, day(k), 4, 3, 30, 70, 10)]   # f0 70, e 10: phantom
        text = run(rows)[0]
        self.assertIn('Phantom within D (driver forecast at T+0 >= 60 and ERA5 < 20): 10/20 50.0%', text)
        self.assertIn('| 2 or more stars | 10 |', text)
        self.assertIn('| 1 star | 10 |', text)


class CsvAndCliTest(unittest.TestCase):
    def test_cli_writes_both_outputs(self):
        rows = many(d_slot, 40, 30) + many(u_slot, 30, 10)
        with tempfile.TemporaryDirectory() as td:
            src = os.path.join(td, 'f.csv')
            write_export(rows, src)
            out = os.path.join(td, 'out')
            with in_dir(td), contextlib.redirect_stdout(io.StringIO()):
                rc = ld.main([src, '--out', out, '--draws', '100', '--seed', '3'])
            self.assertEqual(rc, 0)
            with open(os.path.join(out, 'latedown.md'), encoding='utf-8') as f:
                md = f.read()
            self.assertTrue(md.startswith('# Late low-cloud downgrades'))
            self.assertIn('## Verdict:', md)
            with open(os.path.join(out, 'latedown_slots.csv'), newline='', encoding='utf-8') as g:
                recs = list(csv.DictReader(g))
            self.assertEqual(len(recs), 70)
            self.assertEqual(sorted({r['kind'] for r in recs}), ['D', 'U'])
            self.assertEqual(sum(1 for r in recs if r['kind'] == 'D'), 40)
            self.assertEqual(recs[0]['driver'], 'cone')

    def test_missing_column_is_an_error(self):
        with tempfile.TemporaryDirectory() as td:
            src = os.path.join(td, 'f.csv')
            with open(src, 'w') as f:
                f.write('evaluation_id\n1\n')
            with in_dir(td), contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(ld.main([src, '--out', td]), 2)

    def test_out_outside_the_working_directory_is_refused(self):
        with tempfile.TemporaryDirectory() as cwd, tempfile.TemporaryDirectory() as elsewhere:
            src = os.path.join(cwd, 'f.csv')
            write_export(many(d_slot, 3, 1), src)
            err = io.StringIO()
            for out in (os.path.join(elsewhere, 'out'), os.path.join(cwd, '..', 'escape')):
                with in_dir(cwd), contextlib.redirect_stderr(err):
                    self.assertEqual(ld.main([src, '--out', out]), 2)
            self.assertIn('inside the working directory', err.getvalue())
            self.assertEqual(os.listdir(elsewhere), [])
            self.assertEqual(os.listdir(cwd), ['f.csv'])
            self.assertFalse(os.path.exists(os.path.join(cwd, '..', 'escape')))

    def test_same_seed_same_report(self):
        rows = many(d_slot, 40, 30) + many(u_slot, 30, 10)
        first = run(rows)[0]
        second = run(rows)[0]
        self.assertEqual(first, second)


@contextlib.contextmanager
def in_dir(path):
    """Run with ``path`` as the working directory (the CLI only writes inside it)."""
    prev = os.getcwd()
    os.chdir(path)
    try:
        yield
    finally:
        os.chdir(prev)


def write_export(rows, path):
    with open(path, 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        w.writerow(premise.COLUMNS)
        for r in rows:
            out = []
            for c in premise.COLUMNS:
                v = r[c]
                if v is None:
                    out.append('')
                elif isinstance(v, datetime):
                    out.append(v.strftime('%Y-%m-%dT%H:%M:%S'))
                elif isinstance(v, bool):
                    out.append('t' if v else 'f')
                else:
                    out.append(v)
            w.writerow(out)



# ---------------------------------------------------------------- same-day mode (same-day-downgrade-plan.md)

STAND_DOWN = dict(triage_reason='HIGH_CLOUD', triage_message='Solar horizon low cloud 81% - sun blocked', rating=None)
SD_RUNS = ((5, 0), (13, 16))      # the two T+0 runs of the 16 Dec slot


def sd_run(loc, date_iso, hm, rating, cone, e, far=None, ef=None, down=False, event='SUNSET', ev_hm=(16, 0),
           days_ahead=0, name=None, **kw):
    """One run of a same-day slot at hour:minute of the event day (days_ahead 1: the evening before at 21:04)."""
    d = datetime.fromisoformat(date_iso)
    when = d.replace(hour=hm[0], minute=hm[1]) if days_ahead == 0 else (d - timedelta(days=1)).replace(hour=21,
                                                                                                         minute=4)
    row = dict(location_id=loc, target_date=date_iso, target_type=event, solar_event_time=d.replace(
        hour=ev_hm[0], minute=ev_hm[1]), loc_name=name or 'Loc %d' % loc, loc_types='LANDSCAPE',
        forecast_run_at=when, days_ahead=days_ahead, rating=rating, solar_low_cloud=cone, far_solar_low_cloud=far,
        cv_horizon_low_cloud=e, cv_far_low_cloud=ef)
    if down:
        row.update(STAND_DOWN)
    row.update(kw)
    return mk(**row)


def sd_slot(i, e_run, l_run, e, loc=None, **kw):
    """A same-day slot on day i. A run is (rating or None for a stand-down, cone); ERA5 cone is ``e`` on both."""
    if loc is None:
        _loc[0] += 1
        loc = _loc[0]
    rows = []
    for hm, (rating, cone) in zip(kw.pop('hms', SD_RUNS), (e_run, l_run)):
        rows.append(sd_run(loc, day(i), hm, rating, cone, e, down=rating is None, **kw))
    return rows


def sd_d(i, band, hit, r_e=4, r_l=3, **kw):
    lo, hi = LEVELS[band]
    return sd_slot(i, (r_e, lo), (r_l, hi), lo if hit else hi, **kw)


def sd_u(i, band, hit, **kw):
    lo, hi = LEVELS[band]
    return sd_slot(i, (3, hi), (4, lo), lo if hit else hi, **kw)


def sd_o(i, band, hit, r_e=4, **kw):
    """O: E rated r_e, L stood down on low cloud (cone high)."""
    lo, hi = LEVELS[band]
    return sd_slot(i, (r_e, lo), (None, hi), lo if hit else hi, **kw)


def sd_o2(i, band, hit, r_l=4, **kw):
    """O': E stood down (cone high), L rated r_l (cone low); a hit is ERA5 siding with L."""
    lo, hi = LEVELS[band]
    return sd_slot(i, (None, hi), (r_l, lo), lo if hit else hi, **kw)


def sd_many(fn, n, hits, band=1, dates=None, **kw):
    dates = dates or n
    return [r for k in range(n) for r in fn(k % dates, band, k < hits, **kw)]


def sd_run_pair(rows):
    return ld.build_pairs(rows, ld.same_day_mode())


def sd_text(rows, draws=DRAWS):
    text, items, details = ld.render(rows, draws, SEED, ld.same_day_mode())
    return text, items, details


def sd_trigger_rows():
    """The 16 Dec shape: T+0 05:00 rated 4 (cone 21), 13:16 HIGH_CLOUD stand-down (cone 81); T+1 runs all stand-downs."""
    c = dict(loc=7001, name='Copt Hill (Durham)', ev_hm=(15, 36))
    rows = [sd_run(c['loc'], '2026-12-16', (5, 0), 4, 21, 30, far=5, ef=5, name=c['name'], ev_hm=c['ev_hm']),
            sd_run(c['loc'], '2026-12-16', (13, 16), None, 81, 30, far=10, ef=5, down=True, name=c['name'],
                   ev_hm=c['ev_hm'], headline='stood down')]
    rows += [sd_run(c['loc'], '2026-12-16', (0, 0), None, 70 + k, 30, down=True, days_ahead=1, name=c['name'],
                    ev_hm=c['ev_hm'], forecast_run_at=datetime(2026, 12, 15, 9 + 12 * k, 4 * k))
             for k in range(2)]
    return rows


class SameDayPairingTest(unittest.TestCase):
    def one(self, runs, mode=None):
        rows = [sd_run(1, '2026-12-01', hm, 3, 30, 30) for hm in runs]
        return ld.latest_by_lead(rows, mode or ld.same_day_mode())[(1, '2026-12-01', 'SUNSET')]

    def test_two_runs_pair_e_earlier_l_latest(self):
        by = self.one([(5, 0), (13, 16)])
        self.assertEqual((by[1]['forecast_run_at'].hour, by[0]['forecast_run_at'].hour), (5, 13))

    def test_two_hour_edge_is_inclusive(self):
        self.assertIn(1, self.one([(11, 16), (13, 16)]))
        self.assertNotIn(1, self.one([(11, 17), (13, 16)]))

    def test_e_is_the_latest_run_at_least_the_gap_before_l(self):
        by = self.one([(5, 0), (11, 0), (12, 30), (13, 16)])
        self.assertEqual(by[1]['forecast_run_at'].hour, 11)
        self.assertEqual(by[0]['forecast_run_at'].hour, 13)

    def test_single_run_slot_has_no_e_and_is_reported_not_paired(self):
        built = sd_run_pair([sd_run(1, '2026-12-01', (13, 16), 3, 30, 30)])
        self.assertEqual(built['pairs'], [])
        self.assertEqual(len(built['t1_only']), 1)
        self.assertEqual(built['t0_only'], 0)

    def test_first_run_sensitivity_takes_the_first_eligible_run(self):
        mode = ld.same_day_mode(first_run=True)
        by = self.one([(5, 0), (11, 0), (13, 16)], mode)
        self.assertEqual(by[1]['forecast_run_at'].hour, 5)
        by = self.one([(11, 0), (12, 30), (13, 16)], mode)          # 12:30 is under the gap: 11:00 is the first
        self.assertEqual(by[1]['forecast_run_at'].hour, 11)

    def test_wider_gap(self):
        mode = ld.same_day_mode(4.0)
        self.assertNotIn(1, self.one([(10, 0), (13, 16)], mode))
        self.assertIn(1, self.one([(9, 0), (13, 16)], mode))

    def test_t1_runs_never_pair_and_ineligible_runs_are_ignored(self):
        rows = [sd_run(1, '2026-12-01', (13, 16), 3, 30, 30),
                sd_run(1, '2026-12-01', (0, 0), 4, 30, 30, days_ahead=1),
                sd_run(1, '2026-12-01', (5, 0), 4, 30, 30, batch_state='PENDING'),
                sd_run(1, '2026-12-01', (16, 30), 4, 30, 30)]          # after the 16:00 event
        by = ld.latest_by_lead(rows, ld.same_day_mode())[(1, '2026-12-01', 'SUNSET')]
        self.assertEqual(list(by), [0])
        self.assertEqual(by[0]['forecast_run_at'].hour, 13)

    def test_pair_roles_l_is_t0_role_e_is_t1_role(self):
        p = sd_run_pair(sd_d(0, 1, True))['pairs'][0]
        self.assertEqual((p['r1'], p['r0']), (4, 3))
        self.assertAlmostEqual(p['lead0'], 2 + 44 / 60.0)
        self.assertAlmostEqual(p['lead1'], 11.0)
        self.assertEqual(ld.classify(p)['kind'], 'D')

    def test_default_mode_pairing_unchanged(self):
        rows = run_pair(1, day(0), 4, 3, 30, 60, 30)
        by = ld.latest_by_lead(rows)[(1, day(0), 'SUNRISE')]
        self.assertEqual((by[0]['days_ahead'], by[1]['days_ahead']), (0, 1))

    def test_swing_covers_all_t0_and_t1_runs(self):
        rows = sd_d(0, 1, True) + [sd_run(_loc[0], day(0), (0, 0), 3, 95, 30, days_ahead=1)]
        self.assertEqual(sd_run_pair(rows)['pairs'][0]['swing'], 95 - 30)


class OverwriteSubsetTest(unittest.TestCase):
    def kinds(self, rows):
        d, u, _ = ld.items_of(sd_run_pair(rows)['pairs'])
        o, o2 = ld.subset_items(d, u)
        return len(d), len(u), len(o), len(o2)

    def test_o_needs_e_rated_3_or_more_and_l_stood_down(self):
        self.assertEqual(self.kinds(sd_o(0, 1, True, r_e=3)), (1, 0, 1, 0))
        self.assertEqual(self.kinds(sd_o(0, 1, True, r_e=2)), (1, 0, 0, 0))     # E rated 2: a D, not an O
        self.assertEqual(self.kinds(sd_d(0, 1, True)), (1, 0, 0, 0))           # L prompted: a D, not an O

    def test_o_prime_needs_e_stood_down_and_l_rated_3_or_more(self):
        self.assertEqual(self.kinds(sd_o2(0, 1, True, r_l=3)), (0, 1, 0, 1))
        self.assertEqual(self.kinds(sd_o2(0, 1, True, r_l=2)), (0, 1, 0, 0))   # L rated 2: a U, not an O'
        self.assertEqual(self.kinds(sd_u(0, 1, True)), (0, 1, 0, 0))           # E prompted: a U, not an O'

    def test_a_non_d_stand_down_is_not_in_o(self):
        # the cone moved under 20 points: not a D, so not an O whatever the ratings
        rows = sd_slot(0, (4, 50), (None, 60), 50)
        self.assertEqual(self.kinds(rows), (0, 0, 0, 0))

    def test_items_carry_their_subset(self):
        rows = sd_many(sd_o, 3, 3) + sd_many(sd_o2, 2, 2) + sd_many(sd_d, 2, 2)
        _, items, _ = sd_text(rows)
        self.assertEqual(Counter(i['subset'] for i in items), Counter({'O': 3, "O'": 2, '': 2}))


class SameDaySubsetStatsTest(unittest.TestCase):
    def rows(self, n_o=40, o_hits=30, n_o2=30, o2_hits=10, o_dates=None, o2_dates=None):
        return (sd_many(sd_o, n_o, o_hits, dates=o_dates) + sd_many(sd_o2, n_o2, o2_hits, dates=o2_dates))

    def test_s_o_is_a_o_minus_level_matched_u_prime(self):
        text, _, _ = sd_text(self.rows())
        self.assertIn('| a_O (printed, never gating) | 30/40 = 75.0%', text)
        self.assertIn("| S_O = a_O - u'_w, level-matched (points) | +41.7 (u'_w 33.3%)", text)
        self.assertIn('O 40 slots on 40 dates (needs 30 on 10): met', text)
        self.assertIn("O' 30 slots on 30 dates (needs 20 on 8): met", text)

    def test_s_o_is_level_matched(self):
        # O is all band 2; O' has band 2 at 10/20 and band 0 at 20/20: only band 2 counts for u'_w
        rows = (sd_many(sd_o, 30, 24, band=2) + sd_many(sd_o2, 20, 10, band=2) + sd_many(sd_o2, 20, 20, band=0))
        text, _, _ = sd_text(rows)
        self.assertIn("(u'_w 50.0%)", text)

    def test_s_o_unavailable_when_a_band_holding_o_has_no_o_prime(self):
        rows = sd_many(sd_o, 30, 24, band=2) + sd_many(sd_o2, 30, 10, band=0)
        text, _, _ = sd_text(rows)
        self.assertIn("| S_O = a_O - u'_w, level-matched (points) | - (u'_w -)", text)

    def test_o_gate_slots_and_dates(self):
        self.assertIn('O 29 slots on 29 dates (needs 30 on 10): NOT met', sd_text(self.rows(n_o=29, o_hits=20))[0])
        self.assertIn('O 40 slots on 9 dates (needs 30 on 10): NOT met', sd_text(self.rows(o_dates=9))[0])
        self.assertIn('O 40 slots on 10 dates (needs 30 on 10): met', sd_text(self.rows(o_dates=10))[0])

    def test_o_prime_gate_slots_and_dates(self):
        self.assertIn("O' 19 slots on 19 dates (needs 20 on 8): NOT met", sd_text(self.rows(n_o2=19, o2_hits=5))[0])
        self.assertIn("O' 30 slots on 7 dates (needs 20 on 8): NOT met", sd_text(self.rows(o2_dates=7))[0])
        self.assertIn("O' 30 slots on 8 dates (needs 20 on 8): met", sd_text(self.rows(o2_dates=8))[0])

    def test_a_o_alone_never_gates_and_no_verdict_of_its_own(self):
        text, _, details = sd_text(self.rows(n_o2=5, o2_hits=0))     # a_O 75% but O' fails its gate
        self.assertIn("O' 5 slots", text)
        self.assertIn('NOT met', text)
        self.assertIn('not read as a positive S_O', text)
        self.assertNotIn('S_O verdict', text)
        # the primary verdict is the D/U one, untouched by the subset
        self.assertEqual(details['summary']['verdict'][0], ld.verdict_row(
            details['summary']['n_d'], details['summary']['dates_d'], details['summary']['n_u'],
            details['summary']['dates_u'], details['summary']['a_ci'][5], details['summary']['a_drop'][5],
            details['summary']['s_ci'][5], details['summary']['s_drop'][5], details['summary']['s'] is not None)[0])

    def test_s_o_read_positive_only_through_gates_with_lower_bound_above_zero(self):
        rows = sd_many(sd_o, 60, 58) + sd_many(sd_o2, 40, 2)
        text, _, _ = sd_text(rows)
        self.assertIn('through its gates with a block lower bound above 0', text)

    def test_s_o_not_read_positive_when_its_draws_are_mostly_dropped(self):
        # Codex's fixture: O in band 2 only; O' 20 slots in band 1 plus one in band 2, so most resamples hold no O'
        # slot in band 2 and S_O has no draw. The primary verdict is LATE-RISE FLAW all the same.
        rows = (sd_many(sd_o, 40, 38, band=2) + sd_many(sd_o2, 20, 2, band=1) + sd_many(sd_o2, 1, 0, band=2)
                + sd_many(sd_u, 40, 5, band=2))
        text, _, details = sd_text(rows)
        self.assertEqual(details['summary']['verdict'][1], ld.V_FLAW)
        self.assertNotIn('through its gates with a block lower bound above 0', text)
        self.assertRegex(text, r'S_O is not read as a positive S_O \(\d+\.\d% of its 5-day draws were dropped, over 5%')

    def test_s_o_not_read_positive_when_unavailable_names_that_reason(self):
        rows = sd_many(sd_o, 30, 24, band=2) + sd_many(sd_o2, 30, 10, band=0)
        text, _, _ = sd_text(rows)
        self.assertIn('not read as a positive S_O (S_O is unavailable', text)

    def test_s_o_not_read_positive_when_a_gate_is_not_met_names_that_reason(self):
        text, _, _ = sd_text(self.rows(n_o2=5, o2_hits=0))
        self.assertIn('not read as a positive S_O (a gate is not met)', text)

    def test_s_o_not_read_positive_when_lower_bound_is_at_or_below_zero(self):
        text, _, _ = sd_text(self.rows(n_o=40, o_hits=20, n_o2=30, o2_hits=15))
        self.assertIn('not read as a positive S_O (its lower bound is at or below 0', text)


class SameDaySensitivityTest(unittest.TestCase):
    def sens(self, rows):
        built = sd_run_pair(rows)
        span = sorted({p['date'] for p in built['pairs']})
        out = ld.sensitivity_rows(built['pairs'], DRAWS, SEED, [span[0], span[-1]], ld.same_day_mode(), rows)
        return {r[0]: r for r in out}

    def test_all_plan_cases_are_present_in_order(self):
        rows = sd_many(sd_d, 40, 30) + sd_many(sd_u, 30, 10)
        labels = list(self.sens(rows))
        self.assertEqual(labels[0], 'rise threshold 30 instead of 20')
        for frag in ('decisive siding only', 'gap between earlier T+0 and served T+0 of 4 hours or more',
                     'earlier T+0 as the first eligible T+0 run', 'no stand-down at earlier T+0 or served T+0',
                     'without 2026-10-15', 'without 2026-12-16', 'cone driver only', 'far driver only'):
            self.assertTrue(any(frag in lab for lab in labels), frag)
        self.assertFalse(any('2026-11-30' in lab for lab in labels))

    def test_gap_of_four_hours_drops_the_closer_pairs(self):
        rows = sd_many(sd_d, 30, 20)
        rows += [r for k in range(5) for r in sd_d(k, 1, True, hms=((10, 0), (13, 16)))]    # gap 3 h 16
        s = self.sens(rows)
        gap = [v for k, v in s.items() if k.startswith('gap between')][0]
        self.assertEqual(gap[1], 30)
        self.assertEqual(ld.items_of(sd_run_pair(rows)['pairs'])[0].__len__(), 35)

    def test_first_run_as_e(self):
        # three T+0 runs: 05:00 rated 4 cone low, 11:00 rated 3 cone high, 13:16 rated 3 cone high.
        # Latest-E pair (11:00 -> 13:16) is "rating unchanged"; first-run pair (05:00 -> 13:16) is a D.
        rows = []
        for k in range(30):
            _loc[0] += 1
            rows += [sd_run(_loc[0], day(k), (5, 0), 4, 30, 30), sd_run(_loc[0], day(k), (11, 0), 3, 60, 30),
                     sd_run(_loc[0], day(k), (13, 16), 3, 60, 30)]
        self.assertEqual(len(ld.items_of(sd_run_pair(rows)['pairs'])[0]), 0)
        s = self.sens(rows)
        first = [v for k, v in s.items() if 'first eligible T+0 run' in k][0]
        self.assertEqual(first[1], 30)

    def test_no_stand_down_sensitivity_drops_stand_down_pairs(self):
        rows = sd_many(sd_d, 30, 20) + sd_many(sd_o, 10, 8)
        s = self.sens(rows)
        self.assertEqual(s['rise threshold 30 instead of 20'][1], 40)
        self.assertEqual([v for k, v in s.items() if k.startswith('no stand-down')][0][1], 30)

    def test_without_the_trigger_date(self):
        rows = sd_many(sd_d, 30, 20) + sd_d(45, 1, True) + sd_d(45, 1, True)       # day 45 is 2026-12-16
        self.assertEqual(day(45), '2026-12-16')
        s = self.sens(rows)
        self.assertEqual(s['without 2026-12-16'][1], 30)
        self.assertEqual(s['without 2026-10-15'][1], 32)

    def test_default_sensitivities_have_no_same_day_cases(self):
        rows = many(d_slot, 40, 30) + many(u_slot, 30, 10)
        text = run(rows)[0]
        self.assertNotIn('no stand-down at', text)
        self.assertNotIn('gap between', text)


class SelectionReportTest(unittest.TestCase):
    def test_paired_against_single_by_event_month_and_l_run_time(self):
        rows = sd_many(sd_d, 6, 4)                                                    # 6 sunset pairs, Nov
        rows += [sd_run(_loc[0] + 100 + k, day(40 + k), (13, 16), 3, 30, 30) for k in range(4)]     # 4 single, Dec
        text = sd_text(rows)[0]
        self.assertIn('Sky slots with a T+0 run: **10**, of which **6** paired and **4** with a single T+0 run', text)
        self.assertIn('| SUNSET | 6 | 4 | 60.0% |', text)
        self.assertIn('| 2026-11 | 6 | 0 | 100.0% |', text)
        self.assertIn('| 2026-12 | 0 | 4 | 0.0% |', text)
        self.assertIn('| daytime (06:00-17:59 UTC) | 6 | 4 | 60.0% |', text)

    def test_verdict_covers_sunsets_only_unless_sunrise_passes_the_gates(self):
        rows = sd_many(sd_d, 40, 30) + sd_many(sd_u, 30, 10)
        text = sd_text(rows)[0]
        self.assertIn('**Scope of the verdict: sunsets only.**', text)
        sunrise = dict(event='SUNRISE', ev_hm=(9, 0), hms=((0, 30), (5, 0)))
        rows += sd_many(sd_d, 40, 30, **sunrise) + sd_many(sd_u, 30, 10, **sunrise)
        text = sd_text(rows)[0]
        self.assertIn('**Scope of the verdict: sunrises and sunsets.**', text)
        self.assertIn('so they pass the count gates', text)

    def test_sunrise_failing_one_gate_stays_sunsets_only(self):
        sunrise = dict(event='SUNRISE', ev_hm=(9, 0), hms=((0, 30), (5, 0)))
        rows = sd_many(sd_d, 40, 30, **sunrise) + sd_many(sd_u, 19, 10, **sunrise)
        self.assertIn('sunsets only', sd_text(rows)[0])


class SunsetOnlyPopulationTest(unittest.TestCase):
    """When sunrise fails its own gates the verdict is computed from sunset pairs only (Codex, PR #2267)."""
    SUNRISE = dict(event='SUNRISE', ev_hm=(9, 0), hms=((0, 30), (5, 0)))

    def failing_rows(self):
        # Sunset D 29 and U 20 (D gate not met alone); sunrise D 29 (fails alone); combined D 58 would pass.
        return (sd_many(sd_d, 29, 20) + sd_many(sd_u, 20, 8) + sd_many(sd_d, 29, 20, **self.SUNRISE))

    def test_verdict_uses_the_sunset_population_only(self):
        text, items, details = sd_text(self.failing_rows())
        self.assertIn('**Scope of the verdict: sunsets only.**', text)
        self.assertIn('Sunrise slots are left out of the verdict', text)
        self.assertEqual(details['summary']['n_d'], 29)
        self.assertEqual(details['summary']['n_u'], 20)
        self.assertNotIn('## Verdict: LATE-RISE FLAW', text)
        self.assertIn('D 29 slots on 29 dates (needs 30 on 10): NOT met', text)
        self.assertEqual({i['pair']['event'] for i in items}, {'SUNSET'})

    def test_subsets_and_sensitivities_hold_no_sunrise_items(self):
        rows = self.failing_rows() + sd_many(sd_o, 10, 8, **self.SUNRISE) + sd_many(sd_o, 10, 8)
        text, items, details = sd_text(rows)
        o_items, o2_items = details['subsets']
        self.assertTrue(o_items)
        self.assertEqual({i['pair']['event'] for i in o_items + o2_items + items}, {'SUNSET'})
        built = sd_run_pair(rows)
        span = sorted({p['date'] for p in built['pairs']})
        sens = ld.sensitivity_rows(built['pairs'], DRAWS, SEED, [span[0], span[-1]], ld.same_day_mode(), rows,
                                   'SUNSET')
        unfiltered = ld.sensitivity_rows(built['pairs'], DRAWS, SEED, [span[0], span[-1]], ld.same_day_mode(), rows)
        by = {r[0]: r for r in sens}
        self.assertEqual(by['rise threshold 30 instead of 20'][1], 39)
        wide = [v for k, v in by.items() if k.startswith('gap between')][0]
        first = [v for k, v in by.items() if 'first eligible T+0 run' in k][0]
        self.assertEqual((wide[1], first[1]), (39, 39))
        for r in unfiltered:
            if r[0].startswith(('rise threshold', 'gap between', 'earlier T+0 as the first')):
                self.assertGreater(r[1], 39, r[0])

    def test_descriptive_sections_still_cover_all_events(self):
        text = sd_text(self.failing_rows())[0]
        self.assertIn('| SUNRISE | 29 | 0 | 100.0% |', text)
        self.assertIn('Sunrise pairs on their own: D 29 slots on 29 dates', text)

    def test_both_events_are_kept_when_sunrise_passes(self):
        rows = (sd_many(sd_d, 40, 30) + sd_many(sd_u, 30, 10)
                + sd_many(sd_d, 40, 30, **self.SUNRISE) + sd_many(sd_u, 30, 10, **self.SUNRISE))
        text, items, details = sd_text(rows)
        self.assertIn('**Scope of the verdict: sunrises and sunsets.**', text)
        self.assertEqual({i['pair']['event'] for i in items}, {'SUNRISE', 'SUNSET'})
        self.assertEqual(details['summary']['n_d'], 80)


class SixteenDecemberTest(unittest.TestCase):
    """The Copt Hill 16 Dec shape lands in D and O: E 05:00 rated 4 (cone 21), L 13:16 stood down (cone 81)."""

    def rows(self):
        return sd_many(sd_d, 30, 20) + sd_trigger_rows()

    def test_pair_is_the_05_00_and_13_16_runs_not_the_t1_runs(self):
        built = sd_run_pair(sd_trigger_rows())
        p = built['pairs'][0]
        self.assertEqual((p['t1']['forecast_run_at'].strftime('%H:%M'), p['t0']['forecast_run_at'].strftime('%H:%M')),
                         ('05:00', '13:16'))
        self.assertEqual((p['r1'], p['how1'], p['r0'], p['how0']), (4, 'prompted', 1, 'stand-down'))
        self.assertEqual(p['swing'], 81 - 21)

    def test_lands_in_d_and_o(self):
        text, items, _ = sd_text(self.rows())
        mine = [i for i in items if i['pair']['name'] == 'Copt Hill (Durham)']
        self.assertEqual(len(mine), 1)
        self.assertEqual((mine[0]['kind'], mine[0]['subset'], mine[0]['side']), ('D', 'O', 'T1'))
        self.assertEqual(mine[0]['driver'], 'cone')

    def test_trigger_printout_lists_every_t0_run_then_e_l_d_o(self):
        text = sd_text(self.rows())[0]
        self.assertIn('**Copt Hill, 2026-12-16 sunset**', text)
        self.assertIn('Copt Hill (Durham): every T+0 run for the slot:', text)
        self.assertIn('- 2026-12-16 05:00 UTC', text)
        self.assertIn('rating 4 (prompted); cone 21', text)
        self.assertIn('- 2026-12-16 13:16 UTC', text)
        self.assertIn('rating 1 (stand-down): Solar horizon low cloud 81% - sun blocked; cone 81', text)
        self.assertLess(text.index('05:00 UTC'), text.index('13:16 UTC'))
        self.assertIn('rating earlier T+0 4 (prompted), served T+0 1 (stand-down)', text)
        self.assertIn('**Qualifies as D: yes** (driver cone, ERA5 sides with E)', text)
        self.assertIn('E 05:00 UTC, L 13:16 UTC (gap 8.3 h, L 2.3 h before the event). In D: **yes**. In O: **yes**. '
                      "In O': **no**.", text)
        self.assertNotIn('16 Dec', text)

    def test_swing_split_and_run_time_splits(self):
        text = sd_text(self.rows())[0]
        self.assertIn("### By cone swing across the slot's T+0 and T+1 runs", text)
        self.assertIn('### By earlier T+0 run time', text)
        self.assertIn('### By served T+0 run time', text)
        self.assertIn('### By served T+0 lead to the event', text)
        self.assertIn('| under 3 h | 31 |', text)
        self.assertIn('| swung 40 points or more | 1 |', text)

    def test_missing_slot_and_missing_pair_are_stated(self):
        text = sd_text(sd_many(sd_d, 30, 20))[0]
        self.assertIn('No row in the export for a location whose name contains "copt hill"', text)
        one = [r for r in sd_trigger_rows() if r['days_ahead'] == 0][1:]
        text = sd_text(sd_many(sd_d, 30, 20) + one)[0]
        self.assertIn('no pair, missing E (no eligible T+0 run at least 2 h before L)', text)

    def test_csv_columns_and_cli_outputs(self):
        with tempfile.TemporaryDirectory() as td:
            src = os.path.join(td, 'f.csv')
            write_export(self.rows(), src)
            out = os.path.join(td, 'out')
            with in_dir(td), contextlib.redirect_stdout(io.StringIO()):
                rc = ld.main([src, '--out', out, '--draws', '100', '--seed', '3', '--same-day'])
            self.assertEqual(rc, 0)
            self.assertEqual(sorted(os.listdir(out)), ['sameday.md', 'sameday_slots.csv'])
            with open(os.path.join(out, 'sameday.md'), encoding='utf-8') as f:
                md = f.read()
            self.assertTrue(md.startswith('# Same-day low-cloud downgrades (same-day-downgrade-plan.md)'))
            with open(os.path.join(out, 'sameday_slots.csv'), newline='', encoding='utf-8') as g:
                recs = list(csv.DictReader(g))
            self.assertIn('rating_earlier', recs[0])
            self.assertIn('far_served', recs[0])
            self.assertNotIn('rating_t1', recs[0])
            self.assertEqual({'subset', 'gap_hours', 'cone_swing'} - set(recs[0]), set())
            copt = [r for r in recs if r['location'] == 'Copt Hill (Durham)'][0]
            self.assertEqual((copt['kind'], copt['subset'], copt['era5_sides_with'], copt['how_served']),
                             ('D', 'O', 'E', 'stand-down'))
            self.assertEqual(copt['gap_hours'], '8.3')
            self.assertEqual(copt['cone_swing'], '60')


class SameDayCliTest(unittest.TestCase):
    def test_min_gap_hours_needs_same_day_and_must_be_positive(self):
        with tempfile.TemporaryDirectory() as td:
            src = os.path.join(td, 'f.csv')
            write_export(sd_many(sd_d, 3, 1), src)
            err = io.StringIO()
            with in_dir(td), contextlib.redirect_stderr(err):
                self.assertEqual(ld.main([src, '--out', 'out', '--min-gap-hours', '4']), 2)
                self.assertEqual(ld.main([src, '--out', 'out', '--same-day', '--min-gap-hours', '0']), 2)
            self.assertIn('needs --same-day', err.getvalue())
            self.assertFalse(os.path.exists(os.path.join(td, 'out')))

    def test_min_gap_hours_is_used(self):
        rows = sd_many(sd_d, 3, 1, hms=((10, 0), (13, 16)))
        with tempfile.TemporaryDirectory() as td:
            src = os.path.join(td, 'f.csv')
            write_export(rows, src)
            with in_dir(td), contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(ld.main([src, '--out', 'o2', '--same-day', '--draws', '50']), 0)
                self.assertEqual(ld.main([src, '--out', 'o4', '--same-day', '--min-gap-hours', '4',
                                          '--draws', '50']), 0)
            with open(os.path.join(td, 'o2', 'sameday_slots.csv'), newline='', encoding='utf-8') as f:
                self.assertEqual(len(list(csv.DictReader(f))), 3)
            with open(os.path.join(td, 'o4', 'sameday_slots.csv'), newline='', encoding='utf-8') as f:
                self.assertEqual(len(list(csv.DictReader(f))), 0)

    def test_out_outside_the_working_directory_is_refused(self):
        with tempfile.TemporaryDirectory() as cwd, tempfile.TemporaryDirectory() as elsewhere:
            src = os.path.join(cwd, 'f.csv')
            write_export(sd_many(sd_d, 3, 1), src)
            with in_dir(cwd), contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(ld.main([src, '--out', os.path.join(elsewhere, 'out'), '--same-day']), 2)
            self.assertEqual(os.listdir(elsewhere), [])

    def test_era5_mismatch_stop_applies_with_same_day_labels(self):
        rows = sd_many(sd_d, 30, 20)
        rows[0]['cv_horizon_low_cloud'] = 99      # E's ERA5 row disagrees with L's by more than 5 points
        text, items, details = sd_text(rows)
        self.assertTrue(details['stopped'])
        self.assertEqual(items, [])
        self.assertIn('The served T+0 and earlier T+0 runs', text)

    def test_default_csv_header_is_unchanged(self):
        self.assertEqual(ld.csv_header(), ld.CSV_HEADER)
        self.assertEqual(ld.csv_header(ld.DEFAULT_MODE), ld.CSV_HEADER)



class T1OnlySlotTest(unittest.TestCase):
    """A slot with an eligible T+1 run and no eligible T+0 run must never abort either mode."""

    def cli(self, rows, *flags):
        with tempfile.TemporaryDirectory() as td:
            src = os.path.join(td, 'f.csv')
            write_export(rows, src)
            with in_dir(td), contextlib.redirect_stdout(io.StringIO()):
                rc = ld.main([src, '--out', 'out', '--draws', '100', '--seed', '3'] + list(flags))
            files = sorted(os.listdir(os.path.join(td, 'out')))
            md = [f for f in files if f.endswith('.md')][0]
            with open(os.path.join(td, 'out', md), encoding='utf-8') as f:
                text = f.read()
        return rc, files, text

    @staticmethod
    def verdict(text):
        return text.split('\n')[2]

    def test_same_day_t1_only_slot(self):
        base = sd_many(sd_d, 40, 30) + sd_many(sd_u, 30, 10)
        lone = [sd_run(9500, day(3), (0, 0), 4, 30, 30, days_ahead=1)]
        rc0, _, t0 = self.cli(base, '--same-day')
        rc1, files, t1 = self.cli(base + lone, '--same-day')
        self.assertEqual((rc0, rc1), (0, 0))
        self.assertEqual(files, ['sameday.md', 'sameday_slots.csv'])
        self.assertEqual(self.verdict(t0), self.verdict(t1))
        self.assertIn('Sky slots with only a T+1 run and no eligible T+0 run: **1**', t1)
        built = sd_run_pair(base + lone)
        self.assertEqual(len(built['pairs']), 70)
        self.assertEqual(built['no_t0'], 1)
        self.assertNotIn((9500, day(3), 'SUNSET'), built['by_key'])

    def test_default_mode_t1_only_slot(self):
        base = many(d_slot, 40, 30) + many(u_slot, 30, 10)
        lone = [run_pair(9500, day(3), 4, 3, 30, 60, 30)[0]]
        rc0, _, t0 = self.cli(base)
        rc1, files, t1 = self.cli(base + lone)
        self.assertEqual((rc0, rc1), (0, 0))
        self.assertEqual(files, ['latedown.md', 'latedown_slots.csv'])
        self.assertEqual(self.verdict(t0), self.verdict(t1))


if __name__ == '__main__':
    unittest.main()
