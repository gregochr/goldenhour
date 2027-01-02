package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.AstroConditionsEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.repository.AstroConditionsRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.solarutils.LunarCalculator;
import com.gregochr.solarutils.LunarPosition;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Scores nightly astro observing conditions at all dark-sky locations.
 *
 * <p>Template-scored (no Claude call) using three factors:
 * <ol>
 *   <li><b>Cloud cover</b> — max of total cloud layers, averaged across night hours</li>
 *   <li><b>Visibility</b> — average visibility across night hours</li>
 *   <li><b>Moonlight</b> — illumination and altitude at the night-window midpoint</li>
 * </ol>
 *
 * <p>Base score is 3★. Each factor applies a modifier. Persistent fog
 * (&lt;1 km visibility for every usable night hour) hard-caps to 1★.
 *
 * <p>A night hour is usable only if it has low, mid and high cloud and visibility. A missing value is
 * neither clear nor fog: the hour is left out, and a night with too few usable hours is not scored.
 */
@Service
public class AstroConditionsService {

    private static final Logger LOG = LoggerFactory.getLogger(AstroConditionsService.class);

    /**
     * Tonight and tomorrow night: the first of the nights a run scores, which alone decide whether a held
     * forecast can be reused.
     */
    static final int NEAR_NIGHTS = 2;

    private final OpenMeteoClient openMeteoClient;
    private final SolarService solarService;
    private final LunarCalculator lunarCalculator;
    private final LocationRepository locationRepository;
    private final AstroConditionsRepository astroConditionsRepository;
    private final RecentForecastCache recentForecastCache;

    /**
     * Constructs the astro conditions service.
     *
     * @param openMeteoClient          Open-Meteo API client
     * @param solarService             solar/twilight calculator
     * @param lunarCalculator          moon position/illumination calculator (solar-utils)
     * @param locationRepository       location data access
     * @param astroConditionsRepository astro conditions data access
     * @param recentForecastCache      the forecasts a cycle has just fetched
     */
    @Autowired
    public AstroConditionsService(OpenMeteoClient openMeteoClient,
                                  SolarService solarService,
                                  LunarCalculator lunarCalculator,
                                  LocationRepository locationRepository,
                                  AstroConditionsRepository astroConditionsRepository,
                                  RecentForecastCache recentForecastCache) {
        this.openMeteoClient = openMeteoClient;
        this.solarService = solarService;
        this.lunarCalculator = lunarCalculator;
        this.locationRepository = locationRepository;
        this.astroConditionsRepository = astroConditionsRepository;
        this.recentForecastCache = recentForecastCache;
    }

    /**
     * As the full constructor with nothing held by a cycle, for tests that score from a fresh fetch.
     *
     * @param openMeteoClient           Open-Meteo API client
     * @param solarService              solar/twilight calculator
     * @param lunarCalculator           moon position/illumination calculator
     * @param locationRepository        location data access
     * @param astroConditionsRepository astro conditions data access
     */
    AstroConditionsService(OpenMeteoClient openMeteoClient, SolarService solarService,
            LunarCalculator lunarCalculator, LocationRepository locationRepository,
            AstroConditionsRepository astroConditionsRepository) {
        this(openMeteoClient, solarService, lunarCalculator, locationRepository, astroConditionsRepository,
                new RecentForecastCache());
    }

    /**
     * Scores all dark-sky locations for the given dates from a fresh forecast fetch and persists results.
     * A place with too few hours holding cloud and visibility for a night gets no row for it, so any earlier
     * row stays.
     *
     * @param dates the nights to score
     * @return total number of location-dates scored
     */
    @Transactional
    public int evaluateAndPersist(List<LocalDate> dates) {
        return score(dates, this::prefetchForecasts, false);
    }

