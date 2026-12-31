package com.gregochr.goldenhour.service.batch;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.anthropic.client.AnthropicClient;
import com.anthropic.core.http.StreamResponse;
import com.anthropic.models.messages.ContentBlock;
import com.anthropic.models.messages.Message;
import com.anthropic.models.messages.Model;
import com.anthropic.models.messages.StopReason;
import com.anthropic.models.messages.TextBlock;
import com.anthropic.models.messages.Usage;
import com.anthropic.models.messages.batches.MessageBatchIndividualResponse;
import com.anthropic.models.messages.batches.MessageBatchResult;
import com.anthropic.models.messages.batches.MessageBatchSucceededResult;
import com.anthropic.services.blocking.MessageService;
import com.anthropic.services.blocking.messages.BatchService;
import com.gregochr.goldenhour.config.AppBuild;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastBatchEntity;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchType;
import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.ModelUsage;
import com.gregochr.goldenhour.model.SunsetEvaluation;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.model.BluebellEvaluation;
import com.gregochr.goldenhour.model.WoodlandEvaluation;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.repository.ForecastEvaluationRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.PipelineRunRepository;
import com.gregochr.goldenhour.service.BriefingEvaluationService;
import com.gregochr.goldenhour.service.CostCalculator;
import com.gregochr.goldenhour.service.ForecastDataAugmentor;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.ServedBriefingEpoch;
import com.gregochr.goldenhour.service.evaluation.AuroraResultHandler;
import com.gregochr.goldenhour.service.evaluation.CustomIdFactory;
import com.gregochr.goldenhour.service.evaluation.EvaluationAbandonmentService;
import com.gregochr.goldenhour.service.evaluation.ForecastScoreWriter;
import com.gregochr.goldenhour.service.evaluation.ForecastResultHandler;
import com.gregochr.goldenhour.service.evaluation.SunsetEvaluationParser;
import com.gregochr.goldenhour.service.evaluation.SupersedingDispositionService;
import com.gregochr.goldenhour.service.evaluation.visitor.BluebellVisitor;
import com.gregochr.goldenhour.service.evaluation.visitor.RatingCombiner;
import com.gregochr.goldenhour.service.evaluation.visitor.SkyVisitor;
import com.gregochr.goldenhour.service.evaluation.visitor.TideVisitor;
import com.gregochr.goldenhour.service.evaluation.visitor.WoodlandVisitor;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.LoggerFactory;
import org.springframework.test.util.ReflectionTestUtils;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Which model a batch reply is recorded under when the batch remembers what it asked for, run through
 * a real {@link ForecastResultHandler} so the {@code api_call_log} usage and the scored
 * {@code forecast_evaluation} row are both observed. Haiku 5.5 and its thinking variant share one
 * model id, so only the batch's {@code request_models} separates them.
 */
@ExtendWith(MockitoExtension.class)
class BatchResultProcessorModelAttributionTest {

    private static final LocalDate DATE = LocalDate.of(2026, 4, 16);
    private static final String BATCH_ID = "msgbatch_models";
    private static final String HAIKU_55_ID = "claude-haiku-5-5";
    private static final String SONNET_55_ID = "claude-sonnet-5-5";
    private static final long JOB_RUN = 55L;
    private static final String SKY_TEXT = "{\"rating\":4}";
    private static final String BLUEBELL_TEXT = "{\"rating\":4,\"summary\":\"Blooming\"}";
    private static final String WOODLAND_TEXT = "{\"rating\":3,\"summary\":\"Misty\"}";

