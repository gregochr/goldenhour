import io
import json
import os
import tempfile
import unittest
from contextlib import redirect_stdout
from datetime import datetime
from urllib.parse import parse_qs, urlsplit

import ml_fake  # noqa: F401  (sets sys.path first)
import md_common as mc
import ml_common as ml
import ml_probe as pr
from ml_fake import MlFake, export_rows, make_client, write_export

D = datetime.fromisoformat
MODELS = ml.load_models()


def run_hour(url):
    return int(parse_qs(urlsplit(url).query)["run"][0][11:13])


def result(obs_err, cone_err):
    return {"eval_id": 1, "date": "2026-03-02", "type": "SUNSET", "run": None, "slot": None, "obs": None,
            "cone": [None] * 3, "cone_mean": None, "stored_obs": None, "stored_cone": None, "note": "",
            "obs_err": obs_err, "cone_err": cone_err}


class GateTest(unittest.TestCase):
    def test_pass(self):
        g = pr.align_gate([result(5, 5)] * 10)
        self.assertTrue(g["pass"])
        self.assertEqual((g["within"], g["need"]), (10, 8))

    def test_exactly_at_the_limits_passes(self):
        res = [result(20, 20)] * 8 + [result(5, 5)] * 2         # MAE 17 would fail; use boundary values below
        self.assertFalse(pr.align_gate(res)["pass"])
        res = [result(15, 15)] * 10                              # MAE 15, all within 20
        self.assertTrue(pr.align_gate(res)["pass"])

    def test_fail_on_mae(self):
        g = pr.align_gate([result(16, 5)] * 10)
        self.assertFalse(g["pass"])
        self.assertTrue(any("observer MAE" in r for r in g["reasons"]))
        g = pr.align_gate([result(5, 16)] * 10)
        self.assertTrue(any("cone MAE" in r for r in g["reasons"]))

    def test_fail_on_eight_of_ten_with_mae_fine(self):
        res = [result(0, 0)] * 7 + [result(25, 25)] * 3         # MAE 7.5 but only 7 within 20
        g = pr.align_gate(res)
        self.assertLessEqual(g["mae_obs"], 15)
        self.assertFalse(g["pass"])
        self.assertEqual(g["within"], 7)
        self.assertEqual(len(g["reasons"]), 1)
        self.assertTrue(pr.align_gate([result(0, 0)] * 8 + [result(25, 25)] * 2)["pass"])

    def test_missing_values_count_against(self):
        g = pr.align_gate([result(0, 0)] * 7 + [result(None, None)] * 3)
        self.assertFalse(g["pass"])
        self.assertEqual(g["within"], 7)
        self.assertFalse(pr.align_gate([result(None, None)] * 10)["pass"])
        self.assertFalse(pr.align_gate([])["pass"])


class DiagnosisTest(unittest.TestCase):
    def evaluator(self, errs):
        calls = []

        def ev(rule):
            calls.append(rule)
            e = errs[rule.name]
            return [result(e, e)] * 10
        return ev, calls

    def test_base_pass_needs_no_diagnosis(self):
        ev, calls = self.evaluator({pr.BASE_RULE.name: 3})
        out = pr.run_align(ev)
        self.assertEqual(out["verdict"], "PASS")
        self.assertEqual(calls, [pr.BASE_RULE])

    def test_picks_better_rule_and_reevaluates_once(self):
        errs = {pr.BASE_RULE.name: 40, "previous run on the cycle": 30, "next run on the cycle": 12,
                "slot hour - 1 h": 25, "slot hour + 1 h": 35}
        ev, calls = self.evaluator(errs)
        out = pr.run_align(ev)
        self.assertEqual(len(calls), 5)                          # base + each alternative once
        self.assertEqual(out["best"].name, "next run on the cycle")
        self.assertEqual(out["final"]["rule"].name, "next run on the cycle")
        self.assertEqual(out["verdict"], "PASS")                 # the one re-evaluation passes
        text = pr.render_align(out, models_verified=False)
        self.assertIn("Best-fitting rule: **next run on the cycle**", text)
        self.assertIn("unverified", text)
        self.assertIn("Verdict: **PASS**", text)

    def test_still_failing_after_best_rule(self):
        errs = {pr.BASE_RULE.name: 40, "previous run on the cycle": 30, "next run on the cycle": 32,
                "slot hour - 1 h": 31, "slot hour + 1 h": 35}
        ev, _ = self.evaluator(errs)
        out = pr.run_align(ev)
        self.assertEqual(out["best"].name, "previous run on the cycle")
        self.assertEqual(out["verdict"], "FAIL")


