package com.gregochr.goldenhour.service.evaluation;

import com.anthropic.models.messages.StopReason;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.Map;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Unit tests for {@link ClaudeStopOutcome}.
 */
class ClaudeStopOutcomeTest {

    @Test
    @DisplayName("every stop reason the SDK knows is classified here, so a new one fails until it is decided")
    void everyKnownStopReasonIsClassified() {
        Map<String, ClaudeStopOutcome> expected = Map.of(
                "END_TURN", ClaudeStopOutcome.OTHER,
                "MAX_TOKENS", ClaudeStopOutcome.MAX_TOKENS,
                "STOP_SEQUENCE", ClaudeStopOutcome.OTHER,
                "TOOL_USE", ClaudeStopOutcome.OTHER,
                "PAUSE_TURN", ClaudeStopOutcome.OTHER,
                "REFUSAL", ClaudeStopOutcome.REFUSAL,
                "MODEL_CONTEXT_WINDOW_EXCEEDED", ClaudeStopOutcome.CONTEXT_WINDOW_EXCEEDED,
                "SCHEMA_ENFORCEMENT_FAILED", ClaudeStopOutcome.SCHEMA_ENFORCEMENT_FAILED);

        Map<String, ClaudeStopOutcome> actual = Arrays.stream(StopReason.Known.values())
                .collect(Collectors.toMap(Enum::name,
                        known -> ClaudeStopOutcome.of(StopReason.of(known.name().toLowerCase()))));

        assertThat(actual).isEqualTo(expected);
    }

    @Test
    @DisplayName("no stop reason and an unknown one are both OTHER")
    void absentAndUnknownAreOther() {
        assertThat(ClaudeStopOutcome.of(null)).isEqualTo(ClaudeStopOutcome.OTHER);
        assertThat(ClaudeStopOutcome.of(StopReason.of("something_new"))).isEqualTo(ClaudeStopOutcome.OTHER);
    }
}
