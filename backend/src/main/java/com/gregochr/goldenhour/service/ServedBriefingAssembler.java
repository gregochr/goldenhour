package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BigSeasDay;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingEvaluationResult;
import com.gregochr.goldenhour.model.BriefingEventSummary;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.LocationTideFact;
import com.gregochr.goldenhour.repository.LocationPoint;
import com.gregochr.goldenhour.service.warnings.WarningOverlay;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Owns the ordered, serve-time composition that turns a stored briefing snapshot into what a
 * client is served: re-enrichment, the honesty filter, movement, the tide
 * rollup, and the window projection.
 *
 * <p>{@link BriefingService} keeps cache access and refresh (build-path) orchestration; this class
 * owns the composition alone, so a serve-path change lands in one class with one job rather than
 * inside the 1300+-line orchestrator. See {@code docs/engineering/served-briefing-assembler-plan.md}
 * for the extraction's rationale and the two wiring failure modes this class's construction is
 * shaped to avoid.
 *
 * <p><b>Not wired via a {@link BriefingScoreEnricher} bean satisfied by a
 * {@code BriefingService::enrichWithCachedScores} method reference.</b> That factory method would
 * need a fully-constructed {@code BriefingService} bean, and {@code BriefingService} needs this
 * class — a startup cycle that the ordinary local test gate does not catch, because it excludes the
 * context-booting tests. Instead, this bean is built with no reference to {@code BriefingService} at
 * all, and {@code BriefingService}'s own constructor binds the enricher afterwards via {@link
 * #bindScoreEnricher}, once both beans exist.
 */
@Service
class ServedBriefingAssembler {

    private static final Logger LOG = LoggerFactory.getLogger(ServedBriefingAssembler.class);

    private final BriefingRegionSnapshotService regionSnapshotService;
    private final WindowTideRollupBuilder windowTideRollupBuilder;
    private final EvaluationViewService evaluationViewService;
    private final Clock clock;

    /**
     * The enrichment socket, now injected like any other collaborator.
     *
     * <p>This was a non-final field bound by a setter from {@code BriefingService}'s constructor,
     * because the only implementation was {@code BriefingService::enrichWithCachedScores} and a
     * constructor parameter would have made the two beans depend on each other. Extracting
     * {@link BriefingRegionEvaluationRollup} removed the cycle at its source — the rollup needs
     * nothing but a {@code Clock} — so ordinary constructor injection works, and with it goes the
     * window in which this field could be observed null.
     */
    private final BriefingScoreEnricher scoreEnricher;
    private final LocationPointProvider locationPointProvider;
    private final NeighbourGuardProperties neighbourGuardProperties;
    private final NeighbourGuardLog neighbourGuardLog;
    private final BigSeasBuilder bigSeasBuilder;
    private final WarningOverlay warningOverlay;

    @Autowired
    ServedBriefingAssembler(BriefingRegionSnapshotService regionSnapshotService,
            WindowTideRollupBuilder windowTideRollupBuilder,
            @Lazy EvaluationViewService evaluationViewService,
            Clock clock,
            BriefingScoreEnricher scoreEnricher,
            LocationPointProvider locationPointProvider,
            NeighbourGuardProperties neighbourGuardProperties,
            NeighbourGuardLog neighbourGuardLog,
            BigSeasBuilder bigSeasBuilder,
            WarningOverlay warningOverlay) {
        this.regionSnapshotService = regionSnapshotService;
        this.windowTideRollupBuilder = windowTideRollupBuilder;
        this.evaluationViewService = evaluationViewService;
        this.clock = clock;
        this.scoreEnricher = scoreEnricher;
        this.locationPointProvider = locationPointProvider;
        this.neighbourGuardProperties = neighbourGuardProperties;
        this.neighbourGuardLog = neighbourGuardLog;
        this.bigSeasBuilder = bigSeasBuilder;
        this.warningOverlay = warningOverlay;
    }