class SelectionTest(unittest.TestCase):
    def units(self):
        dates = ["2026-%02d-%02d" % (m, d) for m in range(2, 10) for d in (3, 12, 21)]
        rows = export_rows(dates)
        us, _ = mc.dedup_units(rows)
        return us

    def test_month_spread_deterministic(self):
        us = self.units()
        a = pr.select_spread(us, 10, 4, 20261128)
        b = pr.select_spread(us, 10, 4, 20261128)
        self.assertEqual([u.eval_id for u in a], [u.eval_id for u in b])
        self.assertEqual(len(a), 10)
        self.assertEqual(len({u.eval_id for u in a}), 10)
        self.assertGreaterEqual(len({u.month for u in a}), 4)
        self.assertNotEqual([u.eval_id for u in a], [u.eval_id for u in pr.select_spread(us, 10, 4, 1)])

    def test_min_months_even_when_most_units_share_a_month(self):
        rows = export_rows(["2026-03-%02d" % d for d in range(1, 21)] + ["2026-04-01", "2026-05-01", "2026-06-01"])
        us, _ = mc.dedup_units(rows)
        for seed in range(20):
            self.assertGreaterEqual(len({u.month for u in pr.select_spread(us, 10, 4, seed)}), 4)

    def test_too_few_months_or_units(self):
        rows = export_rows(["2026-03-%02d" % d for d in range(1, 21)])
        us, _ = mc.dedup_units(rows)
        with self.assertRaises(ValueError):
            pr.select_spread(us, 10, 4, 1)
        with self.assertRaises(ValueError):
            pr.select_spread(us[:3], 10, 1, 1)

    def test_candidate_units_filters(self):
        rows = export_rows(["2026-03-02", "2026-04-02"])
        rows[1]["low_cloud"] = ""
        rows.append(dict(rows[0], evaluation_id="200", location_id="9", days_ahead="1"))
        raw = ml.raw_index(rows)
        us = pr.candidate_units(rows, raw)
        self.assertEqual([u.eval_id for u in us], [100])


class MetaTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

    def test_404_is_not_available_and_success_prints_gap(self):
        meta = {"icon_eu": {"last_run_initialisation_time": 1763548800, "last_run_availability_time": 1763557200}}
        fake = MlFake(lambda *a: 1, meta=meta)
        client = make_client(self.tmp.name, fake)
        lines = pr.meta(client, MODELS)
        text = "\n".join(lines)
        self.assertIn("ukmo_uk_deterministic_2km", text)
        uk = [x for x in lines if x.startswith("ukmo_uk")][0]
        self.assertIn("not available", uk)
        icon = [x for x in lines if x.startswith("icon_eu")][0]
        self.assertIn("2.33 h", icon)
        self.assertEqual(client.weight_spent, 0)

    def test_dry_run_makes_no_call(self):
        fake = MlFake(lambda *a: 1)
        client = make_client(self.tmp.name, fake, dry_run=True)
        self.assertIn("dry run", "\n".join(pr.meta(client, MODELS)))
        self.assertEqual(fake.meta_urls, [])


class RetentionTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

    def test_months_candidates_and_fallback(self):
        def provider(model, var, la, lo, hour, url):
            if model == "gfs_global" and "run=2026-03" not in url:
                return None
            if model in ("gfs_global", "gfs025") and "run=2026-03" in url:
                return None
            return 20
        fake = MlFake(provider)
        client = make_client(self.tmp.name, fake)
        res = pr.retention(client, MODELS, 54.8, -1.4, "2026-11-19", "13:33", "15:58:01", D("2026-05-20T00:00"))
        months = res["models"]["ukmo_uk_deterministic_2km"]["months"]
        self.assertEqual(sorted(months), ["2026-02", "2026-03", "2026-04", "2026-05"])    # 15 Jun is in the future
        self.assertEqual(months["2026-03"]["run"], "2026-03-15T00:00")
        self.assertTrue(months["2026-02"]["served"])
        # gfs unserved under its primary id outside March, its fallback id answers
        self.assertEqual(res["models"]["gfs_global"]["months"]["2026-02"]["id"], "gfs025")
        self.assertTrue(res["models"]["gfs_global"]["months"]["2026-02"]["served"])
        # gfs unserved in March under both ids: reported
        self.assertFalse(res["models"]["gfs_global"]["months"]["2026-03"]["served"])
        cands = res["models"]["ukmo_uk_deterministic_2km"]["candidates"]
        self.assertEqual([c["label"] for c in cands], ["previous", "lead-fair", "next (not yet available)"])
        self.assertEqual([c["run"] for c in cands], ["2026-11-19T03:00", "2026-11-19T06:00", "2026-11-19T09:00"])
        text = "\n".join(pr.render_retention(res))
        self.assertIn("UNSERVED months (excluded from Phase 1): 2026-03", text)
        for url in fake.urls:
            self.assertEqual(parse_qs(urlsplit(url).query)["models"][0].count(","), 0)

    def test_cli_writes_json_and_stops_cleanly_on_budget(self):
        out = os.path.join(self.tmp.name, "out")
        fake = MlFake(lambda *a: 20)
        client = make_client(self.tmp.name + "/c", fake)
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = pr.main(["retention", "--lat", "54.8", "--lon", "-1.4", "--out", out], client=client,
                           now=D("2026-03-20T00:00"), base="/")
        self.assertEqual(code, 0)
        with open(os.path.join(out, "ml_retention.json")) as f:
            data = json.load(f)
        self.assertIn("icon_eu", data["models"])
        self.assertIn("weighted call(s) spent", buf.getvalue())
        self.assertIn("BEFORE and AFTER", buf.getvalue())
        broke = make_client(self.tmp.name + "/c2", fake, budget=3)
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = pr.main(["retention", "--lat", "54.8", "--lon", "-1.4", "--out", out], client=broke,
                           now=D("2026-11-20T00:00"), base="/")
        self.assertEqual(code, 2)
        self.assertIn("STOPPED", buf.getvalue())


class AlignEndToEndTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        dates = ["2026-%02d-%02d" % (m, d) for m in range(2, 8) for d in (4, 14, 24)]
        self.csv = os.path.join(self.tmp.name, "e.csv")
        write_export(self.csv, export_rows(dates, low=10, cone=10))
        self.out = os.path.join(self.tmp.name, "out")

    def run_main(self, provider, extra=(), budget=10 ** 6, dry=False):
        fake = MlFake(provider)
        client = make_client(self.tmp.name + "/cache", fake, budget=budget, dry_run=dry)
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = pr.main(["align", self.csv, "--out", self.out] + list(extra), client=client, base="/")
        return code, buf.getvalue(), fake, client

    def test_pass(self):
        code, text, fake, _ = self.run_main(lambda *a: 10)
        self.assertEqual(code, 0)
        self.assertIn("ALIGNMENT PASS", text)
        with open(os.path.join(self.out, "ml_align.md")) as f:
            self.assertIn("Primary rule", f.read())
        # the collection is 10:00; the UK 2 km conservative run is 03:00 (10:00 - 5.4 h, 3-hourly cycle); one request per unit (4 points, one chunk)
        self.assertEqual(len(fake.urls), 10)
        self.assertTrue(all(run_hour(u) == 3 for u in fake.urls))
        for u in fake.urls:
            self.assertEqual(len(parse_qs(urlsplit(u).query)["latitude"][0].split(",")), 4)

    def test_fail_then_diagnosis_picks_the_previous_run(self):
        def provider(model, var, la, lo, hour, url):
            return 80 if run_hour(url) == 3 else 10        # the 03:00 run disagrees, 00:00 matches production
        code, text, _, _ = self.run_main(provider)
        self.assertEqual(code, 0)
        with open(os.path.join(self.out, "ml_align.md")) as f:
            md = f.read()
        self.assertIn("One-shot diagnosis", md)
        self.assertIn("Best-fitting rule: **previous run on the cycle**", md)
        self.assertIn("Verdict: **PASS**", md)

    def test_fail_when_nothing_fits(self):
        code, text, _, _ = self.run_main(lambda *a: 90)
        self.assertEqual(code, 1)
        self.assertIn("ALIGNMENT FAIL", text)

    def test_dry_run_fetches_nothing(self):
        code, text, fake, client = self.run_main(lambda *a: 10, dry=True)
        self.assertEqual(code, 0)
        self.assertEqual(fake.urls, [])
        self.assertEqual(client.projected_weight, 40)
        self.assertIn("WOULD be spent", text)

    def test_budget_stop_exits_2(self):
        code, text, _, _ = self.run_main(lambda *a: 10, budget=5)
        self.assertEqual(code, 2)
        self.assertIn("STOPPED", text)

    def test_too_few_months_is_a_clean_error(self):
        write_export(self.csv, export_rows(["2026-03-%02d" % d for d in range(1, 15)]))
        code, text, fake, _ = self.run_main(lambda *a: 10)
        self.assertEqual(code, 1)
        self.assertIn("CANNOT SELECT UNITS", text)
        self.assertEqual(fake.urls, [])


