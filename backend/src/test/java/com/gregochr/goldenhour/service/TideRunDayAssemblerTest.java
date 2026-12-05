package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.MarineWaveEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TideExtremeType;
import com.gregochr.goldenhour.model.TideRunDay;
import com.gregochr.goldenhour.model.TideStats;
import com.gregochr.goldenhour.repository.MarineWaveRepository;
import com.gregochr.goldenhour.service.TideDayExtremes.DayTides;
import com.gregochr.goldenhour.service.TideDayExtremes.Point;
import com.gregochr.goldenhour.service.TideRunDayAssembler.RunFrame;
import com.gregochr.goldenhour.service.TideSolarAlignment.DayGeometry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Exact-value tests for {@link TideRunDayAssembler}: how an already-derived day becomes the row's
 * fields. Every expected string is written out by hand. The fixture day is Tuesday 27 January 2026
 * with sunrise 08:10 (490) and sunset 16:30 (990).
 */
@ExtendWith(MockitoExtension.class)
class TideRunDayAssemblerTest {

    private static final LocalDate DATE = LocalDate.of(2026, 1, 27);
    private static final Point HIGH_AT_0840 = new Point(TideExtremeType.HIGH, 520, 5.0);
    private static final Point LOW_AT_1500 = new Point(TideExtremeType.LOW, 900, 0.5);
    private static final DayTides DAY = new DayTides(List.of(HIGH_AT_0840, LOW_AT_1500), 5.0, 0.5);

    @Mock
    private MarineWaveRepository marineWaveRepository;

    private TideRunDayAssembler assembler;
    private LocationEntity whitby;

    @BeforeEach
    void setUp() {
        assembler = new TideRunDayAssembler(marineWaveRepository);
        whitby = LocationEntity.builder().id(1L).name("Whitby").lat(54.5).lon(-0.6).build();
    }

    private static TideStats stats(String avgRange, String springThreshold) {
        return new TideStats(null, null, null, null, 0,
                avgRange == null ? null : new BigDecimal(avgRange), null, null, null, 0, null,
                springThreshold == null ? null : new BigDecimal(springThreshold), null, 0);
    }

    private static MarineWaveEntity wave(Double hs) {
        MarineWaveEntity entity = new MarineWaveEntity();
        entity.setSignificantWaveHeightMetres(hs);
        return entity;
    }

    private void stubWave(TargetType event, Optional<MarineWaveEntity> result) {
        when(marineWaveRepository.findByLocation_IdAndEvaluationDateAndEventType(1L, DATE, event))
                .thenReturn(result);
    }

    // ── assemble: the aligned king peak day ───────────────────────────────────

    @Test
    @DisplayName("assemble builds every field of a king run's aligned peak day")
    void assemble_alignedKingPeakDay_hasEveryField() {
        stubWave(TargetType.SUNRISE, Optional.of(wave(1.0)));
        DayGeometry geo = new DayGeometry(490, 990, HIGH_AT_0840, HIGH_AT_0840);
        RunFrame frame = new RunFrame(whitby, 3, 4.5, stats("4.0", "4.0"), true);

        TideRunDay row = assembler.assemble(frame, DATE, DAY, geo, 2,
                new TideRunDay.RosterAlignment(4, 1, 7));

        assertThat(row).isEqualTo(new TideRunDay(
                "KING RUN", 2, 3, "TUE 27", "Whitby", "4.5 m", "+0.5", "5.0 m", "08:10", "16:30",
                "1.0 m · slight",
                List.of(new TideRunDay.Extreme("H", "08:40"), new TideRunDay.Extreme("L", "15:00")),
                "peak range · HW 30m after sunrise", true, "sunrise",
                new TideRunDay.RosterAlignment(4, 1, 7), true,
                "causeways & foreshore submerged — shoot reflections"));
    }

    // ── assemble: an ordinary day with nothing in the light ───────────────────

