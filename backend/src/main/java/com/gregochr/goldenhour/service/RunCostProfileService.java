package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.CostProperties;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.model.ApiCallCostRow;
import com.gregochr.goldenhour.model.RunCostProfile;
import com.gregochr.goldenhour.model.RunCostProfile.ModelCost;
import com.gregochr.goldenhour.model.RunCostProfile.TokenRates;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.repository.ApiCallLogRepository;
import com.gregochr.goldenhour.repository.JobRunRepository;
import com.gregochr.goldenhour.util.ForecastHorizon;
import com.gregochr.goldenhour.util.Rewind;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Function;

/**
 * Measures what each Run Config tab costs from the logged Anthropic calls of the last
 * {@value #WINDOW_DAYS} UK days, so the admin screen renders served figures instead of constants.
 *
 * <p>Rows are classified into tabs, bucketed by {@code days_ahead} and aggregated in Java (no date
 * arithmetic in SQL: H2 and Postgres disagree). Models that did not run on a tab are estimated by
 * pricing the tab's average token mix through {@link CostCalculator}. Costs are calculated from
 * logged token counts, not read from an Anthropic bill; the cache-priming call and admin aurora
 * runs log nothing and are not included.
 *
 * <p>The result is memoised for {@link #MEMO_TTL} against the injected clock, and not memoised at
 * all while an admin rewind is set. The service never throws to its caller: a failure is logged at
 * WARN and yields empty figures.
 */
@Service
public class RunCostProfileService {

    private static final Logger LOG = LoggerFactory.getLogger(RunCostProfileService.class);

    /** The number of UK civil days (ending today) the figures are measured over. */
    public static final int WINDOW_DAYS = 30;

    /** How long a computed profile is reused. */
    public static final Duration MEMO_TTL = Duration.ofMinutes(10);

    private static final String AURORA_BATCH_PREFIX = "au-";
    private static final List<String> FORECAST_BATCH_PREFIXES = List.of("fc-", "bb-", "wd-");

    /** A request this many days ahead or further belongs to the far-term model. */
    private static final int FAR_TERM_FROM_DAYS_AHEAD = 2;

    private static final double MICRO = 1_000_000.0;

    /** Days in the month a projection covers, the same length as the window it is measured over. */
    private static final int DAYS_PER_MONTH = WINDOW_DAYS;

    /** The custom id prefix of a sky (colour) rating request; bluebell and woodland ones differ. */
    private static final String SKY_BATCH_PREFIX = "fc-";

    /**
     * What one sky rating on a batch lane looks like on the lane's model, and how many calls a day the
     * lane makes.
     *
     * @param inputTokens      average uncached input tokens of the model's own sky calls
     * @param outputTokens     average output tokens
     * @param cacheWriteTokens average cache-write tokens
     * @param cacheReadTokens  average cache-read tokens
     * @param callsPerDay      successful sky ({@code fc-}) calls a day on the tab, on every model
     */
    public record LaneBasis(double inputTokens, double outputTokens, double cacheWriteTokens,
            double cacheReadTokens, double callsPerDay) {
    }

    private record Snapshot(Map<String, RunCostProfile> profiles,
            Map<RunType, Map<EvaluationModel, LaneBasis>> laneBases, Double gbpPerUsd, boolean ok) {
    }

    private record Memo(Instant computedAt, Snapshot snapshot) {
    }

    private final ApiCallLogRepository apiCallLogRepository;
    private final JobRunRepository jobRunRepository;
    private final CostCalculator costCalculator;
    private final CostProperties costProperties;
    private final Clock clock;
    private final AtomicReference<Memo> memo = new AtomicReference<>();

    /**
     * Constructs the service.
     *
     * @param apiCallLogRepository source of the logged calls
     * @param jobRunRepository     source of the latest exchange rate
     * @param costCalculator       prices the estimates
     * @param costProperties       the configured token prices
     * @param clock                the application clock
     */
    public RunCostProfileService(ApiCallLogRepository apiCallLogRepository, JobRunRepository jobRunRepository,
            CostCalculator costCalculator, CostProperties costProperties, Clock clock) {
        this.apiCallLogRepository = apiCallLogRepository;
        this.jobRunRepository = jobRunRepository;
        this.costCalculator = costCalculator;
        this.costProperties = costProperties;
        this.clock = clock;
    }

    /**
     * The cost profile of each Run Config tab, keyed by run type name.
     *
     * @return the profiles; empty when the figures could not be computed; never null
     */
    public Map<String, RunCostProfile> costProfiles() {
        return snapshot().profiles();
    }

