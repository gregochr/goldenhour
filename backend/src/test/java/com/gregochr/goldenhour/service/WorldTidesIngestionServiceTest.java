package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.WorldTidesProperties;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.WorldTidesResponse;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import com.gregochr.goldenhour.repository.TideFetchRepository;
import com.gregochr.goldenhour.util.RestClientMocks;
import com.gregochr.goldenhour.model.TideFetchResult;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link WorldTidesIngestionService} covering the {@code jobRun != null} branches
 * that {@code TideServiceTest} does not exercise — every existing fetch/backfill fixture there
 * calls the single-{@code location} overload (or passes {@code null}), so the job-run metrics
 * branches (including {@link WorldTidesIngestionService#getStatusCode}, reached only from inside
 * those branches) were previously covered only incidentally, if at all, by the much larger
 * pre-split {@code TideService}. Split out from {@code TideServiceTest} rather than added to it,
 * since these fixtures are new coverage, not a repeat of the "pure move" proof.
 */
@ExtendWith(MockitoExtension.class)
class WorldTidesIngestionServiceTest {

    @Mock
    private TideExtremeRepository tideExtremeRepository;

    @Mock
    private TideFetchRepository tideFetchRepository;

    @Mock
    private TideFetchRecorder tideFetchRecorder;

    @Mock
    private WorldTidesProperties worldTidesProperties;

    @Mock
    private JobRunService jobRunService;

    private LocationEntity location() {
        return LocationEntity.builder().id(1L).name("Berwick-Upon-Tweed")
                .lat(55.7702).lon(-2.0054).build();
    }

    private WorldTidesResponse errorResponse(int status) {
        WorldTidesResponse response = new WorldTidesResponse();
        response.setStatus(status);
        return response;
    }

    // -------------------------------------------------------------------------
    // fetchAndStoreTideExtremes(location, jobRun) — failure branches with a non-null jobRun
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("fetchAndStoreTideExtremes() logs a failed metered call when WorldTides "
            + "returns a non-200 status and a job run is supplied")
    void fetchAndStoreTideExtremes_nonOkStatusWithJobRun_logsFailedMeteredCall() {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");
        RestClient mockClient = mock(RestClient.class);
        RestClientMocks.stubGet(mockClient, WorldTidesResponse.class, errorResponse(400));
        WorldTidesIngestionService service = new WorldTidesIngestionService(
                mockClient, tideExtremeRepository, tideFetchRepository, tideFetchRecorder,
                worldTidesProperties, jobRunService);

        service.fetchAndStoreTideExtremes(location(), JobRunEntity.builder().id(9L).build());

        verify(jobRunService).logMeteredApiCall(eq(9L), eq(ServiceName.WORLD_TIDES),
                argThat(e -> "GET".equals(e.requestMethod()) && e.requestUrl() != null
                        && Integer.valueOf(400).equals(e.statusCode())),
                argThat(o -> !o.succeeded() && o.errorMessage() != null && o.errorType() == null),
                isNull());
    }

    @Test
    @DisplayName("fetchAndStoreTideExtremes() logs a failed call with the extracted HTTP status "
            + "code when the vendor call throws a RestClientResponseException and a job run is "
            + "supplied")
    void fetchAndStoreTideExtremes_exceptionWithJobRun_logsFailedCallWithStatusCode() {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");
        RestClient mockClient = mock(RestClient.class);
        RestClientMocks.stubGetThrows(mockClient, WorldTidesResponse.class,
                new RestClientResponseException("Service Unavailable", 503,
                        "Service Unavailable", null, null, null));
        WorldTidesIngestionService service = new WorldTidesIngestionService(
                mockClient, tideExtremeRepository, tideFetchRepository, tideFetchRecorder,
                worldTidesProperties, jobRunService);

        service.fetchAndStoreTideExtremes(location(), JobRunEntity.builder().id(9L).build());

        verify(jobRunService).logMeteredApiCall(eq(9L), eq(ServiceName.WORLD_TIDES),
                argThat(e -> "GET".equals(e.requestMethod()) && e.requestUrl() != null
                        && e.requestBody() == null && Integer.valueOf(503).equals(e.statusCode())
                        && e.responseBody() == null),
                argThat(o -> !o.succeeded() && o.errorMessage() != null && o.errorType() == null),
                isNull());
    }

    // -------------------------------------------------------------------------
    // backfillTideExtremes(location, jobRun) — failure branches with a non-null jobRun
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("backfillTideExtremes() logs a failed call per chunk when WorldTides returns a "
            + "non-200 status and a job run is supplied")
    void backfillTideExtremes_nonOkStatusWithJobRun_logsFailedCall() {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");
        when(tideExtremeRepository.existsByLocationIdAndEventTimeBetween(
                anyLong(), any(), any())).thenReturn(false);
        RestClient mockClient = mock(RestClient.class);
        RestClientMocks.stubGet(mockClient, WorldTidesResponse.class, errorResponse(400));
        WorldTidesIngestionService service = new WorldTidesIngestionService(
                mockClient, tideExtremeRepository, tideFetchRepository, tideFetchRecorder,
                worldTidesProperties, jobRunService);

        int fetched = service.backfillTideExtremes(location(), JobRunEntity.builder().id(9L).build());

        assertThat(fetched).isZero();
        verify(jobRunService, atLeastOnce()).logApiCall(eq(9L),
                eq(ServiceName.WORLD_TIDES),
                argThat(e -> "GET".equals(e.requestMethod()) && e.requestUrl() != null
                        && e.requestBody() == null && Integer.valueOf(400).equals(e.statusCode())
                        && e.responseBody() == null),
                eq(CallOutcome.failed("Non-200 status on backfill")));
    }

    @Test
    @DisplayName("backfillTideExtremes() logs a failed call with a null status code — the "
            + "exception is not an HTTP response exception — when a job run is supplied")
    void backfillTideExtremes_exceptionWithJobRun_logsFailedCallWithNullStatusCode() {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");
        when(tideExtremeRepository.existsByLocationIdAndEventTimeBetween(
                anyLong(), any(), any())).thenReturn(false);
        RestClient mockClient = mock(RestClient.class);
        RestClientMocks.stubGetThrows(mockClient, WorldTidesResponse.class,
                new RuntimeException("connection reset"));
        WorldTidesIngestionService service = new WorldTidesIngestionService(
                mockClient, tideExtremeRepository, tideFetchRepository, tideFetchRecorder,
                worldTidesProperties, jobRunService);

        service.backfillTideExtremes(location(), JobRunEntity.builder().id(9L).build());

        verify(jobRunService, atLeastOnce()).logApiCall(eq(9L),
                eq(ServiceName.WORLD_TIDES),
                argThat(e -> "GET".equals(e.requestMethod()) && e.requestUrl() != null
                        && e.requestBody() == null && e.statusCode() == null
                        && e.responseBody() == null),
                eq(CallOutcome.failed("connection reset")));
    }

    @Test
    @DisplayName("fetchAndStoreTideExtremes() masks the API key in the stored API-call error message")
    void fetchAndStoreTideExtremes_ioErrorWithKey_keyNotLogged() {
        when(worldTidesProperties.getApiKey()).thenReturn("SECRETKEY");
        RestClient mockClient = mock(RestClient.class);
        RestClientMocks.stubGetThrows(mockClient, WorldTidesResponse.class,
                new org.springframework.web.client.ResourceAccessException(
                        "I/O error on GET request for \"https://www.worldtides.info/api/v3"
                                + "?extremes&lat=1&lon=2&key=SECRETKEY\": timeout"));
        WorldTidesIngestionService service = new WorldTidesIngestionService(
                mockClient, tideExtremeRepository, tideFetchRepository, tideFetchRecorder,
                worldTidesProperties, jobRunService);

        service.fetchAndStoreTideExtremes(location(), JobRunEntity.builder().id(9L).build());

        org.mockito.ArgumentCaptor<CallOutcome> outcome =
                org.mockito.ArgumentCaptor.forClass(CallOutcome.class);
        verify(jobRunService).logMeteredApiCall(eq(9L), eq(ServiceName.WORLD_TIDES),
                argThat(e -> "GET".equals(e.requestMethod()) && e.requestUrl() != null
                        && e.requestBody() == null && e.statusCode() == null
                        && e.responseBody() == null),
                outcome.capture(), isNull());
        assertThat(outcome.getValue().succeeded()).isFalse();
        assertThat(outcome.getValue().errorMessage()).doesNotContain("SECRETKEY").contains("key=***");
    }

    @Test
    @DisplayName("backfillTideExtremes() masks the API key in the stored API-call error message")
    void backfillTideExtremes_ioErrorWithKey_keyNotLogged() {
        when(worldTidesProperties.getApiKey()).thenReturn("SECRETKEY");
        when(tideExtremeRepository.existsByLocationIdAndEventTimeBetween(
                anyLong(), any(), any())).thenReturn(false);
        RestClient mockClient = mock(RestClient.class);
        RestClientMocks.stubGetThrows(mockClient, WorldTidesResponse.class,
                new org.springframework.web.client.ResourceAccessException(
                        "I/O error on GET request for \"https://www.worldtides.info/api/v3"
                                + "?extremes&key=SECRETKEY\": timeout"));
        WorldTidesIngestionService service = new WorldTidesIngestionService(
                mockClient, tideExtremeRepository, tideFetchRepository, tideFetchRecorder,
                worldTidesProperties, jobRunService);

        service.backfillTideExtremes(location(), JobRunEntity.builder().id(9L).build());

        org.mockito.ArgumentCaptor<CallOutcome> outcome =
                org.mockito.ArgumentCaptor.forClass(CallOutcome.class);
        verify(jobRunService, atLeastOnce()).logApiCall(eq(9L), eq(ServiceName.WORLD_TIDES),
                argThat(e -> "GET".equals(e.requestMethod()) && e.requestUrl() != null
                        && e.requestBody() == null && e.statusCode() == null
                        && e.responseBody() == null),
                outcome.capture());
        assertThat(outcome.getAllValues()).allSatisfy(o -> {
            assertThat(o.succeeded()).isFalse();
            assertThat(o.errorMessage()).doesNotContain("SECRETKEY");
        });
    }

    // -------------------------------------------------------------------------
    // fetchAndStoreTideExtremesWithOutcome — what a fetch amounted to
    // -------------------------------------------------------------------------

    /** A fixture clock well away from the wall-clock date. */
    private static final Clock OUTCOME_CLOCK = Clock.fixed(Instant.parse("2027-03-05T09:00:00Z"), ZoneOffset.UTC);

    private WorldTidesIngestionService outcomeService(RestClient client) {
        return new WorldTidesIngestionService(client, tideExtremeRepository, tideFetchRepository,
                tideFetchRecorder, worldTidesProperties, jobRunService, id -> { }, OUTCOME_CLOCK);
    }

    @Test
    @DisplayName("a missing API key is NOT_CONFIGURED and nothing is fetched")
    void outcome_missingKey_isNotConfigured() {
        when(worldTidesProperties.getApiKey()).thenReturn(" ");
        RestClient mockClient = mock(RestClient.class);

        TideFetchResult result = outcomeService(mockClient).fetchAndStoreTideExtremesWithOutcome(location(), null);

        assertThat(result).isEqualTo(TideFetchResult.notConfigured());
    }

    @Test
    @DisplayName("a non-200 answer is FAILED")
    void outcome_nonOkStatus_isFailed() {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");
        RestClient mockClient = mock(RestClient.class);
        RestClientMocks.stubGet(mockClient, WorldTidesResponse.class, errorResponse(400));

        TideFetchResult result = outcomeService(mockClient).fetchAndStoreTideExtremesWithOutcome(location(), null);

        assertThat(result).isEqualTo(TideFetchResult.failed());
    }

    @Test
    @DisplayName("a vendor call that throws is FAILED")
    void outcome_exception_isFailed() {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");
        RestClient mockClient = mock(RestClient.class);
        RestClientMocks.stubGetThrows(mockClient, WorldTidesResponse.class, new IllegalStateException("down"));

        TideFetchResult result = outcomeService(mockClient).fetchAndStoreTideExtremesWithOutcome(location(), null);

        assertThat(result).isEqualTo(TideFetchResult.failed());
    }

    @Test
    @DisplayName("coverage already past the horizon makes no call and is UNCHANGED")
    void outcome_alreadyCovered_isUnchanged() {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");
        LocalDateTime startOfDay = LocalDate.of(2027, 3, 5).atStartOfDay();
        when(tideExtremeRepository.findLatestEventTimeFrom(1L, startOfDay)).thenReturn(startOfDay.plusDays(200));
        when(tideExtremeRepository.findOldestFetchedAtFrom(1L, startOfDay)).thenReturn(startOfDay.minusDays(1));
        RestClient mockClient = mock(RestClient.class);

        TideFetchResult result = outcomeService(mockClient).fetchAndStoreTideExtremesWithOutcome(location(), null);

        assertThat(result).isEqualTo(TideFetchResult.unchanged());
    }

    @Test
    @DisplayName("a fetch that merges is STORED, with no source change when none was seen")
    void outcome_merged_isStored() {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");
        LocalDateTime startOfDay = LocalDate.of(2027, 3, 5).atStartOfDay();
        when(tideExtremeRepository.findLatestEventTimeFrom(1L, startOfDay)).thenReturn(null);
        WorldTidesResponse response = new WorldTidesResponse();
        response.setStatus(200);
        WorldTidesResponse.Extreme high = new WorldTidesResponse.Extreme();
        high.setDt(1_804_226_400L);
        high.setType("High");
        response.setExtremes(List.of(high));
        RestClient mockClient = mock(RestClient.class);
        RestClientMocks.stubGet(mockClient, WorldTidesResponse.class, response);

        TideFetchResult result = outcomeService(mockClient).fetchAndStoreTideExtremesWithOutcome(location(), null);

        assertThat(result.status()).isEqualTo(TideFetchResult.Status.STORED);
    }
}
