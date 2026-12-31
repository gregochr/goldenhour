package com.gregochr.goldenhour.service.evaluation;

import com.gregochr.goldenhour.entity.ForecastScoreEntity;
import com.gregochr.goldenhour.entity.ForecastType;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.SunsetEvaluation;
import com.gregochr.goldenhour.repository.ForecastScoreRepository;
import com.gregochr.goldenhour.service.evaluation.visitor.ComponentScore;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link ForecastScoreWriter} — the Pass 2 dual-write.
 *
 * <p>Verifies exactly which {@code forecast_score} rows are written for a scored evaluation
 * (the SKY/TIDAL combiner components plus the FIERY_SKY/GOLDEN_HOUR display products), the
 * UPSERT-on-existing behaviour, provenance threading, the {@code HOURLY} exclusion, and the
 * feature-flag no-op. The repository is mocked; the real persistence (unique-key upsert against
 * the schema) is proven by the testcontainers integration test.
 */
@ExtendWith(MockitoExtension.class)
class ForecastScoreWriterTest {

    private static final LocalDate DATE = LocalDate.of(2026, 6, 21);
    private static final TargetType SUNSET = TargetType.SUNSET;
    private static final Instant FIXED = Instant.parse("2026-06-21T17:30:00Z");
    private static final Clock CLOCK = Clock.fixed(FIXED, ZoneOffset.UTC);
    private static final long LOCATION_ID = 7L;
    private static final Long PIPELINE_RUN_ID = 555L;

    @Mock
    private ForecastScoreRepository repository;

    private ForecastScoreWriter writer(boolean enabled) {
        return new ForecastScoreWriter(repository, CLOCK, enabled);
    }

    private static LocationEntity location() {
        LocationEntity location = new LocationEntity();
        location.setId(LOCATION_ID);
        location.setName("Berwick-Upon-Tweed");
        return location;
    }

    /** A location at the eligibility boundary: 200 m, looking over water. */
    private static LocationEntity inversionEligibleLocation() {
        LocationEntity location = location();
        location.setElevationMetres(200);
        location.setOverlooksWater(true);
        return location;
    }

    private static SunsetEvaluation eval() {
        return new SunsetEvaluation(3, 72, 68, "Clearing western sky");
    }

    /** Stubs the always-written component lookups (SKY + the two display products) as absent. */
    private void stubCoreComponentsAbsent() {
        when(repository.findComponent(eq(ForecastType.SKY), eq(LOCATION_ID), eq(DATE), eq(SUNSET)))
                .thenReturn(Optional.empty());
        when(repository.findComponent(
                eq(ForecastType.FIERY_SKY), eq(LOCATION_ID), eq(DATE), eq(SUNSET)))
                .thenReturn(Optional.empty());
        when(repository.findComponent(
                eq(ForecastType.GOLDEN_HOUR), eq(LOCATION_ID), eq(DATE), eq(SUNSET)))
                .thenReturn(Optional.empty());
    }

    @Test
    @DisplayName("flag off → writes nothing (whole-pass rollback path)")
    void flagOff_writesNothing() {
        ForecastScoreWriter writer = writer(false);
        writer.write(location(), DATE, SUNSET, eval(),
                List.of(new ComponentScore(ForecastType.SKY, 3, "prose")), PIPELINE_RUN_ID);
        verifyNoInteractions(repository);
    }

    @Test
    @DisplayName("HOURLY event → writes nothing (wildlife comfort is never colour-evaluated)")
    void hourly_writesNothing() {
        ForecastScoreWriter writer = writer(true);
        writer.write(location(), DATE, TargetType.HOURLY, eval(),
                List.of(new ComponentScore(ForecastType.SKY, 3, "prose")), PIPELINE_RUN_ID);
        verifyNoInteractions(repository);
    }

