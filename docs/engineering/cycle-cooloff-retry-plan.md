# Retry a forecast cycle that a short Open-Meteo cool-off aborted

Status: plan, 2026-11-30. One PR. Built by Sonnet per CLAUDE.md's owner rule.
Related: `open-meteo-cool-off-plan.md` (the cool-off), `open-meteo-budget-plan.md` (the daily allowance).

## What happened (production, 2026-11-30, UTC)

- 21:00 the EVENING cycle (`evening_sunrise_refresh`) fired.
- 21:03 the Open-Meteo health probe timed out after 5 s.
- 21:04 the cycle's weather prefetch hit read timeouts; after two in a row `OpenMeteoClient` started a
  **10-minute "repeated timeouts" cool-off (until 21:14)**, and every remaining chunk (forecast, air quality)
  was refused locally. `ForecastTaskCollector` (~:303-315) saw 0 locations and aborted the batch.
- The cycle's tail still ran: WAIT returned at once, RETRY_FAILED recorded nothing, BRIEFING ran into the same
  cool-off and, below 50 % success, re-served the last-known-good briefing flagged `stale=true`
  (`BriefingService` ~:774-783).
- The pipeline run ended **COMPLETED** and the scheduler fire **SUCCEEDED "Nothing to submit"**
  (`PipelineOrchestrator` ~:697-729; `BatchSubmissionSummary(0,0,[]).allSucceeded()` is true). The abort is
  visible only in the anchor `job_run` note. No alert: only DEGRADED alerts.
- Nothing re-ran until the 04:30 overnight cycle. **The evening refresh was lost to a 10-minute pause.**

Same shape as 2026-11-29 21:38 (probe DOWN): Open-Meteo appears to struggle around 21:00 UTC.

## Goal

When a cycle's weather prefetch aborts **because of a short cool-off** (too many concurrent requests or
repeated timeouts, both 10 minutes), say so honestly and re-run that cycle once, shortly after the cool-off
ends. Long cool-offs (hourly or daily limit) and other aborts keep today's behaviour, except that the run is
no longer reported as a clean success.

## Changes

### 1. A typed cool-off on `OpenMeteoClient`

- Public enum `CoolOffReason { CONCURRENT, TIMEOUTS, HOURLY_LIMIT, DAILY_LIMIT }` with `boolean isShort()`
  (true for CONCURRENT and TIMEOUTS) and the existing fixed label text.
- Public `record CoolOffState(CoolOffReason reason, Instant until)` replacing the private `CoolOff`;
  `Optional<CoolOffState> currentCoolOff()`.
- `coolOffSummary()` and the `OpenMeteoCoolOffException` message are rebuilt from it, **text unchanged**
  (tests pin the old strings).

### 2. Carry the abort and its cause

- `WeatherPrefetchReport` gains `boolean aborted` and `CoolOffState coolOffAtAbort` (nullable), set on both
  abort paths in `ForecastTaskCollector` (0/N at ~:307 and the ratio threshold at ~:316), reading
  `openMeteoClient.currentCoolOff()` at the moment of the abort.
- Surface it to the orchestrator through the submission outcome (`BatchSubmissionSummary` /
  `ForecastBatchSubmissionOutcome`, whichever `submitPhase` reads): e.g. `Optional<WeatherPrefetchReport>
  prefetchAbort()`. `allSucceeded()` is **false** when the prefetch aborted.

### 3. The orchestrator decides (`PipelineOrchestrator.runCycle` / `submitPhase`)

On a prefetch abort:
- **Always** (fixes the silent success): fail the FORECAST_BATCH_SUBMIT phase with
  `"Weather pre-fetch aborted — <abort reason>[; Open-Meteo cooling off <summary>]"`, so the run ends
  **DEGRADED** and the existing DEGRADED alert fires; report the fire FAILED with the same text.
- **If the cool-off is short and this fire is not itself a retry:** schedule the retry (§4), add
  `"; retry at HH:MM UTC"` to the phase/fire text, and **do not dispatch the WAIT/RETRY_FAILED/BRIEFING tail**
  (it would only rebuild a stale-flagged briefing into the same cool-off). Finish the run as DEGRADED directly.
- **Otherwise** (long cool-off, no cool-off, or already a retry): dispatch the tail exactly as today.

### 4. Schedule, never sleep

- The submit phase runs on one of the 5 `photocast-scheduler-` threads shared by ~39 jobs
  (`SchedulerConfig` `POOL_SIZE = 5`), so the retry must not sleep there.
