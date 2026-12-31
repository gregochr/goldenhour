"""The fresh-days scorer on made-up data only (no network)."""
import io
import json
import os
import sys
import tempfile
import unittest
import urllib.error
from contextlib import redirect_stdout
from datetime import date, datetime, timedelta, timezone
from unittest import mock

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), os.pardir))

import common  # noqa: E402
import cone_common as cc  # noqa: E402
import cone_extract as ce  # noqa: E402
import cone_observe  # noqa: E402
import cone_score as cs  # noqa: E402
import extract  # noqa: E402
import fresh  # noqa: E402
import omio  # noqa: E402
import s3  # noqa: E402

FIRST, LAST = fresh.FIRST_DAY, fresh.LAST_DAY


def quiet(fn, *args):
    with redirect_stdout(io.StringIO()) as out:
        result = fn(*args)
    return result, out.getvalue()


# ---------------------------------------------------------------- the marks


def cells(*groups, days=20):
    """(units, truth, now, blend) from (event, region, now, blend, truth, count per day) spread over ``days``."""
    rows = []
    for day in range(days):
        for event, region, now, blend, truth, count in groups:
            rows += [(f"d{day:02d}", event, region, now, blend, truth)] * count
    columns = [np.array(c) for c in zip(*rows)]
    units = dict(zip(["date", "event", "region"], columns[:3]))
    return units, columns[5].astype(bool), columns[3].astype(bool), columns[4].astype(bool)


def rescues(clear, blocked, event="sunrise", region="north"):
    """Slots now stands down and the blend lets through: truly clear, then truly blocked."""
    return [(event, region, 1, 0, 0, clear), (event, region, 1, 0, 1, blocked)]


def stand_downs(blocked, clear, event="sunrise", region="north"):
    return [(event, region, 0, 1, 1, blocked), (event, region, 0, 1, 0, clear)]


GOOD = rescues(3, 1) + rescues(3, 1, "sunset") + stand_downs(3, 1) + stand_downs(3, 1, "sunset")


