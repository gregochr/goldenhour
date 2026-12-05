package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.StormSurgeDetails;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.repository.ForecastEvaluationRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link EvaluationTopicReader}: DUST and STORM_SURGE from {@code forecast_evaluation}.
 */
@ExtendWith(MockitoExtension.class)
@DisplayName("EvaluationTopicReader")
class EvaluationTopicReaderTest {

    private static final LocalDate DATE = LocalDate.of(2027, 3, 5);
    private static final List<TargetType> EVENTS = List.of(TargetType.SUNRISE, TargetType.SUNSET);

    @Mock
    private ForecastEvaluationRepository forecastEvaluationRepository;

    private EvaluationTopicReader reader;

    @BeforeEach
    void setUp() {
        reader = new EvaluationTopicReader(forecastEvaluationRepository);
    }

    private static LocationEntity inRegion(long locationId, Long regionId) {
        RegionEntity region = regionId == null ? null
                : RegionEntity.builder().id(regionId).name("R" + regionId).build();
        return LocationEntity.builder().id(locationId).name("Loc " + locationId).region(region).build();
    }

    private static ForecastEvaluationEntity dustRow(LocationEntity location, String aod, String dust, String pm25) {
        return ForecastEvaluationEntity.builder().location(location)
                .aerosolOpticalDepth(aod == null ? null : new BigDecimal(aod))
                .dust(dust == null ? null : new BigDecimal(dust))
                .pm25(pm25 == null ? null : new BigDecimal(pm25))
                .build();
    }

    private static ForecastEvaluationEntity surgeRow(LocationEntity location, String risk, Double total) {
        return ForecastEvaluationEntity.builder().location(location)
                .surge(StormSurgeDetails.builder().riskLevel(risk).totalMetres(total).build()).build();
    }

    private void rows(ForecastEvaluationEntity... rows) {
        when(forecastEvaluationRepository.findByTargetDateAndTargetTypeIn(DATE, EVENTS)).thenReturn(List.of(rows));
    }

    @Test
    @DisplayName("no rows reads as two empty maps")
    void noRows_bothEmpty() {
        rows();

        EvaluationTopicReader.Readings readings = reader.read(DATE);

        assertThat(readings.dust()).isEmpty();
        assertThat(readings.surge()).isEmpty();
    }

    @Test
    @DisplayName("an AOD above 0.3 is dust: present, landed TRUE, intensity the AOD at its own scale")
    void dust_aodAboveThreshold_isPresent() {
        rows(dustRow(inRegion(10L, 1L), "0.31", null, null));

        TopicReading dust = reader.read(DATE).dust().get(1L);

        assertThat(dust.present()).isTrue();
        assertThat(dust.landedOnWindow()).isEqualTo(Boolean.TRUE);
        assertThat(dust.maxIntensity()).isEqualTo(new BigDecimal("0.31"));
    }

    @Test
    @DisplayName("an AOD of exactly 0.3 is not dust: logged absent with the AOD as intensity")
    void dust_aodAtThreshold_isMeasuredAbsence() {
        rows(dustRow(inRegion(10L, 1L), "0.30", null, null));

        TopicReading dust = reader.read(DATE).dust().get(1L);

        assertThat(dust.present()).isFalse();
        assertThat(dust.landedOnWindow()).isNull();
        assertThat(dust.maxIntensity()).isEqualTo(new BigDecimal("0.30"));
    }

    @Test
    @DisplayName("surface dust above 50 with no AOD is dust, and the intensity stays null")
    void dust_surfaceDustWithoutAod_isPresentWithNullIntensity() {
        rows(dustRow(inRegion(10L, 1L), null, "50.1", null));

        TopicReading dust = reader.read(DATE).dust().get(1L);

        assertThat(dust.present()).isTrue();
        assertThat(dust.maxIntensity()).isNull();
    }

    @Test
    @DisplayName("PM2.5 of 35 or more rules the row out as smoke, but the AOD is still the intensity")
    void dust_highPm25_isNotDust() {
        rows(dustRow(inRegion(10L, 1L), "0.90", null, "35"));

        TopicReading dust = reader.read(DATE).dust().get(1L);

        assertThat(dust.present()).isFalse();
        assertThat(dust.maxIntensity()).isEqualTo(new BigDecimal("0.90"));
    }

    @Test
    @DisplayName("a row with every aerosol column null is a measured absence with null intensity")
    void dust_allNull_isAbsentWithNullIntensity() {
        rows(dustRow(inRegion(10L, 1L), null, null, null));

        TopicReading dust = reader.read(DATE).dust().get(1L);

        assertThat(dust.present()).isFalse();
        assertThat(dust.maxIntensity()).isNull();
    }

