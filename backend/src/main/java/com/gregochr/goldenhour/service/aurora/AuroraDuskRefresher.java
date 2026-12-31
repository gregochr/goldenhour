package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import com.gregochr.goldenhour.model.SpaceWeatherData;
import com.gregochr.goldenhour.model.TonightWindow;
import com.gregochr.goldenhour.service.CloudScoringRules;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Refreshes a standing alert's scores at most once a night, before dark, when the cloud has moved
 * ({@code docs/engineering/aurora-dark-hours-cloud-plan.md} Phase 2). Without it a 06:00 scoring judged on a
 * 06:00 forecast stands all night, and an alert that never clears carries its scores into the next night.
 *
 * <p>Called by {@link AuroraOrchestrator} after a poll that answered SUPPRESS. In order, cheapest first:
 * <ol>
 *   <li><b>When.</b> From one hour before dusk (the opening point) to two hours before dawn, for a real
 *       alert raised or last escalated more than three hours before the opening point. Never twice a night,
 *       and conditions now beating the forecast wait unless the scores are from an earlier night.</li>
 *   <li><b>Free check.</b> A NOAA snapshot (nothing is done without Kp readings and a forecast) and a cloud
 *       triage for tonight's hours.</li>
 *   <li><b>Decide.</b> Pay if the scores are from an earlier night, or at least a tenth of the places read
 *       have changed (see {@link #changed}).</li>
 *   <li><b>Record</b> the attempt in the database first; if that fails, nothing is paid.</li>
 *   <li><b>Score</b> at the standing level and write once, if the alert has not moved meanwhile.</li>
 * </ol>
 *
 * <p>Nothing here may fail a poll. The tries and the "cloud unchanged" verdict are held in memory: a restart
 * may run the free check again, never a second paid call (the recorded night is persisted). Only polling
 * cycles touch this class, and no two run at once.
 */
class AuroraDuskRefresher {

    private static final Logger LOG = LoggerFactory.getLogger(AuroraOrchestrator.class);

    /** How long before dusk the refresh opens. */
    static final Duration OPENS_BEFORE_DUSK = Duration.ofHours(1);

    /** No refresh is started this close to dawn. */
    static final Duration CLOSES_BEFORE_DAWN = Duration.ofHours(2);

    /** Scores made less than this long before the opening point are fresh enough. */
    static final Duration FRESH_WITHIN = Duration.ofHours(3);

    /** The wait after a try that could not read the cloud or record the attempt. */
    static final Duration RETRY_AFTER = Duration.ofMinutes(30);

    /** The most such tries in one night; each re-reads every sampled point from Open-Meteo. */
    static final int MAX_TRIES = 3;

    private final AuroraStateCache stateCache;
    private final AuroraAlertSnapshotStore snapshotStore;
    private final AuroraNotifyScorer scorer;
    private final AuroraNightWindows nightWindows;

    /** The night the tries below belong to. */
    private volatile LocalDate triesNight;
    private volatile int tries;
    private volatile Instant lastTry;

    /** The night a check found the cloud unchanged (or nowhere to score), so it is not repeated. */
    private volatile LocalDate settledNight;

    AuroraDuskRefresher(AuroraStateCache stateCache, AuroraAlertSnapshotStore snapshotStore,
            AuroraNotifyScorer scorer, AuroraNightWindows nightWindows) {
        this.stateCache = stateCache;
        this.snapshotStore = snapshotStore;
        this.scorer = scorer;
        this.nightWindows = nightWindows;
    }

    /**
     * What a SUPPRESSing poll read.
     *
     * @param night    tonight's dark window and the poll's instant
     * @param date     the date tonight is named by
     * @param level    the level the poll derived, which can be below the standing level
     * @param trigger  which signal that level comes from
     * @param kp       the Kp behind it
     * @param snapshot the NOAA snapshot; a daylight poll's is fetched only when asked for
     */
    record Poll(AuroraNotifyScorer.PollNight night, LocalDate date, AlertLevel level, TriggerType trigger,
            double kp, Supplier<SpaceWeatherData> snapshot) {
    }

    /** The cloud the free check read, and how many places it was asked about. */
    private record Cloud(int candidates, WeatherTriageService.TriageResult triage) {
    }

    /** What the free check found, carried into the paid half. */
    private record Check(boolean earlierNight, int changed, int read, int candidates,
            WeatherTriageService.TriageResult triage) {
    }

    /**
     * Refreshes the standing alert if tonight's conditions for it are met. Never throws.
     *
     * @param poll what the poll read
     * @return whether new scores were written
     */
    boolean refreshIfDue(Poll poll) {
        try {
            return refresh(poll);
        } catch (Exception e) {
            LOG.warn("Aurora refresh before dark failed: {}", e.getMessage(), e);
            return false;
        }
    }

    private boolean refresh(Poll poll) {
        if (!inWindow(poll) || doneForTonight(poll)) {
            return false;
        }
        Optional<AuroraStateCache.RealAlertView> standing = stateCache.realAlertView();
        if (standing.isEmpty()) {
            return false;
        }
        AuroraStateCache.RealAlertView view = standing.get();
        Instant opening = poll.night().window().dusk().toInstant().minus(OPENS_BEFORE_DUSK);
        if (!view.activeSince().isBefore(opening.minus(FRESH_WITHIN))) {
            return false;
        }
        boolean earlierNight = nightWindows.currentOrNextDate(view.activeSince()).isBefore(poll.date());
        if (poll.trigger() == TriggerType.REALTIME && !earlierNight) {
            LOG.debug("Aurora refresh waits: conditions now are beating the forecast");
            return false;
        }
        return check(poll, view, earlierNight);
    }

    private static boolean inWindow(Poll poll) {
        TonightWindow window = poll.night().window();
        Instant now = poll.night().now();
        return !now.isBefore(window.dusk().toInstant().minus(OPENS_BEFORE_DUSK))
                && now.isBefore(window.dawn().toInstant().minus(CLOSES_BEFORE_DAWN));
    }

    /** Recorded for tonight, found unchanged, out of tries, or too soon after the last one. */
    private boolean doneForTonight(Poll poll) {
        LocalDate date = poll.date();
        if (snapshotStore.refreshRecordedFor(date) || date.equals(settledNight)) {
            return true;
        }
        if (!date.equals(triesNight)) {
            return false;
        }
        return tries >= MAX_TRIES || poll.night().now().isBefore(lastTry.plus(RETRY_AFTER));
    }

    /** The free check, then the paid refresh if it is worth it. Each path logs one INFO line. */
    private boolean check(Poll poll, AuroraStateCache.RealAlertView view, boolean earlierNight) {
        Optional<SpaceWeatherData> weather = readNoaa(poll);
        if (weather.isEmpty()) {
            return false;
        }
        Optional<Cloud> cloud = readCloud(poll, view);
        if (cloud.isEmpty()) {
            return false;
        }
        WeatherTriageService.TriageResult triage = cloud.get().triage();
        Check check = compare(earlierNight, view, cloud.get().candidates(), triage);
        if (!earlierNight && check.changed() * 10 < check.read()) {
            settledNight = poll.date();
            report(check, false, "cloud unchanged");
            return false;
        }
        if (!snapshotStore.recordRefresh(poll.date())) {
            report(check, false, failedTry(poll, "the attempt could not be recorded"));
            return false;
        }
        return score(poll, view, check, weather.get());
    }

    /** The poll's NOAA snapshot, if it holds Kp readings and a forecast. Not a try when it does not. */
    private static Optional<SpaceWeatherData> readNoaa(Poll poll) {
        SpaceWeatherData weather;
        try {
            weather = poll.snapshot().get();
        } catch (Exception e) {
            report(0, 0, false, "NOAA read failed, waiting for the next poll: " + e.getMessage());
            return Optional.empty();
        }
        if (weather.kpForecast().isEmpty() || weather.recentKp().isEmpty()) {
            report(0, 0, false, "NOAA gave no Kp readings or forecast, waiting for the next poll");
            return Optional.empty();
        }
        return Optional.of(weather);
    }

    /** Tonight's cloud for the standing level's places, if enough of it could be read. */
    private Optional<Cloud> readCloud(Poll poll, AuroraStateCache.RealAlertView view) {
        List<LocationEntity> candidates;
        WeatherTriageService.TriageResult triage;
        try {
            candidates = scorer.candidatesFor(view.level());
            if (candidates.isEmpty()) {
                settledNight = poll.date();
                report(0, 0, false, "no Bortle-eligible places");
                return Optional.empty();
            }
            triage = scorer.triage(candidates, poll.night(), poll.trigger());
        } catch (Exception e) {
            report(0, 0, false, failedTry(poll, "cloud triage failed: " + e.getMessage()));
            return Optional.empty();
        }
        if (triage.unsampled().size() * 10 > candidates.size()) {
            report(0, triage.viable().size() + triage.rejected().size(), false, failedTry(poll,
                    triage.unsampled().size() + " of " + candidates.size() + " places have no cloud reading"));
            return Optional.empty();
        }
        return Optional.of(new Cloud(candidates.size(), triage));
    }

    /** Counts the places read now that have changed since the standing scores were made. */
    private static Check compare(boolean earlierNight, AuroraStateCache.RealAlertView view, int candidates,
            WeatherTriageService.TriageResult triage) {
        Map<Long, AuroraForecastScore> old = byPlace(view.scores());
        int read = triage.viable().size() + triage.rejected().size();
        int changed = (int) Stream.concat(triage.viable().stream(), triage.rejected().stream())
                .filter(place -> changed(old.get(place.getId()), triage.cloudByLocation().get(place)))
                .count();
        return new Check(earlierNight, changed, read, candidates, triage);
    }

    /** Scores, merges and applies. The attempt is already recorded, so nothing here is retried. */
    private boolean score(Poll poll, AuroraStateCache.RealAlertView view, Check check,
            SpaceWeatherData weather) {
        WeatherTriageService.TriageResult triage = check.triage();
        boolean paid = !triage.viable().isEmpty();
        AuroraNotifyScorer.Scoring scoring;
        try {
            scoring = scorer.score(view.level(), weather, poll.trigger(),
                    poll.trigger() == TriggerType.REALTIME ? null : poll.night().window(), triage);
        } catch (Exception e) {
            report(check, paid, "Claude failed, old scores kept: " + e.getMessage());
            return false;
        }
        if (scoring.errored()) {
            report(check, paid, "Claude errored, old scores kept");
            return false;
        }

        Map<Long, AuroraForecastScore> fresh = byPlace(scoring.claude().stream()
                .filter(s -> !ClaudeAuroraInterpreter.isNotAssessed(s)).toList());
        long missing = triage.viable().stream().filter(p -> !fresh.containsKey(p.getId())).count();
        if (missing * 10 > triage.viable().size()) {
            report(check, paid, "Claude left " + missing + " of " + triage.viable().size()
                    + " places unscored, old scores kept");
            return false;
        }

        List<AuroraForecastScore> scores = merge(check, scoring, fresh, byPlace(view.scores()));
        boolean sameLevel = poll.level() == view.level();
        if (!stateCache.applyRefresh(view, scores, check.candidates(), triage.viable().size(),
                sameLevel ? poll.trigger() : null, poll.kp())) {
            report(check, paid, "the alert moved while scoring, result dropped");
            return false;
        }
        stateCache.realAlertView().ifPresent(refreshed -> snapshotStore.save(refreshed, poll.date()));
        report(check, paid,
                check.earlierNight() ? "scores were from an earlier night, refreshed" : "cloud moved, refreshed");
        return true;
    }

    /**
     * The stand-downs, Claude's real scores, and for each place left without one (unscored or unsampled) its
     * old score, if that is real and from tonight; otherwise the place is left out, which means "not
     * assessed".
     */
    private static List<AuroraForecastScore> merge(Check check, AuroraNotifyScorer.Scoring scoring,
            Map<Long, AuroraForecastScore> fresh, Map<Long, AuroraForecastScore> old) {
        List<AuroraForecastScore> scores = new ArrayList<>(scoring.overcast());
        Stream.concat(check.triage().viable().stream(), check.triage().unsampled().stream()).forEach(place -> {
            AuroraForecastScore score = fresh.get(place.getId());
            if (score != null) {
                scores.add(score);
                return;
            }
            AuroraForecastScore previous = old.get(place.getId());
            if (!check.earlierNight() && previous != null
                    && !ClaudeAuroraInterpreter.isNotAssessed(previous)) {
                scores.add(previous);
            }
        });
        return scores;
    }

    /** Counts a try that achieved nothing, and returns the reason with its number. */
    private String failedTry(Poll poll, String reason) {
        if (!poll.date().equals(triesNight)) {
            triesNight = poll.date();
            tries = 0;
        }
        tries++;
        lastTry = poll.night().now();
        return reason + " (try " + tries + " of " + MAX_TRIES + ")";
    }

    private static void report(Check check, boolean paid, String why) {
        report(check.changed(), check.read(), paid, why);
    }

    private static void report(int changed, int read, boolean paid, String why) {
        LOG.info("Aurora refresh before dark: {} of {} places changed; paid: {} — {}", changed, read,
                paid ? "yes" : "no", why);
    }

    private static Map<Long, AuroraForecastScore> byPlace(List<AuroraForecastScore> scores) {
        return scores.stream().collect(Collectors.toMap(s -> s.location().getId(), Function.identity(),
                (first, second) -> first));
    }

    /**
     * Whether a place read now has changed: it has no real score, or its cloud moved between the prompt's
     * bands and it was or is below the overcast line (at or above it on both sides it is stood down or rated
     * very low either way).
     */
    private static boolean changed(AuroraForecastScore previous, int cloud) {
        if (previous == null || ClaudeAuroraInterpreter.isNotAssessed(previous)) {
            return true;
        }
        return band(previous.cloudPercent()) != band(cloud)
                && (CloudScoringRules.isClear(previous.cloudPercent()) || CloudScoringRules.isClear(cloud));
    }

    /** The aurora prompt's cloud bands: under 30, 30 to 60, over 60 to 80, over 80. */
    private static int band(int cloud) {
        if (cloud < 30) {
            return 0;
        }
        if (cloud <= 60) {
            return 1;
        }
        return cloud <= 80 ? 2 : 3;
    }
}
