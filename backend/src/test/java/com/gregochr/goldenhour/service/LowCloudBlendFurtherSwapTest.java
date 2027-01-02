package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.config.AppBuild;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CloudApproachData;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.DirectionalCloudData;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.model.ForecastRequest;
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
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.AZIMUTH;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.LAT;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.LON;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.SUNSET;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.WIND_FROM;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.WIND_SPEED;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.points;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.put;
import static com.gregochr.goldenhour.service.LowCloudBlendFurtherTest.DATE;
import static com.gregochr.goldenhour.service.LowCloudBlendFurtherTest.LOCATION;
import static com.gregochr.goldenhour.service.LowCloudBlendFurtherTest.NOW;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.ArgumentMatchers.nullable;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The further setting at {@code TWO_DAYS} and {@code TWO_AND_THREE_DAYS} (low-cloud-blend-all-days-plan.md, step
 * T2): every slot of those days is triaged, stored and prompted on the blend's sun-side low cloud, in
 * both directions, and a retry of such a slot never stands it down for lack of the blend.
 *
 * <p>The fixtures are {@link LowCloudBlendFurtherTest}'s: at two days ahead the blend is 14, 22 and 35
 * before the event and 42 at it, 53 at the far point, 81 and 71 upwind.
 */
class LowCloudBlendFurtherSwapTest {

    /** Two days before the event's date. */
    private static final String TWO_DAYS_AHEAD = "2030-01-13T09:00:00Z";

    /** The day before it: where a retry of a slot sent two days ahead lands after UK midnight. */
    private static final String TOMORROW = "2030-01-14T00:10:00Z";

    private static final int BLOCKED_BLEND = 95;

    private final ForecastEvaluationRepository repository = mock(ForecastEvaluationRepository.class);
    private final SlotAtmosphereWriter writer = mock(SlotAtmosphereWriter.class);

    private static AtmosphericData fetched(int met, int metFar) {
        return TestAtmosphericData.builder().solarEventTime(SUNSET).targetType(TargetType.SUNSET)
                .windDirection(WIND_FROM).windSpeed(BigDecimal.valueOf(WIND_SPEED))
                .directionalCloud(new DirectionalCloudData(met, 10, 10, 10, 10, 10, metFar))
                .cloudApproach(LowCloudBlendFurtherTest.data().cloudApproach()).build();
    }

    /** Cells whose cone points blend to {@code cone} in every hour and the far point to {@code far}. */
    private static CloudPointCache cache(int cone, int far) {
        Map<String, OpenMeteoForecastResponse> cells = LowCloudBlendFixtures.cells(
                LowCloudBlendFurtherTest.response(LowCloudBlendFurtherTest.series(Map.of(), cone)));
        put(cells, points().get(DirectionalSamplingGeometry.FAR_SOLAR_POINT_INDEX),
                LowCloudBlendFurtherTest.response(LowCloudBlendFurtherTest.series(Map.of(), far)));
        return new CloudPointCache(cells);
    }

    private ForecastService service(AtmosphericData data, String mode, String further, String clock) {
        SolarService solar = mock(SolarService.class);
        when(solar.sunsetUtc(LAT, LON, DATE)).thenReturn(SUNSET);
        when(solar.sunsetAzimuthDeg(LAT, LON, DATE)).thenReturn(AZIMUTH);
        OpenMeteoService openMeteo = mock(OpenMeteoService.class);
        WeatherExtractionResult extraction = new WeatherExtractionResult(data, null, null);
        ForecastRequest request = new ForecastRequest(LAT, LON, "Bamburgh", DATE, TargetType.SUNSET);
        when(openMeteo.getAtmosphericDataFromCache(eq(request), eq(SUNSET), eq(Map.of("k", extraction))))
                .thenReturn(extraction);
        when(openMeteo.getAtmosphericDataWithResponse(eq(request), eq(SUNSET), eq(null))).thenReturn(extraction);
        ForecastDataAugmentor augmentor = mock(ForecastDataAugmentor.class,
                invocation -> invocation.getArgument(0));
        when(repository.save(argThat((ForecastEvaluationEntity e) -> e != null && DATE.equals(e.getTargetDate()))))
                .thenAnswer(inv -> {
                    ForecastEvaluationEntity saved = inv.getArgument(0);
                    saved.setId(1L);
                    return saved;
                });
        return new ForecastService(solar, openMeteo, augmentor, repository, mock(ApplicationEventPublisher.class),
                new WeatherTriageEvaluator(), writer, Clock.fixed(Instant.parse(clock), ZoneOffset.UTC),
                new AppBuild("v1.0.0"), LowCloudBlendFurtherTest.step(mode, further));
    }

