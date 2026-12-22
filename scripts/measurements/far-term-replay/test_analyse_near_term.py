import contextlib
import csv
import importlib.util
import io
import os
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "analyse_near_term", Path(__file__).resolve().parent / "analyse_near_term.py")
near = importlib.util.module_from_spec(spec)
spec.loader.exec_module(near)
analyse = near.analyse

H1, H2, Y, S = near.H1, near.H2, near.YARDSTICK, near.STORED


def prompt(key, location=None, date=None, days=1, event="SUNSET", cell=None, stored=3, coastal=False):
    return {"id": str(key), "location": int(key) if location is None else location, "lat": 55.0, "lon": -2.0,
            "cell": cell or (float(key), 0.0),
            "window": (date or f"d{key}", event, "2026-12-04 21", str(days)), "days_ahead": days,
            "clouds": (10, 20, 30), "coastal": coastal, "stored": str(stored)}


def make_runs(ratings):
    """{key: (haiku 1, haiku 2, fresh sonnet)}; None = reply with no rating."""
    return {name: {str(k): {"rating": t[i], "kind": None if t[i] else analyse.NO_RATING, "tokens": {}}
                   for k, t in ratings.items()} for i, name in enumerate((H1, H2, Y))}


def passes(prompts, ratings, bar):
    """(attempt 1 passes, attempt 2 passes, bar passes) for bar number 1 to 4."""
    _, _, each = near.measure(prompts, make_runs(ratings))["bars"][bar - 1]
    return each[H1], each[H2], near.bar_passes(each)


def singles(triples):
    """Prompts in separate windows, so there are no pairs or groups."""
    return [prompt(k) for k in range(1, len(triples) + 1)], dict(enumerate(triples, start=1))


def pairs(total, far_first, far_second):
    """`total` twin pairs; the first `far_*` of them are 2 stars apart for that attempt."""
    prompts, ratings = [], {}
    for n in range(total):
        a, b = 2 * n + 1, 2 * n + 2
        prompts += [prompt(a, date=f"p{n}"), prompt(b, date=f"p{n}")]
        ratings[a] = (1, 1, 1)
        ratings[b] = (3 if n < far_first else 2, 3 if n < far_second else 2, 1)
    return prompts, ratings


class BarOneTest(unittest.TestCase):
    def case(self, total, first, second):
        return singles([(5 if k < first else 3, 5 if k < second else 3, 3) for k in range(total)])

    def test_exactly_one_percent_passes_and_just_over_fails(self):
        self.assertEqual((True, True, True), passes(*self.case(100, 1, 1), 1))
        self.assertEqual((False, False, False), passes(*self.case(99, 1, 1), 1))

    def test_one_attempt_alone_fails_the_bar(self):
        self.assertEqual((False, True, False), passes(*self.case(100, 2, 1), 1))
        self.assertEqual((True, False, False), passes(*self.case(100, 1, 2), 1))

    def test_one_star_apart_does_not_count(self):
        self.assertEqual((True, True, True), passes(*singles([(4, 2, 3)]), 1))


class BarTwoTest(unittest.TestCase):
    def test_exactly_one_percent_passes_and_just_over_fails(self):
        self.assertEqual((True, True, True), passes(*pairs(100, 1, 1), 2))
        self.assertEqual((False, False, False), passes(*pairs(99, 1, 1), 2))

    def test_one_attempt_alone_fails_the_bar(self):
        self.assertEqual((False, True, False), passes(*pairs(100, 2, 1), 2))
        self.assertEqual((True, False, False), passes(*pairs(100, 1, 2), 2))


class BarThreeTest(unittest.TestCase):
    def case(self, first, second, step=1):
        return singles([(3 + step if k < first else 3, 3 + step if k < second else 3, 3) for k in range(100)])

    def test_exactly_the_limit_passes_both_ways_and_just_over_fails(self):
        for step in (1, -1):
            self.assertEqual((True, True, True), passes(*self.case(15, 15, step), 3))
            self.assertEqual((False, False, False), passes(*self.case(16, 16, step), 3))

    def test_one_attempt_alone_fails_the_bar(self):
        self.assertEqual((False, True, False), passes(*self.case(16, 15), 3))
        self.assertEqual((True, False, False), passes(*self.case(15, 16), 3))


