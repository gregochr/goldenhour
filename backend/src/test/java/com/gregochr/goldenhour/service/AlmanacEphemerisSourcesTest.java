package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.AlmanacKind;
import com.gregochr.solarutils.MoonriseMoonsetCalculator;
import com.gregochr.solarutils.SolarCalculator;
import com.gregochr.solarutils.LunarCalculator;
import java.time.Instant;
import com.gregochr.goldenhour.model.AlmanacEvent;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * Unit tests for the three ephemeris sources whose defining behaviour is that they report
 * <em>every</em> occurrence in a range, not the first one.
 */
@ExtendWith(MockitoExtension.class)
class AlmanacEphemerisSourcesTest {

    @Mock
    private LunarPhaseService lunarPhaseService;

    @Mock
    private NlcClarityService nlcClarityService;

    @Nested
    @DisplayName("MeteorAlmanacSource")
    class Meteor {

        @Mock
        private MeteorMoonGate moonGate;

        private MeteorHotTopicStrategy.Shower shower(String name) {
            return MeteorHotTopicStrategy.SHOWERS.stream()
                    .filter(s -> s.name().equals(name)).findFirst().orElseThrow();
        }

        private MeteorMoonGate.MoonOverShower dark(int pct) {
            return new MeteorMoonGate.MoonOverShower(pct, false, false, Optional.empty(), Optional.empty());
        }

        private void stubDark(String name, LocalDate night, int pct) {
            when(moonGate.assess(shower(name), night)).thenReturn(dark(pct));
        }

        @Test
        @DisplayName("reports every shower peaking in the range, where the hot-topic strategy "
                + "reports only the first")
        void reportsEveryShowerNotJustTheFirst() {
            stubDark("Perseids", LocalDate.of(2026, 8, 12), 10);
            stubDark("Draconids", LocalDate.of(2026, 10, 8), 10);
            stubDark("Orionids", LocalDate.of(2026, 10, 20), 10);
            stubDark("S. Taurids", LocalDate.of(2026, 11, 5), 10);
            stubDark("N. Taurids", LocalDate.of(2026, 11, 12), 10);
            stubDark("Leonids", LocalDate.of(2026, 11, 17), 10);
            stubDark("Geminids", LocalDate.of(2026, 12, 14), 10);
            stubDark("Ursids", LocalDate.of(2026, 12, 22), 10);

            // 1 Aug to 31 Dec covers Perseids (12 Aug), Draconids (8 Oct), Orionids (20 Oct),
            // S. Taurids (5 Nov), N. Taurids (12 Nov), Leonids (17 Nov), Geminids (14 Dec) and
            // Ursids (22 Dec).
            List<AlmanacEvent> events = new MeteorAlmanacSource(moonGate, MeteorPeakCalendars.empty())
                    .events(LocalDate.of(2026, 8, 1), LocalDate.of(2026, 12, 31));

            assertThat(events).extracting(AlmanacEvent::title)
                    .containsExactlyInAnyOrder("Perseids", "Draconids", "Orionids",
                            "S. Taurids", "N. Taurids", "Leonids", "Geminids", "Ursids");
        }

        @Test
        @DisplayName("a moonlit peak is still reported, with the illumination as a caveat — an "
                + "almanac states when the shower is, not whether tonight is worth it")
        void aWashedOutShowerIsKeptAndFlagged() {
            when(moonGate.assess(shower("Perseids"), LocalDate.of(2026, 8, 12))).thenReturn(
                    new MeteorMoonGate.MoonOverShower(92, true, false, Optional.empty(), Optional.empty()));

            AlmanacEvent perseids = new MeteorAlmanacSource(moonGate, MeteorPeakCalendars.empty())
                    .events(LocalDate.of(2026, 8, 10), LocalDate.of(2026, 8, 14)).getFirst();

            assertThat(perseids.title()).isEqualTo("Perseids");
            assertThat(perseids.meta()).containsEntry("washedOut", "true");
            assertThat(perseids.meta()).containsEntry("moonIllumination", "92%");
            assertThat(perseids.detail()).startsWith("Perseids peak, around 100 meteors an hour");
            assertThat(perseids.detail()).contains("92% lit, so only the brightest will show");
        }

