package com.gregochr.goldenhour.client;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.model.AuroraViewlineResponse;
import com.gregochr.goldenhour.model.AuroraViewlineResponse.ViewlinePoint;
import com.gregochr.goldenhour.model.KpForecast;
import com.gregochr.goldenhour.model.KpReading;
import com.gregochr.goldenhour.model.OvationReading;
import com.gregochr.goldenhour.model.SpaceWeatherAlert;
import com.gregochr.goldenhour.model.SpaceWeatherData;
import com.gregochr.goldenhour.model.SolarWindReading;
import com.gregochr.goldenhour.service.aurora.AuroraViewlineRule;
import com.gregochr.goldenhour.util.LogSanitizer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.time.Clock;
import java.time.ZonedDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;

/**
 * Fetches and caches real-time space weather data from NOAA SWPC public endpoints.
 *
 * <p>All NOAA SWPC endpoints are US public domain — no API key required.
 * Each endpoint is cached independently at the appropriate TTL:
 * <ul>
 *   <li>Kp index and forecast — 15 minutes (3-hourly measurement cadence)</li>
 *   <li>OVATION aurora probability — 5 minutes (~7-minute nowcast cycle)</li>
 *   <li>Solar wind (mag + plasma) — 1 minute (1-minute satellite cadence)</li>
 *   <li>Space weather alerts — 5 minutes</li>
 * </ul>
 *
 * <p>All fetch methods fail-open: on network error or parse failure the previous
 * cached value is returned, or an empty collection if no cache exists yet. A Kp or
 * OVATION reply that parses but holds nothing is a failure too: an empty value would
 * read as a quiet sky and end an alert. So is a forecast with no block still to come.
 * Alerts may be empty (none are active), and solar wind may be (a spacecraft gap).
 *
 * <p>A kept Kp, Kp forecast, OVATION or viewline value runs out: past its keep limit
 * every read answers as on a cold start.
 */
@Component
public class NoaaSwpcClient {

    private static final Logger LOG = LoggerFactory.getLogger(NoaaSwpcClient.class);

    /**
     * Target latitude for OVATION aurora probability lookups.
     * 55°N ≈ northern England / Scottish border — representative UK aurora-visible latitude.
     */
    static final double OVATION_TARGET_LAT = 55.0;

    private static final int KP_TTL_MINUTES = 15;
    private static final int OVATION_TTL_MINUTES = 5;
    private static final int SOLAR_WIND_TTL_MINUTES = 1;

    private static final int ALERTS_TTL_MINUTES = 5;

    /*
     * How long a value is served after its fetch while newer replies fail or hold nothing. Without a
     * limit an old value could hold an alert for as long as the feed stayed bad, and raise it again.
     */

    /** The oval moves within the hour, so an older grid (and its viewline) says nothing about now. */
    static final int OVATION_KEEP_MINUTES = 60;

    /** Two 3-hour blocks: older readings no longer describe the Kp for now. */
    static final int KP_KEEP_MINUTES = 6 * 60;

    /** The forecast runs days ahead, but a day-old one has missed NOAA's revisions. */
    static final int KP_FORECAST_KEEP_MINUTES = 24 * 60;

    /**
     * Aurora probability threshold (%) for viewline extraction.
     *
     * <p>The viewline marks the southernmost latitude where aurora
     * probability meets this threshold. Set to 5% based on real-world
     * calibration — on a Kp 6 event, aurora was visibly active from
     * Northumberland (~55°N) but the 10% threshold placed the viewline
     * north of Edinburgh (~56°N), producing a false negative.
     *
     * <p>A 5% threshold represents "aurora possible from a dark sky site
     * with a clear northern horizon" — appropriate for a photography app
     * where photographers will make their own go/no-go judgement. The
     * viewline is advisory, not a guarantee.
     *
     * <p>The active: false threshold uses the same value — if nothing
     * reaches 5% anywhere in the UK longitude range, the viewline
     * is inactive.
     */
    static final int VIEWLINE_THRESHOLD = 5;

    private final RestClient restClient;
    private final AuroraProperties properties;
    private final NoaaSwpcParser parser;
    private final Clock clock;

    /** In-flight background refresh per feed (single-flight guard for the status endpoint path). */
    private final AtomicReference<CompletableFuture<Void>> kpFlight = new AtomicReference<>();
    private final AtomicReference<CompletableFuture<Void>> ovationFlight = new AtomicReference<>();
    private final AtomicReference<CompletableFuture<Void>> solarWindFlight = new AtomicReference<>();

