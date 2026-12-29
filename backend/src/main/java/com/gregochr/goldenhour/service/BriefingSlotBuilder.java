package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.model.Verdict;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import com.gregochr.goldenhour.service.BriefingSlotTideFacts.TideResult;
import com.gregochr.goldenhour.util.TimeSlotUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;

/**
 * Builds individual briefing slots by combining weather data, solar event times,
 * tide data, and verdict evaluation for a single location-date-event combination.
 */
@Component
public class BriefingSlotBuilder {

    private static final Logger LOG = LoggerFactory.getLogger(BriefingSlotBuilder.class);

    /** Scale for decimal weather values. */
    private static final int DECIMAL_SCALE = 2;

    private final SolarService solarService;
    private final LocationService locationService;
    private final BriefingVerdictEvaluator verdictEvaluator;
    private final WoodlandVerdictEvaluator woodlandVerdictEvaluator;
    private final BriefingSlotTideFacts tideFacts;
    private final EclipseSightAssembler eclipseSightAssembler;

    /**
     * Constructs a {@code BriefingSlotBuilder}.
     *
     * @param solarService      service for calculating sunrise/sunset times
     * @param locationService   service for location metadata (coastal checks)
     * @param tideFactDeriver   the single seam for deriving tide facts
     * @param verdictEvaluator  evaluator for slot verdicts and flag generation
     * @param woodlandVerdictEvaluator evaluator for canopy locations, whose polarity is inverted
     * @param tideExtremeRepository stored tide extrema for the map tab's tide-fit curve (level,
     *                              direction, height) — a direct dependency, mirroring {@code
     *                              WindowTideRollupBuilder}'s own, because the per-slot curve and
     *                              the per-window curve are two different questions about the same
     *                              water and neither owns the other's fetch
     * @param eclipseSightAssembler builds {@link BriefingSlot#eclipse()} at this class's own
     *                              build-time seam — a direct dependency for the same reason
     *                              {@code tideExtremeRepository} is: the per-slot eclipse sight is
     *                              a different question from everything else this class already
     *                              derives, and nothing else owns it
     */
    public BriefingSlotBuilder(SolarService solarService, LocationService locationService,
            TideFactDeriver tideFactDeriver,
            BriefingVerdictEvaluator verdictEvaluator,
            WoodlandVerdictEvaluator woodlandVerdictEvaluator,
            TideExtremeRepository tideExtremeRepository,
            EclipseSightAssembler eclipseSightAssembler) {
        this.solarService = solarService;
        this.locationService = locationService;
        this.verdictEvaluator = verdictEvaluator;
        this.woodlandVerdictEvaluator = woodlandVerdictEvaluator;
        this.tideFacts = new BriefingSlotTideFacts(locationService, tideFactDeriver, tideExtremeRepository);
        this.eclipseSightAssembler = eclipseSightAssembler;
    }

    /**
     * Builds a briefing slot for a location at a specific date and event type.
     *
     * @param lw        the location and its fetched forecast data
     * @param date      the target date
     * @param eventType SUNRISE or SUNSET
     * @return the briefing slot, or null if the solar event time cannot be determined
     */
    public BriefingSlot buildSlot(LocationWeather lw, LocalDate date, TargetType eventType) {
        return buildSlot(lw, date, eventType, null);
    }

    /**
     * Builds a briefing slot for a location at a specific date and event type,
     * optionally incorporating solar horizon cloud data.
     *
     * @param lw              the location and its fetched forecast data
     * @param date            the target date
     * @param eventType       SUNRISE or SUNSET
     * @param horizonForecast cloud-only forecast at the solar horizon point (nullable)
     * @return the briefing slot, or null if the solar event time cannot be determined
     */
    public BriefingSlot buildSlot(LocationWeather lw, LocalDate date, TargetType eventType,
            OpenMeteoForecastResponse horizonForecast) {
        return buildSlot(lw, date, eventType, horizonForecast, null, null);
    }

    /**
     * Builds the tide snapshot for a briefing build: one query for every coastal location over the
     * window the dates need.
     *
     * @param locations the build's locations (inland ones are skipped)
     * @param dates     the build's dates, ascending
     * @return the snapshot, covering no locations when none is coastal or there are no dates
     */
    public TideExtremeSnapshot snapshotFor(Collection<LocationEntity> locations,
            List<LocalDate> dates) {
        return tideFacts.snapshotFor(locations, dates);
    }

