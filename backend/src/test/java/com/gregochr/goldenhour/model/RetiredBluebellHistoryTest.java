package com.gregochr.goldenhour.model;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.config.AppConfig;
import com.gregochr.goldenhour.entity.ForecastType;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.service.evaluation.CustomIdFactory;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

import java.time.LocalDate;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The bluebell pieces are removed (V257 refuses to run while any row still uses them), but a stored briefing
 * that names them still has to load.
 */
class RetiredBluebellHistoryTest {

    private final ObjectMapper objectMapper = new AppConfig().objectMapper();

    @Test
    @DisplayName("the retired types are gone, so an old custom id of that lane is refused as unknown")
    void retiredNamesNoLongerResolve() {
        assertThatThrownBy(() -> ForecastType.fromId(5L)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> RunType.valueOf("BLUEBELL_GLOSS")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> LocationType.valueOf("BLUEBELL")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> CustomIdFactory.parse("bb-1-2026-04-20-SUNRISE"))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("a persisted briefing with a BLUEBELL topic and the removed season flag still loads")
    void persistedBriefingWithBluebellTopicStillLoads() throws Exception {
        String json = """
                {"generatedAt":"2026-05-01T05:00:00","headline":"h","stale":false,
                 "days":[{"date":"2026-05-01","eventSummaries":[{"targetType":"SUNRISE","regions":[],
                   "unregioned":[],"window":{"verdict":"WORTH_IT","badges":[{"type":"BLUEBELL",
                     "label":"Bluebell conditions","detail":"today","facts":[],"rarityRank":16}]}}]}],
                 "seasonalFeatures":["BLUEBELL"],
                 "hotTopics":[{"type":"BLUEBELL","label":"Bluebell conditions","detail":"today",
                   "date":"2026-05-01","priority":1,"filterAction":"BLUEBELL","regions":["Lake District"],
                   "description":"d",
                   "expandedDetail":{"regionGroups":[{"regionName":"Lake District","locations":[
                       {"locationName":"Rannerdale","locationType":"Open fell","badge":"Best",
                        "bluebellLocationMetrics":{"score":5,"exposure":"OPEN_FELL","summary":"s"}}]}],
                     "bluebellMetrics":{"bestScore":5,"qualityLabel":"Excellent","scoringLocationCount":1}}}]}
                """;

        for (DailyBriefingResponse briefing : List.of(
                objectMapper.readValue(json, DailyBriefingResponse.class),
                JsonMapper.builder().build().readValue(json, DailyBriefingResponse.class))) {
            assertStillLoads(briefing);
        }
    }

    private static void assertStillLoads(DailyBriefingResponse briefing) {
        assertThat(briefing.days().get(0).eventSummaries().get(0).window().badges())
                .singleElement()
                .satisfies(badge -> assertThat(badge.type()).isEqualTo("BLUEBELL"));

        assertThat(briefing.hotTopics()).singleElement().satisfies(topic -> {
            assertThat(topic.type()).isEqualTo("BLUEBELL");
            assertThat(topic.date()).isEqualTo(LocalDate.of(2026, 5, 1));
            assertThat(topic.expandedDetail().regionGroups()).singleElement().satisfies(group ->
                    assertThat(group.locations())
                            .extracting(ExpandedHotTopicDetail.LocationEntry::locationName)
                            .containsExactly("Rannerdale"));
        });
    }

    @Test
    @DisplayName("a stored BLUEBELL topic string has no kind: last rank, no family, no event")
    void storedBluebellTopicTypeIsUnlisted() {
        assertThat(TopicType.of("BLUEBELL")).isEmpty();
        assertThat(TopicType.rankOf("BLUEBELL")).isEqualTo(TopicType.UNKNOWN_RANK);
        assertThat(TopicType.isTide("BLUEBELL")).isFalse();
    }
}
