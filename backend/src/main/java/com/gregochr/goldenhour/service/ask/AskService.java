package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.entity.AppUserEntity;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.model.FavouriteLocations;
import com.gregochr.goldenhour.repository.AppUserRepository;
import com.gregochr.goldenhour.repository.RegionRepository;
import com.gregochr.goldenhour.service.DriveTimeResolver;
import com.gregochr.goldenhour.service.UserFavouritesService;
import com.gregochr.goldenhour.util.ForecastHorizon;
import com.gregochr.goldenhour.util.LogSanitizer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.TreeSet;

/**
 * {@code POST /api/ask}: a reader's typed question (plan §2.5), run through the guards <b>in the
 * plan's order, cheapest first</b>, so nothing expensive happens before a cheaper guard has had its
 * say:
 * <ol>
 *   <li><b>Role gate</b> (first statement of {@link #admit} and {@link #ask}): Ask is Pro and Admin only.
 *       403 {@code NOT_ENTITLED}, before anything is counted.</li>
 *   <li><b>Rate limit</b> ({@link AskRateLimiter}, 5 a minute per user, applied by {@link #admit}):
 *       before the request body is converted, so a body that cannot be read is counted too, and
 *       before the snapshot is built. 429 {@code RATE_LIMITED}.</li>
 *   <li><b>Sanitise and validate</b> ({@link AskQuestionSanitiser#sanitiseTyped}, the view, the
 *       regions). 400 {@code INVALID}.</li>
 *   <li>Pre-filter ({@link AskPreFilter}): a can't-answer phrase. Free; runs before the Ready match,
 *       so "is the car park busy this weekend" is a can't-answer, never a Ready answer.</li>
 *   <li><b>Snapshot</b> ({@link AskSnapshotBuilder#current()}, memoised): <em>first built here</em>.
 *       None built yet is 503 {@code TYPED_UNAVAILABLE}, which the client shows as "Ready questions
 *       only today" — honest, since with no briefing nothing can be answered (a 409, as the admin
 *       dry-run answers, has no row in the plan's error table). A {@code windowId} outside the window
 *       set is ignored.</li>
 *   <li>Ready intent match ({@link AskIntentMatcher}). Free.</li>
 *   <li>Typed cache ({@link AskAnswerCache}). Free.</li>
 *   <li><b>Spend cap and accounting latch</b> ({@link AskSpendGuard}). 503 {@code TYPED_UNAVAILABLE},
 *       before anything is reserved.</li>
 *   <li><b>Daily ceilings</b> ({@link AskUsageStore#reserve}): one atomic reservation of the allowance
 *       and the never-refunded engine-call ceiling. 429 {@code ALLOWANCE_EXHAUSTED} or
 *       {@code DAILY_LIMIT}.</li>
 *   <li><b>Engine.</b> An answer is charged; an honest "not in the forecast" and a failure are
 *       refunded ({@code used} only, on the date reserved, never below zero) and
 *       {@code engine_calls} never is. A failure is 502 {@code ENGINE_FAILED}, or 503
 *       {@code TYPED_UNAVAILABLE} when the engine stopped because accounting is unavailable.</li>
 *   <li><b>Respond</b> ({@link AskResponse}), offer the cache the answer and log it.</li>
 * </ol>
 *
 * <p><b>A follow-up</b> (a request carrying a {@code thread}, plan {@code ask-thread-plan.md}) runs the same
 * guards with three differences. The thread is validated with step 2 ({@link AskThreadValidation}). Once
 * the snapshot is built it is reconciled with the live forecast: a typed exchange answered against another
 * briefing run drops the whole thread and the answer is fresh, marked {@code threadReset}. And a
 * follow-up that still has a thread <b>skips steps 5 and 6</b>: a question that leans on earlier answers
 * is never a catalogue question, and its cache key would have to include the whole thread, so it is
 * neither matched to a Ready answer nor read from or written to the typed cache. It is a typed question
 * for allowance, spend and engine-call purposes.
 *
 * <p>Steps 5 and 6 sit <em>before</em> the spend cap and the reservation on purpose: a Ready match
 * or a cache hit costs nothing, so it is served even when typed questions are switched off for the
 * day. Every refusal is an {@link AskRefusal}, which the web layer renders as
 * {@code {"error","code"}}.
 *
 * <p><b>The cap and the reservation are separate steps</b>, so the cap can be crossed between them.
 * The cap is therefore asked again after the reservation and just before the engine runs (a refusal
 * there refunds the allowance), and what is left is documented on {@link AskSpendGuard}: a soft
 * ceiling, overshoot bounded by the rate limit, the allowance, the bulkhead and the engine's own
 * per-call accounting latch.
 *
 * <p><b>A crash between reserving and refunding loses the question</b>: the safe direction.
 */