    /**
     * As {@link #evaluateAndPersist}, but reading the forecasts a cycle has just fetched: a grid cell that
     * {@link RecentForecastCache} still holds, with every hour and variable the first {@value #NEAR_NIGHTS}
     * nights need, is not fetched again, and each other cell is fetched once and shared by all its places.
     * Later nights are scored from whatever forecast that gives, under the same per-place rules, and never
     * cause a fetch of their own.
     *
     * <p><b>Declared input change:</b> places in one grid cell share one forecast, as the cycle's ratings do.
     *
     * @param dates the nights to score
     * @return total number of location-dates scored
     */
    @Transactional
    public int evaluateAndPersistReusingCycle(List<LocalDate> dates) {
        return score(dates, locations -> heldOrFetched(locations, dates), false);
    }

    /**
     * As {@link #evaluateAndPersistReusingCycle}, for the evening's second look at nights the afternoon has
     * already scored, so it must not make them worse. A place is scored only from a forecast with every night
     * hour and value, and a night is written only when that rescores every place of its latest stored run.
     * Otherwise the night is left as it was: readers that take only the latest run would lose the places missed.
     * A night with no stored row is written only when every enabled dark-sky place was scored.
     *
     * @param dates the nights to score
     * @return total number of location-dates scored
     */
    @Transactional
    public int evaluateAndPersistEvening(List<LocalDate> dates) {
        return score(dates, locations -> heldOrFetched(locations, dates), true);
    }

    private int score(List<LocalDate> dates,
            Function<List<LocationEntity>, Map<String, OpenMeteoForecastResponse>> forecasts,
            boolean wholeNightsOnly) {
        List<LocationEntity> locations = locationRepository.findByBortleClassIsNotNullAndEnabledTrue();
        if (locations.isEmpty()) {
            LOG.info("Astro conditions: no dark-sky locations to score");
            return 0;
        }

        // Pre-load existing records for merge (avoids duplicate key violations on re-runs)
        Map<String, Long> existingIds = new HashMap<>();
        List<AstroConditionsEntity> stored = astroConditionsRepository.findByForecastDateIn(dates);
        for (AstroConditionsEntity e : stored) {
            existingIds.put(e.getLocation().getId() + ":" + e.getForecastDate(), e.getId());
        }

        Instant now = Instant.now();
        List<AstroConditionsEntity> allResults = new ArrayList<>();

        // Batch-fetch weather for all dark-sky locations in 1 API call
        Map<String, OpenMeteoForecastResponse> forecastCache = forecasts.apply(locations);

        for (LocalDate date : dates) {
            List<AstroConditionsEntity> night = scoreNight(date, locations, forecastCache, now, wholeNightsOnly);
            if (wholeNightsOnly && !rescoresStoredNight(date, stored, locations, night)) {
                LOG.warn("Astro conditions: {} could only be partly scored, so the night is left as it was",
                        date);
                continue;
            }
            night.forEach(result -> result.setId(existingIds.get(result.getLocation().getId() + ":" + date)));
            allResults.addAll(night);
        }

        if (!allResults.isEmpty()) {
            astroConditionsRepository.saveAll(allResults);
        }
        LOG.info("Astro conditions: scored {} location-date(s) across {} date(s)",
                allResults.size(), dates.size());
        return allResults.size();
    }

    /** Every place that can be scored for one night. */
    private List<AstroConditionsEntity> scoreNight(LocalDate date, List<LocationEntity> locations,
            Map<String, OpenMeteoForecastResponse> forecasts, Instant now, boolean wholeNightsOnly) {
        LocalDateTime dusk = solarService.nauticalDuskUtc(REFERENCE_LAT, REFERENCE_LON, date);
        LocalDateTime dawn = solarService.nauticalDawnUtc(REFERENCE_LAT, REFERENCE_LON, date.plusDays(1));
        List<AstroConditionsEntity> night = new ArrayList<>();
        for (LocationEntity loc : locations) {
            try {
                if (wholeNightsOnly && !holdsWholeNight(loc, date, forecasts)) {
                    continue;
                }
                AstroConditionsEntity result = scoreLocation(loc, date, dusk, dawn, now, forecasts);
                if (result != null) {
                    night.add(result);
                }
            } catch (Exception e) {
                LOG.warn("Astro conditions scoring failed for {}: {}", loc.getName(), e.getMessage());
            }
        }
        return night;
    }

