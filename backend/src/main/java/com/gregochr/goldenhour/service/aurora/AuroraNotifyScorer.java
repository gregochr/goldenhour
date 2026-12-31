package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import com.gregochr.goldenhour.model.SpaceWeatherData;
import com.gregochr.goldenhour.model.TonightWindow;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.batch.BatchTriggerSource;
import com.gregochr.goldenhour.service.evaluation.EvaluationResult;
import com.gregochr.goldenhour.service.evaluation.EvaluationService;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/**
 * The scoring half of an aurora NOTIFY: filters locations by Bortle class, triages them by cloud
 * cover, calls Claude once for all viable locations, gives overcast-rejected locations 1★, and
 * caches everything in the state machine.
 *
 * <p>Constructed by {@link AuroraOrchestrator}, which decides <em>when</em> a NOTIFY scores (the
 * state machine's one evaluation per poll); this class only decides <em>what</em> a scoring does.
 * It logs under {@code AuroraOrchestrator}'s logger name, as the scoring did before it moved here.
 */
class AuroraNotifyScorer {

    private static final Logger LOG = LoggerFactory.getLogger(AuroraOrchestrator.class);

    private final AuroraStateCache stateCache;
    private final LocationRepository locationRepository;
    private final WeatherTriageService weatherTriage;
    private final EvaluationService evaluationService;
    private final ModelSelectionService modelSelectionService;
    private final AuroraProperties properties;
    private final Clock clock;

    /**
     * Constructs the scorer from the orchestrator's own collaborators.
     *
     * @param stateCache            aurora state machine that caches the scores
     * @param locationRepository    location data access
     * @param weatherTriage         cloud cover triage service
     * @param evaluationService     unified engine for the synchronous Claude call
     * @param modelSelectionService resolves the active aurora model
     * @param properties            aurora configuration (Bortle thresholds)
     * @param clock                 supplies the label date on the submitted evaluation task
     */
    AuroraNotifyScorer(AuroraStateCache stateCache, LocationRepository locationRepository,
            WeatherTriageService weatherTriage, EvaluationService evaluationService,
            ModelSelectionService modelSelectionService, AuroraProperties properties, Clock clock) {
        this.stateCache = stateCache;
        this.locationRepository = locationRepository;
        this.weatherTriage = weatherTriage;
        this.evaluationService = evaluationService;
        this.modelSelectionService = modelSelectionService;
        this.properties = properties;
        this.clock = clock;
    }

    /**
     * Scores viable locations via Claude and caches results (including auto-1★ for
     * weather-rejected locations).
     *
     * <p>Cloud is judged over tonight's dark hours: for a forecast alert, the rest of the night from
     * dusk or from now; for a real-time one, the coming hours, cut off at dawn.
     *
     * @param level        the alert level of the NOTIFY
     * @param spaceWeather the poll's NOAA snapshot
     * @param triggerType  what drove the NOTIFY
     * @param promptWindow the dark window the Claude prompt prints, or {@code null} for a real-time alert
     * @param night        tonight's dark window and the poll's instant, given for every trigger
     * @param triggerKp    the Kp value that drove the NOTIFY: the rest-of-tonight maximum for a
     *                     forecast alert, the Kp for now for a real-time one
     */
    void scoreAndCache(AlertLevel level, SpaceWeatherData spaceWeather,
            TriggerType triggerType, TonightWindow promptWindow, PollNight night, double triggerKp) {
        stateCache.updateTrigger(triggerType, triggerKp);
        int threshold = bortleThreshold(level);

        List<LocationEntity> candidates = candidatesFor(level);

        if (candidates.isEmpty()) {
            LOG.info("Aurora NOTIFY ({}): no Bortle-eligible locations (threshold={})",
                    level, threshold);
            stateCache.updateScores(List.of());
            return;
        }

        LOG.info("Aurora NOTIFY ({}): {} candidate location(s) (Bortle ≤ {})",
                level, candidates.size(), threshold);

        WeatherTriageService.TriageResult triage = triage(candidates, night, triggerType);
        stateCache.updateLocationCounts(candidates.size(), triage.viable().size());

        warnUnsampled(triage, candidates.size());
        Scoring scoring = score(level, spaceWeather, triggerType, promptWindow, triage);
        List<AuroraForecastScore> allScores = new ArrayList<>(scoring.overcast());
        allScores.addAll(scoring.claude());

        stateCache.updateScores(allScores);

        int highestStars = allScores.stream().mapToInt(AuroraForecastScore::stars).max().orElse(0);
        LOG.info("Aurora scoring complete: {} location(s) scored, highest={}★",
                allScores.size(), highestStars);
    }

    /** The enabled places dark enough (by Bortle class) for a scoring at this level. */
    List<LocationEntity> candidatesFor(AlertLevel level) {
        return locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(bortleThreshold(level));
    }

    /** Cloud triage of {@code candidates} over the hours a scoring for this trigger judges. */
    WeatherTriageService.TriageResult triage(List<LocationEntity> candidates, PollNight night,
            TriggerType trigger) {
        return weatherTriage.triage(candidates, night.triagePeriod(trigger));
    }

