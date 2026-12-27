package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationParkingSpotEntity;
import com.gregochr.goldenhour.model.ParkingSpot;
import com.gregochr.goldenhour.repository.LocationParkingSpotRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Reads and writes a location's other parking spots (docs/engineering/parking-spots-plan.md). The only writer of
 * {@code location_parking_spot}.
 */
@Service
public class ParkingSpotService {

    private final LocationParkingSpotRepository repository;

    /**
     * Constructs the service.
     *
     * @param repository the spots' repository
     */
    public ParkingSpotService(LocationParkingSpotRepository repository) {
        this.repository = repository;
    }

    /**
     * One location's spots, in list order.
     *
     * @param locationId the location
     * @return its spots, empty when it has none
     */
    public List<ParkingSpot> forLocation(Long locationId) {
        return repository.findByLocationIdOrderByPositionAsc(locationId).stream()
                .map(ParkingSpotService::toSpot)
                .toList();
    }

    /**
     * Every location's spots from one read, for the roster.
     *
     * @return spots by location id, in list order; a location with none has no entry
     */
    public Map<Long, List<ParkingSpot>> byLocation() {
        Map<Long, List<ParkingSpot>> byId = new LinkedHashMap<>();
        for (LocationParkingSpotEntity row : repository.findAllByOrderByLocationIdAscPositionAsc()) {
            byId.computeIfAbsent(row.getLocationId(), id -> new ArrayList<>()).add(toSpot(row));
        }
        return byId;
    }

    /**
     * Makes a location's spots these, in this order. An unchanged list writes nothing; a changed one is deleted and
     * re-inserted at positions 0 upwards. Joins the caller's transaction.
     *
     * @param locationId the location
     * @param spots      the parsed, checked list
     */
    @Transactional
    public void replace(Long locationId, List<ParkingSpot> spots) {
        if (forLocation(locationId).equals(spots)) {
            return;
        }
        repository.deleteByLocationId(locationId);
        List<LocationParkingSpotEntity> rows = new ArrayList<>(spots.size());
        for (int i = 0; i < spots.size(); i++) {
            ParkingSpot spot = spots.get(i);
            rows.add(LocationParkingSpotEntity.builder()
                    .locationId(locationId)
                    .name(spot.name())
                    .latitude(spot.lat())
                    .longitude(spot.lon())
                    .whenToUse(spot.whenToUse())
                    .walkMinutes(spot.walkMinutes())
                    .position(i)
                    .build());
        }
        repository.saveAll(rows);
    }

    private static ParkingSpot toSpot(LocationParkingSpotEntity row) {
        return new ParkingSpot(row.getName(), row.getLatitude(), row.getLongitude(), row.getWhenToUse(),
                row.getWalkMinutes());
    }
}
