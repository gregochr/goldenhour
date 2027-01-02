package com.gregochr.goldenhour.service.ask;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.AstroConditionsEntity;
import com.gregochr.goldenhour.entity.AuroraForecastResultEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.AlmanacEvent;
import com.gregochr.goldenhour.model.AlmanacKind;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingEventSummary;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.BriefingWindow;
import com.gregochr.goldenhour.model.CoverageReason;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.model.HotTopic;
import com.gregochr.goldenhour.model.LocationTideFact;
import com.gregochr.goldenhour.model.PlanRenderedEvent;
import com.gregochr.goldenhour.model.WarningDto;
import com.gregochr.goldenhour.model.WarningsResponse;
import com.gregochr.goldenhour.model.comingup.ComingUpCoincidenceLine;
import com.gregochr.goldenhour.model.comingup.ComingUpEntry;
import com.gregochr.goldenhour.model.comingup.ComingUpResponse;
import com.gregochr.goldenhour.repository.AstroConditionsRepository;
import com.gregochr.goldenhour.repository.AuroraForecastResultRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.AlmanacService;
import com.gregochr.goldenhour.service.AstroConditionsService;
import com.gregochr.goldenhour.service.BriefingService;
import com.gregochr.goldenhour.service.SolarEventFreshness;
import com.gregochr.goldenhour.service.TravelDayService;
import com.gregochr.goldenhour.service.aurora.AuroraForecastRunService;
import com.gregochr.goldenhour.service.aurora.AuroraStateCache;
import com.gregochr.goldenhour.service.aurora.TriggerType;
import com.gregochr.goldenhour.service.warnings.WarningService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import tools.jackson.databind.MapperFeature;
import tools.jackson.databind.SerializationFeature;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static com.gregochr.goldenhour.service.ask.AskFixtures.NOW;
import static com.gregochr.goldenhour.service.ask.AskFixtures.TODAY;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * Golden pins for the whole {@link AskSnapshot} the paid Ask model reads: byte for byte, key order included, over
 * night windows, later windows, missing data and a UK day boundary. Also pins the logger name of the fail-soft
 * warnings. Sets in the fixtures hold one element, because {@code Set.copyOf} iteration order varies between JVMs.
 */
class AskSnapshotBuilderGoldenTest {

    private static final JsonMapper MAPPER = JsonMapper.builder()
            .disable(MapperFeature.SORT_PROPERTIES_ALPHABETICALLY)
            .enable(SerializationFeature.INDENT_OUTPUT)
            .build();

    private static final LocalDate TOMORROW = TODAY.plusDays(1);
    private static final LocalDate LATER = TODAY.plusDays(3);
    private static final Instant AFTERNOON = Instant.parse("2026-10-05T14:00:00Z");

    private final BriefingService briefingService = mock(BriefingService.class);
    private final TravelDayService travelDayService = mock(TravelDayService.class);
    private final AlmanacService almanacService = mock(AlmanacService.class);
    private final SolarEventFreshness freshness = mock(SolarEventFreshness.class);
    private final AstroConditionsRepository astroRepository = mock(AstroConditionsRepository.class);
    private final AuroraForecastResultRepository auroraRepository = mock(AuroraForecastResultRepository.class);
    private final AstroConditionsService astroService = mock(AstroConditionsService.class);
    private final AuroraForecastRunService nightSelector = mock(AuroraForecastRunService.class);
    private final AuroraStateCache stateCache = new AuroraStateCache();
    private final AskAreas areas = mock(AskAreas.class);
    private final LocationRepository locationRepository = mock(LocationRepository.class);
    private final WarningService warningService = mock(WarningService.class);

    private final ListAppender<ILoggingEvent> logs = new ListAppender<>();
    private Logger hostLogger;

    @BeforeEach
    void attachLog() {
        hostLogger = (Logger) LoggerFactory.getLogger(AskSnapshotBuilder.class);
        logs.start();
        hostLogger.addAppender(logs);
    }

    @AfterEach
    void detachLog() {
        hostLogger.detachAppender(logs);
    }

    private AskSnapshotBuilder builderAt(LocalDateTime nowUtc) {
        when(freshness.now()).thenReturn(nowUtc);
        return new AskSnapshotBuilder(briefingService, travelDayService, almanacService, freshness,
                AskFixtures.clockAt(nowUtc), astroRepository, auroraRepository, astroService, nightSelector,
                stateCache, areas, locationRepository, warningService);
    }

