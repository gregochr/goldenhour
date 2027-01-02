package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.AuroraForecastResultEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Exact-value tests for {@link AuroraNightRows}: one case per branch of each pure step.
 */
class AuroraNightRowsTest {

    private static final LocalDate NIGHT = LocalDate.of(2027, 2, 10);
    private static final Instant STAMP = Instant.parse("2027-02-10T22:00:00Z");

    private static LocationEntity place(String name) {
        return LocationEntity.builder().name(name).build();
    }

    private static AuroraNightRows.NightRowContext context(boolean simulated) {
        return new AuroraNightRows.NightRowContext(NIGHT, STAMP, AlertLevel.MODERATE, 5.33, simulated);
    }

    private static WeatherTriageService.TriageResult triage(List<LocationEntity> viable,
            List<LocationEntity> rejected, Map<LocationEntity, Integer> cloud,
            List<LocationEntity> unsampled) {
        return new WeatherTriageService.TriageResult(viable, rejected, cloud, unsampled);
    }

    @Test
    @DisplayName("future-night triage passes every candidate as viable at exactly 50% cloud")
    void futureNightTriage_marksEveryCandidateViableAtFiftyPercent() {
        LocationEntity a = place("A");
        LocationEntity b = place("B");

        WeatherTriageService.TriageResult result = AuroraNightRows.futureNightTriage(List.of(a, b));

        assertThat(result.viable()).containsExactly(a, b);
        assertThat(result.rejected()).isEmpty();
        assertThat(result.unsampled()).isEmpty();
        assertThat(result.cloudByLocation()).containsOnly(Map.entry(a, 50), Map.entry(b, 50));
    }

    @Test
    @DisplayName("future-night triage of no candidates is empty everywhere")
    void futureNightTriage_noCandidates_isEmpty() {
        WeatherTriageService.TriageResult result = AuroraNightRows.futureNightTriage(List.of());

        assertThat(result.viable()).isEmpty();
        assertThat(result.cloudByLocation()).isEmpty();
    }

    @Test
    @DisplayName("a rejected location with a recorded reading gets a 1-star template row quoting that cloud")
    void triageTemplateRows_recordedCloud_quotesIt() {
        LocationEntity rejected = place("Bamburgh");
        WeatherTriageService.TriageResult triage =
                triage(List.of(), List.of(rejected), Map.of(rejected, 87), List.of());

        List<AuroraForecastResultEntity> rows = AuroraNightRows.triageTemplateRows(triage, context(false));

        assertThat(rows).hasSize(1);
        AuroraForecastResultEntity row = rows.get(0);
        assertThat(row.getLocation()).isSameAs(rejected);
        assertThat(row.getForecastDate()).isEqualTo(NIGHT);
        assertThat(row.getRunTimestamp()).isEqualTo(STAMP);
        assertThat(row.getStars()).isEqualTo(1);
        assertThat(row.getSummary()).isEqualTo("Overcast — aurora obscured by cloud");
        assertThat(row.getFactors()).isNull();
        assertThat(row.isTriaged()).isTrue();
        assertThat(row.getTriageReason())
                .isEqualTo("Cloud cover 87% — no clear window in the aurora hours");
        assertThat(row.getSource()).isEqualTo("triage_template");
        assertThat(row.getAlertLevel()).isEqualTo("MODERATE");
        assertThat(row.getMaxKp()).isEqualTo(5.33);
        assertThat(row.isSimulated()).isFalse();
    }

    @Test
    @DisplayName("a rejected location with no recorded reading is quoted at 100% cloud")
    void triageTemplateRows_noRecordedCloud_defaultsToHundred() {
        LocationEntity rejected = place("Kielder");
        WeatherTriageService.TriageResult triage =
                triage(List.of(), List.of(rejected), Map.of(), List.of());

        List<AuroraForecastResultEntity> rows = AuroraNightRows.triageTemplateRows(triage, context(true));

        assertThat(rows).hasSize(1);
        assertThat(rows.get(0).getTriageReason())
                .isEqualTo("Cloud cover 100% — no clear window in the aurora hours");
        assertThat(rows.get(0).isSimulated()).isTrue();
    }

    @Test
    @DisplayName("template rows keep triage order; no rejected locations give an empty mutable list")
    void triageTemplateRows_ordersAndEmpty() {
        LocationEntity first = place("First");
        LocationEntity second = place("Second");
        WeatherTriageService.TriageResult two =
                triage(List.of(), List.of(first, second), Map.of(first, 90, second, 95), List.of());

        List<AuroraForecastResultEntity> rows = AuroraNightRows.triageTemplateRows(two, context(false));

        assertThat(rows).extracting(AuroraForecastResultEntity::getLocation).containsExactly(first, second);

        List<AuroraForecastResultEntity> none = AuroraNightRows.triageTemplateRows(
                triage(List.of(), List.of(), Map.of(), List.of()), context(false));
        assertThat(none).isEmpty();
        none.add(rows.get(0));
        assertThat(none).hasSize(1);
    }

