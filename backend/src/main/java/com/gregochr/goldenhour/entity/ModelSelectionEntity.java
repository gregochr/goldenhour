package com.gregochr.goldenhour.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.LocalDateTime;

/**
 * Stores the active evaluation model for a specific run type.
 * One row per configurable run type (see {@code ModelSelectionService}).
 */
@Entity
@Table(name = "model_selection")
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ModelSelectionEntity {

    /** Surrogate primary key. */
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** Currently active evaluation model (HAIKU, SONNET, or OPUS). */
    @Enumerated(EnumType.STRING)
    @Column(name = "active_model", nullable = false, length = 10)
    private EvaluationModel activeModel;

    /**
     * The model this run type was set to before its latest change, or null when not known. Display only (the Sky
     * Eval chart); nothing runs on it.
     */
    @Enumerated(EnumType.STRING)
    @Column(name = "previous_model", length = 10)
    private EvaluationModel previousModel;

    /** Which run type this configuration applies to. */
    @Enumerated(EnumType.STRING)
    @Column(name = "run_type", nullable = false, length = 20)
    private RunType runType;

    /** UTC timestamp when this selection was last updated. */
    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;
}
