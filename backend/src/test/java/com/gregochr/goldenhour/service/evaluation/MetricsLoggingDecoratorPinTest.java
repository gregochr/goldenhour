package com.gregochr.goldenhour.service.evaluation;

import com.anthropic.errors.AnthropicServiceException;
import com.anthropic.errors.BadRequestException;
import com.gregochr.goldenhour.AnthropicErrorFixtures;
import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.entity.ApiCallLogEntity;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.exception.WeatherDataFetchException;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CacheDiagnostics;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.EvaluationDetail;
import com.gregochr.goldenhour.model.ModelUsage;
import com.gregochr.goldenhour.model.SunsetEvaluation;
import com.gregochr.goldenhour.model.TargetEvent;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.repository.ApiCallLogRepository;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.repository.JobRunRepository;
import com.gregochr.goldenhour.service.CostCalculator;
import com.gregochr.goldenhour.service.ExchangeRateService;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.util.CapturedLog;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Pins the columns of the {@code api_call_log} row {@link MetricsLoggingDecorator} causes to be written (through a
 * real {@link JobRunService}), its log lines, and what happens when writing the row itself fails.
 */
@ExtendWith(MockitoExtension.class)
class MetricsLoggingDecoratorPinTest {

    private static final LocalDate DATE = LocalDate.of(2026, 6, 21);
    private static final String LOGGER = MetricsLoggingDecorator.class.getName() + " ";
    private static final String MODEL_ID = EvaluationModel.SONNET.getModelId();

    @Mock private EvaluationStrategy delegate;
    @Mock private JobRunRepository jobRunRepository;
    @Mock private ApiCallLogRepository apiCallLogRepository;
    @Mock private ForecastBatchRepository forecastBatchRepository;
    @Mock private CostCalculator costCalculator;
    @Mock private ExchangeRateService exchangeRateService;
    @Mock private JobRunService failingService;

    private final AtmosphericData data = TestAtmosphericData.defaults();
    private MetricsLoggingDecorator decorator;
    private JobRunEntity jobRun;
    private CapturedLog log;

    @BeforeEach
    void setUp() {
        jobRun = new JobRunEntity();
        jobRun.setId(42L);
        JobRunService real = new JobRunService(jobRunRepository, apiCallLogRepository, forecastBatchRepository,
                costCalculator, exchangeRateService, new ObjectMapper(), "test");
        decorator = new MetricsLoggingDecorator(delegate, real, jobRun);
        when(delegate.getEvaluationModel()).thenReturn(EvaluationModel.SONNET);
        log = new CapturedLog(MetricsLoggingDecorator.class);
    }

    @AfterEach
    void tearDown() {
        log.close();
    }

    private ApiCallLogEntity savedRow() {
        ArgumentCaptor<ApiCallLogEntity> row = ArgumentCaptor.forClass(ApiCallLogEntity.class);
        verify(apiCallLogRepository).save(row.capture());
        return row.getValue();
    }

    private static ApiCallLogEntity row(EvaluationModel model, long durationMs, Integer status, boolean succeeded,
            String message, String errorType, String requestId, TokenUsage usage, long cost) {
        return ApiCallLogEntity.builder().jobRunId(42L).service(ServiceName.ANTHROPIC).durationMs(durationMs)
                .statusCode(status).succeeded(succeeded).errorMessage(message).errorType(errorType)
                .requestId(requestId).targetDate(DATE).targetType(TargetType.SUNSET).evaluationModel(model)
                .isBatch(false).inputTokens(usage.inputTokens()).outputTokens(usage.outputTokens())
                .cacheCreationInputTokens(usage.cacheCreationInputTokens())
                .cacheReadInputTokens(usage.cacheReadInputTokens()).costMicroDollars(cost)
                .requestMethod("POST").requestUrl("https://api.anthropic.com/v1/messages").responseBody(message)
                .build();
    }

