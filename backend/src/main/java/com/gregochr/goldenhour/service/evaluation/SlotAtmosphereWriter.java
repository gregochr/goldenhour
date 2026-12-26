package com.gregochr.goldenhour.service.evaluation;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.SlotAtmosphereEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.AerosolData;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CoastalMistResult;
import com.gregochr.goldenhour.model.ComfortData;
import com.gregochr.goldenhour.model.InversionV2Result;
import com.gregochr.goldenhour.model.MistPotential;
import com.gregochr.goldenhour.model.StormSurgeBreakdown;
import com.gregochr.goldenhour.model.WeatherData;
import com.gregochr.goldenhour.repository.SlotAtmosphereRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;

/**
 * Writer for atmospheric readings ({@code slot_atmosphere}, V115) — the readings half of the
 * unified hot-topic read surface, counterpart to {@link ForecastScoreWriter} (the scores half).
 *
 * <p>⚠️ <b>This class and table were named {@code SurvivorAtmosphereWriter}/{@code
 * survivor_atmosphere} until V159 (2026-09-30).</b> Through 2026-09-29 a row was written only for a
 * candidate that survived weather triage and the Gate 4 stability gate ("survivor-by-construction"),
 * which is exactly the product rule the "record conditions for every place" change (Phase 1, owner
 * decision 2026-09-30) reversed: knowing there is dust, snow or a storm surge at a place is
 * interesting on its own terms (the "what is happening" question hot topics and the Coming up feed
 * answer), independent of whether the same place is forecast to be blocked (the separate "where is
 * worth going" question stars and verdicts answer). So "survivor" no longer described this table's
 * population, which is why V159 renamed it — see that migration's header comment.
 *
 * <p>⚠️ <b>{@link #write} is called from exactly ONE place: inside
 * {@link com.gregochr.goldenhour.service.ForecastService#fetchWeatherAndTriage
 * ForecastService.fetchWeatherAndTriage} itself</b> — immediately after the atmospheric data is
 * assembled and before that method's own triage checks. The first cut of this phase (commit
 * 9c01491f) instead called this writer from three separate call sites (the batch collector's
 * scheduled path, and both of {@code ForceSubmitBatchService}'s entry points); a Codex review
 * found two OTHER real callers of {@code fetchWeatherAndTriage} — the batch collector's own
 * {@code collectRegionFilteredBatches} and the synchronous engine's
 * the (since deleted) {@code ForecastCommandExecutor.runTriagePhase} — reached it and got no write at all. Moving the
 * call inside {@code fetchWeatherAndTriage} covers every present and future caller with one seam:
 * the scheduled batch collector, its admin region-filtered sibling, {@code ForceSubmitBatchService}
 * (JFDI and admin force-submit), {@code BatchRetryService}'s failed-request reconstruction, and the
 * synchronous engine, all in one place. See that method's own javadoc for exactly which
 * dispositions now carry a row and which still do not (a candidate that never had its weather
 * fetched this cycle — past date, unknown location, travel day, a collection-time error — still
 * writes nothing, because there is no reading to record). This class, {@link SlotAtmosphereRepository}
 * and {@link com.gregochr.goldenhour.entity.SlotAtmosphereEntity} were renamed from their
 * {@code Survivor*} originals in V159 (2026-09-30) — a mechanical rename, no behaviour change; see
 * that migration's header comment and the changelog entry for the full file list.
 *
 * <p><b>Which slots reach it, and which never do (owner decision 2026-10-02).</b> "Every place"
 * means every candidate slot whose weather the pipeline fetches through
 * {@code fetchWeatherAndTriage}, not every row in {@code locations}. A place outside the briefing
 * is never a candidate on the scheduled or region-filtered paths, so it is never recorded: a
 * WILDLIFE-only place, a BLUEBELL-only place out of season (both decided by
 * {@code BriefingService.isColourLocation}), an unregioned location, and a disabled one. This is deliberate, not a gap
 * to close — every topic reading these rows is shown per region, so a hide's reading would change
 * nothing a reader sees. The one wrinkle this had is closed (2026-10-02): the hand-started
 * {@code POST /api/forecast/run} and {@code ForceSubmitBatchService.forceSubmit} used to apply no
 * location-type filter, so a place named there was recorded whatever its type. Both now keep only
 * sky subjects ({@code LocationEntity.hasColourTypes()}) before any fetch — the executor's
 * {@code resolveLocations} for the former, {@code ForceSubmitBatchService.enabledSkyLocations} for
 * the latter — so a hide, a wood or a bluebell wood named there never reaches
 * {@code fetchWeatherAndTriage} and is not recorded.
 *
 * <p><b>Why submission time, not result time.</b> The atmospheric readings (aerosol, surge,
 * snow, humidity) live on the {@link AtmosphericData} computed at collection/submission and are
 * rendered into the Claude prompt text — they are NOT carried across the async Anthropic batch
 * boundary, so by the time the eval returns they are gone (only the score-shaped signals survive,
 * via {@link ForecastScoreWriter}). This writer therefore captures them where they still exist:
 * when a candidate's weather is fetched, before any triage verdict or Gate 4 decision is applied.
 *
 * <p><b>Upsert.</b> Rows are UPSERTed against {@code (location_id, evaluation_date, event_type)} —
 * latest submission wins, so intraday re-runs and sync re-evaluations overwrite the same key,
 * matching {@code forecast_score} / {@code cached_evaluation} semantics. A later triage or
 * stability-skip decision for the same key does not retract an already-written row — this surface
 * carries no retraction of any kind, matching {@link com.gregochr.goldenhour.service.SlotSignalReader}'s
 * own rule.
 *
 * <p><b>Failure isolation.</b> Runs in its own {@link Propagation#REQUIRES_NEW} transaction so a
 * write failure rolls back only this write — never the fetch/triage in progress. The one call site
 * additionally wraps the call so a thrown exception is logged and {@code fetchWeatherAndTriage}
 * proceeds to its triage checks regardless.
 *
 * <p><b>Retention.</b> This writer never prunes; rows older than 180 days by slot date are deleted
 * nightly by {@code SlotAtmosphereCleanupJob} (owner decision 2026-10-02).
 *
 * <p><b>Feature flag.</b> {@code photocast.slot-atmosphere.write} (default {@code true}).
 * Flag off = no rows written; the additive-table rollback path, no redeploy. There is deliberately
 * no separate flag gating "every candidate" vs "survivors only" — owner decision 2026-09-30 is that
 * every place is recorded from the first deploy, with no staged rollout. ⚠️ <b>The key itself was
 * renamed from {@code photocast.survivor-atmosphere.write} in V159 (2026-09-30).</b> For the rest
 * of that day the old key was also read as a legacy alias, winning when a deployment's config still
 * set it; production carries no config file or environment variable for either key, so that alias
 * is dropped from this change on — {@code photocast.slot-atmosphere.write} is read alone.
 */
