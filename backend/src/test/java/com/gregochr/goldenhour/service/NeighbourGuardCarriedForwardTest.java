package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.DispositionCategory;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.repository.LocationPoint;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import static com.gregochr.goldenhour.service.NeighbourGuardFixtures.D;
import static com.gregochr.goldenhour.service.NeighbourGuardFixtures.at;
import static com.gregochr.goldenhour.service.NeighbourGuardFixtures.day;
import static com.gregochr.goldenhour.service.NeighbourGuardFixtures.points;
import static com.gregochr.goldenhour.service.NeighbourGuardFixtures.region;
import static com.gregochr.goldenhour.service.NeighbourGuardFixtures.sky;
import static com.gregochr.goldenhour.service.NeighbourGuardFixtures.unrated;
import static com.gregochr.goldenhour.service.NeighbourGuardFixtures.wood;
import static com.gregochr.goldenhour.service.NeighbourGuardFixtures.zeroCoverageRegion;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The neighbour guard's carried-forward rule (docs/engineering/skipped-slot-drift-plan.md §3): a
 * carried-forward rating beside a fresh low-cloud stand-down is marked. Each test removes one
 * clause. The guard cases call the guard directly; the assembler cases drive the real honesty
 * filter, so the pre-filter stand-down list is proved.
 */
@ExtendWith(MockitoExtension.class)
class NeighbourGuardCarriedForwardTest {

    private static final Clock CLOCK = Clock.fixed(Instant.parse("2026-10-17T08:00:00Z"), ZoneOffset.UTC);
    private static final LocalDateTime BUILT = LocalDateTime.of(2026, 10, 17, 6, 0);
    private static final LocalDateTime BUILT_DEC = LocalDateTime.of(2026, 12, 17, 15, 0);
    private static final Clock CLOCK_DEC = Clock.fixed(Instant.parse("2026-12-17T15:00:00Z"), ZoneOffset.UTC);

    private static final EvaluationViewService.LatestDisposition CARRIED =
            new EvaluationViewService.LatestDisposition(DispositionCategory.SKIPPED_NO_REFRESH_NEEDED, false);
    private static final EvaluationViewService.LatestDisposition LOW_CLOUD =
            new EvaluationViewService.LatestDisposition(DispositionCategory.SKIPPED_TRIAGED, false, false, true);
    private static final EvaluationViewService.LatestDisposition VISIBILITY =
            new EvaluationViewService.LatestDisposition(DispositionCategory.SKIPPED_TRIAGED, false, true, false);
    private static final EvaluationViewService.LatestDisposition RAIN =
            new EvaluationViewService.LatestDisposition(DispositionCategory.SKIPPED_TRIAGED, false, false, false);
    private static final EvaluationViewService.LatestDisposition EVALUATED =
            new EvaluationViewService.LatestDisposition(DispositionCategory.EVALUATED, true);

    @Mock
    private BriefingRegionSnapshotService regionSnapshotService;
    @Mock
    private WindowTideRollupBuilder windowTideRollupBuilder;
    @Mock
    private BigSeasBuilder bigSeasBuilder;
    @Mock
    private EvaluationViewService evaluationViewService;
    @Mock
    private LocationPointProvider locationPointProvider;

    private final NeighbourGuardProperties properties = new NeighbourGuardProperties();
    private final List<String> logLines = new ArrayList<>();
    private ServedBriefingAssembler assembler;

    @BeforeEach
    void setUp() {
        assembler = new ServedBriefingAssembler(regionSnapshotService, windowTideRollupBuilder,
                evaluationViewService, CLOCK, (days, resolver, triaged) -> days, locationPointProvider,
                properties, new NeighbourGuardLog(logLines::add), bigSeasBuilder);
    }

    // ------------------------------------------------------------------ helpers

    private static BriefingSlot with(BriefingSlot slot, EvaluationViewService.LatestDisposition d) {
        return slot.withDisposition(d);
    }

    private static NeighbourOutlierGuard.Result flag(NeighbourGuardProperties config,
            Map<Long, LocationPoint> pts, BriefingDay... days) {
        List<BriefingDay> list = List.of(days);
        return NeighbourOutlierGuard.flag(list, pts, config, NeighbourOutlierGuard.lowCloudStandDowns(list));
    }

    private static Set<Long> ids(NeighbourOutlierGuard.Result result) {
        return result.flagged().stream().map(NeighbourOutlierGuard.Key::locationId).collect(Collectors.toSet());
    }

    /** Candidate id 1 (4 stars, carried forward) at the origin; stand-down id 2 one kilometre north. */
    private static Set<Long> candidateBeside(EvaluationViewService.LatestDisposition candidate,
            EvaluationViewService.LatestDisposition neighbour, int stars, double neighbourKm,
            NeighbourGuardProperties config) {
        return ids(flag(config, points(at(1, 0, 0, null), at(2, neighbourKm, 0, null)),
                day(D, TargetType.SUNSET, region("Wall",
                        with(sky(1L, "Housesteads", stars), candidate), with(unrated(2L, "Hotbank"), neighbour)))));
    }

