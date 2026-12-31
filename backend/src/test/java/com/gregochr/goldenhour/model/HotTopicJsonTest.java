package com.gregochr.goldenhour.model;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Jackson deserialisation tests for {@link HotTopic}.
 *
 * <p>Verifies that the {@code @JsonCreator} constructor correctly handles both
 * current (8-field) JSON and legacy (7-field, pre-description) JSON that was
 * persisted to the database before the {@code description} field was introduced.
 */
class HotTopicJsonTest {

    private ObjectMapper mapper;

    @BeforeEach
    void setUp() {
        mapper = new ObjectMapper().registerModule(new JavaTimeModule());
    }

    // ── Deserialise 8-field JSON ─────────────────────────────────────────────

    @Test
    @DisplayName("deserialise 8-field JSON — all fields populated from named properties")
    void deserialize_eightFieldJson_allFieldsPopulated() throws Exception {
        String json = """
                {
                  "type": "BLUEBELL",
                  "label": "Bluebell conditions",
                  "detail": "Misty and still",
                  "date": "2026-04-25",
                  "priority": 1,
                  "filterAction": "BLUEBELL",
                  "regions": ["Northumberland", "The Lake District"],
                  "description": "Peak bluebell season — misty mornings are best."
                }
                """;

        HotTopic topic = mapper.readValue(json, HotTopic.class);

        assertThat(topic.type()).isEqualTo("BLUEBELL");
        assertThat(topic.label()).isEqualTo("Bluebell conditions");
        assertThat(topic.detail()).isEqualTo("Misty and still");
        assertThat(topic.date()).isEqualTo(LocalDate.of(2026, 4, 25));
        assertThat(topic.priority()).isEqualTo(1);
        assertThat(topic.filterAction()).isEqualTo("BLUEBELL");
        assertThat(topic.regions()).containsExactly("Northumberland", "The Lake District");
        assertThat(topic.description()).isEqualTo("Peak bluebell season — misty mornings are best.");
    }

    // ── Deserialise legacy 7-field JSON (no description) ────────────────────

    @Test
    @DisplayName("deserialise legacy 7-field JSON — description defaults to null")
    void deserialize_sevenFieldJson_descriptionIsNull() throws Exception {
        // Simulates a HotTopic object persisted before the description field was added.
        String json = """
                {
                  "type": "SPRING_TIDE",
                  "label": "Spring tide",
                  "detail": "Big tidal range today",
                  "date": "2026-04-26",
                  "priority": 2,
                  "filterAction": null,
                  "regions": ["Northumberland"]
                }
                """;

        HotTopic topic = mapper.readValue(json, HotTopic.class);

        assertThat(topic.type()).isEqualTo("SPRING_TIDE");
        assertThat(topic.label()).isEqualTo("Spring tide");
        assertThat(topic.detail()).isEqualTo("Big tidal range today");
        assertThat(topic.date()).isEqualTo(LocalDate.of(2026, 4, 26));
        assertThat(topic.priority()).isEqualTo(2);
        assertThat(topic.filterAction()).isNull();
        assertThat(topic.regions()).containsExactly("Northumberland");
        assertThat(topic.description()).isNull();
    }

    @Test
    @DisplayName("deserialise legacy 7-field JSON — non-description fields are exact, not swapped")
    void deserialize_sevenFieldJson_noFieldMixup() throws Exception {
        // Uses distinct values for every field so a wrong @JsonProperty mapping would fail.
        String json = """
                {
                  "type": "AURORA",
                  "label": "Aurora possible",
                  "detail": "Kp 5 forecast tonight",
                  "date": "2026-05-01",
                  "priority": 3,
                  "filterAction": "AURORA_FILTER",
                  "regions": ["North York Moors", "Northumberland"]
                }
                """;

        HotTopic topic = mapper.readValue(json, HotTopic.class);

        assertThat(topic.type()).isEqualTo("AURORA");
        assertThat(topic.label()).isEqualTo("Aurora possible");
        assertThat(topic.detail()).isEqualTo("Kp 5 forecast tonight");
        assertThat(topic.date()).isEqualTo(LocalDate.of(2026, 5, 1));
        assertThat(topic.priority()).isEqualTo(3);
        assertThat(topic.filterAction()).isEqualTo("AURORA_FILTER");
        assertThat(topic.regions()).containsExactly("North York Moors", "Northumberland");
        assertThat(topic.description()).isNull();
    }

