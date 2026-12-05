package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.CloudApproachDetails;
import com.gregochr.goldenhour.entity.DirectionalCloudDetails;
import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.InversionDetails;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LunarTideType;
import com.gregochr.goldenhour.entity.StormSurgeDetails;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TideDetails;
import com.gregochr.goldenhour.entity.TideState;
import com.gregochr.goldenhour.entity.TriageDetails;
import com.gregochr.goldenhour.model.ForecastBluebellLookup.BluebellInfo;
import com.gregochr.goldenhour.model.ForecastEvaluationDtoAssembler.LightWindows;
import com.gregochr.goldenhour.model.ForecastWaveLookup.WaveInfo;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Exact-value tests for {@link ForecastEvaluationDtoAssembler}: field-for-field wiring of the flattened
 * detail groups and the resolved extras, the Pro-only role shaping, and the triage reason and message
 * branches.
 */
class ForecastEvaluationDtoAssemblerTest {

    private static final LocalDateTime HIGH_TIDE = LocalDateTime.of(2026, 6, 17, 20, 5);
    private static final LocalDateTime LOW_TIDE = LocalDateTime.of(2026, 6, 17, 13, 50);
    private static final LightWindows LIGHT = new LightWindows(
            LocalDateTime.of(2026, 6, 17, 20, 10), LocalDateTime.of(2026, 6, 17, 20, 55),
            LocalDateTime.of(2026, 6, 17, 21, 40), LocalDateTime.of(2026, 6, 17, 22, 20));
    private static final BluebellInfo BLUEBELL = new BluebellInfo(4, "Carpet.", "WOODLAND");
    private static final WaveInfo WAVE = new WaveInfo(2.6, "rough");

    private static ForecastEvaluationEntity entity(TriageDetails triage) {
        ForecastEvaluationEntity e = new ForecastEvaluationEntity();
        e.setId(11L);
        e.setLocation(LocationEntity.builder().id(7L).name("Bamburgh").lat(55.6).lon(-1.7).build());
        e.setLocationLat(new BigDecimal("55.601234"));
        e.setLocationLon(new BigDecimal("-1.709876"));
        e.setTargetDate(LocalDate.of(2026, 6, 17));
        e.setTargetType(TargetType.SUNSET);
        e.setForecastRunAt(LocalDateTime.of(2026, 6, 16, 21, 0));
        e.setDaysAhead(1);
        e.setRating(4);
        e.setFierySkyPotential(81);
        e.setGoldenHourPotential(66);
        e.setSummary("Broken high cloud lights up.");
        e.setHeadline("Worth the early start.");
        e.setSolarEventTime(LocalDateTime.of(2026, 6, 17, 20, 30));
        e.setAzimuthDeg(305);
        e.setLowCloud(10);
        e.setMidCloud(20);
        e.setHighCloud(70);
        e.setMistPotential("LIKELY");
        e.setTide(TideDetails.builder().state(TideState.HIGH).nextHighTime(HIGH_TIDE)
                .nextHighHeightMetres(new BigDecimal("4.80")).nextLowTime(LOW_TIDE)
                .nextLowHeightMetres(new BigDecimal("0.60")).aligned(true).build());
        e.setDirectionalCloud(DirectionalCloudDetails.builder().solarLow(1).solarMid(2).solarHigh(3)
                .antisolarLow(4).antisolarMid(5).antisolarHigh(6).build());
        e.setCloudApproach(CloudApproachDetails.builder().solarTrendEventLowCloud(7)
                .solarTrendEarliestLowCloud(8).solarTrendBuilding(true).upwindCurrentLowCloud(9)
                .upwindEventLowCloud(10).upwindDistanceKm(35).build());
        e.setSurge(StormSurgeDetails.builder().totalMetres(0.4).pressureMetres(0.3).windMetres(0.1)
                .riskLevel("LOW").adjustedRangeMetres(5.1).astronomicalRangeMetres(4.7).build());
        e.setInversion(InversionDetails.builder().score(6).potential("MODERATE").build());
        e.setTriage(triage);
        return e;
    }

    private static ForecastEvaluationDto assemble(ForecastEvaluationEntity e, boolean lite) {
        return ForecastEvaluationDtoAssembler.assemble(e, lite, LunarTideType.KING_TIDE, "Full Moon", LIGHT,
                BLUEBELL, WAVE);
    }

