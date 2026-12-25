package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LunarTideType;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingEventSummary;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.ExpandedHotTopicDetail;
import com.gregochr.goldenhour.model.ExpandedHotTopicDetail.LocationEntry;
import com.gregochr.goldenhour.model.ExpandedHotTopicDetail.RegionGroup;
import com.gregochr.goldenhour.model.ExpandedHotTopicDetail.TideLocationMetrics;
import com.gregochr.goldenhour.model.ExpandedHotTopicDetail.TideMetrics;
import com.gregochr.goldenhour.model.HotTopic;
import com.gregochr.goldenhour.model.HotTopicFact;
import com.gregochr.goldenhour.model.TideRunDay;
import com.gregochr.goldenhour.model.Verdict;
import com.gregochr.goldenhour.repository.LocationRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Golden topics for {@link KingTideHotTopicStrategy} and {@link SpringTideHotTopicStrategy}: every
 * field of every card, the order of the collaborator calls, and what a failed read does.
 */
@ExtendWith(MockitoExtension.class)
class TideHotTopicGoldenTest {

    private static final LocalDate D0 = LocalDate.of(2026, 8, 10);
    private static final LocalDate D1 = D0.plusDays(1);
    private static final LocalDate D2 = D0.plusDays(2);
    private static final LocalDate D3 = D0.plusDays(3);
    private static final LocalDate D4 = D0.plusDays(4);

    private static final String KING_DESCRIPTION =
            "King tides occur when a new or full moon coincides with the moon's closest approach to"
                    + " Earth, producing exceptionally large tidal ranges. Only happens 5\u201310 times per"
                    + " year \u2014 rare dramatic foreground at coastal locations.";
    private static final String SPRING_DESCRIPTION =
            "Spring tides happen around each new and full moon, producing the biggest tidal ranges."
                    + " Higher water at coastal locations means more dramatic foreground and wave action.";

    private static final HotTopicFact FACT = HotTopicFact.metric("high water", "5.0 m");

    @Mock
    private BriefingService briefingService;
    @Mock
    private LocationRepository locationRepository;
    @Mock
    private SolarEventFreshness freshness;
    @Mock
    private CoastalTideFactsBuilder factsBuilder;
    @Mock
    private TideRunBuilder runBuilder;
    @Mock
    private TideRunExtent runExtent;
    @Mock
    private LunarPhaseService lunar;

    private KingTideHotTopicStrategy king;
    private SpringTideHotTopicStrategy spring;

    private final RegionEntity yorkshire = region("Yorkshire");
    private final RegionEntity northumberland = region("Northumberland");
    private final LocationEntity zennor = location(1L, "Zennor", yorkshire,
            new LinkedHashSet<>(List.of(TideType.LOW, TideType.HIGH)));
    private final LocationEntity alnmouth = location(2L, "Alnmouth", yorkshire, Set.of());
    private final LocationEntity bamburgh = location(3L, "Bamburgh", northumberland, null);
    private final LocationEntity craster = location(4L, "Craster", null, Set.of(TideType.MID));
    /** Roster order is deliberately unsorted: the first location times the solar events. */
    private final List<LocationEntity> roster = List.of(zennor, alnmouth, bamburgh, craster);

    @BeforeEach
    void setUp() {
        king = new KingTideHotTopicStrategy(briefingService, locationRepository, freshness,
                factsBuilder, runBuilder, runExtent, lunar);
        spring = new SpringTideHotTopicStrategy(briefingService, locationRepository, freshness,
                factsBuilder, runBuilder, runExtent, lunar);
    }

    // ── Golden topics ────────────────────────────────────────────────────────

