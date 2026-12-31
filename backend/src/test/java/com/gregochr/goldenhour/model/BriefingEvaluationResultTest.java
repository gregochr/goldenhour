package com.gregochr.goldenhour.model;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Unit tests for {@link BriefingEvaluationResult}'s forced-provenance and submission-instant
 * withers — {@link BriefingEvaluationResult#forced}, {@link BriefingEvaluationResult#withForced},
 * {@link BriefingEvaluationResult#submittedAt} — and how every other rebuild-style wither on the record
 * interacts with the mark (round 10, P1-A audit; extended round 12). {@code EvaluationViewServiceTest}
 * covers the retraction marker and the triage/forecast-row "not a rating" sites.
 */
class BriefingEvaluationResultTest {

    private static BriefingEvaluationResult rated(boolean forced) {
        return new BriefingEvaluationResult("X", 4, 70, 65, "sky").withForced(forced);
    }

    // ── withRating — a rebuild site that clears the mark, deliberately ──

    @Test
    @DisplayName("withRating(null) clears forced — an unrated result cannot carry a forced rating")
    void withRating_null_clearsForced() {
        assertThat(rated(true).withRating(null).forced()).isFalse();
    }

    @Test
    @DisplayName("withRating(newRating) preserves forced when a rating remains")
    void withRating_nonNull_preservesForced() {
        BriefingEvaluationResult reRated = rated(true).withRating(5);
        assertThat(reRated.rating()).isEqualTo(5);
        assertThat(reRated.forced()).isTrue();
    }

    // ── withEvaluatedAt — a rebuild site that must never touch the mark ──

    @Test
    @DisplayName("withEvaluatedAt preserves forced=true")
    void withEvaluatedAt_preservesForcedTrue() {
        assertThat(rated(true).withEvaluatedAt(java.time.Instant.now()).forced()).isTrue();
    }

    @Test
    @DisplayName("withEvaluatedAt preserves forced=false")
    void withEvaluatedAt_preservesForcedFalse() {
        assertThat(rated(false).withEvaluatedAt(java.time.Instant.now()).forced()).isFalse();
    }

    // ── withForced — the no-op-on-unrated guard ──

    @Test
    @DisplayName("withForced(true) is a no-op on an unrated (triaged) result")
    void withForced_noOpWhenUnrated() {
        BriefingEvaluationResult triaged = new BriefingEvaluationResult(
                "X", null, null, null, null, TriageReason.HIGH_CLOUD, "cloudy");
        assertThat(triaged.withForced(true).forced()).isFalse();
    }

    // ── retracted() — never a rating, never the mark ──

    @Test
    @DisplayName("retracted() never carries the forced mark")
    void retracted_neverForced() {
        assertThat(BriefingEvaluationResult.retracted("X").forced()).isFalse();
    }

    @Test
    @DisplayName("retracted() carries no rating either — forced cannot survive a later withForced")
    void retracted_hasNoRatingSoWithForcedIsANoOp() {
        BriefingEvaluationResult retracted = BriefingEvaluationResult.retracted("X");
        assertThat(retracted.withForced(true).forced()).isFalse();
    }
}