        @Test
        @DisplayName("a dark peak carries no washedOut key at all rather than washedOut=false")
        void aDarkPeakOmitsTheFlag() {
            stubDark("Perseids", LocalDate.of(2026, 8, 12), 5);

            AlmanacEvent perseids = new MeteorAlmanacSource(moonGate, MeteorPeakCalendars.empty())
                    .events(LocalDate.of(2026, 8, 10), LocalDate.of(2026, 8, 14)).getFirst();

            assertThat(perseids.meta()).doesNotContainKey("washedOut");
            assertThat(perseids.detail()).doesNotContain("lit");
        }

        @Test
        @DisplayName("a bright moon that is down throughout is not a caveat, and the detail says why")
        void aBrightMoonDownThroughoutSaysSo() {
            when(moonGate.assess(shower("Leonids"), LocalDate.of(2026, 11, 17))).thenReturn(
                    new MeteorMoonGate.MoonOverShower(57, false, true, Optional.empty(), Optional.empty()));

            AlmanacEvent leonids = new MeteorAlmanacSource(moonGate, MeteorPeakCalendars.empty())
                    .events(LocalDate.of(2026, 11, 16), LocalDate.of(2026, 11, 18)).getFirst();

            assertThat(leonids.meta()).doesNotContainKey("washedOut")
                    .containsEntry("moonIllumination", "57%");
            assertThat(leonids.detail()).endsWith(" The moon is 57% lit but down during the best hours.");
        }

        @Test
        @DisplayName("a moon that sets inside the best hours says when")
        void aMoonSettingInTheWindowSaysWhen() {
            when(moonGate.assess(shower("Orionids"), LocalDate.of(2026, 10, 20))).thenReturn(
                    new MeteorMoonGate.MoonOverShower(60, false, false,
                            Optional.of(LocalTime.of(2, 56)), Optional.empty()));

            AlmanacEvent orionids = new MeteorAlmanacSource(moonGate, MeteorPeakCalendars.empty())
                    .events(LocalDate.of(2026, 10, 19), LocalDate.of(2026, 10, 21)).getFirst();

            assertThat(orionids.meta()).doesNotContainKey("washedOut");
            assertThat(orionids.detail()).endsWith(" The moon is 60% lit and sets around 02:56.");
        }

        @Test
        @DisplayName("a moon that rises inside the best hours says when")
        void aMoonRisingInTheWindowSaysWhen() {
            when(moonGate.assess(shower("Geminids"), LocalDate.of(2026, 12, 14))).thenReturn(
                    new MeteorMoonGate.MoonOverShower(40, false, false,
                            Optional.empty(), Optional.of(LocalTime.of(0, 30))));

            AlmanacEvent geminids = new MeteorAlmanacSource(moonGate, MeteorPeakCalendars.empty())
                    .events(LocalDate.of(2026, 12, 13), LocalDate.of(2026, 12, 15)).getFirst();

            assertThat(geminids.detail()).endsWith(" The moon is 40% lit and rises around 00:30.");
        }

        @Test
        @DisplayName("a moon lit 40% with no rise or set in the window adds no suffix")
        void aThinMoonUpAllWindowAddsNoSuffix() {
            stubDark("Perseids", LocalDate.of(2026, 8, 12), 40);

            AlmanacEvent perseids = new MeteorAlmanacSource(moonGate, MeteorPeakCalendars.empty())
                    .events(LocalDate.of(2026, 8, 10), LocalDate.of(2026, 8, 14)).getFirst();

            assertThat(perseids.detail()).doesNotContain("The moon is");
        }

        @Test
        @DisplayName("a range straddling new year picks up both December and January showers")
        void straddlesTheYearBoundary() {
            stubDark("Geminids", LocalDate.of(2026, 12, 14), 10);
            stubDark("Ursids", LocalDate.of(2026, 12, 22), 10);
            stubDark("Quadrantids", LocalDate.of(2027, 1, 3), 10);

            List<AlmanacEvent> events = new MeteorAlmanacSource(moonGate, MeteorPeakCalendars.empty())
                    .events(LocalDate.of(2026, 12, 10), LocalDate.of(2027, 1, 10));

            assertThat(events).extracting(AlmanacEvent::title)
                    .containsExactlyInAnyOrder("Geminids", "Ursids", "Quadrantids");
        }

