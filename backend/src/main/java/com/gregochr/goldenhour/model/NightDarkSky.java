package com.gregochr.goldenhour.model;

import java.util.List;
import java.util.Map;

/**
 * The dark-sky answer for one night.
 *
 * @param scored  whether any dark-sky row is stored for the night
 * @param verdict the night's verdict, or null when not scored
 * @param best    the first place of {@code order} (within the origin region when away), or null
 * @param byTier  the answer per drive tier in minutes, empty when not scored, with no measured drive or for LITE
 * @param order   every rated place, rating first then the tie-break
 */
public record NightDarkSky(boolean scored, DisplayVerdict verdict, NightBest best,
        Map<String, NightTier> byTier, List<Long> order) {
}
