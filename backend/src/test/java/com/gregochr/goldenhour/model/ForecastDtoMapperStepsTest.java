package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.repository.ForecastScoreRepository;
import com.gregochr.goldenhour.repository.MarineWaveRepository;
import com.gregochr.goldenhour.service.EvaluationViewService;
import com.gregochr.goldenhour.service.LunarPhaseService;
import com.gregochr.goldenhour.service.SolarService;
import com.gregochr.goldenhour.service.SolarService.SolarWindow;
import com.gregochr.solarutils.LunarCalculator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.MonthDay;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Exact-value tests for the private steps {@link ForecastDtoMapper} splits {@code toDto} and
 * {@code toSparseListDto} into: the lunar memo gate, the golden/blue window gates and failure
 * fallback, and the sparse row's sunrise/sunset derivation, observed through the public entry points.
 */
@ExtendWith(MockitoExtension.class)
class ForecastDtoMapperStepsTest {

    private static final LocalDate DATE = LocalDate.of(2026, 6, 17);

    @Mock
    private SolarService solarService;
    @Mock
    private ForecastScoreRepository forecastScoreRepository;
    @Mock
    private MarineWaveRepository marineWaveRepository;
    @Mock
    private EvaluationViewService evaluationViewService;

    private ForecastDtoMapper mapper;

    @BeforeEach
    void setUp() {
        mapper = new ForecastDtoMapper(new LunarPhaseService(new LunarCalculator()), solarService,
                new SeasonalWindow(MonthDay.of(4, 18), MonthDay.of(5, 18), "BLUEBELL"),
                forecastScoreRepository, marineWaveRepository, evaluationViewService);
    }

    private static ForecastEvaluationEntity entity(LocalDate date, TargetType type, BigDecimal lat,
            BigDecimal lon) {
        ForecastEvaluationEntity e = new ForecastEvaluationEntity();
        e.setTargetDate(date);
        e.setTargetType(type);
        e.setLocationLat(lat);
        e.setLocationLon(lon);
        return e;
    }

    private static ForecastEvaluationEntity solarEntity() {
        return entity(DATE, TargetType.SUNSET, new BigDecimal("55.6"), new BigDecimal("-1.7"));
    }

    private ForecastEvaluationDto dtoOf(ForecastEvaluationEntity e) {
        return mapper.toDtoList(List.of(e), false).get(0);
    }

    // ── lunar step ───────────────────────────────────────────────────────────

    @Test
    @DisplayName("a row with no target date has no lunar tide type or phase and no solar window")
    void toDtoList_undatedRow_hasNoLunarOrLight() {
        ForecastEvaluationDto dto = dtoOf(entity(null, TargetType.SUNSET, new BigDecimal("55.6"),
                new BigDecimal("-1.7")));

        assertThat(dto.lunarTideType()).isNull();
        assertThat(dto.lunarPhase()).isNull();
        assertThat(dto.goldenHourStart()).isNull();
        verifyNoInteractions(solarService);
    }

    @Test
    @DisplayName("a dated row carries a lunar phase label")
    void toDtoList_datedRow_hasLunarPhase() {
        when(solarService.goldenBlueWindow(55.6, -1.7, DATE, false)).thenReturn(
                new SolarWindow(null, null, null, null));

        ForecastEvaluationDto dto = dtoOf(solarEntity());

        assertThat(dto.lunarPhase()).isNotNull();
    }

    // ── golden / blue window step ────────────────────────────────────────────