        @Test
        @DisplayName("catalogue facts are carried through from the shared shower table")
        void carriesCatalogueFacts() {
            stubDark("Geminids", LocalDate.of(2026, 12, 14), 10);

            AlmanacEvent geminids = new MeteorAlmanacSource(moonGate, MeteorPeakCalendars.empty())
                    .events(LocalDate.of(2026, 12, 13), LocalDate.of(2026, 12, 15)).getFirst();

            assertThat(geminids.meta())
                    .containsEntry("zhr", "150")
                    .containsEntry("radiant", "E")
                    .containsEntry("bestHours", "22:00–02:00");
            assertThat(geminids.dayCount()).isEqualTo(1);
        }

        @Test
        @DisplayName("a 7-30 Nov 2026 range returns the Leonids and the N. Taurids (minor), but not the "
                + "S. Taurids of 5 Nov")
        void novemberReturnsLeonidsAndMinorTaurids() {
            stubDark("N. Taurids", LocalDate.of(2026, 11, 12), 10);
            stubDark("Leonids", LocalDate.of(2026, 11, 17), 10);

            List<AlmanacEvent> events = new MeteorAlmanacSource(moonGate, MeteorPeakCalendars.empty())
                    .events(LocalDate.of(2026, 11, 7), LocalDate.of(2026, 11, 30));

            assertThat(events).extracting(AlmanacEvent::title)
                    .containsExactly("N. Taurids", "Leonids");
            assertThat(events.get(0).meta()).containsEntry("minor", "true")
                    .doesNotContainKeys("ukRate", "lowRadiant");
            assertThat(events.get(1).meta()).doesNotContainKeys("minor", "ukRate", "lowRadiant")
                    .containsEntry("zhr", "15")
                    .containsEntry("radiant", "SE");
            assertThat(events.get(1).startDate()).isEqualTo(LocalDate.of(2026, 11, 17));
        }

        @Test
        @DisplayName("a low-radiant shower names the UK rate and the low radiant, and does not present the ZHR "
                + "as the expected rate")
        void lowRadiantShowerNamesTheUkRate() {
            stubDark("Eta Aquariids", LocalDate.of(2026, 5, 5), 10);

            AlmanacEvent eta = new MeteorAlmanacSource(moonGate, MeteorPeakCalendars.empty())
                    .events(LocalDate.of(2026, 5, 4), LocalDate.of(2026, 5, 6)).getFirst();

            assertThat(eta.title()).isEqualTo("Eta Aquariids");
            assertThat(eta.meta()).containsEntry("ukRate", "5")
                    .containsEntry("lowRadiant", "true")
                    .containsEntry("minor", "true")
                    .containsEntry("zhr", "50");
            assertThat(eta.detail()).contains("expect nearer 5")
                    .contains("radiant stays low from the UK")
                    .doesNotContain("around 50 meteors an hour at best");
        }

        @Test
        @DisplayName("a major shower carries no ukRate, lowRadiant or minor key")
        void majorShowerOmitsTheLowRadiantKeys() {
            stubDark("Perseids", LocalDate.of(2026, 8, 12), 10);

            AlmanacEvent perseids = new MeteorAlmanacSource(moonGate, MeteorPeakCalendars.empty())
                    .events(LocalDate.of(2026, 8, 10), LocalDate.of(2026, 8, 14)).getFirst();

            assertThat(perseids.meta()).doesNotContainKeys("ukRate", "lowRadiant", "minor");
        }

