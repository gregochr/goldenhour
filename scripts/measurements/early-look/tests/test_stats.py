"""Lift weighting, bootstrap and every pass-mark boundary."""
import math
import os
import random
import sys
import unittest
from datetime import date, timedelta

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

import fetch  # noqa: E402
import score  # noqa: E402


def synth(forecaster, seed=1):
    """Real-size screen samples with a strong seasonal cycle. ``forecaster(rng, truth, p_good)``."""
    rng = random.Random(seed)
    truth = {}
    for d in fetch.target_dates():
        p_good = 0.5 + 0.4 * math.cos((d.timetuple().tm_yday - 180) / 365 * 2 * math.pi * 1.4)
        p_bad = (1 - p_good) * 0.8
        x = rng.random()
        truth[d] = (0 if x < p_good else 2 if x < p_good + p_bad else 1, p_good)
    out = []
    for run in fetch.run_dates():
        for lead in fetch.LEADS:
            d = run + timedelta(days=lead)
            cls, p = truth[d]
            f = forecaster(rng, cls, p)
            out.append(score.Sample(d, lead, "screen", "sunset", f, f, f, cls, cls, f))
    return out


class Lift(unittest.TestCase):
    def test_hand_weighted_cells(self):
        def s(month, fc, a):
            return score.Sample(date(2026, month, 1), 4, "screen", "sunset", fc, fc, fc, a, a, fc)
        rows = ([s(5, 0, 0)] * 3 + [s(5, 0, 1)] + [s(5, 1, 0)] + [s(5, 1, 1)]     # 75% - 50%, weight 4
                + [s(6, 0, 1)] + [s(6, 1, 0)]                                     # 0% - 100%, weight 1
                + [s(7, 0, 0)] * 5)                                               # no other side
        m = score.analyse(rows, draws=0)["pooled"]["Promising"]
        self.assertAlmostEqual(m["lift_a"], (4 * 0.25 + 1 * -1.0) / 5)
        self.assertEqual(m["left_out_cells"], 1)
        self.assertEqual(m["shown"], 10)

    def test_no_skill_with_seasonal_cycle_has_no_lift(self):
        lifts = []
        for seed in range(20):
            def f(rng, cls, p):
                return 0 if rng.random() < p else 1
            lifts.append(score.analyse(synth(f, seed), draws=0)["pooled"]["Promising"]["lift_a"])
        self.assertLess(abs(sum(lifts) / len(lifts)), 0.02)

    def test_no_skill_would_show_lift_without_month_matching(self):
        rows = synth(lambda rng, cls, p: 0 if rng.random() < p else 1, 3)
        shown = [s.a == 0 for s in rows if s.fc == 0]
        other = [s.a == 0 for s in rows if s.fc != 0]
        self.assertGreater(sum(shown) / len(shown) - sum(other) / len(other), 0.10)

    def test_perfect_skill_passes(self):
        res = score.analyse(synth(lambda rng, cls, p: cls), draws=200)
        for _, name in score.WORDS:
            self.assertEqual(score.word_status(res["pooled"][name]), "pass", res["pooled"][name])
        out = score.event_result(res["pooled"], True)
        self.assertEqual(out["verdict"], "both pass and useful")
        self.assertIsNone(score.lead_cut(res, out["passing"]))
        self.assertTrue(score.keep_region_name(res, True))

    def test_random_does_not_pass(self):
        res = score.analyse(synth(lambda rng, cls, p: rng.randrange(3), 5), draws=300)
        for _, name in score.WORDS:
            self.assertEqual(score.word_status(res["pooled"][name]), "fail")
        self.assertFalse(score.event_result(res["pooled"], True)["builds"])

    def test_deterministic(self):
        rows = synth(lambda rng, cls, p: rng.randrange(3))
        first = score.analyse(rows, draws=20)
        second = score.analyse(rows, draws=20)
        self.assertEqual(first, second)


def metrics(**kw):
    m = dict(shown=100, coverage=0.3, n=300, base_a=0.4, lift_a=0.2, ci_a=[0.01, 0.3], lift_b=0.1,
             ci_b=[0.01, 0.2], observed_a=0.6, bad_a=0.1, lift_bad_a=-0.1)
    m.update(kw)
    return m


class Boundaries(unittest.TestCase):
    def check(self, test, key, ok, bad):
        self.assertTrue(score.tests_for(metrics(**{key: ok}))[test], (key, ok))
        self.assertFalse(score.tests_for(metrics(**{key: bad}))[test], (key, bad))

    def test_a(self):
        self.check("a", "lift_a", 0.15, 0.1499)
        self.check("a", "ci_a", [0.0001, 0.3], [0.0, 0.3])
        self.check("a", "lift_a", 0.65 - 0.50, 0.149999)

    def test_b(self):
        self.check("b", "ci_b", [0.0001, 0.3], [0.0, 0.3])

    def test_c(self):
        self.check("c", "observed_a", 0.50, 0.4999)

    def test_d(self):
        self.check("d", "bad_a", 0.25, 0.2501)
        self.check("d", "lift_bad_a", -0.0001, 0.0)

    def test_minimum_shown(self):
        self.assertEqual(score.word_status(metrics(shown=20)), "pass")
        self.assertEqual(score.word_status(metrics(shown=19)), "not enough data")

    def test_base_rate(self):
        self.assertEqual(score.word_status(metrics(base_a=0.80)), "pass")
        self.assertEqual(score.word_status(metrics(base_a=0.8001)), "cannot be judged")

    def test_useful(self):
        def words(p, g):
            return {"Promising": metrics(coverage=p), "Grim": metrics(coverage=g)}
        self.assertEqual(score.event_result(words(0.20, 0.05), True)["verdict"], "both pass and useful")
        self.assertFalse(score.event_result(words(0.20, 0.0499), True)["builds"])
        one = {"Promising": metrics(coverage=0.25), "Grim": metrics(observed_a=0.1)}
        self.assertEqual(score.event_result(one, True)["verdict"], "only Promising passes, and useful")
        one["Promising"] = metrics(coverage=0.2499)
        self.assertFalse(score.event_result(one, True)["builds"])
        self.assertEqual(score.event_result(words(0.5, 0.4), False)["verdict"], "cannot be judged")

    def test_lead_cut(self):
        res = {"+4": {"Grim": metrics()}, "+5": {"Grim": metrics(ci_b=[-0.1, 0.2])},
               "+6": {"Grim": metrics(lift_a=0.0)}}
        self.assertEqual(score.lead_cut(res, ["Grim"]), 5)
        res["+5"]["Grim"]["shown"] = 19
        self.assertEqual(score.lead_cut(res, ["Grim"]), 6)

    def test_region_name(self):
        def res(**kw):
            return {"pooled": {"Promising": metrics(**kw)}}
        self.assertTrue(score.keep_region_name(res(observed_a=0.1), True))
        self.assertFalse(score.keep_region_name(res(lift_a=0.1), True))
        self.assertFalse(score.keep_region_name(res(), False))


if __name__ == "__main__":
    unittest.main()