    @Test
    @DisplayName("assemble leaves the optional fields null on a spring day with nothing in the light")
    void assemble_springDayNothingInLight_hasNullOptionalFields() {
        stubWave(TargetType.SUNRISE, Optional.empty());
        stubWave(TargetType.SUNSET, Optional.empty());
        DayGeometry geo = new DayGeometry(490, 990, null, null);
        DayTides bare = new DayTides(List.of(), 5.0, 0.5);
        RunFrame frame = new RunFrame(whitby, 1, 4.5, null, false);

        TideRunDay row = assembler.assemble(frame, DATE, bare, geo, 1, null);

        assertThat(row).isEqualTo(new TideRunDay(
                "SPRING RUN", 1, 1, "TUE 27", "Whitby", "4.5 m", null, null, "08:10", "16:30", null,
                List.of(), "no clear tide/sun alignment", false, null, null, false, null));
    }

    @Test
    @DisplayName("assemble on an unaligned day with a water states it in words and claims no phrase")
    void assemble_unalignedDayWithWater_usesTimeOfDayWords() {
        Point farLow = new Point(TideExtremeType.LOW, 700, 0.5);
        stubWave(TargetType.SUNRISE, Optional.empty());
        stubWave(TargetType.SUNSET, Optional.of(wave(2.0)));
        DayGeometry geo = new DayGeometry(490, 990, farLow, null);
        DayTides day = new DayTides(List.of(farLow), 5.0, 0.5);
        RunFrame frame = new RunFrame(whitby, 2, 9.0, null, false);

        TideRunDay row = assembler.assemble(frame, DATE, day, geo, 1, null);

        assertThat(row.verdict()).isEqualTo("LW midday · 3h30 after sunrise");
        assertThat(row.aligned()).isFalse();
        assertThat(row.alignedEvent()).isNull();
        assertThat(row.phrase()).isNull();
        assertThat(row.peak()).isFalse();
        assertThat(row.seas()).isEqualTo("2.0 m · moderate");
    }

    // ── assemble: peak ────────────────────────────────────────────────────────

    @Test
    @DisplayName("assemble never marks a one-day run as its own peak")
    void assemble_oneDayRun_isNotPeak() {
        stubWave(TargetType.SUNRISE, Optional.empty());
        stubWave(TargetType.SUNSET, Optional.empty());
        DayGeometry geo = new DayGeometry(490, 990, null, null);
        RunFrame frame = new RunFrame(whitby, 1, 4.5, null, false);

        assertThat(assembler.assemble(frame, DATE, DAY, geo, 1, null).peak()).isFalse();
    }

    @Test
    @DisplayName("assemble marks the peak only when the day's range matches the run's peak range")
    void assemble_peakOnlyWhenRangeMatches() {
        stubWave(TargetType.SUNRISE, Optional.empty());
        stubWave(TargetType.SUNSET, Optional.empty());
        DayGeometry geo = new DayGeometry(490, 990, null, null);

        TideRunDay matching = assembler.assemble(
                new RunFrame(whitby, 2, 4.5, null, false), DATE, DAY, geo, 1, null);
        TideRunDay smaller = assembler.assemble(
                new RunFrame(whitby, 2, 4.6, null, false), DATE, DAY, geo, 1, null);

        assertThat(matching.peak()).isTrue();
        assertThat(smaller.peak()).isFalse();
    }

    // ── assemble: the high-water chip ─────────────────────────────────────────

    @Test
    @DisplayName("assemble shows the high-water chip only when the high exceeds the spring threshold")
    void assemble_highWaterChip_gatedOnSpringThreshold() {
        stubWave(TargetType.SUNRISE, Optional.empty());
        stubWave(TargetType.SUNSET, Optional.empty());
        DayGeometry geo = new DayGeometry(490, 990, null, null);

        TideRunDay above = assembler.assemble(
                new RunFrame(whitby, 1, 4.5, stats(null, "4.9"), false), DATE, DAY, geo, 1, null);
        TideRunDay equal = assembler.assemble(
                new RunFrame(whitby, 1, 4.5, stats(null, "5.0"), false), DATE, DAY, geo, 1, null);
        TideRunDay noThreshold = assembler.assemble(
                new RunFrame(whitby, 1, 4.5, stats(null, null), false), DATE, DAY, geo, 1, null);

        assertThat(above.highWater()).isEqualTo("5.0 m");
        assertThat(equal.highWater()).isNull();
        assertThat(noThreshold.highWater()).isNull();
    }