    /**
     * The newest exchange rate recorded on a job run.
     *
     * @return GBP per USD, or empty when no run has recorded one or the lookup failed
     */
    public Optional<Double> gbpPerUsd() {
        return Optional.ofNullable(snapshot().gbpPerUsd());
    }

    /**
     * Whether the logged calls or the exchange rate could not be read, so an absent figure says nothing about
     * whether the calls or a rate exist.
     *
     * @return true when the last read failed
     */
    public boolean readFailed() {
        return !snapshot().ok();
    }

    /**
     * What a batch lane's sky ratings look like on a model, from that model's own successful sky calls
     * on the lane in the window. Not part of {@code /api/models}.
     *
     * @param tab   {@code BATCH_NEAR_TERM} or {@code BATCH_FAR_TERM}
     * @param model the model the lane runs on
     * @return the basis, or empty when the model has no such calls (it was just switched, say) or the
     *         figures could not be computed
     */
    public Optional<LaneBasis> laneBasis(RunType tab, EvaluationModel model) {
        return Optional.ofNullable(snapshot().laneBases().getOrDefault(tab, Map.of()).get(model));
    }

    /**
     * Prices a month of a lane on a model: the basis' tokens scaled by the model's own prompt and output
     * ratios, at today's batch rates (every cache write at the 1-hour rate), times calls a day, times 30.
     *
     * @param basis       the lane's measured basis
     * @param model       the model to price
     * @param promptRatio the model's prompt tokens per rating over the lane model's
     * @param outputRatio the same for output tokens
     * @return pounds a month, or null when no exchange rate is known
     */
    public Double monthlyGbp(LaneBasis basis, EvaluationModel model, double promptRatio, double outputRatio) {
        Double rate = snapshot().gbpPerUsd();
        if (rate == null) {
            return null;
        }
        long write = Math.round(basis.cacheWriteTokens() * promptRatio);
        TokenUsage usage = new TokenUsage(Math.round(basis.inputTokens() * promptRatio),
                Math.round(basis.outputTokens() * outputRatio), write,
                Math.round(basis.cacheReadTokens() * promptRatio), write);
        double perCall = costCalculator.calculateCostMicroDollars(model, usage, true) / MICRO;
        return perCall * basis.callsPerDay() * DAYS_PER_MONTH * rate;
    }

    /**
     * The configured token prices of every selectable model, in USD per million tokens.
     *
     * @return rates keyed by {@code EvaluationModel} name
     */
    public Map<String, TokenRates> tokenRates() {
        Map<String, TokenRates> rates = new LinkedHashMap<>();
        for (EvaluationModel model : EvaluationModel.selectable()) {
            rates.put(model.name(), ratesFor(model));
        }
        return rates;
    }

    private TokenRates ratesFor(EvaluationModel model) {
        return switch (model.pricingTier()) {
            case HAIKU -> new TokenRates(costProperties.getHaikuInputUsdPerMtok(),
                    costProperties.getHaikuOutputUsdPerMtok());
            case SONNET -> new TokenRates(costProperties.getSonnetInputUsdPerMtok(),
                    costProperties.getSonnetOutputUsdPerMtok());
            case SONNET_55 -> new TokenRates(costProperties.getSonnet55InputUsdPerMtok(),
                    costProperties.getSonnet55OutputUsdPerMtok());
            case HAIKU_55 -> new TokenRates(costProperties.getHaiku55InputUsdPerMtok(),
                    costProperties.getHaiku55OutputUsdPerMtok());
            case OPUS -> new TokenRates(costProperties.getOpusInputUsdPerMtok(),
                    costProperties.getOpusOutputUsdPerMtok());
            case FREE -> new TokenRates(0, 0);
        };
    }

    private Snapshot snapshot() {
        // A rewound clock must neither read a memo built for the real today nor write one.
        boolean rewound = Rewind.isActive();
        Instant now = clock.instant();
        if (!rewound) {
            Memo cached = memo.get();
            if (cached != null && Duration.between(cached.computedAt(), now).compareTo(MEMO_TTL) < 0) {
                return cached.snapshot();
            }
        }
        Snapshot computed = compute();
        // A failed read is served empty but never remembered, so the next request tries again.
        if (!rewound && computed.ok()) {
            memo.set(new Memo(now, computed));
        }
        return computed;
    }

