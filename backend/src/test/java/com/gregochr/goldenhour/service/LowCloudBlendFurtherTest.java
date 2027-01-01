package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.config.AppBuild;
import com.gregochr.goldenhour.config.LowCloudBlendProperties;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.LowCloudBlendDetails;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.BlendedCloud;
import com.gregochr.goldenhour.model.CloudApproachData;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.DirectionalCloudData;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.model.ForecastRequest;
import com.gregochr.goldenhour.model.LowCloudBlendRecord;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.model.SolarCloudTrend;
import com.gregochr.goldenhour.model.UpwindCloudSample;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import com.gregochr.goldenhour.repository.ForecastEvaluationRepository;
import com.gregochr.goldenhour.service.evaluation.PromptBuilder;
import com.gregochr.goldenhour.service.evaluation.SlotAtmosphereWriter;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.AZIMUTH;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.LAT;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.LON;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.SUNSET;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.TARGET;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.WIND_FROM;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.WIND_SPEED;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.points;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The low-cloud blend two and three days ahead (low-cloud-blend-all-days-plan.md, step T1): the day's
 * tables, the 51-hour rule, what is recorded, and that no reading is ever swapped there.
 *
 * <p>Hourly series from 13 January 00:00 to 15 January 23:00. The event is the 16:00 hour on the
 * 15th, so "now" of 13 January 13:00 is exactly 51 hours before it. At the cone points the blend is
 * 20, 25 and 35 in the three hours before and 40 at the event; 45 at the far point; upwind 60 now and
 * 55 at the event.
 */
class LowCloudBlendFurtherTest {

    private static final LocalDateTime START = LocalDateTime.of(2030, 1, 13, 0, 0);
    static final LocalDateTime NOW = LocalDateTime.of(2030, 1, 13, 13, 0);
    static final LocalDate DATE = LocalDate.of(2030, 1, 15);
    private static final int HOURS = 72;
    static final int EVENT = 64;
    static final int MET = 85;

    static final LocationEntity LOCATION = location(LocationType.LANDSCAPE);

    static LocationEntity location(LocationType type) {
        return LocationEntity.builder().id(1L).name("Bamburgh").lat(LAT).lon(LON)
                .locationType(Set.of(type)).build();
    }

    static List<Integer> series(Map<Integer, Integer> set, int otherwise) {
        List<Integer> values = new ArrayList<>(HOURS);
        for (int i = 0; i < HOURS; i++) {
            values.add(set.containsKey(i) ? set.get(i) : otherwise);
        }
        return values;
    }

    static OpenMeteoForecastResponse response(List<Integer> blend) {
        OpenMeteoForecastResponse.Hourly hourly = new OpenMeteoForecastResponse.Hourly();
        List<String> times = new ArrayList<>();
        for (int i = 0; i < HOURS; i++) {
            times.add(START.plusHours(i).toString());
        }
        hourly.setTime(times);
        hourly.setCloudCoverLow(series(Map.of(), 90));
        hourly.setCloudCoverMid(series(Map.of(), 40));
        hourly.setCloudCoverHigh(series(Map.of(), 30));
        hourly.setBlendLowCloud(blend);
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        response.setHourly(hourly);
        return response;
    }

    static List<Integer> coneSeries() {
        return series(Map.of(EVENT - 3, 20, EVENT - 2, 25, EVENT - 1, 35, EVENT, 40), 99);
    }

    static double[] upwind(LocalDateTime now) {
        return DirectionalSamplingGeometry.computeUpwindPoint(LAT, LON, WIND_FROM, WIND_SPEED, now, SUNSET);
    }

    static Map<String, OpenMeteoForecastResponse> cells(LocalDateTime now) {
        Map<String, OpenMeteoForecastResponse> cells = LowCloudBlendFixtures.cells(response(coneSeries()));
        LowCloudBlendFixtures.put(cells, points().get(DirectionalSamplingGeometry.FAR_SOLAR_POINT_INDEX),
                response(series(Map.of(EVENT, 45), 99)));
        int nowIndex = (int) java.time.Duration.between(START, now.plusMinutes(29)).toHours();
        LowCloudBlendFixtures.put(cells, upwind(now), response(series(Map.of(nowIndex, 60, EVENT, 55), 99)));
        return cells;
    }

