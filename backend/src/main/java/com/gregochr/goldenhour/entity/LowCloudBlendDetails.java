package com.gregochr.goldenhour.entity;

import com.gregochr.goldenhour.model.LowCloudBlendRecord;
import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;

/**
 * The low-cloud blend columns of a forecast evaluation (V258, low-cloud-blend-rescue-plan.md §4):
 * never prompted and never served. Read back only to tell a rescued row from one on today's figures
 * ({@link LowCloudBlendRecord#usedBlend}). All columns are null when the blend was not recorded, in which case
 * Hibernate materialises the embeddable as {@code null}.
 */
@Embeddable
@Getter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class LowCloudBlendDetails {

    /** Today's solar-horizon cone low cloud, before any swap. */
    @Column(name = "met_solar_low_cloud")
    private Integer metSolarLowCloud;

    /** The blended cone after its table. */
    @Column(name = "blend_solar_low_cloud")
    private Integer blendSolarLowCloud;

    /** The blended far point after its table. */
    @Column(name = "blend_far_solar_low_cloud")
    private Integer blendFarSolarLowCloud;

    /** Whether the slot would have been rescued. */
    @Column(name = "blend_rescue")
    private Boolean rescue;

    /**
     * Maps the in-memory record to its columns.
     *
     * @param record the record, or {@code null}
     * @return the embeddable, or {@code null} for a {@code null} record
     */
    public static LowCloudBlendDetails from(LowCloudBlendRecord record) {
        return record == null ? null : new LowCloudBlendDetails(record.metSolarLowCloud(),
                record.blendSolarLowCloud(), record.blendFarSolarLowCloud(), record.rescue());
    }
}
