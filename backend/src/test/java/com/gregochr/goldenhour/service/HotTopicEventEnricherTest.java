package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.model.ExpandedHotTopicDetail;
import com.gregochr.goldenhour.model.HotTopic;
import com.gregochr.goldenhour.model.TideRunDay;
import com.gregochr.goldenhour.model.TopicType;
import com.gregochr.goldenhour.repository.LocationRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyDouble;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link HotTopicEventEnricher}.
 */
@ExtendWith(MockitoExtension.class)
class HotTopicEventEnricherTest {

    private static final LocalDate DATE = LocalDate.of(2026, 7, 4); // summer — BST is UTC+1

    @Mock
    private SolarService solarService;
    @Mock
    private LocationRepository locationRepository;
    @Mock
    private SolarEventFreshness freshness;

    private HotTopicEventEnricher enricher;

    @BeforeEach
    void setUp() {
        enricher = new HotTopicEventEnricher(solarService, locationRepository, freshness);
        // Default: the event is still ahead. Expiry tests override it.
        lenient().when(freshness.isAhead(any(LocalDateTime.class))).thenReturn(true);
        LocationEntity dales = LocationEntity.builder()
                .id(1L).name("Malham").lat(54.06).lon(-2.15)
                .region(RegionEntity.builder().id(1L).name("Yorkshire Dales").build())
                .enabled(true).build();
        // lenient() on the shared fixture, not on the class: each solar anchor is used by the
        // tests for its own topic type and by no others (civilDusk only by AURORA, sunset only by
        // DUST/SPRING_TIDE), and the location roster is unused by the null-date and empty-input
        // cases. Strictness stays on for every stub declared inside a test method.
        lenient().when(locationRepository.findAllByEnabledTrueOrderByNameAsc())
                .thenReturn(List.of(dales));
        // 03:43 UTC → 04:43 London (BST); 20:41 UTC → 21:41 London; 21:47 UTC → 22:47 London.
        lenient().when(solarService.sunriseUtc(anyDouble(), anyDouble(), eq(DATE)))
                .thenReturn(LocalDateTime.of(2026, 7, 4, 3, 43));
        lenient().when(solarService.sunsetUtc(anyDouble(), anyDouble(), eq(DATE)))
                .thenReturn(LocalDateTime.of(2026, 7, 4, 20, 41));
        lenient().when(solarService.civilDuskUtc(anyDouble(), anyDouble(), eq(DATE)))
                .thenReturn(LocalDateTime.of(2026, 7, 4, 21, 47));
    }

    private HotTopic topic(String type, ExpandedHotTopicDetail expanded) {
        return new HotTopic(type, type, "detail", DATE, 2, null,
                List.of("Yorkshire Dales"), "desc", expanded);
    }

    /** A tide topic carrying a run row, which is how the two strategies actually emit them. */
    private HotTopic tideTopicWithRun(String alignedEvent) {
        return topic("KING_TIDE", null).withTideRun(new TideRunDay(
                "KING RUN", 1, 1, "SAT 04", "St. Mary's Lighthouse", "4.2 m", null,
                "5.1 m", "04:43", "21:41", null, List.of(),
                // bestAligned mirrors aligned: a one-day run's aligned day is trivially its best.
                "HW 04:04 · 39m before sunrise", alignedEvent != null, alignedEvent,
                new TideRunDay.RosterAlignment(alignedEvent == null ? 0 : 47, 0, 61),
                false, null));
    }

    @Test
    @DisplayName("a tide topic takes its event from the run row the chart is drawn from")
    void tideTopic_withRunRow_takesEventFromGeometry() {
        HotTopic result = enrichOne(tideTopicWithRun("sunrise"));

        assertThat(result.eventType()).isEqualTo("SUNRISE");
        assertThat(result.eventTime()).isEqualTo("04:43");
    }

