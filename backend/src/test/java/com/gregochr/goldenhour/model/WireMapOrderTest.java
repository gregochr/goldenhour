package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.model.comingup.ComingUpCounts;
import com.gregochr.goldenhour.model.comingup.ComingUpEntry;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The maps in the almanac feed iterate in key order, so the body, and its ETag, are the same in every JVM.
 */
class WireMapOrderTest {

    private static final LocalDate DAY = LocalDate.of(2026, 8, 16);
    private static final List<String> SORTED = List.of("a", "b", "c", "d", "e", "f", "g", "h");

    private static Map<String, String> unsorted() {
        Map<String, String> map = new LinkedHashMap<>();
        SORTED.reversed().forEach(key -> map.put(key, key));
        return map;
    }

    private static Stream<Arguments> maps() {
        AlmanacEvent event = AlmanacEvent.onDay(DAY, AlmanacKind.ALMANAC, "t", "T", "d", unsorted(), null);
        Map<String, Integer> counts = new LinkedHashMap<>();
        unsorted().keySet().forEach(key -> counts.put(key, 1));
        return Stream.of(
                Arguments.of("AlmanacEvent.meta", event.meta()),
                Arguments.of("ComingUpEntry.meta", ComingUpEntry.from(event, DAY).meta()),
                Arguments.of("ComingUpCounts.byFamily", new ComingUpCounts(0, 0, counts).byFamily()));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("maps")
    @DisplayName("iterates in key order whatever order the producer used")
    void iteratesInKeyOrder(String field, Map<String, ?> map) {
        assertThat(map.keySet()).as(field).containsExactlyElementsOf(SORTED);
    }
}
