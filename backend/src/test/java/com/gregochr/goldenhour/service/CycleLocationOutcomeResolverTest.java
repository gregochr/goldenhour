package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.ForecastBatchEntity;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BatchCallOutcome;
import com.gregochr.goldenhour.model.CycleDisposition;
import com.gregochr.goldenhour.model.CycleScoredComponent;
import com.gregochr.goldenhour.model.CyclePlaceEvidence;
import com.gregochr.goldenhour.model.CyclePlaceEvidenceFixtures;
import com.gregochr.goldenhour.model.CyclePlaceEvidence.Lane;
import com.gregochr.goldenhour.repository.ApiCallLogRepository;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.repository.ForecastRunDispositionRepository;
import com.gregochr.goldenhour.repository.ForecastScoreRepository;
import com.gregochr.goldenhour.repository.PipelineRunRepository;
import com.gregochr.goldenhour.service.evaluation.CustomIdFactory;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link CycleLocationOutcomeResolver}: a synthetic cycle's recorded dispositions and
 * batch results, reduced to per-lane evidence for each place.
 */
@ExtendWith(MockitoExtension.class)
class CycleLocationOutcomeResolverTest {

    private static final long RUN_ID = 300L;
    private static final long JOB_RUN_ID = 9001L;
    private static final String BATCH_ID = "msgbatch_first";
    private static final String RETRY_BATCH_ID = "msgbatch_retry";
    private static final LocalDate DATE = LocalDate.of(2026, 10, 2);

    @Mock
    private ForecastBatchRepository forecastBatchRepository;

    @Mock
    private ForecastRunDispositionRepository dispositionRepository;

    @Mock
    private ApiCallLogRepository apiCallLogRepository;

    @Mock
    private ForecastScoreRepository forecastScoreRepository;

    @Mock
    private PipelineRunRepository pipelineRunRepository;

    private static final long ANCHOR_JOB_RUN_ID = 8001L;

    private CycleLocationOutcomeResolver resolver() {
        return new CycleLocationOutcomeResolver(
                forecastBatchRepository, dispositionRepository, apiCallLogRepository,
                pipelineRunRepository, forecastScoreRepository);
    }

    private static ForecastBatchEntity batch(String anthropicId, BatchType type, Long jobRunId) {
        ForecastBatchEntity batch = new ForecastBatchEntity(
                anthropicId, type, 10, Instant.parse("2026-10-03T01:00:00Z"));
        batch.setPipelineRunId(RUN_ID);
        batch.setJobRunId(jobRunId);
        return batch;
    }

    private void cycleWithBatches(ForecastBatchEntity... batches) {
        when(forecastBatchRepository.findByPipelineRunId(RUN_ID)).thenReturn(List.of(batches));
    }

    private void firstBatchWith(List<CycleDisposition> dispositions,
            List<BatchCallOutcome> results) {
        cycleWithBatches(batch(BATCH_ID, BatchType.FORECAST, JOB_RUN_ID));
        when(dispositionRepository.findCycleDispositions(List.of(JOB_RUN_ID)))
                .thenReturn(dispositions);
        when(apiCallLogRepository.findBatchCallOutcomes(List.of(BATCH_ID))).thenReturn(results);
    }

    private static CycleDisposition disposition(long locationId, String category) {
        return new CycleDisposition(locationId, category);
    }

    private static BatchCallOutcome sky(long locationId, boolean succeeded) {
        return new BatchCallOutcome(
                CustomIdFactory.forForecast(locationId, DATE, TargetType.SUNSET), succeeded,
                succeeded ? null : "errored");
    }

    private static BatchCallOutcome woodland(long locationId, boolean succeeded) {
        return new BatchCallOutcome(
                CustomIdFactory.forWoodland(locationId, DATE, TargetType.SUNRISE), succeeded,
                succeeded ? null : "errored");
    }

    private static BatchCallOutcome bluebell(long locationId, boolean succeeded) {
        return new BatchCallOutcome(
                CustomIdFactory.forBluebell(locationId, DATE, TargetType.SUNRISE), succeeded,
                succeeded ? null : "errored");
    }

