package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.AuroraForecastResultEntity;
import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.SlotAtmosphereEntity;
import com.gregochr.goldenhour.entity.SnowStateEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.entity.TideExtremeType;
import com.gregochr.goldenhour.model.TideStats;
import com.gregochr.goldenhour.repository.AuroraForecastResultRepository;
import com.gregochr.goldenhour.repository.ForecastEvaluationRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.SlotAtmosphereRepository;
import com.gregochr.goldenhour.repository.SnowStateRepository;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link TopicReadings}: the AURORA and NLC readings it owns, and that each other method reads
 * from its own source.
 */
@ExtendWith(MockitoExtension.class)
@DisplayName("TopicReadings")
class TopicReadingsTest {

    private static final LocalDate DATE = LocalDate.of(2027, 3, 5);

    @Mock
    private ForecastEvaluationRepository forecastEvaluationRepository;

    @Mock
    private SlotAtmosphereRepository slotAtmosphereRepository;

    @Mock
    private SnowStateRepository snowStateRepository;

    @Mock
    private TideExtremeRepository tideExtremeRepository;

    @Mock
    private TideService tideService;

    @Mock
    private LunarPhaseService lunarPhaseService;

    @Mock
    private LocationRepository locationRepository;

    @Mock
    private AuroraForecastResultRepository auroraForecastResultRepository;

    @Mock
    private NlcClarityService nlcClarityService;

    @Mock
    private RegionService regionService;

    private TopicReadings readings;

    @BeforeEach
    void setUp() {
        readings = new TopicReadings(forecastEvaluationRepository, slotAtmosphereRepository, snowStateRepository,
                tideExtremeRepository, tideService, lunarPhaseService, locationRepository,
                auroraForecastResultRepository, nlcClarityService, regionService);
    }

    private static LocationEntity inRegion(long locationId, Long regionId) {
        RegionEntity region = regionId == null ? null
                : RegionEntity.builder().id(regionId).name("R" + regionId).build();
        return LocationEntity.builder().id(locationId).name("Loc " + locationId).region(region).build();
    }

    private static AuroraForecastResultEntity auroraRow(LocationEntity location, String level) {
        return AuroraForecastResultEntity.builder().location(location).forecastDate(DATE).alertLevel(level)
                .stars(3).build();
    }

    private void auroraRows(AuroraForecastResultEntity... rows) {
        when(auroraForecastResultRepository.findByForecastDateAndSimulatedFalseFetchingLocation(DATE))
                .thenReturn(List.of(rows));
    }

    // ------------------------------------------------------------------ aurora

    @Test
    @DisplayName("aurora: no stored result reads as an empty map, never a false presence")
    void aurora_noRows_isEmpty() {
        auroraRows();

        assertThat(readings.aurora(DATE)).isEmpty();
    }

    @ParameterizedTest
    @CsvSource({"QUIET,false", "MINOR,false", "MODERATE,true", "STRONG,true"})
    @DisplayName("aurora: present exactly for MODERATE and STRONG, with null intensity and null landed")
    void aurora_presentForAlertWorthyLevels(AlertLevel level, boolean expectedPresent) {
        auroraRows(auroraRow(inRegion(10L, 1L), level.name()));

        TopicReading reading = readings.aurora(DATE).get(1L);

        assertThat(reading.present()).isEqualTo(expectedPresent);
        assertThat(reading.maxIntensity()).isNull();
        assertThat(reading.landedOnWindow()).isNull();
    }

    @Test
    @DisplayName("aurora: the table above covers every AlertLevel, so a new level fails here, not silently absent")
    void aurora_tableCoversEveryAlertLevel() {
        assertThat(AlertLevel.values()).containsExactly(
                AlertLevel.QUIET, AlertLevel.MINOR, AlertLevel.MODERATE, AlertLevel.STRONG);
    }

    @Test
    @DisplayName("aurora: a null alert level and an unknown alert level are logged absent, not failed")
    void aurora_nullOrUnknownLevel_isAbsent() {
        auroraRows(auroraRow(inRegion(10L, 1L), null), auroraRow(inRegion(20L, 2L), "SEVERE"));

        Map<Long, TopicReading> byRegion = readings.aurora(DATE);

        assertThat(byRegion.get(1L).present()).isFalse();
        assertThat(byRegion.get(2L).present()).isFalse();
    }

    @Test
    @DisplayName("aurora: an alert-worthy row makes the region present whatever the other rows say")
    void aurora_oneAlertWorthyRow_makesRegionPresent() {
        LocationEntity location = inRegion(10L, 1L);
        auroraRows(auroraRow(location, "QUIET"), auroraRow(location, "STRONG"), auroraRow(location, "QUIET"));

        assertThat(readings.aurora(DATE).get(1L).present()).isTrue();
    }

    @Test
    @DisplayName("aurora: a row with no location, no region or no region id is skipped")
    void aurora_rowsWithoutRegionId_areSkipped() {
        auroraRows(auroraRow(null, "STRONG"), auroraRow(inRegion(10L, null), "STRONG"));

        assertThat(readings.aurora(DATE)).isEmpty();
    }

    // ------------------------------------------------------------------ nlc

    @Test
    @DisplayName("nlc: an empty roster reads as an empty map")
    void nlc_emptyRoster_isEmpty() {
        when(nlcClarityService.isNlcSeason(DATE)).thenReturn(true);
        when(regionService.findAll()).thenReturn(List.of());

        assertThat(readings.nlc(DATE)).isEmpty();
    }

