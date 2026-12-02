import csv
import io
import os
import shutil
import tempfile
import unittest
from contextlib import redirect_stdout
from dataclasses import replace
from unittest import mock

import ml_synth as sy
import ml_common as ml
import ml_size as sz
import ml_stats as st
import ml_study as ms
from ml_fake import write_export

VOTERS = sy.VOTERS
DRAWS = 300
STORM = {"2026-04": (0.35, 0.9), "2026-05": (0.35, 0.9), "2026-06": (0.35, 0.9),
         "2026-07": (0.02, 0.02), "2026-08": (0.02, 0.02), "2026-09": (0.02, 0.02)}


def decide(recs, **kw):
    return st.decide([sz.ev_of(r) for r in recs], draws=kw.pop("draws", DRAWS), **kw)


def held(dec):
    return {c[0]: c[5] for c in dec["criteria"]}


class SignalTest(unittest.TestCase):
    def test_sl2_needs_two_of_three_high(self):
        r = sy.mk_rec(1, "2026-04-02", True, True)
        self.assertTrue(sz.sl2(r))
        r.L[VOTERS[0]] = 59
        r.L[VOTERS[1]] = 60
        r.L[VOTERS[2]] = 10
        self.assertFalse(sz.sl2(r))                                   # only one at 60
        r.L[VOTERS[2]] = 60
        self.assertTrue(sz.sl2(r))                                    # exactly 60 counts

    def test_sl2_needs_all_three_voting(self):
        r = sy.mk_rec(1, "2026-04-02", True, True, voting=2)          # two voters, both high
        self.assertEqual([v for v in r.L.values() if v is not None], [80, 80])
        self.assertIsNone(sz.sl2(r))
        self.assertIsNone(sz.sl2(sy.mk_rec(2, "2026-04-02", True, True, voting=0)))
        ev = sz.ev_of(r)
        self.assertIsNone(ev.sl2)                                     # outside the decision set

    def test_sl2_plus_e_adds_ecmwf_observer_as_a_fourth_voter(self):
        r = sy.mk_rec(1, "2026-04-02", True, False, e_obs=90)         # voters 10/10/10, ECMWF high: one of four
        self.assertFalse(sz.sl2_e(r))
        r.L[VOTERS[0]] = 70
        self.assertTrue(sz.sl2_e(r))                                  # one voter + ECMWF
        self.assertFalse(sz.sl2(r))                                   # SL2 itself is unchanged
        r.e_obs = None
        self.assertIsNone(sz.sl2_e(r))

    def test_sl2_clear(self):
        r = sy.mk_rec(1, "2026-04-02", False, False)                  # 10/10/10: all clear
        self.assertTrue(sz.sl2_clear(r))
        r.L[VOTERS[0]] = 20
        r.L[VOTERS[1]] = 20
        self.assertFalse(sz.sl2_clear(r))                             # 20, 20, 10: only one below 20
        r.L[VOTERS[1]] = 19
        self.assertTrue(sz.sl2_clear(r))                              # 20, 19, 10: two below 20

    def test_fewer_than_three_voters_are_reported_separately_and_never_decide(self):
        recs = sy.gen_recs(1)
        base = decide(recs)
        extra = [sy.mk_rec(10_000 + i, "2026-05-%02d" % (1 + i % 28), True, True, voting=2) for i in range(50)]
        both = decide(recs + extra)
        self.assertEqual(base["totals"][st.SL2], both["totals"][st.SL2])
        self.assertEqual(base["points"]["precision"], both["points"]["precision"])


