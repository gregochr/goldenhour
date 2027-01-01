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
import com.gregochr.goldenhour.model.LowCloudBlendRecord;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import com.gregochr.goldenhour.repository.ForecastEvaluationRepository;
import com.gregochr.goldenhour.service.evaluation.PromptBuilder;
import com.gregochr.goldenhour.service.evaluation.SlotAtmosphereWriter;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;
import tools.jackson.databind.json.JsonMapper;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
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
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The low-cloud blend through {@link ForecastService}: it is recorded on the row and changes nothing else.
 */
class ForecastServiceLowCloudBlendTest {

    private static final LocalDate DATE = LocalDate.of(2030, 1, 15);
    private static final LocationEntity LOCATION = LocationEntity.builder()
            .id(1L).name("Bamburgh").lat(LAT).lon(LON).locationType(Set.of(LocationType.LANDSCAPE)).build();

    /** What one run produced. */
    private record Run(ForecastPreEvalResult result, ForecastEvaluationEntity row) {
    }

    private static AtmosphericData base(int met) {
        return TestAtmosphericData.builder().solarEventTime(SUNSET).targetType(TargetType.SUNSET)
                .directionalCloud(new DirectionalCloudData(met, 10, 10, 10, 10, 10, met)).build();
    }

    /** Runs fetch and triage, then stores the row a submitted or stood-down slot stores. */
    private static Run run(String mode, int met) {
        LowCloudBlendProperties properties = new LowCloudBlendProperties();
        properties.setMode(mode);
        SolarService solar = mock(SolarService.class);
        when(solar.sunsetUtc(LAT, LON, DATE)).thenReturn(SUNSET);
        when(solar.sunsetAzimuthDeg(LAT, LON, DATE)).thenReturn(AZIMUTH);
        OpenMeteoService openMeteo = mock(OpenMeteoService.class);
        AtmosphericData data = base(met);
        when(openMeteo.getAtmosphericDataWithResponse(any(), any(), any()))
                .thenReturn(new WeatherExtractionResult(data, null, null));
        ForecastDataAugmentor augmentor = mock(ForecastDataAugmentor.class);
        when(augmentor.augmentWithDirectionalCloud(any(), org.mockito.ArgumentMatchers.anyDouble(),
                org.mockito.ArgumentMatchers.anyDouble(), anyInt(), any(), any(), any())).thenReturn(data);
        when(augmentor.augmentWithCloudApproach(any(), any(), any(), any(), any())).thenReturn(data);
        when(augmentor.augmentWithTideData(any(), any(), any(), any())).thenReturn(data);
        when(augmentor.augmentWithLocationOrientation(any(), any())).thenReturn(data);
        when(augmentor.augmentWithStormSurge(any(), any(), any(), any(), any())).thenReturn(data);
        when(augmentor.augmentWithInversionScore(any(), any(), anyBoolean())).thenReturn(data);
        when(augmentor.augmentWithValleyMist(any(), anyBoolean())).thenReturn(data);
        when(augmentor.augmentWithCoastalMist(any(), any(), any())).thenReturn(data);
        ForecastEvaluationRepository repository = mock(ForecastEvaluationRepository.class);
        when(repository.save(any())).thenAnswer(inv -> {
            ForecastEvaluationEntity saved = inv.getArgument(0);
            saved.setId(1L);
            return saved;
        });
        ForecastService service = new ForecastService(solar, openMeteo, augmentor, repository,
                mock(ApplicationEventPublisher.class), new WeatherTriageEvaluator(),
                mock(SlotAtmosphereWriter.class),
                Clock.fixed(Instant.parse("2030-01-15T09:00:00Z"), ZoneOffset.UTC), new AppBuild("v1.0.0"),
                new LowCloudBlendRecorder(properties, new WeatherTriageEvaluator()));

        CloudPointCache cache = new CloudPointCache(cells(response(90, 40, 30, flat(30))));
        ForecastPreEvalResult result = service.fetchWeatherAndTriage(LOCATION, DATE, TargetType.SUNSET,
                Set.of(), EvaluationModel.HAIKU, null, new PrefetchedInputs(null, cache, null, null));
        if (!result.triaged()) {
            service.persistPendingEvaluation(result);
        }
        ArgumentCaptor<ForecastEvaluationEntity> row = ArgumentCaptor.forClass(ForecastEvaluationEntity.class);
        verify(repository).save(row.capture());
        return new Run(result, row.getValue());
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
        assertThat(details.getBlendSolarLowCloud()).isEqualTo(LowCloudBlend.viaConeTable(30));
        assertThat(details.getBlendFarSolarLowCloud()).isEqualTo(LowCloudBlend.viaFarTable(30));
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
