package com.gregochr.goldenhour.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.entity.DailyBriefingCacheEntity;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.AuroraTonightSummary;
import com.gregochr.goldenhour.model.AuroraTomorrowSummary;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingEvaluationResult;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.BriefingRefreshedEvent;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.HotTopic;
import com.gregochr.goldenhour.model.SeasonalWindow;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.repository.DailyBriefingCacheRepository;
import com.gregochr.goldenhour.model.BriefingEventSummary;
import com.gregochr.goldenhour.service.evaluation.BluebellGlossService;
import com.gregochr.goldenhour.service.evaluation.BriefingGlossService;
import com.gregochr.goldenhour.util.ForecastHorizon;
import com.gregochr.goldenhour.util.Rewind;
import io.github.resilience4j.circuitbreaker.CircuitBreakerRegistry;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.locks.ReentrantLock;
import java.util.stream.IntStream;


/**
 * Orchestrates the daily briefing: fetches live Open-Meteo weather and existing DB tide data
 * for all enabled colour locations, rolls results up by region per solar event, and caches
 * the result for the frontend to serve instantly.
 *
 * <p>No Claude calls. No directional cloud sampling. No cloud approach analysis.
 * Cost: ~2 free Open-Meteo API calls per location per refresh.
 */
@Service
public class BriefingService {

    private static final Logger LOG = LoggerFactory.getLogger(BriefingService.class);

    private final LocationService locationService;
    private final BriefingWeatherLoader weatherLoader;
    private final JobRunService jobRunService;
    private final DailyBriefingCacheRepository briefingCacheRepository;
    private final ObjectMapper objectMapper;
    private final BriefingHeadlineGenerator headlineGenerator;
    private final BriefingGlossService glossService;
    private final BluebellGlossService bluebellGlossService;
    private final BriefingAuroraSummaryBuilder auroraSummaryBuilder;
    private final BriefingHierarchyBuilder hierarchyBuilder;
    private final BriefingSlotBuilder slotBuilder;
    private final ApplicationEventPublisher eventPublisher;
    private final HotTopicAggregator hotTopicAggregator;
    private final EvaluationViewService evaluationViewService;
    private final SeasonalWindow bluebellSeason;
    private final NlcClarityService nlcClarityService;
    private final MeteorClarityService meteorClarityService;
    private final SurgeCurveService surgeCurveService;
    private final java.time.Clock clock;
    private final MarineWaveRefreshService marineWaveRefreshService;
    private final BriefingRegionSnapshotService regionSnapshotService;
    private final ServedBriefingAssembler assembler;
    private final BriefingRegionEvaluationRollup rollup;
    private final EclipseSightAssembler eclipseSightAssembler;
    private final ServedBriefingEpoch servedEpoch;

    /**
     * Number of consecutive dates the briefing covers, starting on the day it is built.
     *
     * <p><b>Five, not four, because the briefing is read a day after it is written.</b> Since
     * V103 retired the standalone {@code daily_briefing} cron it is refreshed only at the
     * <em>tail</em> of a pipeline cycle, so the morning (nightly) cycle consumes the briefing the
     * previous afternoon's intraday cycle left behind. That briefing's first date is by then
     * yesterday, and {@code BriefingCandidateCollector} drops it as {@code PAST_DATE} — so a
     * four-date window arrives at the nightly cycle already one date short at the far end.
     *
     * <p>That capped the nightly cycle's effective horizon at T+2 and made the T+3 SETTLED tier
     * in {@code NightlyEligibilityPolicy} <b>unreachable in production</b>. Measured over 14 days
     * and 28 cycles: zero candidates at {@code days_ahead = 3}, and 5,684 at
     * {@code days_ahead = -1} — one full quarter of every nightly candidate set spent on a date
     * that had already happened. The intraday cycle showed no {@code -1} bucket at all, because
     * it reads a briefing built the same morning; that asymmetry is the mechanism, not a symptom.
     *
     * <p>The fifth date is never rendered — the Plan tab ends at {@code today + 3}
     * ({@link PlanRenderLimits#withinHorizon}) — and costs one extra
     * region × event round of briefing gloss. It exists purely so the window still
     * reaches T+3 after ageing overnight.
     */
    private static final int BRIEFING_WINDOW_DAYS = ForecastHorizon.BRIEFING_WINDOW_DAYS;

    private final AtomicReference<DailyBriefingResponse> cache = new AtomicReference<>();
    private final AtomicReference<DailyBriefingResponse> lastKnownGood = new AtomicReference<>();

    /**
     * How long {@link #getCachedBriefingForApi()} reuses its assembled result, in seconds: the value
     * (and clock style) of {@code AskSnapshotBuilder.MEMO_SECONDS}.
     */
    static final int SERVED_MEMO_SECONDS = 30;

    /** Guards {@link #servedMemo} writes and {@link #inFlight}; held only for short, non-I/O sections. */
    private final Object flightLock = new Object();

    /** The memoised served result and what it was built from. */
    private volatile ServedMemo servedMemo;

    /** The build a miss is running right now, so concurrent callers for the same key join it. */
    private InFlight inFlight;

    /** A running served-briefing build and the key it is for. */
    private record InFlight(DailyBriefingResponse source, LocalDate date, long epoch,
            CompletableFuture<DailyBriefingResponse> future) {
        boolean matches(DailyBriefingResponse otherSource, LocalDate otherDate, long otherEpoch) {
            return source == otherSource && date.equals(otherDate) && epoch == otherEpoch;
        }
    }

    /**
     * One memoised served briefing, with the key it is valid for.
     *
     * @param source  the identity of the {@code cache.get()} object it was built from
     * @param date    the UK civil date it was built on
     * @param epoch   the serve epoch read BEFORE it was assembled
     * @param builtAt when it was built, on the injected clock
     * @param result  the assembled result, before role shaping (may be null: nothing built yet)
     */
    private record ServedMemo(DailyBriefingResponse source, LocalDate date, long epoch, Instant builtAt,
            DailyBriefingResponse result) {
        boolean matches(DailyBriefingResponse otherSource, LocalDate otherDate, long otherEpoch) {
            return source == otherSource && date.equals(otherDate) && epoch == otherEpoch;
        }
    }

