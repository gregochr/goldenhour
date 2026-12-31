package com.gregochr.goldenhour.service.evaluation;

import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.entity.BluebellExposure;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.service.BluebellConditionService;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/**
 * Forty invented spring slots at an invented wood for the one-off bluebell-versus-woodland comparison
 * (docs/engineering/place-highlights-plan.md section 6). Never merged.
 */
final class BluebellComparisonCases {

    static final String WOOD = "Example Wood";

    private static final LocalDate FIRST_DAY = LocalDate.of(2027, 4, 18);

    private BluebellComparisonCases() {
    }

    /**
     * One invented slot.
     *
     * @param label      short label
     * @param borderline designed to sit on the 3-or-4 star line
     * @param day        days after 18 April (0 to 30)
     * @param event      sunrise or sunset
     * @param low        low cloud %
     * @param mid        mid cloud %
     * @param high       high cloud %
     * @param visibility metres
     * @param windMs     wind speed in m/s
     * @param rainMm     rain at the slot, mm
     * @param beforeMm   rain in the preceding hours, mm
     * @param temp       temperature C
     * @param dew        dew point C
     */
    record Case(String label, boolean borderline, int day, TargetType event, int low, int mid, int high,
            int visibility, double windMs, double rainMm, double beforeMm, double temp, double dew) {

        /** Relative humidity consistent with the temperature and dew point (Magnus). */
        int humidity() {
            return (int) Math.round(100 * Math.exp(17.625 * dew / (243.04 + dew)
                    - 17.625 * temp / (243.04 + temp)));
        }

        /** Approximate north-of-England event time in UTC on the case's date. */
        LocalDateTime eventTime() {
            LocalDate date = FIRST_DAY.plusDays(day);
            return event == TargetType.SUNRISE
                    ? date.atTime(5, 2).minusMinutes(Math.round(day * 2.1))
                    : date.atTime(19, 8).plusMinutes(Math.round(day * 1.9));
        }

        /** The one snapshot fed to both prompts, with the real woodland-exposure condition score. */
        AtmosphericData data() {
            AtmosphericData base = TestAtmosphericData.builder()
                    .locationName(WOOD)
                    .solarEventTime(eventTime())
                    .targetType(event)
                    .lowCloud(low).midCloud(mid).highCloud(high)
                    .visibility(visibility)
                    .windSpeed(BigDecimal.valueOf(windMs).setScale(2))
                    .precipitation(BigDecimal.valueOf(rainMm).setScale(2))
                    .precedingPrecipitationMm(beforeMm)
                    .humidity(humidity())
                    .temperature(temp)
                    .dewPoint(dew)
                    .build();
            return base.withBluebellConditionScore(
                    new BluebellConditionService().score(base, BluebellExposure.WOODLAND));
        }
    }

    private static Case am(String label, boolean borderline, int day, int low, int mid, int high,
            int vis, double wind, double rain, double before, double temp, double dew) {
        return new Case(label, borderline, day, TargetType.SUNRISE, low, mid, high, vis, wind, rain,
                before, temp, dew);
    }

    private static Case pm(String label, boolean borderline, int day, int low, int mid, int high,
            int vis, double wind, double rain, double before, double temp, double dew) {
        return new Case(label, borderline, day, TargetType.SUNSET, low, mid, high, vis, wind, rain,
                before, temp, dew);
    }