    private void assertRow(ApiCallLogEntity expected) {
        assertThat(savedRow()).usingRecursiveComparison()
                .ignoringFields("calledAt", "completedAt", "createdAt").isEqualTo(expected);
    }

    private static EvaluationDetail detail(Integer rating, long durationMs, TokenUsage usage) {
        return new EvaluationDetail(new SunsetEvaluation(rating, 70, null, "s"), "p", "r", durationMs, usage);
    }

    private String entry() {
        return LOGGER + "INFO Anthropic (" + MODEL_ID + ") <- " + data.locationName() + " SUNSET " + DATE;
    }

    @ParameterizedTest
    @ValueSource(longs = {0, 350})
    @DisplayName("a success writes every column, a zero duration and zero tokens staying zero")
    void successRow(long durationMs) {
        TokenUsage usage = durationMs == 0 ? new TokenUsage(0, 0, 0, 0) : new TokenUsage(500, 80, 200, 100);
        when(delegate.evaluateWithDetails(data)).thenReturn(detail(null, durationMs, usage));
        when(costCalculator.calculateCostMicroDollars(EvaluationModel.SONNET, usage, false)).thenReturn(99L);

        decorator.evaluateWithDetails(data);

        assertRow(row(EvaluationModel.SONNET, durationMs, 200, true, null, null, null, usage, 99L));
        assertThat(log.lines()).containsExactly(entry(), LOGGER + "INFO Anthropic -> " + data.locationName()
                + " SUNSET: rating=null/5 fiery=70/100 golden=null/100 (" + durationMs + "ms, "
                + usage.totalTokens() + "tok)");
    }

    @Test
    @DisplayName("a failure writes a zero duration, zero tokens, the status, type, message and request ID")
    void failureRow() {
        BadRequestException failure = AnthropicErrorFixtures.badRequest("Spend limit",
                "contract_spend_limit_reached");
        when(delegate.evaluateWithDetails(data)).thenThrow(failure);
        when(costCalculator.calculateCostMicroDollars(EvaluationModel.SONNET, TokenUsage.EMPTY, false))
                .thenReturn(0L);

        assertThatThrownBy(() -> decorator.evaluateWithDetails(data)).isSameAs(failure);

        assertRow(row(EvaluationModel.SONNET, 0, 400, false, "Spend limit",
                "anthropic_400_contract_spend_limit_reached", "req_test", TokenUsage.EMPTY, 0L));
        assertThat(log.lines()).containsExactly(entry(), LOGGER
                + "ERROR Anthropic evaluation failed (request req_test): " + failure.getMessage() + " | "
                + failure);
    }

    @Test
    @DisplayName("an error with no message or status writes nulls, not blanks")
    void failureWithNothing() {
        IllegalStateException failure = new IllegalStateException();
        when(delegate.evaluateWithDetails(data)).thenThrow(failure);
        when(costCalculator.calculateCostMicroDollars(EvaluationModel.SONNET, TokenUsage.EMPTY, false))
                .thenReturn(0L);

        assertThatThrownBy(() -> decorator.evaluateWithDetails(data)).isSameAs(failure);

        assertRow(row(EvaluationModel.SONNET, 0, null, false, null, "IllegalStateException", null,
                TokenUsage.EMPTY, 0L));
        assertThat(log.lines()).containsExactly(entry(),
                LOGGER + "ERROR Anthropic evaluation failed: null | " + failure);
    }

    @Test
    @DisplayName("a content-filter rejection warns with the location before the error line")
    void contentFilterLog() {
        AnthropicServiceException failure = AnthropicErrorFixtures.badRequest("Blocked by content filtering", null);
        when(delegate.evaluateWithDetails(data)).thenThrow(failure);
        when(costCalculator.calculateCostMicroDollars(EvaluationModel.SONNET, TokenUsage.EMPTY, false))
                .thenReturn(0L);

        assertThatThrownBy(() -> decorator.evaluateWithDetails(data)).isSameAs(failure);

        assertThat(log.lines()).containsExactly(entry(), LOGGER
                + "WARN Anthropic content filter — final failure. Location: " + data.locationName()
                + ", Target: SUNSET, Date: " + DATE + ", Model: " + MODEL_ID, LOGGER
                + "ERROR Anthropic evaluation failed (request req_test): " + failure.getMessage() + " | "
                + failure);
    }

