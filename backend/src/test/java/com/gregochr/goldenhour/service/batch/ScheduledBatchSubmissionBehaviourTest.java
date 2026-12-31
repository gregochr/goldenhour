package com.gregochr.goldenhour.service.batch;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.spi.ThrowableProxy;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.service.aurora.TriagePeriod;
import com.gregochr.goldenhour.service.aurora.AuroraNightWindows;
import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.client.NoaaSwpcClient;
import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.DispositionCategory;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.CandidateDisposition;
import com.gregochr.goldenhour.model.PrefetchCall;
import com.gregochr.goldenhour.model.SpaceWeatherData;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.PipelineRunRepository;
import com.gregochr.goldenhour.service.DynamicSchedulerService;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.SchedulerFireOutcome;
import com.gregochr.goldenhour.service.aurora.AuroraOrchestrator;
import com.gregochr.goldenhour.service.aurora.TriggerType;
import com.gregochr.goldenhour.service.aurora.WeatherTriageService;
import com.gregochr.goldenhour.service.evaluation.EvaluationHandle;
import com.gregochr.goldenhour.service.evaluation.EvaluationService;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.stubbing.Answer;
import org.slf4j.LoggerFactory;

import java.lang.reflect.Field;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.withSettings;

/**
 * What {@link ScheduledBatchEvaluationService} stores, submits, logs and guards, pinned outcome by
 * outcome: every mix of failing buckets, every orphan position, the running flags around every
 * outside call, two starts at once, and the horizon labels at midnight and at both clock changes.
 */
@ExtendWith(MockitoExtension.class)
class ScheduledBatchSubmissionBehaviourTest {

    private static final Long RUN_ID = 7L;
    private static final int ROUNDS = 300;
    private static final LocalDate TODAY = LocalDate.of(2026, 4, 14);
    private static final Clock CLOCK = Clock.fixed(Instant.parse("2026-04-14T12:00:00Z"), ZoneOffset.UTC);
    private static final String FORCED = "Force-evaluated best-bet headline candidate";
    private static final List<String> LABELS = List.of("near-term inland", "near-term coastal",
            "far-term inland", "far-term coastal", "bluebell", "woodland");
    private static final String ORPHAN_NOTE = " batch not submitted: an earlier bucket's batch was orphaned";

    @Mock
    private ModelSelectionService modelSelectionService;
    @Mock
    private NoaaSwpcClient noaaSwpcClient;
    @Mock
    private WeatherTriageService weatherTriageService;
    @Mock
    private AuroraOrchestrator auroraOrchestrator;
    @Mock
    private LocationRepository locationRepository;
    @Mock
    private AuroraProperties auroraProperties;
    @Mock
    private DynamicSchedulerService dynamicSchedulerService;
    @Mock
    private EvaluationService evaluationService;
    @Mock
    private ForecastTaskCollector collector;
    @Mock
    private ForecastDispositionService dispositionService;
    @Mock
    private JobRunService jobRunService;
    @Mock
    private BatchCachePrimer primer;
    @Mock
    private PipelineRunRepository pipelineRunRepository;
    @Mock
    private AuroraNightWindows nightWindows;

    /** The hours the night windows answer for the fixed clock. */
    private static final TriagePeriod DARK_HOURS = TriagePeriod.fromDusk(
            Instant.parse("2026-04-14T20:40:00Z"), Instant.parse("2026-04-15T03:30:00Z"));

    private ScheduledBatchEvaluationService service;
    private Logger serviceLogger;
    private ListAppender<ILoggingEvent> appender;

    @BeforeEach
    void setUp() {
        service = newService(CLOCK);
        serviceLogger = (Logger) LoggerFactory.getLogger(ScheduledBatchEvaluationService.class);
        appender = new ListAppender<>();
        appender.start();
        serviceLogger.addAppender(appender);
    }

    @AfterEach
    void detach() {
        serviceLogger.detachAppender(appender);
    }

    private ScheduledBatchEvaluationService newService(Clock clock) {
        return new ScheduledBatchEvaluationService(modelSelectionService, noaaSwpcClient,
                weatherTriageService, auroraOrchestrator, locationRepository, auroraProperties,
                dynamicSchedulerService, evaluationService, collector, dispositionService,
                jobRunService, clock, primer, pipelineRunRepository,
                nightWindows);
    }

    // ── fixtures ─────────────────────────────────────────────────────────────

    private static LocationEntity location(long id, String region) {
        LocationEntity location = new LocationEntity();
        location.setId(id);
        location.setName("Place " + id);
        location.setTideType(Set.of());
        if (region != null) {
            RegionEntity entity = new RegionEntity();
            entity.setName(region);
            location.setRegion(entity);
        }
        return location;
    }

    private static EvaluationTask.Forecast task(long id, LocalDate date, TargetType type) {
        return new EvaluationTask.Forecast(location(id, "North East"), date, type, EvaluationModel.HAIKU,
                TestAtmosphericData.builder().locationName("Place " + id)
                        .solarEventTime(date.atTime(5, 30)).targetType(type).build());
    }

    private static EvaluationTask.Forecast task(long id) {
        return task(id, TODAY, TargetType.SUNRISE);
    }

    private static CandidateDisposition disposition(long id, DispositionCategory category, String detail) {
        return new CandidateDisposition(id, "Place " + id, TODAY, TargetType.SUNRISE, 0, category, detail,
                11, 22, 33);
    }

    private static CandidateDisposition evaluated(long id) {
        return disposition(id, DispositionCategory.EVALUATED, null);
    }

    private static CandidateDisposition failed(long id, String detail) {
        return disposition(id, DispositionCategory.SUBMISSION_FAILED, detail);
    }

    private static ScheduledBatchTasks tasksOf(List<List<EvaluationTask.Forecast>> buckets,
            List<CandidateDisposition> dispositions, WeatherPrefetchReport report) {
        return new ScheduledBatchTasks(buckets.get(0), buckets.get(1), buckets.get(2), buckets.get(3),
                buckets.get(4), buckets.get(5), dispositions, report);
    }

    private static List<List<EvaluationTask.Forecast>> oneTaskPerBucket() {
        return IntStream.range(0, 6).mapToObj(i -> List.of(task(100 + i))).toList();
    }

    private void collects(ScheduledBatchTasks tasks) {
        when(collector.collectScheduledBatches(NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, false)).thenReturn(tasks);
    }

    private ForecastBatchSubmissionOutcome submit() {
        return service.submitForecastBatchForPipelineRun(RUN_ID, NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, false, summary -> { });
    }

    private void bucketAnswers(List<EvaluationTask.Forecast> tasks, EvaluationHandle handle) {
        when(evaluationService.submit(tasks, BatchTriggerSource.SCHEDULED, RUN_ID)).thenReturn(handle);
    }

    private void bucketThrows(List<EvaluationTask.Forecast> tasks, Throwable failure) {
        when(evaluationService.submit(tasks, BatchTriggerSource.SCHEDULED, RUN_ID)).thenThrow(failure);
    }

    private static EvaluationHandle accepted(int index) {
        return new EvaluationHandle(500L + index, "batch-" + index, 1);
    }

