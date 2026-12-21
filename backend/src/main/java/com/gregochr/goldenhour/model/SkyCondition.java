package com.gregochr.goldenhour.model;

import java.math.BigDecimal;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;

/**
 * What the sky looks like at a briefing slot, as a single weather condition for the symbol on a card.
 *
 * <p>This is weather, not a photographic rating: it says "rain" or "partly cloudy", never whether the
 * light will be good. It is derived purely from the slot's {@link BriefingSlot.WeatherConditions}, first
 * match wins, in the order the constants are declared (precipitation and visibility before cloud cover).
 * Every threshold below is a first cut and is expected to be tuned against real forecasts.
 */
public enum SkyCondition {

    /** Thunderstorm (WMO 95-99). */
    THUNDER,
    /** Snow or snow showers (WMO 71-77, 85-86). */
    SNOW,
    /** Freezing rain, which falls as sleet (WMO 66-67). */
    SLEET,
    /** Rain (WMO 61-65, or at least 1 mm). */
    RAIN,
    /** Rain showers (WMO 80-82). */
    SHOWERS,
    /** Drizzle (WMO 51-57, or under 1 mm of precipitation). */
    DRIZZLE,
    /** Fog (WMO 45 or 48, or visibility under 1000 m). */
    FOG,
    /** Mist (visibility 1000-4999 m). */
    MIST,
    /** Little low or mid cloud but a real high-cloud canvas. */
    HIGH_CLOUD,
    /** Effective cover under 10%. */
    CLEAR,
    /** Effective cover under 30%. */
    MOSTLY_CLEAR,
    /** Effective cover under 70%. */
    PARTLY_CLOUDY,
    /** Effective cover up to 90%. */
    CLOUDY,
    /** Effective cover over 90%. */
    OVERCAST;

    private static final int THUNDER_MIN_CODE = 95;
    private static final int THUNDER_MAX_CODE = 99;
    private static final int SNOW_MIN_CODE = 71;
    private static final int SNOW_MAX_CODE = 77;
    private static final int SNOW_SHOWER_MIN_CODE = 85;
    private static final int SNOW_SHOWER_MAX_CODE = 86;
    private static final int SLEET_MIN_CODE = 66;
    private static final int SLEET_MAX_CODE = 67;
    private static final int RAIN_MIN_CODE = 61;
    private static final int RAIN_MAX_CODE = 65;
    private static final int SHOWERS_MIN_CODE = 80;
    private static final int SHOWERS_MAX_CODE = 82;
    private static final int DRIZZLE_MIN_CODE = 51;
    private static final int DRIZZLE_MAX_CODE = 57;
    private static final int FOG_CODE = 45;
    private static final int RIME_FOG_CODE = 48;

    private static final BigDecimal RAIN_MIN_MM = new BigDecimal("1.0");

    private static final int FOG_BELOW_METRES = 1000;
    private static final int MIST_BELOW_METRES = 5000;

    private static final int HIGH_CLOUD_LOW_BELOW = 20;
    private static final int HIGH_CLOUD_MID_BELOW = 30;
    private static final int HIGH_CLOUD_MIN = 40;

    private static final double HIGH_CLOUD_WEIGHT = 0.5;
    private static final double CLEAR_BELOW = 10;
    private static final double MOSTLY_CLEAR_BELOW = 30;
    private static final double PARTLY_CLOUDY_BELOW = 70;
    private static final double CLOUDY_MAX = 90;

    /**
     * Classifies a slot's weather into one sky condition.
     *
     * @param w the slot's weather, or null
     * @return the condition, or null when there is no weather
     */
    public static SkyCondition of(BriefingSlot.WeatherConditions w) {
        if (w == null) {
            return null;
        }
        Integer code = w.weatherCode();
        BigDecimal precip = w.precipitationMm() == null ? BigDecimal.ZERO : w.precipitationMm();
        if (inRange(code, THUNDER_MIN_CODE, THUNDER_MAX_CODE)) {
            return THUNDER;
        }
        if (inRange(code, SNOW_MIN_CODE, SNOW_MAX_CODE) || inRange(code, SNOW_SHOWER_MIN_CODE, SNOW_SHOWER_MAX_CODE)) {
            return SNOW;
        }
        if (inRange(code, SLEET_MIN_CODE, SLEET_MAX_CODE)) {
            return SLEET;
        }
        if (inRange(code, RAIN_MIN_CODE, RAIN_MAX_CODE) || precip.compareTo(RAIN_MIN_MM) >= 0) {
            return RAIN;
        }
        if (inRange(code, SHOWERS_MIN_CODE, SHOWERS_MAX_CODE)) {
            return SHOWERS;
        }
        if (inRange(code, DRIZZLE_MIN_CODE, DRIZZLE_MAX_CODE) || precip.signum() > 0) {
            return DRIZZLE;
        }
        int visibility = w.visibilityMetres();
        if (inRange(code, FOG_CODE, FOG_CODE) || inRange(code, RIME_FOG_CODE, RIME_FOG_CODE)
                || visibility < FOG_BELOW_METRES) {
            return FOG;
        }
        if (visibility < MIST_BELOW_METRES) {
            return MIST;
        }
        int low = w.lowCloudPercent();
        int mid = w.midCloudPercent();
        int high = w.highCloudPercent();
        if (low < HIGH_CLOUD_LOW_BELOW && mid < HIGH_CLOUD_MID_BELOW && high >= HIGH_CLOUD_MIN) {
            return HIGH_CLOUD;
        }
        double effective = Math.max(Math.max(low, mid), high * HIGH_CLOUD_WEIGHT);
        if (effective < CLEAR_BELOW) {
            return CLEAR;
        }
        if (effective < MOSTLY_CLEAR_BELOW) {
            return MOSTLY_CLEAR;
        }
        if (effective < PARTLY_CLOUDY_BELOW) {
            return PARTLY_CLOUDY;
        }
        return effective <= CLOUDY_MAX ? CLOUDY : OVERCAST;
    }

    /**
     * The most common sky across a region's slots: the server twin of the client's {@code commonSky}, so a blanked
     * region (which has no slots left to serve) can still carry the weather its slots showed.
     *
     * <p>Slots with no weather, or no sky, do not vote. A tie goes to the earlier declaration (the wetter sky; among
     * dry skies {@link #HIGH_CLOUD} before {@link #CLEAR} through {@link #OVERCAST}).
     *
     * @param slots the slots to read, never null
     * @return the most common sky, or null when no slot has one
     */
    public static SkyCondition commonOf(List<BriefingSlot> slots) {
        Map<SkyCondition, Integer> counts = new EnumMap<>(SkyCondition.class);
        for (BriefingSlot slot : slots) {
            SkyCondition sky = slot.weather() == null ? null : slot.weather().sky();
            if (sky != null) {
                counts.merge(sky, 1, Integer::sum);
            }
        }
        SkyCondition best = null;
        int bestCount = 0;
        for (SkyCondition candidate : values()) {
            int count = counts.getOrDefault(candidate, 0);
            if (count > bestCount) {
                best = candidate;
                bestCount = count;
            }
        }
        return best;
    }

    private static boolean inRange(Integer code, int min, int max) {
        return code != null && code >= min && code <= max;
    }
}