    @Test
    @DisplayName("deserialise JSON with explicit null description — description is null")
    void deserialize_explicitNullDescription_descriptionIsNull() throws Exception {
        String json = """
                {
                  "type": "DUST",
                  "label": "Elevated dust",
                  "detail": "Saharan dust at sunset",
                  "date": "2026-04-27",
                  "priority": 3,
                  "filterAction": null,
                  "regions": [],
                  "description": null
                }
                """;

        HotTopic topic = mapper.readValue(json, HotTopic.class);

        assertThat(topic.description()).isNull();
        assertThat(topic.type()).isEqualTo("DUST");
        assertThat(topic.priority()).isEqualTo(3);
    }

    // ── Serialise → deserialise round-trip ───────────────────────────────────

    @Test
    @DisplayName("round-trip with populated description — description preserved")
    void roundTrip_withDescription_preserved() throws Exception {
        HotTopic original = new HotTopic(
                "INVERSION", "Cloud inversion", "Strong inversion forecast",
                LocalDate.of(2026, 4, 28), 2, null,
                List.of("The Lake District"),
                "A temperature inversion traps cloud below elevated viewpoints.",
                null);

        HotTopic restored = mapper.readValue(mapper.writeValueAsString(original), HotTopic.class);

        assertThat(restored.type()).isEqualTo("INVERSION");
        assertThat(restored.label()).isEqualTo("Cloud inversion");
        assertThat(restored.detail()).isEqualTo("Strong inversion forecast");
        assertThat(restored.date()).isEqualTo(LocalDate.of(2026, 4, 28));
        assertThat(restored.priority()).isEqualTo(2);
        assertThat(restored.filterAction()).isNull();
        assertThat(restored.regions()).containsExactly("The Lake District");
        assertThat(restored.description())
                .isEqualTo("A temperature inversion traps cloud below elevated viewpoints.");
    }

    @Test
    @DisplayName("round-trip with null description — null preserved, no other field swapped")
    void roundTrip_nullDescription_nullPreserved() throws Exception {
        HotTopic original = new HotTopic(
                "SUPERMOON", "Supermoon", "Full moon at perigee",
                LocalDate.of(2026, 4, 29), 3, "MOON_FILTER",
                List.of("Northumberland", "The North Yorkshire Coast"), null, null);

        HotTopic restored = mapper.readValue(mapper.writeValueAsString(original), HotTopic.class);

        assertThat(restored.description()).isNull();
        assertThat(restored.type()).isEqualTo("SUPERMOON");
        assertThat(restored.filterAction()).isEqualTo("MOON_FILTER");
        assertThat(restored.priority()).isEqualTo(3);
        assertThat(restored.regions()).containsExactly("Northumberland", "The North Yorkshire Coast");
    }

    // ── expandedDetail field ────────────────────────────────────────────────

    @Test
    @DisplayName("expandedDetail null is omitted from serialised JSON")
    void expandedDetail_null_isOmittedFromJson() throws Exception {
        HotTopic topic = new HotTopic(
                "BLUEBELL", "Bluebell conditions", "Good conditions today",
                LocalDate.of(2026, 4, 25), 1, "BLUEBELL",
                List.of("Northumberland"), "desc", null);

        String json = mapper.writeValueAsString(topic);

        assertThat(json).doesNotContain("expandedDetail");
    }

