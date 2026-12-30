package com.gregochr.goldenhour.service;

import java.util.Map;
import java.time.LocalDateTime;
import org.slf4j.LoggerFactory;
import ch.qos.logback.core.read.ListAppender;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.Logger;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.model.TideFetchResult;
import com.gregochr.goldenhour.model.TideSourceChange;
import com.gregochr.goldenhour.service.notification.AdminAlertService;
import java.util.ArrayList;
import java.util.Set;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.stubbing.Answer;

import java.util.List;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link ScheduledForecastService}.
 *
 * <p>The service holds the tide-refresh and daily-briefing job targets plus the
 * admin tide backfill; forecast orchestration is tested in
 * the (deleted) synchronous engine's tests.
 */
@ExtendWith(MockitoExtension.class)
class ScheduledForecastServiceTest {

    @Mock
    private TideService tideService;

    @Mock
    private LocationService locationService;

    @Mock
    private JobRunService jobRunService;

    @Mock
    private DynamicSchedulerService dynamicSchedulerService;

    @Mock
    private AdminAlertService adminAlertService;

    @Mock
    private TideGaugeCheckService tideGaugeCheckService;

    @Mock
    private WorldTidesRefusalAlert refusalAlert;

    private ScheduledForecastService scheduledForecastService;

    @BeforeEach
    void setUp() {
        scheduledForecastService = new ScheduledForecastService(
                tideService, locationService, jobRunService,
                dynamicSchedulerService, adminAlertService, tideGaugeCheckService, refusalAlert);
    }

    // -------------------------------------------------------------------------
    // refreshTideExtremes
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("refreshTideExtremes() calls tideService for each SEASCAPE coastal location")
    void refreshTideExtremes_callsTideService_forCoastalLocations() {
        LocationEntity durham = LocationEntity.builder().name("Durham UK")
                .locationType(Set.of(LocationType.SEASCAPE)).build();
        when(locationService.findAllEnabled()).thenReturn(List.of(durham));
        when(locationService.isCoastal(durham)).thenReturn(true);

        scheduledForecastService.refreshTideExtremes();

        ArgumentCaptor<LocationEntity> locCaptor = ArgumentCaptor.forClass(LocationEntity.class);
        verify(tideService, times(1)).fetchAndStoreTideExtremesWithOutcome(locCaptor.capture(),
                org.mockito.ArgumentMatchers.isNull());
        assertThat(locCaptor.getValue().getName()).isEqualTo("Durham UK");
    }

    @Test
    @DisplayName("refreshTideExtremes() runs the gauge check once, at the end")
    void refreshTideExtremes_runsGaugeCheckOnce() {
        when(locationService.findAllEnabled()).thenReturn(List.of());

        scheduledForecastService.refreshTideExtremes();

        verify(tideGaugeCheckService, times(1)).runChecks();
    }

    @Test
    @DisplayName("refreshTideExtremes() completes the run even when the gauge check throws")
    void refreshTideExtremes_gaugeCheckFailure_doesNotFailRefresh() {
        when(locationService.findAllEnabled()).thenReturn(List.of());
        when(tideGaugeCheckService.runChecks()).thenThrow(new IllegalStateException("EA down"));

        scheduledForecastService.refreshTideExtremes();

        verify(jobRunService, times(1)).completeRun(any(), org.mockito.ArgumentMatchers.eq(0),
                org.mockito.ArgumentMatchers.eq(0));
    }

    @Test
    @DisplayName("refreshTideExtremes() skips non-SEASCAPE locations")
    void refreshTideExtremes_skipsNonCoastalLocations() {
        LocationEntity durham = LocationEntity.builder().name("Durham UK")
                .locationType(Set.of(LocationType.LANDSCAPE)).build();
        when(locationService.findAllEnabled()).thenReturn(List.of(durham));

        scheduledForecastService.refreshTideExtremes();

        verify(tideService, never()).fetchAndStoreTideExtremesWithOutcome(any(), any());
    }

