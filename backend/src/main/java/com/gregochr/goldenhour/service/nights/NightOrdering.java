package com.gregochr.goldenhour.service.nights;

import com.gregochr.goldenhour.entity.LocationEntity;

import java.util.Comparator;
import java.util.List;
import java.util.Map;

/**
 * The one order of a night's places: rating first, then the darkest sky ({@code skyBrightnessSqm} descending,
 * {@code bortleClass} ascending), then the reader's drive minutes ascending, then name, then id. A missing value
 * sorts after every present one.
 */
final class NightOrdering {

    private NightOrdering() {
    }

    /**
     * Orders the places that carry a rating.
     *
     * @param places  the candidate places
     * @param ratings each place's rating by id; a place with none is left out
     * @param minutes the reader's drive minutes by id (empty when not read)
     * @return the rated places, best first
     */
    static List<LocationEntity> order(List<LocationEntity> places, Map<Long, NightRating> ratings,
            Map<Long, Integer> minutes) {
        Comparator<LocationEntity> comparator = Comparator
                .<LocationEntity, Integer>comparing(p -> ratings.get(p.getId()).stars(), Comparator.reverseOrder())
                .thenComparing(LocationEntity::getSkyBrightnessSqm,
                        Comparator.nullsLast(Comparator.reverseOrder()))
                .thenComparing(LocationEntity::getBortleClass,
                        Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparing(p -> minutes.get(p.getId()), Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparing(LocationEntity::getName)
                .thenComparing(LocationEntity::getId);
        return places.stream()
                .filter(p -> ratings.containsKey(p.getId()))
                .sorted(comparator)
                .toList();
    }
}
