package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.TodaysLightResponse;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import com.gregochr.goldenhour.entity.RegionEntity;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.core.Authentication;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.NoSuchElementException;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * The masthead's sunrise and sunset.
 *
 * <p>The claims worth pinning are the ones a green render would not catch: the row's clock times
 * are on the <em>UK civil</em> clock rather than the UTC one {@link SolarService} returns, "today"
 * is the UK civil date rather than the UTC one, and a civil boundary the solar library cannot compute is
 * replaced, never printed as midnight.
 *
 * <p>{@link SolarService} is used for real, not mocked. It is a deterministic wrapper over
 * solar-utils, and the alternative — stubbing every solar time — would let the arithmetic under
 * test be verified against numbers this test invented.
 */
@ExtendWith(MockitoExtension.class)
class TodaysLightServiceTest {

    /** Alnwick, Northumberland — the handoff's own worked example. */
    private static final double LAT = 55.4130;
    private static final double LON = -1.7060;
    private static final String POSTCODE = "NE66 1NG";

    private static final LocalDate MIDSUMMER = LocalDate.of(2026, 6, 21);
    private static final LocalDate MIDWINTER = LocalDate.of(2026, 12, 21);

    private final SolarService solarService = new SolarService();

    @Mock
    private UserSettingsService settingsService;

    @Mock
    private RegionService regionService;

    @Mock
    private Authentication auth;

    /** A service whose "now" is fixed, so no test's expectations depend on the day it runs. */
    private TodaysLightService serviceAt(String instant) {
        return new TodaysLightService(solarService, settingsService, regionService,
                Clock.fixed(Instant.parse(instant), ZoneOffset.UTC));
    }

    private static UserSettingsService.HomeLocation home(Double lat, Double lon, String postcode) {
        return new UserSettingsService.HomeLocation(7L, lat, lon, 30, postcode, null);
    }

    /** The UK civil clock string for a UTC instant — the same conversion the service renders. */
    private static String clockAt(LocalDateTime utc) {
        return utc.atOffset(ZoneOffset.UTC).atZoneSameInstant(java.time.ZoneId.of("Europe/London"))
                .toLocalDateTime().format(java.time.format.DateTimeFormatter.ofPattern("HH:mm"));
    }

    @Nested
    @DisplayName("Resolving the caller's home")
    class Resolution {

        @Test
        @DisplayName("No saved postcode is the empty state, not an error")
        void noHomeReturnsNull() {
            when(settingsService.getHomeLocation(auth)).thenReturn(home(null, null, null));

            assertThat(serviceAt("2026-06-21T09:00:00Z").getTodaysLight(auth)).isNull();
        }

        @Test
        @DisplayName("A postcode with no coordinates is also the empty state")
        void postcodeWithoutCoordinatesReturnsNull() {
            when(settingsService.getHomeLocation(auth)).thenReturn(home(null, null, POSTCODE));

            assertThat(serviceAt("2026-06-21T09:00:00Z").getTodaysLight(auth)).isNull();
        }

        @Test
        @DisplayName("The row is labelled with the stored postcode, never unlabelled")
        void labelNamesTheStoredPostcode() {
            when(settingsService.getHomeLocation(auth)).thenReturn(home(LAT, LON, POSTCODE));

            TodaysLightResponse light = serviceAt("2026-06-21T09:00:00Z").getTodaysLight(auth);

            assertThat(light.label()).isEqualTo("Home · NE66 1NG");
            assertThat(light.shortLabel()).isEqualTo("NE66 1NG");
        }

        @Test
        @DisplayName("\"Today\" is the UK civil date, so the late-BST hour draws tomorrow's light")
        void todayIsTheUkCivilDate() {
            when(settingsService.getHomeLocation(auth)).thenReturn(home(LAT, LON, POSTCODE));

            // 23:30 UTC on 20 June is 00:30 BST on the 21st. A UTC "today" would draw the 20th.
            TodaysLightResponse served = serviceAt("2026-06-20T23:30:00Z").getTodaysLight(auth);

            assertThat(served).isEqualTo(
                    serviceAt("2026-06-21T09:00:00Z").buildFor(LAT, LON, POSTCODE, MIDSUMMER));
        }
    }

    @Nested
    @DisplayName("The times")
    class TimeRow {