    /**
     * Builds a briefing slot as the four-argument form does, reading tide extremes from a
     * build-scoped snapshot when one is given.
     *
     * @param lw              the location and its fetched forecast data
     * @param date            the target date
     * @param eventType       SUNRISE or SUNSET
     * @param horizonForecast cloud-only forecast at the solar horizon point (nullable)
     * @param snapshot        the build's tide snapshot, or {@code null} to query per slot
     * @return the briefing slot, or null if the solar event time cannot be determined
     */
    public BriefingSlot buildSlot(LocationWeather lw, LocalDate date, TargetType eventType,
            OpenMeteoForecastResponse horizonForecast, TideExtremeSnapshot snapshot) {
        return buildSlot(lw, date, eventType, horizonForecast, null, snapshot);
    }

    /**
     * Builds a briefing slot as the five-argument form does, also carrying the cloud layers of the
     * anti-sun horizon point so the region gloss can see the canvas on either side.
     *
     * @param lw                   the location and its fetched forecast data
     * @param date                 the target date
     * @param eventType            SUNRISE or SUNSET
     * @param horizonForecast      cloud-only forecast at the event's own horizon point (nullable)
     * @param antiSunHorizonForecast cloud-only forecast at the anti-sun horizon point (nullable)
     * @param snapshot             the build's tide snapshot, or {@code null} to query per slot
     * @return the briefing slot, or null if the solar event time cannot be determined
     */
    public BriefingSlot buildSlot(LocationWeather lw, LocalDate date, TargetType eventType,
            OpenMeteoForecastResponse horizonForecast, OpenMeteoForecastResponse antiSunHorizonForecast,
            TideExtremeSnapshot snapshot) {
        LocationEntity loc = lw.location();
        OpenMeteoForecastResponse forecast = lw.forecast();

        LocalDateTime solarTime;
        try {
            solarTime = eventType == TargetType.SUNRISE
                    ? solarService.sunriseUtc(loc.getLat(), loc.getLon(), date)
                    : solarService.sunsetUtc(loc.getLat(), loc.getLon(), date);
        } catch (Exception e) {
            LOG.debug("Cannot compute {} for {} on {}: {}",
                    eventType, loc.getName(), date, e.getMessage());
            return null;
        }

        // Find nearest hourly slot
        List<String> times = forecast.getHourly().getTime();
        int idx = TimeSlotUtils.findBestIndex(times, solarTime, eventType);
        OpenMeteoForecastResponse.Hourly h = forecast.getHourly();
        HourSample sample = HourSample.at(h, idx);

        // A wood is judged by different rules, because the two subjects invert: flat overcast is a
        // stand-down for a sunset and the ideal under a canopy. Routing here rather than branching
        // inside BriefingVerdictEvaluator keeps one polarity per class — see
        // WoodlandVerdictEvaluator's class javadoc for the four rules that flip.
        //
        // This return is also, deliberately, why a canopy slot never carries an eclipse sight: it
        // exits before the EclipseSightAssembler seam below, the same way BriefingSlot.canopySlot
        // deliberately builds with TideInfo.NONE rather than deriving tide facts for a wood — a
        // dawn race is a sky-photography concern, not a woodland one.
        if (loc.isWoodlandOnly()) {
            return buildWoodlandSlot(loc, solarTime, sample);
        }

        // Extract low cloud for 3 hours leading into the event (earliest first)
        List<Integer> lowCloudTrend = extractLowCloudTrend(h, idx);

        // Tide data from DB (using elevation-based window)
        TideResult tideResult = tideFacts.calculate(loc, solarTime, eventType, snapshot);

        // Horizon layers: sun side (toward the sun) and anti-sun mid/high, sampled once and reused
        // for the clear-sky test, the horizon demotion and the slot's WeatherConditions.
        // Matched by time, not position: the horizon responses are fetched or held separately, so their
        // hours need not start on the same UTC day as the location's forecast.
        HorizonLayers horizon = HorizonLayers.at(horizonForecast, antiSunHorizonForecast, times.get(idx));

        SkyJudgement judgement = judge(loc, sample, lowCloudTrend, horizon, tideResult);
        BriefingSlot slot = assembleSkySlot(loc, solarTime, sample, horizon, tideResult, judgement);

        // The same seam TideInfo rides above: a per-location, per-window fact attached to the
        // finished slot. Null on every night but a catalogued (or simulated) eclipse's own window
        // — see EclipseSightAssembler's class javadoc.
        BriefingSlot.EclipseSight eclipseSight = eclipseSightAssembler.forSlot(loc, date, eventType);
        return eclipseSight == null ? slot : slot.withEclipse(eclipseSight);
    }

