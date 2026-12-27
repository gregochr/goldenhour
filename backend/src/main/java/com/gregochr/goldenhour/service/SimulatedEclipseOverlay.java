package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingEventSummary;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.DailyBriefingResponse;

import java.time.LocalDate;
import java.util.List;

/**
 * Lays the admin's simulated lunar eclipse over a response being served. Nothing it produces is ever persisted:
 * it is applied per request by {@link BriefingService#getCachedBriefing()}.
 */
class SimulatedEclipseOverlay {

    private final EclipseSightAssembler eclipseSightAssembler;

    /**
     * @param eclipseSightAssembler the source of the simulated sight and of whether a simulation is active
     */
    SimulatedEclipseOverlay(EclipseSightAssembler eclipseSightAssembler) {
        this.eclipseSightAssembler = eclipseSightAssembler;
    }

    /**
     * Overlays {@link EclipseSightAssembler#simulatedSightFor} onto today's SUNRISE slots that
     * carry no real sight, when {@code LUNAR_ECLIPSE} admin simulation is active — the serve-time
     * seam {@link EclipseSightAssembler}'s own javadoc names. Never touches anything when
     * simulation is inactive: {@link EclipseSightAssembler#isSimulationActiveForLunarEclipse} is
     * the same near-zero-cost early exit the aurora overlay relies on for its own idle case.
     *
     * @param response the response to overlay (already carrying live aurora/hot-topics)
     * @return the same response when simulation is inactive, or a copy with the simulated sight
     *     attached to the matching window's slots
     */
    DailyBriefingResponse overlay(DailyBriefingResponse response) {
        if (!eclipseSightAssembler.isSimulationActiveForLunarEclipse()) {
            return response;
        }
        List<BriefingDay> newDays = response.days().stream()
                .map(this::overlayDay)
                .toList();
        return response.withDays(newDays);
    }

    private BriefingDay overlayDay(BriefingDay day) {
        List<BriefingEventSummary> newSummaries = day.eventSummaries().stream()
                .map(summary -> overlayEventSummary(day.date(), summary))
                .toList();
        return day.withEventSummaries(newSummaries);
    }

    private BriefingEventSummary overlayEventSummary(LocalDate date, BriefingEventSummary summary) {
        BriefingSlot.EclipseSight simulated =
                eclipseSightAssembler.simulatedSightFor(date, summary.targetType());
        if (simulated == null) {
            return summary;
        }
        List<BriefingRegion> newRegions = summary.regions().stream()
                .map(region -> region.withSlots(overlaySlots(region.slots(), simulated)))
                .toList();
        List<BriefingSlot> newUnregioned = overlaySlots(summary.unregioned(), simulated);
        return summary.withRegions(newRegions).withUnregioned(newUnregioned);
    }

    private static List<BriefingSlot> overlaySlots(List<BriefingSlot> slots, BriefingSlot.EclipseSight simulated) {
        return slots.stream()
                .map(slot -> slot.eclipse() == null ? slot.withEclipse(simulated) : slot)
                .toList();
    }
}