    @Test
    @DisplayName("the region's intensity is its highest AOD across rows, in any order")
    void dust_intensityIsRegionMax() {
        LocationEntity location = inRegion(10L, 1L);
        rows(dustRow(location, "0.35", null, null), dustRow(location, "0.55", null, null),
                dustRow(location, "0.45", null, null));

        TopicReading dust = reader.read(DATE).dust().get(1L);

        assertThat(dust.maxIntensity()).isEqualTo(new BigDecimal("0.55"));
    }

    @Test
    @DisplayName("regions come out in the order the rows first mention them")
    void regions_keepFirstSeenOrder() {
        rows(dustRow(inRegion(20L, 2L), "0.1", null, null), dustRow(inRegion(10L, 1L), "0.1", null, null),
                dustRow(inRegion(21L, 2L), "0.1", null, null));

        assertThat(reader.read(DATE).dust().keySet()).containsExactly(2L, 1L);
    }

    @Test
    @DisplayName("a row with no location, a regionless location or a region with no id contributes to neither topic")
    void rowsWithoutRegionId_areSkipped() {
        ForecastEvaluationEntity noLocation = ForecastEvaluationEntity.builder()
                .aerosolOpticalDepth(new BigDecimal("0.9"))
                .surge(StormSurgeDetails.builder().riskLevel("HIGH").totalMetres(1.0).build()).build();
        LocationEntity regionIdless = LocationEntity.builder().id(11L).name("X")
                .region(RegionEntity.builder().name("Unsaved").build()).build();
        rows(noLocation, dustRow(inRegion(10L, null), "0.9", null, null), dustRow(regionIdless, "0.9", null, null));

        EvaluationTopicReader.Readings readings = reader.read(DATE);

        assertThat(readings.dust()).isEmpty();
        assertThat(readings.surge()).isEmpty();
    }

    @Test
    @DisplayName("a row with no surge makes a DUST entry and no STORM_SURGE entry")
    void surge_null_makesNoSurgeEntry() {
        rows(dustRow(inRegion(10L, 1L), "0.1", null, null));

        EvaluationTopicReader.Readings readings = reader.read(DATE);

        assertThat(readings.dust()).containsOnlyKeys(1L);
        assertThat(readings.surge()).isEmpty();
    }

    @Test
    @DisplayName("a HIGH surge is present and landed, with the total at Double's own BigDecimal form")
    void surge_high_isPresent() {
        rows(surgeRow(inRegion(10L, 1L), "HIGH", 0.72));

        TopicReading surge = reader.read(DATE).surge().get(1L);

        assertThat(surge.present()).isTrue();
        assertThat(surge.landedOnWindow()).isEqualTo(Boolean.TRUE);
        assertThat(surge.maxIntensity()).isEqualTo(new BigDecimal("0.72"));
    }

    @Test
    @DisplayName("a MODERATE surge is a measured absence carrying its total")
    void surge_moderate_isMeasuredAbsence() {
        rows(surgeRow(inRegion(10L, 1L), "MODERATE", 0.4));

        TopicReading surge = reader.read(DATE).surge().get(1L);

        assertThat(surge.present()).isFalse();
        assertThat(surge.landedOnWindow()).isNull();
        assertThat(surge.maxIntensity()).isEqualTo(new BigDecimal("0.4"));
    }

    @Test
    @DisplayName("a surge with no risk level and no total is a measured absence with null intensity")
    void surge_nullRiskAndTotal_isAbsentWithNullIntensity() {
        rows(surgeRow(inRegion(10L, 1L), null, null));

        TopicReading surge = reader.read(DATE).surge().get(1L);

        assertThat(surge.present()).isFalse();
        assertThat(surge.maxIntensity()).isNull();
    }

    @Test
    @DisplayName("the region's surge intensity is its highest total, and one HIGH row makes the region present")
    void surge_regionMaxAndAnyHigh() {
        LocationEntity location = inRegion(10L, 1L);
        rows(surgeRow(location, "LOW", 0.9), surgeRow(location, "HIGH", 0.3), surgeRow(location, "NONE", null));

        TopicReading surge = reader.read(DATE).surge().get(1L);

        assertThat(surge.present()).isTrue();
        assertThat(surge.maxIntensity()).isEqualTo(new BigDecimal("0.9"));
    }
}