    /**
     * Held for the whole of a briefing build, so two builds never run at once.
     *
     * <p>Two concurrent builds each fetch the whole roster's weather, each pay for the gloss
     * Claude calls, and race to write {@link #cache}, {@link #lastKnownGood} and
     * {@code daily_briefing_cache} — last writer wins, and the last writer can be the one that
     * started first and read older evaluations. A {@link ReentrantLock} rather than an
     * {@code AtomicBoolean} because {@link #refreshBriefing()} must be able to <em>wait</em> for
     * it, and rather than {@code synchronized} because a held monitor pins a virtual thread on
     * Java 21.
     */
    private final ReentrantLock refreshLock = new ReentrantLock();

    @Autowired(required = false)
    private CircuitBreakerRegistry circuitBreakerRegistry;

    /**
     * Coverage fraction threaded to the honesty filter. The filter's "lightly evaluated" tier was
     * removed (nothing read its flag), so this no longer changes the served briefing; the same
     * configuration key still drives {@code BriefingGlossService}'s hedge.
     */
    @Value("${photocast.briefing.min-coverage-ratio:0.5}")
    private double minCoverageRatio;

    /**
     * Constructs a {@code BriefingService}.
     *
     * @param locationService         service for retrieving enabled locations
     * @param weatherLoader           fetches Open-Meteo weather for a briefing cycle (forecast
     *                                batch + horizon cloud batch), deduplicated by grid cell
     * @param jobRunService           service for job run tracking
     * @param briefingCacheRepository repository for persisting the briefing across restarts
     * @param objectMapper            Jackson mapper for JSON serialization
     * @param headlineGenerator       generator for the briefing headline
     * @param glossService            Claude gloss service for per-region commentary
     * @param bluebellGlossService    Claude gloss service for bluebell region commentary
     * @param auroraSummaryBuilder    builder for aurora tonight/tomorrow summaries
     * @param hierarchyBuilder        builder for the day/event/region hierarchy
     * @param slotBuilder                builder for individual briefing slots
     * @param eventPublisher             Spring event publisher for cache invalidation
     * @param hotTopicAggregator         aggregator for seasonal and special-interest hot topics
     * @param evaluationViewService      merged evaluation view service (lazy to break cycle)
     * @param bluebellSeason             the configured bluebell season window
     * @param nlcClarityService          caches which nights have a clear dark-sky NLC chance
     * @param meteorClarityService       caches overhead dark-sky clarity for shower-peak nights
     * @param surgeCurveService          caches the hourly storm-surge curve computed from the
     *                                   weather this build has already fetched
     * @param clock                      UTC clock supplying "now" and (via London) "today"
     * @param marineWaveRefreshService   fetches + persists coastal sea-state each briefing cycle
     * @param regionSnapshotService      records what each build displayed, and reads the previous
     *                                   build back so the Plan strip can show which way it moved
     * @param assembler                  owns the serve-time composition of a cached snapshot into
     *                                   the served payload; see {@link ServedBriefingAssembler}
     * @param rollup                     turns the weather/triage hierarchy into a scored one;
     *                                   shared with the serve path through the
     *                                   {@link BriefingScoreEnricher} socket
     * @param eclipseSightAssembler      the serve-time simulated-eclipse overlay ({@link
     *                                   EclipseSightAssembler#simulatedSightFor}) —
     *                                   deliberately NOT how a real sight reaches a slot;
     *                                   that happens once, at build time, inside
     *                                   {@code slotBuilder} itself
     * @param servedEpoch                the serve epoch writers bump; keys the served-briefing memo
     */
    public BriefingService(LocationService locationService,
            BriefingWeatherLoader weatherLoader,
            JobRunService jobRunService, DailyBriefingCacheRepository briefingCacheRepository,
            ObjectMapper objectMapper,
            BriefingHeadlineGenerator headlineGenerator,
            BriefingGlossService glossService,
            BluebellGlossService bluebellGlossService,
            BriefingAuroraSummaryBuilder auroraSummaryBuilder,
            BriefingHierarchyBuilder hierarchyBuilder,
            BriefingSlotBuilder slotBuilder,
            ApplicationEventPublisher eventPublisher,
            HotTopicAggregator hotTopicAggregator,
            @Lazy EvaluationViewService evaluationViewService,
            SeasonalWindow bluebellSeason,
            NlcClarityService nlcClarityService,
            MeteorClarityService meteorClarityService,
            SurgeCurveService surgeCurveService,
            java.time.Clock clock,
            MarineWaveRefreshService marineWaveRefreshService,
            BriefingRegionSnapshotService regionSnapshotService,
            ServedBriefingAssembler assembler,
            BriefingRegionEvaluationRollup rollup,
            EclipseSightAssembler eclipseSightAssembler,
            ServedBriefingEpoch servedEpoch) {
        this.locationService = locationService;
        this.weatherLoader = weatherLoader;
        this.jobRunService = jobRunService;
        this.briefingCacheRepository = briefingCacheRepository;
        this.objectMapper = objectMapper;
        this.headlineGenerator = headlineGenerator;
        this.glossService = glossService;
        this.bluebellGlossService = bluebellGlossService;
        this.auroraSummaryBuilder = auroraSummaryBuilder;
        this.hierarchyBuilder = hierarchyBuilder;
        this.slotBuilder = slotBuilder;
        this.eventPublisher = eventPublisher;
        this.hotTopicAggregator = hotTopicAggregator;
        this.evaluationViewService = evaluationViewService;
        this.bluebellSeason = bluebellSeason;
        this.nlcClarityService = nlcClarityService;
        this.meteorClarityService = meteorClarityService;
        this.surgeCurveService = surgeCurveService;
        this.clock = clock;
        this.marineWaveRefreshService = marineWaveRefreshService;
        this.regionSnapshotService = regionSnapshotService;
        this.assembler = assembler;
        this.rollup = rollup;
        this.eclipseSightAssembler = eclipseSightAssembler;
        this.servedEpoch = servedEpoch;
    }

