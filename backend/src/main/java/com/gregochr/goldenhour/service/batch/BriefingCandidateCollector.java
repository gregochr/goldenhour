package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.DispositionCategory;
import com.gregochr.goldenhour.entity.ForecastStability;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingEventSummary;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.CandidateDisposition;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.StabilitySummaryResponse;
import com.gregochr.goldenhour.service.BriefingEvaluationService;
import com.gregochr.goldenhour.service.FreshnessResolver;
import com.gregochr.goldenhour.service.LocationService;
import com.gregochr.goldenhour.service.StabilitySnapshotProvider;
import com.gregochr.goldenhour.service.TravelDayService;
import com.gregochr.goldenhour.service.evaluation.CacheKeyFactory;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * First briefing pass: turns the cached daily briefing into the set of forecast
 * candidates that survive the past-date, travel-day, cache, verdict, and
 * unknown-location gates, while recording a disposition for every slot considered.
 *
 * <p>Instance-scoped seam extracted from {@code ForecastTaskCollector}. A pure
 * producer — it makes no API calls and mutates no shared state; the caller merges
 * the returned dispositions into its own list. Logs under the
 * {@link ForecastTaskCollector} category so collection diagnostics stay grouped
 * with the collector's own output.
 */
public final class BriefingCandidateCollector {

    private static final Logger LOG = LoggerFactory.getLogger(ForecastTaskCollector.class);

    private final TravelDayService travelDayService;
    private final LocationService locationService;
    private final BriefingEvaluationService briefingEvaluationService;
    private final FreshnessResolver freshnessResolver;
    private final StabilitySnapshotProvider stabilitySnapshotProvider;
    private final Clock clock;

    /**
     * Constructs a {@code BriefingCandidateCollector}.
     *
     * @param travelDayService          gates out candidates whose target date is a travel day
     * @param locationService           service for retrieving enabled locations
     * @param briefingEvaluationService evaluation cache (read-only — freshness check)
     * @param freshnessResolver         per-stability cache freshness thresholds
     * @param stabilitySnapshotProvider provides the latest stability snapshot
     * @param clock                     UTC clock supplying "today" (via London)
     */
    public BriefingCandidateCollector(TravelDayService travelDayService,
            LocationService locationService,
            BriefingEvaluationService briefingEvaluationService,
            FreshnessResolver freshnessResolver,
            StabilitySnapshotProvider stabilitySnapshotProvider,
            Clock clock) {
        this.travelDayService = travelDayService;
        this.locationService = locationService;
        this.briefingEvaluationService = briefingEvaluationService;
        this.freshnessResolver = freshnessResolver;
        this.stabilitySnapshotProvider = stabilitySnapshotProvider;
        this.clock = clock;
    }

    /**
     * The candidates surviving the first briefing pass, paired with the dispositions
     * recorded for every slot the pass considered (both inclusions and skips).
     *
     * @param candidates   slots that survived to the triage loop
     * @param dispositions one disposition per briefing slot considered
     */
    public record Result(List<ForecastCandidate> candidates,
            List<CandidateDisposition> dispositions) {
    }

