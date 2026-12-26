package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.CostProperties;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.model.ApiCallCostRow;
import com.gregochr.goldenhour.model.RunCostProfile;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.repository.ApiCallLogRepository;
import com.gregochr.goldenhour.repository.JobRunRepository;
import com.gregochr.goldenhour.util.Rewind;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Tests for {@link RunCostProfileService}: which logged rows belong to which Run Config tab, how the
 * per-call and per-day figures are derived, and how estimates are priced.
 */
@ExtendWith(MockitoExtension.class)
class RunCostProfileServiceTest {

    private static final Instant NOW = Instant.parse("2026-11-01T12:00:00Z");
    private static final LocalDateTime WINDOW_START = LocalDateTime.of(2026, 10, 2, 23, 0);
    private static final long MICRO_PER_USD = 1_000_000L;
    private static final Pageable LATEST_RATE_PAGE = PageRequest.of(0, 1);

    @Mock
    private ApiCallLogRepository apiCallLogRepository;
    @Mock
    private JobRunRepository jobRunRepository;

    private CostCalculator costCalculator;
    private CostProperties costProperties;
    private MutableClock clock;
    private RunCostProfileService service;

    @BeforeEach
    void setUp() {
        costProperties = new CostProperties();
        costCalculator = new CostCalculator(costProperties);
        clock = new MutableClock(NOW);
        service = new RunCostProfileService(apiCallLogRepository, jobRunRepository, costCalculator,
                costProperties, clock);
    }

    @AfterEach
    void clearRewind() {
        Rewind.clear();
    }

    /** A clock whose instant a test can move. */
    private static final class MutableClock extends Clock {
        private Instant instant;

        MutableClock(Instant instant) {
            this.instant = instant;
        }

