package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.entity.TideExtremeType;
import com.gregochr.goldenhour.model.TideRunDay;
import com.gregochr.goldenhour.repository.MarineWaveRepository;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.OptionalDouble;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Exact-value tests for the named steps {@link TideRunBuilder}'s public methods are made of:
 * guarding the input, fetching a UTC window that covers the local days, choosing the
 * representative, dropping undrawable days, numbering the rows and deriving the event waters.
 *
 * <p>January dates keep UTC and Europe/London equal; the two clock-change tests use the real change
 * days. Every expected value is written out by hand.
 */
@ExtendWith(MockitoExtension.class)
class TideRunBuilderStepsTest {

    private static final LocalDate JAN_27 = LocalDate.of(2026, 1, 27);
    private static final LocalDate JAN_28 = LocalDate.of(2026, 1, 28);
    private static final LocalDate JAN_29 = LocalDate.of(2026, 1, 29);

    @Mock
    private TideExtremeRepository tideExtremeRepository;

    @Mock
    private MarineWaveRepository marineWaveRepository;

    @Mock
    private TideService tideService;

    @Mock
    private SolarService solarService;

    private TideRunBuilder builder;
    private LocationEntity whitby;
    private LocationEntity seaham;

    @BeforeEach
    void setUp() {
        builder = new TideRunBuilder(tideExtremeRepository, marineWaveRepository, tideService,
                solarService, "");
        whitby = LocationEntity.builder().id(1L).name("Whitby").lat(54.5).lon(-0.6).build();
        seaham = LocationEntity.builder().id(2L).name("Seaham").lat(54.8).lon(-1.3).build();
    }

    private static TideExtremeEntity extreme(Long id, LocalDateTime utc, TideExtremeType type, String m) {
        return TideExtremeEntity.builder().locationId(id).eventTime(utc).type(type)
                .heightMetres(new BigDecimal(m)).build();
    }

    private static TideExtremeEntity high(Long id, LocalDateTime utc, String metres) {
        return extreme(id, utc, TideExtremeType.HIGH, metres);
    }

    private static TideExtremeEntity low(Long id, LocalDateTime utc, String metres) {
        return extreme(id, utc, TideExtremeType.LOW, metres);
    }

    private void stubWindow(List<Long> ids, LocalDateTime from, LocalDateTime to,
            List<TideExtremeEntity> rows) {
        when(tideExtremeRepository.findByLocationIdInAndEventTimeBetweenOrderByEventTimeAsc(
                ids, from, to)).thenReturn(rows);
    }

    private void stubWinterSun(LocalDate date) {
        when(solarService.sunriseUtc(54.5, -0.6, date)).thenReturn(date.atTime(8, 10));
        when(solarService.sunsetUtc(54.5, -0.6, date)).thenReturn(date.atTime(16, 30));
    }

    private void verifyNothingTouched() {
        verifyNoInteractions(tideExtremeRepository, marineWaveRepository, tideService, solarService);
    }

    // ── the input guard, shared by buildWithEventWaters and peakRange ─────────

    @Test
    @DisplayName("buildWithEventWaters with null dates is empty and reads nothing")
    void buildWithEventWaters_nullDates_isEmpty() {
        assertThat(builder.buildWithEventWaters(null, List.of(whitby), false))
                .isEqualTo(new TideRunBuilder.RunBuild(Map.of(), Map.of()));
        verifyNothingTouched();
    }

    @Test
    @DisplayName("buildWithEventWaters with no dates is empty and reads nothing")
    void buildWithEventWaters_emptyDates_isEmpty() {
        assertThat(builder.buildWithEventWaters(List.of(), List.of(whitby), false))
                .isEqualTo(new TideRunBuilder.RunBuild(Map.of(), Map.of()));
        verifyNothingTouched();
    }

    @Test
    @DisplayName("buildWithEventWaters with null locations is empty and reads nothing")
    void buildWithEventWaters_nullLocations_isEmpty() {
        assertThat(builder.buildWithEventWaters(List.of(JAN_27), null, false))
                .isEqualTo(new TideRunBuilder.RunBuild(Map.of(), Map.of()));
        verifyNothingTouched();
    }

    @Test
    @DisplayName("buildWithEventWaters with no locations is empty and reads nothing")
    void buildWithEventWaters_emptyLocations_isEmpty() {
        assertThat(builder.buildWithEventWaters(List.of(JAN_27), List.of(), false))
                .isEqualTo(new TideRunBuilder.RunBuild(Map.of(), Map.of()));
        verifyNothingTouched();
    }

    @Test
    @DisplayName("peakRange with null dates is empty and reads nothing")
    void peakRange_nullDates_isEmpty() {
        assertThat(builder.peakRange(null, List.of(whitby))).isEmpty();
        verifyNothingTouched();
    }

