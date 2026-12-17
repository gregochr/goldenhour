package com.gregochr.goldenhour.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.entity.CachedEvaluationEntity;
import com.gregochr.goldenhour.entity.DispositionCategory;
import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingEvaluationResult;
import com.gregochr.goldenhour.model.CoverageReason;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.model.LocationEvaluationView;
import com.gregochr.goldenhour.model.LocationEvaluationView.Source;
import com.gregochr.goldenhour.model.Verdict;
import com.gregochr.goldenhour.repository.CachedEvaluationRepository;
import com.gregochr.goldenhour.repository.ForecastEvaluationRepository;
import com.gregochr.goldenhour.repository.ForecastRunDispositionRepository;
import com.gregochr.goldenhour.repository.PipelineRunRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Canonical merge layer that combines scored results from {@code cached_evaluation}
 * with triage/scored rows from {@code forecast_evaluation}.
 *
 * <p>Precedence: cached evaluation (batch/SSE) &gt; scored forecast row &gt; triage row &gt; none,
 * with the cached entry winning only while it is at least as fresh as the forecast row it is
 * merged against. Both the Plan tab and Map tab read through this service so there is a single
 * source of truth.
 *
 * <p><b>One freshness rule, two return shapes.</b> The merge is performed twice here — once into
 * a {@link LocationEvaluationView} ({@link #mergeToView}) and once into the
 * {@code BriefingEvaluationResult} map the briefing enrichment consumes
 * ({@link #getScoresForEnrichment}, {@link #getScoresForEnrichmentBulk}) — because those two
 * consumers need different shapes. They must not have different <em>rules</em>, and they have
 * diverged twice.
 *
 * <p>First on the gate: it landed on the view path alone, so for three days one stale cached
 * rating lost the merge on the map and the region drill-down while still winning it on the
 * briefing payload — the same location reading 4★ on the Close to home panel and 2★ everywhere
 * else on the same screen.
 *
 * <p>Then on the <em>fallback</em>, which is subtler and which the fix for the first one asserted
 * was already closed. Both paths called {@link #cachedIsAtLeastAsFresh} and then disagreed about
 * what a won gate with an <em>empty</em> winner meant: the enrichment path kept the cached entry,
 * the view path returned {@code Source.NONE} and its caller dropped the location outright.
 *
 * <p>⚠️ So precedence is now ONE method — {@link #cachedWins} — and a third reader must call it
 * rather than re-derive any part of it. "Both paths share the gate" was true and was not enough;
 * the useful invariant is that neither path contains a precedence decision of its own.
 *
 * <p>⚠️ <b>A nightly Gate 4 stability skip is a second kind of "newer evidence" and is applied
 * BEFORE precedence, not inside it.</b> {@code cachedWins} only ever compares a cached rating
 * against a {@code forecast_evaluation} row — it has no way to notice that the pipeline looked at a
 * slot again and declined to re-score it, because that decision writes no row to either table.
 * Every entry point below therefore loads the slot's most recent {@code SKIPPED_STABILITY}
 * disposition first, so a rating the batch has since declined to refresh is served the same way a
 * never-rated slot is — no star, no verdict, no prose — rather than going on being served from a run
 * the pipeline itself has moved past. A later real evaluation (eligible or forced) simply outdates
 * the skip and is unaffected.
 *
 * <p>⚠️ <b>Retraction is a property of the SLOT, decided ONCE, not of whether an individual source
 * happened to look stale.</b> A second Codex re-review of #940 found the gap the first cut left: a
 * source-by-source staleness check (is <em>this</em> cached result stale, is <em>this</em> forecast
 * row stale) answers "no" for a forecast row that is itself a newer, EMPTY one — an
 * {@code ABANDONED} batch row, say — sitting on top of an older RATED row the same slot's own
 * dedup-at-source "latest row" query has already discarded (see {@link #loadLatestForecasts}). The
 * empty row genuinely postdates the skip, so it is not "stale", but it is not live evidence either
 * — and the per-source check has no way to see the rated row it is hiding. {@link #isSlotRetracted}
 * is the fix and the ONE place every path below decides this: a slot with a recorded skip is
 * retracted when NO live evidence survives it at all — not cache, not row — regardless of whether a
 * caller can see the stale evidence that skip superseded, a newer empty row hiding it, or nothing.
 * {@link #resolveForEnrichmentRetractionAware} (both {@link #getScoresForEnrichment} and
 * {@link #getScoresForEnrichmentBulk} resolve every slot through it), {@link #mergeToView} and
 * {@code ForecastController}'s raw-row filter all call it, so the three cannot disagree about the
 * same slot the way the class's other retellings of this warning describe them once having done.
 *
 * <p>⚠️ <b>A {@code forecast_score} component read as a RATING is evidence exactly like a
 * {@code cached_evaluation} rating, and reaches this class's two low-level primitives directly
 * rather than through {@link #isSlotRetracted} itself.</b> {@code forecast_score} (the normalised
 * INVERSION/BLUEBELL component rows, V108) has exactly one such reader: {@code ForecastDtoMapper}
 * (the API DTO's Claude BLUEBELL rating). It calls {@link #isRetractedByStabilitySkip} directly
 * against the component's own {@code evaluatedAt}, keyed by {@link #stabilitySkipKey} (public for
 * exactly this reuse) against a {@link #loadStabilitySkips} map it loads itself — never a second,
 * hand-written staleness condition. {@code forecast_score} has no sibling store the way
 * {@code cached_evaluation}/{@code forecast_evaluation} do (a component row is written ONLY when a
 * Claude call actually happens, never a placeholder), so its retraction question is simpler than
 * {@link #isSlotRetracted}'s — "is this one row's own evaluated-at older than the skip" — rather
 * than "does ANY live evidence across two stores survive it".
 *
 * <p>⚠️ <b>{@code SlotSignalReader} — the read path for all six slot-signal hot-topic
 * strategies and the "Coming up" almanac's dust/inversion conditions — deliberately does NOT apply
 * this rule.</b> A 2026-09-29 owner decision drew a line between two questions: "what is happening"
 * (hot topics, Coming up) and "where is worth going" (ratings, verdicts, picks — everything this
 * class serves). A stability skip or a triage stand-down answers only the second question, so it
 * must never silence the first. Between #940 landing and this decision, {@code SlotSignalReader}
 * briefly applied the identical retraction this javadoc describes for {@code ForecastDtoMapper} (see
 * commit c6e14cc8); that was reversed, not merely left unfinished — see
 * {@code SlotSignalReader}'s own class javadoc and
 * {@code changelog.d/20260929-hot-topics-report-conditions.md}. A stale forecast_score row hidden
 * behind a newer TRIAGE row (as opposed to a stability skip) therefore is not a gap on the hot-topic
 * path at all — nothing there is retracted by either mechanism, by design.
 */
@Service
public class EvaluationViewService {

    private static final Logger LOG = LoggerFactory.getLogger(EvaluationViewService.class);

    private static final TypeReference<List<BriefingEvaluationResult>> RESULT_LIST_TYPE =
            new TypeReference<>() { };

    private final BriefingEvaluationService briefingEvaluationService;
    private final CachedEvaluationRepository cachedEvaluationRepository;
    private final ForecastEvaluationRepository forecastEvaluationRepository;
    private final ForecastRunDispositionRepository forecastRunDispositionRepository;
    private final PipelineRunRepository pipelineRunRepository;
    private final LocationService locationService;
    private final ObjectMapper objectMapper;
    private final SolarService solarService;

    /**
     * Constructs an {@code EvaluationViewService}.
     *
     * @param briefingEvaluationService in-memory cache of batch/SSE evaluation results
     * @param cachedEvaluationRepository repository for durable cached evaluations
     * @param forecastEvaluationRepository repository for forecast evaluation rows
     * @param forecastRunDispositionRepository repository for per-candidate batch dispositions,
     *                                          read here for the stale-rating stability-skip rule
     * @param pipelineRunRepository repository read for whether a disposition's cycle has ended
     * @param locationService service for retrieving location entities
     * @param objectMapper Jackson mapper for JSON deserialisation
     * @param solarService the sole calculator for the golden/blue hour boundaries
     */
    public EvaluationViewService(BriefingEvaluationService briefingEvaluationService,
            CachedEvaluationRepository cachedEvaluationRepository,
            ForecastEvaluationRepository forecastEvaluationRepository,
            ForecastRunDispositionRepository forecastRunDispositionRepository,
            PipelineRunRepository pipelineRunRepository,
            LocationService locationService,
            ObjectMapper objectMapper,
            SolarService solarService) {
        this.briefingEvaluationService = briefingEvaluationService;
        this.cachedEvaluationRepository = cachedEvaluationRepository;
        this.forecastEvaluationRepository = forecastEvaluationRepository;
        this.forecastRunDispositionRepository = forecastRunDispositionRepository;
        this.pipelineRunRepository = pipelineRunRepository;
        this.locationService = locationService;
        this.objectMapper = objectMapper;
        this.solarService = solarService;
    }

    /**
     * Bulk-loads, for every slot with at least one nightly Gate 4 stability skip in the range, the
     * instant of its most recent such skip — see {@link ForecastRunDispositionRepository
     * #findLatestStabilitySkipTimestamps} for exactly which dispositions count.
     *
     * <p>Public so {@code ForecastController} can apply the same retraction to the raw
     * {@code forecast_evaluation} rows it reads directly for {@code GET /api/forecast} — the one
     * serve path that does not go through {@link #mergeToView} at all for a slot already covered by
     * a persisted row, and so cannot pick the rule up merely by calling a method already here.
     *
     * <p>One query per call, bounded to the caller's own served window — never called per slot.
     * Every caller loads it once per request: {@code forDateRange} and {@code
     * getScoresForEnrichmentBulk} (the two accessors behind {@code GET /api/forecast}, {@code
     * GET /api/briefing/evaluate/scores} and {@code GET /api/briefing}) each call it exactly once,
     * outside their own per-location/per-date loops, never inside one.
     *
     * <p>⚠️ <b>Known limit — the join is on location NAME, and a rename between the skip and the
     * serve breaks it.</b> {@code forecast_run_disposition.location_name} is a denormalised snapshot
     * taken when the disposition was written; renaming a location afterwards (production did this
     * the day this rule shipped — "Windy Gyll" to "Windy Gyle") means its older stability-skip rows
     * carry the old name, and this lookup — keyed on the location's CURRENT name, since that is what
     * {@code cached_evaluation} and this method's other callers key on too — misses them. The
     * practical effect is narrow and safe-direction: the renamed location's rating survives past the
     * point it should have been retracted, until its next stability skip or its next real evaluation
     * is written under the new name. Not fixed here — deliberately left as a known limit rather than
     * addressed, since a rename is rare and the failure mode is "serves a rating one cycle too long",
     * the same direction every other unknown-freshness case in this class already fails toward.
     *
     * @param start first evaluation date to include (inclusive)
     * @param end   last evaluation date to include (inclusive)
     * @return {@code "locationName|date|targetType"} to the instant of that slot's most recent
     *         stability skip; a slot with none is simply absent, never mapped to {@code null}
     */
    public Map<String, Instant> loadStabilitySkips(LocalDate start, LocalDate end) {
        Map<String, Instant> result = new HashMap<>();
        for (Object[] row : forecastRunDispositionRepository
                .findLatestStabilitySkipTimestamps(start, end)) {
            String locationName = (String) row[0];
            LocalDate date = (LocalDate) row[1];
            String eventType = (String) row[2];
            Instant lastSkippedAt = (Instant) row[3];
            result.put(stabilitySkipKey(locationName, date, eventType), lastSkippedAt);
        }
        return result;
    }

    /**
     * Bulk-loads the set of {@code "locationName|date|targetType"} slot keys whose latest
     * non-{@code SKIPPED_CACHED} {@code forecast_run_disposition} in the range is
     * {@code SKIPPED_TRIAGED} — the verdict-minimum-sample rule's "examined" evidence (a Codex
     * review of #943, P1-A; see {@code VerdictSampleGate#examinedCount}). A later
     * {@code SUBMISSION_FAILED} row for the same slot correctly becomes "the latest" here and
     * makes the slot NOT examined — it means tonight's own fresh triage passed the candidate
     * (the row started as {@code EVALUATED}/{@code FORCE_EVALUATED}) and only infrastructure kept
     * it from reaching Claude, which is the opposite of a reason to fall back to an older
     * {@code SKIPPED_TRIAGED} row; see {@link
     * ForecastRunDispositionRepository#findLatestNonCachedDispositions}'s own javadoc for the full
     * reasoning and why this is NOT excluded the way {@code SKIPPED_CACHED} is.
     *
     * <p>⚠️ <b>Sourced from the BATCH's own disposition table, never from the briefing tree's
     * weather-triage {@code Verdict}.</b> The first cut of the sample gate read {@code
     * slot.verdict() == Verdict.STANDDOWN} as a stand-in for "the batch looked at this slot" — but
     * that verdict is computed independently, across the whole horizon, and can name STANDDOWN for
     * a slot the batch never examined this cycle at all (Gate 4 stability-skipped it before ever
     * re-fetching weather for it). This method answers the question the gate actually needs: what
     * did the BATCH decide, most recently, for this slot.
     *
     * <p>Same shape and the same reasoning as {@link #loadStabilitySkips}: one bulk query per
     * serve, bounded to the caller's own served window, never called per region or per slot. A
     * failed or empty lookup must never grant "examined" — an unknown answer means nothing counts
     * as triaged, which can only make a region read as INSUFFICIENT rather than falsely SUFFICIENT,
     * the same safe direction every other unknown-freshness case in this class already fails
     * toward — so a repository failure is caught and logged rather than propagated.
     *
     * <p>Inherits the same location-NAME join limit {@link #loadStabilitySkips} documents.
     *
     * <p>A tie at the same {@code created_at} between two different non-{@code SKIPPED_CACHED}
     * categories for one slot ({@link ForecastRunDispositionRepository
     * #findLatestNonCachedDispositions} can return both rows) folds to NOT examined: a key is
     * included only when EVERY row seen for it is {@code SKIPPED_TRIAGED}, the same
     * safe-under-ambiguity direction {@link #loadStabilitySkips}'s own MAX-per-slot grouping keeps
     * unambiguous by construction.
     *
     * @param start first evaluation date to include (inclusive)
     * @param end   last evaluation date to include (inclusive)
     * @return slot keys whose latest non-cached batch decision was {@code SKIPPED_TRIAGED}
     */
    public Set<String> loadTriagedByBatch(LocalDate start, LocalDate end) {
        Map<String, Boolean> allTriaged = new HashMap<>();
        try {
            for (Object[] row : forecastRunDispositionRepository
                    .findLatestNonCachedDispositions(start, end)) {
                String locationName = (String) row[0];
                LocalDate date = (LocalDate) row[1];
                String eventType = (String) row[2];
                String disposition = (String) row[3];
                String key = stabilitySkipKey(locationName, date, eventType);
                boolean triaged = "SKIPPED_TRIAGED".equals(disposition);
                allTriaged.merge(key, triaged, (existing, incoming) -> existing && incoming);
            }
        } catch (RuntimeException e) {
            LOG.warn("[EXAMINED] Could not load batch-triage dispositions for {}..{} — every slot "
                    + "in range reads as not examined-by-triage this serve: {}",
                    start, end, e.toString());
            return Set.of();
        }
        Set<String> triagedKeys = new HashSet<>();
        allTriaged.forEach((key, everyRowTriaged) -> {
            if (everyRowTriaged) {
                triagedKeys.add(key);
            }
        });
        return triagedKeys;
    }

    /**
     * Names the locations whose latest batch decision was SKIPPED_TRIAGED, keyed by the SAME
     * {@code "regionName|date|targetType"} shape {@link #getScoresForEnrichmentBulk} uses, so a
     * caller building both indices for one window can look either up by the identical key.
     *
     * <p>⚠️ <b>This — not a flag riding on {@link BriefingEvaluationResult} — is the fix for a
     * second Codex review of #943 (P1-A, round 2).</b> The first cut stamped a synthetic {@code
     * triagedByBatch} marker onto the resolved score map, but ONLY in the branch where the resolver
     * had nothing else to return for that slot. Production always writes a real {@code
     * forecast_evaluation} triage row alongside the {@code SKIPPED_TRIAGED} disposition (see {@code
     * ForecastService#fetchWeatherAndTriage}), so the resolver almost never actually hits that
     * branch — {@code resolveForEnrichmentRetractionAware} resolves a genuine triage entry instead,
     * with the marker never attached — and {@code examinedCount} collapsed to rated-only on the
     * production shape the gate exists to protect (a 50-slot region with 35 batch-triaged, 15 rated
     * read 15-of-50, under half, INSUFFICIENT). This method hands {@code
     * BriefingRegionEvaluationRollup} the disposition-sourced location-name set DIRECTLY, so a
     * voting slot counts as examined whatever the score resolver returned for it that same
     * region/date/event — a real triage result, nothing, or a retraction marker — because the two
     * questions ("what did the batch's OWN disposition most recently decide for this slot" and
     * "what does the score resolver currently say about it") are asked independently and their
     * answers are combined by the rollup, never derived one from the other.
     *
     * <p>Built from the SAME {@link #loadTriagedByBatch} bulk read {@link
     * #getScoresForEnrichmentBulk} used to call internally — one extra {@code findAllEnabled} roster
     * fetch is the only added query, kept as its OWN small method (rather than folded into {@code
     * getScoresForEnrichmentBulk}'s existing loop) because the two questions have genuinely
     * different callers now: only the two production sites that hand a resolver pair to {@code
     * BriefingRegionEvaluationRollup.enrich} need this one.
     *
     * @param start first evaluation date to include (inclusive)
     * @param end   last evaluation date to include (inclusive)
     * @param types the target types to include
     * @return map of {@code "regionName|date|targetType"} to the set of location names whose latest
     *         non-cached batch decision for that slot was {@code SKIPPED_TRIAGED}; a key with
     *         nothing triaged is simply absent, never mapped to an empty set
     */
    public Map<String, Set<String>> getTriagedByBatchLocationNamesBulk(
            LocalDate start, LocalDate end, Set<TargetType> types) {
        return loadServeTriage(start, end, types, false).triagedByKey();
    }

    /**
     * One read of the latest-disposition query for a serve, folded into the two views it feeds: the
     * triaged-by-batch location names {@link #getTriagedByBatchLocationNamesBulk} returns, and
     * the latest disposition category per slot, which the honesty filter folds into a {@link
     * CoverageReason} (docs/engineering/tide-facts-followups-plan.md section A).
     *
     * <p>{@code EVALUATED}/{@code FORCE_EVALUATED} record only that a slot was submitted. When the
     * batch later fails the request nothing rewrites the disposition, so for those rows (and no
     * others) {@link LatestDisposition#cycleEnded} says whether the slot's cycle has finished: one
     * extra query over just their distinct job-run ids, made only when such a row exists. If it
     * fails, every {@code cycleEnded} is false and the fold reads {@code UNKNOWN}.
     *
     * <p>Fails soft like {@link #loadTriagedByBatch}: a repository failure returns empty maps. A
     * slot whose rows disagree on category (a tie at the same instant) or whose category cannot be
     * parsed has no {@code latestBySlot} entry.
     *
     * @param start first evaluation date to include (inclusive)
     * @param end   last evaluation date to include (inclusive)
     * @param types the target types to include in {@code triagedByKey}
     * @return both views; never null
     */
    public ServeTriage loadServeTriage(LocalDate start, LocalDate end, Set<TargetType> types) {
        return loadServeTriage(start, end, types, true);
    }

    private ServeTriage loadServeTriage(LocalDate start, LocalDate end, Set<TargetType> types,
            boolean withCycles) {
        DispositionRows rows = readDispositionRows(start, end);
        if (rows == null) {
            return ServeTriage.EMPTY;
        }
        SettledSlots settled = SettledSlots.settle(rows, withCycles);
        Set<Long> endedJobRuns = withCycles ? endedCycles(settled.submittedJobRuns()) : Set.of();
        return new ServeTriage(triagedByKey(settled.triagedKeys(), start, end, types),
                latestBySlot(rows, settled.categoryByKey(), endedJobRuns));
    }

    /**
     * Reads the latest non-cached disposition rows for the range into per-slot accumulators.
     *
     * @return the folded rows, or {@code null} (warned) when the repository failed
     */
    private DispositionRows readDispositionRows(LocalDate start, LocalDate end) {
        DispositionRows rows = new DispositionRows(new HashMap<>(), new HashMap<>(), new HashMap<>(),
                new HashMap<>());
        try {
            for (Object[] row : forecastRunDispositionRepository
                    .findLatestNonCachedDispositions(start, end)) {
                rows.accept(row);
            }
        } catch (RuntimeException e) {
            LOG.warn("[EXAMINED] Could not load batch dispositions for {}..{} - every slot in "
                    + "range reads as not examined-by-triage and carries no coverage reason this "
                    + "serve: {}", start, end, e.toString());
            return null;
        }
        return rows;
    }

    /**
     * Each settled slot's latest disposition, with whether its submitting cycle has ended and
     * whether its stand-down is a visibility one.
     */
    static Map<String, LatestDisposition> latestBySlot(DispositionRows rows,
            Map<String, DispositionCategory> categoryByKey, Set<Long> endedJobRuns) {
        Map<String, LatestDisposition> latestBySlot = new HashMap<>();
        categoryByKey.forEach((key, category) -> {
            boolean ended = submitted(category)
                    && !rows.jobRunsByKey().get(key).contains(null)
                    && endedJobRuns.containsAll(rows.jobRunsByKey().get(key));
            boolean lowVisibility = category == DispositionCategory.SKIPPED_TRIAGED
                    && Boolean.TRUE.equals(rows.lowVisibilityByKey().get(key));
            boolean lowCloud = category == DispositionCategory.SKIPPED_TRIAGED
                    && Boolean.TRUE.equals(rows.lowCloudByKey().get(key));
            latestBySlot.put(key, new LatestDisposition(category, ended, lowVisibility, lowCloud));
        });
        return latestBySlot;
    }

    /**
     * The serve's one disposition read, folded per slot key: the distinct dispositions, the
     * submitting job-run ids (a null id for a row that carries none) and whether every row's
     * free-text reason says low visibility.
     *
     * @param dispositionsByKey  slot key to the distinct disposition names
     * @param jobRunsByKey       slot key to the distinct job-run ids (null included)
     * @param lowVisibilityByKey slot key to whether every row of the slot says low visibility
     * @param lowCloudByKey      slot key to whether every row of the slot says low cloud
     */
    record DispositionRows(Map<String, Set<String>> dispositionsByKey,
            Map<String, Set<Long>> jobRunsByKey, Map<String, Boolean> lowVisibilityByKey,
            Map<String, Boolean> lowCloudByKey) {

        /** Folds one {@code findLatestNonCachedDispositions} row into the accumulators. */
        void accept(Object[] row) {
            String key = stabilitySkipKey((String) row[0], (LocalDate) row[1], (String) row[2]);
            dispositionsByKey.computeIfAbsent(key, k -> new HashSet<>()).add((String) row[3]);
            Long jobRunId = row.length > 5 ? (Long) row[5] : null;
            jobRunsByKey.computeIfAbsent(key, k -> new HashSet<>()).add(jobRunId);
            // Free-text reason of the same row; a tie between rows only counts as low
            // visibility when every one of them says so (the safe, under-claiming direction).
            String detail = row.length > 6 ? (String) row[6] : null;
            lowVisibilityByKey.merge(key, WeatherTriageEvaluator.isLowVisibilityReason(detail),
                    Boolean::logicalAnd);
            lowCloudByKey.merge(key, WeatherTriageEvaluator.isLowCloudReason(detail), Boolean::logicalAnd);
        }
    }

    /**
     * The slots a record can settle: the stood-down keys, each settled slot's category and the
     * job runs behind submitted ones.
     *
     * @param triagedKeys      slot keys whose only disposition is {@code SKIPPED_TRIAGED}
     * @param categoryByKey    slot key to its category, only where the record is unambiguous
     * @param submittedJobRuns job-run ids behind submitted slots (filled only when cycles are read)
     */
    record SettledSlots(Set<String> triagedKeys, Map<String, DispositionCategory> categoryByKey,
            Set<Long> submittedJobRuns) {

        /** Settles every slot of {@code rows}; a slot whose rows disagree is left out. */
        static SettledSlots settle(DispositionRows rows, boolean withCycles) {
            SettledSlots settled = new SettledSlots(new HashSet<>(), new HashMap<>(), new HashSet<>());
            rows.dispositionsByKey().forEach((key, dispositions) -> {
                if (dispositions.size() == 1) {
                    settled.settleSlot(key, dispositions.iterator().next(),
                            withCycles ? rows.jobRunsByKey().get(key) : null);
                }
            });
            return settled;
        }

        private void settleSlot(String key, String only, Set<Long> jobRunsWhenCycles) {
            if ("SKIPPED_TRIAGED".equals(only)) {
                triagedKeys.add(key);
            }
            DispositionCategory.fromString(only).ifPresent(category -> {
                categoryByKey.put(key, category);
                if (jobRunsWhenCycles != null && submitted(category)) {
                    submittedJobRuns.addAll(jobRunsWhenCycles);
                }
            });
        }
    }

    private static boolean submitted(DispositionCategory category) {
        return category == DispositionCategory.EVALUATED
                || category == DispositionCategory.FORCE_EVALUATED;
    }

    /** The subset of {@code jobRunIds} whose cycle has ended; empty (and warned) on failure. */
    private Set<Long> endedCycles(Set<Long> jobRunIds) {
        jobRunIds.remove(null);
        if (jobRunIds.isEmpty()) {
            return Set.of();
        }
        try {
            return new HashSet<>(pipelineRunRepository.endedDispositionJobRunIds(jobRunIds));
        } catch (RuntimeException e) {
            LOG.warn("[COVERAGE] Could not tell whether {} dispositions' cycles have ended - "
                    + "submitted slots read as unresolved this serve: {}",
                    jobRunIds.size(), e.toString());
            return Set.of();
        }
    }

    private Map<String, Set<String>> triagedByKey(Set<String> triagedKeys, LocalDate start,
            LocalDate end, Set<TargetType> types) {
        if (triagedKeys.isEmpty()) {
            return Map.of();
        }
        Map<String, Set<String>> byKey = new HashMap<>();
        for (LocationEntity loc : locationService.findAllEnabled()) {
            if (loc.getRegion() == null) {
                continue;
            }
            String regionName = loc.getRegion().getName();
            for (LocalDate date = start; !date.isAfter(end); date = date.plusDays(1)) {
                for (TargetType type : types) {
                    if (triagedKeys.contains(stabilitySkipKey(loc.getName(), date, type))) {
                        byKey.computeIfAbsent(regionName + "|" + date + "|" + type,
                                k -> new HashSet<>()).add(loc.getName());
                    }
                }
            }
        }
        return byKey;
    }

    /**
     * The latest non-cached disposition of one slot.
     *
     * @param category   what the pipeline last did with the slot
     * @param cycleEnded for {@code EVALUATED}/{@code FORCE_EVALUATED} only: whether the cycle that
     *                   submitted it has finished, so a result still in flight can be told from one
     *                   that will never come; false for every other category
     * @param lowVisibility for {@code SKIPPED_TRIAGED} only: whether the stand-down was weather
     *                   triage's visibility rule (under 5 km), read off the disposition's own
     *                   reason text in the same query; the honesty filter words a blanked region
     *                   whose stand-downs are mostly this "Fog forecast"; false for every other
     *                   category
     * @param lowCloud   for {@code SKIPPED_TRIAGED} only: whether the stand-down was weather
     *                   triage's low-cloud rule ("sun blocked"), read off the reason text the same
     *                   way as {@code lowVisibility}; the neighbour guard counts only these as a
     *                   witness against a carried-forward rating; false for every other category
     */
    public record LatestDisposition(DispositionCategory category, boolean cycleEnded,
            boolean lowVisibility, boolean lowCloud) {

        /**
         * A disposition with no low-cloud reason.
         *
         * @param category      what the pipeline last did with the slot
         * @param cycleEnded    whether the submitting cycle has finished
         * @param lowVisibility whether the stand-down was the visibility rule
         */
        public LatestDisposition(DispositionCategory category, boolean cycleEnded,
                boolean lowVisibility) {
            this(category, cycleEnded, lowVisibility, false);
        }

        /**
         * A disposition that carries no visibility reason (every category but a visibility
         * stand-down).
         *
         * @param category   what the pipeline last did with the slot
         * @param cycleEnded whether the submitting cycle has finished
         */
        public LatestDisposition(DispositionCategory category, boolean cycleEnded) {
            this(category, cycleEnded, false);
        }
    }

    /**
     * Both views of the serve's one disposition read.
     *
     * @param triagedByKey {@code region|date|type} to the location names last stood down by triage
     * @param latestBySlot {@code location|date|type} to the slot's latest disposition; a slot the
     *                     record cannot settle has no entry
     */
    public record ServeTriage(Map<String, Set<String>> triagedByKey,
            Map<String, LatestDisposition> latestBySlot) {

        /** The answer when the read failed or found nothing. */
        static final ServeTriage EMPTY = new ServeTriage(Map.of(), Map.of());
    }

    /**
     * The lookup key {@link #loadStabilitySkips} and every caller of {@link #mergeToView} /
     * {@link #resolveForEnrichment} agree on — location name (never id: the disposition table and
     * {@code cached_evaluation} are both keyed by name), evaluation date, event type name.
     *
     * <p>Public so a third store's reader — {@code ForecastDtoMapper} (its own {@code forecast_score}
     * BLUEBELL lookup, the API DTO's rating) — can look a slot's skip up in a
     * {@link #loadStabilitySkips} map with the exact same key shape, rather than hand-rolling the
     * format and risking it drifting from this one. {@code SlotSignalReader} (the hot-topic read
     * path) deliberately does not use this — see its own class javadoc for the owner's two-question
     * rule.
     *
     * @param locationName the location name
     * @param date         the evaluation date
     * @param targetType   SUNRISE or SUNSET
     * @return the composite key
     */
    public static String stabilitySkipKey(String locationName, LocalDate date,
            TargetType targetType) {
        return stabilitySkipKey(locationName, date, targetType.name());
    }

    /**
     * Overload for the raw string the JPQL projection returns, so {@link #loadStabilitySkips}
     * builds its map with the exact same key shape the {@link TargetType}-typed overload produces.
     */
    private static String stabilitySkipKey(String locationName, LocalDate date, String eventType) {
        return locationName + "|" + date + "|" + eventType;
    }

    /**
     * Whether evidence written at {@code evidenceWrittenAt} has been superseded by a nightly Gate 4
     * stability skip decided afterwards, and must therefore not be served on its own.
     *
     * <p>A nightly stability skip writes no row to {@code cached_evaluation} or
     * {@code forecast_evaluation} — the whole reason the defect this guards against exists — so
     * this is evidence the precedence rule in {@link #cachedWins} cannot see by comparing the two
     * tables against each other. It has to be checked separately, before precedence, against both
     * sources independently (a fresher forecast row and a stale cache retract only the cache; both
     * stale retracts both).
     *
     * <p>Either argument {@code null} never retracts: no evidence instant means nothing to compare
     * (the existing {@code cachedIsAtLeastAsFresh}/{@code cachedWins} null convention — unknown age
     * keeps today's behaviour), and no stability skip means the pipeline has recorded no decision
     * against this slot at all.
     *
     * <p>⚠️ <b>Accepted trade-off — "newest decision wins" cuts both ways.</b> A hand-started admin
     * run or a JFDI force-submit made shortly BEFORE the nightly cycle starts is retracted a few
     * minutes later if that same cycle's Gate 4 policy declines the slot — the evaluation was real
     * and current when it landed, but the pipeline's own next look is what this rule treats as the
     * newer word on the subject. This is not a bug to fix: the rule has no way to know a human just
     * asked for that slot, and treating an admin evaluation as exempt would mean the one path most
     * likely to be re-checked deliberately (an operator chasing a specific forecast) is also the one
     * path immune to ever being retracted once stale. The window is short — one nightly cycle — and
     * a genuinely wanted rating survives it if the slot is still Gate-4-eligible; if it is not, that
     * is the same policy every other slot answers to.
     *
     * @param evidenceWrittenAt   when the cached result or forecast row was written, or
     *                            {@code null} when unknown
     * @param latestStabilitySkipAt the slot's most recent {@code SKIPPED_STABILITY} disposition
     *                              instant, or {@code null} when it has none
     * @return true when the evidence predates the skip and must be treated as absent
     */
    public static boolean isRetractedByStabilitySkip(Instant evidenceWrittenAt,
            Instant latestStabilitySkipAt) {
        return evidenceWrittenAt != null && latestStabilitySkipAt != null
                && latestStabilitySkipAt.isAfter(evidenceWrittenAt);
    }

    /**
     * Whether a slot must be served as retracted: it carries a recorded stability skip AND no live
     * evidence survives that skip — neither a cached result written after it, nor a forecast row
     * that both postdates it AND has something to say (a rating or a triage reason).
     *
     * <p>⚠️ <b>This is a property of the SLOT, not of whether a caller happened to see the stale
     * evidence.</b> A second Codex re-review of #940 found the gap {@link #isRetractedByStabilitySkip}
     * alone cannot close: {@link #loadLatestForecasts} returns the single latest
     * {@code forecast_evaluation} row per slot, and that row can be a newer, empty one — an
     * {@code ABANDONED} batch row, or any other {@code PENDING}-then-closed-out row with neither a
     * rating nor a triage reason — written AFTER a real rated row and hiding it from every caller
     * here (see that method's own javadoc). Checking "is the evidence I can see stale" answers "no"
     * for that empty row, because it postdates the skip; but "no" is the wrong answer, because the
     * ONLY reason anything postdates the skip is a row that says nothing at all. The two prior
     * per-source checks ({@link #isRetractedByStabilitySkip} against the cache and against the
     * forecast row independently) are still exactly right for deciding <em>which</em> live source
     * should speak once at least one survives — see {@link #resolveForEnrichmentRetractionAware} —
     * this method answers the prior question of whether ANYTHING survives at all, and it does not
     * matter whether the caller saw the stale rated row, a newer empty row hiding it, or nothing.
     *
     * <p>No skip recorded at all means the pipeline has made no decision against this slot, so this
     * always returns {@code false} without inspecting the evidence — the "no skip, a newer empty
     * row hides an older rating" case is unrelated to this rule and unchanged by it.
     *
     * <p>Canopy (woodland) and bluebell slots are not exempted: {@code ForecastTaskCollector} runs
     * {@code eligibilityPolicy.resolve(...)} — the call that can produce a {@code SKIPPED_STABILITY}
     * disposition — for every candidate before it branches on {@code woodlandTask}/
     * {@code bluebellWoodInSeason}, so a canopy or bluebell slot can carry the same disposition a
     * sky slot can. Both mini-batches write their ratings into {@code cached_evaluation} via
     * {@code BriefingEvaluationService.mergeWoodlandFromBatch}/{@code mergeBluebellFromBatch} — the
     * same store {@link #getScoresForEnrichment} already reads — so no rating source is invisible
     * to this rule and no location-type carve-out is needed.
     *
     * <p>The ONE place every resolver path decides retraction, so the single-key read, the bulk
     * read, {@link #mergeToView} and {@code ForecastController}'s raw-row filter cannot disagree —
     * see the class javadoc.
     *
     * @param cachedResult          the raw cached entry for the slot, or null
     * @param cachedEvaluatedAt     when the cache entry was written, or null when unknown
     * @param forecastRow           the slot's latest {@code forecast_evaluation} row, or null
     * @param latestStabilitySkipAt the slot's most recent stability skip instant, or null
     * @return true when the slot must be served as never-rated because of a stability skip
     */
    public static boolean isSlotRetracted(BriefingEvaluationResult cachedResult,
            Instant cachedEvaluatedAt, ForecastEvaluationEntity forecastRow,
            Instant latestStabilitySkipAt) {
        if (latestStabilitySkipAt == null) {
            return false;
        }
        boolean cacheLive = cachedResult != null && !isRetractedByStabilitySkip(
                cacheWriteTime(cachedResult, cachedEvaluatedAt), latestStabilitySkipAt);
        boolean forecastLive = hasSomethingToSay(forecastRow) && !isRetractedByStabilitySkip(
                forecastRunInstant(forecastRow), latestStabilitySkipAt);
        return !cacheLive && !forecastLive;
    }

    /**
     * Retracts a cached result if it predates the slot's most recent stability skip.
     *
     * @param cachedResult          the cached entry, or null
     * @param cacheEvaluatedAt      when the cache entry was written — the region stamp, resolved to
     *                              the per-location write time the same way {@link #cacheWriteTime}
     *                              does, inside this method
     * @param latestStabilitySkipAt the slot's most recent stability skip instant, or null
     * @return {@code cachedResult} unchanged, or {@code null} when it must be treated as absent
     */
    private static BriefingEvaluationResult retractStaleEvidence(BriefingEvaluationResult cachedResult,
            Instant cacheEvaluatedAt, Instant latestStabilitySkipAt) {
        if (cachedResult == null) {
            return null;
        }
        Instant writtenAt = cacheWriteTime(cachedResult, cacheEvaluatedAt);
        return isRetractedByStabilitySkip(writtenAt, latestStabilitySkipAt) ? null : cachedResult;
    }

    /**
     * Retracts a {@code forecast_evaluation} row if it predates the slot's most recent stability
     * skip — whether the row carries a rating or only a triage reason. A stale triage row must be
     * retracted exactly like a stale rating: otherwise a slot the pipeline has since decided not to
     * re-look at would go on reading as a weather stand-down from a run the pipeline has moved past,
     * rather than as the never-rated slot it now is.
     *
     * @param forecastRow           the row, or null
     * @param latestStabilitySkipAt the slot's most recent stability skip instant, or null
     * @return {@code forecastRow} unchanged, or {@code null} when it must be treated as absent
     */
    private static ForecastEvaluationEntity retractStaleForecastRow(
            ForecastEvaluationEntity forecastRow, Instant latestStabilitySkipAt) {
        return isRetractedByStabilitySkip(forecastRunInstant(forecastRow), latestStabilitySkipAt)
                ? null : forecastRow;
    }

    /**
     * Returns the merged evaluation view for all locations in a region.
     *
     * <p>No production caller: this stays as the entry point {@code EvaluationViewServiceTest}
     * drives {@code buildView} (merge precedence, retraction, stability skips) through for a whole
     * region's locations.
     *
     * @param regionId   the region primary key
     * @param date       the forecast date
     * @param targetType SUNRISE or SUNSET
     * @return one view per location in the region
     */
    public List<LocationEvaluationView> forRegion(Long regionId, LocalDate date,
            TargetType targetType) {
        List<LocationEntity> regionLocations = locationService.findAllEnabled().stream()
                .filter(loc -> loc.getRegion() != null && loc.getRegion().getId().equals(regionId))
                .toList();

        if (regionLocations.isEmpty()) {
            return List.of();
        }

        String regionName = regionLocations.getFirst().getRegion().getName();
        Map<String, BriefingEvaluationResult> cached =
                briefingEvaluationService.getCachedScores(regionName, date, targetType);
        Map<String, Instant> stabilitySkips = loadStabilitySkips(date, date);

        List<LocationEvaluationView> views = new ArrayList<>();
        for (LocationEntity loc : regionLocations) {
            views.add(buildView(loc, date, targetType, cached.get(loc.getName()), stabilitySkips));
        }
        return views;
    }

    /**
     * Returns the merged evaluation view for a single location.
     *
     * @param locationId the location primary key
     * @param date       the forecast date
     * @param targetType SUNRISE or SUNSET
     * @return the merged view
     */
    public LocationEvaluationView forLocation(Long locationId, LocalDate date,
            TargetType targetType) {
        LocationEntity loc = locationService.findAllEnabled().stream()
                .filter(l -> l.getId().equals(locationId))
                .findFirst()
                .orElse(null);
        if (loc == null) {
            return emptyView(new SlotId(locationId, null, null, null, date, targetType));
        }

        BriefingEvaluationResult cachedResult = null;
        if (loc.getRegion() != null) {
            Map<String, BriefingEvaluationResult> cached =
                    briefingEvaluationService.getCachedScores(
                            loc.getRegion().getName(), date, targetType);
            cachedResult = cached.get(loc.getName());
        }
        return buildView(loc, date, targetType, cachedResult, loadStabilitySkips(date, date));
    }

    /**
     * Returns merged evaluation views for all enabled locations across a date range.
     *
     * <p>Used by the Map tab to load all scores in a single call. Returns a flat list
     * covering every (location, date, targetType) combination that has any data.
     *
     * @param start the start date (inclusive)
     * @param end   the end date (inclusive)
     * @param types the target types to include
     * @return all views with data, ordered by date then location
     */
    public List<LocationEvaluationView> forDateRange(LocalDate start, LocalDate end,
            Set<TargetType> types) {
        List<LocationEntity> locations = locationService.findAllEnabled();
        Map<String, CachedEntry> cachedByKey = loadCachedEvaluations(start, end, locations);
        Map<String, ForecastEvaluationEntity> latestForecasts =
                loadLatestForecasts(locations, start, end, types);
        Map<String, Instant> stabilitySkips = loadStabilitySkips(start, end);
        Map<Long, LocationEntity> byId = locations.stream()
                .collect(Collectors.toMap(LocationEntity::getId, loc -> loc, (a, b) -> a));
        // ⚠️ The light times are attached HERE and not inside `buildViews`, which is shared with
        // `cachedOnlyViewsForDateRange` — i.e. with `GET /api/forecast`, the map's primary
        // endpoint. That caller hands every surviving view to `ForecastDtoMapper.toSparseListDto`,
        // which reads none of the four, and drops most of them first as already covered by a
        // persisted forecast row. Attaching in the shared method therefore spent three Meeus calls
        // per cached-only row, on every map mount, for a value nothing on that path can read. The
        // fields are serialised by ONE endpoint, so exactly one path pays for them.
        return buildViews(cachedByKey, latestForecasts, locations, start, end, types, stabilitySkips)
                .stream()
                .map(view -> withLight(view, byId.get(view.locationId())))
                .toList();
    }

    /**
     * Returns only the cached-only views for a date range, skipping the per-location
     * {@code forecast_evaluation} load and merge that {@link #forDateRange} performs.
     *
     * <p>{@code GET /api/forecast} already loads its own latest {@code forecast_evaluation} rows and
     * only needs the cached-only (not-yet-persisted) rows from here, so re-querying
     * {@code forecast_evaluation} once per location would be wasted work — an N+1 on the map's
     * primary endpoint. Because {@link #mergeToView} gives cached results priority, passing an empty
     * forecast map yields exactly the {@code CACHED_EVALUATION} views {@code forDateRange} would
     * produce (and {@code NONE} for the rest, which are dropped). The caller passes its already-loaded
     * enabled locations so this adds no extra {@code findAllEnabled} query.
     *
     * @param start     the start date (inclusive)
     * @param end       the end date (inclusive)
     * @param types     the target types to include
     * @param locations the enabled locations, supplied by the caller to avoid a repeat query
     * @return the cached-only views, ordered by date then location
     */
    public List<LocationEvaluationView> cachedOnlyViewsForDateRange(LocalDate start, LocalDate end,
            Set<TargetType> types, List<LocationEntity> locations) {
        return cachedOnlyViewsForDateRange(start, end, types, locations,
                loadStabilitySkips(start, end));
    }

    /**
     * Overload of {@link #cachedOnlyViewsForDateRange} for a caller that has already bulk-loaded
     * the range's stability skips for its own retraction pass over {@code forecast_evaluation} —
     * {@code ForecastController.getForecasts} is the one caller today. Saves a second identical
     * query within the same request; behaviour is otherwise identical.
     *
     * @param start          the start date (inclusive)
     * @param end            the end date (inclusive)
     * @param types          the target types to include
     * @param locations      the enabled locations, supplied by the caller to avoid a repeat query
     * @param stabilitySkips the range's stability skips, keyed as {@link #loadStabilitySkips} keys them
     * @return the cached-only views, ordered by date then location
     */
    public List<LocationEvaluationView> cachedOnlyViewsForDateRange(LocalDate start, LocalDate end,
            Set<TargetType> types, List<LocationEntity> locations,
            Map<String, Instant> stabilitySkips) {
        Map<String, CachedEntry> cachedByKey = loadCachedEvaluations(start, end, locations);
        return buildViews(cachedByKey, Map.of(), locations, start, end, types, stabilitySkips);
    }

    /**
     * Loads the latest {@code forecast_evaluation} row per (location, date, target type) for the
     * range, keyed by {@code locationId|date|targetType}.
     *
     * <p>Uses the dedup-at-source bulk query (one statement for every location, backed by
     * {@code idx_forecast_eval_latest_run}) rather than a range query per location. The former shape
     * issued ~one round trip per enabled location and pulled <em>every</em> historical run over the
     * window — this table is insert-only — only to discard all but the latest per slot.
     *
     * <p>Two behaviours of the bulk query are load-bearing and must not be simplified away: it does
     * <em>not</em> filter target type (so the {@code types} guard stays), and its
     * {@code forecastRunAt = (SELECT MAX(...))} predicate returns <em>both</em> rows on an exact
     * timestamp tie (so the strict-{@code isAfter} reduction below stays, keeping the first row seen
     * exactly as before — a {@code Collectors.toMap} would throw on the duplicate key).
     *
     * <p>⚠️ <b>"Latest" can be an empty row, and an empty row hides whatever rated one came before
     * it.</b> {@code forecast_evaluation} is insert-only, and a slot's {@code PENDING} row from a
     * later cycle — later {@code SCORED}, or closed out {@code ABANDONED} with neither a rating nor
     * a triage reason — is a genuinely newer row that this query correctly returns in place of an
     * older rated one. A caller that then asks "is the row I can see stale relative to the skip"
     * gets "no" for that empty row, because it truly postdates the skip — but "no" is the wrong
     * answer to "does live evidence survive", because the row that postdates the skip says nothing
     * at all. This is why stability-skip retraction is keyed on {@link #isSlotRetracted} — a
     * skip recorded against the slot AND no live evidence anywhere, cache or row — rather than on
     * asking whether the ONE row this method happens to return is individually stale: the latter
     * question has no way to see the rated row this method is, by design, hiding.
     */
    private Map<String, ForecastEvaluationEntity> loadLatestForecasts(List<LocationEntity> locations,
            LocalDate start, LocalDate end, Set<TargetType> types) {
        List<Long> locationIds = locations.stream()
                .map(LocationEntity::getId)
                .toList();
        if (locationIds.isEmpty()) {
            // An empty IN list is invalid on some dialects — mirror the guard in ForecastController.
            return Map.of();
        }
        Map<String, ForecastEvaluationEntity> latestForecasts = new HashMap<>();
        for (ForecastEvaluationEntity row : forecastEvaluationRepository
                .findLatestRunPerSlotByLocationIds(locationIds, start, end)) {
            if (!types.contains(row.getTargetType())) {
                continue;
            }
            String key = row.getLocation().getId() + "|" + row.getTargetDate()
                    + "|" + row.getTargetType();
            ForecastEvaluationEntity existing = latestForecasts.get(key);
            if (existing == null
                    || row.getForecastRunAt().isAfter(existing.getForecastRunAt())) {
                latestForecasts.put(key, row);
            }
        }
        return latestForecasts;
    }

    /**
     * Merges cached evaluations and (optionally) latest forecast rows into views for every
     * location × date × target type, dropping {@code NONE} results. Shared by {@link #forDateRange}
     * (with forecast rows) and {@link #cachedOnlyViewsForDateRange} (with an empty forecast map).
     */
    private List<LocationEvaluationView> buildViews(Map<String, CachedEntry> cachedByKey,
            Map<String, ForecastEvaluationEntity> latestForecasts, List<LocationEntity> locations,
            LocalDate start, LocalDate end, Set<TargetType> types,
            Map<String, Instant> stabilitySkips) {
        List<LocationEvaluationView> views = new ArrayList<>();
        for (LocationEntity loc : locations) {
            String regionName = loc.getRegion() != null ? loc.getRegion().getName() : null;
            Long regionId = loc.getRegion() != null ? loc.getRegion().getId() : null;

            for (LocalDate date = start; !date.isAfter(end); date = date.plusDays(1)) {
                for (TargetType type : types) {
                    // Check cached evaluation
                    BriefingEvaluationResult cachedResult = null;
                    Instant cachedEvaluatedAt = null;
                    if (regionName != null) {
                        String cacheKey = regionName + "|" + date + "|" + type;
                        CachedEntry regionEntry = cachedByKey.get(cacheKey);
                        if (regionEntry != null) {
                            cachedResult = regionEntry.results().get(loc.getName());
                            cachedEvaluatedAt = regionEntry.evaluatedAt();
                        }
                    }

                    // Check forecast_evaluation
                    String forecastKey = loc.getId() + "|" + date + "|" + type;
                    ForecastEvaluationEntity forecastRow = latestForecasts.get(forecastKey);

                    // Apply merge rule
                    LocationEvaluationView view = mergeToView(
                            new SlotId(loc.getId(), loc.getName(), regionId, regionName, date, type),
                            cachedResult, cachedEvaluatedAt, forecastRow,
                            stabilitySkips.get(stabilitySkipKey(loc.getName(), date, type)));

                    if (view.source() != Source.NONE) {
                        views.add(view);
                    }
                }
            }
        }
        return views;
    }

    /**
     * Returns merged evaluation results for a region, keyed by location name.
     *
     * <p>Convenience method for Plan tab enrichment — returns the same shape as
     * {@link BriefingEvaluationService#getCachedScores}, resolved against
     * {@code forecast_evaluation}: a cached entry speaks for its location only while it is at
     * least as fresh as that location's latest forecast row, and the row speaks otherwise —
     * scored when it carries a rating, triaged when it carries only a reason.
     *
     * <p>The rows arrive in ONE query for the whole region rather than a {@code findTop} per
     * location. Gating needs a row for <em>every</em> location, not only the ones the cache
     * misses, so keeping the point lookup would have turned an occasional query into a
     * per-location fan-out on the briefing build path — which calls this once per region × date ×
     * event.
     *
     * @param regionName the region name
     * @param date       the forecast date
     * @param targetType SUNRISE or SUNSET
     * @return map of locationName to evaluation result
     */
    public Map<String, BriefingEvaluationResult> getScoresForEnrichment(
            String regionName, LocalDate date, TargetType targetType) {
        Map<String, BriefingEvaluationResult> cached =
                briefingEvaluationService.getCachedScores(regionName, date, targetType);
        Instant cachedEvaluatedAt = cached.isEmpty() ? null
                : briefingEvaluationService.getCachedEvaluatedAt(regionName, date, targetType)
                        .orElse(null);

        List<LocationEntity> regionLocations = locationService.findAllEnabled().stream()
                .filter(loc -> loc.getRegion() != null
                        && loc.getRegion().getName().equals(regionName))
                .toList();
        Map<String, ForecastEvaluationEntity> latest =
                loadLatestForecasts(regionLocations, date, date, Set.of(targetType));
        Map<String, Instant> stabilitySkips = loadStabilitySkips(date, date);

        Map<String, BriefingEvaluationResult> result = new HashMap<>();
        for (LocationEntity loc : regionLocations) {
            String key = stabilitySkipKey(loc.getName(), date, targetType);
            Instant latestSkipAt = stabilitySkips.get(key);
            BriefingEvaluationResult resolved = resolveForEnrichmentRetractionAware(loc.getName(),
                    cached.get(loc.getName()), cachedEvaluatedAt,
                    latest.get(loc.getId() + "|" + date + "|" + targetType), latestSkipAt);
            // The verdict-minimum-sample rule's "examined" evidence (VerdictSampleGate#
            // examinedCount) is NOT derived from this map — a second Codex review of #943 (P1-A,
            // round 2) found that stamping a synthetic marker here only reached the branch where
            // this method had nothing else to return, which production almost never hits (a batch
            // triage always writes a real forecast_evaluation row too, so `resolved` is usually a
            // genuine triage result already). BriefingRegionEvaluationRollup now reads {@link
            // #getTriagedByBatchLocationNamesBulk}
            // directly — a set of names independent of whatever this map resolves to for the same
            // slot, so it reaches the rollup whether `resolved` here is a triage result, null, or a
            // retraction marker.
            if (resolved != null) {
                result.put(loc.getName(), resolved);
            }
        }

        // Cached entries whose location is not in the enabled roster — renamed, disabled, or moved
        // to another region since the batch wrote them. This map used to START as a copy of the
        // cache, so they were carried; dropping them here would be an unrelated behaviour change
        // riding along with the freshness fix. By definition they have no forecast row to be gated
        // against.
        cached.forEach(result::putIfAbsent);
        return result;
    }

    /**
     * {@link #getScoresForEnrichment}, filtered so a caller that has no branch for
     * {@link BriefingEvaluationResult#retracted} cannot accidentally treat a retraction marker as a
     * rating, or accidentally average, count or rank a rating the rest of the product no longer
     * shows.
     *
     * <p>{@code getScoresForEnrichment} has to be able to say "this location HAD something, and a
     * stability skip is why it does not any more" — that is what lets
     * {@link BriefingRegionEvaluationRollup#enrichSlot} tell a genuine retraction apart from a slot
     * it was never asked about, and clear the embedded rating rather than leave it. A caller that
     * only ever wants to know "what does this location's sky look like RIGHT NOW" has no analogous
     * branch and no business receiving a marker whose every numeric field is {@code null} except
     * {@code locationName} — a caller that forgot to check {@code retracted()} would either NPE on a
     * null rating or silently treat the marker as "no opinion", both accidents of what the caller
     * happened to do next rather than a decision anyone made. This method removes that whole class
     * of mistake by construction: what comes back contains only live evidence, exactly as if the
     * retracted location had never been evaluated at all.
     *
     * <p>⚠️ <b>One region/date/event per call, three queries each — never loop this over a
     * window.</b> A caller that needs live scores for MANY slots in one pass — a rollup spanning
     * several regions, dates or events — must load {@link #getLiveScoresForEnrichmentBulk} once
     * instead: this method's per-call cost ({@link #getScoresForEnrichment}'s own three queries:
     * the enabled roster, the latest forecast rows, the stability dispositions) is fine for a
     * handful of calls and a real multiplication for dozens (a Codex review of #940 caught a
     * rollup looping this method across every region and event).
     * The single-key form suits a caller that resolves one region at a time.
     *
     * @param regionName the region name
     * @param date       the forecast date
     * @param targetType SUNRISE or SUNSET
     * @return map of locationName to evaluation result, containing no retraction markers
     */
    public Map<String, BriefingEvaluationResult> getLiveScoresForEnrichment(
            String regionName, LocalDate date, TargetType targetType) {
        Map<String, BriefingEvaluationResult> all =
                getScoresForEnrichment(regionName, date, targetType);
        if (all.isEmpty()) {
            return all;
        }
        Map<String, BriefingEvaluationResult> live = new HashMap<>();
        for (Map.Entry<String, BriefingEvaluationResult> entry : all.entrySet()) {
            if (!entry.getValue().retracted()) {
                live.put(entry.getKey(), entry.getValue());
            }
        }
        return live;
    }

    /**
     * Bulk equivalent of {@link #getScoresForEnrichment} across a whole date range, keyed by
     * {@code "regionName|date|targetType"}.
     *
     * <p>Same precedence — in-memory cached scores win while they are at least as fresh as the
     * location's latest {@code forecast_evaluation} row, which speaks otherwise. Either way the
     * winner supplies rating, summary and headline together. The difference is query shape: the
     * merge issues a <em>single</em> dedup-at-source query for
     * every region-assigned location, instead of one {@code findTop} per (location, date,
     * targetType) or one range query per location. Serving a briefing re-enriches the full plan
     * window in a single pass, so this collapses what was O(locations × dates × targets) point
     * lookups — and then O(locations) range scans — into one indexed statement.
     *
     * @param start the start date (inclusive)
     * @param end   the end date (inclusive)
     * @param types the target types to include
     * @return map of {@code "regionName|date|targetType"} to a map of locationName → result
     */
    public Map<String, Map<String, BriefingEvaluationResult>> getScoresForEnrichmentBulk(
            LocalDate start, LocalDate end, Set<TargetType> types) {
        List<LocationEntity> locations = locationService.findAllEnabled();
        // One bulk load for the whole window — see the class javadoc on why a stability skip is
        // applied before precedence rather than inside it.
        Map<String, Instant> stabilitySkips = loadStabilitySkips(start, end);
        // The force-evaluation sample exemption's one fact (owner decision, 2026-09-29; see
        // VerdictSampleGate) is no longer loaded or compared here at all — it rides the winning
        // BriefingEvaluationResult's own `forced` field, stamped once at write time by
        // ForecastResultHandler#buildResult, so this method has nothing left to bulk-load for it.
        // See resolveForEnrichmentRetractionAware's own javadoc for why the previous timestamp
        // comparison against a bulk-loaded disposition map was abandoned.
        // The verdict-minimum-sample rule's "examined" evidence (VerdictSampleGate#examinedCount)
        // is NOT loaded or stamped here any more (a second Codex review of #943, P1-A round 2) —
        // see getTriagedByBatchLocationNamesBulk's own javadoc for why a flag riding on this
        // method's return value could not reach the rollup for the production shape the gate
        // exists to protect. Callers that need it call that method directly, keyed the same way
        // this method's own return value is.

        CachedWindow cachedWindow = loadCachedWindow(locations, start, end, types);
        Map<Long, Map<String, ForecastEvaluationEntity>> latestByLocationId =
                latestForecastsByLocationId(locations, start, end, types);
        Map<String, Map<String, BriefingEvaluationResult>> byKey = resolveWindow(
                locations, cachedWindow, latestByLocationId, stabilitySkips, start, end, types);
        carryForwardUnrostered(byKey, cachedWindow.cachedByKey());
        return byKey;
    }

    /**
     * Step 1 of {@link #getScoresForEnrichmentBulk}: the in-memory cached scores of every
     * region/date/type in the window, with the write-time stamp of each key that has any.
     */
    private CachedWindow loadCachedWindow(List<LocationEntity> locations, LocalDate start,
            LocalDate end, Set<TargetType> types) {
        // 1. In-memory cached scores for every region/date/type in the window — no DB round trip.
        //    Bulk-loaded once here (rather than once per location) because
        //    BriefingEvaluationService.getCachedScores already answers for a whole region, and its
        //    write-time stamp is a per-key, not per-location, lookup.
        Set<String> regionNames = locations.stream()
                .filter(loc -> loc.getRegion() != null)
                .map(loc -> loc.getRegion().getName())
                .collect(java.util.stream.Collectors.toSet());
        Map<String, Map<String, BriefingEvaluationResult>> cachedByKey = new HashMap<>();
        Map<String, Instant> cachedEvaluatedAtByKey = new HashMap<>();
        for (String regionName : regionNames) {
            for (LocalDate date = start; !date.isAfter(end); date = date.plusDays(1)) {
                for (TargetType type : types) {
                    Map<String, BriefingEvaluationResult> cached =
                            briefingEvaluationService.getCachedScores(regionName, date, type);
                    if (cached.isEmpty()) {
                        continue;
                    }
                    String key = regionName + "|" + date + "|" + type;
                    cachedByKey.put(key, cached);
                    briefingEvaluationService.getCachedEvaluatedAt(regionName, date, type)
                            .ifPresent(at -> cachedEvaluatedAtByKey.put(key, at));
                }
            }
        }
        return new CachedWindow(cachedByKey, cachedEvaluatedAtByKey);
    }

    /**
     * Step 2 of {@link #getScoresForEnrichmentBulk}: the latest forecast row per
     * (location, date, type) for every region-assigned location, one query.
     */
    private Map<Long, Map<String, ForecastEvaluationEntity>> latestForecastsByLocationId(
            List<LocationEntity> locations, LocalDate start, LocalDate end, Set<TargetType> types) {
        // 2. forecast_evaluation — ONE bulk query for every region-assigned location, reduced in
        //    memory to the latest row per (location, date, type). Previously this issued a range
        //    query per location, each pulling every historical run over the window from an
        //    insert-only table just to keep the newest per slot. The type guard and the strict
        //    isAfter reduction are retained: the bulk query doesn't filter target type, and its
        //    MAX(forecastRunAt) predicate returns both rows on an exact tie.
        List<Long> regionLocationIds = locations.stream()
                .filter(loc -> loc.getRegion() != null)
                .map(LocationEntity::getId)
                .toList();
        Map<Long, Map<String, ForecastEvaluationEntity>> latestByLocationId = new HashMap<>();
        if (!regionLocationIds.isEmpty()) {
            for (ForecastEvaluationEntity row : forecastEvaluationRepository
                    .findLatestRunPerSlotByLocationIds(regionLocationIds, start, end)) {
                if (types.contains(row.getTargetType())) {
                    keepLatest(latestByLocationId
                            .computeIfAbsent(row.getLocation().getId(), k -> new HashMap<>()), row);
                }
            }
        }
        return latestByLocationId;
    }

    /** Keeps {@code row} in {@code latest} unless a strictly newer row for its slot is already there. */
    static void keepLatest(Map<String, ForecastEvaluationEntity> latest, ForecastEvaluationEntity row) {
        String fk = row.getTargetDate() + "|" + row.getTargetType();
        ForecastEvaluationEntity existing = latest.get(fk);
        if (existing == null || row.getForecastRunAt().isAfter(existing.getForecastRunAt())) {
            latest.put(fk, row);
        }
    }

    /**
     * Step 3 of {@link #getScoresForEnrichmentBulk}: one pass over every
     * (location, date, type) through the single-key decision.
     */
    private static Map<String, Map<String, BriefingEvaluationResult>> resolveWindow(
            List<LocationEntity> locations, CachedWindow cachedWindow,
            Map<Long, Map<String, ForecastEvaluationEntity>> latestByLocationId,
            Map<String, Instant> stabilitySkips, LocalDate start, LocalDate end,
            Set<TargetType> types) {
        // 3. ONE pass, per (location, date, type), through the SAME decision
        //    (resolveForEnrichmentRetractionAware) the single-key getScoresForEnrichment calls —
        //    never a separate cache-then-forecast reconciliation. That two-phase shape used to
        //    decide "is this location's evidence stale" per source, independently, and a location
        //    whose only visible forecast row was a newer EMPTY one (nothing to say) was never
        //    flagged stale by either phase — its OWN row postdates the skip — so it silently
        //    resolved to absent rather than to the retraction marker. Resolving per slot, with
        //    both sources in hand together, is what lets isSlotRetracted answer the real question
        //    ("does ANY live evidence survive this skip") instead of two independent, incomplete
        //    ones. All in-memory lookups: no additional queries over step 1/2 above. `forced`
        //    itself is never looked up here — it rides whichever BriefingEvaluationResult the
        //    resolve call below returns, stamped once at write time.
        Map<String, Map<String, BriefingEvaluationResult>> byKey = new HashMap<>();
        for (LocationEntity loc : locations) {
            if (loc.getRegion() == null) {
                continue;
            }
            String regionName = loc.getRegion().getName();
            Map<String, ForecastEvaluationEntity> latestForLoc =
                    latestByLocationId.getOrDefault(loc.getId(), Map.of());
            for (LocalDate date = start; !date.isAfter(end); date = date.plusDays(1)) {
                for (TargetType type : types) {
                    String key = regionName + "|" + date + "|" + type;
                    BriefingEvaluationResult cachedResult = cachedWindow.cachedByKey()
                            .getOrDefault(key, Map.of()).get(loc.getName());
                    Instant cachedEvaluatedAt = cachedWindow.cachedEvaluatedAtByKey().get(key);
                    ForecastEvaluationEntity forecastRow = latestForLoc.get(date + "|" + type);
                    String slotKey = stabilitySkipKey(loc.getName(), date, type);
                    Instant skipAt = stabilitySkips.get(slotKey);
                    BriefingEvaluationResult resolved = resolveForEnrichmentRetractionAware(
                            loc.getName(), cachedResult, cachedEvaluatedAt, forecastRow, skipAt);
                    if (resolved != null) {
                        byKey.computeIfAbsent(key, k -> new HashMap<>())
                                .put(loc.getName(), resolved);
                    }
                }
            }
        }
        return byKey;
    }

    /**
     * The last stage of {@link #getScoresForEnrichmentBulk}: cached entries for locations that are
     * not in the enabled roster ride through unchanged.
     */
    static void carryForwardUnrostered(Map<String, Map<String, BriefingEvaluationResult>> byKey,
            Map<String, Map<String, BriefingEvaluationResult>> cachedByKey) {
        // Cached entries whose location is not in the enabled roster — renamed, disabled, or moved
        // to another region since the batch wrote them. Same fail-open carry-forward
        // getScoresForEnrichment documents and for the identical reason: by definition they have
        // no forecast row or skip check available (the current roster is all step 2/3 cover), so
        // they are appended unconditionally rather than through the decision method above. `forced`
        // needs no special handling here, unlike under the old timestamp-inference design: the
        // cached entry is carried forward UNCHANGED, so whatever provenance it was stamped with at
        // write time (by ForecastResultHandler) rides along exactly as stored.
        for (Map.Entry<String, Map<String, BriefingEvaluationResult>> entry
                : cachedByKey.entrySet()) {
            Map<String, BriefingEvaluationResult> regionMap =
                    byKey.computeIfAbsent(entry.getKey(), k -> new HashMap<>());
            entry.getValue().forEach(regionMap::putIfAbsent);
        }
    }

    /**
     * Step 1's result: the cached scores per "region|date|type" key and the write-time stamp of
     * each key that has one.
     *
     * @param cachedByKey            key to locationName → cached result
     * @param cachedEvaluatedAtByKey key to the cache write instant
     */
    record CachedWindow(Map<String, Map<String, BriefingEvaluationResult>> cachedByKey,
            Map<String, Instant> cachedEvaluatedAtByKey) {
    }

    /**
     * {@link #getScoresForEnrichmentBulk}, filtered so a caller covering a whole window can load that
     * window with ONE bulk query set and still never receive a retraction marker, exactly as
     * {@link #getLiveScoresForEnrichment} guarantees for a single region/date/event.
     *
     * <p>⚠️ <b>This is the fix for a real query-count regression, not a convenience overload.</b>
     * A caller that needs live scores for many region/date/event slots in one build must call
     * this ONCE for the whole window and read the result in memory, never
     * {@link #getLiveScoresForEnrichment} in a loop: each single-key call costs three queries
     * (the enabled roster, the latest forecast rows, the stability dispositions), so a loop over
     * even a modest region count turns a handful of DB round trips into dozens per rollup — the
     * defect a Codex review of #940 caught in a since-retired rollup. This method costs the
     * same small, constant number of queries as {@link #getScoresForEnrichmentBulk} regardless of
     * how many regions, dates or events the window covers.
     *
     * @param start the start date (inclusive)
     * @param end   the end date (inclusive)
     * @param types the target types to include
     * @return map of {@code "regionName|date|targetType"} to a map of locationName → result,
     *         containing no retraction markers
     */
    public Map<String, Map<String, BriefingEvaluationResult>> getLiveScoresForEnrichmentBulk(
            LocalDate start, LocalDate end, Set<TargetType> types) {
        Map<String, Map<String, BriefingEvaluationResult>> all =
                getScoresForEnrichmentBulk(start, end, types);
        Map<String, Map<String, BriefingEvaluationResult>> live = new HashMap<>();
        for (Map.Entry<String, Map<String, BriefingEvaluationResult>> entry : all.entrySet()) {
            Map<String, BriefingEvaluationResult> filtered = new HashMap<>();
            for (Map.Entry<String, BriefingEvaluationResult> inner : entry.getValue().entrySet()) {
                if (!inner.getValue().retracted()) {
                    filtered.put(inner.getKey(), inner.getValue());
                }
            }
            live.put(entry.getKey(), filtered);
        }
        return live;
    }

    /**
     * {@link #resolveForEnrichment}, but returning {@link BriefingEvaluationResult#retracted} —
     * rather than {@code null} — when nothing survived BECAUSE a stability skip retracted it.
     *
     * <p><b>Why the distinction matters here and not on the view path.</b>
     * {@code BriefingRegionEvaluationRollup.enrichSlot} treats a {@code null} map entry as "nothing
     * new to say" and leaves the slot's own fields — including any {@code claudeRating} embedded
     * in it from the LAST briefing build — untouched. A genuinely uncovered slot (never enriched,
     * outside this resolver's window) and a slot whose one-time rating has since been retracted
     * both currently resolve to {@code null} here, and the rollup cannot act on one without acting
     * on the other unless the two are told apart at the source. {@link #mergeToView} has no
     * equivalent trap — a fresh {@code LocationEvaluationView} is built on every call regardless,
     * so {@code Source.NONE} already means "nothing" correctly there and needs no third state.
     *
     * <p>⚠️ <b>{@code forced} is no longer decided here — it rides the winning result itself.</b>
     * A Codex review of #943 (P1-B) had this method compare the WINNING source's own evaluation
     * instant against a {@code FORCE_EVALUATED} disposition's {@code created_at}, on the theory
     * that a rating no earlier than the disposition must have come from it. A later review found
     * that inference provably wrong: {@code ScheduledBatchEvaluationService.persistCycleDispositions}
     * anchors EVERY disposition in a cycle to the cycle's FIRST submitted bucket's job run — not the
     * specific bucket that actually force-evaluated the slot, which is typically a different job run
     * — and dispositions are written at submission, before any Claude result lands. So an entirely
     * unrelated, ordinary rating (a hand-started synchronous admin run was the reported case) that
     * merely landed after the disposition's timestamp satisfied the same comparison and was wrongly
     * exempted. {@link BriefingEvaluationResult#forced} is now provenance recorded ONCE, by {@code
     * ForecastResultHandler#buildResult}, from the task that actually produced the rating (decoded
     * from the Anthropic batch custom id, or read directly off the sync-path task) — never re-derived
     * from timestamps here. A cached result therefore already carries the right answer when it wins,
     * and a forecast-row-derived result is always {@code forced = false} ({@code
     * ForecastEvaluationEntity} carries no such marker, and {@link #toEnrichmentResult} never sets
     * one) — unknown-is-safe, the same direction the timestamp inference tried and failed to keep.
     *
     * @param locationName          the location this result is about
     * @param cachedResult          the cached entry for it, or null when the cache does not cover it
     * @param cachedEvaluatedAt     when the cache entry was written, or null when unknown
     * @param forecastRow           that location's latest forecast row for the slot, or null
     * @param latestStabilitySkipAt the slot's most recent stability skip instant, or null
     * @return the winning result, {@link BriefingEvaluationResult#retracted} when
     *         {@link #isSlotRetracted} says so, or {@code null} when there was genuinely nothing to
     *         resolve and no skip is recorded
     */
    private static BriefingEvaluationResult resolveForEnrichmentRetractionAware(
            String locationName, BriefingEvaluationResult cachedResult, Instant cachedEvaluatedAt,
            ForecastEvaluationEntity forecastRow, Instant latestStabilitySkipAt) {
        if (isSlotRetracted(cachedResult, cachedEvaluatedAt, forecastRow, latestStabilitySkipAt)) {
            // No winning source survives a retraction — the marker's rating() is always null, so
            // it can never be forced regardless (BriefingEvaluationResult.retracted already
            // constructs it with forced = false).
            return BriefingEvaluationResult.retracted(locationName);
        }
        // Not retracted: either there is no skip at all, or at least one source is live. Either
        // way the two sources are nulled independently by their OWN staleness against the skip
        // (never by isSlotRetracted's all-or-nothing verdict) before the ordinary precedence rule
        // decides which live source speaks — this is unchanged from before the fix, because the
        // bug was in detecting retraction, not in choosing between two live sources.
        BriefingEvaluationResult retainedCache =
                retractStaleEvidence(cachedResult, cachedEvaluatedAt, latestStabilitySkipAt);
        ForecastEvaluationEntity retainedRow =
                retractStaleForecastRow(forecastRow, latestStabilitySkipAt);
        return resolveForEnrichment(locationName, retainedCache, cachedEvaluatedAt, retainedRow);
    }

    /**
     * Chooses the result that speaks for one location during briefing enrichment, under the same
     * freshness rule {@link #mergeToView} applies on the view path.
     *
     * <p>Falls back to the cached entry when a newer forecast row yields nothing usable — neither
     * a rating nor a triage reason. Losing the merge is not the same as having something to say,
     * and an unusable row must not blank a location the cache can still describe.
     *
     * @param locationName      the location this result is about
     * @param cachedResult      the cached entry for it, or null when the cache does not cover it
     * @param cachedEvaluatedAt when the cache entry was written, or null when unknown
     * @param forecastRow       that location's latest forecast row for the slot, or null
     * @return the winning result, or null when neither source has anything to say
     */
    private static BriefingEvaluationResult resolveForEnrichment(String locationName,
            BriefingEvaluationResult cachedResult, Instant cachedEvaluatedAt,
            ForecastEvaluationEntity forecastRow) {
        if (cachedWins(cachedResult, cachedEvaluatedAt, forecastRow)) {
            return cachedResult;
        }
        // No `: cachedResult` tail any more, and that is a simplification rather than a change:
        // `cachedWins` is false only when the cache is absent or the row says something, and
        // `toEnrichmentResult` is non-null exactly when the row says something. The old expression
        // could only ever fall through to a null `cachedResult`.
        return toEnrichmentResult(locationName, forecastRow);
    }

    /**
     * The single precedence rule both merge paths obey: may the cached entry speak for this slot?
     *
     * <p>Two clauses, and the second is the one this method exists for.
     *
     * <ol>
     *   <li>The cache is at least as fresh as the forecast row — {@link #cachedIsAtLeastAsFresh},
     *       the gate whose own javadoc records what it is for.</li>
     *   <li><b>Or that row has nothing to say.</b> Losing a freshness comparison is not the same
     *       as being contradicted. A newer row carrying neither a rating nor a triage reason — a
     *       bare base-forecast row, and roughly three quarters of {@code forecast_evaluation} has
     *       a null rating — reports no opinion about this slot, so there is nothing for the cache
     *       to be wrong about.</li>
     * </ol>
     *
     * <p>⚠️ <b>This does not weaken the freshness gate, and that is the objection to check first.</b>
     * The gate exists because a stale 4★ was outliving a current row triaged {@code HIGH_CLOUD} on
     * 87–99% low cloud — measured over four days in production, one rating 47.9 hours out of date.
     * In every case of that shape the newer row <em>is</em> triaged, so clause 2 is false and the
     * cache still loses. Clause 2 fires only where the newer row is empty, which carries no
     * contradicting information at all.
     *
     * <p>⚠️ <b>Both paths must call this rather than re-derive precedence.</b> They already shared
     * the gate and the class comment above claimed they were unified on the whole rule — they were
     * not: {@code resolveForEnrichment} fell back to the cached entry when the winning row was
     * empty and {@code mergeToView} returned {@code Source.NONE}, whose caller drops the row. Same
     * tables, same gate, opposite answer: the briefing kept the rating and {@code /scores} lost the
     * location entirely. Found while investigating the heat field's empty windows
     * ({@code docs/engineering/heat-field-scores-join-gap.md}); it was not the cause of that
     * (production had zero slots where the gate even fired) but it is a live trap the moment one
     * does.
     *
     * @param cachedResult      the cached entry, or null when the cache does not cover this slot
     * @param cachedEvaluatedAt when the cache entry was written, or null when unknown
     * @param forecastRow       the latest forecast row for the slot, or null
     * @return true when the cached entry should speak for this slot
     */
    private static boolean cachedWins(BriefingEvaluationResult cachedResult,
            Instant cachedEvaluatedAt, ForecastEvaluationEntity forecastRow) {
        if (cachedResult == null) {
            return false;
        }
        return cachedIsAtLeastAsFresh(cacheWriteTime(cachedResult, cachedEvaluatedAt), forecastRow)
                || !hasSomethingToSay(forecastRow);
    }

    /**
     * When the winning cached entry was written: this location's own stamp where it exists, and
     * the region-level one only where it does not.
     *
     * <p>⚠️ <b>The region stamp cannot answer this question, and reading it here was the triage
     * ratchet.</b> {@code CachedEvaluation.evaluatedAt} is per cache key and is reset by <em>any</em>
     * write to the region, while the batch write paths <em>merge</em> — a location the batch did not
     * carry keeps its old result and inherits the new region stamp. So a location's rating could
     * only ever be overwritten by a fresh evaluation, a fresh evaluation only happened when triage
     * passed, and the region stamp made the retained rating look newer than the very stand-down that
     * had excluded it. Deteriorating weather therefore locked an optimistic rating in place: the
     * worse the sky got, the more firmly the stale star held. Confirmed in production on
     * 2026-08-28, where a slot scored 4★ at 01:22 on an overnight run predicting a 57% solar horizon
     * was still being served that evening, after the 14:04 cycle read 84% and stood it down —
     * because the 14:09 merge that retained it moved the region stamp past the 14:04 row.
     *
     * <p>The per-location stamp is the field's documented purpose (see
     * {@link BriefingEvaluationResult#evaluatedAt()}), and it was added for exactly this class of
     * error one surface over: {@code evaluation_delta_log.age_hours} was logging 24h rating
     * movements as ~0h old off the region stamp. The gate pre-dates the field and was never moved
     * onto it.
     *
     * <p>Null falls back to the region stamp rather than to a policy of its own: results cached
     * before the field existed genuinely carry no per-location write time, and the region stamp is
     * the same answer those entries got before. {@link #cachedIsAtLeastAsFresh} then treats a null
     * pair as unknown, which keeps the cache — unchanged behaviour for legacy rows.
     *
     * @param cachedResult      the cached entry, never null
     * @param regionEvaluatedAt the region-level cache stamp, or null when unknown
     * @return the instant to gate this entry on, or null when neither is known
     */
    private static Instant cacheWriteTime(BriefingEvaluationResult cachedResult,
            Instant regionEvaluatedAt) {
        return cachedResult.evaluatedAt() != null ? cachedResult.evaluatedAt() : regionEvaluatedAt;
    }

    /**
     * Whether a forecast row carries an opinion about its slot — a rating, or a triage reason.
     *
     * <p>The condition under which {@link #toEnrichmentResult} returns non-null and under which
     * {@link #mergeToView}'s branches 2 and 3 fire, named once so the three cannot drift.
     *
     * <p>Public so {@code ForecastController} can gate its own stability-skip retraction on the
     * same predicate: a row with neither a rating nor a triage reason was never itself an opinion
     * a reader could see as "the rating", so a stability skip predating it has nothing to retract
     * — exactly the reasoning that already lets {@link #cachedWins}'s clause 2 leave such a row
     * alone. Dropping such a row anyway would not restore any "never-rated" behaviour, because one
     * cannot occur for a SUNRISE/SUNSET slot on the path {@code ForecastTaskCollector} writes: the
     * only rows the batch collector persists without a rating are triage rows, which always carry
     * a reason.
     *
     * @param row the row, or null
     * @return true when the row says something a reader could act on
     */
    public static boolean hasSomethingToSay(ForecastEvaluationEntity row) {
        return row != null
                && (row.getRating() != null
                    || (row.getTriage() != null && row.getTriage().getReason() != null));
    }

    /**
     * Converts a forecast row into the enrichment shape: scored when it carries a rating, triaged
     * when it carries only a reason, null when it says neither.
     *
     * <p>The row's own {@code headline} rides along with its rating and summary. It is not
     * decoration: {@code BriefingService.enrichSlot} <em>assigns</em> whatever it is given, so
     * passing null here would actively blank a card header the slot already had — and the drill-down
     * renders that header with no fallback. Every scored row carries one ({@code ForecastService}
     * persists it on the sole write path), so dropping it would discard prose that exists rather
     * than represent an absence. Whichever store wins the gate supplies all three fields together.
     *
     * <p>The row's {@code sky_rating} (V164) rides along too, so a row-served slot carries the
     * sky component exactly as a cache-served one does and the tide-fit block can say
     * "&middot; sky N&#9733;" where it applies. It is written together with {@code rating}
     * from the same result ({@code ForecastResultHandler.scoreEvaluationRow}), so it is never from
     * another run; a rated row with no {@code sky_rating} (pre-V164, the synchronous engine)
     * carries null, as before. {@code evaluatedAt} stays null, and the triage branch carries no
     * sky rating.
     *
     * @param locationName the location this row is about
     * @param row          the row, or null
     * @return the result, or null when the row says nothing usable
     */
    private static BriefingEvaluationResult toEnrichmentResult(String locationName,
            ForecastEvaluationEntity row) {
        if (!hasSomethingToSay(row)) {
            return null;
        }
        if (row.getRating() != null) {
            return new BriefingEvaluationResult(locationName, row.getRating(),
                    row.getFierySkyPotential(), row.getGoldenHourPotential(), row.getSummary(),
                    null, null, row.getHeadline(), null, row.getSkyRating());
        }
        return new BriefingEvaluationResult(locationName, null, null, null, null,
                row.getTriage().getReason(), row.getTriage().getMessage());
    }

    /**
     * Builds a view for a single location, applying the merge precedence rule.
     */
    private LocationEvaluationView buildView(LocationEntity loc, LocalDate date,
            TargetType targetType, BriefingEvaluationResult cachedResult,
            Map<String, Instant> stabilitySkips) {
        // Check forecast_evaluation as fallback
        ForecastEvaluationEntity forecastRow = forecastEvaluationRepository
                .findTopByLocationIdAndTargetDateAndTargetTypeOrderByForecastRunAtDesc(
                        loc.getId(), date, targetType, PageRequest.of(0, 1))
                .stream().findFirst()
                .orElse(null);

        Long regionId = loc.getRegion() != null ? loc.getRegion().getId() : null;
        String regionName = loc.getRegion() != null ? loc.getRegion().getName() : null;
        Instant cachedEvaluatedAt = (regionName != null && cachedResult != null)
                ? briefingEvaluationService.getCachedEvaluatedAt(regionName, date, targetType)
                        .orElse(null)
                : null;
        Instant latestStabilitySkipAt =
                stabilitySkips.get(stabilitySkipKey(loc.getName(), date, targetType));
        SlotId slot = new SlotId(loc.getId(), loc.getName(), regionId, regionName, date, targetType);
        return withLight(mergeToView(slot, cachedResult, cachedEvaluatedAt, forecastRow,
                latestStabilitySkipAt), loc);
    }

    /**
     * Attaches this location's golden/blue hour boundaries for the view's own date and event.
     *
     * <p>Pure astronomy from the location's lat/lon — never persisted, no migration, and
     * deliberately <em>not</em> put on {@code BriefingSlot}, which serialises into
     * {@code daily_briefing_cache} where a rollback would then throw on every cached row.
     *
     * <p>{@link SolarService#goldenBlueWindow} is the single calculator, the same one
     * {@code ForecastDtoMapper} uses for the map popup. ⚠️ <b>That makes the astronomy shared; it
     * does NOT make the two surfaces incapable of disagreeing, and an earlier draft of this
     * javadoc claimed it did.</b> The mapper reads the coordinates <em>snapshotted onto the
     * forecast row</em> at run time ({@code ForecastEvaluationEntity.locationLat/Lon}); this reads
     * the <em>live</em> {@link LocationEntity}. Lat/lon is editable in the Admin UI, so between an
     * edit and the next run the map popup and the Plan sheet legitimately compute from two
     * different points. Neither is wrong — the map is describing the forecast it made — and the
     * fix is not to converge them here but to know which question each is answering.
     *
     * <p>{@code HOURLY} has no solar event to bound. Two failure modes degrade to no times rather
     * than to invented ones: a thrown exception, and the <b>midnight sentinel</b> — {@code
     * solar-utils} returns midnight-of-the-date, not null and not a throw, for an event that never
     * occurs, which around the solstice is every civil-twilight boundary above roughly 60.5°N and
     * therefore reachable from the northern end of this roster. A bracket check alone accepts it
     * (the sentinel sorts perfectly happily inside a day), so it is rejected per boundary by value.
     * The one-boundary case matters: a sentinel civil dawn drops the blue window and leaves the
     * golden one, which is a true partial answer rather than a suppressed whole one.
     *
     * <p>⚠️ <b>This deliberately does NOT carry {@code ForecastDtoMapper}'s lat/lon null guard, and
     * that is a difference in the inputs rather than in the rule.</b> That mapper reads a forecast
     * row's nullable {@code BigDecimal} copies of the coordinates, which genuinely can be absent;
     * {@link LocationEntity#getLat()} and {@code getLon()} are primitive {@code double} on
     * {@code NOT NULL} columns (V5), so "missing coordinates" is not a state this method can be
     * handed. There is therefore no such test to write, and adding a guard would either be dead or
     * would have to reject some real coordinate by value — which 0/0 is.
     *
     * <p>The remaining guard is {@code HOURLY} alone. Everything else that could go wrong here —
     * a null date, a null target type — reaches the calculator and comes back through the
     * {@code catch} as no times, which is the same answer a guard would have given for one fewer
     * unreachable branch.
     *
     * @param view the merged view
     * @param loc  the location the view is about
     * @return the view with light times attached, or unchanged when there are none to attach
     */
    private LocationEvaluationView withLight(LocationEvaluationView view, LocationEntity loc) {
        if (loc == null || view.targetType() == TargetType.HOURLY) {
            return view;
        }
        try {
            SolarService.SolarWindow window = solarService.goldenBlueWindow(
                    loc.getLat(), loc.getLon(), view.date(),
                    view.targetType() == TargetType.SUNRISE);
            LocalDateTime midnight = view.date().atStartOfDay();
            return view.withLightTimes(
                    realOrNull(window.goldenHourStart(), midnight),
                    realOrNull(window.goldenHourEnd(), midnight),
                    realOrNull(window.blueHourStart(), midnight),
                    realOrNull(window.blueHourEnd(), midnight));
        } catch (Exception e) {
            LOG.debug("Golden/blue hour calculation failed for {} on {} {}: {}",
                    loc.getName(), view.date(), view.targetType(), e.toString());
            return view;
        }
    }

    /**
     * Applies the merge precedence rule to produce a single view.
     *
     * <ol>
     *   <li>Cached evaluation, <b>if it is at least as fresh as the forecast row</b> →
     *       CACHED_EVALUATION (scored or triaged)</li>
     *   <li>Scored forecast_evaluation row → FORECAST_EVALUATION_SCORED</li>
     *   <li>Triaged forecast_evaluation row → FORECAST_EVALUATION_TRIAGE</li>
     *   <li>Nothing → NONE</li>
     * </ol>
     *
     * <p>Every branch returns a view with <b>no light times</b>: they are attached once, by
     * {@link #withLight}, because they answer a question this merge does not ask — the merge
     * decides what was said about a slot, the light times are true of it whatever was said.
     *
     * <p><b>The freshness gate is the whole point of this method.</b> Cached evaluations used to
     * win unconditionally, and because a triaged slot makes no Claude call and therefore writes no
     * cached rating, the only way a rating coexists with a triage is that the rating came from an
     * <em>earlier, more optimistic</em> run. Measured in production over four days for two
     * neighbouring locations: every 4★ cached rating was stale — one by 47.9 hours — against a
     * current row triaged {@code HIGH_CLOUD} on 87–99% low cloud at the solar horizon, while every
     * cached rating that was fresher than its forecast row scored ≤2. The stale rating was being
     * served to the Plan grid and the map as the live verdict.
     *
     * @param latestStabilitySkipAt the slot's most recent {@code SKIPPED_STABILITY} disposition
     *                              instant, or {@code null} when it has none — see
     *                              {@link #retractStaleEvidence}
     */
    private LocationEvaluationView mergeToView(SlotId slot,
            BriefingEvaluationResult cachedResult, Instant cachedEvaluatedAt,
            ForecastEvaluationEntity forecastRow, Instant latestStabilitySkipAt) {

        // Checked FIRST, against the RAW (not yet nulled) evidence: whether ANYTHING survives this
        // slot's skip is a question about the slot, not about which individual source a caller
        // happened to see — see isSlotRetracted's own javadoc for the "newer empty row hides an
        // older rated one" gap this closes. A view built straight from a retracted slot is already
        // Source.NONE in every case this changes (branches 2 and 3 below both require the surviving
        // row to say something), so this early return changes no OUTPUT for a case the branches
        // already got right by construction — it removes the risk that they stop agreeing by
        // accident the next time either is touched.
        if (isSlotRetracted(cachedResult, cachedEvaluatedAt, forecastRow, latestStabilitySkipAt)) {
            return emptyView(slot);
        }

        // A nightly stability skip decided after this evidence was written outdates it, applied to
        // both sources independently before any precedence rule below sees them — see the class
        // javadoc's note on why this runs before, not inside, `cachedWins`.
        cachedResult = retractStaleEvidence(cachedResult, cachedEvaluatedAt, latestStabilitySkipAt);
        forecastRow = retractStaleForecastRow(forecastRow, latestStabilitySkipAt);

        // 1. Cached evaluation, under the SHARED precedence rule — see `cachedWins`.
        if (cachedWins(cachedResult, cachedEvaluatedAt, forecastRow)) {
            DisplayVerdict displayVerdict = DisplayVerdict.resolve(
                    cachedResult.rating(),
                    cachedResult.triageReason() != null ? Verdict.STANDDOWN : null);
            return new LocationEvaluationView(
                    slot.locationId(), slot.locationName(), slot.regionId(), slot.regionName(),
                    slot.date(), slot.targetType(),
                    Source.CACHED_EVALUATION,
                    cachedResult.rating(), cachedResult.summary(),
                    cachedResult.fierySkyPotential(), cachedResult.goldenHourPotential(),
                    cachedResult.triageReason(), cachedResult.triageMessage(),
                    // The instant the gate above actually compared, not the region's last-touched
                    // stamp. It is served as `forecastRunAt` on the map DTO, so on a region whose
                    // slots span several batches the region stamp claimed a location was scored at
                    // whatever time some other location's batch happened to land.
                    null, cacheWriteTime(cachedResult, cachedEvaluatedAt),
                    displayVerdict,
                    null, null, null, null);
        }

        // 2. Scored forecast_evaluation row
        if (forecastRow != null && forecastRow.getRating() != null) {
            DisplayVerdict displayVerdict = DisplayVerdict.resolve(forecastRow.getRating(), null);
            return new LocationEvaluationView(
                    slot.locationId(), slot.locationName(), slot.regionId(), slot.regionName(),
                    slot.date(), slot.targetType(),
                    Source.FORECAST_EVALUATION_SCORED,
                    forecastRow.getRating(), forecastRow.getSummary(),
                    forecastRow.getFierySkyPotential(), forecastRow.getGoldenHourPotential(),
                    null, null,
                    forecastRow.getEvaluationModel() != null
                            ? forecastRow.getEvaluationModel().name() : null,
                    forecastRunInstant(forecastRow),
                    displayVerdict,
                    null, null, null, null);
        }

        // 3. Triaged forecast_evaluation row
        if (forecastRow != null && forecastRow.getTriage() != null
                && forecastRow.getTriage().getReason() != null) {
            DisplayVerdict displayVerdict = DisplayVerdict.resolve(null, Verdict.STANDDOWN);
            return new LocationEvaluationView(
                    slot.locationId(), slot.locationName(), slot.regionId(), slot.regionName(),
                    slot.date(), slot.targetType(),
                    Source.FORECAST_EVALUATION_TRIAGE,
                    null, null, null, null,
                    forecastRow.getTriage().getReason(), forecastRow.getTriage().getMessage(),
                    null,
                    forecastRunInstant(forecastRow),
                    displayVerdict,
                    null, null, null, null);
        }

        // 4. Nothing
        return emptyView(slot);
    }

    /**
     * A boundary time, or null when it is {@code solar-utils}' never-occurs sentinel.
     *
     * <p>The library returns midnight-of-the-date for an event that does not happen — never null
     * and never a throw. {@code SolarCalculator.hourAngle} takes {@code acos} of an out-of-domain
     * cosine and gets NaN, and {@code Math.round(NaN)} is 0, so the result is
     * {@code date.atStartOfDay()}, which reads as a perfectly ordinary time to every downstream
     * check.
     *
     * <p>This is the SAME test {@link TodaysLightService}'s {@code boundary} already applies, and
     * it is stated there with the measurement: at 60.8°N (Unst, a real UK postcode) against
     * solar-utils 2.1.0, the sentinel lands on the civil pair at midsummer and on the golden pair
     * at midwinter. The two surfaces differ only in the POLICY that follows the detection, and
     * rightly: that one must draw a complete rule, so it substitutes an approximation; this one is
     * one line among several on a card, so it goes quiet. Same detection, different answers to
     * "what now".
     *
     * @param time     a boundary from {@link SolarService.SolarWindow}
     * @param midnight start of the day the boundary was asked for
     * @return the time, or null if it is the sentinel
     */
    private static LocalDateTime realOrNull(LocalDateTime time, LocalDateTime midnight) {
        return time == null || time.equals(midnight) ? null : time;
    }

    /**
     * Whether the cached evaluation may still speak for this slot.
     *
     * <p>Returns true when there is nothing to compare against, and when the cached write is not
     * older than the forecast run. Ties go to the cache: a same-instant pair is the batch writing
     * both halves of one run, where the cache carries strictly more (rating, prose, sub-scores).
     *
     * <p>Unknown freshness also returns true, which preserves the previous behaviour rather than
     * inventing a new one. Both {@code cached_evaluation} timestamps are {@code nullable = false}
     * and the in-memory writers all stamp {@code Instant.now()}, so a null here is a
     * cannot-happen rather than a case worth a policy.
     *
     * <p>The instant is resolved by {@link #cacheWriteTime}, which prefers the entry's own
     * per-location stamp — the region-level one belongs to the region, not to this slot.
     *
     * @param cachedEvaluatedAt when the cached entry was last written, or null if unknown
     * @param forecastRow       the latest forecast_evaluation row for the slot, or null
     * @return true if the cached entry should win the merge
     */
    private static boolean cachedIsAtLeastAsFresh(Instant cachedEvaluatedAt,
            ForecastEvaluationEntity forecastRow) {
        Instant runAt = forecastRunInstant(forecastRow);
        if (runAt == null || cachedEvaluatedAt == null) {
            return true;
        }
        return !cachedEvaluatedAt.isBefore(runAt);
    }

    /**
     * The forecast run instant, or null when there is no row or no stamp.
     *
     * <p>{@code forecast_run_at} is a naive {@code LocalDateTime} — the ONE and ONLY write site,
     * {@code ForecastService.buildEntity}, has stamped it {@code LocalDateTime.now(ZoneOffset.UTC)}
     * since the column's introduction (commit b3284f52, 2026-02-24; confirmed by {@code git blame}
     * — the line has never changed) and the batch result handler never bumps it when scoring a
     * PENDING row in place ("submit-time, not score-time" — see {@code ForecastResultHandler}'s own
     * javadoc). It must therefore be zoned as {@link ZoneOffset#UTC}, not {@code Europe/London},
     * before it can be compared with an {@link Instant}.
     *
     * <p>⚠️ <b>This zoned as London until a Codex review of #940 caught it.</b> The wrong zone made
     * every forecast row read one hour OLDER than it actually was during BST, which both skewed the
     * pre-existing {@link #cachedIsAtLeastAsFresh} freshness gate (a cached rating written up to an
     * hour before a later triage row could wrongly outrank it) and, once the stability-skip
     * retraction rule started comparing this instant against a true {@code Instant} from {@code
     * forecast_run_disposition}, could wrongly retract a row written shortly AFTER a skip because it
     * read as shortly before it instead.
     *
     * <p>Public so {@code ForecastController} can apply {@link #isRetractedByStabilitySkip} to the
     * raw rows it reads directly from {@code forecast_evaluation} for {@code GET /api/forecast} —
     * the one serve path that bypasses {@link #mergeToView} for a slot a persisted row already
     * covers — using the exact same zoning this class applies everywhere else.
     *
     * @param forecastRow the row, or null
     * @return the instant the forecast ran, or null
     */
    public static Instant forecastRunInstant(ForecastEvaluationEntity forecastRow) {
        if (forecastRow == null || forecastRow.getForecastRunAt() == null) {
            return null;
        }
        return forecastRow.getForecastRunAt().toInstant(ZoneOffset.UTC);
    }

    private LocationEvaluationView emptyView(SlotId slot) {
        return new LocationEvaluationView(
                slot.locationId(), slot.locationName(), slot.regionId(), slot.regionName(),
                slot.date(), slot.targetType(),
                Source.NONE, null, null, null, null, null, null, null, null,
                DisplayVerdict.AWAITING,
                null, null, null, null);
    }

    /**
     * The identity of the slot a view describes: which location, in which region, for which date
     * and event. The two ids and names are null for a location the roster does not hold.
     *
     * @param locationId   the location primary key
     * @param locationName the location name, or null
     * @param regionId     the region primary key, or null
     * @param regionName   the region name, or null
     * @param date         the forecast date
     * @param targetType   the event
     */
    private record SlotId(Long locationId, String locationName, Long regionId, String regionName,
            LocalDate date, TargetType targetType) {
    }

    /**
     * A cached evaluation entry for one "regionName|date|targetType" key: the per-location results
     * plus the instant the evaluation was produced (nullable when unknown).
     *
     * @param results     locationName → evaluation result
     * @param evaluatedAt when the cache entry was produced, or {@code null} if unknown
     */
    private record CachedEntry(Map<String, BriefingEvaluationResult> results, Instant evaluatedAt) {
    }

    /**
     * Loads all cached evaluation entries for the date range from the in-memory cache first,
     * falling back to the database. Returns a map keyed by "regionName|date|targetType"
     * to a {@link CachedEntry} carrying both the per-location results and the evaluation instant.
     */
    private Map<String, CachedEntry> loadCachedEvaluations(LocalDate start, LocalDate end,
            List<LocationEntity> locations) {
        Map<String, CachedEntry> result = new HashMap<>();

        // Try in-memory cache first (it's the primary read source)
        Set<String> regionNames = locations.stream()
                .filter(l -> l.getRegion() != null)
                .map(l -> l.getRegion().getName())
                .collect(java.util.stream.Collectors.toSet());

        for (String regionName : regionNames) {
            for (LocalDate date = start; !date.isAfter(end); date = date.plusDays(1)) {
                for (TargetType type : TargetType.values()) {
                    if (type == TargetType.HOURLY) {
                        continue;
                    }
                    Map<String, BriefingEvaluationResult> cached =
                            briefingEvaluationService.getCachedScores(regionName, date, type);
                    if (!cached.isEmpty()) {
                        Instant evaluatedAt = briefingEvaluationService
                                .getCachedEvaluatedAt(regionName, date, type).orElse(null);
                        result.put(regionName + "|" + date + "|" + type,
                                new CachedEntry(cached, evaluatedAt));
                    }
                }
            }
        }

        // Also check DB for anything not in the in-memory cache
        List<CachedEvaluationEntity> dbEntries =
                cachedEvaluationRepository.findByEvaluationDateGreaterThanEqual(start);
        for (CachedEvaluationEntity entity : dbEntries) {
            if (entity.getEvaluationDate().isAfter(end)) {
                continue;
            }
            String key = entity.getCacheKey();
            if (result.containsKey(key)) {
                continue; // in-memory cache takes precedence
            }
            try {
                List<BriefingEvaluationResult> results = objectMapper.readValue(
                        entity.getResultsJson(), RESULT_LIST_TYPE);
                Map<String, BriefingEvaluationResult> map = new HashMap<>();
                results.forEach(r -> map.put(r.locationName(), r));
                // getUpdatedAt(), NOT getEvaluatedAt(): the entity documents the former as
                // "when this row was last updated" and the latter as "when the evaluation was
                // first created", and persistToDb only ever sets evaluated_at inside its
                // orElseGet for a NEW row. A slot re-evaluated for three days running still
                // carries its day-one evaluated_at, so hydrating from it made every
                // DB-sourced entry look older than it is — and the freshness rule below is
                // only sound on the last-write stamp.
                result.put(key, new CachedEntry(map, entity.getUpdatedAt()));
            } catch (Exception e) {
                LOG.warn("Failed to parse cached evaluation {}: {}",
                        key, e.getMessage());
            }
        }

        return result;
    }
}