    @Test
    @DisplayName("a king run: by the moon with a small range, and a lagging day of big water")
    void king_goldenTopics() {
        BriefingDay moon = day(D0, tide(LunarTideType.KING_TIDE, false, "New Moon"));
        BriefingDay lagging = day(D1, tide(LunarTideType.REGULAR_TIDE, true, "Waxing Crescent"));
        cached(lagging, moon);
        perigean(true, D0, D1);
        coastal(roster);
        TideRunDay sunrise = row("sunrise", 47, 0);
        TideRunDay unaligned = row(null, 0, 0);
        built(true, List.of(D0, D1), Map.of(D0, sunrise, D1, unaligned));
        extent(true, List.of(D0, D1), D0, D4, new TideRunExtent.Extent(D0.minusDays(2), D3));
        ahead(D0, true, true);
        ahead(D1, true, true);
        science(true, moon);
        noScience(true, lagging);

        List<HotTopic> topics = king.detect(D0, D4);

        assertThat(topics).containsExactly(
                topic("KING_TIDE", D0, "tide aligned with sunrise at 4 of 4 coastal locations",
                        "New Moon", 47, 0)
                        .withScience(List.of(FACT), "note")
                        .withTideRun(sunrise.withRunExtent(D0.minusDays(2), D3)),
                topic("KING_TIDE", D1,
                        "no tide alignment \u2014 but exceptional coastal foreground \u00b7 4 coastal locations",
                        "Waxing Crescent", 0, 0)
                        .withTideRun(unaligned.withRunExtent(D0.minusDays(2), D3)));
    }

    @Test
    @DisplayName("a spring run: moon alone, height alone, and days either side of the window")
    void spring_goldenTopics() {
        BriefingDay before = day(D0.minusDays(1), tide(LunarTideType.SPRING_TIDE, true, "Full Moon"));
        BriefingDay moon = day(D0, tide(LunarTideType.SPRING_TIDE, false, "Full Moon"));
        BriefingDay quiet = day(D1, tide(LunarTideType.REGULAR_TIDE, false, "Waning"));
        BriefingDay height = unregioned(D2, tide(LunarTideType.REGULAR_TIDE, true, "Waning Gibbous"));
        BriefingDay p95 = day(D3, new BriefingSlot.TideInfo("HIGH", true, null, null, true, false,
                LunarTideType.SPRING_TIDE, null, false));
        BriefingDay after = day(D4, tide(LunarTideType.SPRING_TIDE, true, "Full Moon"));
        cached(after, p95, height, quiet, moon, before);
        perigean(false, D0, D2, D3);
        coastal(roster);
        TideRunDay sunset = row("sunset", 0, 2);
        TideRunDay silentSunrise = row("sunrise", 0, 0);
        built(false, List.of(D0, D2, D3), Map.of(D0, sunset, D3, silentSunrise));
        extent(false, List.of(D0, D2, D3), D0, D3, null);
        ahead(D0, true, true);
        ahead(D2, true, true);
        ahead(D3, true, true);
        noScience(false, moon);
        science(false, height);
        noScience(false, p95);

        List<HotTopic> topics = spring.detect(D0, D3);

        assertThat(topics).containsExactly(
                topic("SPRING_TIDE", D0, "tide aligned with sunset at 2 of 4 coastal locations",
                        "Full Moon", 0, 2).withTideRun(sunset),
                topic("SPRING_TIDE", D2, "4 coastal locations", "Waning Gibbous", 0, 0)
                        .withScience(List.of(FACT), "note"),
                topic("SPRING_TIDE", D3, "tide aligned with sunrise \u00b7 4 coastal locations",
                        null, 0, 0).withTideRun(silentSunrise));
    }

    @Test
    @DisplayName("one aligned location of one is singular, and an unaligned spring day keeps its own words")
    void spring_singularAndUnalignedWords() {
        BriefingDay first = day(D0, tide(LunarTideType.SPRING_TIDE, false, "New Moon"));
        BriefingDay second = day(D1, tide(LunarTideType.SPRING_TIDE, false, "New Moon"));
        cached(first, second);
        perigean(false, D0, D1);
        coastal(List.of(zennor));
        built(false, List.of(D0, D1), List.of(zennor), Map.of(D0, row("sunrise", 1, 0), D1, row(null, 0, 0)));
        when(runExtent.extentOf(List.of(D0, D1), false, D0, D1, List.of(zennor))).thenReturn(null);
        ahead(D0, true, true);
        ahead(D1, true, true);
        noScience(false, List.of(zennor), first);
        noScience(false, List.of(zennor), second);

        List<HotTopic> topics = spring.detect(D0, D1);

        assertThat(topics).extracting(HotTopic::detail).containsExactly(
                "tide aligned with sunrise at 1 of 1 coastal location",
                "no sunrise or sunset alignment, but good coastal foreground \u00b7 1 coastal location");
        assertThat(topics).extracting(HotTopic::liteDetail)
                .containsExactly("1 coastal location", "1 coastal location");
    }