    @Test
    @DisplayName("a scored sky result puts the place in the sky success lane and it got through")
    void scoredSkyResult_succeededInSky() {
        firstBatchWith(List.of(disposition(1L, "EVALUATED")), List.of(sky(1L, true)));

        Map<Long, CyclePlaceEvidence> evidence = resolver().resolve(RUN_ID);

        assertThat(evidence).containsOnlyKeys(1L);
        assertThat(evidence.get(1L)).isEqualTo(CyclePlaceEvidenceFixtures.scoredIn(Lane.SKY));
        assertThat(evidence.get(1L).gotThrough()).isTrue();
    }

    @Test
    @DisplayName("a triaged place got through, as triage-only evidence with no Claude result lane")
    void triaged_triageOnly() {
        firstBatchWith(List.of(disposition(2L, "SKIPPED_TRIAGED")), List.of());

        CyclePlaceEvidence evidence = resolver().resolve(RUN_ID).get(2L);

        assertThat(evidence).isEqualTo(CyclePlaceEvidenceFixtures.triagedOnly());
        assertThat(evidence.gotThrough()).isTrue();
        assertThat(evidence.hasResultIn(Lane.SKY)).isFalse();
    }

    @Test
    @DisplayName("a collection error (SKIPPED_ERROR) is a collection failure")
    void collectionError_collectionFailure() {
        firstBatchWith(List.of(disposition(3L, "SKIPPED_ERROR")), List.of());

        CyclePlaceEvidence evidence = resolver().resolve(RUN_ID).get(3L);

        assertThat(evidence).isEqualTo(CyclePlaceEvidenceFixtures.collectionError());
        assertThat(evidence.failed()).isTrue();
    }

    @Test
    @DisplayName("an errored sky result with no success is a failure in the sky lane")
    void erroredSkyResult_failedInSky() {
        firstBatchWith(List.of(disposition(4L, "EVALUATED")), List.of(sky(4L, false)));

        CyclePlaceEvidence evidence = resolver().resolve(RUN_ID).get(4L);

        assertThat(evidence).isEqualTo(CyclePlaceEvidenceFixtures.failedIn(Lane.SKY));
        assertThat(evidence.failed()).isTrue();
    }

    @Test
    @DisplayName("every category that means nothing was sent or judged leaves no evidence either way")
    void skippedCategories_nothing() {
        firstBatchWith(List.of(
                disposition(10L, "SKIPPED_CACHED"),
                disposition(11L, "SKIPPED_PAST_DATE"),
                disposition(12L, "SKIPPED_TRAVEL_DAY"),
                disposition(13L, "SKIPPED_HARD_CONSTRAINT"),
                disposition(14L, "SKIPPED_STABILITY"),
                disposition(15L, "SKIPPED_NO_PROMPT"),
                disposition(16L, "SKIPPED_UNKNOWN_LOCATION"),
                disposition(17L, "SKIPPED_NO_REFRESH_NEEDED"),
                disposition(18L, "SUBMISSION_FAILED"),
                disposition(19L, "EVALUATED"),
                disposition(20L, "FORCE_EVALUATED")), List.of());

        Map<Long, CyclePlaceEvidence> evidence = resolver().resolve(RUN_ID);

        assertThat(evidence).hasSize(11);
        assertThat(evidence.values()).containsOnly(CyclePlaceEvidence.nothing());
        assertThat(evidence.values()).noneMatch(CyclePlaceEvidence::attempted);
    }

    @Test
    @DisplayName("a stability skip beside failing Claude requests is not a success: the place "
            + "stays failed, so its stability-skipped far slots cannot reset it every night")
    void stabilitySkipDoesNotMaskFailingRequests() {
        firstBatchWith(
                List.of(disposition(5L, "SKIPPED_STABILITY"), disposition(5L, "EVALUATED")),
                List.of(sky(5L, false)));

        assertThat(resolver().resolve(RUN_ID).get(5L)).isEqualTo(CyclePlaceEvidenceFixtures.failedIn(Lane.SKY));
    }

