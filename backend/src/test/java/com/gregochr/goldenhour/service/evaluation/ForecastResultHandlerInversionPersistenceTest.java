package com.gregochr.goldenhour.service.evaluation;

import com.gregochr.goldenhour.service.LowCloudBlendRecorder;
import com.gregochr.goldenhour.config.LowCloudBlendProperties;
import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.config.AppBuild;
import com.gregochr.goldenhour.entity.BatchState;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.repository.ForecastEvaluationRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.SlotAtmosphereRepository;
import com.gregochr.goldenhour.service.BriefingEvaluationService;
import com.gregochr.goldenhour.service.ForecastDataAugmentor;
import com.gregochr.goldenhour.service.ForecastService;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.OpenMeteoService;
import com.gregochr.goldenhour.service.SolarService;
import com.gregochr.goldenhour.service.WeatherTriageEvaluator;
import com.gregochr.goldenhour.service.batch.BatchTriggerSource;
import com.gregochr.goldenhour.service.evaluation.ForecastResultHandler.ForecastIdentity;
import com.gregochr.goldenhour.service.evaluation.visitor.RatingCombiner;
import com.gregochr.goldenhour.service.evaluation.visitor.SkyVisitor;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;
import org.springframework.context.ApplicationEventPublisher;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/**
 * Round-trips a batch-scored row through real persistence: {@code ForecastService} writes the
 * {@code PENDING} row, {@code ForecastResultHandler} scores it, and every read is of a reloaded row.
 * Unit tests with a mocked repository cannot see that an all-null embeddable reloads as {@code null}.
 */
@DataJpaTest
class ForecastResultHandlerInversionPersistenceTest {

    private static final LocalDate DATE = LocalDate.of(2026, 4, 16);
    private static final Clock CLOCK =
            Clock.fixed(Instant.parse("2026-04-16T03:00:00Z"), ZoneOffset.UTC);
    private static final String REPLY_WITH_INVERSION =
            "{\"rating\":4,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"X\","
                    + "\"inversion_score\":8,\"inversion_potential\":\"MODERATE\"}";
    private static final String REPLY_WITHOUT_INVERSION =
            "{\"rating\":4,\"fiery_sky\":70,\"golden_hour\":65,\"summary\":\"X\"}";

    @Autowired
    private ForecastEvaluationRepository repository;

    @Autowired
    private LocationRepository locationRepository;

    @Autowired
    private TestEntityManager entityManager;

    private ForecastService forecastService;
    private ForecastResultHandler handler;

    @BeforeEach
    void setUp() {
        AppBuild appBuild = new AppBuild("v2.47.3");
        forecastService = new ForecastService(mock(SolarService.class), mock(OpenMeteoService.class),
                mock(ForecastDataAugmentor.class), repository, mock(ApplicationEventPublisher.class),
                mock(WeatherTriageEvaluator.class), mock(SlotAtmosphereWriter.class), CLOCK, appBuild,
                new LowCloudBlendRecorder(new LowCloudBlendProperties(), new WeatherTriageEvaluator()));
        ObjectMapper mapper = JsonMapper.builder().build();
        handler = new ForecastResultHandler(mock(BriefingEvaluationService.class),
                mock(JobRunService.class), mapper, new RatingCombiner(List.of(new SkyVisitor())),
                mock(ForecastDataAugmentor.class), mock(ForecastScoreWriter.class),
                new SunsetEvaluationParser(), repository,
                mock(SupersedingDispositionService.class), CLOCK, appBuild,
                new WeakScoresCap(new WeakScoresCapProperties(), mock(SlotAtmosphereRepository.class)));
    }

    @Test
    @DisplayName("The PENDING row of an eligible site reloads with a null inversion embeddable")
    void pendingRowOfEligibleSite_reloadsWithNullEmbeddable() {
        Long rowId = submit(location(200, true), 8.0);

        assertThat(reload(rowId).getInversion()).isNull();
    }

    @Test
    @DisplayName("Eligible site: Claude's inversion score and potential are stored on the scored row")
    void eligibleSite_storesClaudesInversion() {
        LocationEntity location = location(200, true);
        Long rowId = submit(location, 8.0);

        score(location, rowId, REPLY_WITH_INVERSION);

        ForecastEvaluationEntity row = reload(rowId);
        assertThat(row.getBatchState()).isEqualTo(BatchState.SCORED);
        assertThat(row.getInversion()).isNotNull();
        assertThat(row.getInversion().getScore()).isEqualTo(8);
        assertThat(row.getInversion().getPotential()).isEqualTo("MODERATE");
    }

    @ParameterizedTest(name = "elevation {0}, overlooks water {1}")
    @CsvSource(value = {"199, true", "500, false", "null, true"}, nullValues = "null")
    @DisplayName("Ineligible site: an inversion echo in Claude's reply is not stored")
    void ineligibleSite_dropsStrayEcho(Integer elevation, boolean overlooksWater) {
        LocationEntity location = location(elevation, overlooksWater);
        Long rowId = submit(location, null);

        score(location, rowId, REPLY_WITH_INVERSION);

        ForecastEvaluationEntity row = reload(rowId);
        assertThat(row.getBatchState()).isEqualTo(BatchState.SCORED);
        assertThat(row.getInversion()).isNull();
    }

    @Test
    @DisplayName("Eligible site, reply without inversion fields: columns null and the row still scored")
    void eligibleSite_replyWithoutInversion_isStillScored() {
        LocationEntity location = location(200, true);
        Long rowId = submit(location, 8.0);

        score(location, rowId, REPLY_WITHOUT_INVERSION);

        ForecastEvaluationEntity row = reload(rowId);
        assertThat(row.getBatchState()).isEqualTo(BatchState.SCORED);
        assertThat(row.getRating()).isEqualTo(4);
        assertThat(row.getInversion()).isNull();
    }

    private LocationEntity location(Integer elevation, boolean overlooksWater) {
        LocationEntity saved = locationRepository.save(LocationEntity.builder()
                .name("Viewpoint")
                .lat(54.6)
                .lon(-3.1)
                .elevationMetres(elevation)
                .overlooksWater(overlooksWater)
                .createdAt(LocalDateTime.of(2026, 1, 1, 0, 0))
                .build());
        flushAndClear();
        return locationRepository.findById(saved.getId()).orElseThrow();
    }

    private Long submit(LocationEntity location, Double inversionScore) {
        AtmosphericData data = TestAtmosphericData.builder().inversionScore(inversionScore).build();
        Long rowId = forecastService.persistPendingEvaluation(new ForecastPreEvalResult(false, null,
                data, location, DATE, TargetType.SUNRISE, LocalDateTime.of(2026, 4, 16, 5, 0), 70, 0,
                EvaluationModel.HAIKU, Set.of(), "Viewpoint|2026-04-16|SUNRISE", null));
        flushAndClear();
        return rowId;
    }

    private void score(LocationEntity location, Long rowId, String reply) {
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success("fc-1-2026-04-16-SUNRISE-r" + rowId,
                reply, new TokenUsage(500, 200, 0, 1000), EvaluationModel.HAIKU);
        assertThat(handler.parseBatchResponse(location,
                new ForecastIdentity(location.getId(), DATE, TargetType.SUNRISE, rowId), outcome,
                ResultContext.forBatch(99L, "msgbatch_x", BatchTriggerSource.SCHEDULED))).isPresent();
        flushAndClear();
    }

    private ForecastEvaluationEntity reload(Long rowId) {
        return repository.findById(rowId).orElseThrow();
    }

    private void flushAndClear() {
        entityManager.flush();
        entityManager.clear();
    }
}