    @Test
    @DisplayName("refreshTideExtremes() continues after a single location failure")
    void refreshTideExtremes_continuesAfterFailure() {
        LocationEntity durham = LocationEntity.builder().name("Durham UK")
                .locationType(Set.of(LocationType.SEASCAPE)).build();
        LocationEntity scarborough = LocationEntity.builder().name("Scarborough")
                .locationType(Set.of(LocationType.SEASCAPE)).build();
        when(locationService.findAllEnabled()).thenReturn(List.of(durham, scarborough));
        when(locationService.isCoastal(durham)).thenReturn(true);
        when(locationService.isCoastal(scarborough)).thenReturn(true);
        doThrow(new RuntimeException("API error"))
                .when(tideService).fetchAndStoreTideExtremesWithOutcome(
                        org.mockito.ArgumentMatchers.argThat(
                                loc -> "Durham UK".equals(loc.getName())),
                        org.mockito.ArgumentMatchers.isNull());

        scheduledForecastService.refreshTideExtremes();

        ArgumentCaptor<LocationEntity> locCaptor = ArgumentCaptor.forClass(LocationEntity.class);
        verify(tideService, times(2)).fetchAndStoreTideExtremesWithOutcome(locCaptor.capture(),
                org.mockito.ArgumentMatchers.isNull());
        assertThat(locCaptor.getAllValues()).extracting(LocationEntity::getName)
                .containsExactly("Durham UK", "Scarborough");
    }

    // -------------------------------------------------------------------------
    // Tide source-change alert — collected across the refresh, sent once at the end
    // -------------------------------------------------------------------------

    private LocationEntity coastalLocation(String name) {
        LocationEntity location = LocationEntity.builder().name(name)
                .locationType(Set.of(LocationType.SEASCAPE)).build();
        when(locationService.isCoastal(location)).thenReturn(true);
        return location;
    }

    @Test
    @DisplayName("a scheduled refresh sends ONE alert listing every location that changed, after the last fetch")
    void refreshTideExtremes_sendsOneAlertForAllChangedLocations() {
        LocationEntity staithes = coastalLocation("Staithes");
        LocationEntity clean = coastalLocation("Whitby");
        LocationEntity saltburn = coastalLocation("Saltburn");
        when(locationService.findAllEnabled()).thenReturn(List.of(staithes, clean, saltburn));
        TideSourceChange staithesChange = new TideSourceChange("Staithes", null,
                List.of("HIGH 2026-11-09T06:12 UTC -> 2026-11-09T06:58 UTC (+46 min), 5.6 m -> 5.6 m"));
        TideSourceChange saltburnChange = new TideSourceChange("Saltburn", "atlas FES2022 -> FES2024", List.of());
        when(tideService.fetchAndStoreTideExtremesWithOutcome(staithes, null))
                .thenReturn(TideFetchResult.stored(staithesChange));
        when(tideService.fetchAndStoreTideExtremesWithOutcome(saltburn, null))
                .thenReturn(TideFetchResult.stored(saltburnChange));
        // The unchanged location returns no change: stubbed explicitly so its call is not a strict-stubs
        // argument mismatch that the refresh's per-location catch would swallow and count as a failure.
        when(tideService.fetchAndStoreTideExtremesWithOutcome(clean, null))
                .thenReturn(TideFetchResult.stored(null));

        scheduledForecastService.refreshTideExtremes();

        verify(adminAlertService, times(1)).sendTideSourceChangeAlert(List.of(staithesChange, saltburnChange));
        verify(jobRunService).completeRun(null, 3, 0);
    }

    @Test
    @DisplayName("the admin route (Run Now / POST run/tide) sends the same single alert")
    void startTideRefresh_sendsTheAlertToo() {
        LocationEntity staithes = coastalLocation("Staithes");
        when(locationService.findAllEnabled()).thenReturn(List.of(staithes));
        TideSourceChange change = new TideSourceChange("Staithes", "station A -> B", List.of());
        when(tideService.fetchAndStoreTideExtremesWithOutcome(staithes, null))
                .thenReturn(TideFetchResult.stored(change));

        scheduledForecastService.startTideRefresh(Runnable::run);

        verify(adminAlertService, times(1)).sendTideSourceChangeAlert(List.of(change));
    }

    @Test
    @DisplayName("a refresh in which nothing changed sends no alert")
    void refreshTideExtremes_cleanRefreshSendsNothing() {
        LocationEntity whitby = coastalLocation("Whitby");
        when(locationService.findAllEnabled()).thenReturn(List.of(whitby));

        scheduledForecastService.refreshTideExtremes();

        verifyNoInteractions(adminAlertService);
    }

