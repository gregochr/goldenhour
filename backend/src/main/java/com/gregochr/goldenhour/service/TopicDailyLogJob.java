package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TopicDailyLogEntity;
import com.gregochr.goldenhour.repository.AuroraForecastResultRepository;
import com.gregochr.goldenhour.repository.ForecastEvaluationRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.SlotAtmosphereRepository;
import com.gregochr.goldenhour.repository.SnowStateRepository;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import com.gregochr.goldenhour.repository.TopicDailyLogRepository;
import com.gregochr.goldenhour.util.ForecastHorizon;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.Map;

/**
 * Nightly presence/intensity log for the Coming-up model's candidate topics (plan P7,
 * {@code docs/engineering/coming-up-plan.md} §10).
 *
 * <p>This job is deliberately invisible: it writes one {@link TopicDailyLogEntity} row per
 * candidate topic per region per night, and nothing yet reads the table. It exists so that a later
 * phase can replace today's config-fallback rarity and interim magnitude buckets (plan §2 D4) with
 * observed rates once enough nights have accrued, and so a future band-hysteresis rule has a
 * per-night prior band to read back.
 *
 * <p><b>Each topic reads from whichever store is least triage-biased for that topic</b> — the
 * "denominator lesson" from the plan's round-3 review (§14): a store that only holds survivors
 * (rows that passed triage) understates presence, because a day the condition fired but got
 * triaged out reads as an absence. Documented per topic below:
 * <ul>
 *   <li><b>DUST, STORM_SURGE</b> — {@code forecast_evaluation}, the complete population. Both
 *       columns are written from {@code AtmosphericData} during augmentation, before triage or any
 *       Claude call ({@code ForecastService.buildEntity}), so they land on every evaluated row
 *       regardless of outcome.</li>
 *   <li><b>INVERSION_CALC</b> — {@code slot_atmosphere.inversion_score} (V158), the deterministic
 *       {@code InversionScoreCalculator} score written for every inversion-eligible candidate the
 *       pipeline fetched weather for, triaged or not — the unbiased, complete population the plan's
 *       round-3 review (§14) asked for. SUNRISE rows only (a sea of cloud is a dawn phenomenon; a
 *       SUNSET row's score is physically meaningless, see {@link InversionHotTopicStrategy}), and
 *       only rows whose {@code inversion_scored} flag is {@code true} <em>and</em> whose score is
 *       non-null: a score is a measurement, a null on a scored row means the location is not
 *       inversion-eligible or the weather inputs were missing, and a row from before the flag
 *       existed is not part of this population at all. Claude's echo
 *       ({@code forecast_score}'s INVERSION component) is deliberately <b>never</b> consulted here,
 *       not even as a fallback — it exists only for slots that reached Claude, which is exactly the
 *       bias this log exists to avoid. Present at
 *       {@link InversionHotTopicStrategy#STRONG_SCORE_INCLUSIVE} or above; intensity is the
 *       region's highest score. A region with no measurement that night gets no row, and a night
 *       with no readings at all logs nothing — unmeasured, never "no inversion" (the same
 *       region-level rule SNOW follows; neither distinguishes "the pipeline did not run" from
 *       "nothing happened" any more finely than that).
 *       <p>⚠️ <b>The cutover.</b> Until the owner decision of 2026-10-02 this topic was logged as
 *       {@value #TYPE_INVERSION_LEGACY} from {@code forecast_score} — the survivor-biased Claude
 *       echo. Those rows stay in the table, are never rewritten, and are <b>not</b> comparable with
 *       what is logged now. The table has no source or population column (and adding one would
 *       need a migration), but {@code topic_type} is part of the unique key, so the two populations
 *       are kept apart by NAME rather than by a cutover date that would have had to guess the
 *       deploy day: this job writes {@value #TYPE_INVERSION}, which no earlier build ever wrote,
 *       and {@value #TYPE_INVERSION_LEGACY} is no longer written at all. <b>A rarity computation
 *       must read {@value #TYPE_INVERSION} alone and ignore {@value #TYPE_INVERSION_LEGACY};
 *       averaging the two would blend a biased and an unbiased population.</b> Nothing reads either
 *       yet: the log is an unbiased measurement record kept for a future rarity computation (the
 *       Coming up conditions strip that once pinned a config fallback was retired by
 *       coming-up-glance B2).</li>
 *   <li><b>MIST_CALC</b> — {@code slot_atmosphere.mist_score}/{@code mist_potential} (V185,
 *       valley-mist-plan M1b), the deterministic {@code ValleyMistCalculator} reading written for
 *       every {@code mist_prone} candidate the pipeline fetched weather for, triaged or not. The
 *       {@code INVERSION_CALC} shape on both events: measured rows only (scored flag, score and
 *       band all present), present when the stored band is {@code LIKELY}, intensity the region's
 *       highest score, nothing for an unmeasured region. The name carries the population, so a
 *       rarity computation reads {@value #TYPE_MIST} alone. Nothing reads it yet: it is
 *       kept as a measurement record for a future rarity computation.</li>
 *   <li><b>SNOW</b> — {@code snow_state} (snow-topics-truth-plan §3.6): the modelled snowpack at each
 *       enabled place's own sunrise (the S2 point snowpack; {@code slot_atmosphere.snow_depth_m} is a 9 km grid
 *       value and is no longer read here). The log is a census of what happened, so
 *       {@code present} means any place in the region had its own snow lying
 *       ({@link SnowRows#isLying}: modelled snow water at or above {@code PointSnowpack.LYING_MM}), at any
 *       height, and {@code intensity} is the region's highest modelled snow water in <b>millimetres</b>.
 *       ⚠️ <b>Unit change:</b> rows logged before the snow-topics S3 deploy (2026-11-25) carry grid depth in
 *       <em>metres</em>; rows from then on carry snow water in <em>mm</em>. {@code topic_type} is unchanged, so
 *       a rarity computation must split the series at that date (recorded in
 *       {@code docs/engineering/reference/conditions.md}). A region with no snow row logs nothing for the
 *       night: unmeasured, never "no snow". Rows are read straight from the repository (a census is not
 *       subject to the 36 h serve freshness rule). SNOW_TOPS (white summits in view) is not logged as its own
 *       topic type.</li>
 *   <li><b>SPRING_TIDE, KING_TIDE</b> — {@code tide_extreme} + each location's spring-tide height
 *       threshold ({@code TideService.getTideStats}), the same unbiased, ephemeris-and-measurement
 *       basis {@link TideSizeIndex} uses — not read through that class because it answers
 *       roster-wide, not per region. ⚠️ <b>The two-axis rule ({@code backend/AGENTS.md} §2, "never OR
 *       the height test into the king label"):</b> "which dates and how big" is the height test
 *       above; "what KIND of event" is the moon's alone, via
 *       {@link LunarPhaseService#nearestSyzygyIsPerigean}, asked once per date so the whole roster
 *       agrees on one label that day. A qualifying date logs {@code KING_TIDE} when its nearest
 *       syzygy is perigean and {@code SPRING_TIDE} otherwise — including a big spring that clears
 *       its port's P95 without being perigean, the exact case
 *       {@code KingTideHotTopicStrategy.isPerigeanSpring}'s own history warns against re-admitting.
 *       {@code TideStats.p95HighMetres} is therefore never read here.</li>
 *   <li><b>AURORA</b> — {@code aurora_forecast_result}, written only when an admin manually
 *       triggers a run. Most nights carry no row at all; this job writes nothing for a region with
 *       no row that night (unmeasured, not false) and durably archives whatever was captured before
 *       a later admin run can overwrite it. Intensity is always {@code null} — the stored Kp figure
 *       exists only on these sparse, admin-triggered nights, so treating it as a comparable
 *       magnitude series would overstate what is actually a gap-filled sample (plan §10: "aurora and
 *       NLC log present with null intensity").</li>
 *   <li><b>NLC</b> — no per-night observational signal exists anywhere in this codebase
 *       ({@code NlcClarityService} is a stateless, forward-looking, in-memory cache; the NLCNET
 *       sighting scrape is un-persisted and its free-text locations do not map to the region
 *       roster). Presence here is therefore the deterministic, unbiased NLC season boundary
 *       ({@code NlcClarityService.isNlcSeason}) — "conditions were seasonally possible", not "NLC
 *       was seen" — logged identically for every region since the season is not region-specific.
 *       Intensity is always {@code null}, for the same reason as AURORA.</li>
 * </ul>
 *
 * <p><b>{@code landed_on_window} is set only where it is cheap and honest.</b> For the four
 * survivor/evaluation-row topics it is {@code true} whenever the topic is present, because those
 * rows are always keyed to a {@code SUNRISE} or {@code SUNSET} slot — "satisfied by construction",
 * the same reasoning D5 uses for the standing-condition peak gate. For SPRING_TIDE/KING_TIDE it is
 * left {@code null}: a true tide-in-light answer needs the day's aligned high/low water
 * ({@code TideRunDay.alignedEvent}), which this job deliberately does not replicate — a recorded
 * gap for whoever next extends this job, in the spirit of plan §11.21. AURORA and NLC have no light
 * window to land on and are always {@code null}.
 *
 * <p>{@code band} is written by no phase yet; it stays {@code null} until a future hysteresis rule
 * needs a prior-band store to read.
 */