class CriteriaTest(unittest.TestCase):
    def test_all_pass(self):
        d = decide(sy.gen_recs(1))
        self.assertEqual(d["verdict"], "PASS", d["why"])
        self.assertEqual(held(d), {n: True for n in range(1, 8)})

    def test_criterion_1_fails(self):
        d = decide(sy.gen_recs(1, p_hi=0.6, y_hi=0.02, sl2_nonhi_only=True, p_sl2=0.3, n_dates=240))
        self.assertEqual(d["verdict"], "FAIL")
        self.assertEqual([n for n, ok in held(d).items() if not ok], [1])

    def test_criterion_2_fails(self):
        d = decide(sy.gen_recs(1, y_sl2=0.35, y_non=0.02, p_hi=0.5, n_dates=200))
        self.assertEqual(d["verdict"], "FAIL")
        self.assertFalse(held(d)[2])

    def test_criterion_3_fails(self):
        d = decide(sy.gen_recs(1, y_sl2=0.6, y_non=0.45))
        self.assertEqual(d["verdict"], "FAIL")
        self.assertFalse(held(d)[3])

    def test_criterion_4_fails(self):
        d = decide(sy.gen_recs(1, p_sl2=0.08, y_non=0.25, n_dates=200, per_date=5))
        self.assertEqual(d["verdict"], "FAIL")
        self.assertEqual([n for n, ok in held(d).items() if not ok], [4])

    def test_criterion_5_flag_rate_fails(self):
        d = decide(sy.gen_recs(1, p_sl2=0.3, y_sl2=0.9, y_non=0.02))
        self.assertEqual(d["verdict"], "FAIL")
        self.assertEqual([n for n, ok in held(d).items() if not ok], [5])
        self.assertGreater(d["points"]["flag_rate"], 0.2)

    def test_criterion_5_is_a_point_estimate_not_a_bound(self):
        d = decide(sy.gen_recs(1))
        row = [c for c in d["criteria"] if c[0] == 5][0]
        self.assertIsNone(row[3])                                     # no lower bound is reported for the flag rate

    def test_criterion_6_fails_when_the_free_baseline_catches_everything(self):
        d = decide(sy.gen_recs(1, b_catches_y=True))
        self.assertEqual(d["verdict"], "FAIL")
        self.assertEqual([n for n, ok in held(d).items() if not ok], [6])

    def test_criterion_6_uses_only_units_b_any_does_not_flag(self):
        recs = sy.gen_recs(1)
        d = decide(recs)
        self.assertTrue(held(d)[6])
        keep = [r for r in recs if not ms.b_any(r.u)]
        t = st.totals([sz.ev_of(r) for r in keep])
        self.assertAlmostEqual(d["points"]["separation_nb"], st.s_separation(t), places=9)
        self.assertGreater(d["points"]["separation_nb"], 0.5)

    def test_criterion_7_fails_when_separation_is_only_between_months(self):
        d = decide(sy.gen_recs(1, month_effect=STORM, n_dates=300))
        self.assertEqual(d["verdict"], "FAIL")
        self.assertEqual([n for n, ok in held(d).items() if not ok], [7])
        self.assertTrue(held(d)[3])                                   # pooled separation looks fine; within month it is nil

    def test_mantel_haenszel_groups_pool_adjacent_months(self):
        evs = [st.Ev("2026-04-01", 1, True, True, False, False)] * 3 + [st.Ev("2026-05-01", 1, True, True, False, False)] * 3 \
            + [st.Ev("2026-06-01", 1, True, True, False, False)] * 6 + [st.Ev("2026-07-01", 1, False, True, False, False)] * 2 \
            + [st.Ev("2026-08-01", 1, False, False, False, False)]
        self.assertEqual(st.mh_groups(evs), [["2026-04", "2026-05"], ["2026-06", "2026-07", "2026-08"]])
        self.assertEqual(st.mh_groups(evs[:3]), [["2026-04"]])        # too few anywhere: one group, never dropped

    def test_mantel_haenszel_point(self):
        g1 = [0] * st.WIDTH
        g1[st.W], g1[st.SL2], g1[st.SL2Y], g1[st.NSL2Y] = 100, 20, 10, 10      # rd = .5 - .125 = .375
        g2 = [0] * st.WIDTH
        g2[st.W], g2[st.SL2], g2[st.SL2Y], g2[st.NSL2Y] = 100, 50, 25, 10      # rd = .5 - .2 = .3
        w1, w2 = 20 * 80 / 100, 50 * 50 / 100
        expect = (w1 * .375 + w2 * .3) / (w1 + w2)
        self.assertAlmostEqual(st.s_mantel_haenszel([g1, g2]), expect, places=9)