    // ------------------------------------------------------------------ the three conditions

    @Test
    @DisplayName("a carried-forward 4 star beside a low-cloud stand-down is marked, and keeps its star")
    void allThreeConditionsMark() {
        NeighbourOutlierGuard.Result result = flag(properties,
                points(at(1, 0, 0, null), at(2, 1, 0, null)),
                day(D, TargetType.SUNSET, region("Wall", with(sky(1L, "Housesteads", 4), CARRIED),
                        with(unrated(2L, "Hotbank"), LOW_CLOUD))));

        assertThat(result.flagged()).containsExactly(new NeighbourOutlierGuard.Key(1L, D, TargetType.SUNSET));
        assertThat(result.carriedForward()).isEqualTo(result.flagged());
        assertThat(result.neighbourCount()).isZero();
        assertThat(result.flaggedRatings()).containsValue(4);
    }

    @Test
    @DisplayName("a slot that is not carried forward (EVALUATED, or no disposition) is not marked")
    void notCarriedForwardIsNotMarked() {
        assertThat(candidateBeside(EVALUATED, LOW_CLOUD, 4, 1, properties)).isEmpty();
        assertThat(candidateBeside(null, LOW_CLOUD, 4, 1, properties)).isEmpty();
    }

    @Test
    @DisplayName("a carried-forward slot below min-rating is not marked")
    void belowMinRatingIsNotMarked() {
        assertThat(candidateBeside(CARRIED, LOW_CLOUD, 2, 1, properties)).isEmpty();
        NeighbourGuardProperties strict = new NeighbourGuardProperties();
        strict.setMinRating(4);
        assertThat(candidateBeside(CARRIED, LOW_CLOUD, 3, 1, strict)).isEmpty();
        assertThat(candidateBeside(CARRIED, LOW_CLOUD, 4, 1, strict)).containsExactly(1L);
    }

    @Test
    @DisplayName("a carried-forward slot with no stood-down neighbour is not marked")
    void noStandDownNeighbourIsNotMarked() {
        NeighbourOutlierGuard.Result result = flag(properties, points(at(1, 0, 0, null), at(2, 1, 0, null)),
                day(D, TargetType.SUNSET, region("Wall", with(sky(1L, "Housesteads", 4), CARRIED),
                        with(sky(2L, "Hotbank", 4), CARRIED))));

        assertThat(result.flagged()).isEmpty();
    }

    @Test
    @DisplayName("a visibility or rain stand-down, or a non-triage skip, is not a witness")
    void onlyLowCloudCounts() {
        assertThat(candidateBeside(CARRIED, VISIBILITY, 4, 1, properties)).isEmpty();
        assertThat(candidateBeside(CARRIED, RAIN, 4, 1, properties)).isEmpty();
        assertThat(candidateBeside(CARRIED, CARRIED, 4, 1, properties)).isEmpty();
        assertThat(candidateBeside(CARRIED, null, 4, 1, properties)).isEmpty();
    }

    @Test
    @DisplayName("a stand-down at 5.1 km does not count, one at 4.9 km does")
    void radiusEdge() {
        assertThat(candidateBeside(CARRIED, LOW_CLOUD, 4, 5.1, properties)).isEmpty();
        assertThat(candidateBeside(CARRIED, LOW_CLOUD, 4, 4.9, properties)).containsExactly(1L);
    }

    @Test
    @DisplayName("a stand-down in another date or event window does not count")
    void sameWindowOnly() {
        NeighbourOutlierGuard.Result result = flag(properties, points(at(1, 0, 0, null), at(2, 1, 0, null)),
                day(D, TargetType.SUNSET, region("Wall", with(sky(1L, "Housesteads", 4), CARRIED))),
                day(D.plusDays(1), TargetType.SUNSET, region("Wall", with(unrated(2L, "Hotbank"), LOW_CLOUD))));
        NeighbourOutlierGuard.Result otherEvent = flag(properties, points(at(1, 0, 0, null), at(2, 1, 0, null)),
                day(D, TargetType.SUNRISE, region("Wall", with(sky(1L, "Housesteads", 4), CARRIED))),
                day(D.plusDays(1), TargetType.SUNSET, region("Wall", with(unrated(2L, "Hotbank"), LOW_CLOUD))));

        assertThat(result.flagged()).isEmpty();
        assertThat(otherEvent.flagged()).isEmpty();
    }

