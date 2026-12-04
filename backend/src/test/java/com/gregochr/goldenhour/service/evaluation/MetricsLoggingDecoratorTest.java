package com.gregochr.goldenhour.service.evaluation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.anthropic.errors.AnthropicServiceException;
import com.anthropic.errors.BadRequestException;
import com.gregochr.goldenhour.AnthropicErrorFixtures;
import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.exception.WeatherDataFetchException;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CacheDiagnostics;
import com.gregochr.goldenhour.model.CacheDiagnosticsFixtures;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.EvaluationDetail;
import com.gregochr.goldenhour.model.ModelUsage;
import com.gregochr.goldenhour.model.SunsetEvaluation;
import com.gregochr.goldenhour.model.TargetEvent;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.service.JobRunService;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDate;

/**
 * Unit tests for {@link MetricsLoggingDecorator}.
 *
 * <p>Verifies that the decorator correctly delegates evaluation calls,
 * records metrics on success and failure, and handles edge cases such as
 * null job runs and different exception types.
 */
@ExtendWith(MockitoExtension.class)
class MetricsLoggingDecoratorTest {

    @Mock
    private EvaluationStrategy delegate;

    @Mock
    private JobRunService jobRunService;

    private JobRunEntity jobRun;
    private MetricsLoggingDecorator decorator;
    private AtmosphericData atmosphericData;
    private EvaluationDetail evaluationDetail;

    @BeforeEach
    void setUp() {
        jobRun = new JobRunEntity();
        jobRun.setId(42L);

        decorator = new MetricsLoggingDecorator(delegate, jobRunService, jobRun);
        atmosphericData = TestAtmosphericData.defaults();

        evaluationDetail = new EvaluationDetail(
                new SunsetEvaluation(4, 70, 75, "Promising conditions."),
                "user prompt text",
                "{\"rating\": 4, \"fiery_sky\": 70, \"golden_hour\": 75}",
                350L,
                new TokenUsage(500, 80, 200, 100));

        when(delegate.getEvaluationModel()).thenReturn(EvaluationModel.SONNET);
    }

    @Test
    @DisplayName("evaluate() delegates to evaluateWithDetails() and returns the evaluation")
    void evaluate_delegatesToEvaluateWithDetails() {
        when(delegate.evaluateWithDetails(atmosphericData)).thenReturn(evaluationDetail);

        SunsetEvaluation result = decorator.evaluate(atmosphericData);

        assertThat(result).isEqualTo(evaluationDetail.evaluation());
        assertThat(result.rating()).isEqualTo(4);
        assertThat(result.fierySkyPotential()).isEqualTo(70);
        assertThat(result.goldenHourPotential()).isEqualTo(75);
    }

    @Test
    @DisplayName("evaluateWithDetails() logs the detail's cache diagnostics beside its token usage")
    void evaluateWithDetails_logsCacheDiagnostics() {
        EvaluationDetail withDiagnostics = new EvaluationDetail(
                evaluationDetail.evaluation(), evaluationDetail.promptSent(), evaluationDetail.rawResponse(),
                evaluationDetail.durationMs(), evaluationDetail.tokenUsage(),
                CacheDiagnosticsFixtures.MESSAGES_CHANGED_READ);
        when(delegate.evaluateWithDetails(atmosphericData)).thenReturn(withDiagnostics);

        decorator.evaluateWithDetails(atmosphericData);

        verify(jobRunService).logAnthropicApiCall(
                eq(42L), eq(350L), eq(200), eq(null), eq(CallOutcome.ok()),
                eq(ModelUsage.live(EvaluationModel.SONNET, withDiagnostics.tokenUsage(),
                        CacheDiagnosticsFixtures.MESSAGES_CHANGED_READ)),
                eq(new TargetEvent(LocalDate.of(2026, 6, 21), TargetType.SUNSET)));
    }

    @Test
    @DisplayName("evaluateWithDetails() delegates to the wrapped strategy and returns the full detail")
    void evaluateWithDetails_delegatesAndReturnsDetail() {
        when(delegate.evaluateWithDetails(atmosphericData)).thenReturn(evaluationDetail);

        EvaluationDetail result = decorator.evaluateWithDetails(atmosphericData);

        assertThat(result).isSameAs(evaluationDetail);
        assertThat(result.promptSent()).isEqualTo("user prompt text");
        assertThat(result.durationMs()).isEqualTo(350L);
        assertThat(result.tokenUsage().inputTokens()).isEqualTo(500);
        verify(delegate, times(1)).evaluateWithDetails(atmosphericData);
    }

