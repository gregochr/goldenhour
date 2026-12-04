package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingEvaluationResult;
import com.gregochr.goldenhour.service.EvaluationViewService;
import com.gregochr.goldenhour.service.evaluation.CacheKeyFactory;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Pins {@link LiveRatings}: one lazy bulk read per pass, "live" meaning rated and not retracted,
 * and a failed read meaning "rate every slot".
 */
class LiveRatingsTest {

    private static final LocalDate D1 = LocalDate.of(2026, 6, 1);
    private static final LocalDate D2 = LocalDate.of(2026, 6, 4);

    private static final Set<TargetType> BOTH = Set.of(TargetType.SUNRISE, TargetType.SUNSET);

    private final EvaluationViewService view = mock(EvaluationViewService.class);

    private static LocationEntity location(String name, boolean withRegion) {
        LocationEntity loc = new LocationEntity();
        loc.setId(1L);
        loc.setName(name);
        if (withRegion) {
            RegionEntity region = new RegionEntity();
            region.setId(1L);
            region.setName("North East");
            loc.setRegion(region);
        }
        return loc;
    }

    private static BriefingEvaluationResult rated(String name, Integer rating) {
        return new BriefingEvaluationResult(name, rating, null, null, null, null, null, null);
    }

    private static Map<String, Map<String, BriefingEvaluationResult>> viewWith(
            LocalDate date, BriefingEvaluationResult result) {
        return Map.of(CacheKeyFactory.build("North East", date, TargetType.SUNRISE),
                Map.of(result.locationName(), result));
    }

    @Test
    void hasLiveRating_regionlessLocationIsNeverReadAndNeverRated() {
        ForecastCandidate c = new ForecastCandidate(location("Nowhere", false), D1, TargetType.SUNRISE);
        LiveRatings ratings = new LiveRatings(view, List.of(c));

        assertThat(ratings.hasLiveRating(c)).isFalse();
        verifyNoInteractions(view);
    }

    @Test
    void hasLiveRating_ratedUnretractedEntryIsLive_andTheViewIsLoadedOnceOverTheDateSpan() {
        ForecastCandidate a = new ForecastCandidate(location("Alpha", true), D1, TargetType.SUNRISE);
        ForecastCandidate b = new ForecastCandidate(location("Beta", true), D2, TargetType.SUNRISE);
        when(view.getLiveScoresForEnrichmentBulk(D1, D2, BOTH))
                .thenReturn(viewWith(D1, rated("Alpha", 4)));
        LiveRatings ratings = new LiveRatings(view, List.of(b, a));

        assertThat(ratings.hasLiveRating(a)).isTrue();
        assertThat(ratings.hasLiveRating(b)).isFalse();
        assertThat(ratings.hasLiveRating(a)).isTrue();

        verify(view, times(1)).getLiveScoresForEnrichmentBulk(
                eq(D1), eq(D2), eq(Set.of(TargetType.SUNRISE, TargetType.SUNSET)));
    }

    @Test
    void hasLiveRating_triageOnlyEntryWithNoRatingIsNotLive() {
        ForecastCandidate a = new ForecastCandidate(location("Alpha", true), D1, TargetType.SUNRISE);
        when(view.getLiveScoresForEnrichmentBulk(D1, D1, BOTH))
                .thenReturn(viewWith(D1, rated("Alpha", null)));

        assertThat(new LiveRatings(view, List.of(a)).hasLiveRating(a)).isFalse();
    }

    @Test
    void hasLiveRating_retractedEntryIsNotLive() {
        ForecastCandidate a = new ForecastCandidate(location("Alpha", true), D1, TargetType.SUNRISE);
        when(view.getLiveScoresForEnrichmentBulk(D1, D1, BOTH))
                .thenReturn(viewWith(D1, BriefingEvaluationResult.retracted("Alpha")));

        assertThat(new LiveRatings(view, List.of(a)).hasLiveRating(a)).isFalse();
    }

    @Test
    void hasLiveRating_aFailedLoadReadsAsNoRating() {
        ForecastCandidate a = new ForecastCandidate(location("Alpha", true), D1, TargetType.SUNRISE);
        when(view.getLiveScoresForEnrichmentBulk(D1, D1, BOTH))
                .thenThrow(new IllegalStateException("db down"));
        LiveRatings ratings = new LiveRatings(view, List.of(a));

        assertThat(ratings.hasLiveRating(a)).isFalse();
        assertThat(ratings.hasLiveRating(a)).isFalse();
        verify(view, times(1)).getLiveScoresForEnrichmentBulk(D1, D1, BOTH);
    }
}
