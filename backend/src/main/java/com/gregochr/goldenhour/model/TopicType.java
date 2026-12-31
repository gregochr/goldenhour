package com.gregochr.goldenhour.model;

import java.util.Arrays;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Every hot-topic kind and what the app knows about it. {@code HotTopic.type} stays a string on the wire and in
 * saved briefings; {@link #of} reads it back, and a string with no entry here (old saved JSON) has no family, is
 * not the night's, ranks last and gets no event or glance.
 *
 * <p>⚠️ <b>The order of the constants is the rarity ranking, rarest first</b> (served as {@code rarityRank}; the
 * tie-break for which coincidence takes the Plan tab's full-width strip). It is a product decision: the expected
 * number of nights a year on which the <em>kind</em> can fire at all, not tonight's conditions, which is why it is
 * not {@code HotTopic.priority}. Insert a new kind where it belongs.
 *
 * <p>⚠️ A kind that is not a tide needs an {@link Anchor} naming an event, or it is dropped from every Plan card
 * ({@code PlanWindowProjector.keysFor}), which is how storm surge vanished in August 2026.
 *
 * <p>The frontend keeps its own icons and colours; {@code topicTypeMirror.test.js} reads this file, so keep each
 * constant on a line of its own, starting with four spaces and its name.
 */
public enum TopicType {

    /** A twice-a-century event over the British Isles, so it alone clears {@link #SOLO_PROMOTION_RANK}. */
    ECLIPSE(Group.OWN_DAY, Anchor.DETECTOR, Roster.ANY, Source.CALENDAR, Chip.FIRST_FACT),
    /** The mean UK-visible gap is about 900 days (lunar-eclipse-plan.md §2.1). */
    LUNAR_ECLIPSE(Group.OWN_NIGHT, Anchor.DETECTOR, Roster.ANY, Source.CALENDAR, Chip.FIRST_FACT),
    /** Anchored NIGHT, so it is the night's. */
    SUPERMOON(Group.OWN_NIGHT, Anchor.NIGHT, Roster.COASTAL, Source.CALENDAR, Chip.OWN),
    /** Equinox alignment. */
    EQUINOX(Group.OWN_DAY, Anchor.SUNRISE, Roster.ANY, Source.CALENDAR, Chip.FIRST_FACT),
    /** Lunar only: a perigean spring tide. */
    KING_TIDE(Group.OWN_DAY, Anchor.TIDE, Roster.COASTAL, Source.CALENDAR, Chip.OWN),
    /** Aurora. */
    AURORA(Group.OWN_NIGHT, Anchor.NIGHT, Roster.DARK_SKY, Source.WEATHER, Chip.FIRST_FACT),
    /** Meteor shower. */
    METEOR(Group.OWN_NIGHT, Anchor.NIGHT, Roster.DARK_SKY, Source.CALENDAR, Chip.FIRST_FACT),
    /** Storm surge. */
    STORM_SURGE(Group.OWN_DAY, Anchor.DETECTOR, Roster.ANY, Source.WEATHER, Chip.OWN),
    /** Cloud inversion. */
    INVERSION(Group.OWN_DAY, Anchor.SUNRISE, Roster.ANY, Source.WEATHER, Chip.OWN),
    /** Snow on the fells. */
    SNOW_TOPS(Group.SNOW, Anchor.SUNRISE, Roster.ANY, Source.WEATHER, Chip.FIRST_FACT),
    /** Says snow on the same day as the others, so it joins them rather than the mist family. */
    SNOW_MIST(Group.SNOW, Anchor.SUNRISE, Roster.ANY, Source.WEATHER, Chip.FIRST_FACT),
    /** Snow lying. */
    SNOW_FRESH(Group.SNOW, Anchor.DETECTOR_OR_SUNRISE, Roster.ANY, Source.WEATHER, Chip.FIRST_FACT),
    /** Snow still to fall: as lying snow but less certain, so just behind it. */
    SNOW_POSSIBLE(Group.SNOW, Anchor.DETECTOR_OR_SUNRISE, Roster.ANY, Source.WEATHER, Chip.FIRST_FACT),
    /** Elevated dust. */
    DUST(Group.OWN_DAY, Anchor.SUNSET, Roster.ANY, Source.WEATHER, Chip.OWN),
    /** No strategy emits it (simulation only), so it has no anchor. */
    CLEARANCE(Group.OWN_DAY, Anchor.NONE, Roster.ANY, Source.WEATHER, Chip.FIRST_FACT),
    /** Bluebell conditions. */
    BLUEBELL(Group.OWN_DAY, Anchor.SUNRISE, Roster.BLUEBELL, Source.CALENDAR, Chip.FIRST_FACT),
    /** Noctilucent cloud. */
    NLC(Group.OWN_NIGHT, Anchor.NIGHT, Roster.DARK_SKY, Source.WEATHER, Chip.FIRST_FACT),
    /** Spring tide: around every new and full moon, roughly a third of the calendar. */
    SPRING_TIDE(Group.OWN_DAY, Anchor.TIDE, Roster.COASTAL, Source.CALENDAR, Chip.OWN),
    /** A strict subset of valley mist, so it must outrank it. */
    FROST_MIST(Group.MIST, Anchor.DETECTOR_OR_SUNRISE, Roster.ANY, Source.WEATHER, Chip.OWN),
    /** Valley mist at a flagged site. */
    MIST(Group.MIST, Anchor.DETECTOR_OR_SUNRISE, Roster.ANY, Source.WEATHER, Chip.OWN),
    /** About 12 mornings a year per east-coast site, as common as valley mist. */
    SEA_MIST(Group.MIST, Anchor.DETECTOR_OR_SUNRISE, Roster.ANY, Source.WEATHER, Chip.OWN);

    /** Rank of a string with no entry: last, so an unknown kind cannot outrank a known one. */
    public static final int UNKNOWN_RANK = Integer.MAX_VALUE;

    /**
     * The rank at or below which a kind takes the promoted strip on its own. A strip that appeared for every
     * supermoon would stop being the pane's lede. Served to the client.
     */
    public static final int SOLO_PROMOTION_RANK = 1;

    private static final Map<String, TopicType> BY_NAME = Arrays.stream(values())
            .collect(Collectors.toUnmodifiableMap(TopicType::name, Function.identity()));

    private final Group group;
    private final Anchor anchor;
    private final Roster roster;
    private final Source source;
    private final Chip chip;

    TopicType(Group group, Anchor anchor, Roster roster, Source source, Chip chip) {
        this.group = group;
        this.anchor = anchor;
        this.roster = roster;
        this.source = source;
        this.chip = chip;
    }

    /**
     * The kind a topic's type string names.
     *
     * @param type the {@code HotTopic.type} string, or null
     * @return the kind, or empty when the string has no entry
     */
    public static Optional<TopicType> of(String type) {
        return type == null ? Optional.empty() : Optional.ofNullable(BY_NAME.get(type));
    }

    /**
     * Whether a type string names a tide kind: a fact about the day's water rather than one window.
     *
     * @param type the type string, or null
     * @return true for the spring and king tides
     */
    public static boolean isTide(String type) {
        return of(type).map(t -> t.anchor == Anchor.TIDE).orElse(false);
    }

    /**
     * The rarity rank of a type string; 1 is rarest.
     *
     * @param type the type string, or null
     * @return the rank, or {@link #UNKNOWN_RANK}
     */
    public static int rankOf(String type) {
        return of(type).map(t -> t.ordinal() + 1).orElse(UNKNOWN_RANK);
    }

    /**
     * Whether a type string names this kind.
     *
     * @param type the type string, or null
     * @return true on a match
     */
    public boolean is(String type) {
        return name().equals(type);
    }

    /**
     * Whether a topic of this kind is listed under its date's night. A lunar eclipse stamped {@code SUNRISE}
     * peaks in that date's own small hours, so it stays with the day.
     *
     * @param eventType the topic's {@code eventType}, or null
     * @return true when the topic is listed with the night
     */
    public boolean isNightFor(String eventType) {
        return group.night && !(this == LUNAR_ECLIPSE && "SUNRISE".equals(eventType));
    }

    /**
     * The family this kind is said with on This week.
     *
     * @return the group
     */
    public Group group() {
        return group;
    }

    /**
     * Which solar event a topic of this kind is about.
     *
     * @return the anchoring rule
     */
    public Anchor anchor() {
        return anchor;
    }

    /**
     * Which places a topic of this kind opens to on the map.
     *
     * @return the roster rule
     */
    public Roster roster() {
        return roster;
    }

    /**
     * Whether this kind is only knowable once it is in the forecast (the glance's WX mark).
     *
     * @return true when weather-driven
     */
    public boolean isWeather() {
        return source == Source.WEATHER;
    }

    /**
     * Whether the Coming up chip prints this kind's first served fact value.
     *
     * @return true when it does
     */
    public boolean showsFirstFact() {
        return chip == Chip.FIRST_FACT;
    }

    /** What is said as one line on a day, and whether it is the night's. A kind of its own has no key. */
    public enum Group {
        /** The snow kinds. */
        SNOW("SNOW", "Snow", false),
        /** The mist kinds. */
        MIST("MIST", "Mist", false),
        /** Its own line, under the day. */
        OWN_DAY(null, null, false),
        /** Its own line, under tonight. */
        OWN_NIGHT(null, null, true);

        private final String key;
        private final String label;
        private final boolean night;

        Group(String key, String label, boolean night) {
            this.key = key;
            this.label = label;
            this.night = night;
        }

        /**
         * The family key served as {@code family}.
         *
         * @return the key, or null
         */
        public String key() {
            return key;
        }

        /**
         * The family's printed name.
         *
         * @return the label, or null
         */
        public String label() {
            return label;
        }
    }

    /** How a topic gets its {@code eventType}. A tide follows its own alignment and badges both of a day's windows. */
    public enum Anchor {
        /** Always a sunrise. */
        SUNRISE("SUNRISE", false),
        /** Always a sunset. */
        SUNSET("SUNSET", false),
        /** From civil dusk. */
        NIGHT(HotTopic.EVENT_NIGHT, false),
        /** The detector names the event; the enricher adds the clock time if it is missing. */
        DETECTOR(null, true),
        /** As {@link #DETECTOR}, with sunrise for a topic that carries none (the simulation). */
        DETECTOR_OR_SUNRISE("SUNRISE", true),
        /** Resolved from the tide's alignment with the light. */
        TIDE(null, false),
        /** Lands on no window. */
        NONE(null, false);

        private final String fixedEvent;
        private final boolean stamped;

        Anchor(String fixedEvent, boolean stamped) {
            this.fixedEvent = fixedEvent;
            this.stamped = stamped;
        }

        /**
         * The event a topic with none is given.
         *
         * @return SUNRISE, SUNSET, NIGHT or null
         */
        public String fixedEvent() {
            return fixedEvent;
        }

        /**
         * Whether the detector stamps the event itself.
         *
         * @return true when it does
         */
        public boolean isStampedByDetector() {
            return stamped;
        }
    }

    /** The kind of place a topic is about. */
    public enum Roster {
        /** Any enabled location. */
        ANY,
        /** Coastal locations. */
        COASTAL,
        /** Bortle-classified locations. */
        DARK_SKY,
        /** Bluebell sites. */
        BLUEBELL
    }

    /** Where a kind is known from. */
    public enum Source {
        /** The forecast. */
        WEATHER,
        /** The calendar, the tide tables or a catalogue. */
        CALENDAR
    }

    /** What the Coming up chip prints. */
    public enum Chip {
        /** The first served fact value. */
        FIRST_FACT,
        /** Its own line, built by the decorator or the strategy. */
        OWN
    }
}
