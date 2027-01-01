package com.gregochr.goldenhour.service.evaluation;

import com.anthropic.client.AnthropicClient;
import com.github.tomakehurst.wiremock.junit5.WireMockExtension;
import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.integration.WireMockAnthropicClientTestConfiguration;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.CloudApproachData;
import com.gregochr.goldenhour.model.DirectionalCloudData;
import com.gregochr.goldenhour.model.SolarCloudTrend;
import com.gregochr.goldenhour.model.SolarCloudTrend.SolarCloudSlot;
import com.gregochr.goldenhour.model.UpwindCloudSample;
import com.gregochr.goldenhour.service.evaluation.PromptReplayHarnessTest.Run;
import com.gregochr.goldenhour.service.evaluation.PromptReplayHarnessTest.StoredPrompt;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.ObjectMapper;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.concurrent.atomic.AtomicInteger;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.post;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.wireMockConfig;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

/** The star check's gates and a dry run from made-up export rows to the report. Nothing reaches Anthropic. */
class StarCheckTest {

    private static final Path SCRIPTS = Path.of("..", "scripts", "low-cloud-blend", "star-check").toAbsolutePath();
    private static final ObjectMapper JSON = new ObjectMapper();

    @RegisterExtension
    static final WireMockExtension WIRE_MOCK = WireMockExtension.newInstance()
            .options(wireMockConfig().dynamicPort())
            .build();

    @TempDir
    Path dir;

    private final ByteArrayOutputStream console = new ByteArrayOutputStream();
    private final PrintStream out = new PrintStream(console, true, StandardCharsets.UTF_8);

    private static String message(int cone, int far) {
        List<SolarCloudSlot> slots = List.of(new SolarCloudSlot(3, cone, 40, 40), new SolarCloudSlot(2, cone, 40, 40),
                new SolarCloudSlot(1, cone, 40, 40), new SolarCloudSlot(0, cone, 40, 40));
        return new PromptBuilder().buildUserMessage(TestAtmosphericData.builder()
                .directionalCloud(new DirectionalCloudData(cone, 30, 20, 10, 10, 10, far))
                .cloudApproach(new CloudApproachData(new SolarCloudTrend(slots),
                        new UpwindCloudSample(40, 270, 20, 30)))
                .build());
    }

    private static String inlandHash() {
        return PromptHash.sha256Hex(new PromptBuilder().getSystemPrompt());
    }

    /** A run folder as choose.py writes one, with one slot per {group, todayCone, blendCone}. */
    private Path runDir(String hash, int recordedCone, String... groups) throws IOException {
        Path run = Files.createDirectories(dir.resolve("run"));
        Files.createDirectories(run.resolve("messages"));
        StringBuilder manifest = new StringBuilder("evaluation_id,group,location_id,target_date,target_type,"
                + "days_ahead,prompt_hash,today_cone,today_far,blend_cone,blend_far,trend_t3,trend_t2,trend_t1,"
                + "upwind_now,upwind_event\r\n");
        for (int i = 0; i < groups.length; i++) {
            manifest.append(100 + i).append(',').append(groups[i]).append(",1,2027-01-04,SUNSET,2,").append(hash)
                    .append(',').append(recordedCone).append(",10,70,60,70,70,70,,\r\n");
            Files.writeString(run.resolve("messages/" + (100 + i) + ".txt"), message(20, 10));
        }
        Files.writeString(run.resolve("manifest.csv"), manifest);
        return run;
    }

