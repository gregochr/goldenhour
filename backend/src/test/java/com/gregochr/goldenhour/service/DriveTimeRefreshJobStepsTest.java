package com.gregochr.goldenhour.service;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.entity.AppUserEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.entity.UserDriveTimeEntity;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.repository.AppUserRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.LoggerFactory;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Exact-value tests for the named steps {@link DriveTimeRefreshJob#run} is split into: the eligible
 * user filter, the per-user refresh, the lazily collected omitted-location names and the run summary.
 */
@ExtendWith(MockitoExtension.class)
@DisplayName("DriveTimeRefreshJob steps")
class DriveTimeRefreshJobStepsTest {

    private static final Instant NOW = Instant.parse("2026-09-16T02:40:00Z");

    @Mock
    private AppUserRepository userRepository;

    @Mock
    private LocationRepository locationRepository;

    @Mock
    private DriveDurationService driveDurationService;

    @Mock
    private UserDriveTimeWriter driveTimeWriter;

    @Mock
    private DynamicSchedulerService dynamicSchedulerService;

    private DriveTimeRefreshJob job;
    private Logger jobLogger;
    private ListAppender<ILoggingEvent> appender;

    @BeforeEach
    void setUp() {
        job = new DriveTimeRefreshJob(userRepository, locationRepository, driveDurationService,
                driveTimeWriter, dynamicSchedulerService, Clock.fixed(NOW, ZoneOffset.UTC));
        jobLogger = (Logger) LoggerFactory.getLogger(DriveTimeRefreshJob.class);
        appender = new ListAppender<>();
        appender.start();
        jobLogger.addAppender(appender);
    }

    @AfterEach
    void tearDown() {
        jobLogger.detachAppender(appender);
    }

    private static AppUserEntity homeUser(long id, UserRole role, boolean enabled) {
        AppUserEntity u = new AppUserEntity();
        u.setId(id);
        u.setHomeLatitude(54.97);
        u.setHomeLongitude(-1.61);
        u.setEnabled(enabled);
        u.setRole(role);
        return u;
    }

    private static LocationEntity loc(long id, String name) {
        return LocationEntity.builder().id(id).name(name).build();
    }

    private List<String> messages(Level level) {
        return appender.list.stream()
                .filter(e -> e.getLevel() == level)
                .map(ILoggingEvent::getFormattedMessage)
                .toList();
    }

    @Test
    @DisplayName("Omitted locations are named once in one aggregated WARN, deduplicated across users, "
            + "in roster order, with the location list read exactly once")
    void omittedNamesAreAggregatedAcrossUsers() {
        AppUserEntity first = homeUser(1L, UserRole.PRO_USER, true);
        AppUserEntity second = homeUser(2L, UserRole.ADMIN, true);
        List<UserDriveTimeEntity> firstRows = List.of(new UserDriveTimeEntity(1L, 10L, 900));
        List<UserDriveTimeEntity> secondRows = List.of(new UserDriveTimeEntity(2L, 20L, 600));
        when(userRepository.findAll()).thenReturn(List.of(first, second));
        when(locationRepository.findMaxDriveTargetChangedAt()).thenReturn(null);
        when(locationRepository.findAll()).thenReturn(List.of(loc(10L, "Alpha"), loc(20L, "Bravo"),
                loc(30L, "Charlie")));
        when(driveDurationService.measureForUser(1L, 54.97, -1.61)).thenReturn(Optional.of(firstRows));
        when(driveDurationService.measureForUser(2L, 54.97, -1.61)).thenReturn(Optional.of(secondRows));
        when(driveTimeWriter.storeIfHomeUnchanged(1L, 54.97, -1.61, firstRows, NOW)).thenReturn(true);
        when(driveTimeWriter.storeIfHomeUnchanged(2L, 54.97, -1.61, secondRows, NOW)).thenReturn(true);

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(() -> job.run(false));

        verify(locationRepository, times(1)).findAll();
        assertThat(messages(Level.WARN)).containsExactly(
                "Drive time refresh (scheduled): 3 location(s) had no valid duration from at least "
                        + "one home this run and were omitted from that user's stored rows — "
                        + "[Bravo, Charlie, Alpha]");
        assertThat(messages(Level.INFO)).containsExactly(
                "Drive time refresh (scheduled) complete — 2 user(s) refreshed (2 location rows), "
                        + "0 superseded by a home move, 0 failed, 0 skipped as unchanged, 2 considered");
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SUCCEEDED);
        assertThat(report.summary()).isEqualTo("2 refreshed · 0 superseded · 0 failed · 0 unchanged");
    }

    @Test
    @DisplayName("A measurement that covers every location makes no omission WARN")
    void fullyMeasuredRosterHasNoOmissionWarn() {
        AppUserEntity user = homeUser(1L, UserRole.PRO_USER, true);
        List<UserDriveTimeEntity> rows = List.of(new UserDriveTimeEntity(1L, 10L, 900),
                new UserDriveTimeEntity(1L, 20L, 600));
        when(userRepository.findAll()).thenReturn(List.of(user));
        when(locationRepository.findMaxDriveTargetChangedAt()).thenReturn(null);
        when(locationRepository.findAll()).thenReturn(List.of(loc(10L, "Alpha"), loc(20L, "Bravo")));
        when(driveDurationService.measureForUser(1L, 54.97, -1.61)).thenReturn(Optional.of(rows));
        when(driveTimeWriter.storeIfHomeUnchanged(1L, 54.97, -1.61, rows, NOW)).thenReturn(true);

        job.run(false);

        assertThat(messages(Level.WARN)).isEmpty();
        verify(locationRepository, times(1)).findAll();
    }

    @Test
    @DisplayName("As many rows as locations means no omission check, even when a row names an unknown location")
    void equalRowAndLocationCountsSkipTheNameCheck() {
        AppUserEntity user = homeUser(1L, UserRole.PRO_USER, true);
        List<UserDriveTimeEntity> rows = List.of(new UserDriveTimeEntity(1L, 10L, 900),
                new UserDriveTimeEntity(1L, 99L, 600));
        when(userRepository.findAll()).thenReturn(List.of(user));
        when(locationRepository.findMaxDriveTargetChangedAt()).thenReturn(null);
        when(locationRepository.findAll()).thenReturn(List.of(loc(10L, "Alpha"), loc(20L, "Bravo")));
        when(driveDurationService.measureForUser(1L, 54.97, -1.61)).thenReturn(Optional.of(rows));
        when(driveTimeWriter.storeIfHomeUnchanged(1L, 54.97, -1.61, rows, NOW)).thenReturn(true);

        job.run(false);

        assertThat(messages(Level.WARN)).isEmpty();
    }

    @Test
    @DisplayName("A manual run never reads the location list, so it names no omissions")
    void manualRunSkipsOmissionCheck() {
        AppUserEntity user = homeUser(1L, UserRole.PRO_USER, true);
        List<UserDriveTimeEntity> rows = List.of(new UserDriveTimeEntity(1L, 10L, 900));
        when(userRepository.findAll()).thenReturn(List.of(user));
        when(driveDurationService.measureForUser(1L, 54.97, -1.61)).thenReturn(Optional.of(rows));
        when(driveTimeWriter.storeIfHomeUnchanged(1L, 54.97, -1.61, rows, NOW)).thenReturn(true);

        job.run(true);

        verifyNoInteractions(locationRepository);
        assertThat(messages(Level.WARN)).isEmpty();
        assertThat(messages(Level.INFO)).containsExactly(
                "Drive time refresh (manual) complete — 1 user(s) refreshed (1 location rows), "
                        + "0 superseded by a home move, 0 failed, 0 skipped as unchanged, 1 considered");
    }

    @Test
    @DisplayName("A superseded store counts as superseded and never reads the location list")
    void supersededStoreSkipsOmissionCheck() {
        AppUserEntity user = homeUser(1L, UserRole.PRO_USER, true);
        List<UserDriveTimeEntity> rows = List.of(new UserDriveTimeEntity(1L, 10L, 900));
        when(userRepository.findAll()).thenReturn(List.of(user));
        when(locationRepository.findMaxDriveTargetChangedAt()).thenReturn(null);
        when(driveDurationService.measureForUser(1L, 54.97, -1.61)).thenReturn(Optional.of(rows));
        when(driveTimeWriter.storeIfHomeUnchanged(1L, 54.97, -1.61, rows, NOW)).thenReturn(false);

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(() -> job.run(false));

        verify(locationRepository, never()).findAll();
        assertThat(messages(Level.INFO)).containsExactly(
                "Drive time refresh for user 1 discarded — the home moved while it was measured, and the "
                        + "save that moved it discarded the old drive times",
                "Drive time refresh (scheduled) complete — 0 user(s) refreshed (0 location rows), "
                        + "1 superseded by a home move, 0 failed, 0 skipped as unchanged, 1 considered");
        assertThat(report.summary()).isEqualTo("0 refreshed · 1 superseded · 0 failed · 0 unchanged");
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SUCCEEDED);
    }

    @Test
    @DisplayName("An empty measurement counts as one failure with its own WARN and stores nothing")
    void emptyMeasurementCountsAsFailure() {
        AppUserEntity user = homeUser(1L, UserRole.PRO_USER, true);
        when(userRepository.findAll()).thenReturn(List.of(user));
        when(driveDurationService.measureForUser(1L, 54.97, -1.61)).thenReturn(Optional.empty());

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(() -> job.run(true));

        verifyNoInteractions(driveTimeWriter, locationRepository);
        assertThat(messages(Level.WARN)).containsExactly(
                "Drive time refresh measured no drive times for user 1 — leaving the stored ones and "
                        + "their calculated-at stamp in place");
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        assertThat(report.summary()).isEqualTo("0 refreshed · 0 superseded · 1 failed · 0 unchanged");
    }

    @Test
    @DisplayName("A failure while reading the location list after a stored refresh counts the user as "
            + "both refreshed and failed, and the run goes on")
    void locationListFailureAfterStoreCountsBoth() {
        AppUserEntity first = homeUser(1L, UserRole.PRO_USER, true);
        AppUserEntity second = homeUser(2L, UserRole.PRO_USER, true);
        List<UserDriveTimeEntity> firstRows = List.of(new UserDriveTimeEntity(1L, 10L, 900));
        List<UserDriveTimeEntity> secondRows = List.of(new UserDriveTimeEntity(2L, 10L, 800));
        when(userRepository.findAll()).thenReturn(List.of(first, second));
        when(locationRepository.findMaxDriveTargetChangedAt()).thenReturn(null);
        when(locationRepository.findAll()).thenThrow(new IllegalStateException("db down"))
                .thenReturn(List.of(loc(10L, "Alpha")));
        when(driveDurationService.measureForUser(1L, 54.97, -1.61)).thenReturn(Optional.of(firstRows));
        when(driveDurationService.measureForUser(2L, 54.97, -1.61)).thenReturn(Optional.of(secondRows));
        when(driveTimeWriter.storeIfHomeUnchanged(1L, 54.97, -1.61, firstRows, NOW)).thenReturn(true);
        when(driveTimeWriter.storeIfHomeUnchanged(2L, 54.97, -1.61, secondRows, NOW)).thenReturn(true);

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(() -> job.run(false));

        verify(locationRepository, times(2)).findAll();
        assertThat(messages(Level.WARN)).containsExactly("Drive time refresh failed for user 1: db down");
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.PARTIAL);
        assertThat(report.summary()).isEqualTo("2 refreshed · 0 superseded · 1 failed · 0 unchanged");
    }

    @Test
    @DisplayName("Only enabled Pro and Admin users with both home coordinates are eligible")
    void eligibleUsersFilter() {
        AppUserEntity noLon = homeUser(4L, UserRole.PRO_USER, true);
        noLon.setHomeLongitude(null);
        AppUserEntity noLat = homeUser(5L, UserRole.ADMIN, true);
        noLat.setHomeLatitude(null);
        AppUserEntity noRole = homeUser(6L, null, true);
        when(userRepository.findAll()).thenReturn(List.of(
                homeUser(1L, UserRole.LITE_USER, true), homeUser(2L, UserRole.PRO_USER, false),
                noLon, noLat, noRole));

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(() -> job.run(true));

        verifyNoInteractions(driveDurationService, driveTimeWriter, locationRepository);
        assertThat(messages(Level.INFO)).containsExactly(
                "Drive time refresh (manual): no enabled users with a home location — nothing to do");
        assertThat(report.summary()).isEqualTo("No users with a home location");
    }
}