    @Test
    @DisplayName("a failing alert never fails the refresh: the run is still completed")
    void refreshTideExtremes_alertFailureDoesNotFailTheRefresh() {
        LocationEntity staithes = coastalLocation("Staithes");
        when(locationService.findAllEnabled()).thenReturn(List.of(staithes));
        TideSourceChange change = new TideSourceChange("Staithes", "station A -> B", List.of());
        when(tideService.fetchAndStoreTideExtremesWithOutcome(staithes, null))
                .thenReturn(TideFetchResult.stored(change));
        doThrow(new IllegalStateException("mail down"))
                .when(adminAlertService).sendTideSourceChangeAlert(List.of(change));

        scheduledForecastService.refreshTideExtremes();

        verify(jobRunService).completeRun(null, 1, 0);
    }

    @Test
    @DisplayName("a location whose fetch threw contributes nothing, and the others are still reported")
    void refreshTideExtremes_failedLocationDoesNotBlockTheAlert() {
        LocationEntity broken = coastalLocation("Broken");
        LocationEntity staithes = coastalLocation("Staithes");
        when(locationService.findAllEnabled()).thenReturn(List.of(broken, staithes));
        TideSourceChange change = new TideSourceChange("Staithes", "station A -> B", List.of());
        when(tideService.fetchAndStoreTideExtremesWithOutcome(broken, null)).thenThrow(new RuntimeException("boom"));
        when(tideService.fetchAndStoreTideExtremesWithOutcome(staithes, null))
                .thenReturn(TideFetchResult.stored(change));

        scheduledForecastService.refreshTideExtremes();

        verify(adminAlertService).sendTideSourceChangeAlert(List.of(change));
    }

    // -------------------------------------------------------------------------
    // Tide overlap guard — one refresh at a time, whichever route started it
    //
    // The guard is an AtomicBoolean, owned by no thread, so these tests need none: a refresh is
    // held open either by an executor that queues the admin task without running it, or from
    // inside a running refresh by a stubbed per-location fetch.
    // -------------------------------------------------------------------------

    /** Stubs one SEASCAPE coastal location, so a refresh that runs makes exactly one fetch. */
    private LocationEntity oneCoastalLocation() {
        LocationEntity bamburgh = LocationEntity.builder().name("Bamburgh")
                .locationType(Set.of(LocationType.SEASCAPE)).build();
        when(locationService.findAllEnabled()).thenReturn(List.of(bamburgh));
        when(locationService.isCoastal(bamburgh)).thenReturn(true);
        return bamburgh;
    }

    @Test
    @DisplayName("startTideRefresh() runs the refresh on the given executor and returns true")
    void startTideRefresh_runsOnTheExecutor() {
        LocationEntity bamburgh = oneCoastalLocation();
        List<Runnable> queued = new ArrayList<>();

        assertThat(scheduledForecastService.startTideRefresh(queued::add)).isTrue();
        // Nothing runs on the caller's thread — the admin endpoint answers before the refresh.
        verify(tideService, never()).fetchAndStoreTideExtremesWithOutcome(any(), any());

        queued.forEach(Runnable::run);
        verify(tideService).fetchAndStoreTideExtremesWithOutcome(bamburgh, null);
    }

    /**
     * ⚠️ The guard is taken when the admin route ACCEPTS the refresh, not when the executor gets
     * round to it. Taken inside the task, a second admin press in that gap would be accepted too.
     */
    @Test
    @DisplayName("a second admin trigger is refused while the first is accepted but not yet run")
    void startTideRefresh_refusesWhileTheFirstIsQueued() {
        List<Runnable> queued = new ArrayList<>();

        assertThat(scheduledForecastService.startTideRefresh(queued::add)).isTrue();
        assertThat(scheduledForecastService.startTideRefresh(queued::add)).isFalse();
        // Still held: a refusal must not release a guard it never took.
        assertThat(scheduledForecastService.startTideRefresh(queued::add)).isFalse();

        assertThat(queued).hasSize(1);
    }

    @Test
    @DisplayName("a scheduled refresh (or Run Now) skips while an admin refresh is in progress")
    void refreshTideExtremes_skipsWhileAnAdminRefreshIsInProgress() {
        scheduledForecastService.startTideRefresh(task -> { });

        scheduledForecastService.refreshTideExtremes();

        verifyNoInteractions(jobRunService, locationService, tideService);
        // ⚠️ And the skip must leave the guard held. A skip that released it in a `finally` it
        // shares with the real run would let the next admin press start a second refresh.
        assertThat(scheduledForecastService.startTideRefresh(task -> { }))
                .as("the skipped fire released a guard it never took").isFalse();
    }

