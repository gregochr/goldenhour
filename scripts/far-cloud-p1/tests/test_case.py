import csv
import os
import sys
import tempfile
import unittest
from datetime import datetime

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, ".."))
sys.path.insert(0, HERE)
import case  # noqa: E402
import geometry  # noqa: E402
import openmeteo as om  # noqa: E402
from om_fake import FakeOM  # noqa: E402

ANGEL = (54.914, -1.589, "2026-10-13", "SUNSET")


class HoursTest(unittest.TestCase):
    def test_angel_default_hours_16_17_18(self):
        ev = case.event_time(*ANGEL[:2], ANGEL[2], "SUNSET")
        self.assertEqual(ev.strftime("%H"), "17")
        self.assertEqual(case.case_hours(ev, ANGEL[2], "SUNSET"),
                         ["2026-10-13T16:00", "2026-10-13T17:00", "2026-10-13T18:00"])

    def test_sunrise_picks_slot_at_or_after(self):
        ev = case.event_time(54.9, -1.6, "2026-10-13", "SUNRISE")
        hrs = case.case_hours(ev, "2026-10-13", "SUNRISE")
        self.assertEqual(len(hrs), 3)
        self.assertGreaterEqual(datetime.strptime(hrs[1], "%Y-%m-%dT%H:%M"), ev.replace(microsecond=0, second=0, minute=0))

    def test_each_hour_has_own_azimuth_and_17_points(self):
        azs = []
        for h in ["2026-10-13T16:00", "2026-10-13T17:00", "2026-10-13T18:00"]:
            elev, az, rows = case.hour_transect(54.914, -1.589, h)
            azs.append(az)
            self.assertEqual([r[0] for r in rows], [i * 25.0 for i in range(17)])
            self.assertEqual(rows[0][1], (54.914, -1.589))
        self.assertEqual(azs, sorted(azs))           # sun moves round to the west
        self.assertGreater(azs[2] - azs[0], 10)
        self.assertLess(azs[0], 250)


class MeteosatWindowTest(unittest.TestCase):
    def test_angel_sunset(self):
        ev = case.event_time(54.914, -1.589, "2026-10-13", "SUNSET")
        self.assertEqual(case.meteosat_window(ev, "SUNSET"), "15:30-17:20 UTC")

    def test_bamburgh_sunrise(self):
        ev = case.event_time(55.609, -1.710, "2026-12-05", "SUNRISE")
        self.assertEqual(case.meteosat_window(ev, "SUNRISE"), "08:10-10:00 UTC")

    def test_rounds_to_nearest_ten_minutes(self):
        self.assertEqual(case.meteosat_window(datetime(2026, 6, 1, 20, 0, 0), "SUNSET"), "18:20-20:10 UTC")
        self.assertEqual(case.meteosat_window(datetime(2026, 6, 1, 20, 4, 0), "SUNSET"), "18:20-20:10 UTC")
        self.assertEqual(case.meteosat_window(datetime(2026, 6, 1, 20, 6, 0), "SUNSET"), "18:30-20:20 UTC")


class SunLineTest(unittest.TestCase):
    def test_height_formula(self):
        self.assertAlmostEqual(case.sun_line_height_km(0, 5), 0.1)
        # 113 km at 0.9 deg: 0.1 + 113*tan(.9deg) + 113^2/12742 = ~2.87 km (parent plan: ~2.8)
        self.assertAlmostEqual(case.sun_line_height_km(113, 0.9), 2.87, delta=0.05)

    def test_band_overlap(self):
        self.assertTrue(case.band_overlaps("low", 2.9))
        self.assertFalse(case.band_overlaps("low", 3.1))
        self.assertTrue(case.band_overlaps("mid", 3.1))
        self.assertTrue(case.band_overlaps("high", 12))
        self.assertFalse(case.band_overlaps("high", 7.9))
        self.assertFalse(case.band_overlaps("low", -0.5))

    def test_the_91_percent_deck_at_113km_is_not_on_the_sun_line(self):
        # high deck 91% at ~113 km, sun at 0.9 deg: line is ~2.9 km, high band is 8+ km: not flagged
        vals = {112.5: {"low": 7, "mid": 24, "high": 91}}
        self.assertEqual(case.flag_points(vals, 0.9), [])
        # a low deck 70% at the same place IS on the line
        fl = case.flag_points({112.5: {"low": 70, "mid": 0, "high": 0}}, 0.9)
        self.assertEqual([(d, l) for d, l, _, _ in fl], [(112.5, "low")])

    def test_far_high_deck_is_flagged_where_line_climbs(self):
        # 350 km at 0.9 deg: 0.1 + 5.5 + 9.6 = 15.2 km: inside the high band
        fl = case.flag_points({350: {"low": 0, "mid": 0, "high": 80}}, 0.9)
        self.assertEqual(len(fl), 1)
        self.assertEqual(fl[0][1], "high")

    def test_below_threshold_not_flagged(self):
        self.assertEqual(case.flag_points({350: {"high": 59}}, 0.9), [])