    @Test
    @DisplayName("nlc: in season every region with an id is present, with null landed and null intensity, "
            + "in roster order")
    void nlc_inSeason_everyRegionPresent() {
        when(nlcClarityService.isNlcSeason(DATE)).thenReturn(true);
        when(regionService.findAll()).thenReturn(List.of(
                RegionEntity.builder().id(2L).name("Two").build(), RegionEntity.builder().id(1L).name("One").build()));

        Map<Long, TopicReading> byRegion = readings.nlc(DATE);

        assertThat(byRegion.keySet()).containsExactly(2L, 1L);
        assertThat(byRegion.get(2L).present()).isTrue();
        assertThat(byRegion.get(1L).present()).isTrue();
        assertThat(byRegion.get(1L).maxIntensity()).isNull();
        assertThat(byRegion.get(1L).landedOnWindow()).isNull();
    }

    @Test
    @DisplayName("nlc: out of season every region is a measured absence")
    void nlc_outOfSeason_everyRegionAbsent() {
        when(nlcClarityService.isNlcSeason(DATE)).thenReturn(false);
        when(regionService.findAll()).thenReturn(List.of(RegionEntity.builder().id(1L).name("One").build()));

        assertThat(readings.nlc(DATE).get(1L).present()).isFalse();
    }

    @Test
    @DisplayName("nlc: a region with no id is skipped")
    void nlc_regionWithoutId_isSkipped() {
        when(nlcClarityService.isNlcSeason(DATE)).thenReturn(true);
        when(regionService.findAll()).thenReturn(List.of(RegionEntity.builder().name("Unsaved").build()));

        assertThat(readings.nlc(DATE)).isEmpty();
    }

    // ------------------------------------------------------------------ delegation

    @Test
    @DisplayName("dustAndStormSurge reads forecast_evaluation for the two light windows")
    void dustAndStormSurge_readsEvaluationRows() {
        when(forecastEvaluationRepository.findByTargetDateAndTargetTypeIn(DATE,
                List.of(TargetType.SUNRISE, TargetType.SUNSET))).thenReturn(List.of(
                ForecastEvaluationEntity.builder().location(inRegion(10L, 1L))
                        .aerosolOpticalDepth(new BigDecimal("0.45")).build()));

        EvaluationTopicReader.Readings result = readings.dustAndStormSurge(DATE);

        assertThat(result.dust().get(1L).maxIntensity()).isEqualTo(new BigDecimal("0.45"));
        assertThat(result.surge()).isEmpty();
    }

    @Test
    @DisplayName("inversion and mist both read slot_atmosphere for the one date")
    void inversionAndMist_readSlotAtmosphere() {
        SlotAtmosphereEntity row = new SlotAtmosphereEntity();
        row.setLocation(inRegion(10L, 1L));
        row.setEventType(TargetType.SUNRISE);
        row.setInversionScored(true);
        row.setInversionScore(9.0);
        row.setMistScored(true);
        row.setMistScore(7.5);
        row.setMistPotential("LIKELY");
        when(slotAtmosphereRepository.findInDateRange(DATE, DATE)).thenReturn(List.of(row));

        assertThat(readings.inversion(DATE).get(1L).maxIntensity()).isEqualTo(new BigDecimal("9.0"));
        assertThat(readings.mist(DATE).get(1L).maxIntensity()).isEqualTo(new BigDecimal("7.5"));
    }

    @Test
    @DisplayName("snow reads the enabled roster and the point snowpack")
    void snow_readsSnowState() {
        when(locationRepository.findAllByEnabledTrueOrderByNameAsc()).thenReturn(List.of(inRegion(10L, 1L)));
        when(snowStateRepository.findByEvaluationDateBetween(DATE, DATE)).thenReturn(List.of(
                SnowStateEntity.builder().pointKey("loc:10").evaluationDate(DATE).eventType(TargetType.SUNRISE)
                        .snowWaterMm(5.5).build()));

        assertThat(readings.snow(DATE).get(1L).maxIntensity()).isEqualTo(new BigDecimal("5.5"));
    }

    @Test
    @DisplayName("tides reads the coastal roster, the extremes, the moon and each threshold")
    void tides_readsTideSources() {
        when(locationRepository.findCoastalLocations()).thenReturn(List.of(inRegion(10L, 1L)));
        when(tideExtremeRepository.findByLocationIdInAndTypeAndEventTimeBetweenOrderByEventTimeAsc(
                Set.of(10L), TideExtremeType.HIGH, LocalDateTime.of(2027, 3, 5, 0, 0),
                LocalDateTime.of(2027, 3, 6, 0, 0))).thenReturn(List.of(TideExtremeEntity.builder()
                .locationId(10L).type(TideExtremeType.HIGH).eventTime(LocalDateTime.of(2027, 3, 5, 6, 0))
                .heightMetres(new BigDecimal("5.0")).build()));
        when(lunarPhaseService.nearestSyzygyIsPerigean(DATE)).thenReturn(true);
        when(tideService.getTideStats(10L)).thenReturn(Optional.of(new TideStats(null, null, null, null, 700L,
                null, null, null, null, 0L, null, new BigDecimal("4.0"), null, 0L)));

        TideTopicReader.TideNight night = readings.tides(DATE).orElseThrow();

        assertThat(night.topicType()).isEqualTo("KING_TIDE");
        assertThat(night.byRegion().get(1L).maxIntensity().toPlainString()).isEqualTo("5.0");
    }
}
