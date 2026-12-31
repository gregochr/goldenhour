package com.gregochr.goldenhour.model;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.gregochr.goldenhour.service.TopicFamilies;

import java.time.LocalDate;
import java.util.List;

/**
 * A photographic topic worth highlighting regardless of forecast score.
 * Hot Topics reach the Plan tab's matrix cards, the window popup's topic
 * rows, and the Hot topics door.
 *
 * <p>Examples: bluebell conditions, spring tides, storm surge, aurora,
 * elevated dust, cloud inversion, supermoon, meteor showers.</p>
 *
 * @param type           topic type identifier, e.g. "BLUEBELL", "SPRING_TIDE", "AURORA"
 * @param label          short pill text, e.g. "Bluebell conditions"
 * @param detail         supporting detail, e.g. "Misty and still — Northumberland, Lake District"
 * @param date           which day this topic applies to
 * @param priority       lower = more important; used for ordering (ties broken by date)
 * @param filterAction   optional map filter key to apply on tap, e.g. "BLUEBELL"; may be null
 * @param regions        region names where conditions are best; may be empty
 * @param description    1–2 sentence explanation of the phenomenon for photographers; may be null
 * @param expandedDetail structured data for the expandable section of the pill; may be null
 * @param eventType      photographic event this topic is about — {@code "SUNRISE"},
 *                       {@code "SUNSET"} or {@code "NIGHT"}; may be null when the topic has no
 *                       clear solar anchor
 * @param eventTime      local clock time of that event on {@code date}, 24-hour {@code "HH:mm"};
 *                       may be null when genuinely unknown
 * @param locationNames  the specific locations that made this topic fire (elevated spots for an
 *                       inversion, coastal spots for a tide, dark-sky spots for aurora/NLC, …), so
 *                       the map overlay can open to exactly those pins; may be null when unknown
 * @param eveningWindow  NLC twilight window low in the NW after dusk (sun 6–16° below the horizon);
 *                       null for non-NLC topics or when the geometry does not exist that night
 * @param morningWindow  NLC twilight window low in the NE before dawn; null as {@code eveningWindow}
 * @param facts          enriched "science showing" fact chips for the pill's second line; may be null
 * @param note           the italic "where to look" cue rendered after the fact chips; may be null
 * @param tideRun        this day's row of a multi-day spring/king tidal run — the 24-hour tide
 *                       curve against the day's own sunrise and sunset, plus the alignment verdict.
 *                       Null for every non-tidal topic, and for a tidal day whose tide could not be
 *                       derived (that pill falls back to {@code facts})
 * @param surgeRun       this day's storm-surge curve — hourly water pushed above the predicted
 *                       astronomical tide at one representative coastal location, with the peak
 *                       stated against high water. Null for every non-surge topic, and whenever the
 *                       in-memory curve carrier is empty (the state after a restart, until the next
 *                       briefing cycle), in which case that pill falls back to {@code facts}
 * @param rarityNote     the topic's quiet recurrence line — how long until anything comparable,
 *                       with the event's own scale where that is the natural companion clause
 *                       ("nothing comparable from the UK until 2081 · 1h 49m of it"). Null for
 *                       every topic that recurs often enough not to be worth remarking on, which
 *                       is all but one. Composed on the backend, because the almanac path's rule
 *                       is that no number is parsed, compared or re-formatted on the client
 * @param safetyNote     a warning that must reach the reader on every surface raising this topic,
 *                       or null — which is every topic but one. Deliberately NOT carried in
 *                       {@code note} or in {@code facts}: both render only inside the pill's fact
 *                       row, which is blurred and dimmed for LITE users, and a blurred instruction
 *                       to fit a solar filter is worse than none at all because it reads as
 *                       information being withheld rather than information needed. Its own field so
 *                       it can be rendered outside every tier gate and every narrow-viewport drop
 * @param glance         the Coming up strip's chip for this topic: its second line (desktop and
 *                       phone), an optional PEAK/FULL badge and whether it is weather-driven. Served
 *                       so the client never composes it per type; null on a topic nothing has
 *                       decorated (including cached JSON written before the field existed)
 * @param showerName     the meteor shower's name ("Quadrantids"), on a METEOR topic only; null otherwise
 * @param liteDetail     the light-free sentence a LITE reader is served in place of {@code detail}
 *                       for a spring or king tide topic ("12 coastal locations"), or null. An
 *                       in-memory carrier, never serialised by either mapper
 *                       ({@code @JsonIgnore}): the persisted briefing JSON reloaded after a restart
 *                       has none, and {@link #forLite()} then serves no detail at all (fail closed,
 *                       tide-light-pro-plan.md section 2) rather than the Pro sentence
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record HotTopic(
        String type,
        String label,
        String detail,
        LocalDate date,
        int priority,
        String filterAction,
        List<String> regions,
        String description,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        ExpandedHotTopicDetail expandedDetail,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        String eventType,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        String eventTime,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        List<String> locationNames,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        NlcWindow eveningWindow,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        NlcWindow morningWindow,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        List<HotTopicFact> facts,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        String note,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        TideRunDay tideRun,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        SurgeRunDay surgeRun,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        String rarityNote,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        String safetyNote,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        GlanceLine glance,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        String showerName,
        @JsonIgnore
        String liteDetail) implements Comparable<HotTopic> {

    /** The served anchor of a topic whose window runs from its date's dusk to the next dawn. */
    public static final String EVENT_NIGHT = "NIGHT";

    /**
     * The civil dates this topic's windows fall on — the dates of {@code PlanWindowProjector.keysFor}'s
     * keys: a {@value #EVENT_NIGHT} topic dated D covers D and D+1 (its evening and the next
     * morning), every other dated topic covers its own date, and an undated topic covers nothing.
     *
     * <p>⚠️ <b>A date test over a topic must read this, never {@link #date()} alone.</b> The aurora
     * strategy dates its alert topic by the poller's night, which before dawn is YESTERDAY's — its
     * remaining half is this morning's sunrise, which the Plan card badges. Reading the date alone
     * left that topic out of the travel-day filter's view and out of Ask's timeline (two Codex
     * reviews of #1056). The client twin is {@code windowFirstTopics.topicCoveredDates}.
     *
     * @return the dates covered, ascending; never null
     */
    public List<LocalDate> coveredDates() {
        if (date == null) {
            return List.of();
        }
        return EVENT_NIGHT.equals(eventType) ? List.of(date, date.plusDays(1)) : List.of(date);
    }

    /**
     * The family this kind is said with on This week ({@link com.gregochr.goldenhour.service.TopicFamilies}).
     * Derived from the type rather than stored, so briefings already cached serve it without a rebuild; a stored
     * copy is ignored on read.
     *
     * @return the family key, or null when the topic stands on its own
     */
    @JsonProperty("family")
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public String family() {
        return TopicFamilies.familyOf(type);
    }

    /**
     * The family's printed name, derived as {@link #family()} is.
     *
     * @return the label, or null when the topic stands on its own
     */
    @JsonProperty("familyLabel")
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public String familyLabel() {
        return TopicFamilies.familyLabelOf(type);
    }

    /**
     * Whether this topic belongs to its date's night rather than its day, derived as {@link #family()} is.
     *
     * @return true when the topic is listed with the night
     */
    @JsonProperty("night")
    @JsonInclude(JsonInclude.Include.ALWAYS)
    public boolean night() {
        return TopicFamilies.isNight(type, eventType);
    }

    /**
     * Jackson creator, with explicit property names so that cached briefing JSON written before
     * the {@code description}, {@code expandedDetail}, {@code eventType}, {@code eventTime},
     * {@code locationNames}, {@code facts} or {@code note} fields were added deserialises
     * correctly. When a field is absent from the JSON, Jackson passes {@code null}. {@code liteDetail}
     * is never serialised, so it is absent here and defaults to {@code null}.
     */
    @JsonCreator
    public HotTopic(
            @JsonProperty("type") String type,
            @JsonProperty("label") String label,
            @JsonProperty("detail") String detail,
            @JsonProperty("date") LocalDate date,
            @JsonProperty("priority") int priority,
            @JsonProperty("filterAction") String filterAction,
            @JsonProperty("regions") List<String> regions,
            @JsonProperty("description") String description,
            @JsonProperty("expandedDetail") ExpandedHotTopicDetail expandedDetail,
            @JsonProperty("eventType") String eventType,
            @JsonProperty("eventTime") String eventTime,
            @JsonProperty("locationNames") List<String> locationNames,
            @JsonProperty("eveningWindow") NlcWindow eveningWindow,
            @JsonProperty("morningWindow") NlcWindow morningWindow,
            @JsonProperty("facts") List<HotTopicFact> facts,
            @JsonProperty("note") String note,
            @JsonProperty("tideRun") TideRunDay tideRun,
            @JsonProperty("surgeRun") SurgeRunDay surgeRun,
            @JsonProperty("rarityNote") String rarityNote,
            @JsonProperty("safetyNote") String safetyNote,
            @JsonProperty("glance") GlanceLine glance,
            @JsonProperty("showerName") String showerName) {
        this(type, label, detail, date, priority, filterAction, regions, description,
                expandedDetail, eventType, eventTime, locationNames, eveningWindow, morningWindow,
                facts, note, tideRun, surgeRun, rarityNote, safetyNote, glance, showerName, null);
    }

    /**
     * Back-compatible constructor without a shower name.
     *
     * @param type           topic type identifier
     * @param label          short pill text
     * @param detail         supporting detail
     * @param date           which day this topic applies to
     * @param priority       lower = more important
     * @param filterAction   optional map filter key; may be null
     * @param regions        region names where conditions are best
     * @param description    explanation of the phenomenon; may be null
     * @param expandedDetail structured expandable data; may be null
     * @param eventType      the photographic event type; may be null
     * @param eventTime      local clock time; may be null
     * @param locationNames  qualifying locations; may be null
     * @param eveningWindow  NLC evening window; may be null
     * @param morningWindow  NLC morning window; may be null
     * @param facts          fact chips; may be null
     * @param note           the look cue; may be null
     * @param tideRun        tidal run row; may be null
     * @param surgeRun       surge curve; may be null
     * @param rarityNote     recurrence line; may be null
     * @param safetyNote     warning; may be null
     * @param glance         Coming up chip; may be null
     */
    public HotTopic(
            String type, String label, String detail, LocalDate date, int priority, String filterAction,
            List<String> regions, String description, ExpandedHotTopicDetail expandedDetail, String eventType,
            String eventTime, List<String> locationNames, NlcWindow eveningWindow, NlcWindow morningWindow,
            List<HotTopicFact> facts, String note, TideRunDay tideRun, SurgeRunDay surgeRun, String rarityNote,
            String safetyNote, GlanceLine glance) {
        this(type, label, detail, date, priority, filterAction, regions, description,
                expandedDetail, eventType, eventTime, locationNames, eveningWindow, morningWindow,
                facts, note, tideRun, surgeRun, rarityNote, safetyNote, glance, null, null);
    }

    /**
     * Back-compatible constructor for the many callers (and tests) that predate the
     * {@code eventType} / {@code eventTime} fields. Defaults both to {@code null}; the
     * central {@link com.gregochr.goldenhour.service.HotTopicEventEnricher} fills them in
     * afterwards.
     *
     * @param type           topic type identifier
     * @param label          short pill text
     * @param detail         supporting detail
     * @param date           which day this topic applies to
     * @param priority       lower = more important
     * @param filterAction   optional map filter key; may be null
     * @param regions        region names where conditions are best
     * @param description     explanation of the phenomenon; may be null
     * @param expandedDetail structured expandable data; may be null
     */
    public HotTopic(
            String type,
            String label,
            String detail,
            LocalDate date,
            int priority,
            String filterAction,
            List<String> regions,
            String description,
            ExpandedHotTopicDetail expandedDetail) {
        this(type, label, detail, date, priority, filterAction, regions, description,
                expandedDetail, null, null, null, null, null, null, null, null, null, null, null, null, null);
    }

    /**
     * Returns a copy of this topic with the photographic event type and local event time set,
     * preserving the qualifying locations.
     *
     * @param eventType {@code "SUNRISE"}, {@code "SUNSET"} or {@code "NIGHT"}
     * @param eventTime local {@code "HH:mm"} clock time on {@link #date()}, or null
     * @return a new {@link HotTopic} with the event fields populated
     */
    public HotTopic withEvent(String eventType, String eventTime) {
        return new HotTopic(type, label, detail, date, priority, filterAction, regions,
                description, expandedDetail, eventType, eventTime, locationNames,
                eveningWindow, morningWindow, facts, note, tideRun, surgeRun, rarityNote, safetyNote,
                glance, showerName, liteDetail);
    }

    /**
     * Returns a copy of this topic carrying the specific locations that made it fire, so the map
     * overlay can open to exactly those pins.
     *
     * @param locationNames the qualifying location names for this topic's date
     * @return a new {@link HotTopic} with {@code locationNames} set
     */
    public HotTopic withLocations(List<String> locationNames) {
        return new HotTopic(type, label, detail, date, priority, filterAction, regions,
                description, expandedDetail, eventType, eventTime, locationNames,
                eveningWindow, morningWindow, facts, note, tideRun, surgeRun, rarityNote, safetyNote,
                glance, showerName, liteDetail);
    }

    /**
     * Returns a copy of this topic carrying the two NLC twilight visibility windows.
     *
     * @param eveningWindow the after-dusk NW window, or null
     * @param morningWindow the before-dawn NE window, or null
     * @return a new {@link HotTopic} with the NLC windows set
     */
    public HotTopic withNlcWindows(NlcWindow eveningWindow, NlcWindow morningWindow) {
        return new HotTopic(type, label, detail, date, priority, filterAction, regions,
                description, expandedDetail, eventType, eventTime, locationNames,
                eveningWindow, morningWindow, facts, note, tideRun, surgeRun, rarityNote, safetyNote,
                glance, showerName, liteDetail);
    }

    /**
     * Returns a copy of this topic carrying the enriched "science showing" facts and the italic
     * "where to look" note rendered on the pill's second line.
     *
     * @param facts the enriched fact chips, or null
     * @param note  the "where to look" cue, or null
     * @return a new {@link HotTopic} with the facts and note set
     */
    public HotTopic withScience(List<HotTopicFact> facts, String note) {
        return new HotTopic(type, label, detail, date, priority, filterAction, regions,
                description, expandedDetail, eventType, eventTime, locationNames,
                eveningWindow, morningWindow, facts, note, tideRun, surgeRun, rarityNote, safetyNote,
                glance, showerName, liteDetail);
    }

    /**
     * Returns a copy of this topic with the expandable detail replaced, preserving every other field
     * (including the enriched facts and event lead). Use this instead of the back-compat constructor
     * when re-building a topic to attach expanded detail, so the event, location and science fields
     * are not silently dropped.
     *
     * @param expandedDetail the structured expandable data, or null
     * @return a new {@link HotTopic} with {@code expandedDetail} set
     */
    public HotTopic withExpandedDetail(ExpandedHotTopicDetail expandedDetail) {
        return new HotTopic(type, label, detail, date, priority, filterAction, regions,
                description, expandedDetail, eventType, eventTime, locationNames,
                eveningWindow, morningWindow, facts, note, tideRun, surgeRun, rarityNote, safetyNote,
                glance, showerName, liteDetail);
    }

    /**
     * Returns a copy of this topic carrying its day of a multi-day spring or king tidal run.
     *
     * @param tideRun the run row for this topic's date, or null when the tide could not be derived
     * @return a new {@link HotTopic} with {@code tideRun} set
     */
    public HotTopic withTideRun(TideRunDay tideRun) {
        return new HotTopic(type, label, detail, date, priority, filterAction, regions,
                description, expandedDetail, eventType, eventTime, locationNames,
                eveningWindow, morningWindow, facts, note, tideRun, surgeRun, rarityNote, safetyNote,
                glance, showerName, liteDetail);
    }

    /**
     * Returns a copy of this topic carrying its storm-surge curve for the day.
     *
     * <p>Attached at serve time from the in-memory carrier, never from the persisted briefing JSON —
     * hot topics are rebuilt live on every request, so a persisted-only value would be discarded.
     *
     * @param surgeRun the day's surge curve, or null when no curve could be derived
     * @return a new {@link HotTopic} with {@code surgeRun} set
     */
    public HotTopic withSurgeRun(SurgeRunDay surgeRun) {
        return new HotTopic(type, label, detail, date, priority, filterAction, regions,
                description, expandedDetail, eventType, eventTime, locationNames,
                eveningWindow, morningWindow, facts, note, tideRun, surgeRun, rarityNote, safetyNote,
                glance, showerName, liteDetail);
    }

    /**
     * Returns a copy of this topic carrying its recurrence line.
     *
     * @param rarityNote the composed recurrence line, or null when the topic recurs too often for
     *                   the claim to be worth making
     * @return a new {@link HotTopic} with {@code rarityNote} set
     */
    public HotTopic withRarity(String rarityNote) {
        return new HotTopic(type, label, detail, date, priority, filterAction, regions,
                description, expandedDetail, eventType, eventTime, locationNames,
                eveningWindow, morningWindow, facts, note, tideRun, surgeRun, rarityNote, safetyNote,
                glance, showerName, liteDetail);
    }

    /**
     * Returns a copy of this topic carrying a warning every surface that raises it must show.
     *
     * <p>Separate from {@link #withScience} on purpose. The science facts are premium detail and
     * are gated accordingly; a safety warning is not detail, and the tier least likely to know
     * what a solar filter is, is exactly the tier whose fact row is blurred.
     *
     * @param safetyNote the warning text, or null for the topics that need none
     * @return a new {@link HotTopic} with {@code safetyNote} set
     */
    public HotTopic withSafety(String safetyNote) {
        return new HotTopic(type, label, detail, date, priority, filterAction, regions,
                description, expandedDetail, eventType, eventTime, locationNames,
                eveningWindow, morningWindow, facts, note, tideRun, surgeRun, rarityNote, safetyNote,
                glance, showerName, liteDetail);
    }

    /**
     * Returns a copy of this topic carrying its Coming up chip line.
     *
     * @param glance the chip line, or null
     * @return a new {@link HotTopic} with {@code glance} set
     */
    public HotTopic withGlance(GlanceLine glance) {
        return new HotTopic(type, label, detail, date, priority, filterAction, regions,
                description, expandedDetail, eventType, eventTime, locationNames,
                eveningWindow, morningWindow, facts, note, tideRun, surgeRun, rarityNote, safetyNote,
                glance, showerName, liteDetail);
    }

    /**
     * Returns a copy of this topic carrying its meteor shower's name.
     *
     * @param showerName the name, or null
     * @return a new {@link HotTopic} with {@code showerName} set
     */
    public HotTopic withShowerName(String showerName) {
        return new HotTopic(type, label, detail, date, priority, filterAction, regions,
                description, expandedDetail, eventType, eventTime, locationNames,
                eveningWindow, morningWindow, facts, note, tideRun, surgeRun, rarityNote, safetyNote,
                glance, showerName, liteDetail);
    }

    /**
     * Returns a copy of this topic carrying the light-free sentence a LITE reader is served in place
     * of {@link #detail()}.
     *
     * @param liteDetail the sentence (for a tide topic, its "N coastal locations" clause), or null
     * @return a new {@link HotTopic} with {@code liteDetail} set
     */
    public HotTopic withLiteDetail(String liteDetail) {
        return new HotTopic(type, label, detail, date, priority, filterAction, regions,
                description, expandedDetail, eventType, eventTime, locationNames,
                eveningWindow, morningWindow, facts, note, tideRun, surgeRun, rarityNote, safetyNote,
                glance, showerName, liteDetail);
    }

    /**
     * Returns a copy of this topic carrying the given detail line, every other component unchanged.
     *
     * @param newDetail the replacement detail, or null
     * @return a new {@link HotTopic} with {@code detail} replaced
     */
    public HotTopic withDetail(String newDetail) {
        return new HotTopic(type, label, newDetail, date, priority, filterAction, regions,
                description, expandedDetail, eventType, eventTime, locationNames,
                eveningWindow, morningWindow, facts, note, tideRun, surgeRun, rarityNote, safetyNote,
                glance, showerName, liteDetail);
    }

    /**
     * Returns this topic as a LITE reader may see it. Only a spring or king tide topic changes:
     * everything that relates the water to the light goes (tide-light-pro-plan.md), and the
     * topic itself, its label, date, regions, size facts and locations stay (the two-question rule).
     *
     * <ul>
     *   <li>{@code detail} becomes {@link #liteDetail()}, <b>and null when that is null</b> (a
     *       reloaded or simulated topic carries none: fail closed, never the Pro sentence);</li>
     *   <li>{@code tideRun} (the run row, whose verdict, alignment and phrase all state the water
     *       against the light) is null;</li>
     *   <li>{@code eventType} and {@code eventTime}, resolved to the aligned light for a tide
     *       topic, are null;</li>
     *   <li>the tide metrics' aligned counts are null.</li>
     * </ul>
     *
     * <p>Any other topic is returned as the same instance.
     *
     * @return the shaped copy, or this for a non-tide topic
     */
    public HotTopic forLite() {
        if (!"SPRING_TIDE".equals(type) && !"KING_TIDE".equals(type)) {
            return this;
        }
        ExpandedHotTopicDetail liteExpanded = expandedDetail == null ? null : expandedDetail.forLite();
        return new HotTopic(type, label, liteDetail, date, priority, filterAction, regions,
                description, liteExpanded, null, null, locationNames,
                eveningWindow, morningWindow, facts, note, null, surgeRun, rarityNote, safetyNote,
                glance, showerName, liteDetail);
    }

    /**
     * Orders topics by priority ascending, then by date ascending.
     *
     * @param other the other topic to compare to
     * @return a negative integer, zero, or positive integer as this topic is
     *     less than, equal to, or greater than the other
     */
    @Override
    public int compareTo(HotTopic other) {
        int p = Integer.compare(this.priority, other.priority);
        return p != 0 ? p : this.date.compareTo(other.date);
    }
}
