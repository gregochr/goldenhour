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

    private LocationEntity place(long id, String name, boolean enabled) {
        LocationEntity location = LocationEntity.builder().id(id).name(name).enabled(enabled).build();
        when(locationRepository.findById(id)).thenReturn(Optional.of(location));
        return location;
    }

    private void reading(LocationEntity location, int stars) {
        when(historyService.read(location, DATE, TargetType.SUNRISE)).thenReturn(new ForecastHistoryService.Reading(
                ForecastHistory.State.RATED, stars,
                new ForecastHistory(List.of(new Point(AT, ForecastHistory.State.RATED, stars, false)), null,
                        null), false));
    }

    @Test
    @DisplayName("a disabled or gone place is UNAVAILABLE and the others are still answered")
    void disabledOrGoneNeverFailsTheAnswer() {
        when(tripPlanService.placesOf("pat", DATE, TargetType.SUNRISE)).thenReturn(List.of(1L, 2L, 3L, 4L));
        reading(place(1, "Example Castle", true), 4);
        place(2, "Example Moor", false);
        when(locationRepository.findById(3L)).thenReturn(Optional.empty());
        LocationEntity bay = place(4, "Example Bay", true);
        when(historyService.read(bay, DATE, TargetType.SUNRISE)).thenThrow(new NoSuchElementException("gone"));

        TripPlanUpdate update = service.update("pat", DATE, TargetType.SUNRISE);

        assertThat(update.places()).extracting(TripPlanUpdate.Place::locationId).containsExactly(1L, 2L, 3L, 4L);
        assertThat(update.places()).extracting(TripPlanUpdate.Place::name)
                .containsExactly("Example Castle", "Example Moor", null, "Example Bay");
        assertThat(update.places()).extracting(TripPlanUpdate.Place::state).containsExactly(State.RATED,
                State.UNAVAILABLE, State.UNAVAILABLE, State.UNAVAILABLE);
        assertThat(update.places().get(1).history()).isEqualTo(ForecastHistory.EMPTY);
        assertThat(update.places().get(1).stars()).isNull();
        assertThat(update.best()).containsExactly(1L);
        assertThat(update.latestForecastAt()).isEqualTo(AT);
    }

    @Test
    @DisplayName("any other failure to read a place fails the request rather than calling the place gone")
    void otherFailuresFailTheRequest() {
        when(tripPlanService.placesOf("pat", DATE, TargetType.SUNRISE)).thenReturn(List.of(1L));
        LocationEntity castle = place(1, "Example Castle", true);
        when(historyService.read(castle, DATE, TargetType.SUNRISE)).thenThrow(new IllegalStateException("boom"));

        assertThatThrownBy(() -> service.update("pat", DATE, TargetType.SUNRISE))
                .isInstanceOf(IllegalStateException.class).hasMessage("boom");

        when(locationRepository.findById(1L)).thenThrow(new IllegalStateException("database"));
        assertThatThrownBy(() -> service.update("pat", DATE, TargetType.SUNRISE))
                .isInstanceOf(IllegalStateException.class).hasMessage("database");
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