    /**
     * Works out the scores for a triage, writing nothing: the overcast stand-downs, and Claude's scores for
     * the viable places (no call when there are none).
     */
    Scoring score(AlertLevel level, SpaceWeatherData spaceWeather, TriggerType triggerType,
            TonightWindow promptWindow, WeatherTriageService.TriageResult triage) {
        List<AuroraForecastScore> overcast = overcastScores(triage, level);
        if (triage.viable().isEmpty()) {
            return new Scoring(overcast, List.of(), false);
        }
        Optional<List<AuroraForecastScore>> claude =
                claudeScores(level, spaceWeather, triggerType, promptWindow, triage);
        return new Scoring(overcast, claude.orElse(List.of()), claude.isEmpty());
    }

    /**
     * The scores a triage yields.
     *
     * @param overcast the 1★ stand-downs, in the triage's order
     * @param claude   Claude's scores for the viable places; empty if it was not called or errored
     * @param errored  whether Claude was called and did not score
     */
    record Scoring(List<AuroraForecastScore> overcast, List<AuroraForecastScore> claude, boolean errored) {
    }

    /**
     * The night a poll is scoring, and the instant the poll read.
     *
     * @param window tonight's dark window
     * @param now    the instant of the poll
     */
    record PollNight(TonightWindow window, Instant now) {

        /** The hours a scoring for this trigger judges cloud over. */
        TriagePeriod triagePeriod(TriggerType trigger) {
            return trigger == TriggerType.REALTIME
                    ? TriagePeriod.comingHours(now, window.dawn().toInstant())
                    : TriagePeriod.restOfNight(now, window);
        }
    }

    /** The highest Bortle class a NOTIFY at this level scores: STRONG reaches further than MODERATE. */
    private int bortleThreshold(AlertLevel level) {
        return (level == AlertLevel.STRONG)
                ? properties.getBortleThreshold().getStrong()
                : properties.getBortleThreshold().getModerate();
    }

    /**
     * Unsampled places (cloud forecast fetch failed) are deliberately NOT scored: a 1★ would read as
     * a measurement, and nothing was measured. They are absent from the cached scores, i.e. "not
     * assessed". This only says so in the log.
     */
    private static void warnUnsampled(WeatherTriageService.TriageResult triage, int candidateCount) {
        if (!triage.unsampled().isEmpty()) {
            LOG.warn("Aurora scoring: {} of {} location(s) not assessed — cloud forecast unavailable",
                    triage.unsampled().size(), candidateCount);
        }
    }

    /** Auto-assigns 1★ to overcast-rejected locations, in the triage's order. */
    private static List<AuroraForecastScore> overcastScores(
            WeatherTriageService.TriageResult triage, AlertLevel level) {
        List<AuroraForecastScore> allScores = new ArrayList<>();
        for (LocationEntity rejected : triage.rejected()) {
            int cloud = triage.cloudByLocation().getOrDefault(rejected, 100);
            allScores.add(new AuroraForecastScore(rejected, 1, level, cloud,
                    AuroraForecastScore.OVERCAST_SUMMARY,
                    "✗ Cloud cover: Overcast every hour of the aurora window\n"
                            + "– Geomagnetic activity: " + level.description()));
        }
        return allScores;
    }

    /**
     * Claude call for viable locations — routed through EvaluationService for unified observability
     * (api_call_log + job_run rows). Closes the Pass 1 §6 aurora-real-time observability gap.
     *
     * @return Claude's scores, or empty when the evaluation did not score (an errored evaluation is
     *         logged)
     */
    private Optional<List<AuroraForecastScore>> claudeScores(AlertLevel level, SpaceWeatherData spaceWeather,
            TriggerType triggerType, TonightWindow tonightWindow,
            WeatherTriageService.TriageResult triage) {
        EvaluationModel model =
                modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION);
        // A pinned zone rather than the JVM default. ⚠️ Nothing *interprets* this date. On this
        // class's path the call below is evaluateNow, and evaluateNowAurora builds its message
        // from alertLevel/viableLocations/cloudByLocation/spaceWeather/triggerType/
        // tonightWindow — never task.date(). The date's only readers anywhere are two strings:
        // taskKey() ("au/LEVEL/date"), which AuroraResultHandler puts in log lines, and — on
        // the batch twin's path only — CustomIdFactory.forAurora, whose parsed date the result
        // processor discards. So it is a label, in both senses, and a night selector nowhere.
        // The night this task is about is `tonightWindow`, passed below as real instants. Do
        // not start deriving "which night" from the date — an aurora night runs dusk-to-dawn
        // across midnight, so no calendar date names it correctly in the small hours. See
        // docs/engineering/aurora-night-selection.md.
        EvaluationTask.Aurora task = new EvaluationTask.Aurora(
                level, ForecastHorizon.today(clock), model,
                triage.viable(), triage.cloudByLocation(),
                spaceWeather, triggerType, tonightWindow);
        EvaluationResult result =
                evaluationService.evaluateNow(task, BatchTriggerSource.SCHEDULED);
        if (result instanceof EvaluationResult.Scored scored
                && scored.payload() instanceof List<?> rawScores) {
            @SuppressWarnings("unchecked")
            List<AuroraForecastScore> claudeScores =
                    (List<AuroraForecastScore>) rawScores;
            return Optional.of(claudeScores);
        } else if (result instanceof EvaluationResult.Errored err) {
            LOG.warn("Aurora {} scoring failed: {}: {}",
                    triggerType, err.errorType(), err.message());
        }
        return Optional.empty();
    }
}
