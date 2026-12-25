package com.gregochr.goldenhour.service.comingup;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.model.AlmanacEvent;
import com.gregochr.goldenhour.model.AlmanacKind;
import com.gregochr.goldenhour.model.comingup.ComingUpAction;
import com.gregochr.goldenhour.model.comingup.ComingUpEntry;
import com.gregochr.goldenhour.model.comingup.ComingUpFact;
import com.gregochr.goldenhour.model.comingup.ComingUpResponse;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.TideRunBuilder;
import com.gregochr.goldenhour.service.TideService;
import com.gregochr.solarutils.MoonriseMoonsetCalculator;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.LoggerFactory;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * The sky half of {@link ComingUpAssembler} (meteor showers, supermoons, solar turning points,
 * noctilucent cloud, both eclipses, and the unrecognised-type fallback): every figure, row, stripped
 * meta key and score note each one serves.
 */
@ExtendWith(MockitoExtension.class)
class ComingUpAssemblerSkyTest {

    private static final LocalDate DAY = LocalDate.of(2027, 9, 10);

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

    private ComingUpScoringProperties properties;
    private ComingUpAssembler assembler;
    private ListAppender<ILoggingEvent> logs;

    @BeforeEach
    void setUp() {
        properties = new ComingUpScoringProperties();
        assembler = new ComingUpAssembler(locationRepository, tideRunBuilder, tideRunPeakHistory,
                dailyRangeHistory, tideService, properties, new MoonriseMoonsetCalculator());
        logs = new ListAppender<>();
        logs.start();
        assemblerLogger().addAppender(logs);
        when(locationRepository.findCoastalLocations()).thenReturn(List.of());
    }

    @AfterEach
    void tearDown() {
        assemblerLogger().detachAppender(logs);
    }

    private static Logger assemblerLogger() {
        return (Logger) LoggerFactory.getLogger(ComingUpAssembler.class);
    }

    private static AlmanacEvent event(LocalDate start, LocalDate end, String type, Map<String, String> meta) {
        return new AlmanacEvent(start, end, AlmanacKind.ALMANAC, type, type + " title", type + " detail",
                meta, List.of());
    }

    private static AlmanacEvent event(String type, Map<String, String> meta) {
        return event(DAY, DAY, type, meta);
    }

    private ComingUpEntry only(AlmanacEvent event) {
        ComingUpResponse response = assembler.assemble(DAY, List.of(event));
        assertThat(response.entries()).hasSize(1);
        assertThat(response.degraded()).isFalse();
        return response.entries().getFirst();
    }

    /** Each fact row as {@code tone:text|tone:text}, so the tone of every segment is pinned. */
    private static List<String> rows(ComingUpEntry entry) {
        return entry.facts().stream()
                .map(ComingUpFact::segments)
                .map(segments -> String.join("|",
                        segments.stream().map(s -> s.tone() + ":" + s.text()).toList()))
                .toList();
    }

    // ── which rarity each type reads ────────────────────────────────────────

    @ParameterizedTest
    @CsvSource({
        "meteor, false, night-sky, 2.0",
        "meteor, true, night-sky, 3.0",
        "supermoon, false, sun-moon, 4.0",
        "equinox, false, sun-moon, 5.0",
        "solstice, false, sun-moon, 5.0",
        "nlc-season, false, night-sky, 6.0",
        "eclipse, false, eclipse, 7.0",
        "lunar-eclipse, false, eclipse, 8.0",
        "mystery, false, night-sky, 5.0"
    })
    @DisplayName("each type reads its own mean gap, adds the default magnitude and lands in its family")
    void eachTypeReadsItsOwnRarity(String type, boolean minor, String family, double bits) {
        ComingUpScoringProperties.Rarity rarity = properties.getRarity();
        rarity.setMeteorShowerMeanGapDays(2);
        rarity.setMinorMeteorShowerMeanGapDays(4);
        rarity.setSupermoonMeanGapDays(8);
        rarity.setSolarTurningPointMeanGapDays(16);
        rarity.setNlcSeasonMeanGapDays(32);
        rarity.setEclipseMeanGapDays(64);
        rarity.setLunarEclipseMeanGapDays(128);

        ComingUpEntry entry = only(event(type, minor ? Map.of("minor", "true") : Map.of()));

        assertThat(entry.family()).isEqualTo(family);
        assertThat(entry.bits()).isEqualTo(bits);
        assertThat(entry.interim()).isFalse();
        assertThat(entry.prose()).isEqualTo(minor ? null : type + " detail");
    }