class BarFourTest(unittest.TestCase):
    def case(self, total, first, second):
        return singles([(None if k < first else 3, None if k < second else 3, 3) for k in range(total)])

    def test_exactly_one_percent_fails_and_just_under_passes(self):
        self.assertEqual((False, False, False), passes(*self.case(100, 1, 1), 4))
        self.assertEqual((True, True, True), passes(*self.case(101, 1, 1), 4))

    def test_one_attempt_alone_fails_the_bar(self):
        self.assertEqual((False, True, False), passes(*self.case(100, 1, 0), 4))
        self.assertEqual((True, False, False), passes(*self.case(100, 0, 1), 4))


class UsableInAllTest(unittest.TestCase):
    def test_a_prompt_unusable_anywhere_leaves_every_comparison_but_counts_for_bar_four(self):
        prompts = [prompt(k, date="d") for k in range(1, 6)]
        ratings = {1: (3, 3, 3), 2: (3, 3, 3), 3: (None, 5, 1), 4: (5, None, 1), 5: (5, 5, None)}
        result = near.measure(prompts, make_runs(ratings))
        self.assertEqual(["1", "2"], [p["id"] for p in result["rated"]])
        self.assertEqual(1, len(result["pairs"]))
        for name in (H1, H2, Y, S):
            self.assertEqual(["1", "2"], list(result["ratings"][name]))
        self.assertEqual(["0/2 (0.00%)"] * 2, list(result["bars"][0][1].values()))
        self.assertEqual(["1/5 (20.00%)"] * 2, list(result["bars"][3][1].values()))

    def test_disagreement_list_keeps_a_wide_gap_when_the_other_attempt_is_unusable(self):
        prompts = [prompt(1, stored=4), prompt(2), prompt(3)]
        rows = near.disagreements(prompts, make_runs({1: (None, 5, 3), 2: (4, 2, 3), 3: (5, 5, None)}))
        self.assertEqual([["1", 1, "d1 SUNSET 2026-12-04 21 1", "-", 5, 3, 4]], rows)


