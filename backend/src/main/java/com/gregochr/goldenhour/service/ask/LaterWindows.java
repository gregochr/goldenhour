package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingEventSummary;
import com.gregochr.goldenhour.model.BriefingWindow;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.LocationTideFact;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.PlanWindowProjector;
import com.gregochr.goldenhour.service.TravelDayService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The later windows of an {@link AskSnapshot} (ask-place-tide plan T2-1): the solar windows Ask does not rate
 * that still carry a tide. Built inside {@link AskSnapshotBuilder}'s constructor; it logs under that class's name.
 */
final class LaterWindows {

    private static final Logger LOG = LoggerFactory.getLogger(AskSnapshotBuilder.class);

    private final TravelDayService travelDayService;
    private final LocationRepository locationRepository;

    /**
     * Creates the reader.
     *
     * @param travelDayService   the away-date test
     * @param locationRepository the enabled locations with their regions; null gives no later windows
     */
    LaterWindows(TravelDayService travelDayService, LocationRepository locationRepository) {
        this.travelDayService = travelDayService;
        this.locationRepository = locationRepository;
    }

    /**
     * The solar windows Ask does not rate that still carry a tide: outside the Plan tab's rendered whole days, or a
     * travel day (whose tide is from tables, so it never will be "forecast later"). Built from each window's
     * {@code tideFacts} and never from its slots, which the honesty filter has emptied. Fail-soft: a roster that
     * cannot be read gives no later windows, never no snapshot.
     */
    List<AskSnapshot.LaterWindow> from(DailyBriefingResponse briefing, Set<AskSnapshotBuilder.AskWindowKey> rendered,
            LocalDateTime now, Map<LocalDate, Boolean> travel) {
        try {
            Map<Long, LocationEntity> roster = roster();
            List<AskSnapshot.LaterWindow> out = new ArrayList<>();
            Set<String> seen = new HashSet<>();
            for (BriefingDay day : briefing.days()) {
                if (day == null || day.date() == null) {
                    continue;
                }
                for (BriefingEventSummary summary : day.eventSummaries()) {
                    AskSnapshot.LaterWindow later = toLaterWindow(day.date(), summary, now, travel, rendered, roster);
                    if (later != null && seen.add(later.id())) {
                        out.add(later);
                    }
                }
            }
            out.sort(Comparator.comparing(AskSnapshot.LaterWindow::date)
                    .thenComparing(AskSnapshot.LaterWindow::targetType));
            return out;
        } catch (RuntimeException e) {
            LOG.warn("[ASK] Could not build the later windows for the snapshot: {}", e.toString());
            return List.of();
        }
    }

    /** The enabled, regioned locations by id; empty when there is no repository. Read once per build. */
    private Map<Long, LocationEntity> roster() {
        Map<Long, LocationEntity> byId = new HashMap<>();
        if (locationRepository == null) {
            return byId;
        }
        for (LocationEntity location : locationRepository.findEnabledFetchingRegion()) {
            if (location != null && location.getId() != null && location.isEnabled()
                    && location.getRegion() != null && location.getRegion().getName() != null) {
                byId.put(location.getId(), location);
            }
        }
        return byId;
    }

    private AskSnapshot.LaterWindow toLaterWindow(LocalDate date, BriefingEventSummary summary, LocalDateTime now,
            Map<LocalDate, Boolean> travel, Set<AskSnapshotBuilder.AskWindowKey> rendered,
            Map<Long, LocationEntity> roster) {
        if (summary == null || summary.window() == null || !AskSnapshotBuilder.isSolar(summary.targetType())) {
            return null;
        }
        BriefingWindow window = summary.window();
        if (hasNoLiveTide(window, now)) {
            return null;
        }
        if (isAskWindow(date, summary, travel, rendered)) {
            return null;
        }
        List<AskSnapshot.LaterTide> tides = laterTides(window, roster);
        if (tides.isEmpty()) {
            return null;
        }
        return new AskSnapshot.LaterWindow(AskWindowId.format(date, summary.targetType()), date,
                summary.targetType(), window.eventTime(), tides);
    }

    /** Whether a window has no tide facts, or has already passed: either way it is not a later window. */
    static boolean hasNoLiveTide(BriefingWindow window, LocalDateTime now) {
        return window.tideFacts() == null || window.tideFacts().isEmpty()
                || PlanWindowProjector.hasPassed(window.eventTime(), now);
    }

    /**
     * Whether Ask itself rates this event: it is one of the rendered whole days and not a travel day. The travel
     * test is made, and remembered in {@code travel}, only for a rendered event.
     */
    boolean isAskWindow(LocalDate date, BriefingEventSummary summary, Map<LocalDate, Boolean> travel,
            Set<AskSnapshotBuilder.AskWindowKey> rendered) {
        return rendered.contains(new AskSnapshotBuilder.AskWindowKey(date, summary.targetType()))
                && !travel.computeIfAbsent(date, travelDayService::isTravelDay);
    }

    /** The window's tide facts whose place is on the roster, in the facts' order; others are skipped. */
    static List<AskSnapshot.LaterTide> laterTides(BriefingWindow window, Map<Long, LocationEntity> roster) {
        List<AskSnapshot.LaterTide> tides = new ArrayList<>();
        for (LocationTideFact fact : window.tideFacts()) {
            // BriefingWindow copies its facts with List.copyOf, so a fact is never null.
            LocationEntity location = fact.locationId() == null ? null : roster.get(fact.locationId());
            if (location == null) {
                continue;
            }
            tides.add(new AskSnapshot.LaterTide(location.getId(), location.getName(),
                    location.getRegion().getName(), fact.tideState(), fact.tideState() != null,
                    Boolean.TRUE.equals(fact.tideAligned()), fact.tideFitPhrase(),
                    fact.nearestSolarOffsetPhrase(), Boolean.TRUE.equals(fact.goodOrAligned())));
        }
        return tides;
    }
}