@Service
public class AskService {

    private static final Logger LOG = LoggerFactory.getLogger(AskService.class);

    /** The question after step 2: sanitised, scoped and carrying its validated thread. */
    private record Validated(AskQuestion question, AskThread thread) {
    }

    /**
     * What a request's thread did to its answer: how many earlier exchanges the engine saw (after any
     * reset) and why the thread was dropped, when it was: the briefing moved, or only a night forecast did.
     */
    private record Carry(int threadSize, String resetReason) {

        boolean reset() {
            return resetReason != null;
        }

        AskResponse apply(AskResponse response) {
            return reset() ? response.withThreadReset(resetReason) : response;
        }
    }

    /** Who asked what, and when: the facts the response and the log lines share. */
    private record Asked(long userId, AppUserEntity user, AskQuestion question, long startedAt) {
    }

    /**
     * One typed question once the snapshot exists: the asked facts, the snapshot, the asker's context, the
     * thread as the engine will see it (after any reset), the carry, today and the asker's daily limit.
     */
    private record Turn(Asked asked, AskSnapshot snapshot, AskUserContext context, AskThread thread,
            Carry carry, LocalDate day, int limit) {

        long userId() {
            return asked.userId();
        }

        AskQuestion question() {
            return asked.question();
        }

        long startedAt() {
            return asked.startedAt();
        }
    }

    /** How many other Ready questions a can't-answer suggests. */
    static final int TRY_COUNT = 2;

    private final AskProperties properties;
    private final AskRateLimiter rateLimiter;
    private final AppUserRepository userRepository;
    private final RegionRepository regionRepository;
    private final AskSnapshotBuilder snapshotBuilder;
    private final AskEngine engine;
    private final AskUsageStore usageStore;
    private final AskSpendGuard spendGuard;
    private final AskReadyServing readyServing;
    private final DriveTimeResolver driveTimeResolver;
    private final AskPreFilter preFilter;
    private final AskIntentMatcher intentMatcher;
    private final AskAnswerCache cache;
    private final AskLog askLog;
    private final AskDenialCounter denials;
    private final UserFavouritesService favouritesService;
    private final Clock clock;
    private final int defaultLocalRadiusMiles;

    /**
     * Creates the service.
     *
     * @param properties        the Ask settings (limits, ceiling)
     * @param rateLimiter       the per-user sliding-window limit
     * @param userRepository    resolves the asker from the authentication
     * @param regionRepository  validates and resolves the question's regions
     * @param snapshotBuilder   builds the snapshot the engine reads
     * @param engine            the one active engine: the stub or Claude
     * @param usageStore        the per-day counters
     * @param spendGuard        the spend cap and the accounting latch
     * @param readyServing      chooses the {@code try} suggestions
     * @param driveTimeResolver whether the asker has stored drive times
     * @param preFilter         the can't-answer pre-filter (step 3)
     * @param intentMatcher     the Ready intent match (step 5)
     * @param cache             the typed-answer cache (step 6)
     * @param askLog            the question log (step 10)
     * @param denials           counts denied requests, for the hourly INFO line
     * @param favouritesService reads the asker's favourites (Pro and Admin only), for the favourite tie-break
     * @param clock             the application clock (the UK civil day); a POST sees the real clock
     * @param defaultLocalRadiusMiles the radius {@code nearHome} uses for an asker who never chose one
     *                          ({@code photocast.close-to-home.radius-miles}, default 22; the
     *                          property keeps its old name because a hand-edited production
     *                          config may set it)
     */
    public AskService(AskProperties properties, AskRateLimiter rateLimiter,
            AppUserRepository userRepository, RegionRepository regionRepository,
            AskSnapshotBuilder snapshotBuilder, AskEngine engine, AskUsageStore usageStore,
            AskSpendGuard spendGuard, AskReadyServing readyServing,
            DriveTimeResolver driveTimeResolver, AskPreFilter preFilter,
            AskIntentMatcher intentMatcher, AskAnswerCache cache, AskLog askLog,
            AskDenialCounter denials, UserFavouritesService favouritesService, Clock clock,
            @Value("${photocast.close-to-home.radius-miles:22}") int defaultLocalRadiusMiles) {
        this.properties = properties;
        this.rateLimiter = rateLimiter;
        this.userRepository = userRepository;
        this.regionRepository = regionRepository;
        this.snapshotBuilder = snapshotBuilder;
        this.engine = engine;
        this.usageStore = usageStore;
        this.spendGuard = spendGuard;
        this.readyServing = readyServing;
        this.driveTimeResolver = driveTimeResolver;
        this.preFilter = preFilter;
        this.intentMatcher = intentMatcher;
        this.cache = cache;
        this.askLog = askLog;
        this.denials = denials;
        this.favouritesService = favouritesService;
        this.clock = clock;
        this.defaultLocalRadiusMiles = defaultLocalRadiusMiles;
    }

