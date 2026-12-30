package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.client.NoaaSwpcClient;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import com.gregochr.goldenhour.model.AuroraRegionSummary;
import com.gregochr.goldenhour.model.AuroraTomorrowSummary;
import com.gregochr.goldenhour.model.AuroraTonightSummary;
import com.gregochr.goldenhour.model.KpForecast;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.aurora.AuroraStateCache;
import com.gregochr.goldenhour.service.evaluation.AuroraGlossService;
import com.gregochr.solarutils.LunarCalculator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.MockedStatic;
import org.mockito.Mockito;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.web.client.ExpectedCount;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

import static com.gregochr.goldenhour.service.OpenMeteoUsageTestSupport.usage;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.queryParam;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServerError;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;
import static org.springframework.http.MediaType.APPLICATION_JSON;

/**
 * A briefing build reads aurora weather from the forecasts it already holds, and asks Open-Meteo only for
 * the cells those cannot answer, once per cell.
 */
@ExtendWith(MockitoExtension.class)
class BriefingHeldWeatherTest {

    /** 15:00 UTC, so tonight samples the midnight of the 11th and tomorrow the midnight of the 12th. */
    private static final ZonedDateTime NOW = ZonedDateTime.of(2026, 3, 10, 15, 0, 0, 0, ZoneOffset.UTC);
    private static final ZonedDateTime TONIGHT = ZonedDateTime.of(2026, 3, 11, 0, 0, 0, 0, ZoneOffset.UTC);
    private static final DateTimeFormatter HOUR = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm");

    @Mock
    private AuroraStateCache auroraStateCache;

    @Mock
    private NoaaSwpcClient noaaSwpcClient;

    @Mock
    private OpenMeteoClient openMeteoClient;

    @Mock
    private LocationRepository locationRepository;

    @Mock
    private LunarCalculator lunarCalculator;

    @Mock
    private AuroraGlossService auroraGlossService;

    private MockRestServiceServer server;
    private AuroraWeatherEnricher enricher;
    private BriefingAuroraSummaryBuilder builder;

    private final LocationEntity first = place(1L, "Kielder", 55.2, 55.2);
    private final LocationEntity sameCell = place(2L, "Stonehaugh", 55.2, 55.22);
    private final LocationEntity otherCell = place(3L, "Bamburgh", 55.6, 55.6);

    @BeforeEach
    void setUp() {
        RestClient.Builder rest = RestClient.builder();
        server = MockRestServiceServer.bindTo(rest).build();
        enricher = new AuroraWeatherEnricher(rest.build(), openMeteoClient, usage());
        builder = new BriefingAuroraSummaryBuilder(auroraStateCache, noaaSwpcClient, enricher,
                locationRepository, lunarCalculator, auroraGlossService);
    }

    @Test
    @DisplayName("Held forecasts answer the target hour's own four values for every place in the cell")
    void held_readsTargetHour_andSharesTheCell() {
        Map<Long, AuroraWeatherEnricher.AuroraWeather> weather = AuroraWeatherEnricher.fromForecasts(
                List.of(first, sameCell, otherCell), TONIGHT,
                RecentForecastCache.byCell(List.of(pair(first, forecast()))));

        AuroraWeatherEnricher.AuroraWeather hour24 = new AuroraWeatherEnricher.AuroraWeather(24, 2.4, 12.0, 124);
        assertThat(weather).containsOnly(Map.entry(1L, hour24), Map.entry(2L, hour24));
    }

    @Test
    @DisplayName("A forecast missing the hour, a variable or the cloud figure, or absent, answers nothing")
    void held_partialForecasts_answerNothing() {
        OpenMeteoForecastResponse noHour = forecast();
        noHour.getHourly().setTime(noHour.getHourly().getTime().subList(0, 10));
        OpenMeteoForecastResponse noVariable = forecast();
        noVariable.getHourly().setWeatherCode(null);
        OpenMeteoForecastResponse shortVariable = forecast();
        shortVariable.getHourly().setTemperature2m(List.of(1.0));
        OpenMeteoForecastResponse noCloud = forecast();
        noCloud.getHourly().getCloudCover().set(24, null);

        for (OpenMeteoForecastResponse partial : List.of(noHour, noVariable, shortVariable, noCloud,
                new OpenMeteoForecastResponse())) {
            assertThat(AuroraWeatherEnricher.fromForecasts(List.of(first), TONIGHT,
                    RecentForecastCache.byCell(List.of(pair(first, partial))))).isEmpty();
        }
        assertThat(RecentForecastCache.byCell(List.of(pair(first, null)))).isEmpty();
    }