    @Test
    @DisplayName("inland: writes SKY + FIERY_SKY + GOLDEN_HOUR (no TIDAL); correct scores/summaries")
    void inland_writesSkyFieryGolden() {
        stubCoreComponentsAbsent();
        ForecastScoreWriter writer = writer(true);

        writer.write(location(), DATE, SUNSET, eval(),
                List.of(new ComponentScore(ForecastType.SKY, 3, "Clearing western sky")),
                PIPELINE_RUN_ID);

        List<ForecastScoreEntity> saved = captureSaves(3);
        assertThat(saved).extracting(ForecastScoreEntity::getForecastType)
                .containsExactlyInAnyOrder(
                        ForecastType.SKY, ForecastType.FIERY_SKY, ForecastType.GOLDEN_HOUR);
        assertThat(saved).noneMatch(row -> row.getForecastType() == ForecastType.TIDAL);
        assertRow(saved, ForecastType.SKY, 3, "Clearing western sky");
        assertRow(saved, ForecastType.FIERY_SKY, 72, null);
        assertRow(saved, ForecastType.GOLDEN_HOUR, 68, null);
        assertThat(saved).allSatisfy(row -> {
            assertThat(row.getEvaluationDate()).isEqualTo(DATE);
            assertThat(row.getEventType()).isEqualTo(SUNSET);
            assertThat(row.getLocation().getId()).isEqualTo(LOCATION_ID);
            assertThat(row.getPipelineRunId()).isEqualTo(PIPELINE_RUN_ID);
            assertThat(row.getEvaluatedAt()).isEqualTo(FIXED);
        });
    }

    @Test
    @DisplayName("coastal: writes the TIDAL row too, carrying its deterministic state clause")
    void coastal_writesTidalRowWithClause() {
        stubCoreComponentsAbsent();
        when(repository.findComponent(eq(ForecastType.TIDAL), eq(LOCATION_ID), eq(DATE), eq(SUNSET)))
                .thenReturn(Optional.empty());
        ForecastScoreWriter writer = writer(true);

        writer.write(location(), DATE, SUNSET, eval(),
                List.of(new ComponentScore(ForecastType.SKY, 3, "Clearing western sky"),
                        new ComponentScore(ForecastType.TIDAL, 5,
                                "Spring tide aligns with the event — strong water movement")),
                PIPELINE_RUN_ID);

        List<ForecastScoreEntity> saved = captureSaves(4);
        assertThat(saved).extracting(ForecastScoreEntity::getForecastType)
                .containsExactlyInAnyOrder(ForecastType.SKY, ForecastType.TIDAL,
                        ForecastType.FIERY_SKY, ForecastType.GOLDEN_HOUR);
        ForecastScoreEntity tidal = saved.stream()
                .filter(row -> row.getForecastType() == ForecastType.TIDAL)
                .findFirst().orElseThrow();
        assertThat(tidal.getScore()).isEqualTo(5);
        assertThat(tidal.getSummary()).contains("Spring tide");
    }

    @Test
    @DisplayName("abstaining tide: no TIDAL component supplied → no TIDAL row")
    void abstainingTide_noTidalRow() {
        stubCoreComponentsAbsent();
        ForecastScoreWriter writer = writer(true);

        // The combiner already excluded the abstaining tide, so only SKY is in the components.
        writer.write(location(), DATE, SUNSET, eval(),
                List.of(new ComponentScore(ForecastType.SKY, 4, "Settled high pressure")),
                PIPELINE_RUN_ID);

        List<ForecastScoreEntity> saved = captureSaves(3);
        assertThat(saved).noneMatch(row -> row.getForecastType() == ForecastType.TIDAL);
    }

    @Test
    @DisplayName("inversion-bearing eval: writes the INVERSION row (0–10 score, classification summary)")
    void inversionPresent_writesInversionRow() {
        stubCoreComponentsAbsent();
        when(repository.findComponent(
                eq(ForecastType.INVERSION), eq(LOCATION_ID), eq(DATE), eq(SUNSET)))
                .thenReturn(Optional.empty());
        ForecastScoreWriter writer = writer(true);

        // Inversion score/potential only, at an eligible location.
        SunsetEvaluation withInversion = new SunsetEvaluation(
                4, 80, 75, "Sea of cloud below the fell", 9, "STRONG", null, null);

        writer.write(inversionEligibleLocation(), DATE, SUNSET, withInversion,
                List.of(new ComponentScore(ForecastType.SKY, 4, "Settled and still")),
                PIPELINE_RUN_ID);

        List<ForecastScoreEntity> saved = captureSaves(4);
        assertThat(saved).extracting(ForecastScoreEntity::getForecastType)
                .containsExactlyInAnyOrder(ForecastType.SKY, ForecastType.FIERY_SKY,
                        ForecastType.GOLDEN_HOUR, ForecastType.INVERSION);
        // The INVERSION row carries the 0–10 score, with the classification on the summary.
        assertRow(saved, ForecastType.INVERSION, 9, "STRONG");
    }