        @Test
        @DisplayName("every shower's detail stays under Ask's 200-character cap with every moon suffix at 100%")
        void everyDetailFitsAsksCap() {
            List<MeteorMoonGate.MoonOverShower> variants = List.of(
                    new MeteorMoonGate.MoonOverShower(100, true, false, Optional.empty(), Optional.empty()),
                    new MeteorMoonGate.MoonOverShower(100, false, true, Optional.empty(), Optional.empty()),
                    new MeteorMoonGate.MoonOverShower(100, false, false,
                            Optional.of(LocalTime.of(23, 59)), Optional.empty()),
                    new MeteorMoonGate.MoonOverShower(100, false, false,
                            Optional.empty(), Optional.of(LocalTime.of(23, 59))));
            for (MeteorMoonGate.MoonOverShower variant : variants) {
                MeteorMoonGate gate = mock(MeteorMoonGate.class);
                for (MeteorHotTopicStrategy.Shower s : MeteorHotTopicStrategy.SHOWERS) {
                    when(gate.assess(s, s.peak().atYear(2026))).thenReturn(variant);
                }

                List<AlmanacEvent> events = new MeteorAlmanacSource(gate, MeteorPeakCalendars.empty())
                        .events(LocalDate.of(2026, 1, 1), LocalDate.of(2026, 12, 31));

                assertThat(events).hasSize(12);
                assertThat(events).allSatisfy(event -> {
                    assertThat(event.detail()).as(event.title()).hasSizeLessThan(200);
                    assertThat(event.detail()).as(event.title()).contains("100% lit");
                });
            }
        }

        @Test
        @DisplayName("the night before the range is returned only when its best hours run into it")
        void theNightBeforeIsReturnedOnlyWhenItRunsIn() {
            MeteorMoonGate real = new MeteorMoonGate(new LunarCalculator(), new SolarCalculator(),
                    new MoonriseMoonsetCalculator());
            MeteorAlmanacSource source = new MeteorAlmanacSource(real, MeteorPeakCalendars.empty());

            assertThat(source.events(LocalDate.of(2027, 1, 4), LocalDate.of(2027, 1, 10)))
                    .extracting(AlmanacEvent::title).containsExactly("Quadrantids");
            assertThat(source.events(LocalDate.of(2027, 1, 5), LocalDate.of(2027, 1, 10))).isEmpty();
            assertThat(source.events(LocalDate.of(2026, 10, 9), LocalDate.of(2026, 10, 10))).isEmpty();
        }

        @Test
        @DisplayName("listedUntil is the end of the best hours, for a meteor entry with usable hours only")
        void listedUntilIsTheEndOfTheBestHours() {
            MeteorMoonGate real = new MeteorMoonGate(new LunarCalculator(), new SolarCalculator(),
                    new MoonriseMoonsetCalculator());
            MeteorAlmanacSource source = new MeteorAlmanacSource(real, MeteorPeakCalendars.empty());
            LocalDate night = LocalDate.of(2026, 8, 12);

            assertThat(source.listedUntil(meteorEvent("meteor", night, "01:00–04:00")))
                    .contains(Instant.parse("2026-08-13T03:00:00Z"));
            assertThat(source.listedUntil(meteorEvent("meteor", night, "after midnight"))).isEmpty();
            assertThat(source.listedUntil(meteorEvent("meteor", night, null))).isEmpty();
            assertThat(source.listedUntil(meteorEvent("eclipse", night, "01:00–04:00"))).isEmpty();
        }

        private AlmanacEvent meteorEvent(String type, LocalDate night, String bestHours) {
            return AlmanacEvent.onDay(night, AlmanacKind.ALMANAC, type, "t", "d",
                    AlmanacEvent.metaOf("bestHours", bestHours), List.of());
        }

        @Test
        @DisplayName("a quiet range yields nothing")
        void aQuietRangeIsEmpty() {
            assertThat(new MeteorAlmanacSource(moonGate, MeteorPeakCalendars.empty())
                    .events(LocalDate.of(2026, 6, 1), LocalDate.of(2026, 6, 30))).isEmpty();
        }
    }

    @Nested
    @DisplayName("SupermoonAlmanacSource")
    class Supermoon {

        private final LocalDate start = LocalDate.of(2026, 9, 1);

