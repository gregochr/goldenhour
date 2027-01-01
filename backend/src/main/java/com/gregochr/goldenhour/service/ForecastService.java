package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.AppBuild;
import com.gregochr.goldenhour.config.LowCloudBlendProperties;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.BatchState;
import com.gregochr.goldenhour.entity.CloudApproachDetails;
import com.gregochr.goldenhour.entity.DirectionalCloudDetails;
import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.InversionDetails;
import com.gregochr.goldenhour.entity.StormSurgeDetails;
import com.gregochr.goldenhour.entity.TideDetails;
import com.gregochr.goldenhour.entity.TriageDetails;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LowCloudBlendDetails;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.exception.WeatherDataFetchException;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.model.InversionProfile;
import com.gregochr.goldenhour.model.InversionV2Result;
import com.gregochr.goldenhour.model.ForecastRequest;
import com.gregochr.goldenhour.model.LocationTaskEvent;
import com.gregochr.goldenhour.model.LocationTaskState;
import com.gregochr.goldenhour.model.LowCloudBlendRecord;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.model.SunsetEvaluation;
import com.gregochr.goldenhour.model.TriageReason;
import com.gregochr.goldenhour.model.TriageResult;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import com.gregochr.goldenhour.repository.ForecastEvaluationRepository;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * Fetches and triages a single location/date/target for the batch pipeline, and owns the
 * {@code forecast_evaluation} row lifecycle that pipeline uses.
 *
 * <p>The batch collectors ({@code ForecastTaskCollector}, {@code ForceSubmitBatchService},
 * {@code BatchRetryService}) call {@link #fetchWeatherAndTriage} to assemble the atmospheric data and
 * apply the weather triage heuristic, {@link #persistPendingEvaluation} to write the {@code PENDING}
 * row the batch result later scores in place, and {@link #markAbandoned} to close a superseded row.
 * The synchronous per-slot engine that used to evaluate and notify from here was retired in
 * 2026-10 (see {@code docs/engineering/sync-engine-retirement-plan.md}).
 */
@Service
public class ForecastService {

    private static final Logger LOG = LoggerFactory.getLogger(ForecastService.class);

    /** Longest task error message published to the progress panel (the full text stays in the log). */
    static final int PANEL_MESSAGE_LIMIT = 200;

    /** Marks a published message that was cut to {@link #PANEL_MESSAGE_LIMIT}. */
    private static final String ELLIPSIS = "...";

    private final SolarService solarService;
    private final OpenMeteoService openMeteoService;
    private final ForecastDataAugmentor augmentor;
    private final ForecastEvaluationRepository repository;
    private final ApplicationEventPublisher eventPublisher;
    private final WeatherTriageEvaluator weatherTriageEvaluator;
    private final com.gregochr.goldenhour.service.evaluation.SlotAtmosphereWriter
            slotAtmosphereWriter;
    private final Clock clock;
    private final AppBuild appBuild;
    private final LowCloudBlendStep lowCloudBlendStep;

    /**
     * Constructs a {@code ForecastService} with all required dependencies.
     *
     * @param solarService            calculates solar event times
     * @param openMeteoService        retrieves Open-Meteo forecast data
     * @param augmentor               enriches atmospheric data with directional cloud and tide information
     * @param repository              persists forecast evaluation results
     * @param eventPublisher          publishes location task state transition events
     * @param weatherTriageEvaluator  heuristic triage evaluator for skipping unsuitable conditions
     * @param slotAtmosphereWriter    records atmospheric readings for every candidate whose
     *                                weather is fetched — called from inside
     *                                {@link #fetchWeatherAndTriage}, the one seam every caller
     *                                of this service shares
     * @param clock                   supplies "today" for the {@code daysAhead} horizon, resolved in
     *                                {@code Europe/London} by {@link ForecastHorizon}
     * @param appBuild                the running build, stamped on every row that gets a rating or a
     *                                triage reason (V182)
     * @param lowCloudBlendStep       records what the low-cloud blend said about a slot and, where its
     *                                day's setting says so, uses it
     */
    public ForecastService(SolarService solarService, OpenMeteoService openMeteoService,
            ForecastDataAugmentor augmentor,
            ForecastEvaluationRepository repository,
            ApplicationEventPublisher eventPublisher, WeatherTriageEvaluator weatherTriageEvaluator,
            com.gregochr.goldenhour.service.evaluation.SlotAtmosphereWriter
                    slotAtmosphereWriter,
            Clock clock, AppBuild appBuild, LowCloudBlendStep lowCloudBlendStep) {
        this.solarService = solarService;
        this.openMeteoService = openMeteoService;
        this.augmentor = augmentor;
        this.repository = repository;
        this.eventPublisher = eventPublisher;
        this.weatherTriageEvaluator = weatherTriageEvaluator;
        this.slotAtmosphereWriter = slotAtmosphereWriter;
        this.clock = clock;
        this.appBuild = appBuild;
        this.lowCloudBlendStep = lowCloudBlendStep;
    }

    /**
     * Fetches weather data and applies heuristic triage for a single location/date/targetType.
     *
     * <p>If triage determines conditions are unsuitable, a canned entity (rating=1) is persisted
     * and the result is marked as triaged. Otherwise, the atmospheric data is returned ready for
     * Claude evaluation. Every call records the candidate's atmospheric readings to
     * {@code slot_atmosphere} before the triage check runs — see the {@link PrefetchedInputs}
     * form's javadoc for why this is the one shared seam.
     *
     * @param location              the location entity
     * @param date                  the forecast date
     * @param targetType            SUNRISE or SUNSET
     * @param tideTypes             tide preferences
     * @param model                 evaluation model
     * @param jobRun                parent job run for metrics
     * @return the pre-evaluation result
     */
    public ForecastPreEvalResult fetchWeatherAndTriage(LocationEntity location,
            LocalDate date, TargetType targetType, Set<TideType> tideTypes,
            EvaluationModel model, JobRunEntity jobRun) {
        return fetchWeatherAndTriage(location, date, targetType, tideTypes, model,
                jobRun, PrefetchedInputs.NONE);
    }

    /**
     * Loads one tide snapshot for a batch of candidates, to pass to
     * {@code fetchWeatherAndTriage} in a {@link PrefetchedInputs} so their tide facts come from memory,
     * not one read each.
     *
     * @param locations the candidates' locations (inland ones are skipped)
     * @param dates     the candidates' dates
     * @return the snapshot
     */
    public TideExtremeSnapshot tideSnapshotFor(java.util.Collection<LocationEntity> locations,
            java.util.Collection<LocalDate> dates) {
        return augmentor.tideSnapshotFor(locations, dates);
    }

    /**
     * Whether the v2 inversion score is switched on ({@code photocast.inversion.v2.enabled}). The batch
     * collector skips its valley profile prefetch when this is false.
     *
     * @return true when v2 drives the stored inversion score for sites with a valley floor
     */
    public boolean inversionV2Enabled() {
        return augmentor.inversionV2Enabled();
    }

    /**
     * Fetches weather data and applies triage heuristics, optionally using pre-fetched data.
     *
     * <p>⚠️ <b>The one seam every caller of this method shares — the record-conditions-for-
     * every-place write.</b> Immediately after the atmospheric data is fully assembled and before
     * the triage check below, this method calls {@code SlotAtmosphereWriter.write} for the
     * candidate — whatever the triage verdict or any later Gate 4 decision turns out to be. This
     * method already persists a {@code forecast_evaluation} row as a side effect on the triage
     * branches (a fact CLAUDE.md records), so adding the readings write at the same point costs
     * no new call site and reaches every present and future caller in one place: the batch
     * collector's {@code collectScheduledBatches} and {@code collectRegionFilteredBatches},
     * {@code ForceSubmitBatchService}'s JFDI and admin force-submit, {@code BatchRetryService}'s
     * failed-request reconstruction. Isolated in its own try/catch so a carrier write failure
     * never aborts the fetch/triage this method exists to perform.
     *
     * @param location          the location entity
     * @param date              the target date
     * @param targetType        SUNRISE or SUNSET
     * @param tideTypes         tide preferences for the location
     * @param model             evaluation model to use
     * @param jobRun            parent job run for metrics
     * @param prefetched        the collection-scoped prefetched inputs; {@link PrefetchedInputs#NONE} when no
     *                          prefetch ran (see its javadoc for what each component's null means)
     * @return the pre-evaluation result
     */
    public ForecastPreEvalResult fetchWeatherAndTriage(LocationEntity location,
            LocalDate date, TargetType targetType, Set<TideType> tideTypes,
            EvaluationModel model, JobRunEntity jobRun, PrefetchedInputs prefetched) {
        PreEvalSlot slot = openSlot(location, date, targetType, tideTypes, model, jobRun);
        Assembled assembled = assemble(slot, prefetched);
        return triage(slot, assembled.azimuth(), assembled.data(), assembled.response());
    }

    /**
     * As {@link #fetchWeatherAndTriage}, for a retried slot whose first request used the low-cloud
     * blend (low-cloud-blend-rescue-plan.md §4, low-cloud-blend-all-days-plan.md §3). It is retried
     * only where that cannot stand it down for lack of the blend; otherwise nothing is triaged and no
     * row is saved, though the slot's readings are still recorded.
     *
     * <p>Today or tomorrow: the blend must be there, with any rescue it calls for applied. Two or three
     * days ahead: a slot with no blend now is triaged on today's number, unless that number would stand
     * it down on low cloud. Where the blend answers, triage answers as usual. A prefetched read with no
     * directional reading (a partly failed cloud pre-fetch) is dropped and the slot read once on demand;
     * with none there either, the slot is left alone, never rated without it.
     *
     * @param location   the location entity
     * @param date       the target date
     * @param targetType SUNRISE or SUNSET
     * @param tideTypes  tide preferences for the location
     * @param model      evaluation model to use
     * @param prefetched the retry's prefetched inputs, with the four-model cloud cache, or
     *                   {@link PrefetchedInputs#NONE} to read on demand, with no blend
     * @return the pre-evaluation result, or empty when the slot must be left as it was
     */
    public Optional<ForecastPreEvalResult> fetchWeatherAndTriageRescued(LocationEntity location,
            LocalDate date, TargetType targetType, Set<TideType> tideTypes,
            EvaluationModel model, PrefetchedInputs prefetched) {
        PreEvalSlot slot = openSlot(location, date, targetType, tideTypes, model, null);
        Assembled assembled = assemble(slot, prefetched);
        if (LowCloudBlendProperties.isFurtherAhead(slot.daysAhead()) && assembled.data().directionalCloud() == null) {
            assembled = readAgainOnDemand(slot, prefetched);
        }
        if (assembled == null || !retryAnswered(assembled.data(), slot.daysAhead())) {
            return Optional.empty();
        }
        return Optional.of(triage(slot, assembled.azimuth(), assembled.data(), assembled.response()));
    }

    /**
     * The one on-demand read of a further-ahead retried slot whose prefetched read had no directional
     * reading.
     *
     * @return the read, or {@code null} when the first read was already on demand, this one fails or it
     *         has no directional reading either
     */
    private Assembled readAgainOnDemand(PreEvalSlot slot, PrefetchedInputs first) {
        if (PrefetchedInputs.NONE.equals(first)) {
            return null;
        }
        try {
            Assembled again = assemble(slot, PrefetchedInputs.NONE);
            return again.data().directionalCloud() == null ? null : again;
        } catch (WeatherDataFetchException e) {
            // Caught so that the caller does not try the on-demand read a second time.
            LOG.warn("On-demand re-read of {} failed: {}", slot.taskKey(), e.getMessage());
            return null;
        }
    }

    /** Whether a retried slot that used the blend may be triaged on what has now been read. */
    private boolean retryAnswered(AtmosphericData data, int daysAhead) {
        if (LowCloudBlendProperties.isFurtherAhead(daysAhead)) {
            return usedBlend(data) || !weatherTriageEvaluator.refusesLowCloud(data, daysAhead);
        }
        LowCloudBlendRecord blend = data.lowCloudBlend();
        if (blend == null || blend.blendSolarLowCloud() == null) {
            return false;
        }
        return !Boolean.TRUE.equals(blend.rescue()) || usedBlend(data);
    }

    /** {@link LowCloudBlendRecord#usedBlend} for data that has been through the blend step. */
    private static boolean usedBlend(AtmosphericData data) {
        LowCloudBlendRecord blend = data.lowCloudBlend();
        return blend != null && LowCloudBlendRecord.usedBlend(blend.used(), blend.rescue(),
                data.directionalCloud().solarLowCloudPercent(), blend.metSolarLowCloud());
    }

    /** Fetches and assembles the slot's data, records its readings and applies the blend step. */
    private Assembled assemble(PreEvalSlot slot, PrefetchedInputs prefetched) {
        WeatherExtractionResult extraction = fetchWeather(slot, prefetched.weather());
        int azimuth = slot.targetType() == TargetType.SUNRISE
                ? solarService.sunriseAzimuthDeg(slot.lat(), slot.lon(), slot.date())
                : solarService.sunsetAzimuthDeg(slot.lat(), slot.lon(), slot.date());
        // Read once: the cloud approach and the blend's upwind point must agree on "now".
        LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC);
        ForecastDataAugmentor.SolarPoint sunPoint = new ForecastDataAugmentor.SolarPoint(
                slot.lat(), slot.lon(), azimuth, slot.eventTime());
        AtmosphericData augmented = augment(slot, sunPoint, now, extraction, prefetched);
        recordReading(slot, augmented);
        AtmosphericData data = lowCloudBlendStep.apply(augmented, slot.location(), slot.daysAhead(),
                sunPoint, now, prefetched.cloudCache());
        return new Assembled(azimuth, data, extraction.forecastResponse());
    }

    /** One slot's assembled data, with the solar azimuth and the forecast response behind it. */
    private record Assembled(int azimuth, AtmosphericData data, OpenMeteoForecastResponse response) {
    }

    /** Computes the per-call context once: horizon, task key, run id and the solar event time. */
    private PreEvalSlot openSlot(LocationEntity location, LocalDate date, TargetType targetType,
            Set<TideType> tideTypes, EvaluationModel model, JobRunEntity jobRun) {
        double lat = location.getLat();
        double lon = location.getLon();
        int daysAhead = ForecastHorizon.daysAhead(date, clock);
        String taskKey = location.getName() + "|" + date + "|" + targetType;
        Long runId = jobRun != null ? jobRun.getId() : null;
        LocalDateTime eventTime = targetType == TargetType.SUNRISE
                ? solarService.sunriseUtc(lat, lon, date)
                : solarService.sunsetUtc(lat, lon, date);
        return new PreEvalSlot(location, date, targetType, tideTypes, model, jobRun, runId, taskKey,
                eventTime, daysAhead);
    }

    /**
     * Fetches the slot's weather (from the prefetched map when one was supplied, otherwise one API
     * call) and publishes {@code FETCHING_WEATHER}; a failed or null result publishes {@code FAILED}
     * and throws {@link WeatherDataFetchException}.
     */
    private WeatherExtractionResult fetchWeather(PreEvalSlot slot,
            Map<String, WeatherExtractionResult> prefetchedWeather) {
        LocationEntity location = slot.location();
        String locationName = location.getName();
        TargetType targetType = slot.targetType();
        ForecastRequest request = new ForecastRequest(slot.lat(), slot.lon(), locationName, slot.date(),
                targetType);

        // Fetch weather data (from cache if available, otherwise individual API call)
        publishEvent(slot, LocationTaskState.FETCHING_WEATHER);
        WeatherExtractionResult extraction;
        try {
            if (prefetchedWeather != null) {
                extraction = openMeteoService.getAtmosphericDataFromCache(
                        request, slot.eventTime(), prefetchedWeather);
                if (extraction == null) {
                    throw new RuntimeException(
                            "Weather data could not be fetched.");
                }
            } else {
                extraction = openMeteoService.getAtmosphericDataWithResponse(
                        request, slot.eventTime(), slot.jobRun());
            }
        } catch (Exception e) {
            String msg = "Weather data fetch failed for " + locationName + " " + targetType
                    + ": " + e.getMessage();
            LOG.error(msg);
            publishEvent(slot, LocationTaskState.FAILED, truncateForPanel(msg), "FETCHING_WEATHER");
            throw new WeatherDataFetchException(msg, locationName, targetType.name(), e);
        }

        if (extraction.atmosphericData() == null) {
            String msg = "Weather service returned null for " + locationName + " " + targetType;
            LOG.error(msg);
            publishEvent(slot, LocationTaskState.FAILED, msg, "FETCHING_WEATHER");
            throw new WeatherDataFetchException(msg, locationName, targetType.name(), null);
        }
        return extraction;
    }

    /** Layers cloud, tide, orientation, surge, inversion and mist conditions onto the base data. */
    private AtmosphericData augment(PreEvalSlot slot, ForecastDataAugmentor.SolarPoint sunPoint,
            LocalDateTime now, WeatherExtractionResult extraction, PrefetchedInputs prefetched) {
        LocationEntity location = slot.location();
        double lat = slot.lat();
        double lon = slot.lon();
        Long locationId = location.getId();
        LocalDateTime eventTime = slot.eventTime();
        JobRunEntity jobRun = slot.jobRun();
        CloudPointCache cloudCache = prefetched.cloudCache();

        // Augment with directional cloud and cloud approach
        publishEvent(slot, LocationTaskState.FETCHING_CLOUD);
        AtmosphericData withDirectional = augmentor.augmentWithDirectionalCloud(
                extraction.atmosphericData(), lat, lon, sunPoint.solarAzimuth(), eventTime, jobRun, cloudCache);
        AtmosphericData withApproach = augmentor.augmentWithCloudApproach(
                withDirectional, sunPoint, now, jobRun, cloudCache);

        // Augment with tide data (skip state transition for non-coastal locations)
        Set<TideType> tideTypes = slot.tideTypes();
        if (tideTypes != null && !tideTypes.isEmpty()) {
            publishEvent(slot, LocationTaskState.FETCHING_TIDES);
        }
        AtmosphericData withTide = augmentor.augmentWithTideData(
                withApproach,
                new ForecastDataAugmentor.TideSlot(locationId, eventTime, lat, lon, slot.targetType()),
                tideTypes, prefetched.tideSnapshot());
        AtmosphericData withOrientation = augmentor.augmentWithLocationOrientation(
                withTide, location.getSolarEventType());
        AtmosphericData withSurge = augmentor.augmentWithStormSurge(
                withOrientation, location.toCoastalParameters(), locationId, location.getName(),
                extraction.forecastResponse());
        AtmosphericData withInversion = augmentor.augmentWithInversionScore(
                withInversionProfile(withSurge, location, eventTime, slot.targetType(),
                        prefetched.inversionProfiles()),
                location.getElevationMetres(), location.isOverlooksWater());
        // Valley mist (V185, valley-mist-plan M1a): scored for a mist_prone site only, here and
        // before the readings write and the triage check below, exactly like the inversion score
        // above — so a stood-down candidate still records it (the two-question rule).
        AtmosphericData withMist = augmentor.augmentWithValleyMist(
                withInversion, location.isMistProne());
        // Coastal mist (coastal-mist-plan Phase 1): a coastal (tide types) non-mist_prone site only,
        // gated on the LOCATION, never data.tide(). Here for the same reason as the valley mist above: before
        // the readings write and triage, so a stood-down candidate still records it.
        return augmentor.augmentWithCoastalMist(withMist, location, slot.date());
    }

    /**
     * Records conditions for every place whose weather was fetched — the ONE seam every
     * caller of fetchWeatherAndTriage shares (the batch collector's scheduled AND
     * region-filtered paths, ForceSubmitBatchService's JFDI and force-submit,
     * BatchRetryService's reconstruction), so every present and future caller is
     * covered by one write rather than one write per call site. Runs before either
     * triage check, so a triaged-out or later-Gate-4-skipped candidate still gets its
     * reading — the two-question rule (see SlotAtmosphereWriter's own javadoc) requires
     * it regardless of what the caller goes on to decide about the verdict. Isolated so a
     * carrier write failure never aborts the fetch/triage.
     */
    private void recordReading(PreEvalSlot slot, AtmosphericData forecastData) {
        try {
            slotAtmosphereWriter.write(slot.location(), slot.date(), slot.targetType(), forecastData);
        } catch (Exception e) {
            LOG.error("slot_atmosphere write FAILED for {} {} {}; fetch/triage proceeds: {}",
                    slot.location().getName(), slot.date(), slot.targetType(), e.getMessage(), e);
        }
    }

    /** Applies the weather triage heuristic: a stand-down is saved and published, then the result returned. */
    private ForecastPreEvalResult triage(PreEvalSlot slot, int azimuth, AtmosphericData forecastData,
            OpenMeteoForecastResponse forecastResponse) {
        LocationEntity location = slot.location();
        Optional<TriageResult> triageResult =
                weatherTriageEvaluator.evaluate(forecastData, slot.daysAhead());
        if (triageResult.isPresent()) {
            TriageResult tr = triageResult.get();
            String reason = tr.reason();
            SunsetEvaluation emptyEval = new SunsetEvaluation(null, null, null, null);
            ForecastEvaluationEntity entity = buildEntity(slot, azimuth, forecastData, emptyEval);
            standDown(entity, tr.triageReason(), reason);
            repository.save(entity);
            publishEvent(slot, LocationTaskState.TRIAGED);
            LOG.info("Forecast triaged: {} {} {} (T+{}) — {}", location.getName(), slot.targetType(),
                    slot.date(), slot.daysAhead(), reason);
            return new ForecastPreEvalResult(true, reason, tr.triageReason(), forecastData,
                    location, slot.date(), slot.targetType(), slot.eventTime(), azimuth, slot.daysAhead(),
                    slot.model(), slot.tideTypes(), slot.taskKey(), forecastResponse);
        }

        return new ForecastPreEvalResult(false, null, forecastData, location, slot.date(),
                slot.targetType(), slot.eventTime(), azimuth, slot.daysAhead(), slot.model(),
                slot.tideTypes(), slot.taskKey(), forecastResponse);
    }

    /**
     * Attaches the slot's v2 inversion valley profile, when the location has one to attach.
     *
     * <p>Runs in its own try/catch, outside the weather fetch: whatever goes wrong here the slot is returned
     * unchanged (so scored by the old calculator) and mist is untouched.
     */
    private AtmosphericData withInversionProfile(AtmosphericData base, LocationEntity location,
            LocalDateTime eventTime, TargetType targetType, Map<Long, InversionProfile> inversionProfiles) {
        try {
            if (!InversionProfileEligibility.isEligible(location) || !augmentor.inversionV2Enabled()) {
                return base;
            }
            InversionProfile profile = inversionProfiles != null
                    ? inversionProfiles.get(location.getId())
                    : openMeteoService.fetchInversionProfileOnDemand(location);
            if (profile == null) {
                return base;
            }
            InversionProfile slice = profile.sliceForEvent(eventTime, targetType);
            return slice == null ? base : base.withInversionV2(InversionV2Result.ofProfile(slice));
        } catch (Exception e) {
            LOG.warn("Inversion v2 profile unavailable for {} {} {}, scoring without it: {}",
                    location.getName(), eventTime.toLocalDate(), targetType, e.getMessage());
            return base;
        }
    }

    /**
     * Persists a {@code PENDING} placeholder row for a slot about to be submitted to the batch
     * API (prompted-row persistence plan, R4).
     *
     * <p>The row is the durable carrier of the 66-field forecast snapshot used to build the
     * prompt — unavailable at result time and lost on restart otherwise. {@code
     * ForecastResultHandler} scores it in place by primary key when the batch result lands (R5),
     * or the abandonment sweep closes it out {@code ABANDONED} if the batch never resolves (R7).
     * Invisible to every serve path while {@code PENDING} (R1) — see the two exclusions on
     * {@link com.gregochr.goldenhour.repository.ForecastEvaluationRepository}.
     *
     * <p>Scope is the {@code fc-} sky lane only (R8) — callers are the sky-lane batch task
     * construction seams (scheduled, region-filtered admin, JFDI, force-submit, retry). Woodland
     * tasks do not call this.
     *
     * @param preEval the pre-evaluation result about to be submitted for Claude evaluation
     * @return the persisted row's primary key, embedded in the batch custom_id (R3)
     */
    public Long persistPendingEvaluation(ForecastPreEvalResult preEval) {
        SunsetEvaluation emptyEval = new SunsetEvaluation(null, null, null, null);
        PreEvalSlot slot = new PreEvalSlot(preEval.location(), preEval.date(), preEval.targetType(),
                preEval.tideTypes(), preEval.model(), null, null, preEval.taskKey(), preEval.eventTime(),
                preEval.daysAhead());
        ForecastEvaluationEntity entity = buildEntity(slot, preEval.azimuth(), preEval.atmosphericData(),
                emptyEval);
        entity.setBatchState(BatchState.PENDING);
        return repository.save(entity).getId();
    }

    /**
     * Stamps a {@code PENDING} row {@code ABANDONED} (prompted-row persistence plan, R6).
     *
     * <p>Used when a retry re-fetches weather and inserts a fresh pending row for the same slot:
     * the precursor's snapshot is stale (the retry's prompt was built from different weather), so
     * a rating must never be stapled onto it. A no-op if the row is no longer {@code PENDING}
     * (already scored or already abandoned) or no longer exists.
     *
     * @param rowId the precursor row's primary key
     */
    public void markAbandoned(Long rowId) {
        repository.findById(rowId).ifPresent(row -> {
            if (row.getBatchState() == BatchState.PENDING) {
                row.setBatchState(BatchState.ABANDONED);
                repository.save(row);
            }
        });
    }

    /**
     * Caps a task error message at {@link #PANEL_MESSAGE_LIMIT} characters before it is published,
     * because it can carry a raw exception message (an HTTP client's can run to hundreds of
     * characters). The full message stays in the server log.
     *
     * @param message the full message
     * @return the message, shortened with a trailing ellipsis if it was over the limit
     */
    static String truncateForPanel(String message) {
        if (message == null || message.length() <= PANEL_MESSAGE_LIMIT) {
            return message;
        }
        return message.substring(0, PANEL_MESSAGE_LIMIT - ELLIPSIS.length()) + ELLIPSIS;
    }

    /**
     * Publishes a per-location progress event for a task that has not failed.
     *
     * @param slot  the slot the task is forecasting; its run id {@code null} suppresses the event
     * @param state the state the task has just entered
     */
    private void publishEvent(PreEvalSlot slot, LocationTaskState state) {
        publishEvent(slot, state, null, null);
    }

    /**
     * Publishes a per-location progress event onto the SSE stream for a run.
     *
     * <p>Delivery is best-effort: a browser that has closed its {@code EventSource} must not
     * fail the forecast run, so a publish failure is logged at debug level and swallowed.
     *
     * @param slot         the slot the task is forecasting; its run id {@code null} suppresses the event
     * @param state        the state the task has just entered
     * @param errorMessage failure detail, or {@code null} if the task did not fail
     * @param failedStep   the pipeline step that failed, or {@code null} if the task did not fail
     */
    private void publishEvent(PreEvalSlot slot, LocationTaskState state, String errorMessage,
            String failedStep) {
        if (slot.runId() == null) {
            return;
        }
        try {
            eventPublisher.publishEvent(new LocationTaskEvent(
                    this, slot.runId(), slot.taskKey(), slot.location().getName(), slot.date().toString(),
                    slot.targetType().name(), state, errorMessage, failedStep));
        } catch (Exception e) {
            LOG.debug("SSE event publish failed (emitter likely closed): {}", e.getMessage());
        }
    }

    /**
     * Marks an unsaved row as a stand-down: attaches the triage reason and stamps {@code scoredAt}
     * (V178) and the running build (V182), because a triage reason is something to say — the reader
     * saw it as the slot's decision — and the row is saved with it, never without. Every stand-down
     * goes through here so none can forget the stamp.
     */
    private void standDown(ForecastEvaluationEntity entity, TriageReason reason, String message) {
        entity.setTriage(new TriageDetails(reason, message));
        entity.setScoredAt(clock.instant());
        entity.setAppBuild(appBuild.value());
    }

    /**
     * Builds an unsaved {@link ForecastEvaluationEntity} from the evaluated forecast data.
     *
     * <p>Sole site at which the durable per-evaluation {@code confidence} is derived, so every
     * persisted evaluation — scored, canned or wildlife — carries the horizon-derived value.
     *
     * @param slot       the slot context: location (its latitude and longitude), date, target type,
     *                   days ahead, solar event time and model
     * @param azimuth    solar azimuth in degrees, or {@code null} when not applicable
     * @param data       atmospheric data (with tide fields if coastal)
     * @param evaluation Claude's scores and summary; all-null fields for skipped and wildlife rows
     * @return the unsaved entity
     */
    private ForecastEvaluationEntity buildEntity(PreEvalSlot slot, Integer azimuth,
            AtmosphericData data, SunsetEvaluation evaluation) {
        int daysAhead = slot.daysAhead();
        Instant scoredAt = evaluation.rating() != null ? clock.instant() : null;
        return ForecastEvaluationEntity.builder()
                .scoredAt(scoredAt)
                .appBuild(scoredAt != null ? appBuild.value() : null)
                .locationLat(BigDecimal.valueOf(slot.lat()))
                .locationLon(BigDecimal.valueOf(slot.lon()))
                .location(slot.location())
                .targetDate(slot.date())
                .targetType(slot.targetType())
                .forecastRunAt(LocalDateTime.now(ZoneOffset.UTC))
                .daysAhead(daysAhead)
                .confidence(ConfidenceDeriver.fromHorizon(daysAhead).name())
                .lowCloud(data.cloud().lowCloudPercent())
                .midCloud(data.cloud().midCloudPercent())
                .highCloud(data.cloud().highCloudPercent())
                .visibility(data.weather().visibilityMetres())
                .windSpeed(data.weather().windSpeedMs())
                .windDirection(data.weather().windDirectionDegrees())
                .precipitation(data.weather().precipitationMm())
                .humidity(data.weather().humidityPercent())
                .weatherCode(data.weather().weatherCode())
                .boundaryLayerHeight(data.aerosol().boundaryLayerHeightMetres())
                .shortwaveRadiation(data.weather().shortwaveRadiationWm2())
                .pm25(data.aerosol().pm25())
                .dust(data.aerosol().dustUgm3())
                .aerosolOpticalDepth(data.aerosol().aerosolOpticalDepth())
                .temperatureCelsius(data.comfort().temperatureCelsius())
                .apparentTemperatureCelsius(data.comfort().apparentTemperatureCelsius())
                .precipitationProbabilityPercent(data.comfort().precipitationProbability())
                .dewPointCelsius(data.weather().dewPointCelsius())
                .tide(TideDetails.from(data.tide()))
                .directionalCloud(DirectionalCloudDetails.from(data.directionalCloud()))
                .lowCloudBlend(LowCloudBlendDetails.from(data.lowCloudBlend()))
                .evaluationModel(slot.model())
                .rating(evaluation.rating())
                .fierySkyPotential(evaluation.fierySkyPotential())
                .goldenHourPotential(evaluation.goldenHourPotential())
                .summary(evaluation.summary())
                .headline(evaluation.headline())
                .solarEventTime(slot.eventTime())
                .azimuthDeg(azimuth)
                .cloudApproach(CloudApproachDetails.from(data.cloudApproach()))
                .surge(StormSurgeDetails.from(data.surge(),
                        data.adjustedRangeMetres(), data.astronomicalRangeMetres()))
                .inversion(InversionDetails.from(data.inversionScore() != null,
                        evaluation.inversionScore(), evaluation.inversionPotential()))
                // Claude's valley mist reading, kept only for a site whose prompt carried the
                // VALLEY MIST CONDITIONS block (data.mistPotential() non-null): the echo of a
                // question that was asked (valley-mist-plan M2).
                .mistPotential(data.mistPotential() != null ? evaluation.mistPotential() : null)
                .build();
    }

    /**
     * The per-call context of one pre-evaluation slot, computed once by {@link #openSlot} and shared by
     * the steps of {@code fetchWeatherAndTriage}, the event publisher and the entity builder.
     *
     * @param location   the location being forecast
     * @param date       the target date
     * @param targetType sunrise or sunset
     * @param tideTypes  the location's tide preferences, or {@code null}
     * @param model      the Claude model the slot will be evaluated with
     * @param jobRun     the parent job run, or {@code null}
     * @param runId      the job run's id, or {@code null} (which suppresses progress events)
     * @param taskKey    the per-location task key
     * @param eventTime  UTC time of the solar event
     * @param daysAhead  UK-civil days from today to {@code date}
     */
    private record PreEvalSlot(LocationEntity location, LocalDate date, TargetType targetType,
            Set<TideType> tideTypes, EvaluationModel model, JobRunEntity jobRun, Long runId,
            String taskKey, LocalDateTime eventTime, int daysAhead) {

        double lat() {
            return location.getLat();
        }

        double lon() {
            return location.getLon();
        }
    }
}
