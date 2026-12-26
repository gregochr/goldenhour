# AGENTS.md — backend (Java / Spring Boot 4)

Context for AI code review of the Java backend. Read this before flagging anything:
several of this project's most bug-shaped constructs are deliberate, documented
decisions. Flagging them as defects is noise; the real review value is in what
this file does *not* cover.

## Build & verification

- `cd backend && ./mvnw compile -q` — fast compile check (no Docker).
- `./mvnw checkstyle:check` — fails fast on style (120-char lines, Javadoc on
  public types, methods and constructors, no unused imports, 4-space indent).
- ⚠️ **There is NO Docker on this machine.** Never tell anyone to start it. The
  `IntegrationTestBase` classes under `src/test/java/.../integration/` need
  Testcontainers, so every local run must pass `-Dtest='!**/integration/**'`:
  `./mvnw clean verify --batch-mode -Dtest='!**/integration/**' -DfailIfNoSpecifiedTests=false`
  (it runs JaCoCo — **95% line and 90% branch coverage per class**, with a few named
  classes held to their own figures in `pom.xml` — and SpotBugs).
- ⚠️ **CI is the only place a migration is proven BEFORE merge** — not the only
  place it ever runs. `application-dev.yml` and `application-prod.yml` both set
  `spring.flyway.enabled: true` against Postgres, so production migrates at
  startup. But the *default* local paths never do: `application-local.yml` and
  the default test profile are H2 with Flyway off. The only pre-merge execution
  is `IntegrationTestBase` (Postgres Testcontainer), which needs the Docker this
  machine lacks. So a migration PR is *pending CI*, not "unverified" — write the
  Testcontainers test, run the local gate, read CI's Backend job before merging.
  Write migrations for **Postgres**; the default local loop never executes them,
  so do not contort them for H2.
- Gate on Maven's **exit code**, never on grepping its output.

## Code Review Rules

Focus on: correctness bugs, concurrency issues (the app uses virtual threads and
a shared `ThreadPoolTaskScheduler`), resource handling, missed null paths on
nullable record components, and Flyway migration safety. Skip style nits —
Checkstyle and SpotBugs gate those in CI.

### Deliberate decisions — do NOT flag these as bugs

1. **Two calendars, one clock — on purpose.** All `daysAhead` / horizon
   derivation routes through `util/ForecastHorizon` with an injected `Clock`.
   "Today" is the **Europe/London** civil date; `now` comparisons against solar
   event times stay **UTC**. `ForecastHorizon`'s javadoc enumerates the sites
   deliberately still on UTC (currently none)
   and a separate list of known-unfixed ones. A mixed-calendar file is not
   automatically wrong — check the javadoc lists before flagging. Aurora night
   selection uses an **instant** (`now.isBefore(dawn)`), not a calendar date, and
   must stay that way. The two aurora *task* dates are labels only — nothing
   interprets them.