- New `DynamicSchedulerService.scheduleRetry(String jobKey, Instant at)`: a one-shot
  `taskScheduler.schedule(wrapTarget(jobKey, target, SchedulerFireTrigger.RETRY), at)`, following
  `triggerNow` (~:649-660), so the fire log and pipeline-run link work unchanged.
- `at` = cool-off `until` + 2 minutes.
- New `SchedulerFireTrigger.RETRY` (the column is VARCHAR(12), no check constraint): add its line to
  `LocalH2EnumWidener` `TARGETS`; make sure the frontend Scheduler/Runs views label it ("Retry"), falling back
  sensibly if they print the raw value. If a frontend file changes, run the frontend's four commands.
- **Once per fire:** the retry fire must not schedule another retry. Carry that through the fire (the trigger
  kind is RETRY), not through a static flag.

### 5. Guards, checked when the retry fires (skip, with the reason in the fire summary)

1. A newer `pipeline_run` (any cycle type) started after the aborted one.
2. The job is no longer ACTIVE.
3. Open-Meteo is cooling off again (no chaining).
4. Another of the three cycle jobs is due within 60 minutes (`calculateNextFireTime`).
5. The retry fires after 23:59 UK time for EVENING (the evening refresh is for tomorrow; past midnight the
   overnight cycle owns it).

A skipped retry is a SKIPPED fire with its reason; it starts no pipeline run.

### 6. Restarts

The one-shot is in memory and so is the cool-off; a restart before it fires loses the retry. Accepted and
documented. Catch-up does not cover it (EVENING is CRON, and the DEGRADED aborted run counts as past
submission for solar jobs; keep that, with a test).

### 7. Location failures must not double-count

NIGHTLY and INTRADAY settle location failures per pipeline run. Verify the aborted run settles nobody (no
location was attempted); if it does, skip settling for a prefetch-aborted run. Test either way.

## Tests (backend standards; pin every stub/verify argument, no bare `any()`)

- `OpenMeteoClient`: `currentCoolOff` for each reason with the right `until` and `isShort`; summary and
  exception text unchanged.
- `ForecastTaskCollector`: both abort paths set `aborted` and capture the cool-off state; no cool-off → null.
- `PipelineOrchestrator`:
  - short cool-off abort → SUBMIT phase failed with the text, run DEGRADED, tail **not** dispatched,
    `scheduleRetry(jobKey, until + 2 min)` called once;
  - long cool-off / no cool-off abort → run DEGRADED, tail dispatched, no retry;
  - a RETRY fire that aborts again → no second retry, tail dispatched;
  - a clean cycle → unchanged (COMPLETED, no retry).
- `DynamicSchedulerService.scheduleRetry`: schedules `wrapTarget` with RETRY at the pinned `Instant`.
- Each guard in §5 skips and records its reason; with none tripped the cycle runs.
- `SolarCatchUpPolicy`: a DEGRADED prefetch-aborted run still counts as past submission.
- Location failures: an aborted run settles nobody.
- Frontend (if touched): the RETRY trigger renders its label.

## Review amendments (2026-11-30, two adversarial reviews; these override the text above)

1. **"Short" is by time left, not by reason.** A retry is scheduled when the cool-off's `until − now ≤ 15 min`
   and the reason is not DAILY_LIMIT. An HOURLY_LIMIT refusal at 20:58 ends at 21:00 and qualifies. Keep
   `CoolOffReason` public with its labels; drop `isShort()` or make it the time test above with a `Clock`.
2. **Do not add `boolean aborted` to `WeatherPrefetchReport`:** it already has `aborted()` (from
   `abortReason != null`), exact for both abort paths (`ForecastTaskCollector` ~:310-314, ~:322-331). Add only
   `CoolOffState coolOffAtAbort`.
3. **Leave `BatchSubmissionSummary` alone.** `reportSubmission` checks `bucketsAttempted() == 0` first (so the
   fire would still read "Nothing to submit"), and `detail()` would render "0 of 0 … failed". Instead add a
   nullable `WeatherPrefetchReport prefetchAbort` to `ForecastBatchSubmissionOutcome` (keep a `ran(summary)`
   overload), filled in `ScheduledBatchEvaluationService` (~:353-367) from `tasks.weatherPrefetch()` when
   `aborted()`. `submitPhase` checks it **before** the summary branch and never calls `reportSubmission` on an
   abort.
