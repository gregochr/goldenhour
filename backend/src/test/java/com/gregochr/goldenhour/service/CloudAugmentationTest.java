package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CloudApproachData;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.DirectionalCloudData;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.model.WeatherData;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDateTime;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Pins {@link CloudAugmentation}: the cache or live choice for each fetch, the exact arguments, and the null and
 * empty branches.
 */
@ExtendWith(MockitoExtension.class)
class CloudAugmentationTest {

    private static final LocalDateTime EVENT = LocalDateTime.of(2026, 6, 21, 20, 47);
    private static final LocalDateTime NOW = LocalDateTime.of(2026, 6, 20, 9, 0);

    @Mock
    private OpenMeteoService openMeteoService;
    @Mock
    private JobRunEntity jobRun;
    @Mock
    private DirectionalCloudData directional;
    @Mock
    private CloudApproachData approach;

    private CloudAugmentation augmentation() {
        return new CloudAugmentation(openMeteoService);
    }

    private static AtmosphericData base() {
        return TestAtmosphericData.builder().targetType(TargetType.SUNSET)
                .windSpeed(new java.math.BigDecimal("3.50")).windDirection(225).build();
    }

    private static CloudPointCache populatedCache() {
        return new CloudPointCache(Map.of("54.5,-1.5", new OpenMeteoForecastResponse()));
    }

    // ------------------------------------------------------------------ directional

    @Test
    @DisplayName("directional with no cache fetches live and attaches the result")
    void directionalNoCacheFetchesLive() {
        when(openMeteoService.fetchDirectionalCloudData(54.5, -1.5, 270, EVENT, TargetType.SUNSET, jobRun))
                .thenReturn(directional);

        AtmosphericData result = augmentation().withDirectionalCloud(base(), 54.5, -1.5, 270, EVENT, jobRun, null);

        assertThat(result.directionalCloud()).isSameAs(directional);
    }

    @Test
    @DisplayName("directional with an empty cache fetches live, not from the cache")
    void directionalEmptyCacheFetchesLive() {
        when(openMeteoService.fetchDirectionalCloudData(54.5, -1.5, 270, EVENT, TargetType.SUNSET, null))
                .thenReturn(directional);

        AtmosphericData result = augmentation().withDirectionalCloud(base(), 54.5, -1.5, 270, EVENT, null,
                new CloudPointCache(Map.of()));

        assertThat(result.directionalCloud()).isSameAs(directional);
    }

    @Test
    @DisplayName("directional with a populated cache reads the cache and never the live fetch")
    void directionalPopulatedCacheReadsTheCache() {
        CloudPointCache cache = populatedCache();
        when(openMeteoService.fetchDirectionalCloudDataFromCache(54.5, -1.5, 270, EVENT, TargetType.SUNSET, cache))
                .thenReturn(directional);

        AtmosphericData result = augmentation().withDirectionalCloud(base(), 54.5, -1.5, 270, EVENT, jobRun, cache);

        assertThat(result.directionalCloud()).isSameAs(directional);
        verifyNoMoreInteractions(openMeteoService);
    }

    @Test
    @DisplayName("directional returns the same data when nothing came back")
    void directionalNullResultReturnsBase() {
        AtmosphericData base = base();
        when(openMeteoService.fetchDirectionalCloudData(54.5, -1.5, 270, EVENT, TargetType.SUNSET, jobRun))
                .thenReturn(null);

        assertThat(augmentation().withDirectionalCloud(base, 54.5, -1.5, 270, EVENT, jobRun, null)).isSameAs(base);
    }

    // ------------------------------------------------------------------ approach

    private static ForecastDataAugmentor.SolarPoint point() {
        return new ForecastDataAugmentor.SolarPoint(54.5, -1.5, 270, EVENT);
    }

    @Test
    @DisplayName("approach with no weather returns the data untouched and calls nothing")
    void approachNoWeatherIsUntouched() {
        AtmosphericData noWeather = new AtmosphericData("X", EVENT, TargetType.SUNSET, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null, null, null, null);

        assertThat(augmentation().withCloudApproach(noWeather, point(), NOW, jobRun, null)).isSameAs(noWeather);
        verifyNoInteractions(openMeteoService);
    }

    @Test
    @DisplayName("approach with no cache fetches live with the wind from the data's weather")
    void approachNoCacheFetchesLive() {
        when(openMeteoService.fetchCloudApproachData(new DirectionalCloudFetcher.ApproachQuery(54.5, -1.5, 270,
                EVENT, NOW, TargetType.SUNSET, 225, 3.5), jobRun)).thenReturn(approach);

        AtmosphericData result = augmentation().withCloudApproach(base(), point(), NOW, jobRun, null);

        assertThat(result.cloudApproach()).isSameAs(approach);
    }

    @Test
    @DisplayName("approach with an empty cache fetches live")
    void approachEmptyCacheFetchesLive() {
        when(openMeteoService.fetchCloudApproachData(new DirectionalCloudFetcher.ApproachQuery(54.5, -1.5, 270,
                EVENT, NOW, TargetType.SUNSET, 225, 3.5), null)).thenReturn(approach);

        AtmosphericData result = augmentation().withCloudApproach(base(), point(), NOW, null,
                new CloudPointCache(Map.of()));

        assertThat(result.cloudApproach()).isSameAs(approach);
    }

    @Test
    @DisplayName("approach with a populated cache reads the cache and never the live fetch")
    void approachPopulatedCacheReadsTheCache() {
        CloudPointCache cache = populatedCache();
        when(openMeteoService.fetchCloudApproachDataFromCache(new DirectionalCloudFetcher.ApproachQuery(54.5,
                -1.5, 270, EVENT, NOW, TargetType.SUNSET, 225, 3.5), cache)).thenReturn(approach);

        AtmosphericData result = augmentation().withCloudApproach(base(), point(), NOW, jobRun, cache);

        assertThat(result.cloudApproach()).isSameAs(approach);
        verifyNoMoreInteractions(openMeteoService);
    }

    @Test
    @DisplayName("approach returns the same data when nothing came back")
    void approachNullResultReturnsBase() {
        AtmosphericData base = base();
        when(openMeteoService.fetchCloudApproachData(new DirectionalCloudFetcher.ApproachQuery(54.5, -1.5, 270,
                EVENT, NOW, TargetType.SUNSET, 225, 3.5), jobRun)).thenReturn(null);

        assertThat(augmentation().withCloudApproach(base, point(), NOW, jobRun, null)).isSameAs(base);
    }

    @Test
    @DisplayName("approach with a missing wind speed throws the unboxing NPE rather than guessing a speed")
    void approachMissingWindSpeedThrows() {
        WeatherData w = base().weather();
        WeatherData noSpeedWeather = new WeatherData(w.visibilityMetres(), null, w.windDirectionDegrees(),
                w.precipitationMm(), w.humidityPercent(), w.weatherCode(), w.shortwaveRadiationWm2(),
                w.dewPointCelsius(), w.pressureHpa(), w.snowfallCm(), w.snowDepthMetres(),
                w.freezingLevelMetres(), w.temperature925hPaCelsius(), w.temperature850hPaCelsius(),
                w.precedingPrecipitationMm());
        AtmosphericData noSpeed = new AtmosphericData("X", EVENT, TargetType.SUNSET, null, noSpeedWeather, null,
                null, null, null, null, null, null, null, null, null, null, null, null, null, null);

        assertThatThrownBy(() -> augmentation().withCloudApproach(noSpeed, point(), NOW, jobRun, null))
                .isInstanceOf(NullPointerException.class);
    }
}
