package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.WorldTidesProperties;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.entity.TideExtremeType;
import com.gregochr.goldenhour.entity.TideFetchEntity;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.HttpExchange;
import com.gregochr.goldenhour.model.TideDiff;
import com.gregochr.goldenhour.model.TideFetchResult;
import com.gregochr.goldenhour.model.TideSourceChange;
import com.gregochr.goldenhour.model.WorldTidesResponse;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import com.gregochr.goldenhour.repository.TideFetchRepository;
import com.gregochr.goldenhour.util.GeoUtils;
import com.gregochr.goldenhour.util.SecretRedactor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;
import java.util.function.Consumer;

/**
 * Fetches tide extremes from the WorldTides vendor API and merges them into the
 * {@code tide_extreme} table.
 *
 * <p>This is the vendor-facing half of what used to be a single {@code TideService}: the HTTP
 * calls, API key handling, billed-call metrics, the windowed merge that preserves historical
 * data, the post-merge integrity check, and the 12-month backfill. {@link TideService} is the
 * façade every existing caller still uses — it delegates these methods here unchanged. See
 * {@code docs/engineering} (or the PR that introduced this split) for why: a WorldTides API
 * change has no business touching tide-classification tests, and a threshold change has no
 * business reopening vendor request/backfill code.
 *
 * <p>Reading stored extremes back out and classifying tide state at a solar event time —
 * {@code deriveTideData}, {@code calculateTideAligned}, {@code getTideStats} and friends —
 * stays on {@link TideService}. That is our own data, not the vendor's.
 *
 * <p>Two package-private helpers built here hold the parts that only read: {@code TideFetchWindows}
 * chooses the span to fetch, and {@code TideSourceComparison} compares a fetch with what came before.
 * Neither calls WorldTides or writes a row.
 */
@Service
public class WorldTidesIngestionService {

    /**
     * Logger category is deliberately {@link TideService}, not this class — several
     * {@code TideServiceTest} assertions attach a {@code ListAppender} to
     * {@code LoggerFactory.getLogger(TideService.class)} and inspect the WARN lines this class
     * emits. Log category is observable behaviour like anything else this split promises not to
     * change; giving it its own category is a follow-up, not part of a pure move.
     */
    private static final Logger LOG = LoggerFactory.getLogger(TideService.class);

    private static final String WORLDTIDES_HOST = "www.worldtides.info";

    /**
     * How far ahead the "Coming up" almanac feed may state a tide height, range, clock time
     * or solar-alignment verdict. Beyond this the feed states the date and the run position
     * and nothing numeric — it never synthesises a figure.
     */
    private static final int ALMANAC_HORIZON_DAYS = 90;

    /**
     * Slack on top of {@link #ALMANAC_HORIZON_DAYS}, sized to the weekly refresh cadence so
     * coverage still reaches the full horizon on the last day before the next refresh. The
     * window is fetched on a Monday and decays a day at a time; without this the feed would
     * be short by six days every Sunday.
     */
    private static final int REFRESH_SLACK_DAYS = 7;

    /**
     * The WorldTides fetch window per location per weekly refresh, in seconds.
     *
     * <p>Derived from the two constants above rather than written as a literal, so the number
     * cannot drift from the reason it has that value.
     *
     * <p>⚠️ WorldTides bills {@code extremes} at one credit per seven days of data, not one
     * per request — so this constant sets the recurring cost, at roughly
     * {@code ceil(days / 7)} credits per coastal location per week. It does <em>not</em> set
     * the spring or king tide threshold: those are a climatology over past extremes only, and
     * {@code TideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore} documents why
     * that separation is deliberate. Changing this value must not move a tide badge.
     */
    private static final long FETCH_LENGTH_SECONDS =
            (long) (ALMANAC_HORIZON_DAYS + REFRESH_SLACK_DAYS) * 24 * 3600;

    /**
     * The span to ask WorldTides for, and why.
     *
     * @param from   first instant to fetch, inclusive — also the lower bound of the delete
     * @param to     last instant to fetch
     * @param code   the {@link TideFetchEntity} reason code ({@code SEED}, {@code RESEED},
     *               {@code TAIL} or {@code POINT_CHANGE}), recorded on the provenance row
     * @param reason what decided this window, for the log line
     */
    record FetchWindow(LocalDateTime from, LocalDateTime to, String code, String reason) {

        long lengthSeconds() {
            return ChronoUnit.SECONDS.between(from, to);
        }
    }

    /** Number of days per backfill chunk. WorldTides charges per request, so 7 days is efficient. */
    private static final int BACKFILL_CHUNK_DAYS = 7;

    /** How many backfill requests in a row may fail before the location's backfill stops. */
    private static final int BACKFILL_MAX_CONSECUTIVE_FAILURES = 3;

    /** What became of one backfill chunk. */
    private enum ChunkOutcome { STORED, SKIPPED, FAILED, PLACE_REFUSED, ACCOUNT_REFUSED }

    /** A chunk's outcome, with the status of an account refusal. */
    private record Chunk(ChunkOutcome outcome, Integer refusal) {
        private static final Chunk STORED = new Chunk(ChunkOutcome.STORED, null);
        private static final Chunk SKIPPED = new Chunk(ChunkOutcome.SKIPPED, null);
    }

    /** A shorter move is the same stretch of sea, so its stored tides still serve when a fetch fails. */
    private static final double SAME_WATER_KM = 2.0;

    /** Decimal precision for stored tide heights. Mirrors {@code TideService.HEIGHT_SCALE}. */
    private static final int HEIGHT_SCALE = 3;

