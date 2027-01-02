package com.gregochr.goldenhour.service.evaluation;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.service.evaluation.PromptReplayHarnessTest.Run;
import com.gregochr.goldenhour.service.evaluation.PromptReplayHarnessTest.StoredPrompt;

import java.io.IOException;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Stream;

/**
 * The star check's preparation and gates: reads what {@code scripts/low-cloud-blend/star-check/choose.py}
 * chose, rewrites every message, proves the rewrite, prices the requests and refuses to send without
 * confirmation or above the cap. The sending itself is the replay harness's Batch mode.
 */
final class StarCheck {

    static final EvaluationModel MODEL = EvaluationModel.HAIKU_55_T;
    static final double CAP_DOLLARS = 1.0;
    /** Deliberately low (Haiku 5.5 counts more tokens than 3.5 characters each), so the estimate is high. */
    static final double CHARS_PER_TOKEN = 3.0;
    /** Measured for this model on stored sky prompts (far-term-haiku-55-thinking-plan.md, Phase 0). */
    static final int EXPECTED_OUTPUT_TOKENS = 771;

    private StarCheck() {
    }

    /** One chosen slot: the manifest's columns the rewrite needs. */
    record Slot(String id, String group, String promptHash, int todayCone, int todayFar,
            StarCheckRewrite.Blend blend) {
    }

    /** How the requests are sent; the real one is the harness's batch runner. */
    interface Sender {
        List<Run> send(List<StoredPrompt> prompts) throws Exception;
    }

    static List<Slot> readManifest(Path runDir) throws IOException {
        List<String> lines = Files.readAllLines(runDir.resolve("manifest.csv"), StandardCharsets.UTF_8);
        List<String> header = List.of(lines.getFirst().split(",", -1));
        List<Slot> slots = new ArrayList<>();
        for (String line : lines.subList(1, lines.size())) {
            String[] cells = line.split(",", -1);
            Map<String, String> row = new HashMap<>();
            for (int i = 0; i < header.size(); i++) {
                row.put(header.get(i), cells[i]);
            }
            slots.add(new Slot(row.get("evaluation_id"), row.get("group"), row.get("prompt_hash"),
                    Integer.parseInt(row.get("today_cone")), Integer.parseInt(row.get("today_far")),
                    new StarCheckRewrite.Blend(Integer.parseInt(row.get("blend_cone")),
                            Integer.parseInt(row.get("blend_far")), optional(row.get("trend_t3")),
                            optional(row.get("trend_t2")), optional(row.get("trend_t1")),
                            optional(row.get("upwind_now")), optional(row.get("upwind_event")))));
        }
        if (slots.isEmpty()) {
            throw new IllegalStateException("the manifest has no slots");
        }
        return slots;
    }

    private static Integer optional(String value) {
        return value.isEmpty() ? null : Integer.valueOf(value);
    }

    /**
     * The requests, two per slot ({@code <id>-a} today's message, {@code <id>-b} the blend's, or today's
     * again for the chance group). Every message is checked first: any that does not come back byte for
     * byte from its own figures, or does not match its recorded figures or this checkout's system prompt,
     * stops everything.
     */
    static List<StoredPrompt> prepare(Path runDir) throws IOException {
        String inland = PromptHash.sha256Hex(new PromptBuilder().getSystemPrompt());
        String coastal = PromptHash.sha256Hex(new CoastalPromptBuilder().getSystemPrompt());
        List<StoredPrompt> prompts = new ArrayList<>();
        List<String> problems = new ArrayList<>();
        for (Slot slot : readManifest(runDir)) {
            try {
                String message = Files.readString(runDir.resolve("messages").resolve(slot.id() + ".txt"),
                        StandardCharsets.UTF_8);
                if (!inland.equals(slot.promptHash()) && !coastal.equals(slot.promptHash())) {
                    throw new IllegalArgumentException("its system prompt is not this checkout's: check out the"
                            + " release production is running");
                }
                if (!StarCheckRewrite.rewriteWithOwn(message).equals(message)) {
                    throw new IllegalArgumentException("its own figures do not give back the same bytes");
                }
                var own = StarCheckRewrite.parse(message).directional();
                if (own.solarLowCloudPercent() != slot.todayCone()
                        || !Integer.valueOf(slot.todayFar()).equals(own.farSolarLowCloudPercent())) {
                    throw new IllegalArgumentException("the message's cone or far is not the recorded today figure");
                }
                String second = "chance".equals(slot.group())
                        ? message : StarCheckRewrite.rewrite(message, slot.blend());
                boolean isCoastal = coastal.equals(slot.promptHash());
                prompts.add(new StoredPrompt(slot.id() + "-a", isCoastal, message));
                prompts.add(new StoredPrompt(slot.id() + "-b", isCoastal, second));
            } catch (IllegalArgumentException e) {
                problems.add(slot.id() + ": " + e.getMessage());
            }
        }
        if (!problems.isEmpty()) {
            throw new IllegalStateException("Nothing is sent. " + problems.size() + " message(s) failed the gate:\n"
                    + String.join("\n", problems.subList(0, Math.min(20, problems.size()))));
        }
        writePrompts(runDir, prompts);
        return prompts;
    }

