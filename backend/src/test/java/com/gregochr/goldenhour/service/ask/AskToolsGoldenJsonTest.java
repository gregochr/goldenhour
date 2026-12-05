package com.gregochr.goldenhour.service.ask;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.BriefingWindow;
import com.gregochr.goldenhour.model.FavouriteLocations;
import com.gregochr.goldenhour.model.HotTopic;
import com.gregochr.goldenhour.model.comingup.ComingUpEntry;
import com.gregochr.goldenhour.service.DriveTimeResolver;
import com.gregochr.goldenhour.service.ask.AskSnapshot.AuroraState;
import com.gregochr.goldenhour.service.ask.AskTools.ComingUpArgs;
import com.gregochr.goldenhour.service.ask.AskTools.HotTopicsArgs;
import com.gregochr.goldenhour.service.ask.AskTools.LookUpPlaceArgs;
import com.gregochr.goldenhour.service.ask.AskTools.RankNightSpotsArgs;
import com.gregochr.goldenhour.service.ask.AskTools.RankSpotsArgs;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import static com.gregochr.goldenhour.service.ask.AskFixtures.TODAY;
import static com.gregochr.goldenhour.service.ask.AskNightFixtures.TOMORROW_NIGHT;
import static com.gregochr.goldenhour.service.ask.AskNightFixtures.TONIGHT;
import static com.gregochr.goldenhour.service.ask.AskNightFixtures.astro;
import static com.gregochr.goldenhour.service.ask.AskNightFixtures.astroNight;
import static com.gregochr.goldenhour.service.ask.AskNightFixtures.aurora;
import static com.gregochr.goldenhour.service.ask.AskNightFixtures.auroraNight;
import static com.gregochr.goldenhour.service.ask.AskNightFixtures.canopy;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * Characterisation of the six Ask tools through the {@link AskTools} facade: each case's result is serialised
 * exactly as the model reads it ({@code AskToolResult#content}, the conversation's mapper and character cap
 * included) and compared byte for byte with a file under {@code src/test/resources/ask/golden}, beside a
 * {@code .state.txt} of what the conversation recorded (trace, evidence, flags, companion pairing). A refactor of a
 * tool must leave every file untouched. Run with {@code -Dgolden.update=true} to rewrite them.
 */
class AskToolsGoldenJsonTest {

    private static final Path GOLDEN = Path.of("src/test/resources/ask/golden");
    private static final boolean UPDATE = Boolean.getBoolean("golden.update");
    private static final LocalDate TOMORROW = TODAY.plusDays(1);

    private static final String TODAY_SUNSET = "2026-10-05_sunset";

    private static final AskUserContext.Home HOME = new AskUserContext.Home(54.9, -1.6, 22);
    private static final FavouriteLocations STARS =
            new FavouriteLocations(Set.of(2L, 8L), Map.of(8L, "Hadrian's Wall"));

    private static final AskUserContext USER_LESS = AskUserContext.userLess();
    private static final AskUserContext PRO = new AskUserContext(7L, UserRole.PRO_USER, true);
    private static final AskUserContext PRO_NO_DRIVE = new AskUserContext(7L, UserRole.PRO_USER, false);
    private static final AskUserContext PRO_HOME = new AskUserContext(7L, UserRole.PRO_USER, true, HOME);
    private static final AskUserContext PRO_STARS = new AskUserContext(7L, UserRole.PRO_USER, true, HOME, STARS);
    private static final AskUserContext LITE = new AskUserContext(8L, UserRole.LITE_USER, true);

    private static final Map<Long, AskLocationNames.Place> PLACES = Map.of(
            1L, new AskLocationNames.Place("Alnmouth", 54.95, -1.62),
            2L, new AskLocationNames.Place("Bamburgh", 55.60, -1.70),
            3L, new AskLocationNames.Place("Craster", 54.90, -1.50),
            7L, new AskLocationNames.Place("Steel Rigg", 55.00, -2.30));

    private final ObjectMapper mapper = new ObjectMapper().registerModule(new JavaTimeModule());
    private final DriveTimeResolver driveTimes = mock(DriveTimeResolver.class);

    /** One golden case: a fresh conversation, one tool call, and the files its output is held to. */
    private record Case(String name, boolean error, Supplier<AskTools> tools,
            Function<AskTools, AskToolResult<?>> call) {
    }

    // -- the fixed snapshots ------------------------------------------------------------------

    private static AskSnapshot solar(List<HotTopic> topics, List<ComingUpEntry> almanac) {
        BriefingSlot caw = AskFixtures.outlier(AskFixtures.slot(6L, "Caw Gap", 5));
        BriefingRegion coast = AskFixtures.region("Coast", true,
                AskFixtures.coastal(1L, "Alnmouth", 4, "HIGH", true),
                AskFixtures.coastal(2L, "Bamburgh", 4, "LOW", false),
                AskFixtures.coastal(3L, "Craster", 3, "MID", true),
                AskFixtures.withHeadline(AskFixtures.slot(5L, "Embleton", 4), "Big sky over the dunes"),
                caw);
        BriefingRegion hills = AskFixtures.region("Hills", true,
                AskFixtures.slot(7L, "Steel Rigg", 4), AskFixtures.slot(8L, "Housesteads", 3));
        BriefingWindow.Pick best = AskFixtures.pick(BriefingWindow.PickKind.BEST, "Coast", "Alnmouth", 1L);
        var briefing = AskFixtures.briefing(List.of(
                AskFixtures.sunsetDay(TODAY, best, coast, hills),
                AskFixtures.sunsetDay(TOMORROW, null, coast, hills)), topics);
        return AskFixtures.snapshotOf(briefing, almanac).withNames(
                List.of(new AskSnapshot.Area("Hadrian's Wall", List.of("Hadrian Wall", "Roman Wall"), Set.of(7L, 8L)),
                        new AskSnapshot.Area("Empty Area", List.of(), Set.of(99L))),
                Map.of(7L, List.of("The Rigg")));
    }

    private static AskSnapshot.NightSpot far(long id, String name, Integer astroStars, Integer auroraStars) {
        return new AskSnapshot.NightSpot(id, name, "Hills", 56.5, -3.0, false, 2, 21.8, astroStars,
                astroStars == null ? null : "Astro summary", "Clear skies", "Excellent", "Dark", "NEW_MOON", 1.0,
                auroraStars, auroraStars == null ? null : "Aurora summary", false, null, "MODERATE", 6.0);
    }

    private static AskSnapshot withNights(AskSnapshot base) {
        AskSnapshot nights = AskNightFixtures.withNights(base, new AuroraState("MODERATE", 6.0),
                astroNight(TONIGHT, astro(11L, "Whitby", "Coast", 5, 3), astro(2L, "Bamburgh", "Coast", 4, 3),
                        astro(12L, "Seahouses", "Coast", 3, 4), astro(7L, "Steel Rigg", "Hills", 4, 2),
                        canopy(astro(13L, "Hollin Wood", "Coast", 5, 2)), far(15L, "Ben Lawers", 4, null)),
                auroraNight(TONIGHT, aurora(11L, "Whitby", "Coast", 5, 4, 3),
                        aurora(14L, "Kielder", "Hills", null, 3, 2), far(15L, "Ben Lawers", 4, 3)),
                astroNight(TOMORROW_NIGHT, astro(11L, "Whitby", "Coast", 3, 3)));
        return nights.withNames(base.areas(), base.locationAliases());
    }

    private static AskSnapshot noNightForecast(AskSnapshot base) {
        return new AskSnapshot(base.generatedAt(), base.runLabel(), base.today(), base.windows(), base.hotTopics(),
                base.comingUp(), base.briefingStale(), new AskSnapshot.Nights(null, List.of(), null));
    }

    private static AskSnapshot snapshot() {
        return withNights(solar(List.of(
                AskFixtures.topic("AURORA", "Aurora", "Kp 6", TODAY, List.of()),
                AskFixtures.topic("KING_TIDE", "King tide", "Big", TOMORROW, List.of("Coast")),
                AskFixtures.topic("ECLIPSE", "Partial solar eclipse", "62% covered", TOMORROW, List.of())
                        .withSafety("Certified solar filter on the lens.")),
                List.of(AskSnapshotBuilderTest.almanacEntry("SUPERMOON", "Supermoon", TODAY.plusDays(3),
                        TODAY.plusDays(3), "Big moon"))));
    }

    private static AskSnapshot warned() {
        return snapshot().withWarnings(AskWarningFixtures.served(
                AskWarningFixtures.warning("W1", "AMBER", List.of("SNOW", "WIND"), 1L, 2L)));
    }

    private Supplier<AskTools> as(AskUserContext user) {
        return as(snapshot(), user);
    }

    private Supplier<AskTools> as(AskSnapshot snapshot, AskUserContext user) {
        when(driveTimes.getAllMinutes(7L)).thenReturn(Map.of(1L, 20, 2L, 45, 3L, 30, 5L, 50, 7L, 25, 8L, 70, 11L, 40,
                15L, 300));
        return () -> new AskTools(snapshot, user, AskScope.ALL, driveTimes, mapper, () -> PLACES);
    }

    private Supplier<AskTools> bound(AskUserContext user) {
        return () -> new AskTools(snapshot(), user, AskScope.ALL, driveTimes, mapper, () -> PLACES,
                List.of(TODAY_SUNSET));
    }

    private static RankSpotsArgs spots(List<String> windows, List<String> regions, Boolean coastal, String tide,
            Integer drive, Boolean nearHome, Integer limit, String area, Boolean favourites) {
        return new RankSpotsArgs(windows, regions, coastal, tide, drive, nearHome, limit, area, favourites);
    }

    private static RankNightSpotsArgs night(String night, String kind, List<String> regions, Integer minStars,
            Integer maxBortle, Integer drive, Boolean nearHome, Integer limit, String area) {
        return new RankNightSpotsArgs(night, kind, regions, minStars, maxBortle, drive, nearHome, limit, area);
    }

    private List<Case> rankSpotsCases() {
        List<Case> c = new ArrayList<>();
        c.add(new Case("rank_spots-region", false, as(USER_LESS), t -> t.rankSpots(
                spots(null, List.of("coast"), null, null, null, null, 3, null, null))));
        c.add(new Case("rank_spots-plain-all-windows", false, as(USER_LESS), t -> t.rankSpots(null)));
        c.add(new Case("rank_spots-one-window-held-back", false, as(USER_LESS), t -> t.rankSpots(
                spots(List.of(TODAY_SUNSET), null, null, null, null, null, 8, null, null))));
        c.add(new Case("rank_spots-favourites-asked", false, as(PRO_STARS), t -> t.rankSpots(
                spots(List.of(TODAY_SUNSET), null, null, null, null, null, 5, null, true))));
        c.add(new Case("rank_spots-favourites-companion", false, as(PRO_STARS), t -> t.rankSpots(
                spots(List.of(TODAY_SUNSET), null, null, null, null, null, 3, null, null))));
        c.add(new Case("rank_spots-favourites-none-bookmarked", false, as(PRO), t -> t.rankSpots(
                spots(null, null, null, null, null, null, null, null, true))));
        c.add(new Case("rank_spots-favourites-no-user", true, as(USER_LESS), t -> t.rankSpots(
                spots(null, null, null, null, null, null, null, null, true))));
        c.add(new Case("rank_spots-drive-cap", false, as(PRO), t -> t.rankSpots(
                spots(List.of(TODAY_SUNSET), null, null, null, 30, null, 8, null, null))));
        c.add(new Case("rank_spots-drive-no-times", false, as(PRO_NO_DRIVE), t -> t.rankSpots(
                spots(null, null, null, null, 30, null, null, null, null))));
        c.add(new Case("rank_spots-drive-too-small", true, as(PRO), t -> t.rankSpots(
                spots(null, null, null, null, 0, null, null, null, null))));
        c.add(new Case("rank_spots-drive-no-user", true, as(USER_LESS), t -> t.rankSpots(
                spots(null, null, null, null, 30, null, null, null, null))));
        c.add(new Case("rank_spots-tide-state", false, as(USER_LESS), t -> t.rankSpots(
                spots(List.of(TODAY_SUNSET), null, null, " high ", null, null, 8, null, null))));
        c.add(new Case("rank_spots-tide-state-bad", true, as(USER_LESS), t -> t.rankSpots(
                spots(null, null, null, "FLOOD", null, null, null, null, null))));
        c.add(new Case("rank_spots-coastal-only", false, as(USER_LESS), t -> t.rankSpots(
                spots(List.of(TODAY_SUNSET), null, true, null, null, null, 8, null, null))));
        c.add(new Case("rank_spots-area", false, as(PRO), t -> t.rankSpots(
                spots(List.of(TODAY_SUNSET), null, null, null, null, null, 8, "hadrians wall", null))));
        c.add(new Case("rank_spots-area-empty-pool", false, as(PRO), t -> t.rankSpots(
                spots(null, null, null, null, null, null, null, "Empty Area", null))));
        c.add(new Case("rank_spots-area-unknown", true, as(PRO), t -> t.rankSpots(
                spots(null, null, null, null, null, null, null, "Atlantis", null))));
        c.add(new Case("rank_spots-area-no-user", true, as(USER_LESS), t -> t.rankSpots(
                spots(null, null, null, null, null, null, null, "Hadrian's Wall", null))));
        c.add(new Case("rank_spots-near-home", false, as(PRO_HOME), t -> t.rankSpots(
                spots(List.of(TODAY_SUNSET), null, null, null, null, true, 8, null, null))));
        c.add(new Case("rank_spots-near-home-nothing", false, as(PRO_HOME), t -> t.rankSpots(
                spots(List.of(TODAY_SUNSET), List.of("Hills"), null, null, null, true, 8, null, null))));
        c.add(new Case("rank_spots-near-home-no-home", false, as(PRO), t -> t.rankSpots(
                spots(null, null, null, null, null, true, null, null, null))));
        c.add(new Case("rank_spots-near-home-no-user", true, as(USER_LESS), t -> t.rankSpots(
                spots(null, null, null, null, null, true, null, null, null))));
        c.add(new Case("rank_spots-no-matches", false, as(USER_LESS), t -> t.rankSpots(
                spots(List.of(TODAY_SUNSET), List.of("Hills"), true, null, null, null, null, null, null))));
        c.add(new Case("rank_spots-unknown-window", true, as(USER_LESS), t -> t.rankSpots(
                spots(List.of("2026-10-09_sunset"), null, null, null, null, null, null, null, null))));
        c.add(new Case("rank_spots-unknown-region", true, as(USER_LESS), t -> t.rankSpots(
                spots(null, List.of("Narnia"), null, null, null, null, null, null, null))));
        c.add(new Case("rank_spots-warnings-first-result", false, as(warned(), PRO), t -> t.rankSpots(
                spots(List.of(TODAY_SUNSET), null, null, null, null, null, 3, null, null))));
        c.add(new Case("rank_spots-window-bound", false, bound(USER_LESS), t -> t.rankSpots(
                spots(List.of(TODAY_SUNSET, "2026-10-06_sunset"), null, null, null, null, null, 4, null, null))));
        c.add(new Case("rank_spots-window-bound-none-left", true, bound(USER_LESS), t -> t.rankSpots(
                spots(List.of("2026-10-06_sunset"), null, null, null, null, null, null, null, null))));
        return c;
    }

    private List<Case> rankNightSpotsCases() {
        List<Case> c = new ArrayList<>();
        c.add(new Case("rank_night_spots-astro-only", false, as(PRO), t -> t.rankNightSpots(
                night("tonight", "astro", null, null, null, null, null, null, null))));
        c.add(new Case("rank_night_spots-aurora-only", false, as(PRO), t -> t.rankNightSpots(
                night("tonight", "aurora", null, null, null, null, null, null, null))));
        c.add(new Case("rank_night_spots-both", false, as(PRO), t -> t.rankNightSpots(null)));
        c.add(new Case("rank_night_spots-lite-no-aurora", false, as(LITE), t -> t.rankNightSpots(null)));
        c.add(new Case("rank_night_spots-lite-aurora-kind", false, as(LITE), t -> t.rankNightSpots(
                night(null, "aurora", null, null, null, null, null, null, null))));
        c.add(new Case("rank_night_spots-user-less", false, as(USER_LESS), t -> t.rankNightSpots(
                night("Tomorrow Night", "any", null, null, null, null, null, null, null))));
        c.add(new Case("rank_night_spots-missing-aurora-note", false, as(PRO), t -> t.rankNightSpots(
                night("tomorrow", "aurora", null, null, null, null, null, null, null))));
        c.add(new Case("rank_night_spots-tomorrow-both", false, as(PRO), t -> t.rankNightSpots(
                night("2026-10-06", null, null, null, null, null, null, null, null))));
        c.add(new Case("rank_night_spots-home-radius", false, as(PRO_HOME), t -> t.rankNightSpots(
                night("tonight", "any", null, null, null, null, true, null, null))));
        c.add(new Case("rank_night_spots-home-radius-nothing", false, as(PRO_HOME), t -> t.rankNightSpots(
                night("tonight", "astro", List.of("Hills"), 5, null, null, true, null, null))));
        c.add(new Case("rank_night_spots-no-home", false, as(PRO), t -> t.rankNightSpots(
                night(null, null, null, null, null, null, true, null, null))));
        c.add(new Case("rank_night_spots-named-night-missing", true, as(PRO), t -> t.rankNightSpots(
                night("next week", null, null, null, null, null, null, null, null))));
        c.add(new Case("rank_night_spots-bad-kind", true, as(PRO), t -> t.rankNightSpots(
                night(null, "meteors", null, null, null, null, null, null, null))));
        c.add(new Case("rank_night_spots-region-filter", false, as(PRO), t -> t.rankNightSpots(
                night("tonight", "astro", List.of("hills"), null, null, null, null, 1, null))));
        c.add(new Case("rank_night_spots-region-no-places", false, as(PRO), t -> t.rankNightSpots(
                night("tomorrow", "astro", List.of("Hills"), null, null, null, null, null, null))));
        c.add(new Case("rank_night_spots-unknown-region", true, as(PRO), t -> t.rankNightSpots(
                night(null, null, List.of("Narnia"), null, null, null, null, null, null))));
        c.add(new Case("rank_night_spots-bortle-and-stars", false, as(PRO), t -> t.rankNightSpots(
                night("tonight", "astro", null, 4, 2, null, null, null, null))));
        c.add(new Case("rank_night_spots-drive-cap", false, as(PRO), t -> t.rankNightSpots(
                night("tonight", "astro", null, null, null, 45, null, null, null))));
        c.add(new Case("rank_night_spots-drive-no-times", false, as(PRO_NO_DRIVE), t -> t.rankNightSpots(
                night(null, null, null, null, null, 30, null, null, null))));
        c.add(new Case("rank_night_spots-drive-too-small", true, as(PRO), t -> t.rankNightSpots(
                night(null, null, null, null, null, 0, null, null, null))));
        c.add(new Case("rank_night_spots-area", false, as(PRO), t -> t.rankNightSpots(
                night("tonight", "astro", null, null, null, null, null, null, "Hadrian's Wall"))));
        c.add(new Case("rank_night_spots-area-nothing-in-scope", false, as(PRO), t -> t.rankNightSpots(
                night("tonight", "astro", null, null, null, null, null, null, "Empty Area"))));
        c.add(new Case("rank_night_spots-area-unknown", true, as(PRO), t -> t.rankNightSpots(
                night(null, null, null, null, null, null, null, null, "Atlantis"))));
        c.add(new Case("rank_night_spots-area-no-user", true, as(USER_LESS), t -> t.rankNightSpots(
                night(null, null, null, null, null, null, null, null, "Hadrian's Wall"))));
        c.add(new Case("rank_night_spots-nothing-matches", false, as(PRO), t -> t.rankNightSpots(
                night("tonight", "astro", null, null, 1, null, null, null, null))));
        c.add(new Case("rank_night_spots-area-nothing-matches", false, as(PRO), t -> t.rankNightSpots(
                night("tonight", "astro", null, 5, null, null, null, null, "Hadrian's Wall"))));
        c.add(new Case("rank_night_spots-no-night-forecast", false, as(noNightForecast(snapshot()), PRO),
                t -> t.rankNightSpots(null)));
        c.add(new Case("rank_night_spots-warnings-first-result", false, as(warned(), PRO), t -> t.rankNightSpots(
                night("tonight", "astro", null, null, null, null, null, 2, null))));
        return c;
    }

    private List<Case> otherToolCases() {
        List<Case> c = new ArrayList<>();
        c.add(new Case("list_windows-user-less", false, as(USER_LESS), AskTools::listWindows));
        c.add(new Case("list_windows-pro", false, as(PRO), AskTools::listWindows));
        c.add(new Case("list_windows-warnings-first-result", false, as(warned(), PRO), AskTools::listWindows));
        c.add(new Case("look_up_place-exact", false, as(PRO), t -> t.lookUpPlace(
                new LookUpPlaceArgs("Alnmouth", List.of(TODAY_SUNSET)))));
        c.add(new Case("look_up_place-area", false, as(PRO), t -> t.lookUpPlace(
                new LookUpPlaceArgs("how is hadrians wall", null))));
        c.add(new Case("look_up_place-alias", false, as(PRO), t -> t.lookUpPlace(
                new LookUpPlaceArgs("the rigg", null))));
        c.add(new Case("look_up_place-held-back-and-wood", false, as(PRO), t -> t.lookUpPlace(
                new LookUpPlaceArgs("Caw Gap", null))));
        c.add(new Case("look_up_place-not-found", false, as(USER_LESS), t -> t.lookUpPlace(
                new LookUpPlaceArgs("Atlantis", null))));
        c.add(new Case("look_up_place-misspelt", false, as(USER_LESS), t -> t.lookUpPlace(
                new LookUpPlaceArgs("Alnmouh", null))));
        c.add(new Case("look_up_place-no-name", true, as(USER_LESS), t -> t.lookUpPlace(
                new LookUpPlaceArgs(" ", null))));
        c.add(new Case("get_hot_topics-all", false, as(USER_LESS), t -> t.getHotTopics(null)));
        c.add(new Case("get_hot_topics-filtered", false, as(PRO), t -> t.getHotTopics(
                new HotTopicsArgs(List.of("king-tide", "aurora"), 1))));
        c.add(new Case("get_coming_up-default", false, as(USER_LESS), t -> t.getComingUp(null)));
        c.add(new Case("get_coming_up-short", false, as(PRO), t -> t.getComingUp(new ComingUpArgs(2, 2))));
        return c;
    }

    private List<Case> cases() {
        List<Case> all = new ArrayList<>(rankSpotsCases());
        all.addAll(rankNightSpotsCases());
        all.addAll(otherToolCases());
        return all;
    }

    @TestFactory
    @DisplayName("every tool's result, as the model reads it, is byte for byte the golden file")
    Stream<DynamicTest> goldenResults() {
        return cases().stream().map(c -> DynamicTest.dynamicTest(c.name(), () -> run(c)));
    }

    @Test
    @DisplayName("no golden file is left behind by a case that was renamed or removed")
    void noStaleGoldenFiles() throws IOException {
        if (UPDATE) {
            return;
        }
        Set<String> expected = new TreeSet<>();
        for (Case c : cases()) {
            expected.add(resultFile(c));
            expected.add(c.name() + ".state.txt");
        }
        try (Stream<Path> files = Files.list(GOLDEN)) {
            Set<String> actual = files.map(p -> p.getFileName().toString())
                    .collect(Collectors.toCollection(TreeSet::new));
            assertThat(actual).isEqualTo(expected);
        }
    }

    private static String resultFile(Case c) {
        return c.name() + (c.error() ? ".error.txt" : ".json");
    }

    private void run(Case c) throws IOException {
        AskTools tools = c.tools().get();
        AskToolResult<?> result = c.call().apply(tools);
        assertThat(result.error()).as(result.content()).isEqualTo(c.error());
        compare(resultFile(c), result.content());
        compare(c.name() + ".state.txt", state(tools));
    }

    private static String state(AskTools tools) {
        AskEvidence e = tools.evidence();
        return "personal=" + tools.personal() + "\n"
                + "uncacheable=" + tools.uncacheable() + "\n"
                + "charsUsed=" + tools.charsUsed() + "\n"
                + "hasWarningFacts=" + tools.hasWarningFacts() + "\n"
                + "trace=" + tools.trace() + "\n"
                + "pairs=" + sorted(e.pairs()) + "\n"
                + "events=" + sorted(e.events()) + "\n"
                + "listedWindows=" + sorted(e.listedWindows()) + "\n"
                + "warningIds=" + e.warningIds() + "\n"
                + "nightsConsulted=" + tools.nightsConsulted() + "\n"
                + "lastCompanion=" + tools.lastCompanionPairing().map(Object::toString).orElse("none") + "\n";
    }

    private static List<String> sorted(Set<?> set) {
        return set.stream().map(Object::toString).sorted().toList();
    }

    private static void compare(String file, String actual) throws IOException {
        Path path = GOLDEN.resolve(file);
        if (UPDATE) {
            Files.createDirectories(GOLDEN);
            Files.writeString(path, actual, StandardCharsets.UTF_8);
            return;
        }
        assertThat(path).as("golden file %s (regenerate with -Dgolden.update=true)", file).exists();
        assertThat(actual).as(file).isEqualTo(Files.readString(path, StandardCharsets.UTF_8));
    }
}
