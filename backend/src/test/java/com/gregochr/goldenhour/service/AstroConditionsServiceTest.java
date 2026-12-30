package com.gregochr.goldenhour.service;

import java.util.Arrays;
import com.gregochr.goldenhour.entity.AstroConditionsEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.repository.AstroConditionsRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.AstroConditionsService.CloudResult;
import com.gregochr.goldenhour.service.AstroConditionsService.MoonResult;
import com.gregochr.goldenhour.service.AstroConditionsService.NightHour;
import com.gregochr.goldenhour.service.AstroConditionsService.NightWindow;
import com.gregochr.goldenhour.service.AstroConditionsService.VisibilityResult;
import com.gregochr.solarutils.LunarCalculator;
import com.gregochr.solarutils.LunarPhase;
import com.gregochr.solarutils.LunarPosition;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;

import static org.mockito.ArgumentMatchers.argThat;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyDouble;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link AstroConditionsService}.
 */
@ExtendWith(MockitoExtension.class)
class AstroConditionsServiceTest {

    @Mock
    private OpenMeteoClient openMeteoClient;

    @Mock
    private SolarService solarService;

    @Mock
    private LunarCalculator lunarCalculator;

    @Mock
    private LocationRepository locationRepository;

    @Mock
    private AstroConditionsRepository astroConditionsRepository;

    private AstroConditionsService service;

    @BeforeEach
    void setUp() {
        service = new AstroConditionsService(
                openMeteoClient, solarService, lunarCalculator,
                locationRepository, astroConditionsRepository);
    }

    // -------------------------------------------------------------------------
    // Cloud scoring
    // -------------------------------------------------------------------------

    @Nested
    @DisplayName("Cloud scoring")
    class CloudScoringTests {

        @Test
        @DisplayName("Clear skies (< 20%) gives +1.0 modifier")
        void clearSkies_givesPositiveModifier() {
            List<NightHour> hours = nightHoursWithCloud(10, 10, 10, 10);

            CloudResult result = service.scoreCloud(hours);

            assertThat(result.modifier()).isEqualTo(1.0);
            assertThat(result.meanPct()).isEqualTo(10);
        }

        @Test
        @DisplayName("Mostly clear (20-40%) gives +0.5 modifier")
        void mostlyClear_givesHalfModifier() {
            List<NightHour> hours = nightHoursWithCloud(30, 30, 30, 30);

            CloudResult result = service.scoreCloud(hours);

            assertThat(result.modifier()).isEqualTo(0.5);
        }

        @Test
        @DisplayName("Broken cloud (40-60%) gives 0 modifier")
        void brokenCloud_givesZeroModifier() {
            List<NightHour> hours = nightHoursWithCloud(50, 50, 50, 50);

            CloudResult result = service.scoreCloud(hours);

            assertThat(result.modifier()).isEqualTo(0.0);
        }

        @Test
        @DisplayName("Mostly cloudy (60-80%) gives -1.0 modifier")
        void mostlyCloudy_givesNegativeModifier() {
            List<NightHour> hours = nightHoursWithCloud(70, 70, 70, 70);

            CloudResult result = service.scoreCloud(hours);

            assertThat(result.modifier()).isEqualTo(-1.0);
        }

        @Test
        @DisplayName("Overcast (> 80%) gives -1.5 modifier")
        void overcast_givesLargeNegativeModifier() {
            List<NightHour> hours = nightHoursWithCloud(90, 90, 90, 90);

            CloudResult result = service.scoreCloud(hours);

            assertThat(result.modifier()).isEqualTo(-1.5);
        }

        @ParameterizedTest(name = "mean cloud {0}% → modifier {1}")
        @DisplayName("Cloud modifier boundary values")
        @CsvSource({
                "19, 1.0",
                "20, 0.5",
                "39, 0.5",
                "40, 0.0",
                "59, 0.0",
                "60, -1.0",
                "79, -1.0",
                "80, -1.5"
        })
        void cloudModifier_boundaries(int cloudPct, double expectedModifier) {
            List<NightHour> hours = nightHoursWithCloud(cloudPct);

            CloudResult result = service.scoreCloud(hours);

            assertThat(result.modifier()).isEqualTo(expectedModifier);
        }
    }

    // -------------------------------------------------------------------------
    // Visibility scoring
    // -------------------------------------------------------------------------

    @Nested
    @DisplayName("Visibility scoring")
    class VisibilityScoringTests {

        @Test
        @DisplayName("Crystal clear (> 20 km) gives +0.5 modifier")
        void crystalClear_givesPositiveModifier() {
            List<NightHour> hours = nightHoursWithVisibility(25000);

            VisibilityResult result = service.scoreVisibility(hours);

            assertThat(result.modifier()).isEqualTo(0.5);
        }

        @Test
        @DisplayName("Good transparency (10-20 km) gives 0 modifier")
        void goodTransparency_givesZeroModifier() {
            List<NightHour> hours = nightHoursWithVisibility(15000);

            VisibilityResult result = service.scoreVisibility(hours);

            assertThat(result.modifier()).isEqualTo(0.0);
        }

        @Test
        @DisplayName("Dense fog (< 1 km) gives -1.5 modifier")
        void denseFog_givesLargeNegativeModifier() {
            List<NightHour> hours = nightHoursWithVisibility(500);

            VisibilityResult result = service.scoreVisibility(hours);

            assertThat(result.modifier()).isEqualTo(-1.5);
        }

        @ParameterizedTest(name = "mean visibility {0}m → modifier {1}")
        @DisplayName("Visibility modifier boundary values")
        @CsvSource({
                "20001, 0.5",
                "20000, 0.0",
                "10000, 0.0",
                "9999, -0.5",
                "5000, -0.5",
                "4999, -1.0",
                "1000, -1.0",
                "999, -1.5"
        })
        void visibilityModifier_boundaries(double visM, double expectedModifier) {
            List<NightHour> hours = nightHoursWithVisibility(visM);

            VisibilityResult result = service.scoreVisibility(hours);

            assertThat(result.modifier()).isEqualTo(expectedModifier);
        }
    }

    // -------------------------------------------------------------------------
    // Moon scoring
    // -------------------------------------------------------------------------

    @Nested
    @DisplayName("Moon scoring")
    class MoonScoringTests {

        @Test
        @DisplayName("Moon below horizon gives +0.5 modifier")
        void moonBelowHorizon_givesBonus() {
            LunarPosition moon = lunarPosition(-10, 0.3, LunarPhase.WAXING_GIBBOUS);

            MoonResult result = service.scoreMoon(moon);

            assertThat(result.modifier()).isEqualTo(0.5);
        }

        @Test
        @DisplayName("Moon below horizon with new moon phase mentions perfect dark sky")
        void moonBelowHorizon_newMoon_mentionsPerfectDarkSky() {
            LunarPosition moon = lunarPosition(-5, 0.02, LunarPhase.NEW_MOON);

            MoonResult result = service.scoreMoon(moon);

            assertThat(result.explanation()).contains("perfect dark sky");
        }

        @Test
        @DisplayName("Thin crescent above horizon gives +0.25 modifier")
        void thinCrescent_aboveHorizon_givesSmallBonus() {
            // illumination 0.20 → illuminationPercent() = 20%
            LunarPosition moon = lunarPosition(30, 0.20, LunarPhase.WAXING_CRESCENT);

            MoonResult result = service.scoreMoon(moon);

            assertThat(result.modifier()).isEqualTo(0.25);
        }

