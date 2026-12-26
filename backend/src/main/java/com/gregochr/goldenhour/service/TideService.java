package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.WorldTidesProperties;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.entity.TideExtremeType;
import com.gregochr.goldenhour.entity.TideState;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.TideData;
import com.gregochr.goldenhour.model.TideFetchResult;
import com.gregochr.goldenhour.model.TideSourceChange;
import com.gregochr.goldenhour.model.TideStats;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import com.gregochr.goldenhour.repository.TideFetchRepository;
import com.gregochr.goldenhour.util.DayScopedMemo;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.client.RestClient;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.OptionalDouble;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Consumer;
import java.util.stream.Collectors;

/**
 * Reads and classifies tide extremes for coastal locations from the {@code tide_extreme} table.
 *
 * <p>At forecast evaluation time, {@link #deriveTideData} looks up the stored extremes to
 * classify the tide state and find the next high and low tides — without calling the external
 * API on every run.
 *
 * <p>HIGH: solar event is within {@value #HIGH_LOW_THRESHOLD_MINUTES} minutes of a stored HIGH extreme.
 * LOW: solar event is within {@value #HIGH_LOW_THRESHOLD_MINUTES} minutes of a stored LOW extreme.
 * MID: everything else — tide is neither fully in nor fully out.
 *
 * <p><strong>Façade over two collaborators.</strong> Fetching from the WorldTides vendor API and
 * merging the response into {@code tide_extreme} lives in {@link WorldTidesIngestionService} —
 * this class delegates {@link #fetchAndStoreTideExtremes} and {@link #backfillTideExtremes} to
 * it unchanged. Every existing caller keeps calling {@code TideService}; nothing had to migrate.
 * {@code sameKindAdjacencies}/{@code Adjacency} stay defined here (rather than moving with
 * {@code checkTideIntegrity}) because {@code TideServiceTest} references them by this class's
 * name directly.
 *
 * <p>The tide-stats arithmetic now lives in the package-private {@link TideStatsCalculator} and the
 * HIGH/LOW/MID classification, mid-point geometry and next/nearest-extreme rules in the package-private
 * {@link TideClassifier}; this class keeps its public and package-private entry points and delegates to them.
 */
@Service
public class TideService {

    private static final Logger LOG = LoggerFactory.getLogger(TideService.class);

    /** Days either side of the solar event time to query from the DB. */
    private static final long QUERY_WINDOW_DAYS = TideExtremeSnapshot.READ_WINDOW_DAYS;

    /**
     * Minutes within which the solar event is classified as HIGH or LOW tide,
     * and within which the midpoint between consecutive extremes is considered mid-tide.
     */
    private static final long HIGH_LOW_THRESHOLD_MINUTES = 60;

    private final TideExtremeRepository tideExtremeRepository;
    private final WorldTidesIngestionService ingestionService;
    private final Clock clock;
    private final TideStatsCalculator statsCalculator;

    /**
     * Each location's {@link #getTideStats} answer for the current UTC day, keyed by location id.
     *
     * <p>The answer is a pure function of the stored extremes and of the day: the sample is bounded
     * at the start of today UTC, so it can only change when a row is written to {@code tide_extreme}
     * or when the day rolls. The memo turns over on the day by itself and is evicted by
     * {@link #evictTideStats(Long)} on every write path, so a backfill cannot be served stale
     * percentiles. Before it existed {@code getTideStats} was three queries per call, one of which
     * pulls every stored high water for the location into Java, and one "Coming up" build asked for
     * it hundreds of times.
     */
    private final DayScopedMemo<Long, Optional<TideStats>> statsMemo = new DayScopedMemo<>();

    /**
     * Callers whose own caches are derived from stored tide extremes and must be dropped when one
     * changes. Registered by those caches themselves, because they depend on this service and not
     * the other way round.
     */
    private final List<Runnable> writeListeners = new CopyOnWriteArrayList<>();

