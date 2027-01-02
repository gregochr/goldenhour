package com.gregochr.goldenhour.service.evaluation;

import com.anthropic.errors.AnthropicIoException;
import com.anthropic.errors.AnthropicServiceException;
import com.anthropic.models.messages.MessageCreateParams;
import com.gregochr.goldenhour.config.AppBuild;
import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.ModelUsage;
import com.gregochr.goldenhour.model.SpaceWeatherData;
import com.gregochr.goldenhour.model.TargetEvent;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.repository.ForecastEvaluationRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.BriefingEvaluationService;
import com.gregochr.goldenhour.service.ForecastDataAugmentor;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.aurora.AuroraStateCache;
import com.gregochr.goldenhour.service.aurora.ClaudeAuroraInterpreter;
import com.gregochr.goldenhour.service.aurora.TriggerType;
import com.gregochr.goldenhour.service.aurora.WeatherTriageService;
import com.gregochr.goldenhour.service.batch.BatchSubmissionService;
import com.gregochr.goldenhour.service.batch.BatchTriggerSource;
import com.gregochr.goldenhour.service.evaluation.visitor.RatingCombiner;
import io.github.resilience4j.circuitbreaker.CallNotPermittedException;
import io.github.resilience4j.circuitbreaker.CircuitBreaker;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * What a synchronous Claude call writes to {@code api_call_log}, end to end through the real
 * {@link EvaluationServiceImpl} and the real {@link ForecastResultHandler} /
 * {@link AuroraResultHandler}: only the Claude client, the {@link JobRunService} that persists the row
 * and the collaborators the failure path never touches are mocked, so the status and error type asserted
 * here are the ones that reach the row, not ones a unit stubbed in.
 *
 * <p>A failure used to be written with a hard-coded status 500 and no error type, whatever happened.
 * Now the status is the HTTP status Anthropic answered with, or {@code null} when the failure had none
 * (a connection failure, an unreadable reply, a refusal, a breaker refusing the call), and the error type
 * is {@code EvaluationFailure}'s vocabulary.
 */
@ExtendWith(MockitoExtension.class)
class SyncFailureApiCallLogTest {

    private static final long JOB_RUN_ID = 99L;
    private static final LocalDate DATE = LocalDate.of(2026, 4, 16);
    private static final Clock CLOCK = Clock.fixed(Instant.parse("2026-04-16T09:00:00Z"), ZoneOffset.UTC);
    private static final SpaceWeatherData SPACE_WEATHER = new SpaceWeatherData(
            List.of(), List.of(), null, List.of(), List.of());

    @Mock
    private BatchSubmissionService batchSubmissionService;
    @Mock
    private BatchRequestFactory batchRequestFactory;
    @Mock
    private AnthropicApiClient anthropicApiClient;
    @Mock
    private ClaudeAuroraInterpreter claudeAuroraInterpreter;
    @Mock
    private JobRunService jobRunService;
    @Mock
    private BriefingEvaluationService briefingEvaluationService;
    @Mock
    private ObjectMapper objectMapper;
    @Mock
    private RatingCombiner ratingCombiner;
    @Mock
    private ForecastDataAugmentor forecastDataAugmentor;
    @Mock
    private ForecastScoreWriter forecastScoreWriter;
    @Mock
    private SunsetEvaluationParser parser;
    @Mock
    private ForecastEvaluationRepository forecastEvaluationRepository;
    @Mock
    private SupersedingDispositionService supersedingDispositionService;
    @Mock
    private AuroraStateCache auroraStateCache;
    @Mock
    private WeatherTriageService weatherTriageService;
    @Mock
    private LocationRepository locationRepository;

    private EvaluationServiceImpl service;
    private final ArgumentCaptor<Long> duration = ArgumentCaptor.forClass(Long.class);