        @Test
        @DisplayName("Clock times are UK civil, not the UTC SolarService returns")
        void timesAreOnTheUkCivilClock() {
            TodaysLightResponse light = serviceAt("2026-06-21T09:00:00Z")
                    .buildFor(LAT, LON, POSTCODE, MIDSUMMER);

            LocalDateTime sunriseUtc = solarService.sunriseUtc(LAT, LON, MIDSUMMER);
            // BST is UTC+1, so the rendered hour must be one ahead of the UTC one. Asserting the
            // difference rather than a literal keeps this a timezone test, not an ephemeris test.
            assertThat(light.sunrise())
                    .isEqualTo(String.format("%02d:%02d",
                            sunriseUtc.plusHours(1).getHour(), sunriseUtc.getMinute()));
        }

        @Test
        @DisplayName("In GMT the civil clock and the UTC one agree")
        void winterTimesMatchUtc() {
            TodaysLightResponse light = serviceAt("2026-12-21T09:00:00Z")
                    .buildFor(LAT, LON, POSTCODE, MIDWINTER);

            LocalDateTime sunsetUtc = solarService.sunsetUtc(LAT, LON, MIDWINTER);
            assertThat(light.sunset())
                    .isEqualTo(String.format("%02d:%02d", sunsetUtc.getHour(), sunsetUtc.getMinute()));
        }

        @Test
        @DisplayName("The four labelled times run in order across the day")
        void theFourTimesAreInOrder() {
            TodaysLightResponse light = serviceAt("2026-06-21T09:00:00Z")
                    .buildFor(LAT, LON, POSTCODE, MIDSUMMER);

            assertThat(List.of(light.civilDawn(), light.sunrise(), light.sunset(), light.civilDusk()))
                    .isSorted()
                    .allMatch(t -> t.matches("\\d{2}:\\d{2}"));
        }
    }

    @Nested
    @DisplayName("The far north, where the day does not fit inside the date")
    class FarNorth {

        /**
         * Lerwick, Shetland (ZE1) — the northernmost town in the UK, and far enough north that
         * midsummer civil dusk falls on the following morning. Orkney was tried first and is not
         * far enough: its dusk lands at 23:5x, in-day, and every assertion below passes without
         * the fix. The latitude is the fixture here.
         */
        private static final double LERWICK_LAT = 60.15;
        private static final double LERWICK_LON = -1.15;

        /** Unst, Shetland — far enough north that midsummer never reaches civil darkness. */
        private static final double UNST_LAT = 60.80;
        private static final double UNST_LON = -0.85;

        @Test
        @DisplayName("Midsummer dusk past midnight is still the small hour it really is")
        void duskAfterMidnightKeepsItsClockTime() {
            // A dusk at 00:1x is a true statement and the header says so.
            TodaysLightResponse light = serviceAt("2026-06-21T09:00:00Z")
                    .buildFor(LERWICK_LAT, LERWICK_LON, POSTCODE, MIDSUMMER);

            assertThat(light.civilDusk()).startsWith("00:");
        }

        @Test
        @DisplayName("A twilight that never happens is not reported as a time")
        void allNightTwilightFallsBackRatherThanPrintingASentinel() {
            // At 60.8°N the sun never reaches −6° at the solstice. solar-utils does not answer null
            // for that — it answers 00:00, the requested date's own midnight, for BOTH civil
            // boundaries. Believed, the row prints "01:00 blue · 03:29 golden · 22:40 golden ·
            // 23:10 blue": a blue hour claimed two and a half hours before sunrise, on a day that
            // has no blue hour at all.
            //
            // ⚠️ Asserted as VALUES against the offsets the fallback uses, derived from the same
            // SolarService this reads. The first version of this test asserted only that the two
            // civil times differed and that the four ran in order — and the defective output above
            // satisfies both, because only the dusk half was being rejected. It was green with the
            // bug present, which is how an adversarial review found the bug and not this suite.
            TodaysLightResponse light = serviceAt("2026-06-21T09:00:00Z")
                    .buildFor(UNST_LAT, UNST_LON, POSTCODE, MIDSUMMER);

            assertThat(light.civilDawn()).isEqualTo(
                    clockAt(solarService.sunriseUtc(UNST_LAT, UNST_LON, MIDSUMMER).minusMinutes(30)));
            assertThat(light.civilDusk()).isEqualTo(
                    clockAt(solarService.sunsetUtc(UNST_LAT, UNST_LON, MIDSUMMER).plusMinutes(30)));
            assertThat(List.of(light.civilDawn(), light.sunrise(), light.sunset(), light.civilDusk()))
                    .isSorted();
        }

    }

