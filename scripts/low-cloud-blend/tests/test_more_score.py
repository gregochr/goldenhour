import builtins
import contextlib
import gzip
import io
import json
import os
import random
import sys
import tempfile
import unittest
from datetime import date
from unittest import mock

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), os.pardir))

import common  # noqa: E402
import cone_common as cc  # noqa: E402
import cone_observe  # noqa: E402
import fresh  # noqa: E402
import more_common as mc  # noqa: E402
import more_score as ms  # noqa: E402

IDENTITY = {"cone": list(range(101)), "far": list(range(101))}
LOOKS = {"sunrise": ["overnight", "evening"], "sunset": ["afternoon", "overnight", "evening"]}


class MeanTest(unittest.TestCase):
    def test_halves_round_up_for_any_count(self):
        self.assertEqual(2, int(ms.mean([1, 2, 2, 2])))  # 1.75
        self.assertEqual(1, int(ms.mean([0, 1])))  # 0.5
        self.assertEqual(3, int(ms.mean([2, 2, 3, 3, 3])))  # 2.6
        self.assertEqual(2, int(ms.mean([2, 2, 2, 2, 2, 3])))  # 2.17
        self.assertEqual(3, int(ms.mean([2, 2, 2, 3, 3, 3])))  # 2.5

    def test_equals_part_a_at_four_models(self):
        values = np.random.default_rng(1).integers(0, 101, size=(5000, 4))
        np.testing.assert_array_equal(cc.blend_point(values), ms.mean(values))

    def test_candidates_are_the_plans(self):
        self.assertEqual(["ukmo", "icon", "arpege", "ecmwf"], ms.NOW)
        self.assertEqual(["ukmo", "icon", "arpege", "ecmwf9"], ms.CANDIDATES["A"])
        self.assertEqual(ms.NOW + ["dmi"], ms.CANDIDATES["B"])
        self.assertEqual(ms.NOW + ["aifs"], ms.CANDIDATES["C"])
        self.assertEqual(ms.CANDIDATES["A"] + ["dmi"], ms.CANDIDATES["D"])
        self.assertEqual(ms.CANDIDATES["A"] + ["dmi", "aifs"], ms.CANDIDATES["E"])
        self.assertNotIn("aigfs", ms.NEEDED)


def counts(now=(1000, 900), **given):
    """Every candidate drops on both counts unless given."""
    return {"Now": now, **{c: given.get(c, (now[0], now[1])) for c in "ABCDE"}}


class DecideTest(unittest.TestCase):
    def test_a_cut_under_three_per_cent_drops(self):
        chosen, dropped, _ = ms.decide(counts(A=(971, 800)))
        self.assertIsNone(chosen)
        self.assertEqual(["fewer than 3% fewer wrong calls"], dropped["A"])
        self.assertEqual("A", ms.decide(counts(A=(970, 800)))[0])  # exactly 3% stays

    def test_no_fewer_in_rescue_form_drops(self):
        chosen, dropped, _ = ms.decide(counts(A=(800, 900)))
        self.assertIsNone(chosen)
        self.assertEqual(["no fewer in rescue form"], dropped["A"])
        self.assertEqual("A", ms.decide(counts(A=(800, 899)))[0])

    def test_none_left(self):
        chosen, dropped, steps = ms.decide(counts())
        self.assertIsNone(chosen)
        self.assertEqual(set("ABCDE"), set(dropped))
        self.assertEqual(["no gain worth its cost was shown"], steps)

    def test_a_bigger_size_needs_98_per_cent_of_the_holder(self):
        self.assertEqual("A", ms.decide(counts(A=(970, 800), B=(951, 800)))[0])
        self.assertEqual("B", ms.decide(counts(A=(970, 800), B=(950, 800)))[0])
        self.assertEqual("B", ms.decide(counts(A=(950, 800), B=(931, 800)))[0])  # exactly 98%
        self.assertEqual("A", ms.decide(counts(A=(950, 800), B=(932, 800)))[0])

    def test_the_step_is_against_the_holder_not_the_size_below(self):
        # B does not replace A; E is within 98% of A but not of B
        self.assertEqual("E", ms.decide(counts(A=(970, 800), B=(960, 800), E=(950, 800)))[0])
        # D replaces A; E beats A by 2% but not D
        self.assertEqual("D", ms.decide(counts(A=(970, 800), D=(900, 800), E=(890, 800)))[0])

    def test_a_tie_goes_to_the_earlier_letter(self):
        self.assertEqual("B", ms.decide(counts(B=(900, 800), C=(900, 800), D=(900, 800)))[0])

    def test_the_best_of_a_size_and_the_smallest_size_left(self):
        self.assertEqual("C", ms.decide(counts(B=(940, 800), C=(930, 800), E=(920, 800)))[0])

    def test_a_dropped_candidate_cannot_be_chosen_however_good(self):
        self.assertEqual("A", ms.decide(counts(A=(970, 800), E=(100, 900)))[0])


