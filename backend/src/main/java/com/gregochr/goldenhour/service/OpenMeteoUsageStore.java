package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.OpenMeteoDailyLimitEntity;
import com.gregochr.goldenhour.entity.OpenMeteoUsageEntity;
import com.gregochr.goldenhour.repository.OpenMeteoDailyLimitRepository;
import com.gregochr.goldenhour.repository.OpenMeteoUsageRepository;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Keeps {@link OpenMeteoUsage} in the database (open-meteo-savings-plan U1): a private timer writes the
 * buffer once a minute when there is something to write, and once more at shutdown (best effort). It is a
 * timer here rather than a scheduler job, which would log 1,440 fires a day.
 *
 * <p>A write is one transaction, so it is all stored or all given back to the buffer. Nothing here throws to
 * a caller of the counter: a storage failure is logged and retried on the next tick.
 *
 * <p>Writes and {@link #read reads} take this class's own lock, never the counter's, so a read sees each
 * amount exactly once.
 */
@Component
public class OpenMeteoUsageStore {

    private static final Logger LOG = LoggerFactory.getLogger(OpenMeteoUsageStore.class);

    private static final long FLUSH_SECONDS = 60;

    private final OpenMeteoUsage usage;
    private final OpenMeteoUsageRepository repository;
    private final OpenMeteoDailyLimitRepository limitRepository;
    private final TransactionTemplate transaction;
    private final Clock clock;

    private ScheduledExecutorService timer;

    /** Whether today's stored total has been read into the counter. Guarded by {@code this}. */
    private boolean loaded;

    /**
     * Creates the store.
     *
     * @param usage              the in-memory counter
     * @param repository         the per-day, per-source rows
     * @param limitRepository    the first daily-limit refusal of each day
     * @param transactionManager for the one-transaction write
     * @param clock              time source, read in UTC
     */
    public OpenMeteoUsageStore(OpenMeteoUsage usage, OpenMeteoUsageRepository repository,
            OpenMeteoDailyLimitRepository limitRepository, PlatformTransactionManager transactionManager,
            Clock clock) {
        this.usage = usage;
        this.repository = repository;
        this.limitRepository = limitRepository;
        this.transaction = new TransactionTemplate(transactionManager);
        this.clock = clock;
    }

    /**
     * Stored and unstored figures from one consistent moment.
     *
     * @param totals    weighted calls per day and source key
     * @param refusedAt first daily-limit refusal per day
     * @param firstDay  the earliest day ever counted, or null
     */
    public record Figures(Map<LocalDate, Map<String, Double>> totals, Map<LocalDate, Instant> refusedAt,
            LocalDate firstDay) {
    }

    /** Reads today's stored total and starts the once-a-minute write. */
    @PostConstruct
    void start() {
        loadToday();
        timer = Executors.newSingleThreadScheduledExecutor(task -> {
            Thread thread = new Thread(task, "open-meteo-usage-flush");
            thread.setDaemon(true);
            return thread;
        });
        timer.scheduleWithFixedDelay(this::flush, FLUSH_SECONDS, FLUSH_SECONDS, TimeUnit.SECONDS);
    }

    /** Stops the timer and writes what is left; the write waits for one already running. */
    @PreDestroy
    void stop() {
        if (timer != null) {
            timer.shutdown();
        }
        flush();
    }

    /**
     * Writes the buffer. Never throws. Nothing is written until today's stored total has been read, so a
     * restart can never count a write twice.
     */
    synchronized void flush() {
        try {
            if (!loadToday()) {
                return;
            }
            OpenMeteoUsage.Batch batch = usage.drain();
            if (batch.isEmpty()) {
                return;
            }
            boolean written = false;
            try {
                transaction.executeWithoutResult(status -> write(batch));
                written = true;
            } finally {
                if (written) {
                    usage.committed(batch);
                } else {
                    usage.restore(batch);
                }
            }
        } catch (RuntimeException e) {
            LOG.warn("Open-Meteo usage not stored, will retry: {}", e.getMessage());
        }
    }

    private synchronized boolean loadToday() {
        if (loaded) {
            return true;
        }
        try {
            LocalDate today = LocalDate.now(clock.withZone(ZoneOffset.UTC));
            double total = repository.findByUsageDateGreaterThanEqual(today).stream()
                    .filter(row -> row.getUsageDate().equals(today))
                    .mapToDouble(row -> row.getWeightedCalls().doubleValue())
                    .sum();
            usage.loadStored(today, total);
            loaded = true;
        } catch (RuntimeException e) {
            LOG.warn("Open-Meteo usage not read, will retry: {}", e.getMessage());
        }
        return loaded;
    }

    private void write(OpenMeteoUsage.Batch batch) {
        for (OpenMeteoUsage.Row row : batch.rows()) {
            LocalDate date = row.key().date();
            String source = row.key().source();
            BigDecimal amount = row.amount();
            if (repository.add(date, source, amount) == 0) {
                repository.save(new OpenMeteoUsageEntity(date, source, amount));
            }
        }
        batch.refusals().forEach((date, at) -> {
            if (!limitRepository.existsById(date)) {
                limitRepository.save(new OpenMeteoDailyLimitEntity(date,
                        LocalDateTime.ofInstant(at, ZoneOffset.UTC)));
            }
        });
    }

    /**
     * The figures from a day onwards, stored and not yet stored together.
     *
     * @param from the earliest UTC day wanted
     * @return the figures
     */
    public synchronized Figures read(LocalDate from) {
        Map<LocalDate, Map<String, Double>> totals = new HashMap<>();
        for (OpenMeteoUsageEntity row : repository.findByUsageDateGreaterThanEqual(from)) {
            totals.computeIfAbsent(row.getUsageDate(), d -> new HashMap<>())
                    .merge(row.getSource(), row.getWeightedCalls().doubleValue(), Double::sum);
        }
        LocalDate firstDay = repository.findFirstDate();
        for (Map.Entry<OpenMeteoUsage.Key, Double> entry : usage.unflushed().entrySet()) {
            LocalDate date = entry.getKey().date();
            if (firstDay == null || date.isBefore(firstDay)) {
                firstDay = date;
            }
            if (!date.isBefore(from)) {
                totals.computeIfAbsent(date, d -> new HashMap<>())
                        .merge(entry.getKey().source(), entry.getValue(), Double::sum);
            }
        }
        Map<LocalDate, Instant> refusedAt = new HashMap<>(usage.unflushedRefusals());
        for (OpenMeteoDailyLimitEntity row : limitRepository.findByUsageDateGreaterThanEqual(from)) {
            refusedAt.put(row.getUsageDate(), row.getFirstRefusedAt().toInstant(ZoneOffset.UTC));
        }
        return new Figures(totals, refusedAt, firstDay);
    }
}