    @Test
    @DisplayName("the run row is authoritative — an unaligned tide resolves no event, tally or not")
    void tideTopic_unalignedRunRow_resolvesNoEvent() {
        // The defect this pins: resolveTideEvent used to fall through to the roster tally when the
        // representative was unaligned. Once that tally was computed live rather than read from an
        // empty column, a representative-unaligned day with locations aligned elsewhere resolved an
        // event anyway — printing a sunrise lead and a window badge directly above the headline's
        // own "no tide alignment".
        HotTopic topic = topic("KING_TIDE", null).withTideRun(new TideRunDay(
                "KING RUN", 1, 1, "SAT 04", "Seaham", "4.2 m", null, "5.1 m", "04:43", "21:41", null, List.of(),
                "HW midday · 6h after sunrise", false, null, new TideRunDay.RosterAlignment(40, 0, 61), false, null));

        assertThat(enrichOne(topic).eventType()).isNull();
    }

    @Test
    @DisplayName("an alignment whose event has already passed resolves no event")
    void tideTopic_expiredEvent_resolvesNoEvent() {
        // The tally is clock-free, so alignedEvent still reads "sunrise" at 14:00. Without this the
        // card carried a lead and a window badge pointing at that morning, while its own headline
        // said the alignment had already passed.
        when(freshness.isAhead(any(LocalDateTime.class))).thenReturn(false);

        assertThat(enrichOne(tideTopicWithRun("sunrise")).eventType()).isNull();
    }

    private HotTopic enrichOne(HotTopic input) {
        return enricher.enrich(List.of(input)).get(0);
    }

    @Test
    @DisplayName("INVERSION → SUNRISE with the London-local sunrise time")
    void inversion_sunrise() {
        HotTopic result = enrichOne(topic("INVERSION", null));
        assertThat(result.eventType()).isEqualTo("SUNRISE");
        assertThat(result.eventTime()).isEqualTo("04:43");
    }

    @Test
    @DisplayName("MIST keeps the event its detector stamped and gains that event's own clock time")
    void mist_detectorStampedEvent_gainsItsTime() {
        HotTopic sunset = enrichOne(topic("MIST", null).withEvent("SUNSET", null));
        HotTopic sunrise = enrichOne(topic("MIST", null).withEvent("SUNRISE", null));

        assertThat(sunset.eventType()).isEqualTo("SUNSET");
        assertThat(sunset.eventTime()).isEqualTo("21:41");
        assertThat(sunrise.eventType()).isEqualTo("SUNRISE");
        assertThat(sunrise.eventTime()).isEqualTo("04:43");
    }

    @Test
    @DisplayName("SNOW_FRESH stamped SUNSET keeps it and gains the sunset clock time")
    void snowFresh_stampedSunset_gainsSunsetTime() {
        HotTopic result = enrichOne(topic("SNOW_FRESH", null).withEvent("SUNSET", null));

        assertThat(result.eventType()).isEqualTo("SUNSET");
        assertThat(result.eventTime()).isEqualTo("21:41");
    }

    @Test
    @DisplayName("MIST with no stamped event (the admin simulation) falls back to SUNRISE")
    void mist_noStampedEvent_fallsBackToSunrise() {
        HotTopic result = enrichOne(topic("MIST", null));

        assertThat(result.eventType()).isEqualTo("SUNRISE");
        assertThat(result.eventTime()).isEqualTo("04:43");
    }

    @Test
    @DisplayName("SNOW_POSSIBLE keeps its stamped SUNSET and gains the clock time; unstamped falls back to sunrise")
    void snowPossible_stampedEvent_gainsItsTime() {
        HotTopic stamped = enrichOne(topic("SNOW_POSSIBLE", null).withEvent("SUNSET", null));
        HotTopic unstamped = enrichOne(topic("SNOW_POSSIBLE", null));

        assertThat(stamped.eventType()).isEqualTo("SUNSET");
        assertThat(stamped.eventTime()).isEqualTo("21:41");
        assertThat(unstamped.eventType()).isEqualTo("SUNRISE");
        assertThat(TopicType.SNOW_POSSIBLE.anchor().isStampedByDetector()).isTrue();
    }