    @Test
    @DisplayName("the admin route is refused while a scheduled refresh is running")
    void startTideRefresh_refusedWhileAScheduledRefreshRuns() {
        LocationEntity bamburgh = oneCoastalLocation();
        List<Runnable> queued = new ArrayList<>();
        List<Boolean> accepted = new ArrayList<>();
        doAnswer(inv -> {
            accepted.add(scheduledForecastService.startTideRefresh(queued::add));
            return TideFetchResult.unchanged();
        })
                .when(tideService).fetchAndStoreTideExtremesWithOutcome(bamburgh, null);

        scheduledForecastService.refreshTideExtremes();

        assertThat(accepted).containsExactly(false);
        assertThat(queued).isEmpty();
    }

    @Test
    @DisplayName("an admin refresh releases the guard when it finishes")
    void startTideRefresh_releasesTheGuardWhenItFinishes() {
        oneCoastalLocation();
        List<Runnable> queued = new ArrayList<>();
        scheduledForecastService.startTideRefresh(queued::add);

        queued.forEach(Runnable::run);

        assertThat(scheduledForecastService.startTideRefresh(queued::add)).isTrue();
        assertThat(queued).hasSize(2);
    }

    /**
     * A refresh that dies must still release the guard, or every later tide refresh — scheduled,
     * Run Now or admin — is refused until the next restart. Driven through both routes, since
     * each has its own {@code finally}.
     */
    @Test
    @DisplayName("a scheduled refresh that throws releases the guard")
    void refreshTideExtremes_releasesTheGuardWhenItThrows() {
        when(jobRunService.startRun(RunType.TIDE, false, null))
                .thenThrow(new IllegalStateException("database unavailable"))
                .thenReturn(null);

        assertThatThrownBy(scheduledForecastService::refreshTideExtremes)
                .hasMessage("database unavailable");
        scheduledForecastService.refreshTideExtremes();

        verify(jobRunService, times(2)).startRun(RunType.TIDE, false, null);
    }

    @Test
    @DisplayName("an admin refresh that throws on the executor releases the guard")
    void startTideRefresh_releasesTheGuardWhenTheTaskThrows() {
        when(jobRunService.startRun(RunType.TIDE, false, null))
                .thenThrow(new IllegalStateException("database unavailable"))
                .thenReturn(null);
        List<Runnable> queued = new ArrayList<>();
        scheduledForecastService.startTideRefresh(queued::add);

        // CompletableFuture captures the throw rather than letting it escape the task.
        queued.forEach(Runnable::run);

        assertThat(scheduledForecastService.startTideRefresh(queued::add)).isTrue();
    }

    /**
     * An executor that refuses the task never runs its {@code finally}, so the guard must be
     * released on the way out — or one rejected submission locks tide refresh until a restart.
     */
    @Test
    @DisplayName("an executor that rejects the task releases the guard")
    void startTideRefresh_releasesTheGuardWhenTheExecutorRejects() {
        Executor rejecting = task -> {
            throw new RejectedExecutionException("executor shut down");
        };

        assertThatThrownBy(() -> scheduledForecastService.startTideRefresh(rejecting))
                .isInstanceOf(RejectedExecutionException.class);

        assertThat(scheduledForecastService.startTideRefresh(task -> { })).isTrue();
    }

    // -------------------------------------------------------------------------
    // backfillTideExtremes
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("backfillTideExtremes() asks tideService for SEASCAPE locations")
    void backfillTideExtremes_callsBackfill_forSeascapeLocations() {
        LocationEntity bamburgh = LocationEntity.builder().name("Bamburgh")
                .locationType(Set.of(LocationType.SEASCAPE)).build();
        when(locationService.findAllEnabled()).thenReturn(List.of(bamburgh));
        when(locationService.isCoastal(bamburgh)).thenReturn(true);
        when(tideService.backfillTideExtremesWithOutcome(org.mockito.ArgumentMatchers.eq(bamburgh),
                org.mockito.ArgumentMatchers.isNull())).thenReturn(TideFetchResult.stored(null));

        scheduledForecastService.backfillTideExtremes();

        ArgumentCaptor<LocationEntity> locCaptor = ArgumentCaptor.forClass(LocationEntity.class);
        verify(tideService, times(1)).backfillTideExtremesWithOutcome(locCaptor.capture(),
                org.mockito.ArgumentMatchers.isNull());
        assertThat(locCaptor.getValue().getName()).isEqualTo("Bamburgh");
    }

