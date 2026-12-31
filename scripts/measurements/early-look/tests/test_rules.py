"""Thresholds, event hour, alignment, missing values, region and screen rules."""
import os
import sys
import unittest
from datetime import date, datetime, timedelta
from decimal import Decimal

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

import fetch  # noqa: E402
import score  # noqa: E402

G, M, S = score.GO, score.MARGINAL, score.STANDDOWN


def judge(**kw):
    """A plain GO sky, then overridden."""
    a = dict(low=30, mid=30, high=30, precip=Decimal("0.00"), visibility=20000, humidity=70,
             trend=[30, 30, 30], sun_low=10, sun_mid=30, sun_high=30)
    a.update(kw)
    return score.judge(**a)


class Thresholds(unittest.TestCase):
    def check(self, key, at, expect_at, beyond, expect_beyond, **extra):
        self.assertEqual(judge(**dict({key: at}, **extra)), expect_at, (key, at))
        self.assertEqual(judge(**dict({key: beyond}, **extra)), expect_beyond, (key, beyond))

    def test_base_go(self):
        self.assertEqual(judge(), G)

    def test_low_cloud(self):
        flat = dict(trend=[])
        self.check("low", 50, G, 51, M, **flat)
        self.check("low", 80, M, 81, S, **flat)

    def test_precip(self):
        self.check("precip", Decimal("0.50"), G, Decimal("0.51"), M)
        self.check("precip", Decimal("2.00"), M, Decimal("2.01"), S)

    def test_precip_scaling(self):
        self.assertEqual(score.scaled_precip(0.505), Decimal("0.51"))
        self.assertEqual(score.scaled_precip(0.504), Decimal("0.50"))

    def test_visibility(self):
        self.check("visibility", 10000, G, 9999, M)
        self.check("visibility", 5000, M, 4999, S)

    def test_humidity(self):
        self.check("humidity", 90, G, 91, M)

    def test_mid_cloud(self):
        self.check("mid", 59, G, 60, M)
        self.check("mid", 79, M, 80, S)

    def test_building_trend(self):
        self.assertEqual(judge(low=39, trend=[10, 10, 39]), G)
        self.assertEqual(judge(low=40, trend=[10, 10, 40]), M)
        self.assertEqual(judge(low=40, trend=[40, 40, 40]), G)
        self.assertEqual(judge(low=20, trend=[21, 45, 20]), G)
        self.assertEqual(judge(low=40, trend=[40]), G)

    def test_clear_sky_and_canvas(self):
        clear = dict(low=14, mid=14, high=14, trend=[], sun_mid=0, sun_high=0)
        self.assertEqual(judge(**clear), M)
        for layer in ("low", "mid", "high"):
            self.assertEqual(judge(**dict(clear, **{layer: 15})), G)
        self.assertEqual(judge(**dict(clear, sun_high=39)), M)
        self.assertEqual(judge(**dict(clear, sun_high=40)), G)
        self.assertEqual(judge(**dict(clear, sun_mid=40, sun_low=14)), G)
        self.assertEqual(judge(**dict(clear, sun_mid=40, sun_low=15)), M)
        self.assertEqual(judge(**dict(clear, sun_mid=None, sun_high=90)), M)

    def test_horizon(self):
        self.check("sun_low", 39, G, 40, M)
        self.check("sun_low", 69, M, 70, S)


def hours(day, *hs):
    return [datetime(day.year, day.month, day.day, h) for h in hs]


class BestIndex(unittest.TestCase):
    def test_sunset_takes_at_or_before(self):
        times = hours(date(2026, 6, 1), 19, 20, 21)
        self.assertEqual(score.find_best_index(times, datetime(2026, 6, 1, 20, 59), "sunset"), 1)
        self.assertEqual(score.find_best_index(times, datetime(2026, 6, 1, 21, 0), "sunset"), 2)

    def test_sunrise_takes_at_or_after(self):
        times = hours(date(2026, 6, 1), 3, 4, 5)
        self.assertEqual(score.find_best_index(times, datetime(2026, 6, 1, 3, 1), "sunrise"), 1)
        self.assertEqual(score.find_best_index(times, datetime(2026, 6, 1, 4, 0), "sunrise"), 1)

    def test_fallback_nearest(self):
        times = hours(date(2026, 6, 1), 5, 6)
        self.assertEqual(score.find_best_index(times, datetime(2026, 6, 1, 4, 0), "sunset"), 0)
        self.assertEqual(score.find_best_index(times, datetime(2026, 6, 1, 9, 0), "sunrise"), 1)

    def test_event_hour(self):
        t = datetime(2026, 6, 1, 20, 40)
        self.assertEqual(score.event_hour(t, "sunset").hour, 20)
        self.assertEqual(score.event_hour(t, "sunrise").hour, 21)