    @Test
    @DisplayName("a woodland-only place is judged by its woodland-lane result (wd- custom id)")
    void woodlandOnlyPlace_judgedByWoodlandLane() {
        firstBatchWith(
                List.of(disposition(6L, "EVALUATED"), disposition(7L, "EVALUATED")),
                List.of(woodland(6L, true), woodland(7L, false)));

        Map<Long, CyclePlaceEvidence> evidence = resolver().resolve(RUN_ID);

        assertThat(evidence.get(6L)).isEqualTo(CyclePlaceEvidenceFixtures.scoredIn(Lane.WOODLAND));
        assertThat(evidence.get(7L)).isEqualTo(CyclePlaceEvidenceFixtures.failedIn(Lane.WOODLAND));
    }

    @Test
    @DisplayName("an open-fell place whose bluebell request failed but whose sky request "
            + "succeeded keeps both facts per lane, and got through")
    void failedBluebellButScoredSky_keepsPerLaneFacts() {
        firstBatchWith(List.of(disposition(8L, "EVALUATED")),
                List.of(bluebell(8L, false), sky(8L, true)));

        CyclePlaceEvidence evidence = resolver().resolve(RUN_ID).get(8L);

        assertThat(evidence.succeededLanes()).isEqualTo(Set.of(Lane.SKY));
        assertThat(evidence.failedLanes()).isEqualTo(Set.of(Lane.BLUEBELL));
        assertThat(evidence.gotThrough()).isTrue();
        assertThat(evidence.failed()).isFalse();
    }

    @Test
    @DisplayName("a place with both a failure and a success in one cycle got through, whichever "
            + "order the rows come in")
    void failureAndSuccessInOneCycle_gotThrough() {
        firstBatchWith(
                List.of(disposition(9L, "SKIPPED_ERROR"), disposition(9L, "SKIPPED_TRIAGED")),
                List.of(sky(9L, false), sky(9L, true), sky(9L, false)));

        CyclePlaceEvidence evidence = resolver().resolve(RUN_ID).get(9L);

        assertThat(evidence.gotThrough()).isTrue();
        assertThat(evidence.failed()).isFalse();
    }

    @Test
    @DisplayName("a request that failed in the first batch and was recovered by the retry batch "
            + "has a success in the sky lane")
    void retryRecovery_gotThrough() {
        cycleWithBatches(batch(BATCH_ID, BatchType.FORECAST, JOB_RUN_ID),
                batch(RETRY_BATCH_ID, BatchType.FORECAST, 9002L));
        when(dispositionRepository.findCycleDispositions(List.of(JOB_RUN_ID, 9002L)))
                .thenReturn(List.of(disposition(21L, "EVALUATED")));
        when(apiCallLogRepository.findBatchCallOutcomes(List.of(BATCH_ID, RETRY_BATCH_ID)))
                .thenReturn(List.of(sky(21L, false), sky(21L, true)));

        assertThat(resolver().resolve(RUN_ID).get(21L).gotThrough()).isTrue();
    }

    @Test
    @DisplayName("a slot the retry triaged away (a SKIPPED_TRIAGED disposition written on retry) "
            + "outweighs the precursor's failed result row: the place got through")
    void retryTriage_outweighsPrecursorFailure() {
        firstBatchWith(
                List.of(disposition(22L, "EVALUATED"), disposition(22L, "SKIPPED_TRIAGED")),
                List.of(sky(22L, false)));

        assertThat(resolver().resolve(RUN_ID).get(22L).gotThrough()).isTrue();
    }

    @Test
    @DisplayName("collection error and a failed sky result both survive in one place's evidence")
    void collectionErrorAndSkyFailure_bothKept() {
        firstBatchWith(List.of(disposition(23L, "SKIPPED_ERROR")), List.of(sky(23L, false)));

        CyclePlaceEvidence evidence = resolver().resolve(RUN_ID).get(23L);

        assertThat(evidence.collectionFailed()).isTrue();
        assertThat(evidence.failedLanes()).isEqualTo(Set.of(Lane.SKY));
    }

