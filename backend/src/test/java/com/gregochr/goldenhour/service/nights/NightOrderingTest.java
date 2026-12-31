package com.gregochr.goldenhour.service.nights;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static com.gregochr.goldenhour.service.nights.NightFixtures.place;
import static com.gregochr.goldenhour.service.nights.NightFixtures.region;
import static org.assertj.core.api.Assertions.assertThat;

/** The one order of a night's places. */
class NightOrderingTest {

    private static final RegionEntity DALES = region(1, "Dales");

    private static Map<Long, NightRating> ratings(Map<Long, Integer> stars) {
        Map<Long, NightRating> out = new HashMap<>();
        stars.forEach((id, s) -> out.put(id, new NightRating(s, false, null)));
        return out;
    }

    private static List<Long> order(List<LocationEntity> places, Map<Long, Integer> stars,
            Map<Long, Integer> minutes) {
        return NightOrdering.order(places, ratings(stars), minutes).stream().map(LocationEntity::getId).toList();
    }

    @Test
    @DisplayName("rating comes before every tie-break")
    void order_ratingFirst() {
        List<LocationEntity> places = List.of(
                place(1, "A", DALES, 22.0, 1), place(2, "B", DALES, 18.0, 8));

        assertThat(order(places, Map.of(1L, 4, 2L, 5), Map.of(1L, 1))).containsExactly(2L, 1L);
    }

    @Test
    @DisplayName("on equal rating the darker sky (higher SQM) wins, and a missing SQM sorts last")
    void order_sqmDescendingMissingLast() {
        List<LocationEntity> places = List.of(
                place(1, "A", DALES, null, 1), place(2, "B", DALES, 20.5, 4), place(3, "C", DALES, 21.9, 4));

        assertThat(order(places, Map.of(1L, 5, 2L, 5, 3L, 5), Map.of())).containsExactly(3L, 2L, 1L);
    }

    @Test
    @DisplayName("on equal SQM the lower Bortle class wins, and a missing class sorts last")
    void order_bortleAscendingMissingLast() {
        List<LocationEntity> places = List.of(
                place(1, "A", DALES, 21.0, null), place(2, "B", DALES, 21.0, 4), place(3, "C", DALES, 21.0, 2));

        assertThat(order(places, Map.of(1L, 3, 2L, 3, 3L, 3), Map.of(1L, 1, 2L, 2, 3L, 90)))
                .containsExactly(3L, 2L, 1L);
    }

    @Test
    @DisplayName("on equal sky the shorter drive wins, and an unmeasured drive sorts last")
    void order_driveAscendingMissingLast() {
        List<LocationEntity> places = List.of(
                place(1, "A", DALES, 21.0, 3), place(2, "B", DALES, 21.0, 3), place(3, "C", DALES, 21.0, 3));

        assertThat(order(places, Map.of(1L, 4, 2L, 4, 3L, 4), Map.of(2L, 80, 3L, 20)))
                .containsExactly(3L, 2L, 1L);
    }

    @Test
    @DisplayName("then name, then id")
    void order_nameThenId() {
        List<LocationEntity> places = List.of(
                place(9, "Beta", DALES, 21.0, 3), place(8, "Alpha", DALES, 21.0, 3),
                place(7, "Beta", DALES, 21.0, 3));

        assertThat(order(places, Map.of(9L, 4, 8L, 4, 7L, 4), Map.of())).containsExactly(8L, 7L, 9L);
    }

    @Test
    @DisplayName("a place with no rating is not in the order")
    void order_unratedLeftOut() {
        List<LocationEntity> places = List.of(place(1, "A", DALES, 21.0, 3), place(2, "B", DALES, 21.0, 3));

        assertThat(order(places, Map.of(2L, 2), Map.of())).containsExactly(2L);
    }
}
