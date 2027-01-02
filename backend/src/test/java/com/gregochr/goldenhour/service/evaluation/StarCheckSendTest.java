package com.gregochr.goldenhour.service.evaluation;

import com.anthropic.client.AnthropicClient;
import com.gregochr.goldenhour.config.AppConfig;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.service.evaluation.PromptReplayHarnessTest.Run;
import com.gregochr.goldenhour.service.evaluation.PromptReplayHarnessTest.StoredPrompt;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.util.List;

/**
 * Sends the star check ({@code scripts/low-cloud-blend/star-check/README.md}). <b>Spends real money</b>
 * when confirmed; does nothing unless {@code STAR_CHECK_DIR} is set, and is never run by CI's ordinary
 * build. Not a test: it asserts nothing about Claude's answers. Requests are built by the replay harness's
 * batch runner, so they are production's system prompt, schema and model settings. Resumable: the batch ids
 * are kept in {@code <dir>/batch/batches.json}, and a rerun collects them instead of sending again.
 */
@Tag("prompt-regression")
class StarCheckSendTest {

    @Test
    void sendStarCheck() throws Exception {
        String dir = setting("STAR_CHECK_DIR");
        if (dir == null || dir.isBlank()) {
            System.out.println("StarCheckSendTest: STAR_CHECK_DIR is not set; nothing done");
            return;
        }
        Path runDir = Path.of(dir);
        boolean fake = Boolean.parseBoolean(setting("STAR_CHECK_FAKE"));
        boolean confirmed = fake || Boolean.parseBoolean(setting("STAR_CHECK_CONFIRM"));
        Path outDir = runDir.resolve(fake ? "fake" : "batch");
        if (!fake && confirmed && StarCheck.finished(outDir)) {
            System.out.println("Already sent and collected: " + outDir.resolve("runs.csv") + ". Nothing sent.");
            return;
        }
        String key = setting("ANTHROPIC_API_KEY");
        if (confirmed && !fake && (key == null || key.isBlank())) {
            throw new IllegalStateException("ANTHROPIC_API_KEY must be set");
        }
        StarCheck.run(runDir, outDir, confirmed,
                fake ? prompts -> fakeReplies(runDir, prompts) : prompts -> send(key, outDir, prompts),
                System.out);
    }

    private static List<Run> send(String key, Path outDir, List<StoredPrompt> prompts) throws Exception {
        AnthropicClient client = AppConfig.anthropicClientBuilder(key).build();
        return sendWith(client, outDir, prompts, Duration.ofSeconds(30));
    }

    /**
     * The batch send, resuming whatever {@code outDir} already holds. No cache primer: it would change the
     * harness's confirmation count between a first run and a resume, and saves a few cents at most.
     */
    static List<Run> sendWith(AnthropicClient client, Path outDir, List<StoredPrompt> prompts,
            Duration poll) throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        PromptBuilder inland = new PromptBuilder();
        PromptBuilder coastal = new CoastalPromptBuilder();
        PromptReplayBatch.SystemPrompts systemPrompts = new PromptReplayBatch.SystemPrompts(
                inland.getSystemPrompt(), coastal.getSystemPrompt(), inland, coastal);
        List<PromptReplayBatch.Request> requests = PromptReplayBatch.plan(prompts, List.of(StarCheck.MODEL), 1);
        boolean resume = Files.exists(outDir.resolve(PromptReplayBatch.STATE_FILE));
        // the harness wants the exact request count confirmed; the owner's --confirm and the cap are ours
        PromptReplayBatch.Settings settings = new PromptReplayBatch.Settings(false, Duration.ZERO, poll,
                Duration.ofHours(24), resume, String.valueOf(requests.size()));
        PromptReplayBatch.Plan plan = PromptReplayBatch.preflight(settings, outDir, requests,
                List.of(StarCheck.MODEL), systemPrompts, "production", mapper, System.out);
        return new PromptReplayBatch.Runner(client, systemPrompts, settings, outDir, mapper,
                new SunsetEvaluationParser(), "production", Clock.systemUTC(),
                duration -> Thread.sleep(duration.toMillis()), System.out).run(plan);
    }

    /** Made-up replies for a dry run: 3 stars, one fewer where the blend is higher, one more where lower. */
    static List<Run> fakeReplies(Path runDir, List<StoredPrompt> prompts) throws Exception {
        var slots = StarCheck.readManifest(runDir).stream()
                .collect(java.util.stream.Collectors.toMap(StarCheck.Slot::id, s -> s));
        return prompts.stream().map(p -> {
            StarCheck.Slot slot = slots.get(p.label().substring(0, p.label().length() - 2));
            int move = slot.blend().cone() - slot.todayCone();
            boolean second = p.label().endsWith("-b") && !"chance".equals(slot.group());
            int rating = !second || Math.abs(move) < 20 ? 3 : move > 0 ? 2 : 4;
            return new Run(p.label(), StarCheck.MODEL, 1, rating, 50, 50, null, "made up", "production", "fake",
                    null, TokenUsage.EMPTY);
        }).toList();
    }

    private static String setting(String key) {
        return System.getProperty(key, System.getenv(key));
    }
}
