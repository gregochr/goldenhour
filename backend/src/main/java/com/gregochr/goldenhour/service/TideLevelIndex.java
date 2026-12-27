package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import com.gregochr.goldenhour.util.DayScopedMemo;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.OptionalDouble;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantLock;

/**
 * Ranks a water level against what a place has had at sunrise and sunset over the past year.
 *
 * <p>Each place's sample is the level at every sunrise and sunset, pooled, of the 365 UK civil days
 * before today (today excluded), held sorted for the day. It costs one extremes query per place per
 * day and is dropped whenever stored extremes change. Fewer than
 * {@value #MIN_USABLE_SAMPLES} usable events means the place has no rank.
 */
@Component
public class TideLevelIndex {

    /** Civil days of history ranked against. */
    static final int SAMPLE_DAYS = 365;

    /** Fewest usable sunrise and sunset levels that make a rank. */
    static final int MIN_USABLE_SAMPLES = 600;

    private final TideExtremeRepository tideExtremeRepository;
    private final SolarService solarService;
    private final Clock clock;

    private final DayScopedMemo<Long, double[]> samples = new DayScopedMemo<>();

    /** One lock per place, so concurrent first asks for a place share its single query. */
    private final Map<Long, ReentrantLock> loadLocks = new ConcurrentHashMap<>();

    /**
     * Constructs a {@code TideLevelIndex}.
     *
     * @param tideExtremeRepository stored tide extremes
     * @param tideService           reports changes to the stored extremes
     * @param solarService          supplies sunrise and sunset times
     * @param clock                 supplies today
     */
    public TideLevelIndex(TideExtremeRepository tideExtremeRepository, TideService tideService,
            SolarService solarService, Clock clock) {
        this.tideExtremeRepository = tideExtremeRepository;
        this.solarService = solarService;
        this.clock = clock;
        tideService.onTideExtremesChanged(samples::evictAll);
    }

    /**
     * Where a level falls among the place's past year of sunrise and sunset levels.
     *
     * @param locationId the location primary key
     * @param lat        observer latitude
     * @param lon        observer longitude
     * @param level      the level to rank, in metres
     * @param atOrAbove  true for the percentage of the sample at or above the level (high water
     *                   wanted), false for at or below (low water wanted)
     * @return the percentage, or empty when the place has too little history
     */
    public OptionalDouble rank(Long locationId, double lat, double lon, double level,
            boolean atOrAbove) {
        double[] sample = sample(locationId, lat, lon);
        return sample.length < MIN_USABLE_SAMPLES
                ? OptionalDouble.empty()
                : OptionalDouble.of(TideWaterLevel.rank(sample, level, atOrAbove));
    }

    private double[] sample(Long locationId, double lat, double lon) {
        LocalDate today = ForecastHorizon.today(clock);
        ReentrantLock lock = loadLocks.computeIfAbsent(locationId, id -> new ReentrantLock());
        lock.lock();
        try {
            return samples.get(today, locationId, () -> load(locationId, lat, lon, today));
        } finally {
            lock.unlock();
        }
    }

    private double[] load(Long locationId, double lat, double lon, LocalDate today) {
        LocalDate first = today.minusDays(SAMPLE_DAYS);
        // A day either side, so the first and last events have an extreme on both sides.
        List<TideExtremeEntity> extremes = tideExtremeRepository
                .findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(locationId,
                        ForecastHorizon.ukDayStartUtc(first).minusDays(1),
                        ForecastHorizon.ukDayStartUtc(today).plusDays(1));
        double[] levels = new double[SAMPLE_DAYS * 2];
        int count = 0;
        for (LocalDate date = first; date.isBefore(today); date = date.plusDays(1)) {
            for (LocalDateTime event : List.of(solarService.sunriseUtc(lat, lon, date),
                    solarService.sunsetUtc(lat, lon, date))) {
                OptionalDouble level = TideWaterLevel.heightAt(extremes, event);
                if (level.isPresent()) {
                    levels[count++] = level.getAsDouble();
                }
            }
        }
        double[] sorted = Arrays.copyOf(levels, count);
        Arrays.sort(sorted);
        return sorted;
    }
}
