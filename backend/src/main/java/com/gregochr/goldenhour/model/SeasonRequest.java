package com.gregochr.goldenhour.model;

import java.time.LocalDate;

/**
 * Body of {@code POST} and {@code PUT /api/admin/seasons}. A PUT replaces the label, icon, days and report, so an
 * absent {@code outOn} or {@code overOn} clears it.
 *
 * @param label    the name, required
 * @param icon     a key from the shipped icon set, required
 * @param startDay usual first day, {@code MM-dd}, required
 * @param endDay   usual last day, {@code MM-dd}, required
 * @param outOn    the day it was reported out, or null
 * @param overOn   the day it was reported over, or null
 * @param enabled  whether it is served; absent means on for a new season, unchanged for an existing one
 */
public record SeasonRequest(String label, String icon, String startDay, String endDay, LocalDate outOn,
        LocalDate overOn, Boolean enabled) {
}
