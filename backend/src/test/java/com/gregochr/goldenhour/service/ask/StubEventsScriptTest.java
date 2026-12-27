package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.service.ask.AskTools.ComingUpArgs;
import com.gregochr.goldenhour.service.ask.AskTools.ComingUpInfo;
import com.gregochr.goldenhour.service.ask.AskTools.ComingUpResult;
import com.gregochr.goldenhour.service.ask.AskTools.HotTopicsArgs;
import com.gregochr.goldenhour.service.ask.AskTools.HotTopicsResult;
import com.gregochr.goldenhour.service.ask.AskTools.TopicInfo;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Unit tests for {@link StubEventsScript} against a stubbed {@link AskTools}. */
class StubEventsScriptTest {

    private static final HotTopicsArgs HOT_REQUEST = new HotTopicsArgs(null, AskTools.MAX_EVENTS);
    private static final ComingUpArgs COMING_REQUEST =
            new ComingUpArgs(AskSnapshot.MAX_COMING_UP_DAYS, AskTools.MAX_EVENTS);

    private final AskTools tools = mock(AskTools.class);

    private static TopicInfo topic(String type, String label, String detail, String date) {
        return new TopicInfo(type, label, detail, date, List.of(), null);
    }

    private static ComingUpInfo entry(String type, String title, String detail, String start) {
        return new ComingUpInfo(type, title, start, null, detail, null);
    }

    private void hot(TopicInfo... topics) {
        when(tools.getHotTopics(HOT_REQUEST)).thenReturn(new AskToolResult<>(false, "ok",
                new HotTopicsResult(List.of(topics))));
    }

    private void coming(ComingUpInfo... entries) {
        when(tools.getComingUp(COMING_REQUEST)).thenReturn(new AskToolResult<>(false, "ok",
                new ComingUpResult(List.of(entries))));
    }

    @Test
    @DisplayName("both event tools erroring stops the stub with the hot-topics content")
    void bothToolsErrorFails() {
        when(tools.getHotTopics(HOT_REQUEST)).thenReturn(AskToolResult.error("hot down"));
        when(tools.getComingUp(COMING_REQUEST)).thenReturn(AskToolResult.error("coming down"));

        assertThatThrownBy(() -> StubEventsScript.eventsAnswer("any events", tools))
                .isInstanceOf(StubFailure.class)
                .hasMessage("both event tools returned an error: hot down");
    }

    @Test
    @DisplayName("one tool erroring still answers from the other")
    void oneToolErroringStillAnswers() throws StubFailure {
        when(tools.getHotTopics(HOT_REQUEST)).thenReturn(AskToolResult.error("hot down"));
        coming(entry("METEOR_SHOWER", "Geminids", "Peak night. Dark skies.", "2026-12-14"));

        AskAnswerValidator.Raw raw = StubEventsScript.eventsAnswer("any events", tools);

        verify(tools).getHotTopics(HOT_REQUEST);
        verify(tools).getComingUp(COMING_REQUEST);
        assertThat(raw.summary()).isEqualTo("Coming up in the forecast: Geminids.");
        assertThat(raw.events()).singleElement().satisfies(e -> {
            assertThat(e.date()).isEqualTo(LocalDate.of(2026, 12, 14));
            assertThat(e.why()).isEqualTo("Peak night.");
        });
    }

    @Test
    @DisplayName("the other tool erroring leaves the coming-up entries out")
    void comingUpErroringStillAnswersFromTopics() throws StubFailure {
        hot(topic("AURORA", "Aurora tonight", "Kp 6", "2026-10-05"));
        when(tools.getComingUp(COMING_REQUEST)).thenReturn(AskToolResult.error("coming down"));

        AskAnswerValidator.Raw raw = StubEventsScript.eventsAnswer("any events", tools);

        assertThat(raw.events()).hasSize(1);
        assertThat(raw.events().getFirst().why()).isEqualTo("Kp 6");
    }

    @Test
    @DisplayName("a topic keyword keeps only events whose type, label or detail mention it")
    void topicKeywordNarrows() throws StubFailure {
        hot(topic("SNOW", "Snow on the tops", null, "2026-10-06"),
                topic("AURORA", "Northern lights", "Strong aurora", "2026-10-05"),
                topic("OTHER", "Aurora watch", "  ", "2026-10-07"),
                topic("OTHER", "Rare thing", "No match here", "2026-10-08"));
        coming();

        AskAnswerValidator.Raw raw = StubEventsScript.eventsAnswer("any aurora", tools);

        assertThat(raw.events()).extracting(AskAnswerValidator.RawEvent::type).containsExactly("AURORA", "OTHER");
        assertThat(raw.events().get(1).why()).isEqualTo("Listed in the forecast.");
    }

    @Test
    @DisplayName("a topic that nothing mentions is an honest nothing naming the topic")
    void topicWithNoMatch() throws StubFailure {
        hot(topic("SNOW", "Snow", "Fresh", "2026-10-06"));
        coming();

        assertThat(StubEventsScript.eventsAnswer("an eclipse?", tools).summary())
                .isEqualTo("Nothing about eclipse is showing in the forecast right now.");
    }

    @Test
    @DisplayName("no events and no topic is the plain nothing line")
    void noEventsAtAll() throws StubFailure {
        hot();
        coming();

        assertThat(StubEventsScript.eventsAnswer("any events", tools).summary())
                .isEqualTo("No rare events are showing in the forecast right now.");
    }

    @Test
    @DisplayName("an unparseable or missing date is kept as no date, and duplicate offers are offered once")
    void badDatesAndDuplicates() throws StubFailure {
        hot(topic("AURORA", "A", "x", "not-a-date"), topic("AURORA", "A2", "x", null),
                topic("AURORA", "A3", "x", "2026-10-05"));
        coming();

        AskAnswerValidator.Raw raw = StubEventsScript.eventsAnswer("any events", tools);

        assertThat(raw.events()).extracting(AskAnswerValidator.RawEvent::date)
                .containsExactly(null, LocalDate.of(2026, 10, 5));
    }

    @Test
    @DisplayName("at most three events are offered, and the summary lists up to three distinct labels")
    void atMostThree() throws StubFailure {
        hot(topic("T1", "One", "d", "2026-10-01"), topic("T2", "Two", "d", "2026-10-02"),
                topic("T3", "Three", "d", "2026-10-03"), topic("T4", "Four", "d", "2026-10-04"));
        coming();

        AskAnswerValidator.Raw raw = StubEventsScript.eventsAnswer("any events", tools);

        assertThat(raw.events()).hasSize(3);
        assertThat(raw.summary()).isEqualTo("Coming up in the forecast: One, Two, Three.");
    }
}
