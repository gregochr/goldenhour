package com.gregochr.goldenhour.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

/** Who owes Ask's night answer around the end of the afternoon cycle. */
@ExtendWith(MockitoExtension.class)
class AfternoonNightAnswerTest {

    @Mock
    private AstroCycleCoverage coverage;

    private AfternoonNightAnswer answer;

    @BeforeEach
    void setUp() {
        answer = new AfternoonNightAnswer(coverage);
    }

    @Test
    @DisplayName("with no cycle running or pending, nothing is deferred or owed")
    void noCycle() {
        assertThat(answer.deferToCycle()).isFalse();
        assertThat(answer.claim()).isFalse();
    }

    @Test
    @DisplayName("an answer deferred to a running cycle is claimed once, when that cycle has ended early")
    void claimedOnce() {
        when(coverage.cycleStillRunning()).thenReturn(true, true, false);

        assertThat(answer.deferToCycle()).isTrue();
        assertThat(answer.claim()).isFalse();
        assertThat(answer.claim()).isTrue();
        assertThat(answer.claim()).isFalse();
    }

    @Test
    @DisplayName("the cycle's precompute settles what was owed before it started")
    void precomputeSettles() {
        answer.followUpPending();
        answer.deferToCycle();

        answer.answerWith(() -> { });

        assertThat(answer.followUpEnded()).isFalse();
    }

    @Test
    @DisplayName("a deferral made while the precompute runs is paid when the follow-up ends")
    void deferredDuringThePrecompute() {
        answer.followUpPending();

        answer.answerWith(() -> answer.deferToCycle());

        assertThat(answer.followUpEnded()).isTrue();
    }

    @Test
    @DisplayName("a precompute that throws leaves the answer owed")
    void failedPrecompute() {
        answer.followUpPending();
        answer.deferToCycle();

        assertThatThrownBy(() -> answer.answerWith(() -> {
            throw new IllegalStateException("model down");
        })).isInstanceOf(IllegalStateException.class);

        assertThat(answer.followUpEnded()).isTrue();
    }

    @Test
    @DisplayName("a precompute that throws with nothing owed leaves nothing owed")
    void failedPrecomputeNothingOwed() {
        answer.followUpPending();

        assertThatThrownBy(() -> answer.answerWith(() -> {
            throw new IllegalStateException("model down");
        })).isInstanceOf(IllegalStateException.class);

        assertThat(answer.followUpEnded()).isFalse();
    }
}
