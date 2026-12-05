package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.EvaluationModel;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Unit tests for {@link ModelUsage}.
 */
class ModelUsageTest {

    private static final TokenUsage TOKENS = new TokenUsage(400, 80, 200, 100);
    private static final CacheDiagnostics MISS =
            new CacheDiagnostics(CacheDiagnostics.Status.MISS, "messages_changed", 1234L);

    @Test
    @DisplayName("NONE is no model, no tokens, the live rate and empty diagnostics")
    void none() {
        assertThat(ModelUsage.NONE.model()).isNull();
        assertThat(ModelUsage.NONE.tokenUsage()).isNull();
        assertThat(ModelUsage.NONE.batch()).isFalse();
        assertThat(ModelUsage.NONE.cacheDiagnostics()).isEqualTo(CacheDiagnostics.EMPTY);
    }

    @Test
    @DisplayName("live(model, tokens) is live-priced with empty diagnostics")
    void liveWithoutDiagnostics() {
        ModelUsage usage = ModelUsage.live(EvaluationModel.HAIKU, TOKENS);

        assertThat(usage.model()).isEqualTo(EvaluationModel.HAIKU);
        assertThat(usage.tokenUsage()).isEqualTo(TOKENS);
        assertThat(usage.batch()).isFalse();
        assertThat(usage.cacheDiagnostics()).isEqualTo(CacheDiagnostics.EMPTY);
    }

    @Test
    @DisplayName("live(model, tokens, diagnostics) is live-priced and keeps the diagnostics")
    void liveWithDiagnostics() {
        ModelUsage usage = ModelUsage.live(EvaluationModel.SONNET, TOKENS, MISS);

        assertThat(usage.batch()).isFalse();
        assertThat(usage.cacheDiagnostics()).isEqualTo(MISS);
        assertThat(usage.model()).isEqualTo(EvaluationModel.SONNET);
        assertThat(usage.tokenUsage()).isEqualTo(TOKENS);
    }

    @Test
    @DisplayName("batch(model, tokens, diagnostics) is batch-priced and keeps the diagnostics")
    void batchWithDiagnostics() {
        ModelUsage usage = ModelUsage.batch(EvaluationModel.OPUS, TOKENS, MISS);

        assertThat(usage.batch()).isTrue();
        assertThat(usage.cacheDiagnostics()).isEqualTo(MISS);
        assertThat(usage.model()).isEqualTo(EvaluationModel.OPUS);
        assertThat(usage.tokenUsage()).isEqualTo(TOKENS);
    }

    @Test
    @DisplayName("null diagnostics are stored as EMPTY, whichever way the usage is built")
    void nullDiagnosticsBecomeEmpty() {
        assertThat(ModelUsage.live(EvaluationModel.HAIKU, TOKENS, null).cacheDiagnostics())
                .isEqualTo(CacheDiagnostics.EMPTY);
        assertThat(ModelUsage.batch(EvaluationModel.HAIKU, TOKENS, null).cacheDiagnostics())
                .isEqualTo(CacheDiagnostics.EMPTY);
        assertThat(new ModelUsage(null, null, false, null).cacheDiagnostics())
                .isEqualTo(CacheDiagnostics.EMPTY);
    }

    @Test
    @DisplayName("a null model and null tokens are kept as given")
    void nullModelAndTokensKept() {
        ModelUsage usage = ModelUsage.batch(null, null, MISS);

        assertThat(usage.model()).isNull();
        assertThat(usage.tokenUsage()).isNull();
    }
}
