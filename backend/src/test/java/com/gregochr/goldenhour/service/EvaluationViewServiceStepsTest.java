package com.gregochr.goldenhour.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.entity.DispositionCategory;
import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TriageDetails;
import com.gregochr.goldenhour.model.BriefingEvaluationResult;
import com.gregochr.goldenhour.model.LocationEvaluationView;
import com.gregochr.goldenhour.model.TriageReason;
import com.gregochr.goldenhour.repository.CachedEvaluationRepository;
import com.gregochr.goldenhour.repository.ForecastEvaluationRepository;
import com.gregochr.goldenhour.repository.ForecastRunDispositionRepository;
import com.gregochr.goldenhour.repository.PipelineRunRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Exact-value tests for the named steps {@link EvaluationViewService}'s long methods were split
 * into: the disposition fold and settle behind {@code loadServeTriage}, the three stages and the
 * carry-forward behind {@code getScoresForEnrichmentBulk}, and the slot identity behind the view
 * merge.
 */
@ExtendWith(MockitoExtension.class)
class EvaluationViewServiceStepsTest {

    private static final LocalDate DATE = LocalDate.of(2026, 4, 23);
    private static final LocalDate NEXT = LocalDate.of(2026, 4, 24);
    private static final Instant AT = Instant.parse("2026-04-22T01:00:00Z");
    private static final String VISIBILITY_TEXT = "Visibility 3200 m — poor visibility";

    @Mock
    private BriefingEvaluationService briefingEvaluationService;
    @Mock
    private CachedEvaluationRepository cachedEvaluationRepository;
    @Mock
    private ForecastEvaluationRepository forecastEvaluationRepository;
    @Mock
    private ForecastRunDispositionRepository forecastRunDispositionRepository;
    @Mock
    private PipelineRunRepository pipelineRunRepository;
    @Mock
    private LocationService locationService;

    private EvaluationViewService service;
    private RegionEntity region;
    private LocationEntity bamburgh;
    private LocationEntity orphan;

    @BeforeEach
    void setUp() {
        service = new EvaluationViewService(
                briefingEvaluationService, cachedEvaluationRepository,
                forecastEvaluationRepository, forecastRunDispositionRepository, pipelineRunRepository,
                locationService, new ObjectMapper(), new SolarService());
        region = new RegionEntity();
        region.setId(10L);
        region.setName("North");
        bamburgh = new LocationEntity();
        bamburgh.setId(1L);
        bamburgh.setName("Bamburgh");
        bamburgh.setRegion(region);
        bamburgh.setLat(55.609);
        bamburgh.setLon(-1.709);
        orphan = new LocationEntity();
        orphan.setId(3L);
        orphan.setName("Orphan");
        orphan.setLat(54.0);
        orphan.setLon(-1.0);
    }

    private static EvaluationViewService.DispositionRows emptyRows() {
        return new EvaluationViewService.DispositionRows(new HashMap<>(), new HashMap<>(), new HashMap<>(),
                new HashMap<>());
    }

    private static ForecastEvaluationEntity row(LocationEntity loc, LocalDate date, TargetType type,
            LocalDateTime runAt, Integer rating) {
        return ForecastEvaluationEntity.builder()
                .location(loc).targetDate(date).targetType(type)
                .forecastRunAt(runAt).rating(rating).summary("s" + runAt.getHour())
                .build();
    }

    // ---------------------------------------------------------------- DispositionRows.accept

    @Test
    @DisplayName("accept: a six-element row adds its disposition and job run and no visibility text")
    void accept_sixElementRowHasNoDetail() {
        EvaluationViewService.DispositionRows rows = emptyRows();

        rows.accept(new Object[] {"Bamburgh", DATE, "SUNRISE", "EVALUATED", AT, 7L});

        String key = "Bamburgh|2026-04-23|SUNRISE";
        assertThat(rows.dispositionsByKey()).containsOnlyKeys(key);
        assertThat(rows.dispositionsByKey().get(key)).containsExactly("EVALUATED");
        assertThat(rows.jobRunsByKey().get(key)).containsExactly(7L);
        assertThat(rows.lowVisibilityByKey().get(key)).isFalse();
    }

    @Test
    @DisplayName("accept: a five-element row carries a null job run id and no detail")
    void accept_fiveElementRowHasNullJobRun() {
        EvaluationViewService.DispositionRows rows = emptyRows();

        rows.accept(new Object[] {"Bamburgh", DATE, "SUNRISE", "EVALUATED", AT});

        String key = "Bamburgh|2026-04-23|SUNRISE";
        assertThat(rows.jobRunsByKey().get(key)).containsExactly((Long) null);
        assertThat(rows.lowVisibilityByKey().get(key)).isFalse();
    }