    private static PrefetchedInputs inputs(AtmosphericData data, CloudPointCache cache) {
        return new PrefetchedInputs(Map.of("k", new WeatherExtractionResult(data, null, null)), cache, null, null);
    }

    /** Collects the slot; a slot that passes triage is persisted as PENDING. Returns the saved row. */
    private ForecastEvaluationEntity collect(AtmosphericData data, String further, String clock,
            CloudPointCache cache, boolean triaged) {
        ForecastService service = service(data, "off", further, clock);
        ForecastPreEvalResult result = service.fetchWeatherAndTriage(LOCATION, DATE, TargetType.SUNSET,
                Set.of(), EvaluationModel.HAIKU, null, inputs(data, cache));
        assertThat(result.triaged()).isEqualTo(triaged);
        if (!triaged) {
            service.persistPendingEvaluation(result);
        }
        ArgumentCaptor<ForecastEvaluationEntity> saved = ArgumentCaptor.forClass(ForecastEvaluationEntity.class);
        verify(repository).save(saved.capture());
        return saved.getValue();
    }

    @ParameterizedTest
    @CsvSource({"two-days, 2030-01-13T09:00:00Z, 2", "two-and-three-days, 2030-01-13T09:00:00Z, 2",
        "two-and-three-days, 2030-01-12T09:00:00Z, 3"})
    @DisplayName("a blend over 80 stands down a slot today's number let in, and the row holds the blend")
    void blendStandsDown(String further, String clock, int daysAhead) {
        LowCloudBlend.Tables tables = LowCloudBlend.Tables.forDaysAhead(daysAhead);
        assertThat(tables.cone(BLOCKED_BLEND)).isGreaterThan(80);

        ForecastEvaluationEntity row = collect(fetched(20, 25), further, clock, cache(BLOCKED_BLEND, 60), true);

        assertThat(row.getTriage().getMessage()).isEqualTo(
                "Solar horizon low cloud " + tables.cone(BLOCKED_BLEND) + "% — sun blocked");
        assertThat(row.getDirectionalCloud().getSolarLow()).isEqualTo(tables.cone(BLOCKED_BLEND));
        assertThat(row.getDirectionalCloud().getFarSolarLow()).isEqualTo(tables.far(60));
        assertThat(row.getLowCloudBlend().getMetSolarLowCloud()).isEqualTo(20);
        assertThat(row.getLowCloudBlend().getMetFarSolarLowCloud()).isEqualTo(25);
        assertThat(row.getLowCloudBlend().getUsed()).isTrue();
        assertThat(row.getLowCloudBlend().getRescue()).isNull();
    }

    @ParameterizedTest
    @CsvSource({"two-days, 2030-01-13T09:00:00Z, 2", "two-and-three-days, 2030-01-12T09:00:00Z, 3"})
    @DisplayName("a blend at or under 80 lets in a slot today's number refused, and the row holds the blend")
    void blendLetsIn(String further, String clock, int daysAhead) {
        LowCloudBlend.Tables tables = LowCloudBlend.Tables.forDaysAhead(daysAhead);

        ForecastEvaluationEntity row = collect(fetched(95, 90), further, clock, cache(40, 45), false);

        assertThat(row.getTriage()).isNull();
        assertThat(row.getDirectionalCloud().getSolarLow()).isEqualTo(tables.cone(40));
        assertThat(row.getDirectionalCloud().getFarSolarLow()).isEqualTo(tables.far(45));
        assertThat(row.getLowCloudBlend().getMetSolarLowCloud()).isEqualTo(95);
        assertThat(row.getLowCloudBlend().getMetFarSolarLowCloud()).isEqualTo(90);
        assertThat(row.usedLowCloudBlend()).isTrue();
    }