    private static void writePrompts(Path runDir, List<StoredPrompt> prompts) throws IOException {
        Path dir = Files.createDirectories(runDir.resolve("prompts"));
        try (Stream<Path> old = Files.list(dir)) {
            for (Path file : old.toList()) {
                Files.delete(file);
            }
        }
        for (StoredPrompt p : prompts) {
            Files.writeString(dir.resolve(p.label() + (p.coastal() ? ".coastal.txt" : ".inland.txt")),
                    p.userMessage(), StandardCharsets.UTF_8);
        }
    }

    /** {expected, ceiling} dollars at batch prices, with no cache discount on input. */
    static double[] estimate(List<StoredPrompt> prompts) {
        int inland = new PromptBuilder().getSystemPrompt().length();
        int coastal = new CoastalPromptBuilder().getSystemPrompt().length();
        double expected = 0;
        double ceiling = 0;
        for (StoredPrompt p : prompts) {
            long input = Math.round(((p.coastal() ? coastal : inland) + p.userMessage().length()) / CHARS_PER_TOKEN);
            expected += PromptReplayBatch.cost(MODEL, new TokenUsage(input, EXPECTED_OUTPUT_TOKENS, 0, 0), true);
            ceiling += PromptReplayBatch.cost(MODEL, new TokenUsage(input, MODEL.getMaxTokens(), 0, 0), true);
        }
        return new double[] {expected, ceiling};
    }

    /**
     * Prepares, prints the estimate and, only when {@code confirmed} and within the cap, sends. Returns
     * the rows, or an empty list when nothing was sent.
     */
    static List<Run> run(Path runDir, Path outDir, boolean confirmed, Sender sender, PrintStream out)
            throws Exception {
        List<StoredPrompt> prompts = prepare(runDir);
        double[] cost = estimate(prompts);
        out.printf(Locale.ROOT, "Gate passed: every message comes back byte for byte from its own figures.%n"
                + "%d requests on %s (batch prices).%nEstimated cost $%.2f (%.1f characters a token, %d output"
                + " tokens a reply, no cache discount); every reply at max_tokens: $%.2f.%n",
                prompts.size(), MODEL.name(), cost[0], CHARS_PER_TOKEN, EXPECTED_OUTPUT_TOKENS, cost[1]);
        if (cost[0] > CAP_DOLLARS) {
            throw new IllegalStateException("Refusing to send: the estimate is above $" + CAP_DOLLARS);
        }
        if (!confirmed) {
            out.println("Nothing sent. Run again with --confirm to send.");
            return List.of();
        }
        List<Run> runs = sender.send(prompts);
        Files.createDirectories(outDir);
        PromptReplayHarnessTest.write(outDir, runs, prompts, List.of(MODEL), 1, "production");
        double actual = runs.stream().mapToDouble(r -> PromptReplayBatch.cost(r.model(), r.usage(), true)).sum();
        Files.writeString(outDir.resolve("cost.txt"), String.format(Locale.ROOT,
                "Actual cost of the %d replies: $%.3f at batch prices, from their token counts. Estimate"
                + " beforehand: $%.2f.%n",
                runs.size(), actual, cost[0]), StandardCharsets.UTF_8);
        return runs;
    }

    /** True when {@code outDir} already holds a finished set of replies, so nothing more is sent. */
    static boolean finished(Path outDir) throws IOException {
        Path runs = outDir.resolve("runs.csv");
        return Files.exists(runs) && !Files.readString(runs, StandardCharsets.UTF_8).contains("BatchNotCollected");
    }
}
