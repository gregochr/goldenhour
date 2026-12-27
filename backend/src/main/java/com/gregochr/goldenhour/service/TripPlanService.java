package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TripPlanEntity;
import com.gregochr.goldenhour.exception.TripPlanLimitException;
import com.gregochr.goldenhour.model.TripPlanList;
import com.gregochr.goldenhour.repository.AppUserRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.TripPlanRepository;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;

/**
 * A Pro or Admin reader's plans: up to {@value #MAX_PLACES} places for one sunrise or sunset
 * ({@code docs/engineering/plan-a-shoot-plan.md} section 3).
 *
 * <p>Adding and removing take the reader's {@code app_user} row lock first, so two requests for one reader run
 * one after the other and the second counts what the first committed. A plan with no places (its last place
 * removed, or its location deleted) is never served. Role gating is the security chain's; every read and write
 * here is scoped to the caller.
 */
@Service
public class TripPlanService {

    /** The most places in one plan. */
    public static final int MAX_PLACES = 4;

    /** Plans dated more than this many days ago are deleted when the reader next adds a place. */
    public static final int KEEP_PAST_DAYS = 7;

    /** What the reader is told at the cap. */
    public static final String LIMIT_MESSAGE = "A plan holds four places. Remove one first.";

    private static final Logger LOG = LoggerFactory.getLogger(TripPlanService.class);

    private final TripPlanRepository planRepository;
    private final AppUserRepository userRepository;
    private final LocationRepository locationRepository;
    private final SolarEventFreshness solarEventFreshness;
    private final Clock clock;

    /**
     * Creates the service.
     *
     * @param planRepository      the plans
     * @param userRepository      the users, for the id and the row lock
     * @param locationRepository  the places
     * @param solarEventFreshness whether a place's sunrise or sunset is still ahead
     * @param clock               supplies "now"
     */
    public TripPlanService(TripPlanRepository planRepository, AppUserRepository userRepository,
            LocationRepository locationRepository, SolarEventFreshness solarEventFreshness, Clock clock) {
        this.planRepository = planRepository;
        this.userRepository = userRepository;
        this.locationRepository = locationRepository;
        this.solarEventFreshness = solarEventFreshness;
        this.clock = clock;
    }

    /**
     * The caller's plans from yesterday on.
     *
     * @param username the caller
     * @return the plans
     * @throws NoSuchElementException if there is no such user (HTTP 404)
     */
    @Transactional(readOnly = true)
    public TripPlanList list(String username) {
        return build(userId(username));
    }

    /**
     * Adds a place to the caller's plan for one window, creating the plan. Adding a place already there
     * changes nothing.
     *
     * @param username   the caller
     * @param date       the event date
     * @param type       SUNRISE or SUNSET
     * @param locationId the place
     * @return the caller's plans
     * @throws NoSuchElementException   if there is no such place (HTTP 404)
     * @throws IllegalArgumentException if the window or the place cannot be planned (HTTP 400)
     * @throws TripPlanLimitException   if the plan is full (HTTP 409)
     */
    @Transactional
    public TripPlanList add(String username, LocalDate date, TargetType type, Long locationId) {
        Long userId = lock(username);
        TripPlanEntity plan = planRepository.findByUserIdAndEventDateAndEventType(userId, date, type)
                .orElse(null);
        List<Long> held = plan == null ? List.of() : placeIds(plan.getId());
        if (!held.contains(locationId)) {
            requirePlannable(date, type, locationId);
            if (held.size() >= MAX_PLACES) {
                throw new TripPlanLimitException(LIMIT_MESSAGE);
            }
            purgeOld(userId);
            if (plan != null && held.isEmpty()) {
                // Its places went with a deleted location: start again rather than keep its opened time.
                planRepository.deletePlans(List.of(plan.getId()));
                plan = null;
            }
            Long planId = plan == null ? create(userId, date, type) : plan.getId();
            planRepository.insertPlace(planId, locationId, clock.instant());
            LOG.info("Trip plan id={} of user id={} gained location id={}", planId, userId, locationId);
        }
        return build(userId);
    }

    /**
     * Removes a place from the caller's plan; removing the last one deletes the plan. Removing a place that is
     * not there changes nothing, and nothing about the place or the date is checked.
     *
     * @param username   the caller
     * @param date       the event date
     * @param type       SUNRISE or SUNSET
     * @param locationId the place
     * @return the caller's plans
     */
    @Transactional
    public TripPlanList remove(String username, LocalDate date, TargetType type, Long locationId) {
        Long userId = lock(username);
        planRepository.findByUserIdAndEventDateAndEventType(userId, date, type).ifPresent(plan -> {
            planRepository.deletePlace(plan.getId(), locationId);
            if (placeIds(plan.getId()).isEmpty()) {
                planRepository.deletePlans(List.of(plan.getId()));
            }
        });
        return build(userId);
    }