    /**
     * The asker's saved home and local radius, read from the user row already in hand (no query). Null
     * when no home postcode is saved. The radius is the asker's own when saved, else the configured
     * default; the UI clamps a saved one to 10-50 miles.
     */
    private AskUserContext.Home homeOf(AppUserEntity user) {
        if (user.getHomeLatitude() == null || user.getHomeLongitude() == null) {
            return null;
        }
        int radius = user.getLocalRadiusMiles() != null ? user.getLocalRadiusMiles() : defaultLocalRadiusMiles;
        return new AskUserContext.Home(user.getHomeLatitude(), user.getHomeLongitude(), radius);
    }

    /**
     * Step 1, the rate limit, and the only place a request is counted against it: resolves the asker
     * (one indexed read) and takes one slot of their sliding window.
     *
     * <p>Called by {@code AskAdmissionInterceptor} <b>before the request body is converted</b>, so a
     * body that cannot be read, is mistyped or is oversized is counted too and cannot be used to get
     * past the limit. The interceptor hands the admitted user to the controller on a request
     * attribute, and the controller calls this itself only when that attribute is absent (the
     * interceptor did not run), so a request is counted exactly once either way.
     * {@link #ask(AppUserEntity, AskRequest)} deliberately does <em>not</em> count: it takes the
     * admitted user, so there is no way to count twice.
     *
     * @param auth the asker
     * @return the asker, now counted against the limit
     * @throws AskRefusal {@code UNAUTHENTICATED} when the token names a user that no longer exists
     *                    (nothing is counted); {@code NOT_ENTITLED} when the role may not use Ask
     *                    (nothing is counted); {@code RATE_LIMITED} when the window is full
     */
    public AppUserEntity admit(Authentication auth) {
        AppUserEntity user = resolveUser(auth);
        requireEntitled(user);
        if (!rateLimiter.tryAcquire(user.getId())) {
            LOG.debug("[ASK] User {} is over the rate limit", user.getId());
            throw denied(user.getId(), new AskRefusal(AskErrorCode.RATE_LIMITED));
        }
        return user;
    }