    private final RestClient restClient;
    private final TideExtremeRepository tideExtremeRepository;
    private final TideFetchRepository tideFetchRepository;
    private final TideFetchRecorder tideFetchRecorder;
    private final WorldTidesProperties worldTidesProperties;
    private final JobRunService jobRunService;
    private final Consumer<Long> onExtremesWritten;
    private final Clock clock;
    private final TideFetchWindows fetchWindows;
    private final TideSourceComparison sourceComparison;

    /**
     * Constructs a {@code WorldTidesIngestionService} that tells nobody when it writes.
     *
     * <p>The Spring-managed bean, which nothing injects — {@code TideService} builds its own
     * instance with the callback below.
     *
     * @param restClient             shared RestClient for outbound HTTP calls
     * @param tideExtremeRepository  repository for persisted tide extremes
     * @param tideFetchRepository    repository for the per-call fetch provenance log (read side)
     * @param tideFetchRecorder      isolated, best-effort writer of the provenance log
     * @param worldTidesProperties   WorldTides API configuration
     * @param jobRunService          service for recording API call metrics
     */
    @Autowired
    public WorldTidesIngestionService(RestClient restClient, TideExtremeRepository tideExtremeRepository,
            TideFetchRepository tideFetchRepository, TideFetchRecorder tideFetchRecorder,
            WorldTidesProperties worldTidesProperties, JobRunService jobRunService) {
        this(restClient, tideExtremeRepository, tideFetchRepository, tideFetchRecorder, worldTidesProperties,
                jobRunService, locationId -> { });
    }

    /**
     * Constructs a {@code WorldTidesIngestionService} that reports every write to
     * {@code tide_extreme}.
     *
     * @param restClient             shared RestClient for outbound HTTP calls
     * @param tideExtremeRepository  repository for persisted tide extremes
     * @param tideFetchRepository    repository for the per-call fetch provenance log (read side)
     * @param tideFetchRecorder      isolated, best-effort writer of the provenance log
     * @param worldTidesProperties   WorldTides API configuration
     * @param jobRunService          service for recording API call metrics
     * @param onExtremesWritten      called with the location id after rows for it have been deleted
     *                               or inserted, so caches derived from them can be dropped
     *                               ({@code TideService.evictTideStats})
     */
    public WorldTidesIngestionService(RestClient restClient, TideExtremeRepository tideExtremeRepository,
            TideFetchRepository tideFetchRepository, TideFetchRecorder tideFetchRecorder,
            WorldTidesProperties worldTidesProperties, JobRunService jobRunService,
            Consumer<Long> onExtremesWritten) {
        this(restClient, tideExtremeRepository, tideFetchRepository, tideFetchRecorder, worldTidesProperties,
                jobRunService, onExtremesWritten, Clock.systemUTC());
    }

    /**
     * Constructs a {@code WorldTidesIngestionService} that reads "now" from the given clock.
     *
     * @param restClient             shared RestClient for outbound HTTP calls
     * @param tideExtremeRepository  repository for persisted tide extremes
     * @param tideFetchRepository    repository for the per-call fetch provenance log (read side)
     * @param tideFetchRecorder      isolated, best-effort writer of the provenance log
     * @param worldTidesProperties   WorldTides API configuration
     * @param jobRunService          service for recording API call metrics
     * @param onExtremesWritten      called with the location id after rows are deleted or inserted
     * @param clock                  source of the current UTC instant
     */
    WorldTidesIngestionService(RestClient restClient, TideExtremeRepository tideExtremeRepository,
            TideFetchRepository tideFetchRepository, TideFetchRecorder tideFetchRecorder,
            WorldTidesProperties worldTidesProperties, JobRunService jobRunService,
            Consumer<Long> onExtremesWritten, Clock clock) {
        this.clock = clock;
        this.restClient = restClient;
        this.tideExtremeRepository = tideExtremeRepository;
        this.tideFetchRepository = tideFetchRepository;
        this.tideFetchRecorder = tideFetchRecorder;
        this.worldTidesProperties = worldTidesProperties;
        this.jobRunService = jobRunService;
        this.onExtremesWritten = onExtremesWritten;
        this.fetchWindows = new TideFetchWindows(tideExtremeRepository, tideFetchRepository);
        this.sourceComparison = new TideSourceComparison(tideExtremeRepository, tideFetchRepository);
    }

    /**
     * Fetches the forward tide window ({@link #FETCH_LENGTH_SECONDS}) from WorldTides for a
     * coastal location and merges
     * them into the {@code tide_extreme} table, replacing only the overlapping window
     * while preserving historical data.
     *
     * <p>If the WorldTides API key is not configured, or if the API call fails, returns
     * a non-200 status or returns no extremes, no rows are deleted or written — the existing data
     * is preserved, except after a tide point move ({@link #dropOldPointTides}).
     *
     * @param location the coastal location to fetch tide data for
     * @return the source change the fetch detected, or {@code null} when none (see
     *         {@link #fetchAndStoreTideExtremes(LocationEntity, JobRunEntity)})
     */
    @Transactional
    public TideSourceChange fetchAndStoreTideExtremes(LocationEntity location) {
        return fetchAndStoreTideExtremes(location, null);
    }