    @Mock
    private AnthropicClient anthropicClient;
    @Mock
    private MessageService messageService;
    @Mock
    private BatchService batchService;
    @Mock
    private ForecastBatchRepository batchRepository;
    @Mock
    private LocationRepository locationRepository;
    @Mock
    private JobRunService jobRunService;
    @Mock
    private CostCalculator costCalculator;
    @Mock
    private AuroraResultHandler auroraResultHandler;
    @Mock
    private EvaluationAbandonmentService evaluationAbandonmentService;
    @Mock
    private PipelineRunRepository pipelineRunRepository;
    @Mock
    private BriefingEvaluationService briefingEvaluationService;
    @Mock
    private SunsetEvaluationParser parser;
    @Mock
    private ForecastDataAugmentor forecastDataAugmentor;
    @Mock
    private ForecastScoreWriter forecastScoreWriter;
    @Mock
    private ForecastEvaluationRepository forecastEvaluationRepository;
    @Mock
    private SupersedingDispositionService supersedingDispositionService;

    private BatchResultProcessor processor;
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final ListAppender<ILoggingEvent> logs = new ListAppender<>();

    @BeforeEach
    void setUp() {
        ForecastResultHandler handler = new ForecastResultHandler(briefingEvaluationService,
                jobRunService, objectMapper,
                new RatingCombiner(List.of(new SkyVisitor(), new TideVisitor(),
                        new BluebellVisitor(), new WoodlandVisitor())),
                forecastDataAugmentor, forecastScoreWriter, parser, forecastEvaluationRepository,
                supersedingDispositionService,
                Clock.fixed(Instant.parse("2026-04-16T09:30:00Z"), ZoneOffset.UTC),
                new AppBuild("test"),
                new com.gregochr.goldenhour.service.evaluation.WeakScoresCap(
                        new com.gregochr.goldenhour.service.evaluation.WeakScoresCapProperties(),
                        org.mockito.Mockito.mock(
                                com.gregochr.goldenhour.repository.SlotAtmosphereRepository.class)));
        processor = new BatchResultProcessor(anthropicClient, batchRepository, locationRepository,
                jobRunService, costCalculator, handler, auroraResultHandler,
                evaluationAbandonmentService, pipelineRunRepository, new ServedBriefingEpoch());
        when(anthropicClient.messages()).thenReturn(messageService);
        when(messageService.batches()).thenReturn(batchService);
        logs.start();
    }

    @ParameterizedTest(name = "request_models={0} records {1}")
    @CsvSource(nullValues = "NULL", value = {
        "HAIKU_55_T,       HAIKU_55_T",
        "NULL,             HAIKU_55",
        "NOT_A_MODEL,      HAIKU_55",
        "'',               HAIKU_55",
        "SONNET_55,        HAIKU_55",
    })
    @DisplayName("an accepted sky reply is stored under the listed model in api_call_log, "
            + "forecast_evaluation and the batch cost")
    void acceptedSkyReply_storedUnderListedModel(String column, EvaluationModel expected) {
        ForecastBatchEntity batch = batch(column);
        ForecastEvaluationEntity row = ForecastEvaluationEntity.builder().build();
        when(forecastEvaluationRepository.findById(777L)).thenReturn(Optional.of(row));
        stubLocations();
        stubSkyParser();
        stream(reply(CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE, 777L, false),
                HAIKU_55_ID, SKY_TEXT));

        processor.processResults(batch);