    @Test
    @DisplayName("an alignment already passed says so, in each strategy's own words, and drops its count")
    void passedAlignmentWords() {
        BriefingDay kingDay = day(D0, tide(LunarTideType.KING_TIDE, false, "New Moon"));
        BriefingDay springDay = day(D1, tide(LunarTideType.SPRING_TIDE, false, "Full Moon"));
        cached(kingDay, springDay);
        perigean(true, D0);
        perigean(false, D1);
        coastal(roster);
        TideRunDay kingRow = row("sunrise", 3, 2);
        TideRunDay springRow = row("sunset", 3, 2);
        built(true, List.of(D0), Map.of(D0, kingRow));
        built(false, List.of(D1), Map.of(D1, springRow));
        extent(true, List.of(D0), D0, D1, null);
        extent(false, List.of(D1), D0, D1, null);
        ahead(D0, false, true);
        ahead(D1, true, false);
        noScience(true, kingDay);
        noScience(false, springDay);

        HotTopic kingTopic = king.detect(D0, D1).get(0);
        HotTopic springTopic = spring.detect(D0, D1).get(0);

        assertThat(kingTopic).isEqualTo(topic("KING_TIDE", D0,
                "tide alignment already passed \u2014 but exceptional coastal foreground \u00b7 "
                        + "4 coastal locations", "New Moon", null, 2).withTideRun(kingRow));
        assertThat(springTopic).isEqualTo(topic("SPRING_TIDE", D1,
                "tide alignment already passed, but good coastal foreground \u00b7 4 coastal locations",
                "Full Moon", 3, null).withTideRun(springRow));
    }

    @Test
    @DisplayName("a day whose slots say both king and spring is named by the run's moon, never the slot")
    void dayThatIsBoth_namedByTheRunOnly() {
        BriefingDay both = new BriefingDay(D0, List.of(event(TargetType.SUNRISE,
                List.of(briefingRegion(slot(tide(LunarTideType.SPRING_TIDE, true, "First")),
                        slot(tide(LunarTideType.KING_TIDE, true, "Second")))), List.of())));
        oneSpringDay(both);

        assertThat(king.detect(D0, D0)).isEmpty();
        assertThat(spring.detect(D0, D0))
                .containsExactly(topic("SPRING_TIDE", D0, "4 coastal locations", "First", null, null));
    }

    @Test
    @DisplayName("a slot marked king on a run that is not perigean is a spring day")
    void kingMarkedSlotOnNonPerigeanRun_isSpring() {
        BriefingDay marked = day(D0, tide(LunarTideType.KING_TIDE, false, "New Moon"));
        oneSpringDay(marked);

        assertThat(spring.detect(D0, D0))
                .containsExactly(topic("SPRING_TIDE", D0, "4 coastal locations", "New Moon", null, null));
    }

    @Test
    @DisplayName("the moon phase comes from the first tidal slot: sunrise unregioned before any sunset region")
    void lunarPhaseFromFirstTidalSlot() {
        BriefingDay day = new BriefingDay(D0, List.of(
                event(TargetType.SUNRISE,
                        List.of(briefingRegion(slot(null), slot(tide(LunarTideType.REGULAR_TIDE, false, "No")))),
                        List.of(slot(tide(LunarTideType.REGULAR_TIDE, true, "Unregioned")))),
                event(TargetType.SUNSET,
                        List.of(briefingRegion(slot(tide(LunarTideType.KING_TIDE, false, "Sunset")))),
                        List.of())));
        cached(day);
        perigean(true, D0);
        coastal(roster);
        built(true, List.of(D0), Map.of());
        extent(true, List.of(D0), D0, D0, null);
        ahead(D0, true, true);
        noScience(true, day);

        assertThat(king.detect(D0, D0)).extracting(t -> t.expandedDetail().tideMetrics().lunarPhase())
                .containsExactly("Unregioned");
    }