    @Test
    @DisplayName("production custom ids carry suffixes (-r{evalRowId} on sky, -f when forced): "
            + "both still resolve to their place and lane")
    void suffixedProductionCustomIds_resolve() {
        firstBatchWith(List.of(), List.of(
                new BatchCallOutcome(
                        CustomIdFactory.forForecast(40L, DATE, TargetType.SUNSET, 9876L, true),
                        true, null),
                new BatchCallOutcome(
                        CustomIdFactory.forWoodland(41L, DATE, TargetType.SUNRISE, true),
                        false, "errored"),
                new BatchCallOutcome(
                        CustomIdFactory.forBluebell(42L, DATE, TargetType.SUNRISE, true),
                        true, null)));

        Map<Long, CyclePlaceEvidence> evidence = resolver().resolve(RUN_ID);

        assertThat(evidence.get(40L)).isEqualTo(CyclePlaceEvidenceFixtures.scoredIn(Lane.SKY));
        assertThat(evidence.get(41L)).isEqualTo(CyclePlaceEvidenceFixtures.failedIn(Lane.WOODLAND));
        assertThat(evidence.get(42L)).isEqualTo(CyclePlaceEvidenceFixtures.scoredIn(Lane.BLUEBELL));
    }

    @Test
    @DisplayName("JFDI and force-submit custom ids are sky-lane results for their place")
    void jfdiAndForceSubmitCustomIds_areSkyLaneResults() {
        firstBatchWith(List.of(), List.of(
                new BatchCallOutcome("jfdi-50-2026-10-02-SUNSET", true, null),
                new BatchCallOutcome("force-north-51-2026-10-02-SUNSET", false, "errored")));

        Map<Long, CyclePlaceEvidence> evidence = resolver().resolve(RUN_ID);

        assertThat(evidence.get(50L)).isEqualTo(CyclePlaceEvidenceFixtures.scoredIn(Lane.SKY));
        assertThat(evidence.get(51L)).isEqualTo(CyclePlaceEvidenceFixtures.failedIn(Lane.SKY));
    }

    @Test
    @DisplayName("an unparseable or aurora custom id cannot be attributed to a place and is ignored")
    void unattributableCustomIds_ignored() {
        firstBatchWith(List.of(), List.of(
                new BatchCallOutcome("garbage", false, "errored"),
                new BatchCallOutcome(
                        CustomIdFactory.forAurora(AlertLevel.MODERATE, DATE), false, "errored")));

        assertThat(resolver().resolve(RUN_ID)).isEmpty();
    }

    @Test
    @DisplayName("a result row with a null succeeded flag is treated as a failure, never a success")
    void nullSucceeded_isFailure() {
        firstBatchWith(List.of(), List.of(new BatchCallOutcome(
                CustomIdFactory.forForecast(23L, DATE, TargetType.SUNSET), null, null)));

        assertThat(resolver().resolve(RUN_ID).get(23L)).isEqualTo(CyclePlaceEvidenceFixtures.failedIn(Lane.SKY));
    }

    @Test
    @DisplayName("an unknown stored disposition string is no evidence either way")
    void unknownDisposition_nothing() {
        firstBatchWith(List.of(disposition(24L, "SOMETHING_FROM_A_NEWER_RELEASE")), List.of());

        assertThat(resolver().resolve(RUN_ID).get(24L)).isEqualTo(CyclePlaceEvidence.nothing());
    }

    @Test
    @DisplayName("a batch with no job run is searched for results but not for dispositions, and "
            + "an AURORA batch is never searched for forecast results at all")
    void batchWithoutJobRunAndAuroraBatch() {
        cycleWithBatches(batch(BATCH_ID, BatchType.FORECAST, null),
                batch("msgbatch_aurora", BatchType.AURORA, 9003L));
        when(dispositionRepository.findCycleDispositions(List.of(9003L))).thenReturn(List.of());
        when(apiCallLogRepository.findBatchCallOutcomes(List.of(BATCH_ID)))
                .thenReturn(List.of(sky(30L, true)));

        assertThat(resolver().resolve(RUN_ID).get(30L)).isEqualTo(CyclePlaceEvidenceFixtures.scoredIn(Lane.SKY));
    }

    // ---- success evidence that does not depend on the audit rows ----

    private static final java.util.Set<Long> LANE_TYPE_IDS = java.util.Set.of(1L, 2L, 3L, 5L, 7L);

    private void scoredRows(CycleScoredComponent... rows) {
        when(forecastScoreRepository.findScoredComponentsByPipelineRun(RUN_ID, LANE_TYPE_IDS))
                .thenReturn(List.of(rows));
    }

