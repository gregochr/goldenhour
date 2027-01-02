import os
import sys
import tempfile
import unittest
from datetime import timedelta

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), os.pardir))

import blend_score as bs  # noqa: E402
import common  # noqa: E402

N_DAYS, PER_DAY = 40, 60


def arrays():
    observed = np.tile(np.arange(PER_DAY) % 2 == 0, N_DAYS)
    day = np.repeat(np.arange(N_DAYS), PER_DAY)
    event = np.tile(np.repeat(["sunrise", "sunset"], PER_DAY // 2), N_DAYS)
    look = np.tile(np.array(["afternoon", "overnight", "evening"]), N_DAYS * PER_DAY // 3)
    return observed, day, event, look


def flip(observed, where):
    out = observed.copy()
    out[where] = ~out[where]
    return out


def every(n, offset=0):
    return (np.arange(N_DAYS * PER_DAY) % n) == offset


def run_rules(cand, a, ours, b):
    observed, day, event, look = arrays()
    return bs.rules(observed, cand(observed), a(observed), ours(observed), b(observed), event, look,
                    day, N_DAYS)


class LineTest(unittest.TestCase):
    def test_call_rate_matches_the_observed_rate(self):
        values = np.array([0.0, 10, 20, 30])
        line = bs.fit_line(values, np.array([True, True, False, False]))
        self.assertEqual(int(np.sum(values >= line)), 2)
        self.assertEqual(line, 20)

    def test_a_tie_takes_the_higher_line(self):
        # Observed 2 of 4: line 5 calls 3 and line 9 calls 1, equally close.
        values = np.array([0.0, 5, 5, 9])
        line = bs.fit_line(values, np.array([True, True, False, False]))
        self.assertEqual(line, 9)

    def test_nothing_observed_calls_nothing(self):
        values = np.array([0.0, 100])
        self.assertEqual(int(np.sum(values >= bs.fit_line(values, np.array([False, False])))), 0)


class BlendTest(unittest.TestCase):
    def test_weights(self):
        values = {m: np.array([v]) for m, v in zip(bs.MODELS, [80.0, 40, 20, 100, 0])}
        got = bs.blends(values)
        self.assertEqual(got["mean_all"][0], 48)
        self.assertEqual(got["mean_no_gfs"][0], 35)
        self.assertEqual(got["ukmo_half"][0], 40 + 160 / 8)


class BootstrapTest(unittest.TestCase):
    def test_blocks_of_whole_days_fixed_seed(self):
        w = bs.day_weights(43, draws=50)
        self.assertTrue(np.all(w.sum(axis=1) == 43))
        self.assertTrue(np.array_equal(w, bs.day_weights(43, draws=50)))


class RulesTest(unittest.TestCase):
    wrong4 = staticmethod(lambda o: flip(o, every(4)))
    wrong5 = staticmethod(lambda o: flip(o, every(5)))
    wrong10 = staticmethod(lambda o: flip(o, every(10)))

    def test_all_four_pass(self):
        result = run_rules(self.wrong10, self.wrong4, self.wrong4, self.wrong5)
        self.assertEqual(result["rules"], {1: True, 2: True, 3: True, 4: True})

    def test_rule_1_fails_on_a_small_gain_or_when_ours_at_60_is_better(self):
        wrong45 = lambda o: flip(o, every(100) | every(100, 50) | every(5, 1))
        self.assertFalse(run_rules(wrong45, self.wrong4, self.wrong4, self.wrong4)["rules"][1])
        self.assertFalse(run_rules(self.wrong5, self.wrong4, self.wrong10, self.wrong4)["rules"][1])

    def test_rule_2_fails_when_the_gain_rests_on_a_few_days(self):
        observed, day, _, _ = arrays()
        lucky = day < 4
        base = lambda o: flip(o, lucky | every(10))
        cand = lambda o: flip(o, every(10) | (~lucky & every(150, 1)))
        result = run_rules(cand, base, base, self.wrong4)
        self.assertTrue(result["rules"][1])
        self.assertFalse(result["rules"][2])

    def test_rule_3_fails_when_the_smoothed_point_does_as_well(self):
        result = run_rules(self.wrong10, self.wrong4, self.wrong4, self.wrong10)
        self.assertEqual((result["rules"][1], result["rules"][2], result["rules"][3]), (True, True, False))

    def test_rule_4_fails_on_harm_to_one_kind_of_error(self):
        observed, *_ = arrays()
        base = lambda o: flip(o, o & every(4))  # misses only
        cand = lambda o: flip(o, ~o & every(20, 1))  # false alarms only
        result = run_rules(cand, base, base, self.wrong4)
        self.assertTrue(result["harms"]["low cloud that never came"]["harmed"])
        self.assertFalse(result["harms"]["missed low cloud"]["harmed"])
        self.assertFalse(result["rules"][4])

    def test_outcomes(self):
        passed = {"rules": {1: True, 2: True, 3: True, 4: True}, "vs_a": {"reduction": 0.3, "lower": 0.2}}
        weak = {"rules": {1: False, 2: True, 3: True, 4: True}, "vs_a": {"reduction": 0.1, "lower": 0.05}}
        none = {"rules": {1: False, 2: False, 3: False, 4: True}, "vs_a": {"reduction": 0.0, "lower": -0.1}}
        self.assertEqual(bs.outcome(passed, 30, 50, 500), "pass")
        self.assertEqual(bs.outcome(weak, 30, 50, 500), "weak")
        self.assertEqual(bs.outcome(none, 30, 50, 500), "not passed")
        for counts in ((29, 50, 500), (30, 49, 500), (30, 50, 499)):
            self.assertEqual(bs.outcome(passed, *counts), "inconclusive")


def synthetic(folder, kind, test_days=40, n_stations=52):
    """Write the three input files. ``kind``: real, none, smoothing or weak."""
    rng = np.random.default_rng(7)
    stations = [f"S{i:02d}" for i in range(n_stations)]
    with open(os.path.join(folder, "stations.csv"), "w") as fh:
        fh.write("id,name,lat,lon,elevation,hours,included\n")
        for i, s in enumerate(stations):
            fh.write(f"{s},n,{50 + i % 8},{-(i % 5)},0,2000,1\n")
    obs, fc = [], []
    first = common.LAST_TUNING_DAY - timedelta(days=14)
    for d in range(15 + test_days):
        day = (first + timedelta(days=d)).isoformat()
        for s in stations:
            for event, looks in (("sunrise", ("overnight",)), ("sunset", ("afternoon", "evening"))):
                low = int(rng.random() < 0.5)
                obs.append([s, day, event, "", "ok", "", "", low, low, 0, ""])
                for look in looks:
                    signal = 100 * low
                    shared = rng.normal(0, 35)
                    own = {m: signal + rng.normal(0, 60) for m in bs.MODELS}
                    if kind == "none":
                        values = {m: own["ukmo"] for m in bs.MODELS}
                        smooth = own["ukmo"]
                    elif kind == "real":
                        values, smooth = own, own["ukmo"]
                    elif kind == "weak":
                        common_part = signal + rng.normal(0, 55)
                        values = {m: common_part + rng.normal(0, 30) for m in bs.MODELS}
                        smooth = values["ukmo"]
                    else:  # smoothing: the point is the area value plus local noise
                        smooth = signal + shared
                        values = {m: smooth for m in bs.MODELS}
                        values["ukmo"] = smooth + rng.normal(0, 50)
                    row = [s, day, event, look, "", "", ""]
                    for m in bs.MODELS:
                        row += [f"{values[m]:.2f}", "", "3"]
                        if m == "ukmo":
                            row += [f"{smooth:.2f}", "om"]
                    fc.append(row)
    header = ["station", "date", "event", "look", "event_time", "event_hour", "look_time"]
    for m in bs.MODELS:
        header += [m, f"{m}_run", f"{m}_lead_h"] + (["ukmo10", "ukmo_source"] if m == "ukmo" else [])
    common.write_csv_gz(os.path.join(folder, "forecasts.csv.gz"), header, fc)
    common.write_csv_gz(os.path.join(folder, "observations.csv.gz"),
                        ["station", "date", "event", "event_hour", "status", "report_time", "offset_min",
                         "low", "low_no_fog", "fog", "flags"], obs)


class EndToEndTest(unittest.TestCase):
    def score(self, kind, **kwargs):
        with tempfile.TemporaryDirectory() as folder:
            synthetic(folder, kind, **kwargs)
            bs.tune(folder, folder)
            return bs.run_test(folder, folder)

    def test_a_real_gain_passes(self):
        self.assertEqual(self.score("real"), "pass")

    def test_no_gain_does_not_pass(self):
        self.assertEqual(self.score("none"), "not passed")

    def test_a_small_gain_is_weak(self):
        self.assertEqual(self.score("weak"), "weak")

    def test_too_few_days_is_inconclusive(self):
        self.assertEqual(self.score("real", test_days=20), "inconclusive")

    def test_a_smoothing_only_gain_fails_rule_3(self):
        with tempfile.TemporaryDirectory() as folder:
            synthetic(folder, "smoothing")
            choice = bs.tune(folder, folder)
            units = bs.load(folder, "test")
            result = bs.score(units, choice, "low", choice["lines"])
            self.assertTrue(result["rules"][1])
            self.assertTrue(result["rules"][2])
            self.assertFalse(result["rules"][3])
            self.assertNotEqual(result["outcome"], "pass")

    def test_tune_reads_tuning_days_only_and_test_runs_once(self):
        with tempfile.TemporaryDirectory() as folder:
            synthetic(folder, "real")
            with self.assertRaises(SystemExit):
                bs.run_test(folder, folder)  # no choice.json yet
            self.assertEqual(bs.tune(folder, folder)["tuning_days"], 15)
            bs.run_test(folder, folder)
            with self.assertRaises(SystemExit):
                bs.run_test(folder, folder)
            with self.assertRaises(SystemExit):
                bs.tune(folder, folder)


if __name__ == "__main__":
    unittest.main()
