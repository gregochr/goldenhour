package com.gregochr.goldenhour.service.ask;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.service.DriveTimeResolver;
import com.gregochr.goldenhour.service.ask.AskTools.LookUpPlaceArgs;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import static com.gregochr.goldenhour.service.ask.AskFixtures.TODAY;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/**
 * Byte-for-byte characterisation of the {@code look_up_place} branches the main golden suite
 * ({@link AskToolsGoldenJsonTest}) does not reach: window narrowing, the unknown id, the row cap and its notes, the
 * forecast's reasons, later tides, the scope outcomes and every closest-spelling outcome. Files live under
 * {@code src/test/resources/ask/golden-look-up-place}; run with {@code -Dgolden.update=true} to rewrite them.
 */
class AskLookUpPlaceBranchGoldenJsonTest {

    private static final Path GOLDEN = Path.of("src/test/resources/ask/golden-look-up-place");
    private static final boolean UPDATE = Boolean.getBoolean("golden.update");

    private static final String TODAY_SUNSET = "2026-10-05_sunset";
    private static final String TOMORROW_SUNSET = "2026-10-06_sunset";
    private static final String LATER_RISE_1 = "2026-10-11_sunrise";
    private static final String LATER_SET_1 = "2026-10-11_sunset";
    private static final String LATER_RISE_2 = "2026-10-12_sunrise";
    private static final String NEAREST_HW = "HW 06:42 · 40m after sunrise";
    private static final String MISS_FIT = "wants low water · mid tide, rising at 05:42 · 2.6 m of 4.3 m";
    private static final String MATCH_FIT = "high water, rising · HW 06:42 · 40m after sunrise · 2.6 m";
    private static final String NORTHUMBERLAND = "Northumberland";
    private static final String COAST = "Coast";
    private static final String BAMBURGH = "Bamburgh";
    private static final String SEATON = "Seaton";
    private static final String SEAHAM = "Seaham";
    private static final String ELSEWHERE = "Elsewhere";

    private static final AskUserContext USER = new AskUserContext(7L, UserRole.PRO_USER, true);

    private final ObjectMapper mapper = new ObjectMapper().registerModule(new JavaTimeModule());
    private final DriveTimeResolver driveTimes = mock(DriveTimeResolver.class);

    /** One golden case: a fresh conversation, one look-up, and the files its output is held to. */
    private record Case(String name, boolean error, AskSnapshot snapshot, AskScope scope, LookUpPlaceArgs args) {
    }

    // -- fixtures -----------------------------------------------------------------------------

    private static BriefingSlot nearest(long id, String name, boolean aligned) {
        return AskFixtures.coastalNearest(id, name, 4, "MID", aligned, aligned ? MATCH_FIT : MISS_FIT, NEAREST_HW);
    }

    private static BriefingSlot explained(BriefingSlot base, String summary) {
        return base.withClaudeScores(base.claudeRating(), 4, 62, 71, summary, base.claudeHeadline());
    }

    private static AskSnapshot daysOf(int days, BriefingRegion... regions) {
        List<BriefingDay> list = new ArrayList<>();
        for (int d = 0; d < days; d++) {
            list.add(AskFixtures.sunsetDay(TODAY.plusDays(d), null, regions));
        }
        return AskFixtures.snapshotOf(AskFixtures.briefing(list, List.of()));
    }

    private static AskSnapshot withLaterTides(AskSnapshot base, AskSnapshot.LaterTide... tides) {
        return AskFixtures.withLater(base,
                AskFixtures.laterWindow(TODAY.plusDays(6), TargetType.SUNRISE, tides),
                AskFixtures.laterWindow(TODAY.plusDays(6), TargetType.SUNSET, tides),
                AskFixtures.laterWindow(TODAY.plusDays(7), TargetType.SUNRISE, tides));
    }