    @Test
    @DisplayName("without confirmation nothing is sent; with it the sender is called once")
    void confirmation() throws Exception {
        Path run = runDir(inlandHash(), 20, "higher", "chance");
        AtomicInteger calls = new AtomicInteger();
        StarCheck.Sender sender = prompts -> {
            calls.incrementAndGet();
            return StarCheckSendTest.fakeReplies(run, prompts);
        };

        assertThat(StarCheck.run(run, run.resolve("batch"), false, sender, out)).isEmpty();
        assertThat(calls).hasValue(0);
        assertThat(console.toString()).contains("Estimated cost $0.00", "Nothing sent");

        assertThat(StarCheck.run(run, run.resolve("batch"), true, sender, out)).hasSize(4);
        assertThat(calls).hasValue(1);
        assertThat(run.resolve("batch/cost.txt")).content().contains("Actual cost of the 4 replies");
        assertThat(StarCheck.finished(run.resolve("batch"))).isTrue();
        // the blend's slot changes, the chance slot is today's message twice
        assertThat(run.resolve("prompts/100-b.inland.txt")).content().contains("Low 70%");
        assertThat(run.resolve("prompts/101-b.inland.txt")).hasSameTextualContentAs(
                run.resolve("prompts/101-a.inland.txt"));
    }

    @Test
    @DisplayName("a message that does not round-trip, a foreign prompt hash or a wrong figure sends nothing")
    void gate() throws Exception {
        Path run = runDir(inlandHash(), 20, "higher", "lower");
        Files.writeString(run.resolve("messages/101.txt"),
                message(20, 10).replace("azimuth): Low 10%", "azimuth): Low 10% [odd]"));
        assertThatThrownBy(() -> StarCheck.prepare(run)).hasMessageContaining("101:")
                .hasMessageContaining("same bytes");
        assertThat(run.resolve("prompts")).doesNotExist();

        assertThatThrownBy(() -> StarCheck.prepare(runDir("abc", 20, "higher")))
                .hasMessageContaining("system prompt is not this checkout's");
        assertThatThrownBy(() -> StarCheck.prepare(runDir(inlandHash(), 21, "higher")))
                .hasMessageContaining("not the recorded today figure");
    }

    @Test
    @DisplayName("an estimate above one dollar is refused even when confirmed")
    void cap() throws Exception {
        Path run = runDir(inlandHash(), 20, java.util.Collections.nCopies(1500, "higher").toArray(String[]::new));
        assertThatThrownBy(() -> StarCheck.run(run, run.resolve("batch"), true, p -> {
            throw new AssertionError("sent");
        }, out)).hasMessageContaining("above $1.0");
    }

    @Test
    @DisplayName("the batch goes to Haiku 5.5 (thinking) with production's settings, and a rerun does not resend")
    void batchSendAndResume() throws Exception {
        WIRE_MOCK.resetAll();
        AnthropicClient client = new WireMockAnthropicClientTestConfiguration()
                .wireMockAnthropicClient("http://localhost:" + WIRE_MOCK.getPort());
        List<StoredPrompt> prompts = List.of(new StoredPrompt("1-a", false, "A"), new StoredPrompt("1-b", false, "B"));
        stubBatchApi();
        Path outDir = dir.resolve("batch");

        StarCheckSendTest.sendWith(client, outDir, prompts, Duration.ZERO);
        List<Run> second = StarCheckSendTest.sendWith(client, outDir, prompts, Duration.ZERO);

        var creates = WIRE_MOCK.findAll(postRequestedFor(urlPathEqualTo("/v1/messages/batches")));
        assertThat(creates).hasSize(1);
        var params = JSON.readTree(creates.getFirst().getBodyAsString()).path("requests").get(0).path("params");
        assertThat(params.path("model").asString()).isEqualTo("claude-haiku-5-5");
        assertThat(params.path("max_tokens").asInt()).isEqualTo(4096);
        assertThat(params.path("output_config").path("effort").asString()).isEqualTo("medium");
        assertThat(params.has("thinking")).isFalse();
        assertThat(params.path("system").get(0).path("text").asString())
                .isEqualTo(new PromptBuilder().getSystemPrompt());
        assertThat(second).hasSize(2);
    }

