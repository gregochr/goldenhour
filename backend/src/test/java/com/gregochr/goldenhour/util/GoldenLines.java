package com.gregochr.goldenhour.util;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Objects;

/** Reads a committed golden file under {@code src/test/resources/golden-sums}. */
final class GoldenLines {

    private GoldenLines() {
    }

    static List<String> read(String name) throws IOException {
        try (InputStream in = GoldenLines.class.getResourceAsStream("/golden-sums/" + name)) {
            return new String(Objects.requireNonNull(in, name).readAllBytes(), StandardCharsets.UTF_8).lines()
                    .toList();
        }
    }
}
