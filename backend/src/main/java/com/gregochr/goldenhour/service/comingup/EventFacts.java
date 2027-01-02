package com.gregochr.goldenhour.service.comingup;

import com.gregochr.goldenhour.model.AlmanacEvent;
import com.gregochr.goldenhour.model.comingup.ComingUpFact;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;

/**
 * What the "Coming up" classes all read from an {@link AlmanacEvent}: the event types, its dates, the
 * date labels and the few rows and meta edits shared between them.
 *
 * <p>The type-string constants duplicate literals owned by the {@code AlmanacSource}
 * implementations (their own constants are package-private to a sibling package, and the plan's
 * sources stay untouched).
 */
final class EventFacts {

    static final String TYPE_SPRING_TIDE = "spring-tide";
    static final String TYPE_KING_TIDE = "king-tide";
    static final String TYPE_METEOR = "meteor";
    static final String TYPE_SUPERMOON = "supermoon";
    static final String TYPE_EQUINOX = "equinox";
    static final String TYPE_SOLSTICE = "solstice";
    static final String TYPE_NLC_SEASON = "nlc-season";
    static final String TYPE_ECLIPSE = "eclipse";
    static final String TYPE_LUNAR_ECLIPSE = "lunar-eclipse";
    static final String TYPE_SEASON = "season";

    static final DateTimeFormatter DATE_LABEL = DateTimeFormatter.ofPattern("d MMM", Locale.UK);
    static final DateTimeFormatter DAY_LABEL = DateTimeFormatter.ofPattern("EEE d", Locale.UK);

    private EventFacts() {
    }

    /** Whether {@code type} is a tide run, spring or king. */
    static boolean isTideRun(String type) {
        return TYPE_SPRING_TIDE.equals(type) || TYPE_KING_TIDE.equals(type);
    }

    /** Whether a meteor event is a minor shower, which scores lower and never takes first-of-type. */
    static boolean isMinorMeteor(AlmanacEvent event) {
        return "true".equals(event.meta().get("minor"));
    }

    /**
     * A fact row naming the entry's regional scope — only where the read is genuinely regional
     * (plan §5's scope rule). None of the seven {@code AlmanacSource}s populate {@code regions} yet,
     * so this is dead in production today and exercised only by a direct fixture; it exists so a
     * future regional read has somewhere to plug in without a schema change.
     */
    static Optional<ComingUpFact> regionScopeFact(AlmanacEvent event) {
        if (event.regions().isEmpty()) {
            return Optional.empty();
        }
        return Optional.of(new ComingUpFact(List.of(
                new ComingUpFact.Segment("applies to ", "base"),
                new ComingUpFact.Segment(String.join(", ", event.regions()), "strong"))));
    }

    /**
     * Non-breaking spaces inside one segment of a facts label, so a phone wraps the line only
     * around the {@code " · "} separators and the en dash, never inside a figure or a date.
     */
    static String nb(String segment) {
        return segment.replace(' ', ' ');
    }

    static List<LocalDate> datesOf(AlmanacEvent event) {
        List<LocalDate> dates = new ArrayList<>();
        for (LocalDate date = event.startDate(); !date.isAfter(event.endDate());
                date = date.plusDays(1)) {
            dates.add(date);
        }
        return dates;
    }

    /** The date a meta value names, or null when absent or unparseable — never a fallback date. */
    static LocalDate parseDate(String value) {
        if (value == null) {
            return null;
        }
        try {
            return LocalDate.parse(value);
        } catch (java.time.format.DateTimeParseException e) {
            return null;
        }
    }

    static LocalDate peakDateOf(AlmanacEvent event) {
        String date = event.meta().get("peakDate");
        if (date == null) {
            date = event.meta().get("figuresFrom");
        }
        if (date == null) {
            return event.startDate();
        }
        try {
            return LocalDate.parse(date);
        } catch (java.time.format.DateTimeParseException e) {
            return event.startDate();
        }
    }

    /**
     * {@code meta} with the given keys removed (plan §5: "drop the promoted keys from meta in the
     * same commit") — every key here is one an enricher re-expressed as a typed field or a fact row
     * verbatim, so leaving it in {@code meta} would serve the same information twice.
     *
     * @param meta the source event's meta map
     * @param keys keys to drop; a key absent from {@code meta} is a harmless no-op
     * @return a new map, or {@code meta} unchanged when it was already empty
     */
    static Map<String, String> withoutKeys(Map<String, String> meta, String... keys) {
        if (meta.isEmpty()) {
            return meta;
        }
        Map<String, String> result = new LinkedHashMap<>(meta);
        for (String key : keys) {
            result.remove(key);
        }
        return result;
    }
}
