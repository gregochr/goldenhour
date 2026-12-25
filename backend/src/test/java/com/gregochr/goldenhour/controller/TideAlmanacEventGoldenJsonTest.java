package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LunarTideType;
import com.gregochr.goldenhour.model.AlmanacEvent;
import com.gregochr.goldenhour.model.TideRunDay;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.LunarPhaseService;
import com.gregochr.goldenhour.service.TideAlmanacSource;
import com.gregochr.goldenhour.service.TideRunBuilder;
import com.gregochr.goldenhour.service.TideSizeIndex;
import com.gregochr.goldenhour.service.comingup.ComingUpScoringProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Golden JSON of the event {@link TideAlmanacSource} builds, written through the application's own Jackson 3
 * mapper. The record's property order is pinned; {@code meta} is compared by content because
 * {@link AlmanacEvent} copies it with {@code Map.copyOf}, whose iteration order changes from one JVM to the next.
 */
class TideAlmanacEventGoldenJsonTest extends AbstractControllerTest {

    private static final LocalDate MONDAY = LocalDate.of(2026, 9, 7);
    private static final LocalDate TUESDAY = MONDAY.plusDays(1);
    private static final LocalDate WEDNESDAY = MONDAY.plusDays(2);

    @Autowired
    private JsonMapper jsonMapper;

    /** The run walk's ten days plus one shoulder day, measured each side of the feed. */
    private static final int SLACK_DAYS = 11;

    private final List<LocationEntity> coastal = List.of(
            LocationEntity.builder().id(1L).name("Bamburgh Beach").build());
    private final LunarPhaseService lunar = mock(LunarPhaseService.class);
    private final TideRunBuilder runBuilder = mock(TideRunBuilder.class);
    private final LocationRepository locations = mock(LocationRepository.class);
    private final TideSizeIndex sizeIndex = mock(TideSizeIndex.class);
    private TideAlmanacSource source;

    @BeforeEach
    void setUp() {
        source = new TideAlmanacSource(lunar, runBuilder, locations, sizeIndex, new ComingUpScoringProperties());
        when(locations.findCoastalLocations()).thenReturn(coastal);
        // Three spring days with a near-miss day on each side.
        when(sizeIndex.measure(coastal, MONDAY.minusDays(SLACK_DAYS), WEDNESDAY.plusDays(SLACK_DAYS)))
                .thenReturn(new TideSizeIndex.Sizes(
                Set.of(MONDAY, TUESDAY, WEDNESDAY), Set.of(), true,
                Map.of(MONDAY.minusDays(1), 1.25, WEDNESDAY.plusDays(1), 1.25)));
    }

    private static TideRunDay day(String range, boolean peak) {
        return new TideRunDay("SPRING RUN", 1, 3, "Mon", "Bamburgh Beach", range, "+0.8 m", "4.9 m", "06:20",
                "19:44", null, List.of(), "peak range", false, null, new TideRunDay.RosterAlignment(3, 0, 4), peak,
                null);
    }

    private static TideRunBuilder.EventWater water(int minutes, long gap, boolean aligned) {
        return new TideRunBuilder.EventWater(minutes, gap, aligned);
    }

    private void builds(boolean king, Map<LocalDate, TideRunDay> days,
            Map<LocalDate, TideRunBuilder.EventWaters> waters) {
        when(runBuilder.buildWithEventWaters(List.of(MONDAY, TUESDAY, WEDNESDAY), coastal, king))
                .thenReturn(new TideRunBuilder.RunBuild(days, waters));
        if (king) {
            when(lunar.classifyTide(TUESDAY)).thenReturn(LunarTideType.KING_TIDE);
        }
    }

    private void assertGolden(boolean king, String expected) {
        AlmanacEvent event = source.events(MONDAY, WEDNESDAY).getFirst();
        verify(runBuilder).buildWithEventWaters(List.of(MONDAY, TUESDAY, WEDNESDAY), coastal, king);
        String json = jsonMapper.writeValueAsString(event);
        JsonNode actual = jsonMapper.readTree(json);
        JsonNode golden = jsonMapper.readTree(expected);
        assertThat(actual.propertyNames()).containsExactlyElementsOf(golden.propertyNames());
        assertThat(actual).isEqualTo(golden);
    }

    @Test
    @DisplayName("a peak day with a sunrise and a sunset water, a partly measured run and shoulder dates")
    void peakRun() {
        builds(false,
                Map.of(MONDAY, day("3.9 m", false), TUESDAY, day("4.6 m", true)),
                Map.of(TUESDAY, new TideRunBuilder.EventWaters(water(400, -20, true), water(1200, 90, false))));

        assertGolden(false, """
                {"startDate":"2026-09-07","endDate":"2026-09-09","kind":"ALMANAC",
                "type":"spring-tide","title":"Spring tide run",
                "detail":"The moon's alignment pulls the tide further out and further in than \
                usual, so the foreshore is at its widest and the high water at its highest.",
                "meta":{"range":"4.6 m","rangeAnomaly":"+0.8 m","highWater":"4.9 m",
                "sunriseHw":"06:40","sunriseHwGap":"-20","sunriseHwDate":"2026-09-08","sunriseHwAligned":"true",
                "sunsetHw":"20:00","sunsetHwGap":"90","sunsetHwDate":"2026-09-08",
                "eventWaterPartial":"true","location":"Bamburgh Beach","peakDate":"2026-09-08",
                "shoulderDates":"2026-09-06,2026-09-10"},
                "datesOnly":false}""");
    }

    @Test
    @DisplayName("a king run with no flagged peak says where its figures came from and that it is partial")
    void kingRunWithoutPeak() {
        builds(true,
                Map.of(TUESDAY, day("5.1 m", false), WEDNESDAY, day("4.6 m", false)),
                Map.of(WEDNESDAY, new TideRunBuilder.EventWaters(null, water(1197, 23, true))));

        assertGolden(true, """
                {"startDate":"2026-09-07","endDate":"2026-09-09","kind":"ALMANAC",
                "type":"king-tide","title":"King tide run",
                "detail":"A spring tide falling near the moon's closest approach — the largest \
                tidal range of the cycle, and the one worth planning a coastal shoot around.",
                "meta":{"range":"5.1 m","rangeAnomaly":"+0.8 m","highWater":"4.9 m",
                "sunsetHw":"19:57","sunsetHwGap":"23","sunsetHwDate":"2026-09-09","sunsetHwAligned":"true",
                "eventWaterPartial":"true","location":"Bamburgh Beach","figuresFrom":"2026-09-08",
                "partialCoverage":"true","shoulderDates":"2026-09-06,2026-09-10"},
                "datesOnly":false}""");
    }

    @Test
    @DisplayName("a run with nothing derivable carries dates and no meta at all, not even its shoulders")
    void datesOnlyRun() {
        builds(false, Map.of(), Map.of(MONDAY, new TideRunBuilder.EventWaters(water(400, -20, true), null)));

        assertGolden(false, """
                {"startDate":"2026-09-07","endDate":"2026-09-09","kind":"ALMANAC",
                "type":"spring-tide","title":"Spring tide run",
                "detail":"The moon's alignment pulls the tide further out and further in than \
                usual, so the foreshore is at its widest and the high water at its highest.",
                "datesOnly":true}""");
    }
}
