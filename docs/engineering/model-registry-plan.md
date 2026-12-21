# Model registry plan: one enum line adds a model

Owner decision, 2026-12-21. `EvaluationModel.selectable()` says setting the flag "is all it takes" to add a model.
That is only true of visibility. The request rules, the token ceiling, the strategy map and the local H2 columns were
separate edits, and forgetting the request rules or the ceiling is silent: a thinking model gets a 512-token ceiling.
One PR per phase, each branched from `main` after the previous one merges.

## Phase 1: the enum carries the facts (no request for an existing model changes)

1. `EvaluationModel` constants take required arguments: label, version, `Model`, selectable, `PricingTier`, and a new
   nested `RequestStyle`: `PLAIN` (HAIKU, SONNET, SONNET_ET, OPUS, OPUS_ET, WILDLIFE), `LOW_EFFORT_NO_THINKING`
   (HAIKU_55), `LOW_EFFORT_ADAPTIVE` (SONNET_55). Add `getLabel()` and `requestStyle()`. `pricingTier()` returns the field.
   Constant names, order, ids and versions do not change.
2. `ModelRequestSupport.usesLowEffort / disablesThinking / thinksAdaptively` read `requestStyle()`; none names a model.
   `getMaxTokens()` gives every `LOW_EFFORT_ADAPTIVE` model 4096. The 1024 for SONNET and SONNET_ET and 512 otherwise stay.
3. `EvaluationConfig.evaluationStrategies` is built by looping over `selectable()`, plus `WILDLIFE`; same keys as today.
4. `SkyRatingEvalOverviewService.modelLabel` goes; callers use `getLabel()`. Label text is unchanged.
5. `LocalH2EnumWidener.TARGETS` gains the four missing model columns: `model_selection.active_model`,
   `api_call_log.evaluation_model`, `job_run.evaluation_model`, `forecast_evaluation.evaluation_model`.
6. Frontend guard: a Vitest test reads `EvaluationModel.java` from the repository, takes every constant except
   `WILDLIFE`, and fails, naming the constant, unless `modelLabels.js` has the same label as the enum, `skyEval.js` has a
   `MODEL_COLOURS` and a `SWATCH_CLASS` entry, `index.css` declares the token in every theme block that declares
   `--color-model-other`, and (selectable models only) `ModelSelectionView` has a speed and a batch description. It must
   fail if it parses no constants. The frontend labels stay static on purpose.
7. Tests assert a table of the request shape per model, so a wrong style on an existing constant fails.
8. Correct the `selectable()` Javadoc so that it states exactly what one line gives and what the frontend still needs.

## Phase 2: test Haiku 5.5 with thinking on, and the price correction (owner, 2026-12-21)

