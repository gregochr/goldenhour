package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.client.NoaaSwpcClient;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import com.gregochr.goldenhour.model.AuroraStatusResponse;
import com.gregochr.goldenhour.model.AuroraViewlineResponse;
import com.gregochr.goldenhour.model.CurrentNight;
import com.gregochr.goldenhour.model.KpForecast;
import com.gregochr.goldenhour.model.KpReading;
import com.gregochr.goldenhour.model.OvationReading;
import com.gregochr.goldenhour.model.SolarWindReading;
import com.gregochr.goldenhour.service.aurora.AuroraForecastRunService;
import com.gregochr.goldenhour.service.aurora.AuroraStateCache;
import com.gregochr.goldenhour.service.aurora.TriggerType;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.List;

/**
 * REST controller for aurora photography forecasting.
 *
 * <p>All non-admin endpoints are gated to {@code ADMIN} and {@code PRO_USER} roles.
 */
@RestController
@RequestMapping("/api/aurora")
@PreAuthorize("hasAnyRole('ADMIN', 'PRO_USER')")
public class AuroraController {

    private static final Logger LOG = LoggerFactory.getLogger(AuroraController.class);

    private final AuroraStateCache stateCache;
    private final NoaaSwpcClient noaaClient;
    private final AuroraForecastRunService forecastRunService;

    /**
     * Constructs the controller.
     *
     * @param stateCache         the aurora state machine and score cache
     * @param noaaClient         NOAA SWPC client for enriching the status response
     * @param forecastRunService consulted for {@code currentNight()} and
     *                           {@code maxKpRestOfCurrentNight()} — the map needs the same night
     *                           the run pipeline uses, and the same rest-of-tonight Kp the poller
     *                           reads, and this keeps both rules in the classes that own them
     *                           rather than reimplementing them here or in the browser
     */
    public AuroraController(AuroraStateCache stateCache, NoaaSwpcClient noaaClient,
            AuroraForecastRunService forecastRunService) {
        this.stateCache = stateCache;
        this.noaaClient = noaaClient;
        this.forecastRunService = forecastRunService;
    }

    /**
     * Returns the current alert level and state machine state derived from NOAA SWPC data.
     *
     * <p>Includes the latest Kp and OVATION probability to give the frontend raw signal
     * data alongside the derived level.
     *
     * <p>It also carries {@code currentNightDate} — the night in progress, which between midnight
     * and dawn is <em>yesterday's</em> date. The map defaults to it in aurora mode, so that a
     * forecast run at 02:00 opens on the night it scored rather than on a date with no results.
     * The rule lives in {@code AuroraForecastRunService} and is read here, never re-derived. With it
     * comes {@code currentNightEndsAt}, the instant that night ends, from the same read of the
     * clock: the client keeps its last status when a later fetch fails, so it needs to know when
     * that status's night stopped being the current one.
     *
     * <p>Every state-machine field is read once, up front, before the live NOAA calls. Those calls
     * never wait on NOAA, but the polling job can still move the state
     * machine between two reads. The level used to be read before them and {@code active}, the counts and
     * {@code detectedAt} after, so a transition landing in between answered for two states at once:
     * {@code MODERATE} and not active across a CLEAR, {@code QUIET} and active across a NOTIFY.
     *
     * <p>Before the calls rather than after them, although after would be fresher, because the
     * frontend's {@code AuroraStatusProvider} applies answers in the order their requests were
     * made. Read on arrival, a response's state is as old as its request; read after its NOAA wait,
     * a slow earlier request would carry newer state than a quick later one, and be the answer the
     * client drops. The night and its end are read there too, for the same reason: they depend only
     * on the clock, but read after a NOAA wait, a request made before dawn would answer for the
     * night after it.
     *
     * <p>Two residuals remain. The fields are separate volatiles read one after another, so a writer
     * caught part-way through its writes can still show in one response — a simulation starting
     * mid-read, its level beside {@code simulated: false}; one a real alert has just ended, that
     * alert's level beside the simulation's data. And {@code AuroraOrchestrator} writes one NOTIFY in
     * several steps — the trigger, counts and scores land after {@code evaluate} returns — so a new
     * alert's level can briefly show with no trigger, and an escalation's beside the previous
     * NOTIFY's. Both polls read NOAA before the state machine moves, so that gap lasts only a few
     * field writes; only a daylight NOTIFY that an admin reset or simulation hid from the poll's
     * {@code wouldNotify} check still fetches after. This read serves that faithfully; no snapshot
     * taken here could fix it.
     *
     * <p>The simulation is read once, and first. Once: whether the response is simulated is the
     * presence of the data this read returned, never a second question — a simulation cleared
     * between a flag read and a data read was a {@code NullPointerException}. First: a transition
     * that ends a simulation clears it after the simulated level, so a request that finds it
     * cleared cannot then find that level still standing and serve it as a real alert.
     *
     * @return current aurora status
     */
    @GetMapping("/status")
    public ResponseEntity<AuroraStatusResponse> getStatus() {
        StateSnapshot state = readState();
        AuroraStateCache.SimulatedNoaaData simData = state.simData();
        NoaaSignal signal = simData != null ? simulatedSignal(simData) : readLiveSignal();
        String gScale = simData != null ? simData.gScale()
                : gScaleFor(state.lastTriggerKp(), signal.kp());
        return ResponseEntity.ok(buildResponse(state, signal, gScale));
    }

