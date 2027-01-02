"""The two-day scorer on made-up data only."""
import io
import json
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from datetime import date, timedelta
from unittest import mock

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), os.pardir))

import common  # noqa: E402
import cone_score as cs  # noqa: E402
import twoday_common as tc  # noqa: E402
import twoday_extract as te  # noqa: E402
import twoday_score as ts  # noqa: E402


def quiet(fn, *args, **kwargs):
    with redirect_stdout(io.StringIO()):
        return fn(*args, **kwargs)


def part(value, low, high):
    return (value, low, high)


def split(jump, fresh, model, gap=None):
    return {"jump": jump, "freshness": fresh, "model": model,
            "model_minus_freshness": gap or part(model[0] - fresh[0], model[1] - fresh[2], model[2] - fresh[1])}


ZERO = part(0, -1, 1)


class ReadingTest(unittest.TestCase):
    """The plan's table, row by row and in order."""

    def test_jump_the_other_way(self):
        # even with a large model part, a clearly negative jump is read first
        self.assertEqual("the other way round",
                         ts.reading(split(part(-6, -9, -2), part(-11, -13, -9), part(5, 4, 6))))

    def test_interval_includes_zero(self):
        self.assertEqual("no average jump", ts.reading(split(part(4, -1, 9), ZERO, part(2, -1, 5))))

    def test_under_three_points(self):
        self.assertEqual("no average jump",
                         ts.reading(split(part(2.9, 2, 4), part(0.4, -1, 2), part(2.5, 2, 3))))

    def test_parts_that_cancel_are_said(self):
        got = ts.reading(split(part(1, -1, 3), part(-6, -8, -4), part(7, 5, 9)))
        self.assertEqual("no average jump (the parts cancel)", got)

    def test_a_large_part_not_clear_of_zero_does_not_cancel(self):
        self.assertEqual("no average jump", ts.reading(split(part(1, -1, 3), part(-6, -13, 1), part(2, 1, 3))))

    def test_model_change_is_the_main_cause(self):
        self.assertEqual("the model change is the main cause",
                         ts.reading(split(part(8, 6, 10), part(2, 1, 3), part(6, 5, 7), part(4, 2, 6))))

    def test_forecast_itself_moves(self):
        self.assertEqual("the forecast itself moves; not the model",
                         ts.reading(split(part(8, 6, 10), part(6, 5, 7), part(2, 1, 3), part(-4, -6, -2))))

    def test_near_tie_is_mixed(self):
        self.assertEqual("mixed", ts.reading(split(part(8, 6, 10), part(3.9, 2, 6), part(4.1, 2, 6),
                                                   part(0.2, -2, 3))))

    def test_three_points_exactly_counts_as_a_jump(self):
        self.assertEqual("mixed", ts.reading(split(part(3, 2, 4), part(1.5, 1, 2), part(1.5, 1, 2), ZERO)))

    def test_parts_add_up(self):
        rng = np.random.default_rng(2)
        g2, g1, u1 = (rng.integers(0, 100, 300) for _ in range(3))
        dates = np.repeat([f"d{i:02d}" for i in range(30)], 10)
        got = ts.split_of(g2, g1, u1, dates)
        self.assertAlmostEqual(got["jump"][0], got["freshness"][0] + got["model"][0])
        self.assertLessEqual(got["jump"][1], got["jump"][0])


N_DAYS, PER_DAY = 40, 20