    @Test
    @DisplayName("evaluateWithDetails() logs a successful API call with correct arguments")
    void evaluateWithDetails_logsApiCallOnSuccess() {
        when(delegate.evaluateWithDetails(atmosphericData)).thenReturn(evaluationDetail);

        decorator.evaluateWithDetails(atmosphericData);

        ArgumentCaptor<ModelUsage> usageCaptor = ArgumentCaptor.forClass(ModelUsage.class);
        verify(jobRunService).logAnthropicApiCall(
                eq(42L),
                eq(350L),
                eq(200),
                eq(null),
                eq(CallOutcome.ok()),
                usageCaptor.capture(),
                eq(new TargetEvent(LocalDate.of(2026, 6, 21), TargetType.SUNSET)));

        ModelUsage usage = usageCaptor.getValue();
        assertThat(usage.model()).isEqualTo(EvaluationModel.SONNET);
        assertThat(usage.batch()).isFalse();
        assertThat(usage.cacheDiagnostics()).isEqualTo(CacheDiagnostics.EMPTY);
        TokenUsage captured = usage.tokenUsage();
        assertThat(captured.inputTokens()).isEqualTo(500);
        assertThat(captured.outputTokens()).isEqualTo(80);
        assertThat(captured.cacheCreationInputTokens()).isEqualTo(200);
        assertThat(captured.cacheReadInputTokens()).isEqualTo(100);
    }

    @Test
    @DisplayName("evaluateWithDetails() logs a failed API call when AnthropicServiceException is thrown")
    void evaluateWithDetails_logsApiCallOnFailure() {
        AnthropicServiceException ex = mock(AnthropicServiceException.class);
        when(ex.statusCode()).thenReturn(429);
        when(ex.getMessage()).thenReturn("rate limit exceeded");

        when(delegate.evaluateWithDetails(atmosphericData)).thenThrow(ex);

        assertThatThrownBy(() -> decorator.evaluateWithDetails(atmosphericData))
                .isSameAs(ex);

        verify(jobRunService).logAnthropicApiCall(
                eq(42L),
                eq(0L),
                eq(429),
                eq("rate limit exceeded"),
                eq(new CallOutcome(false, "rate limit exceeded", "anthropic_429")),
                eq(ModelUsage.live(EvaluationModel.SONNET, TokenUsage.EMPTY)),
                eq(new TargetEvent(LocalDate.of(2026, 6, 21), TargetType.SUNSET)));
    }

    /** Runs a failing evaluation through the decorator and verifies the one failed row it wrote. */
    private void assertFailedRow(Exception failure, Integer status, String errorType, String message) {
        assertFailedRow(failure, status, errorType, message, null);
    }

    private void assertFailedRow(Exception failure, Integer status, String errorType, String message,
            String requestId) {
        when(delegate.evaluateWithDetails(atmosphericData)).thenThrow(failure);

        assertThatThrownBy(() -> decorator.evaluateWithDetails(atmosphericData)).isSameAs(failure);

        verify(jobRunService).logAnthropicApiCall(
                eq(42L), eq(0L), eq(status), eq(message),
                eq(new CallOutcome(false, message, errorType, requestId)),
                eq(ModelUsage.live(EvaluationModel.SONNET, TokenUsage.EMPTY)),
                eq(new TargetEvent(LocalDate.of(2026, 6, 21), TargetType.SUNSET)));
    }

    @Test
    @DisplayName("a 401 is logged with status 401 and error type anthropic_401")
    void failure_rejectedKey_logsStatusAndType() {
        AnthropicServiceException ex = mock(AnthropicServiceException.class);
        when(ex.statusCode()).thenReturn(401);
        when(ex.getMessage()).thenReturn("invalid x-api-key");

        assertFailedRow(ex, 401, "anthropic_401", "invalid x-api-key");
    }

    @Test
    @DisplayName("a 529 is logged with status 529 and error type anthropic_529")
    void failure_overloaded_logsStatusAndType() {
        AnthropicServiceException ex = mock(AnthropicServiceException.class);
        when(ex.statusCode()).thenReturn(529);
        when(ex.getMessage()).thenReturn("overloaded");

        assertFailedRow(ex, 529, "anthropic_529", "overloaded");
    }

    @Test
    @DisplayName("an I/O failure has no HTTP status: a null status, not a placeholder 500, and its type name")
    void failure_ioFailure_logsNullStatus() {
        assertFailedRow(new com.anthropic.errors.AnthropicIoException("timed out"), null,
                "AnthropicIoException", "timed out");
    }

    @Test
    @DisplayName("a non-Anthropic exception has no HTTP status: a null status and its simple class name")
    void failure_otherException_logsNullStatus() {
        assertFailedRow(new IllegalStateException("boom"), null, "IllegalStateException", "boom");
    }

