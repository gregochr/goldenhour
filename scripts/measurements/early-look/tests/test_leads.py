"""Lead-day low-cloud gap: hand-worked arithmetic, missing values, the reference and main's folders."""
import json
import os
import shutil
import sys
import tempfile
import unittest
from datetime import date, timedelta
from unittest import mock

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

import fetch  # noqa: E402
import leads  # noqa: E402
import score  # noqa: E402

POINT = (55.0, -1.5)
REGIONS = {"Testland": [POINT]}
START = date(2026, 6, 1)


def hourly(values_by_day):
    """An hourly block holding each day's value at that day's two event hours."""
    times, lows = [], []
    for day, value in values_by_day.items():
        for event in fetch.EVENTS:
            times.append(leads.event_stamp(POINT, day, event))
            lows.append(value)
    return {"time": times, "cloud_cover_low": lows}


def days(*values):
    return {START + timedelta(days=i): v for i, v in enumerate(values)}


def data(forecast, same_day, era5, runs=(START,)):
    return score.Data({r: {POINT: score.Series(hourly(forecast))} for r in runs},
                      {POINT: score.Series(hourly(same_day))}, {POINT: score.Series(hourly(era5))})


class Patched(unittest.TestCase):
    def setUp(self):
        patch = mock.patch.object(fetch, "REGIONS", REGIONS)
        patch.start()
        self.addCleanup(patch.stop)


class Arithmetic(Patched):
    def test_hand_worked_gap_by_lead(self):
        d = data(days(10, 20, 30, 40, 50, 60, 70), days(12, 20, 27, 40, 50, 60, 70),
                 days(0, 50, 30, 45, 10, 60, 100))
        out = leads.analyse(d, [START], START, START + timedelta(days=6), draws=5)
        self.assertEqual([r["vs_era5"]["value"] for r in out["leads"]], [10, 30, 0, 5, 40, 0, 30])
        self.assertEqual([r["vs_same_day"]["value"] for r in out["leads"]], [2, 0, 3, 0, 0, 0, 0])
        self.assertEqual(out["leads"][0]["vs_era5"]["pairs"], 2)
        self.assertEqual(out["steps"][3]["vs_era5"]["value"], 35)
        self.assertEqual(out["steps"][-1]["vs_era5"]["value"], 25)

    def test_missing_values_skip_that_pair_only_and_are_counted(self):
        d = data(days(10, None, 30, 40, 50, 60, 70), days(None, 20, 30, 40, 50, 60, 70),
                 days(0, 20, None, 40, 50, 60, 70))
        out = leads.analyse(d, [START], START, START + timedelta(days=6), draws=5)
        first, second, third = out["leads"][:3]
        self.assertEqual((first["vs_era5"]["value"], first["vs_era5"]["skipped"]), (10, 0))
        self.assertEqual((first["vs_same_day"]["value"], first["vs_same_day"]["skipped"]), (None, 2))
        self.assertIsNone(first["vs_same_day"]["ci95"])
        self.assertIsNone(first["vs_same_day"]["rounded"])
        self.assertEqual((second["vs_era5"]["pairs"], second["vs_era5"]["skipped"]), (0, 2))
        self.assertEqual((third["vs_era5"]["skipped"], third["vs_same_day"]["value"]), (2, 0))

    def test_rounding_is_half_up(self):
        self.assertEqual([leads.rounded(x) for x in (25.5, 24.4999, 42.0, None)], [26, 24, 42, None])


class Reference(Patched):
    def test_uses_every_other_day_of_the_month_and_never_the_day_itself(self):
        # Forecast equals ERA5 each day, so including the day itself would pull the mean below 40.
        values = days(0, 20, 60)
        t = leads.reference(data(values, values, values), START, START + timedelta(days=2))
        self.assertEqual(t.mean(), 40)
        self.assertEqual(t.pairs, 6 * len(fetch.EVENTS))

    def test_months_are_not_mixed(self):
        june, july = date(2026, 6, 30), date(2026, 7, 1)
        values = {june - timedelta(days=1): 10, june: 30, july: 90}
        t = leads.reference(data(values, values, values), june - timedelta(days=1), july)
        self.assertEqual(t.mean(), 20)


