package com.gregochr.goldenhour.service;

import java.util.Map;

/**
 * A fixed ordinal over hot-topic kinds, rarest first — the tie-break for which coincidence gets
 * promoted to the Plan tab's full-width strip when two land on the same window.
 *
 * <p><b>The ordering is a product decision, not a fact in the tree.</b> The basis is the expected
 * number of nights per year on which a <em>kind</em> can fire at all — the kind, not tonight's
 * conditions. A supermoon is fixed by orbital mechanics and happens a few times a year; spring
 * tides run for two or three nights around every new and full moon, so roughly a third of the
 * calendar. Argue with the table by arguing with that sentence.
 *
 * <p><b>Why not {@code HotTopic.priority}.</b> Priority is condition-dependent for at least three
 * kinds — aurora is 1 or 2 tonight but a hard-coded 3 for tomorrow, bluebell moves between 1 and 3
 * — so a strip keyed on it would change which coincidence it promotes for reasons that have
 * nothing to do with rarity, and would do so between two serves of the same night.
 *
 * <p>The rank is <em>advice</em>: this class ranks, and nothing here enforces the one-strip rule.
 * The projection publishes the lowest rank on a window and the client decides.
 */
public final class TopicRarity {

    /**
     * Rank given to a kind with no entry below — sorts last, so a new strategy cannot silently
     * outrank an established one by being unknown.
     *
     * <p>A test asserts every kind any strategy emits has an explicit entry, so reaching this in
     * production means a kind was added without a rarity decision being taken.
     */
    public static final int UNKNOWN_RANK = Integer.MAX_VALUE;

    /**
     * The rank at or below which a kind is rare enough to take the promoted strip on its own,
     * without a second attribute to make a coincidence.
     *
     * <p>Set to 1, which is exactly one kind: an eclipse deep enough to be worth driving for
     * happens over these islands roughly twice a century. Everything at rank 2 and below is at
     * worst a few-times-a-year event, and a strip that appeared for every supermoon would stop
     * being the pane's lede and become its wallpaper.
     *
     * <p>Lives here rather than on the client because it is a statement about the rarity ordinal,
     * and the ordinal is defined here. The client reads it off the wire.
     */
    public static final int SOLO_PROMOTION_RANK = 1;

    private static final Map<String, Integer> RANK_BY_TYPE = Map.ofEntries(
            // An eclipse this deep is a twice-a-century event over the British Isles: the 2026
            // one is the closest to total since 1999, with nothing comparable until 2081. Nothing
            // else in this table is in the same order of magnitude, which is why it — and only it —
            // clears SOLO_PROMOTION_RANK.
            Map.entry("ECLIPSE", 1),
            // A lunar eclipse recurs far more often than a deep solar one (the mean UK-visible gap
            // is ~900 days against the solar eclipse's decades) but still well ahead of every other
            // kind below it — see lunar-eclipse-plan.md §2.1.
            Map.entry("LUNAR_ECLIPSE", 2),
            Map.entry("SUPERMOON", 3),
            Map.entry("EQUINOX", 4),
            Map.entry("KING_TIDE", 5),
            Map.entry("AURORA", 6),
            Map.entry("METEOR", 7),
            Map.entry("STORM_SURGE", 8),
            Map.entry("INVERSION", 9),
            Map.entry("SNOW_TOPS", 10),
            Map.entry("SNOW_MIST", 11),
            Map.entry("SNOW_FRESH", 12),
            // Snow still to fall (snow-possible-plan): the same phenomenon, less certain, so just behind.
            Map.entry("SNOW_POSSIBLE", 13),
            Map.entry("DUST", 14),
            Map.entry("CLEARANCE", 15),
            Map.entry("BLUEBELL", 16),
            Map.entry("NLC", 17),
            Map.entry("SPRING_TIDE", 18),
            // Frost & mist (frost-mist-plan): a strict subset of valley mist (sub-zero air on a LIKELY mist
            // sunrise), so it must outrank its superset. That is why this one renumbers: MIST and SEA_MIST
            // each move down a rank to make room, where earlier additions took the next free rank.
            Map.entry("FROST_MIST", 19),
            // Valley mist at a flagged site: no census yet (the MIST_CALC log starts with M1b), so
            // it takes the commonest rank.
            Map.entry("MIST", 20),
            // Sea mist (coastal-mist-plan Phase 2): about 12 mornings a year per east-coast site, so as common
            // as valley mist; it takes the next rank.
            Map.entry("SEA_MIST", 21));

    private TopicRarity() {
    }

    /**
     * The rarity rank of a hot-topic kind — 1 is rarest.
     *
     * @param type the {@code HotTopic.type} string, or null
     * @return the kind's rank, or {@link #UNKNOWN_RANK} when the kind has no entry
     */
    public static int rankOf(String type) {
        return type == null ? UNKNOWN_RANK : RANK_BY_TYPE.getOrDefault(type, UNKNOWN_RANK);
    }

    /**
     * The kinds with an explicit rank, for the test that pins the vocabulary.
     *
     * @return an unmodifiable view of the ranked kinds
     */
    public static Map<String, Integer> rankedTypes() {
        return RANK_BY_TYPE;
    }
}
