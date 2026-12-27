package com.gregochr.goldenhour.service.batch;

import com.anthropic.models.messages.batches.BatchCreateParams;
import com.anthropic.models.messages.batches.MessageBatch;
import com.anthropic.models.messages.batches.MessageBatchRequestCounts;
import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.config.BatchCachePrimerProperties;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.service.WoodlandVerdictEvaluator;
import com.gregochr.goldenhour.service.batch.BatchCachePrimer.Outcome;
import com.gregochr.goldenhour.service.batch.BatchCachePrimer.PrimeResult;
import com.gregochr.goldenhour.service.evaluation.BatchRequestFactory;
import com.gregochr.goldenhour.service.evaluation.BluebellPromptBuilder;
import com.gregochr.goldenhour.service.evaluation.CoastalPromptBuilder;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;
import com.gregochr.goldenhour.service.evaluation.PrimerMessageIds;
import com.gregochr.goldenhour.service.evaluation.PromptBuilder;
import com.gregochr.goldenhour.service.evaluation.WoodlandPromptBuilder;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Exact-value tests for the named steps {@link BatchCachePrimer#prime} is built from. */
class BatchCachePrimerStepsTest {

    private static final LocalDate DATE = LocalDate.of(2026, 10, 5);
    private static final String HAIKU = EvaluationModel.HAIKU.getModelId();
    private static final String SONNET = EvaluationModel.SONNET.getModelId();

    private AnthropicBatchClient batchClient;
    private BatchCachePrimerProperties properties;
    private BatchCachePrimer primer;
    private Instant now;
    private final List<String> createdIds = new ArrayList<>();

    @BeforeEach
    void setUp() {
        batchClient = mock(AnthropicBatchClient.class);
        properties = new BatchCachePrimerProperties();
        properties.setEnabled(true);
        properties.setWaitSeconds(30);
        properties.setPollSeconds(10);
        now = Instant.parse("2026-10-05T01:00:00Z");
        BatchRequestFactory factory = new BatchRequestFactory(new PromptBuilder(), new CoastalPromptBuilder(),
                new BluebellPromptBuilder(), new WoodlandPromptBuilder(new WoodlandVerdictEvaluator()));
        Clock clock = primerClock();
        primer = new BatchCachePrimer(factory, batchClient, properties, clock, d -> now = now.plus(d),
                new PrimerMessageIds());
    }

    @Test
    void collectRepresentatives_keepsFirstSkyTaskPerPrefixInEncounterOrder() {
        EvaluationTask.Forecast firstHaiku = task(EvaluationModel.HAIKU, 1L);
        EvaluationTask.Forecast secondHaiku = task(EvaluationModel.HAIKU, 2L);
        EvaluationTask.Forecast sonnet = task(EvaluationModel.SONNET, 3L);

        Map<String, EvaluationTask.Forecast> reps = primer.collectRepresentatives(
                List.of(List.of(firstHaiku, sonnet), List.of(secondHaiku)));

        assertThat(reps.keySet()).containsExactly(HAIKU + "|inland", SONNET + "|inland");
        assertThat(reps.get(HAIKU + "|inland")).isSameAs(firstHaiku);
        assertThat(reps.get(SONNET + "|inland")).isSameAs(sonnet);
    }

    @Test
    void collectRepresentatives_skipsNullBuckets() {
        EvaluationTask.Forecast haiku = task(EvaluationModel.HAIKU, 1L);

        Map<String, EvaluationTask.Forecast> reps = primer.collectRepresentatives(
                Arrays.asList(null, List.of(haiku), null));

        assertThat(reps.keySet()).containsExactly(HAIKU + "|inland");
    }

    @Test
    void collectRepresentatives_skipsNonSkyTasks() {
        Map<String, EvaluationTask.Forecast> reps = primer.collectRepresentatives(List.of(
                List.of(task(EvaluationModel.HAIKU, 1L, EvaluationTask.Forecast.PromptKind.BLUEBELL),
                        task(EvaluationModel.HAIKU, 2L, EvaluationTask.Forecast.PromptKind.WOODLAND))));

        assertThat(reps).isEmpty();
    }

    @Test
    void collectRepresentatives_emptyInputGivesEmptyMap() {
        assertThat(primer.collectRepresentatives(List.of())).isEmpty();
        assertThat(primer.collectRepresentatives(List.of(List.of(), List.of()))).isEmpty();
    }

    @Test
    void warmedPrefixes_keepsOnlyEndedInOutcomeOrder() {
        Map<String, Outcome> outcomes = new LinkedHashMap<>();
        outcomes.put("a", Outcome.ENDED);
        outcomes.put("b", Outcome.TIMED_OUT);
        outcomes.put("c", Outcome.FAILED);
        outcomes.put("d", Outcome.INTERRUPTED);
        outcomes.put("e", Outcome.ENDED);

        assertThat(BatchCachePrimer.warmedPrefixes(outcomes)).containsExactly("a", "e");
    }

    @Test
    void warmedPrefixes_emptyOutcomesGiveEmptySet() {
        assertThat(BatchCachePrimer.warmedPrefixes(new LinkedHashMap<>())).isEmpty();
    }

    @Test
    void aFailedSubmit_stillConsumesItsOrdinal_soTheNextPrimerIsPw1() {
        scriptClient(true, MessageBatch.ProcessingStatus.ENDED, 1);

        PrimeResult result = primer.prime(List.of(
                List.of(task(EvaluationModel.HAIKU, 1L), task(EvaluationModel.SONNET, 2L))));

        assertThat(createdIds).containsExactly("pw-0", "pw-1");
        assertThat(result.outcomes()).containsExactly(
                Map.entry(HAIKU + "|inland", Outcome.FAILED), Map.entry(SONNET + "|inland", Outcome.ENDED));
        assertThat(result.warmedPrefixes()).containsExactly(SONNET + "|inland");
    }

    @Test
    void aPrimerNotEndedWhenTheCapPasses_isRecordedTimedOut() {
        properties.setWaitSeconds(1);
        scriptClient(false, MessageBatch.ProcessingStatus.IN_PROGRESS, 0);

        PrimeResult result = primer.prime(List.of(List.of(task(EvaluationModel.HAIKU, 1L))));

        assertThat(createdIds).containsExactly("pw-0");
        assertThat(result.outcomes()).containsExactly(Map.entry(HAIKU + "|inland", Outcome.TIMED_OUT));
        assertThat(result.warmedPrefixes()).isEmpty();
        assertThat(result.unreadablePolls()).isZero();
    }

    /**
     * Replaces the client with a scripted fake: createPrimerBatch records the custom id and returns
     * "b" plus its ordinal (the first call throws when {@code failFirst}); retrieveBatch returns a
     * batch in the given state; readFirstSucceededMessage finds nothing.
     */
    private void scriptClient(boolean failFirst, MessageBatch.ProcessingStatus status, long succeeded) {
        batchClient = mock(AnthropicBatchClient.class, invocation -> {
            switch (invocation.getMethod().getName()) {
                case "createPrimerBatch" -> {
                    BatchCreateParams params = invocation.getArgument(0);
                    createdIds.add(params.requests().get(0).customId());
                    if (failFirst && createdIds.size() == 1) {
                        throw new IllegalStateException("boom");
                    }
                    return created("b" + createdIds.size());
                }
                case "retrieveBatch" -> {
                    return batchIn(status, succeeded);
                }
                case "readFirstSucceededMessage" -> {
                    return java.util.Optional.empty();
                }
                default -> {
                    return null;
                }
            }
        });
        BatchRequestFactory factory = new BatchRequestFactory(new PromptBuilder(), new CoastalPromptBuilder(),
                new BluebellPromptBuilder(), new WoodlandPromptBuilder(new WoodlandVerdictEvaluator()));
        Clock clock = primerClock();
        primer = new BatchCachePrimer(factory, batchClient, properties, clock, d -> now = now.plus(d),
                new PrimerMessageIds());
    }

    private Clock primerClock() {
        return new Clock() {
            @Override
            public java.time.ZoneId getZone() {
                return ZoneOffset.UTC;
            }

            @Override
            public Clock withZone(java.time.ZoneId zone) {
                return this;
            }

            @Override
            public Instant instant() {
                return now;
            }
        };
    }

    private static MessageBatch created(String id) {
        MessageBatch batch = mock(MessageBatch.class);
        when(batch.id()).thenReturn(id);
        return batch;
    }

    private static MessageBatch batchIn(MessageBatch.ProcessingStatus status, long succeeded) {
        MessageBatch batch = mock(MessageBatch.class);
        MessageBatchRequestCounts counts = mock(MessageBatchRequestCounts.class);
        when(batch.processingStatus()).thenReturn(status);
        when(batch.requestCounts()).thenReturn(counts);
        when(counts.succeeded()).thenReturn(succeeded);
        return batch;
    }

    private static EvaluationTask.Forecast task(EvaluationModel model, long locationId) {
        return task(model, locationId, EvaluationTask.Forecast.PromptKind.SKY);
    }

    private static EvaluationTask.Forecast task(EvaluationModel model, long locationId,
            EvaluationTask.Forecast.PromptKind kind) {
        LocationEntity location = new LocationEntity();
        location.setId(locationId);
        location.setName("Durham UK");
        var data = TestAtmosphericData.builder()
                .locationName("Durham UK")
                .solarEventTime(LocalDateTime.of(2026, 10, 5, 6, 30))
                .targetType(TargetType.SUNRISE)
                .build();
        return new EvaluationTask.Forecast(location, DATE, TargetType.SUNRISE, model, data, kind);
    }
}
