package com.gregochr.goldenhour.service.nights;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.model.NightBest;
import com.gregochr.goldenhour.model.NightTier;
import com.gregochr.goldenhour.service.PickScope;

import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Turns one layer's ratings for one night into its verdict, best place, tiers and order, for one reader.
 *
 * <p>Picks ({@link PickScope}) filter only {@code best} and {@code order}; the verdict is over every place.
 * Away, the verdict, best and tiers cover the origin region only, while the order stays roster-wide.
 */
final class NightAnswerer {

    /**
     * One layer's answer.
     *
     * @param verdict the night's verdict
     * @param best    the best place, or null
     * @param byTier  the per-tier answers, possibly empty
     * @param order   the rated places' ids, best first
     */
    record Answer(DisplayVerdict verdict, NightBest best, Map<String, NightTier> byTier, List<Long> order) {
    }

    private final PickScope picks;
    private final NightReach reach;
    private final RegionEntity origin;

    /**
     * Builds the answerer for one request.
     *
     * @param picks  the reader's pick scope
     * @param reach  the reader's drives ({@link NightReach#none()} for LITE)
     * @param origin the away origin, or null at home
     */
    NightAnswerer(PickScope picks, NightReach reach, RegionEntity origin) {
        this.picks = picks;
        this.reach = reach;
        this.origin = origin;
    }

    /**
     * Answers for one night.
     *
     * @param date    the night
     * @param roster  the places that could have been scored for this layer
     * @param ratings the layer's ratings by location id
     * @return the answer
     */
    Answer answer(LocalDate date, List<LocationEntity> roster, Map<Long, NightRating> ratings) {
        List<LocationEntity> ordered = NightOrdering.order(roster, ratings, reach.minutes()).stream()
                .filter(p -> picks.allowsId(p.getId()))
                .toList();
        List<LocationEntity> scoped = roster.stream().filter(this::inOrigin).toList();
        Map<String, NightTier> byTier = new LinkedHashMap<>();
        if (reach.measured()) {
            for (int tier : NightReach.TIERS) {
                List<LocationEntity> inReach = scoped.stream()
                        .filter(p -> reach.inReach(p.getId(), tier))
                        .toList();
                byTier.put(String.valueOf(tier), inReach.isEmpty()
                        ? new NightTier(null, null)
                        : new NightTier(NightVerdictRule.verdictOf(date, inReach, ratings),
                                best(ordered, ratings, inReach)));
            }
        }
        return new Answer(NightVerdictRule.verdictOf(date, scoped, ratings), best(ordered, ratings, scoped),
                byTier, ordered.stream().map(LocationEntity::getId).toList());
    }

    private boolean inOrigin(LocationEntity place) {
        return origin == null
                || (place.getRegion() != null && origin.getId().equals(place.getRegion().getId()));
    }

    private static NightBest best(List<LocationEntity> ordered, Map<Long, NightRating> ratings,
            List<LocationEntity> within) {
        return ordered.stream()
                .filter(within::contains)
                .findFirst()
                .map(p -> new NightBest(p.getId(), p.getName(), ratings.get(p.getId()).stars()))
                .orElse(null);
    }
}