        void advance(Duration by) {
            instant = instant.plus(by);
        }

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
            return instant;
        }
    }

    private static ApiCallCostRow syncCall(long jobRunId, boolean ok, long cost) {
        return new ApiCallCostRow(RunType.AURORA_EVALUATION, LocalDateTime.of(2026, 10, 30, 6, 0), null, false, ok,
                EvaluationModel.SONNET, null, 9_500L, 726L, 0L, 0L, cost, jobRunId, null);
    }

    private static ApiCallCostRow batch(String customId, LocalDateTime jobStarted, LocalDate target,
            EvaluationModel model, Long pipelineRunId, boolean ok, long cost) {
        return new ApiCallCostRow(RunType.SCHEDULED_BATCH, jobStarted, customId, true, ok, model, target,
                1_000L, 200L, 5_000L, 0L, cost, 500L + (pipelineRunId == null ? 0 : pipelineRunId), pipelineRunId);
    }

    private void rows(ApiCallCostRow... rows) {
        when(apiCallLogRepository.findCostRowsSince(WINDOW_START)).thenReturn(List.of(rows));
    }

    @Test
    @DisplayName("the window is the 30 UK days ending today, from the injected clock")
    void windowStartsThirtyUkDaysBack() {
        rows();

        service.costProfiles();

        verify(apiCallLogRepository).findCostRowsSince(WINDOW_START);
    }

    @Test
    @DisplayName("the retired best-bet advisor's old rows belong to no tab, so they never reach a profile")
    void retiredBestBetRowsBelongToNoTab() {
        rows(new ApiCallCostRow(RunType.BRIEFING, LocalDateTime.of(2026, 10, 30, 6, 0), null,
                false, true, EvaluationModel.SONNET, null, 9_500L, 726L, 0L, 0L, 39_000L, 1L, null));

        Map<String, RunCostProfile> profiles = service.costProfiles();

        assertThat(profiles).doesNotContainKey("BRIEFING_BEST_BET");
        profiles.values().forEach(p -> assertThat(p.measured()).isEmpty());
    }

    @Test
    @DisplayName("failed calls are left out of the per-call average and of the per-day basis")
    void failedCallsLeftOut() {
        rows(syncCall(1, true, 40_000),
                syncCall(2, false, 20_000));

        RunCostProfile.ModelCost m = service.costProfiles().get("AURORA_EVALUATION").measured().get("SONNET");

        assertThat(m.calls()).isEqualTo(1);
        assertThat(m.usdPerCall()).isCloseTo(0.040, within(1e-9));
        // 1 successful call over 2 runs in 30 days: 1/30 calls a day
        assertThat(m.usdPerDay()).isCloseTo(0.040 / 30, within(1e-9));
    }

    @Test
    @DisplayName("per-day is per-call times the tab's calls a day, so models each active for half the window "
            + "compare equally")
    void perDayComparableAcrossModels() {
        List<ApiCallCostRow> list = new ArrayList<>();
        for (int i = 0; i < 15; i++) {
            list.add(modelRow(EvaluationModel.SONNET, 100L + i));
            list.add(modelRow(EvaluationModel.OPUS, 200L + i));
        }
        rows(list.toArray(new ApiCallCostRow[0]));

        RunCostProfile p = service.costProfiles().get("AURORA_EVALUATION");

        assertThat(p.measured().get("SONNET").usdPerDay())
                .isCloseTo(p.measured().get("OPUS").usdPerDay(), within(1e-12));
        // 30 runs of 1 call over 30 days = 1 call a day at $0.04
        assertThat(p.measured().get("SONNET").usdPerDay()).isCloseTo(0.040, within(1e-9));
    }

    private static ApiCallCostRow modelRow(EvaluationModel model, long jobRunId) {
        return new ApiCallCostRow(RunType.AURORA_EVALUATION, LocalDateTime.of(2026, 10, 10, 6, 0),
                null, false, true, model, null, 9_500L, 726L, 0L, 0L, 40_000L, jobRunId, null);
    }

    @Test
    @DisplayName("Ask's calls are measured on their own tabs: the day's ASK run and a precompute's ASK_READY run")
    void askTabsMeasureTheirOwnRuns() {
        ApiCallCostRow typed = new ApiCallCostRow(RunType.ASK, LocalDateTime.of(2026, 10, 10, 6, 0),
                null, false, true, EvaluationModel.HAIKU, null, 9_500L, 726L, 0L, 0L, 10_000L, 31L, null);
        ApiCallCostRow ready = new ApiCallCostRow(RunType.ASK_READY, LocalDateTime.of(2026, 10, 10, 7, 0),
                null, false, true, EvaluationModel.HAIKU_55, null, 9_500L, 726L, 0L, 0L, 3_000L,
                32L, null);

        rows(typed, ready);

        Map<String, RunCostProfile> profiles = service.costProfiles();
        assertThat(profiles.get("ASK").measured()).containsOnlyKeys("HAIKU");
        assertThat(profiles.get("ASK").measured().get("HAIKU").usdPerCall()).isCloseTo(0.010, within(1e-9));
        assertThat(profiles.get("ASK_READY").measured()).containsOnlyKeys("HAIKU_55");
        assertThat(profiles.get("ASK_READY").estimates()).containsOnlyKeys("HAIKU", "SONNET");
        assertThat(profiles.get("ASK").estimates()).containsOnlyKeys("HAIKU_55", "SONNET");
        assertThat(profiles.get("AURORA_EVALUATION").measured()).isEmpty();
    }

    @Test
    @DisplayName("aurora sums synchronous AURORA_EVALUATION rows and au- batch rows")
    void auroraSumsSyncAndBatch() {
        ApiCallCostRow sync = new ApiCallCostRow(RunType.AURORA_EVALUATION, LocalDateTime.of(2026, 10, 30, 21, 0),
                null, false, true, EvaluationModel.SONNET, null, 12_000L, 27_000L, 0L, 0L, 440_000L, 7L, null);
        ApiCallCostRow viaBatch = new ApiCallCostRow(RunType.SCHEDULED_BATCH,
                LocalDateTime.of(2026, 10, 31, 21, 0), "au-2026-10-31", true, true,
                EvaluationModel.SONNET, null, 12_000L, 27_000L, 0L, 0L, 220_000L, 8L, 99L);

        rows(sync, viaBatch);

        RunCostProfile p = service.costProfiles().get("AURORA_EVALUATION");

        assertThat(p.measured().get("SONNET").calls()).isEqualTo(2);
        assertThat(p.runsPerDay()).isCloseTo(2 / 30.0, within(1e-9));
    }

    @Test
    @DisplayName("a batch request is NEAR at T+1 and FAR at T+2, bucketed on the UK civil date of the submission")
    void nearFarBoundaryOnUkDate() {
        // 23:30 UTC on 30 Oct is 23:30 GMT? BST ended 25 Oct 2026, so use a summer date instead:
        // the job started 23:30 UTC on 14 Jul = 00:30 BST on 15 Jul, so target 16 Jul is T+1, 17 Jul T+2.
        LocalDateTime started = LocalDateTime.of(2026, 7, 14, 23, 30);
        clock.instant = Instant.parse("2026-07-20T12:00:00Z");
        when(apiCallLogRepository.findCostRowsSince(LocalDateTime.of(2026, 6, 20, 23, 0)))
                .thenReturn(List.of(
                        batch("fc-1-2026-07-16-SUNSET", started, LocalDate.of(2026, 7, 16),
                                EvaluationModel.HAIKU, 10L, true, 2_000),
                        batch("fc-1-2026-07-17-SUNSET", started, LocalDate.of(2026, 7, 17),
                                EvaluationModel.SONNET, 10L, true, 4_000)));

        Map<String, RunCostProfile> profiles = service.costProfiles();

        assertThat(profiles.get("BATCH_NEAR_TERM").measured()).containsOnlyKeys("HAIKU");
        assertThat(profiles.get("BATCH_FAR_TERM").measured()).containsOnlyKeys("SONNET");
    }

    @Test
    @DisplayName("force-submitted batches (no pipeline cycle) are excluded from both batch tabs")
    void forceSubmitExcluded() {
        LocalDateTime started = LocalDateTime.of(2026, 10, 30, 2, 0);
        rows(batch("fc-1-2026-11-02-SUNRISE", started, LocalDate.of(2026, 11, 2), EvaluationModel.HAIKU, null,
                true, 2_000));

        Map<String, RunCostProfile> profiles = service.costProfiles();

        assertThat(profiles.get("BATCH_NEAR_TERM").runsPerDay()).isZero();
        assertThat(profiles.get("BATCH_FAR_TERM").runsPerDay()).isZero();
    }

    @Test
    @DisplayName("batch runs are pipeline cycles: a retry job run inside one cycle does not add a run")
    void retryJobRunsCountInsideOneCycle() {
        LocalDateTime started = LocalDateTime.of(2026, 10, 30, 2, 0);
        LocalDate target = LocalDate.of(2026, 10, 30);
        ApiCallCostRow first = batch("fc-1-2026-10-30-SUNRISE", started, target, EvaluationModel.HAIKU, 10L,
                true, 2_000);
        // same pipeline cycle, but a different (retry) job run
        ApiCallCostRow retry = new ApiCallCostRow(RunType.SCHEDULED_BATCH, started.plusHours(1),
                "fc-2-2026-10-30-SUNRISE", true, true, EvaluationModel.HAIKU, target, 1_000L, 200L, 5_000L, 0L,
                2_000L, 777L, 10L);
        rows(first, retry);

        RunCostProfile p = service.costProfiles().get("BATCH_NEAR_TERM");

        assertThat(p.runsPerDay()).isCloseTo(1 / 30.0, within(1e-9));
        assertThat(p.callsPerRun()).isEqualTo(2.0);
    }

    @Test
    @DisplayName("a batch row with no target date cannot be bucketed and is left out")
    void nullTargetDateSkipped() {
        rows(batch("fc-1-x", LocalDateTime.of(2026, 10, 30, 2, 0), null, EvaluationModel.HAIKU, 10L, false, 0));

        assertThat(service.costProfiles().get("BATCH_NEAR_TERM").measured()).isEmpty();
        assertThat(service.costProfiles().get("BATCH_FAR_TERM").measured()).isEmpty();
    }

    @Test
    @DisplayName("bb- and wd- batch rows are bucketed like fc- rows; other prefixes are ignored")
    void prefixesFilteredOnCustomId() {
        LocalDateTime started = LocalDateTime.of(2026, 10, 30, 2, 0);
        LocalDate target = LocalDate.of(2026, 10, 30);
        rows(batch("bb-1-2026-10-30-SUNRISE", started, target, EvaluationModel.HAIKU, 10L, true, 1_000),
                batch("wd-1-2026-10-30-SUNRISE", started, target, EvaluationModel.HAIKU, 10L, true, 1_000),
                batch("xx-1-2026-10-30-SUNRISE", started, target, EvaluationModel.HAIKU, 10L, true, 1_000));

        assertThat(service.costProfiles().get("BATCH_NEAR_TERM").measured().get("HAIKU").calls()).isEqualTo(2);
    }

    @Test
    @DisplayName("an unrelated synchronous row belongs to no tab")
    void unrelatedSyncRowIgnored() {
        rows(new ApiCallCostRow(RunType.BRIEFING, LocalDateTime.of(2026, 10, 30, 2, 0), null, false, true,
                EvaluationModel.HAIKU, LocalDate.of(2026, 10, 30), 1L, 1L, 0L, 0L, 5L, 3L, null));

        service.costProfiles().values().forEach(p -> assertThat(p.measured()).isEmpty());
    }

    @Test
    @DisplayName("models that did not run get an estimate priced through CostCalculator on the average mix")
    void estimatesPriceTheAverageTokenMix() {
        rows(syncCall(1, true, 39_000));

        RunCostProfile p = service.costProfiles().get("AURORA_EVALUATION");

        assertThat(p.estimates()).doesNotContainKey("SONNET").containsKeys("HAIKU", "OPUS", "SONNET_55");
        long haiku = costCalculator.calculateCostMicroDollars(EvaluationModel.HAIKU,
                new TokenUsage(9_500, 726, 0, 0), false);
        assertThat(p.estimates().get("HAIKU").usdPerCall()).isCloseTo(haiku / (double) MICRO_PER_USD,
                within(1e-12));
        assertThat(p.estimates().get("HAIKU").usdPerDay())
                .isCloseTo(haiku / (double) MICRO_PER_USD * p.runsPerDay() * p.callsPerRun(), within(1e-12));
        assertThat(p.estimates().get("HAIKU").calls()).isZero();
    }

    @Test
    @DisplayName("on a batch tab an estimate for a model lands within 5% of what that model measures on the "
            + "same token mix, because cache writes are priced at the 1-hour rate")
    void batchEstimateMatchesMeasuredWithinFivePercent() {
        TokenUsage mix = new TokenUsage(1_200, 300, 6_000, 0, 6_000);
        // Measured on HAIKU, estimated for SONNET_55 ...
        RunCostProfile ranOnHaiku = batchProfile(EvaluationModel.HAIKU, mix);
        // ... and measured on SONNET_55 itself, from the same tokens.
        RunCostProfile ranOnSonnet = batchProfile(EvaluationModel.SONNET_55, mix);

        double estimated = ranOnHaiku.estimates().get("SONNET_55").usdPerCall();
        double measured = ranOnSonnet.measured().get("SONNET_55").usdPerCall();

        assertThat(measured).isPositive();
        assertThat(estimated).isCloseTo(measured, within(measured * 0.05));
    }

    private RunCostProfile batchProfile(EvaluationModel model, TokenUsage mix) {
        long cost = costCalculator.calculateCostMicroDollars(model, mix, true);
        LocalDateTime started = LocalDateTime.of(2026, 10, 30, 2, 0);
        List<ApiCallCostRow> list = new ArrayList<>();
        for (int i = 0; i < 4; i++) {
            list.add(new ApiCallCostRow(RunType.SCHEDULED_BATCH, started, "fc-" + i + "-x", true, true, model,
                    LocalDate.of(2026, 10, 30), mix.inputTokens(), mix.outputTokens(),
                    mix.cacheCreationInputTokens(), mix.cacheReadInputTokens(), cost, 500L, 10L));
        }
        ApiCallLogRepository repo = org.mockito.Mockito.mock(ApiCallLogRepository.class);
        when(repo.findCostRowsSince(WINDOW_START)).thenReturn(list);
        return new RunCostProfileService(repo, jobRunRepository, costCalculator, costProperties,
                new MutableClock(NOW)).costProfiles().get("BATCH_NEAR_TERM");
    }

    @Test
    @DisplayName("an empty window yields zero runs and no figures on every tab")
    void emptyWindow() {
        rows();

        Map<String, RunCostProfile> profiles = service.costProfiles();

        assertThat(profiles).containsOnlyKeys("AURORA_EVALUATION", "BATCH_NEAR_TERM",
                "BATCH_FAR_TERM", "ASK", "ASK_READY");
        profiles.values().forEach(p -> {
            assertThat(p.runsPerDay()).isZero();
            assertThat(p.measured()).isEmpty();
            assertThat(p.estimates()).isEmpty();
            assertThat(p.windowDays()).isEqualTo(30);
        });
    }

    @Test
    @DisplayName("a tab whose only rows failed has no figures")
    void onlyFailedRowsGiveNoFigures() {
        rows(syncCall(1, false, 0));

        RunCostProfile p = service.costProfiles().get("AURORA_EVALUATION");

        assertThat(p.runsPerDay()).isZero();
        assertThat(p.measured()).isEmpty();
    }

    @Test
    @DisplayName("gbpPerUsd is the newest recorded rate, and absent when no run recorded one")
    void gbpRate() {
        rows();
        when(jobRunRepository.findLatestExchangeRates(LATEST_RATE_PAGE)).thenReturn(List.of(0.75));
        assertThat(service.gbpPerUsd()).contains(0.75);

        clock.advance(Duration.ofHours(1));
        when(jobRunRepository.findLatestExchangeRates(LATEST_RATE_PAGE)).thenReturn(List.of());
        assertThat(service.gbpPerUsd()).isEmpty();
    }

    @Test
    @DisplayName("a null exchange rate row is skipped")
    void nullRateSkipped() {
        rows();
        when(jobRunRepository.findLatestExchangeRates(LATEST_RATE_PAGE))
                .thenReturn(java.util.Collections.singletonList(null));

        assertThat(service.gbpPerUsd()).isEmpty();
    }

    @Test
    @DisplayName("a failing log query yields empty profiles rather than an exception")
    void queryFailureGivesEmptyMap() {
        when(apiCallLogRepository.findCostRowsSince(WINDOW_START)).thenThrow(new IllegalStateException("db down"));
        when(jobRunRepository.findLatestExchangeRates(LATEST_RATE_PAGE)).thenReturn(List.of(0.8));

        assertThat(service.costProfiles()).isEmpty();
        assertThat(service.gbpPerUsd()).contains(0.8);
    }

    @Test
    @DisplayName("a failing rate query yields an absent rate rather than an exception")
    void rateFailureGivesEmptyRate() {
        rows();
        when(jobRunRepository.findLatestExchangeRates(LATEST_RATE_PAGE))
                .thenThrow(new IllegalStateException("db down"));

        assertThat(service.gbpPerUsd()).isEmpty();
        assertThat(service.costProfiles()).isNotEmpty();
    }

    @Test
    @DisplayName("the result is reused within MEMO_TTL and recomputed after it")
    void memoExpiry() {
        rows();

        service.costProfiles();
        clock.advance(RunCostProfileService.MEMO_TTL.minusSeconds(1));
        service.costProfiles();
        verify(apiCallLogRepository, times(1)).findCostRowsSince(WINDOW_START);

        clock.advance(Duration.ofSeconds(2));
        service.costProfiles();
        verify(apiCallLogRepository, times(2)).findCostRowsSince(WINDOW_START);
    }

    @Test
    @DisplayName("under an admin rewind the memo is neither read nor written")
    void memoBypassedUnderRewind() {
        rows();
        service.costProfiles();

        Rewind.set(Instant.parse("2026-10-31T12:00:00Z"));
        service.costProfiles();
        service.costProfiles();
        Rewind.clear();

        // one real build, plus two uncached builds under the rewind
        verify(apiCallLogRepository, times(3)).findCostRowsSince(WINDOW_START);
        // and the real memo is still intact for the next real reader
        service.costProfiles();
        verify(apiCallLogRepository, times(3)).findCostRowsSince(WINDOW_START);
    }

    @Test
    @DisplayName("a rewind does not write into the memo for real readers")
    void rewindDoesNotPoisonMemo() {
        rows();
        Rewind.set(Instant.parse("2026-10-31T12:00:00Z"));
        service.costProfiles();
        Rewind.clear();

        service.costProfiles();

        verify(apiCallLogRepository, times(2)).findCostRowsSince(WINDOW_START);
    }

    @Test
    @DisplayName("a failed cost-row read is served empty but not remembered; the next request retries")
    void failedReadIsNotMemoised() {
        when(apiCallLogRepository.findCostRowsSince(WINDOW_START))
                .thenThrow(new IllegalStateException("db down"))
                .thenReturn(List.of(syncCall(1, true, 40_000)));

        assertThat(service.costProfiles()).isEmpty();
        assertThat(service.costProfiles().get("AURORA_EVALUATION").measured()).containsKey("SONNET");
        verify(apiCallLogRepository, times(2)).findCostRowsSince(WINDOW_START);
    }

    @Test
    @DisplayName("a failed exchange-rate read is not remembered; the next request retries")
    void failedRateReadIsNotMemoised() {
        rows();
        when(jobRunRepository.findLatestExchangeRates(LATEST_RATE_PAGE))
                .thenThrow(new IllegalStateException("db down"))
                .thenReturn(List.of(0.77));

        assertThat(service.gbpPerUsd()).isEmpty();
        assertThat(service.gbpPerUsd()).contains(0.77);
    }

    @Test
    @DisplayName("a retry job run that starts after UK midnight does not move a T+2 request into NEAR: "
            + "the cycle's trigger time is the reference")
    void retryAfterMidnightKeepsCycleDate() {
        clock.instant = Instant.parse("2026-07-20T12:00:00Z");
        // cycle triggered 22:00 BST on 14 Jul; its retry job run started 00:30 BST on 15 Jul
        LocalDateTime retryStarted = LocalDateTime.of(2026, 7, 14, 23, 30);
        Instant cycleTrigger = Instant.parse("2026-07-14T21:00:00Z");
        ApiCallCostRow row = new ApiCallCostRow(RunType.SCHEDULED_BATCH, retryStarted,
                "fc-1-2026-07-16-SUNSET", true, true, EvaluationModel.SONNET, LocalDate.of(2026, 7, 16), 1_000L,
                200L, 5_000L, 0L, 2_000L, 777L, 10L, cycleTrigger);
        when(apiCallLogRepository.findCostRowsSince(LocalDateTime.of(2026, 6, 20, 23, 0)))
                .thenReturn(List.of(row));

        Map<String, RunCostProfile> profiles = service.costProfiles();

        assertThat(profiles.get("BATCH_FAR_TERM").measured()).containsOnlyKeys("SONNET");
        assertThat(profiles.get("BATCH_NEAR_TERM").measured()).isEmpty();
    }

    @Test
    @DisplayName("token rates come from CostProperties for every selectable model")
    void tokenRatesFromConfiguration() {
        Map<String, RunCostProfile.TokenRates> rates = service.tokenRates();

        assertThat(rates.keySet()).containsExactlyElementsOf(
                EvaluationModel.selectable().stream().map(Enum::name).toList());
        assertThat(rates.get("SONNET_55").inputUsdPerMtok()).isEqualTo(costProperties.getSonnet55InputUsdPerMtok());
        assertThat(rates.get("SONNET_55").outputUsdPerMtok())
                .isEqualTo(costProperties.getSonnet55OutputUsdPerMtok());
        assertThat(rates.get("HAIKU").inputUsdPerMtok()).isEqualTo(costProperties.getHaikuInputUsdPerMtok());
        assertThat(rates.get("HAIKU_55").outputUsdPerMtok()).isEqualTo(costProperties.getHaiku55OutputUsdPerMtok());
        assertThat(rates.get("OPUS").inputUsdPerMtok()).isEqualTo(costProperties.getOpusInputUsdPerMtok());
        assertThat(rates.get("OPUS").outputUsdPerMtok()).isEqualTo(costProperties.getOpusOutputUsdPerMtok());
    }

    @Test
    @DisplayName("one row by each route lands on its own tab and nowhere else")
    void oneRowPerTab() {
        LocalDateTime started = LocalDateTime.of(2026, 10, 30, 2, 0);
        LocalDate near = LocalDate.of(2026, 10, 30);
        LocalDate far = LocalDate.of(2026, 11, 1);
        rows(syncCall(1, true, 1_000),
                new ApiCallCostRow(RunType.ASK, started, null, false, true, EvaluationModel.HAIKU, null, 1L, 1L,
                        0L, 0L, 1_000L, 2L, null),
                new ApiCallCostRow(RunType.ASK_READY, started, null, false, true, EvaluationModel.HAIKU_55, null,
                        1L, 1L, 0L, 0L, 1_000L, 3L, null),
                batch("fc-1-x", started, near, EvaluationModel.OPUS, 10L, true, 1_000),
                batch("fc-2-x", started, far, EvaluationModel.SONNET_55, 10L, true, 1_000));

        Map<String, RunCostProfile> profiles = service.costProfiles();

        assertThat(profiles.get("AURORA_EVALUATION").measured()).containsOnlyKeys("SONNET");
        assertThat(profiles.get("ASK").measured()).containsOnlyKeys("HAIKU");
        assertThat(profiles.get("ASK_READY").measured()).containsOnlyKeys("HAIKU_55");
        assertThat(profiles.get("BATCH_NEAR_TERM").measured()).containsOnlyKeys("OPUS");
        assertThat(profiles.get("BATCH_FAR_TERM").measured()).containsOnlyKeys("SONNET_55");
    }

    @Test
    @DisplayName("batch rows that lack a custom id, a cycle, a date or a start belong to no tab, without error")
    void rowsThatBelongNowhere() {
        LocalDateTime started = LocalDateTime.of(2026, 10, 30, 2, 0);
        LocalDate target = LocalDate.of(2026, 10, 30);
        rows(
                new ApiCallCostRow(RunType.SCHEDULED_BATCH, started, null, true, true, EvaluationModel.SONNET,
                        target, 1L, 1L, 0L, 0L, 1_000L, 3L, 10L),
                // neither a cycle trigger time nor a job start to date it from
                new ApiCallCostRow(RunType.SCHEDULED_BATCH, null, "fc-2-x", true, true, EvaluationModel.SONNET,
                        target, 1L, 1L, 0L, 0L, 1_000L, 4L, 10L),
                batch("fc-3-x", started, null, EvaluationModel.SONNET, 10L, true, 1_000),
                batch("fc-4-x", started, target, EvaluationModel.SONNET, null, true, 1_000));

        assertNoTabMeasuredAnything();
    }

    @Test
    @DisplayName("odd guard row: an au- id that did not go through the Batch API belongs to no tab")
    void oddRowAuroraIdOutsideTheBatchApiBelongsToNoTab() {
        rows(new ApiCallCostRow(RunType.SCHEDULED_BATCH, LocalDateTime.of(2026, 10, 30, 2, 0), "au-1", false, true,
                EvaluationModel.SONNET, LocalDate.of(2026, 10, 30), 1L, 1L, 0L, 0L, 1_000L, 1L, 10L));

        assertNoTabMeasuredAnything();
    }

    /** All five tabs are served from a successful read, each with nothing measured. */
    private void assertNoTabMeasuredAnything() {
        Map<String, RunCostProfile> profiles = service.costProfiles();

        assertThat(service.readFailed()).isFalse();
        assertThat(profiles).containsOnlyKeys("AURORA_EVALUATION", "BATCH_NEAR_TERM", "BATCH_FAR_TERM", "ASK",
                "ASK_READY");
        profiles.values().forEach(p -> assertThat(p.measured()).isEmpty());
    }

    @Test
    @DisplayName("an au- batch row is aurora whatever its cycle, date and start; only SCHEDULED_BATCH rows are")
    void auroraPrefixComesBeforeTheForecastTests() {
        LocalDate target = LocalDate.of(2026, 10, 30);
        rows(new ApiCallCostRow(RunType.SCHEDULED_BATCH, null, "au-1", true, true, EvaluationModel.SONNET, null,
                        1L, 1L, 0L, 0L, 1_000L, 1L, null),
                new ApiCallCostRow(RunType.WEATHER, LocalDateTime.of(2026, 10, 30, 2, 0), "au-2", true, true,
                        EvaluationModel.OPUS, target, 1L, 1L, 0L, 0L, 1_000L, 2L, 10L));

        Map<String, RunCostProfile> profiles = service.costProfiles();

        assertThat(profiles.get("AURORA_EVALUATION").measured()).containsOnlyKeys("SONNET");
        assertThat(profiles.get("BATCH_NEAR_TERM").measured()).isEmpty();
    }

    // ---- the lane basis and the monthly projection -------------------------------------------------------

    private static ApiCallCostRow skyCall(String customId, EvaluationModel model, boolean ok, long input,
            long output, long write, long read) {
        return new ApiCallCostRow(RunType.SCHEDULED_BATCH, LocalDateTime.of(2026, 10, 30, 2, 0), customId, true,
                ok, model, LocalDate.of(2026, 10, 30), input, output, write, read, 1_000L, 510L, 10L);
    }

    @Test
    @DisplayName("the basis averages the model's own successful fc- calls, with calls a day from the whole tab")
    void laneBasisAveragesTheModelsSkyCalls() {
        rows(skyCall("fc-1-2026-10-30-SUNRISE", EvaluationModel.SONNET_55, true, 1_000, 200, 4_000, 0),
                skyCall("fc-2-2026-10-30-SUNRISE", EvaluationModel.SONNET_55, true, 2_000, 301, 0, 4_000),
                // another model's sky call counts towards calls a day, not towards these averages
                skyCall("fc-6-2026-10-30-SUNRISE", EvaluationModel.HAIKU, true, 9_000, 900, 0, 0),
                // bluebell and woodland calls are not sky ratings: they count for neither
                skyCall("bb-3-2026-10-30-SUNRISE", EvaluationModel.SONNET_55, true, 9_000, 900, 0, 0),
                skyCall("wd-4-2026-10-30-SUNRISE", EvaluationModel.HAIKU, true, 9_000, 900, 0, 0),
                // a failed call counts for neither
                skyCall("fc-5-2026-10-30-SUNRISE", EvaluationModel.SONNET_55, false, 9_000, 900, 0, 0));

        RunCostProfileService.LaneBasis basis =
                service.laneBasis(RunType.BATCH_NEAR_TERM, EvaluationModel.SONNET_55).orElseThrow();

        assertThat(basis.inputTokens()).isEqualTo(1_500.0);
        assertThat(basis.outputTokens()).isEqualTo(250.5);
        assertThat(basis.cacheWriteTokens()).isEqualTo(2_000.0);
        assertThat(basis.cacheReadTokens()).isEqualTo(2_000.0);
        assertThat(basis.callsPerDay()).isEqualTo(3 / 30.0);
        assertThat(service.laneBasis(RunType.BATCH_FAR_TERM, EvaluationModel.SONNET_55)).isEmpty();
    }

    @Test
    @DisplayName("a model with no sky calls on the lane has no basis, though the lane ran")
    void laneBasisAbsentForAModelThatHasNotRun() {
        rows(skyCall("fc-1-2026-10-30-SUNRISE", EvaluationModel.HAIKU, true, 1_000, 200, 0, 0),
                skyCall("bb-2-2026-10-30-SUNRISE", EvaluationModel.SONNET_55, true, 1_000, 200, 0, 0));

        assertThat(service.laneBasis(RunType.BATCH_NEAR_TERM, EvaluationModel.SONNET_55)).isEmpty();
        assertThat(service.laneBasis(RunType.BATCH_NEAR_TERM, EvaluationModel.HAIKU)).isPresent();
        assertThat(service.readFailed()).isFalse();
    }

    @Test
    @DisplayName("a month is the scaled tokens at batch rates, writes at the 1-hour rate, x calls x 30 x GBP")
    void monthlyProjectionScalesTokensAndPrices() {
        rows();
        when(jobRunRepository.findLatestExchangeRates(LATEST_RATE_PAGE)).thenReturn(List.of(0.8));
        RunCostProfileService.LaneBasis basis = new RunCostProfileService.LaneBasis(1_000, 200, 400, 4_000, 100);

        Double gbp = service.monthlyGbp(basis, EvaluationModel.OPUS, 1.5, 2.0);

        TokenUsage scaled = new TokenUsage(1_500, 400, 600, 6_000, 600);
        double perCall = costCalculator.calculateCostMicroDollars(EvaluationModel.OPUS, scaled, true) / 1_000_000.0;
        assertThat(gbp).isCloseTo(perCall * 100 * 30 * 0.8, within(1e-9));
        assertThat(gbp).isGreaterThan(service.monthlyGbp(basis, EvaluationModel.OPUS, 1.0, 1.0));
    }

    @Test
    @DisplayName("with no exchange rate there is no monthly figure")
    void monthlyProjectionNeedsARate() {
        rows();

        assertThat(service.monthlyGbp(new RunCostProfileService.LaneBasis(1_000, 200, 0, 0, 10),
                EvaluationModel.OPUS, 1.0, 1.0)).isNull();
    }

    @Test
    @DisplayName("a failed read leaves no basis")
    void laneBasisEmptyWhenTheReadFails() {
        when(apiCallLogRepository.findCostRowsSince(WINDOW_START)).thenThrow(new IllegalStateException("db down"));

        assertThat(service.laneBasis(RunType.BATCH_NEAR_TERM, EvaluationModel.HAIKU)).isEmpty();
        assertThat(service.readFailed()).isTrue();
    }

    @Test
    @DisplayName("rows missing a model, an outcome, an id or a token count are left out of the averages")
    void laneBasisSkipsIncompleteRows() {
        LocalDateTime started = LocalDateTime.of(2026, 10, 30, 2, 0);
        LocalDate target = LocalDate.of(2026, 10, 30);
        rows(skyCall("fc-1-x", EvaluationModel.HAIKU, true, 1_000, 200, 0, 0),
                new ApiCallCostRow(RunType.SCHEDULED_BATCH, started, "fc-2-x", true, true, null, target,
                        9_000L, 900L, 0L, 0L, 1_000L, 510L, 10L),
                new ApiCallCostRow(RunType.SCHEDULED_BATCH, started, "fc-3-x", true, null, EvaluationModel.HAIKU,
                        target, 9_000L, 900L, 0L, 0L, 1_000L, 510L, 10L),
                new ApiCallCostRow(RunType.SCHEDULED_BATCH, started, null, true, true, EvaluationModel.HAIKU,
                        target, 9_000L, 900L, 0L, 0L, 1_000L, 510L, 10L),
                new ApiCallCostRow(RunType.SCHEDULED_BATCH, started, "fc-4-x", true, true, EvaluationModel.HAIKU,
                        target, null, 900L, 0L, 0L, 1_000L, 510L, 10L),
                new ApiCallCostRow(RunType.SCHEDULED_BATCH, started, "fc-5-x", true, true, EvaluationModel.HAIKU,
                        target, 9_000L, null, 0L, 0L, 1_000L, 510L, 10L),
                // a missing cache count is no cached tokens
                new ApiCallCostRow(RunType.SCHEDULED_BATCH, started, "fc-6-x", true, true, EvaluationModel.HAIKU,
                        target, 3_000L, 400L, null, null, 1_000L, 510L, 10L));

        RunCostProfileService.LaneBasis basis =
                service.laneBasis(RunType.BATCH_NEAR_TERM, EvaluationModel.HAIKU).orElseThrow();

        assertThat(basis.inputTokens()).isEqualTo(2_000.0);
        assertThat(basis.outputTokens()).isEqualTo(300.0);
        assertThat(basis.cacheWriteTokens()).isZero();
        assertThat(basis.cacheReadTokens()).isZero();
        // every successful fc- call with a model counts a day's calls, whether or not it logged tokens
        assertThat(basis.callsPerDay()).isEqualTo(4 / 30.0);
    }

    @Test
    @DisplayName("a missing or zero exchange rate is passed over for the next one")
    void monthlyProjectionSkipsAnUnusableRate() {
        rows();
        when(jobRunRepository.findLatestExchangeRates(LATEST_RATE_PAGE)).thenReturn(Arrays.asList(null, 0.0, 0.8));
        RunCostProfileService.LaneBasis basis = new RunCostProfileService.LaneBasis(1_000, 200, 0, 0, 10);

        Double gbp = service.monthlyGbp(basis, EvaluationModel.OPUS, 1.0, 1.0);

        TokenUsage usage = new TokenUsage(1_000, 200, 0, 0, 0);
        double perCall = costCalculator.calculateCostMicroDollars(EvaluationModel.OPUS, usage, true) / 1_000_000.0;
        assertThat(gbp).isCloseTo(perCall * 10 * 30 * 0.8, within(1e-9));
    }
}
