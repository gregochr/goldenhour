package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.AstroConditionsEntity;
import com.gregochr.goldenhour.entity.AuroraForecastResultEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.repository.AstroConditionsRepository;
import com.gregochr.goldenhour.repository.AuroraForecastResultRepository;
import com.gregochr.goldenhour.service.AstroConditionsService;
import com.gregochr.goldenhour.service.aurora.AuroraForecastRunService;
import com.gregochr.goldenhour.service.aurora.AuroraStateCache;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * The nights of an {@link AskSnapshot} (ask-night plan §2.1): tonight's and tomorrow night's astro conditions and
 * aurora results, and the aurora alert state. {@link AskSnapshotBuilder}'s Javadoc states the rules a row meets to
 * become a spot. Built inside that class's constructor; it logs under that class's name.
 */
final class AskNightsBuilder {

    private static final Logger LOG = LoggerFactory.getLogger(AskSnapshotBuilder.class);

    private final AstroConditionsRepository astroRepository;
    private final AuroraForecastResultRepository auroraRepository;
    private final AstroConditionsService astroService;
    private final AuroraForecastRunService nightSelector;
    private final AuroraStateCache auroraStateCache;

    /**
     * Creates the reader.
     *
     * @param astroRepository  the astro conditions rows, read with their location fetched
     * @param auroraRepository the stored (non-simulated) aurora results, read with their location fetched
     * @param astroService     resolves the window a stored astro row was scored over
     * @param nightSelector    the one owner of "which night is current"
     * @param auroraStateCache the aurora alert state, reported for tonight only and never while simulated
     */
    AskNightsBuilder(AstroConditionsRepository astroRepository, AuroraForecastResultRepository auroraRepository,
            AstroConditionsService astroService, AuroraForecastRunService nightSelector,
            AuroraStateCache auroraStateCache) {
        this.astroRepository = astroRepository;
        this.auroraRepository = auroraRepository;
        this.astroService = astroService;
        this.nightSelector = nightSelector;
        this.auroraStateCache = auroraStateCache;
    }

    /**
     * Tonight's and tomorrow night's forecasts, or none when the read fails: the nights are an extra
     * surface, and Ask still answers about the solar windows without them.
     */
    AskSnapshot.Nights nights() {
        try {
            return buildNights();
        } catch (RuntimeException e) {
            LOG.warn("[ASK] Could not read the night forecasts for the snapshot: {}", e.toString());
            return AskSnapshot.Nights.NONE;
        }
    }

    private AskSnapshot.Nights buildNights() {
        LocalDate tonight = nightSelector.currentNightDate();
        List<AskSnapshot.Night> nights = new ArrayList<>();
        for (LocalDate date : List.of(tonight, tonight.plusDays(1))) {
            Optional<AskSnapshot.Night> astro = astroNight(date);
            astro.ifPresent(nights::add);
            auroraNight(date, astro.orElse(null)).ifPresent(nights::add);
        }
        return new AskSnapshot.Nights(tonight, nights, auroraState());
    }

    /**
     * The ASTRO night for a date: the rows of its latest generation whose places are eligible. The
     * generation is the maximum {@code run_timestamp} over the date's enabled, Bortle-enriched rows (the
     * query's own filter, repeated here because the rule is the builder's), so a stale row beside fresh
     * ones is never a spot.
     *
     * <p>A row for a date after the UK day following its own run is left out before that. The job scores four
     * nights, but Ask sees a night only once a run of that day or the day before has scored it, so a morning
     * snapshot holds tonight alone.
     */
    private Optional<AskSnapshot.Night> astroNight(LocalDate date) {
        List<AstroConditionsEntity> rows = astroRepository.findByForecastDateFetchingLocation(date).stream()
                .filter(r -> r.getLocation() != null && r.getLocation().isEnabled()
                        && r.getLocation().getBortleClass() != null)
                .filter(r -> !date.isAfter(ForecastHorizon.civilDate(r.getRunTimestamp()).plusDays(1)))
                .toList();
        Optional<Instant> generation = rows.stream().map(AstroConditionsEntity::getRunTimestamp)
                .max(Comparator.naturalOrder());
        if (generation.isEmpty()) {
            return Optional.empty();
        }
        List<AstroConditionsEntity> latest = rows.stream()
                .filter(r -> generation.get().equals(r.getRunTimestamp()))
                .filter(r -> isNightSpot(r.getLocation()))
                .toList();
        if (latest.isEmpty()) {
            return Optional.empty();
        }
        AstroConditionsService.NightWindow window = astroService.resolveNightWindow(latest.getFirst());
        List<AskSnapshot.NightSpot> spots = latest.stream().map(AskNightsBuilder::astroSpot).toList();
        return Optional.of(new AskSnapshot.Night(AskWindowId.format(date, AskWindowKind.ASTRO), date,
                AskWindowKind.ASTRO, window.start(), window.end(), generation.get(), spots));
    }