    @Test
    @DisplayName("backfillTideExtremes() skips LANDSCAPE locations")
    void backfillTideExtremes_skipsLandscapeLocations() {
        LocationEntity durham = LocationEntity.builder().name("Durham UK")
                .locationType(Set.of(LocationType.LANDSCAPE)).build();
        when(locationService.findAllEnabled()).thenReturn(List.of(durham));

        scheduledForecastService.backfillTideExtremes();

        verifyNoInteractions(tideService);
    }

    @Test
    @DisplayName("backfillTideExtremes() continues after a single location failure")
    void backfillTideExtremes_continuesAfterFailure() {
        LocationEntity loc1 = LocationEntity.builder().name("Loc1")
                .locationType(Set.of(LocationType.SEASCAPE)).build();
        LocationEntity loc2 = LocationEntity.builder().name("Loc2")
                .locationType(Set.of(LocationType.SEASCAPE)).build();
        when(locationService.findAllEnabled()).thenReturn(List.of(loc1, loc2));
        when(locationService.isCoastal(loc1)).thenReturn(true);
        when(locationService.isCoastal(loc2)).thenReturn(true);
        when(tideService.backfillTideExtremesWithOutcome(org.mockito.ArgumentMatchers.eq(loc1),
                org.mockito.ArgumentMatchers.isNull()))
                .thenThrow(new RuntimeException("API error"));
        when(tideService.backfillTideExtremesWithOutcome(org.mockito.ArgumentMatchers.eq(loc2),
                org.mockito.ArgumentMatchers.isNull()))
                .thenReturn(TideFetchResult.stored(null));

        scheduledForecastService.backfillTideExtremes();

        ArgumentCaptor<LocationEntity> locCaptor = ArgumentCaptor.forClass(LocationEntity.class);
        verify(tideService, times(2)).backfillTideExtremesWithOutcome(locCaptor.capture(),
                org.mockito.ArgumentMatchers.isNull());
        assertThat(locCaptor.getAllValues()).extracting(LocationEntity::getName)
                .containsExactly("Loc1", "Loc2");
    }

    private LocationEntity placed(long id, String name) {
        LocationEntity location = coastalLocation(name);
        location.setId(id);
        return location;
    }

    /** Runs a refresh in which every place reports unchanged, and returns the names in the order asked. */
    private List<String> refreshOrder(LocationEntity... places) {
        when(locationService.findAllEnabled()).thenReturn(List.of(places));
        List<String> asked = new ArrayList<>();
        for (LocationEntity place : places) {
            when(tideService.fetchAndStoreTideExtremesWithOutcome(place, null)).thenAnswer(invocation -> {
                asked.add(place.getName());
                return TideFetchResult.unchanged();
            });
        }
        scheduledForecastService.refreshTideExtremes();
        return asked;
    }

    @Test
    @DisplayName("places with no stored tide come first, then the shortest reach; one date keeps name order")
    void refreshTideExtremes_asksShortestReachFirst() {
        when(tideService.storedTideReach(List.of(1L, 2L, 3L, 4L))).thenReturn(Map.of(
                1L, LocalDateTime.of(2027, 6, 9, 23, 0),
                2L, LocalDateTime.of(2027, 6, 9, 1, 0),
                3L, LocalDateTime.of(2027, 6, 2, 12, 0)));

        assertThat(refreshOrder(placed(1, "Alnmouth"), placed(2, "Bamburgh"), placed(3, "Craster"),
                placed(4, "Druridge")))
                .containsExactly("Druridge", "Craster", "Alnmouth", "Bamburgh");
    }

    @Test
    @DisplayName("if the stored reach cannot be read, the refresh runs in name order and says so")
    void refreshTideExtremes_fallsBackToNameOrder() {
        when(tideService.storedTideReach(List.of(1L, 2L))).thenThrow(new IllegalStateException("db"));

        ListAppender<ILoggingEvent> logs = new ListAppender<>();
        logs.start();
        Logger logger = (Logger) LoggerFactory.getLogger(ScheduledForecastService.class);
        logger.addAppender(logs);
        try {
            assertThat(refreshOrder(placed(1, "Alnmouth"), placed(2, "Bamburgh")))
                    .containsExactly("Alnmouth", "Bamburgh");
        } finally {
            logger.detachAppender(logs);
        }
        assertThat(logs.list).extracting(ILoggingEvent::getFormattedMessage)
                .contains("Could not read how far stored tides reach — refreshing in name order");
    }

