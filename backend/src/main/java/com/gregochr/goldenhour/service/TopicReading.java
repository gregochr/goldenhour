package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.TargetType;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

/**
 * Mutable per-region accumulator for one topic's night, shared by {@link TopicDailyLogJob} and the
 * per-source readers it constructs. Plain and package-private: it carries the three columns the log
 * row is built from ({@code present}, the region's highest intensity, {@code landed_on_window}) and the
 * two region-keying helpers every reader needs.
 */
final class TopicReading {

    /** The two light windows a topic can land on; the source of the event-type filters. */
    static final List<TargetType> EVENT_TARGET_TYPES = List.of(TargetType.SUNRISE, TargetType.SUNSET);

    private boolean present;
    private BigDecimal maxIntensity;
    private Boolean landedOnWindow;

    /** Marks the topic present and landed on a light window ("satisfied by construction"). */
    void markLanded() {
        present = true;
        landedOnWindow = Boolean.TRUE;
    }

    /** Marks the topic present without touching {@code landed_on_window}. */
    void markPresent() {
        present = true;
    }

    /**
     * Sets presence directly, leaving {@code landed_on_window} untouched (the NLC season reading).
     *
     * @param value the new presence
     */
    void setPresent(boolean value) {
        present = value;
    }

    /**
     * Raises the region's highest intensity to {@code candidate} when it is larger; a null candidate
     * changes nothing.
     *
     * @param candidate a new reading, or {@code null}
     */
    void raiseTo(BigDecimal candidate) {
        maxIntensity = maxOf(maxIntensity, candidate);
    }

    /**
     * Whether the topic was present.
     *
     * @return the presence flag
     */
    boolean present() {
        return present;
    }

    /**
     * The region's highest intensity.
     *
     * @return the highest reading, or {@code null} when none was measured
     */
    BigDecimal maxIntensity() {
        return maxIntensity;
    }

    /**
     * Whether the topic landed on a light window.
     *
     * @return {@code TRUE} when landed, {@code null} when the topic does not say
     */
    Boolean landedOnWindow() {
        return landedOnWindow;
    }

    /**
     * The id of a location's region.
     *
     * @param location the location, or {@code null}
     * @return the region id, or {@code null} when the location, its region or the region's id is absent
     */
    static Long regionIdOf(LocationEntity location) {
        RegionEntity region = location == null ? null : location.getRegion();
        return region == null ? null : region.getId();
    }

    /**
     * The reading for a region, created on first use.
     *
     * @param byRegion one topic's readings by region id
     * @param regionId the region
     * @return the existing or new reading
     */
    static TopicReading of(Map<Long, TopicReading> byRegion, Long regionId) {
        return byRegion.computeIfAbsent(regionId, id -> new TopicReading());
    }

    private static BigDecimal maxOf(BigDecimal current, BigDecimal candidate) {
        if (candidate == null) {
            return current;
        }
        return current == null ? candidate : current.max(candidate);
    }
}