    /**
     * Loads the last persisted briefing from the database into the in-memory cache on startup.
     *
     * <p>This ensures the briefing is available immediately after a restart without waiting
     * for the next scheduled cron run.
     */
    @PostConstruct
    void loadPersistedBriefing() {
        briefingCacheRepository.findById(1).ifPresent(entity -> {
            try {
                // A briefing persisted before the Best bet advisor was retired may still carry its
                // bestBets, bestBetModel, bestBetStatus and bestBetsWithdrawn keys; the record ignores
                // unknown properties, so they are dropped here (PersistedBriefingRemovedKeysTest).
                DailyBriefingResponse persisted = objectMapper.readValue(
                        entity.getPayload(), DailyBriefingResponse.class);
                cache.set(persisted);
                lastKnownGood.set(persisted);
                LOG.info("Loaded persisted briefing from DB (generated {})", entity.getGeneratedAt());
            } catch (Exception e) {
                LOG.warn("Could not deserialize persisted briefing — will regenerate on next scheduled run", e);
            }
        });
    }

    /**
     * Returns the cached daily briefing with live aurora state, live hot topics and — when
     * {@code LUNAR_ECLIPSE} admin simulation is active — a simulated eclipse sight overlaid.
     *
     * <p>When the aurora FSM is idle, {@code buildAuroraTonight()} returns null instantly
     * with zero overhead. When active, the 5-minute cache in the builder keeps API calls
     * minimal.
     *
     * <p>The eclipse overlay runs on <b>every</b> call, independent of whether aurora/hot-topics
     * changed — it must, because enabling or disabling the simulation changes nothing this
     * method's own equality check compares. {@link EclipseSightAssembler#simulatedSightFor} is
     * the only place a simulated sight is ever produced; nothing the build path
     * ({@link BriefingSlotBuilder}) writes into {@code daily_briefing_cache} can ever contain one
     * (see that class's own javadoc for why persisting one there was a real defect, Codex review
     * of #914) — so toggling the admin simulation takes effect on the very next request in either
     * direction, and a restart with it off serves the persisted, real-sights-only cache untouched.
     *
     * <p>Not memoised: the internal, unfiltered path (the batch collector, the SSE drill-down) always
     * overlays afresh. The API-facing {@link #getCachedBriefingForApi()} memoises the assembly built
     * on top of this for {@value #SERVED_MEMO_SECONDS} seconds, so on the served path hot topics are
     * recomputed per assembly, not per request; a simulation toggle bumps {@link ServedBriefingEpoch}
     * and shows on the next request.
     *
     * @return the most recent briefing response with every live overlay applied, or null
     */
    public DailyBriefingResponse getCachedBriefing() {
        DailyBriefingResponse cached = cache.get();
        if (cached == null) {
            return null;
        }
        DailyBriefingResponse overlaid;
        try {
            AuroraTonightSummary liveTonight = auroraSummaryBuilder.buildAuroraTonightCached();
            AuroraTomorrowSummary liveTomorrow = auroraSummaryBuilder.buildAuroraTomorrowCached();

            // Overlay live hot topics so simulation toggles take effect immediately
            // without requiring a full briefing refresh.
            LocalDate today = PlanHorizon.today(clock);
            List<HotTopic> rawTopics =
                    hotTopicAggregator.getHotTopics(today, PlanHorizon.lastPlanDate(today));
            List<HotTopic> liveTopics = rawTopics == null ? List.of() : rawTopics;

            if (Objects.equals(cached.auroraTonight(), liveTonight)
                    && Objects.equals(cached.auroraTomorrow(), liveTomorrow)
                    && Objects.equals(cached.hotTopics(), liveTopics)) {
                overlaid = cached;
            } else {
                // withLiveOverlays() carries every other component.
                overlaid = cached.withLiveOverlays(liveTonight, liveTomorrow, liveTopics);
            }
        } catch (Exception e) {
            LOG.warn("Aurora overlay failed — returning briefing without live aurora: {}",
                    e.getMessage());
            overlaid = cached;
        }
        return overlaySimulatedEclipse(overlaid);
    }

    /**
     * Overlays {@link EclipseSightAssembler#simulatedSightFor} onto today's SUNRISE slots that
     * carry no real sight, when {@code LUNAR_ECLIPSE} admin simulation is active — the serve-time
     * seam {@link EclipseSightAssembler}'s own javadoc names. Never touches anything when
     * simulation is inactive: {@link EclipseSightAssembler#isSimulationActiveForLunarEclipse} is
     * the same near-zero-cost early exit the aurora overlay above relies on for its own idle case.
     *
     * @param response the response to overlay (already carrying live aurora/hot-topics)
     * @return the same response when simulation is inactive, or a copy with the simulated sight
     *     attached to the matching window's slots
     */
    private DailyBriefingResponse overlaySimulatedEclipse(DailyBriefingResponse response) {
        if (!eclipseSightAssembler.isSimulationActiveForLunarEclipse()) {
            return response;
        }
        List<BriefingDay> newDays = response.days().stream()
                .map(this::overlaySimulatedEclipseOnDay)
                .toList();
        return response.withDays(newDays);
    }

    private BriefingDay overlaySimulatedEclipseOnDay(BriefingDay day) {
        List<BriefingEventSummary> newSummaries = day.eventSummaries().stream()
                .map(summary -> overlaySimulatedEclipseOnEventSummary(day.date(), summary))
                .toList();
        return day.withEventSummaries(newSummaries);
    }

    private BriefingEventSummary overlaySimulatedEclipseOnEventSummary(
            LocalDate date, BriefingEventSummary summary) {
        BriefingSlot.EclipseSight simulated =
                eclipseSightAssembler.simulatedSightFor(date, summary.targetType());
        if (simulated == null) {
            return summary;
        }
        List<BriefingRegion> newRegions = summary.regions().stream()
                .map(region -> region.withSlots(overlaySimulatedEclipseOnSlots(region.slots(), simulated)))
                .toList();
        List<BriefingSlot> newUnregioned =
                overlaySimulatedEclipseOnSlots(summary.unregioned(), simulated);
        return summary.withRegions(newRegions).withUnregioned(newUnregioned);
    }

    private static List<BriefingSlot> overlaySimulatedEclipseOnSlots(
            List<BriefingSlot> slots, BriefingSlot.EclipseSight simulated) {
        return slots.stream()
                .map(slot -> slot.eclipse() == null ? slot.withEclipse(simulated) : slot)
                .toList();
    }