    @Test
    @DisplayName("a batch whose job-run bookkeeping failed (null job run, so no api_call_log row "
            + "and no disposition lookup) still shows a place that scored, from forecast_score")
    void nullJobRunBatch_placeScored_succeededFromForecastScore() {
        cycleWithBatches(batch(BATCH_ID, BatchType.FORECAST, null));
        when(apiCallLogRepository.findBatchCallOutcomes(List.of(BATCH_ID))).thenReturn(List.of());
        scoredRows(new CycleScoredComponent(5L, 1L));

        CyclePlaceEvidence evidence = resolver().resolve(RUN_ID).get(5L);

        assertThat(evidence).isEqualTo(CyclePlaceEvidenceFixtures.scoredIn(Lane.SKY));
        assertThat(evidence.gotThrough()).isTrue();
    }

    // ---- incomplete audit evidence: a cycle with an unlogged batch counts no failures ----

    private static final String UNLOGGED_BATCH_ID = "msgbatch_unlogged";

    private void cycleWithOneUnloggedBatch(List<CycleDisposition> dispositions,
            List<BatchCallOutcome> results) {
        cycleWithBatches(batch(BATCH_ID, BatchType.FORECAST, JOB_RUN_ID),
                batch(UNLOGGED_BATCH_ID, BatchType.FORECAST, null));
        when(dispositionRepository.findCycleDispositions(List.of(JOB_RUN_ID)))
                .thenReturn(dispositions);
        when(apiCallLogRepository.findBatchCallOutcomes(List.of(BATCH_ID, UNLOGGED_BATCH_ID)))
                .thenReturn(results);
    }

    @Test
    @DisplayName("a cycle with one null-job-run batch: a place with a failed row in the logged "
            + "batch and no success row is NOT failed (nothing recorded), because the unlogged "
            + "batch may hold its success")
    void incompleteCycle_failedRowIsDowngradedToNothing() {
        cycleWithOneUnloggedBatch(List.of(disposition(1L, "EVALUATED")), List.of(sky(1L, false)));

        CyclePlaceEvidence evidence = resolver().resolve(RUN_ID).get(1L);

        assertThat(evidence).isEqualTo(CyclePlaceEvidence.nothing());
        assertThat(evidence.failed()).isFalse();
    }

    @Test
    @DisplayName("the same cycle: a collection error is likewise downgraded, since the cycle's "
            + "audit evidence cannot show the place's last word")
    void incompleteCycle_collectionErrorIsDowngradedToo() {
        cycleWithOneUnloggedBatch(List.of(disposition(2L, "SKIPPED_ERROR")), List.of());

        assertThat(resolver().resolve(RUN_ID).get(2L)).isEqualTo(CyclePlaceEvidence.nothing());
    }

    @Test
    @DisplayName("the same cycle: a place with a success row is still GOT_THROUGH, and a place "
            + "rescued by a forecast_score row too, so resets still apply")
    void incompleteCycle_successesStillStand() {
        cycleWithOneUnloggedBatch(
                List.of(disposition(3L, "EVALUATED"), disposition(4L, "EVALUATED")),
                List.of(sky(3L, true)));
        scoredRows(new CycleScoredComponent(4L, 1L));

        Map<Long, CyclePlaceEvidence> evidence = resolver().resolve(RUN_ID);

        assertThat(evidence.get(3L).gotThrough()).isTrue();
        assertThat(evidence.get(4L).gotThrough()).isTrue();
    }

    @Test
    @DisplayName("the incomplete cycle logs ONE WARN naming the cycle and the unlogged batch")
    void incompleteCycle_warnsOnceNamingTheBatch() {
        ch.qos.logback.classic.Logger logger = (ch.qos.logback.classic.Logger)
                org.slf4j.LoggerFactory.getLogger(CycleLocationOutcomeResolver.class);
        ch.qos.logback.core.read.ListAppender<ch.qos.logback.classic.spi.ILoggingEvent> appender =
                new ch.qos.logback.core.read.ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        try {
            cycleWithOneUnloggedBatch(List.of(disposition(1L, "EVALUATED")), List.of(sky(1L, false)));

            resolver().resolve(RUN_ID);

            List<String> warnings = appender.list.stream()
                    .filter(e -> e.getLevel() == ch.qos.logback.classic.Level.WARN)
                    .map(ch.qos.logback.classic.spi.ILoggingEvent::getFormattedMessage).toList();
            assertThat(warnings).containsExactly(
                    "Pipeline run 300: audit evidence is incomplete (forecast batch(es) "
                            + "[msgbatch_unlogged] have no job run, so their results were never "
                            + "logged), so no failure is counted for this cycle; successes still "
                            + "count");
        } finally {
            logger.detachAppender(appender);
        }
    }