    /**
     * The constructor every caller used before the weather-warning overlay existed: the overlay is off, so the served
     * briefing carries no {@code warningIds}.
     *
     * @param regionSnapshotService    the region snapshot reader
     * @param windowTideRollupBuilder  the window tide rollup
     * @param evaluationViewService    the evaluation view (lazy)
     * @param clock                    the injected clock
     * @param scoreEnricher            the enrichment socket
     * @param locationPointProvider    the neighbour guard's coordinates
     * @param neighbourGuardProperties the neighbour guard configuration
     * @param neighbourGuardLog        the neighbour guard log
     * @param bigSeasBuilder           the big-seas builder
     */
    ServedBriefingAssembler(BriefingRegionSnapshotService regionSnapshotService,
            WindowTideRollupBuilder windowTideRollupBuilder,
            EvaluationViewService evaluationViewService,
            Clock clock,
            BriefingScoreEnricher scoreEnricher,
            LocationPointProvider locationPointProvider,
            NeighbourGuardProperties neighbourGuardProperties,
            NeighbourGuardLog neighbourGuardLog,
            BigSeasBuilder bigSeasBuilder) {
        this(regionSnapshotService, windowTideRollupBuilder, evaluationViewService, clock,
                scoreEnricher, locationPointProvider, neighbourGuardProperties, neighbourGuardLog, bigSeasBuilder,
                WarningOverlay.disabled());
    }

    /**
     * Assembles the served briefing <b>without</b> the Plan-tab window projection: re-enrichment
     * and the honesty filter, in that order. The first stage of
     * {@link #assembleForPlan}; package-private so a test can use it as the unstripped oracle for
     * the slot-tide strip. Nothing serves it on its own.
     *
     * @param snapshot         the cached briefing, or {@code null} if none has been built yet
     * @param minCoverageRatio the coverage threshold threaded to the honesty filter, where it no longer
     *                         has any effect; see {@link BriefingHonestyFilter#apply(DailyBriefingResponse, double)}
     * @return the enriched, honesty-filtered response, or {@code null} if
     *         {@code snapshot} was {@code null}
     */
    DailyBriefingResponse assembleWithoutPlan(DailyBriefingResponse snapshot,
            double minCoverageRatio) {
        return filterHonestly(reEnrichVerdicts(snapshot), minCoverageRatio);
    }

    private DailyBriefingResponse filterHonestly(Reenriched reenriched, double minCoverageRatio) {
        return BriefingHonestyFilter.apply(
                reenriched.response(),
                minCoverageRatio,
                reenriched.latestBySlot(),
                clock);
    }