    // ── which types may state a frequency ──────────────────────────────────

    @ParameterizedTest
    @CsvSource({
        "meteor, false, true",
        "meteor, true, false",
        "supermoon, false, false",
        "equinox, false, true",
        "solstice, false, true",
        "nlc-season, false, true",
        "eclipse, false, false",
        "lunar-eclipse, false, false",
        "mystery, false, true"
    })
    @DisplayName("with the band at zero every type gets a note; only ephemeris gaps are stated")
    void onlyEphemerisGapsAreStated(String type, boolean minor, boolean stated) {
        properties.getBands().setAnnounce(0);

        ComingUpEntry entry = only(event(type, minor ? Map.of("minor", "true") : Map.of()));

        if (stated) {
            assertThat(entry.scoreNote()).startsWith("It comes round about once ")
                    .endsWith(", which is rare enough to flag on its own.");
        } else {
            assertThat(entry.scoreNote()).isEqualTo("It is rare enough to flag on its own.");
        }
    }

    // ── actions, ids and dates ─────────────────────────────────────────────

    @ParameterizedTest
    @CsvSource({
        "meteor, dark-sky-spots, Show dark-sky spots for",
        "supermoon, dark-sky-spots, Show dark-sky spots for",
        "nlc-season, dark-sky-spots, Show dark-sky spots for",
        "equinox, plan, See the plan for",
        "solstice, plan, See the plan for",
        "eclipse, plan, See the plan for",
        "lunar-eclipse, plan, See the plan for",
        "mystery, plan, See the plan for"
    })
    @DisplayName("an event that started before today and ends after the window keeps its own start date")
    void eventStartedBeforeTodayKeepsItsStart(String type, String kind, String lead) {
        LocalDate start = DAY.minusDays(20);
        LocalDate end = DAY.plusDays(200);

        ComingUpEntry entry = only(event(start, end, type, Map.of()));

        assertThat(entry.startDate()).isEqualTo(start);
        assertThat(entry.endDate()).isEqualTo(end);
        assertThat(entry.enteredWindow()).isEqualTo(LocalDate.of(2027, 5, 24));
        assertThat(entry.id()).isEqualTo(type + ":2027-08-21:2028-03-28");
        assertThat(entry.action()).isEqualTo(new ComingUpAction(lead + " 21 Aug →", kind, start));
    }

    @ParameterizedTest
    @CsvSource({
        "2027-03-27, 2027-03-28, 27 Mar, 2026-12-28",
        "2027-10-30, 2027-11-01, 30 Oct, 2027-08-02",
        "2027-12-31, 2028-01-01, 31 Dec, 2027-10-03",
        "2028-02-29, 2028-03-01, 29 Feb, 2027-12-02"
    })
    @DisplayName("dates crossing a clock change, a year end or a leap day are read as plain civil dates")
    void spansAcrossClockChanges(LocalDate start, LocalDate end, String label, LocalDate entered) {
        ComingUpResponse response = assembler.assemble(start, List.of(event(start, end, "nlc-season", Map.of())));

        ComingUpEntry entry = response.entries().getFirst();
        assertThat(entry.startDate()).isEqualTo(start);
        assertThat(entry.endDate()).isEqualTo(end);
        assertThat(entry.enteredWindow()).isEqualTo(entered);
        assertThat(entry.action().label()).isEqualTo("Show dark-sky spots for " + label + " →");
    }

    @Test
    @DisplayName("figures that run past midnight are carried exactly as the source wrote them")
    void figuresPastMidnightArePassedThrough() {
        ComingUpEntry entry = only(event("lunar-eclipse", Map.of("maximum", "00:05 · moon S 180°, 30° up",
                "shadow", "in shadow 23:33 → 01:52")));

        assertThat(rows(entry)).containsExactly("base:maximum 00:05 · moon S 180°, 30° up",
                "base:in shadow 23:33 → 01:52");
        assertThat(entry.superlative()).isNull();
    }