    private static String json(AskSnapshot snapshot) {
        return MAPPER.writeValueAsString(snapshot) + "\n";
    }

    private static String golden(String name) throws IOException {
        try (InputStream in = AskSnapshotBuilderGoldenTest.class.getResourceAsStream("/ask/snapshot/" + name)) {
            assertThat(in).as(name).isNotNull();
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    private static LocationEntity place(long id, String name, String region, LocationType type) {
        return LocationEntity.builder().id(id).name(name).lat(54.9 + id / 100.0).lon(-1.6).bortleClass(3)
                .skyBrightnessSqm(21.5).locationType(Set.of(type))
                .region(RegionEntity.builder().name(region).build()).build();
    }

    private static AstroConditionsEntity astro(LocationEntity location, LocalDate date, Instant run, int stars) {
        return AstroConditionsEntity.builder().location(location).forecastDate(date).runTimestamp(run).stars(stars)
                .summary("Astro " + location.getName()).cloudExplanation("Clear").visibilityExplanation("Good")
                .moonExplanation("Dark").moonPhase("NEW_MOON").moonIlluminationPct(1.5).build();
    }

    private static AuroraForecastResultEntity aurora(LocationEntity location, LocalDate date, int stars,
            boolean triaged) {
        return aurora(location, date, stars, triaged, AFTERNOON);
    }

    private static AuroraForecastResultEntity aurora(LocationEntity location, LocalDate date, int stars,
            boolean triaged, Instant run) {
        return AuroraForecastResultEntity.builder().location(location).forecastDate(date).runTimestamp(run)
                .stars(stars).summary("Aurora " + location.getName()).triaged(triaged)
                .triageReason(triaged ? "Overcast" : null).alertLevel("MODERATE").maxKp(6.0).build();
    }

    private static BriefingEventSummary withFacts(TargetType type, LocalDateTime at, LocationTideFact... facts) {
        BriefingWindow window = AskFixtures.withFacts(
                AskFixtures.window(at, DisplayVerdict.WORTH_IT, 4, null), facts);
        return AskFixtures.summary(type, window, AskFixtures.blankedRegion("Coast", CoverageReason.UNKNOWN));
    }

    private static HotTopic topic(String type, LocalDate date, String safetyNote, String eventType) {
        return new HotTopic(type, type + " label", "detail", date, 1, null, List.of("Coast"), "description", null,
                eventType, null, null, null, null, null, null, null, null, null, safetyNote, null, null, null);
    }

    private static ComingUpEntry entry(String type, String title, LocalDate start, String detail) {
        return ComingUpEntry.from(new AlmanacEvent(start, start, AlmanacKind.ALMANAC, type, title, detail, Map.of(),
                List.of()), TODAY);
    }

    private void nightRows(LocalDate tonight) {
        LocationEntity whitby = place(1L, "Whitby", "Coast", LocationType.LANDSCAPE);
        LocationEntity kielder = place(2L, "Kielder", "Dales", LocationType.LANDSCAPE);
        LocationEntity wood = place(3L, "Wood", "Dales", LocationType.WOODLAND);
        when(nightSelector.currentNightDate()).thenReturn(tonight);
        when(astroRepository.findByForecastDateFetchingLocation(tonight)).thenReturn(List.of(
                astro(whitby, tonight, AFTERNOON, 5), astro(kielder, tonight, AFTERNOON.minusSeconds(86_400), 5),
                astro(wood, tonight, AFTERNOON, 5)));
        when(auroraRepository.findByForecastDateAndSimulatedFalseFetchingLocation(tonight)).thenReturn(List.of(
                aurora(whitby, tonight, 4, false, AFTERNOON.minusSeconds(3_600)),
                aurora(kielder, tonight, 3, true)));
        when(auroraRepository.findByForecastDateAndSimulatedFalseFetchingLocation(tonight.plusDays(1)))
                .thenReturn(List.of(aurora(kielder, tonight.plusDays(1), 2, false)));
        when(astroService.resolveNightWindow(org.mockito.ArgumentMatchers.argThat(
                (AstroConditionsEntity r) -> r != null && r.getForecastDate().equals(tonight))))
                .thenReturn(new AstroConditionsService.NightWindow(tonight.atTime(18, 30),
                        tonight.plusDays(1).atTime(5, 0)));
    }

    private void rich() {
        BriefingSlot coastal = AskFixtures.coastalNearest(1L, "Bamburgh", 4, "HIGH", true, "high water",
                "HW 06:42").withClaudeScores(4, 4, 62, 71, "Clear horizon.", "Glow");
        BriefingSlot outlier = AskFixtures.outlier(AskFixtures.slot(2L, "Alnmouth", 5));
        BriefingSlot wood = AskFixtures.wood(3L, "Wood", 4);
        BriefingSlot standDown = AskFixtures.standDownSlot(4L, "Cragside");
        BriefingRegion coast = AskFixtures.region("Coast", true, coastal, outlier, wood, standDown);
        BriefingRegion hills = AskFixtures.blankedRegion("Hills", CoverageReason.STOOD_DOWN);
        BriefingWindow sunset = AskFixtures.window(TODAY.atTime(18, 0), DisplayVerdict.WORTH_IT, 5,
                AskFixtures.pick(BriefingWindow.PickKind.values()[0], "Coast", "Bamburgh", 1L));
        BriefingDay today = AskFixtures.day(TODAY, AskFixtures.summary(TargetType.SUNSET, sunset, coast, hills));
        BriefingDay tomorrow = AskFixtures.day(TOMORROW,
                withFacts(TargetType.SUNSET, TOMORROW.atTime(18, 0),
                        AskFixtures.fact(5L, "Seahouses", "LOW", false, "low water")),
                AskFixtures.summary(TargetType.SUNRISE,
                        AskFixtures.window(TOMORROW.atTime(5, 40), DisplayVerdict.MAYBE, 3, null), coast));
        BriefingDay later = AskFixtures.day(LATER,
                withFacts(TargetType.SUNSET, LATER.atTime(18, 0),
                        AskFixtures.factNearest(5L, "Seahouses", "MID", false, "wants low", "LW 17:00"),
                        AskFixtures.fact(99L, "Unknown", "HIGH", true, "x")),
                withFacts(TargetType.SUNRISE, LATER.atTime(5, 40),
                        AskFixtures.fact(1L, "Bamburgh", "HIGH", true, "high water")));
        DailyBriefingResponse briefing = new DailyBriefingResponse(AskFixtures.GENERATED_AT, "headline",
                List.of(later, today, tomorrow), null, null, true,
                List.of(topic("ECLIPSE", TODAY, "Use a filter", "SUNSET"), topic("AURORA", TOMORROW, null, "NIGHT")),
                List.of(new PlanRenderedEvent(TODAY, TargetType.SUNSET),
                        new PlanRenderedEvent(TOMORROW, TargetType.SUNRISE),
                        new PlanRenderedEvent(TOMORROW, TargetType.SUNSET)));
        when(briefingService.getCachedBriefingForApi()).thenReturn(briefing);
        when(travelDayService.isTravelDay(TOMORROW)).thenReturn(false);
        ComingUpEntry merged = entry("lunar-eclipse", "Lunar eclipse", LATER, "partial")
                .withCoincidence(List.of(new ComingUpCoincidenceLine("sky", "Supermoon", "facts", "SUPERMOON")));
        when(almanacService.getFeed(AlmanacService.DEFAULT_DAYS)).thenReturn(new ComingUpResponse(TODAY, null, null,
                List.of(entry("eclipse", "Solar eclipse", TOMORROW, null), merged), false));
        when(areas.load()).thenReturn(new AskAreas.Names(
                List.of(new AskSnapshot.Area("Hadrian's Wall", List.of("Roman Wall"), Set.of(1L))),
                Map.of(5L, List.of("The Heugh", "Heugh"))));
        when(locationRepository.findEnabledFetchingRegion()).thenReturn(List.of(
                place(1L, "Bamburgh", "Coast", LocationType.LANDSCAPE),
                place(5L, "Seahouses", "Coast", LocationType.LANDSCAPE)));
        WarningDto live = new WarningDto("W1", "2.0", "AMBER", List.of("SNOW"), 3, 3,
                Instant.parse("2026-10-05T06:00:00Z"), Instant.parse("2026-10-06T18:00:00Z"), null, null, "Snow",
                List.of("Heavy snow."), null, null, null, true, List.of("NE"), null, null, null, Set.of(1L), false,
                null, null, "attribution");
        WarningDto simulated = new WarningDto("W2", "1.0", "RED", List.of(), null, null, null, null, null, null,
                null, List.of(), null, null, null, false, List.of(), null, null, null, Set.of(), true, null, null,
                null);
        when(warningService.served()).thenReturn(new WarningsResponse(true, Instant.parse("2026-10-05T11:55:00Z"),
                false, List.of(live, simulated), "https://example.test/warnings", "attribution"));
        nightRows(TODAY);
        stateCache.evaluate(AlertLevel.MODERATE);
        stateCache.updateTrigger(TriggerType.REALTIME, 6.0);
    }

    @Test
    @DisplayName("golden: windows, later windows, nights, topics, coming up, areas and warnings")
    void rich_snapshot() throws IOException {
        rich();

        AskSnapshot snapshot = builderAt(NOW).build().orElseThrow();

        assertThat(json(snapshot)).isEqualTo(golden("snapshot-rich.json"));
    }

    @Test
    @DisplayName("golden: at 23:30 UTC in summer time it is already tomorrow in the UK, and tonight stays the 5th")
    void ukDayBoundary_snapshot() throws IOException {
        rich();
        LocalDateTime lateEvening = TODAY.atTime(23, 30);

        AskSnapshot snapshot = builderAt(lateEvening).build().orElseThrow();

        assertThat(snapshot.today()).isEqualTo(TOMORROW);
        assertThat(snapshot.nights().tonight()).isEqualTo(TODAY);
        assertThat(json(snapshot)).isEqualTo(golden("snapshot-uk-day-boundary.json"));
    }

    @Test
    @DisplayName("golden: missing data and failing sources degrade to the same snapshot, each logged under the "
            + "builder's logger")
    void missingData_snapshot() throws IOException {
        BriefingRegion region = AskFixtures.region("Coast", false, AskFixtures.slot(null, "Legacy", null));
        List<BriefingDay> days = new ArrayList<>();
        days.add(new BriefingDay(null, List.of()));
        days.add(AskFixtures.day(TODAY,
                AskFixtures.summary(TargetType.SUNSET,
                        AskFixtures.window(null, DisplayVerdict.AWAITING, null, null), region),
                AskFixtures.summaryWithoutWindow(TargetType.SUNRISE, region),
                withFacts(TargetType.HOURLY, TODAY.atTime(13, 0),
                        AskFixtures.fact(1L, "A", "HIGH", true, "x"))));
        days.add(AskFixtures.day(LATER, withFacts(TargetType.SUNSET, LATER.atTime(18, 0),
                AskFixtures.fact(1L, "A", "HIGH", true, "x"))));
        DailyBriefingResponse briefing = new DailyBriefingResponse(null, "headline", days, null, null, false, null,
                List.of(new PlanRenderedEvent(TODAY, TargetType.SUNSET)));
        when(briefingService.getCachedBriefingForApi()).thenReturn(briefing);
        when(almanacService.getFeed(AlmanacService.DEFAULT_DAYS)).thenThrow(new IllegalStateException("almanac"));
        when(areas.load()).thenThrow(new IllegalStateException("areas"));
        when(locationRepository.findEnabledFetchingRegion()).thenThrow(new IllegalStateException("roster"));
        when(warningService.served()).thenThrow(new IllegalStateException("warnings"));
        when(nightSelector.currentNightDate()).thenThrow(new IllegalStateException("nights"));

        AskSnapshot snapshot = builderAt(NOW).build().orElseThrow();

        assertThat(json(snapshot)).isEqualTo(golden("snapshot-missing-data.json"));
        assertThat(logs.list).extracting(ILoggingEvent::getFormattedMessage).containsExactly(
                "[ASK] Could not build the later windows for the snapshot: java.lang.IllegalStateException: roster",
                "[ASK] Could not read the named areas and aliases; building the snapshot without them: "
                        + "java.lang.IllegalStateException: areas",
                "[ASK] Could not read the Coming up feed for the snapshot: java.lang.IllegalStateException: almanac",
                "[ASK] Could not read the night forecasts for the snapshot: java.lang.IllegalStateException: nights",
                "[ASK] Could not read the weather warnings for the snapshot: "
                        + "java.lang.IllegalStateException: warnings");
    }
}