    @Test
    @DisplayName("a cone equal to today's still counts as used when the far point or the trend differs")
    void equalConeCountsAsUsed() {
        int cone = LowCloudBlend.Tables.forDaysAhead(2).cone(40);

        ForecastEvaluationEntity row = collect(fetched(cone, 20), "two-days", TWO_DAYS_AHEAD, cache(40, 45),
                false);

        assertThat(row.getDirectionalCloud().getSolarLow()).isEqualTo(cone);
        assertThat(row.getDirectionalCloud().getFarSolarLow()).isNotEqualTo(20);
        assertThat(row.getLowCloudBlend().getMetSolarLowCloud()).isEqualTo(cone);
        assertThat(row.usedLowCloudBlend()).isTrue();
    }

    @Test
    @DisplayName("day 3 under two-days records the blend and uses nothing")
    void dayThreeUnderTwoDays() {
        ForecastEvaluationEntity row = collect(fetched(20, 25), "two-days", "2030-01-12T09:00:00Z",
                cache(BLOCKED_BLEND, 60), false);

        assertThat(row.getDirectionalCloud().getSolarLow()).isEqualTo(20);
        assertThat(row.getLowCloudBlend().getUsed()).isFalse();
        assertThat(row.getLowCloudBlend().getBlendSolarLowCloud()).isNotNull();
        assertThat(row.usedLowCloudBlend()).isFalse();
    }

    // ── Claude's message ────────────────────────────────────────────────────────

    private static AtmosphericData applied(String mode, String further, int daysAhead, AtmosphericData data,
            CloudPointCache cache, LocationEntity location) {
        return LowCloudBlendFurtherTest.apply(LowCloudBlendFurtherTest.step(mode, further), data, location,
                daysAhead, NOW, cache);
    }

    private static CloudPointCache furtherCache() {
        return new CloudPointCache(LowCloudBlendFurtherTest.cells(NOW));
    }

    @ParameterizedTest
    @CsvSource({
        "off, off, 2", "off, record, 2", "off, record, 3", "off, two-days, 3", "off, two-days, 0",
        "off, two-and-three-days, 1", "record, two-days, 1", "rescue, two-days, 0"})
    @DisplayName("off, record, day 3 under two-days and a day 0 or 1 that is not rescued: the same message")
    void sameMessage(String mode, String further, int daysAhead) {
        AtmosphericData today = fetched(20, 25);
        PromptBuilder builder = new PromptBuilder();

        AtmosphericData result = applied(mode, further, daysAhead, today, furtherCache(), LOCATION);

        assertThat(builder.buildUserMessage(result)).isEqualTo(builder.buildUserMessage(today));
    }

    @Test
    @DisplayName("a wood and a slot with no blend send today's message, byte for byte")
    void sameMessageForAWoodOrNoBlend() {
        AtmosphericData today = fetched(87, 83);
        PromptBuilder builder = new PromptBuilder();
        LocationEntity wood = LowCloudBlendFurtherTest.location(LocationType.WOODLAND);

        AtmosphericData wooded = applied("off", "two-days", 2, today, furtherCache(), wood);
        AtmosphericData noBlend = applied("off", "two-days", 2, today, null, LOCATION);

        assertThat(wooded).isSameAs(today);
        assertThat(builder.buildUserMessage(noBlend)).isEqualTo(builder.buildUserMessage(today));
        assertThat(noBlend.lowCloudBlend().used()).isFalse();
    }

