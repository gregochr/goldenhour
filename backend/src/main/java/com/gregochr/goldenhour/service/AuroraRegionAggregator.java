package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import com.gregochr.goldenhour.model.AuroraLocationSlot;
import com.gregochr.goldenhour.model.AuroraRegionSummary;

import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Pure per-region aggregation for the daily briefing's aurora sections.
 *
 * <p>Turns grouped aurora scores (tonight) or Bortle-eligible locations (tomorrow) plus a weather
 * map into an {@link AuroraRegionSummary}. Plain Java with no state and no collaborators, so it is
 * not a bean; {@link BriefingAuroraSummaryBuilder} calls it for the region assembly while keeping
 * the weather caches and every collaborator call itself.
 */
final class AuroraRegionAggregator {

    private AuroraRegionAggregator() {
    }

    /**
     * Builds a region summary for tonight from grouped aurora forecast scores.
     *
     * @param regionName region (or location) name
     * @param scores     the region's aurora forecast scores
     * @param weatherMap weather keyed by location id; missing locations get null weather fields
     * @return the region summary, whose verdict and counts cover the dark-sky slots only
     */
    static AuroraRegionSummary tonightRegion(String regionName, List<AuroraForecastScore> scores,
            Map<Long, AuroraWeatherEnricher.AuroraWeather> weatherMap) {
        List<AuroraLocationSlot> slots = scores.stream()
                .map(s -> tonightSlot(s, weatherMap.getOrDefault(s.location().getId(), null)))
                .toList();
        List<AuroraLocationSlot> darkSky = slots.stream()
                .filter(s -> s.bortleClass() != null).toList();
        return assemble(regionName, slots, darkSky);
    }

    /**
     * Builds a region summary for tomorrow from Bortle-eligible locations and weather.
     *
     * @param regionName region (or location) name
     * @param locations  the region's locations
     * @param weatherMap weather keyed by location id; missing locations default to 50% cloud
     * @return the region summary, whose verdict and counts cover every slot
     */
    static AuroraRegionSummary tomorrowRegion(String regionName, List<LocationEntity> locations,
            Map<Long, AuroraWeatherEnricher.AuroraWeather> weatherMap) {
        List<AuroraLocationSlot> slots = locations.stream()
                .map(loc -> tomorrowSlot(loc, weatherMap.getOrDefault(loc.getId(), null)))
                .toList();
        return assemble(regionName, slots, slots);
    }

    private static AuroraLocationSlot tonightSlot(AuroraForecastScore s,
            AuroraWeatherEnricher.AuroraWeather w) {
        // Cloud comes from the score's NORTHERN transect (the same figure the aurora
        // triage used to decide viability), not the overhead point cloud — aurora sits
        // on the poleward horizon, so the "clear" count must match the triage. Point
        // weather is still used for the temperature / wind / weather-code display.
        int cloud = s.cloudPercent();
        return new AuroraLocationSlot(
                s.location().getName(),
                s.location().getBortleClass(),
                CloudScoringRules.isClear(cloud),
                cloud,
                w != null ? w.temperatureCelsius() : null,
                w != null ? w.windSpeedMs() : null,
                w != null ? w.weatherCode() : null);
    }

    private static AuroraLocationSlot tomorrowSlot(LocationEntity loc,
            AuroraWeatherEnricher.AuroraWeather w) {
        int cloud = w != null ? w.cloudPercent() : 50;
        return new AuroraLocationSlot(
                loc.getName(), loc.getBortleClass(),
                CloudScoringRules.isClear(cloud), cloud,
                w != null ? w.temperatureCelsius() : null,
                w != null ? w.windSpeedMs() : null,
                w != null ? w.weatherCode() : null);
    }

    /** Assembles the summary; {@code verdictSlots} drives the verdict, counts and best Bortle. */
    private static AuroraRegionSummary assemble(String regionName, List<AuroraLocationSlot> slots,
            List<AuroraLocationSlot> verdictSlots) {
        int clearCount = (int) verdictSlots.stream().filter(AuroraLocationSlot::clear).count();
        Integer bestBortle = verdictSlots.stream()
                .map(AuroraLocationSlot::bortleClass)
                .min(Integer::compareTo).orElse(null);
        String verdict = verdictSlots.isEmpty() ? null
                : clearCount > 0 ? "GO" : "STANDDOWN";

        return new AuroraRegionSummary(regionName, verdict, clearCount, verdictSlots.size(),
                bestBortle, slots,
                averageDouble(slots, AuroraLocationSlot::temperatureCelsius),
                averageDouble(slots, AuroraLocationSlot::windSpeedMs),
                mostCommon(slots, AuroraLocationSlot::weatherCode),
                null, null);
    }

    /**
     * Averages a nullable Double field across slots, returning null if no values present.
     *
     * @param slots     the slots to read
     * @param extractor reads the nullable value from a slot
     * @return the mean of the non-null values, or null if there are none
     */
    static Double averageDouble(List<AuroraLocationSlot> slots,
            Function<AuroraLocationSlot, Double> extractor) {
        double sum = 0;
        int count = 0;
        for (AuroraLocationSlot s : slots) {
            Double val = extractor.apply(s);
            if (val != null) {
                sum += val;
                count++;
            }
        }
        return count > 0 ? sum / count : null;
    }

    /**
     * Returns the most common non-null Integer value, or null if none present.
     *
     * @param slots     the slots to read
     * @param extractor reads the nullable value from a slot
     * @return the most frequent non-null value, or null if there are none
     */
    static Integer mostCommon(List<AuroraLocationSlot> slots,
            Function<AuroraLocationSlot, Integer> extractor) {
        return slots.stream()
                .map(extractor)
                .filter(v -> v != null)
                .collect(Collectors.groupingBy(v -> v, Collectors.counting()))
                .entrySet().stream()
                .max(Map.Entry.comparingByValue())
                .map(Map.Entry::getKey)
                .orElse(null);
    }
}