    @Test
    @DisplayName("evaluateWithDetails() rethrows WeatherDataFetchException without recording metrics")
    void evaluateWithDetails_rethrowsWeatherDataFetchException() {
        WeatherDataFetchException ex = new WeatherDataFetchException(
                "Weather data unavailable", "Durham UK", "SUNSET", null);

        when(delegate.evaluateWithDetails(atmosphericData)).thenThrow(ex);

        assertThatThrownBy(() -> decorator.evaluateWithDetails(atmosphericData))
                .isSameAs(ex);

        verifyNoInteractions(jobRunService);
    }

    @Test
    @DisplayName("evaluateWithDetails() rethrows AnthropicServiceException after logging")
    void evaluateWithDetails_rethrowsAnthropicException() {
        AnthropicServiceException ex = mock(AnthropicServiceException.class);
        when(ex.statusCode()).thenReturn(529);
        when(ex.getMessage()).thenReturn("overloaded");

        when(delegate.evaluateWithDetails(atmosphericData)).thenThrow(ex);

        assertThatThrownBy(() -> decorator.evaluateWithDetails(atmosphericData))
                .isSameAs(ex);
    }

    @Test
    @DisplayName("getEvaluationModel() delegates to the wrapped strategy")
    void getEvaluationModel_delegatesToDelegate() {
        when(delegate.getEvaluationModel()).thenReturn(EvaluationModel.SONNET);

        EvaluationModel result = decorator.getEvaluationModel();

        assertThat(result).isEqualTo(EvaluationModel.SONNET);
    }

    @Test
    @DisplayName("evaluateWithDetails() does not record metrics when jobRun is null")
    void evaluateWithDetails_noMetricsWhenJobRunNull() {
        MetricsLoggingDecorator nullRunDecorator =
                new MetricsLoggingDecorator(delegate, jobRunService, null);
        when(delegate.evaluateWithDetails(atmosphericData)).thenReturn(evaluationDetail);

        EvaluationDetail result = nullRunDecorator.evaluateWithDetails(atmosphericData);

        assertThat(result).isSameAs(evaluationDetail);
        verifyNoInteractions(jobRunService);
    }

    @Test
    @DisplayName("a 400 content-filter rejection is recorded as a failed content_filter row")
    void failure_contentFilter400_recordsFailedRow() {
        AnthropicServiceException ex = mock(AnthropicServiceException.class);
        when(ex.statusCode()).thenReturn(400);
        when(ex.getMessage()).thenReturn("Output blocked by content filtering policy");

        assertFailedRow(ex, 400, "content_filter", "Output blocked by content filtering policy");
    }

    @Test
    @DisplayName("a real 400 carrying an error code is recorded with the code in its error type and its request ID")
    void failure_400WithErrorCode_recordsCodeInType() {
        BadRequestException ex = AnthropicErrorFixtures.badRequest("Spend limit", "contract_spend_limit_reached");

        assertFailedRow(ex, 400, "anthropic_400_contract_spend_limit_reached", ex.getMessage(), "req_test");
        assertThat(ex.getMessage()).doesNotContain("req_test");
    }

    @Test
    @DisplayName("a real 400 naming content filtering in its API message is recorded as content_filter")
    void failure_realContentFilter400_recordsContentFilter() {
        BadRequestException ex = AnthropicErrorFixtures.badRequest("Blocked by content filtering", null);

        assertFailedRow(ex, 400, "content_filter", ex.getMessage(), "req_test");
    }

    @Test
    @DisplayName("a 400 whose message is not a content-filter rejection is recorded as a plain failure")
    void failure_other400_recordsFailedRow() {
        AnthropicServiceException ex = mock(AnthropicServiceException.class);
        when(ex.statusCode()).thenReturn(400);
        when(ex.getMessage()).thenReturn("invalid request");

        assertFailedRow(ex, 400, "anthropic_400", "invalid request");
    }

    @Test
    @DisplayName("a 400 with no message is recorded with a null message and does not NPE on the filter check")
    void failure_400WithoutMessage_recordsFailedRow() {
        AnthropicServiceException ex = mock(AnthropicServiceException.class);
        when(ex.statusCode()).thenReturn(400);
        when(ex.getMessage()).thenReturn(null);

        assertFailedRow(ex, 400, "anthropic_400", null);
    }

    @Test
    @DisplayName("evaluateWithDetails() returns the detail without recording when the job run service is absent")
    void evaluateWithDetails_noMetricsWhenServiceNull() {
        MetricsLoggingDecorator noServiceDecorator = new MetricsLoggingDecorator(delegate, null, jobRun);
        when(delegate.evaluateWithDetails(atmosphericData)).thenReturn(evaluationDetail);

        assertThat(noServiceDecorator.evaluateWithDetails(atmosphericData)).isSameAs(evaluationDetail);
    }
}
