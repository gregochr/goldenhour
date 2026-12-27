package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingEvaluationResult;
import com.gregochr.goldenhour.model.BriefingEventSummary;

import java.time.LocalDate;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * The resolvers a briefing build hands to the rollup: each answers from one bulk load over the build's whole date
 * range and event types, never a query per region, date and event.
 */
class BriefingBulkResolvers {

    private final EvaluationViewService evaluationViewService;

    /**
     * @param evaluationViewService the merged evaluation view the bulk loads read
     */
    BriefingBulkResolvers(EvaluationViewService evaluationViewService) {
        this.evaluationViewService = evaluationViewService;
    }

    /**
     * A {@link RegionScoreResolver} backed by one {@link EvaluationViewService
     * #getScoresForEnrichmentBulk} load over the given days' whole date range and target-type
     * set, rather than a query per region/date/event.
     *
     * <p>Mirrors {@link ServedBriefingAssembler#reEnrichVerdicts}'s own resolver exactly — same
     * bulk accessor, same {@code "regionName|date|targetType"} key shape, same empty-map default
     * for an uncovered slot — so the build path and the serve path read scores through the
     * identical query shape and can never diverge on how many round trips either costs. Returns a
     * resolver that answers empty for everything when {@code days} is empty or carries no events,
     * rather than skipping the bulk load's own null-checks inline at the one call site.
     *
     * @param days the assembled briefing days for this build
     * @return a resolver reading from one pre-loaded bulk index
     */
    RegionScoreResolver scores(List<BriefingDay> days) {
        if (days.isEmpty()) {
            return (regionName, date, targetType) -> Map.of();
        }
        LocalDate start = days.getFirst().date();
        LocalDate end = days.getLast().date();
        Set<TargetType> types = eventTypes(days);
        if (types.isEmpty()) {
            return (regionName, date, targetType) -> Map.of();
        }
        Map<String, Map<String, BriefingEvaluationResult>> index =
                evaluationViewService.getScoresForEnrichmentBulk(start, end, types);
        return (regionName, date, targetType) ->
                index.getOrDefault(regionName + "|" + date + "|" + targetType, Map.of());
    }

    /**
     * A {@link TriagedByBatchResolver} backed by one {@link EvaluationViewService
     * #getTriagedByBatchLocationNamesBulk} load over the given days' whole date range and
     * target-type set — the sibling of {@link #scores}, read INDEPENDENTLY rather than
     * derived from it, because the two answer different questions about the same region/date/event
     * (a Codex review of #943, P1-A, round 2 — see {@link TriagedByBatchResolver}'s own javadoc).
     *
     * <p>Mirrors {@link ServedBriefingAssembler#reEnrichVerdicts}'s own triaged resolver exactly —
     * same bulk accessor, same key shape, same empty-set default for an uncovered slot.
     *
     * @param days the assembled briefing days for this build
     * @return a resolver reading from one pre-loaded bulk index
     */
    TriagedByBatchResolver triaged(List<BriefingDay> days) {
        if (days.isEmpty()) {
            return (regionName, date, targetType) -> Set.of();
        }
        LocalDate start = days.getFirst().date();
        LocalDate end = days.getLast().date();
        Set<TargetType> types = eventTypes(days);
        if (types.isEmpty()) {
            return (regionName, date, targetType) -> Set.of();
        }
        Map<String, Set<String>> index =
                evaluationViewService.getTriagedByBatchLocationNamesBulk(start, end, types);
        return (regionName, date, targetType) ->
                index.getOrDefault(regionName + "|" + date + "|" + targetType, Set.of());
    }

    private static Set<TargetType> eventTypes(List<BriefingDay> days) {
        return days.stream()
                .flatMap(day -> day.eventSummaries().stream())
                .map(BriefingEventSummary::targetType)
                .collect(Collectors.toCollection(() -> EnumSet.noneOf(TargetType.class)));
    }
}
