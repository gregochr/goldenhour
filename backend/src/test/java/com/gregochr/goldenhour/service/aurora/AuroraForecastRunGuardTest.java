package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.client.NoaaSwpcClient;
import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.exception.RunInProgressException;
import com.gregochr.goldenhour.model.AuroraForecastRunRequest;
import com.gregochr.goldenhour.model.AuroraForecastRunResponse;
import com.gregochr.goldenhour.model.SpaceWeatherData;
import com.gregochr.goldenhour.repository.AuroraForecastResultRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.solarutils.SolarCalculator;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * One manual aurora forecast run at a time in {@link AuroraForecastRunService#runForecast}. A run of no nights and a
 * closed night ask nothing of the solar calculator that these cases need, so the first run is held inside its NOAA
 * fetch and every answer is an empty reading.
 */
@ExtendWith(MockitoExtension.class)
@Timeout(30)
class AuroraForecastRunGuardTest {

    private static final Clock CLOCK = Clock.fixed(Instant.parse("2027-02-10T22:00:00Z"), ZoneOffset.UTC);
    private static final AuroraForecastRunRequest ONE_NIGHT =
            new AuroraForecastRunRequest(List.of(LocalDate.of(2027, 2, 10)));

    @Mock private NoaaSwpcClient noaaClient;
    @Mock private WeatherTriageService weatherTriage;
    @Mock private ClaudeAuroraInterpreter claudeInterpreter;
    @Mock private LocationRepository locationRepository;
    @Mock private AuroraForecastResultRepository resultRepository;
    @Mock private SolarCalculator solarCalculator;
    @Mock private AuroraStateCache stateCache;
    @Mock private AuroraForecastResultWriter resultWriter;

    private final CountDownLatch firstInside = new CountDownLatch(1);
    private final CountDownLatch letFirstFinish = new CountDownLatch(1);
    private final AtomicInteger fetches = new AtomicInteger();

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private AuroraForecastRunService service;

    @BeforeEach
    void setUp() {
        service = new AuroraForecastRunService(noaaClient, weatherTriage, claudeInterpreter, locationRepository,
                resultRepository, new AuroraProperties(), TestNightWindows.over(solarCalculator), stateCache,
                resultWriter, CLOCK);
    }

    @AfterEach
    void closeTheExecutor() throws InterruptedException {
        // Released first, so a test that failed while the first run was held cannot hang here.
        letFirstFinish.countDown();
        executor.shutdown();
        assertThat(executor.awaitTermination(20, TimeUnit.SECONDS)).isTrue();
    }

    /** The reading every fetch answers: empty, so each night's Kp is zero and nothing is scored. */
    private static SpaceWeatherData quiet() {
        return new SpaceWeatherData(List.of(), List.of(), null, List.of(), List.of());
    }

    /** The first fetch waits for the test; any later one answers at once. */
    private void holdTheFirstFetch() {
        stubTheNight();
        when(noaaClient.fetchAll()).thenAnswer(invocation -> {
            if (fetches.incrementAndGet() == 1) {
                firstInside.countDown();
                assertThat(letFirstFinish.await(20, TimeUnit.SECONDS)).isTrue();
            }
            return quiet();
        });
    }

    /**
     * Dusk at 20:00 and dawn at 04:00, so the night of the 10th is open at the clock. Only the dates that night asks
     * for: the 10th's dusk, and the dawns of the 10th (which night is it now) and the 11th (when it ends).
     */
    private void stubTheNight() {
        LocalDate tenth = ONE_NIGHT.nights().get(0);
        stubDusk(tenth);
        stubDawn(tenth);
        stubDawn(tenth.plusDays(1));
    }

    private void stubDusk(LocalDate date) {
        when(solarCalculator.civilDusk(AuroraForecastRunService.DURHAM_LAT, AuroraForecastRunService.DURHAM_LON,
                date, ZoneId.of("UTC"))).thenReturn(date.atTime(20, 0));
    }

    private void stubDawn(LocalDate date) {
        when(solarCalculator.civilDawn(AuroraForecastRunService.DURHAM_LAT, AuroraForecastRunService.DURHAM_LON,
                date, ZoneId.of("UTC"))).thenReturn(date.atTime(4, 0));
    }

    private CompletableFuture<AuroraForecastRunResponse> startFirst() throws InterruptedException {
        CompletableFuture<AuroraForecastRunResponse> first =
                CompletableFuture.supplyAsync(() -> service.runForecast(ONE_NIGHT), executor);
        assertThat(firstInside.await(20, TimeUnit.SECONDS)).isTrue();
        return first;
    }

    @Test
    @DisplayName("a second run while one is going is refused before NOAA, the locations or Claude are asked")
    void secondRunIsRefused() throws Exception {
        holdTheFirstFetch();
        CompletableFuture<AuroraForecastRunResponse> first = startFirst();

        // Twice: a refused caller must not free the guard the first run holds.
        for (int attempt = 0; attempt < 2; attempt++) {
            assertThatThrownBy(() -> service.runForecast(ONE_NIGHT))
                    .isInstanceOf(RunInProgressException.class)
                    .hasMessage("An aurora forecast run is already in progress. Wait for it to finish.");
        }

        letFirstFinish.countDown();
        assertThat(first.get(20, TimeUnit.SECONDS).nights()).hasSize(1);
        verify(noaaClient, times(1)).fetchAll();
        verifyNoInteractions(claudeInterpreter, locationRepository);
    }

    @Test
    @DisplayName("a request with no nights answers as before while a run is going, and takes no guard")
    void emptyRequestTakesNoGuard() throws Exception {
        holdTheFirstFetch();
        CompletableFuture<AuroraForecastRunResponse> first = startFirst();

        assertThat(service.runForecast(new AuroraForecastRunRequest(List.of())).estimatedCost()).isEqualTo("~$0.00");

        letFirstFinish.countDown();
        first.get(20, TimeUnit.SECONDS);
        assertThat(service.runForecast(ONE_NIGHT).nights()).hasSize(1);
    }

    @Test
    @DisplayName("a finished run lets the next one in")
    void releasedAfterSuccess() {
        stubTheNight();
        when(noaaClient.fetchAll()).thenReturn(quiet());

        service.runForecast(ONE_NIGHT);

        assertThat(service.runForecast(ONE_NIGHT).nights()).hasSize(1);
        verify(noaaClient, times(2)).fetchAll();
    }

    @Test
    @DisplayName("a run that throws does not lock the next one out")
    void releasedAfterAnException() {
        stubTheNight();
        when(noaaClient.fetchAll()).thenThrow(new IllegalStateException("NOAA down")).thenReturn(quiet());

        assertThatThrownBy(() -> service.runForecast(ONE_NIGHT)).hasMessage("NOAA down");

        assertThat(service.runForecast(ONE_NIGHT).nights()).hasSize(1);
    }

    @Test
    @DisplayName("a run that dies on an Error does not lock the next one out")
    void releasedAfterAnError() {
        stubTheNight();
        when(noaaClient.fetchAll()).thenThrow(new StackOverflowError("deep")).thenReturn(quiet());

        assertThatThrownBy(() -> service.runForecast(ONE_NIGHT)).isInstanceOf(StackOverflowError.class);

        assertThat(service.runForecast(ONE_NIGHT).nights()).hasSize(1);
    }
}
