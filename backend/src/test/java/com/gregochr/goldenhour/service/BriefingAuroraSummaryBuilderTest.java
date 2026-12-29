package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.client.NoaaSwpcClient;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import com.gregochr.goldenhour.model.AuroraRegionSummary;
import com.gregochr.goldenhour.model.AuroraTonightSummary;
import com.gregochr.goldenhour.model.AuroraTomorrowSummary;
import com.gregochr.goldenhour.model.KpForecast;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.aurora.AuroraStateCache;
import com.gregochr.goldenhour.service.evaluation.AuroraGlossService;
import com.gregochr.solarutils.LunarCalculator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import com.gregochr.goldenhour.model.MoonTransitionData;
import com.gregochr.goldenhour.model.SolarWindReading;
import com.gregochr.solarutils.LunarPhase;
import com.gregochr.solarutils.LunarPosition;

import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.mockito.ArgumentCaptor;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyDouble;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link BriefingAuroraSummaryBuilder}.
 */
@ExtendWith(MockitoExtension.class)
class BriefingAuroraSummaryBuilderTest {

    @Mock
    private AuroraStateCache auroraStateCache;

    @Mock
    private NoaaSwpcClient noaaSwpcClient;

    @Mock
    private AuroraWeatherEnricher weatherEnricher;

    @Mock
    private LocationRepository locationRepository;

    @Mock
    private LunarCalculator lunarCalculator;

    @Mock
    private AuroraGlossService auroraGlossService;

    private BriefingAuroraSummaryBuilder builder;

    @BeforeEach
    void setUp() {
        builder = new BriefingAuroraSummaryBuilder(
                auroraStateCache, noaaSwpcClient, weatherEnricher, locationRepository,
                lunarCalculator, auroraGlossService);
    }

    /** Stub gloss service to pass regions through unchanged — call from every tonight active-path test. */
    private void stubGlossPassthrough() {
        when(auroraGlossService.enrichGlosses(anyList(), any(), any(), any()))
                .thenAnswer(invocation -> invocation.getArgument(0));
    }

    @Test
    @DisplayName("buildAuroraTonight returns null when state machine is idle")
    void tonightNull_whenIdle() {
        when(auroraStateCache.isActive()).thenReturn(false);
        assertThat(builder.buildAuroraTonight(List.of())).isNull();
    }

    @Test
    @DisplayName("buildAuroraTonight returns null during an admin simulation, real STRONG level or not")
    void tonightNull_whenSimulated() {
        // A REAL AuroraStateCache driven through activateSimulation(), not stubbed isActive()/
        // isSimulated() answers — activateSimulation always sets ACTIVE alongside the simulation
        // flag, so this proves the gate against the one combination production can actually reach.
        AuroraStateCache realCache = new AuroraStateCache();
        realCache.activateSimulation(AlertLevel.STRONG,
                new AuroraStateCache.SimulatedNoaaData(7.0, 45.0, -12.0, "G3"));
        BriefingAuroraSummaryBuilder simBuilder = new BriefingAuroraSummaryBuilder(
                realCache, noaaSwpcClient, weatherEnricher, locationRepository,
                lunarCalculator, auroraGlossService);

        assertThat(simBuilder.buildAuroraTonight(List.of())).isNull();
        assertThat(simBuilder.buildAuroraTonightCached()).isNull();
    }

    @Test
    @DisplayName("buildAuroraTonight returns summary with weather when active")
    void tonightSummary_whenActive() {
        stubGlossPassthrough();
        LocationEntity loc = location(1L, "Kielder", "Northumberland");
        AuroraForecastScore score = new AuroraForecastScore(
                loc, 4, AlertLevel.MODERATE, 40, "Active aurora", "Clear skies");
        when(auroraStateCache.isActive()).thenReturn(true);
        when(auroraStateCache.getCurrentLevel()).thenReturn(AlertLevel.MODERATE);
        when(auroraStateCache.getLastTriggerKp()).thenReturn(5.0);
        when(auroraStateCache.getCachedScores()).thenReturn(List.of(score));
        when(weatherEnricher.fetchWeather(anyList(), any(ZonedDateTime.class)))
                .thenReturn(Map.of(1L, new AuroraWeatherEnricher.AuroraWeather(
                        40, 3.5, 4.2, 2)));

        AuroraTonightSummary summary = builder.buildAuroraTonight(List.of());

        assertThat(summary).isNotNull();
        assertThat(summary.alertLevel()).isEqualTo(AlertLevel.MODERATE);
        assertThat(summary.kp()).isEqualTo(5.0);
        assertThat(summary.clearLocationCount()).isEqualTo(1);
        assertThat(summary.regions()).hasSize(1);

        AuroraRegionSummary region = summary.regions().get(0);
        // The "of Y" denominator sums the region dark-sky totals (one region here).
        assertThat(summary.totalDarkSkyCount()).isEqualTo(region.totalDarkSkyLocations());
        assertThat(region.regionTemperatureCelsius()).isEqualTo(3.5);
        assertThat(region.regionWindSpeedMs()).isEqualTo(4.2);
        assertThat(region.regionWeatherCode()).isEqualTo(2);
        assertThat(region.locations().get(0).temperatureCelsius()).isEqualTo(3.5);
    }

    @Test
    @DisplayName("buildAuroraTonight gracefully handles weather enrichment failure")
    void tonightSummary_weatherEnrichmentFails() {
        stubGlossPassthrough();
        LocationEntity loc = location(1L, "Kielder", "Northumberland");
        AuroraForecastScore score = new AuroraForecastScore(
                loc, 4, AlertLevel.MODERATE, 40, "Active aurora", "Clear skies");
        when(auroraStateCache.isActive()).thenReturn(true);
        when(auroraStateCache.getCurrentLevel()).thenReturn(AlertLevel.MODERATE);
        when(auroraStateCache.getLastTriggerKp()).thenReturn(5.0);
        when(auroraStateCache.getCachedScores()).thenReturn(List.of(score));
        when(weatherEnricher.fetchWeather(anyList(), any(ZonedDateTime.class)))
                .thenThrow(new RuntimeException("Open-Meteo down"));

        AuroraTonightSummary summary = builder.buildAuroraTonight(List.of());

        assertThat(summary).isNotNull();
        assertThat(summary.regions()).hasSize(1);
        assertThat(summary.regions().get(0).regionTemperatureCelsius()).isNull();
    }

    @Test
    @DisplayName("buildAuroraTomorrow returns Quiet label when Kp < 3")
    void tomorrowQuiet() {
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        when(noaaSwpcClient.fetchKpForecast()).thenReturn(List.of(
                new KpForecast(now.plusHours(20), now.plusHours(23), 1.5)));
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue())
                .thenReturn(List.of());

        AuroraTomorrowSummary summary = builder.buildAuroraTomorrow(List.of());