def row(models, values, station="S0", day="2026-11-20", event="sunrise", look="evening"):
    out = {"station": station, "date": day, "event": event, "look": look, "event_hour": "", "look_time": ""}
    for m in models:
        v = values.get(m, 0)
        v = [v] * 4 if not isinstance(v, list) else v
        out.update({f"{m}_{p}": str(x) for p, x in zip(cc.POINTS, v)})
        out[f"{m}_run"] = ""
    return out


class RescueTest(unittest.TestCase):
    def test_stood_down_only_if_both_say_so(self):
        own, new = np.array([61, 61, 60, 60]), np.array([61, 60, 61, 60])
        self.assertEqual([True, False, False, False], ms.rescue(own, new).tolist())

    def test_calls_changed_in_both_forms(self):
        own = np.array([90, 90, 10, 10])
        now = np.array([90, 10, 10, 90])
        cand = np.array([10, 90, 90, 10])
        self.assertEqual({"all: let back in": 2, "all: newly stood down": 2, "all: changed": 4,
                          "rescue: let back in": 1, "rescue: newly stood down": 1, "rescue: changed": 2},
                         ms.changes(own, now, cand))

    def test_set_calls_by_hand(self):
        # Met Office cone 90; ECMWF 9 km and DMI 0: Now = 90, A = 68, B = 72 and C to E differ with AIFS at 0
        f = ms.arrays([row(mc.ALL_MODELS, {"ukmo": 90, "icon": 90, "arpege": 90, "ecmwf": 90})])
        with mock.patch.object(ms, "now_tables", return_value={"table_cone": IDENTITY["cone"],
                                                               "table_far": IDENTITY["far"]}):
            calls = ms.calls_of(f, {c: IDENTITY for c in "ABCDE"})
        self.assertEqual({"Now": True, "A": True, "B": True, "C": True, "D": False, "E": False},
                         {k: bool(v[0][0]) for k, v in calls.items()})
        self.assertEqual(54, int(ms.numbers(f, ms.CANDIDATES["D"])["blend"][0]))

    def test_cone_is_the_mean_of_three_points_rounded_down_after_the_model_mean(self):
        f = ms.arrays([row(ms.NOW, {"ukmo": [1, 2, 2, 77], "icon": [2, 2, 2, 0]})])
        got = ms.numbers(f, ["ukmo", "icon"])
        self.assertEqual((2, 39), (int(got["blend"][0]) + 0, int(got["blend_far"][0])))