    /**
     * The AURORA night for a date: the stored non-simulated results whose places are eligible, each
     * carrying its astro figures beside it when the same place has a spot on the date's astro night.
     * The aurora entity holds no window of its own, so the night's window is the astro night's, or none.
     */
    private Optional<AskSnapshot.Night> auroraNight(LocalDate date, AskSnapshot.Night astro) {
        List<AuroraForecastResultEntity> rows = auroraRepository
                .findByForecastDateAndSimulatedFalseFetchingLocation(date).stream()
                .filter(r -> r.getLocation() != null && r.getLocation().isEnabled()
                        && r.getLocation().getBortleClass() != null && isNightSpot(r.getLocation()))
                .toList();
        if (rows.isEmpty()) {
            return Optional.empty();
        }
        Map<Long, AskSnapshot.NightSpot> astroByLocation = new LinkedHashMap<>();
        if (astro != null) {
            astro.spots().forEach(s -> astroByLocation.put(s.locationId(), s));
        }
        List<AskSnapshot.NightSpot> spots = rows.stream()
                .map(r -> auroraSpot(r, astroByLocation.get(r.getLocation().getId())))
                .toList();
        Instant generation = rows.stream().map(AuroraForecastResultEntity::getRunTimestamp)
                .max(Comparator.naturalOrder()).orElse(null);
        return Optional.of(new AskSnapshot.Night(AskWindowId.format(date, AskWindowKind.AURORA), date,
                AskWindowKind.AURORA, astro == null ? null : astro.start(),
                astro == null ? null : astro.end(), generation, spots));
    }

    /**
     * Whether a place may be a night spot: a region to name it under (the briefing never walks
     * {@code unregioned()}, and the admin form lets a location have none) and not canopy-only (a wood's
     * star means the opposite of a sky star). Enabled and Bortle are the caller's, which have already
     * filtered on them.
     */
    private static boolean isNightSpot(LocationEntity location) {
        return location.getRegion() != null && location.getRegion().getName() != null
                && !location.isWoodlandOnly();
    }

    private static AskSnapshot.NightSpot astroSpot(AstroConditionsEntity r) {
        LocationEntity l = r.getLocation();
        return new AskSnapshot.NightSpot(l.getId(), l.getName(), l.getRegion().getName(), l.getLat(),
                l.getLon(), l.isWoodlandOnly(), l.getBortleClass(), l.getSkyBrightnessSqm(), r.getStars(),
                r.getSummary(), r.getCloudExplanation(), r.getVisibilityExplanation(),
                r.getMoonExplanation(), r.getMoonPhase(), r.getMoonIlluminationPct(), null, null, false,
                null, null, null);
    }

    private static AskSnapshot.NightSpot auroraSpot(AuroraForecastResultEntity r,
            AskSnapshot.NightSpot astro) {
        LocationEntity l = r.getLocation();
        return new AskSnapshot.NightSpot(l.getId(), l.getName(), l.getRegion().getName(), l.getLat(),
                l.getLon(), l.isWoodlandOnly(), l.getBortleClass(), l.getSkyBrightnessSqm(),
                astro == null ? null : astro.astroStars(), astro == null ? null : astro.astroSummary(),
                astro == null ? null : astro.cloudExplanation(),
                astro == null ? null : astro.visibilityExplanation(),
                astro == null ? null : astro.moonExplanation(), astro == null ? null : astro.moonPhase(),
                astro == null ? null : astro.moonIlluminationPct(), r.getStars(), r.getSummary(),
                r.isTriaged(), r.getTriageReason(), r.getAlertLevel(), r.getMaxKp());
    }

    /**
     * The aurora alert state for tonight, or null while an admin simulation is active (its Kp is fake,
     * and nothing of it may reach an answer). No active alert reads as {@code QUIET}, so a quiet night
     * with no result rows is reported as quiet rather than unknown.
     *
     * <p><b>The simulation check brackets the alert reads.</b> {@code AuroraStateCache}'s getters take no
     * lock, so a reader making several reads can straddle a transition, and the cache exposes no atomic
     * snapshot to read instead. An admin starting a simulation between the check and the level/Kp reads would
     * publish the fake alert into a snapshot memoised for {@value AskSnapshotBuilder#MEMO_SECONDS} seconds
     * and served to PRO askers. The cache writes a new simulation before it writes the level, so a reader that
     * has seen a fake level is bound to see the simulation on a read made after it: the check is therefore made
     * again once the alert fields are in hand, and the state is discarded if a simulation is now active.
     */
    private AskSnapshot.AuroraState auroraState() {
        if (auroraStateCache.getSimulatedData() != null) {
            return null;
        }
        AlertLevel level = auroraStateCache.getCurrentLevel();
        Double kp = level == null ? null : auroraStateCache.getLastTriggerKp();
        if (auroraStateCache.getSimulatedData() != null) {
            return null;
        }
        return level == null ? new AskSnapshot.AuroraState(AlertLevel.QUIET.name(), null)
                : new AskSnapshot.AuroraState(level.name(), kp);
    }
}
