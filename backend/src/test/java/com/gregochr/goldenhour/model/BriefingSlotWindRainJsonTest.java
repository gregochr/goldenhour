package com.gregochr.goldenhour.model;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Pins the wire shape of the wind direction and rain chance on {@link BriefingSlot.WeatherConditions}: the served
 * names, their absence when unknown, and that a {@code daily_briefing_cache} payload written before the two fields
 * existed still reads.
 */
class BriefingSlotWindRainJsonTest {

    private static final ObjectMapper CACHE_MAPPER = new ObjectMapper().registerModule(new JavaTimeModule());
    private static final JsonMapper HTTP_MAPPER = JsonMapper.builder().build();

    private static final LocalDateTime AT = LocalDateTime.of(2026, 11, 16, 16, 0);

    private static BriefingSlot.WeatherConditions weather(Integer direction, Integer probability) {
        return new BriefingSlot.WeatherConditions(18, BigDecimal.ZERO, 20000, 65,
                10.0, 8.0, 0, BigDecimal.valueOf(3.5), 0, 0, null, null, null, null, null,
                direction, probability);
    }

    private static BriefingSlot slotWith(BriefingSlot.WeatherConditions weather) {
        return new BriefingSlot("Angel of the North", AT, Verdict.GO, weather,
                BriefingSlot.TideInfo.NONE, List.of());
    }

    @Test
    @DisplayName("Jackson 3 HTTP mapper: both values are flattened into the slot under their unit-bearing names")
    void httpMapper_servedNames() {
        JsonNode node = HTTP_MAPPER.readTree(HTTP_MAPPER.writeValueAsString(slotWith(weather(225, 40))));

        assertThat(node.get("windDirectionDegrees").asInt()).isEqualTo(225);
        assertThat(node.get("precipitationProbabilityPercent").asInt()).isEqualTo(40);
        assertThat(node.has("windDirection")).isFalse();
        assertThat(node.has("precipitationProbability")).isFalse();
    }

    @Test
    @DisplayName("Jackson 3 HTTP mapper: a zero reading is written")
    void httpMapper_zeroIsWritten() {
        JsonNode node = HTTP_MAPPER.readTree(HTTP_MAPPER.writeValueAsString(slotWith(weather(0, 0))));

        assertThat(node.get("windDirectionDegrees").asInt()).isZero();
        assertThat(node.get("precipitationProbabilityPercent").asInt()).isZero();
    }

    @Test
    @DisplayName("Jackson 3 HTTP mapper: unknown values write no key at all")
    void httpMapper_nullOmitted() {
        JsonNode node = HTTP_MAPPER.readTree(HTTP_MAPPER.writeValueAsString(slotWith(weather(null, null))));

        assertThat(node.has("windDirectionDegrees")).isFalse();
        assertThat(node.has("precipitationProbabilityPercent")).isFalse();
    }

    @Test
    @DisplayName("Jackson 2 cache mapper: a round trip keeps both values")
    void cacheMapper_roundTrip() throws Exception {
        BriefingSlot back = CACHE_MAPPER.readValue(
                CACHE_MAPPER.writeValueAsString(slotWith(weather(225, 40))), BriefingSlot.class);

        assertThat(back.weather()).isEqualTo(weather(225, 40));
    }

    @Test
    @DisplayName("Jackson 2 cache mapper: a cached slot written before the fields existed reads both as null")
    void cacheMapper_oldJson() throws Exception {
        String old = """
                {"locationName":"Angel of the North","solarEventTime":[2026,11,16,16,0],"verdict":"GO",
                 "lowCloudPercent":18,"precipitationMm":0,"visibilityMetres":20000,"humidityPercent":65,
                 "temperatureCelsius":10.0,"apparentTemperatureCelsius":8.0,"weatherCode":0,"windSpeedMs":3.5,
                 "midCloudPercent":0,"highCloudPercent":0,"flags":[],"displayVerdict":"WORTH_IT","canopy":false}
                """;

        BriefingSlot back = CACHE_MAPPER.readValue(old, BriefingSlot.class);

        assertThat(back.weather().windDirectionDegrees()).isNull();
        assertThat(back.weather().precipitationProbabilityPercent()).isNull();
        assertThat(back.weather().temperatureCelsius()).isEqualTo(10.0);
        assertThat(back.weather().windSpeedMs()).isEqualByComparingTo("3.5");
    }

    @Test
    @DisplayName("Lite's shaping keeps both values: the weather is not a Pro fact")
    void forLite_keepsWeather() {
        BriefingSlot lite = slotWith(weather(225, 40)).forLite();

        assertThat(lite.weather().windDirectionDegrees()).isEqualTo(225);
        assertThat(lite.weather().precipitationProbabilityPercent()).isEqualTo(40);
    }
}