class Sandbox(unittest.TestCase):
    """Synthetic data in a temporary folder, with every path of the scorer pointed into it."""

    STATIONS = [{"id": f"S{i}", "lat": lat, "lon": -2.0} for i, lat in enumerate((51.0, 54.0, 56.0))]
    DAYS = [f"2026-11-{d:02d}" for d in range(9, 25)]  # 6 tuning days, 10 choosing

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = tmp.name
        self.more, self.cone, self.fresh = (os.path.join(self.root, n) for n in ("more", "cone", "fresh"))
        for folder in (self.more, self.cone, self.fresh, os.path.join(self.more, "proof")):
            os.makedirs(folder)
        choice = os.path.join(self.root, "choice.json")
        stations = os.path.join(self.root, "stations.csv")
        for path in (choice, stations):
            with open(path, "w") as fh:
                fh.write("x")
        frozen = {"table_cone": IDENTITY["cone"], "table_far": IDENTITY["far"]}
        for target, name, value in [(mc, "DATA_MORE", self.more), (cc, "DATA_CONE", self.cone),
                                    (fresh, "DATA_FRESH", self.fresh), (fresh, "CHOICE", choice),
                                    (fresh, "STATIONS", stations)]:
            patch = mock.patch.object(target, name, value)
            patch.start()
            self.addCleanup(patch.stop)
        for name, value in [("stations", self.STATIONS), ("now_tables", frozen), ("irish_rows", [])]:
            patch = mock.patch.object(ms, name, return_value=value)
            patch.start()
            self.addCleanup(patch.stop)
        self.write(self.cone, "forecasts.csv.gz", self.DAYS, ms.NOW)
        self.write(self.more, "forecasts_uk.csv.gz", self.DAYS, list(mc.NEW_MODELS))
        self.write(self.more, "forecasts_ie.csv.gz", self.DAYS, list(mc.ALL_MODELS))
        self.write_truth(os.path.join(self.cone, "observations.csv.gz"), self.DAYS)

    def keys(self, days):
        return [(s["id"], d, e, k) for s in self.STATIONS for d in days for e in LOOKS for k in LOOKS[e]]

    def write(self, folder, name, days, models, blank=()):
        rows = []
        for key in self.keys(days):
            rng = random.Random("|".join(key))
            values = {m: rng.randrange(101) for m in mc.ALL_MODELS}
            r = row(models, values, *key)
            for m in models:
                if (m, key) in blank:
                    r.update({f"{m}_{p}": "" for p in cc.POINTS})
            rows.append(r)
        common.write_csv_gz(os.path.join(folder, name), list(rows[0]), [list(r.values()) for r in rows])

    def write_truth(self, path, days):
        rows = []
        for s in self.STATIONS:
            for d in days:
                for e in LOOKS:
                    low = random.Random(f"{s['id']}{d}{e}").randrange(2)
                    rows.append([s["id"], d, e, "", "ok", "", 0, low, low, 0])
        common.write_csv_gz(path, cone_observe.HEADER, rows)

    def quiet(self, fn, *args):
        with contextlib.redirect_stdout(io.StringIO()) as out:
            result = fn(*args)
        return result, out.getvalue()

    def tree(self):
        return {os.path.join(d, f): os.path.getmtime(os.path.join(d, f))
                for d, _, files in os.walk(self.root) for f in files}


