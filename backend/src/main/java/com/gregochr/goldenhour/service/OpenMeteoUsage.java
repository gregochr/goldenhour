package com.gregochr.goldenhour.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

/**
 * Counts the weighted Open-Meteo forecast-family calls made on each UTC day, by {@link OpenMeteoSource}.
 *
 * <p>Open-Meteo's free tier allows {@code OpenMeteoClient.OPEN_METEO_DAILY_LIMIT} weighted calls a day and
 * resets at 00:00 <b>UTC</b>. The day here is therefore computed explicitly in UTC and deliberately not
 * through {@code ForecastHorizon}: in British Summer Time the UK civil date runs an hour ahead of the UTC
 * date, so a UK-dated counter would roll over an hour before Open-Meteo does.
 *
 * <p>One call is weighted like Open-Meteo weights it: {@code coords x max(1, variables / 10 x
 * max(1, days / 14))}. The archive API has its own allowance and is not counted.
 *
 * <p>This class is the in-memory buffer only and never touches the database, so counting can never fail a
 * forecast. {@link OpenMeteoUsageStore} writes it out: it {@linkplain #drain() takes} what is buffered,
 * writes it, then {@linkplain #committed confirms} or {@linkplain #restore gives it back}. Today's total is
 * what is stored plus what is not yet confirmed. The lock is held only for map operations, never a write.
 */
@Component
public class OpenMeteoUsage {

    /** Open-Meteo's weighting: variables per call, and days per call, beyond which a call counts for more. */
    private static final double VARIABLES_PER_CALL = 10.0;
    private static final double DAYS_PER_CALL = 14.0;

    /** Below this a buffered remainder is rounding noise and is dropped. */
    private static final double NEGLIGIBLE = 1e-6;

    private static final Logger LOG = LoggerFactory.getLogger(OpenMeteoUsage.class);

    private final Clock clock;

    /** Recorded and not yet taken by a write. */
    private final Map<Key, Double> pending = new HashMap<>();
    /** Taken by a write that has not finished. */
    private final Map<Key, Double> inFlight = new HashMap<>();
    /** What the database holds per day, as last read at startup and added to by each write. */
    private final Map<LocalDate, Double> stored = new HashMap<>();
    /** The first daily-limit refusal of a day, not yet confirmed as stored. */
    private final Map<LocalDate, Instant> refusals = new HashMap<>();

    /**
     * Constructs the counter.
     *
     * @param clock the time source; its instant is read in UTC
     */
    public OpenMeteoUsage(Clock clock) {
        this.clock = clock;
    }

    /**
     * A buffer entry's key: the UTC day the call was made and who made it.
     *
     * @param date   UTC day
     * @param source the source's {@link OpenMeteoSource#key()}
     */
    record Key(LocalDate date, String source) {
    }

    /**
     * One amount to add to a stored row, to one decimal place.
     *
     * @param key    the row
     * @param amount the weighted calls to add
     */
    record Row(Key key, BigDecimal amount) {
    }

    /**
     * What one write takes: the amounts and the first refusal of each day.
     *
     * @param rows     amounts to add
     * @param refusals first daily-limit refusal per UTC day
     */
    record Batch(List<Row> rows, Map<LocalDate, Instant> refusals) {

        boolean isEmpty() {
            return rows.isEmpty() && refusals.isEmpty();
        }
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
     * Records one HTTP request that was actually sent, against today's UTC date and the source bound on
     * this thread.
     *
     * @param coords    coordinates in the request
     * @param variables hourly variables per coordinate (0 for the elevation API)
     * @param days      forecast days plus past days (the default 7 when {@code forecast_days} is not sent)
     */
    public void record(int coords, int variables, int days) {
        double amount = coords * weight(variables, days);
        String source = OpenMeteoSource.current().key();
        synchronized (this) {
            pending.merge(new Key(today(), source), amount, Double::sum);
        }
    }

