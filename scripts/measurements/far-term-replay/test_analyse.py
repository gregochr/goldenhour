import contextlib
import csv
import importlib.util
import io
import os
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("analyse", Path(__file__).resolve().parent / "analyse.py")
analyse = importlib.util.module_from_spec(spec)
spec.loader.exec_module(analyse)

C, I, Y = analyse.CANDIDATE, analyse.INCUMBENT, analyse.YARDSTICK


def prompt(key, location=None, lat=55.0, lon=-2.0, cell=None, date="2026-12-01", days=2,
           clouds=(10, 20, 30), coastal=False):
    location = int(key) if location is None else location
    return {"id": str(key), "location": location, "lat": lat, "lon": lon,
            "cell": cell or (float(key), 0.0), "window": (date, "SUNSET", "2026-11-29 03", str(days)),
            "days_ahead": days, "clouds": clouds, "coastal": coastal}


def make_runs(ratings):
    """{key: (candidate, incumbent, yardstick)}; None = reply with no rating."""
    return {(str(k), m): {"rating": v, "kind": None if v else analyse.NO_RATING, "tokens": {}}
            for k, triple in ratings.items() for m, v in zip((C, I, Y), triple)}


def verdicts(prompts, ratings):
    return [ok for _, _, ok in analyse.measure(prompts, make_runs(ratings))["bars"]]


def singles(triples):
    """Prompts far apart in separate windows, so there are no pairs or groups."""
    prompts = [prompt(k, date=f"d{k}") for k in range(1, len(triples) + 1)]
    return prompts, {k: t for k, t in enumerate(triples, start=1)}


class BarTest(unittest.TestCase):
    def pair_case(self, candidate_far, incumbent_far, pairs=4):
        prompts, ratings = [], {}
        for n in range(pairs):
            a, b = 2 * n + 1, 2 * n + 2
            prompts += [prompt(a, date=f"d{n}"), prompt(b, date=f"d{n}")]
            ratings[a] = (1, 1, 1)
            ratings[b] = (3 if n < candidate_far else 2, 3 if n < incumbent_far else 2, 1)
        return prompts, ratings

    def test_bar1_exactly_half_passes_and_one_more_fails(self):
        self.assertTrue(verdicts(*self.pair_case(1, 2))[0])
        self.assertFalse(verdicts(*self.pair_case(2, 3))[0])

    def test_bar2_equal_count_passes_and_one_more_fails(self):
        def case(candidate_far, incumbent_far):
            prompts = [prompt(k, cell=(1.0, 1.0) if k < 3 else (2.0, 2.0), lat=55.0 + k,
                              date="d") for k in range(1, 5)]
            ratings = {1: (1, 1, 1), 2: (3 if candidate_far > 0 else 2, 3 if incumbent_far > 0 else 2, 1),
                       3: (1, 1, 1), 4: (3 if candidate_far > 1 else 2, 3 if incumbent_far > 1 else 2, 1)}
            return prompts, ratings
        self.assertTrue(verdicts(*case(1, 1))[1])
        self.assertFalse(verdicts(*case(2, 1))[1])

    def test_bar3_exactly_five_points_passes_and_just_under_fails(self):
        def case(total, candidate_same, incumbent_same):
            return singles([(3 if k < candidate_same else 4, 3 if k < incumbent_same else 4, 3)
                            for k in range(total)])
        self.assertTrue(verdicts(*case(20, 11, 10))[2])   # 55% vs 50%
        self.assertFalse(verdicts(*case(21, 11, 10))[2])  # 4.76 points
        self.assertFalse(verdicts(*case(20, 10, 10))[2])

    def test_bar4_equal_share_passes_and_one_more_fails(self):
        self.assertTrue(verdicts(*singles([(5, 3, 3), (3, 5, 3)]))[3])
        self.assertFalse(verdicts(*singles([(5, 3, 3), (5, 5, 3)]))[3])

    def test_bar5_exactly_quarter_passes_both_directions_and_more_fails(self):
        self.assertTrue(verdicts(*singles([(4, 3, 3)] + [(3, 3, 3)] * 3))[4])
        self.assertTrue(verdicts(*singles([(2, 3, 3)] + [(3, 3, 3)] * 3))[4])
        self.assertFalse(verdicts(*singles([(4, 3, 3)] * 2 + [(3, 3, 3)] * 2))[4])
        self.assertFalse(verdicts(*singles([(4, 3, 3)] + [(3, 3, 3)] * 2))[4])  # 0.333

    def test_bar6_exactly_one_percent_fails_and_under_passes(self):
        self.assertFalse(verdicts(*singles([(None, 3, 3)] + [(3, 3, 3)] * 99))[5])
        self.assertTrue(verdicts(*singles([(None, 3, 3)] + [(3, 3, 3)] * 100))[5])


