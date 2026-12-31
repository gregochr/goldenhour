package com.gregochr.goldenhour.service.evaluation;

import com.anthropic.models.messages.Message;
import com.anthropic.models.messages.MessageCreateParams;
import com.anthropic.models.messages.batches.BatchCreateParams;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.service.WoodlandVerdictEvaluator;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Predicate;

/**
 * Runs each case through the production bluebell and woodland batch request builders, sends the same
 * request body synchronously, parses with the production parser and writes the comparison. Never merged.
 */
final class BluebellComparisonRunner {

    static final EvaluationModel MODEL = EvaluationModel.HAIKU_55_T;

    static final int CALL_CAP = 90;

    private static final int CONCURRENCY = 4;

    private final AnthropicApiClient client;
    private final ObjectMapper mapper = new ObjectMapper();
    private final SunsetEvaluationParser parser = new SunsetEvaluationParser();
    private final WoodlandVerdictEvaluator verdicts = new WoodlandVerdictEvaluator();
    private final BatchRequestFactory factory = new BatchRequestFactory(new PromptBuilder(),
            new CoastalPromptBuilder(), new BluebellPromptBuilder(), new WoodlandPromptBuilder(verdicts));
    private final AtomicInteger calls = new AtomicInteger();
    private final AtomicLong inputTokens = new AtomicLong();
    private final AtomicLong outputTokens = new AtomicLong();

    BluebellComparisonRunner(AnthropicApiClient client) {
        this.client = client;
    }

    /** One side's answer, or the technical error that stopped it. */
    record Answer(Integer rating, String summary, String error) {
    }

    /** One case's two answers. */
    record Row(BluebellComparisonCases.Case input, int bluebellScore, String woodlandVerdict,
            Answer bluebell, Answer woodland) {

        boolean complete() {
            return bluebell.error() == null && woodland.error() == null;
        }

        int difference() {
            return woodland.rating() - bluebell.rating();
        }

        boolean withinOne() {
            return Math.abs(difference()) <= 1;
        }

        boolean agreeOnFour() {
            return (bluebell.rating() >= 4) == (woodland.rating() >= 4);
        }
    }

    int calls() {
        return calls.get();
    }

    BatchCreateParams.Request bluebellRequest(AtmosphericData data) {
        return factory.buildBluebellRequest("bluebell-comparison", MODEL, data, MODEL.getMaxTokens());
    }

    BatchCreateParams.Request woodlandRequest(AtmosphericData data) {
        return factory.buildWoodlandRequest("woodland-comparison", MODEL, data, MODEL.getMaxTokens());
    }

    /** The batch request's body as a synchronous request: same fields, no batch envelope. */
    static MessageCreateParams toMessageParams(BatchCreateParams.Request request) {
        BatchCreateParams.Request.Params batch = request.params();
        MessageCreateParams.Builder params = MessageCreateParams.builder()
                .model(batch.model())
                .maxTokens(batch.maxTokens())
                .systemOfTextBlockParams(batch.system().orElseThrow().asTextBlockParams())
                .messages(batch.messages());
        batch.outputConfig().ifPresent(params::outputConfig);
        batch.thinking().ifPresent(params::thinking);
        return params.build();
    }

    List<Row> run(List<BluebellComparisonCases.Case> cases) throws InterruptedException, ExecutionException {
        ExecutorService pool = Executors.newFixedThreadPool(CONCURRENCY);
        try {
            List<Future<Row>> futures = new ArrayList<>();
            for (BluebellComparisonCases.Case input : cases) {
                futures.add(pool.submit(() -> runCase(input)));
            }
            List<Row> rows = new ArrayList<>();
            for (Future<Row> future : futures) {
                rows.add(future.get());
            }
            return rows;
        } finally {
            pool.shutdownNow();
        }
    }

    private Row runCase(BluebellComparisonCases.Case input) {
        AtmosphericData data = input.data();
        var metrics = new WoodlandVerdictEvaluator.WoodlandMetrics(input.low(), input.mid(),
                input.visibility(), data.weather().precipitationMm(), data.weather().windSpeedMs());
        return new Row(input, data.bluebellConditionScore().overall(),
                verdicts.determineVerdict(metrics).name(),
                ask(bluebellRequest(data), true), ask(woodlandRequest(data), false));
    }

    private Answer ask(BatchCreateParams.Request request, boolean bluebell) {
        try {
            String text = send(toMessageParams(request));
            Integer rating;
            String summary;
            if (bluebell) {
                var parsed = parser.parseBluebellEvaluation(text, mapper);
                rating = parsed.rating();
                summary = parsed.summary();
            } else {
                var parsed = parser.parseWoodlandEvaluation(text, mapper);
                rating = parsed.rating();
                summary = parsed.summary();
            }
            if (rating == null || rating < 1 || rating > 5) {
                return new Answer(null, summary, "rating missing or out of range: " + rating);
            }
            return new Answer(rating, summary, null);
        } catch (RuntimeException e) {
            return new Answer(null, null, e.getClass().getSimpleName() + ": " + e.getMessage());
        }
    }

    /** The one door to the paid API: refuses the call that would pass the cap. */
    String send(MessageCreateParams params) {
        if (calls.getAndUpdate(n -> Math.min(n + 1, CALL_CAP)) >= CALL_CAP) {
            throw new IllegalStateException("call cap of " + CALL_CAP + " reached");
        }
        Message response = client.createMessage(params);
        TokenUsage usage = TokenUsage.from(response.usage());
        inputTokens.addAndGet(usage.inputTokens() + usage.cacheCreationInputTokens()
                + usage.cacheReadInputTokens());
        outputTokens.addAndGet(usage.outputTokens());
        ModelRequestSupport.checkStopReason(response);
        return response.content().stream()
                .filter(block -> block.isText())
                .map(block -> block.asText().text())
                .findFirst()
                .orElseThrow(() -> new IllegalStateException("no text block in the reply"));
    }