    /**
     * Assembles the served briefing <b>with</b> the Plan-tab window projection attached:
     * {@link #assembleWithoutPlan}, then movement, the per-window tide rollup, and finally
     * {@link PlanWindowProjector}. Backs {@link BriefingService#getCachedBriefingForApi()}.
     *
     * @param snapshot         the cached briefing, or {@code null} if none has been built yet
     * @param minCoverageRatio the coverage threshold threaded to the honesty filter (no longer has any effect there)
     * @return the fully assembled API payload, or {@code null} if {@code snapshot} was {@code null}
     */
    DailyBriefingResponse assembleForPlan(DailyBriefingResponse snapshot, double minCoverageRatio) {
        // The window projection is deliberately OUTERMOST. It reads regions to name a Best Bet, a
        // verdict and a rating, so it must see the same regions the caller does — and the honesty
        // filter blanks a zero-coverage region to STAND_DOWN with an empty slot list on the way
        // past. Projected any earlier, a window would confidently describe a region the same
        // response reports as unevaluable. See PlanWindowProjector.
        //
        // Movement is attached HERE and not inside assembleWithoutPlan: nothing renders a delta
        // except the Plan tab, and this is the Plan tab's payload.
        //
        // Before the projector, deliberately: the projector is the outermost step and rebuilds the
        // response through withPlan, which carries previousGeneratedAt and every region untouched.
        //
        // Per-location tide facts are projected from the RAW snapshot, before the honesty filter:
        // the filter empties a zero-coverage region's slots (the designed state of every window
        // Gate 4 does not score and of every travel day), and the tide facts come from stored
        // tide tables, not from Claude. Slot tide is never touched by re-enrichment,
        // so the snapshot's tide is the served tide. Read-only on the snapshot.
        Map<PlanWindowProjector.WindowKey, List<LocationTideFact>> tideFacts = snapshot == null
                ? Map.of() : WindowTideFactProjector.project(snapshot.days());
        // The neighbour guard marks a slot rated far above its neighbours so the projector's topSlot
        // does not NAME it. After the honesty filter, so a zero-coverage region's emptied slots are
        // not neighbours and the guard judges the ratings actually served; before the projector,
        // which reads the flag. Serve-time only: never on the build path, so daily_briefing_cache
        // never carries it.
        //
        // The carried-forward rule's low-cloud stand-downs are taken from the re-enriched response
        // BEFORE the honesty filter, which empties every region with no rated place: exactly the
        // regions that stood down entirely (skipped-slot-drift-plan.md section 3).
        Reenriched reenriched = reEnrichVerdicts(snapshot);
        List<NeighbourOutlierGuard.StoodDown> stoodDown = reenriched.response() == null
                || !neighbourGuardProperties.isEnabled()
                || !neighbourGuardProperties.getCarriedForward().isEnabled()
                ? List.of() : NeighbourOutlierGuard.lowCloudStandDowns(reenriched.response().days());
        DailyBriefingResponse filtered = markNeighbourOutliers(
                attachMovement(filterHonestly(reenriched, minCoverageRatio)), stoodDown);
        // The tide rollup is derived here rather than inside the projector so the projector stays a
        // pure function of the response: it needs three repositories, and the projector has none.
        // It is fed the FILTERED days for one reason only — the same day list the windows are
        // projected from, so a rollup can never be keyed to a window that no longer exists.
        //
        // UTC, deliberately not LONDON: BriefingSlot.solarEventTime (and every other stored clock
        // time this "now" is compared against inside the projector's isPast/afterglow check) is
        // UTC. Reading "now" through Europe/London put it an hour ahead of that axis during BST,
        // which declared a window past up to an hour early — see plan-verdict-consolidation-plan.md
        // §1 D4. This is the "one clock, two calendars" rule from the daysAhead work: DATES are
        // London, INSTANT comparisons are UTC, and this is an instant comparison.
        //
        // The clock is read ONCE: the same instant gives the UTC "now" and the UK civil "today" that bounds the
        // rendered horizon, and the same "today" stamps the BriefingVersion below, so the rendered set and the
        // version hash cannot disagree across UK midnight.
        Instant instant = clock.instant();
        LocalDateTime now = LocalDateTime.ofInstant(instant, ZoneOffset.UTC);
        LocalDate today = ForecastHorizon.civilDate(instant);
        DailyBriefingResponse projected = PlanWindowProjector.apply(
                filtered,
                now,
                today,
                filtered == null ? Map.of()
                        : windowTideRollupBuilder.build(filtered.days()),
                tideFacts);
        // LAST, after the projector, so nothing the projector reads is stripped from under it (the
        // facts themselves come from the raw snapshot above). See stripSlotTide.
        DailyBriefingResponse stripped = stripSlotTide(projected);
        // Big seas is attached LAST of all, after stripSlotTide, and only here: it is serve-path only, so
        // it never reaches daily_briefing_cache. Fail-soft inside the builder (a null block is omitted).
        if (stripped == null) {
            return null;
        }
        List<BigSeasDay> bigSeas = bigSeasBuilder.build(stripped.days());
        // The version is stamped on the finished response, once per assembly (and so once per memoised served
        // briefing): a content hash of the ratings and dispositions it carries, which the reach-verdicts endpoint
        // echoes so a client can tell both were computed from one briefing (reach-scoped-card-plan R2 step 5).
        // The weather-warning overlay is attached after everything that reads or rewrites a window (projector, honesty
        // filter, sample gate, tide strip), so stood-down, unrated and verdict-blanked windows keep their ids.
        return warningOverlay.overlay(stripped.withBigSeas(bigSeas == null || bigSeas.isEmpty() ? null : bigSeas))
                .withBriefingVersion(BriefingVersion.of(stripped.days(), stripped.renderedEvents(),
                        today));
    }