    private List<String> logLines() {
        return appender.list.stream().map(e -> e.getLevel() + " " + e.getFormattedMessage()).toList();
    }

    private boolean flag(String name) {
        return atomic(name).get();
    }

    private AtomicBoolean atomic(String name) {
        try {
            Field field = ScheduledBatchEvaluationService.class.getDeclaredField(name);
            field.setAccessible(true);
            return (AtomicBoolean) field.get(service);
        } catch (ReflectiveOperationException e) {
            throw new AssertionError(e);
        }
    }

    // ── which buckets fail ───────────────────────────────────────────────────

    static Stream<Arguments> everyFailureMix() {
        return IntStream.range(0, 64).boxed()
                .flatMap(mask -> Stream.of(Arguments.of(mask, false), Arguments.of(mask, true)));
    }

    @ParameterizedTest(name = "failing mask {0}, by exception {1}")
    @MethodSource("everyFailureMix")
    @DisplayName("every mix of failing buckets stores, submits and reports exactly its own outcome")
    void everyFailureMixIsRecorded(int mask, boolean byException) {
        List<List<EvaluationTask.Forecast>> buckets = oneTaskPerBucket();
        List<CandidateDisposition> collected = IntStream.range(0, 6)
                .mapToObj(i -> evaluated(100 + i)).toList();
        collects(tasksOf(buckets, collected, WeatherPrefetchReport.none()));
        List<CandidateDisposition> stored = new ArrayList<>();
        List<BatchSubmissionSummary.FailedBucket> lost = new ArrayList<>();
        Long firstRunId = null;
        for (int i = 0; i < 6; i++) {
            boolean fails = (mask & 1 << i) != 0;
            if (fails && byException) {
                bucketThrows(buckets.get(i), new IllegalStateException("build " + i));
            } else {
                bucketAnswers(buckets.get(i), fails ? EvaluationHandle.empty() : accepted(i));
            }
            stored.add(fails ? failed(100 + i, LABELS.get(i) + " batch submission failed")
                    : evaluated(100 + i));
            if (fails) {
                lost.add(new BatchSubmissionSummary.FailedBucket(LABELS.get(i), 1));
            } else if (firstRunId == null) {
                firstRunId = 500L + i;
            }
        }
        if (firstRunId == null) {
            when(jobRunService.startDispositionAnchorRun(6)).thenReturn(900L);
            firstRunId = 900L;
        }

        ForecastBatchSubmissionOutcome outcome = submit();

        assertThat(outcome.submitted()).isTrue();
        assertThat(outcome.summary()).isEqualTo(new BatchSubmissionSummary(6, 6 - lost.size(), lost));
        InOrder order = inOrder(evaluationService, dispositionService);
        for (List<EvaluationTask.Forecast> bucket : buckets) {
            order.verify(evaluationService).submit(bucket, BatchTriggerSource.SCHEDULED, RUN_ID);
        }
        order.verify(dispositionService).persist(RUN_ID, firstRunId, stored);
        verifyNoMoreInteractions(evaluationService, dispositionService);
        assertThat(flag("forecastBatchRunning")).isFalse();
    }

    @Test
    @DisplayName("a cycle with one task submits one bucket and logs the whole cycle in order")
    void oneTaskCycle_logsInOrder() {
        List<EvaluationTask.Forecast> only = List.of(task(1));
        collects(tasksOf(List.of(only, List.of(), List.of(), List.of(), List.of(), List.of()),
                List.of(evaluated(1)), WeatherPrefetchReport.none()));
        bucketAnswers(only, accepted(0));

        submit();

        assertThat(logLines()).containsExactly(
                "WARN [BATCH DIAG] Submitted 1 near-term inland requests (batchId=batch-0) — by date: "
                        + "[T+0=1] | by event: [SUNRISE=1] | by region: [North East=1]",
                "INFO [DISPOSITION] Persisting 1 dispositions for cycle jobRunId=500 (batch job_run)",
                "INFO Forecast batch split: near-term 1 (1i + 0c), far-term 0 (0i + 0c), bluebell 0, "
                        + "woodland 0, total 1 requests, submitted 1/1 buckets, pipelineRunId=7");
        assertThat(appender.list).extracting(ILoggingEvent::getLoggerName)
                .containsOnly(ScheduledBatchEvaluationService.class.getName());
    }

    @Test
    @DisplayName("bucket sizes, dates, events and regions are counted per bucket in the log lines")
    void breakdownCountsAndSplit() {
        List<EvaluationTask.Forecast> nearInland = List.of(
                task(1, TODAY, TargetType.SUNSET), task(2, TODAY.plusDays(1), TargetType.SUNRISE),
                task(3, TODAY, TargetType.SUNRISE));
        List<EvaluationTask.Forecast> farCoastal = List.of(
                task(4, TODAY.plusDays(2), TargetType.SUNRISE),
                task(5, TODAY.plusDays(10), TargetType.SUNRISE),
                task(6, TODAY.minusDays(1), TargetType.SUNRISE));
        List<EvaluationTask.Forecast> bluebell = List.of(task(7), task(8));
        List<EvaluationTask.Forecast> woodland = List.of(new EvaluationTask.Forecast(location(9, null), TODAY,
                TargetType.SUNRISE, EvaluationModel.HAIKU, task(9).data()));
        collects(tasksOf(List.of(nearInland, List.of(), List.of(), farCoastal, bluebell, woodland),
                List.of(), WeatherPrefetchReport.none()));
        bucketAnswers(nearInland, accepted(0));
        bucketThrows(farCoastal, new IllegalStateException("no"));
        bucketAnswers(bluebell, accepted(4));
        bucketAnswers(woodland, EvaluationHandle.empty());

        submit();

        assertThat(logLines()).containsExactly(
                "WARN [BATCH DIAG] Submitted 3 near-term inland requests (batchId=batch-0) — by date: "
                        + "[T+0=2, T+1=1] | by event: [SUNRISE=2, SUNSET=1] | by region: [North East=3]",
                "ERROR [BATCH DIAG] far-term coastal bucket submission threw before an outcome could be read "
                        + "(request building or another unexpected failure, not an ordinary Anthropic API "
                        + "failure — those already return an empty handle) — treating its 3 candidate(s) as "
                        + "failed and continuing with the rest of the cycle: no",
                "ERROR [BATCH DIAG] NOT submitted 3 far-term coastal requests (submission failed) — by date: "
                        + "[T+-1=1, T+10=1, T+2=1] | by event: [SUNRISE=3] | by region: [North East=3]",
                "WARN [BATCH DIAG] Submitted 2 bluebell requests (batchId=batch-4) — by date: [T+0=2] "
                        + "| by event: [SUNRISE=2] | by region: [North East=2]",
                "ERROR [BATCH DIAG] NOT submitted 1 woodland requests (submission failed) — by date: "
                        + "[T+0=1] | by event: [SUNRISE=1] | by region: [Place 9=1]",
                "INFO [DISPOSITION] No candidates considered this cycle — nothing to persist",
                "INFO Forecast batch split: near-term 3 (3i + 0c), far-term 3 (0i + 3c), bluebell 2, "
                        + "woodland 1, total 9 requests, submitted 2/4 buckets, pipelineRunId=7");
    }

