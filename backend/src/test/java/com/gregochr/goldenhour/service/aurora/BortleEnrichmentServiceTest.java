package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.HttpExchange;
import com.gregochr.goldenhour.service.ServedBriefingEpoch;
import com.gregochr.goldenhour.client.LightPollutionClient;
import com.gregochr.goldenhour.client.LightPollutionClient.SkyBrightnessResult;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.RunProgressTracker;
import org.springframework.context.ApplicationEventPublisher;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyDouble;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link BortleEnrichmentService}.
 */
@ExtendWith(MockitoExtension.class)
class BortleEnrichmentServiceTest {

    @Mock private LocationRepository locationRepository;
    @Mock private LightPollutionClient lightPollutionClient;
    @Mock private JobRunService jobRunService;
    @Mock private RunProgressTracker progressTracker;
    @Mock private ApplicationEventPublisher eventPublisher;

    private BortleEnrichmentService service;
    private JobRunEntity stubJobRun;
    private final ServedBriefingEpoch epoch = org.mockito.Mockito.mock(ServedBriefingEpoch.class);

    @BeforeEach
    void setUp() {
        service = new BortleEnrichmentService(locationRepository, lightPollutionClient,
                jobRunService, progressTracker, eventPublisher, epoch);
        stubJobRun = new JobRunEntity();
        stubJobRun.setId(1L);
    }

    @Test
    @DisplayName("enrichAll returns zero counts when no locations are pending")
    void enrichAll_noPendingLocations_returnsZeroCounts() {
        when(locationRepository.findByBortleClassIsNull()).thenReturn(List.of());

        BortleEnrichmentService.EnrichmentResult result = service.enrichAll("test-key", stubJobRun);

        assertThat(result.enriched()).isZero();
        assertThat(result.failed()).isEmpty();
        verify(lightPollutionClient, never())
                .querySkyBrightness(anyDouble(), anyDouble(), eq("test-key"));
    }

    @Test
    @DisplayName("enrichAll saves Bortle class and SQM when API returns a value")
    void enrichAll_apiReturnsValue_savesAndCounts() {
        var loc = locationEntity("Bamburgh", 55.6, -1.7);
        when(locationRepository.findByBortleClassIsNull()).thenReturn(List.of(loc));
        when(lightPollutionClient.querySkyBrightness(55.6, -1.7, "key"))
                .thenReturn(new SkyBrightnessResult(21.75, 3));

        BortleEnrichmentService.EnrichmentResult result = service.enrichAll("key", stubJobRun);

        assertThat(result.enriched()).isEqualTo(1);
        assertThat(result.failed()).isEmpty();
        assertThat(loc.getBortleClass()).isEqualTo(3);
        assertThat(loc.getSkyBrightnessSqm()).isEqualTo(21.75);
        // Scoped: only the two measured columns, never the whole (possibly stale) entity.
        verify(locationRepository, times(1)).updateSkyBrightness(1L, 21.75, 3);
        verify(locationRepository, never()).save(loc);
        org.mockito.Mockito.verify(epoch, org.mockito.Mockito.atLeastOnce()).bump();
    }

    @Test
    @DisplayName("enrichAll records failure when API returns null")
    void enrichAll_apiReturnsNull_recordsFailure() {
        var loc = locationEntity("Urban Site", 53.5, -2.2);
        when(locationRepository.findByBortleClassIsNull()).thenReturn(List.of(loc));
        when(lightPollutionClient.querySkyBrightness(53.5, -2.2, "key"))
                .thenReturn(null);

        BortleEnrichmentService.EnrichmentResult result = service.enrichAll("key", stubJobRun);

        assertThat(result.enriched()).isZero();
        assertThat(result.failed()).containsExactly("Urban Site");
        verify(locationRepository, never()).save(loc);
        verify(locationRepository, never()).updateSkyBrightness(eq(1L), anyDouble(), any());
    }