    @Test
    @DisplayName("an aligned event that is not the sunrise is timed against the sunset")
    void unknownAlignedEventIsTimedAsSunset() {
        TideRunDay odd = row("dawn", 1, 1);

        assertThat(KingTideHotTopicStrategy.alignmentInfo(odd, Set.of(TargetType.SUNRISE), "no", "passed", 2))
                .isEqualTo(new KingTideHotTopicStrategy.Alignment("passed", false));
        assertThat(KingTideHotTopicStrategy.alignmentInfo(odd, Set.of(TargetType.SUNSET), "no", "passed", 2))
                .isEqualTo(new KingTideHotTopicStrategy.Alignment(
                        "tide aligned with dawn at 1 of 2 coastal locations", true));
    }

    // ── Rosters ──────────────────────────────────────────────────────────────

    @Test
    @DisplayName("with no coastal location both events count as ahead and every group is empty")
    void noCoastalLocations() {
        BriefingDay day = day(D0, tide(LunarTideType.KING_TIDE, false, "New Moon"));
        cached(day);
        perigean(true, D0);
        coastal(List.of());
        TideRunDay sunrise = row("sunrise", 3, 5);
        built(true, List.of(D0), List.of(), Map.of(D0, sunrise));
        when(runExtent.extentOf(List.of(D0), true, D0, D0, List.of())).thenReturn(null);
        noScience(true, List.of(), day);

        assertThat(king.detect(D0, D0)).containsExactly(new HotTopic("KING_TIDE", "King tide",
                "tide aligned with sunrise \u00b7 0 coastal locations", D0, 1, null, List.of(),
                KING_DESCRIPTION, new ExpandedHotTopicDetail(List.of(), null,
                        new TideMetrics("King tide", "New Moon", 3, 5)))
                .withLiteDetail("0 coastal locations").withTideRun(sunrise));
        verifyNoInteractions(freshness);
    }

    @Test
    @DisplayName("a disabled location the roster still returns is counted: the strategy filters nothing")
    void disabledLocationInRosterIsNotFiltered() {
        LocationEntity disabled = location(9L, "Alnmouth", yorkshire, Set.of());
        disabled.setEnabled(false);
        BriefingDay day = day(D0, tide(LunarTideType.SPRING_TIDE, false, "New Moon"));
        cached(day);
        perigean(false, D0);
        coastal(List.of(disabled));
        built(false, List.of(D0), List.of(disabled), Map.of());
        when(runExtent.extentOf(List.of(D0), false, D0, D0, List.of(disabled))).thenReturn(null);
        when(freshness.isAhead(disabled, D0, TargetType.SUNRISE)).thenReturn(true);
        when(freshness.isAhead(disabled, D0, TargetType.SUNSET)).thenReturn(true);
        noScience(false, List.of(disabled), day);

        List<HotTopic> topics = spring.detect(D0, D0);

        assertThat(topics).extracting(HotTopic::detail).containsExactly("1 coastal location");
        assertThat(topics.get(0).expandedDetail().regionGroups()).containsExactly(
                new RegionGroup("Yorkshire", null, null, null, List.of(entry("Alnmouth", null))));
    }

    @Test
    @DisplayName("a region with no name is an error, raised after the run is built and before the facts")
    void nullRegionName_throws() {
        LocationEntity nameless = location(9L, "Nameless", region(null), Set.of());
        BriefingDay day = day(D0, tide(LunarTideType.KING_TIDE, false, "New Moon"));
        cached(day);
        perigean(true, D0);
        coastal(List.of(nameless));
        built(true, List.of(D0), List.of(nameless), Map.of());
        when(runExtent.extentOf(List.of(D0), true, D0, D0, List.of(nameless))).thenReturn(null);
        when(freshness.isAhead(nameless, D0, TargetType.SUNRISE)).thenReturn(true);
        when(freshness.isAhead(nameless, D0, TargetType.SUNSET)).thenReturn(true);

        assertThatThrownBy(() -> king.detect(D0, D0)).isInstanceOf(NullPointerException.class)
                .hasMessage("element cannot be mapped to a null key");
        verifyNoInteractions(factsBuilder);
    }

