package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.SnowStateEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.SnowStateRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link SnowTopicReader}: SNOW from {@code snow_state}, grouped by the place's region.
 */
@ExtendWith(MockitoExtension.class)
@DisplayName("SnowTopicReader")
class SnowTopicReaderTest {

    private static final LocalDate DATE = LocalDate.of(2027, 3, 5);

    @Mock
    private LocationRepository locationRepository;

    @Mock
    private SnowStateRepository snowStateRepository;

    private SnowTopicReader reader;

    @BeforeEach
    void setUp() {
        reader = new SnowTopicReader(locationRepository, snowStateRepository);
    }

    private static LocationEntity place(Long id, Long regionId) {
        RegionEntity region = regionId == null ? null
                : RegionEntity.builder().id(regionId).name("R" + regionId).build();
        return LocationEntity.builder().id(id).name("Place " + id).region(region).build();
    }

    private static SnowStateEntity snow(String pointKey, TargetType event, Double waterMm) {
        return SnowStateEntity.builder().pointKey(pointKey).evaluationDate(DATE).eventType(event)
                .snowWaterMm(waterMm).build();
    }

    private void stub(List<LocationEntity> roster, SnowStateEntity... rows) {
        when(locationRepository.findAllByEnabledTrueOrderByNameAsc()).thenReturn(roster);
        when(snowStateRepository.findByEvaluationDateBetween(DATE, DATE)).thenReturn(List.of(rows));
    }

    @Test
    @DisplayName("no snow rows reads as an empty map")
    void noRows_isEmpty() {
        stub(List.of(place(10L, 1L)));

        assertThat(reader.read(DATE)).isEmpty();
    }

    @Test
    @DisplayName("3.0 mm of snow water is lying: present, landed, intensity in millimetres")
    void snowWaterAtLyingThreshold_isPresent() {
        stub(List.of(place(10L, 1L)), snow("loc:10", TargetType.SUNRISE, 3.0));

        TopicReading reading = reader.read(DATE).get(1L);

        assertThat(reading.present()).isTrue();
        assertThat(reading.landedOnWindow()).isEqualTo(Boolean.TRUE);
        assertThat(reading.maxIntensity()).isEqualTo(new BigDecimal("3.0"));
    }

    @Test
    @DisplayName("2.9 mm is not lying: a measured absence carrying the water")
    void snowWaterBelowLyingThreshold_isMeasuredAbsence() {
        stub(List.of(place(10L, 1L)), snow("loc:10", TargetType.SUNRISE, 2.9));

        TopicReading reading = reader.read(DATE).get(1L);

        assertThat(reading.present()).isFalse();
        assertThat(reading.landedOnWindow()).isNull();
        assertThat(reading.maxIntensity()).isEqualTo(new BigDecimal("2.9"));
    }

    @Test
    @DisplayName("a row with null snow water is a measured absence with null intensity")
    void nullSnowWater_isAbsentWithNullIntensity() {
        stub(List.of(place(10L, 1L)), snow("loc:10", TargetType.SUNRISE, null));

        TopicReading reading = reader.read(DATE).get(1L);

        assertThat(reading.present()).isFalse();
        assertThat(reading.maxIntensity()).isNull();
    }

    @Test
    @DisplayName("the region's intensity is its highest snow water across places, and one lying place makes it present")
    void regionMaxAcrossPlaces() {
        stub(List.of(place(10L, 1L), place(11L, 1L)),
                snow("loc:10", TargetType.SUNRISE, 1.25), snow("loc:11", TargetType.SUNRISE, 12.5));

        Map<Long, TopicReading> byRegion = reader.read(DATE);

        assertThat(byRegion.get(1L).present()).isTrue();
        assertThat(byRegion.get(1L).maxIntensity()).isEqualTo(new BigDecimal("12.5"));
    }

    @ParameterizedTest
    @EnumSource(value = TargetType.class, names = {"SUNSET", "HOURLY"})
    @DisplayName("only SUNRISE rows count")
    void nonSunriseRows_areSkipped(TargetType event) {
        stub(List.of(place(10L, 1L)), snow("loc:10", event, 20.0));

        assertThat(reader.read(DATE)).isEmpty();
    }

    @Test
    @DisplayName("a row with no event type is skipped")
    void nullEventType_isSkipped() {
        stub(List.of(place(10L, 1L)), snow("loc:10", null, 20.0));

        assertThat(reader.read(DATE)).isEmpty();
    }

    @Test
    @DisplayName("a summit row and a row for a place off the enabled roster are skipped")
    void unknownPoints_areSkipped() {
        stub(List.of(place(10L, 1L)), snow("summit:helvellyn", TargetType.SUNRISE, 30.0),
                snow("loc:99", TargetType.SUNRISE, 30.0));

        assertThat(reader.read(DATE)).isEmpty();
    }

    @Test
    @DisplayName("a place with no id never joins the roster, so its keyed row cannot match")
    void placeWithoutId_isNotIndexed() {
        stub(List.of(place(null, 1L)), snow("loc:null", TargetType.SUNRISE, 30.0));

        assertThat(reader.read(DATE)).isEmpty();
    }

    @Test
    @DisplayName("a place with no region or a region with no id is skipped")
    void placeWithoutRegionId_isSkipped() {
        stub(List.of(place(10L, null), place(11L, 5L)), snow("loc:10", TargetType.SUNRISE, 30.0));

        assertThat(reader.read(DATE)).isEmpty();
    }

    @Test
    @DisplayName("regions come out in the order the snow rows first mention them")
    void keepsFirstSeenOrder() {
        stub(List.of(place(10L, 1L), place(20L, 2L)),
                snow("loc:20", TargetType.SUNRISE, 1.0), snow("loc:10", TargetType.SUNRISE, 1.0));

        assertThat(reader.read(DATE).keySet()).containsExactly(2L, 1L);
    }
}