    /**
     * The state machine and the night, read once and in this order, before any NOAA call. The
     * simulation is the first read and its presence is the one answer to "is this simulated". The
     * night comes from one call, so its date and end come from one read of the clock and name the
     * same night. Null only from a stubbed service.
     */
    private StateSnapshot readState() {
        AuroraStateCache.SimulatedNoaaData simData = stateCache.getSimulatedData();
        AlertLevel cachedLevel = stateCache.getCurrentLevel();
        boolean active = stateCache.isActive();
        int eligibleLocations = stateCache.getCachedScores().size();
        int darkSkyLocationCount = stateCache.getDarkSkyLocationCount();
        Integer clearLocationCount = stateCache.getClearLocationCount();
        TriggerType lastTrigger = stateCache.getLastTriggerType();
        Double lastTriggerKp = stateCache.getLastTriggerKp();
        Instant activeSince = stateCache.getActiveSince();
        CurrentNight night = forecastRunService.currentNight();
        // Relayed as-is, never replaced with a calendar date — and checked once, since a second
        // check of the same value is one SpotBugs rejects as redundant.
        LocalDate nightDate = null;
        Instant nightEndsAt = null;
        if (night != null) {
            nightDate = night.date();
            nightEndsAt = night.endsAt();
        }
        return new StateSnapshot(simData, cachedLevel, active, eligibleLocations, darkSkyLocationCount,
                clearLocationCount, lastTrigger, lastTriggerKp, activeSince, nightDate, nightEndsAt);
    }

    /** The simulated NOAA values: no live API call needed, stamped with the current instant. */
    private static NoaaSignal simulatedSignal(AuroraStateCache.SimulatedNoaaData simData) {
        return new NoaaSignal(simData.kp(), ZonedDateTime.now(ZoneOffset.UTC),
                simData.ovationProbability(), simData.bzNanoTesla());
    }

    /**
     * The live NOAA signal, best-effort: the three cached reads run in order (Kp, OVATION, solar
     * wind) and a failure part-way keeps what was read before it and skips the rest.
     */
    private NoaaSignal readLiveSignal() {
        Double kp = null;
        Double ovation = null;
        Double bz = null;
        ZonedDateTime updatedAt = null;
        try {
            List<KpReading> recentKp = noaaClient.getOrRefreshAsyncKp();
            if (!recentKp.isEmpty()) {
                KpReading latest = recentKp.get(recentKp.size() - 1);
                kp = latest.kp();
                updatedAt = latest.timestamp();
            }
            OvationReading ovationReading = noaaClient.getOrRefreshAsyncOvation();
            if (ovationReading != null) {
                ovation = ovationReading.probabilityAtLatitude();
            }
            List<SolarWindReading> solarWind = noaaClient.getOrRefreshAsyncSolarWind();
            if (!solarWind.isEmpty()) {
                bz = solarWind.get(solarWind.size() - 1).bzNanoTesla();
            }
        } catch (Exception ignored) {
            // Best-effort enrichment — don't fail the status endpoint over cached data
        }
        return new NoaaSignal(kp, updatedAt, ovation, bz);
    }

    /** The wire name of the trigger: {@code forecast} for the look-ahead, else {@code realtime}. */
    private static String triggerTypeName(TriggerType lastTrigger) {
        if (lastTrigger == null) {
            return null;
        }
        return lastTrigger == TriggerType.FORECAST_LOOKAHEAD ? "forecast" : "realtime";
    }

    /**
     * The storm scale of a real (not simulated) alert, derived from the Kp that drove it (the
     * forecast trigger Kp where present, else the latest live Kp), so the banner's severity index
     * tracks amber-vs-red escalation. Null below the G1 storm threshold.
     */
    private static String gScaleFor(Double lastTriggerKp, Double liveKp) {
        Double severityKp = lastTriggerKp != null ? lastTriggerKp : liveKp;
        return AlertLevel.gScaleFromKp(severityKp);
    }

    /** Assembles the response; a missing level reads as QUIET and a missing timestamp as now. */
    private static AuroraStatusResponse buildResponse(StateSnapshot state, NoaaSignal signal,
            String gScale) {
        AlertLevel level = state.level() == null ? AlertLevel.QUIET : state.level();
        return new AuroraStatusResponse(
                level,
                level.hexColour(),
                level.description(),
                state.active(),
                state.eligibleLocations(),
                state.darkSkyLocationCount(),
                state.clearLocationCount(),
                signal.kp(),
                state.lastTriggerKp(),
                triggerTypeName(state.lastTrigger()),
                signal.ovation(),
                signal.bz(),
                signal.updatedAt() != null ? signal.updatedAt() : ZonedDateTime.now(ZoneOffset.UTC),
                state.simData() != null,
                state.activeSince(),
                gScale,
                state.nightDate(),
                state.nightEndsAt());
    }