    @Test
    @DisplayName("a run row the builder maps to null stays null when the extent is stamped")
    void nullRunRowSurvivesStamping() {
        BriefingDay day = day(D0, tide(LunarTideType.SPRING_TIDE, false, "New Moon"));
        cached(day);
        perigean(false, D0);
        coastal(roster);
        Map<LocalDate, TideRunDay> rows = new HashMap<>();
        rows.put(D0, null);
        built(false, List.of(D0), rows);
        extent(false, List.of(D0), D0, D0, new TideRunExtent.Extent(D0, D1));
        ahead(D0, true, true);
        noScience(false, day);

        assertThat(spring.detect(D0, D0))
                .containsExactly(topic("SPRING_TIDE", D0, "4 coastal locations", "New Moon", null, null));
    }

    @Test
    @DisplayName("days with no tide data at all give no card and read neither the moon nor the roster")
    void missingTideData() {
        BriefingDay noSlots = new BriefingDay(D0, List.of(
                event(TargetType.SUNRISE, List.of(briefingRegion()), List.of())));
        BriefingDay noTide = day(D1, null);
        BriefingDay noEvents = new BriefingDay(D2, List.of());
        cached(noSlots, noTide, noEvents);

        assertThat(king.detect(D0, D4)).isEmpty();
        assertThat(spring.detect(D0, D4)).isEmpty();
        verifyNoInteractions(lunar, locationRepository, runBuilder);
    }

    @Test
    @DisplayName("an empty briefing gives no card and asks nothing else")
    void emptyBriefing() {
        cached();

        assertThat(king.detect(D0, D4)).isEmpty();
        assertThat(spring.detect(D0, D4)).isEmpty();
        verifyNoInteractions(lunar, locationRepository, runBuilder);
    }

    @Test
    @DisplayName("a pass's shared inputs are used instead of the repository")
    void sharedInputsAreUsed() {
        BriefingDay day = day(D0, tide(LunarTideType.SPRING_TIDE, false, "New Moon"));
        cached(day);
        perigean(false, D0);
        built(false, List.of(D0), Map.of());
        extent(false, List.of(D0), D0, D0, null);
        ahead(D0, true, true);
        noScience(false, day);

        assertThat(spring.detect(D0, D0, HotTopicInputs.ofCoastal(() -> roster))).hasSize(1);
        verifyNoInteractions(locationRepository);
    }

    // ── Order of the calls ───────────────────────────────────────────────────

    @Test
    @DisplayName("king: moon by date, then roster, run, extent, and each day's events then facts")
    void king_callOrder() {
        assertCallOrder(king, true, LunarTideType.KING_TIDE);
    }

    @Test
    @DisplayName("spring: moon by date, then roster, run, extent, and each day's events then facts")
    void spring_callOrder() {
        assertCallOrder(spring, false, LunarTideType.SPRING_TIDE);
    }

    private void assertCallOrder(HotTopicStrategy strategy, boolean isKing, LunarTideType type) {
        BriefingDay first = day(D0, tide(type, false, "New Moon"));
        BriefingDay second = day(D1, tide(type, false, "New Moon"));
        cached(second, first);
        perigean(isKing, D0, D1);
        coastal(roster);
        built(isKing, List.of(D0, D1), Map.of());
        extent(isKing, List.of(D0, D1), D0, D1, null);
        ahead(D0, true, true);
        ahead(D1, true, true);
        noScience(isKing, first);
        noScience(isKing, second);

        strategy.detect(D0, D1);

        InOrder order = inOrder(briefingService, lunar, locationRepository, runBuilder, runExtent,
                freshness, factsBuilder);
        order.verify(briefingService).getCachedDays();
        order.verify(lunar).nearestSyzygyIsPerigean(D0);
        order.verify(lunar).nearestSyzygyIsPerigean(D1);
        order.verify(locationRepository).findCoastalLocations();
        order.verify(runBuilder).build(List.of(D0, D1), roster, isKing);
        order.verify(runExtent).extentOf(List.of(D0, D1), isKing, D0, D1, roster);
        for (BriefingDay day : List.of(first, second)) {
            order.verify(freshness).isAhead(zennor, day.date(), TargetType.SUNRISE);
            order.verify(freshness).isAhead(zennor, day.date(), TargetType.SUNSET);
            if (isKing) {
                order.verify(factsBuilder).buildKing(day, roster);
            } else {
                order.verify(factsBuilder).buildSpring(day, roster);
            }
        }
        order.verifyNoMoreInteractions();
    }

