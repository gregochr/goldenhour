package com.gregochr.goldenhour.service.ci;

import com.fasterxml.jackson.databind.JsonNode;
import com.gregochr.goldenhour.entity.CiSpendAttemptEntity;
import com.gregochr.goldenhour.entity.CiSpendModelUsageEntity;
import com.gregochr.goldenhour.entity.CiSpendRunEntity;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.repository.CiSpendAttemptRepository;
import com.gregochr.goldenhour.repository.CiSpendRunRepository;
import com.gregochr.goldenhour.service.CostCalculator;
import com.gregochr.goldenhour.service.ExchangeRateService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/**
 * Everything {@link CiSpendPollService} reads and writes in the spend tables, and the pricing of what it writes. Each
 * write runs in its own {@code REQUIRES_NEW} transaction, so what one has committed stays when a later one fails. It
 * logs under the service's name.
 */
final class CiSpendStore {

    private static final Logger LOG = LoggerFactory.getLogger(CiSpendPollService.class);

    private final CiSpendRunRepository runRepository;
    private final CiSpendAttemptRepository attemptRepository;
    private final CostCalculator costCalculator;
    private final ExchangeRateService exchangeRateService;
    private final Clock clock;
    private final TransactionTemplate transactions;

    CiSpendStore(CiSpendRunRepository runRepository, CiSpendAttemptRepository attemptRepository,
            CostCalculator costCalculator, ExchangeRateService exchangeRateService, Clock clock,
            PlatformTransactionManager transactionManager) {
        this.runRepository = runRepository;
        this.attemptRepository = attemptRepository;
        this.costCalculator = costCalculator;
        this.exchangeRateService = exchangeRateService;
        this.clock = clock;
        this.transactions = new TransactionTemplate(transactionManager);
        this.transactions.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    /** Whether the attempt has been settled, and so is never read again. */
    boolean isSettled(long runId, int attempt) {
        return attemptRepository.existsById(new CiSpendAttemptEntity.Key(runId, attempt));
    }

    /** The suite's stored row, if any. */
    Optional<CiSpendRunEntity> find(long runId, int attempt, String suite) {
        return runRepository.findByGithubRunIdAndRunAttemptAndSuite(runId, attempt, suite);
    }

    /**
     * Stores one suite in its own {@code REQUIRES_NEW} transaction: insert when absent, replace when the stored row
     * is {@code UNKNOWN}, never rewrite {@code KNOWN} or {@code UNPRICED}. A null {@code usage} stores an
     * {@code UNKNOWN} row. A unique-key violation is caught here, outside the transaction, and read as already stored.
     */
    WriteResult store(long runId, int attempt, String suite, CiRunReader.RanJob job, CiRunReader.Identity identity,
            CiUsageArtifactReader.Usage usage) {
        // The exchange rate may hit the network, so it is looked up before the transaction (and its row lock) opens.
        Double rate = usage == null ? null
                : rateIfPriceable(usage.models().stream().map(CiSpendStore::tokensOf).toList(), job.startedAt());
        try {
            return transactions.execute(status -> write(runId, attempt, suite, job, identity, usage, rate));
        } catch (DataIntegrityViolationException e) {
            LOG.info("CI spend run {} attempt {} suite {} was stored concurrently; treating it as stored", runId,
                    attempt, suite);
            return new WriteResult(storedOutcome(runId, attempt, suite), Wrote.NONE);
        }
    }

    private Outcome storedOutcome(long runId, int attempt, String suite) {
        return find(runId, attempt, suite)
                .filter(r -> !CiSpendRunEntity.STATE_UNKNOWN.equals(r.getUsageState()))
                .map(r -> Outcome.SETTLED)
                .orElse(Outcome.UNKNOWN);
    }

    private WriteResult write(long runId, int attempt, String suite, CiRunReader.RanJob ran,
            CiRunReader.Identity identity, CiUsageArtifactReader.Usage usage, Double rate) {
        JsonNode job = ran.job();
        Optional<CiSpendRunEntity> locked = runRepository.lockByKey(runId, attempt, suite);
        if (locked.isPresent() && !CiSpendRunEntity.STATE_UNKNOWN.equals(locked.get().getUsageState())) {
            return new WriteResult(Outcome.SETTLED, Wrote.NONE);
        }
        Wrote wrote = locked.isPresent() ? Wrote.UPGRADE : Wrote.INSERT;
        CiSpendRunEntity row = locked.orElseGet(CiSpendRunEntity::new);
        row.setGithubRunId(runId);
        row.setRunAttempt(attempt);
        row.setSuite(suite);
        row.setEvent(identity.event());
        row.setHeadSha(CiRunReader.truncate(identity.headSha(), 40));
        row.setPrNumber(identity.prNumber());
        row.setPrTitle(identity.prTitle());
        row.setHtmlUrl(identity.htmlUrl());
        row.setStartedAt(ran.startedAt());
        row.setFinishedAt(CiRunReader.instant(job, "completed_at"));
        row.setConclusion(CiRunReader.truncate(CiRunReader.text(job, "conclusion"), 32));
        row.setFetchedAt(clock.instant());
        if (usage == null) {
            row.setUsageState(CiSpendRunEntity.STATE_UNKNOWN);
            row.setCases(null);
            row.setFailed(null);
            row.setErroredCalls(0);
            row.setCostMicroDollars(null);
            row.setExchangeRateGbpPerUsd(null);
            row.clearModels();
            runRepository.save(row);
            return new WriteResult(Outcome.UNKNOWN, wrote);
        }
        row.setCases(usage.cases());
        row.setFailed(usage.failed());
        applyPricing(row, usage.models().stream().map(CiSpendStore::tokensOf).toList(), rate);
        runRepository.save(row);
        return new WriteResult(Outcome.SETTLED, wrote);
    }

    /** The exchange rate for the job's UTC start date when every model prices, else null (nothing is looked up). */
    private Double rateIfPriceable(List<ModelTokens> tokens, Instant startedAt) {
        if (!tokens.stream().allMatch(t -> EvaluationModel.fromModelId(t.model()).isPresent())) {
            return null;
        }
        return exchangeRateService.getRate(startedAt.atZone(ZoneOffset.UTC).toLocalDate());
    }

    /** Marks the attempt settled, naming the suites that ran; a lost race is left as it is. */
    void settle(long runId, int attempt, String suitesRan) {
        try {
            transactions.executeWithoutResult(status -> attemptRepository.save(
                    new CiSpendAttemptEntity(runId, attempt, clock.instant(), suitesRan)));
        } catch (DataIntegrityViolationException e) {
            LOG.info("CI spend attempt {}/{} was settled concurrently", runId, attempt);
        }
    }

    // ---- pricing ----------------------------------------------------------------------------------------------

    /**
     * Prices the row from its model tokens and replaces its model rows: {@code KNOWN} with a cost, the rate snapshot
     * and the exchange rate when every model resolves with {@link EvaluationModel#fromModelId}; otherwise
     * {@code UNPRICED} with the tokens only and a null cost.
     */
    private void applyPricing(CiSpendRunEntity row, List<ModelTokens> tokens, Double rate) {
        List<Optional<EvaluationModel>> resolved = tokens.stream()
                .map(t -> EvaluationModel.fromModelId(t.model())).toList();
        boolean priceable = resolved.stream().allMatch(Optional::isPresent);
        // Batch comes from the row's suite, never the artifact. The stored per-Mtok rates stay the standard ones
        // beside a halved cost; nothing in src/main reads that snapshot.
        CiSpendPollService.SuiteSpec spec = CiSpendPollService.SUITES.get(row.getSuite());
        boolean batch = spec != null && spec.batch();
        List<CiSpendModelUsageEntity> rows = new ArrayList<>();
        long total = 0;
        for (int i = 0; i < tokens.size(); i++) {
            ModelTokens t = tokens.get(i);
            CiSpendModelUsageEntity usageRow = usageRow(t);
            if (priceable) {
                EvaluationModel model = resolved.get(i).get();
                CostCalculator.ModelRates rates = costCalculator.ratesFor(model);
                usageRow.setInputUsdPerMtok(rates.inputUsdPerMtok());
                usageRow.setOutputUsdPerMtok(rates.outputUsdPerMtok());
                usageRow.setCacheWriteUsdPerMtok(rates.cacheWriteUsdPerMtok());
                usageRow.setCacheWrite1hUsdPerMtok(rates.cacheWrite1hUsdPerMtok());
                usageRow.setCacheReadUsdPerMtok(rates.cacheReadUsdPerMtok());
                long cost = costCalculator.calculateCostMicroDollars(model, new TokenUsage(t.input(), t.output(),
                        t.cacheWrite(), t.cacheRead(), t.cacheWrite1h()), batch);
                usageRow.setCostMicroDollars(cost);
                total += cost;
            }
            rows.add(usageRow);
        }
        row.setErroredCalls(tokens.stream().mapToInt(ModelTokens::erroredCalls).sum());
        row.replaceModels(rows);
        if (priceable) {
            row.setUsageState(CiSpendRunEntity.STATE_KNOWN);
            row.setCostMicroDollars(total);
            row.setExchangeRateGbpPerUsd(rate);
        } else {
            row.setUsageState(CiSpendRunEntity.STATE_UNPRICED);
            row.setCostMicroDollars(null);
            row.setExchangeRateGbpPerUsd(null);
        }
    }

    private static CiSpendModelUsageEntity usageRow(ModelTokens t) {
        CiSpendModelUsageEntity row = new CiSpendModelUsageEntity();
        row.setModel(t.model());
        row.setCalls(t.calls());
        row.setErroredCalls(t.erroredCalls());
        row.setInputTokens(t.input());
        row.setOutputTokens(t.output());
        row.setCacheReadTokens(t.cacheRead());
        row.setCacheWriteTokens(t.cacheWrite());
        row.setCacheWrite1hTokens(t.cacheWrite1h());
        return row;
    }

    private static ModelTokens tokensOf(CiUsageArtifactReader.ModelUsage m) {
        return new ModelTokens(m.model(), m.calls(), m.erroredCalls(), m.input(), m.output(), m.cacheRead(),
                m.cacheWrite(), m.cacheWrite1h());
    }

    private static ModelTokens tokensOf(CiSpendModelUsageEntity m) {
        return new ModelTokens(m.getModel(), m.getCalls(), m.getErroredCalls(), m.getInputTokens(),
                m.getOutputTokens(), m.getCacheReadTokens(), m.getCacheWriteTokens(), m.getCacheWrite1hTokens());
    }

    /**
     * Step 8: reprices every {@code UNPRICED} row whose models now all resolve, from its stored tokens, with no
     * GitHub call. A row that still has an unknown model is left as it is. {@code onRepriced} runs after each row
     * written, so a later failure leaves the count of those already done.
     */
    void repriceUnpriced(Runnable onRepriced) {
        List<Long> ids = runRepository.findByUsageStateOrderByStartedAtAsc(CiSpendRunEntity.STATE_UNPRICED).stream()
                .map(CiSpendRunEntity::getId).toList();
        for (Long id : ids) {
            // Phase 1 (own transaction): is the row still UNPRICED with every model now known, and from when?
            Instant startedAt = transactions.execute(status -> repriceableStart(id));
            if (startedAt == null) {
                continue;
            }
            // Phase 2 (no transaction): the exchange rate, which may use the network.
            double rate = exchangeRateService.getRate(startedAt.atZone(ZoneOffset.UTC).toLocalDate());
            // Phase 3 (own transaction): re-check and write.
            if (Boolean.TRUE.equals(transactions.execute(status -> repriceOne(id, rate)))) {
                onRepriced.run();
            }
        }
    }

    private Instant repriceableStart(Long id) {
        Optional<CiSpendRunEntity> found = runRepository.findById(id);
        if (found.isEmpty() || !CiSpendRunEntity.STATE_UNPRICED.equals(found.get().getUsageState())) {
            return null;
        }
        CiSpendRunEntity row = found.get();
        boolean allKnown = row.getModels().stream().map(CiSpendStore::tokensOf)
                .allMatch(t -> EvaluationModel.fromModelId(t.model()).isPresent());
        return allKnown ? row.getStartedAt() : null;
    }

    private Boolean repriceOne(Long id, double rate) {
        Optional<CiSpendRunEntity> found = runRepository.findById(id);
        if (found.isEmpty() || !CiSpendRunEntity.STATE_UNPRICED.equals(found.get().getUsageState())) {
            return false;
        }
        CiSpendRunEntity row = found.get();
        List<ModelTokens> tokens = row.getModels().stream().map(CiSpendStore::tokensOf).toList();
        applyPricing(row, tokens, rate);
        row.setFetchedAt(clock.instant());
        runRepository.save(row);
        return true;
    }

    /** Where one suite of one attempt stands. */
    enum Outcome { SETTLED, UNKNOWN, INVALID }

    /** What a store call wrote. */
    enum Wrote { NONE, INSERT, UPGRADE }

    /** The suite's standing after a store call, and what the call wrote. */
    record WriteResult(Outcome outcome, Wrote wrote) {
    }

    private record ModelTokens(String model, int calls, int erroredCalls, long input, long output, long cacheRead,
            long cacheWrite, long cacheWrite1h) {
    }
}