    /**
     * The places of one of the caller's plans.
     *
     * @param username the caller
     * @param date     the event date
     * @param type     SUNRISE or SUNSET
     * @return the place ids, in the order added
     * @throws NoSuchElementException if the caller has no such plan (HTTP 404)
     */
    @Transactional(readOnly = true)
    public List<Long> placesOf(String username, LocalDate date, TargetType type) {
        return placeIds(require(userId(username), date, type).getId());
    }

    /**
     * Records that the page opened by itself. The first call wins.
     *
     * @param username the caller
     * @param date     the event date
     * @param type     SUNRISE or SUNSET
     * @throws NoSuchElementException if the caller has no such plan (HTTP 404)
     */
    @Transactional
    public void opened(String username, LocalDate date, TargetType type) {
        planRepository.markOpened(require(userId(username), date, type).getId(), clock.instant());
    }

    /**
     * Records that "How was it?" is finished with. The first call wins.
     *
     * @param username the caller
     * @param date     the event date
     * @param type     SUNRISE or SUNSET
     * @throws NoSuchElementException if the caller has no such plan (HTTP 404)
     */
    @Transactional
    public void outcomeDone(String username, LocalDate date, TargetType type) {
        planRepository.markOutcomeDone(require(userId(username), date, type).getId(), clock.instant());
    }

    private TripPlanEntity require(Long userId, LocalDate date, TargetType type) {
        return planRepository.findByUserIdAndEventDateAndEventType(userId, date, type)
                .filter(plan -> !placeIds(plan.getId()).isEmpty())
                .orElseThrow(() -> new NoSuchElementException("No plan for that sunrise or sunset"));
    }

    private void requirePlannable(LocalDate date, TargetType type, Long locationId) {
        LocationEntity location = locationRepository.findById(locationId)
                .orElseThrow(() -> new NoSuchElementException("Location not found"));
        if (!location.isEnabled()) {
            throw new IllegalArgumentException("That place is not available.");
        }
        if (AsOfEventResolver.isCanopyBearing(location) || location.isWildlifeOnly()) {
            throw new IllegalArgumentException("That place cannot be added to a plan.");
        }
        if (!location.supportsTargetType(type)) {
            throw new IllegalArgumentException(type == TargetType.SUNRISE
                    ? "That place is not forecast at sunrise." : "That place is not forecast at sunset.");
        }
        if (date.isAfter(PlanHorizon.lastPlanDate(ForecastHorizon.today(clock)))) {
            throw new IllegalArgumentException("That date is too far ahead to plan.");
        }
        if (!solarEventFreshness.isAhead(location, date, type)) {
            throw new IllegalArgumentException(type == TargetType.SUNRISE
                    ? "That sunrise has already happened." : "That sunset has already happened.");
        }
    }

    private Long create(Long userId, LocalDate date, TargetType type) {
        planRepository.insertPlan(userId, date, type.name(), clock.instant());
        return planRepository.findByUserIdAndEventDateAndEventType(userId, date, type).orElseThrow().getId();
    }

    private void purgeOld(Long userId) {
        List<Long> old = planRepository.findIdsBefore(userId,
                ForecastHorizon.today(clock).minusDays(KEEP_PAST_DAYS));
        if (!old.isEmpty()) {
            planRepository.deletePlacesOf(old);
            planRepository.deletePlans(old);
        }
    }

    private List<Long> placeIds(Long planId) {
        return planRepository.findPlaces(List.of(planId)).stream()
                .map(TripPlanRepository.PlaceRow::locationId).toList();
    }

    private TripPlanList build(Long userId) {
        List<TripPlanEntity> plans = planRepository.findFrom(userId, ForecastHorizon.today(clock).minusDays(1));
        Map<Long, List<Long>> places = new HashMap<>();
        if (!plans.isEmpty()) {
            planRepository.findPlaces(plans.stream().map(TripPlanEntity::getId).toList()).forEach(row ->
                    places.computeIfAbsent(row.tripPlanId(), id -> new ArrayList<>()).add(row.locationId()));
        }
        return new TripPlanList(plans.stream()
                .filter(plan -> places.containsKey(plan.getId()))
                .map(plan -> new TripPlanList.Plan(plan.getEventDate(), plan.getEventType(),
                        places.get(plan.getId()), plan.getOpenedAt(), plan.getOutcomeDoneAt()))
                .toList());
    }

    private Long userId(String username) {
        return userRepository.findIdByUsername(username)
                .orElseThrow(() -> new NoSuchElementException("User not found"));
    }

    /** Takes the reader's row lock as the first thing a write does; returns the reader's id. */
    private Long lock(String username) {
        Long id = userId(username);
        userRepository.findByIdForUpdate(id).orElseThrow(() -> new NoSuchElementException("User not found"));
        return id;
    }
}
