package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.repository.AskReadyOpenRepository;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.LocalDate;

/**
 * Counts how often each Ready answer is opened, one total per UK civil day, question and reader role
 * ({@code docs/engineering/ask-follow-ups-plan.md} §4). No user is recorded, and nothing here touches
 * the allowance, the rate limit or Claude.
 */
@Service
public class AskReadyOpenStore {

    private static final Logger LOG = LoggerFactory.getLogger(AskReadyOpenStore.class);

    private static final String ADMIN_AUTHORITY = "ROLE_" + UserRole.ADMIN.name();

    private final AskReadyOpenRepository repository;
    private final Clock clock;

    /**
     * Creates the store.
     *
     * @param repository the {@code ask_ready_open} table
     * @param clock      the application clock (the UK civil day)
     */
    public AskReadyOpenStore(AskReadyOpenRepository repository, Clock clock) {
        this.repository = repository;
        this.clock = clock;
    }

    /**
     * Counts one open of a question today. Never throws: the reader already has the answer, so a count
     * that fails is logged and dropped.
     *
     * @param question the Ready question that was opened
     * @param auth     the caller, already admitted as ADMIN or PRO_USER: only the role is stored
     */
    public void record(ReadyQuestion question, Authentication auth) {
        try {
            count(ForecastHorizon.today(clock), question.name(), readerRole(auth).name());
        } catch (RuntimeException e) {
            LOG.warn("[ASK] Could not count an open of {}: {}", question, e.toString());
        }
    }

    private static UserRole readerRole(Authentication auth) {
        boolean admin = auth.getAuthorities().stream().map(GrantedAuthority::getAuthority)
                .anyMatch(ADMIN_AUTHORITY::equals);
        return admin ? UserRole.ADMIN : UserRole.PRO_USER;
    }

    /**
     * Raises the day's row, creating it on the first open. The loser of two concurrent first opens gets
     * a unique violation and raises the winner's row instead; a violation that leaves no row to raise is
     * something else and is rethrown.
     */
    private void count(LocalDate day, String question, String role) {
        if (repository.increment(day, question, role) > 0) {
            return;
        }
        try {
            repository.insertFirst(day, question, role);
        } catch (DataIntegrityViolationException e) {
            if (repository.increment(day, question, role) == 0) {
                throw e;
            }
        }
    }
}