    @Test
    @DisplayName("peakRange with no dates is empty and reads nothing")
    void peakRange_emptyDates_isEmpty() {
        assertThat(builder.peakRange(List.of(), List.of(whitby))).isEmpty();
        verifyNothingTouched();
    }

    @Test
    @DisplayName("peakRange with null locations is empty and reads nothing")
    void peakRange_nullLocations_isEmpty() {
        assertThat(builder.peakRange(List.of(JAN_27), null)).isEmpty();
        verifyNothingTouched();
    }

    @Test
    @DisplayName("peakRange with no locations is empty and reads nothing")
    void peakRange_emptyLocations_isEmpty() {
        assertThat(builder.peakRange(List.of(JAN_27), List.of())).isEmpty();
        verifyNothingTouched();
    }

    @Test
    @DisplayName("a roster whose locations have no ids is empty without any fetch")
    void buildWithEventWaters_noLocationHasAnId_isEmptyWithoutFetching() {
        LocationEntity unsaved = LocationEntity.builder().name("Unsaved").lat(54.0).lon(-1.0).build();

        assertThat(builder.buildWithEventWaters(List.of(JAN_27), List.of(unsaved), false))
                .isEqualTo(new TideRunBuilder.RunBuild(Map.of(), Map.of()));
        verifyNothingTouched();
    }

    @Test
    @DisplayName("a fetch that returns no rows is empty and never asks for stats or solar times")
    void buildWithEventWaters_noRows_isEmpty() {
        stubWindow(List.of(1L), JAN_27.atStartOfDay(), JAN_28.atStartOfDay(), List.of());

        assertThat(builder.buildWithEventWaters(List.of(JAN_27), List.of(whitby), false))
                .isEqualTo(new TideRunBuilder.RunBuild(Map.of(), Map.of()));
        verifyNoInteractions(tideService, solarService, marineWaveRepository);
    }

    @Test
    @DisplayName("peakRange when no location has a drawable day is empty")
    void peakRange_noDrawableDay_isEmpty() {
        stubWindow(List.of(1L), JAN_27.atStartOfDay(), JAN_28.atStartOfDay(),
                List.of(high(1L, JAN_27.atTime(10, 0), "5.0")));

        assertThat(builder.peakRange(List.of(JAN_27), List.of(whitby))).isEmpty();
    }

    @Test
    @DisplayName("buildWithEventWaters when no location has a drawable day is empty and reads no stats")
    void buildWithEventWaters_noDrawableDay_isEmpty() {
        stubWindow(List.of(1L), JAN_27.atStartOfDay(), JAN_28.atStartOfDay(),
                List.of(low(1L, JAN_27.atTime(10, 0), "0.5")));

        assertThat(builder.buildWithEventWaters(List.of(JAN_27), List.of(whitby), false))
                .isEqualTo(new TideRunBuilder.RunBuild(Map.of(), Map.of()));
        verifyNoInteractions(tideService, solarService);
    }

    // ── the fetch window ──────────────────────────────────────────────────────

    @Test
    @DisplayName("the fetch window on the spring clock change runs from 00:00 UTC to 23:00 UTC the next day")
    void dailyRangesAt_springClockChange_fetchesTheBstWindow() {
        LocalDate march29 = LocalDate.of(2026, 3, 29);
        LocalDate march30 = LocalDate.of(2026, 3, 30);
        // 01:30 UTC on the 29th is 02:30 BST; 05:00 UTC is 06:00 BST.
        stubWindow(List.of(1L), LocalDateTime.of(2026, 3, 29, 0, 0),
                LocalDateTime.of(2026, 3, 30, 23, 0), List.of(
                        low(1L, LocalDateTime.of(2026, 3, 29, 1, 30), "0.5"),
                        high(1L, LocalDateTime.of(2026, 3, 29, 5, 0), "5.0"),
                        high(1L, LocalDateTime.of(2026, 3, 30, 5, 0), "6.0"),
                        low(1L, LocalDateTime.of(2026, 3, 30, 11, 0), "0.5")));

        Map<LocalDate, Double> ranges = builder.dailyRangesAt(whitby,
                List.of(march30, march29, march29));

        assertThat(ranges).containsExactly(Map.entry(march29, 4.5), Map.entry(march30, 5.5));
    }

