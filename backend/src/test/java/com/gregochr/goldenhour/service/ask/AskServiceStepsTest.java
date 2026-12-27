package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.entity.AppUserEntity;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.model.FavouriteLocations;
import com.gregochr.goldenhour.repository.AppUserRepository;
import com.gregochr.goldenhour.repository.RegionRepository;
import com.gregochr.goldenhour.service.DriveTimeResolver;
import com.gregochr.goldenhour.service.UserFavouritesService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.Mockito;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * The named steps {@link AskService#ask} is made of, each driven through {@code ask} with every
 * collaborator a plain mock, so each branch's calls, their order and their arguments are asserted exactly
 * (the end-to-end behaviour, on a real store, is {@link AskServiceTest}'s).
 */
class AskServiceStepsTest {

    private static final Instant MONDAY_NOON = Instant.parse("2026-10-05T12:00:00Z");
    private static final LocalDate DAY = LocalDate.of(2026, 10, 5);
    private static final String QUESTION = "Best spot tonight?";
    private static final int LIMIT = 7;
    private static final int CEILING = 21;

    private final AskProperties properties = new AskProperties();
    private final AppUserRepository users = mock(AppUserRepository.class);
    private final RegionRepository regions = mock(RegionRepository.class);
    private final AskSnapshotBuilder snapshotBuilder = mock(AskSnapshotBuilder.class);
    private final AskEngine engine = mock(AskEngine.class);
    private final AskUsageStore usageStore = mock(AskUsageStore.class);
    private final AskSpendGuard spendGuard = mock(AskSpendGuard.class);
    private final AskReadyServing readyServing = mock(AskReadyServing.class);
    private final DriveTimeResolver driveTimes = mock(DriveTimeResolver.class);
    private final AskPreFilter preFilter = mock(AskPreFilter.class);
    private final AskIntentMatcher matcher = mock(AskIntentMatcher.class);
    private final AskAnswerCache cache = mock(AskAnswerCache.class);
    private final AskLog askLog = mock(AskLog.class);
    private final AskDenialCounter denials = mock(AskDenialCounter.class);
    private final UserFavouritesService favouritesService = mock(UserFavouritesService.class);

    private AskSnapshot snapshot;
    private AskService service;
    private AppUserEntity user;

    @BeforeEach
    void setUp() {
        properties.setLimitPro(LIMIT);
        properties.setEngineCeilingMultiplier(3);
        snapshot = ReadyFixtures.at(ReadyFixtures.MONDAY_NOON,
                ReadyFixtures.both(ReadyFixtures.oct(5), ReadyFixtures.northumberland()));
        user = AppUserEntity.builder().id(41L).username("reader").role(UserRole.PRO_USER).build();
        when(snapshotBuilder.current()).thenReturn(Optional.of(snapshot));
        when(usageStore.read(41L, DAY)).thenReturn(new AskUsageStore.Usage(2, 2));
        when(usageStore.reserve(41L, DAY, LIMIT, CEILING)).thenReturn(AskUsageStore.Reservation.RESERVED);
        when(favouritesService.forAsk(41L)).thenReturn(FavouriteLocations.NONE);
        service = new AskService(properties, mock(AskRateLimiter.class), users, regions, snapshotBuilder, engine,
                usageStore, spendGuard, readyServing, driveTimes, preFilter, matcher, cache, askLog, denials,
                favouritesService, java.time.Clock.fixed(MONDAY_NOON, java.time.ZoneOffset.UTC), 22);
    }

    // -- helpers ------------------------------------------------------------------------------

    private static AskRequest request(String question) {
        return new AskRequest(question, null, List.of(), "plan");
    }

    private static AskRequest followUp(String question, ThreadExchange... thread) {
        return new AskRequest(question, null, List.of(), "plan", List.of(thread));
    }

    private ThreadExchange exchange(LocalDateTime generatedAt, boolean ready) {
        return new ThreadExchange("anything for sunrise?", "Bamburgh.",
                List.of(new ThreadExchange.PickRef(1L, "2026-10-05_sunset")),
                List.of(new ThreadExchange.EventRef("KING_TIDE", DAY)), generatedAt, ready);
    }

    private ThreadExchange sameRun() {
        return exchange(snapshot.generatedAt(), false);
    }

    private ThreadExchange otherRun() {
        return exchange(snapshot.generatedAt().minusHours(6), false);
    }

    private static AskQuestion asking(String text) {
        return argThat(q -> q != null && text.equals(q.sanitised()));
    }

    private static AskRun okRun() {
        AskPick pick = ReadyFixtures.pick(1, 1L, "Bamburgh", "Northumberland", "2026-10-05_sunset", 5,
                DisplayVerdict.WORTH_IT);
        return new AskRun(new AskOutcome(AskOutcome.Status.OK, ReadyFixtures.answer(pick), false, 2),
                List.of(), null);
    }

    private static AskRun cantRun() {
        AskAnswer answer = new AskAnswer(false, "PhotoCast does not know about parking.", List.of(), List.of(),
                "parking");
        return new AskRun(new AskOutcome(AskOutcome.Status.CANT, answer, false, 1), List.of(), null);
    }

    private static AskRun failedRun(String reason) {
        return new AskRun(new AskOutcome(AskOutcome.Status.FAILED, null, false, 1), List.of(), reason);
    }

    private void engineReturns(String question, AskRun run) {
        when(engine.run(asking(question), eq(snapshot), argThat(c -> c != null && c.userId() == 41L),
                argThat(o -> o != null))).thenReturn(run);
    }

    private AskLog.Entry loggedEntry() {
        ArgumentCaptor<AskLog.Entry> entry = ArgumentCaptor.forClass(AskLog.Entry.class);
        verify(askLog).record(entry.capture());
        return entry.getValue();
    }

    private AskErrorCode refusalOf(AskRequest request) {
        AskRefusal refusal = org.junit.jupiter.api.Assertions.assertThrows(AskRefusal.class,
                () -> service.ask(user, request));
        return refusal.code();
    }

    private AskUserContext contextSentToTheEngine() {
        ArgumentCaptor<AskUserContext> context = ArgumentCaptor.forClass(AskUserContext.class);
        verify(engine).run(asking(QUESTION), eq(snapshot), context.capture(), argThat(o -> o != null));
        return context.getValue();
    }

    private AskRunOptions optionsSentToTheEngine() {
        ArgumentCaptor<AskRunOptions> options = ArgumentCaptor.forClass(AskRunOptions.class);
        verify(engine).run(asking(QUESTION), eq(snapshot), argThat(c -> c != null), options.capture());
        return options.getValue();
    }

    // -- resetReasonOf ------------------------------------------------------------------------

    private AskSnapshot withTonightsAstro() {
        return AskNightFixtures.withNights(snapshot, null, AskNightFixtures.astroNight(AskNightFixtures.TONIGHT,
                AskNightFixtures.astro(1L, "Bamburgh", "Northumberland", 5, 3)));
    }

    private ThreadExchange nightExchange(AskSnapshot live, String version) {
        return new ThreadExchange("clear skies tonight?", "Bamburgh is clear.",
                List.of(new ThreadExchange.PickRef(1L, "2026-10-05_astro")), List.of(), live.generatedAt(), false,
                version);
    }

    @Test
    @DisplayName("an empty thread has nothing to reset")
    void resetReasonIsNullForAnEmptyThread() {
        assertThat(AskService.resetReasonOf(AskThread.EMPTY, snapshot, UserRole.PRO_USER)).isNull();
    }

    @Test
    @DisplayName("a typed exchange from another briefing run resets with the briefing reason")
    void resetReasonIsTheBriefingReasonForAnotherRun() {
        assertThat(AskService.resetReasonOf(new AskThread(List.of(otherRun())), snapshot, UserRole.PRO_USER))
                .isEqualTo("forecast updated");
    }

    @Test
    @DisplayName("a Ready-origin exchange from another run is never compared, so the thread stands")
    void resetReasonIgnoresAReadyOriginExchange() {
        assertThat(AskService.resetReasonOf(new AskThread(List.of(exchange(
                snapshot.generatedAt().minusHours(6), true))), snapshot, UserRole.PRO_USER)).isNull();
    }

    @Test
    @DisplayName("a moved night version alone resets with the night reason")
    void resetReasonIsTheNightReasonWhenOnlyTheNightMoved() {
        AskSnapshot live = withTonightsAstro();

        assertThat(AskService.resetReasonOf(new AskThread(List.of(nightExchange(live, "n1;2026-10-05=1000"))),
                live, UserRole.PRO_USER)).isEqualTo("night forecast updated");
    }

    @Test
    @DisplayName("a live night version on a current run keeps the thread")
    void resetReasonIsNullForALiveNightVersion() {
        AskSnapshot live = withTonightsAstro();
        String version = "n1;2026-10-05=" + AskNightFixtures.GENERATION.toEpochMilli();

        assertThat(AskService.resetReasonOf(new AskThread(List.of(nightExchange(live, version))), live,
                UserRole.PRO_USER)).isNull();
    }

    @Test
    @DisplayName("when the briefing and a night both moved the briefing reason wins")
    void resetReasonPrefersTheBriefingReason() {
        AskSnapshot live = withTonightsAstro();
        ThreadExchange stale = new ThreadExchange("q", "a", List.of(), List.of(),
                live.generatedAt().minusHours(6), false, "n1;2026-10-05=1000");

        assertThat(AskService.resetReasonOf(new AskThread(List.of(stale)), live, UserRole.PRO_USER))
                .isEqualTo("forecast updated");
    }

    // -- step 2: validate ---------------------------------------------------------------------

    @Test
    @DisplayName("an invalid request is counted as a denied request with its own refusal, before the pre-filter")
    void invalidRequestIsCountedAndRethrown() {
        AskRefusal refusal = org.junit.jupiter.api.Assertions.assertThrows(AskRefusal.class,
                () -> service.ask(user, new AskRequest(QUESTION, null, List.of(), "elsewhere")));

        assertThat(refusal.code()).isEqualTo(AskErrorCode.INVALID);
        assertThat(refusal.getMessage()).isEqualTo("The view must be one of map or plan.");
        verify(denials).record(41L, AskErrorCode.INVALID);
        verifyNoInteractions(preFilter, snapshotBuilder, engine, usageStore, askLog);
    }

    // -- step 3: pre-filter and the can't-answer ------------------------------------------------

    private static AskAnswer prefilterAnswer() {
        return new AskAnswer(false, "PhotoCast does not know about parking.", List.of(), List.of(), "parking");
    }

    @Test
    @DisplayName("a pre-filter can't-answer with a snapshot suggests two Ready questions and is never charged")
    void preFilterCantWithASnapshotCarriesSuggestions() {
        AskReadyResponse.Suggestion suggestion = new AskReadyResponse.Suggestion("BEST_NEXT", "Best spot tonight?");
        when(preFilter.refuse(asking(QUESTION))).thenReturn(Optional.of(prefilterAnswer()));
        when(readyServing.suggestions(AskScope.ALL.readyScope(), snapshot, 2)).thenReturn(List.of(suggestion));

        AskResponse response = service.ask(user, request(QUESTION));

        assertThat(response.answerable()).isFalse();
        assertThat(response.kind()).isEqualTo("cant");
        assertThat(response.summary()).isEqualTo("PhotoCast does not know about parking.");
        assertThat(response.missing()).isEqualTo("parking");
        assertThat(response.tryThese()).containsExactly(suggestion);
        assertThat(response.allowanceLeft()).isEqualTo(5);
        assertThat(response.allowanceLimit()).isEqualTo(7);
        assertThat(response.charged()).isFalse();
        assertThat(response.generatedAt()).isEqualTo(snapshot.generatedAt());
        assertThat(response.runLabel()).isEqualTo(snapshot.runLabel());
        assertThat(response.threadReset()).isNull();
        AskLog.Entry entry = loggedEntry();
        assertThat(entry.userId()).isEqualTo(41L);
        assertThat(entry.scopeKey()).isEqualTo("ALL");
        assertThat(entry.view()).isEqualTo("plan");
        assertThat(entry.outcome()).isEqualTo(AskLog.Outcome.PREFILTER_CANT);
        assertThat(entry.missing()).isEqualTo("parking");
        verifyNoInteractions(engine, matcher, cache);
        verify(usageStore, never()).reserve(41L, DAY, LIMIT, CEILING);
    }

    @Test
    @DisplayName("a pre-filter can't-answer with no snapshot yet answers with no suggestions, no run time")
    void preFilterCantWithoutASnapshotHasNoSuggestions() {
        when(snapshotBuilder.current()).thenReturn(Optional.empty());
        when(preFilter.refuse(asking(QUESTION))).thenReturn(Optional.of(prefilterAnswer()));

        AskResponse response = service.ask(user, request(QUESTION));

        assertThat(response.kind()).isEqualTo("cant");
        assertThat(response.tryThese()).isEmpty();
        assertThat(response.generatedAt()).isNull();
        assertThat(response.runLabel()).isNull();
        assertThat(loggedEntry().outcome()).isEqualTo(AskLog.Outcome.PREFILTER_CANT);
        verifyNoInteractions(readyServing, engine, denials);
    }

    @Test
    @DisplayName("a follow-up's pre-filter can't-answer carries the size of the thread it was sent, unreconciled")
    void preFilterCantOfAFollowUpCarriesTheSentThreadSize() {
        when(preFilter.refuse(asking(QUESTION))).thenReturn(Optional.of(prefilterAnswer()));

        AskResponse response = service.ask(user, followUp(QUESTION, otherRun(), sameRun()));

        assertThat(response.kind()).isEqualTo("cant");
        assertThat(response.threadReset()).isNull();
        assertThat(response.threadResetReason()).isNull();
    }

    // -- step 4: the snapshot --------------------------------------------------------------------

    @Test
    @DisplayName("no snapshot after the pre-filter passes is TYPED_UNAVAILABLE, counted, before anything else is read")
    void noSnapshotIsTypedUnavailable() {
        when(snapshotBuilder.current()).thenReturn(Optional.empty());

        assertThat(refusalOf(request(QUESTION))).isEqualTo(AskErrorCode.TYPED_UNAVAILABLE);

        verify(denials).record(41L, AskErrorCode.TYPED_UNAVAILABLE);
        verifyNoInteractions(favouritesService, driveTimes, matcher, cache, spendGuard, engine, askLog);
        verify(usageStore, never()).reserve(41L, DAY, LIMIT, CEILING);
    }

    @Test
    @DisplayName("the engine's context is the asker's id, role, drive times, saved home and favourites")
    void contextCarriesTheAskersFacts() {
        FavouriteLocations stars = new FavouriteLocations(Set.of(1L), Map.of(1L, "Northumberland"));
        when(favouritesService.forAsk(41L)).thenReturn(stars);
        when(driveTimes.hasDriveTimes(41L)).thenReturn(true);
        user = AppUserEntity.builder().id(41L).username("reader").role(UserRole.PRO_USER).homeLatitude(54.9)
                .homeLongitude(-1.6).localRadiusMiles(25).build();
        engineReturns(QUESTION, okRun());

        service.ask(user, request(QUESTION));

        assertThat(contextSentToTheEngine()).isEqualTo(new AskUserContext(41L, UserRole.PRO_USER, true,
                new AskUserContext.Home(54.9, -1.6, 25), stars));
    }

    @Test
    @DisplayName("an asker with no saved home gets none, and the configured radius applies to a home without one")
    void homeIsNullWithoutACoordinatePairAndDefaultsTheRadius() {
        user = AppUserEntity.builder().id(41L).username("reader").role(UserRole.PRO_USER).homeLatitude(54.9)
                .localRadiusMiles(30).build();
        engineReturns(QUESTION, okRun());
        service.ask(user, request(QUESTION));
        assertThat(contextSentToTheEngine().home()).isNull();

        Mockito.reset(engine);
        user = AppUserEntity.builder().id(41L).username("reader").role(UserRole.PRO_USER).homeLatitude(54.9)
                .homeLongitude(-1.6).build();
        engineReturns(QUESTION, okRun());
        service.ask(user, request(QUESTION));
        assertThat(contextSentToTheEngine().home()).isEqualTo(new AskUserContext.Home(54.9, -1.6, 22));
    }

    @Test
    @DisplayName("a stale typed thread is dropped: the engine gets an empty thread and the response says why")
    void staleThreadIsDroppedAndTheResponseSaysWhy() {
        engineReturns(QUESTION, okRun());

        AskResponse response = service.ask(user, followUp(QUESTION, otherRun()));

        assertThat(response.threadReset()).isTrue();
        assertThat(response.threadResetReason()).isEqualTo("forecast updated");
        assertThat(optionsSentToTheEngine()).isEqualTo(AskRunOptions.none());
        verify(matcher).match(asking(QUESTION), eq(snapshot));
        verify(cache).store(asking(QUESTION), eq(snapshot), argThat(c -> c != null && c.userId() == 41L),
                argThat(o -> o != null));
    }

    @Test
    @DisplayName("a thread that stands is passed whole to the engine and is not marked as reset")
    void liveThreadIsPassedWhole() {
        engineReturns(QUESTION, okRun());

        AskResponse response = service.ask(user, followUp(QUESTION, sameRun()));

        assertThat(response.threadReset()).isNull();
        assertThat(optionsSentToTheEngine().thread().exchanges()).containsExactly(sameRun());
    }

    // -- step 5: the Ready match -------------------------------------------------------------------

    private AskReadyResponse.Question readyFixture() {
        AskReadyResponse.Answer answer = new AskReadyResponse.Answer(true, "ready", "Bamburgh.", List.of(),
                List.of(), null, List.of());
        return new AskReadyResponse.Question("BEST_NEXT", QUESTION, List.of("plan"),
                LocalDateTime.of(2026, 10, 5, 4, 0), "05:00", answer);
    }

    @Test
    @DisplayName("a Ready match is served free, logged READY_MATCH, and nothing is reserved or run")
    void readyMatchIsServedFree() {
        when(matcher.match(asking(QUESTION), eq(snapshot))).thenReturn(Optional.of(readyFixture()));

        AskResponse response = service.ask(user, request(QUESTION));

        assertThat(response.kind()).isEqualTo("ready");
        assertThat(response.answerable()).isTrue();
        assertThat(response.summary()).isEqualTo("Bamburgh.");
        assertThat(response.charged()).isFalse();
        assertThat(response.allowanceLeft()).isEqualTo(5);
        assertThat(response.allowanceLimit()).isEqualTo(7);
        assertThat(response.generatedAt()).isEqualTo(LocalDateTime.of(2026, 10, 5, 4, 0));
        assertThat(response.runLabel()).isEqualTo("05:00");
        assertThat(response.threadReset()).isNull();
        AskLog.Entry entry = loggedEntry();
        assertThat(entry.outcome()).isEqualTo(AskLog.Outcome.READY_MATCH);
        assertThat(entry.missing()).isNull();
        verifyNoInteractions(cache, spendGuard, engine);
        verify(usageStore, never()).reserve(41L, DAY, LIMIT, CEILING);
    }

    @Test
    @DisplayName("a follow-up never reaches the Ready matcher, even for a question it would match")
    void followUpSkipsTheReadyMatcher() {
        when(matcher.match(asking(QUESTION), eq(snapshot))).thenReturn(Optional.of(readyFixture()));
        engineReturns(QUESTION, okRun());

        AskResponse response = service.ask(user, followUp(QUESTION, sameRun()));

        assertThat(response.kind()).isEqualTo("own");
        verifyNoInteractions(matcher);
    }

    @Test
    @DisplayName("a Ready match after a reset carries the reset and the matcher runs again")
    void readyMatchAfterAResetCarriesIt() {
        when(matcher.match(asking(QUESTION), eq(snapshot))).thenReturn(Optional.of(readyFixture()));

        AskResponse response = service.ask(user, followUp(QUESTION, otherRun()));

        assertThat(response.kind()).isEqualTo("ready");
        assertThat(response.threadReset()).isTrue();
        assertThat(response.threadResetReason()).isEqualTo("forecast updated");
    }

    // -- step 6: the typed cache ---------------------------------------------------------------------

    @Test
    @DisplayName("a cache hit is served free as an own answer, logged CACHE_HIT, and nothing is reserved or run")
    void cacheHitIsServedFree() {
        AskAnswer cached = okRun().outcome().answer();
        when(cache.lookup(asking(QUESTION), eq(snapshot), argThat(c -> c != null && c.userId() == 41L)))
                .thenReturn(Optional.of(cached));

        AskResponse response = service.ask(user, request(QUESTION));

        assertThat(response.kind()).isEqualTo("own");
        assertThat(response.charged()).isFalse();
        assertThat(response.summary()).isEqualTo(cached.summary());
        assertThat(response.allowanceLeft()).isEqualTo(5);
        assertThat(response.generatedAt()).isEqualTo(snapshot.generatedAt());
        assertThat(loggedEntry().outcome()).isEqualTo(AskLog.Outcome.CACHE_HIT);
        verifyNoInteractions(spendGuard, engine);
        verify(usageStore, never()).reserve(41L, DAY, LIMIT, CEILING);
    }

    @Test
    @DisplayName("a follow-up never reads the typed cache")
    void followUpSkipsTheCache() {
        engineReturns(QUESTION, okRun());

        service.ask(user, followUp(QUESTION, sameRun()));

        verifyNoInteractions(cache);
    }

    // -- steps 7 and 8: the cap and the reservation ---------------------------------------------------

    @Test
    @DisplayName("the spend cap refusing first is TYPED_UNAVAILABLE, counted, before anything is reserved")
    void capRefusingFirstReservesNothing() {
        when(spendGuard.refuse()).thenReturn(true);

        assertThat(refusalOf(request(QUESTION))).isEqualTo(AskErrorCode.TYPED_UNAVAILABLE);

        verify(denials).record(41L, AskErrorCode.TYPED_UNAVAILABLE);
        verify(usageStore, never()).reserve(41L, DAY, LIMIT, CEILING);
        verifyNoInteractions(engine);
    }

    @Test
    @DisplayName("a cap crossed after the reservation refunds the allowance, is counted and runs no engine")
    void capCrossedAfterReservationRefunds() {
        when(spendGuard.refuse()).thenReturn(false, true);

        assertThat(refusalOf(request(QUESTION))).isEqualTo(AskErrorCode.TYPED_UNAVAILABLE);

        InOrder order = inOrder(spendGuard, usageStore, denials);
        order.verify(spendGuard).refuse();
        order.verify(usageStore).reserve(41L, DAY, LIMIT, CEILING);
        order.verify(spendGuard).refuse();
        order.verify(usageStore).refund(41L, DAY);
        order.verify(denials).record(41L, AskErrorCode.TYPED_UNAVAILABLE);
        verifyNoInteractions(engine);
    }

    @Test
    @DisplayName("a reservation that throws fails closed as TYPED_UNAVAILABLE, with no refund and no engine")
    void reservationFailureFailsClosed() {
        when(usageStore.reserve(41L, DAY, LIMIT, CEILING)).thenThrow(new IllegalStateException("db down"));

        assertThat(refusalOf(request(QUESTION))).isEqualTo(AskErrorCode.TYPED_UNAVAILABLE);

        verify(denials).record(41L, AskErrorCode.TYPED_UNAVAILABLE);
        verify(usageStore, never()).refund(41L, DAY);
        verifyNoInteractions(engine);
    }

    @Test
    @DisplayName("an exhausted allowance is ALLOWANCE_EXHAUSTED and a reached engine-call ceiling is DAILY_LIMIT, "
            + "both counted")
    void reservationRefusalsAreCounted() {
        when(usageStore.reserve(41L, DAY, LIMIT, CEILING)).thenReturn(AskUsageStore.Reservation.ALLOWANCE_EXHAUSTED);
        assertThat(refusalOf(request(QUESTION))).isEqualTo(AskErrorCode.ALLOWANCE_EXHAUSTED);
        verify(denials).record(41L, AskErrorCode.ALLOWANCE_EXHAUSTED);

        when(usageStore.reserve(41L, DAY, LIMIT, CEILING)).thenReturn(AskUsageStore.Reservation.DAILY_LIMIT);
        assertThat(refusalOf(request(QUESTION))).isEqualTo(AskErrorCode.DAILY_LIMIT);
        verify(denials).record(41L, AskErrorCode.DAILY_LIMIT);
        verifyNoInteractions(engine);
    }

    // -- steps 9 and 10: the engine and the response ------------------------------------------------------

    @Test
    @DisplayName("a charged answer is cached, served as own with the night version unset, and logged CLAUDE_OK")
    void chargedAnswerIsCachedAndLogged() {
        AskRun run = okRun();
        engineReturns(QUESTION, run);

        AskResponse response = service.ask(user, request(QUESTION));

        assertThat(response.kind()).isEqualTo("own");
        assertThat(response.answerable()).isTrue();
        assertThat(response.charged()).isTrue();
        assertThat(response.summary()).isEqualTo(run.outcome().answer().summary());
        assertThat(response.allowanceLeft()).isEqualTo(5);
        assertThat(response.nightVersion()).isNull();
        assertThat(response.threadReset()).isNull();
        AskLog.Entry entry = loggedEntry();
        assertThat(entry.outcome()).isEqualTo(AskLog.Outcome.CLAUDE_OK);
        assertThat(entry.normalisedQuestion()).isEqualTo("best spot tonight");
        assertThat(entry.missing()).isEqualTo(run.outcome().answer().missing());
        verify(cache).store(asking(QUESTION), eq(snapshot), argThat(c -> c != null && c.userId() == 41L),
                eq(run.outcome()));
        verify(usageStore, never()).refund(41L, DAY);
    }

    @Test
    @DisplayName("an uncacheable answer and a follow-up's answer are charged and logged but never offered to the cache")
    void uncacheableAndFollowUpAnswersAreNotCached() {
        AskOutcome night = new AskOutcome(AskOutcome.Status.OK, okRun().outcome().answer(), false, 2, true,
                Set.of());
        engineReturns(QUESTION, new AskRun(night, List.of(), null));

        AskResponse uncacheable = service.ask(user, request(QUESTION));
        assertThat(uncacheable.charged()).isTrue();
        verify(cache, never()).store(asking(QUESTION), eq(snapshot), argThat(c -> c != null),
                argThat(o -> o != null));

        engineReturns(QUESTION, okRun());
        AskResponse followed = service.ask(user, followUp(QUESTION, sameRun()));
        assertThat(followed.charged()).isTrue();
        verify(cache, never()).store(asking(QUESTION), eq(snapshot), argThat(c -> c != null),
                argThat(o -> o != null));
    }

    @Test
    @DisplayName("a failed run is refunded, logged CLAUDE_FAILED and refused 502 ENGINE_FAILED, not counted as denied")
    void failedRunIsRefundedAndRefused() {
        engineReturns(QUESTION, failedRun("the model said no"));

        assertThat(refusalOf(request(QUESTION))).isEqualTo(AskErrorCode.ENGINE_FAILED);

        verify(usageStore).refund(41L, DAY);
        AskLog.Entry entry = loggedEntry();
        assertThat(entry.outcome()).isEqualTo(AskLog.Outcome.CLAUDE_FAILED);
        assertThat(entry.missing()).isNull();
        verifyNoInteractions(denials);
        verify(cache, never()).store(asking(QUESTION), eq(snapshot), argThat(c -> c != null),
                argThat(o -> o != null));
    }

    @Test
    @DisplayName("a failure from unavailable accounting is TYPED_UNAVAILABLE rather than ENGINE_FAILED")
    void accountingFailureIsTypedUnavailable() {
        engineReturns(QUESTION, failedRun(AskRun.ACCOUNTING_UNAVAILABLE));

        assertThat(refusalOf(request(QUESTION))).isEqualTo(AskErrorCode.TYPED_UNAVAILABLE);

        verify(usageStore).refund(41L, DAY);
    }

    @Test
    @DisplayName("an OK run with no answer is treated as a failure: refunded, logged CLAUDE_FAILED, ENGINE_FAILED")
    void okRunWithoutAnAnswerIsAFailure() {
        engineReturns(QUESTION, new AskRun(new AskOutcome(AskOutcome.Status.OK, null, false, 1), List.of(), null));

        assertThat(refusalOf(request(QUESTION))).isEqualTo(AskErrorCode.ENGINE_FAILED);

        verify(usageStore).refund(41L, DAY);
        assertThat(loggedEntry().outcome()).isEqualTo(AskLog.Outcome.CLAUDE_FAILED);
    }

    @Test
    @DisplayName("an engine that throws is a failed run: refunded, logged CLAUDE_FAILED and ENGINE_FAILED")
    void engineThrowIsAFailedRun() {
        when(engine.run(asking(QUESTION), eq(snapshot), argThat(c -> c != null), argThat(o -> o != null)))
                .thenThrow(new IllegalStateException("boom"));

        assertThat(refusalOf(request(QUESTION))).isEqualTo(AskErrorCode.ENGINE_FAILED);

        verify(usageStore).refund(41L, DAY);
        assertThat(loggedEntry().outcome()).isEqualTo(AskLog.Outcome.CLAUDE_FAILED);
    }

    @Test
    @DisplayName("an engine can't-answer is refunded, answered as a cant with its suggestions and logged CLAUDE_CANT")
    void engineCantIsRefundedAndAnswered() {
        AskReadyResponse.Suggestion suggestion = new AskReadyResponse.Suggestion("BEST_NEXT", QUESTION);
        when(readyServing.suggestions(AskScope.ALL.readyScope(), snapshot, 2)).thenReturn(List.of(suggestion));
        engineReturns(QUESTION, cantRun());

        AskResponse response = service.ask(user, request(QUESTION));

        assertThat(response.kind()).isEqualTo("cant");
        assertThat(response.answerable()).isFalse();
        assertThat(response.charged()).isFalse();
        assertThat(response.missing()).isEqualTo("parking");
        assertThat(response.tryThese()).containsExactly(suggestion);
        assertThat(response.allowanceLeft()).isEqualTo(5);
        AskLog.Entry entry = loggedEntry();
        assertThat(entry.outcome()).isEqualTo(AskLog.Outcome.CLAUDE_CANT);
        assertThat(entry.missing()).isEqualTo("parking");
        InOrder order = inOrder(usageStore, readyServing, askLog);
        order.verify(usageStore).refund(41L, DAY);
        order.verify(readyServing).suggestions(AskScope.ALL.readyScope(), snapshot, 2);
        verify(cache, never()).store(asking(QUESTION), eq(snapshot), argThat(c -> c != null),
                argThat(o -> o != null));
    }

    @Test
    @DisplayName("a failed usage read does not lose a paid answer: it is served with no allowance figure")
    void failedUsageReadServesTheAnswerWithoutAFigure() {
        when(usageStore.read(41L, DAY)).thenThrow(new IllegalStateException("db down"));
        engineReturns(QUESTION, okRun());

        AskResponse response = service.ask(user, request(QUESTION));

        assertThat(response.kind()).isEqualTo("own");
        assertThat(response.allowanceLeft()).isNull();
        assertThat(response.allowanceLimit()).isEqualTo(7);
    }

    @Test
    @DisplayName("a used count above the limit never serves a negative allowance")
    void allowanceLeftIsNeverNegative() {
        when(usageStore.read(41L, DAY)).thenReturn(new AskUsageStore.Usage(9, 9));
        engineReturns(QUESTION, okRun());

        assertThat(service.ask(user, request(QUESTION)).allowanceLeft()).isEqualTo(0);
    }
}
