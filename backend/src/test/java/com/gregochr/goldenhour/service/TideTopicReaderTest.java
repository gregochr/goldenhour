package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.entity.TideExtremeType;
import com.gregochr.goldenhour.model.TideStats;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link TideTopicReader}: SPRING_TIDE and KING_TIDE per region, with the moon alone choosing
 * the label and the height test only choosing which dates qualify.
 */
@ExtendWith(MockitoExtension.class)
@DisplayName("TideTopicReader")
class TideTopicReaderTest {

    /** A GMT date: the UK day is exactly the UTC day. */
    private static final LocalDate GMT_DATE = LocalDate.of(2027, 3, 5);
    private static final LocalDateTime GMT_START = LocalDateTime.of(2027, 3, 5, 0, 0);
    private static final LocalDateTime GMT_END = LocalDateTime.of(2027, 3, 6, 0, 0);

    /** A BST date: the UK day runs 23:00 UTC the evening before to 23:00 UTC. */
    private static final LocalDate BST_DATE = LocalDate.of(2027, 7, 10);
    private static final LocalDateTime BST_START = LocalDateTime.of(2027, 7, 9, 23, 0);
    private static final LocalDateTime BST_END = LocalDateTime.of(2027, 7, 10, 23, 0);

    @Mock
    private LocationRepository locationRepository;

    @Mock
    private TideExtremeRepository tideExtremeRepository;

    @Mock
    private TideService tideService;

    @Mock
    private LunarPhaseService lunarPhaseService;

    private TideTopicReader reader;

    @BeforeEach
    void setUp() {
        reader = new TideTopicReader(locationRepository, tideExtremeRepository, tideService, lunarPhaseService);
    }

    private static LocationEntity coastal(Long id, Long regionId) {
        RegionEntity region = regionId == null ? null
                : RegionEntity.builder().id(regionId).name("R" + regionId).build();
        return LocationEntity.builder().id(id).name("Coast " + id).region(region).build();
    }

    private static TideExtremeEntity high(long locationId, LocalDateTime at, String metres) {
        return TideExtremeEntity.builder().locationId(locationId).type(TideExtremeType.HIGH).eventTime(at)
                .heightMetres(metres == null ? null : new BigDecimal(metres)).build();
    }

    private static TideStats thresholdOf(String springThreshold) {
        return new TideStats(null, null, null, null, 700L, null, null, null, null, 0L, null,
                springThreshold == null ? null : new BigDecimal(springThreshold), null, 0L);
    }

    private void extremes(Set<Long> ids, LocalDateTime start, LocalDateTime end, TideExtremeEntity... rows) {
        when(tideExtremeRepository.findByLocationIdInAndTypeAndEventTimeBetweenOrderByEventTimeAsc(
                ids, TideExtremeType.HIGH, start, end)).thenReturn(List.of(rows));
    }

    @Test
    @DisplayName("no coastal location reads as empty and asks nothing else: no extremes, no moon, no thresholds")
    void noCoastalLocations_isEmptyAndAsksNothing() {
        when(locationRepository.findCoastalLocations()).thenReturn(List.of());

        assertThat(reader.read(GMT_DATE)).isEmpty();

        verifyNoInteractions(tideExtremeRepository, lunarPhaseService, tideService);
    }

    @Test
    @DisplayName("coastal locations with no id never join the roster, so the night is empty")
    void coastalLocationsWithoutId_areDropped() {
        when(locationRepository.findCoastalLocations()).thenReturn(List.of(coastal(null, 1L)));

        assertThat(reader.read(GMT_DATE)).isEmpty();

        verifyNoInteractions(tideExtremeRepository, lunarPhaseService, tideService);
    }

    @Test
    @DisplayName("a high water above its spring threshold on a perigean date is KING_TIDE, present, "
            + "landed null, intensity the height")
    void perigeanDate_isKingTide() {
        when(locationRepository.findCoastalLocations()).thenReturn(List.of(coastal(10L, 1L)));
        extremes(Set.of(10L), GMT_START, GMT_END, high(10L, LocalDateTime.of(2027, 3, 5, 6, 0), "5.50"));
        when(lunarPhaseService.nearestSyzygyIsPerigean(GMT_DATE)).thenReturn(true);
        when(tideService.getTideStats(10L)).thenReturn(Optional.of(thresholdOf("4.0")));

        TideTopicReader.TideNight night = reader.read(GMT_DATE).orElseThrow();

        assertThat(night.topicType()).isEqualTo("KING_TIDE");
        TopicReading reading = night.byRegion().get(1L);
        assertThat(reading.present()).isTrue();
        assertThat(reading.landedOnWindow()).isNull();
        assertThat(reading.maxIntensity().toPlainString()).isEqualTo("5.5");
    }

