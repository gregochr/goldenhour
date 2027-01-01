package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.config.LowCloudBlendProperties;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixture;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixtures;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.BlendedCloud;
import com.gregochr.goldenhour.model.CloudApproachData;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.DirectionalCloudData;
import com.gregochr.goldenhour.model.LowCloudBlendRecord;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.model.SolarCloudTrend;
import com.gregochr.goldenhour.model.UpwindCloudSample;
import com.gregochr.goldenhour.service.evaluation.PromptBuilder;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import java.util.List;
import java.util.Map;
import java.util.Set;

import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.AZIMUTH;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.LAT;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.LON;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.NOW;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.SUNSET;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.WIND_FROM;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.cells;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.flat;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.points;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.put;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.response;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.upwindPoint;
import static org.assertj.core.api.Assertions.assertThat;

/**
 * The {@code rescue} swap (low-cloud-blend-rescue-plan.md §3): every sun-side low-cloud figure of a
 * rescued slot comes from the blend, together, and nothing else changes.
 */
class LowCloudBlendSwapTest {

    private static final int CONE_BLEND = 30;
    private static final int FAR_BLEND = 45;
    private static final int UPWIND_BLEND = 20;

    private static LowCloudBlendStep step(String mode) {
        LowCloudBlendProperties properties = new LowCloudBlendProperties();
        properties.setMode(mode);
        return new LowCloudBlendStep(properties, new WeatherTriageEvaluator());
    }

    private static LocationEntity location(LocationType type) {
        return LocationEntity.builder().id(1L).name("Bamburgh").lat(LAT).lon(LON)
                .locationType(Set.of(type)).build();
    }

    /** Every sun-side figure differs from the blend's, and every other figure is distinct. */
    private static DirectionalCloudData directional(int met, Integer far) {
        return new DirectionalCloudData(met, 41, 42, 43, 44, 45, far, 46, 47, 48, 49, 50,
                51, 52, 53, 54, 55, 56, 57, 58);
    }

    private static CloudApproachData approach(boolean withUpwind) {
        SolarCloudTrend trend = new SolarCloudTrend(List.of(
                new SolarCloudTrend.SolarCloudSlot(3, 97, 33, 34),
                new SolarCloudTrend.SolarCloudSlot(0, 73, 33, 34)));
        return new CloudApproachData(trend, withUpwind ? new UpwindCloudSample(99, WIND_FROM, 71, 69) : null);
    }

    private static AtmosphericData data(DirectionalCloudData directional, CloudApproachData approach) {
        TestAtmosphericData builder = TestAtmosphericData.builder().solarEventTime(SUNSET)
                .targetType(LowCloudBlendFixtures.TARGET).windDirection(WIND_FROM)
                .windSpeed(java.math.BigDecimal.valueOf(LowCloudBlendFixtures.WIND_SPEED))
                .directionalCloud(directional);
        return builder.cloudApproach(approach).build();
    }

    /** Cone points blend to 30, the far point to 45 and the upwind point to 20. */
    private static Map<String, OpenMeteoForecastResponse> blendCells() {
        Map<String, OpenMeteoForecastResponse> cells = cells(response(90, 40, 30, flat(CONE_BLEND)));
        put(cells, points().get(DirectionalSamplingGeometry.FAR_SOLAR_POINT_INDEX),
                response(90, 40, 30, flat(FAR_BLEND)));
        put(cells, upwindPoint(), response(90, 40, 30, flat(UPWIND_BLEND)));
        return cells;
    }

    private static AtmosphericData apply(String mode, AtmosphericData data, int daysAhead, LocationType type,
            Map<String, OpenMeteoForecastResponse> cells) {
        return step(mode).apply(data, location(type), daysAhead,
                new ForecastDataAugmentor.SolarPoint(LAT, LON, AZIMUTH, SUNSET), NOW, new CloudPointCache(cells));
    }

    private static AtmosphericData rescue(AtmosphericData data) {
        return apply("rescue", data, 1, LocationType.LANDSCAPE, blendCells());
    }