    @Test
    @DisplayName("a cycle whose every forecast batch has a job run keeps FAILED as before, and "
            + "an AURORA batch without one does not make the cycle incomplete")
    void completeCycle_failedRowStaysFailed() {
        cycleWithBatches(batch(BATCH_ID, BatchType.FORECAST, JOB_RUN_ID),
                batch("msgbatch_aurora", BatchType.AURORA, null));
        when(dispositionRepository.findCycleDispositions(List.of(JOB_RUN_ID)))
                .thenReturn(List.of(disposition(5L, "EVALUATED")));
        when(apiCallLogRepository.findBatchCallOutcomes(List.of(BATCH_ID)))
                .thenReturn(List.of(sky(5L, false)));

        assertThat(resolver().resolve(RUN_ID).get(5L))
                .isEqualTo(CyclePlaceEvidenceFixtures.failedIn(Lane.SKY));
    }

    @Test
    @DisplayName("forecast_score products map to lanes: SKY, FIERY_SKY and GOLDEN_HOUR are sky, "
            + "BLUEBELL is bluebell, WOODLAND is woodland; TIDAL and INVERSION name no lane")
    void forecastScoreProducts_mapToLanes() {
        cycleWithBatches(batch(BATCH_ID, BatchType.FORECAST, null));
        when(apiCallLogRepository.findBatchCallOutcomes(List.of(BATCH_ID))).thenReturn(List.of());
        scoredRows(new CycleScoredComponent(1L, 1L), new CycleScoredComponent(2L, 2L),
                new CycleScoredComponent(3L, 3L), new CycleScoredComponent(4L, 5L),
                new CycleScoredComponent(5L, 7L), new CycleScoredComponent(6L, 4L),
                new CycleScoredComponent(7L, 6L));

        Map<Long, CyclePlaceEvidence> evidence = resolver().resolve(RUN_ID);

        assertThat(evidence.get(1L)).isEqualTo(CyclePlaceEvidenceFixtures.scoredIn(Lane.SKY));
        assertThat(evidence.get(2L)).isEqualTo(CyclePlaceEvidenceFixtures.scoredIn(Lane.SKY));
        assertThat(evidence.get(3L)).isEqualTo(CyclePlaceEvidenceFixtures.scoredIn(Lane.SKY));
        assertThat(evidence.get(4L)).isEqualTo(CyclePlaceEvidenceFixtures.scoredIn(Lane.BLUEBELL));
        assertThat(evidence.get(5L)).isEqualTo(CyclePlaceEvidenceFixtures.scoredIn(Lane.WOODLAND));
        assertThat(evidence).doesNotContainKeys(6L, 7L);
    }

    @Test
    @DisplayName("a failed result with no success anywhere is still a failure: missing success "
            + "evidence alone never makes a place failed, but a failure row still does")
    void failedResultWithNoScore_unchanged() {
        firstBatchWith(List.of(disposition(8L, "EVALUATED")), List.of(sky(8L, false)));
        scoredRows();

        assertThat(resolver().resolve(RUN_ID).get(8L)).isEqualTo(CyclePlaceEvidenceFixtures.failedIn(Lane.SKY));
    }

    @Test
    @DisplayName("a place with no api_call_log row and no forecast_score row is not failed: "
            + "no evidence at all means nothing")
    void noEvidenceAtAll_isNotAFailure() {
        firstBatchWith(List.of(disposition(9L, "EVALUATED")), List.of());
        scoredRows();

        CyclePlaceEvidence evidence = resolver().resolve(RUN_ID).get(9L);

        assertThat(evidence).isEqualTo(CyclePlaceEvidence.nothing());
        assertThat(evidence.failed()).isFalse();
    }