    @Test
    @DisplayName("canopy slots and slots without an id or point are neither candidate nor stand-down")
    void failsOpen() {
        // canopy candidate
        assertThat(ids(flag(properties, points(at(1, 0, 0, null), at(2, 1, 0, null)),
                day(D, TargetType.SUNSET, region("Wall", with(wood(1L, "Wood", 4), CARRIED),
                        with(unrated(2L, "Hotbank"), LOW_CLOUD)))))).isEmpty();
        // stand-down with no id, a canopy stand-down, and a stand-down with no known point
        assertThat(ids(flag(properties, points(at(1, 0, 0, null), at(2, 1, 0, null)),
                day(D, TargetType.SUNSET, region("Wall", with(sky(1L, "Housesteads", 4), CARRIED),
                        with(unrated(null, "NoId"), LOW_CLOUD),
                        with(BriefingSlot.canopySlot(2L, "Wood", LocalDateTime.of(D, java.time.LocalTime.of(6, 0)),
                                com.gregochr.goldenhour.model.Verdict.GO, null, List.of()), LOW_CLOUD),
                        with(unrated(9L, "NoPoint"), LOW_CLOUD)))))).isEmpty();
    }

    @Test
    @DisplayName("the stand-down's star-free slot does not take part in the first rule")
    void firstRuleUnaffected() {
        NeighbourOutlierGuard.Result result = flag(properties,
                points(at(1, 0, 0, null), at(2, 1, 0, null), at(3, 0, 2, null)),
                day(D, TargetType.SUNSET, region("Wall", sky(1L, "A", 4), sky(2L, "B", 2), sky(3L, "C", 2))));

        assertThat(result.flagged()).hasSize(1);
        assertThat(result.carriedForward()).isEmpty();
        assertThat(result.neighbourCount()).isEqualTo(1);
    }

    // ------------------------------------------------------------------ switches

    @Test
    @DisplayName("carried-forward.enabled=false disables only the second rule")
    void carriedForwardSwitchOff() {
        NeighbourGuardProperties off = new NeighbourGuardProperties();
        off.getCarriedForward().setEnabled(false);

        assertThat(candidateBeside(CARRIED, LOW_CLOUD, 4, 1, off)).isEmpty();
        // the first rule still fires with the carried-forward rule off
        assertThat(ids(flag(off, points(at(1, 0, 0, null), at(2, 1, 0, null), at(3, 0, 2, null)),
                day(D, TargetType.SUNSET, region("Wall", sky(1L, "A", 4), sky(2L, "B", 2), sky(3L, "C", 2))))))
                .containsExactly(1L);
    }

    @Test
    @DisplayName("the carried-forward rule defaults to on")
    void carriedForwardDefaultsOn() {
        assertThat(new NeighbourGuardProperties().getCarriedForward().isEnabled()).isTrue();
    }

    // ------------------------------------------------------------------ through the assembler

    private void stubPreviousBuild(LocalDateTime generatedAt) {
        when(regionSnapshotService.previousBuild(generatedAt))
                .thenReturn(BriefingRegionSnapshotService.PreviousBuild.none());
    }

    private void stubServeTriage(java.time.LocalDate date, TargetType type,
            Map<String, EvaluationViewService.LatestDisposition> latest) {
        when(evaluationViewService.loadServeTriage(eq(date), eq(date), eq(java.util.EnumSet.of(type))))
                .thenReturn(new EvaluationViewService.ServeTriage(Map.of(), latest));
    }

    private void stubDispositions(Map<String, EvaluationViewService.LatestDisposition> byName,
            TargetType type) {
        Map<String, EvaluationViewService.LatestDisposition> latest = new HashMap<>();
        byName.forEach((name, d) -> latest.put(EvaluationViewService.stabilitySkipKey(name, D, type), d));
        stubPreviousBuild(BUILT);
        stubServeTriage(D, type, latest);
    }

    private static DailyBriefingResponse snapshot(BriefingDay... days) {
        return new DailyBriefingResponse(BUILT, "headline", List.of(days), null, null,
                false, List.of(), List.of());
    }

    private static List<BriefingSlot> slotsOf(DailyBriefingResponse response) {
        return response.days().stream().flatMap(d -> d.eventSummaries().stream())
                .flatMap(es -> es.regions().stream()).flatMap(r -> r.slots().stream()).toList();
    }

    private static Set<String> marked(DailyBriefingResponse response) {
        return slotsOf(response).stream().filter(s -> Boolean.TRUE.equals(s.neighbourOutlier()))
                .map(BriefingSlot::locationName).collect(Collectors.toSet());
    }

