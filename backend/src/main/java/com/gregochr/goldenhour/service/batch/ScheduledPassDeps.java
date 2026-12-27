package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.model.SeasonalWindow;
import com.gregochr.goldenhour.service.EvaluationViewService;
import com.gregochr.goldenhour.service.ForecastService;
import com.gregochr.goldenhour.service.LocationService;

import java.time.Clock;

/**
 * The collaborators and configuration a {@link ScheduledBatchPass} shares with the
 * {@link ForecastTaskCollector} that builds it, passed by reference so the pass talks to the very
 * instances the collector was constructed with.
 *
 * @param triage                    the fetch-and-triage helpers shared with the region-filtered path
 * @param forecastService           persists the PENDING evaluation row of each sky task
 * @param gridCellStabilityService  grid-cell classification and snapshot publish
 * @param forceEvalHeadlineSelector the capped force-eval key selector
 * @param forceEvalCap              the cap on force-evaluated headline candidates per cycle
 * @param clock                     the UTC clock the UK civil-date horizon is derived through
 * @param bluebellSeason            the configured bluebell season window
 * @param locationService           reports whether a location is coastal
 * @param evaluationViewService     the resolved live view of stored ratings
 */
record ScheduledPassDeps(BatchTriageSupport triage, ForecastService forecastService,
        GridCellStabilityService gridCellStabilityService,
        ForceEvalHeadlineSelector forceEvalHeadlineSelector, int forceEvalCap, Clock clock,
        SeasonalWindow bluebellSeason, LocationService locationService,
        EvaluationViewService evaluationViewService) {
}