        assertThat(loggedModels(1)).containsExactly(expected);
        assertThat(row.getEvaluationModel()).isEqualTo(expected);
        verify(forecastEvaluationRepository).save(row);
        verify(costCalculator).calculateCostMicroDollars(
                eq(expected), eq(new TokenUsage(500, 200, 0, 0, 0)), eq(true));
    }

    @ParameterizedTest
    @CsvSource({"max_tokens", "refusal", "schema_enforcement_failed"})
    @DisplayName("a rejected reply is logged under the listed model")
    void rejectedReply_loggedUnderListedModel(String stopReason) {
        ForecastBatchEntity batch = batch("HAIKU_55_T");
        stream(rejectedReply(CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE, 777L, false),
                HAIKU_55_ID, StopReason.of(stopReason)));

        processor.processResults(batch);

        assertThat(loggedModels(1)).containsExactly(EvaluationModel.HAIKU_55_T);
        verify(forecastEvaluationRepository, never()).save(any());
    }

    @Test
    @DisplayName("woodland and bluebell replies are logged under the listed model")
    void woodlandAndBluebellReplies_loggedUnderListedModel() {
        ForecastBatchEntity batch = batch("HAIKU_55_T");
        stubLocations();
        when(parser.parseWoodlandEvaluation(WOODLAND_TEXT, objectMapper))
                .thenReturn(new WoodlandEvaluation(3, "Misty", null));
        when(parser.parseBluebellEvaluation(BLUEBELL_TEXT, objectMapper))
                .thenReturn(new BluebellEvaluation(4, "Blooming", null));
        stream(reply(CustomIdFactory.forWoodland(42L, DATE, TargetType.SUNRISE), HAIKU_55_ID,
                        WOODLAND_TEXT),
                reply(CustomIdFactory.forBluebell(43L, DATE, TargetType.SUNRISE), HAIKU_55_ID,
                        BLUEBELL_TEXT));

        processor.processResults(batch);

        assertThat(loggedModels(2))
                .containsExactly(EvaluationModel.HAIKU_55_T, EvaluationModel.HAIKU_55_T);
    }

    @Test
    @DisplayName("a batch mixing Sonnet 5.5 and Haiku 5.5 (thinking) stores each reply under its own")
    void mixedBatch_eachReplyUnderItsOwnModel() {
        ForecastBatchEntity batch = batch("HAIKU_55_T,SONNET_55");
        ForecastEvaluationEntity sonnetRow = ForecastEvaluationEntity.builder().build();
        ForecastEvaluationEntity haikuRow = ForecastEvaluationEntity.builder().build();
        when(forecastEvaluationRepository.findById(1L)).thenReturn(Optional.of(sonnetRow));
        when(forecastEvaluationRepository.findById(2L)).thenReturn(Optional.of(haikuRow));
        stubLocations();
        stubSkyParser();
        stream(reply(CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE, 1L, false),
                        SONNET_55_ID, SKY_TEXT),
                reply(CustomIdFactory.forForecast(43L, DATE, TargetType.SUNRISE, 2L, false),
                        HAIKU_55_ID, SKY_TEXT));

        processor.processResults(batch);

        assertThat(loggedModels(2))
                .containsExactly(EvaluationModel.SONNET_55, EvaluationModel.HAIKU_55_T);
        assertThat(sonnetRow.getEvaluationModel()).isEqualTo(EvaluationModel.SONNET_55);
        assertThat(haikuRow.getEvaluationModel()).isEqualTo(EvaluationModel.HAIKU_55_T);
    }

    @Test
    @DisplayName("a batch mixing plain Haiku 5.5 for one run type and thinking for the other records "
            + "HAIKU_55 for both and warns")
    void bothHaiku55Listed_recordsHaiku55AndWarns() {
        ForecastBatchEntity batch = batch("HAIKU_55,HAIKU_55_T");
        stubLocations();
        stubSkyParser();
        stream(reply(CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE), HAIKU_55_ID,
                        SKY_TEXT),
                reply(CustomIdFactory.forForecast(43L, DATE.plusDays(2), TargetType.SUNRISE),
                        HAIKU_55_ID, SKY_TEXT));
        Logger logger = (Logger) LoggerFactory.getLogger(BatchResultProcessor.class);
        logger.addAppender(logs);
        try {
            processor.processResults(batch);
        } finally {
            logger.detachAppender(logs);
        }

        assertThat(loggedModels(2))
                .containsExactly(EvaluationModel.HAIKU_55, EvaluationModel.HAIKU_55);
        assertThat(logs.list)
                .filteredOn(event -> event.getLevel() == Level.WARN
                        && event.getFormattedMessage().startsWith("Batch asked for"))
                .extracting(ILoggingEvent::getFormattedMessage)
                .isNotEmpty()
                .allMatch(("Batch asked for [HAIKU_55, HAIKU_55_T] which share model id "
                        + "claude-haiku-5-5: recording HAIKU_55")::equals);
    }

    private ForecastBatchEntity batch(String requestModels) {
        ForecastBatchEntity batch = new ForecastBatchEntity(BATCH_ID, BatchType.FORECAST, 2,
                Instant.now().plusSeconds(86400));
        batch.setJobRunId(JOB_RUN);
        ReflectionTestUtils.setField(batch, "requestModels", requestModels);
        return batch;
    }

    private List<EvaluationModel> loggedModels(int rows) {
        ArgumentCaptor<ModelUsage> usage = ArgumentCaptor.forClass(ModelUsage.class);
        verify(jobRunService, times(rows)).logBatchResult(eq(JOB_RUN), eq(BATCH_ID), anyString(),
                any(), usage.capture(), any(), any());
        return usage.getAllValues().stream().map(ModelUsage::model).toList();
    }

    private void stream(MessageBatchIndividualResponse... responses) {
        @SuppressWarnings("unchecked")
        StreamResponse<MessageBatchIndividualResponse> stream = mock(StreamResponse.class);
        when(stream.stream()).thenReturn(Stream.of(responses));
        when(batchService.resultsStreaming(BATCH_ID)).thenReturn(stream);
    }

    private void stubLocations() {
        when(locationRepository.findAll()).thenReturn(List.of(location(42L), location(43L)));
    }

    private void stubSkyParser() {
        when(parser.parseEvaluationWithMetadata(SKY_TEXT, objectMapper))
                .thenReturn(new SunsetEvaluationParser.ParseResult(
                        new SunsetEvaluation(4, 70, 65, "X"), false));
    }

    /** A succeeded reply that stops normally, whose text the processor goes on to read. */
    private static MessageBatchIndividualResponse reply(String customId, String modelId,
            String replyText) {
        MessageBatchIndividualResponse response = mock(MessageBatchIndividualResponse.class);
        Message message = billedMessage(response, customId, modelId);
        // An adaptively thinking reply leads with a thinking block, so the text is not the first block.
        ContentBlock thinking = mock(ContentBlock.class);
        when(thinking.isText()).thenReturn(false);
        ContentBlock block = mock(ContentBlock.class);
        when(block.isText()).thenReturn(true);
        TextBlock text = mock(TextBlock.class);
        when(block.asText()).thenReturn(text);
        when(text.text()).thenReturn(replyText);
        when(message.content()).thenReturn(List.of(thinking, block));
        return response;
    }

    /** A succeeded, billed reply the processor rejects on its stop reason, without reading content. */
    private static MessageBatchIndividualResponse rejectedReply(String customId, String modelId,
            StopReason stopReason) {
        MessageBatchIndividualResponse response = mock(MessageBatchIndividualResponse.class);
        Message message = billedMessage(response, customId, modelId);
        when(message.stopReason()).thenReturn(Optional.of(stopReason));
        return response;
    }

    private static Message billedMessage(MessageBatchIndividualResponse response, String customId,
            String modelId) {
        MessageBatchResult result = mock(MessageBatchResult.class);
        MessageBatchSucceededResult succeeded = mock(MessageBatchSucceededResult.class);
        Message message = mock(Message.class);
        Usage usage = mock(Usage.class);
        when(response.result()).thenReturn(result);
        when(response.customId()).thenReturn(customId);
        when(result.isSucceeded()).thenReturn(true);
        when(result.succeeded()).thenReturn(Optional.of(succeeded));
        when(succeeded.message()).thenReturn(message);
        when(message.model()).thenReturn(Model.of(modelId));
        when(message.usage()).thenReturn(usage);
        when(usage.inputTokens()).thenReturn(500L);
        when(usage.outputTokens()).thenReturn(200L);
        when(usage.cacheReadInputTokens()).thenReturn(Optional.empty());
        when(usage.cacheCreationInputTokens()).thenReturn(Optional.empty());
        return message;
    }

    private static LocationEntity location(long id) {
        LocationEntity location = new LocationEntity();
        location.setId(id);
        location.setName("Place " + id);
        RegionEntity region = new RegionEntity();
        region.setName("Lake District");
        location.setRegion(region);
        return location;
    }
}
