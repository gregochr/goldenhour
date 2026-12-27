package com.gregochr.goldenhour.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.SolarEventType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.AuroraTomorrowSummary;
import com.gregochr.goldenhour.model.AuroraTonightSummary;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingRefreshedEvent;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.HotTopic;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.model.SeasonalWindow;
import com.gregochr.goldenhour.model.Verdict;
import com.gregochr.goldenhour.entity.DailyBriefingCacheEntity;
import com.gregochr.goldenhour.repository.DailyBriefingCacheRepository;
import com.gregochr.goldenhour.service.evaluation.BluebellGlossService;
import com.gregochr.goldenhour.service.evaluation.BriefingGlossService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationEventPublisher;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.MonthDay;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletionException;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Exact-value tests for the named steps {@link BriefingService#doRefreshBriefing} and
 * {@link BriefingService#getCachedBriefingForApi()} were split into. Every collaborator is a mock, so
 * each assertion names the one value a step must hand on.
 */
@ExtendWith(MockitoExtension.class)
class BriefingServiceStepsTest {

    private static final SeasonalWindow BLUEBELL =
            new SeasonalWindow(MonthDay.of(4, 18), MonthDay.of(5, 18), "BLUEBELL");
    private static final Clock CLOCK = Clock.fixed(Instant.parse("2026-01-15T12:00:00Z"), ZoneOffset.UTC);
    private static final LocalDate TODAY = LocalDate.of(2026, 1, 15);
    private static final LocalDateTime NOW = LocalDateTime.of(2026, 1, 15, 12, 0);

    @Mock
    private LocationService locationService;
    @Mock
    private BriefingWeatherLoader weatherLoader;
    @Mock
    private JobRunService jobRunService;
    @Mock
    private DailyBriefingCacheRepository briefingCacheRepository;
    @Mock
    private BriefingHeadlineGenerator headlineGenerator;
    @Mock
    private BriefingGlossService glossService;
    @Mock
    private BluebellGlossService bluebellGlossService;
    @Mock
    private BriefingAuroraSummaryBuilder auroraSummaryBuilder;
    @Mock
    private BriefingHierarchyBuilder hierarchyBuilder;
    @Mock
    private BriefingSlotBuilder slotBuilder;
    @Mock
    private ApplicationEventPublisher eventPublisher;
    @Mock
    private HotTopicAggregator hotTopicAggregator;
    @Mock
    private EvaluationViewService evaluationViewService;
    @Mock
    private NlcClarityService nlcClarityService;
    @Mock
    private MeteorClarityService meteorClarityService;
    @Mock
    private SurgeCurveService surgeCurveService;
    @Mock
    private MarineWaveRefreshService marineWaveRefreshService;
    @Mock
    private BriefingRegionSnapshotService regionSnapshotService;
    @Mock
    private ServedBriefingAssembler assembler;
    @Mock
    private EclipseSightAssembler eclipseSightAssembler;
    @Mock
    private TideExtremeSnapshot tideSnapshot;

    private final ExecutorService pool = Executors.newCachedThreadPool();

    private BriefingService service() {
        return service(CLOCK);
    }

    private BriefingService service(Clock clock) {
        return new BriefingService(locationService, weatherLoader, jobRunService, briefingCacheRepository,
                new ObjectMapper().findAndRegisterModules(), headlineGenerator, glossService,
                bluebellGlossService, auroraSummaryBuilder, hierarchyBuilder, slotBuilder, eventPublisher,
                hotTopicAggregator, evaluationViewService, BLUEBELL, nlcClarityService, meteorClarityService,
                surgeCurveService, clock, marineWaveRefreshService, regionSnapshotService, assembler,
                new BriefingRegionEvaluationRollup(clock), eclipseSightAssembler, new ServedBriefingEpoch());
    }

    @AfterEach
    void stopPool() {
        pool.shutdownNow();
    }

    private static LocationEntity location(long id, Set<LocationType> types, Set<SolarEventType> events) {
        return LocationEntity.builder().id(id).name("Loc" + id).lat(55).lon(-1)
                .locationType(types).solarEventType(events).build();
    }

    private static BriefingSlot slot(String name) {
        return new BriefingSlot(name, NOW, Verdict.GO, null, BriefingSlot.TideInfo.NONE, List.of());
    }

    private static BriefingWeatherLoader.HorizonCloudData horizon(
            Map<Long, Map<TargetType, String>> keys, Map<Long, Map<TargetType, String>> antiKeys,
            Map<String, OpenMeteoForecastResponse> responses) {
        return new BriefingWeatherLoader.HorizonCloudData(keys, antiKeys, responses);
    }

    private static final BriefingWeatherLoader.HorizonCloudData NO_HORIZON =
            horizon(Map.of(), Map.of(), Map.of());

    // ---------------------------------------------------------------- briefingDates

    @Test
    @DisplayName("briefingDates covers five consecutive dates starting on today")
    void briefingDates_isFiveConsecutiveDatesFromToday() {
        assertThat(BriefingService.briefingDates(LocalDate.of(2026, 12, 30))).containsExactly(
                LocalDate.of(2026, 12, 30), LocalDate.of(2026, 12, 31), LocalDate.of(2027, 1, 1),
                LocalDate.of(2027, 1, 2), LocalDate.of(2027, 1, 3));
    }

    // ---------------------------------------------------------------- isAboveThreshold

    @Test
    @DisplayName("an empty build (no locations attempted) counts as above threshold")
    void isAboveThreshold_nothingAttempted_isTrue() {
        assertThat(BriefingService.isAboveThreshold(0, 0)).isTrue();
    }

    @Test
    @DisplayName("exactly half succeeding is above threshold")
    void isAboveThreshold_exactlyHalf_isTrue() {
        assertThat(BriefingService.isAboveThreshold(1, 1)).isTrue();
    }

    @Test
    @DisplayName("49 of 100 succeeding is below threshold")
    void isAboveThreshold_fortyNinePercent_isFalse() {
        assertThat(BriefingService.isAboveThreshold(49, 51)).isFalse();
    }

    @Test
    @DisplayName("one of three succeeding (33 per cent, integer division) is below threshold")
    void isAboveThreshold_oneOfThree_isFalse() {
        assertThat(BriefingService.isAboveThreshold(1, 2)).isFalse();
    }

    @Test
    @DisplayName("two of three succeeding (66 per cent) is above threshold")
    void isAboveThreshold_twoOfThree_isTrue() {
        assertThat(BriefingService.isAboveThreshold(2, 1)).isTrue();
    }

    @Test
    @DisplayName("all failed is below threshold")
    void isAboveThreshold_allFailed_isFalse() {
        assertThat(BriefingService.isAboveThreshold(0, 4)).isFalse();
    }

    @Test
    @DisplayName("all succeeded is above threshold")
    void isAboveThreshold_allSucceeded_isTrue() {
        assertThat(BriefingService.isAboveThreshold(3, 0)).isTrue();
    }

    // ---------------------------------------------------------------- seasonalFeatures

    @Test
    @DisplayName("seasonalFeatures lists BLUEBELL inside the bloom window")
    void seasonalFeatures_inBloom_listsBluebell() {
        assertThat(service().seasonalFeatures(LocalDate.of(2026, 5, 1))).containsExactly("BLUEBELL");
    }

    @Test
    @DisplayName("seasonalFeatures is empty outside the bloom window")
    void seasonalFeatures_outOfBloom_isEmpty() {
        assertThat(service().seasonalFeatures(TODAY)).isEmpty();
    }

    // ---------------------------------------------------------------- colourCandidates

    @Test
    @DisplayName("colourCandidates keeps year-round colour sites and drops out-of-season bluebell and wildlife")
    void colourCandidates_outOfSeason_keepsOnlyYearRoundColour() {
        LocationEntity landscape = location(1, Set.of(LocationType.LANDSCAPE), Set.of());
        LocationEntity wildlife = location(2, Set.of(LocationType.WILDLIFE), Set.of());
        LocationEntity bluebell = location(3, Set.of(LocationType.BLUEBELL), Set.of());
        when(locationService.findAllEnabled()).thenReturn(List.of(landscape, wildlife, bluebell));

        assertThat(service().colourCandidates(BriefingService.briefingDates(TODAY)))
                .containsExactly(landscape);
    }

    @Test
    @DisplayName("colourCandidates admits a bluebell site whose bloom opens inside the window")
    void colourCandidates_bloomOpeningInWindow_admitsBluebell() {
        LocationEntity bluebell = location(3, Set.of(LocationType.BLUEBELL), Set.of());
        when(locationService.findAllEnabled()).thenReturn(List.of(bluebell));

        assertThat(service().colourCandidates(BriefingService.briefingDates(LocalDate.of(2026, 4, 16))))
                .containsExactly(bluebell);
    }

    @Test
    @DisplayName("colourCandidates is empty when no location is enabled")
    void colourCandidates_nothingEnabled_isEmpty() {
        when(locationService.findAllEnabled()).thenReturn(List.of());

        assertThat(service().colourCandidates(BriefingService.briefingDates(TODAY))).isEmpty();
    }

    // ---------------------------------------------------------------- buildSlots

    @Test
    @DisplayName("buildSlots counts a location with no forecast as failed and builds nothing for it")
    void buildSlots_nullForecast_countsFailed() {
        LocationEntity loc = location(1, Set.of(LocationType.LANDSCAPE), Set.of());
        BriefingService.SlotPass pass = service().buildSlots(
                List.of(new BriefingSlotBuilder.LocationWeather(loc, null)),
                List.of(TODAY), NO_HORIZON, tideSnapshot);

        assertThat(pass.slots()).isEmpty();
        assertThat(pass.succeeded()).isZero();
        assertThat(pass.failed()).isEqualTo(1);
        verifyNoInteractions(slotBuilder);
    }

    @Test
    @DisplayName("buildSlots builds sunrise then sunset per date, in date order, and counts the location a success")
    void buildSlots_bothEvents_inOrder() {
        LocationEntity loc = location(1, Set.of(LocationType.LANDSCAPE), Set.of());
        OpenMeteoForecastResponse forecast = new OpenMeteoForecastResponse();
        BriefingSlotBuilder.LocationWeather lw = new BriefingSlotBuilder.LocationWeather(loc, forecast);
        LocalDate d2 = TODAY.plusDays(1);
        BriefingSlot s1 = slot("a");
        BriefingSlot s2 = slot("b");
        BriefingSlot s3 = slot("c");
        BriefingSlot s4 = slot("d");
        when(slotBuilder.buildSlot(lw, TODAY, TargetType.SUNRISE, null, null, tideSnapshot)).thenReturn(s1);
        when(slotBuilder.buildSlot(lw, TODAY, TargetType.SUNSET, null, null, tideSnapshot)).thenReturn(s2);
        when(slotBuilder.buildSlot(lw, d2, TargetType.SUNRISE, null, null, tideSnapshot)).thenReturn(s3);
        when(slotBuilder.buildSlot(lw, d2, TargetType.SUNSET, null, null, tideSnapshot)).thenReturn(s4);

        BriefingService.SlotPass pass = service().buildSlots(List.of(lw), List.of(TODAY, d2), NO_HORIZON,
                tideSnapshot);

        assertThat(pass.slots()).containsExactly(s1, s2, s3, s4);
        assertThat(pass.succeeded()).isEqualTo(1);
        assertThat(pass.failed()).isZero();
    }

    @Test
    @DisplayName("buildSlots skips the sunset for a sunrise-only location")
    void buildSlots_sunriseOnlyLocation_skipsSunset() {
        LocationEntity loc = location(1, Set.of(LocationType.LANDSCAPE), Set.of(SolarEventType.SUNRISE));
        BriefingSlotBuilder.LocationWeather lw =
                new BriefingSlotBuilder.LocationWeather(loc, new OpenMeteoForecastResponse());
        BriefingSlot sunrise = slot("sunrise");
        when(slotBuilder.buildSlot(lw, TODAY, TargetType.SUNRISE, null, null, tideSnapshot)).thenReturn(sunrise);

        BriefingService.SlotPass pass = service().buildSlots(List.of(lw), List.of(TODAY), NO_HORIZON,
                tideSnapshot);

        assertThat(pass.slots()).containsExactly(sunrise);
        verify(slotBuilder, never()).buildSlot(lw, TODAY, TargetType.SUNSET, null, null, tideSnapshot);
    }

    @Test
    @DisplayName("buildSlots briefs a woodland-only location at sunrise only")
    void buildSlots_woodlandOnly_skipsSunset() {
        LocationEntity wood = location(1, Set.of(LocationType.WOODLAND), Set.of());
        BriefingSlotBuilder.LocationWeather lw =
                new BriefingSlotBuilder.LocationWeather(wood, new OpenMeteoForecastResponse());
        BriefingSlot sunrise = slot("wood");
        when(slotBuilder.buildSlot(lw, TODAY, TargetType.SUNRISE, null, null, tideSnapshot)).thenReturn(sunrise);

        BriefingService.SlotPass pass = service().buildSlots(List.of(lw), List.of(TODAY), NO_HORIZON,
                tideSnapshot);

        assertThat(pass.slots()).containsExactly(sunrise);
        verify(slotBuilder, never()).buildSlot(lw, TODAY, TargetType.SUNSET, null, null, tideSnapshot);
    }

    @Test
    @DisplayName("buildSlots drops a slot the slot builder returns null for, but still counts the success")
    void buildSlots_nullSlot_isDropped() {
        LocationEntity loc = location(1, Set.of(LocationType.LANDSCAPE), Set.of(SolarEventType.SUNSET));
        BriefingSlotBuilder.LocationWeather lw =
                new BriefingSlotBuilder.LocationWeather(loc, new OpenMeteoForecastResponse());
        when(slotBuilder.buildSlot(lw, TODAY, TargetType.SUNSET, null, null, tideSnapshot)).thenReturn(null);

        BriefingService.SlotPass pass = service().buildSlots(List.of(lw), List.of(TODAY), NO_HORIZON,
                tideSnapshot);

        assertThat(pass.slots()).isEmpty();
        assertThat(pass.succeeded()).isEqualTo(1);
    }

    @Test
    @DisplayName("buildSlots hands the slot builder the horizon and anti-sun forecasts for that event")
    void buildSlots_passesHorizonAndAntiSunForecasts() {
        LocationEntity loc = location(7, Set.of(LocationType.SEASCAPE), Set.of(SolarEventType.SUNSET));
        BriefingSlotBuilder.LocationWeather lw =
                new BriefingSlotBuilder.LocationWeather(loc, new OpenMeteoForecastResponse());
        OpenMeteoForecastResponse horizonForecast = new OpenMeteoForecastResponse();
        OpenMeteoForecastResponse antiSun = new OpenMeteoForecastResponse();
        BriefingWeatherLoader.HorizonCloudData data = horizon(
                Map.of(7L, Map.of(TargetType.SUNSET, "h")), Map.of(7L, Map.of(TargetType.SUNSET, "a")),
                Map.of("h", horizonForecast, "a", antiSun));
        BriefingSlot built = slot("e");
        when(slotBuilder.buildSlot(lw, TODAY, TargetType.SUNSET, horizonForecast, antiSun, tideSnapshot))
                .thenReturn(built);

        assertThat(service().buildSlots(List.of(lw), List.of(TODAY), data, tideSnapshot).slots())
                .containsExactly(built);
    }

    @Test
    @DisplayName("buildSlots tallies succeeded and failed across a mixed roster")
    void buildSlots_mixedRoster_tallies() {
        LocationEntity ok1 = location(1, Set.of(LocationType.LANDSCAPE), Set.of(SolarEventType.SUNRISE));
        LocationEntity bad = location(2, Set.of(LocationType.LANDSCAPE), Set.of());
        LocationEntity ok2 = location(3, Set.of(LocationType.LANDSCAPE), Set.of(SolarEventType.SUNRISE));
        BriefingSlotBuilder.LocationWeather lw1 =
                new BriefingSlotBuilder.LocationWeather(ok1, new OpenMeteoForecastResponse());
        BriefingSlotBuilder.LocationWeather lw3 =
                new BriefingSlotBuilder.LocationWeather(ok2, new OpenMeteoForecastResponse());
        when(slotBuilder.buildSlot(lw1, TODAY, TargetType.SUNRISE, null, null, tideSnapshot))
                .thenReturn(slot("one"));
        when(slotBuilder.buildSlot(lw3, TODAY, TargetType.SUNRISE, null, null, tideSnapshot))
                .thenReturn(slot("three"));

        BriefingService.SlotPass pass = service().buildSlots(
                List.of(lw1, new BriefingSlotBuilder.LocationWeather(bad, null), lw3),
                List.of(TODAY), NO_HORIZON, tideSnapshot);

        assertThat(pass.succeeded()).isEqualTo(2);
        assertThat(pass.failed()).isEqualTo(1);
        assertThat(pass.slots()).hasSize(2);
    }

    // ---------------------------------------------------------------- enrichedDays

    @Test
    @DisplayName("enrichedDays skips the gloss when no location succeeded")
    void enrichedDays_noSuccess_skipsGloss() {
        JobRunEntity job = JobRunEntity.builder().id(9L).build();
        List<BriefingSlot> slots = List.of(slot("x"));
        List<LocationEntity> locations = List.of(location(1, Set.of(LocationType.LANDSCAPE), Set.of()));
        when(hierarchyBuilder.buildDays(slots, locations, List.of(TODAY))).thenReturn(List.of());

        List<BriefingDay> days = service().enrichedDays(new BriefingService.SlotPass(slots, 0, 2), locations,
                List.of(TODAY), job);

        assertThat(days).isEmpty();
        verify(glossService, never()).generateGlosses(List.of(), 9L);
    }

    @Test
    @DisplayName("enrichedDays returns the glossed days, built for the job run id, when a location succeeded")
    void enrichedDays_someSuccess_returnsGlossedDays() {
        JobRunEntity job = JobRunEntity.builder().id(9L).build();
        List<BriefingSlot> slots = List.of(slot("x"));
        List<LocationEntity> locations = List.of(location(1, Set.of(LocationType.LANDSCAPE), Set.of()));
        BriefingDay glossed = new BriefingDay(TODAY, List.of());
        when(hierarchyBuilder.buildDays(slots, locations, List.of(TODAY))).thenReturn(List.of());
        when(glossService.generateGlosses(List.of(), 9L)).thenReturn(List.of(glossed));

        List<BriefingDay> days = service().enrichedDays(new BriefingService.SlotPass(slots, 1, 0), locations,
                List.of(TODAY), job);

        assertThat(days).containsExactly(glossed);
    }

    // ---------------------------------------------------------------- publishBuild

    private static BriefingService.BriefingBuild build(JobRunEntity job, int succeeded, int failed,
            String headline, List<BriefingDay> days) {
        return new BriefingService.BriefingBuild(job, List.of(TODAY), days, headline, null, null,
                List.<HotTopic>of(), List.of("BLUEBELL"), succeeded, failed, "CLOSED", 123L);
    }

    private static BriefingService.BriefingBuild build(JobRunEntity job, int succeeded, int failed,
            String headline, List<BriefingDay> days, AuroraTonightSummary tonight,
            AuroraTomorrowSummary tomorrow, List<HotTopic> hotTopics, List<String> features) {
        return new BriefingService.BriefingBuild(job, List.of(TODAY), days, headline, tonight, tomorrow,
                hotTopics, features, succeeded, failed, "CLOSED", 123L);
    }

    /** Makes the live overlays fail, so getCachedBriefing returns the cached response exactly as stored. */
    private void disableLiveOverlays() {
        when(auroraSummaryBuilder.buildAuroraTonightCached()).thenThrow(new IllegalStateException("no overlay"));
    }

    /** A clock whose instant the test moves. */
    private static final class MovableClock extends Clock {
        private Instant now;

        MovableClock(Instant now) {
            this.now = now;
        }

        void set(Instant instant) {
            now = instant;
        }

        @Override
        public java.time.ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(java.time.ZoneId zone) {
            return Clock.fixed(now, zone);
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    @Test
    @DisplayName("a healthy build serves the build's own aurora, hot topics and seasonal features")
    void publishBuild_healthy_servesTheBuildsOwnOverlays() {
        disableLiveOverlays();
        AuroraTonightSummary tonight = mock(AuroraTonightSummary.class);
        AuroraTomorrowSummary tomorrow = mock(AuroraTomorrowSummary.class);
        List<HotTopic> topics = List.of(mock(HotTopic.class));
        BriefingDay day = new BriefingDay(TODAY, List.of());
        BriefingService service = service();

        service.publishBuild(build(JobRunEntity.builder().id(5L).build(), 3, 1, "Fresh", List.of(day), tonight,
                tomorrow, topics, List.of("X")));

        assertThat(service.getCachedBriefing()).isEqualTo(new DailyBriefingResponse(NOW, "Fresh", List.of(day),
                tonight, tomorrow, false, topics, List.of("X")));
    }

    @Test
    @DisplayName("a healthy build is cached, persisted, snapshotted, announced and completed")
    void publishBuild_healthy_publishesEverywhere() {
        JobRunEntity job = JobRunEntity.builder().id(5L).build();
        BriefingDay day = new BriefingDay(TODAY, List.of());
        BriefingService service = service();

        service.publishBuild(build(job, 3, 1, "Fresh", List.of(day)));

        assertThat(service.getCachedGeneratedAt()).isEqualTo(NOW);
        assertThat(service.getCachedDays()).containsExactly(day);
        verify(regionSnapshotService).record(NOW, List.of(day));
        verify(jobRunService).completeRun(job, 3, 1, List.of(TODAY));
        ArgumentCaptor<DailyBriefingCacheEntity> saved = ArgumentCaptor.forClass(DailyBriefingCacheEntity.class);
        verify(briefingCacheRepository).save(saved.capture());
        assertThat(saved.getValue().getId()).isEqualTo(1);
        assertThat(saved.getValue().getGeneratedAt()).isEqualTo(NOW);
        assertThat(saved.getValue().getPayload()).contains("\"headline\":\"Fresh\"").contains("\"stale\":false");
        ArgumentCaptor<BriefingRefreshedEvent> event = ArgumentCaptor.forClass(BriefingRefreshedEvent.class);
        verify(eventPublisher).publishEvent(event.capture());
        assertThat(event.getValue().getSource()).isSameAs(service);
    }

    @Test
    @DisplayName("a build below threshold with a last-known-good re-serves it stale, with no snapshot, save or event")
    void publishBuild_belowThresholdWithLkg_servesStale() {
        disableLiveOverlays();
        JobRunEntity job = JobRunEntity.builder().id(5L).build();
        BriefingDay lkgDay = new BriefingDay(TODAY, List.of());
        BriefingDay newDay = new BriefingDay(TODAY.plusDays(1), List.of());
        AuroraTonightSummary lkgTonight = mock(AuroraTonightSummary.class);
        AuroraTomorrowSummary lkgTomorrow = mock(AuroraTomorrowSummary.class);
        List<HotTopic> lkgTopics = List.of(mock(HotTopic.class));
        AuroraTonightSummary newTonight = mock(AuroraTonightSummary.class);
        AuroraTomorrowSummary newTomorrow = mock(AuroraTomorrowSummary.class);
        List<HotTopic> newTopics = List.of(mock(HotTopic.class), mock(HotTopic.class));
        MovableClock movable = new MovableClock(Instant.parse("2026-01-15T09:00:00Z"));
        BriefingService service = service(movable);
        service.publishBuild(build(job, 4, 0, "Good", List.of(lkgDay), lkgTonight, lkgTomorrow, lkgTopics,
                List.of("LKG")));
        movable.set(Instant.parse("2026-01-15T12:00:00Z"));

        service.publishBuild(build(job, 1, 3, "Bad", List.of(newDay), newTonight, newTomorrow, newTopics,
                List.of("NEW")));

        // The LKG's own stamp, headline and days; the failed build's aurora, hot topics and features.
        assertThat(service.getCachedBriefing()).isEqualTo(new DailyBriefingResponse(
                LocalDateTime.of(2026, 1, 15, 9, 0), "Good", List.of(lkgDay), newTonight, newTomorrow, true,
                newTopics, List.of("NEW")));
        verify(regionSnapshotService, times(1)).record(LocalDateTime.of(2026, 1, 15, 9, 0), List.of(lkgDay));
        // Only the first (healthy) build announced; the stale one did not.
        verify(eventPublisher).publishEvent(ArgumentCaptor.forClass(BriefingRefreshedEvent.class).capture());
        verifyNoMoreInteractions(eventPublisher);
        verify(jobRunService).completeRun(job, 1, 3, List.of(TODAY));
    }

    @Test
    @DisplayName("a build below threshold with no last-known-good serves the partial build, unpersisted")
    void publishBuild_belowThresholdNoLkg_servesPartial() {
        JobRunEntity job = JobRunEntity.builder().id(5L).build();
        BriefingDay day = new BriefingDay(TODAY, List.of());
        BriefingService service = service();

        service.publishBuild(build(job, 0, 2, "Partial", List.of(day)));

        DailyBriefingResponse served = service.getCachedBriefing();
        assertThat(served.stale()).isFalse();
        assertThat(served.headline()).isEqualTo("Partial");
        assertThat(served.generatedAt()).isEqualTo(NOW);
        assertThat(served.days()).containsExactly(day);
        verify(regionSnapshotService).record(NOW, List.of(day));
        verifyNoInteractions(briefingCacheRepository, eventPublisher);
        verify(jobRunService).completeRun(job, 0, 2, List.of(TODAY));
    }

    @Test
    @DisplayName("a partial build never becomes the last-known-good: a second failing build is partial too, not stale")
    void publishBuild_partial_leavesLastKnownGoodUnset() {
        JobRunEntity job = JobRunEntity.builder().id(5L).build();
        BriefingDay first = new BriefingDay(TODAY, List.of());
        BriefingDay second = new BriefingDay(TODAY.plusDays(1), List.of());
        BriefingService service = service();
        service.publishBuild(build(job, 0, 2, "First", List.of(first)));

        service.publishBuild(build(job, 0, 2, "Second", List.of(second)));

        DailyBriefingResponse served = service.getCachedBriefing();
        assertThat(served.stale()).isFalse();
        assertThat(served.headline()).isEqualTo("Second");
        assertThat(served.days()).containsExactly(second);
    }

    @Test
    @DisplayName("BriefingBuild.total adds succeeded and failed")
    void briefingBuild_total_isSum() {
        assertThat(build(JobRunEntity.builder().id(1L).build(), 4, 3, "h", List.of()).total()).isEqualTo(7);
    }

    // ---------------------------------------------------------------- getCachedBriefingForApi flights

    private void stubAssemblerNullCache(org.mockito.stubbing.Answer<DailyBriefingResponse> answer) {
        doAnswer(answer).when(assembler).assembleForPlan(null, 0.0);
    }

    @Test
    @DisplayName("an owner whose build throws rethrows the same exception and leaves nothing memoised")
    void servedBuild_ownerRuntimeFailure_rethrowsAndLeavesNoMemo() {
        IllegalStateException boom = new IllegalStateException("boom");
        stubAssemblerNullCache(inv -> {
            throw boom;
        });
        BriefingService service = service();

        assertThatThrownBy(service::getCachedBriefingForApi).isSameAs(boom);
        assertThatThrownBy(service::getCachedBriefingForApi).isSameAs(boom);
        verify(assembler, times(2)).assembleForPlan(null, 0.0);
    }

    @Test
    @DisplayName("an owner whose build throws an Error rethrows the same Error")
    void servedBuild_ownerError_rethrowsSameError() {
        AssertionError bad = new AssertionError("bad");
        stubAssemblerNullCache(inv -> {
            throw bad;
        });

        assertThatThrownBy(service()::getCachedBriefingForApi).isSameAs(bad);
    }

    @Test
    @DisplayName("a null result is memoised: the next call within the window does not reassemble")
    void servedBuild_nullResult_isMemoised() {
        stubAssemblerNullCache(inv -> null);
        BriefingService service = service();

        assertThat(service.getCachedBriefingForApi()).isNull();
        assertThat(service.getCachedBriefingForApi()).isNull();
        verify(assembler, times(1)).assembleForPlan(null, 0.0);
    }

    @Test
    @DisplayName("a joiner receives the owner's RuntimeException itself, and the build ran once")
    void servedBuild_joinerGetsOwnersRuntimeException() throws Exception {
        IllegalStateException boom = new IllegalStateException("boom");
        CountDownLatch inBuild = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        stubAssemblerNullCache(inv -> {
            inBuild.countDown();
            release.await(10, TimeUnit.SECONDS);
            throw boom;
        });
        BriefingService service = service();
        Future<DailyBriefingResponse> owner = pool.submit(service::getCachedBriefingForApi);
        assertThat(inBuild.await(10, TimeUnit.SECONDS)).isTrue();
        AtomicReference<Thread> joinerThread = new AtomicReference<>();
        Future<?> joiner = pool.submit(() -> {
            joinerThread.set(Thread.currentThread());
            service.getCachedBriefingForApi();
        });
        await().atMost(10, TimeUnit.SECONDS).until(
                () -> joinerThread.get() != null && joinerThread.get().getState() == Thread.State.WAITING);
        release.countDown();

        assertThatThrownBy(owner::get).isInstanceOf(ExecutionException.class).hasCause(boom);
        assertThatThrownBy(joiner::get).isInstanceOf(ExecutionException.class).hasCause(boom);
        verify(assembler, times(1)).assembleForPlan(null, 0.0);
    }

    @Test
    @DisplayName("a joiner receives a CompletionException wrapping the owner's Error")
    void servedBuild_joinerGetsCompletionExceptionForError() throws Exception {
        AssertionError bad = new AssertionError("bad");
        CountDownLatch inBuild = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        stubAssemblerNullCache(inv -> {
            inBuild.countDown();
            release.await(10, TimeUnit.SECONDS);
            throw bad;
        });
        BriefingService service = service();
        Future<DailyBriefingResponse> owner = pool.submit(service::getCachedBriefingForApi);
        assertThat(inBuild.await(10, TimeUnit.SECONDS)).isTrue();
        AtomicReference<Thread> joinerThread = new AtomicReference<>();
        Future<?> joiner = pool.submit(() -> {
            joinerThread.set(Thread.currentThread());
            service.getCachedBriefingForApi();
        });
        await().atMost(10, TimeUnit.SECONDS).until(
                () -> joinerThread.get() != null && joinerThread.get().getState() == Thread.State.WAITING);
        release.countDown();

        assertThatThrownBy(owner::get).isInstanceOf(ExecutionException.class).hasCause(bad);
        assertThatThrownBy(joiner::get).isInstanceOf(ExecutionException.class)
                .cause().isInstanceOf(CompletionException.class).hasCause(bad);
    }
}
