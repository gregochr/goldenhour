package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.LowCloudBlendSettings;
import com.gregochr.goldenhour.model.OpenMeteoAirQualityResponse;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.model.PrefetchCall;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Consumer;
import java.util.function.Supplier;

/**
 * The batch pre-fetches {@link OpenMeteoService} offers a run: the resilient weather pre-fetch (forecast and
 * air quality for every location not already held) and the cloud pre-fetch (cloud-only grid cells, then the far points'
 * pressure levels). Every Open-Meteo call is reported to the caller's sink as a {@link PrefetchCall}.
 *
 * <p>Extracted from {@code OpenMeteoService}; behaviour, call order and log text are unchanged, and it logs
 * under the service's logger name so log filters keep matching.
 */
final class OpenMeteoPrefetcher {

    private static final Logger LOG = LoggerFactory.getLogger(OpenMeteoService.class);

    private final OpenMeteoClient openMeteoClient;

    private final Supplier<LowCloudBlendSettings> blendSettings;

    /**
     * Creates a prefetcher over the client.
     *
     * @param openMeteoClient resilient client for Open-Meteo API calls
     * @param blendSettings   says, at each pre-fetch, whether to ask for the four-model blend
     */
    OpenMeteoPrefetcher(OpenMeteoClient openMeteoClient, Supplier<LowCloudBlendSettings> blendSettings) {
        this.openMeteoClient = openMeteoClient;
        this.blendSettings = blendSettings;
    }

    /** One Open-Meteo call that threw before the client recorded a chunk for it. */
    private record FailedCall(ServiceName service, String label, int requested, LocalDateTime calledAt) {
    }

    /**
     * Resilient weather pre-fetch: briefing-grade chunk retry and isolation, partial results, and one
     * call-level failure row for a call that fails before the client method body runs.
     *
     * @param coords         list of unique [lat, lon] pairs
     * @param heldAirQuality coordinate key to an air-quality response still current, not asked for again
     * @param sink           receives the Open-Meteo calls made
     * @return map from coordinate key to the paired responses; may be smaller than the input
     */
    Map<String, WeatherExtractionResult> weatherBatchResilient(List<double[]> coords,
            Map<String, OpenMeteoAirQualityResponse> heldAirQuality, Consumer<PrefetchCall> sink) {
        if (coords.isEmpty()) {
            LOG.info("Open-Meteo resilient batch prefetch: 0 locations — skipping");
            return Map.of();
        }
        LOG.info("Open-Meteo resilient batch prefetch: {} unique locations", coords.size());
        long startMs = System.currentTimeMillis();

        List<OpenMeteoForecastResponse> forecasts;

        Set<ServiceName> recorded = EnumSet.noneOf(ServiceName.class);
        Consumer<PrefetchCall> tracking = call -> {
            recorded.add(call.service());
            sink.accept(call);
        };

        LocalDateTime forecastCalledAt = LocalDateTime.now(ZoneOffset.UTC);
        try {
            forecasts = openMeteoClient.fetchForecastBriefingBatch(coords, tracking);
        } catch (Exception e) {
            long durationMs = System.currentTimeMillis() - startMs;
            LOG.error("Open-Meteo resilient batch: forecast call failed entirely ({}ms): {}",
                    durationMs, e.getMessage());
            recordCallLevelFailure(sink, recorded, new FailedCall(ServiceName.OPEN_METEO_FORECAST,
                    "batch-prefetch forecast", coords.size(), forecastCalledAt), durationMs, e);
            return Map.of();
        }

        List<OpenMeteoAirQualityResponse> airQualities =
                airQualityFor(coords, heldAirQuality, new CallSinks(sink, tracking, recorded));

        openMeteoClient.logUsageToday();
        Map<String, WeatherExtractionResult> cache = new LinkedHashMap<>();
        int nullCount = 0;
        for (int i = 0; i < coords.size(); i++) {
            if (forecasts.get(i) == null) {
                nullCount++;
                continue;
            }
            String key = OpenMeteoService.coordKey(coords.get(i)[0], coords.get(i)[1]);
            cache.put(key, new WeatherExtractionResult(null, forecasts.get(i),
                    airQualities.get(i)));
        }

        long durationMs = System.currentTimeMillis() - startMs;
        LOG.info("Open-Meteo resilient batch prefetch: {}/{} locations succeeded in {}ms "
                        + "({} missing due to chunk failure)",
                cache.size(), coords.size(), durationMs, nullCount);

        return cache;
    }

    /** The caller's sink, the one handed to the client, and the services the latter has reported. */
    private record CallSinks(Consumer<PrefetchCall> caller, Consumer<PrefetchCall> client,
            Set<ServiceName> recorded) {
    }

