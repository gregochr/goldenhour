package com.gregochr.goldenhour.service.ask;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.service.DriveTimeResolver;
import com.gregochr.goldenhour.service.ask.AskTools.HotTopicsArgs;
import com.gregochr.goldenhour.service.ask.AskTools.HotTopicsResult;
import com.gregochr.goldenhour.service.ask.AskTools.TopicInfo;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.List;

import static com.gregochr.goldenhour.service.ask.AskFixtures.TODAY;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/**
 * The type filter of {@code get_hot_topics} ({@code HotTopicsTool}): a null or blank entry in {@code types} is
 * ignored, never read as a type of its own.
 */
class HotTopicsToolTest {

    private final ObjectMapper mapper = new ObjectMapper();
    private final DriveTimeResolver driveTimes = mock(DriveTimeResolver.class);

    private AskTools tools() {
        AskSnapshot snapshot = AskFixtures.snapshotOf(AskFixtures.briefing(List.of(), List.of(
                AskFixtures.topic("AURORA", "Aurora", "d", TODAY, List.of()),
                AskFixtures.topic("KING_TIDE", "King tide", "d", TODAY.plusDays(1), List.of()))));
        return new AskTools(snapshot, AskUserContext.userLess(), TestScopes.of(), driveTimes, mapper);
    }

    private static List<String> types(HotTopicsResult result) {
        return result.topics().stream().map(TopicInfo::type).toList();
    }

    @Test
    @DisplayName("a null or blank entry beside a real type is dropped: only the named type comes back")
    void nullAndBlankEntriesAreIgnoredBesideARealType() {
        HotTopicsResult result = tools().getHotTopics(
                new HotTopicsArgs(Arrays.asList(null, "  ", "aurora"), 5)).payload();

        assertThat(types(result)).containsExactly("AURORA");
    }

    @Test
    @DisplayName("a list of only null and blank entries filters nothing, exactly as no list at all does")
    void onlyNullAndBlankEntriesFilterNothing() {
        HotTopicsResult blankOnly = tools().getHotTopics(
                new HotTopicsArgs(Arrays.asList(null, " "), 5)).payload();
        HotTopicsResult none = tools().getHotTopics(new HotTopicsArgs(null, 5)).payload();

        assertThat(types(blankOnly)).containsExactlyInAnyOrder("AURORA", "KING_TIDE");
        assertThat(types(none)).containsExactlyInAnyOrder("AURORA", "KING_TIDE");
    }
}
