package com.gregochr.goldenhour.service.evaluation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.RETURNS_DEEP_STUBS;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.anthropic.core.ObjectMappers;
import com.anthropic.models.messages.ContentBlock;
import com.anthropic.models.messages.Message;
import com.anthropic.models.messages.MessageCreateParams;
import com.anthropic.models.messages.TextBlock;
import com.anthropic.models.messages.batches.BatchCreateParams;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.AtmosphericData;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Free checks of the comparison harness, with a stubbed client. Never merged. */
class BluebellComparisonHarnessTest {

    private static AnthropicApiClient stubbedClient() {
        Message message = mock(Message.class, RETURNS_DEEP_STUBS);
        TextBlock text = TextBlock.builder()
                .text("{\"rating\":3,\"summary\":\"Fair light if in flower.\"}")
                .citations(List.of())
                .build();
        when(message.content()).thenReturn(List.of(ContentBlock.ofText(text)));
        when(message.stopReason()).thenReturn(Optional.empty());
        when(message.usage().inputTokens()).thenReturn(10L);
        when(message.usage().outputTokens()).thenReturn(5L);
        when(message.usage().cacheCreationInputTokens()).thenReturn(Optional.empty());
        when(message.usage().cacheReadInputTokens()).thenReturn(Optional.empty());
        when(message.usage().cacheCreation()).thenReturn(Optional.empty());
        AnthropicApiClient client = mock(AnthropicApiClient.class);
        when(client.createMessage(any())).thenReturn(message);
        return client;
    }

    @Test
    void fortyDistinctCasesInsideTheSeason() {
        List<BluebellComparisonCases.Case> cases = BluebellComparisonCases.all();

        assertThat(cases).hasSize(40);
        assertThat(cases).extracting(BluebellComparisonCases.Case::label).doesNotHaveDuplicates();
        assertThat(cases.stream().filter(BluebellComparisonCases.Case::borderline).count())
                .isGreaterThanOrEqualTo(14);
        assertThat(cases).allSatisfy(c -> {
            assertThat(c.eventTime().toLocalDate())
                    .isBetween(LocalDate.of(2027, 4, 18), LocalDate.of(2027, 5, 18));
            assertThat(c.dew()).isLessThanOrEqualTo(c.temp());
            assertThat(c.humidity()).isBetween(30, 100);
            assertThat(c.event()).isIn(TargetType.SUNRISE, TargetType.SUNSET);
        });
    }

    @Test
    void everyCaseBuildsBothProductionRequestsAndSendsTheSameBody() {
        BluebellComparisonRunner runner = new BluebellComparisonRunner(stubbedClient());

        for (BluebellComparisonCases.Case input : BluebellComparisonCases.all()) {
            AtmosphericData data = input.data();
            for (BatchCreateParams.Request request
                    : List.of(runner.bluebellRequest(data), runner.woodlandRequest(data))) {
                MessageCreateParams sent = BluebellComparisonRunner.toMessageParams(request);
                assertThat((Object) ObjectMappers.jsonMapper().valueToTree(sent._body()))
                        .isEqualTo(ObjectMappers.jsonMapper().valueToTree(request.params()));
                assertThat(sent.model().asString()).isEqualTo(BluebellComparisonRunner.MODEL.getModelId());
                assertThat(sent.maxTokens()).isEqualTo(4096);
            }
        }
    }

    @Test
    void aFullRunMakesEightyCallsAndWritesBothReports(@TempDir Path directory) throws Exception {
        AnthropicApiClient client = stubbedClient();
        BluebellComparisonRunner runner = new BluebellComparisonRunner(client);

        List<BluebellComparisonRunner.Row> rows = runner.run(BluebellComparisonCases.all());
        runner.write(rows, directory);

        verify(client, times(80)).createMessage(any());
        assertThat(rows).hasSize(40).allMatch(BluebellComparisonRunner.Row::complete);
        assertThat(Files.readString(directory.resolve("results.json")))
                .contains("\"withinOneStarPercent\" : 100.0", "\"calls\" : 80", "\"inputTokens\" : 800");
        assertThat(Files.readString(directory.resolve("results.md"))).contains("Gale with rain", "STANDDOWN");
    }

    @Test
    void theNinetyFirstCallNeverReachesTheClient() {
        AnthropicApiClient client = stubbedClient();
        BluebellComparisonRunner runner = new BluebellComparisonRunner(client);
        MessageCreateParams params = BluebellComparisonRunner.toMessageParams(
                runner.woodlandRequest(BluebellComparisonCases.all().get(0).data()));
        for (int i = 0; i < BluebellComparisonRunner.CALL_CAP; i++) {
            runner.send(params);
        }

        assertThatThrownBy(() -> runner.send(params)).hasMessageContaining("call cap");
        assertThat(runner.calls()).isEqualTo(90);
        verify(client, times(90)).createMessage(any());
    }
}