    // ── Failed reads ─────────────────────────────────────────────────────────

    @Test
    @DisplayName("a failed briefing read reaches the caller untouched")
    void failedBriefingRead() {
        IllegalStateException failure = new IllegalStateException("cache");
        when(briefingService.getCachedDays()).thenThrow(failure);

        assertThatThrownBy(() -> king.detect(D0, D1)).isSameAs(failure);
        assertThatThrownBy(() -> spring.detect(D0, D1)).isSameAs(failure);
        verifyNoInteractions(lunar, locationRepository);
    }

    @Test
    @DisplayName("a failed roster read reaches the caller and builds no run")
    void failedRosterRead() {
        IllegalStateException failure = new IllegalStateException("roster");
        cached(day(D0, tide(LunarTideType.SPRING_TIDE, false, "New Moon")));
        perigean(false, D0);
        when(locationRepository.findCoastalLocations()).thenThrow(failure);

        assertThatThrownBy(() -> spring.detect(D0, D0)).isSameAs(failure);
        verifyNoInteractions(runBuilder, runExtent, freshness, factsBuilder);
    }

    @Test
    @DisplayName("a facts failure on the second day loses the whole list, not just that day")
    void failedFactsRead() {
        IllegalStateException failure = new IllegalStateException("facts");
        BriefingDay first = day(D0, tide(LunarTideType.KING_TIDE, false, "New Moon"));
        BriefingDay second = day(D1, tide(LunarTideType.KING_TIDE, false, "New Moon"));
        cached(first, second);
        perigean(true, D0, D1);
        coastal(roster);
        built(true, List.of(D0, D1), Map.of());
        extent(true, List.of(D0, D1), D0, D1, null);
        ahead(D0, true, true);
        ahead(D1, true, true);
        noScience(true, first);
        when(factsBuilder.buildKing(second, roster)).thenThrow(failure);

        assertThatThrownBy(() -> king.detect(D0, D1)).isSameAs(failure);
    }

    @Test
    @DisplayName("a failed run read reaches the caller before any day is looked at")
    void failedRunRead() {
        IllegalStateException failure = new IllegalStateException("run");
        cached(day(D0, tide(LunarTideType.KING_TIDE, false, "New Moon")));
        perigean(true, D0);
        coastal(roster);
        when(runBuilder.build(List.of(D0), roster, true)).thenThrow(failure);

        assertThatThrownBy(() -> king.detect(D0, D0)).isSameAs(failure);
        verifyNoInteractions(runExtent, freshness, factsBuilder);
    }

    // ── Midnight and the clock changes ───────────────────────────────────────

    @ParameterizedTest(name = "{0}: {1} minus {2} s")
    @CsvSource({
        // spring forward, 29 March 2026: sunrise and sunset of the 29th are each exact edges
        "2026-03-29, SUNRISE, 1, true, true",
        "2026-03-29, SUNRISE, 0, false, true",
        "2026-03-29, SUNSET, 1, false, true",
        "2026-03-29, SUNSET, 0, false, false",
        // fall back, 25 October 2026
        "2026-10-25, SUNRISE, 1, true, true",
        "2026-10-25, SUNRISE, 0, false, true",
        "2026-10-25, SUNSET, 1, false, true",
        "2026-10-25, SUNSET, 0, false, false",
    })
    void realClockEdges(LocalDate date, TargetType event, int secondsBefore, boolean sunriseAhead,
            boolean sunsetAhead) {
        SolarService solar = new SolarService();
        LocalDateTime time = event == TargetType.SUNRISE
                ? solar.sunriseUtc(zennor.getLat(), zennor.getLon(), date)
                : solar.sunsetUtc(zennor.getLat(), zennor.getLon(), date);
        BriefingDay day = day(date, tide(LunarTideType.KING_TIDE, false, "New Moon"));
        cached(day);
        perigean(true, date);
        coastal(roster);
        built(true, List.of(date), Map.of(date, row("sunrise", 1, 1)));
        extent(true, List.of(date), date, date, null);
        boolean anyAhead = sunriseAhead || sunsetAhead;
        if (anyAhead) {
            noScience(true, day);
        }

        List<HotTopic> topics = new KingTideHotTopicStrategy(briefingService, locationRepository,
                clockAt(solar, time.minusSeconds(secondsBefore)), factsBuilder, runBuilder, runExtent, lunar)
                .detect(date, date);

        assertThat(topics).hasSize(anyAhead ? 1 : 0);
        assertThat(topics).allSatisfy(t -> {
            assertThat(t.expandedDetail().tideMetrics().sunriseAlignedCount())
                    .isEqualTo(sunriseAhead ? 1 : 0);
            assertThat(t.expandedDetail().tideMetrics().sunsetAlignedCount())
                    .isEqualTo(sunsetAhead ? 1 : 0);
        });
    }

