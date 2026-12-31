package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.model.TonightWindow;
import com.gregochr.goldenhour.service.SolarService;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;

/**
 * The aurora pipeline's one statement of when a night is dark: nautical dusk to the following
 * nautical dawn (−12°, approximated by {@link SolarService} as civil twilight plus or minus 35
 * minutes) at a Durham reference point.
 *
 * <p><b>A night is not a day.</b> The night named {@code D} runs from dusk on {@code D} to dawn on
 * {@code D+1}, so between midnight and dawn the night in progress is the one named yesterday. That is
 * decided by comparing the instant with that morning's dawn, never by a calendar date alone. At dawn
 * itself the night is over and the next one is named.
 *
 * <p>{@link AuroraPollingJob}, {@link AuroraForecastRunService}, the aurora batch and its result
 * handler all take their windows from here. It depends on solar code only, so it makes no bean cycle.
 */
@Component
public class AuroraNightWindows {

    /** Durham, UK — the representative UK reference latitude for twilight. */
    static final double LATITUDE = 54.776;

    /** Durham longitude. */
    static final double LONGITUDE = -1.575;

    private static final ZoneId UTC = ZoneId.of("UTC");

    private final SolarService solarService;

    /**
     * Constructs the night windows.
     *
     * @param solarService supplies nautical dusk and dawn
     */
    public AuroraNightWindows(SolarService solarService) {
        this.solarService = solarService;
    }

    /**
     * The date naming the night {@code instant} is inside, or the next one if it is daylight.
     *
     * @param instant the moment asked about
     * @return the date whose dusk opens that night
     */
    public LocalDate currentOrNextDate(Instant instant) {
        LocalDateTime utc = LocalDateTime.ofInstant(instant, ZoneOffset.UTC);
        LocalDate today = utc.toLocalDate();
        return utc.isBefore(nauticalDawn(today)) ? today.minusDays(1) : today;
    }

    /**
     * The dark window {@code instant} is inside, or the next one if it is daylight.
     *
     * @param instant the moment asked about
     * @return that night's dusk and dawn, in UTC
     */
    public TonightWindow currentOrNext(Instant instant) {
        return forDate(currentOrNextDate(instant));
    }

    /**
     * The hours left to judge of the current or next night: from the later of {@code now} and dusk, to dawn.
     *
     * @param now the moment of the triage
     * @return that period
     */
    public TriagePeriod restOfNight(Instant now) {
        return TriagePeriod.restOfNight(now, currentOrNext(now));
    }

    /**
     * The dark window of the night named {@code date}: dusk on {@code date} to dawn the next morning.
     *
     * @param date the date whose evening opens the night
     * @return that night's dusk and dawn, in UTC
     */
    public TonightWindow forDate(LocalDate date) {
        ZonedDateTime dusk = solarService.nauticalDuskUtc(LATITUDE, LONGITUDE, date).atZone(UTC);
        ZonedDateTime dawn = nauticalDawn(date.plusDays(1)).atZone(UTC);
        return new TonightWindow(dusk, dawn);
    }

    /**
     * Nautical dawn on the morning of {@code date}, which ends the night named the day before.
     *
     * @param date the morning whose dawn to compute
     * @return that dawn, in UTC
     */
    public LocalDateTime nauticalDawn(LocalDate date) {
        return solarService.nauticalDawnUtc(LATITUDE, LONGITUDE, date);
    }
}
