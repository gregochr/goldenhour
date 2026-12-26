package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.service.notification.AdminAlertService;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.LocalDate;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Emails the admins when WorldTides refuses the key or the credits, at most once per UK day however many places are
 * refused, and again on a later day if it still refuses.
 *
 * <p>The day is held in memory, so a restart on the same day can send a second email.
 */
@Component
public class WorldTidesRefusalAlert {

    private static final Logger LOG = LoggerFactory.getLogger(WorldTidesRefusalAlert.class);

    private final AdminAlertService adminAlerts;
    private final Clock clock;
    private final AtomicReference<LocalDate> alertedOn = new AtomicReference<>();

    /**
     * Creates the alert and registers it with the tide service.
     *
     * @param tideService reports the status of each call that stored nothing
     * @param adminAlerts sends the email
     * @param clock       the injected clock that says which day it is
     */
    public WorldTidesRefusalAlert(TideService tideService, AdminAlertService adminAlerts, Clock clock) {
        this.adminAlerts = adminAlerts;
        this.clock = clock;
        tideService.onFailedStatus(this::failed);
    }

    /**
     * Sends today's email for a refused key or credits, if it has not gone. Never throws: a tide fetch must not
     * fail because of it.
     */
    private void failed(Integer status) {
        if (status != null && !WorldTidesRefusals.needsAnAdmin(status)) {
            return;
        }
        LocalDate today = ForecastHorizon.today(clock);
        if (today.equals(alertedOn.getAndSet(today))) {
            return;
        }
        try {
            adminAlerts.sendWorldTidesRefusedAlert(status);
        } catch (RuntimeException e) {
            LOG.warn("The WorldTides refusal alert could not be sent: {}", e.toString());
        }
    }
}
