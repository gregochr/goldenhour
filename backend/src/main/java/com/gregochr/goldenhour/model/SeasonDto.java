package com.gregochr.goldenhour.model;

import java.util.List;

/**
 * One season as served by {@code GET /api/seasons}: shared, with no personal data.
 *
 * @param code     the season's code
 * @param label    its name
 * @param icon     a key from the shipped icon set
 * @param when     the usual dates in words, e.g. "Mid-August to mid-September"
 * @param reported the current report in words, or null
 * @param windows  the dates it is on, this year and next (and last year's while a report has it still on), with any report applied
 */
public record SeasonDto(String code, String label, String icon, String when, String reported,
        List<SeasonWindow> windows) {
}