    /**
     * API-facing variant of {@link #getCachedBriefing()} that applies the Gate 2
     * honesty filter: any region whose {@code scoredLocationCount == 0} has its
     * user-facing display fields (verdict pill, summary line, gloss prose,
     * per-location slot list) rewritten so the response cannot advertise a
     * positive verdict for a region in which zero locations were ever
     * evaluated.
     *
     * <p>Internal callers (the batch task collector, the SSE drill-down service,
     * the model-comparison test harness) continue to call {@link
     * #getCachedBriefing()} so they see the untransformed triage data they
     * depend on. See {@link BriefingHonestyFilter} for the rationale. That method is NOT memoised.
     *
     * <p><b>Memoised for {@value #SERVED_MEMO_SECONDS} seconds</b> (performance plan P1b). What is
     * served is not a function of the build alone: hot topics and aurora are recomputed per
     * assembly, ratings are re-read, pastness reads the clock. So the memo is keyed by the identity
     * of the cached briefing, the UK civil date and the {@link ServedBriefingEpoch}, which every
     * known writer bumps after commit (simulation toggles, aurora state, rating and retraction
     * writes, travel days, the location and region rosters). The epoch is read BEFORE assembling and
     * stored with the result, so a result built across a write is rebuilt on the next call. Concurrent
     * misses for the same (cache, date, epoch) key share one build (single-flight); a caller for a
     * newer epoch starts its own, and a result is stored only if no newer one is. Under
     * Rewind the memo and the lock are bypassed. Role shaping and the Lite pick shaper happen in the controller,
     * downstream of this memo, per request; this method takes no user.
     *
     * @return the cached briefing with honesty filter applied, or {@code null}
     *         if no briefing has been built yet
     */
    public DailyBriefingResponse getCachedBriefingForApi() {
        if (Rewind.isActive()) {
            // Never reads, writes or waits on the memo or an in-flight build.
            return assembleForApi();
        }
        Instant now = clock.instant();
        LocalDate today = ForecastHorizon.today(clock);
        // Read the epoch BEFORE assembling: a write that lands during assembly leaves the stored
        // epoch behind the live one, so the next call rebuilds.
        long epochBefore = servedEpoch.current();
        DailyBriefingResponse source = cache.get();
        ServedMemo memo = servedMemo;
        if (memo != null && memo.matches(source, today, epochBefore)
                && isMemoFresh(Duration.between(memo.builtAt(), now))) {
            return memo.result();
        }
        FlightClaim claim = claimFlight(source, today, epochBefore);
        if (!claim.owner()) {
            return joinFlight(claim.flight());
        }
        return buildServedAsOwner(claim.flight(), source, today, epochBefore, now);
    }

    /** The in-flight build a caller will use, and whether this caller started it (and so must build). */
    private record FlightClaim(InFlight flight, boolean owner) {
    }

    /**
     * Joins the build already running for this key, or registers a new one for this caller to run.
     * A caller for a newer epoch starts its own build; it is not queued behind an older one.
     */
    private FlightClaim claimFlight(DailyBriefingResponse source, LocalDate today, long epochBefore) {
        synchronized (flightLock) {
            InFlight flight = inFlight;
            if (flight == null || !flight.matches(source, today, epochBefore)) {
                InFlight mine = new InFlight(source, today, epochBefore, new CompletableFuture<>());
                inFlight = mine;
                return new FlightClaim(mine, true);
            }
            return new FlightClaim(flight, false);
        }
    }

    /** Single-flight: waits for the build already running for this very key and returns its result. */
    private static DailyBriefingResponse joinFlight(InFlight flight) {
        try {
            return flight.future().join();
        } catch (CompletionException e) {
            if (e.getCause() instanceof RuntimeException re) {
                throw re;
            }
            throw e;
        }
    }

    /**
     * Runs the build this caller owns: assembles, stores the memo if no newer one is stored,
     * completes the flight (normally or exceptionally) and always clears it.
     */
    private DailyBriefingResponse buildServedAsOwner(InFlight mine, DailyBriefingResponse source,
            LocalDate today, long epochBefore, Instant now) {
        try {
            DailyBriefingResponse result = assembleForApi();
            storeMemoIfNewest(new ServedMemo(source, today, epochBefore, now, result));
            mine.future().complete(result);
            return result;
        } catch (RuntimeException | Error e) {
            mine.future().completeExceptionally(e);
            throw e;
        } finally {
            synchronized (flightLock) {
                if (inFlight == mine) {
                    inFlight = null;
                }
            }
        }
    }

    /** Stored only if no newer result is already stored. */
    private void storeMemoIfNewest(ServedMemo candidate) {
        synchronized (flightLock) {
            ServedMemo stored = servedMemo;
            if (stored == null || stored.epoch() <= candidate.epoch()) {
                servedMemo = candidate;
            }
        }
    }

    /** Whether a memo of this age may be reused: not negative, and under the memo window. */
    private static boolean isMemoFresh(Duration age) {
        return !age.isNegative() && age.compareTo(Duration.ofSeconds(SERVED_MEMO_SECONDS)) < 0;
    }

    private DailyBriefingResponse assembleForApi() {
        // The ordered composition itself — projector outermost, honesty wrapping the fallback,
        // movement attached after the honesty filter, the tide rollup fed the
        // FILTERED days, UTC not London — is ServedBriefingAssembler's job now; see
        // ServedBriefingAssembler.assembleForPlan for the rules and why each one holds.
        return assembler.assembleForPlan(getCachedBriefing(), minCoverageRatio);
    }

    /**
     * Returns the cached briefing days without overlaying live state.
     *
     * <p>Used by hot topic strategies to scan triage data (e.g. tide
     * classifications) without triggering a recursive hot topic re-detection.
     *
     * @return cached briefing days, or null if no briefing has been generated yet
     */
    public List<BriefingDay> getCachedDays() {
        DailyBriefingResponse cached = cache.get();
        return cached != null ? cached.days() : null;
    }

    /**
     * When the cached briefing was built (UTC), read straight off the raw cache with no overlay —
     * for a caller that wants the build time alone and must not pay for, or be affected by, the
     * live hot-topic and aurora overlays {@link #getCachedBriefing()} applies.
     *
     * @return the cached briefing's {@code generatedAt}, or null if no briefing has been generated
     */
    public LocalDateTime getCachedGeneratedAt() {
        DailyBriefingResponse cached = cache.get();
        return cached != null ? cached.generatedAt() : null;
    }

