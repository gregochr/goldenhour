import csv
import io
import os
import shutil
import tempfile
import unittest
from contextlib import redirect_stdout

import ml_synth as sy
import ml_common as ml
import ml_sample as sm
import ml_stats as st
import ml_study as ms
from ml_fake import write_export


def population_rows(months=(4, 5, 6), n_days=30, n_others=10, y_every=5, start=1):
    """P units: per (month, day, event) cell 3 home + ``n_others`` other locations; every ``y_every``-th cell has Y
    units at every third location. Returns (rows, number of Y cells)."""
    rows, i, ycells = [], start, 0
    for m in months:
        for d in range(1, n_days + 1):
            for ttype in ("SUNRISE", "SUNSET"):
                date = "2026-%02d-%02d" % (m, d)
                ycell = (d + m + (ttype == "SUNSET")) % y_every == 0
                ycells += ycell
                locs = sy.HOME + [str(k) for k in range(1, n_others + 1)]
                for k, loc in enumerate(locs):
                    rows.append(sy.urow(i, loc, date, ttype, y=ycell and k % 3 == 0))
                    i += 1
    return rows, ycells


def pop_of(rows):
    units, _ = ms.build_units(rows)
    return ms.population(units)[0]


class PopulationTest(unittest.TestCase):
    def test_filter(self):
        rows = [
            sy.urow(1, "7", "2026-04-02"),                                   # in P
            sy.urow(2, "7", "2026-03-30"),                                   # March: unserved
            sy.urow(3, "7", "2026-02-10"),                                   # February
            sy.urow(4, "7", "2026-04-03", cone=20),                          # stored cone low not < 20
            sy.urow(5, "7", "2026-04-04", obs=30),                           # stored overhead not < 30
            sy.urow(6, "7", "2026-04-05", cvo=""),                           # ERA5 observer missing
            sy.urow(7, "7", "2026-04-06", cvh=""),                           # ERA5 horizon missing
            sy.urow(8, "176853", "2026-11-19"),                              # 19 Nov at Copt Hill
            sy.urow(9, "176875", "2026-11-19"),                              # Penshaw
            sy.urow(10, "176835", "2026-11-19"),                             # Angel
            sy.urow(11, "7", "2026-11-19"),                                  # 19 Nov elsewhere stays
            sy.urow(12, "176853", "2026-11-18"),                             # home location, other date stays
            sy.urow(13, "7", "2026-04-07", days=1),                          # not T+0
            sy.urow(14, "7", "2026-04-08", state="TRIAGED"),                 # batch_state not NULL/SCORED
            sy.urow(15, "7", "2026-04-09", state="SCORED"),                  # SCORED stays
            sy.urow(16, "7", "2026-04-10", cone=19, obs=29),                 # just inside both limits
        ]
        units, _ = ms.build_units(rows)
        pop, funnel = ms.population(units)
        self.assertEqual(sorted(u.eval_id for u in pop), [1, 11, 12, 15, 16])
        self.assertEqual(funnel[0][1], len(units))
        self.assertEqual(funnel[-1][1], 5)
        self.assertTrue(any("Feb and Mar" in lab for lab, _ in funnel))

    def test_latest_run_per_unit_wins(self):
        rows = [sy.urow(1, "7", "2026-04-02", lead_h=20), sy.urow(2, "7", "2026-04-02", lead_h=6, cone=50)]
        units, _ = ms.build_units(rows)
        self.assertEqual([u.eval_id for u in units], [2])          # the later run is the unit; it is not in P
        self.assertEqual(ms.population(units)[0], [])

    def test_y_and_baselines(self):
        u = ms.build_units([sy.urow(1, "7", "2026-04-02", cvo=50, cvh=60)])[0][0]
        self.assertTrue(ms.is_y(u))
        u = ms.build_units([sy.urow(2, "7", "2026-04-02", cvo=59, cvh=59)])[0][0]
        self.assertFalse(ms.is_y(u))
        self.assertTrue(ms.is_y(u, 50))
        u = ms.build_units([sy.urow(3, "7", "2026-04-02", trend=60)])[0][0]
        self.assertTrue(ms.b_any(u))
        u = ms.build_units([sy.urow(4, "7", "2026-04-02", upwind=61)])[0][0]
        self.assertTrue(ms.b_any(u))
        u = ms.build_units([sy.urow(5, "7", "2026-04-02", trend=59, upwind=10)])[0][0]
        self.assertFalse(ms.b_any(u))
        self.assertFalse(ms.b_any(ms.build_units([sy.urow(6, "7", "2026-04-02")])[0][0]))

    def test_stars_fall_back_to_rating(self):
        u = ms.build_units([sy.urow(1, "7", "2026-04-02", rating=5, sky=None)])[0][0]
        self.assertEqual(u.stars, 5)
        u = ms.build_units([sy.urow(2, "7", "2026-04-02", rating=5, sky=2)])[0][0]
        self.assertEqual(u.stars, 2)


class DrawTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows, cls.ycells = population_rows()
        cls.pop = pop_of(cls.rows)

    def groups(self, sample):
        return {(s.unit.ttype, s.unit.month) for s in sample}

    def test_all_y_dates_taken_with_homes_and_cap(self):
        sample, info = ms.draw_sample(self.pop, 5)
        y_cells = {u.cell for u in self.pop if ms.is_y(u)}
        self.assertEqual(info.y_cells, len(y_cells))
        self.assertEqual(self.ycells, len(y_cells))
        got = {s.unit.cell for s in sample if s.stratum == "Y"}
        self.assertEqual(got, y_cells)
        by_cell = {}
        for s in sample:
            by_cell.setdefault(s.unit.cell, []).append(s)
        for cell, ss in by_cell.items():
            homes = [s for s in ss if s.unit.location_id in ms.HOME_IDS]
            others = [s for s in ss if s.unit.location_id not in ms.HOME_IDS]
            self.assertEqual(len(homes), 3, cell)                   # every home-location P unit of a sampled date
            self.assertEqual(len(others), 8, cell)                  # 10 others available, capped at 8
            self.assertTrue(all(s.f_within == 1.0 for s in homes))
            self.assertTrue(all(abs(s.f_within - 0.8) < 1e-12 for s in others))

    def test_two_to_one_clear_dates_matched_on_event_and_month(self):
        sample, info = ms.draw_sample(self.pop, 5)
        y_by_g, clear_by_g = {}, {}
        for cell in {s.unit.cell for s in sample}:
            stratum = next(s.stratum for s in sample if s.unit.cell == cell)
            (y_by_g if stratum == "Y" else clear_by_g).setdefault((cell[1], cell[0][:7]), set()).add(cell)
        self.assertTrue(y_by_g)
        for g, ys in y_by_g.items():
            self.assertEqual(len(clear_by_g[g]), 2 * len(ys), g)
        self.assertEqual(set(clear_by_g), set(y_by_g))
        self.assertEqual(info.clear_cells_drawn, sum(len(v) for v in clear_by_g.values()))
        self.assertEqual(info.shortfall, [])
        self.assertEqual(info.uncovered, [])
        # no clear cell holds a Y unit
        clear_units = [s.unit for s in sample if s.stratum == "clear"]
        self.assertFalse(any(ms.is_y(u) for u in clear_units))

    def test_home_rule_when_home_units_are_absent(self):
        rows = [r for r in self.rows if r["location_id"] not in ms.HOME_IDS]
        sample, _ = ms.draw_sample(pop_of(rows), 5)
        self.assertTrue(sample)
        self.assertFalse(any(s.unit.location_id in ms.HOME_IDS for s in sample))

    def test_fixed_seed_reproducible(self):
        a, _ = ms.draw_sample(self.pop, 77)
        b, _ = ms.draw_sample(self.pop, 77)
        self.assertEqual([(s.unit.eval_id, s.weight) for s in a], [(s.unit.eval_id, s.weight) for s in b])
        c, _ = ms.draw_sample(list(reversed(self.pop)), 77)             # input order does not matter
        self.assertEqual([s.unit.eval_id for s in a], [s.unit.eval_id for s in c])
        d, _ = ms.draw_sample(self.pop, 78)
        self.assertNotEqual([s.unit.eval_id for s in a], [s.unit.eval_id for s in d])

    def test_weights(self):
        sample, _ = ms.draw_sample(self.pop, 5)
        w = {(s.stratum, s.unit.location_id in ms.HOME_IDS): s.weight for s in sample}
        self.assertAlmostEqual(w[("Y", True)], 1.0)
        self.assertAlmostEqual(w[("Y", False)], 1.25)                   # 8 of 10 others
        self.assertTrue(all(s.weight >= 1.0 for s in sample))

    def test_weights_recover_the_population_rate(self):
        n_pop = len(self.pop)
        true_rate = sum(1 for u in self.pop if ms.is_y(u)) / n_pop
        rates = []
        for seed in range(40):
            sample, _ = ms.draw_sample(self.pop, seed)
            # each cell's weights sum to its size and each group's clear cells to the group's, so the total is exact
            self.assertAlmostEqual(sum(s.weight for s in sample), n_pop, places=6)
            rates.append(sum(s.weight for s in sample if ms.is_y(s.unit)) / sum(s.weight for s in sample))
        naive = sum(1 for s in sample if ms.is_y(s.unit)) / len(sample)
        self.assertAlmostEqual(sum(rates) / len(rates), true_rate, delta=0.03)
        self.assertGreater(naive - true_rate, 0.03)                    # the unweighted sample is far off: weights matter

    def test_shortfall_and_uncovered_are_reported(self):
        rows = [sy.urow(1, "176853", "2026-04-01", y=True),             # a Y cell with no clear cell in its group
                sy.urow(2, "176853", "2026-05-01"), sy.urow(3, "176853", "2026-05-02")]   # clear cells, group has no Y
        sample, info = ms.draw_sample(pop_of(rows), 1)
        self.assertEqual([s.unit.eval_id for s in sample], [1])
        self.assertEqual(len(info.shortfall), 1)
        self.assertEqual(len(info.uncovered), 1)
        self.assertEqual(info.uncovered_units, 2)


class CliTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base = os.path.realpath(self.tmp.name)
        self.csv = os.path.join(self.base, "e.csv")
        rows, _ = population_rows(months=(4, 5), n_days=12)
        write_export(self.csv, rows)
        self.models = os.path.join(self.base, "m.json")
        shutil.copy(ml.DEFAULT_MODELS_PATH, self.models)
        self.out = os.path.join(self.base, "out")
        self.cache = os.path.join(self.base, "cache")

    def run_main(self, *extra, export=None):
        args = [export or self.csv, "--models", self.models, "--out", self.out, "--cache", self.cache,
                "--power-sims", "2", "--power-draws", "20"] + list(extra)
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = sm.main(args, base=self.base)
        return code, buf.getvalue()

    def test_stops_without_go(self):
        code, text = self.run_main()
        self.assertEqual(code, 0)
        self.assertIn("STOPPED. Nothing written", text)
        self.assertFalse(os.path.exists(os.path.join(self.out, "ml_fetch_list.csv")))
        for needle in ("Population funnel", "stratum Y", "stratum clear", "expected fetch days", "Power",
                       "true prec", "Assumptions, stated"):
            self.assertIn(needle, text)

    def test_go_writes_the_fetch_list(self):
        code, text = self.run_main("--go")
        self.assertEqual(code, 0)
        path = os.path.join(self.out, "ml_fetch_list.csv")
        self.assertTrue(os.path.isfile(path))
        with open(path, newline="") as f:
            rows = list(csv.DictReader(f))
        self.assertEqual(list(rows[0]), list(ms.FETCH_LIST_COLUMNS))
        self.assertEqual(len(ms.read_fetch_list(path)), len(rows))
        self.assertTrue(all(r["stratum"] in ("Y", "clear") and float(r["weight"]) >= 1 for r in rows))
        self.assertIn("wrote", text)

    def test_default_daily_calls_is_600(self):
        self.assertEqual(ms.DEFAULT_DAILY_CALLS, 600)

    def test_cost_estimate_counts_points(self):
        rows = [sy.urow(1, "176853", "2026-04-01", y=True)]
        pop = pop_of(rows)
        models = ml.load_models(self.models, self.base)
        sample, _ = ms.draw_sample(pop, 1)
        dedup, naive, todo, groups, days = sm.cost(models, sample, self.cache, 600)
        # one unit: UKMO 4 points x 2 runs + 3 voters x 4 points + ECMWF 1 point = 21 weighted calls
        self.assertEqual((dedup, naive, todo), (21, 21, 21))
        self.assertAlmostEqual(days, 21 / 600.0)

    def test_cost_dedup_across_units_sharing_a_point(self):
        rows = [sy.urow(1, "1", "2026-04-01", y=True), sy.urow(2, "2", "2026-04-01", y=True)]   # same coordinates
        sample = [ms.Sampled(u, "Y", 1.0, 1.0) for u in ms.build_units(rows)[0]]
        models = ml.load_models(self.models, self.base)
        dedup, naive, _, _, _ = sm.cost(models, sample, self.cache, 600)
        self.assertEqual((dedup, naive), (21, 42))

    def test_paths_are_refused(self):
        other = tempfile.TemporaryDirectory()
        self.addCleanup(other.cleanup)
        out_csv = os.path.join(other.name, "e.csv")
        shutil.copy(self.csv, out_csv)
        txt = os.path.join(self.base, "e.txt")
        shutil.copy(self.csv, txt)
        for label, args, export in (
                ("export outside", [], out_csv), ("export not csv", [], txt),
                ("export missing", [], os.path.join(self.base, "none.csv")),
                ("out outside", ["--out", other.name], None), ("cache outside", ["--cache", other.name], None),
                ("models outside", ["--models", os.path.join(other.name, "m.json")], None),
                ("models not json", ["--models", txt], None), ("dotdot", ["--out", self.base + "/../x"], None)):
            code, text = self.run_main(*args, export=export)
            self.assertEqual(code, 2, label)
            self.assertIn("REFUSING PATH", text, label)
        self.assertFalse(os.path.exists(self.out))

    def test_bad_input_exit_1(self):
        write_export(self.csv, [sy.urow(1, "7", "2026-03-01")])        # nothing in P (March)
        code, text = self.run_main()
        self.assertEqual(code, 1)
        self.assertIn("population is empty", text)