    @Test
    @DisplayName("regions are listed largest first")
    void regionsLargestFirst() {
        EvaluationTask.Forecast other = new EvaluationTask.Forecast(location(1, "Cumbria"), TODAY,
                TargetType.SUNRISE, EvaluationModel.HAIKU, task(1).data());
        List<EvaluationTask.Forecast> bucket = List.of(other, task(2), task(3));
        collects(tasksOf(List.of(bucket, List.of(), List.of(), List.of(), List.of(), List.of()),
                List.of(), WeatherPrefetchReport.none()));
        bucketAnswers(bucket, accepted(0));

        submit();

        assertThat(logLines().getFirst()).endsWith("by region: [North East=2, Cumbria=1]");
    }

    @Test
    @DisplayName("a cycle with nothing eligible logs no split line, submits nothing and stores nothing")
    void nothingEligible() {
        collects(ScheduledBatchTasks.empty());

        ForecastBatchSubmissionOutcome outcome = submit();

        assertThat(outcome.summary()).isEqualTo(new BatchSubmissionSummary(0, 0, List.of()));
        assertThat(logLines()).containsExactly(
                "INFO [DISPOSITION] No candidates considered this cycle — nothing to persist");
        verifyNoInteractions(evaluationService, dispositionService, jobRunService);
    }

    // ── the sky + bluebell pairing ───────────────────────────────────────────

    @ParameterizedTest(name = "sky {0}, bluebell {1}, {2} [{3}]")
    @CsvSource(delimiter = '|', nullValues = "null", value = {
        "false|true|EVALUATED|null|near-term inland batch submission failed for part of this candidate's "
                + "pairing — the rest was evaluated normally",
        "true|false|EVALUATED|'   '|bluebell batch submission failed for part of this candidate's pairing — "
                + "the rest was evaluated normally",
        "false|true|FORCE_EVALUATED|Force-evaluated best-bet headline candidate|Force-evaluated best-bet "
                + "headline candidate; near-term inland batch submission failed for part of this "
                + "candidate's pairing — the rest was evaluated normally",
    })
    @DisplayName("a pairing with one failed side keeps its category and appends the note")
    void partialPairing(boolean skyOk, boolean bluebellOk, DispositionCategory category, String detail,
            String expected) {
        pairing(skyOk, bluebellOk, disposition(1, category, detail),
                disposition(1, category, expected));
    }

    @ParameterizedTest(name = "{0}")
    @CsvSource(delimiter = '|', nullValues = "null", value = {
        "EVALUATED|near-term inland+bluebell batch submission failed",
        "FORCE_EVALUATED|near-term inland+bluebell batch submission failed (forced)",
    })
    @DisplayName("a pairing with both sides failed is SUBMISSION_FAILED, naming both buckets")
    void bothSidesFail(DispositionCategory category, String expected) {
        pairing(false, false, disposition(1, category, "x"), failed(1, expected));
    }

    private void pairing(boolean skyOk, boolean bluebellOk, CandidateDisposition collected,
            CandidateDisposition stored) {
        List<EvaluationTask.Forecast> sky = List.of(task(1));
        List<EvaluationTask.Forecast> bluebell = List.of(task(1), task(2));
        collects(tasksOf(List.of(sky, List.of(), List.of(), List.of(), bluebell, List.of()),
                List.of(collected), WeatherPrefetchReport.none()));
        bucketAnswers(sky, skyOk ? accepted(0) : EvaluationHandle.empty());
        bucketAnswers(bluebell, bluebellOk ? accepted(4) : EvaluationHandle.empty());
        Long runId = skyOk ? 500L : 504L;
        if (!skyOk && !bluebellOk) {
            runId = 900L;
            when(jobRunService.startDispositionAnchorRun(1)).thenReturn(runId);
        }

        submit();

        verify(dispositionService).persist(RUN_ID, runId, List.of(stored));
    }

    @Test
    @DisplayName("the same task twice in one failed bucket names the bucket once")
    void duplicateTasks() {
        List<EvaluationTask.Forecast> twice = List.of(task(1), task(1));
        collects(tasksOf(List.of(twice, List.of(), List.of(), List.of(), List.of(), List.of()),
                List.of(evaluated(1), evaluated(1)), WeatherPrefetchReport.none()));
        bucketAnswers(twice, EvaluationHandle.empty());
        when(jobRunService.startDispositionAnchorRun(2)).thenReturn(900L);

        submit();

        CandidateDisposition lost = failed(1, "near-term inland batch submission failed");
        verify(dispositionService).persist(RUN_ID, 900L, List.of(lost, lost));
    }

    @ParameterizedTest
    @EnumSource(value = DispositionCategory.class, mode = EnumSource.Mode.EXCLUDE,
            names = {"EVALUATED", "FORCE_EVALUATED"})
    @DisplayName("no other category is ever rewritten, even when its slot's bucket failed")
    void otherCategoriesUntouched(DispositionCategory category) {
        List<EvaluationTask.Forecast> bucket = List.of(task(1));
        CandidateDisposition skipped = disposition(1, category, "why");
        collects(tasksOf(List.of(bucket, List.of(), List.of(), List.of(), List.of(), List.of()),
                List.of(skipped), WeatherPrefetchReport.none()));
        bucketAnswers(bucket, EvaluationHandle.empty());
        when(jobRunService.startDispositionAnchorRun(1)).thenReturn(900L);

        submit();

        verify(dispositionService).persist(RUN_ID, 900L, List.of(skipped));
    }

    @ParameterizedTest
    @ValueSource(strings = {"other place", "other date", "other event"})
    @DisplayName("a disposition is matched on place, date and event together")
    void matchedOnAllThree(String difference) {
        List<EvaluationTask.Forecast> bucket = List.of(task(1));
        CandidateDisposition other = new CandidateDisposition(
                "other place".equals(difference) ? 2L : 1L, "Place 1",
                "other date".equals(difference) ? TODAY.plusDays(1) : TODAY,
                "other event".equals(difference) ? TargetType.SUNSET : TargetType.SUNRISE,
                0, DispositionCategory.EVALUATED, null);
        collects(tasksOf(List.of(bucket, List.of(), List.of(), List.of(), List.of(), List.of()),
                List.of(other), WeatherPrefetchReport.none()));
        bucketAnswers(bucket, EvaluationHandle.empty());
        when(jobRunService.startDispositionAnchorRun(1)).thenReturn(900L);

        submit();

        verify(dispositionService).persist(RUN_ID, 900L, List.of(other));
    }

    @Test
    @DisplayName("warmed prefixes reach all four sky buckets and neither canopy bucket")
    void warmedPrefixesPerBucket() {
        List<List<EvaluationTask.Forecast>> buckets = oneTaskPerBucket();
        collects(tasksOf(buckets, List.of(), WeatherPrefetchReport.none()));
        when(primer.prime(buckets.subList(0, 4)))
                .thenReturn(new BatchCachePrimer.PrimeResult(Set.of("p"), Map.of(), 0));
        for (int i = 0; i < 4; i++) {
            when(evaluationService.submitWarmed(buckets.get(i), BatchTriggerSource.SCHEDULED, RUN_ID,
                    Set.of("p"))).thenReturn(accepted(i));
        }
        bucketAnswers(buckets.get(4), accepted(4));
        bucketAnswers(buckets.get(5), accepted(5));

        assertThat(submit().summary().bucketsSubmitted()).isEqualTo(6);
    }