@Service
public class TopicDailyLogJob {

    private static final Logger LOG = LoggerFactory.getLogger(TopicDailyLogJob.class);

    /** Scheduler key; matches the {@code scheduler_job_config} row seeded by V151. */
    static final String JOB_KEY = "topic_daily_log";

    static final String TYPE_DUST = "DUST";
    /**
     * Inversion, logged from the calculator's own readings ({@code slot_atmosphere}) — the unbiased
     * population. At 14 characters it fits {@code topic_type}'s {@code VARCHAR(20)}. See the class
     * javadoc's cutover note: this is the ONLY inversion type a rarity computation may read.
     */
    static final String TYPE_INVERSION = "INVERSION_CALC";

    /**
     * Inversion as logged before 2026-10-02, from {@code forecast_score}'s Claude echo — a
     * survivor-biased population. No longer written; rows under this name must be ignored by any
     * rarity computation and never mixed with {@link #TYPE_INVERSION}.
     */
    static final String TYPE_INVERSION_LEGACY = "INVERSION";

    /**
     * Valley mist, logged from the calculator's own readings ({@code slot_atmosphere}) — the
     * unbiased population a later rarity census reads. A new name from the first night it is
     * written, so unlike inversion it has no legacy twin; a rarity computation reads this type
     * alone.
     */
    static final String TYPE_MIST = "MIST_CALC";

