package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CloudApproachData;
import com.gregochr.goldenhour.model.CloudPointCache;

import java.time.LocalDateTime;

/**
 * The Open-Meteo cloud half of {@link ForecastDataAugmentor}: the directional cloud strip data and the cloud
 * approach risk data, each read from a pre-fetched {@link CloudPointCache} when one is given and fetched live
 * otherwise.
 *
 * <p>A plain class the augmentor constructs from the client it already holds, so no bean and no constructor
 * injection changes.
 */
final class CloudAugmentation {

    private final OpenMeteoService openMeteoService;

    /**
     * Creates the cloud enrichment over the augmentor's Open-Meteo client.
     *
     * @param openMeteoService retrieves directional cloud data and cloud approach data
     */
    CloudAugmentation(OpenMeteoService openMeteoService) {
        this.openMeteoService = openMeteoService;
    }

    /**
     * Returns a copy of {@code base} with directional cloud data, or {@code base} when none came back.
     *
     * @param base         atmospheric data without directional cloud fields
     * @param lat          observer latitude
     * @param lon          observer longitude
     * @param solarAzimuth compass bearing of the sun
     * @param eventTime    UTC time of the solar event
     * @param jobRun       the parent job run for metrics tracking, or {@code null}
     * @param cloudCache   pre-fetched cloud cache, or {@code null} to fetch per-evaluation
     * @return a new {@link AtmosphericData} with directional cloud populated where available
     */
    AtmosphericData withDirectionalCloud(AtmosphericData base, double lat, double lon, int solarAzimuth,
            LocalDateTime eventTime, JobRunEntity jobRun, CloudPointCache cloudCache) {
        var directional = (cloudCache != null && cloudCache.size() > 0)
                ? openMeteoService.fetchDirectionalCloudDataFromCache(
                        lat, lon, solarAzimuth, eventTime, base.targetType(), cloudCache)
                : openMeteoService.fetchDirectionalCloudData(
                        lat, lon, solarAzimuth, eventTime, base.targetType(), jobRun);
        return directional != null ? base.withDirectionalCloud(directional) : base;
    }

    /**
     * Returns a copy of {@code base} with cloud approach risk data, or {@code base} when the data has no
     * weather or none came back.
     *
     * @param base        atmospheric data to augment
     * @param point       the observer position, sun bearing and UTC solar event time
     * @param currentTime current UTC time
     * @param jobRun      the parent job run for metrics tracking, or {@code null}
     * @param cloudCache  pre-fetched cloud cache, or {@code null} to fetch per-evaluation
     * @return a new {@link AtmosphericData} with cloud approach data populated where available
     */
    AtmosphericData withCloudApproach(AtmosphericData base, ForecastDataAugmentor.SolarPoint point,
            LocalDateTime currentTime, JobRunEntity jobRun, CloudPointCache cloudCache) {
        if (base.weather() == null) {
            return base;
        }
        double lat = point.lat();
        double lon = point.lon();
        int solarAzimuth = point.solarAzimuth();
        LocalDateTime eventTime = point.eventTime();
        CloudApproachData approach;
        if (cloudCache != null && cloudCache.size() > 0) {
            approach = openMeteoService.fetchCloudApproachDataFromCache(
                    lat, lon, solarAzimuth, eventTime, currentTime, base.targetType(),
                    base.weather().windDirectionDegrees(),
                    base.weather().windSpeedMs().doubleValue(), cloudCache);
        } else {
            approach = openMeteoService.fetchCloudApproachData(
                    lat, lon, solarAzimuth, eventTime, currentTime, base.targetType(),
                    base.weather().windDirectionDegrees(),
                    base.weather().windSpeedMs().doubleValue(), jobRun);
        }
        return approach != null ? base.withCloudApproach(approach) : base;
    }
}
