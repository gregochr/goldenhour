package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import com.gregochr.goldenhour.model.AuroraLocationSlot;
import com.gregochr.goldenhour.model.AuroraRegionSummary;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Exact-value tests for {@link AuroraRegionAggregator}.
 */
class AuroraRegionAggregatorTest {

    @Test
    @DisplayName("Tonight: a clear dark-sky score gives GO, its counts, its Bortle and the weather averages")
    void tonightRegion_clearDarkSky_isGo() {
        AuroraForecastScore score = score(1L, "Kielder", 2, 74);
        Map<Long, AuroraWeatherEnricher.AuroraWeather> weather = Map.of(
                1L, new AuroraWeatherEnricher.AuroraWeather(99, 4.0, 6.0, 3));

        AuroraRegionSummary summary = AuroraRegionAggregator.tonightRegion(
                "Northumberland", List.of(score), weather);

        assertThat(summary.regionName()).isEqualTo("Northumberland");
        assertThat(summary.verdict()).isEqualTo("GO");
        assertThat(summary.clearLocationCount()).isEqualTo(1);
        assertThat(summary.totalDarkSkyLocations()).isEqualTo(1);
        assertThat(summary.bestBortleClass()).isEqualTo(2);
        assertThat(summary.regionTemperatureCelsius()).isEqualTo(4.0);
        assertThat(summary.regionWindSpeedMs()).isEqualTo(6.0);
        assertThat(summary.regionWeatherCode()).isEqualTo(3);
        assertThat(summary.glossHeadline()).isNull();
        assertThat(summary.glossDetail()).isNull();
        // The score's transect cloud, not the overhead point cloud (99), decides "clear".
        assertThat(summary.locations()).containsExactly(
                new AuroraLocationSlot("Kielder", 2, true, 74, 4.0, 6.0, 3));
    }

    @Test
    @DisplayName("Tonight: an overcast dark-sky score gives STANDDOWN with zero clear")
    void tonightRegion_overcastDarkSky_isStanddown() {
        AuroraRegionSummary summary = AuroraRegionAggregator.tonightRegion(
                "Cumbria", List.of(score(1L, "Haweswater", 3, 75)), Map.of());

        assertThat(summary.verdict()).isEqualTo("STANDDOWN");
        assertThat(summary.clearLocationCount()).isZero();
        assertThat(summary.totalDarkSkyLocations()).isEqualTo(1);
        assertThat(summary.bestBortleClass()).isEqualTo(3);
    }

    @Test
    @DisplayName("Tonight: slots with no Bortle class are listed but not counted, so no dark sky gives a null verdict")
    void tonightRegion_noBortle_hasNullVerdictAndNullBestBortle() {
        AuroraRegionSummary summary = AuroraRegionAggregator.tonightRegion(
                "Town", List.of(score(1L, "Town centre", null, 10)), Map.of());

        assertThat(summary.verdict()).isNull();
        assertThat(summary.clearLocationCount()).isZero();
        assertThat(summary.totalDarkSkyLocations()).isZero();
        assertThat(summary.bestBortleClass()).isNull();
        assertThat(summary.locations()).containsExactly(
                new AuroraLocationSlot("Town centre", null, true, 10, null, null, null));
    }

    @Test
    @DisplayName("Tonight: counts and best Bortle cover dark-sky slots only, averages cover every slot")
    void tonightRegion_mixedSlots_countsDarkSkyOnly() {
        List<AuroraForecastScore> scores = List.of(
                score(1L, "Dark clear", 4, 10),
                score(2L, "Dark overcast", 2, 90),
                score(3L, "Urban clear", null, 0));
        Map<Long, AuroraWeatherEnricher.AuroraWeather> weather = Map.of(
                1L, new AuroraWeatherEnricher.AuroraWeather(0, 2.0, 1.0, 1),
                3L, new AuroraWeatherEnricher.AuroraWeather(0, 6.0, 5.0, 1));

        AuroraRegionSummary summary = AuroraRegionAggregator.tonightRegion("Mix", scores, weather);

        assertThat(summary.verdict()).isEqualTo("GO");
        assertThat(summary.clearLocationCount()).isEqualTo(1);
        assertThat(summary.totalDarkSkyLocations()).isEqualTo(2);
        assertThat(summary.bestBortleClass()).isEqualTo(2);
        assertThat(summary.locations()).hasSize(3);
        assertThat(summary.regionTemperatureCelsius()).isEqualTo(4.0);
        assertThat(summary.regionWindSpeedMs()).isEqualTo(3.0);
        assertThat(summary.regionWeatherCode()).isEqualTo(1);
    }

    @Test
    @DisplayName("Tonight: no scores gives a null verdict and no values")
    void tonightRegion_empty_isBare() {
        AuroraRegionSummary summary = AuroraRegionAggregator.tonightRegion(
                "Empty", List.of(), Map.of());

        assertThat(summary.verdict()).isNull();
        assertThat(summary.totalDarkSkyLocations()).isZero();
        assertThat(summary.bestBortleClass()).isNull();
        assertThat(summary.locations()).isEmpty();
        assertThat(summary.regionTemperatureCelsius()).isNull();
        assertThat(summary.regionWindSpeedMs()).isNull();
        assertThat(summary.regionWeatherCode()).isNull();
    }