    /**
     * Refreshes the daily briefing, <b>waiting</b> for any refresh already in progress to finish
     * first — so it always runs a build of its own, and never alongside another.
     *
     * <p>This is the pipeline's entry point, and it waits rather than refusing on purpose. The
     * pipeline calls it once its cycle's batches are terminal, so its build is the first to see
     * those results in the gloss; a refresh that started earlier may have
     * read the evaluations from before they landed.
     *
     * <p>⚠️ The wait is as long as the running build, and nothing bounds it more tightly than
     * the pipeline's own build is bounded: the gloss Claude calls run under the
     * Anthropic SDK's per-request timeout and its retries, not the 30-second REST read timeout.
     * So in the worst case a BRIEFING phase takes two builds' time rather than one. It logs when
     * it waits, so a phase queued behind an admin build does not read as a hung one.
     *
     * <p>An admin or scheduler trigger that should not queue behind a running build uses
     * {@link #refreshBriefingIfIdle()} instead.
     */
    public void refreshBriefing() {
        refreshBriefing(null);
    }

    /**
     * {@link #refreshBriefing()} for a build that belongs to a cycle: the briefing's job run is stored with the
     * cycle's id, so the Runs view shows it under that cycle. Waits for a running build exactly as the no-argument
     * form does.
     *
     * @param pipelineRunId the cycle whose BRIEFING phase is running, or null when no cycle asked for it
     */
    public void refreshBriefing(Long pipelineRunId) {
        if (!refreshLock.tryLock()) {
            LOG.info("Briefing refresh already running — waiting for it to finish before building");
            refreshLock.lock();
        }
        try {
            doRefreshBriefing(pipelineRunId);
        } finally {
            refreshLock.unlock();
        }
    }

    /**
     * Refreshes the daily briefing unless a refresh is already in progress, in which case it does
     * nothing and returns {@code false}.
     *
     * <p>For triggers where a second build straight after the first buys nothing: the admin
     * "Run briefing" endpoint. The pipeline must not use this — see {@link #refreshBriefing()}.
     *
     * @return {@code true} if this call ran a build, {@code false} if one was already running
     */
    public boolean refreshBriefingIfIdle() {
        if (!refreshLock.tryLock()) {
            LOG.warn("Briefing refresh already running — skipping concurrent trigger");
            return false;
        }
        try {
            doRefreshBriefing(null);
            return true;
        } finally {
            refreshLock.unlock();
        }
    }

    /**
     * Builds the daily briefing by fetching live weather data for all enabled colour
     * locations across the next {@link #BRIEFING_WINDOW_DAYS} dates, rolling up by region per
     * solar event. Callers hold {@link #refreshLock}.
     *
     * <p>Logs a {@link RunType#BRIEFING} job run for metrics tracking.
     */
    private void doRefreshBriefing(Long pipelineRunId) {
        LOG.info("Daily briefing refresh started");
        long briefingStart = System.currentTimeMillis();
        JobRunEntity jobRun = pipelineRunId == null
                ? jobRunService.startRun(RunType.BRIEFING, false, null)
                : jobRunService.startRun(RunType.BRIEFING, false, null, null, pipelineRunId);

        LocalDate today = PlanHorizon.today(clock);
        List<LocalDate> dates = briefingDates(today);
        List<LocationEntity> colourLocations = colourCandidates(dates);

        if (colourLocations.isEmpty()) {
            LOG.info("No enabled colour locations — skipping briefing");
            jobRunService.completeRun(jobRun, 0, 0);
            return;
        }

        // Fetch weather sequentially — the @RateLimiter on fetchForecast() throttles naturally
        // at 8 calls/second, so sequential fetching scales to any number of locations without
        // exhausting the rate limiter.
        List<BriefingSlotBuilder.LocationWeather> locationWeathers =
                weatherLoader.fetchWeatherSequential(colourLocations, jobRun);

        // Fetch horizon cloud data (one batch call for all unique horizon grid cells)
        BriefingWeatherLoader.HorizonCloudData horizonData =
                weatherLoader.fetchHorizonCloud(colourLocations, dates.getFirst(), jobRun);

        // The tide snapshot is built first so the high-water refresh reads from it, not per location.
        TideExtremeSnapshot tideSnapshot = slotBuilder.snapshotFor(colourLocations, dates);
        refreshMarineWaves(colourLocations, dates, jobRun, tideSnapshot);

        SlotPass pass = buildSlots(locationWeathers, dates, horizonData, tideSnapshot);
        List<BriefingDay> days = enrichedDays(pass, colourLocations, dates, jobRun);

        String headline = headlineGenerator.generateHeadline(days);
        AuroraTonightSummary auroraTonight = auroraSummaryBuilder.buildAuroraTonight();
        AuroraTomorrowSummary auroraTomorrow = auroraSummaryBuilder.buildAuroraTomorrow();

        long totalMs = System.currentTimeMillis() - briefingStart;
        String circuit = circuitState();

        refreshOptionalCaches(locationWeathers, dates);

        List<HotTopic> hotTopics =
                hotTopicAggregator.getHotTopics(today, PlanHorizon.lastPlanDate(today));
        hotTopics = bluebellGlossService.enrichGlosses(hotTopics);
        List<String> seasonalFeatures = seasonalFeatures(today);

        publishBuild(new BriefingBuild(jobRun, dates, days, headline, auroraTonight, auroraTomorrow,
                hotTopics, seasonalFeatures, pass.succeeded(), pass.failed(), circuit, totalMs));
    }

    /** The briefed window: {@link #BRIEFING_WINDOW_DAYS} consecutive dates starting on {@code today}. */
    static List<LocalDate> briefingDates(LocalDate today) {
        return IntStream.range(0, BRIEFING_WINDOW_DAYS)
                .mapToObj(today::plusDays)
                .toList();
    }

    /**
     * Candidacy is tested across the whole briefed window, not just today: a bluebell site
     * whose bloom opens in two days belongs in a briefing that already covers that day, and
     * one whose bloom ends tomorrow should stay until it does.
     */
    List<LocationEntity> colourCandidates(List<LocalDate> dates) {
        return locationService.findAllEnabled().stream()
                .filter(loc -> dates.stream().anyMatch(d -> isColourLocation(loc, d)))
                .toList();
    }

