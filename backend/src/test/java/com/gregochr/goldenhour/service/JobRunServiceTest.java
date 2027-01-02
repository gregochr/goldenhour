package com.gregochr.goldenhour.service;

import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.ParameterizedTest;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.entity.ApiCallLogEntity;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastBatchEntity;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.CacheDiagnostics;
import com.gregochr.goldenhour.model.CacheDiagnosticsFixtures;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.HttpExchange;
import com.gregochr.goldenhour.model.ModelUsage;
import com.gregochr.goldenhour.model.PrefetchCall;
import com.gregochr.goldenhour.model.TargetEvent;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.repository.ApiCallLogRepository;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.repository.JobRunRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageRequest;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link JobRunService}.
 */
@ExtendWith(MockitoExtension.class)
class JobRunServiceTest {

    @Mock
    private JobRunRepository jobRunRepository;

    @Mock
    private ApiCallLogRepository apiCallLogRepository;

    @Mock
    private ForecastBatchRepository forecastBatchRepository;

    @Mock
    private CostCalculator costCalculator;

    @Mock
    private ExchangeRateService exchangeRateService;

    private JobRunService jobRunService;

    @BeforeEach
    void setUp() {
        jobRunService = new JobRunService(
                jobRunRepository, apiCallLogRepository, forecastBatchRepository,
                costCalculator, exchangeRateService, new ObjectMapper(), "v2.8.19");
    }

    @Nested
    @DisplayName("startRun()")
    class StartRunTests {

        @Test
        @DisplayName("creates a job run with correct run type, model, and exchange rate")
        void startRun_createsJobRunWithRunTypeAndExchangeRate() {
            when(exchangeRateService.getCurrentRate()).thenReturn(0.79);
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            JobRunEntity result = jobRunService.startRun(RunType.SCHEDULED_BATCH, false, EvaluationModel.SONNET);

            JobRunEntity saved = captor.getValue();
            assertThat(saved.getRunType()).isEqualTo(RunType.SCHEDULED_BATCH);
            assertThat(saved.getEvaluationModel()).isEqualTo(EvaluationModel.SONNET);
            assertThat(saved.getExchangeRateGbpPerUsd()).isEqualTo(0.79);
            assertThat(saved.getTriggeredManually()).isFalse();
            assertThat(saved.getSucceeded()).isEqualTo(0);
            assertThat(saved.getFailed()).isEqualTo(0);
            assertThat(result).isSameAs(saved);
        }

        @Test
        @DisplayName("stamps app version from constructor on every new run")
        void startRun_stampsAppVersion() {
            when(exchangeRateService.getCurrentRate()).thenReturn(0.79);
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.startRun(RunType.TIDE, true, EvaluationModel.HAIKU);

            assertThat(captor.getValue().getAppVersion()).isEqualTo("v2.8.19");
        }

        @Test
        @DisplayName("stamps same app version when strategies overload is used")
        void startRun_withStrategies_stampsAppVersion() {
            when(exchangeRateService.getCurrentRate()).thenReturn(0.79);
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.startRun(RunType.SCHEDULED_BATCH, false, EvaluationModel.SONNET,
                    "SENTINEL_SAMPLING(2),TIDE_ALIGNMENT");

            JobRunEntity saved = captor.getValue();
            assertThat(saved.getAppVersion()).isEqualTo("v2.8.19");
            assertThat(saved.getActiveStrategies()).isEqualTo("SENTINEL_SAMPLING(2),TIDE_ALIGNMENT");
        }

        @Test
        @DisplayName("stores the cycle id on a run a cycle started, and none on any other run")
        void startRun_storesPipelineRunId() {
            when(exchangeRateService.getCurrentRate()).thenReturn(0.79);
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.startRun(RunType.BRIEFING, false, null, null, 330L);
            jobRunService.startRun(RunType.BRIEFING, false, null);

            assertThat(captor.getAllValues().get(0).getPipelineRunId()).isEqualTo(330L);
            assertThat(captor.getAllValues().get(1).getPipelineRunId()).isNull();
        }

        @Test
        @DisplayName("stores null exchange rate and still stamps version when rate fetch fails")
        void startRun_exchangeRateFails_savesNullRateWithVersion() {
            when(exchangeRateService.getCurrentRate()).thenThrow(new RuntimeException("timeout"));
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.startRun(RunType.TIDE, false, null);

            JobRunEntity saved = captor.getValue();
            assertThat(saved.getExchangeRateGbpPerUsd()).isNull();
            assertThat(saved.getAppVersion()).isEqualTo("v2.8.19");
        }

        @Test
        @DisplayName("marks run as manually triggered when triggeredManually=true")
        void startRun_manualTrigger_setsFlag() {
            when(exchangeRateService.getCurrentRate()).thenReturn(0.79);
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.startRun(RunType.BRIEFING, true, EvaluationModel.OPUS);

            assertThat(captor.getValue().getTriggeredManually()).isTrue();
        }

        @Test
        @DisplayName("startedAt is set to a time close to now (UTC)")
        void startRun_setsStartedAtCloseToNow() {
            when(exchangeRateService.getCurrentRate()).thenReturn(0.79);
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            LocalDateTime before = LocalDateTime.now(ZoneOffset.UTC).minusSeconds(1);

            jobRunService.startRun(RunType.SCHEDULED_BATCH, false, EvaluationModel.HAIKU);

            LocalDateTime startedAt = captor.getValue().getStartedAt();
            assertThat(startedAt).isAfterOrEqualTo(before);
            assertThat(startedAt).isBeforeOrEqualTo(LocalDateTime.now(ZoneOffset.UTC).plusSeconds(1));
        }

        @Test
        @DisplayName("succeeded and failed counters are initialised to zero")
        void startRun_initialCountersAreZero() {
            when(exchangeRateService.getCurrentRate()).thenReturn(0.79);
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.startRun(RunType.WEATHER, false, null);

            JobRunEntity saved = captor.getValue();
            assertThat(saved.getSucceeded()).isEqualTo(0);
            assertThat(saved.getFailed()).isEqualTo(0);
        }

        @Test
        @DisplayName("null evaluationModel is stored as null on the entity")
        void startRun_nullModel_storesTooNull() {
            when(exchangeRateService.getCurrentRate()).thenReturn(0.79);
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.startRun(RunType.WEATHER, false, null);

            assertThat(captor.getValue().getEvaluationModel()).isNull();
        }
    }

    @Nested
    @DisplayName("logAnthropicApiCall()")
    class LogAnthropicApiCallTests {

        @Test
        @DisplayName("records API call with token fields and micro-dollar cost")
        void logAnthropicApiCall_recordsTokensAndCost() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            when(costCalculator.calculateCostMicroDollars(eq(EvaluationModel.SONNET),
                    any(TokenUsage.class), eq(false))).thenReturn(5400L);

            TokenUsage usage = new TokenUsage(400, 80, 200, 100);
            jobRunService.logAnthropicApiCall(
                    1L, 250L, 200, null, CallOutcome.ok(),
                    ModelUsage.live(EvaluationModel.SONNET, usage),
                    new TargetEvent(LocalDate.of(2026, 3, 2), TargetType.SUNSET));

            verify(apiCallLogRepository, times(1)).save(captor.capture());
            ApiCallLogEntity logged = captor.getValue();
            assertThat(logged.getJobRunId()).isEqualTo(1L);
            assertThat(logged.getService()).isEqualTo(ServiceName.ANTHROPIC);
            assertThat(logged.getDurationMs()).isEqualTo(250L);
            assertThat(logged.getSucceeded()).isTrue();
            assertThat(logged.getCostMicroDollars()).isEqualTo(5400L);
            assertThat(logged.getInputTokens()).isEqualTo(400L);
            assertThat(logged.getOutputTokens()).isEqualTo(80L);
            assertThat(logged.getCacheCreationInputTokens()).isEqualTo(200L);
            assertThat(logged.getCacheReadInputTokens()).isEqualTo(100L);
            assertThat(logged.getIsBatch()).isFalse();
            assertThat(logged.getErrorType()).as("an outcome with no error type writes none").isNull();
            assertThat(logged.getRequestMethod()).isEqualTo("POST");
            assertThat(logged.getRequestUrl()).isEqualTo("https://api.anthropic.com/v1/messages");
            assertThat(logged.getEvaluationModel()).isEqualTo(EvaluationModel.SONNET);
            assertThat(logged.getTargetDate()).isEqualTo(LocalDate.of(2026, 3, 2));
            assertThat(logged.getTargetType()).isEqualTo(TargetType.SUNSET);
            assertThat(logged.getCacheDiagnostics()).isNull();
        }

        @Test
        @DisplayName("a failed call keeps the status and error type it was given, and a null status stays null")
        void logAnthropicApiCall_failure_writesStatusAndErrorType() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            when(costCalculator.calculateCostMicroDollars(eq(EvaluationModel.SONNET),
                    any(TokenUsage.class), eq(false))).thenReturn(0L);

