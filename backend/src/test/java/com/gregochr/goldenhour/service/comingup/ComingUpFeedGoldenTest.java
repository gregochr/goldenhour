package com.gregochr.goldenhour.service.comingup;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.AlmanacEvent;
import com.gregochr.goldenhour.model.AlmanacKind;
import com.gregochr.goldenhour.model.TideStats;
import com.gregochr.goldenhour.model.comingup.ComingUpResponse;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.TideRunBuilder;
import com.gregochr.goldenhour.service.TideService;
import com.gregochr.solarutils.MoonriseMoonsetCalculator;
import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;
import java.util.stream.IntStream;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * Golden JSON of a whole "Coming up" feed: every entry type, both merge shapes (a run hosting a
 * supermoon and a supermoon hosting a run), a king tide, every eclipse kind and several entries at
 * equal dates, so that the served order is pinned. Entry {@code meta} and the family counts are re-written
 * with sorted keys because their records copy them into an order that varies per JVM.
 */
@ExtendWith(MockitoExtension.class)
class ComingUpFeedGoldenTest {

    private static final LocalDate BUILT = LocalDate.of(2027, 9, 1);
    private static final LocationEntity SEAHAM =
            LocationEntity.builder().id(1L).name("Seaham").lat(54.84).lon(-1.33).build();
    private static final List<LocationEntity> ROSTER = List.of(SEAHAM);
    private static final String GOLDEN = "/comingup/coming-up-feed-golden.json";

    @Mock
    private LocationRepository locationRepository;

    @Mock
    private TideRunBuilder tideRunBuilder;

    @Mock
    private TideRunPeakHistory tideRunPeakHistory;

    @Mock
    private DailyRangeHistory dailyRangeHistory;

    @Mock
    private TideService tideService;

    @Test
    @DisplayName("the whole feed serialises exactly as recorded, order included")
    void feedMatchesTheGolden() throws IOException {
        when(locationRepository.findCoastalLocations()).thenReturn(ROSTER);
        when(dailyRangeHistory.sampleFor(SEAHAM, BUILT)).thenReturn(
                new DailyRangeHistory.YearSample(100, 3.26, List.of(3.0, 4.0, 4.5, 5.0), true));
        when(tideService.getTideStats(1L)).thenReturn(Optional.of(new TideStats(
                null, null, null, null, 800L, new BigDecimal("3.1"), null, null, null, 0L, null, null, null, 0L)));
        ComingUpAssembler assembler = new ComingUpAssembler(locationRepository, tideRunBuilder,
                tideRunPeakHistory, dailyRangeHistory, tideService, new ComingUpScoringProperties(),
                new MoonriseMoonsetCalculator());

        ComingUpResponse response = assembler.assemble(BUILT, eligible(), partners());

        assertThat(normalised(response)).isEqualTo(golden());
    }

    private List<AlmanacEvent> eligible() {
        // Spring run: a mature history, a shoulder day, and a smaller range than the king run after it.
        run(sep(3), sep(6), 4.2, mature(), sep(2));
        // King run hosting a shorter supermoon that starts before it.
        run(sep(17), sep(22), 5.4, mature(), null);
        // Spring run hosted by a longer supermoon, cold-start history.
        run(oct(16), oct(17), 4.5, List.of(4.0, 4.1), null);
        // Two runs on identical dates with no derivable peak (so both stay interim).
        when(tideRunBuilder.peakRange(dates(nov(1), nov(4)), ROSTER)).thenReturn(Optional.empty());

        List<AlmanacEvent> events = new ArrayList<>();
        events.add(event(sep(3), sep(6), "spring-tide", "Spring tide run",
                tideMeta("4.2 m", sep(4), sep(2), "07:40", "-10", "true")));
        events.add(event(sep(16), sep(19), "supermoon", "Supermoon", Map.of("peakDate", "2027-09-16")));
        events.add(event(sep(17), sep(22), "king-tide", "King tide run",
                tideMeta("5.4 m", sep(20), null, "18:10", "140", "false")));
        events.add(event(oct(15), oct(18), "supermoon", "Supermoon", Map.of("peakDate", "2027-10-16")));
        events.add(event(oct(16), oct(17), "spring-tide", "Spring tide run",
                tideMeta("4.5 m", oct(16), null, "06:55", "4", "true")));
        events.add(event(nov(1), nov(4), "spring-tide", "Spring tide run", Map.of(
                "rangeAnomaly", "0.4 m above average", "partialCoverage", "true",
                "figuresFrom", "2027-11-02")));
        events.add(event(nov(1), nov(4), "king-tide", "King tide run", Map.of()));
        events.add(event(dec(14), dec(15), "supermoon", "Supermoon", Map.of("peakDate", "2027-12-14")));

        // Everything below shares a date, so only the stated order decides the served one.
        events.add(event(sep(10), sep(10), "meteor", "Meteor one", Map.of("zhr", "100", "ukRate", "80",
                "radiant", "Perseus", "bestHours", "after midnight", "washedOut", "true",
                "moonIllumination", "90%", "lowRadiant", "true")));
        events.add(event(sep(10), sep(10), "meteor", "Meteor two", Map.of("zhr", "20")));
        events.add(event(sep(10), sep(10), "meteor", "Minor meteor", Map.of("minor", "true", "zhr", "5")));
        events.add(event(sep(10), sep(10), "eclipse", "Partial solar eclipse", Map.of(
                "coverage", "62% covered", "maximum", "10:12 · sun 30° up SE",
                "rarity", "the next is in 2030", "location", "Keswick")));
        events.add(event(sep(10), sep(10), "lunar-eclipse", "Total lunar eclipse", Map.of(
                "magnitude", "total", "maximum", "05:12 · moon WSW", "shadow", "in shadow 03:33 → 06:52",
                "seen", "seen from 41 of 57 sites", "next", "Next from the UK: a partial eclipse",
                "since", "September 2025", "location", "Bamburgh")));
        events.add(event(sep(10), sep(10), "lunar-eclipse", "Deep partial lunar eclipse", Map.of(
                "magnitude", "93% in shadow", "shadow", "in shadow 03:33 → sets 06:16")));
        events.add(event(sep(10), sep(10), "lunar-eclipse", "Partial lunar eclipse", Map.of(
                "magnitude", "40% in shadow")));
        events.add(event(sep(10), sep(10), "lunar-eclipse", "Slight partial lunar eclipse", Map.of(
                "magnitude", "7% in shadow", "next", "Next from the UK: a total eclipse")));
        events.add(event(sep(10), sep(11), "equinox", "Autumn equinox", Map.of("peakDate", "2027-09-10")));
        events.add(event(dec(22), dec(22), "solstice", "Winter solstice", Map.of("peakDate", "2027-12-22")));
        events.add(event(sep(10), sep(12), "nlc-season", "Noctilucent cloud season",
                Map.of("startsBeforeWindow", "true", "endsAfterWindow", "true")));
        events.add(new AlmanacEvent(sep(10), sep(10), AlmanacKind.FORECAST, "mystery", "Something new",
                "detail", Map.of(), List.of("Northumberland", "Tyne and Wear")));
        return events;
    }