    @Test
    @DisplayName("enrichAll handles mixed success and failure across multiple locations")
    void enrichAll_mixedResults_countsCorrectly() {
        var loc1 = locationEntity("Dark Peak", 53.4, -1.8);
        var loc2 = locationEntity("City Centre", 53.5, -2.2);
        var loc3 = locationEntity("Coast", 55.7, -1.5);
        when(locationRepository.findByBortleClassIsNull()).thenReturn(List.of(loc1, loc2, loc3));
        when(lightPollutionClient.querySkyBrightness(53.4, -1.8, "key"))
                .thenReturn(new SkyBrightnessResult(20.8, 4));
        when(lightPollutionClient.querySkyBrightness(53.5, -2.2, "key"))
                .thenReturn(null);
        when(lightPollutionClient.querySkyBrightness(55.7, -1.5, "key"))
                .thenReturn(new SkyBrightnessResult(21.95, 2));

        BortleEnrichmentService.EnrichmentResult result = service.enrichAll("key", stubJobRun);

        assertThat(result.enriched()).isEqualTo(2);
        assertThat(result.failed()).containsExactly("City Centre");
    }

    @Test
    @DisplayName("enrichAll calls the API for each pending location")
    void enrichAll_callsApiForEachPendingLocation() {
        var loc1 = locationEntity("A", 54.0, -1.0);
        var loc2 = locationEntity("B", 55.0, -2.0);
        when(locationRepository.findByBortleClassIsNull()).thenReturn(List.of(loc1, loc2));
        when(lightPollutionClient.querySkyBrightness(anyDouble(), anyDouble(), eq("key")))
                .thenReturn(new SkyBrightnessResult(19.8, 5));

        service.enrichAll("key", stubJobRun);

        verify(lightPollutionClient, times(1)).querySkyBrightness(54.0, -1.0, "key");
        verify(lightPollutionClient, times(1)).querySkyBrightness(55.0, -2.0, "key");
    }

    // -------------------------------------------------------------------------
    // logApiCall verification
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("logApiCall on success: LIGHT_POLLUTION service, GET, status 200, succeeded=true, no error")
    void enrichAll_apiSuccess_logsCallWithCorrectArguments() {
        var loc = locationEntity("Bamburgh", 55.6, -1.7);
        when(locationRepository.findByBortleClassIsNull()).thenReturn(List.of(loc));
        when(lightPollutionClient.querySkyBrightness(55.6, -1.7, "key"))
                .thenReturn(new SkyBrightnessResult(21.75, 3));

        service.enrichAll("key", stubJobRun);

        ArgumentCaptor<HttpExchange> exchangeCaptor = ArgumentCaptor.forClass(HttpExchange.class);
        verify(jobRunService).logApiCall(
                eq(1L),
                eq(ServiceName.LIGHT_POLLUTION),
                exchangeCaptor.capture(),
                eq(CallOutcome.ok()));
        HttpExchange exchange = exchangeCaptor.getValue();
        assertThat(exchange.requestMethod()).isEqualTo("GET");
        assertThat(exchange.requestBody()).isNull();
        assertThat(exchange.statusCode()).isEqualTo(200);
        assertThat(exchange.responseBody()).isNull();
        // Longitude (-1.7) must appear before latitude (55.6) — API requires lon,lat order
        assertThat(exchange.requestUrl()).contains("qd=-1.700000,55.600000");
        assertThat(exchange.requestUrl()).doesNotContain("qd=55.600000,-1.700000");
        assertThat(exchange.durationMs()).isGreaterThanOrEqualTo(0L);
    }

    @Test
    @DisplayName("logApiCall on failure: LIGHT_POLLUTION service, GET, null status, succeeded=false, error message set")
    void enrichAll_apiFailure_logsCallWithNullStatusAndFailedFlag() {
        var loc = locationEntity("Urban Site", 53.5, -2.2);
        when(locationRepository.findByBortleClassIsNull()).thenReturn(List.of(loc));
        when(lightPollutionClient.querySkyBrightness(53.5, -2.2, "key"))
                .thenReturn(null);

        service.enrichAll("key", stubJobRun);

        ArgumentCaptor<HttpExchange> exchangeCaptor = ArgumentCaptor.forClass(HttpExchange.class);
        verify(jobRunService).logApiCall(
                eq(1L),
                eq(ServiceName.LIGHT_POLLUTION),
                exchangeCaptor.capture(),
                eq(CallOutcome.failed("API returned no data")));
        HttpExchange exchange = exchangeCaptor.getValue();
        assertThat(exchange.requestMethod()).isEqualTo("GET");
        assertThat(exchange.requestBody()).isNull();
        assertThat(exchange.statusCode()).isNull();
        assertThat(exchange.responseBody()).isNull();
        assertThat(exchange.requestUrl()).contains("qd=-2.200000,53.500000");
        assertThat(exchange.durationMs()).isGreaterThanOrEqualTo(0L);
    }