    @Test
    @DisplayName("inversion-free eval: writes no INVERSION row (no spurious NONE rows)")
    void inversionAbsent_noInversionRow() {
        stubCoreComponentsAbsent();
        ForecastScoreWriter writer = writer(true);

        // eval() uses the 4-arg ctor — inversionScore is null. The location is eligible, so only
        // the missing score can be what withholds the row.
        writer.write(inversionEligibleLocation(), DATE, SUNSET, eval(),
                List.of(new ComponentScore(ForecastType.SKY, 3, "Clearing western sky")),
                PIPELINE_RUN_ID);

        List<ForecastScoreEntity> saved = captureSaves(3);
        assertThat(saved).noneMatch(row -> row.getForecastType() == ForecastType.INVERSION);
    }

    @ParameterizedTest(name = "elevation={0}, overlooksWater={1}")
    @CsvSource(nullValues = "null", value = {"199, true", "500, false", "null, true"})
    @DisplayName("ineligible location: a stray inversion echo writes no INVERSION row")
    void inversionEchoAtIneligibleLocation_noInversionRow(Integer elevationMetres,
            boolean overlooksWater) {
        LocationEntity ineligible = location();
        ineligible.setElevationMetres(elevationMetres);
        ineligible.setOverlooksWater(overlooksWater);
        SunsetEvaluation withStrayInversion = new SunsetEvaluation(
                4, 80, 75, "Clear over the flats", 9, "STRONG", null, null);
        ForecastScoreWriter writer = writer(true);

        // No stubbing: every component lookup answers "absent", so each written row is a save.
        writer.write(ineligible, DATE, SUNSET, withStrayInversion,
                List.of(new ComponentScore(ForecastType.SKY, 4, "Settled and still")),
                PIPELINE_RUN_ID);

        List<ForecastScoreEntity> saved = captureSaves(3);
        assertThat(saved).extracting(ForecastScoreEntity::getForecastType)
                .containsExactlyInAnyOrder(
                        ForecastType.SKY, ForecastType.FIERY_SKY, ForecastType.GOLDEN_HOUR);
        assertRow(saved, ForecastType.FIERY_SKY, 80, null);
        assertRow(saved, ForecastType.GOLDEN_HOUR, 75, null);
    }

    @Test
    @DisplayName("writeComponents: bluebell-only → writes ONLY the BLUEBELL row, no FIERY/GOLDEN")
    void writeComponents_bluebellOnly_writesOnlyComponents() {
        when(repository.findComponent(
                eq(ForecastType.BLUEBELL), eq(LOCATION_ID), eq(DATE), eq(SUNSET)))
                .thenReturn(Optional.empty());
        ForecastScoreWriter writer = writer(true);

        writer.writeComponents(location(), DATE, SUNSET,
                List.of(new ComponentScore(ForecastType.BLUEBELL, 4,
                        "Bright still light if they are in flower.")),
                PIPELINE_RUN_ID);

        List<ForecastScoreEntity> saved = captureSaves(1);
        assertThat(saved).singleElement().satisfies(row -> {
            assertThat(row.getForecastType()).isEqualTo(ForecastType.BLUEBELL);
            assertThat(row.getScore()).isEqualTo(4);
            assertThat(row.getSummary()).isEqualTo("Bright still light if they are in flower.");
            assertThat(row.getPipelineRunId()).isEqualTo(PIPELINE_RUN_ID);
            assertThat(row.getEvaluatedAt()).isEqualTo(FIXED);
        });
    }

    @Test
    @DisplayName("writeComponents: flag off and HOURLY both write nothing")
    void writeComponents_flagOffAndHourly_writeNothing() {
        writer(false).writeComponents(location(), DATE, SUNSET,
                List.of(new ComponentScore(ForecastType.BLUEBELL, 4, "x")), PIPELINE_RUN_ID);
        writer(true).writeComponents(location(), DATE, TargetType.HOURLY,
                List.of(new ComponentScore(ForecastType.BLUEBELL, 4, "x")), PIPELINE_RUN_ID);
        verifyNoInteractions(repository);
    }