    @Test
    @DisplayName("SEA_MIST keeps the SUNRISE its detector stamped and gains the sunrise clock time")
    void seaMist_detectorStampedEvent_gainsItsTime() {
        HotTopic stamped = enrichOne(topic("SEA_MIST", null).withEvent("SUNRISE", null));
        HotTopic unstamped = enrichOne(topic("SEA_MIST", null));

        assertThat(stamped.eventType()).isEqualTo("SUNRISE");
        assertThat(stamped.eventTime()).isEqualTo("04:43");
        assertThat(unstamped.eventType()).isEqualTo("SUNRISE");
        assertThat(unstamped.eventTime()).isEqualTo("04:43");
    }

    @Test
    @DisplayName("FROST_MIST keeps the SUNRISE its detector stamped and gains the sunrise clock time")
    void frostMist_detectorStampedEvent_gainsItsTime() {
        HotTopic stamped = enrichOne(topic("FROST_MIST", null).withEvent("SUNRISE", null));
        HotTopic unstamped = enrichOne(topic("FROST_MIST", null));

        assertThat(stamped.eventType()).isEqualTo("SUNRISE");
        assertThat(stamped.eventTime()).isEqualTo("04:43");
        assertThat(unstamped.eventType()).isEqualTo("SUNRISE");
        assertThat(unstamped.eventTime()).isEqualTo("04:43");
    }

    @Test
    @DisplayName("a type whose detector does not stamp its event is not completed: an event set "
            + "with no time stays as it was")
    void otherTypes_eventWithoutTime_unchanged() {
        HotTopic result = enrichOne(topic("INVERSION", null).withEvent("SUNSET", null));

        assertThat(result.eventType()).isEqualTo("SUNSET");
        assertThat(result.eventTime()).isNull();
    }

    @Test
    @DisplayName("a two-day run of the same type gets one distinct event time per date")
    void twoDayRun_distinctPerDayTimes() {
        LocalDate d2 = DATE.plusDays(1);
        // Sunrise shifts a minute later the next morning: 03:43 UTC → 04:43, 03:44 UTC → 04:44.
        when(solarService.sunriseUtc(anyDouble(), anyDouble(), eq(d2)))
                .thenReturn(LocalDateTime.of(2026, 7, 5, 3, 44));

        HotTopic day1 = new HotTopic("INVERSION", "Cloud inversion", "detail", DATE, 2, null,
                List.of("Yorkshire Dales"), "desc", null);
        HotTopic day2 = new HotTopic("INVERSION", "Cloud inversion", "detail", d2, 2, null,
                List.of("Yorkshire Dales"), "desc", null);

        List<HotTopic> result = enricher.enrich(List.of(day1, day2));

        assertThat(result).extracting(HotTopic::eventType)
                .containsExactly("SUNRISE", "SUNRISE");
        assertThat(result).extracting(HotTopic::eventTime)
                .containsExactly("04:43", "04:44");
    }

    @Test
    @DisplayName("DUST → SUNSET with the London-local sunset time")
    void dust_sunset() {
        HotTopic result = enrichOne(topic("DUST", null));
        assertThat(result.eventType()).isEqualTo("SUNSET");
        assertThat(result.eventTime()).isEqualTo("21:41");
    }

    @Test
    @DisplayName("AURORA → NIGHT with the civil-dusk window start")
    void aurora_night() {
        HotTopic result = enrichOne(topic("AURORA", null));
        assertThat(result.eventType()).isEqualTo("NIGHT");
        assertThat(result.eventTime()).isEqualTo("22:47");
    }

    @Test
    @DisplayName("KING_TIDE follows the tide's sunrise alignment")
    void kingTide_sunriseAligned() {
        var tide = new ExpandedHotTopicDetail(null, null,
                new ExpandedHotTopicDetail.TideMetrics("King", "Full", 3, 1));
        HotTopic result = enrichOne(topic("KING_TIDE", tide));
        assertThat(result.eventType()).isEqualTo("SUNRISE");
        assertThat(result.eventTime()).isEqualTo("04:43");
    }

    @Test
    @DisplayName("SPRING_TIDE follows the tide's sunset alignment when sunset dominates")
    void springTide_sunsetAligned() {
        var tide = new ExpandedHotTopicDetail(null, null,
                new ExpandedHotTopicDetail.TideMetrics("Spring", "New", 0, 2));
        HotTopic result = enrichOne(topic("SPRING_TIDE", tide));
        assertThat(result.eventType()).isEqualTo("SUNSET");
    }