    @Test
    @DisplayName("One request per missing cell, at its first place, shared by all its places")
    void fetch_onceForEachCell() {
        expectFetch(ExpectedCount.once(), "55.2", 80);
        expectFetch(ExpectedCount.once(), "55.6", 20);

        Map<Long, AuroraWeatherEnricher.AuroraWeather> weather =
                enricher.fetchWeather(List.of(first, sameCell, otherCell), TONIGHT);

        server.verify();
        assertThat(weather.get(1L).cloudPercent()).isEqualTo(80);
        assertThat(weather.get(2L)).isEqualTo(weather.get(1L));
        assertThat(weather.get(3L).cloudPercent()).isEqualTo(20);
    }

    @Test
    @DisplayName("Tonight and tomorrow send nothing when every cell is held, and each reads its own night")
    void build_allCellsHeld_noRequest() {
        tonightActive();
        tomorrowForecast();
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue())
                .thenReturn(List.of(first, sameCell, otherCell));
        List<BriefingSlotBuilder.LocationWeather> held =
                List.of(pair(first, forecast()), pair(otherCell, forecast()));

        AuroraTonightSummary tonight = pinned(() -> builder.buildAuroraTonight(held));
        AuroraTomorrowSummary tomorrow = pinned(() -> builder.buildAuroraTomorrow(held));

