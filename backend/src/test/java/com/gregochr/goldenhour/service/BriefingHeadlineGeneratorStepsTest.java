package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingEventSummary;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.Verdict;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Exact-value tests for each named step behind {@link BriefingHeadlineGenerator#generateHeadline}:
 * collecting GO opportunities, the past-today skip, picking the best opportunity, formatting the GO
 * headline, and the marginal / stand-down fallback. Every expected string is a literal.
 */
class BriefingHeadlineGeneratorStepsTest {

    private static final Clock CLOCK =
            Clock.fixed(Instant.parse("2026-01-15T12:00:00Z"), ZoneOffset.UTC);
    private static final LocalDate TODAY = LocalDate.of(2026, 1, 15);
    private static final LocalDate TOMORROW = TODAY.plusDays(1);
    private static final LocalDateTime NOW = TODAY.atTime(12, 0);

    private static final String SUNRISE_EMOJI = "🌅";
    private static final String SUNSET_EMOJI = "🌇";
    private static final String DASH = "—";

    private final BriefingHeadlineGenerator generator = new BriefingHeadlineGenerator(CLOCK);

    @Nested
    @DisplayName("Collecting GO opportunities and the past-today skip")
    class CollectTests {

        @Test
        @DisplayName("A past event today is skipped, so the lone GO region yields the stand-down line")
        void pastTodayGoEventIsSkipped() {
            BriefingDay day = day(TODAY, event(TargetType.SUNRISE,
                    region("Alpha", Verdict.GO, NOW.minusHours(1))));

            assertThat(generator.generateHeadline(List.of(day)))
                    .isEqualTo("No promising conditions in the next two days");
        }

        @Test
        @DisplayName("A future event today is kept")
        void futureTodayGoEventIsKept() {
            BriefingDay day = day(TODAY, event(TargetType.SUNSET,
                    region("Alpha", Verdict.GO, NOW.plusHours(3))));

            assertThat(generator.generateHeadline(List.of(day)))
                    .isEqualTo(SUNSET_EMOJI + " Today sunset GO in Alpha");
        }

        @Test
        @DisplayName("A today event whose slots carry no solar time is not past, so it is kept")
        void todayEventWithoutSolarTimesIsKept() {
            BriefingRegion untimed = new BriefingRegion("Alpha", Verdict.GO, "Clear", List.of(),
                    List.of(slot(Verdict.GO, null)), null, null, null, null, null, null);
            BriefingDay day = day(TODAY, new BriefingEventSummary(
                    TargetType.SUNRISE, List.of(untimed), List.of()));

            assertThat(generator.generateHeadline(List.of(day)))
                    .isEqualTo(SUNRISE_EMOJI + " Today sunrise GO in Alpha");
        }

        @Test
        @DisplayName("A today event with no slots at all is not past, so it is kept")
        void todayEventWithEmptySlotsIsKept() {
            BriefingRegion noSlots = new BriefingRegion("Alpha", Verdict.GO, "Clear", List.of(),
                    List.of(), null, null, null, null, null, null);
            BriefingDay day = day(TODAY, new BriefingEventSummary(
                    TargetType.SUNRISE, List.of(noSlots), List.of()));

            assertThat(generator.generateHeadline(List.of(day)))
                    .isEqualTo(SUNRISE_EMOJI + " Today sunrise GO in Alpha");
        }

        @Test
        @DisplayName("The first slot with a solar time decides pastness, even if later slots differ")
        void firstTimedSlotDecidesPastness() {
            BriefingRegion mixed = new BriefingRegion("Alpha", Verdict.GO, "Clear", List.of(),
                    List.of(slot(Verdict.GO, null), slot(Verdict.GO, NOW.minusHours(2)),
                            slot(Verdict.GO, NOW.plusHours(5))),
                    null, null, null, null, null, null);
            BriefingDay day = day(TODAY, new BriefingEventSummary(
                    TargetType.SUNRISE, List.of(mixed), List.of()));

            assertThat(generator.generateHeadline(List.of(day)))
                    .isEqualTo("No promising conditions in the next two days");
        }

        @Test
        @DisplayName("A past-timed event on a later day is not skipped")
        void pastTimedEventOnLaterDayIsKept() {
            BriefingDay day = day(TOMORROW, event(TargetType.SUNRISE,
                    region("Alpha", Verdict.GO, NOW.minusHours(20))));

            assertThat(generator.generateHeadline(List.of(day)))
                    .isEqualTo(SUNRISE_EMOJI + " Tomorrow sunrise GO in Alpha");
        }

        @Test
        @DisplayName("Events with no GO region contribute no opportunity")
        void eventsWithoutGoRegionsAreIgnored() {
            BriefingDay day = day(TODAY, event(TargetType.SUNRISE,
                    region("Alpha", Verdict.MARGINAL, NOW.plusHours(1)),
                    region("Beta", Verdict.STANDDOWN, NOW.plusHours(1))));

            assertThat(generator.generateHeadline(List.of(day)))
                    .isEqualTo("Marginal only " + DASH + " best: today sunrise in Alpha");
        }

        @Test
        @DisplayName("A day with no event summaries yields the stand-down line")
        void dayWithNoEventsYieldsStanddown() {
            assertThat(generator.generateHeadline(List.of(new BriefingDay(TODAY, List.of()))))
                    .isEqualTo("No promising conditions in the next two days");
        }

        @Test
        @DisplayName("An empty day list yields the stand-down line")
        void emptyDaysYieldsStanddown() {
            assertThat(generator.generateHeadline(List.of()))
                    .isEqualTo("No promising conditions in the next two days");
        }

        @Test
        @DisplayName("A null day list throws NullPointerException")
        void nullDaysThrows() {
            assertThatThrownBy(() -> generator.generateHeadline(null))
                    .isInstanceOf(NullPointerException.class);
        }

        @Test
        @DisplayName("Today is the London civil date: 23:30 UTC in summer is already tomorrow's date")
        void todayIsTheLondonDate() {
            BriefingHeadlineGenerator bst = new BriefingHeadlineGenerator(
                    Clock.fixed(Instant.parse("2026-07-15T23:30:00Z"), ZoneOffset.UTC));
            BriefingDay london = day(LocalDate.of(2026, 7, 16), event(TargetType.SUNRISE,
                    region("Alpha", Verdict.GO, LocalDateTime.of(2026, 7, 16, 4, 50))));

            assertThat(bst.generateHeadline(List.of(london)))
                    .isEqualTo(SUNRISE_EMOJI + " Today sunrise GO in Alpha");
        }

        @Test
        @DisplayName("Now is the UTC wall time: a 23:00 UTC event is past at 23:30 UTC")
        void nowIsTheClockWallTime() {
            BriefingHeadlineGenerator bst = new BriefingHeadlineGenerator(
                    Clock.fixed(Instant.parse("2026-07-15T23:30:00Z"), ZoneOffset.UTC));
            BriefingDay london = day(LocalDate.of(2026, 7, 16), event(TargetType.SUNRISE,
                    region("Alpha", Verdict.GO, LocalDateTime.of(2026, 7, 15, 23, 0))));

            assertThat(bst.generateHeadline(List.of(london)))
                    .isEqualTo("No promising conditions in the next two days");
        }
    }

    @Nested
    @DisplayName("Picking the best opportunity")
    class PickTests {

        @Test
        @DisplayName("Today beats tomorrow even when tomorrow has more GO regions")
        void todayBeatsTomorrow() {
            BriefingDay today = day(TODAY, event(TargetType.SUNSET,
                    region("One", Verdict.GO, NOW.plusHours(2))));
            BriefingDay tomorrow = day(TOMORROW, event(TargetType.SUNRISE,
                    region("A", Verdict.GO, null), region("B", Verdict.GO, null),
                    region("C", Verdict.GO, null), region("D", Verdict.GO, null)));

            assertThat(generator.generateHeadline(List.of(tomorrow, today)))
                    .isEqualTo(SUNSET_EMOJI + " Today sunset GO in One");
        }

        @Test
        @DisplayName("Within one day, the event with more GO regions wins")
        void moreGoRegionsWinsWithinDay() {
            BriefingDay today = day(TODAY,
                    event(TargetType.SUNRISE, region("Solo", Verdict.GO, NOW.plusHours(1))),
                    event(TargetType.SUNSET, region("P", Verdict.GO, NOW.plusHours(6)),
                            region("Q", Verdict.GO, NOW.plusHours(6))));

            assertThat(generator.generateHeadline(List.of(today)))
                    .isEqualTo(SUNSET_EMOJI + " Today sunset GO in P and Q");
        }

        @Test
        @DisplayName("A tie on day and GO count keeps the earlier event")
        void tieKeepsFirstEvent() {
            BriefingDay today = day(TODAY,
                    event(TargetType.SUNRISE, region("First", Verdict.GO, null)),
                    event(TargetType.SUNSET, region("Second", Verdict.GO, null)));

            assertThat(generator.generateHeadline(List.of(today)))
                    .isEqualTo(SUNRISE_EMOJI + " Today sunrise GO in First");
        }

        @Test
        @DisplayName("A day that is not today is labelled Tomorrow when it is the only option")
        void nonTodayIsLabelledTomorrow() {
            BriefingDay later = day(TODAY.plusDays(2), event(TargetType.SUNSET,
                    region("Far", Verdict.GO, null)));

            assertThat(generator.generateHeadline(List.of(later)))
                    .isEqualTo(SUNSET_EMOJI + " Tomorrow sunset GO in Far");
        }
    }

    @Nested
    @DisplayName("Formatting the GO headline")
    class FormatTests {

        @Test
        @DisplayName("Five GO regions: looking excellent with the verdict breakdown")
        void fiveGoRegionsLookingExcellent() {
            BriefingDay today = day(TODAY, event(TargetType.SUNRISE,
                    go("A"), go("B"), go("C"), go("D"), go("E")));

            assertThat(generator.generateHeadline(List.of(today)))
                    .isEqualTo(SUNRISE_EMOJI + " Today sunrise looking excellent " + DASH
                            + " 5 regions GO");
        }

        @Test
        @DisplayName("Six GO regions with one marginal and two stand-down: full breakdown")
        void sixGoWithMarginalAndStanddown() {
            BriefingDay today = day(TODAY, event(TargetType.SUNSET,
                    go("A"), go("B"), go("C"), go("D"), go("E"), go("F"),
                    region("M", Verdict.MARGINAL, null),
                    region("S1", Verdict.STANDDOWN, null),
                    region("S2", Verdict.STANDDOWN, null)));

            assertThat(generator.generateHeadline(List.of(today)))
                    .isEqualTo(SUNSET_EMOJI + " Today sunset looking excellent " + DASH
                            + " 6 regions GO, 1 region MARGINAL, 2 regions STANDDOWN");
        }

        @Test
        @DisplayName("Four GO regions: names the top region and 3 more, then the breakdown")
        void fourGoRegionsNamesTopAndMore() {
            BriefingDay today = day(TODAY, event(TargetType.SUNRISE,
                    go("Top"), go("B"), go("C"), go("D"),
                    region("M1", Verdict.MARGINAL, null), region("M2", Verdict.MARGINAL, null)));

            assertThat(generator.generateHeadline(List.of(today)))
                    .isEqualTo(SUNRISE_EMOJI + " Today sunrise " + DASH + " GO in Top and 3 more, "
                            + "4 regions GO, 2 regions MARGINAL");
        }

        @Test
        @DisplayName("Three GO regions is the lower edge of the 'and N more' wording")
        void threeGoRegionsLowerEdge() {
            BriefingDay today = day(TODAY, event(TargetType.SUNSET,
                    go("Top"), go("B"), go("C"), region("S", Verdict.STANDDOWN, null)));

            assertThat(generator.generateHeadline(List.of(today)))
                    .isEqualTo(SUNSET_EMOJI + " Today sunset " + DASH + " GO in Top and 2 more, "
                            + "3 regions GO, 1 region STANDDOWN");
        }

        @Test
        @DisplayName("Two GO regions: both named, then the non-GO suffix")
        void twoGoRegionsBothNamed() {
            BriefingDay today = day(TODAY, event(TargetType.SUNRISE,
                    go("First"), go("Second"), region("M", Verdict.MARGINAL, null),
                    region("S", Verdict.STANDDOWN, null)));

            assertThat(generator.generateHeadline(List.of(today)))
                    .isEqualTo(SUNRISE_EMOJI + " Today sunrise GO in First and Second"
                            + ", 1 region MARGINAL, 1 region STANDDOWN");
        }

        @Test
        @DisplayName("Two GO regions and nothing else: no suffix")
        void twoGoRegionsNoSuffix() {
            BriefingDay today = day(TODAY, event(TargetType.SUNSET, go("First"), go("Second")));

            assertThat(generator.generateHeadline(List.of(today)))
                    .isEqualTo(SUNSET_EMOJI + " Today sunset GO in First and Second");
        }

        @Test
        @DisplayName("One GO region: names it, then plural non-GO suffixes")
        void oneGoRegionPluralSuffix() {
            BriefingDay today = day(TODAY, event(TargetType.SUNRISE,
                    go("Solo"), region("M1", Verdict.MARGINAL, null),
                    region("M2", Verdict.MARGINAL, null), region("S1", Verdict.STANDDOWN, null),
                    region("S2", Verdict.STANDDOWN, null), region("S3", Verdict.STANDDOWN, null)));

            assertThat(generator.generateHeadline(List.of(today)))
                    .isEqualTo(SUNRISE_EMOJI + " Today sunrise GO in Solo"
                            + ", 2 regions MARGINAL, 3 regions STANDDOWN");
        }

        @Test
        @DisplayName("Regions with a null verdict count towards neither GO, MARGINAL nor STANDDOWN")
        void nullVerdictRegionsAreIgnored() {
            BriefingDay today = day(TODAY, event(TargetType.SUNRISE,
                    go("Solo"), region("Unknown", null, null)));

            assertThat(generator.generateHeadline(List.of(today)))
                    .isEqualTo(SUNRISE_EMOJI + " Today sunrise GO in Solo");
        }
    }

    @Nested
    @DisplayName("The marginal and stand-down fallback")
    class MarginalTests {

        @Test
        @DisplayName("Marginal today sunrise names the first marginal region")
        void marginalTodaySunrise() {
            BriefingDay today = day(TODAY, event(TargetType.SUNRISE,
                    region("Calm", Verdict.STANDDOWN, null),
                    region("Fair", Verdict.MARGINAL, null),
                    region("Later", Verdict.MARGINAL, null)));

            assertThat(generator.generateHeadline(List.of(today)))
                    .isEqualTo("Marginal only " + DASH + " best: today sunrise in Fair");
        }

        @Test
        @DisplayName("Marginal tomorrow sunset is labelled tomorrow and sunset")
        void marginalTomorrowSunset() {
            BriefingDay tomorrow = day(TOMORROW, event(TargetType.SUNSET,
                    region("Fair", Verdict.MARGINAL, null)));

            assertThat(generator.generateHeadline(List.of(tomorrow)))
                    .isEqualTo("Marginal only " + DASH + " best: tomorrow sunset in Fair");
        }

        @Test
        @DisplayName("Marginal search is in day order, not best order: the first marginal wins")
        void firstMarginalInDayOrderWins() {
            BriefingDay today = day(TODAY, event(TargetType.SUNRISE,
                    region("Early", Verdict.MARGINAL, null)));
            BriefingDay tomorrow = day(TOMORROW, event(TargetType.SUNRISE,
                    region("Other", Verdict.MARGINAL, null)));

            assertThat(generator.generateHeadline(List.of(tomorrow, today)))
                    .isEqualTo("Marginal only " + DASH + " best: tomorrow sunrise in Other");
        }

        @Test
        @DisplayName("A past marginal event today is skipped in favour of a later one")
        void pastMarginalTodaySkipped() {
            BriefingDay today = day(TODAY,
                    event(TargetType.SUNRISE, region("Gone", Verdict.MARGINAL, NOW.minusHours(3))),
                    event(TargetType.SUNSET, region("Ahead", Verdict.MARGINAL, NOW.plusHours(4))));

            assertThat(generator.generateHeadline(List.of(today)))
                    .isEqualTo("Marginal only " + DASH + " best: today sunset in Ahead");
        }

        @Test
        @DisplayName("Only stand-down regions yields the stand-down line")
        void onlyStanddownRegions() {
            BriefingDay today = day(TODAY, event(TargetType.SUNRISE,
                    region("Calm", Verdict.STANDDOWN, null)));

            assertThat(generator.generateHeadline(List.of(today)))
                    .isEqualTo("No promising conditions in the next two days");
        }

        @Test
        @DisplayName("An event with no regions yields the stand-down line")
        void eventWithNoRegions() {
            BriefingDay today = day(TODAY,
                    new BriefingEventSummary(TargetType.SUNRISE, new ArrayList<>(), List.of()));

            assertThat(generator.generateHeadline(List.of(today)))
                    .isEqualTo("No promising conditions in the next two days");
        }
    }

    private static BriefingDay day(LocalDate date, BriefingEventSummary... events) {
        return new BriefingDay(date, List.of(events));
    }

    private static BriefingEventSummary event(TargetType type, BriefingRegion... regions) {
        return new BriefingEventSummary(type, List.of(regions), List.of());
    }

    private static BriefingRegion go(String name) {
        return region(name, Verdict.GO, null);
    }

    private static BriefingRegion region(String name, Verdict verdict, LocalDateTime solarTime) {
        List<BriefingSlot> slots = solarTime == null
                ? List.of() : List.of(slot(verdict, solarTime));
        return new BriefingRegion(name, verdict, "Clear", List.of(), slots,
                null, null, null, null, null, null);
    }

    private static BriefingSlot slot(Verdict verdict, LocalDateTime time) {
        return new BriefingSlot("Spot", time, verdict,
                new BriefingSlot.WeatherConditions(20, BigDecimal.ZERO, 15000, 70,
                        8.0, null, null, BigDecimal.ONE, 0, 0),
                BriefingSlot.TideInfo.NONE, List.of());
    }
}
