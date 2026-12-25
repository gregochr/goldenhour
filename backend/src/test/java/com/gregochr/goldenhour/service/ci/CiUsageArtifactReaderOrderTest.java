package com.gregochr.goldenhour.service.ci;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.stream.Collectors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The order of {@link CiUsageArtifactReader}'s refusals: a file that breaks every rule is mended one rule at a time.
 */
class CiUsageArtifactReaderOrderTest {

    private final CiUsageArtifactReader reader = new CiUsageArtifactReader();
    private final Map<String, String> header = new LinkedHashMap<>();
    private final Map<String, String> model = new LinkedHashMap<>();

    private static String object(Map<String, String> fields) {
        return fields.entrySet().stream().map(e -> "\"" + e.getKey() + "\":" + e.getValue())
                .collect(Collectors.joining(",", "{", "}"));
    }

    private byte[] zip(String models) throws IOException {
        Map<String, String> doc = new LinkedHashMap<>(header);
        doc.put("models", models);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(out)) {
            zip.putNextEntry(new ZipEntry(CiUsageArtifactReader.entryName("sky")));
            zip.write(object(doc).getBytes(StandardCharsets.UTF_8));
            zip.closeEntry();
        }
        return out.toByteArray();
    }

    private void assertRefused(String models, String message) throws IOException {
        byte[] zip = zip(models);

        assertThatThrownBy(() -> reader.read(zip, "sky", 7L, 2))
                .isExactlyInstanceOf(InvalidArtifactException.class)
                .hasMessage(message);
    }

    private void refusedThenMend(Map<String, String> fields, String key, String mended, String message)
            throws IOException {
        assertRefused(fields == header ? "null" : "[" + object(model) + "]", message);
        fields.put(key, mended);
    }

    @Test
    @DisplayName("header first, then each model's rules in turn")
    void refusalOrder() throws IOException, InvalidArtifactException {
        header.put("schema", "9");
        header.put("suite", "\"ask\"");
        header.put("runId", "8");
        header.put("runAttempt", "3");
        header.put("cases", "-1");
        header.put("failed", "-1");

        refusedThenMend(header, "schema", "1", "unsupported schema");
        refusedThenMend(header, "suite", "\"sky\"", "the suite does not match");
        refusedThenMend(header, "runId", "7", "the run id does not match the API's");
        refusedThenMend(header, "runAttempt", "2", "the run attempt does not match the API's");
        refusedThenMend(header, "cases", "1", "cases is out of range");
        refusedThenMend(header, "failed", "0", "failed is out of range");
        assertRefused("null", "models is missing");
        assertRefused("[" + "null,".repeat(10) + "null]", "more than 10 models");

        model.put("model", "\"BAD\"");
        for (String key : new String[] {"calls", "erroredCalls"}) {
            model.put(key, "-1");
        }
        model.put("cacheWrite", "-1");
        model.put("cacheWrite1h", "-1");
        model.put("input", "-1");
        model.put("output", "-1");
        model.put("cacheRead", "-1");
        refusedThenMend(model, "model", "\"m\"", "a model id is missing or malformed");
        refusedThenMend(model, "calls", "1", "calls is missing or out of range");
        refusedThenMend(model, "erroredCalls", "0", "erroredCalls is missing or out of range");
        refusedThenMend(model, "cacheWrite", "5", "cacheWrite is missing or out of range");
        refusedThenMend(model, "cacheWrite1h", "6", "cacheWrite1h is missing or out of range");
        refusedThenMend(model, "cacheWrite1h", "5", "cacheWrite1h exceeds cacheWrite");
        refusedThenMend(model, "input", "1", "input is missing or out of range");
        refusedThenMend(model, "output", "2", "output is missing or out of range");
        refusedThenMend(model, "cacheRead", "3", "cacheRead is missing or out of range");

        assertRefused("[" + object(model) + "," + object(model) + "]", "a model is listed twice");
        assertThat(reader.read(zip("[" + object(model) + "]"), "sky", 7L, 2).models())
                .containsExactly(new CiUsageArtifactReader.ModelUsage("m", 1, 0, 1L, 2L, 3L, 5L, 5L));
    }
}