class ComparisonSetTest(unittest.TestCase):
    def test_only_prompts_all_three_rated_are_compared(self):
        prompts = [prompt(1), prompt(2), prompt(3)]
        result = analyse.measure(prompts, make_runs({1: (1, 1, 1), 2: (3, 3, 3), 3: (5, None, 5)}))
        self.assertEqual(["1", "2"], [p["id"] for p in result["rated"]])
        self.assertEqual(1, len(result["pairs"]))
        self.assertEqual({"1": 1, "2": 3}, result["ratings"][C])

    def test_group_needs_two_rated_members_and_two_locations(self):
        prompts = [prompt(1, cell=(1.0, 1.0)), prompt(2, cell=(1.0, 1.0))]
        self.assertEqual(1, len(analyse.measure(prompts, make_runs({1: (1,) * 3, 2: (1,) * 3}))["groups"]))
        self.assertEqual(0, len(analyse.measure(prompts, make_runs({1: (1,) * 3, 2: (1, None, 1)}))["groups"]))
        self.assertEqual([], analyse.cell_groups([prompt(1, location=7), prompt(2, location=7,
                                                                              cell=(1.0, 0.0))]))


class TwinTest(unittest.TestCase):
    def test_twelve_km_edge(self):
        a = prompt(1, lat=0.0)
        self.assertTrue(analyse.is_twin(a, prompt(2, lat=11.999 / 111.32)))
        self.assertFalse(analyse.is_twin(a, prompt(2, lat=12.001 / 111.32)))

    def test_cosine_uses_lower_location_id_latitude(self):
        a = prompt(1, lat=60.0, lon=0.0)
        b = prompt(2, lat=60.05, lon=0.19)
        expected = 111.32 * (0.05 ** 2 + (0.19 * 0.5) ** 2) ** 0.5
        self.assertAlmostEqual(expected, analyse.distance_km(a, b), places=9)
        self.assertAlmostEqual(expected, analyse.distance_km(b, a), places=9)

    def test_five_point_edge_on_every_layer_and_empty_cloud(self):
        a = prompt(1)
        self.assertTrue(analyse.is_twin(a, prompt(2, clouds=(15, 15, 35))))
        for clouds in ((16, 20, 30), (10, 14, 30), (10, 20, 36), (None, 20, 30)):
            self.assertFalse(analyse.is_twin(a, prompt(2, clouds=clouds)), clouds)

    def test_location_never_pairs_with_itself_and_window_must_match(self):
        self.assertFalse(analyse.is_twin(prompt(1, location=7), prompt(2, location=7)))
        self.assertFalse(analyse.is_twin(prompt(1), prompt(2, days=3)))


@contextlib.contextmanager
def working_directory(path):
    old = os.getcwd()
    os.chdir(path)
    try:
        yield
    finally:
        os.chdir(old)


class SafePathTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = os.path.realpath(directory.name)
        self.inside = os.path.join(self.root, "inside")
        os.mkdir(self.inside)
        self.outside = os.path.join(self.root, "outside.csv")
        Path(self.outside).write_text("a\n1\n")
        Path(self.inside, "data.csv").write_text("a\n2\n")

    def assert_refused(self, path):
        with self.assertRaisesRegex(analyse.BadInput, "outside the working directory"):
            analyse.read_csv(path, ("a",))

    def test_relative_and_absolute_paths_inside_are_read(self):
        with working_directory(self.inside):
            for path in ("data.csv", os.path.join(self.inside, "data.csv")):
                self.assertEqual([{"a": "2"}], analyse.read_csv(path, ("a",)))

    def test_absolute_path_and_dot_dot_escape_are_refused(self):
        with working_directory(self.inside):
            self.assert_refused(self.outside)
            self.assert_refused("../outside.csv")

    def test_symlink_pointing_outside_is_refused(self):
        os.symlink(self.outside, os.path.join(self.inside, "link.csv"))
        with working_directory(self.inside):
            self.assert_refused("link.csv")

    def test_sibling_sharing_the_name_prefix_is_refused(self):
        os.mkdir(self.inside + "-more")
        Path(self.inside + "-more", "data.csv").write_text("a\n3\n")
        with working_directory(self.inside):
            self.assert_refused("../inside-more/data.csv")