class StratifiedBootstrapTest(unittest.TestCase):
    @staticmethod
    def evs(stratified=True):
        """15 Y-date units (weight 1, all Y) on days 1-15 and 15 clear-date units (weight 5, none Y) on days
        16-30 of one month; every unit rated >= 4 stars. The population rate is 15 / (15 + 75)."""
        out = [st.Ev("2026-05-%02d" % d, 1.0, True, None, False, True, "Y" if stratified else "")
               for d in range(1, 16)]
        out += [st.Ev("2026-05-%02d" % d, 5.0, False, None, False, True, "clear" if stratified else "")
                for d in range(16, 31)]
        return out

    def test_each_strata_date_count_and_weight_is_fixed_across_draws(self):
        draws = st.month_draws(self.evs(), 200, 7)["2026-05"]
        self.assertEqual({round(t[st.HI], 6) for t in draws}, {90.0})           # 15 x 1 + 15 x 5, every draw
        self.assertEqual({round(t[st.HIY], 6) for t in draws}, {15.0})          # the Y stratum is always 15 dates

    def test_pooled_resampling_would_let_the_balance_vary(self):
        pooled = st.month_draws(self.evs(stratified=False), 200, 7)["2026-05"]
        self.assertGreater(len({round(t[st.HI], 6) for t in pooled}), 20)

    def test_bound_differs_visibly_and_stratified_is_right(self):
        strat = st.bootstrap_lowers(self.evs(), 300, 7)["matters"]["lower"]
        pooled = st.bootstrap_lowers(self.evs(stratified=False), 300, 7)["matters"]["lower"]
        self.assertAlmostEqual(strat, 15 / 90.0, places=9)                      # the design fixes the Y:clear balance
        self.assertLess(pooled, 0.13)                                           # pooling spreads it wide

    def test_noncontiguous_dates_never_lose_a_stratum(self):
        """Codex's case: Y on 1 and 31 May, clear on 2-30 May."""
        evs = [st.Ev("2026-05-01", 1.0, True, None, False, True, "Y"),
               st.Ev("2026-05-31", 1.0, True, None, False, True, "Y")]
        evs += [st.Ev("2026-05-%02d" % d, 5.0, False, None, False, True, "clear") for d in range(2, 31)]
        draws = st.month_draws(evs, 2000, 11)["2026-05"]
        self.assertEqual(sum(1 for t in draws if t[st.HIY] == 0), 0)
        self.assertEqual({t[st.HIY] for t in draws}, {2.0})                     # always exactly 2 Y dates
        self.assertEqual({round(t[st.HI] - t[st.HIY], 6) for t in draws}, {29 * 5.0})   # and 29 clear dates
        self.assertGreater(st.bootstrap_lowers(evs, 300, 11)["matters"]["lower"], 0.0)

    def test_date_count_fixed_for_random_noncontiguous_layouts(self):
        import random
        rng = random.Random(3)
        for _ in range(10):
            days = sorted(rng.sample(range(1, 29), rng.randint(1, 12)))
            evs = [st.Ev("2026-06-%02d" % d, 2.0, True, None, False, True, "Y") for d in days]
            for t in st.month_draws(evs, 50, rng.randint(1, 99))["2026-06"]:
                self.assertEqual(t[st.HI], 2.0 * len(days))

    def test_single_date_stratum_always_draws_that_date(self):
        out = st.resample_stratum({"2026-05-09": (1.0, 2.0)}, 30, 5)
        self.assertEqual({tuple(sorted(d.items())) for d in out}, {(("2026-05", (1.0, 2.0)),)})

    def test_resample_stratum_is_deterministic_and_counts_repeats(self):
        days = (1, 4, 9, 20, 25, 30)
        dc = {"2026-05-%02d" % d: (float(d),) for d in days}
        tot = lambda draw: sum(v[0] for v in draw.values())
        a = [tot(d) for d in st.resample_stratum(dc, 100, 42)]
        self.assertEqual(a, [tot(d) for d in st.resample_stratum(dc, 100, 42)])
        self.assertNotEqual(a, [tot(d) for d in st.resample_stratum(dc, 100, 43)])
        self.assertEqual(st.resample_stratum({}, 5, 1), [])
        self.assertTrue(any(t != float(sum(days)) for t in a))                 # repeats happen

    def test_block_length_keeps_small_strata_varying(self):
        self.assertEqual([st.block_length(n) for n in (1, 2, 3, 4, 10, 11, 40)], [1, 1, 1, 2, 5, 5, 5])

    @staticmethod
    def codex_case():
        """24 dates over 6 months: 12 Y-date units, flagged, half of them Y; 12 clear-date units, not flagged."""
        out = []
        for i in range(12):
            out.append(st.Ev("2026-%02d-%02d" % (4 + i // 2, 3 + i % 2), 1.0, i % 2 == 0, True, False, False, "Y"))
            out.append(st.Ev("2026-%02d-%02d" % (4 + i // 2, 15 + i % 2), 1.0, False, False, False, False, "clear"))
        return out

    def test_codex_case_bound_sits_strictly_below_the_point_estimate(self):
        evs = self.codex_case()
        self.assertAlmostEqual(st.s_precision(st.totals(evs)), 0.5)
        low = st.bootstrap_lowers(evs, 1000, 5)["precision"]["lower"]
        self.assertLess(low, 0.45)

    def test_every_stratum_of_two_or_more_dates_varies(self):
        for n in (2, 3, 4, 7):
            evs = [st.Ev("2026-05-%02d" % (d + 1), 1.0, d == 0, True, False, False, "Y") for d in range(n)]
            totals = {t[st.SL2Y] for t in st.month_draws(evs, 300, 3)["2026-05"]}
            self.assertGreater(len(totals), 1, n)

    def test_date_count_fixed_in_every_draw_across_months(self):
        evs = self.codex_case()
        md = st.month_draws(evs, 200, 9)
        for k in range(200):
            self.assertEqual(sum(md[m][k][st.SL2] for m in md), 12.0)         # 12 flagged (Y-stratum) dates, always

    def test_month_totals_sum_to_the_pooled_total(self):
        evs = self.codex_case()
        md = st.month_draws(evs, 50, 9)
        self.assertEqual(sorted(md), ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"])
        for k in range(50):                                                    # 12 + 12 dates, one unit each, every draw
            self.assertEqual(sum(md[m][k][st.W] for m in md), 24.0)

    def test_fewer_than_ten_dates_in_a_stratum_is_inconclusive(self):
        evs = [sz.ev_of(r) for r in sy.gen_recs(1)]
        few = {e.date for e in evs}
        few = set(sorted(few)[:9])
        evs = [replace(e, stratum="B" if e.date in few else "A") for e in evs]
        d = st.decide(evs, draws=100)
        self.assertEqual(d["verdict"], "INCONCLUSIVE")
        self.assertIn("too few dates for a date-level bound", d["why"])
        self.assertEqual(d["stratum_dates"]["B"], 9)
        ok = st.decide([replace(e, stratum="B" if e.date in set(sorted({x.date for x in evs})[:10]) else "A")
                        for e in evs], draws=100)
        self.assertNotIn("too few dates", ok["why"])

    def test_strata_are_carried_from_the_fetch_list(self):
        r = sy.mk_rec(1, "2026-04-02", True, True)
        self.assertEqual(sz.ev_of(r).stratum, r.f.stratum)
        self.assertEqual(sz.ev_of(r).stratum, "Y")


class MinimumCountsTest(unittest.TestCase):
    def inconclusive(self, recs, needle):
        d = decide(recs)
        self.assertEqual(d["verdict"], "INCONCLUSIVE")
        self.assertIn(needle, d["why"])
        return d

    def test_baseline_meets_every_minimum(self):
        self.assertTrue(all(m[3] for m in decide(sy.gen_recs(1))["minimums"]))

    def test_fewer_than_30_sl2_units(self):
        recs = sy.gen_recs(1)
        sl2_ids = [r.f.eval_id for r in recs if sz.sl2(r)]
        drop = set(sl2_ids[29:])
        self.inconclusive([r for r in recs if r.f.eval_id not in drop], "units with SL2 29 < 30")

    def test_fewer_than_30_non_sl2_units(self):
        recs = [r for r in sy.gen_recs(1) if sz.sl2(r)] + sy.gen_recs(2, n_dates=5, per_date=4, p_sl2=0.0)[:20]
        self.inconclusive(recs, "units without SL2 20 < 30")

    def test_fewer_than_20_sl2_dates(self):
        recs = sy.gen_recs(1)
        dates = sorted({r.u.date for r in recs if sz.sl2(r)})[:19]
        moved = []
        for r in recs:
            if sz.sl2(r):
                u = replace(r.u, date=dates[r.f.eval_id % len(dates)])
                r = replace(r, u=u)
            moved.append(r)
        d = self.inconclusive(moved, "distinct SL2 dates 19 < 20")
        self.assertGreaterEqual(dict((m[0], m[1]) for m in d["minimums"])["units with SL2"], 30)

    def test_fewer_than_20_y_units(self):
        recs = sy.gen_recs(1, y_sl2=0.1, y_non=0.0, n_dates=100, per_date=3)
        d = decide(recs)
        self.assertEqual(d["verdict"], "INCONCLUSIVE")
        self.assertIn("Y units", d["why"])

    def test_fewer_than_15_y_units_rated_4_stars(self):
        recs = sy.gen_recs(1)
        quiet = []
        for r in recs:
            if sz.y_of(r):
                r = replace(r, u=replace(r.u, sky_rating=2, rating=2))
            quiet.append(r)
        d = self.inconclusive(quiet, "Y units with stored sky_rating >= 4 0 < 15")
        self.assertGreaterEqual(dict((m[0], m[1]) for m in d["minimums"])["Y units"], 20)

    def test_a_clear_failure_below_a_minimum_is_still_inconclusive(self):
        recs = sy.gen_recs(1, y_sl2=0.05, y_non=0.05, n_dates=60, per_date=2)
        self.assertEqual(decide(recs)["verdict"], "INCONCLUSIVE")


class AlignmentAndVerdictTest(unittest.TestCase):
    def analyse(self, recs, **kw):
        return sz.analyse(recs, DRAWS, 1, VOTERS, "ukmo_uk_deterministic_2km", ["ecmwf_ifs025"], **kw) \
            if kw else sz.analyse(recs, DRAWS, 1, VOTERS, "ukmo_uk_deterministic_2km", ["ecmwf_ifs025"])

    def test_pass_when_alignment_holds(self):
        res = self.analyse(sy.gen_recs(1))
        self.assertEqual(res["verdict"], "PASS", res["why"])
        self.assertEqual(res["alignment"]["share"], 1.0)

    def test_sample_alignment_below_70_percent_is_inconclusive_even_if_everything_else_passes(self):
        recs = sy.gen_recs(1)
        for k, r in enumerate(recs):
            if k % 3 != 0:                                              # 2/3 of units are far off
                r.uk_next = (r.u.obs_low + 40, r.u.cone_low)
        res = self.analyse(recs)
        self.assertLess(res["alignment"]["share"], 0.7)
        self.assertEqual(res["decision"]["verdict"], "PASS")           # the criteria alone would pass
        self.assertEqual(res["verdict"], "INCONCLUSIVE")
        self.assertIn("replay does not reproduce production", res["why"])

    def test_alignment_exactly_70_percent_is_not_inconclusive(self):
        recs = sy.gen_recs(1)
        for k, r in enumerate(recs):
            if k % 10 >= 7:
                r.uk_next = (r.u.obs_low + 40, r.u.cone_low)
        share = self.analyse(recs)["alignment"]["share"]
        self.assertAlmostEqual(share, 0.7, delta=0.01)

    def test_alignment_by_month_and_mae(self):
        recs = sy.gen_recs(1, n_dates=12)
        recs[0].uk_next = (recs[0].u.obs_low + 10, recs[0].u.cone_low + 30)
        al = sz.alignment(recs)
        self.assertEqual(al["n"], len(recs))
        self.assertEqual(al["within"], len(recs) - 1)
        self.assertAlmostEqual(al["mae_obs"], 10 / len(recs))
        self.assertAlmostEqual(al["mae_cone"], 30 / len(recs))
        self.assertEqual(sorted(al["by_month"]), ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"])

    def test_no_ukmo_values_is_inconclusive(self):
        recs = sy.gen_recs(1)
        for r in recs:
            r.uk_next = (None, None)
        res = self.analyse(recs)
        self.assertEqual(res["verdict"], "INCONCLUSIVE")

    def test_descriptive_outputs_never_change_the_verdict(self):
        recs = sy.gen_recs(1)
        before = self.analyse(recs)
        for r in recs:                                                  # ECMWF, lead, UKMO primary: all descriptive
            r.e_obs = 100.0 if sz.y_of(r) else 0.0
            r.uk_primary_L = 99
        fail = sy.gen_recs(1, y_sl2=0.6, y_non=0.45)
        fail_before = self.analyse(fail)
        for r in fail:
            r.e_obs = 100.0 if sz.y_of(r) else 0.0                      # a perfectly informative ECMWF
            if sz.y_of(r) and not sz.sl2(r):
                r.L[VOTERS[0]] = 70                                     # one voter high: SL2 stays off, SL2+E fires
        self.assertEqual(self.analyse(recs)["verdict"], before["verdict"])
        self.assertEqual(self.analyse(fail)["verdict"], "FAIL")
        self.assertEqual(fail_before["verdict"], "FAIL")
        self.assertEqual(self.analyse(recs)["decision"]["points"], before["decision"]["points"])
        # SL2+E is perfect here, SL2 is not: the descriptive row differs, the verdict does not
        self.assertGreater(sz.rate(fail, sz.sl2_e)["precision"], sz.rate(fail, sz.sl2)["precision"])

    def test_decision_ignores_the_descriptive_section_entirely(self):
        recs = sy.gen_recs(1)
        with mock.patch.object(sz, "descriptive", side_effect=AssertionError("descriptive must not feed the verdict")):
            res = self.analyse(recs)
        self.assertEqual(res["verdict"], "PASS")

    def test_verification_hour_exclusion(self):
        recs = sy.gen_recs(1, n_dates=12)
        recs[0] = sy.mk_rec(900, "2026-04-02", True, True, observed_gap_h=3)
        recs[1] = sy.mk_rec(901, "2026-04-03", True, True, observed_gap_h=1)     # exactly one hour: kept
        recs[2] = sy.mk_rec(902, "2026-04-04", True, True, observed_gap_h=-2)
        kept, dropped, unchecked = sz.verification_check(recs)
        self.assertEqual(sorted(r.f.eval_id for r, _ in dropped), [900, 902])
        self.assertEqual(len(kept), len(recs) - 2)
        self.assertIn("901", " ".join(str(r.f.eval_id) for r in kept))
        self.assertEqual(unchecked, 0)
        self.assertIn("h)", dropped[0][1])

    def test_missing_cv_observed_at_is_kept_and_counted(self):
        r = sy.mk_rec(1, "2026-04-02", True, True)
        r.u.cv_observed_at = None
        kept, dropped, unchecked = sz.verification_check([r])
        self.assertEqual((len(kept), dropped, unchecked), (1, [], 1))

    def test_excluded_units_do_not_reach_the_decision(self):
        recs = sy.gen_recs(1)
        bad = [sy.mk_rec(5000 + i, "2026-05-%02d" % (1 + i % 28), False, True, observed_gap_h=5) for i in range(40)]
        res = self.analyse(recs + bad)
        self.assertEqual(len(res["dropped"]), 40)
        self.assertEqual(res["decision"]["points"]["precision"], decide(recs)["points"]["precision"])

    def test_weighted_counts_never_reach_wilson(self):
        recs = sy.gen_recs(1)
        for k, r in enumerate(recs):
            r.f.weight = 1.0 + 0.37 * (k % 5)
        with mock.patch.object(st.stats, "wilson", side_effect=AssertionError("wilson takes integer counts")):
            res = self.analyse(recs)
            text = sz.render(dict(res, draws=DRAWS), VOTERS, "ukmo_uk_deterministic_2km", ["ecmwf_ifs025"], {}, {}, {},
                             len(recs))
        self.assertIn("VERDICT", text)

    def test_weights_change_the_estimates(self):
        recs = sy.gen_recs(1)
        plain = decide(recs)["points"]["precision"]
        for r in recs:
            r.f.weight = 5.0 if sz.y_of(r) else 1.0
        self.assertNotAlmostEqual(decide(recs)["points"]["precision"], plain, places=2)


class ReportTest(unittest.TestCase):
    def test_report_sections_and_reverse_error(self):
        recs = sy.gen_recs(1, n_dates=60)
        rev = sy.mk_rec(7000, "2026-05-05", False, False)               # stored overhead 80, ERA5 clear
        rev.u.obs_low = 80
        recs.append(rev)
        res = sz.analyse(recs, DRAWS, 1, VOTERS, "ukmo_uk_deterministic_2km", ["ecmwf_ifs025"])
        res["draws"] = DRAWS
        text = sz.render(res, VOTERS, "ukmo_uk_deterministic_2km", ["ecmwf_ifs025"], {}, {}, {}, len(recs))
        for needle in ("## VERDICT", "### Minimum counts", "SL2+E", "Y80", "lead < 6 h", "lead 6-12 h", "lead > 12 h",
                       "Per model", "Observer vs observer", "ERA5 mid >= 60", "stored >= 4 stars", "reverse error",
                       "SL2_clear", "19 Nov worked example", "Alignment over the sample"):
            self.assertIn(needle, text)

    def test_lead_bands_split_the_sample(self):
        recs = [sy.mk_rec(i, "2026-04-%02d" % i, True, True, lead_h=h) for i, h in ((1, 3), (2, 8), (3, 15))]
        text = "\n".join(sz.descriptive(recs, VOTERS, "ukmo_uk_deterministic_2km", ["ecmwf_ifs025"]))
        for lab in ("| lead < 6 h | 1 |", "| lead 6-12 h | 1 |", "| lead > 12 h | 1 |"):
            self.assertIn(lab, text)

    def test_era5_mid_split(self):
        recs = [sy.mk_rec(1, "2026-04-01", True, True, mid=80), sy.mk_rec(2, "2026-04-02", True, True, mid=10)]
        text = "\n".join(sz.descriptive(recs, VOTERS, "ukmo_uk_deterministic_2km", ["ecmwf_ifs025"]))
        self.assertIn("| SL2, ERA5 mid >= 60 | 1 |", text)
        self.assertIn("| SL2, ERA5 mid < 60 | 1 |", text)


class ValuesFileTest(unittest.TestCase):
    def test_make_rec_joins_values(self):
        u = ms.build_units([sy.urow(1, "7", "2026-04-02", cone=10, obs=12)])[0][0]
        f = ms.FetchRow(1, "7", "L", u.lat, u.lon, u.az, u.date, u.ttype, u.event, u.run_at, "Y", 2.0)

        def row(model, tag, obs, cones):
            r = {c: "" for c in ms.VALUES_COLUMNS}
            r.update(eval_id=1, model=model, tag=tag, obs_low=obs, cone_low_1=cones[0], cone_low_2=cones[1],
                     cone_low_3=cones[2])
            return r
        values = {(1, "icon_eu", "primary"): row("icon_eu", "primary", "50", ("10", "20", "90")),      # L = max(50, 40)
                  (1, "meteofrance_arpege_europe", "primary"): row("m", "primary", "10", ("60", "60", "62")),   # 60
                  (1, "gfs_global", "primary"): row("g", "primary", "10", ("", "", "")),                         # not voting
                  (1, "ukmo_uk_deterministic_2km", "next"): row("u", "next", "12", ("9", "10", "11")),
                  (1, "ecmwf_ifs025", "primary"): row("e", "primary", "70", ("", "", ""))}
        rec = sz.make_rec(f, u, values, VOTERS, "ukmo_uk_deterministic_2km", ["ecmwf_ifs025"])
        self.assertEqual(rec.L, {"icon_eu": 50, "meteofrance_arpege_europe": 60, "gfs_global": None})
        self.assertEqual(rec.uk_next, (12.0, 10))
        self.assertEqual(rec.e_obs, 70.0)
        self.assertIsNone(sz.sl2(rec))
        self.assertEqual(rec.w, 2.0)


class CliTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base = os.path.realpath(self.tmp.name)
        self.models = os.path.join(self.base, "m.json")
        shutil.copy(ml.DEFAULT_MODELS_PATH, self.models)
        self.out = os.path.join(self.base, "out")
        rows = [sy.urow(i, str(i), "2026-04-%02d" % (1 + i), "SUNSET", y=i % 3 == 0, lead_h=2.4167) for i in range(1, 13)]
        self.export = os.path.join(self.base, "e.csv")
        write_export(self.export, rows)
        units, _ = ms.build_units(rows)
        self.list = os.path.join(self.base, "list.csv")
        ms.write_fetch_list(self.list, [ms.Sampled(u, "Y", 1.0, 1.0) for u in units])
        self.values = os.path.join(self.base, "values.csv")
        with open(self.values, "w", newline="") as f:
            w = csv.DictWriter(f, fieldnames=ms.VALUES_COLUMNS)
            w.writeheader()
            for u in units:
                for m, tag, low in (("icon_eu", "primary", 80), ("meteofrance_arpege_europe", "primary", 80),
                                    ("gfs_global", "primary", 10), ("ukmo_uk_deterministic_2km", "next", 5),
                                    ("ukmo_uk_deterministic_2km", "primary", 5), ("ecmwf_ifs025", "primary", 40)):
                    r = {c: "" for c in ms.VALUES_COLUMNS}
                    r.update(eval_id=u.eval_id, model=m, tag=tag, run="2026-04-02T06:00", obs_low=low, obs_mid=1,
                             obs_high=1)
                    if m != "ecmwf_ifs025":
                        r.update(cone_low_1=low, cone_low_2=low, cone_low_3=low, l_value=low)
                    w.writerow(r)

    def run_main(self, argv):
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = sz.main(argv, base=self.base)
        return code, buf.getvalue()

    def args(self, **over):
        a = {"list": self.list, "values": self.values, "export": self.export, "--models": self.models,
             "--out": self.out}
        a.update(over)
        return [a["list"], a["values"], a["export"], "--models", a["--models"], "--out", a["--out"], "--draws", "50"]

    def test_end_to_end_writes_the_report_and_prints_a_verdict(self):
        code, text = self.run_main(self.args())
        self.assertEqual(code, 0)
        self.assertRegex(text, r"VERDICT (PASS|FAIL|INCONCLUSIVE):")
        self.assertIn("VERDICT INCONCLUSIVE", text)                     # twelve units cannot meet the minimums
        with open(os.path.join(self.out, "ml_report.md")) as f:
            md = f.read()
        self.assertIn("## VERDICT: INCONCLUSIVE", md)
        self.assertIn("minimum counts not met", md)

    def test_paths_are_refused(self):
        other = tempfile.TemporaryDirectory()
        self.addCleanup(other.cleanup)
        copies = {}
        for name in ("list", "values", "export"):
            copies[name] = os.path.join(other.name, name + ".csv")
            shutil.copy({"list": self.list, "values": self.values, "export": self.export}[name], copies[name])
        txt = os.path.join(self.base, "x.txt")
        shutil.copy(self.list, txt)
        cases = [("list outside", self.args(list=copies["list"])), ("values outside", self.args(values=copies["values"])),
                 ("export outside", self.args(export=copies["export"])),
                 ("list not csv", self.args(list=txt)), ("values not csv", self.args(values=txt)),
                 ("export not csv", self.args(export=txt)),
                 ("list missing", self.args(list=os.path.join(self.base, "none.csv"))),
                 ("out outside", self.args(**{"--out": other.name})),
                 ("models outside", self.args(**{"--models": os.path.join(other.name, "m.json")})),
                 ("models not json", self.args(**{"--models": txt})),
                 ("dotdot", self.args(**{"--out": self.base + "/../x"}))]
        for label, argv in cases:
            code, text = self.run_main(argv)
            self.assertEqual(code, 2, label)
            self.assertIn("REFUSING PATH", text, label)
        self.assertFalse(os.path.exists(self.out))

    def test_bad_input_exit_1(self):
        with open(self.values, "w") as f:
            f.write("a,b\n1,2\n")
        code, text = self.run_main(self.args())
        self.assertEqual(code, 1)
        self.assertIn("BAD INPUT", text)

    def test_worked_example_prints_when_present(self):
        rows = [sy.urow(1, "176853", "2026-11-19", "SUNSET", y=True)]
        units, _ = ms.build_units(rows)
        values = {(1, "icon_eu", "primary"): {"run": "2026-11-19T09:00", "l_value": "57", "obs_low": "57"}}
        lines = "\n".join(sz.worked_example(values, {1: units[0]}, {}))
        self.assertIn("icon_eu primary run 2026-11-19T09:00: L = 57", lines)
        self.assertIn("Not in the values file", "\n".join(sz.worked_example({}, {}, {})))


if __name__ == "__main__":
    unittest.main()
