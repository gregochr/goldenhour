package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.MarineWaveEntity;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.HttpExchange;
import com.gregochr.goldenhour.model.MarineWaveSample;
import com.gregochr.goldenhour.model.OpenMeteoMarineResponse;
import com.gregochr.goldenhour.repository.MarineWaveRepository;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import org.slf4j.LoggerFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link MarineWaveRefreshService} — the briefing-time fetch + persist of coastal
 * sea-state into {@code marine_wave}. Covers coastal filtering, the sunrise/sunset upsert, fetch
 * failure isolation, and the land-cell (no sample) skip.
 *
 * <p>The only matcher left loose is {@code anyLong()} for the logged call duration, which is a
 * wall-clock elapsed time and therefore genuinely non-deterministic; every other argument is the
 * exact value the code produces.
 */
@ExtendWith(MockitoExtension.class)
class MarineWaveRefreshServiceTest {

    private static final LocalDate DATE = LocalDate.of(2026, 6, 17);
    private static final LocalDateTime SUNRISE = LocalDateTime.of(2026, 6, 17, 4, 40);
    private static final LocalDateTime SUNSET = LocalDateTime.of(2026, 6, 17, 21, 40);
    private static final Long JOB_RUN_ID = 42L;
    private static final String MARINE_LABEL = "briefing-marine(batch 1/1, 1 locations)";
    private static final Instant NOW = Instant.parse("2026-06-17T03:00:00Z");
    private static final double LAT = 55.6;
    private static final double LON = -1.7;

    @Mock
    private MarineClient marineClient;

    @Mock
    private MarineWaveRepository marineWaveRepository;

    @Mock
    private SolarService solarService;

    @Mock
    private TideExtremeRepository tideExtremeRepository;

    @Mock
    private MarineHighWaterWriter highWaterWriter;

    @Mock
    private JobRunService jobRunService;

    private final Clock clock = Clock.fixed(NOW, ZoneOffset.UTC);

    private MarineWaveRefreshService service;

    @BeforeEach
    void setUp() {
        service = new MarineWaveRefreshService(
                marineClient, marineWaveRepository, solarService, tideExtremeRepository, highWaterWriter,
                jobRunService, clock, new BigSeasProperties());
    }

    private static LocationEntity coastal() {
        return LocationEntity.builder().id(1L).name("Bamburgh").lat(LAT).lon(LON)
                .tideType(Set.of(TideType.HIGH)).build();
    }

    private static LocationEntity inland() {
        return LocationEntity.builder().id(2L).name("Durham").lat(54.7).lon(-1.5).build();
    }