    /**
     * Fetch + persist coastal sea-state (waves) for the enriched king/spring/surge pills.
     * Isolated like the NLC refresh — an optional enrichment source must never abort the
     * briefing cycle (a transient DB or solar error would otherwise leave the job run dangling).
     */
    private void refreshMarineWaves(List<LocationEntity> colourLocations, List<LocalDate> dates,
            JobRunEntity jobRun, TideExtremeSnapshot tideSnapshot) {
        try {
            marineWaveRefreshService.refresh(colourLocations, dates, jobRun.getId(), tideSnapshot);
        } catch (Exception e) {
            LOG.warn("Marine wave refresh failed — sea-state facts may be absent: {}", e.getMessage());
        }
    }

    /**
     * The slots a build produced, and how many locations had (succeeded) or lacked (failed) a forecast.
     *
     * @param slots     every slot built, in location, date, event order
     * @param succeeded locations whose forecast was fetched
     * @param failed    locations with no forecast
     */
    record SlotPass(List<BriefingSlot> slots, int succeeded, int failed) {
    }

    /** Builds slots for each location × date × event type (filtered by solar event preference). */
    SlotPass buildSlots(List<BriefingSlotBuilder.LocationWeather> locationWeathers,
            List<LocalDate> dates, BriefingWeatherLoader.HorizonCloudData horizonData,
            TideExtremeSnapshot tideSnapshot) {
        List<BriefingSlot> allSlots = new ArrayList<>();
        int succeeded = 0;
        int failed = 0;
        long slotLoopStart = System.nanoTime();
        for (BriefingSlotBuilder.LocationWeather lw : locationWeathers) {
            if (lw.forecast() == null) {
                failed++;
                continue;
            }
            succeeded++;
            for (LocalDate date : dates) {
                for (TargetType eventType : List.of(TargetType.SUNRISE, TargetType.SUNSET)) {
                    BriefingSlot slot = buildSlotIfBriefed(lw, date, eventType, horizonData, tideSnapshot);
                    if (slot != null) {
                        allSlots.add(slot);
                    }
                }
            }
        }
        LOG.debug("Briefing slot loop: slotLoopMs={} tideSnapshotRows={}",
                (System.nanoTime() - slotLoopStart) / 1_000_000,
                tideSnapshot.rowCount());
        return new SlotPass(allSlots, succeeded, failed);
    }

    /** One slot for a location, date and event, or null when the location is not briefed for that event. */
    private BriefingSlot buildSlotIfBriefed(BriefingSlotBuilder.LocationWeather lw, LocalDate date,
            TargetType eventType, BriefingWeatherLoader.HorizonCloudData horizonData,
            TideExtremeSnapshot tideSnapshot) {
        if (!lw.location().supportsTargetType(eventType)) {
            return null;
        }
        // A wood is briefed at dawn only. Mist forms overnight and burns off through
        // the morning, so the hours after sunrise are when a canopy location is at its
        // best — and it is then nearly flat from mid-morning until dusk. Scoring a
        // sunset column for it would manufacture a "best evening hour" that the
        // subject does not have. The column is left empty rather than filled with
        // fiction. (findBestIndex already samples at or just after sunrise, so the
        // hour itself needs no adjustment.)
        if (lw.location().isWoodlandOnly() && eventType != TargetType.SUNRISE) {
            return null;
        }
        OpenMeteoForecastResponse horizonForecast =
                horizonData.getForLocation(lw.location().getId(), eventType);
        OpenMeteoForecastResponse antiSunForecast =
                horizonData.getAntiSunForLocation(lw.location().getId(), eventType);
        return slotBuilder.buildSlot(lw, date, eventType, horizonForecast, antiSunForecast, tideSnapshot);
    }

    /**
     * Groups the slots into days → event summaries → regions, enriches them with cached Claude
     * evaluation scores and, if any location succeeded, glosses them.
     */
    List<BriefingDay> enrichedDays(SlotPass pass, List<LocationEntity> colourLocations,
            List<LocalDate> dates, JobRunEntity jobRun) {
        List<BriefingDay> days = hierarchyBuilder.buildDays(pass.slots(), colourLocations, dates);

        // Enrich slots with cached Claude evaluation scores (from prior batch runs). One
        // EvaluationViewService#getScoresForEnrichmentBulk load over the whole build window,
        // rather than a getScoresForEnrichment call per region/date/event — the same shape
        // ServedBriefingAssembler#reEnrichVerdicts already uses on the serve path, so this build
        // path's query count stays O(locations) rather than O(regions × events). Until this fix
        // (Codex review of #940) the per-region lookup and the serve path's bulk load were two
        // different query shapes reading the SAME data — harmless while getScoresForEnrichment
        // issued two queries per call, but the stability-skip retraction rule added a third
        // (loadStabilitySkips) to every one of them, which is what made the multiplication worth
        // closing here rather than leaving as a pre-existing pattern.
        days = rollup.enrich(days, bulkScoreResolver(days), bulkTriagedResolver(days));

        // Gloss every region that has slots (STANDDOWN included); unchanged inputs reuse the last build's gloss
        if (pass.succeeded() > 0) {
            days = glossService.generateGlosses(days, jobRun.getId());
        }
        return days;
    }

    /**
     * Refreshes the NLC clarity, meteor clarity and storm-surge caches. Each is isolated: a failure
     * costs that one fact, never the briefing.
     */
    private void refreshOptionalCaches(List<BriefingSlotBuilder.LocationWeather> locationWeathers,
            List<LocalDate> dates) {
        // Refresh the NLC clarity cache — samples the northern-horizon transect at dark-sky
        // locations for each in-season night, so the NLC hot topic gates on real clear-northern-sky
        // nights. Runs its own cloud-only fetch (one deduped batch), independent of colour weather.
        try {
            nlcClarityService.refresh(dates);
        } catch (Exception e) {
            LOG.warn("NLC clarity refresh failed — NLC topic may be suppressed: {}", e.getMessage());
        }

        // Refresh the meteor overhead-clarity cache — samples total cloud above each dark-sky site,
        // but only on shower-peak nights, so the meteor topic can show "clear at X of Y dark-sky
        // locations". Failure only drops that fact, never the topic.
        try {
            meteorClarityService.refresh(dates);
        } catch (Exception e) {
            LOG.warn("Meteor clarity refresh failed — clear-sky fact may be omitted: {}",
                    e.getMessage());
        }

        // Refresh the hourly storm-surge curve from weather ALREADY fetched above — no HTTP, no DB,
        // just the pure surge calculation run once per local hour. Isolated like the others: a
        // failure here costs the chart, never the briefing.
        //
        // Over `dates` rather than the narrower hot-topic window on purpose: serve time uses the
        // REQUEST day, so a briefing built today and served tomorrow asks for a date one further
        // out than this build's own horizon.
        try {
            surgeCurveService.refresh(locationWeathers, dates);
        } catch (Exception e) {
            LOG.warn("Surge curve refresh failed — surge chart may be absent: {}", e.getMessage());
        }
    }