    /**
     * Answers a typed question for an asker already admitted by {@link #admit}.
     *
     * @param user    the admitted asker
     * @param request the request body
     * @return the answer
     * @throws AskRefusal for every way a question is turned away or fails (see the class
     *                    documentation); never for a missing flag, which the controller answers first
     */
    public AskResponse ask(AppUserEntity user, AskRequest request) {
        // 0. Role gate. Ready matches, cache hits and pre-filter can't-answers all skip the allowance, so a
        // limit of 0 alone would not refuse a LITE asker.
        requireEntitled(user);
        long startedAt = System.nanoTime();
        long userId = user.getId();

        // 1. The rate limit was applied by admit(), before the body was converted.
        // 2. Sanitise and validate.
        Validated validated = validateOrDeny(userId, request);
        AskQuestion question = validated.question();

        // 3. Can't-answer pre-filter.
        Optional<AskAnswer> refused = preFilter.refuse(question);
        if (refused.isPresent()) {
            // Before the snapshot exists the thread cannot yet be reconciled: the size is what was sent.
            return cant(new Asked(userId, user, question, startedAt), refused.get(), AskLog.Outcome.PREFILTER_CANT,
                    snapshotBuilder.current().orElse(null), new Carry(validated.thread().size(), null));
        }

        // 4. Snapshot — the first place it is built.
        AskSnapshot snapshot = snapshotBuilder.current()
                .orElseThrow(() -> denied(userId, new AskRefusal(AskErrorCode.TYPED_UNAVAILABLE)));
        Turn turn = openTurn(user, userId, startedAt, validated, snapshot);

        // 5. Ready intent match: free. Skipped for a follow-up, which is never a catalogue question.
        Optional<AskResponse> ready = readyMatch(turn);
        if (ready.isPresent()) {
            return ready.get();
        }

        // 6. Typed cache: free. Neither read nor written for a follow-up (its key would need the thread).
        Optional<AskResponse> hit = cacheHit(turn);
        if (hit.isPresent()) {
            return hit.get();
        }

        // 7. Spend cap and the accounting latch, then 8. the daily ceilings: nothing is reserved before the cap.
        reserveAllowance(turn);

        // 9. Engine, then 10. respond.
        return runAndRespond(turn);
    }

    /**
     * Step 2 with its refusal counted: a refusal from {@link #validate} is a denied request.
     */
    private Validated validateOrDeny(long userId, AskRequest request) {
        try {
            return validate(request);
        } catch (AskRefusal refusal) {
            throw denied(userId, refusal);
        }
    }

    /**
     * Step 4 onward, once the snapshot exists: the question with its window settled, the thread reconciled with
     * the live forecast, the asker's context, today and the asker's allowance.
     */
    private Turn openTurn(AppUserEntity user, long userId, long startedAt, Validated validated,
            AskSnapshot snapshot) {
        AskQuestion question = withWindow(validated.question(), snapshot, user.getRole());
        // The reset rules (plan §2.2): a typed exchange answered against another run ends the thread, and
        // so does any exchange, typed or Ready, whose night version is no longer the live one.
        String resetReason = resetReasonOf(validated.thread(), snapshot, user.getRole());
        AskThread thread = resetReason != null ? AskThread.EMPTY : validated.thread();
        Carry carry = new Carry(thread.size(), resetReason);
        AskUserContext context = contextOf(user, userId);
        LocalDate day = ForecastHorizon.today(clock);
        int limit = properties.limitFor(user.getRole());
        return new Turn(new Asked(userId, user, question, startedAt), snapshot, context, thread, carry, day, limit);
    }

    /**
     * Why a request's thread is dropped against the live snapshot: the briefing moved (checked first), or only a
     * night forecast did; null when the thread stands. Package-private for AskServiceStepsTest.
     */
    static String resetReasonOf(AskThread thread, AskSnapshot snapshot, UserRole role) {
        if (thread.staleAgainst(snapshot.generatedAt())) {
            return AskResponse.THREAD_RESET_REASON;
        }
        return thread.nightStaleAgainst(snapshot, AskUserContext.mayViewAurora(role))
                ? AskResponse.NIGHT_THREAD_RESET_REASON : null;
    }

    private AskUserContext contextOf(AppUserEntity user, long userId) {
        // Favourites are a Pro and Admin feature: a reader of another role never has any read for them.
        FavouriteLocations favourites = AskUserContext.mayUseAsk(user.getRole())
                ? favouritesService.forAsk(userId) : FavouriteLocations.NONE;
        return new AskUserContext(userId, user.getRole(),
                driveTimeResolver.hasDriveTimes(userId), homeOf(user), favourites);
    }