    private volatile CachedResult<List<KpReading>> cachedKp;
    private volatile CachedResult<List<KpForecast>> cachedKpForecast;
    private volatile CachedResult<OvationReading> cachedOvation;
    private volatile CachedResult<List<SolarWindReading>> cachedSolarWind;
    private volatile CachedResult<List<SpaceWeatherAlert>> cachedAlerts;
    /** The parsed OVATION 5% contour, cached for the OVATION cadence. */
    private volatile CachedResult<AuroraViewlineResponse> cachedViewline;

    /**
     * Constructs the client with the shared HTTP client, aurora configuration, and JSON mapper.
     *
     * @param restClient shared HTTP client
     * @param properties aurora configuration (NOAA endpoint URLs)
     * @param mapper     Jackson object mapper
     * @param clock      clock backing the cache TTL checks
     */
    public NoaaSwpcClient(RestClient restClient, AuroraProperties properties,
            ObjectMapper mapper, Clock clock) {
        this.restClient = restClient;
        this.properties = properties;
        this.parser = new NoaaSwpcParser(mapper);
        this.clock = clock;
    }

    /**
     * Returns an aggregate of all NOAA SWPC data, using per-endpoint caches.
     *
     * @return aggregated space weather data
     */
    public SpaceWeatherData fetchAll() {
        return new SpaceWeatherData(
                fetchKp(),
                fetchKpForecast(),
                fetchOvation(),
                fetchSolarWind(),
                fetchAlerts());
    }

    /**
     * Returns the recent Kp readings (3-hourly cadence), cached for 15 minutes.
     *
     * @return list of Kp readings (oldest first), or empty on first-call failure
     */
    public List<KpReading> fetchKp() {
        CachedResult<List<KpReading>> cache = kept(cachedKp, KP_KEEP_MINUTES);
        if (isFresh(cache, KP_TTL_MINUTES)) {
            return cache.data();
        }
        try {
            String json = restClient.get()
                    .uri(properties.getNoaa().getKpUrl())
                    .retrieve()
                    .body(String.class);
            List<KpReading> readings = requireRows(parseKpReadings(json), "no usable Kp reading");
            cachedKp = new CachedResult<>(readings, ZonedDateTime.now(clock));
            return readings;
        } catch (Exception e) {
            LOG.warn("NOAA Kp fetch failed (retaining cached): {}", LogSanitizer.sanitize(e.getMessage()));
            return cache != null ? cache.data() : List.of();
        }
    }

    /**
     * Returns the 3-day Kp forecast (3-hourly windows), cached for 15 minutes.
     *
     * @return list of Kp forecast windows (oldest first), or empty on first-call failure
     */
    public List<KpForecast> fetchKpForecast() {
        CachedResult<List<KpForecast>> cache = kept(cachedKpForecast, KP_FORECAST_KEEP_MINUTES);
        if (isFresh(cache, KP_TTL_MINUTES)) {
            return cache.data();
        }
        try {
            String json = restClient.get()
                    .uri(properties.getNoaa().getKpForecastUrl())
                    .retrieve()
                    .body(String.class);
            List<KpForecast> forecasts = requireBlocksAhead(parseKpForecasts(json));
            cachedKpForecast = new CachedResult<>(forecasts, ZonedDateTime.now(clock));
            return forecasts;
        } catch (Exception e) {
            LOG.warn("NOAA Kp forecast fetch failed (retaining cached): {}",
                    LogSanitizer.sanitize(e.getMessage()));
            return cache != null ? cache.data() : List.of();
        }
    }

    /**
     * Kp for the status endpoint: the cached value at once, refreshed off the request thread.
     *
     * <p>Used only by {@code AuroraController}. The synchronous {@link #fetchKp()} stays what the
     * aurora state machine's poller decides on; this path may serve a value up to one refresh stale.
     * A stale (older than the 15-minute TTL) cache starts at most one background refresh; an empty
     * cache waits for the one in-flight fetch.
     *
     * @return the Kp readings (oldest first), or empty when none was ever fetched
     */
    public List<KpReading> getOrRefreshAsyncKp() {
        CachedResult<List<KpReading>> cache = kept(cachedKp, KP_KEEP_MINUTES);
        if (!isFresh(cache, KP_TTL_MINUTES)) {
            CompletableFuture<Void> flight = refreshInBackground(kpFlight, this::fetchKp);
            if (cache == null) {
                flight.join();
                cache = kept(cachedKp, KP_KEEP_MINUTES);
            }
        }
        return cache != null ? cache.data() : List.of();
    }