    private List<AlmanacEvent> partners() {
        // The first pairs with the December supermoon; the second overlaps nothing and is dropped.
        run(dec(13), dec(14), 4.0, mature(), null);
        return List.of(
                event(dec(13), dec(14), "spring-tide", "Partner spring run",
                        tideMeta("4.0 m", dec(13), null, "15:40", "-52", "true")),
                event(dec(27), dec(28), "spring-tide", "Unpaired partner run", Map.of()));
    }

    /** Stubs one run's peak, per-day ranges, year sample, statistics and run-peak history. */
    private void run(LocalDate start, LocalDate end, double range, List<Double> history, LocalDate shoulder) {
        List<LocalDate> runDates = dates(start, end);
        when(tideRunBuilder.peakRange(runDates, ROSTER))
                .thenReturn(Optional.of(new TideRunBuilder.RunPeak(SEAHAM, range)));
        List<LocalDate> wanted = new ArrayList<>(runDates);
        if (shoulder != null) {
            wanted.add(0, shoulder);
        }
        Map<LocalDate, Double> ranges = new LinkedHashMap<>();
        for (LocalDate day : wanted) {
            ranges.put(day, range - 0.04 * ranges.size());
        }
        when(tideRunBuilder.dailyRangesAt(SEAHAM, wanted)).thenReturn(ranges);
        when(tideRunPeakHistory.peakRanges(SEAHAM, ROSTER, BUILT, start)).thenReturn(history);
    }

    /** A run-peak history big enough to score against, with a 3.5 m median. */
    private static List<Double> mature() {
        return IntStream.range(0, 80).mapToObj(i -> 3.0 + i * 0.0125).toList();
    }

    private static Map<String, String> tideMeta(String range, LocalDate peak, LocalDate shoulder,
            String clock, String gap, String aligned) {
        Map<String, String> meta = new TreeMap<>(Map.of(
                "range", range, "location", "Seaham", "peakDate", peak.toString(),
                "sunsetHw", clock, "sunsetHwGap", gap, "sunsetHwDate", peak.toString(),
                "sunsetHwAligned", aligned, "highWater", "kept"));
        meta.put("rangeAnomaly", "1.0 m above average");
        if (shoulder != null) {
            meta.put("shoulderDates", shoulder.toString());
        }
        return meta;
    }

    private static AlmanacEvent event(LocalDate start, LocalDate end, String type, String title,
            Map<String, String> meta) {
        return new AlmanacEvent(start, end, AlmanacKind.ALMANAC, type, title, title + " detail", meta,
                List.of());
    }

    private static List<LocalDate> dates(LocalDate start, LocalDate end) {
        return start.datesUntil(end.plusDays(1)).toList();
    }

    private static LocalDate sep(int day) {
        return LocalDate.of(2027, 9, day);
    }

    private static LocalDate oct(int day) {
        return LocalDate.of(2027, 10, day);
    }

    private static LocalDate nov(int day) {
        return LocalDate.of(2027, 11, day);
    }

    private static LocalDate dec(int day) {
        return LocalDate.of(2027, 12, day);
    }

    private static String normalised(ComingUpResponse response) {
        JsonMapper mapper = JsonMapper.builder().build();
        JsonNode tree = mapper.readTree(mapper.writeValueAsString(response));
        sortKeys(tree.get("counts").get("byFamily"));
        for (JsonNode entry : tree.get("entries")) {
            sortKeys(entry.get("meta"));
        }
        return mapper.writerWithDefaultPrettyPrinter().writeValueAsString(tree) + "\n";
    }

    private static void sortKeys(JsonNode node) {
        if (node instanceof ObjectNode object) {
            Map<String, JsonNode> sorted = new TreeMap<>();
            object.properties().forEach(e -> sorted.put(e.getKey(), e.getValue()));
            object.removeAll();
            sorted.forEach(object::set);
        }
    }

    private static String golden() throws IOException {
        try (InputStream in = ComingUpFeedGoldenTest.class.getResourceAsStream(GOLDEN)) {
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }
    }
}