    /**
     * The sky verdict for one slot, with the facts the flags need alongside it.
     *
     * @param verdict          the final verdict after every demotion
     * @param buildingDetected whether a building-cloud trend demoted GO to MARGINAL
     * @param tidesNotAligned  whether a tide mismatch overrode the verdict to STANDDOWN
     */
    record SkyJudgement(Verdict verdict, boolean buildingDetected, boolean tidesNotAligned) {
    }

    /**
     * Runs the sky verdict chain: the weather check, each demotion in turn, then the coastal tide
     * override.
     *
     * @param loc           the location
     * @param s             the hour sampled at the event
     * @param lowCloudTrend low cloud leading into the event, earliest first
     * @param horizon       the horizon cloud layers
     * @param tideResult    the slot's tide facts
     * @return the verdict and the flags' inputs
     */
    private SkyJudgement judge(LocationEntity loc, HourSample s, List<Integer> lowCloudTrend,
            HorizonLayers horizon, TideResult tideResult) {
        // Determine weather verdict (base check)
        Verdict verdict = verdictEvaluator.determineVerdict(
                s.lowCloud(), s.precip(), s.visibility(), s.humidity());

        // Demote for mid-cloud blanket (can only make verdict worse)
        verdict = verdictEvaluator.applyMidCloudDemotion(verdict, s.midCloud());

        // Demote for building cloud trend (GO → MARGINAL only)
        boolean buildingDetected = verdict == Verdict.GO;
        verdict = verdictEvaluator.applyCloudTrendDemotion(verdict, lowCloudTrend);
        buildingDetected = buildingDetected && verdict == Verdict.MARGINAL;

        verdict = applyHorizonDemotions(verdict, s, horizon);

        // Coastal tide demotion: if coastal, tide data is present, but the water is not good
        // (not aligned, and not a top-quarter level at the light)
        // → override to STANDDOWN regardless of weather. If tide data is absent (tideState == null),
        // leave the weather-only verdict intact so missing data does not penalise the location.
        //
        // This is a VERDICT label only — since the tide gate lift (2026-09-18,
        // docs/engineering/tide-window-plan.md §6 Q1) it no longer withholds the slot from
        // Claude. A weather stand-down already reached Claude and was rated down with
        // verdict = STANDDOWN (the Gate 2 redesign); a tide-mismatched slot now follows the
        // identical shape — it reaches Claude, TideVisitor's R1 penalty (score 1) is averaged
        // into the star by RatingCombiner, and the region roll-up (BriefingVerdictEvaluator
        // .rollUpVerdict) still counts it as non-viable, which is honest: a 3★ combined rating on
        // a wrong-water beach should not carry a region to GO the way a 4★ sky-only slot would.
        boolean tidesNotAligned = locationService.isCoastal(loc) && tideResult.tideState() != null
                && !tideResult.tideGood() && verdict != Verdict.STANDDOWN;
        return new SkyJudgement(tidesNotAligned ? Verdict.STANDDOWN : verdict,
                buildingDetected, tidesNotAligned);
    }

    /**
     * Applies the two horizon demotions, clear-sky then solar horizon low cloud.
     *
     * @param verdict the verdict so far
     * @param s       the hour sampled at the event
     * @param horizon the horizon cloud layers
     * @return the demoted verdict
     */
    private Verdict applyHorizonDemotions(Verdict verdict, HourSample s, HorizonLayers horizon) {
        // Demote for clear all layers (GO → MARGINAL only), unless the sun's horizon carries a canvas
        Verdict demoted = verdictEvaluator.applyClearSkyDemotion(verdict,
                weatherMetrics(s, horizon, false));

        // Demote for solar horizon low cloud
        if (horizon.sunLow() != null) {
            demoted = verdictEvaluator.applyHorizonCloudDemotion(demoted, horizon.sunLow());
        }
        return demoted;
    }

    private static BriefingVerdictEvaluator.WeatherMetrics weatherMetrics(HourSample s,
            HorizonLayers horizon, boolean buildingTrend) {
        return new BriefingVerdictEvaluator.WeatherMetrics(
                s.lowCloud(), s.precip(), s.visibility(), s.humidity(), s.midCloud(), s.highCloud(),
                buildingTrend, horizon.sunLow(), horizon.sunMid(), horizon.sunHigh());
    }

