package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.ForecastHistory;
import com.gregochr.goldenhour.model.TripPlanUpdate;
import com.gregochr.goldenhour.model.TripPlanUpdate.State;
import com.gregochr.goldenhour.repository.LocationRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.List;
import java.util.NoSuchElementException;

/**
 * Reads what a plan's page shows. It stores nothing and causes no forecast.
 *
 * <p>Not transactional: each place is read on its own, as the history endpoint reads it.
 */
@Service
public class TripPlanUpdateService {

    private static final Logger LOG = LoggerFactory.getLogger(TripPlanUpdateService.class);

    private final TripPlanService tripPlanService;
    private final LocationRepository locationRepository;
    private final ForecastHistoryService historyService;
    private final TripPlanComparison comparison;

    /**
     * Creates the service.
     *
     * @param tripPlanService    the caller's plans
     * @param locationRepository the places' names and whether they are enabled
     * @param historyService     what each card shows, and how it moved
     * @param comparison         compares now with the baseline
     */
    public TripPlanUpdateService(TripPlanService tripPlanService, LocationRepository locationRepository,
            ForecastHistoryService historyService, TripPlanComparison comparison) {
        this.tripPlanService = tripPlanService;
        this.locationRepository = locationRepository;
        this.historyService = historyService;
        this.comparison = comparison;
    }

    /**
     * The update for one of the caller's plans.
     *
     * @param username the caller
     * @param date     the event date
     * @param type     SUNRISE or SUNSET
     * @return the update
     * @throws NoSuchElementException if the caller has no such plan (HTTP 404)
     */
    public TripPlanUpdate update(String username, LocalDate date, TargetType type) {
        List<Long> ids = tripPlanService.placesOf(username, date, type);
        return comparison.compare(date, type, ids.stream().map(id -> read(id, date, type)).toList());
    }

    /**
     * One place. Only a place that is disabled or gone is UNAVAILABLE; any other failure is thrown, so the page
     * says it could not load rather than telling the reader a place has gone.
     */
    private TripPlanComparison.Reading read(Long locationId, LocalDate date, TargetType type) {
        LocationEntity location = locationRepository.findById(locationId).orElse(null);
        String name = location == null ? null : location.getName();
        if (location != null && location.isEnabled()) {
            try {
                ForecastHistoryService.Reading reading = historyService.read(location, date, type);
                return new TripPlanComparison.Reading(locationId, name, State.valueOf(reading.state().name()),
                        reading.stars(), reading.history(), reading.tooChangeable());
            } catch (NoSuchElementException e) {
                LOG.warn("Trip plan: location id={} went while being read for {} {}", locationId, date, type, e);
            }
        }
        return new TripPlanComparison.Reading(locationId, name, State.UNAVAILABLE, null, ForecastHistory.EMPTY,
                false);
    }
}
