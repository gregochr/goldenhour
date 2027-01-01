import contextlib
import io
import json
import os
import tempfile
import unittest

from load import load

sel = load("choose")


def row(i, today=20, blend=50, days=2, location=None, event="SUNSET", date="2027-01-10", message="m\né"):
    return {"evaluation_id": i, "location_id": i if location is None else location, "target_date": date,
            "target_type": event, "days_ahead": days, "prompt_hash": "h", "today_cone": today, "today_far": 5,
            "blend_cone": blend, "blend_far": 6, "trend_t3": 1, "trend_t2": 2, "trend_t1": 3,
            "upwind_now": None, "upwind_event": None, "user_message": message}


def full(higher=60, lower=60, small=60, chance=60, higher3=0, lower3=0):
    rows, i = [], 0
    for count, today, blend, days in ((higher, 20, 40, 2), (lower, 60, 40, 2), (small, 30, 39, 2),
                                      (chance, 30, 45, 2), (higher3, 20, 40, 3), (lower3, 60, 40, 3)):
        for _ in range(count):
            i += 1
            rows.append(row(i, today, blend, days, location=i % 25, date=f"2027-{1 + i % 9:02d}-{1 + i % 28:02d}",
                            event="SUNRISE" if i % 2 else "SUNSET"))
    return rows


class EligibleTest(unittest.TestCase):

    def ids(self, rows):
        return [r["evaluation_id"] for r in sel.eligible(rows)]

    def test_both_figures_at_most_80(self):
        self.assertEqual(self.ids([row(1, 80, 80), row(2, 81, 50), row(3, 50, 81), row(4, 0, 0)]), [1, 4])

    def test_incomplete_blend_and_other_days_left_out(self):
        missing = row(1)
        missing["blend_far"] = None
        self.assertEqual(self.ids([missing, row(2, days=1), row(3, days=4)]), [])

    def test_latest_row_of_a_slot(self):
        self.assertEqual(self.ids([row(1, location=7), row(2, location=7)]), [2])


class ChooseTest(unittest.TestCase):

    def test_sizes_and_boundaries(self):
        groups, notes = sel.choose(full(higher3=30, lower3=30))
        self.assertEqual({n: len(r) for n, r in groups.items()},
                         {"higher": 50, "lower": 50, "small": 50, "chance": 50, "higher3": 20, "lower3": 20})
        self.assertEqual(notes, [])
        self.assertTrue(all(sel.move(r) >= 20 for r in groups["higher"]))
        self.assertTrue(all(sel.move(r) <= -20 for r in groups["lower"]))
        self.assertTrue(all(abs(sel.move(r)) < 10 for r in groups["small"]))
        self.assertTrue(all(r["days_ahead"] == 3 for r in groups["higher3"]))

    def test_move_thresholds(self):
        # under size, so each group takes every row that qualifies: 19 and 10 qualify for none of them
        edge = [row(9000 + n, 40, 40 + move, location=100 + n) for n, move in enumerate((19, -19, 10, -10))]
        groups, _ = sel.choose(full(higher=30, lower=30, small=30, chance=30) + edge + [
            row(9100 + n, 40, 45 if n % 2 else 55, location=200 + n) for n in range(40)])
        self.assertEqual(len(groups["higher"]), 30)
        self.assertEqual(len(groups["lower"]), 30)
        self.assertFalse({r["evaluation_id"] for r in groups["small"]} & {9000, 9001, 9002, 9003})
        self.assertTrue(all(abs(sel.move(r)) <= 9 for r in groups["small"]))

    def test_no_slot_in_two_groups_even_across_days(self):
        rows = full(higher3=30, lower3=30)
        twin = [dict(r, evaluation_id=r["evaluation_id"] + 5000, days_ahead=3) for r in rows if r["days_ahead"] == 2]
        groups, _ = sel.choose(rows + twin)
        slots = [sel.slot(r) for rs in groups.values() for r in rs]
        self.assertEqual(len(slots), len(set(slots)))

    def test_deterministic_and_order_independent(self):
        rows = full(higher3=30, lower3=30)
        first, _ = sel.choose(rows)
        second, _ = sel.choose(list(reversed(rows)))
        self.assertEqual({g: [r["evaluation_id"] for r in rs] for g, rs in first.items()},
                         {g: [r["evaluation_id"] for r in rs] for g, rs in second.items()})

    def test_spread_over_places_and_events(self):
        crowd = [row(i, location=1, date=f"2027-02-{i:02d}") for i in range(1, 29)]
        others = [row(100 + i, location=i + 2, event="SUNRISE") for i in range(9)]
        import random
        chosen = sel.spread(crowd + others, 10, random.Random(1))
        self.assertEqual(sum(r["location_id"] == 1 for r in chosen), 1)
        events = sel.spread([row(i, event="SUNRISE" if i < 40 else "SUNSET") for i in range(50)], 20,
                            random.Random(1))
        self.assertEqual(sum(r["target_type"] == "SUNSET" for r in events), 10)

    def test_short_two_day_group_is_refused_and_named(self):
        with self.assertRaises(sel.BadInput) as caught:
            sel.choose(full(lower=29, small=30))
        self.assertIn("blend 20+ lower: 29 (needs 30)", str(caught.exception))
        self.assertNotIn("higher", str(caught.exception))
        self.assertEqual(len(sel.choose(full(lower=30))[0]["lower"]), 30)

    def test_short_three_day_group_drops_both(self):
        groups, notes = sel.choose(full(higher3=20, lower3=9))
        self.assertEqual((groups["higher3"], groups["lower3"]), ([], []))
        self.assertIn("20 higher and 9 lower", notes[0])
        self.assertEqual(len(sel.choose(full(higher3=20, lower3=10))[0]["lower3"]), 10)