    @Test
    @DisplayName("a PRO row carries every persisted field, detail group and resolved extra")
    void assemble_proRow_carriesEveryField() {
        ForecastEvaluationDto dto = assemble(entity(null), false);

        assertThat(dto.id()).isEqualTo(11L);
        assertThat(dto.locationName()).isEqualTo("Bamburgh");
        assertThat(dto.locationLat()).isEqualByComparingTo("55.601234");
        assertThat(dto.locationLon()).isEqualByComparingTo("-1.709876");
        assertThat(dto.targetDate()).isEqualTo(LocalDate.of(2026, 6, 17));
        assertThat(dto.targetType()).isEqualTo(TargetType.SUNSET);
        assertThat(dto.forecastRunAt()).isEqualTo(LocalDateTime.of(2026, 6, 16, 21, 0));
        assertThat(dto.daysAhead()).isEqualTo(1);
        assertThat(dto.rating()).isEqualTo(4);
        assertThat(dto.fierySkyPotential()).isEqualTo(81);
        assertThat(dto.goldenHourPotential()).isEqualTo(66);
        assertThat(dto.summary()).isEqualTo("Broken high cloud lights up.");
        assertThat(dto.headline()).isEqualTo("Worth the early start.");
        assertThat(dto.solarEventTime()).isEqualTo(LocalDateTime.of(2026, 6, 17, 20, 30));
        assertThat(dto.azimuthDeg()).isEqualTo(305);
        assertThat(dto.lowCloud()).isEqualTo(10);
        assertThat(dto.midCloud()).isEqualTo(20);
        assertThat(dto.highCloud()).isEqualTo(70);
        assertThat(dto.mistPotential()).isEqualTo("LIKELY");
    }

    @Test
    @DisplayName("a PRO row carries tide state, times, heights and the tide match")
    void assemble_proRow_carriesTideGroup() {
        ForecastEvaluationDto dto = assemble(entity(null), false);

        assertThat(dto.tideState()).isEqualTo(TideState.HIGH);
        assertThat(dto.nextHighTideTime()).isEqualTo(HIGH_TIDE);
        assertThat(dto.nextHighTideHeightMetres()).isEqualByComparingTo("4.80");
        assertThat(dto.nextLowTideTime()).isEqualTo(LOW_TIDE);
        assertThat(dto.nextLowTideHeightMetres()).isEqualByComparingTo("0.60");
        assertThat(dto.tideAligned()).isTrue();
    }

    @Test
    @DisplayName("a row maps the directional cloud, approach, surge and inversion groups to their own fields")
    void assemble_detailGroups_mapToTheirOwnFields() {
        ForecastEvaluationDto dto = assemble(entity(null), false);

        assertThat(dto.solarLowCloud()).isEqualTo(1);
        assertThat(dto.solarMidCloud()).isEqualTo(2);
        assertThat(dto.solarHighCloud()).isEqualTo(3);
        assertThat(dto.antisolarLowCloud()).isEqualTo(4);
        assertThat(dto.antisolarMidCloud()).isEqualTo(5);
        assertThat(dto.antisolarHighCloud()).isEqualTo(6);
        assertThat(dto.solarTrendEventLowCloud()).isEqualTo(7);
        assertThat(dto.solarTrendEarliestLowCloud()).isEqualTo(8);
        assertThat(dto.solarTrendBuilding()).isTrue();
        assertThat(dto.upwindCurrentLowCloud()).isEqualTo(9);
        assertThat(dto.upwindEventLowCloud()).isEqualTo(10);
        assertThat(dto.upwindDistanceKm()).isEqualTo(35);
        assertThat(dto.surgeTotalMetres()).isEqualTo(0.4);
        assertThat(dto.surgePressureMetres()).isEqualTo(0.3);
        assertThat(dto.surgeWindMetres()).isEqualTo(0.1);
        assertThat(dto.surgeRiskLevel()).isEqualTo("LOW");
        assertThat(dto.surgeAdjustedRangeMetres()).isEqualTo(5.1);
        assertThat(dto.surgeAstronomicalRangeMetres()).isEqualTo(4.7);
        assertThat(dto.inversionScore()).isEqualTo(6);
        assertThat(dto.inversionPotential()).isEqualTo("MODERATE");
    }

    @Test
    @DisplayName("the resolved lunar, light, bluebell and wave extras land in their own fields")
    void assemble_resolvedExtras_landInTheirOwnFields() {
        ForecastEvaluationDto dto = assemble(entity(null), false);

        assertThat(dto.lunarTideType()).isEqualTo(LunarTideType.KING_TIDE);
        assertThat(dto.lunarPhase()).isEqualTo("Full Moon");
        assertThat(dto.goldenHourStart()).isEqualTo(LocalDateTime.of(2026, 6, 17, 20, 10));
        assertThat(dto.goldenHourEnd()).isEqualTo(LocalDateTime.of(2026, 6, 17, 20, 55));
        assertThat(dto.blueHourStart()).isEqualTo(LocalDateTime.of(2026, 6, 17, 21, 40));
        assertThat(dto.blueHourEnd()).isEqualTo(LocalDateTime.of(2026, 6, 17, 22, 20));
        assertThat(dto.bluebellScore()).isEqualTo(4);
        assertThat(dto.bluebellSummary()).isEqualTo("Carpet.");
        assertThat(dto.bluebellExposure()).isEqualTo("WOODLAND");
        assertThat(dto.significantWaveHeightMetres()).isEqualTo(2.6);
        assertThat(dto.seaState()).isEqualTo("rough");
    }

