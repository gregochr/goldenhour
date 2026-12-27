package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.entity.DispositionCategory;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.CandidateDisposition;
import com.gregochr.goldenhour.model.DirectionalCloudData;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Pins the builders of {@link ScheduledTaskFactory}.
 */
class ScheduledTaskFactoryTest {

    private static final LocalDate DATE = LocalDate.of(2026, 6, 1);
    private static final LocalDateTime EVENT = LocalDateTime.of(2026, 6, 1, 4, 45);

    private final LocationEntity location = location();
    private final ForecastCandidate candidate = new ForecastCandidate(location, DATE, TargetType.SUNRISE);
    private final ForecastPreEvalResult preEval = new ForecastPreEvalResult(false, null, null,
            TestAtmosphericData.builder().locationName("Wood").solarEventTime(EVENT)
                    .targetType(TargetType.SUNRISE).build(),
            location, DATE, TargetType.SUNRISE, EVENT, 60, 0, EvaluationModel.HAIKU, Set.of(), "k", null);

    private static LocationEntity location() {
        LocationEntity loc = new LocationEntity();
        loc.setId(7L);
        loc.setName("Wood");
        return loc;
    }

    @Test
    void bluebellTaskFor_buildsABluebellTaskWithNoRowAndCarriesTheForcedFlag() {
        EvaluationTask.Forecast task = ScheduledTaskFactory.bluebellTaskFor(
                candidate, EligibilityDecision.include(EvaluationModel.SONNET), preEval, true);

        assertThat(task.promptKind()).isEqualTo(EvaluationTask.Forecast.PromptKind.BLUEBELL);
        assertThat(task.model()).isEqualTo(EvaluationModel.SONNET);
        assertThat(task.evalRowId()).isNull();
        assertThat(task.forced()).isTrue();
        assertThat(task.data()).isSameAs(preEval.atmosphericData());
        assertThat(task.location()).isSameAs(location);
    }

    @Test
    void woodlandTaskFor_buildsAWoodlandTaskWithNoRow() {
        EvaluationTask.Forecast task = ScheduledTaskFactory.woodlandTaskFor(
                candidate, EligibilityDecision.include(EvaluationModel.HAIKU), preEval, false);

        assertThat(task.promptKind()).isEqualTo(EvaluationTask.Forecast.PromptKind.WOODLAND);
        assertThat(task.model()).isEqualTo(EvaluationModel.HAIKU);
        assertThat(task.evalRowId()).isNull();
        assertThat(task.forced()).isFalse();
    }

    @Test
    void includeDisposition_plainIsEvaluatedWithNoReason() {
        CandidateDisposition d = ScheduledTaskFactory.includeDisposition(candidate, 2, false, preEval);

        assertThat(d.category()).isEqualTo(DispositionCategory.EVALUATED);
        assertThat(d.detail()).isNull();
        assertThat(d.daysAhead()).isEqualTo(2);
        assertThat(d.locationId()).isEqualTo(7L);
    }

    @Test
    void includeDisposition_forcedIsForceEvaluatedWithItsReason() {
        CandidateDisposition d = ScheduledTaskFactory.includeDisposition(candidate, 4, true, preEval);

        assertThat(d.category()).isEqualTo(DispositionCategory.FORCE_EVALUATED);
        assertThat(d.detail()).isEqualTo("Force-evaluated best-bet headline candidate");
    }

    @Test
    void includeDisposition_carriesTheTriageLowCloudReadings() {
        ForecastPreEvalResult withCloud = new ForecastPreEvalResult(false, null, null,
                TestAtmosphericData.builder().locationName("Wood").solarEventTime(EVENT)
                        .targetType(TargetType.SUNRISE).lowCloud(33)
                        .directionalCloud(new DirectionalCloudData(55, 0, 0, 0, 0, 0, 44)).build(),
                location, DATE, TargetType.SUNRISE, EVENT, 60, 0, EvaluationModel.HAIKU, Set.of(), "k", null);

        CandidateDisposition d = ScheduledTaskFactory.includeDisposition(candidate, 1, false, withCloud);

        assertThat(d.solarLowCloud()).isEqualTo(55);
        assertThat(d.farSolarLowCloud()).isEqualTo(44);
        assertThat(d.lowCloud()).isEqualTo(33);
    }

    @Test
    void includeDisposition_withoutDirectionalCloudLeavesTheSolarReadingsNull() {
        CandidateDisposition d = ScheduledTaskFactory.includeDisposition(candidate, 1, false, preEval);

        assertThat(d.solarLowCloud()).isNull();
        assertThat(d.farSolarLowCloud()).isNull();
        assertThat(d.lowCloud()).isEqualTo(10);
    }
}
