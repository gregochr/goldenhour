package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.StormSurgeDetails;
import com.gregochr.goldenhour.repository.ForecastEvaluationRepository;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Reads DUST and STORM_SURGE for {@link TopicDailyLogJob} from {@code forecast_evaluation}, the complete
 * population (both columns are written during augmentation, before triage or any Claude call). One query
 * serves both topics. Plain class: it reads and accumulates, and writes nothing.
 */
final class EvaluationTopicReader {

    private static final String STORM_SURGE_HIGH = "HIGH";

    private final ForecastEvaluationRepository forecastEvaluationRepository;

    /**
     * Constructs the reader.
     *
     * @param forecastEvaluationRepository the evaluation rows source
     */
    EvaluationTopicReader(ForecastEvaluationRepository forecastEvaluationRepository) {
        this.forecastEvaluationRepository = forecastEvaluationRepository;
    }

    /**
     * One night's DUST and STORM_SURGE readings.
     *
     * @param dust  DUST by region id, in first-seen order
     * @param surge STORM_SURGE by region id, in first-seen order
     */
    record Readings(Map<Long, TopicReading> dust, Map<Long, TopicReading> surge) {
    }

    /**
     * Reads the night's SUNRISE and SUNSET evaluation rows into per-region readings.
     *
     * @param date the UK civil date
     * @return the DUST and STORM_SURGE readings
     */
    Readings read(LocalDate date) {
        Map<Long, TopicReading> dustByRegion = new LinkedHashMap<>();
        Map<Long, TopicReading> surgeByRegion = new LinkedHashMap<>();
        for (ForecastEvaluationEntity row : forecastEvaluationRepository
                .findByTargetDateAndTargetTypeIn(date, TopicReading.EVENT_TARGET_TYPES)) {
            Long regionId = TopicReading.regionIdOf(row.getLocation());
            if (regionId == null) {
                continue;
            }
            addDust(dustByRegion, regionId, row);
            addSurge(surgeByRegion, regionId, row);
        }
        return new Readings(dustByRegion, surgeByRegion);
    }

    private static void addDust(Map<Long, TopicReading> dustByRegion, Long regionId, ForecastEvaluationEntity row) {
        TopicReading dust = TopicReading.of(dustByRegion, regionId);
        if (DustHotTopicStrategy.isDustEnhanced(row.getAerosolOpticalDepth(), row.getDust(), row.getPm25())) {
            dust.markLanded();
        }
        dust.raiseTo(row.getAerosolOpticalDepth());
    }

    private static void addSurge(Map<Long, TopicReading> surgeByRegion, Long regionId,
            ForecastEvaluationEntity row) {
        StormSurgeDetails surge = row.getSurge();
        if (surge == null) {
            return;
        }
        TopicReading reading = TopicReading.of(surgeByRegion, regionId);
        if (STORM_SURGE_HIGH.equals(surge.getRiskLevel())) {
            reading.markLanded();
        }
        Double total = surge.getTotalMetres();
        reading.raiseTo(total == null ? null : BigDecimal.valueOf(total));
    }
}
