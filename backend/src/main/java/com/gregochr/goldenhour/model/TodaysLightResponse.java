package com.gregochr.goldenhour.model;

/**
 * Today's light at the caller's home or at an away origin, as the masthead draws it.
 *
 * <p>Four <em>display</em> times, already formatted, and the label that says whose light it is.
 * The gradient rule that once drew the day from stops is gone (Fell F5c): the header states the
 * sunrise and sunset, and the blue-hour edges are the phone popover's. The always-empty {@code stops} list the wire
 * carried for one release is gone too (Fell F5d).
 *
 * <p><b>All clock times are formatted on the backend</b>, in {@code Europe/London}: the UK civil
 * day is one rule in one place, the same reason the tide run's chart formats its times here.
 *
 * @param label       the mandatory location label, e.g. {@code Home · NE66 1NG}. Never null
 * @param shortLabel  the same label reduced to what fits a phone, e.g. {@code NE66 1NG}
 * @param civilDawn   start of the morning blue hour, {@code HH:mm}
 * @param sunrise     sunrise, {@code HH:mm}
 * @param sunset      sunset, {@code HH:mm}
 * @param civilDusk   end of the evening blue hour, {@code HH:mm}
 */
public record TodaysLightResponse(
        String label,
        String shortLabel,
        String civilDawn,
        String sunrise,
        String sunset,
        String civilDusk) {
}