def series(start, n, **over):
    base = dict(cloud_cover_low=30, cloud_cover_mid=30, cloud_cover_high=30, precipitation=0.0,
                visibility=20000.0, relative_humidity_2m=70)
    base.update(over)
    out = {k: [v] * n for k, v in base.items()}
    out["time"] = [score.stamp(start + timedelta(hours=i)) for i in range(n)]
    return score.Series(out)


class Alignment(unittest.TestCase):
    def test_plus_four_of_a_00_utc_run_reads_the_right_timestamp(self):
        run = date(2026, 6, 1)
        point = series(datetime(2026, 6, 1), 7 * 24)
        sunward = series(datetime(2026, 6, 1), 7 * 24)
        day = run + timedelta(days=4)
        p = fetch.REGIONS["The Lake District"][0]
        when = score.event_hour(fetch.event_time(p[0], p[1], day, "sunset"), "sunset")
        self.assertEqual(when.date(), date(2026, 6, 5))
        i = point.index[score.stamp(when)]
        self.assertEqual(i, 4 * 24 + when.hour)
        sunward.hourly["cloud_cover_low"][i] = 90
        self.assertEqual(score.point_verdict(point, sunward, when), S)
        self.assertEqual(score.point_verdict(point, sunward, when - timedelta(days=1)), G)

    def test_run_dates(self):
        runs = fetch.run_dates()
        self.assertEqual(runs[0], date(2026, 4, 2))
        self.assertEqual(runs[-1], date(2026, 12, 18))
        self.assertEqual(len(runs), 131)
        self.assertEqual({(b - a).days for a, b in zip(runs, runs[1:])}, {2})
        self.assertEqual(fetch.target_dates()[0], date(2026, 4, 6))
        self.assertEqual(fetch.target_dates()[-1], date(2026, 12, 24))

    def test_build_samples_uses_target_day(self):
        start, end = date(2026, 6, 1), date(2026, 6, 7)
        coords = {tuple(c) for r in fetch.plan_requests(start, end) for c in r["coords"]}
        early = {c: series(datetime(2026, 6, 1), 7 * 24) for c in coords}
        outcome = {c: series(datetime(2026, 6, 1), 7 * 24) for c in coords}
        for s in early.values():  # overcast only on 5 June, the run's +4
            for i in range(4 * 24, 5 * 24):
                s.hourly["cloud_cover_low"][i] = 100
        samples, _ = score.build_samples(score.Data({start: early}, outcome, outcome), start, end)
        by = {(s.lead, s.region, s.event): s for s in samples}
        self.assertEqual(by[(4, "screen", "sunset")].fc, 2)
        self.assertEqual(by[(5, "screen", "sunset")].fc, 0)
        self.assertEqual(by[(4, "screen", "sunset")].a, 0)
        self.assertEqual(by[(4, "screen", "sunset")].persist, 0)