    private static DirectionalCloudFetcher.ApproachQuery query(LocalDateTime now) {
        return new DirectionalCloudFetcher.ApproachQuery(LAT, LON, AZIMUTH, SUNSET, now, TARGET, WIND_FROM,
                WIND_SPEED);
    }

    static AtmosphericData data() {
        CloudApproachData approach = new CloudApproachData(
                new SolarCloudTrend(List.of(new SolarCloudTrend.SolarCloudSlot(3, 97, 33, 34),
                        new SolarCloudTrend.SolarCloudSlot(0, 73, 33, 34))),
                new UpwindCloudSample(99, WIND_FROM, 71, 69));
        return TestAtmosphericData.builder().solarEventTime(SUNSET).targetType(TargetType.SUNSET)
                .windDirection(WIND_FROM).windSpeed(java.math.BigDecimal.valueOf(WIND_SPEED))
                .directionalCloud(new DirectionalCloudData(MET, 10, 10, 10, 10, 10, MET))
                .cloudApproach(approach).build();
    }

    static LowCloudBlendStep step(String mode, String further) {
        LowCloudBlendProperties properties = new LowCloudBlendProperties();
        properties.setMode(mode);
        properties.setFurtherMode(further);
        return new LowCloudBlendStep(properties, new WeatherTriageEvaluator());
    }

    static AtmosphericData apply(LowCloudBlendStep step, AtmosphericData data, LocationEntity location,
            int daysAhead, LocalDateTime now, CloudPointCache cache) {
        return step.apply(data, location, daysAhead,
                new ForecastDataAugmentor.SolarPoint(LAT, LON, AZIMUTH, SUNSET), now, cache);
    }

    @ParameterizedTest
    @CsvSource({"2, 14, 22, 35, 42, 53, 71", "3, 13, 21, 34, 41, 51, 70"})
    @DisplayName("each day's cone table for cone and trend, its far table for far and upwind at the event")
    void readsTheDaysTables(int daysAhead, int t3, int t2, int t1, int cone, int far, int atEvent) {
        BlendedCloud blend = LowCloudBlendReader.read(new CloudPointCache(cells(NOW)), query(NOW), daysAhead)
                .orElseThrow();

        assertThat(blend.cone()).isEqualTo(cone);
        assertThat(blend.far()).isEqualTo(far);
        assertThat(blend.trend().slots()).extracting(SolarCloudTrend.SolarCloudSlot::lowCloudPercent)
                .containsExactly(t3, t2, t1, cone);
        assertThat(blend.upwind().eventLowCloudPercent()).isEqualTo(atEvent);
        // Upwind "now" is an hour of today: the one-day far table (81 for 60), never the day's.
        assertThat(blend.upwind().currentLowCloudPercent()).isEqualTo(81);
    }

    @Test
    @DisplayName("today and tomorrow read the one-day tables for every figure")
    void oneDayUnchanged() {
        BlendedCloud blend = LowCloudBlendReader.read(new CloudPointCache(cells(NOW)), query(NOW), 1)
                .orElseThrow();

        assertThat(blend.cone()).isEqualTo(51);
        assertThat(blend.far()).isEqualTo(63);
        assertThat(blend.upwind().eventLowCloudPercent()).isEqualTo(76);
        assertThat(blend.upwind().currentLowCloudPercent()).isEqualTo(81);
    }

    @ParameterizedTest
    @ValueSource(ints = {2, 3})
    @DisplayName("51 hours to the event hour is covered; a minute less is not")
    void fiftyOneHours(int daysAhead) {
        LocalDateTime late = NOW.plusMinutes(1);

        assertThat(LowCloudBlendReader.read(new CloudPointCache(cells(NOW)), query(NOW), daysAhead)).isPresent();
        assertThat(LowCloudBlendReader.read(new CloudPointCache(cells(late)), query(late), daysAhead)).isEmpty();
        assertThat(LowCloudBlendReader.read(new CloudPointCache(cells(late)), query(late), 1)).isPresent();
    }