    /**
     * Fetches the forward tide window ({@link #FETCH_LENGTH_SECONDS}) from WorldTides for a
     * coastal location and merges
     * them into the {@code tide_extreme} table, replacing only the overlapping window
     * while preserving historical data. Optionally tracks the API call in a job run.
     *
     * <p>If the WorldTides API key is not configured, or if the API call fails, returns
     * a non-200 status or returns no extremes, no rows are deleted or written — the existing data
     * is preserved, except after a tide point move ({@link #dropOldPointTides}).
     *
     * @param location the coastal location to fetch tide data for
     * @param jobRun   the parent job run for metrics tracking, or {@code null}
     * @return what changed, when this fetch showed stored tide times or heights moving by more than
     *         5 minutes or 0.05 m, or its atlas, station or response point differing from the previous
     *         forward fetch at the same request point, and the previous fetch had not already shown the
     *         same kind of change; otherwise {@code null}. The caller collects these across a refresh
     *         and alerts once.
     */
    @Transactional
    public TideSourceChange fetchAndStoreTideExtremes(LocationEntity location, JobRunEntity jobRun) {
        return fetchAndStoreTideExtremesWithOutcome(location, jobRun).change();
    }

    /**
     * As {@link #fetchAndStoreTideExtremes(LocationEntity, JobRunEntity)}, but says what the fetch amounted
     * to: stored, not needed, failed, or not attempted for want of an API key.
     *
     * @param location the coastal location to fetch tide data for
     * @param jobRun   the parent job run for metrics tracking, or {@code null}
     * @return the outcome, carrying the detected source change when one was stored
     */
    @Transactional
    public TideFetchResult fetchAndStoreTideExtremesWithOutcome(LocationEntity location, JobRunEntity jobRun) {
        String apiKey = worldTidesProperties.getApiKey();
        if (apiKey == null || apiKey.isBlank()) {
            LOG.warn("WorldTides API key not configured — skipping tide fetch for {}",
                    location.getName());
            return TideFetchResult.notConfigured();
        }

        LocalDateTime startOfDay = LocalDateTime.now(clock).toLocalDate().atStartOfDay();
        LocalDateTime horizon = startOfDay.plusSeconds(FETCH_LENGTH_SECONDS);

        LocationEntity.TidePoint pin = new LocationEntity.TidePoint(location.getLat(), location.getLon());
        LocationEntity.TidePoint point = location.getEffectiveTidePoint();
        FetchWindow window = resolveFetchWindow(location.getId(), pin, point, startOfDay, horizon);
        if (window == null) {
            LOG.debug("Tides of {} are complete to {} — no fetch needed",
                    location.getName(), horizon.toLocalDate());
            return TideFetchResult.unchanged();
        }

        long startEpoch = window.from().toEpochSecond(ZoneOffset.UTC);
        long fetchLengthSeconds = window.lengthSeconds();
        long callStartMs = System.currentTimeMillis();

        try {
            LOG.info("WorldTides ← {} ({}, {}) — {} to {} ({})",
                    location.getName(), point.lat(), point.lng(),
                    window.from().toLocalDate(), window.to().toLocalDate(), window.reason());
            String tideUrl = forwardUrl(point, startEpoch, fetchLengthSeconds, apiKey);
            WorldTidesResponse response = callForward(point, startEpoch, fetchLengthSeconds, apiKey);
            long durationMs = System.currentTimeMillis() - callStartMs;

            if (unusable(response, window)) {
                return forwardUnusable(location, window, point, response, jobRun, tideUrl, durationMs);
            }
            return storeForwardFetch(location, window, point, response, jobRun, tideUrl, durationMs);

        } catch (Exception e) {
            long durationMs = System.currentTimeMillis() - callStartMs;
            return forwardFailed(location, window, point, jobRun, durationMs, e);
        }
    }

    /**
     * The forward fetch's request URL as it is logged to {@code job_run} metrics, with the API key
     * masked to its first four characters. The real request is built separately in
     * {@link #callForward}, so the key never appears in a stored URL.
     */
    private String forwardUrl(LocationEntity.TidePoint point, long startEpoch, long lengthSeconds,
            String apiKey) {
        return "https://" + WORLDTIDES_HOST + "/api/v3?extremes&lat=" + point.lat()
                + "&lon=" + point.lng() + "&start=" + startEpoch
                + "&length=" + lengthSeconds + "&key=" + maskKey(apiKey);
    }

    /** Makes the forward {@code extremes} call for the window starting at {@code startEpoch}. */
    private WorldTidesResponse callForward(LocationEntity.TidePoint point, long startEpoch,
            long lengthSeconds, String apiKey) {
        return restClient.get()
                .uri(uriBuilder -> uriBuilder
                        .scheme("https").host(WORLDTIDES_HOST).path("/api/v3")
                        .queryParam("extremes")
                        .queryParam("lat", point.lat())
                        .queryParam("lon", point.lng())
                        .queryParam("start", startEpoch)
                        .queryParam("length", lengthSeconds)
                        .queryParam("key", apiKey)
                        .build())
                .retrieve()
                .body(WorldTidesResponse.class);
    }