    @Test
    @DisplayName("persists the sampled sea-state at the sunrise event hour, and logs the marine call")
    void refresh_coastal_persistsSample() {
        OpenMeteoMarineResponse response = new OpenMeteoMarineResponse();
        when(marineClient.fetchMarineBatch(List.of(new MarineClient.Point(LAT, LON))))
                .thenReturn(List.of(response));
        when(solarService.sunriseUtc(LAT, LON, DATE)).thenReturn(SUNRISE);
        when(solarService.sunsetUtc(LAT, LON, DATE)).thenReturn(SUNSET);
        when(marineClient.sampleAt(response, SUNRISE))
                .thenReturn(Optional.of(new MarineWaveSample(4.2, 1.1, 250)));
        // No sunset sample — the sunset upsert must be skipped, so only one row is saved.
        when(marineClient.sampleAt(response, SUNSET)).thenReturn(Optional.empty());
        when(marineWaveRepository.findByLocation_IdInAndEvaluationDateIn(List.of(1L), List.of(DATE)))
                .thenReturn(List.of());

        service.refresh(List.of(coastal()), List.of(DATE), JOB_RUN_ID);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<MarineWaveEntity>> captor = ArgumentCaptor.forClass(List.class);
        verify(marineWaveRepository).saveAll(captor.capture());
        assertThat(captor.getValue()).hasSize(1);
        MarineWaveEntity saved = captor.getValue().getFirst();
        assertThat(saved.getEvaluationDate()).isEqualTo(DATE);
        assertThat(saved.getEventType()).isEqualTo(TargetType.SUNRISE);
        assertThat(saved.getSignificantWaveHeightMetres()).isEqualTo(4.2);
        assertThat(saved.getSwellWaveHeightMetres()).isEqualTo(1.1);
        assertThat(saved.getWaveDirectionDegrees()).isEqualTo(250);
        assertThat(saved.getEvaluatedAt()).isEqualTo(NOW);
        verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_MARINE),
                anyGet(MARINE_LABEL, 200), eq(CallOutcome.ok()));
    }

    @Test
    @DisplayName("skips inland locations entirely — no marine fetch, no API-call log")
    void refresh_inland_skips() {
        service.refresh(List.of(inland()), List.of(DATE), JOB_RUN_ID);

        verifyNoInteractions(marineClient, solarService, marineWaveRepository, tideExtremeRepository,
                highWaterWriter, jobRunService);
    }

    @Test
    @DisplayName("a marine fetch failure is logged and does not persist or abort the refresh")
    void refresh_fetchFailure_isolated() {
        when(marineClient.fetchMarineBatch(List.of(new MarineClient.Point(LAT, LON)))).thenThrow(
                new RuntimeException("boom"));

        service.refresh(List.of(coastal()), List.of(DATE), JOB_RUN_ID);

        verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_MARINE),
                anyGet(MARINE_LABEL, null), eq(CallOutcome.failed("boom")));
        verifyNoInteractions(marineWaveRepository, tideExtremeRepository, highWaterWriter);
    }

    @Test
    @DisplayName("saves nothing when the grid cell returns no wave sample for the event hour")
    void refresh_noSample_noSave() {
        OpenMeteoMarineResponse response = new OpenMeteoMarineResponse();
        when(marineClient.fetchMarineBatch(List.of(new MarineClient.Point(LAT, LON))))
                .thenReturn(List.of(response));
        when(solarService.sunriseUtc(LAT, LON, DATE)).thenReturn(SUNRISE);
        when(solarService.sunsetUtc(LAT, LON, DATE)).thenReturn(SUNSET);
        when(marineClient.sampleAt(response, SUNRISE)).thenReturn(Optional.empty());
        when(marineClient.sampleAt(response, SUNSET)).thenReturn(Optional.empty());

        service.refresh(List.of(coastal()), List.of(DATE), JOB_RUN_ID);

        verify(marineWaveRepository).findByLocation_IdInAndEvaluationDateIn(List.of(1L), List.of(DATE));
        verifyNoMoreInteractions(marineWaveRepository);
        verifyNoInteractions(tideExtremeRepository, highWaterWriter);
    }

    private static final LocalDate NEXT = DATE.plusDays(1);

    private static LocationEntity dunstanburgh() {
        return LocationEntity.builder().id(3L).name("Dunstanburgh").lat(55.5).lon(-1.6)
                .tideType(Set.of(TideType.HIGH)).build();
    }

    @Test
    @DisplayName("rows run date by date, sunrise then sunset; a failing point keeps what it had collected "
            + "and the next point goes on")
    void partialRowsKeptWhenAPointFails() {
        OpenMeteoMarineResponse first = new OpenMeteoMarineResponse();
        OpenMeteoMarineResponse second = new OpenMeteoMarineResponse();
        LocationEntity bamburgh = coastal();
        LocationEntity next = dunstanburgh();
        when(marineClient.fetchMarineBatch(List.of(new MarineClient.Point(LAT, LON),
                new MarineClient.Point(55.5, -1.6)))).thenReturn(List.of(first, second));
        stubSuns(LAT, LON, DATE);
        stubSuns(55.5, -1.6, DATE);
        stubSuns(55.5, -1.6, NEXT);
        MarineWaveSample sample = new MarineWaveSample(2.0, 1.0, 90);
        when(marineClient.sampleAt(first, SUNRISE)).thenReturn(Optional.of(sample));
        when(marineClient.sampleAt(first, SUNSET)).thenThrow(new IllegalStateException("bad series"));
        when(marineClient.sampleAt(second, SUNRISE)).thenReturn(Optional.of(sample));
        when(marineClient.sampleAt(second, SUNSET)).thenReturn(Optional.of(sample));
        when(marineClient.sampleAt(second, SUNRISE.plusDays(1))).thenReturn(Optional.of(sample));
        when(marineClient.sampleAt(second, SUNSET.plusDays(1))).thenReturn(Optional.of(sample));
        when(marineWaveRepository.findByLocation_IdInAndEvaluationDateIn(List.of(1L, 3L), List.of(DATE, NEXT)))
                .thenReturn(List.of());

        List<String> lines = logged(() -> service.refresh(List.of(bamburgh, next), List.of(DATE, NEXT), JOB_RUN_ID));

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<MarineWaveEntity>> captor = ArgumentCaptor.forClass(List.class);
        verify(marineWaveRepository).saveAll(captor.capture());
        assertThat(captor.getValue())
                .extracting(r -> r.getLocation().getName() + " " + r.getEvaluationDate() + " " + r.getEventType())
                .containsExactly("Bamburgh 2026-06-17 SUNRISE", "Dunstanburgh 2026-06-17 SUNRISE",
                        "Dunstanburgh 2026-06-17 SUNSET", "Dunstanburgh 2026-06-18 SUNRISE",
                        "Dunstanburgh 2026-06-18 SUNSET");
        assertThat(captor.getValue()).allSatisfy(r -> assertThat(r.getEvaluatedAt()).isEqualTo(NOW));
        assertThat(lines).containsExactly("Marine event-grain refresh failed for Bamburgh: bad series",
                "Marine wave refresh: 2 coastal locations, 5 samples persisted");
    }

    @Test
    @DisplayName("a failed save is warned about and counted as nothing persisted")
    void failedSaveCountsNothing() {
        OpenMeteoMarineResponse response = new OpenMeteoMarineResponse();
        when(marineClient.fetchMarineBatch(List.of(new MarineClient.Point(LAT, LON))))
                .thenReturn(List.of(response));
        stubSuns(LAT, LON, DATE);
        when(marineClient.sampleAt(response, SUNRISE))
                .thenReturn(Optional.of(new MarineWaveSample(2.0, 1.0, 90)));
        when(marineClient.sampleAt(response, SUNSET)).thenReturn(Optional.empty());
        when(marineWaveRepository.findByLocation_IdInAndEvaluationDateIn(List.of(1L), List.of(DATE)))
                .thenReturn(List.of());
        when(marineWaveRepository.saveAll(argThat(this::isFailedSaveRow)))
                .thenThrow(new IllegalStateException("db down"));

        List<String> lines = logged(() -> service.refresh(List.of(coastal()), List.of(DATE), JOB_RUN_ID));

        assertThat(lines).containsExactly("Marine event-grain persistence failed, high waters still refresh: db down",
                "Marine wave refresh: 1 coastal locations, 0 samples persisted");
    }

    @Test
    @DisplayName("a second pass rewrites each stored row for its own date and event, with a new evaluatedAt")
    void storedRowsAreUpdatedPerDateAndEvent() {
        OpenMeteoMarineResponse response = new OpenMeteoMarineResponse();
        LocationEntity bamburgh = coastal();
        when(marineClient.fetchMarineBatch(List.of(new MarineClient.Point(LAT, LON))))
                .thenReturn(List.of(response));
        stubSuns(LAT, LON, DATE);
        stubSuns(LAT, LON, NEXT);
        MarineWaveSample sample = new MarineWaveSample(2.0, 1.0, 90);
        for (LocalDateTime time : List.of(SUNRISE, SUNSET, SUNRISE.plusDays(1), SUNSET.plusDays(1))) {
            when(marineClient.sampleAt(response, time)).thenReturn(Optional.of(sample));
        }
        when(marineWaveRepository.findByLocation_IdInAndEvaluationDateIn(List.of(1L), List.of(DATE, NEXT)))
                .thenReturn(List.of(stored(10L, bamburgh, DATE, TargetType.SUNRISE),
                        stored(11L, bamburgh, DATE, TargetType.SUNSET),
                        stored(12L, bamburgh, NEXT, TargetType.SUNRISE),
                        stored(13L, bamburgh, NEXT, TargetType.SUNSET)));

        service.refresh(List.of(bamburgh), List.of(DATE, NEXT), JOB_RUN_ID);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<MarineWaveEntity>> captor = ArgumentCaptor.forClass(List.class);
        verify(marineWaveRepository).saveAll(captor.capture());
        assertThat(captor.getValue())
                .extracting(r -> r.getId() + " " + r.getEvaluationDate() + " " + r.getEventType())
                .containsExactly("10 2026-06-17 SUNRISE", "11 2026-06-17 SUNSET",
                        "12 2026-06-18 SUNRISE", "13 2026-06-18 SUNSET");
        assertThat(captor.getValue()).allSatisfy(r -> assertThat(r.getEvaluatedAt()).isEqualTo(NOW));
    }

    /** True only for the one Bamburgh sunrise row the failed-save pass collects. */
    private boolean isFailedSaveRow(Iterable<MarineWaveEntity> rows) {
        List<String> found = new ArrayList<>();
        rows.forEach(r -> found.add(r.getLocation().getId() + " " + r.getEvaluationDate() + " " + r.getEventType()
                + " " + r.getSignificantWaveHeightMetres()));
        return found.equals(List.of("1 2026-06-17 SUNRISE 2.0"));
    }

    private static MarineWaveEntity stored(long id, LocationEntity location, LocalDate date, TargetType event) {
        MarineWaveEntity row = new MarineWaveEntity();
        row.setId(id);
        row.setLocation(location);
        row.setEvaluationDate(date);
        row.setEventType(event);
        row.setEvaluatedAt(NOW.minus(1, ChronoUnit.DAYS));
        return row;
    }

    private void stubSuns(double lat, double lon, LocalDate date) {
        long days = date.toEpochDay() - DATE.toEpochDay();
        when(solarService.sunriseUtc(lat, lon, date)).thenReturn(SUNRISE.plusDays(days));
        when(solarService.sunsetUtc(lat, lon, date)).thenReturn(SUNSET.plusDays(days));
    }

    private static List<String> logged(Runnable action) {
        Logger logger = (Logger) LoggerFactory.getLogger(MarineWaveRefreshService.class);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        try {
            action.run();
        } finally {
            logger.detachAppender(appender);
        }
        return appender.list.stream().map(ILoggingEvent::getFormattedMessage).toList();
    }

    /** Matches a body-less {@code GET} exchange for the given URL and status, whatever its duration. */
    private static HttpExchange anyGet(String url, Integer status) {
        return argThat(e -> e != null && "GET".equals(e.requestMethod()) && url.equals(e.requestUrl())
                && e.requestBody() == null && Objects.equals(status, e.statusCode())
                && e.responseBody() == null);
    }
}