    @Test
    @DisplayName("four days ahead has no tables")
    void beyondThreeDays() {
        assertThat(LowCloudBlendReader.read(new CloudPointCache(cells(NOW)), query(NOW), 4)).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(ints = {EVENT - 3, EVENT})
    @DisplayName("a missing cone hour, trend or event, leaves no blend")
    void missingTrendHour(int hour) {
        Map<String, OpenMeteoForecastResponse> cells = cells(NOW);
        List<Integer> gap = coneSeries();
        gap.set(hour, null);
        LowCloudBlendFixtures.put(cells, points().get(0), response(gap));

        assertThat(LowCloudBlendReader.read(new CloudPointCache(cells), query(NOW), 2)).isEmpty();
    }

    @Test
    @DisplayName("a missing or series-less far point leaves no blend")
    void missingFar() {
        double[] far = points().get(DirectionalSamplingGeometry.FAR_SOLAR_POINT_INDEX);
        Map<String, OpenMeteoForecastResponse> noSeries = cells(NOW);
        LowCloudBlendFixtures.put(noSeries, far, response(null));
        Map<String, OpenMeteoForecastResponse> uncached = cells(NOW);
        uncached.remove(CloudPointCache.gridKey(far[0], far[1]));

        assertThat(LowCloudBlendReader.read(new CloudPointCache(noSeries), query(NOW), 2)).isEmpty();
        assertThat(LowCloudBlendReader.read(new CloudPointCache(uncached), query(NOW), 2)).isEmpty();
    }

    @Test
    @DisplayName("a place inside the mask has no blend two days ahead either")
    void masked() {
        DirectionalCloudFetcher.ApproachQuery south = new DirectionalCloudFetcher.ApproachQuery(49.0, LON,
                AZIMUTH, SUNSET, NOW, TARGET, WIND_FROM, WIND_SPEED);
        Map<String, OpenMeteoForecastResponse> cells = new HashMap<>();
        for (double[] point : DirectionalSamplingGeometry.computeDirectionalCloudPoints(49.0, LON, AZIMUTH)) {
            LowCloudBlendFixtures.put(cells, point, response(coneSeries()));
        }

        assertThat(LowCloudBlendReader.read(new CloudPointCache(cells), south, 2)).isEmpty();
    }

    @ParameterizedTest
    @CsvSource({
        "off, off, 0, false, false", "off, off, 1, false, false", "off, off, 2, false, false",
        "off, off, 3, false, false", "off, off, 4, false, false",
        "record, off, 0, true, false", "record, off, 1, true, false", "record, off, 2, false, false",
        "record, off, 3, false, false", "record, off, 4, false, false",
        "rescue, off, 0, true, true", "rescue, off, 1, true, true", "rescue, off, 2, false, false",
        "rescue, off, 3, false, false", "rescue, off, 4, false, false",
        "off, record, 0, false, false", "off, record, 1, false, false", "off, record, 2, true, false",
        "off, record, 3, true, false", "off, record, 4, false, false",
        "record, record, 0, true, false", "record, record, 1, true, false", "record, record, 2, true, false",
        "record, record, 3, true, false", "record, record, 4, false, false",
        "rescue, record, 0, true, true", "rescue, record, 1, true, true", "rescue, record, 2, true, false",
        "rescue, record, 3, true, false", "rescue, record, 4, false, false",
        "off, two-days, 0, false, false",
        "off, two-days, 1, false, false",
        "off, two-days, 2, true, true",
        "off, two-days, 3, true, false",
        "off, two-days, 4, false, false",
        "record, two-days, 0, true, false",
        "record, two-days, 1, true, false",
        "record, two-days, 2, true, true",
        "record, two-days, 3, true, false",
        "record, two-days, 4, false, false",
        "rescue, two-days, 0, true, true",
        "rescue, two-days, 1, true, true",
        "rescue, two-days, 2, true, true",
        "rescue, two-days, 3, true, false",
        "rescue, two-days, 4, false, false",
        "off, two-and-three-days, 0, false, false",
        "off, two-and-three-days, 1, false, false",
        "off, two-and-three-days, 2, true, true",
        "off, two-and-three-days, 3, true, true",
        "off, two-and-three-days, 4, false, false",
        "record, two-and-three-days, 0, true, false",
        "record, two-and-three-days, 1, true, false",
        "record, two-and-three-days, 2, true, true",
        "record, two-and-three-days, 3, true, true",
        "record, two-and-three-days, 4, false, false",
        "rescue, two-and-three-days, 0, true, true",
        "rescue, two-and-three-days, 1, true, true",
        "rescue, two-and-three-days, 2, true, true",
        "rescue, two-and-three-days, 3, true, true",
        "rescue, two-and-three-days, 4, false, false"
    })
    @DisplayName("every pair of settings on days 0 to 4: recorded or not, swapped or not")
    void matrix(String mode, String further, int daysAhead, boolean recorded, boolean swapped) {
        AtmosphericData today = data();

        AtmosphericData result = apply(step(mode, further), today, LOCATION, daysAhead, NOW,
                new CloudPointCache(cells(NOW)));

        assertThat(result.lowCloudBlend() != null).isEqualTo(recorded);
        if (recorded) {
            assertThat(result.lowCloudBlend().used()).isEqualTo(swapped);
        }
        assertThat(!result.directionalCloud().equals(today.directionalCloud())).isEqualTo(swapped);
        assertThat(!result.cloudApproach().equals(today.cloudApproach())).isEqualTo(swapped);
        if (!recorded) {
            assertThat(result).isSameAs(today);
        }
    }

    @Test
    @DisplayName("two days ahead every blended figure is recorded and there is no rescue flag")
    void recordsEveryFigure() {
        LowCloudBlendRecord record = apply(step("rescue", "record"), data(), LOCATION, 2, NOW,
                new CloudPointCache(cells(NOW))).lowCloudBlend();

        assertThat(record).isEqualTo(new LowCloudBlendRecord(MET, 42, 53, null,
                new LowCloudBlendRecord.Approach(14, 22, 35, 81, 71), MET, false));
        assertThat(LowCloudBlendDetails.from(record).getRescue()).isNull();
    }

    @Test
    @DisplayName("too close to the event, no cache or a lacking upwind sample: nulls, and today's figure")
    void noBlendOrNoUpwind() {
        LowCloudBlendStep step = step("off", "record");
        LocalDateTime late = NOW.plusHours(1);
        LowCloudBlendRecord none = new LowCloudBlendRecord(MET, null, null, null,
                LowCloudBlendRecord.Approach.NONE, MET, false);
        Map<String, OpenMeteoForecastResponse> noUpwind = cells(NOW);
        noUpwind.remove(CloudPointCache.gridKey(upwind(NOW)[0], upwind(NOW)[1]));

        assertThat(apply(step, data(), LOCATION, 2, late, new CloudPointCache(cells(late))).lowCloudBlend())
                .isEqualTo(none);
        assertThat(apply(step, data(), LOCATION, 2, NOW, null).lowCloudBlend()).isEqualTo(none);
        assertThat(apply(step, data(), LOCATION, 2, NOW, new CloudPointCache(noUpwind)).lowCloudBlend())
                .isEqualTo(new LowCloudBlendRecord(MET, 42, 53, null,
                        new LowCloudBlendRecord.Approach(14, 22, 35, null, null), MET, false));
    }

    @Test
    @DisplayName("a wood records nothing two days ahead")
    void woodland() {
        AtmosphericData today = data();

        assertThat(apply(step("off", "record"), today, location(LocationType.WOODLAND), 2, NOW,
                new CloudPointCache(cells(NOW)))).isSameAs(today);
    }

    @ParameterizedTest
    @CsvSource({"2030-01-13T09:00:00Z", "2030-01-12T09:00:00Z"})
    @DisplayName("through the service: the same message and outcome with further-mode off and record")
    void messageUnchanged(String clock) {
        ForecastEvaluationEntity off = row("off", clock);
        ForecastEvaluationEntity record = row("record", clock);

        assertThat(off.getLowCloudBlend()).isNull();
        assertThat(record.getLowCloudBlend().getMetSolarLowCloud()).isEqualTo(20);
        assertThat(record.getLowCloudBlend().getBlendSolarLowCloud()).isNotNull();
        assertThat(record.getLowCloudBlend().getBlendTrendThreeHoursBefore()).isNotNull();
        assertThat(record.getLowCloudBlend().getBlendTrendTwoHoursBefore()).isNotNull();
        assertThat(record.getLowCloudBlend().getBlendTrendOneHourBefore()).isNotNull();
        assertThat(record.getLowCloudBlend().getBlendUpwindNow()).isNotNull();
        assertThat(record.getLowCloudBlend().getBlendUpwindAtEvent()).isNotNull();
        assertThat(record.getLowCloudBlend().getRescue()).isNull();
        assertThat(record.usedLowCloudBlend()).isFalse();
        assertThat(record.getDirectionalCloud().getSolarLow()).isEqualTo(20);
    }

    /** Runs a slot two or three days ahead through the service, checking its message on the way. */
    private static ForecastEvaluationEntity row(String further, String clock) {
        AtmosphericData fetched = TestAtmosphericData.builder().solarEventTime(SUNSET).targetType(TargetType.SUNSET)
                .windDirection(WIND_FROM).windSpeed(java.math.BigDecimal.valueOf(WIND_SPEED))
                .directionalCloud(new DirectionalCloudData(20, 10, 10, 10, 10, 10, 20))
                .cloudApproach(data().cloudApproach()).build();
        SolarService solar = mock(SolarService.class);
        when(solar.sunsetUtc(LAT, LON, DATE)).thenReturn(SUNSET);
        when(solar.sunsetAzimuthDeg(LAT, LON, DATE)).thenReturn(AZIMUTH);
        OpenMeteoService openMeteo = mock(OpenMeteoService.class);
        WeatherExtractionResult extraction = new WeatherExtractionResult(fetched, null, null);
        when(openMeteo.getAtmosphericDataFromCache(
                eq(new ForecastRequest(LAT, LON, "Bamburgh", DATE, TargetType.SUNSET)), eq(SUNSET),
                eq(Map.of("k", extraction)))).thenReturn(extraction);
        ForecastDataAugmentor augmentor = mock(ForecastDataAugmentor.class,
                invocation -> invocation.getArgument(0));
        ForecastEvaluationRepository repository = mock(ForecastEvaluationRepository.class);
        when(repository.save(argThat((ForecastEvaluationEntity e) -> e != null && DATE.equals(e.getTargetDate()))))
                .thenAnswer(inv -> {
                    ForecastEvaluationEntity saved = inv.getArgument(0);
                    saved.setId(1L);
                    return saved;
                });
        ForecastService service = new ForecastService(solar, openMeteo, augmentor, repository,
                mock(ApplicationEventPublisher.class), new WeatherTriageEvaluator(),
                mock(SlotAtmosphereWriter.class), Clock.fixed(Instant.parse(clock), ZoneOffset.UTC),
                new AppBuild("v1.0.0"), step("rescue", further));
        // The service reads the wall clock for "now", long before the fixture's 2030 event.
        Map<String, OpenMeteoForecastResponse> cells = LowCloudBlendFixtures.cells(response(coneSeries()));
        double[] upwind = DirectionalSamplingGeometry.computeUpwindPoint(LAT, LON, WIND_FROM, WIND_SPEED,
                LocalDateTime.now(ZoneOffset.UTC), SUNSET);
        LowCloudBlendFixtures.put(cells, upwind, response(coneSeries()));

        ForecastPreEvalResult result = service.fetchWeatherAndTriage(LOCATION, DATE, TargetType.SUNSET,
                Set.of(), EvaluationModel.HAIKU, null,
                new PrefetchedInputs(Map.of("k", extraction), new CloudPointCache(cells), null, null));

        assertThat(result.triaged()).isFalse();
        assertThat(new PromptBuilder().buildUserMessage(result.atmosphericData()))
                .isEqualTo(new PromptBuilder().buildUserMessage(fetched));
        service.persistPendingEvaluation(result);
        ArgumentCaptor<ForecastEvaluationEntity> saved = ArgumentCaptor.forClass(ForecastEvaluationEntity.class);
        verify(repository).save(saved.capture());
        return saved.getValue();
    }

    @Test
    @DisplayName("a trend hour the blend lacks, a blend with no trend and one with no upwind record nulls")
    void approachWithGaps() {
        SolarCloudTrend eventAndOneBefore = new SolarCloudTrend(List.of(
                new SolarCloudTrend.SolarCloudSlot(1, 35), new SolarCloudTrend.SolarCloudSlot(0, 40)));

        assertThat(LowCloudBlendRecord.Approach.of(new BlendedCloud(40, 45, eventAndOneBefore, null)))
                .isEqualTo(new LowCloudBlendRecord.Approach(null, null, 35, null, null));
        assertThat(LowCloudBlendRecord.Approach.of(new BlendedCloud(40, 45, null, null)))
                .isEqualTo(LowCloudBlendRecord.Approach.NONE);
    }
}