class BuildCaseTest(unittest.TestCase):
    def test_end_to_end_with_fake_api(self):
        def provider(v, la, lo, h, url):
            if "cloud_cover_high" == v and "archive" in url:
                return 91
            return 5
        fake = FakeOM(provider)
        c = om.Client(tempfile.mkdtemp(), fetch=fake, pause_s=0)
        cs = case.build_case(c, *ANGEL[:2], ANGEL[2], "SUNSET", ["best_match", "ukmo_seamless"])
        self.assertEqual(len(cs["hours"]), 3)
        for u in fake.urls:
            self.assertNotIn("past_days", u)
            self.assertNotIn("_previous_day0", u)
        archive = [u for u in fake.urls if "archive-api" in u]
        self.assertTrue(archive and all("models=era5" in u for u in archive))
        # no Previous Runs at all: it serves _previous_dayN for total cloud cover only
        self.assertFalse([u for u in fake.urls if "previous-runs" in u])
        self.assertFalse([u for u in fake.urls if "_previous_day" in u])
        hist = [u for u in fake.urls if "historical-forecast" in u]
        layers = [u for u in hist if "cloud_cover_low" in u and "cloud_cover_850hPa" not in u]
        self.assertGreaterEqual(len(layers), 2)  # 20 coords per request, per model
        self.assertTrue(all("models=" in u for u in layers))
        self.assertTrue([u for u in hist if "cloud_cover_850hPa" in u])
        out = tempfile.mkdtemp()
        cp, mp = case.write_outputs(cs, out)
        self.assertTrue(cp.endswith("case_2026-10-13.csv"))
        with open(cp, newline="") as f:
            rows = list(csv.DictReader(f))
        sources = {r["source"] for r in rows}
        self.assertEqual(sources, {"era5", "fc:best_match", "fc:ukmo_seamless", "hist:pressure"})
        # 3 hours x 17 distances x 4 sources
        self.assertEqual(len(rows), 3 * 17 * 4)
        era = [r for r in rows if r["source"] == "era5"]
        self.assertTrue(all(r["high"] == "91" and r["p850"] == "" for r in era))
        md = open(mp).read()
        self.assertIn("What was on the sun line", md)
        self.assertIn("15:30-17:20 UTC", md)
        self.assertIn("Meteosat", md)
        self.assertIn("17:00 UTC", md)

    def test_sunrise_case_gets_a_morning_meteosat_window(self):
        c = om.Client(tempfile.mkdtemp(), fetch=FakeOM(), pause_s=0)
        cs = case.build_case(c, 55.609, -1.710, "2026-12-05", "SUNRISE", ["best_match"])
        _, mp = case.write_outputs(cs, tempfile.mkdtemp())
        md = open(mp).read()
        self.assertIn("08:10-10:00 UTC", md)
        self.assertNotIn("15:30-17:20", md)

    def test_dedupes_by_grid_cell_across_hours(self):
        fake = FakeOM()
        c = om.Client(tempfile.mkdtemp(), fetch=fake, pause_s=0)
        cs = case.build_case(c, *ANGEL[:2], ANGEL[2], "SUNSET", ["best_match"])
        self.assertEqual(len(cs["keys"]), len(set(cs["keys"])))
        # observer cell is shared by all three hours -> fewer unique cells than 3*17
        self.assertLess(len(cs["keys"]), 3 * 17)

    def test_rejected_model_is_skipped_not_fatal(self):
        class F(FakeOM):
            def __call__(self, url):
                if "models=bad_model" in url:
                    return 400, '{"error": true, "reason": "unknown model"}'
                return super().__call__(url)
        c = om.Client(tempfile.mkdtemp(), fetch=F(), pause_s=0)
        cs = case.build_case(c, *ANGEL[:2], ANGEL[2], "SUNSET", ["bad_model", "best_match"])
        self.assertIn("fc:best_match", cs["sources"])
        self.assertNotIn("fc:bad_model", cs["sources"])
        self.assertTrue(cs["notes"])

    def test_cli_dry_run_writes_nothing(self):
        out = tempfile.mkdtemp()
        c = om.Client(tempfile.mkdtemp(), fetch=FakeOM(), pause_s=0, dry_run=True)
        self.assertEqual(case.main(["--out", out, "--dry-run"], client=c), 0)
        self.assertEqual(os.listdir(out), [])
        self.assertGreater(c.projected_weight, 0)


