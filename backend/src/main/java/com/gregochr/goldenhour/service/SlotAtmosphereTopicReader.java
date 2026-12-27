package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.SlotAtmosphereEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.MistPotential;
import com.gregochr.goldenhour.repository.SlotAtmosphereRepository;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Reads INVERSION_CALC and MIST_CALC for {@link TopicDailyLogJob} from {@code slot_atmosphere}, the
 * deterministic calculators' own readings (measured rows only; an unmeasured region has no entry, never
 * a false absence). Plain class: it reads and accumulates, and writes nothing.
 */
final class SlotAtmosphereTopicReader {

    private final SlotAtmosphereRepository slotAtmosphereRepository;

    /**
     * Constructs the reader.
     *
     * @param slotAtmosphereRepository the readings source
     */
    SlotAtmosphereTopicReader(SlotAtmosphereRepository slotAtmosphereRepository) {
        this.slotAtmosphereRepository = slotAtmosphereRepository;
    }

    /**
     * INVERSION_CALC: SUNRISE rows whose {@code inversion_scored} flag is true and whose score is non-null;
     * present at {@link InversionHotTopicStrategy#STRONG_SCORE_INCLUSIVE} or above, intensity the region's
     * highest score.
     *
     * @param date the UK civil date
     * @return the readings by region id, in first-seen order
     */
    Map<Long, TopicReading> inversion(LocalDate date) {
        Map<Long, TopicReading> byRegion = new LinkedHashMap<>();
        for (SlotAtmosphereEntity row : slotAtmosphereRepository.findInDateRange(date, date)) {
            Double score = measuredInversionScore(row);
            Long regionId = score == null ? null : TopicReading.regionIdOf(row.getLocation());
            if (regionId == null) {
                continue;
            }
            TopicReading reading = TopicReading.of(byRegion, regionId);
            if (score >= InversionHotTopicStrategy.STRONG_SCORE_INCLUSIVE) {
                reading.markLanded();
            }
            reading.raiseTo(BigDecimal.valueOf(score));
        }
        return byRegion;
    }

    /**
     * MIST_CALC: SUNRISE and SUNSET rows whose {@code mist_scored} flag is true with a non-null score and a
     * stored band; present exactly when the stored band is {@code LIKELY}, intensity the region's highest
     * score.
     *
     * @param date the UK civil date
     * @return the readings by region id, in first-seen order
     */
    Map<Long, TopicReading> mist(LocalDate date) {
        Map<Long, TopicReading> byRegion = new LinkedHashMap<>();
        for (SlotAtmosphereEntity row : slotAtmosphereRepository.findInDateRange(date, date)) {
            Double score = measuredMistScore(row);
            Long regionId = score == null ? null : TopicReading.regionIdOf(row.getLocation());
            if (regionId == null) {
                continue;
            }
            TopicReading reading = TopicReading.of(byRegion, regionId);
            if (MistPotential.LIKELY.name().equals(row.getMistPotential())) {
                reading.markLanded();
            }
            reading.raiseTo(BigDecimal.valueOf(score));
        }
        return byRegion;
    }

    /** The inversion score of a SUNRISE row the calculator measured, else {@code null}. */
    private static Double measuredInversionScore(SlotAtmosphereEntity row) {
        if (row.getEventType() != TargetType.SUNRISE || !row.isInversionScored()) {
            return null;
        }
        return row.getInversionScore();
    }

    /** The mist score of a SUNRISE or SUNSET row the calculator measured (score and band present), else null. */
    private static Double measuredMistScore(SlotAtmosphereEntity row) {
        if (!TopicReading.EVENT_TARGET_TYPES.contains(row.getEventType()) || !row.isMistScored()) {
            return null;
        }
        Double score = row.getMistScore();
        return row.getMistPotential() == null ? null : score;
    }
}
