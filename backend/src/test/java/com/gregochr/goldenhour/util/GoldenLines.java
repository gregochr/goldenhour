package com.gregochr.goldenhour.util;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Objects;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

/**
 * Compares {@code label | figures} lines with a committed golden file under {@code src/test/resources/golden-sums}.
 *
 * <p>Figures are compared closely, not bit for bit: {@code Math.sin}, {@code log}, {@code pow} and the like may differ
 * in their last places between processors and JDKs.
 */
final class GoldenLines {

    private static final double TOLERANCE = 0.000001;

    private GoldenLines() {
    }

    static List<String> read(String name) throws IOException {
        try (InputStream in = GoldenLines.class.getResourceAsStream("/golden-sums/" + name)) {
            return new String(Objects.requireNonNull(in, name).readAllBytes(), StandardCharsets.UTF_8).lines()
                    .toList();
        }
    }

    /**
     * Labels, {@code none} and the number of lines and figures must be exact; a number may differ by 0.000001 and a
     * time by one millisecond.
     */
    static void assertMatches(List<String> actual, String name) throws IOException {
        List<String> golden = read(name);
        assertThat(actual).hasSameSizeAs(golden);
        for (int i = 0; i < golden.size(); i++) {
            String[] expected = golden.get(i).split(" \\| ");
            String[] got = actual.get(i).split(" \\| ");
            assertThat(got[0]).isEqualTo(expected[0]);
            assertFigures(expected[0], got[1].split(" "), expected[1].split(" "));
        }
    }

    private static void assertFigures(String label, String[] got, String[] expected) {
        assertThat(got).as(label).hasSameSizeAs(expected);
        for (int i = 0; i < expected.length; i++) {
            if ("none".equals(expected[i]) || "none".equals(got[i])) {
                assertThat(got[i]).as(label).isEqualTo(expected[i]);
            } else if (expected[i].contains("T")) {
                assertThat(LocalDateTime.parse(got[i])).as(label)
                        .isCloseTo(LocalDateTime.parse(expected[i]), within(1, ChronoUnit.MILLIS));
            } else {
                assertThat(Double.parseDouble(got[i])).as(label)
                        .isCloseTo(Double.parseDouble(expected[i]), within(TOLERANCE));
            }
        }
    }
}