@Component
public class SlotAtmosphereWriter {

    private final SlotAtmosphereRepository repository;
    private final Clock clock;
    private final boolean writeEnabled;

    /**
     * Constructs the writer.
     *
     * @param repository   the slot-atmosphere repository (V115)
     * @param clock        injectable clock for {@code evaluated_at = now()}
     * @param writeEnabled {@code photocast.slot-atmosphere.write} (default true); when false the
     *                     writer is a no-op, the additive-table rollback
     */
    public SlotAtmosphereWriter(SlotAtmosphereRepository repository, Clock clock,
            @Value("${photocast.slot-atmosphere.write:true}") boolean writeEnabled) {
        this.repository = repository;
        this.clock = clock;
        this.writeEnabled = writeEnabled;
    }

    /**
     * Upserts the candidate's atmospheric readings for {@code (location, date, eventType)}. No-op
     * when the flag is off or the event is {@code HOURLY} (wildlife comfort, never colour-evaluated).
     *
     * <p>Called for every candidate whose weather was fetched this cycle, whatever the triage
     * verdict or Gate 4 stability decision that follows — see the class javadoc's "record
     * conditions for every place" note. This has not been restricted to candidates that survived
     * triage and gating since Phase 1 (2026-09-30); the table and this class carried the old
     * {@code Survivor*} name for the rest of that day, until V159 renamed both.
     *
     * @param location  the candidate location (must have an id)
     * @param date      the forecast date
     * @param eventType SUNRISE or SUNSET
     * @param data      the atmospheric snapshot to capture
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void write(LocationEntity location, LocalDate date, TargetType eventType,
            AtmosphericData data) {
        if (!writeEnabled) {
            return;
        }
        if (eventType == TargetType.HOURLY) {
            return;
        }
        if (data == null) {
            return;
        }

        SlotAtmosphereEntity row = repository
                .findByLocationIdAndEvaluationDateAndEventType(location.getId(), date, eventType)
                .orElseGet(SlotAtmosphereEntity::new);
        row.setLocation(location);
        row.setEvaluationDate(date);
        row.setEventType(eventType);

        applyAerosol(row, data.aerosol());
        applySurge(row, data.surge());
        applyWeather(row, data.weather());
        applyComfort(row, data.comfort());
        applyInversion(row, data.inversionScore(), data.inversionV2());
        applyValleyMist(row, data.mistScore(), data.mistPotential());
        applyCoastalMist(row, data.coastalMist());
        row.setEvaluatedAt(Instant.now(clock));
        repository.save(row);
    }

    /** Aerosol columns; an absent reading leaves the earlier values. */
    private static void applyAerosol(SlotAtmosphereEntity row, AerosolData aerosol) {
        if (aerosol == null) {
            return;
        }
        row.setAerosolOpticalDepth(aerosol.aerosolOpticalDepth());
        row.setDust(aerosol.dustUgm3());
        row.setPm25(aerosol.pm25());
    }