    @Test
    @DisplayName("upsert: an existing component row is updated in place (latest score wins)")
    void upsert_updatesExistingRow() {
        ForecastScoreEntity existingSky = new ForecastScoreEntity();
        existingSky.setForecastType(ForecastType.SKY);
        existingSky.setLocation(location());
        existingSky.setEvaluationDate(DATE);
        existingSky.setEventType(SUNSET);
        existingSky.setScore(2);                 // a stale prior score
        existingSky.setSummary("stale prose");
        when(repository.findComponent(eq(ForecastType.SKY), eq(LOCATION_ID), eq(DATE), eq(SUNSET)))
                .thenReturn(Optional.of(existingSky));
        when(repository.findComponent(
                eq(ForecastType.FIERY_SKY), eq(LOCATION_ID), eq(DATE), eq(SUNSET)))
                .thenReturn(Optional.empty());
        when(repository.findComponent(
                eq(ForecastType.GOLDEN_HOUR), eq(LOCATION_ID), eq(DATE), eq(SUNSET)))
                .thenReturn(Optional.empty());
        ForecastScoreWriter writer = writer(true);

        writer.write(location(), DATE, SUNSET, eval(),
                List.of(new ComponentScore(ForecastType.SKY, 5, "fresh prose")), PIPELINE_RUN_ID);

        // The SAME entity instance is re-saved with the new score/summary — an upsert, not a duplicate.
        verify(repository).save(existingSky);
        assertThat(existingSky.getScore()).isEqualTo(5);
        assertThat(existingSky.getSummary()).isEqualTo("fresh prose");
        assertThat(existingSky.getEvaluatedAt()).isEqualTo(FIXED);
    }

    @Test
    @DisplayName("sync/admin path: null pipeline_run_id is threaded onto every row")
    void nullPipelineRunId_threaded() {
        stubCoreComponentsAbsent();
        ForecastScoreWriter writer = writer(true);

        writer.write(location(), DATE, SUNSET, eval(),
                List.of(new ComponentScore(ForecastType.SKY, 3, "Clearing western sky")), null);

        List<ForecastScoreEntity> saved = captureSaves(3);
        assertThat(saved).allSatisfy(row -> assertThat(row.getPipelineRunId()).isNull());
    }

    // ── round 13, "gap 2": an earlier pipeline run's component must not overwrite a later one ──

    private static ForecastScoreEntity storedSkyRow(int score, String summary,
            Long pipelineRunId) {
        ForecastScoreEntity row = new ForecastScoreEntity();
        row.setForecastType(ForecastType.SKY);
        row.setLocation(location());
        row.setEvaluationDate(DATE);
        row.setEventType(SUNSET);
        row.setScore(score);
        row.setSummary(summary);
        row.setPipelineRunId(pipelineRunId);
        return row;
    }

    @Test
    @DisplayName("gap 2: an earlier run's component arriving after a later run's is not written "
            + "— the stored row is left untouched — must fail if the ordering check is removed")
    void earlierRunArrivingLate_notWritten() {
        ForecastScoreEntity stored = storedSkyRow(4, "fresh newer prose", 200L);
        when(repository.findComponent(eq(ForecastType.SKY), eq(LOCATION_ID), eq(DATE), eq(SUNSET)))
                .thenReturn(Optional.of(stored));
        when(repository.findComponent(
                eq(ForecastType.FIERY_SKY), eq(LOCATION_ID), eq(DATE), eq(SUNSET)))
                .thenReturn(Optional.empty());
        when(repository.findComponent(
                eq(ForecastType.GOLDEN_HOUR), eq(LOCATION_ID), eq(DATE), eq(SUNSET)))
                .thenReturn(Optional.empty());
        ForecastScoreWriter writer = writer(true);

        // A delayed batch from an OLDER pipeline run (100 < the stored row's 200) finally arrives.
        writer.write(location(), DATE, SUNSET, eval(),
                List.of(new ComponentScore(ForecastType.SKY, 1, "stale prose")), 100L);

        // The SKY row is never saved — the stored newer component stands untouched.
        verify(repository, org.mockito.Mockito.never()).save(stored);
        assertThat(stored.getScore()).isEqualTo(4);
        assertThat(stored.getSummary()).isEqualTo("fresh newer prose");
        assertThat(stored.getPipelineRunId()).isEqualTo(200L);
    }

