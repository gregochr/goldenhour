# Far-Term on Haiku 5.5 (thinking)

**Status:** 2026-12-22. Phases 0 and 3 done (Phase 0's one failed bar accepted by the owner); Phase 1 being built. Production not
switched: the owner switches both batch run types as soon as the release is live. Follows `model-registry-plan.md`, Phase 2.

## Why

Batch Far-Term (T+2, and T+3 when settled) runs on Haiku 4.5. The case for moving it is quality and
retirement, **not money**.

| Sky Eval, 22 Dec 2026, 8 runs a fixture | In band | Same rating on repeats | Same stars as Sonnet 5.5 |
|---|---|---|---|
| Haiku 5.5 (thinking), runs 87 and 88 | 175/176 | 92.0%, 95.5% | 163/176 (93%) |
| Haiku 4.5, run 84 | 87/88 | 95.5% | 66/88 (75%) |
| Sonnet 5.5, run 86 | 88/88 | 100% | (the yardstick) |

- **Closer to Sonnet.** Near-Term re-rates the same places on Sonnet, so agreement means fewer stars that
  move only because the model changed.
- **Haiku 4.5 is exposed.** Anthropic's "not sooner than" retirement date for it (15 October 2026) has passed.
- **The saving is small.** Production, 30 days to 22 Dec: Far-Term cost **$2.32** (2,427 sky and 243 woodland
  calls). Haiku 5.5 (thinking) should be about a quarter to a third of that, so it saves under $2 a month.

**Near-Term** is where the money is, and has its own stage and its own bars (Phase 3). It passed them on 2026-12-22. **Out of scope:** prompts, schema and regression assertions do not change.

## Phase 0: evidence on real forecasts (no production change)

The Sky Eval is 11 skies. This asks the same question of real ones, and answers the neighbour question the
eval cannot.

1. **Sample: every stored T+2/T+3 sky prompt written under today's prompt**, excluding woodland, bluebell and wildlife
   places. Today's prompt first ran on 3 December, so select on the two current `forecast_evaluation.prompt_hash` values
   (inland `90f822a7...`, coastal `0368012b...`). Older stored messages lack the rating-cap labels added on 27 November
   (#1970), and replaying them under today's system prompt would test a pairing production never sends. On 22 December
   that is **1,270 prompts over 21 windows: 170 same-cell groups and 2,354 near-twin pairs**.
2. **Export**, read-only: `forecast_evaluation_prompt.user_message` to `<evaluation_id>.inland.txt` or `.coastal.txt`. The hash
   gives the suffix exactly. Do not use `replay_set.py`'s tide-type rule, which misfiles places with no tide data.
   Beside it write a manifest: evaluation id, location id, latitude and longitude, `grid_lat`/`grid_lng`, target date and type,
   run hour, days ahead, and solar-horizon low, mid and high cloud.
3. **Run** `PromptReplayHarnessTest` in batch mode, `REPLAY_N=1`, `REPLAY_MODELS=HAIKU_55_T,HAIKU,SONNET_55`: about 3,800
   calls, **about $5** on the real key. The harness prints its own estimate and submits nothing until
   `REPLAY_CONFIRM_COST` is set. Its rating is the sky rating, before any tide adjustment, which is the one wanted.
4. **A small analysis script** joins `runs.csv` to the manifest, because the harness reports per prompt only. It reuses the
   definitions in `scripts/measurements/same-cell-rating-spread/` (near twins: within 12 km, same run, window and horizon,
   each cloud layer within 5 points). Sonnet writes it, with tests, in its own small PR.
5. **Regression suite**: `SkyRatingRegressionTest` with `-Dsky.runs=8`, once on `HAIKU_55_T` and once on `HAIKU` as the baseline.
   Its assertions are not touched; only the per-fixture pass counts are read.

**Pass, decided before the run.** Every comparison uses only the prompts (or pairs) that all three models rated.

| Question | Bar |
|---|---|
| Near-twin pairs 2 or more stars apart | no more than half Haiku 4.5's rate in this replay (its stored rate is 142 of 2,354, 6.0%) |
| Same-cell groups 2 or more stars apart | not above Haiku 4.5's (stored: 8 of 170; too few to ask for more) |
| Same stars as Sonnet 5.5 | at least 5 percentage points above Haiku 4.5's share |
| 2 or more stars from Sonnet 5.5 | not above Haiku 4.5's share |
| Mean rating against Sonnet 5.5 | within 0.25 stars, so Far-Term does not shift up or down as a block |
| No usable rating: refused, truncated, unreadable, or a reply with no `rating` (counted separately) | under 1% in all |
| Regression suite | each gated fixture passes at least 7 of 8, unless Haiku 4.5 also falls below 7 on it |

A fail stops here and is recorded in `claude-cost-ledger.md`.

### Result, 2026-12-22: replay passed every bar, regression suite failed its bar

| Question | Haiku 5.5 (thinking) | Haiku 4.5 | Sonnet 5.5 | |
|---|---|---|---|---|
| Near-twin pairs 2+ stars apart, of 2,354 | 34 (1.4%) | 198 (8.4%) | 29 (1.2%) | pass |
| Same-cell groups 2+ stars apart, of 170 | 3 | 9 | 1 | pass |
| Same stars as Sonnet 5.5, of 1,270 | 845 (66.5%) | 628 (49.4%) | | pass |
| 2+ stars from Sonnet 5.5, of 1,270 | 6 (0.5%) | 172 (13.5%) | | pass |
| Mean rating | 3.09 | 2.81 | 3.23 | pass |
| No usable rating | 0 | 0 | 0 | pass |
| Regression suite, gated fixtures under 7 of 8 | **2** | 1 | not run | **fail** |

- **The regression misses are on sub-scores, not stars.** All 88 star ratings were in band. Copt Hill 15 Mar passed 5 of 8
  (Red Sky 42, above its limit, three times) and Low Hauxley 6 of 8 (Golden Hour 50, below its limit, twice). Haiku 4.5 passed
  both 8 of 8. Its own failures were on stars: Middling 6 of 8, and Copt Hill 2 Dec 7 of 8.
- **It is more cautious than Sonnet.** 242 of Sonnet's 581 four-star ratings came back as 3, so it gave 379 fours.
- **Phase 3 warning.** At this horizon Sonnet 5.5 itself had 1.2% of near-twin pairs 2+ apart, above Phase 3's 1% bar, and
  the mean gap (0.146) is just inside Phase 3's 0.15.
- Output averaged 771 tokens a reply, not 575.

**Owner exception, 2026-12-22.** By the rule above this was a fail. The owner saw these numbers and accepted the two
sub-score misses, so Phase 1 goes ahead. The regression assertions are unchanged and the bar is not rewritten.

## Phase 1: record the right model (one PR)

**The problem.** `HAIKU_55` and `HAIKU_55_T` share the id `claude-haiku-5-5`. A batch result carries only that id, and
`BatchResultProcessor.resolveEvaluationModel` returns the first constant with it, `HAIKU_55`. So `api_call_log` and
`forecast_evaluation` would name the wrong model, and Run Config and the Sky Eval cost columns would find no rows
for the active one. Cost would still be right: the two share a price tier.

**The fix: the batch row remembers which models it asked for.**

1. **V240** (check the number when building): `forecast_batch.request_models VARCHAR(100) NULL`, the distinct
   `EvaluationModel` names in the batch, comma-separated. One name is not enough: 29 of 1,498 past batches mixed two
   models, and a retry batch can too.
2. `EvaluationServiceImpl.submitForecast` passes its tasks' models to `BatchSubmissionService.submit`, which sets the
   column **when the row is created**, never afterwards: the row can be polled as soon as it exists.
3. A new `resolveEvaluationModel(String modelId, <the batch's models>)` returns the one listed model whose id matches.
   With no list (old rows, aurora), no match, or a name it does not know, it behaves exactly as today and never throws.
4. If a batch lists both constants, the id cannot separate them: use today's answer and log a WARN. This needs
   Near-Term on plain Haiku 5.5, which was rejected on 2026-11-02, and only the label would be wrong.
5. All three forecast uses take the new form: the accepted reply, the rejected reply, and `persistTokenUsage`. The
   `ORPHANED BATCH` log line also prints the names, because its recovery is a hand-inserted row.

*Rejected alternatives:* a marker in `custom_id` (four id formats and their parser change, and a rollback with a batch
in flight would reject the paid results, as the `-f` note in `CustomIdFactory` describes); and inferring it from a
thinking block in the reply (adaptive thinking may produce none).

**Make it selectable, for Far-Term and Near-Term.** (Near-Term added by the owner on 2026-12-22, after Phase 3 passed.)

6. `ModelSelectionService.allowedModels` offers `HAIKU_55_T` for `BATCH_FAR_TERM` and `BATCH_NEAR_TERM` and no other run type. `isEvalOnly()`
   goes. The API still refuses it elsewhere, with a 400. Any run type that then allows every selectable model drops
   out of `allowedByRunType` in `GET /api/models`; the screen already reads a missing key as "all".
   (2026-12-23: `BRIEFING_GLOSS` offers it too; see `claude-cost-ledger.md`.)
7. `ModelSelectionView` text no longer says "for the Sky Eval only". Correct the comments there and in `modelsApi.js`, and
   the Javadoc on `EvaluationModel`.

**Tests**
- An accepted Haiku 5.5 sky reply in a batch listing `HAIKU_55_T` is stored as `HAIKU_55_T` in `api_call_log` and
  `forecast_evaluation`. A refused or truncated one, and any woodland or bluebell one, is checked in `api_call_log` only:
  those never write the other table. The same reply with a null column, or an unknown name, is stored as `HAIKU_55`.
- A batch mixing `SONNET_55` and `HAIKU_55_T` stores each reply under its own model.
- A batch listing both Haiku 5.5 constants stores `HAIKU_55` and warns.
- The column is already set on the entity passed to the first `save`.
- `allowedModels` is asserted exactly for every run type. Existing tests that pin the eval-only rule change:
  `ModelsControllerTest`, `ModelSelectionServiceTest`, `EvaluationModelTest`.
- The migration has a Testcontainers test (CI only).

**Docs in the same PR:** `pipeline.md`, `database-migrations.md`, `api-endpoints.md`, `model-registry-plan.md`, a
`changelog.d/` entry. **Gates:** the full backend ladder, the five frontend commands, an adversarial review of the
diff, CI and Codex.

**Deploying this changes nothing by itself.** Far-Term stays on Haiku 4.5 and Near-Term on Sonnet 5.5 until the owner
switches them.

## Phase 2: switch and watch (owner)

**Owner decision, 2026-12-22:** Batch Far-Term and Batch Near-Term both move to Haiku 5.5 (thinking) as soon as the release
is live, together, with no waiting week and no waiting night. This replaces the earlier order (Far-Term first, Near-Term
once it had held for a week).

1. On release day the owner sets Batch Near-Term and Batch Far-Term to Haiku 5.5 (thinking) in Run Config and ticks it for
   the weekly Sky Eval.
2. After the first overnight run, check for both run types that new **scored** rows (T+0/T+1 and T+2/T+3) say `HAIKU_55_T`,
   that failures are under 1%, and that the cost a call matches Phase 3 (Near-Term) and Phase 0 (Far-Term). A pending
   far-term row still names the Near-Term model until it is scored; that is today's behaviour and is left alone.
3. After 7 nights, re-run `scripts/measurements/same-cell-rating-spread/` from the switch date for both, and read the
   woodland ratings by eye. **Woodland and bluebell use their own prompts, which neither the Sky Eval nor Phases 0 and 3
   test.** They are about 11% of Near-Term calls (1,732 of 15,694 in the Phase 3 cost table), so compare the new woodland
   ratings with Sonnet's recent ones in the first days, not only at 7 nights.
4. **Undo, per run type, in Run Config:** Far-Term back to Haiku 4.5, Near-Term back to Sonnet 5.5. No deploy. Batches in
   flight finish and are recorded correctly.
5. Once it has held, a docs change moves the owner rule in `CLAUDE.md` step 6 and `dev-and-testing.md` (prompt changes
   wait for the owner's **Haiku 4.5** eval) to the new model, and corrects the models named under `CLAUDE.md`'s invariants.

**Not covered here:** the code still falls back to Haiku 4.5 when a run type has no row, and the gloss run types use
Haiku 4.5. Both need moving before it retires, as their own change.

## Phase 3: Near-Term (added 2026-12-22 at the owner's request)

**What it would save.** Production, 22 Nov to 21 Dec, with Sonnet 5.5 cache reads at the corrected price:

| | 30 days | Share |
|---|---|---|
| All app Claude calls | $44.04 | 100% |
| Near-Term on Sonnet 5.5 (13,962 sky and 1,732 woodland calls) | $34.44 | 78% |
| Near-Term on Haiku 5.5 (thinking), estimated at Phase 0's 771 output tokens a call | about $4 | |

That is about $30 (£23) a month, or roughly 70% off the whole bill. Winter volumes.

**The rule it changes.** `claude-cost-ledger.md` ("Remaining levers", 2026-11-04) keeps Near-Term on Sonnet 5.5 until a Haiku
matches it on the Sky Eval (100%, same rating on every repeat). Haiku 5.5 (thinking) does not: 175/176, and 92% to 95.5%.
The owner decided on 2026-12-22 that the bars below replace that rule for this model. Near-Term is the last rating a reader sees.

1. **Start only if Phase 0 passes** (it failed one bar, accepted by the owner for Phase 1; see its result). Its Sonnet comparison is an early read at T+2/T+3, not evidence for T+0/T+1.
2. **Sample** stored T+0/T+1 sky prompts on the current prompt (10,012 since 3 December). Take whole runs, one picked at
   random for each window and horizon, so neighbours stay together: about 2,500 prompts.
   **As drawn, 2026-12-22 (seed 20261222), before any replay:** one run for each window and horizon came to 5,266 prompts,
   too many for the budget, so whole runs were then taken in random order up to a cap of 2,350: **2,166 prompts in 20 runs, 3,547
   near-twin pairs, 309 same-cell groups**. Stored Sonnet had 10 of those pairs (0.3%) 2+ apart. Sunrises are
   two thirds of it, and only one prompt was stored at 1 star.
3. **Replay** `HAIKU_55_T` twice and `SONNET_55` once, about $7. The stored rating is Sonnet's own answer to the same prompt, so
   stored against fresh shows how often Sonnet disagrees with itself: the fairest limit to hold Haiku to.
4. **Bars (owner, 2026-12-22, set before the run).** The Sky Eval bands are the guardrail: they are the owner's acceptable
   answers, so moving between two in-band ratings is not an error. Real forecasts have no bands, so there the guardrails are
   large disagreements, with Sonnet and between neighbours.

| Question | Bar |
|---|---|
| Sky Eval in band, 8 runs a fixture, runs pooled | at least 99% (175/176 on 2026-12-22) |
| 2 or more stars from fresh Sonnet 5.5 | at most 1% |
| Near-twin pairs 2 or more stars apart | at most 1% (Sonnet 5.5 measured 0.2% to 0.3% in October) |
| Mean rating against Sonnet 5.5 | within 0.15 stars, so ratings do not drift as a block |
| No usable rating | under 1% |
| Same stars as Sonnet 5.5; same stars on its own repeat | reported beside Sonnet against itself, **no bar** |

5. **Read the disagreements.** Every case 2 or more stars apart, and a sample of the rest, goes to the owner. Sonnet is the
   yardstick, not the truth.
6. **It passed.** `allowedModels` offers the model for `BATCH_NEAR_TERM` and the ledger rule is rewritten, both in the Phase 1
   PR. The owner switches in Run Config on release day, with Far-Term (Phase 2). Undo is the same setting.

### Result, 2026-12-22: passed every bar

2,166 prompts, all rated by both models; $6.46 before primers. Judged by `analyse_near_term.py`, committed before the run.

| Question | Bar | Haiku 5.5 (thinking), run 1 | run 2 | Sonnet 5.5 against its stored self |
|---|---|---|---|---|
| Sky Eval in band | at least 99% | 175/176 (99.4%), both eval runs pooled | | 88/88 |
| 2+ stars from fresh Sonnet | at most 1% | 10 (0.46%) | 7 (0.32%) | 2 (0.09%) |
| Near-twin pairs 2+ apart, of 3,547 | at most 1% | 30 (0.85%) | 15 (0.42%) | fresh 19 (0.54%), stored 10 (0.28%) |
| Mean against fresh Sonnet | within 0.15 | -0.031 | -0.012 | +0.009 |
| No usable rating | under 1% | 0 | 0 | 0 |
| Same stars as fresh Sonnet | none | 67.0% | 67.1% | 88.9% |

- **A third of ratings would differ from Sonnet's, nearly all by one star.** Haiku matched itself on 80.6%, and was never 2+ apart.
- **Coastal places are weaker** (486 prompts, no bar was set for them): mean -0.17 and -0.13, twins 2+ apart 1.06% and 0.80%.
- **Five prompts were 2+ stars from Sonnet on both runs.** Redcar 12 Dec (1, 1 against 4) called the sky cloudless though the
  antisolar side was overcast. Holy Island Causeway 20 Dec (2, 2 against 4) went against a `rate 4` label. Gordale Scar twice (4, 4
  against 2) gave little weight to 92% to 99% low cloud overhead. Low Hauxley 23 Dec (4, 4 against 2, stored 3).
- **The first two are not a pattern.** Of 205 `rate 4` labels Haiku gave a 4 to 99 and 104, Sonnet to 121. Of 32 skies clear overhead
  and sunward with cloud behind, Haiku gave one a 1.
- Cost was $0.000284 a call against $0.00241, so Near-Term would be about $4.50 a month against $34.44.

## Owner decisions

1. Approve about $5 of API spend for the Phase 0 replay, plus two regression runs (cost not estimated here).
2. Confirm the pass bars before the run. (1 and 2 approved 2026-12-22.)
3. Phase 3 bars: agreed 2026-12-22. Its spend (about $7) approved 2026-12-22, with Phase 0's failed bar known.

## Review

One adversarial review against the code (2026-12-22). The design in Phase 1 held: every forecast batch row is created in one
place and every forecast reply is resolved in one class. It corrected Phase 0's sample (it mixed two prompt versions), the
missing manifest and analysis script, the coastal rule, the missing Haiku 4.5 regression baseline and loose pass bars, and
one Phase 1 test that could not have passed.