Haiku 5.5 was rejected for Near-Term on 2026-11-02 (90% on the Sky Eval; all 24 misses were Steel Rigg, rated 2 against the
owner's 4). It has only been run with thinking off at low effort. The question is whether thinking fixes that morning.
Near-Term on Sonnet 5.5 costs about $70 a month at the corrected price; Haiku 5.5 with thinking is guessed at about $8 (500
extra output tokens a rating, unmeasured).

1. A separate constant, `HAIKU_55_T` ("Haiku 5.5 (thinking)", 10 characters, the column limit), sharing Haiku 5.5's model id
   and price tier, declared after `HAIKU_55`, with a new request style: adaptive thinking, effort **medium**, and the 4096
   thinking allowance. `HAIKU_55` itself keeps sending thinking off.
2. **Selected for nothing**, and excluded from the weekly eval by a Flyway migration that inserts its
   `sky_rating_eval_model_exclusion` row (the opt-out rule itself is unchanged), proved by a Testcontainers test. Not offered to Ask.
3. The two constants share an id, so anything that resolves a model from a response (`resolveEvaluationModel`,
   `fromModelId`) returns `HAIKU_55`. The Sky Eval takes the model from its run row, so the test is sound; check that when
   building. **Production use would log these calls as `HAIKU_55`, so that must be solved before it is ever selected.** Until
   then it is **eval-only**: `ModelSelectionService.allowedModels` leaves it out for every run type, so Run Config does not
   offer it and the API refuses it.
4. The owner runs 8 per fixture beside Sonnet 5.5. It passes only if Steel Rigg returns to the owner's 4, the in-range
   percentage is no lower than Sonnet 5.5's in the same check, and repeat agreement is no lower than Sonnet 5.5's.
5. A pass does not switch Near-Term. The next step would be a comparison with Sonnet on real forecasts for one to two
   weeks, which needs its own plan. A fail is recorded in `claude-cost-ledger.md`, and the next Haiku gets the same test.
6. Sonnet 5.5 cache-read rate $0.20 to **$0.10** per million tokens (0.05x input), in `CostProperties` and
   `application-example.yml`. Checked on Anthropic's pricing page on 2026-12-21. Past `api_call_log` costs are not rewritten.
   Note it in `claude-cost-ledger.md`: Sonnet 5.5 figures recorded before this date overstate the cache-read share by 2x.
7. `PromptReplayBatch` prices cache reads at 0.1x for every model: make it 0.05x for Sonnet 5.5.
8. An `application.yml` copied from the example (gitignored) keeps the old 0.20 and overrides the new default. The PR
   body tells the owner to check production's.

## Phase 3: Sonnet 5.6

1. `anthropic-java` 3.24.0 to 3.26.0 (typed `CLAUDE_SONNET_5_6` and `StopReason.SCHEMA_ENFORCEMENT_FAILED`).
2. `SONNET_56("Sonnet 5.6", "5.6", Model.CLAUDE_SONNET_5_6, true, PricingTier.SONNET_55, LOW_EFFORT_ADAPTIVE)`, declared
   after `SONNET_55`. It shares the tier because all five published rates are equal. It is selectable, never a default.
3. The price correction shipped with Phase 2 (the Haiku test); 5.6 shares the corrected tier.
4. `stop_reason: schema_enforcement_failed` (HTTP 200, output does not match the schema) is a failed, billed reply in all
   four stop-reason checks: `ClaudeEvaluationStrategy.checkStopReason`, `BatchResultProcessor.rejectedStopReason`,
   `AuroraBatchPass`, `SkyRatingEvalBatchClient`. Error type `EvaluationFailure.TYPE_REPLY_UNREADABLE`; never parsed.
   `AuroraBatchPass.failRejectedResponse` is a two-way refusal/truncation choice today and must become three-way, so
   the new reason is not logged as a `max_tokens` truncation.
5. Ask keeps its list: 5.6 rejects forced `tool_choice` as 5.5 does. The two notes in `ModelSelectionView` that name
   Sonnet 5.5, and the Javadoc in `ModelSelectionService` and `AskProperties`, cover both models.
6. Frontend entries the Phase 1 guard demands, with a colour distinct from the other model colours in each theme.
7. **Sonnet 5.6 is selected for nothing** (owner). No `model_selection` row changes, and a Flyway migration inserts a
   `sky_rating_eval_model_exclusion` row for `SONNET_56`, so the weekly eval starts with it unticked; the owner ticks it
   in Operations → Sky Eval. The opt-out rule itself is unchanged for later models. A Testcontainers test proves the row,
   and that deleting it (the tick) schedules the model.
8. `PromptReplayBatch.price()` (the paid replay harness, `src/test`) and `scripts/far-cloud-p1/replay_set.py` `PRICES` get 5.6.
9. Not changed: the CI model (`SKY_MODEL`), prompt-regression assertions, landing copy.

## Phase 4: cost beside quality in the Sky Eval (owner, 2026-12-21)

The page judges models on the in-range percentage alone, though each run already stores cost and tokens. Outline; the build
detail is written and reviewed when Phase 3 merges.

1. Serve and show, beside the in-range percentage in the All models table and the lane cards: **output tokens per
   rating**, **cost per rating**, and an **estimated monthly cost** in the lane's production run type. All derived on the server.
2. One price basis: batch prices, as production pays. Weekly runs are batch and manual runs are not (2x), so a manual
   run is converted or left out, never averaged in raw. The existing `costPerRatingGbp` feeds the manual-run estimate and
   keeps its meaning.
3. A migration adds cache-read, cache-write and 1-hour cache-write tokens to `sky_rating_eval_run`, nullable, so a run
   can be repriced and a cache-filling run told from a cache-reading one. Old rows stay null and are never shown as zero.
4. Runs priced before the Phase 2 correction overstate Sonnet 5.5 and cannot be repriced: they are left out of the cost
   comparison (not of the token one), and the page says when there is no comparable cost yet.
5. The monthly estimate states its basis (measured request count for the run type times cost per rating) and is absent,
   not zero, without one. Eval fixtures are not the production mix, so it is labelled an estimate.

## Phase 5: drop the `headline` output field from sky ratings (queued, owner 2026-12-21)

Expected saving about 6% of the Sonnet sky-rating cost (ledger, "Prompt trims"), roughly $5 a month. Its own PR after Phase 4, so
that it does not blur the Sonnet 5.6 comparison and the new cost columns can measure the saving. Ask must read the served `summary` in its place; every other reader of
`claudeHeadline` and the stored column is to be listed and checked before the build, and stored headlines stay readable.
It changes the prompt and the output schema, so it waits for the owner's Haiku 4.5 Sky-Rating Eval (8 runs) before merge.
The ratings of the bluebell and woodland lanes are the same question on their own prompts and are decided in that plan.

## Model retirement (checked on Anthropic's deprecations page, 2026-12-21)

None of these is deprecated, and Anthropic gives at least 60 days' notice. "Not sooner than" dates: **Haiku 4.5, 15 October
2026 (already passed)**; Sonnet 4.6, 17 February 2027; Sonnet 5.5, 28 September 2027; Haiku 5.5, 7 October 2027;
Sonnet 5.6, 21 December 2027.

- **Haiku 4.5 is the exposed model.** Batch Far-Term runs on it and `ModelSelectionService.getActiveModel` falls back to it when
  a run type has no row. Phase 2's test therefore also decides whether Haiku 5.5 with thinking can take Far-Term; if it
  fails, the fallback there is Sonnet (about $14 a month against about $5.50). The code default needs moving before Haiku
  4.5 retires, as its own change.
- **Sonnet 5.6 takes over from 5.5 once proven** (owner): Sky Eval no worse than Sonnet 5.5 in the same check, then the owner
  switches the `model_selection` rows in Operations. If Haiku takes Near-Term first, 5.6 replaces 5.5 wherever it is still used.

## Review

One adversarial review before the build (2026-12-21) found no blocker. It added the three-way aurora mapping, the replay
harness prices and the `application.yml` check, and
confirmed that Phase 1 reproduces today's requests and strategy map for all eight constants. The owner then put the
Haiku test ahead of Sonnet 5.6 (same day): Sonnet 5.5 already scores 100%, so 5.6 can at best match it.