    /**
     * The air quality for {@code coords}, by position: the held response where there is one, else what the
     * client returns for the rest (none are asked for when all are held). A failed call leaves the unheld
     * positions {@code null}.
     */
    private List<OpenMeteoAirQualityResponse> airQualityFor(List<double[]> coords,
            Map<String, OpenMeteoAirQualityResponse> held, CallSinks sinks) {
        List<OpenMeteoAirQualityResponse> merged = new ArrayList<>(coords.size());
        List<double[]> missing = new ArrayList<>();
        List<Integer> missingAt = new ArrayList<>();
        for (int i = 0; i < coords.size(); i++) {
            OpenMeteoAirQualityResponse kept =
                    held.get(OpenMeteoService.coordKey(coords.get(i)[0], coords.get(i)[1]));
            merged.add(kept);
            if (kept == null) {
                missing.add(coords.get(i));
                missingAt.add(i);
            }
        }
        if (missing.isEmpty()) {
            return merged;
        }
        long startMs = System.currentTimeMillis();
        LocalDateTime calledAt = LocalDateTime.now(ZoneOffset.UTC);
        try {
            List<OpenMeteoAirQualityResponse> fetched =
                    openMeteoClient.fetchAirQualityBatchResilient(missing, sinks.client());
            for (int j = 0; j < missingAt.size(); j++) {
                merged.set(missingAt.get(j), fetched.get(j));
            }
        } catch (Exception e) {
            recordCallLevelFailure(sinks.caller(), sinks.recorded(), new FailedCall(
                    ServiceName.OPEN_METEO_AIR_QUALITY, "batch-prefetch air-quality", missing.size(), calledAt),
                    System.currentTimeMillis() - startMs, e);
            LOG.warn("Open-Meteo resilient batch: air quality call failed — continuing "
                    + "without AQ data: {}", e.getMessage());
        }
        return merged;
    }

    /**
     * Records one call-level failure row for a service whose client call threw without the client
     * recording any chunk (a circuit-breaker or rate-limiter rejection, which fail before the method
     * body runs). Does nothing when the client already recorded a row for that service. Never throws.
     */
    private void recordCallLevelFailure(Consumer<PrefetchCall> sink, Set<ServiceName> recorded,
            FailedCall call, long durationMs, Exception e) {
        if (recorded.contains(call.service())) {
            return;
        }
        try {
            String message = OpenMeteoFailures.describe(e);
            sink.accept(new PrefetchCall(call.service(), call.label(), call.requested(), 0, call.calledAt(),
                    durationMs, OpenMeteoFailures.callStatusCode(e, message), false, message, 1));
        } catch (RuntimeException sinkFailure) {
            LOG.warn("Open-Meteo pre-fetch call could not be recorded: {}", sinkFailure.getMessage());
        }
    }

    /** The unique grid cells of a coordinate list: their keys and the first coordinate seen for each. */
    private record GridCells(List<String> keys, List<double[]> coords) {

        static GridCells of(List<double[]> raw) {
            Map<String, double[]> uniqueByGrid = new LinkedHashMap<>();
            for (double[] coord : raw) {
                uniqueByGrid.putIfAbsent(CloudPointCache.gridKey(coord[0], coord[1]), coord);
            }
            return new GridCells(new ArrayList<>(uniqueByGrid.keySet()), new ArrayList<>(uniqueByGrid.values()));
        }

        /** Grid key to response for every cell the client answered, in cell order; a null answer is left out. */
        Map<String, OpenMeteoForecastResponse> answered(List<OpenMeteoForecastResponse> responses) {
            Map<String, OpenMeteoForecastResponse> cells = new LinkedHashMap<>();
            for (int i = 0; i < keys.size(); i++) {
                if (responses.get(i) != null) {
                    cells.put(keys.get(i), responses.get(i));
                }
            }
            return cells;
        }
    }

    /** One pre-fetch call's identity and clock: its row label, how many cells it asked for, when it started. */
    private record CallClock(String label, int requested, LocalDateTime calledAt, long startMs) {

        static CallClock start(String label, int requested) {
            long startMs = System.currentTimeMillis();
            return new CallClock(label, requested, LocalDateTime.now(ZoneOffset.UTC), startMs);
        }

        CallClock resized(String newLabel, int newRequested) {
            return new CallClock(newLabel, newRequested, calledAt, startMs);
        }

        long elapsedMs() {
            return System.currentTimeMillis() - startMs;
        }

        /** The row for a call that returned {@code returned} of the cells asked for; partial is not a clean 200. */
        PrefetchCall answered(int returned, long durationMs, String shortfall) {
            boolean complete = returned == requested;
            return new PrefetchCall(ServiceName.OPEN_METEO_FORECAST, label, requested, returned, calledAt,
                    durationMs, complete ? 200 : null, complete, complete ? null : shortfall, 1);
        }

        /** The row for a call that threw. */
        PrefetchCall failed(Exception e, long durationMs) {
            String message = OpenMeteoFailures.describe(e);
            return new PrefetchCall(ServiceName.OPEN_METEO_FORECAST, label, requested, 0, calledAt, durationMs,
                    OpenMeteoFailures.callStatusCode(e, message), false, message, 1);
        }
    }