class TuneAndChooseTest(Sandbox):
    def test_tune_and_power_never_open_an_observation_file(self):
        opened = []

        def spy(real):
            def inner(path, *args, **kwargs):
                opened.append(str(path))
                return real(path, *args, **kwargs)
            return inner

        with mock.patch.object(builtins, "open", spy(builtins.open)), mock.patch.object(gzip, "open", spy(gzip.open)):
            self.quiet(ms.tune)
            self.quiet(ms.power)
        self.assertTrue(any("forecasts_uk" in p for p in opened))
        self.assertEqual([], [p for p in opened if "observations" in p or p.endswith(".psv")])
        ms.irish_rows.assert_not_called()

    def test_tables_use_tuning_days_only_and_power_choosing_days_only(self):
        tables, _ = self.quiet(ms.tune)
        self.assertEqual(6, tables["days"])
        self.assertEqual(6 * 3 * 5, tables["rows"]["E"])
        result, _ = self.quiet(ms.power)
        self.assertEqual((10, 10 * 3 * 5), (result["days"], result["units"]))

    def test_choosing_needs_every_candidate_model_but_never_aigfs(self):
        gone, shown_only = ("S0", "2026-11-20", "sunrise", "evening"), ("S1", "2026-11-20", "sunrise", "evening")
        self.write(self.more, "forecasts_uk.csv.gz", self.DAYS, list(mc.NEW_MODELS),
                   blank={("aifs", gone), ("aigfs", shown_only)})
        rows = ms.split_rows(tuning=False)
        kept = {(r["station"], r["date"], r["event"], r["look"]) for r in rows}
        self.assertNotIn(gone, kept)  # dropped for Now too
        self.assertIn(shown_only, kept)
        self.assertEqual(149, len(rows))

    def test_rehearsal_writes_nothing_and_says_so(self):
        self.quiet(ms.tune)
        before = self.tree()
        _, out = self.quiet(ms.choose, True)
        self.assertEqual(before, self.tree())
        self.assertTrue(out.strip().endswith(ms.BANNER))

    def test_rehearsal_is_judged_on_the_fake_truth_not_the_reports(self):
        self.quiet(ms.tune)
        seen = ms.seen_of(common.read_csv_gz(ms.observation_path()))
        real = ms.with_truth(ms.arrays(ms.split_rows(tuning=False)), seen)["low"]
        with mock.patch.object(ms, "choose_report", wraps=ms.choose_report) as report:
            self.quiet(ms.choose, True)
        judged = report.call_args.args[0]["low"]
        self.assertEqual(len(real), len(judged))
        self.assertTrue((real != judged).any())

    def test_rehearsal_shuffles_choosing_day_reports_only(self):
        self.quiet(ms.tune)
        tuning = common.LAST_TUNING_DAY.isoformat()
        rows = [[s["id"], d, e, "", "ok", "", 0, int(d <= tuning), int(d <= tuning), 0]
                for s in self.STATIONS for d in self.DAYS for e in LOOKS]  # only tuning days are blocked
        common.write_csv_gz(ms.observation_path(), cone_observe.HEADER, rows)
        self.quiet(ms.tune)
        with mock.patch.object(ms, "choose_report", wraps=ms.choose_report) as report:
            self.quiet(ms.choose, True)
        self.assertEqual(0, int(report.call_args.args[0]["low"].sum()))

    def test_rehearsal_truth_is_the_same_reports_on_other_units(self):
        seen = {("S", str(i), "sunrise"): (i % 3 == 0, None) for i in range(60)}
        fake = ms.shuffled(seen)
        self.assertEqual(sorted(seen), sorted(fake))
        self.assertEqual(sum(v[0] for v in seen.values()), sum(v[0] for v in fake.values()))
        self.assertNotEqual(seen, fake)
        self.assertEqual(fake, ms.shuffled(seen))

    def test_choose_runs_once_and_records_its_inputs(self):
        self.quiet(ms.tune)
        self.quiet(ms.choose)
        with open(ms.out("choice.json")) as fh:
            record = json.load(fh)
        self.assertIn("data-cone/observations.csv.gz", record["hashes"])
        self.assertIn("more_score.py", record["hashes"])
        self.assertEqual(150, record["units"])
        for fn in (ms.choose, ms.tune):
            with self.assertRaises(SystemExit):
                self.quiet(fn)
        os.remove(ms.out("choice.json"))
        with self.assertRaisesRegex(SystemExit, "choice.md"):
            self.quiet(ms.choose)

    def test_changed_inputs_are_refused_after_tune(self):
        with self.assertRaisesRegex(SystemExit, "run tune first"):
            ms.choose()
        self.quiet(ms.tune)
        self.write(self.more, "forecasts_uk.csv.gz", self.DAYS[:-1] + ["2026-11-25"], list(mc.NEW_MODELS))
        with self.assertRaisesRegex(SystemExit, "forecasts_uk"):
            self.quiet(ms.choose)

    def test_tables_that_do_not_hold_the_same_units_are_refused(self):
        self.write(self.more, "forecasts_uk.csv.gz", self.DAYS[:-1], list(mc.NEW_MODELS))
        with self.assertRaisesRegex(SystemExit, "same units"):
            self.quiet(ms.tune)


def proof_units(days=40, airports=55):
    """One sunrise and one sunset unit an airport a day."""
    u = {"station": [], "date": [], "event": [], "look": []}
    for d in range(days):
        for a in range(airports):
            for e, k in (("sunrise", "evening"), ("sunset", "afternoon")):
                for key, value in zip(u, (f"S{a}", f"{d:03d}", e, k)):
                    u[key].append(value)
    return {k: np.array(v) for k, v in u.items()}