    private boolean holdsWholeNight(LocationEntity location, LocalDate date,
            Map<String, OpenMeteoForecastResponse> forecasts) {
        OpenMeteoForecastResponse forecast =
                forecasts.get(OpenMeteoService.coordKey(location.getLat(), location.getLon()));
        return forecast != null && coversNights(forecast, List.of(date));
    }

    /**
     * Whether the results include every place, still scored, of the date's latest stored run; with no stored
     * row for such a place, every place.
     */
    private static boolean rescoresStoredNight(LocalDate date, List<AstroConditionsEntity> stored,
            List<LocationEntity> locations, List<AstroConditionsEntity> results) {
        Set<Long> scoredPlaces = locations.stream().map(LocationEntity::getId).collect(Collectors.toSet());
        List<AstroConditionsEntity> rows = stored.stream()
                .filter(r -> date.equals(r.getForecastDate()) && scoredPlaces.contains(r.getLocation().getId()))
                .toList();
        if (rows.isEmpty()) {
            return results.size() == locations.size();
        }
        Instant latest = rows.stream().map(AstroConditionsEntity::getRunTimestamp)
                .max(Comparator.naturalOrder()).orElse(null);
        Set<Long> rescored = results.stream().map(r -> r.getLocation().getId()).collect(Collectors.toSet());
        return rows.stream()
                .filter(r -> r.getRunTimestamp().equals(latest))
                .allMatch(r -> rescored.contains(r.getLocation().getId()));
    }

    /**
     * Batch-fetches forecast data for all locations in a single API call.
     *
     * @param locations the dark-sky locations to fetch
     * @return map from coordKey to forecast response
     */
    private Map<String, OpenMeteoForecastResponse> prefetchForecasts(
            List<LocationEntity> locations) {
        // Deduplicate by coordinate (same lat/lon = same forecast)
        Map<String, double[]> uniqueCoords = new java.util.LinkedHashMap<>();
        for (LocationEntity loc : locations) {
            String key = OpenMeteoService.coordKey(loc.getLat(), loc.getLon());
            uniqueCoords.putIfAbsent(key, new double[]{loc.getLat(), loc.getLon()});
        }
        List<String> keys = new ArrayList<>(uniqueCoords.keySet());
        List<double[]> coords = new ArrayList<>(uniqueCoords.values());

        LOG.info("Astro conditions: batch-fetching weather for {} unique locations "
                + "(from {} dark-sky locations)", coords.size(), locations.size());

        if (coords.isEmpty()) {
            return Map.of();
        }

        try {
            List<OpenMeteoForecastResponse> responses =
                    openMeteoClient.fetchForecastBatch(coords);
            openMeteoClient.logUsageToday();
            Map<String, OpenMeteoForecastResponse> cache = new HashMap<>();
            for (int i = 0; i < keys.size(); i++) {
                if (responses.get(i) != null) {
                    cache.put(keys.get(i), responses.get(i));
                }
            }
            return cache;
        } catch (Exception e) {
            LOG.warn("Astro conditions batch prefetch failed, scoring will be skipped: {}",
                    e.getMessage());
            return Map.of();
        }
    }