    /**
     * First pass over the briefing: collects all GO/MARGINAL slots that are not
     * already cached. No API calls are made here.
     *
     * <p>The returned {@link Result} pairs the surviving candidates with a
     * {@link CandidateDisposition} for every slot the briefing considered, both
     * inclusions (passed to the triage loop) and skips (PAST_DATE, CACHED,
     * UNKNOWN_LOCATION). Skips are recorded with
     * {@code location_id = null} since the cache/past-date paths never
     * look the location up. The inclusion entries are NOT finalised here; the
     * triage loop assigns the final disposition (EVALUATED / SKIPPED_TRIAGED /
     * SKIPPED_STABILITY / SKIPPED_ERROR) once weather + stability data is available.
     *
     * @param briefing          the cached briefing being collected
     * @param candidateStrategy filter deciding which event slots enter the candidate set
     * @return the surviving candidates paired with the first-pass dispositions
     */
    public Result collectForecastCandidates(DailyBriefingResponse briefing,
            CandidateCollectionStrategy candidateStrategy) {
        CollectionPass pass = new CollectionPass();
        Map<String, ForecastStability> stabilityByLocation = buildStabilityLookup();

        // Europe/London, not UTC — see ForecastHorizon for why, and for the one place
        // every daysAhead derivation in the codebase now agrees on.
        LocalDate today = ForecastHorizon.today(clock);

        for (BriefingDay day : briefing.days()) {
            collectDay(pass, day, today, stabilityByLocation, candidateStrategy);
        }

        LOG.warn("[BATCH DIAG] Task collection complete — {} tasks from {} total slots "
                        + "(pastDate={}, travelDay={}, cached={}, unknownLoc={})",
                pass.candidates.size(), pass.totalSlots, pass.skippedPastDate,
                pass.skippedTravelDay, pass.skippedCache, pass.skippedUnknown);
        logStabilityBreakdown(pass.eligibleByStability, pass.cachedByStability);
        return new Result(pass.candidates, pass.dispositions);
    }

    /**
     * Mutable tallies and outputs of one {@link #collectForecastCandidates} pass. Instance-scoped
     * to a single call, so the collector itself stays free of shared state.
     */
    private static final class CollectionPass {
        private final List<CandidateDisposition> dispositions = new ArrayList<>();
        private final List<ForecastCandidate> candidates = new ArrayList<>();
        private int skippedCache;
        private int skippedUnknown;
        private int skippedPastDate;
        private int skippedTravelDay;
        private int totalSlots;
        private final Map<ForecastStability, int[]> cachedByStability = new HashMap<>();
        private final Map<ForecastStability, int[]> eligibleByStability = new HashMap<>();

        private CollectionPass() {
            for (ForecastStability s : ForecastStability.values()) {
                cachedByStability.put(s, new int[]{0});
                eligibleByStability.put(s, new int[]{0});
            }
        }
    }

    private void collectDay(CollectionPass pass, BriefingDay day, LocalDate today,
            Map<String, ForecastStability> stabilityByLocation,
            CandidateCollectionStrategy candidateStrategy) {
        LocalDate date = day.date();
        int daysAhead = (int) ChronoUnit.DAYS.between(today, date);
        if (date.isBefore(today)) {
            int daySlots = skipDaySlots(pass, day, date, daysAhead,
                    DispositionCategory.SKIPPED_PAST_DATE, "Date in past");
            pass.skippedPastDate += daySlots;
            pass.totalSlots += daySlots;
            LOG.warn("[BATCH DIAG] SKIP date {} | reason=PAST_DATE ({} slots skipped)",
                    date, daySlots);
            return;
        }
        // Travel-day gate (per target date): the operator is away on this date
        // and cannot shoot, so every slot's forecast is unactionable spend. Skip
        // the whole day's slots with a SKIPPED_TRAVEL_DAY disposition. An empty
        // travel_day table makes this a no-op.
        if (travelDayService.isTravelDay(date)) {
            int daySlots = skipDaySlots(pass, day, date, daysAhead,
                    DispositionCategory.SKIPPED_TRAVEL_DAY, "Travel day — away");
            pass.skippedTravelDay += daySlots;
            pass.totalSlots += daySlots;
            LOG.warn("[BATCH DIAG] SKIP date {} | reason=TRAVEL_DAY ({} slots skipped)",
                    date, daySlots);
            return;
        }
        for (BriefingEventSummary eventSummary : day.eventSummaries()) {
            TargetType targetType = eventSummary.targetType();
            // Cycle-specific window filter. Slots outside the cycle's window
            // are silently skipped — they are not "decided against", they
            // simply aren't this cycle's responsibility. Nightly's strategy
            // accepts everything; the intraday refresh will use this to
            // restrict to its decision window.
            if (!candidateStrategy.includes(date, targetType)) {
                continue;
            }
            for (BriefingRegion region : eventSummary.regions()) {
                collectRegion(pass, region, date, targetType, daysAhead,
                        stabilityByLocation, candidateStrategy);
            }
        }
    }

