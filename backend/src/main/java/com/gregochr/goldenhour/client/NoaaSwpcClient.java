package com.gregochr.goldenhour.client;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.util.LogSanitizer;
import com.gregochr.goldenhour.model.AuroraViewlineResponse;
import com.gregochr.goldenhour.model.AuroraViewlineResponse.ViewlinePoint;
import com.gregochr.goldenhour.model.KpForecast;
import com.gregochr.goldenhour.model.KpReading;
import com.gregochr.goldenhour.model.OvationReading;
import com.gregochr.goldenhour.model.SpaceWeatherAlert;
import com.gregochr.goldenhour.model.SpaceWeatherData;
import com.gregochr.goldenhour.model.SolarWindReading;
import com.gregochr.goldenhour.service.aurora.AuroraViewlineRule;
import io.github.resilience4j.core.IntervalFunction;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZonedDateTime;
import java.time.ZoneOffset;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.Executor;
import java.util.function.LongSupplier;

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
 * every read answers as on a cold start. The age is counted from the reply's own time, or from
 * when its content was first seen; see {@link NoaaFeed}.
 *
 * <p>The {@code fetch*} methods are for whoever decides something and wait for NOAA. The
 * {@code getOrRefreshAsync*} methods are for a reader's request and never do. After a bad answer
 * a feed is left alone by readers for a while ({@code aurora.noaa.back-off-initial}, doubling to
 * {@code back-off-max}); the {@code fetch*} methods are not held back.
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

    private static final double BACK_OFF_MULTIPLIER = 2.0;

    /** The library's own smallest interval. */
    private static final Duration SHORTEST_WAIT = Duration.ofMillis(10);

    /*
     * How old a value may be and still be served while newer replies fail or hold nothing. Without a
     * limit an old value could hold an alert for as long as the feed stayed bad, and raise it again.
     */

    /** The oval moves within the hour, so an older grid (and its viewline) says nothing about now. */
    static final int OVATION_KEEP_MINUTES = 60;

    /** Two 3-hour blocks: older readings no longer describe the Kp for now. */
    static final int KP_KEEP_MINUTES = 6 * 60;

    /** The forecast runs days ahead, but a day-old one has missed NOAA's revisions. */
    static final int KP_FORECAST_KEEP_MINUTES = 24 * 60;

    /** A reading's time tag is where its 3-hour block starts; it describes the block's end. */
    private static final Duration KP_BLOCK = Duration.ofHours(3);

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
    private final Executor refresher;
    private final LongSupplier ticker;

    private final NoaaFeed<List<KpReading>> kp;
    private final NoaaFeed<List<KpForecast>> kpForecast;
    /** One reply of the grid serves the alert probability and the viewline. */
    private final NoaaFeed<OvationGrid> ovation;
    private final NoaaFeed<List<SolarWindReading>> solarWind;
    private final NoaaFeed<List<SpaceWeatherAlert>> alerts;

    /**
     * Constructs the client with the shared HTTP client, aurora configuration, and JSON mapper.
     *
     * @param restClient shared HTTP client
     * @param properties aurora configuration (NOAA endpoint URLs)
     * @param mapper     Jackson object mapper
     * @param clock      clock backing the cache TTL checks
     */
    @Autowired
    public NoaaSwpcClient(RestClient restClient, AuroraProperties properties,
            ObjectMapper mapper, Clock clock) {
        this(restClient, properties, mapper, clock, Thread::startVirtualThread, System::nanoTime);
    }

    /** As above, choosing where a request runs and what times its limit: for tests. */
    NoaaSwpcClient(RestClient restClient, AuroraProperties properties,
            ObjectMapper mapper, Clock clock, Executor refresher, LongSupplier ticker) {
        this.ticker = ticker;
        this.refresher = refresher;
        this.restClient = restClient;
        this.properties = properties;
        this.parser = new NoaaSwpcParser(mapper);
        this.clock = clock;
        AuroraProperties.NoaaConfig noaa = properties.getNoaa();
        IntervalFunction backOff = IntervalFunction.ofExponentialBackoff(
                requireWait(noaa.getBackOffInitial(), "aurora.noaa.back-off-initial"), BACK_OFF_MULTIPLIER,
                requireWait(noaa.getBackOffMax(), "aurora.noaa.back-off-max"));
        this.kp = feed("Kp", KP_TTL_MINUTES, KP_KEEP_MINUTES, backOff, this::askKp);
        this.kpForecast = feed("Kp forecast", KP_TTL_MINUTES, KP_FORECAST_KEEP_MINUTES, backOff,
                this::askKpForecast);
        this.ovation = feed("OVATION", OVATION_TTL_MINUTES, OVATION_KEEP_MINUTES, backOff,
                this::askOvation);
        // A spacecraft gap is a real, empty answer: kept, but a reason to leave the feed alone.
        this.solarWind = new NoaaFeed<>("solar wind", clock, Duration.ofMinutes(SOLAR_WIND_TTL_MINUTES),
                null, backOff, this::askSolarWind, List::isEmpty, refresher, ticker);
        this.alerts = new NoaaFeed<>("alerts", clock, Duration.ofMinutes(ALERTS_TTL_MINUTES),
                null, backOff, this::askAlerts, rows -> false, refresher, ticker);
    }

    private <T> NoaaFeed<T> feed(String name, int ttlMinutes, int keepMinutes, IntervalFunction backOff,
            NoaaFeed.Source<T> source) {
        return new NoaaFeed<>(name, clock, Duration.ofMinutes(ttlMinutes), Duration.ofMinutes(keepMinutes),
                backOff, source, value -> false, refresher, ticker);
    }

    /** A wait the back-off can use, else a refusal that names the setting. */
    private static Duration requireWait(Duration wait, String key) {
        if (wait == null || wait.compareTo(SHORTEST_WAIT) < 0) {
            throw new IllegalArgumentException(key + " must be a duration of at least "
                    + SHORTEST_WAIT.toMillis() + "ms, not " + wait);
        }
        return wait;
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
     * @return list of Kp readings (oldest first), or empty when there is none to serve
     */
    public List<KpReading> fetchKp() {
        return orEmpty(kp.fetch());
    }

    /**
     * Returns the 3-day Kp forecast (3-hourly windows), cached for 15 minutes.
     *
     * @return list of Kp forecast windows (oldest first), or empty when there is none to serve
     */
    public List<KpForecast> fetchKpForecast() {
        return orEmpty(kpForecast.fetch());
    }

    /**
     * Kp readings for a reader's request: what is kept, at once, refreshed off this thread.
     *
     * @return the Kp readings (oldest first), or empty when there is none to serve
     */
    public List<KpReading> getOrRefreshAsyncKp() {
        return orEmpty(kp.latest());
    }

    /**
     * Kp forecast for a reader's request; see {@link #getOrRefreshAsyncKp()}.
     *
     * @return the forecast windows (oldest first), or empty when there is none to serve
     */
    public List<KpForecast> getOrRefreshAsyncKpForecast() {
        return orEmpty(kpForecast.latest());
    }

    /**
     * OVATION for a reader's request (5-minute TTL); see {@link #getOrRefreshAsyncKp()}.
     *
     * @return the OVATION reading, or {@code null} when there is none to serve
     */
    public OvationReading getOrRefreshAsyncOvation() {
        OvationGrid grid = ovation.latest();
        return grid != null ? grid.reading() : null;
    }

    /**
     * Returns the live aurora viewline (southernmost visible aurora boundary) for UK longitudes,
     * the OVATION nowcast's 5% probability contour, unchanged.
     *
     * <p>Nothing clamps it. A Kp-to-latitude cap used to override the contour on every path (it could
     * only move the line north, and it fed on a published Kp that lags the running block); OVATION is
     * the better product for "now", so the contour is served as parsed.
     *
     * <p>For a reader's request: the line of the kept grid, at once, the grid refreshed off this thread
     * (the same reply serves {@link #fetchOvation()}, so the ~900 KB download is shared and the poller
     * keeps the line current). Returns an inactive response if there is no grid to serve, if its line
     * could not be read, or if no
     * aurora probability above threshold exists in the UK longitude range.
     *
     * @return viewline response, never {@code null}
     */
    public AuroraViewlineResponse getOrRefreshAsyncViewline() {
        OvationGrid grid = ovation.latest();
        if (grid != null && grid.viewline() != null) {
            return grid.viewline();
        }
        return new AuroraViewlineResponse(
                List.of(), "Aurora viewline unavailable", 90.0,
                ZonedDateTime.now(ZoneOffset.UTC), false, false);
    }

    /**
     * Solar wind for a reader's request (1-minute TTL); see {@link #getOrRefreshAsyncKp()}.
     *
     * @return the solar wind readings (oldest first), or empty when none was ever fetched
     */
    public List<SolarWindReading> getOrRefreshAsyncSolarWind() {
        return orEmpty(solarWind.latest());
    }

    /**
     * Returns the cached Kp forecast without making an HTTP call.
     * Returns {@code null} if no cached data is available, or it is past its keep limit.
     *
     * @return cached Kp forecast, or null
     */
    public List<KpForecast> getCachedKpForecast() {
        return kpForecast.peek();
    }

    /**
     * Returns the cached solar wind readings without making an HTTP call.
     * Returns {@code null} if no cached data is available.
     *
     * @return cached solar wind readings (oldest first), or null
     */
    public List<SolarWindReading> getCachedSolarWind() {
        return solarWind.peek();
    }

    /**
     * Returns the OVATION aurora probability nowcast at UK latitude (~55°N), cached for 5 minutes.
     *
     * <p>The OVATION grid (~900 KB) covers the full globe at 1° resolution. This method
     * averages the aurora probability across all longitudes at the target latitude band.
     *
     * @return aurora probability reading, or {@code null} when there is none to serve
     */
    public OvationReading fetchOvation() {
        OvationGrid grid = ovation.fetch();
        return grid != null ? grid.reading() : null;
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
        return orEmpty(solarWind.fetch());
    }

    /**
     * Returns active NOAA space weather alerts, cached for 5 minutes.
     *
     * @return list of active alerts, or empty on first-call failure
     */
    public List<SpaceWeatherAlert> fetchAlerts() {
        return orEmpty(alerts.fetch());
    }

    // -------------------------------------------------------------------------
    // One request per feed
    // -------------------------------------------------------------------------

    private String body(String url) {
        return restClient.get().uri(url).retrieve().body(String.class);
    }

    private NoaaFeed.Reply<List<KpReading>> askKp() throws Exception {
        String json = body(properties.getNoaa().getKpUrl());
        List<KpReading> readings = requireRows(parseKpReadings(json), "no usable Kp reading");
        Instant newest = readings.stream()
                .map(reading -> reading.timestamp().toInstant())
                .max(Comparator.naturalOrder())
                .orElseThrow();
        return new NoaaFeed.Reply<>(json, readings, newest.plus(KP_BLOCK));
    }

    private NoaaFeed.Reply<List<KpForecast>> askKpForecast() throws Exception {
        String json = body(properties.getNoaa().getKpForecastUrl());
        return new NoaaFeed.Reply<>(json, requireBlocksAhead(parseKpForecasts(json)), null);
    }

    private NoaaFeed.Reply<OvationGrid> askOvation() throws Exception {
        String json = body(properties.getNoaa().getOvationUrl());
        OvationReading reading = parseOvation(json, OVATION_TARGET_LAT);
        requireOvationPoint(json);
        OvationGrid grid = new OvationGrid(reading, viewlineOrNull(json));
        return new NoaaFeed.Reply<>(json, grid, gridTime(json));
    }

    /** A line that cannot be read is left out, so that it never costs the alert its reading. */
    private AuroraViewlineResponse viewlineOrNull(String json) {
        try {
            return parseViewline(json, VIEWLINE_THRESHOLD);
        } catch (Exception e) {
            LOG.warn("NOAA OVATION viewline not read (keeping the reading): {}",
                    LogSanitizer.sanitize(e.getMessage()));
            return null;
        }
    }

    private Instant gridTime(String json) {
        return parser.gridTime(json).map(ZonedDateTime::toInstant).orElse(null);
    }

    private NoaaFeed.Reply<List<SolarWindReading>> askSolarWind() throws Exception {
        String magJson = body(properties.getNoaa().getSolarWindUrl());
        String plasmaJson = body(properties.getNoaa().getSolarWindPlasmaUrl());
        List<SolarWindReading> readings = parseSolarWind(magJson, plasmaJson);
        return new NoaaFeed.Reply<>(List.of(magJson, plasmaJson), readings, null);
    }

    private NoaaFeed.Reply<List<SpaceWeatherAlert>> askAlerts() throws Exception {
        String json = body(properties.getNoaa().getAlertsUrl());
        return new NoaaFeed.Reply<>(json, parseAlerts(json), null);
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

    private static <T> List<T> orEmpty(List<T> rows) {
        return rows != null ? rows : List.of();
    }

    /** What one OVATION grid reply holds; the viewline is {@code null} if it could not be read. */
    private record OvationGrid(OvationReading reading, AuroraViewlineResponse viewline) {
    }
}