            TargetEvent target = new TargetEvent(LocalDate.of(2026, 3, 2), TargetType.SUNSET);
            ModelUsage usage = ModelUsage.live(EvaluationModel.SONNET, TokenUsage.EMPTY);
            jobRunService.logAnthropicApiCall(
                    1L, 250L, 401, "invalid x-api-key",
                    CallOutcome.failed("invalid x-api-key", "anthropic_401"), usage, target);
            jobRunService.logAnthropicApiCall(
                    1L, 250L, null, "timed out",
                    CallOutcome.failed("timed out", "AnthropicIoException"), usage, target);

            List<ApiCallLogEntity> rows = captor.getAllValues();
            assertThat(rows).hasSize(2);
            assertThat(rows.get(0).getStatusCode()).isEqualTo(401);
            assertThat(rows.get(0).getErrorType()).isEqualTo("anthropic_401");
            assertThat(rows.get(0).getErrorMessage()).isEqualTo("invalid x-api-key");
            assertThat(rows.get(0).getResponseBody()).isEqualTo("invalid x-api-key");
            assertThat(rows.get(0).getSucceeded()).isFalse();
            assertThat(rows.get(1).getStatusCode()).isNull();
            assertThat(rows.get(1).getErrorType()).isEqualTo("AnthropicIoException");
            assertThat(rows.get(1).getSucceeded()).isFalse();
        }

        @Test
        @DisplayName("an error type longer than the column (VARCHAR 100) is cut to fit, never rejected")
        void logAnthropicApiCall_overlongErrorType_isTruncatedToTheColumn() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            when(costCalculator.calculateCostMicroDollars(eq(EvaluationModel.SONNET),
                    any(TokenUsage.class), eq(false))).thenReturn(0L);

            jobRunService.logAnthropicApiCall(
                    1L, 250L, null, null, CallOutcome.failed("x", "E".repeat(150)),
                    ModelUsage.live(EvaluationModel.SONNET, TokenUsage.EMPTY), TargetEvent.NONE);

            assertThat(captor.getValue().getErrorType()).hasSize(100);
            assertThat(captor.getValue().getTargetDate()).isNull();
            assertThat(captor.getValue().getTargetType()).isNull();
        }
    }

    @Nested
    @DisplayName("completeRun()")
    class CompleteRunTests {

        @Test
        @DisplayName("aggregates micro-dollar costs across the run's api call logs")
        void completeRun_aggregatesMicroDollarCost() {
            LocalDateTime startTime = LocalDateTime.now(ZoneOffset.UTC).minus(1, ChronoUnit.SECONDS);
            JobRunEntity jobRun = JobRunEntity.builder()
                    .id(1L)
                    .runType(RunType.SCHEDULED_BATCH)
                    .startedAt(startTime)
                    .build();
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            when(apiCallLogRepository.sumCostMicroDollarsByJobRunId(1L)).thenReturn(10800L);

            jobRunService.completeRun(jobRun, 5, 2);

            verify(jobRunRepository, times(1)).save(captor.capture());
            JobRunEntity completed = captor.getValue();
            assertThat(completed.getCompletedAt()).isNotNull();
            assertThat(completed.getDurationMs()).isGreaterThan(0L);
            assertThat(completed.getSucceeded()).isEqualTo(5);
            assertThat(completed.getFailed()).isEqualTo(2);
            assertThat(completed.getTotalCostMicroDollars()).isEqualTo(10800L);
            verify(apiCallLogRepository).sumCostMicroDollarsByJobRunId(1L);
            verify(apiCallLogRepository, never()).findByJobRunIdOrderByCalledAtAsc(1L);
        }

        @Test
        @DisplayName("with date list sets minTargetDate and maxTargetDate correctly")
        void completeRun_withDates_setsMinAndMaxTargetDate() {
            LocalDateTime startTime = LocalDateTime.now(ZoneOffset.UTC).minus(1, ChronoUnit.SECONDS);
            JobRunEntity jobRun = JobRunEntity.builder()
                    .id(2L)
                    .runType(RunType.BRIEFING)
                    .startedAt(startTime)
                    .build();
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            when(apiCallLogRepository.sumCostMicroDollarsByJobRunId(2L)).thenReturn(0L);

            jobRunService.completeRun(jobRun, 3, 0,
                    List.of(LocalDate.of(2026, 4, 15),
                            LocalDate.of(2026, 4, 12),
                            LocalDate.of(2026, 4, 20)));

            JobRunEntity completed = captor.getValue();
            assertThat(completed.getMinTargetDate()).isEqualTo(LocalDate.of(2026, 4, 12));
            assertThat(completed.getMaxTargetDate()).isEqualTo(LocalDate.of(2026, 4, 20));
        }

        @Test
        @DisplayName("with empty date list does not set target date fields")
        void completeRun_withEmptyDateList_doesNotSetTargetDates() {
            LocalDateTime startTime = LocalDateTime.now(ZoneOffset.UTC).minus(1, ChronoUnit.SECONDS);
            JobRunEntity jobRun = JobRunEntity.builder()
                    .id(3L)
                    .runType(RunType.SCHEDULED_BATCH)
                    .startedAt(startTime)
                    .build();
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            when(apiCallLogRepository.sumCostMicroDollarsByJobRunId(3L)).thenReturn(0L);

            jobRunService.completeRun(jobRun, 0, 0, List.of());

            JobRunEntity completed = captor.getValue();
            assertThat(completed.getMinTargetDate()).isNull();
            assertThat(completed.getMaxTargetDate()).isNull();
        }

        @Test
        @DisplayName("with null date list does not set target date fields")
        void completeRun_withNullDateList_doesNotSetTargetDates() {
            LocalDateTime startTime = LocalDateTime.now(ZoneOffset.UTC).minus(1, ChronoUnit.SECONDS);
            JobRunEntity jobRun = JobRunEntity.builder()
                    .id(4L)
                    .runType(RunType.WEATHER)
                    .startedAt(startTime)
                    .build();
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            when(apiCallLogRepository.sumCostMicroDollarsByJobRunId(4L)).thenReturn(0L);

            jobRunService.completeRun(jobRun, 0, 0, null);

            JobRunEntity completed = captor.getValue();
            assertThat(completed.getMinTargetDate()).isNull();
            assertThat(completed.getMaxTargetDate()).isNull();
        }

        @Test
        @DisplayName("completedAt is set to a time close to now")
        void completeRun_setsCompletedAtCloseToNow() {
            LocalDateTime startTime = LocalDateTime.now(ZoneOffset.UTC).minus(1, ChronoUnit.SECONDS);
            JobRunEntity jobRun = JobRunEntity.builder()
                    .id(5L)
                    .runType(RunType.SCHEDULED_BATCH)
                    .startedAt(startTime)
                    .build();
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            when(apiCallLogRepository.sumCostMicroDollarsByJobRunId(5L)).thenReturn(0L);
            LocalDateTime before = LocalDateTime.now(ZoneOffset.UTC).minusSeconds(1);

            jobRunService.completeRun(jobRun, 1, 0);

            LocalDateTime completedAt = captor.getValue().getCompletedAt();
            assertThat(completedAt).isAfterOrEqualTo(before);
            assertThat(completedAt).isBeforeOrEqualTo(LocalDateTime.now(ZoneOffset.UTC).plusSeconds(1));
        }

        @Test
        @DisplayName("durationMs reflects elapsed time since startedAt")
        void completeRun_durationMsReflectsElapsed() {
            LocalDateTime startTime = LocalDateTime.now(ZoneOffset.UTC).minus(500, ChronoUnit.MILLIS);
            JobRunEntity jobRun = JobRunEntity.builder()
                    .id(6L)
                    .runType(RunType.SCHEDULED_BATCH)
                    .startedAt(startTime)
                    .build();
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            when(apiCallLogRepository.sumCostMicroDollarsByJobRunId(6L)).thenReturn(0L);

            jobRunService.completeRun(jobRun, 0, 0);

            assertThat(captor.getValue().getDurationMs()).isGreaterThanOrEqualTo(500L);
        }
    }

    @Nested
    @DisplayName("logApiCall()")
    class LogApiCallTests {

        @Test
        @DisplayName("for non-Anthropic service uses flat micro-dollar cost")
        void logApiCall_nonAnthropic_usesFlatCost() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            when(costCalculator.calculateFlatCostMicroDollars(ServiceName.WORLD_TIDES)).thenReturn(3000L);

            jobRunService.logApiCall(1L, ServiceName.WORLD_TIDES,
                    HttpExchange.get("https://www.worldtides.info/api/v3", 100L, 200), CallOutcome.ok());

            ApiCallLogEntity logged = captor.getValue();
            assertThat(logged.getCostMicroDollars()).isEqualTo(3000L);
            assertThat(logged.getInputTokens()).isNull();
            assertThat(logged.getEvaluationModel()).isNull();
            assertThat(logged.getCacheDiagnostics()).isNull();
        }

        @Test
        @DisplayName("records service, URL, method, status code and success flag correctly")
        void logApiCall_recordsAllFields() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            when(costCalculator.calculateFlatCostMicroDollars(ServiceName.OPEN_METEO_FORECAST)).thenReturn(0L);

            jobRunService.logApiCall(7L, ServiceName.OPEN_METEO_FORECAST,
                    HttpExchange.get("https://api.open-meteo.com/v1/forecast", 120L, 200),
                    CallOutcome.ok());

            ApiCallLogEntity logged = captor.getValue();
            assertThat(logged.getJobRunId()).isEqualTo(7L);
            assertThat(logged.getService()).isEqualTo(ServiceName.OPEN_METEO_FORECAST);
            assertThat(logged.getRequestMethod()).isEqualTo("GET");
            assertThat(logged.getRequestUrl()).isEqualTo("https://api.open-meteo.com/v1/forecast");
            assertThat(logged.getDurationMs()).isEqualTo(120L);
            assertThat(logged.getStatusCode()).isEqualTo(200);
            assertThat(logged.getSucceeded()).isTrue();
            assertThat(logged.getRequestBody()).isNull();
            assertThat(logged.getResponseBody()).isNull();
            assertThat(logged.getErrorMessage()).isNull();
            assertThat(logged.getCalledAt()).isNotNull().isEqualTo(logged.getCompletedAt())
                    .isEqualTo(logged.getCreatedAt());
        }

        @Test
        @DisplayName("error message longer than 500 characters is truncated to 500")
        void logApiCall_longErrorMessage_isTruncatedTo500Chars() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            when(costCalculator.calculateFlatCostMicroDollars(ServiceName.WORLD_TIDES)).thenReturn(0L);
            String longError = "e".repeat(600);

            jobRunService.logApiCall(1L, ServiceName.WORLD_TIDES,
                    HttpExchange.get("https://example.com", 50L, 500), CallOutcome.failed(longError));

            assertThat(captor.getValue().getErrorMessage()).hasSize(500);
        }

        @Test
        @DisplayName("error message exactly 500 characters is not truncated")
        void logApiCall_errorMessageExactly500Chars_isNotTruncated() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            when(costCalculator.calculateFlatCostMicroDollars(ServiceName.WORLD_TIDES)).thenReturn(0L);
            String exactError = "x".repeat(500);

            jobRunService.logApiCall(1L, ServiceName.WORLD_TIDES,
                    HttpExchange.get("https://example.com", 50L, 500), CallOutcome.failed(exactError));

            assertThat(captor.getValue().getErrorMessage()).isEqualTo(exactError);
        }

        @Test
        @DisplayName("null error message is stored as null (not truncated to empty string)")
        void logApiCall_nullErrorMessage_isStoredAsNull() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            when(costCalculator.calculateFlatCostMicroDollars(ServiceName.OPEN_METEO_FORECAST)).thenReturn(0L);

            jobRunService.logApiCall(1L, ServiceName.OPEN_METEO_FORECAST,
                    HttpExchange.get("https://example.com", 50L, 200), CallOutcome.ok());

            assertThat(captor.getValue().getErrorMessage()).isNull();
        }

        @Test
        @DisplayName("an ANTHROPIC call computes its cost from the usage's tokens and stores token columns")
        void logApiCall_anthropicWithTokenUsage_recordsRealCostAndTokens() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            TokenUsage usage = new TokenUsage(1200, 300, 50, 20);
            when(costCalculator.calculateCostMicroDollars(EvaluationModel.OPUS, usage, false))
                    .thenReturn(87000L);

            jobRunService.logApiCall(9L, ServiceName.ANTHROPIC,
                    HttpExchange.post("briefing-best-bet", "{\"rollup\":true}", 250L, 200, "raw"),
                    CallOutcome.ok(), ModelUsage.live(EvaluationModel.OPUS, usage));

            ApiCallLogEntity logged = captor.getValue();
            assertThat(logged.getService()).isEqualTo(ServiceName.ANTHROPIC);
            assertThat(logged.getRequestUrl()).isEqualTo("briefing-best-bet");
            assertThat(logged.getRequestBody()).isEqualTo("{\"rollup\":true}");
            assertThat(logged.getCostMicroDollars()).isEqualTo(87000L);
            assertThat(logged.getInputTokens()).isEqualTo(1200L);
            assertThat(logged.getOutputTokens()).isEqualTo(300L);
            assertThat(logged.getCacheCreationInputTokens()).isEqualTo(50L);
            assertThat(logged.getCacheReadInputTokens()).isEqualTo(20L);
            assertThat(logged.getRequestMethod()).isEqualTo("POST");
            assertThat(logged.getResponseBody()).isEqualTo("raw");
            assertThat(logged.getEvaluationModel()).isEqualTo(EvaluationModel.OPUS);
            assertThat(logged.getErrorType()).isNull();
        }

        @Test
        @DisplayName("a batch-priced ANTHROPIC usage asks the calculator for the batch rate")
        void logApiCall_anthropicBatchUsage_pricedAtBatchRate() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            TokenUsage usage = new TokenUsage(1200, 300, 50, 20);
            when(costCalculator.calculateCostMicroDollars(EvaluationModel.OPUS, usage, true))
                    .thenReturn(43500L);

            jobRunService.logApiCall(9L, ServiceName.ANTHROPIC,
                    HttpExchange.post("briefing-best-bet", null, 250L, 200, null), CallOutcome.ok(),
                    ModelUsage.batch(EvaluationModel.OPUS, usage, CacheDiagnostics.EMPTY));

            assertThat(captor.getValue().getCostMicroDollars()).isEqualTo(43500L);
        }

        @Test
        @DisplayName("an ANTHROPIC usage with null tokens records zero cost and null token columns")
        void logApiCall_anthropicNullTokenUsage_recordsZeroCostAndNullTokens() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.logApiCall(9L, ServiceName.ANTHROPIC,
                    HttpExchange.post("briefing-gloss", null, 40L, null, null), CallOutcome.failed("boom"),
                    ModelUsage.live(EvaluationModel.HAIKU, null));

            ApiCallLogEntity logged = captor.getValue();
            assertThat(logged.getCostMicroDollars()).isEqualTo(0L);
            assertThat(logged.getInputTokens()).isNull();
            assertThat(logged.getOutputTokens()).isNull();
            assertThat(logged.getCacheCreationInputTokens()).isNull();
            assertThat(logged.getCacheReadInputTokens()).isNull();
            assertThat(logged.getEvaluationModel()).isEqualTo(EvaluationModel.HAIKU);
            assertThat(logged.getErrorMessage()).isEqualTo("boom");
            verifyNoInteractions(costCalculator);
        }
    }

    @Nested
    @DisplayName("cache diagnostics column")
    class CacheDiagnosticsTests {

        private static final String MISS_JSON =
                "{\"status\":\"MISS\",\"reason\":\"messages_changed\",\"missedInputTokens\":1234}";

        private ArgumentCaptor<ApiCallLogEntity> captureSaves() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            return captor;
        }

        @Test
        @DisplayName("logAnthropicApiCall stores the diagnostics as compact JSON")
        void logAnthropicApiCall_storesDiagnostics() {
            ArgumentCaptor<ApiCallLogEntity> captor = captureSaves();
            when(costCalculator.calculateCostMicroDollars(eq(EvaluationModel.SONNET),
                    any(TokenUsage.class), eq(false))).thenReturn(0L);

            jobRunService.logAnthropicApiCall(1L, 250L, 200, null, CallOutcome.ok(),
                    ModelUsage.live(EvaluationModel.SONNET, new TokenUsage(400, 80, 200, 100),
                            CacheDiagnosticsFixtures.MESSAGES_CHANGED_READ),
                    new TargetEvent(LocalDate.of(2026, 3, 2), TargetType.SUNSET));

            assertThat(captor.getValue().getCacheDiagnostics()).isEqualTo(MISS_JSON);
        }

        @Test
        @DisplayName("logApiCall with an error type stores it, clipped to the column's 100 characters")
        void logApiCall_storesErrorType() {
            ArgumentCaptor<ApiCallLogEntity> captor = captureSaves();

            jobRunService.logApiCall(1L, ServiceName.ANTHROPIC,
                    HttpExchange.post("briefing-gloss", null, 10L, 400, null),
                    CallOutcome.failed("boom", "x".repeat(150)),
                    ModelUsage.live(EvaluationModel.HAIKU, null));
            assertThat(captor.getValue().getErrorType()).isEqualTo("x".repeat(100));

            jobRunService.logApiCall(1L, ServiceName.ANTHROPIC,
                    HttpExchange.post("briefing-gloss", null, 10L, 400, null),
                    CallOutcome.failed("boom"), ModelUsage.live(EvaluationModel.HAIKU, null));
            assertThat(captor.getValue().getErrorType()).isNull();
        }

        @Test
        @DisplayName("logApiCall stores a request ID in its own column, clipped to 100 characters")
        void logApiCall_storesRequestId() {
            ArgumentCaptor<ApiCallLogEntity> captor = captureSaves();

            jobRunService.logApiCall(1L, ServiceName.ANTHROPIC,
                    HttpExchange.post("briefing-gloss", null, 10L, 400, null),
                    CallOutcome.failed("boom", "anthropic_400", "req_011CXabc"),
                    ModelUsage.live(EvaluationModel.HAIKU, null));
            assertThat(captor.getValue().getRequestId()).isEqualTo("req_011CXabc");
            assertThat(captor.getValue().getErrorMessage()).isEqualTo("boom");

            jobRunService.logApiCall(1L, ServiceName.ANTHROPIC,
                    HttpExchange.post("briefing-gloss", null, 10L, 400, null),
                    CallOutcome.failed("boom", "anthropic_400", "r".repeat(150)),
                    ModelUsage.live(EvaluationModel.HAIKU, null));
            assertThat(captor.getValue().getRequestId()).isEqualTo("r".repeat(100));

            jobRunService.logApiCall(1L, ServiceName.ANTHROPIC,
                    HttpExchange.post("briefing-gloss", null, 10L, 400, null),
                    CallOutcome.failed("boom", "anthropic_400"), ModelUsage.live(EvaluationModel.HAIKU, null));
            assertThat(captor.getValue().getRequestId()).isNull();
        }

        @Test
        @DisplayName("logAnthropicApiCall stores a request ID in its own column")
        void logAnthropicApiCall_storesRequestId() {
            ArgumentCaptor<ApiCallLogEntity> captor = captureSaves();

            jobRunService.logAnthropicApiCall(1L, 0L, 400, "boom",
                    CallOutcome.failed("boom", "anthropic_400", "req_011CXabc"),
                    ModelUsage.live(EvaluationModel.SONNET, TokenUsage.EMPTY), TargetEvent.NONE);
            assertThat(captor.getValue().getRequestId()).isEqualTo("req_011CXabc");

            jobRunService.logAnthropicApiCall(1L, 0L, 400, "boom", CallOutcome.failed("boom", "anthropic_400"),
                    ModelUsage.live(EvaluationModel.SONNET, TokenUsage.EMPTY), TargetEvent.NONE);
            assertThat(captor.getValue().getRequestId()).isNull();
        }

        @Test
        @DisplayName("logBatchResult stores the diagnostics as compact JSON")
        void logBatchResult_storesDiagnostics() {
            ArgumentCaptor<ApiCallLogEntity> captor = captureSaves();
            when(costCalculator.calculateCostMicroDollars(eq(EvaluationModel.HAIKU),
                    any(TokenUsage.class), eq(true))).thenReturn(0L);

            jobRunService.logBatchResult(1L, "msgbatch_1", "fc-42-2026-03-02-SUNSET", CallOutcome.ok(),
                    ModelUsage.batch(EvaluationModel.HAIKU, new TokenUsage(400, 80, 200, 100),
                            CacheDiagnosticsFixtures.MESSAGES_CHANGED_READ),
                    new TargetEvent(LocalDate.of(2026, 3, 2), TargetType.SUNSET), null);

            assertThat(captor.getValue().getCacheDiagnostics()).isEqualTo(MISS_JSON);
            assertThat(captor.getValue().getIsBatch()).isTrue();
        }

        @Test
        @DisplayName("logApiCall (the usage-carrying form) stores the diagnostics as compact JSON")
        void logApiCall_storesDiagnostics() {
            ArgumentCaptor<ApiCallLogEntity> captor = captureSaves();
            when(costCalculator.calculateCostMicroDollars(eq(EvaluationModel.HAIKU),
                    any(TokenUsage.class), eq(false))).thenReturn(0L);

            jobRunService.logApiCall(9L, ServiceName.ANTHROPIC,
                    HttpExchange.post("briefing-gloss", null, 40L, 200, "ok"), CallOutcome.ok(),
                    ModelUsage.live(EvaluationModel.HAIKU, new TokenUsage(400, 80, 0, 0),
                            CacheDiagnosticsFixtures.MESSAGES_CHANGED_READ));

            assertThat(captor.getValue().getCacheDiagnostics()).isEqualTo(MISS_JSON);
        }

        @Test
        @DisplayName("a pending comparison is stored as {\"status\":\"PENDING\"}")
        void pendingComparisonIsStored() {
            ArgumentCaptor<ApiCallLogEntity> captor = captureSaves();
            when(costCalculator.calculateCostMicroDollars(eq(EvaluationModel.HAIKU),
                    any(TokenUsage.class), eq(true))).thenReturn(0L);

            jobRunService.logBatchResult(1L, "msgbatch_1", "fc-42-2026-03-02-SUNSET", CallOutcome.ok(),
                    ModelUsage.batch(EvaluationModel.HAIKU, TokenUsage.EMPTY,
                            new CacheDiagnostics(CacheDiagnostics.Status.PENDING, null, null)),
                    TargetEvent.NONE, null);

            assertThat(captor.getValue().getCacheDiagnostics()).isEqualTo("{\"status\":\"PENDING\"}");
        }

        @Test
        @DisplayName("a call that carries none (null, EMPTY, a failed call, a usage-less call) writes null")
        void callsWithoutDiagnosticsWriteNull() {
            ArgumentCaptor<ApiCallLogEntity> captor = captureSaves();
            when(costCalculator.calculateCostMicroDollars(any(), any(TokenUsage.class), anyBoolean()))
                    .thenReturn(0L);

            jobRunService.logAnthropicApiCall(1L, 0L, 500, "boom", CallOutcome.failed("boom", "anthropic_500"),
                    ModelUsage.live(EvaluationModel.SONNET, TokenUsage.EMPTY, null), TargetEvent.NONE);
            jobRunService.logAnthropicApiCall(1L, 0L, 200, null, CallOutcome.ok(),
                    ModelUsage.live(EvaluationModel.SONNET, TokenUsage.EMPTY, CacheDiagnostics.EMPTY),
                    TargetEvent.NONE);
            jobRunService.logAnthropicApiCall(1L, 0L, 200, null, CallOutcome.ok(),
                    ModelUsage.live(EvaluationModel.SONNET, TokenUsage.EMPTY), TargetEvent.NONE);
            jobRunService.logBatchResult(1L, "b", "c", CallOutcome.failed("m", "e"),
                    ModelUsage.batch(null, null, null), TargetEvent.NONE, null);
            jobRunService.logApiCall(9L, ServiceName.ANTHROPIC,
                    HttpExchange.post("briefing-gloss", null, 40L, null, null), CallOutcome.failed("boom"),
                    ModelUsage.live(EvaluationModel.HAIKU, null));
            jobRunService.logApiCall(1L, ServiceName.WORLD_TIDES, HttpExchange.get("https://x", 1L, 200),
                    CallOutcome.ok());

            assertThat(captor.getAllValues()).hasSize(6)
                    .allSatisfy(row -> assertThat(row.getCacheDiagnostics()).isNull());
        }
    }

    @Nested
    @DisplayName("getRecentRuns()")
    class GetRecentRunsTests {

        @Test
        @DisplayName("returns paginated results for run type")
        void getRecentRuns_returnsPaginatedResults() {
            when(jobRunRepository.findByRunTypeOrderByStartedAtDescIdDesc(
                    eq(RunType.WEATHER), eq(PageRequest.of(0, 10))))
                    .thenReturn(List.of(
                            JobRunEntity.builder().id(1L).runType(RunType.WEATHER).build(),
                            JobRunEntity.builder().id(2L).runType(RunType.WEATHER).build()
                    ));

            List<JobRunEntity> result = jobRunService.getRecentRuns(RunType.WEATHER, 10);

            assertThat(result).hasSize(2);
            assertThat(result.get(0).getId()).isEqualTo(1L);
            assertThat(result.get(1).getId()).isEqualTo(2L);
        }

        @Test
        @DisplayName("clamps limit to 1 when caller passes 0 to avoid invalid PageRequest")
        void getRecentRuns_limitZero_usesPageSizeOf1() {
            when(jobRunRepository.findByRunTypeOrderByStartedAtDescIdDesc(
                    eq(RunType.WEATHER), eq(PageRequest.of(0, 1))))
                    .thenReturn(List.of());

            jobRunService.getRecentRuns(RunType.WEATHER, 0);

            verify(jobRunRepository).findByRunTypeOrderByStartedAtDescIdDesc(
                    eq(RunType.WEATHER), eq(PageRequest.of(0, 1)));
        }
    }

    @Nested
    @DisplayName("getApiCallsForRun()")
    class GetApiCallsForRunTests {

        @Test
        @DisplayName("returns all calls ordered for a job run")
        void getApiCallsForRun_returnsAllCallsForJobRun() {
            when(apiCallLogRepository.findByJobRunIdOrderByCalledAtAsc(1L))
                    .thenReturn(List.of(
                            ApiCallLogEntity.builder()
                                    .jobRunId(1L)
                                    .service(ServiceName.OPEN_METEO_FORECAST)
                                    .build(),
                            ApiCallLogEntity.builder()
                                    .jobRunId(1L)
                                    .service(ServiceName.ANTHROPIC)
                                    .build()
                    ));

            List<ApiCallLogEntity> result = jobRunService.getApiCallsForRun(1L);

            assertThat(result).hasSize(2);
            assertThat(result.get(0).getService()).isEqualTo(ServiceName.OPEN_METEO_FORECAST);
            assertThat(result.get(1).getService()).isEqualTo(ServiceName.ANTHROPIC);
        }

        @Test
        @DisplayName("returns empty list when no calls exist for the job run")
        void getApiCallsForRun_noCallsExist_returnsEmptyList() {
            when(apiCallLogRepository.findByJobRunIdOrderByCalledAtAsc(99L))
                    .thenReturn(List.of());

            List<ApiCallLogEntity> result = jobRunService.getApiCallsForRun(99L);

            assertThat(result).isEmpty();
        }
    }

    @Nested
    @DisplayName("startBatchRun()")
    class StartBatchRunTests {

        @Test
        @DisplayName("creates job run with SCHEDULED_BATCH run type")
        void startBatchRun_setsScheduledBatchRunType() {
            when(exchangeRateService.getCurrentRate()).thenReturn(0.79);
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.startBatchRun(10, "msgbatch_test01");

            assertThat(captor.getValue().getRunType()).isEqualTo(RunType.SCHEDULED_BATCH);
        }

        @Test
        @DisplayName("sets locationsProcessed to the request count")
        void startBatchRun_setsLocationsProcessedToRequestCount() {
            when(exchangeRateService.getCurrentRate()).thenReturn(0.79);
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.startBatchRun(42, "msgbatch_test01");

            assertThat(captor.getValue().getLocationsProcessed()).isEqualTo(42);
        }

        @Test
        @DisplayName("embeds the Anthropic batch ID in the notes field")
        void startBatchRun_setsNotesWithBatchId() {
            when(exchangeRateService.getCurrentRate()).thenReturn(0.79);
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.startBatchRun(5, "msgbatch_abc123");

            assertThat(captor.getValue().getNotes()).isEqualTo("Anthropic batch: msgbatch_abc123");
        }

        @Test
        @DisplayName("leaves completedAt null so run appears in-progress")
        void startBatchRun_completedAtIsNull() {
            when(exchangeRateService.getCurrentRate()).thenReturn(0.79);
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.startBatchRun(3, "msgbatch_test01");

            assertThat(captor.getValue().getCompletedAt()).isNull();
        }

        @Test
        @DisplayName("initialises succeeded and failed counters to zero")
        void startBatchRun_initialCountersAreZero() {
            when(exchangeRateService.getCurrentRate()).thenReturn(0.79);
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.startBatchRun(7, "msgbatch_test01");

            assertThat(captor.getValue().getSucceeded()).isEqualTo(0);
            assertThat(captor.getValue().getFailed()).isEqualTo(0);
        }

        @Test
        @DisplayName("marks run as scheduler-triggered (not manual)")
        void startBatchRun_triggeredManuallyIsFalse() {
            when(exchangeRateService.getCurrentRate()).thenReturn(0.79);
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.startBatchRun(1, "msgbatch_test01");

            assertThat(captor.getValue().getTriggeredManually()).isFalse();
        }

        @Test
        @DisplayName("stores null exchange rate and still saves when rate fetch fails")
        void startBatchRun_exchangeRateFails_savesNullRate() {
            when(exchangeRateService.getCurrentRate()).thenThrow(new RuntimeException("timeout"));
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.startBatchRun(5, "msgbatch_test01");

            assertThat(captor.getValue().getExchangeRateGbpPerUsd()).isNull();
            assertThat(captor.getValue().getRunType()).isEqualTo(RunType.SCHEDULED_BATCH);
        }

        @Test
        @DisplayName("stamps app version on the entity")
        void startBatchRun_stampsAppVersion() {
            when(exchangeRateService.getCurrentRate()).thenReturn(0.79);
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.startBatchRun(3, "msgbatch_test01");

            assertThat(captor.getValue().getAppVersion()).isEqualTo("v2.8.19");
        }
    }

    @Nested
    @DisplayName("updateBatchRunProgress()")
    class UpdateBatchRunProgressTests {

        @Test
        @DisplayName("updates succeeded and failed counts when entity found")
        void updateBatchRunProgress_entityFound_updatesCountsAndSaves() {
            LocalDateTime startTime = LocalDateTime.now(ZoneOffset.UTC).minusSeconds(30);
            JobRunEntity jobRun = JobRunEntity.builder()
                    .id(10L)
                    .runType(RunType.SCHEDULED_BATCH)
                    .startedAt(startTime)
                    .succeeded(0)
                    .failed(0)
                    .build();
            when(jobRunRepository.findById(10L)).thenReturn(Optional.of(jobRun));
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.updateBatchRunProgress(10L, 7, 2);

            verify(jobRunRepository).save(captor.capture());
            JobRunEntity saved = captor.getValue();
            assertThat(saved.getSucceeded()).isEqualTo(7);
            assertThat(saved.getFailed()).isEqualTo(2);
        }

        @Test
        @DisplayName("does not set completedAt during a progress update")
        void updateBatchRunProgress_doesNotSetCompletedAt() {
            LocalDateTime startTime = LocalDateTime.now(ZoneOffset.UTC).minusSeconds(30);
            JobRunEntity jobRun = JobRunEntity.builder()
                    .id(11L)
                    .runType(RunType.SCHEDULED_BATCH)
                    .startedAt(startTime)
                    .build();
            when(jobRunRepository.findById(11L)).thenReturn(Optional.of(jobRun));
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.updateBatchRunProgress(11L, 3, 0);

            assertThat(captor.getValue().getCompletedAt()).isNull();
        }

        @Test
        @DisplayName("does not save when entity not found")
        void updateBatchRunProgress_entityNotFound_doesNotSave() {
            when(jobRunRepository.findById(999L)).thenReturn(Optional.empty());

            jobRunService.updateBatchRunProgress(999L, 5, 1);

            verify(jobRunRepository, never()).save(any(JobRunEntity.class));
        }
    }

    @Nested
    @DisplayName("completeBatchRun()")
    class CompleteBatchRunTests {

        @Test
        @DisplayName("sets completedAt to a time close to now")
        void completeBatchRun_setsCompletedAtCloseToNow() {
            LocalDateTime startTime = LocalDateTime.now(ZoneOffset.UTC).minusSeconds(5);
            JobRunEntity jobRun = JobRunEntity.builder()
                    .id(20L)
                    .runType(RunType.SCHEDULED_BATCH)
                    .startedAt(startTime)
                    .build();
            when(jobRunRepository.findById(20L)).thenReturn(Optional.of(jobRun));
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            LocalDateTime before = LocalDateTime.now(ZoneOffset.UTC).minusSeconds(1);

            jobRunService.completeBatchRun(20L, 10, 2);

            LocalDateTime completedAt = captor.getValue().getCompletedAt();
            assertThat(completedAt).isAfterOrEqualTo(before);
            assertThat(completedAt).isBeforeOrEqualTo(LocalDateTime.now(ZoneOffset.UTC).plusSeconds(1));
        }

        @Test
        @DisplayName("sets the final succeeded and failed counts")
        void completeBatchRun_setsFinalCounts() {
            LocalDateTime startTime = LocalDateTime.now(ZoneOffset.UTC).minusSeconds(5);
            JobRunEntity jobRun = JobRunEntity.builder()
                    .id(21L)
                    .runType(RunType.SCHEDULED_BATCH)
                    .startedAt(startTime)
                    .succeeded(3)
                    .failed(0)
                    .build();
            when(jobRunRepository.findById(21L)).thenReturn(Optional.of(jobRun));
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.completeBatchRun(21L, 18, 4);

            assertThat(captor.getValue().getSucceeded()).isEqualTo(18);
            assertThat(captor.getValue().getFailed()).isEqualTo(4);
        }

        @Test
        @DisplayName("sets a positive durationMs calculated from startedAt")
        void completeBatchRun_setPositiveDurationMs() {
            LocalDateTime startTime = LocalDateTime.now(ZoneOffset.UTC).minusSeconds(10);
            JobRunEntity jobRun = JobRunEntity.builder()
                    .id(22L)
                    .runType(RunType.SCHEDULED_BATCH)
                    .startedAt(startTime)
                    .build();
            when(jobRunRepository.findById(22L)).thenReturn(Optional.of(jobRun));
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.completeBatchRun(22L, 5, 0);

            assertThat(captor.getValue().getDurationMs()).isGreaterThan(0L);
        }

        @Test
        @DisplayName("4-param overload sets totalCostMicroDollars on the entity")
        void completeBatchRun_withCost_setsTotalCostMicroDollars() {
            LocalDateTime startTime = LocalDateTime.now(ZoneOffset.UTC).minusSeconds(5);
            JobRunEntity jobRun = JobRunEntity.builder()
                    .id(24L)
                    .runType(RunType.SCHEDULED_BATCH)
                    .startedAt(startTime)
                    .build();
            when(jobRunRepository.findById(24L)).thenReturn(Optional.of(jobRun));
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.completeBatchRun(24L, 10, 2, 123456L);

            JobRunEntity saved = captor.getValue();
            assertThat(saved.getTotalCostMicroDollars()).isEqualTo(123456L);
            assertThat(saved.getSucceeded()).isEqualTo(10);
            assertThat(saved.getFailed()).isEqualTo(2);
        }

        @Test
        @DisplayName("3-param overload defaults cost to zero")
        void completeBatchRun_3param_defaultsCostToZero() {
            LocalDateTime startTime = LocalDateTime.now(ZoneOffset.UTC).minusSeconds(5);
            JobRunEntity jobRun = JobRunEntity.builder()
                    .id(25L)
                    .runType(RunType.SCHEDULED_BATCH)
                    .startedAt(startTime)
                    .build();
            when(jobRunRepository.findById(25L)).thenReturn(Optional.of(jobRun));
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.completeBatchRun(25L, 5, 0);

            assertThat(captor.getValue().getTotalCostMicroDollars()).isEqualTo(0L);
        }

        @Test
        @DisplayName("does not query apiCallLogRepository (batch runs have no individual call logs)")
        void completeBatchRun_doesNotQueryApiCallLog() {
            LocalDateTime startTime = LocalDateTime.now(ZoneOffset.UTC).minusSeconds(5);
            JobRunEntity jobRun = JobRunEntity.builder()
                    .id(23L)
                    .runType(RunType.SCHEDULED_BATCH)
                    .startedAt(startTime)
                    .build();
            when(jobRunRepository.findById(23L)).thenReturn(Optional.of(jobRun));
            when(jobRunRepository.save(jobRun)).thenReturn(jobRun);

            jobRunService.completeBatchRun(23L, 5, 0);

            verifyNoInteractions(apiCallLogRepository);
        }

        @Test
        @DisplayName("does not save when entity not found")
        void completeBatchRun_entityNotFound_doesNotSave() {
            when(jobRunRepository.findById(999L)).thenReturn(Optional.empty());

            jobRunService.completeBatchRun(999L, 5, 0);

            verify(jobRunRepository, never()).save(any(JobRunEntity.class));
        }
    }

    @Nested
    @DisplayName("getRecentRunsAllTypes()")
    class GetRecentRunsAllTypesTests {

        @Test
        @DisplayName("asks the repository for a page of the limit and returns its rows")
        void getRecentRunsAllTypes_passesLimitAsPageRequest() {
            List<JobRunEntity> runs = List.of(
                    JobRunEntity.builder().id(3L).build(),
                    JobRunEntity.builder().id(2L).build()
            );
            when(jobRunRepository.findByStartedAtAfterOrderByStartedAtDescIdDesc(
                    any(LocalDateTime.class), eq(PageRequest.of(0, 2))))
                    .thenReturn(runs);

            List<JobRunEntity> result = jobRunService.getRecentRunsAllTypes(2);

            assertThat(result).extracting(JobRunEntity::getId).containsExactly(3L, 2L);
        }

        @Test
        @DisplayName("clamps limit to 1 when caller passes 0")
        void getRecentRunsAllTypes_limitZero_usesPageSizeOf1() {
            when(jobRunRepository.findByStartedAtAfterOrderByStartedAtDescIdDesc(
                    any(LocalDateTime.class), eq(PageRequest.of(0, 1))))
                    .thenReturn(List.of());

            jobRunService.getRecentRunsAllTypes(0);

            verify(jobRunRepository).findByStartedAtAfterOrderByStartedAtDescIdDesc(
                    any(LocalDateTime.class), eq(PageRequest.of(0, 1)));
        }

        @Test
        @DisplayName("queries with a since timestamp close to 7 days ago")
        void getRecentRunsAllTypes_queriesLast7Days() {
            when(jobRunRepository.findByStartedAtAfterOrderByStartedAtDescIdDesc(
                    any(LocalDateTime.class), eq(PageRequest.of(0, 10))))
                    .thenReturn(List.of());
            ArgumentCaptor<LocalDateTime> captor = ArgumentCaptor.forClass(LocalDateTime.class);

            jobRunService.getRecentRunsAllTypes(10);

            verify(jobRunRepository).findByStartedAtAfterOrderByStartedAtDescIdDesc(
                    captor.capture(), eq(PageRequest.of(0, 10)));
            LocalDateTime since = captor.getValue();
            LocalDateTime sevenDaysAgo = LocalDateTime.now(ZoneOffset.UTC).minusDays(7);
            assertThat(since).isAfterOrEqualTo(sevenDaysAgo.minusSeconds(5));
            assertThat(since).isBeforeOrEqualTo(sevenDaysAgo.plusSeconds(5));
        }
    }

    @Nested
    @DisplayName("logBatchResult()")
    class LogBatchResult {

        @Test
        @DisplayName("records all fields correctly for a successful batch result with token usage")
        void logBatchResult_success_withTokens_recordsAllFields() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            TokenUsage usage = new TokenUsage(500, 120, 300, 80);
            when(costCalculator.calculateCostMicroDollars(EvaluationModel.HAIKU, usage, true))
                    .thenReturn(2200L);

            jobRunService.logBatchResult(
                    42L, "msgbatch_abc", "loc1_2026-04-20_SUNRISE",
                    CallOutcome.ok(),
                    ModelUsage.batch(EvaluationModel.HAIKU, usage, null),
                    new TargetEvent(LocalDate.of(2026, 4, 20), TargetType.SUNRISE), null);

            ApiCallLogEntity logged = captor.getValue();
            assertThat(logged.getJobRunId()).isEqualTo(42L);
            assertThat(logged.getService()).isEqualTo(ServiceName.ANTHROPIC);
            assertThat(logged.getIsBatch()).isTrue();
            assertThat(logged.getSucceeded()).isTrue();
            assertThat(logged.getCustomId()).isEqualTo("loc1_2026-04-20_SUNRISE");
            assertThat(logged.getBatchId()).isEqualTo("msgbatch_abc");
            assertThat(logged.getErrorType()).isNull();
            assertThat(logged.getErrorMessage()).isNull();
            assertThat(logged.getEvaluationModel()).isEqualTo(EvaluationModel.HAIKU);
            assertThat(logged.getTargetDate()).isEqualTo(LocalDate.of(2026, 4, 20));
            assertThat(logged.getTargetType()).isEqualTo(TargetType.SUNRISE);
            assertThat(logged.getInputTokens()).isEqualTo(500L);
            assertThat(logged.getOutputTokens()).isEqualTo(120L);
            assertThat(logged.getCacheCreationInputTokens()).isEqualTo(300L);
            assertThat(logged.getCacheReadInputTokens()).isEqualTo(80L);
            assertThat(logged.getCostMicroDollars()).isEqualTo(2200L);
            assertThat(logged.getRequestMethod()).as("a batch row never records a request method").isNull();
            assertThat(logged.getRequestUrl()).isNull();
            assertThat(logged.getCacheDiagnostics()).isNull();
        }

        @Test
        @DisplayName("a batch row is priced at the batch rate whatever the usage's batch flag says")
        void logBatchResult_usageBatchFlagIsNotConsulted() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            TokenUsage usage = new TokenUsage(500, 120, 300, 80);
            when(costCalculator.calculateCostMicroDollars(EvaluationModel.HAIKU, usage, true))
                    .thenReturn(2200L);

            jobRunService.logBatchResult(
                    42L, "msgbatch_abc", "loc1_2026-04-20_SUNRISE", CallOutcome.ok(),
                    ModelUsage.live(EvaluationModel.HAIKU, usage), TargetEvent.NONE, null);

            verify(costCalculator).calculateCostMicroDollars(EvaluationModel.HAIKU, usage, true);
            assertThat(captor.getValue().getCostMicroDollars()).isEqualTo(2200L);
            assertThat(captor.getValue().getIsBatch()).isTrue();
        }

        @Test
        @DisplayName("an error type is stored as given, never truncated")
        void logBatchResult_errorTypeStoredUntruncated() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.logBatchResult(
                    1L, "b", "c", CallOutcome.failed("m", "E".repeat(150)), ModelUsage.NONE,
                    TargetEvent.NONE, null);

            assertThat(captor.getValue().getErrorType()).hasSize(150);
        }

        @Test
        @DisplayName("records error fields correctly for a failed batch result")
        void logBatchResult_failed_recordsErrorFields() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.logBatchResult(
                    10L, "msgbatch_err", "loc2_2026-04-21_SUNSET",
                    CallOutcome.failed("The server is overloaded", "overloaded_error"),
                    ModelUsage.batch(EvaluationModel.SONNET, null, null),
                    new TargetEvent(LocalDate.of(2026, 4, 21), TargetType.SUNSET), null);

            ApiCallLogEntity logged = captor.getValue();
            assertThat(logged.getSucceeded()).isFalse();
            assertThat(logged.getErrorType()).isEqualTo("overloaded_error");
            assertThat(logged.getErrorMessage()).isEqualTo("The server is overloaded");
            assertThat(logged.getCustomId()).isEqualTo("loc2_2026-04-21_SUNSET");
            assertThat(logged.getBatchId()).isEqualTo("msgbatch_err");
        }

        @Test
        @DisplayName("a null response body stores null response_body (happy path stays trivial)")
        void logBatchResult_noResponseBody_storesNull() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.logBatchResult(
                    42L, "msgbatch_ok", "fc-1-2026-04-20-SUNRISE",
                    CallOutcome.ok(),
                    ModelUsage.batch(EvaluationModel.HAIKU, new TokenUsage(1, 1, 0, 0), null),
                    new TargetEvent(LocalDate.of(2026, 4, 20), TargetType.SUNRISE), null);

            assertThat(captor.getValue().getResponseBody()).isNull();
        }

        @Test
        @DisplayName("regex_fallback case persists raw response_body + marker; succeeded stays true")
        void logBatchResult_regexFallback_persistsRawAndMarkerSucceededTrue() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            String raw = "{\"rating\":4,\"summary\":\"Clear horizon.\",'headline\"}";

            jobRunService.logBatchResult(
                    42L, "msgbatch_fb", "fc-42-2026-04-20-SUNRISE",
                    new CallOutcome(true, null, "regex_fallback"),
                    ModelUsage.batch(EvaluationModel.HAIKU, new TokenUsage(1, 1, 0, 0), null),
                    new TargetEvent(LocalDate.of(2026, 4, 20), TargetType.SUNRISE), raw);

            ApiCallLogEntity logged = captor.getValue();
            assertThat(logged.getSucceeded()).isTrue();
            assertThat(logged.getErrorType()).isEqualTo("regex_fallback");
            assertThat(logged.getResponseBody()).isEqualTo(raw);
        }

        @Test
        @DisplayName("response_body at the 16000 cap is stored whole; over the cap is truncated + marked")
        void logBatchResult_longResponseBody_truncatedAt16000() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            String atCap = "x".repeat(16000);
            jobRunService.logBatchResult(
                    1L, "b", "fc-1-2026-04-20-SUNRISE", new CallOutcome(true, null, "regex_fallback"),
                    ModelUsage.batch(EvaluationModel.HAIKU, null, null),
                    new TargetEvent(LocalDate.of(2026, 4, 20), TargetType.SUNRISE), atCap);
            assertThat(captor.getValue().getResponseBody()).isEqualTo(atCap);

            String overCap = "y".repeat(16001);
            jobRunService.logBatchResult(
                    1L, "b", "fc-1-2026-04-20-SUNRISE", new CallOutcome(true, null, "regex_fallback"),
                    ModelUsage.batch(EvaluationModel.HAIKU, null, null),
                    new TargetEvent(LocalDate.of(2026, 4, 20), TargetType.SUNRISE), overCap);
            String stored = captor.getValue().getResponseBody();
            assertThat(stored).startsWith("y".repeat(16000));
            assertThat(stored).contains("[truncated 16001 chars]");
        }

        @Test
        @DisplayName("sets all token fields to null and costMicroDollars to 0 when tokenUsage is null")
        void logBatchResult_nullTokenUsage_tokensNullAndCostZero() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.logBatchResult(
                    5L, "msgbatch_x", "loc3_2026-04-22_SUNRISE",
                    CallOutcome.failed(null),
                    ModelUsage.batch(EvaluationModel.OPUS, null, null),
                    new TargetEvent(LocalDate.of(2026, 4, 22), TargetType.SUNRISE), null);

            ApiCallLogEntity logged = captor.getValue();
            assertThat(logged.getInputTokens()).isNull();
            assertThat(logged.getOutputTokens()).isNull();
            assertThat(logged.getCacheCreationInputTokens()).isNull();
            assertThat(logged.getCacheReadInputTokens()).isNull();
            assertThat(logged.getCostMicroDollars()).isEqualTo(0L);
        }

        @Test
        @DisplayName("does not call costCalculator when tokenUsage is null")
        void logBatchResult_nullTokenUsage_doesNotCallCostCalculator() {
            when(apiCallLogRepository.save(any(ApiCallLogEntity.class))).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.logBatchResult(
                    5L, "msgbatch_y", "loc4",
                    CallOutcome.failed(null),
                    ModelUsage.batch(EvaluationModel.HAIKU, null, null),
                    TargetEvent.NONE, null);

            verifyNoInteractions(costCalculator);
        }

        @Test
        @DisplayName("truncates error message at 2000 characters")
        void logBatchResult_longErrorMessage_truncatedAt2000() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            String longError = "e".repeat(2500);

            jobRunService.logBatchResult(
                    1L, "msgbatch_trunc", "loc5",
                    CallOutcome.failed(longError, "server_error"),
                    ModelUsage.batch(null, null, null),
                    TargetEvent.NONE, null);

            assertThat(captor.getValue().getErrorMessage()).hasSize(2000);
        }

        @Test
        @DisplayName("error message exactly 2000 characters is not truncated")
        void logBatchResult_errorMessageExactly2000_isNotTruncated() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            String exactError = "x".repeat(2000);

            jobRunService.logBatchResult(
                    1L, "msgbatch_exact", "loc6",
                    CallOutcome.failed(exactError, "server_error"),
                    ModelUsage.batch(null, null, null),
                    TargetEvent.NONE, null);

            assertThat(captor.getValue().getErrorMessage()).isEqualTo(exactError);
        }

        @Test
        @DisplayName("falls back to SONNET model for cost calculation when model is null but tokenUsage present")
        void logBatchResult_nullModel_withTokens_fallsBackToSonnetForCost() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            TokenUsage usage = new TokenUsage(200, 50, 0, 0);
            when(costCalculator.calculateCostMicroDollars(EvaluationModel.SONNET, usage, true))
                    .thenReturn(1800L);

            jobRunService.logBatchResult(
                    7L, "msgbatch_null_model", "loc7",
                    CallOutcome.ok(),
                    ModelUsage.batch(null, usage, null),
                    new TargetEvent(LocalDate.of(2026, 4, 23), TargetType.SUNSET), null);

            verify(costCalculator).calculateCostMicroDollars(EvaluationModel.SONNET, usage, true);
            ApiCallLogEntity logged = captor.getValue();
            assertThat(logged.getCostMicroDollars()).isEqualTo(1800L);
            assertThat(logged.getEvaluationModel()).isNull();
        }

        @Test
        @DisplayName("calls costCalculator with isBatch=true when tokenUsage is present")
        void logBatchResult_withTokens_callsCostCalculatorWithBatchTrue() {
            when(apiCallLogRepository.save(any(ApiCallLogEntity.class))).thenAnswer(inv -> inv.getArgument(0));
            TokenUsage usage = new TokenUsage(100, 40, 50, 10);
            when(costCalculator.calculateCostMicroDollars(EvaluationModel.OPUS, usage, true))
                    .thenReturn(9900L);

            jobRunService.logBatchResult(
                    3L, "msgbatch_batch_flag", "loc8",
                    CallOutcome.ok(),
                    ModelUsage.batch(EvaluationModel.OPUS, usage, null),
                    TargetEvent.NONE, null);

            verify(costCalculator).calculateCostMicroDollars(EvaluationModel.OPUS, usage, true);
        }

        @Test
        @DisplayName("sets calledAt and completedAt to times close to now (UTC)")
        void logBatchResult_setsTimestampsCloseToNow() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
            LocalDateTime before = LocalDateTime.now(ZoneOffset.UTC).minusSeconds(1);

            jobRunService.logBatchResult(
                    1L, "msgbatch_time", "loc9",
                    CallOutcome.ok(),
                    ModelUsage.batch(EvaluationModel.HAIKU, null, null),
                    TargetEvent.NONE, null);

            ApiCallLogEntity logged = captor.getValue();
            assertThat(logged.getCalledAt()).isAfterOrEqualTo(before);
            assertThat(logged.getCalledAt()).isBeforeOrEqualTo(LocalDateTime.now(ZoneOffset.UTC).plusSeconds(1));
            assertThat(logged.getCompletedAt()).isAfterOrEqualTo(before);
            assertThat(logged.getCompletedAt()).isBeforeOrEqualTo(LocalDateTime.now(ZoneOffset.UTC).plusSeconds(1));
        }

        @Test
        @DisplayName("null targetDate and targetType are stored as null on the entity")
        void logBatchResult_nullTargetDateAndType_storedAsNull() {
            ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
            when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.logBatchResult(
                    1L, "msgbatch_null_target", "loc10",
                    CallOutcome.ok(),
                    ModelUsage.batch(EvaluationModel.HAIKU, null, null),
                    TargetEvent.NONE, null);

            ApiCallLogEntity logged = captor.getValue();
            assertThat(logged.getTargetDate()).isNull();
            assertThat(logged.getTargetType()).isNull();
        }
    }

    @Nested
    @DisplayName("getBatchForJobRun()")
    class GetBatchForJobRunTests {

        @Test
        @DisplayName("returns batch entity when found")
        void getBatchForJobRun_found_returnsBatch() {
            ForecastBatchEntity batch = new ForecastBatchEntity(
                    "msgbatch_test", ForecastBatchEntity.BatchType.FORECAST, 10,
                    java.time.Instant.now().plusSeconds(86400));
            batch.setJobRunId(42L);
            when(forecastBatchRepository.findByJobRunId(42L)).thenReturn(Optional.of(batch));

            Optional<ForecastBatchEntity> result = jobRunService.getBatchForJobRun(42L);

            assertThat(result).isPresent();
            assertThat(result.get().getAnthropicBatchId()).isEqualTo("msgbatch_test");
        }

        @Test
        @DisplayName("returns empty when no batch linked to job run")
        void getBatchForJobRun_notFound_returnsEmpty() {
            when(forecastBatchRepository.findByJobRunId(999L)).thenReturn(Optional.empty());

            Optional<ForecastBatchEntity> result = jobRunService.getBatchForJobRun(999L);

            assertThat(result).isEmpty();
        }
    }

    @Nested
    @DisplayName("logPrefetchCalls() and the anchor-run note overload")
    class LogPrefetchCallsTests {

        private final LocalDateTime calledAt = LocalDateTime.of(2026, 10, 31, 21, 5, 0);

        @SuppressWarnings("unchecked")
        private List<ApiCallLogEntity> savedRows() {
            ArgumentCaptor<List<ApiCallLogEntity>> captor = ArgumentCaptor.forClass(List.class);
            verify(apiCallLogRepository).saveAll(captor.capture());
            return captor.getValue();
        }

        @Test
        @DisplayName("writes one row per call, stamped with the call's own time, status and flags")
        void logPrefetchCalls_writesOneRowPerCall() {
            when(costCalculator.calculateFlatCostMicroDollars(ServiceName.OPEN_METEO_FORECAST)).thenReturn(0L);
            when(costCalculator.calculateFlatCostMicroDollars(ServiceName.OPEN_METEO_AIR_QUALITY)).thenReturn(0L);
            PrefetchCall ok = new PrefetchCall(ServiceName.OPEN_METEO_FORECAST,
                    "batch-prefetch forecast chunk 1/2", 20, 20, calledAt, 1500L, 200, true, null, 1);
            PrefetchCall refused = new PrefetchCall(ServiceName.OPEN_METEO_AIR_QUALITY,
                    "batch-prefetch air-quality chunk 2/2", 20, 0, calledAt.plusSeconds(4), 300L, 429, false,
                    "429 Too Many Requests", 1);

            jobRunService.logPrefetchCalls(77L, List.of(ok, refused));

            List<ApiCallLogEntity> rows = savedRows();
            assertThat(rows).hasSize(2);
            ApiCallLogEntity first = rows.get(0);
            assertThat(first.getJobRunId()).isEqualTo(77L);
            assertThat(first.getService()).isEqualTo(ServiceName.OPEN_METEO_FORECAST);
            assertThat(first.getCalledAt()).isEqualTo(calledAt);
            assertThat(first.getCompletedAt()).isEqualTo(calledAt.plus(1500L, ChronoUnit.MILLIS));
            assertThat(first.getDurationMs()).isEqualTo(1500L);
            assertThat(first.getRequestMethod()).isEqualTo("GET");
            assertThat(first.getRequestUrl()).isEqualTo("batch-prefetch forecast chunk 1/2");
            assertThat(first.getStatusCode()).isEqualTo(200);
            assertThat(first.getSucceeded()).isTrue();
            assertThat(first.getIsBatch()).isFalse();
            assertThat(first.getBatchId()).isNull();
            assertThat(first.getCustomId()).isNull();
            assertThat(first.getErrorMessage()).isNull();
            assertThat(first.getCostMicroDollars()).isZero();
            assertThat(first.getCreatedAt()).isNotNull();

            ApiCallLogEntity second = rows.get(1);
            assertThat(second.getService()).isEqualTo(ServiceName.OPEN_METEO_AIR_QUALITY);
            assertThat(second.getCalledAt()).isEqualTo(calledAt.plusSeconds(4));
            assertThat(second.getStatusCode()).isEqualTo(429);
            assertThat(second.getSucceeded()).isFalse();
            assertThat(second.getErrorMessage())
                    .isEqualTo("2/2: 20 coords, 0 returned, 1 attempt — 429 Too Many Requests");
        }

        @Test
        @DisplayName("takes the cost from the flat-rate calculator")
        void logPrefetchCalls_costFromCalculator() {
            when(costCalculator.calculateFlatCostMicroDollars(ServiceName.OPEN_METEO_FORECAST)).thenReturn(250L);
            PrefetchCall call = new PrefetchCall(ServiceName.OPEN_METEO_FORECAST,
                    "batch-prefetch cloud points (5)", 5, 5, calledAt, 90L, 200, true, null, 1);

            jobRunService.logPrefetchCalls(77L, List.of(call));

            assertThat(savedRows().get(0).getCostMicroDollars()).isEqualTo(250L);
        }

        @Test
        @DisplayName("truncates an error message over 500 characters, and words a multi-attempt failure")
        void logPrefetchCalls_longErrorTruncated() {
            when(costCalculator.calculateFlatCostMicroDollars(ServiceName.OPEN_METEO_FORECAST)).thenReturn(0L);
            PrefetchCall call = new PrefetchCall(ServiceName.OPEN_METEO_FORECAST,
                    "batch-prefetch forecast chunk 3/5", 20, 0, calledAt, 6000L, null, false,
                    "x".repeat(900), 3);

            jobRunService.logPrefetchCalls(77L, List.of(call));

            String error = savedRows().get(0).getErrorMessage();
            assertThat(error).hasSize(500);
            assertThat(error).startsWith("3/5: 20 coords, 0 returned, 3 attempts — xxx");
        }

        @Test
        @DisplayName("a call-level row without a chunk in its label has no chunk prefix")
        void logPrefetchCalls_callLevelLabelNoChunkPrefix() {
            when(costCalculator.calculateFlatCostMicroDollars(ServiceName.OPEN_METEO_FORECAST)).thenReturn(0L);
            PrefetchCall call = new PrefetchCall(ServiceName.OPEN_METEO_FORECAST,
                    "batch-prefetch forecast", 42, 0, calledAt, 2L, null, false,
                    "CircuitBreaker 'open-meteo-briefing' is OPEN", 1);

            jobRunService.logPrefetchCalls(77L, List.of(call));

            assertThat(savedRows().get(0).getErrorMessage()).isEqualTo(
                    "42 coords, 0 returned, 1 attempt — CircuitBreaker 'open-meteo-briefing' is OPEN");
        }

        @Test
        @DisplayName("null or empty calls write nothing")
        void logPrefetchCalls_nothingToWrite() {
            jobRunService.logPrefetchCalls(77L, List.of());
            jobRunService.logPrefetchCalls(77L, null);

            verifyNoInteractions(apiCallLogRepository);
        }

        @Test
        @DisplayName("startDispositionAnchorRun(count, notes) uses the caller's note on a completed zero-cost run")
        void startDispositionAnchorRun_withNotes_usesTheNote() {
            when(exchangeRateService.getCurrentRate()).thenReturn(0.79);
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> {
                JobRunEntity run = inv.getArgument(0);
                run.setId(555L);
                return run;
            });

            Long id = jobRunService.startDispositionAnchorRun(3, "Weather pre-fetch aborted — 0/3");

            assertThat(id).isEqualTo(555L);
            JobRunEntity saved = captor.getValue();
            assertThat(saved.getNotes()).isEqualTo("Weather pre-fetch aborted — 0/3");
            assertThat(saved.getRunType()).isEqualTo(RunType.SCHEDULED_BATCH);
            assertThat(saved.getLocationsProcessed()).isEqualTo(3);
            assertThat(saved.getCompletedAt()).isNotNull();
            assertThat(saved.getTotalCostMicroDollars()).isZero();
        }

        @Test
        @DisplayName("startDispositionAnchorRun(count) keeps its original all-cached note")
        void startDispositionAnchorRun_oneArg_keepsOriginalNote() {
            when(exchangeRateService.getCurrentRate()).thenReturn(0.79);
            ArgumentCaptor<JobRunEntity> captor = ArgumentCaptor.forClass(JobRunEntity.class);
            when(jobRunRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));

            jobRunService.startDispositionAnchorRun(2);

            assertThat(captor.getValue().getNotes())
                    .isEqualTo("Disposition-only cycle — no batch submitted (all candidates cached/skipped)");
        }
    }

    @ParameterizedTest(name = "a body of {0} characters is stored as {1}")
    @CsvSource({"16000, 16000", "16001, 16024"})
    @DisplayName("logAnthropicApiCall cuts a kept reply at 16,000 characters and says how long it was")
    void logAnthropicApiCall_longBody_isCut(int length, int stored) {
        ArgumentCaptor<ApiCallLogEntity> captor = ArgumentCaptor.forClass(ApiCallLogEntity.class);
        when(apiCallLogRepository.save(captor.capture())).thenAnswer(inv -> inv.getArgument(0));
        when(costCalculator.calculateCostMicroDollars(EvaluationModel.SONNET, TokenUsage.EMPTY, false))
                .thenReturn(0L);

        jobRunService.logAnthropicApiCall(1L, 250L, 200, "x".repeat(length), CallOutcome.ok(),
                ModelUsage.live(EvaluationModel.SONNET, TokenUsage.EMPTY), TargetEvent.NONE);

        assertThat(captor.getValue().getResponseBody()).hasSize(stored).startsWith("x".repeat(16000));
    }
}
