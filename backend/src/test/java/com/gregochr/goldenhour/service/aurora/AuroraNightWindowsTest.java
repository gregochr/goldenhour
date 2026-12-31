package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.model.TonightWindow;
import com.gregochr.goldenhour.service.SolarService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZonedDateTime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

/**
 * Which night {@link AuroraNightWindows} names either side of dawn.
 */
@ExtendWith(MockitoExtension.class)
class AuroraNightWindowsTest {

    private static final LocalDate JAN_14 = LocalDate.of(2027, 1, 14);
    private static final LocalDate JAN_15 = LocalDate.of(2027, 1, 15);

    @Mock
    private SolarService solarService;

    private AuroraNightWindows windows;

    @BeforeEach
    void setUp() {
        windows = new AuroraNightWindows(solarService);
        when(solarService.nauticalDawnUtc(AuroraNightWindows.LATITUDE, AuroraNightWindows.LONGITUDE, JAN_15))
                .thenReturn(LocalDateTime.parse("2027-01-15T07:00"));
    }

    @Test
    @DisplayName("a second before dawn the night that began yesterday is still the current one")
    void currentOrNext_beforeDawn_isYesterdaysNight() {
        when(solarService.nauticalDuskUtc(AuroraNightWindows.LATITUDE, AuroraNightWindows.LONGITUDE, JAN_14))
                .thenReturn(LocalDateTime.parse("2027-01-14T17:30"));

        TonightWindow night = windows.currentOrNext(Instant.parse("2027-01-15T06:59:59Z"));

        assertThat(night).isEqualTo(new TonightWindow(ZonedDateTime.parse("2027-01-14T17:30:00Z[UTC]"),
                ZonedDateTime.parse("2027-01-15T07:00:00Z[UTC]")));
    }

    @Test
    @DisplayName("what is left of a night opens at dusk when it has not started, and ends at dawn")
    void restOfNight_beforeDusk_runsFromDuskToDawn() {
        LocalDate jan16 = LocalDate.of(2027, 1, 16);
        when(solarService.nauticalDuskUtc(AuroraNightWindows.LATITUDE, AuroraNightWindows.LONGITUDE, JAN_15))
                .thenReturn(LocalDateTime.parse("2027-01-15T17:30"));
        when(solarService.nauticalDawnUtc(AuroraNightWindows.LATITUDE, AuroraNightWindows.LONGITUDE, jan16))
                .thenReturn(LocalDateTime.parse("2027-01-16T07:00"));

        assertThat(windows.restOfNight(Instant.parse("2027-01-15T12:00:00Z"))).isEqualTo(TriagePeriod.fromDusk(
                Instant.parse("2027-01-15T17:30:00Z"), Instant.parse("2027-01-16T07:00:00Z")));
    }

    @Test
    @DisplayName("at dawn itself the next night is named")
    void currentOrNextDate_atDawn_isToday() {
        assertThat(windows.currentOrNextDate(Instant.parse("2027-01-15T07:00:00Z"))).isEqualTo(JAN_15);
    }
}
