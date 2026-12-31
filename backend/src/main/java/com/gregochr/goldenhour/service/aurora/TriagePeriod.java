package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.model.TonightWindow;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;

/**
 * The stretch of one night whose cloud an aurora triage judges, in whole UTC hours.
 *
 * <p>The start is one of two kinds, and each has its own factory: a period that
 * <b>starts at dusk</b> ({@link #fromDusk}) takes the whole hours from dusk onwards, so a 17:07 dusk
 * starts at 18:00 (a dusk exactly on the hour is included); a period that <b>starts now, inside the
 * night</b> ({@link #fromNow}) also takes the hour already running. In both, the end is exclusive:
 * an hour starting at dawn is not read. If that leaves no hour, the hour containing the start is read.
 *
 * @param from                when the period starts
 * @param to                  when it ends (exclusive)
 * @param includesRunningHour whether the hour containing {@code from} is read
 */
public record TriagePeriod(Instant from, Instant to, boolean includesRunningHour) {

    /**
     * The hours after the running one that a real-time alert looks ahead: with the running hour,
     * seven hours in all.
     */
    static final int REALTIME_HOURS_AHEAD = 6;

    /**
     * A period opening at nautical dusk, seen from before it.
     *
     * @param dusk when the night opens
     * @param dawn when it ends (exclusive)
     * @return the whole hours from dusk to dawn
     */
    public static TriagePeriod fromDusk(Instant dusk, Instant dawn) {
        return new TriagePeriod(dusk, dawn, false);
    }

    /**
     * A period opening now, inside the night.
     *
     * @param now the moment of the triage
     * @param end when the period ends (exclusive)
     * @return the running hour and the hours after it, up to {@code end}
     */
    public static TriagePeriod fromNow(Instant now, Instant end) {
        return new TriagePeriod(now, end, true);
    }

    /**
     * What is left of a night: from dusk if it has not opened, otherwise from now, to dawn.
     *
     * @param now   the moment of the triage
     * @param night the current or next dark window
     * @return the period from the later of {@code now} and dusk, to dawn
     */
    public static TriagePeriod restOfNight(Instant now, TonightWindow night) {
        Instant dusk = night.dusk().toInstant();
        Instant dawn = night.dawn().toInstant();
        return now.isBefore(dusk) ? fromDusk(dusk, dawn) : fromNow(now, dawn);
    }

    /**
     * The hours a real-time alert acts on: the running hour and the next
     * {@value #REALTIME_HOURS_AHEAD}, cut off at dawn.
     *
     * @param now  the moment of the triage, inside the night
     * @param dawn when the night ends
     * @return that period
     */
    public static TriagePeriod comingHours(Instant now, Instant dawn) {
        Instant horizon = now.truncatedTo(ChronoUnit.HOURS).plus(Duration.ofHours(REALTIME_HOURS_AHEAD + 1L));
        return fromNow(now, horizon.isBefore(dawn) ? horizon : dawn);
    }

    /**
     * The start of each UTC hour to read, in order; never empty.
     *
     * @return the hours in the period
     */
    public List<Instant> hours() {
        Instant running = from.truncatedTo(ChronoUnit.HOURS);
        Instant first = includesRunningHour || running.equals(from) ? running : running.plus(1, ChronoUnit.HOURS);
        List<Instant> hours = new ArrayList<>();
        for (Instant hour = first; hour.isBefore(to); hour = hour.plus(1, ChronoUnit.HOURS)) {
            hours.add(hour);
        }
        return hours.isEmpty() ? List.of(running) : List.copyOf(hours);
    }
}
