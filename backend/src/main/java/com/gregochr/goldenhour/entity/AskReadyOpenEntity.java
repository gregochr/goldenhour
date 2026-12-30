package com.gregochr.goldenhour.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.LocalDate;

/**
 * How often one Ready question's answer was opened by one reader role on one UK civil day (V245). No
 * user is recorded.
 *
 * <p>Never changed by loading, setting and saving: every column is {@code updatable = false} and there
 * is no setter. A row is created by {@code AskReadyOpenRepository}'s native insert and its count is
 * raised only by that repository's atomic update, so two presses can never overwrite each other.
 */
@Entity
@Table(name = "ask_ready_open",
        uniqueConstraints = @UniqueConstraint(name = "uq_ask_ready_open_day_question_role",
                columnNames = {"opened_on", "question", "reader_role"}))
@Getter
@NoArgsConstructor
public class AskReadyOpenEntity {

    /** Database primary key. */
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** The Europe/London civil date the opens were counted on. */
    @Column(name = "opened_on", nullable = false, updatable = false)
    private LocalDate openedOn;

    /** The {@code ReadyQuestion} name. */
    @Column(name = "question", nullable = false, length = 40, updatable = false)
    private String question;

    /** {@code ADMIN} or {@code PRO_USER}. */
    @Column(name = "reader_role", nullable = false, length = 20, updatable = false)
    private String readerRole;

    /** Opens counted on the day. */
    @Column(name = "opens", nullable = false, updatable = false)
    private int opens;
}