    static final String TYPE_SPRING_TIDE = "SPRING_TIDE";
    static final String TYPE_KING_TIDE = "KING_TIDE";
    static final String TYPE_STORM_SURGE = "STORM_SURGE";
    static final String TYPE_SNOW = "SNOW";
    static final String TYPE_AURORA = "AURORA";
    static final String TYPE_NLC = "NLC";

    private final TopicReadings readings;
    private final TopicDailyLogRepository topicDailyLogRepository;
    private final DynamicSchedulerService dynamicSchedulerService;
    private final Clock clock;

    /**
     * Constructs the job.
     *
     * @param forecastEvaluationRepository  the complete-population source for DUST and STORM_SURGE
     * @param slotAtmosphereRepository      the readings source for INVERSION_CALC and MIST_CALC
     * @param snowStateRepository           the modelled point snowpack for SNOW
     * @param tideExtremeRepository         stored tide extremes for SPRING_TIDE/KING_TIDE
     * @param tideService                   per-location spring-tide height threshold
     * @param lunarPhaseService             decides the SPRING_TIDE vs KING_TIDE label (never height)
     * @param locationRepository            the coastal roster for tide topics
     * @param auroraForecastResultRepository admin-triggered nightly aurora results
     * @param nlcClarityService             the NLC season boundary predicate
     * @param regionService                 the full region roster (for NLC's uniform sweep)
     * @param topicDailyLogRepository       the append-only sink this job writes
     * @param dynamicSchedulerService       the DB-backed scheduler this job registers with
     * @param clock                         clock used to resolve "yesterday" on the UK civil calendar
     */
    public TopicDailyLogJob(ForecastEvaluationRepository forecastEvaluationRepository,
            SlotAtmosphereRepository slotAtmosphereRepository,
            SnowStateRepository snowStateRepository,
            TideExtremeRepository tideExtremeRepository,
            TideService tideService,
            LunarPhaseService lunarPhaseService,
            LocationRepository locationRepository,
            AuroraForecastResultRepository auroraForecastResultRepository,
            NlcClarityService nlcClarityService,
            RegionService regionService,
            TopicDailyLogRepository topicDailyLogRepository,
            DynamicSchedulerService dynamicSchedulerService,
            Clock clock) {
        this.readings = new TopicReadings(forecastEvaluationRepository, slotAtmosphereRepository,
                snowStateRepository, tideExtremeRepository, tideService, lunarPhaseService, locationRepository,
                auroraForecastResultRepository, nlcClarityService, regionService);
        this.topicDailyLogRepository = topicDailyLogRepository;
        this.dynamicSchedulerService = dynamicSchedulerService;
        this.clock = clock;
    }

