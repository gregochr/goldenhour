package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationParkingSpotEntity;
import com.gregochr.goldenhour.model.ParkingSpot;
import com.gregochr.goldenhour.repository.LocationParkingSpotRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Captor;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/** Unit tests for {@link ParkingSpotService}. */
@ExtendWith(MockitoExtension.class)
class ParkingSpotServiceTest {

    private static final ParkingSpot SHORE = new ParkingSpot("Example Farm shore", 55.1, -1.5, "When full", 8);
    private static final ParkingSpot BAY = new ParkingSpot("Example Bay", 55.2, -1.5, null, null);

    @Mock
    private LocationParkingSpotRepository repository;

    @Captor
    private ArgumentCaptor<List<LocationParkingSpotEntity>> saved;

    private ParkingSpotService service;

    @BeforeEach
    void setUp() {
        service = new ParkingSpotService(repository);
    }

    private static LocationParkingSpotEntity row(long locationId, ParkingSpot spot, int position) {
        return LocationParkingSpotEntity.builder().locationId(locationId).name(spot.name()).latitude(spot.lat())
                .longitude(spot.lon()).whenToUse(spot.whenToUse()).walkMinutes(spot.walkMinutes())
                .position(position).build();
    }

    @Test
    @DisplayName("an unchanged list writes nothing")
    void unchangedListWritesNothing() {
        when(repository.findByLocationIdOrderByPositionAsc(7L))
                .thenReturn(List.of(row(7L, SHORE, 0), row(7L, BAY, 1)));

        service.replace(7L, List.of(SHORE, BAY));

        verify(repository).findByLocationIdOrderByPositionAsc(7L);
        verifyNoMoreInteractions(repository);
    }

    @Test
    @DisplayName("a reorder deletes by location then inserts at positions 0 and 1")
    void reorderDeletesThenInserts() {
        when(repository.findByLocationIdOrderByPositionAsc(7L))
                .thenReturn(List.of(row(7L, SHORE, 0), row(7L, BAY, 1)));

        service.replace(7L, List.of(BAY, SHORE));

        InOrder order = inOrder(repository);
        order.verify(repository).deleteByLocationId(7L);
        order.verify(repository).saveAll(saved.capture());
        assertThat(saved.getValue()).extracting(LocationParkingSpotEntity::getName,
                        LocationParkingSpotEntity::getPosition, LocationParkingSpotEntity::getLocationId)
                .containsExactly(org.assertj.core.groups.Tuple.tuple("Example Bay", 0, 7L),
                        org.assertj.core.groups.Tuple.tuple("Example Farm shore", 1, 7L));
        assertThat(saved.getValue().get(1).getWalkMinutes()).isEqualTo(8);
        assertThat(saved.getValue().get(1).getWhenToUse()).isEqualTo("When full");
    }

    @Test
    @DisplayName("an empty list for a location with none deletes nothing")
    void emptyForNoneWritesNothing() {
        when(repository.findByLocationIdOrderByPositionAsc(7L)).thenReturn(List.of());

        service.replace(7L, List.of());

        verify(repository, never()).deleteByLocationId(7L);
    }

    @Test
    @DisplayName("byLocation groups one read, keeping each location's order")
    void byLocationGroups() {
        when(repository.findAllByOrderByLocationIdAscPositionAsc())
                .thenReturn(List.of(row(1L, BAY, 0), row(1L, SHORE, 1), row(2L, SHORE, 0)));

        assertThat(service.byLocation()).containsOnlyKeys(1L, 2L)
                .containsEntry(1L, List.of(BAY, SHORE)).containsEntry(2L, List.of(SHORE));
    }
}