        assertThat(summary).isNotNull();
        assertThat(summary.label()).isEqualTo("Quiet");
        assertThat(summary.peakKp()).isEqualTo(1.5);
        assertThat(summary.regions()).isNull();
    }

    @Test
    @DisplayName("buildAuroraTomorrow returns Worth watching label when Kp >= 4")
    void tomorrowWorthWatching() {
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        when(noaaSwpcClient.fetchKpForecast()).thenReturn(List.of(
                new KpForecast(now.plusHours(24), now.plusHours(27), 4.33)));
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue())
                .thenReturn(List.of());

        AuroraTomorrowSummary summary = builder.buildAuroraTomorrow(List.of());

        assertThat(summary).isNotNull();
        assertThat(summary.label()).isEqualTo("Worth watching");
    }

    @Test
    @DisplayName("buildAuroraTomorrow returns Potentially strong label when Kp >= 6")
    void tomorrowPotentiallyStrong() {
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        when(noaaSwpcClient.fetchKpForecast()).thenReturn(List.of(
                new KpForecast(now.plusHours(30), now.plusHours(33), 6.67)));
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue())
                .thenReturn(List.of());

        AuroraTomorrowSummary summary = builder.buildAuroraTomorrow(List.of());

        assertThat(summary).isNotNull();
        assertThat(summary.label()).isEqualTo("Potentially strong");
    }

    @Test
    @DisplayName("buildAuroraTomorrow returns null when forecast fetch throws")
    void tomorrowNull_onException() {
        when(noaaSwpcClient.fetchKpForecast())
                .thenThrow(new RuntimeException("NOAA unavailable"));

        assertThat(builder.buildAuroraTomorrow(List.of())).isNull();
    }

    @Test
    @DisplayName("buildAuroraTomorrow includes per-region weather and verdicts")
    void tomorrowWithRegions() {
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        when(noaaSwpcClient.fetchKpForecast()).thenReturn(List.of(
                new KpForecast(now.plusHours(24), now.plusHours(27), 5.0)));

        LocationEntity loc = location(2L, "Kielder", "Northumberland");
        loc.setBortleClass(3);
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue())
                .thenReturn(List.of(loc));
        when(weatherEnricher.fetchWeather(anyList(), any(ZonedDateTime.class)))
                .thenReturn(Map.of(2L, new AuroraWeatherEnricher.AuroraWeather(
                        30, 1.0, 3.0, 0)));

        AuroraTomorrowSummary summary = builder.buildAuroraTomorrow(List.of());

        assertThat(summary).isNotNull();
        assertThat(summary.regions()).hasSize(1);
        AuroraRegionSummary region = summary.regions().get(0);
        assertThat(region.regionName()).isEqualTo("Northumberland");
        assertThat(region.verdict()).isEqualTo("GO");
        assertThat(region.regionTemperatureCelsius()).isEqualTo(1.0);
    }

    @Test
    @DisplayName("buildAuroraTomorrow regions null when enrichment fails")
    void tomorrowRegionsNull_whenEnrichmentFails() {
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        when(noaaSwpcClient.fetchKpForecast()).thenReturn(List.of(
                new KpForecast(now.plusHours(24), now.plusHours(27), 5.0)));
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue())
                .thenThrow(new RuntimeException("DB error"));

        AuroraTomorrowSummary summary = builder.buildAuroraTomorrow(List.of());

        assertThat(summary).isNotNull();
        assertThat(summary.regions()).isNull();
    }

    @Test
    @DisplayName("buildAuroraTonight passes correct locations and midnight target to enricher")
    void tonightWeatherUseMidnightTarget() {
        stubGlossPassthrough();
        LocationEntity loc = location(1L, "Kielder", "Northumberland");
        AuroraForecastScore score = new AuroraForecastScore(
                loc, 4, AlertLevel.MODERATE, 40, "Active aurora", "Clear skies");
        when(auroraStateCache.isActive()).thenReturn(true);
        when(auroraStateCache.getCurrentLevel()).thenReturn(AlertLevel.MODERATE);
        when(auroraStateCache.getLastTriggerKp()).thenReturn(5.0);
        when(auroraStateCache.getCachedScores()).thenReturn(List.of(score));
        when(weatherEnricher.fetchWeather(anyList(), any(ZonedDateTime.class)))
                .thenReturn(Map.of());

        builder.buildAuroraTonight(List.of());

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<LocationEntity>> locCaptor = ArgumentCaptor.forClass(List.class);
        ArgumentCaptor<ZonedDateTime> timeCaptor = ArgumentCaptor.forClass(ZonedDateTime.class);
        verify(weatherEnricher).fetchWeather(locCaptor.capture(), timeCaptor.capture());

        assertThat(locCaptor.getValue()).hasSize(1);
        assertThat(locCaptor.getValue().get(0).getName()).isEqualTo("Kielder");
        ZonedDateTime targetHour = timeCaptor.getValue();
        assertThat(targetHour.getHour()).isZero();
        assertThat(targetHour.getMinute()).isZero();
    }

    @Test
    @DisplayName("buildAuroraTomorrow passes Bortle locations and midnight target to enricher")
    void tomorrowWeatherUsesMidnightTarget() {
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        when(noaaSwpcClient.fetchKpForecast()).thenReturn(List.of(
                new KpForecast(now.plusHours(24), now.plusHours(27), 5.0)));
        LocationEntity loc = location(2L, "Kielder", "Northumberland");
        loc.setBortleClass(3);
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue())
                .thenReturn(List.of(loc));
        when(weatherEnricher.fetchWeather(anyList(), any(ZonedDateTime.class)))
                .thenReturn(Map.of());

        builder.buildAuroraTomorrow(List.of());

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<LocationEntity>> locCaptor = ArgumentCaptor.forClass(List.class);
        ArgumentCaptor<ZonedDateTime> timeCaptor = ArgumentCaptor.forClass(ZonedDateTime.class);
        verify(weatherEnricher).fetchWeather(locCaptor.capture(), timeCaptor.capture());

        assertThat(locCaptor.getValue()).hasSize(1);
        assertThat(locCaptor.getValue().get(0).getName()).isEqualTo("Kielder");
        ZonedDateTime targetHour = timeCaptor.getValue();
        assertThat(targetHour.getHour()).isZero();
        assertThat(targetHour.getMinute()).isZero();
        assertThat(targetHour).isAfter(now);
    }

    // ── Clear decision comes from the score's NORTHERN transect, not the overhead point cloud ──

    @Test
    @DisplayName("Score transect cloud drives clear — overcast score stays overcast despite clear point weather")
    void tonightSummary_scoreTransectDrivesClear_overcast() {
        stubGlossPassthrough();
        LocationEntity loc = location(1L, "Bamburgh", "Northumberland");
        // The score's northern-transect cloud (95%) is what the triage used — overcast to the north.
        AuroraForecastScore score = new AuroraForecastScore(
                loc, 4, AlertLevel.MODERATE, 95, "Active aurora", "Overcast north");
        when(auroraStateCache.isActive()).thenReturn(true);
        when(auroraStateCache.getCurrentLevel()).thenReturn(AlertLevel.MODERATE);
        when(auroraStateCache.getLastTriggerKp()).thenReturn(5.0);
        when(auroraStateCache.getCachedScores()).thenReturn(List.of(score));
        // Point weather overhead looks clear (30%) — but that is not where the aurora is.
        when(weatherEnricher.fetchWeather(anyList(), any(ZonedDateTime.class)))
                .thenReturn(Map.of(1L, new AuroraWeatherEnricher.AuroraWeather(
                        30, 2.0, 15.0, 63)));

        AuroraTonightSummary summary = builder.buildAuroraTonight(List.of());

        assertThat(summary.clearLocationCount()).isZero();
        AuroraRegionSummary region = summary.regions().get(0);
        assertThat(region.verdict()).isEqualTo("STANDDOWN");
        assertThat(region.clearLocationCount()).isZero();
        assertThat(region.locations().get(0).clear()).isFalse();
        // Displayed cloud is the transect figure, not the overhead point cloud.
        assertThat(region.locations().get(0).cloudPercent()).isEqualTo(95);
    }

    @Test
    @DisplayName("Score transect cloud drives clear — clear score counts even if point weather looks overcast")
    void tonightSummary_scoreTransectDrivesClear_clear() {
        stubGlossPassthrough();
        LocationEntity loc = location(1L, "Kielder", "Northumberland");
        // Clear to the north (20% transect) — the direction that matters for aurora.
        AuroraForecastScore score = new AuroraForecastScore(
                loc, 3, AlertLevel.MODERATE, 20, "Active aurora", "Clear north");
        when(auroraStateCache.isActive()).thenReturn(true);
        when(auroraStateCache.getCurrentLevel()).thenReturn(AlertLevel.MODERATE);
        when(auroraStateCache.getLastTriggerKp()).thenReturn(5.0);
        when(auroraStateCache.getCachedScores()).thenReturn(List.of(score));
        // Overhead point cloud is high (90%) — ignored for the clear decision.
        when(weatherEnricher.fetchWeather(anyList(), any(ZonedDateTime.class)))
                .thenReturn(Map.of(1L, new AuroraWeatherEnricher.AuroraWeather(
                        90, 5.0, 3.0, 0)));

        AuroraTonightSummary summary = builder.buildAuroraTonight(List.of());

        assertThat(summary.clearLocationCount()).isEqualTo(1);
        AuroraRegionSummary region = summary.regions().get(0);
        assertThat(region.verdict()).isEqualTo("GO");
        assertThat(region.clearLocationCount()).isEqualTo(1);
        assertThat(region.locations().get(0).clear()).isTrue();
        assertThat(region.locations().get(0).cloudPercent()).isEqualTo(20);
    }

    @Test
    @DisplayName("Falls back to score cloud data when enricher has no data for a location")
    void tonightSummary_fallsBackToScoreWhenEnricherMissing() {
        stubGlossPassthrough();
        LocationEntity loc = location(1L, "Kielder", "Northumberland");
        AuroraForecastScore score = new AuroraForecastScore(
                loc, 4, AlertLevel.MODERATE, 40, "Active aurora", "Clear");
        when(auroraStateCache.isActive()).thenReturn(true);
        when(auroraStateCache.getCurrentLevel()).thenReturn(AlertLevel.MODERATE);
        when(auroraStateCache.getLastTriggerKp()).thenReturn(5.0);
        when(auroraStateCache.getCachedScores()).thenReturn(List.of(score));
        // Enricher returns empty map — no fresh weather available
        when(weatherEnricher.fetchWeather(anyList(), any(ZonedDateTime.class)))
                .thenReturn(Map.of());

        AuroraTonightSummary summary = builder.buildAuroraTonight(List.of());

        // Should fall back to score's 40% cloud (clear)
        assertThat(summary.clearLocationCount()).isEqualTo(1);
        assertThat(summary.regions().get(0).locations().get(0).cloudPercent()).isEqualTo(40);
        assertThat(summary.regions().get(0).locations().get(0).clear()).isTrue();
    }

    // ── Multi-region with mixed weather ──

    @Test
    @DisplayName("Multi-region: one GO one STANDDOWN — clearCount is regional total, not stale score total")
    void tonightSummary_multiRegion_mixedWeather() {
        stubGlossPassthrough();
        LocationEntity kielder = location(1L, "Kielder", "Northumberland");
        LocationEntity bamburgh = location(2L, "Bamburgh", "Northumberland");
        LocationEntity roseberry = location(3L, "Roseberry Topping", "North York Moors");

        // Transect scores: Northumberland clear to the north, North York Moors overcast north.
        AuroraForecastScore s1 = new AuroraForecastScore(
                kielder, 4, AlertLevel.MODERATE, 20, "Aurora", "Clear");
        AuroraForecastScore s2 = new AuroraForecastScore(
                bamburgh, 3, AlertLevel.MODERATE, 25, "Aurora", "Clear");
        AuroraForecastScore s3 = new AuroraForecastScore(
                roseberry, 3, AlertLevel.MODERATE, 85, "Aurora", "Overcast north");

        when(auroraStateCache.isActive()).thenReturn(true);
        when(auroraStateCache.getCurrentLevel()).thenReturn(AlertLevel.MODERATE);
        when(auroraStateCache.getLastTriggerKp()).thenReturn(5.5);
        when(auroraStateCache.getCachedScores()).thenReturn(List.of(s1, s2, s3));
        // Point weather supplies temp/wind/code only — its cloud does not affect the clear count.
        when(weatherEnricher.fetchWeather(anyList(), any(ZonedDateTime.class)))
                .thenReturn(Map.of(
                        1L, new AuroraWeatherEnricher.AuroraWeather(25, 3.0, 4.0, 0),
                        2L, new AuroraWeatherEnricher.AuroraWeather(30, 3.5, 5.0, 0),
                        3L, new AuroraWeatherEnricher.AuroraWeather(40, 4.0, 12.0, 61)));

        AuroraTonightSummary summary = builder.buildAuroraTonight(List.of());

        // Total: 2 clear (both in Northumberland) — driven by the transect scores.
        assertThat(summary.clearLocationCount()).isEqualTo(2);
        assertThat(summary.regions()).hasSize(2);

        AuroraRegionSummary northumberland = summary.regions().stream()
                .filter(r -> "Northumberland".equals(r.regionName())).findFirst().orElseThrow();
        assertThat(northumberland.verdict()).isEqualTo("GO");
        assertThat(northumberland.clearLocationCount()).isEqualTo(2);
        assertThat(northumberland.totalDarkSkyLocations()).isEqualTo(2);

        AuroraRegionSummary northYorkMoors = summary.regions().stream()
                .filter(r -> "North York Moors".equals(r.regionName())).findFirst().orElseThrow();
        assertThat(northYorkMoors.verdict()).isEqualTo("STANDDOWN");
        assertThat(northYorkMoors.clearLocationCount()).isZero();
        assertThat(northYorkMoors.locations().get(0).cloudPercent()).isEqualTo(85);
    }

    @Test
    @DisplayName("STANDDOWN verdict when every location in a region is overcast")
    void tonightSummary_allOvercast_standdown() {
        stubGlossPassthrough();
        LocationEntity loc1 = location(1L, "Bamburgh", "Northumberland");
        LocationEntity loc2 = location(2L, "Embleton", "Northumberland");

        // Both transect scores are overcast to the north.
        AuroraForecastScore s1 = new AuroraForecastScore(
                loc1, 3, AlertLevel.MODERATE, 92, "Aurora", "Overcast");
        AuroraForecastScore s2 = new AuroraForecastScore(
                loc2, 3, AlertLevel.MODERATE, 88, "Aurora", "Overcast");

        when(auroraStateCache.isActive()).thenReturn(true);
        when(auroraStateCache.getCurrentLevel()).thenReturn(AlertLevel.MODERATE);
        when(auroraStateCache.getLastTriggerKp()).thenReturn(5.0);
        when(auroraStateCache.getCachedScores()).thenReturn(List.of(s1, s2));
        when(weatherEnricher.fetchWeather(anyList(), any(ZonedDateTime.class)))
                .thenReturn(Map.of(
                        1L, new AuroraWeatherEnricher.AuroraWeather(50, 3.0, 18.0, 65),
                        2L, new AuroraWeatherEnricher.AuroraWeather(50, 3.5, 16.0, 63)));

        AuroraTonightSummary summary = builder.buildAuroraTonight(List.of());

        assertThat(summary.clearLocationCount()).isZero();
        AuroraRegionSummary region = summary.regions().get(0);
        assertThat(region.verdict()).isEqualTo("STANDDOWN");
        assertThat(region.clearLocationCount()).isZero();
        assertThat(region.locations()).allSatisfy(slot -> {
            assertThat(slot.clear()).isFalse();
            assertThat(slot.cloudPercent()).isGreaterThanOrEqualTo(75);
        });
    }

    @Test
    @DisplayName("Cloud threshold boundary: 74% is clear, 75% is not")
    void tonightSummary_cloudThresholdBoundary() {
        stubGlossPassthrough();
        LocationEntity clearLoc = location(1L, "Kielder", "Northumberland");
        LocationEntity borderLoc = location(2L, "Bamburgh", "Northumberland");

        // The 74/75 boundary lives on the score's transect cloud.
        AuroraForecastScore s1 = new AuroraForecastScore(
                clearLoc, 4, AlertLevel.MODERATE, 74, "Aurora", "Just clear");
        AuroraForecastScore s2 = new AuroraForecastScore(
                borderLoc, 3, AlertLevel.MODERATE, 75, "Aurora", "Just overcast");

        when(auroraStateCache.isActive()).thenReturn(true);
        when(auroraStateCache.getCurrentLevel()).thenReturn(AlertLevel.MODERATE);
        when(auroraStateCache.getLastTriggerKp()).thenReturn(5.0);
        when(auroraStateCache.getCachedScores()).thenReturn(List.of(s1, s2));
        when(weatherEnricher.fetchWeather(anyList(), any(ZonedDateTime.class)))
                .thenReturn(Map.of(
                        1L, new AuroraWeatherEnricher.AuroraWeather(50, 4.0, 3.0, 2),
                        2L, new AuroraWeatherEnricher.AuroraWeather(50, 4.0, 3.0, 3)));

        AuroraTonightSummary summary = builder.buildAuroraTonight(List.of());

        assertThat(summary.clearLocationCount()).isEqualTo(1);
        AuroraRegionSummary region = summary.regions().get(0);
        assertThat(region.clearLocationCount()).isEqualTo(1);
        assertThat(region.verdict()).isEqualTo("GO");
    }

    @Test
    @DisplayName("bestBortleClass reflects the darkest location in the region")
    void tonightSummary_bestBortleClass() {
        stubGlossPassthrough();
        LocationEntity dark = location(1L, "Kielder", "Northumberland");
        dark.setBortleClass(2);
        LocationEntity moderate = location(2L, "Bamburgh", "Northumberland");
        moderate.setBortleClass(4);

        AuroraForecastScore s1 = new AuroraForecastScore(
                dark, 4, AlertLevel.MODERATE, 30, "Aurora", "Clear");
        AuroraForecastScore s2 = new AuroraForecastScore(
                moderate, 3, AlertLevel.MODERATE, 40, "Aurora", "Clear");

        when(auroraStateCache.isActive()).thenReturn(true);
        when(auroraStateCache.getCurrentLevel()).thenReturn(AlertLevel.MODERATE);
        when(auroraStateCache.getLastTriggerKp()).thenReturn(5.0);
        when(auroraStateCache.getCachedScores()).thenReturn(List.of(s1, s2));
        when(weatherEnricher.fetchWeather(anyList(), any(ZonedDateTime.class)))
                .thenReturn(Map.of(
                        1L, new AuroraWeatherEnricher.AuroraWeather(30, 3.0, 4.0, 0),
                        2L, new AuroraWeatherEnricher.AuroraWeather(40, 4.0, 5.0, 0)));

        AuroraTonightSummary summary = builder.buildAuroraTonight(List.of());

        assertThat(summary.regions().get(0).bestBortleClass()).isEqualTo(2);
    }

    // ── Moon phase in tonight summary ──

    @Test
    @DisplayName("buildAuroraTonight populates moon phase, illumination, and transition fields")
    void tonightSummary_includesMoonData() {
        stubGlossPassthrough();
        LocationEntity loc = location(1L, "Kielder", "Northumberland");
        AuroraForecastScore score = new AuroraForecastScore(
                loc, 4, AlertLevel.MODERATE, 40, "Active aurora", "Clear skies");
        when(auroraStateCache.isActive()).thenReturn(true);
        when(auroraStateCache.getCurrentLevel()).thenReturn(AlertLevel.MODERATE);
        when(auroraStateCache.getLastTriggerKp()).thenReturn(5.0);
        when(auroraStateCache.getCachedScores()).thenReturn(List.of(score));
        when(weatherEnricher.fetchWeather(anyList(), any(ZonedDateTime.class)))
                .thenReturn(Map.of(1L, new AuroraWeatherEnricher.AuroraWeather(
                        40, 3.5, 4.2, 2)));
        // All hourly samples above horizon → MOONLIT_ALL_WINDOW
        when(lunarCalculator.calculate(any(ZonedDateTime.class), anyDouble(), anyDouble()))
                .thenReturn(new LunarPosition(
                        25.0, 180.0, 0.73, LunarPhase.WAXING_GIBBOUS, 384400));

        AuroraTonightSummary summary = builder.buildAuroraTonight(List.of());

        assertThat(summary.moonPhase()).isEqualTo("WAXING_GIBBOUS");
        assertThat(summary.moonIlluminationPct()).isEqualTo(73.0);
        assertThat(summary.moonAboveHorizon()).isTrue();
        assertThat(summary.windowQuality()).isEqualTo("MOONLIT_ALL_WINDOW");
        assertThat(summary.moonRiseTime()).isNull();
        assertThat(summary.moonSetTime()).isNull();
    }

    @Test
    @DisplayName("Good Friday scenario: moon rises mid-window → DARK_THEN_MOONLIT with rise time")
    void tonightSummary_moonRisesMidWindow_darkThenMoonlit() {
        stubGlossPassthrough();
        LocationEntity loc = location(1L, "Kielder", "Northumberland");
        AuroraForecastScore score = new AuroraForecastScore(
                loc, 4, AlertLevel.MODERATE, 30, "Active aurora", "Clear skies");
        when(auroraStateCache.isActive()).thenReturn(true);
        when(auroraStateCache.getCurrentLevel()).thenReturn(AlertLevel.MODERATE);
        when(auroraStateCache.getLastTriggerKp()).thenReturn(5.0);
        when(auroraStateCache.getCachedScores()).thenReturn(List.of(score));
        when(weatherEnricher.fetchWeather(anyList(), any(ZonedDateTime.class)))
                .thenReturn(Map.of(1L, new AuroraWeatherEnricher.AuroraWeather(
                        25, 3.0, 4.0, 0)));
        // Moon below horizon at dusk (21:00), rises at 23:00 UTC, above for rest of window
        when(lunarCalculator.calculate(any(ZonedDateTime.class), anyDouble(), anyDouble()))
                .thenAnswer(inv -> {
                    ZonedDateTime time = inv.getArgument(0);
                    int hour = time.getHour();
                    boolean above = hour >= 23 || hour < 6;
                    double alt = above ? 30.0 : -12.0;
                    return new LunarPosition(alt, 180.0, 0.82,
                            LunarPhase.WAXING_GIBBOUS, 384400);
                });

        AuroraTonightSummary summary = builder.buildAuroraTonight(List.of());

        // The whole point: user should see "go before 23:xx — moon rises then"
        assertThat(summary.windowQuality()).isEqualTo("DARK_THEN_MOONLIT");
        assertThat(summary.moonRiseTime()).isNotNull();
        assertThat(summary.moonSetTime()).isNull();
        assertThat(summary.moonAboveHorizon()).isFalse(); // backward-compat: moonUpAtStart
        assertThat(summary.moonPhase()).isEqualTo("WAXING_GIBBOUS");
        assertThat(summary.moonIlluminationPct()).isEqualTo(82.0);

        // Verify the gloss service also gets the transition data
        ArgumentCaptor<MoonTransitionData> moonCaptor =
                ArgumentCaptor.forClass(MoonTransitionData.class);
        verify(auroraGlossService).enrichGlosses(
                anyList(), moonCaptor.capture(), eq(AlertLevel.MODERATE), eq(5.0));
        MoonTransitionData glossMoon = moonCaptor.getValue();
        assertThat(glossMoon.windowQuality())
                .isEqualTo(MoonTransitionData.WindowQuality.DARK_THEN_MOONLIT);
        assertThat(glossMoon.moonRiseTime()).isNotNull();
        assertThat(glossMoon.moonUpAtStart()).isFalse();
        assertThat(glossMoon.moonUpAtEnd()).isTrue();
    }

    @Test
    @DisplayName("Moon sets mid-window → MOONLIT_THEN_DARK with set time on summary")
    void tonightSummary_moonSetsMidWindow_moonlitThenDark() {
        LocationEntity loc = location(1L, "Bamburgh", "Northumberland");
        AuroraForecastScore score = new AuroraForecastScore(
                loc, 3, AlertLevel.MODERATE, 30, "Active aurora", "Clear skies");
        when(auroraStateCache.isActive()).thenReturn(true);
        when(auroraStateCache.getCurrentLevel()).thenReturn(AlertLevel.MODERATE);
        when(auroraStateCache.getLastTriggerKp()).thenReturn(5.0);
        when(auroraStateCache.getCachedScores()).thenReturn(List.of(score));
        when(weatherEnricher.fetchWeather(anyList(), any(ZonedDateTime.class)))
                .thenReturn(Map.of(1L, new AuroraWeatherEnricher.AuroraWeather(
                        20, 2.0, 3.0, 0)));
        // Moon above at dusk (21:00), sets at 01:00 UTC, below for rest of window
        when(lunarCalculator.calculate(any(ZonedDateTime.class), anyDouble(), anyDouble()))
                .thenAnswer(inv -> {
                    ZonedDateTime time = inv.getArgument(0);
                    int hour = time.getHour();
                    boolean above = hour >= 21 || hour == 0;
                    double alt = above ? 20.0 : -15.0;
                    return new LunarPosition(alt, 220.0, 0.55,
                            LunarPhase.FIRST_QUARTER, 384400);
                });

        AuroraTonightSummary summary = builder.buildAuroraTonight(List.of());

        assertThat(summary.windowQuality()).isEqualTo("MOONLIT_THEN_DARK");
        assertThat(summary.moonSetTime()).isNotNull();
        assertThat(summary.moonRiseTime()).isNull();
        assertThat(summary.moonAboveHorizon()).isTrue(); // moonUpAtStart
        assertThat(summary.moonPhase()).isEqualTo("FIRST_QUARTER");
        assertThat(summary.moonIlluminationPct()).isCloseTo(55.0, org.assertj.core.data.Offset.offset(0.1));
    }

    @Test
    @DisplayName("Moon below all window → DARK_ALL_WINDOW, best conditions")
    void tonightSummary_moonBelowAllWindow_darkAllWindow() {
        LocationEntity loc = location(1L, "Kielder", "Northumberland");
        AuroraForecastScore score = new AuroraForecastScore(
                loc, 4, AlertLevel.MODERATE, 20, "Active aurora", "Clear skies");
        when(auroraStateCache.isActive()).thenReturn(true);
        when(auroraStateCache.getCurrentLevel()).thenReturn(AlertLevel.MODERATE);
        when(auroraStateCache.getLastTriggerKp()).thenReturn(5.0);
        when(auroraStateCache.getCachedScores()).thenReturn(List.of(score));
        when(weatherEnricher.fetchWeather(anyList(), any(ZonedDateTime.class)))
                .thenReturn(Map.of(1L, new AuroraWeatherEnricher.AuroraWeather(
                        20, 2.0, 3.0, 0)));
        // Moon below horizon all night
        when(lunarCalculator.calculate(any(ZonedDateTime.class), anyDouble(), anyDouble()))
                .thenReturn(new LunarPosition(
                        -20.0, 180.0, 0.05, LunarPhase.NEW_MOON, 384400));

        AuroraTonightSummary summary = builder.buildAuroraTonight(List.of());

        assertThat(summary.windowQuality()).isEqualTo("DARK_ALL_WINDOW");
        assertThat(summary.moonRiseTime()).isNull();
        assertThat(summary.moonSetTime()).isNull();
        assertThat(summary.moonAboveHorizon()).isFalse();
    }

    @Test
    @DisplayName("buildAuroraTonight has null moon fields when lunar calculator fails")
    void tonightSummary_lunarCalcFails_nullMoonFields() {
        LocationEntity loc = location(1L, "Kielder", "Northumberland");
        AuroraForecastScore score = new AuroraForecastScore(
                loc, 4, AlertLevel.MODERATE, 40, "Active aurora", "Clear skies");
        when(auroraStateCache.isActive()).thenReturn(true);
        when(auroraStateCache.getCurrentLevel()).thenReturn(AlertLevel.MODERATE);
        when(auroraStateCache.getLastTriggerKp()).thenReturn(5.0);
        when(auroraStateCache.getCachedScores()).thenReturn(List.of(score));
        when(weatherEnricher.fetchWeather(anyList(), any(ZonedDateTime.class)))
                .thenReturn(Map.of());
        when(lunarCalculator.calculate(any(ZonedDateTime.class), anyDouble(), anyDouble()))
                .thenThrow(new RuntimeException("Ephemeris error"));

        AuroraTonightSummary summary = builder.buildAuroraTonight(List.of());

        assertThat(summary).isNotNull();
        assertThat(summary.moonPhase()).isNull();
        assertThat(summary.moonIlluminationPct()).isNull();
        assertThat(summary.moonAboveHorizon()).isNull();
        assertThat(summary.windowQuality()).isNull();
        assertThat(summary.moonRiseTime()).isNull();
        assertThat(summary.moonSetTime()).isNull();
    }

    // ── Solar wind in tonight summary ──

    @Test
    @DisplayName("buildAuroraTonight populates solar wind speed from NOAA cached data")
    void tonightSummary_includesSolarWindSpeed() {
        LocationEntity loc = location(1L, "Kielder", "Northumberland");
        AuroraForecastScore score = new AuroraForecastScore(
                loc, 4, AlertLevel.MODERATE, 40, "Active aurora", "Clear skies");
        when(auroraStateCache.isActive()).thenReturn(true);
        when(auroraStateCache.getCurrentLevel()).thenReturn(AlertLevel.MODERATE);
        when(auroraStateCache.getLastTriggerKp()).thenReturn(5.0);
        when(auroraStateCache.getCachedScores()).thenReturn(List.of(score));
        when(weatherEnricher.fetchWeather(anyList(), any(ZonedDateTime.class)))
                .thenReturn(Map.of());
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        when(noaaSwpcClient.getCachedSolarWind()).thenReturn(List.of(
                new SolarWindReading(now.minusMinutes(10), -4.0, 450.0, 5.0),
                new SolarWindReading(now, -6.0, 520.0, 8.0)));

        AuroraTonightSummary summary = builder.buildAuroraTonight(List.of());

        // Should use the last reading's speed
        assertThat(summary.solarWindSpeedKmPerSec()).isEqualTo(520.0);
    }

    @Test
    @DisplayName("buildAuroraTonight has null solar wind when NOAA cache is empty")
    void tonightSummary_noSolarWindCache_null() {
        LocationEntity loc = location(1L, "Kielder", "Northumberland");
        AuroraForecastScore score = new AuroraForecastScore(
                loc, 4, AlertLevel.MODERATE, 40, "Active aurora", "Clear skies");
        when(auroraStateCache.isActive()).thenReturn(true);
        when(auroraStateCache.getCurrentLevel()).thenReturn(AlertLevel.MODERATE);
        when(auroraStateCache.getLastTriggerKp()).thenReturn(5.0);
        when(auroraStateCache.getCachedScores()).thenReturn(List.of(score));
        when(weatherEnricher.fetchWeather(anyList(), any(ZonedDateTime.class)))
                .thenReturn(Map.of());
        when(noaaSwpcClient.getCachedSolarWind()).thenReturn(null);

        AuroraTonightSummary summary = builder.buildAuroraTonight(List.of());

        assertThat(summary.solarWindSpeedKmPerSec()).isNull();
    }

    // ── Gloss service interaction ──

    @Test
    @DisplayName("buildAuroraTonight passes MoonTransitionData (not null) to gloss service")
    void tonightSummary_callsGlossServiceWithMoonTransitionData() {
        LocationEntity loc = location(1L, "Kielder", "Northumberland");
        AuroraForecastScore score = new AuroraForecastScore(
                loc, 4, AlertLevel.STRONG, 40, "Active aurora", "Clear skies");
        when(auroraStateCache.isActive()).thenReturn(true);
        when(auroraStateCache.getCurrentLevel()).thenReturn(AlertLevel.STRONG);
        when(auroraStateCache.getLastTriggerKp()).thenReturn(7.5);
        when(auroraStateCache.getCachedScores()).thenReturn(List.of(score));
        when(weatherEnricher.fetchWeather(anyList(), any(ZonedDateTime.class)))
                .thenReturn(Map.of(1L, new AuroraWeatherEnricher.AuroraWeather(
                        30, 3.5, 4.2, 0)));
        // All samples above → MOONLIT_ALL_WINDOW
        when(lunarCalculator.calculate(any(ZonedDateTime.class), anyDouble(), anyDouble()))
                .thenReturn(new LunarPosition(
                        25.0, 180.0, 0.73, LunarPhase.WAXING_GIBBOUS, 384400));

        builder.buildAuroraTonight(List.of());

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<AuroraRegionSummary>> regionsCaptor =
                ArgumentCaptor.forClass(List.class);
        ArgumentCaptor<MoonTransitionData> moonCaptor =
                ArgumentCaptor.forClass(MoonTransitionData.class);
        verify(auroraGlossService).enrichGlosses(
                regionsCaptor.capture(), moonCaptor.capture(),
                eq(AlertLevel.STRONG), eq(7.5));

        assertThat(regionsCaptor.getValue()).hasSize(1);
        assertThat(regionsCaptor.getValue().get(0).regionName()).isEqualTo("Northumberland");

        // Verify the gloss service received actual MoonTransitionData, not null
        MoonTransitionData moon = moonCaptor.getValue();
        assertThat(moon).isNotNull();
        assertThat(moon.phase()).isEqualTo(LunarPhase.WAXING_GIBBOUS);
        assertThat(moon.illuminationPct()).isEqualTo(73.0);
        assertThat(moon.windowQuality())
                .isEqualTo(MoonTransitionData.WindowQuality.MOONLIT_ALL_WINDOW);
    }

    @Test
    @DisplayName("buildAuroraTonight still returns summary when gloss service throws")
    void tonightSummary_glossServiceFails_summaryStillReturned() {
        LocationEntity loc = location(1L, "Kielder", "Northumberland");
        AuroraForecastScore score = new AuroraForecastScore(
                loc, 4, AlertLevel.MODERATE, 40, "Active aurora", "Clear skies");
        when(auroraStateCache.isActive()).thenReturn(true);
        when(auroraStateCache.getCurrentLevel()).thenReturn(AlertLevel.MODERATE);
        when(auroraStateCache.getLastTriggerKp()).thenReturn(5.0);
        when(auroraStateCache.getCachedScores()).thenReturn(List.of(score));
        when(weatherEnricher.fetchWeather(anyList(), any(ZonedDateTime.class)))
                .thenReturn(Map.of(1L, new AuroraWeatherEnricher.AuroraWeather(
                        30, 3.5, 4.2, 0)));
        when(auroraGlossService.enrichGlosses(anyList(), any(), any(), any()))
                .thenThrow(new RuntimeException("Gloss service down"));

        AuroraTonightSummary summary = builder.buildAuroraTonight(List.of());

        // The summary should still be returned — gloss failure must not break the briefing
        assertThat(summary).isNotNull();
        assertThat(summary.alertLevel()).isEqualTo(AlertLevel.MODERATE);
        assertThat(summary.regions()).hasSize(1);
    }

    @Test
    @DisplayName("buildAuroraTomorrow does not call gloss service (no active alert data)")
    void tomorrowSummary_noGlossCall() {
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        when(noaaSwpcClient.fetchKpForecast()).thenReturn(List.of(
                new KpForecast(now.plusHours(24), now.plusHours(27), 5.0)));
        LocationEntity loc = location(2L, "Kielder", "Northumberland");
        loc.setBortleClass(3);
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue())
                .thenReturn(List.of(loc));
        when(weatherEnricher.fetchWeather(anyList(), any(ZonedDateTime.class)))
                .thenReturn(Map.of(2L, new AuroraWeatherEnricher.AuroraWeather(
                        30, 1.0, 3.0, 0)));

        builder.buildAuroraTomorrow(List.of());

        verify(auroraGlossService, never()).enrichGlosses(anyList(), any(), any(), any());
    }

    // ── Moon phase in tomorrow summary ──

    @Test
    @DisplayName("buildAuroraTomorrow populates moonPhase and moonIlluminationPct")
    void tomorrowSummary_includesMoonData() {
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        when(noaaSwpcClient.fetchKpForecast()).thenReturn(List.of(
                new KpForecast(now.plusHours(24), now.plusHours(27), 5.0)));
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue())
                .thenReturn(List.of());
        when(lunarCalculator.calculate(any(ZonedDateTime.class), anyDouble(), anyDouble()))
                .thenReturn(new LunarPosition(
                        25.0, 180.0, 0.73, LunarPhase.WAXING_GIBBOUS, 384400));

        AuroraTomorrowSummary summary = builder.buildAuroraTomorrow(List.of());

        assertThat(summary).isNotNull();
        assertThat(summary.moonPhase()).isEqualTo("WAXING_GIBBOUS");
        assertThat(summary.moonIlluminationPct()).isEqualTo(73.0);
    }

    @Test
    @DisplayName("buildAuroraTomorrow moon phase name comes from LunarPhase enum — not hardcoded")
    void tomorrowSummary_moonPhaseReflectsActualPhase() {
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        when(noaaSwpcClient.fetchKpForecast()).thenReturn(List.of(
                new KpForecast(now.plusHours(24), now.plusHours(27), 5.0)));
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue())
                .thenReturn(List.of());
        when(lunarCalculator.calculate(any(ZonedDateTime.class), anyDouble(), anyDouble()))
                .thenReturn(new LunarPosition(
                        -10.0, 90.0, 0.02, LunarPhase.NEW_MOON, 356500));

        AuroraTomorrowSummary summary = builder.buildAuroraTomorrow(List.of());

        assertThat(summary.moonPhase()).isEqualTo("NEW_MOON");
        assertThat(summary.moonIlluminationPct()).isEqualTo(2.0);
    }

    @Test
    @DisplayName("buildAuroraTomorrow has null moon fields when lunar calculator fails")
    void tomorrowSummary_lunarCalcFails_nullMoonFields() {
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        when(noaaSwpcClient.fetchKpForecast()).thenReturn(List.of(
                new KpForecast(now.plusHours(24), now.plusHours(27), 4.5)));
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue())
                .thenReturn(List.of());
        when(lunarCalculator.calculate(any(ZonedDateTime.class), anyDouble(), anyDouble()))
                .thenThrow(new RuntimeException("Ephemeris error"));

        AuroraTomorrowSummary summary = builder.buildAuroraTomorrow(List.of());

        assertThat(summary).isNotNull();
        assertThat(summary.moonPhase()).isNull();
        assertThat(summary.moonIlluminationPct()).isNull();
        // Rest of summary unaffected
        assertThat(summary.peakKp()).isEqualTo(4.5);
        assertThat(summary.label()).isEqualTo("Worth watching");
    }

    @Test
    @DisplayName("buildAuroraTomorrowCached populates moon fields from cached lunar calc")
    void tomorrowSummaryCached_includesMoonData() {
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        when(noaaSwpcClient.getCachedKpForecast()).thenReturn(List.of(
                new KpForecast(now.plusHours(24), now.plusHours(27), 4.0)));
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue())
                .thenReturn(List.of());
        when(lunarCalculator.calculate(any(ZonedDateTime.class), anyDouble(), anyDouble()))
                .thenReturn(new LunarPosition(
                        15.0, 200.0, 0.55, LunarPhase.FIRST_QUARTER, 384400));

        AuroraTomorrowSummary summary = builder.buildAuroraTomorrowCached();

        assertThat(summary).isNotNull();
        assertThat(summary.moonPhase()).isEqualTo("FIRST_QUARTER");
        assertThat(summary.moonIlluminationPct()).isCloseTo(55.0,
                org.assertj.core.data.Offset.offset(0.1));
    }

    @Test
    @DisplayName("buildAuroraTomorrow calls lunarCalculator with Durham coordinates")
    void tomorrowSummary_callsLunarCalcWithDurhamCoords() {
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        when(noaaSwpcClient.fetchKpForecast()).thenReturn(List.of(
                new KpForecast(now.plusHours(24), now.plusHours(27), 5.0)));
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue())
                .thenReturn(List.of());
        when(lunarCalculator.calculate(any(ZonedDateTime.class), anyDouble(), anyDouble()))
                .thenReturn(new LunarPosition(
                        25.0, 180.0, 0.73, LunarPhase.WAXING_GIBBOUS, 384400));

        builder.buildAuroraTomorrow(List.of());

        // sampleWindow calls calculate() once per hour across the window —
        // verify every call used Durham coordinates, not some other location.
        ArgumentCaptor<Double> latCaptor = ArgumentCaptor.forClass(Double.class);
        ArgumentCaptor<Double> lonCaptor = ArgumentCaptor.forClass(Double.class);
        verify(lunarCalculator, org.mockito.Mockito.atLeastOnce()).calculate(
                any(ZonedDateTime.class), latCaptor.capture(), lonCaptor.capture());
        // Durham, UK — 54.776, -1.575
        assertThat(latCaptor.getAllValues())
                .allSatisfy(lat -> assertThat(lat).isCloseTo(54.776,
                        org.assertj.core.data.Offset.offset(0.01)));
        assertThat(lonCaptor.getAllValues())
                .allSatisfy(lon -> assertThat(lon).isCloseTo(-1.575,
                        org.assertj.core.data.Offset.offset(0.01)));
    }

    @Test
    @DisplayName("existing tomorrow tests have null moon when lunarCalculator not stubbed")
    void tomorrowQuiet_moonFieldsNullWhenCalcUnstubbed() {
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        when(noaaSwpcClient.fetchKpForecast()).thenReturn(List.of(
                new KpForecast(now.plusHours(20), now.plusHours(23), 1.5)));
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue())
                .thenReturn(List.of());
        // lunarCalculator not stubbed — returns null → NPE → caught → null moon

        AuroraTomorrowSummary summary = builder.buildAuroraTomorrow(List.of());

        assertThat(summary).isNotNull();
        assertThat(summary.moonPhase()).isNull();
        assertThat(summary.moonIlluminationPct()).isNull();
    }

    @Test
    @DisplayName("buildAuroraTomorrow moon fields independent of regions and Kp label")
    void tomorrowSummary_moonFieldsIndependentOfOtherFields() {
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        when(noaaSwpcClient.fetchKpForecast()).thenReturn(List.of(
                new KpForecast(now.plusHours(24), now.plusHours(27), 5.0)));
        LocationEntity loc = location(2L, "Kielder", "Northumberland");
        loc.setBortleClass(3);
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue())
                .thenReturn(List.of(loc));
        when(weatherEnricher.fetchWeather(anyList(), any(ZonedDateTime.class)))
                .thenReturn(Map.of(2L, new AuroraWeatherEnricher.AuroraWeather(
                        30, 1.0, 3.0, 0)));
        when(lunarCalculator.calculate(any(ZonedDateTime.class), anyDouble(), anyDouble()))
                .thenReturn(new LunarPosition(
                        -5.0, 150.0, 0.95, LunarPhase.FULL_MOON, 357000));

        AuroraTomorrowSummary summary = builder.buildAuroraTomorrow(List.of());

        // Moon fields populated alongside regions and Kp
        assertThat(summary.moonPhase()).isEqualTo("FULL_MOON");
        assertThat(summary.moonIlluminationPct()).isEqualTo(95.0);
        assertThat(summary.regions()).hasSize(1);
        assertThat(summary.label()).isEqualTo("Worth watching");
    }

    // ── Region naming, dark-sky counting, caches and guards ──

    /** A target hour of midnight UTC, the middle of the viewing window whichever side of 06:00 it is. */
    private static ZonedDateTime midnightUtc() {
        return org.mockito.ArgumentMatchers.argThat(t -> t != null
                && t.toLocalTime().equals(java.time.LocalTime.MIDNIGHT) && ZoneOffset.UTC.equals(t.getZone()));
    }

    private void stubTonightActive(AuroraForecastScore... scores) {
        when(auroraStateCache.isActive()).thenReturn(true);
        when(auroraStateCache.getCurrentLevel()).thenReturn(AlertLevel.MODERATE);
        when(auroraStateCache.getLastTriggerKp()).thenReturn(5.0);
        when(auroraStateCache.getCachedScores()).thenReturn(List.of(scores));
    }

    private void stubGlossPassthroughFor(ArgumentCaptor<List<AuroraRegionSummary>> regions) {
        when(auroraGlossService.enrichGlosses(regions.capture(), isNull(), eq(AlertLevel.MODERATE), eq(5.0)))
                .thenAnswer(invocation -> invocation.getArgument(0));
    }

    @Test
    @DisplayName("A location with no region is its own region, and with no Bortle class it is not a dark-sky site")
    void tonight_regionlessNonDarkSkyLocation_isItsOwnRegionWithNoVerdict() {
        LocationEntity loc = location(1L, "Roadside", null);
        loc.setBortleClass(null);
        AuroraForecastScore score = new AuroraForecastScore(
                loc, 4, AlertLevel.MODERATE, 40, "Active aurora", "Clear skies");
        stubTonightActive(score);
        ArgumentCaptor<List<AuroraRegionSummary>> regions = ArgumentCaptor.forClass(List.class);
        stubGlossPassthroughFor(regions);
        when(weatherEnricher.fetchWeather(eq(List.of(loc)), midnightUtc())).thenReturn(Map.of());

        AuroraTonightSummary summary = builder.buildAuroraTonight(List.of());

        assertThat(summary.regions()).hasSize(1);
        AuroraRegionSummary region = summary.regions().get(0);
        assertThat(region.regionName()).isEqualTo("Roadside");
        assertThat(region.verdict()).isNull();
        assertThat(region.totalDarkSkyLocations()).isZero();
        assertThat(region.clearLocationCount()).isZero();
        assertThat(region.bestBortleClass()).isNull();
        assertThat(summary.totalDarkSkyCount()).isZero();
    }

    @Test
    @DisplayName("The cached variant never fetches weather or asks for glosses, and reads an empty weather map")
    void tonightCached_neverFetchesAndNeverGlosses() {
        LocationEntity loc = location(1L, "Kielder", "Northumberland");
        stubTonightActive(new AuroraForecastScore(loc, 4, AlertLevel.MODERATE, 40, "Active aurora", "Clear"));

        AuroraTonightSummary summary = builder.buildAuroraTonightCached();

        assertThat(summary.regions()).hasSize(1);
        assertThat(summary.regions().get(0).regionTemperatureCelsius()).isNull();
        assertThat(summary.regions().get(0).locations().get(0).cloudPercent()).isEqualTo(40);
        verify(weatherEnricher, never()).fetchWeather(anyList(), any(ZonedDateTime.class));
        verify(auroraGlossService, never()).enrichGlosses(anyList(), any(), any(), any());
    }

    @Test
    @DisplayName("Tonight's weather is fetched once and then served from its five-minute cache, fetching or not")
    void tonight_weatherIsCachedBetweenCalls() {
        LocationEntity loc = location(1L, "Kielder", "Northumberland");
        stubTonightActive(new AuroraForecastScore(loc, 4, AlertLevel.MODERATE, 40, "Active aurora", "Clear"));
        ArgumentCaptor<List<AuroraRegionSummary>> regions = ArgumentCaptor.forClass(List.class);
        stubGlossPassthroughFor(regions);
        when(weatherEnricher.fetchWeather(eq(List.of(loc)), midnightUtc()))
                .thenReturn(Map.of(1L, new AuroraWeatherEnricher.AuroraWeather(40, 3.5, 4.2, 2)));

        AuroraTonightSummary first = builder.buildAuroraTonight(List.of());
        AuroraTonightSummary second = builder.buildAuroraTonight(List.of());
        AuroraTonightSummary cachedOnly = builder.buildAuroraTonightCached();

        verify(weatherEnricher, org.mockito.Mockito.times(1)).fetchWeather(eq(List.of(loc)), midnightUtc());
        assertThat(first.regions().get(0).regionTemperatureCelsius()).isEqualTo(3.5);
        assertThat(second.regions().get(0).regionTemperatureCelsius()).isEqualTo(3.5);
        assertThat(cachedOnly.regions().get(0).regionTemperatureCelsius()).isEqualTo(3.5);
    }

    @Test
    @DisplayName("A solar wind reading of zero speed is no reading")
    void tonight_zeroSolarWindSpeed_isNull() {
        LocationEntity loc = location(1L, "Kielder", "Northumberland");
        stubTonightActive(new AuroraForecastScore(loc, 4, AlertLevel.MODERATE, 40, "Active aurora", "Clear"));
        ArgumentCaptor<List<AuroraRegionSummary>> regions = ArgumentCaptor.forClass(List.class);
        stubGlossPassthroughFor(regions);
        when(weatherEnricher.fetchWeather(eq(List.of(loc)), midnightUtc())).thenReturn(Map.of());
        when(noaaSwpcClient.getCachedSolarWind()).thenReturn(List.of(
                new SolarWindReading(ZonedDateTime.now(ZoneOffset.UTC), -2.0, 0.0, 3.0)));

        assertThat(builder.buildAuroraTonight(List.of()).solarWindSpeedKmPerSec()).isNull();
    }

    @Test
    @DisplayName("A failure reading the aurora state gives no tonight summary rather than an exception")
    void tonight_stateReadFails_givesNull() {
        when(auroraStateCache.isActive()).thenReturn(true);
        when(auroraStateCache.getCurrentLevel()).thenThrow(new IllegalStateException("cache corrupt"));

        assertThat(builder.buildAuroraTonight(List.of())).isNull();
    }

    @Test
    @DisplayName("A null or empty Kp forecast gives no tomorrow summary")
    void tomorrow_nullOrEmptyForecast_givesNull() {
        when(noaaSwpcClient.fetchKpForecast()).thenReturn(null);
        assertThat(builder.buildAuroraTomorrow(List.of())).isNull();

        when(noaaSwpcClient.fetchKpForecast()).thenReturn(List.of());
        assertThat(builder.buildAuroraTomorrow(List.of())).isNull();
    }

    @Test
    @DisplayName("Forecast slots wholly before or after the 20h-to-48h window do not count toward the peak")
    void tomorrow_slotsOutsideTheWindow_areIgnored() {
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        when(noaaSwpcClient.fetchKpForecast()).thenReturn(List.of(
                new KpForecast(now.plusHours(1), now.plusHours(4), 8.0),
                new KpForecast(now.plusHours(60), now.plusHours(63), 9.0),
                new KpForecast(now.plusHours(24), now.plusHours(27), 2.0)));
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue()).thenReturn(List.of());

        AuroraTomorrowSummary summary = builder.buildAuroraTomorrow(List.of());

        assertThat(summary.peakKp()).isEqualTo(2.0);
        assertThat(summary.label()).isEqualTo("Quiet");
    }

    @Test
    @DisplayName("Tomorrow's cached variant reads the cached Kp forecast and never fetches weather")
    void tomorrowCached_neverFetches_andDefaultsUnknownCloudToFifty() {
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        when(noaaSwpcClient.getCachedKpForecast()).thenReturn(List.of(
                new KpForecast(now.plusHours(24), now.plusHours(27), 5.0)));
        LocationEntity loc = location(2L, "Roadside", null);
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue()).thenReturn(List.of(loc));

        AuroraTomorrowSummary summary = builder.buildAuroraTomorrowCached();

        assertThat(summary.regions()).hasSize(1);
        AuroraRegionSummary region = summary.regions().get(0);
        assertThat(region.regionName()).as("a regionless location is its own region").isEqualTo("Roadside");
        assertThat(region.locations().get(0).cloudPercent()).isEqualTo(50);
        assertThat(region.verdict()).isEqualTo("GO");
        verify(noaaSwpcClient, never()).fetchKpForecast();
        verify(weatherEnricher, never()).fetchWeather(anyList(), any(ZonedDateTime.class));
    }

    @Test
    @DisplayName("Tomorrow's weather is fetched once and then served from its cache; overcast reads STANDDOWN")
    void tomorrow_weatherIsCached_andOvercastIsStanddown() {
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        when(noaaSwpcClient.fetchKpForecast()).thenReturn(List.of(
                new KpForecast(now.plusHours(24), now.plusHours(27), 5.0)));
        LocationEntity loc = location(2L, "Kielder", "Northumberland");
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue()).thenReturn(List.of(loc));
        when(weatherEnricher.fetchWeather(eq(List.of(loc)), midnightUtc()))
                .thenReturn(Map.of(2L, new AuroraWeatherEnricher.AuroraWeather(100, 1.0, 3.0, 3)));

        AuroraTomorrowSummary first = builder.buildAuroraTomorrow(List.of());
        AuroraTomorrowSummary second = builder.buildAuroraTomorrow(List.of());

        verify(weatherEnricher, org.mockito.Mockito.times(1)).fetchWeather(eq(List.of(loc)), midnightUtc());
        assertThat(first.regions().get(0).verdict()).isEqualTo("STANDDOWN");
        assertThat(second.regions().get(0).verdict()).isEqualTo("STANDDOWN");
        assertThat(second.regions().get(0).clearLocationCount()).isZero();
    }

    // ── The dark window and target hour follow the UTC hour: before and after 06:00 ──

    private static final double DURHAM_LAT = 54.776;
    private static final double DURHAM_LON = -1.575;

    private static ZonedDateTime utc(int month, int day, int hour) {
        return ZonedDateTime.of(2026, month, day, hour, 0, 0, 0, ZoneOffset.UTC);
    }

    /** Pins {@code ZonedDateTime.now(UTC)} to the given instant for the calling thread only. */
    private static org.mockito.MockedStatic<ZonedDateTime> pinNow(ZonedDateTime fixed) {
        org.mockito.MockedStatic<ZonedDateTime> pinned =
                org.mockito.Mockito.mockStatic(ZonedDateTime.class, org.mockito.Mockito.CALLS_REAL_METHODS);
        pinned.when(() -> ZonedDateTime.now(ZoneOffset.UTC)).thenReturn(fixed);
        return pinned;
    }

    private static LunarPosition moonUp() {
        return new LunarPosition(25.0, 180.0, 0.73, LunarPhase.WAXING_GIBBOUS, 384400);
    }

    private void assertSampledWindow(ArgumentCaptor<ZonedDateTime> sampled, ZonedDateTime dusk, ZonedDateTime dawn) {
        List<ZonedDateTime> times = sampled.getAllValues();
        assertThat(times.get(0)).as("first sample is dusk").isEqualTo(dusk);
        assertThat(times.get(times.size() - 1)).as("last sample is dawn").isEqualTo(dawn);
        assertThat(times).hasSize(8);
    }

    private void tonightAt(ZonedDateTime now, ZonedDateTime expectedDusk, ZonedDateTime expectedDawn,
            ZonedDateTime expectedWeatherTarget) {
        LocationEntity loc = location(1L, "Kielder", "Northumberland");
        stubTonightActive(new AuroraForecastScore(loc, 4, AlertLevel.MODERATE, 40, "Active aurora", "Clear"));
        ArgumentCaptor<List<AuroraRegionSummary>> regions = ArgumentCaptor.forClass(List.class);
        ArgumentCaptor<MoonTransitionData> moon = ArgumentCaptor.forClass(MoonTransitionData.class);
        when(auroraGlossService.enrichGlosses(regions.capture(), moon.capture(),
                eq(AlertLevel.MODERATE), eq(5.0))).thenAnswer(invocation -> invocation.getArgument(0));
        when(weatherEnricher.fetchWeather(eq(List.of(loc)), eq(expectedWeatherTarget))).thenReturn(Map.of());
        ArgumentCaptor<ZonedDateTime> sampled = ArgumentCaptor.forClass(ZonedDateTime.class);
        when(lunarCalculator.calculate(sampled.capture(), eq(DURHAM_LAT), eq(DURHAM_LON))).thenReturn(moonUp());

        AuroraTonightSummary summary;
        try (org.mockito.MockedStatic<ZonedDateTime> pinned = pinNow(now)) {
            summary = builder.buildAuroraTonight(List.of());
        }

        assertThat(summary.moonPhase()).isEqualTo("WAXING_GIBBOUS");
        assertThat(moon.getValue().phase()).isEqualTo(LunarPhase.WAXING_GIBBOUS);
        assertSampledWindow(sampled, expectedDusk, expectedDawn);
    }

    @Test
    @DisplayName("Before 06:00 UTC tonight's dark window is last evening to this morning, weather at today's midnight")
    void tonight_beforeSixUtc_windowIsLastEveningToThisMorning() {
        tonightAt(utc(3, 10, 3), utc(3, 9, 21), utc(3, 10, 4), utc(3, 10, 0));
    }

    @Test
    @DisplayName("From 06:00 UTC tonight's window is this evening to tomorrow morning, weather at tomorrow midnight")
    void tonight_fromSixUtc_windowIsThisEveningToTomorrowMorning() {
        tonightAt(utc(3, 10, 15), utc(3, 10, 21), utc(3, 11, 4), utc(3, 11, 0));
    }

    private void tomorrowAt(ZonedDateTime now, ZonedDateTime expectedDusk, ZonedDateTime expectedDawn,
            ZonedDateTime expectedWeatherTarget) {
        when(noaaSwpcClient.fetchKpForecast()).thenReturn(List.of(
                new KpForecast(now.plusHours(24), now.plusHours(27), 5.0)));
        LocationEntity loc = location(2L, "Kielder", "Northumberland");
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue()).thenReturn(List.of(loc));
        when(weatherEnricher.fetchWeather(eq(List.of(loc)), eq(expectedWeatherTarget))).thenReturn(Map.of());
        ArgumentCaptor<ZonedDateTime> sampled = ArgumentCaptor.forClass(ZonedDateTime.class);
        when(lunarCalculator.calculate(sampled.capture(), eq(DURHAM_LAT), eq(DURHAM_LON))).thenReturn(moonUp());

        AuroraTomorrowSummary summary;
        try (org.mockito.MockedStatic<ZonedDateTime> pinned = pinNow(now)) {
            summary = builder.buildAuroraTomorrow(List.of());
        }

        assertThat(summary.moonPhase()).isEqualTo("WAXING_GIBBOUS");
        assertSampledWindow(sampled, expectedDusk, expectedDawn);
    }

    @Test
    @DisplayName("Before 06:00 UTC tomorrow night is tonight's evening window, weather at tomorrow's midnight")
    void tomorrow_beforeSixUtc_windowIsTonightEvening() {
        tomorrowAt(utc(3, 10, 3), utc(3, 10, 21), utc(3, 11, 4), utc(3, 11, 0));
    }

    @Test
    @DisplayName("From 06:00 UTC tomorrow night is the evening after next, weather at the midnight after that")
    void tomorrow_fromSixUtc_windowIsTheEveningAfterNext() {
        tomorrowAt(utc(3, 10, 15), utc(3, 11, 21), utc(3, 12, 4), utc(3, 12, 0));
    }

    private static LocationEntity location(Long id, String name, String regionName) {
        RegionEntity region = regionName != null
                ? RegionEntity.builder().name(regionName).build() : null;
        return LocationEntity.builder()
                .id(id).name(name).lat(55.0).lon(-1.5)
                .locationType(Set.of(LocationType.LANDSCAPE))
                .tideType(Set.of())
                .solarEventType(Set.of())
                .bortleClass(3)
                .region(region)
                .enabled(true)
                .createdAt(LocalDateTime.now())
                .build();
    }
}