    /**
     * Records one disposition per slot of the whole day, with {@code location_id = null}, and
     * returns how many slots were skipped.
     */
    private int skipDaySlots(CollectionPass pass, BriefingDay day, LocalDate date, int daysAhead,
            DispositionCategory category, String detail) {
        int daySlots = 0;
        for (BriefingEventSummary eventSummary : day.eventSummaries()) {
            TargetType targetType = eventSummary.targetType();
            for (BriefingRegion region : eventSummary.regions()) {
                if (region.slots() == null) {
                    continue;
                }
                for (BriefingSlot slot : region.slots()) {
                    pass.dispositions.add(new CandidateDisposition(
                            null, slot.locationName(), date, targetType, daysAhead,
                            category, detail));
                    daySlots++;
                }
            }
        }
        return daySlots;
    }

    private void collectRegion(CollectionPass pass, BriefingRegion region, LocalDate date,
            TargetType targetType, int daysAhead,
            Map<String, ForecastStability> stabilityByLocation,
            CandidateCollectionStrategy candidateStrategy) {
        String cacheKey = CacheKeyFactory.build(region.regionName(), date, targetType);
        ForecastStability regionStability = mostVolatileStability(region, stabilityByLocation);
        // Horizon-aware: an evaluation for tonight and one for four days out are not
        // equally allowed to be stale. Passing daysAhead caps T+0 at the safety floor
        // and T+1 at 3h, so a SETTLED region evaluated at T+1 can no longer hold its
        // 36h window across the event it was evaluated for.
        Duration freshness = freshnessResolver.maxAgeFor(daysAhead, regionStability);
        int regionSlots = region.slots() != null ? region.slots().size() : 0;
        pass.eligibleByStability.get(regionStability)[0] += regionSlots;
        if (!candidateStrategy.bypassesCacheGate()
                && briefingEvaluationService.hasFreshEvaluation(cacheKey, freshness)) {
            LOG.warn("[BATCH DIAG] SKIP region {} | reason=CACHED "
                            + "(T+{}, stability={}, threshold={}h, {} slots skipped)",
                    cacheKey, daysAhead, regionStability,
                    freshness.toHours(), regionSlots);
            skipCachedRegion(pass, region, date, targetType, daysAhead,
                    regionStability, freshness);
            return;
        }
        for (BriefingSlot slot : region.slots()) {
            collectSlot(pass, slot, date, targetType, daysAhead);
        }
    }

    private void skipCachedRegion(CollectionPass pass, BriefingRegion region, LocalDate date,
            TargetType targetType, int daysAhead, ForecastStability regionStability,
            Duration freshness) {
        int regionSlots = region.slots() != null ? region.slots().size() : 0;
        // The horizon belongs in the detail string, not just the log line: this
        // text is the whole of what forecast_run_disposition records about why a
        // slot was skipped, and it is what made the original T+0 diagnosis
        // possible. A threshold with no horizon beside it cannot be checked
        // against the policy that produced it.
        String cachedDetail = String.format(
                "Fresh cached evaluation within %dh (T+%d, %s)",
                freshness.toHours(), daysAhead, regionStability);
        if (region.slots() != null) {
            for (BriefingSlot slot : region.slots()) {
                pass.dispositions.add(new CandidateDisposition(
                        null, slot.locationName(), date, targetType, daysAhead,
                        DispositionCategory.SKIPPED_CACHED, cachedDetail));
            }
        }
        pass.cachedByStability.get(regionStability)[0] += regionSlots;
        pass.skippedCache += regionSlots;
        pass.totalSlots += regionSlots;
    }

