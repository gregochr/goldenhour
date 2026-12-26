package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.LunarTideType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.entity.TideExtremeType;
import com.gregochr.goldenhour.entity.TideState;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.BriefingWindowTide;
import com.gregochr.goldenhour.model.TideDerivation;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import com.gregochr.goldenhour.service.BriefingSlotTideFacts.CurveFacts;
import com.gregochr.goldenhour.service.BriefingSlotTideFacts.GatedHeightFlags;
import com.gregochr.goldenhour.service.BriefingSlotTideFacts.NearestTide;
import com.gregochr.goldenhour.service.BriefingSlotTideFacts.TideResult;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Exact-value tests for {@link BriefingSlotTideFacts}, one case per branch.
 */
@ExtendWith(MockitoExtension.class)
class BriefingSlotTideFactsTest {

    /** A winter date, so Europe/London local time equals UTC and clock times are easy to read. */
    private static final LocalDateTime NINE_AM = LocalDateTime.of(2026, 1, 27, 9, 0);

    @Mock
    private LocationService locationService;
    @Mock
    private TideFactDeriver tideFactDeriver;
    @Mock
    private TideExtremeRepository tideExtremeRepository;

    private BriefingSlotTideFacts facts;

    @BeforeEach
    void setUp() {
        facts = new BriefingSlotTideFacts(locationService, tideFactDeriver, tideExtremeRepository);
    }

    private static LocationEntity coastal(Set<TideType> wanted) {
        return LocationEntity.builder()
                .id(10L).name("Bamburgh").lat(55.6).lon(-1.7)
                .locationType(Set.of(LocationType.SEASCAPE))
                .tideType(wanted)
                .solarEventType(Set.of())
                .enabled(true)
                .createdAt(LocalDateTime.of(2026, 1, 1, 0, 0))
                .build();
    }

    private static TideDerivation derivation(TideState state, boolean aligned,
            LocalDateTime nearestHigh, LocalDateTime nearestLow, boolean p95, boolean spring) {
        return new TideDerivation(state, nearestHigh, new BigDecimal("5.50"), nearestLow,
                new BigDecimal("0.50"), aligned, false, nearestHigh, nearestLow,
                LunarTideType.SPRING_TIDE, "FULL_MOON", Boolean.TRUE, p95, spring,
                new BigDecimal("5.00"), new BigDecimal("4.00"), aligned ? 0.75 : null);
    }

    private static TideExtremeEntity extreme(TideExtremeType type, LocalDateTime utc, double m) {
        TideExtremeEntity e = new TideExtremeEntity();
        e.setType(type);
        e.setEventTime(utc);
        e.setHeightMetres(BigDecimal.valueOf(m));
        return e;
    }

    @Nested
    @DisplayName("gatedHeightFlags")
    class GatedHeightFlagsTests {

        @Test
        @DisplayName("HIGH with the nearest high exactly 90 minutes away keeps both flags")
        void highAtTheBoundaryKeepsFlags() {
            TideDerivation d = derivation(TideState.HIGH, true, NINE_AM.minusMinutes(90), null,
                    true, false);

            assertThat(BriefingSlotTideFacts.gatedHeightFlags(d, NINE_AM))
                    .isEqualTo(new GatedHeightFlags(true, false));
        }

        @Test
        @DisplayName("HIGH with the other flag set keeps that flag, not just the first")
        void highKeepsTheSpringFlag() {
            TideDerivation d = derivation(TideState.HIGH, true, NINE_AM.plusMinutes(10), null,
                    false, true);

            assertThat(BriefingSlotTideFacts.gatedHeightFlags(d, NINE_AM))
                    .isEqualTo(new GatedHeightFlags(false, true));
        }

        @Test
        @DisplayName("HIGH but the nearest high is 91 minutes away closes the gate")
        void highOutsideTheWindowClosesGate() {
            TideDerivation d = derivation(TideState.HIGH, true, NINE_AM.plusMinutes(91), null,
                    true, true);

            assertThat(BriefingSlotTideFacts.gatedHeightFlags(d, NINE_AM))
                    .isEqualTo(new GatedHeightFlags(false, false));
        }