    /**
     * Marks the neighbour outliers in a response (docs/engineering/neighbour-guard-plan.md §4).
     *
     * <p>A no-op, and never reads the location provider, unless {@code photocast.neighbour-guard.enabled}
     * is set. Fails open: a failed or empty coordinates read serves the response unmarked. Only slots in a
     * region are touched; every other slot, and every field of every slot, is carried by the
     * withers.
     *
     * @param response  the honesty-filtered response with movement (may be {@code null})
     * @param stoodDown the pre-filter low-cloud stand-downs for the carried-forward rule
     * @return the response, with {@code neighbourOutlier} set on each flagged slot
     */
    private DailyBriefingResponse markNeighbourOutliers(DailyBriefingResponse response,
            List<NeighbourOutlierGuard.StoodDown> stoodDown) {
        if (!neighbourGuardProperties.isEnabled() || response == null || response.days().isEmpty()) {
            return response;
        }
        NeighbourOutlierGuard.Result result;
        try {
            Map<Long, LocationPoint> points = locationPointProvider.points();
            if (points.isEmpty()) {
                // The provider answers an empty map when its read failed (it logged that once); no
                // real roster is empty, and a pass over no points would log a summary claiming the
                // guard had judged the briefing.
                return response;
            }
            result = NeighbourOutlierGuard.flag(response.days(), points, neighbourGuardProperties,
                    stoodDown);
        } catch (Exception e) {
            LOG.warn("Neighbour guard failed — this serve carries no outlier marks: {}", e.getMessage());
            return response;
        }
        neighbourGuardLog.record(response.generatedAt(), result);
        if (result.flagged().isEmpty()) {
            return response;
        }
        List<BriefingDay> days = new ArrayList<>(response.days().size());
        for (BriefingDay day : response.days()) {
            List<BriefingEventSummary> events = new ArrayList<>(day.eventSummaries().size());
            for (BriefingEventSummary es : day.eventSummaries()) {
                List<BriefingRegion> regions = es.regions().stream()
                        .map(region -> region.withSlots(region.slots().stream()
                                .map(slot -> isFlagged(result, day, es, slot)
                                        ? slot.withNeighbourOutlier(Boolean.TRUE) : slot)
                                .toList()))
                        .toList();
                events.add(es.withRegions(regions));
            }
            days.add(day.withEventSummaries(events));
        }
        return response.withDays(days);
    }

    private static boolean isFlagged(NeighbourOutlierGuard.Result result, BriefingDay day,
            BriefingEventSummary es, BriefingSlot slot) {
        return slot.locationId() != null && !slot.canopy() && result.flagged().contains(
                new NeighbourOutlierGuard.Key(slot.locationId(), day.date(), es.targetType()));
    }

    /**
     * Removes the per-location tide from every served slot, so {@code window.tideFacts} is the one
     * source of it on the wire (docs/engineering/window-tide-facts-plan.md §3, P5).
     *
     * <p>Sets each slot's {@code tide} to <b>null</b>, never an empty {@code TideInfo}: its primitive
     * booleans would serialise {@code tideAligned:false} on every slot, and the unwrapped keys vanish
     * only for a null. Covers regioned and unregioned slots. Rebuilds through the withers so each
     * day's {@code peak}, every {@code window} (tideFacts included) and {@code renderedEvents} are
     * carried. Runs at the tail of {@link #assembleForPlan} only; {@link #assembleWithoutPlan}
     * is not stripped, and the cached snapshot is never mutated (records are copied, not edited).
     *
     * @param response the fully projected response (may be {@code null})
     * @return a copy whose slots carry no tide, or {@code null} if input was
     */
    private static DailyBriefingResponse stripSlotTide(DailyBriefingResponse response) {
        if (response == null) {
            return null;
        }
        List<BriefingDay> days = new ArrayList<>(response.days().size());
        for (BriefingDay day : response.days()) {
            List<BriefingEventSummary> events = new ArrayList<>(day.eventSummaries().size());
            for (BriefingEventSummary es : day.eventSummaries()) {
                List<BriefingRegion> regions = es.regions().stream()
                        .map(region -> region.withSlots(withoutTide(region.slots())))
                        .toList();
                events.add(es.withRegions(regions).withUnregioned(withoutTide(es.unregioned())));
            }
            days.add(day.withEventSummaries(events));
        }
        return response.withDays(days);
    }