    /**
     * Constructs a {@code TideService}.
     *
     * <p>Builds its own {@link WorldTidesIngestionService} from the same four dependencies
     * rather than having Spring inject one, so this constructor's signature — and the tests that
     * call it directly — do not have to change. Because {@code WorldTidesIngestionService} is
     * stateless (it only wraps these injected collaborators), this private instance behaves
     * identically to the separately Spring-managed bean of the same class.
     *
     * <p>⚠️ Because this instance is built with {@code new} rather than resolved through the
     * Spring context, calls made through it do not go through {@code WorldTidesIngestionService}'s
     * own {@code @Transactional} proxy. The transaction boundary for
     * {@link #fetchAndStoreTideExtremes} therefore comes from {@code @Transactional} on the
     * delegating method below — which runs on this ({@code TideService}'s) own proxy — not from
     * the annotation on the ingestion class. Do not remove either one.
     *
     * @param restClient             shared RestClient for outbound HTTP calls
     * @param tideExtremeRepository  repository for persisted tide extremes
     * @param tideFetchRepository    repository for the per-call WorldTides fetch provenance log (read side)
     * @param tideFetchRecorder      isolated, best-effort writer of that log; a Spring bean, so its
     *                               transaction boundary applies even though this class builds the
     *                               ingestion service with {@code new}
     * @param worldTidesProperties   WorldTides API configuration
     * @param jobRunService          service for recording API call metrics
     */
    @Autowired
    public TideService(RestClient restClient, TideExtremeRepository tideExtremeRepository,
            TideFetchRepository tideFetchRepository, TideFetchRecorder tideFetchRecorder,
            WorldTidesProperties worldTidesProperties, JobRunService jobRunService) {
        this(restClient, tideExtremeRepository, tideFetchRepository, tideFetchRecorder, worldTidesProperties,
                jobRunService, Clock.systemUTC());
    }

    /**
     * Constructs a {@code TideService} reading "now" from the given clock, so tests can pin the day
     * the fetch window and the stats cutoff are measured from. Production uses the system UTC clock
     * (the public constructor); the clock must be in UTC.
     *
     * @param restClient             shared RestClient for outbound HTTP calls
     * @param tideExtremeRepository  repository for persisted tide extremes
     * @param tideFetchRepository    repository for the per-call WorldTides fetch provenance log (read side)
     * @param tideFetchRecorder      isolated, best-effort writer of that log
     * @param worldTidesProperties   WorldTides API configuration
     * @param jobRunService          service for recording API call metrics
     * @param clock                  source of the current UTC instant
     */
    TideService(RestClient restClient, TideExtremeRepository tideExtremeRepository,
            TideFetchRepository tideFetchRepository, TideFetchRecorder tideFetchRecorder,
            WorldTidesProperties worldTidesProperties, JobRunService jobRunService, Clock clock) {
        this.tideExtremeRepository = tideExtremeRepository;
        this.clock = clock;
        this.statsCalculator = new TideStatsCalculator(tideExtremeRepository);
        this.ingestionService = new WorldTidesIngestionService(
                restClient, tideExtremeRepository, tideFetchRepository, tideFetchRecorder, worldTidesProperties,
                jobRunService,
                this::evictTideStats, clock);
    }

    /**
     * Sets who is told the status of each fetch or backfill call that stored nothing, {@code null} when WorldTides
     * gave none. {@code WorldTidesRefusalAlert} calls this once from its constructor.
     *
     * @param listener given the status; must be cheap and must not throw
     */
    public void onFailedStatus(Consumer<Integer> listener) {
        ingestionService.onFailedStatus(listener);
    }

    /**
     * Registers a callback to run whenever stored tide extremes change, after the change is
     * committed (or immediately when there is no transaction).
     *
     * <p>For caches built over {@code tide_extreme} that sit above this service in the dependency
     * graph, such as {@code TideSizeIndex}'s measured sizes and {@code TideRunPeakHistory}'s run
     * peaks. They call this once from their constructors and are never deregistered: every one is a
     * singleton that lives as long as this service.
     *
     * @param listener drops the caller's derived state; must be cheap and must not throw
     */
    public void onTideExtremesChanged(Runnable listener) {
        writeListeners.add(listener);
    }

