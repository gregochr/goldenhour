package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CoastalParameters;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.model.TideContext;
import com.gregochr.goldenhour.model.TideDerivation;
import com.gregochr.goldenhour.model.TideSnapshot;
import com.gregochr.goldenhour.model.TideStats;
import com.gregochr.goldenhour.util.TimeSlotUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Collection;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;

/**
 * The tide and storm surge half of {@link ForecastDataAugmentor}: derives the tide snapshot and context for a
 * coastal slot, and adds the storm surge reading at the time of the next high tide.
 *
 * <p>A plain class the augmentor constructs from collaborators it already holds, so no bean and no constructor
 * injection changes. It logs under {@link ForecastDataAugmentor}'s logger so the surge log lines keep their
 * source.
 */
final class TideAugmentation {

    private static final Logger LOG = LoggerFactory.getLogger(ForecastDataAugmentor.class);

    private final TideService tideService;
    private final TideFactDeriver tideFactDeriver;
    private final WeatherAugmentedTideService weatherAugmentedTideService;
    private final SurgeCalibrationLogger surgeCalibrationLogger;

    /**
     * The hourly weather at the time of the next high tide: any field is {@code null} when the forecast has no
     * value for that slot.
     *
     * @param pressure  mean-sea-level pressure in hPa
     * @param windSpeed wind speed at 10 m in m/s
     * @param windDir   wind direction at 10 m in degrees
     */
    private record HighTideWeather(Double pressure, Double windSpeed, Integer windDir) {

        boolean complete() {
            return pressure != null && windSpeed != null && windDir != null;
        }
    }

    /**
     * Creates the tide enrichment over the augmentor's tide collaborators.
     *
     * @param tideService                 fetches tide data and statistics
     * @param tideFactDeriver             the single seam for deriving tide facts
     * @param weatherAugmentedTideService storm surge calculation service
     * @param surgeCalibrationLogger      structured logging for surge calibration
     */
    TideAugmentation(TideService tideService, TideFactDeriver tideFactDeriver,
            WeatherAugmentedTideService weatherAugmentedTideService,
            SurgeCalibrationLogger surgeCalibrationLogger) {
        this.tideService = tideService;
        this.tideFactDeriver = tideFactDeriver;
        this.weatherAugmentedTideService = weatherAugmentedTideService;
        this.surgeCalibrationLogger = surgeCalibrationLogger;
    }

    /**
     * Builds the tide snapshot for a coastal location, or empty when inland or the tide cannot be derived.
     *
     * @param locationId the location primary key, or {@code null} if inland
     * @param eventTime  UTC time of the solar event
     * @param tideTypes  the location's tide preferences
     * @param lat        observer latitude
     * @param lon        observer longitude
     * @param targetType SUNRISE or SUNSET
     * @param extremes   the collection's tide snapshot, or {@code null} to query per call
     * @return the snapshot, or empty
     */
    Optional<TideSnapshot> snapshot(Long locationId, LocalDateTime eventTime, Set<TideType> tideTypes,
            double lat, double lon, TargetType targetType, TideExtremeSnapshot extremes) {
        return tideFactDeriver.derive(locationId, eventTime, tideTypes, lat, lon, targetType,
                        extremes)
                .map(this::toSnapshot);
    }

    /**
     * Derives the tide context (snapshot plus the widened-alignment flag) from one extremes fetch.
     *
     * @param locationId the location primary key
     * @param eventTime  UTC time of the solar event
     * @param tideTypes  the location's tide preferences
     * @param lat        observer latitude
     * @param lon        observer longitude
     * @param targetType SUNRISE or SUNSET
     * @return the tide context, or empty when inland or the tide could not be derived
     */
    Optional<TideContext> context(Long locationId, LocalDateTime eventTime, Set<TideType> tideTypes,
            double lat, double lon, TargetType targetType) {
        return tideFactDeriver.derive(locationId, eventTime, tideTypes, lat, lon, targetType)
                .map(d -> new TideContext(toSnapshot(d), d.widenedAligned(), d.tideGood()));
    }

    /**
     * Loads one tide snapshot for the coastal locations among the given ones over the dates' window.
     *
     * @param locations the candidates' locations (inland ones are skipped)
     * @param dates     the candidates' dates, any order
     * @return the snapshot
     */
    TideExtremeSnapshot snapshotFor(Collection<LocationEntity> locations, Collection<LocalDate> dates) {
        List<Long> ids = locations.stream()
                .filter(l -> l.getTideType() != null && !l.getTideType().isEmpty())
                .map(LocationEntity::getId)
                .filter(Objects::nonNull)
                .distinct()
                .toList();
        return tideService.snapshotFor(ids, dates);
    }

    /**
     * Maps a {@link TideDerivation} to the scoring path's {@link TideSnapshot}, collapsing the two
     * statistical height booleans into {@link TideDerivation#statisticalSize()} and dropping the
     * widened-alignment flag (which the snapshot does not carry — it lives on {@link TideContext}).
     *
     * @param d the derived tide facts
     * @return the equivalent tide snapshot
     */
    private TideSnapshot toSnapshot(TideDerivation d) {
        return new TideSnapshot(
                d.tideState(),
                d.nextHighTideTime(),
                d.nextHighTideHeightMetres(),
                d.nextLowTideTime(),
                d.nextLowTideHeightMetres(),
                d.tideAligned(),
                d.nearestHighTideTime(),
                d.nearestLowTideTime(),
                d.lunarTideType(),
                d.lunarPhase(),
                d.moonAtPerigee(),
                d.statisticalSize());
    }