    @Test
    @DisplayName("a success in both sources is one sky success, and a score outweighs a failed "
            + "audit row for the same place")
    void scoreAndAuditRowsAreUnioned() {
        firstBatchWith(List.of(disposition(10L, "EVALUATED"), disposition(11L, "EVALUATED")),
                List.of(sky(10L, true), sky(11L, false)));
        scoredRows(new CycleScoredComponent(10L, 1L), new CycleScoredComponent(11L, 1L));

        Map<Long, CyclePlaceEvidence> evidence = resolver().resolve(RUN_ID);

        assertThat(evidence.get(10L).succeededLanes()).isEqualTo(Set.of(Lane.SKY));
        assertThat(evidence.get(11L).gotThrough()).isTrue();
        assertThat(evidence.get(11L).failed()).isFalse();
    }

    // ---- the batchless cycle: dispositions on an anchor job run, no forecast_batch row ----

    private void batchlessCycleWithAnchor(List<CycleDisposition> dispositions) {
        when(forecastBatchRepository.findByPipelineRunId(RUN_ID)).thenReturn(List.of());
        when(pipelineRunRepository.findDispositionJobRunId(RUN_ID))
                .thenReturn(Optional.of(ANCHOR_JOB_RUN_ID));
        when(dispositionRepository.findCycleDispositions(List.of(ANCHOR_JOB_RUN_ID)))
                .thenReturn(dispositions);
    }

    @Test
    @DisplayName("a batchless cycle that triaged every candidate away (nothing to submit) still "
            + "resolves: its triaged places got through, found through the remembered anchor run")
    void batchlessCycle_everyCandidateTriaged_gotThrough() {
        batchlessCycleWithAnchor(List.of(
                disposition(1L, "SKIPPED_TRIAGED"), disposition(2L, "SKIPPED_TRIAGED"),
                disposition(3L, "SKIPPED_TRIAGED")));

        Map<Long, CyclePlaceEvidence> evidence = resolver().resolve(RUN_ID);

        assertThat(evidence).containsOnlyKeys(1L, 2L, 3L);
        assertThat(evidence.values()).containsOnly(CyclePlaceEvidenceFixtures.triagedOnly());
        verifyNoInteractions(apiCallLogRepository);
    }

    @Test
    @DisplayName("the 2026-09-29 shape (every submission failed: the anchor run holds only "
            + "SUBMISSION_FAILED rows) still counts nobody: those places are no evidence either way")
    void anchorWithOnlySubmissionFailures_countsNobody() {
        batchlessCycleWithAnchor(List.of(
                disposition(1L, "SUBMISSION_FAILED"), disposition(2L, "SUBMISSION_FAILED")));

        Map<Long, CyclePlaceEvidence> evidence = resolver().resolve(RUN_ID);

        assertThat(evidence.values()).containsOnly(CyclePlaceEvidence.nothing());
        assertThat(evidence.values()).noneMatch(CyclePlaceEvidence::attempted);
    }

    @Test
    @DisplayName("a mixed anchor (some triaged, some submission-failed): the triaged places got "
            + "through, the submission-failed ones are ignored")
    void mixedAnchor_triagedGotThrough_submissionFailedIgnored() {
        batchlessCycleWithAnchor(List.of(
                disposition(1L, "SKIPPED_TRIAGED"), disposition(2L, "SUBMISSION_FAILED")));

        Map<Long, CyclePlaceEvidence> evidence = resolver().resolve(RUN_ID);

        assertThat(evidence.get(1L)).isEqualTo(CyclePlaceEvidenceFixtures.triagedOnly());
        assertThat(evidence.get(2L)).isEqualTo(CyclePlaceEvidence.nothing());
    }

    @Test
    @DisplayName("the job run recorded for a DIFFERENT cycle is never read: the resolver asks for "
            + "its own cycle's link only")
    void anchorOfAnotherCycle_neverRead() {
        when(forecastBatchRepository.findByPipelineRunId(RUN_ID)).thenReturn(List.of());
        assertThat(resolver().resolve(RUN_ID)).isEmpty();
        verify(pipelineRunRepository).findDispositionJobRunId(RUN_ID);
        verify(pipelineRunRepository, never()).findDispositionJobRunId(RUN_ID + 1);
        verifyNoInteractions(dispositionRepository);
        verifyNoInteractions(apiCallLogRepository);
    }

