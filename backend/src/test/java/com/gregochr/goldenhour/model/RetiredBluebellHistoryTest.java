package com.gregochr.goldenhour.model;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.config.AppConfig;
import com.gregochr.goldenhour.entity.BluebellExposure;
import com.gregochr.goldenhour.entity.ForecastType;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.service.TopicFamilies;
import com.gregochr.goldenhour.service.TopicRarity;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

import java.time.LocalDate;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The bluebell lane is retired, but rows, job runs and stored briefings that name it are still in the
 * database. Pins that they keep loading. (Old {@code bb-} custom ids are pinned in
 * {@code CustomIdFactoryTest} and {@code BatchResultProcessorTest}.)
 */
class RetiredBluebellHistoryTest {

    private final ObjectMapper objectMapper = new AppConfig().objectMapper();

    @Test
    @DisplayName("stored enum names still resolve, and BLUEBELL keeps forecast_type id 5")
    void storedEnumNamesStillResolve() {
        assertThat(ForecastType.valueOf("BLUEBELL").getId()).isEqualTo(5L);
        assertThat(RunType.valueOf("BLUEBELL_GLOSS")).isEqualTo(RunType.BLUEBELL_GLOSS);
        assertThat(LocationType.valueOf("BLUEBELL")).isEqualTo(LocationType.BLUEBELL);
        assertThat(BluebellExposure.valueOf("OPEN_FELL")).isEqualTo(BluebellExposure.OPEN_FELL);
        assertThat(BluebellExposure.valueOf("WOODLAND")).isEqualTo(BluebellExposure.WOODLAND);
    }

    @Test
    @DisplayName("a persisted briefing with a BLUEBELL topic and season flag still loads")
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

        assertThat(briefing.seasonalFeatures()).containsExactly("BLUEBELL");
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
    @DisplayName("a stored BLUEBELL topic is read as an unranked topic in its own day family")
    void storedBluebellTopicTypeIsUnlisted() {
        assertThat(TopicRarity.rankOf("BLUEBELL")).isEqualTo(TopicRarity.UNKNOWN_RANK);
        assertThat(TopicFamilies.familyOf("BLUEBELL")).isNull();
        assertThat(TopicFamilies.isNight("BLUEBELL", null)).isFalse();
    }
}