    @Test
    @DisplayName("a failed place counts as failed on the job run, not as succeeded")
    void refreshTideExtremes_countsAFailedFetchAsFailed() {
        LocationEntity alnmouth = coastalLocation("Alnmouth");
        LocationEntity bamburgh = coastalLocation("Bamburgh");
        when(locationService.findAllEnabled()).thenReturn(List.of(alnmouth, bamburgh));
        when(tideService.fetchAndStoreTideExtremesWithOutcome(alnmouth, null))
                .thenReturn(TideFetchResult.failed());
        when(tideService.fetchAndStoreTideExtremesWithOutcome(bamburgh, null))
                .thenReturn(TideFetchResult.stored(null));

        scheduledForecastService.refreshTideExtremes();

        verify(jobRunService).completeRun(null, 1, 1);
    }

    @Test
    @DisplayName("stored and unchanged places both count as succeeded on the job run")
    void refreshTideExtremes_countsStoredAndUnchangedAsSucceeded() {
        LocationEntity alnmouth = coastalLocation("Alnmouth");
        LocationEntity bamburgh = coastalLocation("Bamburgh");
        LocationEntity craster = coastalLocation("Craster");
        when(locationService.findAllEnabled()).thenReturn(List.of(alnmouth, bamburgh, craster));
        when(tideService.fetchAndStoreTideExtremesWithOutcome(alnmouth, null))
                .thenReturn(TideFetchResult.stored(null));
        when(tideService.fetchAndStoreTideExtremesWithOutcome(bamburgh, null))
                .thenReturn(TideFetchResult.unchanged());
        when(tideService.fetchAndStoreTideExtremesWithOutcome(craster, null))
                .thenReturn(TideFetchResult.failed());

        scheduledForecastService.refreshTideExtremes();

        verify(jobRunService).completeRun(null, 2, 1);
    }

    /** Refreshes three places whose first and third are refused, the second answering with {@code between}. */
    private SchedulerFireOutcome.Report refusedAroundA(Answer<TideFetchResult> between) {
        LocationEntity alnmouth = coastalLocation("Alnmouth");
        LocationEntity bamburgh = coastalLocation("Bamburgh");
        LocationEntity craster = coastalLocation("Craster");
        when(locationService.findAllEnabled()).thenReturn(List.of(alnmouth, bamburgh, craster));
        when(tideService.fetchAndStoreTideExtremesWithOutcome(alnmouth, null))
                .thenReturn(TideFetchResult.accountRefused(402));
        when(tideService.fetchAndStoreTideExtremesWithOutcome(bamburgh, null)).thenAnswer(between);
        when(tideService.fetchAndStoreTideExtremesWithOutcome(craster, null))
                .thenReturn(TideFetchResult.accountRefused(402));
        return refreshReport();
    }

    @Test
    @DisplayName("an unchanged place made no request, so two refusals around it still stop the run")
    void refreshTideExtremes_unchangedDoesNotResetRefusals() {
        SchedulerFireOutcome.Report report = refusedAroundA(invocation -> TideFetchResult.unchanged());

        assertThat(report.summary())
                .isEqualTo("0 refreshed · 1 unchanged · 2 not fetched: WorldTides refused the account");
    }

    @Test
    @DisplayName("a place that throws between two refusals resets the count")
    void refreshTideExtremes_throwResetsRefusals() {
        SchedulerFireOutcome.Report report = refusedAroundA(invocation -> {
            throw new IllegalStateException("db");
        });

        assertThat(report.summary()).isEqualTo("0 refreshed · 0 unchanged · 3 failed");
        verify(jobRunService).completeRun(null, 0, 3);
    }

    private SchedulerFireOutcome.Report refreshReport() {
        return SchedulerFireOutcome.capture(scheduledForecastService::refreshTideExtremes);
    }