    static List<Case> all() {
        return List.of(
                // label, borderline, day, low, mid, high, vis, wind, rain, before, temp, dew
                am("Mist, low sun, still", false, 8, 5, 5, 10, 900, 0.8, 0, 0, 5.0, 4.8),
                am("Mist, low sun, light air", false, 16, 10, 0, 20, 1800, 1.8, 0, 0, 6.5, 6.0),
                am("Thin mist, high cloud, still", true, 24, 0, 10, 70, 4200, 1.2, 0, 0, 7.5, 6.3),
                am("Mist under broken low cloud", true, 2, 45, 10, 10, 2500, 2.4, 0, 0, 4.5, 3.7),
                am("Fog very thick, still", false, 6, 90, 0, 0, 50, 0.4, 0, 0, 4.0, 4.0),
                am("Fog dense, clear above", false, 20, 20, 0, 0, 90, 0.6, 0, 0, 5.5, 5.4),
                am("Fog heavy, just resolving", true, 27, 70, 0, 0, 180, 1.0, 0, 0, 7.0, 6.9),
                am("Soft bright overcast, still", true, 4, 10, 80, 40, 22000, 1.0, 0, 0, 7.0, 3.5),
                am("Soft bright overcast, calm and clear air", true, 12, 5, 90, 20, 35000, 1.6, 0, 0, 8.5, 4.5),
                am("Soft white overcast, near still", false, 22, 40, 55, 30, 18000, 2.0, 0, 0, 9.0, 5.5),
                pm("Soft bright overcast evening, still", true, 18, 15, 75, 30, 25000, 1.4, 0, 0, 13.0, 7.0),
                am("Bright overcast, light breeze", true, 9, 20, 75, 40, 28000, 3.6, 0, 0, 8.0, 3.5),
                am("Bright overcast, moderate breeze", true, 15, 25, 70, 20, 30000, 5.2, 0, 0, 9.0, 4.0),
                pm("Bright overcast evening, breezy", true, 25, 30, 60, 30, 26000, 6.5, 0, 0, 12.5, 6.0),
                am("Dark heavy overcast, still", true, 3, 100, 90, 60, 12000, 1.2, 0, 0, 6.5, 4.5),
                am("Dark overcast, murky, light air", true, 19, 95, 95, 80, 7000, 2.6, 0, 0, 8.0, 6.5),
                pm("Dark overcast evening", false, 29, 100, 100, 90, 9000, 3.2, 0, 0, 11.0, 8.0),
                am("Hard clear sunrise, still", true, 1, 0, 0, 0, 40000, 1.0, 0, 0, 3.0, -0.5),
                am("Hard clear sunrise, breezy", false, 14, 0, 0, 5, 45000, 4.8, 0, 0, 6.0, 0.0),
                am("Clear sunrise, thin high veil", true, 28, 0, 5, 45, 32000, 1.5, 0, 0, 8.0, 3.0),
                pm("Hard clear evening, still", false, 7, 0, 0, 0, 42000, 1.6, 0, 0, 12.0, 2.0),
                pm("Hard clear evening, breezy", false, 21, 5, 0, 0, 38000, 5.5, 0, 0, 14.0, 4.0),
                am("Broken cloud, sun dappling", true, 26, 45, 10, 20, 30000, 2.2, 0, 0, 8.5, 3.5),
                am("Gusty, bright overcast", false, 5, 30, 70, 30, 24000, 8.5, 0, 0, 8.0, 3.0),
                am("Gusty, clear sun", false, 17, 5, 5, 10, 35000, 9.5, 0, 0, 7.5, 1.0),
                am("Gusty, dark overcast", false, 23, 90, 80, 50, 15000, 11.0, 0, 0, 9.5, 5.5),
                am("Gale, overcast", false, 10, 85, 80, 60, 14000, 17.0, 0, 0, 8.0, 4.0),
                am("Gale with rain", false, 13, 100, 90, 70, 6000, 19.5, 1.8, 2.5, 8.5, 7.0),
                am("Steady light rain, still", false, 11, 95, 85, 60, 8000, 1.8, 0.6, 1.5, 7.5, 6.8),
                am("Steady heavy rain", false, 30, 100, 100, 80, 3500, 4.0, 2.8, 5.0, 9.0, 8.5),
                pm("Steady rain evening, breezy", false, 0, 100, 95, 70, 7000, 6.0, 1.2, 3.0, 9.0, 7.5),
                am("Rain just stopped, bright overcast still", false, 6, 25, 75, 30, 25000, 1.2, 0, 2.2, 7.5, 6.0),
                am("Rain just stopped, clearing with low sun", true, 18, 20, 20, 30, 35000, 2.0, 0, 3.0, 7.0, 5.5),
                am("Rain just stopped, dull and breezy", true, 27, 90, 70, 40, 14000, 5.8, 0, 1.4, 9.5, 8.0),
                am("Passing light shower", true, 12, 50, 50, 30, 18000, 3.0, 0.2, 0.6, 8.0, 5.5),
                am("Heavy shower, sun nearby", false, 24, 60, 30, 20, 10000, 5.0, 2.2, 0.8, 9.0, 6.5),
                am("Humid, still, no mist yet", true, 15, 30, 40, 30, 9000, 0.7, 0, 0, 7.0, 6.2),
                pm("Humid still evening, hazy", true, 22, 15, 35, 50, 8000, 1.0, 0, 0, 14.0, 11.8),
                am("Dry, still, part cloud", true, 9, 20, 35, 20, 33000, 1.1, 0, 0, 6.0, 0.5),
                am("Dry, still, mostly cloudy", true, 29, 35, 60, 20, 30000, 1.5, 0, 0, 10.0, 3.0));
    }
}