    @Test
    @DisplayName("a failed bucket is reported with the number of requests it held")
    void failedBucketCount() {
        List<EvaluationTask.Forecast> bucket = List.of(task(1), task(2), task(3), task(4));
        collects(tasksOf(List.of(bucket, List.of(), List.of(), List.of(), List.of(), List.of()),
                List.of(), WeatherPrefetchReport.none()));
        bucketAnswers(bucket, EvaluationHandle.empty());

        assertThat(submit().summary().failedBuckets())
                .containsExactly(new BatchSubmissionSummary.FailedBucket("near-term inland", 4));
    }

    @Test
    @DisplayName("a pairing whose sides both landed is left alone when another bucket fails")
    void pairingUntouchedByAnotherBucket() {
        List<EvaluationTask.Forecast> sky = List.of(task(1));
        List<EvaluationTask.Forecast> other = List.of(task(2));
        List<EvaluationTask.Forecast> bluebell = List.of(task(1), task(3));
        CandidateDisposition paired = disposition(1, DispositionCategory.FORCE_EVALUATED, FORCED);
        collects(tasksOf(List.of(sky, other, List.of(), List.of(), bluebell, List.of()),
                List.of(paired), WeatherPrefetchReport.none()));
        bucketAnswers(sky, accepted(0));
        bucketAnswers(other, EvaluationHandle.empty());
        bucketAnswers(bluebell, accepted(4));

        submit();

        verify(dispositionService).persist(RUN_ID, 500L, List.of(paired));
    }

    @Test
    @DisplayName("one side landed, one failed and one never attempted reads as a failed submission")
    void landedFailedAndNeverAttempted() {
        List<EvaluationTask.Forecast> landed = List.of(task(1));
        List<EvaluationTask.Forecast> failedSide = List.of(task(1), task(2));
        List<EvaluationTask.Forecast> orphaned = List.of(task(3));
        List<EvaluationTask.Forecast> neverAttempted = List.of(task(1), task(4));
        collects(tasksOf(List.of(landed, failedSide, orphaned, List.of(), neverAttempted, List.of()),
                List.of(evaluated(1)), WeatherPrefetchReport.none()));
        bucketAnswers(landed, accepted(0));
        bucketAnswers(failedSide, EvaluationHandle.empty());
        bucketThrows(orphaned, new OrphanedBatchException("orphan-id", new IllegalStateException()));

        assertThatThrownBy(this::submit).isInstanceOf(OrphanedBatchException.class);

        verify(dispositionService).persist(RUN_ID, 500L, List.of(disposition(1, DispositionCategory.EVALUATED,
                "near-term coastal+bluebell batch submission failed for part of this candidate's pairing — "
                        + "the rest was evaluated normally")));
    }

    // ── orphaned batches ─────────────────────────────────────────────────────

    static Stream<Arguments> everyOrphan() {
        return IntStream.range(0, 6).boxed().flatMap(at -> IntStream.range(0, 1 << at)
                .mapToObj(earlierFailures -> Arguments.of(at, earlierFailures)));
    }

    @ParameterizedTest(name = "orphan at {0}, earlier failures {1}")
    @MethodSource("everyOrphan")
    @DisplayName("an orphan stores what happened so far, names what was never attempted, and rethrows")
    void everyOrphanPosition(int orphanAt, int earlierFailures) {
        List<List<EvaluationTask.Forecast>> buckets = oneTaskPerBucket();
        collects(tasksOf(buckets, IntStream.range(0, 6).mapToObj(i -> evaluated(100 + i)).toList(),
                WeatherPrefetchReport.none()));
        List<CandidateDisposition> stored = new ArrayList<>();
        Long runId = null;
        for (int i = 0; i < orphanAt; i++) {
            boolean fails = (earlierFailures & 1 << i) != 0;
            bucketAnswers(buckets.get(i), fails ? EvaluationHandle.empty() : accepted(i));
            stored.add(fails ? failed(100 + i, LABELS.get(i) + " batch submission failed")
                    : evaluated(100 + i));
            if (!fails && runId == null) {
                runId = 500L + i;
            }
        }
        OrphanedBatchException orphan = new OrphanedBatchException("orphan-id", new IllegalStateException());
        bucketThrows(buckets.get(orphanAt), orphan);
        stored.add(evaluated(100 + orphanAt));
        for (int i = orphanAt + 1; i < 6; i++) {
            stored.add(failed(100 + i, LABELS.get(i) + ORPHAN_NOTE));
        }
        if (runId == null) {
            runId = 900L;
            when(jobRunService.startDispositionAnchorRun(6)).thenReturn(runId);
        }

        assertThatThrownBy(this::submit).isSameAs(orphan);

        verify(dispositionService).persist(RUN_ID, runId, stored);
        for (int i = 0; i <= orphanAt; i++) {
            verify(evaluationService).submit(buckets.get(i), BatchTriggerSource.SCHEDULED, RUN_ID);
        }
        verifyNoMoreInteractions(evaluationService, dispositionService);
        assertThat(logLines()).noneMatch(line -> line.contains("Forecast batch split"));
        assertThat(flag("forecastBatchRunning")).isFalse();
    }

    @Test
    @DisplayName("the orphan line names the batch, its size and the never-attempted buckets")
    void orphanLogLine() {
        List<List<EvaluationTask.Forecast>> buckets = oneTaskPerBucket();
        collects(tasksOf(buckets, List.of(), WeatherPrefetchReport.none()));
        bucketAnswers(buckets.get(0), accepted(0));
        bucketAnswers(buckets.get(1), accepted(1));
        bucketAnswers(buckets.get(2), accepted(2));
        bucketThrows(buckets.get(3), new OrphanedBatchException("orphan-id", new IllegalStateException()));

        Throwable thrown = catchThrowable(this::submit);

        assertThat(thrown).isInstanceOf(OrphanedBatchException.class);

        assertThat(logLines()).contains("ERROR [BATCH DIAG] far-term coastal bucket's batch "
                + "(batchId=orphan-id) was created at Anthropic but its tracking row could not be persisted "
                + "locally — its 1 candidate(s) stay EVALUATED (a real request reached Claude for them); "
                + "2 bucket(s) after it were never attempted at all (bluebell, woodland) and their "
                + "candidate(s) become SUBMISSION_FAILED; persisting the cycle's dispositions collected so "
                + "far before this failure takes down the whole run");
        assertThat(appender.list).filteredOn(event -> event.getFormattedMessage().contains("orphan-id"))
                .singleElement()
                .satisfies(event -> assertThat(((ThrowableProxy) event.getThrowableProxy()).getThrowable())
                        .isSameAs(thrown));
    }

