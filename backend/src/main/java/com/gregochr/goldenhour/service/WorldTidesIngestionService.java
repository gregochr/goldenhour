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
import com.gregochr.goldenhour.util.SecretRedactor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.client.RestClient;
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
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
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
     * How long a location may go without a full re-fetch of its forward window.
     *
     * <p>The weekly refresh normally extends only the tail, because tide predictions are
     * deterministic and re-buying stored days costs credits and row churn for an identical
     * result. The one thing a tail fetch can never pick up is an upstream revision to a station's
     * harmonic constants — rare, but "never" is a strong word — so the whole window is re-seeded
     * on this cadence as cheap insurance.
     *
     * <p>⚠️ Bounded above by {@link #ALMANAC_HORIZON_DAYS}, and not independently choosable. The
     * staleness clock reads the oldest {@code fetched_at} among rows still inside the forward
     * window, so its own evidence ages out of its own query: a stamp can only ever be as old as
     * the horizon. Set this above the horizon and the re-seed can never fire.
     */
    private static final int RESEED_INTERVAL_DAYS = 90;

    /**
     * How far before the frontier extreme the tail fetch starts, so every weekly fetch re-buys one
     * stored week and compares it with what is stored (diff-on-write, tide-source-integrity-plan P2).
     *
     * <p>This also keeps the frontier strictly inside the requested span instead of exactly on its
     * boundary: on 2026-08-10 WorldTides did not return the extreme at exactly {@code start}, and
     * the inclusive delete had already removed it — see
     * {@code docs/engineering/tide-frontier-extreme-loss-plan.md}.
     *
     * <p>Billing is {@code ceil(days / 7)}, so the overlap costs about one extra credit per location
     * per week. The start is still clamped to {@code startOfDay}: the delete is derived from it and
     * must never reach stored history.
     */
    private static final int TAIL_OVERLAP_DAYS = 7;

    /**
     * Largest difference, in degrees, at which two coordinates still count as the same point.
     * About 0.1 m on the ground: wide enough to absorb a double that went through a database
     * column, far narrower than any deliberate move of a pin or tide point.
     */
    private static final double POINT_TOLERANCE_DEGREES = 1e-6;

    /** The reason codes of forward fetches; a history backfill is deliberately absent. */
    private static final List<String> FORWARD_REASONS = List.of(
            TideFetchEntity.SEED, TideFetchEntity.RESEED, TideFetchEntity.TAIL,
            TideFetchEntity.POINT_CHANGE);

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
    }

    /**
     * Fetches the forward tide window ({@link #FETCH_LENGTH_SECONDS}) from WorldTides for a
     * coastal location and merges
     * them into the {@code tide_extreme} table, replacing only the overlapping window
     * while preserving historical data.
     *
     * <p>If the WorldTides API key is not configured, or if the API call fails or returns
     * a non-200 status, no rows are deleted or written — the existing data is preserved.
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
     * <p>If the WorldTides API key is not configured, or if the API call fails or returns
     * a non-200 status, no rows are deleted or written — the existing data is preserved.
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
            LOG.debug("Tide coverage for {} already reaches {} — no fetch needed",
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

            if (unusable(response)) {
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
        List<TideExtremeEntity> entities = toExtremeEntities(location.getId(), response);

        // Both reads happen before the delete: the stored values are about to be replaced, and
        // the previous forward row is still the latest because this fetch's own is written
        // only after the merge.
        Optional<TideFetchEntity> previous = previousForwardFetch(location);
        TideDiff diff = diffAgainstStored(location, window, entities);

        // Delete only the span just fetched, preserving both historical data and the
        // forward days this fetch did not ask for. window.from() is never before
        // startOfDay, so backfilled history can never fall inside this range.
        tideExtremeRepository.deleteByLocationIdAndEventTimeBetween(
                location.getId(), window.from(), window.to());
        tideExtremeRepository.saveAll(entities);
        // The delete above is a write even when the batch saved nothing.
        onExtremesWritten.accept(location.getId());

        checkTideIntegrity(location, window);

        // After the merge has returned, so a merge that throws leaves no success row behind.
        recordFetch(location, window, point, response, true, entities.size(), diff);

        if (jobRun != null) {
            // Priced from the credits WorldTides itself reports, not a flat per-call figure:
            // this endpoint bills one credit per seven days of data, so the cost moves with
            // FETCH_LENGTH_SECONDS and a fixed price cannot follow it.
            jobRunService.logMeteredApiCall(jobRun.getId(), ServiceName.WORLD_TIDES,
                    HttpExchange.get(tideUrl, durationMs, 200), CallOutcome.ok(),
                    response.getCallCount());
        }

        LOG.info("Stored {} tide extremes for {} ({} to {}, {} credit(s)) — atlas={} station={} "
                        + "answered for ({}, {})",
                entities.size(), location.getName(), window.from().toLocalDate(),
                window.to().toLocalDate(),
                response.getCallCount() != null ? response.getCallCount() : "?",
                response.getAtlas(), response.getStation(),
                response.getResponseLat(), response.getResponseLon());

        return TideFetchResult.stored(
                detectChange(location, point, response, previous.orElse(null), diff));
    }

    /**
     * Handles a forward response that arrived but carried no usable data (no body, non-200 status
     * or no extremes): logs the metered call with the status, warns, records a failure row and
     * returns {@link TideFetchResult#failed()}. Nothing is deleted or written, so existing data is
     * preserved.
     */
    private TideFetchResult forwardUnusable(LocationEntity location, FetchWindow window,
            LocationEntity.TidePoint point, WorldTidesResponse response, JobRunEntity jobRun,
            String tideUrl, long durationMs) {
        String errorMsg = "WorldTides returned status=" + statusOf(response);
        if (jobRun != null) {
            jobRunService.logMeteredApiCall(jobRun.getId(), ServiceName.WORLD_TIDES,
                    HttpExchange.get(tideUrl, durationMs, statusOf(response)),
                    CallOutcome.failed(errorMsg),
                    response != null ? response.getCallCount() : null);
        }
        LOG.warn("WorldTides returned no usable data for {} (status={})",
                location.getName(), statusOf(response));
        recordFetch(location, window, point, response, false, 0, null);
        return TideFetchResult.failed();
    }

    /**
     * Handles an exception thrown by the forward call or its merge: logs the failed call with a
     * key-redacted message, warns, records a failure row and returns {@link TideFetchResult#failed()}.
     */
    private TideFetchResult forwardFailed(LocationEntity location, FetchWindow window,
            LocationEntity.TidePoint point, JobRunEntity jobRun, long durationMs, Exception e) {
        String errorMsg = SecretRedactor.redactKeys(
                e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName());
        if (jobRun != null) {
            Integer statusCode = getStatusCode(e);
            jobRunService.logApiCall(jobRun.getId(), ServiceName.WORLD_TIDES,
                    HttpExchange.get("https://" + WORLDTIDES_HOST + "/api/v3", durationMs, statusCode),
                    CallOutcome.failed(errorMsg));
        }
        LOG.warn("Failed to fetch tide extremes for {}: {}", location.getName(), errorMsg);
        recordFetch(location, window, point, null, false, 0, null);
        return TideFetchResult.failed();
    }

    /**
     * Maps the High and Low extremes of a response to entities for one location, stamping them all
     * with a single {@code fetchedAt} read so one fetch's rows share one timestamp. Entries of any
     * other type, or with none, are dropped.
     */
    private List<TideExtremeEntity> toExtremeEntities(Long locationId, WorldTidesResponse response) {
        LocalDateTime fetchedAt = LocalDateTime.now(clock);
        return response.getExtremes().stream()
                .filter(e -> e.getType() != null
                        && ("High".equalsIgnoreCase(e.getType())
                                || "Low".equalsIgnoreCase(e.getType())))
                .map(e -> TideExtremeEntity.builder()
                        .locationId(locationId)
                        .eventTime(Instant.ofEpochSecond(e.getDt())
                                .atZone(ZoneOffset.UTC)
                                .toLocalDateTime())
                        .heightMetres(BigDecimal.valueOf(e.getHeight())
                                .setScale(HEIGHT_SCALE, RoundingMode.HALF_UP))
                        .type("High".equalsIgnoreCase(e.getType())
                                ? TideExtremeType.HIGH : TideExtremeType.LOW)
                        .fetchedAt(fetchedAt)
                        .build())
                .toList();
    }

    /** Whether a response carries nothing to store: no body, a non-200 status or no extremes list. */
    private static boolean unusable(WorldTidesResponse response) {
        return response == null || response.getStatus() != 200 || response.getExtremes() == null;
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
     * The latest successful forward fetch of the location, read before this fetch's own row exists.
     * Never throws: without it a source change cannot be seen, which is better than no fetch.
     */
    private Optional<TideFetchEntity> previousForwardFetch(LocationEntity location) {
        try {
            return tideFetchRepository.findFirstByLocationIdAndSuccessTrueAndReasonInOrderByFetchedAtDescIdDesc(
                    location.getId(), FORWARD_REASONS);
        } catch (RuntimeException e) {
            LOG.warn("Could not read the previous WorldTides fetch of {} — source-change detection skipped",
                    location.getName(), e);
            return Optional.empty();
        }
    }

    /**
     * Compares the stored extremes about to be deleted with the ones just fetched, over the window
     * about to be replaced. Skipped (returns {@code null}) for {@code SEED}, where nothing is stored, and
     * {@code POINT_CHANGE}, where a difference is expected. Never throws.
     */
    private TideDiff diffAgainstStored(LocationEntity location, FetchWindow window,
            List<TideExtremeEntity> fresh) {
        if (TideFetchEntity.SEED.equals(window.code()) || TideFetchEntity.POINT_CHANGE.equals(window.code())) {
            return null;
        }
        try {
            List<TideExtremeEntity> stored = tideExtremeRepository
                    .findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                            location.getId(), window.from(), window.to());
            return TideDiff.compute(stored, fresh);
        } catch (RuntimeException e) {
            LOG.warn("Tide diff failed for {} — the merge proceeds without it", location.getName(), e);
            return null;
        }
    }

    /**
     * Decides whether this fetch is worth an admin alert, and builds its entry. Alert state lives in
     * the provenance log itself: a difference is reported only when the previous successful forward
     * fetch did not already show one, and a source change only when it differs from that previous
     * fetch at the same request point. The next fetch then reads this fetch's row, so a persisting
     * difference is not repeated until a fetch has shown none.
     */
    private TideSourceChange detectChange(LocationEntity location, LocationEntity.TidePoint point,
            WorldTidesResponse response, TideFetchEntity previous, TideDiff diff) {
        String sourceChange = describeSourceChange(previous, point, response);
        boolean timingChange = diff != null && diff.changed()
                && (previous == null || !previous.showedChange());
        if (sourceChange == null && !timingChange) {
            return null;
        }
        List<String> examples = timingChange
                ? diff.examples().stream().map(WorldTidesIngestionService::describePair).toList()
                : List.of();
        return new TideSourceChange(location.getName(), sourceChange, examples);
    }

    /**
     * Describes an atlas, station or response-point change against the previous forward fetch, or
     * returns {@code null}. Only meaningful at the same request point, and only when the previous row
     * recorded a source at all.
     */
    private static String describeSourceChange(TideFetchEntity previous, LocationEntity.TidePoint point,
            WorldTidesResponse response) {
        if (!comparableSource(previous, point)) {
            return null;
        }
        List<String> parts = new ArrayList<>();
        if (!Objects.equals(previous.getAtlas(), response.getAtlas())) {
            parts.add("atlas " + previous.getAtlas() + " -> " + response.getAtlas());
        }
        if (!Objects.equals(previous.getStation(), response.getStation())) {
            parts.add("station " + previous.getStation() + " -> " + response.getStation());
        }
        if (responsePointMoved(previous, response)) {
            parts.add("response point (" + previous.getResponseLat() + ", " + previous.getResponseLng()
                    + ") -> (" + response.getResponseLat() + ", " + response.getResponseLon() + ")");
        }
        return parts.isEmpty() ? null : String.join("; ", parts);
    }

    /**
     * Whether the previous forward fetch can be compared with this one: it exists, was made at the
     * same request point, and recorded a source (atlas, station or response point) at all.
     */
    private static boolean comparableSource(TideFetchEntity previous, LocationEntity.TidePoint point) {
        return previous != null && previous.getRequestLat() != null && previous.getRequestLng() != null
                && samePoint(new LocationEntity.TidePoint(previous.getRequestLat(), previous.getRequestLng()),
                        point)
                && (previous.getAtlas() != null || previous.getStation() != null
                        || previous.getResponseLat() != null);
    }

    /**
     * Whether both fetches recorded a response point and the two differ by more than the point
     * tolerance. A missing coordinate on either side is not a move.
     */
    private static boolean responsePointMoved(TideFetchEntity previous, WorldTidesResponse response) {
        return previous.getResponseLat() != null && previous.getResponseLng() != null
                && response.getResponseLat() != null && response.getResponseLon() != null
                && !samePoint(new LocationEntity.TidePoint(previous.getResponseLat(), previous.getResponseLng()),
                        new LocationEntity.TidePoint(response.getResponseLat(), response.getResponseLon()));
    }

    private static String describePair(TideDiff.Pair pair) {
        long lagMinutes = Duration.between(pair.beforeTime(), pair.afterTime()).toMinutes();
        return String.format(Locale.ROOT, "%s %s UTC -> %s UTC (%+d min), %s m -> %s m",
                pair.type(), pair.beforeTime(), pair.afterTime(), lagMinutes,
                pair.beforeHeight().toPlainString(), pair.afterHeight().toPlainString());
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
     * Decides what span to fetch: the whole forward window, only the tail beyond what is stored,
     * or nothing at all.
     *
     * <p>Package-private so the decision can be tested without an HTTP call — it is the half of
     * the refresh that determines both the credit cost and what gets deleted.
     *
     * <p><strong>The tail starts {@value #TAIL_OVERLAP_DAYS} days before the frontier
     * extreme.</strong> Production showed WorldTides does not reliably return an extreme at
     * exactly {@code start} — an extremum at the window's first instant has no left-hand sample
     * to be detected against, and/or recomputation can shift it a second earlier. The delete's
     * lower bound is still {@code window.from()} and still inclusive, so the frontier row is
     * still deleted; the margin only moves that bound to sit strictly below the frontier instead
     * of on top of it, so the frontier is now genuinely inside the requested span and comes back
     * in the response regardless of WorldTides' boundary semantics. It also still prevents a
     * {@code uq_tide_extreme} violation on re-insert. Since P2 the margin is a whole stored week,
     * which the fetch compares with what is stored before replacing it, so a weekly tail spans
     * fourteen days plus up to one inter-extreme gap and bills three credits rather than two.
     *
     * <p>⚠️ Every branch returns a window whose {@code from} is at or after {@code startOfDay}.
     * The delete is derived from it, and stored history sits strictly before that bound, so the
     * merge can only ever extend forwards. Widening this backwards would destroy the 12-month
     * backfill.
     *
     * <p><strong>A moved tide point comes first.</strong> If {@code point} differs (beyond
     * {@value #POINT_TOLERANCE_DEGREES} degrees) from the request point of the location's latest
     * successful <em>forward</em> fetch, the stored window answers a different question and the
     * whole forward window is re-seeded with reason {@code POINT_CHANGE}, whatever else is true
     * (including no frontier at all, or coverage already at the horizon). A location with no
     * forward fetch on record is taken to have been fetched at its {@code pin}, so a location that
     * has never had a tide point does not re-seed on first deploy. A {@code BACKFILL} row never
     * counts: it describes history, not the forward window.
     *
     * @param locationId the location primary key
     * @param pin        the location's own coordinates
     * @param point      the coordinates WorldTides would be asked about now (the effective point)
     * @param startOfDay start of today, UTC
     * @param windowEnd  the target horizon
     * @return the span to fetch, or {@code null} when coverage already reaches the horizon
     */
    FetchWindow resolveFetchWindow(Long locationId, LocationEntity.TidePoint pin,
            LocationEntity.TidePoint point, LocalDateTime startOfDay, LocalDateTime windowEnd) {
        Optional<TideFetchEntity> lastForward = tideFetchRepository
                .findFirstByLocationIdAndSuccessTrueAndReasonInOrderByFetchedAtDescIdDesc(
                        locationId, FORWARD_REASONS);
        LocationEntity.TidePoint lastRequested = lastForward
                .filter(row -> row.getRequestLat() != null && row.getRequestLng() != null)
                .map(row -> new LocationEntity.TidePoint(row.getRequestLat(), row.getRequestLng()))
                .orElse(pin);
        if (!samePoint(lastRequested, point)) {
            return new FetchWindow(startOfDay, windowEnd, TideFetchEntity.POINT_CHANGE,
                    "re-seed — tide point changed");
        }

        LocalDateTime frontier = tideExtremeRepository
                .findLatestEventTimeFrom(locationId, startOfDay);
        if (frontier == null) {
            // No forward data: a new coastal location, or one whose data has aged out. Same path
            // for both rather than two that can drift apart.
            return new FetchWindow(startOfDay, windowEnd, TideFetchEntity.SEED,
                    "seed — no forward data");
        }

        LocalDateTime oldestFetch = tideExtremeRepository
                .findOldestFetchedAtFrom(locationId, startOfDay);
        // The null arm is unreachable today — fetched_at is NOT NULL and both queries share a
        // predicate, so a non-null frontier guarantees a row here. Kept as the safe default if
        // that column ever becomes nullable: unknown age means re-seed, not skip.
        if (oldestFetch == null
                || oldestFetch.isBefore(startOfDay.minusDays(RESEED_INTERVAL_DAYS))) {
            return new FetchWindow(startOfDay, windowEnd, TideFetchEntity.RESEED,
                    "re-seed — forward window is stale");
        }

        if (!frontier.isBefore(windowEnd)) {
            // Already at the horizon. Happens when the refresh runs twice in a day, and after a
            // re-seed. Returning null skips the API call entirely rather than buying a zero-day
            // window.
            return null;
        }
        LocalDateTime from = frontier.minusDays(TAIL_OVERLAP_DAYS);
        if (from.isBefore(startOfDay)) {
            from = startOfDay;          // preserves the "never reaches backwards" invariant
        }
        return new FetchWindow(from, windowEnd, TideFetchEntity.TAIL,
                "tail — extending stored coverage");
    }

    private static boolean samePoint(LocationEntity.TidePoint a, LocationEntity.TidePoint b) {
        return Math.abs(a.lat() - b.lat()) <= POINT_TOLERANCE_DEGREES
                && Math.abs(a.lng() - b.lng()) <= POINT_TOLERANCE_DEGREES;
    }

    /**
     * Reads back the just-merged span, including the seam with pre-existing rows, and logs a
     * WARN for every same-type adjacency found.
     *
     * <p>Called immediately after the delete+save so a hole left by the merge — such as the
     * frontier extreme {@link #TAIL_OVERLAP_DAYS} was added to stop losing — is caught the
     * week it happens rather than sitting silent for months. Deliberately no auto-repair: this is
     * a smoke detector, not a sprinkler system.
     *
     * <p><strong>It catches its own failures rather than leaning on the caller's catch.</strong>
     * The enclosing block does more than swallow: it logs a <em>failed</em> WorldTides API call to
     * {@code job_run} metrics and skips the successful one, so a read-back that threw would report
     * a call that was made, billed and merged as an API failure, with no credit count. A
     * diagnostic must never be able to misreport the operation it is diagnosing.
     *
     * <p>What this fixes is the <em>misreport</em>, not durability. This method runs inside the
     * caller's transaction, so a read-back failure that also poisons that transaction still rolls
     * the merge and its success row back together — restoring the log row in that case needs a
     * {@code REQUIRES_NEW} boundary on the metrics write, which is a credit-handling change and a
     * separate piece of work.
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
     * 12 months from today. Skips any chunk where data already exists in the database.
     *
     * <p>Uses the WorldTides {@code date} parameter (ISO date) and {@code days=7} rather
     * than epoch {@code start} + {@code length}, following the API's preferred date mode.
     *
     * @param location the coastal location to backfill
     * @param jobRun   the parent job run for metrics tracking, or {@code null}
     * @return the number of 7-day chunks actually fetched (skipped chunks not counted)
     */
    public int backfillTideExtremes(LocationEntity location, JobRunEntity jobRun) {
        String apiKey = worldTidesProperties.getApiKey();
        if (apiKey == null || apiKey.isBlank()) {
            LOG.warn("WorldTides API key not configured — skipping backfill for {}",
                    location.getName());
            return 0;
        }

        LocationEntity.TidePoint point = location.getEffectiveTidePoint();
        LocalDate today = LocalDate.now(clock);
        LocalDate startDate = today.minusMonths(12);
        int chunksFetched = 0;

        for (LocalDate chunkStart = startDate; chunkStart.isBefore(today);
                chunkStart = chunkStart.plusDays(BACKFILL_CHUNK_DAYS)) {
            if (backfillChunk(location, point, chunkStart, apiKey, jobRun)) {
                chunksFetched++;
            }
        }

        LOG.info("Backfill complete for {} — {} chunks fetched",
                location.getName(), chunksFetched);
        return chunksFetched;
    }

    /**
     * Backfills one 7-day chunk starting at {@code chunkStart}. Returns {@code false} when the chunk
     * was skipped because data already exists, or when the call failed or returned nothing usable
     * (recorded as a failure row and logged); returns {@code true} once the chunk is stored. A
     * backfill only inserts, so nothing is deleted and no integrity check runs. A chunk counts as
     * fetched once its rows are saved, even if recording or logging it then throws (the old loop
     * incremented at that point).
     */
    private boolean backfillChunk(LocationEntity location, LocationEntity.TidePoint point,
            LocalDate chunkStart, String apiKey, JobRunEntity jobRun) {
        LocalDateTime windowFrom = chunkStart.atStartOfDay();
        LocalDateTime windowTo = chunkStart.plusDays(BACKFILL_CHUNK_DAYS).atStartOfDay();

        if (tideExtremeRepository.existsByLocationIdAndEventTimeBetween(
                location.getId(), windowFrom, windowTo)) {
            LOG.debug("Backfill skip {} {} — data exists", location.getName(), chunkStart);
            return false;
        }

        FetchWindow window = new FetchWindow(windowFrom, windowTo, TideFetchEntity.BACKFILL, "backfill");
        long callStartMs = System.currentTimeMillis();
        String tideUrl = backfillUrl(chunkStart, point, apiKey);
        boolean stored = false;

        try {
            WorldTidesResponse response = callBackfill(point, chunkStart.toString(), apiKey);
            long durationMs = System.currentTimeMillis() - callStartMs;

            if (unusable(response)) {
                if (jobRun != null) {
                    jobRunService.logApiCall(jobRun.getId(), ServiceName.WORLD_TIDES,
                            HttpExchange.get(tideUrl, durationMs, statusOf(response)),
                            CallOutcome.failed("Non-200 status on backfill"));
                }
                LOG.warn("Backfill failed for {} at {} — status={}",
                        location.getName(), chunkStart, statusOf(response));
                recordFetch(location, window, point, response, false, 0, null);
                return false;
            }

            List<TideExtremeEntity> entities = toExtremeEntities(location.getId(), response);
            tideExtremeRepository.saveAll(entities);
            onExtremesWritten.accept(location.getId());
            stored = true;
            recordFetch(location, window, point, response, true, entities.size(), null);

            if (jobRun != null) {
                jobRunService.logApiCall(jobRun.getId(), ServiceName.WORLD_TIDES,
                        HttpExchange.get(tideUrl, durationMs, 200),
                        CallOutcome.ok());
            }

            LOG.info("Backfill {} {} — {} extremes stored",
                    location.getName(), chunkStart, entities.size());
            return true;

        } catch (Exception e) {
            long durationMs = System.currentTimeMillis() - callStartMs;
            backfillFailed(location, window, point, jobRun, tideUrl, durationMs, e);
            return stored;
        }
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
        if (jobRun != null) {
            Integer statusCode = getStatusCode(e);
            jobRunService.logApiCall(jobRun.getId(), ServiceName.WORLD_TIDES,
                    HttpExchange.get(tideUrl, durationMs, statusCode),
                    CallOutcome.failed(SecretRedactor.redactKeys(e.getMessage())));
        }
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
