package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.entity.SchedulerJobStatus;
import com.gregochr.goldenhour.entity.SkyRatingEvalStatus;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixtures;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.Compared;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.Comparison;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.ComparisonRow;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.Fixture;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.Lane;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.ModelStats;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.ModelStatus;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.Schedule;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.Session;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.Verdict;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.VerdictKind;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.VerdictLine;
import com.gregochr.goldenhour.repository.SchedulerJobConfigRepository;
import com.gregochr.goldenhour.repository.SkyRatingEvalResultRepository;
import com.gregochr.goldenhour.repository.SkyRatingEvalRunRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.support.CronExpression;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.TextStyle;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Assembles {@code GET /api/admin/sky-rating-eval/overview}: everything the redesigned Sky Eval page renders,
 * derived on the server so the client only formats.
 *
 * <p><b>Bounded reads.</b> A request makes a constant number of queries however many runs exist: the newest
 * {@value #RUN_WINDOW} runs, one aggregate over their result rows grouped by run and fixture, one first-seen
 * query, the weekly job row and the lane models. Nothing loops a query per run.
 *
 * <p><b>Definitions.</b> A version is a non-blank {@code git_commit_hash}; a null or blank hash is an unknown
 * version and takes no part in any comparison. The pass rate is in-band over <em>attempts</em> (a failed call is
 * a non-pass); only the mean, minimum and maximum rating skip failed calls. "Weekly" is the
 * {@code SCHEDULED} trigger. Every pooled figure (last four weekly, last two runs, a version's runs) sums
 * attempts rather than averaging rates, and sums only fixtures still in the registry, so a retired fixture
 * never moves a figure. Before and after are compared over the fixtures both sides scored, so a quick check
 * of a few fixtures is set against the same fixtures before it. An "earlier" version is one committed earlier.
 * Costs are summed in micro-dollars per run and converted once at the exchange rate of the run's start date.
 *
 * <p><b>Monthly figures</b> are estimates at today's prices, never from a stored cost: the lane model's logged
 * sky calls give the tokens and calls a day ({@link RunCostProfileService}), and the eval gives each other
 * model's prompt and output tokens per billed attempt relative to the lane model's, on the newest version and
 * fixture set both have run.
 */
@Service
public class SkyRatingEvalOverviewService {

    private static final Logger LOG = LoggerFactory.getLogger(SkyRatingEvalOverviewService.class);

    /** How many of the newest runs the overview is computed over. */
    static final int RUN_WINDOW = 500;

    /** Versions the "did a change make ratings worse" panel lists. */
    static final int COMPARISON_VERSIONS = 5;

    private static final ZoneId UK = ZoneId.of("Europe/London");
    private static final Pattern WEEKLY_CRON = Pattern.compile(
            "\\d+\\s+\\d+\\s+\\d+\\s+[*?]\\s+\\*\\s+([A-Za-z]{3}|[0-7])");
    private static final String PAUSED_LABEL = "weekly run paused";
    private static final String NO_SCHEDULE_LABEL = "no weekly schedule";

    private final SkyEvalHistory history;
    private final SkyEvalStats stats;
    private final SkyEvalRuns runViews;
    private final SkyRatingEvalService evalService;
    private final ModelSelectionService modelSelectionService;
    private final SchedulerJobConfigRepository schedulerJobConfigRepository;
    private final Clock clock;

    /**
     * Constructs the service.
     *
     * @param runRepository                run reads
     * @param resultRepository             result aggregates
     * @param evalService                  the weekly model list
     * @param gitInfoService               the running build
     * @param modelSelectionService        the models the production lanes run on
     * @param exchangeRateService          GBP per USD by date
     * @param schedulerJobConfigRepository the weekly job's cron and status
     * @param runCostProfileService        the lanes' logged tokens and calls, and today's prices
     * @param clock                        "now" for freshness and the schedule label
     */
    public SkyRatingEvalOverviewService(SkyRatingEvalRunRepository runRepository,
            SkyRatingEvalResultRepository resultRepository, SkyRatingEvalService evalService,
            GitInfoService gitInfoService, ModelSelectionService modelSelectionService,
            ExchangeRateService exchangeRateService, SchedulerJobConfigRepository schedulerJobConfigRepository,
            RunCostProfileService runCostProfileService, Clock clock) {
        this.history = new SkyEvalHistory(runRepository, resultRepository, gitInfoService, exchangeRateService);
        this.stats = new SkyEvalStats(runCostProfileService);
        this.runViews = new SkyEvalRuns();
        this.evalService = evalService;
        this.modelSelectionService = modelSelectionService;
        this.schedulerJobConfigRepository = schedulerJobConfigRepository;
        this.clock = clock;
    }

    /**
     * Builds the whole page payload.
     *
     * @return the overview
     */
    public SkyEvalOverview overview() {
        Instant now = clock.instant();
        SkyEvalHistory.Loaded loaded = history.load(now);

        Map<RunType, EvaluationModel> laneModels = new LinkedHashMap<>();
        laneModels.put(RunType.BATCH_NEAR_TERM, modelSelectionService.getActiveModel(RunType.BATCH_NEAR_TERM));
        laneModels.put(RunType.BATCH_FAR_TERM, modelSelectionService.getActiveModel(RunType.BATCH_FAR_TERM));

        EnumSet<EvaluationModel> modelSet = EnumSet.noneOf(EvaluationModel.class);
        loaded.runs.forEach(r -> modelSet.add(r.getModel()));
        modelSet.addAll(laneModels.values());
        List<EvaluationModel> modelOrder = List.copyOf(modelSet);

        Map<EvaluationModel, ModelStats> byModel = new LinkedHashMap<>();
        for (EvaluationModel model : modelOrder) {
            byModel.put(model, stats.modelStats(loaded, model, laneModels, now));
        }
        List<ModelStats> sortedStats = byModel.values().stream()
                .sorted(Comparator.comparing(ModelStats::fresh).reversed()
                        .thenComparing(ModelStats::last4WeeklyPct,
                                Comparator.nullsLast(Comparator.<Double>reverseOrder()))
                        .thenComparing(m -> m.model().ordinal()))
                .toList();

        List<Session> sessions = runViews.sessions(loaded);
        return new SkyEvalOverview(
                loaded.head,
                schedule(now),
                lanes(laneModels, byModel),
                fixtures(loaded),
                loaded.versionsServed(),
                sessions,
                runViews.runFixtures(loaded, modelOrder),
                sortedStats,
                runViews.modelFixtures(loaded, modelOrder),
                verdict(loaded, laneModels, byModel),
                comparisons(loaded, laneModels, modelOrder),
                runViews.checkDefaults(loaded, laneModels, sessions),
                stats.monthlyNotes(laneModels, sortedStats));
    }

    // ---- lanes, verdict, comparisons ---------------------------------------------------------------------

    private List<Lane> lanes(Map<RunType, EvaluationModel> laneModels, Map<EvaluationModel, ModelStats> byModel) {
        List<Lane> lanes = new ArrayList<>();
        for (Map.Entry<RunType, EvaluationModel> entry : laneModels.entrySet()) {
            boolean near = entry.getKey() == RunType.BATCH_NEAR_TERM;
            ModelStats own = byModel.get(entry.getValue());
            List<Compared> compared = new ArrayList<>();
            byModel.values().stream()
                    .filter(s -> s.model() != entry.getValue() && s.fresh() && s.last4WeeklyPct() != null)
                    .sorted(Comparator.comparing(ModelStats::last4WeeklyPct).reversed())
                    .forEach(s -> compared.add(new Compared(s.model(), s.lanes(), s.last4WeeklyPct(),
                            own.last4WeeklyPct() == null ? null : s.last4WeeklyPct() - own.last4WeeklyPct(),
                            near ? s.nearTermMonthlyGbp() : s.farTermMonthlyGbp(),
                            s.status() == ModelStatus.DROPPED ? s.onHeadPct() : null)));
            lanes.add(new Lane(entry.getKey(),
                    near ? "T and T+1 forecasts" : "T+2 and T+3 look-ahead",
                    near ? "Prioritise rating quality"
                            : "Balance rating quality and cost",
                    entry.getValue(), modelSelectionService.getPreviousModel(entry.getKey()).orElse(null),
                    compared));
        }
        return lanes;
    }

    private Verdict verdict(SkyEvalHistory.Loaded loaded, Map<RunType, EvaluationModel> laneModels,
            Map<EvaluationModel, ModelStats> byModel) {
        List<EvaluationModel> production = laneModels.values().stream().distinct().toList();
        List<VerdictLine> lines = production.stream()
                .map(m -> new VerdictLine(m, m.getLabel(), byModel.get(m).previousVersionPct(),
                        byModel.get(m).onHeadPct()))
                .toList();
        boolean droppedNonProd = byModel.values().stream()
                .anyMatch(s -> !production.contains(s.model()) && s.status() == ModelStatus.DROPPED);
        String sha = loaded.head.shortSha();
        if (loaded.head.sha() == null) {
            return new Verdict(VerdictKind.NO_HEAD, "This build has no version recorded.", null, lines, false);
        }
        for (EvaluationModel m : production) {
            if (byModel.get(m).status() == ModelStatus.DROPPED) {
                return new Verdict(VerdictKind.DROPPED, sha + " made " + m.getLabel() + " worse.", m, lines,
                        droppedNonProd);
            }
        }
        for (EvaluationModel m : production) {
            if (byModel.get(m).status() == ModelStatus.UNCHECKED) {
                return new Verdict(VerdictKind.UNCHECKED,
                        sha + " hasn't been checked on " + m.getLabel() + " yet.", m, lines, droppedNonProd);
            }
        }
        if (production.stream().noneMatch(m -> byModel.get(m).status() == ModelStatus.HELD)) {
            return new Verdict(VerdictKind.NO_BASELINE, "Nothing to compare " + sha + " with yet.", null, lines,
                    droppedNonProd);
        }
        String headline = production.size() > 1 ? "Both production models held up on today's change."
                : "Production held up on today's change.";
        return new Verdict(VerdictKind.HELD, headline, null, lines, droppedNonProd);
    }

    private List<Comparison> comparisons(SkyEvalHistory.Loaded loaded, Map<RunType, EvaluationModel> laneModels,
            List<EvaluationModel> modelOrder) {
        Set<String> withRuns = loaded.runs.stream().filter(r -> r.getStatus() == SkyRatingEvalStatus.COMPLETED)
                .map(SkyEvalHistory::versionOf).filter(v -> v != null)
                .collect(Collectors.toSet());
        List<String> shas = withRuns.stream()
                .filter(v -> withRuns.stream().anyMatch(o -> loaded.versions.get(o).committedAt()
                        .isBefore(loaded.versions.get(v).committedAt())))
                .sorted(Comparator.comparing((String v) -> loaded.versions.get(v).committedAt()).reversed())
                .limit(COMPARISON_VERSIONS).toList();
        List<EvaluationModel> ordered = new ArrayList<>(laneModels.values().stream().distinct().toList());
        modelOrder.stream().filter(m -> !ordered.contains(m)).forEach(ordered::add);

        List<Comparison> out = new ArrayList<>();
        for (String sha : shas) {
            List<ComparisonRow> rows = new ArrayList<>();
            for (EvaluationModel model : ordered) {
                SkyEvalStats.Pair p = stats.pair(loaded, loaded.completedNewestFirst(model), sha);
                rows.add(new ComparisonRow(model, SkyEvalStats.lanesOf(model, laneModels), p.beforePct(),
                        p.afterPct(), p.deltaPts(), !p.hasAfter(), p.moved()));
            }
            out.add(new Comparison(loaded.versionServed(sha), rows));
        }
        return out;
    }

    // ---- fixtures ----------------------------------------------------------------------------------------

    private List<Fixture> fixtures(SkyEvalHistory.Loaded loaded) {
        return SkyRatingEvalFixtures.ALL.stream()
                .map(f -> new Fixture(f.name(), f.band().min(), f.band().max(),
                        SkyEvalHistory.toInstant(loaded.firstSeen.get(f.name()))))
                .toList();
    }

    // ---- schedule ----------------------------------------------------------------------------------------

    private Schedule schedule(Instant now) {
        Optional<SchedulerJobConfigEntity> job = schedulerJobConfigRepository
                .findByJobKey(SkyRatingEvalService.JOB_KEY);
        List<EvaluationModel> models = evalService.scheduledModels();
        if (job.isEmpty()) {
            return new Schedule(NO_SCHEDULE_LABEL, null, models);
        }
        SchedulerJobConfigEntity config = job.get();
        SchedulerJobStatus status = config.getStatus();
        String label = status == SchedulerJobStatus.ACTIVE ? weeklyLabel(config, now) : PAUSED_LABEL;
        return new Schedule(label, status, models);
    }

    /** {@code weekly, Mon 04:00} in UK time for a single weekly cron; the raw cron for anything else. */
    private String weeklyLabel(SchedulerJobConfigEntity config, Instant now) {
        String cron = config.getCronExpression();
        if (cron == null || !WEEKLY_CRON.matcher(cron.trim()).matches()) {
            return cron == null ? NO_SCHEDULE_LABEL : cron;
        }
        try {
            ZoneId zone = DynamicSchedulerService.cronZone(config);
            ZonedDateTime next = CronExpression.parse(cron.trim()).next(ZonedDateTime.ofInstant(now, zone));
            if (next == null) {
                return cron;
            }
            ZonedDateTime uk = next.withZoneSameInstant(UK);
            return String.format(Locale.UK, "weekly, %s %02d:%02d",
                    uk.getDayOfWeek().getDisplayName(TextStyle.SHORT, Locale.UK), uk.getHour(), uk.getMinute());
        } catch (IllegalArgumentException e) {
            LOG.warn("Sky-rating eval cron '{}' could not be rendered: {}", cron, e.getMessage());
            return cron;
        }
    }
}
