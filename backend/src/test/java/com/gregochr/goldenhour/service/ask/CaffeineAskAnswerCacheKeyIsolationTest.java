package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.model.FavouriteLocations;
import com.gregochr.goldenhour.model.Verdict;
import com.gregochr.goldenhour.repository.RegionRepository;
import com.gregochr.goldenhour.service.HotTopicSimulationService;
import com.gregochr.goldenhour.service.aurora.AuroraStateCache;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static com.gregochr.goldenhour.service.ask.ReadyFixtures.both;
import static com.gregochr.goldenhour.service.ask.ReadyFixtures.northumberland;
import static com.gregochr.goldenhour.service.ask.ReadyFixtures.oct;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * A personal answer lives only under its asker's own key, and an answer refused before the simulation check
 * never consults it.
 */
class CaffeineAskAnswerCacheKeyIsolationTest {

    private final RegionRepository regions = mock(RegionRepository.class);
    private final HotTopicSimulationService hotTopicSimulation = mock(HotTopicSimulationService.class);
    private final AuroraStateCache auroraStateCache = mock(AuroraStateCache.class);
    private final CaffeineAskAnswerCache cache = new CaffeineAskAnswerCache(new AskProperties(), hotTopicSimulation,
            auroraStateCache, new MutableClock(Instant.parse("2026-10-09T12:00:00Z")));

    private static AskUserContext starred(long userId, Long... locationIds) {
        return new AskUserContext(userId, UserRole.PRO_USER, false, null,
                new FavouriteLocations(Set.of(locationIds), Map.of()));
    }

    private static AskSnapshot live() {
        return ReadyFixtures.at(ReadyFixtures.FRIDAY_NOON, both(oct(9), northumberland()),
                ReadyFixtures.day(oct(10), true, true, null, northumberland()), both(oct(11), northumberland()));
    }

    private AskQuestion question() {
        when(regions.findAllById(Set.of(1L)))
                .thenReturn(List.of(RegionEntity.builder().id(1L).name("Northumberland").enabled(true).build()));
        AskScope scope = AskScopes.resolve(regions, List.of(1L)).orElseThrow();
        return new AskQuestion("q", "q", null, scope, "map");
    }

    private static AskAnswer answer() {
        return ReadyFixtures.answer(ReadyFixtures.pick(1, 1L, "Bamburgh", "Northumberland", "2026-10-10_sunset", 5,
                DisplayVerdict.resolve(5, Verdict.GO)));
    }

    @Test
    @DisplayName("a personal answer whose asker's favourites touch the scope is one entry, never a shared one")
    void personalAnswerNeverReachesTheSharedKey() {
        AskQuestion q = question();
        cache.store(q, live(), starred(1L, 1L), new AskOutcome(AskOutcome.Status.OK, answer(), true, 2));

        assertThat(cache.size()).isEqualTo(1);
        assertThat(cache.lookup(q, live(), starred(1L, 1L))).isPresent();
        assertThat(cache.lookup(q, live(), starred(2L, 1L))).as("same favourites, another user").isEmpty();
        assertThat(cache.lookup(q, live(), new AskUserContext(3L, UserRole.PRO_USER, false))).isEmpty();
        assertThat(cache.lookup(q, live(), AskUserContext.userLess())).isEmpty();
        assertThat(cache.lookup(q, live(), null)).isEmpty();
    }

    @Test
    @DisplayName("a refused outcome is dropped before the simulation is asked about")
    void refusedOutcomesNeverReachTheSimulationCheck() {
        AskQuestion q = question();
        AskUserContext user = new AskUserContext(3L, UserRole.PRO_USER, false);
        AskAnswer nothing = new AskAnswer(true, "Nothing.", List.of(), List.of(), null);
        AskAnswer refused = new AskAnswer(false, "No.", List.of(), List.of(), "x");

        cache.store(q, live(), user, null);
        cache.store(q, live(), user, new AskOutcome(AskOutcome.Status.CANT, answer(), false, 1));
        cache.store(q, live(), user, new AskOutcome(AskOutcome.Status.OK, null, false, 1));
        cache.store(q, live(), user, new AskOutcome(AskOutcome.Status.OK, refused, false, 1));
        cache.store(q, live(), user, new AskOutcome(AskOutcome.Status.OK, answer(), false, 1, true,
                Set.of(LocalDate.of(2026, 10, 9))));
        cache.store(q, live(), user, new AskOutcome(AskOutcome.Status.OK, nothing, false, 1));
        cache.store(q, live(), AskUserContext.userLess(),
                new AskOutcome(AskOutcome.Status.OK, answer(), true, 1));

        assertThat(cache.size()).isZero();
        verifyNoInteractions(hotTopicSimulation, auroraStateCache);
    }
}
