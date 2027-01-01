package com.gregochr.goldenhour.model;

/**
 * What the low-cloud blend said about one slot, recorded beside today's figure. The record itself is
 * never prompted or served (low-cloud-blend-rescue-plan.md §4, low-cloud-blend-all-days-plan.md §3).
 *
 * @param metSolarLowCloud      today's solar-horizon cone low cloud (percent), before any swap
 * @param blendSolarLowCloud    the blended cone after its table, or {@code null} when there was no blend
 * @param blendFarSolarLowCloud the blended far point (226 km) after its table, or {@code null}
 * @param rescue                whether the slot would have been rescued, or {@code null} when there
 *                              was no blend or the slot is two or three days ahead, which is never
 *                              rescued
 * @param approach              the blend's trend hours and upwind point, {@link Approach#NONE} when
 *                              there was no blend
 * @param metFarSolarLowCloud   today's far point (226 km) low cloud, before any swap, or {@code null}
 * @param used                  whether the slot's sun-side readings were replaced by the blend's;
 *                              {@code null} only on a record that does not say (older rows)
 */
public record LowCloudBlendRecord(Integer metSolarLowCloud, Integer blendSolarLowCloud,
        Integer blendFarSolarLowCloud, Boolean rescue, Approach approach, Integer metFarSolarLowCloud,
        Boolean used) {

    /**
     * A record with no trend hours or upwind point: the one for a slot with no blend.
     *
     * @param metSolarLowCloud      today's solar-horizon cone low cloud
     * @param blendSolarLowCloud    the blended cone, or {@code null}
     * @param blendFarSolarLowCloud the blended far point, or {@code null}
     * @param rescue                the rescue flag, or {@code null}
     */
    public LowCloudBlendRecord(Integer metSolarLowCloud, Integer blendSolarLowCloud,
            Integer blendFarSolarLowCloud, Boolean rescue) {
        this(metSolarLowCloud, blendSolarLowCloud, blendFarSolarLowCloud, rescue, Approach.NONE);
    }

    /**
     * A record that says nothing about today's far point or whether the blend was used.
     *
     * @param metSolarLowCloud      today's solar-horizon cone low cloud
     * @param blendSolarLowCloud    the blended cone, or {@code null}
     * @param blendFarSolarLowCloud the blended far point, or {@code null}
     * @param rescue                the rescue flag, or {@code null}
     * @param approach              the blend's trend hours and upwind point
     */
    public LowCloudBlendRecord(Integer metSolarLowCloud, Integer blendSolarLowCloud,
            Integer blendFarSolarLowCloud, Boolean rescue, Approach approach) {
        this(metSolarLowCloud, blendSolarLowCloud, blendFarSolarLowCloud, rescue, approach, null, null);
    }

    /**
     * This record, marked as having replaced the slot's readings.
     *
     * @return a copy with {@code used} true
     */
    public LowCloudBlendRecord markedUsed() {
        return new LowCloudBlendRecord(metSolarLowCloud, blendSolarLowCloud, blendFarSolarLowCloud, rescue,
                approach, metFarSolarLowCloud, true);
    }

    /**
     * The blend's low cloud on the approach to the event, after its table. The event hour itself is
     * not here: it is the cone.
     *
     * @param trendThreeHoursBefore the cone three hours before the event, or {@code null}
     * @param trendTwoHoursBefore   the cone two hours before, or {@code null}
     * @param trendOneHourBefore    the cone one hour before, or {@code null}
     * @param upwindNow             the upwind point now, or {@code null} when there is no blended
     *                              upwind sample
     * @param upwindAtEvent         the upwind point at the event hour, or {@code null} likewise
     */
    public record Approach(Integer trendThreeHoursBefore, Integer trendTwoHoursBefore,
            Integer trendOneHourBefore, Integer upwindNow, Integer upwindAtEvent) {

        /** No figures. */
        public static final Approach NONE = new Approach(null, null, null, null, null);

        /**
         * The approach figures of a blend.
         *
         * @param blend the blended readings
         * @return its trend hours before the event and its upwind sample
         */
        public static Approach of(BlendedCloud blend) {
            UpwindCloudSample upwind = blend.upwind();
            return new Approach(trendAt(blend.trend(), 3), trendAt(blend.trend(), 2), trendAt(blend.trend(), 1),
                    upwind == null ? null : upwind.currentLowCloudPercent(),
                    upwind == null ? null : upwind.eventLowCloudPercent());
        }

        private static Integer trendAt(SolarCloudTrend trend, int hoursBefore) {
            if (trend == null) {
                return null;
            }
            for (SolarCloudTrend.SolarCloudSlot slot : trend.slots()) {
                if (slot.hoursBeforeEvent() == hoursBefore) {
                    return slot.lowCloudPercent();
                }
            }
            return null;
        }
    }

    /**
     * Whether a slot's readings are the blend's and not today's: the one definition. The recorded flag
     * answers wherever there is one. A row written before the flag (V261) is derived as it was: the slot
     * would be rescued, and the solar-horizon figure it used differs from today's (which is always over
     * 60 for a rescue, and the blend's 60 or less; in {@code record} mode the two are equal, so
     * {@code rescue} there means "would have").
     *
     * @param used              the recorded flag, or {@code null}
     * @param rescue            the recorded rescue flag
     * @param usedSolarLowCloud the solar-horizon low cloud triage and the prompt read
     * @param metSolarLowCloud  today's figure
     * @return true when the blend's figures were used
     */
    public static boolean usedBlend(Boolean used, Boolean rescue, Integer usedSolarLowCloud,
            Integer metSolarLowCloud) {
        if (used != null) {
            return used;
        }
        return Boolean.TRUE.equals(rescue) && usedSolarLowCloud != null && metSolarLowCloud != null
                && !usedSolarLowCloud.equals(metSolarLowCloud);
    }
}