        @Test
        @DisplayName("Quarter moon gives 0 modifier")
        void quarterMoon_givesZeroModifier() {
            // illumination 0.40 → illuminationPercent() = 40%
            LunarPosition moon = lunarPosition(45, 0.40, LunarPhase.FIRST_QUARTER);

            MoonResult result = service.scoreMoon(moon);

            assertThat(result.modifier()).isEqualTo(0.0);
        }

        @Test
        @DisplayName("Gibbous moon gives -0.5 modifier")
        void gibbousMoon_givesNegativeModifier() {
            // illumination 0.60 → illuminationPercent() = 60%
            LunarPosition moon = lunarPosition(50, 0.60, LunarPhase.WAXING_GIBBOUS);

            MoonResult result = service.scoreMoon(moon);

            assertThat(result.modifier()).isEqualTo(-0.5);
        }

        @Test
        @DisplayName("Bright full moon gives -1.0 modifier")
        void brightFullMoon_givesLargeNegativeModifier() {
            // illumination 0.95 → illuminationPercent() = 95%
            LunarPosition moon = lunarPosition(60, 0.95, LunarPhase.FULL_MOON);

            MoonResult result = service.scoreMoon(moon);

            assertThat(result.modifier()).isEqualTo(-1.0);
        }

        @ParameterizedTest(name = "illumination {0}% → modifier {1}")
        @DisplayName("Moon modifier boundary values")
        @CsvSource({
                "0.24, 0.25",
                "0.25, 0.0",
                "0.49, 0.0",
                "0.50, -0.5",
                "0.74, -0.5",
                "0.75, -1.0"
        })
        void moonModifier_boundaries(double illumination, double expectedModifier) {
            LunarPosition moon = lunarPosition(45, illumination, LunarPhase.WAXING_GIBBOUS);

            MoonResult result = service.scoreMoon(moon);

            assertThat(result.modifier()).isEqualTo(expectedModifier);
        }
    }

    // -------------------------------------------------------------------------
    // Fog hard cap
    // -------------------------------------------------------------------------

    @Nested
    @DisplayName("Fog hard cap")
    class FogHardCapTests {

        @Test
        @DisplayName("Persistent fog (all hours < 1 km) hard caps to 1 star")
        void persistentFog_hardCapsTo1Star() {
            LocationEntity location = buildLocation(1L, "Kielder", 3);
            LocalDate date = LocalDate.of(2026, 6, 21);
            LocalDateTime dusk = LocalDateTime.of(2026, 6, 21, 21, 30);
            LocalDateTime dawn = LocalDateTime.of(2026, 6, 22, 3, 0);

            // All hours < 1000m visibility — fog hard cap
            OpenMeteoForecastResponse forecast = buildForecast(dusk, dawn,
                    List.of(5, 5, 5, 5, 5), List.of(500.0, 800.0, 900.0, 700.0, 600.0));

            // Moon below horizon (best possible) — would normally be 5 stars
            when(lunarCalculator.calculate(any(), anyDouble(), anyDouble()))
                    .thenReturn(lunarPosition(-10, 0.01, LunarPhase.NEW_MOON));

            AstroConditionsEntity result = service.scoreLocation(
                    location, date, dusk, dawn, Instant.now(),
                    forecastMap(location, forecast));

            assertThat(result).isNotNull();
            assertThat(result.getStars()).isEqualTo(1);
            assertThat(result.isFogCapped()).isTrue();
        }

        @Test
        @DisplayName("Partial fog (some hours >= 1 km) does not trigger hard cap")
        void partialFog_noHardCap() {
            LocationEntity location = buildLocation(1L, "Kielder", 3);
            LocalDate date = LocalDate.of(2026, 6, 21);
            LocalDateTime dusk = LocalDateTime.of(2026, 6, 21, 21, 30);
            LocalDateTime dawn = LocalDateTime.of(2026, 6, 22, 3, 0);

            // One hour has >= 1000m — no fog cap
            OpenMeteoForecastResponse forecast = buildForecast(dusk, dawn,
                    List.of(10, 10, 10, 10, 10), List.of(500.0, 800.0, 1500.0, 700.0, 600.0));

            when(lunarCalculator.calculate(any(), anyDouble(), anyDouble()))
                    .thenReturn(lunarPosition(-10, 0.01, LunarPhase.NEW_MOON));

            AstroConditionsEntity result = service.scoreLocation(
                    location, date, dusk, dawn, Instant.now(),
                    forecastMap(location, forecast));

            assertThat(result).isNotNull();
            assertThat(result.isFogCapped()).isFalse();
        }
    }

    // -------------------------------------------------------------------------
    // End-to-end scoring
    // -------------------------------------------------------------------------

    @Nested
    @DisplayName("End-to-end scoring")
    class EndToEndScoringTests {

        @Test
        @DisplayName("Clear skies + dark moon → 5 stars")
        void clearSkies_darkMoon_returns5Stars() {
            LocationEntity location = buildLocation(1L, "Kielder", 2);
            LocalDate date = LocalDate.of(2026, 6, 21);
            LocalDateTime dusk = LocalDateTime.of(2026, 6, 21, 21, 30);
            LocalDateTime dawn = LocalDateTime.of(2026, 6, 22, 3, 0);

            // Clear skies (5% cloud), excellent visibility (30 km), new moon below horizon
            OpenMeteoForecastResponse forecast = buildForecast(dusk, dawn,
                    List.of(5, 5, 5, 5, 5), List.of(30000.0, 30000.0, 30000.0, 30000.0, 30000.0));

            when(lunarCalculator.calculate(any(), anyDouble(), anyDouble()))
                    .thenReturn(lunarPosition(-10, 0.01, LunarPhase.NEW_MOON));

            AstroConditionsEntity result = service.scoreLocation(
                    location, date, dusk, dawn, Instant.now(),
                    forecastMap(location, forecast));

            // base 3 + cloud 1.0 + vis 0.5 + moon 0.5 = 5.0
            assertThat(result).isNotNull();
            assertThat(result.getStars()).isEqualTo(5);
        }

        @Test
        @DisplayName("Overcast + poor visibility + bright moon → 1 star")
        void overcast_poorVis_brightMoon_returns1Star() {
            LocationEntity location = buildLocation(1L, "Durham", 4);
            LocalDate date = LocalDate.of(2026, 12, 21);
            LocalDateTime dusk = LocalDateTime.of(2026, 12, 21, 17, 0);
            LocalDateTime dawn = LocalDateTime.of(2026, 12, 22, 7, 0);

            // 90% cloud, 2 km visibility. Fifteen hours, not the five the scoring maths needs:
            // this is a 14-hour December night, and an array stopping at 21:00 on the 21st would
            // not reach the day dawn falls on — which scoreLocation now declines to score rather
            // than answering from the third of the night it happens to hold.
            OpenMeteoForecastResponse forecast = buildForecast(dusk, dawn,
                    Collections.nCopies(15, 90), Collections.nCopies(15, 2000.0));

            when(lunarCalculator.calculate(any(), anyDouble(), anyDouble()))
                    .thenReturn(lunarPosition(60, 0.95, LunarPhase.FULL_MOON));

            AstroConditionsEntity result = service.scoreLocation(
                    location, date, dusk, dawn, Instant.now(),
                    forecastMap(location, forecast));

            // base 3 + cloud -1.5 + vis -1.0 + moon -1.0 = -0.5 → clamped to 1
            assertThat(result).isNotNull();
            assertThat(result.getStars()).isEqualTo(1);
        }