    @Test
    @DisplayName("the fetch window on the autumn clock change runs from 23:00 UTC the day before to 00:00 UTC")
    void peakRangeAt_autumnClockChange_fetchesTheGmtWindow() {
        LocalDate oct25 = LocalDate.of(2026, 10, 25);
        stubWindow(List.of(1L), LocalDateTime.of(2026, 10, 24, 23, 0),
                LocalDateTime.of(2026, 10, 26, 0, 0), List.of(
                        low(1L, LocalDateTime.of(2026, 10, 24, 23, 30), "0.25"),
                        high(1L, LocalDateTime.of(2026, 10, 25, 6, 0), "5.25")));

        assertThat(builder.peakRangeAt(whitby, List.of(oct25))).hasValue(5.0);
    }

    // ── dailyRangesAt and peakRangeAt guards ──────────────────────────────────

    @Test
    @DisplayName("dailyRangesAt with no representative is empty and reads nothing")
    void dailyRangesAt_nullRepresentative_isEmpty() {
        assertThat(builder.dailyRangesAt(null, List.of(JAN_27))).isEmpty();
        verifyNothingTouched();
    }

    @Test
    @DisplayName("dailyRangesAt with null dates is empty and reads nothing")
    void dailyRangesAt_nullDates_isEmpty() {
        assertThat(builder.dailyRangesAt(whitby, null)).isEmpty();
        verifyNothingTouched();
    }

    @Test
    @DisplayName("dailyRangesAt with no dates is empty and reads nothing")
    void dailyRangesAt_emptyDates_isEmpty() {
        assertThat(builder.dailyRangesAt(whitby, List.of())).isEmpty();
        verifyNothingTouched();
    }

    @Test
    @DisplayName("dailyRangesAt leaves out a day with no stored extremes rather than reporting zero")
    void dailyRangesAt_undrawableDay_isAbsent() {
        stubWindow(List.of(1L), JAN_27.atStartOfDay(), JAN_29.plusDays(1).atStartOfDay(), List.of(
                high(1L, JAN_27.atTime(10, 0), "5.0"), low(1L, JAN_27.atTime(16, 0), "0.5"),
                high(1L, JAN_29.atTime(10, 0), "4.0"), low(1L, JAN_29.atTime(16, 0), "1.0")));

        assertThat(builder.dailyRangesAt(whitby, List.of(JAN_29, JAN_28, JAN_27)))
                .containsExactly(Map.entry(JAN_27, 4.5), Map.entry(JAN_29, 3.0));
    }

    @Test
    @DisplayName("dailyRangesAt when nothing is stored is empty")
    void dailyRangesAt_nothingStored_isEmpty() {
        stubWindow(List.of(1L), JAN_27.atStartOfDay(), JAN_28.atStartOfDay(), List.of());

        assertThat(builder.dailyRangesAt(whitby, List.of(JAN_27))).isEmpty();
    }

    @Test
    @DisplayName("peakRangeAt with no representative is empty and reads nothing")
    void peakRangeAt_nullRepresentative_isEmpty() {
        assertThat(builder.peakRangeAt(null, List.of(JAN_27))).isEqualTo(OptionalDouble.empty());
        verifyNothingTouched();
    }

    @Test
    @DisplayName("peakRangeAt with null dates is empty and reads nothing")
    void peakRangeAt_nullDates_isEmpty() {
        assertThat(builder.peakRangeAt(whitby, null)).isEqualTo(OptionalDouble.empty());
        verifyNothingTouched();
    }

    @Test
    @DisplayName("peakRangeAt with no dates is empty and reads nothing")
    void peakRangeAt_emptyDates_isEmpty() {
        assertThat(builder.peakRangeAt(whitby, List.of())).isEqualTo(OptionalDouble.empty());
        verifyNothingTouched();
    }

    @Test
    @DisplayName("peakRangeAt is the biggest range across the dates")
    void peakRangeAt_twoDays_isTheBigger() {
        stubWindow(List.of(1L), JAN_27.atStartOfDay(), JAN_28.plusDays(1).atStartOfDay(), List.of(
                high(1L, JAN_27.atTime(10, 0), "5.0"), low(1L, JAN_27.atTime(16, 0), "0.5"),
                high(1L, JAN_28.atTime(10, 0), "6.0"), low(1L, JAN_28.atTime(16, 0), "0.5")));

        assertThat(builder.peakRangeAt(whitby, List.of(JAN_27, JAN_28))).hasValue(5.5);
    }

    // ── peakRange ─────────────────────────────────────────────────────────────

    @Test
    @DisplayName("peakRange names the representative with the biggest day and that day's range")
    void peakRange_twoLocations_namesTheBiggerRepresentative() {
        stubWindow(List.of(1L, 2L), JAN_27.atStartOfDay(), JAN_28.atStartOfDay(), List.of(
                high(1L, JAN_27.atTime(10, 0), "3.0"), low(1L, JAN_27.atTime(16, 0), "1.0"),
                high(2L, JAN_27.atTime(10, 0), "5.0"), low(2L, JAN_27.atTime(16, 0), "0.5")));

        Optional<TideRunBuilder.RunPeak> peak = builder.peakRange(List.of(JAN_27),
                List.of(whitby, seaham));

        assertThat(peak).contains(new TideRunBuilder.RunPeak(seaham, 4.5));
    }

