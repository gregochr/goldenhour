package com.gregochr.goldenhour.entity;

import com.gregochr.goldenhour.model.LowCloudBlendRecord;
import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;

/**
 * The low-cloud blend columns of a forecast evaluation (V258, V260 and V261,
 * low-cloud-blend-rescue-plan.md §4, low-cloud-blend-all-days-plan.md §3):
 * never prompted and never served. Read back only to tell a blend row from one on today's figures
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

    /** Whether the slot would have been rescued; null two and three days ahead. */
    @Column(name = "blend_rescue")
    private Boolean rescue;

    /** The blended cone three hours before the event. */
    @Column(name = "blend_trend_t3_low_cloud")
    private Integer blendTrendThreeHoursBefore;

    /** The blended cone two hours before the event. */
    @Column(name = "blend_trend_t2_low_cloud")
    private Integer blendTrendTwoHoursBefore;

    /** The blended cone one hour before the event. */
    @Column(name = "blend_trend_t1_low_cloud")
    private Integer blendTrendOneHourBefore;

    /** The blended upwind point now. */
    @Column(name = "blend_upwind_now_low_cloud")
    private Integer blendUpwindNow;

    /** The blended upwind point at the event. */
    @Column(name = "blend_upwind_event_low_cloud")
    private Integer blendUpwindAtEvent;

    /** Today's far-point (226 km) low cloud, before any swap (V261). */
    @Column(name = "met_far_solar_low_cloud")
    private Integer metFarSolarLowCloud;

    /** Whether the row's sun-side readings are the blend's (V261); null on older rows. */
    @Column(name = "blend_used")
    private Boolean used;

    /**
     * Maps the in-memory record to its columns.
     *
     * @param record the record, or {@code null}
     * @return the embeddable, or {@code null} for a {@code null} record
     */
    public static LowCloudBlendDetails from(LowCloudBlendRecord record) {
        if (record == null) {
            return null;
        }
        LowCloudBlendRecord.Approach approach = record.approach();
        return new LowCloudBlendDetails(record.metSolarLowCloud(), record.blendSolarLowCloud(),
                record.blendFarSolarLowCloud(), record.rescue(), approach.trendThreeHoursBefore(),
                approach.trendTwoHoursBefore(), approach.trendOneHourBefore(), approach.upwindNow(),
                approach.upwindAtEvent(), record.metFarSolarLowCloud(), record.used());
    }
}