    @Test
    @DisplayName("logApiCall is called once per location, not batched or skipped")
    void enrichAll_twoLocationsAllSucceed_logsApiCallTwice() {
        var loc1 = locationEntity("Kielder", 55.2, -2.6);
        var loc2 = locationEntity("Bamburgh", 55.6, -1.7);
        when(locationRepository.findByBortleClassIsNull()).thenReturn(List.of(loc1, loc2));
        when(lightPollutionClient.querySkyBrightness(55.2, -2.6, "key"))
                .thenReturn(new SkyBrightnessResult(21.9, 2));
        when(lightPollutionClient.querySkyBrightness(55.6, -1.7, "key"))
                .thenReturn(new SkyBrightnessResult(21.75, 3));

        service.enrichAll("key", stubJobRun);

        verify(jobRunService, times(2)).logApiCall(
                eq(1L), eq(ServiceName.LIGHT_POLLUTION),
                argThat(e -> "GET".equals(e.requestMethod()) && e.requestUrl() != null
                        && e.requestBody() == null && Integer.valueOf(200).equals(e.statusCode())
                        && e.responseBody() == null),
                eq(CallOutcome.ok()));
    }

    @Test
    @DisplayName("logApiCall is never invoked when there are no pending locations")
    void enrichAll_noPendingLocations_logApiCallNeverInvoked() {
        when(locationRepository.findByBortleClassIsNull()).thenReturn(List.of());

        service.enrichAll("key", stubJobRun);

        verify(jobRunService, never()).logApiCall(
                anyLong(), eq(ServiceName.LIGHT_POLLUTION),
                argThat(e -> e.requestMethod() != null && e.requestUrl() != null
                        && e.requestBody() == null && e.responseBody() == null),
                argThat(o -> o.errorMessage() != null));
    }

    @Test
    @DisplayName("enrichAll completes the job_run and the tracker once each on a normal run")
    void enrichAll_normalRun_completesJobRunAndTrackerOnce() {
        var loc = locationEntity("Bamburgh", 55.6, -1.7);
        when(locationRepository.findByBortleClassIsNull()).thenReturn(List.of(loc));
        when(lightPollutionClient.querySkyBrightness(55.6, -1.7, "key"))
                .thenReturn(new SkyBrightnessResult(21.75, 3));

        service.enrichAll("key", stubJobRun);

        verify(jobRunService, times(1)).completeRun(stubJobRun, 1, 0);
        verify(progressTracker, times(1)).completeRun(1L);
        verify(progressTracker, never()).failRun(anyLong(), anyString());
    }

    @Test
    @DisplayName("a throw part-way through is not silent: the tracker is told the run failed with the fixed "
            + "reason and the job_run is closed, and nothing escapes")
    void enrichAll_clientThrows_runStillCompletes() {
        var loc = locationEntity("Bamburgh", 55.6, -1.7);
        when(locationRepository.findByBortleClassIsNull()).thenReturn(List.of(loc));
        when(lightPollutionClient.querySkyBrightness(55.6, -1.7, "key"))
                .thenThrow(new IllegalStateException("socket reset key=secret"));

        BortleEnrichmentService.EnrichmentResult result = service.enrichAll("key", stubJobRun);

        assertThat(result.enriched()).isZero();
        verify(progressTracker).failRun(1L, "The run stopped unexpectedly. See the server log.");
        verify(jobRunService).completeRun(stubJobRun, 0, 0);
        verify(progressTracker, never()).completeRun(anyLong());
    }

    @Test
    @DisplayName("an Error part-way through gets the same completion and is rethrown")
    void enrichAll_errorThrown_runCompletedThenRethrown() {
        var loc = locationEntity("Bamburgh", 55.6, -1.7);
        when(locationRepository.findByBortleClassIsNull()).thenReturn(List.of(loc));
        AssertionError error = new AssertionError("boom");
        when(lightPollutionClient.querySkyBrightness(55.6, -1.7, "key")).thenThrow(error);

        assertThatThrownBy(() -> service.enrichAll("key", stubJobRun)).isSameAs(error);

        verify(progressTracker).failRun(1L, "The run stopped unexpectedly. See the server log.");
        verify(jobRunService).completeRun(stubJobRun, 0, 0);
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    private LocationEntity locationEntity(String name, double lat, double lon) {
        return LocationEntity.builder()
                .id(1L)
                .name(name)
                .lat(lat)
                .lon(lon)
                .enabled(true)
                .build();
    }
}