    /**
     * Builds the finished sky slot: its flags, weather block and tide block.
     *
     * @param loc        the location
     * @param solarTime  the UTC time of the solar event
     * @param s          the hour sampled at the event
     * @param horizon    the horizon cloud layers
     * @param tideResult the slot's tide facts
     * @param judgement  the verdict and the flags' inputs
     * @return the slot, without its eclipse sight
     */
    private BriefingSlot assembleSkySlot(LocationEntity loc, LocalDateTime solarTime, HourSample s,
            HorizonLayers horizon, TideResult tideResult, SkyJudgement judgement) {
        // Build flags
        List<String> flags = verdictEvaluator.buildFlags(
                weatherMetrics(s, horizon, judgement.buildingDetected()),
                tideResult.toContext(judgement.tidesNotAligned()), loc.isMistProne());

        BriefingSlot.WeatherConditions weather = new BriefingSlot.WeatherConditions(
                s.lowCloud(), s.precip(), s.visibility(), s.humidity(), s.temp(), s.apparentTemp(),
                s.weatherCode(), s.windSpeed(), s.midCloud(), s.highCloud(), horizon.sunLow(),
                horizon.sunMid(), horizon.sunHigh(), horizon.antiSunMid(), horizon.antiSunHigh(),
                s.windDirection(), s.precipProbability());

        return new BriefingSlot(loc.getId(), loc.getName(), solarTime, judgement.verdict(),
                weather, tideResult.toTideInfo(), flags);
    }

    /**
     * Builds a slot for a canopy location, using {@link WoodlandVerdictEvaluator}.
     *
     * <p>Shares the {@link BriefingSlot} shape and the {@link Verdict} enum with the sky path — only
     * the rules and the flag wording differ, so everything downstream (roll-ups, the grid, the
     * drill-down) needs no knowledge of the fork. Tide data is not derived: a wood is not coastal,
     * and a tide fact on a woodland card would be noise.
     */
    private BriefingSlot buildWoodlandSlot(LocationEntity loc, LocalDateTime solarTime,
            HourSample s) {
        WoodlandVerdictEvaluator.WoodlandMetrics metrics =
                new WoodlandVerdictEvaluator.WoodlandMetrics(
                        s.lowCloud(), s.midCloud(), s.visibility(), s.precip(), s.windSpeed());

        Verdict verdict = woodlandVerdictEvaluator.determineVerdict(metrics);
        List<String> flags = woodlandVerdictEvaluator.buildFlags(metrics);

        BriefingSlot.WeatherConditions weather = new BriefingSlot.WeatherConditions(
                s.lowCloud(), s.precip(), s.visibility(), s.humidity(), s.temp(), s.apparentTemp(),
                s.weatherCode(), s.windSpeed(), s.midCloud(), s.highCloud(), null, null, null, null, null,
                s.windDirection(), s.precipProbability());

        return BriefingSlot.canopySlot(loc.getId(), loc.getName(), solarTime, verdict, weather,
                flags);
    }

    /**
     * The hourly values a slot reads at the solar event's index.
     *
     * @param lowCloud     low cloud percentage
     * @param midCloud     mid cloud percentage, 0 when the layer is missing
     * @param highCloud    high cloud percentage, 0 when the layer is missing
     * @param precip       precipitation in mm, scaled to two places
     * @param visibility   visibility in metres, truncated
     * @param humidity     relative humidity percentage
     * @param temp         temperature, or null when missing
     * @param apparentTemp apparent temperature, or null when missing
     * @param weatherCode  WMO weather code, or null when missing
     * @param windSpeed    wind speed, scaled to two places
     * @param windDirection wind direction in degrees, or null when missing
     * @param precipProbability chance of precipitation (%), or null when missing
     */
    record HourSample(int lowCloud, int midCloud, int highCloud, BigDecimal precip,
            int visibility, int humidity, Double temp, Double apparentTemp, Integer weatherCode,
            BigDecimal windSpeed, Integer windDirection, Integer precipProbability) {

        /**
         * Reads the sample at an hourly index; the optional layers fall back as documented on the
         * components, the required ones throw as the underlying list does.
         *
         * @param h   the hourly forecast block
         * @param idx the hourly index
         * @return the sample
         */
        static HourSample at(OpenMeteoForecastResponse.Hourly h, int idx) {
            int lowCloud = h.getCloudCoverLow().get(idx);
            int midCloud = valueAt(h.getCloudCoverMid(), idx, 0);
            int highCloud = valueAt(h.getCloudCoverHigh(), idx, 0);
            BigDecimal precip = BigDecimal.valueOf(h.getPrecipitation().get(idx))
                    .setScale(DECIMAL_SCALE, RoundingMode.HALF_UP);
            int visibility = h.getVisibility().get(idx).intValue();
            int humidity = h.getRelativeHumidity2m().get(idx);
            Double temp = valueAt(h.getTemperature2m(), idx, null);
            Double apparentTemp = valueAt(h.getApparentTemperature(), idx, null);
            Integer weatherCode = valueAt(h.getWeatherCode(), idx, null);
            BigDecimal windSpeed = BigDecimal.valueOf(h.getWindSpeed10m().get(idx))
                    .setScale(DECIMAL_SCALE, RoundingMode.HALF_UP);
            Integer windDirection = valueAt(h.getWindDirection10m(), idx, null);
            Integer precipProbability = valueAt(h.getPrecipitationProbability(), idx, null);
            return new HourSample(lowCloud, midCloud, highCloud, precip, visibility, humidity,
                    temp, apparentTemp, weatherCode, windSpeed, windDirection, precipProbability);
        }

        private static <T> T valueAt(List<T> values, int idx, T fallback) {
            return values != null && idx < values.size() ? values.get(idx) : fallback;
        }
    }

