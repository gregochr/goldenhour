package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingEventSummary;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.Verdict;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * Generates the one-line daily briefing headline summarising the best upcoming
 * photography opportunity across all configured regions.
 *
 * <p>Past solar events are excluded so the headline always reflects actionable conditions.
 * "Today" and "now" both derive from the injected {@link Clock} — a single instant — so they
 * cannot disagree at a date boundary (the source of the nightly UTC-vs-London test flake).
 */
@Component
public class BriefingHeadlineGenerator {

    /** UK civil-date zone for the "Today"/"Tomorrow" labels. */
    private static final ZoneId LONDON = ZoneId.of("Europe/London");

    private final Clock clock;

    /**
     * Constructs a {@code BriefingHeadlineGenerator}.
     *
     * @param clock UTC clock supplying "now" and (via the London zone) "today"
     */
    public BriefingHeadlineGenerator(Clock clock) {
        this.clock = clock;
    }

    /**
     * Generates a headline summarising the best upcoming opportunities across all days and events.
     *
     * @param days the briefing days
     * @return one-line headline string
     */
    public String generateHeadline(List<BriefingDay> days) {
        LocalDate today = LocalDate.now(clock.withZone(LONDON));
        LocalDateTime now = LocalDateTime.now(clock);

        List<EventOpp> goOpps = collectGoOpportunities(days, today, now);
        if (goOpps.isEmpty()) {
            return findMarginalHeadline(days, today, now);
        }
        return formatGoHeadline(pickBestOpportunity(goOpps, today), today);
    }

    /** One event on one day that has at least one GO region. */
    private record EventOpp(LocalDate date, TargetType event,
            List<BriefingRegion> allRegions, List<BriefingRegion> goRegions) { }

    /**
     * Collects every event that has at least one GO region, in day then event order, except events
     * already past today; a past-timed event on a later day is kept.
     *
     * @param days  the briefing days
     * @param today today's date
     * @param now   the current time
     * @return the GO opportunities, possibly empty
     */
    private List<EventOpp> collectGoOpportunities(List<BriefingDay> days, LocalDate today,
            LocalDateTime now) {
        List<EventOpp> goOpps = new ArrayList<>();
        for (BriefingDay day : days) {
            for (BriefingEventSummary es : day.eventSummaries()) {
                if (isSkippedPastToday(day, es, today, now)) {
                    continue;
                }
                List<BriefingRegion> allRegions = es.regions();
                List<BriefingRegion> goRegions = allRegions.stream()
                        .filter(r -> r.verdict() == Verdict.GO)
                        .toList();
                if (!goRegions.isEmpty()) {
                    goOpps.add(new EventOpp(day.date(), es.targetType(), allRegions, goRegions));
                }
            }
        }
        return goOpps;
    }

    /**
     * Returns true when the day is today and the event has already passed.
     *
     * @param day   the briefing day
     * @param es    the event summary on that day
     * @param today today's date
     * @param now   the current time
     * @return true if the event should be skipped
     */
    private boolean isSkippedPastToday(BriefingDay day, BriefingEventSummary es, LocalDate today,
            LocalDateTime now) {
        return day.date().equals(today) && isEventPast(es, now);
    }

    /**
     * Picks the best opportunity: today beats tomorrow; within the same day, more GO regions wins.
     *
     * @param goOpps the non-empty list of opportunities (sorted in place)
     * @param today  today's date
     * @return the best opportunity
     */
    private EventOpp pickBestOpportunity(List<EventOpp> goOpps, LocalDate today) {
        goOpps.sort(Comparator
                .comparingInt((EventOpp o) -> o.date().equals(today) ? 0 : 1)
                .thenComparingInt(o -> -o.goRegions().size()));
        return goOpps.get(0);
    }