    /**
     * Merges a usable forward response into {@code tide_extreme}: reads the previous fetch and the
     * stored diff, replaces only the span just fetched, checks integrity, records provenance and
     * logs the metered call.
     */
    private TideFetchResult storeForwardFetch(LocationEntity location, FetchWindow window,
            LocationEntity.TidePoint point, WorldTidesResponse response, JobRunEntity jobRun,
            String tideUrl, long durationMs) {
        List<TideExtremeEntity> entities = toExtremeEntities(location.getId(), response, window);

        // Both reads happen before the delete: the stored values are about to be replaced, and
        // the previous forward row is still the latest because this fetch's own is written
        // only after the merge.
        Optional<TideFetchEntity> previous = sourceComparison.previousForwardFetch(location);
        TideDiff diff = sourceComparison.diffAgainstStored(location, window, entities);

        replaceAnswered(location, window, entities);
        // The delete above is a write even when the batch saved nothing.
        onExtremesWritten.accept(location.getId());

        checkTideIntegrity(location, window);

        // After the merge has returned, so a merge that throws leaves no success row behind.
        recordFetch(location, window, point, response, true, entities.size(), diff);

        // Priced from the credits WorldTides itself reports, not a flat per-call figure: this
        // endpoint bills one credit per seven days of data, so the cost moves with
        // FETCH_LENGTH_SECONDS and a fixed price cannot follow it.
        recordMetrics(jobRun, location, runId -> jobRunService.logMeteredApiCall(runId,
                ServiceName.WORLD_TIDES, HttpExchange.get(tideUrl, durationMs, 200), CallOutcome.ok(),
                response.getCallCount()));

        LOG.info("Stored {} tide extremes for {} ({} to {}, {} credit(s)) — atlas={} station={} "
                        + "answered for ({}, {})",
                entities.size(), location.getName(), window.from().toLocalDate(),
                window.to().toLocalDate(),
                response.getCallCount() != null ? response.getCallCount() : "?",
                response.getAtlas(), response.getStation(),
                response.getResponseLat(), response.getResponseLon());

        return TideFetchResult.stored(
                sourceComparison.detectChange(location, point, response, previous.orElse(null), diff));
    }

    /**
     * Deletes what this answer replaces and saves it. Only the stretches the answer speaks for are deleted
     * ({@link TideCoverage#answered}), so a short answer keeps the stored days it says nothing about. After a
     * tide point move nothing stored for the old point is worth keeping, so the whole window goes. The window
     * starts no earlier than today, so backfilled history is never touched.
     */
    private void replaceAnswered(LocationEntity location, FetchWindow window, List<TideExtremeEntity> entities) {
        TideCoverage.Span asked = new TideCoverage.Span(window.from(), window.to());
        List<LocalDateTime> times = entities.stream().map(TideExtremeEntity::getEventTime).sorted().toList();
        List<TideCoverage.Span> replaced;
        if (TideFetchEntity.POINT_CHANGE.equals(window.code())) {
            replaced = List.of(asked);
        } else {
            replaced = TideCoverage.answered(times, asked);
            if (!TideCoverage.covers(times, window.from(), window.to())) {
                LOG.warn("WorldTides answered only part of {} to {} for {} — stored tides outside it are kept",
                        window.from(), window.to(), location.getName());
            }
        }
        replaced.forEach(span -> tideExtremeRepository.deleteByLocationIdAndEventTimeBetween(
                location.getId(), span.from(), span.to()));
        tideExtremeRepository.saveAll(entities);
    }

    /**
     * After a tide point move that produced no tides, deletes the forward tides stored for a point more than
     * {@value #SAME_WATER_KM} km away: none is better than another stretch of sea's. The last successful fetch
     * is read again here, because another one may have stored the new point's tides while this call was out.
     */
    private void dropOldPointTides(LocationEntity location, FetchWindow window, LocationEntity.TidePoint point) {
        if (!TideFetchEntity.POINT_CHANGE.equals(window.code())) {
            return;
        }
        LocationEntity.TidePoint held = fetchWindows.lastFetchedPoint(location.getId(),
                new LocationEntity.TidePoint(location.getLat(), location.getLon()));
        if (GeoUtils.distanceKm(held.lat(), held.lng(), point.lat(), point.lng()) <= SAME_WATER_KM) {
            return;
        }
        LOG.warn("Deleting the stored forward tides of {}: they were for its old tide point", location.getName());
        tideExtremeRepository.deleteByLocationIdAndEventTimeBetween(location.getId(), window.from(), window.to());
        onExtremesWritten.accept(location.getId());
    }

    /**
     * Handles a forward response that arrived but carried no usable data (no body, non-200 status
     * or no extremes): logs the metered call with the status, warns, records a failure row and
     * returns a failed result. Nothing is written, and nothing is deleted unless the tide point moved
     * ({@link #dropOldPointTides}).
     */
    private TideFetchResult forwardUnusable(LocationEntity location, FetchWindow window,
            LocationEntity.TidePoint point, WorldTidesResponse response, JobRunEntity jobRun,
            String tideUrl, long durationMs) {
        String errorMsg = "WorldTides returned status=" + statusOf(response);
        recordMetrics(jobRun, location, runId -> jobRunService.logMeteredApiCall(runId,
                ServiceName.WORLD_TIDES, HttpExchange.get(tideUrl, durationMs, statusOf(response)),
                CallOutcome.failed(errorMsg), response != null ? response.getCallCount() : null));
        LOG.warn("WorldTides returned no usable data for {} (status={})",
                location.getName(), statusOf(response));
        recordFetch(location, window, point, response, false, 0, null);
        dropOldPointTides(location, window, point);
        return failedResult(statusOf(response));
    }

