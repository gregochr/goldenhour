package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.entity.SchedulerJobStatus;
import com.gregochr.goldenhour.repository.SchedulerJobConfigRepository;
import com.gregochr.goldenhour.util.ForecastHorizon;
import com.gregochr.goldenhour.util.LogSanitizer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.Optional;
import java.util.function.Function;

/**
 * The read-only questions about whether a forecast cycle job will run, for {@link DynamicSchedulerService}. Nothing
 * here writes or schedules anything. It logs under the service's name.
 */
final class CycleJobQuestions {

    private static final Logger LOG = LoggerFactory.getLogger(DynamicSchedulerService.class);

    /** The latest UK wall-clock time a fire counts as "later today" for {@link #firesLaterTodayUk}. */
    private static final LocalTime LAST_RELIABLE_FIRE = LocalTime.of(23, 59);

    /** The UK civil zone {@link #firesLaterTodayUk} reasons in. */
    private static final ZoneId UK_ZONE = ZoneId.of(DynamicSchedulerService.UK_ZONE_ID);

    private final SchedulerJobConfigRepository repository;
    private final Clock clock;
    private final Function<SchedulerJobConfigEntity, Instant> nextFire;

    /**
     * Creates the questions.
     *
     * @param repository the job config repository
     * @param clock      the application clock
     * @param nextFire   a row's next fire time, null when it has none
     */
    CycleJobQuestions(SchedulerJobConfigRepository repository, Clock clock,
            Function<SchedulerJobConfigEntity, Instant> nextFire) {
        this.repository = repository;
        this.clock = clock;
        this.nextFire = nextFire;
    }

    /**
     * Whether the job's row exists and is {@code ACTIVE}.
     *
     * @param jobKey the job key
     * @return {@code true} when it is; {@code false} otherwise, or when it cannot be read
     */
    boolean isJobActive(String jobKey) {
        try {
            return readJobActive(jobKey);
        } catch (RuntimeException e) {
            LOG.warn("Could not read the status of job '{}': {}", LogSanitizer.sanitize(jobKey),
                    LogSanitizer.sanitize(e.toString()));
            return false;
        }
    }

    /**
     * As {@link #isJobActive}, for a caller that must tell an unreadable row from a paused one.
     *
     * @param jobKey the job key
     * @return {@code true} when the row exists and is {@code ACTIVE}
     * @throws RuntimeException when the row cannot be read
     */
    boolean readJobActive(String jobKey) {
        return repository.findByJobKey(jobKey)
                .map(config -> config.getStatus() == SchedulerJobStatus.ACTIVE)
                .orElse(false);
    }

    /**
     * The key of another forecast cycle job whose next fire is no more than {@code window} away.
     *
     * @param jobKey the job to leave out
     * @param window how far ahead counts as "due"
     * @return such a job key, or empty when none is due
     */
    Optional<String> otherCycleJobDueWithin(String jobKey, Duration window) {
        Instant horizon = clock.instant().plus(window);
        for (ForecastCycleJobs.Job job : ForecastCycleJobs.allCycleJobs()) {
            if (job.key().equals(jobKey)) {
                continue;
            }
            Optional<SchedulerJobConfigEntity> config = repository.findByJobKey(job.key());
            if (config.isEmpty()) {
                continue;
            }
            Instant next = nextFire.apply(config.get());
            if (next != null && !next.isAfter(horizon)) {
                return Optional.of(job.key());
            }
        }
        return Optional.empty();
    }

    /**
     * Whether the job will fire between now and 23:59 UK time today; the reason is logged.
     *
     * @param jobKey the job to ask about
     * @return {@code true} when it will
     */
    boolean firesLaterTodayUk(String jobKey) {
        String safeKey = LogSanitizer.sanitize(jobKey);
        try {
            Optional<SchedulerJobConfigEntity> found = repository.findByJobKey(jobKey);
            if (found.isEmpty()) {
                LOG.info("Job '{}' has no scheduler row — not relying on it firing tonight", safeKey);
                return false;
            }
            SchedulerJobConfigEntity config = found.get();
            if (config.getStatus() != SchedulerJobStatus.ACTIVE) {
                LOG.info("Job '{}' is {} — not relying on it firing tonight", safeKey, config.getStatus());
                return false;
            }
            Instant next = nextFire.apply(config);
            Instant now = clock.instant();
            if (next == null || !next.isAfter(now)) {
                LOG.info("Job '{}' has no future fire time ({}) — not relying on it firing tonight",
                        safeKey, next);
                return false;
            }
            Instant bedtime = ForecastHorizon.today(clock).atTime(LAST_RELIABLE_FIRE)
                    .atZone(UK_ZONE).toInstant();
            if (next.isAfter(bedtime)) {
                LOG.info("Job '{}' next fires at {}, after {} UK today — not relying on it firing tonight",
                        safeKey, next, LAST_RELIABLE_FIRE);
                return false;
            }
            LOG.info("Job '{}' fires at {} — due tonight", safeKey, next);
            return true;
        } catch (RuntimeException e) {
            LOG.info("Job '{}' could not be read ({}) — not relying on it firing tonight", safeKey,
                    LogSanitizer.sanitize(String.valueOf(e.getMessage())));
            return false;
        }
    }
}
