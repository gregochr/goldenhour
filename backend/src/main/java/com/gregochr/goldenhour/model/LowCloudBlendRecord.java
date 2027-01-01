package com.gregochr.goldenhour.model;

/**
 * What the low-cloud blend said about one slot, recorded beside today's figure and never prompted
 * or served (low-cloud-blend-rescue-plan.md §4).
 *
 * @param metSolarLowCloud      today's solar-horizon cone low cloud (percent), as triage read it
 * @param blendSolarLowCloud    the blended cone after its table, or {@code null} when there was no blend
 * @param blendFarSolarLowCloud the blended far point (226 km) after its table, or {@code null}
 * @param rescue                whether the slot would have been rescued, or {@code null} when there
 *                              was no blend
 */
public record LowCloudBlendRecord(Integer metSolarLowCloud, Integer blendSolarLowCloud,
        Integer blendFarSolarLowCloud, Boolean rescue) {
}