def arrays():
    n = N_DAYS * PER_DAY
    dates = np.repeat([f"d{i:02d}" for i in range(N_DAYS)], PER_DAY)
    truth = np.arange(n) % 2 == 0
    event = np.where((np.arange(n) // 8) % 2 == 0, "sunrise", "sunset")
    return n, dates, truth, event


def numbers(truth, wrong, low=30, high=70):
    """A number per unit: right about ``truth`` except where ``wrong``."""
    calls = truth ^ wrong
    return np.where(calls, high, low)


class RuleTest(unittest.TestCase):
    def setUp(self):
        self.n, self.dates, self.truth, self.event = arrays()
        self.every = np.arange(self.n)
        self.today_wrong = np.isin(self.every % 4, [0, 1])  # half blocked, half clear
        self.blend_wrong = np.isin(self.every % 8, [0, 1])

    def judge(self, blend=None, today=None, own=None, cheap=None):
        blend = numbers(self.truth, self.blend_wrong) if blend is None else blend
        today = numbers(self.truth, self.today_wrong) if today is None else today
        own = today > 60 if own is None else own
        cheap = numbers(self.truth, self.today_wrong) if cheap is None else cheap
        return ts.judge(self.truth, blend, today, own, cheap, self.event, self.dates)

    def failing(self, result):
        return [n for n, met in result["rules"].items() if not met]

    def test_a_clear_gain_meets_all_five(self):
        result = self.judge()
        self.assertEqual([], self.failing(result))
        self.assertEqual("PASS", ts.outcome(result, (1, 2, 3, 4, 5), (40, 55, 600), 30))

    def test_rule_1_alone(self):
        # a gain of only 5%: every other rule holds
        wrong = self.today_wrong.copy()
        wrong[self.every[self.today_wrong][::20]] = False
        worse = numbers(self.truth, self.today_wrong | (self.every % 8 == 2))  # a poorer own line and cheap fix
        result = self.judge(blend=numbers(self.truth, wrong), own=worse > 60, cheap=worse)
        self.assertEqual([1], self.failing(result))

    def test_rule_2_alone(self):
        result = self.judge(own=self.truth ^ (self.every % 16 == 0))
        self.assertEqual([2], self.failing(result))

    def test_rule_3_alone(self):
        result = self.judge(cheap=numbers(self.truth, self.every % 16 == 0))
        self.assertEqual([3], self.failing(result))

    def test_rule_4_alone(self):
        # much better at sunrise, a little worse at sunset
        sunset = self.event == "sunset"
        wrong = np.where(sunset, self.today_wrong | (self.every % 40 == 3), False)
        result = self.judge(blend=numbers(self.truth, wrong))
        self.assertEqual([4], self.failing(result))
        self.assertTrue(result["harms_60"]["sunset"]["harmed"])

    def test_rule_5_alone_and_the_owner_line(self):
        # the same calls at 60, but clear slots pushed over 80
        blend = numbers(self.truth, self.blend_wrong)
        blend = np.where((blend > 60) & ~self.truth, 90, blend)
        result = self.judge(blend=blend)
        self.assertEqual([5], self.failing(result))
        self.assertTrue(result["harms_80"]["missed chances (stood down, clear)"]["harmed"])
        self.assertTrue(result["owner_decides"])
        self.assertAlmostEqual(12.5, result["share_change_80"])

    def test_the_cheap_fix_is_judged_on_1_4_and_5(self):
        result = self.judge(cheap=numbers(self.truth, self.blend_wrong), own=self.truth.copy())
        self.assertEqual("PASS", ts.outcome(result, ts.RULES_CHEAP, (40, 55, 600), 30))
        self.assertEqual("WEAK", ts.outcome(result, (1, 2, 3, 4, 5), (40, 55, 600), 30))

    def test_weak_inconclusive_and_not_passed(self):
        good = self.judge()
        for counts in ((29, 55, 600), (40, 49, 600), (40, 55, 499)):
            self.assertEqual("INCONCLUSIVE", ts.outcome(good, (1,), counts, 30))
        self.assertEqual("PASS", ts.outcome(good, (1,), (24, 50, 500), 24))
        same = self.judge(blend=numbers(self.truth, self.today_wrong))
        self.assertEqual("NOT PASSED", ts.outcome(same, (1, 2, 3, 4, 5), (40, 55, 600), 30))

    def test_next_step(self):
        def lead2(blend, cheap):
            return {"blend": {"outcome": blend}, "cheap": {"outcome": cheap}}
        self.assertIn("blend passes", ts.next_step(lead2("PASS", "PASS"), None))
        self.assertIn("only the cheap fix", ts.next_step(lead2("WEAK", "PASS"), None))
        self.assertIn("two-day stars", ts.next_step(lead2("WEAK", "INCONCLUSIVE"), {"model_change_main": True}))
        self.assertIn("closed", ts.next_step(lead2("NOT PASSED", "WEAK"), {"model_change_main": False}))


class TableTest(unittest.TestCase):
    def test_tables_never_decrease(self):
        rng = np.random.default_rng(5)
        for _ in range(3):
            table = cs.fit_table(rng.integers(0, 101, 400), rng.integers(0, 101, 400))
            self.assertEqual(101, len(table))
            self.assertTrue(all(a <= b for a, b in zip(table, table[1:])))


# ---------------------------------------------------------------- end to end, on a made-up world

STATIONS = [f"S{i:02d}" for i in range(55)]


def make_window(folder, first, last, seed=1, leak_2km=False):
    """forecasts, observations, viewpoints and runs for a made-up world in which the blend is the better guide."""
    rng = np.random.default_rng(seed)
    window = tc.Window(first, last, folder, os.path.join(folder, "cache"))
    rows, obs, views = [], [], []
    day = first
    while day <= last:
        for station in STATIONS:
            for event in ("sunrise", "sunset"):
                hour = f"{day.isoformat()}T{'06' if event == 'sunrise' else '17'}:00:00Z"
                truth = int(rng.random() < 0.45)
                base = 92 if truth else 20
                nofog = str(truth)
                obs.append([station, day.isoformat(), event, hour, "ok", hour, 0, truth, nofog, 0])
                views.append([station, day.isoformat(), event, hour])
                for lead, variant, models in te.variants():
                    row = [station, day.isoformat(), event, lead, variant,
                           common.iso(tc.look_time(day, lead, tc.MAIN if variant == tc.SAME else variant)), hour]
                    for model in tc.MODELS:
                        if model not in models or (model == "ukmo" and lead > 1 and not leak_2km):
                            row += ["", "", "", ""]
                            continue
                        noise = 45 if model == "glob" else 25
                        value = np.clip(base + rng.normal(0, noise) + rng.normal(0, 5, 3), 0, 100)
                        row += [f"{day.isoformat()}T00:00:00Z"] + [te.number(v) for v in value]
                    row += [te.number(float(base))] * 3 if (lead, variant) == (1, tc.MAIN) else [""] * 3
                    rows.append(row)
        day += timedelta(days=1)
    common.write_csv_gz(window.file("forecasts.csv.gz"), te.header(), rows)
    common.write_csv_gz(window.file("observations.csv.gz"), ["station", "date", "event", "event_hour", "status",
                        "report_time", "offset_min", "low", "low_no_fog", "fog"], obs)
    common.write_csv_gz(window.file("viewpoints.csv.gz"), ["station", "date", "event", "event_hour"], views)
    common.write_csv_gz(window.file("runs.csv.gz"), ["model", "run", "available", "first_time", "last_time"],
                        [["ukmo", "x", "2026-10-01T00:00:00Z", "2026-10-01T00:00:00Z", "2026-10-03T06:00:00Z"]])
    return window


class EndToEndTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        path = os.path.join(cls.tmp.name, "stations.csv")
        with open(path, "w") as fh:
            fh.write("id,name,lat,lon,elevation,hours,included\n")
            fh.writelines(f"{s},n,{50 + i / 6},-2,10,2000,1\n" for i, s in enumerate(STATIONS))
        cls.patch = mock.patch.object(ts, "STATIONS", path)
        cls.patch.start()
        folder = os.path.join(cls.tmp.name, "autumn")
        os.makedirs(folder)
        cls.window = make_window(folder, date(2026, 10, 6), date(2026, 12, 20))
        cls.choice = quiet(ts.tune, cls.window)
        try:
            ts.run_test(cls.window)
        except SystemExit as err:
            cls.refusal = str(err)
        quiet(ts.cause, cls.window)
        cls.lead2 = quiet(ts.run_test, cls.window)

    @classmethod
    def tearDownClass(cls):
        cls.patch.stop()
        cls.tmp.cleanup()

    def test_test_waits_for_cause(self):
        self.assertIn("run cause", self.refusal)

    def test_dropped_units_are_printed(self):
        for name in ("cause.md", "result.md"):
            with open(self.window.file(name)) as fh:
                self.assertIn("Dropped units", fh.read())

    def test_january_passes_only_a_fix_that_passed_in_autumn(self):
        folder = os.path.join(self.tmp.name, "blend-only")
        os.makedirs(folder)
        frozen = tc.Window(self.window.first, self.window.last, folder, folder)
        with open(self.window.file("choice.json")) as fh:
            ts.write_json(frozen.file("choice.json"), json.load(fh))
        ts.write_json(frozen.file("result.json"), {"blend": "PASS", "cheap": "WEAK",
                                                   "choice_sha256": ts.bs.sha(frozen.file("choice.json"))})
        window = self.january("jan-blend-only", date(2027, 1, 28))
        real = ts.outcome

        def every_fix_meets(result, needed, counts, min_days):
            return "PASS" if min_days == ts.MIN_JANUARY_DAYS else real(result, needed, counts, min_days)
        with mock.patch.object(ts, "outcome", every_fix_meets):
            lead2 = quiet(ts.run_january, window, frozen)
        self.assertEqual("PASS", lead2["blend"]["outcome"])
        self.assertEqual(ts.NO_VERDICT, lead2["cheap"]["outcome"])

    def test_tune_keeps_to_tuning_days(self):
        self.assertEqual(37, self.choice["leads"]["2"]["tuning_days"])  # 9 October to 14 November
        self.assertEqual(36, self.choice["leads"]["3"]["tuning_days"])  # from 10 October

    def test_the_better_blend_passes_and_is_scored_once(self):
        self.assertEqual("PASS", self.lead2["blend"]["outcome"])
        with open(self.window.file("result.md")) as fh:
            text = fh.read()
        for piece in ("the verdict", "shown only", "Does a promise hold?", "Without fog", "02:50",
                      "Each model alone", "By region"):
            self.assertIn(piece, text)
        with self.assertRaises(SystemExit):
            ts.run_test(self.window)
        with self.assertRaises(SystemExit):
            ts.tune(self.window)

    def test_changed_inputs_are_refused(self):
        folder = os.path.join(self.tmp.name, "changed")
        os.makedirs(folder)
        window = make_window(folder, date(2026, 10, 6), date(2026, 11, 30))
        quiet(ts.tune, window)
        rows = common.read_csv_gz(window.file("observations.csv.gz"))
        rows[0]["low"] = "1" if rows[0]["low"] == "0" else "0"
        common.write_csv_gz(window.file("observations.csv.gz"), list(rows[0]), [list(r.values()) for r in rows])
        with self.assertRaisesRegex(SystemExit, "observations"):
            ts.run_test(window)

    def test_stats_hold_counts_only(self):
        out = quiet(ts.stats, self.window)
        self.assertEqual({"units", "missing"}, set(out))
        self.assertEqual(55, out["units"]["lead 2 test"]["airports"])

    def test_cause_is_answered_once(self):
        folder = os.path.join(self.tmp.name, "cause")
        os.makedirs(folder)
        window = make_window(folder, date(2026, 10, 6), date(2026, 11, 30), seed=4)
        result = quiet(ts.cause, window)
        self.assertEqual(2, len(result))
        with open(window.file("cause.md")) as fh:
            text = fh.read()
        for piece in ("same start time", "thinned", "three-hourly step", "02:50", "Share over 80"):
            self.assertIn(piece, text)
        with self.assertRaises(SystemExit):
            ts.cause(window)

    def test_a_2km_run_two_days_ahead_stops_everything(self):
        folder = os.path.join(self.tmp.name, "leak")
        os.makedirs(folder)
        window = make_window(folder, date(2026, 10, 6), date(2026, 10, 12), leak_2km=True)
        with self.assertRaisesRegex(AssertionError, "2 km run"):
            ts.tune(window)

    def test_the_run_list_is_checked_too(self):
        folder = os.path.join(self.tmp.name, "list")
        os.makedirs(folder)
        window = make_window(folder, date(2026, 10, 6), date(2026, 10, 12))
        common.write_csv_gz(window.file("runs.csv.gz"), ["model", "run", "available", "first_time", "last_time"],
                            [["ukmo", "x", "2026-10-01T00:00:00Z", "2026-10-01T00:00:00Z", "2026-10-30T00:00:00Z"]])
        with self.assertRaisesRegex(AssertionError, "covers"):
            ts.tune(window)

    def january(self, name, last, seed=7):
        folder = os.path.join(self.tmp.name, name)
        os.makedirs(folder)
        return make_window(folder, date(2027, 1, 1), last, seed)

    def test_january_uses_the_frozen_tables_and_fits_nothing(self):
        window = self.january("jan", date(2027, 1, 28))
        with open(self.window.file("choice.json"), "rb") as fh:
            before = fh.read()
        with mock.patch.object(ts.cs, "fit_table", side_effect=AssertionError("refit")), \
                mock.patch.object(ts.bs, "fit_line", side_effect=AssertionError("refit")):
            lead2 = quiet(ts.run_january, window, self.window)
        self.assertEqual("PASS", lead2["blend"]["outcome"])
        self.assertEqual(28, lead2["days"])  # minimum 24, not the autumn 30
        with open(self.window.file("choice.json"), "rb") as fh:
            self.assertEqual(before, fh.read())
        with self.assertRaises(SystemExit):
            ts.run_january(window, self.window)

    def test_january_short_asks_for_the_extension_once(self):
        window = self.january("short", date(2027, 1, 20))
        with self.assertRaisesRegex(SystemExit, "short of the January minimums|extend"):
            ts.run_january(window, self.window)
        self.assertFalse(os.path.exists(window.file("result.md")))

    def test_extended_january_stops_at_28_when_that_is_enough(self):
        window = self.january("extended", date(2027, 2, 11))
        data = ts.forecasts(window)
        self.assertEqual(tc.JANUARY_LAST, ts.january_last(window, data, ts.observed(window)))

    def test_january_needs_a_pass_and_an_unchanged_choice(self):
        window = self.january("nopass", date(2027, 1, 28))
        other = os.path.join(self.tmp.name, "frozen")
        os.makedirs(other)
        frozen = tc.Window(date(2026, 10, 6), date(2026, 12, 20), other, other)
        with self.assertRaisesRegex(SystemExit, "no autumn result"):
            ts.run_january(window, frozen)
        ts.write_json(frozen.file("result.json"), {"blend": "WEAK", "cheap": "NOT PASSED", "choice_sha256": "x"})
        with self.assertRaisesRegex(SystemExit, "neither fix passed"):
            ts.run_january(window, frozen)
        ts.write_json(frozen.file("result.json"), {"blend": "PASS", "cheap": "PASS", "choice_sha256": "x"})
        ts.write_json(frozen.file("choice.json"), {})
        with self.assertRaisesRegex(SystemExit, "frozen"):
            ts.run_january(window, frozen)


if __name__ == "__main__":
    unittest.main()