2. **Two tide axes, never merged.** *What kind* of tide event (spring/king) is
   **lunar** (`LunarPhaseService`, delegating all astronomy to `solar-utils`);
   *which dates* and *how big* are **measured from stored heights**
   (`TideSizeIndex`, per-location thresholds). Never OR the height test into the
   king label; never make spring lunar-only. King trumps spring **per day**,
   never per window. Both hot-topic strategies must fetch slots via
   `findTidalSlot` (the narrower accessors NPE on a run's lagging days).
   `classifyTide` measures perigee from the syzygy instant, not per date.

3. **`forecast_evaluation` is a live second engine, not legacy.** The map view
   (`GET /api/forecast`) and the calibration gate read it. Do not propose
   removing it or "consolidating" it in a review — the dual-engine
   consolidation is a tracked architecture item, not a cleanup. Note also: no
   store keeps per-run rating history; `cached_evaluation` and `forecast_score`
   are latest-wins by design. Likewise `cloud_verification`'s
   `deleteIncompleteVerifications` names only the observations the sampling
   REQUIRES: the recorded-only columns (the V175 far-point mid/high/dark-side
   readings, V187's `observer_temp_c`/`observer_dew_point_c`) must never join
   it, or the first run after the deploy re-walks the whole history.
   `outcome_rating` follows the column-scoped-update rule (the `app_user`
   settings columns' lost-update precedent): an existing row is changed by ONE
   statement that writes only the columns its request owns (`updateRating`,
   `updateSeen`; `updateRow` only for a "didn't see it" that names its tag), never
   a read followed by a save, so overlapping star and tag writes cannot restore
   each other's stale value. The pairing rule lives in the SQL; V187's CHECK is
   the last line of defence and a tag-only update it refuses is a 409.

4. **Hot topics are recomputed live on every serve.** Build-time enrichment
   must ride an in-memory `AtomicReference` carrier (`NlcClarityService`,
   `MeteorClarityService`, `SurgeCurveService` pattern), never the persisted
   briefing payload — persisting a field the live rebuild lacks *guarantees*
   it is discarded. Series must be `List<Double>`, never `double[]` (record
   equality). After a restart the carrier is empty until the next cycle; the
   degraded pill is deliberate — never synthesise to fill it.

5. **The far-field cloud sample may soften, never escalate.** Measured error is
   bimodal (+2.9pp softening vs ~+68pp hardening). Any change giving the 226 km
   reading confirmatory/escalatory force is wrong regardless of how plausible
   it looks. The cloud-approach demotion is unconditional (not keyed on the
   coned horizon reading).

6. **Inversion scoring: moisture is counted once** (temp-dew gap ≡ RH), and
   **STRONG requires a measured temperature reversal aloft** — no surface-only
   path may reach it; missing profile caps at MODERATE and WARNs.

7. **Confidence channel semantics.** `ConfidenceDeriver` returns **null** for
   zero coverage (must read provisional, not falsely confident). Rating stats
   use the region's *voting* slots; the coverage denominator stays `scoreable`
   (canopy-inclusive) — pessimistic on purpose. Stars/quality are never touched
   by confidence.

8. **Auth gates that look like gaps but aren't.** `/api/tides*`, `/api/almanac`,
   `/api/regions/drive-times`, and everything under `/api/user/settings` are
   Bearer-only with **no role gate**, deliberately (tests pin this).
   Conversely: `/api/user/settings*` must **never** be added to
   `HttpCachingConfig`'s ETag allow-list (personal data would persist in a
   browser cache JavaScript cannot evict on logout);
   `HttpCachingConfigTest.personalDataPathsAreNeverFiltered` pins it per path.
   Ask PhotoCast follows the same shape: `GET /api/ask/ready`, `POST /api/ask` and
   `GET /api/user/settings/ask` carry no role gate (the daily allowance is the gate), and of the
   three only `/api/ask/ready` is ETag-revalidated (user-independent) — never the POST, never
   the settings read. The `/api/admin/ask/*` endpoints are ADMIN and answer 404 only after the
   role check.

9. **`HotTopicAggregator` must not serve the almanac feed.** Most of its
   strategies ignore the date range. `AlmanacSource` is the whole-range
   contract.

10. **Only two optimisation strategies exist, and both reach only hand-started
    runs.** `SENTINEL_SAMPLING` and `TIDE_ALIGNMENT` act on the synchronous engine
    (the admin `POST /api/forecast/run*` endpoints); the batch pipeline reads
    neither. The six skip strategies that sat behind `!triggeredManually` were
    retired in V153 along with `OptimisationSkipEvaluator` — don't report the
    survivors as dead, and don't reintroduce a type without a path that evaluates
    it.

11. **Ask PhotoCast's guards look like missing checks and are not** (`service/ask/`,
    CLAUDE.md's *Ask PhotoCast* bullets; do not re-flag these without evidence):
    - **The validator, not the model, decides.** A pick survives only if `rank_spots` returned its
      `(locationId, windowId)` in that conversation; every card fact is joined from served data;
      an event's `safetyNote` (the solar eclipse's lens-filter warning) is re-joined from the
      served topic — the model has no field for it — and the snapshot attaches
      `EclipseHotTopicStrategy.SAFETY_NOTE` to the almanac's `eclipse` entry. A change that lets
      an Ask surface drop that note is a P0.
    - **The window set is the served `renderedEvents`**, not "events with a non-null
      `window()`" (every summary carries a window; only six are rendered), minus passed windows
      and travel days. Pick-eligible means non-canopy, rated 3–5, in a `pickEligible()` region (sufficient sample only, 2026-10-22):
      no rating exempts an ineligible region (the 2026-09-29 shape).
    - **`engine_calls` is never refunded**; `used` is, on the RESERVED date. The refund is what
      makes the ceiling necessary. The rate limit runs in an interceptor BEFORE the body is
      converted, on purpose.
    - **The accounting latch fails closed.** A paid turn whose `api_call_log` insert fails latches
      Ask shut (`AskJobRunService.accountingAvailable()`), checked by a `CallGate` inside
      `AnthropicApiClient.createAskMessage` before every attempt. The in-flight window and a
      restart losing the in-memory holder are the named residuals, not oversights.
    - **Ask has its own `ask` retry, breaker and bulkhead, `AskRetryPredicate`, and the SDK's own
      retries are off for that door** (`maxRetries(0)`). Reusing `TransientHttpErrorPredicate`
      or the shared `anthropic` instances is the bug.
    - **`personal` is the server's decision** (`rank_spots` called with `maxDriveMinutes`), never
      the model's; a personal answer is cached per user. Nothing is cached during a simulation.
    - **`stub=true` under `prod` fails startup**, and exactly one `AskEngine` bean exists for any
      value of the flag.
    - Ready answers are precomputed AFTER `finishRun` on the background executor: a RUNNING
      pipeline run forces later tail settles to `RESETS_ONLY`, so precompute must never run inside
      one.

12. **The valley-mist topic fires on `LIKELY` only, reading the stored band**
    (`MistHotTopicStrategy`, `TopicDailyLogJob.logMist`).
    FOGBOUND is deliberately excluded (a white frame, not mist with a view through it), POSSIBLE is
    too weak a claim, and the band is *read* from `slot_atmosphere.mist_potential`, never rebuilt
    from `mist_score` (FOGBOUND is decided by event visibility, not the score). A `mist_scored =
    false` row falls back to Claude's `forecast_score` MIST echo ONLY through
    `SlotSignals.effectiveMistPotential()` (the `effectiveInversionScore()` rule: a scored row's
    null band is an answer and is never overridden by an echo). Its Coming up
    rarity is pinned to the config fallback like the inversion's. Do not widen the band or add a
    score cut without a change to the plan.

13. **The valley-mist triage exemption is `LIKELY` only, and the echo instruction lives in the
    USER message.** `WeatherTriageEvaluator` skips rule 3 (visibility under 5 km) for a slot whose
    `mistPotential` is exactly LIKELY (never POSSIBLE, FOGBOUND or an unflagged site); rules 1
    and 2 still apply. The `VALLEY MIST CONDITIONS:` block and the `mist_potential` instruction
    are in `PromptBuilder.buildUserMessage`, never the system prompt (the batch cache prefix every
    site shares). Do not add text to a disposition `detail` for a mist candidate: the "Fog
    forecast" wording matches that column's free text.
14. **The production JVM runs with `-XX:+UseCompactObjectHeaders`** (JEP 519, owner 2026-12-16).
    It is in `backend/Dockerfile`'s `ENTRYPOINT` (the image `deploy.yml` builds),
    not in compose's `JAVA_TOOL_OPTIONS`, and in the Surefire
    `argLine` and PIT `jvmArgs` so the tests run as production does. Keep it in the image. There
    is no AppCDS or AOT cache; one would have to be created with the same flag or the JVM ignores it.

### Bugs that were fixed and must not come back

- **`forecast_score` is read in production; the dual-write swallow is
  deliberate but its consequence is not nil.** `ForecastDtoMapper` serves the
  API's Claude BLUEBELL rating from that table and `SurvivorSignalReader`
  reads components for hot topics, so the old "nothing reads it yet / the
  record being proven" comments were false and are corrected. Keep swallowing
  — the serving path must not fail for a secondary write — but the ERROR must
  keep naming the consequence. Rows UPSERT latest-wins, so a lost write is
  repaired by the next successful evaluation of that slot — but ⚠️ **nothing
  guarantees there will be one**: `ForecastTaskCollector` skips any triaged
  slot at *every* horizon including T+0/T+1, and `NightlyEligibilityPolicy`
  rejects T+2 unless SETTLED/TRANSITIONAL and T+3 unless SETTLED. The failure
  modes correlate — triage fires at >80% low cloud and that weather persists —
  so a stale row can outlive its event. Reconciliation is an open trade-off,
  not a dismissed one.

- **An absent air-quality reading is `null`, never `BigDecimal.ZERO`.**
  `OpenMeteoResponseParser.toDecimal` used to zero-fill missing PM2.5, dust
  and AOD. Zero is not neutral for these three: the system prompt grades AOD
  against `0.05-0.15 clean (baseline)`, so a fabricated `0.000` claims
  exceptionally clean air. Air quality returns a 120-hour window against the
  forecast's 168, so this fired on every slot past ~T+4 13:00 UTC. The prompt
  renders `N/A`; a measured zero still renders as zero, and telling the two
  apart is the whole point. Every consumer was already null-safe — the zero
  was defeating those guards, not satisfying them.

- **Accumulated batch results are flushed before any failure path returns.**
  `ForecastBatchPass` (`BatchResultProcessor`'s forecast loop) collects results in
  memory and they become durable only in its `flushAccumulated`. The stream's catch block used to `return`
  before it, discarding every already-parsed (and already-billed) response.
  Flushing partial contents is safe because those writes merge, not replace.
  Residual, on purpose: responses the stream never returned are still lost
  and the batch still goes terminal — replay needs per-response checkpointing.
- **The `forecast_batch` row is persisted immediately after the Anthropic
  call, before job-run bookkeeping.** It is the only thing polling discovers
  work through. If it cannot be written, `submit` throws
  `OrphanedBatchException` — it must **never** return `null`, which every
  caller reads as "nothing was submitted" and the orchestrator turns into a
  terminal zero-batch cycle that briefs from stale cache.
- **The job-run link is a targeted `linkJobRun` UPDATE, never a second
  `save(entity)`.** Writing the row early makes it pollable early, so by the
  time bookkeeping runs the poller may already have completed the batch.
  Merging the in-memory instance back would restore its construction-time
  defaults and revert `COMPLETED` to `SUBMITTED`, putting processed results
  back in the polling set.

- **Every outbound `RestClient` carries timeouts.** The shared bean was
  `RestClient.create()` — no request factory, so no read timeout — while the
  Open-Meteo proxies beside it had 10s/30s for exactly that failure. 14
  production classes share it, including Turnstile on the login path and the
  three health indicators feeding the single-threaded status-SSE scheduler.
  Build from `AppConfig.timeoutRequestFactory()`; give a slow API its own
  longer-lived client rather than dropping the timeouts. A "returns non-null"
  test does not catch this — it passes against the untimed client too.
- **`POST /api/locations` is ADMIN-gated.** It was the only mutation on
  `LocationController` without `@PreAuthorize`, and `/api/**` →
  `.authenticated()` is not a gate. Creation defaults `enabled` to true and a
  coastal one spends a billable WorldTides request inside `LocationService.add`.
- **`CompletableFuture.runAsync`/`supplyAsync` always take an explicit
  executor.** Omitting it selects `ForkJoinPool.commonPool()`, sized for
  CPU-bound work; these calls block on sockets. Use `forecastExecutor`.

### Conventions

- Table `locations` is **plural**; its metadata side-tables
  (`location_tide_type` etc.) are singular. Matching a hand-written query to
  the wrong form is a real, previously-shipped bug class.
- New Flyway migrations: read the latest number from
  `ls src/main/resources/db/migration/ | sort -V | tail -1` **on main** — any
  written-down number has rotted.
- No business logic in controllers; no magic numbers; `RestClient` only (no
  WebFlux); resilience via Resilience4j annotations.
- Tests: be specific in Mockito stubs/verifies — flag broad `any()` /
  `lenient()` usage. Never freeze a test clock to the wall-clock date.
- **Never modify assertions in `src/test/java/.../regression/`** (prompt
  regression tests encode ground truth against real Claude output; only the
  owner updates them). The same holds for every `@Tag("prompt-regression")` class
  wherever it lives, including `service/ask/AskPromptRegressionTest` (structural
  invariants only — never wording — approved by the owner). A new tagged class must
  also be added to `pom.xml`'s PIT `<excludedTestClasses>`; `PitExclusionDriftTest`
  fails the build otherwise.

### Review output

Prioritize findings (P0 crash/data-loss/security, P1 correctness, P2 the rest),
give `file:line` references, and state what was not examined. A finding that
contradicts a rule above needs the evidence spelled out, not just the claim.