class RateLimitStopsRunTest(unittest.TestCase):
    def fetch_failing(self, status, body, on="models=ukmo_seamless"):
        ok = FakeOM()

        def fetch(url):
            if on in url:
                return status, body
            return ok(url)
        return fetch

    def test_http_429_stops_the_run_instead_of_skipping_the_model(self):
        for body in ('{"reason": "Too Many Requests"}', "<html>429</html>"):
            c = om.Client(tempfile.mkdtemp(), fetch=self.fetch_failing(429, body), pause_s=0)
            with self.assertRaises(om.RateLimited):
                case.build_case(c, *ANGEL[:2], ANGEL[2], "SUNSET", ["best_match", "ukmo_seamless", "ecmwf_ifs025"])

    def test_limit_body_stops_the_run(self):
        for reason in ("Hourly API request limit exceeded", "Minutely API request limit exceeded",
                       "Too many concurrent requests"):
            body = '{"error": true, "reason": "%s"}' % reason
            c = om.Client(tempfile.mkdtemp(), fetch=self.fetch_failing(200, body), pause_s=0)
            with self.assertRaises(om.RateLimited):
                case.build_case(c, *ANGEL[:2], ANGEL[2], "SUNSET", ["best_match", "ukmo_seamless"])

    def test_network_failure_stops_the_run(self):
        def fetch(url):
            if "models=ukmo_seamless" in url:
                raise om.NetworkError("network error talking to Open-Meteo")
            return FakeOM()(url)
        c = om.Client(tempfile.mkdtemp(), fetch=fetch, pause_s=0)
        with self.assertRaises(om.NetworkError):
            case.build_case(c, *ANGEL[:2], ANGEL[2], "SUNSET", ["best_match", "ukmo_seamless"])

    def test_cli_exit_code_and_no_output_files_on_429(self):
        import contextlib
        import io
        out = tempfile.mkdtemp()
        c = om.Client(tempfile.mkdtemp(), fetch=self.fetch_failing(429, "{}"), pause_s=0)
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = case.main(["--out", out, "--models", "best_match,ukmo_seamless"], client=c)
        self.assertEqual(rc, 2)
        self.assertIn("RATE LIMITED", buf.getvalue())
        self.assertEqual(os.listdir(out), [])
        self.assertEqual(c.weight_spent > 0, True)          # earlier successful requests were charged
        self.assertEqual(c.used_today(), c.weight_spent)    # the 429 itself was not

    def test_corrupt_budget_refuses_the_cli(self):
        import contextlib
        import io
        cache = tempfile.mkdtemp()
        with open(os.path.join(cache, "budget.json"), "w") as f:
            f.write("{oops")
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = case.main(["--out", tempfile.mkdtemp(), "--cache", cache])
        self.assertEqual(rc, 2)
        self.assertIn("REFUSING", buf.getvalue())


class CoordinateEncodingTest(unittest.TestCase):
    def test_every_csv_value_comes_from_its_own_cell(self):
        from om_fake import default_provider
        fake = FakeOM()
        c = om.Client(tempfile.mkdtemp(), fetch=fake, pause_s=0)
        cs = case.build_case(c, *ANGEL[:2], ANGEL[2], "SUNSET", ["best_match"])
        rep = {}                      # the coordinate each grid cell was fetched at (first one seen)
        for h in cs["hours"]:
            for _, coord, key in cs["per_hour"][h]["rows"]:
                rep.setdefault(key, coord)
        rows = case.csv_rows(cs)
        checked = 0
        for r in rows:
            if r["source"] == "era5":
                la, lo = rep[r["cell"]]
                self.assertEqual(float(r["low"]), default_provider("cloud_cover_low", la, lo, r["hour_utc"], ""))
                self.assertEqual(float(r["high"]), default_provider("cloud_cover_high", la, lo, r["hour_utc"], ""))
                checked += 1
        self.assertEqual(checked, 3 * 17)
        by_cell = {}
        for r in rows:
            if r["source"] == "era5" and r["hour_utc"].endswith("17:00"):
                by_cell.setdefault(r["cell"], set()).add(r["low"])
        self.assertTrue(all(len(v) == 1 for v in by_cell.values()))          # same cell, same value
        self.assertGreater(len({next(iter(v)) for v in by_cell.values()}), 5)  # cells differ


if __name__ == "__main__":
    unittest.main()