    private static AskSnapshot.LaterTide laterMiss(long id, String name, String region) {
        return AskFixtures.laterTide(id, name, region, "MID", false, MISS_FIT, NEAREST_HW);
    }

    private static AskSnapshot.LaterTide laterMatch(long id, String name, String region) {
        return AskFixtures.laterTide(id, name, region, "HIGH", true, MATCH_FIT, NEAREST_HW);
    }

    private static AskSnapshot alnmouthDays() {
        return daysOf(2, AskFixtures.region(COAST, true, nearest(1L, "Alnmouth", false)));
    }

    private static BriefingRegion northumberland() {
        return AskFixtures.region(NORTHUMBERLAND, true,
                AskFixtures.slot(1L, BAMBURGH, 4), AskFixtures.slot(2L, "Bamburgh Beach", 4),
                AskFixtures.slot(3L, "Bamburgh Castle", 4), AskFixtures.slot(4L, "Alnmouth", 4),
                AskFixtures.slot(17L, "Steel Rigg", 4));
    }

    private static BriefingRegion yorkshire() {
        return AskFixtures.region("Yorkshire Coast", true,
                AskFixtures.slot(9L, "Whitby Abbey", 4), AskFixtures.slot(10L, "Whitby Piers", 4));
    }

    private static AskSnapshot realistic() {
        return AskFixtures.snapshotOf(AskFixtures.briefing(List.of(
                AskFixtures.sunsetDay(TODAY, null, northumberland(), yorkshire())), List.of())).withNames(
                List.of(new AskSnapshot.Area("Hadrian's Wall", List.of(), Set.of(17L))),
                Map.of(15L, List.of("Heugh Lighthouse")));
    }

    private static AskSnapshot twoRegionDays(BriefingRegion today, BriefingRegion tomorrow) {
        return AskFixtures.snapshotOf(AskFixtures.briefing(List.of(
                AskFixtures.sunsetDay(TODAY, null, today),
                AskFixtures.sunsetDay(TODAY.plusDays(1), null, tomorrow)), List.of()));
    }

    private static BriefingRegion sixBamburghs() {
        return AskFixtures.region(COAST, true,
                AskFixtures.slot(1L, BAMBURGH, 4), AskFixtures.slot(2L, "Bamburgh Beach", 3),
                AskFixtures.slot(3L, "Bamburgh Castle", 2), AskFixtures.slot(4L, "Old Bamburgh", 2),
                AskFixtures.slot(5L, "Bamburgh Dunes", 4), AskFixtures.slot(6L, "Bamburgh Point", 4));
    }

    private static Case of(String name, AskSnapshot snapshot, LookUpPlaceArgs args) {
        return new Case(name, false, snapshot, AskScope.ALL, args);
    }

    private static Case scoped(String name, AskSnapshot snapshot, AskScope scope, LookUpPlaceArgs args) {
        return new Case(name, false, snapshot, scope, args);
    }

    private static LookUpPlaceArgs by(String name, String... ids) {
        return new LookUpPlaceArgs(name, ids.length == 0 ? null : List.of(ids));
    }

    // -- the cases ----------------------------------------------------------------------------

