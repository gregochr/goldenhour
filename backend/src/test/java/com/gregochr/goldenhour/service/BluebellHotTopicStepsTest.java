package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.HotTopic;
import com.gregochr.goldenhour.model.SeasonalWindow;
import com.gregochr.goldenhour.model.SlotSignals;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDate;
import java.time.MonthDay;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Exact-value tests for the named steps {@link BluebellHotTopicStrategy#detect} is built from:
 * the freshness/score filter, the per-day grouping, the threshold gate, the region cut and the
 * detail string. Each runs through the three-argument {@code detect} with pre-supplied inputs.
 */
@ExtendWith(MockitoExtension.class)
class BluebellHotTopicStepsTest {

    private static final LocalDate DAY = LocalDate.of(2026, 4, 25);

    @Mock
    private SlotSignalReader slotSignalReader;

    @Mock
    private SolarEventFreshness freshness;

    private BluebellHotTopicStrategy strategy;

    @BeforeEach
    void setUp() {
        strategy = new BluebellHotTopicStrategy(slotSignalReader,
                new SeasonalWindow(MonthDay.of(4, 18), MonthDay.of(5, 18), "BLUEBELL"), freshness);
    }

    private static LocationEntity site(long id, String name, String regionName) {
        RegionEntity region = null;
        if (regionName != null) {
            region = new RegionEntity();
            region.setName(regionName);
        }
        return LocationEntity.builder().id(id).name(name).lat(54.0).lon(-3.0)
                .region(region).enabled(true).build();
    }

    private static SlotSignals row(LocationEntity loc, LocalDate date, TargetType event,
            Integer score, String summary) {
        return new SlotSignals(loc, date, event,
                new SlotSignals.Scores(null, null, score, summary), SlotSignals.Readings.EMPTY);
    }

    private void ahead(LocationEntity loc, LocalDate date, TargetType event, boolean value) {
        when(freshness.isAhead(loc, date, event)).thenReturn(value);
    }

    private List<HotTopic> run(LocalDate from, LocalDate to, SlotSignals... rows) {
        return strategy.detect(from, to,
                HotTopicInputs.ofSlotSignals(() -> List.of(rows)));
    }

    @Test
    @DisplayName("a composite without a bluebell score is never offered to the freshness check")
    void detect_nullBluebellScore_filteredBeforeFreshness() {
        LocationEntity a = site(1L, "Plain", "Lakes");
        LocationEntity b = site(2L, "Wood", "Lakes");
        ahead(b, DAY, TargetType.SUNRISE, true);

        List<HotTopic> topics = run(DAY, DAY,
                row(a, DAY, TargetType.SUNRISE, null, "ignored"),
                row(b, DAY, TargetType.SUNRISE, 3, null));

        assertThat(topics).hasSize(1);
        assertThat(topics.get(0).detail()).isEqualTo("today");
        assertThat(topics.get(0).locationNames()).containsExactly("Wood");
        verify(freshness, never()).isAhead(a, DAY, TargetType.SUNRISE);
    }

    @Test
    @DisplayName("only composites that survive the freshness check count towards the day")
    void detect_staleComposite_notCounted() {
        LocationEntity a = site(1L, "Stale", "Lakes");
        LocationEntity b = site(2L, "Fresh", "Dales");
        ahead(a, DAY, TargetType.SUNRISE, false);
        ahead(b, DAY, TargetType.SUNSET, true);

        List<HotTopic> topics = run(DAY, DAY,
                row(a, DAY, TargetType.SUNRISE, 5, "Stale one"),
                row(b, DAY, TargetType.SUNSET, 3, "Fresh one"));

        assertThat(topics).hasSize(1);
        assertThat(topics.get(0).detail()).isEqualTo("Fresh one today");
        assertThat(topics.get(0).regions()).containsExactly("Dales");
        assertThat(topics.get(0).priority()).isEqualTo(3);
    }

    @Test
    @DisplayName("sunrise and sunset composites of one site on one day take the higher rating")
    void detect_sameSiteBothEvents_takesHigher() {
        LocationEntity a = site(1L, "Wood", "Lakes");
        ahead(a, DAY, TargetType.SUNRISE, true);
        ahead(a, DAY, TargetType.SUNSET, true);

        List<HotTopic> topics = run(DAY, DAY,
                row(a, DAY, TargetType.SUNRISE, 3, "Low"),
                row(a, DAY, TargetType.SUNSET, 5, "High"));

        assertThat(topics).hasSize(1);
        assertThat(topics.get(0).detail()).isEqualTo("High today");
        assertThat(topics.get(0).priority()).isEqualTo(1);
    }

    @Test
    @DisplayName("a day whose best rating is 2 emits nothing while a day at 3 does")
    void detect_thresholdEdge_twoSkippedThreeEmitted() {
        LocationEntity a = site(1L, "Wood", "Lakes");
        LocalDate next = DAY.plusDays(1);
        ahead(a, DAY, TargetType.SUNRISE, true);
        ahead(a, next, TargetType.SUNRISE, true);

        List<HotTopic> topics = run(DAY, next,
                row(a, DAY, TargetType.SUNRISE, 2, "Weak"),
                row(a, next, TargetType.SUNRISE, 3, "Fair"));

        assertThat(topics).hasSize(1);
        assertThat(topics.get(0).date()).isEqualTo(next);
        assertThat(topics.get(0).detail()).isEqualTo("Fair tomorrow");
    }

    @Test
    @DisplayName("days with no composites and days outside the season are skipped, in date order")
    void detect_gapAndOutOfSeasonDays_skipped() {
        LocationEntity a = site(1L, "Wood", "Lakes");
        LocalDate first = LocalDate.of(2026, 5, 16);
        LocalDate outside = LocalDate.of(2026, 5, 20);
        ahead(a, first, TargetType.SUNRISE, true);
        ahead(a, outside, TargetType.SUNRISE, true);

        List<HotTopic> topics = run(first, outside,
                row(a, outside, TargetType.SUNRISE, 5, "Late"),
                row(a, first, TargetType.SUNRISE, 4, "Early"));

        assertThat(topics).extracting(HotTopic::date).containsExactly(first);
        assertThat(topics.get(0).detail()).isEqualTo("Early today");
    }

    @Test
    @DisplayName("regions are best-rating first, distinct, cut at two, and skip sites with no region")
    void detect_regionCut_orderedDistinctLimitedTwo() {
        LocationEntity a = site(1L, "A", "Dales");
        LocationEntity b = site(2L, "B", "Lakes");
        LocationEntity c = site(3L, "C", "Peaks");
        LocationEntity d = site(4L, "D", null);
        LocationEntity e = site(5L, "E", "Lakes");
        for (LocationEntity l : List.of(a, b, c, d, e)) {
            ahead(l, DAY, TargetType.SUNRISE, true);
        }

        List<HotTopic> topics = run(DAY, DAY,
                row(a, DAY, TargetType.SUNRISE, 3, null),
                row(b, DAY, TargetType.SUNRISE, 5, null),
                row(c, DAY, TargetType.SUNRISE, 3, null),
                row(d, DAY, TargetType.SUNRISE, 4, null),
                row(e, DAY, TargetType.SUNRISE, 4, null));

        assertThat(topics.get(0).regions()).containsExactly("Lakes", "Dales");
        assertThat(topics.get(0).locationNames()).containsExactly("B", "E", "A");
    }

    @Test
    @DisplayName("a null site location contributes no region and no detail rows but still counts for the best")
    void detect_nullLocation_noRegion() {
        LocationEntity a = site(1L, "A", "Lakes");
        ahead(a, DAY, TargetType.SUNRISE, true);
        ahead(null, DAY, TargetType.SUNRISE, true);

        List<HotTopic> topics = run(DAY, DAY,
                row(null, DAY, TargetType.SUNRISE, 5, "Orphan"),
                row(a, DAY, TargetType.SUNRISE, 3, "Mine"));

        assertThat(topics).hasSize(1);
        assertThat(topics.get(0).detail()).isEqualTo("Orphan today");
        assertThat(topics.get(0).regions()).containsExactly("Lakes");
        assertThat(topics.get(0).locationNames()).containsExactly("A");
    }

    @Test
    @DisplayName("an empty slot-signal list yields an empty result")
    void detect_emptyInputs_empty() {
        assertThat(run(DAY, DAY)).isEmpty();
    }
}