        /** Full-moon-at-perigee on the given offsets from start, over a span of days. */
        private void supermoonOn(int span, int... offsets) {
            // -1 and span are probed by the outward walk that finds a span's true first and last
            // night; unstubbed they would be a strict-stubbing miss rather than "not a supermoon".
            for (int i = -1; i <= span; i++) {
                LocalDate date = start.plusDays(i);
                boolean hit = false;
                for (int offset : offsets) {
                    if (offset == i) {
                        hit = true;
                        break;
                    }
                }
                lenient().when(lunarPhaseService.isFullMoon(date)).thenReturn(hit);
                lenient().when(lunarPhaseService.daysFromNearestPerigee(date))
                        .thenReturn(hit ? 1.0 : 99.0);
            }
        }

        @Test
        @DisplayName("adjacent qualifying nights collapse into one supermoon, not three")
        void adjacentNightsBecomeOneEvent() {
            supermoonOn(5, 1, 2, 3);

            List<AlmanacEvent> events =
                    new SupermoonAlmanacSource(lunarPhaseService).events(start, start.plusDays(4));

            assertThat(events).hasSize(1);
            assertThat(events.getFirst().startDate()).isEqualTo(start.plusDays(1));
            assertThat(events.getFirst().endDate()).isEqualTo(start.plusDays(3));
            assertThat(events.getFirst().dayCount()).isEqualTo(3);
        }

        @Test
        @DisplayName("two separated supermoons are reported separately, where the hot-topic "
                + "strategy returns on the first")
        void reportsEverySupermoonInTheRange() {
            supermoonOn(6, 0, 4);

            List<AlmanacEvent> events =
                    new SupermoonAlmanacSource(lunarPhaseService).events(start, start.plusDays(5));

            assertThat(events).hasSize(2);
            assertThat(events).extracting(AlmanacEvent::startDate)
                    .containsExactly(start, start.plusDays(4));
        }

        @Test
        @DisplayName("the peak night named is the one nearest perigee, not the middle of the span")
        void namesTheNightNearestPerigee() {
            for (int i = 0; i < 3; i++) {
                when(lunarPhaseService.isFullMoon(start.plusDays(i))).thenReturn(true);
            }
            when(lunarPhaseService.daysFromNearestPerigee(start)).thenReturn(2.5);
            when(lunarPhaseService.daysFromNearestPerigee(start.plusDays(1))).thenReturn(1.4);
            when(lunarPhaseService.daysFromNearestPerigee(start.plusDays(2))).thenReturn(0.2);

            AlmanacEvent event = new SupermoonAlmanacSource(lunarPhaseService)
                    .events(start, start.plusDays(2)).getFirst();

            assertThat(event.meta()).containsEntry("peakDate", start.plusDays(2).toString());
        }

        @Test
        @DisplayName("a full moon outside the perigee window is not a supermoon")
        void aFullMoonAloneDoesNotQualify() {
            when(lunarPhaseService.isFullMoon(start)).thenReturn(true);
            when(lunarPhaseService.daysFromNearestPerigee(start)).thenReturn(6.0);

            assertThat(new SupermoonAlmanacSource(lunarPhaseService).events(start, start))
                    .isEmpty();
        }

        @Test
        @DisplayName("a supermoon still open on the last day of the range is closed and kept")
        void closesAnOpenSpanAtTheEndOfTheRange() {
            supermoonOn(2, 1);

            List<AlmanacEvent> events =
                    new SupermoonAlmanacSource(lunarPhaseService).events(start, start.plusDays(1));

            assertThat(events).hasSize(1);
            assertThat(events.getFirst().endDate()).isEqualTo(start.plusDays(1));
        }
    }

    @Nested
    @DisplayName("NlcSeasonAlmanacSource")
    class NlcSeason {

        @Test
        @DisplayName("the in-season stretch becomes one span, whatever its length")
        void groupsTheSeasonIntoOneSpan() {
            LocalDate from = LocalDate.of(2026, 5, 20);
            for (int i = 0; i <= 10; i++) {
                LocalDate date = from.plusDays(i);
                when(nlcClarityService.isNlcSeason(date)).thenReturn(i >= 5);
            }

            List<AlmanacEvent> events =
                    new NlcSeasonAlmanacSource(nlcClarityService).events(from, from.plusDays(10));

            assertThat(events).hasSize(1);
            assertThat(events.getFirst().startDate()).isEqualTo(from.plusDays(5));
            assertThat(events.getFirst().endDate()).isEqualTo(from.plusDays(10));
            assertThat(events.getFirst().type()).isEqualTo(NlcSeasonAlmanacSource.TYPE);
        }

