package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.config.AppBuild;
import com.gregochr.goldenhour.config.LowCloudBlendProperties;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.LowCloudBlendDetails;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.DirectionalCloudData;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.model.ForecastRequest;
import com.gregochr.goldenhour.model.LowCloudBlendRecord;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import com.gregochr.goldenhour.repository.ForecastEvaluationRepository;
import com.gregochr.goldenhour.service.evaluation.PromptBuilder;
import com.gregochr.goldenhour.service.evaluation.SlotAtmosphereWriter;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationEventPublisher;
import tools.jackson.databind.json.JsonMapper;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Set;

import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.AZIMUTH;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.LAT;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.LON;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.SUNSET;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.cells;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.flat;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.response;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.ArgumentMatchers.same;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The low-cloud blend through {@link ForecastService}: it is recorded on the row and changes nothing else.
 */
@ExtendWith(MockitoExtension.class)
class ForecastServiceLowCloudBlendTest {

    private static final LocalDate DATE = LocalDate.of(2030, 1, 15);
    private static final LocationEntity LOCATION = LocationEntity.builder()
            .id(1L).name("Bamburgh").lat(LAT).lon(LON).locationType(Set.of(LocationType.LANDSCAPE)).build();
    private static final ForecastDataAugmentor.SolarPoint SUN_POINT =
            new ForecastDataAugmentor.SolarPoint(LAT, LON, AZIMUTH, SUNSET);

    /** What one run produced, and what was handed to the collaborators along the way. */
    private record Run(ForecastPreEvalResult result, ForecastEvaluationEntity row, AtmosphericData[] stages,
            ForecastDataAugmentor augmentor, LowCloudBlendStep recorder, CloudPointCache cache) {

        /** What the last augmentation step returned. */
        AtmosphericData assembled() {
            return stages[stages.length - 1];
        }
    }

    private static AtmosphericData base(int met) {
        return TestAtmosphericData.builder().solarEventTime(SUNSET).targetType(TargetType.SUNSET)
                .directionalCloud(new DirectionalCloudData(met, 10, 10, 10, 10, 10, met)).build();
    }

    /**
     * Stubs every augmentor step to take the previous step's exact instance and the slot's exact values, and to
     * return its own new instance; {@code d[0]} is the fetched data.
     */
    private static AtmosphericData[] stubChain(ForecastDataAugmentor augmentor, CloudPointCache cache, int met) {
        AtmosphericData[] d = new AtmosphericData[9];
        for (int i = 0; i < d.length; i++) {
            d[i] = base(met);
        }
        when(augmentor.augmentWithDirectionalCloud(same(d[0]), eq(LAT), eq(LON), eq(AZIMUTH), eq(SUNSET),
                isNull(), same(cache))).thenReturn(d[1]);
        // The one wildcard: "now" is the wall clock. It is captured and compared where it matters.
        when(augmentor.augmentWithCloudApproach(same(d[1]), eq(SUN_POINT), any(LocalDateTime.class),
                isNull(), same(cache))).thenReturn(d[2]);
        when(augmentor.augmentWithTideData(same(d[2]),
                eq(new ForecastDataAugmentor.TideSlot(1L, SUNSET, LAT, LON, TargetType.SUNSET)),
                eq(Set.of()), isNull())).thenReturn(d[3]);
        when(augmentor.augmentWithLocationOrientation(same(d[3]), eq(LOCATION.getSolarEventType())))
                .thenReturn(d[4]);
        when(augmentor.augmentWithStormSurge(same(d[4]), eq(LOCATION.toCoastalParameters()), eq(1L),
                eq("Bamburgh"), isNull())).thenReturn(d[5]);
        when(augmentor.augmentWithInversionScore(same(d[5]), eq(LOCATION.getElevationMetres()),
                eq(LOCATION.isOverlooksWater()))).thenReturn(d[6]);
        when(augmentor.augmentWithValleyMist(same(d[6]), eq(LOCATION.isMistProne()))).thenReturn(d[7]);
        when(augmentor.augmentWithCoastalMist(same(d[7]), same(LOCATION), eq(DATE))).thenReturn(d[8]);
        return d;
    }