    /** Every state-machine field the status answers from, read up front (see {@link #readState}). */
    private record StateSnapshot(AuroraStateCache.SimulatedNoaaData simData, AlertLevel level,
            boolean active, int eligibleLocations, int darkSkyLocationCount,
            Integer clearLocationCount, TriggerType lastTrigger, Double lastTriggerKp,
            Instant activeSince, LocalDate nightDate, Instant nightEndsAt) {
    }

    /** The NOAA values on the status: simulated, or live and best-effort (any may be null). */
    private record NoaaSignal(Double kp, ZonedDateTime updatedAt, Double ovation, Double bz) {
    }

    /**
     * Returns the live aurora viewline — the southernmost visible aurora boundary for UK longitudes.
     *
     * <p>Derived from the NOAA SWPC OVATION nowcast's 5% probability contour, served unchanged: no
     * Kp clamp. Returns {@code active: false} when no significant aurora probability exists in the
     * UK range.
     *
     * @return viewline response
     */
    @GetMapping("/viewline")
    public AuroraViewlineResponse getViewline() {
        AuroraViewlineResponse live = noaaClient.getOrRefreshAsyncViewline();
        LOG.info("Aurora viewline served: source=live southernmost={} points={}",
                live.southernmostLatitude(), live.points().size());
        return live;
    }

    /**
     * Returns the forecast viewline: {@code AuroraViewlineRule} drawn for the highest Kp NOAA
     * forecasts for the rest of tonight, from the forecast the client keeps
     * (refreshed in the background; the request never waits on NOAA).
     *
     * <p>The Kp is the poller's own figure ({@code AuroraForecastRunService.maxKpRestOfCurrentNight},
     * the orchestrator's method over the same night), so the line follows NOAA's revisions without
     * waiting for an alert to escalate. If the forecast is unavailable, has nothing for tonight or gives
     * 0, it falls back to the Kp the current alert was raised on; with neither, the response is
     * inactive. During an admin simulation the line follows the simulated Kp, like every other surface
     * the simulation reaches, and NOAA is not read.
     *
     * @return forecast viewline response with {@code isForecast: true}
     */
    @GetMapping("/viewline/forecast")
    public AuroraViewlineResponse getForecastViewline() {
        Double kp = resolveForecastKp();
        if (kp == null) {
            return new AuroraViewlineResponse(
                    List.of(), "No forecast available", 90.0,
                    ZonedDateTime.now(ZoneOffset.UTC), false, true);
        }
        AuroraViewlineResponse forecast = noaaClient.buildForecastViewline(kp);
        LOG.info("Aurora viewline served: source=forecast kp={} southernmost={} asOf={}",
                kp, forecast.southernmostLatitude(), forecast.asOf());
        return forecast;
    }

    /**
     * The Kp the forecast line is drawn for: the highest Kp of the rest of tonight in the kept copy
     * of NOAA's forecast, else the Kp the current alert was raised on, else {@code null}. A running
     * simulation answers with its own Kp (the state cache stores it as the trigger Kp).
     */
    private Double resolveForecastKp() {
        if (stateCache.getSimulatedData() != null) {
            return stateCache.getLastTriggerKp();
        }
        try {
            List<KpForecast> forecast = noaaClient.getOrRefreshAsyncKpForecast();
            if (!forecast.isEmpty()) {
                double restOfTonight = forecastRunService.maxKpRestOfCurrentNight(forecast);
                if (restOfTonight > 0.0) {
                    return restOfTonight;
                }
            }
        } catch (Exception e) {
            LOG.warn("Forecast viewline: NOAA Kp forecast unavailable, using the alert's Kp: {}",
                    e.getMessage());
        }
        return stateCache.getLastTriggerKp();
    }

    /**
     * Returns scored aurora-eligible locations filtered by Bortle class and minimum star rating.
     *
     * <p>Only populated when the state machine is in the ACTIVE state.
     * Returns an empty list when IDLE.
     *
     * @param maxBortle  maximum Bortle class to include (default 4; relax to 5 for strong alerts)
     * @param minStars   minimum star rating to include (default 1)
     * @return filtered list of aurora forecast scores
     */
    @GetMapping("/locations")
    public List<AuroraForecastScore> getLocations(
            @RequestParam(defaultValue = "4") int maxBortle,
            @RequestParam(defaultValue = "1") int minStars) {
        return stateCache.getCachedScores().stream()
                .filter(s -> s.location().getBortleClass() == null
                        || s.location().getBortleClass() <= maxBortle)
                .filter(s -> s.stars() >= minStars)
                .toList();
    }

}
