package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.client.NoaaSwpcClient;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import com.gregochr.goldenhour.model.AuroraLocationSlot;
import com.gregochr.goldenhour.model.AuroraRegionSummary;
import com.gregochr.goldenhour.model.AuroraTonightSummary;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.aurora.AuroraStateCache;
import com.gregochr.goldenhour.service.evaluation.AuroraGlossService;
import com.gregochr.solarutils.LunarCalculator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.MockedStatic;
import org.mockito.Mockito;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Tests for the named steps of tonight's summary in {@link BriefingAuroraSummaryBuilder}.
 */
@ExtendWith(MockitoExtension.class)
class BriefingAuroraSummaryBuilderStepsTest {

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

    private static final ZonedDateTime NOW = ZonedDateTime.of(2026, 3, 10, 15, 0, 0, 0, ZoneOffset.UTC);
    /** From 06:00 UTC the weather target is the next day's midnight. */
    private static final ZonedDateTime WEATHER_TARGET = ZonedDateTime.of(2026, 3, 11, 0, 0, 0, 0, ZoneOffset.UTC);
    private static final ZonedDateTime DUSK = ZonedDateTime.of(2026, 3, 10, 21, 0, 0, 0, ZoneOffset.UTC);

    private LocationEntity loc;

    private final AuroraRegionSummary plain = new AuroraRegionSummary("Northumberland", "GO", 1, 1, 3,
            List.of(new AuroraLocationSlot("Kielder", 3, true, 40, 3.5, 4.2, 2)), 3.5, 4.2, 2, null, null);

    @BeforeEach
    void setUp() {
        builder = new BriefingAuroraSummaryBuilder(
                auroraStateCache, noaaSwpcClient, weatherEnricher, locationRepository,
                lunarCalculator, auroraGlossService);
        loc = location(1L, "Kielder", "Northumberland");
        when(auroraStateCache.isActive()).thenReturn(true);
        when(auroraStateCache.getCurrentLevel()).thenReturn(AlertLevel.MODERATE);
        when(auroraStateCache.getLastTriggerKp()).thenReturn(5.0);
        when(auroraStateCache.getCachedScores()).thenReturn(List.of(new AuroraForecastScore(
                loc, 4, AlertLevel.MODERATE, 40, "Active aurora", "Clear skies")));
    }

    private void stubWeather() {
        when(weatherEnricher.fetchWeather(eq(List.of(loc)), eq(WEATHER_TARGET)))
                .thenReturn(Map.of(1L, new AuroraWeatherEnricher.AuroraWeather(40, 3.5, 4.2, 2)));
    }

    /**
     * Gives tonight's summary no moon data. The only route to a null moon is the calculator's own
     * catch: the first dusk sample throws and MoonTransitionCalculator logs a WARN and returns null.
     */
    private void stubNoMoon() {
        when(lunarCalculator.calculate(eq(DUSK), eq(54.776), eq(-1.575)))
                .thenThrow(new IllegalStateException("no lunar data"));
    }

    /** Builds tonight's uncached summary with the clock pinned to 15:00 UTC on 10 March 2026. */
    private AuroraTonightSummary tonight() {
        try (MockedStatic<ZonedDateTime> pinned = Mockito.mockStatic(ZonedDateTime.class,
                Mockito.CALLS_REAL_METHODS)) {
            pinned.when(() -> ZonedDateTime.now(ZoneOffset.UTC)).thenReturn(NOW);
            return builder.buildAuroraTonight(List.of());
        }
    }

    @Test
    @DisplayName("The gloss step's regions replace the plain regions in the summary")
    void glossStep_enrichedRegionsReplacePlainOnes() {
        stubWeather();
        stubNoMoon();
        AuroraRegionSummary glossed = new AuroraRegionSummary("Northumberland", "GO", 1, 1, 3,
                List.of(), 3.5, 4.2, 2, "Headline", "Detail");
        when(auroraGlossService.enrichGlosses(eq(List.of(plain)), isNull(), eq(AlertLevel.MODERATE), eq(5.0)))
                .thenReturn(List.of(glossed));

        AuroraTonightSummary summary = tonight();

        assertThat(summary.regions()).containsExactly(glossed);
        assertThat(summary.regions().get(0).glossHeadline()).isEqualTo("Headline");
    }

    @Test
    @DisplayName("A failing gloss step keeps the plain regions, with no glosses and their counts intact")
    void glossStep_failureKeepsPlainRegions() {
        stubWeather();
        stubNoMoon();
        when(auroraGlossService.enrichGlosses(eq(List.of(plain)), isNull(), eq(AlertLevel.MODERATE), eq(5.0)))
                .thenThrow(new IllegalStateException("down"));

        AuroraTonightSummary summary = tonight();

        assertThat(summary.regions()).containsExactly(plain);
        assertThat(summary.clearLocationCount()).isEqualTo(1);
        assertThat(summary.totalDarkSkyCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("The cached path never calls the gloss step")
    void glossStep_notCalledOnCachedPath() {
        AuroraTonightSummary summary = builder.buildAuroraTonightCached();

        assertThat(summary.regions()).hasSize(1);
        assertThat(summary.regions().get(0).glossHeadline()).isNull();
        verifyNoInteractions(auroraGlossService);
    }

    @Test
    @DisplayName("With no moon data the summary's moon fields are all null")
    void summaryStep_noMoon_nullMoonFields() {
        stubWeather();
        stubNoMoon();
        when(auroraGlossService.enrichGlosses(eq(List.of(plain)), isNull(), eq(AlertLevel.MODERATE), eq(5.0)))
                .thenReturn(List.of(plain));

        AuroraTonightSummary summary = tonight();

        assertThat(summary.moonPhase()).isNull();
        assertThat(summary.moonIlluminationPct()).isNull();
        assertThat(summary.moonAboveHorizon()).isNull();
        assertThat(summary.windowQuality()).isNull();
        assertThat(summary.moonRiseTime()).isNull();
        assertThat(summary.moonSetTime()).isNull();
        assertThat(summary.alertLevel()).isEqualTo(AlertLevel.MODERATE);
        assertThat(summary.kp()).isEqualTo(5.0);
    }

    private static LocationEntity location(Long id, String name, String regionName) {
        return LocationEntity.builder()
                .id(id).name(name).lat(55.0).lon(-1.5)
                .locationType(Set.of(LocationType.LANDSCAPE))
                .tideType(Set.of())
                .solarEventType(Set.of())
                .bortleClass(3)
                .region(RegionEntity.builder().name(regionName).build())
                .enabled(true)
                .createdAt(LocalDateTime.now())
                .build();
    }
}