    private void collectSlot(CollectionPass pass, BriefingSlot slot, LocalDate date,
            TargetType targetType, int daysAhead) {
        pass.totalSlots++;
        LocationEntity location = findLocation(slot.locationName());
        if (location == null) {
            LOG.warn("[BATCH DIAG] SKIP {} | date={} event={} | "
                            + "reason=UNKNOWN_LOCATION",
                    slot.locationName(), date, targetType);
            pass.dispositions.add(new CandidateDisposition(
                    null, slot.locationName(), date, targetType, daysAhead,
                    DispositionCategory.SKIPPED_UNKNOWN_LOCATION,
                    "Location not found in enabled set"));
            pass.skippedUnknown++;
            return;
        }
        pass.candidates.add(new ForecastCandidate(location, date, targetType));
    }

    private LocationEntity findLocation(String name) {
        return locationService.findAllEnabled().stream()
                .filter(loc -> loc.getName().equals(name))
                .findFirst()
                .orElse(null);
    }

    private void logStabilityBreakdown(Map<ForecastStability, int[]> eligible,
            Map<ForecastStability, int[]> cached) {
        StringBuilder sb = new StringBuilder("[BATCH DIAG] Candidate breakdown by stability:");
        for (ForecastStability level : ForecastStability.values()) {
            int elig = eligible.get(level)[0];
            int cach = cached.get(level)[0];
            if (elig == 0) {
                continue;
            }
            int refreshed = elig - cach;
            double pct = elig > 0 ? (refreshed * 100.0 / elig) : 0;
            Duration threshold = freshnessResolver.maxAgeFor(level);
            sb.append(String.format(" %s: %d of %d (%.1f%% refreshed, threshold %dh) |",
                    level, refreshed, elig, pct, threshold.toHours()));
        }
        if (sb.charAt(sb.length() - 1) == '|') {
            sb.setLength(sb.length() - 1);
        }
        LOG.warn("{}", sb);
    }

    private Map<String, ForecastStability> buildStabilityLookup() {
        StabilitySummaryResponse snapshot = stabilitySnapshotProvider.getLatestStabilitySummary();
        if (snapshot == null || snapshot.cells() == null) {
            LOG.warn("[BATCH DIAG] Stability snapshot unavailable — no snapshot in memory or DB, "
                    + "all regions treated as UNSETTLED ({}h threshold)",
                    freshnessResolver.maxAgeFor(ForecastStability.UNSETTLED).toHours());
            return Map.of();
        }
        long ageHours = java.time.temporal.ChronoUnit.HOURS.between(
                snapshot.generatedAt(), java.time.Instant.now());
        // Log-only: this gates nothing. The age is printed as-is; a sun-relative summer afternoon
        // cycle is routinely ~17h after the morning snapshot, so age alone does not imply a restart.
        LOG.info("[BATCH DIAG] Stability snapshot loaded: age={}h, {} grid cells",
                ageHours, snapshot.cells().size());
        Map<String, ForecastStability> lookup = new HashMap<>();
        for (StabilitySummaryResponse.GridCellDetail cell : snapshot.cells()) {
            for (String locName : cell.locationNames()) {
                lookup.put(locName, cell.stability());
            }
        }
        return lookup;
    }

    private ForecastStability mostVolatileStability(BriefingRegion region,
            Map<String, ForecastStability> stabilityByLocation) {
        if (region.slots() == null || region.slots().isEmpty()
                || stabilityByLocation.isEmpty()) {
            return ForecastStability.UNSETTLED;
        }
        ForecastStability most = ForecastStability.SETTLED;
        for (BriefingSlot slot : region.slots()) {
            ForecastStability slotStability = stabilityByLocation.getOrDefault(
                    slot.locationName(), ForecastStability.UNSETTLED);
            if (slotStability == ForecastStability.UNSETTLED) {
                return ForecastStability.UNSETTLED;
            }
            if (slotStability == ForecastStability.TRANSITIONAL) {
                most = ForecastStability.TRANSITIONAL;
            }
        }
        return most;
    }
}