    @Test
    @DisplayName("accept: a seven-element row with the visibility reason reads as low visibility")
    void accept_sevenElementRowWithVisibilityReasonIsLowVisibility() {
        EvaluationViewService.DispositionRows rows = emptyRows();

        rows.accept(new Object[] {"Bamburgh", DATE, "SUNRISE", "SKIPPED_TRIAGED", AT, 7L, VISIBILITY_TEXT});

        assertThat(rows.lowVisibilityByKey().get("Bamburgh|2026-04-23|SUNRISE")).isTrue();
    }

    @Test
    @DisplayName("accept: a seven-element row with another reason, or a null one, is not low visibility")
    void accept_otherOrNullDetailIsNotLowVisibility() {
        EvaluationViewService.DispositionRows rows = emptyRows();

        rows.accept(new Object[] {"Rain", DATE, "SUNRISE", "SKIPPED_TRIAGED", AT, 7L, "Precipitation 3 mm"});
        rows.accept(new Object[] {"Null", DATE, "SUNRISE", "SKIPPED_TRIAGED", AT, 7L, null});

        assertThat(rows.lowVisibilityByKey().get("Rain|2026-04-23|SUNRISE")).isFalse();
        assertThat(rows.lowVisibilityByKey().get("Null|2026-04-23|SUNRISE")).isFalse();
    }

    @Test
    @DisplayName("accept: two rows of one slot union dispositions and job runs, and AND the visibility flag")
    void accept_tiedRowsMerge() {
        EvaluationViewService.DispositionRows rows = emptyRows();

        rows.accept(new Object[] {"Bamburgh", DATE, "SUNRISE", "SKIPPED_TRIAGED", AT, 7L, VISIBILITY_TEXT});
        rows.accept(new Object[] {"Bamburgh", DATE, "SUNRISE", "EVALUATED", AT, 8L, "Precipitation 3 mm"});

        String key = "Bamburgh|2026-04-23|SUNRISE";
        assertThat(rows.dispositionsByKey().get(key)).containsExactlyInAnyOrder("SKIPPED_TRIAGED", "EVALUATED");
        assertThat(rows.jobRunsByKey().get(key)).containsExactlyInAnyOrder(7L, 8L);
        assertThat(rows.lowVisibilityByKey().get(key)).isFalse();
    }

    @Test
    @DisplayName("accept: both low-cloud texts fold to lowCloud; other reasons and disagreeing tied rows do not")
    void accept_lowCloudFold() {
        EvaluationViewService.DispositionRows rows = emptyRows();

        rows.accept(new Object[] {"Solar", DATE, "SUNSET", "SKIPPED_TRIAGED", AT, 7L,
                "Solar horizon low cloud 71% — sun blocked"});
        rows.accept(new Object[] {"Observer", DATE, "SUNSET", "SKIPPED_TRIAGED", AT, 7L,
                "Low cloud cover 88% — sun blocked"});
        rows.accept(new Object[] {"Vis", DATE, "SUNSET", "SKIPPED_TRIAGED", AT, 7L, VISIBILITY_TEXT});
        rows.accept(new Object[] {"Rain", DATE, "SUNSET", "SKIPPED_TRIAGED", AT, 7L, "Precipitation 3 mm"});
        rows.accept(new Object[] {"Null", DATE, "SUNSET", "SKIPPED_TRIAGED", AT, 7L, null});
        rows.accept(new Object[] {"Tied", DATE, "SUNSET", "SKIPPED_TRIAGED", AT, 7L,
                "Solar horizon low cloud 71% — sun blocked"});
        rows.accept(new Object[] {"Tied", DATE, "SUNSET", "SKIPPED_TRIAGED", AT, 8L, "Precipitation 3 mm"});

        assertThat(rows.lowCloudByKey().get("Solar|2026-04-23|SUNSET")).isTrue();
        assertThat(rows.lowCloudByKey().get("Observer|2026-04-23|SUNSET")).isTrue();
        assertThat(rows.lowCloudByKey().get("Vis|2026-04-23|SUNSET")).isFalse();
        assertThat(rows.lowCloudByKey().get("Rain|2026-04-23|SUNSET")).isFalse();
        assertThat(rows.lowCloudByKey().get("Null|2026-04-23|SUNSET")).isFalse();
        assertThat(rows.lowCloudByKey().get("Tied|2026-04-23|SUNSET")).isFalse();
    }

    @Test
    @DisplayName("latestBySlot: lowCloud is true only for a SKIPPED_TRIAGED slot whose rows all say low cloud")
    void latestBySlot_lowCloudOnlyForTriaged() {
        EvaluationViewService.DispositionRows rows = emptyRows();
        rows.jobRunsByKey().put("t", new HashSet<>(Set.of(5L)));
        rows.jobRunsByKey().put("n", new HashSet<>(Set.of(5L)));
        rows.lowCloudByKey().put("t", true);
        rows.lowCloudByKey().put("n", true);

        Map<String, EvaluationViewService.LatestDisposition> latest = EvaluationViewService.latestBySlot(rows,
                Map.of("t", DispositionCategory.SKIPPED_TRIAGED, "n", DispositionCategory.SKIPPED_NO_REFRESH_NEEDED),
                Set.of());

        assertThat(latest.get("t").lowCloud()).isTrue();
        assertThat(latest.get("n").lowCloud()).isFalse();
    }