    @Test
    @DisplayName("a swapped slot's message differs only in the sun-side low cloud and what it drives")
    void swappedMessage() {
        AtmosphericData today = fetched(87, 83);
        PromptBuilder builder = new PromptBuilder();

        AtmosphericData result = applied("off", "two-days", 2, today, furtherCache(), LOCATION);

        CloudApproachData expected = new CloudApproachData(new SolarCloudTrend(List.of(
                new SolarCloudTrend.SolarCloudSlot(3, 14, 40, 30), new SolarCloudTrend.SolarCloudSlot(2, 22, 40, 30),
                new SolarCloudTrend.SolarCloudSlot(1, 35, 40, 30), new SolarCloudTrend.SolarCloudSlot(0, 42, 40, 30))),
                new UpwindCloudSample(result.cloudApproach().upwindSample().distanceKm(), WIND_FROM, 81, 71));
        String swapped = builder.buildUserMessage(result);
        assertThat(swapped).isEqualTo(builder.buildUserMessage(today
                .withDirectionalCloud(new DirectionalCloudData(42, 10, 10, 10, 10, 10, 53))
                .withCloudApproach(expected)));
        assertThat(differingLines(builder.buildUserMessage(today), swapped)).allSatisfy(line ->
                // The antisolar line differs only by the blocked label that today's number drives.
                assertThat(line).matches("(Solar horizon|Beyond horizon|Upwind sample|COMBINED APPROACH).*"
                        + "|Antisolar horizon \\(away from sun\\): Low 10%, Mid 10%, High 10%"));
        assertThat(swapped).doesNotContain("87%", "83%", "SOLAR BLOCKED");
    }

    private static List<String> differingLines(String before, String after) {
        List<String> old = before.lines().toList();
        List<String> lines = new ArrayList<>(after.lines().toList());
        old.forEach(lines::remove);
        assertThat(lines).isNotEmpty();
        return lines;
    }

    @Test
    @DisplayName("two days ahead a null trend or upwind sample stays null")
    void absentStaysAbsent() {
        AtmosphericData today = fetched(87, 83);
        AtmosphericData noTrend = today.withCloudApproach(
                new CloudApproachData(null, new UpwindCloudSample(99, WIND_FROM, 71, 69)));
        AtmosphericData noUpwind = today.withCloudApproach(
                new CloudApproachData(today.cloudApproach().solarTrend(), null));

        AtmosphericData a = applied("off", "two-days", 2, noTrend, furtherCache(), LOCATION);
        AtmosphericData b = applied("off", "two-days", 2, noUpwind, furtherCache(), LOCATION);
        AtmosphericData c = applied("off", "two-days", 2, today.withCloudApproach(null), furtherCache(), LOCATION);

        assertThat(a.cloudApproach().solarTrend()).isNull();
        assertThat(a.cloudApproach().upwindSample().currentLowCloudPercent()).isEqualTo(81);
        assertThat(b.cloudApproach().upwindSample()).isNull();
        assertThat(b.cloudApproach().solarTrend().slots()).hasSize(4);
        assertThat(c.cloudApproach()).isNull();
        assertThat(c.directionalCloud().solarLowCloudPercent()).isEqualTo(42);
    }

    @Test
    @DisplayName("a blended upwind point that is missing drops only the upwind line")
    void missingUpwind() {
        Map<String, OpenMeteoForecastResponse> cells = LowCloudBlendFurtherTest.cells(NOW);
        double[] upwind = LowCloudBlendFurtherTest.upwind(NOW);
        cells.remove(CloudPointCache.gridKey(upwind[0], upwind[1]));

        AtmosphericData result = applied("off", "two-days", 2, fetched(87, 83), new CloudPointCache(cells),
                LOCATION);

        assertThat(result.cloudApproach().upwindSample()).isNull();
        assertThat(result.directionalCloud().solarLowCloudPercent()).isEqualTo(42);
        assertThat(result.lowCloudBlend().used()).isTrue();
        assertThat(new PromptBuilder().buildUserMessage(result)).doesNotContain("Upwind sample");
    }

    @Test
    @DisplayName("51 hours to the event hour swaps; a minute less keeps today's number and records not used")
    void fiftyOneHourEdge() {
        AtmosphericData today = fetched(87, 83);
        java.time.LocalDateTime late = NOW.plusMinutes(1);

        AtmosphericData at = LowCloudBlendFurtherTest.apply(LowCloudBlendFurtherTest.step("off", "two-days"),
                today, LOCATION, 2, NOW, furtherCache());
        AtmosphericData inside = LowCloudBlendFurtherTest.apply(LowCloudBlendFurtherTest.step("off", "two-days"),
                today, LOCATION, 2, late, new CloudPointCache(LowCloudBlendFurtherTest.cells(late)));

        assertThat(at.lowCloudBlend().used()).isTrue();
        assertThat(inside.lowCloudBlend().used()).isFalse();
        assertThat(inside.withLowCloudBlend(null)).isEqualTo(today);
    }

