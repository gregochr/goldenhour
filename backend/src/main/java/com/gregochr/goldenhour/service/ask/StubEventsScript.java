package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.service.ask.AskAnswerValidator.RawEvent;
import com.gregochr.goldenhour.service.ask.AskTools.ComingUpArgs;
import com.gregochr.goldenhour.service.ask.AskTools.ComingUpInfo;
import com.gregochr.goldenhour.service.ask.AskTools.ComingUpResult;
import com.gregochr.goldenhour.service.ask.AskTools.HotTopicsArgs;
import com.gregochr.goldenhour.service.ask.AskTools.HotTopicsResult;
import com.gregochr.goldenhour.service.ask.AskTools.TopicInfo;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** The stub's events script: {@code get_hot_topics} and {@code get_coming_up} answered with templated text. */
final class StubEventsScript {

    /** The most events the stub offers. */
    private static final int EVENTS = 3;

    private StubEventsScript() {
    }

    /**
     * An events question: the hot topics and the almanac's coming-up entries, narrowed to the question's
     * topic keyword when it carries one, at distinct offers.
     *
     * @param text  the lower-cased question
     * @param tools the tools the question is answered from
     * @return the raw answer
     * @throws StubFailure when both tools return an error
     */
    static AskAnswerValidator.Raw eventsAnswer(String text, AskTools tools) throws StubFailure {
        String topic = StubQuestionWords.topic(text);
        AskToolResult<HotTopicsResult> hot = tools.getHotTopics(new HotTopicsArgs(null, AskTools.MAX_EVENTS));
        AskToolResult<ComingUpResult> coming = tools.getComingUp(
                new ComingUpArgs(AskSnapshot.MAX_COMING_UP_DAYS, AskTools.MAX_EVENTS));
        List<Found> found = found(hot, coming);
        if (hot.error() && coming.error()) {
            throw new StubFailure("both event tools returned an error: " + hot.content());
        }
        List<Found> matching = found.stream()
                .filter(f -> topic == null || f.mentions(topic))
                .toList();
        List<RawEvent> events = chooseEvents(matching);
        return new AskAnswerValidator.Raw(true, eventsSummary(topic, events, matching), List.of(), events, null);
    }

    /** Every event the two tools returned, topics first; a tool that errored contributes none. */
    private static List<Found> found(AskToolResult<HotTopicsResult> hot, AskToolResult<ComingUpResult> coming) {
        List<Found> found = new ArrayList<>();
        if (!hot.error()) {
            for (TopicInfo t : hot.payload().topics()) {
                found.add(new Found(t.type(), t.label(), t.detail(), parse(t.date())));
            }
        }
        if (!coming.error()) {
            for (ComingUpInfo e : coming.payload().entries()) {
                found.add(new Found(e.type(), e.title(), e.detail(), parse(e.start())));
            }
        }
        return found;
    }

    /** The first few matching events at distinct offers. */
    private static List<RawEvent> chooseEvents(List<Found> matching) {
        List<RawEvent> events = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (Found f : matching) {
            if (events.size() < EVENTS && seen.add(AskEventType.offerKey(f.type(), f.date()))) {
                events.add(new RawEvent(f.type(), f.date(), why(f)));
            }
        }
        return events;
    }

    /** The summary: the labels of the matching events, or an honest nothing. */
    private static String eventsSummary(String topic, List<RawEvent> events, List<Found> matching) {
        String summary;
        if (events.isEmpty()) {
            summary = topic == null ? "No rare events are showing in the forecast right now."
                    : "Nothing about " + topic + " is showing in the forecast right now.";
        } else {
            List<String> labels = matching.stream().map(Found::label).distinct().limit(EVENTS).toList();
            summary = "Coming up in the forecast: " + String.join(", ", labels) + ".";
        }
        return summary;
    }

    /** The served detail's first sentence, or a plain line when there is none. */
    private static String why(Found event) {
        if (event.detail() == null || event.detail().isBlank()) {
            return "Listed in the forecast.";
        }
        String detail = event.detail().strip();
        int stop = detail.indexOf(". ");
        return stop < 0 ? detail : detail.substring(0, stop + 1);
    }

    /** An event as a tool returned it, in one shape for topics and almanac entries. */
    private record Found(String type, String label, String detail, LocalDate date) {

        boolean mentions(String keyword) {
            return contains(type, keyword) || contains(label, keyword) || contains(detail, keyword);
        }

        private static boolean contains(String text, String keyword) {
            return text != null && text.toLowerCase(Locale.ROOT).contains(keyword);
        }
    }

    private static LocalDate parse(String iso) {
        if (iso == null) {
            return null;
        }
        try {
            return LocalDate.parse(iso);
        } catch (DateTimeParseException e) {
            return null;
        }
    }
}
