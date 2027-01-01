package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.LowCloudBlendProperties;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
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

    private CloudPointCache prefetch(String mode) {
        LowCloudBlendProperties properties = new LowCloudBlendProperties();
        properties.setMode(mode);
        OpenMeteoService service = new OpenMeteoService(client, mock(JobRunService.class), properties);
        return service.prefetchCloudBatch(coords, null);
    }

    @Test
    @DisplayName("record asks for the four models")
    void record() {
        when(client.fetchBlendedCloudBatch(org.mockito.ArgumentMatchers.argThat(c -> c.size() == 1
                && c.get(0)[0] == 55.0 && c.get(0)[1] == -1.5))).thenReturn(List.of(cell));

        assertThat(prefetch("record").get(55.0, -1.5)).isSameAs(cell);

        verify(client, never()).fetchCloudOnlyBatch(org.mockito.ArgumentMatchers.anyList());
    }

    @Test
    @DisplayName("off asks in today's form")
    void off() {
        when(client.fetchCloudOnlyBatch(org.mockito.ArgumentMatchers.argThat(c -> c.size() == 1
                && c.get(0)[0] == 55.0 && c.get(0)[1] == -1.5))).thenReturn(List.of(cell));

        assertThat(prefetch("off").get(55.0, -1.5)).isSameAs(cell);

        verify(client, never()).fetchBlendedCloudBatch(org.mockito.ArgumentMatchers.anyList());
    }

    @Test
    @DisplayName("rescue asks for the four models, as record does")
    void rescue() {
        when(client.fetchBlendedCloudBatch(org.mockito.ArgumentMatchers.argThat(c -> c.size() == 1
                && c.get(0)[0] == 55.0 && c.get(0)[1] == -1.5))).thenReturn(List.of(cell));

        assertThat(prefetch("rescue").get(55.0, -1.5)).isSameAs(cell);

        verify(client, never()).fetchCloudOnlyBatch(org.mockito.ArgumentMatchers.anyList());
    }
}