    /** Storm surge columns; an absent breakdown clears them (unlike aerosol, weather and comfort). */
    private static void applySurge(SlotAtmosphereEntity row, StormSurgeBreakdown surge) {
        if (surge == null) {
            row.setSurgeRiskLevel(null);
            row.setSurgeTotalMetres(null);
            row.setSurgeWindSpeedMs(null);
            row.setSurgeWindDirectionDegrees(null);
            return;
        }
        row.setSurgeRiskLevel(surge.riskLevel().name());
        row.setSurgeTotalMetres(surge.totalSurgeMetres());
        row.setSurgeWindSpeedMs(surge.windSpeedMs());
        row.setSurgeWindDirectionDegrees(surge.windDirectionDegrees());
    }

    /** Snow, freezing level and humidity; an absent reading leaves the earlier values. */
    private static void applyWeather(SlotAtmosphereEntity row, WeatherData weather) {
        if (weather == null) {
            return;
        }
        row.setSnowDepthMetres(weather.snowDepthMetres());
        row.setFreezingLevelMetres(weather.freezingLevelMetres());
        row.setHumidity(weather.humidityPercent());
    }

    /** The 2 m air temperature; an absent reading leaves the earlier value. */
    private static void applyComfort(SlotAtmosphereEntity row, ComfortData comfort) {
        if (comfort == null) {
            return;
        }
        // 2 m air temperature lives on comfort, not weather; gates the sub-zero frost wording of
        // the SNOW_MIST topic (the mist itself is the valley mist band, not humidity).
        row.setTemperatureCelsius(comfort.temperatureCelsius());
    }

    /** Cloud inversion score and V2 evidence; written on every write, null included. */
    private static void applyInversion(SlotAtmosphereEntity row, Double inversionScore, InversionV2Result v2) {
        // Cloud inversion likelihood (V158, Phase 2 of "record conditions for every place"):
        // ForecastDataAugmentor.augmentWithInversionScore already ran InversionScoreCalculator for
        // every inversion-eligible candidate before this write, so data.inversionScore() is already
        // populated here exactly like every other reading on this row — null for an ineligible
        // location OR for an eligible one the calculator itself could not score (missing weather
        // inputs), whatever the triage verdict or Gate 4 decision that follows turns out to be.
        // inversionScored is set true unconditionally, WITH a score and WITH a null one alike: this
        // write ran the eligibility check this cycle, so a null score here is an authoritative
        // answer, not an absent one — see SlotAtmosphereEntity.inversionScored's own javadoc for
        // why a reader must not treat this null the same as a pre-column row's null (round 4, a
        // Codex P1 against round 3's own unify-onto-one-rule fix).
        row.setInversionScore(inversionScore);
        row.setInversionScored(true);
        // V2 inversion evidence (V202): the old score and v2's raw score, written on EVERY write and null
        // when v2 did not compute, so a cleared valley floor or a switched-off v2 leaves no stale value.
        boolean v2Scored = v2 != null && v2.v2Raw() != null;
        row.setInversionScoreV1(v2Scored ? v2.v1Score() : null);
        row.setInversionScoreV2Raw(v2Scored ? v2.v2Raw() : null);
    }

    /** Valley mist score and band; written on every write, null included. */
    private static void applyValleyMist(SlotAtmosphereEntity row, Double mistScore, MistPotential mistPotential) {
        // Valley mist (V185, valley-mist-plan M1a): the identical rule. augmentWithValleyMist ran
        // ValleyMistCalculator for a mist_prone site before this write, so data.mistScore() is
        // populated for a flagged site the calculator could score and null for an unflagged one or
        // one it could not. mistScored is true on EVERY write, with a score and with a null one:
        // a fresh null is an authoritative answer, not an absent one (a row from before V185 is
        // the only mist_scored = false).
        row.setMistScore(mistScore);
        row.setMistScored(true);
        row.setMistPotential(mistPotential == null ? null : mistPotential.name());
    }

    /** Coastal mist band and its two readings; written on every write, null included. */
    private static void applyCoastalMist(SlotAtmosphereEntity row, CoastalMistResult coastalMist) {
        // Coastal mist (coastal-mist-plan Phase 1): written on EVERY write. The carrier is non-null only when
        // the check ran (switch on, coastal, not mist_prone), so a switched-off or inland write leaves a null
        // band and coastal_mist_scored = false and no stale value from an earlier write survives.
        row.setCoastalMistBand(coastalMist == null ? null : coastalMist.band().name());
        row.setCoastalMistScored(coastalMist != null);
        // V211 (Phase 2): the two readings the Sea mist hot topic gates on, also written on every write.
        row.setCoastalMistLowCloudPct(coastalMist == null ? null : coastalMist.lowCloudPct());
        row.setCoastalMistPrecipMm(coastalMist == null ? null : coastalMist.precipitationMm());
    }
}
