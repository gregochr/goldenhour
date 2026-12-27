package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.InversionProfile;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/**
 * {@link PrefetchedInputs} is a plain carrier: null and empty stay distinct and instances pass through.
 */
class PrefetchedInputsTest {

    @Test
    @DisplayName("NONE carries no prefetched input at all")
    void none_isAllNull() {
        assertThat(PrefetchedInputs.NONE.weather()).isNull();
        assertThat(PrefetchedInputs.NONE.cloudCache()).isNull();
        assertThat(PrefetchedInputs.NONE.tideSnapshot()).isNull();
        assertThat(PrefetchedInputs.NONE.inversionProfiles()).isNull();
    }

    @Test
    @DisplayName("components pass through by identity")
    void components_passThroughByIdentity() {
        Map<String, WeatherExtractionResult> weather = Map.of("k", mock(WeatherExtractionResult.class));
        CloudPointCache cloud = new CloudPointCache(Map.of());
        TideExtremeSnapshot tide = mock(TideExtremeSnapshot.class);
        Map<Long, InversionProfile> profiles = Map.of(1L, mock(InversionProfile.class));

        PrefetchedInputs inputs = new PrefetchedInputs(weather, cloud, tide, profiles);

        assertThat(inputs.weather()).isSameAs(weather);
        assertThat(inputs.cloudCache()).isSameAs(cloud);
        assertThat(inputs.tideSnapshot()).isSameAs(tide);
        assertThat(inputs.inversionProfiles()).isSameAs(profiles);
    }

    @Test
    @DisplayName("an empty map stays an empty map, never null")
    void emptyMap_staysEmpty() {
        Map<String, WeatherExtractionResult> weather = Map.of();
        Map<Long, InversionProfile> profiles = Map.of();

        PrefetchedInputs inputs = new PrefetchedInputs(weather, null, null, profiles);

        assertThat(inputs.weather()).isSameAs(weather).isEmpty();
        assertThat(inputs.inversionProfiles()).isSameAs(profiles).isEmpty();
    }
}