    @Test
    @DisplayName("expandedDetail round-trips through JSON")
    void expandedDetail_roundTrips() throws Exception {
        var metrics = new ExpandedHotTopicDetail.BluebellMetrics(4, "Good", 3);
        var locMetrics = new ExpandedHotTopicDetail.BluebellLocationMetrics(
                4, "WOODLAND", "Misty and still");
        var locEntry = new ExpandedHotTopicDetail.LocationEntry(
                "Rannerdale Knotts", "Woodland", "Best", locMetrics, null);
        var regionGroup = new ExpandedHotTopicDetail.RegionGroup(
                "Lake District", "Misty dawn light", null, null, List.of(locEntry));
        var detail = new ExpandedHotTopicDetail(List.of(regionGroup), metrics, null);

        HotTopic original = new HotTopic(
                "BLUEBELL", "Bluebell conditions", "Good today",
                LocalDate.of(2026, 4, 25), 1, "BLUEBELL",
                List.of("Lake District"), "desc", detail);

        HotTopic restored = mapper.readValue(mapper.writeValueAsString(original), HotTopic.class);

        assertThat(restored.expandedDetail()).isNotNull();
        assertThat(restored.expandedDetail().regionGroups()).hasSize(1);
        assertThat(restored.expandedDetail().regionGroups().get(0).regionName())
                .isEqualTo("Lake District");
        assertThat(restored.expandedDetail().regionGroups().get(0).glossHeadline())
                .isEqualTo("Misty dawn light");
        assertThat(restored.expandedDetail().regionGroups().get(0).locations()).hasSize(1);
        assertThat(restored.expandedDetail().regionGroups().get(0).locations().get(0)
                .bluebellLocationMetrics().score()).isEqualTo(4);
        assertThat(restored.expandedDetail().bluebellMetrics().bestScore()).isEqualTo(4);
        assertThat(restored.expandedDetail().bluebellMetrics().qualityLabel()).isEqualTo("Good");
    }

    @Test
    @DisplayName("cached JSON without expandedDetail deserialises cleanly — field is null")
    void cachedJson_withoutExpandedDetail_deserialisesCleanly() throws Exception {
        String json = """
                {
                  "type": "BLUEBELL",
                  "label": "Bluebell conditions",
                  "detail": "Misty and still today",
                  "date": "2026-04-25",
                  "priority": 1,
                  "filterAction": "BLUEBELL",
                  "regions": ["Northumberland"],
                  "description": "Bluebell season desc."
                }
                """;

        HotTopic topic = mapper.readValue(json, HotTopic.class);

        assertThat(topic.expandedDetail()).isNull();
        assertThat(topic.type()).isEqualTo("BLUEBELL");
        assertThat(topic.description()).isEqualTo("Bluebell season desc.");
    }

    // ── eventType / eventTime fields ─────────────────────────────────────────

    @Test
    @DisplayName("eventType / eventTime null are omitted from serialised JSON")
    void eventFields_null_omittedFromJson() throws Exception {
        HotTopic topic = new HotTopic(
                "INVERSION", "Cloud inversion", "Strong inversion likely",
                LocalDate.of(2026, 7, 4), 2, null,
                List.of("Yorkshire Dales"), "desc", null);

        String json = mapper.writeValueAsString(topic);

        assertThat(json).doesNotContain("eventType");
        assertThat(json).doesNotContain("eventTime");
    }

    @Test
    @DisplayName("eventType / eventTime round-trip through JSON")
    void eventFields_roundTrip() throws Exception {
        HotTopic original = new HotTopic(
                "INVERSION", "Cloud inversion", "Strong inversion likely",
                LocalDate.of(2026, 7, 4), 2, null,
                List.of("Yorkshire Dales"), "desc", null)
                .withEvent("SUNRISE", "04:43");

        HotTopic restored = mapper.readValue(mapper.writeValueAsString(original), HotTopic.class);

        assertThat(restored.eventType()).isEqualTo("SUNRISE");
        assertThat(restored.eventTime()).isEqualTo("04:43");
    }

