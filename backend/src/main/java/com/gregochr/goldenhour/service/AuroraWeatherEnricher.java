package com.gregochr.goldenhour.service;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Fetches current weather conditions from Open-Meteo for aurora-eligible locations.
 *
 * <p>Used by {@link BriefingAuroraSummaryBuilder} to enrich aurora cells with temperature,
 * wind speed, and weather code alongside the existing cloud triage data. A briefing build first reads the
 * forecasts it already holds ({@link #fromForecasts}); only the cells it lacks are requested.
 */
@Service
public class AuroraWeatherEnricher {

    private static final Logger LOG = LoggerFactory.getLogger(AuroraWeatherEnricher.class);

    private static final String HOURLY_PARAMS = "cloud_cover,temperature_2m,wind_speed_10m,weather_code";
    private static final int HOURLY_VARIABLES = HOURLY_PARAMS.split(",").length;
    private static final int FORECAST_DAYS = 3;

    private final RestClient restClient;
    private final OpenMeteoClient openMeteoClient;
    private final OpenMeteoUsage usage;

    /**
     * Constructs the enricher with a shared REST client.
     *
     * @param restClient      shared HTTP client for Open-Meteo calls
     * @param openMeteoClient the client whose cool-off this enricher respects
     * @param usage           the per-UTC-day weighted call counter
     */
    public AuroraWeatherEnricher(RestClient restClient, OpenMeteoClient openMeteoClient,
            OpenMeteoUsage usage) {
        this.restClient = restClient;
        this.openMeteoClient = openMeteoClient;
        this.usage = usage;
    }

    /**
     * Reads weather conditions from forecasts already held, sending nothing.
     *
     * <p>A place is answered only when its cell's forecast covers the target hour in all four variables with a
     * cloud figure there; any other place is left out, for {@link #fetchWeather} to ask for.
     *
     * @param locations  aurora-eligible locations to enrich
     * @param targetHour UTC hour to sample
     * @param heldByCell forecasts by {@link RecentForecastCache#cellKey}
     * @return map from location ID to weather data for the places the held forecasts answer
     */
    public static Map<Long, AuroraWeather> fromForecasts(List<LocationEntity> locations,
            ZonedDateTime targetHour, Map<String, OpenMeteoForecastResponse> heldByCell) {
        Map<Long, AuroraWeather> result = new HashMap<>();
        String targetTimeStr = hourKey(targetHour);
        for (LocationEntity loc : locations) {
            AuroraWeather weather = heldAtHour(heldByCell.get(RecentForecastCache.cellKey(loc)), targetTimeStr);
            if (weather != null) {
                result.put(loc.getId(), weather);
            }
        }
        return result;
    }

    /**
     * Fetches weather conditions for each location at the target hour, one request per grid cell
     * ({@link RecentForecastCache#cellKey}), at the first location's coordinates, shared by every
     * location in the cell.
     *
     * @param locations  aurora-eligible locations to enrich
     * @param targetHour UTC hour to sample (e.g. current hour for tonight, ~midnight tomorrow)
     * @return map from location ID to weather data; missing entries indicate fetch failure, and the map is
     *         empty while Open-Meteo is cooling off (nothing is sent)
     */
    public Map<Long, AuroraWeather> fetchWeather(List<LocationEntity> locations,
            ZonedDateTime targetHour) {
        Map<Long, AuroraWeather> result = new HashMap<>();
        String targetTimeStr = hourKey(targetHour);

        Map<String, List<LocationEntity>> cells = new LinkedHashMap<>();
        for (LocationEntity loc : locations) {
            cells.computeIfAbsent(RecentForecastCache.cellKey(loc), k -> new ArrayList<>()).add(loc);
        }
        for (List<LocationEntity> cell : cells.values()) {
            if (openMeteoClient.isCoolingOff()) {
                LOG.warn("Aurora weather fetch stopped: Open-Meteo is cooling off, {} location(s) not fetched",
                        locations.size() - result.size());
                break;
            }
            AuroraWeather weather = fetchAt(cell.getFirst(), targetTimeStr);
            if (weather != null) {
                for (LocationEntity loc : cell) {
                    result.put(loc.getId(), weather);
                }
            }
        }
        usage.logToday();
        return result;
    }

    /** One counted request at a location's coordinates; null when it fails or lacks the hour. */
    private AuroraWeather fetchAt(LocationEntity loc, String targetTimeStr) {
        usage.record(1, HOURLY_VARIABLES, FORECAST_DAYS);
        try {
            WeatherResponse response = restClient.get()
                    .uri(uriBuilder -> uriBuilder
                            .scheme("https")
                            .host("api.open-meteo.com")
                            .path("/v1/forecast")
                            .queryParam("latitude", loc.getLat())
                            .queryParam("longitude", loc.getLon())
                            .queryParam("hourly", HOURLY_PARAMS)
                            .queryParam("wind_speed_unit", "ms")
                            .queryParam("timezone", "UTC")
                            .queryParam("forecast_days", FORECAST_DAYS)
                            .build())
                    .retrieve()
                    .body(WeatherResponse.class);

            if (response != null && response.hourly() != null) {
                return extractAtHour(response.hourly(), targetTimeStr);
            }
        } catch (RestClientException e) {
            LOG.debug("Aurora weather fetch failed for {}: {}", loc.getName(), e.getMessage());
        }
        return null;
    }

    private static String hourKey(ZonedDateTime targetHour) {
        return targetHour.truncatedTo(ChronoUnit.HOURS)
                .format(DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm"));
    }

    /** The held forecast's values at the hour, or null when it cannot answer all four variables. */
    private static AuroraWeather heldAtHour(OpenMeteoForecastResponse forecast, String targetTimeStr) {
        if (forecast == null || forecast.getHourly() == null || forecast.getHourly().getTime() == null) {
            return null;
        }
        OpenMeteoForecastResponse.Hourly hourly = forecast.getHourly();
        int idx = hourly.getTime().indexOf(targetTimeStr);
        if (idx < 0 || !reaches(hourly.getCloudCover(), idx) || !reaches(hourly.getTemperature2m(), idx)
                || !reaches(hourly.getWindSpeed10m(), idx) || !reaches(hourly.getWeatherCode(), idx)
                || hourly.getCloudCover().get(idx) == null) {
            return null;
        }
        return new AuroraWeather(hourly.getCloudCover().get(idx), hourly.getTemperature2m().get(idx),
                hourly.getWindSpeed10m().get(idx), hourly.getWeatherCode().get(idx));
    }

    private static boolean reaches(List<?> list, int idx) {
        return list != null && idx < list.size();
    }

    /**
     * Extracts weather values at the target hour from the hourly arrays.
     */
    private AuroraWeather extractAtHour(HourlyData hourly, String targetTimeStr) {
        if (hourly.time() == null) {
            return null;
        }
        int idx = hourly.time().indexOf(targetTimeStr);
        if (idx < 0) {
            return null;
        }
        Integer cloud = safeGet(hourly.cloudCover(), idx);
        Double temp = safeGetDouble(hourly.temperature2m(), idx);
        Double wind = safeGetDouble(hourly.windSpeed10m(), idx);
        Integer code = safeGet(hourly.weatherCode(), idx);
        return new AuroraWeather(
                cloud != null ? cloud : 50,
                temp, wind, code);
    }

    private static Integer safeGet(List<Integer> list, int idx) {
        return list != null && idx < list.size() ? list.get(idx) : null;
    }

    private static Double safeGetDouble(List<Double> list, int idx) {
        return list != null && idx < list.size() ? list.get(idx) : null;
    }

    /**
     * Weather conditions at a single aurora location.
     *
     * @param cloudPercent       cloud cover 0–100
     * @param temperatureCelsius temperature in °C, or {@code null}
     * @param windSpeedMs        wind speed in m/s, or {@code null}
     * @param weatherCode        WMO weather code, or {@code null}
     */
    public record AuroraWeather(
            int cloudPercent,
            Double temperatureCelsius,
            Double windSpeedMs,
            Integer weatherCode) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    private record WeatherResponse(HourlyData hourly) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    private record HourlyData(
            List<String> time,
            @JsonProperty("cloud_cover") List<Integer> cloudCover,
            @JsonProperty("temperature_2m") List<Double> temperature2m,
            @JsonProperty("wind_speed_10m") List<Double> windSpeed10m,
            @JsonProperty("weather_code") List<Integer> weatherCode) {
    }
}