        @Test
        @DisplayName("HIGH with no nearest high time closes the gate")
        void highWithoutANearestHighClosesGate() {
            TideDerivation d = derivation(TideState.HIGH, true, null, null, true, true);

            assertThat(BriefingSlotTideFacts.gatedHeightFlags(d, NINE_AM))
                    .isEqualTo(new GatedHeightFlags(false, false));
        }

        @Test
        @DisplayName("a MID state closes the gate even with a high at the light")
        void nonHighStateClosesGate() {
            TideDerivation d = derivation(TideState.MID, true, NINE_AM, null, true, true);

            assertThat(BriefingSlotTideFacts.gatedHeightFlags(d, NINE_AM))
                    .isEqualTo(new GatedHeightFlags(false, false));
        }
    }

    @Nested
    @DisplayName("good by water level only")
    class GoodByLevelTests {

        private TideResult goodByLevel(TideType want, TideState state) {
            LocationEntity loc = coastal(Set.of(want));
            when(locationService.isCoastal(loc)).thenReturn(true);
            when(tideFactDeriver.derive(10L, NINE_AM, Set.of(want), 55.6, -1.7,
                    TargetType.SUNRISE, null)).thenReturn(Optional.of(new TideDerivation(state,
                    null, null, null, null, false, false, NINE_AM.minusMinutes(184), null,
                    LunarTideType.SPRING_TIDE, "FULL_MOON", Boolean.TRUE, false, false, null, null, null, 80,
                    true, 20.0)));
            when(tideFactDeriver.tightAlignmentWindowMinutes(55.6, -1.7, NINE_AM,
                    TargetType.SUNRISE)).thenReturn(30L);
            when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                    10L, NINE_AM.minusDays(2), NINE_AM.plusDays(2))).thenReturn(List.of(
                    extreme(TideExtremeType.LOW, NINE_AM.minusHours(8), 0.5),
                    extreme(TideExtremeType.HIGH, NINE_AM.minusMinutes(184), 5.5),
                    extreme(TideExtremeType.LOW, NINE_AM.plusHours(3), 0.5)));
            return facts.calculate(loc, NINE_AM, TargetType.SUNRISE, null);
        }

        @Test
        @DisplayName("a HIGH place: no shortfall, and the phrase states the state and the high water's offset")
        void highPlace() {
            TideResult r = goodByLevel(TideType.HIGH, TideState.MID);

            assertThat(r.tideShortfall()).isNull();
            assertThat(r.tideFitPhrase()).isEqualTo("mid tide, falling · HW 05:56 · 3h04 before sunrise");
            assertThat(r.tideOnTheLight()).isFalse();
            assertThat(r.tideAligned()).isFalse();
            assertThat(r.tideGood()).isTrue();
        }

        @Test
        @DisplayName("a LOW place: no shortfall and no wants clause")
        void lowPlace() {
            TideResult r = goodByLevel(TideType.LOW, TideState.MID);

            assertThat(r.tideShortfall()).isNull();
            assertThat(r.tideFitPhrase()).startsWith("mid tide, falling · HW ").doesNotContain("wants");
        }
    }

    @Nested
    @DisplayName("tideShortfall")
    class TideShortfallTests {

        @Test
        @DisplayName("an aligned slot has no shortfall")
        void aligned() {
            assertThat(BriefingSlotTideFacts.tideShortfall(true, TideState.LOW,
                    Set.of(TideType.HIGH))).isNull();
        }

        @Test
        @DisplayName("a null state has no shortfall")
        void nullState() {
            assertThat(BriefingSlotTideFacts.tideShortfall(false, null,
                    Set.of(TideType.HIGH))).isNull();
        }

        @Test
        @DisplayName("a null wanted set has no shortfall")
        void nullWanted() {
            assertThat(BriefingSlotTideFacts.tideShortfall(false, TideState.LOW, null)).isNull();
        }

        @Test
        @DisplayName("an empty wanted set has no shortfall")
        void emptyWanted() {
            assertThat(BriefingSlotTideFacts.tideShortfall(false, TideState.LOW, Set.of())).isNull();
        }

        @Test
        @DisplayName("LOW water when only HIGH is wanted is HIGHER")
        void higher() {
            assertThat(BriefingSlotTideFacts.tideShortfall(false, TideState.LOW,
                    Set.of(TideType.HIGH))).isEqualTo("HIGHER");
        }

        @Test
        @DisplayName("MID water when only LOW is wanted is LOWER")
        void lower() {
            assertThat(BriefingSlotTideFacts.tideShortfall(false, TideState.MID,
                    Set.of(TideType.LOW))).isEqualTo("LOWER");
        }

        @Test
        @DisplayName("MID water when HIGH and LOW are both wanted straddles, so no arrow")
        void straddles() {
            assertThat(BriefingSlotTideFacts.tideShortfall(false, TideState.MID,
                    Set.of(TideType.HIGH, TideType.LOW))).isNull();
        }

        @Test
        @DisplayName("HIGH water when the wanted set is exactly HIGH is neither higher nor lower")
        void sameRank() {
            assertThat(BriefingSlotTideFacts.tideShortfall(false, TideState.HIGH,
                    Set.of(TideType.HIGH))).isNull();
        }
    }

    @Nested
    @DisplayName("nearestTideEitherKind")
    class NearestTideTests {

        @Test
        @DisplayName("neither extreme found gives null")
        void neither() {
            assertThat(BriefingSlotTideFacts.nearestTideEitherKind(null, null, NINE_AM)).isNull();
        }

        @Test
        @DisplayName("only a high found gives that high, with its signed offset")
        void onlyHigh() {
            LocalDateTime high = NINE_AM.minusMinutes(36);

            assertThat(BriefingSlotTideFacts.nearestTideEitherKind(high, null, NINE_AM))
                    .isEqualTo(new NearestTide("HW", -36, high));
        }

        @Test
        @DisplayName("only a low found gives that low, with its signed offset")
        void onlyLow() {
            LocalDateTime low = NINE_AM.plusMinutes(120);

            assertThat(BriefingSlotTideFacts.nearestTideEitherKind(null, low, NINE_AM))
                    .isEqualTo(new NearestTide("LW", 120, low));
        }

        @Test
        @DisplayName("the nearer high beats a farther low")
        void highNearer() {
            LocalDateTime high = NINE_AM.plusMinutes(30);
            LocalDateTime low = NINE_AM.minusMinutes(200);

            assertThat(BriefingSlotTideFacts.nearestTideEitherKind(high, low, NINE_AM))
                    .isEqualTo(new NearestTide("HW", 30, high));
        }

        @Test
        @DisplayName("the nearer low beats a farther high")
        void lowNearer() {
            LocalDateTime high = NINE_AM.plusMinutes(300);
            LocalDateTime low = NINE_AM.minusMinutes(45);

            assertThat(BriefingSlotTideFacts.nearestTideEitherKind(high, low, NINE_AM))
                    .isEqualTo(new NearestTide("LW", -45, low));
        }

        @Test
        @DisplayName("an equal distance breaks toward the earlier water when that is the high")
        void tieEarlierHigh() {
            LocalDateTime high = NINE_AM.minusMinutes(60);
            LocalDateTime low = NINE_AM.plusMinutes(60);

            assertThat(BriefingSlotTideFacts.nearestTideEitherKind(high, low, NINE_AM))
                    .isEqualTo(new NearestTide("HW", -60, high));
        }

        @Test
        @DisplayName("an equal distance breaks toward the earlier water when that is the low")
        void tieEarlierLow() {
            LocalDateTime high = NINE_AM.plusMinutes(60);
            LocalDateTime low = NINE_AM.minusMinutes(60);

            assertThat(BriefingSlotTideFacts.nearestTideEitherKind(high, low, NINE_AM))
                    .isEqualTo(new NearestTide("LW", -60, low));
        }
    }

    @Nested
    @DisplayName("curveFacts")
    class CurveFactsTests {

        private final List<TideExtremeEntity> fourExtremes = List.of(
                extreme(TideExtremeType.LOW, LocalDateTime.of(2026, 1, 27, 3, 0), 0.5),
                extreme(TideExtremeType.HIGH, LocalDateTime.of(2026, 1, 27, 9, 0), 5.5),
                extreme(TideExtremeType.LOW, LocalDateTime.of(2026, 1, 27, 15, 0), 0.5),
                extreme(TideExtremeType.HIGH, LocalDateTime.of(2026, 1, 27, 21, 0), 5.5));

        @Test
        @DisplayName("no stored extremes gives null")
        void noExtremes() {
            when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                    10L, NINE_AM.minusDays(2), NINE_AM.plusDays(2))).thenReturn(List.of());

            assertThat(facts.curveFacts(10L, NINE_AM, null)).isNull();
        }

        @Test
        @DisplayName("extremes that all fall outside the one-day-either-side series window give null")
        void seriesNarrowsToNothing() {
            when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                    10L, NINE_AM.minusDays(2), NINE_AM.plusDays(2)))
                    .thenReturn(List.of(extreme(TideExtremeType.HIGH,
                            NINE_AM.plusDays(2), 5.0)));

            assertThat(facts.curveFacts(10L, NINE_AM, null)).isNull();
        }

        @Test
        @DisplayName("a light on a high water reads level 1.0, FALLING, the high's height")
        void lightOnAHighWater() {
            when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                    10L, NINE_AM.minusDays(2), NINE_AM.plusDays(2))).thenReturn(fourExtremes);

            assertThat(facts.curveFacts(10L, NINE_AM, null)).isEqualTo(
                    new CurveFacts(1.0, BriefingWindowTide.Direction.FALLING, 5.5));
        }

        @Test
        @DisplayName("a light on a low water reads level 0.0 and RISING")
        void lightOnALowWater() {
            LocalDateTime threePm = LocalDateTime.of(2026, 1, 27, 15, 0);
            when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                    10L, threePm.minusDays(2), threePm.plusDays(2))).thenReturn(fourExtremes);

            assertThat(facts.curveFacts(10L, threePm, null)).isEqualTo(
                    new CurveFacts(0.0, BriefingWindowTide.Direction.RISING, 0.5));
        }
    }

    @Nested
    @DisplayName("calculate")
    class CalculateTests {

        @Test
        @DisplayName("an inland location is NONE and never asks the deriver")
        void inland() {
            LocationEntity loc = coastal(Set.of());
            when(locationService.isCoastal(loc)).thenReturn(false);

            assertThat(facts.calculate(loc, NINE_AM, TargetType.SUNRISE, null))
                    .isSameAs(TideResult.NONE);
            verifyNoInteractions(tideFactDeriver);
        }

        @Test
        @DisplayName("a coastal location the deriver cannot derive is NONE")
        void derivationEmpty() {
            LocationEntity loc = coastal(Set.of(TideType.HIGH));
            when(locationService.isCoastal(loc)).thenReturn(true);
            when(tideFactDeriver.derive(10L, NINE_AM, Set.of(TideType.HIGH), 55.6, -1.7,
                    TargetType.SUNRISE, null)).thenReturn(Optional.empty());

            assertThat(facts.calculate(loc, NINE_AM, TargetType.SUNRISE, null))
                    .isSameAs(TideResult.NONE);
        }

        @Test
        @DisplayName("the derivation's tide match is relayed onto the result and the slot's tide block")
        void relaysTideMatch() {
            LocationEntity loc = coastal(Set.of(TideType.HIGH));
            when(locationService.isCoastal(loc)).thenReturn(true);
            when(tideFactDeriver.derive(10L, NINE_AM, Set.of(TideType.HIGH), 55.6, -1.7,
                    TargetType.SUNRISE, null)).thenReturn(Optional.of(new TideDerivation(
                    TideState.LOW, null, null, null, null, false, false, null, null,
                    LunarTideType.REGULAR_TIDE, "NEW_MOON", Boolean.FALSE, false, false, null, null,
                    null, 52)));

            TideResult result = facts.calculate(loc, NINE_AM, TargetType.SUNRISE, null);

            assertThat(result.tideMatch()).isEqualTo(52);
            assertThat(result.toTideInfo().tideMatch()).isEqualTo(52);
        }

        @Test
        @DisplayName("an aligned high at the light carries every fact, the curve and the match phrase")
        void alignedHighAtTheLight() {
            LocationEntity loc = coastal(Set.of(TideType.HIGH));
            LocalDateTime lowAt3pm = LocalDateTime.of(2026, 1, 27, 15, 0);
            when(locationService.isCoastal(loc)).thenReturn(true);
            when(tideFactDeriver.derive(10L, NINE_AM, Set.of(TideType.HIGH), 55.6, -1.7,
                    TargetType.SUNRISE, null)).thenReturn(Optional.of(
                    derivation(TideState.HIGH, true, NINE_AM, lowAt3pm, true, false)));
            when(tideFactDeriver.tightAlignmentWindowMinutes(55.6, -1.7, NINE_AM,
                    TargetType.SUNRISE)).thenReturn(30L);
            when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                    10L, NINE_AM.minusDays(2), NINE_AM.plusDays(2))).thenReturn(List.of(
                    extreme(TideExtremeType.LOW, LocalDateTime.of(2026, 1, 27, 3, 0), 0.5),
                    extreme(TideExtremeType.HIGH, NINE_AM, 5.5),
                    extreme(TideExtremeType.LOW, lowAt3pm, 0.5),
                    extreme(TideExtremeType.HIGH, LocalDateTime.of(2026, 1, 27, 21, 0), 5.5)));

            TideResult result = facts.calculate(loc, NINE_AM, TargetType.SUNRISE, null);

            assertThat(result).isEqualTo(new TideResult("HIGH", true, NINE_AM,
                    new BigDecimal("5.50"), true, false, LunarTideType.SPRING_TIDE, "FULL_MOON",
                    Boolean.TRUE, 0, "HW", Boolean.TRUE, "HW 09:00 · at sunrise", 1.0, "FALLING",
                    "5.5 m", null, "high water, falling · HW 09:00 · at sunrise", 0.75, null, Boolean.TRUE));
            verify(tideFactDeriver).tightAlignmentWindowMinutes(55.6, -1.7, NINE_AM,
                    TargetType.SUNRISE);
        }

        @Test
        @DisplayName("a miss with no extremes nearby and no stored curve keeps only the shortfall")
        void missWithoutCurveOrNearest() {
            LocationEntity loc = coastal(Set.of(TideType.HIGH));
            when(locationService.isCoastal(loc)).thenReturn(true);
            when(tideFactDeriver.derive(10L, NINE_AM, Set.of(TideType.HIGH), 55.6, -1.7,
                    TargetType.SUNSET, null)).thenReturn(Optional.of(
                    derivation(TideState.LOW, false, null, null, true, true)));
            when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                    10L, NINE_AM.minusDays(2), NINE_AM.plusDays(2))).thenReturn(List.of());

            TideResult result = facts.calculate(loc, NINE_AM, TargetType.SUNSET, null);

            assertThat(result).isEqualTo(new TideResult("LOW", false, null,
                    new BigDecimal("5.50"), false, false, LunarTideType.SPRING_TIDE, "FULL_MOON",
                    Boolean.TRUE, null, null, null, null, null, null, null, "HIGHER", null, null, null,
                    Boolean.FALSE));
        }
    }

    @Nested
    @DisplayName("nearestFacts window boundary")
    class NearestWindowBoundaryTests {

        private TideResult withNearestHighAt(int offsetMinutes) {
            LocationEntity loc = coastal(Set.of(TideType.HIGH));
            LocalDateTime high = NINE_AM.plusMinutes(offsetMinutes);
            when(locationService.isCoastal(loc)).thenReturn(true);
            when(tideFactDeriver.derive(10L, NINE_AM, Set.of(TideType.HIGH), 55.6, -1.7,
                    TargetType.SUNRISE, null)).thenReturn(Optional.of(
                    derivation(TideState.MID, false, high, null, false, false)));
            when(tideFactDeriver.tightAlignmentWindowMinutes(55.6, -1.7, NINE_AM,
                    TargetType.SUNRISE)).thenReturn(30L);
            when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                    10L, NINE_AM.minusDays(2), NINE_AM.plusDays(2))).thenReturn(List.of());
            return facts.calculate(loc, NINE_AM, TargetType.SUNRISE, null);
        }

        @Test
        @DisplayName("an extreme exactly at the tight window (+30 of 30) is on the light")
        void exactlyAtTheWindowIsOnTheLight() {
            TideResult r = withNearestHighAt(30);

            assertThat(r.nearestSolarOffsetMinutes()).isEqualTo(30);
            assertThat(r.tideOnTheLight()).isTrue();
        }

        @Test
        @DisplayName("an extreme one minute past the window (+31 of 30) is not on the light")
        void oneMinutePastTheWindowIsNot() {
            TideResult r = withNearestHighAt(31);

            assertThat(r.nearestSolarOffsetMinutes()).isEqualTo(31);
            assertThat(r.tideOnTheLight()).isFalse();
        }

        @Test
        @DisplayName("the window is read by magnitude: a tide 30 minutes before the light is on the light")
        void negativeOffsetsUseMagnitude() {
            assertThat(withNearestHighAt(-30).tideOnTheLight()).isTrue();
        }
    }

    @Nested
    @DisplayName("calculate keeps aligned, P95 and spring flags apart")
    class FlagIdentityTests {

        private TideResult calc(boolean aligned, boolean p95, boolean spring) {
            LocationEntity loc = coastal(Set.of(TideType.HIGH));
            when(locationService.isCoastal(loc)).thenReturn(true);
            when(tideFactDeriver.derive(10L, NINE_AM, Set.of(TideType.HIGH), 55.6, -1.7,
                    TargetType.SUNRISE, null)).thenReturn(Optional.of(
                    derivation(TideState.HIGH, aligned, null, null, p95, spring)));
            when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                    10L, NINE_AM.minusDays(2), NINE_AM.plusDays(2))).thenReturn(List.of());
            return facts.calculate(loc, NINE_AM, TargetType.SUNRISE, null);
        }

        @Test
        @DisplayName("only tideAligned set (the gate is closed, so the height flags stay false)")
        void onlyAligned() {
            TideResult r = calc(true, false, false);

            assertThat(r.tideAligned()).isTrue();
            assertThat(r.heightAboveP95()).isFalse();
            assertThat(r.heightAboveSpringThreshold()).isFalse();
        }

        @Test
        @DisplayName("a high at the light with only P95 set reports P95, not spring or aligned")
        void onlyP95() {
            LocationEntity loc = coastal(Set.of(TideType.HIGH));
            when(locationService.isCoastal(loc)).thenReturn(true);
            when(tideFactDeriver.derive(10L, NINE_AM, Set.of(TideType.HIGH), 55.6, -1.7,
                    TargetType.SUNRISE, null)).thenReturn(Optional.of(
                    derivation(TideState.HIGH, false, NINE_AM, null, true, false)));
            when(tideFactDeriver.tightAlignmentWindowMinutes(55.6, -1.7, NINE_AM,
                    TargetType.SUNRISE)).thenReturn(30L);
            when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                    10L, NINE_AM.minusDays(2), NINE_AM.plusDays(2))).thenReturn(List.of());

            TideResult r = facts.calculate(loc, NINE_AM, TargetType.SUNRISE, null);

            assertThat(r.tideAligned()).isFalse();
            assertThat(r.heightAboveP95()).isTrue();
            assertThat(r.heightAboveSpringThreshold()).isFalse();
        }

        @Test
        @DisplayName("a high at the light with only spring set reports spring, not P95 or aligned")
        void onlySpring() {
            LocationEntity loc = coastal(Set.of(TideType.HIGH));
            when(locationService.isCoastal(loc)).thenReturn(true);
            when(tideFactDeriver.derive(10L, NINE_AM, Set.of(TideType.HIGH), 55.6, -1.7,
                    TargetType.SUNRISE, null)).thenReturn(Optional.of(
                    derivation(TideState.HIGH, false, NINE_AM, null, false, true)));
            when(tideFactDeriver.tightAlignmentWindowMinutes(55.6, -1.7, NINE_AM,
                    TargetType.SUNRISE)).thenReturn(30L);
            when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                    10L, NINE_AM.minusDays(2), NINE_AM.plusDays(2))).thenReturn(List.of());

            TideResult r = facts.calculate(loc, NINE_AM, TargetType.SUNRISE, null);

            assertThat(r.tideAligned()).isFalse();
            assertThat(r.heightAboveP95()).isFalse();
            assertThat(r.heightAboveSpringThreshold()).isTrue();
        }
    }

    @Nested
    @DisplayName("TideResult views")
    class TideResultViewTests {

        /** Builds a result in which exactly the named boolean is true, everything else distinct. */
        private TideResult only(boolean aligned, boolean p95, boolean spring) {
            return new TideResult("HIGH", aligned, NINE_AM, new BigDecimal("5.50"), p95, spring,
                    LunarTideType.KING_TIDE, "NEW_MOON", Boolean.TRUE, -36, "HW",
                    Boolean.FALSE, "HW 08:24 · 36m before sunrise", 0.5, "RISING", "3.1 m",
                    "LOWER", "a phrase", 0.25, 87, aligned);
        }

        @Test
        @DisplayName("toContext keeps tideAligned, P95 and spring apart (each the only true one)")
        void toContextKeepsBooleansApart() {
            assertThat(only(true, false, false).toContext(false))
                    .isEqualTo(new BriefingVerdictEvaluator.TideContext(
                            "HIGH", true, false, false, LunarTideType.KING_TIDE, false));
            assertThat(only(false, true, false).toContext(false))
                    .isEqualTo(new BriefingVerdictEvaluator.TideContext(
                            "HIGH", false, true, false, LunarTideType.KING_TIDE, false));
            assertThat(only(false, false, true).toContext(false))
                    .isEqualTo(new BriefingVerdictEvaluator.TideContext(
                            "HIGH", false, false, true, LunarTideType.KING_TIDE, false));
        }

        @Test
        @DisplayName("toContext's override argument lands in tidesNotAligned only")
        void toContextOverride() {
            assertThat(only(false, false, false).toContext(true))
                    .isEqualTo(new BriefingVerdictEvaluator.TideContext(
                            "HIGH", false, false, false, LunarTideType.KING_TIDE, true));
        }

        @Test
        @DisplayName("toTideInfo keeps tideAligned, P95 and spring apart (each the only true one)")
        void toTideInfoKeepsBooleansApart() {
            assertThat(only(true, false, false).toTideInfo()).isEqualTo(tideInfo(true, false, false));
            assertThat(only(false, true, false).toTideInfo()).isEqualTo(tideInfo(false, true, false));
            assertThat(only(false, false, true).toTideInfo()).isEqualTo(tideInfo(false, false, true));
        }

        private BriefingSlot.TideInfo tideInfo(boolean aligned, boolean p95, boolean spring) {
            return new BriefingSlot.TideInfo("HIGH", aligned, NINE_AM, new BigDecimal("5.50"), p95,
                    spring, LunarTideType.KING_TIDE, "NEW_MOON", Boolean.TRUE, -36, "HW",
                    Boolean.FALSE, "HW 08:24 · 36m before sunrise", 0.5, "RISING", "3.1 m",
                    "LOWER", "a phrase", 0.25, 87, aligned);
        }

        @Test
        @DisplayName("NONE's tide info is the TideInfo.NONE the slot already uses")
        void noneIsTideInfoNone() {
            assertThat(TideResult.NONE.toTideInfo()).isEqualTo(BriefingSlot.TideInfo.NONE);
        }
    }
}