    private static List<BriefingSlot> withoutTide(List<BriefingSlot> slots) {
        return slots == null ? null : slots.stream().map(slot -> slot.withTide(null)).toList();
    }

    /**
     * Attaches each region's movement since the previous briefing build, and names that build.
     *
     * <p>A sibling step beside {@link BriefingService#enrichWithCachedScores} rather than a clause
     * inside it, because the two run on different paths for different reasons. Enrichment runs on
     * the build path as well, and a delta computed there would be persisted into
     * {@code daily_briefing_cache} — where it would be a frozen figure measured against a build
     * that is by then two behind, re-served for hours. Movement is a serve-time quantity only.
     *
     * <p><b>After {@link BriefingHonestyFilter}.</b> The filter blanks a zero-coverage region by
     * rewriting it with a null {@code meanRating}, so running afterwards means a blanked region can
     * never acquire a delta — no null check about it is needed here, and none can be forgotten.
     * Running before would also have handed the filter's positional rewrite a field to drop
     * silently.
     *
     * <p><b>Its cost is two indexed queries per Plan-tab serve, and the try/catch is what makes it
     * safe.</b> {@code previousBuild} throws rather than swallowing — see its own javadoc for why a
     * catch inside a transactional method cannot work — so the isolation is here, outside the bean
     * boundary, exactly as {@link BriefingService#recordRegionSnapshots} does on the write side.
     * Every failure mode (no snapshot rows, no earlier build, a repository error) then resolves to
     * no delta anywhere, which the frontend renders as nothing at all.
     *
     * @param response the honesty-filtered response (may be {@code null})
     * @return a copy carrying per-region deltas and the basis they were measured against
     */
    private DailyBriefingResponse attachMovement(DailyBriefingResponse response) {
        if (response == null || response.days().isEmpty()) {
            return response;
        }
        BriefingRegionSnapshotService.PreviousBuild previous;
        try {
            previous = regionSnapshotService.previousBuild(response.generatedAt());
        } catch (Exception e) {
            LOG.warn("Movement lookup failed — the Plan tab renders no movement this serve: {}",
                    e.getMessage());
            return response;
        }
        if (previous.isEmpty()) {
            // No basis: publish neither deltas nor a stamp. A `previousGeneratedAt` with no delta
            // behind it would name a comparison the payload does not contain.
            return response;
        }
        List<BriefingDay> withMovement = new ArrayList<>(response.days().size());
        for (BriefingDay day : response.days()) {
            List<BriefingEventSummary> events = new ArrayList<>(day.eventSummaries().size());
            for (BriefingEventSummary es : day.eventSummaries()) {
                List<BriefingRegion> regions = es.regions().stream()
                        .map(region -> region.withMeanRatingDelta(
                                BriefingRegionSnapshotService.delta(
                                        region.meanRating(),
                                        previous.meanByKey().get(BriefingRegionSnapshotService.key(
                                                region.regionName(), day.date(),
                                                es.targetType().name())))))
                        .toList();
                events.add(es.withRegions(regions));
            }
            // The WITHER, never `new BriefingDay(date, events)`: that form defaults `peak` away,
            // and it is safe here only because the sole producer of a peak runs strictly after this
            // step. The two-arg constructor's own javadoc names this as the trap it exists to avoid.
            withMovement.add(day.withEventSummaries(events));
        }
        return response.withMovement(withMovement, previous.generatedAt());
    }

