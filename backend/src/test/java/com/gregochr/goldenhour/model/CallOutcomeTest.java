package com.gregochr.goldenhour.model;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Unit tests for {@link CallOutcome}.
 */
class CallOutcomeTest {

    @Test
    @DisplayName("ok() succeeded with nothing to report")
    void ok() {
        CallOutcome outcome = CallOutcome.ok();

        assertThat(outcome.succeeded()).isTrue();
        assertThat(outcome.errorMessage()).isNull();
        assertThat(outcome.errorType()).isNull();
    }

    @Test
    @DisplayName("failed(message) failed with a message and no type")
    void failedWithMessage() {
        CallOutcome outcome = CallOutcome.failed("boom");

        assertThat(outcome.succeeded()).isFalse();
        assertThat(outcome.errorMessage()).isEqualTo("boom");
        assertThat(outcome.errorType()).isNull();
    }

    @Test
    @DisplayName("failed(null) is a failure with no message")
    void failedWithNullMessage() {
        CallOutcome outcome = CallOutcome.failed(null);

        assertThat(outcome.succeeded()).isFalse();
        assertThat(outcome.errorMessage()).isNull();
    }

    @Test
    @DisplayName("failed(message, type) carries both")
    void failedWithMessageAndType() {
        CallOutcome outcome = CallOutcome.failed("boom", "anthropic_500");

        assertThat(outcome.succeeded()).isFalse();
        assertThat(outcome.errorMessage()).isEqualTo("boom");
        assertThat(outcome.errorType()).isEqualTo("anthropic_500");
    }

    @Test
    @DisplayName("failed(message, type, requestId) carries the request ID; the shorter forms carry none")
    void failedWithRequestId() {
        CallOutcome outcome = CallOutcome.failed("boom", "anthropic_500", "req_1");

        assertThat(outcome.succeeded()).isFalse();
        assertThat(outcome.requestId()).isEqualTo("req_1");
        assertThat(CallOutcome.failed("boom", "anthropic_500").requestId()).isNull();
        assertThat(CallOutcome.ok().requestId()).isNull();
        assertThat(new CallOutcome(false, "boom", "anthropic_500"))
                .isEqualTo(CallOutcome.failed("boom", "anthropic_500"));
    }

    @Test
    @DisplayName("of(flag, message) keeps the message whatever the flag says")
    void ofKeepsTheMessage() {
        assertThat(CallOutcome.of(true, "partial")).isEqualTo(new CallOutcome(true, "partial", null));
        assertThat(CallOutcome.of(false, "partial")).isEqualTo(new CallOutcome(false, "partial", null));
        assertThat(CallOutcome.of(true, null)).isEqualTo(CallOutcome.ok());
        assertThat(CallOutcome.of(false, null)).isEqualTo(CallOutcome.failed(null));
    }
}
