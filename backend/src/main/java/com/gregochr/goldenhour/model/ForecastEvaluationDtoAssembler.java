package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.CloudApproachDetails;
import com.gregochr.goldenhour.entity.DirectionalCloudDetails;
import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.InversionDetails;
import com.gregochr.goldenhour.entity.LunarTideType;
import com.gregochr.goldenhour.entity.StormSurgeDetails;
import com.gregochr.goldenhour.entity.TideDetails;
import com.gregochr.goldenhour.entity.TriageDetails;
import com.gregochr.goldenhour.model.ForecastBluebellLookup.BluebellInfo;
import com.gregochr.goldenhour.model.ForecastWaveLookup.WaveInfo;

import java.time.LocalDateTime;

/**
 * Builds the full {@link ForecastEvaluationDto} for {@link ForecastDtoMapper}: flattens the entity's
 * detail groups and role-shapes the Pro-only fields by tier.
 *
 * <p>Package-private, stateless collaborator of {@link ForecastDtoMapper}; not a Spring bean. The
 * Red Sky and Golden Hour scores, the written why and the tide heights are Pro features, so a LITE
 * reader gets them null ({@link #proOnly}).
 */
final class ForecastEvaluationDtoAssembler {

    private ForecastEvaluationDtoAssembler() {
    }

    /**
     * The golden and blue hour boundaries of a solar row.
     *
     * @param goldenStart golden hour start, or null
     * @param goldenEnd   golden hour end, or null
     * @param blueStart   blue hour start, or null
     * @param blueEnd     blue hour end, or null
     */
    record LightWindows(LocalDateTime goldenStart, LocalDateTime goldenEnd,
            LocalDateTime blueStart, LocalDateTime blueEnd) {
        static final LightWindows NONE = new LightWindows(null, null, null, null);
    }

    /**
     * Role-shapes a Pro-only value: null for a LITE reader, the value otherwise.
     *
     * @param isLiteUser true if the caller is a LITE_USER
     * @param value      the Pro value
     * @param <T>        the value type
     * @return null for LITE, otherwise {@code value}
     */
    static <T> T proOnly(boolean isLiteUser, T value) {
        return isLiteUser ? null : value;
    }

    /**
     * The served stand-down reason: Lite is served the plain GENERIC reason for a tide-misaligned
     * stand-down (tide-light-pro-plan.md A9).
     */
    static TriageReason servedReason(boolean isLiteUser, TriageDetails triage) {
        return isLiteUser ? TriageReason.forLite(triage.getReason()) : triage.getReason();
    }

    /**
     * The served stand-down message. A tide-misaligned stand-down states the water against the light,
     * a Pro fact, so Lite gets no message for it.
     */
    static String servedMessage(boolean isLiteUser, TriageDetails triage) {
        boolean tideReasonHidden = isLiteUser && triage.getReason() == TriageReason.TIDE_MISALIGNED;
        return tideReasonHidden ? null : triage.getMessage();
    }

    /**
     * Builds the DTO from the entity's persisted fields, its flattened detail groups and the resolved
     * lunar, light, bluebell and wave values, shaping the Pro-only fields by tier. Tide heights and
     * the per-location tide match are Pro/Admin only (owner decision 2026-10-26); state, high/low-water
     * times and the surge block stay free for every role.
     */
    static ForecastEvaluationDto assemble(ForecastEvaluationEntity entity, boolean isLiteUser,
            LunarTideType lunarTideType, String lunarPhase, LightWindows light, BluebellInfo bluebell,
            WaveInfo wave) {
        TideDetails tide = TideDetails.orEmpty(entity.getTide());
        DirectionalCloudDetails dc = DirectionalCloudDetails.orEmpty(entity.getDirectionalCloud());
        CloudApproachDetails approach = CloudApproachDetails.orEmpty(entity.getCloudApproach());
        StormSurgeDetails surge = StormSurgeDetails.orEmpty(entity.getSurge());
        InversionDetails inversion = InversionDetails.orEmpty(entity.getInversion());
        TriageDetails triage = TriageDetails.orEmpty(entity.getTriage());
        return new ForecastEvaluationDto(
                entity.getId(), entity.getLocationName(), entity.getLocationLat(), entity.getLocationLon(),
                entity.getTargetDate(), entity.getTargetType(), entity.getForecastRunAt(), entity.getDaysAhead(),
                entity.getRating(), proOnly(isLiteUser, entity.getFierySkyPotential()),
                proOnly(isLiteUser, entity.getGoldenHourPotential()), proOnly(isLiteUser, entity.getSummary()),
                entity.getSolarEventTime(), entity.getAzimuthDeg(), entity.getEvaluationModel(),
                entity.getLowCloud(), entity.getMidCloud(), entity.getHighCloud(), entity.getVisibility(),
                entity.getWindSpeed(), entity.getWindDirection(), entity.getPrecipitation(), entity.getHumidity(),
                entity.getWeatherCode(), entity.getBoundaryLayerHeight(), entity.getShortwaveRadiation(),
                entity.getPm25(), entity.getDust(), entity.getAerosolOpticalDepth(),
                entity.getTemperatureCelsius(), entity.getApparentTemperatureCelsius(),
                entity.getPrecipitationProbabilityPercent(), entity.getDewPointCelsius(),
                tide.getState(), tide.getNextHighTime(), proOnly(isLiteUser, tide.getNextHighHeightMetres()),
                tide.getNextLowTime(), proOnly(isLiteUser, tide.getNextLowHeightMetres()),
                proOnly(isLiteUser, tide.getAligned()),
                dc.getSolarLow(), dc.getSolarMid(), dc.getSolarHigh(),
                dc.getAntisolarLow(), dc.getAntisolarMid(), dc.getAntisolarHigh(),
                approach.getSolarTrendEventLowCloud(), approach.getSolarTrendEarliestLowCloud(),
                approach.getSolarTrendBuilding(), approach.getUpwindCurrentLowCloud(),
                approach.getUpwindEventLowCloud(), approach.getUpwindDistanceKm(),
                lunarTideType, lunarPhase,
                surge.getTotalMetres(), surge.getPressureMetres(), surge.getWindMetres(), surge.getRiskLevel(),
                surge.getAdjustedRangeMetres(), surge.getAstronomicalRangeMetres(),
                inversion.getScore(), inversion.getPotential(),
                light.goldenStart(), light.goldenEnd(), light.blueStart(), light.blueEnd(),
                bluebell.score(), bluebell.summary(), bluebell.exposure(),
                servedReason(isLiteUser, triage), servedMessage(isLiteUser, triage),
                proOnly(isLiteUser, entity.getHeadline()), wave.waveHeightMetres(), wave.seaState(),
                entity.getMistPotential(), null);
    }
}
