package com.gregochr.goldenhour.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;

/**
 * One change of a low-cloud blend setting (V262, low-cloud-blend-switches-plan.md). Append-only: the setting
 * in force for a scope is the row with the highest id, and a scope with no row is
 * {@link LowCloudBlendSetting#OFF}.
 */
@Entity
@Table(name = "low_cloud_blend_change")
@Getter
@Setter
@NoArgsConstructor
public class LowCloudBlendChangeEntity {

    /** Primary key; orders the changes. */
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** The days the setting governs. */
    @Enumerated(EnumType.STRING)
    @Column(name = "scope", nullable = false, length = 10)
    private LowCloudBlendScope scope;

    /** What it was set to. */
    @Enumerated(EnumType.STRING)
    @Column(name = "setting", nullable = false, length = 30)
    private LowCloudBlendSetting setting;

    /** When it was saved. */
    @Column(name = "changed_at", nullable = false)
    private Instant changedAt;

    /** The username of who saved it; null only for a hand-written row. */
    @Column(name = "changed_by", length = 50)
    private String changedBy;
}
