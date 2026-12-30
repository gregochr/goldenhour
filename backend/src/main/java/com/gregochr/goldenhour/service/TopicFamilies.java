package com.gregochr.goldenhour.service;

import java.util.Map;
import java.util.Set;

/**
 * Which hot-topic kinds are said together on This week, and which belong to a night rather than a day. The sibling
 * of {@link TopicRarity}; served on each topic as {@code family}, {@code familyLabel} and {@code night}, so the
 * client keeps no table of its own.
 *
 * <p>A family is one line on a day, however many kinds of it there are. A kind with no family is its own line. A
 * night topic is listed under "tonight" rather than under its date's daylight.
 */
public final class TopicFamilies {

    private static final String SUNRISE = "SUNRISE";
    private static final String LUNAR_ECLIPSE = "LUNAR_ECLIPSE";

    private static final Kind SNOW = new Kind("SNOW", "Snow", false);
    private static final Kind MIST = new Kind("MIST", "Mist", false);
    private static final Kind OWN_DAY = new Kind(null, null, false);
    private static final Kind OWN_NIGHT = new Kind(null, null, true);

    /** Every emitted type has an entry; a test requires it. */
    private static final Map<String, Kind> KIND_BY_TYPE = Map.ofEntries(
            Map.entry("SNOW_FRESH", SNOW),
            Map.entry("SNOW_POSSIBLE", SNOW),
            Map.entry("SNOW_TOPS", SNOW),
            // Says snow on the same day as the others, so it joins them rather than the mist family.
            Map.entry("SNOW_MIST", SNOW),
            Map.entry("MIST", MIST),
            Map.entry("FROST_MIST", MIST),
            Map.entry("SEA_MIST", MIST),
            Map.entry("AURORA", OWN_NIGHT),
            Map.entry("NLC", OWN_NIGHT),
            Map.entry("METEOR", OWN_NIGHT),
            Map.entry(LUNAR_ECLIPSE, OWN_NIGHT),
            // HotTopicEventEnricher anchors it NIGHT, so the app already treats it as the night's.
            Map.entry("SUPERMOON", OWN_NIGHT),
            Map.entry("ECLIPSE", OWN_DAY),
            Map.entry("EQUINOX", OWN_DAY),
            Map.entry("KING_TIDE", OWN_DAY),
            Map.entry("SPRING_TIDE", OWN_DAY),
            Map.entry("STORM_SURGE", OWN_DAY),
            Map.entry("INVERSION", OWN_DAY),
            Map.entry("DUST", OWN_DAY),
            Map.entry("CLEARANCE", OWN_DAY),
            Map.entry("BLUEBELL", OWN_DAY));

    private TopicFamilies() {
    }

    /**
     * The family a hot-topic kind is grouped under.
     *
     * @param type the {@code HotTopic.type} string, or null
     * @return the family key, or null when the kind stands on its own
     */
    public static String familyOf(String type) {
        return kindOf(type).family();
    }

    /**
     * The family's name as printed.
     *
     * @param type the {@code HotTopic.type} string, or null
     * @return the label, or null when the kind stands on its own
     */
    public static String familyLabelOf(String type) {
        return kindOf(type).label();
    }

    /**
     * Whether a topic belongs to its date's night. A lunar eclipse stamped {@code SUNRISE} peaks in that date's
     * own small hours, so "that night" would name the wrong one and it stays with the day.
     *
     * @param type      the {@code HotTopic.type} string, or null
     * @param eventType the topic's {@code eventType}, or null
     * @return true when the topic is listed with the night
     */
    public static boolean isNight(String type, String eventType) {
        return kindOf(type).night() && !(LUNAR_ECLIPSE.equals(type) && SUNRISE.equals(eventType));
    }

    /**
     * The kinds with an explicit entry, for the test that pins the vocabulary.
     *
     * @return an unmodifiable view of the listed kinds
     */
    public static Set<String> listedTypes() {
        return KIND_BY_TYPE.keySet();
    }

    private static Kind kindOf(String type) {
        return type == null ? OWN_DAY : KIND_BY_TYPE.getOrDefault(type, OWN_DAY);
    }

    private record Kind(String family, String label, boolean night) {
    }
}