    @Test
    @DisplayName("gap 2: equal pipeline run ids overwrite as before (the one run's own components, "
            + "or the same evaluation re-landing)")
    void equalPipelineRunIds_overwrite() {
        ForecastScoreEntity stored = storedSkyRow(2, "stale prose", 200L);
        when(repository.findComponent(eq(ForecastType.SKY), eq(LOCATION_ID), eq(DATE), eq(SUNSET)))
                .thenReturn(Optional.of(stored));
        when(repository.findComponent(
                eq(ForecastType.FIERY_SKY), eq(LOCATION_ID), eq(DATE), eq(SUNSET)))
                .thenReturn(Optional.empty());
        when(repository.findComponent(
                eq(ForecastType.GOLDEN_HOUR), eq(LOCATION_ID), eq(DATE), eq(SUNSET)))
                .thenReturn(Optional.empty());
        ForecastScoreWriter writer = writer(true);

        writer.write(location(), DATE, SUNSET, eval(),
                List.of(new ComponentScore(ForecastType.SKY, 5, "fresh prose")), 200L);

        verify(repository).save(stored);
        assertThat(stored.getScore()).isEqualTo(5);
        assertThat(stored.getSummary()).isEqualTo("fresh prose");
    }

    @Test
    @DisplayName("gap 2: a null stored run id loses — a legacy row with no provenance is always "
            + "overwritten by an incoming write with a known pipeline run id")
    void nullStoredRunId_alwaysLoses() {
        ForecastScoreEntity stored = storedSkyRow(2, "legacy prose", null);
        when(repository.findComponent(eq(ForecastType.SKY), eq(LOCATION_ID), eq(DATE), eq(SUNSET)))
                .thenReturn(Optional.of(stored));
        when(repository.findComponent(
                eq(ForecastType.FIERY_SKY), eq(LOCATION_ID), eq(DATE), eq(SUNSET)))
                .thenReturn(Optional.empty());
        when(repository.findComponent(
                eq(ForecastType.GOLDEN_HOUR), eq(LOCATION_ID), eq(DATE), eq(SUNSET)))
                .thenReturn(Optional.empty());
        ForecastScoreWriter writer = writer(true);

        writer.write(location(), DATE, SUNSET, eval(),
                List.of(new ComponentScore(ForecastType.SKY, 3, "fresh prose")), 1L);

        verify(repository).save(stored);
        assertThat(stored.getScore()).isEqualTo(3);
        assertThat(stored.getPipelineRunId()).isEqualTo(1L);
    }

    @Test
    @DisplayName("gap 2: an incoming write with no pipeline run id (sync/admin) still overwrites — "
            + "unknown can never be shown to be older, so today's behaviour is unchanged")
    void nullIncomingRunId_stillOverwritesKnownStoredRunId() {
        ForecastScoreEntity stored = storedSkyRow(2, "batch prose", 200L);
        when(repository.findComponent(eq(ForecastType.SKY), eq(LOCATION_ID), eq(DATE), eq(SUNSET)))
                .thenReturn(Optional.of(stored));
        when(repository.findComponent(
                eq(ForecastType.FIERY_SKY), eq(LOCATION_ID), eq(DATE), eq(SUNSET)))
                .thenReturn(Optional.empty());
        when(repository.findComponent(
                eq(ForecastType.GOLDEN_HOUR), eq(LOCATION_ID), eq(DATE), eq(SUNSET)))
                .thenReturn(Optional.empty());
        ForecastScoreWriter writer = writer(true);

        writer.write(location(), DATE, SUNSET, eval(),
                List.of(new ComponentScore(ForecastType.SKY, 5, "admin re-run prose")), null);

        verify(repository).save(stored);
        assertThat(stored.getScore()).isEqualTo(5);
        assertThat(stored.getPipelineRunId()).isNull();
    }

    private List<ForecastScoreEntity> captureSaves(int expected) {
        ArgumentCaptor<ForecastScoreEntity> captor =
                ArgumentCaptor.forClass(ForecastScoreEntity.class);
        verify(repository, times(expected)).save(captor.capture());
        return captor.getAllValues();
    }

    private static void assertRow(List<ForecastScoreEntity> rows, ForecastType type,
            int score, String summary) {
        ForecastScoreEntity row = rows.stream()
                .filter(r -> r.getForecastType() == type)
                .findFirst().orElseThrow();
        assertThat(row.getScore()).isEqualTo(score);
        assertThat(row.getSummary()).isEqualTo(summary);
    }
}
