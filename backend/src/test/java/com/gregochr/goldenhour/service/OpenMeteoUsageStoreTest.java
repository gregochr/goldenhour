package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.OpenMeteoDailyLimitEntity;
import com.gregochr.goldenhour.entity.OpenMeteoUsageEntity;
import com.gregochr.goldenhour.repository.OpenMeteoDailyLimitRepository;
import com.gregochr.goldenhour.repository.OpenMeteoUsageRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.SimpleTransactionStatus;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** The buffer, its once-a-minute write and what a restart reads back. */
class OpenMeteoUsageStoreTest {

    private static final LocalDate DAY = LocalDate.of(2025, 12, 29);

    private final AtomicReference<Instant> now = new AtomicReference<>(Instant.parse("2025-12-29T12:00:00Z"));
    private final java.time.Clock clock = new java.time.Clock() {
        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public java.time.Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now.get();
        }
    };

    /** A table held in memory; {@code failWrites} makes the next writes throw. */
    private final List<OpenMeteoUsageEntity> rows = new ArrayList<>();
    private final List<OpenMeteoDailyLimitEntity> limits = new ArrayList<>();
    private boolean failWrites;
    private Runnable duringWrite = () -> { };

    private final OpenMeteoUsageRepository repository = mock(OpenMeteoUsageRepository.class);
    private final OpenMeteoDailyLimitRepository limitRepository = mock(OpenMeteoDailyLimitRepository.class);
    private final PlatformTransactionManager transactions = mock(PlatformTransactionManager.class);
    private OpenMeteoUsage usage;
    private OpenMeteoUsageStore store;

    @BeforeEach
    void setUp() {
        TransactionStatus status = new SimpleTransactionStatus();
        when(transactions.getTransaction(any())).thenReturn(status);
        when(repository.add(any(), any(), any())).thenAnswer(call -> {
            duringWrite.run();
            if (failWrites) {
                throw new IllegalStateException("database down");
            }
            LocalDate date = call.getArgument(0);
            String source = call.getArgument(1);
            BigDecimal amount = call.getArgument(2);
            for (int i = 0; i < rows.size(); i++) {
                OpenMeteoUsageEntity row = rows.get(i);
                if (row.getUsageDate().equals(date) && row.getSource().equals(source)) {
                    rows.set(i, new OpenMeteoUsageEntity(date, source, row.getWeightedCalls().add(amount)));
                    return 1;
                }
            }
            return 0;
        });
        when(repository.save(any(OpenMeteoUsageEntity.class))).thenAnswer(call -> {
            rows.add(call.getArgument(0));
            return call.getArgument(0);
        });
        when(repository.findByUsageDateGreaterThanEqual(any())).thenAnswer(call -> {
            LocalDate from = call.getArgument(0);
            return rows.stream().filter(r -> !r.getUsageDate().isBefore(from)).toList();
        });
        when(repository.findFirstDate()).thenAnswer(call ->
                rows.stream().map(OpenMeteoUsageEntity::getUsageDate).min(LocalDate::compareTo).orElse(null));
        when(limitRepository.existsById(any())).thenAnswer(call ->
                limits.stream().anyMatch(l -> l.getUsageDate().equals(call.getArgument(0))));
        when(limitRepository.save(any())).thenAnswer(call -> {
            limits.add(call.getArgument(0));
            return call.getArgument(0);
        });
        when(limitRepository.findByUsageDateGreaterThanEqual(any())).thenAnswer(call -> List.copyOf(limits));
        usage = new OpenMeteoUsage(clock);
        store = new OpenMeteoUsageStore(usage, repository, limitRepository, transactions, clock);
    }

    private double total(LocalDate date) {
        return rows.stream().filter(r -> r.getUsageDate().equals(date))
                .mapToDouble(r -> r.getWeightedCalls().doubleValue()).sum();
    }

    @Test
    @DisplayName("a flush writes each source once and today's total does not change")
    void flushStoresBySource() {
        OpenMeteoSource.ASTRO.run(() -> usage.record(2, 24, 7));
        usage.record(1, 1, 1);

        store.flush();
        store.flush();

        assertThat(rows).extracting(OpenMeteoUsageEntity::getSource,
                        r -> r.getWeightedCalls().toPlainString())
                .containsExactlyInAnyOrder(
                        org.assertj.core.api.Assertions.tuple("astro", "4.8"),
                        org.assertj.core.api.Assertions.tuple("other", "1.0"));
        assertThat(usage.used()).isCloseTo(5.8, within(1e-9));
    }

    @Test
    @DisplayName("a second flush adds to the stored row")
    void flushAdds() {
        usage.record(3, 1, 1);
        store.flush();
        usage.record(2, 1, 1);
        store.flush();

        assertThat(rows).hasSize(1);
        assertThat(total(DAY)).isEqualTo(5.0);
    }

    @Test
    @DisplayName("nothing buffered writes nothing")
    void nothingToWrite() {
        store.flush();

        verify(repository, never()).add(any(), any(), any());
        verify(limitRepository, never()).save(any());
    }

    @Test
    @DisplayName("a failed write is given back: nothing lost, nothing counted twice")
    void failedWriteMergesBack() {
        usage.record(3, 1, 1);
        failWrites = true;
        duringWrite = () -> usage.record(2, 1, 1);
        store.flush();

        assertThat(rows).isEmpty();
        assertThat(usage.used()).isEqualTo(5.0);

        failWrites = false;
        duringWrite = () -> { };
        store.flush();

        assertThat(total(DAY)).isEqualTo(5.0);
        assertThat(usage.used()).isEqualTo(5.0);
    }

    @Test
    @DisplayName("a call counted while a write is running is kept for the next one")
    void addDuringFlush() {
        usage.record(3, 1, 1);
        double[] seen = new double[1];
        duringWrite = () -> {
            usage.record(2, 1, 1);
            seen[0] = usage.used();
        };

        store.flush();

        assertThat(seen[0]).isEqualTo(5.0);
        assertThat(total(DAY)).isEqualTo(3.0);
        duringWrite = () -> { };
        store.flush();
        assertThat(total(DAY)).isEqualTo(5.0);
        assertThat(usage.used()).isEqualTo(5.0);
    }

    @Test
    @DisplayName("concurrent calls during flushes are all stored exactly once")
    void concurrentRecordAndFlush() throws Exception {
        Thread writer = new Thread(() -> {
            for (int i = 0; i < 2_000; i++) {
                usage.record(1, 1, 1);
            }
        });
        writer.start();
        while (writer.isAlive()) {
            store.flush();
        }
        writer.join();
        store.flush();

        assertThat(total(DAY)).isEqualTo(2_000.0);
        assertThat(usage.used()).isEqualTo(2_000.0);
    }

    @Test
    @DisplayName("each call is stored under the UTC day it was made, across midnight")
    void utcMidnight() {
        now.set(Instant.parse("2025-12-29T23:59:59Z"));
        usage.record(3, 1, 1);
        now.set(Instant.parse("2025-12-30T00:00:01Z"));
        usage.record(2, 1, 1);

        store.flush();

        assertThat(total(DAY)).isEqualTo(3.0);
        assertThat(total(DAY.plusDays(1))).isEqualTo(2.0);
        assertThat(usage.used()).isEqualTo(2.0);
    }

    @Test
    @DisplayName("a restart carries on from the stored total")
    void restartContinues() {
        rows.add(new OpenMeteoUsageEntity(DAY, "astro", new BigDecimal("640.0")));
        rows.add(new OpenMeteoUsageEntity(DAY.minusDays(1), "astro", new BigDecimal("999.0")));

        store.start();
        try {
            usage.record(2, 1, 1);
            assertThat(usage.used()).isEqualTo(642.0);
            store.flush();
            assertThat(usage.used()).isEqualTo(642.0);
        } finally {
            store.stop();
        }
    }

    @Test
    @DisplayName("until the stored total has been read nothing is written, so it is never counted twice")
    void unreadStoreIsNotWritten() {
        rows.add(new OpenMeteoUsageEntity(DAY, "other", new BigDecimal("10.0")));
        when(repository.findByUsageDateGreaterThanEqual(DAY))
                .thenThrow(new IllegalStateException("down"))
                .thenAnswer(call -> List.copyOf(rows));
        usage.record(1, 1, 1);

        store.flush();
        assertThat(total(DAY)).isEqualTo(10.0);
        store.flush();

        assertThat(total(DAY)).isEqualTo(11.0);
        assertThat(usage.used()).isEqualTo(11.0);
    }

    @Test
    @DisplayName("shutdown writes what is left")
    void stopFlushes() {
        store.start();
        usage.record(4, 1, 1);

        store.stop();

        assertThat(total(DAY)).isEqualTo(4.0);
    }

    @Test
    @DisplayName("rounding to one decimal keeps the remainder for later")
    void remainderIsKept() {
        usage.record(1, 1, 1);
        usage.record(1, 15, 14);
        usage.record(1, 15, 14);
        usage.record(1, 15, 14);

        store.flush();

        assertThat(total(DAY)).isEqualTo(5.5);
        assertThat(usage.used()).isCloseTo(5.5, within(1e-9));
    }

    @Test
    @DisplayName("only the first daily-limit refusal of a day is stored")
    void firstRefusalOnly() {
        usage.recordDailyLimit();
        store.flush();
        now.set(Instant.parse("2025-12-29T22:00:00Z"));
        usage.recordDailyLimit();
        store.flush();

        assertThat(limits).extracting(OpenMeteoDailyLimitEntity::getFirstRefusedAt)
                .containsExactly(LocalDateTime.parse("2025-12-29T12:00:00"));
    }

    @Test
    @DisplayName("a read joins stored and buffered amounts, and serves the first day counted")
    void readMerges() {
        rows.add(new OpenMeteoUsageEntity(DAY.minusDays(2), "snow", new BigDecimal("290.0")));
        rows.add(new OpenMeteoUsageEntity(DAY, "snow", new BigDecimal("290.0")));
        OpenMeteoSource.SNOW.run(() -> usage.record(10, 1, 1));
        usage.recordDailyLimit();

        OpenMeteoUsageStore.Figures figures = store.read(DAY.minusDays(1));

        assertThat(figures.totals()).containsOnlyKeys(DAY);
        assertThat(figures.totals().get(DAY)).containsEntry("snow", 300.0);
        assertThat(figures.firstDay()).isEqualTo(DAY.minusDays(2));
        assertThat(figures.refusedAt()).containsEntry(DAY, now.get());
    }

    @Test
    @DisplayName("the first day of an empty table is the first buffered one")
    void firstDayFromBuffer() {
        usage.record(1, 1, 1);

        assertThat(store.read(DAY).firstDay()).isEqualTo(DAY);
    }

    @Test
    @DisplayName("a read during a write still counts each amount once")
    void readDuringWrite() {
        usage.record(3, 1, 1);
        double[] seen = new double[1];
        duringWrite = () -> seen[0] = usage.unflushed().values().stream().mapToDouble(Double::doubleValue).sum();

        store.flush();

        assertThat(seen[0]).isEqualTo(3.0);
    }

    @Test
    @DisplayName("a read serves stored refusals, and leaves buffered days before the range out of the totals")
    void readBoundaries() {
        limits.add(new OpenMeteoDailyLimitEntity(DAY, LocalDateTime.parse("2025-12-29T09:30:00")));
        rows.add(new OpenMeteoUsageEntity(DAY.minusDays(1), "snow", new BigDecimal("290.0")));
        now.set(Instant.parse("2025-12-27T12:00:00Z"));
        usage.record(1, 1, 1);

        OpenMeteoUsageStore.Figures figures = store.read(DAY);

        assertThat(figures.totals()).isEmpty();
        assertThat(figures.firstDay()).isEqualTo(DAY.minusDays(2));
        assertThat(figures.refusedAt()).containsEntry(DAY, Instant.parse("2025-12-29T09:30:00Z"));
    }

    @Test
    @DisplayName("an amount that rounds to nothing stays buffered and writes no row")
    void tinyAmountIsKept() {
        usage.record(0, 1, 1);

        store.flush();

        assertThat(rows).isEmpty();
    }

    @Test
    @DisplayName("the part below one decimal place stays buffered and still counts")
    void subDecimalRemainder() {
        usage.record(1, 31, 15);

        store.flush();

        assertThat(total(DAY)).isEqualTo(3.3);
        assertThat(usage.used()).isCloseTo(31 / 10.0 * 15 / 14.0, within(1e-9));
    }
}
