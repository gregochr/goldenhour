import csv
import io
import json
import os
import shutil
import tempfile
import unittest
from contextlib import redirect_stdout
from datetime import datetime
from urllib.parse import parse_qs, urlsplit

import ml_synth as sy
import ml_common as ml
import ml_fetch as fe
import ml_study as ms
from ml_fake import MlFake, make_client

om = ml.om
D = datetime.fromisoformat
MODELS = ml.load_models()
UK, ICON, AROME, GFS, ECMWF = ("ukmo_uk_deterministic_2km", "icon_eu", "meteofrance_arome_france", "gfs_global",
                              "ecmwf_ifs025")


class Unit:
    run_at = D("2026-11-19T13:33:00")
    event = D("2026-11-19T15:58:01")
    lat, lon, az, ttype, eval_id = 54.84, -1.45, 236, "SUNSET", 1


class RunChoiceTest(unittest.TestCase):
    def setUp(self):
        self.reqs = {(r.model, r.tag): r for r in ms.unit_requests(MODELS, Unit)}

    def test_ukmo_uses_the_lead_fair_run_and_the_next_run(self):
        # 13:33 - (4.4 + 1) h = 08:09 -> the 06:00 run on the 3-hourly cycle; the next run on the cycle is 09:00
        self.assertEqual(self.reqs[(UK, "primary")].run, D("2026-11-19T06:00"))
        self.assertEqual(self.reqs[(UK, "next")].run, D("2026-11-19T09:00"))
        self.assertFalse(self.reqs[(UK, "primary")].observer_only)

    def test_voters_use_the_conservative_latency_and_no_next_run(self):
        self.assertEqual(self.reqs[(ICON, "primary")].run, D("2026-11-19T09:00"))      # 13:33 - 4.5 h
        self.assertEqual(self.reqs[(AROME, "primary")].run, D("2026-11-19T06:00"))     # 13:33 - 4.9 h
        self.assertEqual(self.reqs[(GFS, "primary")].run, D("2026-11-19T00:00"))       # 13:33 - 7.8 h
        for m in (ICON, AROME, GFS):
            self.assertNotIn((m, "next"), self.reqs)
            self.assertEqual(self.reqs[(m, "primary")].run, ml.lead_fair_run(MODELS[m], Unit.run_at, Unit.event))

    def test_ecmwf_is_observer_only(self):
        r = self.reqs[(ECMWF, "primary")]
        self.assertEqual(r.run, D("2026-11-19T00:00"))                                 # 13:33 - 9.5 h
        self.assertTrue(r.observer_only)
        self.assertEqual(len(ms.unit_coords(Unit, True)), 1)
        self.assertEqual(len(ms.unit_coords(Unit, False)), 4)
        self.assertEqual(len(self.reqs), 6)

    def test_no_lead_fair_run(self):
        class Far(Unit):                      # a T+3 event: AROME (42 h) and UKMO (54 h) runs end before the slot
            run_at = D("2026-11-19T01:00:00")
            event = D("2026-11-22T15:58:01")
        reqs = {(r.model, r.tag): r for r in ms.unit_requests(MODELS, Far)}
        self.assertIsNone(reqs[(AROME, "primary")].run)
        self.assertIsNone(reqs[(UK, "primary")].run)
        self.assertIsNone(reqs[(UK, "next")].run)
        self.assertIsNotNone(reqs[(GFS, "primary")].run)

    def test_requests_are_grouped_by_model_and_run(self):
        units = [self.fetch_row(i, 54.8 + i / 10.0) for i in (1, 2, 3)]
        groups = ms.group_requests(MODELS, units)
        key = (UK, "2026-11-19T06:00", 1)
        self.assertEqual(len(groups[key]["coords"]), 12)
        self.assertEqual(len(groups[key]["units"]), 3)
        self.assertEqual(len(groups[(ECMWF, "2026-11-19T00:00", 1)]["coords"]), 3)
        self.assertEqual(ms.estimate_calls(groups), (12 * 5 + 3, 12 * 5 + 3))

    @staticmethod
    def fetch_row(i, lat):
        return ms.FetchRow(i, "1", "L", lat, -1.45, 236, "2026-11-19", "SUNSET", Unit.event, Unit.run_at, "Y", 1.0)


def provider(model, var, la, lo, hour, url):
    base = {UK: 40, ICON: 80, AROME: 70, GFS: 90, ECMWF: 55}[model]
    return {"cloud_cover_low": base, "cloud_cover_mid": 11, "cloud_cover_high": 22}[var]


class FetchCliTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base = os.path.realpath(self.tmp.name)
        self.models = os.path.join(self.base, "m.json")
        shutil.copy(ml.DEFAULT_MODELS_PATH, self.models)
        self.out = os.path.join(self.base, "out")
        self.cache = os.path.join(self.base, "cache")
        rows = [sy.urow(i, str(i), "2026-11-19", "SUNSET", lead_h=2.4167, lat="54.%d" % i) for i in (1, 2, 3)]
        units, _ = ms.build_units(rows)
        self.sample = [ms.Sampled(u, "Y", 1.0, 1.0) for u in units]
        self.list = os.path.join(self.base, "list.csv")
        ms.write_fetch_list(self.list, self.sample)

    def run_main(self, fake, extra=(), budget=10 ** 6, dry=False, cache=None):
        client = make_client(cache or self.cache, fake, budget=budget, dry_run=dry)
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = fe.main([self.list, "--models", self.models, "--out", self.out, "--cache", cache or self.cache]
                           + list(extra), client=client, base=self.base)
        return code, buf.getvalue()

    def values(self):
        with open(os.path.join(self.out, "ml_values.csv"), newline="") as f:
            return list(csv.DictReader(f))

    def test_one_request_per_model_run_and_values_written(self):
        fake = MlFake(provider)
        code, text = self.run_main(fake)
        self.assertEqual(code, 0)
        # three units on one event share every (model, run): 6 requests, one per group, many coordinates each
        self.assertEqual(len(fake.urls), 6)
        counts = {}
        for u in fake.urls:
            q = parse_qs(urlsplit(u).query)
            counts[(q["models"][0], q["run"][0])] = len(q["latitude"][0].split(","))
            self.assertEqual(q["hourly"][0], "cloud_cover_high,cloud_cover_low,cloud_cover_mid")
        self.assertEqual(counts[(ECMWF, "2026-11-19T06:00")], 3)               # observer only
        self.assertEqual(counts[(GFS, "2026-11-19T06:00")], 12)
        self.assertEqual(counts[(UK, "2026-11-19T12:00")], 12)
        rows = self.values()
        self.assertEqual(len(rows), 18)                                         # 3 units x (UKMO x2 + 3 voters + ECMWF)
        icon = [r for r in rows if r["model"] == ICON and r["eval_id"] == "1"][0]
        self.assertEqual((icon["tag"], icon["run"], icon["slot"], icon["obs_low"], icon["obs_mid"], icon["obs_high"]),
                         ("primary", "2026-11-19T09:00", "2026-11-19T18:00", "80", "11", "22"))
        self.assertEqual((icon["cone_low_1"], icon["cone_low_2"], icon["cone_low_3"], icon["l_value"]),
                         ("80", "80", "80", "80"))
        ec = [r for r in rows if r["model"] == ECMWF][0]
        self.assertEqual((ec["obs_low"], ec["cone_low_1"], ec["l_value"]), ("55", "", ""))
        self.assertEqual(sorted({(r["model"], r["tag"]) for r in rows}),
                         sorted([(UK, "primary"), (UK, "next"), (ICON, "primary"), (AROME, "primary"),
                                 (GFS, "primary"), (ECMWF, "primary")]))
        self.assertIn("same UTC day", text)                                     # the same-day warning
        self.assertIn("P1", text)

    def test_resume_from_the_cache_after_a_budget_stop(self):
        fake = MlFake(provider)
        code, text = self.run_main(fake, budget=15)
        self.assertEqual(code, 2)
        self.assertIn("STOPPED", text)
        self.assertIn("PARTIAL", text)
        first = len(fake.urls)
        self.assertLess(first, 6)
        self.assertGreaterEqual(first, 1)
        partial = len(self.values())
        self.assertLess(partial, 18)
        code, text = self.run_main(fake)                                        # same cache, same fake: resumes
        self.assertEqual(code, 0)
        self.assertEqual(len(fake.urls), 6)                                     # nothing fetched twice
        self.assertEqual(len(set(fake.urls)), 6)
        self.assertEqual(len(self.values()), 18)

    def test_unserved_model_run_is_recorded_and_skipped_on_resume(self):
        def prov(model, var, la, lo, hour, url):
            return None if model in (GFS, "gfs025") else provider(model, var, la, lo, hour, url)
        fake = MlFake(prov)
        code, text = self.run_main(fake)
        self.assertEqual(code, 0)
        with open(os.path.join(self.out, "ml_unserved.json")) as f:
            unserved = json.load(f)
        self.assertEqual(list(unserved), ["%s|2026-11-19T06:00" % GFS])
        self.assertIn("UNSERVED", text)
        rows = [r for r in self.values() if r["model"] == GFS]
        self.assertEqual(len(rows), 3)
        self.assertTrue(all(r["l_value"] == "" and r["note"].startswith("unserved") for r in rows))
        fake2 = MlFake(prov)
        code, text = self.run_main(fake2)
        self.assertEqual(code, 0)
        self.assertFalse([m for m in fake2.om.models_seen if m in (GFS, "gfs025")])     # skipped: no request at all
        self.assertIn("unserved earlier, skipped", text)
        self.assertEqual(len(fake2.urls), 0)                                    # everything else came from the cache

    def test_503_stops_persists_nothing_and_a_resume_retries(self):
        state = {"down": True}
        inner = MlFake(provider)

        def flaky(url):
            if state["down"] and "gfs_global" in url:
                return 503, "Service Unavailable"
            return inner(url)
        code, text = self.run_main(flaky)
        self.assertEqual(code, 2)
        self.assertIn("STOPPED", text)
        self.assertIn("PARTIAL", text)
        self.assertFalse(os.path.exists(os.path.join(self.out, "ml_unserved.json")))
        state["down"] = False
        code, _ = self.run_main(flaky)
        self.assertEqual(code, 0)
        self.assertEqual(len(self.values()), 18)
        self.assertTrue(all(r["l_value"] for r in self.values() if r["model"] == GFS))

    def test_run_not_available_400_is_persisted_and_skipped(self):
        body = json.dumps({"error": True, "reason": "The requested model run is not available. Model: "
                           "gfs_global, run: 2026-11-19T06:00Z"})
        inner = MlFake(provider)

        def gone(url):
            return (400, body) if "models=gfs" in url else inner(url)
        code, _ = self.run_main(gone)
        self.assertEqual(code, 0)
        with open(os.path.join(self.out, "ml_unserved.json")) as f:
            self.assertEqual(list(json.load(f)), ["%s|2026-11-19T06:00" % GFS])
        again = MlFake(provider)
        code, _ = self.run_main(again)
        self.assertEqual(code, 0)
        self.assertFalse([m for m in again.om.models_seen if m.startswith("gfs")])

    def test_all_null_answer_is_persisted(self):
        code, _ = self.run_main(MlFake(lambda m, *a: None if m == ECMWF else provider(m, *a)))
        self.assertEqual(code, 0)
        with open(os.path.join(self.out, "ml_unserved.json")) as f:
            self.assertEqual(list(json.load(f)), ["%s|2026-11-19T06:00" % ECMWF])

    def test_400_without_the_phrase_is_transient(self):
        inner = MlFake(provider)

        def bad(url):
            if "models=icon_eu" in url:
                return 400, json.dumps({"error": True, "reason": "Cannot initialize WeatherVariable"})
            return inner(url)
        code, _ = self.run_main(bad)
        self.assertEqual(code, 2)
        self.assertFalse(os.path.exists(os.path.join(self.out, "ml_unserved.json")))

    def test_fallback_id_is_not_tried_on_a_503(self):
        seen = []

        def down(url):
            seen.append(url)
            return 503, "Service Unavailable"
        code, _ = self.run_main(down)
        self.assertEqual(code, 2)
        self.assertFalse([u for u in seen if "arome_france_hd" in u or "gfs025" in u])
        asked = []

        class Boom:
            dry_run = False

            def get(self, model, run, coords, hourly, days):
                asked.append(model)
                raise om.OpenMeteoError("HTTP 503: Service Unavailable")
        with self.assertRaises(ml.TransientError):
            ml.get_with_fallback(Boom(), MODELS[AROME], "2026-11-19T06:00", [(54.8, -1.5)], ms.LAYERS, 1)
        self.assertEqual(asked, [AROME])                                        # the fallback id was never tried

    def test_fallback_id_is_tried_on_a_definite_unavailable_answer(self):
        asked = []

        class Gone:
            dry_run = False

            def get(self, model, run, coords, hourly, days):
                asked.append(model)
                raise om.OpenMeteoError("The requested model run is not available. Model: %s" % model)
        used, _, note = ml.get_with_fallback(Gone(), MODELS[AROME], "2026-11-19T06:00", [(54.8, -1.5)], ms.LAYERS, 1)
        self.assertIsNone(used)
        self.assertEqual(asked, [AROME, "meteofrance_arome_france_hd"])

    def test_rate_limit_stops_cleanly_with_exit_2(self):
        def limited(url):
            return 429, json.dumps({"error": True, "reason": "Daily API request limit exceeded."})
        code, text = self.run_main(limited)
        self.assertEqual(code, 2)
        self.assertIn("STOPPED", text)

    def test_network_error_stops_and_is_not_recorded_as_unserved(self):
        def down(url):
            raise om.NetworkError("no route")
        code, text = self.run_main(down)
        self.assertEqual(code, 2)
        self.assertIn("STOPPED", text)
        self.assertFalse(os.path.exists(os.path.join(self.out, "ml_unserved.json")))

    def test_dry_run_fetches_nothing_and_writes_nothing(self):
        fake = MlFake(provider)
        code, text = self.run_main(fake, dry=True)
        self.assertEqual(code, 0)
        self.assertEqual(fake.urls, [])
        self.assertIn("WOULD be spent", text)
        self.assertFalse(os.path.exists(os.path.join(self.out, "ml_values.csv")))

    def test_no_lead_fair_run_gives_blank_rows(self):
        rows = [sy.urow(9, "9", "2026-11-22", "SUNSET", lead_h=72.0)]       # T+3: AROME and UKMO runs end too early
        units, _ = ms.build_units(rows)
        ms.write_fetch_list(self.list, [ms.Sampled(units[0], "Y", 1.0, 1.0)])
        fake = MlFake(provider)
        code, _ = self.run_main(fake)
        self.assertEqual(code, 0)
        by = {(r["model"], r["tag"]): r for r in self.values()}
        self.assertEqual(by[(AROME, "primary")]["note"], "no lead-fair run")
        self.assertEqual(by[(AROME, "primary")]["l_value"], "")
        self.assertEqual(by[(UK, "next")]["note"], "no lead-fair run")
        self.assertEqual(by[(GFS, "primary")]["note"], "")

    def test_paths_are_refused(self):
        other = tempfile.TemporaryDirectory()
        self.addCleanup(other.cleanup)
        out_list = os.path.join(other.name, "list.csv")
        shutil.copy(self.list, out_list)
        txt = os.path.join(self.base, "list.txt")
        shutil.copy(self.list, txt)
        good = ["--models", self.models, "--out", self.out, "--cache", self.cache]

        def swap(flag, value):
            a = list(good)
            a[a.index(flag) + 1] = value
            return a

        cases = [("list outside", [out_list] + good), ("list not csv", [txt] + good),
                 ("list missing", [os.path.join(self.base, "none.csv")] + good),
                 ("out outside", [self.list] + swap("--out", other.name)),
                 ("cache outside", [self.list] + swap("--cache", other.name)),
                 ("models outside", [self.list] + swap("--models", os.path.join(other.name, "m.json"))),
                 ("models not json", [self.list] + swap("--models", txt)),
                 ("dotdot", [self.list] + swap("--out", self.base + "/../x"))]
        for label, argv in cases:
            buf = io.StringIO()
            with redirect_stdout(buf):
                code = fe.main(argv, base=self.base)
            self.assertEqual(code, 2, label)
            self.assertIn("REFUSING PATH", buf.getvalue(), label)
        self.assertFalse(os.path.exists(self.out))

    def test_bad_fetch_list_exit_1(self):
        with open(self.list, "w") as f:
            f.write("a,b\n1,2\n")
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = fe.main([self.list, "--models", self.models, "--out", self.out, "--cache", self.cache],
                           base=self.base)
        self.assertEqual(code, 1)
        self.assertIn("BAD INPUT", buf.getvalue())

    def test_cache_urls_are_byte_identical_to_a_single_coordinate_request(self):
        """ml_fetch's per-coordinate cache keys equal what ml_common builds for that coordinate alone (so
        ml_probe and ml_fetch share cache entries)."""
        fake = MlFake(provider)
        self.run_main(fake)
        c = ms.unit_coords(self.sample[0].unit, False)[0]
        url = ml.single_runs_url(ICON, "2026-11-19T09:00", [c], ms.LAYERS, 1)
        client = make_client(self.cache, MlFake(provider))
        self.assertTrue(client.is_cached(url))


class UnservedFileTest(unittest.TestCase):
    def test_load_and_save_roundtrip_and_validation(self):
        with tempfile.TemporaryDirectory() as t:
            p = os.path.join(t, "u.json")
            self.assertEqual(fe.load_unserved(p), {})
            fe.save_unserved(p, {"a|b": "x"})
            self.assertEqual(fe.load_unserved(p), {"a|b": "x"})
            with open(p, "w") as f:
                json.dump(["nope"], f)
            with self.assertRaises(ValueError):
                fe.load_unserved(p)


if __name__ == "__main__":
    unittest.main()