    @Test
    @DisplayName("the recorded job run is searched once even when it is also a batch's job run")
    void anchorEqualToBatchJobRun_notSearchedTwice() {
        when(pipelineRunRepository.findDispositionJobRunId(RUN_ID)).thenReturn(Optional.of(JOB_RUN_ID));
        firstBatchWith(List.of(disposition(1L, "SKIPPED_TRIAGED")), List.of());

        assertThat(resolver().resolve(RUN_ID).get(1L)).isEqualTo(CyclePlaceEvidenceFixtures.triagedOnly());
    }

    @Test
    @DisplayName("with no batch and no recorded job run (the best-effort link write failed) a "
            + "cycle resolves to nothing and queries neither disposition nor result tables")
    void noForecastBatchRowAndNoLink_resolvesToNothing() {
        when(forecastBatchRepository.findByPipelineRunId(RUN_ID)).thenReturn(List.of());

        assertThat(resolver().resolve(RUN_ID)).isEmpty();
        verifyNoInteractions(dispositionRepository);
        verifyNoInteractions(apiCallLogRepository);
        verifyNoInteractions(forecastScoreRepository);
    }

    @Test
    @DisplayName("an incomplete cycle keeps a place that got through in one lane with its failed lane, "
            + "and a place that only failed is emptied")
    void incompleteCycle_onlyFailedPlacesAreEmptied() {
        cycleWithOneUnloggedBatch(List.of(),
                List.of(sky(1L, true), bluebell(1L, false), woodland(2L, false)));

        Map<Long, CyclePlaceEvidence> evidence = resolver().resolve(RUN_ID);

        assertThat(evidence.get(1L).succeededLanes()).isEqualTo(Set.of(Lane.SKY));
        assertThat(evidence.get(1L).failedLanes()).isEqualTo(Set.of(Lane.BLUEBELL));
        assertThat(evidence.get(2L)).isEqualTo(CyclePlaceEvidence.nothing());
    }

    @Test
    @DisplayName("the reads run batches, recorded job run, dispositions, results, scored rows; the WARN "
            + "names every unlogged batch in order")
    void readOrderAndTwoUnloggedBatches() {
        cycleWithBatches(batch("msgbatch_b", BatchType.FORECAST, null),
                batch(BATCH_ID, BatchType.FORECAST, JOB_RUN_ID),
                batch("msgbatch_a", BatchType.FORECAST, null));
        when(pipelineRunRepository.findDispositionJobRunId(RUN_ID)).thenReturn(Optional.of(99L));
        ch.qos.logback.classic.Logger logger = (ch.qos.logback.classic.Logger)
                org.slf4j.LoggerFactory.getLogger(CycleLocationOutcomeResolver.class);
        ch.qos.logback.core.read.ListAppender<ch.qos.logback.classic.spi.ILoggingEvent> appender =
                new ch.qos.logback.core.read.ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        try {
            resolver().resolve(RUN_ID);
        } finally {
            logger.detachAppender(appender);
        }

        org.mockito.InOrder order = org.mockito.Mockito.inOrder(forecastBatchRepository, pipelineRunRepository,
                dispositionRepository, apiCallLogRepository, forecastScoreRepository);
        order.verify(forecastBatchRepository).findByPipelineRunId(RUN_ID);
        order.verify(pipelineRunRepository).findDispositionJobRunId(RUN_ID);
        order.verify(dispositionRepository).findCycleDispositions(List.of(JOB_RUN_ID, 99L));
        order.verify(apiCallLogRepository)
                .findBatchCallOutcomes(List.of("msgbatch_b", BATCH_ID, "msgbatch_a"));
        order.verify(forecastScoreRepository).findScoredComponentsByPipelineRun(RUN_ID, LANE_TYPE_IDS);
        order.verifyNoMoreInteractions();
        assertThat(appender.list).extracting(ch.qos.logback.classic.spi.ILoggingEvent::getFormattedMessage)
                .anyMatch(m -> m.contains("forecast batch(es) [msgbatch_b, msgbatch_a] have"));
    }
}
