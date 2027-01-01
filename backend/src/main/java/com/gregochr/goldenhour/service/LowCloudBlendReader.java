package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BlendedCloud;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.model.SolarCloudTrend;
import com.gregochr.goldenhour.model.UpwindCloudSample;
import com.gregochr.goldenhour.util.TimeSlotUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/**
 * Reads the blended low cloud for a slot from a {@link CloudPointCache}, with the geometry and the
 * hour selection {@link CloudPointCacheReader} uses for today's figures, so the two can never read
 * different hours. Never throws.
 */
final class LowCloudBlendReader {

    private static final Logger LOG = LoggerFactory.getLogger(LowCloudBlendReader.class);

    private LowCloudBlendReader() {
    }

    /**
     * Reads the blend for one slot.
     *
     * @param cache       the cycle's cloud cache
     * @param query       the observer, sun, event time, wind and "now" the upwind point is read with
     * @return empty when any cone point, the far point or any trend hour has no blend
     */
    static Optional<BlendedCloud> read(CloudPointCache cache, DirectionalCloudFetcher.ApproachQuery query) {
        try {
            List<double[]> points = DirectionalSamplingGeometry.computeDirectionalCloudPoints(
                    query.lat(), query.lon(), query.solarAzimuthDeg());
            List<Cell> cone = new ArrayList<>();
            for (int i = 0; i < DirectionalSamplingGeometry.SOLAR_CONE_POINT_COUNT; i++) {
                cone.add(cell(cache, points.get(i), query));
            }
            Cell far = cell(cache, points.get(DirectionalSamplingGeometry.FAR_SOLAR_POINT_INDEX), query);
            if (far == null || cone.contains(null)) {
                return Optional.empty();
            }
            Integer coneBlend = coneAt(cone, 0);
            Integer farBlend = far.blendAt(far.eventIndex());
            SolarCloudTrend trend = trend(cone, query.solarEventTime(), query.targetType());
            if (coneBlend == null || farBlend == null || trend == null) {
                return Optional.empty();
            }
            return Optional.of(new BlendedCloud(LowCloudBlend.viaConeTable(coneBlend),
                    LowCloudBlend.viaFarTable(farBlend), trend, upwind(cache, query)));
        } catch (Exception e) {
            LOG.warn("Low-cloud blend could not be read, none recorded: {}", e.getMessage());
            return Optional.empty();
        }
    }

    /** A cached point with a blend series, or null when it is masked, uncached or has none. */
    private static Cell cell(CloudPointCache cache, double[] point,
            DirectionalCloudFetcher.ApproachQuery query) {
        if (!LowCloudBlend.hasBlend(point[0], point[1])) {
            return null;
        }
        OpenMeteoForecastResponse response = cache.get(point[0], point[1]);
        if (response == null || response.getHourly() == null
                || response.getHourly().getBlendLowCloud() == null) {
            return null;
        }
        return new Cell(response, TimeSlotUtils.findBestIndex(response.getHourly().getTime(),
                query.solarEventTime(), query.targetType()));
    }

    /** The raw cone blend {@code hoursBefore} the event slot, or null if any point lacks it. */
    private static Integer coneAt(List<Cell> cone, int hoursBefore) {
        Integer[] values = new Integer[DirectionalSamplingGeometry.SOLAR_CONE_POINT_COUNT];
        for (int i = 0; i < values.length; i++) {
            values[i] = cone.get(i).blendAt(cone.get(i).eventIndex() - hoursBefore);
            if (values[i] == null) {
                return null;
            }
        }
        return LowCloudBlend.coneMean(values[0], values[1], values[2]);
    }

    /** Today's cone trend with each hour's low cloud replaced by the blend, or null if an hour lacks it. */
    private static SolarCloudTrend trend(List<Cell> cone, LocalDateTime eventTime, TargetType targetType) {
        List<SolarCloudTrend> perPoint = cone.stream()
                .map(c -> OpenMeteoResponseParser.extractSolarTrend(c.response(), eventTime, targetType))
                .toList();
        if (perPoint.contains(null)) {
            return null;
        }
        List<SolarCloudTrend.SolarCloudSlot> slots = new ArrayList<>();
        for (SolarCloudTrend.SolarCloudSlot slot : SolarCloudTrend.average(perPoint).slots()) {
            Integer blend = coneAt(cone, slot.hoursBeforeEvent());
            if (blend == null) {
                return null;
            }
            slots.add(new SolarCloudTrend.SolarCloudSlot(slot.hoursBeforeEvent(),
                    LowCloudBlend.viaConeTable(blend), slot.midCloudPercent(), slot.highCloudPercent()));
        }
        return new SolarCloudTrend(slots);
    }

    /** The blended upwind sample, or null when there is no upwind point or it lacks a blend. */
    private static UpwindCloudSample upwind(CloudPointCache cache, DirectionalCloudFetcher.ApproachQuery query) {
        try {
            double[] point = DirectionalSamplingGeometry.computeUpwindPoint(query.lat(), query.lon(),
                    query.windFromDeg(), query.windSpeedMs(), query.currentTime(), query.solarEventTime());
            Cell cell = point == null ? null : cell(cache, point, query);
            if (cell == null) {
                return null;
            }
            Integer now = cell.blendAt(OpenMeteoResponseParser.findNearestIndex(
                    cell.response().getHourly().getTime(), query.currentTime()));
            Integer atEvent = cell.blendAt(cell.eventIndex());
            if (now == null || atEvent == null) {
                return null;
            }
            long seconds = Duration.between(query.currentTime(), query.solarEventTime()).getSeconds();
            double metres = Math.min(query.windSpeedMs() * seconds,
                    DirectionalSamplingGeometry.MAX_UPWIND_DISTANCE_M);
            return new UpwindCloudSample((int) (metres / 1000), query.windFromDeg(),
                    LowCloudBlend.viaFarTable(now), LowCloudBlend.viaFarTable(atEvent));
        } catch (Exception e) {
            LOG.warn("Blended upwind sample could not be read: {}", e.getMessage());
            return null;
        }
    }

    /** One cached point and the index of its event hour. */
    private record Cell(OpenMeteoForecastResponse response, int eventIndex) {

        Integer blendAt(int index) {
            return OpenMeteoResponseParser.integerAt(response.getHourly().getBlendLowCloud(), index);
        }
    }
}
