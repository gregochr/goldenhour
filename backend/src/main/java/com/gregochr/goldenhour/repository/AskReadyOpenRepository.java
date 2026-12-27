package com.gregochr.goldenhour.repository;

import com.gregochr.goldenhour.entity.AskReadyOpenEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

/**
 * Spring Data repository for {@link AskReadyOpenEntity}.
 *
 * <p>A count is raised by one {@code UPDATE} the database applies atomically; the entity is never
 * loaded, modified and saved. Each write is its own transaction, so an insert that loses a race rolls
 * back alone and the caller's next statement is unaffected.
 */
public interface AskReadyOpenRepository extends JpaRepository<AskReadyOpenEntity, Long> {

    /** One question's opens by one role over a window. */
    interface QuestionOpens {

        /**
         * The question.
         *
         * @return the {@code ReadyQuestion} name as stored
         */
        String getQuestion();

        /**
         * The role.
         *
         * @return {@code ADMIN} or {@code PRO_USER} as stored
         */
        String getReaderRole();

        /**
         * The opens.
         *
         * @return the sum over the window's days
         */
        long getOpens();
    }

    /**
     * Adds one open to a day's row.
     *
     * @param openedOn the UK civil date
     * @param question the {@code ReadyQuestion} name
     * @param readerRole {@code ADMIN} or {@code PRO_USER}
     * @return 1 when counted; 0 when there is no row yet
     */
    @Modifying
    @Transactional
    @Query("UPDATE AskReadyOpenEntity o SET o.opens = o.opens + 1 "
            + "WHERE o.openedOn = :openedOn AND o.question = :question AND o.readerRole = :readerRole")
    int increment(@Param("openedOn") LocalDate openedOn, @Param("question") String question,
            @Param("readerRole") String readerRole);

    /**
     * Creates a day's row already holding its first open. A plain {@code INSERT} (no
     * {@code ON CONFLICT}, which the local H2 database lacks): a second insert of the same
     * {@code (day, question, role)} violates {@code uq_ask_ready_open_day_question_role}, which the
     * caller reads as "the row exists now".
     *
     * @param openedOn the UK civil date
     * @param question the {@code ReadyQuestion} name
     * @param readerRole {@code ADMIN} or {@code PRO_USER}
     * @return rows inserted (1)
     */
    @Modifying
    @Transactional
    @Query(value = "INSERT INTO ask_ready_open (opened_on, question, reader_role, opens) "
            + "VALUES (:openedOn, :question, :readerRole, 1)", nativeQuery = true)
    int insertFirst(@Param("openedOn") LocalDate openedOn, @Param("question") String question,
            @Param("readerRole") String readerRole);

    /**
     * The opens of each question and role from a date on.
     *
     * @param from the first UK civil date counted
     * @return one total per question and role that has a row in the window
     */
    @Query("SELECT o.question AS question, o.readerRole AS readerRole, SUM(o.opens) AS opens "
            + "FROM AskReadyOpenEntity o WHERE o.openedOn >= :from GROUP BY o.question, o.readerRole")
    List<QuestionOpens> sumOpensSince(@Param("from") LocalDate from);

    /**
     * The first day anything was counted.
     *
     * @return the earliest {@code opened_on}, or empty when nothing has been counted
     */
    @Query("SELECT MIN(o.openedOn) FROM AskReadyOpenEntity o")
    Optional<LocalDate> firstCountedDay();
}