        server.verify();
        // Verified as well as stubbed: the builder swallows a gloss failure, so a stub alone cannot fail.
        verify(auroraGlossService).enrichGlosses(anyList(), Mockito.isNull(), Mockito.eq(AlertLevel.MODERATE),
                Mockito.eq(5.0));
        assertThat(tonight.regions()).extracting(AuroraRegionSummary::regionTemperatureCelsius)
                .containsOnly(2.4);
        assertThat(tomorrow.regions()).flatExtracting(AuroraRegionSummary::locations)
                .extracting(slot -> slot.cloudPercent()).containsExactly(48, 48, 48);
    }

    @Test
    @DisplayName("Only the unheld cell is fetched, once; a failed fetch leaves it as unknown and keeps the rest")
    void build_failedFetch_keepsHeld() {
        tomorrowForecast();
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue())
                .thenReturn(List.of(first, otherCell));
        server.expect(ExpectedCount.once(), queryParam("latitude", "55.6")).andRespond(withServerError());

        AuroraTomorrowSummary tomorrow =
                pinned(() -> builder.buildAuroraTomorrow(List.of(pair(first, forecast()))));

        server.verify();
        assertThat(tomorrow.regions()).flatExtracting(AuroraRegionSummary::locations)
                .extracting(slot -> slot.cloudPercent()).containsExactlyInAnyOrder(48, 50);
    }

    @Test
    @DisplayName("A later build's forecasts beat an earlier fetch, which is otherwise reused; the serve path "
            + "reads what the last build showed")
    void build_newerForecastBeatsEarlierFetch() {
        tomorrowForecast();
        when(noaaSwpcClient.getCachedKpForecast()).thenReturn(List.of(
                new KpForecast(NOW.plusHours(24), NOW.plusHours(27), 5.0)));
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue()).thenReturn(List.of(first));
        expectFetch(ExpectedCount.once(), "55.2", 80);

        AuroraTomorrowSummary fetched = pinned(() -> builder.buildAuroraTomorrow(List.of()));
        AuroraTomorrowSummary reused = pinned(() -> builder.buildAuroraTomorrow(List.of()));
        AuroraTomorrowSummary held =
                pinned(() -> builder.buildAuroraTomorrow(List.of(pair(first, forecast()))));
        AuroraTomorrowSummary served = pinned(builder::buildAuroraTomorrowCached);

        server.verify();
        assertThat(List.of(fetched, reused, held, served))
                .extracting(s -> s.regions().get(0).locations().get(0).cloudPercent())
                .containsExactly(80, 80, 48, 48);
    }

    @Test
    @DisplayName("A cell the earlier fetch was not asked for is fetched, not left unknown")
    void build_newPlace_isFetched() {
        tomorrowForecast();
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue())
                .thenReturn(List.of(first), List.of(first, otherCell));
        expectFetch(ExpectedCount.once(), "55.2", 80);
        expectFetch(ExpectedCount.once(), "55.2", 80);
        expectFetch(ExpectedCount.once(), "55.6", 20);

        pinned(() -> builder.buildAuroraTomorrow(List.of()));
        AuroraTomorrowSummary second = pinned(() -> builder.buildAuroraTomorrow(List.of()));

        server.verify();
        assertThat(second.regions()).flatExtracting(AuroraRegionSummary::locations)
                .extracting(slot -> slot.cloudPercent()).containsExactlyInAnyOrder(80, 20);
    }

    private void tonightActive() {
        when(auroraStateCache.isActive()).thenReturn(true);
        when(auroraStateCache.getCurrentLevel()).thenReturn(AlertLevel.MODERATE);
        when(auroraStateCache.getLastTriggerKp()).thenReturn(5.0);
        List<AuroraForecastScore> scores = new ArrayList<>();
        for (LocationEntity loc : List.of(first, sameCell, otherCell)) {
            scores.add(new AuroraForecastScore(loc, 4, AlertLevel.MODERATE, 40, "Active aurora", "Clear"));
        }
        when(auroraStateCache.getCachedScores()).thenReturn(scores);
        when(auroraGlossService.enrichGlosses(anyList(), Mockito.isNull(), Mockito.eq(AlertLevel.MODERATE),
                Mockito.eq(5.0))).thenAnswer(invocation -> invocation.getArgument(0));
    }

    private void tomorrowForecast() {
        when(noaaSwpcClient.fetchKpForecast()).thenReturn(List.of(
                new KpForecast(NOW.plusHours(24), NOW.plusHours(27), 5.0)));
    }

    private void expectFetch(ExpectedCount count, String latitude, int cloud) {
        String body = """
                {"hourly":{"time":["2026-03-11T00:00","2026-03-12T00:00"],"cloud_cover":[%d,%d],
                "temperature_2m":[1.0,1.0],"wind_speed_10m":[2.0,2.0],"weather_code":[3,3]}}
                """.formatted(cloud, cloud);
        server.expect(count, queryParam("latitude", latitude)).andRespond(withSuccess(body, APPLICATION_JSON));
    }

    private static <T> T pinned(Supplier<T> call) {
        try (MockedStatic<ZonedDateTime> now = Mockito.mockStatic(ZonedDateTime.class,
                Mockito.CALLS_REAL_METHODS)) {
            now.when(() -> ZonedDateTime.now(ZoneOffset.UTC)).thenReturn(NOW);
            return call.get();
        }
    }

    /** Three days from 10 March; at hour {@code i} cloud is i, temperature i/10, wind i/2, code 100+i. */
    private static OpenMeteoForecastResponse forecast() {
        OpenMeteoForecastResponse.Hourly hourly = new OpenMeteoForecastResponse.Hourly();
        List<String> times = new ArrayList<>();
        List<Integer> cloud = new ArrayList<>();
        List<Double> temperature = new ArrayList<>();
        List<Double> wind = new ArrayList<>();
        List<Integer> code = new ArrayList<>();
        ZonedDateTime start = ZonedDateTime.of(2026, 3, 10, 0, 0, 0, 0, ZoneOffset.UTC);
        for (int i = 0; i < 72; i++) {
            times.add(start.plusHours(i).format(HOUR));
            cloud.add(i);
            temperature.add(i / 10.0);
            wind.add(i / 2.0);
            code.add(100 + i);
        }
        hourly.setTime(times);
        hourly.setCloudCover(cloud);
        hourly.setTemperature2m(temperature);
        hourly.setWindSpeed10m(wind);
        hourly.setWeatherCode(code);
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        response.setHourly(hourly);
        return response;
    }

    private static BriefingSlotBuilder.LocationWeather pair(LocationEntity loc,
            OpenMeteoForecastResponse forecast) {
        return new BriefingSlotBuilder.LocationWeather(loc, forecast);
    }

    /** A dark-sky place at {@code lat}, snapped to the grid cell at {@code gridLat}. */
    private static LocationEntity place(long id, String name, double gridLat, double lat) {
        return LocationEntity.builder().id(id).name(name).lat(lat).lon(-2.0)
                .gridLat(gridLat).gridLng(-2.0).bortleClass(3).build();
    }
}