    /** Registers the nightly log with the dynamic scheduler. */
    @PostConstruct
    void registerJob() {
        dynamicSchedulerService.registerJobTarget(JOB_KEY, this::runScheduled);
    }

    /**
     * Logs presence/intensity for every candidate topic, for yesterday on the UK civil calendar.
     *
     * <p>Each topic is evaluated independently and a failure is logged and stepped over rather than
     * aborting the run — one topic's read failing must not deny every other topic its night's row.
     */
    void runScheduled() {
        LocalDate yesterday = ForecastHorizon.today(clock).minusDays(1);
        // DUST and STORM_SURGE share one read, so they count as one logger here.
        boolean[] logged = {
            logDustAndStormSurge(yesterday),
            logInversion(yesterday),
            logMist(yesterday),
            logSnow(yesterday),
            logTides(yesterday),
            logAurora(yesterday),
            logNlc(yesterday)
        };
        int failed = 0;
        for (boolean ok : logged) {
            if (!ok) {
                failed++;
            }
        }
        LOG.info("Topic daily log complete for {}", yesterday);
        SchedulerFireOutcome.report(SchedulerFireOutcome.statusFor(failed, logged.length),
                (logged.length - failed) + " of " + logged.length + " topic groups logged for " + yesterday
                        + (failed > 0 ? " · " + failed + " failed" : ""));
    }

    /**
     * DUST and STORM_SURGE share one query — both columns are written on the same
     * {@code forecast_evaluation} rows, so reading them together halves the roster sweep.
     */
    private boolean logDustAndStormSurge(LocalDate date) {
        return guarded("DUST/STORM_SURGE", date, () -> {
            var night = readings.dustAndStormSurge(date);
            persist(TYPE_DUST, date, night.dust());
            persist(TYPE_STORM_SURGE, date, night.surge());
        });
    }

    /**
     * Sunrise rows only — an inversion "sea of clouds" is a dawn phenomenon, and a SUNSET row's
     * score is physically meaningless (see {@link InversionHotTopicStrategy}'s Javadoc) — and only
     * rows carrying a calculator measurement: {@code inversion_scored} true with a non-null score.
     * Claude's echo is never read, so a slot that never reached Claude counts exactly like one that
     * did. See the class javadoc for why this is a different topic type from the one logged before.
     */
    private boolean logInversion(LocalDate date) {
        return guarded("INVERSION", date, () -> persist(TYPE_INVERSION, date, readings.inversion(date)));
    }

    /**
     * Valley mist (valley-mist-plan M1b): SUNRISE and SUNSET rows (mist forming at dusk over a
     * river is a real evening shot, unlike a sea of cloud), and only rows carrying a calculator
     * measurement — {@code mist_scored} true with a non-null score and a stored band. An
     * unflagged ({@code mist_prone} false) site's row is scored with a null score and is not part of
     * this population. Present exactly when a row's stored band is {@code LIKELY}, the band the
     * hot topic fires on (never FOGBOUND, never POSSIBLE); intensity is the region's highest score.
     * A measured region with no LIKELY slot logs {@code present = false} — a measured absence, the
     * denominator a rate needs, the same shape {@code INVERSION_CALC} has — and a region with no
     * measurement that night logs nothing: unmeasured, never "no mist". The band is READ, never
     * re-derived from the score, and Claude's echo (which does not exist yet) is never consulted.
     */
    private boolean logMist(LocalDate date) {
        return guarded("MIST", date, () -> persist(TYPE_MIST, date, readings.mist(date)));
    }