    /**
     * Formats the headline for the chosen GO opportunity.
     *
     * @param best  the best opportunity
     * @param today today's date
     * @return the headline, worded by how many regions are GO
     */
    private String formatGoHeadline(EventOpp best, LocalDate today) {
        String dayLabel = best.date().equals(today) ? "Today" : "Tomorrow";
        String emoji = best.event() == TargetType.SUNRISE ? "\uD83C\uDF05" : "\uD83C\uDF07";
        String eventLabel = eventLabel(best.event());
        int goCount = best.goRegions().size();
        String topRegion = best.goRegions().get(0).regionName();
        String breakdown = buildVerdictBreakdown(best.allRegions(), goCount);

        if (goCount >= 5) {
            return emoji + " " + dayLabel + " " + eventLabel
                    + " looking excellent \u2014 " + breakdown;
        }
        if (goCount >= 3) {
            return emoji + " " + dayLabel + " " + eventLabel + " \u2014 GO in "
                    + topRegion + " and " + (goCount - 1) + " more, " + breakdown;
        }
        if (goCount == 2) {
            return emoji + " " + dayLabel + " " + eventLabel + " GO in "
                    + topRegion + " and " + best.goRegions().get(1).regionName()
                    + buildNonGoSuffix(best.allRegions());
        }
        return emoji + " " + dayLabel + " " + eventLabel + " GO in " + topRegion
                + buildNonGoSuffix(best.allRegions());
    }

    /**
     * Returns the lower-case word for an event type.
     *
     * @param event the target type
     * @return "sunrise" for sunrise, otherwise "sunset"
     */
    private static String eventLabel(TargetType event) {
        return event == TargetType.SUNRISE ? "sunrise" : "sunset";
    }

    /**
     * Returns true if the first slot with a solar event time (across the regions, in order) is before
     * now; an event with no timed slot is not past.
     *
     * @param es  the event summary to check
     * @param now the current UTC time
     * @return true if the event is in the past
     */
    private boolean isEventPast(BriefingEventSummary es, LocalDateTime now) {
        return es.regions().stream()
                .flatMap(r -> r.slots().stream())
                .filter(s -> s.solarEventTime() != null)
                .findFirst()
                .map(BriefingSlot::solarEventTime)
                .map(t -> t.isBefore(now))
                .orElse(false);
    }

    /**
     * Finds the best marginal headline when no GO conditions exist, skipping past events.
     *
     * @param days  the briefing days
     * @param today today's date
     * @param now   the current UTC time
     * @return a marginal or standdown headline
     */
    private String findMarginalHeadline(List<BriefingDay> days, LocalDate today,
            LocalDateTime now) {
        for (BriefingDay day : days) {
            for (BriefingEventSummary es : day.eventSummaries()) {
                if (isSkippedPastToday(day, es, today, now)) {
                    continue;
                }
                for (BriefingRegion region : es.regions()) {
                    if (region.verdict() == Verdict.MARGINAL) {
                        String dayLabel = day.date().equals(today) ? "today" : "tomorrow";
                        String eventLabel = eventLabel(es.targetType());
                        return "Marginal only \u2014 best: " + dayLabel + " "
                                + eventLabel + " in " + region.regionName();
                    }
                }
            }
        }
        return "No promising conditions in the next two days";
    }

    /**
     * Builds a full verdict breakdown string, e.g. "6 regions GO, 1 region MARGINAL".
     *
     * @param allRegions all regions for the event
     * @param goCount    pre-computed GO count
     * @return breakdown string
     */
    private String buildVerdictBreakdown(List<BriefingRegion> allRegions, int goCount) {
        StringBuilder sb = new StringBuilder();
        sb.append(goCount).append(goCount == 1 ? " region GO" : " regions GO");
        appendVerdictCounts(allRegions, sb);
        return sb.toString();
    }

    /**
     * Builds a suffix listing non-GO verdict counts for 1-2 GO region headline cases.
     * Returns empty string if all regions are GO.
     *
     * @param allRegions all regions for the event
     * @return suffix string, e.g. ", 2 regions STANDDOWN"
     */
    private String buildNonGoSuffix(List<BriefingRegion> allRegions) {
        StringBuilder sb = new StringBuilder();
        appendVerdictCounts(allRegions, sb);
        return sb.toString();
    }

    /**
     * Appends MARGINAL and STANDDOWN region counts to the given builder.
     *
     * @param allRegions all regions for the event
     * @param sb         the builder to append to
     */
    private void appendVerdictCounts(List<BriefingRegion> allRegions, StringBuilder sb) {
        long marginal = allRegions.stream()
                .filter(r -> r.verdict() == Verdict.MARGINAL).count();
        long standdown = allRegions.stream()
                .filter(r -> r.verdict() == Verdict.STANDDOWN).count();
        if (marginal > 0) {
            sb.append(", ").append(marginal)
                    .append(marginal == 1 ? " region MARGINAL" : " regions MARGINAL");
        }
        if (standdown > 0) {
            sb.append(", ").append(standdown)
                    .append(standdown == 1 ? " region STANDDOWN" : " regions STANDDOWN");
        }
    }
}