    @Test
    @DisplayName("locationNames round-trips through JSON")
    void locationNames_roundTrip() throws Exception {
        HotTopic original = new HotTopic(
                "INVERSION", "Cloud inversion", "Strong inversion likely",
                LocalDate.of(2026, 7, 4), 2, null,
                List.of("Yorkshire Dales"), "desc", null)
                .withLocations(List.of("Malham", "Buttertubs"));

        HotTopic restored = mapper.readValue(mapper.writeValueAsString(original), HotTopic.class);

        assertThat(restored.locationNames()).containsExactly("Malham", "Buttertubs");
    }

    @Test
    @DisplayName("null locationNames is omitted from serialised JSON")
    void locationNames_null_omittedFromJson() throws Exception {
        HotTopic topic = new HotTopic(
                "INVERSION", "Cloud inversion", "Strong inversion likely",
                LocalDate.of(2026, 7, 4), 2, null,
                List.of("Yorkshire Dales"), "desc", null);

        assertThat(mapper.writeValueAsString(topic)).doesNotContain("locationNames");
    }

    @Test
    @DisplayName("cached JSON without event fields deserialises cleanly — fields are null")
    void cachedJson_withoutEventFields_deserialisesCleanly() throws Exception {
        String json = """
                {
                  "type": "INVERSION",
                  "label": "Cloud inversion",
                  "detail": "Strong inversion likely today",
                  "date": "2026-07-04",
                  "priority": 2,
                  "regions": ["Yorkshire Dales"],
                  "description": "Inversion desc."
                }
                """;

        HotTopic topic = mapper.readValue(json, HotTopic.class);

        assertThat(topic.eventType()).isNull();
        assertThat(topic.eventTime()).isNull();
        assertThat(topic.type()).isEqualTo("INVERSION");
    }

    // ── compareTo ordering ──────────────────────────────────────────────────

    @Test
    @DisplayName("compareTo — lower priority sorts before higher priority")
    void compareTo_lowerPriorityFirst() {
        HotTopic low = new HotTopic("A", "a", "d", LocalDate.of(2026, 5, 1), 1, null, List.of(), null, null);
        HotTopic high = new HotTopic("B", "b", "d", LocalDate.of(2026, 5, 1), 3, null, List.of(), null, null);

        assertThat(low.compareTo(high)).isNegative();
        assertThat(high.compareTo(low)).isPositive();
    }

    @Test
    @DisplayName("compareTo — same priority, earlier date sorts first")
    void compareTo_samePriority_earlierDateFirst() {
        LocalDate earlier = LocalDate.of(2026, 4, 20);
        LocalDate later = LocalDate.of(2026, 4, 22);
        HotTopic a = new HotTopic("A", "a", "d", earlier, 2, null, List.of(), null, null);
        HotTopic b = new HotTopic("B", "b", "d", later, 2, null, List.of(), null, null);

        assertThat(a.compareTo(b)).isNegative();
        assertThat(b.compareTo(a)).isPositive();
    }

    @Test
    @DisplayName("compareTo — same priority and date returns zero")
    void compareTo_samePriorityAndDate_zero() {
        LocalDate date = LocalDate.of(2026, 4, 21);
        HotTopic a = new HotTopic("X", "x", "d1", date, 2, null, List.of(), null, null);
        HotTopic b = new HotTopic("Y", "y", "d2", date, 2, "filter", List.of("R"), "desc", null);

        assertThat(a.compareTo(b)).isZero();
    }

    @Test
    @DisplayName("compareTo — priority dominates date (lower priority + later date wins)")
    void compareTo_priorityDominatesDate() {
        HotTopic lowPriorityLateDate = new HotTopic(
                "A", "a", "d", LocalDate.of(2026, 5, 10), 1, null, List.of(), null, null);
        HotTopic highPriorityEarlyDate = new HotTopic(
                "B", "b", "d", LocalDate.of(2026, 4, 1), 3, null, List.of(), null, null);

        assertThat(lowPriorityLateDate.compareTo(highPriorityEarlyDate)).isNegative();
    }

    // ── Enriched facts / note round-trip + back-compat ───────────────────────