        @Test
        @DisplayName("Score is clamped between 1 and 5")
        void score_isClamped_between1And5() {
            assertThat(AstroConditionsService.clamp(0, 1, 5)).isEqualTo(1);
            assertThat(AstroConditionsService.clamp(-3, 1, 5)).isEqualTo(1);
            assertThat(AstroConditionsService.clamp(6, 1, 5)).isEqualTo(5);
            assertThat(AstroConditionsService.clamp(10, 1, 5)).isEqualTo(5);
            assertThat(AstroConditionsService.clamp(3, 1, 5)).isEqualTo(3);
        }

        @Test
        @DisplayName("Null forecast returns null")
        void nullForecast_returnsNull() {
            LocationEntity location = buildLocation(1L, "Durham", 3);

            AstroConditionsEntity result = service.scoreLocation(
                    location, LocalDate.of(2026, 6, 21),
                    LocalDateTime.of(2026, 6, 21, 21, 30),
                    LocalDateTime.of(2026, 6, 22, 3, 0),
                    Instant.now(), Map.of());

            assertThat(result).isNull();
        }
    }

    // -------------------------------------------------------------------------
    // Night hour extraction
    // -------------------------------------------------------------------------

    @Nested
    @DisplayName("Night hour extraction")
    class NightHourExtractionTests {

        @Test
        @DisplayName("Only hours within dusk-dawn window are extracted")
        void onlyNightHours_areExtracted() {
            LocalDateTime dusk = LocalDateTime.of(2026, 6, 21, 22, 0);
            LocalDateTime dawn = LocalDateTime.of(2026, 6, 22, 2, 0);

            OpenMeteoForecastResponse forecast = buildForecast(
                    LocalDateTime.of(2026, 6, 21, 20, 0),
                    LocalDateTime.of(2026, 6, 22, 4, 0),
                    List.of(10, 20, 30, 40, 50, 60, 70, 80),
                    List.of(10000.0, 10000.0, 10000.0, 10000.0,
                            10000.0, 10000.0, 10000.0, 10000.0));

            List<NightHour> result = service.extractNightHours(forecast, dusk, dawn);

            // Hours 22:00, 23:00, 00:00, 01:00 are within window (22:00 <= h < 02:00)
            assertThat(result).hasSize(4);
        }

        @Test
        @DisplayName("Empty forecast returns empty night hours")
        void emptyForecast_returnsEmptyHours() {
            OpenMeteoForecastResponse forecast = new OpenMeteoForecastResponse();
            OpenMeteoForecastResponse.Hourly hourly = new OpenMeteoForecastResponse.Hourly();
            hourly.setTime(Collections.emptyList());
            forecast.setHourly(hourly);

            List<NightHour> result = service.extractNightHours(forecast,
                    LocalDateTime.of(2026, 6, 21, 22, 0),
                    LocalDateTime.of(2026, 6, 22, 3, 0));

            assertThat(result).isEmpty();
        }
    }

    /**
     * A night runs from one date's dusk to the next date's dawn, so the furthest date a run covers
     * needs hours from the day after it — and Open-Meteo's array does not always have them. The
     * hazard is that a short array yields a <em>truncated</em> night rather than an empty one, and
     * a truncated night scores.
     */
    @Nested
    @DisplayName("Truncated night window")
    class TruncatedNightWindowTests {

        private final LocalDateTime dusk = LocalDateTime.of(2026, 6, 21, 22, 0);
        private final LocalDateTime dawn = LocalDateTime.of(2026, 6, 22, 2, 0);

        /** Stops at 23:00 on the 21st — dawn is on the 22nd, a day the array does not carry. */
        private OpenMeteoForecastResponse arrayEndingBeforeDawnsDay() {
            return buildForecast(dusk, dawn, List.of(10, 20), List.of(10000.0, 10000.0));
        }

        @Test
        @DisplayName("an array that stops before dawn's day does not cover the night")
        void arrayEndingBeforeDawnsDay_isNotWholeNight() {
            assertThat(service.coversWholeNight(arrayEndingBeforeDawnsDay(), dawn)).isFalse();
        }

        @Test
        @DisplayName("an array reaching dawn's day covers the night, even if it stops before dawn")
        void arrayReachingDawnsDay_isWholeNight() {
            // 22:00, 23:00, 00:00 — the last hour is 00:00 on the 22nd, two hours short of dawn but
            // on its day. This is the boundary the check is deliberately loose about: the defect it
            // guards is a whole missing day, not an array that ends an hour early.
            OpenMeteoForecastResponse forecast = buildForecast(dusk, dawn,
                    List.of(10, 20, 30), List.of(10000.0, 10000.0, 10000.0));

            assertThat(service.coversWholeNight(forecast, dawn)).isTrue();
        }

        @Test
        @DisplayName("an empty array does not cover the night")
        void emptyArray_isNotWholeNight() {
            OpenMeteoForecastResponse forecast = new OpenMeteoForecastResponse();
            OpenMeteoForecastResponse.Hourly hourly = new OpenMeteoForecastResponse.Hourly();
            hourly.setTime(Collections.emptyList());
            forecast.setHourly(hourly);

            assertThat(service.coversWholeNight(forecast, dawn)).isFalse();
        }

        @Test
        @DisplayName("a truncated night is skipped, not scored on the hours that happen to exist")
        void truncatedNight_isNotScored() {
            // Without the guard this returns a persisted row: extractNightHours filters over
            // whatever exists, so it yields 22:00 and 23:00 and clears the emptiness check. Two
            // hours of a five-hour night is a wrong answer shaped like a right one — fogCapped is
            // an allMatch over the sampled hours, so an early fog that clears would cap the night.
            LocationEntity location = buildLocation(1L, "Kielder", 3);

            AstroConditionsEntity result = service.scoreLocation(
                    location, LocalDate.of(2026, 6, 21), dusk, dawn, Instant.now(),
                    forecastMap(location, arrayEndingBeforeDawnsDay()));

            assertThat(result).isNull();
            // A null return alone would not prove the guard did it: with the guard deleted,
            // scoreLocation reaches an unstubbed moon, NPEs, catches it and returns null anyway —
            // so the test would pass either way. It was written that way first and the mutation run
            // caught it. Bailing out *before* the moon is consulted is what only the guard does.
            verify(lunarCalculator, never()).calculate(any(), anyDouble(), anyDouble());
        }
    }

    // -------------------------------------------------------------------------
    // Summary generation
    // -------------------------------------------------------------------------

    @Nested
    @DisplayName("Summary generation")
    class SummaryTests {

        @Test
        @DisplayName("Fog-capped summary mentions fog")
        void fogCapped_mentionsFog() {
            String summary = service.buildSummary(1,
                    new CloudResult(1.0, "Clear skies", 10),
                    new VisibilityResult(-1.5, "Dense fog", 500),
                    new MoonResult(0.5, "Moon below horizon"),
                    true);

            assertThat(summary).containsIgnoringCase("fog");
        }

