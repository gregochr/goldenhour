package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.model.SeasonalWindow;
import com.gregochr.goldenhour.service.EvaluationViewService;
import com.gregochr.goldenhour.service.ForecastService;
import com.gregochr.goldenhour.service.LocationService;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.MonthDay;
import java.time.ZoneOffset;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/**
 * Pins the small carriers the scheduled pass is built from: {@link PassContext}, {@link Admission} and
 * {@link ScheduledPassDeps} hold exactly what they are given.
 */
class PassRecordsTest {

    @Test
    void passContext_holdsTheModelsStrategyPolicyAndEphemeralFlag() {
        PassContext context = new PassContext(EvaluationModel.SONNET, EvaluationModel.HAIKU,
                NightlyCandidateCollectionStrategy.INSTANCE, NightlyEligibilityPolicy.INSTANCE, true);

        assertThat(context.nearTermModel()).isEqualTo(EvaluationModel.SONNET);
        assertThat(context.farTermModel()).isEqualTo(EvaluationModel.HAIKU);
        assertThat(context.candidateStrategy()).isSameAs(NightlyCandidateCollectionStrategy.INSTANCE);
        assertThat(context.eligibilityPolicy()).isSameAs(NightlyEligibilityPolicy.INSTANCE);
        assertThat(context.ephemeral()).isTrue();
    }

    @Test
    void admission_holdsTheDecisionAndTheForcedFlag() {
        EligibilityDecision decision = EligibilityDecision.include(EvaluationModel.HAIKU);

        Admission admission = new Admission(decision, true);

        assertThat(admission.decision()).isSameAs(decision);
        assertThat(admission.forced()).isTrue();
    }

    @Test
    void scheduledPassDeps_holdsTheCollectorsCollaboratorsByReference() {
        BatchTriageSupport triage = mock(BatchTriageSupport.class);
        ForecastService forecastService = mock(ForecastService.class);
        GridCellStabilityService grid = mock(GridCellStabilityService.class);
        ForceEvalHeadlineSelector selector = mock(ForceEvalHeadlineSelector.class);
        Clock clock = Clock.fixed(Instant.EPOCH, ZoneOffset.UTC);
        SeasonalWindow season = new SeasonalWindow(MonthDay.of(4, 10), MonthDay.of(5, 20), "BLUEBELL");
        LocationService locationService = mock(LocationService.class);
        EvaluationViewService view = mock(EvaluationViewService.class);

        ScheduledPassDeps deps = new ScheduledPassDeps(triage, forecastService, grid, selector, 6, clock,
                season, locationService, view);

        assertThat(deps.triage()).isSameAs(triage);
        assertThat(deps.forecastService()).isSameAs(forecastService);
        assertThat(deps.gridCellStabilityService()).isSameAs(grid);
        assertThat(deps.forceEvalHeadlineSelector()).isSameAs(selector);
        assertThat(deps.forceEvalCap()).isEqualTo(6);
        assertThat(deps.clock()).isSameAs(clock);
        assertThat(deps.bluebellSeason()).isSameAs(season);
        assertThat(deps.locationService()).isSameAs(locationService);
        assertThat(deps.evaluationViewService()).isSameAs(view);
    }
}
