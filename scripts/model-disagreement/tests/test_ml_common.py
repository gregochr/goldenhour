import inspect
import json
import os
import tempfile
import unittest
from datetime import datetime
from urllib.parse import parse_qs, urlsplit

import ml_fake  # noqa: F401  (sets sys.path first)
import md_common as mc
import ml_common as ml
from ml_fake import MlFake, make_client

om = mc.om
D = datetime.fromisoformat

UK = {"id": "uk", "role": "align", "run_hours": list(range(24)), "latency_h": 2, "max_forecast_h": 54,
      "fallback_ids": [], "verified": False}
GFS = {"id": "gfs", "role": "voter", "run_hours": [0, 6, 12, 18], "latency_h": 4, "max_forecast_h": 384,
       "fallback_ids": [], "verified": False}
COLLECTION = D("2026-11-19T13:33:00")
SLOT = D("2026-11-19T15:00:00")


class LeadFairTest(unittest.TestCase):
    def test_conservative_latency_adds_one_hour(self):
        self.assertEqual(ml.conservative_latency_h(UK), 3)
        self.assertEqual(ml.conservative_latency_h(GFS), 5)

    def test_latest_run_honouring_latency(self):
        # 13:33 - 3 h = 10:33 -> the 10:00 run (hourly cycle); GFS 13:33 - 5 h = 08:33 -> 06:00
        self.assertEqual(ml.lead_fair_run(UK, COLLECTION, SLOT), D("2026-11-19T10:00"))
        self.assertEqual(ml.lead_fair_run(GFS, COLLECTION, SLOT), D("2026-11-19T06:00"))

    def test_run_exactly_at_latency_qualifies(self):
        self.assertEqual(ml.lead_fair_run(UK, D("2026-11-19T13:00:00"), SLOT), D("2026-11-19T10:00"))

    def test_run_ending_before_the_slot_is_skipped(self):
        short = dict(GFS, max_forecast_h=6)          # 06:00 + 6 h = 12:00 < 15:00
        self.assertIsNone(ml.lead_fair_run(short, COLLECTION, SLOT))
        ok = dict(GFS, max_forecast_h=9)             # 06:00 + 9 h = 15:00 covers the slot
        self.assertEqual(ml.lead_fair_run(ok, COLLECTION, SLOT), D("2026-11-19T06:00"))

    def test_none_when_nothing_qualifies_within_max_lead(self):
        self.assertIsNone(ml.lead_fair_run(GFS, COLLECTION, SLOT, max_lead_h=6))     # 06:00 is 7.5 h back
        self.assertIsNotNone(ml.lead_fair_run(GFS, COLLECTION, SLOT, max_lead_h=8))

    def test_served_runs_restriction(self):
        served = [D("2026-11-19T09:00"), D("2026-11-19T08:00")]
        self.assertEqual(ml.lead_fair_run(UK, COLLECTION, SLOT, served_runs=served), D("2026-11-19T09:00"))
        self.assertEqual(ml.lead_fair_run(GFS, COLLECTION, SLOT, served_runs=[D("2026-11-19T00:00")]),
                         D("2026-11-19T00:00"))
        self.assertIsNone(ml.lead_fair_run(UK, COLLECTION, SLOT, served_runs=[]))
        # a served run that is too fresh for the latency is still not eligible
        self.assertIsNone(ml.lead_fair_run(GFS, COLLECTION, SLOT, served_runs=[D("2026-11-19T12:00")], max_lead_h=12))

    def test_adjacent_run_on_the_cycle(self):
        self.assertEqual(ml.adjacent_run(GFS, D("2026-11-19T06:00"), -1), D("2026-11-19T00:00"))
        self.assertEqual(ml.adjacent_run(GFS, D("2026-11-19T06:00"), 1), D("2026-11-19T12:00"))
        self.assertEqual(ml.adjacent_run(GFS, D("2026-11-19T00:00"), -1), D("2026-11-18T18:00"))


class LValueTest(unittest.TestCase):
    def test_floor_mean_max_and_none(self):
        self.assertEqual(ml.l_value(10, [49, 2, 73]), 41)          # 124 // 3 = 41 beats 10
        self.assertEqual(ml.l_value(73, [49, 2, 73]), 73)          # the observer wins
        self.assertEqual(ml.l_value(0, [1, 1, 0]), 0)              # floor, not round
        self.assertIsNone(ml.l_value(None, [1, 2, 3]))
        self.assertIsNone(ml.l_value(5, [1, None, 3]))
        self.assertIsNone(ml.l_value(5, []))


class UrlAndClientTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.fake = MlFake(lambda model, var, la, lo, hour, url: 42)
        self.client = make_client(self.tmp.name, self.fake)
        self.coords = [(54.8 + i * 0.01, -1.5) for i in range(5)]

    def test_url_shape_and_fixed_order(self):
        u = ml.single_runs_url("m", "2026-11-19T10:00", [(54.8, -1.5)], ["b", "a", "b"], 2)
        self.assertTrue(u.startswith(ml.SINGLE_RUNS_HOST + "?latitude=54.8000&longitude=-1.5000&hourly=a,b&models=m&run="))
        self.assertTrue(u.endswith("&run=2026-11-19T10:00&forecast_days=2&timezone=UTC"))

    def test_cache_urls_identical_however_grouped_and_repeat_is_free(self):
        a = self.client.get("m", "2026-11-19T10:00", self.coords, ["cloud_cover_low", "cloud_cover_mid"], 1)
        self.assertEqual(len(self.fake.urls), 1)
        # different grouping, order, variable order and datetime run: every node is a cache hit
        b = self.client.get("m", D("2026-11-19T10:00"), list(reversed(self.coords[1:4])),
                            ["cloud_cover_mid", "cloud_cover_low"], 1)
        self.assertEqual(len(self.fake.urls), 1)
        self.assertEqual(len(b), 3)
        self.assertEqual(a[2].value("2026-11-19T12:00", "cloud_cover_low"), 42)
        # the files on disk are keyed by the single-coordinate URL
        for c in self.coords:
            url = ml.single_runs_url("m", "2026-11-19T10:00", [c], ["cloud_cover_low", "cloud_cover_mid"], 1)
            self.assertTrue(self.client.is_cached(url))
        self.assertEqual(self.client.cache_hits, 3)

    def test_requests_carry_run_and_one_model_never_in_models(self):
        self.client.get("icon_d2", "2026-11-19T09:00", self.coords[:1], ["cloud_cover_low"], 2)
        q = parse_qs(urlsplit(self.fake.urls[0]).query)
        self.assertEqual(q["models"], ["icon_d2"])
        self.assertEqual(q["run"], ["2026-11-19T09:00"])
        self.assertEqual(q["forecast_days"], ["2"])
        self.assertEqual(q["timezone"], ["UTC"])
        self.assertEqual(urlsplit(self.fake.urls[0]).netloc, "single-runs-api.open-meteo.com")

    def test_chunks_at_20(self):
        coords = [(50 + i * 0.01, -1.5) for i in range(45)]
        pts = self.client.get("m", "2026-11-19T10:00", coords, ["cloud_cover_low"], 1)
        self.assertEqual(len(pts), 45)
        sizes = [len(parse_qs(urlsplit(u).query)["latitude"][0].split(",")) for u in self.fake.urls]
        self.assertEqual(sizes, [20, 20, 5])
        self.assertEqual(self.client.weight_spent, 45)          # one weighted call per coordinate

    def test_dry_run_fetches_nothing_and_projects_weight(self):
        client = make_client(self.tmp.name + "/dry", self.fake, dry_run=True)
        pts = client.get("m", "2026-11-19T10:00", self.coords, ["cloud_cover_low"], 1)
        self.assertEqual(len(pts), 5)
        self.assertEqual(self.fake.urls, [])
        self.assertEqual(client.projected_weight, 5)

    def test_all_null_node_is_not_cached(self):
        fake = MlFake(lambda *a: None)
        client = make_client(self.tmp.name + "/null", fake)
        pts = client.get("m", "2026-11-19T10:00", self.coords[:1], ["cloud_cover_low"], 1)
        self.assertFalse(pts[0].served("cloud_cover_low"))
        self.assertEqual(client.uncached_nodes, 1)

    def test_unserved_model_falls_back(self):
        fake = MlFake(lambda model, var, la, lo, hour, url: None if model == "icon_d2" else 7)
        client = make_client(self.tmp.name + "/fb", fake)
        cfg = dict(GFS, id="icon_d2", fallback_ids=["icon_eu"])
        mid, pts, note = ml.get_with_fallback(client, cfg, "2026-11-19T09:00", self.coords[:1], ["cloud_cover_low"], 1)
        self.assertEqual(mid, "icon_eu")
        self.assertIn("icon_d2: not served", note)
        self.assertEqual(pts[0].value("2026-11-19T12:00", "cloud_cover_low"), 7)
        none_cfg = dict(GFS, id="icon_d2", fallback_ids=[])
        mid, pts, note = ml.get_with_fallback(client, none_cfg, "2026-11-19T09:00", self.coords[:1], ["cloud_cover_low"], 1)
        self.assertIsNone(mid)
        self.assertEqual(pts, [])


class ParentHelperPinTest(unittest.TestCase):
    """SingleRunsClient reuses private helpers of P1's openmeteo.Client. If P1 renames or re-signs one, fail here."""

    def names(self, fn):
        return list(inspect.signature(fn).parameters)

    def test_private_helpers_and_signatures(self):
        C = om.Client
        self.assertEqual(self.names(C._cache_read_url), ["self", "url"])
        self.assertEqual(self.names(C._cache_write_url), ["self", "url", "node", "end", "kind"])
        self.assertEqual(self.names(C._live), ["self", "url", "w"])
        self.assertEqual(self.names(C.is_cached), ["self", "url"])
        self.assertEqual(self.names(om.node_cacheable), ["node", "hourly"])
        self.assertEqual(self.names(om.weight), ["n_locations", "n_vars", "n_days"])
        self.assertEqual(self.names(om.round_coord), ["lat", "lon"])
        self.assertEqual(self.names(om.parse_point), ["node"])
        self.assertEqual(self.names(om.atomic_write), ["path", "text"])
        for attr in ("cache_hits", "uncached_nodes", "projected_weight", "projected_requests", "weight_spent", "dry_run"):
            self.assertTrue(hasattr(om.Client("/tmp/ml-pin-cache-" + str(os.getpid())), attr), attr)
        self.assertEqual(om.MAX_COORDS, 20)
        self.assertTrue(isinstance(om.SNAP_TOL, float))

    def test_client_overrides_only_get(self):
        self.assertEqual(self.names(ml.SingleRunsClient.get),
                         ["self", "model", "run", "coords", "hourly", "forecast_days"])
        self.assertIs(ml.SingleRunsClient._live, om.Client._live)
        self.assertIs(ml.SingleRunsClient._cache_read_url, om.Client._cache_read_url)


