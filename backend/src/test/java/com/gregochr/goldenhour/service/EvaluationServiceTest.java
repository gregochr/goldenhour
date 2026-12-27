package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.entity.EvaluationModel;

import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.EvaluationDetail;
import com.gregochr.goldenhour.model.SunsetEvaluation;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.service.evaluation.EvaluationStrategy;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link EvaluationService}.
 */
@ExtendWith(MockitoExtension.class)
class EvaluationServiceTest {

    @Mock
    private EvaluationStrategy haikuStrategy;

    @Mock
    private EvaluationStrategy sonnetStrategy;

    @Mock
    private EvaluationStrategy opusStrategy;

    @Mock
    private EvaluationStrategy noOpStrategy;

    private EvaluationService evaluationService;

    @BeforeEach
    void setUp() {
        Map<EvaluationModel, EvaluationStrategy> strategies = Map.of(
                EvaluationModel.HAIKU, haikuStrategy,
                EvaluationModel.SONNET, sonnetStrategy,
                EvaluationModel.OPUS, opusStrategy,
                EvaluationModel.WILDLIFE, noOpStrategy);
        evaluationService = new EvaluationService(strategies);
    }

    @Test
    @DisplayName("evaluateWithDetails() with HAIKU delegates to Haiku strategy")
    void evaluateWithDetails_haiku_delegatesToHaikuStrategy() {
        AtmosphericData data = TestAtmosphericData.defaults();
        EvaluationDetail expected = new EvaluationDetail(
                new SunsetEvaluation(4, 65, 70, "Good."), "prompt", "raw", 500L, TokenUsage.EMPTY);
        when(haikuStrategy.evaluateWithDetails(data)).thenReturn(expected);

        EvaluationDetail result = evaluationService.evaluateWithDetails(data, EvaluationModel.HAIKU);

        assertThat(result).isSameAs(expected);
        verify(haikuStrategy).evaluateWithDetails(data);
    }

    @Test
    @DisplayName("evaluateWithDetails() with SONNET delegates to Sonnet strategy")
    void evaluateWithDetails_sonnet_delegatesToSonnetStrategy() {
        AtmosphericData data = TestAtmosphericData.defaults();
        EvaluationDetail expected = new EvaluationDetail(
                new SunsetEvaluation(4, 70, 75, "Good."), "prompt", "raw", 800L, TokenUsage.EMPTY);
        when(sonnetStrategy.evaluateWithDetails(data)).thenReturn(expected);

        EvaluationDetail result = evaluationService.evaluateWithDetails(data, EvaluationModel.SONNET);

        assertThat(result).isSameAs(expected);
        verify(sonnetStrategy).evaluateWithDetails(data);
    }

    @Test
    @DisplayName("evaluateWithDetails() with OPUS delegates to Opus strategy")
    void evaluateWithDetails_opus_delegatesToOpusStrategy() {
        AtmosphericData data = TestAtmosphericData.defaults();
        EvaluationDetail expected = new EvaluationDetail(
                new SunsetEvaluation(5, 85, 80, "Outstanding."), "prompt", "raw", 1200L, TokenUsage.EMPTY);
        when(opusStrategy.evaluateWithDetails(data)).thenReturn(expected);

        EvaluationDetail result = evaluationService.evaluateWithDetails(data, EvaluationModel.OPUS);

        assertThat(result).isSameAs(expected);
        verify(opusStrategy).evaluateWithDetails(data);
    }

    @Test
    @DisplayName("evaluateWithDetails() with WILDLIFE delegates to the NoOp strategy only")
    void evaluateWithDetails_wildlife_delegatesToNoOpStrategy() {
        AtmosphericData data = TestAtmosphericData.defaults();
        EvaluationDetail expected = new EvaluationDetail(
                new SunsetEvaluation(null, null, null, null), "prompt", "raw", 1L, TokenUsage.EMPTY);
        when(noOpStrategy.evaluateWithDetails(data)).thenReturn(expected);

        EvaluationDetail result = evaluationService.evaluateWithDetails(data, EvaluationModel.WILDLIFE);

        assertThat(result).isSameAs(expected);
        verifyNoInteractions(haikuStrategy, sonnetStrategy, opusStrategy);
    }

    @Test
    @DisplayName("evaluateWithDetails() with unknown model throws IllegalArgumentException")
    void evaluateWithDetails_unknownModel_throwsIllegalArgumentException() {
        AtmosphericData data = TestAtmosphericData.defaults();
        Map<EvaluationModel, EvaluationStrategy> limited = Map.of(
                EvaluationModel.HAIKU, haikuStrategy);
        EvaluationService limitedService = new EvaluationService(limited);

        assertThatThrownBy(() -> limitedService.evaluateWithDetails(
                data, EvaluationModel.SONNET))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("SONNET");
    }
}
