package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.AuroraForecastResultEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.repository.AuroraForecastResultRepository;
import com.gregochr.goldenhour.repository.ForecastEvaluationRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.SlotAtmosphereRepository;
import com.gregochr.goldenhour.repository.SnowStateRepository;
import com.gregochr.goldenhour.repository.TideExtremeRepository;

import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;

/**
 * Every source {@link TopicDailyLogJob} reads, one method per topic group, each returning that night's
 * per-region {@link TopicReading}s and writing nothing. The job constructs it and owns the writing
 * ({@code persist}), the per-group failure handling and the scheduler report.
 *
 * <p>DUST/STORM_SURGE, INVERSION_CALC/MIST_CALC, SNOW and the tides each have their own reader class; AURORA
 * and NLC, which are a few lines each, live here. The per-topic source choice and its "unmeasured logs nothing"
 * rule are documented on {@link TopicDailyLogJob} and on each reader.
 */
final class TopicReadings {

    private final EvaluationTopicReader evaluationReader;
    private final SlotAtmosphereTopicReader slotReader;
    private final SnowTopicReader snowReader;
    private final TideTopicReader tideReader;
    private final AuroraForecastResultRepository auroraForecastResultRepository;
    private final NlcClarityService nlcClarityService;
    private final RegionService regionService;

    /**
     * Constructs the readings facade and its readers.
     *
     * @param forecastEvaluationRepository   the complete-population source for DUST and STORM_SURGE
     * @param slotAtmosphereRepository       the readings source for INVERSION_CALC and MIST_CALC
     * @param snowStateRepository            the modelled point snowpack for SNOW
     * @param tideExtremeRepository          stored tide extremes for SPRING_TIDE/KING_TIDE
     * @param tideService                    per-location spring-tide height threshold
     * @param lunarPhaseService              decides the SPRING_TIDE vs KING_TIDE label (never height)
     * @param locationRepository             the coastal and enabled rosters
     * @param auroraForecastResultRepository admin-triggered nightly aurora results
     * @param nlcClarityService              the NLC season boundary predicate
     * @param regionService                  the full region roster (for NLC's uniform sweep)
     */
    TopicReadings(ForecastEvaluationRepository forecastEvaluationRepository,
            SlotAtmosphereRepository slotAtmosphereRepository,
            SnowStateRepository snowStateRepository,
            TideExtremeRepository tideExtremeRepository,
            TideService tideService,
            LunarPhaseService lunarPhaseService,
            LocationRepository locationRepository,
            AuroraForecastResultRepository auroraForecastResultRepository,
            NlcClarityService nlcClarityService,
            RegionService regionService) {
        this.evaluationReader = new EvaluationTopicReader(forecastEvaluationRepository);
        this.slotReader = new SlotAtmosphereTopicReader(slotAtmosphereRepository);
        this.snowReader = new SnowTopicReader(locationRepository, snowStateRepository);
        this.tideReader = new TideTopicReader(locationRepository, tideExtremeRepository, tideService,
                lunarPhaseService);
        this.auroraForecastResultRepository = auroraForecastResultRepository;
        this.nlcClarityService = nlcClarityService;
        this.regionService = regionService;
    }

    /**
     * DUST and STORM_SURGE, from one {@code forecast_evaluation} query.
     *
     * @param date the UK civil date
     * @return both readings
     */
    EvaluationTopicReader.Readings dustAndStormSurge(LocalDate date) {
        return evaluationReader.read(date);
    }

    /**
     * INVERSION_CALC.
     *
     * @param date the UK civil date
     * @return the readings by region id
     */
    Map<Long, TopicReading> inversion(LocalDate date) {
        return slotReader.inversion(date);
    }

    /**
     * MIST_CALC.
     *
     * @param date the UK civil date
     * @return the readings by region id
     */
    Map<Long, TopicReading> mist(LocalDate date) {
        return slotReader.mist(date);
    }

    /**
     * SNOW.
     *
     * @param date the UK civil date
     * @return the readings by region id
     */
    Map<Long, TopicReading> snow(LocalDate date) {
        return snowReader.read(date);
    }

    /**
     * SPRING_TIDE or KING_TIDE.
     *
     * @param date the UK civil date
     * @return the night's readings and label, or empty when there is no coastal location
     */
    Optional<TideTopicReader.TideNight> tides(LocalDate date) {
        return tideReader.read(date);
    }

    /**
     * AURORA: only regions with a stored, non-simulated result for the night have an entry (no row is
     * unmeasured, never false); present when the stored alert level is alert-worthy. Intensity is always
     * {@code null}.
     *
     * @param date the UK civil date
     * @return the readings by region id, in first-seen order
     */
    Map<Long, TopicReading> aurora(LocalDate date) {
        Map<Long, TopicReading> byRegion = new LinkedHashMap<>();
        for (AuroraForecastResultEntity row : auroraForecastResultRepository
                .findByForecastDateAndSimulatedFalseFetchingLocation(date)) {
            Long regionId = TopicReading.regionIdOf(row.getLocation());
            if (regionId == null) {
                continue;
            }
            TopicReading reading = TopicReading.of(byRegion, regionId);
            if (isAlertWorthy(row.getAlertLevel())) {
                reading.markPresent();
            }
        }
        return byRegion;
    }

    /**
     * NLC: presence is whether the date falls within the NLC season, the same for every region that has an id
     * (the season is not region-specific). Intensity is always {@code null}.
     *
     * @param date the UK civil date
     * @return the readings by region id, in roster order
     */
    Map<Long, TopicReading> nlc(LocalDate date) {
        boolean inSeason = nlcClarityService.isNlcSeason(date);
        Map<Long, TopicReading> byRegion = new LinkedHashMap<>();
        for (RegionEntity region : regionService.findAll()) {
            if (region.getId() == null) {
                continue;
            }
            TopicReading reading = new TopicReading();
            reading.setPresent(inSeason);
            byRegion.put(region.getId(), reading);
        }
        return byRegion;
    }

    private static boolean isAlertWorthy(String alertLevel) {
        if (alertLevel == null) {
            return false;
        }
        try {
            return AlertLevel.valueOf(alertLevel).isAlertWorthy();
        } catch (IllegalArgumentException e) {
            return false;
        }
    }
}
