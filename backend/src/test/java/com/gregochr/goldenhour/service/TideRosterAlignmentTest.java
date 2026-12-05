package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.entity.TideExtremeType;
import com.gregochr.goldenhour.model.TideRunDay.RosterAlignment;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Exact-value tests for {@link TideRosterAlignment}. January dates keep UTC and Europe/London equal
 * so each stored extreme reads as its clock time. Each location carries its own sunrise and sunset.
 */
@ExtendWith(MockitoExtension.class)
class TideRosterAlignmentTest {

    private static final LocalDate DAY_1 = LocalDate.of(2026, 1, 27);
    private static final LocalDate DAY_2 = LocalDate.of(2026, 1, 28);

    @Mock
    private SolarService solarService;

    private TideRosterAlignment roster;

    @BeforeEach
    void setUp() {
        roster = new TideRosterAlignment(solarService);
    }

    private static LocationEntity location(Long id, double lat, double lon) {
        return LocationEntity.builder().id(id).name("loc" + id).lat(lat).lon(lon).build();
    }

    private static TideExtremeEntity extreme(Long id, LocalDateTime utc, TideExtremeType type, String m) {
        return TideExtremeEntity.builder().locationId(id).eventTime(utc).type(type)
                .heightMetres(new BigDecimal(m)).build();
    }

    private static List<TideExtremeEntity> pair(Long id, LocalDate date, int highHour, int highMinute,
            int lowHour, int lowMinute) {
        return new ArrayList<>(List.of(
                extreme(id, date.atTime(highHour, highMinute), TideExtremeType.HIGH, "5.0"),
                extreme(id, date.atTime(lowHour, lowMinute), TideExtremeType.LOW, "0.5")));
    }

    private void stubSolar(LocationEntity loc, LocalDate date, int riseH, int riseM, int setH, int setM) {
        when(solarService.sunriseUtc(loc.getLat(), loc.getLon(), date)).thenReturn(date.atTime(riseH, riseM));
        when(solarService.sunsetUtc(loc.getLat(), loc.getLon(), date)).thenReturn(date.atTime(setH, setM));
    }

    @Test
    @DisplayName("tally counts a sunrise-aligned, a sunset-aligned and an unaligned location, and skips the rest")
    void tally_mixedRoster_countsEachKind() {
        LocationEntity sunriseLoc = location(1L, 54.5, -1.0);
        LocationEntity sunsetLoc = location(2L, 55.0, -1.5);
        LocationEntity farLoc = location(3L, 56.0, -2.0);
        LocationEntity highsOnly = location(4L, 57.0, -2.5);
        LocationEntity noId = location(null, 58.0, -3.0);
        LocationEntity noExtremes = location(5L, 59.0, -3.5);
        // Sunrise 08:10: the high at 08:40 is 30 minutes out and is the nearest water.
        stubSolar(sunriseLoc, DAY_1, 8, 10, 16, 30);
        // Sunset 16:00: the low at 16:20 is 20 minutes out and is the nearest water.
        stubSolar(sunsetLoc, DAY_1, 8, 0, 16, 0);
        // Sunrise 07:00, sunset 17:00: the high at 12:00 is 300 minutes from both, outside the window.
        stubSolar(farLoc, DAY_1, 7, 0, 17, 0);
        Map<Long, List<TideExtremeEntity>> byLocation = new LinkedHashMap<>();
        byLocation.put(1L, pair(1L, DAY_1, 8, 40, 15, 0));
        byLocation.put(2L, pair(2L, DAY_1, 22, 0, 16, 20));
        byLocation.put(3L, pair(3L, DAY_1, 12, 0, 0, 30));
        byLocation.put(4L, new ArrayList<>(List.of(
                extreme(4L, DAY_1.atTime(8, 0), TideExtremeType.HIGH, "5.0"))));

        Map<LocalDate, RosterAlignment> tally = roster.tally(
                List.of(sunriseLoc, sunsetLoc, farLoc, highsOnly, noId, noExtremes),
                byLocation, List.of(DAY_1));

        assertThat(tally).containsExactly(Map.entry(DAY_1, new RosterAlignment(1, 1, 3)));
    }

    @Test
    @DisplayName("tally of an empty roster is a zero tally for each date, in date order")
    void tally_emptyRoster_isZeroPerDate() {
        Map<LocalDate, RosterAlignment> tally = roster.tally(List.of(), Map.of(),
                List.of(DAY_2, DAY_1));

        assertThat(tally).containsExactly(
                Map.entry(DAY_2, new RosterAlignment(0, 0, 0)),
                Map.entry(DAY_1, new RosterAlignment(0, 0, 0)));
        verifyNoMoreInteractions(solarService);
    }

    @Test
    @DisplayName("tally with no dates is empty")
    void tally_noDates_isEmpty() {
        assertThat(roster.tally(List.of(location(1L, 54.5, -1.0)), Map.of(), List.of())).isEmpty();
    }

    @Test
    @DisplayName("tally measures each date against that date's own solar times")
    void tally_twoDates_useTheirOwnSolarTimes() {
        LocationEntity loc = location(1L, 54.5, -1.0);
        // Day 1: sunrise 08:10, the 08:40 high is 30 minutes out, so it is aligned. Day 2: sunrise
        // 09:30 and sunset 17:30; the nearest water is the 12:00 low, 150 minutes from sunrise.
        stubSolar(loc, DAY_1, 8, 10, 16, 30);
        stubSolar(loc, DAY_2, 9, 30, 17, 30);
        List<TideExtremeEntity> extremes = pair(1L, DAY_1, 8, 40, 15, 0);
        extremes.addAll(pair(1L, DAY_2, 14, 0, 12, 0));

        Map<LocalDate, RosterAlignment> tally = roster.tally(List.of(loc), Map.of(1L, extremes),
                List.of(DAY_1, DAY_2));

        assertThat(tally).containsExactly(
                Map.entry(DAY_1, new RosterAlignment(1, 0, 1)),
                Map.entry(DAY_2, new RosterAlignment(0, 0, 1)));
    }

    @Test
    @DisplayName("tally counts a water exactly equidistant from sunrise and sunset as sunrise")
    void tally_equidistantWater_countsAsSunrise() {
        LocationEntity loc = location(1L, 54.5, -1.0);
        // Sunrise 10:00 and sunset 11:00 (a contrived 60-minute day): the 10:30 high is 30 minutes
        // from each, inside the window, and the tie goes to sunrise.
        stubSolar(loc, DAY_1, 10, 0, 11, 0);

        Map<LocalDate, RosterAlignment> tally = roster.tally(List.of(loc),
                Map.of(1L, pair(1L, DAY_1, 10, 30, 22, 0)), List.of(DAY_1));

        assertThat(tally).containsExactly(Map.entry(DAY_1, new RosterAlignment(1, 0, 1)));
    }
}
