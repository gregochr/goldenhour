package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.ForecastBatchEntity;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchStatus;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchType;
import com.gregochr.goldenhour.entity.PipelineRunEntity;
import com.gregochr.goldenhour.entity.PipelineRunStatus;
import com.gregochr.goldenhour.entity.SkyRatingEvalStatus;
import com.gregochr.goldenhour.exception.RunInProgressException;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.repository.PipelineRunRepository;
import com.gregochr.goldenhour.repository.SkyRatingEvalRunRepository;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;
import java.util.function.Consumer;
import java.util.function.Supplier;
import java.util.stream.Stream;

/**
 * Refuses an admin's press that would pay for a run while paid work of the same kind is unfinished. A timetabled
 * fire never asks.
 *
 * <p>The one timetabled fire that asks is the weekly sky-rating eval's, which is only a test: see {@link
 * #unfinished}.
 *
 * <p>A press is refused while either an earlier press still holds its claim (the gap before anything is stored) or
 * the database shows unfinished work: see {@link Kind}. Rows started more than 24 hours ago are ignored, because a
 * batch whose status check always fails stays {@code SUBMITTED} for ever. The claim is in memory, which is enough
 * because one server process runs the app; a restart forgets it and the rows still answer. The tide backfill and the
 * light pollution run die with the process and store no such rows, so their claim is all there is
 * ({@link #start}).
 */
@Component
public class PaidWork {

    /** The kinds of paid work. */
    public enum Kind {
        /** A running pipeline run, or a submitted forecast batch. */
        FORECAST("A forecast run", ForecastCycleJobs.NIGHTLY_JOB, ForecastCycleJobs.INTRADAY_JOB,
                ForecastCycleJobs.EVENING_JOB),
        /** A submitted aurora batch. */
        AURORA("An aurora run", "aurora_batch_evaluation"),
        /** A running sky-rating eval run whose batch was sent. A manual Sky check is not one. */
        SKY_EVAL("A weekly sky-rating check", SkyRatingEvalService.JOB_KEY),
        /** The 12-month tide backfill, which spends WorldTides credits. Claim only. */
        TIDE_BACKFILL("A tide history backfill"),
        /** The light pollution enrichment, which spends the key's daily requests. Claim only. */
        LIGHT_POLLUTION("A light pollution run");

        private final String noun;
        private final List<String> jobKeys;

        Kind(String noun, String... jobKeys) {
            this.noun = noun;
            this.jobKeys = List.of(jobKeys);
        }

        /**
         * The scheduler jobs whose "Run now" is this kind of work.
         *
         * @return the job keys
         */
        public List<String> jobKeys() {
            return jobKeys;
        }
    }

    /** A row started longer ago than this is taken to be stuck and no longer blocks. */
    public static final Duration STALE_AFTER = Duration.ofHours(24);

    private static final ZoneId UK = ZoneId.of("Europe/London");
    private static final DateTimeFormatter UK_TIME = DateTimeFormatter.ofPattern("HH:mm");

    private final PipelineRunRepository runs;
    private final ForecastBatchRepository batches;
    private final SkyRatingEvalRunRepository skyRuns;
    private final Clock clock;
    private final ConcurrentHashMap<Kind, Claim> claims = new ConcurrentHashMap<>();

    /**
     * Creates the gate.
     *
     * @param runs    the pipeline runs
     * @param batches the submitted batches
     * @param skyRuns the sky-rating eval runs
     * @param clock   the application clock
     */
    public PaidWork(PipelineRunRepository runs, ForecastBatchRepository batches,
            SkyRatingEvalRunRepository skyRuns, Clock clock) {
        this.runs = runs;
        this.batches = batches;
        this.skyRuns = skyRuns;
        this.clock = clock;
    }

    /** One press's hold on a kind of work. Close it when the press's work has ended or never began. */
    public final class Claim implements AutoCloseable {

        private final Kind kind;
        private final Instant since;

        private Claim(Kind kind, Instant since) {
            this.kind = kind;
            this.since = since;
        }

        /** Frees the claim; closing it again does nothing. */
        @Override
        public void close() {
            claims.remove(kind, this);
        }
    }

