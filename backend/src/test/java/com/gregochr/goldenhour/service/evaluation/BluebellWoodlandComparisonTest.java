package com.gregochr.goldenhour.service.evaluation;

import com.anthropic.client.okhttp.AnthropicOkHttpClient;
import com.gregochr.goldenhour.testsupport.promptusage.RecordingAnthropicApiClient;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * One-off paid comparison (real API, about 80 calls): would an enclosed bluebell wood's stars change under the
 * woodland prompt? Fails only on a technical error, never on the result. Never merged.
 */
@Tag("prompt-regression")
class BluebellWoodlandComparisonTest {

    @Test
    void compareBluebellAndWoodlandPrompts() throws Exception {
        String apiKey = System.getProperty("ANTHROPIC_API_KEY", System.getenv("ANTHROPIC_API_KEY"));
        if (apiKey == null || apiKey.isBlank()) {
            throw new IllegalStateException(
                    "ANTHROPIC_API_KEY must be set as a system property or environment variable");
        }
        BluebellComparisonRunner runner = new BluebellComparisonRunner(
                new RecordingAnthropicApiClient(AnthropicOkHttpClient.builder().apiKey(apiKey).build()));

        List<BluebellComparisonRunner.Row> rows = runner.run(BluebellComparisonCases.all());
        runner.write(rows, Path.of("target", "bluebell-comparison"));

        List<String> errors = rows.stream()
                .filter(row -> !row.complete())
                .map(row -> row.input().label() + ": " + row.bluebell().error() + " / " + row.woodland().error())
                .toList();
        assertTrue(errors.isEmpty(), "Technical errors (the report still holds the other cases): " + errors);
    }
}
