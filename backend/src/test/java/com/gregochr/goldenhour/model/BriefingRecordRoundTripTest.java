package com.gregochr.goldenhour.model;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.config.AppConfig;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A fully populated briefing record survives being written to JSON and read back by the mapper that
 * stores and reloads the briefing ({@link AppConfig#objectMapper()}).
 *
 * <p>The comparison is between the two JSON documents, not the two objects: {@code HotTopic.liteDetail}
 * and the {@code BriefingSlot} stamps are never written, so the reloaded object lacks them by design.
 */
class BriefingRecordRoundTripTest {

    private final ObjectMapper mapper = new AppConfig().objectMapper();

    @ParameterizedTest
    @ValueSource(classes = {BriefingRegion.class, BriefingSlot.class, BriefingWindow.class, HotTopic.class})
    @DisplayName("write, read back, write again: the same JSON")
    void roundTripKeepsTheJson(Class<?> type) throws Exception {
        Object original = RecordWitherPreservationTest.Sentinels.record(type, 1, Map.of());

        String written = mapper.writeValueAsString(original);
        Object reloaded = mapper.readValue(written, type);

        assertThat(mapper.writeValueAsString(reloaded)).isEqualTo(written);
    }
}