    @Test
    @DisplayName("a Claude score becomes a scored, untriaged row carrying its own stars, summary and detail")
    void claudeRows_mapsEveryField() {
        LocationEntity place = place("Dunstanburgh");
        AuroraForecastScore score = new AuroraForecastScore(
                place, 4, AlertLevel.MODERATE, 20, "Good display likely", "Clear to the north");

        List<AuroraForecastResultEntity> rows = AuroraNightRows.claudeRows(List.of(score), context(true));

        assertThat(rows).hasSize(1);
        AuroraForecastResultEntity row = rows.get(0);
        assertThat(row.getLocation()).isSameAs(place);
        assertThat(row.getForecastDate()).isEqualTo(NIGHT);
        assertThat(row.getRunTimestamp()).isEqualTo(STAMP);
        assertThat(row.getStars()).isEqualTo(4);
        assertThat(row.getSummary()).isEqualTo("Good display likely");
        assertThat(row.getFactors()).isEqualTo("Clear to the north");
        assertThat(row.isTriaged()).isFalse();
        assertThat(row.getTriageReason()).isNull();
        assertThat(row.getSource()).isEqualTo("claude");
        assertThat(row.getAlertLevel()).isEqualTo("MODERATE");
        assertThat(row.getMaxKp()).isEqualTo(5.33);
        assertThat(row.isSimulated()).isTrue();
    }

    @Test
    @DisplayName("no Claude scores give no rows")
    void claudeRows_empty() {
        assertThat(AuroraNightRows.claudeRows(List.of(), context(false))).isEmpty();
    }

    @Test
    @DisplayName("nothing viable or rejected with unsampled places is none-assessed")
    void noneAssessed_onlyUnsampled_isTrue() {
        assertThat(AuroraNightRows.noneAssessed(
                triage(List.of(), List.of(), Map.of(), List.of(place("U"))))).isTrue();
    }

    @Test
    @DisplayName("a viable, a rejected or an empty-unsampled triage is not none-assessed")
    void noneAssessed_otherwise_isFalse() {
        LocationEntity p = place("P");
        assertThat(AuroraNightRows.noneAssessed(
                triage(List.of(p), List.of(), Map.of(), List.of(place("U"))))).isFalse();
        assertThat(AuroraNightRows.noneAssessed(
                triage(List.of(), List.of(p), Map.of(), List.of(place("U"))))).isFalse();
        assertThat(AuroraNightRows.noneAssessed(
                triage(List.of(), List.of(), Map.of(), List.of()))).isFalse();
    }

    @Test
    @DisplayName("night status is unassessed, all_triaged or scored")
    void nightStatus_threeBranches() {
        LocationEntity p = place("P");
        assertThat(AuroraNightRows.nightStatus(
                triage(List.of(), List.of(), Map.of(), List.of(p)))).isEqualTo("unassessed");
        assertThat(AuroraNightRows.nightStatus(
                triage(List.of(), List.of(p), Map.of(), List.of()))).isEqualTo("all_triaged");
        assertThat(AuroraNightRows.nightStatus(
                triage(List.of(p), List.of(), Map.of(), List.of()))).isEqualTo("scored");
    }

    @Test
    @DisplayName("an unassessed night's summary counts the unsampled places")
    void nightSummary_noneAssessed_countsUnsampled() {
        assertThat(AuroraNightRows.nightSummary(
                triage(List.of(), List.of(), Map.of(), List.of(place("A"), place("B"))), List.of()))
                .isEqualTo("Cloud forecast unavailable — 2 location(s) not assessed");
    }

    @Test
    @DisplayName("an assessed night's summary is the overcast count when Claude scored nothing")
    void nightSummary_assessedWithoutScores_usesOvercastCount() {
        LocationEntity p = place("P");
        assertThat(AuroraNightRows.nightSummary(
                triage(List.of(), List.of(p), Map.of(), List.of()), List.of()))
                .isEqualTo("1 location(s) overcast — no clear skies");
    }

    @Test
    @DisplayName("the summary names the best-scored location and says its rating in words")
    void buildNightSummary_namesBestLocation() {
        AuroraForecastScore low = new AuroraForecastScore(
                place("Low"), 2, AlertLevel.MODERATE, 50, "s", "d");
        AuroraForecastScore high = new AuroraForecastScore(
                place("High"), 4, AlertLevel.MODERATE, 10, "s", "d");

        assertThat(AuroraNightRows.buildNightSummary(List.of(low, high), 3)).isEqualTo("High, Worth it");
    }

    @Test
    @DisplayName("the summary with no scores reports the triaged count, zero included")
    void buildNightSummary_noScores_reportsTriagedCount() {
        assertThat(AuroraNightRows.buildNightSummary(List.of(), 0))
                .isEqualTo("0 location(s) overcast — no clear skies");
        assertThat(AuroraNightRows.buildNightSummary(List.of(), 7))
                .isEqualTo("7 location(s) overcast — no clear skies");
    }

    @Test
    @DisplayName("an aurora 5 in the summary is a Standout")
    void buildNightSummary_fiveIsStandout() {
        AuroraForecastScore top = new AuroraForecastScore(
                place("Top"), 5, AlertLevel.STRONG, 0, "s", "d");

        assertThat(AuroraNightRows.buildNightSummary(List.of(top), 0)).isEqualTo("Top, Worth it (Standout)");
    }
}