    /**
     * Batch pre-fetches cloud-only data, then pressure-level cloud at the far points. The cloud fetch fails
     * as a whole (no pressure-level request, empty cache); the pressure-level call is best effort.
     *
     * @param allCoords raw [lat, lon] pairs (may contain duplicates)
     * @param farCoords the far-solar [lat, lon] points (may contain duplicates, may be empty)
     * @param sink      receives one call-level row for the cloud fetch and one for the pressure-level
     *                  fetch, or {@code null} to record nothing
     * @return a cache of cloud-only responses keyed by grid cell, with pressure levels attached
     */
    CloudPointCache cloudBatch(List<double[]> allCoords, List<double[]> farCoords, Consumer<PrefetchCall> sink) {
        Consumer<PrefetchCall> out = sink != null ? sink : call -> { };
        GridCells cells = GridCells.of(allCoords);

        LOG.info("Cloud batch prefetch: {} raw points -> {} unique grid cells",
                allCoords.size(), cells.coords().size());

        if (cells.coords().isEmpty()) {
            return new CloudPointCache(Map.of());
        }

        CallClock clock = CallClock.start("batch-prefetch cloud points (" + cells.coords().size() + ")",
                cells.coords().size());
        try {
            Map<String, OpenMeteoForecastResponse> cacheMap = cells.answered(fetchCloud(cells.coords()));
            reportCloudAnswer(clock, cacheMap.size(), out);
            return new CloudPointCache(cacheMap, pressureLevels(farCoords, out));
        } catch (Exception e) {
            long durationMs = clock.elapsedMs();
            LOG.warn("Cloud batch prefetch failed ({}ms), directional cloud will be unavailable: {}",
                    durationMs, e.getMessage());
            recordSafely(out, clock.failed(e, durationMs));
            return new CloudPointCache(Map.of());
        }
    }

    /** Today's cloud-only request, or the four-model one when either blend setting needs it. */
    private List<OpenMeteoForecastResponse> fetchCloud(List<double[]> coords) {
        return blendSettings.get().isRequestingBlend()
                ? openMeteoClient.fetchBlendedCloudBatch(coords)
                : openMeteoClient.fetchCloudOnlyBatch(coords);
    }

    /** Logs how many grid cells the cloud call filled and hands its row to the sink. */
    private void reportCloudAnswer(CallClock clock, int populated, Consumer<PrefetchCall> out) {
        int nullCount = clock.requested() - populated;
        long durationMs = clock.elapsedMs();
        LOG.info("Cloud batch prefetch complete: {}/{} grid cells populated in {}ms (1 API call)",
                populated, clock.requested(), durationMs);
        if (nullCount > 0) {
            LOG.warn("Cloud batch: {} grid cell(s) missing due to chunk failure — "
                    + "affected locations will fall back to cached data", nullCount);
        }
        // fetchForecastBatchInternal swallows chunk failures, so a "successful" return can be
        // partial: the row says so rather than claiming a clean 200.
        recordSafely(out, clock.answered(populated, durationMs,
                "cloud: " + populated + "/" + clock.requested() + " points returned"));
    }

    /**
     * Best-effort pressure-level cloud fetch for the far points. Never throws.
     *
     * @param farCoords far-solar [lat, lon] points (may be null or empty)
     * @param sink      receives one call-level row
     * @return grid key to pressure-level response; empty on any failure
     */
    private Map<String, OpenMeteoForecastResponse> pressureLevels(List<double[]> farCoords,
            Consumer<PrefetchCall> sink) {
        if (farCoords == null || farCoords.isEmpty()) {
            return Map.of();
        }
        CallClock clock = CallClock.start(pressureLabel(farCoords.size()), farCoords.size());
        try {
            GridCells cells = GridCells.of(farCoords);
            clock = clock.resized(pressureLabel(cells.coords().size()), cells.coords().size());
            Map<String, OpenMeteoForecastResponse> levels =
                    cells.answered(openMeteoClient.fetchPressureLevelCloudBatch(cells.coords()));
            long durationMs = clock.elapsedMs();
            LOG.info("Pressure-level cloud prefetch: {}/{} far cells populated in {}ms",
                    levels.size(), clock.requested(), durationMs);
            recordSafely(sink, clock.answered(levels.size(), durationMs,
                    "pressure levels: " + levels.size() + "/" + clock.requested() + " cells returned"));
            return levels;
        } catch (Exception e) {
            long durationMs = clock.elapsedMs();
            LOG.warn("Pressure-level cloud prefetch failed ({}ms), no levels recorded: {}",
                    durationMs, e.getMessage());
            recordSafely(sink, clock.failed(e, durationMs));
            return Map.of();
        }
    }

    private static String pressureLabel(int cells) {
        return "batch-prefetch pressure levels (" + cells + ")";
    }

    /** Hands a call to the sink; a faulty sink must never change what the pre-fetch returns. */
    private void recordSafely(Consumer<PrefetchCall> sink, PrefetchCall call) {
        try {
            sink.accept(call);
        } catch (RuntimeException sinkFailure) {
            LOG.warn("Open-Meteo pre-fetch call could not be recorded: {}", sinkFailure.getMessage());
        }
    }
}
