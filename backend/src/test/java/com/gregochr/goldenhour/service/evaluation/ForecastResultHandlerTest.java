package com.gregochr.goldenhour.service.evaluation;

import com.gregochr.goldenhour.config.AppBuild;
import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.entity.BluebellExposure;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastType;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.LunarTideType;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TideState;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.BluebellEvaluation;
import com.gregochr.goldenhour.model.CacheDiagnostics;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.ModelUsage;
import com.gregochr.goldenhour.model.TargetEvent;
import com.gregochr.goldenhour.model.WoodlandEvaluation;
import com.gregochr.goldenhour.model.BriefingEvaluationResult;
import com.gregochr.goldenhour.model.SunsetEvaluation;
import com.gregochr.goldenhour.model.TideContext;
import com.gregochr.goldenhour.model.TideSnapshot;
import com.gregochr.goldenhour.model.CacheDiagnosticsFixtures;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.entity.BatchState;
import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.InversionDetails;
import com.gregochr.goldenhour.repository.ForecastEvaluationRepository;
import com.gregochr.goldenhour.repository.SlotAtmosphereRepository;
import com.gregochr.goldenhour.service.BriefingEvaluationService;
import com.gregochr.goldenhour.service.ForecastDataAugmentor;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.batch.BatchTriggerSource;
import com.gregochr.goldenhour.service.evaluation.ForecastResultHandler.BatchSuccess;
import com.gregochr.goldenhour.service.evaluation.ForecastResultHandler.ForecastIdentity;
import com.gregochr.goldenhour.service.evaluation.visitor.BluebellVisitor;
import com.gregochr.goldenhour.service.evaluation.visitor.ComponentScore;
import com.gregochr.goldenhour.service.evaluation.visitor.RatingCombiner;
import com.gregochr.goldenhour.service.evaluation.visitor.WoodlandVisitor;
import com.gregochr.goldenhour.service.evaluation.visitor.SkyVisitor;
import com.gregochr.goldenhour.service.evaluation.visitor.TideVisitor;
import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import org.slf4j.LoggerFactory;
import tools.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link ForecastResultHandler} covering both batch and sync transports.
 *
 * <p>Each test stubs only the strategy method actually exercised; we use a real
 * {@link ClaudeEvaluationStrategy} (sourced from the strategy bean map at construction)
 * and stub it for parsing rather than mocking it — this exercises the handler's
 * delegation contract.
 */
@ExtendWith(MockitoExtension.class)
class ForecastResultHandlerTest {

    private static final String BUILD = "v2.28.0";
    private static final Instant NOW = Instant.parse("2026-04-16T09:30:00Z");
    private static final Clock CLOCK = Clock.fixed(NOW, java.time.ZoneOffset.UTC);
    private static final LocalDate DATE = LocalDate.of(2026, 4, 16);
    private static final TargetType SUNRISE = TargetType.SUNRISE;
    private static final AtmosphericData ATMOSPHERIC = TestAtmosphericData.defaults();

    @Mock
    private BriefingEvaluationService briefingEvaluationService;
    @Mock
    private SunsetEvaluationParser parser;
    @Mock
    private JobRunService jobRunService;
    @Mock
    private ObjectMapper objectMapper;
    @Mock
    private ForecastDataAugmentor forecastDataAugmentor;
    @Mock
    private ForecastScoreWriter forecastScoreWriter;
    @Mock
    private ForecastEvaluationRepository forecastEvaluationRepository;
    @Mock
    private SupersedingDispositionService supersedingDispositionService;
    @Mock
    private SlotAtmosphereRepository slotAtmosphereRepository;

    private final WeakScoresCapProperties weakScoresCapProperties = new WeakScoresCapProperties();

    private ForecastResultHandler handler;

    @BeforeEach
    void setUp() {
        handler = new ForecastResultHandler(
                briefingEvaluationService,
                jobRunService, objectMapper,
                new RatingCombiner(List.of(
                        new SkyVisitor(), new TideVisitor(), new BluebellVisitor(),
                        new WoodlandVisitor())),
                forecastDataAugmentor, forecastScoreWriter, parser,
                forecastEvaluationRepository, supersedingDispositionService, CLOCK,
                new AppBuild(BUILD),
                new WeakScoresCap(weakScoresCapProperties, slotAtmosphereRepository));
    }

    @Test
    void taskTypeReturnsForecastClass() {
        assertThat(handler.taskType()).isEqualTo(EvaluationTask.Forecast.class);
    }

    // ── Batch path ───────────────────────────────────────────────────────────