NORTH = 5
AIRPORTS = [{"id": f"S{i}", "lat": 54.0 if i < NORTH else 51.0, "lon": -1.0} for i in range(55)]


class ProofConditionsTest(unittest.TestCase):
    def setUp(self):
        patch = mock.patch.object(ms, "stations", return_value=AIRPORTS)
        patch.start()
        self.addCleanup(patch.stop)
        self.u = proof_units()
        self.truth = np.ones(len(self.u["date"]), bool)
        self.where = {}  # (day, airport, event) -> unit
        for i, (d, s, e) in enumerate(zip(self.u["date"], self.u["station"], self.u["event"])):
            self.where[(int(d), int(s[1:]), str(e))] = i

    def calls(self, wrong):
        return ~np.isin(np.arange(len(self.truth)), list(wrong))  # every unit is blocked

    def units_at(self, airports, days=range(40), events=("sunrise", "sunset")):
        return {self.where[(d, a, e)] for d in days for a in airports for e in events}

    def judge(self, now_wrong, cand_wrong, units=None, truth=None):
        return ms.judge_proof(self.truth if truth is None else truth, self.calls(now_wrong), self.calls(cand_wrong),
                              units or self.u)

    def test_all_three_met(self):
        now = self.units_at(range(10, 35))
        r = self.judge(now, self.units_at(range(10, 30)))
        self.assertEqual(({1: True, 2: True, 3: True}, "PASS"), (r["conditions"], r["outcome"]))

    def test_a_cut_under_three_per_cent_alone_fails(self):
        now = self.units_at(range(5, 30))  # 50 wrong a day
        r = self.judge(now, now - {self.where[(d, 5, "sunrise")] for d in range(40)})  # 2% fewer
        self.assertEqual(({1: False, 2: True, 3: True}, "not passed"), (r["conditions"], r["outcome"]))

    def test_a_gain_from_one_day_alone_fails_the_bound(self):
        now = self.units_at(range(55), days=[0]) | self.units_at(range(10, 15))
        r = self.judge(now, self.units_at(range(10, 15)))
        self.assertEqual(({1: True, 2: False, 3: True}, "not passed"), (r["conditions"], r["outcome"]))

    def test_harm_in_the_north_alone_fails(self):
        now = self.units_at(range(10, 35))
        cand = self.units_at(range(10, 25)) | self.units_at([0])  # one northern airport newly wrong
        r = self.judge(now, cand)
        self.assertEqual({1: True, 2: True, 3: False}, r["conditions"])
        self.assertEqual(["north of England"], [n for n, h in r["harms"].items() if h["harmed"]])

    def test_harm_at_sunset_alone_fails(self):
        now = self.units_at(range(10, 35), events=["sunrise"])
        now |= self.units_at(range(10, 12), events=["sunset"])
        cand = self.units_at(range(10, 15), events=["sunrise"]) | self.units_at(range(10, 13), events=["sunset"])
        r = self.judge(now, cand)
        self.assertEqual({1: True, 2: True, 3: False}, r["conditions"])
        self.assertIn("sunset", [n for n, h in r["harms"].items() if h["harmed"]])
        self.assertEqual(8, len(r["harms"]))

    def test_minimums(self):
        def outcome(days=40, airports=55, blocked=None):
            units = proof_units(days, airports)
            truth = np.zeros(len(units["date"]), bool)
            n = len(truth) if blocked is None else blocked
            truth[np.linspace(0, len(truth) - 1, n).astype(int)] = True  # spread over the days
            calls = np.zeros(len(truth), bool)
            return ms.judge_proof(truth, calls, truth.copy(), units)["outcome"]

        self.assertEqual("PASS", outcome(days=34))
        self.assertEqual("not enough data", outcome(days=33))
        self.assertEqual("PASS", outcome(airports=50))
        self.assertEqual("not enough data", outcome(airports=49))
        self.assertEqual("PASS", outcome(blocked=500))
        self.assertEqual("not enough data", outcome(blocked=499))


def january(rescue, out):
    return f"**Rescue only: x. Ruling out: y. Next: {fresh.next_step({'rescue': rescue, 'out': out})}.**\n"