    @BeforeEach
    void setUp() {
        ForecastResultHandler forecastHandler = new ForecastResultHandler(
                briefingEvaluationService, jobRunService, objectMapper, ratingCombiner,
                forecastDataAugmentor, forecastScoreWriter, parser, forecastEvaluationRepository,
                supersedingDispositionService, java.time.Clock.systemUTC(),
                new AppBuild("v2.28.0"), mock(WeakScoresCap.class));
        AuroraResultHandler auroraHandler = new AuroraResultHandler(
                claudeAuroraInterpreter, auroraStateCache, weatherTriageService, locationRepository,
                new AuroraProperties(), jobRunService,
                mock(com.gregochr.goldenhour.service.aurora.AuroraNightWindows.class), java.time.Clock.systemUTC());
        service = new EvaluationServiceImpl(batchSubmissionService, batchRequestFactory,
                anthropicApiClient, claudeAuroraInterpreter, jobRunService,
                List.of(forecastHandler, auroraHandler), mock(ForecastPromptStore.class));
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    /**
     * Matches the request the engine sends. It cannot be named exactly: {@code evaluateNow} builds the
     * {@link MessageCreateParams} itself from the prompt builder, the model and the task's weather, so the
     * test has no instance to pass. What this test asserts is how a failure of that call is LOGGED, and the
     * request's content is asserted where it is built ({@code EvaluationServiceImplTest}); the matcher still
     * pins the argument's type. It is only ever used in stubbing, never in a {@code verify}.
     */
    private static MessageCreateParams anyRequest() {
        return any(MessageCreateParams.class);
    }

    private static AnthropicServiceException serviceError(int status, String message) {
        AnthropicServiceException svc = mock(AnthropicServiceException.class);
        when(svc.statusCode()).thenReturn(status);
        when(svc.getMessage()).thenReturn(message);
        return svc;
    }

    private EvaluationTask.Forecast forecastTask() {
        LocationEntity loc = new LocationEntity();
        loc.setId(42L);
        loc.setName("Castlerigg");
        RegionEntity region = new RegionEntity();
        region.setName("Lake District");
        loc.setRegion(region);
        return new EvaluationTask.Forecast(
                loc, DATE, TargetType.SUNRISE, EvaluationModel.HAIKU, TestAtmosphericData.defaults());
    }

    private EvaluationTask.Aurora auroraTask() {
        LocationEntity loc = new LocationEntity();
        loc.setId(1L);
        loc.setName("X");
        return new EvaluationTask.Aurora(AlertLevel.MODERATE, DATE, EvaluationModel.HAIKU,
                List.of(loc), Map.of(loc, 30), SPACE_WEATHER, TriggerType.REALTIME, null);
    }

    /** Binds the prompt-builder stub to exactly this task's data, so wrong forwarding fails the test. */
    private void stubUserMessage(EvaluationTask.Aurora task) {
        when(claudeAuroraInterpreter.buildUserMessage(
                eq(task.alertLevel()), eq(task.viableLocations()), eq(task.cloudByLocation()),
                eq(task.spaceWeather()), eq(task.triggerType()), isNull()))
                .thenReturn("user-message");
    }

    private JobRunEntity stubJobRun(RunType runType) {
        JobRunEntity jobRun = new JobRunEntity();
        jobRun.setId(JOB_RUN_ID);
        when(jobRunService.startRun(eq(runType), eq(false), eq(EvaluationModel.HAIKU))).thenReturn(jobRun);
        return jobRun;
    }

    // ── aurora path (the one synchronous path left) ──────────────────────────

    @Test
    @DisplayName("aurora: a 401 is logged with status 401 and error type anthropic_401 as well")
    void aurora_rejectedKey_logsItsStatusAndType() {
        stubJobRun(RunType.AURORA_EVALUATION);
        EvaluationTask.Aurora task = auroraTask();
        stubUserMessage(task);
        AnthropicServiceException rejected = serviceError(401, "invalid x-api-key");
        when(anthropicApiClient.createMessage(anyRequest())).thenThrow(rejected);

        EvaluationResult result = service.evaluateNow(task, BatchTriggerSource.SCHEDULED);

        assertThat(result).isInstanceOf(EvaluationResult.Errored.class);
        verify(jobRunService).logAnthropicApiCall(
                eq(JOB_RUN_ID), duration.capture(), eq(401),
                eq("invalid x-api-key"),
                eq(new CallOutcome(false, "invalid x-api-key", "anthropic_401")),
                eq(ModelUsage.live(EvaluationModel.HAIKU, TokenUsage.EMPTY)),
                eq(TargetEvent.NONE));
    }

    @Test
    @DisplayName("aurora: a connection failure is logged with a null status and the I/O exception name")
    void aurora_connectionFailure_logsNullStatus() {
        stubJobRun(RunType.AURORA_EVALUATION);
        EvaluationTask.Aurora task = auroraTask();
        stubUserMessage(task);
        when(anthropicApiClient.createMessage(anyRequest())).thenThrow(new AnthropicIoException("timed out"));

        service.evaluateNow(task, BatchTriggerSource.SCHEDULED);

        verify(jobRunService).logAnthropicApiCall(
                eq(JOB_RUN_ID), duration.capture(), eq(null),
                eq("timed out"),
                eq(new CallOutcome(false, "timed out", "AnthropicIoException")),
                eq(ModelUsage.live(EvaluationModel.HAIKU, TokenUsage.EMPTY)),
                eq(TargetEvent.NONE));
    }

    @Test
    @DisplayName("aurora: a call the circuit breaker refused is logged with a null status and circuit_open")
    void aurora_openBreaker_logsNullStatus() {
        stubJobRun(RunType.AURORA_EVALUATION);
        EvaluationTask.Aurora task = auroraTask();
        stubUserMessage(task);
        CircuitBreaker breaker = CircuitBreaker.ofDefaults("anthropic");
        breaker.transitionToOpenState();
        CallNotPermittedException refused = CallNotPermittedException.createCallNotPermittedException(breaker);
        when(anthropicApiClient.createMessage(anyRequest())).thenThrow(refused);

        service.evaluateNow(task, BatchTriggerSource.SCHEDULED);

        verify(jobRunService).logAnthropicApiCall(
                eq(JOB_RUN_ID), duration.capture(), eq(null),
                eq(refused.getMessage()),
                eq(new CallOutcome(false, refused.getMessage(), "circuit_open")),
                eq(ModelUsage.live(EvaluationModel.HAIKU, TokenUsage.EMPTY)),
                eq(TargetEvent.NONE));
    }
}