    /** Step 5: the Ready answer to serve, when the question matches one (logged), else empty. */
    private Optional<AskResponse> readyMatch(Turn turn) {
        Optional<AskReadyResponse.Question> ready = turn.thread().isEmpty()
                ? intentMatcher.match(turn.question(), turn.snapshot()) : Optional.empty();
        if (ready.isEmpty()) {
            return Optional.empty();
        }
        QuestionWindows.TonightReading tonight = tonightReadingOf(turn);
        if (isSolarAnswerToNightSky(ready.get(), tonight)) {
            return Optional.empty();
        }
        AskReadyResponse.Answer answer = ready.get().answer();
        // The line is added to this response only: the shared Ready row and GET /api/ask/ready are as stored.
        String summary = AskNightSkyLine.apply(answer.summary(), answer.answerable(),
                answer.picks().stream().map(AskReadyResponse.Pick::windowId).toList(), !answer.events().isEmpty(),
                tonight, turn.question());
        AskResponse response = new AskResponse(true, AskResponse.KIND_READY, summary,
                answer.picks(), answer.events(), null, answer.tryThese(), left(turn), turn.limit(), false,
                ready.get().generatedAt(), ready.get().runLabel(), null, null, null,
                answer.windows());
        log(turn.userId(), turn.question(), AskLog.Outcome.READY_MATCH, null, turn.startedAt(), turn.carry());
        return Optional.of(turn.carry().apply(response));
    }

    /**
     * How the question's "tonight" reads ({@link QuestionWindows#tonightReading}) for the Ready match, which runs
     * only with no thread.
     */
    private QuestionWindows.TonightReading tonightReadingOf(Turn turn) {
        AskSnapshot.Night contextNight = QuestionWindows.contextNight(turn.question(), turn.snapshot(),
                turn.context());
        return QuestionWindows.tonightReading(turn.question(), turn.snapshot(), turn.question().scope(),
                contextNight, AskThread.EMPTY, clock);
    }

    /**
     * Whether a matched Ready answer is a sunrise or sunset one while the question's "tonight" reads as the night
     * sky, so the Ready answer would answer a different question. The Ready night-sky answer is never one.
     */
    private static boolean isSolarAnswerToNightSky(AskReadyResponse.Question match,
            QuestionWindows.TonightReading tonight) {
        return !ReadyQuestion.NIGHT_SKY.name().equals(match.id())
                && tonight.kind() == QuestionWindows.Tonight.NIGHT_SKY;
    }

    /** Step 6: the cached typed answer to serve, when there is one (logged), else empty. */
    private Optional<AskResponse> cacheHit(Turn turn) {
        Optional<AskAnswer> hit = turn.thread().isEmpty()
                ? cache.lookup(turn.question(), turn.snapshot(), turn.context()) : Optional.empty();
        if (hit.isEmpty()) {
            return Optional.empty();
        }
        AskResponse response = own(hit.get(), turn.snapshot(), left(turn), turn.limit(), false);
        log(turn.userId(), turn.question(), AskLog.Outcome.CACHE_HIT, null, turn.startedAt(), turn.carry());
        return Optional.of(turn.carry().apply(response));
    }

    /**
     * Steps 7 and 8: the spend cap and the accounting latch, then one atomic reservation of the allowance and
     * the engine-call ceiling, then the cap asked again at the last moment (a refusal there refunds).
     */
    private void reserveAllowance(Turn turn) {
        long userId = turn.userId();
        // 7. Spend cap and the accounting latch — before anything is reserved.
        if (spendGuard.refuse()) {
            throw denied(userId, new AskRefusal(AskErrorCode.TYPED_UNAVAILABLE));
        }

        // 8. Daily ceilings: one atomic reservation of the allowance and the engine-call ceiling.
        reserve(userId, turn.day(), turn.limit(), properties.engineCeilingFor(turn.asked().user().getRole()));

        // The cap and the reservation are separate steps: ask the cap again at the last moment.
        if (spendGuard.refuse()) {
            usageStore.refund(userId, turn.day());
            throw denied(userId, new AskRefusal(AskErrorCode.TYPED_UNAVAILABLE));
        }
    }