    // ---------------------------------------------------------------- SettledSlots.settle

    @Test
    @DisplayName("settle: a slot with two distinct dispositions is left out entirely")
    void settle_conflictingDispositionsAreLeftOut() {
        EvaluationViewService.DispositionRows rows = emptyRows();
        rows.dispositionsByKey().put("k", new HashSet<>(Set.of("SKIPPED_TRIAGED", "EVALUATED")));
        rows.jobRunsByKey().put("k", new HashSet<>(Set.of(5L)));

        EvaluationViewService.SettledSlots settled = EvaluationViewService.SettledSlots.settle(rows, true);

        assertThat(settled.triagedKeys()).isEmpty();
        assertThat(settled.categoryByKey()).isEmpty();
        assertThat(settled.submittedJobRuns()).isEmpty();
    }

    @Test
    @DisplayName("settle: a lone SKIPPED_TRIAGED slot is triaged and categorised, with no job runs gathered")
    void settle_triagedSlot() {
        EvaluationViewService.DispositionRows rows = emptyRows();
        rows.dispositionsByKey().put("k", new HashSet<>(Set.of("SKIPPED_TRIAGED")));
        rows.jobRunsByKey().put("k", new HashSet<>(Set.of(5L)));

        EvaluationViewService.SettledSlots settled = EvaluationViewService.SettledSlots.settle(rows, true);

        assertThat(settled.triagedKeys()).containsExactly("k");
        assertThat(settled.categoryByKey()).containsExactly(
                Map.entry("k", DispositionCategory.SKIPPED_TRIAGED));
        assertThat(settled.submittedJobRuns()).isEmpty();
    }

    @Test
    @DisplayName("settle: with cycles on, an EVALUATED and a FORCE_EVALUATED slot gather their job runs")
    void settle_submittedSlotsGatherJobRunsWhenCyclesAreRead() {
        EvaluationViewService.DispositionRows rows = emptyRows();
        rows.dispositionsByKey().put("a", new HashSet<>(Set.of("EVALUATED")));
        rows.jobRunsByKey().put("a", new HashSet<>(Set.of(5L)));
        rows.dispositionsByKey().put("b", new HashSet<>(Set.of("FORCE_EVALUATED")));
        rows.jobRunsByKey().put("b", new HashSet<>(Set.of(6L)));

        EvaluationViewService.SettledSlots settled = EvaluationViewService.SettledSlots.settle(rows, true);

        assertThat(settled.triagedKeys()).isEmpty();
        assertThat(settled.categoryByKey()).containsOnly(
                Map.entry("a", DispositionCategory.EVALUATED),
                Map.entry("b", DispositionCategory.FORCE_EVALUATED));
        assertThat(settled.submittedJobRuns()).containsExactlyInAnyOrder(5L, 6L);
    }

    @Test
    @DisplayName("settle: with cycles off, submitted slots are categorised but no job runs are gathered")
    void settle_cyclesOffGathersNoJobRuns() {
        EvaluationViewService.DispositionRows rows = emptyRows();
        rows.dispositionsByKey().put("a", new HashSet<>(Set.of("EVALUATED")));
        rows.jobRunsByKey().put("a", new HashSet<>(Set.of(5L)));

        EvaluationViewService.SettledSlots settled = EvaluationViewService.SettledSlots.settle(rows, false);

        assertThat(settled.categoryByKey()).containsExactly(Map.entry("a", DispositionCategory.EVALUATED));
        assertThat(settled.submittedJobRuns()).isEmpty();
    }

    @Test
    @DisplayName("settle: a non-submitted category with cycles on gathers no job runs")
    void settle_nonSubmittedCategoryGathersNoJobRuns() {
        EvaluationViewService.DispositionRows rows = emptyRows();
        rows.dispositionsByKey().put("a", new HashSet<>(Set.of("SKIPPED_STABILITY")));
        rows.jobRunsByKey().put("a", new HashSet<>(Set.of(5L)));

        EvaluationViewService.SettledSlots settled = EvaluationViewService.SettledSlots.settle(rows, true);

        assertThat(settled.categoryByKey()).containsExactly(
                Map.entry("a", DispositionCategory.SKIPPED_STABILITY));
        assertThat(settled.submittedJobRuns()).isEmpty();
    }

