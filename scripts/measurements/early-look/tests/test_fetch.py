"""Request batching, costs, cache resume and stop behaviour, with a stubbed opener (no network)."""
import json
import os
import shutil
import sys
import tempfile
import unittest
from datetime import date
from urllib.parse import parse_qs, urlsplit

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

import fetch  # noqa: E402


class Opener:
    def __init__(self, plan=None, headers=None):
        self.urls, self.plan, self.headers = [], list(plan or []), headers or {}

    def __call__(self, url):
        self.urls.append(url)
        step = self.plan.pop(0) if self.plan else None
        if isinstance(step, Exception):
            raise step
        if step:
            return step[0], self.headers, json.dumps(step[1])
        n = len(parse_qs(urlsplit(url).query)["latitude"][0].split(","))
        node = {"hourly": {"time": []}}
        return 200, self.headers, json.dumps(node if n == 1 else [node] * n)


class Planning(unittest.TestCase):
    def test_full_plan(self):
        reqs = fetch.plan_requests()
        early = [r for r in reqs if r["kind"] == "early"]
        self.assertEqual(len(early), 131)
        self.assertEqual({len(r["coords"]) for r in early}, {28})
        self.assertIn("run=2026-04-02T00:00", early[0]["url"])
        self.assertIn("forecast_days=7", early[0]["url"])
        self.assertTrue(all(r["cost"] <= 300 for r in reqs))
        for kind in ("a", "b"):
            coords = [c for r in reqs if r["kind"] == kind for c in r["coords"]]
            self.assertEqual(coords, fetch.outcome_coords())
        self.assertLess(sum(r["cost"] for r in reqs), fetch.MAX_COST_DEFAULT)
        for c in fetch.outcome_coords()[20:]:
            self.assertEqual((c[0] * 4) % 1, 0)

    def test_cost(self):
        self.assertEqual(fetch.estimate_cost(28, 6, 7), 28)
        self.assertEqual(fetch.estimate_cost(10, 20, 28), 40)


class Resume(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.reqs = fetch.plan_requests(date(2026, 6, 1), date(2026, 6, 11))
        self.sleeps = []
        self.now = [0.0]

    def tearDown(self):
        shutil.rmtree(self.dir)

    def fetcher(self, opener, **kw):
        def sleep(s):
            self.sleeps.append(s)
            self.now[0] += s
        return fetch.Fetcher(self.dir, opener=opener, sleep=sleep, clock=lambda: self.now[0],
                             log=lambda *_: None, **kw)

    def test_resume_never_refetches(self):
        first = Opener([None, None, (429, {"error": True, "reason": "Minutely API request limit exceeded"})])
        with self.assertRaises(fetch.Stop):
            self.fetcher(first).run(self.reqs)
        second = Opener()
        self.fetcher(second).run(self.reqs)
        self.assertEqual(len(second.urls), len(self.reqs) - 2)
        third = Opener()
        self.assertEqual(self.fetcher(third).run(self.reqs), (0, 0))
        self.assertEqual(third.urls, [])
        self.assertFalse([n for n in os.listdir(self.dir) if n.endswith(".tmp")])

    def test_daily_limit_on_200_stops(self):
        o = Opener([(200, {"error": True, "reason": "Daily API request limit exceeded."})])
        with self.assertRaises(fetch.Stop):
            self.fetcher(o).run(self.reqs)
        self.assertEqual(os.listdir(self.dir), [])

    def test_retries_then_succeeds_and_gives_up(self):
        o = Opener([(503, {}), OSError("timed out"), (502, {})])
        self.assertEqual(self.fetcher(o).run(self.reqs)[0], len(self.reqs))
        self.assertEqual(len(o.urls), len(self.reqs) + 3)
        shutil.rmtree(self.dir)
        os.mkdir(self.dir)
        bad = Opener([(503, {})] * 4)
        with self.assertRaises(fetch.Stop):
            self.fetcher(bad).run(self.reqs)
        self.assertEqual(len(bad.urls), 4)

    def test_not_available_is_cached_and_counted(self):
        o = Opener([(400, {"error": True, "reason": "Model run is not available"})])
        self.assertEqual(self.fetcher(o).run(self.reqs), (len(self.reqs), 1))
        self.assertEqual(self.fetcher(Opener()).run(self.reqs), (0, 1))

    def test_other_error_stops(self):
        with self.assertRaises(fetch.Stop):
            self.fetcher(Opener([(400, {"error": True, "reason": "bad variable"})])).run(self.reqs)

    def test_max_cost(self):
        o = Opener()
        with self.assertRaises(fetch.Stop):
            self.fetcher(o, max_cost=60).run(self.reqs)
        self.assertEqual(len(o.urls), 2)

    def test_header_cost_and_pacing(self):
        o = Opener(headers={"X-RateLimit-Cost": "200"})
        self.fetcher(o, max_cost=10 ** 6).run(self.reqs[:4])
        self.assertEqual(fetch.spent_cost(self.dir), 800)
        self.assertTrue(self.sleeps)

    def test_low_remaining_sleeps(self):
        o = Opener(headers={"X-RateLimit-Remaining": "59"})
        self.fetcher(o).run(self.reqs[:1])
        self.assertEqual(self.sleeps, [60.0])

    def test_cache_must_be_outside_repo(self):
        self.assertTrue(fetch.inside_repo(os.path.join(fetch.HERE, "cache")))
        self.assertFalse(fetch.inside_repo(self.dir))


if __name__ == "__main__":
    unittest.main()