    @Test
    @DisplayName("a sunset row maps the four window boundaries from the solar service, in order")
    void toDtoList_sunsetRow_mapsWindowBoundaries() {
        LocalDateTime blueStart = LocalDateTime.of(2026, 6, 17, 21, 40);
        LocalDateTime blueEnd = LocalDateTime.of(2026, 6, 17, 22, 20);
        LocalDateTime goldenStart = LocalDateTime.of(2026, 6, 17, 20, 10);
        LocalDateTime goldenEnd = LocalDateTime.of(2026, 6, 17, 20, 55);
        when(solarService.goldenBlueWindow(55.6, -1.7, DATE, false))
                .thenReturn(new SolarWindow(blueStart, blueEnd, goldenStart, goldenEnd));

        ForecastEvaluationDto dto = dtoOf(solarEntity());

        assertThat(dto.goldenHourStart()).isEqualTo(goldenStart);
        assertThat(dto.goldenHourEnd()).isEqualTo(goldenEnd);
        assertThat(dto.blueHourStart()).isEqualTo(blueStart);
        assertThat(dto.blueHourEnd()).isEqualTo(blueEnd);
    }

    @Test
    @DisplayName("a sunrise row asks the solar service for the sunrise window")
    void toDtoList_sunriseRow_asksForSunriseWindow() {
        LocalDateTime goldenStart = LocalDateTime.of(2026, 6, 17, 4, 10);
        when(solarService.goldenBlueWindow(55.6, -1.7, DATE, true))
                .thenReturn(new SolarWindow(null, null, goldenStart, null));

        ForecastEvaluationDto dto = dtoOf(entity(DATE, TargetType.SUNRISE, new BigDecimal("55.6"),
                new BigDecimal("-1.7")));

        assertThat(dto.goldenHourStart()).isEqualTo(goldenStart);
    }

    @Test
    @DisplayName("rows without a type, an HOURLY type, a latitude or a longitude have no window and no calculation")
    void toDtoList_rowsThatCannotHaveAWindow_haveNoneAndDoNotCallTheSolarService() {
        ForecastEvaluationEntity noType = entity(DATE, null, new BigDecimal("55.6"), new BigDecimal("-1.7"));
        ForecastEvaluationEntity hourly = entity(DATE, TargetType.HOURLY, new BigDecimal("55.6"),
                new BigDecimal("-1.7"));
        ForecastEvaluationEntity noLat = entity(DATE, TargetType.SUNSET, null, new BigDecimal("-1.7"));
        ForecastEvaluationEntity noLon = entity(DATE, TargetType.SUNSET, new BigDecimal("55.6"), null);

        for (ForecastEvaluationEntity e : new ForecastEvaluationEntity[] {noType, hourly, noLat, noLon}) {
            ForecastEvaluationDto dto = dtoOf(e);
            assertThat(dto.goldenHourStart()).isNull();
            assertThat(dto.goldenHourEnd()).isNull();
            assertThat(dto.blueHourStart()).isNull();
            assertThat(dto.blueHourEnd()).isNull();
        }
        verifyNoInteractions(solarService);
    }

    @Test
    @DisplayName("a failing window calculation leaves all four boundaries null instead of failing the row")
    void toDtoList_windowCalculationFails_leavesBoundariesNull() {
        when(solarService.goldenBlueWindow(55.6, -1.7, DATE, false)).thenThrow(new IllegalStateException("polar"));

        ForecastEvaluationDto dto = dtoOf(solarEntity());

        assertThat(dto.goldenHourStart()).isNull();
        assertThat(dto.goldenHourEnd()).isNull();
        assertThat(dto.blueHourStart()).isNull();
        assertThat(dto.blueHourEnd()).isNull();
    }

    // ── sparse solar-event step ──────────────────────────────────────────────

    private static LocationEvaluationView view(LocalDate date, TargetType type, Instant evaluatedAt) {
        return new LocationEvaluationView(7L, "Bamburgh", 3L, "North East", date, type,
                LocationEvaluationView.Source.CACHED_EVALUATION, 4, "Clear.", 81, 66, null, "msg", "SONNET",
                evaluatedAt, DisplayVerdict.WORTH_IT, null, null, null, null);
    }

    private static LocationEntity bamburgh() {
        return LocationEntity.builder().id(7L).name("Bamburgh").lat(55.6).lon(-1.7).build();
    }