class CommandTest(unittest.TestCase):
    HEADER = ["label", "model", "attempt", "rating", "failure", "input_tokens", "output_tokens"]

    @staticmethod
    def row(label, model=near.CANDIDATE, attempt=1, rating=3, failure=""):
        return [label, model, attempt, rating, failure, 100, 10]

    def haiku(self):
        return [self.row(k, attempt=a) for k in (1, 2) for a in (1, 2)]

    def sonnet(self):
        return [self.row(k, Y) for k in (1, 2)]

    @staticmethod
    def manifest(stored=(4, 3)):
        return [[k, k, 55.0, -2.0, 55.0, -2.0, "2026-12-05", "SUNSET", "2026-12-04 21", 1, 10, 20, 30, s, "False"]
                for k, s in zip((1, 2), stored)]

    NAMES = ("haiku.csv", "sonnet.csv", "manifest.csv")

    def write(self, folder, haiku, sonnet, manifest=None):
        files = (("haiku.csv", self.HEADER, haiku), ("sonnet.csv", self.HEADER, sonnet),
                 ("manifest.csv", analyse.MANIFEST_COLUMNS, manifest or self.manifest()))
        for name, head, body in files:
            with open(Path(folder, name), "w", newline="") as handle:
                csv.writer(handle).writerows([head, *body])

    @staticmethod
    def call(paths):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = near.main(["--haiku-runs", paths[0], "--sonnet-runs", paths[1], "--manifest", paths[2]])
        return code, out.getvalue(), err.getvalue()

    def run_main(self, haiku, sonnet, manifest=None):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.write(directory.name, haiku, sonnet, manifest)
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(directory.name)
        return self.call(self.NAMES)

    def test_a_file_outside_the_working_directory_gives_exit_two(self):
        with tempfile.TemporaryDirectory() as root:
            here = Path(root, "here")
            here.mkdir()
            for folder in (root, here):
                self.write(folder, self.haiku(), self.sonnet())
            self.addCleanup(os.chdir, os.getcwd())
            os.chdir(here)
            self.assertEqual(0, self.call(self.NAMES)[0])
            for position, name in enumerate(self.NAMES):
                for outside in (str(Path(root, name)), f"../{name}"):
                    paths = list(self.NAMES)
                    paths[position] = outside
                    code, out, err = self.call(paths)
                    self.assertEqual((2, ""), (code, out))
                    self.assertIn("outside the working directory", err)
                    self.assertEqual(1, len(err.splitlines()))

    def test_pass_exits_zero_and_reports_stored_against_fresh(self):
        code, out, _ = self.run_main(self.haiku(), self.sonnet())
        self.assertEqual(0, code)
        self.assertIn("Prompts: 2; usable in all four ratings: 2; twin pairs: 1; same-cell groups: 1.", out)
        self.assertIn("The Sky Eval band bar is judged elsewhere", out)
        self.assertIn("| same stars as fresh Sonnet | 2/2 (100.00%) | 2/2 (100.00%) | - | 1/2 (50.00%) |", out)
        self.assertIn("| mean minus fresh Sonnet's | +0.000 | +0.000 | - | +0.500 |", out)
        self.assertIn("### event SUNSET", out)
        self.assertIn("### days_ahead 1", out)
        self.assertIn("| HAIKU_55_T #2 | 2 | 100.0 | 10.0 |", out)
        self.assertIn("from fresh Sonnet (0)", out)
        self.assertTrue(out.rstrip().endswith("## Verdict on the four bars here: PASS"))

    def test_fail_exits_one_and_lists_the_disagreement(self):
        haiku = self.haiku()
        haiku[3] = self.row(2, attempt=2, rating=5)
        code, out, _ = self.run_main(haiku, self.sonnet())
        self.assertEqual(1, code)
        self.assertIn("| 2 | 2 | 2026-12-05 SUNSET 2026-12-04 21 1 | 3 | 5 | 3 | 3 |", out)
        self.assertTrue(out.rstrip().endswith("## Verdict on the four bars here: FAIL"))

    def assert_rejected(self, message, haiku=None, sonnet=None, manifest=None):
        code, out, err = self.run_main(self.haiku() if haiku is None else haiku,
                                       self.sonnet() if sonnet is None else sonnet, manifest)
        self.assertEqual(2, code, message)
        self.assertEqual("", out)
        self.assertIn(message, err)

    def test_missing_rows(self):
        self.assert_rejected("1 HAIKU_55_T request(s) missing", haiku=self.haiku()[:-1])
        self.assert_rejected("2 HAIKU_55_T request(s) missing", haiku=[r for r in self.haiku() if r[2] == 1])
        self.assert_rejected("1 SONNET_55 request(s) missing", sonnet=self.sonnet()[:-1])

    def test_duplicate_rows(self):
        self.assert_rejected("duplicate row", haiku=self.haiku() + [self.row(1)])
        self.assert_rejected("duplicate row", sonnet=self.sonnet() + [self.row(1, Y)])
        self.assert_rejected("duplicate evaluation_id", manifest=self.manifest() + self.manifest()[:1])

    def test_wrong_model_or_attempt(self):
        self.assert_rejected("unexpected model SONNET_55", haiku=self.haiku() + [self.row(1, Y)])
        self.assert_rejected("unexpected model HAIKU_55_T", sonnet=self.sonnet() + [self.row(1)])
        self.assert_rejected("unexpected attempt 3", haiku=self.haiku() + [self.row(1, attempt=3)])
        self.assert_rejected("unexpected attempt 2", sonnet=self.sonnet() + [self.row(1, Y, attempt=2)])

    def test_unknown_label(self):
        self.assert_rejected("unknown label 9", haiku=self.haiku() + [self.row(9)])
        self.assert_rejected("unknown label 9", sonnet=self.sonnet() + [self.row(9, Y)])

    def test_batch_not_collected(self):
        failure = "BatchNotCollected: batch b had not ended"
        self.assert_rejected("BatchNotCollected",
                             haiku=self.haiku()[:-1] + [self.row(2, attempt=2, rating="", failure=failure)])
        self.assert_rejected("BatchNotCollected",
                             sonnet=self.sonnet()[:-1] + [self.row(2, Y, rating="", failure=failure)])

    def test_missing_or_invalid_stored_rating(self):
        for value in ("", "6", "x"):
            self.assert_rejected("stored_sky_rating for 2", manifest=self.manifest((3, value)))

    def test_nothing_to_judge(self):
        self.assert_rejected("nothing to judge", sonnet=[self.row(k, Y, rating="") for k in (1, 2)])


if __name__ == "__main__":
    unittest.main()