class Missing(unittest.TestCase):
    def setUp(self):
        self.when = datetime(2026, 6, 1, 20)
        self.start = datetime(2026, 6, 1)

    def verdict(self, point=None, sunward=None):
        return score.point_verdict(series(self.start, 24, **(point or {})),
                                   series(self.start, 24, **(sunward or {})), self.when)

    def test_required_values(self):
        for var in ("cloud_cover_low", "precipitation", "visibility", "relative_humidity_2m"):
            self.assertIsNone(self.verdict(point={var: None}), var)
        self.assertIsNone(self.verdict(sunward={"cloud_cover_low": None}))

    def test_mid_high_missing_count_as_zero(self):
        self.assertEqual(self.verdict(point={"cloud_cover_mid": None, "cloud_cover_high": None}), G)

    def test_sunward_mid_high_missing_is_not_missing(self):
        self.assertEqual(self.verdict(sunward={"cloud_cover_mid": None, "cloud_cover_high": None}), G)

    def test_absent_hour(self):
        p = series(self.start, 10)
        self.assertIsNone(score.point_verdict(p, p, self.when))

    def test_region_and_screen_need_all(self):
        self.assertIsNone(score.region_answer([G, G, G, G, None]))
        self.assertIsNone(score.screen_answer([0, 0, 0, None]))

    def test_completeness_limit(self):
        def make(missing):
            out = []
            for event in fetch.EVENTS:
                for lead in fetch.LEADS:
                    for i in range(100):
                        gone = i < missing and lead == 5 and event == "sunset"
                        out.append(score.Sample(date(2026, 6, 1), lead, "screen", event,
                                                None if gone else 0, 0, 0, 0, 0, 0))
            return out
        self.assertFalse(score.completeness(make(10))[1])
        self.assertTrue(score.completeness(make(11))[1])


class RegionScreen(unittest.TestCase):
    def test_region(self):
        self.assertEqual(score.region_answer([G, G, G, S, S]), 0)
        self.assertEqual(score.region_answer([G, G, M, M, M]), 1)
        self.assertEqual(score.region_answer([S, S, S, S, G]), 2)
        self.assertEqual(score.region_answer([S, S, S, M, M]), 1)

    def test_strict(self):
        self.assertEqual(score.region_answer([G] * 4 + [M], True), 1)
        self.assertEqual(score.region_answer([G] * 5, True), 0)
        self.assertEqual(score.region_answer([S] * 4 + [M], True), 1)
        self.assertEqual(score.region_answer([S] * 5, True), 2)

    def test_screen(self):
        self.assertEqual(score.screen_answer([2, 2, 2, 0]), 0)
        self.assertEqual(score.screen_answer([2, 2, 2, 2]), 2)
        self.assertEqual(score.screen_answer([2, 2, 2, 1]), 1)

    def test_rollup_twenty_percent(self):
        self.assertEqual(score.rollup_answer([G, M, M, M, M]), 0)
        self.assertEqual(score.rollup_answer([M, S, S, S, S]), 1)
        self.assertEqual(score.rollup_answer([S] * 5), 2)


class OutcomeB(unittest.TestCase):
    def test_score_and_wet_override(self):
        lows, dry = [20] * 5, [0.0] * 5
        self.assertEqual(score.b_score(lows, [0] * 5, dry, 50), 50.0)
        self.assertEqual(score.b_score(lows, [0] * 5, [0.51, 0.51, 0.51, 0, 0], 50), 0.0)
        self.assertEqual(score.b_score(lows, [0] * 5, [0.5, 0.5, 0.5, 0, 0], 50), 50.0)
        self.assertEqual(score.b_score(lows, [80, 80, 80, 0, 0], dry, 50), 0.0)
        self.assertEqual(score.b_score(lows, [79, 79, 79, 0, 0], dry, 50), 50.0)
        self.assertEqual(score.b_score(lows, [None] * 5, dry, 10), 80.0)
        self.assertIsNone(score.b_score(lows, [0] * 5, dry, None))

    def test_ties(self):
        d = [date(2026, 1, 1) + timedelta(days=i) for i in range(100)]
        flat = score.thirds({x: 50.0 for x in d})
        self.assertEqual(set(flat.values()), {2})
        half = score.thirds({x: (100.0 if i < 50 else 0.0) for i, x in enumerate(d)})
        self.assertEqual(score.shares(list(half.values())), (0.0, 0.5, 100))
        self.assertFalse(score.b_usable(*score.shares(list(half.values()))))
        even = score.thirds({x: float(i) for i, x in enumerate(d)})
        good, bad, n = score.shares(list(even.values()))
        self.assertEqual((good, bad), (0.33, 0.33))
        self.assertTrue(score.b_usable(good, bad, n))

    def test_usable_bounds(self):
        self.assertTrue(score.b_usable(0.25, 0.42, 100))
        self.assertFalse(score.b_usable(0.249, 0.33, 100))
        self.assertFalse(score.b_usable(0.33, 0.421, 100))


if __name__ == "__main__":
    unittest.main()
