package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.InversionProfile;
import com.gregochr.goldenhour.util.ForecastHorizon;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;

/**
 * The clear-night reading for {@link InversionScoreCalculatorV2} (Phase 2): the unrounded mean night measure
 * and mean mid cloud over the counted night hours, plus the two conditions Option B reads from the same
 * hours. The rules are described on {@link InversionScoreCalculatorV2}.
 *
 * @param percent    the unrounded mean of max(mid cloud, weighted high cloud, lid) per counted hour
 * @param midPercent the unrounded mean mid cloud over the counted hours
 */
record InversionNightReading(double percent, double midPercent) {

    /**
     * The night's cloud reading from {@link InversionProfile#nightHours()}.
     *
     * @param profile the profile slice
     * @return the unrounded mean measure and mean mid cloud, or null for "no night data": fewer than
     *         {@value InversionScoreCalculatorV2#NIGHT_MIN_HOURS} hours with both mid and high cloud, or none
     *         of them before local midnight on the event date
     */
    static InversionNightReading of(InversionProfile profile) {
        if (profile.nightHours() == null || profile.slotTime() == null) {
            return null;
        }
        LocalDate eventDate = ForecastHorizon.civilDate(profile.slotTime().toInstant(ZoneOffset.UTC));
        Instant midnight = eventDate.atStartOfDay(InversionProfile.LONDON).toInstant();
        int counted = 0;
        boolean beforeMidnight = false;
        double sum = 0.0;
        double midSum = 0.0;
        for (InversionProfile.Hour hour : profile.nightHours()) {
            if (hour.midCloudPercent() == null || hour.highCloudPercent() == null) {
                continue;
            }
            counted++;
            beforeMidnight |= hour.time().toInstant(ZoneOffset.UTC).isBefore(midnight);
            boolean lidded = hour.lowCloudPercent() != null && hour.visibilityMetres() != null
                    && hour.visibilityMetres() >= InversionScoreCalculatorV2.FOG_VISIBILITY_METRES;
            double lid = lidded ? hour.lowCloudPercent() : 0.0;
            sum += Math.max(Math.max(hour.midCloudPercent(),
                    InversionScoreCalculatorV2.NIGHT_HIGH_WEIGHT * hour.highCloudPercent()), lid);
            midSum += hour.midCloudPercent();
        }
        if (counted < InversionScoreCalculatorV2.NIGHT_MIN_HOURS || !beforeMidnight) {
            return null;
        }
        return new InversionNightReading(sum / counted, midSum / counted);
    }

    /**
     * Option B's wind condition: calm in at least half the night hours that have a wind reading.
     *
     * @param profile the profile slice (its night hours must not be null)
     * @return true when at least one hour has a wind reading and at least half of those are calm
     */
    static boolean calm(InversionProfile profile) {
        long read = profile.nightHours().stream().filter(h -> h.windSpeedMs() != null).count();
        long calm = profile.nightHours().stream()
                .filter(h -> h.windSpeedMs() != null
                        && h.windSpeedMs() <= InversionScoreCalculatorV2.WIND_LIGHT_MS)
                .count();
        return read > 0 && 2 * calm >= read;
    }

    /**
     * Option B's moisture condition: a valley gap of at most the fog gap in one night hour.
     *
     * @param profile the profile slice (its night hours must not be null)
     * @return true when any night hour has a temperature and dew point within the fog gap
     */
    static boolean moist(InversionProfile profile) {
        return profile.nightHours().stream().anyMatch(h -> h.temperatureCelsius() != null
                && h.dewPointCelsius() != null
                && h.temperatureCelsius() - h.dewPointCelsius() <= InversionScoreCalculatorV2.FOG_GAP_CELSIUS);
    }
}