    // ── a whole run, through every step ───────────────────────────────────────

    @Test
    @DisplayName("buildWithEventWaters drops an undrawable day, renumbers the rest and derives the event waters")
    void buildWithEventWaters_dropsUndrawableDay_andRenumbers() {
        stubWindow(List.of(1L), JAN_27.atStartOfDay(), JAN_29.plusDays(1).atStartOfDay(),
                new ArrayList<>(List.of(
                        low(1L, JAN_27.atTime(4, 30), "1.0"),
                        high(1L, JAN_27.atTime(8, 40), "4.0"),
                        low(1L, JAN_27.atTime(17, 50), "1.0"),
                        high(1L, JAN_28.atTime(9, 0), "5.0"),
                        low(1L, JAN_29.atTime(5, 0), "0.5"),
                        high(1L, JAN_29.atTime(9, 15), "6.0"),
                        low(1L, JAN_29.atTime(18, 0), "0.5"))));
        stubWinterSun(JAN_27);
        stubWinterSun(JAN_29);

        TideRunBuilder.RunBuild run = builder.buildWithEventWaters(
                List.of(JAN_29, JAN_27, JAN_28, JAN_27), List.of(whitby), false);

        assertThat(run.days()).containsOnlyKeys(JAN_27, JAN_29);
        assertThat(run.days().get(JAN_27)).isEqualTo(new TideRunDay(
                "SPRING RUN", 1, 2, "TUE 27", "Whitby", "3.0 m", null, null, "08:10", "16:30", null,
                List.of(new TideRunDay.Extreme("L", "04:30"), new TideRunDay.Extreme("H", "08:40"),
                        new TideRunDay.Extreme("L", "17:50")),
                "HW 08:40 · 30m after sunrise", true, "sunrise",
                new TideRunDay.RosterAlignment(1, 0, 1), false,
                "causeways & foreshore submerged — shoot reflections"));
        assertThat(run.days().get(JAN_29)).isEqualTo(new TideRunDay(
                "SPRING RUN", 2, 2, "THU 29", "Whitby", "5.5 m", null, null, "08:10", "16:30", null,
                List.of(new TideRunDay.Extreme("L", "05:00"), new TideRunDay.Extreme("H", "09:15"),
                        new TideRunDay.Extreme("L", "18:00")),
                "peak range · HW 1h05 after sunrise", false, null,
                new TideRunDay.RosterAlignment(0, 0, 1), true, null));
        assertThat(run.eventWaters()).containsExactly(
                Map.entry(JAN_27, new TideRunBuilder.EventWaters(
                        new TideRunBuilder.EventWater(520, 30L, true),
                        new TideRunBuilder.EventWater(520, -470L, false))),
                Map.entry(JAN_29, new TideRunBuilder.EventWaters(
                        new TideRunBuilder.EventWater(555, 65L, false),
                        new TideRunBuilder.EventWater(555, -435L, false))));
    }

    @Test
    @DisplayName("build returns exactly the days of buildWithEventWaters, with a KING RUN row spelled out")
    void build_kingRun_isLabelledAndMatchesBuildWithEventWaters() {
        stubWindow(List.of(1L), JAN_27.atStartOfDay(), JAN_28.atStartOfDay(), List.of(
                low(1L, JAN_27.atTime(4, 30), "1.0"), high(1L, JAN_27.atTime(8, 40), "4.0"),
                low(1L, JAN_27.atTime(17, 50), "1.0")));
        stubWinterSun(JAN_27);

        Map<LocalDate, TideRunDay> days = builder.build(List.of(JAN_27), List.of(whitby), true);
        Map<LocalDate, TideRunDay> viaEventWaters = builder
                .buildWithEventWaters(List.of(JAN_27), List.of(whitby), true).days();

        assertThat(days).isEqualTo(viaEventWaters);
        assertThat(days.get(JAN_27)).isEqualTo(new TideRunDay(
                "KING RUN", 1, 1, "TUE 27", "Whitby", "3.0 m", null, null, "08:10", "16:30", null,
                List.of(new TideRunDay.Extreme("L", "04:30"), new TideRunDay.Extreme("H", "08:40"),
                        new TideRunDay.Extreme("L", "17:50")),
                "HW 08:40 · 30m after sunrise", true, "sunrise",
                new TideRunDay.RosterAlignment(1, 0, 1), false,
                "causeways & foreshore submerged — shoot reflections"));
    }
}