class MarkTest(unittest.TestCase):
    def marks(self, *groups, **kw):
        units, truth, now, blend = cells(*groups, **kw)
        return fresh.marks(units, truth, now, blend)

    def test_all_five_pass(self):
        m = self.marks(*GOOD)
        self.assertEqual({k: True for k in range(1, 6)}, m["met"])
        self.assertEqual("plan to use the blend for everything", fresh.next_step(m))

    def test_mark_1_at_five_percent(self):
        # wrong now 29 + 11 = 40, wrong under rescue only 29 + 9 = 38: 5% fewer
        edge = self.marks(("sunrise", "north", 1, 1, 0, 29), *rescues(11, 9))
        self.assertAlmostEqual(0.05, edge["gain"]["reduction"])
        self.assertTrue(edge["met"][1])
        short = self.marks(("sunrise", "north", 1, 1, 0, 30), *rescues(11, 9))
        self.assertLess(short["gain"]["reduction"], 0.05)
        self.assertFalse(short["met"][1])

    def test_mark_2_share_at_sixty_and_bound(self):
        self.assertTrue(self.marks(*rescues(6, 4))["met"][2])
        self.assertFalse(self.marks(*rescues(59, 41))["met"][2])
        # 60% overall, but nearly all the right ones fall on two days: the bound goes under 50%
        units, truth, now, blend = cells(*rescues(0, 4), days=20)
        extra, et, en, eb = cells(("sunrise", "north", 1, 0, 0, 60), days=2)
        units = {k: np.concatenate([units[k], extra[k]]) for k in units}
        m = fresh.marks(units, np.concatenate([truth, et]), np.concatenate([now, en]), np.concatenate([blend, eb]))
        self.assertAlmostEqual(0.6, m["clear"]["share"])
        self.assertLess(m["clear"]["lower"], 0.5)
        self.assertFalse(m["met"][2])

    def test_mark_3_each_group_at_half_and_thirty(self):
        rest = rescues(2, 0, "sunset")
        self.assertTrue(self.marks(*rescues(1, 1), *rest)["met"][3])
        self.assertFalse(self.marks(*rescues(9, 11), *rest)["met"][3])  # sunrise under half
        # 29 at sunrise (days=1) is not met; 30 is
        few = self.marks(*rescues(29, 0), *rescues(30, 0, "sunset"), days=1)
        self.assertEqual((29, False), (few["clear_by"]["sunrise"]["total"], few["met"][3]))
        self.assertTrue(self.marks(*rescues(30, 0), *rescues(30, 0, "sunset"), days=1)["met"][3])

    def test_mark_3_other_regions_count_from_thirty(self):
        named = rescues(40, 0) + rescues(40, 0, "sunset")
        ignored = self.marks(*named, *rescues(0, 29, "sunset", "south_east"), days=1)
        self.assertNotIn("south_east", ignored["clear_by"])
        self.assertTrue(ignored["met"][3])
        counted = self.marks(*named, *rescues(14, 16, "sunset", "south_east"), days=1)
        self.assertFalse(counted["clear_by"]["south_east"]["met"])
        self.assertFalse(counted["met"][3])

    def test_no_north_is_not_met(self):
        m = self.marks(*rescues(4, 0, region="south_east"), *rescues(4, 0, "sunset", "south_east"))
        self.assertFalse(m["met"][3])

    def test_mark_4_at_sixty_and_bound(self):
        self.assertTrue(self.marks(*rescues(8, 2), *stand_downs(6, 4))["met"][4])
        self.assertFalse(self.marks(*rescues(8, 2), *stand_downs(59, 41))["met"][4])
        self.assertFalse(self.marks(*rescues(8, 2))["met"][4])  # nothing newly stood down

    def test_mark_5_groups(self):
        base = rescues(8, 2) + rescues(8, 2, "sunset")
        self.assertTrue(self.marks(*base, *stand_downs(2, 0), *stand_downs(2, 0, "sunset"))["met"][5])
        self.assertFalse(self.marks(*base, *stand_downs(2, 0), *stand_downs(9, 11, "sunset"))["met"][5])
        self.assertFalse(self.marks(*base, *stand_downs(40, 0), *stand_downs(29, 0, "sunset"), days=1)["met"][5])

    def test_ruling_out_needs_rescue_first(self):
        m = self.marks(*rescues(1, 3), *rescues(1, 3, "sunset"), *stand_downs(9, 1),
                       *stand_downs(9, 1, "sunset"))
        self.assertTrue(m["met"][4] and m["met"][5])
        self.assertFalse(m["rescue"] or m["out"])
        self.assertEqual("stop; the app stays as it is", fresh.next_step(m))

    def test_rescue_only(self):
        m = self.marks(*rescues(8, 2), *rescues(8, 2, "sunset"), *stand_downs(1, 1), *stand_downs(1, 1, "sunset"))
        self.assertEqual("plan to use it only to let slots back in", fresh.next_step(m))

    def test_rescue_only_never_rules_out(self):
        units, truth, now, blend = cells(*GOOD)
        m = fresh.marks(units, truth, now, blend)
        self.assertEqual(int((truth != (now & blend)).sum()), m["gain"]["wrong"])

    def test_bounds_use_the_scorers_draws(self):
        units, truth, now, blend = cells(*rescues(3, 2), days=12)
        weights = fresh.bs.day_weights(12)
        hit = fresh.share(~truth, now & ~blend, np.unique(units["date"], return_inverse=True)[1], weights)
        self.assertEqual((36, 60, 0.6, 0.6), (hit["hits"], hit["total"], hit["share"], hit["lower"]))


# ---------------------------------------------------------------- files