    @Test
    @DisplayName("every figure of the table in section 3 is swapped together and nothing else changes")
    void everySunSideFigure() {
        AtmosphericData today = data(directional(87, 83), approach(true));
        BlendedCloud blend = LowCloudBlendReader.read(new CloudPointCache(blendCells()),
                new DirectionalCloudFetcher.ApproachQuery(LAT, LON, AZIMUTH, SUNSET, NOW,
                        LowCloudBlendFixtures.TARGET, WIND_FROM, LowCloudBlendFixtures.WIND_SPEED), 1).orElseThrow();

        AtmosphericData result = rescue(today);

        int cone = LowCloudBlend.Tables.ONE_DAY.cone(CONE_BLEND);
        int far = LowCloudBlend.Tables.ONE_DAY.far(FAR_BLEND);
        assertThat(result.directionalCloud()).isEqualTo(new DirectionalCloudData(cone, 41, 42, 43, 44, 45, far,
                46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58));
        assertThat(result.cloudApproach()).isEqualTo(new CloudApproachData(blend.trend(), blend.upwind()));
        assertThat(blend.trend().slots().getLast().lowCloudPercent()).isEqualTo(cone);
        assertThat(blend.upwind().currentLowCloudPercent())
                .isEqualTo(LowCloudBlend.Tables.ONE_DAY.far(UPWIND_BLEND));
        int upwind = LowCloudBlend.Tables.ONE_DAY.far(UPWIND_BLEND);
        assertThat(result.lowCloudBlend()).isEqualTo(new LowCloudBlendRecord(87, cone, far, true,
                new LowCloudBlendRecord.Approach(cone, cone, cone, upwind, upwind), 83, true));
        assertThat(result.withDirectionalCloud(today.directionalCloud())
                .withCloudApproach(today.cloudApproach()).withLowCloudBlend(null)).isEqualTo(today);
    }

    @Test
    @DisplayName("Claude's message for a rescued slot holds none of today's low-cloud figures")
    void rescuedPromptHasNoneOfTodaysFigures() {
        AtmosphericData today = data(directional(87, 83), approach(true));
        PromptBuilder builder = new PromptBuilder();
        assertThat(builder.buildUserMessage(today)).contains("87%", "83%", "97%", "73%", "71%", "69%");

        String message = builder.buildUserMessage(rescue(today));

        assertThat(message).doesNotContain("87%", "83%", "97%", "73%", "71%", "69%");
        assertThat(message).contains(LowCloudBlend.Tables.ONE_DAY.cone(CONE_BLEND) + "%",
                LowCloudBlend.Tables.ONE_DAY.far(FAR_BLEND) + "%");
    }

    @ParameterizedTest
    @ValueSource(strings = {"off", "record"})
    @DisplayName("off and record send the message of today, byte for byte, for a slot rescue would swap")
    void otherModesChangeNoReading(String mode) {
        AtmosphericData today = data(directional(87, 83), approach(true));

        AtmosphericData result = apply(mode, today, 1, LocationType.LANDSCAPE, blendCells());

        assertThat(result.withLowCloudBlend(null)).isEqualTo(today);
        assertThat(new PromptBuilder().buildUserMessage(result))
                .isEqualTo(new PromptBuilder().buildUserMessage(today));
    }

    @Test
    @DisplayName("an upwind sample the blend lacks is dropped, and one today lacks is not added")
    void upwind() {
        Map<String, OpenMeteoForecastResponse> noUpwind = blendCells();
        noUpwind.put(com.gregochr.goldenhour.model.CloudPointCache.gridKey(upwindPoint()[0], upwindPoint()[1]),
                response(90, 40, 30, null));

        AtmosphericData dropped = apply("rescue", data(directional(87, 83), approach(true)), 1,
                LocationType.LANDSCAPE, noUpwind);
        AtmosphericData notAdded = rescue(data(directional(87, 83), approach(false)));

        assertThat(dropped.cloudApproach().upwindSample()).isNull();
        assertThat(dropped.cloudApproach().solarTrend().slots().getLast().lowCloudPercent())
                .isEqualTo(LowCloudBlend.Tables.ONE_DAY.cone(CONE_BLEND));
        assertThat(notAdded.cloudApproach().upwindSample()).isNull();
    }