def export(path, rows):
    with open(path, "w", encoding="utf-8") as handle:
        handle.write("".join(json.dumps(r) + "\n" for r in rows))
    return path


def run(*argv):
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        return sel.main(list(argv))


def enter(case, folder):
    case.addCleanup(os.chdir, os.getcwd())
    os.chdir(folder)


class MainTest(unittest.TestCase):

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        enter(self, folder.name)

    def run_main(self, rows, out):
        export("night.jsonl", rows)
        return run("night.jsonl", "--out", out)

    def test_writes_manifest_and_exact_message_bytes(self):
        out = "run"
        rows = full()
        for r in rows:
            r["user_message"] = "Wind (90°)\nline — two"
        self.assertEqual(self.run_main(rows, out), 0)
        with open(os.path.join(out, "manifest.csv"), encoding="utf-8") as handle:
            lines = handle.read().split("\n")
        self.assertEqual(lines[0].strip(), ",".join(sel.FIELDS))
        self.assertEqual(len([x for x in lines[1:] if x]), 200)
        ident = lines[1].split(",")[0]
        with open(os.path.join(out, "messages", ident + ".txt"), "rb") as handle:
            self.assertEqual(handle.read(), "Wind (90°)\nline — two".encode("utf-8"))

    def test_nothing_written_when_short_empty_or_already_sent(self):
        out = "run"
        self.assertEqual(self.run_main(full(higher=5), out), 2)
        self.assertEqual(self.run_main([], out), 2)
        self.assertFalse(os.path.exists(out))
        os.makedirs(os.path.join(out, "batch"))
        self.assertEqual(self.run_main(full(), out), 2)

class PathTest(unittest.TestCase):
    """Everything is read from and written under the working directory; nothing else is touched."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.top = os.path.realpath(folder.name)
        self.work = os.path.join(self.top, "work")
        self.outside = os.path.join(self.top, "outside")
        os.mkdir(self.work)
        os.mkdir(self.outside)
        export(os.path.join(self.work, "night.jsonl"), full())
        export(os.path.join(self.outside, "night.jsonl"), full())
        enter(self, self.work)

    def snapshot(self):
        return sorted((root, sorted(dirs), sorted(files)) for root, dirs, files in os.walk(self.top))

    def refused(self, *argv):
        before = self.snapshot()
        self.assertEqual(run(*argv), 2, argv)
        self.assertEqual(self.snapshot(), before, argv)

    def test_export_outside_the_working_folder(self):
        self.refused(os.path.join(self.outside, "night.jsonl"), "--out", "run")
        self.refused("night.jsonl", "../outside/night.jsonl", "--out", "run")

    def test_out_outside_the_working_folder(self):
        self.refused("night.jsonl", "--out", os.path.join(self.outside, "run"))
        self.refused("night.jsonl", "--out", "../outside")
        self.refused("night.jsonl", "--out", "run/../..")

    def test_symlinks_leading_outside(self):
        os.symlink(self.outside, "away")
        os.mkdir("run")
        os.symlink(self.outside, os.path.join("run", "messages"))
        self.refused("away/night.jsonl", "--out", "fresh")
        self.refused("night.jsonl", "--out", "away")
        self.refused("night.jsonl", "--out", "run")

    def test_out_is_the_working_folder(self):
        os.mkdir("messages")
        with open(os.path.join("messages", "keep"), "w") as handle:
            handle.write("x")
        self.refused("night.jsonl", "--out", ".")

    def test_inside_is_accepted(self):
        self.assertEqual(run(os.path.join(self.work, "night.jsonl"), "--out", "a/../run"), 0)


if __name__ == "__main__":
    unittest.main()
