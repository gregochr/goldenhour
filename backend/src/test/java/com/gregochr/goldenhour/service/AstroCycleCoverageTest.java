package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.AstroConditionsEntity;
import com.gregochr.goldenhour.entity.CycleType;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.PipelineRunEntity;
import com.gregochr.goldenhour.entity.PipelineRunStatus;
import com.gregochr.goldenhour.repository.AstroConditionsRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.PipelineRunRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * {@link AstroCycleCoverage} against real queries. It holds nothing in memory, so a restart between the cycle
 * and the fallback changes nothing: a new instance reads the same answer.
 */
@DataJpaTest
class AstroCycleCoverageTest {

    /** 18:00 BST on 15 June 2027. */
    private static final Instant FALLBACK = Instant.parse("2027-06-15T19:45:00Z");
    private static final LocalDate TONIGHT = LocalDate.of(2027, 6, 15);
    private static final List<LocalDate> NIGHTS =
            List.of(TONIGHT, TONIGHT.plusDays(1), TONIGHT.plusDays(2), TONIGHT.plusDays(3));

    @Autowired
    private PipelineRunRepository pipelineRuns;
    @Autowired
    private AstroConditionsRepository astro;
    @Autowired
    private LocationRepository locations;

    private AstroCycleCoverage coverage() {
        return new AstroCycleCoverage(pipelineRuns, astro, locations, Clock.fixed(FALLBACK, ZoneOffset.UTC));
    }

    private LocationEntity place(String name, boolean enabled) {
        return locations.saveAndFlush(LocationEntity.builder().name(name).lat(54.7).lon(-1.6).bortleClass(4)
                .enabled(enabled).createdAt(java.time.LocalDateTime.of(2027, 1, 1, 0, 0)).build());
    }

    private PipelineRunEntity cycle(CycleType type, String at, PipelineRunStatus status) {
        PipelineRunEntity run = new PipelineRunEntity(type, Instant.parse(at));
        run.setStatus(status);
        return pipelineRuns.saveAndFlush(run);
    }

    private void scored(LocationEntity place, LocalDate date, String at) {
        astro.saveAndFlush(AstroConditionsEntity.builder().location(place).forecastDate(date)
                .runTimestamp(Instant.parse(at)).stars(3).fogCapped(false).build());
    }

    private void scoredAll(LocationEntity place, String at) {
        NIGHTS.forEach(night -> scored(place, night, at));
    }

    @Test
    @DisplayName("every enabled place scored for all four nights since the afternoon cycle started is covered")
    void covered() {
        LocationEntity a = place("A", true);
        place("Off", false);
        cycle(CycleType.INTRADAY, "2027-06-15T18:20:00Z", PipelineRunStatus.COMPLETED);
        scoredAll(a, "2027-06-15T18:40:00Z");

        assertThat(coverage().refreshedByCycle(NIGHTS)).contains(4);
    }

    @Test
    @DisplayName("tonight and tomorrow alone do not cover the four nights, though they cover themselves")
    void twoNightsAreNotFour() {
        LocationEntity a = place("A", true);
        cycle(CycleType.INTRADAY, "2027-06-15T18:20:00Z", PipelineRunStatus.COMPLETED);
        NIGHTS.subList(0, 2).forEach(night -> scored(a, night, "2027-06-15T18:40:00Z"));

        assertThat(coverage().refreshedByCycle(NIGHTS)).isEmpty();
        assertThat(coverage().refreshedByCycle(NIGHTS.subList(0, 2))).contains(2);
    }

    @Test
    @DisplayName("a partial refresh, or scores older than the cycle, are not covered")
    void partialOrOlder() {
        LocationEntity a = place("A", true);
        LocationEntity b = place("B", true);
        cycle(CycleType.INTRADAY, "2027-06-15T18:20:00Z", PipelineRunStatus.COMPLETED);
        scoredAll(a, "2027-06-15T18:40:00Z");
        scoredAll(b, "2027-06-15T09:00:00Z");

        assertThat(coverage().refreshedByCycle(NIGHTS)).isEmpty();
    }

    @Test
    @DisplayName("an earlier run's scores do not count once a later afternoon cycle has started and written nothing")
    void latestCycleCounts() {
        LocationEntity a = place("A", true);
        cycle(CycleType.INTRADAY, "2027-06-15T09:00:00Z", PipelineRunStatus.COMPLETED);
        scoredAll(a, "2027-06-15T09:30:00Z");
        cycle(CycleType.INTRADAY, "2027-06-15T18:20:00Z", PipelineRunStatus.FAILED);

        assertThat(coverage().refreshedByCycle(NIGHTS)).isEmpty();
    }

    @Test
    @DisplayName("with nowhere to score there is nothing to cover")
    void noPlaces() {
        cycle(CycleType.INTRADAY, "2027-06-15T18:20:00Z", PipelineRunStatus.COMPLETED);

        assertThat(coverage().refreshedByCycle(NIGHTS)).isEmpty();
    }

    @Test
    @DisplayName("with no afternoon cycle today, scores from any other run do not count")
    void noCycleToday() {
        LocationEntity a = place("A", true);
        cycle(CycleType.INTRADAY, "2027-06-14T18:20:00Z", PipelineRunStatus.COMPLETED);
        cycle(CycleType.NIGHTLY, "2027-06-15T01:00:00Z", PipelineRunStatus.COMPLETED);
        scoredAll(a, "2027-06-15T09:00:00Z");

        assertThat(coverage().refreshedByCycle(NIGHTS)).isEmpty();
    }

    @Test
    @DisplayName("a running evening cycle started today is still to answer")
    void eveningStillRunning() {
        cycle(CycleType.EVENING, "2027-06-15T20:00:00Z", PipelineRunStatus.RUNNING);

        assertThat(coverage().cycleStillRunning()).isTrue();
    }

    @Test
    @DisplayName("only a running afternoon or evening cycle started today counts as still to answer")
    void stillRunning() {
        cycle(CycleType.INTRADAY, "2027-06-14T18:20:00Z", PipelineRunStatus.RUNNING);
        cycle(CycleType.NIGHTLY, "2027-06-15T02:00:00Z", PipelineRunStatus.RUNNING);
        assertThat(coverage().cycleStillRunning()).isFalse();

        cycle(CycleType.INTRADAY, "2027-06-15T18:20:00Z", PipelineRunStatus.RUNNING);
        assertThat(coverage().cycleStillRunning()).isTrue();
    }
}