    @ParameterizedTest(name = "at {0} the cards are {1}")
    @CsvSource({
        // just after midnight UK on the two clock-change nights (GMT in March, BST in October)
        "2026-03-29T00:30, 2026-03-29",
        "2026-10-24T23:30, 2026-10-25",
    })
    void justAfterUkMidnight_yesterdayIsGone(LocalDateTime nowUtc, LocalDate today) {
        LocalDate yesterday = today.minusDays(1);
        BriefingDay old = day(yesterday, tide(LunarTideType.SPRING_TIDE, false, "New Moon"));
        BriefingDay current = day(today, tide(LunarTideType.SPRING_TIDE, false, "New Moon"));
        cached(old, current);
        perigean(false, yesterday, today);
        coastal(roster);
        built(false, List.of(yesterday, today), Map.of());
        extent(false, List.of(yesterday, today), yesterday, today, null);
        noScience(false, current);
        SpringTideHotTopicStrategy strategy = new SpringTideHotTopicStrategy(briefingService,
                locationRepository, clockAt(new SolarService(), nowUtc), factsBuilder, runBuilder, runExtent,
                lunar);

        assertThat(strategy.detect(yesterday, today)).extracting(HotTopic::date).containsExactly(today);
    }

    private static SolarEventFreshness clockAt(SolarService solar, LocalDateTime nowUtc) {
        return new SolarEventFreshness(solar, Clock.fixed(nowUtc.toInstant(ZoneOffset.UTC), ZoneOffset.UTC));
    }

    // ── Fixtures ─────────────────────────────────────────────────────────────

    /** One cached day on a run that is not perigean, with no run row, no extent and no science. */
    private void oneSpringDay(BriefingDay day) {
        cached(day);
        perigean(false, D0);
        coastal(roster);
        built(false, List.of(D0), Map.of());
        extent(false, List.of(D0), D0, D0, null);
        ahead(D0, true, true);
        noScience(false, day);
    }

    private void cached(BriefingDay... days) {
        when(briefingService.getCachedDays()).thenReturn(List.of(days));
    }

    private void perigean(boolean answer, LocalDate... dates) {
        for (LocalDate date : dates) {
            when(lunar.nearestSyzygyIsPerigean(date)).thenReturn(answer);
        }
    }

    private void coastal(List<LocationEntity> locations) {
        when(locationRepository.findCoastalLocations()).thenReturn(locations);
    }

    private void built(boolean isKing, List<LocalDate> dates, Map<LocalDate, TideRunDay> rows) {
        built(isKing, dates, roster, rows);
    }

    private void built(boolean isKing, List<LocalDate> dates, List<LocationEntity> locations,
            Map<LocalDate, TideRunDay> rows) {
        when(runBuilder.build(dates, locations, isKing)).thenReturn(rows);
    }

    private void extent(boolean isKing, List<LocalDate> dates, LocalDate from, LocalDate to,
            TideRunExtent.Extent extent) {
        when(runExtent.extentOf(dates, isKing, from, to, roster)).thenReturn(extent);
    }

    private void ahead(LocalDate date, boolean sunrise, boolean sunset) {
        when(freshness.isAhead(zennor, date, TargetType.SUNRISE)).thenReturn(sunrise);
        when(freshness.isAhead(zennor, date, TargetType.SUNSET)).thenReturn(sunset);
    }