    /** Writes results.json and results.md into the directory. */
    void write(List<Row> rows, Path directory) throws IOException {
        Files.createDirectories(directory);
        Map<String, Object> totals = new LinkedHashMap<>();
        totals.put("all", totals(rows, row -> true));
        totals.put("sunriseOnly", totals(rows, row -> row.input().event().name().equals("SUNRISE")));
        totals.put("borderlineOnly", totals(rows, row -> row.input().borderline()));

        List<Map<String, Object>> results = new ArrayList<>();
        for (Row row : rows) {
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("label", row.input().label());
            out.put("borderline", row.input().borderline());
            out.put("when", row.input().eventTime() + " " + row.input().event());
            out.put("weather", weather(row.input()));
            out.put("bluebellConditionScore", row.bluebellScore());
            out.put("woodlandVerdict", row.woodlandVerdict());
            out.put("bluebellRating", row.bluebell().rating());
            out.put("woodlandRating", row.woodland().rating());
            out.put("difference", row.complete() ? row.difference() : null);
            out.put("agreeOnFour", row.complete() ? row.agreeOnFour() : null);
            out.put("bluebellSummary", row.bluebell().summary());
            out.put("woodlandSummary", row.woodland().summary());
            out.put("bluebellError", row.bluebell().error());
            out.put("woodlandError", row.woodland().error());
            results.add(out);
        }
        Map<String, Object> document = new LinkedHashMap<>();
        document.put("model", MODEL.name());
        document.put("calls", calls.get());
        document.put("inputTokens", inputTokens.get());
        document.put("outputTokens", outputTokens.get());
        document.put("totals", totals);
        document.put("results", results);
        Files.writeString(directory.resolve("results.json"),
                mapper.writerWithDefaultPrettyPrinter().writeValueAsString(document), StandardCharsets.UTF_8);
        Files.writeString(directory.resolve("results.md"), markdown(rows, totals), StandardCharsets.UTF_8);
    }

    private static Map<String, Object> totals(List<Row> rows, Predicate<Row> subset) {
        List<Row> chosen = rows.stream().filter(subset).filter(Row::complete).toList();
        int n = chosen.size();
        Map<String, Object> totals = new LinkedHashMap<>();
        totals.put("compared", n);
        if (n == 0) {
            return totals;
        }
        totals.put("withinOneStarPercent", percent(chosen, Row::withinOne));
        totals.put("agreeOnFourPercent", percent(chosen, Row::agreeOnFour));
        totals.put("bothPercent", percent(chosen, row -> row.withinOne() && row.agreeOnFour()));
        totals.put("meanDifferenceWoodlandMinusBluebell",
                Math.round(chosen.stream().mapToInt(Row::difference).average().orElse(0) * 100) / 100.0);
        totals.put("woodlandHigher", chosen.stream().filter(row -> row.difference() > 0).count());
        totals.put("same", chosen.stream().filter(row -> row.difference() == 0).count());
        totals.put("woodlandLower", chosen.stream().filter(row -> row.difference() < 0).count());
        return totals;
    }

    private static double percent(List<Row> rows, Predicate<Row> test) {
        return Math.round(rows.stream().filter(test).count() * 1000.0 / rows.size()) / 10.0;
    }

    private static String weather(BluebellComparisonCases.Case c) {
        return String.format(Locale.ROOT,
                "cloud %d/%d/%d, vis %d m, wind %.1f m/s, rain %.1f (before %.1f) mm, %.1f/%.1f C, RH %d%%",
                c.low(), c.mid(), c.high(), c.visibility(), c.windMs(), c.rainMm(), c.beforeMm(), c.temp(),
                c.dew(), c.humidity());
    }

    private String markdown(List<Row> rows, Map<String, Object> totals) {
        StringBuilder md = new StringBuilder("## Bluebell prompt against woodland prompt (" + MODEL.name()
                + ")\n\nDifference is woodland minus bluebell. Calls: " + calls.get() + ", input tokens: "
                + inputTokens.get() + ", output tokens: " + outputTokens.get() + ".\n\n");
        totals.forEach((name, value) -> md.append("- **").append(name).append("**: ").append(value).append('\n'));
        md.append("\n| Case | Event | Key weather | Verdict | Bluebell | Woodland | Diff | Same side of 4 |"
                + " Bluebell summary | Woodland summary |\n|---|---|---|---|---|---|---|---|---|---|\n");
        for (Row row : rows) {
            md.append("| ").append(row.input().label()).append(row.input().borderline() ? " *" : "")
                    .append(" | ").append(row.input().eventTime().toLocalDate()).append(' ')
                    .append(row.input().event())
                    .append(" | ").append(weather(row.input()))
                    .append(" | ").append(row.woodlandVerdict())
                    .append(" | ").append(row.bluebell().error() == null ? row.bluebell().rating() : "error")
                    .append(" | ").append(row.woodland().error() == null ? row.woodland().rating() : "error")
                    .append(" | ").append(row.complete() ? String.format(Locale.ROOT, "%+d", row.difference()) : "")
                    .append(" | ").append(row.complete() ? (row.agreeOnFour() ? "yes" : "NO") : "")
                    .append(" | ").append(cell(row.bluebell()))
                    .append(" | ").append(cell(row.woodland())).append(" |\n");
        }
        return md.append("\n\\* designed as a borderline 3 or 4 star case.\n").toString();
    }

    private static String cell(Answer answer) {
        String text = answer.error() == null ? answer.summary() : answer.error();
        return text == null ? "" : text.replace("|", "/").replaceAll("\\s+", " ");
    }
}