class ProveTest(Sandbox):
    PROOF = [d.isoformat() for d in common.days(date(2027, 1, 1), date(2027, 2, 11))]

    def setUp(self):
        super().setUp()
        self.quiet(ms.tune)
        self.january(january(True, True))
        self.collect()
        self.choice("B")

    def january(self, text):
        with open(fresh.fresh("result.md"), "w") as fh:
            fh.write("# result\n\n" + text + "\n## Shown, but deciding nothing\n\nNot enough data\n")

    def choice(self, candidate):
        record = {"candidate": candidate, "models": ms.CANDIDATES.get(candidate),
                  "table": ms.load_tables().get(candidate), "hashes": ms.hashes(ms.choose_inputs())}
        with open(ms.out("choice.json"), "w") as fh:
            json.dump(record, fh)

    def collect(self, days=None, blank=()):
        days = days or self.PROOF
        folder = os.path.join(self.more, "proof")
        self.write(folder, "forecasts.csv.gz", days, ms.NOW)
        self.write(folder, "forecasts_new.csv.gz", days, list(mc.NEW_MODELS), blank)
        self.write_truth(os.path.join(folder, "observations.csv.gz"), days)

    def refused(self, message, form="all", start=ms.PROOF_FIRST):
        with self.assertRaisesRegex(SystemExit, message):
            self.quiet(ms.prove, form, start)
        self.assertFalse(os.path.exists(ms.proof("result.md")))

    def test_runs_once_with_only_the_two_sets_models_required(self):
        gone = [("aifs", ("S0", "2027-01-05", "sunrise", "evening")),
                ("aigfs", ("S0", "2027-01-06", "sunrise", "evening")),
                ("dmi", ("S1", "2027-01-05", "sunrise", "evening"))]  # only the candidate's own counts
        self.collect(blank=set(gone))
        outcome, out = self.quiet(ms.prove, "all")
        self.assertEqual("not enough data", outcome)  # three airports
        self.assertIn(f"units {42 * 3 * 5 - 1},", out)
        self.assertIn("scored days 42", out)
        self.assertTrue(os.path.exists(ms.proof("result.md")))
        with self.assertRaisesRegex(SystemExit, "no second attempt"):
            self.quiet(ms.prove, "all")

    def test_refuses_without_a_choice_or_a_candidate(self):
        os.remove(ms.out("choice.json"))
        self.refused("run choose first")
        self.choice(None)
        self.refused("no candidate was chosen")

    def test_refuses_when_a_hash_or_the_table_does_not_hold(self):
        with open(os.path.join(self.cone, "observations.csv.gz"), "ab") as fh:
            fh.write(b"x")
        self.refused("files changed since choose")
        self.write_truth(os.path.join(self.cone, "observations.csv.gz"), self.DAYS)
        with open(ms.out("choice.json")) as fh:
            record = json.load(fh)
        record["table"]["cone"][50] += 1
        with open(ms.out("choice.json"), "w") as fh:
            json.dump(record, fh)
        self.refused("own models and table")

    def test_refuses_without_januarys_pass(self):
        os.remove(fresh.fresh("result.md"))
        self.refused("January's marks are scored first")
        self.january("**Not enough data: the app stays as it is.**\n")
        self.refused("not enough data")
        self.january(january(False, False))
        self.refused("did not pass")

    def test_the_form_is_the_one_january_allows(self):
        self.refused('allows the form "all"', form="rescue")
        self.january(january(True, False))
        self.refused('allows the form "rescue"', form="all")
        self.assertEqual("not enough data", self.quiet(ms.prove, "rescue")[0])

    def test_refuses_an_early_start_and_an_unfinished_collection(self):
        self.refused("or later", start=date(2026, 12, 31))
        self.collect(days=self.PROOF[:-1])
        self.refused("does not cover the window")
        self.collect()
        self.refused("does not cover the window", start=date(2027, 1, 2))
        os.remove(ms.proof("observations.csv.gz"))
        self.refused("not collected yet")


if __name__ == "__main__":
    unittest.main()
