package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.BluebellExposure;
import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.ForecastScoreEntity;
import com.gregochr.goldenhour.entity.ForecastType;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.ForecastBluebellLookup.BluebellInfo;
import com.gregochr.goldenhour.repository.ForecastScoreRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.time.LocalDate;
import java.time.MonthDay;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Exact-value tests for {@link ForecastBluebellLookup}: the in-season bluebell-site gate, the
 * component lookup and the stability-skip retraction, one case per branch.
 */
@ExtendWith(MockitoExtension.class)
class ForecastBluebellLookupTest {

    private static final LocalDate IN_SEASON = LocalDate.of(2026, 5, 1);
    private static final LocalDate OUT_OF_SEASON = LocalDate.of(2026, 8, 1);
    private static final Instant WRITTEN = Instant.parse("2026-04-30T21:00:00Z");

    @Mock
    private ForecastScoreRepository forecastScoreRepository;

    private ForecastBluebellLookup lookup;

    @BeforeEach
    void setUp() {
        lookup = new ForecastBluebellLookup(
                new SeasonalWindow(MonthDay.of(4, 18), MonthDay.of(5, 18), "BLUEBELL"), forecastScoreRepository);
    }

    private static LocationEntity site(Long id, Set<LocationType> types, BluebellExposure exposure) {
        return LocationEntity.builder().id(id).name("Hollins Wood").lat(54.4).lon(-2.9)
                .locationType(types).bluebellExposure(exposure).build();
    }

    private static ForecastEvaluationEntity entity(LocationEntity loc, LocalDate date, TargetType type) {
        ForecastEvaluationEntity e = new ForecastEvaluationEntity();
        e.setLocation(loc);
        e.setTargetDate(date);
        e.setTargetType(type);
        return e;
    }

    private static ForecastScoreEntity row(Integer score, String summary, Instant evaluatedAt) {
        ForecastScoreEntity r = new ForecastScoreEntity();
        r.setScore(score);
        r.setSummary(summary);
        r.setEvaluatedAt(evaluatedAt);
        return r;
    }

    private void stubRow(ForecastScoreEntity row) {
        when(forecastScoreRepository.findComponent(ForecastType.BLUEBELL, 9L, IN_SEASON, TargetType.SUNRISE))
                .thenReturn(Optional.ofNullable(row));
    }

    // ── gate ─────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("resolve returns NONE for a row with no location, without a query")
    void resolve_nullLocation_returnsNone() {
        assertThat(lookup.resolve(entity(null, IN_SEASON, TargetType.SUNRISE), Map.of()))
                .isSameAs(BluebellInfo.NONE);
        verifyNoInteractions(forecastScoreRepository);
    }

    @Test
    @DisplayName("resolve returns NONE for a location with no location types")
    void resolve_nullLocationType_returnsNone() {
        assertThat(lookup.resolve(entity(site(9L, null, BluebellExposure.WOODLAND), IN_SEASON, TargetType.SUNRISE),
                Map.of())).isSameAs(BluebellInfo.NONE);
        verifyNoInteractions(forecastScoreRepository);
    }

    @Test
    @DisplayName("resolve returns NONE for a location that is not a bluebell site")
    void resolve_notBluebellSite_returnsNone() {
        LocationEntity landscape = site(9L, Set.of(LocationType.LANDSCAPE), BluebellExposure.WOODLAND);

        assertThat(lookup.resolve(entity(landscape, IN_SEASON, TargetType.SUNRISE), Map.of()))
                .isSameAs(BluebellInfo.NONE);
        verifyNoInteractions(forecastScoreRepository);
    }

    @Test
    @DisplayName("resolve returns NONE for a bluebell site on a row with no target date")
    void resolve_nullDate_returnsNone() {
        LocationEntity bluebell = site(9L, Set.of(LocationType.BLUEBELL), BluebellExposure.WOODLAND);

        assertThat(lookup.resolve(entity(bluebell, null, TargetType.SUNRISE), Map.of())).isSameAs(BluebellInfo.NONE);
        verifyNoInteractions(forecastScoreRepository);
    }

    @Test
    @DisplayName("resolve returns NONE for a bluebell site outside the season")
    void resolve_outOfSeason_returnsNone() {
        LocationEntity bluebell = site(9L, Set.of(LocationType.BLUEBELL), BluebellExposure.WOODLAND);

        assertThat(lookup.resolve(entity(bluebell, OUT_OF_SEASON, TargetType.SUNRISE), Map.of()))
                .isSameAs(BluebellInfo.NONE);
        verifyNoInteractions(forecastScoreRepository);
    }

    // ── in season ────────────────────────────────────────────────────────────

    @Test
    @DisplayName("resolve returns the BLUEBELL rating, summary and exposure for an in-season bluebell row")
    void resolve_inSeason_returnsScoreSummaryAndExposure() {
        LocationEntity bluebell = site(9L, Set.of(LocationType.BLUEBELL), BluebellExposure.OPEN_FELL);
        stubRow(row(4, "Carpet at its best.", WRITTEN));

        assertThat(lookup.resolve(entity(bluebell, IN_SEASON, TargetType.SUNRISE), Map.of()))
                .isEqualTo(new BluebellInfo(4, "Carpet at its best.", "OPEN_FELL"));
    }