        @Test
        @DisplayName("High star summary includes cloud and moon explanations")
        void highStars_includesCloudAndMoon() {
            String summary = service.buildSummary(5,
                    new CloudResult(1.0, "Clear skies", 10),
                    new VisibilityResult(0.5, "Crystal clear air", 25000),
                    new MoonResult(0.5, "Moon below horizon"),
                    false);

            assertThat(summary).contains("Clear skies");
            assertThat(summary).contains("Moon below horizon");
        }

        @Test
        @DisplayName("Low star summary leads with worst factor")
        void lowStars_leadsWithWorstFactor() {
            String summary = service.buildSummary(2,
                    new CloudResult(-1.5, "Overcast", 90),
                    new VisibilityResult(-0.5, "Some haze", 7000),
                    new MoonResult(0.0, "Quarter moon"),
                    false);

            // Cloud is worst (-1.5) so should appear first
            assertThat(summary).startsWith("Overcast");
        }
    }

    // -------------------------------------------------------------------------
    // evaluateAndPersist integration
    // -------------------------------------------------------------------------

    @Nested
    @DisplayName("evaluateAndPersist")
    class EvaluateAndPersistTests {

        @Test
        @DisplayName("Only dark-sky locations (bortleClass not null + enabled) are scored")
        void onlyDarkSkyLocations_areScored() {
            List<LocalDate> dates = List.of(LocalDate.of(2026, 6, 21));
            when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue())
                    .thenReturn(Collections.emptyList());

            int result = service.evaluateAndPersist(dates);

            assertThat(result).isZero();
            verify(locationRepository).findByBortleClassIsNotNullAndEnabledTrue();
        }

        @Test
        @DisplayName("Results are persisted via saveAll")
        void results_arePersistedViaSaveAll() {
            List<LocalDate> dates = List.of(LocalDate.of(2026, 6, 21));
            LocationEntity location = buildLocation(1L, "Kielder", 2);
            when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue())
                    .thenReturn(List.of(location));

            LocalDateTime dusk = LocalDateTime.of(2026, 6, 21, 21, 30);
            LocalDateTime dawn = LocalDateTime.of(2026, 6, 22, 3, 0);
            when(solarService.nauticalDuskUtc(anyDouble(), anyDouble(), any())).thenReturn(dusk);
            when(solarService.nauticalDawnUtc(anyDouble(), anyDouble(), any())).thenReturn(dawn);

            OpenMeteoForecastResponse forecast = buildForecast(dusk, dawn,
                    List.of(10, 10, 10, 10, 10),
                    List.of(25000.0, 25000.0, 25000.0, 25000.0, 25000.0));
            when(openMeteoClient.fetchForecastBatch(any())).thenReturn(List.of(forecast));
            when(lunarCalculator.calculate(any(), anyDouble(), anyDouble()))
                    .thenReturn(lunarPosition(-10, 0.01, LunarPhase.NEW_MOON));

            int result = service.evaluateAndPersist(dates);