    @Test
    @DisplayName("facts + note attached via withScience survive a JSON round-trip")
    void serialize_factsAndNote_roundTrip() throws Exception {
        HotTopic topic = new HotTopic("KING_TIDE", "King tide", "detail",
                LocalDate.of(2026, 6, 17), 1, null, List.of(), "desc", null)
                .withScience(List.of(
                        HotTopicFact.metric("high water", "5.8 m"),
                        HotTopicFact.context("+0.7 m over spring"),
                        HotTopicFact.metric("seas", "4.2 m · very rough").asOptional()),
                        "causeways submerged");

        HotTopic restored = mapper.readValue(mapper.writeValueAsString(topic), HotTopic.class);

        assertThat(restored.note()).isEqualTo("causeways submerged");
        assertThat(restored.facts()).hasSize(3);
        assertThat(restored.facts().get(0).key()).isEqualTo("high water");
        assertThat(restored.facts().get(0).value()).isEqualTo("5.8 m");
        assertThat(restored.facts().get(0).emphasis()).isTrue();
        assertThat(restored.facts().get(2).optional()).isTrue();
    }

    @Test
    @DisplayName("legacy JSON without facts/note deserialises with both null (cache back-compat)")
    void deserialize_legacyJsonWithoutFacts_nullFactsAndNote() throws Exception {
        String json = """
                {
                  "type": "KING_TIDE",
                  "label": "King tide",
                  "detail": "Highest water of the year",
                  "date": "2026-06-17",
                  "priority": 1,
                  "regions": ["Northumberland"],
                  "description": "desc"
                }
                """;

        HotTopic topic = mapper.readValue(json, HotTopic.class);

        assertThat(topic.facts()).isNull();
        assertThat(topic.note()).isNull();
    }
    @Test
    @DisplayName("legacy JSON without surgeRun deserialises to null, so cached payloads keep serving")
    void deserialize_legacyJsonWithoutSurgeRun_isNull() throws Exception {
        String json = """
                {
                  "type": "STORM_SURGE",
                  "label": "Storm surge",
                  "detail": "High surge risk",
                  "date": "2026-06-17",
                  "priority": 1,
                  "regions": ["Northumberland"],
                  "description": "desc"
                }
                """;

        assertThat(mapper.readValue(json, HotTopic.class).surgeRun()).isNull();
    }

    @Test
    @DisplayName("a surge run round-trips, gaps included — a null hour must survive as a null")
    void serialize_surgeRunRoundTrips() throws Exception {
        List<Double> series = new java.util.ArrayList<>(java.util.Collections.nCopies(24, 0.1));
        series.set(0, null);
        SurgeRunDay run = new SurgeRunDay("Seaham", series, List.of("00:00"), "+0.72 m", "14:00",
                "14:05", "08:10", "16:30", "+0.72 m at 14:00 · on high water", true,
                "above predicted tide", "water pushed past its predicted mark");

        HotTopic restored = mapper.readValue(
                mapper.writeValueAsString(surgeTopic().withSurgeRun(run)), HotTopic.class);

        assertThat(restored.surgeRun().verdict()).isEqualTo("+0.72 m at 14:00 · on high water");
        assertThat(restored.surgeRun().surgeMetres()).hasSize(24);
        assertThat(restored.surgeRun().surgeMetres().get(0)).isNull();
        assertThat(restored.surgeRun().datumNote()).isEqualTo("above predicted tide");
    }

    @Test
    @DisplayName("two equal surge runs are EQUAL — the briefing cache shortcut depends on it")
    void surgeRun_isValueEqual() {
        // If surgeMetres were a double[], record equals would compare by identity, the briefing's
        // cache-equality check would be false on every request, and the whole response would be
        // rebuilt each time. This is that guarantee, pinned.
        List<Double> a = List.of(0.1, 0.2);
        List<Double> b = List.of(0.1, 0.2);
        SurgeRunDay first = new SurgeRunDay("Seaham", a, List.of("00:00"), "+0.2 m", "01:00",
                null, "08:10", "16:30", "v", false, "d", "p");
        SurgeRunDay second = new SurgeRunDay("Seaham", b, List.of("00:00"), "+0.2 m", "01:00",
                null, "08:10", "16:30", "v", false, "d", "p");

        assertThat(first).isEqualTo(second);
    }