    @Test
    @DisplayName("resolve keeps the exposure but has no score when no component row was written")
    void resolve_noComponentRow_returnsExposureOnly() {
        LocationEntity bluebell = site(9L, Set.of(LocationType.BLUEBELL), BluebellExposure.WOODLAND);
        stubRow(null);

        assertThat(lookup.resolve(entity(bluebell, IN_SEASON, TargetType.SUNRISE), Map.of()))
                .isEqualTo(new BluebellInfo(null, null, "WOODLAND"));
    }

    @Test
    @DisplayName("resolve has no exposure when the site declares none")
    void resolve_noExposure_returnsScoreWithNullExposure() {
        LocationEntity bluebell = site(9L, Set.of(LocationType.BLUEBELL), null);
        stubRow(row(3, "Patchy.", WRITTEN));

        assertThat(lookup.resolve(entity(bluebell, IN_SEASON, TargetType.SUNRISE), Map.of()))
                .isEqualTo(new BluebellInfo(3, "Patchy.", null));
    }

    @Test
    @DisplayName("resolve skips the component query but keeps the exposure for a location with no id")
    void resolve_nullLocationId_skipsQueryKeepsExposure() {
        LocationEntity bluebell = site(null, Set.of(LocationType.BLUEBELL), BluebellExposure.WOODLAND);

        assertThat(lookup.resolve(entity(bluebell, IN_SEASON, TargetType.SUNRISE), Map.of()))
                .isEqualTo(new BluebellInfo(null, null, "WOODLAND"));
        verifyNoInteractions(forecastScoreRepository);
    }

    @Test
    @DisplayName("resolve skips the component query but keeps the exposure for a row with no target type")
    void resolve_nullTargetType_skipsQueryKeepsExposure() {
        LocationEntity bluebell = site(9L, Set.of(LocationType.BLUEBELL), BluebellExposure.OPEN_FELL);

        assertThat(lookup.resolve(entity(bluebell, IN_SEASON, null), Map.of()))
                .isEqualTo(new BluebellInfo(null, null, "OPEN_FELL"));
        verifyNoInteractions(forecastScoreRepository);
    }

    @Test
    @DisplayName("resolve drops the score and summary when a later stability skip retracts the row")
    void resolve_retractedBySkip_dropsScoreKeepsExposure() {
        LocationEntity bluebell = site(9L, Set.of(LocationType.BLUEBELL), BluebellExposure.WOODLAND);
        stubRow(row(4, "Carpet at its best.", WRITTEN));
        Map<String, Instant> skips = Map.of("Hollins Wood|2026-05-01|SUNRISE", WRITTEN.plusSeconds(60));

        assertThat(lookup.resolve(entity(bluebell, IN_SEASON, TargetType.SUNRISE), skips))
                .isEqualTo(new BluebellInfo(null, null, "WOODLAND"));
    }

    // ── isRetracted ──────────────────────────────────────────────────────────

    @Test
    @DisplayName("isRetracted is false with no stability skips, whatever the row")
    void isRetracted_emptySkips_isFalse() {
        assertThat(ForecastBluebellLookup.isRetracted(row(4, "x", WRITTEN), "Hollins Wood", IN_SEASON,
                TargetType.SUNRISE, Map.of())).isFalse();
    }

    @Test
    @DisplayName("isRetracted is true when the slot's skip postdates the row")
    void isRetracted_skipAfterRow_isTrue() {
        Map<String, Instant> skips = Map.of("Hollins Wood|2026-05-01|SUNRISE", WRITTEN.plusSeconds(1));

        assertThat(ForecastBluebellLookup.isRetracted(row(4, "x", WRITTEN), "Hollins Wood", IN_SEASON,
                TargetType.SUNRISE, skips)).isTrue();
    }

    @Test
    @DisplayName("isRetracted is false when the row postdates the slot's skip")
    void isRetracted_skipBeforeRow_isFalse() {
        Map<String, Instant> skips = Map.of("Hollins Wood|2026-05-01|SUNRISE", WRITTEN.minusSeconds(1));

        assertThat(ForecastBluebellLookup.isRetracted(row(4, "x", WRITTEN), "Hollins Wood", IN_SEASON,
                TargetType.SUNRISE, skips)).isFalse();
    }

    @Test
    @DisplayName("isRetracted is false when the only skip is for a different slot")
    void isRetracted_skipForOtherSlot_isFalse() {
        Map<String, Instant> skips = Map.of("Hollins Wood|2026-05-01|SUNSET", WRITTEN.plusSeconds(60));

        assertThat(ForecastBluebellLookup.isRetracted(row(4, "x", WRITTEN), "Hollins Wood", IN_SEASON,
                TargetType.SUNRISE, skips)).isFalse();
    }
}
