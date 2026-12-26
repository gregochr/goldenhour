package com.gregochr.goldenhour.service;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/**
 * What a set of tide times can be said to cover.
 *
 * <p>A UK semi-diurnal tide turns about every six and a quarter hours, so a stretch of time is covered when
 * no two neighbouring tides across it (counting the nearest one just outside each end) are more than
 * {@link #LONGEST_GAP} apart: one missing tide leaves more than twelve.
 */
final class TideCoverage {

    /** The longest interval between neighbouring high and low waters that still counts as complete. */
    static final Duration LONGEST_GAP = Duration.ofHours(9);

    /** Two tides no further apart than this are the same one: the next turn is never so near. */
    static final Duration SAME_TIDE = Duration.ofHours(3);

    /** A stretch of time, both ends included. */
    record Span(LocalDateTime from, LocalDateTime to) {
    }

    private TideCoverage() {
    }

    /**
     * Whether the tides cover {@code from} to {@code to}.
     *
     * @param times tide times in order; those within {@link #LONGEST_GAP} outside either end should be included
     * @param from  start of the stretch
     * @param to    end of the stretch
     * @return whether no gap across the stretch is longer than {@link #LONGEST_GAP}
     */
    static boolean covers(List<LocalDateTime> times, LocalDateTime from, LocalDateTime to) {
        LocalDateTime previous = from;
        for (LocalDateTime time : times) {
            // Capped at the end: a hole after the stretch is not a hole in it.
            LocalDateTime next = time.isBefore(to) ? time : to;
            if (longer(previous, next)) {
                return false;
            }
            previous = next;
        }
        return !longer(previous, to);
    }

    /**
     * The parts of the asked window that an answer's tides really speak for, which are the only parts it may
     * replace. Each unbroken run of tides speaks from {@link #SAME_TIDE} before its first to the same after its
     * last, cut to the window.
     *
     * @param times  the answer's tide times inside the window, in any order
     * @param window the span asked for
     * @return the spans to replace, in order; none when there are no tides
     */
    static List<Span> answered(List<LocalDateTime> times, Span window) {
        List<LocalDateTime> sorted = times.stream().sorted().toList();
        List<Span> spans = new ArrayList<>();
        int start = 0;
        for (int i = 0; i < sorted.size(); i++) {
            if (i + 1 == sorted.size() || longer(sorted.get(i), sorted.get(i + 1))) {
                LocalDateTime from = sorted.get(start).minus(SAME_TIDE);
                LocalDateTime to = sorted.get(i).plus(SAME_TIDE);
                spans.add(new Span(from.isBefore(window.from()) ? window.from() : from,
                        to.isAfter(window.to()) ? window.to() : to));
                start = i + 1;
            }
        }
        return spans;
    }

    private static boolean longer(LocalDateTime earlier, LocalDateTime later) {
        return Duration.between(earlier, later).compareTo(LONGEST_GAP) > 0;
    }
}