    /**
     * Records that Open-Meteo refused a request for the daily limit, when {@code failure} says so. Any
     * other failure is ignored. Only the first refusal of a UTC day is kept.
     *
     * @param failure the failed call
     */
    public void noteRefusal(Throwable failure) {
        if (OpenMeteoFailures.isDailyLimitRefusal(failure)) {
            recordDailyLimit();
        }
    }

    /** Records a daily-limit refusal now; only the first of a UTC day is kept. */
    void recordDailyLimit() {
        Instant now = clock.instant();
        synchronized (this) {
            refusals.putIfAbsent(LocalDate.ofInstant(now, ZoneOffset.UTC), now);
        }
    }

    /**
     * The weighted calls made so far on the current UTC day, stored or not.
     *
     * @return the day's total, zero when no call has been made since 00:00 UTC
     */
    public double used() {
        LocalDate today = today();
        synchronized (this) {
            return stored.getOrDefault(today, 0.0) + sum(pending, today) + sum(inFlight, today);
        }
    }

    /**
     * Logs the day's weighted total at INFO, for the end of each Open-Meteo-using job or cycle phase. It
     * reads memory only: it never writes, because a caller may be inside its own database transaction.
     */
    public void logToday() {
        LOG.info("Open-Meteo today (UTC): ~{} of {} weighted calls",
                Math.round(used()), OpenMeteoClient.OPEN_METEO_DAILY_LIMIT);
    }

    /** Sets what the database already holds for a day, read once at startup so a restart carries on. */
    synchronized void loadStored(LocalDate date, double total) {
        stored.put(date, total);
    }

    /**
     * Takes what is buffered for a write. Amounts are rounded to the stored one decimal place and the
     * remainder stays buffered, so nothing is lost to rounding.
     */
    synchronized Batch drain() {
        List<Row> rows = new ArrayList<>();
        Iterator<Map.Entry<Key, Double>> entries = pending.entrySet().iterator();
        while (entries.hasNext()) {
            Map.Entry<Key, Double> entry = entries.next();
            BigDecimal amount = BigDecimal.valueOf(entry.getValue()).setScale(1, RoundingMode.HALF_UP);
            if (amount.signum() == 0) {
                continue;
            }
            double remainder = entry.getValue() - amount.doubleValue();
            rows.add(new Row(entry.getKey(), amount));
            inFlight.merge(entry.getKey(), amount.doubleValue(), Double::sum);
            if (Math.abs(remainder) < NEGLIGIBLE) {
                entries.remove();
            } else {
                entry.setValue(remainder);
            }
        }
        return new Batch(rows, new HashMap<>(refusals));
    }

    /** The batch is in the database. */
    synchronized void committed(Batch batch) {
        for (Row row : batch.rows()) {
            stored.merge(row.key().date(), row.amount().doubleValue(), Double::sum);
        }
        inFlight.clear();
        batch.refusals().forEach(refusals::remove);
        LocalDate yesterday = today().minusDays(1);
        stored.keySet().removeIf(date -> date.isBefore(yesterday));
    }

    /** The write failed: give the batch back, on top of whatever was recorded meanwhile. */
    synchronized void restore(Batch batch) {
        for (Row row : batch.rows()) {
            pending.merge(row.key(), row.amount().doubleValue(), Double::sum);
        }
        inFlight.clear();
    }

    /** Everything not yet confirmed as stored, per day and source. */
    synchronized Map<Key, Double> unflushed() {
        Map<Key, Double> all = new HashMap<>(pending);
        inFlight.forEach((key, amount) -> all.merge(key, amount, Double::sum));
        return all;
    }

    /** Daily-limit refusals not yet confirmed as stored. */
    synchronized Map<LocalDate, Instant> unflushedRefusals() {
        return new HashMap<>(refusals);
    }

    private static double sum(Map<Key, Double> amounts, LocalDate date) {
        return amounts.entrySet().stream()
                .filter(e -> e.getKey().date().equals(date))
                .mapToDouble(Map.Entry::getValue)
                .sum();
    }

    private LocalDate today() {
        return LocalDate.now(clock.withZone(ZoneOffset.UTC));
    }
}
