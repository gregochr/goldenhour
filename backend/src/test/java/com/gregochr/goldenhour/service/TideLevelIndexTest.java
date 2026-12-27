package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.entity.TideExtremeType;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.OptionalDouble;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyDouble;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Tests the per-place year sample behind the water-level rank. Sunrise is stubbed to 06:00 and sunset
 * to 18:00, and each sample event sits exactly on a stored extreme, so the sample is exactly the
 * heights seeded.
 */
@ExtendWith(MockitoExtension.class)
class TideLevelIndexTest {

    private static final double LAT = 55.0;
    private static final double LON = -1.6;
    private static final Long PLACE = 7L;

    /** UK civil date 31 March 2031 (BST since 30 March), while UTC still says the 30th. */
    private static final Instant NOW = Instant.parse("2031-03-30T23:30:00Z");
    private static final LocalDate TODAY = LocalDate.of(2031, 3, 31);
    private static final LocalDateTime FROM = LocalDateTime.of(2030, 3, 30, 0, 0);
    private static final LocalDateTime TO = LocalDateTime.of(2031, 3, 31, 23, 0);

    @Mock
    private TideExtremeRepository repository;
    @Mock
    private TideService tideService;
    @Mock
    private SolarService solarService;

    private final AtomicReference<Instant> now = new AtomicReference<>(NOW);
    private TideLevelIndex index;

    @BeforeEach
    void setUp() {
        Clock clock = new Clock() {
            @Override
            public ZoneId getZone() {
                return ZoneOffset.UTC;
            }

            @Override
            public Clock withZone(ZoneId zone) {
                return Clock.fixed(now.get(), zone);
            }

            @Override
            public Instant instant() {
                return now.get();
            }
        };
        index = new TideLevelIndex(repository, tideService, solarService, clock);
    }

    private void stubSolar() {
        when(solarService.sunriseUtc(eq(LAT), eq(LON), any(LocalDate.class)))
                .thenAnswer(i -> i.<LocalDate>getArgument(2).atTime(6, 0));
        when(solarService.sunsetUtc(eq(LAT), eq(LON), any(LocalDate.class)))
                .thenAnswer(i -> i.<LocalDate>getArgument(2).atTime(18, 0));
    }

    private static TideExtremeEntity extreme(LocalDateTime at, int height) {
        TideExtremeEntity e = new TideExtremeEntity();
        e.setEventTime(at);
        e.setType(at.getHour() == 6 ? TideExtremeType.HIGH : TideExtremeType.LOW);
        e.setHeightMetres(BigDecimal.valueOf(height));
        return e;
    }

    /** Heights 1..count on consecutive sample events, newest first from yesterday's sunset. */
    private static List<TideExtremeEntity> history(int count) {
        List<TideExtremeEntity> rows = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            LocalDate date = TODAY.minusDays(1 + i / 2);
            rows.add(extreme(date.atTime(i % 2 == 0 ? 18 : 6, 0), i + 1));
        }
        rows.sort(Comparator.comparing(TideExtremeEntity::getEventTime));
        return rows;
    }

    private void stubHistory(Long place, List<TideExtremeEntity> rows) {
        when(repository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(place, FROM, TO))
                .thenReturn(rows);
    }

    private OptionalDouble rank(double level, boolean atOrAbove) {
        return index.rank(PLACE, LAT, LON, level, atOrAbove);
    }

    @Test
    @DisplayName("599 usable samples give no rank")
    void tooFewSamples() {
        stubSolar();
        stubHistory(PLACE, history(599));
        assertThat(rank(599, true)).isEmpty();
    }

    @Test
    @DisplayName("600 samples rank, with exactly 25 percent at the quarter line, both directions")
    void exactlyEnoughSamples() {
        stubSolar();
        stubHistory(PLACE, history(600));
        assertThat(rank(451, true)).hasValue(25.0);
        assertThat(rank(450, true).getAsDouble()).isGreaterThan(25.0);
        assertThat(rank(150, false)).hasValue(25.0);
        assertThat(rank(151, false).getAsDouble()).isGreaterThan(25.0);
    }

    @Test
    @DisplayName("today and the day before the 365 are not sampled")
    void sampleBounds() {
        stubSolar();
        List<TideExtremeEntity> rows = new ArrayList<>(history(599));
        rows.add(0, extreme(TODAY.minusDays(366).atTime(18, 0), 1000));
        rows.add(extreme(TODAY.atTime(6, 0), 1000));
        rows.add(extreme(TODAY.atTime(18, 0), 1000));
        stubHistory(PLACE, rows);
        assertThat(rank(1, true)).isEmpty();
    }

    @Test
    @DisplayName("the 365th day back is sampled")
    void oldestDayIncluded() {
        stubSolar();
        List<TideExtremeEntity> rows = new ArrayList<>(history(599));
        rows.add(0, extreme(TODAY.minusDays(365).atTime(6, 0), 1000));
        stubHistory(PLACE, rows);
        assertThat(rank(1000, true)).hasValue(100.0 / 600);
    }

    @Test
    @DisplayName("one query per place per day, and a new one the next UK day")
    void oneQueryPerPlacePerDay() {
        stubSolar();
        stubHistory(PLACE, history(600));
        stubHistory(8L, history(600));

        rank(1, true);
        rank(2, false);
        index.rank(8L, LAT, LON, 1, true);

        verify(repository).findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(PLACE, FROM, TO);
        verify(repository).findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(8L, FROM, TO);

        now.set(Instant.parse("2031-03-31T23:30:00Z"));
        rank(1, true);

        verify(repository).findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(PLACE,
                LocalDateTime.of(2030, 3, 30, 23, 0), LocalDateTime.of(2031, 4, 1, 23, 0));
    }

    @Test
    @DisplayName("a change to the stored extremes drops the samples")
    void evictedOnWrite() {
        stubSolar();
        stubHistory(PLACE, history(600));
        ArgumentCaptor<Runnable> listener = ArgumentCaptor.forClass(Runnable.class);
        verify(tideService).onTideExtremesChanged(listener.capture());

        rank(1, true);
        listener.getValue().run();
        rank(1, true);

        verify(repository, times(2))
                .findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(PLACE, FROM, TO);
    }

    @Test
    @DisplayName("sunrise and sunset are asked for the 365 UK days before today, at the place")
    void sampleDates() {
        stubSolar();
        stubHistory(PLACE, List.of());
        rank(1, true);

        ArgumentCaptor<LocalDate> dates = ArgumentCaptor.forClass(LocalDate.class);
        verify(solarService, times(365)).sunriseUtc(eq(LAT), eq(LON), dates.capture());
        verify(solarService, times(365)).sunsetUtc(eq(LAT), eq(LON), any(LocalDate.class));
        assertThat(dates.getAllValues()).startsWith(LocalDate.of(2030, 3, 31))
                .endsWith(LocalDate.of(2031, 3, 30)).doesNotHaveDuplicates();
        verify(solarService, times(0)).sunriseUtc(anyDouble(), anyDouble(), eq(TODAY));
    }
}
