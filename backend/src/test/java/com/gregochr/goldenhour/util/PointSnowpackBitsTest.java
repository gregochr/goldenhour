package com.gregochr.goldenhour.util;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.function.IntFunction;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * {@link PointSnowpack#compute} pinned to the raw bits of its two sums: the recorded weather of nine real points at
 * several slots, the same with made-up wind and sunshine (so every melt rate runs), and hand-built series on the
 * edges of the missing-hour, settling and melt rules.
 */
class PointSnowpackBitsTest {

    private static final String FIXTURE = "/snow/2026-11-24-best-match-past7.json";
    private static final int[] SLOTS = {-1, 0, 166, 167, 168, 176, 200, 224, 248, 272, 296, 320, 335, 336};
    private static final int[] BUILT_SLOTS = {167, 169};

    static List<String> lines() throws IOException {
        List<String> lines = new ArrayList<>();
        JsonNode root;
        try (InputStream in = PointSnowpackBitsTest.class.getResourceAsStream(FIXTURE)) {
            root = new ObjectMapper().readTree(in);
        }
        for (JsonNode point : root.get("points")) {
            String name = point.get("name").asText().replace(' ', '-');
            JsonNode hourly = point.get("hourly");
            add(lines, name + " calm", recorded(hourly, i -> 0.0, i -> 0.0), SLOTS);
            add(lines, name + " breezy", recorded(hourly, i -> i * 7 % 11 * 0.9, i -> (double) (i * 37 % 420)), SLOTS);
            add(lines, name + " gaps16", gaps(recorded(hourly, i -> 5.0, i -> 200.0), 16), SLOTS);
            add(lines, name + " gaps17", gaps(recorded(hourly, i -> 5.0, i -> 201.0), 17), SLOTS);
        }
        for (double temperature : new double[] {-3.0, 0.0, 0.1, 1.0, 1.1, 2.0, 2.1, 6.0}) {
            for (double precipitation : new double[] {-1.0, 0.0, 0.3, 2.0, 40.0}) {
                for (double humidity : new double[] {0.0, 55.0, 95.0, 120.0}) {
                    add(lines, "flat " + temperature + " " + precipitation + " " + humidity,
                            flat(temperature, precipitation, humidity), BUILT_SLOTS);
                }
            }
        }
        add(lines, "melts to nothing", melting(), BUILT_SLOTS);
        return lines;
    }

    private static List<PointSnowpack.Hour> recorded(JsonNode hourly, IntFunction<Double> wind,
            IntFunction<Double> shortwave) {
        List<PointSnowpack.Hour> series = new ArrayList<>();
        for (int i = 0; i < hourly.get("time").size(); i++) {
            series.add(new PointSnowpack.Hour(hourly.get("precipitation").get(i).asDouble(),
                    hourly.get("temperature_2m").get(i).asDouble(),
                    hourly.get("relative_humidity_2m").get(i).asDouble(), wind.apply(i), shortwave.apply(i)));
        }
        return series;
    }

    /** Knocks out {@code count} hours of the last 168, as null hours, null readings and NaN readings. */
    private static List<PointSnowpack.Hour> gaps(List<PointSnowpack.Hour> series, int count) {
        List<PointSnowpack.Hour> holed = new ArrayList<>(series);
        for (int i = 0; i < count; i++) {
            int at = holed.size() - 1 - i * 9;
            PointSnowpack.Hour hour = holed.get(at);
            holed.set(at, switch (i % 4) {
                case 0 -> null;
                case 1 -> new PointSnowpack.Hour(hour.precipitationMm(), null, hour.relativeHumidity(),
                        hour.windMs(), hour.shortwaveWm2());
                case 2 -> new PointSnowpack.Hour(Double.NaN, hour.temperatureC(), hour.relativeHumidity(),
                        hour.windMs(), hour.shortwaveWm2());
                default -> new PointSnowpack.Hour(hour.precipitationMm(), hour.temperatureC(),
                        hour.relativeHumidity(), hour.windMs(), null);
            });
        }
        return holed;
    }

    private static List<PointSnowpack.Hour> flat(double temperature, double precipitation, double humidity) {
        List<PointSnowpack.Hour> series = new ArrayList<>();
        for (int i = 0; i < 170; i++) {
            series.add(new PointSnowpack.Hour(precipitation, temperature, humidity, 6.0, 250.0));
        }
        return series;
    }

    private static List<PointSnowpack.Hour> melting() {
        List<PointSnowpack.Hour> series = new ArrayList<>(flat(-5.0, 0.7, 80.0).subList(0, 100));
        series.addAll(flat(8.0, 0.0, 90.0).subList(0, 60));
        series.addAll(flat(-1.0, 0.1, 80.0).subList(0, 10));
        return series;
    }

    private static void add(List<String> lines, String label, List<PointSnowpack.Hour> series, int[] slots) {
        for (int slot : slots) {
            lines.add(label + " @" + slot + " " + PointSnowpack.compute(series, slot)
                    .map(r -> Long.toHexString(Double.doubleToRawLongBits(r.snowWaterMm())) + " "
                            + Long.toHexString(Double.doubleToRawLongBits(r.snowfall24hCm())))
                    .orElse("none"));
        }
    }

    @Test
    @DisplayName("every series and slot returns the same bits, or the same absence")
    void sameBits() throws IOException {
        assertThat(lines()).containsExactlyElementsOf(GoldenLines.read("point-snowpack.txt"));
    }
}