    @Test
    @DisplayName("the same qualifying high water on a non-perigean date is SPRING_TIDE")
    void nonPerigeanDate_isSpringTide() {
        when(locationRepository.findCoastalLocations()).thenReturn(List.of(coastal(10L, 1L)));
        extremes(Set.of(10L), GMT_START, GMT_END, high(10L, LocalDateTime.of(2027, 3, 5, 6, 0), "5.50"));
        when(lunarPhaseService.nearestSyzygyIsPerigean(GMT_DATE)).thenReturn(false);
        when(tideService.getTideStats(10L)).thenReturn(Optional.of(thresholdOf("4.0")));

        TideTopicReader.TideNight night = reader.read(GMT_DATE).orElseThrow();

        assertThat(night.topicType()).isEqualTo("SPRING_TIDE");
        assertThat(night.byRegion().get(1L).present()).isTrue();
    }

    @Test
    @DisplayName("a night with coastal places but no qualifying water still carries its label and an empty map")
    void noQualifyingWater_isLabelledAndEmpty() {
        when(locationRepository.findCoastalLocations()).thenReturn(List.of(coastal(10L, 1L)));
        extremes(Set.of(10L), GMT_START, GMT_END);
        when(lunarPhaseService.nearestSyzygyIsPerigean(GMT_DATE)).thenReturn(true);

        TideTopicReader.TideNight night = reader.read(GMT_DATE).orElseThrow();

        assertThat(night.topicType()).isEqualTo("KING_TIDE");
        assertThat(night.byRegion()).isEmpty();
    }

    @Test
    @DisplayName("the query covers the whole UK day: 23:00 UTC to 23:00 UTC in summer, and only that day's "
            + "water counts")
    void summerDay_windowAndLocalDateFilter() {
        when(locationRepository.findCoastalLocations()).thenReturn(List.of(coastal(10L, 1L), coastal(11L, 2L)));
        extremes(Set.of(10L, 11L), BST_START, BST_END,
                // 23:30 UTC on the 9th is 00:30 on the 10th in London: it counts, at 6.1.
                high(10L, LocalDateTime.of(2027, 7, 9, 23, 30), "6.1"),
                // 23:00 UTC on the 10th is 00:00 on the 11th in London: not the 10th, skipped.
                high(11L, LocalDateTime.of(2027, 7, 10, 23, 0), "9.9"));
        when(lunarPhaseService.nearestSyzygyIsPerigean(BST_DATE)).thenReturn(false);
        when(tideService.getTideStats(10L)).thenReturn(Optional.of(thresholdOf("4.0")));

        TideTopicReader.TideNight night = reader.read(BST_DATE).orElseThrow();

        assertThat(night.byRegion()).containsOnlyKeys(1L);
        assertThat(night.byRegion().get(1L).maxIntensity().toPlainString()).isEqualTo("6.1");
        verify(tideService, never()).getTideStats(11L);
    }

    @Test
    @DisplayName("a high water with no height or no time is skipped")
    void extremesMissingHeightOrTime_areSkipped() {
        when(locationRepository.findCoastalLocations()).thenReturn(List.of(coastal(10L, 1L)));
        extremes(Set.of(10L), GMT_START, GMT_END,
                high(10L, LocalDateTime.of(2027, 3, 5, 6, 0), null),
                high(10L, null, "9.0"));
        when(lunarPhaseService.nearestSyzygyIsPerigean(GMT_DATE)).thenReturn(false);

        assertThat(reader.read(GMT_DATE).orElseThrow().byRegion()).isEmpty();
        verifyNoInteractions(tideService);
    }

    @Test
    @DisplayName("a location's day maximum is its highest high water, whichever order they arrive in")
    void dayMaximum_isHighestOfTheDay() {
        when(locationRepository.findCoastalLocations()).thenReturn(List.of(coastal(10L, 1L)));
        extremes(Set.of(10L), GMT_START, GMT_END,
                high(10L, LocalDateTime.of(2027, 3, 5, 5, 0), "4.8"),
                high(10L, LocalDateTime.of(2027, 3, 5, 17, 30), "5.2"),
                high(10L, LocalDateTime.of(2027, 3, 5, 18, 0), "4.1"));
        when(lunarPhaseService.nearestSyzygyIsPerigean(GMT_DATE)).thenReturn(false);
        when(tideService.getTideStats(10L)).thenReturn(Optional.of(thresholdOf("4.0")));

        assertThat(reader.read(GMT_DATE).orElseThrow().byRegion().get(1L).maxIntensity().toPlainString())
                .isEqualTo("5.2");
    }