    /** Steps 9 and 10: runs the engine, then answers (a can't-answer or a charged answer) or refuses. */
    private AskResponse runAndRespond(Turn turn) {
        AskRun run = runEngine(turn.question(), turn.snapshot(), turn.context(), turn.thread());
        AskOutcome outcome = run.outcome();
        if (outcome.status() == AskOutcome.Status.FAILED || outcome.answer() == null) {
            usageStore.refund(turn.userId(), turn.day());
            log(turn.userId(), turn.question(), AskLog.Outcome.CLAUDE_FAILED, null, turn.startedAt(), turn.carry());
            throw new AskRefusal(run.accountingUnavailable() ? AskErrorCode.TYPED_UNAVAILABLE
                    : AskErrorCode.ENGINE_FAILED);
        }
        if (outcome.status() == AskOutcome.Status.CANT) {
            usageStore.refund(turn.userId(), turn.day());
            return cant(turn.asked(), outcome.answer(), AskLog.Outcome.CLAUDE_CANT, turn.snapshot(), turn.carry());
        }

        // 10. Respond, cache (a fresh question only, and never a night answer), log.
        if (turn.thread().isEmpty() && !outcome.uncacheable()) {
            offerToCache(turn.question(), turn.snapshot(), turn.context(), outcome);
        }
        AskResponse response = own(outcome.answer(), turn.snapshot(), left(turn), turn.limit(), true)
                .withNightVersion(nightVersion(turn.snapshot(), turn.context(), outcome));
        log(turn.userId(), turn.question(), AskLog.Outcome.CLAUDE_OK, outcome.answer().missing(),
                turn.startedAt(), turn.carry());
        return turn.carry().apply(response);
    }

    /**
     * The asker's allowance today, for {@code GET /api/user/settings/ask}. Always answers (an
     * unresolvable user is the only refusal): with Ask off it is {@code enabled: false} and zeros.
     *
     * @param auth the asker
     * @return the settings
     * @throws AskRefusal {@code UNAUTHENTICATED} when the token names a user that no longer exists
     */
    public AskSettingsResponse settings(Authentication auth) {
        if (!properties.isEnabled()) {
            return AskSettingsResponse.off();
        }
        AppUserEntity user = resolveUser(auth);
        if (!AskUserContext.mayUseAsk(user.getRole())) {
            return new AskSettingsResponse(true, 0, 0, 0, false);
        }
        int limit = properties.limitFor(user.getRole());
        int used = usageStore.read(user.getId(), ForecastHorizon.today(clock)).used();
        return new AskSettingsResponse(true, used, limit, Math.max(0, limit - used),
                spendGuard.typedAvailable());
    }

    // -- steps --------------------------------------------------------------------------------

    private static void requireEntitled(AppUserEntity user) {
        if (!AskUserContext.mayUseAsk(user.getRole())) {
            throw new AskRefusal(AskErrorCode.NOT_ENTITLED);
        }
    }

    private AppUserEntity resolveUser(Authentication auth) {
        if (auth == null || auth.getName() == null) {
            throw new AskRefusal(AskErrorCode.UNAUTHENTICATED);
        }
        return userRepository.findByUsername(auth.getName())
                .orElseThrow(() -> new AskRefusal(AskErrorCode.UNAUTHENTICATED));
    }

    /**
     * Step 2: the sanitised question, the view, the thread and the regions, or an {@code INVALID}
     * refusal. The only place the region ids are resolved: the question carries the scope from here on.
     */
    private Validated validate(AskRequest request) {
        if (request == null) {
            throw invalid("A request body is required.");
        }
        if (request.view() == null || !AskRequest.VIEWS.contains(request.view())) {
            throw invalid("The view must be one of map or plan.");
        }
        AskQuestionSanitiser.Result cleaned = AskQuestionSanitiser.sanitiseTyped(request.question());
        if (!cleaned.ok()) {
            throw invalid(cleaned.error());
        }
        AskThread thread = AskThreadValidation.validate(request.thread(),
                properties.getThread().getMaxExchanges());
        AskScope scope = AskScopes.resolve(regionRepository, request.regionIds())
                .orElseThrow(() -> invalid(AskScopes.INVALID_REGIONS));
        return new Validated(AskQuestion.of(cleaned, blankToNull(request.windowId()), scope,
                AskRequest.canonicalView(request.view())), thread);
    }

    /**
     * Counts a refusal as a denied request (no {@code ask_log} row, an hourly INFO line instead) and
     * returns it to be thrown. The counter never throws into the request.
     */
    private AskRefusal denied(long userId, AskRefusal refusal) {
        try {
            denials.record(userId, refusal.code());
        } catch (RuntimeException e) {
            LOG.warn("[ASK] A denied request could not be counted: {}", e.toString());
        }
        return refusal;
    }