    private static void stubBatchApi() {
        String batch = "{\"id\":\"msgbatch_1\",\"type\":\"message_batch\",\"processing_status\":\"ended\","
                + "\"request_counts\":{\"processing\":0,\"succeeded\":0,\"errored\":0,\"canceled\":0,\"expired\":0},"
                + "\"created_at\":\"2027-01-01T10:00:00Z\",\"expires_at\":\"2027-01-02T10:00:00Z\","
                + "\"ended_at\":\"2027-01-01T10:30:00Z\",\"archived_at\":null,\"cancel_initiated_at\":null,"
                + "\"results_url\":\"http://localhost/results\"}";
        WIRE_MOCK.stubFor(post(urlPathEqualTo("/v1/messages/batches")).willReturn(json(batch)));
        WIRE_MOCK.stubFor(get(urlPathEqualTo("/v1/messages/batches/msgbatch_1")).willReturn(json(batch)));
        WIRE_MOCK.stubFor(get(urlPathEqualTo("/v1/messages/batches/msgbatch_1/results"))
                .willReturn(aResponse().withHeader("Content-Type", "application/x-jsonl").withBody("")));
    }

    private static com.github.tomakehurst.wiremock.client.ResponseDefinitionBuilder json(String body) {
        return aResponse().withHeader("Content-Type", "application/json").withBody(body);
    }

    @Test
    @DisplayName("dry run: made-up export, choose.py, rewrite, fake replies, analyse.py")
    void dryRun() throws Exception {
        assumeTrue(new ProcessBuilder("python3", "--version").start().waitFor() == 0);
        Path export = dir.resolve("night.jsonl");
        Files.write(export, madeUpExport());
        Path run = dir.resolve("run");

        python("choose.py", export.toString(), "--out", run.toString());
        List<StoredPrompt> prompts = StarCheck.prepare(run);
        StarCheck.run(run, run.resolve("fake"), true, p -> StarCheckSendTest.fakeReplies(run, p), out);
        String report = python("analyse.py", run.toString(), "--runs", run.resolve("fake/runs.csv").toString());

        assertThat(prompts).hasSize(2 * (50 * 4 + 20 * 2));
        assertThat(report).contains("SWITCH ON two and three days ahead:", "Actual cost");
        assertThat(console.toString()).contains("480 requests on HAIKU_55_T", "Estimated cost $0.");
        System.out.println(console);
        System.out.println(report);
    }

    private String python(String script, String... args) throws Exception {
        List<String> command = new ArrayList<>(List.of("python3", "-I", SCRIPTS.resolve(script).toString()));
        command.addAll(List.of(args));
        // choose.py refuses paths outside the folder it is run from
        Process process = new ProcessBuilder(command).directory(dir.toFile()).redirectErrorStream(true).start();
        String output = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        assertThat(process.waitFor()).as(output).isZero();
        return output;
    }

    private static List<String> madeUpExport() {
        Random random = new Random(1);
        List<String> lines = new ArrayList<>();
        for (int i = 0; i < 1500; i++) {
            int today = random.nextInt(81);
            int blend = random.nextInt(81);
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("evaluation_id", 1000 + i);
            row.put("location_id", i % 60);
            row.put("place", "Place " + i % 60);
            row.put("target_date", "2027-01-" + (10 + i / 120));
            row.put("target_type", (i / 60) % 2 == 0 ? TargetType.SUNRISE.name() : TargetType.SUNSET.name());
            row.put("days_ahead", i % 5 == 0 ? 3 : 2);
            row.put("prompt_hash", inlandHash());
            row.put("today_cone", today);
            row.put("today_far", 10);
            row.put("blend_cone", blend);
            row.put("blend_far", 15);
            row.put("trend_t3", blend);
            row.put("trend_t2", blend);
            row.put("trend_t1", blend);
            row.put("upwind_now", i % 7 == 0 ? null : 20);
            row.put("upwind_event", i % 7 == 0 ? null : 25);
            row.put("rating", 3);
            row.put("user_message", message(today, 10));
            lines.add(JSON.writeValueAsString(row));
        }
        return lines;
    }
}