    /**
     * Handles an exception thrown by the forward call or its merge: logs the failed call with a
     * key-redacted message, warns, records a failure row and returns a failed result.
     */
    private TideFetchResult forwardFailed(LocationEntity location, FetchWindow window,
            LocationEntity.TidePoint point, JobRunEntity jobRun, long durationMs, Exception e) {
        String errorMsg = SecretRedactor.redactKeys(
                e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName());
        // The metered method, with no credit count, for its own transaction.
        recordMetrics(jobRun, location, runId -> jobRunService.logMeteredApiCall(runId, ServiceName.WORLD_TIDES,
                HttpExchange.get("https://" + WORLDTIDES_HOST + "/api/v3", durationMs, getStatusCode(e)),
                CallOutcome.failed(errorMsg), null));
        LOG.warn("Failed to fetch tide extremes for {}: {}", location.getName(), errorMsg);
        recordFetch(location, window, point, null, false, 0, null);
        // Only for a failed call: after a failed database write the transaction can take no more statements.
        if (e instanceof RestClientException) {
            dropOldPointTides(location, window, point);
        }
        return failedResult(getStatusCode(e));
    }

    /** The result of a fetch that stored nothing, telling an account refusal from any other failure. */
    private static TideFetchResult failedResult(Integer status) {
        return WorldTidesRefusals.refusesAccount(status)
                ? TideFetchResult.accountRefused(status) : TideFetchResult.failed();
    }

    /**
     * Records one call in the job run's metrics, if there is a job run. Never throws: the metrics
     * describe the fetch and can neither fail it nor lose what it stored.
     * {@link JobRunService#logMeteredApiCall} writes in a transaction of its own, so a database error
     * there cannot mark the fetch's transaction for rollback either.
     */
    private void recordMetrics(JobRunEntity jobRun, LocationEntity location, Consumer<Long> write) {
        if (jobRun == null) {
            return;
        }
        try {
            write.accept(jobRun.getId());
        } catch (RuntimeException e) {
            LOG.warn("Could not record the WorldTides call metrics for {} — the fetch itself is unaffected",
                    location.getName(), e);
        }
    }

    /**
     * Maps the High and Low extremes of a response to entities for one location, stamping them all
     * with a single {@code fetchedAt} read so one fetch's rows share one timestamp. Entries of any
     * other type, or with none, are dropped, as are those outside the window asked for.
     */
    private List<TideExtremeEntity> toExtremeEntities(Long locationId, WorldTidesResponse response,
            FetchWindow window) {
        LocalDateTime fetchedAt = LocalDateTime.now(clock);
        return response.getExtremes().stream()
                .filter(e -> isHighOrLow(e) && isWithin(e, window))
                .map(e -> TideExtremeEntity.builder()
                        .locationId(locationId)
                        .eventTime(eventTime(e))
                        .heightMetres(BigDecimal.valueOf(e.getHeight())
                                .setScale(HEIGHT_SCALE, RoundingMode.HALF_UP))
                        .type("High".equalsIgnoreCase(e.getType())
                                ? TideExtremeType.HIGH : TideExtremeType.LOW)
                        .fetchedAt(fetchedAt)
                        .build())
                .toList();
    }

    /**
     * Whether a response carries nothing to store: no body, a non-200 status, or no high or low water.
     * An empty answer is a failure, not news that there are no tides: storing it would delete the
     * window and leave the place without tides. No span ever requested is shorter than
     * {@value #BACKFILL_CHUNK_DAYS} days, which always holds several.
     */
    private static boolean unusable(WorldTidesResponse response) {
        return response == null || response.getStatus() != 200 || response.getExtremes() == null
                || response.getExtremes().stream().noneMatch(WorldTidesIngestionService::isHighOrLow);
    }

    /**
     * As {@link #unusable(WorldTidesResponse)}, and also when none of the tides falls inside the window: an
     * answer for other days must not replace anything, nor count as a backfilled week.
     */
    private static boolean unusable(WorldTidesResponse response, FetchWindow window) {
        return unusable(response)
                || response.getExtremes().stream().noneMatch(e -> isHighOrLow(e) && isWithin(e, window));
    }

    /** Whether an entry falls inside the window asked for, both ends included. */
    private static boolean isWithin(WorldTidesResponse.Extreme extreme, FetchWindow window) {
        LocalDateTime at = eventTime(extreme);
        return !at.isBefore(window.from()) && !at.isAfter(window.to());
    }

    /** An entry's time, in UTC. */
    private static LocalDateTime eventTime(WorldTidesResponse.Extreme extreme) {
        return Instant.ofEpochSecond(extreme.getDt()).atZone(ZoneOffset.UTC).toLocalDateTime();
    }

    /** Whether an entry is a high or a low water; anything else is not stored. */
    private static boolean isHighOrLow(WorldTidesResponse.Extreme extreme) {
        return "High".equalsIgnoreCase(extreme.getType()) || "Low".equalsIgnoreCase(extreme.getType());
    }

    /** The response's status, or {@code null} when there was no response; logs print it as "null". */
    private static Integer statusOf(WorldTidesResponse response) {
        return response != null ? response.getStatus() : null;
    }

    /** Masks an API key to its first four characters for the URL logged to {@code job_run} metrics. */
    private static String maskKey(String apiKey) {
        return apiKey.length() > 4 ? apiKey.substring(0, 4) + "***" : "***";
    }

