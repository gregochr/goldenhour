package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.model.TideFetchResult;
import com.gregochr.goldenhour.model.TideSourceChange;
import com.gregochr.goldenhour.service.notification.AdminAlertService;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Scheduled job targets for the weekly tide refresh and the daily briefing (registered
 * with the {@link DynamicSchedulerService}), plus the two admin-triggered tide runs: the
 * refresh ({@link #startTideRefresh}) and the backfill.
 *
 * <p>The synchronous forecast wrappers that used to live here (near-term, distant and
 * weather runs, plus the exchange-rate warm-up) were removed after the v2.12
 * consolidation onto the Anthropic Batch API pipeline
 * ({@link com.gregochr.goldenhour.service.batch.ScheduledBatchEvaluationService}) left
 * them dormant with no callers — their {@code @Scheduled} triggers had already been
 * commented out. The synchronous per-slot engine behind the admin manual runs was deleted in
 * 2026-10 (see {@code docs/engineering/sync-engine-retirement-plan.md}); the
 * {@code stability_snapshot} write contract is owned by the shared
 * {@link com.gregochr.goldenhour.service.batch.GridCellStabilityService}.
 */
@Service
public class ScheduledForecastService {

    private static final Logger LOG = LoggerFactory.getLogger(ScheduledForecastService.class);

    private final TideService tideService;
    private final LocationService locationService;
    private final JobRunService jobRunService;
    private final DynamicSchedulerService dynamicSchedulerService;
    private final AdminAlertService adminAlertService;
    private final TideGaugeCheckService tideGaugeCheckService;
    private final WorldTidesRefusalAlert refusalAlert;

    /**
     * True from the moment a tide refresh is accepted until it finishes, whichever route started
     * it: the {@code tide_refresh} schedule, the Scheduler screen's Run Now, or the admin
     * {@code POST /api/forecast/run/tide}.
     *
     * <p>Two refreshes that reach a location before either has committed it both find the
     * window uncovered, so both spend a WorldTides request on it, and each deletes and re-inserts
     * that window in its own transaction under {@code uq_tide_extreme (location_id, event_time)}.
     * The slower one's inserts can then collide with the rows the faster one wrote, and its run
     * logs a failure for a location that was in fact refreshed.
     *
     * <p>An {@link AtomicBoolean} rather than a lock because the admin route accepts the run on
     * the request thread and releases it on the executor's thread, and a lock is owned by the
     * thread that took it. It covers the roster-wide refresh only: the 12-month backfill, and the
     * single-location fetch {@code LocationService} makes when a coastal location is added or
     * edited, are outside it.
     */
    private final AtomicBoolean tideRefreshRunning = new AtomicBoolean(false);

    /**
     * Constructs a {@code ScheduledForecastService}.
     *
     * @param tideService              the service that fetches and stores tide extremes
     * @param locationService          the service providing persisted locations
     * @param jobRunService            the service for tracking job run metrics
     * @param dynamicSchedulerService  the dynamic scheduler for job registration
     * @param adminAlertService        sends the one tide source-change alert a refresh may raise
     * @param tideGaugeCheckService    the weekly gauge check run at the end of each tide refresh
     * @param refusalAlert             told when a tide run stops on a refused account
     */
    public ScheduledForecastService(TideService tideService, LocationService locationService,
            JobRunService jobRunService,
            DynamicSchedulerService dynamicSchedulerService, AdminAlertService adminAlertService,
            TideGaugeCheckService tideGaugeCheckService, WorldTidesRefusalAlert refusalAlert) {
        this.tideService = tideService;
        this.locationService = locationService;
        this.jobRunService = jobRunService;
        this.dynamicSchedulerService = dynamicSchedulerService;
        this.adminAlertService = adminAlertService;
        this.tideGaugeCheckService = tideGaugeCheckService;
        this.refusalAlert = refusalAlert;
    }

    /**
     * Registers the tide refresh job with the dynamic scheduler.
     */
    @PostConstruct
    void registerJobs() {
        dynamicSchedulerService.registerJobTarget("tide_refresh", this::refreshTideExtremes);
    }

    /**
     * Refreshes the forward tide window of extremes from WorldTides for every enabled
     * SEASCAPE location that has a tide preference set.
     *
     * <p>Runs once a week (default: Monday at 02:00 UTC).
     *
     * <p>Not "all coastal locations", despite what this said for a long time and what the
     * {@code tide_refresh} scheduler row still said until V139: the filter below requires the
     * SEASCAPE tag as well as a non-empty tide type, so a coastal LANDSCAPE or WATERFALL
     * location is skipped.
     *
     * <p>Does nothing if a tide refresh is already running (see {@link #tideRefreshRunning}).
     * This is the scheduler's target, so the refusal can only be logged: Run Now has already
     * answered "triggered" by the time it runs.
     */
    public void refreshTideExtremes() {
        if (!tideRefreshRunning.compareAndSet(false, true)) {
            LOG.warn("Tide refresh already running — skipping concurrent trigger");
            SchedulerFireOutcome.report(SchedulerFireStatus.SKIPPED, "Already running — skipped");
            return;
        }
        try {
            doRefreshTideExtremes();
        } finally {
            tideRefreshRunning.set(false);
        }
    }

    /**
     * Starts a tide refresh on {@code executor} unless one is already running — the admin
     * {@code POST /api/forecast/run/tide} route, which answers before the refresh finishes.
     *
     * <p>The guard is taken here, on the caller's thread, and released by the task when it ends,
     * so the answer this returns is the truth at the moment it is given: there is no window
     * between "accepted" and "started" in which a second trigger could also be accepted.
     *
     * @param executor the executor to run the refresh on
     * @return {@code true} if the refresh was accepted, {@code false} if one was already running
     */
    public boolean startTideRefresh(Executor executor) {
        if (!tideRefreshRunning.compareAndSet(false, true)) {
            LOG.warn("Tide refresh already running — refusing admin trigger");
            return false;
        }
        try {
            CompletableFuture.runAsync(() -> {
                try {
                    doRefreshTideExtremes();
                } finally {
                    tideRefreshRunning.set(false);
                }
            }, executor);
        } catch (RuntimeException | Error e) {
            // Rejected before it ran (or the thread could not be made), so the task's own
            // finally never will.
            tideRefreshRunning.set(false);
            throw e;
        }
        return true;
    }

    /**
     * How many account refusals in a row stop the weekly refresh. Not one: the places are asked
     * shortest reach first, so a single place that is always refused would stay at the head of the
     * queue and starve every other.
     */
    private static final int REFUSALS_THAT_STOP_A_REFRESH = 2;

    private void doRefreshTideExtremes() {
        JobRunEntity jobRun = jobRunService.startRun(RunType.TIDE, false, null);
        List<LocationEntity> coastal = shortestReachFirst(locationService.findAllEnabled().stream()
                .filter(loc -> loc.getLocationType().contains(LocationType.SEASCAPE))
                .filter(locationService::isCoastal)
                .toList());
        LOG.info("Weekly tide refresh started — {} SEASCAPE coastal location(s)", coastal.size());
        RefreshTally tally = new RefreshTally();
        List<TideSourceChange> changes = new ArrayList<>();

        for (int i = 0; i < coastal.size(); i++) {
            LocationEntity location = coastal.get(i);
            try {
                TideFetchResult result = tideService.fetchAndStoreTideExtremesWithOutcome(location, jobRun);
                if (result.change() != null) {
                    changes.add(result.change());
                }
                tally.add(result);
            } catch (Exception e) {
                LOG.error("Tide refresh failed for {}: {}", location.getName(), e.getMessage(), e);
                tally.addThrown();
            }
            if (tally.refusedInARow == REFUSALS_THAT_STOP_A_REFRESH) {
                tally.stop(coastal.size() - i - 1);
                break;
            }
        }
        refusalAlert.refreshRefused(tally.alertStatus());
        tally.finish();

        if (tally.notFetched > 0) {
            LOG.error("Tide refresh stopped: WorldTides refused the account (key, credits or rate limit) "
                    + "twice in a row — {} of {} location(s) not fetched; their stored tides are left as they "
                    + "are and the next run retries", tally.notFetched, coastal.size());
        }
        jobRunService.completeRun(jobRun, tally.succeeded(), tally.failed + tally.notFetched);
        alertTideSourceChanges(changes);
        LOG.info("Weekly tide refresh complete — {} succeeded, {} failed",
                tally.succeeded(), tally.failed + tally.notFetched);
        reportTideRefresh(tally.refreshed, tally.unchanged, tally.failed, tally.notFetched, tally.notConfigured);
        runGaugeCheck();
    }

    /**
     * Counts one weekly refresh. An account refusal is held back until the next answer shows whether it
     * was a lone one (a failure) or the start of a stop (not fetched).
     */
    private static final class RefreshTally {
        private int refreshed;
        private int unchanged;
        private int notConfigured;
        private int failed;
        private int notFetched;
        private int refusedInARow;
        private Integer keyOrCreditsStatus;

        private void add(TideFetchResult result) {
            TideFetchResult.Status status = result.status();
            if (keyOrCreditsStatus == null && WorldTidesRefusals.needsAnAdmin(result.refusal())) {
                keyOrCreditsStatus = result.refusal();
            }
            switch (status) {
                case STORED -> refreshed++;
                case UNCHANGED -> unchanged++;
                case NOT_CONFIGURED -> notConfigured++;
                case FAILED -> failed++;
                case ACCOUNT_REFUSED -> refusedInARow++;
                default -> throw new IllegalStateException("Unhandled tide fetch status " + status);
            }
            // An unchanged place made no request, so it says nothing either way.
            if (status != TideFetchResult.Status.ACCOUNT_REFUSED && status != TideFetchResult.Status.UNCHANGED) {
                countRefusalsAsFailures();
            }
        }

        private void addThrown() {
            failed++;
            countRefusalsAsFailures();
        }

        /**
         * The refusal to tell an admin about, if the refresh stopped on the account or every place asked was
         * refused; otherwise {@code null}. To be read before {@link #finish}.
         */
        private Integer alertStatus() {
            boolean nothingElseAnswered = refreshed + notConfigured + failed == 0;
            return notFetched > 0 || nothingElseAnswered ? keyOrCreditsStatus : null;
        }

        private void stop(int neverAsked) {
            notFetched = refusedInARow + neverAsked;
            refusedInARow = 0;
        }

        private void finish() {
            countRefusalsAsFailures();
        }

        private void countRefusalsAsFailures() {
            keyOrCreditsStatus = null;
            failed += refusedInARow;
            refusedInARow = 0;
        }

        private int succeeded() {
            return refreshed + unchanged + notConfigured;
        }
    }

    /**
     * Orders the places so that the ones whose stored tides end soonest are asked for first: those with
     * none, then by the date of their latest stored tide. Refusals stop the run, so a fixed order
     * would serve the same places every week and starve the rest. The sort is stable, so places that
     * reach the same date keep the incoming name order. If the reach cannot be read, the name order
     * stands.
     */
    private List<LocationEntity> shortestReachFirst(List<LocationEntity> places) {
        try {
            Map<Long, LocalDateTime> reach =
                    tideService.storedTideReach(places.stream().map(LocationEntity::getId).toList());
            return places.stream()
                    .sorted(Comparator.comparing((LocationEntity place) -> Optional
                            .ofNullable(reach.get(place.getId()))
                            .map(LocalDateTime::toLocalDate)
                            .orElse(LocalDate.MIN)))
                    .toList();
        } catch (RuntimeException e) {
            LOG.warn("Could not read how far stored tides reach — refreshing in name order", e);
            return places;
        }
    }

    /**
     * Reports the refresh: a missing WorldTides key is SKIPPED once for the whole job; otherwise failed
     * fetches (an API failure, no usable data, or a throw) or places left unfetched because WorldTides
     * refused the account make it PARTIAL, or FAILED when none succeeded.
     */
    private static void reportTideRefresh(int refreshed, int unchanged, int failed, int notFetched,
            int notConfigured) {
        if (notConfigured > 0) {
            SchedulerFireOutcome.report(SchedulerFireStatus.SKIPPED, "WorldTides key not configured");
            return;
        }
        String counts = refreshed + " refreshed · " + unchanged + " unchanged";
        if (failed > 0) {
            counts += " · " + failed + " failed";
        }
        if (notFetched > 0) {
            counts += " · " + notFetched + " not fetched: WorldTides refused the account";
        }
        if (failed + notFetched == 0) {
            SchedulerFireOutcome.report(SchedulerFireStatus.SUCCEEDED, counts);
        } else {
            SchedulerFireOutcome.report(
                    refreshed + unchanged == 0 ? SchedulerFireStatus.FAILED : SchedulerFireStatus.PARTIAL,
                    counts);
        }
    }

    /** Runs the gauge check; a failure is logged and never fails the refresh that called it. */
    private void runGaugeCheck() {
        try {
            tideGaugeCheckService.runChecks();
        } catch (Exception e) {
            LOG.warn("Tide gauge check failed — the refresh is unaffected: {}", e.getMessage());
        }
    }

    /**
     * Sends the one tide source-change alert for the refresh that just ended, if any location showed a
     * change. All three routes (the schedule, Run Now, the admin endpoint) end in
     * {@link #doRefreshTideExtremes}, so this is the single send point. An alert failure never fails the
     * refresh.
     */
    private void alertTideSourceChanges(List<TideSourceChange> changes) {
        if (changes.isEmpty()) {
            return;
        }
        try {
            adminAlertService.sendTideSourceChangeAlert(changes);
        } catch (RuntimeException e) {
            LOG.warn("Could not send the tide source-change alert for {} location(s) — the refresh is unaffected",
                    changes.size(), e);
        }
    }

    /**
     * Backfills 12 months of historical tide data for all enabled SEASCAPE locations.
     *
     * <p>Fetches in 7-day chunks, skipping any chunk where data already exists to avoid
     * duplicate WorldTides API charges. Runs asynchronously from the admin UI.
     *
     * <p>A location whose backfill stops early counts as failed. A refusal of the account stops the
     * whole run, and every location not finished counts as failed. The next backfill asks for what is
     * still missing.
     */
    public void backfillTideExtremes() {
        JobRunEntity jobRun = jobRunService.startRun(RunType.TIDE, true, null);
        List<LocationEntity> seascapeCoastal = locationService.findAllEnabled().stream()
                .filter(loc -> loc.getLocationType().contains(LocationType.SEASCAPE))
                .filter(locationService::isCoastal)
                .toList();
        LOG.info("Tide backfill started — {} SEASCAPE location(s)", seascapeCoastal.size());
        int succeeded = 0;
        int failed = 0;

        int notFetched = 0;
        Integer refusal = null;

        for (int i = 0; i < seascapeCoastal.size(); i++) {
            LocationEntity location = seascapeCoastal.get(i);
            try {
                TideFetchResult result = tideService.backfillTideExtremesWithOutcome(location, jobRun);
                switch (result.status()) {
                    case ACCOUNT_REFUSED -> {
                        notFetched = seascapeCoastal.size() - i;
                        refusal = result.refusal();
                    }
                    case FAILED -> failed++;
                    default -> succeeded++;
                }
            } catch (Exception e) {
                LOG.error("Tide backfill failed for {}: {}",
                        location.getName(), e.getMessage(), e);
                failed++;
            }
            if (notFetched > 0) {
                break;
            }
        }

        if (notFetched > 0) {
            LOG.error("Tide backfill stopped: WorldTides refused the account (key, credits or rate limit) — "
                    + "{} of {} location(s) not finished; the next backfill asks for what is missing",
                    notFetched, seascapeCoastal.size());
        }
        refusalAlert.backfillRefused(refusal);
        jobRunService.completeRun(jobRun, succeeded, failed + notFetched);
        LOG.info("Tide backfill complete — {} succeeded, {} failed", succeeded, failed + notFetched);
    }
}
