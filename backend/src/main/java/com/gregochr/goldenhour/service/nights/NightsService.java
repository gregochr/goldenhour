package com.gregochr.goldenhour.service.nights;

import com.gregochr.goldenhour.entity.AstroConditionsEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.model.NightAurora;
import com.gregochr.goldenhour.model.NightDarkSky;
import com.gregochr.goldenhour.model.NightEvent;
import com.gregochr.goldenhour.model.NightSummary;
import com.gregochr.goldenhour.model.NightsResponse;
import com.gregochr.goldenhour.repository.AstroConditionsRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.AstroConditionsService;
import com.gregochr.goldenhour.service.LitePickShaper;
import com.gregochr.goldenhour.service.PickScope;
import com.gregochr.goldenhour.util.Authorities;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Answers {@code GET /api/nights}: for each night in the horizon, the dark-sky and aurora verdict, best place,
 * per-drive-tier answer, ordered places and the event that names it (docs/engineering/night-nav-plan.md).
 *
 * <p>Read-only: no Claude call and no external request. The body is personal (drive times, picks), so it is never
 * ETag-cached. Aurora ratings and anything drive-based are Pro; a LITE reader gets neither.
 */
@Service
public class NightsService {

    private final LocationRepository locationRepository;
    private final AstroConditionsRepository astroRepository;
    private final AstroConditionsService astroService;
    private final LitePickShaper litePickShaper;
    private final NightHorizon horizon;
    private final NightReachResolver reachResolver;
    private final NightAuroraReader auroraReader;
    private final NightEventNamer eventNamer;

    /**
     * Constructs the service.
     *
     * @param locationRepository the dark-sky roster
     * @param astroRepository    stored dark-sky rows
     * @param astroService       resolves a row's night window
     * @param litePickShaper     a Lite reader's picks
     * @param horizon            which nights are answered
     * @param reachResolver      the origin and the reader's drives
     * @param auroraReader       each night's aurora answer
     * @param eventNamer         names each night
     */
    NightsService(LocationRepository locationRepository, AstroConditionsRepository astroRepository,
            AstroConditionsService astroService, LitePickShaper litePickShaper, NightHorizon horizon,
            NightReachResolver reachResolver, NightAuroraReader auroraReader, NightEventNamer eventNamer) {
        this.locationRepository = locationRepository;
        this.astroRepository = astroRepository;
        this.astroService = astroService;
        this.litePickShaper = litePickShaper;
        this.horizon = horizon;
        this.reachResolver = reachResolver;
        this.auroraReader = auroraReader;
        this.eventNamer = eventNamer;
    }

    /**
     * The nights for one reader.
     *
     * @param auth           the caller
     * @param originRegionId the away origin's region id, or null for home
     * @return the nights
     * @throws IllegalArgumentException if the origin region has no base (a 400)
     * @throws NoSuchElementException   if there is no such enabled region (a 404)
     */
    public NightsResponse nights(Authentication auth, Long originRegionId) {
        RegionEntity origin = reachResolver.origin(originRegionId);
        boolean pro = Authorities.hasRole(auth, UserRole.PRO_USER) || Authorities.hasRole(auth, UserRole.ADMIN);
        PickScope picks = litePickShaper.scopeFor(auth);
        NightHorizon.Nights horizonNights = horizon.nights();

        List<LocationEntity> roster = locationRepository.findByBortleClassIsNotNullAndEnabledTrue();
        NightReach reach = pro ? reachResolver.reach(auth, origin, roster) : NightReach.none();
        NightAnswerer answerer = new NightAnswerer(picks, reach, origin);
        Map<LocalDate, NightEvent> events = eventNamer.name(horizonNights.dates(), horizonNights.today(),
                horizonNights.auroraNights());

        List<NightSummary> nights = new ArrayList<>(horizonNights.dates().size());
        for (LocalDate date : horizonNights.dates()) {
            List<AstroConditionsEntity> astroRows = latestRun(astroRepository.findByForecastDateFetchingLocation(date));
            AstroConditionsService.NightWindow window = astroRows.isEmpty()
                    ? null : astroService.resolveNightWindow(astroRows.get(0));
            NightAurora aurora = pro && horizonNights.auroraNights().contains(date)
                    ? auroraReader.aurora(date, date.equals(horizonNights.currentDate()), roster, answerer) : null;
            nights.add(new NightSummary(date, window == null ? null : window.start(),
                    window == null ? null : window.end(), events.get(date),
                    darkSkyFor(date, astroRows, roster, answerer), aurora));
        }
        return new NightsResponse(horizonNights.currentEndsAt(), nights);
    }

    /**
     * The rows of the night's latest scoring run. A run that fails for a place leaves that place's older row in
     * the table, and an old forecast must not be ranked beside new ones (as {@code AskNightsBuilder} rules).
     */
    private static List<AstroConditionsEntity> latestRun(List<AstroConditionsEntity> rows) {
        Instant latest = rows.stream().map(AstroConditionsEntity::getRunTimestamp)
                .max(Comparator.naturalOrder())
                .orElse(null);
        return rows.stream().filter(row -> row.getRunTimestamp().equals(latest)).toList();
    }

    private NightDarkSky darkSkyFor(LocalDate date, List<AstroConditionsEntity> rows, List<LocationEntity> roster,
            NightAnswerer answerer) {
        Set<Long> ids = roster.stream().map(LocationEntity::getId).collect(Collectors.toSet());
        Map<Long, NightRating> ratings = new HashMap<>();
        for (AstroConditionsEntity row : rows) {
            Long id = row.getLocation().getId();
            if (ids.contains(id)) {
                ratings.put(id, new NightRating(row.getStars(), false, null));
            }
        }
        if (ratings.isEmpty()) {
            return new NightDarkSky(false, null, null, Map.of(), List.of());
        }
        NightAnswerer.Answer answer = answerer.answer(date, roster, ratings);
        return new NightDarkSky(true, answer.verdict(), answer.best(), answer.byTier(), answer.order());
    }
}