    /**
     * The cloud layers sampled at the horizon points, each null when its forecast, layer or
     * element is missing.
     *
     * @param sunLow      low cloud at the sun-side horizon point
     * @param sunMid      mid cloud at the sun-side horizon point
     * @param sunHigh     high cloud at the sun-side horizon point
     * @param antiSunMid  mid cloud at the anti-sun horizon point
     * @param antiSunHigh high cloud at the anti-sun horizon point
     */
    record HorizonLayers(Integer sunLow, Integer sunMid, Integer sunHigh, Integer antiSunMid,
            Integer antiSunHigh) {

        /**
         * Samples both horizon forecasts at one hour. Each response is read where its own time list holds that
         * hour, never at the location forecast's position; a response without the hour reads as absent.
         *
         * @param sunSide cloud-only forecast at the event's own horizon point (nullable)
         * @param antiSun cloud-only forecast at the anti-sun horizon point (nullable)
         * @param hour    the hour, as the location forecast's time list writes it
         * @return the layers
         */
        static HorizonLayers at(OpenMeteoForecastResponse sunSide, OpenMeteoForecastResponse antiSun,
                String hour) {
            int idx = indexOfHour(sunSide, hour);
            int antiIdx = indexOfHour(antiSun, hour);
            return new HorizonLayers(
                    extractLayer(sunSide, OpenMeteoForecastResponse.Hourly::getCloudCoverLow, idx),
                    extractLayer(sunSide, OpenMeteoForecastResponse.Hourly::getCloudCoverMid, idx),
                    extractLayer(sunSide, OpenMeteoForecastResponse.Hourly::getCloudCoverHigh, idx),
                    extractLayer(antiSun, OpenMeteoForecastResponse.Hourly::getCloudCoverMid, antiIdx),
                    extractLayer(antiSun, OpenMeteoForecastResponse.Hourly::getCloudCoverHigh, antiIdx));
        }

        private static int indexOfHour(OpenMeteoForecastResponse response, String hour) {
            if (response == null || response.getHourly() == null || response.getHourly().getTime() == null) {
                return -1;
            }
            return response.getHourly().getTime().indexOf(hour);
        }
    }

    /**
     * Extracts low cloud values for up to 3 hours leading into the event hour.
     *
     * <p>Returns [hour-2, hour-1, eventHour] where available. If the event hour index
     * is near the start of the forecast array, returns fewer hours.
     *
     * @param h   the hourly forecast data
     * @param idx the event hour index
     * @return low cloud values (earliest first, last element is event hour)
     */
    static List<Integer> extractLowCloudTrend(OpenMeteoForecastResponse.Hourly h, int idx) {
        List<Integer> cloudLow = h.getCloudCoverLow();
        if (cloudLow == null || cloudLow.isEmpty()) {
            return List.of();
        }
        int start = Math.max(0, idx - 2);
        return cloudLow.subList(start, idx + 1);
    }

    /**
     * Extracts one cloud layer at a given hour index from a horizon forecast response.
     *
     * @param horizonForecast the cloud-only horizon forecast (nullable)
     * @param layer           the hourly list getter for the layer wanted
     * @param idx             the hourly index to extract
     * @return the layer's percentage, or null if the response, its hourly block, the list, the
     *         index or the element is missing
     */
    static Integer extractLayer(OpenMeteoForecastResponse horizonForecast,
            java.util.function.Function<OpenMeteoForecastResponse.Hourly, List<Integer>> layer, int idx) {
        if (horizonForecast == null || horizonForecast.getHourly() == null) {
            return null;
        }
        List<Integer> values = layer.apply(horizonForecast.getHourly());
        if (values == null || idx < 0 || idx >= values.size()) {
            return null;
        }
        return values.get(idx);
    }

    /**
     * Location and its fetched forecast data (forecast may be null on failure).
     *
     * @param location the location entity
     * @param forecast the Open-Meteo forecast response, or null if fetch failed
     */
    public record LocationWeather(LocationEntity location, OpenMeteoForecastResponse forecast) {
    }
}