    /**
     * OVATION for the status endpoint: the cached value at once, refreshed off the request thread
     * (5-minute TTL); see {@link #getOrRefreshAsyncKp()}.
     *
     * @return the OVATION reading, or {@code null} when none was ever fetched
     */
    public OvationReading getOrRefreshAsyncOvation() {
        CachedResult<OvationReading> cache = kept(cachedOvation, OVATION_KEEP_MINUTES);
        if (!isFresh(cache, OVATION_TTL_MINUTES)) {
            CompletableFuture<Void> flight = refreshInBackground(ovationFlight, this::fetchOvation);
            if (cache == null) {
                flight.join();
                cache = kept(cachedOvation, OVATION_KEEP_MINUTES);
            }
        }
        return cache != null ? cache.data() : null;
    }

    /**
     * Solar wind for the status endpoint: the cached value at once, refreshed off the request thread
     * (1-minute TTL); see {@link #getOrRefreshAsyncKp()}.
     *
     * @return the solar wind readings (oldest first), or empty when none was ever fetched
     */
    public List<SolarWindReading> getOrRefreshAsyncSolarWind() {
        CachedResult<List<SolarWindReading>> cache = cachedSolarWind;
        if (!isFresh(cache, SOLAR_WIND_TTL_MINUTES)) {
            CompletableFuture<Void> flight =
                    refreshInBackground(solarWindFlight, this::fetchSolarWind);
            if (cache == null) {
                flight.join();
                cache = cachedSolarWind;
            }
        }
        return cache != null ? cache.data() : List.of();
    }

    /**
     * Single-flight refresh: starts {@code fetch} on a virtual thread unless one is already running
     * for this feed, and returns the flight in progress. A failed fetch leaves the stale cache
     * untouched (the synchronous fetch methods already fail open) and the slot is freed, so the next
     * stale call retries.
     */
    private CompletableFuture<Void> refreshInBackground(
            AtomicReference<CompletableFuture<Void>> slot, Supplier<?> fetch) {
        CompletableFuture<Void> mine = new CompletableFuture<>();
        while (true) {
            CompletableFuture<Void> current = slot.get();
            if (current != null) {
                return current;
            }
            if (slot.compareAndSet(null, mine)) {
                break;
            }
        }
        Thread.startVirtualThread(() -> {
            try {
                fetch.get();
            } catch (RuntimeException e) {
                LOG.warn("NOAA background refresh failed (retaining cached): {}",
                        LogSanitizer.sanitize(e.getMessage()));
            } finally {
                slot.set(null);
                mine.complete(null);
            }
        });
        return mine;
    }

    /**
     * Returns the cached Kp forecast without making an HTTP call.
     * Returns {@code null} if no cached data is available, or it is past its keep limit.
     *
     * @return cached Kp forecast, or null
     */
    public List<KpForecast> getCachedKpForecast() {
        CachedResult<List<KpForecast>> cache = kept(cachedKpForecast, KP_FORECAST_KEEP_MINUTES);
        return cache != null ? cache.data() : null;
    }

    /**
     * Returns the cached solar wind readings without making an HTTP call.
     * Returns {@code null} if no cached data is available.
     *
     * @return cached solar wind readings (oldest first), or null
     */
    public List<SolarWindReading> getCachedSolarWind() {
        CachedResult<List<SolarWindReading>> cache = cachedSolarWind;
        return cache != null ? cache.data() : null;
    }

    /**
     * Returns the OVATION aurora probability nowcast at UK latitude (~55°N), cached for 5 minutes.
     *
     * <p>The OVATION grid (~900 KB) covers the full globe at 1° resolution. This method
     * averages the aurora probability across all longitudes at the target latitude band.
     *
     * @return aurora probability reading, or {@code null} on first-call failure
     */
    public OvationReading fetchOvation() {
        CachedResult<OvationReading> cache = kept(cachedOvation, OVATION_KEEP_MINUTES);
        if (isFresh(cache, OVATION_TTL_MINUTES)) {
            return cache.data();
        }
        try {
            String json = restClient.get()
                    .uri(properties.getNoaa().getOvationUrl())
                    .retrieve()
                    .body(String.class);
            OvationReading reading = parseOvation(json, OVATION_TARGET_LAT);
            requireOvationPoint(json);
            cachedOvation = new CachedResult<>(reading, ZonedDateTime.now(clock));
            return reading;
        } catch (Exception e) {
            LOG.warn("NOAA OVATION fetch failed (retaining cached): {}",
                    LogSanitizer.sanitize(e.getMessage()));
            return cache != null ? cache.data() : null;
        }
    }