class LoadModelsTest(unittest.TestCase):
    def write(self, doc):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        p = os.path.join(d.name, "m.json")
        with open(p, "w") as f:
            json.dump(doc, f)
        return p

    def good(self):
        return {"models": {"a": {"role": "align", "run_hours": [3, 0], "latency_h": 2, "verified": False},
                           "b": {"role": "voter", "run_hours": [0], "latency_h": 1, "verified": True,
                                 "fallback_ids": ["b2"], "max_forecast_h": 48}}}

    def test_shipped_file_loads_verified(self):
        models = ml.load_models()
        self.assertEqual(set(models), {"ukmo_uk_deterministic_2km", "icon_eu", "meteofrance_arpege_europe",
                                       "gfs_global", "ecmwf_ifs025"})
        self.assertTrue(all(c["verified"] for c in models.values()))
        self.assertEqual(models["ecmwf_ifs025"]["role"], "descriptive")
        self.assertEqual(models["ukmo_uk_deterministic_2km"]["role"], "align")
        self.assertEqual(models["ukmo_uk_deterministic_2km"]["run_hours"], [0, 3, 6, 9, 12, 15, 18, 21])
        self.assertEqual(models["ukmo_uk_deterministic_2km"]["latency_h"], 4.4)
        self.assertEqual(models["gfs_global"]["run_hours"], [0, 6, 12, 18])
        self.assertEqual(sorted(m for m, c in models.items() if c["role"] == "voter"),
                         ["gfs_global", "icon_eu", "meteofrance_arpege_europe"])

    def test_valid(self):
        m = ml.load_models(self.write(self.good()), base="/")
        self.assertEqual(m["a"]["run_hours"], [0, 3])
        self.assertEqual(ml.model_ids(m["b"]), ["b", "b2"])

    def test_rejections(self):
        def bad(mutate):
            doc = self.good()
            mutate(doc["models"])
            with self.assertRaises(ValueError):
                ml.load_models(self.write(doc), base="/")
        bad(lambda m: m["a"].update(role="boss"))
        bad(lambda m: m["a"].update(run_hours=[]))
        bad(lambda m: m["a"].update(run_hours=[24]))
        bad(lambda m: m["a"].update(latency_h=-1))
        bad(lambda m: m["a"].update(latency_h="2"))
        bad(lambda m: m["a"].update(max_forecast_h=0))
        bad(lambda m: m["a"].update(fallback_ids="x"))
        bad(lambda m: m["a"].pop("verified"))
        bad(lambda m: m["b"].update(role="align"))       # two align models
        bad(lambda m: m["a"].update(role="voter"))       # no align model
        with self.assertRaises(ValueError):
            ml.load_models(self.write({"models": {}}), base="/")
        with self.assertRaises(ValueError):
            ml.load_models(self.write([]), base="/")


class RawIndexTest(unittest.TestCase):
    def test_columns_kept(self):
        from helpers import raw_row
        r = raw_row(7, low=8, low_cloud=5, loc_lat="54.8", loc_lon="-1.4", cv_observer_low_cloud=100,
                    cv_horizon_low_cloud=82, solar_trend_earliest_low_cloud=69, upwind_current_low_cloud=12)
        idx = ml.raw_index([r, {"evaluation_id": "x"}, {}])
        self.assertEqual(list(idx), [7])
        row = idx[7]
        self.assertEqual((row.low_cloud, row.solar_low_cloud), (5, 8))
        self.assertEqual((row.lat, row.lon, row.azimuth_deg), (54.8, -1.4, 255.7))
        self.assertEqual((row.cv_observer_low_cloud, row.cv_horizon_low_cloud), (100, 82))
        self.assertEqual((row.solar_trend_earliest_low_cloud, row.upwind_current_low_cloud), (69, 12))
        self.assertEqual(row.forecast_run_at, D("2026-03-02T10:00:00"))
        self.assertEqual(row.solar_event_time, D("2026-03-02T18:10:00"))

    def test_load_raw_index_from_csv(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "e.csv")
            ml_fake.write_export(p, ml_fake.export_rows(["2026-03-02", "2026-04-02"]))
            idx = ml.load_raw_index(p)
        self.assertEqual(sorted(idx), [100, 101])
        self.assertEqual(idx[100].low_cloud, 10)


if __name__ == "__main__":
    unittest.main()