    @Test
    @DisplayName("a LITE row has null scores, summary, headline, tide heights and tide match; the rest stays")
    void assemble_liteRow_nullsOnlyTheProFields() {
        ForecastEvaluationDto dto = assemble(entity(null), true);

        assertThat(dto.fierySkyPotential()).isNull();
        assertThat(dto.goldenHourPotential()).isNull();
        assertThat(dto.summary()).isNull();
        assertThat(dto.headline()).isNull();
        assertThat(dto.nextHighTideHeightMetres()).isNull();
        assertThat(dto.nextLowTideHeightMetres()).isNull();
        assertThat(dto.tideAligned()).isNull();
        assertThat(dto.rating()).isEqualTo(4);
        assertThat(dto.tideState()).isEqualTo(TideState.HIGH);
        assertThat(dto.nextHighTideTime()).isEqualTo(HIGH_TIDE);
        assertThat(dto.nextLowTideTime()).isEqualTo(LOW_TIDE);
        assertThat(dto.surgeRiskLevel()).isEqualTo("LOW");
    }

    @Test
    @DisplayName("a row with no detail groups maps every group field to null")
    void assemble_noDetailGroups_mapsGroupFieldsToNull() {
        ForecastEvaluationEntity bare = new ForecastEvaluationEntity();

        ForecastEvaluationDto dto = ForecastEvaluationDtoAssembler.assemble(bare, false, null, null,
                LightWindows.NONE, BluebellInfo.NONE, WaveInfo.NONE);

        assertThat(dto.tideState()).isNull();
        assertThat(dto.solarLowCloud()).isNull();
        assertThat(dto.upwindDistanceKm()).isNull();
        assertThat(dto.surgeTotalMetres()).isNull();
        assertThat(dto.inversionScore()).isNull();
        assertThat(dto.triageReason()).isNull();
        assertThat(dto.triageMessage()).isNull();
        assertThat(dto.lunarTideType()).isNull();
        assertThat(dto.goldenHourStart()).isNull();
        assertThat(dto.bluebellScore()).isNull();
        assertThat(dto.seaState()).isNull();
    }

    // ── triage ───────────────────────────────────────────────────────────────

    private static TriageDetails triage(TriageReason reason) {
        return TriageDetails.builder().reason(reason).message("Stood down.").build();
    }

    @Test
    @DisplayName("a PRO reader gets a tide-misaligned stand-down with its reason and message")
    void assemble_tideMisalignedPro_keepsReasonAndMessage() {
        ForecastEvaluationDto dto = assemble(entity(triage(TriageReason.TIDE_MISALIGNED)), false);

        assertThat(dto.triageReason()).isEqualTo(TriageReason.TIDE_MISALIGNED);
        assertThat(dto.triageMessage()).isEqualTo("Stood down.");
    }

    @Test
    @DisplayName("a LITE reader gets a tide-misaligned stand-down as GENERIC with no message")
    void assemble_tideMisalignedLite_isGenericWithNoMessage() {
        ForecastEvaluationDto dto = assemble(entity(triage(TriageReason.TIDE_MISALIGNED)), true);

        assertThat(dto.triageReason()).isEqualTo(TriageReason.GENERIC);
        assertThat(dto.triageMessage()).isNull();
    }

    @Test
    @DisplayName("a LITE reader keeps the reason and message of any other stand-down")
    void assemble_otherReasonLite_keepsReasonAndMessage() {
        ForecastEvaluationDto dto = assemble(entity(triage(TriageReason.GENERIC)), true);

        assertThat(dto.triageReason()).isEqualTo(TriageReason.GENERIC);
        assertThat(dto.triageMessage()).isEqualTo("Stood down.");
    }

    @Test
    @DisplayName("servedMessage keeps the message of a PRO reader and a LITE reader with no reason")
    void servedMessage_noTideReason_keepsMessage() {
        assertThat(ForecastEvaluationDtoAssembler.servedMessage(false, triage(TriageReason.TIDE_MISALIGNED)))
                .isEqualTo("Stood down.");
        assertThat(ForecastEvaluationDtoAssembler.servedMessage(true, triage(null))).isEqualTo("Stood down.");
    }

    @Test
    @DisplayName("proOnly hides the value from a LITE reader and passes it to everyone else")
    void proOnly_hidesFromLiteOnly() {
        assertThat(ForecastEvaluationDtoAssembler.proOnly(true, 81)).isNull();
        assertThat(ForecastEvaluationDtoAssembler.proOnly(false, 81)).isEqualTo(81);
        assertThat(ForecastEvaluationDtoAssembler.proOnly(false, (Integer) null)).isNull();
    }
}
