package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.LowCloudBlendProperties;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The batch cloud pre-fetch asks in the form the low-cloud blend mode calls for.
 */
class OpenMeteoServiceBlendModeTest {

    private final OpenMeteoClient client = mock(OpenMeteoClient.class);
    private final List<double[]> coords = List.<double[]>of(new double[]{55.0, -1.5});
    private final OpenMeteoForecastResponse cell = new OpenMeteoForecastResponse();

    private boolean isTheOnePair(List<double[]> sent) {
        return sent.size() == 1 && sent.get(0)[0] == 55.0 && sent.get(0)[1] == -1.5;
    }

    private CloudPointCache prefetch(String mode) {
        return prefetch(mode, "off");
    }

    private CloudPointCache prefetch(String mode, String further) {
        LowCloudBlendProperties properties = new LowCloudBlendProperties();
        properties.setMode(mode);
        properties.setFurtherMode(further);
        OpenMeteoService service = new OpenMeteoService(client, mock(JobRunService.class), properties);
        return service.prefetchCloudBatch(coords, null);
    }

    @Test
    @DisplayName("record asks for the four models")
    void record() {
        when(client.fetchBlendedCloudBatch(argThat(c -> c.size() == 1
                && c.get(0)[0] == 55.0 && c.get(0)[1] == -1.5))).thenReturn(List.of(cell));

        assertThat(prefetch("record").get(55.0, -1.5)).isSameAs(cell);

        verify(client, never()).fetchCloudOnlyBatch(anyList());
    }

    @Test
    @DisplayName("off asks in today's form")
    void off() {
        when(client.fetchCloudOnlyBatch(argThat(c -> c.size() == 1
                && c.get(0)[0] == 55.0 && c.get(0)[1] == -1.5))).thenReturn(List.of(cell));

        assertThat(prefetch("off").get(55.0, -1.5)).isSameAs(cell);

        verify(client, never()).fetchBlendedCloudBatch(anyList());
    }

    @Test
    @DisplayName("rescue asks for the four models, as record does")
    void rescue() {
        when(client.fetchBlendedCloudBatch(argThat(c -> c.size() == 1
                && c.get(0)[0] == 55.0 && c.get(0)[1] == -1.5))).thenReturn(List.of(cell));

        assertThat(prefetch("rescue").get(55.0, -1.5)).isSameAs(cell);

        verify(client, never()).fetchCloudOnlyBatch(anyList());
    }

    @ParameterizedTest
    @CsvSource({"off, off, false", "record, off, true", "rescue, off, true",
        "off, record, true", "record, record, true", "rescue, record, true"})
    @DisplayName("the four-model request goes out when either setting needs it")
    void eitherSetting(String mode, String further, boolean blended) {
        prefetch(mode, further);

        if (blended) {
            verify(client).fetchBlendedCloudBatch(argThat(this::isTheOnePair));
            verify(client, never()).fetchCloudOnlyBatch(anyList());
        } else {
            verify(client).fetchCloudOnlyBatch(argThat(this::isTheOnePair));
            verify(client, never()).fetchBlendedCloudBatch(anyList());
        }
    }
}