    @Test
    @DisplayName("settle: an unparseable disposition name is neither triaged nor categorised")
    void settle_unknownDispositionIsIgnored() {
        EvaluationViewService.DispositionRows rows = emptyRows();
        rows.dispositionsByKey().put("a", new HashSet<>(Set.of("NOT_A_CATEGORY")));
        rows.jobRunsByKey().put("a", new HashSet<>(Set.of(5L)));

        EvaluationViewService.SettledSlots settled = EvaluationViewService.SettledSlots.settle(rows, true);

        assertThat(settled.triagedKeys()).isEmpty();
        assertThat(settled.categoryByKey()).isEmpty();
        assertThat(settled.submittedJobRuns()).isEmpty();
    }

    // ---------------------------------------------------------------- latestBySlot

    @Test
    @DisplayName("latestBySlot: a submitted slot whose job runs all ended reads cycleEnded")
    void latestBySlot_submittedAndEnded() {
        EvaluationViewService.DispositionRows rows = emptyRows();
        rows.jobRunsByKey().put("a", new HashSet<>(Set.of(5L, 6L)));
        rows.lowVisibilityByKey().put("a", false);

        Map<String, EvaluationViewService.LatestDisposition> latest = EvaluationViewService.latestBySlot(
                rows, Map.of("a", DispositionCategory.EVALUATED), Set.of(5L, 6L, 9L));

        assertThat(latest).containsExactly(Map.entry("a",
                new EvaluationViewService.LatestDisposition(DispositionCategory.EVALUATED, true, false)));
    }

    @Test
    @DisplayName("latestBySlot: a submitted slot with one job run not ended is not cycleEnded")
    void latestBySlot_submittedButOneRunOpen() {
        EvaluationViewService.DispositionRows rows = emptyRows();
        rows.jobRunsByKey().put("a", new HashSet<>(Set.of(5L, 6L)));
        rows.lowVisibilityByKey().put("a", false);

        Map<String, EvaluationViewService.LatestDisposition> latest = EvaluationViewService.latestBySlot(
                rows, Map.of("a", DispositionCategory.FORCE_EVALUATED), Set.of(5L));

        assertThat(latest.get("a")).isEqualTo(
                new EvaluationViewService.LatestDisposition(DispositionCategory.FORCE_EVALUATED, false, false));
    }

    @Test
    @DisplayName("latestBySlot: a submitted slot with a null job run is never cycleEnded")
    void latestBySlot_nullJobRunNeverEnds() {
        EvaluationViewService.DispositionRows rows = emptyRows();
        Set<Long> runs = new HashSet<>();
        runs.add(null);
        runs.add(5L);
        rows.jobRunsByKey().put("a", runs);
        rows.lowVisibilityByKey().put("a", false);

        Map<String, EvaluationViewService.LatestDisposition> latest = EvaluationViewService.latestBySlot(
                rows, Map.of("a", DispositionCategory.EVALUATED), Set.of(5L));

        assertThat(latest.get("a")).isEqualTo(
                new EvaluationViewService.LatestDisposition(DispositionCategory.EVALUATED, false, false));
    }

    @Test
    @DisplayName("latestBySlot: a non-submitted slot is not cycleEnded even when its runs are in the ended set")
    void latestBySlot_nonSubmittedIsNeverEnded() {
        EvaluationViewService.DispositionRows rows = emptyRows();
        rows.jobRunsByKey().put("a", new HashSet<>(Set.of(5L)));
        rows.lowVisibilityByKey().put("a", false);

        Map<String, EvaluationViewService.LatestDisposition> latest = EvaluationViewService.latestBySlot(
                rows, Map.of("a", DispositionCategory.SKIPPED_STABILITY), Set.of(5L));

        assertThat(latest.get("a").cycleEnded()).isFalse();
    }

    @Test
    @DisplayName("latestBySlot: low visibility needs SKIPPED_TRIAGED and a true flag")
    void latestBySlot_lowVisibilityNeedsTriagedAndFlag() {
        EvaluationViewService.DispositionRows rows = emptyRows();
        for (String key : List.of("triagedFlagged", "triagedUnflagged", "triagedMissing", "otherFlagged")) {
            rows.jobRunsByKey().put(key, new HashSet<>(Set.of(5L)));
        }
        rows.lowVisibilityByKey().put("triagedFlagged", true);
        rows.lowVisibilityByKey().put("triagedUnflagged", false);
        rows.lowVisibilityByKey().put("otherFlagged", true);

        Map<String, EvaluationViewService.LatestDisposition> latest = EvaluationViewService.latestBySlot(rows,
                Map.of("triagedFlagged", DispositionCategory.SKIPPED_TRIAGED,
                        "triagedUnflagged", DispositionCategory.SKIPPED_TRIAGED,
                        "triagedMissing", DispositionCategory.SKIPPED_TRIAGED,
                        "otherFlagged", DispositionCategory.SKIPPED_STABILITY),
                Set.of());

        assertThat(latest.get("triagedFlagged").lowVisibility()).isTrue();
        assertThat(latest.get("triagedUnflagged").lowVisibility()).isFalse();
        assertThat(latest.get("triagedMissing").lowVisibility()).isFalse();
        assertThat(latest.get("otherFlagged").lowVisibility()).isFalse();
    }