    @Test
    @DisplayName("Tomorrow: a location with no weather defaults to 50% cloud, which is clear")
    void tomorrowRegion_noWeather_defaultsToFiftyPercent() {
        AuroraRegionSummary summary = AuroraRegionAggregator.tomorrowRegion(
                "Dales", List.of(location(1L, "Malham", 3)), Map.of());

        assertThat(summary.verdict()).isEqualTo("GO");
        assertThat(summary.clearLocationCount()).isEqualTo(1);
        assertThat(summary.totalDarkSkyLocations()).isEqualTo(1);
        assertThat(summary.bestBortleClass()).isEqualTo(3);
        assertThat(summary.locations()).containsExactly(
                new AuroraLocationSlot("Malham", 3, true, 50, null, null, null));
    }

    @Test
    @DisplayName("Tomorrow: weather cloud at 75% is overcast, so STANDDOWN with the weather fields carried")
    void tomorrowRegion_overcastWeather_isStanddown() {
        Map<Long, AuroraWeatherEnricher.AuroraWeather> weather = Map.of(
                1L, new AuroraWeatherEnricher.AuroraWeather(75, 1.5, 7.5, 61));

        AuroraRegionSummary summary = AuroraRegionAggregator.tomorrowRegion(
                "Dales", List.of(location(1L, "Malham", 4)), weather);

        assertThat(summary.verdict()).isEqualTo("STANDDOWN");
        assertThat(summary.clearLocationCount()).isZero();
        assertThat(summary.locations()).containsExactly(
                new AuroraLocationSlot("Malham", 4, false, 75, 1.5, 7.5, 61));
        assertThat(summary.regionWeatherCode()).isEqualTo(61);
    }

    @Test
    @DisplayName("Tomorrow: counts every slot, the darkest Bortle wins and averages span the region")
    void tomorrowRegion_manyLocations_aggregates() {
        List<LocationEntity> locations = List.of(
                location(1L, "A", 5), location(2L, "B", 2), location(3L, "C", 4));
        Map<Long, AuroraWeatherEnricher.AuroraWeather> weather = Map.of(
                1L, new AuroraWeatherEnricher.AuroraWeather(10, 1.0, 2.0, 3),
                2L, new AuroraWeatherEnricher.AuroraWeather(90, 3.0, 4.0, 3));

        AuroraRegionSummary summary = AuroraRegionAggregator.tomorrowRegion("R", locations, weather);

        assertThat(summary.totalDarkSkyLocations()).isEqualTo(3);
        assertThat(summary.clearLocationCount()).isEqualTo(2);
        assertThat(summary.bestBortleClass()).isEqualTo(2);
        assertThat(summary.regionTemperatureCelsius()).isEqualTo(2.0);
        assertThat(summary.regionWindSpeedMs()).isEqualTo(3.0);
        assertThat(summary.regionWeatherCode()).isEqualTo(3);
    }

    @Test
    @DisplayName("Tomorrow: no locations gives a null verdict")
    void tomorrowRegion_empty_isNullVerdict() {
        AuroraRegionSummary summary = AuroraRegionAggregator.tomorrowRegion(
                "Nowhere", List.of(), Map.of());

        assertThat(summary.verdict()).isNull();
        assertThat(summary.totalDarkSkyLocations()).isZero();
        assertThat(summary.bestBortleClass()).isNull();
    }

    @Test
    @DisplayName("averageDouble skips nulls, divides by the non-null count and is null when all are null")
    void averageDouble_skipsNulls() {
        List<AuroraLocationSlot> slots = List.of(
                slot(1.0, 1), slot(null, 1), slot(4.0, 1));

        assertThat(AuroraRegionAggregator.averageDouble(slots, AuroraLocationSlot::temperatureCelsius))
                .isEqualTo(2.5);
        assertThat(AuroraRegionAggregator.averageDouble(
                List.of(slot(null, 1)), AuroraLocationSlot::temperatureCelsius)).isNull();
        assertThat(AuroraRegionAggregator.averageDouble(
                List.of(), AuroraLocationSlot::temperatureCelsius)).isNull();
    }

    @Test
    @DisplayName("mostCommon picks the most frequent non-null value and is null when none")
    void mostCommon_picksMajority() {
        List<AuroraLocationSlot> slots = List.of(
                slot(0.0, 3), slot(0.0, 61), slot(0.0, 61), slot(0.0, null));

        assertThat(AuroraRegionAggregator.mostCommon(slots, AuroraLocationSlot::weatherCode))
                .isEqualTo(61);
        assertThat(AuroraRegionAggregator.mostCommon(
                List.of(slot(0.0, null)), AuroraLocationSlot::weatherCode)).isNull();
        assertThat(AuroraRegionAggregator.mostCommon(
                List.of(), AuroraLocationSlot::weatherCode)).isNull();
    }

    private static AuroraLocationSlot slot(Double temperature, Integer weatherCode) {
        return new AuroraLocationSlot("s", 3, true, 10, temperature, null, weatherCode);
    }

    private static AuroraForecastScore score(Long id, String name, Integer bortle, int cloud) {
        return new AuroraForecastScore(location(id, name, bortle), 3, AlertLevel.MODERATE,
                cloud, "summary", "detail");
    }

    private static LocationEntity location(Long id, String name, Integer bortle) {
        return LocationEntity.builder()
                .id(id).name(name).lat(55.0).lon(-1.5)
                .locationType(Set.of(LocationType.LANDSCAPE))
                .tideType(Set.of())
                .solarEventType(Set.of())
                .bortleClass(bortle)
                .enabled(true)
                .createdAt(LocalDateTime.now())
                .build();
    }
}