    /**
     * Returns a copy of {@code base} with storm surge data, or {@code base} unchanged when the location is not
     * coastal, has no tide data, a required field is missing, or the calculation fails.
     *
     * @param base             atmospheric data with the tide snapshot already populated
     * @param coastalParams    per-location coastal parameters
     * @param locationId       the location database ID for tide stats lookup
     * @param locationName     location name for logging
     * @param forecastResponse the raw Open-Meteo forecast response for high-tide time extraction
     * @return a new {@link AtmosphericData} with surge data populated where applicable
     */
    AtmosphericData withStormSurge(AtmosphericData base, CoastalParameters coastalParams, Long locationId,
            String locationName, OpenMeteoForecastResponse forecastResponse) {
        if (!surgeApplies(base, coastalParams, forecastResponse)) {
            return base;
        }
        try {
            return surgeFor(base, coastalParams, locationId, locationName, forecastResponse);
        } catch (Exception e) {
            LOG.warn("Surge calculation failed for {} — continuing without surge: {}",
                    locationName, e.getMessage());
            return base;
        }
    }

    /** Whether the slot is a coastal tidal one with a next high tide and a forecast to read the weather from. */
    private static boolean surgeApplies(AtmosphericData base, CoastalParameters coastalParams,
            OpenMeteoForecastResponse forecastResponse) {
        return coastalParams.isCoastalTidal() && base.tide() != null
                && base.tide().nextHighTideTime() != null
                && base.tide().nextHighTideHeightMetres() != null
                && forecastResponse != null;
    }

    private AtmosphericData surgeFor(AtmosphericData base, CoastalParameters coastalParams, Long locationId,
            String locationName, OpenMeteoForecastResponse forecastResponse) {
        LocalDateTime highTideTime = base.tide().nextHighTideTime();
        HighTideWeather weather = weatherAtHighTide(forecastResponse.getHourly(), highTideTime);
        if (!weather.complete()) {
            LOG.debug("Surge skipped for {}: missing weather at high-tide time {}", locationName,
                    highTideTime);
            return base;
        }

        // Whether the water itself is big here, by height: not the lunar spring/king label
        boolean bigWater = isBigWater(locationId, base.tide().nextHighTideHeightMetres());

        // Calculate astronomical tidal range
        double highTide = base.tide().nextHighTideHeightMetres().doubleValue();
        double lowTide = base.tide().nextLowTideHeightMetres() != null
                ? base.tide().nextLowTideHeightMetres().doubleValue() : 0.0;
        double astronomicalRange = highTide - lowTide;

        var result = weatherAugmentedTideService.augment(
                weather.pressure(), weather.windSpeed(), weather.windDir(), coastalParams, bigWater,
                astronomicalRange, highTide);

        surgeCalibrationLogger.logPrediction(locationId, locationName,
                highTideTime.toInstant(ZoneOffset.UTC), result.surgeBreakdown());

        return base.withSurge(result.surgeBreakdown(), result.adjustedRangeMetres(),
                astronomicalRange);
    }

    /**
     * Reads the hourly pressure, wind speed and wind direction at the slot nearest the high tide.
     *
     * <p>The parameter is named {@code h} on purpose: a {@code null} hourly block throws an NPE whose message
     * names it, and that message is logged by {@link #withStormSurge}.
     */
    private static HighTideWeather weatherAtHighTide(OpenMeteoForecastResponse.Hourly h,
            LocalDateTime highTideTime) {
        List<String> times = h.getTime();
        int idx = TimeSlotUtils.findNearestIndex(times, highTideTime);

        // pressure_msl, NOT surface_pressure. The inverse-barometer term measures departure
        // from STANDARD_PRESSURE_HPA (1013.25), which is a MEAN-SEA-LEVEL reference, while
        // surface_pressure is reduced to the grid cell's own elevation — so an elevated coastal
        // cell reported a permanently low pressure and the model read it as a standing surge of
        // roughly +0.04 to +0.06 m that no weather caused. Small, but it sits right at
        // SIGNIFICANCE_THRESHOLD_M (0.05), so it could carry a calm day over the gate on its
        // own. Changed here and in SurgeCurveService together: the chip and the curve must run
        // one function over one field, or the pill contradicts itself.
        Double pressure = valueAt(h.getPressureMsl(), idx);
        Double windSpeed = valueAt(h.getWindSpeed10m(), idx);
        Integer windDir = valueAt(h.getWindDirection10m(), idx);
        return new HighTideWeather(pressure, windSpeed, windDir);
    }

    /** The list's element at {@code idx}, or {@code null} when the list is absent or too short. */
    private static <T> T valueAt(List<T> values, int idx) {
        return values != null && idx < values.size() ? values.get(idx) : null;
    }

    /**
     * Whether the predicted high tide is big water for this location: above its P95 high, or above
     * its spring-tide threshold. A height test only; it says nothing about the lunar tide type.
     *
     * @param locationId     the location database ID
     * @param highTideHeight the predicted next high tide height
     * @return true when the height exceeds either threshold; false without tide statistics
     */
    private boolean isBigWater(Long locationId, BigDecimal highTideHeight) {
        Optional<TideStats> statsOpt = tideService.getTideStats(locationId);
        if (statsOpt.isEmpty() || highTideHeight == null) {
            return false;
        }
        TideStats stats = statsOpt.get();
        return exceeds(highTideHeight, stats.p95HighMetres())
                || exceeds(highTideHeight, stats.springTideThreshold());
    }

    private static boolean exceeds(BigDecimal height, BigDecimal threshold) {
        return threshold != null && height.compareTo(threshold) > 0;
    }
}
