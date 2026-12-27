package com.gregochr.goldenhour.integration;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.ParkingSpot;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.ParkingSpotService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A reorder and a full replacement of parking spots against the real schema, whose unique constraint on position a
 * row-by-row update would break part-way. CI-only (Testcontainers).
 */
class ParkingSpotReorderIntegrationTest extends IntegrationTestBase {

    @Autowired
    private ParkingSpotService parkingSpotService;

    @Autowired
    private LocationRepository locationRepository;

    @Test
    @DisplayName("four spots can be reordered, shrunk and removed without breaking the unique positions")
    void reorderShrinkAndRemove() {
        LocationEntity location = locationRepository.save(
                LocationEntity.builder().name("Example Reorder Head").lat(55.0).lon(-1.5)
                        .createdAt(LocalDateTime.of(2026, 1, 1, 0, 0)).build());
        List<ParkingSpot> spots = List.of(
                new ParkingSpot("Example A", 55.01, -1.5, null, null),
                new ParkingSpot("Example B", 55.02, -1.5, "Summer", 10),
                new ParkingSpot("Example C", 55.03, -1.5, null, 0),
                new ParkingSpot("Example D", 55.04, -1.5, null, 180));

        parkingSpotService.replace(location.getId(), spots);
        List<ParkingSpot> reversed = spots.reversed();
        parkingSpotService.replace(location.getId(), reversed);
        assertThat(parkingSpotService.forLocation(location.getId())).containsExactlyElementsOf(reversed);

        parkingSpotService.replace(location.getId(), List.of(spots.get(2)));
        assertThat(parkingSpotService.forLocation(location.getId())).containsExactly(spots.get(2));

        parkingSpotService.replace(location.getId(), List.of());
        assertThat(parkingSpotService.forLocation(location.getId())).isEmpty();
    }
}