    private List<Case> windowCases() {
        List<Case> c = new ArrayList<>();
        BriefingSlot bamburgh = explained(nearest(1L, BAMBURGH, false), "Thick low cloud at the horizon.");
        AskSnapshot detailed = daysOf(3, AskFixtures.region(COAST, true, bamburgh));
        c.add(of("narrowed-with-duplicate-ids", detailed, by("bamburgh", TODAY_SUNSET, TOMORROW_SUNSET, TODAY_SUNSET)));
        c.add(of("detail-and-nearest-tide-of-the-one-place", detailed, by("bamburgh")));
        c.add(new Case("unknown-window-id", true, detailed, AskScope.ALL, by("bamburgh", "2099-01-01_sunset")));
        c.add(new Case("blank-name", true, daysOf(1, northumberland()), AskScope.ALL, by("   ")));
        c.add(of("nearest-tide-alone-sets-the-four-row-cap", daysOf(6, AskFixtures.region(COAST, true,
                nearest(1L, BAMBURGH, false))), by("bamburgh")));
        c.add(of("two-places-no-detail", daysOf(1, AskFixtures.region(COAST, true,
                nearest(1L, "Bamburgh Beach", false), nearest(2L, "Bamburgh Castle", false))), by("bamburgh")));
        c.add(of("exact-first-then-partials", daysOf(2, sixBamburghs()), by("bamburgh")));
        c.add(of("five-places-one-more-note", daysOf(1, AskFixtures.region(COAST, true,
                AskFixtures.slot(1L, "Bamburgh Beach", 3), AskFixtures.slot(2L, "Bamburgh Castle", 2),
                AskFixtures.slot(3L, "Old Bamburgh", 2), AskFixtures.slot(5L, "Bamburgh Dunes", 4),
                AskFixtures.slot(6L, "Bamburgh Point", 4))), by("bamburgh")));
        c.add(of("row-cap-notes-both", daysOf(6, sixBamburghs()), by("bamburgh")));
        c.add(of("reasons-once-per-status", daysOf(2, AskFixtures.region(COAST, true,
                AskFixtures.outlier(AskFixtures.slot(1L, "Caw Gap", 5)), AskFixtures.slot(2L, "Caw Gap Wood", null),
                AskFixtures.wood(3L, "Caw Gap Copse", 4))), by("caw gap")));
        return c;
    }

    private List<Case> laterCases() {
        List<Case> c = new ArrayList<>();
        AskSnapshot later = withLaterTides(daysOf(6, AskFixtures.region(COAST, true,
                nearest(3L, BAMBURGH, false))), laterMiss(3L, BAMBURGH, COAST));
        c.add(of("later-and-rated-ids-share-the-budget", later, by("bamburgh", TODAY_SUNSET, TOMORROW_SUNSET,
                "2026-10-07_sunset", "2026-10-08_sunset", LATER_RISE_1, LATER_SET_1)));
        c.add(of("later-id-only", withLaterTides(alnmouthDays(), laterMiss(3L, BAMBURGH, COAST)),
                by("bamburgh", LATER_RISE_1)));
        c.add(of("later-ids-capped-at-two", withLaterTides(alnmouthDays(), laterMatch(3L, BAMBURGH, COAST)),
                by("bamburgh", LATER_RISE_2, LATER_SET_1, LATER_RISE_1)));
        c.add(of("later-tide-without-state", withLaterTides(alnmouthDays(),
                AskFixtures.laterTide(3L, BAMBURGH, COAST, null, false, null, null)),
                by("bamburgh", LATER_RISE_1)));
        c.add(of("later-tide-spelling-corrected", withLaterTides(alnmouthDays(), laterMiss(3L, BAMBURGH, COAST)),
                by("bamburg", LATER_RISE_1)));
        c.add(scoped("later-tide-out-of-scope", withLaterTides(
                daysOf(2, AskFixtures.region("Wall", true, AskFixtures.slot(1L, "Caw Gap", 3))),
                laterMiss(3L, "High Force", "Teesdale")), TestScopes.of("Wall"), by("high force", LATER_RISE_1)));
        return c;
    }

