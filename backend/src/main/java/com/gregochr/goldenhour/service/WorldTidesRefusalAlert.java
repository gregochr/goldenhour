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
 * Emails the admins when a tide run stops because WorldTides refused the key or the credits, at most once per UK day,
 * and again on a later day if a run still does.
 *
 * <p>The day is held in memory, so a restart on the same day can send a second email. A day is used up only while
 * admin alerts are switched on.
 */
@Component
public class WorldTidesRefusalAlert {

    private static final Logger LOG = LoggerFactory.getLogger(WorldTidesRefusalAlert.class);

    private final AdminAlertService adminAlerts;
    private final Clock clock;
    private final AtomicReference<LocalDate> alertedOn = new AtomicReference<>();

    /**
     * Creates the alert.
     *
     * @param adminAlerts sends the email
     * @param clock       the injected clock that says which day it is
     */
    public WorldTidesRefusalAlert(AdminAlertService adminAlerts, Clock clock) {
        this.adminAlerts = adminAlerts;
        this.clock = clock;
    }

    /**
     * Says a tide refresh came to nothing against a refused account.
     *
     * @param status the refusal; anything but a refused key or credits, {@code null} included, sends nothing
     */
    public void refreshRefused(Integer status) {
        send(status, false);
    }

    /**
     * Says a tide backfill stopped on a refused account.
     *
     * @param status the refusal; anything but a refused key or credits, {@code null} included, sends nothing
     */
    public void backfillRefused(Integer status) {
        send(status, true);
    }

    /** Never throws: a tide run must not fail because of it. */
    private void send(Integer status, boolean backfill) {
        if (!WorldTidesRefusals.needsAnAdmin(status) || !adminAlerts.isEnabled()) {
            return;
        }
        LocalDate today = ForecastHorizon.today(clock);
        if (today.equals(alertedOn.getAndSet(today))) {
            return;
        }
        try {
            adminAlerts.sendWorldTidesRefusedAlert(status, backfill);
        } catch (RuntimeException e) {
            LOG.warn("The WorldTides refusal alert could not be sent: {}", e.toString());
        }
    }
}