    @Test
    @DisplayName("latestBySlot: no categories gives an empty map")
    void latestBySlot_emptyInEmptyOut() {
        assertThat(EvaluationViewService.latestBySlot(emptyRows(), Map.of(), Set.of())).isEmpty();
    }

    // ---------------------------------------------------------------- loadServeTriage

    @Test
    @DisplayName("loadServeTriage: a disposition read failure returns EMPTY and never asks for ended cycles")
    void loadServeTriage_readFailureIsEmpty() {
        when(forecastRunDispositionRepository.findLatestNonCachedDispositions(DATE, DATE))
                .thenThrow(new IllegalStateException("db down"));

        EvaluationViewService.ServeTriage triage =
                service.loadServeTriage(DATE, DATE, Set.of(TargetType.SUNRISE));

        assertThat(triage.triagedByKey()).isEmpty();
        assertThat(triage.latestBySlot()).isEmpty();
        verifyNoInteractions(pipelineRunRepository);
    }

    @Test
    @DisplayName("loadServeTriage: a submitted slot whose job run ended reads cycleEnded, via the cycle query")
    void loadServeTriage_endedCycleIsRead() {
        when(forecastRunDispositionRepository.findLatestNonCachedDispositions(DATE, DATE))
                .thenReturn(List.<Object[]>of(
                        new Object[] {"Bamburgh", DATE, "SUNRISE", "EVALUATED", AT, 7L}));
        when(pipelineRunRepository.endedDispositionJobRunIds(Set.of(7L))).thenReturn(List.of(7L));

        EvaluationViewService.ServeTriage triage =
                service.loadServeTriage(DATE, DATE, Set.of(TargetType.SUNRISE));

        assertThat(triage.latestBySlot()).containsExactly(Map.entry("Bamburgh|2026-04-23|SUNRISE",
                new EvaluationViewService.LatestDisposition(DispositionCategory.EVALUATED, true, false)));
        assertThat(triage.triagedByKey()).isEmpty();
    }

    // ---------------------------------------------------------------- keepLatest

    @Test
    @DisplayName("keepLatest: the first row for a slot is kept")
    void keepLatest_firstRowIsKept() {
        Map<String, ForecastEvaluationEntity> latest = new HashMap<>();
        ForecastEvaluationEntity first = row(bamburgh, DATE, TargetType.SUNSET,
                LocalDateTime.of(2026, 4, 22, 6, 0), 3);

        EvaluationViewService.keepLatest(latest, first);

        assertThat(latest).containsExactly(Map.entry("2026-04-23|SUNSET", first));
    }

    @Test
    @DisplayName("keepLatest: a strictly newer row replaces the older one")
    void keepLatest_newerRowReplaces() {
        Map<String, ForecastEvaluationEntity> latest = new HashMap<>();
        ForecastEvaluationEntity older = row(bamburgh, DATE, TargetType.SUNSET,
                LocalDateTime.of(2026, 4, 22, 6, 0), 3);
        ForecastEvaluationEntity newer = row(bamburgh, DATE, TargetType.SUNSET,
                LocalDateTime.of(2026, 4, 22, 7, 0), 4);
        latest.put("2026-04-23|SUNSET", older);

        EvaluationViewService.keepLatest(latest, newer);

        assertThat(latest.get("2026-04-23|SUNSET")).isSameAs(newer);
    }

    @Test
    @DisplayName("keepLatest: an exactly tied row does not replace the first one")
    void keepLatest_tiedRowDoesNotReplace() {
        Map<String, ForecastEvaluationEntity> latest = new HashMap<>();
        ForecastEvaluationEntity first = row(bamburgh, DATE, TargetType.SUNSET,
                LocalDateTime.of(2026, 4, 22, 6, 0), 3);
        ForecastEvaluationEntity tied = row(bamburgh, DATE, TargetType.SUNSET,
                LocalDateTime.of(2026, 4, 22, 6, 0), 5);
        latest.put("2026-04-23|SUNSET", first);

        EvaluationViewService.keepLatest(latest, tied);

        assertThat(latest.get("2026-04-23|SUNSET")).isSameAs(first);
    }

    @Test
    @DisplayName("keepLatest: an older row does not replace the newer one, and other slots are untouched")
    void keepLatest_olderRowDoesNotReplace() {
        Map<String, ForecastEvaluationEntity> latest = new HashMap<>();
        ForecastEvaluationEntity newer = row(bamburgh, DATE, TargetType.SUNSET,
                LocalDateTime.of(2026, 4, 22, 7, 0), 4);
        ForecastEvaluationEntity sunrise = row(bamburgh, DATE, TargetType.SUNRISE,
                LocalDateTime.of(2026, 4, 22, 1, 0), 2);
        ForecastEvaluationEntity older = row(bamburgh, DATE, TargetType.SUNSET,
                LocalDateTime.of(2026, 4, 22, 6, 0), 3);
        latest.put("2026-04-23|SUNSET", newer);
        latest.put("2026-04-23|SUNRISE", sunrise);

        EvaluationViewService.keepLatest(latest, older);

        assertThat(latest.get("2026-04-23|SUNSET")).isSameAs(newer);
        assertThat(latest.get("2026-04-23|SUNRISE")).isSameAs(sunrise);
    }