    /**
     * Hands one WorldTides call's provenance to {@link TideFetchRecorder}, which writes it in its
     * own transaction, after the fetch's transaction has committed (success rows) or completed
     * (failure rows).
     *
     * <p>⚠️ Never throws. Provenance is a diagnostic: it can neither fail nor roll back the fetch it
     * describes. The worst case is one extra {@code POINT_CHANGE} re-seed next week, because the
     * next refresh will not find the row it expected.
     *
     * <p>The window supplies the reason code and the requested span; a backfill chunk builds its
     * own {@link FetchWindow} with {@link TideFetchEntity#BACKFILL}.
     *
     * @param location the location fetched
     * @param window   the span requested, whose code is recorded as the reason
     * @param point    the coordinates sent to WorldTides
     * @param response the response, or {@code null} when none was received
     * @param success  whether the call returned usable data and it was merged
     * @param stored   how many extremes were stored
     * @param diff     the diff-on-write comparison made before the delete, or {@code null} when none was
     */
    private void recordFetch(LocationEntity location, FetchWindow window, LocationEntity.TidePoint point,
            WorldTidesResponse response, boolean success, int stored, TideDiff diff) {
        // Optional, not ternaries: the nine null-guards would otherwise multiply into an unreadable branch count.
        Optional<WorldTidesResponse> resp = Optional.ofNullable(response);
        Optional<TideDiff> delta = Optional.ofNullable(diff);
        try {
            tideFetchRecorder.record(TideFetchEntity.builder()
                    .locationId(location.getId())
                    .fetchedAt(LocalDateTime.now(clock))
                    .windowFrom(window.from())
                    .windowTo(window.to())
                    .reason(window.code())
                    .success(success)
                    .requestLat(point.lat())
                    .requestLng(point.lng())
                    .responseLat(resp.map(WorldTidesResponse::getResponseLat).orElse(null))
                    .responseLng(resp.map(WorldTidesResponse::getResponseLon).orElse(null))
                    .atlas(resp.map(WorldTidesResponse::getAtlas).orElse(null))
                    .station(resp.map(WorldTidesResponse::getStation).orElse(null))
                    .responseDatum(resp.map(WorldTidesResponse::getResponseDatum).orElse(null))
                    .callCount(resp.map(WorldTidesResponse::getCallCount).orElse(null))
                    .extremesStored(stored)
                    .overlapPairs(delta.map(TideDiff::pairs).orElse(null))
                    .maxLagDeltaMin(delta.map(TideDiff::maxLagMinutes).orElse(null))
                    .maxHeightDeltaM(delta.map(TideDiff::maxHeightMetres).orElse(null))
                    .build());
        } catch (RuntimeException e) {
            LOG.warn("Could not record the {} WorldTides fetch of {} — the fetch itself is unaffected",
                    window.code(), location.getName(), e);
        }
    }

    /**
     * The span the next forward fetch should ask for, or {@code null} for none. The rules are
     * {@link TideFetchWindows#resolve}'s.
     */
    FetchWindow resolveFetchWindow(Long locationId, LocationEntity.TidePoint pin,
            LocationEntity.TidePoint point, LocalDateTime startOfDay, LocalDateTime windowEnd) {
        return fetchWindows.resolve(locationId, pin, point, startOfDay, windowEnd);
    }