4. **`submitPhase` returns an enum** `SubmitResult { DROPPED, DISPATCH_TAIL, RETRY_SCHEDULED }` instead of its
   boolean; update `runCycle` and `runCycleSynchronously` (~:539-554).
   - On an abort: `failPhase` the open phase (FORECAST_BATCH_SUBMIT, also for INTRADAY), report the fire FAILED.
   - RETRY_SCHEDULED: end the run DEGRADED directly (`degradeRun` + the existing
     `alertAdminsOfDegradedRun`), no tail.
   - Otherwise DISPATCH_TAIL (the tail's `finishRun` sees the failed phase and ends DEGRADED, alerting).
   - Phase/fire text: `"Weather pre-fetch aborted, retry at HH:MM UTC — <abort reason> (Open-Meteo cooling off
     <summary>)"`. The retry clause comes **before** any `" ("`, because the alert subject is cut there
     (`AdminAlertService.subjectClause`).
5. **Skip the tail only if the retry was actually scheduled:** if `scheduleRetry` throws (e.g. shutdown),
   log it and dispatch the tail as today.
6. **The fire knows its trigger.** `wrapTarget` passes only `manual` and the cycles register as `Runnable`.
   Add the trigger to `SchedulerFireOutcome`'s `ScopedValue` carrier (set in `wrapTarget`) and a
   `SchedulerFireOutcome.currentTrigger()` (SCHEDULED when no carrier is bound: `runCycleSynchronously`,
   tests). `submitPhase` runs on the scheduler thread, so it can read it; the virtual-thread tail cannot and
   need not. **A RETRY fire never schedules another retry; SCHEDULED, MANUAL and CATCH_UP fires may.**
7. **Where the guards run.** `scheduleRetry(String jobKey, Instant at, long abortedRunId)`; the one-shot's body
   (built by the orchestrator, wrapped by `wrapTarget` with RETRY) runs the §5 guards **before** `startRun`, and
   a skip is `SchedulerFireOutcome.report(SKIPPED, reason)` with no pipeline run. Guard 1 uses
   `PipelineRunRepository.findTriggerTimesAfter` (or equivalent) against the aborted run's trigger time.
   Guard 2 must be explicit: `wrapTarget` does not check status (Run now runs PAUSED jobs).
8. **A skipped retry rebuilds nothing.** Accepted and documented: guard 1 and 4 mean another cycle builds the
   briefing; guard 3 means a rebuild would hit the cool-off; today's tail only re-served the last good briefing
   unchanged with `stale=true`, and Ask Ready already refused that stale briefing. The DEGRADED alert and the
   FAILED fire replace the stale flag as the signal.
9. **Times are UK cron.** EVENING is `0 0 21 * * *` Europe/London (20:00 UTC in summer). Guard 5 stays
   (the evening strategy derives "tomorrow" from the clock).
10. **Frontend:** `frontend/src/components/scheduler/JobPanelSections.jsx` `TRIGGER_MARKER` gains
    `RETRY: 'retry'`, with a test; run the frontend's four commands. `LocalH2EnumWidener` already widens
    `scheduler_fire_log.trigger` from the enum; verify, add a `TARGETS` line only if needed.
11. **§7 holds:** an aborted run settles nobody (first-pass dispositions only; no batches or scores). With the
    tail skipped, the aborted run is claimed RESETS_ONLY by the next sweep and the retry settles FULL under its
    own run. Test the ordering "aborted run, skipped tail, then the retry's tail".
12. **Restart** loses a pending retry; accepted. Solar catch-up counts DEGRADED runs as past submission, as it
    counted today's COMPLETED one: no regression.
13. Out of scope stays: nudging the evening cron off the hour is cheap and independent (it would not have
    helped 2026-11-29's 21:38 blip).

## Docs and changelog

- `docs/engineering/reference/pipeline.md` (cycle abort and retry) and `reference/platform.md` (scheduler:
  the RETRY trigger, one-shot, restart loss).
- `changelog.d/20261130-cycle-cooloff-retry.md`, `### Fixed — A forecast cycle cut short by an Open-Meteo pause
  runs again when the pause ends`.

## Out of scope

- Moving the evening cycle off 21:00 UTC to dodge Open-Meteo's busy minute (an owner call; cheap to try
  separately by nudging the cron to e.g. 21:07).
- A retry for the briefing on its own when its weather fetch fails outside a cycle.