    // ── retry with a partly failed cloud pre-fetch ──────────────────────────────

    private final ForecastDataAugmentor cloudAugmentor = mock(ForecastDataAugmentor.class,
            invocation -> invocation.getArgument(0));
    private final OpenMeteoService onDemandWeather = mock(OpenMeteoService.class);

    /** Weather with no directional reading, as fetched: the augmentation is what adds one. */
    private static AtmosphericData bare() {
        return TestAtmosphericData.builder().solarEventTime(SUNSET).targetType(TargetType.SUNSET).lowCloud(0).build();
    }

    /** A non-empty cache that lacks every one of this slot's points. */
    private static CloudPointCache elsewhere() {
        return new CloudPointCache(Map.of(CloudPointCache.gridKey(57.0, -4.0),
                LowCloudBlendFurtherTest.response(null)));
    }

    /**
     * A service whose directional augmentation reads a non-empty cache as production does, and reads
     * {@code live} on demand (nothing when null).
     */
    private ForecastService cloudReadingService(DirectionalCloudData live, String clock) {
        SolarService solar = mock(SolarService.class);
        when(solar.sunsetUtc(LAT, LON, DATE)).thenReturn(SUNSET);
        when(solar.sunsetAzimuthDeg(LAT, LON, DATE)).thenReturn(AZIMUTH);
        WeatherExtractionResult extraction = new WeatherExtractionResult(bare(), null, null);
        ForecastRequest request = new ForecastRequest(LAT, LON, "Bamburgh", DATE, TargetType.SUNSET);
        when(onDemandWeather.getAtmosphericDataFromCache(eq(request), eq(SUNSET), eq(Map.of("k", extraction))))
                .thenReturn(extraction);
        when(onDemandWeather.getAtmosphericDataWithResponse(eq(request), eq(SUNSET), eq(null)))
                .thenReturn(extraction);
        doAnswer(invocation -> {
            AtmosphericData base = invocation.getArgument(0);
            CloudPointCache cache = invocation.getArgument(6);
            DirectionalCloudData read = cache == null ? live : CloudPointCacheReader
                    .fetchDirectionalCloudDataFromCache(LAT, LON, AZIMUTH, SUNSET, TargetType.SUNSET, cache);
            return read == null ? base : base.withDirectionalCloud(read);
        }).when(cloudAugmentor).augmentWithDirectionalCloud(argThat(d -> d != null), eq(LAT), eq(LON),
                eq(AZIMUTH), eq(SUNSET), isNull(), nullable(CloudPointCache.class));
        return new ForecastService(solar, onDemandWeather, cloudAugmentor, repository,
                mock(ApplicationEventPublisher.class), new WeatherTriageEvaluator(), writer,
                Clock.fixed(Instant.parse(clock), ZoneOffset.UTC), new AppBuild("v1.0.0"),
                LowCloudBlendFurtherTest.step("off", "two-days"));
    }

    private static Optional<ForecastPreEvalResult> retryOn(ForecastService service, PrefetchedInputs source) {
        return service.fetchWeatherAndTriageRescued(LOCATION, DATE, TargetType.SUNSET, Set.of(),
                EvaluationModel.HAIKU, source);
    }

    private static DirectionalCloudData live(int low) {
        return new DirectionalCloudData(low, 10, 10, 10, 10, 10, low);
    }

    private void verifyDirectionalReads(int count) {
        verify(cloudAugmentor, times(count)).augmentWithDirectionalCloud(argThat(d -> d != null), eq(LAT), eq(LON),
                eq(AZIMUTH), eq(SUNSET), isNull(), nullable(CloudPointCache.class));
    }

    private void verifyNoRowSaved() {
        verify(repository, never()).save(argThat((ForecastEvaluationEntity e) -> e != null));
    }