class PowerTest(unittest.TestCase):
    def test_power_table_shape_and_direction(self):
        rows, _ = population_rows(months=(4, 5, 6, 7), n_days=20)
        sample, _ = ms.draw_sample(pop_of(rows), 3)
        evs = sm.evs_for_power(sample)
        table = st.power_table(evs, sims=6, draws=60, seed=9)
        self.assertEqual([r["precision"] for r in table], [0.6, 0.7, 0.8])
        for r in table:
            for k in ("criterion_2", "criterion_3", "criterion_4", "minimums"):
                self.assertTrue(0.0 <= r[k] <= 1.0)
            self.assertGreater(r["mean_sl2_units"], 0)
        self.assertGreaterEqual(table[2]["criterion_2"], table[0]["criterion_2"])
        again = st.power_table(evs, sims=6, draws=60, seed=9)
        self.assertEqual(table, again)                                  # reproducible

    def test_simulated_precision_matches_the_target(self):
        rows, _ = population_rows(months=(4, 5, 6), n_days=30)
        sample, _ = ms.draw_sample(pop_of(rows), 3)
        evs = sm.evs_for_power(sample)
        import random
        sim = st.simulate_flags(evs, 0.7, random.Random(1), 0.5)
        t = st.totals(sim)
        self.assertAlmostEqual(st.s_precision(t), 0.7, delta=0.15)
        self.assertAlmostEqual(st.s_recall(t), 0.5, delta=0.15)


if __name__ == "__main__":
    unittest.main()
