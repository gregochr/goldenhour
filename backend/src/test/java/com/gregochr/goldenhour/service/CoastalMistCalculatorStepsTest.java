package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CloudData;
import com.gregochr.goldenhour.model.CoastalMistBand;
import com.gregochr.goldenhour.model.CoastalMistResult;
import com.gregochr.goldenhour.model.ComfortData;
import com.gregochr.goldenhour.model.WeatherData;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * {@link CoastalMistCalculator#calculate}: one exact-value case per null branch of each reading it assembles
 * (visibility, gap, low cloud, precipitation), so each step's branches are pinned independently.
 */
class CoastalMistCalculatorStepsTest {

    private static AtmosphericData full() {
        return TestAtmosphericData.builder().visibility(7000).temperature(5.0).dewPoint(4.5).lowCloud(42)
                .precipitation(new BigDecimal("0.4")).build();
    }

    private static AtmosphericData with(AtmosphericData d, CloudData cloud, WeatherData weather,
            ComfortData comfort) {
        return new AtmosphericData(d.locationName(), d.solarEventTime(), d.targetType(), cloud, weather,
                d.aerosol(), comfort, null, null, null, null);
    }

    @Test
    @DisplayName("with every block present, every reading is carried and the band is LIGHT")
    void allPresent() {
        CoastalMistResult result = CoastalMistCalculator.calculate(full());

        assertThat(result).isEqualTo(new CoastalMistResult(CoastalMistBand.LIGHT, 7000, 0.5, 42, 0.4));
    }

    @Test
    @DisplayName("null weather drops visibility, the gap and precipitation but keeps low cloud")
    void nullWeather() {
        AtmosphericData d = full();
        CoastalMistResult result = CoastalMistCalculator.calculate(with(d, d.cloud(), null, d.comfort()));

        assertThat(result).isEqualTo(new CoastalMistResult(CoastalMistBand.NONE, null, null, 42, null));
    }

    @Test
    @DisplayName("null comfort drops only the gap: 7 km with no gap is NONE, other readings stay")
    void nullComfort() {
        AtmosphericData d = full();
        CoastalMistResult result = CoastalMistCalculator.calculate(with(d, d.cloud(), d.weather(), null));

        assertThat(result).isEqualTo(new CoastalMistResult(CoastalMistBand.NONE, 7000, null, 42, 0.4));
    }

    @Test
    @DisplayName("null cloud drops only low cloud; the band is unaffected")
    void nullCloud() {
        AtmosphericData d = full();
        CoastalMistResult result = CoastalMistCalculator.calculate(with(d, null, d.weather(), d.comfort()));

        assertThat(result).isEqualTo(new CoastalMistResult(CoastalMistBand.LIGHT, 7000, 0.5, null, 0.4));
    }

    @Test
    @DisplayName("weather present with null precipitation gives null precipitation, not zero")
    void nullPrecipitation() {
        AtmosphericData d = TestAtmosphericData.builder().visibility(7000).temperature(5.0).dewPoint(4.5)
                .lowCloud(42).precipitation(null).build();

        assertThat(CoastalMistCalculator.calculate(d).precipitationMm()).isNull();
    }

    @Test
    @DisplayName("a null dew point alone drops the gap; a null temperature alone drops the gap")
    void nullTemperatureOrDewPoint() {
        AtmosphericData noDew = TestAtmosphericData.builder().visibility(3000).temperature(5.0).dewPoint(null)
                .lowCloud(42).build();
        AtmosphericData d = full();
        AtmosphericData noTemp = with(d, d.cloud(), d.weather(), new ComfortData(null, null, null));

        assertThat(CoastalMistCalculator.calculate(noDew))
                .isEqualTo(new CoastalMistResult(CoastalMistBand.THICK, 3000, null, 42, 0.0));
        assertThat(CoastalMistCalculator.calculate(noTemp).gapC()).isNull();
    }

    @Test
    @DisplayName("null data gives NONE and every reading null")
    void nullData() {
        assertThat(CoastalMistCalculator.calculate(null))
                .isEqualTo(new CoastalMistResult(CoastalMistBand.NONE, null, null, null, null));
    }
}