    @Test
    @DisplayName("retry: a partial cache is dropped and the slot rated on today's live directional reading")
    void partialCacheReadsLive() {
        ForecastPreEvalResult result = retryOn(cloudReadingService(live(20), TWO_DAYS_AHEAD),
                inputs(bare(), elsewhere())).orElseThrow();

        assertThat(result.triaged()).isFalse();
        assertThat(result.atmosphericData().directionalCloud()).isEqualTo(live(20));
        verifyDirectionalReads(2);
        verifyNoRowSaved();
    }

    @Test
    @DisplayName("retry: a partial cache whose live reading refuses on low cloud leaves the slot failed")
    void partialCacheLiveRefuses() {
        assertThat(retryOn(cloudReadingService(live(85), TWO_DAYS_AHEAD), inputs(bare(), elsewhere()))).isEmpty();

        verifyDirectionalReads(2);
        verifyNoRowSaved();
    }

    @Test
    @DisplayName("retry: no directional reading live either leaves the slot failed, after one re-read")
    void noDirectionalAnywhere() {
        assertThat(retryOn(cloudReadingService(null, TWO_DAYS_AHEAD), inputs(bare(), elsewhere()))).isEmpty();

        verifyDirectionalReads(2);
        verifyNoRowSaved();
    }

    @Test
    @DisplayName("retry: an on-demand read with no directional reading is not repeated")
    void onDemandWithoutDirectional() {
        assertThat(retryOn(cloudReadingService(null, TWO_DAYS_AHEAD), PrefetchedInputs.NONE)).isEmpty();

        verifyDirectionalReads(1);
        verifyNoRowSaved();
    }

    @Test
    @DisplayName("retry: a re-read whose weather fetch fails leaves the slot failed, without throwing")
    void reReadWeatherFails() {
        ForecastService service = cloudReadingService(live(20), TWO_DAYS_AHEAD);
        doThrow(new IllegalStateException("429")).when(onDemandWeather).getAtmosphericDataWithResponse(
                eq(new ForecastRequest(LAT, LON, "Bamburgh", DATE, TargetType.SUNSET)), eq(SUNSET), eq(null));

        assertThat(retryOn(service, inputs(bare(), elsewhere()))).isEmpty();

        verify(onDemandWeather, times(1)).getAtmosphericDataWithResponse(
                eq(new ForecastRequest(LAT, LON, "Bamburgh", DATE, TargetType.SUNSET)), eq(SUNSET), eq(null));
        verifyNoRowSaved();
    }

    @Test
    @DisplayName("retry: a genuine refusal on the prefetched reading is not read a second time")
    void genuineRefusalNotReRead() {
        CloudPointCache noBlendSeries = new CloudPointCache(
                LowCloudBlendFixtures.cells(LowCloudBlendFurtherTest.response(null)));

        assertThat(retryOn(cloudReadingService(live(20), TWO_DAYS_AHEAD), inputs(bare(), noBlendSeries))).isEmpty();

        verifyDirectionalReads(1);
        verifyNoRowSaved();
    }

    @Test
    @DisplayName("retry: a tomorrow slot with a partial cache is left failed and not read again, as before")
    void partialCacheTomorrow() {
        assertThat(retryOn(cloudReadingService(live(20), TOMORROW), inputs(bare(), elsewhere()))).isEmpty();

        verifyDirectionalReads(1);
        verifyNoRowSaved();
    }

    // ── retry ───────────────────────────────────────────────────────────────────

    private Optional<ForecastPreEvalResult> retry(AtmosphericData data, String mode, String clock,
            PrefetchedInputs source) {
        return service(data, mode, "two-days", clock).fetchWeatherAndTriageRescued(LOCATION, DATE,
                TargetType.SUNSET, Set.of(), EvaluationModel.HAIKU, source);
    }