    /**
     * Forecasts by coordinate key, one per grid cell: the cycle's held response where it covers the nights,
     * else one fetch at the cell's first place. A failed fetch leaves only those cells unscored.
     */
    private Map<String, OpenMeteoForecastResponse> heldOrFetched(List<LocationEntity> locations,
            List<LocalDate> dates) {
        List<LocalDate> deciding = dates.subList(0, Math.min(NEAR_NIGHTS, dates.size()));
        Map<String, List<LocationEntity>> cells = new LinkedHashMap<>();
        for (LocationEntity loc : locations) {
            cells.computeIfAbsent(RecentForecastCache.cellKey(loc), k -> new ArrayList<>()).add(loc);
        }
        Map<String, OpenMeteoForecastResponse> byCell = new HashMap<>();
        List<String> misses = new ArrayList<>();
        List<double[]> coords = new ArrayList<>();
        for (Map.Entry<String, List<LocationEntity>> cell : cells.entrySet()) {
            OpenMeteoForecastResponse held = recentForecastCache.get(cell.getKey())
                    .filter(forecast -> coversNights(forecast, deciding))
                    .orElse(null);
            if (held != null) {
                byCell.put(cell.getKey(), held);
            } else {
                LocationEntity first = cell.getValue().getFirst();
                misses.add(cell.getKey());
                coords.add(new double[]{first.getLat(), first.getLon()});
            }
        }
        LOG.info("Astro conditions: {} of {} grid cells reused from the cycle's fetch, {} fetched",
                byCell.size(), cells.size(), misses.size());
        if (!coords.isEmpty()) {
            try {
                List<OpenMeteoForecastResponse> responses = openMeteoClient.fetchForecastBatch(coords);
                openMeteoClient.logUsageToday();
                for (int i = 0; i < misses.size(); i++) {
                    if (responses.get(i) != null) {
                        byCell.put(misses.get(i), responses.get(i));
                    }
                }
            } catch (Exception e) {
                LOG.warn("Astro conditions batch prefetch failed, those cells will not be scored: {}",
                        e.getMessage());
            }
        }
        Map<String, OpenMeteoForecastResponse> byCoord = new HashMap<>();
        cells.forEach((key, members) -> {
            OpenMeteoForecastResponse forecast = byCell.get(key);
            if (forecast != null) {
                members.forEach(loc ->
                        byCoord.put(OpenMeteoService.coordKey(loc.getLat(), loc.getLon()), forecast));
            }
        });
        return byCoord;
    }

    /**
     * Whether a held forecast has, for every one of the nights, every hour from dusk to dawn with each value
     * the scoring reads, and reaches the dawn's date.
     */
    private boolean coversNights(OpenMeteoForecastResponse forecast, List<LocalDate> dates) {
        OpenMeteoForecastResponse.Hourly hourly = forecast.getHourly();
        if (hourly == null || hourly.getTime() == null) {
            return false;
        }
        Map<LocalDateTime, Integer> index = new HashMap<>();
        for (int i = 0; i < hourly.getTime().size(); i++) {
            index.put(LocalDateTime.parse(hourly.getTime().get(i)), i);
        }
        return dates.stream().allMatch(date -> coversNight(forecast, index, date));
    }

    /** As {@link #coversNights}, for one night, against the forecast's hours indexed by time. */
    private boolean coversNight(OpenMeteoForecastResponse forecast, Map<LocalDateTime, Integer> index,
            LocalDate date) {
        OpenMeteoForecastResponse.Hourly hourly = forecast.getHourly();
        LocalDateTime dusk = solarService.nauticalDuskUtc(REFERENCE_LAT, REFERENCE_LON, date);
        LocalDateTime dawn = solarService.nauticalDawnUtc(REFERENCE_LAT, REFERENCE_LON, date.plusDays(1));
        if (!coversWholeNight(forecast, dawn)) {
            return false;
        }
        for (LocalDateTime hour : wholeHours(dusk, dawn)) {
            Integer i = index.get(hour);
            if (i == null || !hasAllValues(hourly, i)) {
                return false;
            }
        }
        return true;
    }

