package com.gregochr.goldenhour.entity;

import java.util.Optional;

/**
 * Per-candidate outcome of a forecast batch cycle's task collection.
 *
 * <p>Recorded into {@code forecast_run_disposition} so the Job Run detail UI
 * can reconcile every candidate the collector considered — submitted to Claude
 * or skipped with reason — without resorting to {@code grep [BATCH DIAG]} on
 * production logs.
 *
 * <p>The column type in the schema is {@code VARCHAR(40)} (not a native enum),
 * so adding a new category later (notably
 * {@link #SKIPPED_NO_REFRESH_NEEDED})
 * needs only a code change here, not a migration. Reads tolerate unknown
 * stored values via {@link #fromString(String)} returning {@link Optional#empty()}.
 */
public enum DispositionCategory {

    /** Candidate was submitted to Claude as part of one of the batch buckets. */
    EVALUATED,

    /**
     * Candidate would have been gated out by the Gate 4 stability policy but was
     * force-evaluated anyway because it was a top GO + tide-aligned far-out
     * headline contender for the best-bet pick. Capped per cycle (see
     * {@code photocast.batch.force-eval-cap}) so "targeted" never becomes
     * "blanket". Submitted through the same far-term bucket as every other
     * evaluation — it is a rule within the one eligibility policy, not a
     * parallel path.
     */
    FORCE_EVALUATED,

    /**
     * No longer written; historical rows only. It recorded a STANDDOWN slot whose reason was a hard
     * physical constraint (latterly only a tide mismatch, until the tide gate lift of 2026-09-18).
     * The constant stays so those rows, kept up to 30 days, still deserialise.
     */
    SKIPPED_HARD_CONSTRAINT,

    /**
     * Candidate reached the triage loop and was rejected by
     * {@code ForecastService.fetchWeatherAndTriage} — typically heavy cloud,
     * rain, or sun blocked at the horizon. The reason string is captured in
     * the disposition's {@code detail} field.
     */
    /**
     * Structurally ineligible for the prompt this lane submits — not a triage rejection.
     *
     * <p>Today this is a canopy site out of bluebell season: it passes triage perfectly well, but
     * the sky prompt cannot say anything true about a location with no sky, and the woodland
     * prompt does not exist yet. Distinct from {@link #SKIPPED_TRIAGED}, which means the weather
     * was judged and found wanting — conflating them would report slots as triaged that were
     * never triaged at all.
     */
    SKIPPED_NO_PROMPT,

    SKIPPED_TRIAGED,

    /**
     * Region had a fresh cached evaluation within the stability-derived freshness
     * threshold, so the slot was not re-evaluated this cycle.
     */
    SKIPPED_CACHED,

    /**
     * Briefing day's date is before today (Europe/London) — already past, no
     * point evaluating.
     */
    SKIPPED_PAST_DATE,

    /**
     * The candidate's target date falls inside a declared travel range (the
     * operator is away — typically commuting to London — and cannot shoot). The
     * whole day's slots are skipped so the batch spends nothing on forecasts that
     * will never be acted on. Managed via Manage → Operations → Travel Days.
     */
    SKIPPED_TRAVEL_DAY,

    /**
     * Candidate passed triage but was gated out by the Gate 4 stability policy
     * (e.g. T+3 with TRANSITIONAL stability, T+4+ entirely). The skip reason
     * from the policy is captured in {@code detail}.
     */
    SKIPPED_STABILITY,

    /**
     * Slot's location name did not resolve to a known enabled {@code LocationEntity}.
     * Should never happen in production; surfaced as a category rather than
     * swallowed silently so misconfiguration is visible.
     */
    SKIPPED_UNKNOWN_LOCATION,

    /**
     * An exception was thrown during data assembly for this candidate (e.g.
     * Open-Meteo extraction failure, cloud cache miss). The message is captured
     * in {@code detail}.
     */
    SKIPPED_ERROR,

    /**
     * The candidate passed triage but was not sent to Claude this cycle, because its earlier
     * rating is carried forward: either a T+1 slot that already holds a live rating and is
     * deferred to the evening refresh, or a SETTLED slot skipped by the intraday eligibility
     * policy. Written by both paths. The neighbour guard treats such a slot's rating as unseen
     * by the latest look.
     */
    SKIPPED_NO_REFRESH_NEEDED,

    /**
     * The candidate was included in a batch bucket — decided {@code EVALUATED} or
     * {@code FORCE_EVALUATED} by triage/eligibility exactly as normal — but that
     * bucket's Anthropic Batch API submission itself ultimately failed (after
     * {@code AnthropicBatchClient}'s retries were exhausted), so no request ever
     * reached Claude for it.
     *
     * <p>Distinct from every {@code SKIPPED_*} category: those are decisions made
     * during collection, before submission was ever attempted, about whether a
     * candidate should be sent. This category means collection decided to send
     * it and infrastructure then failed to. {@code ScheduledBatchEvaluationService
     * #submitBuckets} rewrites a candidate's disposition from {@code EVALUATED}/
     * {@code FORCE_EVALUATED} to this value after submission, for every candidate
     * whose task(s) landed only in bucket(s) that failed to submit — see that
     * method's own javadoc for the rule covering a candidate whose tasks span two
     * buckets (an OPEN_FELL sky+bluebell pair) where only one of the two fails.
     *
     * <p>Born from the 2026-09-29 incident (pipeline run 249): all three forecast
     * batch submissions failed with HTTP 500, but every one of their 510
     * candidates was persisted as {@code EVALUATED} — indistinguishable, by
     * disposition alone, from a normal night where every one of those candidates
     * was actually rated by Claude.
     */
    SUBMISSION_FAILED;

    /**
     * Parses a stored disposition string back to the enum. Returns
     * {@link Optional#empty()} for unknown values so old code can iterate over
     * rows written by a newer schema-compatible deployment without crashing.
     *
     * @param value the stored disposition string, may be null
     * @return the matching enum value, or empty if null/unknown
     */
    public static Optional<DispositionCategory> fromString(String value) {
        if (value == null) {
            return Optional.empty();
        }
        for (DispositionCategory category : values()) {
            if (category.name().equals(value)) {
                return Optional.of(category);
            }
        }
        return Optional.empty();
    }
}