    @Test
    @DisplayName("a high water exactly at the spring threshold does not qualify")
    void highAtThreshold_doesNotQualify() {
        when(locationRepository.findCoastalLocations()).thenReturn(List.of(coastal(10L, 1L)));
        extremes(Set.of(10L), GMT_START, GMT_END, high(10L, LocalDateTime.of(2027, 3, 5, 6, 0), "4.00"));
        when(lunarPhaseService.nearestSyzygyIsPerigean(GMT_DATE)).thenReturn(false);
        when(tideService.getTideStats(10L)).thenReturn(Optional.of(thresholdOf("4.0")));

        assertThat(reader.read(GMT_DATE).orElseThrow().byRegion()).isEmpty();
    }

    @Test
    @DisplayName("a location with no stats, or stats with no spring threshold, does not qualify")
    void missingStatsOrThreshold_doesNotQualify() {
        when(locationRepository.findCoastalLocations()).thenReturn(List.of(coastal(10L, 1L), coastal(11L, 2L)));
        extremes(Set.of(10L, 11L), GMT_START, GMT_END,
                high(10L, LocalDateTime.of(2027, 3, 5, 6, 0), "9.0"),
                high(11L, LocalDateTime.of(2027, 3, 5, 6, 0), "9.0"));
        when(lunarPhaseService.nearestSyzygyIsPerigean(GMT_DATE)).thenReturn(false);
        when(tideService.getTideStats(10L)).thenReturn(Optional.empty());
        when(tideService.getTideStats(11L)).thenReturn(Optional.of(thresholdOf(null)));

        assertThat(reader.read(GMT_DATE).orElseThrow().byRegion()).isEmpty();
    }

    @Test
    @DisplayName("a location with no region, or a region with no id, is skipped before its threshold is asked for")
    void locationWithoutRegionId_isSkippedWithoutThresholdLookup() {
        when(locationRepository.findCoastalLocations()).thenReturn(List.of(coastal(10L, null)));
        extremes(Set.of(10L), GMT_START, GMT_END, high(10L, LocalDateTime.of(2027, 3, 5, 6, 0), "9.0"));
        when(lunarPhaseService.nearestSyzygyIsPerigean(GMT_DATE)).thenReturn(false);

        assertThat(reader.read(GMT_DATE).orElseThrow().byRegion()).isEmpty();
        verifyNoInteractions(tideService);
    }

    @Test
    @DisplayName("two qualifying locations in one region make one reading holding the higher water")
    void twoLocationsOneRegion_keepTheHigher() {
        when(locationRepository.findCoastalLocations()).thenReturn(List.of(coastal(10L, 1L), coastal(11L, 1L)));
        extremes(Set.of(10L, 11L), GMT_START, GMT_END,
                high(10L, LocalDateTime.of(2027, 3, 5, 6, 0), "5.0"),
                high(11L, LocalDateTime.of(2027, 3, 5, 6, 0), "6.25"));
        when(lunarPhaseService.nearestSyzygyIsPerigean(GMT_DATE)).thenReturn(false);
        when(tideService.getTideStats(10L)).thenReturn(Optional.of(thresholdOf("4.0")));
        when(tideService.getTideStats(11L)).thenReturn(Optional.of(thresholdOf("4.0")));

        TideTopicReader.TideNight night = reader.read(GMT_DATE).orElseThrow();

        assertThat(night.byRegion()).containsOnlyKeys(1L);
        assertThat(night.byRegion().get(1L).maxIntensity().toPlainString()).isEqualTo("6.25");
    }

    @Test
    @DisplayName("only the moon picks the label: a huge non-perigean tide stays SPRING_TIDE")
    void hugeNonPerigeanTide_staysSpring() {
        when(locationRepository.findCoastalLocations()).thenReturn(List.of(coastal(10L, 1L)));
        extremes(Set.of(10L), GMT_START, GMT_END, high(10L, LocalDateTime.of(2027, 3, 5, 6, 0), "9.9"));
        when(lunarPhaseService.nearestSyzygyIsPerigean(GMT_DATE)).thenReturn(false);
        when(tideService.getTideStats(10L)).thenReturn(Optional.of(thresholdOf("4.0")));

        assertThat(reader.read(GMT_DATE).orElseThrow().topicType()).isEqualTo("SPRING_TIDE");
    }
}