    /** The whole hours from dusk (inclusive) to dawn (exclusive). */
    private static List<LocalDateTime> wholeHours(LocalDateTime dusk, LocalDateTime dawn) {
        LocalDateTime hour = dusk.truncatedTo(ChronoUnit.HOURS);
        if (hour.isBefore(dusk)) {
            hour = hour.plusHours(1);
        }
        List<LocalDateTime> hours = new ArrayList<>();
        for (; hour.isBefore(dawn); hour = hour.plusHours(1)) {
            hours.add(hour);
        }
        return hours;
    }

    /** Whether the hour has every value the scoring reads. */
    private static boolean hasAllValues(OpenMeteoForecastResponse.Hourly hourly, int index) {
        return hasValue(hourly.getCloudCoverLow(), index) && hasValue(hourly.getCloudCoverMid(), index)
                && hasValue(hourly.getCloudCoverHigh(), index) && hasValue(hourly.getVisibility(), index);
    }

    private static boolean hasValue(List<?> values, int index) {
        return values != null && index < values.size() && values.get(index) != null;
    }

    /**
     * Scores a single location for a single night using pre-fetched forecast data.
     */
    AstroConditionsEntity scoreLocation(LocationEntity location, LocalDate date,
                                        LocalDateTime dusk, LocalDateTime dawn, Instant now,
                                        Map<String, OpenMeteoForecastResponse> forecastCache) {
        try {
            String coordKey = OpenMeteoService.coordKey(location.getLat(), location.getLon());
            OpenMeteoForecastResponse forecast = forecastCache.get(coordKey);
            if (forecast == null || forecast.getHourly() == null) {
                LOG.warn("No forecast data for {} on {}", location.getName(), date);
                return null;
            }

            if (!coversWholeNight(forecast, dawn)) {
                LOG.warn("Forecast array ends before dawn for {} on {} — night window would be"
                        + " truncated, skipping rather than scoring part of a night",
                        location.getName(), date);
                return null;
            }

            List<NightHour> nightHours = extractNightHours(forecast, dusk, dawn);
            if (!canScore(nightHours, location, date, dusk, dawn)) {
                return null;
            }

            // Moon at night-window midpoint
            LocalDateTime midpoint = dusk.plusMinutes(
                    java.time.Duration.between(dusk, dawn).toMinutes() / 2);
            ZonedDateTime midpointZdt = midpoint.atZone(ZoneOffset.UTC);
            LunarPosition moon = lunarCalculator.calculate(
                    midpointZdt, location.getLat(), location.getLon());

            // Factor scoring
            CloudResult cloudResult = scoreCloud(nightHours);
            VisibilityResult visResult = scoreVisibility(nightHours);
            MoonResult moonResult = scoreMoon(moon);

            // Fog hard cap: ALL night hours < 1 km visibility
            boolean fogCapped = nightHours.stream()
                    .allMatch(h -> h.visibilityM < FOG_THRESHOLD_M);

            double rawScore = BASE_SCORE + cloudResult.modifier
                    + visResult.modifier + moonResult.modifier;
            int stars = fogCapped ? 1 : clamp((int) Math.round(rawScore), 1, 5);

            String summary = buildSummary(stars, cloudResult, visResult, moonResult, fogCapped);

            return AstroConditionsEntity.builder()
                    .location(location)
                    .forecastDate(date)
                    .runTimestamp(now)
                    .stars(stars)
                    .cloudModifier(cloudResult.modifier)
                    .visibilityModifier(visResult.modifier)
                    .moonModifier(moonResult.modifier)
                    .fogCapped(fogCapped)
                    .cloudExplanation(cloudResult.explanation)
                    .visibilityExplanation(visResult.explanation)
                    .moonExplanation(moonResult.explanation)
                    .summary(summary)
                    .nauticalDuskUtc(dusk)
                    .nauticalDawnUtc(dawn)
                    .meanCloudPct(cloudResult.meanPct)
                    .meanVisibilityM(visResult.meanM)
                    .moonIlluminationPct(moon.illuminationPercent())
                    .moonAltitudeDeg(moon.altitude())
                    .moonPhase(moon.phase().name())
                    .build();
        } catch (Exception e) {
            LOG.warn("Astro conditions scoring failed for {}: {}", location.getName(), e.getMessage());
            return null;
        }
    }