    private void science(boolean isKing, BriefingDay day) {
        CoastalTideFactsBuilder.CoastalScience science =
                new CoastalTideFactsBuilder.CoastalScience(List.of(FACT), "note");
        if (isKing) {
            when(factsBuilder.buildKing(day, roster)).thenReturn(science);
        } else {
            when(factsBuilder.buildSpring(day, roster)).thenReturn(science);
        }
    }

    private void noScience(boolean isKing, BriefingDay day) {
        noScience(isKing, roster, day);
    }

    private void noScience(boolean isKing, List<LocationEntity> locations, BriefingDay day) {
        if (isKing) {
            when(factsBuilder.buildKing(day, locations)).thenReturn(null);
        } else {
            when(factsBuilder.buildSpring(day, locations)).thenReturn(null);
        }
    }

    /** The card for the four-location roster; a null count means that event had already passed. */
    private HotTopic topic(String type, LocalDate date, String detail, String phase,
            Integer sunrise, Integer sunset) {
        boolean isKing = "KING_TIDE".equals(type);
        String label = isKing ? "King tide" : "Spring tide";
        List<RegionGroup> groups = List.of(
                new RegionGroup("Northumberland", null, null, null,
                        List.of(entry("Bamburgh", null))),
                new RegionGroup("Yorkshire", null, null, null,
                        List.of(entry("Alnmouth", null), entry("Zennor", "LOW"))));
        return new HotTopic(type, label, detail, date, isKing ? 1 : 2, null,
                List.of("Yorkshire", "Northumberland"),
                isKing ? KING_DESCRIPTION : SPRING_DESCRIPTION,
                new ExpandedHotTopicDetail(groups, null, new TideMetrics(label, phase,
                        sunrise == null ? 0 : sunrise, sunset == null ? 0 : sunset)))
                .withLiteDetail("4 coastal locations");
    }

    private static LocationEntry entry(String name, String preference) {
        return new LocationEntry(name, "Coastal", null, null, new TideLocationMetrics(preference));
    }

    private static TideRunDay row(String alignedEvent, int sunrise, int sunset) {
        return new TideRunDay("RUN", 1, 1, "MON 10", "Zennor", "4.2 m", null, "2.5 m", "05:37", "20:38",
                null, List.of(), "verdict", alignedEvent != null, alignedEvent,
                new TideRunDay.RosterAlignment(sunrise, sunset, 4), false, null);
    }

    private static RegionEntity region(String name) {
        RegionEntity region = new RegionEntity();
        region.setName(name);
        return region;
    }

    private static LocationEntity location(Long id, String name, RegionEntity region, Set<TideType> tides) {
        return LocationEntity.builder().id(id).name(name).lat(55.0).lon(-1.5).tideType(tides)
                .region(region).enabled(true).build();
    }

    private static BriefingSlot.TideInfo tide(LunarTideType type, boolean aboveSpring, String phase) {
        return new BriefingSlot.TideInfo("HIGH", true, null, null, false, aboveSpring, type, phase, false);
    }

    private static BriefingSlot slot(BriefingSlot.TideInfo tide) {
        return new BriefingSlot("Zennor", null, Verdict.GO, null, tide, List.of());
    }

    private static BriefingRegion briefingRegion(BriefingSlot... slots) {
        return new BriefingRegion("Yorkshire", Verdict.GO, null, List.of(), List.of(slots),
                null, null, null, null, null, null);
    }

    private static BriefingEventSummary event(TargetType type, List<BriefingRegion> regions,
            List<BriefingSlot> unregioned) {
        return new BriefingEventSummary(type, regions, unregioned);
    }

    private static BriefingDay day(LocalDate date, BriefingSlot.TideInfo tide) {
        return new BriefingDay(date, List.of(
                event(TargetType.SUNRISE, List.of(briefingRegion(slot(tide))), List.of())));
    }

    private static BriefingDay unregioned(LocalDate date, BriefingSlot.TideInfo tide) {
        return new BriefingDay(date, List.of(
                event(TargetType.SUNSET, List.of(), List.of(slot(tide)))));
    }
}
