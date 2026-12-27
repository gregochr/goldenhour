package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.entity.AskReadyOpenEntity;
import com.gregochr.goldenhour.repository.AskReadyOpenRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.tuple;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * {@link AskReadyOpenStore} on H2 with the schema generated from the entity: one row per UK day,
 * question and role, the atomic count, the first-open insert race and a failure that is swallowed. The tests run
 * outside a test transaction so each repository call commits as it does in production. The production
 * SQL dialect is exercised by V245's Testcontainers test in CI.
 */
@DataJpaTest
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class AskReadyOpenStoreTest {

    /** 23:30 UTC on 30 June is 00:30 on 1 July in the UK. */
    private static final Clock LATE_JUNE = Clock.fixed(Instant.parse("2026-06-30T23:30:00Z"), ZoneOffset.UTC);
    private static final LocalDate UK_DAY = LocalDate.of(2026, 7, 1);

    private static final Authentication PRO = caller("ROLE_PRO_USER");
    private static final Authentication ADMIN = caller("ROLE_ADMIN");

    @Autowired
    private AskReadyOpenRepository repository;

    private static Authentication caller(String authority) {
        return UsernamePasswordAuthenticationToken.authenticated("reader", "n/a",
                AuthorityUtils.createAuthorityList(authority));
    }

    @AfterEach
    void clean() {
        repository.deleteAll();
    }

    private AskReadyOpenStore store() {
        return new AskReadyOpenStore(repository, LATE_JUNE);
    }

    @Test
    @DisplayName("the first open creates one row for the UK day, and later opens raise it")
    void countsPerUkDayAndQuestion() {
        AskReadyOpenStore store = store();

        store.record(ReadyQuestion.BEST_NEXT, PRO);
        store.record(ReadyQuestion.BEST_NEXT, PRO);
        store.record(ReadyQuestion.BEST_NEXT, PRO);
        store.record(ReadyQuestion.SNOW_TOPS, PRO);

        assertThat(repository.findAll())
                .extracting(AskReadyOpenEntity::getOpenedOn, AskReadyOpenEntity::getQuestion,
                        AskReadyOpenEntity::getReaderRole, AskReadyOpenEntity::getOpens)
                .containsExactlyInAnyOrder(tuple(UK_DAY, "BEST_NEXT", "PRO_USER", 3),
                        tuple(UK_DAY, "SNOW_TOPS", "PRO_USER", 1));
    }

    @Test
    @DisplayName("the admin's opens and a Pro reader's are counted apart, from the caller's authority")
    void countsEachRoleApart() {
        AskReadyOpenStore store = store();

        store.record(ReadyQuestion.BEST_NEXT, ADMIN);
        store.record(ReadyQuestion.BEST_NEXT, PRO);
        store.record(ReadyQuestion.BEST_NEXT, ADMIN);

        assertThat(repository.sumOpensSince(UK_DAY))
                .extracting(AskReadyOpenRepository.QuestionOpens::getQuestion,
                        AskReadyOpenRepository.QuestionOpens::getReaderRole,
                        AskReadyOpenRepository.QuestionOpens::getOpens)
                .containsExactlyInAnyOrder(tuple("BEST_NEXT", "ADMIN", 2L), tuple("BEST_NEXT", "PRO_USER", 1L));
    }

    @Test
    @DisplayName("the sum over a window includes its first day and nothing before it")
    void sumsFromTheFirstDayOfTheWindow() {
        new AskReadyOpenStore(repository, Clock.fixed(Instant.parse("2026-06-29T12:00:00Z"), ZoneOffset.UTC))
                .record(ReadyQuestion.BEST_NEXT, PRO);
        new AskReadyOpenStore(repository, Clock.fixed(Instant.parse("2026-06-30T12:00:00Z"), ZoneOffset.UTC))
                .record(ReadyQuestion.BEST_NEXT, PRO);
        store().record(ReadyQuestion.BEST_NEXT, PRO);

        assertThat(repository.sumOpensSince(LocalDate.of(2026, 6, 30)))
                .extracting(AskReadyOpenRepository.QuestionOpens::getQuestion,
                        AskReadyOpenRepository.QuestionOpens::getOpens)
                .containsExactly(tuple("BEST_NEXT", 2L));
    }

    @Test
    @DisplayName("the first counted day is the earliest stored, and empty before anything is counted")
    void firstCountedDay() {
        assertThat(repository.firstCountedDay()).isEmpty();

        store().record(ReadyQuestion.BEST_NEXT, PRO);
        new AskReadyOpenStore(repository,
                Clock.fixed(Instant.parse("2026-06-29T12:00:00Z"), ZoneOffset.UTC))
                .record(ReadyQuestion.SNOW_TOPS, PRO);

        assertThat(repository.firstCountedDay()).contains(LocalDate.of(2026, 6, 29));
    }

    @Test
    @DisplayName("a second insert for the same day and question is refused by the unique key")
    void insertIsUniquePerDayAndQuestion() {
        repository.insertFirst(UK_DAY, "BEST_NEXT", "PRO_USER");

        org.assertj.core.api.Assertions.assertThatThrownBy(() -> repository
                .insertFirst(UK_DAY, "BEST_NEXT", "PRO_USER"))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    @DisplayName("losing the first-open insert race raises the winner's row instead")
    void lostInsertRaceCountsAnyway() {
        AskReadyOpenRepository racing = mock(AskReadyOpenRepository.class);
        when(racing.increment(UK_DAY, "BEST_NEXT", "PRO_USER")).thenReturn(0, 1);
        doThrow(new DataIntegrityViolationException("duplicate")).when(racing)
                .insertFirst(UK_DAY, "BEST_NEXT", "PRO_USER");

        new AskReadyOpenStore(racing, LATE_JUNE).record(ReadyQuestion.BEST_NEXT, PRO);

        verify(racing, times(2)).increment(UK_DAY, "BEST_NEXT", "PRO_USER");
        verify(racing).insertFirst(UK_DAY, "BEST_NEXT", "PRO_USER");
        verifyNoMoreInteractions(racing);
    }

    @Test
    @DisplayName("a count that cannot be written is swallowed: nothing is thrown at the reader")
    void failureIsSwallowed() {
        AskReadyOpenRepository down = mock(AskReadyOpenRepository.class);
        when(down.increment(UK_DAY, "BEST_NEXT", "PRO_USER")).thenThrow(new DataAccessResourceFailureException("down"));

        assertThatCode(() -> new AskReadyOpenStore(down, LATE_JUNE).record(ReadyQuestion.BEST_NEXT, PRO))
                .doesNotThrowAnyException();
    }

    @Test
    @DisplayName("a violation that leaves no row to raise is logged and swallowed, not retried")
    void unexplainedViolationIsSwallowed() {
        AskReadyOpenRepository odd = mock(AskReadyOpenRepository.class);
        when(odd.increment(UK_DAY, "BEST_NEXT", "PRO_USER")).thenReturn(0);
        doThrow(new DataIntegrityViolationException("check")).when(odd).insertFirst(UK_DAY, "BEST_NEXT", "PRO_USER");

        assertThatCode(() -> new AskReadyOpenStore(odd, LATE_JUNE).record(ReadyQuestion.BEST_NEXT, PRO))
                .doesNotThrowAnyException();
        verify(odd, times(2)).increment(UK_DAY, "BEST_NEXT", "PRO_USER");
    }
}