    // ---------------------------------------------------------------- carryForwardUnrostered

    @Test
    @DisplayName("carryForward: a cached key absent from the result is copied in whole")
    void carryForward_absentKeyIsAdded() {
        BriefingEvaluationResult renamed = new BriefingEvaluationResult("Old name", 4, 70, 60, "Good", null, null);
        Map<String, Map<String, BriefingEvaluationResult>> byKey = new HashMap<>();
        Map<String, Map<String, BriefingEvaluationResult>> cached = Map.of("k", Map.of("Old name", renamed));

        EvaluationViewService.carryForwardUnrostered(byKey, cached);

        assertThat(byKey).containsOnlyKeys("k");
        assertThat(byKey.get("k")).containsExactly(Map.entry("Old name", renamed));
    }

    @Test
    @DisplayName("carryForward: a location already resolved keeps its resolved result, a missing one is added")
    void carryForward_existingLocationWins() {
        BriefingEvaluationResult resolved = new BriefingEvaluationResult("Bamburgh", 2, 40, 30, "Resolved", null, null);
        BriefingEvaluationResult stale = new BriefingEvaluationResult("Bamburgh", 5, 90, 90, "Cached", null, null);
        BriefingEvaluationResult renamed = new BriefingEvaluationResult("Old name", 4, 70, 60, "Good", null, null);
        Map<String, Map<String, BriefingEvaluationResult>> byKey = new HashMap<>();
        byKey.put("k", new HashMap<>(Map.of("Bamburgh", resolved)));
        Map<String, Map<String, BriefingEvaluationResult>> cached =
                Map.of("k", Map.of("Bamburgh", stale, "Old name", renamed));

        EvaluationViewService.carryForwardUnrostered(byKey, cached);

        assertThat(byKey.get("k")).containsOnly(
                Map.entry("Bamburgh", resolved), Map.entry("Old name", renamed));
    }

    @Test
    @DisplayName("carryForward: nothing cached leaves the result untouched")
    void carryForward_emptyCacheChangesNothing() {
        BriefingEvaluationResult resolved = new BriefingEvaluationResult("Bamburgh", 2, 40, 30, "Resolved", null, null);
        Map<String, Map<String, BriefingEvaluationResult>> byKey = new HashMap<>();
        byKey.put("k", new HashMap<>(Map.of("Bamburgh", resolved)));

        EvaluationViewService.carryForwardUnrostered(byKey, Map.of());

        assertThat(byKey).containsExactly(Map.entry("k", Map.of("Bamburgh", resolved)));
    }

    // ---------------------------------------------------------------- getScoresForEnrichmentBulk stages

    @Test
    @DisplayName("bulk: an empty roster asks for no cache or forecast rows and returns an empty map")
    void bulk_emptyRosterReturnsEmpty() {
        when(locationService.findAllEnabled()).thenReturn(List.of());

        Map<String, Map<String, BriefingEvaluationResult>> result =
                service.getScoresForEnrichmentBulk(DATE, NEXT, Set.of(TargetType.SUNRISE));

        assertThat(result).isEmpty();
        verify(forecastEvaluationRepository, never()).findLatestRunPerSlotByLocationIds(List.of(), DATE, NEXT);
    }

    @Test
    @DisplayName("bulk: a location with no region contributes nothing and is not sent to the forecast query")
    void bulk_regionlessLocationIsSkipped() {
        when(locationService.findAllEnabled()).thenReturn(List.of(orphan));

        Map<String, Map<String, BriefingEvaluationResult>> result =
                service.getScoresForEnrichmentBulk(DATE, DATE, Set.of(TargetType.SUNRISE));

        assertThat(result).isEmpty();
        verify(forecastEvaluationRepository, never()).findLatestRunPerSlotByLocationIds(List.of(3L), DATE, DATE);
    }

