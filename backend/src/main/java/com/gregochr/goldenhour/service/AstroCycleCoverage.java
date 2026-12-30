package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.CycleType;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.PipelineRunStatus;
import com.gregochr.goldenhour.repository.AstroConditionsRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.PipelineRunRepository;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;

/**
 * What the forecast cycles have done for today's astro scores, so the astro conditions job can
 * stay a fallback (open-meteo-savings-plan S2). Read from the database, so a restart changes nothing.
 */
@Component
public class AstroCycleCoverage {

    private final PipelineRunRepository pipelineRuns;
    private final AstroConditionsRepository astroConditions;
    private final LocationRepository locations;
    private final Clock clock;

    /**
     * Creates the reader.
     *
     * @param pipelineRuns    the cycle history
     * @param astroConditions the stored scores
     * @param locations       the places that are scored
     * @param clock           resolves today's UK civil date
     */
    public AstroCycleCoverage(PipelineRunRepository pipelineRuns, AstroConditionsRepository astroConditions,
            LocationRepository locations, Clock clock) {
        this.pipelineRuns = pipelineRuns;
        this.astroConditions = astroConditions;
        this.locations = locations;
        this.clock = clock;
    }

    /**
     * Whether every scored place already has a row for every one of the dates written since today's latest
     * afternoon cycle started. A cycle that wrote only some of them does not count.
     *
     * @param dates the nights the fallback would score
     * @return the number of location-nights already refreshed, or empty when the fallback is still needed
     */
    public Optional<Integer> refreshedByCycle(List<LocalDate> dates) {
        Optional<Instant> cycleStart = pipelineRuns.findLatestTriggerTime(CycleType.INTRADAY, todayStart());
        if (cycleStart.isEmpty()) {
            return Optional.empty();
        }
        List<LocationEntity> scored = locations.findByBortleClassIsNotNullAndEnabledTrue();
        int expected = scored.size() * dates.size();
        if (expected == 0) {
            return Optional.empty();
        }
        long fresh = astroConditions.countFresh(dates, cycleStart.get());
        return fresh >= expected ? Optional.of(expected) : Optional.empty();
    }

    /**
     * Whether a cycle that scores astro (afternoon or evening), started today, is still running. Its own Ask
     * precompute is still to come.
     *
     * @return true while such a run is {@code RUNNING}
     */
    public boolean cycleStillRunning() {
        Instant start = todayStart();
        return pipelineRuns.findByStatusOrderByTriggerTimeDesc(PipelineRunStatus.RUNNING).stream()
                .anyMatch(run -> CycleType.scoresAstro(run.getCycleType()) && !run.getTriggerTime().isBefore(start));
    }

    private Instant todayStart() {
        return ForecastHorizon.ukDayStartUtc(ForecastHorizon.today(clock)).toInstant(ZoneOffset.UTC);
    }
}
