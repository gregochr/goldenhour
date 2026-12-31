package com.gregochr.goldenhour.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.entity.CachedEvaluationEntity;
import com.gregochr.goldenhour.entity.EvaluationDeltaLogEntity;
import com.gregochr.goldenhour.entity.ForecastStability;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingEvaluationResult;
import com.gregochr.goldenhour.model.BriefingRefreshedEvent;
import com.gregochr.goldenhour.model.StabilitySummaryResponse;
import com.gregochr.goldenhour.repository.CachedEvaluationRepository;
import com.gregochr.goldenhour.repository.EvaluationDeltaLogRepository;
import com.gregochr.goldenhour.service.evaluation.CacheKeyFactory;
import com.gregochr.goldenhour.service.evaluation.RatingValidator;
import com.gregochr.goldenhour.service.evaluation.SupersedingDispositionService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Owns the durable per-region evaluation cache keyed by region+date+targetType.
 *
 * <p>The cache is an in-memory {@link ConcurrentHashMap} backed by the {@code cached_evaluation}
 * table for cross-restart durability. Writes arrive exclusively from the batch pipeline via
 * {@link #writeFromBatch}; the legacy SSE write path was retired in Pass 3.3.3.
 *
 * <p>Reads serve the Plan and Map tabs via {@link EvaluationViewService} and the
 * {@code BriefingGlossService}. Freshness gates
 * for the batch collector are exposed through
 * {@link #hasFreshEvaluation}.
 *
 * <p>The cache is intentionally retained across briefing refreshes — Claude scores are
 * expensive and remain directionally useful after a weather refresh; new batch results
 * replace prior entries on the same key.
 *
 * <p>⚠️ <b>Round 12: every write compares SUBMISSION order, never ARRIVAL order.</b> {@link
 * #mergeFromBatch} and {@link #mergeWoodlandFromBatch} each look up the currently-stored result for
 * the incoming location before writing, and reject the incoming result as STALE — writing nothing — when
 * its {@link BriefingEvaluationResult#submittedAt} is strictly before the stored result's. This
 * closes a class of bug a round-10/11 review found one instance of and asked whether it was
 * general: {@code BatchPollingService} polls every still-{@code SUBMITTED} batch independently,
 * and the Anthropic Batch API allows up to 24h, so a batch can outlive its pipeline's internal
 * safety timeout and complete AFTER a newer cycle's batch for the same slot already wrote it —
 * arrival order (which {@code evaluatedAt} records) is then the OPPOSITE of evaluation order, and
 * the older, delayed result would otherwise silently overwrite the newer one. The {@code forced}
 * exemption mark was the first casualty found, but
 * the RATING itself — the verdict, the pick, the whole served figure — was equally exposed; fixing
 * the general rule protects both, and {@link BriefingEvaluationResult#forced} needs no write-order
 * reasoning of its own any more (see its own field javadoc).
 *
 * <p><b>The staleness rule, once, used by both:</b> {@code null} on either side (an unknown
 * submission instant — every legacy row written before this field existed, or a result built
 * through a context with none to report) is never stale, matching this codebase's "unknown is
 * safe" convention elsewhere; only a submission instant strictly BEFORE the stored one is
 * rejected. A rejected write changes nothing — the stored result stands, logged once at INFO with
 * the slot and both instants — never throws, since a stale arrival is an ordinary, expected race,
 * not a failure.
 *
 * <p>⚠️ <b>"Gap 1": a result can also be superseded by a DECISION with no competing result at
 * all.</b> Round 12's staleness rule only ever compares an incoming result against whatever is
 * currently STORED in the cache — but a later cycle's Gate 4 stability skip or triage stand-down
 * writes no {@code cached_evaluation} entry to compare against; it writes only a
 * {@code forecast_run_disposition} row. A Codex review of round 12 found the consequence: a batch
 * delayed past a later cycle's own {@code SKIPPED_STABILITY}/{@code SKIPPED_TRIAGED} decision for
 * the same slot has nothing stored to lose a staleness comparison against, so it wrote its
 * (chronologically stale) rating straight into the cache — restoring the arrival-order bug for
 * exactly the case the pre-existing serve-time stability-skip retraction (see
 * {@code EvaluationViewService}) was built for, and reaching the {@code forecast_score} table too.
 * {@link #supersededByLaterRun} is the fix: before {@link #mergeFromBatch} or
 * {@link #mergeWoodlandFromBatch} writes a location,
 * they check whether a later pipeline run has already recorded a POSITIVE DECISION AGAINST that
 * exact slot — see {@link SupersedingDispositionService}'s class javadoc for the full rule, its
 * explicit two-value disposition allow-list, and the query-cost breakdown. This does not touch the
 * PENDING {@code forecast_evaluation} row scoring seam ({@code ForecastResultHandler
 * #scoreEvaluationRow}) at all — that row is scored by primary key regardless, and a stale row
 * scored late cannot become the slot's "latest" row because {@code forecast_run_at} is stamped at
 * collection time, not score time, so a genuinely later cycle's own row (with its own later
 * {@code forecast_run_at}) already wins {@code EvaluationViewService#loadLatestForecasts}' per-slot
 * MAX comparison regardless of when the older cycle's Claude result happens to arrive.
 *
 * <p>⚠️ <b>An earlier cut of this rule (round 13) was itself wrong, tested against production and
 * corrected in the following round — see {@link SupersedingDispositionService}'s class javadoc for
 * the full account.</b> In short: it joined through {@code forecast_batch} to find a disposition's
 * "owning cycle", which is invisible for a cycle whose every batch submission failed (a real
 * production shape — {@code ScheduledBatchEvaluationService} calls it a "disposition-only anchor
 * run"); and it treated {@code EVALUATED}/{@code FORCE_EVALUATED} as decisions against a slot, when
 * they record only that a candidate was included for submission, not that a result was ever
 * produced. {@link SupersedingDispositionService} replaced the join with a rule needing no
 * {@code forecast_batch} row at all, and narrowed the disposition test to an explicit two-value
 * allow-list, {@code SKIPPED_STABILITY} and {@code SKIPPED_TRIAGED} alone.
 */
@Service
public class BriefingEvaluationService {

    private static final Logger LOG = LoggerFactory.getLogger(BriefingEvaluationService.class);

    private static final ZoneId UK_ZONE = ZoneId.of("Europe/London");

    /**
     * A drop in row count greater than this between consecutive heartbeats triggers a WARN.
     * No code path deletes individual rows, so any real drop is suspicious; the small
     * tolerance only absorbs benign timing noise.
     */
    private static final long ROW_COUNT_DROP_TOLERANCE = 1;

    /**
     * {@code age_hours} was measured against this location's own previous write — the quantity
     * the column is meant to hold, and the only one safe to aggregate.
     */
    private static final String AGE_BASIS_LOCATION = "LOCATION";

    /**
     * {@code age_hours} fell back to the region-level {@code CachedEvaluation.evaluatedAt},
     * because the prior result pre-dates the per-location stamp. Reset by any write to the
     * region, so it under-reports — exclude these rows from any staleness analysis.
     */
    private static final String AGE_BASIS_CACHE_KEY = "CACHE_KEY";

    private final CachedEvaluationRepository cachedEvaluationRepository;
    private final ServedBriefingEpoch servedEpoch;
    private final EvaluationDeltaLogRepository deltaLogRepository;
    private final ObjectMapper objectMapper;
    private final FreshnessResolver freshnessResolver;
    private final StabilitySnapshotProvider stabilitySnapshotProvider;
    private final SupersedingDispositionService supersedingDispositionService;

    /** Outer key: "regionName|date|targetType", value: cached entry with results + timestamp. */
    private final ConcurrentHashMap<String, CachedEvaluation> cache = new ConcurrentHashMap<>();

    /**
     * Last-seen cache-health snapshot, the baseline the heartbeat compares against. A simple
     * in-memory tripwire (not an audit store): replaced on every heartbeat and reset on an
     * intentional admin clear so the clear is not mistaken for a backwards jump.
     */
    private final AtomicReference<CacheHealth> lastHealth = new AtomicReference<>();

    /**
     * Cached evaluation results for a region/date/targetType.
     */
    record CachedEvaluation(
            ConcurrentHashMap<String, BriefingEvaluationResult> results,
            Instant evaluatedAt
    ) {
    }

    /**
     * Lightweight snapshot of {@code cached_evaluation} health for backwards-jump detection.
     *
     * @param rowCount       total rows in the table
     * @param maxEvaluatedAt newest {@code evaluated_at}, or {@code null} when empty
     */
    private record CacheHealth(long rowCount, Instant maxEvaluatedAt) {
    }

    /**
     * Constructs a {@code BriefingEvaluationService}.
     *
     * @param cachedEvaluationRepository repository for durable cache persistence
     * @param deltaLogRepository         repository for evaluation delta log entries
     * @param objectMapper               Jackson mapper for JSON serialisation
     * @param freshnessResolver          resolves per-stability cache freshness thresholds
     * @param stabilitySnapshotProvider  provides the latest stability snapshot for delta logging
     * @param supersedingDispositionService round 14: answers "has a later pipeline run already
     *                                       decided against this slot" — see its own class javadoc
     *                                       for the full rule (replaces round 13's design in full)
     * @param servedEpoch                bumped after every {@code cached_evaluation} write and wipe
     */
    public BriefingEvaluationService(CachedEvaluationRepository cachedEvaluationRepository,
            EvaluationDeltaLogRepository deltaLogRepository,
            ObjectMapper objectMapper,
            FreshnessResolver freshnessResolver,
            StabilitySnapshotProvider stabilitySnapshotProvider,
            SupersedingDispositionService supersedingDispositionService,
            ServedBriefingEpoch servedEpoch) {
        this.servedEpoch = servedEpoch;
        this.cachedEvaluationRepository = cachedEvaluationRepository;
        this.deltaLogRepository = deltaLogRepository;
        this.objectMapper = objectMapper;
        this.freshnessResolver = freshnessResolver;
        this.stabilitySnapshotProvider = stabilitySnapshotProvider;
        this.supersedingDispositionService = supersedingDispositionService;
    }

    /**
     * Returns cached evaluation scores for the given region/date/targetType, or an empty map.
     *
     * @param regionName the region name
     * @param date       the forecast date
     * @param targetType SUNRISE or SUNSET
     * @return map of locationName to evaluation result
     */
    public Map<String, BriefingEvaluationResult> getCachedScores(String regionName,
            LocalDate date, TargetType targetType) {
        String cacheKey = CacheKeyFactory.build(regionName, date, targetType);
        CachedEvaluation cached = cache.get(cacheKey);
        return cached != null ? Collections.unmodifiableMap(cached.results()) : Map.of();
    }

    /**
     * Returns the instant at which the cached evaluation for the given region/date/targetType
     * was produced, if a cache entry exists.
     *
     * <p>This is the honest "forecast generated" timestamp for batch/SSE-scored slots: the moment
     * the results were written into the cache (or, for entries rehydrated after a restart, the
     * persisted evaluation instant). Callers surface it instead of fabricating a run time, so a
     * cached-only forecast reports when the scheduled job actually scored it rather than when the
     * request was served.
     *
     * @param regionName the region name
     * @param date       the forecast date
     * @param targetType SUNRISE or SUNSET
     * @return the evaluation instant, or empty if there is no cache entry for the key
     */
    public Optional<Instant> getCachedEvaluatedAt(String regionName,
            LocalDate date, TargetType targetType) {
        String cacheKey = CacheKeyFactory.build(regionName, date, targetType);
        CachedEvaluation cached = cache.get(cacheKey);
        return cached != null ? Optional.of(cached.evaluatedAt()) : Optional.empty();
    }

    /**
     * The durable {@code cached_evaluation} row's LAST-WRITE instant for a region, date and event —
     * the latest write by ANY place of the region, which is what makes it a conservative upper bound
     * on when a recombined OPEN_FELL composite existed.
     *
     * <p>Read from the database (its {@code updated_at}, set on every {@code persistToDb}), not from
     * the in-memory entry: the persisted stamp is never earlier than the in-memory one, so a bound
     * built on it can only err toward "not yet available". Used by {@code AsOfEventResolver} for a
     * canopy-bearing place, whose result's own {@code evaluatedAt} is the SKY result's arrival and
     * not proof that the composite star had been written (outcome-rating plan §2 #1, Codex round 8).
     * Empty when no row exists (including a failed persist), which the caller reads as "cannot show
     * it was available".
     *
     * @param regionName the region name
     * @param date       the forecast date
     * @param targetType SUNRISE or SUNSET
     * @return the row's last write, or empty when there is no durable row
     */
    public Optional<Instant> getCachedEntryUpdatedAt(String regionName, LocalDate date,
            TargetType targetType) {
        return cachedEvaluationRepository
                .findByCacheKey(CacheKeyFactory.build(regionName, date, targetType))
                .map(CachedEvaluationEntity::getUpdatedAt);
    }

    /**
     * Returns whether a non-empty cached evaluation exists for the given cache key
     * and was written within the specified freshness window.
     *
     * <p>Called by {@code ForecastTaskCollector} to decide whether an overnight batch
     * should refresh a slot. Entries older than {@code maxAge} are treated as stale so
     * the batch re-evaluates them with fresh weather data.
     *
     * @param cacheKey the cache key in the format "regionName|date|targetType"
     * @param maxAge   maximum age for a cache entry to be considered fresh
     * @return true if the cache has at least one result for this key and it is within maxAge
     */
    public boolean hasFreshEvaluation(String cacheKey, Duration maxAge) {
        CachedEvaluation cached = cache.get(cacheKey);
        if (cached == null || cached.results().isEmpty()) {
            return false;
        }
        return cached.evaluatedAt().isAfter(Instant.now().minus(maxAge));
    }

    /**
     * Writes batch-evaluated results into the cache for a given region/date/targetType.
     *
     * <p>Called by the batch result handler after successfully fetching completed batch
     * results from Anthropic. Replaces any prior entry for the same cache key; the prior
     * entry, if any, drives delta-log emission for empirical freshness tuning.
     *
     * @param cacheKey the cache key in the format "regionName|date|targetType"
     * @param results  the evaluation results to store
     */
    public void writeFromBatch(String cacheKey,
            List<BriefingEvaluationResult> results) {
        CachedEvaluation prior = cache.get(cacheKey);
        Instant now = Instant.now();
        ConcurrentHashMap<String, BriefingEvaluationResult> resultMap = new ConcurrentHashMap<>();
        // Stamp each result with its own write time. The CachedEvaluation stamp below is per
        // cache KEY and is reset by any write to the region; this one is per LOCATION and is the
        // only thing that can answer "how stale was this location's rating".
        results.forEach(r -> resultMap.put(r.locationName(), r.withEvaluatedAt(now)));
        cache.put(cacheKey, new CachedEvaluation(resultMap, now));
        persistToDb(cacheKey, resultMap, "BATCH");
        logEvaluationDeltas(cacheKey, prior, resultMap, now);
    }

    /**
     * Merges recovered results from a RETRY_FAILED-phase batch into the existing
     * cache entry for a key, rather than replacing it.
     *
     * <p>This is the critical difference from {@link #writeFromBatch}. A retry batch
     * carries only the handful of locations that failed in the precursor batch — for
     * a region whose other locations succeeded, calling {@code writeFromBatch} with
     * just the recovered location would <b>replace</b> the region's entry and wipe
     * the originally-successful locations (the {@code results_json} blob holds the
     * whole region). Merging overlays the recovered locations onto the prior entry so
     * the region's other results are preserved.
     *
     * <p>The prior entry is read from the in-memory cache, falling back to the
     * {@code cached_evaluation} row if the process restarted after the precursor write
     * but before startup rehydration populated the in-memory map — so a retry can
     * never silently shrink a region's result set.
     *
     * @param cacheKey the cache key in the format "regionName|date|targetType"
     * @param results  the recovered results to overlay onto the existing entry
     */
    public void mergeFromBatch(String cacheKey, List<BriefingEvaluationResult> results) {
        CachedEvaluation prior = cache.get(cacheKey);
        ConcurrentHashMap<String, BriefingEvaluationResult> merged = new ConcurrentHashMap<>();
        if (prior != null) {
            merged.putAll(prior.results());
        } else {
            merged.putAll(loadResultsFromDb(cacheKey));
        }
        int priorSize = merged.size();
        Instant now = Instant.now();
        CacheKeyFactory.CacheKey parsedKey = CacheKeyFactory.parse(cacheKey);
        Set<String> superseded = supersededByLaterRun(
                results, parsedKey.date(), parsedKey.targetType());
        // Only the recovered locations are stamped; the prior entries keep their own earlier
        // stamps, which is the whole point — a merge touches a subset of the region.
        // Deltas reflect only the merged-in (recovered) locations that actually WROTE; a location
        // rejected as stale below did not change this write and must not appear in either.
        ConcurrentHashMap<String, BriefingEvaluationResult> recovered = new ConcurrentHashMap<>();
        for (BriefingEvaluationResult r : results) {
            if (superseded.contains(r.locationName())) {
                logSupersededRejection(cacheKey, r);
                continue;
            }
            BriefingEvaluationResult existing = merged.get(r.locationName());
            if (isStale(r, existing)) {
                logStaleRejection(cacheKey, r, existing);
                continue;
            }
            BriefingEvaluationResult stamped = r.withEvaluatedAt(now);
            merged.put(r.locationName(), stamped);
            recovered.put(r.locationName(), stamped);
        }
        cache.put(cacheKey, new CachedEvaluation(merged, now));
        persistToDb(cacheKey, merged, "BATCH");
        logEvaluationDeltas(cacheKey, prior, recovered, now);
        LOG.info("RETRY_FAILED merge for key {}: {} prior + {} recovered = {} total",
                cacheKey, priorSize, recovered.size(), merged.size());
    }

    /**
     * Whether {@code incoming} is stale relative to {@code stored} for the same location — the
     * one comparison every {@code cached_evaluation} write makes before writing or combining
     * (round 12). See the class javadoc for the full rule and why arrival order cannot be trusted.
     *
     * @param incoming the result about to be written
     * @param stored   the result currently sitting in the cache for this location, or {@code null}
     *                 if none
     * @return {@code true} only when both submission instants are known and {@code incoming}'s is
     *         strictly before {@code stored}'s
     */
    private static boolean isStale(BriefingEvaluationResult incoming, BriefingEvaluationResult stored) {
        if (stored == null || stored.submittedAt() == null || incoming.submittedAt() == null) {
            return false;
        }
        return incoming.submittedAt().isBefore(stored.submittedAt());
    }

    /**
     * Logs a rejected stale write once, at INFO — an expected, ordinary race (a slow batch losing
     * to a faster later one), never a failure.
     */
    private static void logStaleRejection(String cacheKey, BriefingEvaluationResult incoming,
            BriefingEvaluationResult stored) {
        LOG.info("[STALE RESULT] Rejected incoming result for '{}' in {}: incoming "
                        + "submittedAt={} is older than the stored result's submittedAt={} — "
                        + "keeping the stored result",
                incoming.locationName(), cacheKey, incoming.submittedAt(), stored.submittedAt());
    }

    /**
     * Locations among {@code results} for which a genuinely LATER pipeline run than the one that
     * submitted them has already recorded a positive decision AGAINST the exact same slot — see
     * {@link SupersedingDispositionService}'s class javadoc for the full rule, the two-value
     * disposition allow-list, and the query-cost breakdown. Superseded here means "written to no
     * sink at all", a stronger outcome than {@link #isStale}: staleness compares against whatever
     * the cache currently holds, but a stability skip or a triage stand-down writes no
     * {@code cached_evaluation} entry to compare against, only a {@code forecast_run_disposition}
     * row.
     *
     * <p>A result with no {@code submittedAt} of its own is never superseded by this check — the
     * same "unknown is safe" convention {@link #isStale} already applies. Ad hoc and synchronous
     * results are covered uniformly, not merely orchestrated batch ones: both {@link #mergeFromBatch}
     * and the synchronous path route through it (see {@code ForecastResultHandler#handleSyncResult}).
     *
     * @param results   the incoming results, all for the same date and event type
     * @param date      the slots' evaluation date
     * @param eventType the slots' event type
     * @return the subset of {@code results}' location names that must be written to no sink
     */
    private Set<String> supersededByLaterRun(List<BriefingEvaluationResult> results,
            LocalDate date, TargetType eventType) {
        List<SupersedingDispositionService.LocatedSubmission> submissions = results.stream()
                .map(r -> new SupersedingDispositionService.LocatedSubmission(
                        r.locationName(), r.submittedAt()))
                .toList();
        return supersedingDispositionService.supersededLocations(submissions, date, eventType);
    }

    /**
     * Logs a rejected-as-superseded write once, at INFO — an expected, ordinary race (a batch
     * delayed past a later cycle's own decision about the same slot), never a failure.
     */
    private static void logSupersededRejection(String cacheKey, BriefingEvaluationResult incoming) {
        LOG.info("[SUPERSEDED RESULT] Rejected incoming result for '{}' in {}: a later pipeline "
                        + "run than the one that submitted it (submittedAt={}) has already recorded "
                        + "a decision about this slot — writing to no sink",
                incoming.locationName(), cacheKey, incoming.submittedAt());
    }

    /**
     * Merges woodland mini-batch results into the region cache entry.
     *
     * <p>A plain overlay: the woodland batch holds only a region's canopy sites, so replacing the
     * entry would drop its sky locations, and a canopy site has no sky result to combine with.
     *
     * @param cacheKey         region cache key
     * @param woodlandResults  the canopy locations for that key
     */
    public void mergeWoodlandFromBatch(String cacheKey,
            List<BriefingEvaluationResult> woodlandResults) {
        CachedEvaluation prior = cache.get(cacheKey);
        ConcurrentHashMap<String, BriefingEvaluationResult> merged = new ConcurrentHashMap<>();
        if (prior != null) {
            merged.putAll(prior.results());
        } else {
            merged.putAll(loadResultsFromDb(cacheKey));
        }
        Instant now = Instant.now();
        CacheKeyFactory.CacheKey parsedKey = CacheKeyFactory.parse(cacheKey);
        Set<String> superseded = supersededByLaterRun(
                woodlandResults, parsedKey.date(), parsedKey.targetType());
        for (BriefingEvaluationResult r : woodlandResults) {
            if (superseded.contains(r.locationName())) {
                logSupersededRejection(cacheKey, r);
                continue;
            }
            BriefingEvaluationResult existing = merged.get(r.locationName());
            if (isStale(r, existing)) {
                logStaleRejection(cacheKey, r, existing);
                continue;
            }
            merged.put(r.locationName(), r.withEvaluatedAt(now));
        }
        cache.put(cacheKey, new CachedEvaluation(merged, now));
        persistToDb(cacheKey, merged, "BATCH");
    }

    /**
     * Loads the persisted results for a cache key from the database, for use as the
     * merge base when the in-memory cache has no entry (post-restart). Returns an
     * empty map on a missing row or a deserialisation failure (a failure must never
     * break the merge — at worst the merge starts from empty, matching the no-prior
     * case).
     */
    private Map<String, BriefingEvaluationResult> loadResultsFromDb(String cacheKey) {
        try {
            return cachedEvaluationRepository.findByCacheKey(cacheKey)
                    .map(entity -> {
                        try {
                            List<BriefingEvaluationResult> list = objectMapper.readValue(
                                    entity.getResultsJson(),
                                    new TypeReference<List<BriefingEvaluationResult>>() { });
                            Map<String, BriefingEvaluationResult> map = new java.util.HashMap<>();
                            for (BriefingEvaluationResult r : list) {
                                map.put(r.locationName(), r);
                            }
                            return map;
                        } catch (Exception e) {
                            LOG.warn("RETRY_FAILED merge: could not parse prior results_json "
                                    + "for {} — merging from empty: {}", cacheKey, e.getMessage());
                            return Map.<String, BriefingEvaluationResult>of();
                        }
                    })
                    .orElseGet(Map::of);
        } catch (Exception e) {
            LOG.warn("RETRY_FAILED merge: could not load prior cached_evaluation for {} "
                    + "— merging from empty: {}", cacheKey, e.getMessage());
            return Map.of();
        }
    }

    /**
     * Logs rating deltas to {@code evaluation_delta_log} for empirical freshness
     * threshold refinement. Only inserts rows when a prior cache entry existed.
     * Failures are logged at WARN and never break the cache write path.
     */
    private void logEvaluationDeltas(String cacheKey, CachedEvaluation prior,
            Map<String, BriefingEvaluationResult> newResults, Instant newEvaluatedAt) {
        if (prior == null || prior.results().isEmpty()) {
            return;
        }
        try {
            CacheKeyFactory.CacheKey parsed;
            try {
                parsed = CacheKeyFactory.parse(cacheKey);
            } catch (IllegalArgumentException e) {
                return;
            }
            Map<String, ForecastStability> stabilityLookup = buildStabilityLookup();

            for (Map.Entry<String, BriefingEvaluationResult> entry : newResults.entrySet()) {
                BriefingEvaluationResult oldResult = prior.results().get(entry.getKey());
                if (oldResult != null) {
                    deltaLogRepository.save(deltaRow(cacheKey, parsed, entry, oldResult, prior.evaluatedAt(),
                            newEvaluatedAt, stabilityLookup));
                }
            }
        } catch (Exception e) {
            LOG.warn("Failed to log evaluation deltas for {}: {}", cacheKey, e.getMessage());
        }
    }

    /** One location's row: how old its previous rating was, and how far the new one moved. */
    private EvaluationDeltaLogEntity deltaRow(String cacheKey, CacheKeyFactory.CacheKey parsed,
            Map.Entry<String, BriefingEvaluationResult> entry, BriefingEvaluationResult oldResult,
            Instant regionStamp, Instant newEvaluatedAt, Map<String, ForecastStability> stabilityLookup) {
        String locationName = entry.getKey();
        BriefingEvaluationResult newResult = entry.getValue();
        ForecastStability stability = stabilityLookup.getOrDefault(
                locationName, ForecastStability.UNSETTLED);
        Duration threshold = freshnessResolver.maxAgeFor(stability);

        // Age is measured against THIS LOCATION's previous write where we have it, and
        // only falls back to the region-level stamp where we do not (rows cached before
        // the per-location stamp existed). The two are different quantities: a region's
        // slots span several batches, so the region stamp is reset by whichever bucket
        // landed last and a location refreshed 24h ago reads as ~0h old. That artefact is
        // what made the sub-12h buckets of this table unreadable. age_basis records which
        // quantity each row actually holds, so a query can exclude the ambiguous ones
        // rather than averaging two different measurements together.
        Instant oldStamp = oldResult.evaluatedAt();
        String ageBasis = oldStamp != null ? AGE_BASIS_LOCATION : AGE_BASIS_CACHE_KEY;
        if (oldStamp == null) {
            oldStamp = regionStamp;
        }
        Duration age = Duration.between(oldStamp, newEvaluatedAt);

        EvaluationDeltaLogEntity delta = new EvaluationDeltaLogEntity();
        delta.setCacheKey(cacheKey);
        delta.setLocationName(locationName);
        delta.setEvaluationDate(parsed.date());
        delta.setTargetType(parsed.targetType().name());
        delta.setStabilityLevel(stability.name());
        delta.setOldEvaluatedAt(oldStamp);
        delta.setAgeBasis(ageBasis);
        delta.setNewEvaluatedAt(newEvaluatedAt);
        delta.setAgeHours(java.math.BigDecimal.valueOf(
                age.toMinutes() / 60.0).setScale(2, java.math.RoundingMode.HALF_UP));
        delta.setOldRating(oldResult.rating());
        delta.setNewRating(newResult.rating());
        if (oldResult.rating() != null && newResult.rating() != null) {
            delta.setRatingDelta(java.math.BigDecimal.valueOf(
                    Math.abs(newResult.rating() - oldResult.rating())));
        }
        delta.setThresholdUsedHours(java.math.BigDecimal.valueOf(threshold.toHours()));
        delta.setLoggedAt(newEvaluatedAt);
        return delta;
    }

    /**
     * Builds a location-name → stability lookup from the latest snapshot.
     */
    private Map<String, ForecastStability> buildStabilityLookup() {
        StabilitySummaryResponse snapshot = stabilitySnapshotProvider.getLatestStabilitySummary();
        if (snapshot == null || snapshot.cells() == null) {
            return Map.of();
        }
        Map<String, ForecastStability> lookup = new java.util.HashMap<>();
        for (StabilitySummaryResponse.GridCellDetail cell : snapshot.cells()) {
            for (String locName : cell.locationNames()) {
                lookup.put(locName, cell.stability());
            }
        }
        return lookup;
    }

    /**
     * Clears all cached evaluation results. Available as an admin escape hatch.
     *
     * @return the number of in-memory entries cleared
     */
    @Transactional
    public int clearCache() {
        int size = cache.size();
        long dbDeleted = cachedEvaluationRepository.count();
        // Loud, attributable record of the only code path that can empty the table — so a
        // genuine admin wipe is unmistakable in the logs and a silent disappearance (no such
        // line) positively points at a data-layer cause instead.
        LOG.warn("cached_evaluation DELETE: deleteAll requested by {}, removing {} rows "
                + "({} in-memory)", currentPrincipal(), dbDeleted, size);
        cache.clear();
        cachedEvaluationRepository.deleteAll();
        servedEpoch.bump();
        // Reset the heartbeat baseline so the next health check treats this intentional clear
        // as the new normal rather than flagging it as an unexpected backwards jump.
        lastHealth.set(new CacheHealth(0, null));
        if (size > 0 || dbDeleted > 0) {
            LOG.info("Briefing evaluation cache cleared ({} in-memory, {} DB entries)",
                    size, dbDeleted);
        }
        return size;
    }

    /**
     * Resolves the current authenticated principal name for delete-audit logging, or
     * {@code "unknown"} when there is no security context (e.g. a scheduled or test caller).
     */
    private static String currentPrincipal() {
        try {
            Authentication auth = SecurityContextHolder.getContext().getAuthentication();
            return auth != null ? auth.getName() : "unknown";
        } catch (Exception e) {
            return "unknown";
        }
    }

    /**
     * Rehydrates the in-memory evaluation cache from the database on startup.
     *
     * <p>Loads entries for today and future dates so that expensive evaluation results
     * survive backend restarts. Past dates are not loaded — they are stale.
     */
    @EventListener(ApplicationReadyEvent.class)
    public void rehydrateCacheOnStartup() {
        LocalDate today = LocalDate.now(UK_ZONE);
        List<CachedEvaluationEntity> entries =
                cachedEvaluationRepository.findByEvaluationDateGreaterThanEqual(today);

        int loaded = 0;
        int clamped = 0;
        for (CachedEvaluationEntity entity : entries) {
            try {
                List<BriefingEvaluationResult> results = objectMapper.readValue(
                        entity.getResultsJson(),
                        new TypeReference<List<BriefingEvaluationResult>>() { });

                String regionName;
                try {
                    regionName = CacheKeyFactory.parse(entity.getCacheKey()).regionName();
                } catch (IllegalArgumentException e) {
                    regionName = null;
                }
                LocalDate evalDate = entity.getEvaluationDate();
                TargetType eventType = entity.getTargetType() != null
                        ? TargetType.valueOf(entity.getTargetType()) : null;

                ConcurrentHashMap<String, BriefingEvaluationResult> resultMap =
                        new ConcurrentHashMap<>();
                for (BriefingEvaluationResult r : results) {
                    Integer safe = RatingValidator.validateRating(r.rating(),
                            regionName, evalDate, eventType, r.locationName(), null);
                    if (safe == null && r.rating() != null) {
                        clamped++;
                        resultMap.put(r.locationName(), r.withRating(null));
                    } else {
                        resultMap.put(r.locationName(), r);
                    }
                }
                cache.put(entity.getCacheKey(),
                        // Last write, not first: evaluated_at is only set when the row is
                        // created (see persistToDb), so hydrating the in-memory cache from it
                        // rewinds a slot's freshness to day one every time the app restarts.
                        new CachedEvaluation(resultMap, entity.getUpdatedAt()));
                loaded++;
            } catch (Exception e) {
                LOG.warn("Failed to rehydrate cache entry {}: {}",
                        entity.getCacheKey(), e.getMessage());
            }
        }

        if (loaded > 0) {
            LOG.info("[EVAL HYDRATE] Loaded {} entries from cached_evaluation "
                    + "({} ratings clamped, dates >= {})", loaded, clamped, today);
        }
    }

    /**
     * Listens for briefing refresh events. The evaluation cache is intentionally
     * retained — batch scores are expensive and remain directionally useful after a
     * weather refresh. Entries are replaced when new results are written.
     *
     * @param event the briefing refreshed event
     */
    @EventListener
    public void onBriefingRefreshed(BriefingRefreshedEvent event) {
        LOG.info("Briefing refreshed — evaluation cache retained ({} entries)", cache.size());
        recordCacheHealthHeartbeat();
    }

    /**
     * Cache-health tripwire for the 2026-06-06 failure mode (rows written then disappearing).
     *
     * <p>Reads the current {@code cached_evaluation} row count, newest {@code evaluated_at},
     * and distinct-key count, logs them at INFO, and compares against the last heartbeat. If
     * the newest {@code evaluated_at} has moved <em>backwards</em>, or the row count has
     * dropped by more than {@link #ROW_COUNT_DROP_TOLERANCE} (with no intervening admin clear,
     * which resets the baseline), it logs a WARN — turning a silent, weeks-cold mystery into a
     * same-cycle alert.
     *
     * <p>Side-effect-free beyond updating the in-memory baseline: it never deletes or mutates
     * cache rows, and never throws into the briefing refresh path (failures are swallowed and
     * logged).
     */
    void recordCacheHealthHeartbeat() {
        try {
            long rows = cachedEvaluationRepository.count();
            Instant maxEvaluatedAt = cachedEvaluationRepository.findMaxEvaluatedAt();
            long distinctKeys = cachedEvaluationRepository.countDistinctCacheKeys();
            LOG.info("cached_evaluation health: rows={}, maxEvaluatedAt={}, distinctKeys={}",
                    rows, maxEvaluatedAt, distinctKeys);

            CacheHealth previous = lastHealth.getAndSet(new CacheHealth(rows, maxEvaluatedAt));
            if (previous == null) {
                return;
            }
            boolean wentBackwards = maxEvaluatedAt != null && previous.maxEvaluatedAt() != null
                    && maxEvaluatedAt.isBefore(previous.maxEvaluatedAt());
            boolean rowsDropped = rows < previous.rowCount() - ROW_COUNT_DROP_TOLERANCE;
            if (wentBackwards || rowsDropped) {
                LOG.warn("cached_evaluation went BACKWARDS: was rows={}, maxEvaluatedAt={}; "
                        + "now rows={}, maxEvaluatedAt={} — possible unexpected cache clear",
                        previous.rowCount(), previous.maxEvaluatedAt(), rows, maxEvaluatedAt);
            }
        } catch (Exception e) {
            LOG.warn("cached_evaluation health heartbeat failed: {}", e.getMessage());
        }
    }

    /**
     * Persists the in-memory cache entry to the database.
     *
     * <p>Uses upsert semantics — an existing row for the same cache key is updated.
     * Persistence failures are logged but never break the live path.
     *
     * @param cacheKey  the cache key in "regionName|date|targetType" format
     * @param results   the evaluation results to persist
     * @param source    how this entry was produced (currently always "BATCH" — the SSE
     *                  writer was removed in Pass 3.3.3; the column is retained for
     *                  backward-compatible audit and historical row inspection)
     */
    private void persistToDb(String cacheKey,
            Map<String, BriefingEvaluationResult> results, String source) {
        try {
            CacheKeyFactory.CacheKey parsed = CacheKeyFactory.parse(cacheKey);
            String regionName = parsed.regionName();
            LocalDate date = parsed.date();
            String targetType = parsed.targetType().name();

            List<BriefingEvaluationResult> resultList = new ArrayList<>(results.values());
            String json = objectMapper.writeValueAsString(resultList);

            CachedEvaluationEntity entity = cachedEvaluationRepository
                    .findByCacheKey(cacheKey)
                    .orElseGet(() -> {
                        CachedEvaluationEntity e = new CachedEvaluationEntity();
                        e.setCacheKey(cacheKey);
                        e.setEvaluatedAt(Instant.now());
                        return e;
                    });

            entity.setRegionName(regionName);
            entity.setEvaluationDate(date);
            entity.setTargetType(targetType);
            entity.setResultsJson(json);
            entity.setSource(source);
            entity.setUpdatedAt(Instant.now());

            cachedEvaluationRepository.save(entity);
            // The one chokepoint every cached_evaluation write goes through (the four cache.put
            // sites all end here), so the memoised served briefing re-reads the new ratings.
            servedEpoch.bump();
            LOG.info("{} results persisted to DB for key: {} ({} results)",
                    source, cacheKey, results.size());
        } catch (JsonProcessingException e) {
            LOG.warn("Failed to serialise evaluation cache for {}: {}",
                    cacheKey, e.getMessage());
        } catch (Exception e) {
            LOG.warn("Failed to persist evaluation cache for {}: {}",
                    cacheKey, e.getMessage());
        }
    }
}