    /**
     * Resolves the night window ({@code nauticalDuskUtc}–{@code nauticalDawnUtc}) a stored
     * astro conditions row was actually scored over.
     *
     * <p>Prefers the window persisted on the entity — the V64 {@code nauticalDuskUtc}/
     * {@code nauticalDawnUtc} columns {@link #evaluateAndPersist} writes for every row at the same
     * fixed reference point ({@link #REFERENCE_LAT}, {@link #REFERENCE_LON}) it scores the night
     * from. Serving the stored instants is deliberate: a fresh recompute could silently diverge
     * from the window a row's rating was actually evaluated over, after any future change to the
     * solar calculation.
     *
     * <p>Recomputes only as an explicit fallback for legacy rows whose stored columns are null,
     * using the identical {@code solarService.nauticalDuskUtc}/{@code nauticalDawnUtc} calls and
     * reference coordinates {@link #evaluateAndPersist} itself uses (dawn measured from the
     * <em>following</em> date, exactly as the write path does) — so a recomputed fallback cannot
     * disagree with a row that does carry the stored value for the same night.
     *
     * @param entity the persisted astro conditions row
     * @return the night's dusk–dawn window
     */
    public NightWindow resolveNightWindow(AstroConditionsEntity entity) {
        LocalDateTime dusk = entity.getNauticalDuskUtc();
        LocalDateTime dawn = entity.getNauticalDawnUtc();
        if (dusk != null && dawn != null) {
            return new NightWindow(dusk, dawn);
        }
        LocalDate date = entity.getForecastDate();
        LocalDateTime fallbackDusk = solarService.nauticalDuskUtc(REFERENCE_LAT, REFERENCE_LON, date);
        LocalDateTime fallbackDawn = solarService.nauticalDawnUtc(
                REFERENCE_LAT, REFERENCE_LON, date.plusDays(1));
        return new NightWindow(fallbackDusk, fallbackDawn);
    }

    // -------------------------------------------------------------------------
    // Night hour extraction
    // -------------------------------------------------------------------------

    /**
     * Whether the forecast's hourly array reaches the calendar day the night ends on.
     *
     * <p>A night runs from this date's dusk to the <em>next</em> date's dawn, so the furthest date
     * a run covers needs hours from the day after it. Open-Meteo's array is seven days from
     * UTC-today, and once the run's range is anchored on the UK civil date the furthest date can be
     * UTC-today+6 — whose dawn falls on a day the array does not carry at all.
     *
     * <p>Deliberately a <em>day</em> test rather than an instant one. The failure mode is a whole
     * missing day, and the post-midnight half of the night with it; an instant test would also
     * reject an array that simply stops an hour short of a dawn it otherwise covers, which is a
     * different and much less consequential thing. How many of the night's hours the array must
     * hold is judged separately, on the usable hours.
     *
     * <p>This has to exist separately from {@link #extractNightHours}, which filters over whatever
     * hours are present and so returns a <em>truncated</em> night rather than an empty one — the
     * pre-midnight hours only. That clears the emptiness guard, and a night scored on two hours
     * instead of five is a wrong answer wearing the shape of a right one: {@code fogCapped} is an
     * {@code allMatch} over the sampled hours, so an early fog that cleared by midnight would cap
     * the whole night at one star.
     *
     * @param forecast the location's hourly forecast
     * @param dawn     the end of the night window (exclusive)
     * @return {@code true} if the array extends into {@code dawn}'s calendar day
     */
    boolean coversWholeNight(OpenMeteoForecastResponse forecast, LocalDateTime dawn) {
        List<String> times = forecast.getHourly().getTime();
        if (times == null || times.isEmpty()) {
            return false;
        }
        LocalDateTime lastHour = LocalDateTime.parse(times.get(times.size() - 1));
        return !lastHour.toLocalDate().isBefore(dawn.toLocalDate());
    }

