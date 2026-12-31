package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.AuroraForecastResultEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import com.gregochr.goldenhour.service.ask.AskVerdictWords;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Builds the rows and wording of one manual-run night: the stored result entities (triage
 * templates and Claude scores), the night's status and summary line, and the optimistic triage
 * that stands in for real weather on a future night.
 *
 * <p>Pure functions over their arguments, split out of {@link AuroraForecastRunService} so the
 * run's per-night steps read as a sequence of collaborator calls. Nothing here touches a
 * repository, a client or a clock.
 */
final class AuroraNightRows {

    /** Cloud percentage assumed for every candidate on a night real triage cannot answer for. */
    static final int FUTURE_NIGHT_CLOUD_PERCENT = 50;

    /** Cloud percentage reported for a triage-rejected location with no recorded reading. */
    static final int DEFAULT_REJECTED_CLOUD_PERCENT = 100;

    /**
     * The values every row of one night shares.
     *
     * @param date         the night being stored
     * @param runTimestamp the instant stamped on each row
     * @param level        the night's alert level
     * @param maxKp        the night's highest forecast Kp
     * @param simulated    whether the run used simulated space weather
     */
    record NightRowContext(LocalDate date, Instant runTimestamp, AlertLevel level, double maxKp,
            boolean simulated) {
    }

    private AuroraNightRows() {
    }

    /**
     * For future nights (T+1, T+2) where real-time weather triage is unavailable,
     * passes all candidates as viable with a 50% cloud estimate.
     *
     * <p>Cloud coverage is accurately known only for the next few hours; for tomorrow and
     * beyond we defer to Claude's judgement based on the Kp forecast.
     *
     * @param candidates Bortle-eligible locations
     * @return triage result with all candidates as viable
     */
    static WeatherTriageService.TriageResult futureNightTriage(List<LocationEntity> candidates) {
        Map<LocationEntity, Integer> cloudByLocation = candidates.stream()
                .collect(Collectors.toMap(loc -> loc, loc -> FUTURE_NIGHT_CLOUD_PERCENT));
        return new WeatherTriageService.TriageResult(candidates, List.of(), cloudByLocation);
    }

    /**
     * Builds the 1★ template rows for the locations triage rejected as overcast.
     *
     * @param triage the night's triage outcome
     * @param ctx    the values every row of the night shares
     * @return one row per rejected location, in triage order
     */
    static List<AuroraForecastResultEntity> triageTemplateRows(
            WeatherTriageService.TriageResult triage, NightRowContext ctx) {
        List<AuroraForecastResultEntity> rows = new ArrayList<>();
        for (LocationEntity rejected : triage.rejected()) {
            int cloud = triage.cloudByLocation().getOrDefault(rejected, DEFAULT_REJECTED_CLOUD_PERCENT);
            rows.add(AuroraForecastResultEntity.builder()
                    .location(rejected)
                    .forecastDate(ctx.date())
                    .runTimestamp(ctx.runTimestamp())
                    .stars(1)
                    .summary("Overcast — aurora obscured by cloud")
                    .factors(null)
                    .triaged(true)
                    .triageReason("Cloud cover " + cloud + "% — no clear window in the aurora hours")
                    .source("triage_template")
                    .alertLevel(ctx.level().name())
                    .maxKp(ctx.maxKp())
                    .simulated(ctx.simulated())
                    .build());
        }
        return rows;
    }

    /**
     * Builds the rows for the locations Claude scored.
     *
     * @param claudeScores Claude's scores for the viable locations
     * @param ctx          the values every row of the night shares
     * @return one row per score, in score order
     */
    static List<AuroraForecastResultEntity> claudeRows(
            List<AuroraForecastScore> claudeScores, NightRowContext ctx) {
        List<AuroraForecastResultEntity> rows = new ArrayList<>();
        for (AuroraForecastScore score : claudeScores) {
            rows.add(AuroraForecastResultEntity.builder()
                    .location(score.location())
                    .forecastDate(ctx.date())
                    .runTimestamp(ctx.runTimestamp())
                    .stars(score.stars())
                    .summary(score.summary())
                    .factors(score.detail())
                    .triaged(false)
                    .triageReason(null)
                    .source("claude")
                    .alertLevel(ctx.level().name())
                    .maxKp(ctx.maxKp())
                    .simulated(ctx.simulated())
                    .build());
        }
        return rows;
    }

    /**
     * Whether triage assessed no location at all because every cloud forecast fetch failed.
     *
     * @param triage the night's triage outcome
     * @return true when nothing was viable or rejected but some locations went unsampled
     */
    static boolean noneAssessed(WeatherTriageService.TriageResult triage) {
        return triage.viable().isEmpty() && triage.rejected().isEmpty()
                && !triage.unsampled().isEmpty();
    }

    /**
     * The night's status code in the run response.
     *
     * @param triage the night's triage outcome
     * @return {@code unassessed}, {@code all_triaged} or {@code scored}
     */
    static String nightStatus(WeatherTriageService.TriageResult triage) {
        return noneAssessed(triage) ? "unassessed"
                : triage.viable().isEmpty() ? "all_triaged" : "scored";
    }

    /**
     * The night's one-line summary in the run response.
     *
     * @param triage       the night's triage outcome
     * @param claudeScores Claude's scores for the viable locations (empty when none was called)
     * @return the summary text
     */
    static String nightSummary(WeatherTriageService.TriageResult triage,
            List<AuroraForecastScore> claudeScores) {
        return noneAssessed(triage)
                ? "Cloud forecast unavailable — " + triage.unsampled().size()
                        + " location(s) not assessed"
                : buildNightSummary(claudeScores, triage.rejected().size());
    }

    /**
     * Builds the night summary line from Claude scores and triage outcomes. The best place's rating is said in
     * words; an aurora 5 is a Standout (night-words-plan.md).
     *
     * @param claudeScores list of Claude-scored results
     * @param triagedCount number of triaged (overcast-rejected) locations
     * @return summary string
     */
    static String buildNightSummary(List<AuroraForecastScore> claudeScores, int triagedCount) {
        if (claudeScores.isEmpty()) {
            return triagedCount + " location(s) overcast — no clear skies";
        }
        return claudeScores.stream()
                .max(Comparator.comparingInt(AuroraForecastScore::stars))
                .map(best -> best.location().getName() + ", " + AskVerdictWords.phrase(best.stars()))
                .orElse("Conditions assessed");
    }
}