    private static AskRefusal invalid(String message) {
        return new AskRefusal(AskErrorCode.INVALID, message);
    }

    private static String blankToNull(String text) {
        return text == null || text.isBlank() ? null : text.strip();
    }

    /**
     * A window that is not in the snapshot is ignored: the question is asked without one. That covers a solar
     * window that has passed or was never rendered and, the same way, a well-formed night id
     * ({@code yyyy-MM-dd_astro} / {@code _aurora}) for a night the snapshot does not hold: the Map keeps an
     * ended night row on screen and publishes its id as the question's context, so such an id is routine and is
     * never a 400. A night the snapshot does hold is kept, except an aurora night for a role that may not see
     * aurora (the window's existence is itself aurora data). The LITE branch is unreachable over HTTP since the
     * role gate refuses LITE before this runs; it stays as a second layer.
     */
    // Package-private for AskServiceTest: the LITE branch is unreachable through ask() since the role gate.
    static AskQuestion withWindow(AskQuestion question, AskSnapshot snapshot, UserRole role) {
        String id = question.windowId();
        boolean canSeeAurora = AskUserContext.mayViewAurora(role);
        boolean known = id != null && (snapshot.window(id).isPresent()
                || snapshot.nights().night(id).filter(n -> n.kind() != AskWindowKind.AURORA || canSeeAurora)
                        .isPresent());
        String windowId = known ? id : null;
        return new AskQuestion(question.sanitised(), question.normalised(), windowId,
                question.scope(), question.view());
    }

    private void reserve(long userId, LocalDate day, int limit, int ceiling) {
        AskUsageStore.Reservation reservation;
        try {
            reservation = usageStore.reserve(userId, day, limit, ceiling);
        } catch (RuntimeException e) {
            // Nothing was reserved, so nothing is spent: fail closed.
            LOG.error("[ASK] Could not reserve a question for user {}: {}", userId, e.toString());
            throw denied(userId, new AskRefusal(AskErrorCode.TYPED_UNAVAILABLE));
        }
        switch (reservation) {
            case RESERVED -> { }
            case ALLOWANCE_EXHAUSTED -> throw denied(userId,
                    new AskRefusal(AskErrorCode.ALLOWANCE_EXHAUSTED));
            case DAILY_LIMIT -> {
                LOG.warn("[ASK] User {} reached the daily engine-call ceiling {}", userId, ceiling);
                throw denied(userId, new AskRefusal(AskErrorCode.DAILY_LIMIT));
            }
            default -> throw new IllegalStateException("Unhandled reservation " + reservation);
        }
    }

    /**
     * Runs the engine. It never throws for a model failure; anything it does throw is a FAILED run.
     * A FAILED run's reason is logged here, once, at INFO: it reaches no reader (the response is the
     * fixed {@code ENGINE_FAILED}/{@code TYPED_UNAVAILABLE} sentence), so this line is the only trace
     * of why a typed question failed. The reason is the engine's own text (a fixed sentence, a window
     * id, a count or a library exception's message), never the question, and is passed through
     * {@link LogSanitizer} regardless.
     */
    private AskRun runEngine(AskQuestion question, AskSnapshot snapshot, AskUserContext context,
            AskThread thread) {
        AskRun run;
        try {
            run = engine.run(question, snapshot, context, AskRunOptions.typed(thread));
        } catch (RuntimeException e) {
            LOG.error("[ASK] The engine threw for user {}: {}", context.userId(), e.toString());
            run = AskRun.failed("the engine threw: " + e.getClass().getSimpleName(), 0, false, List.of());
        }
        if (run.outcome().status() == AskOutcome.Status.FAILED) {
            LOG.info("[ASK] A typed question for user {} failed after {} turn(s) thread={}: {}",
                    context.userId(), run.outcome().turns(), thread.size(),
                    LogSanitizer.sanitize(run.reason()));
        }
        return run;
    }

    private void offerToCache(AskQuestion question, AskSnapshot snapshot, AskUserContext context,
            AskOutcome outcome) {
        try {
            cache.store(question, snapshot, context, outcome);
        } catch (RuntimeException e) {
            LOG.warn("[ASK] The answer could not be cached: {}", e.toString());
        }
    }

    // -- responses ----------------------------------------------------------------------------