    @ParameterizedTest(name = "{0}: {1}")
    @CsvSource(delimiter = '|', value = {
        "EVALUATED|near-term inland+bluebell batch submission failed",
        "FORCE_EVALUATED|near-term inland+bluebell batch submission failed (forced)",
    })
    @DisplayName("a pairing with one side failed and the other never attempted says submission failed")
    void failedThenNeverAttempted(DispositionCategory category, String expected) {
        orphanedPairing(true, disposition(1, category, "x"), failed(1, expected));
    }

    @ParameterizedTest(name = "{0}")
    @CsvSource(delimiter = '|', value = {
        "EVALUATED|near-term coastal+woodland" + ORPHAN_NOTE,
        "FORCE_EVALUATED|near-term coastal+woodland" + ORPHAN_NOTE + " (forced)",
    })
    @DisplayName("a pairing with both sides never attempted says not submitted")
    void bothNeverAttempted(DispositionCategory category, String expected) {
        List<EvaluationTask.Forecast> first = List.of(task(9));
        List<EvaluationTask.Forecast> sky = List.of(task(1));
        List<EvaluationTask.Forecast> wood = List.of(task(1), task(2));
        collects(tasksOf(List.of(first, sky, List.of(), List.of(), List.of(), wood),
                List.of(disposition(1, category, "x")), WeatherPrefetchReport.none()));
        bucketThrows(first, new OrphanedBatchException("orphan-id", new IllegalStateException()));
        when(jobRunService.startDispositionAnchorRun(1)).thenReturn(900L);

        assertThatThrownBy(this::submit).isInstanceOf(OrphanedBatchException.class);

        verify(dispositionService).persist(RUN_ID, 900L, List.of(failed(1, expected)));
    }

    @Test
    @DisplayName("an orphaned sky bucket's pairing keeps a note when its bluebell side never ran")
    void orphanedSkyPairing() {
        orphanedPairing(false, evaluated(1), disposition(1, DispositionCategory.EVALUATED,
                "bluebell batch not submitted for part of this candidate's pairing — an earlier bucket's "
                        + "batch was orphaned; the rest was evaluated normally"));
    }

    /**
     * Sky in near-term inland (failed normally when {@code skyFails}, else orphaned); the orphan of a
     * failed sky comes from near-term coastal; bluebell is never attempted.
     */
    private void orphanedPairing(boolean skyFails, CandidateDisposition collected,
            CandidateDisposition stored) {
        List<EvaluationTask.Forecast> sky = List.of(task(1));
        List<EvaluationTask.Forecast> between = skyFails ? List.of(task(9)) : List.of();
        List<EvaluationTask.Forecast> bluebell = List.of(task(1), task(2));
        collects(tasksOf(List.of(sky, between, List.of(), List.of(), bluebell, List.of()),
                List.of(collected), WeatherPrefetchReport.none()));
        OrphanedBatchException orphan = new OrphanedBatchException("orphan-id", new IllegalStateException());
        if (skyFails) {
            bucketAnswers(sky, EvaluationHandle.empty());
            bucketThrows(between, orphan);
        } else {
            bucketThrows(sky, orphan);
        }
        when(jobRunService.startDispositionAnchorRun(1)).thenReturn(900L);

        assertThatThrownBy(this::submit).isSameAs(orphan);

        verify(dispositionService).persist(RUN_ID, 900L, List.of(stored));
    }

    // ── a disposition store that fails ───────────────────────────────────────

    @Test
    @DisplayName("a failed disposition store still writes the pre-fetch calls, propagates, logs no split")
    void storeFails() {
        WeatherPrefetchReport report = new WeatherPrefetchReport(List.of(), 3, 3, null);
        List<EvaluationTask.Forecast> bucket = List.of(task(1));
        collects(tasksOf(List.of(bucket, List.of(), List.of(), List.of(), List.of(), List.of()),
                List.of(evaluated(1)), report));
        bucketAnswers(bucket, accepted(0));
        IllegalStateException broken = new IllegalStateException("db down");
        org.mockito.Mockito.doThrow(broken).when(dispositionService)
                .persist(RUN_ID, 500L, List.of(evaluated(1)));

        assertThatThrownBy(this::submit).isSameAs(broken);

        verify(jobRunService).logPrefetchCalls(500L, report.calls());
        assertThat(logLines()).noneMatch(line -> line.contains("Forecast batch split"));
        assertThat(flag("forecastBatchRunning")).isFalse();
    }

    @Test
    @DisplayName("a pre-fetch write that fails is a WARN and the split is still logged")
    void prefetchWriteFails() {
        WeatherPrefetchReport report = new WeatherPrefetchReport(List.of(), 3, 3, null);
        List<EvaluationTask.Forecast> bucket = List.of(task(1));
        collects(tasksOf(List.of(bucket, List.of(), List.of(), List.of(), List.of(), List.of()),
                List.of(), report));
        bucketAnswers(bucket, accepted(0));
        org.mockito.Mockito.doThrow(new IllegalStateException("db down")).when(jobRunService)
                .logPrefetchCalls(500L, report.calls());

        submit();

        assertThat(logLines()).contains(
                "WARN [BATCH] Could not record the weather pre-fetch calls on a job run: db down")
                .last().asString().startsWith("INFO Forecast batch split");
    }

    @Test
    @DisplayName("an aborted pre-fetch notes why on the anchor run and hands the report back")
    void abortedPrefetch() {
        List<PrefetchCall> calls = List.of();
        WeatherPrefetchReport report = new WeatherPrefetchReport(calls, 4, 0, "none came back");
        collects(tasksOf(List.of(List.of(), List.of(), List.of(), List.of(), List.of(), List.of()),
                List.of(), report));
        when(jobRunService.startDispositionAnchorRun(0,
                "Weather pre-fetch aborted — none came back (Open-Meteo); no batch submitted"))
                .thenReturn(901L);

        ForecastBatchSubmissionOutcome outcome = submit();

        assertThat(outcome.prefetchAbort()).isSameAs(report);
        InOrder order = inOrder(jobRunService, pipelineRunRepository);
        order.verify(pipelineRunRepository).recordDispositionJobRun(RUN_ID, 901L);
        order.verify(jobRunService).logPrefetchCalls(901L, calls);
    }

    @Test
    @DisplayName("the between-steps hook sees what was collected, before anything is submitted")
    void hookSeesCollectionBeforeSubmission() {
        List<EvaluationTask.Forecast> bucket = List.of(task(1));
        collects(tasksOf(List.of(bucket, List.of(), List.of(), List.of(), List.of(), List.of()),
                List.of(evaluated(1)), WeatherPrefetchReport.none()));
        bucketAnswers(bucket, EvaluationHandle.empty());
        when(jobRunService.startDispositionAnchorRun(1)).thenReturn(900L);
        List<ReclassSummary> seen = new ArrayList<>();

        service.submitForecastBatchForPipelineRun(RUN_ID, NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, false, summary -> {
                    verifyNoInteractions(evaluationService, primer);
                    seen.add(summary);
                });

        assertThat(seen).containsExactly(ReclassSummary.from(List.of(evaluated(1))));
    }

    // ── refusals ─────────────────────────────────────────────────────────────