    @Test
    @DisplayName("a null glance is absent from the wire")
    void serialize_nullGlance_absent() throws Exception {
        String json = mapper.writeValueAsString(surgeTopic());

        assertThat(json).doesNotContain("glance");
    }

    @Test
    @DisplayName("a set glance serialises its three keys and round-trips")
    void serialize_glance_threeKeysAndRoundTrips() throws Exception {
        GlanceLine glance = new GlanceLine("HW 16:02 · +0.72 m", "PEAK", true);
        HotTopic original = surgeTopic().withGlance(glance);

        String json = mapper.writeValueAsString(original);
        var node = mapper.readTree(json).get("glance");

        assertThat(node.get("value").asText()).isEqualTo("HW 16:02 · +0.72 m");
        assertThat(node.has("shortValue")).isFalse();
        assertThat(node.get("badge").asText()).isEqualTo("PEAK");
        assertThat(node.get("weather").asBoolean()).isTrue();
        assertThat(mapper.readValue(json, HotTopic.class)).isEqualTo(original);
    }

    @Test
    @DisplayName("stale JSON still carrying glance.shortValue deserialises, the key ignored")
    void deserialize_staleShortValue_ignored() throws Exception {
        String json = """
                {"type":"STORM_SURGE","label":"Storm surge","detail":"d","date":"2026-06-17","priority":1,
                 "regions":[],"glance":{"value":"HW 16:02","shortValue":"+0.72 m pk","badge":"PEAK","weather":true}}
                """;

        HotTopic topic = mapper.readValue(json, HotTopic.class);

        assertThat(topic.glance()).isEqualTo(new GlanceLine("HW 16:02", "PEAK", true));
        assertThat(mapper.readTree(mapper.writeValueAsString(topic)).get("glance").has("shortValue")).isFalse();
    }

    @Test
    @DisplayName("cached JSON written before glance existed deserialises with a null glance")
    void deserialize_legacyJsonWithoutGlance_isNull() throws Exception {
        String json = """
                {"type":"DUST","label":"Dust","detail":"d","date":"2026-06-17","priority":1,
                 "regions":[],"safetyNote":"keep"}
                """;

        HotTopic topic = mapper.readValue(json, HotTopic.class);

        assertThat(topic.glance()).isNull();
        assertThat(topic.safetyNote()).isEqualTo("keep");
    }

    @Test
    @DisplayName("every wither carries glance through")
    void withers_carryGlanceThrough() {
        GlanceLine glance = new GlanceLine("v", null, false);
        HotTopic base = surgeTopic().withGlance(glance);

        assertThat(base.withEvent("SUNRISE", "05:00").glance()).isSameAs(glance);
        assertThat(base.withLocations(List.of("A")).glance()).isSameAs(glance);
        assertThat(base.withNlcWindows(null, null).glance()).isSameAs(glance);
        assertThat(base.withScience(null, null).glance()).isSameAs(glance);
        assertThat(base.withExpandedDetail(null).glance()).isSameAs(glance);
        assertThat(base.withTideRun(null).glance()).isSameAs(glance);
        assertThat(base.withSurgeRun(null).glance()).isSameAs(glance);
        assertThat(base.withRarity("r").glance()).isSameAs(glance);
        assertThat(base.withSafety("s").glance()).isSameAs(glance);
    }

    private static HotTopic surgeTopic() {
        return new HotTopic("STORM_SURGE", "Storm surge", "High surge risk",
                LocalDate.of(2026, 6, 17), 1, null, List.of("Northumberland"), "desc", null);
    }

    // ── Derived family and night fields ─────────────────────────────────────

