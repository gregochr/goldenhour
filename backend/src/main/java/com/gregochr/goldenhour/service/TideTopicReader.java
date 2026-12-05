package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.entity.TideExtremeType;
import com.gregochr.goldenhour.model.TideStats;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import com.gregochr.goldenhour.util.ForecastHorizon;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * Reads SPRING_TIDE and KING_TIDE for {@link TopicDailyLogJob}, measured the way {@link TideSizeIndex} measures
 * them roster-wide (the day's biggest high water at each coastal location against that location's own spring
 * threshold) but grouped per region.
 *
 * <p>⚠️ <b>The two-axis rule ({@code backend/AGENTS.md} §2, "never OR the height test into the king label").</b>
 * "Which dates and how big" is the height test; "what KIND of event" is the moon's alone, asked once per date so
 * every location on the roster agrees on the same label that day. A date whose nearest syzygy is perigean logs
 * KING_TIDE; every other qualifying date logs SPRING_TIDE, including a big spring that clears its port's P95
 * without being perigean (the exact case {@code KingTideHotTopicStrategy.isPerigeanSpring} stopped accepting
 * {@code heightAboveP95()} for). {@code p95HighMetres} is therefore never read here: it answers a different,
 * size-only question this job does not ask. Plain class: it reads and accumulates, and writes nothing.
 */
final class TideTopicReader {

    private static final ZoneId LONDON = ZoneId.of("Europe/London");

    private final LocationRepository locationRepository;
    private final TideExtremeRepository tideExtremeRepository;
    private final TideService tideService;
    private final LunarPhaseService lunarPhaseService;

    /**
     * Constructs the reader.
     *
     * @param locationRepository    the coastal roster
     * @param tideExtremeRepository stored tide extremes
     * @param tideService           per-location spring-tide height threshold
     * @param lunarPhaseService     decides the SPRING_TIDE vs KING_TIDE label (never height)
     */
    TideTopicReader(LocationRepository locationRepository, TideExtremeRepository tideExtremeRepository,
            TideService tideService, LunarPhaseService lunarPhaseService) {
        this.locationRepository = locationRepository;
        this.tideExtremeRepository = tideExtremeRepository;
        this.tideService = tideService;
        this.lunarPhaseService = lunarPhaseService;
    }

    /**
     * One night's tide readings under the single label the whole roster shares that day.
     *
     * @param topicType {@code KING_TIDE} or {@code SPRING_TIDE}
     * @param byRegion  the readings by region id, in first-seen order
     */
    record TideNight(String topicType, Map<Long, TopicReading> byRegion) {
    }

    /**
     * Reads the night's tide readings.
     *
     * @param date the UK civil date
     * @return the readings, or empty when the roster has no coastal location (nothing to log)
     */
    Optional<TideNight> read(LocalDate date) {
        Map<Long, LocationEntity> locationById = coastalById();
        if (locationById.isEmpty()) {
            return Optional.empty();
        }
        Map<Long, Double> dayMaxByLocation = dayMaxHighWater(locationById.keySet(), date);
        boolean king = lunarPhaseService.nearestSyzygyIsPerigean(date);
        String topicType = king ? TopicDailyLogJob.TYPE_KING_TIDE : TopicDailyLogJob.TYPE_SPRING_TIDE;
        return Optional.of(new TideNight(topicType, springRegions(locationById, dayMaxByLocation)));
    }

    private Map<Long, LocationEntity> coastalById() {
        Map<Long, LocationEntity> locationById = new HashMap<>();
        for (LocationEntity location : locationRepository.findCoastalLocations()) {
            if (location.getId() != null) {
                locationById.put(location.getId(), location);
            }
        }
        return locationById;
    }

    /** Each location's highest HIGH-water height that falls on the UK civil {@code date}. */
    private Map<Long, Double> dayMaxHighWater(Set<Long> locationIds, LocalDate date) {
        LocalDateTime windowStart = ForecastHorizon.ukDayStartUtc(date);
        LocalDateTime windowEnd = ForecastHorizon.ukDayStartUtc(date.plusDays(1));
        Map<Long, Double> dayMaxByLocation = new HashMap<>();
        for (TideExtremeEntity extreme : tideExtremeRepository
                .findByLocationIdInAndTypeAndEventTimeBetweenOrderByEventTimeAsc(
                        locationIds, TideExtremeType.HIGH, windowStart, windowEnd)) {
            if (extreme.getHeightMetres() == null || extreme.getEventTime() == null
                    || !ukDateOf(extreme).equals(date)) {
                continue;
            }
            dayMaxByLocation.merge(extreme.getLocationId(), extreme.getHeightMetres().doubleValue(), Math::max);
        }
        return dayMaxByLocation;
    }

    private static LocalDate ukDateOf(TideExtremeEntity extreme) {
        return extreme.getEventTime().atOffset(ZoneOffset.UTC).atZoneSameInstant(LONDON).toLocalDate();
    }

    /** The regions holding at least one location whose day's high water clears its own spring threshold. */
    private Map<Long, TopicReading> springRegions(Map<Long, LocationEntity> locationById,
            Map<Long, Double> dayMaxByLocation) {
        Map<Long, TopicReading> byRegion = new LinkedHashMap<>();
        for (Map.Entry<Long, Double> entry : dayMaxByLocation.entrySet()) {
            Long regionId = TopicReading.regionIdOf(locationById.get(entry.getKey()));
            if (regionId == null) {
                continue;
            }
            double high = entry.getValue();
            if (!clearsSpringThreshold(entry.getKey(), high)) {
                continue;
            }
            TopicReading reading = TopicReading.of(byRegion, regionId);
            reading.markPresent();
            reading.raiseTo(BigDecimal.valueOf(high));
        }
        return byRegion;
    }

    private boolean clearsSpringThreshold(Long locationId, double high) {
        TideStats stats = tideService.getTideStats(locationId).orElse(null);
        return stats != null && stats.springTideThreshold() != null
                && high > stats.springTideThreshold().doubleValue();
    }
}