    @Test
    @DisplayName("tide with no alignment gets no event")
    void tide_noAlignment_noEvent() {
        var tide = new ExpandedHotTopicDetail(null, null,
                new ExpandedHotTopicDetail.TideMetrics("Spring", "New", 0, 0));
        HotTopic result = enrichOne(topic("SPRING_TIDE", tide));
        assertThat(result.eventType()).isNull();
        assertThat(result.eventTime()).isNull();
    }

    @Test
    @DisplayName("STORM_SURGE keeps the event its detector stamped and gains that event's clock time")
    void stormSurge_detectorStampedEvent_gainsItsTime() {
        HotTopic result = enrichOne(topic("STORM_SURGE", null).withEvent("SUNSET", null));

        assertThat(result.eventType()).isEqualTo("SUNSET");
        assertThat(result.eventTime()).isEqualTo("21:41");
    }

    @Test
    @DisplayName("an unstamped STORM_SURGE has no fixed anchor and stays without an event")
    void stormSurge_unstamped_staysNull() {
        HotTopic result = enrichOne(topic("STORM_SURGE", null));

        assertThat(result.eventType()).isNull();
        assertThat(result.eventTime()).isNull();
    }

    @Test
    @DisplayName("a topic with a null date is left untouched")
    void nullDate_untouched() {
        HotTopic dateless = new HotTopic("INVERSION", "Cloud inversion", "detail",
                null, 2, null, List.of("Yorkshire Dales"), "desc", null);
        HotTopic result = enrichOne(dateless);
        assertThat(result.eventType()).isNull();
    }

    @Test
    @DisplayName("an already-set event is preserved")
    void existingEvent_preserved() {
        HotTopic pre = topic("INVERSION", null).withEvent("SUNSET", "20:00");
        HotTopic result = enrichOne(pre);
        assertThat(result.eventType()).isEqualTo("SUNSET");
        assertThat(result.eventTime()).isEqualTo("20:00");
    }

    @Test
    @DisplayName("falls back to a UK-centre time when no region location resolves")
    void noRegionLocation_usesFallback() {
        when(locationRepository.findAllByEnabledTrueOrderByNameAsc()).thenReturn(List.of());
        HotTopic result = enrichOne(topic("INVERSION", null));
        assertThat(result.eventType()).isEqualTo("SUNRISE");
        assertThat(result.eventTime()).isEqualTo("04:43"); // solar stub is location-agnostic here
    }

    @Test
    @DisplayName("empty and null input lists are handled")
    void emptyAndNull_handled() {
        assertThat(enricher.enrich(List.of())).isEmpty();
        assertThat(enricher.enrich(null)).isEmpty();
    }

    // ── Qualifying-location backfill ──────────────────────────────────────────

    @Test
    @DisplayName("slot-provided locations are preserved, not overwritten by the backfill")
    void existingLocations_preserved() {
        HotTopic pre = topic("INVERSION", null).withLocations(List.of("Malham"));
        HotTopic result = enrichOne(pre);
        assertThat(result.locationNames()).containsExactly("Malham");
    }

    @org.junit.jupiter.params.ParameterizedTest(name = "{0} carrying its snowy places is never widened to the region")
    @org.junit.jupiter.params.provider.ValueSource(strings = {"SNOW_FRESH", "SNOW_POSSIBLE", "SNOW_MIST"})
    @DisplayName("a snow topic that names its places keeps exactly them, whatever else the region holds")
    void snowTopics_withLocations_neverWidenedByRegionFillIn(String type) {
        LocationEntity snowy = inRegion(1L, "Malham", 54.06, -2.15, "Yorkshire Dales");
        LocationEntity bare = inRegion(2L, "Gordale", 54.07, -2.13, "Yorkshire Dales");
        when(locationRepository.findAllByEnabledTrueOrderByNameAsc()).thenReturn(List.of(snowy, bare));

        HotTopic result = enrichOne(topic(type, null).withLocations(List.of("Malham")));

        assertThat(result.locationNames()).containsExactly("Malham");
    }

