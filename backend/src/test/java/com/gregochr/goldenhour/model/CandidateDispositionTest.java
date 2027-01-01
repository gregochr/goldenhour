package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.entity.DispositionCategory;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.TargetType;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Unit tests for {@link CandidateDisposition}'s triage-input handling.
 */
class CandidateDispositionTest {

    private static final LocalDate DATE = LocalDate.of(2026, 12, 18);
    private static final LocalDateTime EVENT = LocalDateTime.of(2026, 12, 18, 15, 45);

    private static CandidateDisposition base() {
        return new CandidateDisposition(1L, "Hotbank Crags", DATE, TargetType.SUNSET, 1,
                DispositionCategory.SKIPPED_TRIAGED, "reason");
    }

    private static ForecastPreEvalResult preEval(AtmosphericData data) {
        return new ForecastPreEvalResult(true, "reason", null, data, null, DATE, TargetType.SUNSET, EVENT,
                200, 1, EvaluationModel.HAIKU, Set.of(), "k", null);
    }

    @Test
    @DisplayName("the seven-argument constructor leaves the three readings null")
    void sevenArgumentConstructorDefaultsToNull() {
        CandidateDisposition d = base();

        assertThat(d.solarLowCloud()).isNull();
        assertThat(d.farSolarLowCloud()).isNull();
        assertThat(d.lowCloud()).isNull();
    }

    @Test
    @DisplayName("withTriageInputs copies the cone, far-point and observer low cloud")
    void withTriageInputsCopiesTheReadings() {
        AtmosphericData data = TestAtmosphericData.builder().lowCloud(8)
                .directionalCloud(new DirectionalCloudData(71, 0, 0, 0, 0, 0, 66)).build();

        CandidateDisposition d = base().withTriageInputs(preEval(data));

        assertThat(d.solarLowCloud()).isEqualTo(71);
        assertThat(d.farSolarLowCloud()).isEqualTo(66);
        assertThat(d.lowCloud()).isEqualTo(8);
        assertThat(d.detail()).isEqualTo("reason");
    }

    @Test
    @DisplayName("withTriageInputs leaves the cone and far point null without directional cloud")
    void withTriageInputsWithoutDirectionalCloud() {
        CandidateDisposition d = base().withTriageInputs(preEval(TestAtmosphericData.builder().lowCloud(8).build()));

        assertThat(d.solarLowCloud()).isNull();
        assertThat(d.farSolarLowCloud()).isNull();
        assertThat(d.lowCloud()).isEqualTo(8);
    }

    @Test
    @DisplayName("withTriageInputs is a no-op for a null result or null atmospheric data")
    void withTriageInputsWithNothingToRead() {
        CandidateDisposition d = base();

        assertThat(d.withTriageInputs(null)).isSameAs(d);
        assertThat(d.withTriageInputs(preEval(null))).isSameAs(d);
    }

    @Test
    @DisplayName("withTriageInputs carries what the low-cloud blend said, and null when it was not recorded")
    void withTriageInputsCarriesTheBlendRecord() {
        LowCloudBlendRecord record = new LowCloudBlendRecord(85, 40, 30, true);
        AtmosphericData data = TestAtmosphericData.builder().build();

        assertThat(base().withTriageInputs(preEval(data.withLowCloudBlend(record))).blend()).isEqualTo(record);
        assertThat(base().withTriageInputs(preEval(data)).blend()).isNull();
        assertThat(base().withTriageInputs(preEval(data.withLowCloudBlend(record.markedUsed()))).blendUsed())
                .isTrue();
        assertThat(base().withTriageInputs(preEval(data)).blendUsed()).isNull();
    }
}