    @Test
    @DisplayName("a stored fetch and an already-covered location report SUCCEEDED with refreshed and unchanged counts")
    void refreshTideExtremes_reportsRefreshedAndUnchanged() {
        LocationEntity durham = coastalLocation("Durham UK");
        LocationEntity scarborough = coastalLocation("Scarborough");
        when(locationService.findAllEnabled()).thenReturn(List.of(durham, scarborough));
        when(tideService.fetchAndStoreTideExtremesWithOutcome(durham, null))
                .thenReturn(TideFetchResult.stored(null));
        when(tideService.fetchAndStoreTideExtremesWithOutcome(scarborough, null))
                .thenReturn(TideFetchResult.unchanged());

        SchedulerFireOutcome.Report report = refreshReport();

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SUCCEEDED);
        assertThat(report.summary()).isEqualTo("1 refreshed · 1 unchanged");
    }

    @Test
    @DisplayName("a fetch that failed quietly makes the refresh PARTIAL beside a stored one")
    void refreshTideExtremes_reportsPartialForAFailedFetch() {
        LocationEntity durham = coastalLocation("Durham UK");
        LocationEntity scarborough = coastalLocation("Scarborough");
        when(locationService.findAllEnabled()).thenReturn(List.of(durham, scarborough));
        when(tideService.fetchAndStoreTideExtremesWithOutcome(durham, null))
                .thenReturn(TideFetchResult.failed());
        when(tideService.fetchAndStoreTideExtremesWithOutcome(scarborough, null))
                .thenReturn(TideFetchResult.stored(null));

        SchedulerFireOutcome.Report report = refreshReport();

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.PARTIAL);
        assertThat(report.summary()).isEqualTo("1 refreshed · 0 unchanged · 1 failed");
    }

    @Test
    @DisplayName("a location that throws counts as failed too, PARTIAL beside a stored one")
    void refreshTideExtremes_reportsPartialForAThrow() {
        LocationEntity durham = coastalLocation("Durham UK");
        LocationEntity scarborough = coastalLocation("Scarborough");
        when(locationService.findAllEnabled()).thenReturn(List.of(durham, scarborough));
        doThrow(new RuntimeException("API error"))
                .when(tideService).fetchAndStoreTideExtremesWithOutcome(durham, null);
        when(tideService.fetchAndStoreTideExtremesWithOutcome(scarborough, null))
                .thenReturn(TideFetchResult.stored(null));

        SchedulerFireOutcome.Report report = refreshReport();

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.PARTIAL);
        assertThat(report.summary()).isEqualTo("1 refreshed · 0 unchanged · 1 failed");
    }

    @Test
    @DisplayName("every fetch failing reports FAILED")
    void refreshTideExtremes_reportsFailedWhenAllFail() {
        LocationEntity durham = coastalLocation("Durham UK");
        when(locationService.findAllEnabled()).thenReturn(List.of(durham));
        when(tideService.fetchAndStoreTideExtremesWithOutcome(durham, null))
                .thenReturn(TideFetchResult.failed());

        SchedulerFireOutcome.Report report = refreshReport();

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        assertThat(report.summary()).isEqualTo("0 refreshed · 0 unchanged · 1 failed");
    }

    @Test
    @DisplayName("a missing WorldTides key reports SKIPPED once for the whole job, not once per location")
    void refreshTideExtremes_reportsSkippedWhenKeyMissing() {
        LocationEntity durham = coastalLocation("Durham UK");
        LocationEntity scarborough = coastalLocation("Scarborough");
        when(locationService.findAllEnabled()).thenReturn(List.of(durham, scarborough));
        when(tideService.fetchAndStoreTideExtremesWithOutcome(durham, null))
                .thenReturn(TideFetchResult.notConfigured());
        when(tideService.fetchAndStoreTideExtremesWithOutcome(scarborough, null))
                .thenReturn(TideFetchResult.notConfigured());

        SchedulerFireOutcome.Report report = refreshReport();

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SKIPPED);
        assertThat(report.summary()).isEqualTo("WorldTides key not configured");
        verify(jobRunService).completeRun(null, 2, 0);
    }

    @Test
    @DisplayName("refreshTideExtremes() reports SKIPPED while an admin-started refresh holds the guard")
    void refreshTideExtremes_reportsSkippedWhenAlreadyRunning() {
        List<Runnable> queued = new ArrayList<>();
        assertThat(scheduledForecastService.startTideRefresh(queued::add)).isTrue();

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(
                scheduledForecastService::refreshTideExtremes);

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SKIPPED);
        assertThat(report.summary()).isEqualTo("Already running — skipped");
    }
}