            assertThat(result).isEqualTo(1);
            verify(astroConditionsRepository).findByForecastDateIn(dates);
            verify(astroConditionsRepository).saveAll(any());
        }

        @Test
        @DisplayName("Null forecast entry in batch — location not in cache and not scored")
        void nullForecastEntry_locationNotScored() {
            List<LocalDate> dates = List.of(LocalDate.of(2026, 6, 21));
            LocationEntity location = buildLocation(1L, "Kielder", 2);
            when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue())
                    .thenReturn(List.of(location));

            when(solarService.nauticalDuskUtc(anyDouble(), anyDouble(), any()))
                    .thenReturn(LocalDateTime.of(2026, 6, 21, 21, 30));
            when(solarService.nauticalDawnUtc(anyDouble(), anyDouble(), any()))
                    .thenReturn(LocalDateTime.of(2026, 6, 22, 3, 0));

            // Batch returns a single null entry — simulates a failed chunk for this location
            when(openMeteoClient.fetchForecastBatch(
                    org.mockito.ArgumentMatchers.argThat(
                            (java.util.List<double[]> coords) -> coords.size() == 1)))
                    .thenReturn(java.util.Arrays.asList((OpenMeteoForecastResponse) null));

            int result = service.evaluateAndPersist(dates);

            // No forecast → location skipped → nothing persisted
            assertThat(result).isZero();
        }
    }

    // -------------------------------------------------------------------------
    // resolveNightWindow — P5 (map-tab-v2): the night window served on AstroConditionsDto
    // -------------------------------------------------------------------------

    @Nested
    @DisplayName("resolveNightWindow")
    class ResolveNightWindowTests {

        /** Durham, UK — the fixed reference point evaluateAndPersist scores every night from. */
        private static final double REFERENCE_LAT = 54.776;
        private static final double REFERENCE_LON = -1.575;

        @Test
        @DisplayName("Stored nauticalDuskUtc/nauticalDawnUtc are served as-is, with no solarService call")
        void storedInstantsPresent_areServedWithoutRecompute() {
            AstroConditionsEntity entity = new AstroConditionsEntity();
            entity.setForecastDate(LocalDate.of(2026, 4, 1));
            LocalDateTime storedDusk = LocalDateTime.of(2026, 4, 1, 19, 40);
            LocalDateTime storedDawn = LocalDateTime.of(2026, 4, 2, 4, 55);
            entity.setNauticalDuskUtc(storedDusk);
            entity.setNauticalDawnUtc(storedDawn);

            NightWindow window = service.resolveNightWindow(entity);

            assertThat(window.start()).isEqualTo(storedDusk);
            assertThat(window.end()).isEqualTo(storedDawn);
            verifyNoInteractions(solarService);
        }

        @Test
        @DisplayName("Legacy row with null stored columns recomputes via solarService at the "
                + "reference coordinates, dawn measured from the following date")
        void legacyNullColumns_recomputeFallback() {
            AstroConditionsEntity entity = new AstroConditionsEntity();
            LocalDate forecastDate = LocalDate.of(2026, 4, 1);
            entity.setForecastDate(forecastDate);
            entity.setNauticalDuskUtc(null);
            entity.setNauticalDawnUtc(null);

            LocalDateTime fallbackDusk = LocalDateTime.of(2026, 4, 1, 19, 42);
            LocalDateTime fallbackDawn = LocalDateTime.of(2026, 4, 2, 4, 53);
            when(solarService.nauticalDuskUtc(eq(REFERENCE_LAT), eq(REFERENCE_LON), eq(forecastDate)))
                    .thenReturn(fallbackDusk);
            when(solarService.nauticalDawnUtc(
                    eq(REFERENCE_LAT), eq(REFERENCE_LON), eq(forecastDate.plusDays(1))))
                    .thenReturn(fallbackDawn);

            NightWindow window = service.resolveNightWindow(entity);

            assertThat(window.start()).isEqualTo(fallbackDusk);
            assertThat(window.end()).isEqualTo(fallbackDawn);
            verify(solarService).nauticalDuskUtc(REFERENCE_LAT, REFERENCE_LON, forecastDate);
            verify(solarService).nauticalDawnUtc(
                    REFERENCE_LAT, REFERENCE_LON, forecastDate.plusDays(1));
        }

        @Test
        @DisplayName("A row with dusk stored but dawn null still recomputes both from solarService")
        void partiallyNullColumns_recomputeFallback() {
            AstroConditionsEntity entity = new AstroConditionsEntity();
            LocalDate forecastDate = LocalDate.of(2026, 4, 1);
            entity.setForecastDate(forecastDate);
            entity.setNauticalDuskUtc(LocalDateTime.of(2026, 4, 1, 19, 40));
            entity.setNauticalDawnUtc(null);

            LocalDateTime fallbackDusk = LocalDateTime.of(2026, 4, 1, 19, 42);
            LocalDateTime fallbackDawn = LocalDateTime.of(2026, 4, 2, 4, 53);
            when(solarService.nauticalDuskUtc(eq(REFERENCE_LAT), eq(REFERENCE_LON), eq(forecastDate)))
                    .thenReturn(fallbackDusk);
            when(solarService.nauticalDawnUtc(
                    eq(REFERENCE_LAT), eq(REFERENCE_LON), eq(forecastDate.plusDays(1))))
                    .thenReturn(fallbackDawn);

            NightWindow window = service.resolveNightWindow(entity);

            assertThat(window.start()).isEqualTo(fallbackDusk);
            assertThat(window.end()).isEqualTo(fallbackDawn);
        }
    }

    // -------------------------------------------------------------------------
    // Edge cases: persistence merge, failure isolation, sparse forecast arrays
    // -------------------------------------------------------------------------

    @Nested
    @DisplayName("Edge cases")
    class EdgeCaseTests {

        private static final double REF_LAT = 54.776;
        private static final double REF_LON = -1.575;
        private final LocalDate date = LocalDate.of(2026, 6, 21);
        private final LocalDateTime dusk = LocalDateTime.of(2026, 6, 21, 21, 30);
        private final LocalDateTime dawn = LocalDateTime.of(2026, 6, 22, 3, 0);
        /** Dusk plus half the 330-minute night: 00:15 UTC on the 22nd. */
        private final java.time.ZonedDateTime midpoint =
                java.time.ZonedDateTime.of(2026, 6, 22, 0, 15, 0, 0, java.time.ZoneOffset.UTC);

        private void stubTwilight() {
            when(solarService.nauticalDuskUtc(REF_LAT, REF_LON, date)).thenReturn(dusk);
            when(solarService.nauticalDawnUtc(REF_LAT, REF_LON, date.plusDays(1))).thenReturn(dawn);
        }

        private OpenMeteoForecastResponse clearNight() {
            return buildForecast(dusk, dawn, List.of(5, 5, 5, 5, 5),
                    List.of(30000.0, 30000.0, 30000.0, 30000.0, 30000.0));
        }

        @Test
        @DisplayName("A re-run reuses the stored row's id so the save updates rather than duplicates")
        void existingRow_isMergedByItsId() {
            LocationEntity location = buildLocation(1L, "Kielder", 2);
            AstroConditionsEntity stored = new AstroConditionsEntity();
            stored.setId(77L);
            stored.setLocation(location);
            stored.setForecastDate(date);
            when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue()).thenReturn(List.of(location));
            when(astroConditionsRepository.findByForecastDateIn(List.of(date))).thenReturn(List.of(stored));
            stubTwilight();
            when(openMeteoClient.fetchForecastBatch(org.mockito.ArgumentMatchers.argThat(
                    (List<double[]> coords) -> coords.size() == 1 && coords.get(0)[0] == REF_LAT
                            && coords.get(0)[1] == REF_LON))).thenReturn(List.of(clearNight()));
            when(lunarCalculator.calculate(eq(midpoint), eq(REF_LAT), eq(REF_LON)))
                    .thenReturn(lunarPosition(-10, 0.01, LunarPhase.NEW_MOON));

            int scored = service.evaluateAndPersist(List.of(date));

            assertThat(scored).isEqualTo(1);
            org.mockito.ArgumentCaptor<List<AstroConditionsEntity>> saved =
                    org.mockito.ArgumentCaptor.forClass(List.class);
            verify(astroConditionsRepository).saveAll(saved.capture());
            assertThat(saved.getValue()).hasSize(1);
            assertThat(saved.getValue().get(0).getId()).isEqualTo(77L);
            assertThat(saved.getValue().get(0).getStars()).isEqualTo(5);
        }

        @Test
        @DisplayName("A failed weather batch scores nothing and saves nothing")
        void batchFetchFailure_scoresNothing() {
            LocationEntity location = buildLocation(1L, "Kielder", 2);
            when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue()).thenReturn(List.of(location));
            when(astroConditionsRepository.findByForecastDateIn(List.of(date))).thenReturn(List.of());
            stubTwilight();
            when(openMeteoClient.fetchForecastBatch(org.mockito.ArgumentMatchers.argThat(
                    (List<double[]> coords) -> coords.size() == 1)))
                    .thenThrow(new IllegalStateException("Open-Meteo down"));

            assertThat(service.evaluateAndPersist(List.of(date))).isZero();
            verify(astroConditionsRepository, never()).saveAll(any());
        }

        @Test
        @DisplayName("An unexpected failure scoring one location does not stop the others being saved")
        void oneLocationThrowing_othersStillSaved() {
            LocationEntity broken = buildLocation(1L, "Kielder", 2);
            LocationEntity fine = LocationEntity.builder().id(2L).name("Galloway").lat(55.0).lon(-4.0)
                    .bortleClass(2).enabled(true).build();
            OpenMeteoForecastResponse forecast = clearNight();
            when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue())
                    .thenReturn(List.of(broken, fine));
            when(astroConditionsRepository.findByForecastDateIn(List.of(date))).thenReturn(List.of());
            stubTwilight();
            when(openMeteoClient.fetchForecastBatch(org.mockito.ArgumentMatchers.argThat(
                    (List<double[]> coords) -> coords.size() == 2)))
                    .thenReturn(java.util.Arrays.asList(null, forecast));
            when(lunarCalculator.calculate(eq(midpoint), eq(55.0), eq(-4.0)))
                    .thenReturn(lunarPosition(-10, 0.01, LunarPhase.NEW_MOON));
            AstroConditionsService spied = org.mockito.Mockito.spy(service);
            Map<String, OpenMeteoForecastResponse> cache = forecastMap(fine, forecast);
            org.mockito.Mockito.doThrow(new IllegalStateException("boom")).when(spied).scoreLocation(
                    eq(broken), eq(date), eq(dusk), eq(dawn),
                    org.mockito.ArgumentMatchers.argThat((Instant now) ->
                            java.time.Duration.between(now, Instant.now()).abs().toMinutes() < 5),
                    eq(cache));

            int scored = spied.evaluateAndPersist(List.of(date));

            assertThat(scored).isEqualTo(1);
            org.mockito.ArgumentCaptor<List<AstroConditionsEntity>> saved =
                    org.mockito.ArgumentCaptor.forClass(List.class);
            verify(astroConditionsRepository).saveAll(saved.capture());
            assertThat(saved.getValue()).extracting(e -> e.getLocation().getName()).containsExactly("Galloway");
        }

        @Test
        @DisplayName("A forecast with no hourly block is not scored")
        void forecastWithoutHourly_isNotScored() {
            LocationEntity location = buildLocation(1L, "Kielder", 2);
            OpenMeteoForecastResponse noHourly = new OpenMeteoForecastResponse();

            assertThat(service.scoreLocation(location, date, dusk, dawn, Instant.now(),
                    forecastMap(location, noHourly))).isNull();
        }

        @Test
        @DisplayName("A forecast that reaches dawn's day but holds no hour inside the night is not scored")
        void noHoursInsideTheNight_isNotScored() {
            LocationEntity location = buildLocation(1L, "Kielder", 2);
            OpenMeteoForecastResponse daytimeOnly = buildForecast(
                    LocalDateTime.of(2026, 6, 22, 12, 0), dawn.plusHours(12), List.of(5, 5),
                    List.of(30000.0, 30000.0));

            assertThat(service.scoreLocation(location, date, dusk, dawn, Instant.now(),
                    forecastMap(location, daytimeOnly))).isNull();
        }

        @Test
        @DisplayName("A failure inside scoring (the moon calculation throwing) gives no result, not an exception")
        void scoringFailure_givesNull() {
            LocationEntity location = buildLocation(1L, "Kielder", 2);
            when(lunarCalculator.calculate(eq(midpoint), eq(54.776), eq(-1.575)))
                    .thenThrow(new IllegalStateException("ephemeris unavailable"));

            assertThat(service.scoreLocation(location, date, dusk, dawn, Instant.now(),
                    forecastMap(location, clearNight()))).isNull();
        }

        @Test
        @DisplayName("A forecast whose time array is null does not cover the night")
        void nullTimeArray_doesNotCoverNight() {
            OpenMeteoForecastResponse forecast = new OpenMeteoForecastResponse();
            forecast.setHourly(new OpenMeteoForecastResponse.Hourly());

            assertThat(service.coversWholeNight(forecast, dawn)).isFalse();
        }

        @Test
        @DisplayName("Missing, short and null-element cloud and visibility arrays read as clear and zero")
        void sparseArrays_readAsZero() {
            OpenMeteoForecastResponse forecast = new OpenMeteoForecastResponse();
            OpenMeteoForecastResponse.Hourly hourly = new OpenMeteoForecastResponse.Hourly();
            hourly.setTime(List.of("2026-06-21T22:00", "2026-06-21T23:00", "2026-06-22T00:00"));
            hourly.setCloudCoverLow(java.util.Arrays.asList(40, null));
            hourly.setCloudCoverMid(null);
            hourly.setCloudCoverHigh(List.of(70, 10, 20));
            hourly.setVisibility(java.util.Arrays.asList(15000.0, null));
            forecast.setHourly(hourly);

            List<NightHour> hours = service.extractNightHours(forecast, dusk, dawn);

            assertThat(hours).containsExactly(
                    new NightHour(70, 15000.0),
                    new NightHour(10, 0.0),
                    new NightHour(20, 0.0));
        }

        @Test
        @DisplayName("Below-horizon moon wording follows illumination: new, part-lit, mostly lit")
        void belowHorizonMoon_wordingFollowsIllumination() {
            assertThat(service.scoreMoon(lunarPosition(-10, 0.01, LunarPhase.NEW_MOON)).explanation())
                    .isEqualTo("New moon — perfect dark sky");
            assertThat(service.scoreMoon(lunarPosition(-10, 0.30, LunarPhase.WAXING_CRESCENT)).explanation())
                    .isEqualTo("Moon below horizon — dark sky");
            assertThat(service.scoreMoon(lunarPosition(-10, 0.80, LunarPhase.WAXING_GIBBOUS)).explanation())
                    .isEqualTo("Moon below horizon — dark sky window");
        }

        @Test
        @DisplayName("A three-star summary reads cloud then moon")
        void threeStarSummary_readsCloudThenMoon() {
            String summary = service.buildSummary(3,
                    new CloudResult(0.0, "Broken cloud", 50),
                    new VisibilityResult(-0.5, "Some haze", 7000),
                    new MoonResult(0.0, "Quarter moon"),
                    false);

            assertThat(summary).isEqualTo("Broken cloud. Quarter moon.");
        }

        @Test
        @DisplayName("A low-star summary leads with visibility when haze, not cloud, is the worst factor")
        void lowStarSummary_leadsWithVisibilityWhenWorst() {
            String summary = service.buildSummary(2,
                    new CloudResult(0.0, "Broken cloud", 50),
                    new VisibilityResult(-1.5, "Dense fog", 800),
                    new MoonResult(-0.5, "Gibbous moon"),
                    false);

            assertThat(summary).isEqualTo("Dense fog. Broken cloud.");
        }

        @Test
        @DisplayName("A low-star summary leads with visibility when the moon is worse than the cloud")
        void lowStarSummary_leadsWithVisibilityWhenMoonWorseThanCloud() {
            String summary = service.buildSummary(2,
                    new CloudResult(-0.5, "Cloud", 70),
                    new VisibilityResult(0.0, "Good transparency", 15000),
                    new MoonResult(-1.0, "Bright moon"),
                    false);

            assertThat(summary).isEqualTo("Good transparency. Cloud.");
        }
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    private static LocationEntity buildLocation(long id, String name, int bortleClass) {
        return LocationEntity.builder()
                .id(id)
                .name(name)
                .lat(54.776)
                .lon(-1.575)
                .bortleClass(bortleClass)
                .enabled(true)
                .build();
    }

    private static LunarPosition lunarPosition(double altitude, double illumination,
                                                LunarPhase phase) {
        return new LunarPosition(altitude, 180.0, illumination, phase, 384400);
    }

    private static List<NightHour> nightHoursWithCloud(int... cloudPcts) {
        List<NightHour> hours = new ArrayList<>();
        for (int pct : cloudPcts) {
            hours.add(new NightHour(pct, 20000));
        }
        return hours;
    }

    private static List<NightHour> nightHoursWithVisibility(double visM) {
        return List.of(
                new NightHour(20, visM),
                new NightHour(20, visM),
                new NightHour(20, visM),
                new NightHour(20, visM));
    }

    private static Map<String, OpenMeteoForecastResponse> forecastMap(
            LocationEntity location, OpenMeteoForecastResponse forecast) {
        String key = OpenMeteoService.coordKey(location.getLat(), location.getLon());
        return Map.of(key, forecast);
    }

    /**
     * Builds a forecast response spanning from {@code dusk} to {@code dawn} with hourly entries.
     */
    private static OpenMeteoForecastResponse buildForecast(
            LocalDateTime dusk, LocalDateTime dawn,
            List<Integer> cloudPcts, List<Double> visibilities) {

        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        OpenMeteoForecastResponse.Hourly hourly = new OpenMeteoForecastResponse.Hourly();

        List<String> times = new ArrayList<>();
        List<Integer> cloudLow = new ArrayList<>();
        List<Integer> cloudMid = new ArrayList<>();
        List<Integer> cloudHigh = new ArrayList<>();
        List<Double> vis = new ArrayList<>();

        LocalDateTime time = dusk;
        for (int i = 0; i < cloudPcts.size(); i++) {
            times.add(time.toString());
            cloudLow.add(cloudPcts.get(i));
            cloudMid.add(0);
            cloudHigh.add(0);
            vis.add(visibilities.get(i));
            time = time.plusHours(1);
        }

        hourly.setTime(times);
        hourly.setCloudCoverLow(cloudLow);
        hourly.setCloudCoverMid(cloudMid);
        hourly.setCloudCoverHigh(cloudHigh);
        hourly.setVisibility(vis);

        response.setHourly(hourly);
        return response;
    }

    // -------------------------------------------------------------------------
    // Reusing the cycle's forecasts (open-meteo-savings-plan S2)
    // -------------------------------------------------------------------------

    @Nested
    @DisplayName("Reusing a cycle's forecasts")
    class ReusingCycleForecasts {

        private final double[] firstAt = {54.70, -2.10};
        private final double[] sameCellAt = {54.71, -2.11};
        private final double[] otherAt = {55.00, -1.60};
        private final LocalDate night = LocalDate.of(2025, 12, 29);
        private final List<LocalDate> nights = List.of(night);
        private final AtomicLong ticks = new AtomicLong();
        private final RecentForecastCache cache = new RecentForecastCache(ticks::get);
        private AstroConditionsService reusing;
        private final LocationEntity first = inCell(1L, "First", 54.70, -2.10, 10, 10);
        private final LocationEntity sameCell = inCell(2L, "Same cell", 54.71, -2.11, 10, 10);
        private final LocationEntity otherCell = inCell(3L, "Other cell", 55.00, -1.60, 11, 11);

        @BeforeEach
        void setUp() {
            reusing = new AstroConditionsService(openMeteoClient, solarService, lunarCalculator,
                    locationRepository, astroConditionsRepository, cache);
            when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue())
                    .thenReturn(List.of(first, sameCell, otherCell));
            when(solarService.nauticalDuskUtc(54.776, -1.575, night))
                    .thenReturn(night.atTime(17, 20));
            when(solarService.nauticalDawnUtc(54.776, -1.575, night.plusDays(1)))
                    .thenReturn(night.plusDays(1).atTime(7, 10));
        }

        /** The moon, read at the window's midpoint, once for each scored place at its own coordinates. */
        private void stubMoonFor(LocationEntity... scored) {
            for (LocationEntity loc : scored) {
                when(lunarCalculator.calculate(night.plusDays(1).atTime(0, 15).atZone(ZoneOffset.UTC),
                        loc.getLat(), loc.getLon()))
                        .thenReturn(lunarPosition(-10, 20, LunarPhase.WAXING_CRESCENT));
            }
        }

        private LocationEntity inCell(long id, String name, double lat, double lon, double gridLat,
                double gridLng) {
            LocationEntity loc = buildLocation(id, name, 4);
            loc.setLat(lat);
            loc.setLon(lon);
            loc.setGridLat(gridLat);
            loc.setGridLng(gridLng);
            return loc;
        }

        /** The request for exactly these points, in this order. */
        private List<double[]> at(double[]... points) {
            return argThat(asked -> asked != null && Arrays.deepEquals(asked.toArray(), points));
        }

        private OpenMeteoForecastResponse night(int cloud) {
            return uniform(night.atTime(0, 0), 48, cloud);
        }

        @Test
        @DisplayName("held cells are not fetched and every place in them is scored from the one forecast")
        void allHeld_noRequest() {
            stubMoonFor(first, sameCell, otherCell);
            cache.put(RecentForecastCache.cellKey(first), night(10));
            cache.put(RecentForecastCache.cellKey(otherCell), night(90));

            assertThat(reusing.evaluateAndPersistReusingCycle(nights)).isEqualTo(3);

            verifyNoInteractions(openMeteoClient);
            assertThat(saved()).extracting(e -> e.getLocation().getName(), e -> e.getMeanCloudPct())
                    .containsExactlyInAnyOrder(tuple("First", 10), tuple("Same cell", 10),
                            tuple("Other cell", 90));
        }

        @Test
        @DisplayName("a cell the cycle did not hold is fetched once, at its first place")
        void partialCells_fetchOnlyTheMisses() {
            stubMoonFor(first, sameCell, otherCell);
            cache.put(RecentForecastCache.cellKey(otherCell), night(90));
            when(openMeteoClient.fetchForecastBatch(at(firstAt))).thenReturn(List.of(night(30)));

            assertThat(reusing.evaluateAndPersistReusingCycle(nights)).isEqualTo(3);

            assertThat(requested()).containsExactly(new double[]{54.70, -2.10});
        }

        @Test
        @DisplayName("an expired cache is fetched once per cell, not once per place")
        void expiredCache_oneRequestPerCell() {
            stubMoonFor(first, sameCell, otherCell);
            cache.put(RecentForecastCache.cellKey(first), night(10));
            cache.put(RecentForecastCache.cellKey(otherCell), night(10));
            ticks.addAndGet(RecentForecastCache.TTL.plusSeconds(1).toNanos());
            when(openMeteoClient.fetchForecastBatch(at(firstAt, otherAt))).thenReturn(List.of(night(30), night(40)));

            assertThat(reusing.evaluateAndPersistReusingCycle(nights)).isEqualTo(3);

            assertThat(requested()).hasSize(2);
        }

        @Test
        @DisplayName("a held forecast lacking a variable in a night hour is fetched instead")
        void missingVariable_fetched() {
            stubMoonFor(first, sameCell, otherCell);
            OpenMeteoForecastResponse lacking = night(10);
            List<Double> visibility = new ArrayList<>(lacking.getHourly().getVisibility());
            visibility.set(20, null);
            lacking.getHourly().setVisibility(visibility);
            cache.put(RecentForecastCache.cellKey(first), lacking);
            cache.put(RecentForecastCache.cellKey(otherCell), night(90));
            when(openMeteoClient.fetchForecastBatch(at(firstAt))).thenReturn(List.of(night(30)));

            reusing.evaluateAndPersistReusingCycle(nights);

            assertThat(requested()).containsExactly(new double[]{54.70, -2.10});
        }

        @Test
        @DisplayName("a held forecast that does not reach the dawn is fetched instead")
        void tooShort_fetched() {
            stubMoonFor(first, sameCell, otherCell);
            cache.put(RecentForecastCache.cellKey(first),
                    uniform(night.atTime(0, 0), 23, 10));
            cache.put(RecentForecastCache.cellKey(otherCell), night(90));
            when(openMeteoClient.fetchForecastBatch(at(firstAt))).thenReturn(List.of(night(30)));

            reusing.evaluateAndPersistReusingCycle(nights);

            assertThat(requested()).containsExactly(new double[]{54.70, -2.10});
        }

        @Test
        @DisplayName("a failed fetch still scores the cells the cycle held")
        void fetchFailure_keepsHeldCells() {
            stubMoonFor(otherCell);
            cache.put(RecentForecastCache.cellKey(otherCell), night(90));
            when(openMeteoClient.fetchForecastBatch(at(firstAt))).thenThrow(new IllegalStateException("429"));

            assertThat(reusing.evaluateAndPersistReusingCycle(nights)).isEqualTo(1);
        }

        @Test
        @DisplayName("Run now's route never reads the held forecasts")
        void freshRouteIgnoresCache() {
            stubMoonFor(first, sameCell, otherCell);
            cache.put(RecentForecastCache.cellKey(first), night(10));
            cache.put(RecentForecastCache.cellKey(otherCell), night(10));
            when(openMeteoClient.fetchForecastBatch(at(firstAt, sameCellAt, otherAt)))
                    .thenReturn(List.of(night(30), night(30), night(30)));

            reusing.evaluateAndPersist(nights);

            assertThat(requested()).hasSize(3);
        }

        private final Instant afternoon = Instant.parse("2025-12-29T13:30:00Z");

        private AstroConditionsEntity storedRow(long id, LocationEntity loc, LocalDate date, Instant ran) {
            return AstroConditionsEntity.builder().id(id).location(loc).forecastDate(date).runTimestamp(ran)
                    .stars(5).build();
        }

        private void storedAfternoon(List<LocalDate> dates) {
            when(astroConditionsRepository.findByForecastDateIn(dates)).thenReturn(List.of(
                    storedRow(101L, first, night, afternoon), storedRow(102L, sameCell, night, afternoon),
                    storedRow(103L, otherCell, night, afternoon)));
        }

        /** The other cell was not held, and its fetch fails. */
        private void otherCellFetchFails() {
            cache.put(RecentForecastCache.cellKey(first), night(90));
            when(openMeteoClient.fetchForecastBatch(at(otherAt))).thenThrow(new IllegalStateException("429"));
        }

        @Test
        @DisplayName("evening: a whole rescore overwrites the afternoon's rows in place")
        void eveningWholeRescoreOverwrites() {
            stubMoonFor(first, sameCell, otherCell);
            storedAfternoon(nights);
            cache.put(RecentForecastCache.cellKey(first), night(90));
            cache.put(RecentForecastCache.cellKey(otherCell), night(90));

            assertThat(reusing.evaluateAndPersistEvening(nights)).isEqualTo(3);

            assertThat(saved()).extracting(AstroConditionsEntity::getId, AstroConditionsEntity::getMeanCloudPct)
                    .containsExactlyInAnyOrder(tuple(101L, 90), tuple(102L, 90), tuple(103L, 90));
        }

        @Test
        @DisplayName("evening after dusk: the hours already past still count towards the night")
        void eveningCountsPastHours() {
            stubMoonFor(first, sameCell, otherCell);
            List<Integer> cloud = new ArrayList<>(Collections.nCopies(48, 0));
            // 18:00 to 20:00, all past by a 21:00 run: three of the night's fourteen whole hours.
            cloud.set(18, 100);
            cloud.set(19, 100);
            cloud.set(20, 100);
            OpenMeteoForecastResponse forecast = buildForecast(night.atStartOfDay(),
                    night.atStartOfDay().plusHours(48), cloud, Collections.nCopies(48, 25000.0));
            cache.put(RecentForecastCache.cellKey(first), forecast);
            cache.put(RecentForecastCache.cellKey(otherCell), forecast);

            reusing.evaluateAndPersistEvening(nights);

            assertThat(saved()).extracting(AstroConditionsEntity::getMeanCloudPct).containsOnly(21);
        }

        @Test
        @DisplayName("evening: a night it can only partly rescore is left as the afternoon scored it")
        void eveningPartialLeavesNight() {
            stubMoonFor(first, sameCell);
            storedAfternoon(nights);
            otherCellFetchFails();

            assertThat(reusing.evaluateAndPersistEvening(nights)).isZero();

            verify(astroConditionsRepository, never()).saveAll(argThat(rows -> rows != null));
        }

        @Test
        @DisplayName("evening: one night left as it was does not hold back the other")
        void eveningPartialIsPerNight() {
            LocalDate next = night.plusDays(1);
            List<LocalDate> two = List.of(night, next);
            when(solarService.nauticalDuskUtc(54.776, -1.575, next)).thenReturn(next.atTime(17, 20));
            when(solarService.nauticalDawnUtc(54.776, -1.575, next.plusDays(1)))
                    .thenReturn(next.plusDays(1).atTime(7, 10));
            stubMoonFor(first, sameCell);
            for (LocationEntity loc : List.of(first, sameCell)) {
                when(lunarCalculator.calculate(next.plusDays(1).atTime(0, 15).atZone(ZoneOffset.UTC),
                        loc.getLat(), loc.getLon()))
                        .thenReturn(lunarPosition(-10, 20, LunarPhase.WAXING_CRESCENT));
            }
            storedAfternoon(two);
            cache.put(RecentForecastCache.cellKey(first), uniform(night.atStartOfDay(), 72, 90));
            when(openMeteoClient.fetchForecastBatch(at(otherAt))).thenThrow(new IllegalStateException("429"));

            assertThat(reusing.evaluateAndPersistEvening(two)).isEqualTo(2);

            assertThat(saved()).extracting(AstroConditionsEntity::getForecastDate).containsOnly(next);
        }

        @Test
        @DisplayName("evening: a place missing from the latest stored run does not hold the night back")
        void eveningIgnoresStaleAndUnscoredPlaces() {
            stubMoonFor(first, sameCell);
            LocationEntity disabled = inCell(9L, "Disabled", 56.0, -3.0, 12, 12);
            when(astroConditionsRepository.findByForecastDateIn(nights)).thenReturn(List.of(
                    storedRow(101L, first, night, afternoon),
                    storedRow(103L, otherCell, night, afternoon.minusSeconds(86_400)),
                    storedRow(109L, disabled, night, afternoon)));
            otherCellFetchFails();

            assertThat(reusing.evaluateAndPersistEvening(nights)).isEqualTo(2);
        }

        @Test
        @DisplayName("evening: a fetched forecast starting after dusk or lacking a value is not scored")
        void eveningRefusesIncompleteFetch() {
            storedAfternoon(nights);
            OpenMeteoForecastResponse lacking = night(10);
            List<Double> visibility = new ArrayList<>(lacking.getHourly().getVisibility());
            visibility.set(20, null);
            lacking.getHourly().setVisibility(visibility);
            when(openMeteoClient.fetchForecastBatch(at(firstAt, otherAt)))
                    .thenReturn(List.of(uniform(night.plusDays(1).atStartOfDay(), 48, 10), lacking));

            assertThat(reusing.evaluateAndPersistEvening(nights)).isZero();

            verify(astroConditionsRepository, never()).saveAll(argThat(rows -> rows != null));
            // Neither forecast got as far as being scored.
            verifyNoInteractions(lunarCalculator);
        }

        private OpenMeteoForecastResponse uniform(LocalDateTime from, int hours, int cloud) {
            return buildForecast(from, from.plusHours(hours), Collections.nCopies(hours, cloud),
                    Collections.nCopies(hours, 25000.0));
        }

        @SuppressWarnings("unchecked")
        private List<double[]> requested() {
            ArgumentCaptor<List<double[]>> coords = ArgumentCaptor.forClass(List.class);
            verify(openMeteoClient).fetchForecastBatch(coords.capture());
            return coords.getValue();
        }

        @SuppressWarnings("unchecked")
        private List<AstroConditionsEntity> saved() {
            ArgumentCaptor<List<AstroConditionsEntity>> rows = ArgumentCaptor.forClass(List.class);
            verify(astroConditionsRepository).saveAll(rows.capture());
            return rows.getValue();
        }
    }
}
