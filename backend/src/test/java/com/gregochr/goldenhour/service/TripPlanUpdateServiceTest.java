package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.ForecastHistory;
import com.gregochr.goldenhour.model.ForecastHistory.Point;
import com.gregochr.goldenhour.model.TripPlanUpdate;
import com.gregochr.goldenhour.model.TripPlanUpdate.State;
import com.gregochr.goldenhour.repository.LocationRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.NoSuchElementException;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Tests for {@link TripPlanUpdateService}: one place that is gone, disabled or failing never fails the answer.
 */
@ExtendWith(MockitoExtension.class)
class TripPlanUpdateServiceTest {

    private static final LocalDate DATE = LocalDate.of(2026, 12, 28);
    private static final Instant AT = Instant.parse("2026-12-28T04:30:00Z");

    @Mock
    private TripPlanService tripPlanService;
    @Mock
    private LocationRepository locationRepository;
    @Mock
    private ForecastHistoryService historyService;

    private TripPlanUpdateService service;

    @BeforeEach
    void setUp() {
        service = new TripPlanUpdateService(tripPlanService, locationRepository, historyService,
                new TripPlanComparison(Clock.fixed(Instant.parse("2026-12-28T05:00:00Z"), ZoneOffset.UTC)));
    }

    private void place(long id, String name, boolean enabled) {
        when(locationRepository.findById(id)).thenReturn(Optional.of(LocationEntity.builder()
                .id(id).name(name).enabled(enabled).build()));
    }

    private void reading(long id, int stars) {
        when(historyService.read(id, DATE, TargetType.SUNRISE)).thenReturn(new ForecastHistoryService.Reading(
                ForecastHistory.State.RATED, stars,
                new ForecastHistory(List.of(new Point(AT, ForecastHistory.State.RATED, stars, false)), null,
                        null)));
    }

    @Test
    @DisplayName("a disabled, gone, or unreadable place is UNAVAILABLE and the others are still answered")
    void oneBadPlaceNeverFailsTheAnswer() {
        when(tripPlanService.placesOf("pat", DATE, TargetType.SUNRISE)).thenReturn(List.of(1L, 2L, 3L, 4L, 5L));
        place(1, "Example Castle", true);
        reading(1, 4);
        place(2, "Example Moor", false);
        when(locationRepository.findById(3L)).thenReturn(Optional.empty());
        place(4, "Example Bay", true);
        when(historyService.read(4L, DATE, TargetType.SUNRISE)).thenThrow(new IllegalStateException("boom"));
        when(locationRepository.findById(5L)).thenThrow(new IllegalStateException("database"));

        TripPlanUpdate update = service.update("pat", DATE, TargetType.SUNRISE);

        assertThat(update.places()).extracting(TripPlanUpdate.Place::locationId)
                .containsExactly(1L, 2L, 3L, 4L, 5L);
        assertThat(update.places()).extracting(TripPlanUpdate.Place::name)
                .containsExactly("Example Castle", "Example Moor", null, "Example Bay", null);
        assertThat(update.places()).extracting(TripPlanUpdate.Place::state).containsExactly(State.RATED,
                State.UNAVAILABLE, State.UNAVAILABLE, State.UNAVAILABLE, State.UNAVAILABLE);
        assertThat(update.places().get(1).history()).isEqualTo(ForecastHistory.EMPTY);
        assertThat(update.places().get(1).stars()).isNull();
        assertThat(update.best()).containsExactly(1L);
        assertThat(update.latestForecastAt()).isEqualTo(AT);
    }

    @Test
    @DisplayName("no plan is not found and nothing else is read")
    void noPlan() {
        when(tripPlanService.placesOf("pat", DATE, TargetType.SUNSET))
                .thenThrow(new NoSuchElementException("No plan"));

        assertThatThrownBy(() -> service.update("pat", DATE, TargetType.SUNSET))
                .isInstanceOf(NoSuchElementException.class);
        verifyNoInteractions(locationRepository, historyService);
    }
}