    /**
     * Reads back the just-merged span, including the seam with pre-existing rows, and logs a
     * WARN for every same-type adjacency found.
     *
     * <p>Called immediately after the delete+save so a hole left by the merge — such as the
     * frontier extreme the tail overlap ({@code TideFetchWindows}) was added to stop losing — is
     * caught the week it happens rather than sitting silent for months. Deliberately no auto-repair:
     * this is a smoke detector, not a sprinkler system.
     *
     * <p><strong>It catches its own failures rather than leaning on the caller's catch.</strong>
     * The enclosing block does more than swallow: it logs a <em>failed</em> WorldTides API call to
     * {@code job_run} metrics and skips the successful one, so a read-back that threw would report
     * a call that was made, billed and merged as an API failure, with no credit count. A
     * diagnostic must never be able to misreport the operation it is diagnosing.
     *
     * <p>What this fixes is the <em>misreport</em>, not durability. This method runs inside the
     * caller's transaction, so a read-back failure that also poisons that transaction still rolls
     * the merge and its success row back together.
     *
     * <p>The scan itself — same-type adjacency detection over a chronologically ordered list —
     * is a pure function that lives on {@link TideService} as {@code sameKindAdjacencies}, not
     * here: {@code TideServiceTest} exercises it directly against that class name.
     *
     * @param location the coastal location just fetched
     * @param window   the span just fetched and merged
     */
    private void checkTideIntegrity(LocationEntity location, FetchWindow window) {
        try {
            List<TideExtremeEntity> merged = tideExtremeRepository
                    .findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                            location.getId(), window.from().minusDays(1), window.to());
            for (TideService.Adjacency adjacency : TideService.sameKindAdjacencies(merged)) {
                LOG.warn("Tide integrity: consecutive {} extremes at {} and {} for {} — an extreme "
                        + "is missing between them (window {} to {}, {})",
                        adjacency.first().getType(),
                        adjacency.first().getEventTime(), adjacency.second().getEventTime(),
                        location.getName(), window.from(), window.to(), window.reason());
            }
        } catch (RuntimeException e) {
            // Logged with the throwable: the merge itself has already succeeded and is unaffected,
            // so this line is the only trace that the check did not run.
            LOG.warn("Tide integrity check failed for {} — the merge itself succeeded",
                    location.getName(), e);
        }
    }

    /**
     * Backfills historical tide data for a location by fetching 7-day chunks going back
     * 12 months from today. Skips any chunk whose days the stored tides already cover.
     *
     * <p>Uses the WorldTides {@code date} parameter (ISO date) and {@code days=7} rather
     * than epoch {@code start} + {@code length}, following the API's preferred date mode.
     *
     * @param location the coastal location to backfill
     * @param jobRun   the parent job run for metrics tracking, or {@code null}
     * @return the number of 7-day chunks actually fetched (skipped chunks not counted)
     */
    public int backfillTideExtremes(LocationEntity location, JobRunEntity jobRun) {
        return backfill(location, jobRun).chunks();
    }

    /**
     * As {@link #backfillTideExtremes}, but says how the backfill ended. It stops early, asking for
     * no further chunk, when WorldTides refuses the account or the place
     * ({@link WorldTidesRefusals}), or when {@value #BACKFILL_MAX_CONSECUTIVE_FAILURES} requests in a
     * row fail. What it did not fetch is left for the next backfill.
     *
     * @param location the coastal location to backfill
     * @param jobRun   the parent job run for metrics tracking, or {@code null}
     * @return {@code STORED} when every chunk was asked for or already stored (a lone chunk may have
     *         failed), {@code FAILED} when this location stopped early, {@code ACCOUNT_REFUSED} or
     *         {@code NOT_CONFIGURED} when nothing more should be asked for any location
     */
    public TideFetchResult backfillTideExtremesWithOutcome(LocationEntity location, JobRunEntity jobRun) {
        return backfill(location, jobRun).result();
    }

    /** What one location's backfill fetched and how it ended. */
    private record Backfill(int chunks, TideFetchResult result) {
    }

    private Backfill backfill(LocationEntity location, JobRunEntity jobRun) {
        String apiKey = worldTidesProperties.getApiKey();
        if (apiKey == null || apiKey.isBlank()) {
            LOG.warn("WorldTides API key not configured — skipping backfill for {}",
                    location.getName());
            return new Backfill(0, TideFetchResult.notConfigured());
        }

        LocationEntity.TidePoint point = location.getEffectiveTidePoint();
        LocalDate today = LocalDate.now(clock);
        LocalDate startDate = firstChunkStart(location.getId(), today.minusMonths(12));
        int chunksFetched = 0;
        int failuresInARow = 0;
        TideFetchResult result = TideFetchResult.stored(null);

        for (LocalDate chunkStart = startDate; chunkStart.isBefore(today);
                chunkStart = chunkStart.plusDays(BACKFILL_CHUNK_DAYS)) {
            Chunk chunk = backfillChunk(location, point, chunkStart, apiKey, jobRun);
            ChunkOutcome outcome = chunk.outcome();
            if (outcome == ChunkOutcome.STORED) {
                chunksFetched++;
                failuresInARow = 0;
            } else if (outcome == ChunkOutcome.FAILED) {
                failuresInARow++;
            }
            if (outcome == ChunkOutcome.ACCOUNT_REFUSED || outcome == ChunkOutcome.PLACE_REFUSED
                    || failuresInARow >= BACKFILL_MAX_CONSECUTIVE_FAILURES) {
                LOG.warn("Backfill stopped for {} at {} — {}, {} failure(s) in a row; the next backfill "
                        + "asks for the rest", location.getName(), chunkStart, outcome, failuresInARow);
                result = outcome == ChunkOutcome.ACCOUNT_REFUSED
                        ? TideFetchResult.accountRefused(chunk.refusal()) : TideFetchResult.failed();
                break;
            }
        }

        LOG.info("Backfill complete for {} — {} chunks fetched",
                location.getName(), chunksFetched);
        return new Backfill(chunksFetched, result);
    }

    /**
     * The first chunk's start: {@code yearAgo}, moved back by up to six days onto the 7-day grid of
     * the location's latest stored backfill chunk, so that a resumed backfill asks for the very weeks
     * still missing. Cut differently, the week straddling the end of what an earlier run stored is asked
     * for again, and finishing the year can take one request more.
     */
    private LocalDate firstChunkStart(Long locationId, LocalDate yearAgo) {
        return tideFetchRepository
                .findFirstByLocationIdAndSuccessTrueAndReasonInOrderByFetchedAtDescIdDesc(
                        locationId, List.of(TideFetchEntity.BACKFILL))
                .map(row -> yearAgo.minusDays(Math.floorMod(
                        ChronoUnit.DAYS.between(row.getWindowFrom().toLocalDate(), yearAgo),
                        BACKFILL_CHUNK_DAYS)))
                .orElse(yearAgo);
    }

    /**
     * Backfills one 7-day chunk starting at {@code chunkStart}. A call that failed or returned
     * nothing usable is recorded as a failure row and logged. A week the stored tides already cover
     * ({@link TideCoverage}) is not asked for. A backfill only inserts the tides it does not hold, so nothing is
     * deleted and no integrity check runs. A chunk counts as stored once its rows are saved, even if
     * recording or logging it then throws.
     */
    private Chunk backfillChunk(LocationEntity location, LocationEntity.TidePoint point,
            LocalDate chunkStart, String apiKey, JobRunEntity jobRun) {
        LocalDateTime windowFrom = chunkStart.atStartOfDay();
        LocalDateTime windowTo = chunkStart.plusDays(BACKFILL_CHUNK_DAYS).atStartOfDay();

        List<TideExtremeEntity> held = tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                location.getId(), windowFrom.minus(TideCoverage.LONGEST_GAP), windowTo.plus(TideCoverage.LONGEST_GAP));
        // Only the days before today are history; from today on the forward refresh looks after the store.
        LocalDateTime today = LocalDate.now(clock).atStartOfDay();
        if (TideCoverage.covers(held.stream().map(TideExtremeEntity::getEventTime).toList(), windowFrom,
                windowTo.isBefore(today) ? windowTo : today)) {
            LOG.debug("Backfill skip {} {} — data exists", location.getName(), chunkStart);
            return Chunk.SKIPPED;
        }

        FetchWindow window = new FetchWindow(windowFrom, windowTo, TideFetchEntity.BACKFILL, "backfill");
        long callStartMs = System.currentTimeMillis();
        String tideUrl = backfillUrl(chunkStart, point, apiKey);
        boolean stored = false;

        try {
            WorldTidesResponse response = callBackfill(point, chunkStart.toString(), apiKey);
            long durationMs = System.currentTimeMillis() - callStartMs;

            if (unusable(response, window)) {
                recordMetrics(jobRun, location, runId -> jobRunService.logApiCall(runId,
                        ServiceName.WORLD_TIDES, HttpExchange.get(tideUrl, durationMs, statusOf(response)),
                        CallOutcome.failed("Non-200 status on backfill")));
                LOG.warn("Backfill failed for {} at {} — status={}",
                        location.getName(), chunkStart, statusOf(response));
                recordFetch(location, window, point, response, false, 0, null);
                return failedChunk(statusOf(response));
            }

            List<TideExtremeEntity> entities = notHeld(toExtremeEntities(location.getId(), response, window), held);
            tideExtremeRepository.saveAll(entities);
            stored = true;
            recordFetch(location, window, point, response, true, entities.size(), null);

            recordMetrics(jobRun, location, runId -> jobRunService.logApiCall(runId,
                    ServiceName.WORLD_TIDES, HttpExchange.get(tideUrl, durationMs, 200), CallOutcome.ok()));
            // Last, so that if it throws, the stored chunk already has its success row and metrics.
            onExtremesWritten.accept(location.getId());

            LOG.info("Backfill {} {} — {} extremes stored",
                    location.getName(), chunkStart, entities.size());
            return Chunk.STORED;

        } catch (Exception e) {
            if (stored) {
                // The tides are saved: nothing was lost, so this is not a failed request.
                LOG.warn("Backfill {} {} stored, but what followed failed", location.getName(), chunkStart, e);
                return Chunk.STORED;
            }
            long durationMs = System.currentTimeMillis() - callStartMs;
            backfillFailed(location, window, point, jobRun, tideUrl, durationMs, e);
            return failedChunk(getStatusCode(e));
        }
    }

    /** The fetched tides with no stored tide at the same turn: two turns are never so near. */
    private static List<TideExtremeEntity> notHeld(List<TideExtremeEntity> fetched, List<TideExtremeEntity> held) {
        return fetched.stream().filter(next -> held.stream().noneMatch(old -> Duration
                .between(old.getEventTime(), next.getEventTime()).abs().compareTo(TideCoverage.SAME_TIDE) <= 0))
                .toList();
    }

    /** What a chunk that stored nothing amounts to, by the status WorldTides gave, if any. */
    private static Chunk failedChunk(Integer status) {
        if (WorldTidesRefusals.refusesAccount(status)) {
            return new Chunk(ChunkOutcome.ACCOUNT_REFUSED, status);
        }
        return new Chunk(WorldTidesRefusals.refusesPlace(status)
                ? ChunkOutcome.PLACE_REFUSED : ChunkOutcome.FAILED, null);
    }

    /** The backfill request URL as logged to {@code job_run} metrics, with the API key masked. */
    private String backfillUrl(LocalDate chunkStart, LocationEntity.TidePoint point, String apiKey) {
        return "https://" + WORLDTIDES_HOST + "/api/v3?extremes&date="
                + chunkStart + "&lat=" + point.lat() + "&lon=" + point.lng()
                + "&days=" + BACKFILL_CHUNK_DAYS + "&key=" + maskKey(apiKey);
    }

    /** Makes the backfill {@code extremes} call for the 7-day chunk starting at the ISO date. */
    private WorldTidesResponse callBackfill(LocationEntity.TidePoint point, String dateParam,
            String apiKey) {
        return restClient.get()
                .uri(uriBuilder -> uriBuilder
                        .scheme("https").host(WORLDTIDES_HOST).path("/api/v3")
                        .queryParam("extremes")
                        .queryParam("date", dateParam)
                        .queryParam("lat", point.lat())
                        .queryParam("lon", point.lng())
                        .queryParam("days", BACKFILL_CHUNK_DAYS)
                        .queryParam("key", apiKey)
                        .build())
                .retrieve()
                .body(WorldTidesResponse.class);
    }

    /**
     * Handles an exception thrown by a backfill chunk: logs the failed call and a warning with
     * key-redacted messages and records a failure row. The chunk date is the window's start, which
     * is the chunk's first day at midnight.
     */
    private void backfillFailed(LocationEntity location, FetchWindow window, LocationEntity.TidePoint point,
            JobRunEntity jobRun, String tideUrl, long durationMs, Exception e) {
        recordMetrics(jobRun, location, runId -> jobRunService.logApiCall(runId, ServiceName.WORLD_TIDES,
                HttpExchange.get(tideUrl, durationMs, getStatusCode(e)),
                CallOutcome.failed(SecretRedactor.redactKeys(e.getMessage()))));
        LOG.warn("Backfill failed for {} at {}: {}",
                location.getName(), window.from().toLocalDate(), SecretRedactor.redactKeys(e.getMessage()));
        recordFetch(location, window, point, null, false, 0, null);
    }

    /**
     * Extracts the HTTP status code from an exception, if available.
     *
     * @param e the exception
     * @return the HTTP status code, or null if not available
     */
    private Integer getStatusCode(Exception e) {
        if (e instanceof RestClientResponseException rex) {
            return rex.getStatusCode().value();
        }
        return null;
    }
}
