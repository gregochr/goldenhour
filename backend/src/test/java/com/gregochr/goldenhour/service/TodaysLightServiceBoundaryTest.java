package com.gregochr.goldenhour.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.gregochr.goldenhour.model.TodaysLightResponse;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.security.core.Authentication;

/**
 * The boundary gates of {@link TodaysLightService}: a solar boundary that is missing, a midnight sentinel or on the
 * wrong side of its own event is replaced by an offset-derived stand-in, and a home without usable coordinates or a
 * day without a sunrise gives no light.
 */
class TodaysLightServiceBoundaryTest {

    private static final double LAT = 55.0;
    private static final double LON = -1.5;
    private static final String POSTCODE = "NE66 1NG";
    /** January: Europe/London is UTC, so UTC and local clocks agree. */
    private static final LocalDate DAY = LocalDate.of(2026, 1, 10);

    private SolarService solar;
    private UserSettingsService settings;
    private TodaysLightService service;

    @BeforeEach
    void setUp() {
        solar = mock(SolarService.class);
        settings = mock(UserSettingsService.class);
        service = new TodaysLightService(solar, settings, mock(RegionService.class),
                Clock.fixed(Instant.parse("2026-01-10T09:00:00Z"), ZoneOffset.UTC));
    }

    private static LocalDateTime at(int hour, int minute) {
        return DAY.atTime(hour, minute);
    }

    /** Stubs a day with plain sunrise 08:00 / sunset 16:00 and the two civil boundaries as given. */
    private void stubDay(LocalDateTime civilDawn, LocalDateTime civilDusk) {
        when(solar.sunriseUtc(LAT, LON, DAY)).thenReturn(at(8, 0));
        when(solar.sunsetUtc(LAT, LON, DAY)).thenReturn(at(16, 0));
        when(solar.civilDawnUtc(LAT, LON, DAY)).thenReturn(civilDawn);
        when(solar.civilDuskUtc(LAT, LON, DAY)).thenReturn(civilDusk);
    }

    @Test
    @DisplayName("every boundary on the right side of its event is used as given")
    void buildFor_validBoundaries_usedAsGiven() {
        stubDay(at(7, 0), at(17, 0));

        TodaysLightResponse light = service.buildFor(LAT, LON, POSTCODE, DAY);

        assertThat(light.civilDawn()).isEqualTo("07:00");
        assertThat(light.sunrise()).isEqualTo("08:00");
        assertThat(light.sunset()).isEqualTo("16:00");
        assertThat(light.civilDusk()).isEqualTo("17:00");
    }

    @Test
    @DisplayName("civil dawn after sunrise, or civil dusk before sunset, is replaced by half an hour either side")
    void buildFor_civilBoundaryOnWrongSide_fallsBack() {
        stubDay(at(8, 30), at(15, 0));

        TodaysLightResponse light = service.buildFor(LAT, LON, POSTCODE, DAY);

        assertThat(light.civilDawn()).isEqualTo("07:30");
        assertThat(light.civilDusk()).isEqualTo("16:30");
    }

    @Test
    @DisplayName("a missing or midnight-sentinel civil boundary is replaced by half an hour either side")
    void buildFor_civilBoundaryMissingOrSentinel_fallsBack() {
        stubDay(null, DAY.atStartOfDay());

        TodaysLightResponse light = service.buildFor(LAT, LON, POSTCODE, DAY);

        assertThat(light.civilDawn()).isEqualTo("07:30");
        assertThat(light.civilDusk()).isEqualTo("16:30");
    }

    @Test
    @DisplayName("a day with no sunrise or no sunset has no light to draw")
    void buildFor_noSunriseOrSunset_null() {
        when(solar.sunriseUtc(LAT, LON, DAY)).thenReturn(null);
        when(solar.sunsetUtc(LAT, LON, DAY)).thenReturn(at(16, 0));
        assertThat(service.buildFor(LAT, LON, POSTCODE, DAY)).isNull();

        when(solar.sunriseUtc(LAT, LON, DAY)).thenReturn(at(8, 0));
        when(solar.sunsetUtc(LAT, LON, DAY)).thenReturn(null);
        assertThat(service.buildFor(LAT, LON, POSTCODE, DAY)).isNull();
    }

    @Test
    @DisplayName("a home with a latitude but no longitude, or no postcode, has no light and builds nothing")
    void getTodaysLight_incompleteHome_null() {
        Authentication auth = mock(Authentication.class);
        when(settings.getHomeLocation(auth)).thenReturn(
                new UserSettingsService.HomeLocation(7L, LAT, null, 30, POSTCODE, null));
        assertThat(service.getTodaysLight(auth)).isNull();

        when(settings.getHomeLocation(auth)).thenReturn(
                new UserSettingsService.HomeLocation(7L, LAT, LON, 30, null, null));
        assertThat(service.getTodaysLight(auth)).isNull();
        verifyNoInteractions(solar);
    }
}