    @ParameterizedTest
    @CsvSource({"pipelineRunId", "candidateStrategy", "eligibilityPolicy", "betweenCollectAndSubmit"})
    @DisplayName("a missing argument is refused by name before the guard is touched")
    void refusals(String missing) {
        assertThatThrownBy(() -> service.submitForecastBatchForPipelineRun(
                "pipelineRunId".equals(missing) ? null : RUN_ID,
                "candidateStrategy".equals(missing) ? null : NightlyCandidateCollectionStrategy.INSTANCE,
                "eligibilityPolicy".equals(missing) ? null : NightlyEligibilityPolicy.INSTANCE,
                false, "betweenCollectAndSubmit".equals(missing) ? null : summary -> { }))
                .isExactlyInstanceOf(NullPointerException.class)
                .hasMessage(missing);

        verifyNoInteractions(collector, evaluationService);
        assertThat(flag("forecastBatchRunning")).isFalse();
    }

    // ── the running flags ────────────────────────────────────────────────────

    /** Every outside call of the orchestrated forecast path; {@code escapes} says which throwables leave. */
    enum ForecastCall {
        COLLECT, HOOK, PRIMER, SUBMIT, SUBMIT_WARMED, ANCHOR, PERSIST, RECORD_RUN, PREFETCH_LOG;

        boolean escapes(Throwable failure) {
            boolean swallowed = this == PRIMER || this == SUBMIT || this == SUBMIT_WARMED
                    || this == RECORD_RUN || this == PREFETCH_LOG;
            return failure instanceof Error || !swallowed;
        }
    }

    static Stream<Arguments> forecastCalls() {
        return Stream.of(ForecastCall.values()).flatMap(call -> Stream.of(
                Arguments.of(call, new IllegalStateException("boom")),
                Arguments.of(call, new AssertionError("boom"))));
    }

    @ParameterizedTest(name = "{0} throws {1}")
    @MethodSource("forecastCalls")
    @DisplayName("the forecast flag is freed whatever any outside call throws")
    void forecastFlagFreed(ForecastCall at, Throwable failure) {
        boolean anchors = at == ForecastCall.ANCHOR || at == ForecastCall.RECORD_RUN;
        WeatherPrefetchReport report = new WeatherPrefetchReport(List.of(), 1, 1, null);
        List<EvaluationTask.Forecast> bucket = List.of(task(1));
        ScheduledBatchTasks tasks = tasksOf(
                List.of(anchors ? List.of() : bucket, List.of(), List.of(), List.of(), List.of(), List.of()),
                at == ForecastCall.RECORD_RUN ? List.of() : List.of(evaluated(1)), report);
        if (at == ForecastCall.COLLECT) {
            when(collector.collectScheduledBatches(NightlyCandidateCollectionStrategy.INSTANCE,
                    NightlyEligibilityPolicy.INSTANCE, false)).thenThrow(failure);
        } else {
            collects(tasks);
        }
        if (at == ForecastCall.PRIMER) {
            when(primer.prime(List.of(bucket, List.of(), List.of(), List.of()))).thenThrow(failure);
        }
        if (at == ForecastCall.SUBMIT) {
            bucketThrows(bucket, failure);
        } else if (at == ForecastCall.SUBMIT_WARMED) {
            when(primer.prime(List.of(bucket, List.of(), List.of(), List.of())))
                    .thenReturn(new BatchCachePrimer.PrimeResult(Set.of("p"), Map.of(), 0));
            when(evaluationService.submitWarmed(bucket, BatchTriggerSource.SCHEDULED, RUN_ID, Set.of("p")))
                    .thenThrow(failure);
        } else if (!anchors && at != ForecastCall.COLLECT && at != ForecastCall.HOOK
                && !(at == ForecastCall.PRIMER && failure instanceof Error)) {
            bucketAnswers(bucket, accepted(0));
        }
        stubStoreFailure(at, failure, report);

        Throwable thrown = catchThrowable(() -> service.submitForecastBatchForPipelineRun(RUN_ID,
                NightlyCandidateCollectionStrategy.INSTANCE, NightlyEligibilityPolicy.INSTANCE, false,
                summary -> {
                    if (at == ForecastCall.HOOK) {
                        sneaky(failure);
                    }
                }));

        assertThat(thrown).isSameAs(at.escapes(failure) ? failure : null);
        assertThat(flag("forecastBatchRunning")).isFalse();
    }

    private void stubStoreFailure(ForecastCall at, Throwable failure, WeatherPrefetchReport report) {
        boolean submitFailsSoAnchored = (at == ForecastCall.SUBMIT || at == ForecastCall.SUBMIT_WARMED)
                && !(failure instanceof Error);
        if (submitFailsSoAnchored) {
            when(jobRunService.startDispositionAnchorRun(1)).thenReturn(900L);
        }
        switch (at) {
            case ANCHOR -> {
                when(jobRunService.startDispositionAnchorRun(1)).thenThrow(failure);
                when(jobRunService.startDispositionAnchorRun(0)).thenReturn(901L);
            }
            case PERSIST -> org.mockito.Mockito.doThrow(failure).when(dispositionService)
                    .persist(RUN_ID, 500L, List.of(evaluated(1)));
            case RECORD_RUN -> {
                when(jobRunService.startDispositionAnchorRun(0)).thenReturn(900L);
                org.mockito.Mockito.doThrow(failure).when(pipelineRunRepository)
                        .recordDispositionJobRun(RUN_ID, 900L);
            }
            case PREFETCH_LOG -> org.mockito.Mockito.doThrow(failure).when(jobRunService)
                    .logPrefetchCalls(500L, report.calls());
            default -> {
                // Stubbed by the caller.
            }
        }
    }

    @SuppressWarnings("unchecked")
    private static <T extends Throwable> void sneaky(Throwable failure) throws T {
        throw (T) failure;
    }

    enum RegionCall {
        COLLECT, INLAND, COASTAL, PREFETCH_LOG;
    }

    static Stream<Arguments> regionCalls() {
        return Stream.of(RegionCall.values()).flatMap(call -> Stream.of(
                Arguments.of(call, new IllegalStateException("boom")),
                Arguments.of(call, new AssertionError("boom"))));
    }