    @Test
    @DisplayName("bulk: the cache is read per region, date and type; the write stamp is read only for a "
            + "non-empty entry")
    void bulk_cacheStampIsReadOnlyForNonEmptyEntries() {
        BriefingEvaluationResult sunriseCached =
                new BriefingEvaluationResult("Bamburgh", 4, 70, 60, "Good", null, null);
        when(locationService.findAllEnabled()).thenReturn(List.of(bamburgh));
        when(briefingEvaluationService.getCachedScores("North", DATE, TargetType.SUNRISE))
                .thenReturn(Map.of("Bamburgh", sunriseCached));
        when(briefingEvaluationService.getCachedEvaluatedAt("North", DATE, TargetType.SUNRISE))
                .thenReturn(java.util.Optional.of(AT));
        when(briefingEvaluationService.getCachedScores("North", DATE, TargetType.SUNSET))
                .thenReturn(Map.of());
        when(forecastEvaluationRepository.findLatestRunPerSlotByLocationIds(List.of(1L), DATE, DATE))
                .thenReturn(List.of());

        Map<String, Map<String, BriefingEvaluationResult>> result = service.getScoresForEnrichmentBulk(
                DATE, DATE, Set.of(TargetType.SUNRISE, TargetType.SUNSET));

        assertThat(result).containsOnlyKeys("North|2026-04-23|SUNRISE");
        assertThat(result.get("North|2026-04-23|SUNRISE").get("Bamburgh").rating()).isEqualTo(4);
        verify(briefingEvaluationService, never()).getCachedEvaluatedAt("North", DATE, TargetType.SUNSET);
    }

    @Test
    @DisplayName("bulk: forecast rows of an unrequested type are dropped, the newest of the rest wins, "
            + "and a row for a location with a different id is not mixed in")
    void bulk_forecastRowsAreFilteredAndReducedToLatest() {
        LocationEntity sandsend = new LocationEntity();
        sandsend.setId(2L);
        sandsend.setName("Sandsend");
        sandsend.setRegion(region);
        sandsend.setLat(54.5);
        sandsend.setLon(-0.66);
        when(locationService.findAllEnabled()).thenReturn(List.of(bamburgh, sandsend));
        when(briefingEvaluationService.getCachedScores("North", DATE, TargetType.SUNSET))
                .thenReturn(Map.of());
        when(forecastEvaluationRepository.findLatestRunPerSlotByLocationIds(List.of(1L, 2L), DATE, DATE))
                .thenReturn(List.of(
                        row(bamburgh, DATE, TargetType.SUNSET, LocalDateTime.of(2026, 4, 22, 6, 0), 2),
                        row(bamburgh, DATE, TargetType.SUNSET, LocalDateTime.of(2026, 4, 22, 8, 0), 4),
                        row(bamburgh, DATE, TargetType.SUNRISE, LocalDateTime.of(2026, 4, 22, 9, 0), 5),
                        row(sandsend, DATE, TargetType.SUNSET, LocalDateTime.of(2026, 4, 22, 7, 0), 3)));

        Map<String, Map<String, BriefingEvaluationResult>> result =
                service.getScoresForEnrichmentBulk(DATE, DATE, Set.of(TargetType.SUNSET));

        assertThat(result).containsOnlyKeys("North|2026-04-23|SUNSET");
        Map<String, BriefingEvaluationResult> byLocation = result.get("North|2026-04-23|SUNSET");
        assertThat(byLocation.get("Bamburgh").rating()).isEqualTo(4);
        assertThat(byLocation.get("Bamburgh").summary()).isEqualTo("s8");
        assertThat(byLocation.get("Sandsend").rating()).isEqualTo(3);
    }

    @Test
    @DisplayName("bulk: a cached entry for a location outside the roster is carried forward untouched")
    void bulk_unrosteredCachedEntryIsCarriedForward() {
        BriefingEvaluationResult gone = new BriefingEvaluationResult("Gone", 5, 90, 80, "Cached", null, null);
        when(locationService.findAllEnabled()).thenReturn(List.of(bamburgh));
        when(briefingEvaluationService.getCachedScores("North", DATE, TargetType.SUNRISE))
                .thenReturn(Map.of("Gone", gone));
        when(briefingEvaluationService.getCachedEvaluatedAt("North", DATE, TargetType.SUNRISE))
                .thenReturn(java.util.Optional.empty());
        when(forecastEvaluationRepository.findLatestRunPerSlotByLocationIds(List.of(1L), DATE, DATE))
                .thenReturn(List.of());

        Map<String, Map<String, BriefingEvaluationResult>> result =
                service.getScoresForEnrichmentBulk(DATE, DATE, Set.of(TargetType.SUNRISE));

        assertThat(result.get("North|2026-04-23|SUNRISE")).containsExactly(Map.entry("Gone", gone));
    }

    // ---------------------------------------------------------------- SlotId through the view merge

    @Test
    @DisplayName("forLocation: an unknown location id gives the empty view carrying only id, date and event")
    void forLocation_unknownLocationIsAnEmptyViewWithNullNames() {
        when(locationService.findAllEnabled()).thenReturn(List.of());

        LocationEvaluationView view = service.forLocation(99L, DATE, TargetType.SUNSET);

        assertThat(view.locationId()).isEqualTo(99L);
        assertThat(view.locationName()).isNull();
        assertThat(view.regionId()).isNull();
        assertThat(view.regionName()).isNull();
        assertThat(view.date()).isEqualTo(DATE);
        assertThat(view.targetType()).isEqualTo(TargetType.SUNSET);
        assertThat(view.source()).isEqualTo(LocationEvaluationView.Source.NONE);
    }