    private List<Case> scopeAndSpellingCases() {
        List<Case> c = new ArrayList<>();
        c.add(scoped("rated-place-out-of-scope", daysOf(1, AskFixtures.region(ELSEWHERE, true,
                AskFixtures.slot(1L, SEATON, 4))), TestScopes.of("Wall"), by("seaton")));
        c.add(of("area-after-misspelling", realistic(), by("hadrians wal")));
        c.add(of("area-with-windows", realistic(), by("hadrian's wall", TODAY_SUNSET)));
        c.add(of("misspelt-with-three-matches", realistic(), by("bamborough")));
        c.add(of("misspelt-alias", realistic(), by("heugh lighthous")));
        c.add(of("misspelt-in-another-window", twoRegionDays(
                AskFixtures.region(NORTHUMBERLAND, true, AskFixtures.slot(1L, BAMBURGH, 4)),
                AskFixtures.region("Yorkshire Coast", true, AskFixtures.slot(2L, "Whitby Abbey", 4))),
                by("witby", TODAY_SUNSET)));
        c.add(of("exact-in-another-window-not-corrected", twoRegionDays(
                AskFixtures.region(NORTHUMBERLAND, true, AskFixtures.slot(1L, "Almouth Bay", 4)),
                AskFixtures.region(NORTHUMBERLAND, true, AskFixtures.slot(2L, "Alnmouth", 4))),
                by("alnmouth", TODAY_SUNSET)));
        c.add(of("tie-suggestions", daysOf(1, AskFixtures.region(COAST, true,
                AskFixtures.slot(1L, SEATON, 4), AskFixtures.slot(2L, SEAHAM, 4),
                AskFixtures.slot(3L, "Seaham Hall", 4))), by("seaxom")));
        c.add(of("tie-suggestions-capped", daysOf(1, AskFixtures.region(COAST, true,
                AskFixtures.slot(1L, SEATON, 4), AskFixtures.slot(2L, SEAHAM, 4),
                AskFixtures.slot(3L, "Seabum", 4), AskFixtures.slot(4L, "Seayon", 4))), by("seaxom")));
        c.add(scoped("misspelt-out-of-scope", realistic(), TestScopes.of(NORTHUMBERLAND), by("witby")));
        c.add(scoped("tie-out-of-scope", daysOf(1,
                AskFixtures.region(ELSEWHERE, true, AskFixtures.slot(1L, SEATON, 4), AskFixtures.slot(2L, SEAHAM, 4)),
                AskFixtures.region(NORTHUMBERLAND, true, AskFixtures.slot(3L, BAMBURGH, 4))),
                TestScopes.of(NORTHUMBERLAND), by("seaxom")));
        c.add(of("three-letters-never-fuzzy", daysOf(1, AskFixtures.region(COAST, true,
                AskFixtures.slot(1L, "Aln", 4))), by("alm")));
        c.add(scoped("exact-spelling-only-out-of-scope", daysOf(1,
                AskFixtures.region(ELSEWHERE, true, AskFixtures.slot(1L, SEATON, 4)),
                AskFixtures.region(NORTHUMBERLAND, true, AskFixtures.slot(2L, BAMBURGH, 4))),
                TestScopes.of(NORTHUMBERLAND), by("seaton")));
        return c;
    }

    private List<Case> cases() {
        List<Case> all = new ArrayList<>(windowCases());
        all.addAll(laterCases());
        all.addAll(scopeAndSpellingCases());
        return all;
    }

    @TestFactory
    @DisplayName("every look_up_place branch's result, as the model reads it, is byte for byte the golden file")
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
        AskTools tools = new AskTools(c.snapshot(), USER, c.scope(), driveTimes, mapper);
        AskToolResult<?> got = tools.lookUpPlace(c.args());
        assertThat(got.error()).as(got.content()).isEqualTo(c.error());
        compare(resultFile(c), got.content());
        compare(c.name() + ".state.txt", state(tools));
    }

    private static String state(AskTools tools) {
        AskEvidence e = tools.evidence();
        return "personal=" + tools.personal() + "\n"
                + "uncacheable=" + tools.uncacheable() + "\n"
                + "charsUsed=" + tools.charsUsed() + "\n"
                + "trace=" + tools.trace() + "\n"
                + "pairs=" + sorted(e.pairs()) + "\n"
                + "events=" + sorted(e.events()) + "\n"
                + "listedWindows=" + sorted(e.listedWindows()) + "\n";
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