    /** Whether there are any usable hours, and enough of the night's to score it; warns if not. */
    private static boolean canScore(List<NightHour> usable, LocationEntity location, LocalDate date,
            LocalDateTime dusk, LocalDateTime dawn) {
        if (usable.isEmpty()) {
            LOG.warn("No night hours for {} on {}", location.getName(), date);
            return false;
        }
        int expected = wholeHours(dusk, dawn).size();
        boolean enough = expected - usable.size() <= MAX_MISSING_HOURS
                && usable.size() * USABLE_SHARE_DENOMINATOR >= expected * USABLE_SHARE_NUMERATOR;
        if (!enough) {
            LOG.warn("Too few hours with cloud and visibility for {} on {}: {} of {}, not scored",
                    location.getName(), date, usable.size(), expected);
        }
        return enough;
    }

    /**
     * Extracts hourly weather data falling within the night window. An hour lacking any of low, mid or high
     * cloud or visibility is left out: a missing value is neither clear sky nor fog.
     */
    List<NightHour> extractNightHours(OpenMeteoForecastResponse forecast, LocalDateTime dusk,
                                      LocalDateTime dawn) {
        OpenMeteoForecastResponse.Hourly hourly = forecast.getHourly();
        List<String> times = hourly.getTime();
        List<NightHour> result = new ArrayList<>();

        for (int i = 0; i < times.size(); i++) {
            LocalDateTime time = LocalDateTime.parse(times.get(i));
            if (!time.isBefore(dusk) && time.isBefore(dawn) && hasAllValues(hourly, i)) {
                int effectiveCloud = Math.max(hourly.getCloudCoverLow().get(i),
                        Math.max(hourly.getCloudCoverMid().get(i), hourly.getCloudCoverHigh().get(i)));

                result.add(new NightHour(effectiveCloud, hourly.getVisibility().get(i)));
            }
        }
        return result;
    }

    // -------------------------------------------------------------------------
    // Factor scoring
    // -------------------------------------------------------------------------

    CloudResult scoreCloud(List<NightHour> hours) {
        double mean = hours.stream().mapToInt(h -> h.cloudPct).average().orElse(50);
        int meanPct = (int) Math.round(mean);
        double modifier;
        String explanation;

        if (mean < 20) {
            modifier = 1.0;
            explanation = "Clear skies — excellent visibility";
        } else if (mean < 40) {
            modifier = 0.5;
            explanation = "Mostly clear — good conditions";
        } else if (mean < 60) {
            modifier = 0.0;
            explanation = "Broken cloud — gaps likely";
        } else if (mean < 80) {
            modifier = -1.0;
            explanation = "Mostly cloudy — limited windows";
        } else {
            modifier = -1.5;
            explanation = "Overcast — poor observing conditions";
        }
        return new CloudResult(modifier, explanation, meanPct);
    }

    VisibilityResult scoreVisibility(List<NightHour> hours) {
        double meanM = hours.stream().mapToDouble(h -> h.visibilityM).average().orElse(10000);
        int meanMInt = (int) Math.round(meanM);
        double meanKm = meanM / 1000.0;
        double modifier;
        String explanation;

        if (meanKm > 20) {
            modifier = 0.5;
            explanation = "Crystal clear air";
        } else if (meanKm >= 10) {
            modifier = 0.0;
            explanation = "Good transparency";
        } else if (meanKm >= 5) {
            modifier = -0.5;
            explanation = "Some haze reducing transparency";
        } else if (meanKm >= 1) {
            modifier = -1.0;
            explanation = "Misty — poor transparency";
        } else {
            modifier = -1.5;
            explanation = "Dense fog — stay home";
        }
        return new VisibilityResult(modifier, explanation, meanMInt);
    }

