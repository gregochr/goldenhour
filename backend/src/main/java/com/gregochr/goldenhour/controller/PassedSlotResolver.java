package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingEvaluationResult;
import com.gregochr.goldenhour.model.LocationEvaluationView;
import com.gregochr.goldenhour.service.AsOfEventResolver;
import com.gregochr.goldenhour.service.AsOfEventResolver.AsOfEvent;
import com.gregochr.goldenhour.service.PlanWindowProjector;
import com.gregochr.goldenhour.service.SolarEventFreshness;
import com.gregochr.goldenhour.util.ForecastHorizon;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Finds the slots whose own solar event has passed and resolves each as of that event, for
 * {@link ForecastController}'s forecast list and one-day read.
 *
 * <p>Constructed by the controller over its own collaborators (not a bean); holds no state beyond
 * them.
 */
final class PassedSlotResolver {

    /** The two solar events a forecast slot is rated for. */
    private static final List<TargetType> SOLAR_EVENTS = List.of(TargetType.SUNRISE, TargetType.SUNSET);

    private final Clock clock;
    private final SolarEventFreshness solarEventFreshness;
    private final AsOfEventResolver asOfEventResolver;

    /**
     * A passed slot and what the reader had been shown for it at its event.
     *
     * @param location the place
     * @param date     the slot's date
     * @param type     the slot's solar event
     * @param asOf     the as-of-event answer
     */
    record PassedSlot(LocationEntity location, LocalDate date, TargetType type, AsOfEvent asOf) {
    }

    /**
     * Constructs the resolver.
     *
     * @param clock               supplies "now" and the UK civil "today"
     * @param solarEventFreshness each place's own sunrise or sunset
     * @param asOfEventResolver   what the reader had been shown for a passed slot at its event
     */
    PassedSlotResolver(Clock clock, SolarEventFreshness solarEventFreshness,
            AsOfEventResolver asOfEventResolver) {
        this.clock = clock;
        this.solarEventFreshness = solarEventFreshness;
        this.asOfEventResolver = asOfEventResolver;
    }

    /**
     * The key a slot is tracked under: {@code name|date|type}.
     *
     * @param locationName the place's name
     * @param date         the slot's date
     * @param type         the slot's solar event
     * @return the slot key
     */
    static String slotKey(String locationName, LocalDate date, TargetType type) {
        return locationName + "|" + date + "|" + type;
    }

    /**
     * Every slot in {@code [from, to]} whose own event has passed, resolved as of that event — one
     * resolver call per (date, type) over the passed places only, never per slot.
     *
     * @param enabled the enabled places
     * @param from    first date
     * @param to      last date
     * @return slot key ({@code name|date|type}) to the slot and its as-of-event answer, in date,
     *         type then roster order
     */
    Map<String, PassedSlot> resolve(List<LocationEntity> enabled, LocalDate from, LocalDate to) {
        LocalDateTime now = LocalDateTime.ofInstant(clock.instant(), ZoneOffset.UTC);
        LocalDate today = ForecastHorizon.today(clock);
        LocalDate last = to.isBefore(today) ? to : today;
        Map<String, PassedSlot> out = new LinkedHashMap<>();
        for (LocalDate date = from; !date.isAfter(last); date = date.plusDays(1)) {
            for (TargetType type : SOLAR_EVENTS) {
                resolveSlotsOf(enabled, date, type, now, out);
            }
        }
        return out;
    }

    /** Resolves one (date, type): the passed places only, one resolver call, appended to {@code out}. */
    private void resolveSlotsOf(List<LocationEntity> enabled, LocalDate date, TargetType type,
            LocalDateTime now, Map<String, PassedSlot> out) {
        Map<Long, Instant> events = new LinkedHashMap<>();
        List<LocationEntity> places = new ArrayList<>();
        for (LocationEntity location : enabled) {
            LocalDateTime event = solarEventFreshness.eventTime(location, date, type);
            if (PlanWindowProjector.hasPassed(event, now)) {
                places.add(location);
                events.put(location.getId(), event.toInstant(ZoneOffset.UTC));
            }
        }
        if (places.isEmpty()) {
            return;
        }
        Map<Long, AsOfEvent> resolved = asOfEventResolver.resolveAll(places, date, type,
                place -> events.get(place.getId()));
        for (LocationEntity place : places) {
            out.put(slotKey(place.getName(), date, type), new PassedSlot(place, date, type,
                    resolved.getOrDefault(place.getId(), AsOfEvent.NONE)));
        }
    }

    /**
     * Presents the served result of a passed slot with no row behind it as a sparse view, rated with
     * the resolver's captured star and aged by the forecast's own instant.
     *
     * @param slot the passed slot
     * @param asOf the slot's as-of-event answer, whose result is non-null
     * @return the sparse cached-evaluation view
     */
    static LocationEvaluationView viewOf(PassedSlot slot, AsOfEvent asOf) {
        BriefingEvaluationResult result = asOf.result();
        LocationEntity location = slot.location();
        return new LocationEvaluationView(location.getId(), location.getName(),
                location.getRegion() != null ? location.getRegion().getId() : null,
                location.getRegion() != null ? location.getRegion().getName() : null,
                slot.date(), slot.type(), LocationEvaluationView.Source.CACHED_EVALUATION,
                asOf.forecastRating(), result.summary(), result.fierySkyPotential(),
                result.goldenHourPotential(), result.triageReason(), result.triageMessage(), null,
                asOf.runAt(), null, null, null, null, null);
    }
}
