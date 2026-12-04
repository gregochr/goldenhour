package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.TargetType;

import java.time.LocalDate;

/**
 * The sunrise or sunset a logged call was about.
 *
 * @param date target date, or null
 * @param type target type (SUNRISE/SUNSET), or null
 */
public record TargetEvent(LocalDate date, TargetType type) {

    /** A call about no particular event. */
    public static final TargetEvent NONE = new TargetEvent(null, null);
}