class CommandTest(unittest.TestCase):
    MANIFEST = [[k, k, 55.0, -2.0, 55.0, -2.0, "2026-12-01", "SUNSET", "2026-11-29 03", 2, 10, 20, 30, "", "False"]
                for k in (1, 2)]

    @staticmethod
    def write(folder, rows, manifest):
        header = ["label", "model", "attempt", "rating", "fiery", "golden", "failure", "summary",
                  "system_prompt", "mode", "batch_id", "input_tokens", "output_tokens"]
        for name, head, body in (("runs.csv", header, rows), ("manifest.csv", analyse.MANIFEST_COLUMNS, manifest)):
            with open(folder / name, "w", newline="") as handle:
                csv.writer(handle).writerows([head, *body])

    def run_main(self, rows, manifest=None):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.write(Path(directory.name), rows, manifest or self.MANIFEST)
        with working_directory(directory.name):
            return self.call("runs.csv", "manifest.csv")

    @staticmethod
    def call(runs, manifest):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = analyse.main(["--runs", runs, "--manifest", manifest])
        return code, out.getvalue(), err.getvalue()

    @staticmethod
    def row(label, model, rating=3, failure="", attempt=1, tokens=(100, 10)):
        return [label, model, attempt, rating, 1, 1, failure, 'say "x", y', "production", "batch", "b", *tokens]

    def rows(self, **overrides):
        return [self.row(k, m, **(overrides if (k, m) == (2, C) else {})) for k in (1, 2) for m in (C, I, Y)]

    def test_pass_and_fail_exit_codes(self):
        rows = [self.row(k, m, rating=5 if (k, m) == (2, I) else 3) for k in (1, 2) for m in (C, I, Y)]
        code, out, _ = self.run_main(rows)
        self.assertEqual(0, code)
        self.assertIn("Prompts: 2; rated by all three: 2; twin pairs: 1; same-cell groups: 1.", out)
        self.assertIn("| HAIKU_55_T | 2 | 100.0 | 10.0 |", out)
        self.assertTrue(out.rstrip().endswith("## Verdict: PASS"))
        code, out, _ = self.run_main(self.rows(rating=5))
        self.assertEqual(1, code)
        self.assertIn("| 2 | 1, 2 | 1, 2 | 3, 5 |", out)
        self.assertTrue(out.rstrip().endswith("## Verdict: FAIL"))

    def test_a_file_outside_the_working_directory_gives_exit_two(self):
        with tempfile.TemporaryDirectory() as root:
            here = Path(root, "here")
            here.mkdir()
            runs = [self.row(k, m, rating=5 if (k, m) == (2, I) else 3) for k in (1, 2) for m in (C, I, Y)]
            for folder in (Path(root), here):
                self.write(folder, runs, self.MANIFEST)
            with working_directory(here):
                self.assertEqual(0, self.call("runs.csv", "manifest.csv")[0])
                for arguments in ((str(Path(root, "runs.csv")), "manifest.csv"), ("runs.csv", "../manifest.csv")):
                    code, out, err = self.call(*arguments)
                    self.assertEqual((2, ""), (code, out))
                    self.assertIn("outside the working directory", err)
                    self.assertEqual(1, len(err.splitlines()))

    def test_null_rating_and_failure_are_reported_separately(self):
        rows = self.rows(rating="", failure="BatchErrored: boom: x")
        rows[1] = self.row(1, I, rating="")
        manifest = self.MANIFEST + [[k, k, 55.0, -2.0, 55.0, -2.0, "2026-12-02", "SUNSET", "h", 2, 1, 1, 1, 3, "True"]
                                    for k in (3, 4)]
        rows += [self.row(k, m) for k in (3, 4) for m in (C, I, Y)]
        code, out, _ = self.run_main(rows, manifest)
        self.assertEqual(1, code)
        self.assertIn("| BatchErrored | 1 | 0 | 0 |", out)
        self.assertIn("| reply with no rating | 0 | 1 | 0 |", out)
        self.assertIn("1/4 (25.00%)", out)

    def assert_rejected(self, rows, message):
        code, out, err = self.run_main(rows)
        self.assertEqual(2, code)
        self.assertEqual("", out)
        self.assertIn(message, err)

    def test_bad_or_incomplete_input_gives_no_verdict(self):
        good = self.rows()
        self.assert_rejected(good[:-1], "1 request(s) missing")
        self.assert_rejected([r for r in good if r[1] != Y], "2 request(s) missing")
        self.assert_rejected(self.rows(rating="", failure="BatchNotCollected: batch b had not ended"),
                             "BatchNotCollected")
        self.assert_rejected(good + [good[0]], "duplicate row")
        self.assert_rejected(self.rows(attempt=2), "only one attempt")
        self.assert_rejected(good + [self.row(9, C)], "unknown label 9")
        self.assert_rejected(good + [self.row(1, "SONNET")], "unexpected model SONNET")
        self.assert_rejected(self.rows(rating=""), "nothing to judge")


if __name__ == "__main__":
    unittest.main()
