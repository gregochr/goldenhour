package com.gregochr.goldenhour.model;

import java.time.LocalDate;
import java.time.LocalDateTime;

/**
 * One night on {@code GET /api/nights}.
 *
 * @param date       the date the night's dusk falls on
 * @param nightStart nautical dusk the dark-sky rows were scored over, UTC (naive), or null when no dark-sky row
 * @param nightEnd   nautical dawn closing that window, UTC (naive), or null
 * @param nightEvent the one event that names the night, or null
 * @param darkSky    the dark-sky answer, never null
 * @param aurora     the aurora answer, or null without a qualifying stored night or live alert, and always null
 *                   for a LITE reader
 */
public record NightSummary(LocalDate date, LocalDateTime nightStart, LocalDateTime nightEnd,
        NightEvent nightEvent, NightDarkSky darkSky, NightAurora aurora) {
}