    MoonResult scoreMoon(LunarPosition moon) {
        double modifier;
        String explanation;
        double illumPct = moon.illuminationPercent();

        if (!moon.isAboveHorizon()) {
            modifier = 0.5;
            explanation = moonBelowHorizonExplanation(illumPct);
        } else if (illumPct < 25) {
            modifier = 0.25;
            explanation = "Thin crescent moon — minimal light pollution";
        } else if (illumPct < 50) {
            modifier = 0.0;
            explanation = "Quarter moon — moderate sky glow";
        } else if (illumPct < 75) {
            modifier = -0.5;
            explanation = "Gibbous moon — noticeable sky brightening";
        } else {
            modifier = -1.0;
            explanation = "Bright moon washing out the sky";
        }
        return new MoonResult(modifier, explanation);
    }

    private String moonBelowHorizonExplanation(double illumPct) {
        if (illumPct < 5) {
            return "New moon — perfect dark sky";
        } else if (illumPct < 50) {
            return "Moon below horizon — dark sky";
        } else {
            return "Moon below horizon — dark sky window";
        }
    }

    // -------------------------------------------------------------------------
    // Summary
    // -------------------------------------------------------------------------

    String buildSummary(int stars, CloudResult cloud, VisibilityResult vis,
                        MoonResult moon, boolean fogCapped) {
        if (fogCapped) {
            return "Persistent fog — unsuitable for observing.";
        }
        if (stars >= 4) {
            return cloud.explanation + ". " + moon.explanation + ".";
        }
        if (stars <= 2) {
            // Lead with the worst factor
            if (cloud.modifier <= vis.modifier && cloud.modifier <= moon.modifier) {
                return cloud.explanation + ". " + vis.explanation + ".";
            }
            return vis.explanation + ". " + cloud.explanation + ".";
        }
        return cloud.explanation + ". " + moon.explanation + ".";
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    static int clamp(int value, int min, int max) {
        return Math.max(min, Math.min(max, value));
    }

    // -------------------------------------------------------------------------
    // Constants
    // -------------------------------------------------------------------------

    /** Base score before modifiers. */
    static final double BASE_SCORE = 3.0;

    /** Visibility below this value (in metres) is considered fog. */
    static final double FOG_THRESHOLD_M = 1000.0;

    /** The most night hours that may lack a reading for the night still to be scored. */
    private static final int MAX_MISSING_HOURS = 2;

    /** At least this many in every {@link #USABLE_SHARE_DENOMINATOR} night hours must be usable. */
    private static final int USABLE_SHARE_NUMERATOR = 3;

    private static final int USABLE_SHARE_DENOMINATOR = 4;

    /** Reference latitude for twilight calculations (Durham, UK). */
    private static final double REFERENCE_LAT = 54.776;

    /** Reference longitude for twilight calculations (Durham, UK). */
    private static final double REFERENCE_LON = -1.575;

    // -------------------------------------------------------------------------
    // Records
    // -------------------------------------------------------------------------

    /** A single hour's weather data within the night window. */
    record NightHour(int cloudPct, double visibilityM) {
    }

    /** Cloud scoring result. */
    record CloudResult(double modifier, String explanation, int meanPct) {
    }

    /** Visibility scoring result. */
    record VisibilityResult(double modifier, String explanation, int meanM) {
    }

    /** Moon scoring result. */
    record MoonResult(double modifier, String explanation) {
    }

    /**
     * The night window ({@code nauticalDuskUtc}–{@code nauticalDawnUtc}) a score was evaluated
     * over, as resolved by {@link #resolveNightWindow}. Public because it crosses into the
     * controller package to serve {@code AstroConditionsDto.nightStart}/{@code nightEnd}.
     *
     * @param start nautical dusk, UTC
     * @param end   nautical dawn (the following morning), UTC
     */
    public record NightWindow(LocalDateTime start, LocalDateTime end) {
    }
}