    @ParameterizedTest(name = "{0} throws {1}")
    @MethodSource("regionCalls")
    @DisplayName("the shared flag is freed whatever the admin region path's outside calls throw")
    void regionFlagFreed(RegionCall at, Throwable failure) {
        List<EvaluationTask.Forecast> inland = List.of(task(1));
        List<EvaluationTask.Forecast> coastal = List.of(task(2));
        WeatherPrefetchReport report = new WeatherPrefetchReport(List.of(), 1, 1, null);
        if (at == RegionCall.COLLECT) {
            when(collector.collectRegionFilteredBatches(List.of(3L))).thenThrow(failure);
        } else {
            when(collector.collectRegionFilteredBatches(List.of(3L)))
                    .thenReturn(new RegionFilteredBatchTasks(inland, coastal, report));
        }
        if (at == RegionCall.INLAND) {
            when(evaluationService.submit(inland, BatchTriggerSource.ADMIN)).thenThrow(failure);
        } else if (at != RegionCall.COLLECT) {
            when(evaluationService.submit(inland, BatchTriggerSource.ADMIN)).thenReturn(accepted(0));
        }
        if (at == RegionCall.INLAND && !(failure instanceof Error)) {
            when(evaluationService.submit(coastal, BatchTriggerSource.ADMIN)).thenReturn(accepted(1));
        }
        if (at == RegionCall.COASTAL) {
            when(evaluationService.submit(coastal, BatchTriggerSource.ADMIN)).thenThrow(failure);
        }
        if (at == RegionCall.PREFETCH_LOG) {
            when(evaluationService.submit(coastal, BatchTriggerSource.ADMIN)).thenReturn(accepted(1));
            org.mockito.Mockito.doThrow(failure).when(jobRunService).logPrefetchCalls(500L, report.calls());
        }

        Throwable thrown = catchThrowable(() -> service.submitScheduledBatchForRegions(List.of(3L)));

        // A bucket's own RuntimeException is that bucket failed, and the pre-fetch log swallows its own.
        boolean swallowed = at != RegionCall.COLLECT && !(failure instanceof Error);
        assertThat(thrown).isSameAs(swallowed ? null : failure);
        assertThat(flag("forecastBatchRunning")).isFalse();
    }

    enum AuroraCall {
        ENABLED, FETCH, DERIVE, THRESHOLD, FIND, TRIAGE, MODEL, SUBMIT;
    }

    static Stream<Arguments> auroraCalls() {
        return Stream.of(AuroraCall.values()).flatMap(call -> Stream.of(
                Arguments.of(call, new IllegalStateException("boom")),
                Arguments.of(call, new AssertionError("boom"))));
    }

    @ParameterizedTest(name = "{0} throws {1}")
    @MethodSource("auroraCalls")
    @DisplayName("the aurora flag is freed whatever any outside call throws")
    void auroraFlagFreed(AuroraCall at, Throwable failure) {
        stubAuroraUpTo(at, failure);

        Throwable thrown = catchThrowable(service::submitAuroraBatch);

        boolean swallowed = at == AuroraCall.FETCH && !(failure instanceof Error);
        assertThat(thrown).isSameAs(swallowed ? null : failure);
        assertThat(flag("auroraBatchRunning")).isFalse();
    }