    private Snapshot compute() {
        Map<String, RunCostProfile> profiles = new LinkedHashMap<>();
        Map<RunType, Map<EvaluationModel, LaneBasis>> laneBases = new EnumMap<>(RunType.class);
        boolean ok = true;
        try {
            LocalDate today = ForecastHorizon.today(clock);
            List<ApiCallCostRow> rows = apiCallLogRepository.findCostRowsSince(
                    ForecastHorizon.ukDayStartUtc(today.minusDays(WINDOW_DAYS - 1L)));
            Map<RunType, List<ApiCallCostRow>> byTab = classify(rows);
            for (RunType tab : List.of(RunType.AURORA_EVALUATION,
                    RunType.BATCH_NEAR_TERM, RunType.BATCH_FAR_TERM, RunType.ASK, RunType.ASK_READY)) {
                profiles.put(tab.name(), profile(tab, byTab.getOrDefault(tab, List.of()), isBatchTab(tab)));
                if (isBatchTab(tab)) {
                    laneBases.put(tab, laneBases(byTab.getOrDefault(tab, List.of())));
                }
            }
        } catch (RuntimeException e) {
            LOG.warn("Run Config cost profiles could not be computed: {}", e.toString());
            profiles.clear();
            laneBases.clear();
            ok = false;
        }
        Double rate = null;
        try {
            rate = jobRunRepository.findLatestExchangeRates(PageRequest.of(0, 1)).stream()
                    .filter(r -> r != null && r > 0).findFirst().orElse(null);
        } catch (RuntimeException e) {
            LOG.warn("Run Config exchange rate could not be read: {}", e.toString());
            ok = false;
        }
        return new Snapshot(Map.copyOf(profiles), Map.copyOf(laneBases), rate, ok);
    }

    /** Each model's basis on a batch tab: its own sky calls' averages, and every model's sky calls a day. */
    private static Map<EvaluationModel, LaneBasis> laneBases(List<ApiCallCostRow> rows) {
        List<ApiCallCostRow> succeeded = rows.stream()
                .filter(r -> r.evaluationModel() != null && Boolean.TRUE.equals(r.succeeded())).toList();
        List<ApiCallCostRow> skyCalls = succeeded.stream()
                .filter(r -> r.customId() != null && r.customId().startsWith(SKY_BATCH_PREFIX)).toList();
        double callsPerDay = skyCalls.size() / (double) WINDOW_DAYS;
        Map<EvaluationModel, List<ApiCallCostRow>> sky = new EnumMap<>(EvaluationModel.class);
        for (ApiCallCostRow row : skyCalls) {
            if (row.inputTokens() != null && row.outputTokens() != null) {
                sky.computeIfAbsent(row.evaluationModel(), m -> new ArrayList<>()).add(row);
            }
        }
        Map<EvaluationModel, LaneBasis> bases = new EnumMap<>(EvaluationModel.class);
        sky.forEach((model, calls) -> bases.put(model, new LaneBasis(
                mean(calls, ApiCallCostRow::inputTokens), mean(calls, ApiCallCostRow::outputTokens),
                mean(calls, ApiCallCostRow::cacheCreationTokens), mean(calls, ApiCallCostRow::cacheReadTokens),
                callsPerDay)));
        return bases;
    }

    private static boolean isBatchTab(RunType tab) {
        return tab == RunType.BATCH_NEAR_TERM || tab == RunType.BATCH_FAR_TERM;
    }

    private Map<RunType, List<ApiCallCostRow>> classify(List<ApiCallCostRow> rows) {
        Map<RunType, List<ApiCallCostRow>> byTab = new EnumMap<>(RunType.class);
        for (ApiCallCostRow row : rows) {
            RunType tab = tabOf(row);
            if (tab != null) {
                byTab.computeIfAbsent(tab, t -> new ArrayList<>()).add(row);
            }
        }
        return byTab;
    }

    private RunType tabOf(ApiCallCostRow row) {
        if (row.runType() == RunType.AURORA_EVALUATION) {
            return RunType.AURORA_EVALUATION;
        }
        // Ask's calls are logged under their own job runs (the day's ASK run, a precompute's ASK_READY run).
        if (row.runType() == RunType.ASK || row.runType() == RunType.ASK_READY) {
            return row.runType();
        }
        String customId = row.customId();
        if (!Boolean.TRUE.equals(row.isBatch()) || customId == null) {
            return null;
        }
        if (row.runType() == RunType.SCHEDULED_BATCH && customId.startsWith(AURORA_BATCH_PREFIX)) {
            return RunType.AURORA_EVALUATION;
        }
        return forecastTab(row, customId);
    }

    /** The near-term or far-term tab of a batch row, or null when it is not a forecast call that can be dated. */
    private RunType forecastTab(ApiCallCostRow row, String customId) {
        if (!isForecastCall(row, customId)) {
            return null;
        }
        Instant reference = cycleReference(row);
        if (reference == null) {
            return null;
        }
        LocalDate submitted = ForecastHorizon.civilDate(reference);
        long daysAhead = row.targetDate().toEpochDay() - submitted.toEpochDay();
        return daysAhead >= FAR_TERM_FROM_DAYS_AHEAD ? RunType.BATCH_FAR_TERM : RunType.BATCH_NEAR_TERM;
    }

