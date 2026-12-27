package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.SnowStateEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.SnowStateRepository;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Reads SNOW for {@link TopicDailyLogJob} from {@code snow_state} (snow-topics-truth-plan §3.6): the modelled
 * snowpack at each enabled place's own sunrise, grouped by the place's region. Present when any place had its
 * own snow lying ({@link SnowRows#isLying}); intensity is the region's highest snow water in millimetres.
 * A region with no snow row has no entry: unmeasured, never "no snow". Plain class: it reads and accumulates,
 * and writes nothing.
 */
final class SnowTopicReader {

    private final LocationRepository locationRepository;
    private final SnowStateRepository snowStateRepository;

    /**
     * Constructs the reader.
     *
     * @param locationRepository  the enabled-place roster
     * @param snowStateRepository the modelled point snowpack
     */
    SnowTopicReader(LocationRepository locationRepository, SnowStateRepository snowStateRepository) {
        this.locationRepository = locationRepository;
        this.snowStateRepository = snowStateRepository;
    }

    /**
     * Reads the night's SUNRISE snow rows into per-region readings.
     *
     * @param date the UK civil date
     * @return the readings by region id, in first-seen order
     */
    Map<Long, TopicReading> read(LocalDate date) {
        Map<String, LocationEntity> placesByKey = enabledPlacesByKey();
        Map<Long, TopicReading> byRegion = new LinkedHashMap<>();
        for (SnowStateEntity row : snowStateRepository.findByEvaluationDateBetween(date, date)) {
            Long regionId = TopicReading.regionIdOf(placesByKey.get(row.getPointKey()));
            if (row.getEventType() != TargetType.SUNRISE || regionId == null) {
                continue;
            }
            TopicReading reading = TopicReading.of(byRegion, regionId);
            if (SnowRows.isLying(row)) {
                reading.markLanded();
            }
            if (row.getSnowWaterMm() != null) {
                reading.raiseTo(BigDecimal.valueOf(row.getSnowWaterMm()));
            }
        }
        return byRegion;
    }

    private Map<String, LocationEntity> enabledPlacesByKey() {
        Map<String, LocationEntity> placesByKey = new HashMap<>();
        for (LocationEntity place : locationRepository.findAllByEnabledTrueOrderByNameAsc()) {
            if (place.getId() != null) {
                placesByKey.put(SnowStateEntity.locationKey(place.getId()), place);
            }
        }
        return placesByKey;
    }
}