    @Test
    @DisplayName("unavailable weather data is logged and passed on with no row")
    void weatherUnavailable() {
        WeatherDataFetchException failure = new WeatherDataFetchException("no data", "Durham", "SUNSET", null);
        when(delegate.evaluateWithDetails(data)).thenThrow(failure);

        assertThatThrownBy(() -> decorator.evaluateWithDetails(data)).isSameAs(failure);

        assertThat(log.lines()).containsExactly(entry(), LOGGER
                + "ERROR Skipping Anthropic evaluation — weather data unavailable: " + failure.getMessage());
    }

    @Test
    @DisplayName("an Error passes through untouched, with no row")
    void errorPasses() {
        StackOverflowError deep = new StackOverflowError("deep");
        when(delegate.evaluateWithDetails(data)).thenThrow(deep);

        assertThatThrownBy(() -> decorator.evaluateWithDetails(data)).isSameAs(deep);

        assertThat(log.lines()).containsExactly(entry());
    }

    @Test
    @DisplayName("a metrics write that fails after a success is itself logged as a failed row and thrown")
    void metricsWriteFailsOnSuccess() {
        MetricsLoggingDecorator failing = new MetricsLoggingDecorator(delegate, failingService, jobRun);
        TokenUsage usage = new TokenUsage(1, 2, 3, 4);
        when(delegate.evaluateWithDetails(data)).thenReturn(detail(3, 8, usage));
        IllegalStateException failure = new IllegalStateException("log down");
        TargetEvent target = new TargetEvent(DATE, TargetType.SUNSET);
        doThrow(failure).when(failingService).logAnthropicApiCall(42L, 8L, 200, null,
                new CallOutcome(true, null, null, null),
                ModelUsage.live(EvaluationModel.SONNET, usage, CacheDiagnostics.EMPTY), target);

        assertThatThrownBy(() -> failing.evaluateWithDetails(data)).isSameAs(failure);

        verify(failingService).logAnthropicApiCall(42L, 0L, null, "log down",
                new CallOutcome(false, "log down", "IllegalStateException", null),
                ModelUsage.live(EvaluationModel.SONNET, TokenUsage.EMPTY), target);
    }

    @Test
    @DisplayName("a metrics write that fails after a failure replaces the original exception")
    void metricsWriteFailsOnFailure() {
        MetricsLoggingDecorator failing = new MetricsLoggingDecorator(delegate, failingService, jobRun);
        when(delegate.evaluateWithDetails(data)).thenThrow(new IllegalStateException("boom"));
        IllegalStateException second = new IllegalStateException("log down");
        doThrow(second).when(failingService).logAnthropicApiCall(42L, 0L, null, "boom",
                new CallOutcome(false, "boom", "IllegalStateException", null),
                ModelUsage.live(EvaluationModel.SONNET, TokenUsage.EMPTY), new TargetEvent(DATE, TargetType.SUNSET));

        assertThatThrownBy(() -> failing.evaluateWithDetails(data)).isSameAs(second);
    }

    @Test
    @DisplayName("a job run with no id still writes the row, with a null job run id")
    void jobRunWithoutId() {
        jobRun.setId(null);
        when(delegate.evaluateWithDetails(data)).thenReturn(detail(3, 8, TokenUsage.EMPTY));
        when(costCalculator.calculateCostMicroDollars(EvaluationModel.SONNET, TokenUsage.EMPTY, false))
                .thenReturn(0L);

        decorator.evaluateWithDetails(data);

        verify(apiCallLogRepository).save(argThat(saved -> saved != null && saved.getJobRunId() == null));
    }
}