        @Test
        @DisplayName("a season clipped by the end of the window says so, so a reader does not "
                + "mistake the window edge for the season's end")
        void flagsAClippedEnd() {
            LocalDate from = LocalDate.of(2026, 6, 1);
            for (int i = -1; i <= 4; i++) {
                when(nlcClarityService.isNlcSeason(from.plusDays(i))).thenReturn(true);
            }

            AlmanacEvent event = new NlcSeasonAlmanacSource(nlcClarityService)
                    .events(from, from.plusDays(3)).getFirst();

            assertThat(event.meta()).containsEntry("startsBeforeWindow", "true");
            assertThat(event.meta()).containsEntry("endsAfterWindow", "true");
        }

        @Test
        @DisplayName("a season that genuinely opens on the feed's first day is NOT flagged as "
                + "clipped — the flags ask the season, not the window")
        void doesNotFlagAGenuineSeasonBoundary() {
            // The old test could not tell these apart: it stubbed every day in season, so
            // "clipped" and "really starts here" produced identical input. Once a year the real
            // boundary was reported as a rendering artefact.
            LocalDate from = LocalDate.of(2026, 5, 25);
            when(nlcClarityService.isNlcSeason(from.minusDays(1))).thenReturn(false);
            for (int i = 0; i <= 3; i++) {
                when(nlcClarityService.isNlcSeason(from.plusDays(i))).thenReturn(true);
            }
            when(nlcClarityService.isNlcSeason(from.plusDays(4))).thenReturn(true);

            AlmanacEvent event = new NlcSeasonAlmanacSource(nlcClarityService)
                    .events(from, from.plusDays(3)).getFirst();

            assertThat(event.meta()).doesNotContainKey("startsBeforeWindow");
            assertThat(event.meta()).containsEntry("endsAfterWindow", "true");
        }

        @Test
        @DisplayName("a season entirely inside the window carries neither clipping flag")
        void anUnclippedSeasonCarriesNoFlags() {
            LocalDate from = LocalDate.of(2026, 5, 1);
            for (int i = 0; i <= 4; i++) {
                when(nlcClarityService.isNlcSeason(from.plusDays(i)))
                        .thenReturn(i == 1 || i == 2 || i == 3);
            }
            // Probed by the clip check; both ends are genuine season boundaries here.
            when(nlcClarityService.isNlcSeason(from)).thenReturn(false);

            AlmanacEvent event = new NlcSeasonAlmanacSource(nlcClarityService)
                    .events(from, from.plusDays(4)).getFirst();

            assertThat(event.meta()).isEmpty();
            assertThat(event.isDatesOnly()).isTrue();
        }

        @Test
        @DisplayName("out of season entirely yields nothing — and never claims a display")
        void outOfSeasonIsEmpty() {
            LocalDate from = LocalDate.of(2026, 1, 1);
            for (int i = 0; i <= 2; i++) {
                when(nlcClarityService.isNlcSeason(from.plusDays(i))).thenReturn(false);
            }

            assertThat(new NlcSeasonAlmanacSource(nlcClarityService).events(from, from.plusDays(2)))
                    .isEmpty();
        }

        @Test
        @DisplayName("the copy states NLC cannot be forecast, since the fixed dates could "
                + "otherwise read as a promise of a display")
        void theCopyCarriesTheUnforecastableCaveat() {
            LocalDate from = LocalDate.of(2026, 6, 1);
            when(nlcClarityService.isNlcSeason(from)).thenReturn(true);

            AlmanacEvent event =
                    new NlcSeasonAlmanacSource(nlcClarityService).events(from, from).getFirst();

            assertThat(event.detail()).contains("cannot be forecast");
        }
    }
}