    // ── meteor ──────────────────────────────────────────────────────────────

    @Test
    @DisplayName("meteor: the whole entry, with every meta key it reads stripped and any other kept")
    void meteorWholeEntry() {
        ComingUpEntry entry = only(event("meteor", Map.of("zhr", "100", "ukRate", "80", "radiant", "NE",
                "bestHours", "midnight to dawn", "washedOut", "true", "moonIllumination", "90%",
                "lowRadiant", "true", "minor", "true", "extra", "kept")));

        assertThat(entry.metric()).isEqualTo("~80/hr");
        assertThat(entry.superlative()).isNull();
        assertThat(entry.meta()).containsExactly(Map.entry("extra", "kept"));
        assertThat(rows(entry)).containsExactly(
                "base:radiates from the |strong:NE|base: · |base:best midnight to dawn",
                "accent:moon 90% lit — washes out all but the brightest",
                "accent:radiant low from the UK — catalogue rate ~100/hr");
    }

    @Test
    @DisplayName("meteor: ukRate alone still gives a rate, and a low radiant with no ZHR adds no row")
    void meteorUkRateWithoutZhr() {
        ComingUpEntry entry = only(event("meteor", Map.of("ukRate", "8", "lowRadiant", "true")));

        assertThat(entry.metric()).isEqualTo("~8/hr");
        assertThat(entry.facts()).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(strings = {"TRUE", "True", "yes", "", "false"})
    @DisplayName("meteor: washedOut, lowRadiant and minor count only when exactly 'true'")
    void meteorFlagsAreExact(String value) {
        ComingUpEntry entry = only(event("meteor",
                Map.of("zhr", "9", "washedOut", value, "lowRadiant", value, "minor", value)));

        assertThat(entry.facts()).isEmpty();
        assertThat(entry.bits()).isEqualTo(9.5);
        assertThat(entry.prose()).isEqualTo("meteor detail");
    }

    @Test
    @DisplayName("meteor: unreadable and empty values are printed as they stand")
    void meteorUnreadableValuesArePrinted() {
        ComingUpEntry entry = only(event("meteor", Map.of("zhr", "", "radiant", "", "bestHours", "")));

        assertThat(entry.metric()).isEqualTo("~/hr");
        assertThat(rows(entry)).containsExactly("base:radiates from the |strong:|base: · |base:best ");
    }

    // ── supermoon and solar ─────────────────────────────────────────────────

    @ParameterizedTest
    @CsvSource({
        "supermoon, peaks, dark-sky-spots, Show dark-sky spots for",
        "equinox, falls, plan, See the plan for",
        "solstice, falls, plan, See the plan for"
    })
    @DisplayName("supermoon and solar: the peak date is stated, acted on and dropped from meta")
    void peakDatedTypes(String type, String verb, String kind, String lead) {
        ComingUpEntry entry = only(event(DAY, DAY.plusDays(3), type,
                Map.of("peakDate", "2027-09-12", "figuresFrom", "2027-09-11", "extra", "kept")));

        assertThat(rows(entry)).containsExactly("base:" + verb + " |strong:12 Sept");
        assertThat(entry.action()).isEqualTo(
                new ComingUpAction(lead + " 12 Sept →", kind, DAY.plusDays(2)));
        assertThat(entry.meta()).containsExactlyInAnyOrderEntriesOf(
                Map.of("figuresFrom", "2027-09-11", "extra", "kept"));
        assertThat(entry.metric()).isNull();
        assertThat(entry.superlative()).isNull();
        assertThat(entry.coincidence()).isEmpty();
    }

    // ── noctilucent cloud ───────────────────────────────────────────────────

    @ParameterizedTest
    @CsvSource({
        "true, false, already running",
        "false, true, continues past this window"
    })
    @DisplayName("nlc: each clip flag adds its own row, and both are dropped from meta")
    void nlcOneFlag(String starts, String ends, String row) {
        ComingUpEntry entry = only(event("nlc-season",
                Map.of("startsBeforeWindow", starts, "endsAfterWindow", ends, "extra", "kept")));

        assertThat(rows(entry)).containsExactly("base:" + row);
        assertThat(entry.meta()).containsExactly(Map.entry("extra", "kept"));
        assertThat(entry.metric()).isNull();
    }

    @ParameterizedTest
    @ValueSource(strings = {"TRUE", "yes", ""})
    @DisplayName("nlc: a clip flag counts only when exactly 'true'")
    void nlcFlagsAreExact(String value) {
        assertThat(only(event("nlc-season",
                Map.of("startsBeforeWindow", value, "endsAfterWindow", value))).facts()).isEmpty();
    }

    // ── solar eclipse ───────────────────────────────────────────────────────

    @ParameterizedTest
    @ValueSource(strings = {"Total solar eclipse", "Deep partial eclipse", "Partial solar eclipse"})
    @DisplayName("solar eclipse of each kind, visible: the whole entry")
    void solarEclipseVisible(String title) {
        ComingUpEntry entry = only(new AlmanacEvent(DAY, DAY, AlmanacKind.ALMANAC, "eclipse", title, "why",
                Map.of("coverage", "99% covered", "maximum", "10:12 · sun 30° up SE", "rarity", "Next 2030",
                        "location", "Keswick", "extra", "kept"), List.of()));

        assertThat(entry.title()).isEqualTo(title);
        assertThat(entry.metric()).isEqualTo("99%");
        assertThat(entry.superlative()).isNull();
        assertThat(entry.scoreNote()).isEqualTo("It is rare enough to flag on its own.");
        assertThat(entry.meta()).containsExactly(Map.entry("extra", "kept"));
        assertThat(rows(entry)).containsExactly(
                "strong:99% covered|base: · |base:maximum 10:12 · sun 30° up SE",
                "accent:Next 2030",
                "base:figures for |strong:Keswick");
    }

    @Test
    @DisplayName("solar eclipse with no roster (dates and rarity only) has one row and no metric")
    void solarEclipseDatesOnly() {
        ComingUpEntry entry = only(event("eclipse", Map.of("rarity", "Next 2030")));

        assertThat(rows(entry)).containsExactly("accent:Next 2030");
        assertThat(entry.metric()).isNull();
        assertThat(entry.meta()).isEmpty();
    }

    @ParameterizedTest
    @CsvSource(value = {"62% covered|62%", "62%|62%", "covered|covered", "''|''"}, delimiter = '|')
    @DisplayName("solar eclipse: the metric is the coverage without its ' covered'")
    void solarEclipseCoverageMetric(String coverage, String metric) {
        assertThat(only(event("eclipse", Map.of("coverage", coverage))).metric()).isEqualTo(metric);
    }

    // ── lunar eclipse ───────────────────────────────────────────────────────

    @ParameterizedTest
    @CsvSource(value = {
        "total|total|Total lunar eclipse",
        "93% in shadow|93%|Deep partial lunar eclipse",
        "40% in shadow|40%|Partial lunar eclipse",
        "7% in shadow|7%|Slight partial lunar eclipse",
        "''|''|Lunar eclipse"
    }, delimiter = '|')
    @DisplayName("lunar eclipse of each depth: the metric is the magnitude without its ' in shadow'")
    void lunarEclipseDepths(String magnitude, String metric, String title) {
        ComingUpEntry entry = only(new AlmanacEvent(DAY, DAY, AlmanacKind.ALMANAC, "lunar-eclipse", title,
                "why", Map.of("magnitude", magnitude), List.of()));

        assertThat(entry.title()).isEqualTo(title);
        assertThat(entry.metric()).isEqualTo(metric);
    }

    @ParameterizedTest
    @CsvSource(value = {
        "in shadow 03:33 → sets 06:16|sets in shadow",
        "sets |sets in shadow",
        "in shadow 03:33 → 06:52|none",
        "sets06:16|none",
        "rises 17:00 → 18:10|none",
        "Sets 06:16|none"
    }, delimiter = '|', ignoreLeadingAndTrailingWhitespace = false)
    @DisplayName("lunar eclipse partly visible: only a shadow line naming 'sets ' claims it")
    void lunarEclipseSetsInShadow(String shadow, String superlative) {
        assertThat(only(event("lunar-eclipse", Map.of("shadow", shadow))).superlative())
                .isEqualTo("none".equals(superlative) ? null : superlative);
    }

    @Test
    @DisplayName("lunar eclipse visible: the whole entry, with 'seen' kept and 'since' as the note")
    void lunarEclipseWholeEntry() {
        ComingUpEntry entry = only(event("lunar-eclipse", Map.of("magnitude", "93% in shadow",
                "maximum", "05:12", "shadow", "in shadow 03:33", "seen", "seen from 41 of 57 sites",
                "next", "Next 2028", "since", "September 2025", "location", "Bamburgh")));

        assertThat(entry.scoreNote()).isEqualTo("The first visible from here since September 2025.");
        assertThat(entry.meta()).containsExactly(Map.entry("seen", "seen from 41 of 57 sites"));
        assertThat(rows(entry)).containsExactly("strong:93% in shadow|base: · |base:maximum 05:12",
                "base:in shadow 03:33", "accent:Next 2028", "base:figures for |strong:Bamburgh");
    }

    @Test
    @DisplayName("lunar eclipse: the 'since' note stands even when the entry is under the announce band")
    void lunarEclipseSinceNoteIgnoresTheBand() {
        properties.getBands().setAnnounce(100);

        assertThat(only(event("lunar-eclipse", Map.of("since", "September 2025"))).scoreNote())
                .isEqualTo("The first visible from here since September 2025.");
        assertThat(only(event("lunar-eclipse", Map.of())).scoreNote()).isNull();
    }

    @Test
    @DisplayName("lunar eclipse with no roster keeps only its catalogue rows and no metric")
    void lunarEclipseDatesOnly() {
        ComingUpEntry entry = only(event("lunar-eclipse", Map.of("next", "Next 2028", "since", "May 2026")));

        assertThat(rows(entry)).containsExactly("accent:Next 2028");
        assertThat(entry.metric()).isNull();
        assertThat(entry.superlative()).isNull();
        assertThat(entry.meta()).isEmpty();
    }

    // ── unrecognised type ───────────────────────────────────────────────────

    @Test
    @DisplayName("an unrecognised type keeps all its meta, has no rows or figures and the plan action")
    void unknownTypeKeepsItsMeta() {
        ComingUpEntry entry = only(event("mystery", Map.of("peakDate", "2027-09-12", "zhr", "5")));

        assertThat(entry.meta()).containsExactlyInAnyOrderEntriesOf(Map.of("peakDate", "2027-09-12", "zhr", "5"));
        assertThat(entry.facts()).isEmpty();
        assertThat(entry.metric()).isNull();
        assertThat(entry.action()).isEqualTo(new ComingUpAction("See the plan for 10 Sept →", "plan", DAY));
    }

    @Test
    @DisplayName("an event with no type at all fails the build")
    void typelessEventThrows() {
        AlmanacEvent typeless = event(null, Map.of());

        assertThatThrownBy(() -> assembler.assemble(DAY, List.of(typeless)))
                .isInstanceOf(NullPointerException.class);
    }

    // ── empty year, supermoon alone, reads and logs ─────────────────────────

    @Test
    @DisplayName("an empty year serves no entries, zero counts and the roster read alone")
    void emptyYear() {
        ComingUpResponse response = assembler.assemble(DAY, List.of());

        assertThat(response.entries()).isEmpty();
        assertThat(response.counts().fixed()).isZero();
        assertThat(response.counts().forecast()).isZero();
        assertThat(response.counts().byFamily()).isEmpty();
        assertThat(response.degraded()).isFalse();
        assertThat(logs.list).isEmpty();
    }

    @Test
    @DisplayName("sky entries read the roster once, nothing about tides, and write no log line")
    void skyTypesReadNothingElse() {
        assembler.assemble(DAY, List.of(event("meteor", Map.of()), event("supermoon", Map.of()),
                event("equinox", Map.of()), event("solstice", Map.of()), event("nlc-season", Map.of()),
                event("eclipse", Map.of()), event("lunar-eclipse", Map.of()), event("mystery", Map.of())));

        verify(locationRepository).findCoastalLocations();
        verifyNoMoreInteractions(locationRepository);
        verifyNoInteractions(tideRunBuilder, tideRunPeakHistory, dailyRangeHistory, tideService);
        assertThat(logs.list).isEmpty();
    }

    @Test
    @DisplayName("a supermoon with no run to merge with is one unmerged entry, partner supermoons dropped")
    void supermoonWithNothingToMergeWith() {
        ComingUpResponse response = assembler.assemble(DAY, List.of(event("supermoon", Map.of())),
                List.of(event("supermoon", Map.of()), event("meteor", Map.of())));

        assertThat(response.entries()).hasSize(1);
        assertThat(response.entries().getFirst().coincidence()).isEmpty();
        assertThat(response.entries().getFirst().joinNote()).isNull();
    }

    @Test
    @DisplayName("a sky type with an impossible gap fails the whole build with the score's own message")
    void impossibleGapFailsTheBuild() {
        properties.getRarity().setEclipseMeanGapDays(0);
        List<AlmanacEvent> events = List.of(event("eclipse", Map.of()));

        assertThatThrownBy(() -> assembler.assemble(DAY, events))
                .isExactlyInstanceOf(IllegalArgumentException.class)
                .hasMessage("meanGapDays must be positive, got 0.0");
    }

    @Test
    @DisplayName("a supermoon partner that cannot be staged is warned about, dropped, and marks the feed")
    void supermoonPartnerFailureWarns() {
        properties.getRarity().setSupermoonMeanGapDays(0);
        when(tideRunBuilder.peakRange(List.of(DAY), List.of())).thenReturn(Optional.empty());
        AlmanacEvent run = event("spring-tide", Map.of());
        AlmanacEvent partner = event("supermoon", Map.of());

        ComingUpResponse response = assembler.assemble(DAY, List.of(run), List.of(partner));

        assertThat(response.entries()).extracting(ComingUpEntry::type).containsExactly("spring-tide");
        assertThat(response.degraded()).isTrue();
        assertThat(logs.list).singleElement().satisfies(line -> {
            assertThat(line.getLevel()).isEqualTo(Level.WARN);
            assertThat(line.getFormattedMessage()).isEqualTo("Coming up partner supermoon 2027-09-10..2027-09-10 "
                    + "could not be staged and was dropped: java.lang.IllegalArgumentException: meanGapDays must "
                    + "be positive, got 0.0");
        });
    }

    // ── which partners are staged ──────────────────────────────────────────

    private ComingUpResponse assembleWithSpringPartner(LocalDate start, LocalDate end,
            AlmanacEvent... eligible) {
        return assembler.assemble(DAY, List.of(eligible), List.of(event(start, end, "spring-tide", Map.of())));
    }

    @Test
    @DisplayName("a partner that overlaps no eligible event is not staged, so no tide is read")
    void partnerOverlappingNothingIsNotStaged() {
        assembleWithSpringPartner(DAY.plusDays(9), DAY.plusDays(10), event("supermoon", Map.of()));

        verifyNoInteractions(tideRunBuilder);
    }

    @Test
    @DisplayName("a partner of the same kind as the event it overlaps is not staged")
    void partnerOfTheSameKindIsNotStaged() {
        when(tideRunBuilder.peakRange(List.of(DAY), List.of())).thenReturn(Optional.empty());

        assembleWithSpringPartner(DAY, DAY.plusDays(1), event("king-tide", Map.of()));

        verify(tideRunBuilder).peakRange(List.of(DAY), List.of());
        verifyNoMoreInteractions(tideRunBuilder);
    }

    @Test
    @DisplayName("a read that fails for an eligible run and again for a partner is warned about once")
    void partnerSharesTheWarnedReads() {
        IllegalStateException down = new IllegalStateException("PEAK down");
        when(tideRunBuilder.peakRange(List.of(DAY), List.of())).thenThrow(down);
        when(tideRunBuilder.peakRange(List.of(DAY, DAY.plusDays(1)), List.of())).thenThrow(down);

        ComingUpResponse response = assembleWithSpringPartner(DAY, DAY.plusDays(1),
                event("king-tide", Map.of()), event("supermoon", Map.of()));

        assertThat(response.degraded()).isTrue();
        assertThat(logs.list).extracting(ILoggingEvent::getFormattedMessage).containsExactly(
                "Coming up: peak tide range unavailable for king-tide 2027-09-10: "
                        + "java.lang.IllegalStateException: PEAK down");
    }
}
