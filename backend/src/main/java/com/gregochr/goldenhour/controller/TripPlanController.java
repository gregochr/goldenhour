package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.TripPlanList;
import com.gregochr.goldenhour.model.TripPlanUpdate;
import com.gregochr.goldenhour.service.TripPlanService;
import com.gregochr.goldenhour.service.TripPlanUpdateService;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.regex.Pattern;

/**
 * The caller's own plans for a sunrise or sunset ({@code docs/engineering/plan-a-shoot-plan.md} section 3).
 * PRO and Admin only, refused in the security chain; nothing here is cacheable. Every rule lives in the
 * services; nothing here but routing and the form of the path.
 */
@RestController
@RequestMapping("/api/user/plans")
public class TripPlanController {

    /** A four-digit year in this century: anything else is absurd for a plan. */
    private static final Pattern DATE = Pattern.compile("20\\d{2}-\\d{2}-\\d{2}");

    private final TripPlanService tripPlanService;
    private final TripPlanUpdateService updateService;

    /**
     * Creates the controller.
     *
     * @param tripPlanService the caller's plans
     * @param updateService   what a plan's page shows
     */
    public TripPlanController(TripPlanService tripPlanService, TripPlanUpdateService updateService) {
        this.tripPlanService = tripPlanService;
        this.updateService = updateService;
    }

    /**
     * The caller's plans from yesterday on.
     *
     * @param auth the caller
     * @return the plans
     */
    @GetMapping
    public TripPlanList list(Authentication auth) {
        return tripPlanService.list(auth.getName());
    }

    /**
     * Adds a place to a plan.
     *
     * @param date       the event date
     * @param type       SUNRISE or SUNSET
     * @param locationId the place
     * @param auth       the caller
     * @return the plans
     */
    @PutMapping("/{date}/{type}/places/{locationId}")
    public TripPlanList add(@PathVariable String date, @PathVariable String type,
            @PathVariable Long locationId, Authentication auth) {
        return tripPlanService.add(auth.getName(), parseDate(date), parseType(type), locationId);
    }

    /**
     * Removes a place from a plan.
     *
     * @param date       the event date
     * @param type       SUNRISE or SUNSET
     * @param locationId the place
     * @param auth       the caller
     * @return the plans
     */
    @DeleteMapping("/{date}/{type}/places/{locationId}")
    public TripPlanList remove(@PathVariable String date, @PathVariable String type,
            @PathVariable Long locationId, Authentication auth) {
        return tripPlanService.remove(auth.getName(), parseDate(date), parseType(type), locationId);
    }

    /**
     * What has changed for a plan.
     *
     * @param date the event date
     * @param type SUNRISE or SUNSET
     * @param auth the caller
     * @return the update
     */
    @GetMapping("/{date}/{type}/update")
    public TripPlanUpdate update(@PathVariable String date, @PathVariable String type, Authentication auth) {
        return updateService.update(auth.getName(), parseDate(date), parseType(type));
    }

    /**
     * The page has opened by itself.
     *
     * @param date the event date
     * @param type SUNRISE or SUNSET
     * @param auth the caller
     */
    @PostMapping("/{date}/{type}/opened")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void opened(@PathVariable String date, @PathVariable String type, Authentication auth) {
        tripPlanService.opened(auth.getName(), parseDate(date), parseType(type));
    }

    /**
     * "How was it?" is finished with.
     *
     * @param date the event date
     * @param type SUNRISE or SUNSET
     * @param auth the caller
     */
    @PostMapping("/{date}/{type}/outcome-done")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void outcomeDone(@PathVariable String date, @PathVariable String type, Authentication auth) {
        tripPlanService.outcomeDone(auth.getName(), parseDate(date), parseType(type));
    }

    private static LocalDate parseDate(String date) {
        if (DATE.matcher(date).matches()) {
            try {
                return LocalDate.parse(date);
            } catch (DateTimeParseException e) {
                // The right shape but no such day: refused below.
            }
        }
        throw new IllegalArgumentException("date must be yyyy-MM-dd");
    }

    private static TargetType parseType(String type) {
        for (TargetType solar : new TargetType[] {TargetType.SUNRISE, TargetType.SUNSET}) {
            if (solar.name().equals(type)) {
                return solar;
            }
        }
        throw new IllegalArgumentException("type must be SUNRISE or SUNSET");
    }
}