    @Test
    @DisplayName("forLocation: a scored forecast row carries the slot's location and region identity")
    void forLocation_scoredRowCarriesSlotIdentity() {
        when(locationService.findAllEnabled()).thenReturn(List.of(bamburgh));
        when(briefingEvaluationService.getCachedScores("North", DATE, TargetType.SUNSET))
                .thenReturn(Map.of());
        when(forecastEvaluationRepository
                .findTopByLocationIdAndTargetDateAndTargetTypeOrderByForecastRunAtDesc(
                        1L, DATE, TargetType.SUNSET, org.springframework.data.domain.PageRequest.of(0, 1)))
                .thenReturn(List.of(row(bamburgh, DATE, TargetType.SUNSET,
                        LocalDateTime.of(2026, 4, 22, 8, 0), 4)));

        LocationEvaluationView view = service.forLocation(1L, DATE, TargetType.SUNSET);

        assertThat(view.locationId()).isEqualTo(1L);
        assertThat(view.locationName()).isEqualTo("Bamburgh");
        assertThat(view.regionId()).isEqualTo(10L);
        assertThat(view.regionName()).isEqualTo("North");
        assertThat(view.date()).isEqualTo(DATE);
        assertThat(view.targetType()).isEqualTo(TargetType.SUNSET);
        assertThat(view.source()).isEqualTo(LocationEvaluationView.Source.FORECAST_EVALUATION_SCORED);
        assertThat(view.rating()).isEqualTo(4);
    }

    @Test
    @DisplayName("forLocation: a winning cached result carries every slot field in its own place")
    void forLocation_cachedViewCarriesEverySlotField() {
        bamburgh.setId(41L);
        region.setId(77L);
        when(locationService.findAllEnabled()).thenReturn(List.of(bamburgh));
        when(briefingEvaluationService.getCachedScores("North", NEXT, TargetType.SUNSET))
                .thenReturn(Map.of("Bamburgh",
                        new BriefingEvaluationResult("Bamburgh", 4, 70, 60, "Good", null, null)));
        when(briefingEvaluationService.getCachedEvaluatedAt("North", NEXT, TargetType.SUNSET))
                .thenReturn(java.util.Optional.of(AT));

        LocationEvaluationView view = service.forLocation(41L, NEXT, TargetType.SUNSET);

        assertThat(view.source()).isEqualTo(LocationEvaluationView.Source.CACHED_EVALUATION);
        assertThat(view.locationId()).isEqualTo(41L);
        assertThat(view.locationName()).isEqualTo("Bamburgh");
        assertThat(view.regionId()).isEqualTo(77L);
        assertThat(view.regionName()).isEqualTo("North");
        assertThat(view.date()).isEqualTo(NEXT);
        assertThat(view.targetType()).isEqualTo(TargetType.SUNSET);
    }

    @Test
    @DisplayName("forLocation: a triaged forecast row carries every slot field in its own place")
    void forLocation_triageViewCarriesEverySlotField() {
        bamburgh.setId(41L);
        region.setId(77L);
        when(locationService.findAllEnabled()).thenReturn(List.of(bamburgh));
        when(briefingEvaluationService.getCachedScores("North", NEXT, TargetType.SUNRISE))
                .thenReturn(Map.of());
        ForecastEvaluationEntity triaged = ForecastEvaluationEntity.builder()
                .location(bamburgh).targetDate(NEXT).targetType(TargetType.SUNRISE)
                .forecastRunAt(LocalDateTime.of(2026, 4, 22, 8, 0))
                .triage(new TriageDetails(TriageReason.HIGH_CLOUD, "cloudy"))
                .build();
        when(forecastEvaluationRepository
                .findTopByLocationIdAndTargetDateAndTargetTypeOrderByForecastRunAtDesc(
                        41L, NEXT, TargetType.SUNRISE, org.springframework.data.domain.PageRequest.of(0, 1)))
                .thenReturn(List.of(triaged));

        LocationEvaluationView view = service.forLocation(41L, NEXT, TargetType.SUNRISE);

        assertThat(view.source()).isEqualTo(LocationEvaluationView.Source.FORECAST_EVALUATION_TRIAGE);
        assertThat(view.locationId()).isEqualTo(41L);
        assertThat(view.locationName()).isEqualTo("Bamburgh");
        assertThat(view.regionId()).isEqualTo(77L);
        assertThat(view.regionName()).isEqualTo("North");
        assertThat(view.date()).isEqualTo(NEXT);
        assertThat(view.targetType()).isEqualTo(TargetType.SUNRISE);
    }
}