    /**
     * Claims a kind of work for one press.
     *
     * @param kind the kind of work
     * @return the claim, to close when the work ends or is not started
     * @throws RunInProgressException if work of this kind is unfinished, saying since when
     */
    public Claim begin(Kind kind) {
        Claim claim = new Claim(kind, clock.instant());
        Claim held = claims.putIfAbsent(kind, claim);
        if (held != null) {
            throw refusal(kind, held.since);
        }
        boolean claimed = false;
        try {
            Instant unfinished = unfinishedSince(kind, claim.since.minus(STALE_AFTER));
            if (unfinished != null) {
                throw refusal(kind, unfinished);
            }
            claimed = true;
            return claim;
        } finally {
            if (!claimed) {
                claim.close();
            }
        }
    }

    /**
     * Claims a kind of work and hands it to {@code executor}, which frees the claim when the work ends, however it
     * ends. A claim whose work never starts is freed at once.
     *
     * @param kind     the kind of work
     * @param executor runs the work
     * @param work     the work
     * @throws RunInProgressException if work of this kind is unfinished, saying since when
     */
    public void start(Kind kind, Executor executor, Runnable work) {
        startPrepared(kind, executor, () -> work, Runnable::run);
    }

    /**
     * As {@link #start}, with a step taken on the caller's thread once the claim is held and before the work is
     * handed over, so that a refused press takes neither.
     *
     * @param <T>      what the step makes
     * @param kind     the kind of work
     * @param executor runs the work
     * @param prepare  the step on the caller's thread
     * @param work     the work, given what the step made
     * @return what the step made
     * @throws RunInProgressException if work of this kind is unfinished, saying since when
     */
    public <T> T startPrepared(Kind kind, Executor executor, Supplier<T> prepare, Consumer<T> work) {
        Claim claim = begin(kind);
        boolean handed = false;
        try {
            T prepared = prepare.get();
            executor.execute(() -> {
                try {
                    work.accept(prepared);
                } finally {
                    claim.close();
                }
            });
            handed = true;
            return prepared;
        } finally {
            if (!handed) {
                claim.close();
            }
        }
    }

    /**
     * What a press of this kind would be told because of stored work, ignoring claims. For a fire that already
     * holds its job and must not repeat work still out.
     *
     * @param kind the kind of work
     * @return the sentence, or empty when nothing stored is unfinished
     */
    public Optional<String> unfinished(Kind kind) {
        return Optional.ofNullable(unfinishedSince(kind, clock.instant().minus(STALE_AFTER)))
                .map(since -> refusal(kind, since).getMessage());
    }

    /**
     * Forgets the claims on forecast, aurora and sky-check work, for the admin's reset of a submission that hangs.
     * The stored rows still refuse, and a claim dropped here frees nothing later when its owner closes it. The
     * claim-only kinds, which have no job keys, are kept: their work is still spending.
     */
    public void reset() {
        claims.keySet().removeIf(kind -> !kind.jobKeys().isEmpty());
    }

    /** The start of the oldest unfinished work of this kind since {@code cutoff}, or null. */
    private Instant unfinishedSince(Kind kind, Instant cutoff) {
        Stream<Instant> started = switch (kind) {
            case FORECAST -> Stream.concat(submitted(BatchType.FORECAST), runningRuns());
            case AURORA -> submitted(BatchType.AURORA);
            case SKY_EVAL -> sentSkyEvals();
            case TIDE_BACKFILL, LIGHT_POLLUTION -> Stream.empty();
        };
        return started
                .filter(Objects::nonNull)
                .filter(start -> !start.isBefore(cutoff))
                .min(Instant::compareTo)
                .orElse(null);
    }

    private Stream<Instant> submitted(BatchType type) {
        return batches.findByStatusOrderBySubmittedAtDesc(BatchStatus.SUBMITTED).stream()
                .filter(batch -> batch.getBatchType() == type)
                .map(ForecastBatchEntity::getSubmittedAt);
    }

    private Stream<Instant> runningRuns() {
        return runs.findByStatusOrderByTriggerTimeDesc(PipelineRunStatus.RUNNING).stream()
                .map(PipelineRunEntity::getTriggerTime);
    }

    private Stream<Instant> sentSkyEvals() {
        return skyRuns.findByStatus(SkyRatingEvalStatus.RUNNING).stream()
                .filter(run -> run.getBatchId() != null && !run.getBatchId().isBlank())
                .map(run -> run.getStartedAt().toInstant(ZoneOffset.UTC));
    }

    private RunInProgressException refusal(Kind kind, Instant since) {
        LocalDate day = since.atZone(UK).toLocalDate();
        String when = UK_TIME.format(since.atZone(UK))
                + (day.isBefore(ForecastHorizon.today(clock)) ? " yesterday" : "");
        return new RunInProgressException(kind.noun + " started at " + when
                + " is still going. Its results will arrive by themselves.");
    }
}