    // ── seas ──────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("seas for a water nearer sunset samples sunset first and does not look further")
    void seas_nearerSunset_samplesSunsetOnly() {
        stubWave(TargetType.SUNSET, Optional.of(wave(0.5)));

        String seas = assembler.seas(1L, DATE, new Point(TideExtremeType.LOW, 980, 0.5), 490, 990);

        assertThat(seas).isEqualTo("0.5 m · slight");
        verifyNoMoreInteractions(marineWaveRepository);
    }

    @Test
    @DisplayName("seas falls back to the other event when the preferred one has no sample")
    void seas_preferredMissing_fallsBackToOtherEvent() {
        stubWave(TargetType.SUNSET, Optional.empty());
        stubWave(TargetType.SUNRISE, Optional.of(wave(0.05)));

        String seas = assembler.seas(1L, DATE, new Point(TideExtremeType.LOW, 980, 0.5), 490, 990);

        assertThat(seas).isEqualTo("0.1 m · calm");
    }

    @Test
    @DisplayName("seas treats a sample with no wave height as missing and falls back")
    void seas_sampleWithNullHeight_fallsBack() {
        stubWave(TargetType.SUNRISE, Optional.of(wave(null)));
        stubWave(TargetType.SUNSET, Optional.of(wave(4.0)));

        String seas = assembler.seas(1L, DATE, new Point(TideExtremeType.HIGH, 500, 5.0), 490, 990);

        assertThat(seas).isEqualTo("4.0 m · very rough");
    }

    @Test
    @DisplayName("seas with no named water prefers sunrise")
    void seas_noNearest_prefersSunrise() {
        stubWave(TargetType.SUNRISE, Optional.of(wave(1.0)));

        assertThat(assembler.seas(1L, DATE, null, 490, 990)).isEqualTo("1.0 m · slight");
    }

    @Test
    @DisplayName("seas is null when neither event has a sample")
    void seas_noSamples_isNull() {
        stubWave(TargetType.SUNRISE, Optional.empty());
        stubWave(TargetType.SUNSET, Optional.empty());

        assertThat(assembler.seas(1L, DATE, null, 490, 990)).isNull();
    }

    // ── rangeAnomaly ──────────────────────────────────────────────────────────

    @Test
    @DisplayName("rangeAnomaly with no historical mean is null")
    void rangeAnomaly_noMean_isNull() {
        assertThat(TideRunDayAssembler.rangeAnomaly(4.5, null)).isNull();
    }

    @Test
    @DisplayName("rangeAnomaly smaller than 0.05 m is not worth saying")
    void rangeAnomaly_belowThreshold_isNull() {
        assertThat(TideRunDayAssembler.rangeAnomaly(4.5, new BigDecimal("4.46"))).isNull();
        assertThat(TideRunDayAssembler.rangeAnomaly(4.5, new BigDecimal("4.5"))).isNull();
    }

    @Test
    @DisplayName("rangeAnomaly above the mean is signed with a plus")
    void rangeAnomaly_aboveMean_isPlusSigned() {
        assertThat(TideRunDayAssembler.rangeAnomaly(4.5, new BigDecimal("4.0"))).isEqualTo("+0.5");
    }

    @Test
    @DisplayName("rangeAnomaly below the mean is signed with a minus")
    void rangeAnomaly_belowMean_isMinusSigned() {
        assertThat(TideRunDayAssembler.rangeAnomaly(3.0, new BigDecimal("4.0"))).isEqualTo("-1.0");
    }
}