    @Test
    @DisplayName("a sparse sunset row takes the sunset time and azimuth")
    void toSparseListDto_sunset_usesSunsetMaths() {
        LocalDateTime sunset = LocalDateTime.of(2026, 6, 17, 20, 30);
        when(solarService.sunsetUtc(55.6, -1.7, DATE)).thenReturn(sunset);
        when(solarService.sunsetAzimuthDeg(55.6, -1.7, DATE)).thenReturn(305);

        ForecastListDto dto = mapper.toSparseListDto(view(DATE, TargetType.SUNSET, null), bamburgh(), false);

        assertThat(dto.solarEventTime()).isEqualTo(sunset);
        assertThat(dto.azimuthDeg()).isEqualTo(305);
        assertThat(dto.forecastRunAt()).isNull();
    }

    @Test
    @DisplayName("a sparse row with no date, no type or an HOURLY type has no solar event and no calculation")
    void toSparseListDto_rowsWithoutASolarEvent_haveNoTimeOrAzimuth() {
        List<ForecastListDto> dtos = List.of(
                mapper.toSparseListDto(view(null, TargetType.SUNSET, null), bamburgh(), false),
                mapper.toSparseListDto(view(DATE, null, null), bamburgh(), false),
                mapper.toSparseListDto(view(DATE, TargetType.HOURLY, null), bamburgh(), false));
        for (ForecastListDto dto : dtos) {
            assertThat(dto.solarEventTime()).isNull();
            assertThat(dto.azimuthDeg()).isNull();
        }
        verifyNoInteractions(solarService);
    }

    @Test
    @DisplayName("a failure after the sunrise time was derived keeps the time and leaves only the azimuth null")
    void toSparseListDto_azimuthFails_keepsTimeAndNullAzimuth() {
        LocalDateTime sunrise = LocalDateTime.of(2026, 6, 17, 3, 55);
        when(solarService.sunriseUtc(55.6, -1.7, DATE)).thenReturn(sunrise);
        when(solarService.sunriseAzimuthDeg(55.6, -1.7, DATE)).thenThrow(new IllegalStateException("polar"));

        ForecastListDto dto = mapper.toSparseListDto(view(DATE, TargetType.SUNRISE, null), bamburgh(), false);

        assertThat(dto.solarEventTime()).isEqualTo(sunrise);
        assertThat(dto.azimuthDeg()).isNull();
    }

    @Test
    @DisplayName("a failure deriving the sunset time leaves both the time and the azimuth null")
    void toSparseListDto_timeFails_leavesBothNull() {
        when(solarService.sunsetUtc(55.6, -1.7, DATE)).thenThrow(new IllegalStateException("polar"));

        ForecastListDto dto = mapper.toSparseListDto(view(DATE, TargetType.SUNSET, null), bamburgh(), false);

        assertThat(dto.solarEventTime()).isNull();
        assertThat(dto.azimuthDeg()).isNull();
    }

    @Test
    @DisplayName("a sparse LITE row has no potentials or summary; the rating stays")
    void toSparseListDto_lite_hidesProFields() {
        ForecastListDto lite = mapper.toSparseListDto(view(null, null, null), bamburgh(), true);
        ForecastListDto pro = mapper.toSparseListDto(view(null, null, null), bamburgh(), false);

        assertThat(lite.fierySkyPotential()).isNull();
        assertThat(lite.goldenHourPotential()).isNull();
        assertThat(lite.summary()).isNull();
        assertThat(lite.rating()).isEqualTo(4);
        assertThat(pro.fierySkyPotential()).isEqualTo(81);
        assertThat(pro.goldenHourPotential()).isEqualTo(66);
        assertThat(pro.summary()).isEqualTo("Clear.");
    }

    @Test
    @DisplayName("preloaded stability skips are not consulted when no row is dated")
    void toDtoList_undatedRows_doNotLoadStabilitySkips() {
        dtoOf(entity(null, null, null, null));

        verifyNoInteractions(evaluationViewService);
    }
}