    private static HotTopic dated(String type) {
        return new HotTopic(type, type, "d", LocalDate.of(2026, 4, 28), 1, null, List.of(), null, null);
    }

    private static tools.jackson.databind.ObjectMapper httpMapper() {
        return tools.jackson.databind.json.JsonMapper.builder().build();
    }

    @Test
    @DisplayName("both mappers serve family, familyLabel and night, and omit a null family")
    void familyFields_servedByBothMappers() throws Exception {
        for (String json : List.of(mapper.writeValueAsString(dated("SNOW_TOPS")),
                httpMapper().writeValueAsString(dated("SNOW_TOPS")))) {
            assertThat(json).contains("\"family\":\"SNOW\"", "\"familyLabel\":\"Snow\"", "\"night\":false");
        }
        for (String json : List.of(mapper.writeValueAsString(dated("AURORA")),
                httpMapper().writeValueAsString(dated("AURORA")))) {
            assertThat(json).contains("\"night\":true").doesNotContain("family");
        }
    }

    @Test
    @DisplayName("both mappers read JSON with and without the derived fields, deriving them from the type")
    void familyFields_readByBothMappers() throws Exception {
        String old = """
                {"type":"MIST","label":"Valley mist","date":"2026-04-28","priority":2,"regions":[]}
                """;
        String stale = """
                {"type":"MIST","label":"Valley mist","date":"2026-04-28","priority":2,"regions":[],
                 "family":"WRONG","familyLabel":"Wrong","night":true,
                 "glance":{"weather":true,"inFamily":"dawn likely, 1 site"}}
                """;
        for (HotTopic topic : List.of(mapper.readValue(old, HotTopic.class),
                httpMapper().readValue(old, HotTopic.class), mapper.readValue(stale, HotTopic.class),
                httpMapper().readValue(stale, HotTopic.class))) {
            assertThat(topic.family()).isEqualTo("MIST");
            assertThat(topic.familyLabel()).isEqualTo("Mist");
            assertThat(topic.night()).isFalse();
        }
        assertThat(mapper.readValue(stale, HotTopic.class).glance().inFamily()).isEqualTo("dawn likely, 1 site");
        assertThat(httpMapper().readValue(stale, HotTopic.class).glance().inFamily())
                .isEqualTo("dawn likely, 1 site");
    }

    @Test
    @DisplayName("a glance round-trips, with a null inFamily omitted")
    void glanceInFamily_roundTripsAndOmitsNull() throws Exception {
        GlanceLine with = new GlanceLine("v", null, true, "lying");
        assertThat(mapper.readValue(mapper.writeValueAsString(with), GlanceLine.class)).isEqualTo(with);
        assertThat(httpMapper().writeValueAsString(with)).contains("\"inFamily\":\"lying\"");
        GlanceLine without = new GlanceLine("v", null, true);
        assertThat(mapper.writeValueAsString(without)).doesNotContain("inFamily");
        assertThat(httpMapper().writeValueAsString(without)).doesNotContain("inFamily");
    }

    @Test
    @DisplayName("showerName round-trips, is omitted when absent, and older cached JSON without it loads")
    void showerName_roundTripsOmitsNullAndLoadsOldJson() throws Exception {
        HotTopic topic = new HotTopic("METEOR", "Meteor shower", "x", LocalDate.of(2027, 1, 3), 7, null,
                List.of(), null, null).withShowerName("Quadrantids");

        String json = httpMapper().writeValueAsString(topic);

        assertThat(json).contains("\"showerName\":\"Quadrantids\"");
        assertThat(mapper.readValue(mapper.writeValueAsString(topic), HotTopic.class).showerName())
                .isEqualTo("Quadrantids");
        assertThat(httpMapper().writeValueAsString(topic.withShowerName(null))).doesNotContain("showerName");
        String old = "{\"type\":\"METEOR\",\"label\":\"Meteor shower\",\"date\":\"2027-01-03\","
                + "\"priority\":7}";
        assertThat(mapper.readValue(old, HotTopic.class).showerName()).isNull();
    }
}
