package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.DirectionalCloudData;
import com.gregochr.goldenhour.model.LowCloudBlendRecord;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.Set;

import static com.gregochr.goldenhour.service.LowCloudBlendSettingsFixtures.fixed;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.AZIMUTH;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.LAT;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.LON;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.NOW;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.SUNSET;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.cells;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.flat;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.response;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

/**
 * Unit tests for {@link LowCloudBlendStep}: each condition of the rescue rule on its own.
 *
 * <p>With every cone point blending to 48 the cone table gives exactly 60, and 49 gives 61
 * ({@code table_cone[48] = 60}).
 */
class LowCloudBlendStepTest {

    /** {@code table_cone[48] = 60}. */
    private static final int BLEND_GIVING_60 = 48;

    /** {@code table_cone[49] = 61}. */
    private static final int BLEND_GIVING_61 = 49;

    private static LowCloudBlendStep recorder(String mode) {
        return new LowCloudBlendStep(fixed(mode, "off"), new WeatherTriageEvaluator());
    }

    private static LocationEntity location(LocationType... types) {
        return LocationEntity.builder().id(1L).name("Bamburgh").lat(LAT).lon(LON)
                .locationType(Set.of(types)).build();
    }

    private static AtmosphericData data(int met, Integer far) {
        return TestAtmosphericData.builder().solarEventTime(SUNSET).targetType(LowCloudBlendFixtures.TARGET)
                .directionalCloud(new DirectionalCloudData(met, 10, 10, 10, 10, 10, far)).build();
    }

    private static CloudPointCache cache(int blend) {
        return new CloudPointCache(cells(response(90, 40, 30, flat(blend))));
    }

    private static LowCloudBlendRecord record(AtmosphericData data, int daysAhead, CloudPointCache cache) {
        return recorder("record").apply(data, location(LocationType.LANDSCAPE), daysAhead,
                new ForecastDataAugmentor.SolarPoint(LAT, LON, AZIMUTH, SUNSET), NOW, cache).lowCloudBlend();
    }

    @Test
    @DisplayName("a refused slot for today with a blended cone of 60 would be rescued, and every figure is kept")
    void rescue() {
        LowCloudBlendRecord record = record(data(85, 85), 0, cache(BLEND_GIVING_60));

        int far = LowCloudBlend.Tables.ONE_DAY.far(BLEND_GIVING_60);
        assertThat(record).isEqualTo(new LowCloudBlendRecord(85, 60, far, true,
                new LowCloudBlendRecord.Approach(60, 60, 60, null, null), 85, false));
    }

    @Test
    @DisplayName("a blended cone of 61 is not a rescue")
    void coneOver60() {
        assertThat(record(data(85, 85), 0, cache(BLEND_GIVING_61)).rescue()).isFalse();
    }

    @ParameterizedTest
    @CsvSource({"-1, false", "0, true", "1, true"})
    @DisplayName("today and tomorrow are rescued, never a past slot")
    void horizon(int daysAhead, boolean rescued) {
        assertThat(record(data(85, 85), daysAhead, cache(BLEND_GIVING_60)).rescue()).isEqualTo(rescued);
    }

    @ParameterizedTest
    @CsvSource({"60, false", "61, true"})
    @DisplayName("only a slot that rule 1 refuses on today's figure is rescued")
    void onlyRefusedSlots(int met, boolean rescued) {
        assertThat(record(data(met, met), 0, cache(BLEND_GIVING_60)).rescue()).isEqualTo(rescued);
    }

    @ParameterizedTest
    @CsvSource({"80, false", "81, true"})
    @DisplayName("a thin strip is refused over 80, not 60, before the blend is asked")
    void thinStrip(int met, boolean rescued) {
        // Far point 10 against a horizon of 80 or 81: a strip.
        assertThat(record(data(met, 10), 1, cache(BLEND_GIVING_60)).rescue()).isEqualTo(rescued);
    }

    @Test
    @DisplayName("with no blend, today's figure is still kept so places left out can be counted")
    void noBlendKeepsTodaysFigure() {
        LowCloudBlendRecord expected = new LowCloudBlendRecord(85, null, null, null,
                LowCloudBlendRecord.Approach.NONE, 85, false);

        assertThat(record(data(85, 85), 0, new CloudPointCache(java.util.Map.of()))).isEqualTo(expected);
        assertThat(record(data(85, 85), 0, null)).isEqualTo(expected);
    }

    @Test
    @DisplayName("a slot with no directional reading records nothing")
    void noDirectionalReading() {
        AtmosphericData data = TestAtmosphericData.builder().solarEventTime(SUNSET)
                .targetType(LowCloudBlendFixtures.TARGET).lowCloud(90).build();

        assertThat(record(data, 0, cache(BLEND_GIVING_60))).isNull();
    }

    @Test
    @DisplayName("a wood records nothing")
    void woodland() {
        AtmosphericData data = data(85, 85);

        AtmosphericData result = recorder("record").apply(data, location(LocationType.WOODLAND), 0,
                new ForecastDataAugmentor.SolarPoint(LAT, LON, AZIMUTH, SUNSET), NOW, cache(BLEND_GIVING_60));

        assertThat(result).isSameAs(data);
    }

    @Test
    @DisplayName("one slot reads the settings once, so a save mid-slot cannot mix them")
    void oneSnapshotPerSlot() {
        LowCloudBlendSettingsService source = fixed("rescue", "off");

        new LowCloudBlendStep(source, new WeatherTriageEvaluator()).apply(data(85, 85),
                location(LocationType.LANDSCAPE), 0,
                new ForecastDataAugmentor.SolarPoint(LAT, LON, AZIMUTH, SUNSET), NOW, cache(BLEND_GIVING_60));

        verify(source, times(1)).current();
    }

    @Test
    @DisplayName("off records nothing")
    void off() {
        AtmosphericData data = data(85, 85);

        AtmosphericData result = recorder("off").apply(data, location(LocationType.LANDSCAPE), 0,
                new ForecastDataAugmentor.SolarPoint(LAT, LON, AZIMUTH, SUNSET), NOW, cache(BLEND_GIVING_60));

        assertThat(result).isSameAs(data);
    }

    @Test
    @DisplayName("a failure leaves the data untouched and never throws")
    void failureNeverThrows() {
        // No sun point: building the query fails.
        AtmosphericData data = data(85, 85);

        AtmosphericData result = recorder("record").apply(data, location(LocationType.LANDSCAPE), 0, null, NOW,
                cache(BLEND_GIVING_60));

        assertThat(result).isSameAs(data);
    }
}
