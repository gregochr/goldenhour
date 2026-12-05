package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.ForecastScoreEntity;
import com.gregochr.goldenhour.entity.ForecastType;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.repository.ForecastScoreRepository;
import com.gregochr.goldenhour.service.EvaluationViewService;

import java.time.Instant;
import java.time.LocalDate;
import java.util.Map;

/**
 * Resolves the bluebell fields ({@link ForecastEvaluationDto}'s score, summary and exposure) that
 * {@link ForecastDtoMapper} serves on a bluebell-site row during the season.
 *
 * <p>Package-private collaborator of {@link ForecastDtoMapper}, constructed by it; not a Spring bean.
 * The score is the Claude BLUEBELL rating (1-5) read from {@code forecast_score}, not the legacy
 * deterministic 0-10 condition score (dropped in V112). A nightly Gate 4 stability skip retracts the
 * component exactly as it retracts a {@code cached_evaluation}/{@code forecast_evaluation} rating, by
 * the same primitive {@code SlotSignalReader} uses on the hot-topic read path.
 */
final class ForecastBluebellLookup {

    private final SeasonalWindow bluebellSeason;
    private final ForecastScoreRepository forecastScoreRepository;

    /**
     * The bluebell fields for one row.
     *
     * @param score    the Claude BLUEBELL rating, or null
     * @param summary  the BLUEBELL component summary, or null
     * @param exposure the location's bluebell exposure name, or null
     */
    record BluebellInfo(Integer score, String summary, String exposure) {
        static final BluebellInfo NONE = new BluebellInfo(null, null, null);
    }

    /**
     * Constructs the lookup.
     *
     * @param bluebellSeason          the configured bluebell season window
     * @param forecastScoreRepository source of the Claude BLUEBELL rating (1-5)
     */
    ForecastBluebellLookup(SeasonalWindow bluebellSeason, ForecastScoreRepository forecastScoreRepository) {
        this.bluebellSeason = bluebellSeason;
        this.forecastScoreRepository = forecastScoreRepository;
    }

    /**
     * Resolves the bluebell fields for a row. Populated only in season for a bluebell site; the
     * component lookup additionally needs a persisted location id and a target type, so it runs only
     * for the handful of bluebell-site rows in season.
     *
     * @param entity         the forecast evaluation entity
     * @param stabilitySkips the preloaded stability-skip map, or a single-date load on the single-row path
     * @return the bluebell fields, or {@link BluebellInfo#NONE}
     */
    BluebellInfo resolve(ForecastEvaluationEntity entity, Map<String, Instant> stabilitySkips) {
        LocationEntity loc = entity.getLocation();
        if (!isInSeasonBluebellSite(loc, entity.getTargetDate())) {
            return BluebellInfo.NONE;
        }
        Integer score = null;
        String summary = null;
        if (loc.getId() != null && entity.getTargetType() != null) {
            ForecastScoreEntity row = forecastScoreRepository.findComponent(
                    ForecastType.BLUEBELL, loc.getId(), entity.getTargetDate(),
                    entity.getTargetType()).orElse(null);
            // row's own evaluatedAt, not entity.getForecastRunAt(): the two rows are written by
            // different passes and can carry different instants for the same slot.
            if (row != null && !isRetracted(row, entity.getLocationName(), entity.getTargetDate(),
                    entity.getTargetType(), stabilitySkips)) {
                score = row.getScore();
                summary = row.getSummary();
            }
        }
        String exposure = loc.getBluebellExposure() != null ? loc.getBluebellExposure().name() : null;
        return new BluebellInfo(score, summary, exposure);
    }

    private boolean isInSeasonBluebellSite(LocationEntity loc, LocalDate date) {
        return loc != null && loc.getLocationType() != null
                && loc.getLocationType().contains(LocationType.BLUEBELL)
                && date != null
                && bluebellSeason.isActive(date);
    }

    /**
     * Whether a BLUEBELL component row must be treated as absent because a nightly Gate 4 stability
     * skip stands against its slot and postdates it.
     *
     * @param row            the BLUEBELL component row
     * @param locationName   the row's location name (the skip map's join key)
     * @param date           the row's evaluation date
     * @param eventType      the row's event type
     * @param stabilitySkips the preloaded stability-skip map
     * @return true if the row predates its slot's most recent stability skip
     */
    static boolean isRetracted(ForecastScoreEntity row, String locationName, LocalDate date,
            TargetType eventType, Map<String, Instant> stabilitySkips) {
        if (stabilitySkips.isEmpty()) {
            return false;
        }
        Instant latestSkip = stabilitySkips.get(
                EvaluationViewService.stabilitySkipKey(locationName, date, eventType));
        return EvaluationViewService.isRetractedByStabilitySkip(row.getEvaluatedAt(), latestSkip);
    }
}
