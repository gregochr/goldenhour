package com.gregochr.goldenhour.model;

import java.util.List;
import java.util.Map;

/**
 * The aurora answer for one night.
 *
 * @param scored       whether any stored or live score exists for the night
 * @param cloudAssumed true when the served rating comes from a stored run made before the night became current,
 *                     which assumes half cloud; false for live ratings
 * @param verdict      the night's verdict, or null when not scored
 * @param best         the first place of {@code order} (within the origin region when away), or null
 * @param byTier       the answer per drive tier in minutes
 * @param order        every rated place, rating first then the tie-break
 */
public record NightAurora(boolean scored, boolean cloudAssumed, DisplayVerdict verdict, NightBest best,
        Map<String, NightTier> byTier, List<Long> order) {
}
