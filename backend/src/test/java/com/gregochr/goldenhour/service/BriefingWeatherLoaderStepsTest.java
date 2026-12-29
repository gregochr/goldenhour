package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.HttpExchange;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.repository.LocationRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * One case per branch of the steps {@link BriefingWeatherLoader#fetchWeatherSequential} is built from:
 * grouping, cache planning, the missing-cell batch, the failed-batch result and the fan-out with
 * grid capture.
 */
@ExtendWith(MockitoExtension.class)
class BriefingWeatherLoaderStepsTest {

    private static final long JOB_RUN_ID = 91L;

    @Mock
    private OpenMeteoClient openMeteoClient;

    @Mock
    private LocationRepository locationRepository;

    @Mock
    private JobRunService jobRunService;

    @Mock
    private ServedBriefingEpoch servedEpoch;

    @Mock
    private SolarService solarService;

    private final RecentForecastCache cache = new RecentForecastCache();
    private BriefingWeatherLoader loader;
    private JobRunEntity jobRun;

    @BeforeEach
    void setUp() {
        loader = new BriefingWeatherLoader(openMeteoClient, locationRepository, jobRunService, servedEpoch,
                solarService, cache,
                new RecentCloudCache(java.time.Clock.systemUTC()));
        jobRun = new JobRunEntity();
        jobRun.setId(JOB_RUN_ID);
    }

    private static LocationEntity location(long id, double lat, double lon) {
        return LocationEntity.builder().id(id).name("Loc" + id).lat(lat).lon(lon).enabled(true).build();
    }

    private static LocationEntity withGridCell(LocationEntity loc, double gridLat, double gridLng) {
        loc.setGridLat(gridLat);
        loc.setGridLng(gridLng);
        return loc;
    }

    private static OpenMeteoForecastResponse forecastAt(Double lat, Double lon) {
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        response.setLatitude(lat);
        response.setLongitude(lon);
        return response;
    }

    private static boolean sameCoords(List<double[]> actual, double[][] expected) {
        if (actual == null || actual.size() != expected.length) {
            return false;
        }
        for (int i = 0; i < expected.length; i++) {
            if (!Arrays.equals(actual.get(i), expected[i])) {
                return false;
            }
        }
        return true;
    }

    private void stubBatch(List<OpenMeteoForecastResponse> answer, double[]... expected) {
        when(openMeteoClient.fetchForecastBriefingBatch(argThat(actual -> sameCoords(actual, expected))))
                .thenReturn(answer);
    }

    private void stubBatchThrows(RuntimeException failure, double[]... expected) {
        when(openMeteoClient.fetchForecastBriefingBatch(argThat(actual -> sameCoords(actual, expected))))
                .thenThrow(failure);
    }

    @Test
    @DisplayName("no locations: empty result, no client call, no api-call row, no write")
    void emptyLocationList_doesNothing() {
        List<BriefingSlotBuilder.LocationWeather> result = loader.fetchWeatherSequential(List.of(), jobRun);

        assertThat(result).isEmpty();
        verifyNoInteractions(openMeteoClient, jobRunService, locationRepository, servedEpoch);
    }

    @Test
    @DisplayName("the same location twice shares one group and one requested coordinate, and appears twice")
    void duplicateLocation_isOneCellAndAppearsTwice() {
        LocationEntity a = location(1L, 55.0, -2.0);
        OpenMeteoForecastResponse forecast = forecastAt(55.0, -2.0);
        stubBatch(List.of(forecast), new double[] {55.0, -2.0});

        List<BriefingSlotBuilder.LocationWeather> result = loader.fetchWeatherSequential(List.of(a, a), jobRun);

        assertThat(result).hasSize(2);
        assertThat(result.get(0).location()).isSameAs(a);
        assertThat(result.get(1).location()).isSameAs(a);
        assertThat(result.get(0).forecast()).isSameAs(forecast);
        assertThat(result.get(1).forecast()).isSameAs(forecast);
    }

    @Test
    @DisplayName("groups come back in first-seen order even when members of one cell are not adjacent")
    void interleavedCells_areReturnedGroupByGroup() {
        LocationEntity a = withGridCell(location(1L, 54.51, -1.51), 54.5, -1.5);
        LocationEntity b = withGridCell(location(2L, 54.0, -2.0), 54.0, -2.0);
        LocationEntity c = withGridCell(location(3L, 54.52, -1.52), 54.5, -1.5);
        OpenMeteoForecastResponse fa = forecastAt(54.5, -1.5);
        OpenMeteoForecastResponse fb = forecastAt(54.0, -2.0);
        stubBatch(List.of(fa, fb), new double[] {54.51, -1.51}, new double[] {54.0, -2.0});

        List<BriefingSlotBuilder.LocationWeather> result =
                loader.fetchWeatherSequential(List.of(a, b, c), jobRun);

        assertThat(result).extracting(BriefingSlotBuilder.LocationWeather::location).containsExactly(a, c, b);
        assertThat(result).extracting(BriefingSlotBuilder.LocationWeather::forecast)
                .containsExactly(fa, fa, fb);
    }

    @Test
    @DisplayName("a grid-cell group requests the first member's raw coordinate, not a later member's")
    void gridCellGroup_requestsTheFirstMembersCoordinate() {
        LocationEntity first = withGridCell(location(1L, 54.51, -1.51), 54.5, -1.5);
        LocationEntity second = withGridCell(location(2L, 54.52, -1.52), 54.5, -1.5);
        OpenMeteoForecastResponse forecast = forecastAt(54.5, -1.5);
        stubBatch(List.of(forecast), new double[] {54.51, -1.51});

        List<BriefingSlotBuilder.LocationWeather> result =
                loader.fetchWeatherSequential(List.of(first, second), jobRun);

        assertThat(result).extracting(BriefingSlotBuilder.LocationWeather::forecast)
                .containsExactly(forecast, forecast);
    }

    @Test
    @DisplayName("a batch with fewer responses than cells fails mid-fill: filled cells keep their forecast,"
            + " the rest are null, and a failed row follows the success row")
    void shortResponseList_isTreatedAsAFailedBatchAfterPartialFill() {
        LocationEntity a = withGridCell(location(1L, 54.51, -1.51), 54.5, -1.5);
        LocationEntity b = withGridCell(location(2L, 54.0, -2.0), 54.0, -2.0);
        OpenMeteoForecastResponse fa = forecastAt(54.5, -1.5);
        stubBatch(new ArrayList<>(List.of(fa)), new double[] {54.51, -1.51}, new double[] {54.0, -2.0});

        List<BriefingSlotBuilder.LocationWeather> result = loader.fetchWeatherSequential(List.of(a, b), jobRun);

        assertThat(result).extracting(BriefingSlotBuilder.LocationWeather::forecast).containsExactly(fa, null);
        verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST),
                argThat(e -> e.statusCode() != null && e.statusCode() == 200),
                eq(CallOutcome.of(false, "1 of 2 cells not fetched")));
        verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST),
                argThat(e -> e.statusCode() == null),
                eq(CallOutcome.failed("Index 1 out of bounds for length 1")));
        verifyNoInteractions(locationRepository, servedEpoch);
    }

    @Test
    @DisplayName("a thrown batch skips grid capture entirely, even for a reused cell that carries coordinates")
    void failedBatch_doesNotCaptureGridCoordinates() {
        LocationEntity fetched = location(1L, 55.0, -2.0);
        LocationEntity reusedLoc = location(2L, 54.0, -2.0);
        OpenMeteoForecastResponse reused = forecastAt(54.01, -2.01);
        cache.put(RecentForecastCache.cellKey(reusedLoc), reused);
        stubBatchThrows(new IllegalStateException("down"), new double[] {55.0, -2.0});

        List<BriefingSlotBuilder.LocationWeather> result =
                loader.fetchWeatherSequential(List.of(fetched, reusedLoc), jobRun);

        assertThat(result).extracting(BriefingSlotBuilder.LocationWeather::forecast)
                .containsExactly(null, reused);
        assertThat(result).extracting(BriefingSlotBuilder.LocationWeather::location)
                .containsExactly(fetched, reusedLoc);
        verifyNoInteractions(locationRepository, servedEpoch);
        verify(openMeteoClient, never()).logUsageToday();
        ArgumentCaptor<HttpExchange> row = ArgumentCaptor.forClass(HttpExchange.class);
        verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST), row.capture(),
                eq(CallOutcome.failed("down")));
        assertThat(row.getValue().requestUrl()).isEqualTo("briefing-forecast-batch(1)");
        assertThat(row.getValue().statusCode()).isNull();
    }

    @Test
    @DisplayName("a failure with a null message is recorded as a failed outcome with a null message")
    void failedBatch_withNullMessage_recordsNullError() {
        LocationEntity a = location(1L, 55.0, -2.0);
        stubBatchThrows(new IllegalStateException(), new double[] {55.0, -2.0});

        List<BriefingSlotBuilder.LocationWeather> result = loader.fetchWeatherSequential(List.of(a), jobRun);

        assertThat(result).hasSize(1);
        assertThat(result.get(0).forecast()).isNull();
        verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST),
                argThat(e -> e.statusCode() == null), eq(CallOutcome.failed(null)));
    }

    @Test
    @DisplayName("a failure while recording the success row falls into the failure path with a second row")
    void apiCallLoggingFailure_isTreatedAsAFailedBatch() {
        LocationEntity a = location(1L, 55.0, -2.0);
        stubBatch(List.of(forecastAt(55.0, -2.0)), new double[] {55.0, -2.0});
        doThrow(new IllegalArgumentException("db")).when(jobRunService).logApiCall(eq(JOB_RUN_ID),
                eq(ServiceName.OPEN_METEO_FORECAST), argThat(e -> e.statusCode() != null),
                eq(CallOutcome.of(true, null)));

        List<BriefingSlotBuilder.LocationWeather> result = loader.fetchWeatherSequential(List.of(a), jobRun);

        assertThat(result).hasSize(1);
        assertThat(result.get(0).forecast()).isNull();
        verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST),
                argThat(e -> e.statusCode() == null), eq(CallOutcome.failed("db")));
        verifyNoInteractions(locationRepository, servedEpoch);
    }

    @Test
    @DisplayName("a successful batch records usage before its api-call row, then persists grid cells")
    void successfulBatch_ordersUsageThenRowThenGridWrite() {
        LocationEntity a = location(1L, 55.0, -2.0);
        stubBatch(List.of(forecastAt(55.02, -2.02)), new double[] {55.0, -2.0});

        loader.fetchWeatherSequential(List.of(a), jobRun);

        InOrder order = inOrder(openMeteoClient, jobRunService, locationRepository, servedEpoch);
        order.verify(openMeteoClient).fetchForecastBriefingBatch(argThat(c -> c.size() == 1));
        order.verify(openMeteoClient).logUsageToday();
        order.verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST),
                argThat(e -> "briefing-forecast-batch(1)".equals(e.requestUrl())
                        && Integer.valueOf(200).equals(e.statusCode())),
                eq(CallOutcome.of(true, null)));
        order.verify(locationRepository).updateGridCell(1L, 55.02, -2.02);
        order.verify(servedEpoch).bump();
        order.verifyNoMoreInteractions();
    }

    @Test
    @DisplayName("a null forecast leaves its members with null and writes nothing for them")
    void nullForecast_isCarriedAndNotCaptured() {
        LocationEntity a = location(1L, 55.0, -2.0);
        LocationEntity b = location(2L, 54.0, -2.0);
        OpenMeteoForecastResponse fb = forecastAt(54.01, -2.01);
        stubBatch(Arrays.asList(null, fb), new double[] {55.0, -2.0}, new double[] {54.0, -2.0});

        List<BriefingSlotBuilder.LocationWeather> result = loader.fetchWeatherSequential(List.of(a, b), jobRun);

        assertThat(result).extracting(BriefingSlotBuilder.LocationWeather::forecast).containsExactly(null, fb);
        verify(locationRepository).updateGridCell(2L, 54.01, -2.01);
        verifyNoMoreInteractions(locationRepository);
        verify(servedEpoch, times(1)).bump();
    }

    @Test
    @DisplayName("only members without a grid cell are written, each with the response's coordinates")
    void gridCapture_writesOnlyMembersWithoutACell() {
        LocationEntity has = withGridCell(location(1L, 54.51, -1.51), 54.5, -1.5);
        LocationEntity lacks = location(2L, 54.51, -1.51);
        stubBatch(List.of(forecastAt(54.5, -1.5), forecastAt(54.55, -1.55)),
                new double[] {54.51, -1.51}, new double[] {54.51, -1.51});

        loader.fetchWeatherSequential(List.of(has, lacks), jobRun);

        verify(locationRepository).updateGridCell(2L, 54.55, -1.55);
        verifyNoMoreInteractions(locationRepository);
        verify(servedEpoch, times(1)).bump();
    }

    @Test
    @DisplayName("a response missing its longitude persists nothing")
    void missingLongitude_persistsNothing() {
        LocationEntity a = location(1L, 55.0, -2.0);
        stubBatch(List.of(forecastAt(55.0, null)), new double[] {55.0, -2.0});

        loader.fetchWeatherSequential(List.of(a), jobRun);

        verifyNoInteractions(locationRepository, servedEpoch);
    }

    @Test
    @DisplayName("a response missing its latitude persists nothing")
    void missingLatitude_persistsNothing() {
        LocationEntity a = location(1L, 55.0, -2.0);
        stubBatch(List.of(forecastAt(null, -2.0)), new double[] {55.0, -2.0});

        loader.fetchWeatherSequential(List.of(a), jobRun);

        verifyNoInteractions(locationRepository, servedEpoch);
    }

    @Test
    @DisplayName("a failing grid write is swallowed: the result is still returned and the epoch not bumped")
    void gridWriteFailure_isSwallowed() {
        LocationEntity a = location(1L, 55.0, -2.0);
        OpenMeteoForecastResponse forecast = forecastAt(55.02, -2.02);
        stubBatch(List.of(forecast), new double[] {55.0, -2.0});
        doThrow(new IllegalStateException("db")).when(locationRepository).updateGridCell(1L, 55.02, -2.02);

        List<BriefingSlotBuilder.LocationWeather> result = loader.fetchWeatherSequential(List.of(a), jobRun);

        assertThat(result).hasSize(1);
        assertThat(result.get(0).forecast()).isSameAs(forecast);
        verifyNoInteractions(servedEpoch);
        verify(locationRepository).updateGridCell(1L, 55.02, -2.02);
        verifyNoMoreInteractions(locationRepository);
    }
}