    /**
     * Drops the cached statistics for one location and tells every registered derived cache that the
     * stored extremes changed.
     *
     * <p>Called by every code path that inserts or deletes {@code tide_extreme} rows (the weekly
     * forward refresh and the 12-month backfill, both through {@link WorldTidesIngestionService}).
     * Inside a transaction the eviction waits for the transaction to <em>complete</em>, committed or
     * rolled back: evicting at the write would let a concurrent reader re-cache the old rows before
     * the commit lands, and a rollback must not leave an entry computed from rows that never
     * existed. Outside a transaction it happens at once.
     *
     * @param locationId the location whose extremes changed
     */
    public void evictTideStats(Long locationId) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCompletion(int status) {
                    dropDerivedState(locationId);
                }
            });
        } else {
            dropDerivedState(locationId);
        }
    }

    private void dropDerivedState(Long locationId) {
        statsMemo.evict(locationId);
        writeListeners.forEach(Runnable::run);
    }

    /**
     * Fetches the forward tide window from WorldTides for a coastal location and merges them
     * into the {@code tide_extreme} table, replacing only the overlapping window while
     * preserving historical data.
     *
     * <p>If the WorldTides API key is not configured, or if the API call fails or returns
     * a non-200 status, no rows are deleted or written — the existing data is preserved, except after
     * a tide point move of more than 2 km, when the tides stored for the old point are deleted.
     *
     * <p>Delegates to {@link WorldTidesIngestionService#fetchAndStoreTideExtremes(LocationEntity)}.
     *
     * @param location the coastal location to fetch tide data for
     * @return the source change the fetch detected, or {@code null} when none
     */
    @Transactional
    public TideSourceChange fetchAndStoreTideExtremes(LocationEntity location) {
        return ingestionService.fetchAndStoreTideExtremes(location);
    }

    /**
     * As {@link #fetchAndStoreTideExtremes(LocationEntity)}, but always in a transaction of its own.
     *
     * <p>For a caller running in a transaction's after-commit callback (the admin tide-point edit): there the
     * finished transaction is still bound to the thread, so a plain {@code REQUIRED} method would join it and
     * its writes would never be committed.
     *
     * @param location the coastal location to fetch tide data for
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void fetchAndStoreTideExtremesInNewTransaction(LocationEntity location) {
        // The returned source change is ignored on purpose: an admin edit never raises a tide-source alert.
        ingestionService.fetchAndStoreTideExtremes(location);
    }

    /**
     * Fetches the forward tide window from WorldTides for a coastal location and merges them
     * into the {@code tide_extreme} table, replacing only the overlapping window while
     * preserving historical data. Optionally tracks the API call in a job run.
     *
     * <p>If the WorldTides API key is not configured, or if the API call fails or returns
     * a non-200 status, no rows are deleted or written — the existing data is preserved, except after
     * a tide point move of more than 2 km, when the tides stored for the old point are deleted.
     *
     * <p>Delegates to
     * {@link WorldTidesIngestionService#fetchAndStoreTideExtremes(LocationEntity, JobRunEntity)}.
     *
     * @param location the coastal location to fetch tide data for
     * @param jobRun   the parent job run for metrics tracking, or {@code null}
     * @return the source change the fetch detected, or {@code null} when none
     */
    @Transactional
    public TideSourceChange fetchAndStoreTideExtremes(LocationEntity location, JobRunEntity jobRun) {
        return ingestionService.fetchAndStoreTideExtremes(location, jobRun);
    }

    /**
     * As {@link #fetchAndStoreTideExtremes(LocationEntity, JobRunEntity)}, but says what the fetch amounted to.
     *
     * @param location the coastal location to fetch tide data for
     * @param jobRun   the parent job run for metrics tracking, or {@code null}
     * @return the outcome: stored, not needed, failed, or not attempted for want of an API key
     */
    @Transactional
    public TideFetchResult fetchAndStoreTideExtremesWithOutcome(LocationEntity location, JobRunEntity jobRun) {
        return ingestionService.fetchAndStoreTideExtremesWithOutcome(location, jobRun);
    }

    /**
     * Delegates to {@link WorldTidesIngestionService#resolveFetchWindow}. Kept here, package-
     * private, purely so {@code TideFetchWindowTest} can keep exercising it directly against a
     * {@code TideService} instance without change.
     *
     * @param locationId the location primary key
     * @param pin        the location's own coordinates
     * @param point      the effective tide point WorldTides would be asked about
     * @param startOfDay start of today, UTC
     * @param windowEnd  the target horizon
     * @return the span to fetch, or {@code null} when coverage already reaches the horizon
     */
    WorldTidesIngestionService.FetchWindow resolveFetchWindow(Long locationId,
            LocationEntity.TidePoint pin, LocationEntity.TidePoint point,
            LocalDateTime startOfDay, LocalDateTime windowEnd) {
        return ingestionService.resolveFetchWindow(locationId, pin, point, startOfDay, windowEnd);
    }

    /**
     * A same-type pair of consecutive tide extremes — the physically impossible sequence a lost
     * extreme leaves behind, since tides alternate HIGH and LOW.
     *
     * @param first  the earlier extreme
     * @param second the later extreme of the same {@link TideExtremeType}
     */
    record Adjacency(TideExtremeEntity first, TideExtremeEntity second) {
    }

    /**
     * Finds adjacent same-type extremes in a chronologically ordered list.
     *
     * <p>Package-private, static and pure so the scan can be unit-tested without a database.
     * Same-type adjacency only — no time-gap heuristic, since a long gap between alternating
     * kinds is legal (neap tides, or a location far from the equator).
     *
     * <p>Called by {@link WorldTidesIngestionService}'s post-merge integrity check, which reads
     * back the just-fetched span and logs a WARN for every anomaly this finds. Kept here rather
     * than moving with that check because {@code TideServiceTest} exercises it directly against
     * this class's name.
     *
     * @param ordered tide extremes in ascending event-time order
     * @return one {@link Adjacency} per same-type consecutive pair, in the order found
     */
    static List<Adjacency> sameKindAdjacencies(List<TideExtremeEntity> ordered) {
        List<Adjacency> found = new ArrayList<>();
        for (int i = 0; i < ordered.size() - 1; i++) {
            TideExtremeEntity current = ordered.get(i);
            TideExtremeEntity next = ordered.get(i + 1);
            if (current.getType() == next.getType()) {
                found.add(new Adjacency(current, next));
            }
        }
        return found;
    }

    /**
     * Backfills historical tide data for a location by fetching 7-day chunks going back
     * 12 months from today. Skips any chunk where data already exists in the database.
     *
     * <p>Delegates to {@link WorldTidesIngestionService#backfillTideExtremes}.
     *
     * @param location the coastal location to backfill
     * @param jobRun   the parent job run for metrics tracking, or {@code null}
     * @return the number of 7-day chunks actually fetched (skipped chunks not counted)
     */
    public int backfillTideExtremes(LocationEntity location, JobRunEntity jobRun) {
        return ingestionService.backfillTideExtremes(location, jobRun);
    }

    /**
     * As {@link #backfillTideExtremes}, but says how the backfill ended.
     * Delegates to {@link WorldTidesIngestionService#backfillTideExtremesWithOutcome}.
     *
     * @param location the coastal location to backfill
     * @param jobRun   the parent job run for metrics tracking, or {@code null}
     * @return how the backfill ended
     */
    public TideFetchResult backfillTideExtremesWithOutcome(LocationEntity location, JobRunEntity jobRun) {
        return ingestionService.backfillTideExtremesWithOutcome(location, jobRun);
    }

    /**
     * How far each location's stored tides reach: the time of its latest stored extreme.
     *
     * @param locationIds the locations asked about
     * @return the latest time by location id; a location with no stored tide is absent
     */
    public Map<Long, LocalDateTime> storedTideReach(List<Long> locationIds) {
        return tideExtremeRepository.findLatestEventTimes(locationIds).stream()
                .collect(Collectors.toMap(row -> (Long) row[0], row -> (LocalDateTime) row[1]));
    }

    /**
     * Returns {@code true} if any tide extremes are stored for the given location.
     *
     * <p>Called at startup to decide whether a tide fetch is needed — avoids redundant
     * API calls when the {@code tide_extreme} table already has data for this location.
     *
     * @param locationId the location primary key
     * @return {@code true} if the {@code tide_extreme} table has at least one row for this location
     */
    public boolean hasStoredExtremes(Long locationId) {
        return tideExtremeRepository.existsByLocationId(locationId);
    }

    /**
     * Returns all tide extremes for a location on the given UTC calendar day, ordered chronologically.
     *
     * <p>Used by {@code TideController} to serve the daily tide schedule for a specific date.
     * The query window is midnight-to-midnight UTC, so extremes that straddle midnight
     * (e.g. a low tide at 01:15) appear on the day they actually occur.
     *
     * @param locationId the location primary key
     * @param date       the UTC calendar day to query
     * @return tide extremes for that day in chronological order; empty list if none stored
     */
    public List<TideExtremeEntity> getTidesForDate(Long locationId, java.time.LocalDate date) {
        LocalDateTime from = date.atStartOfDay();
        LocalDateTime to = date.plusDays(1).atStartOfDay().minusNanos(1);
        return tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                locationId, from, to);
    }

    /**
     * Derives tide data for a coastal location at a solar event time using stored extremes.
     *
     * <p>Queries the {@code tide_extreme} table for extremes within
     * {@value #QUERY_WINDOW_DAYS} days either side of the event time.
     * Returns empty if no extremes are stored (e.g. weekly refresh not yet run).
     *
     * @param locationId the location primary key
     * @param eventTime  UTC time of sunrise or sunset
     * @return Optional containing TideData if extremes are available, empty otherwise
     */
    public Optional<TideData> deriveTideData(Long locationId, LocalDateTime eventTime) {
        return deriveTideData(locationId, eventTime, HIGH_LOW_THRESHOLD_MINUTES);
    }

    /**
     * Derives tide data using an elevation-based window instead of the default ±60 min.
     *
     * @param locationId    the location primary key
     * @param eventTime     UTC time of sunrise or sunset
     * @param windowMinutes the combined blue+golden hour half-width in minutes
     * @return Optional containing TideData if extremes are available, empty otherwise
     */
    public Optional<TideData> deriveTideData(Long locationId, LocalDateTime eventTime,
            long windowMinutes) {
        List<TideExtremeEntity> extremes = fetchExtremesAround(locationId, eventTime);
        if (extremes.isEmpty()) {
            LOG.warn("No tide extremes in DB for locationId={} around {}", locationId, eventTime);
            return Optional.empty();
        }
        return Optional.of(buildTideData(extremes, eventTime, windowMinutes));
    }

    /**
     * Tide data classified at two alignment windows from a single extremes fetch.
     *
     * @param tight   tide data classified at the tight alignment window
     * @param widened tide data classified at the widened alignment window
     * @param midpointOffsetMinutes signed minutes from the event to the nearest bracketing
     *                              midpoint of the same fetched extremes, or {@code null} when fewer
     *                              than two extremes were read
     * @param levelMetres water height at the event from the same fetched extremes, or {@code null}
     *                    when they give none
     */
    public record DualWindowTideData(TideData tight, TideData widened, Long midpointOffsetMinutes,
            Double levelMetres) {

        /**
         * The two classifications and the midpoint offset, with no water level.
         *
         * @param tight                 tide data classified at the tight alignment window
         * @param widened               tide data classified at the widened alignment window
         * @param midpointOffsetMinutes signed minutes to the nearest bracketing midpoint, or null
         */
        public DualWindowTideData(TideData tight, TideData widened, Long midpointOffsetMinutes) {
            this(tight, widened, midpointOffsetMinutes, null);
        }

        /**
         * The two classifications with no midpoint offset.
         *
         * @param tight   tide data classified at the tight alignment window
         * @param widened tide data classified at the widened alignment window
         */
        public DualWindowTideData(TideData tight, TideData widened) {
            this(tight, widened, null);
        }
    }

    /**
     * Derives tide data at two alignment windows from a <em>single</em> extremes fetch.
     *
     * <p>The underlying extremes query depends only on {@code locationId} and {@code eventTime}
     * (a fixed ± day range), never on the window — so both windows classify the <em>same</em>
     * fetched tide curve. This lets the single tide-fact derivation seam obtain the tight-window
     * snapshot and the widened-window alignment flag without fetching twice.
     *
     * @param locationId           the location primary key
     * @param eventTime            UTC time of sunrise or sunset
     * @param tightWindowMinutes   the tight alignment window half-width in minutes
     * @param widenedWindowMinutes the widened alignment window half-width in minutes
     * @return both tide-data classifications, or empty if no extremes are available
     */
    public Optional<DualWindowTideData> deriveDualWindowTideData(Long locationId,
            LocalDateTime eventTime, long tightWindowMinutes, long widenedWindowMinutes) {
        return dualWindowFrom(fetchExtremesAround(locationId, eventTime), locationId, eventTime,
                tightWindowMinutes, widenedWindowMinutes);
    }

    /**
     * As {@link #deriveDualWindowTideData(Long, LocalDateTime, long, long)}, reading the extremes
     * from a build-scoped {@link TideExtremeSnapshot} instead of querying. Equivalent by
     * construction: the snapshot answers the identical inclusive range.
     *
     * @param locationId           the location primary key
     * @param eventTime            UTC time of sunrise or sunset
     * @param tightWindowMinutes   the tight alignment window half-width in minutes
     * @param widenedWindowMinutes the widened alignment window half-width in minutes
     * @param snapshot             the build's snapshot
     * @return both tide-data classifications, or empty if no extremes are available
     */
    public Optional<DualWindowTideData> deriveDualWindowTideData(Long locationId,
            LocalDateTime eventTime, long tightWindowMinutes, long widenedWindowMinutes,
            TideExtremeSnapshot snapshot) {
        return dualWindowFrom(fetchExtremesAround(locationId, eventTime, snapshot), locationId,
                eventTime, tightWindowMinutes, widenedWindowMinutes);
    }

    private Optional<DualWindowTideData> dualWindowFrom(List<TideExtremeEntity> extremes,
            Long locationId, LocalDateTime eventTime, long tightWindowMinutes,
            long widenedWindowMinutes) {
        if (extremes.isEmpty()) {
            LOG.warn("No tide extremes in DB for locationId={} around {}", locationId, eventTime);
            return Optional.empty();
        }
        OptionalDouble level = TideWaterLevel.heightAt(extremes, eventTime);
        return Optional.of(new DualWindowTideData(
                buildTideData(extremes, eventTime, tightWindowMinutes),
                buildTideData(extremes, eventTime, widenedWindowMinutes),
                TideClassifier.computeMidpointOffsetMinutes(extremes, eventTime),
                level.isPresent() ? level.getAsDouble() : null));
    }

    /**
     * Loads one {@link TideExtremeSnapshot} for the given coastal locations over the window that
     * covers every read around a solar event on any of the given dates, with a single query (none
     * for no ids or no dates). The public entry for callers outside this package, such as the
     * batch collector, since {@code TideExtremeSnapshot.load} is package-private.
     *
     * @param locationIds the coastal location primary keys to cover (nulls are ignored)
     * @param dates       the dates the caller will read, in any order
     * @return the snapshot, covering no locations when either argument is empty
     */
    public TideExtremeSnapshot snapshotFor(Collection<Long> locationIds, Collection<LocalDate> dates) {
        List<Long> ids = dates.isEmpty() ? List.of()
                : locationIds.stream().filter(Objects::nonNull).toList();
        TideExtremeSnapshot.Window window = dates.isEmpty()
                ? new TideExtremeSnapshot.Window(LocalDateTime.MIN, LocalDateTime.MIN)
                : TideExtremeSnapshot.windowFor(dates.stream().sorted().toList());
        return TideExtremeSnapshot.load(tideExtremeRepository, ids, window);
    }

    /**
     * Fetches the stored tide extremes around an event time. The query range depends only on
     * {@code locationId} and {@code eventTime} (a fixed ± day window), never on the alignment
     * window — so the same fetched curve can be classified at any number of windows.
     *
     * @param locationId the location primary key
     * @param eventTime  UTC time of the solar event
     * @return the stored extremes in the ± day range, ascending by event time (possibly empty)
     */
    private List<TideExtremeEntity> fetchExtremesAround(Long locationId, LocalDateTime eventTime) {
        return tideExtremeRepository
                .findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                        locationId,
                        eventTime.minusDays(QUERY_WINDOW_DAYS),
                        eventTime.plusDays(QUERY_WINDOW_DAYS));
    }

    /**
     * As {@link #fetchExtremesAround(Long, LocalDateTime)}, reading the same ± day range from the
     * build's snapshot (which falls back to the live query for anything it did not load).
     *
     * @param locationId the location primary key
     * @param eventTime  UTC time of the solar event
     * @param snapshot   the build's snapshot
     * @return the extremes in the ± day range, ascending by event time (possibly empty)
     */
    private List<TideExtremeEntity> fetchExtremesAround(Long locationId, LocalDateTime eventTime,
            TideExtremeSnapshot snapshot) {
        return snapshot.between(tideExtremeRepository, locationId,
                eventTime.minusDays(QUERY_WINDOW_DAYS), eventTime.plusDays(QUERY_WINDOW_DAYS));
    }

    /**
     * Computes whether the tide state aligns with the location's photographer preference.
     *
     * <p>For {@link TideType#MID}, alignment requires the solar event to be within
     * {@value #HIGH_LOW_THRESHOLD_MINUTES} minutes of the midpoint between consecutive
     * HIGH and LOW extremes — not merely "not HIGH and not LOW".
     *
     * <p>A location that wants every {@link TideType} (HIGH, MID and LOW) suits any tide, so it is
     * always aligned, including at the gaps between the three bands.
     *
     * @param tideData          the tide data snapshot at the solar event time
     * @param locationTideTypes the location's acceptable tide states
     * @return true if the tide state matches any of the location's preferences
     */
    public boolean calculateTideAligned(TideData tideData, Set<TideType> locationTideTypes) {
        if (locationTideTypes.isEmpty()) {
            return false;
        }
        if (TideType.coversEveryState(locationTideTypes)) {
            return true;
        }
        TideState tideState = tideData.tideState();
        return locationTideTypes.stream().anyMatch(pref -> switch (pref) {
            case HIGH -> tideState == TideState.HIGH;
            case LOW -> tideState == TideState.LOW;
            case MID -> tideData.nearMidPoint();
        });
    }

    /**
     * Computes aggregate tide height statistics for a location from stored extremes
     * that have already occurred.
     *
     * <p>Returns empty if no past extremes are stored for the location.
     *
     * <p><strong>Past extremes only, deliberately.</strong> The sample stops at the start
     * of today (UTC), so the spring and king thresholds derived here are a climatology over
     * observed history rather than a figure that moves with the forward fetch window. Before
     * this bound the aggregates ran over every row in {@code tide_extreme}, which meant
     * changing {@code WorldTidesIngestionService.FETCH_LENGTH_SECONDS} silently re-classified
     * spring and king tides everywhere they are read. See {@code TideExtremeRepository
     * .findHeightStatsByLocationIdAndTypeBefore} for the full rationale.
     *
     * <p>Note this makes the statistics weakest for a newly added coastal location, which
     * has no history until the first backfill runs — the same locations for which the old
     * unbounded query was strongest. That trade is intended: a threshold that quietly
     * depends on the fetch horizon is the worse failure, because nothing on screen
     * attributes a moved badge to it.
     *
     * <p><strong>Thresholds need a whole cycle; averages do not.</strong> The spring and king
     * thresholds are withheld until {@value TideStatsCalculator#MIN_HIGHS_FOR_THRESHOLDS} past high waters exist
     * — one spring–neap cycle — while the mean, max and min are reported from whatever history
     * there is. Without that floor, bounding the sample would have replaced one silent failure
     * with a louder one: a location fetched forward-only reports two high waters on its second
     * day, and two neap samples put the spring threshold below almost every later high water.
     *
     * <p><strong>Cached per location per UTC day.</strong> The answer cannot change within a day
     * except by a write to {@code tide_extreme}, so it is memoised and evicted by
     * {@link #evictTideStats(Long)} from every write path. A caller that needs the figures to
     * reflect a write made by some other route must call that method after it commits.
     *
     * @param locationId the location primary key
     * @return Optional containing TideStats if data is available, empty otherwise
     */
    public Optional<TideStats> getTideStats(Long locationId) {
        LocalDate cutoffDate = LocalDate.now(clock);
        return statsMemo.get(cutoffDate, locationId, () -> statsCalculator.compute(locationId, cutoffDate));
    }

    /**
     * Computes the p-th percentile from a sorted (ascending) list of values using
     * linear interpolation between nearest ranks.
     *
     * @param sorted ascending-sorted list of values (must not be empty)
     * @param p      percentile (0–100)
     * @return the interpolated percentile value
     */
    static BigDecimal percentile(List<BigDecimal> sorted, double p) {
        return TideStatsCalculator.percentile(sorted, p);
    }

    /**
     * Builds a {@link TideData} snapshot from a list of stored tide extremes at an event time.
     *
     * <p>Package-private for unit testing.
     *
     * @param extremes  stored tide extremes in chronological order
     * @param eventTime UTC time of the solar event
     * @return tide data snapshot including state, mid-point proximity, and next high/low events
     */
    TideData buildTideData(List<TideExtremeEntity> extremes, LocalDateTime eventTime) {
        return buildTideData(extremes, eventTime, HIGH_LOW_THRESHOLD_MINUTES);
    }

    /**
     * Builds a tide data snapshot using an elevation-based window.
     *
     * @param extremes      stored tide extremes in chronological order
     * @param eventTime     UTC time of the solar event
     * @param windowMinutes the alignment window half-width in minutes
     * @return tide data snapshot
     */
    TideData buildTideData(List<TideExtremeEntity> extremes, LocalDateTime eventTime,
            long windowMinutes) {
        return TideClassifier.buildTideData(extremes, eventTime, windowMinutes);
    }

    /**
     * Finds the tide extreme of the given type that is closest in time to {@code eventTime},
     * within a ±12-hour search window.
     *
     * <p>Package-private for unit testing.
     *
     * @param extremes  stored tide extremes in chronological order
     * @param type      the type of extreme to search for (HIGH or LOW)
     * @param eventTime UTC time of the solar event
     * @return the UTC time of the nearest matching extreme within ±12 hours, or null if none found
     */
    LocalDateTime findNearestExtreme(List<TideExtremeEntity> extremes,
            TideExtremeType type, LocalDateTime eventTime) {
        return TideClassifier.findNearestExtreme(extremes, type, eventTime);
    }

    /**
     * Classifies the tide state at {@code eventTime} given a list of stored extremes.
     *
     * <p>Package-private for unit testing. Every production caller supplies its own window through
     * the overload below — the ±{@value #HIGH_LOW_THRESHOLD_MINUTES}-minute default is the
     * documented rule, not a path anything currently takes.
     *
     * @param extremes  stored tide extremes around the event time
     * @param eventTime UTC time of the solar event
     * @return HIGH, LOW, or MID
     */
    TideState classifyTideState(List<TideExtremeEntity> extremes, LocalDateTime eventTime) {
        return classifyTideState(extremes, eventTime, HIGH_LOW_THRESHOLD_MINUTES);
    }

    /**
     * Classifies the tide state using an elevation-based window width; the single tide-state rule,
     * documented on {@link TideClassifier#classifyTideState}.
     *
     * @param extremes      stored tide extremes around the event time
     * @param eventTime     UTC time of the solar event
     * @param windowMinutes the alignment window half-width in minutes
     * @return HIGH, LOW, or MID
     */
    TideState classifyTideState(List<TideExtremeEntity> extremes, LocalDateTime eventTime,
            long windowMinutes) {
        return TideClassifier.classifyTideState(extremes, eventTime, windowMinutes);
    }

    /**
     * Signed minutes from {@code eventTime} to the midpoint of whichever consecutive pair of
     * stored extremes brackets it most closely, or {@code null} when fewer than two extremes are
     * given. Positive when the midpoint falls after {@code eventTime}. Package-private and static
     * so {@code TideServiceTest} can exercise the geometry directly, without a database; the
     * rule itself lives in {@link TideClassifier#computeMidpointOffsetMinutes}.
     *
     * @param extremes  stored tide extremes, in chronological order
     * @param eventTime UTC time of the solar event
     * @return the signed minutes to the nearest bracketing midpoint, or {@code null} when fewer
     *     than two extremes are given
     */
    static Long computeMidpointOffsetMinutes(List<TideExtremeEntity> extremes,
            LocalDateTime eventTime) {
        return TideClassifier.computeMidpointOffsetMinutes(extremes, eventTime);
    }

    /**
     * Signed minutes from {@code eventTime} to the midpoint of whichever consecutive pair of this
     * location's stored extremes brackets it most closely — the raw distance behind a MID-want's
     * {@code nearMidPoint} flag, for a caller that already knows alignment held (via {@link
     * TideData#nearMidPoint()}) and wants to measure how well-centred it is.
     *
     * <p>Re-fetches the location's stored extremes: a second query beyond {@link
     * #deriveDualWindowTideData}'s single fetch, over the identical ± day range (see {@link
     * #fetchExtremesAround}). Reserve it for the case that actually needs the figure — {@link
     * com.gregochr.goldenhour.service.TideFactDeriver}'s {@code tideAlignmentQuality}, computed
     * only for a MID-aligned slot — rather than calling it on every coastal location.
     *
     * @param locationId the location primary key
     * @param eventTime  UTC time of the solar event
     * @return the signed minutes to the nearest bracketing midpoint, or empty when fewer than two
     *     extremes are stored around the event
     */
    public Optional<Long> nearestMidpointOffsetMinutes(Long locationId, LocalDateTime eventTime) {
        List<TideExtremeEntity> extremes = fetchExtremesAround(locationId, eventTime);
        if (extremes.isEmpty()) {
            return Optional.empty();
        }
        return Optional.ofNullable(computeMidpointOffsetMinutes(extremes, eventTime));
    }

    /**
     * As {@link #nearestMidpointOffsetMinutes(Long, LocalDateTime)}, reading the extremes from a
     * build-scoped {@link TideExtremeSnapshot} instead of querying.
     *
     * @param locationId the location primary key
     * @param eventTime  UTC time of the solar event
     * @param snapshot   the build's snapshot
     * @return the signed minutes to the nearest bracketing midpoint, or empty when fewer than two
     *     extremes are stored around the event
     */
    public Optional<Long> nearestMidpointOffsetMinutes(Long locationId, LocalDateTime eventTime,
            TideExtremeSnapshot snapshot) {
        List<TideExtremeEntity> extremes = fetchExtremesAround(locationId, eventTime, snapshot);
        if (extremes.isEmpty()) {
            return Optional.empty();
        }
        return Optional.ofNullable(computeMidpointOffsetMinutes(extremes, eventTime));
    }
}