    @Test
    @DisplayName("retry two days ahead: with the blend there it is used, and may stand the slot down")
    void retryOnTheBlend() {
        AtmosphericData today = fetched(20, 25);

        ForecastPreEvalResult open = retry(today, "off", TWO_DAYS_AHEAD, inputs(today, cache(40, 45))).orElseThrow();
        ForecastPreEvalResult shut = retry(today, "off", TWO_DAYS_AHEAD, inputs(today, cache(BLOCKED_BLEND, 45)))
                .orElseThrow();

        assertThat(open.triaged()).isFalse();
        assertThat(open.atmosphericData().directionalCloud().solarLowCloudPercent()).isEqualTo(
                LowCloudBlend.Tables.forDaysAhead(2).cone(40));
        assertThat(shut.triaged()).isTrue();
        verify(repository).save(argThat((ForecastEvaluationEntity e) -> e.getTriage() != null
                && e.getLowCloudBlend().getUsed()));
    }

    @ParameterizedTest
    @CsvSource({"80, true", "81, false", "20, true"})
    @DisplayName("retry two days ahead with no blend: today's number, unless it would stand it down on low cloud")
    void retryWithoutABlendTwoDaysAhead(int met, boolean retried) {
        AtmosphericData today = fetched(met, 85);

        Optional<ForecastPreEvalResult> fromPrefetch = retry(today, "off", TWO_DAYS_AHEAD, inputs(today, null));
        Optional<ForecastPreEvalResult> onDemand = retry(today, "off", TWO_DAYS_AHEAD, PrefetchedInputs.NONE);

        assertThat(fromPrefetch.map(ForecastPreEvalResult::triaged)).isEqualTo(
                retried ? Optional.of(false) : Optional.empty());
        assertThat(onDemand.map(ForecastPreEvalResult::triaged)).isEqualTo(
                retried ? Optional.of(false) : Optional.empty());
        verify(repository, never()).save(argThat((ForecastEvaluationEntity e) -> e != null));
    }

    @Test
    @DisplayName("retry two days ahead with no blend: rain still stands it down as usual")
    void retryWithoutABlendStillTriages() {
        AtmosphericData wet = TestAtmosphericData.builder().solarEventTime(SUNSET).targetType(TargetType.SUNSET)
                .precipitation(new BigDecimal("3.0"))
                .directionalCloud(new DirectionalCloudData(20, 10, 10, 10, 10, 10, 20)).build();

        ForecastPreEvalResult result = retry(wet, "off", TWO_DAYS_AHEAD, PrefetchedInputs.NONE).orElseThrow();

        assertThat(result.triaged()).isTrue();
        assertThat(result.triageReason()).isEqualTo("Precipitation 3.0 mm — active rain");
        verify(repository).save(argThat((ForecastEvaluationEntity e) -> e.getTriage() != null));
    }

    @ParameterizedTest
    @CsvSource({"off", "record", "rescue"})
    @DisplayName("retried after UK midnight it is a tomorrow slot: with no blend it is left failed")
    void midnightCrossingWithoutABlend(String mode) {
        AtmosphericData today = fetched(20, 25);

        assertThat(retry(today, mode, TOMORROW, inputs(today, null))).isEmpty();
        assertThat(retry(today, mode, TOMORROW, PrefetchedInputs.NONE)).isEmpty();
        verify(repository, never()).save(argThat((ForecastEvaluationEntity e) -> e != null));
    }

    @Test
    @DisplayName("retried after midnight with a blend, it follows the rescue rule on today's number")
    void midnightCrossingWithABlend() {
        AtmosphericData clear = fetched(20, 25);
        AtmosphericData refused = fetched(85, 85);

        ForecastPreEvalResult open = retry(clear, "rescue", TOMORROW, inputs(clear, cache(30, 40))).orElseThrow();
        ForecastPreEvalResult rescued = retry(refused, "rescue", TOMORROW, inputs(refused, cache(30, 40)))
                .orElseThrow();

        assertThat(open.atmosphericData().directionalCloud().solarLowCloudPercent()).isEqualTo(20);
        assertThat(rescued.atmosphericData().directionalCloud().solarLowCloudPercent()).isEqualTo(
                LowCloudBlend.Tables.ONE_DAY.cone(30));
        assertThat(retry(refused, "record", TOMORROW, inputs(refused, cache(30, 40)))).isEmpty();
    }
}