class CaseTest(unittest.TestCase):
    def test_worked_example(self):
        with tempfile.TemporaryDirectory() as d:
            provider = lambda model, var, la, lo, hour, url: {"cloud_cover_low": 70, "cloud_cover_mid": 20,
                                                              "cloud_cover_high": 5}[var]
            fake = MlFake(provider)
            client = make_client(d, fake)
            lines = pr.case(client, MODELS, 54.8381965, -1.4466344, 236, "2026-11-19", "15:58:01", "13:33")
        text = "\n".join(lines)
        self.assertIn("L = max(observer low, floor-mean cone low) = 70", text)
        self.assertIn("slot 2026-11-19T15:00", text)
        self.assertEqual(text.count("L = "), 5)
        self.assertIn("descriptive role", text)
        # GFS: 13:33 - 5 h -> the 06:00 run
        self.assertTrue(any("run=2026-11-19T06:00" in u for u in fake.urls))

    def test_unserved_model_reported(self):
        with tempfile.TemporaryDirectory() as d:
            fake = MlFake(lambda model, var, la, lo, hour, url: None)
            lines = pr.case(make_client(d, fake), MODELS, 54.8, -1.4, 236, "2026-11-19", "15:58:01", "13:33")
        self.assertTrue(all("not served" in x for x in lines[3:]))


class PathConfinementTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base = os.path.realpath(self.tmp.name)
        self.models = os.path.join(self.base, "m.json")
        with open(ml.DEFAULT_MODELS_PATH) as f, open(self.models, "w") as g:
            g.write(f.read())
        self.csv = os.path.join(self.base, "e.csv")
        write_export(self.csv, export_rows(["2026-03-02"]))
        self.fake = MlFake(lambda *a: 10)

    def run_main(self, argv, base=None):
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = pr.main(argv, client=make_client(os.path.join(self.base, "c"), self.fake), base=base or self.base)
        return code, buf.getvalue()

    def args(self, **over):
        d = {"--models": self.models, "--out": os.path.join(self.base, "out"), "--cache": os.path.join(self.base, "c")}
        d.update(over)
        return ["meta"] + [x for kv in d.items() for x in kv]

    def test_inside_base_is_accepted(self):
        code, _ = self.run_main(self.args())
        self.assertEqual(code, 0)

    def test_defaults_are_accepted(self):
        for p in (ml.DEFAULT_MODELS_PATH, mc.DEFAULT_CACHE, os.path.join(pr.HERE, "out")):
            self.assertEqual(ml.safe_path(p, ml.SCRIPTS_BASE), os.path.realpath(p))
        code, text = self.run_main(["meta", "--dry-run"], base=ml.SCRIPTS_BASE)
        self.assertEqual(code, 0, text)

    def test_outside_base_refused_for_each_path(self):
        outside = tempfile.mkdtemp()
        self.addCleanup(os.rmdir, outside)
        for opt in ("--models", "--out", "--cache"):
            code, text = self.run_main(self.args(**{opt: os.path.join(outside, "x.json")}))
            self.assertEqual(code, 2, opt)
            self.assertIn("REFUSING PATH", text)
        code, text = self.run_main(["align", os.path.join(outside, "e.csv")])
        self.assertEqual(code, 2)
        self.assertEqual(self.fake.urls, [])

    def test_symlink_escape_refused(self):
        outside = tempfile.mkdtemp()
        self.addCleanup(os.rmdir, outside)
        link = os.path.join(self.base, "link")
        os.symlink(outside, link)
        self.addCleanup(os.unlink, link)
        code, text = self.run_main(self.args(**{"--out": os.path.join(link, "o")}))
        self.assertEqual(code, 2)
        self.assertIn("REFUSING PATH", text)
        with self.assertRaises(ValueError):
            ml.load_models(os.path.join(link, "m.json"), self.base)

    def test_wrong_suffix_and_missing_file_refused(self):
        txt = os.path.join(self.base, "m.txt")
        open(txt, "w").close()
        self.assertEqual(self.run_main(self.args(**{"--models": txt}))[0], 2)
        self.assertEqual(self.run_main(self.args(**{"--models": os.path.join(self.base, "none.json")}))[0], 2)
        self.assertEqual(self.run_main(["align", os.path.join(self.base, "none.csv")])[0], 2)
        self.assertEqual(self.run_main(["align", self.models])[0], 2)           # a .json where .csv is required
        with self.assertRaises(ValueError):
            ml.load_models(txt, self.base)

    def test_write_rechecks_final_path(self):
        with self.assertRaises(ValueError):
            pr._write(os.path.join(self.base, "out"), "../escape.md", "x")
        self.assertTrue(os.path.isfile(pr._write(os.path.join(self.base, "out"), "ok.md", "x")))


if __name__ == "__main__":
    unittest.main()
