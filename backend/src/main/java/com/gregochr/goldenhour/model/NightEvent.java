package com.gregochr.goldenhour.model;

/**
 * The one event that names a night.
 *
 * @param kind    {@code AURORA}, {@code METEOR} or {@code NLC}
 * @param label   the words for the Night switch
 * @param topicId {@code type:date} of the served hot topic, or null when no topic is served
 */
public record NightEvent(Kind kind, String label, String topicId) {

    /** The kinds, in priority order. */
    public enum Kind {
        /** An aurora night. */
        AURORA,
        /** A meteor shower's peak night. */
        METEOR,
        /** A noctilucent cloud night. */
        NLC
    }
}