class Bootstrap(Patched):
    def test_blocks_are_consecutive_runs_and_full_length(self):
        for picks in leads.block_draws(10, draws=20):
            self.assertEqual(len(picks), 10)
            for start in (0, 4):
                block = picks[start:start + 4]
                self.assertEqual(block, list(range(block[0], block[0] + 4)))

    def test_deterministic(self):
        runs = [START + timedelta(days=2 * i) for i in range(8)]
        values = {START + timedelta(days=i): (i * 37) % 100 for i in range(22)}
        other = {START + timedelta(days=i): (i * 53) % 100 for i in range(22)}
        d = data(values, values, other, runs)
        end = START + timedelta(days=21)
        first = leads.analyse(d, runs, START, end, draws=30)
        self.assertEqual(first, leads.analyse(d, runs, START, end, draws=30))
        low, high = first["leads"][0]["vs_era5"]["ci95"]
        self.assertLess(low, high)


def sample(fc, a, b, lead=4, region=score.SCREEN):
    return score.Sample(START, lead, region, fetch.EVENTS[0], fc, None, None, a, b, None)


class Hint(unittest.TestCase):
    def test_hand_worked_counts_by_word_and_overall(self):
        out = leads.hint_counts([
            sample(0, 0, 1, lead=4), sample(0, 2, 0, lead=5), sample(0, 0, 0, lead=6),
            sample(1, 1, 2, lead=4), sample(1, 0, 1, lead=5),
            sample(2, 2, 2, lead=6),
        ])
        self.assertEqual(out["leads"], [4, 5, 6])
        self.assertEqual(out["overall"], {"shown": 6, "held_final_forecast": 4, "held_era5": 4})
        self.assertEqual(out["words"], {
            "Promising": {"shown": 3, "held_final_forecast": 2, "held_era5": 2},
            "Unclear": {"shown": 2, "held_final_forecast": 1, "held_era5": 1},
            "Grim": {"shown": 1, "held_final_forecast": 1, "held_era5": 1},
        })

    def test_missing_values_other_leads_and_regions_are_left_out(self):
        out = leads.hint_counts([
            sample(0, 0, 0),
            sample(None, 0, 0), sample(0, None, 0), sample(0, 0, None),
            sample(0, 0, 0, lead=3), sample(0, 0, 0, lead=7),
            sample(0, 0, 0, region="Testland"),
        ])
        one = {"shown": 1, "held_final_forecast": 1, "held_era5": 1}
        none = {"shown": 0, "held_final_forecast": 0, "held_era5": 0}
        self.assertEqual(out["overall"], one)
        self.assertEqual(out["words"], {"Promising": one, "Unclear": none, "Grim": none})


class Main(Patched):
    def test_reads_the_cache_folder_and_writes_the_out_folder(self):
        root = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, root)
        cache, out = os.path.join(root, "cache"), os.path.join(root, "out")
        os.makedirs(cache)
        requests = []
        for kind, tag, values in (("early", START.isoformat(), days(*[30] * 7)),
                                  ("a", "00", days(*[40] * 7)), ("b", "00", days(*[10] * 7))):
            name = "%s_%s.json" % (kind, tag)
            requests.append({"kind": kind, "tag": tag, "file": name, "coords": [list(POINT)]})
            with open(os.path.join(cache, name), "w") as f:
                json.dump({"missing": False, "response": [{"hourly": hourly(values)}]}, f)
        with mock.patch.object(fetch, "CACHE_DIR", cache), mock.patch.object(fetch, "OUT_DIR", out), \
                mock.patch.object(fetch, "START", START), \
                mock.patch.object(fetch, "END", START + timedelta(days=6)), \
                mock.patch.object(fetch, "plan_requests", return_value=requests), \
                mock.patch.object(fetch, "run_dates", return_value=[START]):
            self.assertEqual(leads.main([]), 0)
        with open(os.path.join(out, "by-day.json")) as f:
            doc = json.load(f)
        self.assertEqual(doc["runs"], ["2026-06-01"])
        self.assertEqual(doc["target_dates"], ["2026-06-01", "2026-06-07"])
        self.assertEqual(doc["leads"][4]["vs_era5"]["value"], 20)
        self.assertEqual(doc["leads"][4]["vs_same_day"]["value"], 10)
        self.assertEqual(doc["reference_vs_era5"]["value"], 30)
        self.assertEqual(doc["hint"]["overall"]["shown"], 0)  # one region, so no screen answer


if __name__ == "__main__":
    unittest.main()
