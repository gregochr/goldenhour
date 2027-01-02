package com.gregochr.goldenhour.service.nights;

import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.HotTopic;
import com.gregochr.goldenhour.model.NightEvent;
import com.gregochr.goldenhour.service.BriefingService;
import com.gregochr.goldenhour.service.HotTopicSimulationService;
import com.gregochr.goldenhour.service.MeteorHotTopicStrategy;
import com.gregochr.goldenhour.service.NlcHotTopicStrategy;
import com.gregochr.goldenhour.service.PlanHorizon;
import com.gregochr.goldenhour.service.TravelDayService;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Names each night after at most one event: aurora, then meteors, then noctilucent cloud.
 *
 * <p>Aurora counts exactly when the night is offered by {@code AuroraNightsService}; a served AURORA topic only
 * supplies the {@code topicId}. Meteors and NLC come from the served hot topics. Two cases detect them directly,
 * with the strategies' own gates and the aggregator's travel-day rule: the running night dated before UK today
 * (the briefing no longer holds its topics) and, so that a simulation never counts, every night while the hot
 * topic simulation is on. A directly detected topic is not served, so it has no {@code topicId}.
 */
@Component
class NightEventNamer {

    private static final String AURORA = "AURORA";
    private static final String METEOR = "METEOR";
    private static final String NLC = "NLC";

    private final BriefingService briefingService;
    private final HotTopicSimulationService simulationService;
    private final MeteorHotTopicStrategy meteorStrategy;
    private final NlcHotTopicStrategy nlcStrategy;
    private final TravelDayService travelDayService;

    NightEventNamer(BriefingService briefingService, HotTopicSimulationService simulationService,
            MeteorHotTopicStrategy meteorStrategy, NlcHotTopicStrategy nlcStrategy,
            TravelDayService travelDayService) {
        this.briefingService = briefingService;
        this.simulationService = simulationService;
        this.meteorStrategy = meteorStrategy;
        this.nlcStrategy = nlcStrategy;
        this.travelDayService = travelDayService;
    }

    /**
     * Names the nights.
     *
     * @param nights       the nights, ascending
     * @param today        the UK civil today
     * @param auroraNights the nights offered as aurora nights
     * @return the event per night, absent where the night has none
     */
    Map<LocalDate, NightEvent> name(List<LocalDate> nights, LocalDate today, Set<LocalDate> auroraNights) {
        boolean simulating = simulationService.isEnabled();
        Collection<HotTopic> served = simulating ? List.of() : servedTopics();
        List<HotTopic> found = new ArrayList<>(served);
        if (simulating) {
            found.addAll(detect(today, PlanHorizon.lastPlanDate(today), today));
        }
        nights.stream()
                .filter(night -> night.isBefore(today))
                .forEach(night -> found.addAll(detect(night, night, today)));

        Map<LocalDate, NightEvent> events = new HashMap<>();
        for (LocalDate night : nights) {
            if (auroraNights.contains(night)) {
                events.put(night, new NightEvent(NightEvent.Kind.AURORA, "Aurora", topicId(served, AURORA, night)));
            } else if (has(found, METEOR, night)) {
                events.put(night, new NightEvent(NightEvent.Kind.METEOR, "Meteors", topicId(served, METEOR, night)));
            } else if (has(found, NLC, night)) {
                events.put(night,
                        new NightEvent(NightEvent.Kind.NLC, "Noctilucent cloud", topicId(served, NLC, night)));
            }
        }
        return events;
    }

    private List<HotTopic> servedTopics() {
        DailyBriefingResponse briefing = briefingService.getCachedBriefingForApi();
        return briefing == null || briefing.hotTopics() == null ? List.of() : briefing.hotTopics();
    }

    private List<HotTopic> detect(LocalDate from, LocalDate to, LocalDate today) {
        List<HotTopic> topics = new ArrayList<>(meteorStrategy.detect(from, to));
        topics.addAll(nlcStrategy.detect(from, to));
        return topics.stream().filter(topic -> actionable(topic.date(), today)).toList();
    }

    /** A night covers its evening and the next morning; it is dropped only when the reader is away for all of it. */
    private boolean actionable(LocalDate night, LocalDate today) {
        return List.of(night, night.plusDays(1)).stream()
                .filter(date -> !date.isBefore(today))
                .anyMatch(date -> !travelDayService.isTravelDay(date));
    }

    private static boolean has(Collection<HotTopic> topics, String type, LocalDate night) {
        return topics.stream().anyMatch(t -> type.equals(t.type()) && night.equals(t.date()));
    }

    private static String topicId(Collection<HotTopic> served, String type, LocalDate night) {
        return has(served, type, night) ? type + ":" + night : null;
    }
}