    /**
     * Returns recent solar wind readings (1-minute cadence), cached for 1 minute.
     *
     * <p>Combines magnetic field (Bz) from {@code rtsw_mag_1m.json} and plasma data
     * (speed, density) from {@code rtsw_wind_1m.json}, merging rows by minute.
     * Returns up to 60 readings (the most recent hour of data).
     *
     * @return list of solar wind readings (oldest first), or empty on first-call failure
     */
    public List<SolarWindReading> fetchSolarWind() {
        CachedResult<List<SolarWindReading>> cache = cachedSolarWind;
        if (isFresh(cache, SOLAR_WIND_TTL_MINUTES)) {
            return cache.data();
        }
        try {
            String magJson = restClient.get()
                    .uri(properties.getNoaa().getSolarWindUrl())
                    .retrieve()
                    .body(String.class);
            String plasmaJson = restClient.get()
                    .uri(properties.getNoaa().getSolarWindPlasmaUrl())
                    .retrieve()
                    .body(String.class);
            List<SolarWindReading> readings = parseSolarWind(magJson, plasmaJson);
            cachedSolarWind = new CachedResult<>(readings, ZonedDateTime.now(clock));
            return readings;
        } catch (Exception e) {
            LOG.warn("NOAA solar wind fetch failed (retaining cached): {}",
                    LogSanitizer.sanitize(e.getMessage()));
            return cache != null ? cache.data() : List.of();
        }
    }

    /**
     * Returns active NOAA space weather alerts, cached for 5 minutes.
     *
     * @return list of active alerts, or empty on first-call failure
     */
    public List<SpaceWeatherAlert> fetchAlerts() {
        CachedResult<List<SpaceWeatherAlert>> cache = cachedAlerts;
        if (isFresh(cache, ALERTS_TTL_MINUTES)) {
            return cache.data();
        }
        try {
            String json = restClient.get()
                    .uri(properties.getNoaa().getAlertsUrl())
                    .retrieve()
                    .body(String.class);
            List<SpaceWeatherAlert> alerts = parseAlerts(json);
            cachedAlerts = new CachedResult<>(alerts, ZonedDateTime.now(clock));
            return alerts;
        } catch (Exception e) {
            LOG.warn("NOAA alerts fetch failed (retaining cached): {}",
                    LogSanitizer.sanitize(e.getMessage()));
            return cache != null ? cache.data() : List.of();
        }
    }

    /**
     * Returns the live aurora viewline (southernmost visible aurora boundary) for UK longitudes,
     * the OVATION nowcast's 5% probability contour, unchanged.
     *
     * <p>Nothing clamps it. A Kp-to-latitude cap used to override the contour on every path (it could
     * only move the line north, and it fed on a published Kp that lags the running block); OVATION is
     * the better product for "now", so the contour is served as parsed.
     *
     * <p>Cached for 5 minutes, matching the OVATION nowcast's own cadence. This endpoint is
     * user-facing — it previously re-downloaded the ~900 KB OVATION grid on every authenticated page
     * load, unbounded in user traffic.
     *
     * <p>Fails open like the sibling fetches: a NOAA outage keeps serving the last good
     * viewline rather than blanking the map overlay. Returns an inactive response if OVATION
     * data was never retrieved, or if no aurora probability above threshold exists in the UK
     * longitude range.
     *
     * @return viewline response, never {@code null}
     */
    public AuroraViewlineResponse fetchViewline() {
        CachedResult<AuroraViewlineResponse> cache = kept(cachedViewline, OVATION_KEEP_MINUTES);
        if (isFresh(cache, OVATION_TTL_MINUTES)) {
            return cache.data();
        }
        try {
            String json = restClient.get()
                    .uri(properties.getNoaa().getOvationUrl())
                    .retrieve()
                    .body(String.class);
            AuroraViewlineResponse parsed = parseViewline(json, VIEWLINE_THRESHOLD);
            requireOvationPoint(json);
            cachedViewline = new CachedResult<>(parsed, ZonedDateTime.now(clock));
            return parsed;
        } catch (Exception e) {
            LOG.warn("NOAA viewline fetch failed (retaining cached): {}",
                    LogSanitizer.sanitize(e.getMessage()));
            if (cache != null) {
                return cache.data();
            }
            return new AuroraViewlineResponse(
                    List.of(), "Aurora viewline unavailable", 90.0,
                    ZonedDateTime.now(ZoneOffset.UTC), false, false);
        }
    }