    /** Whether the row is a forecast request a pipeline cycle submitted for a date. */
    private static boolean isForecastCall(ApiCallCostRow row, String customId) {
        return row.pipelineRunId() != null && row.targetDate() != null
                && FORECAST_BATCH_PREFIXES.stream().anyMatch(customId::startsWith);
    }

    /**
     * The instant the row's days_ahead was computed from, or null when the row records none. The cycle's trigger
     * time comes first: a retry job run can start after UK midnight and would otherwise move a T+2 request into
     * NEAR.
     */
    private static Instant cycleReference(ApiCallCostRow row) {
        if (row.cycleTriggerTime() != null) {
            return row.cycleTriggerTime();
        }
        return row.jobRunStartedAt() == null ? null : row.jobRunStartedAt().toInstant(ZoneOffset.UTC);
    }

    private RunCostProfile profile(RunType tab, List<ApiCallCostRow> rows, boolean batchTab) {
        Set<Long> runs = new HashSet<>();
        Map<EvaluationModel, List<ApiCallCostRow>> byModel = new EnumMap<>(EvaluationModel.class);
        for (ApiCallCostRow row : rows) {
            runs.add(batchTab ? row.pipelineRunId() : row.jobRunId());
            if (row.evaluationModel() == null) {
                continue;
            }
            if (Boolean.TRUE.equals(row.succeeded())) {
                byModel.computeIfAbsent(row.evaluationModel(), m -> new ArrayList<>()).add(row);
            }
        }
        long succeeded = byModel.values().stream().mapToLong(List::size).sum();
        if (succeeded == 0) {
            return RunCostProfile.empty(WINDOW_DAYS);
        }
        double runsPerDay = runs.size() / (double) WINDOW_DAYS;
        double callsPerRun = succeeded / (double) runs.size();

        // Per-day is per-call times the tab's calls a day, the basis estimates use, so a model that was
        // only active for part of the window is comparable with one that ran throughout.
        double callsPerDay = runsPerDay * callsPerRun;
        Map<String, ModelCost> measured = new LinkedHashMap<>();
        for (Map.Entry<EvaluationModel, List<ApiCallCostRow>> e : byModel.entrySet()) {
            long cost = e.getValue().stream().mapToLong(r -> nz(r.costMicroDollars())).sum();
            double perCall = cost / MICRO / e.getValue().size();
            measured.put(e.getKey().name(), new ModelCost(e.getValue().size(), perCall, perCall * callsPerDay));
        }
        return new RunCostProfile(WINDOW_DAYS, runsPerDay, callsPerRun, measured,
                estimate(tab, byModel, runsPerDay * callsPerRun));
    }

    /** Prices the average token mix of the tab's most-used model at each model the tab allows and did not run. */
    private Map<String, ModelCost> estimate(RunType tab, Map<EvaluationModel, List<ApiCallCostRow>> byModel,
            double callsPerDay) {
        List<ApiCallCostRow> top = byModel.values().stream()
                .max(Comparator.comparingInt(List::size)).orElse(List.of());
        int n = top.size();
        boolean batch = top.stream().filter(r -> Boolean.TRUE.equals(r.isBatch())).count() * 2 > n;
        long input = average(top, ApiCallCostRow::inputTokens);
        long output = average(top, ApiCallCostRow::outputTokens);
        long write = average(top, ApiCallCostRow::cacheCreationTokens);
        long read = average(top, ApiCallCostRow::cacheReadTokens);
        // Batch requests write 1-hour caches; api_call_log keeps one write column, so price all of it
        // at the 1-hour rate on the batch tabs.
        TokenUsage usage = new TokenUsage(input, output, write, read, batch ? write : 0);

        Map<String, ModelCost> estimates = new LinkedHashMap<>();
        for (EvaluationModel model : ModelSelectionService.allowedModels(tab)) {
            if (byModel.containsKey(model)) {
                continue;
            }
            double perCall = costCalculator.calculateCostMicroDollars(model, usage, batch) / MICRO;
            estimates.put(model.name(), new ModelCost(0, perCall, perCall * callsPerDay));
        }
        return estimates;
    }

    private static long average(List<ApiCallCostRow> rows, Function<ApiCallCostRow, Long> column) {
        return Math.round(mean(rows, column));
    }

    private static double mean(List<ApiCallCostRow> rows, Function<ApiCallCostRow, Long> column) {
        return rows.stream().mapToLong(r -> nz(column.apply(r))).sum() / (double) rows.size();
    }

    private static long nz(Long value) {
        return value == null ? 0 : value;
    }
}