    @Test
    @DisplayName("a BLUEBELL topic that names its woods keeps exactly them, whatever else the region holds")
    void bluebellTopic_withLocations_neverWidenedByRegionFillIn() {
        LocationEntity qualifying = inRegion(1L, "Rannerdale Knotts", 54.55, -3.29, "Lake District");
        LocationEntity belowThreshold = inRegion(2L, "Gowbarrow", 54.60, -2.93, "Lake District");
        when(locationRepository.findAllByEnabledTrueOrderByNameAsc())
                .thenReturn(List.of(qualifying, belowThreshold));

        HotTopic result = enrichOne(topic("BLUEBELL", null).withLocations(List.of("Rannerdale Knotts")));

        assertThat(result.locationNames()).containsExactly("Rannerdale Knotts");
    }

    @Test
    @DisplayName("KING_TIDE backfills only the coastal locations in its regions")
    void kingTide_backfillsCoastalInRegion() {
        LocationEntity coast = LocationEntity.builder()
                .id(2L).name("Bamburgh").lat(55.6).lon(-1.7)
                .region(RegionEntity.builder().id(2L).name("Northumberland").build())
                .enabled(true).build();
        LocationEntity elsewhere = LocationEntity.builder()
                .id(3L).name("Malham").lat(54.06).lon(-2.15)
                .region(RegionEntity.builder().id(1L).name("Yorkshire Dales").build())
                .enabled(true).build();
        when(locationRepository.findCoastalLocations()).thenReturn(List.of(coast, elsewhere));

        HotTopic result = enrichOne(new HotTopic("KING_TIDE", "King tide", "detail", DATE, 1, null,
                List.of("Northumberland"), "desc", null));

        assertThat(result.locationNames()).containsExactly("Bamburgh");
    }

    @Test
    @DisplayName("AURORA backfills the dark-sky locations in its regions")
    void aurora_backfillsDarkSkyInRegion() {
        LocationEntity kielder = LocationEntity.builder()
                .id(4L).name("Kielder").lat(55.2).lon(-2.5)
                .region(RegionEntity.builder().id(2L).name("Northumberland").build())
                .enabled(true).build();
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue()).thenReturn(List.of(kielder));

        HotTopic result = enrichOne(new HotTopic("AURORA", "Aurora possible", "detail", DATE, 3, null,
                List.of("Northumberland"), "desc", null));