class Files(unittest.TestCase):
    """Synthetic data-fresh for 55 stations: the blend is right where it differs from today's number."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = os.path.join(tmp.name, "data-fresh")
        self.cache = os.path.join(tmp.name, "cache")
        os.makedirs(self.dir)
        self.patch(fresh, "DATA_FRESH", self.dir)
        self.patch(fresh, "CACHE_FRESH", self.cache)
        self.patch(fresh, "today", lambda: date(2027, 2, 1))
        self.stations = [s["id"] for s in cc.stations()]
        self.write_window()

    def patch(self, target, name, value):
        patcher = mock.patch.object(target, name, value)
        patcher.start()
        self.addCleanup(patcher.stop)

    def put(self, name, value):
        with open(fresh.fresh(name), "w") as fh:
            json.dump(value, fh)

    def write_window(self, last=LAST, complete=True):
        self.put("window.json", {"first": FIRST.isoformat(), "last": last.isoformat(), "complete": complete})

    def write(self, days=28, flip_truth=False, stations=55, observed=True, last=LAST):
        forecasts, obs, views = [], [], []
        for d in range(days):
            day = (FIRST + timedelta(days=d)).isoformat()
            for i, sid in enumerate(self.stations[:stations]):
                for event in cc.EVENTS:
                    low = (d + i) % 2 == 0
                    met = low ^ ((d + i // 2) % 2 == 0)  # wrong half the time; the blend is right
                    row = [sid, day, event, "overnight"]
                    for _ in cc.POINTS:
                        row += [95 if met else 5] + [(100 if low else 0)] * 3
                    forecasts.append(row)
                    obs.append([sid, day, event, "ok", int(low ^ flip_truth), int(low ^ flip_truth)])
                    views.append([sid, day, event, f"{day}T{8 if event == 'sunrise' else 16:02d}:00:00Z"]
                                 + [52.0, -1.0] * 3)
        names = [f"{m}_{p}" for p in cc.POINTS for m in cc.MODELS]
        common.write_csv_gz(fresh.fresh("forecasts.csv.gz"), ["station", "date", "event", "look"] + names, forecasts)
        header = ["station", "date", "event", "event_hour"]
        header += [f"{p}_{x}" for p in cc.POINTS[:3] for x in ("lat", "lon")]
        common.write_csv_gz(fresh.fresh("viewpoints.csv.gz"), header, views)
        common.write_csv_gz(fresh.fresh("observations.csv.gz"),
                            ["station", "date", "event", "status", "low", "low_no_fog"], obs)
        if observed:
            self.put("observe.json", {"last": last.isoformat()})


class CountsAndScoreTest(Files):
    def test_counts_never_show_who_was_right(self):
        self.write()
        _, first = quiet(fresh.counts)
        self.write(flip_truth=True)
        _, again = quiet(fresh.counts)
        self.assertEqual(first, again)
        self.assertIn("airports: 55 (needs 50: met)", first)
        self.assertNotIn("wrong", first)

    def test_one_scoring_then_refused(self):
        self.write()
        quiet(fresh.score)
        with open(fresh.fresh("result.md")) as fh:
            text = fh.read()
        for heading in ("Mark 1", "Mark 5", "Without fog", "thin-strip", "By look, look and event", "sha256"):
            self.assertIn(heading, text)
        self.assertEqual("data-fresh", os.path.basename(self.dir))
        for step in (fresh.score, fresh.observe, fresh.collect):
            with self.assertRaisesRegex(SystemExit, "scored once"):
                step()

    def test_changed_table_or_stations_refused(self):
        self.write()
        for name in ("CHOICE", "STATIONS"):
            copy = os.path.join(self.dir, "changed")
            with open(getattr(fresh, name), "rb") as src, open(copy, "wb") as out:
                out.write(src.read() + b" ")
            with mock.patch.object(fresh, name, copy), self.assertRaisesRegex(SystemExit, "sha256"):
                fresh.score()
        self.assertFalse(os.path.exists(fresh.fresh("result.md")))

    def test_the_committed_inputs_match_the_pins(self):
        fresh.check_pinned()

    def test_short_28_days_asks_for_the_extension_and_writes_nothing(self):
        self.write(days=23)
        with self.assertRaisesRegex(SystemExit, "collect --extended"):
            fresh.score()
        self.assertFalse(os.path.exists(fresh.fresh("result.md")))

    def test_still_short_when_extended_is_not_enough_data(self):
        self.write_window(fresh.EXTENDED_LAST_DAY)
        self.write(days=23, last=fresh.EXTENDED_LAST_DAY)
        _, out = quiet(fresh.score)
        self.assertIn("Not enough data", out)
        self.assertNotIn("Mark 1", out)

    def test_the_minimums_at_their_edges(self):
        ok = {"days": 24, "airports": 50, "units": 1, "let back in": 200, "newly stood down": 200}
        self.assertEqual([], fresh.short_of(ok))
        for name in ("days", "airports", "let back in", "newly stood down"):
            self.assertEqual([name], fresh.short_of({**ok, name: ok[name] - 1}))

    def test_observations_of_another_window_are_refused(self):
        self.write()
        self.write_window(fresh.EXTENDED_LAST_DAY)
        with self.assertRaisesRegex(SystemExit, "run observe"):
            fresh.score()

    def test_unfinished_collection_is_refused(self):
        self.write()
        self.write_window(complete=False)
        for step in (fresh.counts, fresh.score, fresh.observe):
            with self.assertRaisesRegex(SystemExit, "not collected"):
                step()


# ---------------------------------------------------------------- collect


class CollectTest(Files):
    def setUp(self):
        super().setUp()
        self.listed, self.seen = [], []
        os.remove(fresh.fresh("window.json"))

        def index(model, first, last):
            self.listed.append((model, first, last))
            return {}

        def step(_args):
            self.seen.append((cc.FIRST_DAY, cc.LAST_DAY, cc.DATA_CONE, cc.CACHE_CONE))

        self.patch(extract, "index_model", index)
        self.patch(omio, "filesystem", lambda: None)
        self.patch(omio, "native_coordinates", lambda *a: None)
        for name in ("cmd_viewpoints", "cmd_fetch", "cmd_bucket", "cmd_assemble"):
            self.patch(ce, name, step)
        self.patch(ce, "load_viewpoints", lambda: [])
        self.patch(fresh, "missing_runs", lambda v: [])
        self.patch(fresh, "missing_hourly", lambda v: [])

    def test_points_part_a_at_the_fresh_days_and_puts_it_back(self):
        before = (cc.FIRST_DAY, cc.LAST_DAY, cc.DATA_CONE, cc.CACHE_CONE)
        done, _ = quiet(fresh.collect)
        self.assertTrue(done)
        self.assertEqual((FIRST, LAST, self.dir, os.path.join(self.cache, "2027-01-28")), self.seen[0])
        self.assertEqual(before, (cc.FIRST_DAY, cc.LAST_DAY, cc.DATA_CONE, cc.CACHE_CONE))
        self.assertEqual((FIRST, LAST), fresh.window())
        quiet(fresh.collect)
        self.assertEqual(8, len(self.listed))  # the run index is listed afresh every time
        self.assertEqual(date(2026, 12, 28), self.listed[0][1])  # the year boundary: runs from December

    def test_stops_and_says_what_remains(self):
        self.patch(fresh, "missing_runs", lambda v: [1, 2])
        done, out = quiet(fresh.collect)
        self.assertFalse(done)
        self.assertIn("2 forecast runs remain", out)
        with self.assertRaisesRegex(SystemExit, "not collected"):
            fresh.window()

    def test_not_before_the_days_have_passed(self):
        self.patch(fresh, "today", lambda: LAST)
        with self.assertRaisesRegex(SystemExit, "has not passed"):
            fresh.collect()

    def test_extended_only_when_short_and_resumable(self):
        self.patch(fresh, "today", lambda: date(2027, 2, 13))
        with self.assertRaisesRegex(SystemExit, "fall short"):
            fresh.collect(True)
        self.write_window()
        self.write()
        with self.assertRaisesRegex(SystemExit, "fall short"):
            fresh.collect(True)
        self.write(days=23)
        self.patch(fresh, "missing_runs", lambda v: [1])
        quiet(fresh.collect, True)
        quiet(fresh.collect, True)  # a second go at an unfinished extension
        self.assertEqual(date(2027, 2, 11), self.seen[-1][1])
        with self.assertRaisesRegex(SystemExit, "already extended"):
            fresh.collect()


# ---------------------------------------------------------------- observe


class ObserveTest(Files):
    def setUp(self):
        super().setUp()
        self.write(days=28, observed=False)
        self.without_file, self.without_last_day, self.fetched = set(), set(), []

        def download(_bucket, key, path):
            sid = key.split("GHCNh_")[1].rsplit("_", 1)[0]
            self.fetched.append(key)
            if sid in self.without_file:
                raise urllib.error.HTTPError(key, 404, "no", None, None)
            with open(path, "w") as fh:
                fh.write(sid)

        def judged(path):
            with open(path) as fh:
                sid = fh.read()
            day = LAST - timedelta(days=1) if sid in self.without_last_day else LAST
            when = datetime(day.year, day.month, day.day, 8, tzinfo=timezone.utc)
            return [(when, True, {"low": True, "low_no_fog": True, "fog": False})]

        self.patch(s3, "download", download)
        self.patch(cone_observe, "judged_reports", judged)

    def test_missing_station_file_has_no_reports(self):
        self.without_file = set(self.stations[:5])
        done, _ = quiet(fresh.observe)
        self.assertTrue(done)
        rows = common.read_csv_gz(fresh.fresh("observations.csv.gz"))
        self.assertEqual({"no_report"}, {r["status"] for r in rows if r["station"] == self.stations[0]})
        self.assertIn("hourly/access/by-year/2027/psv/GHCNh_", self.fetched[0])
        with self.assertRaisesRegex(SystemExit, "once only"):
            fresh.observe()

    def test_fewer_than_fifty_on_the_last_day_writes_nothing(self):
        os.remove(fresh.fresh("observations.csv.gz"))
        self.without_file = set(self.stations[:3])
        self.without_last_day = set(self.stations[3:6])  # 49 hold it
        done, out = quiet(fresh.observe)
        self.assertFalse(done)
        self.assertIn("only 49 of 55", out)
        self.assertFalse(os.path.exists(fresh.fresh("observations.csv.gz")))
        self.assertFalse(os.path.exists(fresh.fresh("observe.json")))
        self.assertEqual([], os.listdir(self.cache))

    def test_dates(self):
        for day, message in ((date(2027, 1, 29), "too early"), (date(2027, 3, 16), "not enough data")):
            with mock.patch.object(fresh, "today", lambda: day), self.assertRaisesRegex(SystemExit, message):
                fresh.observe()
        self.assertEqual([], self.fetched)
        with mock.patch.object(fresh, "today", lambda: date(2027, 1, 30)):
            self.assertTrue(quiet(fresh.observe)[0])

    def test_year_boundary(self):
        stations = cc.stations()
        for event in cc.EVENTS:
            for s in stations:
                hour = cc.sample(FIRST, event, (s["lat"], s["lon"]))["hour"]
                self.assertEqual(date(2027, 1, 1), (hour - timedelta(minutes=40)).date())
        view = {"station": "S", "date": "2027-01-01", "event": "sunrise", "event_hour": "2027-01-01T09:00:00Z"}
        fresh.check_year_boundary([view], FIRST)
        with self.assertRaises(AssertionError):
            fresh.check_year_boundary([{**view, "event_hour": "2027-01-01T00:00:00Z"}], FIRST)
        old = (datetime(2026, 12, 31, 23, 59, tzinfo=timezone.utc), True,
               {"low": True, "low_no_fog": True, "fog": False})
        self.assertEqual("no_report", cone_observe.row_for(view, [old])[4])


class CommandTest(unittest.TestCase):
    def test_no_path_arguments(self):
        with self.assertRaises(SystemExit), redirect_stdout(io.StringIO()), mock.patch("sys.stderr", io.StringIO()):
            fresh.main(["score", "/tmp/elsewhere"])
        with self.assertRaises(SystemExit), mock.patch("sys.stderr", io.StringIO()):
            fresh.main(["counts", "--extended"])


if __name__ == "__main__":
    unittest.main()