    @Test
    @DisplayName("a stood-down neighbour in a region the honesty filter empties still counts (pre-filter list)")
    void preFilterStandDownsCount() {
        when(locationPointProvider.points()).thenReturn(points(at(1, 0, 0, null), at(2, 1, 0, null)));
        stubDispositions(Map.of("Housesteads", CARRIED, "Hotbank", LOW_CLOUD), TargetType.SUNSET);

        DailyBriefingResponse served = assembler.assembleForPlan(snapshot(day(D, TargetType.SUNSET,
                region("Rated", sky(1L, "Housesteads", 4)),
                zeroCoverageRegion("Stood down", unrated(2L, "Hotbank")))), 0.5);

        assertThat(marked(served)).containsExactly("Housesteads");
        assertThat(slotsOf(served)).filteredOn(s -> s.locationId() == 1L)
                .extracting(BriefingSlot::claudeRating).containsExactly(4);
        assertThat(logLines).anyMatch(l -> l.contains("Location 1 flagged") && l.contains("carried-forward"));
        assertThat(logLines).anyMatch(l -> l.contains("1 carried-forward"));
    }

    @Test
    @DisplayName("the main switch off disables both rules; the carried-forward switch off only the second")
    void switchesThroughTheAssembler() {
        stubDispositions(Map.of("Housesteads", CARRIED, "Hotbank", LOW_CLOUD), TargetType.SUNSET);
        DailyBriefingResponse input = snapshot(day(D, TargetType.SUNSET,
                region("Rated", sky(1L, "Housesteads", 4)),
                zeroCoverageRegion("Stood down", unrated(2L, "Hotbank"))));

        properties.setEnabled(false);
        assertThat(marked(assembler.assembleForPlan(input, 0.5))).isEmpty();
        verify(locationPointProvider, never()).points();

        properties.setEnabled(true);
        properties.getCarriedForward().setEnabled(false);
        when(locationPointProvider.points()).thenReturn(points(at(1, 0, 0, null), at(2, 1, 0, null)));
        assertThat(marked(assembler.assembleForPlan(input, 0.5))).isEmpty();

        properties.getCarriedForward().setEnabled(true);
        assertThat(marked(assembler.assembleForPlan(input, 0.5))).containsExactly("Housesteads");
    }

    @Test
    @DisplayName("a null snapshot serves null and reads no points")
    void nullSnapshot() {
        assertThat(assembler.assembleForPlan(null, 0.5)).isNull();
    }

    @Test
    @DisplayName("18 Dec 2026 sunset: Housesteads is marked, the three stood-down places are untouched")
    void hadriansWallTrigger() {
        ServedBriefingAssembler dec = new ServedBriefingAssembler(regionSnapshotService, windowTideRollupBuilder,
                evaluationViewService, CLOCK_DEC, (days, resolver, triaged) -> days, locationPointProvider,
                properties, new NeighbourGuardLog(logLines::add), bigSeasBuilder);
        LocalDateTime evening = LocalDateTime.of(2026, 12, 18, 15, 50);
        LocalDateTime now = BUILT_DEC;
        java.time.LocalDate date = java.time.LocalDate.of(2026, 12, 18);
        when(locationPointProvider.points()).thenReturn(Map.of(
                11L, new LocationPoint(11L, 55.011, -2.328, null),
                12L, new LocationPoint(12L, 54.992, -2.356, null),
                13L, new LocationPoint(13L, 54.992, -2.356, null),
                14L, new LocationPoint(14L, 54.995, -2.389, null)));
        Map<String, EvaluationViewService.LatestDisposition> latest = new HashMap<>();
        latest.put(EvaluationViewService.stabilitySkipKey("Housesteads Fort", date, TargetType.SUNSET), CARRIED);
        for (String name : List.of("Hotbank Crags", "Peel Crags", "Cawfields")) {
            latest.put(EvaluationViewService.stabilitySkipKey(name, date, TargetType.SUNSET), LOW_CLOUD);
        }
        stubPreviousBuild(BUILT_DEC);
        stubServeTriage(date, TargetType.SUNSET, latest);
        BriefingSlot housesteads = new BriefingSlot(11L, "Housesteads Fort", evening,
                com.gregochr.goldenhour.model.Verdict.GO, null, BriefingSlot.TideInfo.NONE, List.of(), 4, 4, 60,
                55, "summary", com.gregochr.goldenhour.model.DisplayVerdict.resolve(4,
                        com.gregochr.goldenhour.model.Verdict.GO), null, false);
        DailyBriefingResponse response = new DailyBriefingResponse(now, "headline", List.of(day(date,
                TargetType.SUNSET, region("Hadrian's Wall", housesteads,
                        unrated(12L, "Hotbank Crags"), unrated(13L, "Peel Crags"), unrated(14L, "Cawfields")))),
                null, null, false, List.of(), List.of());

        DailyBriefingResponse served = dec.assembleForPlan(response, 0.5);

        assertThat(marked(served)).containsExactly("Housesteads Fort");
        assertThat(slotsOf(served)).filteredOn(s -> s.locationId() != 11L)
                .extracting(BriefingSlot::neighbourOutlier).containsOnlyNulls();
    }
}