    /**
     * The version of the night forecast an answer was given against ({@link AskNightVersion}): over the
     * nights the conversation consulted through {@code rank_night_spots} and the nights its picks name
     * (a follow-up can name one it never called the tool for). Null when no night is involved, which keeps
     * the wire shape of every solar answer as it was.
     */
    private static String nightVersion(AskSnapshot snapshot, AskUserContext context, AskOutcome outcome) {
        Set<LocalDate> nights = new TreeSet<>(outcome.nights());
        outcome.answer().picks().stream().filter(p -> p.targetType().isNight()).forEach(p -> nights.add(p.date()));
        return AskNightVersion.of(snapshot, nights, context.canSeeAurora()).orElse(null);
    }

    private AskResponse own(AskAnswer answer, AskSnapshot snapshot, Integer left, int limit,
            boolean charged) {
        return new AskResponse(true, AskResponse.KIND_OWN, answer.summary(),
                answer.picks().stream().map(AskReadyResponse.Pick::of).toList(), answer.events(),
                null, List.of(), left, limit, charged, snapshot.generatedAt(), snapshot.runLabel(), null, null,
                null, answer.windows(), answer.warnings());
    }

    /**
     * A can't-answer: {@code answerable: false}, no picks or events, {@code missing} set, up to two
     * other fresh Ready questions to try, never charged. The allowance shown is the asker's after
     * any refund.
     */
    private AskResponse cant(Asked asked, AskAnswer answer, AskLog.Outcome outcome, AskSnapshot snapshot,
            Carry carry) {
        long userId = asked.userId();
        AskQuestion question = asked.question();
        LocalDate day = ForecastHorizon.today(clock);
        int limit = properties.limitFor(asked.user().getRole());
        List<AskReadyResponse.Suggestion> suggestions = snapshot == null ? List.of()
                : readyServing.suggestions(question.scope().readyScope(), snapshot, TRY_COUNT);
        LocalDateTime generatedAt = snapshot == null ? null : snapshot.generatedAt();
        String runLabel = snapshot == null ? null : snapshot.runLabel();
        AskResponse response = new AskResponse(false, AskResponse.KIND_CANT, answer.summary(), List.of(),
                List.of(), answer.missing(), suggestions, left(userId, day, limit), limit, false,
                generatedAt, runLabel).withWarnings(answer.warnings());
        log(userId, question, outcome, answer.missing(), asked.startedAt(), carry);
        return carry.apply(response);
    }

    private Integer left(Turn turn) {
        return left(turn.userId(), turn.day(), turn.limit());
    }

    /**
     * {@code limit - used} for today; never throws and never negative, and {@code null} when the read
     * fails. A null is NOT a count of zero: the client applies a served figure as the server's word and
     * does not re-read after it, but treats a missing one as "unknown" and re-reads the settings, so a
     * transient database failure cannot turn off typed questions.
     */
    private Integer left(long userId, LocalDate day, int limit) {
        try {
            return Math.max(0, limit - usageStore.read(userId, day).used());
        } catch (RuntimeException e) {
            // The answer is already paid for; do not lose it over a count. The response carries no
            // figure and the client re-reads the settings, which show the true one.
            LOG.warn("[ASK] Could not read user {}'s usage for the response: {}", userId, e.toString());
            return null;
        }
    }

    private void log(long userId, AskQuestion question, AskLog.Outcome outcome, String missing,
            long startedAt, Carry carry) {
        if (carry.threadSize() > 0 || carry.reset()) {
            // A follow-up only: a fresh question logs nothing new. Ints and an enum, never the thread's
            // text, so nothing a reader typed reaches this line.
            LOG.info("[ASK] User {} answered a follow-up: outcome={} thread={} reset={}", userId, outcome,
                    carry.threadSize(), carry.reset());
        }
        try {
            // The Ready scope's key: a single region's id, otherwise ALL, as the log has always held.
            askLog.record(new AskLog.Entry(userId, question.scope().readyScope().key(), question.view(),
                    outcome,
                    question.normalised(), missing, (System.nanoTime() - startedAt) / 1_000_000L));
        } catch (RuntimeException e) {
            LOG.warn("[ASK] The question could not be logged: {}", e.toString());
        }
    }
}
