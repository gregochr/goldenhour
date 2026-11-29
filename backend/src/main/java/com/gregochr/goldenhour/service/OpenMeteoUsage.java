package com.gregochr.goldenhour.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneOffset;

/**
 * Counts the weighted Open-Meteo forecast-family calls made on the current UTC day.
 *
 * <p>Open-Meteo's free tier allows {@code OpenMeteoClient.OPEN_METEO_DAILY_LIMIT} weighted calls a day and
 * resets at 00:00 <b>UTC</b>. The day here is therefore computed explicitly in UTC and deliberately not
 * through {@code ForecastHorizon}: in British Summer Time the UK civil date runs an hour ahead of the UTC
 * date, so a UK-dated counter would roll over an hour before Open-Meteo does.
 *
 * <p>One call is weighted like Open-Meteo weights it: {@code coords x max(1, variables / 10 x
 * max(1, days / 14))}. The archive API has its own allowance and is not counted. The counter is in memory
 * only; a restart starts the day at zero, so the figure is a floor, not an audit.
 */
@Component
public class OpenMeteoUsage {

    /** Open-Meteo's weighting: variables per call, and days per call, beyond which a call counts for more. */
    private static final double VARIABLES_PER_CALL = 10.0;
    private static final double DAYS_PER_CALL = 14.0;

    private static final Logger LOG = LoggerFactory.getLogger(OpenMeteoUsage.class);

    private final Clock clock;
    private LocalDate day;
    private double used;

    /**
     * Constructs the counter.
     *
     * @param clock the time source; its instant is read in UTC
     */
    public OpenMeteoUsage(Clock clock) {
        this.clock = clock;
    }

    /**
     * The weight of one coordinate: {@code max(1, variables / 10 x max(1, days / 14))}.
     *
     * @param variables hourly variables requested (0 for the elevation API)
     * @param days      forecast days plus past days requested
     * @return the weight, at least 1
     */
    public static double weight(int variables, int days) {
        return Math.max(1.0, variables / VARIABLES_PER_CALL * Math.max(1.0, days / DAYS_PER_CALL));
    }

    /**
     * Records one HTTP request that was actually sent.
     *
     * @param coords    coordinates in the request
     * @param variables hourly variables per coordinate (0 for the elevation API)
     * @param days      forecast days plus past days (the default 7 when {@code forecast_days} is not sent)
     */
    public synchronized void record(int coords, int variables, int days) {
        rollOver();
        used += coords * weight(variables, days);
    }

    /**
     * The weighted calls made so far on the current UTC day.
     *
     * @return the day's total, zero when no call has been made since 00:00 UTC
     */
    public synchronized double used() {
        rollOver();
        return used;
    }

    /**
     * Logs the day's weighted total at INFO, for the end of each Open-Meteo-using job or cycle phase.
     */
    public void logToday() {
        LOG.info("Open-Meteo today (UTC): ~{} of {} weighted calls",
                Math.round(used()), OpenMeteoClient.OPEN_METEO_DAILY_LIMIT);
    }

    private void rollOver() {
        LocalDate today = LocalDate.now(clock.withZone(ZoneOffset.UTC));
        if (!today.equals(day)) {
            day = today;
            used = 0.0;
        }
    }
}