    /** The seasonal feature flags active on {@code today}: BLUEBELL while its window is open, else none. */
    List<String> seasonalFeatures(LocalDate today) {
        return bluebellSeason.isActive(today) ? List.of("BLUEBELL") : List.of();
    }

    /**
     * Everything a finished build carries into publication.
     *
     * @param jobRun           the BRIEFING job run to complete
     * @param dates            the briefed window
     * @param days             the enriched, glossed days
     * @param headline         the generated headline
     * @param auroraTonight    aurora tonight summary
     * @param auroraTomorrow   aurora tomorrow summary
     * @param hotTopics        the hot topics, gloss-enriched
     * @param seasonalFeatures the active seasonal flags
     * @param succeeded        locations whose forecast was fetched
     * @param failed           locations with no forecast
     * @param circuit          the Open-Meteo circuit state at build time
     * @param totalMs          elapsed milliseconds when the optional caches were about to refresh
     */
    record BriefingBuild(JobRunEntity jobRun, List<LocalDate> dates, List<BriefingDay> days,
            String headline, AuroraTonightSummary auroraTonight, AuroraTomorrowSummary auroraTomorrow,
            List<HotTopic> hotTopics, List<String> seasonalFeatures, int succeeded, int failed,
            String circuit, long totalMs) {

        /** Locations attempted. */
        int total() {
            return succeeded + failed;
        }
    }

    /** Whether at least half of the attempted locations succeeded; an empty build counts as healthy. */
    static boolean isAboveThreshold(int succeeded, int failed) {
        int total = succeeded + failed;
        return total == 0 || (succeeded * 100 / total) >= 50;
    }

    /** Caches, persists and completes a build: healthy, stale (last known good) or partial. */
    void publishBuild(BriefingBuild build) {
        if (isAboveThreshold(build.succeeded(), build.failed())) {
            publishHealthy(build);
            return;
        }
        DailyBriefingResponse lkg = lastKnownGood.get();
        if (lkg != null) {
            publishStale(build, lkg);
        } else {
            publishPartial(build);
        }
        jobRunService.completeRun(build.jobRun(), build.succeeded(), build.failed(), build.dates());
    }

    private void publishHealthy(BriefingBuild build) {
        DailyBriefingResponse response = new DailyBriefingResponse(
                LocalDateTime.now(clock), build.headline(), build.days(),
                build.auroraTonight(), build.auroraTomorrow(), false, build.hotTopics(),
                build.seasonalFeatures());
        cache.set(response);
        lastKnownGood.set(response);
        persistBriefing(response);
        recordRegionSnapshots(response);
        eventPublisher.publishEvent(new BriefingRefreshedEvent(this));
        jobRunService.completeRun(build.jobRun(), build.succeeded(), build.failed(), build.dates());
        LOG.info("Briefing complete: {}/{} succeeded, {} failed, stale=false, circuit={}, duration={}ms",
                build.succeeded(), build.total(), build.failed(), build.circuit(), build.totalMs());
    }

    private void publishStale(BriefingBuild build, DailyBriefingResponse lkg) {
        DailyBriefingResponse staleResponse = new DailyBriefingResponse(
                lkg.generatedAt(), lkg.headline(), lkg.days(),
                build.auroraTonight(), build.auroraTomorrow(), true, build.hotTopics(),
                build.seasonalFeatures());
        cache.set(staleResponse);
        LOG.warn("Briefing complete: {}/{} succeeded, {} failed — below 50% threshold, "
                + "serving stale=true (LKG from {}), circuit={}, duration={}ms",
                build.succeeded(), build.total(), build.failed(), lkg.generatedAt(), build.circuit(),
                build.totalMs());
    }

    private void publishPartial(BriefingBuild build) {
        DailyBriefingResponse response = new DailyBriefingResponse(
                LocalDateTime.now(clock), build.headline(), build.days(),
                build.auroraTonight(), build.auroraTomorrow(), false, build.hotTopics(),
                build.seasonalFeatures());
        cache.set(response);
        // Snapshotted like the healthy branch, and deliberately: this partial response IS
        // what gets served, so it is what the next run's movement must be measured
        // against. The stale branch above is NOT snapshotted — it re-serves the previous
        // build's own days under that build's own stamp, so writing rows for it would
        // record one build twice and make the next delta read zero.
        recordRegionSnapshots(response);
        LOG.warn("Briefing complete: {}/{} succeeded, {} failed — below threshold, "
                + "no LKG; using partial, circuit={}, duration={}ms",
                build.succeeded(), build.total(), build.failed(), build.circuit(), build.totalMs());
    }

    /**
     * A {@link RegionScoreResolver} backed by one {@link EvaluationViewService
     * #getScoresForEnrichmentBulk} load over the given days' whole date range and target-type
     * set, rather than a query per region/date/event.
     *
     * <p>Mirrors {@link ServedBriefingAssembler#reEnrichVerdicts}'s own resolver exactly — same
     * bulk accessor, same {@code "regionName|date|targetType"} key shape, same empty-map default
     * for an uncovered slot — so the build path and the serve path read scores through the
     * identical query shape and can never diverge on how many round trips either costs. Returns a
     * resolver that answers empty for everything when {@code days} is empty or carries no events,
     * rather than skipping the bulk load's own null-checks inline at the one call site.
     *
     * @param days the assembled briefing days for this build
     * @return a resolver reading from one pre-loaded bulk index
     */
    private RegionScoreResolver bulkScoreResolver(List<BriefingDay> days) {
        if (days.isEmpty()) {
            return (regionName, date, targetType) -> Map.of();
        }
        LocalDate start = days.getFirst().date();
        LocalDate end = days.getLast().date();
        Set<TargetType> types = days.stream()
                .flatMap(day -> day.eventSummaries().stream())
                .map(BriefingEventSummary::targetType)
                .collect(java.util.stream.Collectors.toCollection(
                        () -> EnumSet.noneOf(TargetType.class)));
        if (types.isEmpty()) {
            return (regionName, date, targetType) -> Map.of();
        }
        Map<String, Map<String, BriefingEvaluationResult>> index =
                evaluationViewService.getScoresForEnrichmentBulk(start, end, types);
        return (regionName, date, targetType) ->
                index.getOrDefault(regionName + "|" + date + "|" + targetType, Map.of());
    }