        assertThat(result.locationNames()).containsExactly("Kielder");
    }

    // ── Edge cases: tide freshness, unusual rosters, missing solar times ──────────────────

    private static LocationEntity inRegion(long id, String name, double lat, double lon, String region) {
        return LocationEntity.builder().id(id).name(name).lat(lat).lon(lon)
                .region(RegionEntity.builder().id(id).name(region).build()).enabled(true).build();
    }

    @Test
    @DisplayName("a tide run aligned to the sunset takes the SUNSET event and the London sunset time")
    void tideTopic_runAlignedToSunset_takesSunset() {
        HotTopic result = enrichOne(tideTopicWithRun("sunset"));

        assertThat(result.eventType()).isEqualTo("SUNSET");
        assertThat(result.eventTime()).isEqualTo("21:41");
    }

    @Test
    @DisplayName("a tide topic with neither a run row nor tide metrics resolves no event")
    void tideTopic_noRunNoMetrics_resolvesNoEvent() {
        HotTopic noDetail = enrichOne(topic("SPRING_TIDE", null));
        HotTopic noMetrics = enrichOne(topic("KING_TIDE", new ExpandedHotTopicDetail(null, null, null)));

        assertThat(noDetail.eventType()).isNull();
        assertThat(noMetrics.eventType()).isNull();
    }

    @Test
    @DisplayName("a detector-stamped event that already has its time, or is not a solar one, is left as stamped")
    void stampedEvent_withTimeOrNonSolar_unchanged() {
        HotTopic timed = enrichOne(topic("ECLIPSE", null).withEvent("SUNSET", "19:00"));
        HotTopic night = enrichOne(topic("MIST", null).withEvent("NIGHT", null));

        assertThat(timed.eventType()).isEqualTo("SUNSET");
        assertThat(timed.eventTime()).isEqualTo("19:00");
        assertThat(night.eventType()).isEqualTo("NIGHT");
        assertThat(night.eventTime()).isNull();
    }

    @Test
    @DisplayName("the anchor is the first enabled location that has a region matching the topic, not a regionless one")
    void anchor_skipsRegionlessLocations() {
        LocationEntity regionless = LocationEntity.builder().id(9L).name("Orphan").lat(10.0).lon(10.0)
                .enabled(true).build();
        LocationEntity otherRegion = inRegion(8L, "Bamburgh", 55.6, -1.7, "Northumberland");
        LocationEntity dales = inRegion(1L, "Malham", 54.06, -2.15, "Yorkshire Dales");
        when(locationRepository.findAllByEnabledTrueOrderByNameAsc())
                .thenReturn(List.of(regionless, otherRegion, dales));

        HotTopic result = enrichOne(topic("INVERSION", null));

        assertThat(result.eventTime()).isEqualTo("04:43");
        org.mockito.Mockito.verify(solarService).sunriseUtc(54.06, -2.15, DATE);
        assertThat(result.locationNames()).containsExactly("Malham");
    }

    @Test
    @DisplayName("a topic with no regions anchors at the UK centre and names no locations")
    void noRegions_anchorsAtUkCentre_namesNoLocations() {
        HotTopic noRegions = new HotTopic("INVERSION", "Cloud inversion", "detail", DATE, 2, null,
                List.of(), "desc", null);
        HotTopic nullRegions = new HotTopic("INVERSION", "Cloud inversion", "detail", DATE, 2, null,
                null, "desc", null);

        HotTopic empty = enrichOne(noRegions);
        HotTopic missing = enrichOne(nullRegions);

        assertThat(empty.eventTime()).isEqualTo("04:43");
        assertThat(missing.eventTime()).isEqualTo("04:43");
        org.mockito.Mockito.verify(solarService, org.mockito.Mockito.times(2)).sunriseUtc(54.5, -2.5, DATE);
        assertThat(empty.locationNames()).isNull();
        assertThat(missing.locationNames()).isNull();
    }

    @Test
    @DisplayName("SUPERMOON backfills coastal locations, METEOR dark-sky ones and BLUEBELL the bluebell roster")
    void backfillRoster_followsTheTopicType() {
        LocationEntity coast = inRegion(2L, "Bamburgh", 55.6, -1.7, "Northumberland");
        LocationEntity dark = inRegion(4L, "Kielder", 55.2, -2.5, "Northumberland");
        LocationEntity wood = inRegion(5L, "Rannerdale", 54.5, -3.3, "Northumberland");
        LocationEntity regionless = LocationEntity.builder().id(6L).name("Orphan").lat(1.0).lon(1.0)
                .enabled(true).build();
        when(locationRepository.findCoastalLocations()).thenReturn(List.of(coast, regionless));
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue()).thenReturn(List.of(dark, regionless));
        when(locationRepository.findBluebellLocations()).thenReturn(List.of(wood, regionless));

        HotTopic supermoon = enrichOne(new HotTopic("SUPERMOON", "Supermoon", "d", DATE, 4, null,
                List.of("Northumberland"), "desc", null));
        HotTopic meteor = enrichOne(new HotTopic("METEOR", "Meteors", "d", DATE, 4, null,
                List.of("Northumberland"), "desc", null));
        HotTopic bluebell = enrichOne(new HotTopic("BLUEBELL", "Bluebells", "d", DATE, 4, null,
                List.of("Northumberland"), "desc", null));

        assertThat(supermoon.locationNames()).containsExactly("Bamburgh");
        assertThat(meteor.locationNames()).containsExactly("Kielder");
        assertThat(bluebell.locationNames()).containsExactly("Rannerdale");
    }

    @Test
    @DisplayName("when the solar service has no time for the event, the event is kept and its time is left null")
    void solarTimeUnavailable_keepsEventDropsTime() {
        when(solarService.sunriseUtc(eq(54.06), eq(-2.15), eq(DATE))).thenReturn(null);

        HotTopic result = enrichOne(topic("INVERSION", null));

        assertThat(result.eventType()).isEqualTo("SUNRISE");
        assertThat(result.eventTime()).isNull();
    }
}