    @Test
    @DisplayName("parseBatchResponse: success → BatchSuccess + api_call_log row")
    void parseBatchResponse_success_returnsBatchSuccessAndLogs() {
        LocationEntity location = locationWithRegion(42L, "Castlerigg", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-42-2026-04-16-SUNRISE",
                "{\"rating\":4,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000),
                EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 70, 65, "X"), false));

        ResultContext context = ResultContext.forBatch(
                99L, "msgbatch_x", BatchTriggerSource.SCHEDULED);
        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome, context);

        assertThat(result).isPresent();
        assertThat(result.get().cacheKey()).isEqualTo("Lake District|2026-04-16|SUNRISE");
        assertThat(result.get().result().locationName()).isEqualTo("Castlerigg");
        assertThat(result.get().result().rating()).isEqualTo(4);

        // The raw response is persisted on the clean-success path too: a batch-scored slot must
        // leave a record of what Claude returned, or a bad score cannot be diagnosed afterwards.
        verify(jobRunService).logBatchResult(
                eq(99L), eq("msgbatch_x"), eq("fc-42-2026-04-16-SUNRISE"),
                eq(CallOutcome.ok()),
                batchUsage(EvaluationModel.HAIKU, CacheDiagnostics.EMPTY),
                eq(new TargetEvent(DATE, SUNRISE)), eq(outcome.rawText()));
        // evalRowId is null on this identity — R5's row-scoring seam must never be touched.
        verify(forecastEvaluationRepository, never()).findById(any());
        verify(forecastEvaluationRepository, never()).save(any());
    }

    @Test
    @DisplayName("parseBatchResponse: the outcome's cache diagnostics reach the api_call_log row")
    void parseBatchResponse_logsTheOutcomesCacheDiagnostics() {
        LocationEntity location = locationWithRegion(42L, "Castlerigg", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-42-2026-04-16-SUNRISE",
                "{\"rating\":4,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000),
                EvaluationModel.HAIKU, CacheDiagnosticsFixtures.MESSAGES_CHANGED_READ);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 70, 65, "X"), false));

        handler.parseBatchResponse(location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        verify(jobRunService).logBatchResult(
                eq(99L), eq("msgbatch_x"), eq("fc-42-2026-04-16-SUNRISE"),
                eq(CallOutcome.ok()),
                batchUsage(EvaluationModel.HAIKU, CacheDiagnosticsFixtures.MESSAGES_CHANGED_READ),
                eq(new TargetEvent(DATE, SUNRISE)), eq(outcome.rawText()));
    }

    // ── R5: scoring a PENDING row in place ─────────────────────────────────────

    @Test
    @DisplayName("R5: a batch success with a non-null evalRowId scores the pending row in place, "
            + "agreeing with the cached_evaluation write")
    void parseBatchResponse_withEvalRowId_scoresRowInPlaceMatchingCacheWrite() {
        LocationEntity location = locationWithRegion(42L, "Castlerigg", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, 777L);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-42-2026-04-16-SUNRISE-r777",
                "{\"rating\":4,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"X\","
                        + "\"headline\":\"Fire over the fells\"}",
                new TokenUsage(500, 200, 0, 1000),
                EvaluationModel.HAIKU);
        // Inversion fields are not carried by BriefingEvaluationResult at all —
        // scoreEvaluationRow must source them from this parsed SunsetEvaluation directly,
        // the same as the sync path's ForecastService.buildEntity does.
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 70, 65, "X",
                                6, "MODERATE", "Fire over the fells", null),
                        false));

        LocalDateTime submittedAt = LocalDateTime.of(2026, 4, 16, 3, 0);
        ForecastEvaluationEntity pendingRow = ForecastEvaluationEntity.builder()
                .id(777L)
                .forecastRunAt(submittedAt)
                .batchState(BatchState.PENDING)
                // Mimics PENDING-insert-time state for an inversion-eligible location: the
                // embeddable already exists (InversionDetails.from gated on the real
                // AtmosphericData at insert time), with placeholder null score/potential.
                .inversion(InversionDetails.builder().score(null).potential(null).build())
                .build();
        when(forecastEvaluationRepository.findById(777L)).thenReturn(Optional.of(pendingRow));

        ResultContext context = ResultContext.forBatch(
                99L, "msgbatch_x", BatchTriggerSource.SCHEDULED);
        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome, context);

        assertThat(result).isPresent();
        BriefingEvaluationResult cacheWrite = result.get().result();

        ArgumentCaptor<ForecastEvaluationEntity> savedCaptor =
                ArgumentCaptor.forClass(ForecastEvaluationEntity.class);
        verify(forecastEvaluationRepository).save(savedCaptor.capture());
        ForecastEvaluationEntity saved = savedCaptor.getValue();

        // The row and cached_evaluation must never disagree about one slot.
        assertThat(saved.getRating()).isEqualTo(cacheWrite.rating());
        // Inland: the sky component is the only component, so sky_rating equals the rating.
        assertThat(saved.getRating()).isEqualTo(4);
        assertThat(saved.getSkyRating()).isEqualTo(4);
        assertThat(saved.getFierySkyPotential()).isEqualTo(cacheWrite.fierySkyPotential());
        assertThat(saved.getGoldenHourPotential()).isEqualTo(cacheWrite.goldenHourPotential());
        assertThat(saved.getSummary()).isEqualTo(cacheWrite.summary());
        assertThat(saved.getHeadline()).isEqualTo(cacheWrite.headline());
        assertThat(saved.getEvaluationModel()).isEqualTo(EvaluationModel.HAIKU);
        assertThat(saved.getBatchState()).isEqualTo(BatchState.SCORED);
        // forecast_run_at means "when the weather was sampled" — R5 must never bump it.
        assertThat(saved.getForecastRunAt()).isEqualTo(submittedAt);
        // V178: the AVAILABILITY instant is the clock reading at scoring, not the submission instant.
        assertThat(saved.getScoredAt()).isEqualTo(NOW);
        // V182: stamped with the same instant, from the same guard, by the build that scored it.
        assertThat(saved.getAppBuild()).isEqualTo(BUILD);
        // The basic tier is no longer requested or written (basic-tier-removal-plan.md): a scored
        // row leaves the legacy basic_* columns null.
        assertThat(saved.getBasicFierySkyPotential()).isNull();
        assertThat(saved.getBasicGoldenHourPotential()).isNull();
        assertThat(saved.getBasicSummary()).isNull();
        // Inversion fields, absent from BriefingEvaluationResult, must still land.
        assertThat(saved.getInversion()).isNotNull();
        assertThat(saved.getInversion().getScore()).isEqualTo(6);
        assertThat(saved.getInversion().getPotential()).isEqualTo("MODERATE");
    }

    private ForecastEvaluationEntity scoreWithMist(boolean mistProne, String claudeBand) {
        LocationEntity location = locationWithRegion(42L, "Brathay", "Lake District");
        location.setMistProne(mistProne);
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, 790L);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-42-2026-04-16-SUNRISE-r790",
                "{\"rating\":4,\"fiery_sky\":20,\"golden_hour\":65,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 20, 65, "X", null, null, null,
                                claudeBand),
                        false));
        ForecastEvaluationEntity pendingRow = ForecastEvaluationEntity.builder()
                .id(790L)
                .forecastRunAt(LocalDateTime.of(2026, 4, 16, 3, 0))
                .batchState(BatchState.PENDING)
                .build();
        when(forecastEvaluationRepository.findById(790L)).thenReturn(Optional.of(pendingRow));

        handler.parseBatchResponse(location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        ArgumentCaptor<ForecastEvaluationEntity> savedCaptor =
                ArgumentCaptor.forClass(ForecastEvaluationEntity.class);
        verify(forecastEvaluationRepository).save(savedCaptor.capture());
        return savedCaptor.getValue();
    }

    @Test
    @DisplayName("V186: a batch result for a mist_prone site lands Claude's mist_potential on the scored row")
    void parseBatchResponse_withEvalRowId_mistProne_keepsMistPotential() {
        assertThat(scoreWithMist(true, "LIKELY").getMistPotential()).isEqualTo("LIKELY");
    }

    @Test
    @DisplayName("V186: a stray mist_potential for an unflagged site is not stored")
    void parseBatchResponse_withEvalRowId_unflagged_dropsStrayMistPotential() {
        assertThat(scoreWithMist(false, "LIKELY").getMistPotential()).isNull();
    }

    @Test
    @DisplayName("V178: a row already stamped keeps its first availability instant when its result is "
            + "processed a second time")
    void parseBatchResponse_withEvalRowId_alreadyStamped_keepsFirstInstant() {
        LocationEntity location = locationWithRegion(46L, "Ullswater", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(46L, DATE, SUNRISE, 781L);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-46-2026-04-16-SUNRISE-r781",
                "{\"rating\":4,\"fiery_sky\":50,\"golden_hour\":45,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 50, 45, "X"), false));
        Instant first = Instant.parse("2026-04-16T04:00:00Z");
        ForecastEvaluationEntity scoredRow = ForecastEvaluationEntity.builder()
                .id(781L)
                .forecastRunAt(LocalDateTime.of(2026, 4, 16, 3, 0))
                .batchState(BatchState.SCORED)
                .scoredAt(first)
                .appBuild("v2.27.0")
                .build();
        when(forecastEvaluationRepository.findById(781L)).thenReturn(Optional.of(scoredRow));

        handler.parseBatchResponse(location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        ArgumentCaptor<ForecastEvaluationEntity> savedCaptor =
                ArgumentCaptor.forClass(ForecastEvaluationEntity.class);
        verify(forecastEvaluationRepository).save(savedCaptor.capture());
        assertThat(savedCaptor.getValue().getScoredAt()).isEqualTo(first).isNotEqualTo(NOW);
        assertThat(savedCaptor.getValue().getAppBuild())
                .as("a re-processed result keeps the build that first scored the row")
                .isEqualTo("v2.27.0");
    }

    @Test
    @DisplayName("R5: an inversion-ineligible row's null embeddable stays null — never fabricated "
            + "from Claude's inversion fields alone")
    void parseBatchResponse_withEvalRowId_inversionIneligible_embeddableStaysNull() {
        LocationEntity location = locationWithRegion(44L, "Grasmere", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(44L, DATE, SUNRISE, 779L);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-44-2026-04-16-SUNRISE-r779",
                "{\"rating\":3,\"fiery_sky\":50,\"golden_hour\":45,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        // Claude's response happens to carry inversion fields (a malformed/unexpected reply, or a
        // location misclassified upstream), but the PENDING row's own eligibility — fixed at
        // insert time from the real AtmosphericData, which this test never gave an inversion
        // score — says otherwise: the embeddable is null. It must stay null.
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(3, 50, 45, "X",
                                4, "MODERATE", null, null),
                        false));

        ForecastEvaluationEntity pendingRow = ForecastEvaluationEntity.builder()
                .id(779L)
                .forecastRunAt(LocalDateTime.of(2026, 4, 16, 3, 0))
                .batchState(BatchState.PENDING)
                .inversion(null)
                .build();
        when(forecastEvaluationRepository.findById(779L)).thenReturn(Optional.of(pendingRow));

        handler.parseBatchResponse(location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        ArgumentCaptor<ForecastEvaluationEntity> savedCaptor =
                ArgumentCaptor.forClass(ForecastEvaluationEntity.class);
        verify(forecastEvaluationRepository).save(savedCaptor.capture());
        assertThat(savedCaptor.getValue().getInversion()).isNull();
    }

    @Test
    @DisplayName("R5: the sky-not-forecast 1★ substitution lands in the row too, not just the cache")
    void parseBatchResponse_withEvalRowId_skyNotForecastSubstitutionLandsInRowToo() {
        LocationEntity location = locationWithRegion(53L, "Keswick", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(53L, DATE, SUNRISE, 888L);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-53-2026-04-16-SUNRISE-r888",
                "{\"fiery_sky\":40,\"golden_hour\":45,\"summary\":\"ignored\"}",
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(null, 40, 45, "Claude prose to be overridden"), false));

        ForecastEvaluationEntity pendingRow = ForecastEvaluationEntity.builder()
                .id(888L)
                .forecastRunAt(LocalDateTime.of(2026, 4, 16, 3, 0))
                .batchState(BatchState.PENDING)
                .build();
        when(forecastEvaluationRepository.findById(888L)).thenReturn(Optional.of(pendingRow));

        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
        ArgumentCaptor<ForecastEvaluationEntity> savedCaptor =
                ArgumentCaptor.forClass(ForecastEvaluationEntity.class);
        verify(forecastEvaluationRepository).save(savedCaptor.capture());
        ForecastEvaluationEntity saved = savedCaptor.getValue();

        assertThat(saved.getRating()).isEqualTo(1);
        // Sky not forecast: there is no genuine sky component, so sky_rating stays null.
        assertThat(saved.getSkyRating()).isNull();
        assertThat(saved.getSummary()).isEqualTo(ForecastResultHandler.SKY_NOT_FORECAST_SUMMARY);
        assertThat(saved.getHeadline()).isNull();
        assertThat(saved.getBatchState()).isEqualTo(BatchState.SCORED);
        assertThat(saved.getScoredAt()).as("the substituted 1★ is something to say").isEqualTo(NOW);
    }

    @Test
    @DisplayName("V178: a PENDING row is unstamped until scored, and a rejected rating leaves it "
            + "unstamped — it has nothing to say")
    void parseBatchResponse_withEvalRowId_rejectedRating_leavesScoredAtNull() {
        LocationEntity location = locationWithRegion(45L, "Buttermere", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(45L, DATE, SUNRISE, 780L);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-45-2026-04-16-SUNRISE-r780",
                "{\"rating\":9,\"fiery_sky\":50,\"golden_hour\":45,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(9, 50, 45, "X"), false));
        ForecastEvaluationEntity pendingRow = ForecastEvaluationEntity.builder()
                .id(780L)
                .forecastRunAt(LocalDateTime.of(2026, 4, 16, 3, 0))
                .batchState(BatchState.PENDING)
                .build();
        assertThat(pendingRow.getScoredAt()).as("a PENDING row is never stamped").isNull();
        when(forecastEvaluationRepository.findById(780L)).thenReturn(Optional.of(pendingRow));

        handler.parseBatchResponse(location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        ArgumentCaptor<ForecastEvaluationEntity> savedCaptor =
                ArgumentCaptor.forClass(ForecastEvaluationEntity.class);
        verify(forecastEvaluationRepository).save(savedCaptor.capture());
        assertThat(savedCaptor.getValue().getRating()).isNull();
        assertThat(savedCaptor.getValue().getScoredAt()).isNull();
        assertThat(savedCaptor.getValue().getAppBuild()).as("nothing to say, so no build").isNull();
    }

    @Test
    @DisplayName("R5: a missing pending row is swallowed, not thrown — the served rating is "
            + "unaffected")
    void parseBatchResponse_withEvalRowId_rowNotFound_logsAndSwallows() {
        LocationEntity location = locationWithRegion(42L, "Castlerigg", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, 999L);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-42-2026-04-16-SUNRISE-r999",
                "{\"rating\":4,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 70, 65, "X"), false));
        when(forecastEvaluationRepository.findById(999L)).thenReturn(Optional.empty());

        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
        assertThat(result.get().result().rating()).isEqualTo(4);
        verify(forecastEvaluationRepository, never()).save(any());
    }

    // ── Force-evaluation provenance (verdict-minimum-sample rule) ──────────────
    //
    // ⚠️ These are the regression tests for the P1 Codex found against 26044705: the exemption
    // used to be decided at SERVE time by comparing a forecast_run_disposition row's created_at
    // against the winning result's own evaluation instant, which let an entirely unrelated,
    // later-landing rating (a hand-started synchronous admin run, in the reported case) satisfy
    // the comparison and be wrongly exempted. `forced` is now provenance recorded HERE, once, from
    // the task/identity's own flag — there is no timestamp comparison left to race at all, so these
    // tests prove that structurally rather than by re-checking specific instants.

    @Test
    @DisplayName("a batch response whose identity carries forced=true stamps the result forced, "
            + "with no dependency on any timestamp")
    void parseBatchResponse_identityForced_stampsResultForced() {
        LocationEntity location = locationWithRegion(42L, "Castlerigg", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, 777L, true);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-42-2026-04-16-SUNRISE-r777-f",
                "{\"rating\":4,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 70, 65, "X"), false));
        when(forecastEvaluationRepository.findById(777L)).thenReturn(Optional.of(
                ForecastEvaluationEntity.builder().id(777L).batchState(BatchState.PENDING)
                        .forecastRunAt(LocalDateTime.of(2026, 4, 16, 3, 0)).build()));

        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
        assertThat(result.get().result().rating()).isEqualTo(4);
        assertThat(result.get().result().forced()).isTrue();
    }

    @Test
    @DisplayName("a batch response whose identity carries forced=false (the ordinary case) never "
            + "stamps the result forced")
    void parseBatchResponse_identityNotForced_resultNeverForced() {
        LocationEntity location = locationWithRegion(42L, "Castlerigg", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-42-2026-04-16-SUNRISE",
                "{\"rating\":4,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 70, 65, "X"), false));

        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
        assertThat(result.get().result().forced()).isFalse();
    }

    @Test
    @DisplayName("a bluebell batch response whose identity carries forced=true (a WOODLAND-"
            + "exposure or OPEN_FELL candidate the collector force-evaluated) stamps the result "
            + "forced")
    void parseBluebellBatchResponse_identityForced_stampsResultForced() {
        LocationEntity location = canopyLocation(53L, "Bluebell Wood", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(53L, DATE, SUNRISE, null, true);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "bb-53-2026-04-16-SUNRISE-f",
                "{\"rating\":4,\"summary\":\"Blooming\"}",
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseBluebellEvaluation(outcome.rawText(), objectMapper))
                .thenReturn(new BluebellEvaluation(4, "Blooming", null));

        Optional<BatchSuccess> result = handler.parseBluebellBatchResponse(
                location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
        assertThat(result.get().result().forced()).isTrue();
    }

    @Test
    @DisplayName("a woodland batch response whose identity carries forced=true stamps the result "
            + "forced")
    void parseWoodlandBatchResponse_identityForced_stampsResultForced() {
        LocationEntity location = canopyLocation(53L, "Bluebell Wood", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(53L, DATE, SUNRISE, null, true);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "wd-53-2026-04-16-SUNRISE-f",
                "{\"rating\":3,\"summary\":\"Misty\"}",
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseWoodlandEvaluation(outcome.rawText(), objectMapper))
                .thenReturn(new WoodlandEvaluation(3, "Misty", null));

        Optional<BatchSuccess> result = handler.parseWoodlandBatchResponse(
                location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
        assertThat(result.get().result().forced()).isTrue();
    }

    @Test
    @DisplayName("parseWoodlandBatchResponse: woodland rating stands alone and is filed under "
            + "WOODLAND, not BLUEBELL")
    void parseWoodlandBatchResponse_filesUnderWoodlandType() {
        LocationEntity location = canopyLocation(53L, "Bluebell Wood", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(53L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "wd-53-2026-04-16-SUNRISE",
                "{\"rating\":5,\"summary\":\"Mist through the trunks with a low sun.\","
                        + "\"headline\":\"Shafts through the beeches\"}",
                new TokenUsage(300, 80, 0, 900),
                EvaluationModel.HAIKU);
        when(parser.parseWoodlandEvaluation(outcome.rawText(), objectMapper))
                .thenReturn(new WoodlandEvaluation(
                        5, "Mist through the trunks with a low sun.", "Shafts through the beeches"));

        ResultContext context = ResultContext.forBatch(
                99L, "msgbatch_wd", BatchTriggerSource.SCHEDULED);
        Optional<BatchSuccess> result = handler.parseWoodlandBatchResponse(
                location, identity, outcome, context);

        assertThat(result).isPresent();
        BriefingEvaluationResult r = result.get().result();
        assertThat(result.get().cacheKey()).isEqualTo("Lake District|2026-04-16|SUNRISE");
        assertThat(r.rating()).isEqualTo(5);
        // No sky scores behind a canopy slot — there is no sky evaluation to derive them from.
        assertThat(r.fierySkyPotential()).isNull();
        assertThat(r.goldenHourPotential()).isNull();
        assertThat(r.summary()).isEqualTo("Mist through the trunks with a low sun.");
        assertThat(r.headline()).isEqualTo("Shafts through the beeches");

        // Provenance is the point: this location is ALSO typed BLUEBELL, so filing the component
        // under BLUEBELL would look right and make the two subjects indistinguishable.
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<ComponentScore>> captor = ArgumentCaptor.forClass(List.class);
        verify(forecastScoreWriter).writeComponents(
                eq(location), eq(DATE), eq(SUNRISE), captor.capture(), eq(null));
        assertThat(captor.getValue())
                .singleElement()
                .satisfies(c -> {
                    assertThat(c.type()).isEqualTo(ForecastType.WOODLAND);
                    assertThat(c.score()).isEqualTo(5);
                });
        verify(forecastScoreWriter, never()).write(any(), any(), any(), any(), anyList(), any());
    }

    @Test
    @DisplayName("parseWoodlandBatchResponse: a response with no rating is dropped, not defaulted")
    void parseWoodlandBatchResponse_missingRating_returnsEmpty() {
        LocationEntity location = canopyLocation(53L, "Bluebell Wood", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(53L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "wd-53-2026-04-16-SUNRISE", "{\"summary\":\"no rating here\"}",
                new TokenUsage(300, 80, 0, 900), EvaluationModel.HAIKU);
        when(parser.parseWoodlandEvaluation(outcome.rawText(), objectMapper))
                .thenReturn(new WoodlandEvaluation(null, "no rating here", null));

        assertThat(handler.parseWoodlandBatchResponse(location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_wd", BatchTriggerSource.SCHEDULED)))
                .isEmpty();
        verify(forecastScoreWriter, never()).writeComponents(any(), any(), any(), anyList(), any());
    }

    @Test
    @DisplayName("parseBluebellBatchResponse: woodland → bluebell IS the rating, no sky scores, "
            + "BLUEBELL component dual-written")
    void parseBluebellBatchResponse_woodland_bluebellIsRating() {
        LocationEntity location = woodlandBluebellLocation(53L, "Bluebell Wood", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(53L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "bb-53-2026-04-16-SUNRISE",
                "{\"rating\":4,\"summary\":\"Bright still light if they are in flower.\","
                        + "\"headline\":\"Soft canopy light\"}",
                new TokenUsage(300, 80, 0, 900),
                EvaluationModel.HAIKU);
        when(parser.parseBluebellEvaluation(outcome.rawText(), objectMapper))
                .thenReturn(new BluebellEvaluation(
                        4, "Bright still light if they are in flower.", "Soft canopy light"));

        ResultContext context = ResultContext.forBatch(
                99L, "msgbatch_bb", BatchTriggerSource.SCHEDULED);
        Optional<BatchSuccess> result = handler.parseBluebellBatchResponse(
                location, identity, outcome, context);

        assertThat(result).isPresent();
        BriefingEvaluationResult r = result.get().result();
        assertThat(result.get().cacheKey()).isEqualTo("Lake District|2026-04-16|SUNRISE");
        assertThat(r.locationName()).isEqualTo("Bluebell Wood");
        assertThat(r.rating()).isEqualTo(4);
        // No sky scores behind a bluebell-only slot.
        assertThat(r.fierySkyPotential()).isNull();
        assertThat(r.goldenHourPotential()).isNull();
        assertThat(r.summary()).isEqualTo("Bright still light if they are in flower.");
        assertThat(r.headline()).isEqualTo("Soft canopy light");

        // Dual-write persists ONLY the BLUEBELL component (writeComponents, not write).
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<ComponentScore>> captor = ArgumentCaptor.forClass(List.class);
        verify(forecastScoreWriter).writeComponents(
                eq(location), eq(DATE), eq(SUNRISE), captor.capture(), eq(null));
        assertThat(captor.getValue())
                .singleElement()
                .satisfies(c -> {
                    assertThat(c.type()).isEqualTo(ForecastType.BLUEBELL);
                    assertThat(c.score()).isEqualTo(4);
                });
        verify(forecastScoreWriter, never()).write(any(), any(), any(), any(), anyList(), any());
    }

    @Test
    @DisplayName("parseBluebellBatchResponse: coastal OPEN_FELL with the sky side already cached "
            + "does NOT re-derive tide — recombineBluebell folds tide in via that sky rating; "
            + "re-deriving it here would double-count it")
    void parseBluebellBatchResponse_coastalOpenFell_skyAlreadyCached_doesNotDeriveTide() {
        LocationEntity location = coastalOpenFellBluebellLocation(55L, "Rannerdale", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(55L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "bb-55-2026-04-16-SUNRISE",
                "{\"rating\":5,\"summary\":\"Golden light rakes the slope.\","
                        + "\"headline\":\"Raking fell light\"}",
                new TokenUsage(300, 80, 0, 900),
                EvaluationModel.HAIKU);
        when(parser.parseBluebellEvaluation(outcome.rawText(), objectMapper))
                .thenReturn(new BluebellEvaluation(
                        5, "Golden light rakes the slope.", "Raking fell light"));
        // The paired sky task's own batch already completed and flushed — the same signal
        // recombineBluebell itself keys on (a non-null fierySkyPotential).
        when(briefingEvaluationService.getCachedScores("Lake District", DATE, SUNRISE))
                .thenReturn(Map.of("Rannerdale",
                        new BriefingEvaluationResult("Rannerdale", 3, 60, 55, "Broken cloud")));

        Optional<BatchSuccess> result = handler.parseBluebellBatchResponse(
                location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_bb", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
        // Bluebell alone (5), NOT averaged with a re-derived tide score here — that averaging
        // happens once, at merge time, against the paired sky task's own sky+tide rating.
        assertThat(result.get().result().rating()).isEqualTo(5);
        // ⚠️ The rating assertion above is NOT load-bearing on its own: Mockito's default
        // Optional-returning answer makes an unstubbed deriveTideContext(...) also yield
        // Optional.empty(), so the rating would still read 5 even if the bug reappeared and this
        // method re-derived tide again. The never() verification below is the actual regression
        // guard — do not drop it.
        verify(forecastDataAugmentor, never()).deriveTideContext(any(), any(), any());

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<ComponentScore>> captor = ArgumentCaptor.forClass(List.class);
        verify(forecastScoreWriter).writeComponents(
                eq(location), eq(DATE), eq(SUNRISE), captor.capture(), eq(null));
        // Only the BLUEBELL component is recorded here — no TIDAL row, since it is already
        // recorded (at the same forecast_score component key) by the paired sky combine.
        assertThat(captor.getValue())
                .singleElement()
                .satisfies(c -> assertThat(c.type()).isEqualTo(ForecastType.BLUEBELL));
    }

    @Test
    @DisplayName("parseBluebellBatchResponse: coastal OPEN_FELL with NO sky entry cached yet "
            + "(race, or the paired sky task failed) DOES derive tide — the only signal available "
            + "this cycle; dropping it would silently overrate a misaligned-tide coastal slot")
    void parseBluebellBatchResponse_coastalOpenFell_noSkyEntryYet_derivesTideAsFallback() {
        LocationEntity location = coastalOpenFellBluebellLocation(57L, "St Bees", "Cumbria Coast");
        ForecastIdentity identity = new ForecastIdentity(57L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "bb-57-2026-04-16-SUNRISE",
                "{\"rating\":5,\"summary\":\"Golden light rakes the slope.\","
                        + "\"headline\":\"Raking fell light\"}",
                new TokenUsage(300, 80, 0, 900),
                EvaluationModel.HAIKU);
        when(parser.parseBluebellEvaluation(outcome.rawText(), objectMapper))
                .thenReturn(new BluebellEvaluation(
                        5, "Golden light rakes the slope.", "Raking fell light"));
        // No stub for getCachedScores — Mockito's default answer for a Map-returning method is
        // an empty map, exactly matching "the sky task has not been cached yet" (whether it is
        // still in flight, or has already failed permanently this cycle).
        when(forecastDataAugmentor.deriveTideContext(location, DATE, SUNRISE))
                .thenReturn(Optional.of(tideContext(false, false, LunarTideType.REGULAR_TIDE)));

        Optional<BatchSuccess> result = handler.parseBluebellBatchResponse(
                location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_bb", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
        // avg(tide 1 [misaligned], bluebell 5) = 3 — tide contributes exactly once, as the sole
        // fallback signal for a cycle where no sky rating is available to blend with instead.
        assertThat(result.get().result().rating()).isEqualTo(3);
        verify(forecastDataAugmentor).deriveTideContext(location, DATE, SUNRISE);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<ComponentScore>> captor = ArgumentCaptor.forClass(List.class);
        verify(forecastScoreWriter).writeComponents(
                eq(location), eq(DATE), eq(SUNRISE), captor.capture(), eq(null));
        assertThat(captor.getValue())
                .extracting(ComponentScore::type)
                .containsExactlyInAnyOrder(ForecastType.BLUEBELL, ForecastType.TIDAL);
    }

    @Test
    @DisplayName("parseBluebellBatchResponse: coastal WOODLAND still derives tide — harmless to "
            + "the rating (bluebell alone) and needed for the TIDAL forecast_score audit row, "
            + "since an in-season WOODLAND site has no sky call to write it otherwise")
    void parseBluebellBatchResponse_coastalWoodland_stillDerivesTide() {
        LocationEntity location = coastalWoodlandBluebellLocation(56L, "Coastal Wood", "Northumberland");
        ForecastIdentity identity = new ForecastIdentity(56L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "bb-56-2026-04-16-SUNRISE",
                "{\"rating\":4,\"summary\":\"Bright still light.\",\"headline\":\"Soft light\"}",
                new TokenUsage(300, 80, 0, 900),
                EvaluationModel.HAIKU);
        when(parser.parseBluebellEvaluation(outcome.rawText(), objectMapper))
                .thenReturn(new BluebellEvaluation(4, "Bright still light.", "Soft light"));
        when(forecastDataAugmentor.deriveTideContext(location, DATE, SUNRISE))
                .thenReturn(Optional.of(tideContext(true, false, LunarTideType.REGULAR_TIDE)));

        Optional<BatchSuccess> result = handler.parseBluebellBatchResponse(
                location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_bb", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
        // WOODLAND: bluebell IS the rating regardless of tide (selectRatingPeers excludes TIDAL).
        assertThat(result.get().result().rating()).isEqualTo(4);
        verify(forecastDataAugmentor).deriveTideContext(location, DATE, SUNRISE);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<ComponentScore>> captor = ArgumentCaptor.forClass(List.class);
        verify(forecastScoreWriter).writeComponents(
                eq(location), eq(DATE), eq(SUNRISE), captor.capture(), eq(null));
        // Both components are still RECORDED (Pass 2: every applied component is dual-written) —
        // only the RATING excludes TIDAL for WOODLAND.
        assertThat(captor.getValue())
                .extracting(ComponentScore::type)
                .containsExactlyInAnyOrder(ForecastType.BLUEBELL, ForecastType.TIDAL);
    }

    @Test
    @DisplayName("parseBluebellBatchResponse: failed outcome → empty + failure log, no combine")
    void parseBluebellBatchResponse_failedOutcome_returnsEmpty() {
        LocationEntity location = woodlandBluebellLocation(53L, "Bluebell Wood", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(53L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.failure(
                "bb-53-2026-04-16-SUNRISE", "expired", "expired", "request expired");

        ResultContext context = ResultContext.forBatch(
                99L, "msgbatch_bb", BatchTriggerSource.SCHEDULED);
        Optional<BatchSuccess> result = handler.parseBluebellBatchResponse(
                location, identity, outcome, context);

        assertThat(result).isEmpty();
        verifyNoInteractions(forecastScoreWriter);
    }

    @Test
    @DisplayName("parseBatchResponse: regex fallback used → persists raw response_body + "
            + "regex_fallback marker, succeeded stays true")
    void parseBatchResponse_regexFallback_persistsRawAndMarker() {
        LocationEntity location = locationWithRegion(42L, "Castlerigg", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, null);
        // Realistic malformed-ish raw that would force strict-parse failure (resembles the
        // observed Bug B artifact). The parser is mocked, so this is the raw that must be
        // persisted verbatim — it is NOT a Bug B fix fixture.
        String rawText = "{\"rating\":4,\"fiery_sky\":70,\"golden_hour\":65,"
                + "\"summary\":\"Clear horizon.\",'headline\"}";
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-42-2026-04-16-SUNRISE", rawText,
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 70, 65, "Clear horizon."), true));

        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
        assertThat(result.get().result().rating()).isEqualTo(4);
        // succeeded stays TRUE (the marker, not the flag, makes it findable); raw + marker stored.
        verify(jobRunService).logBatchResult(
                eq(99L), eq("msgbatch_x"), eq("fc-42-2026-04-16-SUNRISE"),
                eq(new CallOutcome(true, null, ForecastResultHandler.REGEX_FALLBACK_MARKER)),
                batchUsage(EvaluationModel.HAIKU, CacheDiagnostics.EMPTY),
                eq(new TargetEvent(DATE, SUNRISE)), eq(rawText));
    }

    @Test
    @DisplayName("parseBatchResponse: failure outcome → empty + api_call_log error row")
    void parseBatchResponse_failure_returnsEmptyAndLogsError() {
        LocationEntity location = locationWithRegion(42L, "Castlerigg", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.failure(
                "fc-42-2026-04-16-SUNRISE", "OVERLOADED_ERROR",
                "overloaded_error", "busy");

        ResultContext context = ResultContext.forBatch(
                99L, "msgbatch_x", BatchTriggerSource.SCHEDULED);
        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome, context);

        assertThat(result).isEmpty();
        verify(jobRunService).logBatchResult(
                eq(99L), eq("msgbatch_x"), eq("fc-42-2026-04-16-SUNRISE"),
                eq(new CallOutcome(false, "busy", "overloaded_error")),
                eq(ModelUsage.batch(null, null, null)),
                eq(new TargetEvent(DATE, SUNRISE)), eq(null));
        verifyNoInteractions(parser);
    }

    @Test
    @DisplayName("parseBatchResponse: parser throws → empty + parse_error log row")
    void parseBatchResponse_parserThrows_returnsEmptyAndLogsParseError() {
        LocationEntity location = locationWithRegion(42L, "Castlerigg", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-42-2026-04-16-SUNRISE", "garbage",
                new TokenUsage(0, 0, 0, 0), EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenThrow(new IllegalArgumentException("bad json"));

        ResultContext context = ResultContext.forBatch(
                99L, "msgbatch_x", BatchTriggerSource.SCHEDULED);
        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome, context);

        assertThat(result).isEmpty();
        verify(jobRunService).logBatchResult(
                eq(99L), eq("msgbatch_x"), eq("fc-42-2026-04-16-SUNRISE"),
                eq(new CallOutcome(false, "bad json", "parse_error")),
                eq(ModelUsage.batch(null, null, null)),
                eq(new TargetEvent(DATE, SUNRISE)), eq(null));
    }

    @Test
    @DisplayName("parseBatchResponse: rating out of range → safeRating=null but BatchSuccess still "
            + "returned, and skyRating is cleared too (Codex P1, #896)")
    void parseBatchResponse_outOfRangeRating_safeRatingNulled() {
        LocationEntity location = locationWithRegion(42L, "Castlerigg", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-42-2026-04-16-SUNRISE",
                "{\"rating\":7,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000),
                EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(7, 70, 65, "X"), false));

        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome, ResultContext.forBatch(
                        99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
        assertThat(result.get().result().rating()).isNull();
        // Inland: the sky component IS the combined rating (7), so a rejected combined rating
        // must clear skyRating too — never a stray "sky 7★" surviving beside no star at all.
        assertThat(result.get().result().skyRating()).isNull();
    }

    @Test
    @DisplayName("skyRating: an out-of-range sky component is rejected even when it AVERAGES into "
            + "a valid combined rating — the exact case Codex flagged (#896)")
    void parseBatchResponse_outOfRangeSkyComponent_clearedDespiteValidCombinedRating() {
        // Coastal, misaligned tide (score 1). Sky 7 is itself invalid, but
        // round((7 + 1) / 2.0) = round(4.0) = 4 — a perfectly valid COMBINED rating, which is
        // exactly how an out-of-range component can hide behind an in-range average.
        LocationEntity location = coastalLocation(59L, "Dunstanburgh", "Northumberland");
        ForecastIdentity identity = new ForecastIdentity(59L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-59-2026-04-16-SUNRISE",
                "{\"rating\":7,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(7, 70, 65, "X"), false));
        when(forecastDataAugmentor.deriveTideContext(location, DATE, SUNRISE))
                .thenReturn(Optional.of(tideContext(false, false, LunarTideType.REGULAR_TIDE)));

        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
        assertThat(result.get().result().rating()).isEqualTo(4);
        assertThat(result.get().result().skyRating())
                .as("an impossible \"sky 7★\" must never reach the cache, even beside a valid star")
                .isNull();
    }

    @Test
    @DisplayName("dual-write failure is isolated: evaluation still succeeds and logs at ERROR")
    void parseBatchResponse_dualWriteThrows_evaluationProceedsAndLogsError() {
        LocationEntity location = locationWithRegion(42L, "Castlerigg", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-42-2026-04-16-SUNRISE",
                "{\"rating\":4,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000),
                EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 70, 65, "X"), false));
        // The forecast_score dual-write blows up — it must NOT take down the evaluation.
        doThrow(new RuntimeException("DB down")).when(forecastScoreWriter)
                .write(any(), any(), any(), any(), anyList(), any());

        ch.qos.logback.classic.Logger logger = (ch.qos.logback.classic.Logger)
                LoggerFactory.getLogger(ForecastResultHandler.class);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        try {
            Optional<BatchSuccess> result = handler.parseBatchResponse(
                    location, identity, outcome, ResultContext.forBatch(
                            99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

            // Evaluation proceeds: the serving result is returned with its rating intact.
            assertThat(result).isPresent();
            assertThat(result.get().result().rating()).isEqualTo(4);
            // The failure is surfaced loudly at ERROR with the component key, not swallowed.
            assertThat(appender.list)
                    .anyMatch(event -> event.getLevel() == Level.ERROR
                            && event.getFormattedMessage().contains("dual-write FAILED")
                            && event.getFormattedMessage().contains("Castlerigg"));
            // …and it names the consequence. This message read "evaluation proceeds unaffected"
            // until 2026-08-27, which was true of the evaluation and misleading about everything
            // else: ForecastDtoMapper serves the API's bluebell rating from forecast_score, so a
            // lost write leaves that slot stale on a surface a reader can see. An operator
            // grepping ERROR should not have to already know that.
            assertThat(appender.list)
                    .filteredOn(event -> event.getLevel() == Level.ERROR)
                    .anyMatch(event -> event.getFormattedMessage().contains("stale")
                            && event.getFormattedMessage().contains("bluebell"));
        } finally {
            logger.detachAppender(appender);
        }
    }

    // ── round 14, "correction 3": forecast_score is gated per-response ──────────

    @Test
    @DisplayName("round 14: a response reported superseded writes NO forecast_score row, still "
            + "scores its PENDING row, and still writes its api_call_log row")
    void parseBatchResponse_reportedSuperseded_noForecastScoreWrite_stillScoresRowAndLogs() {
        LocationEntity location = locationWithRegion(42L, "Castlerigg", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, 777L);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-42-2026-04-16-SUNRISE-r777",
                "{\"rating\":4,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000),
                EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 70, 65, "X"), false));
        ForecastEvaluationEntity pendingRow = ForecastEvaluationEntity.builder()
                .id(777L)
                .forecastRunAt(LocalDateTime.of(2026, 4, 16, 1, 5))
                .batchState(BatchState.PENDING)
                .build();
        when(forecastEvaluationRepository.findById(777L)).thenReturn(Optional.of(pendingRow));
        Instant submittedAt = Instant.parse("2026-04-16T01:05:00Z");
        when(supersedingDispositionService.isSuperseded(
                "Castlerigg", DATE, SUNRISE, submittedAt)).thenReturn(true);

        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome, ResultContext.forBatch(
                        99L, "msgbatch_x", null, submittedAt, BatchTriggerSource.SCHEDULED));

        // The parsed result is still returned (the cache-level check runs later, at merge time) —
        // this test is specifically about the forecast_score write, not the cache write.
        assertThat(result).isPresent();
        // No forecast_score write reaches the writer at all.
        verify(forecastScoreWriter, never()).write(any(), any(), any(), any(), anyList(), any());
        // The PENDING row is still scored unconditionally — safe per BriefingEvaluationService's
        // own javadoc: forecast_run_at is stamped at collection time, so a genuinely later cycle's
        // own row always wins the per-slot MAX comparison regardless.
        verify(forecastEvaluationRepository).save(any(ForecastEvaluationEntity.class));
        // api_call_log is written unconditionally too, so cost accounting stays complete even
        // though this response's rating reaches no sink.
        verify(jobRunService).logBatchResult(
                eq(99L), eq("msgbatch_x"), eq("fc-42-2026-04-16-SUNRISE-r777"),
                eq(CallOutcome.ok()),
                batchUsage(EvaluationModel.HAIKU, CacheDiagnostics.EMPTY),
                eq(new TargetEvent(DATE, SUNRISE)), eq(outcome.rawText()));
    }

    @Test
    @DisplayName("round 14: a response NOT reported superseded writes forecast_score normally")
    void parseBatchResponse_notReportedSuperseded_writesForecastScoreNormally() {
        LocationEntity location = locationWithRegion(42L, "Castlerigg", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-42-2026-04-16-SUNRISE",
                "{\"rating\":4,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000),
                EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 70, 65, "X"), false));
        Instant submittedAt = Instant.parse("2026-04-16T01:05:00Z");
        when(supersedingDispositionService.isSuperseded(
                "Castlerigg", DATE, SUNRISE, submittedAt)).thenReturn(false);

        handler.parseBatchResponse(location, identity, outcome, ResultContext.forBatch(
                99L, "msgbatch_x", null, submittedAt, BatchTriggerSource.SCHEDULED));

        verify(forecastScoreWriter).write(any(), any(), any(), any(), anyList(), any());
    }

    @Test
    @DisplayName("parseBatchResponse: location with no region → uses location name as cache prefix")
    void parseBatchResponse_noRegion_usesLocationNameAsCachePrefix() {
        LocationEntity location = new LocationEntity();
        location.setId(42L);
        location.setName("Castlerigg");
        // region intentionally null
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-42-2026-04-16-SUNRISE",
                "{\"rating\":4,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000),
                EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 70, 65, "X"), false));

        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome, ResultContext.forBatch(
                        null, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
        assertThat(result.get().cacheKey()).isEqualTo("Castlerigg|2026-04-16|SUNRISE");
    }

    @Test
    @DisplayName("parseBatchResponse: null jobRunId → skips api_call_log, still returns parsed result")
    void parseBatchResponse_nullJobRunId_skipsLogButReturnsResult() {
        LocationEntity location = locationWithRegion(42L, "Castlerigg", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-42-2026-04-16-SUNRISE",
                "{\"rating\":4,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000),
                EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 70, 65, "X"), false));

        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome,
                ResultContext.forBatch(null, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
        verifyNoInteractions(jobRunService);
    }

    @Test
    @DisplayName("parseBatchResponse: persistence exception is swallowed (does not break batch)")
    void parseBatchResponse_persistenceFailure_isSwallowed() {
        LocationEntity location = locationWithRegion(42L, "Castlerigg", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-42-2026-04-16-SUNRISE",
                "{\"rating\":4,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000),
                EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 70, 65, "X"), false));
        org.mockito.Mockito.doThrow(new RuntimeException("DB down"))
                .when(jobRunService).logBatchResult(
                        any(), any(), any(), any(), any(), any(), any());

        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome, ResultContext.forBatch(
                        99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
    }

    // ── Weak-scores cap ──────────────────────────────────────────────────────

    /** A 4/45/50 batch response for {@code location}, scored against pending row 900 when it exists. */
    private BriefingEvaluationResult scoreWeak(LocationEntity location, int rating,
            ForecastEvaluationEntity pendingRow) {
        ForecastIdentity identity = new ForecastIdentity(location.getId(), DATE, SUNRISE, 900L);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-weak", "weak", new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata("weak", objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(rating, 45, 50, "sky summary", null, null,
                                "Fire over the fells", null), false));
        when(forecastEvaluationRepository.findById(900L)).thenReturn(Optional.ofNullable(pendingRow));
        return handler.parseBatchResponse(location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED))
                .orElseThrow().result();
    }

    private static ForecastEvaluationEntity pendingRow() {
        return ForecastEvaluationEntity.builder()
                .id(900L)
                .forecastRunAt(LocalDateTime.of(2026, 4, 16, 3, 0))
                .batchState(BatchState.PENDING)
                .skyRatingUncapped(5)
                .build();
    }

    @SuppressWarnings("unchecked")
    private List<ComponentScore> writtenComponents(SunsetEvaluation expected) {
        ArgumentCaptor<List<ComponentScore>> components = ArgumentCaptor.forClass(List.class);
        verify(forecastScoreWriter).write(any(), eq(DATE), eq(SUNRISE), eq(expected), components.capture(), any());
        return components.getValue();
    }

    @Test
    @DisplayName("cap: an inland 4 star sky with both scores Weak is 3 in the cache, the row and forecast_score, "
            + "with no headline and Claude's 4 kept on the row")
    void weakScoresCap_inland_allSinksCapped() {
        ForecastEvaluationEntity row = pendingRow();

        BriefingEvaluationResult result = scoreWeak(
                locationWithRegion(42L, "Castlerigg", "Lake District"), 4, row);

        assertThat(result.rating()).isEqualTo(3);
        assertThat(result.skyRating()).isEqualTo(3);
        assertThat(result.headline()).isNull();
        assertThat(result.summary()).isEqualTo("sky summary");
        assertThat(row.getRating()).isEqualTo(3);
        assertThat(row.getSkyRating()).isEqualTo(3);
        assertThat(row.getHeadline()).isNull();
        assertThat(row.getSkyRatingUncapped()).isEqualTo(4);
        assertThat(writtenComponents(new SunsetEvaluation(3, 45, 50, "sky summary")))
                .extracting(ComponentScore::type, ComponentScore::score)
                .containsExactly(org.assertj.core.groups.Tuple.tuple(ForecastType.SKY, 3));
    }

    @Test
    @DisplayName("cap: a spring tide cannot lift a capped coastal sky back to Worth it")
    void weakScoresCap_coastalSpringTide_stays3() {
        LocationEntity location = coastalLocation(50L, "Berwick", "Northumberland");
        when(forecastDataAugmentor.deriveTideContext(location, DATE, SUNRISE))
                .thenReturn(Optional.of(tideContext(true, true, LunarTideType.SPRING_TIDE)));

        BriefingEvaluationResult result = scoreWeak(location, 4, pendingRow());

        assertThat(result.rating()).isEqualTo(3);
        assertThat(result.skyRating()).isEqualTo(3);
    }

    @Test
    @DisplayName("cap: an uncapped result clears a stale sky_rating_uncapped and keeps its headline")
    void weakScoresCap_notCapped_clearsUncapped() {
        ForecastEvaluationEntity row = pendingRow();

        BriefingEvaluationResult result = scoreWeak(
                locationWithRegion(42L, "Castlerigg", "Lake District"), 3, row);

        assertThat(result.rating()).isEqualTo(3);
        assertThat(result.headline()).isEqualTo("Fire over the fells");
        assertThat(row.getSkyRatingUncapped()).isNull();
    }

    @Test
    @DisplayName("cap: a result with no evaluation row is still capped")
    void weakScoresCap_noEvaluationRow_stillCaps() {
        BriefingEvaluationResult result = scoreWeak(
                locationWithRegion(42L, "Castlerigg", "Lake District"), 5, null);

        assertThat(result.rating()).isEqualTo(3);
        verify(forecastEvaluationRepository, never()).save(any());
    }

    @Test
    @DisplayName("cap: switched off, Claude's star, headline and null uncapped are kept")
    void weakScoresCap_switchedOff_changesNothing() {
        weakScoresCapProperties.setEnabled(false);
        ForecastEvaluationEntity row = pendingRow();

        BriefingEvaluationResult result = scoreWeak(
                locationWithRegion(42L, "Castlerigg", "Lake District"), 4, row);

        assertThat(result.rating()).isEqualTo(4);
        assertThat(result.headline()).isEqualTo("Fire over the fells");
        assertThat(row.getRating()).isEqualTo(4);
        assertThat(row.getSkyRatingUncapped()).isNull();
        verifyNoInteractions(slotAtmosphereRepository);
    }

    @Test
    @DisplayName("cap: an out-of-range raw rating is still rejected, never turned into 3")
    void weakScoresCap_outOfRangeRating_stillRejected() {
        BriefingEvaluationResult result = scoreWeak(
                locationWithRegion(42L, "Castlerigg", "Lake District"), 7, null);

        assertThat(result.rating()).isNull();
        verifyNoInteractions(slotAtmosphereRepository);
    }

    // ── v2.13.2: sky-tide decomposition ──────────────────────────────────────

    @Test
    @DisplayName("coastal aligned (regular) tide: sky 3 + tide 4 → stays 3 (tide never lifts a sub-4 sky)")
    void parseBatchResponse_coastalAlignedTide_averagesSkyAndTide() {
        LocationEntity location = coastalLocation(50L, "Berwick", "Northumberland");
        ForecastIdentity identity = new ForecastIdentity(50L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-50-2026-04-16-SUNRISE",
                "{\"rating\":3,\"fiery_sky\":55,\"golden_hour\":60,\"summary\":\"sky\"}",
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(3, 55, 60, "sky-only summary"), false));
        when(forecastDataAugmentor.deriveTideContext(location, DATE, SUNRISE))
                .thenReturn(Optional.of(tideContext(true, false, LunarTideType.REGULAR_TIDE)));

        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
        // avg(sky 3, tide 4) = 3.5 → 4 (half-up), clamped to the sky (3): the tide only lifts 4★+ skies
        assertThat(result.get().result().rating()).isEqualTo(3);
        assertThat(result.get().result().summary()).isEqualTo("sky-only summary");
    }

    @Test
    @DisplayName("coastal misaligned tide: sky 3 + tide 1 → dragged to 2")
    void parseBatchResponse_coastalMisalignedTide_dragsRating() {
        LocationEntity location = coastalLocation(51L, "Spittal", "Northumberland");
        ForecastIdentity identity = new ForecastIdentity(51L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-51-2026-04-16-SUNRISE",
                "{\"rating\":3,\"fiery_sky\":55,\"golden_hour\":60,\"summary\":\"sky\"}",
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(3, 55, 60, "sky-only summary"), false));
        when(forecastDataAugmentor.deriveTideContext(location, DATE, SUNRISE))
                .thenReturn(Optional.of(tideContext(false, false, LunarTideType.REGULAR_TIDE)));

        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
        // avg(sky 3, tide 1) = 2 — a misaligned tide at a tidal location drags the rating
        assertThat(result.get().result().rating()).isEqualTo(2);
    }

    @Test
    @DisplayName("coastal un-derivable tide (data gap): scores on sky alone, not penalised")
    void parseBatchResponse_coastalTideUnderivable_scoresSkyAlone() {
        LocationEntity location = coastalLocation(52L, "Seahouses", "Northumberland");
        ForecastIdentity identity = new ForecastIdentity(52L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-52-2026-04-16-SUNRISE",
                "{\"rating\":4,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"sky\"}",
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 70, 65, "sky-only summary"), false));
        when(forecastDataAugmentor.deriveTideContext(location, DATE, SUNRISE))
                .thenReturn(Optional.empty());

        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
        // Tide visitor abstains on a data gap → sky alone (4), never dragged to 1.
        assertThat(result.get().result().rating()).isEqualTo(4);
    }

    // ── Tide gate lift (2026-09-18, docs/engineering/tide-window-plan.md §6 Q1): the
    // end-to-end seam proving "the star is the shot" — a mismatched tide reaches Claude (nothing
    // gates it upstream, in BriefingCandidateCollector) and its sky
    // score is combined with TideVisitor's R1 penalty exactly as it always was; skyRating (added
    // by this same lift) carries the sky component alongside the combined figure. ─────────────

    @Test
    @DisplayName("skyRating: coastal misaligned — sky 4 + tide 1 (misaligned) → combined 3, "
            + "skyRating 4 (the owner's own worked example)")
    void parseBatchResponse_coastalMisalignedTide_servesSkyRatingAlongsideCombined() {
        LocationEntity location = coastalLocation(55L, "Cresswell", "Northumberland");
        ForecastIdentity identity = new ForecastIdentity(55L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-55-2026-04-16-SUNRISE",
                "{\"rating\":4,\"fiery_sky\":80,\"golden_hour\":75,\"summary\":\"sky\"}",
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 80, 75, "sky-only summary"), false));
        when(forecastDataAugmentor.deriveTideContext(location, DATE, SUNRISE))
                .thenReturn(Optional.of(tideContext(false, false, LunarTideType.REGULAR_TIDE)));

        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
        // avg(sky 4, tide 1) = 2.5 → 3 (half-up) — "wrong water, not wrong light"
        assertThat(result.get().result().rating()).isEqualTo(3);
        assertThat(result.get().result().skyRating()).isEqualTo(4);
    }

    @Test
    @DisplayName("sky_rating on the row: coastal missed tide — sky 4 + tide 1 → row rating 3, "
            + "row sky_rating 4")
    void parseBatchResponse_coastalMisalignedTide_rowCarriesSkyRatingBesideCombinedRating() {
        LocationEntity location = coastalLocation(56L, "Cresswell", "Northumberland");
        ForecastIdentity identity = new ForecastIdentity(56L, DATE, SUNRISE, 556L);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-56-2026-04-16-SUNRISE-r556",
                "{\"rating\":4,\"fiery_sky\":80,\"golden_hour\":75,\"summary\":\"sky\"}",
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 80, 75, "sky-only summary"), false));
        when(forecastDataAugmentor.deriveTideContext(location, DATE, SUNRISE))
                .thenReturn(Optional.of(tideContext(false, false, LunarTideType.REGULAR_TIDE)));
        ForecastEvaluationEntity pendingRow = ForecastEvaluationEntity.builder()
                .id(556L)
                .forecastRunAt(LocalDateTime.of(2026, 4, 16, 3, 0))
                .batchState(BatchState.PENDING)
                .build();
        when(forecastEvaluationRepository.findById(556L)).thenReturn(Optional.of(pendingRow));

        handler.parseBatchResponse(location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        ArgumentCaptor<ForecastEvaluationEntity> savedCaptor =
                ArgumentCaptor.forClass(ForecastEvaluationEntity.class);
        verify(forecastEvaluationRepository).save(savedCaptor.capture());
        // avg(sky 4, tide 1) = 2.5 → 3 (half-up): the combined star, with Claude's own 4 beside it.
        assertThat(savedCaptor.getValue().getRating()).isEqualTo(3);
        assertThat(savedCaptor.getValue().getSkyRating()).isEqualTo(4);
    }

    @Test
    @DisplayName("skyRating: coastal aligned (regular) — sky 4 + tide 4 → combined 4, skyRating 4 "
            + "(the two agree)")
    void parseBatchResponse_coastalAlignedTide_skyRatingAgreesWithCombined() {
        LocationEntity location = coastalLocation(56L, "Alnmouth", "Northumberland");
        ForecastIdentity identity = new ForecastIdentity(56L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-56-2026-04-16-SUNRISE",
                "{\"rating\":4,\"fiery_sky\":80,\"golden_hour\":75,\"summary\":\"sky\"}",
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 80, 75, "sky-only summary"), false));
        when(forecastDataAugmentor.deriveTideContext(location, DATE, SUNRISE))
                .thenReturn(Optional.of(tideContext(true, false, LunarTideType.REGULAR_TIDE)));

        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
        assertThat(result.get().result().rating()).isEqualTo(4);
        assertThat(result.get().result().skyRating()).isEqualTo(4);
    }

    @Test
    @DisplayName("skyRating: coastal spring-aligned — sky 4 + tide 5 (spring, tight) → combined 5, "
            + "skyRating still 4 (the spring tide lifted the star above the light's own figure)")
    void parseBatchResponse_coastalSpringAlignedTide_combinedExceedsSkyRating() {
        LocationEntity location = coastalLocation(57L, "Boulmer", "Northumberland");
        ForecastIdentity identity = new ForecastIdentity(57L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-57-2026-04-16-SUNRISE",
                "{\"rating\":4,\"fiery_sky\":80,\"golden_hour\":75,\"summary\":\"sky\"}",
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 80, 75, "sky-only summary"), false));
        when(forecastDataAugmentor.deriveTideContext(location, DATE, SUNRISE))
                .thenReturn(Optional.of(tideContext(true, false, LunarTideType.SPRING_TIDE)));

        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
        // avg(sky 4, tide 5 [spring aligned]) = 4.5 → 5 (half-up)
        assertThat(result.get().result().rating()).isEqualTo(5);
        assertThat(result.get().result().skyRating()).isEqualTo(4);
    }

    @Test
    @DisplayName("skyRating: inland — the two figures always agree, since sky is the only component")
    void parseBatchResponse_inland_skyRatingEqualsCombinedRating() {
        LocationEntity location = locationWithRegion(58L, "Ambleside", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(58L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-58-2026-04-16-SUNRISE",
                "{\"rating\":4,\"fiery_sky\":80,\"golden_hour\":75,\"summary\":\"sky\"}",
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 80, 75, "sky-only summary"), false));

        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
        assertThat(result.get().result().rating()).isEqualTo(4);
        assertThat(result.get().result().skyRating()).isEqualTo(4);
        verify(forecastDataAugmentor, never()).deriveTideContext(any(), any(), any());
    }

    @Test
    @DisplayName("sky not forecast (inland, rating null): 1★ + not-forecast summary, no triage")
    void parseBatchResponse_skyNotForecastInland_substitutesOneStar() {
        LocationEntity location = locationWithRegion(53L, "Keswick", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(53L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-53-2026-04-16-SUNRISE",
                "{\"fiery_sky\":40,\"golden_hour\":45,\"summary\":\"ignored\"}",
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(null, 40, 45, "Claude prose to be overridden"), false));

        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
        BriefingEvaluationResult res = result.get().result();
        assertThat(res.rating()).isEqualTo(1);
        assertThat(res.summary()).isEqualTo(ForecastResultHandler.SKY_NOT_FORECAST_SUMMARY);
        assertThat(res.headline()).isNull();
        assertThat(res.triageReason()).isNull();
        assertThat(res.triageMessage()).isNull();
        assertThat(res.fierySkyPotential()).isEqualTo(40);
    }

    @Test
    @DisplayName("sky not forecast (coastal): 1★ substituted BEFORE combine — tide never averaged")
    void parseBatchResponse_skyNotForecastCoastal_neverScoresOnTideAlone() {
        LocationEntity location = coastalLocation(54L, "St Marys", "Northumberland");
        ForecastIdentity identity = new ForecastIdentity(54L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-54-2026-04-16-SUNRISE",
                "{\"fiery_sky\":40,\"golden_hour\":45,\"summary\":\"ignored\"}",
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(null, 40, 45, "prose"), false));

        Optional<BatchSuccess> result = handler.parseBatchResponse(
                location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        assertThat(result).isPresent();
        assertThat(result.get().result().rating()).isEqualTo(1);
        assertThat(result.get().result().summary())
                .isEqualTo(ForecastResultHandler.SKY_NOT_FORECAST_SUMMARY);
        // The pre-combine branch must fire BEFORE tide re-derivation — proving a coastal
        // sky-empty location can never be scored on tide alone (which would yield 4/5).
        verify(forecastDataAugmentor, never()).deriveTideContext(any(), any(), any());
    }

    // ── Sync path (refused) ──────────────────────────────────────────────────

    @Test
    @DisplayName("handleSyncResult: always refuses, forecasts evaluate through the batch path only")
    void handleSyncResult_refuses() {
        LocationEntity location = locationWithRegion(42L, "Castlerigg", "Lake District");
        EvaluationTask.Forecast task = new EvaluationTask.Forecast(
                location, DATE, SUNRISE, EvaluationModel.HAIKU, ATMOSPHERIC);
        ClaudeSyncOutcome outcome = ClaudeSyncOutcome.success(
                "{\"rating\":5}", new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU, 8500);
        ResultContext context = ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED);

        assertThatThrownBy(() -> handler.handleSyncResult(task, outcome, context))
                .isInstanceOf(UnsupportedOperationException.class)
                .hasMessageContaining("batch path only");
        verifyNoInteractions(jobRunService, briefingEvaluationService);
    }

    // ── Cache merges delegate to the briefing evaluation service ─────────────

    @Test
    @DisplayName("mergeCacheKey hands the recovered results to BriefingEvaluationService.mergeFromBatch")
    void mergeCacheKey_delegates() {
        List<BriefingEvaluationResult> results = List.of(
                new BriefingEvaluationResult("Castlerigg", 4, 70, 65, "X", null, null, null));

        handler.mergeCacheKey("Lake District|2026-04-16|SUNRISE", results);

        verify(briefingEvaluationService).mergeFromBatch("Lake District|2026-04-16|SUNRISE", results);
    }

    @Test
    @DisplayName("mergeBluebellCacheKey hands results and the per-location exposures to mergeBluebellFromBatch")
    void mergeBluebellCacheKey_delegates() {
        List<BriefingEvaluationResult> results = List.of(
                new BriefingEvaluationResult("Bluebell Wood", 4, null, null, "X", null, null, null));
        Map<String, BluebellExposure> exposures = Map.of("Bluebell Wood", BluebellExposure.OPEN_FELL);

        handler.mergeBluebellCacheKey("Lake District|2026-04-16|SUNRISE", results, exposures);

        verify(briefingEvaluationService).mergeBluebellFromBatch(
                "Lake District|2026-04-16|SUNRISE", results, exposures);
    }

    @Test
    @DisplayName("mergeWoodlandCacheKey hands the canopy results to mergeWoodlandFromBatch")
    void mergeWoodlandCacheKey_delegates() {
        List<BriefingEvaluationResult> results = List.of(
                new BriefingEvaluationResult("Bluebell Wood", 5, null, null, "X", null, null, null));

        handler.mergeWoodlandCacheKey("Lake District|2026-04-16|SUNRISE", results);

        verify(briefingEvaluationService).mergeWoodlandFromBatch(
                "Lake District|2026-04-16|SUNRISE", results);
    }

    // ── sky batch: absent model, absent context, tide-less locations ──────────

    @Test
    @DisplayName("parseBatchResponse: no context and no model still parses; no api_call_log row is "
            + "written and the result carries no submission instant")
    void parseBatchResponse_noContextNoModel_stillParses() {
        LocationEntity location = locationWithRegion(42L, "Castlerigg", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-42-2026-04-16-SUNRISE",
                "{\"rating\":4,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000), null);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 70, 65, "X"), false));

        Optional<BatchSuccess> result = handler.parseBatchResponse(location, identity, outcome, null);

        assertThat(result).isPresent();
        assertThat(result.get().result().rating()).isEqualTo(4);
        assertThat(result.get().result().submittedAt()).isNull();
        verifyNoInteractions(jobRunService);
    }

    @Test
    @DisplayName("parseBatchResponse: a null context logs a DEBUG drop without reading the batch id")
    void parseBatchResponse_nullContext_logsDebugDrop() {
        LocationEntity location = locationWithRegion(42L, "Castlerigg", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-42-2026-04-16-SUNRISE",
                "{\"rating\":4,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000), null);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 70, 65, "X"), false));

        ListAppender<ILoggingEvent> appender = attachDropAppender();
        try {
            handler.parseBatchResponse(location, identity, outcome, null);
        } finally {
            detachDropAppender(appender);
        }

        verifyNoInteractions(jobRunService);
        assertThat(appender.list).anyMatch(event -> event.getLevel() == Level.DEBUG
                && event.getFormattedMessage().contains("fc-42-2026-04-16-SUNRISE")
                && event.getFormattedMessage().contains("no ResultContext was supplied"));
    }

    @Test
    @DisplayName("parseBatchResponse: a context with no job run id logs a DEBUG drop naming the batch")
    void parseBatchResponse_contextWithoutJobRunId_logsDebugDrop() {
        LocationEntity location = locationWithRegion(42L, "Castlerigg", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-42-2026-04-16-SUNRISE",
                "{\"rating\":4,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000), null);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 70, 65, "X"), false));

        ListAppender<ILoggingEvent> appender = attachDropAppender();
        try {
            handler.parseBatchResponse(location, identity, outcome,
                    ResultContext.forBatch(null, "msgbatch_nojob", BatchTriggerSource.SCHEDULED));
        } finally {
            detachDropAppender(appender);
        }

        verifyNoInteractions(jobRunService);
        assertThat(appender.list).anyMatch(event -> event.getLevel() == Level.DEBUG
                && event.getFormattedMessage().contains("fc-42-2026-04-16-SUNRISE")
                && event.getFormattedMessage().contains("msgbatch_nojob")
                && event.getFormattedMessage().contains("jobRunId is absent"));
    }

    /** Attaches a capturing appender and opens the logger to DEBUG, which the test config filters out. */
    private static ListAppender<ILoggingEvent> attachDropAppender() {
        ch.qos.logback.classic.Logger logger = (ch.qos.logback.classic.Logger)
                LoggerFactory.getLogger(ForecastResultHandler.class);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        logger.setLevel(Level.DEBUG);
        return appender;
    }

    private static void detachDropAppender(ListAppender<ILoggingEvent> appender) {
        ch.qos.logback.classic.Logger logger = (ch.qos.logback.classic.Logger)
                LoggerFactory.getLogger(ForecastResultHandler.class);
        logger.detachAppender(appender);
        logger.setLevel(null);
    }

    @Test
    @DisplayName("parseBatchResponse: a response with no resolved model scores the PENDING row "
            + "without overwriting its requested model")
    void parseBatchResponse_withEvalRowId_noResolvedModel_leavesRowModelUntouched() {
        LocationEntity location = locationWithRegion(42L, "Castlerigg", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, 777L);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-42-2026-04-16-SUNRISE-r777",
                "{\"rating\":4,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000), null);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 70, 65, "X"), false));
        ForecastEvaluationEntity pendingRow = ForecastEvaluationEntity.builder()
                .id(777L)
                .forecastRunAt(LocalDateTime.of(2026, 4, 16, 1, 5))
                .batchState(BatchState.PENDING)
                .build();
        when(forecastEvaluationRepository.findById(777L)).thenReturn(Optional.of(pendingRow));

        handler.parseBatchResponse(location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        ArgumentCaptor<ForecastEvaluationEntity> saved =
                ArgumentCaptor.forClass(ForecastEvaluationEntity.class);
        verify(forecastEvaluationRepository).save(saved.capture());
        assertThat(saved.getValue().getBatchState()).isEqualTo(BatchState.SCORED);
        assertThat(saved.getValue().getRating()).isEqualTo(4);
        assertThat(saved.getValue().getEvaluationModel()).isNull();
    }

    @Test
    @DisplayName("parseBatchResponse: a location with a null tide-type set is scored without deriving tide")
    void parseBatchResponse_nullTideTypes_noTideDerived() {
        LocationEntity location = locationWithRegion(42L, "Castlerigg", "Lake District");
        location.setTideType(null);
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-42-2026-04-16-SUNRISE",
                "{\"rating\":4,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 70, 65, "X"), false));

        Optional<BatchSuccess> result = handler.parseBatchResponse(location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        assertThat(result.orElseThrow().result().rating()).isEqualTo(4);
        verifyNoInteractions(forecastDataAugmentor);
    }

    @Test
    @DisplayName("parseBatchResponse: a location with an empty tide-type set is scored without deriving tide")
    void parseBatchResponse_emptyTideTypes_noTideDerived() {
        LocationEntity location = locationWithRegion(42L, "Castlerigg", "Lake District");
        location.setTideType(java.util.Set.of());
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-42-2026-04-16-SUNRISE",
                "{\"rating\":4,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 70, 65, "X"), false));

        Optional<BatchSuccess> result = handler.parseBatchResponse(location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED));

        assertThat(result.orElseThrow().result().rating()).isEqualTo(4);
        verifyNoInteractions(forecastDataAugmentor);
    }

    // ── bluebell batch: failures and the dual-write gate ──────────────────────

    private static String bluebellJson() {
        return "{\"rating\":4,\"summary\":\"Bright still light.\",\"headline\":\"Soft light\"}";
    }

    @Test
    @DisplayName("parseBluebellBatchResponse: a parser failure yields empty and logs a PARSE_FAILED row")
    void parseBluebellBatchResponse_parserThrows_returnsEmptyAndLogsParseError() {
        LocationEntity location = woodlandBluebellLocation(53L, "Bluebell Wood", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(53L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "bb-53-2026-04-16-SUNRISE", "garbage", new TokenUsage(300, 80, 0, 900),
                EvaluationModel.HAIKU);
        when(parser.parseBluebellEvaluation("garbage", objectMapper))
                .thenThrow(new IllegalArgumentException("bad json"));

        Optional<BatchSuccess> result = handler.parseBluebellBatchResponse(location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_bb", BatchTriggerSource.SCHEDULED));

        assertThat(result).isEmpty();
        verify(jobRunService).logBatchResult(
                eq(99L), eq("msgbatch_bb"), eq("bb-53-2026-04-16-SUNRISE"),
                eq(new CallOutcome(false, "bad json", "parse_error")),
                eq(ModelUsage.batch(null, null, null)),
                eq(new TargetEvent(DATE, SUNRISE)), eq(null));
        verifyNoInteractions(forecastScoreWriter);
    }

    @Test
    @DisplayName("parseBluebellBatchResponse: a response with no rating is dropped, not defaulted")
    void parseBluebellBatchResponse_missingRating_returnsEmpty() {
        LocationEntity location = woodlandBluebellLocation(53L, "Bluebell Wood", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(53L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "bb-53-2026-04-16-SUNRISE", "{\"summary\":\"none\"}",
                new TokenUsage(300, 80, 0, 900), EvaluationModel.HAIKU);
        when(parser.parseBluebellEvaluation(outcome.rawText(), objectMapper))
                .thenReturn(new BluebellEvaluation(null, "none", null));

        assertThat(handler.parseBluebellBatchResponse(location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_bb", BatchTriggerSource.SCHEDULED))).isEmpty();
        // never(): no component row may be written at all, whatever its arguments.
        verify(forecastScoreWriter, never()).writeComponents(any(), any(), any(), anyList(), any());
    }

    @Test
    @DisplayName("parseBluebellBatchResponse: no context and no model still parses, with nothing logged")
    void parseBluebellBatchResponse_noContextNoModel_stillParses() {
        LocationEntity location = woodlandBluebellLocation(53L, "Bluebell Wood", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(53L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "bb-53-2026-04-16-SUNRISE", bluebellJson(), new TokenUsage(300, 80, 0, 900), null);
        when(parser.parseBluebellEvaluation(outcome.rawText(), objectMapper))
                .thenReturn(new BluebellEvaluation(4, "Bright still light.", "Soft light"));

        Optional<BatchSuccess> result =
                handler.parseBluebellBatchResponse(location, identity, outcome, null);

        assertThat(result.orElseThrow().result().rating()).isEqualTo(4);
        verifyNoInteractions(jobRunService);
    }

    @Test
    @DisplayName("parseBluebellBatchResponse: a location with no region files under its own name")
    void parseBluebellBatchResponse_noRegion_usesLocationName() {
        LocationEntity location = woodlandBluebellLocation(53L, "Bluebell Wood", "Lake District");
        location.setRegion(null);
        ForecastIdentity identity = new ForecastIdentity(53L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "bb-53-2026-04-16-SUNRISE", bluebellJson(), new TokenUsage(300, 80, 0, 900),
                EvaluationModel.HAIKU);
        when(parser.parseBluebellEvaluation(outcome.rawText(), objectMapper))
                .thenReturn(new BluebellEvaluation(4, "Bright still light.", "Soft light"));

        Optional<BatchSuccess> result = handler.parseBluebellBatchResponse(location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_bb", BatchTriggerSource.SCHEDULED));

        assertThat(result.orElseThrow().cacheKey()).isEqualTo("Bluebell Wood|2026-04-16|SUNRISE");
    }

    @Test
    @DisplayName("parseBluebellBatchResponse: a coastal site with a null tide-type set derives no tide")
    void parseBluebellBatchResponse_nullTideTypes_noTideDerived() {
        LocationEntity location = woodlandBluebellLocation(53L, "Bluebell Wood", "Lake District");
        location.setTideType(null);
        ForecastIdentity identity = new ForecastIdentity(53L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "bb-53-2026-04-16-SUNRISE", bluebellJson(), new TokenUsage(300, 80, 0, 900),
                EvaluationModel.HAIKU);
        when(parser.parseBluebellEvaluation(outcome.rawText(), objectMapper))
                .thenReturn(new BluebellEvaluation(4, "Bright still light.", "Soft light"));

        handler.parseBluebellBatchResponse(location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_bb", BatchTriggerSource.SCHEDULED));

        verifyNoInteractions(forecastDataAugmentor);
    }

    @Test
    @DisplayName("parseBluebellBatchResponse: a response reported superseded writes no forecast_score component")
    void parseBluebellBatchResponse_superseded_noComponentWrite() {
        LocationEntity location = woodlandBluebellLocation(53L, "Bluebell Wood", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(53L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "bb-53-2026-04-16-SUNRISE", bluebellJson(), new TokenUsage(300, 80, 0, 900),
                EvaluationModel.HAIKU);
        when(parser.parseBluebellEvaluation(outcome.rawText(), objectMapper))
                .thenReturn(new BluebellEvaluation(4, "Bright still light.", "Soft light"));
        Instant submittedAt = Instant.parse("2026-04-16T01:05:00Z");
        when(supersedingDispositionService.isSuperseded("Bluebell Wood", DATE, SUNRISE, submittedAt))
                .thenReturn(true);

        Optional<BatchSuccess> result = handler.parseBluebellBatchResponse(location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_bb", null, submittedAt, BatchTriggerSource.SCHEDULED));

        assertThat(result.orElseThrow().result().rating()).isEqualTo(4);
        // never(): a superseded response writes no component row, whatever its arguments.
        verify(forecastScoreWriter, never()).writeComponents(any(), any(), any(), anyList(), any());
    }

    @Test
    @DisplayName("parseBluebellBatchResponse: a failing component dual-write is isolated and logged at ERROR")
    void parseBluebellBatchResponse_dualWriteThrows_evaluationProceedsAndLogsError() {
        LocationEntity location = woodlandBluebellLocation(53L, "Bluebell Wood", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(53L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "bb-53-2026-04-16-SUNRISE", bluebellJson(), new TokenUsage(300, 80, 0, 900),
                EvaluationModel.HAIKU);
        when(parser.parseBluebellEvaluation(outcome.rawText(), objectMapper))
                .thenReturn(new BluebellEvaluation(4, "Bright still light.", "Soft light"));
        doThrow(new RuntimeException("DB down")).when(forecastScoreWriter)
                .writeComponents(eq(location), eq(DATE), eq(SUNRISE),
                        singleComponent(ForecastType.BLUEBELL, 4), eq(null));

        ch.qos.logback.classic.Logger logger = (ch.qos.logback.classic.Logger)
                LoggerFactory.getLogger(ForecastResultHandler.class);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        try {
            Optional<BatchSuccess> result = handler.parseBluebellBatchResponse(
                    location, identity, outcome,
                    ResultContext.forBatch(99L, "msgbatch_bb", BatchTriggerSource.SCHEDULED));

            assertThat(result.orElseThrow().result().rating()).isEqualTo(4);
            assertThat(appender.list).anyMatch(event -> event.getLevel() == Level.ERROR
                    && event.getFormattedMessage().contains("bluebell dual-write FAILED")
                    && event.getFormattedMessage().contains("Bluebell Wood"));
        } finally {
            logger.detachAppender(appender);
        }
    }

    // ── woodland batch: failures, absent context, the dual-write gate ──────────

    /** Matches a component list holding exactly one component of the given lane type and score. */
    private static List<ComponentScore> singleComponent(ForecastType type, int score) {
        return argThat(list -> list != null && list.size() == 1
                && list.get(0).type() == type && list.get(0).score() == score);
    }

    private static final String WOODLAND_ID = "wd-53-2026-04-16-SUNRISE";

    private static ClaudeBatchOutcome woodlandSuccess(EvaluationModel model) {
        return ClaudeBatchOutcome.success(WOODLAND_ID,
                "{\"rating\":5,\"summary\":\"Shafts.\",\"headline\":\"Beech light\"}",
                new TokenUsage(300, 80, 0, 900), model);
    }

    @Test
    @DisplayName("parseWoodlandBatchResponse: a failed outcome yields empty and logs the failure row")
    void parseWoodlandBatchResponse_failedOutcome_returnsEmpty() {
        LocationEntity location = canopyLocation(53L, "Bluebell Wood", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(53L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.failure(
                WOODLAND_ID, "expired", "expired", "request expired");

        Optional<BatchSuccess> result = handler.parseWoodlandBatchResponse(location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_wd", BatchTriggerSource.SCHEDULED));

        assertThat(result).isEmpty();
        verify(jobRunService).logBatchResult(
                eq(99L), eq("msgbatch_wd"), eq(WOODLAND_ID),
                eq(new CallOutcome(false, "request expired", "expired")),
                eq(ModelUsage.batch(null, null, null)),
                eq(new TargetEvent(DATE, SUNRISE)), eq(null));
        verifyNoInteractions(forecastScoreWriter);
    }

    @Test
    @DisplayName("parseWoodlandBatchResponse: a parser failure yields empty and logs a parse_error row")
    void parseWoodlandBatchResponse_parserThrows_returnsEmptyAndLogsParseError() {
        LocationEntity location = canopyLocation(53L, "Bluebell Wood", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(53L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                WOODLAND_ID, "garbage", new TokenUsage(300, 80, 0, 900), EvaluationModel.HAIKU);
        when(parser.parseWoodlandEvaluation("garbage", objectMapper))
                .thenThrow(new IllegalArgumentException("bad json"));

        Optional<BatchSuccess> result = handler.parseWoodlandBatchResponse(location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_wd", BatchTriggerSource.SCHEDULED));

        assertThat(result).isEmpty();
        verify(jobRunService).logBatchResult(
                eq(99L), eq("msgbatch_wd"), eq(WOODLAND_ID),
                eq(new CallOutcome(false, "bad json", "parse_error")),
                eq(ModelUsage.batch(null, null, null)),
                eq(new TargetEvent(DATE, SUNRISE)), eq(null));
    }

    @Test
    @DisplayName("parseWoodlandBatchResponse: no context and no model still parses, with nothing logged")
    void parseWoodlandBatchResponse_noContextNoModel_stillParses() {
        LocationEntity location = canopyLocation(53L, "Bluebell Wood", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(53L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = woodlandSuccess(null);
        when(parser.parseWoodlandEvaluation(outcome.rawText(), objectMapper))
                .thenReturn(new WoodlandEvaluation(5, "Shafts.", "Beech light"));

        Optional<BatchSuccess> result =
                handler.parseWoodlandBatchResponse(location, identity, outcome, null);

        assertThat(result.orElseThrow().result().rating()).isEqualTo(5);
        assertThat(result.get().result().submittedAt()).isNull();
        verifyNoInteractions(jobRunService);
    }

    @Test
    @DisplayName("parseWoodlandBatchResponse: a location with no region files under its own name")
    void parseWoodlandBatchResponse_noRegion_usesLocationName() {
        LocationEntity location = canopyLocation(53L, "Bluebell Wood", "Lake District");
        location.setRegion(null);
        ForecastIdentity identity = new ForecastIdentity(53L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = woodlandSuccess(EvaluationModel.HAIKU);
        when(parser.parseWoodlandEvaluation(outcome.rawText(), objectMapper))
                .thenReturn(new WoodlandEvaluation(5, "Shafts.", "Beech light"));

        Optional<BatchSuccess> result = handler.parseWoodlandBatchResponse(location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_wd", BatchTriggerSource.SCHEDULED));

        assertThat(result.orElseThrow().cacheKey()).isEqualTo("Bluebell Wood|2026-04-16|SUNRISE");
    }

    @Test
    @DisplayName("parseWoodlandBatchResponse: a response reported superseded writes no forecast_score component")
    void parseWoodlandBatchResponse_superseded_noComponentWrite() {
        LocationEntity location = canopyLocation(53L, "Bluebell Wood", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(53L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = woodlandSuccess(EvaluationModel.HAIKU);
        when(parser.parseWoodlandEvaluation(outcome.rawText(), objectMapper))
                .thenReturn(new WoodlandEvaluation(5, "Shafts.", "Beech light"));
        Instant submittedAt = Instant.parse("2026-04-16T01:05:00Z");
        when(supersedingDispositionService.isSuperseded("Bluebell Wood", DATE, SUNRISE, submittedAt))
                .thenReturn(true);

        Optional<BatchSuccess> result = handler.parseWoodlandBatchResponse(location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_wd", null, submittedAt, BatchTriggerSource.SCHEDULED));

        assertThat(result.orElseThrow().result().rating()).isEqualTo(5);
        // never(): a superseded response writes no component row, whatever its arguments.
        verify(forecastScoreWriter, never()).writeComponents(any(), any(), any(), anyList(), any());
    }

    @Test
    @DisplayName("parseWoodlandBatchResponse: a failing component dual-write is isolated and logged at ERROR")
    void parseWoodlandBatchResponse_dualWriteThrows_evaluationProceedsAndLogsError() {
        LocationEntity location = canopyLocation(53L, "Bluebell Wood", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(53L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = woodlandSuccess(EvaluationModel.HAIKU);
        when(parser.parseWoodlandEvaluation(outcome.rawText(), objectMapper))
                .thenReturn(new WoodlandEvaluation(5, "Shafts.", "Beech light"));
        doThrow(new RuntimeException("DB down")).when(forecastScoreWriter)
                .writeComponents(eq(location), eq(DATE), eq(SUNRISE),
                        singleComponent(ForecastType.WOODLAND, 5), eq(null));

        ch.qos.logback.classic.Logger logger = (ch.qos.logback.classic.Logger)
                LoggerFactory.getLogger(ForecastResultHandler.class);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        try {
            Optional<BatchSuccess> result = handler.parseWoodlandBatchResponse(
                    location, identity, outcome,
                    ResultContext.forBatch(99L, "msgbatch_wd", BatchTriggerSource.SCHEDULED));

            assertThat(result.orElseThrow().result().rating()).isEqualTo(5);
            assertThat(appender.list).anyMatch(event -> event.getLevel() == Level.ERROR
                    && event.getFormattedMessage().contains("woodland dual-write FAILED")
                    && event.getFormattedMessage().contains("Bluebell Wood"));
        } finally {
            logger.detachAppender(appender);
        }
    }

    private LocationEntity locationWithRegion(long id, String name, String regionName) {
        LocationEntity loc = new LocationEntity();
        loc.setId(id);
        loc.setName(name);
        RegionEntity region = new RegionEntity();
        region.setName(regionName);
        loc.setRegion(region);
        return loc;
    }

    private LocationEntity coastalLocation(long id, String name, String regionName) {
        LocationEntity loc = locationWithRegion(id, name, regionName);
        loc.setTideType(java.util.Set.of(TideType.HIGH));
        return loc;
    }

    private LocationEntity woodlandBluebellLocation(long id, String name, String regionName) {
        LocationEntity loc = locationWithRegion(id, name, regionName);
        loc.setLocationType(java.util.Set.of(LocationType.BLUEBELL));
        loc.setBluebellExposure(BluebellExposure.WOODLAND);
        return loc;
    }

    /** A coastal, OPEN_FELL-exposure bluebell site (e.g. Rannerdale Knotts, were it coastal). */
    private LocationEntity coastalOpenFellBluebellLocation(long id, String name, String regionName) {
        LocationEntity loc = locationWithRegion(id, name, regionName);
        loc.setTideType(java.util.Set.of(TideType.HIGH));
        loc.setLocationType(java.util.Set.of(LocationType.BLUEBELL));
        loc.setBluebellExposure(BluebellExposure.OPEN_FELL);
        return loc;
    }

    /**
     * A coastal, WOODLAND-exposure bluebell site — no production example today, but legal data.
     * Carries both {@link LocationType#WOODLAND} and {@link LocationType#BLUEBELL}, matching the
     * shape every real canopy site has (see {@link #canopyLocation}).
     */
    private LocationEntity coastalWoodlandBluebellLocation(long id, String name, String regionName) {
        LocationEntity loc = locationWithRegion(id, name, regionName);
        loc.setTideType(java.util.Set.of(TideType.HIGH));
        loc.setLocationType(java.util.Set.of(LocationType.WOODLAND, LocationType.BLUEBELL));
        loc.setBluebellExposure(BluebellExposure.WOODLAND);
        return loc;
    }

    /**
     * The production shape of a wood: typed WOODLAND <em>and</em> BLUEBELL, with no sky type. All
     * 15 real canopy sites look like this, which is why {@code isWoodlandOnly()} is true for them
     * and both canopy visitors apply.
     */
    private LocationEntity canopyLocation(long id, String name, String regionName) {
        LocationEntity loc = locationWithRegion(id, name, regionName);
        loc.setLocationType(java.util.Set.of(LocationType.WOODLAND, LocationType.BLUEBELL));
        loc.setBluebellExposure(BluebellExposure.WOODLAND);
        return loc;
    }

    /** Builds a {@link TideContext} with the given tight/widened alignment and lunar type. */
    private static TideContext tideContext(boolean tightAligned, boolean widenedAligned,
            LunarTideType lunar) {
        TideSnapshot snapshot = new TideSnapshot(
                TideState.HIGH, null, null, null, null,
                tightAligned, null, null, lunar, null, null, null);
        return new TideContext(snapshot, widenedAligned);
    }

    /** Matches batch-priced usage for the model with some token counts and the given diagnostics. */
    @Test
    @DisplayName("the sky lane hands the exact submission instant to the superseding check and stamps it on "
            + "the result")
    void parseBatchResponse_submissionInstant_reachesSupersedingCheckAndResult() {
        LocationEntity location = locationWithRegion(42L, "Castlerigg", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(42L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "fc-42-2026-04-16-SUNRISE",
                "{\"rating\":4,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"X\"}",
                new TokenUsage(500, 200, 0, 1000),
                EvaluationModel.HAIKU);
        when(parser.parseEvaluationWithMetadata(outcome.rawText(), objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 70, 65, "X"), false));
        Instant submittedAt = Instant.parse("2026-04-16T01:05:00Z");
        when(supersedingDispositionService.isSuperseded("Castlerigg", DATE, SUNRISE, submittedAt))
                .thenReturn(true);

        Optional<BatchSuccess> result = handler.parseBatchResponse(location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_x", null, submittedAt, BatchTriggerSource.SCHEDULED));

        assertThat(result.orElseThrow().result().submittedAt()).isEqualTo(submittedAt);
        verify(supersedingDispositionService).isSuperseded("Castlerigg", DATE, SUNRISE, submittedAt);
    }

    @Test
    @DisplayName("the bluebell lane hands the exact submission instant to the superseding check and stamps "
            + "it on the result")
    void parseBluebellBatchResponse_submissionInstant_reachesSupersedingCheckAndResult() {
        LocationEntity location = woodlandBluebellLocation(53L, "Bluebell Wood", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(53L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                "bb-53-2026-04-16-SUNRISE", bluebellJson(), new TokenUsage(300, 80, 0, 900),
                EvaluationModel.HAIKU);
        when(parser.parseBluebellEvaluation(outcome.rawText(), objectMapper))
                .thenReturn(new BluebellEvaluation(4, "Bright still light.", "Soft light"));
        Instant submittedAt = Instant.parse("2026-04-16T01:05:00Z");
        when(supersedingDispositionService.isSuperseded("Bluebell Wood", DATE, SUNRISE, submittedAt))
                .thenReturn(true);

        Optional<BatchSuccess> result = handler.parseBluebellBatchResponse(location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_bb", null, submittedAt, BatchTriggerSource.SCHEDULED));

        assertThat(result.orElseThrow().result().submittedAt()).isEqualTo(submittedAt);
        verify(supersedingDispositionService).isSuperseded("Bluebell Wood", DATE, SUNRISE, submittedAt);
    }

    @Test
    @DisplayName("the woodland lane hands the exact submission instant to the superseding check and stamps "
            + "it on the result")
    void parseWoodlandBatchResponse_submissionInstant_reachesSupersedingCheckAndResult() {
        LocationEntity location = canopyLocation(53L, "Bluebell Wood", "Lake District");
        ForecastIdentity identity = new ForecastIdentity(53L, DATE, SUNRISE, null);
        ClaudeBatchOutcome outcome = woodlandSuccess(EvaluationModel.HAIKU);
        when(parser.parseWoodlandEvaluation(outcome.rawText(), objectMapper))
                .thenReturn(new WoodlandEvaluation(5, "Shafts.", "Beech light"));
        Instant submittedAt = Instant.parse("2026-04-16T01:05:00Z");
        when(supersedingDispositionService.isSuperseded("Bluebell Wood", DATE, SUNRISE, submittedAt))
                .thenReturn(true);

        Optional<BatchSuccess> result = handler.parseWoodlandBatchResponse(location, identity, outcome,
                ResultContext.forBatch(99L, "msgbatch_wd", null, submittedAt, BatchTriggerSource.SCHEDULED));

        assertThat(result.orElseThrow().result().submittedAt()).isEqualTo(submittedAt);
        verify(supersedingDispositionService).isSuperseded("Bluebell Wood", DATE, SUNRISE, submittedAt);
    }

    private static ModelUsage batchUsage(EvaluationModel model, CacheDiagnostics diagnostics) {
        return argThat(u -> u != null && u.model() == model && u.tokenUsage() != null && u.batch()
                && diagnostics.equals(u.cacheDiagnostics()));
    }
}
