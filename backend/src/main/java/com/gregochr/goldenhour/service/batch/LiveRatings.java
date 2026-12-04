package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingEvaluationResult;
import com.gregochr.goldenhour.service.EvaluationViewService;
import com.gregochr.goldenhour.service.evaluation.CacheKeyFactory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.LocalDate;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The resolved live view of stored ratings, loaded lazily and at most once per collection pass.
 *
 * <p>Read from {@link EvaluationViewService#getLiveScoresForEnrichmentBulk} rather than the raw
 * evaluation cache: persisted cache entries never carry {@code retracted}, and a later
 * SKIPPED_STABILITY / SKIPPED_TRIAGED row or a newer forecast row only takes effect in that view. A
 * rating counts as live when its entry exists, has a non-null {@code rating} and is not retracted;
 * a triage-only entry does not. The view spans the candidates' dates in one call, so it is never
 * read per slot. A failure to load it reads as "no rating", which rates the slot.
 */
final class LiveRatings {

    private static final Logger LOG = LoggerFactory.getLogger(ForecastTaskCollector.class);


    private final EvaluationViewService evaluationViewService;
    private final List<ForecastCandidate> candidates;
    private Map<String, Map<String, BriefingEvaluationResult>> view;

    /**
     * Creates the view holder; nothing is read until the first {@link #hasLiveRating} call.
     *
     * @param evaluationViewService the resolved live view of stored ratings
     * @param candidates            the pass's candidates, whose dates bound the one bulk read
     */
    LiveRatings(EvaluationViewService evaluationViewService, List<ForecastCandidate> candidates) {
        this.evaluationViewService = evaluationViewService;
        this.candidates = candidates;
    }

    /**
     * Whether the candidate's slot already holds a live (rated, not retracted) rating.
     *
     * @param candidate the candidate
     * @return {@code true} when a live rating exists
     */
    boolean hasLiveRating(ForecastCandidate candidate) {
        if (candidate.location().getRegion() == null) {
            return false;
        }
        if (view == null) {
            view = load();
        }
        BriefingEvaluationResult stored = view
                .getOrDefault(CacheKeyFactory.build(candidate.location().getRegion().getName(),
                        candidate.date(), candidate.targetType()), Map.of())
                .get(candidate.location().getName());
        return stored != null && stored.rating() != null && !stored.retracted();
    }

    /**
     * Reads the live view once, spanning the candidates' dates; a failure reads as no ratings.
     *
     * @return the live scores keyed by cache key then location name
     */
    private Map<String, Map<String, BriefingEvaluationResult>> load() {
        LocalDate start = candidates.stream().map(ForecastCandidate::date)
                .min(Comparator.naturalOrder()).orElseThrow();
        LocalDate end = candidates.stream().map(ForecastCandidate::date)
                .max(Comparator.naturalOrder()).orElseThrow();
        try {
            return evaluationViewService.getLiveScoresForEnrichmentBulk(
                    start, end, Set.of(TargetType.SUNRISE, TargetType.SUNSET));
        } catch (RuntimeException e) {
            LOG.warn("Evening-refresh deferral: live ratings unavailable, rating every slot: {}",
                    e.getMessage());
            return Map.of();
        }
    }
}