    /**
     * A {@link TriagedByBatchResolver} backed by one {@link EvaluationViewService
     * #getTriagedByBatchLocationNamesBulk} load over the given days' whole date range and
     * target-type set — the sibling of {@link #bulkScoreResolver}, read INDEPENDENTLY rather than
     * derived from it, because the two answer different questions about the same region/date/event
     * (a Codex review of #943, P1-A, round 2 — see {@link TriagedByBatchResolver}'s own javadoc).
     *
     * <p>Mirrors {@link ServedBriefingAssembler#reEnrichVerdicts}'s own triaged resolver exactly —
     * same bulk accessor, same key shape, same empty-set default for an uncovered slot.
     *
     * @param days the assembled briefing days for this build
     * @return a resolver reading from one pre-loaded bulk index
     */
    private TriagedByBatchResolver bulkTriagedResolver(List<BriefingDay> days) {
        if (days.isEmpty()) {
            return (regionName, date, targetType) -> Set.of();
        }
        LocalDate start = days.getFirst().date();
        LocalDate end = days.getLast().date();
        Set<TargetType> types = days.stream()
                .flatMap(day -> day.eventSummaries().stream())
                .map(BriefingEventSummary::targetType)
                .collect(java.util.stream.Collectors.toCollection(
                        () -> EnumSet.noneOf(TargetType.class)));
        if (types.isEmpty()) {
            return (regionName, date, targetType) -> Set.of();
        }
        Map<String, Set<String>> index =
                evaluationViewService.getTriagedByBatchLocationNamesBulk(start, end, types);
        return (regionName, date, targetType) ->
                index.getOrDefault(regionName + "|" + date + "|" + targetType, Set.of());
    }

    private String circuitState() {
        if (circuitBreakerRegistry == null) {
            return "UNKNOWN";
        }
        try {
            return circuitBreakerRegistry.circuitBreaker("open-meteo-briefing").getState().name();
        } catch (Exception e) {
            return "UNKNOWN";
        }
    }

    /**
     * Records what this build displayed per region, so the next serve can say which way it moved.
     *
     * <p>Isolated like the NLC, meteor and surge refreshes above, and for the same reason: an
     * optional enrichment sink must never abort a briefing cycle or leave its job run dangling. A
     * failure here costs the movement chip until the next build, nothing else — and the frontend
     * renders a null delta as silence, so there is no degraded state to explain.
     *
     * <p><b>After enrichment, and from the response's own days.</b> The rows must hold the
     * {@code meanRating} the payload publishes, not a number recomputed here: the chip is printed
     * beside that star, and a movement figure that cannot be reconciled with the number it
     * qualifies is worse than none.
     *
     * @param response the response just cached
     */
    private void recordRegionSnapshots(DailyBriefingResponse response) {
        try {
            regionSnapshotService.record(response.generatedAt(), response.days());
        } catch (Exception e) {
            LOG.warn("Region snapshot write failed — the Plan strip shows no movement until the "
                    + "next build: {}", e.getMessage());
        }
    }

    /**
     * Serializes the briefing response and upserts the single-row DB cache (id = 1).
     * Failures are logged as warnings and do not affect the in-memory cache or job run metrics.
     *
     * @param response the briefing response to persist
     */
    private void persistBriefing(DailyBriefingResponse response) {
        try {
            DailyBriefingCacheEntity entity = new DailyBriefingCacheEntity();
            entity.setId(1);
            entity.setGeneratedAt(response.generatedAt());
            entity.setPayload(objectMapper.writeValueAsString(response));
            briefingCacheRepository.save(entity);
            LOG.debug("Persisted briefing to DB (generated {})", response.generatedAt());
        } catch (Exception e) {
            LOG.warn("Could not persist briefing to DB — in-memory cache still updated", e);
        }
    }

    /**
     * Determines whether a location is a candidate for the colour (sunrise/sunset) briefing on the
     * given date.
     *
     * <p>A location qualifies on either of two grounds:
     * <ul>
     *   <li>it carries a <b>year-round colour type</b> — LANDSCAPE, SEASCAPE or WATERFALL; or</li>
     *   <li>it is a <b>BLUEBELL site and the bloom is on</b>, which is a seasonal candidacy that
     *       expires with the window.</li>
     * </ul>
     *
     * <p>The seasonal clause is the point. BLUEBELL is not a colour type in its own right: an
     * enclosed wood has no horizon, so outside the bloom there is nothing for a sunrise forecast
     * to be about. Before this, the check admitted anything that was not WILDLIFE, so every
     * bluebell wood was a year-round candidate and sites like Houghall Woods were briefed in July.
     * The former {@code bluebell_evaluate_year_round} flag existed to subtract exactly that
     * over-inclusion; it is gone (V132), because "is this wood worth an out-of-season trip" is
     * already answered by whether the site also carries LANDSCAPE.
     *
     * <p>A location with no types at all still qualifies — an untyped location is treated as a
     * plain colour location rather than silently dropped from the briefing.
     *
     * <p>Exclusion here also means no {@code slot_atmosphere} reading is recorded for the place,
     * because the scheduled collector is briefing-driven; that is deliberate (owner decision
     * 2026-10-02), not an omission.
     *
     * @param location the location to check
     * @param date     the date being briefed, tested against the bluebell {@link SeasonalWindow}
     * @return true if the location is a colour candidate on that date
     */
    boolean isColourLocation(LocationEntity location, LocalDate date) {
        if (location.getLocationType().isEmpty()) {
            return true;
        }
        // WOODLAND counts as year-round (V134): a wood has a subject in October, it just is not
        // the sky. BLUEBELL alone does not — that is a seasonal display, not a place to stand.
        boolean hasYearRoundColourType = location.getLocationType().stream()
                .anyMatch(t -> t != LocationType.WILDLIFE && t != LocationType.BLUEBELL);
        if (hasYearRoundColourType) {
            return true;
        }
        return location.getLocationType().contains(LocationType.BLUEBELL)
                && bluebellSeason.isActive(date);
    }
}