    @Test
    @DisplayName("A day with no sunrise has nothing to state")
    void polarDayReturnsNull() {
        SolarService polar = mock(SolarService.class);
        when(polar.sunriseUtc(eq(LAT), eq(LON), eq(MIDSUMMER))).thenReturn(null);

        TodaysLightService service = new TodaysLightService(polar, settingsService, mock(RegionService.class),
                Clock.fixed(Instant.parse("2026-06-21T09:00:00Z"), ZoneOffset.UTC));

        assertThat(service.buildFor(LAT, LON, POSTCODE, MIDSUMMER)).isNull();
    }

    @Nested
    @DisplayName("The light for the forecast days")
    class ForecastDays {

        @Test
        @DisplayName("Runs from four days back to five ahead of the UK date, not the UTC one")
        void datesAroundTheUkDateAtABstMidnight() {
            when(settingsService.getHomeLocation(auth)).thenReturn(home(LAT, LON, POSTCODE));

            // 23:30 UTC on 20 June is 00:30 BST on the 21st.
            TodaysLightResponse light = serviceAt("2027-06-20T23:30:00Z").getTodaysLight(auth);

            assertThat(light.days()).extracting(TodaysLightResponse.Day::date).containsExactly(
                    LocalDate.of(2027, 6, 17), LocalDate.of(2027, 6, 18), LocalDate.of(2027, 6, 19),
                    LocalDate.of(2027, 6, 20), LocalDate.of(2027, 6, 21), LocalDate.of(2027, 6, 22),
                    LocalDate.of(2027, 6, 23), LocalDate.of(2027, 6, 24), LocalDate.of(2027, 6, 25),
                    LocalDate.of(2027, 6, 26));
        }

        @Test
        @DisplayName("Each date carries its own UK offset across the March clock change")
        void timesAcrossTheSpringClockChange() {
            TodaysLightResponse light = serviceAt("2027-03-27T09:00:00Z")
                    .buildFor(LAT, LON, POSTCODE, LocalDate.of(2027, 3, 27));

            // The clocks go forward on 28 March 2027.
            assertThat(light.days()).contains(
                    new TodaysLightResponse.Day(LocalDate.of(2027, 3, 27), "05:52", "18:32"),
                    new TodaysLightResponse.Day(LocalDate.of(2027, 3, 28), "06:49", "19:34"));
        }

        @Test
        @DisplayName("Each date carries its own UK offset across the October clock change")
        void timesAcrossTheAutumnClockChange() {
            TodaysLightResponse light = serviceAt("2027-10-30T09:00:00Z")
                    .buildFor(LAT, LON, POSTCODE, LocalDate.of(2027, 10, 30));

            // The clocks go back on 31 October 2027.
            assertThat(light.days()).contains(
                    new TodaysLightResponse.Day(LocalDate.of(2027, 10, 30), "08:06", "17:34"),
                    new TodaysLightResponse.Day(LocalDate.of(2027, 10, 31), "07:08", "16:32"));
        }

        @Test
        @DisplayName("Today's entry is the pair the top level states")
        void todaysEntryEqualsTheTopLevelPair() {
            when(settingsService.getHomeLocation(auth)).thenReturn(home(LAT, LON, POSTCODE));

            TodaysLightResponse light = serviceAt("2027-06-21T09:00:00Z").getTodaysLight(auth);

            assertThat(light.days()).filteredOn(d -> d.date().equals(LocalDate.of(2027, 6, 21)))
                    .containsExactly(new TodaysLightResponse.Day(
                            LocalDate.of(2027, 6, 21), light.sunrise(), light.sunset()));
        }

        @Test
        @DisplayName("An away origin's days are for the base's coordinates, not home's")
        void originDaysUseTheBase() {
            // Lerwick, far enough from Alnwick that every time differs by many minutes.
            when(regionService.findById(3L)).thenReturn(region(true, "Lerwick", 60.15, -1.15));
            LocalDate tomorrow = LocalDate.of(2027, 6, 22);

            TodaysLightResponse light = serviceAt("2027-06-21T09:00:00Z").getTodaysLight(auth, 3L);

            TodaysLightResponse.Day served = light.days().stream()
                    .filter(d -> d.date().equals(tomorrow)).findFirst().orElseThrow();
            assertThat(served.sunrise()).isEqualTo(clockAt(solarService.sunriseUtc(60.15, -1.15, tomorrow)))
                    .isNotEqualTo(clockAt(solarService.sunriseUtc(LAT, LON, tomorrow)));
            assertThat(served.sunset()).isEqualTo(clockAt(solarService.sunsetUtc(60.15, -1.15, tomorrow)));
            verifyNoInteractions(settingsService);
        }