    /** Runs fetch and triage, then stores the row a submitted or stood-down slot stores. */
    private static Run run(String mode, int met) {
        LowCloudBlendProperties properties = new LowCloudBlendProperties();
        properties.setMode(mode);
        SolarService solar = mock(SolarService.class);
        when(solar.sunsetUtc(LAT, LON, DATE)).thenReturn(SUNSET);
        when(solar.sunsetAzimuthDeg(LAT, LON, DATE)).thenReturn(AZIMUTH);
        CloudPointCache cache = new CloudPointCache(cells(response(90, 40, 30, flat(30))));
        ForecastDataAugmentor augmentor = mock(ForecastDataAugmentor.class);
        AtmosphericData[] stages = stubChain(augmentor, cache, met);
        OpenMeteoService openMeteo = mock(OpenMeteoService.class);
        when(openMeteo.getAtmosphericDataWithResponse(
                eq(new ForecastRequest(LAT, LON, "Bamburgh", DATE, TargetType.SUNSET)), eq(SUNSET), isNull()))
                .thenReturn(new WeatherExtractionResult(stages[0], null, null));
        ForecastEvaluationRepository repository = mock(ForecastEvaluationRepository.class);
        when(repository.save(argThat((ForecastEvaluationEntity e) -> e != null && DATE.equals(e.getTargetDate()))))
                .thenAnswer(inv -> {
                    ForecastEvaluationEntity saved = inv.getArgument(0);
                    saved.setId(1L);
                    return saved;
                });
        LowCloudBlendStep recorder = spy(new LowCloudBlendStep(properties, new WeatherTriageEvaluator()));
        ForecastService service = new ForecastService(solar, openMeteo, augmentor, repository,
                mock(ApplicationEventPublisher.class), new WeatherTriageEvaluator(),
                mock(SlotAtmosphereWriter.class),
                Clock.fixed(Instant.parse("2030-01-15T09:00:00Z"), ZoneOffset.UTC), new AppBuild("v1.0.0"),
                recorder);

        ForecastPreEvalResult result = service.fetchWeatherAndTriage(LOCATION, DATE, TargetType.SUNSET,
                Set.of(), EvaluationModel.HAIKU, null, new PrefetchedInputs(null, cache, null, null));
        if (!result.triaged()) {
            service.persistPendingEvaluation(result);
        }
        ArgumentCaptor<ForecastEvaluationEntity> row = ArgumentCaptor.forClass(ForecastEvaluationEntity.class);
        verify(repository).save(row.capture());
        return new Run(result, row.getValue(), stages, augmentor, recorder, cache);
    }

    @Test
    @DisplayName("the blend is handed the assembled data, the slot's sun point, the approach's own now and cache")
    void blendIsHandedTheSlotsValues() {
        Run record = run("record", 20);

        ArgumentCaptor<LocalDateTime> now = ArgumentCaptor.forClass(LocalDateTime.class);
        verify(record.augmentor()).augmentWithCloudApproach(same(record.stages()[1]), eq(SUN_POINT),
                now.capture(), isNull(), same(record.cache()));
        verify(record.recorder()).apply(same(record.assembled()), same(LOCATION), eq(0), eq(SUN_POINT),
                same(now.getValue()), same(record.cache()));
    }

    @Test
    @DisplayName("record: a stood-down slot is still stood down with the same reason, and its row holds the blend")
    void stoodDownRow() {
        Run off = run("off", 85);
        Run record = run("record", 85);

        assertThat(record.result().triaged()).isTrue();
        assertThat(record.result().triageReason()).isEqualTo(off.result().triageReason());
        assertThat(record.result().triageCategory()).isEqualTo(off.result().triageCategory());
        assertThat(off.row().getLowCloudBlend()).isNull();
        LowCloudBlendDetails details = record.row().getLowCloudBlend();
        assertThat(details.getMetSolarLowCloud()).isEqualTo(85);
        assertThat(details.getBlendSolarLowCloud()).isEqualTo(LowCloudBlend.Tables.ONE_DAY.cone(30));
        assertThat(details.getBlendFarSolarLowCloud()).isEqualTo(LowCloudBlend.Tables.ONE_DAY.far(30));
        assertThat(details.getRescue()).isTrue();
        assertThat(record.row().getDirectionalCloud().getSolarLow()).isEqualTo(85);
    }

    @Test
    @DisplayName("record: a pending row holds the blend, with no rescue for a slot that was never refused")
    void pendingRow() {
        Run record = run("record", 20);

        assertThat(record.result().triaged()).isFalse();
        assertThat(record.row().getLowCloudBlend().getMetSolarLowCloud()).isEqualTo(20);
        assertThat(record.row().getLowCloudBlend().getRescue()).isFalse();
    }

    @Test
    @DisplayName("Claude's message is identical with and without the record")
    void promptUnchanged() {
        PromptBuilder promptBuilder = new PromptBuilder();
        AtmosphericData with = run("record", 20).result().atmosphericData();
        AtmosphericData without = run("off", 20).result().atmosphericData();

        assertThat(with.lowCloudBlend()).isNotNull();
        assertThat(without.lowCloudBlend()).isNull();
        assertThat(promptBuilder.buildUserMessage(with)).isEqualTo(promptBuilder.buildUserMessage(without));
    }

    @Test
    @DisplayName("the record is never serialised, by either Jackson")
    void neverSerialised() throws Exception {
        AtmosphericData data = base(85);
        AtmosphericData with = data.withLowCloudBlend(new LowCloudBlendRecord(85, 40, 30, true));
        com.fasterxml.jackson.databind.ObjectMapper jackson2 = new com.fasterxml.jackson.databind.ObjectMapper()
                .findAndRegisterModules();

        assertThat(jackson2.writeValueAsString(with)).isEqualTo(jackson2.writeValueAsString(data))
                .doesNotContain("lowCloudBlend");
        JsonMapper jackson3 = JsonMapper.builder().build();
        assertThat(jackson3.writeValueAsString(with)).isEqualTo(jackson3.writeValueAsString(data))
                .doesNotContain("lowCloudBlend");
        assertThat(jackson2.writeValueAsString(
                response(1, 2, 3, flat(4)).getHourly())).doesNotContain("blendLowCloud");
    }
}