    private void stubAuroraUpTo(AuroraCall at, Throwable failure) {
        LocationEntity place = location(1, "North East");
        SpaceWeatherData weather = new SpaceWeatherData(List.of(), List.of(), null, List.of(), List.of());
        List<LocationEntity> places = List.of(place);
        if (at == AuroraCall.ENABLED) {
            when(auroraProperties.isEnabled()).thenThrow(failure);
            return;
        }
        when(auroraProperties.isEnabled()).thenReturn(true);
        if (at == AuroraCall.FETCH) {
            when(noaaSwpcClient.fetchAll()).thenThrow(failure);
            return;
        }
        when(noaaSwpcClient.fetchAll()).thenReturn(weather);
        if (at == AuroraCall.DERIVE) {
            when(auroraOrchestrator.deriveAlertLevel(weather)).thenThrow(failure);
            return;
        }
        when(auroraOrchestrator.deriveAlertLevel(weather)).thenReturn(AlertLevel.MODERATE);
        if (at == AuroraCall.THRESHOLD) {
            when(auroraProperties.getBortleThreshold()).thenThrow(failure);
            return;
        }
        when(auroraProperties.getBortleThreshold()).thenReturn(new AuroraProperties.BortleThreshold());
        if (at == AuroraCall.FIND) {
            when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenThrow(failure);
            return;
        }
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(places);
        when(nightWindows.restOfNight(CLOCK.instant())).thenReturn(DARK_HOURS);
        if (at == AuroraCall.TRIAGE) {
            when(weatherTriageService.triage(places, DARK_HOURS)).thenThrow(failure);
            return;
        }
        when(weatherTriageService.triage(places, DARK_HOURS)).thenReturn(
                new WeatherTriageService.TriageResult(places, List.of(), Map.of(place, 30)));
        if (at == AuroraCall.MODEL) {
            when(modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION)).thenThrow(failure);
            return;
        }
        when(modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION)).thenReturn(EvaluationModel.HAIKU);
        when(evaluationService.submit(List.of(new EvaluationTask.Aurora(AlertLevel.MODERATE, TODAY,
                EvaluationModel.HAIKU, places, Map.of(place, 30), weather, TriggerType.FORECAST_LOOKAHEAD,
                null)), BatchTriggerSource.SCHEDULED)).thenThrow(failure);
    }

    // ── two starts at once ───────────────────────────────────────────────────

    /** Each way into a guarded run, with the first outside call a run that got in makes. */
    enum Door {
        ORCHESTRATED("collectScheduledBatches"), REGION("collectRegionFilteredBatches"), AURORA("isEnabled");

        private final String firstCall;

        Door(String firstCall) {
            this.firstCall = firstCall;
        }

        void open(ScheduledBatchEvaluationService service) {
            switch (this) {
                case ORCHESTRATED -> service.submitForecastBatchForPipelineRun(RUN_ID);
                case REGION -> service.submitScheduledBatchForRegions(List.of(3L));
                case AURORA -> service.submitAuroraBatch();
            }
        }

        Object nothingToDo() {
            return switch (this) {
                case ORCHESTRATED -> ScheduledBatchTasks.empty();
                case REGION -> RegionFilteredBatchTasks.empty();
                case AURORA -> false;
            };
        }
    }

    /**
     * One round of simultaneous starts: how many got in, and the latch a run that got in waits on until
     * every other start has either been refused or got in too, so a broken guard cannot hang the round.
     */
    private record Round(AtomicInteger entered, CountDownLatch arrived) {
        Round(int starters) {
            this(new AtomicInteger(), new CountDownLatch(starters));
        }
    }

    @ParameterizedTest
    @EnumSource(Door.class)
    @DisplayName("of many starts released together, exactly one gets in, round after round")
    void simultaneousStarts(Door door) throws Exception {
        int starters = Math.clamp(Runtime.getRuntime().availableProcessors(), 2, 4);
        AtomicReference<Round> round = new AtomicReference<>();
        Answer<Object> firstCall = invocation -> {
            if (!invocation.getMethod().getName().equals(door.firstCall)) {
                return null;
            }
            Round current = round.get();
            current.entered().incrementAndGet();
            current.arrived().countDown();
            assertThat(current.arrived().await(5, TimeUnit.SECONDS)).isTrue();
            return door.nothingToDo();
        };
        collector = mock(ForecastTaskCollector.class, withSettings().stubOnly().defaultAnswer(firstCall));
        auroraProperties = mock(AuroraProperties.class, withSettings().stubOnly().defaultAnswer(firstCall));
        service = newService(CLOCK);
        List<Integer> enteredPerRound = new ArrayList<>();
        ch.qos.logback.classic.Level before = serviceLogger.getLevel();
        serviceLogger.setLevel(ch.qos.logback.classic.Level.ERROR);
        try (ExecutorService pool = Executors.newFixedThreadPool(starters)) {
            for (int i = 0; i < ROUNDS; i++) {
                round.set(new Round(starters));
                startTogether(pool, starters, () -> {
                    door.open(service);
                    round.get().arrived().countDown();
                });
                enteredPerRound.add(round.get().entered().get());
            }
        } finally {
            serviceLogger.setLevel(before);
        }

        assertThat(enteredPerRound).hasSize(ROUNDS).containsOnly(1);
    }

    /** Runs the task on every thread, each spinning until all are running so they start together. */
    private static void startTogether(ExecutorService pool, int starters, Runnable task) throws Exception {
        AtomicInteger ready = new AtomicInteger();
        List<Future<?>> runs = new ArrayList<>();
        for (int i = 0; i < starters; i++) {
            runs.add(pool.submit(() -> {
                ready.incrementAndGet();
                while (ready.get() < starters) {
                    Thread.onSpinWait();
                }
                task.run();
            }));
        }
        for (Future<?> run : runs) {
            run.get(10, TimeUnit.SECONDS);
        }
    }

    @Test
    @DisplayName("while a forecast run is held: both forecast doors are refused, aurora still runs")
    void forecastHeld() {
        atomic("forecastBatchRunning").set(true);
        when(auroraProperties.isEnabled()).thenReturn(false);

        ForecastBatchSubmissionOutcome outcome = submit();
        BatchSubmitResult region = service.submitScheduledBatchForRegions(List.of(3L));
        SchedulerFireOutcome.Report aurora = SchedulerFireOutcome.capture(service::submitAuroraBatch);

        assertThat(outcome).isEqualTo(ForecastBatchSubmissionOutcome.dropped());
        assertThat(region).isNull();
        assertThat(aurora.summary()).isEqualTo("Aurora is switched off");
        assertThat(logLines()).containsExactly(
                "WARN Forecast batch already running — orchestrator trigger dropped (pipelineRunId=7)",
                "WARN Forecast batch already running — skipping concurrent trigger",
                "INFO Aurora batch skipped — aurora.enabled=false");
        verifyNoInteractions(collector);
        assertThat(flag("forecastBatchRunning")).isTrue();
    }

    @Test
    @DisplayName("while an aurora run is held, the next is skipped and reported; forecast still runs")
    void auroraHeld() {
        atomic("auroraBatchRunning").set(true);
        collects(ScheduledBatchTasks.empty());

        SchedulerFireOutcome.Report aurora = SchedulerFireOutcome.capture(service::submitAuroraBatch);
        boolean forecast = service.submitForecastBatchForPipelineRun(RUN_ID);

        assertThat(aurora.status()).isEqualTo(SchedulerFireStatus.SKIPPED);
        assertThat(aurora.summary()).isEqualTo("Already running — skipped");
        assertThat(forecast).isTrue();
        assertThat(logLines()).first().isEqualTo("WARN Aurora batch already running — skipping concurrent trigger");
        verifyNoInteractions(noaaSwpcClient);
        assertThat(flag("auroraBatchRunning")).isTrue();
    }

    @Test
    @DisplayName("the admin reset frees both flags and says so")
    void reset() {
        atomic("forecastBatchRunning").set(true);
        atomic("auroraBatchRunning").set(true);

        service.resetBatchGuards();

        assertThat(flag("forecastBatchRunning")).isFalse();
        assertThat(flag("auroraBatchRunning")).isFalse();
        assertThat(logLines()).containsExactly("WARN Batch guards manually reset by admin");
    }

    // ── day horizon ──────────────────────────────────────────────────────────

    @ParameterizedTest(name = "at {0}, {1} is {2}")
    @CsvSource({
        "2026-03-28T23:30:00Z, 2026-03-29, T+1",
        "2026-03-29T00:30:00Z, 2026-03-29, T+0",
        "2026-03-29T23:30:00Z, 2026-03-30, T+0",
        "2026-06-30T22:59:59Z, 2026-07-01, T+1",
        "2026-06-30T23:00:00Z, 2026-07-01, T+0",
        "2026-10-24T23:30:00Z, 2026-10-25, T+0",
        "2026-10-25T23:30:00Z, 2026-10-26, T+1",
        "2026-12-31T23:59:59Z, 2027-01-01, T+1",
        "2027-01-01T00:00:00Z, 2027-01-01, T+0",
    })
    @DisplayName("horizon labels count from the UK civil date")
    void horizonLabels(String now, LocalDate date, String label) {
        service = newService(Clock.fixed(Instant.parse(now), ZoneOffset.UTC));
        List<EvaluationTask.Forecast> bucket = List.of(task(1, date, TargetType.SUNRISE));
        collects(tasksOf(List.of(bucket, List.of(), List.of(), List.of(), List.of(), List.of()),
                List.of(), WeatherPrefetchReport.none()));
        bucketAnswers(bucket, accepted(0));

        submit();

        assertThat(logLines().getFirst()).contains("by date: [" + label + "=1]");
    }

    @Test
    @DisplayName("an empty admin collection that did not abort says nothing")
    void adminEmpty() {
        when(collector.collectRegionFilteredBatches(List.of())).thenReturn(RegionFilteredBatchTasks.empty());

        assertThat(service.submitScheduledBatchForRegions(List.of())).isNull();

        assertThat(logLines()).isEmpty();
        verifyNoInteractions(evaluationService, jobRunService);
    }

    @Test
    @DisplayName("an admin batch with neither side accepted writes no anchor run for its pre-fetch calls")
    void adminNothingAcceptedNoAnchor() {
        List<EvaluationTask.Forecast> inland = List.of(task(1));
        List<EvaluationTask.Forecast> coastal = List.of(task(2));
        when(collector.collectRegionFilteredBatches(List.of(3L))).thenReturn(
                new RegionFilteredBatchTasks(inland, coastal, new WeatherPrefetchReport(List.of(), 2, 2, null)));
        when(evaluationService.submit(inland, BatchTriggerSource.ADMIN)).thenReturn(EvaluationHandle.empty());
        when(evaluationService.submit(coastal, BatchTriggerSource.ADMIN)).thenReturn(EvaluationHandle.empty());

        assertThat(service.submitScheduledBatchForRegions(List.of(3L))).isNull();

        verifyNoInteractions(jobRunService, pipelineRunRepository);
    }

    @Test
    @DisplayName("admin split line and result: batch ids, failed and empty sides")
    void adminSplitLine() {
        List<EvaluationTask.Forecast> coastal = List.of(task(2), task(3));
        when(collector.collectRegionFilteredBatches(List.of(3L)))
                .thenReturn(new RegionFilteredBatchTasks(List.of(), coastal));
        when(evaluationService.submit(coastal, BatchTriggerSource.ADMIN)).thenReturn(accepted(1));

        BatchSubmitResult result = service.submitScheduledBatchForRegions(List.of(3L));

        assertThat(result).isEqualTo(new BatchSubmitResult(501L, "batch-1", 1));
        assertThat(logLines()).containsExactly(
                "INFO [BATCH DIAG] Admin batch split: 0 inland in (empty), 2 coastal in batch-1");
        verify(evaluationService).submit(coastal, BatchTriggerSource.ADMIN);
        verifyNoMoreInteractions(evaluationService);
    }
}