    @Test
    @DisplayName("approach data, or a trend, that is null today stays null")
    void absentApproachStaysAbsent() {
        assertThat(rescue(data(directional(87, 83), null)).cloudApproach()).isNull();
        AtmosphericData noTrend = rescue(data(directional(87, 83),
                new CloudApproachData(null, new UpwindCloudSample(99, WIND_FROM, 71, 69))));
        assertThat(noTrend.cloudApproach().solarTrend()).isNull();
        assertThat(noTrend.cloudApproach().upwindSample().currentLowCloudPercent())
                .isEqualTo(LowCloudBlend.Tables.ONE_DAY.far(UPWIND_BLEND));
        assertThat(noTrend.directionalCloud().solarLowCloudPercent())
                .isEqualTo(LowCloudBlend.Tables.ONE_DAY.cone(CONE_BLEND));
    }

    @Test
    @DisplayName("a thin strip over 80 is rescued, and one at 75 was never refused")
    void thinStrip() {
        AtmosphericData over = data(directional(85, 20), approach(true));
        AtmosphericData under = data(directional(75, 20), approach(true));

        assertThat(rescue(over).directionalCloud().solarLowCloudPercent())
                .isEqualTo(LowCloudBlend.Tables.ONE_DAY.cone(CONE_BLEND));
        assertThat(rescue(under).withLowCloudBlend(null)).isEqualTo(under);
    }

    @ParameterizedTest
    @CsvSource({"2, LANDSCAPE", "-1, LANDSCAPE", "0, WOODLAND"})
    @DisplayName("two days out, a past slot and a wood keep today's readings")
    void notSwapped(int daysAhead, LocationType type) {
        AtmosphericData today = data(directional(87, 83), approach(true));

        assertThat(apply("rescue", today, daysAhead, type, blendCells()).withLowCloudBlend(null))
                .isEqualTo(today);
    }

    @Test
    @DisplayName("a masked point, a missing trend hour and a blend over 60 keep today's readings")
    void noBlendNoSwap() {
        AtmosphericData today = data(directional(87, 83), approach(true));
        Map<String, OpenMeteoForecastResponse> masked = blendCells();
        put(masked, points().get(0), response(90, 40, 30, null));
        Map<String, OpenMeteoForecastResponse> gap = blendCells();
        List<Integer> hours = flat(CONE_BLEND);
        hours.set(1, null);
        put(gap, points().get(1), response(90, 40, 30, hours));
        Map<String, OpenMeteoForecastResponse> cloudy = cells(response(90, 40, 30, flat(80)));

        for (Map<String, OpenMeteoForecastResponse> cells : List.of(masked, gap, cloudy)) {
            assertThat(apply("rescue", today, 0, LocationType.LANDSCAPE, cells).withLowCloudBlend(null))
                    .isEqualTo(today);
        }
    }

    @Test
    @DisplayName("a failure during the swap leaves the readings whole, never half swapped")
    void failedSwapIsNoSwap() {
        AtmosphericData today = data(directional(87, 83), approach(true));

        assertThat(LowCloudBlendStep.swap(today, new BlendedCloud(40, 30, null, null),
                location(LocationType.LANDSCAPE)).cloudApproach().solarTrend()).isNull();
        assertThat(LowCloudBlendStep.swap(today, null, location(LocationType.LANDSCAPE))).isSameAs(today);
    }

    @Test
    @DisplayName("the Sky Eval fixtures carry no blend, so their messages are what they were")
    void skyEvalFixturesBypassTheBlend() {
        PromptBuilder builder = new PromptBuilder();
        for (SkyRatingEvalFixture fixture : SkyRatingEvalFixtures.ALL) {
            AtmosphericData loaded = SkyRatingEvalFixtures.load(fixture);
            assertThat(loaded.lowCloudBlend()).as(fixture.name()).isNull();
            AtmosphericData passed = step("rescue").apply(loaded, location(LocationType.LANDSCAPE), 0,
                    new ForecastDataAugmentor.SolarPoint(LAT, LON, AZIMUTH, SUNSET), NOW, null);
            assertThat(builder.buildUserMessage(passed)).as(fixture.name())
                    .isEqualTo(builder.buildUserMessage(loaded));
        }
    }
}