        @Test
        @DisplayName("A date with no sunrise or no sunset is left out, whether null or the midnight sentinel")
        void datesWithoutBothEventsAreOmitted() {
            LocalDate today = LocalDate.of(2027, 6, 21);
            SolarService patchy = mock(SolarService.class);
            TodaysLightService service = new TodaysLightService(patchy, settingsService, regionService,
                    Clock.fixed(Instant.parse("2027-06-21T09:00:00Z"), ZoneOffset.UTC));
            // Strict stubs, one per call: a wrong coordinate or date fails the test instead of returning null.
            // Four dates each lack one event: a null sunrise or sunset, or the library's midnight sentinel.
            for (int offset = -4; offset <= 5; offset++) {
                LocalDate date = today.plusDays(offset);
                LocalDateTime sunrise = switch (offset) {
                    case -4 -> null;
                    case 2 -> date.atStartOfDay();
                    default -> date.atTime(4, 0);
                };
                LocalDateTime sunset = switch (offset) {
                    case -1 -> null;
                    case 5 -> date.atStartOfDay();
                    default -> date.atTime(20, 0);
                };
                when(patchy.sunriseUtc(LAT, LON, date)).thenReturn(sunrise);
                when(patchy.sunsetUtc(LAT, LON, date)).thenReturn(sunset);
            }

            TodaysLightResponse light = service.buildFor(LAT, LON, POSTCODE, today);

            assertThat(light.days()).extracting(TodaysLightResponse.Day::date).containsExactly(
                    today.minusDays(3), today.minusDays(2), today, today.plusDays(1), today.plusDays(3),
                    today.plusDays(4));
        }
    }

    private static RegionEntity region(boolean enabled, String baseName, Double lat, Double lon) {
        RegionEntity r = new RegionEntity();
        r.setName("Lake District");
        r.setEnabled(enabled);
        r.setBaseName(baseName);
        r.setBaseLat(lat);
        r.setBaseLon(lon);
        return r;
    }

    @Test
    @DisplayName("An away origin builds the base's times, labelled with the base, never consulting home")
    void awayOrigin_usesTheBaseAndItsName() {
        when(regionService.findById(3L)).thenReturn(region(true, "Keswick", 54.6013, -3.1347));

        TodaysLightResponse light = serviceAt("2026-06-21T09:00:00Z").getTodaysLight(auth, 3L);

        assertThat(light.label()).isEqualTo("Keswick");
        assertThat(light.shortLabel()).isEqualTo("Keswick");
        assertThat(light.sunrise()).isEqualTo(clockAt(solarService.sunriseUtc(54.6013, -3.1347, MIDSUMMER)));
        verifyNoInteractions(settingsService);
    }

    @Test
    @DisplayName("A disabled region is a 404, not home's times under another name")
    void disabledOrigin_isNotFound() {
        when(regionService.findById(3L)).thenReturn(region(false, "Keswick", 54.6, -3.1));

        assertThatThrownBy(() -> serviceAt("2026-06-21T09:00:00Z").getTodaysLight(auth, 3L))
                .isInstanceOf(NoSuchElementException.class);
    }

    @Test
    @DisplayName("A region with no base cannot be an origin")
    void originWithoutBase_isRejected() {
        when(regionService.findById(3L)).thenReturn(region(true, null, null, null));

        assertThatThrownBy(() -> serviceAt("2026-06-21T09:00:00Z").getTodaysLight(auth, 3L))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("An unknown region propagates the 404 from the region service")
    void unknownOrigin_isNotFound() {
        when(regionService.findById(9L)).thenThrow(new NoSuchElementException("No region with id 9"));

        assertThatThrownBy(() -> serviceAt("2026-06-21T09:00:00Z").getTodaysLight(auth, 9L))
                .isInstanceOf(NoSuchElementException.class);
    }
}