    // -------------------------------------------------------------------------
    // Parsing — see NoaaSwpcParser; package-visible for unit testing
    // -------------------------------------------------------------------------

    List<KpReading> parseKpReadings(String json) throws Exception {
        return parser.parseKpReadings(json);
    }

    List<KpForecast> parseKpForecasts(String json) throws Exception {
        return parser.parseKpForecasts(json);
    }

    OvationReading parseOvation(String json, double targetLat) throws Exception {
        return parser.parseOvation(json, targetLat);
    }

    List<SolarWindReading> parseSolarWind(String magJson, String plasmaJson) throws Exception {
        return parser.parseSolarWind(magJson, plasmaJson);
    }

    List<SpaceWeatherAlert> parseAlerts(String json) throws Exception {
        return parser.parseAlerts(json);
    }

    AuroraViewlineResponse parseViewline(String json, int threshold) throws Exception {
        return parser.parseViewline(json, threshold);
    }

    String viewlineSummary(double latitude) {
        return parser.viewlineSummary(latitude);
    }

    double parseDouble(JsonNode node) {
        return parser.parseDouble(node);
    }

    Optional<ZonedDateTime> parseUtcDateTime(String text) {
        return parser.parseUtcDateTime(text);
    }

    /**
     * Returns the southernmost latitude (°N) to which aurora glow realistically reaches for the
     * given Kp: {@link AuroraViewlineRule} evaluated at the UK centre longitude
     * ({@value AuroraViewlineRule#UK_REFERENCE_LONGITUDE_DEG}°). A public accessor so a service-layer caller
     * (the aurora hot topic) can label the glow extent without crossing the client package boundary.
     *
     * @param kp the Kp index
     * @return glow latitude in degrees north
     */
    public double getGlowLatitudeCap(double kp) {
        return AuroraViewlineRule.geographicLatitudeFor(kp, AuroraViewlineRule.UK_REFERENCE_LONGITUDE_DEG);
    }

    /**
     * Builds the forecast viewline for a Kp from {@link AuroraViewlineRule}: the camera-visibility
     * line, one point per integer longitude across the UK range (17 points), dipping further south to
     * the west. Its {@code southernmostLatitude} (and so the summary band) is the rule at
     * {@value AuroraViewlineRule#UK_REFERENCE_LONGITUDE_DEG}°, not the curve's minimum. Used when no
     * live OVATION line is drawable.
     *
     * @param forecastKp the forecast Kp index (clamped to 0..9 by the rule)
     * @return forecast viewline with {@code isForecast: true}, {@code kp} and {@code asOf} set
     */
    public AuroraViewlineResponse buildForecastViewline(double forecastKp) {
        List<ViewlinePoint> points = AuroraViewlineRule.line(forecastKp);
        // The reference longitude, not the curve's west end (-12, mid-Atlantic): the same figure the
        // Plan card's glow reads, so the Map's summary band and the card agree for one Kp.
        double southernmost = getGlowLatitudeCap(forecastKp);
        ZonedDateTime now = ZonedDateTime.now(clock).withZoneSameInstant(ZoneOffset.UTC);
        return new AuroraViewlineResponse(
                points, viewlineSummary(southernmost), southernmost, now, true, true,
                forecastKp, now);
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    private static <T> List<T> requireRows(List<T> rows, String missing) {
        if (rows.isEmpty()) {
            throw new IllegalStateException(missing + " in the reply");
        }
        return rows;
    }

    private List<KpForecast> requireBlocksAhead(List<KpForecast> blocks) {
        ZonedDateTime now = ZonedDateTime.now(clock);
        requireRows(blocks.stream().filter(block -> block.to().isAfter(now)).toList(),
                "no Kp forecast block still to come");
        return blocks;
    }

    private void requireOvationPoint(String json) {
        if (!parser.hasPointAt(json, OVATION_TARGET_LAT)) {
            throw new IllegalStateException("no usable OVATION point at 55 N in the reply");
        }
    }

    private boolean isFresh(CachedResult<?> cache, int ttlMinutes) {
        return cache != null
                && ZonedDateTime.now(clock)
                        .isBefore(cache.fetchedAt().plusMinutes(ttlMinutes));
    }

    /** The entry while it is within its keep limit, else {@code null}, as before the first fetch. */
    private <T> CachedResult<T> kept(CachedResult<T> cache, int keepMinutes) {
        return isFresh(cache, keepMinutes) ? cache : null;
    }

    /** Immutable cache entry tracking when data was fetched. */
    private record CachedResult<T>(T data, ZonedDateTime fetchedAt) {
    }
}