    /**
     * Re-derives each region's Claude-rating rollup (slot scores, {@code displayVerdict},
     * {@code scoredLocationCount}, gloss validity) from the <em>current</em> evaluation state at
     * serve time, so the verdict a cell shows never lags behind the rating batch that has since
     * re-scored it.
     *
     * <p>The region {@code displayVerdict} is otherwise frozen when the briefing is built
     * (every ~8h), while the per-location scores the frontend badges are read live through
     * {@link EvaluationViewService}. That gap let a stale "Worth it" label sit above a fresh low
     * rating. Re-running the same enrichment used at build time — sourced from the same
     * {@link EvaluationViewService} the badge reads — makes the label and the rating coherent by
     * construction, with no logic pushed into the render layer.
     *
     * <p>Scoped to the API read path only, for the same reason as {@link BriefingHonestyFilter}:
     * internal callers of {@link BriefingService#getCachedBriefing()} (batch task collector,
     * model-comparison harness) need the untransformed triage slots to decide what to evaluate.
     *
     * <p>The current scores are pulled with a single
     * {@link EvaluationViewService#getScoresForEnrichmentBulk} load over the plan window rather
     * than a lookup per region/date/target, so re-enriching on every request stays to O(locations)
     * queries.
     *
     * @param response the cached briefing (may be {@code null})
     * @return a copy whose regions carry freshly re-derived verdicts, or {@code null} if input was
     */
    private Reenriched reEnrichVerdicts(DailyBriefingResponse response) {
        if (response == null || response.days().isEmpty()) {
            return new Reenriched(response, Map.of());
        }
        LocalDate start = response.days().getFirst().date();
        LocalDate end = response.days().getLast().date();
        Set<TargetType> types = response.days().stream()
                .flatMap(day -> day.eventSummaries().stream())
                .map(BriefingEventSummary::targetType)
                .collect(java.util.stream.Collectors.toCollection(
                        () -> java.util.EnumSet.noneOf(TargetType.class)));
        if (types.isEmpty()) {
            return new Reenriched(response, Map.of());
        }
        Map<String, Map<String, BriefingEvaluationResult>> index =
                evaluationViewService.getScoresForEnrichmentBulk(start, end, types);
        RegionScoreResolver resolver = (regionName, date, targetType) ->
                index.getOrDefault(regionName + "|" + date + "|" + targetType, Map.of());
        // Independent of `resolver` above — answers a different question about the same
        // region/date/event key (a Codex review of #943, P1-A, round 2; see
        // TriagedByBatchResolver's own javadoc for why this cannot be derived from `resolver`'s
        // own return value).
        // The same single disposition read also yields each slot's latest category, which the
        // honesty filter folds into the reason a blanked region has no forecast.
        EvaluationViewService.ServeTriage serveTriage =
                evaluationViewService.loadServeTriage(start, end, types);
        Map<String, Set<String>> triagedIndex = serveTriage.triagedByKey();
        TriagedByBatchResolver triagedResolver = (regionName, date, targetType) ->
                triagedIndex.getOrDefault(regionName + "|" + date + "|" + targetType, Set.of());
        List<BriefingDay> enriched = scoreEnricher.enrich(response.days(), resolver, triagedResolver);
        return new Reenriched(
                response.withDays(stampDispositions(enriched, serveTriage.latestBySlot())),
                serveTriage.latestBySlot());
    }

    /**
     * Stamps each slot with its latest disposition from the serve's one disposition read, so a drive-tier
     * recomputation can run the honesty filter's own {@link CoverageReasons} fold over the in-reach slots without
     * re-reading the stores (unscored-reason-card-plan 3.1; reach-scoped-card-plan D5). A slot the record cannot
     * settle has no entry and keeps a null stamp, which the fold reads as "no record".
     */
    private static List<BriefingDay> stampDispositions(List<BriefingDay> days,
            Map<String, EvaluationViewService.LatestDisposition> latestBySlot) {
        if (latestBySlot.isEmpty()) {
            return days;
        }
        List<BriefingDay> stamped = new ArrayList<>(days.size());
        for (BriefingDay day : days) {
            List<BriefingEventSummary> events = new ArrayList<>(day.eventSummaries().size());
            for (BriefingEventSummary es : day.eventSummaries()) {
                List<BriefingRegion> regions = new ArrayList<>(es.regions().size());
                for (BriefingRegion region : es.regions()) {
                    List<BriefingSlot> slots = region.slots().stream()
                            .map(slot -> slot.withDisposition(latestBySlot.get(
                                    EvaluationViewService.stabilitySkipKey(
                                            slot.locationName(), day.date(), es.targetType()))))
                            .toList();
                    regions.add(region.withSlots(slots));
                }
                events.add(es.withRegions(regions));
            }
            stamped.add(day.withEventSummaries(events));
        }
        return stamped;
    }

    /** A re-enriched response with the latest disposition per slot the filter words blanks by. */
    private record Reenriched(DailyBriefingResponse response,
            Map<String, EvaluationViewService.LatestDisposition> latestBySlot) {
    }
}