    private boolean logSnow(LocalDate date) {
        return guarded("SNOW", date, () -> persist(TYPE_SNOW, date, readings.snow(date)));
    }

    /**
     * SPRING_TIDE and KING_TIDE, measured the same way {@link TideSizeIndex} measures them
     * roster-wide — the day's biggest high water at each coastal location against that location's
     * own spring/P95 thresholds — but grouped per region rather than unioned across the roster.
     * A roster with no coastal location logs nothing. The two-axis rule ("never OR the height test
     * into the king label") is documented on {@link TideTopicReader}.
     */
    private boolean logTides(LocalDate date) {
        return guarded("SPRING_TIDE/KING_TIDE", date, () -> readings.tides(date)
                .ifPresent(night -> persist(night.topicType(), date, night.byRegion())));
    }

    /**
     * Runs one topic group, logging and stepping over any failure so the other groups still log.
     *
     * @return {@code true} when the group completed, {@code false} when it threw
     */
    private boolean guarded(String label, LocalDate date, Runnable group) {
        try {
            group.run();
            return true;
        } catch (Exception e) {
            LOG.warn("Topic daily log: {} failed for {}: {}", label, date, e.getMessage());
            return false;
        }
    }

    /**
     * Only regions with a stored result for the night get a row — most nights carry none at all
     * (the table is written only on a manual admin trigger), and "no row" must read as unmeasured,
     * never as a false presence. The repository call already excludes {@code simulated} rows for
     * the same reason: an admin's fake-Kp test run must not log a false AURORA presence for a
     * night nothing real was ever measured on.
     */
    private boolean logAurora(LocalDate date) {
        return guarded("AURORA", date, () -> persist(TYPE_AURORA, date, readings.aurora(date)));
    }

    /**
     * Presence here means "yesterday fell within the NLC season window" — a deterministic,
     * unbiased fact available for any date — not an observed sighting; see the class Javadoc. The
     * season is not region-specific, so every region gets the same reading.
     */
    private boolean logNlc(LocalDate date) {
        return guarded("NLC", date, () -> persist(TYPE_NLC, date, readings.nlc(date)));
    }

    /**
     * Writes one row per region, skipping any key already stored.
     *
     * <p>The existence check and the insert are not one transaction, so a second job execution
     * racing this one (a scheduled fire overlapping an admin-triggered {@code triggerNow}, or a
     * restart mid-run) can still lose the check-then-act race and hit the table's unique
     * constraint. That failure is caught per row rather than left to propagate: an uncaught
     * {@link DataIntegrityViolationException} would abort this whole {@code Map}'s remaining
     * regions (and, for the combined DUST/STORM_SURGE call, silently drop STORM_SURGE too, since
     * it persists after DUST in the same try block) — for an append-only table with no backfill
     * path, that is a permanently missing night for every region after the one that collided.
     */
    private void persist(String topicType, LocalDate date, Map<Long, TopicReading> byRegion) {
        OffsetDateTime now = OffsetDateTime.now(clock);
        for (Map.Entry<Long, TopicReading> entry : byRegion.entrySet()) {
            Long regionId = entry.getKey();
            if (topicDailyLogRepository.existsByTopicTypeAndLogDateAndRegionId(topicType, date, regionId)) {
                continue;
            }
            TopicReading reading = entry.getValue();
            try {
                topicDailyLogRepository.save(TopicDailyLogEntity.builder()
                        .topicType(topicType)
                        .logDate(date)
                        .regionId(regionId)
                        .present(reading.present())
                        .intensity(reading.maxIntensity())
                        .landedOnWindow(reading.landedOnWindow())
                        .loggedAt(now)
                        .build());
            } catch (DataIntegrityViolationException e) {
                LOG.debug("Topic daily log: {} {} region {} already written by a concurrent run",
                        topicType, date, regionId);
            }
        }
    }
}
