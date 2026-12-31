package com.gregochr.goldenhour.service.nights;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.service.BriefingRatingStats;
import com.gregochr.goldenhour.service.VerdictSampleGate;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The night's verdict, by the rule sunsets follow: each region's mean is banded by {@link BriefingRatingStats},
 * a region counts only once its sample passes {@link VerdictSampleGate}, and the night wears the top region's word.
 *
 * <p>A triaged (overcast) place is examined but never rated; a region at least half examined with nothing rated
 * is {@code STAND_DOWN}. When no region passes the gate the night is {@code UNRATED}, unless every region stood
 * down that way. Places with no region do not vote. A scored night is never {@code AWAITING}.
 */
final class NightVerdictRule {

    private NightVerdictRule() {
    }

    private record RegionAnswer(String name, boolean sufficient, double mean, DisplayVerdict verdict) {
    }

    /**
     * Computes the verdict over a roster.
     *
     * @param date    the night, for diagnostics
     * @param roster  the places that could have been scored for the night (already narrowed to the scope)
     * @param ratings the ratings by location id
     * @return the verdict, never null and never {@code AWAITING}
     */
    static DisplayVerdict verdictOf(LocalDate date, List<LocationEntity> roster, Map<Long, NightRating> ratings) {
        Map<Long, List<LocationEntity>> byRegion = new LinkedHashMap<>();
        for (LocationEntity place : roster) {
            RegionEntity region = place.getRegion();
            if (region != null) {
                byRegion.computeIfAbsent(region.getId(), key -> new ArrayList<>()).add(place);
            }
        }
        List<RegionAnswer> answers = byRegion.values().stream()
                .map(places -> answerFor(date, places, ratings))
                .toList();
        return answers.stream()
                .filter(RegionAnswer::sufficient)
                .min(Comparator.comparing(RegionAnswer::mean, Comparator.reverseOrder())
                        .thenComparing(RegionAnswer::name))
                .map(RegionAnswer::verdict)
                .orElseGet(() -> !answers.isEmpty()
                        && answers.stream().allMatch(a -> a.verdict() == DisplayVerdict.STAND_DOWN)
                        ? DisplayVerdict.STAND_DOWN : DisplayVerdict.UNRATED);
    }

    private static RegionAnswer answerFor(LocalDate date, List<LocationEntity> places,
            Map<Long, NightRating> ratings) {
        String name = places.get(0).getRegion().getName();
        List<BriefingRatingStats.Entry> entries = new ArrayList<>();
        int triaged = 0;
        for (LocationEntity place : places) {
            NightRating rating = ratings.get(place.getId());
            if (rating == null) {
                continue;
            }
            if (rating.triaged()) {
                triaged++;
            } else {
                entries.add(new BriefingRatingStats.Entry(place.getName(), rating.stars()));
            }
        }
        BriefingRatingStats.Stats stats = BriefingRatingStats.compute(entries, name, date, null);
        int examined = stats.count() + triaged;
        boolean sufficient = VerdictSampleGate.isSufficient(stats.count(), examined, places.size());
        DisplayVerdict verdict = DisplayVerdict.UNRATED;
        if (sufficient) {
            verdict = BriefingRatingStats.resolveRegionDisplayVerdict(stats, null);
        } else if (VerdictSampleGate.isExaminedAndUnrated(stats.count(), examined, places.size())) {
            verdict = DisplayVerdict.STAND_DOWN;
        }
        return new RegionAnswer(name, sufficient, stats.averageRating(), verdict);
    }
}
