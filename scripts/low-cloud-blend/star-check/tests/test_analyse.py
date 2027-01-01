import unittest

from load import load

an = load("analyse")


def build(changed_small=5, changed_chance=5, higher=-1, lower=1, higher3=-1, lower3=1, size=50, size3=20):
    """Slots and runs where each group's first `changed` slots (or all) move by the given stars."""
    slots, runs, n = {}, {}, 0
    for group, count, move, how_many in (("higher", size, higher, size), ("lower", size, lower, size),
                                         ("small", size, 1, changed_small), ("chance", size, -1, changed_chance),
                                         ("higher3", size3, higher3, size3), ("lower3", size3, lower3, size3)):
        for i in range(count):
            n += 1
            slots[str(n)] = group
            runs[(str(n), "a")] = (3, "ok")
            runs[(str(n), "b")] = (3 + (move if i < how_many else 0), "ok")
    return slots, runs


def judged(**kwargs):
    slots, runs = build(**kwargs)
    return an.judge(an.measure(slots, runs))[:2]


class MarksTest(unittest.TestCase):

    def test_marks_are_the_plans(self):
        self.assertEqual((an.EXTRA_CHANGE_POINTS, an.MIN_TWO_DAY, an.MIN_THREE_DAY), (25, 30, 10))

    def test_all_good(self):
        self.assertEqual(judged(), ("pass", "pass"))

    def test_small_move_group_stops_at_exactly_25_points(self):
        self.assertEqual(judged(changed_small=17, changed_chance=5)[0], "pass")     # 24 points
        self.assertEqual(judged(changed_small=18, changed_chance=5)[0], "stop")  # 26 points
        self.assertEqual(judged(changed_small=30, changed_chance=20, size=40)[0], "stop")   # exactly 25
        self.assertEqual(judged(changed_small=29, changed_chance=20, size=40)[0], "pass")

    def test_moved_groups_must_move_the_right_way(self):
        for bad in (0, 1):
            self.assertEqual(judged(higher=bad)[0], "stop")
        for bad in (0, -1):
            self.assertEqual(judged(lower=bad)[0], "stop")

    def test_three_days(self):
        self.assertEqual(judged(higher3=0), ("pass", "fail"))
        self.assertEqual(judged(lower3=-1), ("pass", "fail"))
        self.assertEqual(judged(lower3=0), ("pass", "fail"))
        self.assertEqual(judged(size3=9), ("pass", "none"))
        self.assertEqual(judged(size3=10), ("pass", "pass"))

    def test_too_few_usable_two_day_slots(self):
        self.assertEqual(judged(size=29)[0], "none")
        self.assertEqual(judged(size=30)[0], "pass")

    def test_verdict_lines(self):
        self.assertTrue(an.verdict_line("pass", "pass").startswith("SWITCH ON two and three days ahead"))
        self.assertIn("two days ahead only (three days ahead failed)", an.verdict_line("pass", "fail"))
        self.assertIn("has no verdict", an.verdict_line("pass", "none"))
        self.assertTrue(an.verdict_line("stop", "pass").startswith("STOP"))
        self.assertTrue(an.verdict_line("none", "pass").startswith("NO VERDICT"))

    def test_refused_and_missing_are_counted_and_left_out(self):
        slots, runs = build()
        runs[("1", "a")] = (None, "refused")
        runs[("2", "b")] = (None, "failed")
        del runs[("3", "b")]
        part = an.measure(slots, runs)["higher"]
        self.assertEqual((part["refused"], part["missing"], len(part["pairs"]), part["slots"]), (1, 2, 47, 50))

    def test_report_has_verdict_first_then_tables_and_cost(self):
        slots, runs = build()
        text, code = an.report(slots, runs, ["a note"], "Actual cost: $0.20")
        self.assertEqual(code, 0)
        self.assertTrue(text.startswith("# Star check\n\n**SWITCH ON"))
        self.assertLess(text.index("## Counts"), text.index("## Star change"))
        self.assertIn("a note", text)
        self.assertIn("Actual cost: $0.20", text)
        self.assertEqual(an.report(*build(higher=1), [], "")[1], 1)


class LoadRunsTest(unittest.TestCase):

    def load(self, body):
        import os
        import tempfile
        with tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False) as handle:
            handle.write("label,model,rating,failure\n" + body)
        self.addCleanup(os.remove, handle.name)
        return an.load_runs(handle.name, {"1": "higher"})

    def test_statuses(self):
        runs = self.load('1-a,HAIKU_55_T,4,\n1-b,HAIKU_55_T,,ClaudeRefusalException: no\n')
        self.assertEqual(runs, {("1", "a"): (4, "ok"), ("1", "b"): (None, "refused")})
        self.assertEqual(self.load('1-a,HAIKU_55_T,9,\n')[("1", "a")], (None, "failed"))

    def test_bad_input(self):
        for body in ("2-a,HAIKU_55_T,3,\n", "1-c,HAIKU_55_T,3,\n", "1-a,HAIKU,3,\n",
                     "1-a,HAIKU_55_T,3,\n1-a,HAIKU_55_T,3,\n", "1-a,HAIKU_55_T,,BatchNotCollected: x\n"):
            with self.assertRaises(an.BadInput):
                self.load(body)


if __name__ == "__main__":
    unittest.main()
