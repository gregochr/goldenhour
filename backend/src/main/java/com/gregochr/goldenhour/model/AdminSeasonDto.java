package com.gregochr.goldenhour.model;

import java.time.LocalDate;
import java.util.List;

/**
 * A season as the admin endpoints serve it: the public fields, then what Operations edits.
 *
 * @param code       the season's code
 * @param label      its name
 * @param icon       a key from the shipped icon set
 * @param when       the usual dates in words
 * @param reported   the current report in words, or null
 * @param windows    the dates it is on, this year and next
 * @param startDay   usual first day, {@code MM-dd}
 * @param endDay     usual last day, {@code MM-dd}
 * @param outOn      the day it was reported out, or null
 * @param overOn     the day it was reported over, or null
 * @param currentOutOn  {@code outOn} while it still counts, or null
 * @param currentOverOn {@code overOn} while it still counts, or null
 * @param enabled    whether it is served
 * @param placeCount how many places have it, switched-off places included
 */
public record AdminSeasonDto(String code, String label, String icon, String when, String reported,
        List<SeasonWindow> windows, String startDay, String endDay, LocalDate outOn, LocalDate overOn,
        LocalDate currentOutOn, LocalDate currentOverOn, boolean enabled, long placeCount) {
}
