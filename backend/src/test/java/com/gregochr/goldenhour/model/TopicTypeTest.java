package com.gregochr.goldenhour.model;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/** The hot-topic catalogue, and the guard that keeps it and the strategies in step. */
class TopicTypeTest {

    /** Kinds no strategy emits, each with the reason. */
    private static final Map<TopicType, String> NO_STRATEGY =
            Map.of(TopicType.CLEARANCE, "admin simulation only, styled by the frontend");

    private static final Pattern EMITTED = Pattern.compile("TopicType\\.([A-Z_]+)\\.name\\(\\)");

    @Test
    @DisplayName("declaration order is the rarity ranking served to the client")
    void rarityOrder() {
        assertThat(TopicType.values()).extracting(Enum::name).containsExactly(
                "ECLIPSE", "LUNAR_ECLIPSE", "SUPERMOON", "EQUINOX", "KING_TIDE", "AURORA", "METEOR",
                "STORM_SURGE", "INVERSION", "SNOW_TOPS", "SNOW_MIST", "SNOW_FRESH", "SNOW_POSSIBLE", "DUST",
                "CLEARANCE", "BLUEBELL", "NLC", "SPRING_TIDE", "FROST_MIST", "MIST", "SEA_MIST");
        assertThat(TopicType.rankOf("ECLIPSE")).isEqualTo(TopicType.SOLO_PROMOTION_RANK);
        assertThat(TopicType.rankOf("LUNAR_ECLIPSE")).isEqualTo(TopicType.SOLO_PROMOTION_RANK + 1);
    }

    @Test
    @DisplayName("families, the night's kinds, the weather kinds and the tides")
    void facts() {
        assertThat(named(t -> t.group() == TopicType.Group.SNOW))
                .containsExactly("SNOW_TOPS", "SNOW_MIST", "SNOW_FRESH", "SNOW_POSSIBLE");
        assertThat(named(t -> t.group() == TopicType.Group.MIST))
                .containsExactly("FROST_MIST", "MIST", "SEA_MIST");
        assertThat(named(t -> t.isNightFor(null)))
                .containsExactly("LUNAR_ECLIPSE", "SUPERMOON", "AURORA", "METEOR", "NLC");
        assertThat(named(TopicType::isWeather)).containsExactlyInAnyOrder(
                "STORM_SURGE", "MIST", "SEA_MIST", "FROST_MIST", "INVERSION", "DUST", "CLEARANCE",
                "SNOW_TOPS", "SNOW_MIST", "SNOW_FRESH", "SNOW_POSSIBLE", "AURORA", "NLC");
        assertThat(named(t -> TopicType.isTide(t.name()))).containsExactly("KING_TIDE", "SPRING_TIDE");
    }

    @Test
    @DisplayName("a lunar eclipse peaking at a sunrise belongs to that day")
    void sunriseLunarEclipse() {
        assertThat(TopicType.LUNAR_ECLIPSE.isNightFor("SUNRISE")).isFalse();
        assertThat(TopicType.LUNAR_ECLIPSE.isNightFor("SUNSET")).isTrue();
        assertThat(TopicType.AURORA.isNightFor("SUNRISE")).isTrue();
    }

    @Test
    @DisplayName("an unknown or null type string has no entry, no tide and the last rank")
    void unknownStrings() {
        for (String type : new String[] {"VOLCANIC_SUNSET", null}) {
            assertThat(TopicType.of(type)).isEmpty();
            assertThat(TopicType.isTide(type)).isFalse();
            assertThat(TopicType.rankOf(type)).isEqualTo(TopicType.UNKNOWN_RANK);
        }
    }

    @Test
    @DisplayName("every kind with a strategy lands on a Plan window (storm surge once did not)")
    void everyLiveKindIsAnchored() {
        assertThat(named(t -> t.anchor() == TopicType.Anchor.NONE))
                .containsExactlyElementsOf(NO_STRATEGY.keySet().stream().map(Enum::name).toList());
    }

    @Test
    @DisplayName("every strategy takes its types from the enum, and every kind has a strategy or a reason")
    void strategiesAndKindsAgree() throws IOException {
        Set<TopicType> emitted = EnumSet.noneOf(TopicType.class);
        List<Path> sources;
        try (Stream<Path> files = Files.walk(Path.of("src/main/java"))) {
            sources = files.filter(p -> p.toString().endsWith(".java")).toList();
        }
        for (Path source : sources) {
            String code = Files.readString(source);
            if (!code.contains("implements HotTopicStrategy")) {
                continue;
            }
            Matcher matcher = EMITTED.matcher(code);
            Set<TopicType> own = EnumSet.noneOf(TopicType.class);
            while (matcher.find()) {
                own.add(TopicType.valueOf(matcher.group(1)));
            }
            assertThat(own).as("%s must take its type from TopicType.X.name()", source).isNotEmpty();
            emitted.addAll(own);
        }
        emitted.addAll(NO_STRATEGY.keySet());

        assertThat(emitted).containsExactlyInAnyOrder(TopicType.values());
    }

    private static List<String> named(java.util.function.Predicate<TopicType> test) {
        return Stream.of(TopicType.values()).filter(test).map(Enum::name).toList();
    }
}
