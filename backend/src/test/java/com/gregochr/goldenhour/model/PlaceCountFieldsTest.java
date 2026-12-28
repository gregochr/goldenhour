package com.gregochr.goldenhour.model;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.gregochr.goldenhour.config.AppConfig;
import com.gregochr.goldenhour.entity.TargetType;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

import java.time.LocalDate;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The wire names of {@code worthItCount} and {@code placeCount}, and their absence: from a payload cached before
 * they existed, and from a payload with nothing to count.
 */
class PlaceCountFieldsTest {

    /** The mapper {@code daily_briefing_cache} is read with. */
    private final ObjectMapper cache = new AppConfig().objectMapper();

    /** The HTTP mapper (Jackson 3). */
    private final JsonMapper http = JsonMapper.builder().build();

    private static BriefingRegion region() {
        return new BriefingRegion("North East", Verdict.GO, "s", List.of(), List.of(), 10.0, 9.0, 3.0, 1, null, null,
                DisplayVerdict.WORTH_IT, 0);
    }

    private static BriefingWindow window() {
        return new BriefingWindow(null, DisplayVerdict.WORTH_IT, null, null, null, List.of(), null, null);
    }

    @Test
    @DisplayName("region and window: both mappers write the two names, a zero included")
    void writesBothNames() throws Exception {
        for (Object record : List.of(region().withPlaceCounts(0, 38), window().withPlaceCounts(0, 38))) {
            for (String json : List.of(cache.writeValueAsString(record), http.writeValueAsString(record))) {
                assertThat(json).contains("\"worthItCount\":0").contains("\"placeCount\":38");
            }
        }
    }

    @Test
    @DisplayName("reach window and reach region row: the same two names")
    void reachRecordsWriteBothNames() {
        ReachVerdictResponse.RegionVerdict row = new ReachVerdictResponse.RegionVerdict("North East",
                DisplayVerdict.WORTH_IT, 4.1, 23, 38);
        ReachVerdictResponse.Window card = new ReachVerdictResponse.Window(LocalDate.of(2027, 3, 14),
                TargetType.SUNRISE, DisplayVerdict.WORTH_IT, 4.1, null, null, null, false, null, null, null, null,
                null, null, List.of(), null, 23, 38);

        for (Object record : List.of(row, card)) {
            assertThat(http.writeValueAsString(record))
                    .contains("\"worthItCount\":23").contains("\"placeCount\":38");
        }
    }

    @Test
    @DisplayName("nothing to count writes neither name")
    void absentCountsWriteNoKey() throws Exception {
        for (Object record : List.of(region(), window(),
                new ReachVerdictResponse.RegionVerdict("North East", DisplayVerdict.AWAITING, null, null, null))) {
            assertThat(http.writeValueAsString(record)).doesNotContain("worthItCount").doesNotContain("placeCount");
        }
        assertThat(cache.writeValueAsString(region())).doesNotContain("worthItCount").doesNotContain("placeCount");
    }

    @Test
    @DisplayName("a briefing cached before the fields existed still loads, reading both as null")
    void oldCachedJsonLoads() throws Exception {
        BriefingRegion oldRegion = withoutCounts(region().withMeanRating(4.1).withPlaceCounts(23, 38),
                BriefingRegion.class);
        BriefingWindow oldWindow = withoutCounts(window().withBestRating(5).withPlaceCounts(23, 38),
                BriefingWindow.class);

        assertThat(oldRegion.meanRating()).isEqualTo(4.1);
        assertThat(oldRegion.worthItCount()).isNull();
        assertThat(oldRegion.placeCount()).isNull();
        assertThat(oldWindow.bestRating()).isEqualTo(5);
        assertThat(oldWindow.worthItCount()).isNull();
        assertThat(oldWindow.placeCount()).isNull();
    }

    private <T> T withoutCounts(T record, Class<T> type) throws Exception {
        ObjectNode node = (ObjectNode) cache.readTree(cache.writeValueAsString(record));
        assertThat(node.has("placeCount")).isTrue();
        node.remove(List.of("worthItCount", "placeCount"));
        return cache.treeToValue(node, type);
    }
}
